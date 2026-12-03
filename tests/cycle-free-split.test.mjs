// D-98 (fix-delete-split.md Part 3): a manager or leader may split the target any way they want. The only number
// check that blocks Submit (and the Admin gate, which runs the same validateScopeForSubmission) is
// Σ targets = assigned target per company-channel, within tolerance. Zero targets, everything on one person, empty
// rows (count as 0) and far-from-forecast rows without a reason never block; the amber flag stays as information.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,allocateAll,submitLeaderless,ok} from './cycle-world.mjs';

let W,S,N={};
const M=50_000_000,V=M/50,VT=30_000_000/40;   // D-119: the plan is split in volume — 50M LYD @ 50 = 1,000,000 units; 30M @ 40 = 750,000
const pre=(node,s)=>ok(W.get(`scopes/${node}/preflight`,s),'preflight');
const STATE=['ALREADY_SUBMITTED','STAGE','NOT_OWNER','ACT_AS_FIRST'];
const blockers=async(node,s)=>(await pre(node,s)).blockers.filter(b=>!STATE.includes(b.code));
const scope=async id=>(await W.table(id,null,S.Admin)).scope;
const status=async()=>(await W.read()).cycle.status;
// the 4 rows of the Manager's MAJAL-B2C split (Samar herself, one seller, two planned hires)
let people=[];
const split=async(values,{justification=''}={})=>W.allocate(N.samar.id,N.mj,people.map((p,i)=>({child:p.id,volume:values[i]===undefined?null:values[i],justification})),S.Samar);

test.before(async()=>{
 W=await cycleWorld({launch:false});S=W.S;
 await W.setReferences({...W.references,MAJAAL:{B2B:['500000','100'],B2C:[String(M),'50']},TIKA:{B2B:['400000','80'],B2C:['30000000','40']}});
 await ok(W.post('accept-provisional',{version:await W.version(),comment:'December data arrives after the cutoff'},S.Admin),'accept');
 await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 N.b2c=await W.director(42);N.b2b=await W.director(54);N.samar=await W.team('MJ-BEN-BC-01');
 N.mj=W.cell('MAJAAL','B2C');N.tk=W.cell('TIKA','B2C');
 for(const [title,joiningDate] of [['Showroom seller','2027-03-15'],['Second seller','2027-01-01']])
  await ok(W.post('workforce/hires',{city:'Benghazi',title,parent:N.samar.id,grade:'Senior',joiningDate},S.Mohamed),'hire');
 await ok(W.post('workforce/complete',{},S.Mohamed),'complete B2C');await ok(W.post('workforce/complete',{},S.Mustapha),'complete B2B');
});

test('Director: two cells, one unbalanced → refused naming only that cell, with the exact gap', async()=>{
 const tk=await W.table(N.b2c.id,N.tk,S.Mohamed),mj=await W.table(N.b2c.id,N.mj,S.Mohamed);
 const takers=t=>t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT'||r.hasChildren);
 // TEKA-B2C: everything on one row; MAJAL-B2C: everything on Samar's team but 20,000 units short
 await W.allocate(N.b2c.id,N.tk,takers(tk).map((k,i)=>({child:k.id,volume:i===0?String(VT):'0'})),S.Mohamed);
 await W.allocate(N.b2c.id,N.mj,takers(mj).map(k=>({child:k.id,volume:k.id===N.samar.id?String(V-20_000):'0'})),S.Mohamed);
 const nr=(await blockers(N.b2c.id,S.Mohamed)).filter(b=>b.code==='NOT_RECONCILED');
 assert.deepEqual(nr.map(b=>[b.companyChannel.company,b.companyChannel.channel,b.amount,b.kind]),[['MAJAAL','B2C','20000.000000','SPLIT_SHORT']]);
 assert.match(nr[0].messages.en,/MAJAAL B2C is 20,000 UNIT short/);assert.match(nr[0].messages.ar,/20,000/);
 const r=await W.submit(N.b2c.id,S.Mohamed);assert.equal(r.status,422);
 assert.deepEqual(r.body.details.problems.filter(p=>p.code==='NOT_RECONCILED').map(p=>p.cell),[N.mj]);
 // fixed: all 50M on one team, 0 on the others → the split blocks nothing
 await W.allocate(N.b2c.id,N.mj,takers(mj).map(k=>({child:k.id,volume:k.id===N.samar.id?String(V):'0'})),S.Mohamed);
 assert.deepEqual((await blockers(N.b2c.id,S.Mohamed)).filter(b=>b.code!=='CHILD_NOT_APPROVED'),[],'only the workflow order is left');
 await ok(W.post(`scopes/${N.b2c.id}/send`,{},S.Mohamed),'send to my team');
});

