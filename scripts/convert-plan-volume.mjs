// D-119: convert the saved split drafts (typed in value) of an open cycle to the volume plan, in a new plan version
// (lib/cycle/convert-volume.mjs). Segments with the Admin, an executive or finalised are not touched.
//   node scripts/local/with-env.mjs scripts/convert-plan-volume.mjs preview [--db stap_uat] [--cycle <id>]
//   node scripts/local/with-env.mjs scripts/convert-plan-volume.mjs commit --confirm <cycle id> [--db stap_uat]
// commit takes a backup first (pg_dump) and stops if the backup fails. Ask the business before running it on live data.
import pg from 'pg';
import crypto from 'node:crypto';
import {getCycle} from '../lib/cycle/store.mjs';
import {previewConversion,commitConversion} from '../lib/cycle/convert-volume.mjs';
import {backup} from './backup.mjs';

const args=process.argv.slice(2),mode=args[0],opt=f=>{const i=args.indexOf(f);return i<0?null:args[i+1];};
const base=new URL(process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL||'');
if(opt('--db'))base.pathname='/'+opt('--db');
const db=decodeURIComponent(base.pathname.slice(1));
const short=r=>({cycle:r.cycle,newVersion:r.newVersion??null,converted:r.converted,kept:r.kept.length,unbalancedAfter:r.unbalancedAfter,staleApprovals:r.staleApprovals,
 rows:r.rows.map(x=>`${x.name} · ${x.company} ${x.channel}: ${x.before.value} LYD → ${x.after.volume} ${x.unit} @ ${x.after.asp} = ${x.after.value} LYD`)});
const c=new pg.Client({connectionString:base.toString()});await c.connect();await c.query('SET search_path TO stap,public');
try{
 const open=(await c.query("SELECT id,planning_year FROM planning_cycle WHERE status<>'FINALIZED' AND deleted_at IS NULL ORDER BY planning_year DESC")).rows;
 const id=opt('--cycle')||opt('--confirm')||(open.length===1?open[0].id:null);
 if(!id)throw Error('Name the cycle with --cycle <id>: '+open.map(x=>`${x.planning_year} ${x.id}`).join(', '));
 const cy=await getCycle(c,id);
 if(mode==='preview'){console.log(JSON.stringify({database:db,...short(await previewConversion(c,cy))},null,1));console.log('Preview only: nothing changed.');process.exit(0);}
 if(mode!=='commit')throw Error('Use preview or commit.');
 if(opt('--confirm')!==cy.id)throw Error('Commit needs --confirm <cycle id> of the cycle shown in the preview.');
 const b=await backup(db==='stap'?'main':db);console.log('Backup: '+b.file);
 await c.query('BEGIN');
 try{
  const admin=(await c.query("SELECT u.id,u.display_name FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.role='Admin' AND r.active WHERE u.active AND NOT u.test_account ORDER BY u.display_name LIMIT 1")).rows[0];
  const actor={id:admin?.id||null,role:'Admin',display_name:admin?admin.display_name+' (volume conversion)':'Volume conversion',correlationId:crypto.randomUUID()};
  const r=await commitConversion(c,actor,await getCycle(c,id,{lock:true}));
  await c.query('COMMIT');
  console.log(JSON.stringify({database:db,done:true,...short(r)},null,1));
 }catch(e){await c.query('ROLLBACK');throw e;}
}catch(e){console.error('Convert: '+e.message);process.exitCode=1;}finally{await c.end();}
