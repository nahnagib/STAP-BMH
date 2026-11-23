// Local development only: the environment variables for STAP on this machine, built from runtime.json in the
// local data folder (STAP_DATA_DIR, set by the launcher; default ~/.stap). A server deployment does not use
// this file — it sets the variables itself (see .env.example and DEPLOY.md).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
// No fallback: a missing STAP_DATA_DIR once created a second runtime.json with new passwords in ~/.stap.
if(!process.env.STAP_DATA_DIR)throw Error('STAP_DATA_DIR is not set. Put STAP_DATA_DIR=%LOCALAPPDATA%\BMH\STAP (expanded) in .env, and run node with --env-file=.env (npm scripts do).');
export const dataDir=process.env.STAP_DATA_DIR;
export const DB_PORT=55464;
// Creates runtime.json with random secrets on first use; never overwrites it.
export function readRuntime(){
 fs.mkdirSync(dataDir,{recursive:true});for(const d of ['backups','logs'])fs.mkdirSync(path.join(dataDir,d),{recursive:true});
 const file=path.join(dataDir,'runtime.json');
 if(!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify({installationId:crypto.randomUUID(),ownerPassword:crypto.randomBytes(32).toString('hex'),appPassword:crypto.randomBytes(32).toString('hex'),testPassword:crypto.randomBytes(32).toString('hex'),sessionSecret:crypto.randomBytes(48).toString('hex')},null,2),{mode:0o600});
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
const url=(user,password,db)=>`postgresql://${user}:${encodeURIComponent(password)}@127.0.0.1:${DB_PORT}/${db}`;
export function localEnv({test=false}={}){
 const r=readRuntime();
 return {
  DATABASE_URL:test?url('stap_test_app',r.testPassword,'stap_test'):url('stap_app',r.appPassword,'stap'),
  MIGRATION_DATABASE_URL:url('stap_owner',r.ownerPassword,test?'stap_test':'stap'),
  SESSION_SECRET:r.sessionSecret,INSTALLATION_ID:r.installationId,
  PORT:test?'4311':(process.env.PORT||'4310'),HOST:'127.0.0.1',
  BACKUP_DIR:path.join(dataDir,'backups'),BACKUP_DOCKER_CONTAINER:'bmh-stap-local-db-1',
  STAP_PID_FILE:path.join(dataDir,test?'processes-test.json':'processes.json'),STAP_TEST:test?'1':'0',NEXT_TELEMETRY_DISABLED:'1',
 };
}
export const ownerUrl=db=>url('stap_owner',readRuntime().ownerPassword,db);
