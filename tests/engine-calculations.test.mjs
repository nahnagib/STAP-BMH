// Unit tests (no database): every worked example of the specification (§8–§12, §21) plus the edge cases of §29.
import test from 'node:test';
import assert from 'node:assert/strict';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {resolveTriple,aggregate,variance,CalcError} from '../lib/engine/calc.mjs';
import {decemberIndex,monthlyIndices,resolveProfile,normalizedWeights} from '../lib/engine/seasonality.mjs';
import {effectiveMonths,strengthScore,closedYear,classify,cagrForecast,cmgrForecast,forecastExisting,newHireForecasts,annualActual} from '../lib/engine/forecast.mjs';
import {distribute,eligibleDays,weightsFor} from '../lib/engine/monthly-distribution.mjs';
import {DEFAULT_CONFIG} from '../lib/cycle/config.mjs';

const f=(x,dp=2)=>fixed(x,dp);
const months=obj=>new Map(Object.entries(obj).map(([k,v])=>[k,typeof v==='object'?{value:D(v.value),volume:v.volume===null?null:D(v.volume)}:{value:D(v),volume:D(v/10)}]));
const flat=(y,from,to,v)=>Object.fromEntries(Array.from({length:to-from+1},(_,i)=>[`${y}-${String(from+i).padStart(2,'0')}`,v]));
const ones=Array(12).fill(D('1'));
const ctxFor=({config={},...o}={})=>({year:2027,effectiveCutoff:'2026-12-11',provisional:false,loaded:{2024:12,2025:12,2026:12},profile:{indices:ones,decIndex:D('1.2'),level:'COMPANY_CHANNEL',years:[2024,2025]},configVersion:1,...o,config:{...DEFAULT_CONFIG,...config}});

// ---------------------------------------------------------------- §8
test('§8.1 Value 1,200,000 at ASP 40 → Volume 30,000; volume input derives ASP; invalid inputs rejected', ()=>{
 const r=resolveTriple({value:'1200000',asp:'40'});
 assert.equal(f(r.volume,0),'30000');assert.deepEqual(r.derived,['volume']);
 assert.equal(f(resolveTriple({value:'1200000',volume:'30000'}).asp),'40.00');
 assert.throws(()=>resolveTriple({value:'-1',asp:'40'}),CalcError);
 assert.throws(()=>resolveTriple({value:'10',asp:'0'}),e=>e.code==='ASP_NOT_POSITIVE');
 assert.throws(()=>resolveTriple({value:'100',volume:'10',asp:'20'}),e=>e.code==='CONFLICT');
 assert.throws(()=>resolveTriple({value:'100',volume:'0'}),e=>e.code==='CONFLICT');
 assert.equal(resolveTriple({value:'100'}).asp,null);
});
test('§8.2 parent ASP is weighted: 400,000 / 12,000 = 33.3333, not 40', ()=>{
 const a=aggregate([{value:'100000',volume:'2000',unit:'M2'},{value:'300000',volume:'10000',unit:'M2'}]);
 assert.equal(f(a.asp,4),'33.3333');assert.equal(f(a.value),'400000.00');assert.equal(f(a.volume,0),'12000');
});
test('§8.3 incompatible units: per-unit volumes, consolidated volume and ASP N/A', ()=>{
 const a=aggregate([{value:'100',volume:'10',unit:'M2'},{value:'50',volume:'5',unit:'BAG'}]);
 assert.equal(a.mixedUnits,true);assert.equal(a.volume,null);assert.equal(a.asp,null);assert.equal(f(a.value),'150.00');
 assert.deepEqual(a.byUnit.map(u=>[u.unit,f(u.volume,0),f(u.asp)]),[['M2','10','10.00'],['BAG','5','10.00']]);
});
test('zero denominators and missing data are N/A, never 0', ()=>{
 assert.equal(aggregate([{value:'100',volume:'0'}]).asp,null);
 assert.equal(aggregate([{value:'100',volume:null}]).volume,null);
 assert.equal(aggregate([{value:null,volume:'1'}]).value,null);
 assert.equal(variance('100','0').pct,null);assert.equal(f(variance('110','100').pct),'10.00');
 assert.equal(variance(null,'100').abs,null);
});

