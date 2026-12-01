// Forecast and Prognosis formulas (pure, made-up numbers), including the edge cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import {project,projectionRules,sumSeats,DEFAULT_PROJECTION} from '../lib/projection.mjs';

const ym=(y,m)=>y*12+m-1;
// A world: teams {key: segment}, people {emp: {team, y2025:[12|null], y2026:[11]}}, seats [...]
function world({teams,people,seats,loaded={2025:12,2026:11}}){
 const personMonths=new Map(),teamSeries=new Map(),teamSegment=new Map(Object.entries(teams));
 for(const t of Object.keys(teams))teamSeries.set(t,{2025:Array(12).fill(0),2026:[...Array(loaded[2026]).fill(0),...Array(12-loaded[2026]).fill(null)]});
 for(const [emp,p] of Object.entries(people)){const m=new Map();
  for(const [y,vals] of [[2025,p.y2025||[]],[2026,p.y2026||[]]])vals.forEach((v,i)=>{if(v===null||v===undefined)return;m.set(ym(y,i+1),{revenue:v,team:p.team});teamSeries.get(p.team)[y][i]+=v;});
  personMonths.set(Number(emp),m);}
 return {year:2027,loaded,personMonths,seatOccupant:new Map(),teamSeries,teamSegment,
  seats:seats.map(s=>({manager:null,rankAssumed:false,hireYm:null,leaveYm:null,hireMonth:null,plannedRank:null,ranks:Array(12).fill(s.rank||'Mid'),...s}))};
}
const flat=(v,n=12)=>Array(n).fill(v);
const codes=r=>r.forecast.flags.map(f=>f.code);

test('Forecast: annualise 2026 with the team 2025 seasonality, blend growth with the segment, spread by seasonality',()=>{
 const w=world({teams:{T:'B2B'},people:{1:{team:'T',y2025:flat(10000),y2026:flat(11000,11)}},seats:[{key:'S1',team:'T',segment:'B2B',employee:1}]});
 const r=project(w,{}).get('S1');
 // A2026_est = 121,000 ÷ 11/12 = 132,000; g_seat = 10%; g_segment = 10% (the team is the segment); Forecast = 145,200
 assert.equal(r.forecast.annual,145200n);assert.deepEqual(r.forecast.months,flat(12100n));
 assert.ok(r.forecast.working.some(t=>t.includes('2026 estimate 132,000 = YTD 121,000 ÷ 91.7% of the year')));
 assert.ok(r.forecast.working.some(t=>t.startsWith('Growth used 10.0% = clamp(0.5 × 10.0% + 0.50 × 10.0%')));
 assert.deepEqual(r.forecast.flags,[]);
});

test('Forecast: one person\'s growth is shrunk toward the segment and clamped',()=>{
 const w=world({teams:{T:'B2B',U:'B2B'},people:{1:{team:'T',y2025:flat(10000),y2026:flat(20000,11)},2:{team:'U',y2025:flat(100000),y2026:flat(90000,11)}},
  seats:[{key:'S1',team:'T',segment:'B2B',employee:1},{key:'S2',team:'U',segment:'B2B',employee:2}]});
 const r=project(w,{});
 // segment: 2025 1,320,000; 2026 est (990,000 + 220,000) ÷ 11/12 = 1,320,000 → 0%. Seat 1: +100% → 0.5 × 100% = 50% → clamp 25%.
 assert.equal(r.get('S1').forecast.annual,300000n,'240,000 × 1.25');
 assert.equal(r.get('S2').forecast.annual,1080000n-54000n,'1,080,000 × (1 + 0.5 × −10%) = −5%');
 assert.equal(project(w,{growthMax:0.5}).get('S1').forecast.annual,360000n,'the cap is a setting');
});

