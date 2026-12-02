// D-96 / D-97: the Admin deletes a plan at any stage (draft, launched, submitted, finalized) — every row of the plan
// goes in one transaction, sales history / users / employees / audit stay, the audit entry names the backup, and the
// same year can be planned again at once. Others get 403 and nothing changes; a wrong confirmation is refused with a
// clear message; Arabic digits and spaces are accepted; a failure in the middle removes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {query} from '../lib/db.mjs';
import {confirmMatches,normalizeConfirm} from '../lib/cycle/confirm-text.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,call} from './cycle-world.mjs';

const PLAN_TABLES=['plan_version','reference_target','reference_total','workforce_member','org_node','workforce_gate','cycle_forecast_run','seasonality_profile','cycle_config_version','allocation','scope_state','approval','revision_request','acting_assignment','monthly_target'];
async function planRows(id){
 const r={planning_cycle:(await query('SELECT count(*)::int n FROM planning_cycle WHERE id=$1',[id])).rows[0].n};
 for(const t of PLAN_TABLES)r[t]=(await query(`SELECT count(*)::int n FROM ${t} WHERE cycle_id=$1`,[id])).rows[0].n;
 r.approval_action=(await query('SELECT count(*)::int n FROM approval_action x JOIN approval a ON a.id=x.approval_id WHERE a.cycle_id=$1',[id])).rows[0].n;
 r.cycle_forecast_line=(await query('SELECT count(*)::int n FROM cycle_forecast_line l JOIN cycle_forecast_run f ON f.id=l.run_id WHERE f.cycle_id=$1',[id])).rows[0].n;
 return r;
}
const kept=async()=>({audit:(await query('SELECT count(*)::int n FROM audit_event')).rows[0].n,users:(await query('SELECT count(*)::int n FROM app_user')).rows[0].n,
 employees:(await query('SELECT count(*)::int n FROM employee')).rows[0].n,history:(await query('SELECT count(*)::int n FROM actual_salesperson_month')).rows[0].n});
const preview=(W,id=W.id)=>ok(call(`plans/${id}/preview?action=delete`,{s:W.S.Admin}),'preview');
const del=(W,name,id=W.id,s=W.S.Admin)=>call(`plans/${id}/delete`,{method:'POST',data:{name},s});

// Delete and check: nothing of the plan left, the rest intact, one PLAN_DELETED audit row with the backup name.
async function deletedCleanly(W,{id=W.id,name='2027'}={}){
 const before=await kept(),pv=await preview(W,id);
 assert.equal(pv.refused,null,'no stage blocks the Admin');
 const r=await ok(del(W,name,id),'delete');
 assert.match(r.backup,/^STAP-test-.+\.dump$/,'backup named in the answer');
 const left=await planRows(id);
 assert.deepEqual(Object.entries(left).filter(([,n])=>n>0),[],'no row of the plan left');
 const after=await kept();
 assert.deepEqual({...after,audit:after.audit-1},before,'history, users, employees kept; the audit trail grows by one');
 const a=(await query("SELECT before,after FROM audit_event WHERE cycle_id=$1 AND action='PLAN_DELETED'",[id])).rows;
 assert.equal(a.length,1);assert.equal(a[0].after.backup,r.backup);assert.equal(a[0].before.name,pv.plan.name);assert.ok(a[0].after.removed.planVersions>=1||a[0].before.status==='DRAFT');
 assert.ok((await query('SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1',[id])).rows[0].n>=1,'the plan\'s audit trail stays');
 return {r,pv};
}

test('the typed confirmation: name or year, Western or Arabic digits, spaces and case ignored', ()=>{
 const p={name:'2027 H1',planningYear:2027};
 for(const s of ['2027 H1','  2027   h1 ','٢٠٢٧ H1','۲۰۲۷ h1','2027','٢٠٢٧',' ٢٠٢٧ '])assert.ok(confirmMatches(s,p),s);
 for(const s of ['','2026','2027 H2','٢٠٢٦','H1'])assert.equal(confirmMatches(s,p),false,s);
 assert.equal(normalizeConfirm(' ٢٠٢٧‏ '),'2027');
});

test('draft plan: deleted; another year\'s plan is untouched', async()=>{
 const W=await cycleWorld({launch:false});
 const d=(await ok(call('cycles',{method:'POST',data:{planningYear:2028,historicalCutoffDate:'2027-12-11'},s:W.S.Admin}),'draft 2028')).id;
 assert.equal((await W.read()).cycle.status,'ADMIN_SETUP');
 const other=await planRows(W.id);
 await deletedCleanly(W,{id:d,name:'2028'});
 assert.deepEqual(await planRows(W.id),other,'the 2027 plan keeps every row');
});

test('launched plan (workforce done): deleted with the Arabic year typed; the same year is created again at once', async()=>{
 const W=await cycleWorld();await completeWorkforce(W);
 assert.equal((await W.read()).cycle.status,'TARGET_ALLOCATION');
 await deletedCleanly(W,{name:'٢٠٢٧ '});
 assert.equal((await call('cycles/'+W.id,{s:W.S.Admin})).status,410,'"deleted by the Admin" for anyone who had it open');
 assert.equal((await call('cycles/'+W.id,{s:W.S.Mohamed})).body.details.code,'PLAN_DELETED');
 const again=await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:W.S.Admin}),'2027 again');
 assert.notEqual(again.id,W.id);
 assert.equal((await ok(call('plans',{s:W.S.Admin}),'plans')).filter(p=>p.planningYear===2027).length,1,'never two active plans for 2027');
});

