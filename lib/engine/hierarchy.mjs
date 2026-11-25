// Dynamic self-referencing hierarchy (§5.2). Pure functions over org_node rows: no database access.
// Node: {id, parent_id, node_type: DIRECTOR|MANAGER|TEAM|EMPLOYEE_ASSIGNMENT, name, segment_id, company_id,
//        responsible_employee_key, team_key, workforce_member_id, is_active}
// Management levels are optional: Director → [Manager →]* [Team →] employee assignment, in any combination.
export const ALLOCATING=['DIRECTOR','MANAGER','TEAM'];
const PARENT_TYPES={DIRECTOR:[],MANAGER:['DIRECTOR','MANAGER'],TEAM:['DIRECTOR','MANAGER'],EMPLOYEE_ASSIGNMENT:['DIRECTOR','MANAGER','TEAM']};

export function indexTree(nodes){
 const active=nodes.filter(n=>n.is_active!==false);
 const byId=new Map(active.map(n=>[n.id,n])),kids=new Map();
 for(const n of active){if(!kids.has(n.parent_id))kids.set(n.parent_id,[]);kids.get(n.parent_id).push(n);}
 for(const list of kids.values())list.sort((a,b)=>(a.sort_order??0)-(b.sort_order??0)||String(a.name).localeCompare(String(b.name)));
 return {byId,kids,nodes:active,roots:kids.get(null)||kids.get(undefined)||[]};
}
export const children=(ix,id)=>ix.kids.get(id)||[];
export function descendants(ix,id){const out=[],stack=[...children(ix,id)];while(stack.length){const n=stack.shift();out.push(n);stack.unshift(...children(ix,n.id));}return out;}
export function ancestors(ix,id){const out=[],seen=new Set();let p=ix.byId.get(ix.byId.get(id)?.parent_id);while(p&&!seen.has(p.id)){seen.add(p.id);out.push(p);p=ix.byId.get(p.parent_id);}return out;}
export const subtree=(ix,id)=>[ix.byId.get(id),...descendants(ix,id)].filter(Boolean);
// Canonical employee-level rows below a node (each counted once, invariant 5).
export const leavesUnder=(ix,id)=>{const n=ix.byId.get(id);return n?.node_type==='EMPLOYEE_ASSIGNMENT'?[n]:descendants(ix,id).filter(x=>x.node_type==='EMPLOYEE_ASSIGNMENT');};
export const isScope=(ix,n)=>!!n&&ALLOCATING.includes(n.node_type)&&children(ix,n.id).length>0;

// Who allocates to a node's direct children: its responsible person, or — for a TL-less team (or a manager node
// without a person) — the nearest responsible superior (§16). Returns {employeeKey, nodeId, delegated}.
export function allocationAuthority(ix,id){
 const n=ix.byId.get(id);if(!n||n.node_type==='EMPLOYEE_ASSIGNMENT')return null;
 if(n.responsible_employee_key)return {employeeKey:n.responsible_employee_key,nodeId:n.id,delegated:false};
 const up=ancestors(ix,id).find(a=>a.responsible_employee_key);
 return up?{employeeKey:up.responsible_employee_key,nodeId:up.id,delegated:true}:null;
}
// Nearest responsible manager of a node (excluding the node itself).
export const nearestResponsible=(ix,id)=>ancestors(ix,id).find(a=>a.responsible_employee_key)||null;
// The next approval authority for a scope (§17): the nearest ancestor scope with a responsible person; a director
// submits to the Admin. Missing levels are skipped; a TL-less team creates no fictional step (its approver is
// the person who allocated it, so its approval is automatic with the submission).
export function nextApprover(ix,id){
 const n=ix.byId.get(id);if(!n)return null;
 if(n.node_type==='DIRECTOR')return {role:'ADMIN',employeeKey:null,nodeId:null};
 const up=nearestResponsible(ix,id);
 return up?{role:up.node_type,employeeKey:up.responsible_employee_key,nodeId:up.id}:{role:'ADMIN',employeeKey:null,nodeId:null};
}
// The scope a person approves into: the full upward routing chain from a scope (e.g. TL → Manager → Director → Admin).
export function approvalChain(ix,id){
 const out=[];let cur=id;const seen=new Set();
 for(;;){const a=nextApprover(ix,cur);if(!a||seen.has(cur))break;seen.add(cur);out.push(a);if(a.role==='ADMIN')break;cur=a.nodeId;}
 return out;
}
// Nodes a person (employee key) may see: every node they are responsible for, with everything below it.
export function scopeNodes(ix,employeeKey){
 const out=new Map();
 for(const n of ix.nodes)if(n.responsible_employee_key===employeeKey)for(const x of subtree(ix,n.id))out.set(x.id,x);
 return [...out.values()];
}
// Scopes a person allocates in (including TL-less teams they cover as the nearest superior).
export const scopesAllocatedBy=(ix,employeeKey)=>ix.nodes.filter(n=>isScope(ix,n)&&allocationAuthority(ix,n.id)?.employeeKey===employeeKey);

