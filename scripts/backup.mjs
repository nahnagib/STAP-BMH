// npm run backup — a PostgreSQL custom-format dump (pg_dump) of the database in MIGRATION_DATABASE_URL or
// DATABASE_URL, written to BACKUP_DIR (default ./backups). Restore with pg_restore.
// Local development runs pg_dump inside the database container (BACKUP_DOCKER_CONTAINER).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {finished} from 'node:stream/promises';
export const backupDir=path.resolve(process.env.BACKUP_DIR||'backups');
export async function backup(label=process.env.STAP_TEST==='1'?'test':'main'){
 const url=new URL(process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL||'');
 if(!url.pathname||url.pathname==='/')throw Error('Set DATABASE_URL (see .env.example).');
 const db=decodeURIComponent(url.pathname.slice(1));
 fs.mkdirSync(backupDir,{recursive:true});
 const name=`STAP-${label}-${new Date().toISOString().replace(/[:.]/g,'-')}.dump`,file=path.join(backupDir,name);
 const container=process.env.BACKUP_DOCKER_CONTAINER;
 const [cmd,args,env]=container
  ?[process.env.DOCKER||'docker',['exec','-e','PGPASSWORD='+decodeURIComponent(url.password),container,'pg_dump','-U',decodeURIComponent(url.username),'-d',db,'--format=custom'],process.env]
  :['pg_dump',['--format=custom','--dbname',url.toString()],process.env];
 const output=fs.createWriteStream(file,{flags:'wx',mode:0o600});
 const child=spawn(cmd,args,{env,stdio:['ignore','pipe','pipe'],windowsHide:true});let err='';child.stdout.pipe(output);child.stderr.on('data',d=>err+=d);
 await Promise.all([finished(output),new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(Error('Database backup failed: '+(err.trim()||db))));})]);
 const head=Buffer.alloc(5),fd=fs.openSync(file,'r');try{fs.readSync(fd,head,0,5,0);}finally{fs.closeSync(fd);}
 if(head.toString()!=='PGDMP')throw Error('Backup file is not a valid PostgreSQL dump: '+file);
 return {name,file,database:db,bytes:fs.statSync(file).size};
}
// Run as a script only. Inside the Next server bundle import.meta.filename is undefined: path.resolve(undefined) threw
// on import, so every plan delete in the built app failed with HTTP 500 before anything happened (D-97).
if(import.meta.filename&&process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename))
 backup().then(x=>console.log(`Backup saved (${x.database}, ${x.bytes.toLocaleString('en')} bytes): ${x.file}`)).catch(e=>{console.error(e.message);process.exitCode=1;});
