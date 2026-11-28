import crypto from 'node:crypto';
import {promisify} from 'node:util';
import {query,transaction,fail} from './db.mjs';
import {runtime,cookieName,allowedHosts,trustProxy,cookieSecure} from './config.mjs';
const scrypt=promisify(crypto.scrypt);
export const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
export async function passwordHash(password){if(typeof password!=='string'||password.length<12||password.length>256)fail('Use a password of 12–256 characters.');const salt=crypto.randomBytes(16).toString('hex');const key=await scrypt(password,salt,64,{N:32768,maxmem:64*1024*1024});return 'scrypt$'+salt+'$'+key.toString('hex');}
export async function verify(password,stored){const [,salt,expected]=stored.split('$');const key=await scrypt(password,salt,64,{N:32768,maxmem:64*1024*1024});const old=Buffer.from(expected,'hex');return key.length===old.length&&crypto.timingSafeEqual(key,old);}
export function cookieToken(req){const token=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='));return token?.slice(cookieName.length+1)||'';}
export const csrf=token=>crypto.createHmac('sha256',runtime.sessionSecret).update(token).digest('hex');
// Host and scheme as the browser sees them. Behind a reverse proxy (TRUST_PROXY) they come from X-Forwarded-*.
const first=v=>(v||'').split(',')[0].trim();
export const requestHost=req=>first((trustProxy&&req.headers.get('x-forwarded-host'))||req.headers.get('host')).toLowerCase();
export const requestProto=req=>(trustProxy&&first(req.headers.get('x-forwarded-proto')))||'http';
export function checkOrigin(req){
 const host=requestHost(req);if(!allowedHosts.includes(host))fail('STAP does not answer on this address. Add it to ALLOWED_HOSTS.',403);
 if(!['GET','HEAD','OPTIONS'].includes(req.method)){if(req.headers.get('origin')!==`${requestProto(req)}://${host}`)fail('Reload STAP on its own address before making changes.',403);}
}
export const sessionCookie=(token,maxAge)=>`${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${cookieSecure?'; Secure':''}`;
export async function getSession(req,required=true){
 const token=cookieToken(req);if(!token){if(required)fail('Please sign in.',401);return null;}
 const result=await query(`SELECT s.id session_id,u.id,u.display_name,u.email,u.must_change_password FROM app_session s JOIN app_user u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND s.last_seen_at>now()-interval '30 minutes' AND u.active`,[hash(token)]);
 if(!result.rowCount){if(required)fail('Your session expired. Please sign in again.',401);return null;}
 if(!['GET','HEAD'].includes(req.method)){const expected=csrf(token),actual=req.headers.get('x-csrf-token')||'';if(actual.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))fail('Refresh the page before making changes.',403);}
 const user=result.rows[0];await query('UPDATE app_session SET last_seen_at=now() WHERE id=$1 AND last_seen_at<now()-interval \'1 minute\'',[user.session_id]);
 const assignments=(await query('SELECT * FROM role_assignment WHERE user_id=$1 AND active',[user.id])).rows;
 const role=req.headers.get('x-stap-role')||assignments[0]?.role;
 if(!assignments.some(r=>r.role===role))fail('No active role is assigned to this account.',403);
 return {...user,role,assignments:assignments.filter(r=>r.role===role),allAssignments:assignments,csrf:csrf(token)};
}
export async function signIn(email,password){
 email=String(email||'').trim().toLowerCase();if(typeof password!=='string'||password.length>256)fail('Email or password is incorrect.',401);
 const identity=hash(email);const throttle=(await query('SELECT * FROM login_throttle WHERE identity_hash=$1',[identity])).rows[0];
 if(throttle?.blocked_until&&new Date(throttle.blocked_until)>new Date())fail('Too many sign-in attempts. Try again in 15 minutes.',429);
 const user=(await query('SELECT u.*,c.password_hash FROM app_user u JOIN local_credential c ON c.user_id=u.id WHERE lower(u.email)=$1 AND u.active',[email])).rows[0];
 let valid=false;if(user)valid=await verify(password,user.password_hash);else await scrypt(password,'stap-invalid-account',64,{N:32768,maxmem:64*1024*1024});
 if(!valid){await query(`INSERT INTO login_throttle(identity_hash,attempts) VALUES($1,1) ON CONFLICT(identity_hash) DO UPDATE SET attempts=CASE WHEN login_throttle.window_start<now()-interval '15 minutes' THEN 1 ELSE login_throttle.attempts+1 END,window_start=CASE WHEN login_throttle.window_start<now()-interval '15 minutes' THEN now() ELSE login_throttle.window_start END,blocked_until=CASE WHEN login_throttle.attempts>=4 AND login_throttle.window_start>=now()-interval '15 minutes' THEN now()+interval '15 minutes' ELSE NULL END`,[identity]);fail('Email or password is incorrect.',401);}
 await query('DELETE FROM login_throttle WHERE identity_hash=$1',[identity]);
 const token=crypto.randomBytes(32).toString('hex');await query('INSERT INTO app_session(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'8 hours\')',[hash(token),user.id]);
 return {token,cookie:sessionCookie(token,28800)};
}
export async function setupAccount(data){
 const name=String(data.name||'').trim(),email=String(data.email||'').trim().toLowerCase();if(!name||!/^\S+@\S+\.\S+$/.test(email))fail('Enter your name and a valid email address.');const pw=await passwordHash(data.password);
 await transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261026)');
  if((await db.query('SELECT 1 FROM local_credential LIMIT 1')).rowCount)fail('Local Admin setup has already been completed.',409);
  const user=(await db.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,$3) RETURNING id',['ADMIN',name,email])).rows[0];
  await db.query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2)',[user.id,pw]);
  await db.query('INSERT INTO role_assignment(user_id,role) VALUES($1,\'Admin\')',[user.id]);
  for(const [code,label] of [['MAJAAL','Majaal'],['TIKA','Tika']])await db.query('INSERT INTO company(code,name) VALUES($1,$2) ON CONFLICT(code) DO NOTHING',[code,label]);
  for(const code of ['B2B','B2C'])await db.query('INSERT INTO segment(code,name) VALUES($1,$1) ON CONFLICT(code) DO NOTHING',[code]);
  await db.query(`INSERT INTO audit_event(actor_user_id,acting_role,request_id,action,entity_type,entity_id,scope,changes) VALUES($1,'Admin',$2,'local_setup','app_user',$1,'{}',$3)`,[user.id,crypto.randomUUID(),JSON.stringify({display_name:name,email})]);
 });
 return signIn(email,data.password);
}

