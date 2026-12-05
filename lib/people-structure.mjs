// SPLIT_CLEANUP Part 4 (D-147): the people structure by "Reports to". Every person has one manager (reports_to_key);
// whoever has people reporting to them plans for them. Teams are only a label. Imported from the structure workbook
// (People + Org + Org_View: Sales_Target_Structure.xlsx), edited by the Admin (Admin › People), and used to build a new
// plan's tree (lib/cycle/cycle.mjs, seedFromReportsTo). Admin only; every change audited; loops refused on the server.
import {query,transaction,fail} from './db.mjs';
import {requireAdmin,requireStructureAdmin} from './policy.mjs';
import {readWorkbook,cellValue} from './xlsx-read.mjs';
import {cycleAudit} from './cycle/audit.mjs';

export const KIND='people_structure';
const PRIMARY_ROLE={Director:'Director',Manager:'SalesManager','Team Leader':'Teamleader',Salesperson:'Salesperson'};   // the employee record's codes
const COMPANY={majaal:'MAJAAL',tika:'TIKA'},SEGMENTS=['B2B','B2C'],VACANT_FROM=9001;
const keyIn=s=>{const m=String(s??'').match(/\((\d+)\)\s*$/);return m?Number(m[1]):null;};
const int=v=>{const n=Number(cellValue(v));return Number.isInteger(n)&&n>0?n:null;};

function sheet(wb,name){
 const ws=wb.getWorksheet(name);if(!ws)fail(`Sheet "${name}" is missing.`);
 const h=[],out=[];ws.getRow(1).eachCell((c,i)=>{h[i]=String(cellValue(c.value)??'').trim();});
 ws.eachRow((r,i)=>{if(i===1)return;const o={_row:i};r.eachCell({includeEmpty:true},(c,j)=>{if(h[j])o[h[j]]=cellValue(c.value);});if(Object.entries(o).some(([k,v])=>k!=='_row'&&v!==null&&v!==''&&v!==undefined&&v!==0))out.push(o);});
 return out;
}
// Pure: the structure the workbook describes, with every fill, skip and problem listed.
//  · import only Active people in B2B / B2C of a STAP company; skip Backoffice, Inter Company, other companies, people
//    who left or are inactive, and vacant seats (keys 9001+)
//  · Reports to = Org_View.ReportsTo; when it is missing or the person themself (a Manager / Team Leader row), the
//    DirectorKey of their team (listed as "filled"); a Director without a home team gets the segment of the teams they
//    direct and reports to nobody
//  · role title (text only): Director / Manager / Team Leader from the Org sheet, else Salesperson
export async function parseStructure(buffer){
 let wb;try{wb=await readWorkbook(buffer);}catch{fail('The file could not be read as an Excel workbook.');}
 const people=sheet(wb,'People'),org=new Map(sheet(wb,'Org').filter(o=>o.TeamKey).map(o=>[String(o.TeamKey),o])),view=new Map(sheet(wb,'Org_View').map(v=>[int(v.SalespersonKey),v]));
 const directs=k=>[...org.values()].filter(o=>int(o.DirectorKey)===k&&SEGMENTS.includes(String(o.Segment)));
 const roleOf=k=>[...org.values()].some(o=>int(o.DirectorKey)===k)?'Director':[...org.values()].some(o=>int(o.ManagerKey)===k)?'Manager':[...org.values()].some(o=>int(o.TeamLeaderKey)===k)?'Team Leader':'Salesperson';
 const imported=[],skipped=[],filled=[];
 for(const p of people){
  const key=int(p.SalespersonKey),name=String(p.Name??'').trim();if(!key)continue;
  const skip=why=>skipped.push({key,name,why});
  if(key>=VACANT_FROM){skip('VACANT_SEAT');continue;}
  if(String(p.Status).trim()!=='Active'){skip(String(p.Status).trim()==='Left'?'LEFT':'INACTIVE');continue;}
  let t=org.get(String(p.TeamKey??'')),segment=t?String(t.Segment):null,company=t?COMPANY[String(t.Company).trim().toLowerCase()]??null:null;
  if(!t){const ss=[...new Set(directs(key).map(o=>String(o.Segment)))];if(ss.length===1){segment=ss[0];t={DirectorKey:null};}}
  if(!segment){skip('NO_TEAM');continue;}
  if(!SEGMENTS.includes(segment)){skip(segment==='Backoffice'?'BACKOFFICE':segment==='Inter Company'?'INTER_COMPANY':'OTHER_SEGMENT');continue;}
  if(t.Company&&!company){skip('OTHER_COMPANY');continue;}
  let reportsTo=keyIn(view.get(key)?.ReportsTo),source='ORG_VIEW';
  if(reportsTo===key)reportsTo=null;
  if(!reportsTo){const d=int(t.DirectorKey);if(d&&d!==key){reportsTo=d;source='DIRECTOR_KEY';filled.push({key,name,reportsTo,team:String(p.TeamKey)});}else{reportsTo=null;source='TOP';}}
  imported.push({key,name,company,segment,team:t.TeamKey?String(p.TeamKey):null,teamName:t.TeamName?String(t.TeamName):null,reportsTo,source,roleTitle:roleOf(key),seller:String(p.Seller??'').trim().toLowerCase()==='yes',row:p._row});
 }
 return {imported,skipped,filled,problems:checkTree(imported)};
}
// Problems of a structure (people = [{key, name, reportsTo, seller, team}]): reports to someone not in it (left or
// outside), a loop, a seller with no team label. A person with nobody above is a top (Director) — listed, not a problem.
export function checkTree(people){
 const by=new Map(people.map(p=>[p.key,p])),problems=[];
 for(const p of people){
  if(p.reportsTo&&!by.has(p.reportsTo))problems.push({code:'MANAGER_NOT_ACTIVE',key:p.key,name:p.name,reportsTo:p.reportsTo});
  const seen=new Set([p.key]);let c=p;
  while(c?.reportsTo){if(seen.has(c.reportsTo)){problems.push({code:'LOOP',key:p.key,name:p.name});break;}seen.add(c.reportsTo);c=by.get(c.reportsTo);}
  if(p.seller&&!p.team&&p.reportsTo)problems.push({code:'SELLER_WITHOUT_TEAM',key:p.key,name:p.name});
 }
 return problems;
}
const FIELDS=['name','reportsTo','roleTitle','seller','team','company','segment'];
const fromRow=r=>({key:r.key,name:r.name,reportsTo:r.reports_to_key,roleTitle:r.role_title,seller:r.is_seller,team:r.team_label,company:r.structure_company,segment:r.structure_segment,status:r.status});

