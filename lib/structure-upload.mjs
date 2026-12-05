// ADMIN_ONLY_STRUCTURE Part 3 (D-157): Admin › Data › "Upload people & teams" in the format of
// docs/implementation/templates/STAP_Template_Structure.xlsx (sheets Teams + People; the README rules are the checks,
// lib/structure-admin.mjs#checkStructure — the same as the People & Teams page). The older Sales_Target_Structure.xlsx
// format (People + Org + Org_View) is still accepted (lib/people-structure.mjs, D-147).
//  · the template's example rows (keys 54 / 201 / 202 / 203 with their example names or e-mails, MJ-EXP-BB "Export",
//    or "example" in Notes) are ignored and listed as such
//  · preview first: teams and people added / changed / unchanged / skipped, problems per row (sheet, row, README text),
//    the tree after the upload, the open plans it touches; nothing is saved
//  · Load only without a blocking problem (warnings, e.g. a seller with no history, do not block); matched by key — a
//    row missing from the file is NOT deleted (set Status = Left / Closed instead)
//  · each load is a numbered version with its audit record; the newest one can be restored (the rows it touched go
//    back to how they were) unless a plan was submitted after it
import {query,transaction,fail} from './db.mjs';
import {requireStructureAdmin} from './policy.mjs';
import {readWorkbook,cellValue} from './xlsx-read.mjs';
import {cycleAudit} from './cycle/audit.mjs';
import {checkStructure,loadStructure,teamInput,personInput,writeTeam,writePerson,writeLines,assertNoLoop,openPlans} from './structure-admin.mjs';
import * as older from './people-structure.mjs';

export const KIND='structure_template';
const norm=h=>String(h??'').toLowerCase().replace(/\(.*?\)/g,'').replace(/[^a-z]/g,'');
const TEAM_COLS={teamkey:'key',teamname:'name',company:'company',segment:'segment',city:'city',leaderkey:'leader',status:'status',validfrom:'validFrom',notes:'notes'};
const PEOPLE_COLS={personkey:'key',name:'name',email:'email',company:'company',segment:'segment',teamkey:'team',reportstokey:'reportsTo',positiontitle:'title',seller:'seller',status:'status',joiningdate:'joining',leftmonth:'leftMonth',odoouserids:'odoo',notes:'notes'};
const REQUIRED={Teams:['teamkey','teamname','company','segment','status'],People:['personkey','name','company','segment','reportstokey','seller','status']};
// the template's example rows (README: "Grey italic rows = EXAMPLES")
const EXAMPLE_PEOPLE=new Map([[54,'b2b director'],[201,'name x'],[202,'name 1'],[203,'name 2']]);
const isExampleTeam=t=>/example/i.test(t.notes||'')||(t.key==='MJ-EXP-BB'&&String(t.name||'').trim().toLowerCase()==='export'&&(t.leader===201||t.leader===null));
const isExamplePerson=p=>/example/i.test(p.notes||'')||/@example\.(ly|com)$/i.test(p.email||'')||(EXAMPLE_PEOPLE.get(p.key)===String(p.name||'').trim().toLowerCase());
const iso=v=>{const x=cellValue(v);if(x instanceof Date)return x.toISOString().slice(0,10);return x===null?null:String(x).trim();};
const ym=v=>{const x=cellValue(v);if(x instanceof Date)return x.toISOString().slice(0,7);if(typeof x==='number'&&x>20000)return new Date(Date.UTC(1899,11,30)+x*864e5).toISOString().slice(0,7);return x===null?null:String(x).trim();};

