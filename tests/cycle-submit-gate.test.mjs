// UX redesign Part A (D-83): nobody can submit a plan that isn't ready. One shared check
// (validateScopeForSubmission) at every level and at the Admin gate; no work before the target is published;
// children before parent; reference changes send the director back; stale screens cannot submit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok} from './cycle-world.mjs';

let W,S,N={};
// Equal split of a VOLUME `total` (to 0.01 unit, D-119) over the rows that take a target, like allocateAll.
// MAJAAL B2C 70,000,000 LYD @ 50 = 1,400,000 units; TIKA B2C 30,000,000 @ 40 = 750,000 units.
const equal=(total,kids)=>{const cents=BigInt(Math.round(Number(total)*100)),base=cents/BigInt(kids.length);
 return kids.map((k,i)=>{const v=i===kids.length-1?cents-base*BigInt(kids.length-1):base;return {child:k.id,volume:`${v/100n}.${String(v%100n).padStart(2,'0')}`};});};
const takers=t=>t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT'||r.hasChildren);
const codes=r=>(r.body?.details?.problems||[]).map(p=>p.code);

test.before(async()=>{
 W=await cycleWorld({launch:false});S=W.S;
 await W.setReferences({...W.references,MAJAAL:{B2B:['500000','100'],B2C:['70000000','50']},TIKA:{B2B:['400000','80'],B2C:['30000000','40']}});
 N.b2c=await W.director(42);N.b2b=await W.director(54);N.samar=await W.team('MJ-BEN-BC-01');
 N.muhaned=await W.node(n=>n.type==='MANAGER'&&n.responsible===53);
});

test('rule 1: before the reference is frozen the Director sees "not published" and cannot open, change or submit', async()=>{
 const sum=await ok(W.get('',S.Mohamed),'summary');assert.equal(sum.cycle.targetPublished,false);
 for(const r of [await W.get(`scopes/${N.b2c.id}`,S.Mohamed),await W.get('scopes',S.Mohamed),await W.get('workforce',S.Mohamed),
  await W.post(`scopes/${N.b2c.id}/submit`,{planVersion:1,referenceVersion:1},S.Mohamed)]){
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.details.code,'TARGET_NOT_PUBLISHED');
  assert.match(r.body.details.problems[0].messages.en,/hasn't been published yet/);assert.ok(r.body.details.problems[0].messages.ar);
 }
 assert.equal((await W.get(`scopes/${N.b2c.id}`,S.Admin)).status,200,'the Admin is not locked out');
 await ok(W.post('accept-provisional',{version:await W.version(),comment:'December data arrives after the cutoff'},S.Admin),'accept');
 await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 assert.equal((await ok(W.get('',S.Mohamed),'summary')).cycle.targetPublished,true);
 await ok(W.get(`scopes/${N.b2c.id}`,S.Mohamed),'open after launch');
 await completeWorkforce(W);
});

test('the exact case: TEKA-B2C reconciles, MAJAL-B2C is 600,000 units (30,000,000 LYD) short → the Director cannot submit', async()=>{
 const tk=W.cell('TIKA','B2C'),mj=W.cell('MAJAAL','B2C');
 await W.allocate(N.b2c.id,tk,equal('750000',takers(await W.table(N.b2c.id,tk,S.Mohamed))),S.Mohamed);
 await W.allocate(N.b2c.id,mj,equal('800000',takers(await W.table(N.b2c.id,mj,S.Mohamed))),S.Mohamed);
 const org=await W.org();
 await allocateAll(W,{only:org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.id!==N.b2c.id).map(n=>n.id)});
 await submitLeaderless(W);
 await ok(W.submit(N.samar.id,S.Samar),'Samar submits');await ok(W.post(`scopes/${N.samar.id}/approve`,{},S.Mohamed),'approved');
 const r=await W.submit(N.b2c.id,S.Mohamed);
 assert.equal(r.status,422);
 const p=r.body.details.problems;
 assert.deepEqual(p.map(x=>[x.code,x.companyChannel?.company,x.companyChannel?.channel]),[['NOT_RECONCILED','MAJAAL','B2C']],'only MAJAL-B2C; TEKA-B2C is fine');
 assert.equal(p[0].expected,'1400000.000000');assert.equal(p[0].actual,'800000.000000');assert.equal(p[0].difference,'-600000.000000');
 assert.equal(p[0].scope.id,N.b2c.id);assert.equal(p[0].unit,'UNIT');
 assert.match(p[0].messages.en,/MAJAAL B2C is 600,000 UNIT short \(800,000 of 1,400,000 split\)/);
 assert.match(p[0].messages.ar,/600,000/);
 // the same list is on the page before Submit
 assert.deepEqual((await W.table(N.b2c.id,mj,S.Mohamed)).submit.blockers.map(b=>b.code),['NOT_RECONCILED']);
});

