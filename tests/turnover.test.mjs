import test from 'node:test';
import assert from 'node:assert/strict';
import {applyEvent,diffLines,EventError} from '../lib/turnover.mjs';
import {total} from '../lib/cascade.mjs';

const L=1000n;
// Two teams. Seat A (person 1) and seat B (person 2) in TK-TRI-BC-01; seat C (person 3) in TK-BEN-BC-03.
// Monthly plan 100,000 LYD per seat, except December 200,000 (seasonality), volume at 100 LYD/unit.
function fixture(){
 const lines=[];
 const seat=(seat_key,team_key,employee_key)=>{for(let month=1;month<=12;month++){const lyd=month===12?200000n:100000n;lines.push({year:2026,month,seat_key,team_key,employee_key,assignment_type:'Planned',revenue:lyd*L,volume:Number(lyd)/100});}};
 seat('TK-TRI-BC-01-S1','TK-TRI-BC-01',1);seat('TK-TRI-BC-01-S2','TK-TRI-BC-01',2);seat('TK-BEN-BC-03-S3','TK-BEN-BC-03',3);
 return {lines,seats:new Map([['TK-TRI-BC-01-S1','TK-TRI-BC-01'],['TK-TRI-BC-01-S2','TK-TRI-BC-01'],['TK-BEN-BC-03-S3','TK-BEN-BC-03']]),
  employees:new Map([1,2,3].map(k=>[k,{key:k,name:'P'+k,primary_role:'Salesperson',status:'Active',hire_date:null,leave_date:null}])),
  ranks:[1,2,3].map(k=>({employee_key:k,rank:'Junior',valid_from:'2025-01-01',valid_to:'2099-12-31'}))};
}
const sum=(s,f=()=>true)=>total(s.lines.filter(f).map(l=>l.revenue));
const team=t=>l=>l.team_key===t;
const of=(s,seat,month)=>s.lines.find(l=>l.seat_key===seat&&l.month===month);

test('Resign: later months become vacant at the original plan; totals unchanged',()=>{
 const s0=fixture(),{state:s,teams}=applyEvent(s0,{event_type:'Resign',effective_month:'2026-07',salesperson_keys:[1]});
 assert.equal(of(s,'TK-TRI-BC-01-S1',6).employee_key,1);
 assert.equal(of(s,'TK-TRI-BC-01-S1',7).employee_key,null);assert.equal(of(s,'TK-TRI-BC-01-S1',7).assignment_type,'Vacant');
 assert.equal(of(s,'TK-TRI-BC-01-S1',7).revenue,100000n*L);
 assert.equal(sum(s,team('TK-TRI-BC-01')),sum(s0,team('TK-TRI-BC-01')));
 assert.equal(s.employees.get(1).status,'Left');assert.equal(s.employees.get(1).leave_date,'2026-06-30');
 assert.deepEqual(teams,['TK-TRI-BC-01']);
 assert.equal(s0.lines[6].employee_key,1,'the input state is not changed');
});

test('Replace: the replacement gets the seat\'s original plan; no deficit roll-over',()=>{
 const r=applyEvent(fixture(),{event_type:'Resign',effective_month:'2026-07',salesperson_keys:[1]}).state;
 const {state:s}=applyEvent(r,{event_type:'Replace',effective_month:'2026-09',salesperson_keys:[10],person_name:'New Person',seat_keys:['TK-TRI-BC-01-S1'],new_rank:'Mid'});
 assert.equal(of(s,'TK-TRI-BC-01-S1',8).employee_key,null,'August stays vacant with the team');
 assert.equal(of(s,'TK-TRI-BC-01-S1',9).employee_key,10);assert.equal(of(s,'TK-TRI-BC-01-S1',9).assignment_type,'Replacement');
 assert.equal(sum(s,l=>l.employee_key===10),500000n*L,'Sep–Dec at plan, nothing added from the leaver');
 assert.equal(s.employees.get(10).hire_date,'2026-09-01');
 assert.deepEqual(s.ranks.filter(x=>x.employee_key===10).map(x=>x.rank),['Mid']);
});

