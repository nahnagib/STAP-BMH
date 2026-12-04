// Allowed-transition tables (§19). Pure: the database layer (lib/cycle/workflow.mjs) calls assertTransition before
// every status change, so skipped steps and unknown transitions are rejected in one place.
export const CYCLE={
 DRAFT:['ADMIN_SETUP'],
 ADMIN_SETUP:['WORKFORCE_PLANNING'],                                   // launch
 WORKFORCE_PLANNING:['TARGET_ALLOCATION'],                             // every director completed the workforce gate
 TARGET_ALLOCATION:['ORGANIZATIONAL_REVIEW','WORKFORCE_PLANNING'],     // first submission / workforce revision
 ORGANIZATIONAL_REVIEW:['ADMIN_REVIEW','TARGET_ALLOCATION','WORKFORCE_PLANNING'],
 ADMIN_REVIEW:['PENDING_CCO','ORGANIZATIONAL_REVIEW'],                 // Admin technical gate passed / a return
 PENDING_CCO:['PENDING_CFO','FINALIZING','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW'],   // D-141: the CCO may be the last step
 PENDING_CFO:['PENDING_CEO','FINALIZING','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW'],
 PENDING_CEO:['FINALIZING','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW'],
 FINALIZING:['FINALIZED'],
 FINALIZED:[],
};
export const SCOPE={
 NOT_STARTED:['IN_PROGRESS','READY_FOR_SUBMISSION'],
 IN_PROGRESS:['READY_FOR_SUBMISSION','SUBMITTED','RETURNED_FOR_REVISION'],   // D-113: a segment of a partly submitted channel plan is sent back
 READY_FOR_SUBMISSION:['IN_PROGRESS','SUBMITTED'],
 SUBMITTED:['UNDER_REVIEW','APPROVED','RETURNED_FOR_REVISION','IN_PROGRESS'],
 UNDER_REVIEW:['APPROVED','RETURNED_FOR_REVISION','IN_PROGRESS'],
 APPROVED:['RETURNED_FOR_REVISION','IN_PROGRESS','LOCKED'],           // IN_PROGRESS = invalidated by a change below (D-14)
 RETURNED_FOR_REVISION:['IN_PROGRESS','READY_FOR_SUBMISSION','SUBMITTED'],
 LOCKED:[],
};
export const APPROVAL={
 PENDING:['APPROVED','RETURNED','SUPERSEDED','INVALIDATED'],
 APPROVED:['INVALIDATED','SUPERSEDED'],
 RETURNED:[],SUPERSEDED:[],INVALIDATED:[],
};
// D-112: each segment (company-channel) moves on its own. A return from the Admin goes to the owner (BEING_SPLIT); a
// return from an executive goes to the Admin (AT_ADMIN) and restarts at the CCO (D-114); a change below pulls the
// segment back (BEING_SPLIT). Nobody skips an executive.
export const SEGMENT={
 BEING_SPLIT:['AT_ADMIN'],
 AT_ADMIN:['PENDING_CCO','BEING_SPLIT'],
 PENDING_CCO:['PENDING_CFO','FINALIZED','AT_ADMIN','BEING_SPLIT'],   // D-141: the last step of the configured chain finalises
 PENDING_CFO:['PENDING_CEO','FINALIZED','AT_ADMIN','BEING_SPLIT'],
 PENDING_CEO:['FINALIZED','AT_ADMIN','BEING_SPLIT'],
 FINALIZED:[],
};
export const SEGMENT_ORDER=['BEING_SPLIT','AT_ADMIN','PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZED'];
export const SEGMENT_FOR_STAGE={CCO:'PENDING_CCO',CFO:'PENDING_CFO',CEO:'PENDING_CEO'};
export const SEGMENT_UP=['AT_ADMIN','PENDING_CCO','PENDING_CFO','PENDING_CEO'];
// D-115: the plan's status is the summary of its segments — the least advanced one (finalised segments aside); every
// segment finalised = FINALIZED. While a segment is still being split, the plan keeps its allocation status.
export function cycleStatusOf(current,segments){
 const open=segments.filter(s=>s!=='FINALIZED');
 if(!open.length)return segments.length?'FINALIZED':current;
 const least=open.reduce((a,s)=>SEGMENT_ORDER.indexOf(s)<SEGMENT_ORDER.indexOf(a)?s:a);
 if(least==='BEING_SPLIT')return ['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','WORKFORCE_PLANNING'].includes(current)?current:'ORGANIZATIONAL_REVIEW';
 return least==='AT_ADMIN'?'ADMIN_REVIEW':least;
}
export const EXECUTIVE_ORDER=['CCO','CFO','CEO'];
export const CYCLE_FOR_STAGE={ADMIN:'ADMIN_REVIEW',CCO:'PENDING_CCO',CFO:'PENDING_CFO',CEO:'PENDING_CEO'};
export const EDITABLE_SCOPE=['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION','RETURNED_FOR_REVISION'];
export const canTransition=(table,from,to)=>!!table[from]?.includes(to);
export class TransitionError extends Error{constructor(kind,from,to){super(`${kind} cannot move from ${from} to ${to}.`);this.kind=kind;this.from=from;this.to=to;}}
export function assertTransition(table,kind,from,to){if(!canTransition(table,from,to))throw new TransitionError(kind,from,to);}
// The executive stage that may act now, given the cycle status; null if none.
export const stageForCycle=status=>Object.entries(CYCLE_FOR_STAGE).find(([,s])=>s===status)?.[0]||null;
// D-141 (REVIEWS_CCO Part 7): the executive approval chain after the Admin is cycle configuration (`approvalChain`,
// default ['CCO']: the CCO is the final approver). The next stage after `stage` in that chain; null = finalise.
export const DEFAULT_CHAIN=['CCO'];
export const chainOf=config=>{const c=config?.approvalChain;return Array.isArray(c)&&c.length?c:DEFAULT_CHAIN;};
export const nextStage=(stage,chain=EXECUTIVE_ORDER)=>stage==='ADMIN'?chain[0]??null:chain.includes(stage)?chain[chain.indexOf(stage)+1]??null:null;