test('Forecast edge cases: missing 2025, under 6 months of 2025, outlier months',()=>{
 const w=world({teams:{T:'B2C'},people:{1:{team:'T',y2025:flat(10000),y2026:flat(11000,11)},2:{team:'T',y2026:flat(5000,11)},3:{team:'T',y2025:[...flat(null,9),6000,6000,6000],y2026:flat(6000,11)},
   4:{team:'T',y2025:[...flat(8000,5),80000,...flat(8000,6)],y2026:flat(8000,11)}},
  seats:[1,2,3,4].map(e=>({key:'S'+e,team:'T',segment:'B2C',employee:e}))});
 const r=project(w,{});
 assert.deepEqual(codes(r.get('S2')),['short2025'],'no 2025 at all');assert.deepEqual(codes(r.get('S3')),['short2025'],'3 months of 2025');
 const g=r.get('S2').forecast.working.find(t=>t.includes('growth'));assert.ok(g,'segment growth shown');
 assert.ok(r.get('S2').forecast.working.at(-1).startsWith('Forecast'),'the working ends with the result');
 assert.deepEqual(codes(r.get('S4')),['outlier']);assert.match(r.get('S4').forecast.flags[0].text,/Jun 2025 80,000/);
 assert.equal(project(w,{outliersOn:false}).get('S4').forecast.flags.length,0,'outliers: a setting, on by default');
});

test('Forecast: a vacant seat takes the median of same-rank seats in the team, from its hire month with ramp-up',()=>{
 const w=world({teams:{T:'B2C'},people:{1:{team:'T',y2025:flat(10000),y2026:flat(10000,11)},2:{team:'T',y2025:flat(20000),y2026:flat(20000,11)},3:{team:'T',y2025:flat(90000),y2026:flat(90000,11)}},
  seats:[{key:'S1',team:'T',segment:'B2C',employee:1,rank:'Junior'},{key:'S2',team:'T',segment:'B2C',employee:2,rank:'Junior'},{key:'S3',team:'T',segment:'B2C',employee:3,rank:'Senior'},
   {key:'V',team:'T',segment:'B2C',employee:null,plannedRank:'Junior',hireMonth:4}]});
 const v=project(w,{}).get('V');
 // median of the Juniors (120,000 and 240,000) = 180,000; Apr–Jun 40%, Jul–Sep 70%, Oct–Dec 100% → 6.3/12 = 0.525 → 94,500
 assert.equal(v.forecast.annual,94500n);assert.deepEqual(v.forecast.months.slice(0,3),[0n,0n,0n]);assert.equal(v.forecast.months[3],6000n);assert.equal(v.forecast.months[11],15000n);
 assert.deepEqual(codes(v),['vacant']);assert.ok(v.forecast.working.some(t=>t.includes('median of 2 seats with rank Junior in this team')));
 assert.equal(v.active,9);
});

test('Prognosis: given equal history, a senior-heavy team gets the higher prognosis; it adds up to the Forecast',()=>{
 const same=()=>({y2025:flat(10000),y2026:flat(10000,11)});
 const w=world({teams:{A:'B2B',B:'B2B'},people:{1:{team:'A',...same()},2:{team:'A',...same()},3:{team:'B',...same()},4:{team:'B',...same()}},
  seats:[{key:'A1',team:'A',segment:'B2B',employee:1,rank:'Senior'},{key:'A2',team:'A',segment:'B2B',employee:2,rank:'Senior'},{key:'B1',team:'B',segment:'B2B',employee:3,rank:'Junior'},{key:'B2',team:'B',segment:'B2B',employee:4,rank:'Junior'}]});
 const r=project(w,{}),team=t=>sumSeats([...r.entries()].filter(([k])=>k.startsWith(t)).map(([,v])=>v));
 assert.equal(team('A').forecast.annual,team('B').forecast.annual,'equal history, equal forecast');
 assert.ok(team('A').prognosis.annual>team('B').prognosis.annual,'senior-heavy team gets more');
 // P = 480,000 ÷ (1.25 + 1.25 + 0.7 + 0.7) = 123,077 per Mid-equivalent; A = 2.5 × P = 307,692
 assert.equal(team('A').prognosis.annual,307692n);assert.equal(team('A').mix,1.25);assert.equal(team('B').mix,0.7);
 const all=sumSeats([...r.values()]);assert.ok(all.prognosis.annual>=all.forecast.annual-2n&&all.prognosis.annual<=all.forecast.annual+2n,'no ramp: Σ prognosis = Σ forecast');
 for(const x of [...r.values(),team('A'),all])assert.equal(x.forecast.months.reduce((a,b)=>a+b,0n),x.forecast.annual,'months add up exactly');
});

