// Forecast and Prognosis for the 2027 seats (pure, no database). Every seat gets an annual and 12 monthly whole-LYD
// values and the working behind them, in words; every level above is the exact sum of its seats.
//
// Forecast — what past performance says (2025 + 2026 actuals). It follows the person; if the person changed segment,
// the seat's history is used instead.
//   1. A2026_est = YTD 2026 ÷ (the share of the year those months made in the team's 2025 seasonality)
//   2. g_seat = A2026_est ÷ A2025 − 1                (A2025 annualised the same way when months are missing)
//   3. g_used = clamp(w × g_seat + (1 − w) × g_segment, min, max)
//   4. Forecast = A2026_est × (1 + g_used), spread by the team's 2025–2026 seasonality (× months active in 2027)
//   Edge cases: fewer than minMonths2025 months of 2025 → A2026_est × (1 + g_segment); no history or a vacant seat →
//   the median Forecast of the seats with the same rank in the same team (then segment, then team), × ramp-up;
//   months above outlierMultiple × the median month are left out before annualising.
// Prognosis — what the seat's seniority says it can deliver.
//   P = Σ Forecast ÷ Σ (seniority index × availability) over the basis (team for B2C, segment for B2B by default)
//   Prognosis = P × seniority index × availability × ramp, month by month (a promotion changes the index from its
//   month; a new hire ramps 40% / 70% / 100%), spread by the same seasonality as the Forecast.
import {hijriShift} from './monthly.mjs';
import {gradeLabel} from './i18n/messages.mjs';
export const RANKS=['Junior','Mid','Senior','Lead'];
export const DEFAULT_PROJECTION=Object.freeze({seatGrowthWeight:0.5,growthMin:-0.15,growthMax:0.25,minMonths2025:6,outliersOn:true,outlierMultiple:3,
 seniorityIndex:{Junior:0.7,Mid:1,Senior:1.25,Lead:1.4},indexFromData:false,indexMinPeople:5,productivityBasis:{B2B:'segment',B2C:'team'},
 ramp1Months:3,ramp1:0.4,ramp2Months:3,ramp2:0.7,blendForecast:0.6,blendPrognosis:0.4});
export const BASIS_LEVELS=['team','manager','segment'];

// Planning rules → a complete, checked set of coefficients. `fail` reports a bad value (throws).
export function projectionRules(stored={},fail=m=>{throw Error(m);}){
 const r={...DEFAULT_PROJECTION,...stored,seniorityIndex:{...DEFAULT_PROJECTION.seniorityIndex,...(stored.seniorityIndex||{})},productivityBasis:{...DEFAULT_PROJECTION.productivityBasis,...(stored.productivityBasis||{})}};
 const num=(k,lo,hi,what)=>{const v=Number(r[k]);if(!Number.isFinite(v)||v<lo||v>hi)fail(`${what}: enter a number from ${lo} to ${hi}.`);r[k]=v;};
 num('seatGrowthWeight',0,1,'Weight of the seat\'s own growth');num('growthMin',-1,0,'Lowest growth used');num('growthMax',0,5,'Highest growth used');
 num('minMonths2025',0,12,'Months of 2025 history needed');num('outlierMultiple',1,100,'Outlier month (× the median month)');num('indexMinPeople',1,100,'People per rank to work out the index');
 num('ramp1Months',0,12,'Ramp-up, first step (months)');num('ramp1',0,1,'Ramp-up, first step');num('ramp2Months',0,12,'Ramp-up, second step (months)');num('ramp2',0,1,'Ramp-up, second step');
 num('blendForecast',0,1,'Blended: Forecast weight');num('blendPrognosis',0,1,'Blended: Prognosis weight');
 if(Math.abs(r.blendForecast+r.blendPrognosis-1)>1e-9)fail('Blended: the Forecast and Prognosis weights must add up to 100%.');
 if(r.growthMin>r.growthMax)fail('The lowest growth used must be below the highest.');
 for(const k of RANKS){const v=Number(r.seniorityIndex[k]);if(!(v>0&&v<=10))fail(`Seniority index for ${gradeLabel('en',k)}: enter a number above 0 (${gradeLabel('en','Mid')} = 1.00).`);r.seniorityIndex[k]=v;}
 for(const [s,v] of Object.entries(r.productivityBasis))if(!BASIS_LEVELS.includes(v))fail(`Productivity basis for ${s}: choose team, Senior Manager or segment.`);
 r.outliersOn=r.outliersOn!==false;r.indexFromData=r.indexFromData===true;
 return r;
}

