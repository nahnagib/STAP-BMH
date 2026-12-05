// Monthly sales source for the top-down prognosis (D-105…D-111, Part 7): the `Sales_Monthly` import format (one row
// per Year × Month × Company × Odoo team × Odoo user, from Odoo sale.report — D-109) and the `People` sheet (the
// salespeople in scope, their cell and joining date). parse → preview → commit as one import batch → rollback.
// Rows of teams that are not B2B/B2C are imported but never calculated (D-105). An import never touches approved
// figures: it is a new data version, and the forecast is recalculated from it on the next run.
import {readWorkbook,sheetRows,cellValue} from './xlsx-read.mjs';
import {fail} from './errors.mjs';
import {D} from './engine/decimal.mjs';
import {SEGMENTS} from './engine/prognosis.mjs';
import {cycleAudit} from './cycle/audit.mjs';

export const SALES_SHEET='Sales_Monthly',PEOPLE_SHEET='People',KIND='sales_monthly_source';
const SALES_COLUMNS=['Year','Month','Company','Segment','Odoo Team ID','Team','Odoo User ID','Odoo User','Salesperson Key','Salesperson','Value (LYD)','Volume'];
const PEOPLE_COLUMNS=['Salesperson Key','Salesperson','Company','Segment','Team key','Odoo user IDs','Joining date (first sale)'];
const isoDate=v=>v instanceof Date?v.toISOString().slice(0,10):(/^\d{4}-\d{2}-\d{2}$/.test(String(v??'').trim())?String(v).trim():null);
const int=v=>v===null||v===undefined||v===''?null:Number.isInteger(Number(v))?Number(v):NaN;
const text=v=>v===null||v===undefined?null:String(v).trim()||null;
const companyCode=s=>({majaal:'MAJAAL',tika:'TIKA'})[String(s??'').trim().toLowerCase()]??null;

// ---------------------------------------------------------------- parse (pure)
export async function parseSourceWorkbook(buffer){
 let wb;try{wb=await readWorkbook(buffer);}catch{fail('The file could not be read as an Excel workbook.');}
 const sales=sheetRows(wb,SALES_SHEET);if(!sales)fail(`Sheet "${SALES_SHEET}" is missing.`);
 const head=rows=>Object.keys(rows[0]||{}).filter(k=>k!=='_row');
 const miss=SALES_COLUMNS.filter(c=>!head(sales).includes(c));if(miss.length)fail(`Sheet "${SALES_SHEET}" lacks the column(s) ${miss.join(', ')}.`);
 const people=sheetRows(wb,PEOPLE_SHEET);
 if(people){const m=PEOPLE_COLUMNS.filter(c=>!head(people).includes(c));if(m.length)fail(`Sheet "${PEOPLE_SHEET}" lacks the column(s) ${m.join(', ')}.`);}
 return {sales:sales.map(r=>({row:r._row,year:int(r.Year),month:int(r.Month),company:text(r.Company),segment:text(r.Segment),odooTeamId:int(r['Odoo Team ID']),team:text(r.Team),
   odooUserId:int(r['Odoo User ID']),odooUser:text(r['Odoo User']),key:int(r['Salesperson Key']),name:text(r.Salesperson),value:cellValue(r['Value (LYD)']),volume:cellValue(r.Volume),unit:text(r.Unit)})),   // Unit: optional (D-157)
  people:(people||[]).map(r=>({row:r._row,key:int(r['Salesperson Key']),name:text(r.Salesperson),company:text(r.Company),segment:text(r.Segment),teamKey:text(r['Team key']),
   odooUserIds:String(r['Odoo user IDs']??'').split(/[,;\s]+/).filter(Boolean).map(Number),joining:isoDate(r['Joining date (first sale)'])}))};
}
// Validates rows. Returns {sales, people, errors, counts}. A row error blocks the commit.
export function cleanSource(parsed){
 const errors=[],sales=[],seen=new Set();
 const counts={rows:parsed.sales.length,inScope:0,excluded:{}};
 for(const r of parsed.sales){
  const err=m=>errors.push({sheet:SALES_SHEET,row:r.row,message:m});
  if(!Number.isInteger(r.year)||r.year<2000||r.year>2100){err('Year is not a valid year.');continue;}
  if(!Number.isInteger(r.month)||r.month<1||r.month>12){err('Month must be 1–12.');continue;}
  const co=companyCode(r.company);if(!co){err(`Unknown company "${r.company}".`);continue;}
  if(!r.segment){err('Segment is empty (the segment comes from the team).');continue;}
  if(Number.isNaN(r.key)){err('Salesperson Key must be a whole number.');continue;}
  let value,volume;try{value=D(r.value);volume=r.volume===null||r.volume===undefined?null:D(r.volume);}catch{err('Value or Volume is not a number.');continue;}
  if(value===null){err('Value is empty.');continue;}
  const k=[r.year,r.month,co,r.odooTeamId,r.odooUserId,r.key].join('|');if(seen.has(k)){err('Duplicate row (same year, month, company, team and user).');continue;}seen.add(k);
  const inScope=SEGMENTS.includes(r.segment);
  if(inScope)counts.inScope++;else counts.excluded[r.segment]=(counts.excluded[r.segment]||0)+1;
  sales.push({...r,company:co,value,volume,inScope});
 }
 const people=[],keys=new Set();
 for(const p of parsed.people){
  const err=m=>errors.push({sheet:PEOPLE_SHEET,row:p.row,message:m});
  if(!Number.isInteger(p.key)){err('Salesperson Key must be a whole number.');continue;}
  if(keys.has(p.key)){err('The same salesperson appears twice.');continue;}keys.add(p.key);
  const co=companyCode(p.company);if(!co){err(`Unknown company "${p.company}".`);continue;}
  if(!SEGMENTS.includes(p.segment)){err(`Segment must be B2B or B2C (got "${p.segment}").`);continue;}
  if(p.odooUserIds.some(x=>!Number.isInteger(x))){err('Odoo user IDs must be whole numbers.');continue;}
  people.push({...p,company:co});
 }
 return {sales,people,errors,counts};
}
// Engine rows (lib/engine/prognosis.mjs) from source rows.
export const engineRows=sales=>sales.map(r=>({year:r.year,month:r.month,company:r.company,segment:r.segment,employeeKey:r.key??null,value:r.value,volume:r.volume}));

