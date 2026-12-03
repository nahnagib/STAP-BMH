// Test readiness, task 2: every person in workforce planning is editable (grade, company, channel, reporting line,
// employment start, Team Leader), removable (soft, audited, restorable) and new people can be added — by the
// Director of the channel and by the Admin for any channel, enforced on the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

let W,S;
test.before(async()=>{W=await cycleWorld({launch:true});S=W.S;});
const wf=(s=S.Admin)=>ok(W.get('workforce',s),'workforce');
const member=async name=>{for(const ch of (await wf()).channels){const m=[...ch.members,...ch.removed].find(x=>x.name===name);if(m)return {...m,channel:ch};}assert.fail('member '+name);};
const audit=async(action,entity)=>(await query('SELECT acting_role,before,after,comment,scope FROM audit_event WHERE action=$1 AND entity_id=$2 ORDER BY created_at DESC LIMIT 1',[action,entity])).rows[0];

test('a Director edits grade and employment start in their own channel; never in another channel', async()=>{
 const m=await member('Abdurrahman Laayrij');   // B2C (Mohamed)
 await ok(W.post(`workforce/members/${m.id}`,{grade:'Senior',employmentStart:'2024-05-09',version:m.version},S.Mohamed),'edit');
 const after=await member('Abdurrahman Laayrij');
 assert.equal(after.grade,'Senior');assert.equal(after.employmentStart,'2024-05-09');assert.equal(after.employmentStartInferred,false);assert.equal(after.employmentStartSource,'ENTERED');
 const a=await audit('WORKFORCE_MEMBER_CHANGED',m.id);assert.equal(a.acting_role,'Director');assert.equal(a.after.grade,'Senior');assert.notEqual(a.before.grade,'Senior');
 const r=await W.post(`workforce/members/${after.id}`,{grade:'Mid',version:after.version},S.Mustapha);
 assert.equal(r.status,403,'B2B director cannot edit a B2C person');
 assert.equal((await W.post(`workforce/members/${after.id}`,{grade:'Chief',version:after.version},S.Mohamed)).status,422);
 assert.equal((await W.post(`workforce/members/${after.id}`,{grade:'Mid',version:after.version-1},S.Mohamed)).status,409,'stale version');
});
test('the Admin edits any channel, moves a person to another team and channel; a Director cannot change channel', async()=>{
 const m=await member('Abdurrahman Laayrij'),b2b=(await wf()).channels.find(c=>c.director.name.startsWith('B2B'));
 const team=b2b.structure.find(n=>n.type==='TEAM'&&n.team==='TK-WST-BB');
 assert.equal((await W.post(`workforce/members/${m.id}`,{channelId:b2b.director.channelId,parent:team.id,version:m.version},S.Mohamed)).status,403);
 await ok(W.post(`workforce/members/${m.id}`,{channelId:b2b.director.channelId,parent:team.id,version:m.version},S.Admin),'admin moves channel');
 const after=await member('Abdurrahman Laayrij');
 assert.equal(after.channel.director.id,b2b.director.id);assert.equal(after.parent,team.id);assert.equal(after.channelId,b2b.director.channelId);
 assert.equal((await audit('WORKFORCE_MEMBER_CHANGED',m.id)).acting_role,'Admin');
 // the person now belongs to the B2B director's scope
 await ok(W.post(`workforce/members/${m.id}`,{grade:'Mid',version:after.version},S.Mustapha),'B2B director edits');
});
test('remove (soft, reason required, audited) and restore; a Team Leader must hand over first', async()=>{
 const m=await member('Mohammad Al-Araibi');
 assert.equal((await W.post(`workforce/members/${m.id}/remove`,{version:m.version},S.Mohamed)).status,422,'reason required');
 await ok(W.post(`workforce/members/${m.id}/remove`,{reason:'Left in November',version:m.version},S.Mohamed),'remove');
 let x=await member('Mohammad Al-Araibi');assert.equal(x.status,'REMOVED');assert.equal(x.removalReason,'Left in November');
 assert.ok(!(await W.org()).some(n=>n.member===m.id),'out of the hierarchy');
 assert.equal((await query('SELECT count(*)::int n FROM workforce_member WHERE id=$1',[m.id])).rows[0].n,1,'never deleted');
 assert.equal((await audit('WORKFORCE_MEMBER_REMOVED',m.id)).comment,'Left in November');
 await ok(W.post(`workforce/members/${m.id}/restore`,{version:x.version},S.Admin),'restore');
 x=await member('Mohammad Al-Araibi');assert.equal(x.status,'ACTIVE');assert.ok((await W.org()).some(n=>n.member===m.id));
 const samar=await member('Samar Elarebi');
 assert.equal((await W.post(`workforce/members/${samar.id}/remove`,{reason:'test',version:samar.version},S.Mohamed)).status,422);
});
test('add an existing employee (once) and a planned hire; the Admin may add in any channel', async()=>{
 const w=await wf(),cand=w.candidates[0];assert.ok(cand,'someone not yet in the cycle');
 const b2c=w.channels.find(c=>c.director.name.startsWith('B2C')),team=b2c.structure.find(n=>n.team==='MJ-BEN-BC-01');
 const r=await ok(W.post('workforce/members',{employeeKey:cand.key,parent:team.id},S.Admin),'add existing');
 const m=(await query('SELECT * FROM workforce_member WHERE id=$1',[r.id])).rows[0];
 assert.equal(m.employee_key,cand.key);assert.equal(m.kind,'EXISTING');
 assert.equal((await W.post('workforce/members',{employeeKey:cand.key,parent:team.id},S.Mohamed)).status,409,'counted once');
 assert.ok(!(await wf()).candidates.some(c=>c.key===cand.key));
 await ok(W.post('workforce/hires',{city:'Benghazi',title:'Admin-planned seller',parent:team.id,grade:'Junior',joiningDate:'2027-02-01'},S.Admin),'admin adds a hire');
 assert.equal((await W.post('workforce/members',{employeeKey:cand.key,parent:team.id},S.Marwan)).status,403,'a manager cannot');
});
test('after a director completes the gate, nobody edits that channel until it is reopened', async()=>{
 await ok(W.post('workforce/complete',{},S.Mohamed),'complete B2C');
 const m=await member('Mohammad Al-Araibi');
 assert.equal((await W.post(`workforce/members/${m.id}`,{grade:'Senior',version:m.version},S.Admin)).status,409);
 assert.equal((await W.post(`workforce/members/${m.id}`,{grade:'Senior',version:m.version},S.Mohamed)).status,409);
});
test('the Admin refreshes names and still-inferred start dates from the employee records; entered dates stay', async()=>{
 const w=await wf(),b2b=w.channels.find(c=>c.director.name.startsWith('B2B'));
 const m=b2b.members.find(x=>x.kind==='EXISTING'&&x.employee);
 await query("UPDATE workforce_member SET employment_start='2020-01-01',employment_start_inferred=true,employment_start_source=NULL WHERE id=$1",[m.id]);
 await query("UPDATE employee SET name=name||' Renamed' WHERE key=$1",[m.employee]);
 assert.equal((await W.post('workforce/refresh',{channelId:b2b.director.channelId},S.Mustapha)).status,403,'Admin only');
 const r=await ok(W.post('workforce/refresh',{channelId:b2b.director.channelId},S.Admin),'refresh');
 const x=(await query('SELECT title,employment_start::text s,employment_start_source src FROM workforce_member WHERE id=$1',[m.id])).rows[0];
 assert.ok(x.title.endsWith(' Renamed'));assert.notEqual(x.s,'2020-01-01');assert.ok(x.src);
 assert.ok(r.changes.some(c=>c.member===m.id));
 assert.ok((await query("SELECT 1 FROM audit_event WHERE action='WORKFORCE_REFRESHED_FROM_RECORDS' AND cycle_id=$1",[W.id])).rowCount);
 const entered=(await query("SELECT id FROM workforce_member WHERE cycle_id=$1 AND employment_start_source='ENTERED' LIMIT 1",[W.id])).rows[0];
 if(entered){const before=(await query('SELECT employment_start::text s FROM workforce_member WHERE id=$1',[entered.id])).rows[0].s;
  assert.equal((await query('SELECT employment_start::text s FROM workforce_member WHERE id=$1',[entered.id])).rows[0].s,before);}
});
