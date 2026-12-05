// RETURNED_STEP Part 3 (D-152): after Approve, Approve all, Send back or the CCO's Return to Admin the user is back on the
// list they came from — Reviews (one plan opened from it), the CCO's segments table, the Control Tower — refetched, with
// the message there and the row just acted on highlighted for a few seconds; the button is disabled while the action
// runs and every action carries the version shown and an idempotency key (a second click never approves twice).
// Source-level (no browser in the suite); the browser walk on UAT checks the screens.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=f=>fs.readFileSync(new URL('../app/cycle/'+f,import.meta.url),'utf8');

test('Reviews: Approve / Send back in one plan go back to the list, refetched, message shown, row highlighted',()=>{
 const rv=src('review-page.js');
 assert.match(rv,/if\(onActed\)\{onActed\(ok,r\.node\.id\);return;\}/,'done → back to the list');
 assert.match(rv,/const acted=\(m,id\)=>\{setNode\(null\);setMsg\(m\);setNonce\(n=>n\+1\);setHot\(/,'list refetched (nonce), message, highlight');
 assert.match(rv,/setTimeout\(\(\)=>setHot\(/,'the highlight fades after a few seconds');
 assert.match(rv,/onActed=\{acted\}/);
 assert.match(rv,/data:\{idempotencyKey:key\(\),version:r\.scope\.version/,'version + idempotency key');
 assert.match(rv,/disabled=\{act\.busy\} onClick=\{approve\}/,'Approve disabled while running');assert.match(rv,/className="danger" disabled=\{act\.busy\}/,'Send back disabled while running');
});
test('one segment (CCO or Control Tower): its action goes back to the table with the message',()=>{
 assert.match(src('approval-bits.js'),/const done=async msg=>\{if\(onDone\)\{onDone\(msg,cell\);return;\}/);
 const ap=src('approve-page.js');
 assert.match(ap,/onDone=\{\(m,cell\)=>\{setPick\(null\);flashRows\(\[cell\]\);reload\(m\);\}\}/,'CCO: back to the segments table');
 assert.match(ap,/flashRows\(xs\.map\(s=>s\.cell\)\);reload\(/,'Approve all: the rows highlighted');assert.match(ap,/flashRows\(\[s\.cell\]\);reload\(/,'Return to Admin: the row highlighted');
 assert.match(ap,/hot\.includes\(s\.cell\)\?' rv-hot'/);
 assert.match(src('tower-page.js'),/onDone=\{\(m\)=>\{setPick\(null\);setDone\(m\);reload\(\);\}\}/,'Control Tower: back with the message');
});
