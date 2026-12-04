// UX slice 8 (D-93): the Admin setup wizard. Pure: each step's state (done / missing with what is missing / warn /
// locked) from the server's setup checklist. API: the matrix preview gives live totals without saving; references
// are not frozen before launch; launch freezes the reference version; a change after launch makes a new frozen
// version (the full D-83 send-back is in cycle-submit-gate.test.mjs "rule 5" and cycle-allocation.test.mjs "launch").
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {wizardFor,WIZARD_STEPS,menuFor,menuTarget} from '../lib/ux/flow.mjs';
import {MESSAGES} from '../lib/i18n/messages.mjs';
import {decimalInput} from '../lib/format.mjs';
import {cycleWorld,ok} from './cycle-world.mjs';

const st=w=>Object.fromEntries(w.steps.map(s=>[s.key,s.state]));
const keys=s=>s.items.map(i=>i.key);
const guide=(over={},extra={})=>{
 const base={HISTORY:{status:'DONE'},CONFIG:{status:'DONE',configVersion:2},MATRIX:{status:'DONE',missingTargets:0,missingAsps:0,cells:4,reconciled:true},
  APPROVERS:{status:'DONE',missingExecutives:[],dualExecutive:false,directorsWithoutLogin:[],organisationErrors:0},FORECAST:{status:'OPTIONAL',run:null},
  PROVISIONAL:{status:'NOT_NEEDED',cutoff:'2026-12-11',effectiveCutoff:'2026-12-11'},LAUNCH:{status:'TODO',blockers:[]}};
 const m={...base,...over};
 return {status:'ADMIN_SETUP',steps:Object.entries(m).map(([code,s])=>({code,...s})),ready:!Object.values(m).some(s=>['TODO','BLOCKED'].includes(s.status)&&s!==m.CONFIG&&s!==m.LAUNCH),
  seasonality:{cells:[{cell:'a',company:'TIKA',channel:'B2B',level:'COMPANY_CHANNEL',lowConfidence:false}]},...extra};
};

