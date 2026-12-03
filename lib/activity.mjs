import ExcelJS from 'exceljs';
import {brandSheet} from './excel-brand.mjs';
import {query,fail} from './db.mjs';
import {requireAdmin} from './policy.mjs';
import {roleLabel} from './i18n/messages.mjs';
// Display labels for logged actions. The stored action key never changes.
export const activityActions={
 draft_created:'Draft created',draft_saved:'Draft saved',submitted:'Submitted',manager_saved:'Manager split saved',manager_submitted:'Manager split submitted',
 sent_to_cco:'Sent to CCO',issued:'Sent to branch Managers',back_to_director:'Back to Director (all branches distributed)',director_edit:'Director change',plan_cleared:'Plan cleared by Director',submitted_admin:'Submitted to Admin',admin_checked:'Admin consistency check passed',rejected_plan:'Rejected (whole plan)',rejected_items:'Rejected (items)',cycle_restarted:'Approvals restarted at Director',reviewer_edit:'Reviewer edit',approved:'Approved',declined:'Declined',admin_edit:'Admin edit',
 returned_to_decliner:'Returned to declining stage',sent_back:'Sent back one step',notification:'Notification recorded',plan_exported:'Approved plan exported to Excel',
 setup_budgets:'Targets changed',setup_asps:'ASP changed',setup_users:'User created',setup_roles:'Role assigned',setup_password:'Password reset',
 setup_people:'Salesperson assignment changed',setup_seniority:'Seniority changed',setup_years:'Planning year added',setup_companies:'Company added',setup_segments:'Segment added',setup_branches:'Branch added','setup_branch-segments':'Branch segments changed','setup_branch-active':'Branch activated / deactivated','setup_branch-check':'Branch company check',setup_tolerance:'Value tolerance changed','setup_role-active':'Role activated / deactivated','setup_user-active':'Account activated / deactivated',
 accounts_reset:'Accounts reset',import_committed:'Workbook imported',turnover_applied:'Turnover event applied',password_issued:'One-time password issued',password_changed:'Password changed',account_deactivated:'Account deactivated',account_reactivated:'Account reactivated',account_added:'Account added',account_role_added:'Role and scope assigned',account_replaced:'Person replaced',account_scope_changed:'Scope changed',account_role_removed:'Role removed',
 plan_started:'Plan started',plan_group_set:'Group target set',plan_released:'Targets handed down',plan_submitted:'Submitted for approval',plan_approved:'Approved',plan_rejected:'Rejected (back one level)',plan_reopened:'Reopened (branch)',plan_admin_check:'Admin consistency check',plan_seat_added:'Seat added',plan_seat_planned:'Vacant seat planned',plan_final_approved:'CEO approval: targets written',org_team_added:'Team added',org_team_changed:'Team changed',org_leader_set:'Manager set',rules_changed:'Planning rules changed',history_imported:'Sales history imported',demo_period_changed:'Demo period changed',demo_sandboxes_reset:'Demo sandboxes reset',forecast_run:'Forecast run'
};
async function userName(db,id){return id?(await db.query('SELECT display_name FROM app_user WHERE id=$1',[id])).rows[0]?.display_name||null:null;}
// Writes one append-only row. `plan` is a plan row ({id,name,year}) or null for setup and account changes.
export async function logActivity(db,actor,action,{plan=null,year=null,from=null,to=null,recipientId=null,comment=null,value=null,volume=null,details={}}={}){
 if(!activityActions[action])throw Error('Unknown activity action '+action);
 const actorName=actor.display_name||await userName(db,actor.id)||'System';
 if(plan&&year===null)year=plan.year??null;
 await db.query('INSERT INTO activity_log(actor_user_id,actor_name,actor_role,action,plan_id,plan_name,year,from_stage,to_stage,recipient_user_id,recipient_name,comment,plan_value,plan_volume,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
  [actor.id||null,actorName,actor.role,action,plan?.id||null,plan?.name||null,year,from,to,recipientId,await userName(db,recipientId),comment||null,value,volume,JSON.stringify(details)]);
}
function filters(params){
 const where=[],args=[];const add=v=>{args.push(v);return '$'+args.length;};
 if(params.year)where.push('l.year='+add(Number(params.year)));
 if(params.plan)where.push('l.plan_id='+add(params.plan));
 if(params.user)where.push('(l.actor_user_id='+add(params.user)+' OR l.recipient_user_id=$'+args.length+')');
 if(params.action)where.push('l.action='+add(params.action));
 if(params.from)where.push('l.created_at>='+add(params.from)+'::date');
 if(params.to)where.push('l.created_at<('+add(params.to)+'::date+1)');
 if(params.q){const q=add('%'+String(params.q).replace(/[\\%_]/g,m=>'\\'+m)+'%');where.push(`(l.actor_name ILIKE ${q} OR l.plan_name ILIKE ${q} OR l.comment ILIKE ${q} OR l.recipient_name ILIKE ${q} OR l.from_stage ILIKE ${q} OR l.to_stage ILIKE ${q})`);}
 return {sql:where.length?'WHERE '+where.join(' AND '):'',args};
}
// The filtered rows (newest first, at most 2000): shared by the page and the Excel export.
async function activityRows(actor,params){
 requireAdmin(actor);
 for(const k of ['from','to'])if(params[k]&&!/^\d{4}-\d{2}-\d{2}$/.test(params[k]))fail('Use dates in YYYY-MM-DD format.');
 if(params.plan&&!/^[0-9a-f-]{36}$/i.test(params.plan))fail('Choose a valid plan.');
 if(params.user&&!/^[0-9a-f-]{36}$/i.test(params.user))fail('Choose a valid user.');
 const f=filters(params);
 return (await query(`SELECT l.* FROM activity_log l ${f.sql} ORDER BY l.created_at DESC,l.id DESC LIMIT 2000`,f.args)).rows;
}
export async function activityLog(actor,params={}){
 const rows=await activityRows(actor,params);
 const plans=(await query('SELECT DISTINCT plan_id id,plan_name name FROM activity_log WHERE plan_id IS NOT NULL ORDER BY plan_name')).rows;
 const users=(await query('SELECT DISTINCT actor_user_id id,actor_name name FROM activity_log WHERE actor_user_id IS NOT NULL ORDER BY actor_name')).rows;
 const years=(await query('SELECT DISTINCT year FROM activity_log WHERE year IS NOT NULL ORDER BY year DESC')).rows.map(r=>r.year);
 return {rows,plans,users,years,actions:activityActions};
}
export async function planTimeline(db,planId){return (await db.query('SELECT * FROM activity_log WHERE plan_id=$1 ORDER BY created_at,id',[planId])).rows;}
export async function activityWorkbook(actor,params){
 // the export needs only the rows (not the page's filter lists); one date formatter for all rows (D-87)
 const rows=await activityRows(actor,params),tripoli=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Tripoli',dateStyle:'short',timeStyle:'medium'});const wb=new ExcelJS.Workbook();wb.creator='People STAP Local';wb.created=new Date();
 const sh=wb.addWorksheet('Activity log');
 const h=brandSheet(wb,sh,'STAP · Activity log','Exported '+new Date().toLocaleString('en-GB',{timeZone:'Africa/Tripoli'})+' (Tripoli time)');
 sh.getRow(h).values=(['Date and time (Tripoli)','Actor','Actor role','Action','Plan','Year','From stage','To stage / recipient','Comment','Plan value LYD','Plan volume Unit']);
 sh.getRow(h).font={bold:true,color:{argb:'FFFFFFFF'}};sh.getRow(h).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF243746'}};
 for(const r of rows)sh.addRow([tripoli.format(new Date(r.created_at)),r.actor_name,roleLabel('en',r.actor_role),activityActions[r.action]||r.action,r.plan_name||'',r.year??'',r.from_stage||'',[r.to_stage,r.recipient_name].filter(Boolean).join(' · '),r.comment||'',r.plan_value===null?'':Number(r.plan_value),r.plan_volume===null?'':Number(r.plan_volume)]);
 sh.getColumn(10).numFmt='#,##0.000';sh.getColumn(11).numFmt='#,##0';sh.views=[{state:'frozen',ySplit:h}];sh.columns.forEach((c,i)=>c.width=[22,24,14,30,24,8,14,30,40,18,16][i]);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
