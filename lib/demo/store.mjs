// Demo mode stores (DEMO_PROMPT Part 1, D-131). Three kinds of PostgreSQL databases, none of them the live one:
//   <app db>_demo          control: the demo period settings, the sandboxes and the rate limit (no plan data)
//   <app db>_demo_seed     the demo seed (migrated + docs/specs/fixtures/demo-seed.json); a template, never served
//   <app db>_demo_sbx_<id> one visitor's sandbox: CREATE DATABASE … TEMPLATE <seed>, deleted when it expires
// Names follow the app database (stap → stap_demo…, stap_uat → stap_uat_demo…, stap_test → stap_test_demo…), so the
// test instance and the test suite have their own demo stores. Override with DEMO_DATABASE_URL / DEMO_OWNER_DATABASE_URL.
import crypto from 'node:crypto';
import pg from 'pg';
import {fail} from '../errors.mjs';

const env=process.env;
const swapDb=(url,name)=>{const u=new URL(url);u.pathname='/'+name;return u.toString();};
const dbOf=url=>decodeURIComponent(new URL(url).pathname.slice(1));
export function demoUrls(){
 const app=env.DATABASE_URL||'postgresql://localhost/stap',owner=env.MIGRATION_DATABASE_URL||app;
 const control=env.DEMO_DATABASE_URL||swapDb(app,dbOf(app)+'_demo');
 const name=dbOf(control);
 return {control,ownerControl:env.DEMO_OWNER_DATABASE_URL||swapDb(owner,name),controlName:name,seedName:name+'_seed',sandboxPrefix:name+'_sbx_',
  app:url=>swapDb(control,url),owner:db=>swapDb(env.DEMO_OWNER_DATABASE_URL||swapDb(owner,name),db)};
}
const ident=s=>{if(!/^[a-z_][a-z0-9_]*$/.test(s))throw Error('Invalid database name: '+s);return '"'+s+'"';};

// ---------------------------------------------------------------- control database (the app's role reads/writes it)
const poolKey=Symbol.for('stap.demo.control');
export function controlPool(){
 const {control}=demoUrls(),g=globalThis[poolKey];
 if(g&&g.url===control)return g.pool;
 const p=new pg.Pool({connectionString:control,max:4,idleTimeoutMillis:15000,allowExitOnIdle:true,options:'-c statement_timeout=15000'});
 p.on('error',()=>{});globalThis[poolKey]={url:control,pool:p};return p;
}
export const CONTROL_SQL=`
CREATE TABLE IF NOT EXISTS demo_setting (
 id integer PRIMARY KEY CHECK (id=1), enabled boolean NOT NULL DEFAULT false, ends_at timestamptz,
 idle_hours integer NOT NULL DEFAULT 24 CHECK (idle_hours BETWEEN 1 AND 720),
 max_sandboxes integer NOT NULL DEFAULT 25 CHECK (max_sandboxes BETWEEN 1 AND 200),
 starts_per_hour integer NOT NULL DEFAULT 6 CHECK (starts_per_hour BETWEEN 1 AND 100),
 updated_by text, updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO demo_setting(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS demo_sandbox (
 id text PRIMARY KEY, database text NOT NULL UNIQUE, token_hash text NOT NULL UNIQUE,
 user_id uuid, role text, schema_version text NOT NULL, seed_version text NOT NULL, ip_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz);
CREATE TABLE IF NOT EXISTS demo_start (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ip_hash text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS demo_start_ip ON demo_start(ip_hash,at);
CREATE TABLE IF NOT EXISTS demo_seed_info (id integer PRIMARY KEY CHECK (id=1), schema_version text NOT NULL, seed_version text NOT NULL, cycle_id uuid, built_at timestamptz NOT NULL DEFAULT now());`;
// The owner creates the control database and its tables, and lets the app's role use them.
export async function ensureControl({appUser}){
 const u=demoUrls(),admin=new pg.Client({connectionString:u.owner('postgres')});await admin.connect();
 try{if(!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[u.controlName])).rowCount)await admin.query(`CREATE DATABASE ${ident(u.controlName)}`);}finally{await admin.end();}
 const c=new pg.Client({connectionString:u.ownerControl});await c.connect();
 try{await c.query(CONTROL_SQL);if(appUser){const r=ident(appUser);await c.query(`GRANT CONNECT ON DATABASE ${ident(u.controlName)} TO ${r}; GRANT USAGE ON SCHEMA public TO ${r}; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO ${r}; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${r};`);}}
 finally{await c.end();}
}

