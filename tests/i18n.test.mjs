// Unit tests (no database): every UI string exists in both languages, and placeholders match.
import test from 'node:test';
import assert from 'node:assert/strict';
import {en,ar,translate} from '../lib/i18n/messages.mjs';
const vars=s=>[...s.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort().join();
test('English and Arabic have the same keys and placeholders', ()=>{
 assert.deepEqual(Object.keys(ar).sort(),Object.keys(en).sort());
 for(const k of Object.keys(en))assert.equal(vars(ar[k]),vars(en[k]),k);
});
test('placeholders are filled; unknown keys fall back visibly', ()=>{
 assert.equal(translate('en','common.version',{v:3}),'Version 3');
 assert.equal(translate('ar','company.TIKA'),'تيكا');
 assert.equal(translate('ar','no.such.key'),'no.such.key');
});