test('submitted plan: only the Admin may delete (403 for others, nothing changed); wrong text refused; forced failure removes nothing', async()=>{
 const W=await cycleWorld();await completeWorkforce(W);await allocateAll(W);
 const team=await W.team('MJ-BEN-BC-01');await ok(W.submit(team.id,W.S.Samar),'submit team');
 await ok(W.post(`scopes/${team.id}/approve`,{},W.S.Mohamed),'approve team');
 const rows=await planRows(W.id);assert.ok(rows.approval_action>0&&rows.approval>0);
 for(const who of ['Mohamed','Mustapha','Samar','CCO','CFO','CEO']){
  assert.equal((await del(W,'2027',W.id,W.S[who])).status,403,who+' may not delete');
  assert.equal((await call(`plans/${W.id}/preview?action=delete`,{s:W.S[who]})).status,403,who+' may not preview');
 }
 const wrong=await del(W,'2026');assert.equal(wrong.status,422);assert.equal(wrong.body.details.code,'CONFIRM_MISMATCH');assert.match(wrong.body.error,/Type the plan name/);
 assert.deepEqual(await planRows(W.id),rows,'nothing changed');
 // a failure in the middle of the purge (after the approvals went): the transaction rolls back completely
 const owner=new pg.Client({connectionString:process.env.MIGRATION_DATABASE_URL});await owner.connect();
 try{
  await owner.query(`CREATE FUNCTION stap.test_fail_delete() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'test: disk full'; END$$;
   CREATE TRIGGER test_fail BEFORE DELETE ON stap.org_node FOR EACH ROW EXECUTE FUNCTION stap.test_fail_delete();`);
  const audit=(await kept()).audit,bad=await del(W,'2027');
  assert.equal(bad.status,500);assert.equal(bad.body.details.code,'DELETE_FAILED');assert.match(bad.body.error,/nothing was deleted/i);assert.match(bad.body.error,/disk full/);
  assert.deepEqual(await planRows(W.id),rows,'all of it or nothing: every row still there');
  assert.equal((await kept()).audit,audit,'no PLAN_DELETED audit for a delete that did not happen');
 }finally{await owner.query('DROP TRIGGER IF EXISTS test_fail ON stap.org_node; DROP FUNCTION IF EXISTS stap.test_fail_delete();');await owner.end();}
 assert.equal((await W.read()).cycle.status!=='DELETED',true);
 await deletedCleanly(W);
});

test('finalized plan: the preview warns, the Admin deletes it with its monthly targets and approval history', async()=>{
 const W=await cycleWorld();const {S}=W;await completeWorkforce(W);await allocateAll(W);
 const sub=(id,s)=>ok(W.submit(id,s),'submit'),app=(id,s)=>ok(W.post(`scopes/${id}/approve`,{},s),'approve');
 const team=await W.team('MJ-BEN-BC-01');await sub(team.id,S.Samar);await app(team.id,S.Mohamed);
 await submitLeaderless(W);
 for(const [k,s] of [[53,S.Muhaned],[37,S.Marwan],[34,S.Ibrahim]]){const m=await W.node(n=>n.type==='MANAGER'&&n.responsible===k);await sub(m.id,s);await app(m.id,S.Mustapha);}
 await sub((await W.director(54)).id,S.Mustapha);await sub((await W.director(42)).id,S.Mohamed);
 await ok(W.post('gate',{},S.Admin),'gate');
 for(const x of ['CCO','CFO','CEO'])await ok(W.post('executive/approve',{},S[x]),x);
 assert.equal((await W.read()).cycle.status,'FINALIZED');
 const rows=await planRows(W.id);assert.ok(rows.monthly_target>0,'monthly targets exist');
 // nobody else can change a finalized plan (invariant 18 still holds for every other path)
 await assert.rejects(query("UPDATE allocation SET value=value WHERE cycle_id=$1",[W.id]),/finalized/);
 await assert.rejects(query('DELETE FROM monthly_target WHERE cycle_id=$1',[W.id]),/permission denied|append-only/);
 const pv=await preview(W);assert.equal(pv.finalized,true);assert.equal(pv.plan.stage,'FINALIZED');assert.ok(pv.counts.monthlyTargets>0);
 await deletedCleanly(W);
 await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Admin}),'2027 again after a finalized delete');
});

test('a new plan overlapping an existing one is refused with that plan named, so the screen can offer "delete and start over"', async()=>{
 const W=await cycleWorld({launch:false});
 const r=await call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11',name:'2027 again'},s:W.S.Admin});
 assert.equal(r.status,409);assert.equal(r.body.details.code,'PERIOD_OVERLAP');
 assert.deepEqual(r.body.details.plans.map(p=>[p.id,p.name,p.planningYear]),[[W.id,'2027',2027]]);
 await deletedCleanly(W);
 await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11',name:'2027 again'},s:W.S.Admin}),'start over');
});