test('the Admin gate and the director submit return identical problem codes for the same data', async()=>{
 const pre=(await W.table(N.b2c.id,null,S.Mohamed)).submit.blockers.map(b=>b.code+'|'+(b.companyChannel?.id||'')).sort();
 const {gateChecks}=await import('../lib/cycle/approvals.mjs'),{loadState}=await import('../lib/cycle/allocation.mjs'),{getCycle}=await import('../lib/cycle/store.mjs');
 const c=await getCycle({query},W.id),g=await gateChecks({query},c,await loadState({query},c));
 const atGate=g.problems.filter(p=>p.scope.id===N.b2c.id).map(p=>p.code+'|'+(p.companyChannel?.id||'')).sort();
 assert.deepEqual(atGate,pre);
 assert.equal(g.checks.find(x=>x.code==='RECONCILIATION').ok,false);
 assert.equal(g.problems.find(p=>p.scope.id===N.b2c.id).owner.name,N.b2c.name,'the owner is named');
});

test('a split that is short at the people level blocks even when the Director split balances (canonical employee rows)', async()=>{
 const tk=W.cell('TIKA','B2C'),tri=await W.team('TK-TRI-BC-01');
 // Admin-side direct change of one person's target (simulates a stored subtotal that no longer matches its rows)
 const leaf=(await W.org()).find(n=>n.parent===tri.id&&n.type==='EMPLOYEE_ASSIGNMENT');
 await query("UPDATE allocation SET volume=volume-1000,value=value-40000 WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3",[W.id,leaf.id,tk]);
 const b=(await W.table(N.b2c.id,tk,S.Mohamed)).submit.blockers.filter(x=>x.companyChannel?.id===tk);
 assert.deepEqual(b.map(x=>[x.code,x.direction,x.amount]),[['EMPLOYEE_TOTAL_MISMATCH','UNDER','1000.000000']]);
 await query("UPDATE allocation SET volume=volume+1000,value=value+40000 WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3",[W.id,leaf.id,tk]);
});

test('manager and team leader cannot submit an unbalanced team; a parent waits for every child', async()=>{
 const mb=W.cell('MAJAAL','B2B'),t=await W.table(N.muhaned.id,mb,S.Muhaned),rows=takers(t);
 await W.allocate(N.muhaned.id,mb,equal(String(Number(t.balance.assigned)-500),rows),S.Muhaned);
 let r=await W.submit(N.muhaned.id,S.Muhaned);assert.equal(r.status,422);
 assert.ok(r.body.details.problems.some(p=>p.code==='NOT_RECONCILED'&&p.direction==='UNDER'&&p.amount==='500.000000'));
 // Samar's team: return it, unbalance it, try to submit
 await ok(W.post('return',{node:N.samar.id,comment:'Please re-check'},S.Mohamed),'returned');
 const sc=W.cell('MAJAAL','B2C'),st=await W.table(N.samar.id,sc,S.Samar);
 await W.allocate(N.samar.id,sc,equal(String(Number(st.balance.assigned)+250),takers(st)),S.Samar);
 r=await W.submit(N.samar.id,S.Samar);assert.equal(r.status,422);
 assert.ok(r.body.details.problems.some(p=>p.code==='NOT_RECONCILED'&&p.direction==='OVER'));
 // the Director now waits for Samar's team
 r=await W.submit(N.b2c.id,S.Mohamed);assert.ok(codes(r).includes('CHILD_NOT_APPROVED'));
 const child=r.body.details.problems.find(p=>p.code==='CHILD_NOT_APPROVED');assert.equal(child.child.id,N.samar.id);
 // fix both
 await W.allocate(N.samar.id,sc,equal(st.balance.assigned,takers(st)),S.Samar);
 await ok(W.submit(N.samar.id,S.Samar),'Samar resubmits');await ok(W.post(`scopes/${N.samar.id}/approve`,{},S.Mohamed),'approved again');
 await W.allocate(N.muhaned.id,mb,equal(t.balance.assigned,rows),S.Muhaned);
});

