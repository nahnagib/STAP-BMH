// UX redesign slice 2 (D-85): what a field user's Home needs in one call — is my target published, my own plans
// and their status, what was sent back to me (with the comment in full), plans waiting for my review, and the people
// below me who have not sent their plan yet (with since when), plus "Send reminder" for those people.
// Read-only except remind(), which writes an audit record and queues the email (notification_outbox).
import {query,transaction,fail} from '../db.mjs';
import {employeeOf} from '../segment-scope.mjs';
import {nextApprover,isScope,allocationAuthority,ancestors} from '../engine/hierarchy.mjs';
import {getCycle,loadTree,loadCells} from './store.mjs';
import {loadAllocations} from './allocation.mjs';
import {cellsOf} from '../engine/hierarchy.mjs';
import {fixed,sum} from '../engine/decimal.mjs';
import {visibleNodes,canAllocate,ROLE_NODE,NODE_ROLE} from './access.mjs';
import {publishedSegments} from './submission.mjs';
import {cycleAudit} from './audit.mjs';
import {reminderCooldownOf} from './config.mjs';

const FIELD=['Director','Sales Manager','Team Leader'];
const SENT=['SUBMITTED','UNDER_REVIEW','APPROVED','LOCKED'];
const OPEN_FOR_SPLIT=['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'];

