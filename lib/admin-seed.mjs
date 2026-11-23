import crypto from 'node:crypto';
import {transaction,fail} from './db.mjs';
import {hash,passwordHash} from './auth.mjs';

// Called only by the local command line, never exposed as an HTTP endpoint.
export async function seedAdmin({email='admin@stap.local',name='Local STAP Admin',resetPassword=false,password}={}) {
 email=String(email).trim().toLowerCase();name=String(name).trim();
 if(email.length>150||!/^\S+@\S+\.\S+$/.test(email))fail('Enter a valid Admin email address.');
 if(!name||name.length>150)fail('Enter an Admin name of up to 150 characters.');
 const nextPassword=password??('STAP-'+crypto.randomBytes(12).toString('base64url'));
 const encoded=await passwordHash(nextPassword);
 return transaction(async db=>{
  // Serialize with the application's account and role administration commands.
  await db.query('SELECT pg_advisory_xact_lock(20261027)');
  let user=(await db.query('SELECT * FROM app_user WHERE lower(email)=$1 FOR UPDATE',[email])).rows[0];
  const created=!user;
  if(user){
   const admin=(await db.query("SELECT 1 FROM role_assignment WHERE user_id=$1 AND role='Admin' AND active",[user.id])).rowCount;
   if(!user.active||!admin)fail('This email belongs to an inactive or non-Admin account. Choose another email.');
   if(!resetPassword)return {id:user.id,email,created:false,changed:false};
  }else{
   user=(await db.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,$3) RETURNING id',['SEED_ADMIN_'+hash(email).slice(0,24),name,email])).rows[0];
   await db.query("INSERT INTO role_assignment(user_id,role) VALUES($1,'Admin')",[user.id]);
  }
  await db.query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash,changed_at=now()',[user.id,encoded]);
  // The printed password is one-time: it must be replaced at the next sign-in.
  await db.query('UPDATE app_user SET must_change_password=true WHERE id=$1',[user.id]);
  await db.query('UPDATE app_session SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[user.id]);
  await db.query('DELETE FROM login_throttle WHERE identity_hash=$1',[hash(email)]);
  await db.query("INSERT INTO audit_event(actor_user_id,acting_role,request_id,action,entity_type,entity_id,scope,changes,reason) VALUES($1,'Admin',$2,$3,'app_user',$1,'{}',$4,$5)",[user.id,crypto.randomUUID(),created?'seed_admin':'seed_admin_password_reset',JSON.stringify({email,created,password_reset:!created}),'Local Admin recovery command on this PC']);
  return {id:user.id,email,created,changed:true,password:nextPassword};
 });
}
