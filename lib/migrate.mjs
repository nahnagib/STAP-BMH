// Applies the numbered migrations (scripts/NNN-*.sql) in order, each in its own transaction, recording them in
// public.stap_migration. Works on an empty database. If appUser is given, that role gets the application's
// privileges (read/write, but never UPDATE/DELETE on the append-only logs).
import fs from 'node:fs/promises';
import path from 'node:path';
import {migrationFiles} from './migrations.mjs';
const scripts=path.resolve(import.meta.dirname,'..','scripts');
const ident=s=>{if(!/^[a-z_][a-z0-9_]*$/i.test(s))throw Error('Invalid database role name: '+s);return '"'+s+'"';};
export async function runMigrations(client,{appUser=null,log=console.log}={}){
 await client.query('CREATE TABLE IF NOT EXISTS public.stap_migration (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
 const applied=[];
 for(const {id,file} of await migrationFiles(scripts)){
  if((await client.query('SELECT 1 FROM public.stap_migration WHERE id=$1',[id])).rowCount)continue;
  await client.query('BEGIN');
  try{await client.query(await fs.readFile(path.join(scripts,file),'utf8'));await client.query('INSERT INTO public.stap_migration(id) VALUES($1)',[id]);await client.query('COMMIT');}
  catch(e){await client.query('ROLLBACK');throw Error(`Migration ${file} failed: ${e.message}`);}
  applied.push(file);log(`Applied ${file}.`);
 }
 if(appUser){
  const u=ident(appUser),db=ident((await client.query('SELECT current_database() d')).rows[0].d);
  await client.query(`GRANT CONNECT ON DATABASE ${db} TO ${u}; GRANT USAGE ON SCHEMA stap TO ${u}; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA stap TO ${u}; GRANT USAGE ON ALL SEQUENCES IN SCHEMA stap TO ${u}; GRANT SELECT ON public.stap_migration TO ${u};`);
  const appendOnly=(await client.query(`SELECT string_agg(format('stap.%I',c.relname),',') t FROM pg_trigger g JOIN pg_class c ON c.oid=g.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='stap' AND g.tgname='immutable'`)).rows[0].t;
  if(appendOnly)await client.query(`REVOKE UPDATE,DELETE,TRUNCATE ON ${appendOnly} FROM ${u}`);
 }
 const version=(await client.query('SELECT max(id) v FROM public.stap_migration')).rows[0].v;
 return {applied,version};
}
