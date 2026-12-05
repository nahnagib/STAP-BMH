// ADMIN_ONLY_STRUCTURE Parts 1–2 (D-154, D-156): teams and people are created and changed by the Admin only — on the
// People & Teams page (here) or with the structure upload (structure-upload.mjs). Both use the same model and the same
// checks (checkStructure, the README rules of STAP_Template_Structure.xlsx), so a problem the upload reports is the
// problem the page refuses. Nothing is ever deleted that has history: a person is set Left, a team is Closed.
// Every save is audited with before/after; a change that touches an open plan built from the people structure asks
// for a confirmation first (409 CONFIRM_STRUCTURE naming the plans), plans still in Admin setup follow it at once.
import {query,transaction,fail} from './db.mjs';
import {requireStructureAdmin} from './policy.mjs';
import {cycleAudit} from './cycle/audit.mjs';

export const COMPANIES={MAJAAL:'Majaal',TIKA:'Tika',GROUP:'Group'},SEGMENTS=['B2B','B2C'],PERSON_STATUS=['Active','Left','Inactive'],TEAM_STATUS=['Active','Closed'];
const PREFIX={MAJAAL:'MJ',TIKA:'TK'};
export const companyCode=v=>{const s=String(v??'').trim().toUpperCase();return s==='MAJAAL'||s==='MAJAL'?'MAJAAL':s==='TIKA'||s==='TEKA'?'TIKA':s==='GROUP'?'GROUP':null;};
const isMonth=s=>/^\d{4}-(0[1-9]|1[0-2])$/.test(s),isDay=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const isEmail=s=>/^\S+@\S+\.\S+$/.test(s);
const TEAM_KEY=/^(MJ|TK)-[A-Z]+-[A-Z0-9-]+$/;
const lastDay=m=>{const [y,mo]=m.split('-').map(Number);return new Date(Date.UTC(y,mo,0)).toISOString().slice(0,10);};
// The employee record's role code from a position title (display text otherwise; D-147)
export const primaryRole=title=>{const s=String(title||'').toLowerCase();return /director/.test(s)?'Director':/leader/.test(s)?'Teamleader':/manager/.test(s)?'SalesManager':'Salesperson';};

