// Sales history (actuals) for prognosis and forecast: the Excel template and its importer (preview → commit, with
// validation errors per row). Team actual = its salespeople + the team's unassigned sales. Segment actual = its
// teams, or the segment sheet for months before people-level data exists. ASP is calculated, never typed.
import crypto from 'node:crypto';
import {readWorkbook,sheetRows} from './xlsx-read.mjs';
import {query,transaction,fail} from './db.mjs';
import {requireAdmin} from './policy.mjs';
import {logActivity} from './activity.mjs';
import {SHEETS,RANKS,buildTemplate} from './history-template.mjs';
const REGIONS=['East','West','Central'],SEGMENTS=['B2B','B2C'],COMPANIES=['Majaal','Tika'];
export {SHEETS};
export async function templateForApp(actor){
 requireAdmin(actor);
 const people=(await query(`SELECT key,name FROM employee ORDER BY name`)).rows,teams=(await query(`SELECT key,display_name name FROM sales_team ORDER BY key`)).rows;
 return buildTemplate({people,teams});
}

// ------------------------------------------------------------------ importer
const ymOf=v=>{if(v instanceof Date)return `${v.getUTCFullYear()}-${String(v.getUTCMonth()+1).padStart(2,'0')}`;const s=String(v??'').trim();return /^\d{4}-(0[1-9]|1[0-2])$/.test(s)?s:null;};
export async function parseHistory(buffer,{employees,teams,ranks}){
 const issues=[],err=(sheet,row,field,message)=>issues.push({severity:'error',sheet,row,field,message}),warn=(sheet,row,field,message)=>issues.push({severity:'warning',sheet,row,field,message});
 let wb;try{wb=await readWorkbook(buffer);}catch(e){err('Workbook',null,null,'The file could not be read as an Excel workbook.');return {issues,rows:null};}
 const out={salesperson:[],team:[],segment:[]},seen=new Set();
 const amount=(sheet,r,f,{required=false,min=null,integer=false,max=null}={})=>{const v=r[f];if(v===null||v===undefined||v===''){if(required)err(sheet,r._row,f,`${f} is required.`);return null;}
  const n=Number(v);if(!Number.isFinite(n)){err(sheet,r._row,f,`${f} must be a number.`);return null;}
  if(integer&&!Number.isInteger(n))err(sheet,r._row,f,`${f} must be a whole number.`);if(min!==null&&n<min)err(sheet,r._row,f,`${f} must be ${min} or more.`);if(max!==null&&n>max)err(sheet,r._row,f,`${f} must be at most ${max}.`);return n;};
 const lyd=n=>n===null?null:n.toFixed(3);
 for(const [kind,s] of Object.entries(SHEETS)){
  const rows=sheetRows(wb,s.name);
  if(!rows){if(kind!=='segment')err(s.name,null,null,`Sheet ${s.name} is missing. Use the STAP template.`);continue;}
  const header=Object.keys(rows[0]||{}).filter(k=>k!=='_row');
  if(header.some(h=>/^asp/i.test(h)))warn(s.name,1,'ASP','An ASP column was found and ignored: STAP calculates ASP as revenue ÷ volume.');
  for(const r of rows){
   const ym=ymOf(r.YearMonth);if(!ym){err(s.name,r._row,'YearMonth','YearMonth must be text YYYY-MM, e.g. 2026-03.');continue;}
   const [year,month]=ym.split('-').map(Number);
   if(kind==='segment'){
    if(!COMPANIES.includes(r.Company))err(s.name,r._row,'Company','Company must be Majaal or Tika.');
    if(!SEGMENTS.includes(r.Segment))err(s.name,r._row,'Segment','Segment must be B2B or B2C (Backoffice and Inter Company are not part of STAP).');
    const rev=amount(s.name,r,'Actual_Revenue',{required:true}),vol=amount(s.name,r,'Actual_Volume',{min:0});
    const id=`seg|${ym}|${r.Company}|${r.Segment}`;if(seen.has(id))err(s.name,r._row,'YearMonth',`${r.Company} ${r.Segment} ${ym} appears twice.`);seen.add(id);
    out.segment.push({year,month,company:r.Company,segment:r.Segment,revenue:lyd(rev),volume:vol,notes:r.Notes||null,row:r._row});continue;
   }
   const t=teams.get(String(r.SalesTeamKey||'').trim());
   if(!t){err(s.name,r._row,'SalesTeamKey',r.SalesTeamKey?`Team ${r.SalesTeamKey} is not a STAP team.`:'SalesTeamKey is required.');continue;}
   for(const [f,v] of [['Company',t.company],['Segment',t.segment],['Region',t.region]])if(r[f]&&r[f]!==v)err(s.name,r._row,f,`${t.key} is ${v}, not ${r[f]}.`);
   if(kind==='team'){
    const rev=amount(s.name,r,'Unassigned_Revenue',{required:true}),vol=amount(s.name,r,'Unassigned_Volume',{min:0});
    const id=`team|${ym}|${t.key}`;if(seen.has(id))err(s.name,r._row,'SalesTeamKey',`${t.key} ${ym} appears twice.`);seen.add(id);
    out.team.push({year,month,team_key:t.key,revenue:lyd(rev),volume:vol,notes:r.Notes||null,row:r._row});continue;
   }
   const key=Number(r.SalespersonKey),e=employees.get(key);
   if(!Number.isInteger(key)||!e){err(s.name,r._row,'SalespersonKey',r.SalespersonKey?`Person ${r.SalespersonKey} is not in STAP.`:'SalespersonKey is required.');continue;}
   if(r.Salesperson&&String(r.Salesperson).trim()!==e.name)warn(s.name,r._row,'Salesperson',`Key ${key} is ${e.name} in STAP (file: ${r.Salesperson}).`);
   const rank=(ranks.get(key)||[]).find(x=>x.from<=`${ym}-01`&&x.to>=`${ym}-01`);
   if(r.EmployeeRank&&!RANKS.includes(r.EmployeeRank))err(s.name,r._row,'EmployeeRank',`Rank must be one of ${RANKS.join(', ')}.`);
   else if(r.EmployeeRank&&rank&&rank.rank!==r.EmployeeRank)warn(s.name,r._row,'EmployeeRank',`${e.name} is ${rank.rank} in ${ym} in the rank history (file: ${r.EmployeeRank}). The rank history is used.`);
   const rev=amount(s.name,r,'Actual_Revenue',{required:true}),vol=amount(s.name,r,'Actual_Volume',{min:0});
   const inv=amount(s.name,r,'Invoices_Count',{min:0,integer:true}),cus=amount(s.name,r,'Customers_Count',{min:0,integer:true}),ret=amount(s.name,r,'Returns_Revenue',{min:0}),wd=amount(s.name,r,'Working_Days',{min:0,max:31});
   if(rev!==null&&rev<0)warn(s.name,r._row,'Actual_Revenue','Negative net sales: check that returns are in Returns_Revenue.');
   const id=`sp|${ym}|${key}|${t.key}`;if(seen.has(id))err(s.name,r._row,'SalespersonKey',`${e.name} in ${t.key} ${ym} appears twice.`);seen.add(id);
   out.salesperson.push({year,month,employee_key:key,team_key:t.key,revenue:lyd(rev),volume:vol,invoices:inv,customers:cus,returns_revenue:lyd(ret),working_days:wd,notes:r.Notes||null,row:r._row});
  }
 }
 // A segment row for a month that also has people/team rows of that company and segment is ignored.
 const detailed=new Set([...out.salesperson,...out.team].map(x=>{const t=teams.get(x.team_key);return `${x.year}-${x.month}|${t.company}|${t.segment}`;}));
 out.segment=out.segment.filter(s=>{const has=detailed.has(`${s.year}-${s.month}|${s.company}|${s.segment}`);if(has)warn(SHEETS.segment.name,s.row,'YearMonth',`${s.company} ${s.segment} ${s.year}-${String(s.month).padStart(2,'0')} also has salesperson or team rows: the segment row is ignored.`);return !has;});
 if(!out.salesperson.length&&!out.team.length&&!out.segment.length)err('Workbook',null,null,'The workbook has no history rows.');
 return {issues,rows:out};
}
async function refs(db){
 const employees=new Map((await db.query('SELECT key,name FROM employee')).rows.map(r=>[r.key,r]));
 const teams=new Map((await db.query('SELECT t.key,c.name company,g.code segment,t.region FROM sales_team t JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id')).rows.map(r=>[r.key,r]));
 const ranks=new Map();for(const r of (await db.query("SELECT employee_key,rank,valid_from::text f,valid_to::text t FROM employee_rank")).rows){if(!ranks.has(r.employee_key))ranks.set(r.employee_key,[]);ranks.get(r.employee_key).push({rank:r.rank,from:r.f,to:r.t});}
 return {employees,teams,ranks};
}
export async function previewHistory(actor,buffer,fileName){
 requireAdmin(actor);
 const p=await parseHistory(buffer,await refs({query}));
 const errors=p.issues.filter(i=>i.severity==='error').length,canCommit=!!p.rows&&!errors;
 const counts=p.rows?{salesperson:p.rows.salesperson.length,team:p.rows.team.length,segment:p.rows.segment.length,months:[...new Set([...p.rows.salesperson,...p.rows.team,...p.rows.segment].map(r=>`${r.year}-${String(r.month).padStart(2,'0')}`))].sort()}:{};
 const b=await transaction(async db=>{
  const b=(await db.query(`INSERT INTO import_batch(kind,file_name,file_sha256,summary,created_by) VALUES('sales_history',$1,$2,$3,$4) RETURNING id`,[fileName,crypto.createHash('sha256').update(buffer).digest('hex'),JSON.stringify({counts,canCommit,rows:canCommit?p.rows:null}),actor.id])).rows[0];
  if(p.issues.length)await db.query(`INSERT INTO import_row_issue(batch_id,sheet,row_number,field,severity,message) SELECT $1,sheet,row,field,severity,message FROM jsonb_to_recordset($2) AS x(sheet text,row integer,field text,severity text,message text)`,[b.id,JSON.stringify(p.issues)]);
  return b;
 });
 return {id:b.id,counts,issues:p.issues,canCommit};
}
export async function commitHistory(actor,id){
 requireAdmin(actor);
 return transaction(async db=>{
  const b=(await db.query('SELECT * FROM import_batch WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!b||b.kind!=='sales_history')fail('Import batch not found.',404);if(b.state!=='preview')fail('This batch was already '+b.state+'.',409);if(!b.summary.canCommit)fail('This batch has errors. Fix the file and preview it again.');
  const r=b.summary.rows,j=JSON.stringify;
  await db.query(`INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume,invoices,customers,returns_revenue,working_days,notes,import_batch_id)
   SELECT year,month,employee_key,team_key,revenue,volume,invoices,customers,returns_revenue,working_days,notes,$2 FROM jsonb_to_recordset($1) AS x(year int,month int,employee_key int,team_key text,revenue numeric,volume numeric,invoices int,customers int,returns_revenue numeric,working_days numeric,notes text)
   ON CONFLICT(year,month,employee_key,team_key) DO UPDATE SET revenue=excluded.revenue,volume=excluded.volume,invoices=excluded.invoices,customers=excluded.customers,returns_revenue=excluded.returns_revenue,working_days=excluded.working_days,notes=excluded.notes,import_batch_id=excluded.import_batch_id,updated_at=now()`,[j(r.salesperson),b.id]);
  await db.query(`INSERT INTO actual_team_unassigned_month(year,month,team_key,revenue,volume,notes,import_batch_id) SELECT year,month,team_key,revenue,volume,notes,$2 FROM jsonb_to_recordset($1) AS x(year int,month int,team_key text,revenue numeric,volume numeric,notes text)
   ON CONFLICT(year,month,team_key) DO UPDATE SET revenue=excluded.revenue,volume=excluded.volume,notes=excluded.notes,import_batch_id=excluded.import_batch_id,updated_at=now()`,[j(r.team),b.id]);
  await db.query(`INSERT INTO actual_segment_month(year,month,company_id,segment_id,revenue,volume,notes,import_batch_id) SELECT x.year,x.month,c.id,g.id,x.revenue,x.volume,x.notes,$2 FROM jsonb_to_recordset($1) AS x(year int,month int,company text,segment text,revenue numeric,volume numeric,notes text) JOIN company c ON c.name=x.company JOIN segment g ON g.code=x.segment
   ON CONFLICT(year,month,company_id,segment_id) DO UPDATE SET revenue=excluded.revenue,volume=excluded.volume,notes=excluded.notes,import_batch_id=excluded.import_batch_id,updated_at=now()`,[j(r.segment),b.id]);
  await db.query(`UPDATE import_batch SET state='committed',committed_at=now(),summary=summary-'rows' WHERE id=$1`,[b.id]);
  await logActivity(db,actor,'history_imported',{comment:`Sales history imported (${b.file_name}): ${r.salesperson.length} salesperson rows, ${r.team.length} team rows, ${r.segment.length} segment rows.`,details:{batchId:b.id,counts:b.summary.counts}});
  return {id:b.id,counts:b.summary.counts};
 });
}
