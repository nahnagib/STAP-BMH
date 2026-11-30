// Admin: accounts for every role with their organisational scope (D-77). Directors, Sales Managers and Team Leaders
// are no longer only created by the workbook import: the Admin adds a role with its scope (segment / company-channel
// and region / team), replaces a person (the new owner takes over the scope and any plan in progress; the old account
// is deactivated, never deleted), changes a scope or removes a role. The organisation tables keep their history
// (valid_from / valid_to); open planning cycles follow at once. Every step is in the activity log and the audit trail.
import {query,transaction,fail} from './db.mjs';
import {requireAdmin,GROUP_ROLES} from './policy.mjs';
import {cycleAudit} from './cycle/audit.mjs';

export const SCOPED=['Director','Sales Manager','Team Leader','Salesperson'];
const NODE={Director:'DIRECTOR','Sales Manager':'MANAGER','Team Leader':'TEAM'};
const PRIMARY={Director:'Director','Sales Manager':'SalesManager','Team Leader':'Teamleader',Salesperson:'Salesperson'};
const OPEN_CYCLE="status NOT IN ('FINALIZED','FINALIZING') AND archived_at IS NULL AND deleted_at IS NULL";   // active plans only (D-82)
const isoDate=v=>{const s=String(v||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||isNaN(Date.parse(s)))fail('Use a date in YYYY-MM-DD format.');return s;};
const today=async db=>(await db.query("SELECT (now() AT TIME ZONE 'Africa/Tripoli')::date::text d")).rows[0].d;

// Everything the Admin screen needs to pick a person and a scope from lists.
export async function peopleOptions(actor){
 requireAdmin(actor);
 const [people,segments,companies,regions,teams,holders]=await Promise.all([
  query("SELECT key,name,status,primary_role FROM employee ORDER BY name"),
  query('SELECT id,code FROM segment ORDER BY code'),
  query('SELECT id,code,name FROM company ORDER BY name'),
  query('SELECT code FROM region ORDER BY code'),
  query(`SELECT t.key,t.display_name name,c.name company,g.code segment,t.region,(SELECT name FROM employee WHERE key=stap.team_leader_on(t.key,CURRENT_DATE)) leader
   FROM sales_team t JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id WHERE t.active ORDER BY g.code,c.name,t.display_name`),
  query(`SELECT 'Director' role,d.employee_key,e.name,g.code segment,NULL company,NULL region,NULL team FROM director_scope d JOIN employee e ON e.key=d.employee_key JOIN segment g ON g.id=d.segment_id WHERE CURRENT_DATE BETWEEN d.valid_from AND d.valid_to
   UNION ALL SELECT 'Sales Manager',m.employee_key,e.name,g.code,c.name,m.region,NULL FROM manager_scope_rule m JOIN employee e ON e.key=m.employee_key JOIN segment g ON g.id=m.segment_id JOIN company c ON c.id=m.company_id WHERE CURRENT_DATE BETWEEN m.valid_from AND m.valid_to
   UNION ALL SELECT 'Team Leader',l.employee_key,e.name,NULL,NULL,NULL,l.team_key FROM team_leader l JOIN employee e ON e.key=l.employee_key WHERE CURRENT_DATE BETWEEN l.valid_from AND l.valid_to`)]);
 return {people:people.rows,segments:segments.rows,companies:companies.rows,regions:regions.rows.map(r=>r.code),teams:teams.rows,holders:holders.rows,roles:['Director','Sales Manager','Team Leader','Salesperson','CCO','CFO','CEO']};
}

