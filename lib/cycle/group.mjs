// REVIEWS_CCO Part 8.2 (and Part 6, Home for the Admin and the executives): the group target top-down in three rows
// of three boxes — BMH Group | B2B | B2C, Majaal | Majaal B2B | Majaal B2C, Tika | Tika B2B | Tika B2C. Each box: the
// target value (the Admin's reference, Σ for a total), the target volume per unit (never added across different
// units, CLAUDE.md rule 5: a total lists one line per unit), target vs last year (Closed) and vs forecast (prognosis),
// both Σ-weighted (Σ target ÷ Σ reference − 1, never an average of percentages), and where it stands. Figures come from
// the segment rows (segments.segmentsOverview → tileState, the engine's numbers); nothing is computed in the page.
import {query} from '../db.mjs';
import {D,fixed,sum} from '../engine/decimal.mjs';
import {variance} from '../engine/calc.mjs';
import {getCycle} from './store.mjs';
import {segmentsOverview} from './segments.mjs';

const s6=x=>x===null||x===undefined?null:fixed(x,6);
const tot=xs=>xs.some(x=>x===null||x===undefined)||!xs.length?null:sum(xs.map(x=>D(String(x))));
// One box from its segment rows. `who` = the viewer's role (the CCO's "Ready for you").
export function boxOf(label,rows){
 const value=tot(rows.map(r=>r.target)),ly=tot(rows.map(r=>r.lastYear)),fc=tot(rows.map(r=>r.forecast));
 const units=new Map();for(const r of rows){if(r.targetVolume===null||r.targetVolume===undefined)continue;units.set(r.unit,[...(units.get(r.unit)||[]),r.targetVolume]);}
 const volumes=[...units].map(([unit,v])=>({unit,volume:s6(sum(v.map(x=>D(String(x)))))}));
 const keys=rows.map(r=>r.status);
 let status=null;
 if(rows.length===1)status={key:keys[0],n:keys[0]==='BEING_SPLIT'?rows[0].problemCount??0:null};
 else if(new Set(keys).size===1)status={key:keys[0],n:keys[0]==='BEING_SPLIT'?rows.reduce((a,r)=>a+(r.problemCount??0),0):null};
 else{const parts={};for(const k of keys)parts[k]=(parts[k]||0)+1;status={key:'MIXED',parts};}
 return {label,cells:rows.map(r=>r.cell),value:s6(value),volumes,lastYear:s6(ly),forecast:s6(fc),vsLastYear:s6(variance(value,ly).pct),vsForecast:s6(variance(value,fc).pct),status};
}
// The 3 × 3 grid from the segment rows: [{key, total, parts:[…]}]; companies and channels in a fixed order.
export function groupRows(segments){
 const companies=[...new Set(segments.map(s=>s.company))].sort((a,b)=>(a==='MAJAAL'?-1:b==='MAJAAL'?1:a.localeCompare(b)));
 const channels=[...new Set(segments.map(s=>s.channel))].sort();
 const rows=[{key:'GROUP',total:boxOf({group:true},segments),parts:channels.map(ch=>boxOf({channel:ch},segments.filter(s=>s.channel===ch)))}];
 for(const co of companies)rows.push({key:co,total:boxOf({company:co},segments.filter(s=>s.company===co)),parts:channels.map(ch=>boxOf({company:co,channel:ch},segments.filter(s=>s.company===co&&s.channel===ch))).filter(b=>b.cells.length)});
 return rows;
}
// GET /cycles/:id/group — Home of the CCO (and the Admin / read-only executives).
export async function groupOverview(actor,id){
 const c=await getCycle({query},id),o=await segmentsOverview(actor,id);
 const waiting=actor.role==='CCO'?o.segments.filter(s=>s.status==='PENDING_CCO').length:actor.role==='Admin'?o.segments.filter(s=>s.status==='AT_ADMIN').length:null;
 return {cycle:{id:c.id,name:c.name,year:c.planning_year,status:c.status,currency:c.config.currency},rows:groupRows(o.segments),waiting,segments:o.segments.map(s=>({cell:s.cell,company:s.company,channel:s.channel,status:s.status}))};
}
