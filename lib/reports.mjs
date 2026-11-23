// Reports, filtered to the actor's scope. Every figure is a sum of seat lines (targets) or of salesperson and
// unassigned team rows (actuals); higher levels are never added on top of lower ones.
import {query,fail} from './db.mjs';
import {teamPredicate} from './segment-scope.mjs';
import {GROUP_ROLES} from './policy.mjs';
import {toMilli} from './format.mjs';
import {plain} from './plan.mjs';
const zeros=()=>Array(12).fill(0n);
export const wholeGroup=actor=>actor.role==='Admin'||GROUP_ROLES.includes(actor.role);
const yearOf=v=>{const y=Number(v);if(!Number.isInteger(y)||y<2020||y>2100)fail('Choose a year.');return y;};
// Rows grouped Group → segment → manager (B2B) → team, or segment → team (B2C), from rows {segment,manager,team,month,value}.
export function hierarchy(rows,{names,teamNames,group}){
 const out=new Map(),add=(key,meta,month,v)=>{if(!out.has(key))out.set(key,{...meta,months:zeros()});out.get(key).months[month-1]+=v;};
 for(const r of rows){const v=toMilli(r.value);
  if(group)add('G',{level:'group',name:'Group',sort:'0'},r.month,v);
  add('S|'+r.segment,{level:'segment',name:r.segment,sort:`1|${r.segment}`},r.month,v);
  if(r.manager)add(`M|${r.segment}|${r.manager}`,{level:'manager',name:names.get(r.manager)||'#'+r.manager,sort:`1|${r.segment}|${names.get(r.manager)}`},r.month,v);
  add('T|'+r.team,{level:'team',name:teamNames.get(r.team)||r.team,key:r.team,sort:`1|${r.segment}|${r.manager?names.get(r.manager):''}|~${teamNames.get(r.team)}`},r.month,v);
 }
 return [...out.values()].sort((a,b)=>a.sort.localeCompare(b.sort)).map(({sort,...r})=>({...r,annual:plain(r.months.reduce((a,b)=>a+b,0n)),months:r.months.map(plain)}));
}
async function lookups(){
 return {names:new Map((await query('SELECT key,name FROM employee')).rows.map(r=>[r.key,r.name])),teamNames:new Map((await query('SELECT key,display_name FROM sales_team')).rows.map(r=>[r.key,r.display_name]))};
}
export async function targetsByLevel(actor,year){
 year=yearOf(year||2026);const params=[year],where=teamPredicate(actor,'t',params);
 const rows=(await query(`SELECT v.segment_code segment,v.sales_manager_key manager,v.team_key team,v.month,sum(v.revenue)::text value
  FROM target_line_view v JOIN sales_team t ON t.key=v.team_key WHERE v.year=$1 AND ${where} GROUP BY 1,2,3,4`,params)).rows;
 return {year,rows:hierarchy(rows,{...await lookups(),group:wholeGroup(actor)}),note:'Every row is the sum of the seat lines below it.'};
}