// Scopes one level below whose plan comes to this person (same rule as the summary's hasReviews).
export function reportsTo(actor,ctx,me){
 return ctx.nodes.filter(n=>n.node_type!=='EMPLOYEE_ASSIGNMENT'&&n.node_type!=='DIRECTOR'&&isScope(ctx.ix,n)&&n.responsible_employee_key&&n.responsible_employee_key!==me
  &&(a=>a?.employeeKey===me&&NODE_ROLE[a.role]===actor.role)(nextApprover(ctx.ix,n.id)));
}
async function load(db,actor,c){
 const ctx=await loadTree(db,c.id),me=employeeOf(actor),vis=visibleNodes(actor,ctx);
 const pub=await publishedSegments(db,c),segs=[...new Set(vis.map(n=>n.segment_id).filter(Boolean))];
 const scopes=new Map((await db.query('SELECT org_node_id,status,updated_at,submitted_at FROM scope_state WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows.map(s=>[s.org_node_id,s]));
 return {ctx,me,vis,published:segs.every(x=>pub.has(x)),scopes};
}
const names=async(db,keys)=>new Map((await db.query('SELECT key,name FROM employee WHERE key=ANY($1::int[])',[[...new Set(keys.filter(Boolean))]])).rows.map(r=>[r.key,r.name]));
// Active logins of an employee in the role that works this node.
const loginsOf=async(db,key,role)=>(await db.query('SELECT DISTINCT u.id FROM role_assignment r JOIN app_user u ON u.id=r.user_id WHERE r.active AND u.active AND r.employee_key=$1 AND r.role=$2',[key,role])).rows.map(r=>r.id);
const lastReminders=async(db,c,ids)=>new Map((await db.query("SELECT entity_id,max(created_at) at FROM audit_event WHERE cycle_id=$1 AND action='REMINDER_SENT' AND entity_id=ANY($2::uuid[]) GROUP BY entity_id",[c.id,ids])).rows.map(r=>[r.entity_id,r.at]));

export async function home(actor,id){
 const c=await getCycle({query},id);
 const base={cycle:{id:c.id,status:c.status,launchedAt:c.launched_at},role:actor.role};
 if(!FIELD.includes(actor.role))return {...base,field:false};
 const {ctx,me,published,scopes}=await load({query},actor,c);
 if(!published)return {...base,field:true,published:false};
 const mineNodes=ctx.nodes.filter(n=>isScope(ctx.ix,n)&&canAllocate(actor,ctx,n.id));
 const below=OPEN_FOR_SPLIT.includes(c.status)?reportsTo(actor,ctx,me):[];
 const approverOf=n=>nextApprover(ctx.ix,n.id);
 const nm=await names({query},[...mineNodes.map(n=>approverOf(n)?.employeeKey),...below.map(n=>n.responsible_employee_key)]);
 const mine=mineNodes.map(n=>{const s=scopes.get(n.id),a=approverOf(n);
  return {node:n.id,name:n.name,type:n.node_type,channelId:n.segment_id,status:s?.status??'NOT_STARTED',submittedAt:s?.submitted_at??null,
   reviewer:a?.role==='ADMIN'?{role:'Admin',name:null}:{role:NODE_ROLE[a?.role]??null,name:nm.get(a?.employeeKey)??null}};});
 // the target given to me per company-channel (the figures Home shows above the button; null = not given yet)
 const cells=(await loadCells({query})).filter(x=>x.active),alloc=await loadAllocations({query},c);
 // my target is the one given to my TOP level(s): a level I act for below my own carries part of the same target (never counted twice)
 const ownIds=new Set(mineNodes.map(n=>n.id)),top=mineNodes.filter(n=>!ancestors(ctx.ix,n.id).some(a=>ownIds.has(a.id)));
 const raw=top.flatMap(n=>cellsOf(ctx.ix,n.id,cells).map(x=>({n,x,a:alloc.get(`${n.id}|${x.id}`)||null})));
 // D-119: the SAME record the Split screen's bar reads (the parent's row for this node): volume in the cell's unit, value its worth
 const targets=raw.map(({n,x,a})=>({node:n.id,cell:x.id,company:x.company_code,channel:x.segment_code,unit:x.unit_code,volume:a&&a.volume!==null?fixed(a.volume,6):null,value:a?fixed(a.value,6):null}));
 const given=raw.filter(r=>r.a).map(r=>r.a.value);
 const targetTotal=given.length?fixed(sum(given),6):null;
 // who my target comes from (the person I wait for before I can split)
 const up=mineNodes.length?approverOf(mineNodes[0]):null,upKey=up?.employeeKey??null;
 const upstream=up?.role==='ADMIN'||!upKey?{role:'Admin',name:null}:{role:NODE_ROLE[up.role]??null,name:(await names({query},[upKey])).get(upKey)??null};
 const ids=mineNodes.map(n=>n.id);
 const returned=ids.length?(await query(`SELECT r.id,r.org_node_id,r.comment,r.stage,r.requested_role,r.created_at,u.display_name FROM revision_request r LEFT JOIN app_user u ON u.id=r.requested_by
   WHERE r.cycle_id=$1 AND r.plan_version=$2 AND r.status='OPEN' AND r.org_node_id=ANY($3::uuid[]) ORDER BY r.created_at DESC`,[c.id,c.current_version,ids])).rows
   .map(r=>({id:r.id,node:r.org_node_id,nodeName:ctx.ix.byId.get(r.org_node_id)?.name??null,comment:r.comment,stage:r.stage,byRole:r.requested_role,by:r.requested_role==='System'?null:r.display_name,at:r.created_at})):[];
 const toReview=(await query(`SELECT org_node_id,submitted_at FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND stage='SCOPE' AND status='PENDING' AND approver_employee_key=$3 AND approver_role=$4 ORDER BY submitted_at`,
  [c.id,c.current_version,me,ROLE_NODE[actor.role]])).rows.map(r=>({node:r.org_node_id,name:ctx.ix.byId.get(r.org_node_id)?.name??null,submittedAt:r.submitted_at}));
 const late=below.filter(n=>!SENT.includes(scopes.get(n.id)?.status));
 const reminded=late.length?await lastReminders({query},c,late.map(n=>n.id)):new Map();
 const waiting=[];
 for(const n of late){const s=scopes.get(n.id);
  waiting.push({node:n.id,name:n.name,type:n.node_type,owner:nm.get(n.responsible_employee_key)??null,status:s?.status??'NOT_STARTED',
   // since when we wait: the last change of their plan (e.g. sent back), else the launch
   since:s?.updated_at??c.launched_at,lastReminder:reminded.get(n.id)??null,canRemind:(await loginsOf({query},n.responsible_employee_key,NODE_ROLE[n.node_type])).length>0});}
 // SPLIT_FIXES Part 2: the levels right below mine that have no owner are split by me (acting, D-73): they count as
 // waiting until they are submitted too (never "nobody is late" while they are open), without a reminder (it is me)
 const mineIds=new Set(mineNodes.map(n=>n.id)),acting=[];
 if(OPEN_FOR_SPLIT.includes(c.status))for(const n of ctx.nodes){
  if(!mineIds.has(n.parent_id)||n.responsible_employee_key||n.node_type==='EMPLOYEE_ASSIGNMENT'||!isScope(ctx.ix,n))continue;
  const a=allocationAuthority(ctx.ix,n.id);if(!a?.delegated||a.employeeKey!==me)continue;
  acting.push({node:n.id,name:n.name,type:n.node_type});
  const s=scopes.get(n.id);if(SENT.includes(s?.status))continue;
  waiting.push({node:n.id,name:n.name,type:n.node_type,owner:null,acting:true,status:s?.status??'NOT_STARTED',since:s?.updated_at??c.launched_at,lastReminder:null,canRemind:false});
 }
 return {...base,field:true,published:true,mine,targets,targetTotal,upstream,returned,toReview,waiting,acting,reminderCooldownHours:reminderCooldownOf(c.config)};
}

// "Send reminder": only to someone whose plan comes to me and who has not sent it yet; at most once per cooldown.
export async function remind(actor,id,{node}={}){
 if(!FIELD.includes(actor.role))fail('Only Directors, Senior Managers and Managers send reminders.',403);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  if(!OPEN_FOR_SPLIT.includes(c.status))fail('Reminders are sent while targets are being split.',409);
  const {ctx,me,published,scopes}=await load(db,actor,c);
  if(!published)fail('Your target has not been published yet.',409);
  const n=reportsTo(actor,ctx,me).find(x=>x.id===node);
  if(!n)fail('You can remind only the people whose plan comes to you.',403);
  if(SENT.includes(scopes.get(n.id)?.status))fail('This plan has already been sent.',409);
  const hours=reminderCooldownOf(c.config),last=(await lastReminders(db,c,[n.id])).get(n.id);
  if(last&&Date.now()-new Date(last).getTime()<hours*3600e3)fail(`A reminder was already sent in the last ${hours} hours.`,409,{code:'REMINDER_COOLDOWN',lastReminder:last});
  const to=await loginsOf(db,n.responsible_employee_key,NODE_ROLE[n.node_type]);
  if(!to.length)fail('This person has no active login to remind.',409,{code:'NO_LOGIN'});
  const owner=(await names(db,[n.responsible_employee_key])).get(n.responsible_employee_key)??null;
  const event=await cycleAudit(db,actor,{action:'REMINDER_SENT',entityType:'org_node',entityId:n.id,cycleId:c.id,version:c.current_version,
   before:{status:scopes.get(n.id)?.status??'NOT_STARTED'},after:{to:owner,recipients:to.length},scope:{node:n.id}});
  const title=`Reminder from ${actor.display_name||actor.role}: please finish and send your plan for ${n.name} (${c.name})`;
  for(const u of to)await db.query('INSERT INTO notification_outbox(event_id,recipient_user_id,template,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
   [event,u,'cycle-reminder',JSON.stringify({title,planId:c.id,planCode:c.name,state:scopes.get(n.id)?.status??'NOT_STARTED'})]);
  return {ok:true,node:n.id,recipients:to.length};
 });
}

// At launch (D-85): "your target is published" to everyone who saw the waiting screen — the director, manager and
// team leader logins of the plan's organisation. Emailed by the worker when SMTP is set; otherwise kept in the outbox.
export async function notifyPublished(db,c,eventId,tree){
 const seen=new Set();
 for(const n of tree.nodes.filter(x=>NODE_ROLE[x.node_type]&&x.responsible_employee_key)){
  for(const u of await loginsOf(db,n.responsible_employee_key,NODE_ROLE[n.node_type])){if(seen.has(u))continue;seen.add(u);
   await db.query('INSERT INTO notification_outbox(event_id,recipient_user_id,template,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [eventId,u,'target-published',JSON.stringify({title:`Your target for ${c.name} is published. Open STAP to see your next step.`,planId:c.id,planCode:c.name,state:'PUBLISHED'})]);}
 }
 return seen.size;
}
