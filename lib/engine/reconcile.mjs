// Reconciliation engine (§14 matrix, §16 Balance Bar, D-10). Pure.
import {D,sum,sub,div,mul,absD,cmp,round,units,fromUnits} from './decimal.mjs';
import {aggregate} from './calc.mjs';

const within=(diff,tol)=>diff!==null&&cmp(absD(diff),tol)<=0;
// The canonical company × channel matrix. cells: [{id, company, channel, value, volume, unit}].
// independent: optional typed totals {COMPANY: {code: value}, CHANNEL: {code: value}, GROUP: value}.
// Returns rows, columns and every check; `ok` is false while any Value check fails beyond the tolerance.
export function matrix(cells,{independent={},tolerance='0.01'}={}){
 const tol=D(tolerance),companies=[...new Set(cells.map(c=>c.company))],channels=[...new Set(cells.map(c=>c.channel))];
 // VOLUME_PLAN Part 1: volumes are never added across companies (Majaal and Tika sell different products even when
 // the unit code is the same) — the volume key is company + unit; a total over both companies has value only
 const agg=list=>{const a=aggregate(list.map(c=>({value:c.value,volume:c.volume,unit:(c.company??'')+'|'+(c.unit||'UNIT')})));return {...a,unit:a.unit?a.unit.split('|')[1]:null};};
 const byCompany=Object.fromEntries(companies.map(k=>[k,agg(cells.filter(c=>c.company===k))]));
 const byChannel=Object.fromEntries(channels.map(k=>[k,agg(cells.filter(c=>c.channel===k))]));
 const group=agg(cells);
 const checks=[],missing=cells.filter(c=>c.value===null||c.value===undefined);
 if(missing.length)checks.push({code:'MISSING_CELL',ok:false,cells:missing.map(c=>c.id),message:`${missing.length} company-channel target(s) missing.`});
 // Group = Σ companies = Σ channels (always true when computed from the same cells; checked for completeness)
 const sc=sum(companies.map(k=>byCompany[k].value)),sh=sum(channels.map(k=>byChannel[k].value));
 checks.push({code:'GROUP_COMPANIES',ok:within(sub(group.value,sc),tol),diff:sub(group.value,sc)});
 checks.push({code:'GROUP_CHANNELS',ok:within(sub(group.value,sh),tol),diff:sub(group.value,sh)});
 // independently typed totals vs the cells
 const typed=(kind,key,value,computed)=>{if(value===null||value===undefined||value==='')return;const d=sub(D(value),computed);checks.push({code:'INDEPENDENT_'+kind,key,ok:within(d,tol),typed:D(value),computed,diff:d});};
 for(const [k,v] of Object.entries(independent.COMPANY||{}))typed('COMPANY',k,v,byCompany[k]?.value??null);
 for(const [k,v] of Object.entries(independent.CHANNEL||{}))typed('CHANNEL',k,v,byChannel[k]?.value??null);
 if(independent.GROUP!==undefined)typed('GROUP','GROUP',independent.GROUP,group.value);
 // volume / ASP per unit: a consolidated ASP across units is N/A, never averaged
 if(group.mixedUnits)checks.push({code:'MIXED_UNITS',ok:true,warning:true,message:'Units differ between cells: volumes and ASP are shown per unit; the consolidated ASP is N/A.'});
 return {companies,channels,byCompany,byChannel,group,checks,ok:checks.every(c=>c.ok)};
}
// Balance Bar (§16) for one cell of a scope: Assigned − Distributed = Remaining, completion %, planned ASP.
// D-119: with basis VOLUME (the plan is made in volume) the bar, the status and `ok` are in volume units (one cell =
// one unit) and the value is information only: `worth` = what the split volume is worth (Σ row values at each row's
// ASP) against the value given, with the gap. Value basis (the reference matrix, older callers) is unchanged.
export function balance({assigned,children,referenceAsp=null,tolerance='0.01',volumeTolerance='0',basis='VALUE'}){
 if(basis==='VOLUME')return volumeBalance({assigned,children,referenceAsp,volumeTolerance});
 // children not allocated yet are not part of the distribution (they are not 'missing volume')
 const given=children.filter(c=>c.value!==null&&c.value!==undefined);
 const a=assigned?.value??null,dist=aggregate(given.map(c=>({value:c.value,volume:c.volume,unit:c.unit})),{skipMissing:true});
 const distributed=dist.value??D('0'),remaining=a===null?null:sub(a,distributed);
 const completion=a===null||a===0n?null:mul(div(distributed,a),D('100'));
 const tol=D(tolerance);
 let status;
 if(a===null)status='NO_TARGET';else if(within(remaining,tol))status='FULLY_ALLOCATED';else status=remaining>0n?'UNDER_ALLOCATED':'OVER_ALLOCATED';
 // volume reconciles per unit when the assigned target has a volume and every child gave one
 let volume=null;
 if(assigned?.volume!==null&&assigned?.volume!==undefined&&!dist.mixedUnits&&dist.volume!==null){
  const rem=sub(assigned.volume,dist.volume);volume={assigned:assigned.volume,distributed:dist.volume,remaining:rem,ok:within(rem,D(volumeTolerance))};
 }
 // D-75: Value is the only hard rule; a volume that does not reconcile is a flag (volume is derived from value)
 return {assigned:a,distributed,remaining,completion,status,ok:status==='FULLY_ALLOCATED',volumeFlag:!!volume&&!volume.ok,
  referenceAsp,plannedAsp:dist.asp,volume,mixedUnits:dist.mixedUnits,byUnit:dist.byUnit};
}
function volumeBalance({assigned,children,referenceAsp,volumeTolerance}){
 const given=children.filter(c=>c.volume!==null&&c.volume!==undefined);
 const dist=aggregate(given.map(c=>({value:c.value??null,volume:c.volume,unit:c.unit})),{skipMissing:true});
 const a=assigned?.volume??null,distributed=dist.mixedUnits?null:dist.volume??D('0');
 const remaining=a===null||distributed===null?null:sub(a,distributed);
 const completion=a===null||a===0n||distributed===null?null:mul(div(distributed,a),D('100'));
 let status;
 if(a===null)status='NO_TARGET';else if(remaining===null)status='MIXED_UNITS';else if(within(remaining,D(volumeTolerance)))status='FULLY_ALLOCATED';else status=remaining>0n?'UNDER_ALLOCATED':'OVER_ALLOCATED';
 const av=assigned?.value??null,dv=dist.value??D('0'),gap=av===null?null:sub(dv,av);
 return {basis:'VOLUME',assigned:a,distributed,remaining,completion,status,ok:status==='FULLY_ALLOCATED',volumeFlag:false,
  referenceAsp,plannedAsp:dist.asp,volume:{assigned:a,distributed,remaining,ok:status==='FULLY_ALLOCATED'},
  worth:{assigned:av,distributed:given.length?dv:null,gap:given.length?gap:null,gapPct:given.length&&av!==null&&av!==0n?mul(div(gap,av),D('100')):null},
  mixedUnits:dist.mixedUnits,byUnit:dist.byUnit};
}
// D-75: a leftover of at most `limit` (rounding, e.g. 0.14 LYD) goes to the largest row so the split is exact.
// values: [bigint|null]. Returns {index, amount} or null when there is nothing to absorb or it is above the limit.
export function absorbLeftover(remaining,values,limit){
 if(remaining===null||remaining===0n||cmp(absD(remaining),D(limit))>0)return null;
 let idx=-1;values.forEach((v,i)=>{if(v!==null&&v!==undefined&&(idx<0||v>values[idx]))idx=i;});
 if(idx<0||values[idx]+remaining<0n)return null;
 return {index:idx,amount:remaining};
}
// VOLUME_PLAN Part 7 (D-11): split `total` in proportion to `weights` at dp places, each row rounded down, and the
// rounding residual put on the LARGEST row, so the rows add up exactly to the total. Equal when every weight is 0 or
// missing. Returns {values, equal}.
export function scaleToTotal(total,weights,dp){
 if(!weights.length)return {values:[],equal:false};
 const w=weights.map(x=>x===null||x===undefined||x<0n?D('0'):x),t=sum(w),base=t>0n?w:w.map(()=>D('1')),T=sum(base);
 const U=round(total,dp)/10n**BigInt(18-dp),share=base.map(x=>(U*x)/T);
 let big=0;base.forEach((x,i)=>{if(x>base[big])big=i;});
 share[big]+=U-share.reduce((a,s)=>a+s,0n);
 return {values:share.map(s=>s*10n**BigInt(18-dp)),equal:t<=0n};
}
// Split `total` across rows in proportion to `weights` at dp places, exact sum (largest remainder). Equal split when
// every weight is 0 or missing. Used by the allocation assist actions.
export function proportional(total,weights,dp){
 if(!weights.length)return {values:[],equal:false};
 const w=weights.map(x=>x===null||x===undefined||x<0n?D('0'):x),t=sum(w);
 const base=t>0n?w:w.map(()=>D('1'));
 const T=sum(base),U=round(total,dp)/10n**BigInt(18-dp);
 const share=base.map((x,i)=>({i,x,floor:(U*x)/T,rem:(U*x)%T}));
 let left=U-share.reduce((a,s)=>a+s.floor,0n);
 const order=[...share].sort((a,b)=>a.rem!==b.rem?(a.rem>b.rem?-1:1):a.x!==b.x?(a.x>b.x?-1:1):a.i-b.i);
 for(let k=0;left>0n;k=(k+1)%order.length,left--)order[k].floor+=1n;
 return {values:share.map(s=>s.floor*10n**BigInt(18-dp)),equal:t<=0n};
}

