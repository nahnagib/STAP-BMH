// Test accounts for a full cycle test (test readiness, task 5). The password comes from STAP_TEST_PASSWORD only;
// it is never written to the repo, the docs or the logs. Accounts are flagged app_user.test_account.
//   npm run test-accounts:create [-- --db stap_uat] [--sellers 3,19,7]   create / refresh them (default: the test instance)
//   npm run test-accounts:disable                                       disable every test account (main + test instance)
// Every person of the seeded organisation gets a login: Admin, each Director, Sales Manager and Team Leader in
// force on the cycle cutoff, the CCO, CFO and CEO (three different accounts, D-12), and a few Salespeople.
// Existing accounts of those people are reused (same login e-mail); missing ones are created with clear test names.
import pg from 'pg';
import crypto from 'node:crypto';
import {cycleAudit} from '../lib/cycle/audit.mjs';
const args=process.argv.slice(2),mode=args[0],opt=f=>{const i=args.indexOf(f);return i<0?null:args[i+1];};
const local=!!process.env.STAP_DATA_DIR&&!process.env.DATABASE_URL;
const {ownerUrl}=local?await import('./local/env.mjs'):{ownerUrl:null};
const urlFor=db=>local?ownerUrl(db):process.env.DATABASE_URL;
const slug=s=>s.normalize('NFKD').replace(/[^\w\s.-]/g,'').trim().toLowerCase().replace(/[\s_]+/g,'.');

async function databases(){
 if(!local)return [null];
 const c=new pg.Client({connectionString:ownerUrl('postgres')});await c.connect();
 try{return (await c.query("SELECT datname FROM pg_database WHERE datname IN ('stap','stap_uat') ORDER BY datname")).rows.map(r=>r.datname);}finally{await c.end();}
}
async function withDb(db,fn){const c=new pg.Client({connectionString:urlFor(db)});await c.connect();await c.query('SET search_path TO stap,public');try{return await fn(c);}finally{await c.end();}}