// ---------------------------------------------------------------- the checks (pure)
// teams: [{key,name,company,segment,city,leader,status,validFrom,row,sheet}]; people: [{key,name,email,company,segment,
// team,reportsTo,title,seller,status,joining,leftMonth,odoo,row,sheet}] (normalised: company code, keys as numbers).
// Returns problems [{level:'error'|'warning', code, sheet, row, key, name, ...}] — the README rules of the template.
export function checkStructure({teams,people}){
 const out=[],add=(level,code,x,extra={})=>out.push({level,code,sheet:x.sheet||null,row:x.row??null,key:x.key??null,name:x.name??null,...extra});
 const tk=new Map(),pk=new Map();
 for(const t of teams){if(tk.has(t.key))add('error','DUPLICATE_TEAM_KEY',t);else tk.set(t.key,t);}
 for(const p of people){if(pk.has(p.key))add('error','DUPLICATE_PERSON_KEY',p);else pk.set(p.key,p);}
 for(const t of teams){
  if(!t.key||!TEAM_KEY.test(t.key))add('error','TEAM_KEY_FORMAT',t);
  if(!t.name)add('error','NAME_MISSING',t);
  if(!t.company||t.company==='GROUP')add('error','TEAM_COMPANY',t);
  else if(t.key&&TEAM_KEY.test(t.key)&&!t.key.startsWith(PREFIX[t.company]+'-'))add('error','TEAM_KEY_COMPANY',t,{prefix:PREFIX[t.company]});
  if(!SEGMENTS.includes(t.segment))add('error','SEGMENT',t);
  if(!TEAM_STATUS.includes(t.status))add('error','TEAM_STATUS',t);
  if(t.validFrom&&!isMonth(t.validFrom))add('error','MONTH_FORMAT',t,{field:'validFrom'});
  if(t.leader!==null&&t.leader!==undefined){const l=pk.get(t.leader);if(!l)add('error','LEADER_MISSING',t,{leader:t.leader});else if(l.status!=='Active'&&t.status==='Active')add('error','LEADER_NOT_ACTIVE',t,{leader:t.leader});}
 }
 for(const p of people){
  if(!Number.isInteger(p.key)||p.key<1||p.key>=9000)add('error','PERSON_KEY',p);
  if(!p.name)add('error','NAME_MISSING',p);
  if(p.email&&!isEmail(p.email))add('error','EMAIL_FORMAT',p);
  if(!p.company)add('error','PERSON_COMPANY',p);
  if(!SEGMENTS.includes(p.segment))add('error','SEGMENT',p);
  if(!PERSON_STATUS.includes(p.status))add('error','PERSON_STATUS',p);
  if(p.joining&&!isDay(p.joining))add('error','DATE_FORMAT',p,{field:'joining'});
  if(p.leftMonth&&!isMonth(p.leftMonth))add('error','MONTH_FORMAT',p,{field:'leftMonth'});
  if(p.status==='Left'&&!p.leftMonth)add('warning','LEFT_NO_MONTH',p);
  if(p.reportsTo===p.key)add('error','SELF',p);
  else if(p.reportsTo){const m=pk.get(p.reportsTo);if(!m)add('error','MANAGER_MISSING',p,{reportsTo:p.reportsTo});else if(m.status!=='Active'&&p.status==='Active')add('error','MANAGER_NOT_ACTIVE',p,{reportsTo:p.reportsTo});}
  if(p.team){const t=tk.get(p.team);if(!t)add('error','TEAM_MISSING',p,{team:p.team});
   else{if(t.status!=='Active'&&p.status==='Active'&&p.seller)add('error','SELLER_TEAM_CLOSED',p,{team:p.team});
    if(t.company&&p.company&&p.company!=='GROUP'&&t.company!==p.company)add('warning','TEAM_OTHER_COMPANY',p,{team:p.team});
    if(t.segment&&p.segment&&t.segment!==p.segment)add('warning','TEAM_OTHER_SEGMENT',p,{team:p.team});}}
  else if(p.seller&&p.status==='Active')add('error','SELLER_WITHOUT_TEAM',p);
  if(p.company==='GROUP'&&p.reportsTo)add('warning','GROUP_NOT_TOP',p);
 }
 // loops (A→B→A): each person once
 const flagged=new Set();
 for(const p of people){const seen=[p.key];let c=p;
  while(c?.reportsTo&&c.reportsTo!==c.key){if(seen.includes(c.reportsTo)){const loop=seen.slice(seen.indexOf(c.reportsTo));if(!loop.some(k=>flagged.has(k))){loop.forEach(k=>flagged.add(k));add('error','LOOP',p,{loop});}break;}seen.push(c.reportsTo);c=pk.get(c.reportsTo);}}
 return out;
}
// What a change may not break: problems after it that were not there before (other rows' old problems never block a save).
const sig=p=>`${p.code}|${p.key}`;
export function newProblems(before,after){const had=new Set(before.map(sig));return after.filter(p=>p.level==='error'&&!had.has(sig(p)));}

// ---------------------------------------------------------------- the stored structure
const teamOf=r=>({key:r.key,name:r.display_name,company:r.company_code,segment:r.segment_code,city:r.city,leader:r.leader??null,status:r.active?'Active':'Closed',
 validFrom:r.valid_from?String(r.valid_from instanceof Date?r.valid_from.toISOString():r.valid_from).slice(0,7):null,source:r.created_source??null,version:r.row_version,
 people:r.people??0,history:!!r.history});
