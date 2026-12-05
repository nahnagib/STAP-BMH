// SPLIT_CLEANUP Part 6 (D-146): Data → "Upload sales history (Excel)". The Admin loads the golden-file format
// (Sales_Monthly + People, Assumptions, optional Expected_Results / Cells / Persons) from the screen instead of waiting
// for the Odoo connection. Built on the Sales_Monthly source import (lib/prognosis-source.mjs, D-105…D-111):
//   preview  — stored as a preview batch: months covered, rows and totals per year × company-segment, people not in
//              STAP, teams not B2B/B2C (skipped), the Assumptions (cutoff, ASP uplift), the expected results
//   load     — the new data version REPLACES the history of the months in the file (never added on top): the months the
//              file does not cover are carried over from the version in force; that version is kept (rolled_back with
//              `supersededBy`) and can be restored; audited
//   restore  — puts an earlier version back in force (the current one is kept), audited
//   compare  — after "Recalculate prognosis" (the engine, never the sheet's numbers, rule 1): the stored run per cell
//              and per person against the sheet's Expected_Results / Cells / Persons, ✓ within 0.01 LYD
// Admin only (checked here, on the server).
import {query,transaction,fail} from './db.mjs';
import {requireAdmin} from './policy.mjs';
import {readWorkbook,cellValue} from './xlsx-read.mjs';
import {D,fixed,sub,absD,cmp,sum} from './engine/decimal.mjs';
import {parseSourceWorkbook,previewSource,commitSource,KIND} from './prognosis-source.mjs';
import {cycleAudit} from './cycle/audit.mjs';
import {updateConfig} from './cycle/cycle.mjs';

const TOL=D('0.01');
const CO={majaal:'MAJAAL',tika:'TIKA'};
const num=v=>{const x=cellValue(v);if(x===null||x===undefined||x==='')return null;try{return fixed(D(x),6);}catch{return null;}};
const ym=(y,m)=>`${y}-${String(m).padStart(2,'0')}`;

// The extra sheets: Assumptions (cutoff year / month, ASP uplift) and the expected results (cells + persons).
export async function readExtras(buffer){
 const wb=await readWorkbook(buffer),out={assumptions:null,expected:null};
 const a=wb.getWorksheet('Assumptions');
 if(a){const kv={};a.eachRow((r,i)=>{if(i>1){const k=String(cellValue(r.getCell(1).value)??'').trim().toLowerCase();if(k)kv[k]=cellValue(r.getCell(2).value);}});
  const find=p=>Object.entries(kv).find(([k])=>k.startsWith(p))?.[1];
  const y=Number(find('cutoff year')),m=Number(find('cutoff month')),u=find('asp uplift');
  out.assumptions={cutoffYear:Number.isInteger(y)?y:null,cutoffMonth:Number.isInteger(m)&&m>=1&&m<=12?m:null,aspUplift:u===undefined||u===null?null:num(u)};}
 const cs=wb.getWorksheet('Cells'),ps=wb.getWorksheet('Persons');
 if(cs||ps){
  const head=ws=>{const h={};ws.getRow(1).eachCell((c,i)=>{h[String(cellValue(c.value)??'').trim()]=i;});return h;};
  const cells=[],persons=[];
  if(cs){const h=head(cs);cs.eachRow((r,i)=>{if(i===1)return;const co=CO[String(cellValue(r.getCell(h.Company).value)??'').trim().toLowerCase()],sg=String(cellValue(r.getCell(h.Segment).value)??'').trim();
   if(co&&['B2B','B2C'].includes(sg))cells.push({company:co,segment:sg,closed:num(r.getCell(h['Closed 2026']).value),prognosis:num(r.getCell(h['Prognosis 2027']).value)});});}
  if(ps){const h=head(ps);ps.eachRow((r,i)=>{if(i===1)return;const key=Number(cellValue(r.getCell(h['Salesperson Key']).value));if(!Number.isInteger(key))return;
   persons.push({key,name:String(cellValue(r.getCell(h.Salesperson).value)??''),company:CO[String(cellValue(r.getCell(h.Company).value)??'').trim().toLowerCase()]||null,segment:String(cellValue(r.getCell(h.Segment).value)??'').trim(),
    closed:num(r.getCell(h['Closed 2026']).value),prognosis:num(r.getCell(h['Prognosis 2027']).value)});});}
  out.expected={cells,persons};}
 return out;
}

