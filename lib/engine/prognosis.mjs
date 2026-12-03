// Top-down Closing / Prognosis engine (forecastMethod TOP_DOWN_TREND_2027, D-105…D-111). Pure and deterministic.
// Replaces §11 (lookback × Dec index) and §12 (Category A/B/C) for cycles that use it:
//   Cell (company-segment, B2B/B2C only, segment of a sale = segment of its team — D-105):
//     Closed(c) = Σ Jan–Nov of the closed year + avg(Dec of the two years before)            (D-106)
//     Δ25 = S25 − S24, Δ26 = Closed − S25; healthy (Δ25 > 0 and Δ26 > 0) → P = Closed + Δ26 + (Δ26 − Δ25),
//     otherwise P = Closed + Δ26 + (Δ26 + Δ25); P < 0 → 0 (flag); g = P ÷ Closed − 1               (D-107)
//   Person (top-down, equal share of the cell gap):                                              (D-108)
//     own Closed = own Jan–Nov (any team) + Dec rule by joining group; share = (Closed(c) − Σ own) ÷ n
//     Closed(p) = own + share; P(p) = Closed(p) × (1 + g)
//   ASP / Volume: ASP27(p) = own ASP Jan–Nov × (1 + uplift); Vol27 = P ÷ ASP27; parents Σ-weighted (D-111)
// Money is exact (lib/engine/decimal.mjs); missing data is null with a flag, never 0.
import {D,add,sub,mul,div,sum,round,fixed,ONE,cmp} from './decimal.mjs';

export const METHOD='TOP_DOWN_TREND_2027';
export const SEGMENTS=Object.freeze(['B2B','B2C']);
const ZERO=D('0'),TWO=D('2'),N=n=>D(BigInt(n));
const s6=x=>fixed(x,6);
export const JOIN={EARLY:'JOINED_EARLY',PREVIOUS:'JOINED_PREVIOUS',NEW:'JOINED_NEW'};

// Joining group from the joining date (D-108): on/before 1 Dec of Y−3 → EARLY (Dec Y−3 and Dec Y−2 in employment),
// on/before 1 Dec of Y−2 → PREVIOUS, later (or unknown) → NEW.
export function joiningGroup(joining,year){
 if(!joining)return JOIN.NEW;
 if(joining<=`${year-3}-12-01`)return JOIN.EARLY;
 if(joining<=`${year-2}-12-01`)return JOIN.PREVIOUS;
 return JOIN.NEW;
}
// Healthy / not-healthy trend rule on one cell (D-107). Returns {d25, d26, healthy, prognosis, growth, flags}.
export function trendPrognosis({s24,s25,closed}){
 const flags=[];
 if(s24===null||s25===null||closed===null)return {d25:null,d26:null,healthy:null,prognosis:null,growth:null,formula:null,flags:['MISSING_HISTORY']};
 const d25=sub(s25,s24),d26=sub(closed,s25),healthy=d25>0n&&d26>0n;
 let p=healthy?add(add(closed,d26),sub(d26,d25)):add(add(closed,d26),add(d26,d25));
 if(p<0n){p=ZERO;flags.push('NEGATIVE_PROGNOSIS_ZEROED');}
 const growth=closed===0n?null:sub(div(p,closed),ONE);
 if(closed===0n)flags.push('CLOSED_ZERO');
 return {d25,d26,healthy,prognosis:p,growth,formula:healthy?'HEALTHY':'NOT_HEALTHY',flags};
}
// Rounds each item's field to 6 dp and puts the residual (target − Σ rounded) on the largest item (D-11), so
// Σ items = target exactly at storage precision.
function settle(items,field,target){
 if(!items.length||target===null||items.some(x=>x[field]===null))return;
 for(const x of items)x[field]=round(x[field],6);
 const rest=sub(round(target,6),sum(items.map(x=>x[field])));
 if(rest===0n)return;
 let big=items[0];for(const x of items)if(cmp(x[field],big[field])>0)big=x;
 big[field]=add(big[field],rest);
}