const personOf=r=>({key:r.key,name:r.name,email:r.email??null,company:r.structure_company??null,segment:r.structure_segment??null,team:r.team_label??null,reportsTo:r.reports_to_key??null,
 title:r.role_title??null,seller:!!r.is_seller,status:r.status,joining:r.hire_date?String(r.hire_date instanceof Date?r.hire_date.toISOString():r.hire_date).slice(0,10):null,
 leftMonth:r.leave_date?String(r.leave_date instanceof Date?r.leave_date.toISOString():r.leave_date).slice(0,7):null,odoo:r.odoo_user_ids??null,version:r.row_version,inStructure:!!r.structure_updated_at});
export async function loadStructure(db){
 const teams=(await db.query(`SELECT t.*,c.code company_code,g.code segment_code,
   (SELECT employee_key FROM team_leader l WHERE l.team_key=t.key AND l.valid_to>=CURRENT_DATE ORDER BY valid_from LIMIT 1) leader,   -- today's, else the next one
   (SELECT count(*)::int FROM employee e WHERE e.team_label=t.key AND e.status='Active') people,
   EXISTS(SELECT 1 FROM org_node n WHERE n.team_key=t.key) OR EXISTS(SELECT 1 FROM plan_node n WHERE n.team_key=t.key) OR EXISTS(SELECT 1 FROM seat s WHERE s.team_key=t.key)
    OR EXISTS(SELECT 1 FROM actual_salesperson_month a WHERE a.team_key=t.key) OR EXISTS(SELECT 1 FROM team_leader l WHERE l.team_key=t.key) OR EXISTS(SELECT 1 FROM employee e WHERE e.team_label=t.key) history
  FROM sales_team t JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id ORDER BY g.code,c.code,t.display_name`)).rows.map(teamOf);
 const people=(await db.query('SELECT * FROM employee WHERE structure_updated_at IS NOT NULL OR reports_to_key IS NOT NULL ORDER BY (status=\'Active\') DESC,name')).rows.map(personOf);
 return {teams,people};
}
// The Admin's name for "Ask the Admin" (an active Admin account; real accounts before test ones)
export async function adminContact(db=null){
 const q=db?db.query.bind(db):query;
 const r=(await q(`SELECT u.display_name name FROM role_assignment r JOIN app_user u ON u.id=r.user_id WHERE r.role='Admin' AND r.active AND u.active ORDER BY u.test_account,u.display_name LIMIT 1`)).rows[0];
 return r?{name:r.name}:null;
}

// ---------------------------------------------------------------- open plans a change touches
// Open plans built from the people structure (config structure = REPORTS_TO): those still in Admin setup with nothing
// split follow the structure at once (rebuilt, lib/cycle/cycle.mjs#followStructure); later ones keep their tree.
export async function openPlans(db){
 return (await db.query(`SELECT id,name,status FROM planning_cycle WHERE deleted_at IS NULL AND archived_at IS NULL AND config->>'structure'='REPORTS_TO'
  AND status IN ('ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW') ORDER BY created_at`)).rows.map(r=>({id:r.id,name:r.name,status:r.status,follows:r.status==='ADMIN_SETUP'}));
}
// A change "touches the plans" when it moves someone, adds/removes a person, or changes who sells.
const PLAN_FIELDS=['reportsTo','status','seller','company','segment','team'];
async function confirmPlans(db,changes,confirm,extra={}){
 if(!changes.some(c=>c.before?PLAN_FIELDS.some(f=>String(c.before[f]??'')!==String(c.after?.[f]??'')):c.after?.status==='Active'))return [];   // a new person who already left changes no plan
 const plans=await openPlans(db);
 if(plans.length&&!confirm)fail('This changes open plans: confirm the change.',409,{code:'CONFIRM_STRUCTURE',plans,...extra});
 return plans;
}

