// Unit tests (no database): the dynamic hierarchy (§5.2, §17 routing, §29 hierarchy tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import {indexTree,children,descendants,ancestors,leavesUnder,allocationAuthority,nextApprover,approvalChain,scopeNodes,scopesAllocatedBy,validateTree,cellsOf,isScope} from '../lib/engine/hierarchy.mjs';

const B2C='seg-b2c',B2B='seg-b2b',TEKA='co-teka',MAJAL='co-majal';
const node=(id,parent,type,o={})=>({id,parent_id:parent,node_type:type,name:id,segment_id:B2C,company_id:o.company??null,responsible_employee_key:o.who??null,workforce_member_id:type==='EMPLOYEE_ASSIGNMENT'?'m-'+id:null,is_active:true,...o.extra});
// Director 1 over both companies, with every optional shape below it.
const tree=[
 node('D',null,'DIRECTOR',{who:1}),
 // 1. Director → Manager → Team (TL + salespeople)
 node('M1','D','MANAGER',{who:2,company:TEKA}), node('T1','M1','TEAM',{who:3,company:TEKA}),
 node('e-tl','T1','EMPLOYEE_ASSIGNMENT',{company:TEKA}), node('e1','T1','EMPLOYEE_ASSIGNMENT',{company:TEKA}),
 // 2. Director → Team (TL + salespeople)
 node('T2','D','TEAM',{who:4,company:MAJAL}), node('e2','T2','EMPLOYEE_ASSIGNMENT',{company:MAJAL}),
 // 3. Director → Manager → Team without TL → salespeople
 node('T3','M1','TEAM',{company:TEKA}), node('e3','T3','EMPLOYEE_ASSIGNMENT',{company:TEKA}),
 // 4. Director → Salesperson
 node('e4','D','EMPLOYEE_ASSIGNMENT',{company:MAJAL}),
 // 5. Director → Manager → Salesperson
 node('e5','M1','EMPLOYEE_ASSIGNMENT',{company:TEKA}),
];
const ix=indexTree(tree);

