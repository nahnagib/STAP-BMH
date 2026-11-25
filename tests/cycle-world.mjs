// Shared set-up for the planning-cycle tests: the V4 fixture organisation (plan-world), some history, a 2027
// cycle, and helpers that drive it through the API like the browser does.
//   B2B director Mustapha → managers Muhaned (Majaal: MJ-EST-BB, MJ-WST-BB), Marwan (Tika East: TK-EST-BB),
//     Ibrahim (Tika West/Central: TK-WST-BB, TK-CNT-BB)
//   B2C director Mohamed → teams MJ-BEN-BC-01 (TL Samar: Samar, Mohammad), MJ-BEN-BC-05 (Mohamed's own quota),
//     TK-TRI-BC-01 (no TL: Abdurrahman)
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {call,ok,planWorld} from './plan-world.mjs';
export {call,ok};

export async function cycleWorld({launch=true}={}){
 const S=await planWorld();
 const add=(y,m,e,t,v)=>query('INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES($1,$2,$3,$4,$5::numeric,$5::numeric/50)',[y,m,e,t,v]);
 const sellers=[[53,'MJ-EST-BB',30000],[3,'MJ-WST-BB',10000],[37,'TK-EST-BB',20000],[2,'TK-WST-BB',15000],[71,'TK-CNT-BB',8000],[63,'MJ-BEN-BC-01',20000],[7,'TK-TRI-BC-01',6000],[42,'MJ-BEN-BC-05',9000]];
 for(const [e,t,v] of sellers){for(let m=1;m<=12;m++)await add(2025,m,e,t,v);for(let m=1;m<=11;m++)await add(2026,m,e,t,Math.round(v*1.1));}
 await query("UPDATE employee SET hire_date='2026-05-10' WHERE key=47");
 for(const [m,v] of [[5,4000],[6,9000],[7,10000],[8,11000],[9,12000],[10,13000],[11,14000]])await add(2026,m,47,'MJ-BEN-BC-01',v);
 const id=(await ok(call('cycles',{method:'POST',data:{planningYear:2027,historicalCutoffDate:'2026-12-11'},s:S.Admin}),'create')).id;
 const W={S,id};
 W.read=(s=S.Admin)=>ok(call('cycles/'+id,{s}),'read cycle');
 W.version=async()=>(await W.read()).cycle.version;
 W.post=(path,data,s)=>call(`cycles/${id}/${path}`,{method:'POST',data:data??{},s});
 W.get=(path,s)=>call(`cycles/${id}/${path}`,{s});
 await ok(W.post('begin-setup',{version:await W.version()},S.Admin),'begin setup');
 W.cells=(await W.read()).cells;
 W.cell=(co,ch)=>W.cells.find(x=>x.company===co&&x.channel===ch).id;
 W.org=async(s=S.Admin)=>(await W.read(s)).org;
 W.node=async pred=>{const n=(await W.org()).find(pred);assert.ok(n,'node');return n;};
 W.team=key=>W.node(n=>n.team===key);
 W.director=emp=>W.node(n=>n.type==='DIRECTOR'&&n.responsible===emp);
 W.leaf=name=>W.node(n=>n.type==='EMPLOYEE_ASSIGNMENT'&&n.name===name);
 W.references={MAJAAL:{B2B:['500000','100'],B2C:['300000','50']},TIKA:{B2B:['400000','80'],B2C:['100000','40']}};
 W.setReferences=async(refs=W.references,independent=null)=>ok(W.post('references',{version:await W.version(),independent,cells:Object.entries(refs).flatMap(([co,chs])=>Object.entries(chs).map(([ch,[value,asp]])=>({cell:W.cell(co,ch),value,asp})))},S.Admin),'references');
 W.table=(node,cell,s)=>ok(W.get(`scopes/${node}${cell?'?cell='+cell:''}`,s),'table');
 W.allocate=async(node,cell,rows,s,{expect=200}={})=>{const t=await W.table(node,cell,s);const r=await W.post(`scopes/${node}/allocations`,{cell,version:t.scope.version,rows},s);assert.equal(r.status,expect,JSON.stringify(r.body));return r.body;};
 if(launch){
  await W.setReferences();
  await ok(W.post('accept-provisional',{version:await W.version(),comment:'December data arrives after the cutoff'},S.Admin),'accept');
  await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 }
 return W;
}
// Workforce gate for both directors (with one planned hire in Samar's team).
export async function completeWorkforce(W){
 const {S}=W,team=await W.team('MJ-BEN-BC-01');
 await ok(W.post('workforce/hires',{title:'Showroom seller',parent:team.id,grade:'Senior',joiningDate:'2027-03-15'},S.Mohamed),'hire');
 await ok(W.post('workforce/complete',{},S.Mohamed),'complete B2C');
 return ok(W.post('workforce/complete',{},S.Mustapha),'complete B2B');
}