// ---------------------------------------------------------------- reading (Admin)
export async function peopleAndTeams(actor){
 requireStructureAdmin(actor);
 const s=await loadStructure({query}),problems=checkStructure(s);
 // Part 1.5: teams Directors created inside plans before D-154 (kept; listed for the Admin to check, rename or close)
 const byDirector=(await query(`SELECT a.created_at,a.actor_name,a.acting_role,c.id plan_id,c.name plan,n.id node,n.name,n.is_active FROM audit_event a JOIN planning_cycle c ON c.id=a.cycle_id
  JOIN org_node n ON n.id=a.entity_id WHERE a.action='TEAM_CREATED' AND a.acting_role<>'Admin' AND c.deleted_at IS NULL ORDER BY a.created_at`)).rows
  .map(r=>({node:r.node,name:r.name,active:r.is_active,plan:{id:r.plan_id,name:r.plan},by:r.actor_name,role:r.acting_role,at:r.created_at}));
 const requests=(await import('./cycle/hire-requests.mjs')).requestList;
 return {...s,problems,byDirector,openPlans:await openPlans({query}),requests:await requests({query})};
}

// ---------------------------------------------------------------- saving (Admin)
const clean=v=>{const s=String(v??'').trim();return s===''?null:s;};
const keyNum=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(String(v).trim());return Number.isInteger(n)?n:NaN;};
export function teamInput(d,key=null){
 return {key:clean(key??d.key)?.toUpperCase()??null,name:clean(d.name),company:companyCode(d.company),segment:clean(d.segment)?.toUpperCase()??null,city:clean(d.city),
  leader:keyNum(d.leader),status:clean(d.status)||'Active',validFrom:clean(d.validFrom)};
}
export function personInput(d,key=null){
 const seller=d.seller===true||/^(yes|true|1|نعم)$/i.test(String(d.seller??'').trim());
 return {key:keyNum(key??d.key),name:clean(d.name),email:clean(d.email)?.toLowerCase()??null,company:companyCode(d.company),segment:clean(d.segment)?.toUpperCase()??null,
  team:clean(d.team)?.toUpperCase()??null,reportsTo:keyNum(d.reportsTo),title:clean(d.title),seller,status:clean(d.status)||'Active',
  joining:clean(d.joining),leftMonth:clean(d.leftMonth),odoo:clean(d.odoo)};
}
const refuse=list=>fail(list.map(p=>`${p.name??p.key??''}: ${p.code}`).join(' · '),422,{code:'STRUCTURE_PROBLEMS',problems:list});
// Write one team / one person (shared with the upload's load)
export async function writeTeam(db,actor,t,{source='PAGE'}={}){
 const r=(await db.query(`INSERT INTO sales_team(key,name,display_name,company_id,segment_id,region,city,active,valid_from,closed_at,created_by,created_source)
   SELECT $1,$2,$2,c.id,g.id,NULL,$3,$4,$5::date,CASE WHEN $4 THEN NULL ELSE now() END,$6,$7 FROM company c,segment g WHERE c.code=$8 AND g.code=$9
  ON CONFLICT (key) DO UPDATE SET display_name=excluded.display_name,city=excluded.city,active=excluded.active,valid_from=coalesce(excluded.valid_from,sales_team.valid_from),
   closed_at=CASE WHEN excluded.active THEN NULL ELSE coalesce(sales_team.closed_at,now()) END,company_id=excluded.company_id,segment_id=excluded.segment_id,row_version=sales_team.row_version+1 RETURNING key`,
  [t.key,t.name,t.city,t.status==='Active',t.validFrom?t.validFrom+'-01':null,actor.id,source,t.company,t.segment])).rows[0];
 if(!r)fail('Unknown company or segment.',422);
 // the leader from the team's first month (or today): the current leader's period ends the day before
 const cur=(await db.query('SELECT employee_key FROM team_leader WHERE team_key=$1 AND valid_to>=CURRENT_DATE ORDER BY valid_from LIMIT 1',[t.key])).rows[0]?.employee_key??null;
 if((t.leader??null)!==cur){
  const from=t.validFrom&&t.validFrom+'-01'>new Date().toISOString().slice(0,10)?t.validFrom+'-01':new Date().toISOString().slice(0,10);
  await db.query('DELETE FROM team_leader WHERE team_key=$1 AND valid_from>=$2',[t.key,from]);
  await db.query('UPDATE team_leader SET valid_to=($2::date-1) WHERE team_key=$1 AND valid_to>=$2',[t.key,from]);
  if(t.leader)await db.query('INSERT INTO team_leader(team_key,employee_key,valid_from) VALUES($1,$2,$3)',[t.key,t.leader,from]);
 }
}
export async function writePerson(db,p){
 await db.query(`INSERT INTO employee(key,name,primary_role,status) VALUES($1,$2,$3,$4) ON CONFLICT (key) DO UPDATE SET name=excluded.name,status=excluded.status`,[p.key,p.name,primaryRole(p.title),p.status]);
}
export async function writeLines(db,p){
 await db.query(`UPDATE employee SET reports_to_key=$2,role_title=$3,is_seller=$4,team_label=$5,structure_company=$6,structure_segment=$7,email=$8,odoo_user_ids=$9,
   hire_date=coalesce($10::date,hire_date),leave_date=CASE WHEN $11::date IS NULL THEN (CASE WHEN status='Left' THEN leave_date ELSE NULL END) ELSE $11::date END,
   structure_updated_at=now(),row_version=row_version+1 WHERE key=$1`,
  [p.key,p.reportsTo,p.title,p.seller,p.team,p.company,p.segment,p.email,p.odoo,p.joining,p.leftMonth?lastDay(p.leftMonth):null]);
}
// The database never holds a reporting loop (checked inside the transaction, after the change)
export async function assertNoLoop(db){
 const r=(await db.query(`WITH RECURSIVE up(start,k,depth,path) AS (SELECT key,reports_to_key,1,ARRAY[key] FROM employee WHERE reports_to_key IS NOT NULL
   UNION ALL SELECT u.start,e.reports_to_key,u.depth+1,u.path||e.key FROM up u JOIN employee e ON e.key=u.k WHERE e.reports_to_key IS NOT NULL AND NOT e.key=ANY(u.path) AND u.depth<60)
   SELECT start FROM up WHERE k=start LIMIT 1`)).rows[0];
 if(r)fail('This would make a reporting loop (someone would report to themselves through others).',422,{code:'REPORTING_LOOP',key:r.start});
}
async function afterChange(db,actor){const {followStructure}=await import('./cycle/cycle.mjs');return followStructure(db,actor);}

