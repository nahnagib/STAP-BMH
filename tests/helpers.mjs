// Test helpers. Tests run with STAP_TEST=1 against a test database only (scripts/test.mjs).
import pg from 'pg';
import {query} from '../lib/db.mjs';
if(process.env.STAP_TEST!=='1')throw Error('Tests must run with STAP_TEST=1 (npm test).');
// Empty the test database. The app's role may not delete the append-only timeline, so this uses the database
// owner (MIGRATION_DATABASE_URL) and TRUNCATE. The activity and audit logs are kept.
const TABLES=['plan_revision','plan_decision','plan_seat_line','plan_assignment','plan_node','plan','forecast_line','forecast_run',
 'actual_salesperson_month','actual_team_unassigned_month','actual_segment_month','target_line','turnover_event','seat','team_leader',
 'manager_scope_rule','director_scope','employee_rank','import_check_result','import_row_issue','import_batch',
 'app_session','local_credential','login_throttle','idempotency_record','notification_outbox','role_assignment','app_user','employee','sales_team'];
export async function resetTestDb(){
 const url=process.env.MIGRATION_DATABASE_URL||process.env.DATABASE_URL;
 if(!/test/i.test(new URL(url).pathname))throw Error('Refusing to empty a database whose name does not contain "test".');
 const c=new pg.Client({connectionString:url});await c.connect();
 try{
  const existing=(await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='stap' AND table_name=ANY($1)",[TABLES])).rows.map(r=>r.table_name);
  await c.query(`TRUNCATE ${existing.map(t=>'stap.'+t).join(',')} RESTART IDENTITY CASCADE`);
  // D-147: employees are kept between tests (the fixture import updates them); their Reports-to structure is not
  if((await c.query("SELECT 1 FROM information_schema.columns WHERE table_schema='stap' AND table_name='employee' AND column_name='structure_updated_at'")).rowCount)
   await c.query('UPDATE stap.employee SET reports_to_key=NULL,role_title=NULL,is_seller=NULL,team_label=NULL,structure_company=NULL,structure_segment=NULL,structure_updated_at=NULL WHERE structure_updated_at IS NOT NULL OR reports_to_key IS NOT NULL');
 }finally{await c.end();}
}
export async function makeAdmin(name='Test Admin'){
 const u=(await query("INSERT INTO app_user(external_code,display_name,email) VALUES($1,$2,$3) RETURNING id",['T-'+Math.random().toString(36).slice(2),name,'admin-'+Date.now()+'@test.local'])).rows[0];
 await query("INSERT INTO role_assignment(user_id,role) VALUES($1,'Admin')",[u.id]);
 return {id:u.id,display_name:name,role:'Admin'};
}