// POST data/people-structure/preview — added / changed / skipped / filled / problems; nothing is saved.
export async function previewStructure(actor,buffer,fileName,fileSha256){
 requireStructureAdmin(actor);
 const s=await parseStructure(buffer);
 const now=new Map((await query('SELECT * FROM employee WHERE key=ANY($1)',[s.imported.map(p=>p.key)])).rows.map(r=>[r.key,fromRow(r)]));
 const added=[],changed=[],same=[];
 for(const p of s.imported){const e=now.get(p.key);if(!e){added.push(p);continue;}
  const diff=FIELDS.filter(f=>String(e[f]??'')!==String(p[f]??'')).concat(e.status!=='Active'?['status']:[]);
  (diff.length?changed:same).push(diff.length?{...p,fields:diff,before:Object.fromEntries(diff.map(f=>[f,e[f]??null]))}:p);}
 const summary={fileName,counts:{imported:s.imported.length,added:added.length,changed:changed.length,unchanged:same.length,skipped:s.skipped.length,filled:s.filled.length,problems:s.problems.length},
  added,changed,skipped:s.skipped,filled:s.filled,problems:s.problems,tops:s.imported.filter(p=>!p.reportsTo).map(p=>({key:p.key,name:p.name,segment:p.segment})),canLoad:!s.problems.some(p=>p.code==='LOOP')&&s.imported.length>0};
 const id=(await query("INSERT INTO import_batch(kind,file_name,file_sha256,state,summary,created_by) VALUES($1,$2,$3,'preview',$4,$5) RETURNING id",[KIND,fileName,fileSha256,JSON.stringify({...summary,payload:s.imported}),actor.id])).rows[0].id;
 return {batch:id,...summary};
}
// POST data/people-structure/:id/load — saves the previewed structure on the employee records (matched on the
// salesperson key: a re-import never creates a duplicate, rule 7). Audited with before / after of every changed person.
export async function loadStructure(actor,batchId){
 requireStructureAdmin(actor);
 return transaction(async db=>{
  const b=(await db.query('SELECT * FROM import_batch WHERE id=$1 AND kind=$2 FOR UPDATE',[batchId,KIND])).rows[0];
  if(!b)fail('No structure import with this id.',404);if(b.state!=='preview')fail('This structure import is not a preview any more: upload the file again.',409);
  if(!b.summary.canLoad)fail('The structure has a reporting loop: fix the file first.',409);
  const people=b.summary.payload,before=new Map((await db.query('SELECT * FROM employee WHERE key=ANY($1) FOR UPDATE',[people.map(p=>p.key)])).rows.map(r=>[r.key,fromRow(r)]));
  // insert people first (a manager may be new), then set every reporting line
  for(const p of people)await db.query(`INSERT INTO employee(key,name,primary_role,status) VALUES($1,$2,$3,'Active') ON CONFLICT (key) DO UPDATE SET name=excluded.name,status='Active'`,[p.key,p.name,PRIMARY_ROLE[p.roleTitle]||'Salesperson']);
  for(const p of people)await db.query(`UPDATE employee SET reports_to_key=$2,role_title=$3,is_seller=$4,team_label=$5,structure_company=$6,structure_segment=$7,structure_updated_at=now(),row_version=row_version+1 WHERE key=$1`,
   [p.key,p.reportsTo,p.roleTitle,p.seller,p.team,p.company,p.segment]);
  await assertNoLoop(db);
  const changes=people.map(p=>({key:p.key,before:before.get(p.key)||null,after:{name:p.name,reportsTo:p.reportsTo,roleTitle:p.roleTitle,seller:p.seller,team:p.team,company:p.company,segment:p.segment,status:'Active'}}))
   .filter(x=>!x.before||FIELDS.some(f=>String(x.before[f]??'')!==String(x.after[f]??''))||x.before.status!=='Active');
  const {payload,...summary}=b.summary;
  await db.query("UPDATE import_batch SET state='committed',committed_at=now(),summary=$2 WHERE id=$1",[b.id,JSON.stringify(summary)]);
  await cycleAudit(db,actor,{action:'PEOPLE_STRUCTURE_IMPORTED',entityType:'import_batch',entityId:b.id,before:{people:changes.map(x=>({key:x.key,...(x.before||{})}))},after:{file:b.file_name,counts:summary.counts,people:changes.map(x=>({key:x.key,...x.after}))}});
  const plans=await (await import('./cycle/cycle.mjs')).followStructure(db,actor);   // D-156: plans still in Admin setup follow
  return {batch:b.id,imported:people.length,changed:changes.length,plans};
 });
}
// The database must never hold a reporting loop (checked after every change, inside the transaction).
async function assertNoLoop(db){
 const r=(await db.query(`WITH RECURSIVE up(start,k,depth,path) AS (SELECT key,reports_to_key,1,ARRAY[key] FROM employee WHERE reports_to_key IS NOT NULL
   UNION ALL SELECT u.start,e.reports_to_key,u.depth+1,u.path||e.key FROM up u JOIN employee e ON e.key=u.k WHERE e.reports_to_key IS NOT NULL AND NOT e.key=ANY(u.path) AND u.depth<60)
   SELECT start FROM up WHERE k=start LIMIT 1`)).rows[0];
 if(r)fail('This would make a reporting loop (someone would report to themselves through others).',422,{code:'REPORTING_LOOP',key:r.start});
}

