// D-111 in the plan: with a top-down forecast, a Manager Plan typed as Value for a person gets Volume = Value ÷ that
// person's ASP 2027 (not the scope's ASP), and the Split screen offers the View calculation of that forecast.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {D,div,mul,fixed} from '../lib/engine/decimal.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

let W,S;
test.before(async()=>{
 W=await cycleWorld({launch:false});S=W.S;
 // the world has 2025–2026 only; the top-down rule needs 2024 too (same months as 2025)
 await query('INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) SELECT 2024,month,employee_key,team_key,revenue,volume FROM actual_salesperson_month WHERE year=2025');
 await ok(W.post('config',{version:await W.version(),config:{forecastMethod:'TOP_DOWN_TREND_2027'}},S.Admin),'top-down');
 await W.setReferences();
 await ok(W.post('accept-provisional',{version:await W.version(),comment:'December after the cutoff'},S.Admin),'accept');
 await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 await completeWorkforce(W);
});

test('a person typed in Volume is priced at their own ASP 2027 (value = volume × ASP, D-119); a team row at the weighted ASP of its people', async()=>{
 const run=(await query("SELECT r.id FROM cycle_forecast_run r JOIN plan_version v ON v.forecast_run_id=r.id JOIN planning_cycle c ON c.id=v.cycle_id AND c.current_version=v.version WHERE c.id=$1",[W.id])).rows[0]
  ||(await query('SELECT id FROM cycle_forecast_run WHERE cycle_id=$1 ORDER BY created_at DESC LIMIT 1',[W.id])).rows[0];
 const team=await W.team('MJ-BEN-BC-01'),cell=W.cell('MAJAAL','B2C');
 const leaf=(await W.org()).find(n=>n.parent===team.id&&n.type==='EMPLOYEE_ASSIGNMENT');
 const line=(await query('SELECT l.category,l.forecast_asp::text a FROM cycle_forecast_line l JOIN org_node n ON n.workforce_member_id=l.workforce_member_id WHERE l.run_id=$1 AND n.id=$2',[run.id,leaf.id])).rows[0];
 assert.equal(line.category,'T');assert.ok(D(line.a)>0n);
 const t=await W.table(team.id,cell,S.Samar);
 const scopeAsp=t.scopeAsp?D(t.scopeAsp):null;assert.notEqual(scopeAsp,D(line.a),'the test needs a person ASP different from the scope ASP');
 await W.allocate(team.id,cell,[{child:leaf.id,volume:'18.18'}],S.Samar);
 const a=(await query('SELECT value::text v,volume::text q,planned_asp::text a,input_mode m FROM allocation WHERE cycle_id=$1 AND org_node_id=$2 AND company_channel_id=$3',[W.id,leaf.id,cell])).rows[0];
 assert.equal(D(a.a),D(line.a));assert.equal(fixed(D(a.q),6),'18.180000');assert.equal(fixed(D(a.v),2),fixed(mul(D('18.18'),D(line.a)),2));assert.equal(a.m,'VOLUME');
 // the team row on the Director's screen: ASP 2027 = Σ prognosis value ÷ Σ prognosis volume of its people (never an average)
 const w=(await query(`SELECT sum(l.forecast_value)::text v,sum(l.forecast_volume)::text q FROM cycle_forecast_line l JOIN org_node n ON n.workforce_member_id=l.workforce_member_id
  WHERE l.run_id=$1 AND n.parent_id=$2 AND n.node_type='EMPLOYEE_ASSIGNMENT' AND l.company_channel_id=$3 AND l.forecast_volume IS NOT NULL`,[run.id,team.id,cell])).rows[0];
 const dv=await ok(W.get('split',S.Mohamed),'director view'),trow=dv.rows.find(r=>r.cells[cell]?.node===team.id);
 assert.equal(fixed(D(trow.cells[cell].asp),6),fixed(div(D(w.v),D(w.q)),6));
 const sv=await ok(W.get(`split/${team.id}`,S.Samar),'split view');assert.equal(sv.cycle.forecastMethod,'TOP_DOWN_TREND_2027');
 const row=sv.rows.find(r=>r.memberId);assert.ok(row,'person rows carry the member for View calculation');
 const e=await ok(W.get(`forecasts/${row.memberId}`,S.Samar),'explain');
 assert.equal(e.line.explanation.method,'TOP_DOWN_TREND_2027');assert.equal(e.cell.method,'TOP_DOWN_TREND_2027');
});