// POST data/sales-upload/preview (multipart file) — nothing is loaded; the preview batch keeps what Load will commit.
export async function previewUpload(actor,buffer,fileName,fileSha256){
 requireAdmin(actor);
 const parsed=await parseSourceWorkbook(buffer),extras=await readExtras(buffer);
 // D-157: the template's two grey example rows are ignored (and listed)
 const examples=parsed.sales.filter(isExampleRow);parsed.sales=parsed.sales.filter(r=>!isExampleRow(r));
 const p=await previewSource({query},parsed);
 // D-157: one unit per company — from the Unit column when the file has it (mixed units, or a unit other than the
 // company's unit in STAP, block the upload: volumes of different units are never added, rule 5); else the company's unit
 const setting=new Map((await query('SELECT c.code,array_agg(DISTINCT cc.unit_code) u FROM company_channel cc JOIN company c ON c.id=cc.company_id WHERE cc.active GROUP BY c.code')).rows.map(r=>[r.code,r.u]));
 const fileUnits={};for(const r of p.clean.sales)if(r.inScope&&r.unit)(fileUnits[r.company]??=new Set()).add(r.unit.toUpperCase());
 const hasUnit=p.clean.sales.some(r=>r.unit),unitErrors=[];
 for(const [co,set] of Object.entries(fileUnits)){
  if(set.size>1)unitErrors.push({sheet:'Sales_Monthly',row:null,code:'MIXED_UNITS',message:`${co==='MAJAAL'?'Majaal':'Tika'}: more than one unit in the file (${[...set].join(', ')}). Use one unit per company.`});
  else{const u=[...set][0],want=setting.get(co)||[];if(want.length&&!want.includes(u))unitErrors.push({sheet:'Sales_Monthly',row:null,code:'UNIT_DIFFERS',message:`${co==='MAJAAL'?'Majaal':'Tika'}: the file says ${u}, STAP counts this company in ${want.join(', ')}.`});}}
 if(hasUnit)for(const r of p.clean.sales)if(r.inScope&&!r.unit)unitErrors.push({sheet:'Sales_Monthly',row:r.row,code:'UNIT_MISSING',message:'Unit is empty.'});
 p.errors.push(...unitErrors);if(unitErrors.length)p.canCommit=false;
 const units=Object.fromEntries([...setting].map(([co,u])=>[co,{unit:fileUnits[co]?[...fileUnits[co]][0]:u.join(', '),source:fileUnits[co]?'FILE':'SETTING'}]));
 const months=[...new Set(p.clean.sales.map(r=>ym(r.year,r.month)))].sort();
 const totals={};for(const r of p.clean.sales){if(!r.inScope)continue;const k=`${r.year}|${r.company}|${r.segment}`;totals[k]=(totals[k]||0n)+r.value;}
 const skipped={rows:p.clean.sales.filter(r=>!r.inScope).length,teams:p.unmapped};
 const inForce=await versionInForce();
 const replaces=inForce?{batch:inForce.id,fileName:inForce.file_name,months:months.filter(m=>inForce.months.includes(m)).length}:null;
 const summary={fileName,months:{first:months[0]??null,last:months.at(-1)??null,count:months.length,list:months},rows:p.counts.rows,inScopeRows:p.counts.inScope,
  totals:Object.entries(totals).map(([k,v])=>{const [year,company,segment]=k.split('|');return {year:Number(year),company,segment,value:fixed(v,2)};}).sort((a,b)=>a.year-b.year||a.company.localeCompare(b.company)||a.segment.localeCompare(b.segment)),
  unknownPeople:p.unknownKeys.map(k=>({key:k,name:p.clean.sales.find(r=>r.key===k)?.name||p.clean.people.find(x=>x.key===k)?.name||null})),
  skipped,errors:p.errors.slice(0,50),errorCount:p.errors.length,people:p.clean.people.length,assumptions:extras.assumptions,suggestedSettings:suggestedSettings(extras.assumptions),
  expected:extras.expected?{cells:extras.expected.cells.length,persons:extras.expected.persons.length}:null,replaces,canLoad:p.canCommit,units,examples:examples.map(r=>({row:r.row,key:r.key,name:r.name}))};
 const id=(await query("INSERT INTO import_batch(kind,file_name,file_sha256,state,summary,created_by) VALUES($1,$2,$3,'preview',$4,$5) RETURNING id",
  [KIND,fileName,fileSha256,JSON.stringify({...summary,payload:{parsed:{sales:parsed.sales.map(r=>({...r,value:r.value===null?null:String(r.value),volume:r.volume===null?null:String(r.volume)})),people:parsed.people},expectedFull:extras.expected}}),actor.id])).rows[0].id;
 return {batch:id,...summary};
}

