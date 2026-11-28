// Daily sales history (lib/daily-history.mjs) from the command line. Acts as the active Admin account; every commit
// and rollback is in the audit trail. The workbook stays outside git (data/imports/ is git-ignored).
//   npm run import:daily -- preview  <file.xlsx> [--keep-partial-month] [--out <comparison.json>]
//   npm run import:daily -- commit   <file.xlsx> [--keep-partial-month]
//   npm run import:daily -- rollback <batch id>
//   npm run import:daily -- report   <file.xlsx> <IMPORT_REPORT.md>   (after commit: reconciliation from the database)
// Locally prefix with the local environment: node scripts/local/with-env.mjs scripts/import-daily.mjs …
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseDailyWorkbook,previewDaily,commitDaily,rollbackDaily,comparisonSummary} from '../lib/daily-history.mjs';
import {query,pool,transaction} from '../lib/db.mjs';
import {importReport} from '../lib/daily-report.mjs';
const args=process.argv.slice(2),flag=f=>args.includes(f),opt=f=>{const i=args.indexOf(f);return i<0?null:args[i+1];};
const [mode,arg,arg2]=args.filter((a,i)=>!a.startsWith('--')&&!(i>0&&args[i-1]==='--out'));
const archivePartialMonth=!flag('--keep-partial-month');
try{
 const admin=(await query(`SELECT u.id,u.display_name FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.role='Admin' AND r.active WHERE u.active ORDER BY u.display_name LIMIT 1`)).rows[0];
 if(!admin)throw Error('Create the Admin account first.');
 const actor={...admin,role:'Admin'};
 const load=f=>{const buf=fs.readFileSync(f);return {buf,sha:crypto.createHash('sha256').update(buf).digest('hex')};};
 if(mode==='preview'){
  const {buf}=load(arg),parsed=await parseDailyWorkbook(buf);
  const p=await previewDaily({query},parsed,{archivePartialMonth}),s=comparisonSummary(p);
  console.log(JSON.stringify({counts:p.clean.counts,firstDate:p.firstDate,lastDate:p.lastDate,partialLastMonth:p.partialLast,matched:p.match.matched.length,unmatched:p.match.unmatched,
   renames:p.match.matched.filter(m=>m.rename).map(m=>`${m.currentName} → ${m.rename}`),noTeam:p.noTeam,multiTeamMonths:p.multiTeam.length,comparison:s.byStatus,errors:p.clean.errors.slice(0,20),canCommit:p.canCommit},null,1));
  if(opt('--out'))fs.writeFileSync(opt('--out'),JSON.stringify({summary:s,comparison:p.comparison,unassignedArchived:p.unassignedArchived},null,1));
 }else if(mode==='commit'){
  const {buf,sha}=load(arg),parsed=await parseDailyWorkbook(buf);
  const r=await transaction(db=>commitDaily(db,actor,parsed,{fileName:path.basename(arg),fileSha256:sha,archivePartialMonth}));
  console.log(`Committed batch ${r.batch}: ${r.days} daily rows, ${r.derivedMonths} monthly rows derived, ${r.archivedMonthRows} monthly rows archived (+${r.archivedTeamRows} team rows), ${r.renamed.length} names normalised.`);
 }else if(mode==='rollback'){
  const r=await transaction(db=>rollbackDaily(db,actor,arg));
  console.log(`Rolled back ${r.batch}: removed ${r.removedDays} daily and ${r.removedMonths} derived monthly rows; restored ${r.restoredMonthRows} monthly and ${r.restoredTeamRows} team rows.`);
 }else if(mode==='report'){
  const {buf}=load(arg),parsed=await parseDailyWorkbook(buf);
  fs.writeFileSync(arg2,await importReport({query},parsed));console.log('Report written to',arg2);
 }else console.log('Usage: import-daily preview <file> | commit <file> | rollback <batch id> | report <file> <out.md>');
}catch(e){console.error('Daily import failed: '+e.message);process.exitCode=1;}
finally{await pool.end();}
