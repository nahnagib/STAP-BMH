// UX slice 7 (D-92): the executives' Approve page (company × channel tiles, problems at the level where they are
// made with their owner and path, CCO → CFO → CEO line) and the Admin's Control Tower (stepper step per person,
// problems by owner, the gate with named owners). Happy path through the API: Admin gate → CCO → CFO sends one
// plan back → it reaches the right owner and the approvals above are redone → redo → CEO approves → monthly targets.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {tileText,problemsByOwner,gateReasons,execSteps,problemsOfTile,menuTarget} from '../lib/ux/flow.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,FULL_CHAIN} from './cycle-world.mjs';

let W,S,N={};
const overview=s=>ok(W.get('approve',s),'approve overview');
const tower=(s=S.Admin)=>ok(W.get('tower',s),'tower');
const scope=async id=>(await W.table(id,null,S.Admin)).scope;
const status=async()=>(await W.read()).cycle.status;
const tileOf=(o,co,ch)=>o.tiles.find(x=>x.company===co&&x.channel===ch);

test.before(async()=>{
 W=await cycleWorld({chain:FULL_CHAIN});/* D-141: the three-step chain is the configured switch back */S=W.S;await completeWorkforce(W);
 N.b2b=await W.director(54);N.b2c=await W.director(42);N.samar=await W.team('MJ-BEN-BC-01');
 N.muhaned=await W.node(n=>n.type==='MANAGER'&&n.responsible===53);N.marwan=await W.node(n=>n.type==='MANAGER'&&n.responsible===37);N.ibrahim=await W.node(n=>n.type==='MANAGER'&&n.responsible===34);
 await allocateAll(W);
});

test('server authorization: Approve for the executives and the Admin, the Control Tower for the Admin only', async()=>{
 for(const s of [S.Mohamed,S.Mustapha,S.Samar,S.Muhaned])assert.equal((await W.get('approve',s)).status,403);
 for(const s of [S.CCO,S.CFO,S.CEO,S.Mohamed,S.Samar])assert.equal((await W.get('tower',s)).status,403);
 const o=await overview(S.CCO);
 assert.equal(o.canApprove,false);assert.equal(o.approveReason,'NOT_YOUR_TURN');assert.equal(o.canSendBack,false);
 assert.equal(o.tiles.length,4,'TEKA/MAJAL × B2B/B2C');
});

test('red tile: a gap made in a team is shown on its tile, at the team, with the owner and the path to it', async()=>{
 const cell=W.cell('MAJAAL','B2C'),t=await W.table(N.samar.id,cell,S.Samar),rows=t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT');
 const keep=rows.map(r=>({child:r.id,volume:r.plan.volume}));
 await W.allocate(N.samar.id,cell,keep.map((r,i)=>i?r:{...r,volume:(Number(r.volume)-60).toFixed(2)}),S.Samar);
 const o=await overview(S.CFO),tile=tileOf(o,'MAJAAL','B2C');
 assert.equal(tile.state,'red');assert.equal(tile.direction,'short');assert.equal(Number(tile.amount),60,'60 units short (D-119: the tile checks volume)');
 assert.equal(Number(tile.valueGap),-3000,'worth 3,000 LYD less (information)');
 assert.deepEqual(tileText(tile),{key:'ap.tile.short',amount:tile.amount,n:tile.red});
 const p=problemsOfTile(o.problems,tile).find(x=>x.code==='NOT_RECONCILED');
 assert.ok(p,'the short split is found where it is made');
 assert.equal(p.scope.id,N.samar.id);assert.equal(p.owner.employeeKey,63);assert.ok(p.owner.name,'owner named');
 assert.equal(p.path[0].id,N.b2c.id,'the path starts at the director');
 assert.ok(!o.problems.some(x=>x.code==='EMPLOYEE_TOTAL_MISMATCH'&&x.scope.id===N.b2c.id&&x.cell===cell),'not repeated on the director');
 assert.equal(tileOf(o,'TIKA','B2B').state,'green');
 const g=problemsByOwner(o.problems);assert.ok(g[0].red>0,'red owners first');
 const tw=await tower();
 assert.ok(tw.rows.some(r=>r.node===N.samar.id&&r.problems>0&&r.step),'Samar\'s row: a step and problems');
 assert.equal(tw.canPass,false);assert.equal(gateReasons(tw)[0].code,'NOT_AT_GATE');
 await W.allocate(N.samar.id,cell,keep,S.Samar);   // fixed again
 assert.equal(tileOf(await overview(S.CFO),'MAJAAL','B2C').state,'green');
});

