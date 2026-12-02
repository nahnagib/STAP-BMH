// split-redesign Part 1.4 / Part 6 (D-104): Split my target and Reviews share one table and one monthly trend; the old
// Scope dropdown, info block and fixed seasonality table are gone from both. Source-level guard (no browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=f=>fs.readFileSync(new URL('../app/cycle/'+f,import.meta.url),'utf8');
test('Reviews renders "Their plan, row by row" with the Split screen, read-only — no second copy of the table or the trend', ()=>{
 const rv=src('review-page.js');
 assert.match(rv,/import SplitScreen from '\.\/split-screen\.js'/);assert.match(rv,/<SplitScreen [^>]*readOnly/);
 assert.doesNotMatch(rv,/PlanningTable/);
});
test('the Split screen has no Scope dropdown, info block or fixed seasonality table; the trend is the shared component', ()=>{
 const sv=src('split-screen.js');
 for(const old of ['scope-pick','KvTable','xl-season','split.info.'])assert.ok(!sv.includes(old),old);
 assert.match(sv,/import MonthlyTrend from '\.\/monthly-trend\.js'/);
 const mt=src('monthly-trend.js');
 assert.match(mt,/mtr-table/);assert.match(mt,/'ALL'/,'a "Both" toggle');assert.match(mt,/rtl\?w-x:x/,'mirrored in RTL: January on the right');
});
