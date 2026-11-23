// Suggest split (bug: the suggestion was filled in and then wiped by a reload of the saved numbers). Every suggest
// type at every level must fill every row and month with the gap at 0, never save, and say why when it cannot run.
import test from 'node:test';
import assert from 'node:assert/strict';
import {pool} from '../lib/db.mjs';
import {toMilli} from '../lib/format.mjs';
import {suggestBasis,SUGGEST_TYPES} from '../lib/cascade.mjs';
import {suggestBlocked,mergeSuggestion,suggestMessage} from '../lib/split-ui.mjs';
import {call,ok,planWorld,planTools} from './plan-world.mjs';

const TYPES=['default',...Object.keys(SUGGEST_TYPES)];
let S,T;
const sum=arr=>arr.reduce((a,v)=>a+toMilli(v),0n);
// The suggestion fills every row (12 months each) and every month adds up to the target: gap 0.
function fills(res,target,label){
 assert.ok(res.children.length>0,label+': rows');
 for(const c of res.children)assert.equal(c.months.length,12,`${label}: 12 months for ${c.key}`);
 for(let i=0;i<12;i++)assert.equal(sum(res.children.map(c=>c.months[i])),toMilli(target[i]),`${label}: month ${i+1} gap 0`);
 assert.ok(SUGGEST_TYPES[res.method],label+': type named');assert.match(suggestMessage(res).text,/^Split suggested from .+\. Not saved yet\.$/);
}
const suggest=(id,s,data)=>call(`plan/nodes/${id}/suggest`,{method:'POST',data,s});

test.before(async()=>{S=await planWorld();T=planTools(S);await ok(call('plan/start',{method:'POST',s:S.Admin}),'start');await T.refresh();});
test.after(()=>pool.end());

test('Group: refused with a reason before a target exists; every type works from a typed, unsaved target',async()=>{
 const g=T.node('Group 2027');
 const none=await suggest(g.id,S.Admin,{method:'default'});
 assert.equal(none.status,422);assert.equal(none.body.error,'Enter the Group target first.');
 for(const method of TYPES){const r=await ok(suggest(g.id,S.Admin,{method,assigned:T.m(1000000)}),'group '+method);fills(r,T.m('1000000'),'group '+method);}
 assert.equal((await T.detail('Group 2027',S.Admin)).node.assigned,null,'nothing was saved');
 await ok(call('plan/group-target',{method:'POST',data:{months:T.m(1000000),version:g.version},s:S.Admin}),'group target');
 const saved=await ok(suggest(g.id,S.Admin,{method:'even'}),'saved target');fills(saved,T.m('1000000'),'group saved');
 assert.deepEqual(saved.children.map(c=>c.months[0]),['500000.000','500000.000']);
 assert.equal((await suggest(g.id,S.Mustapha,{method:'even'})).status,403,'only the splitter');
 await T.split('Group 2027',S.Admin,{B2B:700000,B2C:300000});await T.refresh();
});

test('Segment (Director): every type on B2B and B2C; a child not released yet cannot suggest',async()=>{
 const mgr=T.node('Muhaned Eljahawi · B2B');
 const early=await suggest(mgr.id,S.Muhaned,{method:'even'});
 assert.equal(early.status,422);assert.match(early.body.error,/has not received its target yet/);
 for(const method of TYPES){
  fills(await ok(suggest(T.node('B2B').id,S.Mustapha,{method}),'B2B '+method),T.m('700000'),'B2B '+method);
  fills(await ok(suggest(T.node('B2C').id,S.Mohamed,{method}),'B2C '+method),T.m('300000'),'B2C '+method);
 }
 assert.equal((await T.detail('B2B',S.Mustapha)).children.every(c=>sum(c.months)===0n),true,'the draft was not saved');
 await T.split('B2B',S.Mustapha,{'Muhaned Eljahawi · B2B':300000,'Marwan Alabbar · B2B':250000,'Ibrahim Garguom · B2B':150000});
 await T.split('B2C',S.Mohamed,{'فريق المعرض الرئيسي':150000,'مبيعات 11 يونيو':100000,'مبيعات الإدارة':50000});await T.refresh();
});

