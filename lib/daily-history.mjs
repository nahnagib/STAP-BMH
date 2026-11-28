// Daily sales history import (salesperson × day): parse → clean → match → preview (with the comparison against the
// history already loaded) → commit as one import batch → rollback. The daily rows are the source; the monthly rows
// for the months the file covers are derived from them (source DAILY), and the monthly rows they replace are archived
// in actual_month_archive (never deleted) so a rollback restores them exactly. Cleaning rules: D-50…D-53.
import crypto from 'node:crypto';
import {readWorkbook,sheetRows,cellValue} from './xlsx-read.mjs';
import {fail} from './errors.mjs';
import {cycleAudit} from './cycle/audit.mjs';

export const DATA_SHEET='Data (pivot-ready)',SUMMARY_SHEET='Summary';
const COLUMNS=['Date','Year','Month','Salesperson','SalespersonKey','Value','Volume','Orders'];
const dec=n=>n===null||n===undefined?null:Number(n).toFixed(6);
const isoDate=v=>v instanceof Date?v.toISOString().slice(0,10):(/^\d{4}-\d{2}-\d{2}$/.test(String(v??'').trim())?String(v).trim():null);
const ym=d=>d.slice(0,7);
const monthEnd=m=>{const [y,mo]=m.split('-').map(Number);return new Date(Date.UTC(y,mo,0)).toISOString().slice(0,10);};
// "kaled Alwani" → "Kaled Alwani", "abdulmuhaymin" → "Abdulmuhaymin". Only all-lowercase words change, so
// spellings such as "Al-Araibi" stay as they are.
export const properCase=s=>String(s).trim().replace(/\s+/g,' ').split(' ').map(w=>/^[a-z]/.test(w)&&w===w.toLowerCase()?w[0].toUpperCase()+w.slice(1):w).join(' ');
export const normalName=s=>String(s??'').trim().replace(/\s+/g,' ').toLowerCase();

// ---------------------------------------------------------------- parse + clean (pure)
export async function parseDailyWorkbook(buffer){
 let wb;try{wb=await readWorkbook(buffer);}catch{fail('The file could not be read as an Excel workbook.');}
 const rows=sheetRows(wb,DATA_SHEET);
 if(!rows)fail(`Sheet "${DATA_SHEET}" is missing.`);
 const header=Object.keys(rows[0]||{}).filter(k=>k!=='_row');
 const missing=COLUMNS.filter(c=>!header.includes(c));if(missing.length)fail(`Sheet "${DATA_SHEET}" lacks the column(s) ${missing.join(', ')}.`);
 const summary=(sheetRows(wb,SUMMARY_SHEET)||[]).filter(r=>r.SalespersonKey!==null&&r.SalespersonKey!==undefined).map(r=>{
  const pick=re=>{const k=Object.keys(r).find(x=>re.test(x));return k?cellValue(r[k]):null;};
  return {key:Number(r.SalespersonKey),name:String(r.Salesperson).trim(),firstSale:isoDate(r['First Sale']),lastSale:isoDate(r['Last Sale']),
   value:{2024:pick(/^Value 2024/),2025:pick(/^Value 2025/),2026:pick(/^Value 2026/)},volume:{2024:pick(/^Volume 2024/),2025:pick(/^Volume 2025/),2026:pick(/^Volume 2026/)},
   totalValue:pick(/^Total Value/),totalVolume:pick(/^Total Volume/)};});
 return {rows:rows.map(r=>({row:r._row,date:isoDate(r.Date),name:r.Salesperson===null?null:String(r.Salesperson),key:r.SalespersonKey,value:r.Value,volume:r.Volume,orders:r.Orders})),summary};
}
// Validates and classifies every row. Returns kept rows (value, volume|null, flags) and the counts by type.
export function cleanDailyRows(rows){
 const errors=[],kept=[],dropped=[],seen=new Set();
 const counts={read:rows.length,dropped:{ZERO_VALUE_ZERO_VOLUME:0},flagged:{NEGATIVE_VOLUME_POSITIVE_VALUE:0,NEGATIVE_VALUE:0,VALUE_WITHOUT_VOLUME:0,VOLUME_WITHOUT_VALUE:0}};
 for(const r of rows){
  const err=m=>errors.push({row:r.row,message:m});
  if(!r.date){err('Date is missing or not a date.');continue;}
  const key=Number(r.key);if(!Number.isInteger(key)||key<=0){err('SalespersonKey must be a positive whole number.');continue;}
  if(!r.name||!String(r.name).trim()){err('Salesperson is empty.');continue;}
  const value=Number(r.value),volume=Number(r.volume),orders=r.orders===null||r.orders===undefined?null:Number(r.orders);
  if(!Number.isFinite(value)||!Number.isFinite(volume)){err('Value and Volume must be numbers.');continue;}
  if(orders!==null&&(!Number.isInteger(orders)||orders<0)){err('Orders must be a whole number ≥ 0.');continue;}
  const id=key+'|'+r.date;if(seen.has(id)){err(`Salesperson ${key} appears twice on ${r.date}.`);continue;}seen.add(id);
  if(value===0&&volume===0){counts.dropped.ZERO_VALUE_ZERO_VOLUME++;dropped.push({row:r.row,date:r.date,key,name:r.name,reason:'ZERO_VALUE_ZERO_VOLUME'});continue;}
  const flags=[];let vol=volume;
  if(value>0&&volume<0)flags.push('NEGATIVE_VOLUME_POSITIVE_VALUE');
  if(value<0)flags.push('NEGATIVE_VALUE');
  if(value!==0&&volume===0){flags.push('VALUE_WITHOUT_VOLUME');vol=null;}   // D-51: volume unknown, not zero
  if(value===0&&volume!==0)flags.push('VOLUME_WITHOUT_VALUE');
  for(const f of flags)counts.flagged[f]++;
  kept.push({row:r.row,date:r.date,key,name:String(r.name).trim(),value:dec(value),volume:dec(vol),orders,flags});
 }
 counts.imported=kept.length;counts.errors=errors.length;
 const dates=kept.map(r=>r.date).sort();
 return {kept,dropped,errors,counts,firstDate:dates[0]||null,lastDate:dates.at(-1)||null};
}

