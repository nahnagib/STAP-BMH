import crypto from 'node:crypto';
import {query} from './db.mjs';
export async function audit(db,actor,action,type,id,scope,changes={},reason=''){
 return (await db.query('INSERT INTO audit_event(actor_user_id,acting_role,request_id,action,entity_type,entity_id,scope,changes,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',[actor.id,actor.role,crypto.randomUUID(),action,type,id,JSON.stringify(scope),JSON.stringify(changes),reason])).rows[0].id;
}
export async function notify(db,eventId,recipients,title,plan){
 const users=recipients==='Admin'?(await db.query("SELECT DISTINCT u.id FROM app_user u JOIN role_assignment r ON r.user_id=u.id WHERE u.active AND r.active AND r.role='Admin'")).rows.map(x=>x.id):[...new Set(recipients)];
 for(const user of users)await db.query('INSERT INTO notification_outbox(event_id,recipient_user_id,template,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[eventId,user,'plan-event',JSON.stringify({title,planId:plan.id,planCode:plan.code,state:plan.state})]);
}