test('tree utilities: children, descendants, ancestors, employee leaves', ()=>{
 assert.deepEqual(children(ix,'D').map(n=>n.id).sort(),['M1','T2','e4']);
 assert.deepEqual(ancestors(ix,'e3').map(n=>n.id),['T3','M1','D']);
 assert.equal(descendants(ix,'D').length,tree.length-1);
 assert.deepEqual(leavesUnder(ix,'D').map(n=>n.id).sort(),['e-tl','e1','e2','e3','e4','e5']);
 assert.deepEqual(leavesUnder(ix,'e4').map(n=>n.id),['e4']);
 assert.equal(isScope(ix,ix.byId.get('e1')),false);
});
test('the five shapes: allocation authority and approval routing skip missing levels', ()=>{
 // 1. TL team → Manager → Director → Admin
 assert.deepEqual(approvalChain(ix,'T1').map(a=>a.role),['MANAGER','DIRECTOR','ADMIN']);
 // 2. TL team directly under the director → Director → Admin
 assert.deepEqual(approvalChain(ix,'T2').map(a=>a.role),['DIRECTOR','ADMIN']);
 // 3. TL-less team: allocated by the nearest responsible superior (the manager), no fictional step
 assert.deepEqual(allocationAuthority(ix,'T3'),{employeeKey:2,nodeId:'M1',delegated:true});
 assert.deepEqual(nextApprover(ix,'T3'),{role:'MANAGER',employeeKey:2,nodeId:'M1'});
 // Manager → Director → Admin; Director → Admin
 assert.deepEqual(approvalChain(ix,'M1').map(a=>a.role),['DIRECTOR','ADMIN']);
 assert.deepEqual(approvalChain(ix,'D').map(a=>a.role),['ADMIN']);
 // 4./5. salespeople directly under a director / manager are allocated by them
 assert.equal(allocationAuthority(ix,'D').employeeKey,1);
 assert.equal(allocationAuthority(ix,'M1').employeeKey,2);
});
test('TL with a personal target: the TL is a leaf in the team, counted once; TL assignment adds no row', ()=>{
 const leaves=leavesUnder(ix,'T1').map(n=>n.id);
 assert.deepEqual(leaves.sort(),['e-tl','e1']);
 assert.equal(allocationAuthority(ix,'T1').employeeKey,3);
 // the whole director total counts each employee row exactly once
 const all=leavesUnder(ix,'D').map(n=>n.id);assert.equal(new Set(all).size,all.length);
});
test('scope: a person sees what they are responsible for and everything below; allocates TL-less teams too', ()=>{
 assert.deepEqual(scopeNodes(ix,2).map(n=>n.id).sort(),['M1','T1','T3','e-tl','e1','e3','e5']);
 assert.deepEqual(scopeNodes(ix,3).map(n=>n.id).sort(),['T1','e-tl','e1']);
 assert.deepEqual(scopesAllocatedBy(ix,2).map(n=>n.id).sort(),['M1','T3']);
 assert.deepEqual(scopeNodes(ix,99),[]);
});
test('director over two companies: cells per company-channel', ()=>{
 const cells=[{id:'TEKA-B2C',company_id:TEKA,segment_id:B2C},{id:'MAJAL-B2C',company_id:MAJAL,segment_id:B2C},{id:'TEKA-B2B',company_id:TEKA,segment_id:B2B}];
 assert.deepEqual(cellsOf(ix,'D',cells).map(c=>c.id),['TEKA-B2C','MAJAL-B2C']);
 assert.deepEqual(cellsOf(ix,'M1',cells).map(c=>c.id),['TEKA-B2C']);
});
test('validation: a valid tree has no errors', ()=>{assert.deepEqual(validateTree(tree),[]);});
test('validation: cycle prevention', ()=>{
 const bad=[...tree.filter(n=>!['M1','T1'].includes(n.id)),node('M1','T1','MANAGER',{who:2,company:TEKA}),node('T1','M1','TEAM',{who:3,company:TEKA})];
 assert.ok(validateTree(bad).some(e=>e.code==='CYCLE'));
});
test('validation: cross-channel and cross-company assignments are rejected', ()=>{
 const x=[...tree,{...node('eX','T1','EMPLOYEE_ASSIGNMENT',{company:TEKA}),segment_id:B2B}];
 assert.ok(validateTree(x).some(e=>e.code==='CROSS_CHANNEL'&&e.nodeId==='eX'));
 const y=[...tree,node('eY','T1','EMPLOYEE_ASSIGNMENT',{company:MAJAL})];
 assert.ok(validateTree(y).some(e=>e.code==='CROSS_COMPANY'&&e.nodeId==='eY'));
});
test('validation: invalid parent types, orphans, double-count prevention', ()=>{
 assert.ok(validateTree([...tree,node('Tx','e1','TEAM',{company:TEKA})]).some(e=>e.code==='INVALID_PARENT'));
 assert.ok(validateTree([...tree,node('Mx','T1','MANAGER',{company:TEKA})]).some(e=>e.code==='INVALID_PARENT'));
 assert.ok(validateTree([...tree,node('e9','gone','EMPLOYEE_ASSIGNMENT',{company:TEKA})]).some(e=>e.code==='ORPHAN'));
 const dupe=[...tree,{...node('e1b','T3','EMPLOYEE_ASSIGNMENT',{company:TEKA}),workforce_member_id:'m-e1'}];
 assert.ok(validateTree(dupe).some(e=>e.code==='DUPLICATE_MEMBER'));
 const members=new Map(tree.filter(n=>n.workforce_member_id).map(n=>[n.workforce_member_id,{employee_key:n.id==='e3'?101:n.id==='e5'?101:null,segment_id:B2C}]));
 assert.ok(validateTree(tree,{members}).some(e=>e.code==='DUPLICATE_EMPLOYEE'));
});
