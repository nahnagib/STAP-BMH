// Command-line access to the V4 importer (the same preview → commit code as the Admin screen).
//   node scripts/import-v4.mjs preview <sales_targets_V4.xlsx>
//   node scripts/import-v4.mjs commit <batch id>
// Acts as the active Admin account; every commit is written to the activity log.
import fs from 'node:fs';
import path from 'node:path';
import {previewV4,commitV4} from '../lib/import-v4.mjs';
import {query,pool} from '../lib/db.mjs';
import {lydExact} from '../lib/format.mjs';
const [mode,arg]=process.argv.slice(2);
const lyd=v=>v==null?'—':lydExact(typeof v==='string'&&!v.includes('.')?BigInt(v):v);
try{
 const admin=(await query(`SELECT u.id,u.display_name FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.role='Admin' AND r.active WHERE u.active ORDER BY u.display_name LIMIT 1`)).rows[0];
 if(!admin)throw Error('Create the Admin account first.');
 const actor={...admin,role:'Admin'};
 if(mode==='preview'){
  const r=await previewV4(actor,fs.readFileSync(arg),path.basename(arg));
  console.log(JSON.stringify(r.counts,null,1));
  for(const s of ['error','warning','info']){const list=r.issues.filter(i=>i.severity===s);if(list.length)console.log(`\n${s.toUpperCase()} (${list.length})`);for(const i of list)console.log(` - ${i.sheet}${i.row?' row '+i.row:''}${i.field?' · '+i.field:''}: ${i.message}`);}
  console.log('\nChecks (preview): month | salesperson | team | manager | director | workbook | status');
  for(const c of r.checks)console.log(` ${c.ym} | ${lyd(c.salesperson)} | ${lyd(c.team)} | ${lyd(c.manager)} | ${lyd(c.director)} | ${lyd(c.workbook?.withTeam)} | ${c.status}`);
  console.log(`\nBatch ${r.id}: ${r.canCommit?'ready to commit':'has errors, cannot be committed'}.`);
 }else if(mode==='commit'){
  const r=await commitV4(actor,arg);
  console.log('Committed',r.id,JSON.stringify(r.counts));console.log('Logins created:',r.logins.map(l=>`${l.name} (${l.role})`).join(', ')||'none');
  console.log('Checks (database views): month | salesperson | team | manager | director | workbook | status');
  for(const c of r.checks)console.log(` ${c.year}-${String(c.month).padStart(2,'0')} | ${c.salesperson} | ${c.team} | ${c.manager} | ${c.director} | ${c.workbook_checks} | ${c.status}`);
 }else console.log('Usage: node scripts/import-v4.mjs preview <file.xlsx> | commit <batch id>');
}catch(e){console.error('Import failed: '+e.message);if(e.details?.checks)console.error(JSON.stringify(e.details.checks.filter(c=>c.status!=='OK'),null,1));process.exitCode=1;}
finally{await pool.end();}
