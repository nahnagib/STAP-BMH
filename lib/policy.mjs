// Roles of the 2026 organisation and the checks every route uses. Scope per role is in segment-scope.mjs.
import {fail} from './db.mjs';
export const ROLES=['Admin','Director','Sales Manager','Team Leader','Salesperson','CCO','CFO','CEO'];
export const SCOPED_ROLES=['Director','Sales Manager','Team Leader','Salesperson'];   // tied to an employee and an org scope
export const GROUP_ROLES=['CCO','CFO','CEO'];                           // final approval chain after the Admin
export const requireAdmin=a=>{if(a.role!=='Admin')fail('Admin permission is required.',403);};
// D-154: teams, people and Reports to are changed by the Admin only — every other role gets 403 with this code, whatever
// the screen sends (Directors and managers see their people read-only and ask the Admin)
export const STRUCTURE_ADMIN_ONLY='STRUCTURE_ADMIN_ONLY';
export const requireStructureAdmin=a=>{if(a.role!=='Admin')fail('Teams and people are managed by the Admin. Ask the Admin to change this.',403,{code:STRUCTURE_ADMIN_ONLY});};
export const requireRole=(a,...roles)=>{if(!roles.includes(a.role))fail(`This needs the ${roles.join(' or ')} role.`,403);};
export function checkVersion(record,version){if(version===undefined||String(record.row_version)!==String(version))fail('This record changed since you opened it. Reload before saving.',409,{currentVersion:record.row_version});}
