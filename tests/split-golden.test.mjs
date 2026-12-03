// VOLUME_PLAN Part 6a (D-126): the Split table reads the same engine as the golden test. On the golden workbook
// (Sales_Monthly + People, Expected_Results) with every golden person placed in a team of their segment, Shaddad's
// (the B2B director's) rows are his three Senior Managers and each row = Σ of the golden person results of the people
// under it (Closed 2026, Prognosis 2027 value and volume, ASP 2027 = Σ value ÷ Σ volume); Majaal B2B = 49,784,765.5,
// Tika B2B = 92,972,312.5, Closed 2026 Majaal B2B = 35,898,220.5. A run made before the source was imported is
// flagged stale and the Admin's refresh fixes the new run on the plan version (plans untouched).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {query,transaction} from '../lib/db.mjs';
import {D,sub,absD,cmp,fixed,sum,div} from '../lib/engine/decimal.mjs';
import {parseSourceWorkbook,commitSource} from '../lib/prognosis-source.mjs';
import {readWorkbook,cellValue} from '../lib/xlsx-read.mjs';
import {call,ok,planWorld} from './plan-world.mjs';
const FIXTURE=path.resolve(import.meta.dirname,'..','docs','specs','fixtures','STAP_Sales_Data_and_2027_Prognosis.xlsx');

