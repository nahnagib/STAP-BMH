// Per-segment approval (split-redesign Part 7, D-112…D-117): a segment = one company-channel. The B2B director submits
// Majaal B2B alone; the Admin opens it, sends it to the CCO while the other segments are still being split; order is
// enforced per segment (the CFO cannot act before the CCO); two segments sit with different executives at once; an
// executive return goes back to the Admin and restarts at the CCO; the CEO finalises one segment and only its
// monthly targets are published; a change below a segment that is with an executive pulls it back after a warning.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {SEGMENT,canTransition,cycleStatusOf} from '../lib/engine/workflow.mjs';
import {en,ar} from '../lib/i18n/messages.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,FULL_CHAIN} from './cycle-world.mjs';

let W,S,N={},C={};
const segs=async(s=S.Admin)=>(await ok(W.get('segments',s),'segments')).segments;
const seg=async(cell,s=S.Admin)=>(await segs(s)).find(x=>x.cell===cell);
const status=async()=>(await W.read()).cycle.status;

test.before(async()=>{
 W=await cycleWorld({chain:FULL_CHAIN});/* D-141: the three-step chain is the configured switch back */S=W.S;await completeWorkforce(W);
 N.b2b=await W.director(54);N.b2c=await W.director(42);N.samar=await W.team('MJ-BEN-BC-01');
 N.muhaned=await W.node(n=>n.type==='MANAGER'&&n.responsible===53);
 C.mjB2B=W.cell('MAJAAL','B2B');C.mjB2C=W.cell('MAJAAL','B2C');C.tkB2B=W.cell('TIKA','B2B');C.tkB2C=W.cell('TIKA','B2C');
 await allocateAll(W);await submitLeaderless(W);
});

test('engine: segment transitions and the plan status as the summary of its segments', ()=>{
 assert.ok(canTransition(SEGMENT,'AT_ADMIN','PENDING_CCO'));assert.ok(!canTransition(SEGMENT,'AT_ADMIN','PENDING_CFO'),'no executive is skipped');
 assert.ok(!canTransition(SEGMENT,'PENDING_CCO','PENDING_CEO'));assert.ok(canTransition(SEGMENT,'PENDING_CFO','AT_ADMIN'),'a return goes to the Admin');
 assert.deepEqual(SEGMENT.FINALIZED,[]);
 assert.equal(cycleStatusOf('ORGANIZATIONAL_REVIEW',['PENDING_CCO','BEING_SPLIT']),'ORGANIZATIONAL_REVIEW');
 assert.equal(cycleStatusOf('ORGANIZATIONAL_REVIEW',['PENDING_CFO','AT_ADMIN']),'ADMIN_REVIEW');
 assert.equal(cycleStatusOf('PENDING_CCO',['PENDING_CFO','FINALIZED']),'PENDING_CFO');
 assert.equal(cycleStatusOf('PENDING_CEO',['FINALIZED','FINALIZED']),'FINALIZED');
});

test('Shaddad\'s case: the B2B director submits Majaal B2B alone — it reaches the Admin, Tika B2B stays with him', async()=>{
 await ok(W.submit(N.muhaned.id,S.Muhaned),'muhaned');await ok(W.post(`scopes/${N.muhaned.id}/approve`,{},S.Mustapha),'approve muhaned');
 const pf=await ok(W.get(`scopes/${N.b2b.id}/preflight`,S.Mustapha),'preflight');
 assert.deepEqual(pf.segments.map(x=>x.cell).sort(),[C.mjB2B,C.tkB2B].sort(),'one checkbox per segment');
 assert.equal(pf.segments.find(x=>x.cell===C.mjB2B).problems.length,0,'Majaal B2B is ready on its own');
 assert.ok(pf.segments.find(x=>x.cell===C.tkB2B).problems.some(p=>p.code==='CHILD_NOT_APPROVED'),'Tika B2B waits for its managers');
 const both=await W.submit(N.b2b.id,S.Mustapha);assert.equal(both.status,422,'both together is refused while Tika B2B is not ready');
 const r=await ok(W.submit(N.b2b.id,S.Mustapha,{cells:[C.mjB2B]}),'submit Majaal B2B alone');
 assert.equal(r.status,'PARTLY_SUBMITTED');assert.deepEqual(r.segments,[C.mjB2B]);
 assert.equal((await seg(C.mjB2B)).status,'AT_ADMIN');assert.equal((await seg(C.tkB2B)).status,'BEING_SPLIT');
 assert.notEqual((await W.table(N.b2b.id,null,S.Admin)).scope.status,'SUBMITTED','the channel plan stays open for Tika B2B');
 assert.equal(await status(),'ORGANIZATIONAL_REVIEW');
});