test('a stale screen (old plan or reference version) cannot submit', async()=>{
 const t=await W.table(N.b2c.id,null,S.Admin);
 for(const v of [{planVersion:t.cycle.planVersion-1,referenceVersion:t.cycle.referenceVersion},{planVersion:t.cycle.planVersion,referenceVersion:t.cycle.referenceVersion+1},{}]){
  const r=await W.post(`scopes/${N.b2c.id}/submit`,{version:t.scope.version,...v},S.Mohamed);
  assert.equal(r.status,409);assert.deepEqual(codes(r),['STALE_VERSION']);
 }
});

test('a reference change after submission returns the director with a system comment and invalidates the approvals above', async()=>{
 const mj=W.cell('MAJAAL','B2C');
 // fix the 30,000,000 gap and submit the B2C plan
 await W.allocate(N.b2c.id,mj,equal('1400000',takers(await W.table(N.b2c.id,mj,S.Mohamed))),S.Mohamed);
 const org=await W.org(),b2cIds=new Set();const walk=id=>{b2cIds.add(id);for(const k of org.filter(x=>x.parent===id))walk(k.id);};walk(N.b2c.id);
 // the teams' targets went up: they re-split and resubmit, then the Director submits
 await allocateAll(W,{only:org.filter(n=>b2cIds.has(n.id)&&n.type!=='EMPLOYEE_ASSIGNMENT'&&n.id!==N.b2c.id).map(n=>n.id)});
 await submitLeaderless(W);
 if((await W.table(N.samar.id,null,S.Admin)).scope.status!=='APPROVED'){await ok(W.submit(N.samar.id,S.Samar),'Samar');await ok(W.post(`scopes/${N.samar.id}/approve`,{},S.Mohamed),'approve');}
 await ok(W.submit(N.b2c.id,S.Mohamed),'B2C submitted');
 const before=await W.table(N.b2c.id,null,S.Admin);assert.equal(before.scope.status,'SUBMITTED');
 const refBefore=before.cycle.referenceVersion;
 // the Admin changes MAJAAL-B2C
 await W.setReferences({...W.references,MAJAAL:{B2B:['500000','100'],B2C:['75000000','50']},TIKA:{B2B:['400000','80'],B2C:['30000000','40']}});
 const after=await W.table(N.b2c.id,mj,S.Mohamed);
 assert.equal(after.cycle.referenceVersion,refBefore+1,'a new reference version');
 assert.equal(after.scope.status,'RETURNED_FOR_REVISION');
 assert.equal(after.balance.assigned,'1500000.000000','the director target follows the reference (75,000,000 @ 50)');assert.equal(after.balance.worth.assigned,'75000000.000000');
 const rr=(await query("SELECT comment,requested_role FROM revision_request WHERE cycle_id=$1 AND org_node_id=$2 AND status='OPEN'",[W.id,N.b2c.id])).rows;
 assert.deepEqual(rr.map(x=>x.requested_role),['System']);assert.match(rr[0].comment,/Reference target for MAJAAL-B2C changed from 70,000,000 to 75,000,000/);
 const live=(await query("SELECT count(*)::int n FROM approval WHERE cycle_id=$1 AND org_node_id=$2 AND status IN ('PENDING','APPROVED')",[W.id,N.b2c.id])).rows[0].n;
 assert.equal(live,0,'the pending approval above the director is invalidated');
 const frozen=(await query('SELECT bool_and(frozen) f,count(*)::int n FROM reference_target WHERE cycle_id=$1 AND version=$2',[W.id,refBefore+1])).rows[0];
 assert.equal(frozen.f,true);assert.equal(frozen.n,4);
 assert.equal((await query('SELECT count(*)::int n FROM reference_target WHERE cycle_id=$1 AND version=$2',[W.id,refBefore])).rows[0].n,4,'the old version is kept');
 // the screen opened before the change cannot submit
 const r=await W.post(`scopes/${N.b2c.id}/submit`,{version:after.scope.version,planVersion:before.cycle.planVersion,referenceVersion:refBefore},S.Mohamed);
 assert.deepEqual(codes(r),['STALE_VERSION']);
});

