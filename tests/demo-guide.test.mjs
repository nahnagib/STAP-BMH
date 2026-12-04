// The demo teaches the current process (SPLIT_FIXES, D-138): the guided steps and the team guides (EN + AR) use Submit
// (down), Request approval (up), Justification, Split the rest equally and the Reviews-first flow — and none of the
// old names ("Send it to the team", "Submit my plan", "Submit up").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {en,ar} from '../lib/i18n/messages.mjs';

const root=path.resolve(import.meta.dirname,'..');
const guide=f=>fs.readFileSync(path.join(root,'docs',f),'utf8');
const OLD=['Send it to the team','Send to my team','Submit my plan','Submit up','أرسله إلى الفريق','أرسل إلى فريقي','أرسل خطتي','الرفع إلى الأعلى'];
const demoTexts=m=>Object.entries(m).filter(([k])=>/^demo\.(step|map)\./.test(k));

test('the demo steps and the guides never use the old names',()=>{
 for(const [loc,m] of [['en',en],['ar',ar]])for(const [k,v] of demoTexts(m))for(const o of OLD)assert.ok(!v.includes(o),`${loc} ${k}: "${o}"`);
 for(const f of ['DEMO_GUIDE.md','DEMO_GUIDE.ar.md']){const s=guide(f);for(const o of OLD)assert.ok(!s.includes(o),`${f}: "${o}"`);}
});

test('the guides use the new names and the Reviews-first flow (EN + AR)',()=>{
 const g={en:guide('DEMO_GUIDE.md'),ar:guide('DEMO_GUIDE.ar.md')};
 for(const w of ['**Submit**','**Request approval**','Justification (optional)','Split the rest equally','**Reviews**'])assert.ok(g.en.includes(w),'EN: '+w);
 for(const w of ['**إرسال**','**طلب الاعتماد**','التبرير (اختياري)','وزّع الباقي بالتساوي','**المراجعات**'])assert.ok(g.ar.includes(w),'AR: '+w);
 // step 5 is "Request approval" (in Reviews for those with people below), step 6 is Reviews and Send back
 for(const [loc,m,a,b] of [['en',en,'Request approval','Reviews'],['ar',ar,'طلب الاعتماد','المراجعات']]){
  assert.equal(m['demo.step.5.title'],a,loc);assert.ok(m['demo.step.5.body'].includes(b),loc+': step 5 points to Reviews');assert.ok(m['demo.step.6.title'].includes(b),loc);
  assert.ok(m['demo.step.3.body'].includes(loc==='en'?'Submit':'إرسال'),loc+': step 3 ends with Submit');}
});
