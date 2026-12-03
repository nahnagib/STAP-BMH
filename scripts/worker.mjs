import nodemailer from 'nodemailer';
import {query,transaction,pool} from '../lib/db.mjs';
import {mailConfig} from '../lib/config.mjs';
let stopping=false;
async function tick(){const cfg=mailConfig();if(!cfg?.configured)return;
 const message=await transaction(async db=>{const row=(await db.query(`SELECT o.*,u.email FROM notification_outbox o JOIN app_user u ON u.id=o.recipient_user_id WHERE u.active AND ((o.state='pending' AND o.available_at<=now()) OR(o.state='leased' AND o.lease_until<now())) AND o.attempts<5 ORDER BY o.available_at FOR UPDATE OF o SKIP LOCKED LIMIT 1`)).rows[0];if(!row)return null;await db.query('UPDATE notification_outbox SET state=\'leased\',attempts=attempts+1,lease_until=now()+interval \'2 minutes\' WHERE id=$1',[row.id]);return row;});
 if(!message)return;
 try{const transport=nodemailer.createTransport({host:cfg.host,port:cfg.port,secure:cfg.secure,auth:cfg.user?{user:cfg.user,pass:cfg.password}:undefined,connectionTimeout:15000,socketTimeout:30000});const result=await transport.sendMail({from:cfg.from,to:message.email,subject:'STAP: '+message.payload.title,text:`${message.payload.title}\nPlan: ${message.payload.planCode}\nStatus: ${message.payload.state}\nOpen STAP on the local PC to review.`,messageId:`<${message.id}@stap.local>`});transport.close();await query('UPDATE notification_outbox SET state=\'accepted\',provider_message_id=$2,lease_until=NULL WHERE id=$1',[message.id,result.messageId]);}
 catch(e){await query('UPDATE notification_outbox SET state=CASE WHEN attempts>=5 THEN \'failed\' ELSE \'pending\' END,available_at=now()+interval \'2 minutes\',lease_until=NULL WHERE id=$1',[message.id]);console.error('Email delivery attempt failed:',e.code||e.name);}
}
// D-131: the demo cleanup job — ended, idle, old-seed and (after the demo period) all sandboxes, every 10 minutes.
// The outbox above reads the live database only: nothing written in a demo sandbox is ever emailed.
let nextCleanup=0;
async function demoCleanup(){if(Date.now()<nextCleanup)return;nextCleanup=Date.now()+600000;const {cleanupSandboxes}=await import('../lib/demo/store.mjs');const r=await cleanupSandboxes();if(r.deleted)console.log(`[${new Date().toISOString()}] Demo sandboxes removed: ${r.deleted}.`);}
async function loop(){while(!stopping){try{await tick();}catch(e){console.error('Outbox worker:',e.code||e.name);}try{await demoCleanup();}catch(e){console.error('Demo cleanup:',e.code||e.message);}await new Promise(r=>setTimeout(r,5000));}await pool.end();}
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{stopping=true;});
loop();
