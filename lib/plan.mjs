// The 2027 target cascade (approved plan, step 6).
// Top-down: Admin enters the Group and segment targets → Directors split (B2B to the Sales Managers, B2C straight
// to the teams) → Managers split to their teams → the Team Leader, or the next level up where a team has none,
// splits the team to seats. A split is drafted, then released to the level below; release and submit need the
// gap (assigned − split) within the tolerance in every month and for the year.
// Bottom-up: Team Leader → Manager → Director → Admin (consistency check) → CCO → CFO → CEO. A rejection goes back
// one level with a required comment (and optional items). Changing an approved number reopens only its branch.
// Golden rule: only the seat lines add up; amounts handed down are accountability numbers. CEO approval copies the
// seat lines into target_line for 2027.
import {query,transaction,fail,dbKey} from './db.mjs';
import {toMilli} from './format.mjs';
import {gap,gapProblems,zeros,total,apportion,suggestBasis,SUGGEST_TYPES,SUGGEST_ALIASES} from './cascade.mjs';
import {requireAdmin,GROUP_ROLES} from './policy.mjs';
import {employeeOf} from './segment-scope.mjs';
import {logActivity} from './activity.mjs';
import {patternOf,seasonality,hijriShift,evenBp,EVEN,spreadWhole,splitWhole,toMilliMonths} from './monthly.mjs';
import {project,projectionRules,sumSeats} from './projection.mjs';
import {roleLabel} from './i18n/messages.mjs';

export const PLAN_YEAR=2027;
const START=`${PLAN_YEAR}-01-01`,LAST=PLAN_YEAR-1;

const NEXT={CCO:'CFO',CFO:'CEO',CEO:'approved'};
export const plain=m=>{const n=BigInt(m),a=n<0n?-n:n;return (n<0n?'-':'')+(a/1000n)+'.'+String(a%1000n).padStart(3,'0');};
const months12=arr=>{const m=zeros();(arr||[]).forEach((v,i)=>{if(i<12)m[i]=toMilli(v)??0n;});return m;};
function input(arr,what){
 if(!Array.isArray(arr)||arr.length!==12)fail(`${what}: give 12 monthly amounts.`);
 return arr.map((v,i)=>{const m=toMilli(v===''||v===null||v===undefined?'0':v);if(m===null||m<0n)fail(`${what}, month ${i+1}: enter an amount of 0 or more (LYD).`);if(m%1000n)fail(`${what}, month ${i+1}: enter whole LYD (no decimals).`);return m;});
}
const same=(actor,who)=>!!who&&actor.role===who.role&&(who.role==='Admin'||employeeOf(actor)===who.key);

// ------------------------------------------------------------------ loading
export async function load(db,year=PLAN_YEAR,{lock=false}={}){
 const plan=(await db.query(`SELECT * FROM plan WHERE year=$1${lock?' FOR UPDATE':''}`,[year])).rows[0];if(!plan)return null;
 const nodes=(await db.query(`SELECT n.*,(SELECT json_agg(revenue::text ORDER BY month) FROM plan_assignment a WHERE a.node_id=n.id) assigned_raw FROM plan_node n WHERE n.plan_id=$1`,[plan.id])).rows;
 const byId=new Map(nodes.map(n=>[n.id,n]));
 for(const n of nodes){n.assigned=n.assigned_raw?months12(n.assigned_raw):null;delete n.assigned_raw;}
 const seatRows=(await db.query(`SELECT l.*,e.name employee_name FROM plan_seat_line l LEFT JOIN employee e ON e.key=l.employee_key WHERE l.plan_id=$1 ORDER BY l.seat_key,l.month`,[plan.id])).rows;
 const seats=new Map();
 for(const r of seatRows){if(!seats.has(r.node_id))seats.set(r.node_id,new Map());const m=seats.get(r.node_id);if(!m.has(r.seat_key))m.set(r.seat_key,{key:r.seat_key,employee_key:r.employee_key,employee_name:r.employee_name,months:zeros()});m.get(r.seat_key).months[r.month-1]=toMilli(r.revenue);}
 const tol=toMilli(String((await db.query("SELECT value FROM planning_rule WHERE key='tolerance_lyd'")).rows[0]?.value??1000));
 const kids=id=>nodes.filter(n=>n.parent_id===id).sort((a,b)=>a.name.localeCompare(b.name));
 const people=new Map((await db.query(`SELECT r.role,r.employee_key,u.id user_id,u.display_name FROM role_assignment r JOIN app_user u ON u.id=r.user_id WHERE r.active`)).rows.map(r=>[`${r.role}|${r.employee_key??''}`,r]));
 const names=new Map((await db.query('SELECT key,name FROM employee')).rows.map(r=>[r.key,r.name]));
 const packages=(await db.query('SELECT * FROM plan_package WHERE plan_id=$1 ORDER BY sent_at,id',[plan.id])).rows;
 const rules=Object.fromEntries((await db.query("SELECT key,value FROM planning_rule WHERE key='require_group_split'")).rows.map(r=>[r.key,r.value]));
 return {plan,nodes,byId,seats,tol,kids,people,names,packages,requireGroupSplit:rules.require_group_split!==false,root:nodes.find(n=>n.level==='group')};
}
const splitter=n=>({role:n.splitter_role,key:n.splitter_key});
// A segment sent to the CCO is locked, with everything below it, until the CEO approves it or a rejection unlocks it.
const segmentOf=(st,n)=>!n||n.level==='group'?null:n.level==='segment'?n:segmentOf(st,st.byId.get(n.parent_id));
const lockedBy=(st,n)=>{const s=segmentOf(st,n);return s?.status==='sent'?s:null;};
const OPEN_STAGES=['CCO','CFO','CEO'];
const openPackages=st=>st.packages.filter(p=>OPEN_STAGES.includes(p.stage));
const packageOf=(st,code)=>[...st.packages].reverse().find(p=>p.segments.includes(code)&&p.stage!=='rejected');
function approver(st,n){if(n.level==='group')return null;if(n.level==='segment')return {role:'Admin',key:null};return splitter(st.byId.get(n.parent_id));}
const userOf=(st,who)=>who&&st.people.get(`${who.role}|${who.role==='Admin'?'':who.key??''}`);
// The node's current split: draft amounts per child (or the released ones), or its seat lines.
function split(st,n){
 if(n.level==='team')return [...(st.seats.get(n.id)?.values()||[])].map(s=>({key:s.key,months:s.months}));
 return st.kids(n.id).map(c=>({key:c.id,months:n.draft[c.id]?months12(n.draft[c.id]):c.assigned||zeros()}));
}
const gapOf=(st,n)=>gap(n.assigned||zeros(),split(st,n).map(c=>c.months));
const ancestors=(st,n)=>{const out=[];let p=st.byId.get(n.parent_id);while(p){out.push(p);p=st.byId.get(p.parent_id);}return out;};
function visible(actor,st,n){
 if(actor.role==='Admin'||GROUP_ROLES.includes(actor.role))return true;
 return [n,...ancestors(st,n)].some(x=>same(actor,splitter(x)))||same(actor,approver(st,n));
}
// What the actor may do on a node now.
function rights(actor,st,n){
 if(lockedBy(st,n))return {edit:false,release:false,submit:false,approve:false,reject:false,reopen:false,addSeat:false,locked:true};
 const mine=same(actor,splitter(n)),approves=same(actor,approver(st,n)),open=['draft','rejected'].includes(n.status);
 const parent=st.byId.get(n.parent_id);
 const parentOpen=!parent||['draft','rejected'].includes(parent.status)||parent.level==='group';
 return {edit:mine&&open,release:mine&&open&&n.level!=='team',submit:mine&&open&&n.level!=='group',
  approve:approves&&n.status==='submitted',reject:approves&&(n.status==='submitted'||(n.status==='approved'&&parentOpen)),
  reopen:mine&&['submitted','approved','final'].includes(n.status)&&n.level!=='group'||(n.level==='group'&&actor.role==='Admin'&&n.status==='approved'),
  addSeat:mine&&open&&n.level==='team'};
}