// Company-channel cells a node covers, from its own company or (for a director) every company below / configured.
export function cellsOf(ix,id,cells){
 const n=ix.byId.get(id);if(!n)return [];
 const seg=cells.filter(c=>c.segment_id===n.segment_id&&c.active!==false);
 if(n.company_id)return seg.filter(c=>c.company_id===n.company_id);
 const below=new Set(descendants(ix,id).map(x=>x.company_id).filter(Boolean));
 return seg.filter(c=>below.has(c.company_id)||n.node_type==='DIRECTOR');
}
// The company of an employee-assignment leaf (its own, else the nearest ancestor's).
export const companyOf=(ix,id)=>{const n=ix.byId.get(id);return n?.company_id||ancestors(ix,id).find(a=>a.company_id)?.company_id||null;};

// Structural validation: cycles, invalid parent types, orphans, cross-scope assignments, duplicates.
// Returns a list of {code, nodeId, message}; empty = valid.
export function validateTree(nodes,{members=new Map()}={}){
 const errors=[],add=(code,n,message)=>errors.push({code,nodeId:n?.id??null,message});
 const active=nodes.filter(n=>n.is_active!==false),byId=new Map(active.map(n=>[n.id,n]));
 for(const n of active){
  // cycles
  const seen=new Set([n.id]);let p=byId.get(n.parent_id),cyc=false;
  while(p){if(seen.has(p.id)){cyc=true;break;}seen.add(p.id);p=byId.get(p.parent_id);}
  if(cyc){add('CYCLE',n,`${n.name}: the reporting line loops back on itself.`);continue;}
  if(n.parent_id==null){if(n.node_type!=='DIRECTOR')add('ORPHAN',n,`${n.name} has no parent.`);continue;}
  const parent=byId.get(n.parent_id);
  if(!parent){add('ORPHAN',n,`${n.name} reports to a node that does not exist or is inactive.`);continue;}
  if(!PARENT_TYPES[n.node_type]?.includes(parent.node_type))add('INVALID_PARENT',n,`${n.name} (${n.node_type}) cannot report to ${parent.name} (${parent.node_type}).`);
  if(parent.segment_id!==n.segment_id)add('CROSS_CHANNEL',n,`${n.name} is in a different channel from ${parent.name}.`);
  const pc=parent.company_id||[...ancestorsOf(byId,parent)].find(a=>a.company_id)?.company_id||null;
  if(pc&&n.company_id&&pc!==n.company_id)add('CROSS_COMPANY',n,`${n.name} belongs to a different company from ${parent.name}.`);
 }
 // an employee (workforce member) is placed once; an existing employee appears once
 const memberSeen=new Map(),employeeSeen=new Map();
 for(const n of active.filter(x=>x.node_type==='EMPLOYEE_ASSIGNMENT')){
  if(memberSeen.has(n.workforce_member_id))add('DUPLICATE_MEMBER',n,`${n.name} is placed twice.`);memberSeen.set(n.workforce_member_id,n);
  const m=members.get(n.workforce_member_id);
  if(m?.employee_key){if(employeeSeen.has(m.employee_key))add('DUPLICATE_EMPLOYEE',n,`${n.name} is counted twice.`);employeeSeen.set(m.employee_key,n);}
  if(m&&(m.segment_id!==n.segment_id))add('CROSS_CHANNEL',n,`${n.name}: the employee's channel differs from the placement.`);
 }
 for(const n of active.filter(x=>x.node_type==='EMPLOYEE_ASSIGNMENT'&&byId.has(x.id)))if(active.some(c=>c.parent_id===n.id))add('INVALID_PARENT',n,`${n.name}: an employee assignment cannot have children.`);
 return errors;
}
function* ancestorsOf(byId,n){const seen=new Set();let p=byId.get(n.parent_id);while(p&&!seen.has(p.id)){seen.add(p.id);yield p;p=byId.get(p.parent_id);}}
