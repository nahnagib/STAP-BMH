// Split editor logic that does not need React (browser-safe, unit-tested).
import {SUGGEST_TYPES} from './cascade.mjs';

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