test('migration 025 carry-over: an Admin approval holding the channel plan\'s hash (scope:<hash>) is checked against that plan', async()=>{
 const {scopeHash}=await import('../lib/cycle/approvals.mjs'),{loadState}=await import('../lib/cycle/allocation.mjs'),{getCycle}=await import('../lib/cycle/store.mjs');
 const c=await getCycle({query},W.id),h=scopeHash(await loadState({query},c),N.b2b.id);
 const set=v=>query("UPDATE approval SET data_hash=$3 WHERE cycle_id=$1 AND company_channel_id=$2 AND stage='ADMIN' AND status='PENDING'",[W.id,C.mjB2B,v]);
 const keep=(await query("SELECT data_hash FROM approval WHERE cycle_id=$1 AND company_channel_id=$2 AND stage='ADMIN' AND status='PENDING'",[W.id,C.mjB2B])).rows[0].data_hash;
 await set('scope:'+h);
 let p=await ok(W.get(`segments/${C.mjB2B}`,S.Admin),'carried over');assert.equal(p.checks.find(k=>k.code==='UNCHANGED').ok,true);assert.equal(p.segment.ready,true);
 await set('scope:0000');
 p=await ok(W.get(`segments/${C.mjB2B}`,S.Admin),'changed since');assert.equal(p.checks.find(k=>k.code==='UNCHANGED').ok,false);assert.equal(p.segment.ready,false);
 await set(keep);
});

test('Admin: a tile opens the segment\'s plan; only the ready segment can be sent; "Send all" sends only the ready ones', async()=>{
 const tw=await ok(W.get('tower',S.Admin),'tower');
 assert.equal(tw.segments.length,4);assert.deepEqual(tw.ready,[C.mjB2B]);
 assert.ok(tw.rows.find(r=>r.node===N.muhaned.id).cells.includes(C.mjB2B),'the people table knows each row\'s segment');
 const p=await ok(W.get(`segments/${C.mjB2B}`,S.Admin),'segment page');
 assert.equal(p.segment.director.id,N.b2b.id);assert.equal(p.segment.canSend,true);assert.equal(p.segment.ready,true);
 assert.ok(p.checks.every(k=>k.ok||k.info),JSON.stringify(p.checks));
 assert.equal(Number(p.segment.target),500000);assert.ok(p.segment.total!==null&&p.segment.difference!==null);
 const sv=await ok(W.get(`split/${N.b2b.id}?cell=${C.mjB2B}`,S.Admin),'split view, one segment');
 assert.deepEqual(sv.cells.map(x=>x.id),[C.mjB2B],'only Majaal B2B');assert.ok(sv.rows.some(r=>r.drill===N.muhaned.id),'drill-down to the senior manager');
 const b2c=await ok(W.get(`segments/${C.mjB2C}`,S.Admin),'Majaal B2C');
 assert.equal(b2c.segment.ready,false);assert.equal(b2c.segment.why.key,'seg.why.waitingOwner');assert.ok(b2c.segment.why.params.name,'the owner is named');
 assert.equal((await W.post('segments/send',{cells:[C.mjB2C]},S.Admin)).status,409,'not with the Admin');
 for(const s of [S.Mustapha,S.Muhaned])assert.equal((await W.get('segments',s)).status,403);
 assert.equal((await W.post('segments/send',{cells:[C.mjB2B]},S.CCO)).status,403,'only the Admin sends');
 const r=await ok(W.post('gate',{idempotencyKey:'seg-sendall-1'},S.Admin),'send all ready');
 assert.deepEqual(r.sent,[C.mjB2B]);
 assert.equal((await seg(C.mjB2B)).status,'PENDING_CCO');assert.equal((await seg(C.mjB2C)).status,'BEING_SPLIT');
 assert.equal(await status(),'ORGANIZATIONAL_REVIEW','the plan follows its least advanced segment');
});

