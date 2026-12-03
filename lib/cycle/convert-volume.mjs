// D-119: one-off conversion of plans typed in VALUE to the volume plan. Every saved split row (source ALLOCATION, not
// yet typed in volume) of a segment that is still being split gets Volume = Value ÷ the row's ASP 2027 (kept at the
// volume precision) and Value = Volume × ASP, in a NEW plan version (the old version is kept as SUPERSEDED with its
// snapshot). Segments with the Admin, an executive or finalised are not touched. Audited (before/after per row).
// preview = what would change, nothing written; commit = the same inside the caller's transaction.
import {D,fixed,round,mul,div,absD,sum} from '../engine/decimal.mjs';
import {cellsOf,isScope,children} from '../engine/hierarchy.mjs';
import {SEGMENT_UP} from '../engine/workflow.mjs';
import {loadState,childAsp,scopeBalance} from './allocation.mjs';
import {loadSegments,statusOf} from './segments.mjs';
import {newVersion} from './approvals.mjs';
import {cycleAudit} from './audit.mjs';

const s6=x=>fixed(x,6);
// The rows to convert, from a loaded state (pure apart from the segment states passed in).
export function conversionPlan(st,segs){
 const c=st.c,ix=st.ctx.ix,rows=[],kept=[];
 const frozen=cell=>{const s=statusOf(segs,c,cell.id);return s==='FINALIZED'||SEGMENT_UP.includes(s)?s:null;};
 for(const a of st.alloc.values()){
  if(a.source!=='ALLOCATION'||a.input_mode==='VOLUME')continue;
  const cell=st.cells.find(x=>x.id===a.company_channel_id),k=ix.byId.get(a.org_node_id);if(!cell||!k)continue;
  const why=frozen(cell);if(why){kept.push({node:k.id,name:k.name,cell:cell.id,status:why});continue;}
  const parent=ix.byId.get(k.parent_id),asp=parent?childAsp(st,parent,k,cell):a.asp;
  if(asp===null||asp<=0n){kept.push({node:k.id,name:k.name,cell:cell.id,status:'NO_ASP'});continue;}
  const volume=round(div(a.value,asp),c.config.volumeDecimals),value=round(mul(volume,asp),c.config.moneyDecimals);
  rows.push({node:k.id,name:k.name,parent:parent?.id??null,cell:cell.id,company:cell.company_code,channel:cell.segment_code,unit:cell.unit_code,
   before:{value:s6(a.value),volume:s6(a.volume),asp:s6(a.asp),mode:a.input_mode},after:{value:s6(value),volume:s6(volume),asp:s6(asp),mode:'VOLUME'}});
 }
 return {rows,kept};
}
// The levels whose volume split adds up (`ok`) — compared before and after the conversion: the report lists the ones
// that were split exactly before and no longer are (the plan was balanced in value; each must be re-split in volume).
function balanced(st){
 const out=new Map();
 for(const n of st.ctx.nodes.filter(n=>isScope(st.ctx.ix,n)&&children(st.ctx.ix,n.id).length))for(const cell of cellsOf(st.ctx.ix,n.id,st.cells)){
  const {b,assigned}=scopeBalance(st,n,cell);if(!assigned||b.remaining===null)continue;
  // exact, not within the tolerance (D-137): the report says what the conversion itself changed
  out.set(`${n.id}|${cell.id}`,{ok:b.remaining===0n,row:{node:n.id,name:n.name,cell:cell.id,company:cell.company_code,channel:cell.segment_code,remaining:s6(b.remaining),unit:cell.unit_code}});
 }
 return out;
}
const apply=(st,rows)=>{for(const r of rows){const k=`${r.node}|${r.cell}`,a=st.alloc.get(k);st.alloc.set(k,{...a,value:D(r.after.value),volume:D(r.after.volume),asp:D(r.after.asp),input_mode:'VOLUME'});}};
export async function previewConversion(db,c){
 const st=await loadState(db,c),segs=await loadSegments(db,c),p=conversionPlan(st,segs),before=balanced(st);
 apply(st,p.rows);
 const after=[...balanced(st)].filter(([k,x])=>before.get(k)?.ok&&!x.ok).map(([,x])=>x.row);
 return {cycle:{id:c.id,name:c.name,status:c.status,version:c.current_version},converted:p.rows.length,rows:p.rows,kept:p.kept,unbalancedAfter:after};
}
export async function commitConversion(db,actor,c){
 const pre=await previewConversion(db,c);
 if(!pre.converted)return {...pre,newVersion:null};
 const from=c.current_version,to=await newVersion(db,actor,c,'Plan converted to volume (D-119)');
 // the segments keep where they are (D-112: segment_state is per plan version; newVersion predates it)
 await db.query(`INSERT INTO segment_state(cycle_id,plan_version,company_channel_id,status,submitted_by,submitted_at,returned_by,returned_role,returned_at,return_comment,finalized_at)
  SELECT cycle_id,$3,company_channel_id,status,submitted_by,submitted_at,returned_by,returned_role,returned_at,return_comment,finalized_at FROM segment_state WHERE cycle_id=$1 AND plan_version=$2`,[c.id,from,to]);
 for(const r of pre.rows)await db.query(`UPDATE allocation SET value=$5,volume=$6,planned_asp=$7,input_mode='VOLUME',updated_by=$8,updated_at=now(),row_version=row_version+1
  WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3 AND company_channel_id=$4`,[c.id,to,r.node,r.cell,r.after.value,r.after.volume,r.after.asp,actor.id]);
 // live approvals whose data changed are stale now (the reviewer approves the volume figures again)
 const touched=new Set(pre.rows.map(r=>r.parent).filter(Boolean));
 const stale=(await db.query("SELECT org_node_id,stage FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND status IN ('PENDING','APPROVED') AND org_node_id=ANY($3)",[c.id,to,[...touched]])).rows;
 await cycleAudit(db,actor,{action:'PLAN_CONVERTED_TO_VOLUME',entityType:'plan_version',entityId:c.id,cycleId:c.id,version:to,
  before:{version:from,rows:pre.rows.map(r=>({node:r.node,cell:r.cell,...r.before}))},after:{version:to,rows:pre.rows.map(r=>({node:r.node,cell:r.cell,...r.after})),kept:pre.kept,unbalanced:pre.unbalancedAfter,staleApprovals:stale},
  comment:`${pre.rows.length} row(s) converted from value to volume at each row's ASP 2027.`});
 return {...pre,newVersion:to,previousVersion:from,staleApprovals:stale};
}
