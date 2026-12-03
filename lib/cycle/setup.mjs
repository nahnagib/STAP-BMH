// Phase 1 — Admin setup (§14): company-channel reference targets and ASPs, the reconciled matrix, launch readiness
// and launch. Values are recomputed on the server; client totals are ignored.
import {lydPlain} from '../format.mjs';
import {query,transaction,fail} from '../db.mjs';
import {requireAdmin} from '../policy.mjs';
import {D,fixed,sum,round} from '../engine/decimal.mjs';
import {resolveTriple,CalcError,suggestReference} from '../engine/calc.mjs';
import {suggestedConfig,compareToSuggested} from './config.mjs';
import {matrix} from '../engine/reconcile.mjs';
import {getCycle,loadCells,loadTree} from './store.mjs';
import {moveCycle,checkCycleVersion,effectiveCutoff} from './cycle.mjs';
import {cycleAudit} from './audit.mjs';
import {setScope,approvalAction} from './workflow.mjs';
import {buildProfiles,loadedMonths,closedByCell,historyLines,currentRun} from './forecasts.mjs';
import {validateTree} from '../engine/hierarchy.mjs';
import {toStrings} from '../engine/seasonality.mjs';
import {notifyPublished} from './home.mjs';

const s6=x=>fixed(x,6);
// D-119: the volume the Admin's Value ÷ ASP gives is the target that goes down, kept at the volume precision.
const refVolume=(c,q)=>q===null||q===undefined?null:round(q,c.config.volumeDecimals);
async function referenceRows(db,c){
 return (await db.query('SELECT r.*,r.value::text v,r.asp::text a,r.volume::text q FROM reference_target r WHERE r.cycle_id=$1 AND r.version=$2',[c.id,c.reference_version])).rows;
}
async function independentTotals(db,c){
 const out={COMPANY:{},CHANNEL:{}};
 for(const r of (await db.query('SELECT kind,scope_key,value::text v FROM reference_total WHERE cycle_id=$1 AND version=$2',[c.id,c.reference_version])).rows){if(r.kind==='GROUP')out.GROUP=r.v;else out[r.kind][r.scope_key]=r.v;}
 return out;
}
export async function matrixOf(db,c){
 const cells=(await loadCells(db)).filter(x=>x.active),refs=await referenceRows(db,c),independent=await independentTotals(db,c);
 const rows=cells.map(cell=>{const r=refs.find(x=>x.company_channel_id===cell.id);return {id:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,
  value:r?.v?D(r.v):null,asp:r?.a?D(r.a):null,volume:r?.q?D(r.q):null,frozen:!!r?.frozen,version:r?.row_version??null};});
 return matrixShape(c,rows,independent);
}
function matrixShape(c,rows,independent){
 const m=matrix(rows,{independent,tolerance:c.config.tolerance.value});
 const agg=a=>({value:s6(a.value),volume:s6(a.volume),asp:s6(a.asp),unit:a.unit,mixedUnits:a.mixedUnits,byUnit:a.byUnit.map(u=>({unit:u.unit,value:s6(u.value),volume:s6(u.volume),asp:s6(u.asp)}))});
 return {cells:rows.map(r=>({...r,value:s6(r.value),asp:s6(r.asp),volume:s6(r.volume)})),independent,
  byCompany:Object.fromEntries(Object.entries(m.byCompany).map(([k,v])=>[k,agg(v)])),byChannel:Object.fromEntries(Object.entries(m.byChannel).map(([k,v])=>[k,agg(v)])),group:agg(m.group),
  checks:m.checks.map(x=>({...x,diff:s6(x.diff??null),typed:s6(x.typed??null),computed:s6(x.computed??null)})),ok:m.ok};
}
// D-93: live totals for the setup wizard's matrix. The typed (unsaved) cells go through the same engine as a save
// (Volume = Value ÷ ASP, weighted totals, reconciliation); nothing is stored. A cell the engine rejects comes back
// with its error and counts as missing, so the screen never computes a total itself.
export async function previewReferences(actor,id,{cells=[],independent=null}={}){
 requireAdmin(actor);
 const db={query},c=await getCycle(db,id),all=(await loadCells(db)).filter(x=>x.active),typed=new Map(cells.map(x=>[x.cell,x]));
 const blank=v=>v===null||v===undefined||String(v).trim()==='';
 const rows=all.map(cell=>{const x=typed.get(cell.id),base={id:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,frozen:false,version:null};
  if(!x||blank(x.value))return {...base,value:null,asp:null,volume:null};
  try{const t=resolveTriple({value:String(x.value).trim(),asp:blank(x.asp)?null:String(x.asp).trim(),volume:null});return {...base,value:t.value,asp:t.asp,volume:refVolume(c,t.volume)};}
  catch(e){return {...base,value:null,asp:null,volume:null,error:e instanceof CalcError?e.message:`Not a number: ${x.value}`};}});
 const ind={COMPANY:{},CHANNEL:{}},num=v=>{if(blank(v))return null;try{return s6(resolveTriple({value:String(v).trim()}).value);}catch{return null;}};
 if(independent){for(const k of ['COMPANY','CHANNEL'])for(const [key,v] of Object.entries(independent[k]||{})){const n=num(v);if(n!==null)ind[k][key]=n;}const g=num(independent.GROUP);if(g!==null)ind.GROUP=g;}
 const out=matrixShape(c,rows,ind);
 out.cells=out.cells.map((x,i)=>rows[i].error?{...x,error:rows[i].error}:x);
 return {...out,preview:true};
}
export async function getMatrix(actor,id){
 if(!['Admin','CCO','CFO','CEO'].includes(actor.role))fail('The reference matrix is for the Admin and the executives.',403);
 const c=await getCycle({query},id);return matrixOf({query},c);
}
// Suggested defaults for Admin setup (task 3): the configuration suggestion with what matches, and per cell
// Value = Closed × (1 + growth %), ASP = Closed ASP, Volume = Value ÷ ASP, with the matrix those cells would give.
// Read-only: nothing is official until the Admin saves.
async function suggestionsOf(db,c,growthPct){
 const g=growthPct===undefined||growthPct===null||growthPct===''?c.config.referenceGrowthPct??'10':String(growthPct);
 try{D(g);}catch{fail('Suggested growth % must be a number.');}
 const suggested=suggestedConfig(c.planning_year,c.config),cfg=compareToSuggested(suggested,c.config,String(c.historical_cutoff_date));
 const seeded=(await db.query('SELECT 1 FROM workforce_member WHERE cycle_id=$1 LIMIT 1',[c.id])).rowCount>0;
 const closed=seeded?await closedByCell(db,c):{cells:new Map(),cutoff:null,provisional:true};
 const cells=(await loadCells(db)).filter(x=>x.active);
 const rows=cells.map(cell=>{const k=closed.cells.get(cell.id)||{};const sgt=suggestReference({value:k.value??null,volume:k.volume??null,aspValue:k.aspValue??null},g,{moneyDecimals:c.config.moneyDecimals});
  return {cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,members:k.members??0,closed:{value:s6(k.value??null),volume:s6(k.volume??null),asp:s6(k.asp??null)},
   value:s6(sgt.value),asp:s6(sgt.asp),volume:s6(sgt.volume),reason:sgt.reason};});
 const m=matrix(rows.map(r=>({id:r.cell,company:r.company,channel:r.channel,unit:r.unit,value:r.value===null?null:D(r.value),asp:r.asp===null?null:D(r.asp),volume:r.volume===null?null:D(r.volume)})),{independent:{COMPANY:{},CHANNEL:{}},tolerance:c.config.tolerance.value});
 return {growthPct:g,available:seeded,reason:seeded?null:'BEGIN_SETUP_FIRST',effectiveCutoff:closed.cutoff,provisional:closed.provisional,cells:rows,
  matrix:{ok:m.ok,group:s6(m.group.value),byCompany:Object.fromEntries(Object.entries(m.byCompany).map(([k,v])=>[k,s6(v.value)])),byChannel:Object.fromEntries(Object.entries(m.byChannel).map(([k,v])=>[k,s6(v.value)]))},
  config:{suggested,accepted:cfg.accepted,changed:cfg.changed}};
}
export async function getSuggestions(actor,id,{growth}={}){requireAdmin(actor);const c=await getCycle({query},id);return suggestionsOf({query},c,growth);}
// Save reference targets: [{cell, value, asp?, volume?, version?}] and optional independent totals.
// With `suggestion:{growthPct}` the audit also records, per cell, whether the saved values equal the suggestion
// (recomputed here; the client's numbers are not trusted).
export async function saveReferences(actor,id,{cells=[],independent=null,version,suggestion=null}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});checkCycleVersion(c,version);
  // D-83 (UX redesign rule 5): after launch a change creates a new, frozen reference version; the directors whose
  // target changed are sent back (below). Allowed until the plan goes to the executives (then: return it first).
  const launched=!['DRAFT','ADMIN_SETUP'].includes(c.status);
  if(launched&&!['WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW'].includes(c.status))fail('Reference targets cannot change while the plan is with the executives. Return it first.',409);
  const all=await loadCells(db),before=await matrixOf(db,c);
  const resolved=cells.map(x=>{
   const cell=all.find(k=>k.id===x.cell&&k.active);if(!cell)fail('Unknown company-channel cell.');
   try{const t=resolveTriple({value:x.value,asp:x.asp||null,volume:null});return {x,cell,t:{...t,volume:refVolume(c,t.volume)}};}catch(e){if(e instanceof CalcError)fail(`${cell.company_name} ${cell.segment_code}: ${e.message}`);throw e;}});
  const old=new Map(before.cells.map(k=>[k.id,k]));
  const changed=resolved.filter(({cell,t})=>{const o=old.get(cell.id);return !o||o.value!==s6(t.value)||o.asp!==s6(t.asp);});   // matrixOf gives fixed strings
  if(launched&&!changed.length&&!independent)return before;
  if(launched){
   const from=c.reference_version,to=from+1;
   await db.query('INSERT INTO reference_target(cycle_id,version,company_channel_id,value,asp,volume,frozen,updated_by) SELECT cycle_id,$3,company_channel_id,value,asp,volume,true,$4 FROM reference_target WHERE cycle_id=$1 AND version=$2',[c.id,from,to,actor.id]);
   await db.query('INSERT INTO reference_total(cycle_id,version,kind,scope_key,value,updated_by) SELECT cycle_id,$3,kind,scope_key,value,$4 FROM reference_total WHERE cycle_id=$1 AND version=$2',[c.id,from,to,actor.id]);
   await db.query('UPDATE planning_cycle SET reference_version=$2 WHERE id=$1',[c.id,to]);
   c.reference_version=to;
   await cycleAudit(db,actor,{action:'REFERENCE_VERSION_CREATED',entityType:'reference_target',entityId:c.id,cycleId:c.id,version:c.current_version,before:{referenceVersion:from},after:{referenceVersion:to,cells:changed.map(k=>k.cell.id)}});
  }
  for(const {cell,t} of resolved){
   await db.query(`INSERT INTO reference_target(cycle_id,version,company_channel_id,value,asp,volume,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(cycle_id,version,company_channel_id) DO UPDATE SET value=excluded.value,asp=excluded.asp,volume=excluded.volume,updated_by=excluded.updated_by,updated_at=now(),row_version=reference_target.row_version+1`,
    [c.id,c.reference_version,cell.id,s6(t.value),s6(t.asp),s6(t.volume),actor.id]);
  }
  if(independent){
   await db.query('DELETE FROM reference_total WHERE cycle_id=$1 AND version=$2',[c.id,c.reference_version]);
   const put=(kind,key,v)=>v===null||v===undefined||v===''?null:db.query('INSERT INTO reference_total(cycle_id,version,kind,scope_key,value,updated_by) VALUES($1,$2,$3,$4,$5,$6)',[c.id,c.reference_version,kind,key,s6(resolveTriple({value:v}).value),actor.id]);
   for(const [k,v] of Object.entries(independent.COMPANY||{}))await put('COMPANY',k,v);
   for(const [k,v] of Object.entries(independent.CHANNEL||{}))await put('CHANNEL',k,v);
   await put('GROUP','GROUP',independent.GROUP);
  }
  await db.query('UPDATE planning_cycle SET row_version=row_version+1 WHERE id=$1',[c.id]);
  const after=await matrixOf(db,c);
  let sug=null;
  if(suggestion){const s=await suggestionsOf(db,c,suggestion.growthPct);const same=(a,b)=>a!==null&&b!==null&&D(a)===D(b);
   sug={growthPct:s.growthPct,cells:after.cells.map(x=>{const y=s.cells.find(k=>k.cell===x.id);return {cell:x.id,company:x.company,channel:x.channel,accepted:!!y&&same(x.value,y.value)&&same(x.asp,y.asp),suggested:y&&{value:y.value,asp:y.asp}};})};}
  if(launched){
   // the directors' assigned targets (created at launch from the references) follow the new references (D-82)
   for(const r of await referenceRows(db,c))await db.query("UPDATE allocation SET value=$3,volume=$4,planned_asp=$5,input_mode=$6,updated_by=$7,updated_at=now(),row_version=row_version+1 WHERE cycle_id=$1 AND plan_version=$2 AND source='REFERENCE' AND company_channel_id=$8",
    [c.id,c.current_version,r.v,r.q,r.a,r.a?'VALUE_ASP':'VALUE',actor.id,r.company_channel_id]);
   await returnChangedDirectors(db,actor,c,changed.map(({cell,t})=>({cell,from:old.get(cell.id)?.value?D(old.get(cell.id).value):null,to:t.value})));
   const {runForecasts}=await import('./forecasts.mjs');await runForecasts(db,actor,c,{reason:'Reference targets changed',setOnVersion:true});
  }
  await cycleAudit(db,actor,{action:'REFERENCE_TARGETS_CHANGED',entityType:'reference_target',entityId:c.id,cycleId:c.id,version:c.current_version,before:{cells:before.cells,independent:before.independent},after:{cells:after.cells,independent:after.independent,...(sug?{suggestion:sug}:{})}});
  return after;
 });
}
// D-83 (rule 5, D-14): every director whose reference target changed gets an automatic system comment; a director
// plan already submitted or approved goes back (RETURNED_FOR_REVISION) and the approvals above it are invalidated.
async function returnChangedDirectors(db,actor,c,changes){
 if(!changes.length)return;
 const tree=await loadTree(db,c.id),money=v=>v===null?'—':lydPlain(fixed(v,6));
 for(const d of tree.nodes.filter(n=>n.node_type==='DIRECTOR')){
  const mine=changes.filter(x=>x.cell.segment_id===d.segment_id);if(!mine.length)continue;
  const comment=mine.map(x=>`Reference target for ${x.cell.company_code}-${x.cell.segment_code} changed from ${money(x.from)} to ${money(x.to)}.`).join(' ');
  const s=(await db.query('SELECT status FROM scope_state WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3',[c.id,c.current_version,d.id])).rows[0]?.status;
  if(['SUBMITTED','UNDER_REVIEW','APPROVED'].includes(s)){
   const live=(await db.query("SELECT * FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND status IN ('PENDING','APPROVED') AND (org_node_id=$3 OR org_node_id IS NULL) FOR UPDATE",[c.id,c.current_version,d.id])).rows;
   for(const a of live)await approvalAction(db,actor,a,'INVALIDATE','INVALIDATED',comment);
   await setScope(db,actor,c,d.id,'RETURNED_FOR_REVISION',{comment});
   await db.query("INSERT INTO revision_request(cycle_id,plan_version,org_node_id,segment_id,stage,comment,requested_by,requested_role) VALUES($1,$2,$3,$4,'REFERENCE',$5,$6,'System')",[c.id,c.current_version,d.id,d.segment_id,comment,actor.id]);
  }
  await cycleAudit(db,actor,{action:'REFERENCE_CHANGE_NOTICE',entityType:'org_node',entityId:d.id,cycleId:c.id,version:c.current_version,before:{status:s??null},after:{returned:['SUBMITTED','UNDER_REVIEW','APPROVED'].includes(s),referenceVersion:c.reference_version},comment});
 }
 if(c.status==='ADMIN_REVIEW')await moveCycle(db,actor,c,'ORGANIZATIONAL_REVIEW',{comment:'Reference targets changed'});
}
// D-09: the Admin explicitly accepts provisional data (history not yet loaded through the cutoff).
export async function acceptProvisional(actor,id,{version,comment}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});checkCycleVersion(c,version);
  const cut=await effectiveCutoff(db,c);
  if(!cut.provisional)fail('The history is complete through the cutoff; nothing to accept.',409);
  if(!String(comment||'').trim())fail('Say why provisional data is accepted.');
  await db.query('UPDATE planning_cycle SET provisional_accepted_at=now(),provisional_accepted_by=$2,effective_data_cutoff_date=$3,row_version=row_version+1 WHERE id=$1',[c.id,actor.id,cut.date]);
  await cycleAudit(db,actor,{action:'PROVISIONAL_ACCEPTED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,after:{effectiveCutoff:cut.date,historicalCutoff:String(c.historical_cutoff_date)},comment});
  return {ok:true,effectiveCutoff:cut.date};
 });
}
// Launch validation (§14): every check with its result; launch is blocked while any blocking check fails.
export async function readiness(db,c){
 const checks=[],add=(code,ok,detail,{blocking=true,data=null}={})=>checks.push({code,ok,detail,blocking,...(data?{data}:{})});
 const cut=await effectiveCutoff(db,c);
 add('HISTORICAL_DATA',!!cut.date&&(!cut.provisional||!!c.provisional_accepted_at),
  !cut.date?'No sales history is loaded.':cut.provisional?(c.provisional_accepted_at?`Provisional data through ${cut.date} accepted by the Admin.`:`History is loaded through ${cut.date}, before the cutoff ${String(c.historical_cutoff_date)}. Load the data or accept it as provisional.`):`History complete through ${cut.date}.`);
 add('CYCLE_CONFIGURATION',!!c.config&&c.status==='ADMIN_SETUP',c.status==='ADMIN_SETUP'?`Configuration version ${c.config_version}.`:'Begin setup first.');
 const m=await matrixOf(db,c);
 const noValue=m.cells.filter(x=>x.value===null),noAsp=m.cells.filter(x=>x.asp===null);
 add('REFERENCE_TARGETS',!noValue.length,noValue.length?`${noValue.length} cell(s) without a reference target.`:'Every company-channel has a reference target.',{data:{missing:noValue.length,cells:m.cells.length}});
 add('REFERENCE_ASPS',!noAsp.length,noAsp.length?`${noAsp.length} cell(s) without a reference ASP.`:'Every company-channel has a reference ASP.',{data:{missing:noAsp.length,cells:m.cells.length}});
 const failed=m.checks.filter(x=>!x.ok);
 add('MATRIX_RECONCILIATION',!failed.length,failed.length?failed.map(x=>x.code+(x.key?' '+x.key:'')+(x.diff?' diff '+x.diff:'')).join('; '):'Group = companies = channels.');
 const cells=(await loadCells(db)).filter(x=>x.active),profiles=cut.date?await buildProfiles(db,c,cells,await loadedMonths(db,cut.date)):new Map();
 const weak=[...profiles].filter(([,p])=>p.lowConfidence).map(([k,p])=>`${cells.find(x=>x.id===k).company_code}-${cells.find(x=>x.id===k).segment_code}: ${p.level}`);
 add('SEASONALITY_PROFILES',true,weak.length?`Low confidence (fallback level used): ${weak.join('; ')}.`:'Every cell has its own profile.',{blocking:false,
  data:{cells:cells.map(x=>{const p=profiles.get(x.id);return {cell:x.id,company:x.company_code,channel:x.segment_code,level:p?.level??null,lowConfidence:p?!!p.lowConfidence:null,indices:p?.indices?toStrings(p.indices,3):null};})}});
 const tree=await loadTree(db,c.id),directors=tree.nodes.filter(n=>n.node_type==='DIRECTOR');
 const logins=new Set((await db.query("SELECT employee_key FROM role_assignment r JOIN app_user u ON u.id=r.user_id AND u.active WHERE r.active AND r.role='Director'")).rows.map(r=>r.employee_key));
 const noDir=directors.filter(d=>!d.responsible_employee_key||!logins.has(d.responsible_employee_key));
 add('DIRECTOR_ASSIGNMENTS',directors.length>0&&!noDir.length,noDir.length?`No active Director login for: ${noDir.map(d=>d.name).join(', ')}.`:`${directors.length} channel director(s) assigned.`,{data:{withoutLogin:noDir.map(d=>d.name),directors:directors.length}});
 const execs=(await db.query("SELECT r.role,r.user_id FROM role_assignment r JOIN app_user u ON u.id=r.user_id AND u.active WHERE r.active AND r.role IN ('CCO','CFO','CEO')")).rows;
 const missing=['CCO','CFO','CEO'].filter(r=>!execs.some(x=>x.role===r));
 const dual=!c.config.allowDualExecutiveRoles&&new Set(execs.map(x=>x.user_id)).size<execs.length;
 add('EXECUTIVE_APPROVERS',!missing.length&&!dual,missing.length?`Missing: ${missing.join(', ')}.`:dual?'One person holds two executive roles; the configuration does not allow it (D-12).':'CCO, CFO and CEO assigned.',{data:{missing,dual}});
 const errs=validateTree(tree.nodes,{members:tree.members});
 add('ORGANISATION',!errs.length,errs.length?errs.slice(0,5).map(e=>e.message).join(' '):'The hierarchy is valid.',{data:{errors:errs.length}});
 return {checks,ok:checks.every(x=>x.ok||!x.blocking),effectiveCutoff:cut.date,provisional:cut.provisional};
}
export async function getReadiness(actor,id){requireAdmin(actor);const c=await getCycle({query},id);return readiness({query},c);}
// The Admin's setup checklist (Admin setup stage): each step with a status code (DONE, TODO, BLOCKED, OPTIONAL,
// NOT_NEEDED), the facts that explain it and the tab that does it. Built from the readiness checks, so the
// checklist and the launch gate never disagree. Texts are translated on the screen from the codes.
export async function guide(actor,id){
 requireAdmin(actor);
 const db={query},c=await getCycle(db,id);
 if(c.status!=='ADMIN_SETUP')return {status:c.status,steps:[]};
 const r=await readiness(db,c),chk=code=>r.checks.find(x=>x.code===code),Y=c.planning_year;
 const h=await historyLines(db,c),vals=[...h.lines.values()],total=f=>fixed(sum(vals.map(l=>l[f]===null?null:D(l[f])),{skipMissing:true}),2);
 const keys=(await db.query("SELECT employee_key FROM workforce_member WHERE cycle_id=$1 AND kind='EXISTING' AND status IN ('ACTIVE','FILLED')",[c.id])).rows.map(x=>x.employee_key);
 const span=(await db.query('SELECT min(make_date(year,month,1))::text f,count(DISTINCT employee_key)::int n FROM actual_salesperson_month WHERE employee_key=ANY($1)',[keys])).rows[0];
 const firstDay=(await db.query('SELECT min(sale_date)::text f FROM actual_salesperson_day WHERE employee_key=ANY($1)',[keys])).rows[0].f;
 const years={[Y-3]:total('actual_2024_value'),[Y-2]:total('actual_2025_value'),[Y-1]:total('ytd_value')};
 const grand=Object.values(years).some(v=>v!==null)?fixed(sum(Object.values(years).map(v=>v===null?null:D(v)),{skipMissing:true}),2):null;
 const steps=[],step=(code,status,info={},open=null)=>steps.push({code,status,open,...info});
 step('HISTORY',span.n?'DONE':'BLOCKED',{history:{from:firstDay||span.f,through:h.cutoff,people:span.n,members:keys.length,years,total:grand}});
 step('CONFIG',c.config_version>1?'DONE':'TODO',{cutoff:String(c.historical_cutoff_date),effectiveCutoff:r.effectiveCutoff,configVersion:c.config_version},'setup');
 const t=chk('REFERENCE_TARGETS'),a=chk('REFERENCE_ASPS'),mx=chk('MATRIX_RECONCILIATION');
 step('MATRIX',t.ok&&a.ok&&mx.ok?'DONE':'TODO',{missingTargets:t.data.missing,missingAsps:a.data.missing,cells:t.data.cells,reconciled:mx.ok},'matrix');
 const d=chk('DIRECTOR_ASSIGNMENTS'),e=chk('EXECUTIVE_APPROVERS'),o=chk('ORGANISATION');
 step('APPROVERS',d.ok&&e.ok&&o.ok?'DONE':'TODO',{missingExecutives:e.data.missing,dualExecutive:e.data.dual,directorsWithoutLogin:d.data.withoutLogin,organisationErrors:o.data.errors},o.ok?'accounts':'workforce');
 const run=await currentRun(db,c);
 step('FORECAST',run?'DONE':'OPTIONAL',{run:run?{createdAt:run.created_at,provisional:run.provisional}:null},'run-forecast');
 step('PROVISIONAL',!r.provisional?'NOT_NEEDED':c.provisional_accepted_at?'DONE':'TODO',{cutoff:String(c.historical_cutoff_date),effectiveCutoff:r.effectiveCutoff,acceptedAt:c.provisional_accepted_at},'setup');
 const blockers=steps.filter(s=>['TODO','BLOCKED'].includes(s.status)&&s.code!=='CONFIG').map(s=>s.code);
 step('LAUNCH',r.ok?'TODO':'BLOCKED',{blockers},'setup');
 // D-93: the wizard's seasonality step reads the readiness check's per-cell profile levels (not a launch blocker)
 return {status:c.status,steps,ready:r.ok,seasonality:chk('SEASONALITY_PROFILES').data};
}
// Launch (§14): freeze reference v1, create each director's workspace (their assigned targets per cell), open
// workforce planning, audit. One transaction.
export async function launch(actor,id,{version}={}){
 requireAdmin(actor);
 return transaction(async db=>{
  const c=await getCycle(db,id,{lock:true});checkCycleVersion(c,version);
  const r=await readiness(db,c);
  if(!r.ok)fail('Launch is blocked until every check passes.',422,{checks:r.checks});
  await db.query('UPDATE reference_target SET frozen=true WHERE cycle_id=$1 AND version=$2',[c.id,c.reference_version]);
  const tree=await loadTree(db,c.id),cells=(await loadCells(db)).filter(x=>x.active),refs=await referenceRows(db,c);
  for(const d of tree.nodes.filter(n=>n.node_type==='DIRECTOR')){
   for(const cell of cells.filter(x=>x.segment_id===d.segment_id)){
    const ref=refs.find(x=>x.company_channel_id===cell.id);
    await db.query(`INSERT INTO allocation(cycle_id,plan_version,org_node_id,company_channel_id,source,value,volume,planned_asp,unit_code,input_mode,updated_by) VALUES($1,$2,$3,$4,'REFERENCE',$5,$6,$7,$8,$9,$10)`,
     [c.id,c.current_version,d.id,cell.id,ref.v,ref.q,ref.a,cell.unit_code,ref.a?'VALUE_ASP':'VALUE',actor.id]);
   }
   await db.query("INSERT INTO scope_state(cycle_id,plan_version,org_node_id,status,owner_employee_key) VALUES($1,$2,$3,'NOT_STARTED',$4) ON CONFLICT DO NOTHING",[c.id,c.current_version,d.id,d.responsible_employee_key]);
  }
  await moveCycle(db,actor,c,'WORKFORCE_PLANNING',{comment:'Launched: reference targets v1 frozen, director workspaces created.',extra:{launched_at:new Date().toISOString()}});
  const ev=await cycleAudit(db,actor,{action:'CYCLE_LAUNCHED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,after:{referenceVersion:c.reference_version,checks:r.checks}});
  const notified=await notifyPublished(db,c,ev,tree);   // D-85: "you'll be notified when it is"
  return {ok:true,checks:r.checks,notified};
 });
}