// The two grey example rows of STAP_Template_Sales_History.xlsx (README: "Grey italic rows = EXAMPLES")
const EXAMPLES=[[2026,11,201,'250000','1400'],[2026,11,71,'180000','3300']];
const isExampleRow=r=>EXAMPLES.some(([y,m,k,v,q])=>r.year===y&&r.month===m&&r.key===k&&String(r.value)===v&&String(r.volume)===q);
// The version in force with the months it covers.
async function versionInForce(db={query}){
 const b=(await db.query("SELECT id,file_name,committed_at FROM import_batch WHERE kind=$1 AND state='committed' ORDER BY committed_at DESC LIMIT 1",[KIND])).rows[0];
 if(!b)return null;
 const ms=(await db.query('SELECT DISTINCT year,month FROM sales_month_source WHERE import_batch_id=$1 ORDER BY 1,2',[b.id])).rows.map(r=>ym(r.year,r.month));
 return {...b,months:ms};
}

// POST imports/:id/commit (kind sales_monthly_source) — Load. The Assumptions are not written here: the screen offers
// them as plan settings through the plan's own configuration save (POST cycles/:id/config: versioned, audited, frozen
// once the plan is launched); `suggestedSettings` below gives the values in that form.
export async function loadUpload(actor,batchId,{cycleId=null}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const b=(await db.query("SELECT * FROM import_batch WHERE id=$1 AND kind=$2 FOR UPDATE",[batchId,KIND])).rows[0];
  if(!b)fail('No sales upload with this id.',404);if(b.state!=='preview')fail('This upload is not a preview any more: upload the file again.',409);
  if(b.summary.canLoad===false)fail('The file has problems (see the preview): nothing was loaded.',422,{code:'UPLOAD_PROBLEMS'});   // e.g. mixed units (D-157)
  const pl=b.summary.payload,parsed={sales:pl.parsed.sales,people:pl.parsed.people};
  // replace by month: the new version = the file + the months of the version in force that the file does not cover
  const old=await versionInForce(db),inFile=new Set(b.summary.months.list);
  if(old){
   const carry=(await db.query('SELECT row_no,year,month,company_code,segment,odoo_team_id,team_name,odoo_user_id,odoo_user,employee_key,salesperson,value::text v,volume::text q FROM sales_month_source WHERE import_batch_id=$1',[old.id])).rows
    .filter(r=>!inFile.has(ym(r.year,r.month)));
   const co={MAJAAL:'Majaal',TIKA:'Tika'};
   parsed.sales.push(...carry.map((r,i)=>({row:100000+i,year:r.year,month:r.month,company:co[r.company_code]||r.company_code,segment:r.segment,odooTeamId:r.odoo_team_id,team:r.team_name,odooUserId:r.odoo_user_id,odooUser:r.odoo_user,key:r.employee_key,name:r.salesperson,value:r.v,volume:r.q})));
   if(!parsed.people.length)parsed.people=(await db.query('SELECT employee_key k,name,company_code c,segment,team_key,odoo_user_ids,joining_date::text j FROM sales_person_source WHERE import_batch_id=$1',[old.id])).rows
    .map((r,i)=>({row:i+2,key:r.k,name:r.name,company:co[r.c]||r.c,segment:r.segment,teamKey:r.team_key,odooUserIds:r.odoo_user_ids||[],joining:r.j}));
   await db.query("UPDATE import_batch SET state='rolled_back',rolled_back_at=now(),rolled_back_by=$2,summary=summary||jsonb_build_object('supersededBy',$3::text) WHERE id=$1",[old.id,actor.id,b.id]);
  }
  const r=await commitSource(db,actor,parsed,{fileName:b.file_name,fileSha256:b.file_sha256});
  // the preview batch becomes the record of the upload (its payload dropped); the committed batch is the data version
  const {payload,...summary}=b.summary;
  await db.query("UPDATE import_batch SET state='discarded',summary=$2 WHERE id=$1",[b.id,JSON.stringify({...summary,loadedAs:r.batch})]);
  await db.query("UPDATE import_batch SET summary=summary||$2::jsonb WHERE id=$1",[r.batch,JSON.stringify({upload:{months:summary.months,replaced:old?.id??null,carriedMonths:old?old.months.filter(m=>!inFile.has(m)):[]},expected:payload.expectedFull||null,assumptions:summary.assumptions})]);
  await cycleAudit(db,actor,{action:'SALES_UPLOAD_LOADED',entityType:'import_batch',entityId:r.batch,cycleId,before:old?{batch:old.id,file:old.file_name,months:old.months.length}:null,
   after:{batch:r.batch,file:b.file_name,months:summary.months,rows:r.rows,replacedMonths:old?old.months.filter(m=>inFile.has(m)).length:0}});
  return {...r,replaced:old?.id??null,suggestedSettings:suggestedSettings(summary.assumptions)};
 });
}
// The Assumptions as plan settings: the cutoff = the last day of the cutoff month; the ASP uplift as a fraction (0.10).
export function suggestedSettings(a){
 if(!a)return null;
 const cut=a.cutoffYear&&a.cutoffMonth?new Date(Date.UTC(a.cutoffYear,a.cutoffMonth,0)).toISOString().slice(0,10):null;
 return {historicalCutoffDate:cut,aspUplift:a.aspUplift===null?null:fixed(D(a.aspUplift),4)};
}
// POST data/sales-upload/apply-settings {cycle} — the Assumptions of the version in force as the plan's settings
// (cutoff date, ASP uplift), through the plan's own configuration save: validated, versioned, audited, and refused
// once the plan is launched (the configuration is frozen then).
export async function applySettings(actor,{cycle}={}){
 requireAdmin(actor);
 const b=(await query("SELECT summary->'assumptions' a FROM import_batch WHERE kind=$1 AND state='committed' ORDER BY committed_at DESC LIMIT 1",[KIND])).rows[0];
 const s=suggestedSettings(b?.a||null);if(!s)fail('The sales history in force has no Assumptions sheet.',409);
 const c=(await query('SELECT config,row_version,historical_cutoff_date::text cut FROM planning_cycle WHERE id=$1 AND deleted_at IS NULL',[cycle])).rows[0];if(!c)fail('No such plan.',404);
 const r=await updateConfig(actor,cycle,{config:{...c.config,...(s.aspUplift!==null?{aspUplift:s.aspUplift}:{})},version:c.row_version,historicalCutoffDate:s.historicalCutoffDate??c.cut});
 return {...r,applied:s};
}
// POST data/sales-upload/:id/cancel — a preview not loaded is discarded.
export async function cancelUpload(actor,batchId){
 requireAdmin(actor);
 const r=await query("UPDATE import_batch SET state='discarded',summary=summary-'payload' WHERE id=$1 AND kind=$2 AND state='preview' RETURNING id",[batchId,KIND]);
 if(!r.rowCount)fail('No upload preview with this id.',404);
 return {ok:true};
}
// GET data/sales-upload — the version in force and the earlier ones (restorable).
export async function uploadVersions(actor){
 requireAdmin(actor);
 const rows=(await query("SELECT id,file_name,state,committed_at,rolled_back_at,summary->'upload' up,summary->'years' years,summary->'counts' counts FROM import_batch WHERE kind=$1 AND state IN ('committed','rolled_back') ORDER BY committed_at DESC",[KIND])).rows;
 return {inForce:rows.find(r=>r.state==='committed')||null,versions:rows.map(r=>{const ys=Object.entries(r.years||{}),first=ys[0],last=ys.at(-1);
  return {id:r.id,fileName:r.file_name,state:r.state,committedAt:r.committed_at,replacedAt:r.rolled_back_at,rows:r.counts?.rows??null,
   months:r.up?.months??(first?{first:ym(first[0],first[1].months[0]),last:ym(last[0],last[1].months.at(-1))}:null)};})};
}
// POST data/sales-upload/:id/restore — an earlier version back in force; the current one is kept.
export async function restoreUpload(actor,batchId){
 requireAdmin(actor);
 return transaction(async db=>{
  const b=(await db.query("SELECT id,state,file_name FROM import_batch WHERE id=$1 AND kind=$2 FOR UPDATE",[batchId,KIND])).rows[0];
  if(!b)fail('No sales history version with this id.',404);if(b.state!=='rolled_back')fail('This version is already in force.',409);
  const cur=await versionInForce(db);
  if(cur)await db.query("UPDATE import_batch SET state='rolled_back',rolled_back_at=now(),rolled_back_by=$2 WHERE id=$1",[cur.id,actor.id]);
  await db.query("UPDATE import_batch SET state='committed',committed_at=now(),rolled_back_at=null,rolled_back_by=null WHERE id=$1",[b.id]);
  await cycleAudit(db,actor,{action:'SALES_UPLOAD_RESTORED',entityType:'import_batch',entityId:b.id,before:cur?{batch:cur.id,file:cur.file_name}:null,after:{batch:b.id,file:b.file_name}});
  return {batch:b.id,replaced:cur?.id??null};
 });
}

