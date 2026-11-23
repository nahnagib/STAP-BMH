import test from 'node:test';
import assert from 'node:assert/strict';
import {rollup,LEVELS,goldenRuleCheck,apportion,spreadAnnual,gap,gapProblems,canSubmit,suggestSplit,suggestWeights,closeGap,total,zeros} from '../lib/cascade.mjs';

const L=1000n;   // 1 LYD in milli
const line=(o)=>({month:1,revenue:'0',team_key:'TK-WST-BB',segment_code:'B2B',company_name:'Tika',sales_manager_key:34,director_key:54,...o});

test('golden rule: every level equals the salesperson total, the naive sum does not',()=>{
 const lines=[
  line({month:1,revenue:'2000000',team_key:'MJ-EST-BB',company_name:'Majaal',sales_manager_key:53}),   // manager's own quota
  line({month:1,revenue:'3000000',team_key:'MJ-EST-BB',company_name:'Majaal',sales_manager_key:53}),
  line({month:1,revenue:'1500000'}),
  line({month:1,revenue:'700000',team_key:'MJ-BEN-BC-01',segment_code:'B2C',company_name:'Majaal',sales_manager_key:null,director_key:42}),
  line({month:2,revenue:'100.5',team_key:'MJ-BEN-BC-01',segment_code:'B2C',company_name:'Majaal',sales_manager_key:null,director_key:42}),
 ];
 const c=goldenRuleCheck(lines);
 assert.equal(c.ok,true);
 assert.equal(c.salesperson[0],7200000n*L);assert.equal(c.salesperson[1],100500n);
 // the manager view (5M) is the same money as its two lines, not extra
 assert.equal(rollup(lines,LEVELS.manager).get(53)[0],5000000n*L);
 assert.equal(rollup(lines,LEVELS.manager).get('B2C-NoSalesManager')[0],700000n*L);
 const naive=total(c.salesperson)+total([...rollup(lines,LEVELS.manager).values()].map(total))+total([...rollup(lines,LEVELS.director).values()].map(total));
 assert.equal(naive,3n*total(c.salesperson),'adding views on top triple-counts — which is why they are never stored');
});

test('golden rule check fails when a level loses a line',()=>{
 const lines=[line({revenue:'10'}),line({revenue:'5',team_key:undefined})];
 const c=goldenRuleCheck(lines,['team']);
 assert.equal(c.ok,false);assert.equal(c.levels[0].diff[0],-5000n);
});

test('apportion adds up exactly and is deterministic',()=>{
 assert.deepEqual(apportion(100n,[1n,1n,1n]),[34n,33n,33n]);
 assert.deepEqual(apportion(10n,[0n,0n]),[5n,5n]);
 assert.deepEqual(apportion(-7n,[1n,1n]),[-4n,-3n]);
 for(const n of [0n,1n,999999999n,123456789123n]){const p=apportion(n,[3n,7n,11n,0n,5n]);assert.equal(total(p),n);}
 assert.throws(()=>apportion(1n,[-1n,2n]));
});

test('an annual amount follows the parent pattern and sums exactly',()=>{
 const pattern=['100','100','200','0','100','100','100','100','100','100','100','100'];
 const s=spreadAnnual('1200000',pattern);
 assert.equal(total(s),1200000n*L);assert.equal(s[3],0n);assert.equal(s[2],2n*s[0]);
 assert.equal(total(spreadAnnual('1000',Array(12).fill('0'))),1000n*L);
});

test('gap: assigned minus split, per month and for the year; submit only within tolerance',()=>{
 const assigned=zeros().map(()=>100000n*L);
 const a=zeros().map(()=>60000n*L),b=zeros().map(()=>40000n*L);
 assert.equal(canSubmit(gap(assigned,[a,b]),1000n*L),true);
 b[4]-=1500n*L;   // 1,500 LYD short in May
 const g=gap(assigned,[a,b]),p=gapProblems(g,1000n*L);
 assert.deepEqual(p.map(x=>x.month),[5,null]);assert.equal(g.months[4],1500n*L);
 // within tolerance each month but not for the year
 const c=zeros().map(()=>39900n*L);const g2=gap(assigned,[a,c]);
 assert.equal(gapProblems(g2,1000n*L).length,1);assert.equal(gapProblems(g2,1000n*L)[0].month,null);
 // over-split counts too (|gap|)
 const d=zeros().map(()=>45000n*L);assert.equal(canSubmit(gap(assigned,[a,d]),1000n*L),false);
});

test('suggest split defaults to last year\'s seat plan and closes every month',()=>{
 const assigned=['5000','5000','10000','5000','5000','5000','5000','5000','5000','5000','5000','6000'].map(v=>BigInt(v)*L);
 const kids=[{lastYear:'300000',rank:'Senior'},{lastYear:'100000',rank:'Junior'},{rank:'Mid'}];   // third = new seat
 const w=suggestWeights(kids);
 assert.equal(w[0],3n*w[1]);assert.equal(w[2],2n*w[1]);   // new seat = average of the others (200,000)
 const s=suggestSplit(assigned,kids);
 assert.equal(canSubmit(gap(assigned,s),0n),true);
 assert.equal(s[0][2],2n*s[0][0]);   // follows the parent's pattern
 const r=suggestWeights(kids,{rankWeights:{Senior:1.5,Junior:1,Mid:1}});
 // 400,000 last year over rank weight 2.5 = 160,000 per 1.0 of rank weight; the new Mid seat (1.0) weighs as 160,000
 assert.equal(r[2]*100000n,r[1]*160000n);
 const byRank=suggestWeights(kids,{method:'rank',rankWeights:{Senior:1.5}});assert.deepEqual(byRank,[1500n,1000n,1000n]);
});

test('to close gap puts the remainder on the chosen line and refuses to go negative',()=>{
 const assigned=zeros().map(()=>1000n);
 const out=closeGap(assigned,[zeros().map(()=>300n),zeros().map(()=>500n)],1);
 assert.equal(canSubmit(gap(assigned,out),0n),true);assert.equal(out[1][0],700n);
 assert.throws(()=>closeGap(assigned,[zeros().map(()=>1200n),zeros()],1),/below zero/);
});
