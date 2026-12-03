// Phase C: Admin setup and the reconciled matrix, launch validation, workforce planning and its gate, top-down
// allocation with the Balance Bar over the variable hierarchy, assist actions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,sum,fixed} from '../lib/engine/decimal.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

let W,S;
test.before(async()=>{W=await cycleWorld({launch:false});S=W.S;});

test('matrix: company, channel and group totals are computed only (VOLUME_PLAN Part 2b); volume per company, never across companies', async()=>{
 assert.equal((await W.get('matrix',S.Mohamed)).status,403);
 const m=await W.setReferences(W.references,{GROUP:'1200000'});   // a typed total is ignored: totals cannot disagree
 assert.equal(m.byCompany.MAJAAL.value,'800000.000000');assert.equal(m.byChannel.B2B.value,'900000.000000');assert.equal(m.group.value,'1300000.000000');
 const MJB2B=m.cells.find(c=>c.company==='MAJAAL'&&c.channel==='B2B');assert.equal(MJB2B.volume,'5000.000000');   // 500,000 / 100
 assert.equal(m.byCompany.MAJAAL.volume,'11000.000000','within one company the volumes add up');
 assert.equal(m.byChannel.B2B.volume,null,'Majaal + Tika: value only');assert.equal(m.group.volume,null);
 assert.equal(m.ok,true);assert.ok(!m.checks.some(c=>c.code.startsWith('INDEPENDENT')));
 const r=await ok(W.get('readiness',S.Admin),'readiness');
 assert.equal(r.ok,false);
 assert.deepEqual(r.checks.filter(c=>!c.ok).map(c=>c.code).sort(),['HISTORICAL_DATA']);
 assert.equal((await W.post('launch',{version:await W.version()},S.Admin)).status,422);
 assert.equal((await W.post('references',{version:await W.version(),cells:[{cell:W.cell('TIKA','B2C'),value:'-5',asp:'40'}]},S.Admin)).status,422);
 assert.equal((await W.post('references',{version:await W.version(),cells:[{cell:W.cell('TIKA','B2C'),value:'5',asp:'0'}]},S.Admin)).status,422);
});
test('launch: blocked until provisional data is accepted (D-09); then reference v1 frozen and director workspaces created', async()=>{
 await W.setReferences(W.references,{GROUP:'1300000'});
 assert.equal((await W.post('accept-provisional',{version:await W.version()},S.Admin)).status,422);   // comment required
 await ok(W.post('accept-provisional',{version:await W.version(),comment:'December arrives later'},S.Admin),'accept');
 const r=await ok(W.get('readiness',S.Admin),'readiness');assert.equal(r.ok,true,JSON.stringify(r.checks.filter(c=>!c.ok)));
 await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 assert.equal((await W.read()).cycle.status,'WORKFORCE_PLANNING');
 // D-82: still editable after launch while nothing is submitted; the directors' assigned targets follow
 const changed=W.references.MAJAAL.B2C;await W.setReferences({...W.references,MAJAAL:{...W.references.MAJAAL,B2C:['310000','50']}});
 {const b=(await W.table((await W.director(42)).id,W.cell('MAJAAL','B2C'),S.Mohamed)).balance;   // D-119: assigned volume = value ÷ ASP
  assert.equal(b.assigned,'6200.000000');assert.equal(b.worth.assigned,'310000.000000');assert.equal(b.basis,'VOLUME');}
 await W.setReferences({...W.references,MAJAAL:{...W.references.MAJAAL,B2C:changed}});
 const d=await W.director(42),t=await W.table(d.id,W.cell('MAJAAL','B2C'),S.Mohamed);
 assert.equal(t.balance.assigned,'6000.000000');assert.equal(t.balance.worth.assigned,'300000.000000');assert.equal(t.balance.referenceAsp,'50.000000');
 assert.equal((await query('SELECT bool_and(frozen) f FROM reference_target WHERE cycle_id=$1',[W.id])).rows[0].f,true);
});
test('workforce: directors plan their own channel only; TLs come from the team; allocation is locked until both complete', async()=>{
 const team=await W.team('MJ-BEN-BC-01'),b2b=await W.team('MJ-EST-BB');
 {const r=await W.post('workforce/hires',{city:'Benghazi',title:'x',parent:team.id,grade:'Senior',joiningDate:'2027-03-15'},S.Mustapha);assert.equal(r.status,403,JSON.stringify(r.body));}
 assert.equal((await W.post('workforce/hires',{city:'Benghazi',title:'x',parent:b2b.id,grade:'Senior',joiningDate:'2027-03-15'},S.Mohamed)).status,403);
 assert.equal((await W.post('workforce/hires',{city:'Benghazi',title:'x',parent:team.id,grade:'Lead',joiningDate:'2027-03-15'},S.Mohamed)).status,422);
 const d=await W.director(42);
 const nt=await ok(W.post('workforce/teams',{name:'New Tika showroom',parent:d.id,companyId:W.cells.find(c=>c.company==='TIKA').companyId},S.Mohamed),'team');
 const samar=(await W.org()).find(n=>n.name==='Samar Elarebi');
 assert.equal((await W.post(`workforce/team-leader/${nt.id}`,{member:samar.member,version:1},S.Mohamed)).status,422);   // not a member of the team
 const wf=await ok(W.get('workforce',S.Mohamed),'workforce');
 assert.equal(wf.channels.length,1);assert.ok(wf.channels[0].members.every(m=>m.channelId===d.channelId));
 assert.equal((await W.get('workforce',S.Samar)).status,403);
 // allocation is not open yet
 assert.equal((await W.post(`scopes/${d.id}/allocations`,{cell:W.cell('MAJAAL','B2C'),version:1,rows:[]},S.Mohamed)).status,409);
 const r=await completeWorkforce(W);
 assert.equal(r.unlocked,true);
 const c=(await W.read()).cycle;assert.equal(c.status,'TARGET_ALLOCATION');
 assert.equal((await W.post('workforce/hires',{city:'Benghazi',title:'late',parent:team.id,grade:'Mid',joiningDate:'2027-05-01'},S.Mohamed)).status,409);
 const hire=wf.channels[0].members.length+1;
 const wf2=await ok(W.get('workforce',S.Mohamed),'workforce');assert.equal(wf2.channels[0].members.length,hire);
 const planned=wf2.channels[0].members.find(m=>m.kind==='PLANNED');
 assert.deepEqual([planned.effectiveMonths,planned.targetStart,planned.strengthScore,planned.category],[6,'2027-07-01','0.675000','C']);   // Senior 1.35 (D-111) × 6 / 12
});
test('allocation authority follows the hierarchy: director → teams; TL → team members; TL-less team only while the director acts for it', async()=>{
 const d=await W.director(42),cell=W.cell('MAJAAL','B2C'),team=await W.team('MJ-BEN-BC-01'),own=await W.team('MJ-BEN-BC-05');
 assert.equal((await W.post(`scopes/${d.id}/allocations`,{cell,version:1,rows:[]},S.Samar)).status,403);
 // D-72: a large deviation from the forecast never blocks; a comment is optional and the row is flagged
 const saved=await W.allocate(d.id,cell,[{child:team.id,volume:'5000'},{child:own.id,volume:'1000',justification:'Director quota'}],S.Mohamed);
 assert.equal(saved.balance.status,'FULLY_ALLOCATED');assert.equal(saved.balance.remaining,'0.000000');
 assert.equal(saved.status,'IN_PROGRESS');   // the TIKA-B2C cell is not allocated yet
 const tt=await W.table(d.id,cell,S.Mohamed);
 const row=tt.rows.find(x=>x.id===team.id);assert.equal(row.plan.value,'250000.000000');assert.equal(row.plan.volume,'5000.000000');assert.equal(row.plan.asp,'50.000000');
 assert.ok(row.columns.forecast.value&&row.columns.closed.value&&row.columns.actual2025.value);assert.equal(row.columns.actual2024.value,null);
 // the Team Leader now allocates her team, including her own personal target
 const st=await W.table(team.id,cell,S.Samar);
 assert.equal(st.balance.assigned,'5000.000000');assert.equal(st.balance.worth.assigned,'250000.000000');assert.equal(st.editable,true);
 assert.equal((await W.post(`scopes/${team.id}/allocations`,{cell,version:st.scope.version,rows:[]},S.Mohamed)).status,403);   // the director does not allocate inside a TL's team
 assert.deepEqual(st.rows.map(r=>r.type).sort(),['EMPLOYEE_ASSIGNMENT','EMPLOYEE_ASSIGNMENT','EMPLOYEE_ASSIGNMENT']);
 // TL-less team TK-TRI-BC-01: read-only for the director until they act as its manager (D-73)
 const tk=await W.team('TK-TRI-BC-01'),tc=W.cell('TIKA','B2C');
 const tt2=await W.table(tk.id,tc,S.Mohamed);assert.equal(tt2.node.owner.delegated,true);assert.equal(tt2.editable,false);assert.equal(tt2.node.slot.canAct,true);
 await ok(W.post(`scopes/${tk.id}/acting`,{action:'start'},S.Mohamed),'act');
 assert.equal((await W.table(tk.id,tc,S.Mohamed)).editable,true);
});
test('Balance Bar: under / over allocation, weighted planned ASP, negative and stale writes rejected', async()=>{
 const team=await W.team('MJ-BEN-BC-01'),cell=W.cell('MAJAAL','B2C'),t=await W.table(team.id,cell,S.Samar);
 const [a,b,c]=t.rows;
 // D-119: the bar is in volume (5,000 units assigned); the value is what the split volume is worth at each row's ASP
 const under=await W.allocate(team.id,cell,[{child:a.id,volume:'2000',justification:'j'},{child:b.id,volume:'1000',justification:'j'}],S.Samar);
 assert.equal(under.balance.status,'UNDER_ALLOCATED');assert.equal(under.balance.remaining,'2000.000000');assert.equal(under.balance.completion,'60.000000');
 assert.equal(under.balance.plannedAsp,'50.000000');assert.equal(under.balance.worth.distributed,'150000.000000');assert.equal(under.balance.worth.gap,'-100000.000000');
 await W.allocate(team.id,cell,[{child:a.id,volume:'2000',asp:'40',justification:'j'}],S.Samar,{expect:422});   // the ASP 2027 is locked
 const over=await W.allocate(team.id,cell,[{child:c.id,volume:'3000',justification:'j'}],S.Samar);
 assert.equal(over.balance.status,'OVER_ALLOCATED');assert.equal(over.balance.remaining,'-1000.000000');
 await W.allocate(team.id,cell,[{child:c.id,volume:'-1'}],S.Samar,{expect:422});
 const stale=await W.post(`scopes/${team.id}/allocations`,{cell,version:1,rows:[]},S.Samar);assert.equal(stale.status,409);
});
test('assist actions preview exact splits and never save', async()=>{
 const team=await W.team('MJ-BEN-BC-01'),cell=W.cell('MAJAAL','B2C');
 const before=await W.table(team.id,cell,S.Samar);
 for(const method of ['ACCEPT_PROGNOSIS','HISTORY','EQUAL']){
  const p=await ok(W.post(`scopes/${team.id}/assist`,{cell,method},S.Samar),method);
  assert.equal(fixed(sum(p.rows.map(r=>D(r.volume))),2),'5000.00',method);   // D-119: the assigned volume, exactly
 }
 const eq=await ok(W.post(`scopes/${team.id}/assist`,{cell,method:'EQUAL'},S.Samar),'equal');
 assert.deepEqual(eq.rows.map(r=>r.volume).sort(),['1666.660000','1666.660000','1666.680000'],'the rounding goes to the largest row (D-11)');
 assert.deepEqual(eq.rows.map(r=>r.value).sort(),['83333.000000','83333.000000','83334.000000'],'each worth volume × ASP 50');
 assert.equal((await W.post(`scopes/${team.id}/assist`,{cell,method:'USE_FORECAST'},S.Samar)).status,422,'the old options are gone (D-128)');
 const after=await W.table(team.id,cell,S.Samar);
 assert.deepEqual(after.rows.map(r=>r.plan?.volume),before.rows.map(r=>r.plan?.volume));
 assert.equal((await W.post(`scopes/${team.id}/assist`,{cell,method:'EQUAL'},S.Mohamed)).status,403);
});
test('every allocation change is audited with before and after', async()=>{
 const a=(await query("SELECT before,after FROM audit_event WHERE cycle_id=$1 AND action='ALLOCATION_SAVED' ORDER BY created_at",[W.id])).rows;
 assert.equal(a.length,3);assert.ok(a.every(x=>Array.isArray(x.before)&&Array.isArray(x.after)));
});
