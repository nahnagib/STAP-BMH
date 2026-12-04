// Phase E: monthly reports at every level (aggregated from employee rows), dashboard KPIs, audit trail filters and
// scope, a salesperson's own targets, the Excel export.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {passwordHash} from '../lib/auth.mjs';
import {D,fixed,sum} from '../lib/engine/decimal.mjs';
import {cycleWorld,completeWorkforce,allocateAll,submitLeaderless,ok,call,FULL_CHAIN} from './cycle-world.mjs';

let W,S;
// Bottom-up approvals and the executive chain, quickly.
async function finalize(){
 const sub=(id,s)=>ok(W.submit(id,s),'submit'),app=(id,s)=>ok(W.post(`scopes/${id}/approve`,{},s),'approve');
 const team=await W.team('MJ-BEN-BC-01');await sub(team.id,S.Samar);await app(team.id,S.Mohamed);
 await submitLeaderless(W);   // the teams first, then their managers (D-83)
 for(const [k,s] of [[53,S.Muhaned],[37,S.Marwan],[34,S.Ibrahim]]){const m=await W.node(n=>n.type==='MANAGER'&&n.responsible===k);await sub(m.id,s);await app(m.id,S.Mustapha);}
await sub((await W.director(54)).id,S.Mustapha);await sub((await W.director(42)).id,S.Mohamed);
 await ok(W.post('gate',{},S.Admin),'gate');for(const r of ['CCO','CFO','CEO'])await ok(W.post('executive/approve',{},S[r]),r);
}
test.before(async()=>{
 W=await cycleWorld({chain:FULL_CHAIN});/* D-141: the three-step chain is the configured switch back */S=W.S;await completeWorkforce(W);await allocateAll(W);
 assert.equal((await ok(W.get('monthly',S.Admin),'before')).finalized,false);
 await finalize();
 // a salesperson login for Abdurrahman (7)
 const u=(await query("INSERT INTO app_user(external_code,display_name,email) VALUES('T-SP7','Abdurrahman Laayrij','abdurrahman@test.local') RETURNING id")).rows[0];
 await query("INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,'Salesperson',7)",[u.id]);
 await query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2)',[u.id,await passwordHash('salesperson-password-1')]);
 const l=await call('login',{method:'POST',data:{email:'abdurrahman@test.local',password:'salesperson-password-1'}}),se=await call('session',{s:{cookie:l.cookie,role:'Salesperson'}});
 S.Seller={cookie:l.cookie,csrf:se.body.csrf,role:'Salesperson'};
});

test('monthly reports at every level add up to the same group total, month by month', async()=>{
 const totals={};
 for(const level of ['employee','team','manager','director','company','channel','group']){
  const r=await ok(W.get('monthly?level='+level,S.Admin),level);assert.equal(r.finalized,true);
  totals[level]=fixed(sum(r.rows.map(x=>D(x.annual.value))),2);
  for(const x of r.rows)assert.equal(fixed(sum(x.months.map(m=>D(m.value))),2),fixed(D(x.annual.value),2),`${level} ${x.name}`);
 }
 assert.deepEqual(new Set(Object.values(totals)),new Set(['1300000.00']));
 const g=await ok(W.get('monthly?level=group',S.Admin),'group');assert.equal(g.rows.length,1);
});
test('scope: a Team Leader sees her team only; a salesperson sees only himself', async()=>{
 const samar=await ok(W.get('monthly?level=employee',S.Samar),'samar');
 assert.deepEqual(samar.rows.map(r=>r.name).sort(),['Mohammad Al-Araibi','Samar Elarebi','Showroom seller']);
 const mine=await ok(W.get('mine',S.Seller),'mine');
 assert.equal(mine.rows.length,1);assert.equal(mine.rows[0].name,'Abdurrahman Laayrij');assert.equal(mine.rows[0].months.length,12);
 assert.equal(mine.rows[0].forecast,undefined,'forecast hidden from salespeople unless the cycle allows it (D-37)');
 assert.equal((await W.get('monthly?level=employee',S.Seller)).status,200);
 assert.equal((await ok(W.get('monthly?level=employee',S.Seller),'seller')).rows.length,1);
 assert.equal((await W.get('audit',S.Seller)).status,403);
 assert.equal((await W.get('dashboard',S.Seller)).status,200);
});
test('dashboard KPIs come from the same rows as the table', async()=>{
 const d=await ok(W.get('dashboard',S.CEO),'dashboard');
 assert.equal(d.kpis.reference,'1300000.000000');assert.equal(d.kpis.plan,'1300000.000000');assert.equal(d.kpis.allocationCompletionPct,'100.000000');
 assert.equal(d.kpis.headcount,9);assert.equal(d.kpis.plannedHires,1);assert.equal(d.kpis.actual2024,null,'missing ≠ zero');
 assert.equal(d.kpis.approvalProgress.approved,d.kpis.approvalProgress.total);
 assert.equal(fixed(sum(d.charts.byCompany.map(x=>D(x.plan))),2),'1300000.00');assert.equal(fixed(sum(d.charts.byChannel.map(x=>D(x.plan))),2),'1300000.00');
 assert.equal(d.charts.monthly.length,12);assert.equal(fixed(sum(d.charts.monthly.map(D)),2),'1300000.00');
 const b2c=await ok(W.get('dashboard',S.Mohamed),'b2c');assert.equal(b2c.kpis.reference,'400000.000000');
});
test('audit trail: filters and scope', async()=>{
 const all=await ok(W.get('audit',S.Admin),'audit');assert.ok(all.rows.length>20);
 const f=await ok(W.get('audit?action=CYCLE_FINALIZED',S.CFO),'filtered');assert.equal(f.rows.length,1);assert.equal(f.rows[0].acting_role,'CEO');
 const mine=await ok(W.get('audit',S.Marwan),'manager');
 assert.ok(mine.rows.length>0&&mine.rows.length<all.rows.length);
});
test('the monthly export is an Excel workbook', async()=>{
 const r=await W.get('monthly/export?level=team',S.Admin);assert.equal(r.status,200);
});