// ---------------------------------------------------------------- §10
test('§10.1 December index: 105,000/day ÷ 85,000/day = 1.2353', ()=>{
 // Dec 2024 + Dec 2025 = 6,510,000 over 62 days; Sep–Nov 2024 + 2025 = 15,470,000 over 182 days
 const y=(dec,sep,oct,nov)=>[0,0,0,0,0,0,0,0,sep,oct,nov,dec].map(v=>D(String(v)));
 const r=decemberIndex({2024:y(3255000,2550000,2635000,2550000),2025:y(3255000,2550000,2635000,2550000)},[2024,2025]);
 assert.equal(f(r.index,4),'1.2353');assert.equal(f(r.decDays,0),'62');assert.equal(f(r.baseDays,0),'182');
 assert.equal(f(r.decSales,0),'6510000');assert.equal(f(r.baseSales,0),'15470000');
});
test('§10.2 monthly indices are daily-rate indices; §10.3 fallback chain records the level used', ()=>{
 const even=[2025].reduce((o,y)=>({...o,[y]:Array.from({length:12},(_,i)=>D(String(1000*[31,28,31,30,31,30,31,31,30,31,30,31][i])))}),{});
 const m=monthlyIndices(even,[2025]);assert.ok(m.indices.every(x=>f(x,6)==='1.000000'),'equal daily sales → every index 1');
 const missingMonth={2025:[...even[2025].slice(0,11),null]};
 assert.equal(monthlyIndices(missingMonth,[2025]),null);
 const p=resolveProfile([{level:'COMPANY_CHANNEL',series:missingMonth},{level:'CHANNEL',series:even}],[2025]);
 assert.equal(p.level,'CHANNEL');assert.equal(p.lowConfidence,true);
 const n=resolveProfile([{level:'COMPANY_CHANNEL',series:{}}],[2025]);assert.equal(n.level,'NEUTRAL');assert.equal(f(n.indices[0]),'1.00');
});

// ---------------------------------------------------------------- §11
test('§11 Closed 2026: YTD 1,000,000 + 3,000/day × 1.2 × 20 days = 1,072,000', ()=>{
 // 90-day window 13 Sep – 11 Dec 2026 holds 270,000 → 3,000/day
 const ctx=ctxFor();
 const per=270000/90,m={};
 for(let mo=1;mo<=12;mo++){const days=[31,28,31,30,31,30,31,31,30,31,30,11][mo-1];m[`2026-${String(mo).padStart(2,'0')}`]=per*days;}
 // make the YTD exactly 1,000,000: put the difference into January (outside the window)
 const ytdSoFar=Object.values(m).reduce((a,b)=>a+b,0);m['2026-01']+=1000000-ytdSoFar;
 const r=closedYear({employmentStart:'2020-01-01',months:months(m)},ctx);
 assert.equal(f(r.ytd.value),'1000000.00');assert.equal(r.window.days,90);assert.equal(f(r.daily.value),'3000.00');
 assert.equal(r.remainingDays,20);assert.equal(f(r.remaining.value),'72000.00');assert.equal(f(r.closed.value),'1072000.00');
});
test('§11 lookback 60 vs 90 days; a recent hire’s window starts at the employment date; provisional cutoff (D-09)', ()=>{
 const m=months({...flat(2026,1,11,30000),'2026-12':{value:'11000',volume:'1100'}});
 const c60=closedYear({employmentStart:'2020-01-01',months:m},ctxFor({config:{lookbackDays:60}}));
 const c90=closedYear({employmentStart:'2020-01-01',months:m},ctxFor());
 assert.equal(c60.window.days,60);assert.equal(c90.window.days,90);
 const recent=closedYear({employmentStart:'2026-11-20',months:m},ctxFor());
 assert.equal(recent.window.start,'2026-11-20');assert.equal(recent.window.days,22);assert.ok(recent.window.clippedAtEmployment);
 const prov=closedYear({employmentStart:'2020-01-01',months:months(flat(2026,1,11,30000))},ctxFor({effectiveCutoff:'2026-11-30',provisional:true,loaded:{2025:12,2026:11}}));
 assert.equal(prov.remainingDays,31);assert.ok(prov.warnings.includes('PROVISIONAL'));
 assert.equal(f(prov.daily.value),'988.89');   // 2 Sep–30 Nov: 29/30 × 30,000 + 30,000 + 30,000 = 89,000 over 90 days
});