test('Prognosis: B2C uses the branch (team) basis by default; the basis and the index are settings',()=>{
 const w=world({teams:{A:'B2C',B:'B2C'},people:{1:{team:'A',y2025:flat(10000),y2026:flat(10000,11)},2:{team:'B',y2025:flat(10000),y2026:flat(10000,11)}},
  seats:[{key:'A1',team:'A',segment:'B2C',employee:1,rank:'Lead'},{key:'B1',team:'B',segment:'B2C',employee:2,rank:'Junior'}]});
 const r=project(w,{});assert.equal(r.get('A1').prognosis.annual,r.get('A1').forecast.annual,'one seat per branch: its own forecast');
 assert.ok(r.get('A1').prognosis.working[0].includes('(team basis, 1 seats)'));
 const seg=project(w,{productivityBasis:{B2C:'segment'}});assert.ok(seg.get('A1').prognosis.annual>seg.get('B1').prognosis.annual);
 const idx=project(w,{productivityBasis:{B2C:'segment'},seniorityIndex:{Lead:1,Junior:1}});assert.equal(idx.get('A1').prognosis.annual,idx.get('B1').prognosis.annual);
});

test('Prognosis: a promotion uses the new index from its month; a new hire ramps up; a leaver is available only while in the seat',()=>{
 const h=()=>({y2025:flat(10000),y2026:flat(10000,11)});
 const w=world({teams:{T:'B2B'},people:{1:{team:'T',...h()},2:{team:'T',...h()},3:{team:'T',...h()},4:{team:'T',y2026:[...flat(null,10),5000]}},
  seats:[{key:'P',team:'T',segment:'B2B',employee:1,ranks:[...flat('Mid',6),...flat('Senior',6)]},{key:'M',team:'T',segment:'B2B',employee:2},
   {key:'L',team:'T',segment:'B2B',employee:3,leaveYm:ym(2027,6)},{key:'N',team:'T',segment:'B2B',employee:4,hireYm:ym(2026,11)}]});
 const r=project(w,{});
 assert.ok(r.get('P').prognosis.annual>r.get('M').prognosis.annual,'promoted from July');assert.deepEqual(r.get('P').prognosis.flags.map(f=>f.code),['promotion']);
 assert.match(r.get('P').prognosis.working[1],/1\.25 from Jul \(Senior\)/);
 assert.equal(r.get('L').active,6);assert.deepEqual(r.get('L').prognosis.months.slice(6),flat(0n,6));assert.deepEqual(r.get('L').forecast.months.slice(6),flat(0n,6));
 assert.deepEqual(r.get('N').prognosis.flags.map(f=>f.code),['ramp'],'hired Nov 2026: Jan 2027 is month 3 (40%), Feb–Apr 70%');
 assert.deepEqual(codes(r.get('N')),['short2025'],'a new hire with only 2026 history');
});

test('the person changed segment: the seat\'s history is used instead',()=>{
 const w=world({teams:{T:'B2B',C:'B2C'},people:{1:{team:'C',y2025:flat(50000),y2026:flat(50000,11)},2:{team:'T',y2025:flat(10000),y2026:flat(10000,11)}},
  seats:[{key:'S',team:'T',segment:'B2B',employee:1}]});
 w.seatOccupant.set('S',new Map([...Array(12).keys()].map(i=>[ym(2025,i+1),2]).concat([...Array(11).keys()].map(i=>[ym(2026,i+1),2]))));
 const r=project(w,{}).get('S');assert.deepEqual(codes(r),['seatHistory']);assert.equal(r.forecast.annual,120000n,'the seat sold 10,000 a month');
});

test('Planning rules: every coefficient is a checked setting',()=>{
 assert.deepEqual(projectionRules({}).seniorityIndex,DEFAULT_PROJECTION.seniorityIndex);
 assert.throws(()=>projectionRules({blendForecast:0.7,blendPrognosis:0.4}),/add up to 100%/);
 assert.throws(()=>projectionRules({seniorityIndex:{Mid:0}}),/Seniority index for Executive Sales/);
 assert.throws(()=>projectionRules({productivityBasis:{B2C:'store'}}),/team, Senior Manager or segment/);
 assert.throws(()=>projectionRules({growthMin:0.1}),/Lowest growth/);
 assert.equal(projectionRules({ramp1:'0.5'}).ramp1,0.5);
});
