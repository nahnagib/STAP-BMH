// Top-down Closed 2026 / Prognosis 2027 / ASP / Volume (D-105…D-111): the pure engine against the golden workbook
// docs/specs/fixtures/STAP_Sales_Data_and_2027_Prognosis.xlsx (Sales_Monthly + People in, Expected_Results and the
// Cells sheet's cached formula results out), plus the rule tests 2–9 of the prompt. No database.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {D,sub,add,sum,mul,div,fixed,absD,cmp} from '../lib/engine/decimal.mjs';
import {topDownPrognosis,trendPrognosis,joiningGroup,JOIN} from '../lib/engine/prognosis.mjs';
import {parseSourceWorkbook,cleanSource,engineRows} from '../lib/prognosis-source.mjs';
import {readWorkbook,cellValue} from '../lib/xlsx-read.mjs';

export const FIXTURE=path.resolve(import.meta.dirname,'..','docs','specs','fixtures','STAP_Sales_Data_and_2027_Prognosis.xlsx');
const TOL=D('0.01');
const near=(actual,expected,what)=>{
 const a=typeof actual==='bigint'?actual:D(actual),e=D(expected);
 assert.ok(a!==null&&cmp(absD(sub(a,e)),TOL)<=0,`${what}: got ${fixed(a,6)}, expected ${fixed(e,6)}`);
};
const CELLS=[['MAJAAL','B2B'],['MAJAAL','B2C'],['TIKA','B2B'],['TIKA','B2C']].map(([company,segment])=>({id:`${company}|${segment}`,company,segment,unit:company}));
const NAME={Majaal:'MAJAAL',Tika:'TIKA'};

let src,res,golden;
test.before(async()=>{
 const buf=fs.readFileSync(FIXTURE);
 src=cleanSource(await parseSourceWorkbook(buf));
 assert.deepEqual(src.errors,[]);
 res=topDownPrognosis({rows:engineRows(src.sales),cells:CELLS,people:src.people.map(p=>({id:p.key,employeeKey:p.key,cell:`${p.company}|${p.segment}`,joining:p.joining,planned:false})),year:2027,uplift:D('0.10')});
 // golden values: Expected_Results (hard-coded) and the Cells sheet (cached results of the workbook's formulas)
 const wb=await readWorkbook(buf),er=wb.getWorksheet('Expected_Results'),cs=wb.getWorksheet('Cells');
 const v=(ws,r,c)=>cellValue(ws.getRow(r).getCell(c).value);
 golden={cells:[4,5,6,7].map(r=>({company:NAME[v(er,r,1)],segment:v(er,r,2),closed:v(er,r,3),trend:v(er,r,4),prognosis:v(er,r,5),growth:v(er,r,6)})),
  group:{closed:v(er,8,3),prognosis:v(er,8,5)},
  cellsSheet:[2,3,4,5].map(r=>({company:NAME[v(cs,r,1)],segment:v(cs,r,2),s24:v(cs,r,3),s25:v(cs,r,4),ytd:v(cs,r,5),dec:v(cs,r,8),asp26:v(cs,r,16),asp27Uplift:v(cs,r,17),volume27:v(cs,r,18),asp27:v(cs,r,19)})),
  people:Array.from({length:31},(_,i)=>i+12).map(r=>({name:v(er,r,1),company:NAME[v(er,r,2)],segment:v(er,r,3),closed:v(er,r,4),prognosis:v(er,r,5),asp26:v(er,r,6),asp27:v(er,r,7),volume27:v(er,r,8)}))};
});

