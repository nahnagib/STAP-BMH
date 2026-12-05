// ADMIN_ONLY_STRUCTURE Part 5 (D-158): Admin › Data › "Upload prognosis {year}" in the format of
// docs/implementation/templates/STAP_Template_Prognosis.xlsx — Persons (one row per salesperson × company × segment)
// and Cells (the totals the persons must add up to). Kept as an **uploaded prognosis** (source "Excel upload", file
// name, date; tables prognosis_upload_line / _cell), separate from the calculated one (rule 6): the calculated run is
// never changed. The plan setting "Prognosis used in the plan" (config prognosisSource CALCULATED | UPLOADED +
// prognosisUpload = the version) decides which one the screens show — lib/cycle/forecasts.mjs#runLines and
// #prognosisByCell overlay the uploaded figures — so "vs prognosis %" uses the chosen one.
// Checks (the README): the year is the plan year, SalespersonKey exists and is Active, no duplicates, Value ≥ 0, Volume
// > 0 when Value > 0, one Unit per company (= the company's unit in STAP), Σ persons = Cells within 1 LYD per cell
// (blocking); ASP 2027 ≠ Value ÷ Volume by more than 0.5% is a warning. The template's example rows are ignored.
import {query,transaction,fail} from './db.mjs';
import {requireAdmin} from './policy.mjs';
import {readWorkbook,cellValue} from './xlsx-read.mjs';
import {D,fixed,sum,div,absD,sub,cmp} from './engine/decimal.mjs';
import {cycleAudit} from './cycle/audit.mjs';
import {getCycle} from './cycle/store.mjs';

export const KIND='prognosis_upload';
const TOL=D('1'),ASP_TOL=D('0.005');
const norm=h=>String(h??'').toLowerCase().replace(/\(.*?\)/g,'').replace(/[^a-z0-9]/g,'');
const PERSON_COLS={year:'year',salespersonkey:'key',salesperson:'name',company:'company',segment:'segment',prognosisvalue:'value',prognosisvolume:'volume',unit:'unit',asp2027:'asp',methodnote:'note'};
const CELL_COLS={year:'year',company:'company',segment:'segment',prognosisvalue:'value',prognosisvolume:'volume',unit:'unit'};
const CO={majaal:'MAJAAL',tika:'TIKA'};
const dec=v=>{const x=cellValue(v);if(x===null||x===undefined||x==='')return null;try{return D(x);}catch{return NaN;}};
const s6=x=>x===null||x===undefined||Number.isNaN(x)?null:fixed(x,6);
// the template's grey example rows
const isExamplePerson=r=>(r.key===201&&/^name x$/i.test(r.name||'')&&String(r.raw.value)==='3200000')||(r.key===202&&/^name 1$/i.test(r.name||'')&&String(r.raw.value)==='1800000');
const isExampleCell=r=>r.year===2027&&r.company==='MAJAAL'&&r.segment==='B2B'&&String(r.raw.value)==='5000000'&&String(r.raw.volume)==='25500';