// ---- Accounts issued by the Admin (step 5). A one-time password is generated here, returned once to the Admin's
// screen and never stored, logged or emailed; only its hash is kept. The user must change it at first sign-in.
const OTP_ALPHABET='ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L
export function oneTimePassword(){const b=crypto.randomBytes(16);return [0,4,8,12].map(i=>[...b.subarray(i,i+4)].map(x=>OTP_ALPHABET[x%OTP_ALPHABET.length]).join('')).join('-');}
export async function issuePassword(actor,userId,email,log){
 email=String(email||'').trim().toLowerCase();
 if(email.length>150||!/^\S+@\S+\.\S+$/.test(email))fail('Enter a valid email address for this person.');
 if(userId===actor.id)fail('Change your own password with Change password, not here.');
 const password=oneTimePassword(),encoded=await passwordHash(password);
 await transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261027)');
  const u=(await db.query('SELECT * FROM app_user WHERE id=$1 FOR UPDATE',[userId])).rows[0];if(!u)fail('Account not found.',404);
  if(!u.active)fail('Reactivate the account before issuing a password.');
  if((await db.query("SELECT 1 FROM role_assignment WHERE user_id=$1 AND active AND role='Admin'",[userId])).rowCount)fail('Another Admin sets their own password.');
  if((await db.query('SELECT 1 FROM app_user WHERE lower(email)=$1 AND id<>$2',[email,userId])).rowCount)fail('This email is already used by another account.',409);
  await db.query('UPDATE app_user SET email=$2,must_change_password=true,row_version=row_version+1 WHERE id=$1',[userId,email]);
  await db.query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash,changed_at=now()',[userId,encoded]);
  await db.query('UPDATE app_session SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[userId]);
  await db.query('DELETE FROM login_throttle WHERE identity_hash=$1',[hash(email)]);
  await log(db,'password_issued',{recipientId:userId,comment:`One-time password issued for ${u.display_name} (${email}). It must be changed at first sign-in.`,details:{email,reissued:!!u.email}});
 });
 return {password,email};
}
// CCO, CFO and CEO are not in the workbook: the Admin adds them by name, then issues a one-time password as above.
export async function addGroupAccount(actor,{name,role},log){
 name=String(name||'').trim().replace(/\s+/g,' ');
 if(name.length<2||name.length>100)fail('Enter the person\'s name (2–100 characters).');
 if(!['CCO','CFO','CEO'].includes(role))fail('Choose CCO, CFO or CEO.');
 return transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261027)');
  const held=(await db.query('SELECT r.id,u.display_name,u.active FROM role_assignment r JOIN app_user u ON u.id=r.user_id WHERE r.active AND r.role=$1',[role])).rows[0];
  if(held?.active)fail(`${held.display_name} already holds the ${role} role. Deactivate that account first.`,409);
  // A deactivated holder hands the role over (the role is unique while active).
  if(held)await db.query('UPDATE role_assignment SET active=false,row_version=row_version+1 WHERE id=$1',[held.id]);
  const u=(await db.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,NULL) RETURNING id',[role+'-'+crypto.randomUUID(),name])).rows[0];
  await db.query('INSERT INTO role_assignment(user_id,role) VALUES($1,$2)',[u.id,role]);
  await log(db,'account_added',{recipientId:u.id,comment:`${name} added as ${role}.`,details:{role}});
  return {id:u.id};
 });
}
// Salesperson logins (scope: self only, §6). One per employee; a person who already has an account (e.g. a manager
// who also sells) gets the Salesperson role on that account. The password is issued as for everyone else.
export async function addSalespersonAccount(actor,{employeeKey},log){
 const key=Number(employeeKey);if(!Number.isInteger(key)||key<=0)fail('Choose the salesperson.');
 return transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(20261027)');
  const e=(await db.query('SELECT key,name,status FROM employee WHERE key=$1',[key])).rows[0];if(!e)fail('Employee not found.',404);
  if(['Left','Inactive'].includes(e.status))fail(`${e.name} is ${e.status} in the employee records; no login is issued.`);
  if((await db.query("SELECT 1 FROM role_assignment WHERE employee_key=$1 AND role='Salesperson' AND active",[key])).rowCount)fail(`${e.name} already has a Salesperson login.`,409);
  let u=(await db.query('SELECT id FROM app_user WHERE external_code=$1',['EMP-'+key])).rows[0];
  if(!u)u=(await db.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,NULL) RETURNING id',['EMP-'+key,e.name])).rows[0];
  await db.query("INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,'Salesperson',$2)",[u.id,key]);
  await log(db,'account_added',{recipientId:u.id,comment:`${e.name} added as Salesperson.`,details:{role:'Salesperson',employeeKey:key}});
  return {id:u.id};
 });
}
export async function salespersonCandidates(){
 return (await query("SELECT e.key,e.name FROM employee e WHERE e.status='Active' AND NOT EXISTS(SELECT 1 FROM role_assignment r WHERE r.employee_key=e.key AND r.role='Salesperson' AND r.active) ORDER BY e.name")).rows;
}
export async function changePassword(actor,current,next,log){
 if(typeof current!=='string'||typeof next!=='string')fail('Enter your current and your new password.');
 if(next===current)fail('Choose a new password that is different from the one-time password.');
 const encoded=await passwordHash(next);
 await transaction(async db=>{
  const c=(await db.query('SELECT password_hash FROM local_credential WHERE user_id=$1 FOR UPDATE',[actor.id])).rows[0];
  if(!c||!await verify(current,c.password_hash))fail('The current password is not correct.',403);
  await db.query('UPDATE local_credential SET password_hash=$2,changed_at=now() WHERE user_id=$1',[actor.id,encoded]);
  await db.query('UPDATE app_user SET must_change_password=false,row_version=row_version+1 WHERE id=$1',[actor.id]);
  await db.query('UPDATE app_session SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL',[actor.id,actor.session_id]);
  await log(db,'password_changed',{comment:actor.must_change_password?'One-time password replaced at first sign-in.':'Password changed.'});
 });
}
export async function setAccountActive(actor,userId,active,log){
 if(userId===actor.id)fail('You cannot deactivate your own account.');
 await transaction(async db=>{
  const u=(await db.query('SELECT * FROM app_user WHERE id=$1 FOR UPDATE',[userId])).rows[0];if(!u)fail('Account not found.',404);
  await db.query('UPDATE app_user SET active=$2,row_version=row_version+1 WHERE id=$1',[userId,!!active]);
  if(!active)await db.query('UPDATE app_session SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[userId]);
  await log(db,active?'account_reactivated':'account_deactivated',{recipientId:userId,comment:u.display_name});
 });
}