// GET people/structure — every person with a reporting line (active first) and the tree from the tops.
export async function structure(actor){
 requireAdmin(actor);
 const rows=(await query(`SELECT key,name,status,reports_to_key,role_title,is_seller,team_label,structure_company,structure_segment FROM employee
  WHERE structure_updated_at IS NOT NULL OR reports_to_key IS NOT NULL ORDER BY (status='Active') DESC,name`)).rows.map(fromRow);
 return {people:rows,tops:rows.filter(p=>p.status==='Active'&&!p.reportsTo).map(p=>p.key)};
}
// The open plans built from this structure whose split changes when `key` moves from `from` to `to`: the plans of the
// old and the new manager (their names) — "This changes 2 plans: Muhaned's and Ibrahim's".
export async function moveEffects(db,key,from,to){
 const names=new Map((await db.query('SELECT key,name FROM employee WHERE key=ANY($1)',[[from,to].filter(Boolean)])).rows.map(r=>[r.key,r.name]));
 const open=(await db.query(`SELECT count(*)::int n FROM planning_cycle WHERE deleted_at IS NULL AND archived_at IS NULL AND config->>'structure'='REPORTS_TO'
  AND status IN ('ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW')`)).rows[0].n;
 return {openPlans:open,managers:[from,to].filter(Boolean).map(k=>({key:k,name:names.get(k)||null}))};
}
// POST people/:key/reports-to {reportsTo, confirm} — the Admin changes one person's manager. Refused: the person
// themself, someone not active, a loop. With an open plan built from this structure, the first call answers 409
// CONFIRM_MOVE with whose plans change; with {confirm:true} the change is saved (the plans follow on their next split).
export async function setReportsTo(actor,key,{reportsTo=null,confirm=false}={}){
 requireStructureAdmin(actor);
 return transaction(async db=>{
  const k=Number(key),to=reportsTo===null||reportsTo===''?null:Number(reportsTo);
  const e=(await db.query('SELECT * FROM employee WHERE key=$1 FOR UPDATE',[k])).rows[0];if(!e)fail('Person not found.',404);
  if(to===k)fail('A person cannot report to themselves.',422,{code:'SELF'});
  if(to!==null){const m=(await db.query('SELECT status FROM employee WHERE key=$1',[to])).rows[0];if(!m)fail('Manager not found.',404);if(m.status!=='Active')fail('Choose an active person as manager.',422,{code:'MANAGER_NOT_ACTIVE'});}
  if(e.reports_to_key===to)return {ok:true,unchanged:true};
  const fx=await moveEffects(db,k,e.reports_to_key,to);
  if(fx.openPlans&&!confirm)fail('This changes open plans: confirm the move.',409,{code:'CONFIRM_MOVE',...fx});
  await db.query('UPDATE employee SET reports_to_key=$2,structure_updated_at=now(),row_version=row_version+1 WHERE key=$1',[k,to]);
  await assertNoLoop(db);
  await cycleAudit(db,actor,{action:'REPORTS_TO_CHANGED',entityType:'employee',entityId:null,before:{key:k,reportsTo:e.reports_to_key},after:{key:k,reportsTo:to,plans:fx}});
  const plans=await (await import('./cycle/cycle.mjs')).followStructure(db,actor);   // D-156
  return {ok:true,effects:fx,plans};
 });
}