// ---------------------------------------------------------------- §12.1
test('§12.1 CAGR from 2024: Closed 1,072,000 & 2024 = 800,000 → 15.7584% → 1,240,929.72', ()=>{
 const ctx=ctxFor();const closed={closed:{value:D('1072000'),volume:D('10720')}};
 const r=cagrForecast({employmentStart:'2020-01-01',months:months(flat(2024,1,12,800000/12))},ctx,closed);
 assert.equal(r.baseYear,2024);assert.equal(f(D(String(800000)),0),'800000');
 assert.equal(fixed(r.cagr,6),'0.157584');assert.equal(f(r.value),'1240929.72');
});
test('§12.1 CAGR from 2025 only: Closed 1,072,000 & 2025 = 900,000 → 19.1111% → 1,276,871.11', ()=>{
 const ctx=ctxFor({loaded:{2024:0,2025:12,2026:12}});const closed={closed:{value:D('1072000'),volume:null}};
 const r=cagrForecast({employmentStart:'2020-01-01',months:months(flat(2025,1,12,75000))},ctx,closed);
 assert.equal(r.baseYear,2025);assert.equal(fixed(r.cagr,6),'0.191111');assert.equal(f(r.value),'1276871.11');
});
test('D-05/D-06: no complete baseline year → CMGR fallback; a part-year baseline is not valid', ()=>{
 const ctx=ctxFor({loaded:{2024:0,2025:12,2026:12}});
 // joined Mar 2025: ≥ 12 months of history but 2025 is incomplete in their employment
 const m={employmentStart:'2025-03-01',months:months({...flat(2025,3,12,50000),...flat(2026,1,12,60000)})};
 assert.equal(classify(m,ctx),'A');
 assert.equal(cagrForecast(m,ctx,{closed:{value:D('700000')}}),null);
 const r=forecastExisting(m,ctx);
 assert.equal(r.method,'FALLBACK_CMGR');assert.ok(r.warnings.includes('FALLBACK_CMGR'));assert.ok(r.forecast.value>0n);
});
test('Category A edge cases: zero baseline, negative closed, extreme growth flagged and not altered, caps applied', ()=>{
 const ctx=ctxFor();
 const zero=cagrForecast({employmentStart:'2020-01-01',months:months(flat(2024,1,12,0))},ctx,{closed:{value:D('100')}});
 assert.ok(zero.nonPositiveBase);
 const neg=cagrForecast({employmentStart:'2020-01-01',months:months(flat(2024,1,12,100))},ctx,{closed:{value:D('-5')}});
 assert.equal(f(neg.value),'0.00');assert.ok(neg.warnings.includes('NON_POSITIVE_CLOSED'));
 const big=cagrForecast({employmentStart:'2020-01-01',months:months(flat(2024,1,12,100))},ctx,{closed:{value:D('4800')}});
 assert.equal(fixed(big.cagr,6),'1.000000');assert.ok(big.warnings.includes('EXTREME_GROWTH'));assert.equal(f(big.value),'9600.00');
 const capped=cagrForecast({employmentStart:'2020-01-01',months:months(flat(2024,1,12,100))},ctxFor({config:{growth:{...DEFAULT_CONFIG.growth,cap:'0.25'}}}),{closed:{value:D('4800')}});
 assert.equal(f(capped.value),'6000.00');assert.ok(capped.warnings.includes('GROWTH_CAPPED'));
});

