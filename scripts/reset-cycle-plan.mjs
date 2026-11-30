// Reset a planning cycle's PLAN back to a clean Target allocation start (D-80): removes the cycle's allocations,
// scope statuses, "act as" periods, approvals (with their actions) and revision requests of the current version.
// KEEPS: the audit trail and the activity log (D-79), sales history, organisation, accounts, cycle configuration,
// reference targets, workforce, forecast runs and plan versions. The reset itself is written to the audit trail with
// what it removed (before JSON). Refused for a finalized cycle.
//   node scripts/local/with-env.mjs scripts/reset-cycle-plan.mjs preview [--db stap_uat] [--cycle <id>]
//   node scripts/local/with-env.mjs scripts/reset-cycle-plan.mjs commit --confirm <cycle id> [--db stap_uat]
// commit takes a backup of the database first (pg_dump) and stops if the backup fails.
import pg from 'pg';
import crypto from 'node:crypto';
import {cycleAudit} from '../lib/cycle/audit.mjs';
import {backup} from './backup.mjs';

const args=process.argv.slice(2),mode=args[0],opt=f=>{const i=args.indexOf(f);return i<0?null:args[i+1];};
const base=new URL(process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL||'');
if(opt('--db'))base.pathname='/'+opt('--db');
const db=decodeURIComponent(base.pathname.slice(1));

