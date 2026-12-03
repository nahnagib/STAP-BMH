// VOLUME_PLAN Part 5 (D-125): "Add a new hire" — team required (company and segment come from the team), city and
// country (default Libya), the actual start date, the end of probation = start + probation months − 1 day (D-01) with
// an audited override, months with a target from the start date; the fields are on the row and in the Excel export.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {effectiveMonths} from '../lib/engine/forecast.mjs';
import {cycleWorld,ok,call} from './cycle-world.mjs';

let W,S,N={};
const wf=async()=>(await ok(W.get('workforce',S.Mohamed),'workforce')).channels[0];
test.before(async()=>{W=await cycleWorld();S=W.S;N.team=await W.team('MJ-BEN-BC-01');N.dir=await W.director(42);});

test('engine: the end of probation is start + months − 1 day; an override moves the first target month', ()=>{
 const e=effectiveMonths('2027-01-15',3,'DATE_BASED_FULL_MONTHS',2027);
 assert.equal(e.probationEnd,'2027-04-14');assert.equal(e.targetStart,'2027-05-01');assert.equal(e.months,8);
 const o=effectiveMonths('2027-01-15',3,'DATE_BASED_FULL_MONTHS',2027,null,'2027-02-28');
 assert.equal(o.probationEnd,'2027-02-28');assert.equal(o.targetStart,'2027-03-01');assert.equal(o.months,10);
});
test('a new hire needs a team and a city; company and segment come from the team; country defaults to Libya', async()=>{
 const base={title:'Showroom seller',grade:'Senior',joiningDate:'2027-01-15',city:'Benghazi'};
 const r1=await W.post('workforce/hires',{...base,parent:N.dir.id},S.Mohamed);assert.equal(r1.status,422);assert.equal(r1.body.details.code,'TEAM_REQUIRED');
 const r2=await W.post('workforce/hires',{...base,parent:N.team.id,city:''},S.Mohamed);assert.equal(r2.status,422);assert.equal(r2.body.details.code,'CITY_REQUIRED');
 const h=await ok(W.post('workforce/hires',{...base,parent:N.team.id,notes:'from the job fair'},S.Mohamed),'hire');
 const m=(await wf()).members.find(x=>x.id===h.id),team=(await wf()).structure.find(x=>x.id===N.team.id);
 assert.equal(m.parent,N.team.id);assert.equal(m.companyId,team.companyId);assert.equal(m.channelId,N.dir.channelId??m.channelId);
 assert.deepEqual([m.city,m.country,m.startDate,m.probationEnd,m.probationOverride,m.effectiveMonths,m.notes],['Benghazi','Libya','2027-01-15','2027-04-14',false,8,'from the job fair']);
 N.hire=m;
});
test('the end of probation can be set by hand (audited) and moves the months; back to the calculated one', async()=>{
 const bad=await W.post(`workforce/hires/${N.hire.id}`,{probationEnd:'2027-01-01',version:N.hire.version},S.Mohamed);assert.equal(bad.status,422,'before the start');
 await ok(W.post(`workforce/hires/${N.hire.id}`,{probationEnd:'2027-02-28',city:'Misrata',version:N.hire.version},S.Mohamed),'override');
 let m=(await wf()).members.find(x=>x.id===N.hire.id);
 assert.deepEqual([m.probationEnd,m.probationOverride,m.effectiveMonths,m.city],['2027-02-28',true,10,'Misrata']);
 const a=(await query("SELECT before,after FROM audit_event WHERE cycle_id=$1 AND action='PLANNED_HIRE_CHANGED' ORDER BY created_at DESC LIMIT 1",[W.id])).rows[0];
 assert.equal(a.before.probation_end_date,null);assert.equal(String(a.after.probation_end_date).slice(0,10),'2027-02-28');
 await ok(W.post(`workforce/hires/${N.hire.id}`,{probationEnd:null,version:m.version},S.Mohamed),'back to calculated');
 m=(await wf()).members.find(x=>x.id===N.hire.id);assert.deepEqual([m.probationEnd,m.probationOverride,m.effectiveMonths],['2027-04-14',false,8]);
});
test('the Excel export carries team, city, country, start and end of probation (dd/mm/yyyy)', async()=>{
 const {default:ExcelJS}=await import('exceljs'),{handle}=await import('../lib/api.mjs');
 const PORT=process.env.PORT||'4310',route=`cycles/${W.id}/workforce/export`;
 const res=await handle(new Request(`http://127.0.0.1:${PORT}/api/${route}`,{headers:{host:`127.0.0.1:${PORT}`,cookie:S.Mohamed.cookie,'x-stap-role':S.Mohamed.role}}),route.split('/'));
 assert.equal(res.status,200);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
 const rows=[];wb.worksheets[0].eachRow(r=>rows.push(r.values.slice(1)));
 assert.deepEqual(rows[0].slice(7,11),['City','Country','Start date','End of probation']);
 const h=rows.find(r=>r[0]==='Showroom seller');assert.deepEqual([h[2],h[7],h[8],h[9],h[10],h[11]],['فريق المعرض الرئيسي','Misrata','Libya','15/01/2027','14/04/2027',8]);
});