// ---------------------------------------------------------------- §12.2
test('§12.2 CMGR: Jun 50,000 → Dec 80,000 deseasonalized over 6 intervals = 8.1484%; Jan forecast 73,540.89', ()=>{
 const idx=ones.map((x,i)=>i===0?D('0.85'):x);
 const ctx=ctxFor({effectiveCutoff:'2026-12-31',loaded:{2025:12,2026:12},profile:{indices:idx,decIndex:D('1'),level:'COMPANY_CHANNEL',years:[2025]}});
 const m={employmentStart:'2026-06-01',months:months({'2026-06':50000,'2026-07':55000,'2026-08':60000,'2026-09':65000,'2026-10':70000,'2026-11':75000,'2026-12':80000})};
 assert.equal(classify(m,ctx),'B');
 const closed=closedYear(m,ctx);
 const r=cmgrForecast(m,ctx,closed);
 assert.equal(r.intervals,6);assert.equal(fixed(r.cmgr,6),'0.081484');
 assert.equal(f(r.monthly[0]),'73540.89');
 assert.equal(f(r.value),f(sum(r.monthly)));
});
test('§12.2 partial first month is normalized; fewer than 3 months or a non-positive start falls back (flagged)', ()=>{
 const ctx=ctxFor({effectiveCutoff:'2026-12-31',loaded:{2025:12,2026:12}});
 const m={employmentStart:'2026-06-16',months:months({'2026-06':15000,'2026-07':31000,'2026-08':31000,'2026-09':30000,'2026-10':31000,'2026-11':30000,'2026-12':31000})};
 const r=cmgrForecast(m,ctx,closedYear(m,ctx));
 assert.equal(r.series[0].normalized,'30000.000000');   // 15,000 over 15 employed days of 30 → 30,000
 const short={employmentStart:'2026-11-01',months:months({'2026-11':30000,'2026-12':31000})};
 const s=cmgrForecast(short,ctx,closedYear(short,ctx));
 assert.ok(s.warnings.includes('CMGR_FALLBACK_FLAT'));assert.equal(fixed(s.cmgr,0),'0');
 const zeroStart={employmentStart:'2026-07-01',months:months({'2026-07':0,'2026-08':100,'2026-09':100,'2026-10':100,'2026-11':100,'2026-12':100})};
 assert.ok(cmgrForecast(zeroStart,ctx,closedYear(zeroStart,ctx)).warnings.includes('NON_POSITIVE_START'));
});

// ---------------------------------------------------------------- §12.3
test('D-01 effective months: 15 Mar → 6 (both policies); 1 Mar → 7 date-based vs 6 brief formula', ()=>{
 const a=effectiveMonths('2027-03-15',3,'DATE_BASED_FULL_MONTHS',2027);
 assert.deepEqual([a.probationEnd,a.targetStart,a.months],['2027-06-14','2027-07-01',6]);
 assert.equal(effectiveMonths('2027-03-15',3,'SPEC_FORMULA',2027).months,6);
 const b=effectiveMonths('2027-03-01',3,'DATE_BASED_FULL_MONTHS',2027);
 assert.deepEqual([b.probationEnd,b.targetStart,b.months],['2027-05-31','2027-06-01',7]);
 assert.equal(effectiveMonths('2027-03-01',3,'SPEC_FORMULA',2027).months,6);
 assert.equal(effectiveMonths('2027-11-15',3,'DATE_BASED_FULL_MONTHS',2027).months,0);   // never negative
 assert.equal(effectiveMonths('2027-11-15',3,'SPEC_FORMULA',2027).months,0);
 assert.equal(effectiveMonths('2026-12-01',3,'DATE_BASED_FULL_MONTHS',2027).months,10);
});
test('grade weights and strength scores', ()=>{
 assert.equal(f(strengthScore(D('1.25'),9),4),'0.9375');assert.equal(f(strengthScore(D('0.75'),6),4),'0.3750');assert.equal(f(strengthScore(D('1.00'),0),4),'0.0000');
});
test('§12.3 remaining 3,000,000 → 2,142,857.14 / 857,142.86 / 0', ()=>{
 const r=newHireForecasts([{id:'S',gradeWeight:D('1.25'),joining:'2027-03-01'},{id:'J',gradeWeight:D('0.75'),joining:'2027-06-01'},{id:'M',gradeWeight:D('1.00'),joining:'2027-11-01'}],
  {remaining:D('3000000'),year:2027,probationMonths:3,policy:'DATE_BASED_FULL_MONTHS'});
 assert.deepEqual(r.hires.map(h=>h.effectiveMonths),[7,4,0]);
 // the spec example uses Senior 9 months: check with joining dates that give 9 / 6 / 0
 const s=newHireForecasts([{id:'S',gradeWeight:D('1.25'),joining:'2027-01-01'},{id:'J',gradeWeight:D('0.75'),joining:'2027-03-15'},{id:'M',gradeWeight:D('1.00'),joining:'2027-11-01'}],
  {remaining:D('3000000'),year:2027,probationMonths:3,policy:'DATE_BASED_FULL_MONTHS'});
 assert.deepEqual(s.hires.map(h=>h.effectiveMonths),[9,6,0]);
 assert.deepEqual(s.hires.map(h=>f(h.value)),['2142857.14','857142.86','0.00']);
 assert.equal(f(sum(s.hires.map(h=>h.value))),'3000000.00');
});
test('§12.3 negative remaining → zero new-hire forecasts with the surplus shown; no eligible hires → unresolved gap', ()=>{
 const neg=newHireForecasts([{id:'S',gradeWeight:D('1.25'),joining:'2027-01-01'}],{remaining:D('-500'),year:2027,probationMonths:3,policy:'DATE_BASED_FULL_MONTHS'});
 assert.equal(f(neg.hires[0].value),'0.00');assert.equal(f(neg.cell.surplus),'500.00');assert.ok(neg.cell.flags.includes('SURPLUS'));
 const none=newHireForecasts([{id:'M',gradeWeight:D('1'),joining:'2027-11-01'}],{remaining:D('1000'),year:2027,probationMonths:3,policy:'DATE_BASED_FULL_MONTHS'});
 assert.ok(none.cell.flags.includes('UNRESOLVED_GAP'));assert.equal(f(none.cell.unresolvedGap),'1000.00');assert.equal(f(none.hires[0].value),'0.00');
 const empty=newHireForecasts([],{remaining:D('1000'),year:2027,probationMonths:3,policy:'DATE_BASED_FULL_MONTHS'});
 assert.ok(empty.cell.flags.includes('UNRESOLVED_GAP'));
 const noRef=newHireForecasts([{id:'S',gradeWeight:D('1.25'),joining:'2027-01-01'}],{remaining:null,year:2027,probationMonths:3,policy:'DATE_BASED_FULL_MONTHS'});
 assert.equal(noRef.hires[0].value,null);
});
test('missing history is N/A, never 0: a year that is not loaded has no annual actual', ()=>{
 assert.equal(annualActual(new Map(),2024,{2024:0}).value,null);
 assert.equal(f(annualActual(new Map(),2025,{2025:12}).value),'0.00');   // loaded, no sales: a real 0
});