// ---------------------------------------------------------------- matching (D-50)
export async function matchPeople(db,kept){
 const emp=(await db.query('SELECT key,name FROM employee')).rows,aliases=(await db.query('SELECT employee_key,alias FROM employee_alias')).rows;
 const byKey=new Map(emp.map(e=>[e.key,e])),byName=new Map();
 for(const e of emp)byName.set(normalName(e.name),e.key);for(const a of aliases)byName.set(normalName(a.alias),a.employee_key);
 const people=new Map();
 for(const r of kept){if(!people.has(r.key))people.set(r.key,{fileKey:r.key,fileName:r.name,rows:0});people.get(r.key).rows++;}
 const matched=[],unmatched=[];
 for(const p of people.values()){
  let e=byKey.get(p.fileKey),how='KEY';
  if(e&&normalName(e.name)!==normalName(p.fileName)&&byName.get(normalName(p.fileName))!==e.key)how='KEY_NAME_DIFFERS';
  if(!e){const k=byName.get(normalName(p.fileName));if(k){e=byKey.get(k);how='NAME';}}
  if(!e){unmatched.push(p);continue;}
  const display=properCase(p.fileName);
  matched.push({...p,employeeKey:e.key,currentName:e.name,how,displayName:display,rename:display!==e.name&&normalName(display)===normalName(e.name)?display:null});
 }
 return {matched,unmatched};
}

// ---------------------------------------------------------------- team attribution (D-52)
// A day goes to the team the person's monthly history used that month (largest share), else the seat they held that
// month, else the nearest month with a known team.
async function teamPlan(db,keys,months){
 const hist=(await db.query("SELECT employee_key k,year,month,team_key t,revenue FROM actual_salesperson_month WHERE employee_key=ANY($1) AND source='MONTHLY' ORDER BY revenue DESC",[keys])).rows;
 const seats=(await db.query('SELECT l.employee_key k,l.year,l.month,s.team_key t,l.revenue FROM target_line l JOIN seat s ON s.key=l.seat_key WHERE l.employee_key=ANY($1) ORDER BY l.revenue DESC',[keys])).rows;
 const known=new Map(),multi=new Set();
 const put=(src,list)=>{const seen=new Map();for(const r of list){const id=`${r.k}|${r.year}-${String(r.month).padStart(2,'0')}`;if(!seen.has(id))seen.set(id,new Set());seen.get(id).add(r.t);if(!known.has(id))known.set(id,{team:r.t,source:src});}
  if(src==='HISTORY_MONTH')for(const [id,s] of seen)if(s.size>1)multi.add(id);};
 put('HISTORY_MONTH',hist);put('SEAT_MONTH',seats);
 const out=new Map();
 for(const k of keys){
  const mine=[...known.entries()].filter(([id])=>id.startsWith(k+'|')).map(([id,v])=>({m:id.split('|')[1],...v})).sort((a,b)=>a.m.localeCompare(b.m));
  for(const m of months){
   const id=k+'|'+m,x=known.get(id);
   if(x){out.set(id,{...x,multi:multi.has(id)});continue;}
   if(!mine.length){out.set(id,null);continue;}
   const near=mine.reduce((best,c)=>{const d=Math.abs(monthsBetween(c.m,m)),bd=Math.abs(monthsBetween(best.m,m));return d<bd||(d===bd&&c.m>best.m)?c:best;});
   out.set(id,{team:near.team,source:'NEAREST_HISTORY',multi:false});
  }
 }
 return out;
}
const monthsBetween=(a,b)=>{const [ay,am]=a.split('-').map(Number),[by,bm]=b.split('-').map(Number);return (by*12+bm)-(ay*12+am);};

