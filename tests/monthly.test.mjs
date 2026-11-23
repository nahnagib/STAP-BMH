// Monthly patterns, whole-LYD spreading and the LYD | % input mode (pure, no database).
import test from 'node:test';
import assert from 'node:assert/strict';
import {apportion,total} from '../lib/cascade.mjs';
import {evenBp,EVEN,spreadWhole,spreadPct,pctOf,patternOf,seasonality,splitWhole,wholeRow,formatPct,parsePct,bpComplete,hijriShift} from '../lib/monthly.mjs';
import {wholeRows,enterPct,leavePct,rowPct,typePct,typeYear,applyPattern,patternWeights} from '../lib/split-ui.mjs';

const rnd=(k,seed={s:7})=>()=>{seed.s=(seed.s*48271)%2147483647;return seed.s%k;};
const r100=rnd(100);

test('Even: 8.33% a month adding up to 100.00%; in LYD equal months with the remainder on the first',()=>{
 assert.equal(total(evenBp()),10000n);assert.deepEqual(evenBp().map(formatPct).slice(3,5),['8.34','8.33']);
 const m=spreadWhole(200000000n,EVEN);assert.equal(total(m),200000000n);
 assert.deepEqual(m.map(String),['16666674',...Array(11).fill('16666666')],'whole LYD, remainder (8) on the largest (first) month');
});

test('whole LYD: every row adds up exactly to its Year; the remainder goes on the largest month',()=>{
 const bp=apportion(10000n,[5n,5n,5n,5n,5n,5n,5n,5n,5n,5n,5n,9n]);
 const m=spreadWhole(1000003n,bp);assert.equal(total(m),1000003n);
 const floors=bp.map(x=>1000003n*x/total(bp));assert.equal(m[11]-floors[11],1000003n-total(floors),'remainder on December, the largest month');
 for(let t=0;t<500;t++){const w=Array.from({length:12},()=>BigInt(r100()));const y=BigInt(r100()*12345);assert.equal(total(spreadWhole(y,w)),y);}
});

test('% → LYD → % gives the same percentages (Year 100,000 LYD and more); rows add up exactly to Year',()=>{
 for(const Y of [100000n,750000n,12000000n,200000000n])for(let t=0;t<1000;t++){
  const bp=apportion(10000n,Array.from({length:12},()=>BigInt(1+r100())));
  const lyd=spreadPct(Y,bp);assert.equal(total(lyd),Y);assert.deepEqual(pctOf(lyd),bp,`Y ${Y}`);
 }
});

test('the % mode keeps what was typed, shows the running total, and LYD = Year × %',()=>{
 let row={key:'s',name:'Seat',months:Array(12).fill('62500')};
 row=enterPct(row);assert.equal(row.year,'750000');assert.equal(rowPct(row).ok,true);
 row=typePct(row,0,'10');assert.equal(rowPct(row).ok,false,'101.66% is off');assert.equal(formatPct(rowPct(row).total),'101.66');
 row=typePct(row,1,'6.68');assert.equal(formatPct(rowPct(row).total),'100.00');
 assert.equal(row.months[0],'75000');assert.equal(total(row.months.map(BigInt)),750000n,'complete: months add up to Year');
 const small={...enterPct({key:'x',name:'Small',months:Array(12).fill('100')})};   // 1,200 LYD: 0.01% is finer than 1 LYD
 const typed=typePct(small,0,'8.37');assert.equal(typed.pctText[0],'8.37','what was typed stays');
 row=typeYear(row,'1500000','pct');assert.equal(row.months[0],'150000');assert.deepEqual(row.pctText.slice(0,2),['10','6.68']);
 assert.deepEqual(Object.keys(leavePct(row)).sort(),['key','months','name']);
 assert.equal(typeYear(row,'-5','pct'),null);assert.equal(parsePct('8.335'),834n);assert.equal(parsePct('abc'),null);
});

test('patterns: apply to a row keeping its Year; per-row history first, then the part; saved patterns',()=>{
 const row={key:'s',name:'S',months:Array(12).fill('1000'),patterns:{actual:apportion(10000n,[1n,1n,1n,1n,1n,1n,1n,1n,1n,1n,1n,2n]).map(String)}};
 const node={actual:evenBp().map(String),custom:[{name:'Ramadan',bp:apportion(10000n,[1n,1n,3n,1n,1n,1n,1n,1n,1n,1n,1n,1n]).map(String)}]};
 const a=applyPattern(row,patternWeights('actual',{node,row}),'lyd');assert.equal(total(a.months.map(BigInt)),12000n);assert.equal(a.months[11],'1854','11 × 924/922 LYD, December gets its share plus the 8 LYD remainder');
 assert.deepEqual(patternWeights('actual',{node,row:{}}),evenBp(),'the part pattern when the row has none');
 assert.equal(patternWeights('target2026',{node,row}),null);
 const c=applyPattern(enterPct(row),patternWeights('custom:Ramadan',{node,row}),'pct');assert.equal(c.pctText[2],'21.43');assert.equal(rowPct(c).ok,true);
});

test('seasonality: a year with months not loaded yet is completed from the full years; Hijri hook is in place',()=>{
 const y2025=[10,10,10,10,10,10,10,10,10,10,10,20].map(BigInt),y2026=[...y2025.slice(0,11).map(v=>v*2n),null];
 const s=seasonality([y2025,y2026]);assert.deepEqual(s,patternOf(y2025),'December 2026 estimated at the 2025 share');
 assert.deepEqual(seasonality([null,[1n,1n,1n,1n,1n,1n,1n,1n,1n,1n,1n,null]]),evenBp(),'one partial year: the missing month at its average');
 assert.equal(seasonality([null,null]),null);assert.deepEqual(hijriShift(s,{sourceYear:'2025-2026',targetYear:2027}),s);
});

test('suggest rounding: whole LYD with every month and every row exact',()=>{
 for(let t=0;t<300;t++){
  const target=Array.from({length:12},()=>BigInt(r100())*1234567n),w=Array.from({length:1+(t%5)},()=>BigInt(r100()));
  const out=splitWhole(target,w),year=(total(target)+500n)/1000n,cols=apportion(year,target),rows=apportion(year,w);
  cols.forEach((c,j)=>assert.equal(out.reduce((a,r)=>a+r[j],0n),c));out.forEach((r,i)=>assert.equal(total(r),rows[i]));
 }
});

test('drafts saved with decimals are shown as whole LYD keeping each row total, and flagged unsaved',()=>{
 const {rows,changed}=wholeRows([{key:'a',months:Array(12).fill('16666666.667')},{key:'b',months:Array(12).fill('5')}]);
 assert.equal(changed,true);assert.equal(total(rows[0].months.map(BigInt)),200000000n);assert.ok(rows[0].months.every(v=>/^\d+$/.test(v)));
 assert.equal(wholeRows([{key:'b',months:Array(12).fill('5.000')}]).changed,false);
 assert.deepEqual(wholeRow(Array(12).fill(0n)),Array(12).fill(0n));assert.equal(bpComplete([...evenBp().slice(0,11),834n]),true);
});