async function create(){
 const password=process.env.STAP_TEST_PASSWORD;
 if(!password)throw Error('Set STAP_TEST_PASSWORD first (it is read from the environment only).');
 const db=opt('--db')||(local?'stap_uat':null);
 if(local&&db==='stap'&&!args.includes('--allow-main'))throw Error('Refusing to create test accounts in the main database. Use the test instance (stap_uat), or pass --allow-main.');
 // Same policy as every account (lib/auth.mjs#passwordHash): 12–256 characters. Never weakened here.
 process.env.DATABASE_URL||=urlFor(db);process.env.SESSION_SECRET||=crypto.randomBytes(32).toString('hex');   // config needs one; this script opens no session
 const {passwordHash}=await import('../lib/auth.mjs');
 let encoded;try{encoded=await passwordHash(password);}catch(e){throw Error('STAP_TEST_PASSWORD does not pass the password policy: '+e.message);}
 const sellers=(opt('--sellers')||'3,19,7').split(',').map(Number);
 return withDb(db,async c=>{
  await c.query('BEGIN');
  try{
   const cycle=(await c.query('SELECT id,historical_cutoff_date::text cutoff FROM planning_cycle WHERE deleted_at IS NULL AND archived_at IS NULL ORDER BY planning_year DESC,forecast_start_date LIMIT 1')).rows[0];
   const asOf=cycle?.cutoff||new Date().toISOString().slice(0,10);
   const name=async k=>(await c.query('SELECT name FROM employee WHERE key=$1',[k])).rows[0]?.name;
   const want=[{role:'Admin',name:'Test Admin',email:'test.admin@stap.test'}];
   for(const r of (await c.query('SELECT d.employee_key k,s.code FROM director_scope d JOIN segment s ON s.id=d.segment_id WHERE $1::date BETWEEN valid_from AND valid_to ORDER BY s.code',[asOf])).rows)want.push({role:'Director',key:r.k,scope:`${r.code} channel`});
   for(const r of (await c.query("SELECT m.employee_key k,string_agg(DISTINCT c.code||' '||s.code||coalesce(' '||m.region,''),', ') scope FROM manager_scope_rule m JOIN company c ON c.id=m.company_id JOIN segment s ON s.id=m.segment_id WHERE $1::date BETWEEN valid_from AND valid_to GROUP BY 1 ORDER BY 1",[asOf])).rows)want.push({role:'Sales Manager',key:r.k,scope:r.scope});
   for(const r of (await c.query('SELECT t.employee_key k,string_agg(t.team_key,\', \') scope FROM team_leader t WHERE $1::date BETWEEN valid_from AND valid_to GROUP BY 1 ORDER BY 1',[asOf])).rows)want.push({role:'Team Leader',key:r.k,scope:'team '+r.scope});
   for(const role of ['CCO','CFO','CEO'])want.push({role,name:'Test '+role,email:`test.${role.toLowerCase()}@stap.test`,scope:'whole group'});
   for(const k of sellers)want.push({role:'Salesperson',key:k,scope:'self only'});
   const out=[];
   for(const w of want){
    if(w.key)w.name=await name(w.key);if(!w.name)throw Error(`Employee ${w.key} not found.`);
    // reuse: the active holder of the role for this employee (or of the C-level role); else the person's account
    let u=w.key?(await c.query('SELECT u.* FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.active WHERE r.role=$1 AND r.employee_key=$2',[w.role,w.key])).rows[0]
     :['CCO','CFO','CEO'].includes(w.role)?(await c.query('SELECT u.* FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.active WHERE r.role=$1',[w.role])).rows[0]
     :(await c.query('SELECT * FROM app_user WHERE lower(email)=$1',[w.email])).rows[0];
    if(!u&&w.key)u=(await c.query('SELECT * FROM app_user WHERE external_code=$1',['EMP-'+w.key])).rows[0];
    if(!u)u=(await c.query('INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,NULL) RETURNING *',[w.key?'EMP-'+w.key:'TEST-'+w.role.replace(/\s/g,'')+'-'+crypto.randomUUID().slice(0,8),w.name])).rows[0];
    if(!(await c.query('SELECT 1 FROM role_assignment WHERE user_id=$1 AND role=$2 AND active',[u.id,w.role])).rowCount)
     await c.query('INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,$2,$3)',[u.id,w.role,w.key??null]);
    let email=u.email||w.email||`${slug(w.name)}@stap.test`;
    if((await c.query('SELECT 1 FROM app_user WHERE lower(email)=lower($1) AND id<>$2',[email,u.id])).rowCount)email=`${slug(w.name)}.${w.role.replace(/\s/g,'').toLowerCase()}@stap.test`;
    await c.query('UPDATE app_user SET email=$2,active=true,must_change_password=false,test_account=true,row_version=row_version+1 WHERE id=$1',[u.id,email]);
    await c.query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash,changed_at=now()',[u.id,encoded]);
    await c.query('UPDATE app_session SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[u.id]);
    out.push({name:u.display_name||w.name,role:w.role,login:email,scope:w.scope||(w.role==='Admin'?'everything':''),reused:!!u.created_at&&!u.external_code.startsWith('TEST-')});
   }
   const execs=(await c.query("SELECT role,user_id FROM role_assignment WHERE active AND role IN ('CCO','CFO','CEO')")).rows;
   if(new Set(execs.map(x=>x.user_id)).size!==3)throw Error('D-12: CCO, CFO and CEO must be three different accounts.');
   await cycleAudit(c,null,{action:'TEST_ACCOUNTS_CREATED',entityType:'app_user',entityId:cycle?.id,cycleId:cycle?.id??null,after:{accounts:out.map(({name,role,login})=>({name,role,login}))}});
   await c.query('COMMIT');
   console.log(`Test accounts in ${db||'DATABASE_URL'} (password from STAP_TEST_PASSWORD, not shown):`);
   console.table(out.map(({reused,...x})=>x));
   return out;
  }catch(e){await c.query('ROLLBACK');throw e;}
 });
}
async function disable(){
 for(const db of await databases())await withDb(db,async c=>{
  await c.query('BEGIN');
  const ids=(await c.query('UPDATE app_user SET active=false,row_version=row_version+1 WHERE test_account AND active RETURNING id,display_name,email')).rows;
  await c.query('UPDATE app_session SET revoked_at=now() WHERE user_id=ANY($1) AND revoked_at IS NULL',[ids.map(x=>x.id)]);
  if(ids.length)await cycleAudit(c,null,{action:'TEST_ACCOUNTS_DISABLED',entityType:'app_user',entityId:ids[0].id,after:{accounts:ids.map(x=>({name:x.display_name,login:x.email}))}});
  await c.query('COMMIT');
  console.log(`${db||'DATABASE_URL'}: ${ids.length} test account(s) disabled.`);
 });
}
try{
 if(mode==='create')await create();else if(mode==='disable')await disable();
 else{console.log('Usage: test-accounts create [--db stap_uat] [--sellers 3,19,7] | disable');process.exitCode=2;}
}catch(e){console.error('Test accounts: '+e.message);process.exitCode=1;}
process.exit(process.exitCode||0);