const near=(a,e,what,tol='0.05')=>{const x=D(String(a)),y=D(String(e));assert.ok(x!==null&&cmp(absD(sub(x,y)),D(tol))<=0,`${what}: got ${a}, expected ${e}`);};
let S,id,parsed,golden,admin;
const C=p=>call(`cycles/${id}/${p.path}`,{method:p.data?'POST':'GET',data:p.data,s:p.s||S.Admin});
const version=async()=>(await ok(call('cycles/'+id,{s:S.Admin}),'read')).cycle.version;
test.before(async()=>{
 S=await planWorld();
 const buf=fs.readFileSync(FIXTURE);parsed=await parseSourceWorkbook(buf);
 const wb=await readWorkbook(buf),er=wb.getWorksheet('Expected_Results'),v=(r,c)=>cellValue(er.getRow(r).getCell(c).value);
 golden=new Map(Array.from({length:31},(_,i)=>i+12).map(r=>({name:v(r,1),closed:v(r,4),prognosis:v(r,5),asp27:v(r,7),volume27:v(r,8)})).map(g=>[parsed.people.find(p=>p.name===g.name).key,g]));
 id=(await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-11-30'},s:S.Admin}),'create')).id;
 await ok(C({path:'begin-setup',data:{version:await version()}}),'seed');
 admin={id:(await query("SELECT id FROM app_user WHERE display_name='Test Admin'")).rows[0].id,display_name:'Test Admin',role:'Admin'};
 // the workforce = the People sheet (as the golden DB test), each golden person placed in a team of their segment
 const ids=Object.fromEntries((await query('SELECT code,id FROM company UNION ALL SELECT code,id FROM segment')).rows.map(r=>[r.code,r.id]));
 await query("UPDATE workforce_member SET status='EXCLUDED' WHERE cycle_id=$1 AND kind='EXISTING' AND NOT (employee_key=ANY($2))",[id,parsed.people.map(p=>p.key)]);
 for(const p of parsed.people){
  const co=ids[{Majaal:'MAJAAL',Tika:'TIKA'}[p.company]],sg=ids[p.segment];
  await query("INSERT INTO employee(key,name,primary_role,status) VALUES($1,$2,'Salesperson','Active') ON CONFLICT (key) DO NOTHING",[p.key,p.name]);
  const u=await query("UPDATE workforce_member SET company_id=$3,segment_id=$4,status='ACTIVE',employment_start_inferred=true WHERE cycle_id=$1 AND employee_key=$2",[id,p.key,co,sg]);
  if(!u.rowCount)await query("INSERT INTO workforce_member(cycle_id,kind,employee_key,title,company_id,segment_id,employment_start_inferred,status) VALUES($1,'EXISTING',$2,$3,$4,$5,true,'ACTIVE')",[id,p.key,p.name,co,sg]);
 }
 // the monthly actuals of the same sales (as the daily import loads them), so the history check of the launch passes
 const team='MJ-EST-BB',by=new Map();
 const known=new Set(parsed.people.map(p=>p.key));
 for(const r of parsed.sales.filter(x=>known.has(x.key))){const k=`${r.year}|${r.month}|${r.key}`;const a=by.get(k)||{y:r.year,m:r.month,e:r.key,v:0,q:0};a.v+=Number(r.value);a.q+=Number(r.volume||0);by.set(k,a);}
 await query("DELETE FROM actual_salesperson_month");
 for(const a of by.values())await query("INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES($1,$2,$3,$4,$5,$6)",[a.y,a.m,a.e,team,a.v.toFixed(2),a.q>=0?a.q.toFixed(4):null]);
 // the first (stale) run: made before the Odoo source is imported — from the monthly actuals
 await ok(C({path:'forecasts/run',data:{reason:'before the import'}}),'actuals run');
 await transaction(db=>commitSource(db,admin,parsed,{fileName:'golden.xlsx',fileSha256:'x'}));
});

test('a run made before the source was imported is stale; the Admin refreshes the plan\'s prognosis (plans untouched)', async()=>{
 const s=await ok(C({path:'suggestions'}),'suggestions');
 await ok(C({path:'references',data:{version:await version(),cells:s.cells.map(x=>({cell:x.cell,value:x.value??'1000',asp:x.asp??'10'}))}}),'Use prognosis');
 {const r=await C({path:'accept-provisional',data:{version:await version(),comment:'December projected'}});assert.ok([200,409].includes(r.status),JSON.stringify(r.body));}   // 409 = history complete
 await ok(C({path:'launch',data:{version:await version()}}),'launch');
 const f0=await ok(C({path:'forecasts'}),'forecasts');assert.equal(f0.freshness.stale,true,'the run in force was made from the monthly actuals');assert.equal(f0.freshness.usedActuals,true);
 // place every golden person who has no reporting line yet in a team of their segment
 const tree=(await query("SELECT id,parent_id,node_type,company_id,segment_id,workforce_member_id FROM org_node WHERE cycle_id=$1 AND is_active",[id])).rows;
 const teams=tree.filter(n=>n.node_type==='TEAM');
 for(const m of (await query("SELECT id,company_id,segment_id,employee_key FROM workforce_member WHERE cycle_id=$1 AND status='ACTIVE'",[id])).rows){
  if(tree.some(n=>n.workforce_member_id===m.id))continue;
  const t=teams.find(x=>x.company_id===m.company_id&&x.segment_id===m.segment_id);assert.ok(t,'a team for '+m.employee_key);
  await ok(C({path:`workforce/move/${m.id}`,data:{parent:t.id}}),'place '+m.employee_key);
 }
 // members left in a cell with no team of their own company: none expected in this fixture
 await ok(call(`cycles/${id}/workforce/complete`,{method:'POST',data:{},s:S.Mohamed}),'B2C ready');
 await ok(call(`cycles/${id}/workforce/complete`,{method:'POST',data:{},s:S.Mustapha}),'B2B ready');
 const f=await ok(C({path:'forecasts'}),'forecasts');assert.equal(f.freshness?.stale??false,false,'completing the workforce ran on the imported source');
});
test('Shaddad\'s Split: one row per Senior Manager; each row = Σ golden results of the people under it; cell totals golden', async()=>{
 const v=await ok(call(`cycles/${id}/split`,{s:S.Mustapha}),'split');
 assert.deepEqual(v.rows.map(r=>r.name).sort(),['Ibrahim Garguom','Marwan Alabbar','Muhaned Eljahawi']);
 const under=async node=>(await query(`WITH RECURSIVE t AS (SELECT id FROM org_node WHERE id=$1 UNION ALL SELECT n.id FROM org_node n JOIN t ON n.parent_id=t.id WHERE n.is_active)
  SELECT m.employee_key k FROM org_node n JOIN t ON t.id=n.id JOIN workforce_member m ON m.id=n.workforce_member_id WHERE m.status='ACTIVE'`,[node])).rows.map(r=>r.k);
 const cellTotals={};
 for(const r of v.rows){
  const [cid,x]=Object.entries(r.cells)[0],keys=await under(x.node),g=keys.map(k=>golden.get(k)).filter(Boolean);
  assert.equal(g.length,keys.length,r.name+': every person under the row is a golden person');
  const P=sum(g.map(y=>D(String(y.prognosis)))),Q=sum(g.map(y=>D(String(y.volume27)))),CL=sum(g.map(y=>D(String(y.closed))));
  near(x.columns.forecast.value,fixed(P,6),r.name+' Prognosis 2027');near(x.columns.forecast.volume,fixed(Q,6),r.name+' Volume 2027');
  near(x.columns.closed.value,fixed(CL,6),r.name+' Closed 2026');near(x.columns.forecast.asp,fixed(div(P,Q),6),r.name+' ASP 2027 = Σ value ÷ Σ volume','0.01');
  near(x.asp,fixed(div(P,Q),6),r.name+' the plan is priced at that ASP','0.01');
  cellTotals[cid]=[...(cellTotals[cid]||[]),{P,CL}];
 }
 const cell=co=>v.cells.find(c=>c.company===co).id,tot=co=>({P:sum(cellTotals[cell(co)].map(x=>x.P)),CL:sum(cellTotals[cell(co)].map(x=>x.CL))});
 near(fixed(tot('MAJAAL').P,6),'49784765.5','Majaal B2B prognosis');near(fixed(tot('TIKA').P,6),'92972312.5','Tika B2B = Ibrahim + Marwan');
 near(fixed(tot('MAJAAL').CL,6),'35898220.5','Closed 2026 Majaal B2B');
 const bar=v.bars.find(b=>b.company==='MAJAAL');assert.equal(bar.assigned,'254380.440000','Admin "Use prognosis": 254,380.44 UNIT to split');
 near(bar.assignedValue,'49784765.5','worth 49,784,765.5');
});
test('Fill for me "Accept prognosis" with the Admin\'s target = the prognosis: each row gets its prognosis volume (D-128)', async()=>{
 const v=await ok(call(`cycles/${id}/split`,{s:S.Mustapha}),'split');
 for(const b of v.bars){
  const p=await ok(call(`cycles/${id}/scopes/${b.node}/assist`,{method:'POST',data:{cell:b.cell,method:'ACCEPT_PROGNOSIS'},s:S.Mustapha}),'accept');
  assert.equal(fixed(sum(p.rows.map(r=>D(r.volume))),2),fixed(D(b.assigned),2),b.company+': the rows add up to the assigned volume');
  for(const r of p.rows){const row=v.rows.find(x=>x.cells[b.cell]?.node===r.child);near(r.volume,row.cells[b.cell].columns.forecast.volume,row.name+' gets its prognosis volume','0.01');}
 }
});
test('chart data (D-129): actual 2026 by month with December projected; annual 2024–2026 = the table; Consolidated = value only', async()=>{
 const v=await ok(call(`cycles/${id}/split`,{s:S.Mustapha}),'split');
 for(const c of v.cells){const h=v.history[c.id],rows=v.rows.filter(r=>r.cells[c.id]),tot=k=>sum(rows.map(r=>D(r.cells[c.id].columns[k].value)));
  assert.equal(h.year,2026);assert.equal(h.months.length,12);
  assert.ok(h.months.slice(0,11).every(m=>m.value!==null&&!m.projected),c.company+': Jan–Nov actual');
  assert.equal(h.months[11].projected,true,'December is the projection');
  near(h.years[0].value,fixed(tot('actual2024'),6),c.company+' 2024');near(h.years[1].value,fixed(tot('actual2025'),6),c.company+' 2025');
  near(h.years[2].value,fixed(tot('closed'),6),c.company+' 2026 closed');
  near(h.months[11].value,h.years[2].december.value,c.company+': the December bar = the projected December of the run');
  near(fixed(D(h.years[2].ytd.value)+D(h.years[2].december.value),6),h.years[2].value,c.company+': Jan–Nov + December projected = Closed 2026 (annual bar)');
  near(h.prognosis.value,fixed(tot('forecast'),6),c.company+' prognosis');
  assert.ok(h.months[0].volume!==null,'a single segment has volumes');}
 assert.ok(v.history.ALL,'Consolidated');assert.ok(v.history.ALL.months.every(m=>m.volume===null),'Consolidated: value only');
 assert.equal(v.history.ALL.years[2].volume,null);
});
test('the Admin can refresh the prognosis while splitting; refused for others; audited; allocations untouched', async()=>{
 assert.equal((await call(`cycles/${id}/forecasts/refresh`,{method:'POST',data:{},s:S.Mustapha})).status,403);
 const before=(await query('SELECT count(*)::int n,coalesce(sum(value),0)::text v FROM allocation WHERE cycle_id=$1',[id])).rows[0];
 const r=await ok(C({path:'forecasts/refresh',data:{reason:'Odoo source re-imported'}}),'refresh');
 assert.ok(r.run);assert.equal((await query('SELECT forecast_run_id f FROM plan_version WHERE cycle_id=$1 AND version=1',[id])).rows[0].f,r.run,'fixed on the plan version');
 assert.deepEqual((await query('SELECT count(*)::int n,coalesce(sum(value),0)::text v FROM allocation WHERE cycle_id=$1',[id])).rows[0],before);
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action='PROGNOSIS_REFRESHED'",[id])).rows[0].n,1);
});
