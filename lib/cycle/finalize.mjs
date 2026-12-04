// Finalization on CEO approval (§18, §21), per segment since D-112/D-116: validate the segment's prior approvals →
// generate the monthly targets of its employees and planned hires from the APPROVED annual target → verify that
// months add up to the annual → lock; when every segment is finalised, snapshot the approved plan and mark the cycle
// FINALIZED → audit. It runs inside the CEO's approval transaction: any failure rolls everything back. The
// monthly_target primary key and the FINALIZED status make a repeated request create nothing twice.
import crypto from 'node:crypto';
import {fail} from '../errors.mjs';
import {D,fixed,sum,ONE,mul,div} from '../engine/decimal.mjs';
import {daysInMonth} from '../engine/dates.mjs';
import {effectiveMonths,periodOf} from '../engine/forecast.mjs';
import {eligibleDays,weightsFor,distribute,valuesFromVolumes} from '../engine/monthly-distribution.mjs';
import {leavesUnder,cellsOf,isScope} from '../engine/hierarchy.mjs';
import {cycleAudit} from './audit.mjs';
import {hireMonths} from './hire.mjs';
import {moveCycle} from './cycle.mjs';
import {loadState} from './allocation.mjs';

const s6=x=>fixed(x,6);
export function planSnapshot(st){
 const rows=[...st.alloc.values()].map(a=>({node:a.org_node_id,cell:a.company_channel_id,source:a.source,value:s6(a.value),volume:s6(a.volume),asp:s6(a.asp)}))
  .sort((a,b)=>(a.node+a.cell).localeCompare(b.node+b.cell));
 // D-101: a row's own seasonality changes its monthly targets, so it is part of the approved data — only when one
 // exists (plans without any keep exactly the hash they had)
 const season=seasonRows(st,()=>true);
 return {rows,hash:crypto.createHash('sha256').update(JSON.stringify(season.length?{rows,season}:rows)).digest('hex')};
}
export const seasonRows=(st,keep)=>[...(st.season||new Map())].filter(([k])=>keep(k.split('|')[0])).map(([k,p])=>[k,p.map(x=>fixed(x,2)).join(',')]).sort((a,b)=>a[0].localeCompare(b[0]));
// D-101: the months' percentages a row uses in a cell — its own (set by whoever sets its target), else its parent
// row's, and so on up; null = the system seasonality of the cell.
export function customPctsOf(st,nodeId,cellId){
 let n=st.ctx.ix.byId.get(nodeId);const seen=new Set();
 while(n&&!seen.has(n.id)){seen.add(n.id);const p=st.season?.get(`${n.id}|${cellId}`);if(p)return {pcts:p,node:n.id};n=st.ctx.ix.byId.get(n.parent_id);}
 return null;
}
// The monthly-distribution engine with a row's own percentages: weight = % × the share of the month's days that are
// eligible (a hire starting mid-month gets part of that month), largest remainder (months add up to the annual).
export function monthsByPcts(c,pcts,plan,from=null){
 const year=c.planning_year,days=from&&from>`${year}-12-31`?Array(12).fill(0):eligibleDays(year,from,periodOf(c));
 const weights=pcts.map((x,i)=>days[i]?div(mul(x,D(BigInt(days[i]))),D(BigInt(daysInMonth(year,i+1)))):D('0'));
 return monthsByWeights(c,weights,plan);
}
// D-119: a plan made in volume is split by month in VOLUME (largest remainder at the volume precision: the months add
// up exactly to the annual volume); each month's value = its volume × the row's ASP, the rounding residual in the last
// month (months add up to the annual value too). A plan without a volume (older data) is split in value as before.
function monthsByWeights(c,weights,{value,volume,asp=null}){
 const q=volume===null||volume===undefined?null:volume,a=asp??(q!==null&&q>0n?div(value,q):null);
 if(q===null||a===null)return {weights,values:distribute(value,weights,c.config.moneyDecimals),volumes:q===null?null:distribute(q,weights,c.config.volumeDecimals)};
 const volumes=distribute(q,weights,c.config.volumeDecimals);
 return {weights,volumes,values:valuesFromVolumes(volumes,a,value,c.config.moneyDecimals)};
}
// Seasonality indices per cell from the forecast run fixed on the plan version (neutral 1.0 where none exists).
export async function indicesByCell(db,c,st){
 const v=st.run?.seasonality_version,out=new Map();
 if(v)for(const r of (await db.query('SELECT company_id,segment_id,indices FROM seasonality_profile WHERE cycle_id=$1 AND version=$2',[c.id,v])).rows){
  const cell=st.cells.find(x=>x.company_id===r.company_id&&x.segment_id===r.segment_id);if(cell)out.set(cell.id,r.indices.map(x=>D(x)));}
 return id=>out.get(id)||Array(12).fill(ONE);
}
// When a person's months start (§21): a planned hire from the end of probation (after the plan year when none is
// left), everyone else from the start of the plan period. Shared by finalization and the Split Target preview (D-88).
export function targetFrom(c,m){
 if(m?.kind!=='PLANNED'||m.status!=='PLANNED')return null;
 const year=c.planning_year,em=hireMonths(c,m);
 return em.months===0?`${year+1}-01-01`:em.targetStart&&em.targetStart>`${year}-01-01`?em.targetStart:null;
}
// The monthly-distribution engine applied to one annual figure {value, volume}: index × eligible days from `from`
// over the plan period, largest remainder at the money / volume precision (months add up exactly to the annual).
export function monthsOf(c,indices,plan,from=null){
 const year=c.planning_year,days=from&&from>`${year}-12-31`?Array(12).fill(0):eligibleDays(year,from,periodOf(c)),weights=weightsFor(indices,days);
 return monthsByWeights(c,weights,plan);
}
// Build the monthly rows (pure apart from the reads above). Throws NO_ELIGIBLE_MONTH for a positive target with no
// eligible month, which blocks final approval (§21).
export async function monthlyPlan(db,c,st,{cell:only=null}={}){
 const idx=await indicesByCell(db,c,st),period=periodOf(c),rows=[],problems=[];
 for(const director of st.ctx.nodes.filter(n=>n.node_type==='DIRECTOR'))for(const leaf of leavesUnder(st.ctx.ix,director.id)){
  const m=st.ctx.members.get(leaf.workforce_member_id),cell=st.cells.find(x=>x.company_id===m.company_id&&x.segment_id===m.segment_id);
  if(!cell||only&&cell.id!==only)continue;   // D-116: one segment at a time
  const a=st.alloc.get(`${leaf.id}|${cell.id}`);if(!a)continue;
  let w,values,volumes;
  const own=customPctsOf(st,leaf.id,cell.id);   // D-101: the row's seasonality, else the system's
  try{({weights:w,values,volumes}=own?monthsByPcts(c,own.pcts,a,targetFrom(c,m)):monthsOf(c,idx(cell.id),a,targetFrom(c,m)));}
  catch(e){if(e.code==='NO_ELIGIBLE_MONTH'){problems.push({member:m.id,name:m.title,message:`${m.title} has a positive target but no eligible month in the plan period.`});continue;}throw e;}
  const total=sum(w);
  for(let i=period.from-1;i<period.to;i++)rows.push({member:m.id,node:leaf.id,cell:cell.id,unit:cell.unit_code,month:i+1,value:values[i],volume:volumes?volumes[i]:null,weight:total>0n?w[i]*10n**18n/total:0n,annual:a.value,annualVolume:a.volume});
 }
 return {rows,problems};
}
// D-116: the CEO's approval of one segment (per-segment approval, D-112) — check that the Admin, CCO and CFO approved
// these same figures, generate the monthly targets of the segment's people from the approved annual targets, verify
// months = annual, lock the levels that lie wholly in finalised segments. Runs inside the CEO's transaction (any
// failure rolls it all back); the monthly_target primary key makes a repeat create nothing twice. The caller marks
// the segment FINALIZED; the plan closes when every segment is (closeCycle).
export async function finalizeSegment(db,actor,c,st,cell,{hash}){
 // D-141: the approvals before the final one = the Admin and every step of the configured chain but the last
 const {chainOf}=await import('../engine/workflow.mjs'),before=['ADMIN',...chainOf(c.config).slice(0,-1)];
 const prior=(await db.query("SELECT stage,data_hash FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND company_channel_id=$3 AND status='APPROVED' AND stage = ANY($4)",[c.id,c.current_version,cell.id,before])).rows;
 for(const s of before){const a=prior.find(x=>x.stage===s);if(!a)fail(`The ${s} approval of this segment is missing.`,409);if(s!=='ADMIN'&&a.data_hash!==hash)fail('The segment changed after an earlier approval. It must be approved again in order.',409);}
 const {rows,problems}=await monthlyPlan(db,c,st,{cell:cell.id});
 if(problems.length)fail('Final approval is blocked: '+problems.map(p=>p.message).join(' '),422,{problems});
 for(const r of rows)await db.query('INSERT INTO monthly_target(cycle_id,plan_version,workforce_member_id,org_node_id,company_channel_id,month,value,volume,weight,unit_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
  [c.id,c.current_version,r.member,r.node,r.cell,r.month,s6(r.value),s6(r.volume),fixed(r.weight,12),r.unit]);
 // verify: months = approved annual for every member of the segment, Value and Volume
 const bad=(await db.query(`SELECT m.workforce_member_id FROM monthly_target m JOIN allocation a ON a.cycle_id=m.cycle_id AND a.plan_version=m.plan_version AND a.org_node_id=m.org_node_id AND a.company_channel_id=m.company_channel_id
  WHERE m.cycle_id=$1 AND m.plan_version=$2 AND m.company_channel_id=$5 GROUP BY m.workforce_member_id,a.value,a.volume HAVING sum(m.value)<>round(a.value,$3) OR (a.volume IS NOT NULL AND sum(m.volume)<>round(a.volume,$4))`,[c.id,c.current_version,c.config.moneyDecimals,c.config.volumeDecimals,cell.id])).rows;
 if(bad.length)fail('Monthly targets do not reconcile with the approved annual targets.',500,{members:bad.map(b=>b.workforce_member_id)});
 // levels whose every cell is now finalised are locked (a director with two segments: once both are)
 const done=new Set([cell.id,...(await db.query("SELECT company_channel_id FROM segment_state WHERE cycle_id=$1 AND plan_version=$2 AND status='FINALIZED'",[c.id,c.current_version])).rows.map(r=>r.company_channel_id)]);
 const lock=st.ctx.nodes.filter(n=>isScope(st.ctx.ix,n)&&cellsOf(st.ctx.ix,n.id,st.cells).length&&cellsOf(st.ctx.ix,n.id,st.cells).every(x=>done.has(x.id))).map(n=>n.id);
 if(lock.length)await db.query("UPDATE scope_state SET status='LOCKED',updated_at=now(),row_version=row_version+1 WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=ANY($3)",[c.id,c.current_version,lock]);
 const total=rows.reduce((a,r)=>a+r.value,0n);
 await cycleAudit(db,actor,{action:'MONTHLY_TARGETS_GENERATED',entityType:'company_channel',entityId:cell.id,cycleId:c.id,version:c.current_version,after:{cell:cell.id,rows:rows.length,members:new Set(rows.map(r=>r.member)).size,total:s6(total),hash},scope:{cell:cell.id}});
 return {cell:cell.id,monthlyRows:rows.length,members:new Set(rows.map(r=>r.member)).size};
}
// Every segment finalised: snapshot the approved plan, lock what is left, mark the plan FINALIZED (D-115).
export async function closeCycle(db,actor,c){
 if(c.status==='FINALIZED')return;
 const st=await loadState(db,c),snap=planSnapshot(st);
 const ver=(await db.query('SELECT * FROM plan_version WHERE cycle_id=$1 AND version=$2 FOR UPDATE',[c.id,c.current_version])).rows[0];
 if(!ver||ver.status!=='OPEN')fail('The plan version is not open.',409);
 if(c.status!=='FINALIZING')await moveCycle(db,actor,c,'FINALIZING',{comment:'Every segment has its final approval: finalizing'});
 await db.query("UPDATE scope_state SET status='LOCKED',updated_at=now(),row_version=row_version+1 WHERE cycle_id=$1 AND plan_version=$2 AND status<>'LOCKED'",[c.id,c.current_version]);
 await db.query("UPDATE plan_version SET status='FINAL',approved_snapshot=$3,approved_hash=$4 WHERE cycle_id=$1 AND version=$2",[c.id,c.current_version,JSON.stringify(snap.rows),snap.hash]);
 const n=(await db.query('SELECT count(*)::int n FROM monthly_target WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows[0].n;
 const now=new Date().toISOString();
 await moveCycle(db,actor,c,'FINALIZED',{comment:'Plan finalized and locked',extra:{approved_at:now,locked_at:now}});
 await cycleAudit(db,actor,{action:'CYCLE_FINALIZED',entityType:'planning_cycle',entityId:c.id,cycleId:c.id,version:c.current_version,after:{hash:snap.hash,monthlyRows:n}});
}