const median=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n?(n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2):null;};
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const sum=a=>a.reduce((x,y)=>x+y,0);
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const lydText=v=>Math.round(v).toLocaleString('en');
const pctText=v=>(v*100).toFixed(1)+'%';
const shares=a=>{if(!a)return null;const v=a.map(x=>Number(x??0)),t=sum(v);return t>0?v.map(x=>x/t):null;};
// Seasonality as shares of the year: the average of the years' shares; a year with months not loaded yet (null) is
// completed from the complete years first (or from its own average month). Same rule as monthly.seasonality().
function seasonShares(years){
 const full=years.filter(y=>y&&y.every(v=>v!==null)),fullS=full.map(shares).filter(Boolean),all=[...fullS];
 const base=fullS.length?fullS[0].map((_,i)=>sum(fullS.map(x=>x[i]))/fullS.length):null;
 for(const y of years.filter(y=>y&&!full.includes(y))){const n=y.filter(v=>v!==null).length,ytd=sum(y.map(v=>v??0));if(!n||ytd<=0)continue;
  const sh=base?sum(y.map((v,i)=>v===null?0:base[i])):n/12;if(sh<=0)continue;all.push(shares(y.map((v,i)=>v!==null?v:ytd/sh*(base?base[i]:1/12))));}
 return all.length?all[0].map((_,i)=>sum(all.map(x=>x[i]))/all.length):null;
}
// Whole LYD: each month rounded to the nearest LYD, the remainder on the largest month, so the months add up to
// the rounded annual exactly. Nothing is active → zeros.
function spreadNearest(annual,weights){
 const w=weights.map(x=>Math.max(0,x)),t=sum(w),a=Math.round(annual);if(!(t>0)||!a)return Array(12).fill(0n);
 const m=w.map(x=>Math.round(a*x/t));let k=0;w.forEach((x,i)=>{if(x>w[k])k=i;});m[k]+=a-sum(m);return m.map(v=>BigInt(v));
}