// The person: an existing employee, or a new one by name (a new hire not yet in the records).
async function personOf(db,{employeeKey,newPerson},role){
 if(newPerson&&String(newPerson.name||'').trim()){
  const name=String(newPerson.name).trim().replace(/\s+/g,' ');if(name.length<2||name.length>100)fail('Enter the new person\'s name (2–100 characters).');
  if((await db.query('SELECT 1 FROM employee WHERE lower(name)=lower($1)',[name])).rowCount)fail(`${name} is already in the employee list: choose them there.`,409);
  const key=(await db.query('SELECT coalesce(max(key),0)+1 k FROM employee WHERE key<9000')).rows[0].k;
  if(key>=9000)fail('No free employee number is left.');
  await db.query("INSERT INTO employee(key,name,primary_role,status,hire_date,notes) VALUES($1,$2,$3,'Active',$4,'Added by the Admin')",[key,name,PRIMARY[role]||'Salesperson',newPerson.hireDate?isoDate(newPerson.hireDate):null]);
  return {key,name,created:true};
 }
 const key=Number(employeeKey);if(!Number.isInteger(key)||key<=0)fail('Choose the person.');
 const e=(await db.query('SELECT key,name,status FROM employee WHERE key=$1',[key])).rows[0];if(!e)fail('Employee not found.',404);
 if(['Left','Inactive'].includes(e.status))fail(`${e.name} is ${e.status} in the employee records.`);
 return {key:e.key,name:e.name,created:false};
}
// A login for the person with the role (one account per person; a second role goes on the same account).
async function grantRole(db,person,role){
 if((await db.query('SELECT 1 FROM role_assignment WHERE employee_key=$1 AND role=$2 AND active',[person.key,role])).rowCount)return null;
 let u=(await db.query('SELECT user_id id FROM role_assignment WHERE employee_key=$1 ORDER BY active DESC,created_at DESC LIMIT 1',[person.key])).rows[0]
  ||(await db.query('SELECT id FROM app_user WHERE external_code=$1',['EMP-'+person.key])).rows[0];
 if(!u)u=(await db.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,NULL) RETURNING id',['EMP-'+person.key,person.name])).rows[0];
 else await db.query('UPDATE app_user SET active=true,row_version=row_version+1 WHERE id=$1 AND NOT active',[u.id]);
 return (await db.query('INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,$2,$3) RETURNING id,user_id',[u.id,role,person.key])).rows[0];
}
// Deactivate a role; the account itself is deactivated (sessions ended) when it holds no other active role.
async function dropRole(db,employeeKey,role){
 const r=(await db.query('UPDATE role_assignment SET active=false,row_version=row_version+1 WHERE employee_key=$1 AND role=$2 AND active RETURNING user_id',[employeeKey,role])).rows[0];
 if(!r)return null;
 const left=(await db.query('SELECT 1 FROM role_assignment WHERE user_id=$1 AND active',[r.user_id])).rowCount;
 if(!left){await db.query('UPDATE app_user SET active=false,row_version=row_version+1 WHERE id=$1',[r.user_id]);await db.query('UPDATE app_session SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[r.user_id]);}
 return {userId:r.user_id,accountDeactivated:!left};
}

// ------------------------------------------------------------------ organisation rows (dated, never deleted)
async function scopeIds(db,role,scope){
 if(role==='Director'){const s=(await db.query('SELECT id,code FROM segment WHERE code=$1 OR id::text=$1',[String(scope?.segment||'')])).rows[0];if(!s)fail('Choose the segment.');return {segment:s};}
 if(role==='Sales Manager'){
  const s=(await db.query('SELECT id,code FROM segment WHERE code=$1 OR id::text=$1',[String(scope?.segment||'')])).rows[0];if(!s)fail('Choose the segment.');
  const c=(await db.query('SELECT id,name,code FROM company WHERE name=$1 OR code=$1 OR id::text=$1',[String(scope?.company||'')])).rows[0];if(!c)fail('Choose the company.');
  const region=scope?.region?String(scope.region):null;if(region&&!(await db.query('SELECT 1 FROM region WHERE code=$1',[region])).rowCount)fail('Choose the region.');
  return {segment:s,company:c,region};
 }
 if(role==='Team Leader'){const t=(await db.query('SELECT key,display_name,company_id,segment_id FROM sales_team WHERE key=$1 AND active',[String(scope?.team||'')])).rows[0];if(!t)fail('Choose the team.');return {team:t};}
 return {};
}
// Who holds a scope on a date (null = vacant).
async function holderOf(db,role,ids,date){
 if(role==='Director')return (await db.query('SELECT employee_key k FROM director_scope WHERE segment_id=$1 AND $2::date BETWEEN valid_from AND valid_to',[ids.segment.id,date])).rows[0]?.k??null;
 if(role==='Sales Manager')return (await db.query("SELECT employee_key k FROM manager_scope_rule WHERE company_id=$1 AND segment_id=$2 AND coalesce(region,'*')=coalesce($3,'*') AND $4::date BETWEEN valid_from AND valid_to",[ids.company.id,ids.segment.id,ids.region,date])).rows[0]?.k??null;
 if(role==='Team Leader')return (await db.query('SELECT employee_key k FROM team_leader WHERE team_key=$1 AND $2::date BETWEEN valid_from AND valid_to',[ids.team.key,date])).rows[0]?.k??null;
 return null;
}
const TABLE={Director:'director_scope','Sales Manager':'manager_scope_rule','Team Leader':'team_leader'};
// End a person's scope rows of a role from `date` on (valid_to = date − 1). Rows are never deleted: a row that
// starts on or after the date is kept as a one-day record and the next holder starts the day after (`late`).
async function endScopes(db,role,employeeKey,date){
 const t=TABLE[role];
 const rows=(await db.query(`SELECT *,valid_from::text vf,valid_to::text vt,valid_from>=$2::date late FROM ${t} WHERE employee_key=$1 AND valid_to>=$2::date FOR UPDATE`,[employeeKey,date])).rows;
 for(const r of rows)await db.query(r.late?`UPDATE ${t} SET valid_to=valid_from WHERE id=$1`:`UPDATE ${t} SET valid_to=$2::date-1 WHERE id=$1`,r.late?[r.id]:[r.id,date]);
 return rows;
}
const dayAfter=async(db,date)=>(await db.query('SELECT ($1::date+1)::text d',[date])).rows[0].d;
async function startScope(db,role,key,ids,date){
 if(role==='Director')await db.query('INSERT INTO director_scope(employee_key,segment_id,valid_from) VALUES($1,$2,$3)',[key,ids.segment.id,date]);
 else if(role==='Sales Manager')await db.query('INSERT INTO manager_scope_rule(employee_key,company_id,segment_id,region,valid_from) VALUES($1,$2,$3,$4,$5)',[key,ids.company.id,ids.segment.id,ids.region,date]);
 else if(role==='Team Leader')await db.query('INSERT INTO team_leader(team_key,employee_key,valid_from) VALUES($1,$2,$3)',[ids.team.key,key,date]);
}

// ------------------------------------------------------------------ open planning cycles follow
// The cycle nodes a role + scope maps to: the Director node of the segment, the Manager node(s) of that person in
// the company-channel, the Team node of the team.
async function cycleNodes(db,cycleId,role,ids,holderKey){
 if(role==='Director')return (await db.query("SELECT * FROM org_node WHERE cycle_id=$1 AND is_active AND node_type='DIRECTOR' AND segment_id=$2",[cycleId,ids.segment.id])).rows;
 if(role==='Team Leader')return (await db.query("SELECT * FROM org_node WHERE cycle_id=$1 AND is_active AND node_type='TEAM' AND team_key=$2",[cycleId,ids.team.key])).rows;
 if(role==='Sales Manager')return holderKey===null?[]:(await db.query("SELECT * FROM org_node WHERE cycle_id=$1 AND is_active AND node_type='MANAGER' AND segment_id=$2 AND company_id=$3 AND responsible_employee_key=$4",[cycleId,ids.segment.id,ids.company.id,holderKey])).rows;
 return [];
}
// Hand the cycle nodes from `fromKey` (or a vacant slot) to `toKey` (or leave them vacant): responsible person, the
// scope owner, pending approvals addressed to the old person, open "act as" periods held by the old person; a filled
// slot ends anyone acting for it (D-73). Allocations and statuses are not touched: the new owner continues the plan.
async function handOver(db,actor,{role,ids,fromKey,toKey,toName,reason}){
 const out=[];
 for(const c of (await db.query(`SELECT * FROM planning_cycle WHERE ${OPEN_CYCLE}`)).rows){
  for(const n of await cycleNodes(db,c.id,role,ids,fromKey)){
   if(n.responsible_employee_key!==null&&n.responsible_employee_key!==fromKey)continue;   // someone else holds it in that cycle
   if(toKey!==null&&n.node_type==='TEAM'){const other=(await db.query("SELECT name FROM org_node WHERE cycle_id=$1 AND is_active AND node_type='TEAM' AND responsible_employee_key=$2 AND id<>$3",[c.id,toKey,n.id])).rows[0];
    if(other)fail(`${toName} already leads ${other.name} in the ${c.planning_year} plan.`,409);}
   const name=n.node_type==='DIRECTOR'?`${ids.segment.code} · ${toName??'—'}`:n.node_type==='MANAGER'&&toName?n.name.replace(/^[^·]*·/,`${toName} ·`):n.name;
   await db.query('UPDATE org_node SET responsible_employee_key=$2,name=$3,row_version=row_version+1 WHERE id=$1',[n.id,toKey,name]);
   await db.query('UPDATE scope_state SET owner_employee_key=$3,row_version=row_version+1 WHERE cycle_id=$1 AND org_node_id=$2',[c.id,n.id,toKey]);
   const approvals=fromKey!==null&&toKey!==null?(await db.query("UPDATE approval SET approver_employee_key=$3,row_version=row_version+1 WHERE cycle_id=$1 AND status='PENDING' AND approver_employee_key=$2 RETURNING id",[c.id,fromKey,toKey])).rowCount:0;
   const acting=fromKey!==null&&toKey!==null?(await db.query('UPDATE acting_assignment SET employee_key=$3 WHERE cycle_id=$1 AND ended_at IS NULL AND employee_key=$2 RETURNING id',[c.id,fromKey,toKey])).rowCount:0;
   if(toKey!==null)for(const a of (await db.query("UPDATE acting_assignment SET ended_at=now(),ended_by=$2,ended_reason='SLOT_FILLED' WHERE cycle_id=$1 AND org_node_id=$3 AND ended_at IS NULL RETURNING *",[c.id,actor.id,n.id])).rows)
    await cycleAudit(db,actor,{action:'ACTING_ENDED',entityType:'org_node',entityId:n.id,cycleId:c.id,version:c.current_version,before:{actingEmployee:a.employee_key,actingAs:a.acting_as},after:{reason:'SLOT_FILLED',responsible:toKey}});
   await cycleAudit(db,actor,{action:'RESPONSIBLE_CHANGED',entityType:'org_node',entityId:n.id,cycleId:c.id,version:c.current_version,before:{responsible:n.responsible_employee_key,name:n.name},after:{responsible:toKey,name,pendingApprovalsMoved:approvals,actingMoved:acting},comment:reason,scope:{node:n.id,role}});
   out.push({cycle:c.planning_year,node:n.id,name});
  }
 }
 return out;
}

// ------------------------------------------------------------------ the four Admin actions
// Add a role with its scope. A scope that someone already holds is taken with Replace, not here.
export async function addRoleAccount(actor,{role,employeeKey,newPerson,scope,from},log){
 requireAdmin(actor);
 if(GROUP_ROLES.includes(role))fail('Add the CCO, CFO and CEO by name in the C-level form.');
 if(!SCOPED.includes(role))fail('Choose the role.');
 return transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261027)');
  const date=from?isoDate(from):await today(db),ids=await scopeIds(db,role,scope),person=await personOf(db,{employeeKey,newPerson},role);
  let cycles=[];
  if(role!=='Salesperson'){
   const held=await holderOf(db,role,ids,date);
   if(held===person.key)fail(`${person.name} already holds this scope.`,409);
   if(held!==null){const n=(await db.query('SELECT name FROM employee WHERE key=$1',[held])).rows[0]?.name;fail(`${n} holds this scope. Use Replace to hand it over.`,409);}
   if(role==='Team Leader'&&(await db.query('SELECT 1 FROM team_leader WHERE employee_key=$1 AND $2::date BETWEEN valid_from AND valid_to',[person.key,date])).rowCount)fail(`${person.name} already leads a team. Change their scope instead.`,409);
   await startScope(db,role,person.key,ids,date);
   cycles=await handOver(db,actor,{role,ids,fromKey:null,toKey:person.key,toName:person.name,reason:`${person.name} added as ${role}`});
  }
  const r=await grantRole(db,person,role);
  const what=`${person.name} added as ${role}${describe(role,ids)}${person.created?' (new employee record)':''}.`+(role==='Sales Manager'&&!cycles.length?' Open plans keep their structure: the teams of this area stay where they are in them (D-77).':'');
  await log(db,'account_role_added',{recipientId:r?.user_id||null,comment:what,details:{role,employeeKey:person.key,scope:plain(ids),from:date,cycles}});
  await cycleAudit(db,actor,{action:'ROLE_ASSIGNED',entityType:'role_assignment',entityId:r?.id||null,cycleId:null,after:{role,employeeKey:person.key,name:person.name,scope:plain(ids),from:date,cycles},comment:what});
  return {ok:true,employeeKey:person.key,userId:r?.user_id||null,cycles,message:what,summary:{kind:'ADDED',name:person.name,role,scope:plain(ids),created:person.created,keptStructure:role==='Sales Manager'&&!cycles.length}};
 });
}
// Replace a person in a role: the new person takes over every scope of that role (and the plan in progress in open
// cycles); the old role is ended and the old account deactivated when it has no other role. History is kept.
export async function replacePerson(actor,{role,from:fromKey,employeeKey,newPerson,date:on,leftCompany=false},log){
 requireAdmin(actor);
 if(!NODE[role])fail('Replace works for Directors, Sales Managers and Team Leaders. For a salesperson, deactivate the login.');
 return transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261027)');
  const date=on?isoDate(on):await today(db),oldKey=Number(fromKey);
  const old=(await db.query('SELECT key,name FROM employee WHERE key=$1',[oldKey])).rows[0];if(!old)fail('Choose the person to replace.');
  const person=await personOf(db,{employeeKey,newPerson},role);
  if(person.key===old.key)fail('Choose a different person.');
  const rows=await endScopes(db,role,old.key,date);
  if(!rows.length)fail(`${old.name} holds no ${role} scope on ${date}.`,409);
  const cycles=[];
  for(const r of rows){
   const ids=role==='Director'?{segment:(await db.query('SELECT id,code FROM segment WHERE id=$1',[r.segment_id])).rows[0]}
    :role==='Sales Manager'?{segment:(await db.query('SELECT id,code FROM segment WHERE id=$1',[r.segment_id])).rows[0],company:(await db.query('SELECT id,name FROM company WHERE id=$1',[r.company_id])).rows[0],region:r.region}
    :{team:(await db.query('SELECT key,display_name,company_id,segment_id FROM sales_team WHERE key=$1',[r.team_key])).rows[0]};
   const start=r.late?await dayAfter(db,r.vf):date;
   await startScope(db,role,person.key,ids,start);
   cycles.push(...await handOver(db,actor,{role,ids,fromKey:old.key,toKey:person.key,toName:person.name,reason:`${old.name} replaced by ${person.name} as ${role}`}));
  }
  const dropped=await dropRole(db,old.key,role),granted=await grantRole(db,person,role);
  if(leftCompany)await db.query("UPDATE employee SET status='Left',leave_date=coalesce(leave_date,$2::date),row_version=row_version+1 WHERE key=$1",[old.key,date]);
  const what=`${old.name} replaced by ${person.name} as ${role} from ${date}${dropped?.accountDeactivated?`; ${old.name}'s account deactivated`:''}${leftCompany?`; ${old.name} marked as left`:''}.`;
  await log(db,'account_replaced',{recipientId:granted?.user_id||null,comment:what,details:{role,from:old.key,to:person.key,date,cycles,scopes:rows.length}});
  await cycleAudit(db,actor,{action:'PERSON_REPLACED',entityType:'role_assignment',entityId:granted?.id||null,cycleId:null,before:{role,employeeKey:old.key,name:old.name,userId:dropped?.userId||null},after:{role,employeeKey:person.key,name:person.name,from:date,cycles,leftCompany:!!leftCompany},comment:what});
  return {ok:true,employeeKey:person.key,cycles,accountDeactivated:!!dropped?.accountDeactivated,message:what,summary:{kind:'REPLACED',old:old.name,name:person.name,role,date,deactivated:!!dropped?.accountDeactivated,left:!!leftCompany}};
 });
}
// Move a person's role to another scope (e.g. a Team Leader to another team). The old scope becomes vacant.
export async function changeScope(actor,{role,employeeKey,scope,from},log){
 requireAdmin(actor);
 if(!NODE[role])fail('Only Directors, Sales Managers and Team Leaders have a scope to change.');
 return transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261027)');
  const date=from?isoDate(from):await today(db),key=Number(employeeKey);
  const p=(await db.query('SELECT key,name FROM employee WHERE key=$1',[key])).rows[0];if(!p)fail('Employee not found.',404);
  if(!(await db.query('SELECT 1 FROM role_assignment WHERE employee_key=$1 AND role=$2 AND active',[key,role])).rowCount)fail(`${p.name} has no active ${role} role.`,409);
  const ids=await scopeIds(db,role,scope),held=await holderOf(db,role,ids,date);
  if(held!==null&&held!==key){const n=(await db.query('SELECT name FROM employee WHERE key=$1',[held])).rows[0]?.name;fail(`${n} holds that scope. Replace them, or change their scope first.`,409);}
  if(held===key)fail(`${p.name} already holds that scope.`,409);
  const rows=await endScopes(db,role,key,date),cycles=[];
  for(const r of rows){const old=role==='Director'?{segment:(await db.query('SELECT id,code FROM segment WHERE id=$1',[r.segment_id])).rows[0]}:role==='Sales Manager'?{segment:(await db.query('SELECT id,code FROM segment WHERE id=$1',[r.segment_id])).rows[0],company:(await db.query('SELECT id,name FROM company WHERE id=$1',[r.company_id])).rows[0],region:r.region}:{team:{key:r.team_key}};
   cycles.push(...await handOver(db,actor,{role,ids:old,fromKey:key,toKey:null,toName:null,reason:`${p.name} moved to another scope`}));}
  const start=date;
  await startScope(db,role,key,ids,start);
  cycles.push(...await handOver(db,actor,{role,ids,fromKey:null,toKey:key,toName:p.name,reason:`${p.name} given a new scope`}));
  const what=`${p.name} (${role}) now covers${describe(role,ids)} from ${date}.`;
  await log(db,'account_scope_changed',{comment:what,details:{role,employeeKey:key,scope:plain(ids),from:date,cycles}});
  await cycleAudit(db,actor,{action:'SCOPE_CHANGED',entityType:'employee',entityId:null,cycleId:null,before:{scopes:rows.map(plainRow)},after:{role,employeeKey:key,scope:plain(ids),from:date,cycles},comment:what});
  return {ok:true,cycles,message:what,summary:{kind:'SCOPE',name:p.name,role,scope:plain(ids),date}};
 });
}
// Remove a role from a person (e.g. a Team Leader goes back to selling). Their scope becomes vacant.
export async function removeRole(actor,{role,employeeKey,from},log){
 requireAdmin(actor);
 if(!SCOPED.includes(role))fail('Choose the role to remove.');
 return transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261027)');
  const date=from?isoDate(from):await today(db),key=Number(employeeKey);
  const p=(await db.query('SELECT key,name FROM employee WHERE key=$1',[key])).rows[0];if(!p)fail('Employee not found.',404);
  const rows=NODE[role]?await endScopes(db,role,key,date):[],cycles=[];
  for(const r of rows){const ids=role==='Director'?{segment:(await db.query('SELECT id,code FROM segment WHERE id=$1',[r.segment_id])).rows[0]}:role==='Sales Manager'?{segment:(await db.query('SELECT id,code FROM segment WHERE id=$1',[r.segment_id])).rows[0],company:(await db.query('SELECT id,name FROM company WHERE id=$1',[r.company_id])).rows[0],region:r.region}:{team:{key:r.team_key}};
   cycles.push(...await handOver(db,actor,{role,ids,fromKey:key,toKey:null,toName:null,reason:`${p.name} no longer ${role}`}));}
  const dropped=await dropRole(db,key,role);if(!dropped&&!rows.length)fail(`${p.name} has no active ${role} role.`,409);
  const what=`${p.name} is no longer ${role} from ${date}${dropped?.accountDeactivated?'; account deactivated':''}.`;
  await log(db,'account_role_removed',{recipientId:dropped?.userId||null,comment:what,details:{role,employeeKey:key,from:date,cycles}});
  await cycleAudit(db,actor,{action:'ROLE_REMOVED',entityType:'employee',entityId:null,cycleId:null,before:{role,employeeKey:key,scopes:rows.map(plainRow)},after:{from:date,cycles,accountDeactivated:!!dropped?.accountDeactivated},comment:what});
  return {ok:true,cycles,message:what,summary:{kind:'REMOVED',name:p.name,role,date,deactivated:!!dropped?.accountDeactivated}};
 });
}
const describe=(role,ids)=>role==='Director'?` for ${ids.segment.code}`:role==='Sales Manager'?` for ${ids.company.name} ${ids.segment.code} · ${ids.region||'any region'}`:role==='Team Leader'?` of ${ids.team.display_name||ids.team.key}`:'';
const plain=ids=>({segment:ids.segment?.code,company:ids.company?.name,companyCode:ids.company?.code??null,region:ids.region,team:ids.team?.key,teamName:ids.team?.display_name??null});
const plainRow=r=>({segment:r.segment_id,company:r.company_id,region:r.region,team:r.team_key,from:r.vf,to:r.vt});
