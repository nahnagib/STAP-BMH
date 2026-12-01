// Unit tests (no database), D-89: rank names are display labels only. Every grade and role code renders the new
// label in English and Arabic, and no message in the catalogue shows an old rank name.
import test from 'node:test';
import assert from 'node:assert/strict';
import {en,ar,GRADE_CODES,ROLE_CODES,gradeLabel,roleLabel,translate} from '../lib/i18n/messages.mjs';

const GRADES={
 en:{Junior:'Junior',Mid:'Executive Sales',Senior:'Senior / Assistant',Lead:'Lead'},
 ar:{Junior:'مبتدئ',Mid:'تنفيذي مبيعات',Senior:'أول / مساعد',Lead:'قيادي'},
};
const ROLES={
 en:{Admin:'Admin',Director:'Director','Sales Manager':'Senior Manager','Team Leader':'Manager',Salesperson:'Salesperson',CCO:'CCO',CFO:'CFO',CEO:'CEO'},
 ar:{Admin:'المسؤول',Director:'مدير القناة','Sales Manager':'مدير أول','Team Leader':'مدير',Salesperson:'مندوب مبيعات',CCO:'الرئيس التجاري',CFO:'المدير المالي',CEO:'الرئيس التنفيذي'},
};
// Node kinds and allocation slot roles that are rank names on screen.
const LEVELS={
 en:{'node.MANAGER':'Senior Manager','level.manager':'Senior Manager','alloc.rowKind.MANAGER':'Senior Manager','alloc.role.MANAGER':'Senior Manager','alloc.role.TEAM_LEADER':'Manager','wf.teamLeader':'Manager','team.badge.leader':'Manager','node.DIRECTOR':'Director'},
 ar:{'node.MANAGER':'مدير أول','level.manager':'مدير أول','alloc.role.MANAGER':'مدير أول','alloc.role.TEAM_LEADER':'مدير','wf.teamLeader':'مدير','team.badge.leader':'مدير','node.DIRECTOR':'مدير القناة'},
};

test('every grade code renders its new label in EN and AR', ()=>{
 for(const loc of ['en','ar'])for(const g of GRADE_CODES){
  assert.equal(gradeLabel(loc,g),GRADES[loc][g],`${loc} grade ${g}`);
  assert.equal(translate(loc,'grade.'+g),GRADES[loc][g]);
 }
 assert.deepEqual(GRADE_CODES,['Junior','Mid','Senior','Lead'],'codes stay as stored (labels only)');
});

test('every role code renders its new label in EN and AR; unknown roles fall back to the code', ()=>{
 for(const loc of ['en','ar'])for(const r of ROLE_CODES)assert.equal(roleLabel(loc,r),ROLES[loc][r],`${loc} role ${r}`);
 assert.equal(roleLabel('en','Nobody'),'Nobody');
 assert.equal(roleLabel('en',null),null);
});

test('node kinds and slot roles use the new names', ()=>{
 for(const loc of ['en','ar'])for(const [k,v] of Object.entries(LEVELS[loc]))assert.equal(translate(loc,k),v,`${loc} ${k}`);
});

// Old display names as whole words. "Manager" alone is not here: it is the new name of the Team Leader, and every
// remaining "Manager" was reviewed (D-89). Allow-list, with reasons:
//  - EN "Senior" is allowed only inside the new labels "Senior Manager" and "Senior / Assistant".
//  - AR "متوسط" also means "average" (ASP, daily average), so the Mid check for Arabic is on the grade label only.
//  - AR "أول" also means "first" (first sale, first month) and is part of the new labels, so it is not scanned.
const OLD={
 en:[/\bMid\b/,/\bSenior\b(?! Manager| \/ Assistant)/,/\bteam[- ]?leaders?\b/i,/\bsales[- ]?managers?\b/i,/\bTLs?\b/,/\bleaders?\b/i],
 ar:[/قائد/,/قادة/,/قيادة/,/مدير المبيعات/,/مدير مبيعات/,/مدراء المبيعات/,/مدراء مبيعات/,/مديري المبيعات/],
};
test('no EN or AR message shows an old rank name', ()=>{
 const bad=[];
 for(const [loc,cat] of [['en',en],['ar',ar]])for(const [k,v] of Object.entries(cat)){
  if(typeof v!=='string')continue;
  if(loc==='ar'&&k==='grade.Lead')continue;   // "قيادي" is the unchanged label of the legacy Lead grade (D-17), not Team Leader
  for(const re of OLD[loc])if(re.test(v))bad.push(`${loc} ${k}: ${v}`);
 }
 assert.notEqual(ar['grade.Mid'],'متوسط');
 assert.deepEqual(bad,[]);
});