test('executives: order per segment, two segments at different executives, a return goes to the Admin and restarts at the CCO', async()=>{
 const early=await W.post('segments/approve',{cells:[C.mjB2B]},S.CFO);
 assert.equal(early.status,403,'the CFO cannot act before the CCO');assert.match(early.body.error,/CCO approves it first/);
 assert.equal((await W.post('segments/approve',{cells:[C.mjB2B]},S.Admin)).status,403);
 await ok(W.post('segments/approve',{cells:[C.mjB2B]},S.CCO),'CCO');
 assert.equal((await seg(C.mjB2B)).status,'PENDING_CFO');
 // Majaal B2C: the B2C director submits only that segment, the Admin sends it → it waits for the CCO meanwhile
 await ok(W.submit(N.samar.id,S.Samar),'samar');await ok(W.post(`scopes/${N.samar.id}/approve`,{},S.Mohamed),'approve samar');
 await ok(W.submit(N.b2c.id,S.Mohamed,{cells:[C.mjB2C]}),'Majaal B2C alone');
 await ok(W.post('segments/send',{cells:[C.mjB2C]},S.Admin),'send Majaal B2C');
 assert.equal((await seg(C.mjB2C)).status,'PENDING_CCO');assert.equal((await seg(C.mjB2B)).status,'PENDING_CFO','two segments at two executives');
 const cco=await ok(W.get('approve',S.CCO),'CCO approve page');assert.deepEqual(cco.mine,[C.mjB2C]);
 // the CFO returns Majaal B2B: back to the Admin with the comment, every approval redone
 assert.equal((await W.post('segments/return',{cell:C.mjB2B,comment:''},S.CFO)).status,422,'a return needs a comment');
 await ok(W.post('segments/return',{cell:C.mjB2B,comment:'Please check the West team'},S.CFO),'CFO returns');
 const back=await seg(C.mjB2B);
 assert.equal(back.status,'AT_ADMIN');assert.equal(back.returned.role,'CFO');assert.equal(back.returned.comment,'Please check the West team');
 assert.equal(back.executive[0].status,'INVALIDATED','the CCO approval does not survive');
 assert.ok((await query("SELECT 1 FROM notification_outbox WHERE template='segment-returned'")).rowCount,'the Admin is told');
 await ok(W.post('segments/send',{cells:[C.mjB2B]},S.Admin),'resend');
 assert.equal((await seg(C.mjB2B)).status,'PENDING_CCO','a return restarts at the CCO');
});