test('Manager: every type; rank weights count the seats below each team',async()=>{
 for(const method of TYPES)fills(await ok(suggest(T.node('Muhaned Eljahawi · B2B').id,S.Muhaned,{method}),'Muhaned '+method),T.m('300000'),'manager '+method);
 const rank=await ok(suggest(T.node('Muhaned Eljahawi · B2B').id,S.Muhaned,{method:'rank'}),'rank');
 const d=await T.detail('Muhaned Eljahawi · B2B',S.Muhaned),empty=d.children.filter(c=>c.name==='التوزيع').map(c=>c.key);
 assert.ok(rank.children.filter(c=>empty.includes(c.key)).every(c=>sum(c.months)===0n),'a team with no seats gets nothing by rank');
 await T.split('Muhaned Eljahawi · B2B',S.Muhaned,{'مبيعات الشركات':200000,'مبيعات الشركات - غرب':100000});await T.refresh();
});

test('Team: every type for a Team Leader and for a team split by the next level up; a new seat is explained',async()=>{
 for(const method of TYPES){
  fills(await ok(suggest(T.node('فريق المعرض الرئيسي').id,S.Samar,{method}),'Samar '+method),T.m('150000'),'team '+method);
  fills(await ok(suggest(T.node('مبيعات الشركات').id,S.Muhaned,{method}),'no leader '+method),T.m('200000'),'no-leader team '+method);
 }
 await ok(T.act('فريق المعرض الرئيسي','seats',S.Samar),'add seat');
 const r=await ok(suggest(T.node('فريق المعرض الرئيسي').id,S.Samar,{method:'last_year'}),'new seat');
 fills(r,T.m('150000'),'team with a new seat');
 assert.deepEqual(r.notes,['No 2026 plan for 1 seat (Vacant seat); used the average of the others × rank weight.']);
 assert.equal(suggestMessage(r).tone,'warning');
 assert.ok(r.children.every(c=>sum(c.months)>0n),'the new seat gets a share');
 const unknown=await suggest(T.node('فريق المعرض الرئيسي').id,S.Samar,{method:'nonsense'});assert.equal(unknown.status,422);
});

test('suggest basis: fallbacks are explained',()=>{
 const seats=[{name:'A',lastYear:'0',rank:'Mid'},{name:'B',lastYear:null,rank:null}];
 const all=suggestBasis(seats,{method:'last_year',unit:'seat'});
 assert.deepEqual(all.notes,['No 2026 plan for any seat; used rank weights instead.','No rank for 1 seat (B); weight 1.0 used.']);
 assert.deepEqual(suggestBasis(seats,{method:'last_year_seat_plan'}).method,'last_year','the old rule value still works');
 assert.deepEqual(suggestBasis([{name:'X',rankWeight:0n},{name:'Y',rankWeight:0n}],{method:'rank',unit:'part'}).notes,['No seats below any part; split evenly.']);
 assert.throws(()=>suggestBasis(seats,{method:'nope'}));
});

test('split editor: the disabled reason, and the suggestion goes into the draft rows',()=>{
 assert.equal(suggestBlocked({level:'group',hasTarget:false,rows:2}),'Enter the Group target first.');
 assert.match(suggestBlocked({level:'segment',hasTarget:false,rows:2}),/level above must release it/);
 assert.equal(suggestBlocked({level:'team',hasTarget:true,rows:0}),'This team has no seats. Add a seat first.');
 assert.equal(suggestBlocked({level:'team',hasTarget:true,rows:2}),'');
 const rows=[{key:'a',name:'A',months:Array(12).fill('0.000')},{key:'b',name:'B',months:Array(12).fill('0.000')}];
 const merged=mergeSuggestion(rows,[{key:'a',months:Array(12).fill('5.000')}]);
 assert.deepEqual(merged[0].months,Array(12).fill('5.000'));assert.equal(merged[1],rows[1]);assert.equal(merged[0].name,'A');
});
