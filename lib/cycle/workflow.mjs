// Workflow engine, database side (§17–§20, CLAUDE.md rule 9). Every scope / approval status change goes through
// these functions: validated against the transition tables (lib/engine/workflow.mjs), versioned and audited.
import crypto from 'node:crypto';
import {fail} from '../errors.mjs';
import {assertTransition,SCOPE,APPROVAL} from '../engine/workflow.mjs';
import {ancestors,isScope} from '../engine/hierarchy.mjs';
import {cycleAudit} from './audit.mjs';
import {pullBack,nodeCellIds} from './segments.mjs';

export async function scopeRow(db,c,nodeId,{lock=false}={}){
 return (await db.query(`SELECT * FROM scope_state WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3${lock?' FOR UPDATE':''}`,[c.id,c.current_version,nodeId])).rows[0]||null;
}
export async function ensureScope(db,c,node){
 await db.query("INSERT INTO scope_state(cycle_id,plan_version,org_node_id,status,owner_employee_key) VALUES($1,$2,$3,'NOT_STARTED',$4) ON CONFLICT DO NOTHING",[c.id,c.current_version,node.id,node.responsible_employee_key]);
 return scopeRow(db,c,node.id);
}
export async function setScope(db,actor,c,nodeId,to,{comment=null,extra={}}={}){
 const s=await scopeRow(db,c,nodeId,{lock:true});if(!s)fail('This scope has not been opened.',409);
 if(s.status===to&&!Object.keys(extra).length)return s;
 try{assertTransition(SCOPE,'The scope',s.status,to);}catch(e){fail(e.message,409);}
 const keys=Object.keys(extra),sets=keys.map((k,i)=>`,${k}=$${i+5}`).join('');
 await db.query(`UPDATE scope_state SET status=$4,updated_at=now(),row_version=row_version+1${sets} WHERE cycle_id=$1 AND plan_version=$2 AND org_node_id=$3`,[c.id,c.current_version,nodeId,to,...keys.map(k=>extra[k])]);
 await cycleAudit(db,actor,{action:'SCOPE_STATUS',entityType:'org_node',entityId:nodeId,cycleId:c.id,version:c.current_version,before:{status:s.status},after:{status:to},comment});
 return {...s,status:to};
}
export async function approvalAction(db,actor,a,action,to,comment=null){
 if(a.status!==to){try{assertTransition(APPROVAL,'The approval',a.status,to);}catch(e){fail(e.message,409);}}
 await db.query('UPDATE approval SET status=$2,row_version=row_version+1,decided_by=CASE WHEN $3::uuid IS NOT NULL AND $2 IN (\'APPROVED\',\'RETURNED\') THEN $3::uuid ELSE decided_by END,decided_at=CASE WHEN $2 IN (\'APPROVED\',\'RETURNED\') THEN now() ELSE decided_at END,comment=coalesce($4,comment) WHERE id=$1',[a.id,to,actor?.id||null,comment]);
 await db.query('INSERT INTO approval_action(approval_id,action,from_status,to_status,actor_user_id,actor_role,comment) VALUES($1,$2,$3,$4,$5,$6,$7)',[a.id,action,a.status,to,actor?.id||null,actor?.role||'System',comment]);
 await cycleAudit(db,actor,{action:'APPROVAL_'+action,entityType:'approval',entityId:a.id,cycleId:a.cycle_id,version:a.plan_version,before:{status:a.status},after:{status:to,stage:a.stage,node:a.org_node_id},comment});
 a.status=to;return a;
}
// D-14 / §20: a material change at `nodeId` invalidates every live approval ABOVE it in the same plan version —
// the scope approvals of its ancestors and the consolidated Admin/executive approvals — and puts submitted or
// approved ancestor scopes back in progress. Sibling scopes keep their approvals (their data did not change).
// D-76 (top-down): with upward:false only the node itself and the consolidated approvals are affected — a scope's
// approval covers its own split, which a change below it does not touch.
// D-112: the segment approvals (Admin / executives) are per company-channel — only the segments the node's numbers
// belong to (`cells`, default every cell of the node) are pulled back; the other segments keep theirs.
export async function invalidateAbove(db,actor,c,ix,nodeId,{reason,includeSelf=false,upward=true,cells=null}={}){
 const chain=[...(includeSelf?[ix.byId.get(nodeId)]:[]),...(upward?ancestors(ix,nodeId):[])].filter(Boolean);
 const ids=chain.map(n=>n.id),out={approvals:0,scopes:[]};
 const live=(await db.query(`SELECT * FROM approval WHERE cycle_id=$1 AND plan_version=$2 AND status IN ('PENDING','APPROVED') AND (org_node_id=ANY($3) OR (org_node_id IS NULL AND company_channel_id IS NULL)) FOR UPDATE`,[c.id,c.current_version,ids])).rows;
 for(const a of live){await approvalAction(db,actor,a,'INVALIDATE','INVALIDATED',reason);out.approvals++;}
 for(const n of chain){
  const s=await scopeRow(db,c,n.id);
  if(s&&['SUBMITTED','UNDER_REVIEW','APPROVED'].includes(s.status)){await setScope(db,actor,c,n.id,'IN_PROGRESS',{comment:reason});out.scopes.push(n.id);}
 }
 out.segments=await pullBack(db,actor,c,cells??await nodeCellIds(db,ix.byId.get(nodeId)),{reason});
 return out;
}
export const correlation=()=>crypto.randomUUID();
export {isScope};