test('CEO finalises one segment: its monthly targets are published, the other segments are unaffected', async()=>{
 await ok(W.post('segments/approve',{cells:[C.mjB2B]},S.CCO),'CCO');
 await ok(W.post('segments/approve',{cells:[C.mjB2B]},S.CFO),'CFO');
 const f=await ok(W.post('segments/approve',{cells:[C.mjB2B],idempotencyKey:'seg-ceo-1'},S.CEO),'CEO');
 assert.equal(f.finalized[0].cell,C.mjB2B);assert.ok(f.finalized[0].monthlyRows>0);
 assert.equal((await seg(C.mjB2B)).status,'FINALIZED');assert.equal((await seg(C.mjB2C)).status,'PENDING_CCO');
 const cells=(await query('SELECT DISTINCT company_channel_id c FROM monthly_target WHERE cycle_id=$1',[W.id])).rows.map(r=>r.c);
 assert.deepEqual(cells,[C.mjB2B],'only the finalised segment has monthly targets');
 assert.notEqual(await status(),'FINALIZED');
 const mt=await ok(W.get('targets',S.Muhaned),'My Target / Monthly targets');
 assert.equal(mt.finalized,true);assert.equal(mt.partial,true);assert.ok(mt.people.length,'published to the segment\'s people at once');
 // a finalised segment is locked
 {const sv=await ok(W.get('split',S.Mustapha),'split');assert.equal(sv.bars.find(b=>b.cell===C.mjB2B).locked,true,'read-only on the Split screen');assert.equal(sv.bars.find(b=>b.cell!==C.mjB2B).locked,false);}
 const t=await W.table(N.b2b.id,C.mjB2B,S.Mustapha);
 const r=await W.post(`scopes/${N.b2b.id}/allocations`,{cell:C.mjB2B,version:t.scope.version,rows:[{child:N.muhaned.id,value:'1'}]},S.Mustapha);
 assert.equal(r.status,409);assert.equal(r.body.details.code,'SEGMENT_FINALIZED');
 assert.equal((await W.post('segments/approve',{cells:[C.mjB2B]},S.CEO)).status,409);
});

test('a change below a segment that is with an executive: warning first, then the segment is pulled back', async()=>{
 const v=await ok(W.get(`split/${N.b2c.id}`,S.Mohamed),'B2C split');
 const bar=v.bars.find(b=>b.cell===C.mjB2C),rows=v.rows.filter(r=>r.cells[C.mjB2C]?.plan);
 assert.ok(rows.length>=2,'two rows to move money between');
 const [a,b]=rows,vol=r=>Number(r.cells[C.mjB2C].plan.volume);   // the Split screen plans in volume (D-119)
 const cells=[{cell:C.mjB2C,version:bar.version,rows:[{child:a.cells[C.mjB2C].node,volume:(vol(a)-20).toFixed(2)},{child:b.cells[C.mjB2C].node,volume:(vol(b)+20).toFixed(2)}]}];
 const ask=await W.post(`split/${N.b2c.id}/send`,{cells,act:true},S.Mohamed);
 assert.equal(ask.status,409);assert.equal(ask.body.details.code,'CONFIRM_OVERWRITE');
 assert.deepEqual(ask.body.details.segments.map(x=>[x.cell,x.status]),[[C.mjB2C,'PENDING_CCO']],'the warning names the segment and where it is');
 assert.equal((await seg(C.mjB2C)).status,'PENDING_CCO','nothing changed before the answer');
 await ok(W.post(`split/${N.b2c.id}/send`,{cells,act:true,confirm:true},S.Mohamed),'yes, change it');
 assert.equal((await seg(C.mjB2C)).status,'BEING_SPLIT','taken back from the executives');
 assert.ok((await query("SELECT 1 FROM notification_outbox o JOIN role_assignment r ON r.user_id=o.recipient_user_id WHERE o.template='segment-pulled-back' AND r.role='CCO'")).rowCount,'the CCO is told');
 assert.ok((await query("SELECT 1 FROM audit_event WHERE cycle_id=$1 AND action='SEGMENT_STATUS' AND after->>'status'='BEING_SPLIT'",[W.id])).rowCount,'audited');
 assert.equal((await seg(C.mjB2B)).status,'FINALIZED','other segments unaffected');
});

test('every new label exists in English and Arabic', ()=>{
 const keys=Object.keys(en).filter(k=>k.startsWith('seg.'));
 assert.ok(keys.length>50);
 for(const k of keys)assert.ok(ar[k]&&(ar[k]!==en[k]||k==='seg.strip'),'Arabic for '+k);   // seg.strip is the template "{n} {stage}"
});
