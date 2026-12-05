// Admin setup: the organisation (teams, active/inactive, team leaders with dates), the rule-based manager and
// director scopes (read here, decided by the owner), and the planning rules. Every change is in the activity log.
import {query,transaction,fail} from './db.mjs';
import {requireAdmin,requireStructureAdmin} from './policy.mjs';
import {logActivity} from './activity.mjs';
import {toMilli} from './format.mjs';
import {SUGGEST_TYPES,SUGGEST_ALIASES} from './cascade.mjs';
import {parsePct,bpComplete,formatPct} from './monthly.mjs';
import {projectionRules} from './projection.mjs';
import {gradeLabel} from './i18n/messages.mjs';
const RANKS=['Junior','Mid','Senior','Lead'];
const isoDate=v=>{const s=String(v||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||isNaN(Date.parse(s)))fail('Use a date in YYYY-MM-DD format.');return s;};

export async function organisation(actor){
 requireAdmin(actor);
 const teams=(await query(`SELECT t.key,t.name,t.display_name,c.name company,g.code segment,t.region,t.city,t.active,t.notes,
   (SELECT name FROM employee WHERE key=stap.team_manager_on(t.key,CURRENT_DATE)) sales_manager,
   (SELECT name FROM employee WHERE key=stap.team_director_on(t.key,CURRENT_DATE)) director,
   coalesce((SELECT json_agg(json_build_object('employee',l.employee_key,'name',e.name,'from',l.valid_from,'to',l.valid_to) ORDER BY l.valid_from) FROM team_leader l JOIN employee e ON e.key=l.employee_key WHERE l.team_key=t.key),'[]') leaders
  FROM sales_team t JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id ORDER BY g.code,c.name,t.region,t.display_name`)).rows;
 const rules=(await query(`SELECT e.name,c.name company,g.code segment,coalesce(m.region,'any region') region,m.valid_from,m.valid_to FROM manager_scope_rule m JOIN employee e ON e.key=m.employee_key JOIN company c ON c.id=m.company_id JOIN segment g ON g.id=m.segment_id ORDER BY g.code,c.name,m.region`)).rows;
 const directors=(await query(`SELECT e.name,g.code segment,d.valid_from,d.valid_to FROM director_scope d JOIN employee e ON e.key=d.employee_key JOIN segment g ON g.id=d.segment_id ORDER BY g.code`)).rows;
 const people=(await query(`SELECT key,name,primary_role,status FROM employee ORDER BY name`)).rows;
 return {teams,rules,directors,people,regions:['East','West','Central'],companies:['Majaal','Tika'],segments:['B2B','B2C']};
}
const log=(db,actor,action,comment,details={})=>logActivity(db,actor,action,{comment,details});