// ---------------------------------------------------------------- the demo period (D-134)
// Active = enabled AND now < ends_at. Stored in the control database, editable by the live Admin; STAP_DEMO_ENABLED and
// STAP_DEMO_ENDS_AT (Africa/Tripoli local time, e.g. 2026-12-20T18:00) override it for emergencies. Read on every request:
// the switch at ends_at needs no restart. Anything unreadable (no control database yet) = not active.
export const TZ='Africa/Tripoli';
export function tripoliToUtc(local){
 const m=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(String(local||'').trim());if(!m)return null;
 const guess=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
 // the zone's offset at that moment (Libya has no DST today, but this stays right if it changes)
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
 const shown=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);
 return new Date(guess-(shown-guess));
}
export function tripoliLocal(date){
 if(!date)return null;const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(date)).map(x=>[x.type,x.value]));
 return {date:`${p.day}/${p.month}/${p.year}`,time:`${p.hour}:${p.minute}`,input:`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`};
}
const envBool=v=>v===undefined||v===''?null:/^(1|true|yes|on)$/i.test(v);
export async function demoSettings(){
 let row=null;try{row=(await controlPool().query('SELECT * FROM demo_setting WHERE id=1')).rows[0]||null;}catch{row=null;}
 const e=envBool(env.STAP_DEMO_ENABLED),endsEnv=env.STAP_DEMO_ENDS_AT?tripoliToUtc(env.STAP_DEMO_ENDS_AT):null;
 return {available:!!row,enabled:e??!!row?.enabled,endsAt:endsEnv||(row?.ends_at?new Date(row.ends_at):null),
  idleHours:row?.idle_hours??24,maxSandboxes:row?.max_sandboxes??25,startsPerHour:row?.starts_per_hour??6,
  override:{enabled:e!==null,endsAt:!!endsEnv},updatedBy:row?.updated_by||null,updatedAt:row?.updated_at||null};
}
export async function demoStatus(now=new Date()){
 const s=await demoSettings();
 const active=!!(s.available&&s.enabled&&s.endsAt&&now<s.endsAt);
 return {...s,active,ends:tripoliLocal(s.endsAt)};
}
// The live Admin's change (audited in the LIVE audit trail by the caller).
export async function saveDemoSettings({enabled,endsAtLocal,by}){
 const before=await demoSettings();if(!before.available)fail('The demo store is not set up on this server. Restart STAP (Start STAP.cmd) to create it.',409,{code:'DEMO_NOT_SET_UP'});
 const sets=[],args=[];const add=(col,v)=>{args.push(v);sets.push(`${col}=$${args.length}`);};
 if(enabled!==undefined)add('enabled',!!enabled);
 if(endsAtLocal!==undefined){const d=tripoliToUtc(endsAtLocal);if(!d)fail('Enter the end date and time (dd/mm/yyyy, hh:mm).',422,{code:'DEMO_END_INVALID'});add('ends_at',d.toISOString());}
 add('updated_by',by);
 await controlPool().query(`UPDATE demo_setting SET ${sets.join(',')},updated_at=now() WHERE id=1`,args);
 return {before,after:await demoSettings()};
}

