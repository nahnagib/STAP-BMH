// The target cascade as pure arithmetic (no database, browser-safe). Money is integer milli-LYD (BigInt).
// Golden rule: only seat lines add up. Every team, manager, director, segment, company and group figure is a
// sum of the seat lines below it; amounts handed down the cascade are accountability numbers, never added.
import {toMilli} from './format.mjs';
export const MONTHS=12;
export const zeros=()=>Array.from({length:MONTHS},()=>0n);
export const total=months=>months.reduce((a,b)=>a+b,0n);
const abs=n=>n<0n?-n:n;
const milli=v=>{const m=toMilli(v);if(m===null)throw Error('Not a LYD amount: '+v);return m;};

// Sum seat lines into one 12-month series per key. keyOf(line) names the level, e.g. line=>line.team_key.
// A line is {month:1-12, revenue}. Lines whose key is undefined are left out (not in that level's scope).
export function rollup(lines,keyOf){
 const out=new Map();
 for(const l of lines){const k=keyOf(l);if(k===undefined)continue;if(!out.has(k))out.set(k,zeros());out.get(k)[l.month-1]+=milli(l.revenue);}
 return out;
}
export const LEVELS={
 team:l=>l.team_key, manager:l=>l.sales_manager_key??`${l.segment_code}-NoSalesManager`,
 director:l=>l.director_key??`${l.segment_code}-NoDirector`, segment:l=>l.segment_code,
 company:l=>l.company_name, group:()=>'Group'};
// The workbook's Checks: every level, summed over its keys, must equal the salesperson total each month.
export function goldenRuleCheck(lines,levels=['team','manager','director','segment','company']){
 const base=rollup(lines,LEVELS.group).get('Group')||zeros();
 const result=levels.map(level=>{const sum=zeros();for(const s of rollup(lines,LEVELS[level]).values())s.forEach((v,i)=>sum[i]+=v);return {level,months:sum,diff:sum.map((v,i)=>v-base[i])};});
 return {salesperson:base,levels:result,ok:result.every(r=>r.diff.every(d=>d===0n))};
}

// Split an integer amount across weights so the parts add up exactly (largest remainder, ties to the first).
export function apportion(amount,weights){
 amount=BigInt(amount);const w=weights.map(x=>BigInt(x));if(w.some(x=>x<0n))throw Error('Weights cannot be negative.');
 const sum=total(w);if(!w.length)return [];
 if(sum===0n)return apportion(amount,w.map(()=>1n));
 const sign=amount<0n?-1n:1n,a=abs(amount);
 const parts=w.map(x=>a*x/sum),rem=w.map((x,i)=>({i,r:a*x%sum}));
 let left=a-total(parts);rem.sort((p,q)=>p.r===q.r?p.i-q.i:p.r>q.r?-1:1);
 for(let k=0;left>0n;k++,left--)parts[rem[k%rem.length].i]+=1n;
 return parts.map(p=>p*sign);
}
// An annual amount spread by the parent's monthly pattern (answer 4). A pattern of all zeros spreads evenly.
export const spreadAnnual=(annual,pattern)=>apportion(milli(annual),pattern.map(milli));

// Gap = what a node was assigned minus what it has split to its children, per month and for the year.
// Submitting needs |gap| within the tolerance in every month and for the year.
export function gap(assigned,children){
 const split=zeros();for(const c of children)c.forEach((v,i)=>split[i]+=v);
 const months=assigned.map((v,i)=>v-split[i]);return {months,annual:total(months),split};
}
export function gapProblems(g,toleranceMilli=1000000n){
 const out=[];g.months.forEach((d,i)=>{if(abs(d)>toleranceMilli)out.push({month:i+1,gap:d});});
 if(abs(g.annual)>toleranceMilli)out.push({month:null,gap:g.annual});
 return out;
}
export const canSubmit=(g,tol)=>gapProblems(g,tol).length===0;