// GET cycles/:id/sales-upload/compare — the plan's latest stored run against the expected results of the version in
// force: per cell and per person, ✓ when within 0.01 LYD. Nothing to compare → {available:false}.
export async function compareUpload(actor,cycleId){
 requireAdmin(actor);
 const b=(await query("SELECT id,summary->'expected' e FROM import_batch WHERE kind=$1 AND state='committed' ORDER BY committed_at DESC LIMIT 1",[KIND])).rows[0];
 if(!b?.e||(!b.e.cells?.length&&!b.e.persons?.length))return {available:false};
 const run=(await query('SELECT id,created_at FROM cycle_forecast_run WHERE cycle_id=$1 ORDER BY created_at DESC LIMIT 1',[cycleId])).rows[0];
 if(!run)return {available:true,run:null,cells:[],persons:[]};
 const lines=(await query(`SELECT co.code company,sg.code segment,w.employee_key k,l.closed_value::text c,l.forecast_value::text p FROM cycle_forecast_line l JOIN workforce_member w ON w.id=l.workforce_member_id
  JOIN company_channel cc ON cc.id=l.company_channel_id JOIN company co ON co.id=cc.company_id JOIN segment sg ON sg.id=cc.segment_id WHERE l.run_id=$1`,[run.id])).rows;
 const cmpOf=(got,want)=>{if(want===null||want===undefined)return {got,want:null,diff:null,ok:null};if(got===null)return {got:null,want,diff:null,ok:false};
  const d=sub(D(got),D(want));return {got:fixed(D(got),2),want:fixed(D(want),2),diff:fixed(d,2),ok:cmp(absD(d),TOL)<=0};};
 const tot=(xs,f)=>{const v=xs.map(x=>x[f]).filter(x=>x!==null);return v.length?fixed(sum(v.map(x=>D(x))),6):null;};
 const cells=b.e.cells.map(c=>{const xs=lines.filter(l=>l.company===c.company&&l.segment===c.segment);return {company:c.company,segment:c.segment,prognosis:cmpOf(tot(xs.map(x=>({v:x.p})),'v'),c.prognosis),closed:cmpOf(tot(xs.map(x=>({v:x.c})),'v'),c.closed)};});
 const persons=b.e.persons.map(p=>{const l=lines.find(x=>x.k===p.key&&x.company===p.company&&x.segment===p.segment);return {key:p.key,name:p.name,company:p.company,segment:p.segment,prognosis:cmpOf(l?.p??null,p.prognosis),closed:cmpOf(l?.c??null,p.closed)};});
 const group=cmpOf(tot(cells.map(c=>({v:c.prognosis.got})),'v'),b.e.cells.length?fixed(sum(b.e.cells.map(c=>D(c.prognosis))),6):null);
 const all=[...cells.flatMap(c=>[c.prognosis,c.closed]),...persons.flatMap(p=>[p.prognosis,p.closed]),group].filter(x=>x.ok!==null);
 return {available:true,run:{id:run.id,at:run.created_at},group,cells,persons,allOk:all.length>0&&all.every(x=>x.ok),mismatches:all.filter(x=>!x.ok).length};
}
