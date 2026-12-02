// Loading the planning cycle's state from the database. Read-only helpers shared by every cycle service.
import {fail} from '../db.mjs';
import {indexTree} from '../engine/hierarchy.mjs';

// A lock means a change: refused on an archived or deleted plan (read-only, D-82) unless `any` (plan management).
export async function getCycle(db,id,{lock=false,any=false}={}){
 const c=(await db.query(`SELECT * FROM planning_cycle WHERE id::text=$1${lock?' FOR UPDATE':''}`,[String(id)])).rows[0];
 if(!c){   // D-97: a plan the Admin deleted is gone for good; whoever still had it open is told so
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id));
  if(uuid&&(await db.query("SELECT 1 FROM audit_event WHERE entity_type='planning_cycle' AND entity_id=$1 AND action='PLAN_DELETED' LIMIT 1",[String(id)])).rowCount)fail('This plan was deleted by the Admin.',410,{code:'PLAN_DELETED'});
  fail('Planning cycle not found.',404);
 }
 if(lock&&!any){if(c.deleted_at)fail('This plan is deleted.',409);if(c.archived_at)fail('This plan is archived: it is read-only.',409);}
 return c;
}
// The company-channel cells, with codes and units.
export async function loadCells(db){
 return (await db.query(`SELECT cc.id,cc.company_id,cc.segment_id,cc.unit_code,cc.active,c.code company_code,c.name company_name,s.code segment_code
  FROM company_channel cc JOIN company c ON c.id=cc.company_id JOIN segment s ON s.id=cc.segment_id ORDER BY c.code,s.code`)).rows;
}
export const cellOf=(cells,companyId,segmentId)=>cells.find(c=>c.company_id===companyId&&c.segment_id===segmentId)||null;
// The cycle's hierarchy and workforce: {nodes, ix, members: Map(id → member)}.
export async function loadTree(db,cycleId){
 const nodes=(await db.query('SELECT * FROM org_node WHERE cycle_id=$1 AND is_active ORDER BY sort_order,name',[cycleId])).rows;
 // Soft-removed people (status REMOVED) are outside the hierarchy until restored; workforce planning lists them separately.
 const members=new Map((await db.query("SELECT * FROM workforce_member WHERE cycle_id=$1 AND status NOT IN ('CANCELLED','REMOVED')",[cycleId])).rows.map(m=>[m.id,m]));
 // open "act as" periods (D-73), only while the level's own slot is still empty
 const acting=new Map((await db.query('SELECT a.* FROM acting_assignment a JOIN org_node n ON n.id=a.org_node_id WHERE a.cycle_id=$1 AND a.ended_at IS NULL AND n.responsible_employee_key IS NULL',[cycleId])).rows.map(r=>[r.org_node_id,r]));
 return {nodes,ix:indexTree(nodes),members,acting};
}
export const employeeNames=async db=>new Map((await db.query('SELECT key,name FROM employee')).rows.map(r=>[r.key,r.name]));
