// Importer for sales_targets_V4.xlsx (2025–2026 history and the organisation). Preview → commit:
// parseV4 is pure (validation and the workbook's Checks in memory); previewV4 stores the batch;
// commitV4 writes it in one transaction and re-runs the Checks from the database views.
// Director rows in Targets and all of Manager_Targets are views: used to verify, never stored.
import crypto from 'node:crypto';
import {readWorkbook,sheetRows} from './xlsx-read.mjs';
import {toMilli,lydExact} from './format.mjs';
import {rollup,LEVELS,zeros} from './cascade.mjs';
import {TEAMS,EXCLUDED_TEAM_KEYS,MANAGER_RULES,DIRECTORS,LOGINS,HISTORY_START,ASSUMED_RANKS,managerFor,directorFor} from './org-2026.mjs';
import {EVENT_TYPES,RANKS} from './turnover.mjs';
import {query,transaction,fail} from './db.mjs';
import {requireAdmin} from './policy.mjs';
import {logActivity} from './activity.mjs';

const YEARS=[2025,2026];
const SHEETS=['Targets','Employees','Rank_History','Org_Hierarchy','Assignments','Turnover_Log','Manager_Targets','Checks'];
const ROLES={Salesperson:'Salesperson',SalesManager:'SalesManager',Teamleader:'Teamleader',Director:'Director'};
const STATUSES=['Active','Left','Inactive','Unknown'];
const TYPES=['Planned','Replacement','Transfer-In','NewSeat','Vacant'];
const pad=n=>String(n).padStart(2,'0');
const isoDate=v=>v instanceof Date?v.toISOString().slice(0,10):v?String(v).slice(0,10):null;
const ym=v=>v instanceof Date?`${v.getUTCFullYear()}-${pad(v.getUTCMonth()+1)}`:String(v??'').trim();
const int=v=>v===null||v===undefined||v===''?null:Number.isInteger(Number(v))?Number(v):NaN;
const ONE_LYD=1000n;
const absBig=n=>n<0n?-n:n;
// milli-LYD to a plain LYD decimal string for SQL numeric ("1234.500").
const plain=m=>{if(m===null||m===undefined)return null;const n=BigInt(m),a=n<0n?-n:n;return (n<0n?'-':'')+(a/1000n)+'.'+String(a%1000n).padStart(3,'0');};
// Workbook floats to exact milli-LYD (3 decimals, half up).
const money=v=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);if(!Number.isFinite(n))return undefined;return toMilli(n.toFixed(4));};
const units=v=>v===null||v===undefined||v===''?null:Number(Number(v).toFixed(6));