// ------------------------------------------------------------------ audit
async function decide(db,actor,st,n,decision,{comment=null,items=[],stage=null,recipient=null,details={},package:pkg=null}={}){
 await db.query('INSERT INTO plan_decision(plan_id,node_id,actor_user_id,actor_name,actor_role,decision,comment,items,stage,package_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
  [st.plan.id,n?.id||null,actor.id||null,actor.display_name||'System',actor.role,decision,comment,JSON.stringify(items),stage,pkg]);
 const action={release:'plan_released',submit:'plan_submitted',approve:'plan_approved',reject:'plan_rejected',reopen:'plan_reopened',admin_check:'plan_admin_check',auto_approve:'plan_approved'}[decision];
 const sum=n?total((n.level==='team'||decision!=='release'?split(st,n).map(c=>c.months):[n.assigned||zeros()]).flat()):null;
 await logActivity(db,actor,action,{plan:{id:st.plan.id,name:st.plan.name,year:PLAN_YEAR},from:n?.name||null,to:stage,recipientId:recipient?.user_id||null,comment:comment||(n?`${n.name}`:null),value:sum===null?null:plain(sum),details:{node:n?.id,level:n?.level,items,...details}});
}
async function snapshot(db,actor,st,n){
 const rev=(await db.query('SELECT coalesce(max(revision),0)+1 r FROM plan_revision WHERE plan_id=$1 AND node_id=$2',[st.plan.id,n.id])).rows[0].r;
 await db.query('INSERT INTO plan_revision(plan_id,node_id,revision,snapshot,created_by) VALUES($1,$2,$3,$4,$5)',[st.plan.id,n.id,rev,JSON.stringify({assigned:(n.assigned||zeros()).map(plain),split:split(st,n).map(c=>({key:c.key,name:st.byId.get(c.key)?.name||c.key,months:c.months.map(plain)}))}),actor.id||null]);
 return rev;
}
const setStatus=(db,n,status)=>{n.status=status;return db.query('UPDATE plan_node SET status=$2,updated_at=now(),row_version=row_version+1 WHERE id=$1',[n.id,status]);};
const setStage=(db,st,stage)=>{st.plan.stage=stage;return db.query('UPDATE plan SET stage=$2,row_version=row_version+1,approved_at=CASE WHEN $2=\'approved\' THEN now() ELSE approved_at END WHERE id=$1',[st.plan.id,stage]);};
// Reopening a node puts it and every node above it back in its splitter's hands; siblings keep their approval.
async function reopenUp(db,st,n){
 for(const a of ancestors(st,n))if(['submitted','approved','final'].includes(a.status))await setStatus(db,a,'draft');
 await syncStage(db,st);
}

// ------------------------------------------------------------------ start
export async function startPlan(actor){
 requireAdmin(actor);
 return transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(2027)');
  if((await db.query('SELECT 1 FROM plan WHERE year=$1',[PLAN_YEAR])).rowCount)fail(`The ${PLAN_YEAR} plan already exists.`,409);
  if(!(await db.query('SELECT 1 FROM target_line WHERE year=$1 LIMIT 1',[LAST])).rowCount)fail(`Import the ${LAST} targets first: the ${PLAN_YEAR} seats start from December ${LAST}.`);
  const plan=(await db.query('INSERT INTO plan(year,name,created_by) VALUES($1,$2,$3) RETURNING *',[PLAN_YEAR,`${PLAN_YEAR} targets`,actor.id])).rows[0];
  const node=async(o)=>(await db.query('INSERT INTO plan_node(plan_id,parent_id,level,segment_id,manager_key,team_key,splitter_role,splitter_key,status,name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
   [plan.id,o.parent??null,o.level,o.segment??null,o.manager??null,o.team??null,o.role,o.key??null,o.status??'not_started',o.name])).rows[0];
  const group=await node({level:'group',role:'Admin',status:'draft',name:`Group ${PLAN_YEAR}`});
  const teams=(await db.query(`SELECT t.key,t.display_name,t.segment_id,g.code segment,stap.team_manager_on(t.key,$1) manager,stap.team_director_on(t.key,$1) director,stap.team_leader_on(t.key,$1) leader
   FROM sales_team t JOIN segment g ON g.id=t.segment_id WHERE t.active ORDER BY g.code,t.display_name`,[START])).rows;
  const name=async k=>(await db.query('SELECT name FROM employee WHERE key=$1',[k])).rows[0]?.name||`#${k}`;
  for(const seg of ['B2B','B2C']){
   const segTeams=teams.filter(t=>t.segment===seg);if(!segTeams.length)continue;
   const director=segTeams[0].director;if(!director)fail(`No Director is assigned to ${seg}.`);
   const s=await node({parent:group.id,level:'segment',segment:segTeams[0].segment_id,role:'Director',key:director,name:seg});
   const parents=new Map();
   for(const t of segTeams){
    let parent=s,parentRole='Director',parentKey=director;
    if(t.manager){   // B2B: under the Sales Manager by rule. B2C has no Sales Managers.
     if(!parents.has(t.manager))parents.set(t.manager,await node({parent:s.id,level:'manager',segment:t.segment_id,manager:t.manager,role:'Sales Manager',key:t.manager,name:`${await name(t.manager)} · ${seg}`}));
     parent=parents.get(t.manager);parentRole='Sales Manager';parentKey=t.manager;
    }
    // No Team Leader: the next level up splits the team to seats.
    const tn=await node({parent:parent.id,level:'team',segment:t.segment_id,team:t.key,role:t.leader?'Team Leader':parentRole,key:t.leader||parentKey,name:t.display_name});
    t.node=tn.id;
   }
  }
  // Seats: those occupied or vacant in December of the last year, plus Mohamed Eljhawi's own quota in مبيعات الإدارة.
  await db.query(`INSERT INTO seat(key,team_key,origin,notes) VALUES('MJ-BEN-BC-05-S42','MJ-BEN-BC-05','Plan','Mohamed Eljhawi own quota from ${PLAN_YEAR}') ON CONFLICT(key) DO NOTHING`);
  const dec=(await db.query(`SELECT v.seat_key,v.team_key,v.employee_key FROM target_line_view v JOIN sales_team t ON t.key=v.team_key AND t.active WHERE v.year=$1 AND v.month=12
   UNION SELECT 'MJ-BEN-BC-05-S42','MJ-BEN-BC-05',42 WHERE EXISTS(SELECT 1 FROM sales_team WHERE key='MJ-BEN-BC-05' AND active) AND EXISTS(SELECT 1 FROM employee WHERE key=42) ORDER BY 1`,[LAST])).rows;
  for(const d of dec){const t=teams.find(x=>x.key===d.team_key);if(!t)continue;
   await db.query('INSERT INTO plan_seat_line(plan_id,node_id,seat_key,employee_key,month,revenue) SELECT $1,$2,$3,$4,m,0 FROM generate_series(1,12) m',[plan.id,t.node,d.seat_key,d.employee_key]);}
  const st=await load(db);
  await logActivity(db,actor,'plan_started',{plan:{id:plan.id,name:plan.name,year:PLAN_YEAR},comment:`${PLAN_YEAR} plan started: ${st.nodes.length} nodes, ${dec.length} seats (December ${LAST} seats + Mohamed Eljhawi's own quota).`});
  return {id:plan.id,nodes:st.nodes.length,seats:dec.length};
 });
}

