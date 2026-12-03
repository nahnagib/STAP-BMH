// Target allocation redesign (D-71): sanity warnings and volume input (engine), the data the full-width page needs
// (path, child summary, scope ASP, a child's own balance, the no-target reason) and volume saved at the scope ASP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,fixed} from '../lib/engine/decimal.mjs';
import {planFromInput,planWarnings,CalcError} from '../lib/engine/calc.mjs';
import {validateConfig,planWarningOf,DEFAULT_CONFIG} from '../lib/cycle/config.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

const TH={abovePct:'50',belowPct:'30',volumeRatio:'10'};
const codes=w=>w.map(x=>x.code);
test('engine: warnings above +50 % / below −30 % of the forecast, else Closed; never on missing data', ()=>{
 assert.deepEqual(codes(planWarnings({value:'160',forecast:'100'},TH)),['ABOVE']);
 assert.deepEqual(codes(planWarnings({value:'150',forecast:'100'},TH)),[],'exactly +50 % is not above');
 assert.deepEqual(codes(planWarnings({value:'65',forecast:'100'},TH)),['BELOW']);
 assert.deepEqual(codes(planWarnings({value:'70',forecast:'100'},TH)),[]);
 const w=planWarnings({value:'200',forecast:null,closed:'100'},TH);assert.equal(w[0].basis,'CLOSED');assert.equal(fixed(w[0].pct,2),'100.00');
 assert.deepEqual(planWarnings({value:null,forecast:'100'},TH),[]);assert.deepEqual(planWarnings({value:'5',forecast:null,closed:null},TH),[]);
 assert.deepEqual(planWarnings({value:'5',forecast:'0'},TH),[],'zero basis → no percentage, no warning');
});
test('engine: a typed volume ≥ 10 × the last volume looks like a value; a value never triggers it', ()=>{
 const w=planWarnings({value:'107125048',volume:'1700000',typed:'volume',forecast:'1541384',lastVolume:'28108.65'},TH);
 assert.ok(codes(w).includes('VOLUME_LOOKS_LIKE_VALUE'));assert.equal(fixed(w.find(x=>x.code==='VOLUME_LOOKS_LIKE_VALUE').ratio,0),'60');
 assert.ok(!codes(planWarnings({value:'1700000',volume:'26977.82',typed:'value',forecast:'1541384',lastVolume:'28108.65'},TH)).includes('VOLUME_LOOKS_LIKE_VALUE'));
 assert.ok(!codes(planWarnings({value:'900',volume:'9',typed:'volume',lastVolume:'1'},{...TH,volumeRatio:'10'})).includes('VOLUME_LOOKS_LIKE_VALUE'),'9× is below 10×');
});
test('engine: value from a typed volume at the scope ASP, at the money precision', ()=>{
 const p=planFromInput({volume:'1000'},'63.014733');assert.equal(fixed(p.value,2),'63014.73');assert.equal(p.typed,'volume');
 assert.equal(fixed(p.volume,6),fixed(D('63014.73')*10n**18n/D('63.014733'),6));
 assert.equal(fixed(planFromInput({value:'1700000'},'63.014733').volume,6),'26977.818029');
 assert.equal(planFromInput({},'50'),null);
 assert.throws(()=>planFromInput({volume:'10'},null),CalcError);assert.throws(()=>planFromInput({volume:'-1'},'5'),CalcError);
});
test('configuration: warning thresholds default to 50 / 30 / 10 and are validated', ()=>{
 assert.deepEqual(DEFAULT_CONFIG.planWarning,TH);assert.deepEqual(planWarningOf({}),TH,'cycles saved before D-71 get the defaults');
 assert.equal(validateConfig({planWarning:{abovePct:'40'}}).planWarning.abovePct,'40');
 assert.throws(()=>validateConfig({planWarning:{belowPct:'-5'}}));assert.throws(()=>validateConfig({planWarning:{volumeRatio:'x'}}));
});