test('wizard: six steps in the spec order; the Setup menu opens it', ()=>{
 assert.deepEqual(WIZARD_STEPS,['settings','history','references','seasonality','people','launch']);
 assert.deepEqual(menuFor('Admin').map(x=>x.id),['home','setup','data','users','audit']);   // REVIEWS_CCO Part 6
 assert.deepEqual(menuTarget('setup'),{view:'cycle',tab:'wizard'});
});
test('wizard: a draft plan — only "Begin setup" is open, the rest is locked', ()=>{
 const w=wizardFor({status:'DRAFT'});
 assert.deepEqual(st(w),{settings:'missing',history:'locked',references:'locked',seasonality:'locked',people:'locked',launch:'locked'});
 assert.equal(w.current,'settings');assert.equal(w.canLaunch,false);assert.deepEqual(keys(w.steps[0]),['wiz.miss.beginSetup']);
});
test('wizard: everything done → every step ✓ and Launch is ready', ()=>{
 const w=wizardFor({status:'ADMIN_SETUP',guide:guide()});
 assert.deepEqual(st(w),{settings:'done',history:'done',references:'done',seasonality:'done',people:'done',launch:'ready'});
 assert.equal(w.current,'launch');assert.equal(w.canLaunch,true);
});
test('wizard: each step says exactly what is missing', ()=>{
 const g=guide({HISTORY:{status:'DONE'},PROVISIONAL:{status:'TODO',cutoff:'2026-12-11',effectiveCutoff:'2026-11-30'},
  MATRIX:{status:'TODO',missingTargets:2,missingAsps:1,cells:4,reconciled:false},
  APPROVERS:{status:'TODO',missingExecutives:['CFO'],dualExecutive:true,directorsWithoutLogin:['B2C'],organisationErrors:3},
  LAUNCH:{status:'BLOCKED',blockers:['MATRIX','APPROVERS','PROVISIONAL']}});
 const w=wizardFor({status:'ADMIN_SETUP',guide:g}),s=k=>w.steps.find(x=>x.key===k);
 assert.deepEqual(st(w),{settings:'done',history:'missing',references:'missing',seasonality:'done',people:'missing',launch:'missing'});
 assert.equal(w.current,'history','the first step with something missing');
 assert.deepEqual(keys(s('history')),['wiz.miss.provisional']);assert.equal(s('history').items[0].vars.effective,'2026-11-30');
 assert.deepEqual(s('references').items,[{key:'wiz.miss.targets',vars:{n:2,cells:4}},{key:'wiz.miss.asps',vars:{n:1,cells:4}}]);
 assert.deepEqual(keys(s('people')),['wiz.miss.executives','wiz.miss.dual','wiz.miss.directors','wiz.miss.org']);
 assert.deepEqual(s('launch').blockedBy.sort(),['history','people','references']);assert.equal(w.canLaunch,false);
 // filled but not reconciled; no history at all
 const w2=wizardFor({status:'ADMIN_SETUP',guide:guide({HISTORY:{status:'BLOCKED'},MATRIX:{status:'TODO',missingTargets:0,missingAsps:0,cells:4,reconciled:false},LAUNCH:{status:'BLOCKED',blockers:['HISTORY','MATRIX']}})});
 assert.deepEqual(keys(w2.steps[1]),['wiz.miss.noHistory']);assert.deepEqual(keys(w2.steps[2]),['wiz.miss.reconcile']);
 // settings not yet saved: shown as missing, but not a launch blocker (the server decides)
 const w3=wizardFor({status:'ADMIN_SETUP',guide:guide({CONFIG:{status:'TODO',configVersion:1}})});
 assert.equal(st(w3).settings,'missing');assert.equal(w3.canLaunch,true);
});
test('wizard: weak seasonality warns without blocking launch', ()=>{
 const w=wizardFor({status:'ADMIN_SETUP',guide:guide({},{seasonality:{cells:[{cell:'a',company:'TIKA',channel:'B2B',level:'GROUP',lowConfidence:true},{cell:'b',company:'MAJAAL',channel:'B2C',level:null,lowConfidence:null}]}})});
 const s=w.steps.find(x=>x.key==='seasonality');
 assert.equal(s.state,'warn');assert.equal(s.blocking,false);assert.deepEqual(keys(s),['wiz.warn.fallback','wiz.warn.noProfile']);
 assert.equal(w.canLaunch,true);assert.equal(w.current,'launch');
});
test('wizard: after launch every step is ✓ and the launch step says the reference is frozen', ()=>{
 for(const status of ['WORKFORCE_PLANNING','TARGET_ALLOCATION','PENDING_CFO','FINALIZED']){
  const w=wizardFor({status,guide:{status,steps:[]}});
  assert.ok(w.steps.every(s=>s.state==='done'),status);assert.equal(w.launched,true);assert.equal(w.canLaunch,false);
  assert.deepEqual(keys(w.steps.at(-1)),['wiz.launched']);
 }
});
test('wizard texts exist in English and Arabic', ()=>{
 const used=['wiz.title','wiz.stepOf','wiz.back','wiz.next',...WIZARD_STEPS.map(k=>'wiz.step.'+k),...['done','missing','warn','ready','locked'].map(k=>'wiz.state.'+k),
  'wiz.miss.beginSetup','wiz.lock.beginSetup','wiz.miss.saveSettings','wiz.done.settings','wiz.miss.noHistory','wiz.miss.provisional','wiz.done.history','wiz.miss.targets','wiz.miss.asps',
  'wiz.miss.reconcile','wiz.done.references','wiz.warn.fallback','wiz.warn.noProfile','wiz.done.seasonality','wiz.miss.executives','wiz.miss.dual','wiz.miss.directors','wiz.miss.org',
  'wiz.miss.people','wiz.done.people','wiz.miss.finish','wiz.ready','wiz.launched','wiz.liveTotals','wiz.cellInvalid'];
 for(const k of used){assert.ok(MESSAGES.en[k],'en '+k);assert.ok(MESSAGES.ar[k],'ar '+k);assert.match(MESSAGES.ar[k],/[؀-ۿ]/,'ar '+k);}
});

test('matrix inputs keep every digit of a server decimal (the old pattern dropped one)', ()=>{
 const cases={'14890956.250000':'14890956.25','5371089.200000':'5371089.2','60000000.000000':'60000000','100.000000':'100','1000.500000':'1000.5','0.000000':'0','100':'100','10':'10','':''};
 for(const [i,o] of Object.entries(cases))assert.equal(decimalInput(i),o,i);
 assert.equal(decimalInput(null),'');
});