// Weight of each child for "Suggest split". Default: last year's seat plan. A child without last-year plan
// (a new seat) gets the average of the others, scaled by its rank weight against theirs (rank weights 1.0 by
// default, editable under Planning rules).
export function suggestWeights(children,{method='last_year_seat_plan',rankWeights={}}={}){
 const rw=r=>Math.round(1000*Number(rankWeights[r]??1));
 if(method==='rank')return children.map(c=>BigInt(rw(c.rank)));
 const known=children.filter(c=>c.lastYear!==undefined&&c.lastYear!==null&&milli(c.lastYear)>0n);
 if(!known.length)return children.map(c=>BigInt(rw(c.rank)));
 const avgPerWeight=total(known.map(c=>milli(c.lastYear)))*1000n/BigInt(known.reduce((a,c)=>a+rw(c.rank),0)||1);
 return children.map(c=>known.includes(c)?milli(c.lastYear)*1000n:avgPerWeight*BigInt(rw(c.rank)));
}
// Suggest split: every month of the assigned amount is shared by the same weights, so each child follows the
// parent's monthly pattern and the gap is 0 in every month.
export function suggestSplit(assigned,children,options){return splitByWeights(assigned,suggestWeights(children,options));}
export function splitByWeights(assigned,weights){
 const out=weights.map(()=>zeros());
 assigned.forEach((amount,m)=>apportion(amount,weights).forEach((v,i)=>out[i][m]=v));
 return out;
}
// The Suggest types and the weight of each child, with a note for every fallback so the screen can say why.
// A child is {name, lastYear, rank} (a seat) or {name, lastYear, rankWeight} (a part: the sum of its seats' rank
// weights in thousandths). unit names the children in notes ('seat' or 'part').
export const SUGGEST_TYPES={last_year:"last year's plan (2026 target)",forecast:'the Forecast',prognosis:'the Prognosis',blended:'Blended Forecast / Prognosis',rank:'rank weights',even:'an even split'};
export const SUGGEST_ALIASES={last_year_seat_plan:'last_year'};
const listNames=list=>list.slice(0,3).map(c=>c.name).join(', ')+(list.length>3?` and ${list.length-3} more`:'');
const plural=(n,unit)=>`${n} ${unit}${n===1?'':'s'}`;
// forecast / prognosis / blended: a child also has {forecast, prognosis} (annual LYD); blend = {forecast, prognosis} weights.
export function suggestBasis(children,{method,rankWeights={},unit='line',blend={forecast:0.6,prognosis:0.4}}={}){
 method=SUGGEST_ALIASES[method]||method;
 if(!SUGGEST_TYPES[method])throw Error('Unknown suggest type '+method);
 const notes=[],rw=c=>c.rankWeight!==undefined?BigInt(c.rankWeight):BigInt(Math.round(1000*Number(rankWeights[c.rank]??1)));
 if(method==='even')return {method,weights:children.map(()=>1n),notes};
 if(['forecast','prognosis','blended'].includes(method)){
  const bf=BigInt(Math.round(1000*blend.forecast)),bp=BigInt(Math.round(1000*blend.prognosis)),v=x=>x===undefined||x===null?0n:milli(x);
  const weights=children.map(c=>method==='forecast'?v(c.forecast)*1000n:method==='prognosis'?v(c.prognosis)*1000n:v(c.forecast)*bf+v(c.prognosis)*bp);
  const label={forecast:'Forecast',prognosis:'Prognosis',blended:'Forecast or Prognosis'}[method];
  if(weights.every(w=>w===0n)){const r=suggestBasis(children,{method:'last_year',rankWeights,unit});return {...r,method,notes:[`No ${label} for any ${unit}; used last year's plan instead.`,...r.notes]};}
  const none=children.filter((c,i)=>weights[i]===0n);
  if(none.length)notes.push(`No ${label} for ${plural(none.length,unit)} (${listNames(none)}); they get nothing.`);
  return {method,weights,notes};
 }
 if(method==='rank'){
  const noRank=children.filter(c=>c.rankWeight===undefined&&!c.rank);
  if(noRank.length)notes.push(`No rank for ${plural(noRank.length,unit)} (${listNames(noRank)}); weight 1.0 used.`);
  const weights=children.map(rw);
  if(weights.every(w=>w===0n)){notes.push(`No seats below any ${unit}; split evenly.`);return {method,weights:children.map(()=>1n),notes};}
  return {method,weights,notes};
 }
 const missing=children.filter(c=>c.lastYear===undefined||c.lastYear===null||milli(c.lastYear)<=0n);
 if(missing.length===children.length){const r=suggestBasis(children,{method:'rank',rankWeights,unit});return {...r,method,notes:[`No 2026 plan for any ${unit}; used rank weights instead.`,...r.notes]};}
 if(missing.length)notes.push(`No 2026 plan for ${plural(missing.length,unit)} (${listNames(missing)}); used the average of the others × rank weight.`);
 const known=children.filter(c=>!missing.includes(c));
 const avgPerWeight=total(known.map(c=>milli(c.lastYear)))*1000n/(known.reduce((a,c)=>a+rw(c),0n)||1n);
 return {method,weights:children.map(c=>missing.includes(c)?avgPerWeight*rw(c):milli(c.lastYear)*1000n),notes};
}
// "To close gap": put the remaining gap of every month on one child (never below zero for that child).
export function closeGap(assigned,children,index){
 const g=gap(assigned,children),out=children.map(c=>[...c]);
 g.months.forEach((d,m)=>{out[index][m]+=d;if(out[index][m]<0n)throw Error(`Month ${m+1}: the chosen line would go below zero. Reduce another line first.`);});
 return out;
}
