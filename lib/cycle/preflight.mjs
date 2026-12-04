// UX slice 5 (D-90): the Submit page's pre-flight answer for one scope — read-only. The problems are exactly the
// submit blockers (submitBlockers → the shared validateScopeForSubmission, D-83), never re-checked here; each one
// gets the place where it is fixed (`fix`: the row on Split Target or the person on My Team). Also: the levels
// below that submit to this person (for "All your team has submitted and you approved them"), who reviews this
// plan (named), and the open "sent back" comment.
import {query} from '../db.mjs';
import {fail} from '../errors.mjs';
import {children,isScope,leavesUnder,cellsOf} from '../engine/hierarchy.mjs';
import {loadSegments,statusOf as segStatusOf} from './segments.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {loadState,ALLOCATING_STATUSES,splitOpen} from './allocation.mjs';
import {submitBlockers,submitFlags} from './approvals.mjs';
import {reviewerFor} from './submission.mjs';
import {requireView,canView,canAllocate} from './access.mjs';
import {EDITABLE_SCOPE} from '../engine/workflow.mjs';
import {timelineOf} from './tower.mjs';

const REVIEWING=['SUBMITTED','UNDER_REVIEW'];

// Where a problem is fixed. page 'split' = Split Target at `scope` (company-channel `cell`, row `row`, column `col`);
// 'team' = My Team with person `member`; 'reviews' = Reviews. null = nothing this person can open (e.g. the Admin's).
export function fixOf(st,actor,node,p){
 const ix=st.ctx.ix,see=id=>!!id&&canView(actor,st.ctx,id),parentOf=id=>ix.byId.get(id)?.parent_id??null;
 const split=(scope,extra={})=>see(scope)?{page:'split',scope,cell:p.cell??null,...extra}:null;
 switch(p.code){
  case 'NOT_RECONCILED':case 'EMPLOYEE_TOTAL_MISMATCH':case 'ACT_AS_FIRST':return split(node.id);
  case 'NO_ASSIGNED_TARGET':return split(node.parent_id);
  case 'HIRE_NO_MONTH':{const m=st.ctx.members.get(ix.byId.get(p.node)?.workforce_member_id);
   return actor.role==='Director'&&m?{page:'team',member:m.id}:split(parentOf(p.node),{row:p.node,col:'value'});}
  case 'CHILD_NOT_APPROVED':return REVIEWING.includes(p.status)?{page:'reviews',scope:p.node}:split(p.node);
  default:return null;
 }
}

export async function preflight(actor,id,nodeId){
 const c=await getCycle({query},id),st=await loadState({query},c);
 requireView(actor,st.ctx,nodeId);
 const node=st.ctx.ix.byId.get(nodeId);
 if(!node||!isScope(st.ctx.ix,node))fail('This is not a plan that can be submitted.',404);
 const ix=st.ctx.ix,scope=st.scopes.get(node.id),status=scope?.status??'NOT_STARTED',names=await employeeNames({query});
 const editable=canAllocate(actor,st.ctx,node.id)&&splitOpen(st,node.id)&&EDITABLE_SCOPE.includes(status);
 // D-113: a channel director submits segment by segment — each with its own state and checks (default: every
 // segment still being split is ticked)
 let segments=null,open=null;
 if(node.node_type==='DIRECTOR'){
  const segs=await loadSegments({query},c);
  segments=cellsOf(ix,node.id,st.cells).map(cell=>{const s=segStatusOf(segs,c,cell.id);
   // SPLIT_FIXES Part 6 (D-138): the levels below in this segment, for "1 of 1 approved · ready" / "waiting for Marwan"
   const below=children(ix,node.id).filter(k=>isScope(ix,k)&&leavesUnder(ix,k.id).length&&cellsOf(ix,k.id,st.cells).some(x=>x.id===cell.id));
   const appr=below.filter(k=>['APPROVED','LOCKED'].includes(st.scopes.get(k.id)?.status));
   const left=below.filter(k=>!appr.includes(k)),who=k=>k.responsible_employee_key?names.get(k.responsible_employee_key)??k.name:k.name;
   // REVIEWS_CCO Part 1: each name links to its row on Reviews
   const team={approved:appr.length,total:below.length,waiting:left.map(who),waitingNodes:left.map(k=>({node:k.id,name:who(k)}))};
   return {cell:cell.id,company:cell.company_code,channel:cell.segment_code,status:s,version:segs.get(cell.id)?.row_version??0,team,
    problems:s==='BEING_SPLIT'?submitBlockers(st,actor,node,[cell.id]).filter(p=>!['STAGE','ALREADY_SUBMITTED','NOT_OWNER','ACT_AS_FIRST'].includes(p.code)).map(p=>({...p,fix:fixOf(st,actor,node,p)})):[]};});
  open=segments.filter(x=>x.status==='BEING_SPLIT').map(x=>x.cell);
 }
 const blockers=(open&&!open.length?submitBlockers(st,actor,node,[]):submitBlockers(st,actor,node,open)).map(p=>({...p,fix:fixOf(st,actor,node,p)}));
 // the levels directly below with people in them: the ones the shared check waits for (CHILD_NOT_APPROVED)
 const team=children(ix,node.id).filter(k=>isScope(ix,k)&&leavesUnder(ix,k.id).length).map(k=>({node:k.id,name:k.name,type:k.node_type,
  holder:k.responsible_employee_key?names.get(k.responsible_employee_key)??null:null,status:st.scopes.get(k.id)?.status??'NOT_STARTED'}));
 const sentBack=status==='RETURNED_FOR_REVISION'?(await query(`SELECT r.comment,r.created_at,r.requested_role,u.display_name FROM revision_request r LEFT JOIN app_user u ON u.id=r.requested_by
   WHERE r.cycle_id=$1 AND r.plan_version=$2 AND r.org_node_id=$3 AND r.status='OPEN' ORDER BY r.created_at DESC LIMIT 1`,[c.id,c.current_version,node.id])).rows.map(r=>({comment:r.comment,at:r.created_at,role:r.requested_role,by:r.display_name}))[0]??null:null;
 return {cycle:{id:c.id,status:c.status,planVersion:c.current_version,referenceVersion:c.reference_version,currency:c.config.currency},
  node:{id:node.id,name:node.name,type:node.node_type},scope:{status,version:scope?.row_version??null,submittedAt:scope?.submitted_at??null},
  editable,blockers,flags:submitFlags(st,node),team,segments,
  reviewer:await reviewerFor({query},ix,node.id),sentBack,timeline:await timelineOf(c,node.id)};   // D-92
}
