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

// the server bundle has no import.meta.dirname: then the project folder (the server's working directory) is used
const FIXTURE=path.resolve(import.meta.dirname||path.join(process.cwd(),'lib','demo'),'..','..','docs','specs','fixtures','demo-seed.json');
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
  const months=[];for(let m=1;m<=last;m++){const ym=`${y}-${String(m).padStart(2,'0')}`;if(ym>=joined&&(!s.lastMonth||ym<=s.lastMonth))months.push(m);}   // v2: a person who left stops at their last month
  for(const r of spread(total,months,f.seasonality))rows.push({year:Number(y),month:r.month,value:String(r.value),volume:fixed(div(D(String(r.value)),D(asp[y])),6)});
 }
 return rows;
}
// v2 (D-149): the organisation is the Reports-to structure, loaded through the real structure import from the demo
// structure file; accounts follow the role titles (Director, Manager → Sales Manager, Team Leader, Salesperson) and
// the CCO (the only final approver). The monthly actuals are loaded (they seed the workforce: start dates, the new
// hire without history); the Sales_Monthly source is NOT: the Admin uploads demo-sales-history.xlsx in step 1.
const ROLE={Director:'Director',Manager:'SalesManager','Team Leader':'Teamleader'},ACCOUNT={Director:'Director',Manager:'Sales Manager','Team Leader':'Team Leader'};
export async function loadDemoFixture(f){
 if(!f?.cycle||!f.people)fail('The demo fixture is incomplete.');
 const ids={};
 const adminId=await transaction(async db=>{
  await db.query("SET LOCAL stap.history_write='on'");
  for(const [code,name] of Object.entries(COMPANY_NAME))await db.query('INSERT INTO company(code,name) VALUES($1,$2) ON CONFLICT(code) DO NOTHING',[code,name]);
  for(const code of ['B2B','B2C'])await db.query('INSERT INTO segment(code,name) VALUES($1,$1) ON CONFLICT(code) DO NOTHING',[code]);
  for(const r of (await db.query('SELECT code,id FROM company UNION ALL SELECT code,id FROM segment')).rows)ids[r.code]=r.id;
  for(const [co,unit] of Object.entries(f.units))for(const sg of ['B2B','B2C'])await db.query('INSERT INTO company_channel(company_id,segment_id,unit_code) VALUES($1,$2,$3) ON CONFLICT(company_id,segment_id) DO UPDATE SET unit_code=excluded.unit_code',[ids[co],ids[sg],unit]);
  await db.query("INSERT INTO target_year VALUES (2024,'history',true) ON CONFLICT DO NOTHING");
  for(const t of f.teams)await db.query('INSERT INTO sales_team(key,name,display_name,company_id,segment_id,region,city,active,notes) VALUES($1,$2,$2,$3,$4,$5,$6,true,$7)',[t.key,t.name,ids[t.company],ids[t.segment],t.region,t.city,'Demo team (label)']);
  for(const p of f.people){
   await db.query("INSERT INTO employee(key,name,primary_role,status,hire_date,notes) VALUES($1,$2,$3,$4,$5,'Demo person')",[p.key,p.name,ROLE[p.roleTitle]||'Salesperson',p.status||'Active',p.joined||null]);
   await db.query("INSERT INTO employee_rank(employee_key,rank,valid_from) VALUES($1,$2,'2024-01-01')",[p.key,p.rank||'Lead']);
   if(p.value)for(const h of historyOf(f,p))await db.query('INSERT INTO actual_salesperson_month(year,month,employee_key,team_key,revenue,volume) VALUES($1,$2,$3,$4,$5,$6)',[h.year,h.month,p.key,p.team,h.value,h.volume]);
  }
  // accounts: no password, no email — reached only through the demo switcher (they exist only in the demo store)
  const user=async(code,name,role,employeeKey=null)=>{
   let u=(await db.query('SELECT id FROM app_user WHERE external_code=$1',[code])).rows[0];
   if(!u)u=(await db.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,NULL) RETURNING id',[code,name])).rows[0];
   await db.query('INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,$2,$3)',[u.id,role,employeeKey]);return u.id;};
  const admin=await user(f.admin.code,f.admin.name,'Admin');
  for(const x of f.executives)await user(x.code,x.name,x.role);
  for(const p of f.people.filter(p=>p.status!=='Left'))await user('EMP-'+p.key,p.name,ACCOUNT[p.roleTitle]||'Salesperson',p.key);
  return admin;
 });
 // the structure and the demo plan, through the real code (each step audited in the seed DB, like a real Admin)
 const actor={id:adminId,display_name:f.admin.name,role:'Admin',assignments:[{role:'Admin'}],allAssignments:[{role:'Admin'}]};
 const {demoStructureWorkbook}=await import('./files.mjs'),{previewStructure,loadStructure}=await import('../people-structure.mjs');
 const buf=await demoStructureWorkbook(f),p=await previewStructure(actor,buf,'demo-structure.xlsx',crypto.createHash('sha256').update(buf).digest('hex'));
 await loadStructure(actor,p.batch);
 const {createCycle,beginSetup}=await import('../cycle/cycle.mjs'),{addPlannedHire}=await import('../cycle/workforce.mjs');
 const {id}=await createCycle(actor,{planningYear:f.cycle.planningYear,historicalCutoffDate:f.cycle.historicalCutoffDate,name:f.cycle.name});
 const version=async()=>(await query('SELECT row_version FROM planning_cycle WHERE id=$1',[id])).rows[0].row_version;
 await beginSetup(actor,id,{version:await version()});
 for(const h of f.plannedHires){const n=(await query("SELECT id FROM org_node WHERE cycle_id=$1 AND responsible_employee_key=$2 AND node_type<>'EMPLOYEE_ASSIGNMENT'",[id,h.lead])).rows[0];
  await addPlannedHire(actor,id,{title:h.title,parent:n.id,grade:h.grade,joiningDate:h.joiningDate,city:h.city});}
 return {cycleId:id};
}