// ---------------------------------------------------------------- preview (comparison) and commit
// options.archivePartialMonth: the file's last month is partial (e.g. 1 Nov only); archive every monthly row of that
// month (other people's too), so the history ends cleanly on the file's last date (D-53).
export async function previewDaily(db,parsed,{archivePartialMonth=true}={}){
 const clean=cleanDailyRows(parsed.rows);
 const match=await matchPeople(db,clean.kept);
 const keys=match.matched.map(m=>m.employeeKey),keyOf=new Map(match.matched.map(m=>[m.fileKey,m.employeeKey]));
 const first=ym(clean.firstDate),last=ym(clean.lastDate),partialLast=clean.lastDate!==monthEnd(last);
 const months=[];for(let m=first;m<=last;){months.push(m);const [y,mo]=m.split('-').map(Number);m=mo===12?`${y+1}-01`:`${y}-${String(mo+1).padStart(2,'0')}`;}
 const teams=await teamPlan(db,keys,months);
 // file months per person
 const fileMonth=new Map();
 for(const r of clean.kept){const k=keyOf.get(r.key);if(!k)continue;const id=k+'|'+ym(r.date);const x=fileMonth.get(id)||{value:0,volume:0,unknown:0,rows:0};x.value+=Number(r.value);if(r.volume===null)x.unknown+=Number(r.value);else x.volume+=Number(r.volume);x.rows++;fileMonth.set(id,x);}
 const existing=(await db.query(`SELECT a.employee_key k,a.year,a.month,a.team_key,a.revenue::text v,a.volume::text q,e.name FROM actual_salesperson_month a JOIN employee e ON e.key=a.employee_key WHERE make_date(a.year,a.month,1) BETWEEN $1::date AND $2::date AND a.source='MONTHLY'`,[first+'-01',last+'-01'])).rows;
 const exMonth=new Map();for(const r of existing){const id=r.k+'|'+r.year+'-'+String(r.month).padStart(2,'0');const x=exMonth.get(id)||{value:0,rows:0,name:r.name,teams:[]};x.value+=Number(r.v);x.rows++;x.teams.push(r.team_key);exMonth.set(id,x);}
 const names=new Map((await db.query('SELECT key,name FROM employee')).rows.map(r=>[r.key,r.name]));
 const comparison=[];
 for(const id of new Set([...fileMonth.keys(),...exMonth.keys()])){
  const [k,m]=id.split('|'),inFile=keys.includes(Number(k)),f=fileMonth.get(id),e=exMonth.get(id);
  if(!inFile&&!(archivePartialMonth&&partialLast&&m===last))continue;   // other people's rows are kept
  const d=(f?.value||0)-(e?.value||0);
  comparison.push({employeeKey:Number(k),name:names.get(Number(k)),month:m,file:f?f.value.toFixed(2):null,existing:e?e.value.toFixed(2):null,diff:d.toFixed(2),
   status:!e?'NEW':!f?(inFile?'NOT_IN_FILE_ARCHIVED':'OTHER_PERSON_PARTIAL_MONTH_ARCHIVED'):Math.abs(d)<0.005?'SAME':'DIFFERENT'});
 }
 comparison.sort((a,b)=>a.month.localeCompare(b.month)||a.name.localeCompare(b.name));
 const unassigned=archivePartialMonth&&partialLast?(await db.query('SELECT count(*)::int n,coalesce(sum(revenue),0)::text v FROM actual_team_unassigned_month WHERE make_date(year,month,1)=$1::date',[last+'-01'])).rows[0]:{n:0,v:'0'};
 const noTeam=[...teams].filter(([,v])=>v===null).map(([id])=>id);
 const multiTeam=[...teams].filter(([,v])=>v?.multi).map(([id])=>id);
 const hash=crypto.createHash('sha256').update(JSON.stringify(clean.kept)).digest('hex');
 return {clean,match,months,first,last,firstDate:clean.firstDate,lastDate:clean.lastDate,partialLast,teams,comparison,noTeam,multiTeam,unassignedArchived:unassigned,hash,archivePartialMonth,
  canCommit:!clean.errors.length&&!match.unmatched.length&&!noTeam.length};
}
const SAME=new Set(['SAME']);
export function comparisonSummary(p){
 const by={};for(const c of p.comparison){by[c.status]=(by[c.status]||0)+1;}
 const sum=f=>p.comparison.reduce((a,c)=>a+Number(c[f]||0),0);
 return {byStatus:by,fileTotal:sum('file').toFixed(2),existingTotal:sum('existing').toFixed(2),differences:p.comparison.filter(c=>!SAME.has(c.status))};
}

