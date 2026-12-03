// VOLUME_PLAN Part 4 (D-124): B2B and B2C move independently. When the B2B director's workforce gate passes, B2B
// splits (the cycle opens allocation) even though B2C has not finished; B2C waits for its own director only, who can
// still plan the team; a reopen closes that channel only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

let W,S,N={};
const summary=s=>ok(W.get('',s),'summary').then(r=>r.cycle);
test.before(async()=>{W=await cycleWorld();S=W.S;N.b2b=await W.director(54);N.b2c=await W.director(42);N.samar=await W.team('MJ-BEN-BC-01');});

test('B2B done, B2C not: B2B splits now; B2C waits for its own director only', async()=>{
 const r=await ok(W.post('workforce/complete',{},S.Mustapha),'B2B team ready');
 assert.equal(r.unlocked,true);assert.equal(r.allChannels,false);
 assert.equal((await W.read()).cycle.status,'TARGET_ALLOCATION','allocation opens with the first channel');
 const v=await ok(W.get('split',S.Mustapha),'B2B split');assert.equal(v.view.editable,true);
 const bar=v.bars[0],rows=v.rows.filter(x=>x.cells[bar.cell]);
 await ok(W.post(`split/${N.b2b.id}/save`,{cells:[{cell:bar.cell,version:bar.version,rows:[{child:rows[0].cells[bar.cell].node,volume:'100'}]}]},S.Mustapha),'B2B saves');
 // B2C: not open, named after its own director
 const mc=W.cell('MAJAAL','B2C'),blocked=await W.post(`scopes/${N.b2c.id}/allocations`,{cell:mc,version:1,rows:[]},S.Mohamed);
 assert.equal(blocked.status,409);assert.equal(blocked.body.details.code,'CHANNEL_WAITING');assert.equal(blocked.body.details.director.id,N.b2c.id);
 assert.equal((await ok(W.get('split',S.Mohamed),'B2C view')).view.editable,false);
 const sam=await summary(S.Samar);assert.equal(sam.channelOpen,false);assert.deepEqual(sam.waitingFor.map(x=>x.channel),['B2C']);
 assert.equal((await summary(S.Muhaned)).channelOpen,true,'a B2B Senior Manager is not held back by B2C');
 const adm=await summary(S.Admin);assert.deepEqual(adm.channels.map(x=>[x.channel,x.workforceDone]).sort(),[['B2B',true],['B2C',false]]);
 // the B2C director still plans the team while B2B splits
 await ok(W.post('workforce/hires',{city:'Benghazi',title:'Showroom seller',parent:N.samar.id,grade:'Senior',joiningDate:'2027-03-15'},S.Mohamed),'B2C adds a hire');
 assert.equal((await W.post('workforce/hires',{city:'Benghazi',title:'x',parent:(await W.team('MJ-EST-BB')).id,grade:'Senior',joiningDate:'2027-03-15'},S.Mustapha)).status,409,'B2B completed: reopen first');
});
test('B2C completes later and opens; a reopen closes that channel only', async()=>{
 const r=await ok(W.post('workforce/complete',{},S.Mohamed),'B2C team ready');assert.equal(r.allChannels,true);
 assert.equal((await ok(W.get('split',S.Mohamed),'B2C view')).view.editable,true);
 await ok(W.post('workforce/reopen',{comment:'one more hire'},S.Mohamed),'B2C reopens');
 assert.equal((await W.read()).cycle.status,'TARGET_ALLOCATION','B2B keeps splitting');
 assert.equal((await ok(W.get('split',S.Mohamed),'B2C view')).view.editable,false);
 assert.equal((await ok(W.get('split',S.Mustapha),'B2B view')).view.editable,true);
 const runs=(await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action='FORECAST_RECALCULATED'",[W.id])).rows[0].n;
 assert.ok(runs>=2,'the forecast is fixed on the plan version at each completion');
});