// SPLIT_FIXES Part 4 (D-137): "Split the rest equally" — spread what is LEFT (remaining > 0) or OVER (remaining < 0)
// of a segment equally over its rows (rows at 0 / empty included), at dp places, so that the rows then add up to the
// assigned total exactly. Over: a row is never taken below 0 — a row too small for its share goes to 0 and the rest
// is taken from the other rows (reported in `capped`). The rounding leftover goes to the largest row (D-11); when an
// over leftover is larger than that row can give, one minor unit is taken from each of the largest rows instead.
// values: decimals (null = empty); returns {values, capped:[index…]} or null when there is nothing to spread.
export function spreadRest(remaining,values,dp){
 if(remaining===null||!values.length)return null;
 const u=values.map(x=>x===null||x===undefined?0n:units(x,dp)),R=units(remaining,dp);if(R===0n)return null;
 const n=BigInt(u.length),out=[...u],capped=[];
 const largest=list=>list.reduce((b,i)=>b<0||out[i]>out[b]?i:b,-1);
 if(R>0n){const each=R/n,left=R-each*n;for(let i=0;i<out.length;i++)out[i]+=each;out[largest(out.map((_,i)=>i))]+=left;}
 else{
  let T=-R,active=out.map((_,i)=>i).filter(i=>out[i]>0n);
  if(sum(active.map(i=>fromUnits(out[i],dp)))<fromUnits(T,dp))return null;   // more over than there is to take
  for(;;){const each=T/BigInt(active.length),small=active.filter(i=>out[i]<each);if(!small.length)break;
   for(const i of small){T-=out[i];out[i]=0n;capped.push(i);}active=active.filter(i=>!small.includes(i));if(!active.length)break;}
  if(active.length){const each=T/BigInt(active.length);for(const i of active)out[i]-=each;let left=T-each*BigInt(active.length);
   const big=largest(active);if(out[big]>=left){out[big]-=left;left=0n;}
   for(const i of [...active].sort((a,b)=>out[a]>out[b]?-1:out[a]<out[b]?1:0)){if(!left)break;if(out[i]>0n){out[i]-=1n;left-=1n;}}}
 }
 return {values:out.map(x=>fromUnits(x,dp)),capped:capped.sort((a,b)=>a-b)};
}