test('Replace by ReplacesKey resigns the leaver in the same month',()=>{
 const {state:s}=applyEvent(fixture(),{event_type:'Replace',effective_month:'2026-05',salesperson_keys:[11],person_name:'Joiner',replaces_key:2});
 assert.equal(of(s,'TK-TRI-BC-01-S2',4).employee_key,2);assert.equal(of(s,'TK-TRI-BC-01-S2',5).employee_key,11);
 assert.equal(s.employees.get(2).status,'Left');
 assert.throws(()=>applyEvent(fixture(),{event_type:'Replace',effective_month:'2026-05',salesperson_keys:[11],seat_keys:['TK-TRI-BC-01-S2'],person_name:'X'}),/no vacant months/);
});

test('Transfer: the quota travels with the person; old months stay with the old team',()=>{
 const s0=fixture(),{state:s,teams}=applyEvent(s0,{event_type:'Transfer',effective_month:'2026-10',salesperson_keys:[2],new_team_key:'TK-BEN-BC-03'});
 assert.equal(of(s,'TK-TRI-BC-01-S2',9).team_key,'TK-TRI-BC-01');
 assert.equal(of(s,'TK-BEN-BC-03-S2',10).employee_key,2);assert.equal(of(s,'TK-BEN-BC-03-S2',10).assignment_type,'Transfer-In');
 assert.equal(sum(s),sum(s0),'group total unchanged');
 assert.equal(sum(s,team('TK-BEN-BC-03'))-sum(s0,team('TK-BEN-BC-03')),400000n*L);
 assert.deepEqual(teams.sort(),['TK-BEN-BC-03','TK-TRI-BC-01']);
 const d=diffLines(s0.lines,s.lines);assert.equal(d.delete.length,3);assert.equal(d.insert.length,3);
});

test('Transfer with an annual target: old seat vacant, new seat by seasonality',()=>{
 const s0=fixture(),{state:s}=applyEvent(s0,{event_type:'Transfer',effective_month:'2026-11',salesperson_keys:[2],new_team_key:'TK-BEN-BC-03',annual_target:1300000n*L});
 assert.equal(of(s,'TK-TRI-BC-01-S2',11).assignment_type,'Vacant');
 // Nov+Dec are 100k+200k of a 1,300k-per-seat year: 300/1300 of the annual target
 assert.equal(sum(s,l=>l.seat_key==='TK-BEN-BC-03-S2'),300000n*L);
 assert.equal(of(s,'TK-BEN-BC-03-S2',12).revenue,2n*of(s,'TK-BEN-BC-03-S2',11).revenue);
});

test('NewSeat: vacant or filled, AnnualTarget x seasonality, volume at the team ASP',()=>{
 const {state:v}=applyEvent(fixture(),{event_type:'NewSeat',effective_month:'2026-01',new_team_key:'TK-BEN-BC-03',annual_target:650000n*L});
 assert.equal(sum(v,l=>l.seat_key==='TK-BEN-BC-03-N1'),650000n*L);
 assert.equal(of(v,'TK-BEN-BC-03-N1',1).employee_key,null);assert.equal(of(v,'TK-BEN-BC-03-N1',1).volume,500);
 const {state:f}=applyEvent(v,{event_type:'NewSeat',effective_month:'2026-07',new_team_key:'TK-BEN-BC-03',annual_target:1300000n*L,salesperson_keys:[20],person_name:'Hire',new_rank:'Senior'});
 assert.equal(of(f,'TK-BEN-BC-03-N2',7).employee_key,20);assert.equal(of(f,'TK-BEN-BC-03-N2',7).assignment_type,'NewSeat');
 assert.equal(sum(f,l=>l.seat_key==='TK-BEN-BC-03-N2'),700000n*L);
 assert.throws(()=>applyEvent(fixture(),{event_type:'NewSeat',effective_month:'2026-01',new_team_key:'MJ-XX-01'}),EventError);
});

