// npm run migrate:down -- <NNN> — reverts ONE migration with its scripts/down/NNN-*.down.sql, in a transaction, and
// removes it from public.stap_migration. Only the newest applied migration can be reverted. Take a backup first
// (npm run backup). Locally: node scripts/local/with-env.mjs scripts/migrate-down.mjs <NNN>
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
const id=process.argv[2];
if(!/^\d{3}$/.test(id||'')){console.error('Usage: migrate-down <NNN> (the newest applied migration).');process.exit(2);}
const url=process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL;
if(!url){console.error('Set MIGRATION_DATABASE_URL or DATABASE_URL.');process.exit(1);}
const dir=path.resolve(import.meta.dirname,'down');
const file=(await fs.readdir(dir).catch(()=>[])).find(f=>f.startsWith(id+'-')&&f.endsWith('.down.sql'));
if(!file){console.error(`No down script for migration ${id} (only migrations from 016 on have one).`);process.exit(1);}
const c=new pg.Client({connectionString:url});await c.connect();
try{
 const newest=(await c.query('SELECT max(id) v FROM public.stap_migration')).rows[0].v;
 if(newest!==id)throw Error(`Migration ${id} is not the newest applied one (${newest}). Revert ${newest} first.`);
 await c.query('BEGIN');
 await c.query(await fs.readFile(path.join(dir,file),'utf8'));
 await c.query('DELETE FROM public.stap_migration WHERE id=$1',[id]);
 await c.query('COMMIT');console.log(`Reverted migration ${id}.`);
}catch(e){await c.query('ROLLBACK').catch(()=>{});console.error(e.message);process.exitCode=1;}
finally{await c.end();}