// A new selling team. It falls under its manager and director by the scope rules automatically.
export async function addTeam(actor,d){
 requireStructureAdmin(actor);
 const key=String(d.key||'').trim().toUpperCase(),name=String(d.name||'').trim(),city=String(d.city||'').trim()||null;
 if(!/^(MJ|TK)-[A-Z]+-[A-Z0-9-]+$/.test(key))fail('Use a team key like MJ-BEN-BC-08 or TK-WST-BB-02 (MJ = Majaal, TK = Tika).');
 if(!name)fail('Enter the team name.');
 if(!['East','West','Central'].includes(d.region))fail('Choose the region.');
 if(!['B2B','B2C'].includes(d.segment))fail('Choose B2B or B2C. Backoffice and Inter Company teams are not part of STAP.');
 const company=key.startsWith('MJ-')?'Majaal':'Tika';if(d.company&&d.company!==company)fail(`Key ${key} belongs to ${company}.`);
 return transaction(async db=>{
  if((await db.query('SELECT 1 FROM sales_team WHERE key=$1',[key])).rowCount)fail(`Team ${key} already exists.`,409);
  await db.query(`INSERT INTO sales_team(key,name,display_name,company_id,segment_id,region,city) SELECT $1,$2,$2,c.id,s.id,$3,$4 FROM company c,segment s WHERE c.name=$5 AND s.code=$6`,[key,name,d.region,city,company,d.segment]);
  await log(db,actor,'org_team_added',`Team ${name} (${key}) added: ${company} ${d.segment}, ${d.region}${city?', '+city:''}.`,{key});
  return {ok:true,key};
 });
}
export async function updateTeam(actor,key,d){
 requireStructureAdmin(actor);
 return transaction(async db=>{
  const t=(await db.query('SELECT * FROM sales_team WHERE key=$1 FOR UPDATE',[key])).rows[0];if(!t)fail('Team not found.',404);
  const name=d.name===undefined?t.display_name:String(d.name).trim(),city=d.city===undefined?t.city:(String(d.city).trim()||null),active=d.active===undefined?t.active:!!d.active;
  if(!name)fail('Enter the team name.');
  if(!active&&t.active){   // inactive teams cannot carry new targets
   const planned=(await db.query(`SELECT coalesce(sum(a.revenue),0)>0 x FROM plan_node n JOIN plan p ON p.id=n.plan_id AND p.stage<>'approved' JOIN plan_assignment a ON a.node_id=n.id WHERE n.team_key=$1`,[key])).rows[0].x;
   if(planned)fail('This team has a target in the open plan. Set its target to 0 first.');
  }
  await db.query('UPDATE sales_team SET display_name=$2,city=$3,active=$4,row_version=row_version+1 WHERE key=$1',[key,name,city,active]);
  await log(db,actor,'org_team_changed',`${name} (${key}): ${[name!==t.display_name&&'renamed',city!==t.city&&'city changed',active!==t.active&&(active?'reactivated':'set inactive')].filter(Boolean).join(', ')||'no change'}.`,{key});
  return {ok:true};
 });
}
// Team leader from a date (ValidFrom); employee null ends the current leader. The leader gets a login (no
// password yet), and an open 2027 seat split moves to them.
export async function setTeamLeader(actor,{team,employee,from}){
 requireStructureAdmin(actor);from=isoDate(from);const key=employee===null||employee===''?null:Number(employee);
 return transaction(async db=>{
  const t=(await db.query('SELECT * FROM sales_team WHERE key=$1',[team])).rows[0];if(!t)fail('Team not found.',404);
  if(key!==null&&!(await db.query('SELECT 1 FROM employee WHERE key=$1',[key])).rowCount)fail('Choose a person from the employee list.');
  await db.query('DELETE FROM team_leader WHERE team_key=$1 AND valid_from>=$2',[team,from]);
  await db.query(`UPDATE team_leader SET valid_to=($2::date-1) WHERE team_key=$1 AND valid_to>=$2`,[team,from]);
  if(key!==null){
   await db.query('INSERT INTO team_leader(team_key,employee_key,valid_from) VALUES($1,$2,$3)',[team,key,from]);
   if(!(await db.query("SELECT 1 FROM role_assignment WHERE employee_key=$1 AND role='Team Leader' AND active",[key])).rowCount){
    let u=(await db.query('SELECT user_id id FROM role_assignment WHERE employee_key=$1 AND active LIMIT 1',[key])).rows[0];
    if(!u)u=(await db.query('INSERT INTO app_user(external_code,display_name,email) SELECT $1,name,NULL FROM employee WHERE key=$2 RETURNING id',['EMP-'+key,key])).rows[0];
    await db.query("INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,'Team Leader',$2)",[u.id,key]);
   }
  }
  // An open seat split in the plan follows the leader on 1 January of the plan year.
  const plan=(await db.query("SELECT id,year FROM plan WHERE stage<>'approved' ORDER BY year DESC LIMIT 1")).rows[0];
  if(plan){const lead=(await db.query('SELECT stap.team_leader_on($1,$2) k',[team,`${plan.year}-01-01`])).rows[0].k;
   const n=(await db.query("SELECT n.id,p.splitter_role,p.splitter_key FROM plan_node n JOIN plan_node p ON p.id=n.parent_id WHERE n.plan_id=$1 AND n.team_key=$2 AND n.status IN ('not_started','draft','rejected')",[plan.id,team])).rows[0];
   if(n)await db.query('UPDATE plan_node SET splitter_role=$2,splitter_key=$3,row_version=row_version+1 WHERE id=$1',[n.id,lead?'Team Leader':n.splitter_role,lead||n.splitter_key]);}
  const who=key===null?null:(await db.query('SELECT name FROM employee WHERE key=$1',[key])).rows[0].name;
  await log(db,actor,'org_leader_set',who?`${who} leads ${t.display_name} from ${from}.`:`${t.display_name} has no team leader from ${from}.`,{team,employee:key,from});
  return {ok:true};
 });
}

