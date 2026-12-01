import pg from 'pg';
import {databaseUrl} from './config.mjs';
pg.types.setTypeParser(1082,value=>value);
const key=Symbol.for('stap.pool.'+databaseUrl.split('/').at(-1));
export const pool=globalThis[key]||(globalThis[key]=new pg.Pool({connectionString:databaseUrl,max:8,options:'-c search_path=stap,public -c statement_timeout=15000 -c lock_timeout=5000',idleTimeoutMillis:30000,allowExitOnIdle:true}));
export const query=(text,values=[])=>pool.query(text,values);
export async function transaction(fn){const db=await pool.connect();try{await db.query('BEGIN');const result=await fn(db);await db.query('COMMIT');return result;}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
export {AppError,fail} from './errors.mjs';