test('D-83 / D-98: an empty target counts as 0 and does not block, an explicit 0 is allowed; a hire with no eligible month gets 0 automatically and never blocks', async()=>{
 const X=await cycleWorld(),T=X.S;await completeWorkforce(X);
 const team=await X.team('MJ-BEN-BC-01'),dir=await X.director(42),mc=X.cell('MAJAAL','B2C');
 // the planned hire of Samar's team now joins too late to work any month (probation 3)
 const hire=(await query("SELECT id FROM workforce_member WHERE cycle_id=$1 AND kind='PLANNED'",[X.id])).rows[0];
 await query("UPDATE workforce_member SET expected_joining_date='2027-11-20' WHERE id=$1",[hire.id]);
 await allocateAll(X,{only:[dir.id]});
 let t=await X.table(team.id,mc,T.Samar);
 const people=t.rows.filter(r=>r.member?.kind==='EXISTING'),hireRow=t.rows.find(r=>r.member?.id===hire.id);
 assert.ok(people.length>=2&&hireRow,'two people and the hire');
 // first person takes the whole target, the second an explicit 0, the hire is left empty → 0 automatically
 const save=await X.allocate(team.id,mc,[{child:people[0].id,volume:t.balance.assigned},...people.slice(1).map(p=>({child:p.id,volume:'0'})),{child:hireRow.id,volume:null}],T.Samar);
 assert.deepEqual(save.zeroed.map(z=>z.child),[hireRow.id],'the response says which hire got 0');
 const stored=(await query('SELECT value::text v FROM allocation WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3',[X.id,hireRow.id,mc])).rows[0];
 assert.equal(stored.v,'0.000000','the hire gets 0 automatically');
 t=await X.table(team.id,mc,T.Samar);
 assert.deepEqual(t.submit.blockers,[],'explicit 0 and the no-month hire never block');
 // a value typed for the hire is still stored as 0
 await X.allocate(team.id,mc,[{child:hireRow.id,volume:'100'}],T.Samar);
 assert.equal((await query('SELECT value::text v FROM allocation WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3',[X.id,hireRow.id,mc])).rows[0].v,'0.000000');
 // clearing the second person's target (empty, not 0): no blocker (D-98), a flag says it counts as 0, nothing is written
 await X.allocate(team.id,mc,[{child:people[1].id,volume:null}],T.Samar);
 t=await X.table(team.id,mc,T.Samar);
 assert.deepEqual(t.submit.blockers,[],'an empty row does not block');
 assert.ok(t.submit.flags.some(f=>f.code==='NO_PLAN_FOR_CHILD'&&f.node===people[1].id),'flagged: counts as 0');
 assert.equal((await query('SELECT count(*)::int n FROM allocation WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3',[X.id,people[1].id,mc])).rows[0].n,0,'no 0 written');
 await ok(X.submit(team.id,T.Samar),'submits with an empty row');
});
