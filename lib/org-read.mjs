// Read views of the organisation and the target lines, filtered to the actor's scope (segment-scope.mjs).
// Totals are sums of seat lines (golden rule); nothing here stores money.
import {query,fail} from './db.mjs';
import {requireAdmin,SCOPED_ROLES} from './policy.mjs';
import {teamPredicate,requireTeam,describeScope,scopeData,employeeOf} from './segment-scope.mjs';
const months=rows=>{const m=Array(12).fill('0.000');for(const r of rows)m[r.month-1]=r.revenue;return m;};

export async function scopeInfo(actor){return {role:actor.role,employeeKey:employeeOf(actor),description:await describeScope({query},actor.role,employeeOf(actor))};}

export async function listAccounts(actor){
 requireAdmin(actor);
 const rows=(await query(`SELECT u.id,u.display_name,u.email,u.active,u.must_change_password,(c.user_id IS NOT NULL) has_password,
   (SELECT max(last_seen_at) FROM app_session s WHERE s.user_id=u.id) last_seen,
   json_agg(json_build_object('role',r.role,'employeeKey',r.employee_key) ORDER BY r.role) FILTER (WHERE r.id IS NOT NULL) roles
  FROM app_user u LEFT JOIN local_credential c ON c.user_id=u.id LEFT JOIN role_assignment r ON r.user_id=u.id AND r.active
  GROUP BY u.id,c.user_id ORDER BY (bool_or(r.role='Admin')) DESC NULLS LAST,u.display_name`)).rows;
 for(const u of rows){u.roles=u.roles||[];for(const r of u.roles){r.scope=await describeScope({query},r.role,r.employeeKey);r.scopeData=await scopeData({query},r.role,r.employeeKey);}
  u.status=!u.active?'deactivated':!u.has_password?'no_password':u.must_change_password?'must_change':'active';}
 return rows;
}

// Teams in scope with who leads, manages and directs them today, and their 2025 / 2026 totals.
export async function teams(actor){
 const params=[],where=teamPredicate(actor,'t',params);
 return (await query(`SELECT t.key,t.name,t.display_name,c.name company,g.code segment,t.region,t.city,t.active,
   (SELECT name FROM employee WHERE key=stap.team_leader_on(t.key,CURRENT_DATE)) team_leader,
   (SELECT name FROM employee WHERE key=stap.team_manager_on(t.key,CURRENT_DATE)) sales_manager,
   (SELECT name FROM employee WHERE key=stap.team_director_on(t.key,CURRENT_DATE)) director,
   (SELECT coalesce(sum(revenue),0) FROM team_month_total x WHERE x.team_key=t.key AND x.year=2025) target_2025,
   (SELECT coalesce(sum(revenue),0) FROM team_month_total x WHERE x.team_key=t.key AND x.year=2026) target_2026,
   (SELECT count(*) FROM target_line_view v WHERE v.team_key=t.key AND v.year=2026 AND v.month=12)::int seats_dec_2026
  FROM sales_team t JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id
  WHERE ${where} ORDER BY g.code,c.name,t.region,t.display_name`,params)).rows;
}
export async function teamDetail(actor,key,year=2026){
 await requireTeam({query},actor,key);year=Number(year);
 const team=(await teams({...actor,role:'Admin'})).find(t=>t.key===key);
 const total=months((await query('SELECT month,revenue FROM team_month_total WHERE team_key=$1 AND year=$2',[key,year])).rows);
 const seats=(await query(`SELECT seat_key,employee_key,employee_name,assignment_type,employee_rank,employee_rank_assumed,month,revenue FROM target_line_view WHERE team_key=$1 AND year=$2 ORDER BY seat_key,month`,[key,year])).rows;
 const bySeat=new Map();for(const l of seats){if(!bySeat.has(l.seat_key))bySeat.set(l.seat_key,{seat:l.seat_key,months:Array(12).fill(null),people:new Set()});const s=bySeat.get(l.seat_key);s.months[l.month-1]={revenue:l.revenue,employee:l.employee_name,vacant:!l.employee_key,type:l.assignment_type,rank:l.employee_rank,assumed:l.employee_rank_assumed};s.people.add(l.employee_name||'Vacant');}
 return {team,year,months:total,seats:[...bySeat.values()].map(s=>({...s,people:[...s.people]}))};
}
// Monthly totals per team in scope for a year; every higher total is the sum of these rows.
export async function targets(actor,year){
 year=Number(year);if(!Number.isInteger(year))fail('Choose a year.');
 const params=[year],where=teamPredicate(actor,'t',params);
 const rows=(await query(`SELECT x.team_key,x.month,x.revenue FROM team_month_total x JOIN sales_team t ON t.key=x.team_key WHERE x.year=$1 AND ${where}`,params)).rows;
 const byTeam=new Map();for(const r of rows){if(!byTeam.has(r.team_key))byTeam.set(r.team_key,[]);byTeam.get(r.team_key).push(r);}
 return {year,teams:[...byTeam].map(([key,r])=>({key,months:months(r)}))};
}
export const isScoped=actor=>SCOPED_ROLES.includes(actor.role);