// ------------------------------------------------------------------ reading
function nodeView(actor,st,n){
 const g=gapOf(st,n),who=splitter(n),ap=approver(st,n);
 return {id:n.id,parent:n.parent_id,level:n.level,name:n.name,team:n.team_key,status:n.status,version:n.row_version,
  splitter:{...who,name:who.role==='Admin'?'Admin':st.names.get(who.key)},approver:ap&&{...ap,name:ap.role==='Admin'?'Admin':st.names.get(ap.key)},
  assigned:n.assigned?.map(plain)||null,assignedAnnual:n.assigned?plain(total(n.assigned)):null,
  split:plain(total(g.split)),gap:g.months.map(plain),gapAnnual:plain(g.annual),problems:n.assigned?gapProblems(g,st.tol).map(p=>({month:p.month,gap:plain(p.gap)})):[],
  seats:n.level==='team'?(st.seats.get(n.id)?.size||0):undefined,released:!!n.released_at,stage:n.level==='segment'&&n.status==='sent'?packageOf(st,n.name)?.stage:undefined,rights:rights(actor,st,n)};
}
const wholeGroupView=actor=>actor.role==='Admin'||GROUP_ROLES.includes(actor.role);
export async function planOverview(actor,year=PLAN_YEAR){
 const st=await load({query});if(!st)return {plan:null,canStart:actor.role==='Admin'};
 const seatTotal=zeros();for(const m of st.seats.values())for(const s of m.values())s.months.forEach((v,i)=>seatTotal[i]+=v);
 return {plan:{id:st.plan.id,year:st.plan.year,name:st.plan.name,stage:st.plan.stage,approvedAt:st.plan.approved_at,version:st.plan.row_version},
  tolerance:plain(st.tol),seatTotal:seatTotal.map(plain),seatTotalAnnual:plain(total(seatTotal)),
  nodes:st.nodes.filter(n=>visible(actor,st,n)).map(n=>nodeView(actor,st,n)),
  segments:st.kids(st.root.id).map(x=>({id:x.id,code:x.name,status:x.status,stage:x.status==='sent'?packageOf(st,x.name)?.stage:null,sendable:x.status==='approved'})),
  packages:wholeGroupView(actor)?st.packages.map(p=>({id:p.id,segments:p.segments,sent:p.sent_segments,stage:p.stage,label:packageLabel(st,p),sentBy:p.sent_by_name,sentAt:p.sent_at,closedAt:p.closed_at})):[],
  stageActions:{check:actor.role==='Admin'&&st.kids(st.root.id).some(x=>x.status==='approved'),approve:GROUP_ROLES.includes(actor.role)&&openPackages(st).some(p=>p.stage===actor.role),reject:GROUP_ROLES.includes(actor.role)&&openPackages(st).some(p=>p.stage===actor.role)}};
}
async function lastYear(db,n){
 if(n.level==='team')return new Map((await db.query('SELECT seat_key k,sum(revenue)::text v FROM target_line WHERE year=$1 GROUP BY 1',[LAST])).rows.map(r=>[r.k,r.v]));
 return new Map((await db.query(`SELECT c.id k,(SELECT coalesce(sum(x.revenue),0)::text FROM team_month_total x JOIN plan_node t ON t.team_key=x.team_key AND t.plan_id=c.plan_id
   WHERE x.year=$2 AND (t.id=c.id OR t.parent_id=c.id OR t.parent_id IN (SELECT id FROM plan_node WHERE parent_id=c.id))) v FROM plan_node c WHERE c.parent_id=$1`,[n.id,LAST])).rows.map(r=>[r.k,r.v]));
}
// Monthly patterns for the % mode and the suggest split, in basis points (as strings): the 2026 target pattern and
// the 2025–2026 actual seasonality (December 2026 not loaded yet is completed from 2025). Seats take their team's
// actual seasonality (one person's months are too noisy) and their own 2026 target pattern.
async function history(){
 const loaded=new Map((await query(`SELECT year,max(month) m FROM (SELECT year,month FROM actual_salesperson_month UNION ALL SELECT year,month FROM actual_team_unassigned_month) x WHERE year IN ($1,$2) GROUP BY 1`,[LAST-1,LAST])).rows.map(r=>{const now=today();return [r.year,Math.min(r.m,r.year<now.getFullYear()?12:r.year===now.getFullYear()?now.getMonth():0)];}));
 const act=new Map(),tTeam=new Map(),tSeat=new Map(),add=(map,k,i,v)=>{if(!map.has(k))map.set(k,zeros());map.get(k)[i]+=toMilli(v);};
 for(const r of (await query('SELECT team_key k,year,month,sum(revenue)::text v FROM actual_team_month WHERE year IN ($1,$2) GROUP BY 1,2,3',[LAST-1,LAST])).rows)add(act,r.k+'|'+r.year,r.month-1,r.v);
 for(const r of (await query('SELECT team_key k,month,sum(revenue)::text v FROM team_month_total WHERE year=$1 GROUP BY 1,2',[LAST])).rows)add(tTeam,r.k,r.month-1,r.v);
 for(const r of (await query('SELECT seat_key k,month,sum(revenue)::text v FROM target_line WHERE year=$1 GROUP BY 1,2',[LAST])).rows)add(tSeat,r.k,r.month-1,r.v);
 const sum=(map,keys)=>{const t=zeros();let any=false;for(const k of keys){const m=map.get(k);if(m){any=true;m.forEach((v,i)=>t[i]+=v);}}return any?t:null;};
 // A year's series for some teams: months not loaded yet are null; a loaded month with no sales is 0.
 const series=(teams,y)=>{const n=loaded.get(y)||0;if(!n)return null;const t=sum(act,teams.map(k=>k+'|'+y))||zeros();return t.map((v,i)=>i<n?v:null);};
 const actual=teams=>{const p=seasonality([series(teams,LAST-1),series(teams,LAST)]);return p&&hijriShift(p,{sourceYear:`${LAST-1}-${LAST}`,targetYear:PLAN_YEAR});};
 const out=p=>p?p.map(String):null;
 return {teams:keys=>({target2026:out(patternOf(sum(tTeam,keys)||zeros())),actual:out(actual(keys))}),
  seat:(key,team)=>({target2026:out(patternOf(tSeat.get(key)||zeros())),actual:out(actual([team]))}),loaded:Object.fromEntries(loaded)};
}
const teamsUnder=(st,n)=>n.level==='team'?[n.team_key]:st.kids(n.id).flatMap(c=>teamsUnder(st,c));

