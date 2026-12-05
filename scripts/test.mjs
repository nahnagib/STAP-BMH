// npm test — runs tests/*.test.mjs against a TEST database only (it is emptied by the tests).
// Uses TEST_DATABASE_URL if set (a role that owns the test schema); otherwise this machine's local test database.
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
let env;
if(process.env.TEST_DATABASE_URL)env={...process.env,DATABASE_URL:process.env.TEST_DATABASE_URL,MIGRATION_DATABASE_URL:process.env.TEST_DATABASE_URL,SESSION_SECRET:process.env.SESSION_SECRET||'test-secret-'+'x'.repeat(32),PORT:'4311',HOST:'127.0.0.1',STAP_TEST:'1'};
else{const {localEnv}=await import('./local/env.mjs');env={...process.env,...localEnv({test:true})};}
if(!/test/i.test(new URL(env.DATABASE_URL).pathname))throw Error('Refusing to run tests: the database name must contain "test".');
// The safety backups the tests trigger (a plan delete backs up first, D-82) go to a temporary folder removed after the
// run — they are dumps of the emptied test database and filled the disk when kept in the real backups folder.
env.BACKUP_DIR=await fs.mkdtemp(path.join((await import('node:os')).tmpdir(),'stap-test-backups-'));
// Files share the test database, so they run one after another.
const only=process.argv.slice(2);   // npm test -- <name> runs only the test files whose name contains <name>
const files=(await fs.readdir(path.join(root,'tests'))).filter(x=>x.endsWith('.test.mjs')&&(!only.length||only.some(o=>x.includes(o)))).map(x=>path.join(root,'tests',x));
const child=spawn(process.execPath,['--test','--test-concurrency=1',...files],{cwd:root,env,stdio:'inherit',windowsHide:true});child.on('exit',async code=>{process.exitCode=code||0;await fs.rm(env.BACKUP_DIR,{recursive:true,force:true}).catch(()=>{});});