test('RemovePlaceholder: the placeholder disappears, the plan stays vacant',()=>{
 const s0=fixture(),{state:s}=applyEvent(s0,{event_type:'RemovePlaceholder',effective_month:'2026-01',salesperson_keys:[3]});
 assert.equal(s.employees.has(3),false);assert.equal(s.ranks.some(r=>r.employee_key===3),false);
 assert.equal(sum(s,team('TK-BEN-BC-03')),sum(s0,team('TK-BEN-BC-03')));
 const {state:p}=applyEvent(s0,{event_type:'RemovePlaceholder',effective_month:'2026-06',salesperson_keys:[3]});
 assert.equal(p.employees.has(3),true,'kept while earlier months still name the person');
});

test('RankChange closes the open rank and opens a new one',()=>{
 const {state:s}=applyEvent(fixture(),{event_type:'RankChange',effective_month:'2026-06',salesperson_keys:[1],new_rank:'Senior'});
 assert.deepEqual(s.ranks.filter(r=>r.employee_key===1).map(r=>[r.rank,r.valid_from,r.valid_to]),[['Junior','2025-01-01','2026-05-31'],['Senior','2026-06-01','2099-12-31']]);
 assert.throws(()=>applyEvent(fixture(),{event_type:'RankChange',effective_month:'2026-06',salesperson_keys:[1],new_rank:'Boss'}),/not one of/);
});

test('Handover (rule B): leaver carries the achievement, joiners share the rest; seat total = annual',()=>{
 const s0=fixture();
 const {state:s}=applyEvent(s0,{event_type:'Handover',effective_month:'2026-08',seat_keys:['TK-TRI-BC-01-S1'],replaces_key:1,salesperson_keys:[30,31],person_name:'A;B',leaver_achieved:350000n*L});
 const seat=l=>l.seat_key.startsWith('TK-TRI-BC-01-S1');
 assert.equal(sum(s,seat),1300000n*L);
 assert.equal(sum(s,l=>l.employee_key===1),350000n*L);assert.equal(of(s,'TK-TRI-BC-01-S1',1).revenue,50000n*L);
 assert.equal(sum(s,l=>l.employee_key===30),475000n*L);assert.equal(sum(s,l=>l.employee_key===31),475000n*L);
 const d=of(s,'TK-TRI-BC-01-S1-J31',12).revenue-2n*of(s,'TK-TRI-BC-01-S1-J31',8).revenue;
 assert.ok(d>=-2n&&d<=2n,'joiners follow the seat\'s own plan (within milli rounding)');
 assert.equal(s.employees.get(1).status,'Left');assert.equal(s.employees.get(30).hire_date,'2026-08-01');
 assert.equal(sum(s,team('TK-TRI-BC-01')),sum(s0,team('TK-TRI-BC-01')));
 assert.throws(()=>applyEvent(s0,{event_type:'Handover',effective_month:'2026-08',seat_keys:['TK-TRI-BC-01-S1'],replaces_key:1,salesperson_keys:[30],leaver_achieved:5000000n*L}),/more than/);
});

test('Handover merges extra seats into the first one',()=>{
 const s0=fixture();
 const {state:s}=applyEvent(s0,{event_type:'Handover',effective_month:'2026-08',seat_keys:['TK-TRI-BC-01-S1','TK-TRI-BC-01-S2'],replaces_key:1,salesperson_keys:[30],person_name:'A',leaver_achieved:700000n*L});
 assert.equal(s.lines.some(l=>l.seat_key==='TK-TRI-BC-01-S2'),false);
 assert.equal(sum(s,team('TK-TRI-BC-01')),2600000n*L);
});

test('unknown events and bad months are refused',()=>{
 assert.throws(()=>applyEvent(fixture(),{event_type:'Promote',effective_month:'2026-01',salesperson_keys:[1]}),/Unknown event type/);
 assert.throws(()=>applyEvent(fixture(),{event_type:'Resign',effective_month:'2026-13',salesperson_keys:[1]}),/YYYY-MM/);
 assert.throws(()=>applyEvent(fixture(),{event_type:'Resign',effective_month:'2027-01',salesperson_keys:[1]}),/no target lines/);
});