// ---- Forecast and Prognosis inputs (the model itself is lib/projection.mjs)
const ymOf=(y,m)=>y*12+m-1;
// The date that decides which months are closed; STAP_TODAY (YYYY-MM-DD) pins it for tests.
const today=()=>process.env.STAP_TODAY?new Date(process.env.STAP_TODAY+'T12:00:00Z'):new Date();
// Part 1: 2025 and 2026 actuals per person and month (the history follows the person), per team (months not loaded
// yet are null), and who sat in each seat each month (for a person who changed segment, the seat's history).
export async function loadActuals(db){
 const Y0=LAST-1,years=[Y0,LAST];
 // Only closed months count: a month still running (e.g. November while it is November) is left out.
 const now=today(),closed=y=>y<now.getFullYear()?12:y===now.getFullYear()?now.getMonth():0;
 const loaded=Object.fromEntries((await db.query(`SELECT year,max(month) m FROM (SELECT year,month FROM actual_salesperson_month UNION ALL SELECT year,month FROM actual_team_unassigned_month) x WHERE year=ANY($1) GROUP BY 1`,[years])).rows.map(r=>[r.year,Math.min(r.m,closed(r.year))]));
 const teamSegment=new Map((await db.query('SELECT t.key,g.code FROM sales_team t JOIN segment g ON g.id=t.segment_id')).rows.map(r=>[r.key,r.code]));
 const teamSeries=new Map();
 for(const t of teamSegment.keys())teamSeries.set(t,Object.fromEntries(years.map(y=>[y,loaded[y]?Array.from({length:12},(_,i)=>i<loaded[y]?0:null):null])));
 for(const r of (await db.query('SELECT team_key,year,month,sum(revenue)::float8 v FROM actual_team_month WHERE year=ANY($1) GROUP BY 1,2,3',[years])).rows){const s=teamSeries.get(r.team_key)?.[r.year];if(s&&s[r.month-1]!==null)s[r.month-1]+=r.v;}
 const personMonths=new Map();
 for(const r of (await db.query('SELECT employee_key e,team_key,year,month,sum(revenue)::float8 v FROM actual_salesperson_month WHERE year=ANY($1) GROUP BY 1,2,3,4 ORDER BY 3,4',[years])).rows){
  if(r.month>(loaded[r.year]||0))continue;
  if(!personMonths.has(r.e))personMonths.set(r.e,new Map());const m=personMonths.get(r.e),k=ymOf(r.year,r.month),x=m.get(k);
  m.set(k,{revenue:(x?.revenue||0)+r.v,team:r.team_key});}
 const seatOccupant=new Map();
 for(const r of (await db.query('SELECT DISTINCT seat_key,year,month,employee_key FROM target_line WHERE year=ANY($1) AND employee_key IS NOT NULL',[years])).rows){
  if(!seatOccupant.has(r.seat_key))seatOccupant.set(r.seat_key,new Map());seatOccupant.get(r.seat_key).set(ymOf(r.year,r.month),r.employee_key);}
 return {loaded,teamSegment,teamSeries,personMonths,seatOccupant};
}
// Part 2: each person's rank per 2027 month and the model's coefficients. A rank dated in the future is a scheduled
// promotion: it counts from its effective month on (the rank held on the month's last day). The seniority index per
// rank comes from Planning rules (Junior 0.70, Mid 1.00, Senior 1.25, Lead 1.40); with indexFromData the model
// works it out per segment where a rank has at least indexMinPeople people.
export async function loadRanks(db){
 const by=new Map();
 for(const r of (await db.query('SELECT employee_key e,rank,valid_from::text f,valid_to::text t,assumed FROM employee_rank ORDER BY employee_key,valid_from')).rows){if(!by.has(r.e))by.set(r.e,[]);by.get(r.e).push(r);}
 const on=(e,date)=>(by.get(e)||[]).find(r=>r.f<=date&&date<=r.t)||null;
 const latest=e=>(by.get(e)||[]).at(-1)||null;
 const monthEnd=i=>new Date(Date.UTC(PLAN_YEAR,i+1,0)).toISOString().slice(0,10);
 const stored=(await db.query("SELECT value FROM planning_rule WHERE key='projection_rules'")).rows[0]?.value||{};
 return {
  months:e=>Array.from({length:12},(_,i)=>(on(e,monthEnd(i))||latest(e))?.rank||null),
  assumed:e=>!!(on(e,monthEnd(0))||latest(e))?.assumed,
  latest:e=>latest(e)?.rank||null,
  rules:projectionRules(stored,m=>fail('Planning rules: '+m)),
 };
}
// Part 3: hire and leave dates, and the 2027 seats of the plan, occupied or vacant. A vacant seat has a planned hire
// month (unset: January) and a planned rank (unset: its last occupant's rank, else Junior). The model works out each
// month's availability and ramp-up (40% months 1–3, 70% months 4–6, then 100%) from these.
const ymText=d=>d?ymOf(Number(d.slice(0,4)),Number(d.slice(5,7))):null;
export async function loadPeople(db,st,ranks){
 const emp=new Map((await db.query('SELECT key,hire_date::text h,leave_date::text l FROM employee')).rows.map(r=>[r.key,{hireYm:ymText(r.h),leaveYm:ymText(r.l)}]));
 const plans=new Map((await db.query('SELECT seat_key,hire_month,planned_rank FROM plan_seat WHERE plan_id=$1',[st.plan.id])).rows.map(r=>[r.seat_key,r]));
 const lastOccupant=new Map((await db.query('SELECT DISTINCT ON (seat_key) seat_key,employee_key FROM target_line WHERE employee_key IS NOT NULL ORDER BY seat_key,year DESC,month DESC')).rows.map(r=>[r.seat_key,r.employee_key]));
 const seats=[];
 for(const [node,m] of st.seats)for(const s of m.values()){
  const vacant=!s.employee_key,p=plans.get(s.key),def=(lastOccupant.has(s.key)&&ranks.latest(lastOccupant.get(s.key)))||'Junior';
  seats.push({key:s.key,node,employee:s.employee_key||null,vacant,hireMonth:vacant?p?.hire_month??null:null,plannedRank:vacant?p?.planned_rank||def:null,
   plannedRankSet:!!p?.planned_rank,...(vacant?{hireYm:null,leaveYm:null}:emp.get(s.employee_key)||{hireYm:null,leaveYm:null})});
 }
 return seats;
}
// Part 4: one model input for the whole plan, then Forecast and Prognosis per seat and the exact sum per node
// (Group → segment → manager → team → seat). Each node also gets its Seniority mix index (Σ index ÷ seats).
// Cached per plan. The key fingerprints everything the model reads, so any change (actuals imported, a seat added or
// planned, a rank or person changed, a team moved, Planning rules saved, a new month closed) builds it again.
const projectionCache=new Map();
async function projectionKey(db,planId){
 const r=(await db.query(`SELECT concat_ws('|',
  (SELECT count(*)||':'||coalesce(max(updated_at)::text,'') FROM actual_salesperson_month),
  (SELECT count(*)||':'||coalesce(sum(revenue),0) FROM actual_team_unassigned_month),
  (SELECT count(*)||':'||coalesce(max(id),0) FROM target_line WHERE year<$2),
  (SELECT count(*)||':'||coalesce(max(id),0)||':'||coalesce(sum(valid_to-valid_from),0) FROM employee_rank),
  (SELECT coalesce(sum(row_version),0)||':'||count(*) FROM employee),
  (SELECT md5(coalesce(string_agg(key||segment_id::text||active::text,',' ORDER BY key),'')) FROM sales_team),
  (SELECT coalesce(sum(row_version),0) FROM planning_rule),
  (SELECT count(*)||':'||coalesce(sum(row_version),0) FROM plan_seat WHERE plan_id=$1),
  (SELECT count(*)||':'||coalesce(sum(coalesce(employee_key,0)),0) FROM plan_seat_line WHERE plan_id=$1),
  to_char(now(),'YYYY-MM')) k`,[planId,PLAN_YEAR])).rows[0].k;
 return r+'|'+(process.env.STAP_TODAY||'');
}
export async function projectPlan(db,st){
 const key=await projectionKey(db,st.plan.id),hit=projectionCache.get(dbKey()+'|'+st.plan.id);
 if(hit?.key===key)return hit.value;
 const value=await buildProjection(db,st);projectionCache.set(dbKey()+'|'+st.plan.id,{key,value});return value;
}
async function buildProjection(db,st){
 const [actuals,ranks]=await Promise.all([loadActuals(db),loadRanks(db)]),people=await loadPeople(db,st,ranks);
 const seats=people.map(s=>{
  const n=st.byId.get(s.node),manager=ancestors(st,n).find(a=>a.level==='manager')?.manager_key||null;
  return {...s,team:n.team_key,segment:actuals.teamSegment.get(n.team_key),manager,
   ranks:s.employee?ranks.months(s.employee):Array(12).fill(s.plannedRank),rankAssumed:s.employee?ranks.assumed(s.employee):!s.plannedRankSet};
 });
 const bySeat=project({year:PLAN_YEAR,seats,...actuals},ranks.rules);
 const byNode=new Map(),walk=n=>{const list=n.level==='team'?[...(st.seats.get(n.id)?.keys()||[])].map(k=>bySeat.get(k)).filter(Boolean):st.kids(n.id).flatMap(walk);byNode.set(n.id,sumSeats(list));return list;};
 walk(st.root);
 return {bySeat,byNode,seats:new Map(seats.map(s=>[s.key,s])),rules:ranks.rules,loaded:actuals.loaded};
}
export async function nodeDetail(actor,id){
 const st=await load({query});if(!st)fail('The plan has not been started.',404);
 const n=st.byId.get(id);if(!n||!visible(actor,st,n))fail('This part of the plan is outside your scope.',n?403:404);
 const ly=await lastYear({query},n);
 const ranks=n.level==='team'?new Map((await query(`SELECT employee_key,rank,assumed FROM employee_rank WHERE $1::date BETWEEN valid_from AND valid_to`,[`${LAST}-12-01`])).rows.map(r=>[r.employee_key,r])):new Map();
 const children=n.level==='team'?[...(st.seats.get(n.id)?.values()||[])].map(s=>({key:s.key,kind:'seat',name:s.employee_name||'Vacant seat',employee:s.employee_key,rank:ranks.get(s.employee_key)?.rank||null,rankAssumed:!!ranks.get(s.employee_key)?.assumed,months:s.months.map(plain),lastYear:ly.get(s.key)||'0.000'}))
  :st.kids(n.id).map(c=>({key:c.id,kind:c.level,name:c.name,status:c.status,months:(n.draft[c.id]?months12(n.draft[c.id]):c.assigned||zeros()).map(plain),released:c.assigned?.map(plain)||null,lastYear:ly.get(c.id)||'0.000'}));
 const timeline=(await query(`SELECT d.*,n.name node_name FROM plan_decision d LEFT JOIN plan_node n ON n.id=d.node_id WHERE d.plan_id=$1 AND (d.node_id=$2 OR d.node_id IN (SELECT id FROM plan_node WHERE parent_id=$2)) ORDER BY d.created_at,d.id`,[st.plan.id,id])).rows;
 const revisions=(await query('SELECT revision,created_at,snapshot FROM plan_revision WHERE plan_id=$1 AND node_id=$2 ORDER BY revision DESC',[st.plan.id,id])).rows;
 const h=await history(),own=n.level==='team'?h.teams([n.team_key]):h.teams(teamsUnder(st,n));
 for(const c of children)c.patterns=c.kind==='seat'?h.seat(c.key,n.team_key):h.teams(teamsUnder(st,st.byId.get(c.key)));
 // Forecast and Prognosis: seats with their working and flags; parts as the sum of their seats.
 const proj=await projectPlan({query},st),money=x=>({annual:plain(x.annual*1000n),months:x.months.map(v=>plain(v*1000n))});
 for(const c of children){
  if(c.kind==='seat'){const x=proj.bySeat.get(c.key),s=proj.seats.get(c.key);if(!x)continue;
   c.forecast={...money(x.forecast),working:x.forecast.working,flags:x.forecast.flags};c.prognosis={...money(x.prognosis),working:x.prognosis.working,flags:x.prognosis.flags};
   Object.assign(c,{index:x.index,active:x.active,vacant:s.vacant,hireMonth:s.hireMonth,plannedRank:s.plannedRank});}
  else{const x=proj.byNode.get(c.key),sum=[`Sum of ${x.seats} seat${x.seats===1?'':'s'}`];c.forecast={...money(x.forecast),working:sum,flags:[]};c.prognosis={...money(x.prognosis),working:sum,flags:[]};c.mix=x.mix;}
 }
 const mine=proj.byNode.get(n.id),total=[`Sum of ${mine.seats} seat${mine.seats===1?'':'s'}`],reference={forecast:{...money(mine.forecast),working:total,flags:[]},prognosis:{...money(mine.prognosis),working:total,flags:[]},mix:mine.mix,blend:{forecast:proj.rules.blendForecast,prognosis:proj.rules.blendPrognosis}};
 const rules=Object.fromEntries((await query("SELECT key,value FROM planning_rule WHERE key='monthly_patterns'")).rows.map(r=>[r.key,r.value]));
 const patterns={received:n.assigned?(patternOf(n.assigned)||evenBp()).map(String):null,...own,custom:rules.monthly_patterns||[]};
 return {plan:{stage:st.plan.stage,year:st.plan.year},tolerance:plain(st.tol),node:nodeView(actor,st,n),patterns,reference,actualsLoaded:h.loaded,parent:n.parent_id?{id:n.parent_id,name:st.byId.get(n.parent_id).name}:null,children,timeline,revisions,
  note:n.level==='team'&&n.splitter_role!=='Team Leader'?`${n.name} has no Manager, so ${st.names.get(n.splitter_key)} (${roleLabel('en',n.splitter_role)}) splits it to seats.`:null};
}
// Suggest split fills the draft only; nothing is saved. `assigned` lets the Admin suggest the segment split from
// a Group target typed but not saved yet. Every fallback comes back as a note so the screen can say why.
const seatsUnder=(st,n)=>n.level==='team'?[...(st.seats.get(n.id)?.values()||[])]:st.kids(n.id).flatMap(c=>seatsUnder(st,c));
export const PATTERNS={received:'the target received',even:'even months',target2026:'the 2026 target pattern',actual:'2025–26 actual seasonality'};
export async function suggest(actor,id,{method,assigned,pattern='received'}={}){
 const d=await nodeDetail(actor,id);
 if(!d.node.rights.edit)fail(d.node.status==='not_started'?'This part has not received its target yet. The level above must release it first.':'Only the person splitting this node can use Suggest split, while it is open.',d.node.status==='not_started'?422:403);
 const rules=Object.fromEntries((await query('SELECT key,value FROM planning_rule')).rows.map(r=>[r.key,r.value]));
 const type=SUGGEST_ALIASES[!method||method==='default'?rules.suggest_default:method]||(!method||method==='default'?rules.suggest_default:method);
 if(!SUGGEST_TYPES[type])fail('Choose a Suggest type from the list.');
 let target=d.node.assigned?months12(d.node.assigned):null;
 if(assigned!==undefined){if(d.node.level!=='group')fail('Only the Group target can be used before it is saved.');target=input(assigned,'Group target');}
 if(!target)fail(d.node.level==='group'?'Enter the Group target first.':'This part has not received its target yet. The level above must release it first.');
 if(total(target)===0n)fail(d.node.level==='group'?'Enter the Group target first.':`${d.node.name} received a target of 0 LYD: there is nothing to split.`);
 if(!d.children.length)fail(d.node.level==='team'?'This team has no seats. Add a seat first.':'There is nothing below this part to split to.');
 let children;
 const fp=c=>({forecast:c.forecast?.annual,prognosis:c.prognosis?.annual});
 if(d.node.level==='team')children=d.children.map(c=>({name:c.name,lastYear:c.lastYear,rank:c.rank,...fp(c)}));
 else{   // a part's rank weight is the sum of its seats' rank weights
  const st=await load({query}),ranks=new Map((await query('SELECT employee_key,rank FROM employee_rank WHERE $1::date BETWEEN valid_from AND valid_to',[`${LAST}-12-01`])).rows.map(r=>[r.employee_key,r.rank]));
  const w=r=>BigInt(Math.round(1000*Number(rules.rank_weights?.[r]??1)));
  children=d.children.map(c=>({name:c.name,lastYear:c.lastYear,...fp(c),rankWeight:seatsUnder(st,st.byId.get(c.key)).reduce((a,s)=>a+w(ranks.get(s.employee_key)),0n)}));
 }
 const unit=d.node.level==='team'?'seat':'part',basis=suggestBasis(children,{method:type,rankWeights:rules.rank_weights,unit,blend:d.reference.blend}),notes=[...basis.notes];
 // Whole LYD. Following the target received keeps every month and every row exact (gap 0); another pattern
 // spreads each row's year by that pattern, so single months can differ from the target received.
 let units;
 if(!pattern||pattern==='received')units=splitWhole(target,basis.weights);
 else{
  const custom=String(pattern).startsWith('custom:')?(d.patterns.custom||[]).find(p=>'custom:'+p.name===pattern):null;
  if(String(pattern).startsWith('custom:')&&!custom)fail('That saved pattern no longer exists. Choose another.');
  if(!custom&&!PATTERNS[pattern])fail('Choose a monthly pattern from the list.');
  const fallback=(patternOf(target)||evenBp()),missing=[];
  const annual=apportion((total(target)+500n)/1000n,basis.weights);
  units=annual.map((a,i)=>{let bp=custom?custom.bp:pattern==='even'?EVEN:d.children[i].patterns[pattern];if(!bp){missing.push(d.children[i]);bp=fallback;}return spreadWhole(a,bp.map(BigInt));});
  if(missing.length)notes.push(`No ${PATTERNS[pattern]} for ${missing.length} ${unit}${missing.length===1?'':'s'} (${missing.slice(0,3).map(c=>c.name).join(', ')}${missing.length>3?' …':''}); used the target received.`);
  notes.push(`Each row follows ${custom?`the saved pattern “${custom.name}”`:PATTERNS[pattern]}, so single months can differ from the target received. Every year adds up.`);
 }
 const label=type==='blended'?`Blended ${Math.round(100*d.reference.blend.forecast)}% Forecast / ${Math.round(100*d.reference.blend.prognosis)}% Prognosis`:SUGGEST_TYPES[type];
 return {method:type,label,pattern:pattern||'received',notes,children:d.children.map((c,i)=>({key:c.key,months:toMilliMonths(units[i]).map(plain)}))};
}