test('1 golden: every cell matches Expected_Results and the Cells sheet (Closed, trend, Prognosis, growth, ASP, Volume)', ()=>{
 assert.equal(res.missingMonths.length,0);
 for(const g of golden.cells){
  const c=res.cells.find(x=>x.company===g.company&&x.segment===g.segment),w=golden.cellsSheet.find(x=>x.company===g.company&&x.segment===g.segment),k=`${g.company} ${g.segment}`;
  near(c.closed,g.closed,k+' Closed 2026');near(c.prognosis,g.prognosis,k+' Prognosis 2027');near(c.growth,g.growth,k+' growth');
  assert.equal(c.healthy?'Healthy':'Not healthy',g.trend,k+' trend');
  near(c.actualY3,w.s24,k+' Actual 2024');near(c.actualY2,w.s25,k+' Actual 2025');near(c.ytd,w.ytd,k+' Jan–Nov 2026');near(c.dec,w.dec,k+' Dec 2026');
  near(c.asp26,w.asp26,k+' ASP 2026');near(c.asp27Uplift,w.asp27Uplift,k+' ASP 2026 × 1.10');near(c.volume27,w.volume27,k+' Volume 2027');near(c.asp27,w.asp27,k+' ASP 2027 (Σ)');
 }
});
test('1 golden: all 31 people match Expected_Results (Closed, Prognosis, ASP 2026, ASP 2027, Volume 2027)', ()=>{
 assert.equal(golden.people.length,31);assert.equal(res.people.length,31);
 for(const g of golden.people){
  const key=src.people.find(p=>p.name===g.name).key,p=res.people.find(x=>x.employeeKey===key);
  near(p.closed,g.closed,g.name+' Closed 2026');near(p.prognosis,g.prognosis,g.name+' Prognosis 2027');
  near(p.asp26,g.asp26,g.name+' ASP 2026');near(p.asp27,g.asp27,g.name+' ASP 2027');near(p.volume27,g.volume27,g.name+' Volume 2027');
 }
});
test('1 golden: totals — Closed 2026 156,892,959; Prognosis 2027 221,185,043; companies and segments', ()=>{
 const r=res.rollups;
 assert.equal(fixed(r.group.closed,2),'156892959.00');assert.equal(fixed(r.group.prognosis,2),'221185043.00');
 near(r.group.closed,golden.group.closed,'group Closed');near(r.group.prognosis,golden.group.prognosis,'group Prognosis');
 const co=k=>r.company.find(x=>x.key===k),sg=k=>r.segment.find(x=>x.key===k);
 near(co('MAJAAL').closed,'86535495.5','Majaal Closed');near(co('MAJAAL').prognosis,'114009201.5','Majaal Prognosis');
 assert.equal(fixed(co('MAJAAL').volume27,2),'622622.29');assert.equal(fixed(co('MAJAAL').asp27,2),'183.11');
 near(co('TIKA').closed,'70357463.5','Tika Closed');near(co('TIKA').prognosis,'107175841.5','Tika Prognosis');
 assert.equal(fixed(co('TIKA').volume27,2),'1926130.31');assert.equal(fixed(co('TIKA').asp27,2),'55.64');
 near(sg('B2B').closed,'96905124','B2B Closed');near(sg('B2B').prognosis,'142757078','B2B Prognosis');
 near(sg('B2C').closed,'59987835','B2C Closed');near(sg('B2C').prognosis,'78427965','B2C Prognosis');
 assert.equal(sg('B2B').volume27,null);assert.equal(r.group.volume27,null);assert.equal(r.group.asp27,null);   // units differ
});
test('2 healthy vs not healthy: Majaal B2C / Tika B2B healthy; Majaal B2B / Tika B2C not; worked example Majaal B2B', ()=>{
 const c=(co,sg)=>res.cells.find(x=>x.company===co&&x.segment===sg);
 assert.equal(c('MAJAAL','B2C').healthy,true);assert.equal(c('TIKA','B2B').healthy,true);
 assert.equal(c('MAJAAL','B2B').healthy,false);assert.equal(c('TIKA','B2C').healthy,false);
 const t=trendPrognosis({s24:D('34159574'),s25:D('23750322'),closed:D('35898220.5')});
 assert.equal(fixed(t.d25,1),'-10409252.0');assert.equal(fixed(t.d26,1),'12147898.5');assert.equal(fixed(t.prognosis,1),'49784765.5');assert.equal(fixed(t.growth,6),'0.386831');
 const h=trendPrognosis({s24:D('100'),s25:D('150'),closed:D('220')});   // Δ25 50, Δ26 70 → 220 + 70 + 20
 assert.equal(h.healthy,true);assert.equal(fixed(h.prognosis,0),'310');
 assert.equal(fixed(c('MAJAAL','B2C').dec,0),'4823413');assert.equal(fixed(c('MAJAAL','B2C').closed,0),'50637275');
});
test('3 sales of teams that are not B2B/B2C are excluded (an extra Inter Company row changes nothing)', ()=>{
 assert.ok(src.counts.excluded['Inter Company']>0&&src.counts.excluded.Backoffice>0);
 const people=src.people.map(p=>({id:p.key,employeeKey:p.key,cell:`${p.company}|${p.segment}`,joining:p.joining}));
 const extra=[...engineRows(src.sales),{year:2026,month:5,company:'TIKA',segment:'Inter Company',employeeKey:null,value:D('9999999'),volume:D('1')}];
 const r2=topDownPrognosis({rows:extra,cells:CELLS,people,year:2027});
 for(const c of res.cells){const d=r2.cells.find(x=>x.id===c.id);assert.equal(d.closed,c.closed);assert.equal(d.prognosis,c.prognosis);assert.equal(d.volume27,c.volume27);}
 assert.equal(r2.excluded.rows,res.excluded.rows+1);
});
// A small world for the rule tests: one cell, data for 2024–2026.
const tiny=({people,extra=[],uplift='0.10'})=>{
 const rows=[];
 for(const y of [2024,2025])for(let m=1;m<=12;m++)rows.push({year:y,month:m,company:'MAJAAL',segment:'B2C',employeeKey:null,value:D(y===2024?'1000':'1200'),volume:D('10')});
 for(let m=1;m<=11;m++)rows.push({year:2026,month:m,company:'MAJAAL',segment:'B2C',employeeKey:null,value:D('1500'),volume:D('10')});
 return topDownPrognosis({rows:[...rows,...extra],cells:[{id:'C',company:'MAJAAL',segment:'B2C',unit:'M2'}],people,year:2027,uplift:D(uplift)});
};
const own=(key,y,m,v,q='1')=>({year:y,month:m,company:'MAJAAL',segment:'B2C',employeeKey:key,value:D(v),volume:D(q)});
test('4 December rules: 2024-or-earlier, joined 2025, joined 2026 = average of the others (not other 2026 joiners); Dec 0 stays 0', ()=>{
 assert.equal(joiningGroup('2024-12-01',2027),JOIN.EARLY);assert.equal(joiningGroup('2024-12-02',2027),JOIN.PREVIOUS);
 assert.equal(joiningGroup('2025-12-01',2027),JOIN.PREVIOUS);assert.equal(joiningGroup('2025-12-02',2027),JOIN.NEW);
 const r=tiny({people:[{id:'a',employeeKey:1,cell:'C',joining:'2023-01-01'},{id:'b',employeeKey:2,cell:'C',joining:'2025-03-01'},
  {id:'c',employeeKey:3,cell:'C',joining:'2026-02-01'},{id:'d',employeeKey:4,cell:'C',joining:'2026-05-01'},{id:'z',employeeKey:5,cell:'C',joining:'2022-01-01'}],
  extra:[own(1,2024,12,'100'),own(1,2025,12,'300'),own(2,2025,12,'50'),own(3,2026,3,'10'),own(4,2026,6,'10'),own(5,2026,1,'5')]});
 const p=k=>r.people.find(x=>x.employeeKey===k);
 assert.equal(fixed(p(1).dec,0),'200');assert.equal(p(1).decRule,'AVG_TWO_DECEMBERS');
 assert.equal(fixed(p(2).dec,0),'50');assert.equal(p(2).decRule,'LAST_DECEMBER');
 assert.equal(fixed(p(5).dec,0),'0');   // employed both Decembers, no sales: 0 counts
 assert.equal(fixed(p(3).dec,6),fixed(div(D('250'),D('3')),6));assert.equal(p(3).peerCount,3);   // (200 + 50 + 0) / 3, not the other 2026 joiner
 assert.equal(p(4).dec,p(3).dec);
});
test('5 equal split of the cell gap — negative (Majaal B2B) and positive', ()=>{
 const mb=res.cells.find(x=>x.company==='MAJAAL'&&x.segment==='B2B');
 assert.equal(fixed(mb.unassigned,1),'-3159.0');assert.equal(fixed(mb.share,2),'-1579.50');
 const ab=res.people.find(x=>x.employeeKey===3);
 assert.equal(fixed(ab.ytd,0),'16167351');assert.equal(fixed(ab.dec,1),'603667.5');assert.equal(fixed(ab.ownClosed,1),'16771018.5');assert.equal(fixed(ab.closed,2),'16769439.00');
 const mc=res.cells.find(x=>x.company==='MAJAAL'&&x.segment==='B2C');
 assert.ok(mc.unassigned>0n);for(const p of res.people.filter(x=>x.cell===mc.id))assert.equal(fixed(sub(p.closed,p.ownClosed),4),fixed(mc.share,4));
});
test('6 Σ people = cell exactly; company / segment / group = Σ cells', ()=>{
 for(const c of res.cells){const ps=res.people.filter(p=>p.cell===c.id);
  assert.equal(fixed(sum(ps.map(p=>p.closed)),6),fixed(c.closed,6),c.id+' closed');assert.equal(fixed(sum(ps.map(p=>p.prognosis)),6),fixed(c.prognosis,6),c.id+' prognosis');
  assert.equal(c.volume27,sum(ps.map(p=>p.volume27)));}
 assert.equal(res.rollups.group.prognosis,sum(res.cells.map(c=>c.prognosis)));
 assert.equal(res.rollups.company.find(x=>x.key==='MAJAAL').closed,sum(res.cells.filter(c=>c.company==='MAJAAL').map(c=>c.closed)));
 assert.equal(fixed(sum(res.people.map(p=>p.prognosis)),2),'221185043.00');
});
test('7 ASP: person ASP27 = ASP26 × 1.10, Volume = P ÷ ASP27, cell Σ-weighted; uplift 15% moves only ASP and Volume', ()=>{
 for(const p of res.people){assert.equal(p.asp27,mul(p.asp26,D('1.10')));assert.equal(p.volume27,div(p.prognosis,p.asp27));}
 for(const c of res.cells)assert.equal(c.asp27,div(c.prognosis,c.volume27));
 const mb=res.cells.find(x=>x.company==='MAJAAL'&&x.segment==='B2B');assert.equal(fixed(mb.asp27,2),'195.71');assert.equal(fixed(mb.asp27Uplift,2),'196.36');
 const r15=topDownPrognosis({rows:engineRows(src.sales),cells:CELLS,people:src.people.map(p=>({id:p.key,employeeKey:p.key,cell:`${p.company}|${p.segment}`,joining:p.joining})),year:2027,uplift:D('0.15')});
 for(const p of r15.people){const b=res.people.find(x=>x.id===p.id);assert.equal(p.closed,b.closed);assert.equal(p.prognosis,b.prognosis);assert.equal(p.asp27,mul(p.asp26,D('1.15')));assert.ok(p.volume27<b.volume27);}
});
test('8 removing a person recalculates only their cell', ()=>{
 const without=src.people.filter(p=>p.key!==3).map(p=>({id:p.key,employeeKey:p.key,cell:`${p.company}|${p.segment}`,joining:p.joining}));
 const r=topDownPrognosis({rows:engineRows(src.sales),cells:CELLS,people:without,year:2027});
 for(const p of r.people){const b=res.people.find(x=>x.id===p.id);
  if(p.cell==='MAJAAL|B2B'){assert.notEqual(p.closed,b.closed);}else{assert.equal(p.closed,b.closed);assert.equal(p.prognosis,b.prognosis);}}
 const mb=r.people.find(x=>x.employeeKey===53),cell=r.cells.find(c=>c.id==='MAJAAL|B2B');
 assert.equal(fixed(mb.closed,1),fixed(cell.closed,1));   // the one remaining person carries the whole cell
});
test('9 Closed 2026 = 0 → growth N/A, zero prognosis, flagged', ()=>{
 const rows=[];for(const y of [2024,2025,2026])for(let m=1;m<=(y===2026?11:12);m++)rows.push({year:y,month:m,company:'TIKA',segment:'B2C',employeeKey:null,value:D('0'),volume:D('0')});
 const r=topDownPrognosis({rows,cells:[{id:'T',company:'TIKA',segment:'B2C'}],people:[{id:'x',employeeKey:9,cell:'T',joining:'2020-01-01'}],year:2027});
 assert.equal(r.cells[0].growth,null);assert.ok(r.cells[0].flags.includes('CLOSED_ZERO'));
 assert.equal(r.people[0].prognosis,0n);assert.ok(r.people[0].flags.includes('CLOSED_ZERO'));
 const neg=trendPrognosis({s24:D('100'),s25:D('10'),closed:D('1')});assert.equal(neg.prognosis,0n);assert.ok(neg.flags.includes('NEGATIVE_PROGNOSIS_ZEROED'));
});
test('missing history months make Closed N/A (never 0); planned hires get 0 with the cell ASP × 1.10', ()=>{
 const r=topDownPrognosis({rows:engineRows(src.sales).filter(x=>!(x.year===2025&&x.month===12)),cells:CELLS,people:[],year:2027});
 assert.ok(r.missingMonths.includes('2025-12'));assert.equal(r.cells[0].closed,null);assert.equal(r.cells[0].prognosis,null);
 const h=topDownPrognosis({rows:engineRows(src.sales),cells:CELLS,people:[{id:'h',cell:'TIKA|B2B',planned:true}],year:2027}).people[0];
 assert.equal(h.prognosis,0n);assert.ok(h.flags.includes('PLANNED_HIRE_NO_PROGNOSIS'));assert.equal(fixed(h.asp27,2),'53.38');
});
