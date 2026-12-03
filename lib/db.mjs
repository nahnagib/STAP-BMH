import pg from 'pg';
import {AsyncLocalStorage} from 'node:async_hooks';
import {databaseUrl} from './config.mjs';
pg.types.setTypeParser(1082,value=>value);
const key=Symbol.for('stap.pool.'+databaseUrl.split('/').at(-1));
export const pool=globalThis[key]||(globalThis[key]=new pg.Pool({connectionString:databaseUrl,max:8,options:'-c search_path=stap,public -c statement_timeout=15000 -c lock_timeout=5000',idleTimeoutMillis:30000,allowExitOnIdle:true}));
// Demo mode (DEMO_PROMPT Part 1, D-131): a demo request runs inside withDb({pool,demo}) and every query/transaction of
// the same code goes to that visitor's own sandbox database. The store is chosen on the server from the demo session
// (lib/demo/api.mjs), never from anything the browser sends. Outside withDb nothing changes: the live pool.
const store=globalThis[Symbol.for('stap.dbstore')]||(globalThis[Symbol.for('stap.dbstore')]=new AsyncLocalStorage());
export const withDb=(context,fn)=>store.run(context,fn);
export const demoContext=()=>store.getStore()?.demo||null;
// A name for the database a request works on (caches keyed by plan id must not mix two sandboxes or demo and live).
export const dbKey=()=>store.getStore()?.demo?.database||'live';
const current=()=>{const s=store.getStore();if(s&&!s.pool)throw Error('Demo request without a sandbox database.');return s?.pool||pool;};
export const query=(text,values=[])=>current().query(text,values);
export async function transaction(fn){const db=await current().connect();try{await db.query('BEGIN');const result=await fn(db);await db.query('COMMIT');return result;}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
export {AppError,fail} from './errors.mjs';
