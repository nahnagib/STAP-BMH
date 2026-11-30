// Scope per role, from the organisation tables (rule-based, so a new team falls in the right scope by itself):
//   Admin, CCO, CFO, CEO  every team (C-level read for the final approvals)
//   Director              every team of their segment, both companies (director_scope)
//   Sales Manager         every team their rule covers: company + segment + region, or any region (manager_scope_rule)
//   Team Leader           their team (team_leader)
// "Who leads / manages / directs a team on a date" is one SQL definition (migration 012), shared with the views.
import {fail} from './db.mjs';
import {GROUP_ROLES} from './policy.mjs';
export const employeeOf=actor=>actor.assignments?.find(r=>r.role===actor.role)?.employee_key??null;
// SQL predicate on sales_team (alias) for the actor's scope on a date. Pushes its values onto params.
export function teamPredicate(actor,alias,params,date='CURRENT_DATE'){
 if(actor.role==='Admin'||GROUP_ROLES.includes(actor.role))return 'TRUE';
 const fn={Director:'team_director_on','Sales Manager':'team_manager_on','Team Leader':'team_leader_on'}[actor.role];
 const key=employeeOf(actor);if(!fn||!key)return 'FALSE';
 params.push(key);return `stap.${fn}(${alias}.key,${date})=$${params.length}`;
}
export async function teamsInScope(db,actor,date='CURRENT_DATE'){
 const params=[],where=teamPredicate(actor,'t',params,date);
 return (await db.query(`SELECT t.key FROM sales_team t WHERE ${where} ORDER BY t.key`,params)).rows.map(r=>r.key);
}
export async function requireTeam(db,actor,teamKey){
 const params=[teamKey],where=teamPredicate(actor,'t',params);
 const r=(await db.query(`SELECT t.key,(${where}) allowed FROM sales_team t WHERE t.key=$1`,params)).rows[0];
 if(!r)fail('Team not found.',404);
 if(!r.allowed)fail('This team is outside your scope.',403);
}
// The scope as data, for screens that translate it (D-81): {kind, parts}. kind: GROUP, FINAL, SEGMENT, MANAGER, TEAM,
// SELF, NONE; parts: segments / {company, segment, region} / {team, name}.
export async function scopeData(db,role,employeeKey){
 if(role==='Admin')return {kind:'GROUP',parts:[]};
 if(GROUP_ROLES.includes(role))return {kind:'FINAL',parts:[]};
 if(role==='Director'){const r=(await db.query(`SELECT g.code FROM director_scope d JOIN segment g ON g.id=d.segment_id WHERE d.employee_key=$1 AND CURRENT_DATE BETWEEN d.valid_from AND d.valid_to ORDER BY g.code`,[employeeKey])).rows;return r.length?{kind:'SEGMENT',parts:r.map(x=>x.code)}:{kind:'NONE',parts:[]};}
 if(role==='Sales Manager'){const r=(await db.query(`SELECT c.code company,g.code segment,m.region FROM manager_scope_rule m JOIN company c ON c.id=m.company_id JOIN segment g ON g.id=m.segment_id WHERE m.employee_key=$1 AND CURRENT_DATE BETWEEN m.valid_from AND m.valid_to ORDER BY c.name,m.region`,[employeeKey])).rows;return r.length?{kind:'MANAGER',parts:r}:{kind:'NONE',parts:[]};}
 if(role==='Team Leader'){const r=(await db.query(`SELECT t.key team,t.display_name name FROM team_leader l JOIN sales_team t ON t.key=l.team_key WHERE l.employee_key=$1 AND CURRENT_DATE BETWEEN l.valid_from AND l.valid_to`,[employeeKey])).rows;return r.length?{kind:'TEAM',parts:r}:{kind:'NONE',parts:[]};}
 if(role==='Salesperson')return {kind:'SELF',parts:[]};
 return {kind:'NONE',parts:[]};
}
// A one-line description of the scope, for the header and the accounts list.
export async function describeScope(db,role,employeeKey){
 if(role==='Admin')return 'Whole group';
 if(GROUP_ROLES.includes(role))return 'Whole group (final approval)';
 if(role==='Director'){const s=(await db.query(`SELECT string_agg(g.code,', ') s FROM director_scope d JOIN segment g ON g.id=d.segment_id WHERE d.employee_key=$1 AND CURRENT_DATE BETWEEN d.valid_from AND d.valid_to`,[employeeKey])).rows[0].s;return s?`${s} segment, both companies`:'No segment assigned';}
 if(role==='Sales Manager'){const s=(await db.query(`SELECT string_agg(c.name||' '||g.code||' · '||coalesce(m.region,'any region'),'; ' ORDER BY c.name,m.region) s FROM manager_scope_rule m JOIN company c ON c.id=m.company_id JOIN segment g ON g.id=m.segment_id WHERE m.employee_key=$1 AND CURRENT_DATE BETWEEN m.valid_from AND m.valid_to`,[employeeKey])).rows[0].s;return s||'No teams assigned';}
 if(role==='Team Leader'){const s=(await db.query(`SELECT string_agg(t.display_name||' ('||t.key||')',', ') s FROM team_leader l JOIN sales_team t ON t.key=l.team_key WHERE l.employee_key=$1 AND CURRENT_DATE BETWEEN l.valid_from AND l.valid_to`,[employeeKey])).rows[0].s;return s||'No team assigned';}
 return 'No scope';
}
