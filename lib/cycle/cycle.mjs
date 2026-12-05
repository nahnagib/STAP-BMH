// Planning cycle: create, configure, begin setup (seed the hierarchy and workforce), read.
import {query,transaction,fail} from '../db.mjs';
import {requireAdmin} from '../policy.mjs';
import {validateConfig,isDate,suggestedConfig,compareToSuggested} from './config.mjs';
import {cycleAudit} from './audit.mjs';
import {listPlans,checkPeriod,nothingSubmitted} from './plans.mjs';
import {getCycle,loadCells,loadTree} from './store.mjs';
import {assertTransition,CYCLE} from '../engine/workflow.mjs';
import {validateTree} from '../engine/hierarchy.mjs';

// One place for every cycle status change: validated against the transition table and audited.
export async function moveCycle(db,actor,cycle,to,{comment=null,extra={}}={}){
 try{assertTransition(CYCLE,'The planning cycle',cycle.status,to);}catch(e){fail(e.message,409);}
 const sets=Object.entries(extra).map(([k],i)=>`,${k}=$${i+3}`).join('');
 await db.query(`UPDATE planning_cycle SET status=$2,row_version=row_version+1${sets} WHERE id=$1`,[cycle.id,to,...Object.values(extra)]);
 await cycleAudit(db,actor,{action:'CYCLE_STATUS',entityType:'planning_cycle',entityId:cycle.id,cycleId:cycle.id,version:cycle.current_version,before:{status:cycle.status},after:{status:to,...extra},comment});
 cycle.status=to;cycle.row_version=Number(cycle.row_version)+1;Object.assign(cycle,extra);
}
export const checkCycleVersion=(cycle,v)=>{if(v===undefined||v===null||String(v)!==String(cycle.row_version))fail('The planning cycle changed since you opened it. Reload before saving.',409,{currentVersion:cycle.row_version});};

// D-23 (revised with daily data): the effective data cutoff = configured "data loaded through", else the last day the
// loaded data covers — a month derived from daily rows counts to its last covered day, a monthly row to its month end —
// never later than the historical cutoff. Provisional (D-09) while it is earlier than the historical cutoff.
export async function effectiveCutoff(db,cycle){
 const cfg=cycle.config,hist=String(cycle.historical_cutoff_date);
 let d=cfg.dataLoadedThrough;
 if(!d){const r=(await db.query(`SELECT max(least(through,$1::date))::text d FROM (SELECT year,month,CASE WHEN source='DAILY' AND covered_through IS NOT NULL THEN covered_through ELSE (make_date(year,month,1)+interval '1 month'-interval '1 day')::date END through FROM actual_salesperson_month
   UNION ALL SELECT year,month,(make_date(year,month,1)+interval '1 month'-interval '1 day')::date FROM actual_team_unassigned_month) x WHERE make_date(year,month,1)<=$1::date`,[hist])).rows[0];d=r.d;}
 if(!d)return {date:null,provisional:true};
 if(d>hist)d=hist;
 return {date:d,provisional:d<hist};
}