function rows(wb,name,cols){
 const ws=wb.getWorksheet(name);if(!ws)return null;
 const map=[];ws.getRow(1).eachCell((c,i)=>{const k=cols[norm(cellValue(c.value))];if(k)map[i]=k;});
 const out=[];ws.eachRow((r,i)=>{if(i===1)return;const raw={};let any=false;r.eachCell({includeEmpty:true},(c,j)=>{const k=map[j];if(!k)return;raw[k]=cellValue(c.value);if(raw[k]!==null&&raw[k]!==undefined&&raw[k]!=='')any=true;});
  if(any)out.push({row:i,raw});});
 return {rows:out,missing:Object.values(cols).filter(k=>!map.includes(k)&&!['note','asp','unit','name','volume'].includes(k))};
}
// pure: the workbook's rows checked against the people, the plan year and the company units
export async function parsePrognosis(buffer){
 let wb;try{wb=await readWorkbook(buffer);}catch{fail('The file could not be read as an Excel workbook.');}
 const P=rows(wb,'Persons',PERSON_COLS),C=rows(wb,'Cells',CELL_COLS);
 return {persons:P,cells:C};
}
export function checkPrognosis({persons,cells},{year,people,units}){
 const problems=[],add=(level,code,sheet,row,extra={})=>problems.push({level,code,sheet,row,...extra});
 if(!persons){add('error','SHEET_MISSING','Persons',null,{to:'Persons'});return {problems,lines:[],cellRows:[],examples:[]};}
 if(!cells)add('error','SHEET_MISSING','Cells',null,{to:'Cells'});
 for(const m of persons.missing)add('error','HEADER_MISSING','Persons',1,{to:m});
 for(const m of cells?.missing||[])add('error','HEADER_MISSING','Cells',1,{to:m});
 const examples=[],lines=[],seen=new Set();
 for(const {row,raw} of persons.rows){
  const r={row,raw,year:Number(raw.year),key:Number(raw.key),name:raw.name==null?null:String(raw.name).trim(),company:CO[String(raw.company??'').trim().toLowerCase()]||null,segment:String(raw.segment??'').trim().toUpperCase(),
   value:dec(raw.value),volume:dec(raw.volume),unit:raw.unit?String(raw.unit).trim().toUpperCase():null,asp:dec(raw.asp),note:raw.note?String(raw.note).trim():null};
  if(isExamplePerson(r)){examples.push({sheet:'Persons',row,key:r.key,name:r.name});continue;}
  const e=(code,extra={})=>add('error',code,'Persons',row,{key:r.key,name:r.name,...extra});
  if(r.year!==year){e('YEAR',{to:year});continue;}
  if(!Number.isInteger(r.key)){e('PERSON_KEY');continue;}
  const p=people.get(r.key);if(!p){e('UNKNOWN_PERSON');continue;}if(p.status!=='Active'){e('PERSON_NOT_ACTIVE');continue;}
  if(!r.company){e('PERSON_COMPANY');continue;}if(!['B2B','B2C'].includes(r.segment)){e('SEGMENT');continue;}
  const k=`${r.key}|${r.company}|${r.segment}`;if(seen.has(k)){e('DUPLICATE_ROW');continue;}seen.add(k);
  if(r.value===null||Number.isNaN(r.value)||r.value<0n){e('VALUE');continue;}
  if(Number.isNaN(r.volume)||(r.value>0n&&!(r.volume>0n))){e('VOLUME');continue;}
  if(r.asp!==null&&!Number.isNaN(r.asp)&&r.volume>0n){const real=div(r.value,r.volume);if(real&&real>0n&&cmp(absD(div(sub(r.asp,real),real)),ASP_TOL)>0)add('warning','ASP_DIFFERS','Persons',row,{key:r.key,name:r.name,to:fixed(real,2)});}
  lines.push(r);
 }
 const cellRows=[];
 for(const {row,raw} of cells?.rows||[]){
  const c={row,raw,year:Number(raw.year),company:CO[String(raw.company??'').trim().toLowerCase()]||null,segment:String(raw.segment??'').trim().toUpperCase(),value:dec(raw.value),volume:dec(raw.volume),unit:raw.unit?String(raw.unit).trim().toUpperCase():null};
  if(isExampleCell(c)){examples.push({sheet:'Cells',row,key:`${c.company} ${c.segment}`});continue;}
  if(c.year!==year){add('error','YEAR','Cells',row,{to:year});continue;}
  if(!c.company||!['B2B','B2C'].includes(c.segment)||c.value===null||Number.isNaN(c.value)){add('error','CELL_ROW','Cells',row);continue;}
  cellRows.push(c);
 }
 // one unit per company, the company's unit in STAP (persons and cells)
 const byCo={};for(const x of [...lines,...cellRows])if(x.unit)(byCo[x.company]??=new Set()).add(x.unit);
 for(const [co,set] of Object.entries(byCo)){if(set.size>1)add('error','MIXED_UNITS',null,null,{key:co,to:[...set].join(', ')});else if(units.get(co)&&!units.get(co).includes([...set][0]))add('error','UNIT_DIFFERS',null,null,{key:co,to:[...set][0]});}
 // Σ persons = Cells within 1 LYD, per cell
 const cellsSeen=new Set();
 for(const c of cellRows){const k=`${c.company}|${c.segment}`;cellsSeen.add(k);
  const s=sum(lines.filter(l=>l.company===c.company&&l.segment===c.segment).map(l=>l.value));
  if(cmp(absD(sub(s??0n,c.value)),TOL)>0)add('error','CELL_MISMATCH','Cells',c.row,{key:`${c.company} ${c.segment}`,to:fixed(sub(s??0n,c.value),2)});}
 for(const k of new Set(lines.map(l=>`${l.company}|${l.segment}`)))if(cells&&!cellsSeen.has(k))add('error','CELL_MISSING','Cells',null,{key:k.replace('|',' ')});
 return {problems,lines,cellRows,examples};
}