// input: {year, seats, personMonths, seatOccupant, teamSeries, teamSegment, loaded}
//  seats: [{key, team, segment, manager, employee|null, name, ranks:[12 rank|null], rankAssumed, plannedRank, hireYm|null,
//           leaveYm|null, hireMonth|null (vacant: planned)}]
//  personMonths: Map employee → Map ym → {revenue, team};  seatOccupant: Map seat → Map ym → employee
//  teamSeries: Map team → {[year]: [12 numbers | null]};  loaded: {[year]: last month loaded}
export function project(input,rules){
 const R=projectionRules(rules),PY=input.year,Y0=PY-2,Y1=PY-1,ym=(y,m)=>y*12+m-1,loaded1=input.loaded?.[Y1]||0;
 const teamsOf=seg=>[...input.teamSeries.keys()].filter(t=>input.teamSegment.get(t)===seg);
 const addSeries=(teams,y)=>{const out=Array(12).fill(null);for(const t of teams){const s=input.teamSeries.get(t)?.[y];if(!s)continue;s.forEach((v,i)=>{if(v!==null&&v!==undefined)out[i]=(out[i]??0)+Number(v);});}return out.every(v=>v===null)?null:out;};
 // seasonality: the team's own, else its segment's, else even
 const cache=new Map();
 const season2025=team=>{const k='25|'+team;if(cache.has(k))return cache.get(k);const seg=input.teamSegment.get(team);
  const of=teams=>shares(addSeries(teams,Y0));
  const p=of([team])||of(teamsOf(seg))||Array(12).fill(1/12);cache.set(k,p);return p;};
 const seasonAvg=team=>{const k='avg|'+team;if(cache.has(k))return cache.get(k);const seg=input.teamSegment.get(team);
  const s=teams=>{const p=seasonShares([Y0,Y1].map(y=>addSeries(teams,y)));return p&&hijriShift(p,{sourceYear:`${Y0}-${Y1}`,targetYear:PY});};
  const p=s([team])||s(teamsOf(seg))||Array(12).fill(1/12);cache.set(k,p);return p;};
 const share=(p,months)=>sum(months.map(m=>p[m-1]));
 const gSegment=new Map();
 const segGrowth=seg=>{if(gSegment.has(seg))return gSegment.get(seg);const teams=teamsOf(seg),a=addSeries(teams,Y0),b=addSeries(teams,Y1);let g=0,text;
  if(a&&b&&loaded1){const A25=sum(a.map(v=>v??0)),ytd=sum(b.slice(0,loaded1).map(v=>v??0)),months=Array.from({length:loaded1},(_,i)=>i+1);
   const sp=shares(a)||Array(12).fill(1/12),A26=share(sp,months)>0?ytd/share(sp,months):0;
   g=A25>0?A26/A25-1:0;text=`${seg} growth ${pctText(g)} (2026 est. ${lydText(A26)} vs 2025 ${lydText(A25)})`;}
  else text=`${seg} growth 0.0% (no segment history)`;
  const out={g,text};gSegment.set(seg,out);return out;};
 const rankAt=(seat,m)=>seat.employee?seat.ranks[m]:seat.plannedRank;
 const months12=[...Array(12).keys()];
 // active months and ramp-up, month by month
 const activity=seat=>{const hire=seat.employee?seat.hireYm:ym(PY,seat.hireMonth||1);
  return months12.map(i=>{const t=ym(PY,i+1);if(hire!==null&&hire!==undefined&&t<hire)return {active:0,ramp:0};if(seat.leaveYm!==null&&seat.leaveYm!==undefined&&t>seat.leaveYm)return {active:0,ramp:0};
   const k=hire===null||hire===undefined?99:t-hire+1;return {active:1,ramp:k<=R.ramp1Months?R.ramp1:k<=R.ramp1Months+R.ramp2Months?R.ramp2:1};});};

 // ---- Forecast, first pass: seats with history
 const out=new Map(),pending=[];
 for(const seat of input.seats){
  const flags=[],working=[],seg=segGrowth(seat.segment),act=activity(seat),sAvg=seasonAvg(seat.team),s25=season2025(seat.team);
  let entries=[];
  if(seat.employee){
   const pm=input.personMonths.get(seat.employee)||new Map(),changed=[...pm.values()].some(r=>input.teamSegment.get(r.team)&&input.teamSegment.get(r.team)!==seat.segment);
   if(changed){const occ=input.seatOccupant.get(seat.key)||new Map();for(const [t,e] of occ){const r=input.personMonths.get(e)?.get(t);if(r)entries.push({t,v:Number(r.revenue)});}
    flags.push({code:'seatHistory',text:'The person changed segment: the seat\'s history is used instead.'});}
   else for(const [t,r] of pm)entries.push({t,v:Number(r.revenue)});
   entries=entries.filter(e=>e.t>=ym(Y0,1)&&e.t<=ym(Y1,12)).sort((a,b)=>a.t-b.t);
  }
  if(R.outliersOn&&entries.length>=3){const med=median(entries.filter(e=>e.v>0).map(e=>e.v));
   if(med>0){const cut=R.outlierMultiple*med,drop=entries.filter(e=>e.v>cut);if(drop.length){entries=entries.filter(e=>e.v<=cut);
    flags.push({code:'outlier',text:`Left out as one-off (above ${R.outlierMultiple} × the median month ${lydText(med)}): ${drop.map(e=>`${MON[e.t%12]} ${Math.floor(e.t/12)} ${lydText(e.v)}`).join(', ')}.`});}}}
  const u25=entries.filter(e=>Math.floor(e.t/12)===Y0),u26=entries.filter(e=>Math.floor(e.t/12)===Y1);
  const annualise=(list)=>{if(!list.length)return null;const ms=list.map(e=>e.t%12+1),sh=share(s25,ms);return sh>0?sum(list.map(e=>e.v))/sh:null;};
  const A25=annualise(u25),A26raw=annualise(u26);
  if(!seat.employee||(A25===null&&A26raw===null)){pending.push(seat);out.set(seat.key,{seat,flags,working,act,sAvg});continue;}
  let base;
  if(u25.length<R.minMonths2025){
   const A26=A26raw??A25*(1+seg.g);base=A26*(1+seg.g);
   flags.push({code:'short2025',text:`Less than ${R.minMonths2025} months of ${Y0} history (${u25.length}): annualised ${Y1} × (1 + segment growth).`});
   working.push(`${Y1} estimate ${lydText(A26)}${A26raw===null?` (no ${Y1} months; ${Y0} × (1 + segment growth))`:` = YTD ${lydText(sum(u26.map(e=>e.v)))} ÷ ${pctText(share(s25,u26.map(e=>e.t%12+1)))} of the year (team ${Y0} seasonality)`}`,
    `${seg.text}`,`Forecast ${lydText(base)} = ${lydText(A26)} × (1 + ${pctText(seg.g)})`);
  }else{
   let A26=A26raw;if(A26===null){A26=A25*(1+seg.g);flags.push({code:'no2026',text:`No ${Y1} months: ${Y0} × (1 + segment growth) used as the ${Y1} estimate.`});}
   const gSeat=A25>0?A26/A25-1:seg.g,mix=R.seatGrowthWeight*gSeat+(1-R.seatGrowthWeight)*seg.g,g=clamp(mix,R.growthMin,R.growthMax);base=A26*(1+g);
   working.push(`${Y0} ${lydText(A25)}${u25.length<12?` (${u25.length} months ÷ ${pctText(share(s25,u25.map(e=>e.t%12+1)))} of the year)`:''}`,
    `${Y1} estimate ${lydText(A26)}${A26raw!==null?` = YTD ${lydText(sum(u26.map(e=>e.v)))} ÷ ${pctText(share(s25,u26.map(e=>e.t%12+1)))} of the year (team ${Y0} seasonality)`:''}`,
    `Seat growth ${pctText(gSeat)}; ${seg.text}`,
    `Growth used ${pctText(g)} = clamp(${R.seatGrowthWeight} × ${pctText(gSeat)} + ${(1-R.seatGrowthWeight).toFixed(2)} × ${pctText(seg.g)}, ${pctText(R.growthMin)}, ${pctText(R.growthMax)})`,
    `Forecast ${lydText(base)} = ${lydText(A26)} × (1 + ${pctText(g)})`);
  }
  const o=out.get(seat.key)||{seat,flags,working,act,sAvg};o.base=base;o.median=false;o.actual=sum([A25,A26raw].filter(v=>v!==null))/[A25,A26raw].filter(v=>v!==null).length;out.set(seat.key,o);
 }
 // ---- Forecast, second pass: vacant seats and people with no history take the median of their peers
 for(const seat of pending){
  const o=out.get(seat.key),rank=rankAt(seat,0),peers=list=>list.map(x=>out.get(x.key)).filter(x=>x&&x.base!==undefined&&!x.median).map(x=>x.base);
  const tries=[[`seats with rank ${rank||'—'} in this team`,input.seats.filter(x=>x.team===seat.team&&rankAt(x,0)===rank)],[`seats with rank ${rank||'—'} in ${seat.segment}`,input.seats.filter(x=>x.segment===seat.segment&&rankAt(x,0)===rank)],['seats in this team',input.seats.filter(x=>x.team===seat.team)]];
  let base=0,from='no comparable seat (0)';for(const [label,list] of tries){const v=peers(list);if(v.length){base=median(v);from=`median of ${v.length} ${label}`;break;}}
  o.base=base;o.median=true;
  o.flags.push(seat.employee?{code:'noHistory',text:'No history for this person: the median of comparable seats, with ramp-up.'}:{code:'vacant',text:`Vacant seat, planned hire ${MON[(seat.hireMonth||1)-1]} ${PY}${seat.hireMonth?'':' (not set: January)'}: the median of comparable seats, with ramp-up.`});
  o.working.push(`Forecast base ${lydText(base)}: ${from}`);
 }
 // ---- annual and monthly Forecast (seasonality × months active, × ramp-up for the median seats)
 for(const o of out.values()){
  const w=months12.map(i=>o.sAvg[i]*o.act[i].active*(o.median?o.act[i].ramp:1)),factor=sum(w);
  o.forecast=o.base*factor;
  if(Math.abs(factor-1)>1e-9)o.working.push(`× ${factor.toFixed(3)} for the months active in ${PY}${o.median?' with ramp-up':''} (seasonal weight) = ${lydText(o.forecast)}`);
  o.forecastMonths=spreadNearest(o.forecast,w);
 }
 // ---- seniority index: defaults, or from the data per segment when there are enough people at each rank
 const indexFor=new Map();
 for(const seg of new Set(input.seats.map(s=>s.segment))){
  const idx={...R.seniorityIndex},notes=[];
  if(R.indexFromData){const byRank={};for(const o of out.values())if(o.seat.segment===seg&&!o.median&&o.seat.employee){const r=rankAt(o.seat,0);(byRank[r]=byRank[r]||[]).push(o.actual);}
   const mid=byRank.Mid?.length>=R.indexMinPeople?median(byRank.Mid):null;
   for(const r of RANKS)if(mid&&byRank[r]?.length>=R.indexMinPeople){idx[r]=median(byRank[r])/mid;notes.push(`${r} ${idx[r].toFixed(2)} from ${byRank[r].length} people`);}}
  indexFor.set(seg,{idx,notes});
 }
 // ---- Prognosis: productivity per Executive Sales-equivalent over the basis, then each seat's index × availability × ramp
 const basisKey=s=>{const b=R.productivityBasis[s.segment]||'segment';return b==='team'?'team|'+s.team:b==='manager'&&s.manager?'manager|'+s.manager:b==='manager'?'team|'+s.team:'segment|'+s.segment;};
 const groups=new Map();
 for(const o of out.values()){const {idx}=indexFor.get(o.seat.segment);o.idx=months12.map(i=>idx[rankAt(o.seat,i)]??1);
  o.den=sum(months12.map(i=>o.idx[i]*o.act[i].active))/12;o.num=sum(months12.map(i=>o.idx[i]*o.act[i].active*o.act[i].ramp))/12;
  const k=basisKey(o.seat);if(!groups.has(k))groups.set(k,{forecast:0,den:0,n:0});const g=groups.get(k);g.forecast+=o.forecast;g.den+=o.den;g.n++;}
 for(const o of out.values()){
  const k=basisKey(o.seat),g=groups.get(k),P=g.den>0?g.forecast/g.den:0,[level,name]=k.split('|');
  o.prognosis=P*o.num;
  const w=months12.map(i=>o.sAvg[i]*o.idx[i]*o.act[i].active*o.act[i].ramp);
  o.prognosisMonths=spreadNearest(o.prognosis,w);
  const rank=rankAt(o.seat,0),promo=months12.find(i=>i>0&&rankAt(o.seat,i)!==rankAt(o.seat,i-1));
  o.pworking=[`P = ${lydText(g.forecast)} Forecast ÷ ${g.den.toFixed(2)} Executive Sales-equivalents (${level} ${level==='segment'?name:'basis'}, ${g.n} seats) = ${lydText(P)} per Executive Sales-equivalent`,
   `Seniority index ${o.idx[0].toFixed(2)} (${rank||'no rank'}${o.seat.rankAssumed?', assumed':''})${promo!==undefined?`, ${o.idx[promo].toFixed(2)} from ${MON[promo]} (${rankAt(o.seat,promo)})`:''}; availability ${sum(months12.map(i=>o.act[i].active))}/12; ramp-up ${(o.num/(o.den||1)).toFixed(2)}`,
   `Prognosis ${lydText(o.prognosis)} = ${lydText(P)} × ${o.num.toFixed(3)}`,...indexFor.get(o.seat.segment).notes.map(n=>'Index from the data: '+n)];
  o.pflags=[...(promo!==undefined?[{code:'promotion',text:`Rank changes in ${MON[promo]} ${PY}: the new index from then on.`}]:[]),...(o.num<o.den-1e-9?[{code:'ramp',text:'New hire: ramp-up applied.'}]:[]),...(o.seat.rankAssumed?[{code:'assumed',text:'The rank is assumed.'}]:[])];
 }
 const result=new Map();
 for(const [k,o] of out)result.set(k,{forecast:{annual:o.forecastMonths.reduce((a,b)=>a+b,0n),months:o.forecastMonths,working:o.working,flags:o.flags},
  prognosis:{annual:o.prognosisMonths.reduce((a,b)=>a+b,0n),months:o.prognosisMonths,working:o.pworking,flags:o.pflags},
  index:o.idx[0],rank:rankAt(o.seat,0),active:sum(months12.map(i=>o.act[i].active))});
 return result;
}
// Sum seats into a level, and the Seniority mix index of a set of seats (Σ index ÷ headcount).
export function sumSeats(list){const f=Array(12).fill(0n),p=Array(12).fill(0n);for(const x of list){x.forecast.months.forEach((v,i)=>f[i]+=v);x.prognosis.months.forEach((v,i)=>p[i]+=v);}
 return {forecast:{annual:f.reduce((a,b)=>a+b,0n),months:f},prognosis:{annual:p.reduce((a,b)=>a+b,0n),months:p},mix:list.length?sum(list.map(x=>x.index))/list.length:null,seats:list.length};}
