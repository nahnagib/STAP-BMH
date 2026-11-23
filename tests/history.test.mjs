// Sales history: the template, the importer (errors per row, preview → commit), actual vs target with YTD
// variance by level, the rank prognosis (assumed ranks flagged) and the explained forecast.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {query,pool} from '../lib/db.mjs';
import {previewV4,commitV4} from '../lib/import-v4.mjs';
import {buildTemplate,SHEETS} from '../lib/history-template.mjs';
import {previewHistory,commitHistory} from '../lib/history.mjs';
import {actualVsTarget,prognosis,runForecast,latestForecast} from '../lib/analytics.mjs';
import {resetTestDb,makeAdmin} from './helpers.mjs';
import {buildWorkbook,SEATS} from './fixture-v4.mjs';

let admin;
const as=(role,employee_key)=>({id:admin.id,display_name:role,role,assignments:[{role,employee_key}]});
// Fill the real template from row 2 (where people type; its validation runs to row 2000), in its column order.
async function historyFile({salesperson=[],team=[],segment=[]},{aspColumn=false}={}){
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await buildTemplate());
 const put=(kind,rows)=>{const ws=wb.getWorksheet(SHEETS[kind].name);if(aspColumn&&kind==='salesperson')ws.getCell(1,SHEETS[kind].cols.length+1).value='ASP';rows.forEach((r,i)=>{ws.getRow(i+2).values=r;});};
 put('salesperson',salesperson);put('team',team);put('segment',segment);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
const ym=m=>`2026-${String(m).padStart(2,'0')}`;
// 90% of every seat's target for January–October 2026 (Samar's team also gets 5,000 a month of walk-in sales).
const people=SEATS.map(([team,key,rev])=>({team,key,rev}));
const company=t=>t.startsWith('MJ')?'Majaal':'Tika',seg=t=>/-BB/.test(t)?'B2B':'B2C';
const region=t=>({'MJ-EST-BB':'East','MJ-WST-BB':'West','TK-EST-BB':'East','TK-WST-BB':'West','TK-CNT-BB':'Central','TK-TRI-BC-01':'West'}[t]||'East');
function goodRows(){
 const salesperson=[];for(let m=1;m<=10;m++)for(const p of people)salesperson.push([ym(m),p.key,null,p.team,company(p.team),seg(p.team),region(p.team),null,p.rev*0.9,p.rev*0.009,10,8,null,22,null]);
 const team=[];for(let m=1;m<=10;m++)team.push([ym(m),'MJ-BEN-BC-01',null,'Majaal','B2C','East',5000,25,'walk-in']);
 const segment=[];for(let m=1;m<=12;m++)segment.push([`2025-${String(m).padStart(2,'0')}`,'Tika','B2B',100000+m*1000,null,'finance report']);
 segment.push(['2026-01','Tika','B2B',999,null,'should be ignored: 2026-01 has salesperson rows']);
 return {salesperson,team,segment};
}

test.before(async()=>{
 await resetTestDb();admin=await makeAdmin();
 const p=await previewV4(admin,await buildWorkbook({months:[1,2,3,4,5,6,7,8,9,10,11,12]}),'fixture.xlsx');await commitV4(admin,p.id);
});

test('template: the three sheets, Lists and README; the repository copy has no people or teams',async()=>{
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await buildTemplate());
 assert.deepEqual(wb.worksheets.map(w=>w.name),['Sales_History_Salesperson','Sales_History_Team','Sales_History_Segment','Lists','README']);
 assert.deepEqual(wb.getWorksheet('Sales_History_Salesperson').getRow(1).values.slice(1),SHEETS.salesperson.cols);
 assert.equal(wb.getWorksheet('Lists').getCell(2,1).value,null,'no keys in the blank template');
 assert.ok(!SHEETS.salesperson.cols.some(c=>/asp/i.test(c)),'ASP is never typed');
});

test('importer: errors per row block the commit; an ASP column is ignored',async()=>{
 const bad=await historyFile({salesperson:[
  ['2026-01',47,null,'MJ-BEN-BC-01','Majaal','B2C','East',null,1000,null,null,null,null,20,null],
  ['2026-13',47,null,'MJ-BEN-BC-01','Majaal','B2C','East',null,1000,null,null,null,null,20,null],
  ['2026-02',999,null,'MJ-BEN-BC-01','Majaal','B2C','East',null,1000,null,null,null,null,20,null],
  ['2026-02',47,null,'MJ-BEN-BC-01','Majaal','B2B','East',null,1000,null,null,null,null,20,null],
  ['2026-03',47,null,'MJ-BEN-BC-01','Majaal','B2C','East',null,1000,null,null,null,null,40,null],
  ['2026-01',47,null,'MJ-BEN-BC-01','Majaal','B2C','East',null,1000,null,null,null,null,20,null],
  ['2026-04',47,null,'NOPE-01','Majaal','B2C','East',null,1000,null,null,null,null,20,null],
 ]},{aspColumn:true});
 const p=await previewHistory(admin,bad,'bad.xlsx');
 assert.equal(p.canCommit,false);
 const at=(row,field)=>p.issues.find(i=>i.severity==='error'&&i.row===row&&i.field===field);
 assert.ok(at(3,'YearMonth'));assert.ok(at(4,'SalespersonKey'));assert.ok(at(5,'Segment'));assert.ok(at(6,'Working_Days'));assert.ok(at(7,'SalespersonKey'),'duplicate row');assert.ok(at(8,'SalesTeamKey'));
 assert.ok(p.issues.some(i=>i.severity==='warning'&&i.field==='ASP'));
 await assert.rejects(()=>commitHistory(admin,p.id),/errors/);
});