export async function commitDaily(db,actor,parsed,{fileName,fileSha256,archivePartialMonth=true}={}){
 const p=await previewDaily(db,parsed,{archivePartialMonth});
 if(!p.canCommit)fail('The daily history cannot be imported: '+[p.clean.errors.length&&`${p.clean.errors.length} invalid row(s)`,p.match.unmatched.length&&`unmatched salespeople: ${p.match.unmatched.map(u=>`${u.fileName} (${u.fileKey})`).join(', ')}`,p.noTeam.length&&`no team for ${p.noTeam.length} person-month(s)`].filter(Boolean).join('; ')+'.',422);
 if((await db.query("SELECT 1 FROM import_batch WHERE kind='sales_daily' AND state='committed'")).rowCount)fail('A daily history import is already committed. Roll it back before importing again.',409);
 const keyOf=new Map(p.match.matched.map(m=>[m.fileKey,m.employeeKey])),keys=[...keyOf.values()];
 const summary={file:fileName,firstDate:p.firstDate,lastDate:p.lastDate,partialLastMonth:p.partialLast,coveredThrough:p.lastDate,counts:p.clean.counts,
  people:p.match.matched.map(({rows,...m})=>({...m,rows})),comparison:comparisonSummary(p),multiTeamMonths:p.multiTeam,archivePartialMonth,hash:p.hash};
 const batch=(await db.query("INSERT INTO import_batch(kind,file_name,file_sha256,state,summary,created_by,committed_at) VALUES('sales_daily',$1,$2,'committed',$3,$4,now()) RETURNING id",[fileName,fileSha256,JSON.stringify(summary),actor?.id||null])).rows[0].id;
 // archive the monthly rows the daily data replaces
 const range=[p.first+'-01',p.last+'-01'];
 const archived=(await db.query(`WITH gone AS (DELETE FROM actual_salesperson_month WHERE source='MONTHLY' AND make_date(year,month,1) BETWEEN $1::date AND $2::date
   AND (employee_key=ANY($3) OR ($4 AND make_date(year,month,1)=$2::date)) RETURNING *)
  INSERT INTO actual_month_archive(import_batch_id,table_name,row) SELECT $5,'actual_salesperson_month',to_jsonb(gone) FROM gone RETURNING id`,[...range,keys,p.archivePartialMonth&&p.partialLast,batch])).rowCount;
 const archivedTeam=p.archivePartialMonth&&p.partialLast?(await db.query(`WITH gone AS (DELETE FROM actual_team_unassigned_month WHERE make_date(year,month,1)=$1::date RETURNING *)
  INSERT INTO actual_month_archive(import_batch_id,table_name,row) SELECT $2,'actual_team_unassigned_month',to_jsonb(gone) FROM gone RETURNING id`,[range[1],batch])).rowCount:0;
 // daily rows
 const days=p.clean.kept.map(r=>{const k=keyOf.get(r.key),t=p.teams.get(k+'|'+ym(r.date));return {d:r.date,k,t:t.team,ts:t.source,v:r.value,q:r.volume,o:r.orders,f:r.flags,n:r.name};});
 for(let i=0;i<days.length;i+=4000)
  await db.query(`INSERT INTO actual_salesperson_day(sale_date,employee_key,team_key,team_source,value,volume,orders,flags,source_name,import_batch_id)
   SELECT d,k,t,ts,v,q,o,f,n,$2 FROM jsonb_to_recordset($1) AS x(d date,k int,t text,ts text,v numeric,q numeric,o int,f text[],n text)`,[JSON.stringify(days.slice(i,i+4000)),batch]);
 // derived monthly rows
 const bad=(await db.query(`SELECT employee_key,date_trunc('month',sale_date)::date m,sum(volume) q FROM actual_salesperson_day WHERE import_batch_id=$1 GROUP BY 1,2,team_key HAVING sum(volume)<0`,[batch])).rows;
 if(bad.length)fail(`Net volume is negative for ${bad.length} person-month(s), e.g. employee ${bad[0].employee_key} ${String(bad[0].m).slice(0,7)}.`,422);
 const derived=(await db.query(`INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume,invoices,volume_unknown_value,source,covered_through,import_batch_id,notes)
  SELECT extract(year FROM sale_date)::int,extract(month FROM sale_date)::int,employee_key,team_key,round(sum(value),3),sum(volume),sum(orders),
   CASE WHEN bool_or(volume IS NULL) THEN round(sum(value) FILTER (WHERE volume IS NULL),3) END,'DAILY',
   least((date_trunc('month',min(sale_date))+interval '1 month'-interval '1 day')::date,$2::date),$1,'Derived from daily history'
  FROM actual_salesperson_day WHERE import_batch_id=$1 GROUP BY 1,2,3,4`,[batch,p.lastDate])).rowCount;
 // display names in proper case, original spelling kept as an alias
 const renamed=[];
 for(const m of p.match.matched){
  for(const a of new Set([m.fileName,m.currentName]))await db.query("INSERT INTO employee_alias(employee_key,alias,source,import_batch_id) VALUES($1,$2,'sales_daily',$3) ON CONFLICT DO NOTHING",[m.employeeKey,a,batch]);
  if(m.rename){await db.query('UPDATE employee SET name=$2,row_version=row_version+1 WHERE key=$1',[m.employeeKey,m.rename]);renamed.push({key:m.employeeKey,from:m.currentName,to:m.rename});}
 }
 const result={batch,days:days.length,derivedMonths:derived,archivedMonthRows:archived,archivedTeamRows:archivedTeam,renamed};
 await db.query("UPDATE import_batch SET summary=summary||$2::jsonb WHERE id=$1",[batch,JSON.stringify({result})]);
 await cycleAudit(db,actor,{action:'SALES_HISTORY_DAILY_IMPORTED',entityType:'import_batch',entityId:batch,after:{...result,file:fileName,firstDate:p.firstDate,lastDate:p.lastDate,counts:p.clean.counts}});
 return {...result,preview:p};
}

