// REVIEWS_CCO Parts 5–6 (2026-12-04): after login every role lands on Home (not Approve, not Split, not the last page);
// deep links from a notification still open their page; Home is the first menu item and the logo leads there; after
// any Submit / Request approval the person is taken to step 3 "Review & request approval" (Reviews when plans come to
// them, else the Request approval page) with a short message.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {landingFor,menuFor,homeTarget,tabFor,CYCLE_TABS} from '../lib/ux/flow.mjs';

const root=path.resolve(import.meta.dirname,'..'),src=f=>fs.readFileSync(path.join(root,f),'utf8');
const ROLES=['Admin','CCO','CFO','CEO','Director','Sales Manager','Team Leader'];

test('every role lands on Home after login, and Home is the first menu item',()=>{
 for(const r of ROLES){
  const to=landingFor(r,'');assert.equal(to.deep,false);
  assert.deepEqual({view:to.view,tab:to.tab},homeTarget(r),r);
  assert.equal(menuFor(r)[0].id,'home',r+': Home first in the menu');
  assert.equal(CYCLE_TABS[r][0],homeTarget(r).tab,r+': the first tab is Home');
 }
 assert.equal(homeTarget('Director').tab,'dashboard');assert.equal(homeTarget('CCO').tab,'home');assert.equal(homeTarget('Admin').tab,'tower');
 assert.notEqual(landingFor('CCO','').tab,'approve','not Approve');assert.notEqual(landingFor('Sales Manager','').tab,'allocation','not Split');
});

test('deep links still work after login, but only to pages the role may open',()=>{
 assert.deepEqual(landingFor('Director','?review=abc'),{view:'cycle',tab:'reviews',deep:true});
 assert.deepEqual(landingFor('CCO','?segment=x'),{view:'cycle',tab:'approve',deep:true});
 assert.deepEqual(landingFor('Admin','?segment=x'),{view:'cycle',tab:'tower',deep:true});
 assert.deepEqual(landingFor('Sales Manager','?page=split'),{view:'cycle',tab:'allocation',deep:true});
 assert.equal(landingFor('Sales Manager','?page=users').deep,false,'a page the role cannot open → Home');
 assert.equal(landingFor('CCO','?review=abc').tab,'home','Reviews is not a CCO page → Home');
});

test('the app lands with landingFor on sign-in, on reload and on a role change; the logo opens Home',()=>{
 const app=src('app/stap-app.js');
 assert.ok(!/setView\(home\(s\.role\)\);\}\}/.test(app),'no hard-coded landing on sign-in');
 assert.equal((app.match(/land\(s\.role\)/g)||[]).length,2,'reload + sign-in');assert.match(app,/changeRole=.*land\(role,''\)/);
 assert.match(src('app/shell.js'),/className="brand-home" onClick=\{\(\)=>navigate\('home'\)\}/);
});

test('after any Submit the next page is step 3 with a message',()=>{
 const page=src('app/cycle/cycle-page.js');
 assert.match(page,/onSent=\{x=>\{setFlash\(x\.message\);setFocus\(null\);setTab\('submit'\)/,'Split → step 3 with the message');
 assert.equal(tabFor('submit',{field:true,hasReviews:true}),'reviews','with plans coming to me: Reviews');
 assert.equal(tabFor('submit',{field:true,hasReviews:false}),'submit','nobody below: the Request approval page');
 assert.match(src('app/cycle/split-screen.js'),/onSent\?\.\(\{message:msg/,'every Submit reports its message');
 assert.match(src('app/cycle/submit-tab.js'),/onChange\?\.\(\{flash:t\('rb\.requested'/,'Request approval: the message at the top');
 assert.match(src('app/cycle/review-page.js'),/onDone\?\.\(t\('rb\.requested'/,'Request approval on Reviews: the message in the bar');
});