// ------------------------------------------------------------------ actions (one transaction each, plan row locked)
async function act(actor,id,fn){
 return transaction(async db=>{
  const st=await load(db,PLAN_YEAR,{lock:true});if(!st)fail('The plan has not been started.',404);
  const n=id?st.byId.get(id):null;if(id&&(!n||!visible(actor,st,n)))fail('This part of the plan is outside your scope.',n?403:404);
  return fn(db,st,n);
 });
}
const need=(ok,msg)=>{if(!ok)fail(msg,403);};
const checkVer=(n,v)=>{if(v!==undefined&&String(v)!==String(n.row_version))fail('Someone changed this part of the plan since you opened it. Reload to see the latest numbers.',409);};

// Admin: the Group target (its own assignment). The segment targets are the Group node's split.
export const setGroupTarget=(actor,{months,version})=>act(actor,null,async(db,st)=>{
 requireAdmin(actor);const g=st.root;need(rights(actor,st,g).edit,'Reopen the Group plan before changing its target.');checkVer(g,version);
 const m=input(months,'Group target');
 for(let i=0;i<12;i++)await db.query('INSERT INTO plan_assignment(node_id,month,revenue) VALUES($1,$2,$3) ON CONFLICT(node_id,month) DO UPDATE SET revenue=excluded.revenue',[g.id,i+1,plain(m[i])]);
 await db.query('UPDATE plan_node SET row_version=row_version+1,updated_at=now() WHERE id=$1',[g.id]);
 await logActivity(db,actor,'plan_group_set',{plan:{id:st.plan.id,name:st.plan.name,year:PLAN_YEAR},value:plain(total(m)),comment:'Group target set'});
 return {ok:true};
});
// Save the split as a draft: amounts per child node, or per seat for a team.
export const saveSplit=(actor,id,{children,version})=>act(actor,id,async(db,st,n)=>{
 need(rights(actor,st,n).edit,n.status==='submitted'||n.status==='approved'?'This part is submitted or approved. Reopen it to change the numbers.':'Only the person splitting this node can change it.');checkVer(n,version);
 if(!Array.isArray(children))fail('Send the split per child.');
 if(n.level==='team'){
  const seats=st.seats.get(n.id)||new Map();
  for(const c of children){if(!seats.has(c.key))fail(`Seat ${c.key} is not in ${n.name}.`);const m=input(c.months,c.key);
   for(let i=0;i<12;i++)await db.query('UPDATE plan_seat_line SET revenue=$4 WHERE plan_id=$1 AND seat_key=$2 AND month=$3',[st.plan.id,c.key,i+1,plain(m[i])]);}
 }else{
  const kids=new Set(st.kids(n.id).map(c=>c.id)),draft={...n.draft};
  for(const c of children){if(!kids.has(c.key))fail('A child is not part of this node.');draft[c.key]=input(c.months,st.byId.get(c.key).name).map(plain);}
  await db.query('UPDATE plan_node SET draft=$2 WHERE id=$1',[n.id,JSON.stringify(draft)]);
 }
 await db.query('UPDATE plan_node SET row_version=row_version+1,updated_at=now() WHERE id=$1',[n.id]);
 return {ok:true,version:Number(n.row_version)+1};
});
// Release the split: the children's assignments become the drafted amounts.
export const release=(actor,id,{comment}={})=>act(actor,id,async(db,st,n)=>{
 need(rights(actor,st,n).release,'Only the person splitting this node can release it, while it is open.');
 if(!n.assigned)fail(n.level==='group'?'Enter the Group target first.':'This node has not received its target yet.');
 const g=gapOf(st,n),p=gapProblems(g,st.tol);
 if(p.length)fail(`The split does not match the target: ${p.map(x=>(x.month?'month '+x.month:'year')+' gap '+plain(x.gap)+' LYD').join(', ')}. The gap must be within ${plain(st.tol)} LYD every month and for the year.`,422,{problems:p.map(x=>({month:x.month,gap:plain(x.gap)}))});
 const changed=[];
 for(const c of split(st,n)){const child=st.byId.get(c.key);if(child.status==='sent'&&(!child.assigned||child.assigned.some((v,i)=>v!==c.months[i])))fail(`${child.name} has been sent to the CCO and is locked: its target cannot change. Keep its amount, or wait for the C-level decision.`,409);}
 for(const c of split(st,n)){
  const child=st.byId.get(c.key),before=child.assigned;
  for(let i=0;i<12;i++)await db.query('INSERT INTO plan_assignment(node_id,month,revenue) VALUES($1,$2,$3) ON CONFLICT(node_id,month) DO UPDATE SET revenue=excluded.revenue',[child.id,i+1,plain(c.months[i])]);
  const differs=!before||before.some((v,i)=>v!==c.months[i]);child.assigned=c.months;
  if(child.status==='not_started')await setStatus(db,child,'draft');
  else if(differs&&['submitted','approved','final'].includes(child.status))await setStatus(db,child,'draft');   // only this branch reopens
  if(differs)changed.push(child.name);
 }
 await db.query("UPDATE plan_node SET draft='{}'::jsonb,released_at=now(),row_version=row_version+1 WHERE id=$1",[n.id]);n.draft={};
 await decide(db,actor,st,n,'release',{comment:comment||`Targets handed down to ${st.kids(n.id).map(c=>c.name).join(', ')}.`,details:{changed}});
 return {ok:true,changed};
});
export const submit=(actor,id,{comment}={})=>act(actor,id,async(db,st,n)=>{
 need(rights(actor,st,n).submit,'Only the person splitting this node can submit it, while it is open.');
 if(!n.assigned)fail('This node has not received its target yet.');
 if(n.level!=='team'){
  if(Object.keys(n.draft).length)fail('Release your latest split before submitting.');
  const open=st.kids(n.id).filter(c=>c.status!=='approved');
  if(open.length)fail(`Approve every part below first. Still open: ${open.map(c=>`${c.name} (${c.status.replace('_',' ')})`).join(', ')}.`);
 }
 const g=gapOf(st,n),p=gapProblems(g,st.tol);
 if(p.length)fail(`The gap must be within ${plain(st.tol)} LYD every month and for the year: ${p.map(x=>(x.month?'month '+x.month:'year')+' '+plain(x.gap)).join(', ')} LYD.`,422,{problems:p.map(x=>({month:x.month,gap:plain(x.gap)}))});
 const rev=await snapshot(db,actor,st,n),ap=approver(st,n);
 await setStatus(db,n,'submitted');
 await decide(db,actor,st,n,'submit',{comment,recipient:userOf(st,ap),details:{revision:rev}});
 if(same(actor,ap)){   // a team without a Team Leader: the manager (or director) split it, so it is approved by the same person
  await setStatus(db,n,'approved');await decide(db,actor,st,n,'auto_approve',{comment:`${n.name} split by ${actor.display_name} as the next level up; approved with the submission.`});
 }
 return {ok:true,status:n.status,revision:rev};
});
export const approve=(actor,id,{comment}={})=>act(actor,id,async(db,st,n)=>{
 need(rights(actor,st,n).approve,'Only the next level up can approve this, once it is submitted.');
 await setStatus(db,n,'approved');await decide(db,actor,st,n,'approve',{comment,recipient:userOf(st,splitter(n))});
 return {ok:true};
});
// Back one level: the node returns to its splitter. Items (children or seats) name what to fix; child nodes named
// as items go back to their own splitters as well.
export const reject=(actor,id,{comment,items=[]}={})=>act(actor,id,async(db,st,n)=>{
 need(rights(actor,st,n).reject,'Only the next level up can reject this.');
 if(!String(comment||'').trim())fail('Give a reason for the rejection.');
 const clean=(Array.isArray(items)?items:[]).map(i=>({key:String(i.key),reason:String(i.reason||'').trim()}));
 const kids=new Map(st.kids(n.id).map(c=>[c.id,c])),seats=st.seats.get(n.id)||new Map();
 for(const i of clean)if(!kids.has(i.key)&&!seats.has(i.key))fail('A rejected item is not part of '+n.name+'.');
 await setStatus(db,n,'rejected');
 for(const i of clean){const c=kids.get(i.key);if(c&&['submitted','approved'].includes(c.status)){await setStatus(db,c,'rejected');await decide(db,actor,st,c,'reject',{comment:i.reason||comment,recipient:userOf(st,splitter(c)),details:{via:n.name}});}}
 const parent=st.byId.get(n.parent_id);if(parent&&['submitted','approved'].includes(parent.status))await setStatus(db,parent,'draft');
 if(parent?.level==='group')await syncStage(db,st);
 await decide(db,actor,st,n,'reject',{comment,items:clean.map(i=>({...i,name:kids.get(i.key)?.name||i.key})),recipient:userOf(st,splitter(n))});
 return {ok:true};
});
export const reopen=(actor,id,{comment}={})=>act(actor,id,async(db,st,n)=>{
 need(rights(actor,st,n).reopen,'Only the person splitting this node can reopen it.');
 await setStatus(db,n,'draft');await reopenUp(db,st,n);
 await decide(db,actor,st,n,'reopen',{comment:comment||`${n.name} reopened to change approved numbers. Only this branch needs approval again.`});
 return {ok:true};
});
export const addSeat=(actor,id)=>act(actor,id,async(db,st,n)=>{
 need(rights(actor,st,n).addSeat,'Only the person splitting this team can add a seat, while it is open.');
 const used=(await db.query("SELECT key FROM seat WHERE team_key=$1 AND key LIKE $2",[n.team_key,n.team_key+'-P%'])).rows.length;
 const key=`${n.team_key}-P${used+1}`;
 await db.query("INSERT INTO seat(key,team_key,origin,notes) VALUES($1,$2,'Plan',$3)",[key,n.team_key,`New vacant seat for ${PLAN_YEAR}`]);
 await db.query('INSERT INTO plan_seat_line(plan_id,node_id,seat_key,employee_key,month,revenue) SELECT $1,$2,$3,NULL,m,0 FROM generate_series(1,12) m',[st.plan.id,n.id,key]);
 await logActivity(db,actor,'plan_seat_added',{plan:{id:st.plan.id,name:st.plan.name,year:PLAN_YEAR},comment:`Vacant seat ${key} added to ${n.name}`});
 return {ok:true,seat:key};
});

