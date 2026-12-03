// Sales_Monthly + People import for the top-down prognosis (lib/prognosis-source.mjs, D-105…D-111) from the command
// line. Acts as the active Admin account; every commit and rollback is in the audit trail. The workbook stays outside
// git (data/imports/ is git-ignored; the golden fixture lives in docs/specs/fixtures/).
//   npm run import:prognosis -- preview  <file.xlsx> [--cycle <planning year>]
//   npm run import:prognosis -- commit   <file.xlsx>
//   npm run import:prognosis -- rollback <batch id>
// Locally: npm run local:import-prognosis -- … (test instance: see DEPLOY / PROGRESS for the UAT environment).
// After a commit the Admin recalculates the forecast (Forecast → Recalculate): the run reads the batch in force.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseSourceWorkbook,previewSource,commitSource,rollbackSource} from '../lib/prognosis-source.mjs';
import {query,pool,transaction} from '../lib/db.mjs';
const args=process.argv.slice(2),opt=f=>{const i=args.indexOf(f);return i<0?null:args[i+1];};
const [mode,arg]=args.filter((a,i)=>!a.startsWith('--')&&!(i>0&&args[i-1].startsWith('--')));
try{
 const admin=(await query(`SELECT u.id,u.display_name FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.role='Admin' AND r.active WHERE u.active ORDER BY u.display_name LIMIT 1`)).rows[0];
 if(!admin)throw Error('Create the Admin account first.');
 const actor={...admin,role:'Admin'};
 const load=f=>{const buf=fs.readFileSync(f);return {buf,sha:crypto.createHash('sha256').update(buf).digest('hex')};};
 if(mode==='preview'){
  const year=Number(opt('--cycle')||0),cycle=year?(await query('SELECT id FROM planning_cycle WHERE planning_year=$1 AND deleted_at IS NULL',[year])).rows[0]?.id:null;
  const p=await previewSource({query},await parseSourceWorkbook(load(arg).buf),{cycleId:cycle||null});
  console.log(JSON.stringify({counts:p.counts,years:p.years,unmappedTeams:p.unmapped,unknownSalespersonKeys:p.unknownKeys,people:p.people,errors:p.errors.slice(0,20),canCommit:p.canCommit},null,1));
 }else if(mode==='commit'){
  const {buf,sha}=load(arg);
  const r=await transaction(async db=>commitSource(db,actor,await parseSourceWorkbook(buf),{fileName:path.basename(arg),fileSha256:sha}));
  console.log(`Committed batch ${r.batch}: ${r.rows} rows (${r.inScope} B2B/B2C), ${r.people} people, ${r.unmapped} team(s) outside B2B/B2C. Recalculate the forecast to use it.`);
 }else if(mode==='rollback'){
  const r=await transaction(db=>rollbackSource(db,actor,arg));
  console.log(`Rolled back ${r.batch}. The next forecast run reads the monthly actuals again (or an earlier batch, once re-imported).`);
 }else console.log('Usage: import-prognosis preview <file> [--cycle <year>] | commit <file> | rollback <batch id>');
}catch(e){console.error('Sales_Monthly import failed: '+e.message);process.exitCode=1;}
finally{await pool.end();}