const ids=async db=>Object.fromEntries((await db.query('SELECT code,id FROM company UNION ALL SELECT code,id FROM segment')).rows.map(r=>[r.code,r.id]));
async function context(db,cycleId){
 const c=await getCycle(db,cycleId);
 const people=new Map((await db.query('SELECT key,name,status FROM employee')).rows.map(r=>[r.key,r]));
 const units=new Map((await db.query('SELECT c.code,array_agg(DISTINCT cc.unit_code) u FROM company_channel cc JOIN company c ON c.id=cc.company_id WHERE cc.active GROUP BY c.code')).rows.map(r=>[r.code,r.u]));
 return {c,people,units};
}
// POST data/prognosis-upload/preview?cycle=… (multipart) — nothing saved but the preview batch
export async function previewUpload(actor,cycleId,buffer,fileName,fileSha256){
 requireAdmin(actor);if(!cycleId)fail('Choose the plan.',422);
 const {c,people,units}=await context({query},cycleId),parsed=await parsePrognosis(buffer);
 const r=checkPrognosis(parsed,{year:c.planning_year,people,units});
 const errors=r.problems.filter(x=>x.level==='error');
 const totals=[...new Set(r.lines.map(l=>`${l.company}|${l.segment}`))].sort().map(k=>{const [company,segment]=k.split('|'),ls=r.lines.filter(l=>l.company===company&&l.segment===segment),cell=r.cellRows.find(x=>x.company===company&&x.segment===segment);
  return {company,segment,persons:ls.length,value:s6(sum(ls.map(l=>l.value))),volume:s6(sum(ls.map(l=>l.volume).filter(v=>v!==null))),cell:cell?s6(cell.value):null};});
 const summary={fileName,cycle:{id:c.id,name:c.name,year:c.planning_year},persons:r.lines.length,cells:r.cellRows.length,totals,examples:r.examples,problems:r.problems,canLoad:!errors.length&&r.lines.length>0};
 const payload={lines:r.lines.map(l=>({row:l.row,key:l.key,company:l.company,segment:l.segment,value:s6(l.value),volume:s6(l.volume),unit:l.unit,asp:s6(l.asp),note:l.note})),cells:r.cellRows.map(x=>({company:x.company,segment:x.segment,value:s6(x.value),volume:s6(x.volume),unit:x.unit}))};
 const id=(await query("INSERT INTO import_batch(kind,file_name,file_sha256,state,summary,created_by) VALUES($1,$2,$3,'preview',$4,$5) RETURNING id",[KIND,fileName,fileSha256,JSON.stringify({...summary,payload}),actor.id])).rows[0].id;
 return {batch:id,...summary};
}
// POST data/prognosis-upload/:id/load — stored as a new uploaded version (the calculated prognosis is not touched)
export async function loadUpload(actor,batchId){
 requireAdmin(actor);
 return transaction(async db=>{
  const b=(await db.query('SELECT * FROM import_batch WHERE id=$1 AND kind=$2 FOR UPDATE',[batchId,KIND])).rows[0];if(!b)fail('No prognosis upload with this id.',404);
  if(b.state!=='preview')fail('This upload is not a preview any more: upload the file again.',409);
  if(!b.summary.canLoad)fail('The file has problems (see the preview): nothing was loaded.',422,{code:'UPLOAD_PROBLEMS'});
  const I=await ids(db),{payload,...summary}=b.summary,y=summary.cycle.year;
  for(const l of payload.lines)await db.query('INSERT INTO prognosis_upload_line(import_batch_id,year,employee_key,company_id,segment_id,value,volume,unit_code,asp,note,row_number) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
   [b.id,y,l.key,I[l.company],I[l.segment],l.value,l.volume,l.unit,l.volume&&D(l.volume)>0n?fixed(div(D(l.value),D(l.volume)),6):null,l.note,l.row]);
  for(const x of payload.cells)await db.query('INSERT INTO prognosis_upload_cell(import_batch_id,year,company_id,segment_id,value,volume,unit_code) VALUES($1,$2,$3,$4,$5,$6,$7)',[b.id,y,I[x.company],I[x.segment],x.value,x.volume,x.unit]);
  const version=Number((await db.query("SELECT count(*)::int n FROM import_batch WHERE kind=$1 AND state='committed'",[KIND])).rows[0].n)+1;
  await db.query("UPDATE import_batch SET state='committed',committed_at=now(),summary=$2 WHERE id=$1",[b.id,JSON.stringify({...summary,version})]);
  await cycleAudit(db,actor,{action:'PROGNOSIS_UPLOADED',entityType:'import_batch',entityId:b.id,cycleId:summary.cycle.id,after:{file:b.file_name,version,year:y,persons:summary.persons,totals:summary.totals}});
  return {batch:b.id,version};
 });
}
// GET data/prognosis-upload?cycle=… — the uploaded versions and which one the plan uses
export async function uploadVersions(actor,cycleId){
 requireAdmin(actor);
 const c=cycleId?await getCycle({query},cycleId):null;
 const rows=(await query(`SELECT b.id,b.file_name,b.committed_at,b.summary,u.display_name who FROM import_batch b LEFT JOIN app_user u ON u.id=b.created_by WHERE b.kind=$1 AND b.state='committed' ${c?"AND (b.summary->'cycle'->>'year')::int=$2":''} ORDER BY b.committed_at DESC`,c?[KIND,c.planning_year]:[KIND])).rows;
 return {source:c?sourceOf(c.config):null,inUse:c?.config?.prognosisUpload||null,started:c?await splitStarted({query},c.id):false,
  versions:rows.map(r=>({id:r.id,version:r.summary.version,fileName:r.file_name,by:r.who,committedAt:r.committed_at,persons:r.summary.persons,totals:r.summary.totals}))};
}
export const sourceOf=cfg=>cfg?.prognosisSource==='UPLOADED'&&cfg?.prognosisUpload?'UPLOADED':'CALCULATED';
// has any split started (a level below the Admin saved or submitted figures)?
async function splitStarted(db,cycleId){return (await db.query("SELECT EXISTS(SELECT 1 FROM allocation WHERE cycle_id=$1 AND source<>'REFERENCE') OR EXISTS(SELECT 1 FROM scope_state WHERE cycle_id=$1 AND submitted_at IS NOT NULL) x",[cycleId])).rows[0].x;}
// POST cycles/:id/prognosis-source {source:'CALCULATED'|'UPLOADED', batch, confirm} — Admin only; once a split has
// started the first call answers 409 CONFIRM_PROGNOSIS_SOURCE; audited. Changes only which figures are shown as the
// prognosis (and the "vs prognosis %"); no target is changed.
export async function setSource(actor,id,{source,batch=null,confirm=false}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});
  if(!['CALCULATED','UPLOADED'].includes(source))fail('Choose Calculated or Uploaded.',422);
  let b=null;
  if(source==='UPLOADED'){b=(await db.query("SELECT id,file_name,committed_at,summary FROM import_batch WHERE kind=$1 AND state='committed' AND id::text=$2",[KIND,String(batch||'')])).rows[0];
   if(!b)fail('Choose an uploaded prognosis.',422);if(Number(b.summary.cycle.year)!==Number(c.planning_year))fail(`This upload is for ${b.summary.cycle.year}, the plan is ${c.planning_year}.`,422,{code:'YEAR'});}
  if(await splitStarted(db,c.id)&&!confirm)fail('Splits have already started with the other prognosis: confirm the switch.',409,{code:'CONFIRM_PROGNOSIS_SOURCE'});
  const before={source:sourceOf(c.config),batch:c.config.prognosisUpload||null};
  const patch=source==='UPLOADED'?{prognosisSource:'UPLOADED',prognosisUpload:b.id,prognosisUploadAt:b.committed_at,prognosisUploadFile:b.file_name}:{prognosisSource:'CALCULATED'};
  await db.query(`UPDATE planning_cycle SET config=(config-'prognosisUpload'-'prognosisUploadAt'-'prognosisUploadFile')||$2::jsonb,row_version=row_version+1 WHERE id=$1`,[c.id,JSON.stringify(patch)]);
  await cycleAudit(db,actor,{action:'PROGNOSIS_SOURCE_CHANGED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,before,after:{source,batch:b?.id??null,file:b?.file_name??null}});
  return {ok:true,source};
 });
}
// GET data/prognosis-upload/compare?cycle=…&batch=… — uploaded vs calculated, per person and per cell, the difference
// in LYD and % (the calculated = the plan's run in force, never recomputed here)
export async function compare(actor,cycleId,batchId){
 requireAdmin(actor);
 const c=await getCycle({query},cycleId),b=batchId||c.config.prognosisUpload;if(!b)fail('No uploaded prognosis to compare.',404);
 const run=(await import('./cycle/forecasts.mjs')).currentRun,r=await run({query},c);
 const calc=r?(await query(`SELECT w.employee_key k,e.name,co.code company,sg.code segment,l.forecast_value::text v,l.forecast_volume::text q FROM cycle_forecast_line l JOIN workforce_member w ON w.id=l.workforce_member_id
   LEFT JOIN employee e ON e.key=w.employee_key JOIN company_channel cc ON cc.id=l.company_channel_id JOIN company co ON co.id=cc.company_id JOIN segment sg ON sg.id=cc.segment_id WHERE l.run_id=$1`,[r.id])).rows:[];
 const up=(await query(`SELECT u.employee_key k,e.name,co.code company,sg.code segment,u.value::text v,u.volume::text q FROM prognosis_upload_line u JOIN employee e ON e.key=u.employee_key JOIN company co ON co.id=u.company_id JOIN segment sg ON sg.id=u.segment_id WHERE u.import_batch_id=$1`,[b])).rows;
 const key=x=>`${x.k}|${x.company}|${x.segment}`,cm=new Map(),um=new Map(up.map(x=>[key(x),x]));
 for(const x of calc){if(x.k===null)continue;   // planned hires: no person key, nothing uploaded for them
  const k=key(x),o=cm.get(k);cm.set(k,o?{...o,v:fixed(D(o.v||'0')+D(x.v||'0'),6)}:x);}
 const diff=(u,cv)=>{if(u===null||cv===null)return {lyd:null,pct:null};const d=sub(D(u),D(cv));return {lyd:fixed(d,2),pct:D(cv)===0n?null:fixed(div(d*100n,D(cv)),1)};};
 const persons=[...new Set([...cm.keys(),...um.keys()])].map(k=>{const a=um.get(k),x=cm.get(k),[kk,company,segment]=k.split('|');
  return {key:Number(kk)||null,name:a?.name||x?.name||null,company,segment,uploaded:a?fixed(D(a.v),2):null,calculated:x?.v?fixed(D(x.v),2):null,...diff(a?a.v:null,x?.v??null)};})
  .sort((p,q)=>p.company.localeCompare(q.company)||p.segment.localeCompare(q.segment)||String(p.name).localeCompare(String(q.name)));
 const cells=[...new Set(persons.map(p=>`${p.company}|${p.segment}`))].sort().map(k=>{const [company,segment]=k.split('|'),ps=persons.filter(p=>p.company===company&&p.segment===segment);
  const u=sum(ps.filter(p=>p.uploaded!==null).map(p=>D(p.uploaded))),cv=r?sum(ps.filter(p=>p.calculated!==null).map(p=>D(p.calculated))):null;
  return {company,segment,uploaded:u===null?null:fixed(u,2),calculated:cv===null?null:fixed(cv,2),...diff(u===null?null:fixed(u,6),cv===null?null:fixed(cv,6))};});
 return {cycle:{id:c.id,name:c.name,year:c.planning_year},run:r?{id:r.id,at:r.created_at}:null,batch:b,persons,cells};
}
// ---------------------------------------------------------------- the overlay used by the screens (rule 6: a copy)
// Lines of the run with the uploaded figures in place of the calculated prognosis, when the plan uses the upload.
export async function overlayLines(db,cfg,lines){
 if(sourceOf(cfg)!=='UPLOADED'||!lines.size)return lines;
 const mem=new Map((await db.query('SELECT id,employee_key,company_id,segment_id FROM workforce_member WHERE id=ANY($1)',[[...lines.keys()]])).rows.map(r=>[r.id,r]));
 const up=new Map((await db.query('SELECT employee_key,company_id,segment_id,value::text v,volume::text q FROM prognosis_upload_line WHERE import_batch_id=$1',[cfg.prognosisUpload])).rows.map(r=>[`${r.employee_key}|${r.company_id}|${r.segment_id}`,r]));
 const out=new Map();
 for(const [id,l] of lines){const m=mem.get(id),u=m?.employee_key?up.get(`${m.employee_key}|${m.company_id}|${m.segment_id}`):null;
  out.set(id,{...l,forecast_value:u?u.v:null,forecast_volume:u?u.q:null,forecast_asp:u&&u.q&&D(u.q)>0n?fixed(div(D(u.v),D(u.q)),6):null,prognosis_source:'UPLOADED'});}
 return out;
}
export async function uploadedCells(db,cfg){
 if(sourceOf(cfg)!=='UPLOADED')return null;
 const rows=(await db.query('SELECT cc.id cell,u.value::text v,u.volume::text q FROM prognosis_upload_cell u JOIN company_channel cc ON cc.company_id=u.company_id AND cc.segment_id=u.segment_id WHERE u.import_batch_id=$1',[cfg.prognosisUpload])).rows;
 return new Map(rows.map(r=>[r.cell,{value:D(r.v),volume:r.q===null?null:D(r.q)}]));
}