// rows: [{year, month, company, segment, employeeKey|null, value, volume|null}] — decimals; company / segment are codes.
// cells: [{id, company, segment, unit}] — the B2B/B2C cells to calculate.
// people: [{id, employeeKey|null, cell (id), joining (YYYY-MM-DD|null), planned (bool)}].
// opts: {year (planning year), uplift (decimal), closedDecember 'PROJECTED'|'ACTUAL'}.
export function topDownPrognosis({rows,cells,people,year,uplift=D('0.10'),closedDecember='PROJECTED'}){
 const Y1=year-1,Y2=year-2,Y3=year-3,actualDec=closedDecember==='ACTUAL';
 const loaded=new Set(rows.map(r=>`${r.year}-${r.month}`));
 const need=[...Array.from({length:12},(_,i)=>`${Y3}-${i+1}`),...Array.from({length:12},(_,i)=>`${Y2}-${i+1}`),...Array.from({length:actualDec?12:11},(_,i)=>`${Y1}-${i+1}`)];
 const missingMonths=need.filter(k=>!loaded.has(k));
 const up=add(ONE,uplift);
 // per-cell and per-person sums in one pass
 const cellKey=(co,sg)=>`${co}|${sg}`,cellBy=new Map(cells.map(c=>[cellKey(c.company,c.segment),c]));
 const blank=()=>({y3:ZERO,y2:ZERO,ytd:ZERO,ytdVol:ZERO,ytdBasis:ZERO,dec3:ZERO,dec2:ZERO,dec1:ZERO,dec3Vol:ZERO,dec2Vol:ZERO,dec1Vol:ZERO,y3Vol:ZERO,y2Vol:ZERO,rows:0});
 const acc=(a,r)=>{
  a.rows++;const q=r.volume??null;
  if(r.year===Y3){a.y3=add(a.y3,r.value);if(q!==null)a.y3Vol=add(a.y3Vol,q);if(r.month===12){a.dec3=add(a.dec3,r.value);if(q!==null)a.dec3Vol=add(a.dec3Vol,q);}}
  else if(r.year===Y2){a.y2=add(a.y2,r.value);if(q!==null)a.y2Vol=add(a.y2Vol,q);if(r.month===12){a.dec2=add(a.dec2,r.value);if(q!==null)a.dec2Vol=add(a.dec2Vol,q);}}
  else if(r.year===Y1){
   if(r.month<=11){a.ytd=add(a.ytd,r.value);if(q!==null){a.ytdVol=add(a.ytdVol,q);a.ytdBasis=add(a.ytdBasis,r.value);}}
   else{a.dec1=add(a.dec1,r.value);if(q!==null)a.dec1Vol=add(a.dec1Vol,q);}
  }
 };
 const cs=new Map(cells.map(c=>[c.id,blank()])),ps=new Map();
 let excluded={rows:0,value:ZERO};
 for(const r of rows){
  const c=cellBy.get(cellKey(r.company,r.segment));
  if(c)acc(cs.get(c.id),r);else if(r.year>=Y3&&r.year<=Y1){excluded.rows++;excluded.value=add(excluded.value,r.value);}   // D-105: not B2B/B2C
  if(r.employeeKey!==null&&r.employeeKey!==undefined){if(!ps.has(r.employeeKey))ps.set(r.employeeKey,blank());acc(ps.get(r.employeeKey),r);}   // own sales: any team (D-108)
 }
 const outCells=[],outPeople=[];
 for(const c of cells){
  const a=cs.get(c.id),flags=[];
  const miss=missingMonths.length>0;if(miss)flags.push('MISSING_HISTORY_MONTHS');
  const dec=actualDec?a.dec1:div(add(a.dec3,a.dec2),TWO),decVol=actualDec?a.dec1Vol:div(add(a.dec3Vol,a.dec2Vol),TWO);
  const closed=miss?null:add(a.ytd,dec),closedVol=miss?null:add(a.ytdVol,decVol);
  const t=trendPrognosis({s24:miss?null:a.y3,s25:miss?null:a.y2,closed});flags.push(...t.flags);
  const asp26=div(a.ytdBasis,a.ytdVol);
  if(asp26===null)flags.push('NO_CELL_ASP');
  // people of the cell
  const members=people.filter(p=>p.cell===c.id),existing=members.filter(p=>!p.planned),hires=members.filter(p=>p.planned);
  const rowsP=existing.map(p=>{
   const own=ps.get(p.employeeKey)||blank(),group=actualDec?null:joiningGroup(p.joining,year),pf=[];
   if(!p.joining)pf.push('NO_JOINING_DATE');
   if(!ps.has(p.employeeKey))pf.push('NO_OWN_SALES');
   let decRule,decOwn=null,decOwnVol=null;
   if(actualDec){decRule='ACTUAL';decOwn=own.dec1;decOwnVol=own.dec1Vol;}
   else if(group===JOIN.EARLY){decRule='AVG_TWO_DECEMBERS';decOwn=div(add(own.dec3,own.dec2),TWO);decOwnVol=div(add(own.dec3Vol,own.dec2Vol),TWO);}
   else if(group===JOIN.PREVIOUS){decRule='LAST_DECEMBER';decOwn=own.dec2;decOwnVol=own.dec2Vol;}
   else decRule='CELL_AVERAGE';
   return {p,own,group,decRule,decOwn,decOwnVol,flags:pf};
  });
  // Joined-NEW: average December of the other people in the cell who are not NEW (D-108)
  const peers=rowsP.filter(x=>x.decRule!=='CELL_AVERAGE');
  const peerAvg=peers.length?div(sum(peers.map(x=>x.decOwn)),N(peers.length)):null,peerAvgVol=peers.length?div(sum(peers.map(x=>x.decOwnVol)),N(peers.length)):null;
  for(const x of rowsP)if(x.decRule==='CELL_AVERAGE'){
   if(peerAvg===null){x.decOwn=ZERO;x.decOwnVol=ZERO;x.flags.push('NO_PEER_DECEMBER');}else{x.decOwn=peerAvg;x.decOwnVol=peerAvgVol;}
  }
  for(const x of rowsP){x.ownClosed=add(x.own.ytd,x.decOwn);x.ownClosedVol=add(x.own.ytdVol,x.decOwnVol);}
  const n=rowsP.length;
  const unassigned=closed===null?null:sub(closed,sum(rowsP.map(x=>x.ownClosed))),unassignedVol=closedVol===null?null:sub(closedVol,sum(rowsP.map(x=>x.ownClosedVol)));
  const share=n&&unassigned!==null?div(unassigned,N(n)):null,shareVol=n&&unassignedVol!==null?div(unassignedVol,N(n)):null;
  if(!n)flags.push('NO_PEOPLE');
  for(const x of rowsP){
   x.closed=share===null?null:add(x.ownClosed,share);x.closedVol=shareVol===null?null:add(x.ownClosedVol,shareVol);
   x.prognosis=x.closed===null?null:t.growth===null?ZERO:mul(x.closed,add(ONE,t.growth));
   if(t.growth===null&&x.closed!==null)x.flags.push('CLOSED_ZERO');
  }
  settle(rowsP,'closed',closed);settle(rowsP,'closedVol',closedVol);settle(rowsP,'prognosis',t.prognosis);
  for(const x of rowsP){
   let asp=div(x.own.ytdBasis,x.own.ytdVol);
   if(asp===null){asp=asp26;x.flags.push('ASP_FROM_CELL');}
   x.asp26=asp;x.asp27=mul(asp,up);x.volume27=x.prognosis===null?null:div(x.prognosis,x.asp27);
   if(x.prognosis!==null&&x.volume27===null)x.flags.push('NO_ASP_FOR_VOLUME');
  }
  const hireRows=hires.map(p=>({p,planned:true,prognosis:ZERO,asp26:asp26,asp27:mul(asp26,up),volume27:ZERO,flags:['PLANNED_HIRE_NO_PROGNOSIS']}));
  const volume27=rowsP.some(x=>x.volume27===null)?null:sum(rowsP.map(x=>x.volume27));
  const cellOut={id:c.id,company:c.company,segment:c.segment,unit:c.unit??null,people:n,plannedHires:hires.length,
   actualY3:a.y3,actualY2:a.y2,ytd:a.ytd,ytdVolume:a.ytdVol,decY3:a.dec3,decY2:a.dec2,decY1:actualDec?a.dec1:null,dec:dec,decVolume:decVol,closedDecember,
   closed,closedVolume:closedVol,d25:t.d25,d26:t.d26,healthy:t.healthy,formula:t.formula,prognosis:t.prognosis,growth:t.growth,
   unassigned,share,asp26,asp27Uplift:mul(asp26,up),volume27,asp27:div(t.prognosis,volume27),flags:[...new Set(flags)]};
  outCells.push(cellOut);
  for(const x of rowsP)outPeople.push({id:x.p.id,employeeKey:x.p.employeeKey,cell:c.id,planned:false,joining:x.p.joining??null,group:x.group,
   actualY3:x.own.y3,actualY3Volume:x.own.y3Vol,actualY2:x.own.y2,actualY2Volume:x.own.y2Vol,ytd:x.own.ytd,ytdVolume:x.own.ytdVol,ytdBasis:x.own.ytdBasis,
   decY3:x.own.dec3,decY2:x.own.dec2,decY1:actualDec?x.own.dec1:null,decRule:x.decRule,dec:x.decOwn,decVolume:x.decOwnVol,peerDecAverage:x.decRule==='CELL_AVERAGE'?peerAvg:null,peerCount:peers.length,
   ownClosed:x.ownClosed,ownClosedVolume:x.ownClosedVol,unassigned,peopleInCell:n,share,shareVolume:shareVol,closed:x.closed,closedVolume:x.closedVol,
   growth:t.growth,healthy:t.healthy,formula:t.formula,prognosis:x.prognosis,asp26:x.asp26,uplift,asp27:x.asp27,volume27:x.volume27,flags:[...new Set([...x.flags,...flags.filter(f=>f==='MISSING_HISTORY_MONTHS')])]});
  for(const h of hireRows)outPeople.push({id:h.p.id,employeeKey:h.p.employeeKey??null,cell:c.id,planned:true,joining:h.p.joining??null,group:null,
   closed:null,closedVolume:null,prognosis:h.prognosis,asp26:h.asp26,uplift,asp27:h.asp27,volume27:h.volume27,growth:t.growth,healthy:t.healthy,formula:t.formula,flags:h.flags});
 }
 return {method:METHOD,year,closedDecember,uplift,missingMonths,excluded,cells:outCells,people:outPeople,rollups:rollups(outCells)};
}
// Company / segment / group totals: sums of cells (never a growth formula on a total). Volume and ASP only where
// every cell shares one unit (company level); segment and group volume are N/A (D-111, spec §8.3).
export function rollups(cells){
 const roll=(list,withVolume)=>{
  const closed=sum(list.map(c=>c.closed)),prognosis=sum(list.map(c=>c.prognosis));
  const units=new Set(list.map(c=>c.unit??c.company)),vol=withVolume&&units.size===1?sum(list.map(c=>c.volume27)):null;
  return {closed,prognosis,growth:closed===null||closed===0n?null:sub(div(prognosis,closed),ONE),actualY3:sum(list.map(c=>c.actualY3)),actualY2:sum(list.map(c=>c.actualY2)),
   volume27:vol,asp27:div(prognosis,vol),volumeNA:!(withVolume&&units.size===1)};
 };
 const by=k=>[...new Set(cells.map(c=>c[k]))].map(v=>({key:v,...roll(cells.filter(c=>c[k]===v),k==='company')}));
 return {company:by('company'),segment:by('segment'),group:roll(cells,false)};
}
// The person explanation stored with a forecast line (View calculation panel).
export function personExplanation(p,cell){
 return {method:METHOD,planned:!!p.planned,joining:p.joining,joiningGroup:p.group,
  ownYtd:s6(p.ytd??null),ownYtdVolume:s6(p.ytdVolume??null),decY3:s6(p.decY3??null),decY2:s6(p.decY2??null),decY1:s6(p.decY1??null),decRule:p.decRule??null,dec:s6(p.dec??null),
  peerDecAverage:s6(p.peerDecAverage??null),peerCount:p.peerCount??null,ownClosed:s6(p.ownClosed??null),
  cell:{company:cell.company,segment:cell.segment,closed:s6(cell.closed),unassigned:s6(cell.unassigned),people:cell.people,share:s6(cell.share),
   actualY3:s6(cell.actualY3),actualY2:s6(cell.actualY2),d25:s6(cell.d25),d26:s6(cell.d26),healthy:cell.healthy,formula:cell.formula,prognosis:s6(cell.prognosis),growth:s6(cell.growth)},
  closed:s6(p.closed),prognosis:s6(p.prognosis),asp26:s6(p.asp26),uplift:s6(p.uplift),asp27:s6(p.asp27),volume27:s6(p.volume27)};
}
// The cell summary stored on the run (cell panel).
export function cellSummary(c){
 return {method:METHOD,cell:c.id,company:c.company,channel:c.segment,unit:c.unit,people:c.people,plannedHires:c.plannedHires,
  actualY3:s6(c.actualY3),actualY2:s6(c.actualY2),ytd:s6(c.ytd),ytdVolume:s6(c.ytdVolume),decY3:s6(c.decY3),decY2:s6(c.decY2),decY1:s6(c.decY1),dec:s6(c.dec),closedDecember:c.closedDecember,
  closed:s6(c.closed),closedVolume:s6(c.closedVolume),d25:s6(c.d25),d26:s6(c.d26),healthy:c.healthy,formula:c.formula,prognosis:s6(c.prognosis),growth:s6(c.growth),
  unassigned:s6(c.unassigned),share:s6(c.share),asp26:s6(c.asp26),asp27Uplift:s6(c.asp27Uplift),asp27:s6(c.asp27),volume27:s6(c.volume27),flags:c.flags};
}
