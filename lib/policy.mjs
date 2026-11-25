// Roles of the 2026 organisation and the checks every route uses. Scope per role is in segment-scope.mjs.
import {fail} from './db.mjs';
export const ROLES=['Admin','Director','Sales Manager','Team Leader','Salesperson','CCO','CFO','CEO'];
export const SCOPED_ROLES=['Director','Sales Manager','Team Leader','Salesperson'];   // tied to an employee and an org scope
export const GROUP_ROLES=['CCO','CFO','CEO'];                           // final approval chain after the Admin
export const requireAdmin=a=>{if(a.role!=='Admin')fail('Admin permission is required.',403);};
export const requireRole=(a,...roles)=>{if(!roles.includes(a.role))fail(`This needs the ${roles.join(' or ')} role.`,403);};
export function checkVersion(record,version){if(version===undefined||String(record.row_version)!==String(version))fail('This record changed since you opened it. Reload before saving.',409,{currentVersion:record.row_version});}