// ---------------------------------------------------------------- §21
test('§21 monthly distribution: 1,200,000 over Jul–Dec → exact months that sum to 1,200,000.00', ()=>{
 const idx=[1,1,1,1,1,1,0.9,0.8,1.0,1.1,1.1,1.3].map(x=>D(String(x)));
 const days=eligibleDays(2027,'2027-07-01');assert.deepEqual(days,[0,0,0,0,0,0,31,31,30,31,30,31]);
 const w=weightsFor(idx,days);assert.deepEqual(w.slice(6).map(x=>f(x,1)),['27.9','24.8','30.0','34.1','33.0','40.3']);
 const n=normalizedWeights(idx,days);assert.equal(f(n.total,1),'190.1');
 const m=distribute(D('1200000'),w,2);
 assert.deepEqual(m.slice(6).map(x=>f(x)),['176117.83','156549.18','189374.01','215255.13','208311.42','254392.43']);
 assert.ok(m.slice(0,6).every(x=>x===0n));
 assert.equal(f(sum(m)),'1200000.00');
});
test('§21 rounding reconciliation: residual cents by largest remainder; never negative; zero eligible months blocks', ()=>{
 const w=Array(12).fill(D('1'));
 const m=distribute(D('100'),w.map((x,i)=>i<3?x:D('0')),2);
 assert.deepEqual(m.slice(0,3).map(x=>f(x)),['33.33','33.33','33.34']);   // tie → latest month
 assert.equal(f(sum(m)),'100.00');
 const v=distribute(D('10'),w,0);assert.equal(f(sum(v),0),'10');assert.ok(v.every(x=>x>=0n));
 assert.throws(()=>distribute(D('5'),Array(12).fill(D('0')),2),e=>e.code==='NO_ELIGIBLE_MONTH');
 assert.ok(distribute(D('0'),Array(12).fill(D('0')),2).every(x=>x===0n));
});
