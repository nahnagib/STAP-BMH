// Builds the demo seed database (D-131, D-132): a fresh database migrated like the live one, then filled from the
// fixture (lib/demo/fixture.mjs) through the real code. Deterministic: the same fixture and schema give the same seed;
// seed_version changes when either changes, and sandboxes of an older seed are retired by the cleanup job.
import crypto from 'node:crypto';
import pg from 'pg';
import path from 'node:path';
import {withDb} from '../db.mjs';
import {runMigrations} from '../migrate.mjs';
import {expectedSchema} from '../migrations.mjs';
import {demoUrls,controlPool,ensureControl,seedInfo,cleanupSandboxes} from './store.mjs';

const ident=s=>'"'+s.replace(/"/g,'')+'"';
const SEED_CODE=4;   // bump when the loader changes what it writes
export async function seedVersionOf(fixture){return crypto.createHash('sha256').update(JSON.stringify({fixture,code:SEED_CODE})).digest('hex').slice(0,16);}
async function loadFixture(fixture){const {loadDemoFixture}=await import('./fixture.mjs');return loadDemoFixture(fixture);}
export async function readFixture(){const {readDemoFixture}=await import('./fixture.mjs');return readDemoFixture();}

export async function buildSeed({appUser,fixture,log=()=>{}}){
 const u=demoUrls(),scripts=path.resolve(import.meta.dirname,'..','..','scripts');
 const admin=new pg.Client({connectionString:u.owner('postgres')});await admin.connect();
 try{await admin.query(`DROP DATABASE IF EXISTS ${ident(u.seedName)} WITH (FORCE)`);await admin.query(`CREATE DATABASE ${ident(u.seedName)}`);}finally{await admin.end();}
 const m=new pg.Client({connectionString:u.owner(u.seedName)});await m.connect();
 let schema;try{schema=(await runMigrations(m,{appUser,log:()=>{}})).version;}finally{await m.end();}
 // Filled as the owner (locked history years need SET LOCAL stap.history_write, like an import does).
 const pool=new pg.Pool({connectionString:u.owner(u.seedName),max:2,options:'-c search_path=stap,public'});
 let result;
 try{result=await withDb({pool,demo:{database:u.seedName,seeding:true}},()=>loadFixture(fixture));}finally{await pool.end();}
 const version=await seedVersionOf(fixture);
 await controlPool().query(`INSERT INTO demo_seed_info(id,schema_version,seed_version,cycle_id,built_at) VALUES(1,$1,$2,$3,now())
  ON CONFLICT(id) DO UPDATE SET schema_version=excluded.schema_version,seed_version=excluded.seed_version,cycle_id=excluded.cycle_id,built_at=now()`,[schema,version,result?.cycleId||null]);
 log(`Demo seed ${u.seedName} built (schema ${schema}, seed ${version}).`);
 if(schema!==await expectedSchema(scripts))throw Error('The demo seed did not reach the expected schema.');
 return {schema,version,...result};
}
// Start STAP / demo:setup: the control database, then the seed only if it is missing or out of date.
export async function ensureDemo({appUser,force=false,log=console.log}={}){
 await ensureControl({appUser});
 const fixture=await readFixture(),version=await seedVersionOf(fixture),info=await seedInfo();
 const scripts=path.resolve(import.meta.dirname,'..','..','scripts'),schema=await expectedSchema(scripts);
 let built=null;
 if(force||!info||info.seed_version!==version||info.schema_version!==schema)built=await buildSeed({appUser,fixture,log});
 else log(`Demo seed is up to date (schema ${info.schema_version}, seed ${info.seed_version}).`);
 const c=await cleanupSandboxes();if(c.deleted)log(`Demo sandboxes removed: ${c.deleted}.`);
 return {built:!!built,...(built||{})};
}