test('Manager, 4 people, 50M: on one, on two, on four → nothing blocks; empty rows count as 0', async()=>{
 const t=await W.table(N.samar.id,N.mj,S.Samar);
 people=t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT');
 assert.equal(people.length,4,'Samar, one seller and two planned hires');assert.equal(Number(t.balance.assigned),V);assert.equal(Number(t.balance.worth.assigned),M);
 for(const [what,values] of [['all on one, 0 on the others',[String(V),'0','0','0']],['two people, the others empty',['500000','500000']],
  ['four people',['200000','300000','400000','100000']],['four people, uneven, with decimals',['250000.25','249999.75','480000','20000']]]){
  await split(values);
  assert.deepEqual(await blockers(N.samar.id,S.Samar),[],what);
 }
});

test('Manager: 49,999,000 or 50,001,000 (outside tolerance) → refused with the gap', async()=>{
 for(const [total,kind,dir] of [[V-1000,'SPLIT_SHORT',/1,000 UNIT short/],[V+1000,'SPLIT_OVER',/1,000 UNIT over/]]){
  await split([String(total),'0','0','0']);
  const b=await blockers(N.samar.id,S.Samar);
  assert.deepEqual(b.map(x=>[x.code,x.kind,x.amount,x.cell]),[['NOT_RECONCILED',kind,'1000.000000',N.mj]]);
  assert.match(b[0].messages.en,dir);
  const r=await W.submit(N.samar.id,S.Samar);assert.equal(r.status,422);
  assert.deepEqual(r.body.details.problems.map(p=>[p.code,p.amount]),[['NOT_RECONCILED','1000.000000']]);
 }
});

test('Manager: 50M on one person, far from forecast, no reason → submits; the flag is kept for the reviewer', async()=>{
 await split([String(V)]);   // the other three rows left empty
 const p=await pre(N.samar.id,S.Samar);
 assert.deepEqual(p.blockers,[]);assert.equal(p.reasonRequired,undefined,'no reason switch any more');
 assert.ok(p.flags.some(f=>f.code==='FAR_FROM_FORECAST'&&f.node===people[0].id),'amber flag as information');
 assert.equal((await query('SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND company_channel_id=$2 AND org_node_id=ANY($3)',[W.id,N.mj,people.slice(1).map(x=>x.id)])).rows[0].n,0,'empty rows are not written as 0');
 await ok(W.submit(N.samar.id,S.Samar),'Manager submits');
 const rv=await ok(W.get(`reviews/${N.samar.id}`,S.Mohamed),'review');
 assert.equal(rv.problems.filter(x=>x.severity==='red').length,0,'nothing red for the reviewer');
 assert.ok(rv.problems.some(x=>x.code==='FAR_FROM_FORECAST'&&x.severity==='amber'),'the reviewer still sees the flag');
 await ok(W.post(`scopes/${N.samar.id}/approve`,{version:rv.scope.version},S.Mohamed),'Director approves');
});

test('the same data passes the Director submit and the Admin gate', async()=>{
 const org=await W.org();
 await allocateAll(W,{only:org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&![N.b2c.id,N.samar.id].includes(n.id)).map(n=>n.id)});
 await submitLeaderless(W);
 for(const k of [53,37,34]){const m=await W.node(n=>n.type==='MANAGER'&&n.responsible===k),s=S[{53:'Muhaned',37:'Marwan',34:'Ibrahim'}[k]];
  await ok(W.submit(m.id,s),'senior manager submits');await ok(W.post(`scopes/${m.id}/approve`,{version:(await scope(m.id)).version},S.Mustapha),'approved');}
 for(const [d,s] of [[N.b2c,S.Mohamed],[N.b2b,S.Mustapha]]){assert.deepEqual(await blockers(d.id,s),[]);await ok(W.submit(d.id,s),'director submits');}
 assert.equal(await status(),'ADMIN_REVIEW');
 const g=await ok(W.get('gate',S.Admin),'gate');
 assert.ok(g.checks.every(c=>c.ok),JSON.stringify(g.checks.filter(c=>!c.ok)));
 const ac=g.checks.find(c=>c.code==='ALLOCATION_COMPLETE');
 assert.ok(people.slice(1).every(p=>ac.info.some(i=>i.node===p.id)),'the empty rows are listed as information (count as 0)');
 await ok(W.post('gate',{idempotencyKey:'free-split-gate'},S.Admin),'Admin gate passed');
 assert.equal(await status(),'PENDING_CCO');
});