// ---------------------------------------------------------------- sandboxes
const sandboxPools=globalThis[Symbol.for('stap.demo.sandboxes')]||(globalThis[Symbol.for('stap.demo.sandboxes')]=new Map());
export function sandboxPool(database){
 let p=sandboxPools.get(database);
 if(!p){p=new pg.Pool({connectionString:demoUrls().app(database),max:3,idleTimeoutMillis:10000,allowExitOnIdle:true,options:'-c search_path=stap,public -c statement_timeout=15000 -c lock_timeout=5000'});p.on('error',()=>{});sandboxPools.set(database,p);}
 return p;
}
async function closePool(database){const p=sandboxPools.get(database);if(p){sandboxPools.delete(database);await p.end().catch(()=>{});}}
export const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
export const DEMO_TOKEN_PREFIX='demo.';
export async function seedInfo(){try{return (await controlPool().query('SELECT * FROM demo_seed_info WHERE id=1')).rows[0]||null;}catch{return null;}}
// One CREATE DATABASE at a time per server (a template cannot be copied twice at once).
let chain=Promise.resolve();
const serial=fn=>{const r=chain.then(fn,fn);chain=r.catch(()=>{});return r;};
async function owner(fn){const c=new pg.Client({connectionString:demoUrls().owner('postgres')});await c.connect();try{return await fn(c);}finally{await c.end();}}
async function cloneSeed(database){
 const {seedName}=demoUrls(),appUser=decodeURIComponent(new URL(demoUrls().control).username||'');
 await serial(()=>owner(async c=>{
  await c.query(`CREATE DATABASE ${ident(database)} TEMPLATE ${ident(seedName)} STRATEGY FILE_COPY`);
  if(appUser)await c.query(`GRANT CONNECT ON DATABASE ${ident(database)} TO ${ident(appUser)}`);
 }));
}
async function dropDatabase(database){
 if(!database.startsWith(demoUrls().sandboxPrefix))throw Error('Refusing to drop a database that is not a demo sandbox: '+database);
 await closePool(database);
 await serial(()=>owner(c=>c.query(`DROP DATABASE IF EXISTS ${ident(database)} WITH (FORCE)`)));
}
// Start: the rate limit per IP, the cap on live sandboxes, then a fresh copy of the seed for this visitor.
export async function createSandbox({ip,adminUserId=null}){
 const st=await demoStatus();if(!st.active)fail('The demo period has ended.',410,{code:'DEMO_ENDED'});
 const info=await seedInfo();if(!info)fail('The demo is not ready on this server yet.',503,{code:'DEMO_NOT_SET_UP'});
 const cp=controlPool(),ipHash=hash('ip|'+ip);
 const recent=(await cp.query("SELECT count(*)::int n FROM demo_start WHERE ip_hash=$1 AND at>now()-interval '1 hour'",[ipHash])).rows[0].n;
 if(recent>=st.startsPerHour)fail('Too many demos were started from this computer in the last hour. Use "Continue my demo" or try again later.',429,{code:'DEMO_RATE_LIMIT'});
 await cleanupSandboxes();
 const live=(await cp.query('SELECT count(*)::int n FROM demo_sandbox WHERE ended_at IS NULL')).rows[0].n;
 if(live>=st.maxSandboxes)fail('The demo is full right now. Try again later.',429,{code:'DEMO_FULL'});
 await cp.query('INSERT INTO demo_start(ip_hash) VALUES($1)',[ipHash]);
 const id=crypto.randomBytes(6).toString('hex'),database=demoUrls().sandboxPrefix+id,token=DEMO_TOKEN_PREFIX+crypto.randomBytes(32).toString('hex');
 await cloneSeed(database);
 await cp.query('INSERT INTO demo_sandbox(id,database,token_hash,user_id,role,schema_version,seed_version,ip_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
  [id,database,hash(token),adminUserId,adminUserId?'Admin':null,info.schema_version,info.seed_version,ipHash]);
 return {id,database,token};
}
// The sandbox of a demo token, if it is still valid (not ended, not idle too long, built from the current seed).
export async function sandboxOf(token){
 if(!token||!token.startsWith(DEMO_TOKEN_PREFIX))return null;
 const s=(await controlPool().query('SELECT * FROM demo_sandbox WHERE token_hash=$1 AND ended_at IS NULL',[hash(token)])).rows[0];if(!s)return null;
 const st=await demoSettings(),info=await seedInfo();
 if(Date.now()-new Date(s.last_seen_at).getTime()>st.idleHours*3600e3||!info||info.schema_version!==s.schema_version||info.seed_version!==s.seed_version){await endSandbox(s);return null;}
 if(Date.now()-new Date(s.last_seen_at).getTime()>60e3)await controlPool().query('UPDATE demo_sandbox SET last_seen_at=now() WHERE id=$1',[s.id]);
 return s;
}
export async function setSandboxUser(id,userId,role){await controlPool().query('UPDATE demo_sandbox SET user_id=$2,role=$3,last_seen_at=now() WHERE id=$1',[id,userId,role]);}
export async function endSandbox(s){
 await controlPool().query('UPDATE demo_sandbox SET ended_at=coalesce(ended_at,now()) WHERE id=$1',[s.id]);
 try{await dropDatabase(s.database);await controlPool().query('DELETE FROM demo_sandbox WHERE id=$1',[s.id]);}catch(e){console.error('Demo sandbox not dropped yet:',s.database,e.code||e.message);}
}
// Reset = the seed again, same token and same visitor; the user goes back to the Admin.
export async function resetSandbox(s,adminUserId){
 await dropDatabase(s.database);await cloneSeed(s.database);
 const info=await seedInfo();
 await controlPool().query('UPDATE demo_sandbox SET user_id=$2,role=$3,schema_version=$4,seed_version=$5,last_seen_at=now() WHERE id=$1',[s.id,adminUserId,adminUserId?'Admin':null,info.schema_version,info.seed_version]);
}
// The cleanup job (worker, every 10 minutes, and before each new sandbox): ended or idle sandboxes, sandboxes of an old
// seed, every sandbox once the demo period is over, and databases left behind without a row. The seed is kept.
export async function cleanupSandboxes({all=false}={}){
 let st;try{st=await demoStatus();}catch{return {deleted:0};}
 if(!st.available)return {deleted:0};
 const info=await seedInfo(),cp=controlPool();
 const rows=(await cp.query('SELECT * FROM demo_sandbox')).rows;let deleted=0;
 for(const s of rows){
  const stale=all||!st.active||s.ended_at||Date.now()-new Date(s.last_seen_at).getTime()>st.idleHours*3600e3||!info||info.schema_version!==s.schema_version||info.seed_version!==s.seed_version;
  if(stale){await endSandbox(s);deleted++;}
 }
 const {sandboxPrefix}=demoUrls(),known=new Set((await cp.query('SELECT database FROM demo_sandbox')).rows.map(r=>r.database));
 const orphans=await owner(async c=>(await c.query("SELECT datname FROM pg_database WHERE starts_with(datname,$1)",[sandboxPrefix])).rows.map(r=>r.datname)).catch(()=>[]);
 for(const d of orphans)if(!known.has(d)){await dropDatabase(d).catch(()=>{});deleted++;}
 await cp.query("DELETE FROM demo_start WHERE at<now()-interval '1 day'");
 return {deleted};
}
export async function sandboxCount(){try{return (await controlPool().query('SELECT count(*)::int n FROM demo_sandbox WHERE ended_at IS NULL')).rows[0].n;}catch{return 0;}}