function readSheet(wb,name,cols,problems){
 const ws=wb.getWorksheet(name);if(!ws){problems.push({level:'error',code:'SHEET_MISSING',sheet:name,row:null,key:null,name,reportsTo:name});return [];}
 const map=[];ws.getRow(1).eachCell((c,i)=>{const k=cols[norm(cellValue(c.value))];if(k)map[i]=k;});
 for(const h of REQUIRED[name])if(!map.includes(cols[h]))problems.push({level:'error',code:'HEADER_MISSING',sheet:name,row:1,key:null,name:h,reportsTo:h});
 const out=[];
 ws.eachRow((r,i)=>{if(i===1)return;const o={row:i,sheet:name};let any=false;
  r.eachCell({includeEmpty:true},(c,j)=>{const k=map[j];if(!k)return;const v=['joining'].includes(k)?iso(c.value):['validFrom','leftMonth'].includes(k)?ym(c.value):cellValue(c.value);o[k]=v instanceof Date?v.toISOString().slice(0,10):v;if(v!==null&&v!==undefined&&v!=='')any=true;});
  if(any)out.push(o);});
 return out;
}
// The template workbook as normalised rows + its example rows + reading problems
export async function parseTemplate(buffer){
 let wb;try{wb=await readWorkbook(buffer);}catch{fail('The file could not be read as an Excel workbook.');}
 const names=wb.worksheets.map(w=>w.name);
 if(!names.includes('Teams')&&names.includes('Org')&&names.includes('Org_View'))return {format:'old'};
 const problems=[],examples=[];
 const teams=[],people=[];
 for(const r of readSheet(wb,'Teams',TEAM_COLS,problems)){const t={...teamInput({...r,leader:r.leader}),row:r.row,sheet:'Teams',notes:r.notes??null};if(isExampleTeam(t)){examples.push({sheet:'Teams',row:r.row,key:t.key,name:t.name});continue;}teams.push(t);}
 for(const r of readSheet(wb,'People',PEOPLE_COLS,problems)){const p={...personInput(r),row:r.row,sheet:'People',notes:r.notes??null};if(isExamplePerson(p)){examples.push({sheet:'People',row:r.row,key:p.key,name:p.name});continue;}people.push(p);}
 return {format:'template',teams,people,examples,problems};
}

const strip=({row,sheet,notes,version,people,history,source,inStructure,...x})=>x;
const same=(a,b,fields)=>fields.every(f=>String(a?.[f]??'')===String(b?.[f]??''));
const TEAM_F=['name','company','segment','city','leader','status','validFrom'],PERSON_F=['name','email','company','segment','team','reportsTo','title','seller','status','joining','leftMonth','odoo'];
// The structure after the upload and what it changes (pure on the stored structure + the file)
async function plan(db,parsed){
 const cur=await loadStructure(db);
 // people in the file that exist only as employees (not yet in the structure) count as changed, not added
 const known=new Map((await db.query('SELECT * FROM employee WHERE key=ANY($1)',[parsed.people.map(p=>p.key).filter(Number.isInteger)])).rows.map(r=>[r.key,r]));
 const curP=new Map(cur.people.map(p=>[p.key,p])),curT=new Map(cur.teams.map(t=>[t.key,t]));
 const teams={added:[],changed:[],unchanged:[]},people={added:[],changed:[],unchanged:[]};
 for(const t of parsed.teams){const c=curT.get(t.key);if(!c)teams.added.push(t);else if(same(c,t,TEAM_F))teams.unchanged.push(t);else teams.changed.push({...t,fields:TEAM_F.filter(f=>String(c[f]??'')!==String(t[f]??'')),before:strip(c)});}
 for(const p of parsed.people){const c=curP.get(p.key);if(!c&&!known.has(p.key))people.added.push(p);else if(c&&same(c,p,PERSON_F))people.unchanged.push(p);else people.changed.push({...p,fields:c?PERSON_F.filter(f=>String(c[f]??'')!==String(p[f]??'')):['structure'],before:c?strip(c):null});}
 const merged={teams:[...cur.teams.filter(t=>!parsed.teams.some(x=>x.key===t.key)),...parsed.teams],
  people:[...cur.people.filter(p=>!parsed.people.some(x=>x.key===p.key)),...parsed.people]};
 // problems: every problem of a row in the file (with its sheet and row), and any new problem the upload causes elsewhere
 const before=new Set(checkStructure(cur).map(p=>p.code+'|'+p.key));
 const problems=[...parsed.problems];
 for(const p of checkStructure(merged))if(p.row!==null&&p.row!==undefined||!before.has(p.code+'|'+p.key))problems.push(p);   // rows of the file carry their sheet and row
 // warnings: a seller with no sales history starts at 0
 const sold=new Set((await db.query(`SELECT DISTINCT employee_key k FROM actual_salesperson_month UNION SELECT DISTINCT s.employee_key FROM sales_month_source s JOIN import_batch b ON b.id=s.import_batch_id AND b.state='committed' WHERE s.employee_key IS NOT NULL`)).rows.map(r=>r.k));
 for(const p of parsed.people)if(p.seller&&p.status==='Active'&&Number.isInteger(p.key)&&!sold.has(p.key))problems.push({level:'warning',code:'SELLER_NO_HISTORY',sheet:'People',row:p.row,key:p.key,name:p.name});
 const touches=people.added.some(p=>p.status==='Active')||people.changed.some(p=>p.fields.some(f=>['reportsTo','status','seller','company','segment','team','structure'].includes(f)));
 const tree=merged.people.filter(p=>p.status==='Active').map(p=>({key:p.key,name:p.name,reportsTo:p.reportsTo,title:p.title,team:p.team,company:p.company,segment:p.segment}));
 return {teams,people,problems,tree,plans:touches?await openPlans(db):[],cur};
}

