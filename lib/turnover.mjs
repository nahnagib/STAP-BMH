// Turnover events: a port of apply_events() in targets_model.py (the workbook's Turnover rules), as a pure
// function over an in-memory copy of the target lines, people and ranks. The database layer loads the state,
// applies one event, writes the difference in one transaction and logs it.
// No deficit roll-over: a replacement gets the seat's ORIGINAL plan from the effective month; the leaver's
// shortfall stays with the leader, manager and director (their target still includes the leaver's months).
// Vacant seat months have employee_key null (the workbook used placeholder keys 9001+ for them).
import {apportion,total} from './cascade.mjs';
export const EVENT_TYPES=['Resign','Replace','Transfer','NewSeat','RankChange','RemovePlaceholder','Handover'];
export const RANKS=['Junior','Mid','Senior','Lead'];
export class EventError extends Error{}
const pad=n=>String(n).padStart(2,'0');
export const ymOf=l=>`${l.year}-${pad(l.month)}`;
const dayBefore=date=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);};
const OPEN_END='2099-12-31';

// state: {lines:[{year,month,seat_key,team_key,employee_key,assignment_type,revenue:BigInt,volume:number|null}],
//         seats:Map(seat_key->team_key), employees:Map(key->{key,name,primary_role,status,hire_date,leave_date}),
//         ranks:[{employee_key,rank,valid_from,valid_to}]}
export function cloneState(s){return {lines:s.lines.map(l=>({...l})),seats:new Map(s.seats),employees:new Map([...s.employees].map(([k,v])=>[k,{...v}])),ranks:s.ranks.map(r=>({...r}))};}

// Share of each month in a year's total plan (all salesperson lines), as weights for new seats.
function seasonality(s,year){const w=Array(12).fill(0n);for(const l of s.lines)if(l.year===year)w[l.month-1]+=l.revenue;return w.every(x=>x===0n)?w.map(()=>1n):w;}
function teamAsp(s,team,year,month){let r=0n,v=0;for(const l of s.lines)if(l.team_key===team&&l.year===year&&l.month===month){r+=l.revenue;v+=l.volume||0;}return v?Number(r)/1000/v:null;}
const volumeAt=(revenue,asp)=>asp?Number(revenue)/1000/asp:null;
const lineAsp=l=>l.volume?Number(l.revenue)/1000/l.volume:null;