export async function parseV4(buffer){
 const issues=[],add=(severity,sheet,row,field,message)=>issues.push({severity,sheet,row,field,message});
 let wb;try{wb=await readWorkbook(buffer);}catch(e){add('error','Workbook',null,null,'The file could not be read as an Excel workbook: '+e.message);return {issues,payload:null,counts:{},checks:[]};}
 const sheets={};for(const s of SHEETS){sheets[s]=sheetRows(wb,s);if(!sheets[s])add('error',s,null,null,`Sheet ${s} is missing.`);}
 if(issues.length)return {issues,payload:null,counts:{},checks:[]};
 const teamByKey=new Map(TEAMS.map(t=>[t.key,t]));

 // ---- Employees (vacant-seat placeholders 9001+ are not people)
 const employees=new Map();
 for(const r of sheets.Employees){
  const key=int(r.SalespersonKey);
  if(!Number.isInteger(key)){add('error','Employees',r._row,'SalespersonKey','SalespersonKey must be a whole number.');continue;}
  if(key>=9000){if(r.PrimaryRole!=='Vacant seat')add('warning','Employees',r._row,'SalespersonKey',`Key ${key} is in the vacant-seat range but is not marked "Vacant seat".`);continue;}
  if(employees.has(key)){add('error','Employees',r._row,'SalespersonKey',`Key ${key} appears twice.`);continue;}
  const role=ROLES[r.PrimaryRole];if(!role)add('error','Employees',r._row,'PrimaryRole',`Unknown role "${r.PrimaryRole}".`);
  if(!STATUSES.includes(r.Status))add('error','Employees',r._row,'Status',`Unknown status "${r.Status}".`);
  if(!r.Name)add('error','Employees',r._row,'Name','Name is missing.');
  // VOLUME_PLAN Part 5 (D-125): optional City / Country columns (blank = not given; an older file without them keeps what is stored)
  const place=k=>r[k]===undefined?undefined:(String(r[k]??'').trim()||null);
  employees.set(key,{key,name:String(r.Name||'').trim(),primary_role:role||'Salesperson',status:r.Status,hire_date:isoDate(r.HireDate),leave_date:isoDate(r.LeaveDate),notes:r.Notes||null,city:place('City'),country:place('Country')});
 }

 // ---- Ranks (dated, no overlaps)
 const ranks=[];
 for(const r of sheets.Rank_History){
  const key=int(r.SalespersonKey);
  if(!employees.has(key)){add(key>=9000?'info':'error','Rank_History',r._row,'SalespersonKey',`Key ${r.SalespersonKey} is not in Employees.`);continue;}
  if(!RANKS.includes(r.EmployeeRank)){add('error','Rank_History',r._row,'EmployeeRank',`Rank "${r.EmployeeRank}" must be one of ${RANKS.join(', ')}.`);continue;}
  const from=isoDate(r.ValidFrom),to=isoDate(r.ValidTo)||'2099-12-31';
  if(!from||to<from){add('error','Rank_History',r._row,'ValidFrom','ValidFrom is missing or after ValidTo.');continue;}
  if(ranks.some(x=>x.employee_key===key&&x.valid_from<=to&&from<=x.valid_to))add('error','Rank_History',r._row,'ValidFrom',`Rank periods of ${key} overlap.`);
  ranks.push({employee_key:key,rank:r.EmployeeRank,valid_from:from,valid_to:to,notes:r.Notes||null});
 }

 // ---- Org_Hierarchy: team leaders; regions and managers are checked against the owner's decisions
 const leaders=[];
 for(const r of sheets.Org_Hierarchy){
  const t=teamByKey.get(r.SalesTeamKey);
  if(!t){add(EXCLUDED_TEAM_KEYS.includes(r.SalesTeamKey)?'info':'error','Org_Hierarchy',r._row,'SalesTeamKey',EXCLUDED_TEAM_KEYS.includes(r.SalesTeamKey)?`${r.SalesTeamKey} is a Backoffice / Inter Company team and is not part of STAP.`:`Team ${r.SalesTeamKey} is not in the 2026 team list.`);continue;}
  for(const [f,v] of [['Company',t.company],['SalesSegment',t.segment],['Region',t.region]])if(r[f]!==v)add('warning','Org_Hierarchy',r._row,f,`${t.key}: workbook says ${r[f]}, the 2026 team list says ${v}. The team list is used.`);
  if(String(r.SalesTeam||'').trim()!==t.name)add('info','Org_Hierarchy',r._row,'SalesTeam',`${t.key} is named "${t.name}" (workbook: "${String(r.SalesTeam||'').trim()}").`);
  const tl=int(r.TeamLeaderKey);
  if(tl!==null){if(!employees.has(tl))add('error','Org_Hierarchy',r._row,'TeamLeaderKey',`Manager ${tl} is not in Employees.`);else leaders.push({team_key:t.key,employee_key:tl,valid_from:isoDate(r.ValidFrom)||HISTORY_START,valid_to:isoDate(r.ValidTo)||'2099-12-31'});}
  const sm=int(r.SalesManagerKey),rule=managerFor(t);
  if(sm!==rule)add('info','Org_Hierarchy',r._row,'SalesManagerKey',`${t.key}: workbook manager ${sm??'none'}, STAP rule gives ${rule??'none (B2C has no Senior Managers)'}.`);
  const dk=int(r.DirectorKey);if(dk!==directorFor(t.segment))add('warning','Org_Hierarchy',r._row,'DirectorKey',`${t.key}: workbook director ${dk}, STAP gives ${directorFor(t.segment)}.`);
 }
 for(const t of TEAMS)if(t.isNew)add('info','Org_Hierarchy',null,'SalesTeamKey',`New key ${t.key} = ${t.name}${t.active?'':' (inactive)'}: not in Org_Hierarchy.`);

 // ---- Targets: salesperson rows are the money; Director rows are checked against them
 const lines=[],seats=new Map(),seen=new Set(),directorRows=[];let dropped=[],trimmed=0;
 const renamed=new Map();
 for(const r of sheets.Targets){
  const level=String(r.TargetLevel||'').trim(),year=int(r.Year),month=int(r.Month);
  if(!YEARS.includes(year)||!(month>=1&&month<=12)){add('error','Targets',r._row,'Year',`Year ${r.Year} month ${r.Month} is outside 2025–2026.`);continue;}
  if(level==='Director'){directorRows.push({year,month,segment:r.SalesSegment,revenue:money(r.Target_Revenue),row:r._row});continue;}
  if(level!=='Salesperson'){add('error','Targets',r._row,'TargetLevel',`Unknown TargetLevel "${level}".`);continue;}
  if(!r.SalesTeamKey){dropped.push(r);continue;}   // answer 2: 2025 rows with no team are deleted, not imported
  const t=teamByKey.get(r.SalesTeamKey);
  if(!t){add(EXCLUDED_TEAM_KEYS.includes(r.SalesTeamKey)?'info':'error','Targets',r._row,'SalesTeamKey',`Team ${r.SalesTeamKey} is not part of STAP.`);continue;}
  if(r.Company!==t.company||r.SalesSegment!==t.segment)add('error','Targets',r._row,'Company',`Row says ${r.Company} ${r.SalesSegment}, team ${t.key} is ${t.company} ${t.segment}.`);
  if(typeof r.City==='string'&&r.City!==r.City.trim())trimmed++;
  if(String(r.SalesTeam||'').trim()!==t.name)renamed.set(t.key,String(r.SalesTeam||'').trim());
  const seat=String(r.SeatKey||'').trim();if(!seat){add('error','Targets',r._row,'SeatKey','SeatKey is missing.');continue;}
  if(seats.has(seat)&&seats.get(seat)!==t.key)add('error','Targets',r._row,'SeatKey',`Seat ${seat} is in two teams.`);seats.set(seat,t.key);
  const id=`${seat}|${year}|${month}`;if(seen.has(id)){add('error','Targets',r._row,'SeatKey',`Seat ${seat} has two rows for ${year}-${pad(month)}.`);continue;}seen.add(id);
  const type=r.AssignmentType;if(!TYPES.includes(type)){add('error','Targets',r._row,'AssignmentType',`Unknown AssignmentType "${type}".`);continue;}
  const key=int(r.SalespersonKey);let employee=null;
  if(type==='Vacant'){if(!(key>=9000))add('warning','Targets',r._row,'SalespersonKey',`Vacant row names person ${key}; stored as vacant.`);}
  else if(!employees.has(key)){add('error','Targets',r._row,'SalespersonKey',`Person ${key} (${r.Salesperson}) is not in Employees.`);continue;}
  else employee=key;
  const revenue=money(r.Target_Revenue);if(revenue===null||revenue===undefined||revenue<0n){add('error','Targets',r._row,'Target_Revenue','Target_Revenue must be a number of 0 or more.');continue;}
  const volume=units(r.Target_Volume);if(volume!==null&&!(volume>=0)){add('error','Targets',r._row,'Target_Volume','Target_Volume must be 0 or more.');continue;}
  lines.push({year,month,seat_key:seat,team_key:t.key,employee_key:employee,assignment_type:type,revenue:revenue.toString(),volume,asp_ly:units(r.ASP_LY),channel:r.DistributionChannel||null,row:r._row});
 }
 if(dropped.length){
  const total=dropped.reduce((a,r)=>a+money(r.Target_Revenue),0n),names=[...new Set(dropped.map(r=>`${r.Salesperson} (${r.SalespersonKey})`))];
  add(dropped.every(r=>int(r.Year)===2025)?'info':'warning','Targets',null,'SalesTeamKey',`${dropped.length} rows with no team are not imported (answer 2): ${names.join(', ')}; ${lydExact(total)}.`);
 }
 if(trimmed)add('info','Targets',null,'City',`${trimmed} rows had trailing spaces in City; team cities are stored trimmed.`);
 for(const [k,old] of renamed)add('info','Targets',null,'SalesTeam',`${k} rows say "${old}"; the team is stored as "${teamByKey.get(k).name}".`);
 for(const [key,e] of employees){
  const has=lines.some(l=>l.employee_key===key);
  const assumed=ASSUMED_RANKS.find(a=>a.employee===key);
  if(has&&!ranks.some(r=>r.employee_key===key)){
   if(assumed){
    // Whole time in seat: from the first target month to the leave date (or the last target month).
    const own=lines.filter(l=>l.employee_key===key).map(l=>`${l.year}-${pad(l.month)}`).sort();
    const last=own.at(-1),end=e.leave_date||new Date(Date.UTC(Number(last.slice(0,4)),Number(last.slice(5)),0)).toISOString().slice(0,10);
    ranks.push({employee_key:key,rank:assumed.rank,valid_from:own[0]+'-01',valid_to:end,notes:'Assumed by the owner (22 Nov 2026); not recorded in Rank_History',assumed:true});
    add('info','Rank_History',null,'EmployeeRank',`${e.name} (${key}) has no recorded rank: ${assumed.rank} assumed from ${own[0]} to ${end}.`);
   }else add('warning','Rank_History',null,'EmployeeRank',`${e.name} (${key}) has target lines but no rank.`);
  }
  if(!has&&e.primary_role==='Salesperson')add('info','Employees',null,'SalespersonKey',`${e.name} (${key}) has no target lines in STAP.`);
 }
 const seatRows=[...seats].map(([key,team_key])=>({key,team_key,origin:/-J\d+$/.test(key)?'Handover':/-N\d+$/.test(key)?'NewSeat':'Planned'}));

 // ---- Turnover_Log: imported as history, never re-applied (handovers are already in the Targets rows)
 const events=[];
 for(const r of sheets.Turnover_Log){
  if(!EVENT_TYPES.includes(r.EventType)){add('error','Turnover_Log',r._row,'EventType',`Unknown event type "${r.EventType}".`);continue;}
  if(String(r.Applied||'').trim()!=='Yes'){add('error','Turnover_Log',r._row,'Applied','This event is not applied in the workbook. Apply it there first, or enter it in STAP after the import.');continue;}
  const keys=String(r.SalespersonKey??'').split(/[;,]/).map(s=>s.trim()).filter(Boolean).map(Number);
  if(keys.some(k=>!Number.isInteger(k)))add('error','Turnover_Log',r._row,'SalespersonKey','SalespersonKey must be whole numbers separated by ";".');
  const month=ym(r.EffectiveMonth);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))add('error','Turnover_Log',r._row,'EffectiveMonth','EffectiveMonth must be YYYY-MM.');
  if(r.NewSalesTeamKey&&!teamByKey.has(r.NewSalesTeamKey))add('error','Turnover_Log',r._row,'NewSalesTeamKey',`Team ${r.NewSalesTeamKey} is not part of STAP.`);
  const m=v=>{const x=money(v);return x===null||x===undefined?null:x.toString();};
  events.push({source_event_id:int(r.EventID),event_type:r.EventType,effective_month:month,salesperson_keys:keys,person_name:r.PersonName||null,replaces_key:int(r.ReplacesKey),
   seat_keys:String(r.SeatKey??'').split(';').map(s=>s.trim()).filter(Boolean),new_team_key:r.NewSalesTeamKey||null,new_rank:r.NewRank||null,
   annual_target:m(r.AnnualTarget_Revenue),leaver_achieved:m(r.LeaverAchieved_Revenue),seat_annual:m(r.SeatAnnual_Revenue),notes:r.Notes||null,applied_at:r.AppliedOn instanceof Date?r.AppliedOn.toISOString():null});
 }

 // ---- Logins
 for(const l of LOGINS){const e=employees.get(l.employee);if(!e)add('error','Employees',null,'SalespersonKey',`${l.role} ${l.employee} is not in Employees; the login cannot be created.`);}

 // ---- Verification: Assignments, Manager_Targets and Checks against the lines (never stored)
 const view=lines.map(l=>{const t=teamByKey.get(l.team_key);return {...l,revenue:plain(l.revenue),company_name:t.company,segment_code:t.segment,sales_manager_key:managerFor(t),director_key:directorFor(t.segment)};});
 const bySeat=rollup(view.map(l=>({...l,month:1})),l=>l.seat_key);
 for(const a of sheets.Assignments){
  if(!a.SalesTeamKey)continue;
  const got=bySeat.get(a.SeatKey)?.[0]??0n,want=sheets.Assignments.filter(x=>x.SeatKey===a.SeatKey).reduce((s,x)=>s+money(x.Target_Revenue),0n);
  if(absBig(got-want)>=ONE_LYD)add('warning','Assignments',a._row,'Target_Revenue',`Seat ${a.SeatKey}: Assignments total ${lydExact(want)}, target lines ${lydExact(got)}.`);
 }
 const checks=[];
 const yms=[...new Set(view.map(l=>`${l.year}-${pad(l.month)}`))].sort();
 const wbChecks=new Map(sheets.Checks.filter(r=>/^\d{4}-\d{2}$/.test(String(r.YearMonth||''))).map(r=>[r.YearMonth,r]));
 const mt=sheets.Manager_Targets;let unverified=0;
 for(const k of yms){
  const [y,m]=k.split('-').map(Number),month=view.filter(l=>l.year===y&&l.month===m).map(l=>({...l,month:1}));
  const level=name=>[...rollup(month,LEVELS[name]).values()].reduce((a,v)=>a+v[0],0n);
  const sp=level('group'),row={year:y,month:m,ym:k,salesperson:sp,team:level('team'),manager:level('manager'),director:level('director'),segment:level('segment'),company:level('company')};
  const w=wbChecks.get(k);row.workbook=w?{withTeam:money(w['Salesperson rows with a team']),teamleader:money(w['Sum Teamleader']),salesManager:money(w['Sum SalesManager']),director:money(w['Sum Director (Manager_Targets)']),directorRows:money(w['Director rows in Targets']),status:w.Status}:null;
  // Per scope: every Teamleader row equals its team, every Director row equals its segment.
  const teams=rollup(month,LEVELS.team),segs=rollup(month,LEVELS.segment),mism=[];
  for(const x of mt.filter(x=>x.YearMonth===k)){
   const v=money(x.Target_Revenue);if(v===null||v===undefined){unverified++;continue;}
   if(x.TargetLevel==='Teamleader'&&teamByKey.has(x.ScopeKey)&&absBig((teams.get(x.ScopeKey)?.[0]??0n)-v)>=ONE_LYD)mism.push(`Teamleader ${x.ScopeKey}`);
   if(x.TargetLevel==='Director'&&absBig((segs.get(x.ScopeKey)?.[0]??0n)-v)>=ONE_LYD)mism.push(`Director ${x.ScopeKey}`);
  }
  for(const d of directorRows.filter(d=>d.year===y&&d.month===m))if(absBig((segs.get(d.segment)?.[0]??0n)-d.revenue)>=ONE_LYD)mism.push(`Targets Director row ${d.segment}`);
  row.mismatches=mism;
  const levelsOk=[row.team,row.manager,row.director,row.segment,row.company].every(v=>v===sp);
  const wbOk=!w||(absBig(row.workbook.withTeam-sp)<ONE_LYD&&w.Status==='OK');
  row.status=levelsOk&&wbOk&&!mism.length?'OK':'CHECK';
  checks.push(row);
 }
 if(unverified)add('warning','Manager_Targets',null,'Target_Revenue',`${unverified} rows have no saved value (formulas not calculated); open and save the workbook in Excel to verify them.`);
 for(const c of checks)if(c.status!=='OK')add('error','Checks',null,c.ym,`${c.ym}: levels do not all equal the salesperson total (${[c.mismatches.join(', ')].filter(Boolean).join('')||'see the Checks table'}).`);

 const counts={teams:TEAMS.length,newTeams:TEAMS.filter(t=>t.isNew).length,inactiveTeams:TEAMS.filter(t=>!t.active).length,employees:employees.size,ranks:ranks.length,
  seats:seatRows.length,lines2025:lines.filter(l=>l.year===2025).length,lines2026:lines.filter(l=>l.year===2026).length,vacantLines:lines.filter(l=>!l.employee_key).length,
  teamLeaders:leaders.length,managerRules:MANAGER_RULES.length,directorScopes:DIRECTORS.length,turnoverEvents:events.length,logins:LOGINS.length,droppedRows:dropped.length,
  revenue2025:lines.filter(l=>l.year===2025).reduce((a,l)=>a+BigInt(l.revenue),0n).toString(),revenue2026:lines.filter(l=>l.year===2026).reduce((a,l)=>a+BigInt(l.revenue),0n).toString()};
 const payload={teams:TEAMS,employees:[...employees.values()],ranks,leaders,seats:seatRows,lines:lines.map(({row,...l})=>l),events};
 const json=checks.map(c=>({...c,salesperson:String(c.salesperson),team:String(c.team),manager:String(c.manager),director:String(c.director),segment:String(c.segment),company:String(c.company),
  workbook:c.workbook&&Object.fromEntries(Object.entries(c.workbook).map(([k,v])=>[k,typeof v==='bigint'?String(v):v]))}));
 return {issues,payload,counts,checks:json};
}