// POST data/structure-upload/preview (multipart) — either format; nothing is saved but the preview batch
export async function previewUpload(actor,buffer,fileName,fileSha256){
 requireStructureAdmin(actor);
 const parsed=await parseTemplate(buffer);
 if(parsed.format==='old')return {format:'old',...await older.previewStructure(actor,buffer,fileName,fileSha256)};
 const p=await plan({query},parsed);
 const errors=p.problems.filter(x=>x.level==='error'),warnings=p.problems.filter(x=>x.level==='warning');
 const summary={format:'template',fileName,counts:{teams:{added:p.teams.added.length,changed:p.teams.changed.length,unchanged:p.teams.unchanged.length,skipped:parsed.examples.filter(x=>x.sheet==='Teams').length},
   people:{added:p.people.added.length,changed:p.people.changed.length,unchanged:p.people.unchanged.length,skipped:parsed.examples.filter(x=>x.sheet==='People').length},errors:errors.length,warnings:warnings.length},
  teams:{added:p.teams.added.map(strip),changed:p.teams.changed.map(({before,...x})=>({...strip(x),fields:x.fields}))},people:{added:p.people.added.map(strip),changed:p.people.changed.map(({before,...x})=>({...strip(x),fields:x.fields}))},
  examples:parsed.examples,problems:[...errors,...warnings],tree:p.tree,plans:p.plans,canLoad:!errors.length&&(parsed.teams.length+parsed.people.length)>0};
 const id=(await query("INSERT INTO import_batch(kind,file_name,file_sha256,state,summary,created_by) VALUES($1,$2,$3,'preview',$4,$5) RETURNING id",[KIND,fileName,fileSha256,JSON.stringify({...summary,payload:{teams:parsed.teams,people:parsed.people}}),actor.id])).rows[0].id;
 return {batch:id,...summary};
}
// POST data/structure-upload/:id/load {confirm} — checked again on the data as it is now; saved in one transaction
export async function loadUpload(actor,batchId,{confirm=false}={}){
 requireStructureAdmin(actor);
 const kind=(await query('SELECT kind FROM import_batch WHERE id::text=$1',[String(batchId)])).rows[0]?.kind;
 if(kind==='people_structure')return older.loadStructure(actor,batchId);   // the older format (its own transaction)
 if(kind!==KIND)fail('No structure upload with this id.',404);
 return transaction(async db=>{
  const b=(await db.query('SELECT * FROM import_batch WHERE id=$1 FOR UPDATE',[batchId])).rows[0];
  if(b.state!=='preview')fail('This upload is not a preview any more: upload the file again.',409);
  const parsed={...b.summary.payload,problems:[]},p=await plan(db,parsed),errors=p.problems.filter(x=>x.level==='error');
  if(errors.length)fail('The file has problems: fix them first.',422,{code:'STRUCTURE_PROBLEMS',problems:errors});
  if(p.plans.length&&!confirm)fail('This changes open plans: confirm the upload.',409,{code:'CONFIRM_STRUCTURE',plans:p.plans});
  // the rows as they were (for Restore): every team and person the file touches
  const tk=parsed.teams.map(t=>t.key),pk=parsed.people.map(x=>x.key);
  const before={teams:p.cur.teams.filter(t=>tk.includes(t.key)).map(strip),people:(await db.query('SELECT * FROM employee WHERE key=ANY($1)',[pk])).rows.map(r=>({key:r.key,row:{name:r.name,primary_role:r.primary_role,status:r.status,hire_date:r.hire_date,leave_date:r.leave_date,reports_to_key:r.reports_to_key,role_title:r.role_title,is_seller:r.is_seller,team_label:r.team_label,structure_company:r.structure_company,structure_segment:r.structure_segment,structure_updated_at:r.structure_updated_at,email:r.email,odoo_user_ids:r.odoo_user_ids}})),
   addedTeams:p.teams.added.map(t=>t.key),addedPeople:pk.filter(k=>!p.cur.people.some(x=>x.key===k))};
  // teams first (without their leader: a leader may be new), then people, their lines, then the leaders
  for(const t of parsed.teams)await writeTeam(db,actor,{...t,leader:p.cur.teams.find(x=>x.key===t.key)?.leader??null},{source:'UPLOAD'});
  for(const x of parsed.people)await writePerson(db,x);
  for(const x of parsed.people)await writeLines(db,x);
  for(const t of parsed.teams)await writeTeam(db,actor,t,{source:'UPLOAD'});
  await assertNoLoop(db);
  const version=Number((await db.query("SELECT count(*)::int n FROM import_batch WHERE kind=$1 AND committed_at IS NOT NULL",[KIND])).rows[0].n)+1;
  const {payload,...summary}=b.summary;
  await db.query("UPDATE import_batch SET state='committed',committed_at=now(),summary=$2 WHERE id=$1",[b.id,JSON.stringify({...summary,version,before,payload})]);
  await cycleAudit(db,actor,{action:'STRUCTURE_UPLOADED',entityType:'import_batch',entityId:b.id,before:{teams:before.teams.length,people:before.people.length},after:{file:b.file_name,version,counts:summary.counts,plans:p.plans.map(x=>x.name)}});
  const {followStructure}=await import('./cycle/cycle.mjs');
  return {batch:b.id,version,counts:summary.counts,plans:await followStructure(db,actor)};
 });
}
// Why a loaded version cannot be restored (null = it can): only the newest one in force, and only while no plan was
// submitted after it
async function restoreBlock(db,b){
 if(b.state!=='committed')return 'NOT_IN_FORCE';
 // compared in SQL (a JS Date drops the microseconds)
 const newer=(await db.query("SELECT 1 FROM import_batch WHERE kind=$1 AND state='committed' AND id<>$2 AND committed_at>(SELECT committed_at FROM import_batch WHERE id=$2) LIMIT 1",[KIND,b.id])).rowCount;if(newer)return 'NEWER_UPLOAD';
 const sub=(await db.query(`WITH t AS (SELECT committed_at c FROM import_batch WHERE id=$1) SELECT EXISTS(SELECT 1 FROM scope_state,t WHERE submitted_at>t.c) OR EXISTS(SELECT 1 FROM approval,t WHERE submitted_at>t.c) x`,[b.id])).rows[0].x;
 return sub?'PLAN_SUBMITTED':null;
}
// GET data/structure-upload — the versions (newest first) with whether each can be restored and why not
export async function uploadVersions(actor){
 requireStructureAdmin(actor);
 const rows=(await query(`SELECT b.*,u.display_name who FROM import_batch b LEFT JOIN app_user u ON u.id=b.created_by WHERE b.kind=$1 AND b.committed_at IS NOT NULL ORDER BY b.committed_at DESC LIMIT 50`,[KIND])).rows;
 const out=[];for(const b of rows){const why=await restoreBlock({query},b);out.push({id:b.id,version:b.summary.version,fileName:b.file_name,by:b.who,committedAt:b.committed_at,state:b.state,counts:b.summary.counts,rolledBackAt:b.rolled_back_at,canRestore:!why,whyNot:why});}
 return {versions:out};
}
// POST data/structure-upload/:id/restore — the teams and people the upload touched go back to how they were (added
// people leave the structure and become Inactive, added teams are closed — never deleted)
export async function restoreUpload(actor,batchId){
 requireStructureAdmin(actor);
 return transaction(async db=>{
  const b=(await db.query('SELECT * FROM import_batch WHERE id=$1 AND kind=$2 FOR UPDATE',[batchId,KIND])).rows[0];if(!b)fail('No structure upload with this id.',404);
  const why=await restoreBlock(db,b);
  if(why)fail({NOT_IN_FORCE:'This version is not the one in force.',NEWER_UPLOAD:'A newer upload is in force: restore that one first.',PLAN_SUBMITTED:'A plan was submitted after this upload: it cannot be restored.'}[why],409,{code:why});
  const s=b.summary.before;
  for(const x of s.people){const r=x.row;
   await db.query(`UPDATE employee SET name=$2,primary_role=$3,status=$4,hire_date=$5,leave_date=$6,reports_to_key=$7,role_title=$8,is_seller=$9,team_label=$10,structure_company=$11,structure_segment=$12,structure_updated_at=$13,email=$14,odoo_user_ids=$15,row_version=row_version+1 WHERE key=$1`,
    [x.key,r.name,r.primary_role,r.status,r.hire_date,r.leave_date,r.reports_to_key,r.role_title,r.is_seller,r.team_label,r.structure_company,r.structure_segment,r.structure_updated_at,r.email,r.odoo_user_ids]);}
  const added=s.addedPeople.filter(k=>!s.people.some(x=>x.key===k));
  if(added.length)await db.query("UPDATE employee SET status='Inactive',reports_to_key=NULL,structure_updated_at=NULL,row_version=row_version+1 WHERE key=ANY($1)",[added]);
  for(const t of s.teams)await writeTeam(db,actor,t,{source:'RESTORE'});
  if(s.addedTeams.length){await db.query('DELETE FROM team_leader WHERE team_key=ANY($1)',[s.addedTeams]);await db.query("UPDATE sales_team SET active=false,closed_at=now(),row_version=row_version+1 WHERE key=ANY($1)",[s.addedTeams]);}
  await assertNoLoop(db);
  await db.query("UPDATE import_batch SET state='rolled_back',rolled_back_at=now(),rolled_back_by=$2 WHERE id=$1",[b.id,actor.id]);
  await cycleAudit(db,actor,{action:'STRUCTURE_RESTORED',entityType:'import_batch',entityId:b.id,before:{version:b.summary.version,file:b.file_name},after:{people:s.people.length,teams:s.teams.length,addedPeopleInactive:added.length,addedTeamsClosed:s.addedTeams.length}});
  const {followStructure}=await import('./cycle/cycle.mjs');
  return {ok:true,plans:await followStructure(db,actor)};
 });
}
