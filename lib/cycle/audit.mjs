// Structured, append-only audit for the planning cycle (§22, CLAUDE.md rule 11). Every material action writes one
// row in audit_event with before/after JSON, user, role, scope, cycle, plan version and a correlation id.
// The table rejects UPDATE/DELETE/TRUNCATE (trigger), so it cannot be edited through the app.
import crypto from 'node:crypto';
const ZERO_ID='00000000-0000-0000-0000-000000000000';
const json=v=>v===undefined?null:JSON.stringify(v,(k,x)=>typeof x==='bigint'?x.toString():x);
export async function cycleAudit(db,actor,{action,entityType,entityId,cycleId,version=null,before=null,after=null,comment=null,scope={},correlationId=null}){
 return (await db.query(`INSERT INTO audit_event(actor_user_id,acting_role,request_id,action,entity_type,entity_id,scope,changes,reason,cycle_id,plan_version,before,after,comment,correlation_id,actor_name)
  VALUES($1,$2,$3,$4,$5,$6,$7,'{}'::jsonb,$8,$9,$10,$11,$12,$8,$13,$14) RETURNING id`,
  [actor?.id||null,actor?.role||'System',crypto.randomUUID(),action,entityType,entityId||cycleId||ZERO_ID,json(scope)||'{}',comment,cycleId,version,json(before),json(after),correlationId||actor?.correlationId||crypto.randomUUID(),actor?.display_name||'System'])).rows[0].id;
}