export async function previewV4(actor,buffer,fileName='sales_targets_V4.xlsx'){
 requireAdmin(actor);
 const parsed=await parseV4(buffer),sha=crypto.createHash('sha256').update(buffer).digest('hex');
 const canCommit=!!parsed.payload&&!parsed.issues.some(i=>i.severity==='error');
 const batch=await transaction(async db=>{
  const b=(await db.query(`INSERT INTO import_batch(kind,file_name,file_sha256,summary,created_by) VALUES('targets_v4',$1,$2,$3,$4) RETURNING id`,
   [fileName,sha,JSON.stringify({counts:parsed.counts,checks:parsed.checks,canCommit,payload:canCommit?parsed.payload:null}),actor.id])).rows[0];
  if(parsed.issues.length)await db.query(`INSERT INTO import_row_issue(batch_id,sheet,row_number,field,severity,message) SELECT $1,sheet,row_number,field,severity,message FROM jsonb_to_recordset($2) AS x(sheet text,row_number integer,field text,severity text,message text)`,
   [b.id,JSON.stringify(parsed.issues.map(i=>({...i,row_number:i.row})))]);
  return b;
 });
 return {id:batch.id,counts:parsed.counts,checks:parsed.checks,issues:parsed.issues,canCommit};
}

export async function commitV4(actor,batchId){
 requireAdmin(actor);
 return transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261122)');
  const b=(await db.query('SELECT * FROM import_batch WHERE id=$1 FOR UPDATE',[batchId])).rows[0];
  if(!b||b.kind!=='targets_v4')fail('Import batch not found.',404);
  if(b.state!=='preview')fail('This batch was already '+b.state+'. Preview the workbook again.',409);
  if(!b.summary.canCommit)fail('This batch has errors. Fix the workbook and preview it again.');
  if((await db.query('SELECT 1 FROM plan_assignment a JOIN plan_node n ON n.id=a.node_id JOIN plan p ON p.id=n.plan_id WHERE p.year=2027 LIMIT 1')).rowCount)
   fail('2027 planning has started. Re-importing the 2026 workbook would change the seats it is built on.',409);
  const p=b.summary.payload,j=x=>JSON.stringify(x);
  await db.query("SET LOCAL stap.history_write='on'");
  // Replace everything the workbook owns. Accounts, logs and actuals are not touched.
  await db.query(`DELETE FROM target_line WHERE year=ANY($1)`,[YEARS]);
  await db.query(`DELETE FROM turnover_event WHERE source='import'`);
  await db.query(`DELETE FROM seat s WHERE NOT EXISTS(SELECT 1 FROM target_line l WHERE l.seat_key=s.key) AND NOT EXISTS(SELECT 1 FROM plan_seat_line x WHERE x.seat_key=s.key)`);
  await db.query('DELETE FROM team_leader');await db.query('DELETE FROM manager_scope_rule');await db.query('DELETE FROM director_scope');await db.query('DELETE FROM employee_rank');
  await db.query(`INSERT INTO company(code,name,source_key) VALUES('MAJAAL','Majaal',1),('TIKA','Tika',3) ON CONFLICT(code) DO UPDATE SET source_key=excluded.source_key`);
  await db.query(`INSERT INTO segment(code,name) VALUES('B2B','B2B'),('B2C','B2C') ON CONFLICT(code) DO NOTHING`);
  await db.query(`INSERT INTO sales_team(key,name,display_name,company_id,segment_id,region,city,active,notes)
   SELECT x.key,x.name,x.name,c.id,s.id,x.region,nullif(btrim(x.city),''),x.active,x.notes FROM jsonb_to_recordset($1) AS x(key text,name text,company text,segment text,region text,city text,active boolean,notes text)
   JOIN company c ON c.name=x.company JOIN segment s ON s.code=x.segment
   ON CONFLICT(key) DO UPDATE SET name=excluded.name,display_name=excluded.display_name,company_id=excluded.company_id,segment_id=excluded.segment_id,region=excluded.region,city=excluded.city,active=excluded.active,notes=excluded.notes,row_version=sales_team.row_version+1`,[j(p.teams)]);
  if((await db.query('SELECT count(*)::int n FROM sales_team WHERE key=ANY($1)',[p.teams.map(t=>t.key)])).rows[0].n!==p.teams.length)fail('Not every team could be stored (company or segment missing).');
  await db.query(`INSERT INTO employee(key,name,primary_role,status,hire_date,leave_date,notes,city,country)
   SELECT key,name,primary_role,status,hire_date,leave_date,notes,city,country FROM jsonb_to_recordset($1) AS x(key integer,name text,primary_role text,status text,hire_date date,leave_date date,notes text,city text,country text,has_place boolean)
   ON CONFLICT(key) DO UPDATE SET name=excluded.name,primary_role=excluded.primary_role,status=excluded.status,hire_date=excluded.hire_date,leave_date=excluded.leave_date,notes=excluded.notes,
    city=CASE WHEN (SELECT bool_or(x2.has_place) FROM jsonb_to_recordset($1) AS x2(has_place boolean)) THEN excluded.city ELSE employee.city END,
    country=CASE WHEN (SELECT bool_or(x2.has_place) FROM jsonb_to_recordset($1) AS x2(has_place boolean)) THEN excluded.country ELSE employee.country END,row_version=employee.row_version+1`,[j(p.employees.map(e=>({...e,has_place:e.city!==undefined||e.country!==undefined})))]);
  await db.query(`DELETE FROM employee e WHERE NOT (key=ANY($1)) AND NOT EXISTS(SELECT 1 FROM role_assignment r WHERE r.employee_key=e.key) AND NOT EXISTS(SELECT 1 FROM target_line l WHERE l.employee_key=e.key) AND NOT EXISTS(SELECT 1 FROM actual_salesperson_month a WHERE a.employee_key=e.key)`,[p.employees.map(e=>e.key)]);
  await db.query(`INSERT INTO employee_rank(employee_key,rank,valid_from,valid_to,notes,assumed) SELECT employee_key,rank,valid_from,valid_to,notes,coalesce(assumed,false) FROM jsonb_to_recordset($1) AS x(employee_key integer,rank text,valid_from date,valid_to date,notes text,assumed boolean)`,[j(p.ranks)]);
  await db.query(`INSERT INTO seat(key,team_key,origin) SELECT * FROM jsonb_to_recordset($1) AS x(key text,team_key text,origin text) ON CONFLICT(key) DO UPDATE SET team_key=excluded.team_key,origin=excluded.origin`,[j(p.seats)]);
  await db.query(`INSERT INTO target_line(year,month,seat_key,employee_key,assignment_type,revenue,volume,asp_ly,channel,source,import_batch_id)
   SELECT year,month,seat_key,employee_key,assignment_type,revenue/1000.0,volume,asp_ly,channel,'import',$2 FROM jsonb_to_recordset($1) AS x(year integer,month integer,seat_key text,employee_key integer,assignment_type text,revenue numeric,volume numeric,asp_ly numeric,channel text)`,[j(p.lines),b.id]);
  await db.query(`INSERT INTO team_leader(team_key,employee_key,valid_from,valid_to) SELECT * FROM jsonb_to_recordset($1) AS x(team_key text,employee_key integer,valid_from date,valid_to date)`,[j(p.leaders)]);
  await db.query(`INSERT INTO manager_scope_rule(employee_key,company_id,segment_id,region,valid_from) SELECT x.employee,c.id,s.id,x.region,$2 FROM jsonb_to_recordset($1) AS x(employee integer,company text,segment text,region text) JOIN company c ON c.name=x.company JOIN segment s ON s.code=x.segment`,[j(MANAGER_RULES),HISTORY_START]);
  await db.query(`INSERT INTO director_scope(employee_key,segment_id,valid_from) SELECT x.employee,s.id,$2 FROM jsonb_to_recordset($1) AS x(employee integer,segment text) JOIN segment s ON s.code=x.segment`,[j(DIRECTORS),HISTORY_START]);
  await db.query(`INSERT INTO turnover_event(source_event_id,event_type,effective_month,salesperson_keys,person_name,replaces_key,seat_keys,new_team_key,new_rank,annual_target,leaver_achieved,seat_annual,notes,applied_at,source,result)
   SELECT source_event_id,event_type,effective_month,salesperson_keys,person_name,replaces_key,seat_keys,new_team_key,new_rank,annual_target/1000.0,leaver_achieved/1000.0,seat_annual/1000.0,notes,applied_at,'import','{"appliedIn":"workbook"}'
   FROM jsonb_to_recordset($1) AS x(source_event_id integer,event_type text,effective_month text,salesperson_keys integer[],person_name text,replaces_key integer,seat_keys text[],new_team_key text,new_rank text,annual_target numeric,leaver_achieved numeric,seat_annual numeric,notes text,applied_at timestamptz)`,[j(p.events)]);
  // Logins without email or password; the Admin issues them.
  const created=[];
  for(const l of LOGINS){
   if((await db.query('SELECT 1 FROM role_assignment WHERE employee_key=$1 AND role=$2 AND active',[l.employee,l.role])).rowCount)continue;
   const name=p.employees.find(e=>e.key===l.employee).name;
   let user=(await db.query('SELECT user_id id FROM role_assignment WHERE employee_key=$1 AND active LIMIT 1',[l.employee])).rows[0];
   if(!user)user=(await db.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,NULL) RETURNING id',['EMP-'+l.employee,name])).rows[0];
   await db.query('INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,$2,$3)',[user.id,l.role,l.employee]);
   created.push({name,role:l.role});
  }
  // The workbook's Checks again, now from the database views.
  const db_checks=(await db.query(`SELECT l.year,l.month,l.sp,
    (SELECT sum(revenue) FROM team_month_total t WHERE t.year=l.year AND t.month=l.month) team,
    (SELECT sum(revenue) FROM manager_month_total t WHERE t.year=l.year AND t.month=l.month) manager,
    (SELECT sum(revenue) FROM director_month_total t WHERE t.year=l.year AND t.month=l.month) director
   FROM (SELECT year,month,sum(revenue) sp FROM target_line WHERE year=ANY($1) GROUP BY year,month) l ORDER BY 1,2`,[YEARS])).rows;
  const results=db_checks.map(r=>{
   const w=b.summary.checks.find(c=>c.year===r.year&&c.month===r.month);
   const sp=toMilli(r.sp),ok=[r.team,r.manager,r.director].every(v=>toMilli(v)===sp)&&w?.status==='OK'&&String(sp)===w.salesperson;
   return {year:r.year,month:r.month,salesperson:r.sp,team:r.team,manager:r.manager,director:r.director,workbook_director:plain(w?.workbook?.director),workbook_checks:plain(w?.workbook?.withTeam),status:ok?'OK':'CHECK',details:{inPreview:w?.status,mismatches:w?.mismatches||[]}};
  });
  await db.query(`INSERT INTO import_check_result(batch_id,year,month,salesperson_total,team_total,manager_total,director_total,workbook_director,workbook_checks,status,details)
   SELECT $1,year,month,salesperson,team,manager,director,workbook_director,workbook_checks,status,details FROM jsonb_to_recordset($2) AS x(year integer,month integer,salesperson numeric,team numeric,manager numeric,director numeric,workbook_director numeric,workbook_checks numeric,status text,details jsonb)`,
   [b.id,j(results)]);
  if(results.some(r=>r.status!=='OK'))fail('The Checks failed after import; nothing was committed.',422,{checks:results});
  const counts={...b.summary.counts,loginsCreated:created.length};
  await db.query(`UPDATE import_batch SET state='committed',committed_at=now(),summary=summary-'payload'||jsonb_build_object('counts',$2::jsonb,'logins',$3::jsonb) WHERE id=$1`,[b.id,j(counts),j(created)]);
  await logActivity(db,actor,'import_committed',{comment:`sales_targets_V4.xlsx imported: ${counts.teams} teams, ${counts.employees} people, ${counts.lines2025+counts.lines2026} target lines (2025–2026), ${counts.turnoverEvents} turnover events.`,details:{batchId:b.id,counts,logins:created}});
  return {id:b.id,counts,logins:created,checks:results};
 });
}
export async function importBatch(actor,id){
 requireAdmin(actor);
 const b=(await query('SELECT id,kind,file_name,state,summary-\'payload\' summary,created_at,committed_at FROM import_batch WHERE id=$1',[id])).rows[0];if(!b)fail('Import batch not found.',404);
 return {...b,issues:(await query('SELECT sheet,row_number "row",field,severity,message FROM import_row_issue WHERE batch_id=$1 ORDER BY id',[id])).rows,
  checks:(await query('SELECT * FROM import_check_result WHERE batch_id=$1 ORDER BY year,month',[id])).rows};
}
