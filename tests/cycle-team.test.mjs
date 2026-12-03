// UX redesign slice 3 (D-86): My Team — the workforce gate as a four-item checklist with the people causing each
// red item, the same list in the gate's refusal, and the plain actions the page uses (new hire, create team, make
// team leader, move a team leader out of the team).
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

let W,S,N={};
const wf=async(s=S.Mohamed)=>(await ok(W.get('workforce',s),'workforce')).channels[0];
const item=(ch,k)=>ch.checklist.find(x=>x.key===k);

test.before(async()=>{W=await cycleWorld();S=W.S;N.b2c=await W.director(42);N.samar=await W.team('MJ-BEN-BC-01');});

test('a clean channel: four green items in the order the page shows them', async()=>{
 const ch=await wf();
 assert.deepEqual(ch.checklist.map(x=>[x.key,x.ok]),[['placed',true],['hires',true],['leaders',true],['once',true]]);
 assert.ok(Array.isArray(ch.warnings));
 assert.equal((await W.get('workforce',S.Samar)).status,403,'My Team is the director\'s');
});

test('new hire and new team through the page\'s actions; months and strength come from the server', async()=>{
 await ok(W.post('workforce/hires',{city:'Benghazi',title:'Showroom seller',parent:N.samar.id,grade:'Senior',joiningDate:'2027-03-15'},S.Mohamed),'hire');
 const h=(await wf()).members.find(m=>m.name==='Showroom seller');
 assert.equal(h.kind,'PLANNED');assert.ok(h.effectiveMonths>0&&h.effectiveMonths<12,'calculated, not typed');assert.ok(Number(h.strengthScore)>0);
 const co=W.cells.find(x=>x.company==='MAJAAL'&&x.channel==='B2C').companyId;
 await ok(W.post('workforce/teams',{name:'Misrata showroom',parent:N.b2c.id,companyId:co},S.Mohamed),'team');
 assert.ok((await wf()).structure.some(n=>n.type==='TEAM'&&n.name==='Misrata showroom'));
});

test('red items name the people causing them, and "My team is ready" returns the same checklist', async()=>{
 const ch=await wf(),hire=ch.members.find(m=>m.name==='Showroom seller'),other=ch.members.find(m=>m.kind==='EXISTING'&&m.parent!==N.samar.id&&m.employee);
 // simulate broken data the page must explain: a hire without a grade, a team led by someone outside it
 await query('UPDATE workforce_member SET grade=NULL WHERE id=$1',[hire.id]);
 const tl=(await query('SELECT responsible_employee_key k FROM org_node WHERE id=$1',[N.samar.id])).rows[0].k;
 await query('UPDATE org_node SET responsible_employee_key=$2 WHERE id=$1',[N.samar.id,other.employee]);
 const bad=await wf();
 assert.deepEqual(bad.checklist.filter(x=>!x.ok).map(x=>x.key),['hires','leaders']);
 assert.deepEqual(item(bad,'hires').members,[hire.id]);assert.deepEqual(item(bad,'hires').items,[{code:'INCOMPLETE_HIRE',name:'Showroom seller'}]);
 assert.deepEqual(item(bad,'leaders').members,[other.id],'the leader who is not in the team');assert.equal(item(bad,'leaders').items[0].code,'TL_NOT_ELIGIBLE');
 const r=await W.post('workforce/complete',{},S.Mohamed);
 assert.equal(r.status,422);assert.deepEqual(r.body.details.checklist.filter(x=>!x.ok).map(x=>x.key),['hires','leaders'],'the gate says the same');
 await query('UPDATE workforce_member SET grade=$2 WHERE id=$1',[hire.id,'Senior']);
 await query('UPDATE org_node SET responsible_employee_key=$2 WHERE id=$1',[N.samar.id,tl]);
 assert.ok((await wf()).checklist.every(x=>x.ok));
});

test('make team leader, then move the team leader out of the team (leader cleared first, like the page)', async()=>{
 let ch=await wf();const team=ch.structure.find(n=>n.id===N.samar.id);
 const leader=ch.members.find(m=>m.parent===team.id&&m.employee===team.teamLeader),mate=ch.members.find(m=>m.parent===team.id&&m.kind==='EXISTING'&&m.employee!==team.teamLeader);
 await ok(W.post(`workforce/team-leader/${team.id}`,{member:mate.id,version:team.version},S.Mohamed),'make team leader');
 ch=await wf();const t2=ch.structure.find(n=>n.id===team.id);assert.equal(t2.teamLeader,mate.employee);
 const m2=ch.members.find(m=>m.id===mate.id);
 assert.equal((await W.post(`workforce/members/${mate.id}`,{parent:N.b2c.id,companyId:mate.companyId,channelId:N.b2c.channelId,version:m2.version},S.Mohamed)).status,422,'not while leading');
 await ok(W.post(`workforce/team-leader/${team.id}`,{member:null,version:t2.version},S.Mohamed),'clear');
 const m3=(await wf()).members.find(m=>m.id===mate.id);
 await ok(W.post(`workforce/members/${mate.id}`,{parent:N.b2c.id,companyId:mate.companyId,channelId:N.b2c.channelId,version:m3.version},S.Mohamed),'move');
 ch=await wf();assert.equal(ch.members.find(m=>m.id===mate.id).parent,N.b2c.id);assert.ok(ch.checklist.every(x=>x.ok));
 assert.ok(leader,'the former leader stays in the team');
 await ok(W.post('workforce/complete',{},S.Mohamed),'my team is ready');
 assert.ok((await wf()).completedAt);
});
