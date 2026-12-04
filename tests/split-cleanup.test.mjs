// SPLIT_CLEANUP Parts 1–2: the Split screen has ONE "2027 plan · Target volume" column (one row per person × segment,
// a segment tag next to the name), a subtotal per segment in its own unit and a Total in value only (volumes of
// different units are never added, rule 5); no "Row total", no "Grade / level"; the closed year is labelled
// "2026 Forecast" / "توقعات 2026" (labels only — the API fields stay `closed`). Data check on the server's subtotals +
// source-level guards on the screen (no browser here; the 1366 px fit is measured in the browser on UAT).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pool} from '../lib/db.mjs';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {translate,en,ar} from '../lib/i18n/messages.mjs';
import {cycleWorld,completeWorkforce,allocateAll,ok,OWNER} from './cycle-world.mjs';

const src=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const sv=src('app/cycle/split-screen.js');
// every message key the Split screen (and the review page that embeds it) shows
const keysOf=s=>[...new Set([...s.matchAll(/t\('([a-zA-Z0-9_.]+)'/g)].map(m=>m[1]))];
const shown=[...keysOf(sv),...keysOf(src('app/cycle/review-page.js')),...keysOf(src('app/cycle/monthly-trend.js'))];

test('one plan column: no per-segment plan columns, no Row total, no Grade / level, no Company column',()=>{
 const head=sv.slice(sv.indexOf('<thead>',sv.indexOf('sv-grid')),sv.indexOf('</thead>',sv.indexOf('sv-grid')));
 assert.equal((head.match(/<th /g)||[]).length+(head.match(/\{HIST\.map/g)||[]).length*3,9,'Name + 4 history + plan + vs prognosis + justification + seasonality');
 assert.match(head,/t\('sv\.col\.plan'/);
 assert.doesNotMatch(head,/d\.cells\.map/,'no column per segment');
 for(const gone of ["'sv.col.level'","'sv.col.rowTotal'","'sv.col.company'",'levelOf'])assert.ok(!sv.includes(gone),gone);
 assert.match(sv,/className="sv-tag"/,'segment tag next to the name');
 assert.match(sv,/rowSpan=\{span\}/,'a person in two segments: two rows next to each other, one justification');
});
test('totals: one subtotal per segment in its unit, then the Total in value only',()=>{
 assert.match(sv,/bars\.map\(b=>\{const ct=d\.cellTotals/);assert.match(sv,/sv-subtotal/);
 assert.match(sv,/sv-grandtotal[\s\S]*valueOnly/,'the Total row shows value only');
 assert.equal(translate('en','sv.totalValue',{n:3,cur:'LYD'}),'Total · 3 · LYD only');
});
test('labels: "2026 Forecast" with its sub-label, nothing says Closed or Grade / level (EN + AR)',()=>{
 assert.equal(translate('en','sv.col.closedY',{y:2026}),'2026 Forecast');assert.equal(translate('ar','sv.col.closedY',{y:2026}),'توقعات 2026');
 assert.equal(translate('en','col.closedProjected',{y1:2024,y2:2025}),'Jan–Nov actual + Dec projected (avg Dec 2024/2025)');
 assert.match(sv,/k==='closed'\?<small>\{t\('col\.closedProjected'/,'the sub-label always shows');
 for(const k of shown){
  assert.ok(!/Closed|Grade \/ level/.test(en[k]??''),`EN ${k}: ${en[k]}`);
  assert.ok(!/\(مُغلق\)|مُغلق|المقفلة|الدرجة \/ المستوى/.test(ar[k]??''),`AR ${k}: ${ar[k]}`);
 }
 for(const k of Object.keys(en))assert.ok(!/\bClosed \{y|\{y\} \(Closed\)|\bClosed \{year/.test(en[k]),`EN ${k}: ${en[k]}`);
 const x=src('lib/cycle/split.mjs');assert.ok(!x.includes("'split.col.grade'"),'no grade in the Split export');
 assert.equal(translate('en','split.col.fcValY',{y:2026}),'2026 Forecast · value');
});
test('fits 1366 px: Name frozen, compact name / justification widths',()=>{
 const css=src('app/flow.css');
 assert.match(css,/\.xl-grid \.xl-person\{position:sticky/);
 assert.match(css,/\.sv \.sv-one \.xl-person\{min-width:180px;max-width:230px\}/);
});

let W;
test.before(async()=>{W=await cycleWorld();await completeWorkforce(W);await allocateAll(W);});
test.after(()=>pool.end());
test('the server\'s segment subtotals = Σ of the rows in that segment; the Total adds value only',async()=>{
 const org=await W.org(),levels=org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible&&OWNER[n.responsible]&&org.some(x=>x.parent===n.id));
 let checked=0;
 for(const n of levels){const v=await ok(W.get('split/'+n.id,W.S[OWNER[n.responsible]]),'split '+n.name);
  for(const c of v.cells){const t=v.cellTotals[c.id];assert.ok(t,'a subtotal per segment');
   for(const k of ['actual2024','actual2025','closed','forecast']){
    const xs=v.rows.map(r=>r.cells[c.id]?.columns[k]).filter(x=>x&&x.value!==null);
    if(!xs.length){assert.equal(t[k].value,null,'missing stays null');continue;}
    assert.equal(fixed(D(t[k].value),6),fixed(sum(xs.map(x=>D(x.value))),6),`${n.name} ${c.id} ${k} value`);
    if(xs.every(x=>x.volume!==null))assert.equal(fixed(D(t[k].volume),6),fixed(sum(xs.map(x=>D(x.volume))),6),`${n.name} ${k} volume in one unit`);
    checked++;}}
  const vals=v.cells.map(c=>v.cellTotals[c.id].forecast.value).filter(x=>x!==null);
  if(vals.length)assert.equal(fixed(D(v.total.forecast.value),6),fixed(sum(vals.map(D)),6),'Total value = Σ segment values');
  if(new Set(v.cells.map(c=>c.company+'|'+c.unit)).size>1)assert.equal(v.total.forecast.volume,null,'never a volume across units');
 }
 assert.ok(checked>=8,'several levels and segments checked');
});