// ---------------------------------------------------------------- preview / commit / rollback (database)
// What the import would load, and how it fits the organisation: unmapped teams (Odoo team ids whose segment is not
// B2B/B2C), salesperson keys unknown to STAP, People not in the cycle's workforce or sitting in another cell.
export async function previewSource(db,parsed,{cycleId=null}={}){
 const clean=cleanSource(parsed);
 const keys=[...new Set([...clean.sales.map(r=>r.key),...clean.people.map(p=>p.key)].filter(k=>Number.isInteger(k)))];
 const known=new Set((await db.query('SELECT key FROM employee WHERE key=ANY($1)',[keys])).rows.map(r=>r.key));
 const teams=new Map();for(const r of clean.sales){const k=`${r.company}|${r.odooTeamId}|${r.segment}`;if(!teams.has(k))teams.set(k,{company:r.company,odooTeamId:r.odooTeamId,team:r.team,segment:r.segment,rows:0,value:0n});const t=teams.get(k);t.rows++;t.value+=r.value;}
 const unmapped=[...teams.values()].filter(t=>!SEGMENTS.includes(t.segment)).map(t=>({...t,value:fixedText(t.value)}));
 const years={};for(const r of clean.sales){const y=years[r.year]||(years[r.year]={months:new Set(),inScope:0n,excluded:0n});y.months.add(r.month);if(r.inScope)y.inScope+=r.value;else y.excluded+=r.value;}
 const workforce=cycleId?(await db.query(`SELECT w.employee_key k,w.title,c.code company,s.code segment FROM workforce_member w JOIN company c ON c.id=w.company_id JOIN segment s ON s.id=w.segment_id
   WHERE w.cycle_id=$1 AND w.kind='EXISTING' AND w.status IN ('ACTIVE','FILLED') AND w.employee_key IS NOT NULL`,[cycleId])).rows:[];
 const wf=new Map(workforce.map(w=>[w.k,w]));
 const people={count:clean.people.length,notInWorkforce:[],otherCell:[],workforceNotInPeople:[]};
 if(cycleId){
  for(const p of clean.people){const w=wf.get(p.key);if(!w)people.notInWorkforce.push({key:p.key,name:p.name,cell:`${p.company} ${p.segment}`});else if(w.company!==p.company||w.segment!==p.segment)people.otherCell.push({key:p.key,name:p.name,people:`${p.company} ${p.segment}`,workforce:`${w.company} ${w.segment}`});}
  const inPeople=new Set(clean.people.map(p=>p.key));for(const w of workforce)if(!inPeople.has(w.k))people.workforceNotInPeople.push({key:w.k,name:w.title,cell:`${w.company} ${w.segment}`});
 }
 return {clean,counts:clean.counts,errors:clean.errors,unmapped,unknownKeys:keys.filter(k=>!known.has(k)),
  years:Object.fromEntries(Object.entries(years).map(([y,v])=>[y,{months:[...v.months].sort((a,b)=>a-b),inScope:fixedText(v.inScope),excluded:fixedText(v.excluded)}])),
  people,canCommit:clean.errors.length===0&&clean.sales.length>0};
}
const fixedText=v=>{const s=(v<0n?-v:v).toString().padStart(19,'0'),i=s.slice(0,-18).replace(/^0+(?=\d)/,''),f=s.slice(-18,-12);return (v<0n?'-':'')+i+'.'+f;};
// One committed batch at a time: a new import replaces the data version only after the previous one is rolled back,
// so the version a run used stays reproducible.
export async function commitSource(db,actor,parsed,{fileName,fileSha256}){
 if((await db.query("SELECT 1 FROM import_batch WHERE kind=$1 AND state='committed'",[KIND])).rowCount)fail('A Sales_Monthly import is already committed. Roll it back before importing again.',409);
 const p=await previewSource(db,parsed);
 if(!p.canCommit)fail(`The file has ${p.errors.length} row error(s); nothing was imported.`);
 const summary={counts:p.counts,years:p.years,unmapped:p.unmapped,unknownKeys:p.unknownKeys,people:p.clean.people.length};
 const batch=(await db.query("INSERT INTO import_batch(kind,file_name,file_sha256,state,summary,created_by,committed_at) VALUES($1,$2,$3,'committed',$4,$5,now()) RETURNING id",[KIND,fileName,fileSha256,JSON.stringify(summary),actor?.id||null])).rows[0].id;
 const s=p.clean.sales;
 for(let i=0;i<s.length;i+=500){const part=s.slice(i,i+500);
  await db.query(`INSERT INTO sales_month_source(import_batch_id,row_no,year,month,company_code,segment,odoo_team_id,team_name,odoo_user_id,odoo_user,employee_key,salesperson,value,volume)
   SELECT $1,* FROM unnest($2::int[],$3::int[],$4::int[],$5::text[],$6::text[],$7::int[],$8::text[],$9::int[],$10::text[],$11::int[],$12::text[],$13::numeric[],$14::numeric[])`,
   [batch,part.map(r=>r.row),part.map(r=>r.year),part.map(r=>r.month),part.map(r=>r.company),part.map(r=>r.segment),part.map(r=>r.odooTeamId),part.map(r=>r.team),part.map(r=>r.odooUserId),part.map(r=>r.odooUser),part.map(r=>r.key),part.map(r=>r.name),part.map(r=>fixedText(r.value)),part.map(r=>r.volume===null?null:fixedText(r.volume))]);}
 for(const q of p.clean.people)
  await db.query('INSERT INTO sales_person_source(import_batch_id,employee_key,name,company_code,segment,team_key,odoo_user_ids,joining_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[batch,q.key,q.name,q.company,q.segment,q.teamKey,q.odooUserIds,q.joining]);
 const result={batch,rows:s.length,inScope:p.counts.inScope,people:p.clean.people.length,unmapped:p.unmapped.length};
 await cycleAudit(db,actor,{action:'SALES_MONTHLY_SOURCE_IMPORTED',entityType:'import_batch',entityId:batch,after:{...result,file:fileName,years:p.years}});
 return result;
}
export async function rollbackSource(db,actor,batchId){
 const b=(await db.query('SELECT * FROM import_batch WHERE id=$1 AND kind=$2 FOR UPDATE',[batchId,KIND])).rows[0];
 if(!b)fail('No Sales_Monthly import with this id.',404);if(b.state!=='committed')fail('This import is not committed.',409);
 // the rows stay (stored runs name this batch in their input); the batch is no longer the data version in force
 await db.query("UPDATE import_batch SET state='rolled_back',rolled_back_at=now(),rolled_back_by=$2 WHERE id=$1",[b.id,actor?.id||null]);
 await cycleAudit(db,actor,{action:'SALES_MONTHLY_SOURCE_ROLLED_BACK',entityType:'import_batch',entityId:b.id,before:{state:'committed'},after:{state:'rolled_back'}});
 return {batch:b.id};
}
// The data version in force: the latest committed batch, as engine rows and People. null when none is committed.
// The Sales_Monthly batch in force (id, committed at), without its rows — for "is the run in force up to date?".
export async function sourceInForce(db){
 return (await db.query("SELECT id batch,committed_at FROM import_batch WHERE kind=$1 AND state='committed' ORDER BY committed_at DESC LIMIT 1",[KIND])).rows[0]||null;
}
export async function loadSource(db){
 const b=(await db.query("SELECT id,committed_at FROM import_batch WHERE kind=$1 AND state='committed' ORDER BY committed_at DESC LIMIT 1",[KIND])).rows[0];
 if(!b)return null;
 const rows=(await db.query('SELECT year,month,company_code,segment,employee_key,value::text v,volume::text q FROM sales_month_source WHERE import_batch_id=$1',[b.id])).rows
  .map(r=>({year:r.year,month:r.month,company:r.company_code,segment:r.segment,employeeKey:r.employee_key,value:D(r.v),volume:r.q===null?null:D(r.q)}));
 const people=new Map((await db.query('SELECT employee_key,name,company_code,segment,joining_date::text j FROM sales_person_source WHERE import_batch_id=$1',[b.id])).rows.map(r=>[r.employee_key,{name:r.name,company:r.company_code,segment:r.segment,joining:r.j}]));
 return {batch:b.id,committedAt:b.committed_at,rows,people};
}