// The plans a person sees (D-82): the Admin also the archived ones (read-only); users the active ones.
export async function listCycles(actor){return listPlans(actor);}
// A plan: a name and a period (start → end month of the planning year, default the full year). Active plans never
// overlap (checked here and by the database). The cutoff is in the year before (the closed year, §11).
export async function createCycle(actor,{planningYear,historicalCutoffDate,config={},name,fromMonth=1,toMonth=12}={}){
 requireAdmin(actor);
 const year=Number(planningYear);if(!Number.isInteger(year)||year<2020||year>2100)fail('Enter the planning year.');
 if(!isDate(historicalCutoffDate))fail('Enter the historical data cutoff date (YYYY-MM-DD).');
 if(!String(historicalCutoffDate).startsWith(String(year-1)))fail(`The historical cutoff must be in ${year-1}.`);
 const from=Number(fromMonth),to=Number(toMonth),label=String(name??'').trim()||(from===1&&to===12?String(year):`${year} ${from}-${to}`);
 if(label.length>60)fail('Use a plan name of at most 60 characters.');
 // D-118: the top-down rule is an annual rule (Jan–Nov + December → the year); a part-year plan keeps the §11/§12
 // method unless the Admin sets one explicitly. Visible in the plan's configuration.
 const cfg=validateConfig(from===1&&to===12||config.forecastMethod?config:{...config,forecastMethod:'CATEGORY_ABC'});
 return transaction(async db=>{
  const {start,end}=await checkPeriod(db,{year,from,to});
  if((await db.query('SELECT 1 FROM planning_cycle WHERE deleted_at IS NULL AND lower(btrim(name))=lower($1)',[label])).rowCount)fail(`A plan named "${label}" already exists.`,409);
  const c=(await db.query(`INSERT INTO planning_cycle(planning_year,name,historical_cutoff_date,forecast_start_date,forecast_end_date,config,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
   [year,label,historicalCutoffDate,start,end,JSON.stringify(cfg),actor.id])).rows[0];
  await db.query('INSERT INTO cycle_config_version(cycle_id,version,config,created_by) VALUES($1,1,$2,$3)',[c.id,JSON.stringify(cfg),actor.id]);
  await db.query("INSERT INTO plan_version(cycle_id,version,reason,created_by) VALUES($1,1,'Initial version',$2)",[c.id,actor.id]);
  await cycleAudit(db,actor,{action:'CYCLE_CREATED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:1,after:{planningYear:year,name:label,period:{from,to},historicalCutoffDate,config:cfg}});
  return {id:c.id,status:c.status};
 });
}
// Configuration changes create a new configuration version; only before launch (afterwards the numbers depend on it).
// The cutoff of a launched plan may change while nothing is submitted or approved (D-82): the forecasts are
// recalculated on the new cutoff and become the plan version's run; allocations are kept.
export async function editCutoff(actor,id,{historicalCutoffDate,version}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});checkCycleVersion(c,version);
  if(['DRAFT','ADMIN_SETUP'].includes(c.status))fail('Before launch, change the cutoff in Cycle setup.',409);
  if(!['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)||!await nothingSubmitted(db,c))fail('The cutoff is fixed once something is submitted or approved.',409);
  if(!isDate(historicalCutoffDate))fail('Enter the historical data cutoff date (YYYY-MM-DD).');
  if(!String(historicalCutoffDate).startsWith(String(c.planning_year-1)))fail(`The historical cutoff must be in ${c.planning_year-1}.`);
  const before=String(c.historical_cutoff_date);if(before===historicalCutoffDate)return {ok:true,unchanged:true};
  await db.query('UPDATE planning_cycle SET historical_cutoff_date=$2,row_version=row_version+1 WHERE id=$1',[c.id,historicalCutoffDate]);c.historical_cutoff_date=historicalCutoffDate;
  const cut=await effectiveCutoff(db,c);
  await db.query('UPDATE planning_cycle SET effective_data_cutoff_date=$2 WHERE id=$1',[c.id,cut.date]);
  const {runForecasts}=await import('./forecasts.mjs');
  const run=await runForecasts(db,actor,{...c,effective_data_cutoff_date:cut.date},{reason:`Cutoff changed from ${before} to ${historicalCutoffDate}`,setOnVersion:true});
  await cycleAudit(db,actor,{action:'CUTOFF_CHANGED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,before:{historicalCutoffDate:before},after:{historicalCutoffDate,effectiveCutoff:cut.date,provisional:cut.provisional,run:run.run}});
  return {ok:true,run:run.run,effectiveCutoff:cut.date,provisional:cut.provisional};
 });
}
export async function updateConfig(actor,id,{config,version,historicalCutoffDate}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});checkCycleVersion(c,version);
  if(!['DRAFT','ADMIN_SETUP'].includes(c.status))fail('The configuration is frozen once the cycle is launched.',409);
  const cfg=validateConfig(config,c.config),v=c.config_version+1,beforeCutoff=String(c.historical_cutoff_date);
  if(historicalCutoffDate!==undefined&&historicalCutoffDate!==beforeCutoff){
   if(!isDate(historicalCutoffDate))fail('Enter the historical data cutoff date (YYYY-MM-DD).');
   if(!String(historicalCutoffDate).startsWith(String(c.planning_year-1)))fail(`The historical cutoff must be in ${c.planning_year-1}.`);
   await db.query('UPDATE planning_cycle SET historical_cutoff_date=$2 WHERE id=$1',[c.id,historicalCutoffDate]);c.historical_cutoff_date=historicalCutoffDate;
  }
  const suggestion=compareToSuggested(suggestedConfig(c.planning_year,c.config),cfg,String(c.historical_cutoff_date));
  await db.query('INSERT INTO cycle_config_version(cycle_id,version,config,created_by) VALUES($1,$2,$3,$4)',[c.id,v,JSON.stringify(cfg),actor.id]);
  await db.query('UPDATE planning_cycle SET config=$2,config_version=$3,row_version=row_version+1 WHERE id=$1',[c.id,JSON.stringify(cfg),v]);
  const cut=await effectiveCutoff(db,{...c,config:cfg});
  await db.query('UPDATE planning_cycle SET effective_data_cutoff_date=$2,provisional_accepted_at=NULL,provisional_accepted_by=NULL WHERE id=$1',[c.id,cut.date]);
  await cycleAudit(db,actor,{action:'CONFIG_CHANGED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,before:{...c.config,historicalCutoffDate:beforeCutoff},
   after:{...cfg,historicalCutoffDate:String(c.historical_cutoff_date),suggestion:{accepted:suggestion.accepted,changed:suggestion.changed}}});
  return {ok:true,configVersion:v,suggestion:{accepted:suggestion.accepted,changed:suggestion.changed}};
 });
}

// Begin setup: DRAFT → ADMIN_SETUP. Copies the organisation in force on the historical cutoff into the cycle's
// hierarchy (D-36): directors (director_scope), managers (manager_scope_rule), active teams (team leader from
// team_leader), and every employee seated in December of the last history year as an EXISTING workforce member.
// Nothing outside the cycle tables is written. Records that cannot be mapped come back as exceptions.
export async function beginSetup(actor,id,{version}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});checkCycleVersion(c,version);
  const seed=await seedOrganisation(db,actor,c);
  const cut=await effectiveCutoff(db,c);
  await db.query('UPDATE planning_cycle SET effective_data_cutoff_date=$2 WHERE id=$1',[c.id,cut.date]);
  for(const cell of (await loadCells(db)).filter(x=>x.active))
   await db.query('INSERT INTO reference_target(cycle_id,version,company_channel_id,updated_by) VALUES($1,1,$2,$3) ON CONFLICT DO NOTHING',[c.id,cell.id,actor.id]);
  await moveCycle(db,actor,c,'ADMIN_SETUP',{comment:`Organisation seeded: ${seed.counts.directors} directors, ${seed.counts.managers} managers, ${seed.counts.teams} teams, ${seed.counts.members} employees.`});
  await cycleAudit(db,actor,{action:'ORGANISATION_SEEDED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:1,after:seed});
  return seed;
 });
}
// Employment start (D-18, revised): the hire date; else the first sale in the daily history (= the Summary sheet's
// First Sale); else the earliest of the first seat month and the first monthly sale. Anything but a hire date is
// "inferred" and shown so in workforce planning, where it can be corrected.
export async function inferEmploymentStart(db,key){
 const r=(await db.query(`SELECT e.hire_date::text hire,(SELECT min(sale_date) FROM actual_salesperson_day WHERE employee_key=e.key AND value<>0)::text first_sale,
   least((SELECT min(make_date(year,month,1)) FROM target_line WHERE employee_key=e.key),(SELECT min(make_date(year,month,1)) FROM actual_salesperson_month WHERE employee_key=e.key))::text first_month
  FROM employee e WHERE e.key=$1`,[key])).rows[0];
 if(!r)return {start:null,inferred:true,source:null};
 if(r.hire)return {start:r.hire,inferred:false,source:'HIRE_DATE'};
 if(r.first_sale)return {start:r.first_sale,inferred:true,source:'FIRST_SALE'};
 return {start:r.first_month,inferred:true,source:r.first_month?'FIRST_SEAT_OR_SALE':null};
}
// ADMIN_ONLY_STRUCTURE Part 2 (D-156): after the Admin changes people or teams, an open plan built from the people
// structure that is still in Admin setup — nothing split, submitted or approved yet — follows the change: its tree is
// rebuilt from the structure (the old levels and rows are kept, inactive; never deleted), planned hires go back under
// the level of the same person (else under the Director), and a prognosis already calculated is calculated again on
// the new rows. Plans past Admin setup keep their tree (the save asked first and named them). Audited per plan.
export async function followStructure(db,actor){
 const plans=(await db.query(`SELECT id FROM planning_cycle WHERE deleted_at IS NULL AND archived_at IS NULL AND config->>'structure'='REPORTS_TO' AND status='ADMIN_SETUP' FOR UPDATE`)).rows;
 const out={rebuilt:[],kept:[]};
 for(const {id} of plans){
  const c=await getCycle(db,id,{lock:true});
  const busy=(await db.query(`SELECT EXISTS(SELECT 1 FROM allocation WHERE cycle_id=$1) OR EXISTS(SELECT 1 FROM scope_state WHERE cycle_id=$1) OR EXISTS(SELECT 1 FROM approval WHERE cycle_id=$1)
   OR EXISTS(SELECT 1 FROM workforce_gate WHERE cycle_id=$1) OR EXISTS(SELECT 1 FROM acting_assignment WHERE cycle_id=$1) b`,[c.id])).rows[0].b;
  if(busy){out.kept.push(c.name);continue;}
  const old=await loadTree(db,c.id),hires=[...old.members.values()].filter(m=>m.kind==='PLANNED'),nodeOfMember=new Map(old.nodes.filter(n=>n.workforce_member_id).map(n=>[n.workforce_member_id,n]));
  const before={nodes:old.nodes.length,members:old.members.size};
  await db.query('UPDATE org_node SET is_active=false,row_version=row_version+1 WHERE cycle_id=$1 AND is_active',[c.id]);
  await db.query("UPDATE workforce_member SET status='CANCELLED',updated_at=now(),row_version=row_version+1 WHERE cycle_id=$1 AND kind='EXISTING' AND status<>'CANCELLED'",[c.id]);
  const seed=await seedOrganisation(db,actor,c),tree=await loadTree(db,c.id);
  for(const m of hires){
   const was=old.ix.byId.get(nodeOfMember.get(m.id)?.parent_id),who=was?.responsible_employee_key;
   const to=tree.nodes.find(n=>n.node_type!=='EMPLOYEE_ASSIGNMENT'&&who&&n.responsible_employee_key===who&&n.segment_id===m.segment_id)||tree.nodes.find(n=>n.node_type==='DIRECTOR'&&n.segment_id===m.segment_id);
   if(to)await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,workforce_member_id,effective_from) VALUES($1,$2,'EMPLOYEE_ASSIGNMENT',$3,$4,$5,$6,$7)`,[c.id,to.id,m.title,m.segment_id,m.company_id,m.id,m.expected_joining_date||String(c.forecast_start_date)]);
  }
  if((await db.query('SELECT 1 FROM cycle_forecast_run WHERE cycle_id=$1 LIMIT 1',[c.id])).rowCount){
   const {runForecasts}=await import('./forecasts.mjs');await runForecasts(db,actor,c,{reason:'People & Teams changed: prognosis on the new rows',setOnVersion:false});}
  await cycleAudit(db,actor,{action:'PLAN_FOLLOWED_STRUCTURE',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,before,after:{counts:seed.counts,exceptions:seed.exceptions.length,hires:hires.length}});
  out.rebuilt.push(c.name);
 }
 return out;
}
async function seedOrganisation(db,actor,c){
 const asOf=String(c.historical_cutoff_date),lastYear=c.planning_year-1,exceptions=[];
 if((await db.query('SELECT 1 FROM org_node WHERE cycle_id=$1 AND is_active LIMIT 1',[c.id])).rowCount)fail('The organisation is already seeded for this cycle.',409);   // inactive = replaced by followStructure
 const seatMonth=(await db.query('SELECT max(month) m FROM target_line WHERE year=$1',[lastYear])).rows[0].m;
 const segs=(await db.query('SELECT id,code FROM segment ORDER BY code')).rows;
 const names=new Map((await db.query('SELECT key,name FROM employee')).rows.map(r=>[r.key,r.name]));
 const ins=async o=>(await db.query(`INSERT INTO org_node(cycle_id,parent_id,node_type,name,segment_id,company_id,responsible_employee_key,team_key,workforce_member_id,effective_from,sort_order)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,[c.id,o.parent??null,o.type,o.name,o.segment,o.company??null,o.who??null,o.team??null,o.member??null,String(c.forecast_start_date),o.sort??0])).rows[0];
 const counts={directors:0,managers:0,teams:0,members:0};
 // D-147: with the people structure (Reports to) loaded the plan is built from it — every level is a person with their
 // own people, so no level is without an owner; older data (no structure) keeps the team structure below
 if((await db.query('SELECT 1 FROM employee WHERE structure_updated_at IS NOT NULL LIMIT 1')).rowCount){
  await seedFromReportsTo(db,actor,c,{ins,segs,counts,exceptions,asOf});
  await db.query(`UPDATE planning_cycle SET config=config||'{"structure":"REPORTS_TO"}'::jsonb WHERE id=$1`,[c.id]);
  const tree=await loadTree(db,c.id),errors=validateTree(tree.nodes,{members:tree.members});
  for(const e of errors)exceptions.push({kind:'HIERARCHY_'+e.code,nodeId:e.nodeId,message:e.message});
  return {asOf,seatMonth:null,counts,exceptions,structure:'REPORTS_TO'};
 }
 const directorOf=new Map();
 for(const s of segs){
  const d=(await db.query('SELECT employee_key FROM director_scope WHERE segment_id=$1 AND $2::date BETWEEN valid_from AND valid_to',[s.id,asOf])).rows[0];
  if(!d)exceptions.push({kind:'NO_DIRECTOR',scope:s.code,message:`No director is assigned to ${s.code} on ${asOf}; the node is created without a responsible person.`});
  directorOf.set(s.id,await ins({type:'DIRECTOR',name:`${s.code} · ${d?names.get(d.employee_key):'—'}`,segment:s.id,who:d?.employee_key}));counts.directors++;
 }
 const managerNodes=new Map();
 for(const m of (await db.query(`SELECT DISTINCT m.employee_key,m.company_id,m.segment_id,c.name company FROM manager_scope_rule m JOIN company c ON c.id=m.company_id WHERE $1::date BETWEEN m.valid_from AND m.valid_to ORDER BY 1,2`,[asOf])).rows){
  const seg=segs.find(s=>s.id===m.segment_id);
  managerNodes.set(`${m.employee_key}|${m.company_id}|${m.segment_id}`,await ins({type:'MANAGER',parent:directorOf.get(m.segment_id).id,name:`${names.get(m.employee_key)} · ${m.company} ${seg.code}`,segment:m.segment_id,company:m.company_id,who:m.employee_key}));counts.managers++;
 }
 const teams=(await db.query(`SELECT t.key,t.display_name,t.company_id,t.segment_id,stap.team_manager_on(t.key,$1::date) manager,stap.team_leader_on(t.key,$1::date) leader FROM sales_team t WHERE t.active ORDER BY t.key`,[asOf])).rows;
 const teamNodes=new Map();
 for(const t of teams){
  const parent=(t.manager&&managerNodes.get(`${t.manager}|${t.company_id}|${t.segment_id}`))||directorOf.get(t.segment_id);
  teamNodes.set(t.key,await ins({type:'TEAM',parent:parent.id,name:t.display_name,segment:t.segment_id,company:t.company_id,who:t.leader,team:t.key}));counts.teams++;
 }
 // Employees seated in December of the last history year (or its latest month), each once.
 const seated=seatMonth?(await db.query(`SELECT DISTINCT ON (l.employee_key) l.employee_key,s.team_key FROM target_line l JOIN seat s ON s.key=l.seat_key JOIN sales_team t ON t.key=s.team_key AND t.active
  WHERE l.year=$1 AND l.month=$2 AND l.employee_key IS NOT NULL ORDER BY l.employee_key,l.revenue DESC,s.team_key`,[lastYear,seatMonth])).rows:[];
 const multi=(await db.query(`SELECT l.employee_key,array_agg(DISTINCT s.team_key) teams FROM target_line l JOIN seat s ON s.key=l.seat_key WHERE l.year=$1 AND l.month=$2 AND l.employee_key IS NOT NULL GROUP BY 1 HAVING count(DISTINCT s.team_key)>1`,[lastYear,seatMonth||12])).rows;
 for(const m of multi)exceptions.push({kind:'MULTIPLE_TEAMS',employeeKey:m.employee_key,message:`${names.get(m.employee_key)} sat in ${m.teams.join(', ')}; placed once (counted once).`});
 const place=new Map(seated.map(r=>[r.employee_key,r.team_key]));
 for(const t of teams)if(t.leader&&!place.has(t.leader))place.set(t.leader,t.key);   // a TL may carry a personal target
 // D-56: with a committed daily sales history, its salespeople are the default existing workforce. A seated person
 // outside it is not seeded (exception; can be added in workforce planning); someone in it without a seat goes to the
 // team of their latest sales day.
 const daily=(await db.query("SELECT id FROM import_batch WHERE kind='sales_daily' AND state='committed' ORDER BY committed_at DESC LIMIT 1")).rows[0];
 if(daily){
  const people=(await db.query('SELECT DISTINCT ON (employee_key) employee_key k,team_key t FROM actual_salesperson_day WHERE import_batch_id=$1 ORDER BY employee_key,sale_date DESC',[daily.id])).rows;
  const inFile=new Set(people.map(p=>p.k)),leaders=new Set(teams.map(t=>t.leader).filter(Boolean));
  for(const [k,t] of [...place])if(!inFile.has(k)&&!leaders.has(k)){place.delete(k);exceptions.push({kind:'NOT_IN_SALES_HISTORY',employeeKey:k,message:`${names.get(k)} is seated in ${t} but not in the daily sales history: not seeded. Add them in workforce planning if they stay.`});}
  for(const p of people)if(!place.has(p.k)){if(teams.some(x=>x.key===p.t))place.set(p.k,p.t);else exceptions.push({kind:'INACTIVE_TEAM',employeeKey:p.k,message:`${names.get(p.k)}: latest sales team ${p.t} is not active; not seeded.`});}
  counts.source='DAILY_SALES_HISTORY';
 }
 for(const [key,teamKey] of place){
  const t=teams.find(x=>x.key===teamKey);if(!t){exceptions.push({kind:'INACTIVE_TEAM',employeeKey:key,message:`${names.get(key)}: team ${teamKey} is not active.`});continue;}
  const e=(await db.query(`SELECT e.key,e.name,e.status,e.hire_date::text hire,(SELECT rank FROM employee_rank r WHERE r.employee_key=e.key AND $2::date BETWEEN r.valid_from AND r.valid_to) rank,
    (SELECT rank FROM employee_rank r WHERE r.employee_key=e.key ORDER BY valid_from DESC LIMIT 1) latest_rank,
    least((SELECT min(make_date(year,month,1)) FROM target_line WHERE employee_key=e.key),(SELECT min(make_date(year,month,1)) FROM actual_salesperson_month WHERE employee_key=e.key))::text inferred
   FROM employee e WHERE e.key=$1`,[key,asOf])).rows[0];
  if(['Left','Inactive'].includes(e.status))exceptions.push({kind:'INACTIVE_EMPLOYEE',employeeKey:key,message:`${e.name} is ${e.status} but seated in ${teamKey}; included, review in workforce planning.`});
  const st=await inferEmploymentStart(db,key),start=st.start;
  if(!e.hire)exceptions.push({kind:'HIRE_DATE_INFERRED',employeeKey:key,message:`${e.name}: no hire date; employment start inferred as ${start||'unknown'} from ${st.source==='FIRST_SALE'?'the first sale':'the first seat or sale month'} (D-18).`});
  const grade=e.rank||e.latest_rank;if(!grade)exceptions.push({kind:'NO_GRADE',employeeKey:key,message:`${e.name} has no sales grade.`});
  const m=(await db.query(`INSERT INTO workforce_member(cycle_id,kind,employee_key,title,company_id,segment_id,grade,employment_start,employment_start_inferred,employment_start_source,status,created_by) VALUES($1,'EXISTING',$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',$10) RETURNING id`,
   [c.id,key,e.name,t.company_id,t.segment_id,grade,start,st.inferred,st.source,actor.id])).rows[0];
  await ins({type:'EMPLOYEE_ASSIGNMENT',parent:teamNodes.get(teamKey).id,name:e.name,segment:t.segment_id,company:t.company_id,member:m.id});counts.members++;
 }
 const vacant=seatMonth?(await db.query('SELECT count(*)::int n FROM target_line WHERE year=$1 AND month=$2 AND employee_key IS NULL',[lastYear,seatMonth])).rows[0].n:0;
 if(vacant)exceptions.push({kind:'VACANT_SEATS',message:`${vacant} seats were vacant in ${lastYear}-${String(seatMonth).padStart(2,'0')}; create planned hires for them in workforce planning if they are still planned.`});
 const tree=await loadTree(db,c.id),errors=validateTree(tree.nodes,{members:tree.members});
 for(const e of errors)exceptions.push({kind:'HIERARCHY_'+e.code,nodeId:e.nodeId,message:e.message});
 return {asOf,seatMonth:seatMonth?`${lastYear}-${String(seatMonth).padStart(2,'0')}`:null,counts,exceptions};
}

// SPLIT_CLEANUP Part 4 (D-147): the plan's tree from the people structure ("Reports to", lib/people-structure.mjs) —
// used by Begin setup when the structure is loaded. Every level is a PERSON who has people reporting to them, so every
// level has its own owner (no acting roles). Per segment: the person at the top (reports to nobody) → the DIRECTOR
// level; a person with reports below them → a MANAGER level (role title Manager, or the first level under the
// Director) or a TEAM level (role title Team Leader, or deeper), in the person's company; a person with nobody under
// them → a row (EMPLOYEE_ASSIGNMENT) under their manager's level; a manager who also sells (own sales history) gets a
// row for their own sales under their own level ("Me (my own sales)"). Teams are labels only. Unmappable people come
// back as exceptions (never silently dropped).
async function seedFromReportsTo(db,actor,c,{ins,segs,counts,exceptions,asOf}){
 const people=(await db.query(`SELECT e.key,e.name,e.reports_to_key r,e.role_title,e.is_seller,e.team_label,e.structure_company,e.structure_segment,e.hire_date::text hire,
   (SELECT id FROM company WHERE code=e.structure_company) company_id,
   EXISTS(SELECT 1 FROM actual_salesperson_month a WHERE a.employee_key=e.key) OR EXISTS(SELECT 1 FROM sales_month_source s JOIN import_batch b ON b.id=s.import_batch_id AND b.state='committed' WHERE s.employee_key=e.key) sells,
   (SELECT rank FROM employee_rank r WHERE r.employee_key=e.key AND $1::date BETWEEN r.valid_from AND r.valid_to) rank,(SELECT rank FROM employee_rank r WHERE r.employee_key=e.key ORDER BY valid_from DESC LIMIT 1) latest_rank
  FROM employee e WHERE e.status='Active' AND e.structure_updated_at IS NOT NULL AND e.structure_segment IN ('B2B','B2C') ORDER BY e.name`,[asOf])).rows;
 const by=new Map(people.map(p=>[p.key,p])),kids=k=>people.filter(p=>p.r===k);
 const member=async(p,seg)=>{
  if(!p.company_id){exceptions.push({kind:'NO_COMPANY',employeeKey:p.key,message:`${p.name} has no company in the structure: not placed.`});return null;}
  const st=await inferEmploymentStart(db,p.key),grade=p.rank||p.latest_rank;
  if(!p.hire)exceptions.push({kind:'HIRE_DATE_INFERRED',employeeKey:p.key,message:`${p.name}: no hire date; employment start inferred as ${st.start||'unknown'} (D-18).`});
  return (await db.query(`INSERT INTO workforce_member(cycle_id,kind,employee_key,title,company_id,segment_id,grade,employment_start,employment_start_inferred,employment_start_source,status,created_by) VALUES($1,'EXISTING',$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',$10) RETURNING id`,
   [c.id,p.key,p.name,p.company_id,seg.id,grade,st.start,st.inferred,st.source,actor.id])).rows[0].id;};
 const row=async(p,parent,seg)=>{const m=await member(p,seg);if(!m)return;await ins({type:'EMPLOYEE_ASSIGNMENT',parent:parent.id,name:p.name,segment:seg.id,company:p.company_id,member:m});counts.members++;};
 const place=async(p,parent,seg,depth)=>{
  const below=kids(p.key);
  if(!below.length){await row(p,parent,seg);return;}
  if(depth>2){exceptions.push({kind:'TOO_DEEP',employeeKey:p.key,message:`${p.name} is more than three levels below the Director: their people are planned by ${parent.name}.`});await row(p,parent,seg);for(const k of below)await place(k,parent,seg,depth);return;}
  const type=p.role_title==='Team Leader'||depth===2?'TEAM':'MANAGER';
  if(!p.company_id){exceptions.push({kind:'NO_COMPANY',employeeKey:p.key,message:`${p.name} has no company: their people are planned by ${parent.name}.`});for(const k of below)await place(k,parent,seg,depth);return;}
  const n=await ins({type,parent:parent.id,name:`${p.name} · ${p.structure_company} ${seg.code}`,segment:seg.id,company:p.company_id,who:p.key,team:null});counts[type==='TEAM'?'teams':'managers']++;
  if(p.sells||p.is_seller)await row(p,n,seg);   // "Me (my own sales)" — own sales history, or Seller = Yes in People & Teams (D-156)
  for(const k of below){if(k.company_id&&k.company_id!==p.company_id){exceptions.push({kind:'OTHER_COMPANY',employeeKey:k.key,message:`${k.name} (${k.structure_company}) reports to ${p.name} (${p.structure_company}): placed under the Director instead.`});continue;}await place(k,n,seg,depth+1);}
 };
 const placed=new Set();
 for(const s of segs){
  const tops=people.filter(p=>!p.r&&p.structure_segment===s.code);
  if(tops.length>1)exceptions.push({kind:'TWO_TOPS',scope:s.code,message:`${tops.map(t=>t.name).join(', ')} report to nobody in ${s.code}: ${tops[0].name} is the Director; the others are planned under them.`});
  const top=tops[0]||null;
  if(!top)exceptions.push({kind:'NO_DIRECTOR',scope:s.code,message:`Nobody is at the top of ${s.code} (reports to nobody); the level is created without a responsible person.`});
  const d=await ins({type:'DIRECTOR',name:`${s.code} · ${top?.name??'—'}`,segment:s.id,who:top?.key??null});counts.directors++;
  if(!top)continue;placed.add(top.key);
  if(top.sells||top.is_seller)await row(top,d,s);
  for(const k of [...kids(top.key),...tops.slice(1)]){
   if(k.structure_segment!==s.code){exceptions.push({kind:'OTHER_SEGMENT',employeeKey:k.key,message:`${k.name} (${k.structure_segment}) reports to ${top.name} (${s.code}): not placed.`});continue;}
   await place(k,d,s,1);}
  // the other-company people refused above go directly under the Director
  for(const x of exceptions.filter(e=>e.kind==='OTHER_COMPANY'&&by.get(e.employeeKey)?.structure_segment===s.code&&!e.placed)){x.placed=true;await place(by.get(x.employeeKey),d,s,1);}
 }
 counts.source='REPORTS_TO';
}
