// Allowed-transition tables (§19). Pure: the database layer (lib/cycle/workflow.mjs) calls assertTransition before
// every status change, so skipped steps and unknown transitions are rejected in one place.
export const CYCLE={
 DRAFT:['ADMIN_SETUP'],
 ADMIN_SETUP:['WORKFORCE_PLANNING'],                                   // launch
 WORKFORCE_PLANNING:['TARGET_ALLOCATION'],                             // every director completed the workforce gate
 TARGET_ALLOCATION:['ORGANIZATIONAL_REVIEW','WORKFORCE_PLANNING'],     // first submission / workforce revision
 ORGANIZATIONAL_REVIEW:['ADMIN_REVIEW','TARGET_ALLOCATION','WORKFORCE_PLANNING'],
 ADMIN_REVIEW:['PENDING_CCO','ORGANIZATIONAL_REVIEW'],                 // Admin technical gate passed / a return
 PENDING_CCO:['PENDING_CFO','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW'],
 PENDING_CFO:['PENDING_CEO','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW'],
 PENDING_CEO:['FINALIZING','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW'],
 FINALIZING:['FINALIZED'],
 FINALIZED:[],
};
export const SCOPE={
 NOT_STARTED:['IN_PROGRESS','READY_FOR_SUBMISSION'],
 IN_PROGRESS:['READY_FOR_SUBMISSION','SUBMITTED'],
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
export const EXECUTIVE_ORDER=['CCO','CFO','CEO'];
export const CYCLE_FOR_STAGE={ADMIN:'ADMIN_REVIEW',CCO:'PENDING_CCO',CFO:'PENDING_CFO',CEO:'PENDING_CEO'};
export const EDITABLE_SCOPE=['NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION','RETURNED_FOR_REVISION'];
export const canTransition=(table,from,to)=>!!table[from]?.includes(to);
export class TransitionError extends Error{constructor(kind,from,to){super(`${kind} cannot move from ${from} to ${to}.`);this.kind=kind;this.from=from;this.to=to;}}
export function assertTransition(table,kind,from,to){if(!canTransition(table,from,to))throw new TransitionError(kind,from,to);}
// The executive stage that may act now, given the cycle status; null if none.
export const stageForCycle=status=>Object.entries(CYCLE_FOR_STAGE).find(([,s])=>s===status)?.[0]||null;
export const nextStage=stage=>({ADMIN:'CCO',CCO:'CFO',CFO:'CEO',CEO:null})[stage];
