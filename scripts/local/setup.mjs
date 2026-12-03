// Local development only: start the local PostgreSQL container (compose.yaml), create the main and test
// databases and their roles, and apply the migrations to both. DOCKER can point at docker.exe.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {dataDir,readRuntime,DB_PORT} from './env.mjs';
import {runMigrations} from '../../lib/migrate.mjs';
const root=path.resolve(import.meta.dirname,'..','..'),r=readRuntime();
const dockerEnv=path.join(dataDir,'docker.env'),wanted='POSTGRES_PASSWORD='+r.ownerPassword+'\n';
if((fs.existsSync(dockerEnv)?fs.readFileSync(dockerEnv,'utf8'):null)!==wanted)fs.writeFileSync(dockerEnv,wanted,{mode:0o600});
const up=spawnSync(process.env.DOCKER||'docker',['compose','--env-file',dockerEnv,'-f',path.join(root,'compose.yaml'),'up','-d','--wait'],{stdio:'inherit',windowsHide:true});
if(up.status!==0)throw Error('Docker must be running before starting STAP locally.');
const owner=db=>new pg.Client({host:'127.0.0.1',port:DB_PORT,user:'stap_owner',password:r.ownerPassword,database:db});
const admin=owner('postgres');await admin.connect();
let version;
try{
 for(const [db,user,password] of [['stap','stap_app',r.appPassword],['stap_test','stap_test_app',r.testPassword]]){
  if(!(await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[user])).rowCount)await admin.query(`CREATE ROLE ${user} LOGIN PASSWORD '${password}'`);
  if(!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[db])).rowCount)await admin.query(`CREATE DATABASE ${db} OWNER stap_owner`);
  const c=owner(db);await c.connect();
  try{version=(await runMigrations(c,{appUser:user,log:m=>console.log(m.replace(/.$/,' to '+db+'.'))})).version;}finally{await c.end();}
 }
}finally{await admin.end();}
console.log(`Local PostgreSQL application and test databases are ready (schema ${version}).`);
// D-131: the demo stores of the main instance (stap_demo, stap_demo_seed). A failure here never stops STAP from
// starting: the live app does not depend on them; the demo stays closed until it works.
try{
 const {localEnv}=await import('./env.mjs');Object.assign(process.env,localEnv());
 const {ensureDemo}=await import('../../lib/demo/seed.mjs'),{controlPool}=await import('../../lib/demo/store.mjs');
 try{await ensureDemo({appUser:'stap_app'});}finally{await controlPool().end().catch(()=>{});}
}catch(e){console.error('Demo store not ready (the live app is not affected): '+e.message);}