let W,S;
test('API: live matrix totals come from the server and save nothing; launch alone freezes the reference version', async()=>{
 W=await cycleWorld({launch:false});S=W.S;
 const cells=[{cell:W.cell('MAJAAL','B2B'),value:'500000',asp:'100'},{cell:W.cell('TIKA','B2C'),value:'abc',asp:'40'}];
 assert.equal((await W.post('references/preview',{cells},S.Mohamed)).status,403);
 const before=await ok(W.get('matrix',S.Admin),'matrix');
 const p=await ok(W.post('references/preview',{cells,independent:{GROUP:'400000'}},S.Admin),'preview');
 assert.equal(p.preview,true);
 const mj=p.cells.find(x=>x.company==='MAJAAL'&&x.channel==='B2B');assert.equal(mj.volume,'5000.000000','Volume = Value ÷ ASP on the server');
 assert.ok(p.cells.find(x=>x.company==='TIKA'&&x.channel==='B2C').error,'a value the engine rejects is flagged, not counted');
 assert.equal(p.group.value,null,'a missing cell keeps the total N/A (missing ≠ zero)');assert.equal(p.ok,false);
 const all=Object.entries(W.references).flatMap(([co,chs])=>Object.entries(chs).map(([ch,[value,asp]])=>({cell:W.cell(co,ch),value,asp})));
 const full=await ok(W.post('references/preview',{cells:all,independent:{GROUP:'1200000'}},S.Admin),'preview full');
 assert.equal(full.group.value,'1300000.000000');assert.equal(full.byCompany.MAJAAL.value,'800000.000000');
 assert.ok(!full.checks.some(c=>c.code.startsWith('INDEPENDENT')),'no typed totals (VOLUME_PLAN Part 2b)');assert.equal(full.group.volume,null,'no volume across companies');
 assert.deepEqual((await ok(W.get('matrix',S.Admin),'matrix 2')).cells,before.cells,'the preview saved nothing');
 // the wizard's references step: missing → done, from the server checklist
 const g1=await ok(W.get('guide',S.Admin),'guide');
 assert.equal(wizardFor({status:'ADMIN_SETUP',guide:g1}).steps.find(s=>s.key==='references').state,'missing');
 assert.ok(Array.isArray(g1.seasonality.cells)&&g1.seasonality.cells.length===4,'seasonality per company-channel');
 await W.setReferences(W.references,{GROUP:'1300000'});
 const g2=await ok(W.get('guide',S.Admin),'guide 2');
 assert.equal(wizardFor({status:'ADMIN_SETUP',guide:g2}).steps.find(s=>s.key==='references').state,'done');
 const frozen=async v=>(await query('SELECT bool_or(frozen) any,bool_and(frozen) all,count(*)::int n FROM reference_target WHERE cycle_id=$1 AND version=$2',[W.id,v])).rows[0];
 const v1=(await W.read()).cycle.referenceVersion;
 assert.equal((await frozen(v1)).any,false,'saving references before launch does not freeze them');
 if((await ok(W.get('readiness',S.Admin),'r')).provisional)await ok(W.post('accept-provisional',{version:await W.version(),comment:'December arrives later'},S.Admin),'accept');
 const g3=await ok(W.get('guide',S.Admin),'guide 3');assert.equal(wizardFor({status:'ADMIN_SETUP',guide:g3}).canLaunch,g3.ready);
 await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 const f=await frozen(v1);assert.equal(f.all,true,'launch freezes the reference version');assert.equal(f.n,4);
 // after launch: editing a reference creates a new frozen version and keeps the old one (D-83)
 await W.setReferences({...W.references,MAJAAL:{...W.references.MAJAAL,B2C:['310000','50']}});
 const v2=(await W.read()).cycle.referenceVersion;
 assert.equal(v2,v1+1,'a new reference version');
 assert.equal((await frozen(v2)).all,true);assert.equal((await frozen(v1)).n,4,'the launched version is kept');
 const g4=await ok(W.get('guide',S.Admin),'guide 4');
 assert.ok(wizardFor({status:(await W.read()).cycle.status,guide:g4}).launched);
});
