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

// chain: the executive approval chain (D-141, default ['CCO']); the tests of the three-step chain pass ['CCO','CFO','CEO'],
// the configured way to bring the CFO and the CEO back.
export const FULL_CHAIN=['CCO','CFO','CEO'];
export async function cycleWorld({launch=true,chain=null,beforeSetup=null,config=null}={}){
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
 // This world's history (2025–2026 only) is built for the §11/§12 method (Category A/B/C), kept behind forecastMethod
 // (D-107); the top-down method is covered by tests/prognosis-*.test.mjs on the golden workbook.
 await ok(W.post('config',{version:await W.version(),config:{forecastMethod:'CATEGORY_ABC',...(chain?{approvalChain:chain}:{}),...(config||{})}},S.Admin),'old forecast method');
 if(beforeSetup)await beforeSetup(S);   // SPLIT_CLEANUP Part 4: e.g. load the Reports-to structure first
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
 // Submit like the page does: with the scope, plan and reference versions it was built on (D-83 rule 6).
 W.submit=async(node,s,extra={})=>{const t=await W.table(node,null,S.Admin);return W.post(`scopes/${node}/submit`,{version:t.scope?.version,planVersion:t.cycle.planVersion,referenceVersion:t.cycle.referenceVersion,...extra},s);};
 // D-88: a row far from its forecast needs a reason before Submit — the test user writes one unless the test says otherwise
 W.allocate=async(node,cell,rows,s,{expect=200}={})=>{const t=await W.table(node,cell,s);const r=await W.post(`scopes/${node}/allocations`,{cell,version:t.scope?.version??1,rows:rows.map(x=>x.justification===undefined?{...x,justification:'Test reason'}:x)},s);assert.equal(r.status,expect,JSON.stringify(r.body));return r.body;};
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
 await ok(W.post('workforce/hires',{city:'Benghazi',title:'Showroom seller',parent:team.id,grade:'Senior',joiningDate:'2027-03-15'},S.Mohamed),'hire');
 await ok(W.post('workforce/complete',{},S.Mohamed),'complete B2C');
 return ok(W.post('workforce/complete',{},S.Mustapha),'complete B2B');
}
// Sessions by employee key (the owners in the fixture).
export const OWNER={54:'Mustapha',42:'Mohamed',53:'Muhaned',37:'Marwan',34:'Ibrahim',63:'Samar'};
// D-76: a level without a manager / Team Leader is submitted on its own by the superior acting for it (it is approved
// with that submission). allocateAll has already started acting for those levels.
export async function submitLeaderless(W){
 const {S}=W,org=await W.org(),byId=new Map(org.map(n=>[n.id,n]));
 const ownerOf=n=>{let x=byId.get(n.parent);while(x&&!x.responsible)x=byId.get(x.parent);return x?S[OWNER[x.responsible]]:null;};
 const depth=n=>{let d=0,x=n;while(x.parent){d++;x=byId.get(x.parent);}return d;};   // D-83: deepest first (children before parent)
 for(const t of org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.type!=='DIRECTOR'&&!n.responsible&&org.some(x=>x.parent===n.id)).sort((a,b)=>depth(b)-depth(a))){
  const tb=await W.table(t.id,null,S.Admin);if(['SUBMITTED','APPROVED'].includes(tb.scope?.status))continue;
  await ok(W.submit(t.id,ownerOf(t)),'leaderless level '+t.name);
 }
}
// Allocate every scope top-down, splitting each assigned target VOLUME equally (D-119, to 0.01 unit) across the children that
// have workforce in the cell. `adjust(nodeName, rows)` may change a split before it is saved.
export async function allocateAll(W,{only=null}={}){
 const {S}=W,org=await W.org(),byId=new Map(org.map(n=>[n.id,n]));
 const ownerOf=n=>{let x=n;while(x&&!x.responsible)x=byId.get(x.parent);return x?S[OWNER[x.responsible]]:null;};
 const order=[];const walk=id=>{const n=byId.get(id);order.push(n);for(const k of org.filter(x=>x.parent===id))walk(k.id);};
 for(const d of org.filter(n=>n.type==='DIRECTOR'))walk(d.id);
 for(const n of order.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&org.some(x=>x.parent===n.id))){
  if(only&&!only.includes(n.id))continue;
  const s=ownerOf(n),first=await W.table(n.id,null,s);
  for(const cell of first.cells){
   let t=await W.table(n.id,cell.id,s);
   if(!t.editable&&t.node.slot?.canAct&&!t.node.slot.acting){await ok(W.post(`scopes/${n.id}/acting`,{action:'start'},s),'act');t=await W.table(n.id,cell.id,s);}   // empty level: act for it (D-73)
   if(!t.balance?.assigned||!t.editable)continue;
   const kids=t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT'||r.hasChildren);if(!kids.length)continue;
   const cents=BigInt(Math.round(Number(t.balance.assigned)*100)),base=cents/BigInt(kids.length);
   const rows=kids.map((k,i)=>({child:k.id,volume:((i===kids.length-1?cents-base*BigInt(kids.length-1):base)/100n).toString()+'.'+String((i===kids.length-1?cents-base*BigInt(kids.length-1):base)%100n).padStart(2,'0'),justification:'Test split'}));
   await W.allocate(n.id,cell.id,rows,s);
  }
 }
 return order;
}
