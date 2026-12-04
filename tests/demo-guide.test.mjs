// The demo teaches today's process (SPLIT_FIXES D-138; v2 D-149): the guided steps and the team guides (EN + AR) use
// Submit (down), Request approval (up), Justification, Split the rest equally, Fill for me, Reviews, "Me (my own sales)"
// and the CCO's final approval — and never the old names, a CFO / CEO step or "acting". The "What is this page?" line
// is shown only in the demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {en,ar} from '../lib/i18n/messages.mjs';

const root=path.resolve(import.meta.dirname,'..');
const guide=f=>fs.readFileSync(path.join(root,'docs',f),'utf8');
const OLD=['Send it to the team','Send to my team','Submit my plan','Submit up','أرسله إلى الفريق','أرسل إلى فريقي','أرسل خطتي','الرفع إلى الأعلى'];
const GONE=[/\bCFO\b/,/\bCEO\b/,/\bacting\b/i,/\bact as\b/i,/المدير المالي/,/الرئيس التنفيذي/,/بالإنابة/];
const demoTexts=m=>Object.entries(m).filter(([k])=>/^demo\./.test(k));

test('the demo texts and the guides never use the old names, a CFO / CEO or "acting" (EN + AR)',()=>{
 for(const [loc,m] of [['en',en],['ar',ar]])for(const [k,v] of demoTexts(m)){for(const o of OLD)assert.ok(!v.includes(o),`${loc} ${k}: "${o}"`);for(const g of GONE)assert.ok(!g.test(v),`${loc} ${k}: ${g}`);}
 for(const f of ['DEMO_GUIDE.md','DEMO_GUIDE.ar.md']){const s=guide(f);for(const o of OLD)assert.ok(!s.includes(o),`${f}: "${o}"`);for(const g of GONE)assert.ok(!g.test(s),`${f}: ${g}`);}
});
test('the guides teach today\'s process with the app\'s own words (EN + AR)',()=>{
 const g={en:guide('DEMO_GUIDE.md'),ar:guide('DEMO_GUIDE.ar.md')};
 for(const k of ['sv.send','sv.rest','sv.fill','menu.reviews','sv.me','demo.reset','demo.exit','demo.continue'])assert.ok(g.en.includes(en[k]),'EN: '+en[k]);
 for(const k of ['sv.send','sv.rest','sv.fill','menu.reviews','sv.me','demo.reset','demo.exit','demo.continue'])assert.ok(g.ar.includes(ar[k]),'AR: '+ar[k]);
 for(const w of ['**Request approval**','Justification (optional)','CCO gives the final approval'])assert.ok(g.en.includes(w),'EN: '+w);
 for(const w of ['**طلب الاعتماد**','التبرير (اختياري)','الاعتماد النهائي'])assert.ok(g.ar.includes(w),'AR: '+w);
 for(let n=1;n<=9;n++){assert.ok(en[`demo.step.${n}.title`]&&ar[`demo.step.${n}.title`],'step '+n);assert.ok(en[`demo.map.${n}`]&&ar[`demo.map.${n}`]);}
 assert.match(en['demo.step.4.body'],/Me \(my own sales\)/);assert.match(en['demo.step.8.title'],/CCO/);
});
test('"What is this page?" shows only in the demo, for every menu page',()=>{
 const shell=fs.readFileSync(path.join(root,'app','shell.js'),'utf8');
 assert.match(shell,/\{demo&&view&&t\('demo\.help\.'\+view\)/,'only when the shell runs the demo');
 for(const v of ['home','setup','data','users','audit','team','split','reviews','monthly','approve','explore','mytarget'])assert.ok(en['demo.help.'+v]&&ar['demo.help.'+v],v);
 assert.equal(en['demo.help.reviews'],'Plans your people sent you. Open one, approve or send back.');
});
