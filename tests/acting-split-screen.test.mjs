// REVIEWS_CCO Part 3 (2026-12-04): when the same person works in a lower role (Senior Manager → acting Manager of a
// team), the Split screen makes the role and what is split obvious: a purple role bar "You are acting as Manager of
// <team>" with "Back to my Senior Manager plan", the title "Split the team target · <team> · <year>", the team's
// PEOPLE as rows (grade, start date / probation), the bar "<team>: n UNIT to split (what you gave this team as Senior
// Manager)", the "Acting as" list with each role's state, and "Nothing to split" for a team given 0. The screens of
// one person in two roles never look identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pool} from '../lib/db.mjs';
import {translate} from '../lib/i18n/messages.mjs';
import {splitHeading} from '../lib/ux/flow.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

let W,S,N={};
const view=(node,s)=>ok(W.get(node?`split/${node}`:'split',s),'split view');
const rowsFor=(v,bar,shares)=>{const rs=v.rows.filter(r=>r.cells[bar.cell]),a=Math.round(Number(bar.assigned)*100);
 const parts=shares||rs.map(()=>1),tot=parts.reduce((x,y)=>x+y,0);let left=a;
 return rs.map((r,i)=>{const c=i===rs.length-1?left:Math.floor(a*parts[i]/tot);left-=c;return {child:r.cells[bar.cell].node,volume:(c/100).toFixed(2)};});};
const save=async(node,s,shares)=>{const v=await view(node,s);
 await ok(W.post(`split/${node}/save`,{cells:v.bars.map(b=>({cell:b.cell,version:b.version,rows:rowsFor(v,b,shares)}))},s),'save');return view(node,s);};

test.before(async()=>{
 W=await cycleWorld();S=W.S;await completeWorkforce(W);
 N.b2b=await W.director(54);
 N.ibrahim=(await W.org()).find(n=>n.type==='MANAGER'&&n.responsible===34);
 await save(N.b2b.id,S.Mustapha);
 await ok(W.post(`split/${N.b2b.id}/send`,{},S.Mustapha),'Mustapha sends');
 // Ibrahim gives everything to his first team and 0 to the second, then acts for both
 await save(N.ibrahim.id,S.Ibrahim,[1,0]);
 await ok(W.post(`split/${N.ibrahim.id}/send`,{act:true},S.Ibrahim),'act and send');
});
test.after(()=>pool.end());

test('acting Manager: different title, purple role bar with the way back, the team\'s people as rows, the bar says what he gave',async()=>{
 const own=await view(N.ibrahim.id,S.Ibrahim),acted=own.roles.filter(r=>r.kind==='ACTING');
 assert.equal(acted.length,2);
 const team=acted.find(r=>r.state!=='NOTHING');assert.ok(team,'one team got the target');
 const v=await view(team.id,S.Ibrahim);
 const h0=splitHeading(own),h1=splitHeading(v);
 assert.equal(h0.title,'sv.title');assert.equal(h0.bar,null);assert.equal(h0.rows,'teams');
 assert.equal(h1.title,'sv.title.team');assert.equal(h1.bar,'acting');assert.equal(h1.rows,'people');
 assert.notDeepEqual(h0,h1,'the two screens of one person never look identical');
 assert.equal(v.view.actingAs.own.id,N.ibrahim.id,'Back to my Senior Manager plan');assert.equal(v.view.actingAs.own.type,'MANAGER');
 assert.ok(v.rows.every(r=>r.type==='EMPLOYEE_ASSIGNMENT'&&r.memberId),'the people of that team');
 assert.ok(v.rows.every(r=>'grade' in r&&'start' in r&&'probationEnd' in r),'grade, start date and probation per person');
 const given=own.rows.find(r=>r.drill===team.id),bar=v.bars[0];
 assert.equal(bar.assigned,Object.values(given.cells)[0].plan.volume,'to split = what he gave this team as Senior Manager');
 assert.match(translate('en','sv.bar.acting',{name:'T',total:'247,170',split:'0',left:'247,170',unit:'UNIT',role:'Senior Manager'}),/^T: 247,170 UNIT to split \(what you gave this team as Senior Manager\) · 0 split · 247,170 left$/);
 assert.equal(translate('en','sv.title.team',{name:'مبيعات الشركات',year:2027}),'Split the team target · ⁨مبيعات الشركات⁩ · 2027');
});

test('"Acting as" lists each role with its state; a team given 0 says "Nothing to split" and shows no table',async()=>{
 const own=await view(N.ibrahim.id,S.Ibrahim);
 const ownRole=own.roles.find(r=>r.kind==='OWN');assert.ok(ownRole.segments.length>=1,'own role names its segment');
 assert.ok(own.roles.every(r=>['RECEIVED','TO_SPLIT','SUBMITTED','APPROVED','NOTHING'].includes(r.state)),'a state per role');
 const zero=own.roles.find(r=>r.kind==='ACTING'&&r.state==='NOTHING');assert.ok(zero,'the 0 team is "Nothing to split"');
 const v=await view(zero.id,S.Ibrahim);
 assert.equal(v.view.actingAs.nothing,true);assert.equal(splitHeading(v).nothing,true);
 const src=fs.readFileSync(path.resolve(import.meta.dirname,'../app/cycle/split-screen.js'),'utf8');
 assert.match(src,/hd\.nothing\?null:<div className="xl-wrap">/,'no empty table when there is nothing to split');
 for(const l of ['en','ar'])for(const k of ['sv.title.team','sv.rb.as','sv.rb.back','sv.bar.acting','sv.nothing.team','sv.rstate.TO_SPLIT','sv.rstate.RECEIVED'])assert.notEqual(translate(l,k),k,`${l} ${k}`);
});
