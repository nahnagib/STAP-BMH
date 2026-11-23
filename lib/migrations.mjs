import fs from 'node:fs/promises';
import path from 'node:path';
// Migrations are the numbered NNN-name.sql files in scripts/, applied in order. The highest id is the
// schema version this code expects; /api/health reports what the database actually has.
// The server bundle passes the scripts folder explicitly, because import.meta paths change once Next bundles the code.
const scriptsDir=import.meta.dirname?path.resolve(import.meta.dirname,'..','scripts'):null;
export async function migrationFiles(dir=scriptsDir){
 return (await fs.readdir(dir)).filter(f=>/^\d{3}-.+\.sql$/.test(f)).sort().map(file=>({id:file.slice(0,3),file}));
}
export async function expectedSchema(dir){return (await migrationFiles(dir)).at(-1)?.id||null;}
