// Unit tests (no database): the allowed-transition tables (§19).
import test from 'node:test';
import assert from 'node:assert/strict';
import {CYCLE,SCOPE,APPROVAL,canTransition,assertTransition,stageForCycle,nextStage,TransitionError,SEGMENT,chainOf} from '../lib/engine/workflow.mjs';

test('the cycle moves through the stages in order; skipping is rejected', ()=>{
 const happy=['DRAFT','ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW','PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZING','FINALIZED'];
 for(let i=0;i<happy.length-1;i++)assert.ok(canTransition(CYCLE,happy[i],happy[i+1]),happy[i]);
 assert.equal(canTransition(CYCLE,'ADMIN_SETUP','TARGET_ALLOCATION'),false);   // workforce gate cannot be skipped
 assert.equal(canTransition(CYCLE,'PENDING_CCO','PENDING_CEO'),false);         // CFO cannot be skipped
 assert.equal(canTransition(CYCLE,'ADMIN_REVIEW','PENDING_CFO'),false);
 // D-141: the last step of the configured chain finalises — the CCO by default (CCO → Finalised), CFO / CEO only when configured
 assert.equal(canTransition(CYCLE,'PENDING_CCO','FINALIZING'),true);assert.equal(canTransition(SEGMENT,'PENDING_CCO','FINALIZED'),true);
 assert.deepEqual(chainOf({}),['CCO']);assert.equal(nextStage('ADMIN',chainOf({})),'CCO');assert.equal(nextStage('CCO',chainOf({})),null,'the CCO is the final approver');
 assert.equal(nextStage('CCO',['CCO','CFO','CEO']),'CFO');assert.equal(nextStage('CEO',['CCO','CFO','CEO']),null);assert.equal(nextStage('CFO',['CCO']),null,'not in the chain');
 assert.deepEqual(CYCLE.FINALIZED,[]);                                          // finalized is terminal
 assert.throws(()=>assertTransition(CYCLE,'Cycle','DRAFT','FINALIZED'),TransitionError);
});
test('returns from executive stages go back to review, never forward', ()=>{
 for(const s of ['PENDING_CCO','PENDING_CFO','PENDING_CEO']){assert.ok(canTransition(CYCLE,s,'ORGANIZATIONAL_REVIEW'));assert.ok(canTransition(CYCLE,s,'ADMIN_REVIEW'));}
});
test('scope states: submitted scopes lock; locked is terminal; returned scopes reopen', ()=>{
 assert.equal(canTransition(SCOPE,'NOT_STARTED','APPROVED'),false);
 assert.equal(canTransition(SCOPE,'IN_PROGRESS','APPROVED'),false);
 assert.ok(canTransition(SCOPE,'SUBMITTED','APPROVED'));
 assert.ok(canTransition(SCOPE,'RETURNED_FOR_REVISION','IN_PROGRESS'));
 assert.deepEqual(SCOPE.LOCKED,[]);
});
test('approvals: decided approvals never go back to pending; duplicates impossible by table', ()=>{
 assert.equal(canTransition(APPROVAL,'APPROVED','PENDING'),false);
 assert.equal(canTransition(APPROVAL,'APPROVED','APPROVED'),false);
 assert.ok(canTransition(APPROVAL,'APPROVED','INVALIDATED'));
 for(const s of ['RETURNED','SUPERSEDED','INVALIDATED'])assert.deepEqual(APPROVAL[s],[]);
});
test('executive order CCO → CFO → CEO', ()=>{
 assert.equal(stageForCycle('PENDING_CFO'),'CFO');assert.equal(stageForCycle('TARGET_ALLOCATION'),null);
 assert.equal(nextStage('ADMIN'),'CCO');assert.equal(nextStage('CCO'),'CFO');assert.equal(nextStage('CFO'),'CEO');assert.equal(nextStage('CEO'),null);
});
