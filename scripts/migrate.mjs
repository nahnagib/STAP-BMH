// npm run migrate — bring the database in MIGRATION_DATABASE_URL (or DATABASE_URL) to the newest schema.
// Run it with a role that may create schemas and tables. APP_DB_USER (optional) is granted the app's privileges,
// so the app itself can run with a less privileged DATABASE_URL.
import pg from 'pg';
import {runMigrations} from '../lib/migrate.mjs';
const url=process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL;
if(!url){console.error('Set MIGRATION_DATABASE_URL or DATABASE_URL (see .env.example).');process.exit(1);}
const client=new pg.Client({connectionString:url});
try{
 await client.connect();
 const r=await runMigrations(client,{appUser:process.env.APP_DB_USER||null});
 console.log(r.applied.length?`Database is at schema ${r.version} (${r.applied.length} migration${r.applied.length===1?'':'s'} applied).`:`Database is already at schema ${r.version}.`);
}catch(e){console.error(e.message);process.exitCode=1;}
finally{await client.end().catch(()=>{});}
