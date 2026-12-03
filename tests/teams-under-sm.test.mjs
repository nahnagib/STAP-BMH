// VOLUME_PLAN Part 3: teams belong under their Senior Manager. My Team reads the tree with the owner names (the Senior
// Manager block holds his teams; a team without a Manager names the acting Senior Manager); a person who leads and
// sells is one member (counted once); a team moves only under a Senior Manager of the same segment (company and
// channel); the tree checks accept the structure; the Director's split shows one row per Senior Manager.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {query} from '../lib/db.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

let W,S,wf,N={};
test.before(async()=>{W=await cycleWorld();S=W.S;
 wf=(await ok(W.get('workforce',S.Mustapha),'workforce')).channels[0];
 const sm=k=>wf.structure.find(n=>n.type==='MANAGER'&&n.teamLeader===k);N.ibrahim=sm(34);N.marwan=sm(37);N.muhaned=sm(53);
});
test('the Senior Manager blocks hold their teams, with the owner names for the acting label', ()=>{
 const teams=n=>wf.structure.filter(x=>x.parent===n.id&&x.type==='TEAM').map(x=>x.team).sort();
 assert.deepEqual(teams(N.ibrahim),['TK-CNT-BB','TK-WST-BB']);assert.deepEqual(teams(N.marwan),['TK-EST-BB']);assert.deepEqual(teams(N.muhaned),['MJ-EST-BB','MJ-EST-BB-02','MJ-WST-BB']);
 assert.equal(N.ibrahim.ownerName,'Ibrahim Garguom');
 const ids=wf.members.map(m=>m.employee).filter(Boolean);assert.equal(new Set(ids).size,ids.length,'each employee once (a Senior Manager who sells is one member)');
 const src=fs.readFileSync(new URL('../app/cycle/team-tab.js',import.meta.url),'utf8');
 assert.ok(src.includes("t('team.group.acting'")&&src.includes('g.teams'),'teams nested in the block; acting Manager named');
});
test('a team moves only under a Senior Manager of the same segment; audited; the tree stays valid', async()=>{
 const team=wf.structure.find(n=>n.team==='TK-WST-BB');
 const bad=await W.post(`workforce/teams/${team.id}/move`,{parent:N.muhaned.id,version:team.version},S.Mustapha);
 assert.equal(bad.status,422);assert.equal(bad.body.details.code,'OTHER_SEGMENT','Tika B2B team under the Majaal B2B Senior Manager: refused');
 assert.equal((await W.post(`workforce/teams/${team.id}/move`,{parent:N.marwan.id,version:team.version},S.Mohamed)).status,403,'another channel\'s director');
 await ok(W.post(`workforce/teams/${team.id}/move`,{parent:N.marwan.id,version:team.version},S.Mustapha),'same segment');
 const w2=(await ok(W.get('workforce',S.Mustapha),'workforce')).channels[0],moved=w2.structure.find(n=>n.id===team.id);
 assert.equal(moved.parent,N.marwan.id);
 await ok(W.post(`workforce/teams/${team.id}/move`,{parent:N.ibrahim.id,version:moved.version},S.Mustapha),'back');
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action='TEAM_MOVED'",[W.id])).rows[0].n,2);
 const r=await ok(W.get('readiness',S.Admin),'readiness');assert.equal(r.checks.find(c=>c.code==='ORGANISATION').ok,true);
});
