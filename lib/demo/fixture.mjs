// Loads the demo seed (docs/specs/fixtures/demo-seed.json, D-132) into the demo SEED database — it runs inside
// withDb on that database (lib/demo/seed.mjs), never on live. The organisation, people, history and accounts are
// written into the same tables an import writes; the 2027 demo plan is then created through the real code (create,
// begin setup, Sales_Monthly source, prognosis run, two planned hires), so a visitor starts at step 1 as the Admin.
// Everything is computed from the fixture with exact integer / decimal arithmetic: the same file gives the same demo.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {query,transaction,fail} from '../db.mjs';
import {D,div,fixed} from '../engine/decimal.mjs';

const FIXTURE=path.resolve(import.meta.dirname,'..','..','docs','specs','fixtures','demo-seed.json');
export async function readDemoFixture(){return JSON.parse(await fs.readFile(FIXTURE,'utf8'));}
const COMPANY_NAME={MAJAAL:'Majaal',TIKA:'Tika'};
// An annual whole-LYD amount spread over the given months by the fixture's seasonality (remainder on the last month).
export function spread(total,months,weights){
 const w=months.map(m=>weights[m-1]),W=w.reduce((a,b)=>a+b,0);
 const parts=w.map(x=>Math.floor(total*x/W));parts[parts.length-1]+=total-parts.reduce((a,b)=>a+b,0);
 return months.map((m,i)=>({month:m,value:parts[i]}));
}
// Every month of history for one seller: 2024 and 2025 full years, 2026 January–November (cutoff 30/11), from the
// joining month on. Volume = value ÷ that company-channel's ASP of the year (6 decimals, like an import).
export function historyOf(f,s){
 const team=f.teams.find(t=>t.key===s.team),asp=f.asp[`${team.company}|${team.segment}`],joined=s.joined.slice(0,7),rows=[];
 for(const [y,total] of Object.entries(s.value)){
  const last=Number(y)===f.cycle.planningYear-1?Number(f.cycle.historicalCutoffDate.slice(5,7)):12;
  const months=[];for(let m=1;m<=last;m++)if(`${y}-${String(m).padStart(2,'0')}`>=joined)months.push(m);
  for(const r of spread(total,months,f.seasonality))rows.push({year:Number(y),month:r.month,value:String(r.value),volume:fixed(div(D(String(r.value)),D(asp[y])),6)});
 }
 return rows;
}
export async function loadDemoFixture(f){
 if(!f?.cycle)fail('The demo fixture is incomplete.');
 const ids={};
 return transaction(async db=>{
  await db.query("SET LOCAL stap.history_write='on'");
  for(const [code,name] of Object.entries(COMPANY_NAME))await db.query('INSERT INTO company(code,name) VALUES($1,$2) ON CONFLICT(code) DO NOTHING',[code,name]);
  for(const code of ['B2B','B2C'])await db.query('INSERT INTO segment(code,name) VALUES($1,$1) ON CONFLICT(code) DO NOTHING',[code]);
  for(const r of (await db.query('SELECT code,id FROM company UNION ALL SELECT code,id FROM segment')).rows)ids[r.code]=r.id;
  // the target cells (company × channel) with each company's unit: volumes are never added across companies
  for(const [co,unit] of Object.entries(f.units))for(const sg of ['B2B','B2C'])await db.query('INSERT INTO company_channel(company_id,segment_id,unit_code) VALUES($1,$2,$3) ON CONFLICT(company_id,segment_id) DO UPDATE SET unit_code=excluded.unit_code',[ids[co],ids[sg],unit]);
  await db.query("INSERT INTO target_year VALUES (2024,'history',true) ON CONFLICT DO NOTHING");
  // organisation: teams, people (each once), grades, directors, senior managers, managers (team leaders)
  for(const t of f.teams)await db.query('INSERT INTO sales_team(key,name,display_name,company_id,segment_id,region,city,active,notes) VALUES($1,$2,$2,$3,$4,$5,$6,true,$7)',[t.key,t.name,ids[t.company],ids[t.segment],t.region,t.city,'Demo team']);
  const people=new Map();
  for(const d of f.directors)people.set(d.key,{key:d.key,name:d.name,role:'Director'});
  for(const m of f.seniorManagers)people.set(m.key,{key:m.key,name:m.name,role:'SalesManager'});
  for(const s of f.sellers)if(!people.has(s.key))people.set(s.key,{key:s.key,name:s.name,role:f.teams.some(t=>t.leader===s.key)?'Teamleader':'Salesperson',hire:s.joined});
  for(const p of people.values())await db.query("INSERT INTO employee(key,name,primary_role,status,hire_date,notes) VALUES($1,$2,$3,'Active',$4,'Demo person')",[p.key,p.name,p.role,p.hire||null]);
  for(const s of f.sellers)await db.query("INSERT INTO employee_rank(employee_key,rank,valid_from) VALUES($1,$2,'2024-01-01')",[s.key,s.rank]);
  for(const p of people.values())if(!f.sellers.some(s=>s.key===p.key))await db.query("INSERT INTO employee_rank(employee_key,rank,valid_from) VALUES($1,'Lead','2024-01-01')",[p.key]);
  for(const d of f.directors)await db.query("INSERT INTO director_scope(employee_key,segment_id,valid_from) VALUES($1,$2,'2024-01-01')",[d.key,ids[d.segment]]);
  for(const m of f.seniorManagers)await db.query("INSERT INTO manager_scope_rule(employee_key,company_id,segment_id,region,valid_from) VALUES($1,$2,$3,$4,'2024-01-01')",[m.key,ids[m.company],ids[m.segment],m.region]);
  for(const t of f.teams)if(t.leader)await db.query("INSERT INTO team_leader(team_key,employee_key,valid_from) VALUES($1,$2,'2024-01-01')",[t.key,t.leader]);
  // history: monthly actuals, the 2026 seats (where each person sits on the cutoff) and the Sales_Monthly source rows
  const sales=[],sourcePeople=[];let row=1;
  for(const s of f.sellers){
   const t=f.teams.find(x=>x.key===s.team),hist=historyOf(f,s);
   for(const h of hist){
    await db.query('INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES($1,$2,$3,$4,$5,$6)',[h.year,h.month,s.key,s.team,h.value,h.volume]);
    sales.push({row:row++,year:h.year,month:h.month,company:COMPANY_NAME[t.company],segment:t.segment,odooTeamId:null,team:t.name,odooUserId:s.key,odooUser:s.name,key:s.key,name:s.name,value:h.value,volume:h.volume});
   }
   const seat=`${s.team}-S${s.key}`;await db.query("INSERT INTO seat(key,team_key,origin) VALUES($1,$2,'Planned')",[seat,s.team]);
   for(const h of hist.filter(x=>x.year===f.cycle.planningYear-1))
    await db.query("INSERT INTO target_line(year,month,seat_key,employee_key,assignment_type,revenue,volume,source) VALUES($1,$2,$3,$4,'Planned',$5,$6,'import')",[h.year,h.month,seat,s.key,h.value,h.volume]);
   sourcePeople.push({row:sourcePeople.length+2,key:s.key,name:s.name,company:COMPANY_NAME[t.company],segment:t.segment,teamKey:s.team,odooUserIds:[s.key],joining:hist[0]?`${hist[0].year}-${String(hist[0].month).padStart(2,'0')}-01`:s.joined});
  }
  // accounts: no password, no email — reached only through the demo role switcher (they exist only in the demo store)
  const user=async(code,name,role,employeeKey=null)=>{
   let u=(await db.query('SELECT id FROM app_user WHERE external_code=$1',[code])).rows[0];
   if(!u)u=(await db.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,NULL) RETURNING id',[code,name])).rows[0];
   await db.query('INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,$2,$3)',[u.id,role,employeeKey]);return u.id;
  };
  const adminId=await user(f.admin.code,f.admin.name,'Admin');
  for(const x of f.executives)await user(x.code,x.name,x.role);
  for(const d of f.directors)await user('EMP-'+d.key,d.name,'Director',d.key);
  for(const m of f.seniorManagers)await user('EMP-'+m.key,m.name,'Sales Manager',m.key);
  for(const t of f.teams)if(t.leader)await user('EMP-'+t.leader,people.get(t.leader).name,'Team Leader',t.leader);
  for(const s of f.sellers)await user('EMP-'+s.key,s.name,'Salesperson',s.key);
  return {adminId,sales,people:sourcePeople};
 }).then(async({adminId,sales,people})=>{
  // the demo plan, through the real code (each step audited in the seed, like a real Admin would leave it)
  const actor={id:adminId,display_name:f.admin.name,role:'Admin',assignments:[{role:'Admin'}],allAssignments:[{role:'Admin'}]};
  const {createCycle,beginSetup}=await import('../cycle/cycle.mjs'),{commitSource}=await import('../prognosis-source.mjs');
  const {recalculate}=await import('../cycle/forecasts.mjs'),{addPlannedHire}=await import('../cycle/workforce.mjs');
  const {id}=await createCycle(actor,{planningYear:f.cycle.planningYear,historicalCutoffDate:f.cycle.historicalCutoffDate,name:f.cycle.name});
  const version=async()=>(await query('SELECT row_version FROM planning_cycle WHERE id=$1',[id])).rows[0].row_version;
  await beginSetup(actor,id,{version:await version()});
  const sha=crypto.createHash('sha256').update(JSON.stringify(sales)).digest('hex');
  await transaction(db=>commitSource(db,actor,{sales,people},{fileName:'demo-seed.json',fileSha256:sha}));
  await recalculate(actor,id,{reason:'Demo seed: prognosis from the demo history'});
  const nodes=(await query("SELECT id,team_key FROM org_node WHERE cycle_id=$1 AND node_type='TEAM'",[id])).rows;
  for(const h of f.plannedHires)await addPlannedHire(actor,id,{title:h.title,parent:nodes.find(n=>n.team_key===h.team).id,grade:h.grade,joiningDate:h.joiningDate,city:h.city});
  return {cycleId:id};
 });
}