export async function rules(){
 const r=Object.fromEntries((await query('SELECT key,value FROM planning_rule')).rows.map(x=>[x.key,x.value]));
 return {tolerance:String(r.tolerance_lyd??1000),rankWeights:r.rank_weights||{},suggestDefault:SUGGEST_ALIASES[r.suggest_default]||r.suggest_default||'last_year',
  patterns:(r.monthly_patterns||[]).map(p=>({name:p.name,pct:p.bp.map(formatPct)})),requireGroupSplit:r.require_group_split!==false,projection:projectionRules(r.projection_rules||{})};
}
export async function setRules(actor,d){
 requireAdmin(actor);
 const tol=toMilli(String(d.tolerance??''));if(tol===null||tol<0n||tol>100000000n)fail('Enter a tolerance between 0 and 100,000 LYD.');
 const w={};for(const r of RANKS){const v=Number(d.rankWeights?.[r]);if(!(v>0&&v<=10))fail(`Rank weight for ${r}: enter a number above 0 (1.0 = average).`);w[r]=Math.round(v*1000)/1000;}
 d.suggestDefault=SUGGEST_ALIASES[d.suggestDefault]||d.suggestDefault;if(!SUGGEST_TYPES[d.suggestDefault])fail('Choose the Suggest split default.');
 // Saved monthly patterns: a name and 12 percentages that add up to 100% (± 0.01%).
 const patterns=(Array.isArray(d.patterns)?d.patterns:[]).map((p,i)=>{
  const name=String(p?.name||'').trim().replace(/\s+/g,' ');if(!name||name.length>40)fail(`Pattern ${i+1}: give it a name of up to 40 characters.`);
  if(!Array.isArray(p.pct)||p.pct.length!==12)fail(`Pattern “${name}”: give 12 monthly percentages.`);
  const bp=p.pct.map((v,m)=>{const x=parsePct(v);if(x===null||x>10000n)fail(`Pattern “${name}”, month ${m+1}: enter a percentage such as 8.33.`);return x;});
  if(!bpComplete(bp))fail(`Pattern “${name}”: the 12 months add up to ${formatPct(bp.reduce((a,b)=>a+b,0n))}%, not 100%.`);
  return {name,bp:bp.map(String)};
 });
 if(new Set(patterns.map(p=>p.name.toLowerCase())).size!==patterns.length)fail('Two saved patterns have the same name.');
 if(patterns.length>20)fail('Keep at most 20 saved patterns.');
 const projection=projectionRules(d.projection||{},m=>fail('Forecast and Prognosis: '+m));
 return transaction(async db=>{
  const before=await rules();
  await db.query(`INSERT INTO planning_rule(key,value) VALUES('tolerance_lyd',$1),('rank_weights',$2),('suggest_default',$3),('monthly_patterns',$4),('require_group_split',$5),('projection_rules',$6) ON CONFLICT(key) DO UPDATE SET value=excluded.value,row_version=planning_rule.row_version+1`,
   [JSON.stringify(Number(String(d.tolerance))),JSON.stringify(w),JSON.stringify(d.suggestDefault),JSON.stringify(patterns),JSON.stringify(d.requireGroupSplit!==false),JSON.stringify(projection)]);
  await log(db,actor,'rules_changed',`Planning rules: tolerance ${d.tolerance} LYD, rank weights ${RANKS.map(r=>gradeLabel('en',r)+' '+w[r]).join(', ')}, Suggest split default ${SUGGEST_TYPES[d.suggestDefault]}, saved monthly patterns: ${patterns.map(p=>p.name).join(', ')||'none'}, Group split required on every send: ${d.requireGroupSplit!==false?'yes':'no'}. Forecast/Prognosis: ${JSON.stringify(projection.seniorityIndex?{...projection,seniorityIndex:Object.fromEntries(Object.entries(projection.seniorityIndex).map(([k,v])=>[gradeLabel('en',k),v]))}:projection)}.`,{before});
  return {ok:true};
 });
}