// POST people-teams/teams {key,…} (create) · POST people-teams/teams/:key {…, version} (edit / close)
export async function saveTeam(actor,key,d={},{create=false}={}){
 requireStructureAdmin(actor);
 return transaction(async db=>{
  const s=await loadStructure(db),cur=s.teams.find(t=>t.key===(key||String(d.key||'').trim().toUpperCase()));
  if(create&&cur)fail(`Team ${cur.key} already exists.`,409,{code:'TEAM_EXISTS'});
  if(!create&&!cur)fail('Team not found.',404);
  if(!create&&d.version!==undefined&&String(cur.version)!==String(d.version))fail('This team changed since you opened it. Reload before saving.',409);
  const t=teamInput({...(cur||{}),...d},create?null:cur.key);
  if(!create&&t.company!==cur.company&&cur.history)fail('A team with history keeps its company. Close it and add a new team instead.',422,{code:'TEAM_COMPANY_LOCKED'});
  // closing: nobody active may stay in it
  if(cur&&cur.status==='Active'&&t.status==='Closed'&&cur.people)fail(`${cur.name} still has ${cur.people} active people. Move them first.`,409,{code:'TEAM_HAS_PEOPLE',people:cur.people});
  const next={teams:[...s.teams.filter(x=>x.key!==t.key),t],people:s.people};
  const bad=newProblems(checkStructure(s),checkStructure(next));if(bad.length)refuse(bad);
  await writeTeam(db,actor,t);
  await cycleAudit(db,actor,{action:create?'TEAM_ADDED':t.status==='Closed'&&cur.status==='Active'?'TEAM_CLOSED':'TEAM_CHANGED',entityType:'sales_team',entityId:null,before:cur||null,after:t,scope:{team:t.key}});
  return {ok:true,key:t.key,plans:await afterChange(db,actor)};
 });
}
// POST people-teams/teams/:key/delete — only a team with no people, no targets and no history at all; else close it
export async function deleteTeam(actor,key){
 requireStructureAdmin(actor);
 return transaction(async db=>{
  const t=(await loadStructure(db)).teams.find(x=>x.key===key);if(!t)fail('Team not found.',404);
  if(t.history)fail(`${t.name} has people, targets or history: close it instead (the history is kept).`,409,{code:'TEAM_HAS_HISTORY'});
  await db.query('DELETE FROM sales_team WHERE key=$1',[key]);
  await cycleAudit(db,actor,{action:'TEAM_DELETED',entityType:'sales_team',entityId:null,before:t,after:null,scope:{team:key}});
  return {ok:true};
 });
}
// POST people-teams/people {key,…} (create) · POST people-teams/people/:key {…, version, confirm} (edit, set Left)
export async function savePerson(actor,key,d={},{create=false}={}){
 requireStructureAdmin(actor);
 return transaction(async db=>{
  const s=await loadStructure(db),k=create?keyNum(d.key):keyNum(key);
  let cur=s.people.find(p=>p.key===k)||null;
  if(!cur&&!create){const e=(await db.query('SELECT * FROM employee WHERE key=$1',[k])).rows[0];if(!e)fail('Person not found.',404);cur=personOf(e);}
  if(create&&(cur||(await db.query('SELECT 1 FROM employee WHERE key=$1',[k])).rowCount))fail(`Person key ${k} is already used.`,409,{code:'PERSON_EXISTS'});
  if(!create&&d.version!==undefined&&String(cur.version)!==String(d.version))fail('This person changed since you opened it. Reload before saving.',409);
  const p=personInput({...(cur||{}),...d},k);
  if(p.status==='Active')p.leftMonth=null;
  // nobody active may report to a person who leaves
  if(cur&&cur.status==='Active'&&p.status!=='Active'){const under=s.people.filter(x=>x.reportsTo===k&&x.status==='Active');
   if(under.length)fail(`${under.length} people report to ${cur.name}: give them another manager first.`,409,{code:'HAS_REPORTS',people:under.map(x=>({key:x.key,name:x.name}))});}
  const next={teams:s.teams,people:[...s.people.filter(x=>x.key!==k),p]};
  const bad=newProblems(checkStructure(s),checkStructure(next));if(bad.length)refuse(bad);
  const names=new Map(s.people.map(x=>[x.key,x.name]));
  const plans=await confirmPlans(db,[{before:cur,after:p}],d.confirm,{person:{key:k,name:p.name},from:cur?.reportsTo?{key:cur.reportsTo,name:names.get(cur.reportsTo)||null}:null,to:p.reportsTo?{key:p.reportsTo,name:names.get(p.reportsTo)||null}:null});
  await writePerson(db,p);await writeLines(db,p);await assertNoLoop(db);
  await cycleAudit(db,actor,{action:create?'PERSON_ADDED':p.status!=='Active'&&cur?.status==='Active'?'PERSON_LEFT':cur&&cur.reportsTo!==p.reportsTo?'REPORTS_TO_CHANGED':'PERSON_CHANGED',
   entityType:'employee',entityId:null,before:cur,after:{...p,plans:plans.map(x=>x.name)},scope:{employee:k}});
  return {ok:true,key:k,plans:await afterChange(db,actor)};
 });
}
