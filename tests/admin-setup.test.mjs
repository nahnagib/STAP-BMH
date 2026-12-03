// VOLUME_PLAN Part 2: the Admin setup screens. Cycle settings without grade weights, lookback window or suggested
// growth %; dates typed and shown as dd/mm/yyyy (the cutoff 30/11/2026, never the browser's 12/11/2026); the reference
// matrix with exactly 8 inputs (Value and ASP of 4 cells), no typed totals, "Use prognosis" and "Clear".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {dmyFromIso,isoFromDmy} from '../lib/format.mjs';
import {translate} from '../lib/i18n/messages.mjs';

const src=f=>fs.readFileSync(new URL('../app/'+f,import.meta.url),'utf8');

test('cycle settings: no grade weight, lookback or reference growth field; volume tolerance and ASP uplift % are there', ()=>{
 const s=src('cycle/setup-tab.js');
 for(const k of ['gradeWeights','lookbackDays','referenceGrowthPct',"'Junior'","config.gradeWeights"])assert.ok(!s.includes(k),k+' is not rendered');
 for(const k of ["'volumeTolerance'","'aspUpliftPct'",'DateInput'])assert.ok(s.includes(k),k);
});
test('dates: dd/mm/yyyy both ways; the browser date picker is not used anywhere', ()=>{
 assert.equal(dmyFromIso('2026-11-30'),'30/11/2026');assert.equal(isoFromDmy('30/11/2026'),'2026-11-30');
 assert.equal(isoFromDmy('1/7/2027'),'2027-07-01');assert.equal(isoFromDmy('31/02/2027'),null,'no such day');assert.equal(isoFromDmy('2026-11-30'),null);assert.equal(isoFromDmy(''),'');
 const walk=d=>fs.readdirSync(new URL('../app/'+d,import.meta.url),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(d+e.name+'/'):e.name.endsWith('.js')?[d+e.name]:[]);
 for(const f of walk(''))assert.ok(!src(f).includes('type="date"'),f);
});
test('reference matrix: exactly 8 inputs, totals read-only, Use prognosis and Clear, no growth % or typed totals', ()=>{
 const s=src('cycle/matrix-tab.js');
 assert.equal((s.match(/<input /g)||[]).length,2,'one Value and one ASP input, rendered for each of the 4 cells = 8');
 assert.ok(s.includes("COMPANIES=['MAJAAL','TIKA'],CHANNELS=['B2B','B2C']"));
 for(const k of ['independent','growth','indInput'])assert.ok(!s.includes(k),k);
 for(const k of ["'mx.usePrognosis'","'sug.clear'","'mx.volumeNA'"])assert.ok(s.includes(k),k);
 for(const l of ['en','ar'])for(const k of ['mx.usePrognosis','mx.lead','mx.missing','config.volumeTolerance','config.aspUpliftPct'])assert.notEqual(translate(l,k),k,l+' '+k);
});