test('commit: team = salespeople + unassigned; segment history only where there is no team detail',async()=>{
 const p=await previewHistory(admin,await historyFile(goodRows()),'history.xlsx');
 assert.equal(p.canCommit,true,JSON.stringify(p.issues.filter(i=>i.severity==='error')));
 assert.ok(p.issues.some(i=>i.severity==='warning'&&/also has salesperson or team rows/.test(i.message)));
 const c=await commitHistory(admin,p.id);assert.equal(c.counts.salesperson,90);assert.equal(c.counts.segment,12);
 const t=(await query("SELECT revenue::text r FROM actual_team_month WHERE year=2026 AND month=1 AND team_key='MJ-BEN-BC-01'")).rows[0].r;
 assert.equal(t,'50000.000','27,000 + 18,000 + 5,000 unassigned');
 assert.equal((await query("SELECT count(*)::int n FROM actual_segment_month WHERE year=2026")).rows[0].n,0);
 // re-import replaces, it does not add
 const p2=await previewHistory(admin,await historyFile(goodRows()),'history.xlsx');await commitHistory(admin,p2.id);
 assert.equal((await query("SELECT count(*)::int n FROM actual_salesperson_month")).rows[0].n,90);
});

test('actual vs target: YTD variance by level; the shortfall sits at every level above',async()=>{
 const r=await actualVsTarget(as('Admin'),2026);
 assert.equal(r.through,10);
 const row=(level,name)=>r.rows.find(x=>x.level===level&&(x.name===name||x.key===name));
 // group: target 415,000 × 10 = 4,150,000; actual 90% + 50,000 walk-in = 3,785,000
 assert.equal(row('group','Group').targetYtd,'4150000.000');assert.equal(row('group','Group').actualYtd,'3785000.000');assert.equal(row('group','Group').varianceYtd,'-365000.000');
 assert.equal(row('team','MJ-BEN-BC-01').actualYtd,'500000.000');assert.equal(row('team','MJ-BEN-BC-01').achievement,100);
 assert.equal(row('manager','Muhaned Eljahawi').varianceYtd,'-150000.000');
 // Samar sees only her team; the Tika B2B 2025 segment history is for the whole segment
 const sam=await actualVsTarget(as('Team Leader',63),2026);assert.deepEqual(sam.rows.map(x=>x.key||x.name),['B2C','MJ-BEN-BC-01']);
 const b2b25=await actualVsTarget(as('Director',54),2025);assert.ok(b2b25.rows.some(x=>/segment history/.test(x.name)&&x.actualYtd==='1278000.000'));
 const mgr25=await actualVsTarget(as('Sales Manager',37),2025);assert.ok(!mgr25.rows.some(x=>/segment history/.test(x.name)));
});

test('rank prognosis: achievement by rank and months in seat, assumed ranks flagged',async()=>{
 await query("UPDATE employee_rank SET assumed=true WHERE employee_key=47");
 const p=await prognosis(as('Admin'));
 const junior=p.byRank.find(r=>r.rank==='Junior');assert.equal(junior.personMonths,90);assert.equal(junior.achievement,90);
 assert.equal(junior.assumedMonths,10);assert.deepEqual(p.assumed.map(a=>[a.name,a.months]),[['Mohammad Al-Araibi',10]]);
 assert.deepEqual([...new Set(p.rows.map(r=>r.bucket))],['1–3','4–6','7–12']);
});

test('forecast: every number = base × seasonality × trend × rank mix, shown per team; scoped',async()=>{
 const run=await runForecast(as('Admin'));assert.equal(run.asOf,'2026-10');
 const f=await latestForecast(as('Admin'));
 assert.deepEqual(f.years.map(y=>y.year),[2026,2027]);
 for(const l of f.detail){const e=l.explanation;const product=Number(e.base.value)*e.seasonality.index*e.trend.factor*e.rankMix.factor;
  assert.ok(Math.abs(product-Number(l.value))<=Math.max(1,Number(l.value)*0.002),`${l.team} ${l.year}-${l.month}: ${product} vs ${l.value}`);}
 assert.ok(f.detail.every(l=>l.year>2026||l.month>=11),'the rest of 2026 and all of 2027');
 const groupRow=f.years[1].rows.find(r=>r.level==='group'),teams=f.years[1].rows.filter(r=>r.level==='team');
 assert.equal(Number(groupRow.annual).toFixed(0),teams.reduce((a,r)=>a+Number(r.annual),0).toFixed(0),'group = sum of the teams');
 const sam=await latestForecast(as('Team Leader',63));assert.deepEqual([...new Set(sam.detail.map(l=>l.team))],['MJ-BEN-BC-01']);
 await assert.rejects(()=>runForecast(as('Director',54)),/Admin/);
});

test.after(()=>pool.end());