test('happy path: gate → CCO → CFO sends a plan back → right owner, approvals above redone → redo → CEO → monthly targets', async()=>{
 // every level up to the Admin
 await submitLeaderless(W);
 for(const [m,s] of [[N.muhaned,S.Muhaned],[N.marwan,S.Marwan],[N.ibrahim,S.Ibrahim]]){await ok(W.submit(m.id,s),'manager submits');await ok(W.post(`scopes/${m.id}/approve`,{},S.Mustapha),'approve');}
 await ok(W.submit(N.samar.id,S.Samar),'samar');await ok(W.post(`scopes/${N.samar.id}/approve`,{},S.Mohamed),'mohamed approves');
 await ok(W.submit(N.b2b.id,S.Mustapha),'b2b');await ok(W.submit(N.b2c.id,S.Mohamed),'b2c');
 assert.equal(await status(),'ADMIN_REVIEW');
 // Control Tower: everyone done, the gate passes
 let tw=await tower();
 assert.equal(tw.atGate,true);assert.equal(tw.gate.ok,true,JSON.stringify(gateReasons(tw)));assert.equal(tw.canPass,true);
 for(const d of [N.b2b,N.b2c])assert.ok(tw.rows.find(r=>r.node===d.id).holder,'director named');
 assert.ok(tw.rows.filter(r=>r.type==='MANAGER').every(r=>r.status==='APPROVED'));
 await ok(W.post('gate',{idempotencyKey:'s7-gate-1'},S.Admin),'gate');
 // CCO: all green, approve; the line shows who approved and when
 let o=await overview(S.CCO);
 assert.ok(o.tiles.every(x=>x.state==='green'),JSON.stringify(o.tiles));assert.equal(o.canApprove,true);
 assert.equal((await overview(S.CFO)).approveReason,'NOT_YOUR_TURN');
 await ok(W.post('executive/approve',{idempotencyKey:'s7-cco-1'},S.CCO),'cco');
 o=await overview(S.CFO);
 const steps=execSteps(o.executive,o.cycle.status);
 assert.deepEqual(steps.map(x=>x.state),['done','current','todo']);assert.ok(steps[0].by&&steps[0].at,'CCO named with the date');
 assert.equal(o.canApprove,true);assert.equal(o.canSendBack,true);
 // D-114: the CFO returns Majaal B2B (Muhaned's plan is in it) to the Admin with a comment …
 const sc=o.scopes.find(x=>x.id===N.muhaned.id);assert.equal(sc.owner.employeeKey,53);assert.ok(o.returnable.includes(sc.status));
 await ok(W.post('return',{node:sc.id,version:sc.version,comment:'Majaal B2B East: please lower the East team'},S.CFO),'cfo returns to the Admin');
 assert.equal(await status(),'ADMIN_REVIEW');
 o=await overview(S.CEO);assert.notEqual(o.executive[0].status,'APPROVED','the CCO approval does not survive');
 // … and the Admin sends it back to Muhaned, the comment carried over
 tw=await tower();assert.equal(tw.segments.find(s=>s.cell===W.cell('MAJAAL','B2B')).returned.role,'CFO');
 const tsc=tw.scopes.find(x=>x.id===N.muhaned.id);
 await ok(W.post('return',{node:tsc.id,version:tsc.version,comment:'Majaal B2B East: please lower the East team'},S.Admin),'admin sends back');
 assert.equal(await status(),'ORGANIZATIONAL_REVIEW');
 assert.equal((await scope(N.muhaned.id)).status,'RETURNED_FOR_REVISION');
 assert.equal((await scope(N.b2b.id)).status,'IN_PROGRESS','the approval above is redone (D-14)');
 assert.equal((await scope(N.b2c.id)).status,'SUBMITTED','the other channel keeps its approvals');
 const home=await ok(W.get('home',S.Muhaned),'home');
 assert.ok(JSON.stringify(home).includes('please lower the East team'),'the comment reaches Muhaned');
 const pf=await ok(W.get(`scopes/${N.muhaned.id}/preflight`,S.Muhaned),'preflight');
 assert.ok(pf.timeline.some(x=>x.action==='RETURN'||x.action==='INVALIDATE'),'timeline restored on Submit');
 const rv=await ok(W.get(`reviews/${N.muhaned.id}`,S.Mustapha),'review page');
 assert.ok(rv.timeline.some(x=>x.action==='SUBMIT'),'timeline restored on Reviews');
 tw=await tower();assert.equal(tw.rows.find(r=>r.node===N.muhaned.id).status,'RETURNED_FOR_REVISION');
 // redo: Muhaned resubmits, Mustapha approves and resubmits, gate, CCO, CFO, CEO
 await ok(W.submit(N.muhaned.id,S.Muhaned),'resubmit');await ok(W.post(`scopes/${N.muhaned.id}/approve`,{},S.Mustapha),'re-approve');
 await ok(W.submit(N.b2b.id,S.Mustapha),'b2b again');assert.equal(await status(),'ADMIN_REVIEW');
 await ok(W.post('gate',{idempotencyKey:'s7-gate-2'},S.Admin),'gate again');
 await ok(W.post('executive/approve',{idempotencyKey:'s7-cco-2'},S.CCO),'cco');
 await ok(W.post('executive/approve',{idempotencyKey:'s7-cfo-2'},S.CFO),'cfo');
 const f=await ok(W.post('executive/approve',{idempotencyKey:'s7-ceo-2'},S.CEO),'ceo');
 assert.equal(f.status,'FINALIZED');
 assert.ok((await query('SELECT count(*)::int n FROM monthly_target WHERE cycle_id=$1',[W.id])).rows[0].n>0,'monthly targets exist');
 o=await overview(S.CEO);
 assert.deepEqual(execSteps(o.executive,o.cycle.status).map(x=>x.state),['done','done','done']);
 assert.equal(o.canApprove,false);assert.equal(o.approveReason,'FINALIZED');assert.equal(o.canSendBack,false);
});