async function counts(c,cy){
 const n=async(sql,p=[cy.id])=>(await c.query(sql,p)).rows[0].n;
 return {
  allocations:await n("SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND source<>'REFERENCE'"),
  assignedTargetsKept:await n("SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND source='REFERENCE'"),
  allocationTotal:(await c.query("SELECT coalesce(sum(value),0)::text v FROM allocation WHERE cycle_id=$1 AND source<>'REFERENCE'",[cy.id])).rows[0].v,
  scopeStatuses:await n('SELECT count(*)::int n FROM scope_state WHERE cycle_id=$1'),
  actingPeriods:await n('SELECT count(*)::int n FROM acting_assignment WHERE cycle_id=$1'),
  actingOpen:await n('SELECT count(*)::int n FROM acting_assignment WHERE cycle_id=$1 AND ended_at IS NULL'),
  approvals:await n('SELECT count(*)::int n FROM approval WHERE cycle_id=$1'),
  approvalActions:await n('SELECT count(*)::int n FROM approval_action x JOIN approval a ON a.id=x.approval_id WHERE a.cycle_id=$1'),
  revisionRequests:await n('SELECT count(*)::int n FROM revision_request WHERE cycle_id=$1'),
  kept:{auditEvents:await n('SELECT count(*)::int n FROM audit_event',[]),activityLog:await n('SELECT count(*)::int n FROM activity_log',[]),
   referenceTargets:await n('SELECT count(*)::int n FROM reference_target WHERE cycle_id=$1'),workforce:await n('SELECT count(*)::int n FROM workforce_member WHERE cycle_id=$1'),
   orgNodes:await n('SELECT count(*)::int n FROM org_node WHERE cycle_id=$1'),dailySales:await n('SELECT count(*)::int n FROM actual_salesperson_day',[]),accounts:await n('SELECT count(*)::int n FROM app_user',[])},
 };
}
const c=new pg.Client({connectionString:base.toString()});await c.connect();await c.query('SET search_path TO stap,public');
try{
 const open=(await c.query("SELECT * FROM planning_cycle WHERE status<>'FINALIZED' ORDER BY planning_year DESC")).rows;
 const id=opt('--cycle')||opt('--confirm')||(open.length===1?open[0].id:null);
 if(!id)throw Error('Name the cycle with --cycle <id>: '+open.map(x=>`${x.planning_year} ${x.id}`).join(', '));
 const cy=(await c.query('SELECT * FROM planning_cycle WHERE id::text=$1',[id])).rows[0];if(!cy)throw Error('Cycle not found.');
 if(cy.status==='FINALIZED')throw Error('A finalized cycle is never reset.');
 const before=await counts(c,cy);
 console.log(JSON.stringify({database:db,cycle:{id:cy.id,year:cy.planning_year,status:cy.status,version:cy.current_version},willRemove:{allocations:before.allocations,assignedTargetsKept:before.assignedTargetsKept,allocationTotal:before.allocationTotal,scopeStatuses:before.scopeStatuses,actingPeriods:before.actingPeriods,actingOpen:before.actingOpen,approvals:before.approvals,approvalActions:before.approvalActions,revisionRequests:before.revisionRequests},statusAfter:'TARGET_ALLOCATION',keeps:before.kept},null,1));
 if(mode==='preview'){console.log('Preview only: nothing changed.');process.exit(0);}
 if(mode!=='commit')throw Error('Use preview or commit.');
 if(opt('--confirm')!==cy.id)throw Error('Commit needs --confirm <cycle id> of the cycle shown in the preview.');
 if(!['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW'].includes(cy.status))throw Error(`The cycle is in ${cy.status}; only a cycle in target allocation or review is reset.`);
 const b=await backup(db==='stap'?'main':db);console.log('Backup: '+b.file);
 await c.query('BEGIN');
 try{
  const admin=(await c.query("SELECT u.id,u.display_name FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.role='Admin' AND r.active WHERE u.active AND NOT u.test_account ORDER BY u.display_name LIMIT 1")).rows[0];
  const actor={id:admin?.id||null,role:'Admin',display_name:admin?admin.display_name+' (reset script)':'Reset script',correlationId:crypto.randomUUID()};
  const removed={allocations:(await c.query("SELECT org_node_id,company_channel_id,plan_version,value::text,volume::text,planned_asp::text,input_mode,justification,updated_by,updated_at FROM allocation WHERE cycle_id=$1 AND source<>'REFERENCE' ORDER BY org_node_id,company_channel_id",[cy.id])).rows,
   scopeStatuses:(await c.query('SELECT org_node_id,plan_version,status,owner_employee_key,submitted_at FROM scope_state WHERE cycle_id=$1',[cy.id])).rows,
   actingPeriods:(await c.query('SELECT org_node_id,employee_key,acting_as,started_at,ended_at,ended_reason FROM acting_assignment WHERE cycle_id=$1',[cy.id])).rows};
  await c.query('DELETE FROM revision_request WHERE cycle_id=$1',[cy.id]);
  // approval actions are immutable by trigger; approvals are kept when they have actions (none in this cycle today)
  if(before.approvalActions)throw Error('This cycle has approval actions (immutable history); reset refused — create a new plan version instead.');
  await c.query('DELETE FROM approval WHERE cycle_id=$1',[cy.id]);
  await c.query("DELETE FROM allocation WHERE cycle_id=$1 AND source<>'REFERENCE'",[cy.id]);   // the directors' assigned targets stay
  await c.query('DELETE FROM scope_state WHERE cycle_id=$1',[cy.id]);
  await c.query('DELETE FROM acting_assignment WHERE cycle_id=$1',[cy.id]);
  if(cy.status!=='TARGET_ALLOCATION')await c.query("UPDATE planning_cycle SET status='TARGET_ALLOCATION',row_version=row_version+1 WHERE id=$1",[cy.id]);
  await c.query('UPDATE planning_cycle SET row_version=row_version+1 WHERE id=$1',[cy.id]);
  await cycleAudit(c,actor,{action:'CYCLE_PLAN_RESET',entityType:'planning_cycle',entityId:cy.id,cycleId:cy.id,version:cy.current_version,
   before:{status:cy.status,counts:before,removed},after:{status:'TARGET_ALLOCATION',backup:b.name},comment:'Pre-go-live reset of test entries in the real cycle, requested by the Admin (D-80). Audit trail and activity log kept (D-79).'});
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}
 const after=await counts(c,cy);
 console.log(JSON.stringify({done:true,after:{allocations:after.allocations,scopeStatuses:after.scopeStatuses,actingPeriods:after.actingPeriods,approvals:after.approvals,status:(await c.query('SELECT status FROM planning_cycle WHERE id=$1',[cy.id])).rows[0].status},kept:after.kept},null,1));
}catch(e){console.error('Reset: '+e.message);process.exitCode=1;}finally{await c.end();}