export async function rollbackDaily(db,actor,batchId){
 const b=(await db.query("SELECT * FROM import_batch WHERE id=$1 AND kind='sales_daily' FOR UPDATE",[batchId])).rows[0];
 if(!b)fail('Daily import batch not found.',404);if(b.state!=='committed')fail(`Batch is ${b.state}; only a committed batch can be rolled back.`,409);
 const removedMonths=(await db.query("DELETE FROM actual_salesperson_month WHERE import_batch_id=$1 AND source='DAILY'",[b.id])).rowCount;
 const removedDays=(await db.query('DELETE FROM actual_salesperson_day WHERE import_batch_id=$1',[b.id])).rowCount;
 const restored=(await db.query(`WITH r AS (UPDATE actual_month_archive SET restored_at=now() WHERE import_batch_id=$1 AND table_name='actual_salesperson_month' AND restored_at IS NULL RETURNING row)
  INSERT INTO actual_salesperson_month SELECT (jsonb_populate_record(NULL::actual_salesperson_month,row)).* FROM r`,[b.id])).rowCount;
 const restoredTeam=(await db.query(`WITH r AS (UPDATE actual_month_archive SET restored_at=now() WHERE import_batch_id=$1 AND table_name='actual_team_unassigned_month' AND restored_at IS NULL RETURNING row)
  INSERT INTO actual_team_unassigned_month SELECT (jsonb_populate_record(NULL::actual_team_unassigned_month,row)).* FROM r`,[b.id])).rowCount;
 for(const r of b.summary?.result?.renamed||[])await db.query('UPDATE employee SET name=$2,row_version=row_version+1 WHERE key=$1 AND name=$3',[r.key,r.from,r.to]);
 await db.query('DELETE FROM employee_alias WHERE import_batch_id=$1',[b.id]);
 await db.query("UPDATE import_batch SET state='rolled_back',rolled_back_at=now(),rolled_back_by=$2 WHERE id=$1",[b.id,actor?.id||null]);
 const out={batch:b.id,removedDays,removedMonths,restoredMonthRows:restored,restoredTeamRows:restoredTeam};
 await cycleAudit(db,actor,{action:'SALES_HISTORY_DAILY_ROLLED_BACK',entityType:'import_batch',entityId:b.id,before:{state:'committed'},after:out});
 return out;
}