test('pure helpers: tile words, gate reasons, 3-step line', ()=>{
 assert.equal(menuTarget('approve').tab,'approve');assert.equal(menuTarget('tower').tab,'tower');
 assert.equal(tileText({state:'green',direction:'on',target:'1',red:0}).key,'ap.tile.ok');
 assert.equal(tileText({state:'red',direction:'over',amount:'5',target:'1',red:1}).key,'ap.tile.over');
 assert.equal(tileText({state:'red',direction:'on',target:'1',red:2}).key,'ap.tile.problems');
 assert.equal(tileText({state:'na',target:null}).key,'ap.tile.noTarget');
 assert.equal(tileText({state:'na',target:'5',planned:null}).key,'ap.tile.notSplit');
 const r=gateReasons({atGate:true,gate:{checks:[{code:'A',ok:true},{code:'B',ok:false,items:[{node:'x'}],problems:[{code:'NOT_RECONCILED'}]}]}});
 assert.deepEqual(r.map(x=>[x.code,x.lines.length]),[['B',2]]);
 assert.deepEqual(execSteps([{stage:'CCO',status:'APPROVED'},{stage:'CFO',status:'RETURNED'},{stage:'CEO',status:null}],'ORGANIZATIONAL_REVIEW').map(x=>x.state),['done','returned','todo']);
});
