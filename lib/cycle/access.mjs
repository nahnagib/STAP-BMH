// Backend authorization for the planning cycle (§6, §27, CLAUDE.md rule 8): every protected operation checks the
// acting ROLE and the ORGANIZATIONAL SCOPE resolved from the cycle's hierarchy. Hidden buttons are not security.
import {fail} from '../db.mjs';
import {GROUP_ROLES} from '../policy.mjs';
import {employeeOf} from '../segment-scope.mjs';
import {scopeNodes,allocationAuthority,subtree} from '../engine/hierarchy.mjs';

// Which node type a scoped role is responsible for.
export const ROLE_NODE={Director:'DIRECTOR','Sales Manager':'MANAGER','Team Leader':'TEAM'};
export const NODE_ROLE={DIRECTOR:'Director',MANAGER:'Sales Manager',TEAM:'Team Leader'};
export const seesAll=actor=>actor.role==='Admin'||GROUP_ROLES.includes(actor.role);
export const isExecutive=actor=>GROUP_ROLES.includes(actor.role);

// Nodes the actor may see in this cycle.
export function visibleNodes(actor,ctx){
 if(seesAll(actor))return ctx.ix.nodes;
 const key=employeeOf(actor);if(!key)return [];
 if(actor.role==='Salesperson')return ctx.ix.nodes.filter(n=>n.node_type==='EMPLOYEE_ASSIGNMENT'&&ctx.members.get(n.workforce_member_id)?.employee_key===key);
 const type=ROLE_NODE[actor.role];if(!type)return [];
 const out=new Map();
 for(const n of ctx.ix.nodes)if(n.node_type===type&&n.responsible_employee_key===key)for(const x of subtree(ctx.ix,n.id))out.set(x.id,x);
 return [...out.values()];
}
export function canView(actor,ctx,nodeId){return visibleNodes(actor,ctx).some(n=>n.id===nodeId);}
export function requireView(actor,ctx,nodeId){
 if(!ctx.ix.byId.has(nodeId))fail('This part of the organisation does not exist in the cycle.',404);
 if(!canView(actor,ctx,nodeId))fail('This part of the plan is outside your scope.',403);
}
// May the actor allocate to the node's direct children? Only the allocation authority (§16), acting in the role
// that matches the node they are responsible for.
// A level with an empty manager / Team Leader slot is worked by the nearest responsible superior only while they
// act for it (D-73); otherwise they assign its total and see it read-only.
export function canAllocate(actor,ctx,nodeId){
 const a=allocationAuthority(ctx.ix,nodeId),key=employeeOf(actor);
 if(!a||!key||a.employeeKey!==key||ROLE_NODE[actor.role]!==ctx.ix.byId.get(a.nodeId)?.node_type)return false;
 return !a.delegated||ctx.acting?.get(nodeId)?.employee_key===key;
}
// May the actor act for this empty level (D-73)? The nearest responsible superior, in the role of that superior's node.
export function canActFor(actor,ctx,nodeId){
 const a=allocationAuthority(ctx.ix,nodeId),key=employeeOf(actor);
 return !!a&&a.delegated&&!!key&&a.employeeKey===key&&ROLE_NODE[actor.role]===ctx.ix.byId.get(a.nodeId)?.node_type;
}
export function requireAllocate(actor,ctx,nodeId){
 requireView(actor,ctx,nodeId);
 if(!canAllocate(actor,ctx,nodeId))fail('Only the owner of this scope can change its allocation.',403);
}
// Directors plan the workforce of their own channel (§6, §15).
export function directorNodeOf(actor,ctx){
 if(actor.role!=='Director')return null;
 const key=employeeOf(actor);
 return ctx.ix.nodes.find(n=>n.node_type==='DIRECTOR'&&n.responsible_employee_key===key)||null;
}
export function requireDirector(actor,ctx,directorNodeId=null){
 const d=directorNodeOf(actor,ctx);
 if(!d)fail('Workforce planning needs the Director role for this channel.',403);
 if(directorNodeId&&d.id!==directorNodeId)fail('This channel belongs to another Director.',403);
 return d;
}
export {scopeNodes};
