// HTTP routes of the planning cycle: /api/cycles/... Dispatched from lib/api.mjs#handle (same session, CSRF,
// envelope and error mapping). Every handler checks role and organisational scope itself.
import {query,fail} from '../db.mjs';
import * as cycle from './cycle.mjs';
import * as forecasts from './forecasts.mjs';
import {getCycle,loadTree,loadCells} from './store.mjs';
import {visibleNodes,seesAll} from './access.mjs';

async function summary(actor,id){
 const c=await getCycle({query},id),ctx=await loadTree({query},c.id),cells=await loadCells({query});
 const cut=await cycle.effectiveCutoff({query},c);
 const nodes=visibleNodes(actor,ctx);
 return {cycle:{id:c.id,planningYear:c.planning_year,status:c.status,version:c.row_version,currentVersion:c.current_version,configVersion:c.config_version,
   historicalCutoff:String(c.historical_cutoff_date),effectiveCutoff:c.effective_data_cutoff_date?String(c.effective_data_cutoff_date):cut.date,provisional:cut.provisional,
   provisionalAcceptedAt:c.provisional_accepted_at,launchedAt:c.launched_at,approvedAt:c.approved_at,lockedAt:c.locked_at,
   config:seesAll(actor)||actor.role==='Director'?c.config:{currency:c.config.currency,moneyDecimals:c.config.moneyDecimals,volumeDecimals:c.config.volumeDecimals}},
  cells:cells.map(x=>({id:x.id,company:x.company_code,companyId:x.company_id,channel:x.segment_code,channelId:x.segment_id,unit:x.unit_code,active:x.active})),
  org:nodes.map(n=>({id:n.id,parent:n.parent_id,type:n.node_type,name:n.name,channelId:n.segment_id,companyId:n.company_id,responsible:n.responsible_employee_key,team:n.team_key,member:n.workforce_member_id}))};
}

// Returns a result object, or undefined when the route is not a cycle route.
export async function cycleRoutes(actor,parts,method,url,readBody){
 if(parts[0]!=='cycles')return undefined;
 const [,id,action,...rest]=parts;
 if(!id&&method==='GET')return cycle.listCycles(actor);
 if(!id&&method==='POST')return cycle.createCycle(actor,await readBody());
 if(id&&!action&&method==='GET')return summary(actor,id);
 if(action==='forecasts'){
  if(method==='POST'&&rest[0]==='run')return forecasts.recalculate(actor,id,await readBody());
  if(method==='GET'&&rest.length<=1)return forecasts.readForecasts(actor,id,rest[0]||null);
 }
 if(method==='POST'){
  const f={config:cycle.updateConfig,'begin-setup':cycle.beginSetup}[action];
  if(f&&!rest.length)return f(actor,id,await readBody());
 }
 fail('Route not found.',404);
}
