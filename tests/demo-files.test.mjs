// DEMO_V2 Part 2 (D-149): the two demo Excel files are built from the demo seed in the real formats and read by the
// real importers: the structure (Reports to, the person who left skipped, two Directors at the top) and the sales history
// (Sales_Monthly Jan 2024 – Nov 2026, People, Assumptions, Expected_Results). The expected results equal the engine's
// prognosis on those rows within 0.01 LYD, every segment grows between 10 % and 40 %, and the committed files are
// exactly what the seed builds. Made-up names only. No database.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {D,sub,absD,cmp,fixed} from '../lib/engine/decimal.mjs';
import {readDemoFixture} from '../lib/demo/fixture.mjs';
import {demoExpected,demoStructureWorkbook,demoSalesWorkbook} from '../lib/demo/files.mjs';
import {parseStructure} from '../lib/people-structure.mjs';
import {parseSourceWorkbook,cleanSource} from '../lib/prognosis-source.mjs';
import {readExtras} from '../lib/sales-upload.mjs';
import {PEOPLE} from './fixture-v4.mjs';

const DIR=path.resolve(import.meta.dirname,'..','docs','specs','fixtures','demo');
const near=(a,e,what)=>assert.ok(cmp(absD(sub(D(String(a)),D(String(e)))),D('0.01'))<=0,`${what}: ${a} vs ${e}`);
let f;
test.before(async()=>{f=await readDemoFixture();});

test('structure file: Reports to, the person who left skipped, the two Directors at the top, made-up names',async()=>{
 const s=await parseStructure(fs.readFileSync(path.join(DIR,'demo-structure.xlsx')));
 assert.equal(s.imported.length,24);assert.deepEqual(s.skipped.map(x=>[x.key,x.why]),[[830,'LEFT']]);assert.deepEqual(s.problems,[]);
 assert.deepEqual(s.imported.filter(p=>!p.reportsTo).map(p=>p.key).sort(),[801,804]);
 assert.equal(s.imported.find(p=>p.key===811).reportsTo,802,'Aya reports to Omar');
 const real=new Set(PEOPLE.map(p=>p.name));assert.ok(f.people.every(p=>!real.has(p.name)),'no real names');
});
test('sales file: real format, Jan 2024 – Nov 2026, Assumptions, expected results = the engine within 0.01 LYD',async()=>{
 const buf=fs.readFileSync(path.join(DIR,'demo-sales-history.xlsx')),src=cleanSource(await parseSourceWorkbook(buf)),x=await readExtras(buf);
 assert.deepEqual(src.errors,[]);assert.equal(src.people.length,20);
 const months=[...new Set(src.sales.map(r=>r.year*100+r.month))].sort((a,b)=>a-b);assert.deepEqual([months[0],months.at(-1)],[202401,202611]);
 assert.deepEqual(x.assumptions,{cutoffYear:2026,cutoffMonth:11,aspUplift:'0.100000'});
 const e=demoExpected(f);
 for(const c of e.cells){const w=x.expected.cells.find(y=>y.company===c.company&&y.segment===c.segment);near(w.prognosis,fixed(c.prognosis,6),c.company+' '+c.segment);near(w.closed,fixed(c.closed,6),c.company+' closed');}
 assert.equal(x.expected.persons.length,e.people.length);
});
test('every segment grows between 10 % and 40 %',()=>{
 for(const c of demoExpected(f).cells){const g=Number(fixed(c.growth,6))*100;assert.ok(g>=10&&g<=40,`${c.company} ${c.segment}: ${g.toFixed(1)} %`);}
});
test('the committed files are what the seed builds (scripts/demo-files.mjs)',async()=>{
 const cells=async buf=>{const ExcelJS=(await import('exceljs')).default,wb=new ExcelJS.Workbook();await wb.xlsx.load(buf);const out=[];wb.eachSheet(ws=>ws.eachRow(r=>out.push(ws.name+'|'+JSON.stringify(r.values))));return out;};
 assert.deepEqual(await cells(fs.readFileSync(path.join(DIR,'demo-structure.xlsx'))),await cells(await demoStructureWorkbook(f)));
 assert.deepEqual(await cells(fs.readFileSync(path.join(DIR,'demo-sales-history.xlsx'))),await cells(await demoSalesWorkbook(f)));
});