// The plan's stage follows the segments: building while one is still open, the earliest stage of the open
// packages once every segment is sent, approved when the CEO has approved every segment.
async function syncStage(db,st){
 const segs=st.kids(st.root.id),open=openPackages(st);
 const stage=segs.length&&segs.every(x=>x.status==='final')?'approved':segs.every(x=>['sent','final'].includes(x.status))&&open.length?OPEN_STAGES.find(x=>open.some(p=>p.stage===x)):'building';
 if(stage!==st.plan.stage)await setStage(db,st,stage);
 const root=stage==='approved'?'approved':'draft';if(st.root.status!==root)await setStatus(db,st.root,root);
}
const STATUS_TEXT={not_started:'not started',draft:'open',submitted:'submitted, not approved yet',approved:'approved',rejected:'sent back',sent:'sent to the CCO',final:'approved by the CEO'};
const MONTH=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const whole=m=>{const n=BigInt(m),a=n<0n?-n:n;return (n<0n?'-':'')+((a+500n)/1000n).toLocaleString('en');};
const gapText=ps=>ps.slice(0,4).map(p=>`${p.month?MONTH[p.month-1]:'year'} ${whole(p.gap)} LYD`).join(', ')+(ps.length>4?` and ${ps.length-4} more`:'');
const subtree=(st,n)=>[n,...st.kids(n.id).flatMap(c=>subtree(st,c))];
const seatSum=(st,n)=>{const t=zeros();for(const x of subtree(st,n))if(x.level==='team')for(const seat of st.seats.get(x.id)?.values()||[])seat.months.forEach((v,i)=>t[i]+=v);return t;};
// A vacant seat's planned hire month and rank (for the Forecast and Prognosis), set by whoever splits the team.
export const setSeatPlan=(actor,id,{seat,hireMonth,rank}={})=>act(actor,id,async(db,st,n)=>{
 need(rights(actor,st,n).edit&&n.level==='team','Only the person splitting this team can plan its vacant seats, while it is open.');
 const s=st.seats.get(n.id)?.get(seat);if(!s)fail(`Seat ${seat} is not in ${n.name}.`);if(s.employee_key)fail('Only a vacant seat has a planned hire month and rank.');
 const m=hireMonth===null||hireMonth===''||hireMonth===undefined?null:Number(hireMonth);if(m!==null&&!(Number.isInteger(m)&&m>=1&&m<=12))fail('Choose a hire month from January to December.');
 if(rank&&!['Junior','Mid','Senior','Lead'].includes(rank))fail('Choose Junior, Executive Sales, Senior / Assistant or Lead.');
 await db.query('INSERT INTO plan_seat(plan_id,seat_key,hire_month,planned_rank) VALUES($1,$2,$3,$4) ON CONFLICT(plan_id,seat_key) DO UPDATE SET hire_month=excluded.hire_month,planned_rank=excluded.planned_rank,updated_at=now(),row_version=plan_seat.row_version+1',[st.plan.id,seat,m,rank||null]);
 await logActivity(db,actor,'plan_seat_planned',{plan:{id:st.plan.id,name:st.plan.name,year:PLAN_YEAR},comment:`${seat} in ${n.name}: hire ${m?MONTH[m-1]:'January (not set)'} ${PLAN_YEAR}, rank ${rank||'default'}`});
 return {ok:true};
});
// Admin consistency check for the selected segments (codes), on their subtrees only. Every check lists each
// failing part on its own (id, name, level, detail) so the screen can link to it.
export function consistency(st,codes){
 const checks=[],add=(label,ok,items=[],detail='')=>checks.push({label,ok,items,detail});
 const tag=(n,detail)=>({id:n.id,name:n.name,level:n.level,detail});
 const segs=st.kids(st.root.id).filter(x=>codes.includes(x.name)),which=segs.map(x=>x.name).join(' and ');
 const nodes=segs.flatMap(x=>subtree(st,x));
 const notApproved=nodes.filter(n=>n.status!=='approved');
 add(`Every Senior Manager, team and seat split in ${which} is approved`,!notApproved.length,notApproved.map(n=>tag(n,STATUS_TEXT[n.status])));
 const bad=nodes.filter(n=>!n.assigned||gapProblems(gapOf(st,n),st.tol).length);
 add(`Every split in ${which} is within ${whole(st.tol)} LYD of its target, every month and for the year`,!bad.length,bad.map(n=>tag(n,n.assigned?'gap '+gapText(gapProblems(gapOf(st,n),st.tol)):'has no target yet')));
 const drafts=[...nodes,st.root].filter(n=>Object.keys(n.draft).length);
 add(`No unreleased draft is waiting in ${which}${drafts.includes(st.root)?' or the Group split':''}`,!drafts.length,drafts.map(n=>tag(n,'draft not released')));
 for(const x of segs){const t=seatSum(st,x),p=gapProblems(gap(x.assigned||zeros(),[t]),st.tol);
  add(`${x.name}: its seat lines add up to its target`,!p.length,p.length?[tag(x,gapText(p))]:[],`seats ${whole(total(t))} LYD, target ${whole(total(x.assigned||zeros()))} LYD`);}
 // The Group split keeps a sent segment's number from changing later (a Planning rules setting).
 if(st.requireGroupSplit){const kids=st.kids(st.root.id),g=gap(st.root.assigned||zeros(),kids.map(c=>c.assigned||zeros())),p=gapProblems(g,st.tol);
  add(`The Group split (${kids.map(c=>c.name).join(' + ')} = Group target) is within ${whole(st.tol)} LYD`,!!st.root.assigned&&!p.length,p.length||!st.root.assigned?[tag(st.root,st.root.assigned?gapText(p):'no Group target')]:[],`Group ${whole(total(st.root.assigned||zeros()))} LYD`);}
 // Golden rule: only once the segments sent so far plus this batch cover every segment.
 const all=st.kids(st.root.id).map(x=>x.name),covered=new Set([...codes,...st.kids(st.root.id).filter(x=>['sent','final'].includes(x.status)).map(x=>x.name)]);
 const pending=all.filter(c=>!covered.has(c));
 if(!pending.length){const t=seatSum(st,st.root),p=gapProblems(gap(st.root.assigned||zeros(),[t]),st.tol);
  add(`The seat lines add up to the Group target (golden rule), within ${whole(st.tol)} LYD every month and for the year`,!p.length,p.length?[tag(st.root,gapText(p))]:[],`seats ${whole(total(t))} LYD, Group ${whole(total(st.root.assigned||zeros()))} LYD`);}
 else add('The golden rule (all seat lines = Group target) is checked once every segment has been sent',true,[],`${pending.join(', ')} not sent yet`);
 return checks;
}
const packageLabel=(st,p)=>{const segs=st.kids(st.root.id),pending=segs.map(x=>x.name).filter(c=>!p.segments.includes(c)&&segs.find(x=>x.name===c).status!=='final');return p.segments.join(' + ')+(pending.length?` only — ${pending.join(', ')} pending`:'');};
export const adminCheck=(actor,{segments,comment}={})=>act(actor,null,async(db,st)=>{
 requireAdmin(actor);
 const segs=st.kids(st.root.id),codes=Array.isArray(segments)&&segments.length?[...new Set(segments.map(String))]:segs.filter(x=>!['sent','final'].includes(x.status)).map(x=>x.name);
 if(!codes.length)fail('Choose at least one segment to send.');
 for(const c of codes){const x=segs.find(y=>y.name===c);if(!x)fail(`There is no segment ${c} in the plan.`);
  if(x.status==='sent')fail(`${c} has already been sent to the CCO.`,409);if(x.status==='final')fail(`${c} is already approved by the CEO. Reopen it to change it.`,409);}
 const checks=consistency(st,codes);
 if(checks.some(c=>!c.ok))fail(`The consistency check for ${codes.join(' and ')} did not pass. Nothing was sent to the CCO.`,422,{checks});
 const pkg=(await db.query('INSERT INTO plan_package(plan_id,segments,sent_segments,stage,sent_by,sent_by_name,checks) VALUES($1,$2,$2,$3,$4,$5,$6) RETURNING *',[st.plan.id,codes,'CCO',actor.id||null,actor.display_name||'Admin',JSON.stringify(checks)])).rows[0];
 st.packages.push(pkg);
 for(const c of codes)await setStatus(db,segs.find(y=>y.name===c),'sent');
 const label=packageLabel(st,pkg);
 await decide(db,actor,st,st.root,'admin_check',{comment:comment||`Consistency check passed. Sent to the CCO: ${label}.`,stage:'CCO',recipient:userOf(st,{role:'CCO'}),details:{checks,segments:codes,package:pkg.id,label},package:pkg.id});
 await syncStage(db,st);
 return {ok:true,checks,package:{id:pkg.id,segments:codes,label}};
});
// CCO → CFO → CEO, per package. The CCO may send back some or all of a package's segments: they unlock and go back
// to their Director ('rejected'), and can be sent again on their own. A CFO or CEO rejection goes back one stage.
export const stageDecision=(actor,decision,{comment,package:pid,segments}={})=>act(actor,null,async(db,st)=>{
 const waiting=openPackages(st).filter(p=>p.stage===actor.role);
 const pkg=pid?st.packages.find(p=>p.id===pid):waiting[0];
 if(!GROUP_ROLES.includes(actor.role)||!pkg||pkg.stage!==actor.role)fail(pkg&&pid?`This package is ${pkg.stage==='approved'?'approved':pkg.stage==='rejected'?'sent back':'with the '+pkg.stage}; it is not waiting for the ${actor.role}.`:`Nothing is waiting for the ${actor.role}.`,403);
 const label=packageLabel(st,pkg),segNode=c=>st.kids(st.root.id).find(x=>x.name===c);
 const move=async(stage,codes=pkg.segments)=>{await db.query("UPDATE plan_package SET stage=$2,segments=$3,closed_at=CASE WHEN $2 IN ('approved','rejected') THEN now() END,row_version=row_version+1 WHERE id=$1",[pkg.id,stage,codes]);pkg.stage=stage;pkg.segments=codes;};
 if(decision==='reject'){
  if(!String(comment||'').trim())fail('Give a reason for the rejection.');
  if(actor.role==='CCO'){
   const back=Array.isArray(segments)&&segments.length?segments.filter(c=>pkg.segments.includes(c)):[...pkg.segments];
   if(!back.length)fail('Choose the segments to send back.');
   for(const c of back){const x=segNode(c);await setStatus(db,x,'rejected');await decide(db,actor,st,x,'reject',{comment,stage:'admin',recipient:userOf(st,splitter(x)),details:{package:pkg.id},package:pkg.id});}
   const rest=pkg.segments.filter(c=>!back.includes(c));
   await move(rest.length?'CCO':'rejected',rest.length?rest:pkg.segments);
   await decide(db,actor,st,st.root,'reject',{comment,stage:rest.length?'CCO':'admin',recipient:userOf(st,{role:'Admin'}),details:{package:pkg.id,segments:back,label},package:pkg.id});
   await syncStage(db,st);
   return {ok:true,stage:pkg.stage,sentBack:back};
  }
  const back={CFO:'CCO',CEO:'CFO'}[actor.role];await move(back);
  await decide(db,actor,st,st.root,'reject',{comment,stage:back,recipient:userOf(st,{role:back}),details:{package:pkg.id,label},package:pkg.id});
  await syncStage(db,st);return {ok:true,stage:back};
 }
 const next=NEXT[actor.role];await move(next);
 await decide(db,actor,st,st.root,'approve',{comment,stage:next,recipient:next==='approved'?null:userOf(st,{role:next}),details:{package:pkg.id,label},package:pkg.id});
 if(next==='approved'){   // the approved seat lines of these segments become their 2027 targets
  const nodes=pkg.segments.map(segNode),teamNodes=nodes.flatMap(x=>subtree(st,x)).filter(x=>x.level==='team').map(x=>x.id);
  await db.query('DELETE FROM target_line WHERE year=$1 AND seat_key IN (SELECT seat_key FROM plan_seat_line WHERE plan_id=$2 AND node_id=ANY($3))',[PLAN_YEAR,st.plan.id,teamNodes]);
  const r=await db.query(`INSERT INTO target_line(year,month,seat_key,employee_key,assignment_type,revenue,source) SELECT $1,month,seat_key,employee_key,CASE WHEN employee_key IS NULL THEN 'Vacant' ELSE 'Planned' END,revenue,'plan' FROM plan_seat_line WHERE plan_id=$2 AND node_id=ANY($3)`,[PLAN_YEAR,st.plan.id,teamNodes]);
  for(const x of nodes)await setStatus(db,x,'final');
  await logActivity(db,actor,'plan_final_approved',{plan:{id:st.plan.id,name:st.plan.name,year:PLAN_YEAR},comment:`${pkg.segments.join(' + ')}: ${r.rowCount} seat-months written as the ${PLAN_YEAR} targets.`,details:{package:pkg.id,segments:pkg.segments}});
 }
 await syncStage(db,st);
 return {ok:true,stage:next};
});
// Everything waiting for the actor: approvals of submitted parts, open splits, and the stage for C-level.

export async function inbox(actor){
 const o=await planOverview(actor);if(!o.plan)return {plan:null,approve:[],todo:[],stage:null};
 return {plan:o.plan,approve:o.nodes.filter(n=>n.rights.approve),todo:o.nodes.filter(n=>n.rights.edit&&(n.assigned||n.level==='group')),
  rejected:o.nodes.filter(n=>n.status==='rejected'&&n.rights.edit),stage:o.stageActions.approve?actor.role:(o.stageActions.check?'admin':null),
  packages:o.packages.filter(p=>p.stage===actor.role)};
}
