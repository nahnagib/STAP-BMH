'use client';
// Reports in the signed-in role's scope. Every row is a sum of the lines below it (golden rule).
import {useCallback,useEffect,useState} from 'react';
import {lydTable} from '../lib/format.mjs';
import {gradeLabel} from '../lib/i18n/messages.mjs';
const rankName=r=>r&&r!=='No rank'?gradeLabel('en',r):r;   // D-89: rank display labels
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const indent={group:0,segment:1,manager:2,team:3};
export function LevelTable({rows,cols=MONTHS,cell=(r,i)=>lydTable(r.months[i]),total=r=>lydTable(r.annual),totalLabel='Year',extra}){
 return <div className="table-wrap"><table className="grid"><thead><tr><th>Level</th>{cols.map(c=><th key={c} className="num">{c}</th>)}<th className="num">{totalLabel}</th>{extra?extra.head:null}</tr></thead><tbody>
  {rows.map((r,k)=><tr key={k} className={r.level==='team'?'':'total-row'}><td style={{paddingLeft:12+indent[r.level]*18}}>{r.level==='team'?r.name:<strong>{r.name}</strong>}<small className="cell-note">{{group:'Group',segment:'Segment',manager:'Senior Manager',team:'Team'}[r.level]}</small></td>
   {cols.map((_,i)=><td key={i} className="num">{cell(r,i)}</td>)}<td className="num"><strong>{total(r)}</strong></td>{extra?extra.row(r):null}</tr>)}
  {!rows.length?<tr><td colSpan={cols.length+2} className="empty">No data in your scope for this year.</td></tr>:null}
 </tbody></table></div>;
}
function Targets({api}){
 const [year,setYear]=useState(2026),[d,setD]=useState(null),[error,setError]=useState('');
 useEffect(()=>{setD(null);api('reports/targets?year='+year).then(setD).catch(e=>setError(e.message));},[api,year]);
 return <section className="panel"><div className="panel-head"><h2>Targets by level · {year}</h2><div className="actions">{[2025,2026,2027].map(y=><button key={y} className={year===y?'active':''} onClick={()=>setYear(y)}>{y}</button>)}</div></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  {d?<LevelTable rows={d.rows}/>:<div className="ps-skeleton" style={{height:160}}/>}
  <div className="footnote">{d?.note} 2027 shows the targets after the CEO's approval.</div></section>;
}
const pct=v=>v===null||v===undefined?'—':v.toFixed(1)+'%';
const LEVEL_NAME={group:'Group',segment:'Segment',manager:'Senior Manager',team:'Team'};
function Actuals({api}){
 const [year,setYear]=useState(2026),[d,setD]=useState(null),[error,setError]=useState('');
 useEffect(()=>{setD(null);api('reports/actuals?year='+year).then(setD).catch(e=>setError(e.message));},[api,year]);
 return <section className="panel"><div className="panel-head"><h2>Actual vs target · {year}{d?.lastActualMonth?' · YTD to '+MONTHS[d.through-1]:''}</h2><div className="actions">{[2025,2026,2027].map(y=><button key={y} className={year===y?'active':''} onClick={()=>setYear(y)}>{y}</button>)}</div></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  {!d?<div className="ps-skeleton" style={{height:160}}/>:!d.lastActualMonth?<div className="panel-body"><p className="notice">No actuals for {year} in your scope yet. The Admin imports them under Admin setup → Sales history.</p></div>:
  <div className="table-wrap"><table className="grid"><thead><tr><th>Level</th><th className="num">Target YTD</th><th className="num">Actual YTD</th><th className="num">Variance YTD</th><th className="num">Achievement</th><th className="num">Target {year}</th></tr></thead><tbody>
   {d.rows.map((r,k)=><tr key={k} className={r.level==='team'?'':'total-row'}><td style={{paddingLeft:12+indent[r.level]*18}}>{r.level==='team'?r.name:<strong>{r.name}</strong>}<small className="cell-note">{LEVEL_NAME[r.level]}</small></td>
    <td className="num">{lydTable(r.targetYtd)}</td><td className="num">{lydTable(r.actualYtd)}</td><td className={'num'+(Number(r.varianceYtd)<0?' cell-warn':'')}>{lydTable(r.varianceYtd)}</td><td className="num">{pct(r.achievement)}</td><td className="num">{lydTable(r.targetYear)}</td></tr>)}
  </tbody></table></div>}
  <div className="footnote">{d?.note}</div></section>;
}
function Prognosis({api}){
 const [d,setD]=useState(null),[error,setError]=useState('');
 useEffect(()=>{api('reports/prognosis').then(setD).catch(e=>setError(e.message));},[api]);
 if(error)return <div className="notice error" role="alert">{error}</div>;
 if(!d)return <div className="ps-skeleton" style={{height:160}}/>;
 const plural=n=>n===1?'':'s';
 return <><section className="panel"><div className="panel-head"><h2>Achievement by rank</h2></div><div className="table-wrap"><table><thead><tr><th>Rank</th><th className="num">Person-months</th><th className="num">… with an assumed rank</th><th className="num">Achievement</th></tr></thead><tbody>
  {d.byRank.map(r=><tr key={r.rank}><td><strong>{rankName(r.rank)}</strong></td><td className="num">{r.personMonths}</td><td className="num">{r.assumedMonths||'—'}</td><td className="num">{pct(r.achievement)}</td></tr>)}
  {!d.byRank.length?<tr><td colSpan={4} className="empty">No months with both an actual and a target yet. Import sales history first.</td></tr>:null}</tbody></table></div></section>
 <section className="panel"><div className="panel-head"><h2>By rank and months in seat</h2></div><div className="table-wrap"><table><thead><tr><th>Rank</th><th>Months in seat</th><th className="num">Person-months</th><th className="num">Actual · LYD</th><th className="num">Target · LYD</th><th className="num">Achievement</th></tr></thead><tbody>
  {d.rows.map((r,k)=><tr key={k}><td>{rankName(r.rank)}{r.assumedMonths?<small className="cell-note">{r.assumedMonths} month{plural(r.assumedMonths)} with an assumed rank</small>:null}</td><td>{r.bucket}</td><td className="num">{r.personMonths}</td><td className="num">{lydTable(r.actual)}</td><td className="num">{lydTable(r.target)}</td><td className="num">{pct(r.achievement)}</td></tr>)}</tbody></table></div>
  {d.assumed.length?<div className="panel-body"><div className="notice warning">Assumed, not recorded: {d.assumed.map(a=>a.name+' ('+rankName(a.rank)+', '+a.months+' month'+plural(a.months)+')').join(', ')}. The owner set these ranks because Rank_History had none.</div></div>:null}
  <div className="footnote">{d.note}</div></section></>;
}
function Forecast({api,role}){
 const [d,setD]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState(null),[y,setY]=useState(0);
 const load=useCallback(()=>api('reports/forecast').then(setD).catch(e=>setError(e.message)),[api]);
 useEffect(()=>{load();},[load]);
 if(!d)return <div className="ps-skeleton" style={{height:160}}/>;
 const yr=d.years?.[y];
 async function runNow(){setBusy(true);setError('');try{await api('forecast/run',{method:'POST',data:{}});await load();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <section className="panel"><div className="panel-head"><h2>Forecast{d.run?' · from actuals up to '+d.run.asOf:''}</h2><div className="actions">{(d.years||[]).map((x,i)=><button key={x.year} className={y===i?'active':''} onClick={()=>setY(i)}>{x.year}</button>)}{role==='Admin'?<button className="primary" disabled={busy} onClick={runNow}>Run forecast now</button>:null}</div></div>
  {error?<div className="notice error" role="alert">{error}</div>:null}
  {!d.run?<div className="panel-body"><p className="notice">No forecast yet. {role==='Admin'?'Import sales history, then run the forecast.':'The Admin runs it after importing sales history.'}</p></div>:<>
   <div className="panel-body"><p className="sub">Each team-month = <strong>base × seasonality × trend × rank mix</strong>. Base: the team's average deseasonalised monthly actual over its last 12 months. Seasonality: its company and segment's history (each month ÷ that year's monthly average), or the target pattern where there is no history. Trend: last 3 months ÷ base, limited to 0.80…1.25. Rank mix: rank achievement of the current seats vs the team's history. Click How on a team to see every factor.</p></div>
   {yr?<LevelTable rows={yr.rows} extra={{head:<th/>,row:r=>r.level==='team'?<td><button onClick={()=>setOpen(open===r.key?null:r.key)}>{open===r.key?'Hide':'How'}</button></td>:<td/>}}/>:null}
   {open&&yr?<div className="table-wrap"><table><thead><tr><th>Month</th><th className="num">Forecast · LYD</th><th className="num">Base</th><th className="num">Seasonality</th><th className="num">Trend</th><th className="num">Rank mix</th><th>Notes</th></tr></thead><tbody>
    {d.detail.filter(x=>x.team===open&&x.year===yr.year).map((x,k)=>{const e=x.explanation;return <tr key={k}><td>{MONTHS[x.month-1]} {x.year}</td><td className="num"><strong>{lydTable(x.value)}</strong></td><td className="num">{lydTable(e.base.value)}<small className="cell-note">{e.base.months} months, {e.base.from}…{e.base.to}</small></td><td className="num">{e.seasonality.index.toFixed(3)}<small className="cell-note">{e.seasonality.source}</small></td><td className="num">{e.trend.factor.toFixed(3)}</td><td className="num">{e.rankMix.factor.toFixed(3)}</td><td className="wrap"><small>{e.trend.note}; {e.rankMix.note}. Seats: {e.rankMix.currentSeats.join(', ')||'none'}</small></td></tr>;})}
   </tbody></table></div>:null}</>}
  <div className="footnote">{d.note}</div></section>;
}
export const REPORT_TABS=[['targets','Targets by level',Targets],['actuals','Actual vs target',Actuals],['prognosis','Rank prognosis',Prognosis],['forecast','Forecast',Forecast]];
export default function ReportsPage({api,role,tabs=REPORT_TABS}){
 const [tab,setTab]=useState(tabs[0][0]);const T=tabs.find(t=>t[0]===tab)[2];
 return <><div className="pagehead"><div><h1>Reports</h1><div className="sub">Your scope only. Totals are sums of the lines below them.</div></div></div>
  <div className="tabs">{tabs.map(([k,l])=><button key={k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{l}</button>)}</div><T api={api} role={role}/></>;
}
