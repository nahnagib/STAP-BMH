// Split editor logic that does not need React (browser-safe, unit-tested).
import {SUGGEST_TYPES,total} from './cascade.mjs';
import {toMilli} from './format.mjs';
import {wholeRow,spreadWhole,spreadPct,pctOf,patternOf,formatPct,parsePct,bpComplete,bpTotal,EVEN} from './monthly.mjs';

// Why Suggest split cannot run now, or '' when it can. The button shows this as its tooltip and hint.
export function suggestBlocked({busy=false,level,hasTarget,rows=0}){
 if(busy)return 'Working…';
 if(!hasTarget)return level==='group'?'Enter the Group target first.':'This part has not received its target yet. The level above must release it first.';
 if(!rows)return level==='team'?'This team has no seats. Add a seat first.':'There is nothing below this part to split to.';
 return '';
}
// Put a suggestion into the draft rows (nothing is saved). Rows the suggestion does not name keep their months.
export const mergeSuggestion=(rows,children)=>rows.map(r=>{const s=children.find(c=>c.key===r.key);return s?{...r,months:[...s.months]}:r;});
// The toast after a suggestion: what it was based on, and every fallback it used.
export function suggestMessage(s){
 const label=s.label||SUGGEST_TYPES[s.method]||s.method;
 return {tone:s.notes?.length?'warning':'success',text:`Split suggested from ${label}. Not saved yet.`,notes:s.notes||[]};
}

// ---- LYD | % input mode and monthly patterns. Row months are whole-LYD strings ("62500"). In % mode a row also
// holds `year` (its Year value) and `pctText` (the 12 percentages as typed), so % → LYD → % gives back what was typed.
const units=v=>{const m=toMilli(v===''||v===null||v===undefined?'0':v);return m===null?null:m/1000n;};
const text=u=>u.map(String);
export const rowUnits=row=>row.months.map(v=>units(v)??0n);
// Rows from the server as whole LYD (drafts saved with decimals before whole LYD are rounded, keeping the row total).
export function wholeRows(children){
 let changed=false;
 const rows=children.map(c=>{const milli=c.months.map(v=>toMilli(v)??0n),w=milli.some(v=>v%1000n)?wholeRow(milli):milli.map(v=>v/1000n);if(milli.some(v=>v%1000n))changed=true;return {...c,months:text(w)};});
 return {rows,changed};
}
export const rowYear=(row,mode)=>mode==='pct'&&row.year!==undefined?units(row.year)??0n:total(rowUnits(row));
export const enterPct=row=>({...row,year:String(total(rowUnits(row))),pctText:pctOf(rowUnits(row)).map(formatPct)});
export const leavePct=({year,pctText,...row})=>row;
export function rowPct(row){const bp=(row.pctText||pctOf(rowUnits(row)).map(formatPct)).map(parsePct);const ok=bp.every(x=>x!==null);return {bp,ok:ok&&bpComplete(bp),total:ok?bpTotal(bp):null};}
// Type one month's percentage: the LYD follow as Year × %.
export function typePct(row,m,value){
 const pctText=(row.pctText||pctOf(rowUnits(row)).map(formatPct)).map((x,i)=>i===m?value:x),bp=pctText.map(parsePct);
 return bp.every(x=>x!==null)?{...row,pctText,months:text(spreadPct(units(row.year)??0n,bp))}:{...row,pctText};
}
// Type a row's Year. % mode keeps the percentages; LYD mode spreads by `weights` (the parent's pattern).
export function typeYear(row,value,mode,weights){
 const y=units(value);if(y===null||y<0n)return null;
 if(mode==='pct'){const {bp}=rowPct(row);return {...row,year:String(y),months:bp.every(x=>x!==null)?text(spreadPct(y,bp)):row.months};}
 return {...row,months:text(spreadWhole(y,weights))};
}
// Apply a monthly pattern (bp or weights) to a row, keeping its Year.
export function applyPattern(row,weights,mode){
 const y=rowYear(row,mode),months=spreadWhole(y,weights);
 return mode==='pct'?{...row,year:String(y),months:text(months),pctText:(patternOf(weights)||pctOf(months)).map(formatPct)}:{...row,months:text(months)};
}
// The weights of a monthly pattern choice for one row (its own history first, then the part's), or null.
export const PATTERN_LABELS={received:'Target received',even:'Even (8.33% a month)',target2026:'2026 target pattern',actual:'2025–26 actual seasonality'};
export function patternWeights(choice,{node,row}={}){
 if(choice==='even')return EVEN;
 if(choice?.startsWith('custom:'))return node?.custom?.find(p=>'custom:'+p.name===choice)?.bp.map(BigInt)||null;
 const p=row?.patterns?.[choice]??node?.[choice];return p?p.map(BigInt):null;
}