export function applyEvent(input,ev){
 const s=cloneState(input),ym=ev.effective_month;
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym||''))throw new EventError('EffectiveMonth must be YYYY-MM.');
 const start=ym+'-01',year=Number(ym.slice(0,4)),m0=Number(ym.slice(5));
 const keys=(ev.salesperson_keys||[]).map(Number),key=keys[0]??null;
 const touched=new Set(),from=l=>ymOf(l)>=ym;
 const mark=l=>{touched.add(l.team_key);return l;};
 const name=k=>s.employees.get(k)?.name||null;
 const leave=k=>{const e=s.employees.get(k);if(e){e.status='Left';e.leave_date=dayBefore(start);}};
 function ensureEmployee(k,nm,hire=null){
  const e=s.employees.get(k);if(e){if(hire)e.hire_date=hire;return;}
  if(!nm)throw new EventError(`Person ${k} is not on file. Give the person's name.`);
  s.employees.set(k,{key:k,name:nm,primary_role:'Salesperson',status:'Active',hire_date:hire,leave_date:null});
 }
 function setRank(k,rank){
  if(!rank)return;if(!RANKS.includes(rank))throw new EventError(`Rank ${rank} is not one of ${RANKS.join(', ')}.`);
  s.ranks=s.ranks.filter(r=>!(r.employee_key===k&&r.valid_from>=start));   // rows starting later are superseded
  for(const r of s.ranks)if(r.employee_key===k&&r.valid_to>=start)r.valid_to=dayBefore(start);
  s.ranks.push({employee_key:k,rank,valid_from:start,valid_to:OPEN_END});
 }
 const vacate=l=>{mark(l);l.employee_key=null;l.assignment_type='Vacant';};
 const personLines=k=>s.lines.filter(l=>l.employee_key===k&&from(l));
 function newSeatLines(team,seat,annual,k,type){
  if(!s.lines.some(l=>l.team_key===team)&&!ev.allowEmptyTeam)throw new EventError(`Team ${team} has no target lines to copy from.`);
  const w=seasonality(s,year),monthsLeft=[];for(let m=m0;m<=12;m++)monthsLeft.push(m);
  // AnnualTarget x that year's seasonality weights, for the months from EffectiveMonth (as the workbook).
  const want=annual*total(monthsLeft.map(m=>w[m-1]))/total(w);
  const parts=apportion(want,monthsLeft.map(m=>w[m-1]));
  s.seats.set(seat,team);
  monthsLeft.forEach((m,i)=>{const asp=teamAsp(s,team,year,m);s.lines.push(mark({year,month:m,seat_key:seat,team_key:team,employee_key:k,assignment_type:type,revenue:parts[i],volume:volumeAt(parts[i],asp),source:'turnover'}));});
 }
 const k=ev.event_type;
 if(k==='Resign'){
  const rows=personLines(key);if(!rows.length)throw new EventError(`Person ${key} has no target lines from ${ym}.`);
  rows.forEach(vacate);leave(key);
 }else if(k==='Replace'){
  if(key===null)throw new EventError('Replace needs the SalespersonKey of the new person.');
  let seat=ev.seat_keys?.[0]||null;
  if(!seat&&ev.replaces_key!=null){
   const old=Number(ev.replaces_key),held=s.lines.filter(l=>l.employee_key===old).sort((a,b)=>ymOf(a).localeCompare(ymOf(b)));
   if(!held.length)throw new EventError(`Person ${old} (ReplacesKey) has no target lines.`);
   seat=held.at(-1).seat_key;
   const still=s.lines.filter(l=>l.employee_key===old&&l.seat_key===seat&&from(l));
   if(still.length){still.forEach(vacate);leave(old);}   // the leader had not resigned yet: resign now
  }
  if(!seat)throw new EventError('Replace needs SeatKey or ReplacesKey.');
  ensureEmployee(key,name(key)||ev.person_name,start);
  const rows=s.lines.filter(l=>l.seat_key===seat&&from(l)&&l.assignment_type==='Vacant');
  if(!rows.length)throw new EventError(`Seat ${seat} has no vacant months from ${ym}.`);
  for(const l of rows){mark(l);l.employee_key=key;l.assignment_type='Replacement';}
  setRank(key,ev.new_rank);
 }else if(k==='Transfer'){
  const team=ev.new_team_key;if(!team)throw new EventError('Transfer needs NewSalesTeamKey.');
  const rows=personLines(key);if(!rows.length)throw new EventError(`Person ${key} has no target lines from ${ym}.`);
  const seat=`${team}-S${key}`;
  if(ev.annual_target!=null){rows.forEach(vacate);newSeatLines(team,seat,BigInt(ev.annual_target),key,'Transfer-In');}
  else{
   const months=new Set();for(const l of rows){if(months.has(ymOf(l)))throw new EventError(`Person ${key} holds two seats in ${ymOf(l)}; transfer them one at a time with AnnualTarget_Revenue.`);months.add(ymOf(l));}
   s.seats.set(seat,team);
   for(const l of rows){mark(l);l.seat_key=seat;l.team_key=team;l.assignment_type='Transfer-In';mark(l);}
  }
  setRank(key,ev.new_rank);
 }else if(k==='NewSeat'){
  const team=ev.new_team_key;if(!team||ev.annual_target==null)throw new EventError('NewSeat needs NewSalesTeamKey and AnnualTarget_Revenue.');
  const n=1+[...s.seats.keys()].filter(x=>x.startsWith(team+'-N')).length,seat=`${team}-N${n}`;
  if(key===null)newSeatLines(team,seat,BigInt(ev.annual_target),null,'Vacant');
  else{ensureEmployee(key,name(key)||ev.person_name,start);newSeatLines(team,seat,BigInt(ev.annual_target),key,'NewSeat');setRank(key,ev.new_rank);}
 }else if(k==='RemovePlaceholder'){
  const rows=personLines(key);if(!rows.length)throw new EventError(`Person ${key} has no target lines from ${ym}.`);
  rows.forEach(vacate);
  if(!s.lines.some(l=>l.employee_key===key)){s.employees.delete(key);s.ranks=s.ranks.filter(r=>r.employee_key!==key);}
 }else if(k==='Handover'){
  // Rule B: the leaver's months carry what the leaver achieved; the joiner(s) share (seat annual - achieved)
  // equally over the remaining months, each spread by the seat's own monthly plan. Seat total = annual.
  const seats=ev.seat_keys||[];
  if(!seats.length||ev.replaces_key==null||!keys.length||ev.leaver_achieved==null)throw new EventError('Handover needs SeatKey, ReplacesKey (leaver), SalespersonKey (joiner, or several) and LeaverAchieved_Revenue.');
  const inYear=sk=>s.lines.filter(l=>l.year===year&&l.seat_key===sk);
  for(const sk of seats)if(!inYear(sk).length)throw new EventError(`Seat ${sk} has no ${year} target lines.`);
  const main=seats[0];
  for(const sk of seats.slice(1)){   // merge extra seats into the first one, month by month, then drop them
   for(const l of inYear(sk)){const t=s.lines.find(x=>x.year===year&&x.seat_key===main&&x.month===l.month);if(!t)throw new EventError(`Seat ${main} has no month ${l.month} to merge ${sk} into.`);t.revenue+=l.revenue;mark(t);mark(l);}
   s.lines=s.lines.filter(l=>!(l.year===year&&l.seat_key===sk));
  }
  const rows=inYear(main).sort((a,b)=>a.month-b.month),plan=new Map(rows.map(l=>[l.month,l.revenue])),asp=new Map(rows.map(l=>[l.month,lineAsp(l)]));
  const before=rows.filter(l=>l.month<m0),after=rows.filter(l=>l.month>=m0);
  if(total(before.map(l=>l.revenue))<=0n||total(after.map(l=>l.revenue))<=0n)throw new EventError(`Seat ${main} needs plan in months before and from ${ym}.`);
  const annual=ev.seat_annual!=null?BigInt(ev.seat_annual):total(rows.map(l=>l.revenue)),achieved=BigInt(ev.leaver_achieved);
  const remainder=annual-achieved;if(remainder<0n)throw new EventError('The leaver achieved more than the seat\'s annual target.');
  const leaver=Number(ev.replaces_key);
  apportion(achieved,before.map(l=>plan.get(l.month))).forEach((v,i)=>{const l=mark(before[i]);l.revenue=v;l.employee_key=leaver;l.assignment_type='Planned';l.volume=volumeAt(v,asp.get(l.month));});
  const shares=apportion(remainder,keys.map(()=>1n));
  keys.forEach((jk,j)=>{
   ensureEmployee(jk,name(jk)||(ev.person_name||'').split(';')[j]?.trim());
   apportion(shares[j],after.map(l=>plan.get(l.month))).forEach((v,i)=>{
    const src=after[i];
    if(j===0){mark(src);src.revenue=v;src.employee_key=jk;src.assignment_type='Replacement';src.volume=volumeAt(v,asp.get(src.month));}
    else{const seat=`${main}-J${jk}`;s.seats.set(seat,src.team_key);s.lines.push(mark({...src,seat_key:seat,revenue:v,employee_key:jk,assignment_type:'Replacement',volume:volumeAt(v,asp.get(src.month)),source:'turnover'}));}
   });
  });
  if(!s.lines.some(l=>l.employee_key===leaver&&from(l))){leave(leaver);for(const r of s.ranks)if(r.employee_key===leaver&&r.valid_to>=start)r.valid_to=dayBefore(start);}
  for(const jk of keys){
   if(!s.lines.some(l=>l.employee_key===jk&&ymOf(l)<ym)){   // new to the company
    s.employees.get(jk).hire_date=start;for(const r of s.ranks)if(r.employee_key===jk&&r.valid_from<start)r.valid_from=start;
   }
   setRank(jk,ev.new_rank);
  }
 }else if(k==='RankChange'){
  if(key===null||!ev.new_rank)throw new EventError('RankChange needs SalespersonKey and NewRank.');
  if(!s.employees.has(key))throw new EventError(`Person ${key} is not on file.`);
  setRank(key,ev.new_rank);
 }else throw new EventError(`Unknown event type ${k}. Use one of ${EVENT_TYPES.join(', ')}.`);
 return {state:s,teams:[...touched].filter(Boolean)};
}

// The difference between two states, keyed by seat and month: what the database must insert, update, delete.
export function diffLines(before,after){
 const id=l=>`${l.seat_key}|${l.year}|${l.month}`,old=new Map(before.map(l=>[id(l),l])),neu=new Map(after.map(l=>[id(l),l]));
 const same=(a,b)=>a.employee_key===b.employee_key&&a.assignment_type===b.assignment_type&&a.revenue===b.revenue&&a.volume===b.volume;
 return {insert:[...neu].filter(([k])=>!old.has(k)).map(([,l])=>l),
  update:[...neu].filter(([k,l])=>old.has(k)&&!same(old.get(k),l)).map(([,l])=>l),
  delete:[...old].filter(([k])=>!neu.has(k)).map(([,l])=>l)};
}