let W,S;
test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);});
test('the page data: breadcrumb path, child summary, scope ASP and the no-target reason', async()=>{
 const dir=await W.director(42),cell=W.cell('MAJAAL','B2C');
 const t=await W.table(dir.id,cell,S.Mohamed);
 assert.deepEqual(t.path,[]);assert.equal(t.scopeAsp,'50.000000','the director’s ASP = the reference ASP');assert.deepEqual(t.planWarning,TH);
 assert.equal(t.summary.childType,'TEAM');assert.ok(t.summary.scopes>0);assert.equal(t.summary.submitted,0);assert.equal(t.noTarget,null);
 const team=t.rows.find(r=>r.isScope);
 const tt=await W.table(team.id,cell,S.Mohamed);
 assert.deepEqual(tt.path.map(p=>p.id),[dir.id]);assert.equal(tt.noTarget.parent.id,dir.id,'a team without a target says who assigns it');
 assert.equal(tt.balance.status,'NO_TARGET');
});
test('a volume is saved at the scope ASP; the audit says it was typed as volume', async()=>{
 const dir=await W.director(42),cell=W.cell('MAJAAL','B2C'),t=await W.table(dir.id,cell,S.Mohamed);
 const team=t.rows.find(r=>r.isScope);
 const r=await W.allocate(dir.id,cell,[{child:team.id,volume:'1000',justification:'volume test'}],S.Mohamed);
 assert.equal(r.balance.distributed,'1000.000000');assert.equal(r.balance.worth.distributed,'50000.000000');   // D-119: the bar is in volume
 const a=(await W.table(dir.id,cell,S.Mohamed)).rows.find(x=>x.id===team.id).plan;
 assert.equal(a.value,'50000.000000');assert.equal(a.volume,'1000.000000');assert.equal(a.asp,'50.000000');
 const audit=(await query("SELECT after FROM audit_event WHERE cycle_id=$1 AND action='ALLOCATION_SAVED' ORDER BY created_at DESC LIMIT 1",[W.id])).rows[0].after;
 assert.equal(audit.find(x=>x.child===team.id).typed,'volume');
 await W.allocate(dir.id,cell,[{child:team.id,volume:'-5'}],S.Mohamed,{expect:422});
});
test('a team whose people hold more than its target shows as over-allocated on the parent page', async()=>{
 const dir=await W.director(42),cell=W.cell('TIKA','B2C'),team=await W.team('TK-TRI-BC-01');
 await W.allocate(dir.id,cell,[{child:team.id,volume:'250',justification:'test'}],S.Mohamed);
 await ok(W.post(`scopes/${team.id}/acting`,{action:'start'},S.Mohamed),'act as manager');
 const tt=await W.table(team.id,cell,S.Mohamed),person=tt.rows.find(r=>r.type==='EMPLOYEE_ASSIGNMENT');
 await W.allocate(team.id,cell,[{child:person.id,volume:'300',justification:'test'}],S.Mohamed);
 const row=(await W.table(dir.id,cell,S.Mohamed)).rows.find(r=>r.id===team.id);
 assert.equal(row.childBalance.status,'OVER_ALLOCATED');assert.equal(row.childBalance.remaining,'-50.000000');assert.equal(row.people,1);
 const p=(await W.table(team.id,cell,S.Mohamed)).rows.find(r=>r.id===person.id);
 assert.ok(Array.isArray(p.warnings));
});
test('act as manager (D-73): only for an empty slot, only by the nearest responsible superior, audited, and it can be stopped', async()=>{
 const cell=W.cell('TIKA','B2C'),team=await W.team('TK-TRI-BC-01'),tl=await W.team('MJ-BEN-BC-01');
 let t=await W.table(team.id,cell,S.Mohamed);assert.equal(t.node.slot.empty,true);assert.equal(t.node.slot.actingAs,'MANAGER');assert.ok(t.node.slot.acting,'still acting from the previous test');
 assert.equal((await W.post(`scopes/${tl.id}/acting`,{action:'start'},S.Mohamed)).status,409,'a team with a Team Leader cannot be taken over');
 assert.equal((await W.post(`scopes/${team.id}/acting`,{action:'start'},S.Samar)).status,403,'outside her scope');
 const dirRows=(await W.table((await W.director(42)).id,cell,S.Mohamed)).rows;assert.ok(dirRows.every(r=>r.type!=='EMPLOYEE_ASSIGNMENT'),'the director page lists teams only');
 await ok(W.post(`scopes/${team.id}/acting`,{action:'stop'},S.Mohamed),'stop');
 t=await W.table(team.id,cell,S.Mohamed);assert.equal(t.editable,false);assert.equal(t.node.slot.acting,null);assert.equal(t.node.slot.canAct,true);
 assert.equal((await W.post(`scopes/${team.id}/allocations`,{cell,version:t.scope.version,rows:[]},S.Mohamed)).status,403,'read-only again');
 assert.equal(t.rows[0].plan.value,'12000.000000','stopping keeps the saved figures');
 const audit=(await query("SELECT action,acting_role,after FROM audit_event WHERE cycle_id=$1 AND entity_id=$2 AND action LIKE 'ACTING_%' ORDER BY created_at",[W.id,team.id])).rows;
 assert.deepEqual(audit.map(a=>a.action),['ACTING_STARTED','ACTING_ENDED']);assert.equal(audit[0].acting_role,'Director');
 // a filled slot ends acting: once the team has a responsible person, the open period is ignored
 await ok(W.post(`scopes/${team.id}/acting`,{action:'start'},S.Mohamed),'again');
 await query('UPDATE org_node SET responsible_employee_key=7 WHERE id=$1',[team.id]);
 const t2=await W.table(team.id,cell,S.Mohamed);assert.equal(t2.node.slot.empty,false);assert.equal(t2.editable,false);
 await query('UPDATE org_node SET responsible_employee_key=NULL WHERE id=$1',[team.id]);
});
test('approvers see flagged rows; a difference from the forecast never blocks a save (D-72)', async()=>{
 const dir=await W.director(42),cell=W.cell('MAJAAL','B2C'),t=await W.table(dir.id,cell,S.Mohamed),team=t.rows.find(r=>r.isScope&&r.columns.forecast.value);
 const huge=String(Math.round(Number(team.columns.forecast.value)*3));
 await W.allocate(dir.id,cell,[{child:team.id,value:huge}],S.Mohamed);
 const row=(await W.table(dir.id,cell,S.Mohamed)).rows.find(r=>r.id===team.id);assert.equal(row.warnings[0].code,'ABOVE');
 const box=await ok(W.get('approvals',S.Admin),'inbox');assert.ok(box.flags.some(f=>f.node===team.id&&f.code==='ABOVE'));
});
test('the page lists every reason Submit is not possible yet, and a refused Submit gives the same reasons (D-74, D-75, D-83)', async()=>{
 const dir=await W.director(42),cell=W.cell('TIKA','B2C'),t=await W.table(dir.id,cell,S.Mohamed);
 const b=t.submit.blockers;
 assert.ok(b.length>=1);
 assert.ok(b.every(x=>['NOT_RECONCILED','NO_ASSIGNED_TARGET','CHILD_NOT_APPROVED'].includes(x.code)),'only the value rule and the levels below block: '+b.map(x=>x.code));
 assert.ok(b.every(x=>x.messages?.en&&x.messages?.ar),'every reason in both languages');
 const nr=b.find(x=>x.code==='NOT_RECONCILED');
 if(nr){assert.ok(['OVER','UNDER'].includes(nr.direction));assert.ok(nr.amount&&nr.company&&nr.channel);}
 assert.ok(b.filter(x=>x.code==='CHILD_NOT_APPROVED').every(x=>x.child?.id&&x.child?.name),'each team it waits for is named (D-83)');
 assert.ok(Array.isArray(t.submit.flags),'flags are listed apart');
 const r=await W.submit(dir.id,S.Mohamed);
 assert.equal(r.status,422);assert.notEqual(r.body.error,'The scope cannot be submitted yet.','no generic message');
 assert.deepEqual(r.body.details.problems.map(x=>x.code).sort(),b.map(x=>x.code).sort(),'same list as the page');
 const team=await W.team('TK-TRI-BC-01'),tt=await W.table(team.id,cell,S.Mohamed);
 assert.ok(!tt.submit.blockers.some(x=>x.code==='SUBMITTED_WITH_PARENT'),'a team worked while acting is submitted on its own');
 const other=await W.table(dir.id,cell,S.Admin);assert.deepEqual(other.submit.blockers.map(x=>x.code),['NOT_OWNER']);
});
