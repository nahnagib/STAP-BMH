// VOLUME_PLAN Part 9 (D-130): "Print as PDF" next to "Export to Excel" on the Split screen (and so on Reviews, the
// Admin segment view and the executive pages, which render it) and on Monthly Targets; A4 landscape, the table header
// repeated on every page, no controls in print, page numbers; the suggested file name.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {printName} from '../lib/format.mjs';
import {translate} from '../lib/i18n/messages.mjs';

const src=f=>fs.readFileSync(new URL('../app/'+f,import.meta.url),'utf8');
test('the file name: STAP_<year>_<segment>_<owner>_<yyyy-mm-dd>', ()=>{
 assert.equal(printName({year:2027,segment:'MAJAAL-B2B+TIKA-B2B',owner:'Mustapha Shaddad',date:new Date('2026-12-03T10:00:00Z')}),'STAP_2027_MAJAAL-B2B+TIKA-B2B_Mustapha-Shaddad_2026-12-03');
 assert.equal(printName({year:2027,segment:null,owner:'a/b',date:new Date('2026-12-03T10:00:00Z')}),'STAP_2027_a-b_2026-12-03');
});
test('the buttons and the printed parts are on the pages', ()=>{
 const s=src('cycle/split-screen.js');
 assert.ok(s.includes("t('sv.print')")&&s.includes('printPage(')&&s.includes('<PrintHead')&&s.includes('print-season'),'Split (Reviews, segment view and Approve render it)');
 for(const f of ['cycle/review-page.js','cycle/approval-bits.js'])assert.ok(src(f).includes('<SplitScreen'),f+' renders the Split screen');
 const m=src('cycle/targets-page.js');assert.ok(m.includes("t('sv.print')")&&m.includes('<PrintHead'),'Monthly Targets');
 for(const l of ['en','ar'])for(const k of ['sv.print','print.version','print.printed'])assert.notEqual(translate(l,k),k);
});
test('the print stylesheet: A4 landscape, header repeated, no controls, page numbers', ()=>{
 const css=src('globals.css');
 assert.match(css,/@page\{size:A4 landscape/);assert.match(css,/counter\(page\)/);
 assert.match(css,/\.xl-grid thead\{display:table-header-group\}/);
 assert.match(css,/@media print\{[\s\S]*button,[\s\S]*display:none!important/);
});
