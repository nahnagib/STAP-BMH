'use client';
// Admin setup: organisation (teams, team leaders with dates, scope rules) and planning rules.
import {DateInput} from './ux.js';
import {useCallback,useEffect,useState} from 'react';
import {useT} from './i18n.js';
import {SUGGEST_TYPES} from '../lib/cascade.mjs';
import {evenBp,formatPct,parsePct,bpComplete} from '../lib/monthly.mjs';
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const today=()=>new Date().toISOString().slice(0,10);
export function OrgPanel({api}){
 const {t}=useT();
 const [d,setD]=useState(null),[error,setError]=useState(''),[msg,setMsg]=useState(''),[add,setAdd]=useState(null),[lead,setLead]=useState(null),[edit,setEdit]=useState(null);
 const load=useCallback(async()=>{try{setD(await api('org'));}catch(e){setError(e.message);}},[api]);
 useEffect(()=>{load();},[load]);
 async function run(fn,done){setError('');setMsg('');try{await fn();setMsg(done);await load();}catch(e){setError(e.message);}}
 if(!d)return <div className="ps-skeleton" style={{height:200}}/>;
 const current=t=>t.leaders.find(l=>l.from.slice(0,10)<=today()&&l.to.slice(0,10)>=today());
 return <>
  {error?<div className="notice error" role="alert">{error}</div>:null}{msg?<div className="notice success" role="status">{msg}</div>:null}
  <section className="panel"><div className="panel-head"><h2>{t('setup.h.teams',{n:d.teams.length})}</h2><div className="actions"><button className="primary" onClick={()=>setAdd({key:'',name:'',segment:'B2C',region:'East',city:''})}>Add a team</button></div></div>
   {add?<div className="panel-body filter-grid">
    <div className="field"><label htmlFor="t-key">Team key</label><input id="t-key" placeholder="MJ-BEN-BC-08" value={add.key} onChange={e=>setAdd({...add,key:e.target.value})}/></div>
    <div className="field"><label htmlFor="t-name">Name</label><input id="t-name" value={add.name} onChange={e=>setAdd({...add,name:e.target.value})}/></div>
    <div className="field"><label htmlFor="t-seg">Segment</label><select id="t-seg" value={add.segment} onChange={e=>setAdd({...add,segment:e.target.value})}>{d.segments.map(s=><option key={s}>{s}</option>)}</select></div>
    <div className="field"><label htmlFor="t-reg">Region</label><select id="t-reg" value={add.region} onChange={e=>setAdd({...add,region:e.target.value})}>{d.regions.map(s=><option key={s}>{s}</option>)}</select></div>
    <div className="field"><label htmlFor="t-city">City (optional)</label><input id="t-city" value={add.city} onChange={e=>setAdd({...add,city:e.target.value})}/></div>
    <div className="field"><label>&nbsp;</label><div className="actions"><button onClick={()=>setAdd(null)}>Cancel</button><button className="primary" onClick={()=>run(async()=>{await api('org/teams',{method:'POST',data:add});setAdd(null);},'Team added. It falls under its Senior Manager and Director by the scope rules.')}>Add</button></div></div>
    <p className="sub">The key's first part sets the company (MJ = Majaal, TK = Tika). Only selling B2B and B2C teams are part of STAP.</p></div>:null}
   <div className="table-wrap"><table><thead><tr><th>Team</th><th>Company · segment</th><th>Region · city</th><th>{t('acc.role.TeamLeader')}</th><th>{t('acc.role.SalesManager')} (rule)</th><th>Director</th><th>Status</th><th/></tr></thead><tbody>
    {d.teams.map(t=>{const l=current(t);return <tr key={t.key}><td>{edit?.key===t.key?<input aria-label="Team name" value={edit.name} onChange={e=>setEdit({...edit,name:e.target.value})}/>:<strong>{t.display_name}</strong>}<small className="cell-note">{t.key}</small></td><td>{t.company} · {t.segment}</td>
     <td>{t.region} · {edit?.key===t.key?<input aria-label="City" value={edit.city||''} onChange={e=>setEdit({...edit,city:e.target.value})}/>:(t.city||'—')}</td>
     <td>{l?l.name:<span className="muted">None</span>}{t.leaders.length?<small className="cell-note">{t.leaders.map(x=>`${x.name} ${x.from.slice(0,10)} → ${x.to.slice(0,10)==='2099-12-31'?'open':x.to.slice(0,10)}`).join('; ')}</small>:null}</td>
     <td>{t.sales_manager||<span className="muted">{t.segment==='B2C'?'— (B2C)':'None'}</span>}</td><td>{t.director}</td><td>{t.active?<span className="badge">Active</span>:<span className="badge neutral">Inactive</span>}</td>
     <td><div className="actions">{edit?.key===t.key?<><button onClick={()=>setEdit(null)}>Cancel</button><button className="primary" onClick={()=>run(async()=>{await api('org/teams/'+t.key,{method:'POST',data:{name:edit.name,city:edit.city}});setEdit(null);},'Team saved.')}>Save</button></>
      :<><button onClick={()=>setEdit({key:t.key,name:t.display_name,city:t.city})}>Edit</button><button onClick={()=>setLead({team:t.key,name:t.display_name,employee:l?.employee??'',from:today()})}>Manager…</button>
      <button className={t.active?'danger':''} onClick={()=>run(()=>api('org/teams/'+t.key,{method:'POST',data:{active:!t.active}}),t.active?'Set inactive: it keeps its history and gets no new targets.':'Reactivated.')}>{t.active?'Set inactive':'Reactivate'}</button></>}</div></td></tr>;})}
   </tbody></table></div></section>
  {lead?<section className="panel"><div className="panel-head"><h2>{t('setup.h.leader',{name:lead.name})}</h2></div><div className="panel-body filter-grid">
   <div className="field"><label htmlFor="l-emp">Person</label><select id="l-emp" value={lead.employee} onChange={e=>setLead({...lead,employee:e.target.value})}><option value="">No Manager</option>{d.people.filter(p=>p.status==='Active').map(p=><option key={p.key} value={p.key}>{p.name} ({p.key})</option>)}</select></div>
   <div className="field"><label htmlFor="l-from">From (ValidFrom)</label><DateInput id="l-from" value={lead.from} onChange={v=>setLead({...lead,from:(v??'')})}/></div>
   <div className="field"><label>&nbsp;</label><div className="actions"><button onClick={()=>setLead(null)}>Cancel</button><button className="primary" onClick={()=>run(async()=>{await api('org/team-leaders',{method:'POST',data:{team:lead.team,employee:lead.employee===''?null:Number(lead.employee),from:lead.from}});setLead(null);},'Manager saved. A new Manager gets a login; issue the password under Accounts.')}>Save</button></div></div>
   <p className="sub">The current Manager's period ends the day before. Without a Manager, the next level up splits the team to seats.</p></div></section>:null}
  <section className="panel"><div className="panel-head"><h2>{t('setup.h.scopeRules')}</h2></div><div className="table-wrap"><table><thead><tr><th>Person</th><th>Role</th><th>Covers</th><th>From</th></tr></thead><tbody>
   {d.directors.map((x,i)=><tr key={'d'+i}><td>{x.name}</td><td>Director</td><td>{x.segment}, both companies</td><td>{String(x.valid_from).slice(0,10)}</td></tr>)}
   {d.rules.map((x,i)=><tr key={'m'+i}><td>{x.name}</td><td>{t('acc.role.SalesManager')}</td><td>{x.company} {x.segment} · {x.region}</td><td>{String(x.valid_from).slice(0,10)}</td></tr>)}
  </tbody></table></div><div className="footnote">Rule-based: a new team with the same company, segment and region falls under the Senior Manager automatically. B2C has no Senior Managers.</div></section>
 </>;
}
// Forecast and Prognosis coefficients (lib/projection.mjs). Each field: [key, label, hint].
const PROJ=[['seatGrowthWeight',"Weight of the seat's own growth",'0.5 = half seat, half segment'],['growthMin','Lowest growth used','−0.15 = −15%'],['growthMax','Highest growth used','0.25 = +25%'],
 ['minMonths2025','Months of 2025 history needed','fewer: 2026 × (1 + segment growth)'],['outlierMultiple','Outlier month (× median month)','left out before annualising'],
 ['ramp1Months','Ramp-up step 1 · months',''],['ramp1','Ramp-up step 1 · factor','0.4 = 40%'],['ramp2Months','Ramp-up step 2 · months',''],['ramp2','Ramp-up step 2 · factor','0.7 = 70%'],
 ['blendForecast','Blended · Forecast weight','with Prognosis = 1'],['blendPrognosis','Blended · Prognosis weight',''],['indexMinPeople','People per rank for a data index','']];
function ProjectionRules({p,set}){
 const {grade}=useT(),f=(k,v)=>set({...p,[k]:v});
 return <><h3>Forecast and Prognosis</h3><div className="filter-grid">
  {PROJ.map(([k,l,h])=><div className="field" key={k}><label htmlFor={'p-'+k}>{l}</label><input id={'p-'+k} inputMode="decimal" value={p[k]} onChange={e=>f(k,e.target.value)}/>{h?<small className="cell-note">{h}</small>:null}</div>)}
  {['Junior','Mid','Senior','Lead'].map(k=><div className="field" key={k}><label htmlFor={'i-'+k}>Seniority index · {grade(k)}</label><input id={'i-'+k} inputMode="decimal" value={p.seniorityIndex[k]} onChange={e=>set({...p,seniorityIndex:{...p.seniorityIndex,[k]:e.target.value}})}/></div>)}
  {['B2B','B2C'].map(k=><div className="field" key={k}><label htmlFor={'b-'+k}>Productivity basis · {k}</label><select id={'b-'+k} value={p.productivityBasis[k]} onChange={e=>set({...p,productivityBasis:{...p.productivityBasis,[k]:e.target.value}})}><option value="team">Branch / team</option><option value="manager">Senior Manager</option><option value="segment">Segment</option></select></div>)}
 </div>
 <label className="checkrow"><input type="checkbox" checked={p.outliersOn} onChange={e=>f('outliersOn',e.target.checked)}/> Leave out outlier months (one-off deals) before annualising</label>
 <label className="checkrow"><input type="checkbox" checked={p.indexFromData} onChange={e=>f('indexFromData',e.target.checked)}/> Work the seniority index out from the 2025–2026 actuals, per segment, where a rank has enough people</label></>;
}
export function RulesPanel({api}){
 const {t,grade}=useT();
 const [r,setR]=useState(null),[error,setError]=useState(''),[msg,setMsg]=useState('');
 useEffect(()=>{api('rules').then(setR).catch(e=>setError(e.message));},[api]);
 if(!r)return <div className="ps-skeleton" style={{height:160}}/>;
 const RANKS=['Junior','Mid','Senior','Lead'];
 return <section className="panel"><div className="panel-head"><h2>{t('setup.tab.rules')}</h2></div><div className="panel-body">
  {error?<div className="notice error" role="alert">{error}</div>:null}{msg?<div className="notice success" role="status">{msg}</div>:null}
  <div className="filter-grid">
   <div className="field"><label htmlFor="r-tol">Value tolerance · LYD</label><input id="r-tol" value={r.tolerance} onChange={e=>setR({...r,tolerance:e.target.value})}/></div>
   <div className="field"><label htmlFor="r-sug">Suggest split default</label><select id="r-sug" value={r.suggestDefault} onChange={e=>setR({...r,suggestDefault:e.target.value})}>{Object.entries(SUGGEST_TYPES).map(([k,l])=><option key={k} value={k}>{l[0].toUpperCase()+l.slice(1)}</option>)}</select></div>
   {RANKS.map(k=><div className="field" key={k}><label htmlFor={'w-'+k}>Rank weight · {grade(k)}</label><input id={'w-'+k} value={r.rankWeights[k]??1} onChange={e=>setR({...r,rankWeights:{...r.rankWeights,[k]:e.target.value}})}/></div>)}
  </div>
  <label className="checkrow"><input type="checkbox" checked={r.requireGroupSplit} onChange={e=>setR({...r,requireGroupSplit:e.target.checked})}/> Every send to the CCO also checks the Group split (B2B + B2C = Group target), so a sent segment's number cannot change later</label>
  <ProjectionRules p={r.projection} set={projection=>setR({...r,projection})}/>
  <h3>Saved monthly patterns</h3>
  <p className="sub">Offered in every split table under Monthly pattern. The 12 months must add up to 100% (± 0.01%).</p>
  <div className="table-wrap"><table className="grid split-grid"><thead><tr><th>Name</th>{MONTHS.map(m=><th key={m} className="num">{m} %</th>)}<th className="num">Total</th><th/></tr></thead><tbody>
   {r.patterns.map((p,i)=>{const bp=p.pct.map(parsePct),okT=bp.every(x=>x!==null)&&bpComplete(bp),sum=bp.reduce((a,b)=>a+(b??0n),0n);
    const set=f=>setR({...r,patterns:r.patterns.map((x,j)=>j===i?f(x):x)});
    return <tr key={i}><td><input aria-label="Pattern name" value={p.name} onChange={e=>set(x=>({...x,name:e.target.value}))}/></td>
     {p.pct.map((v,m)=><td key={m} className="num"><input aria-label={`${p.name||'Pattern'} ${MONTHS[m]} %`} className="pct" inputMode="decimal" value={v} onChange={e=>set(x=>({...x,pct:x.pct.map((y,k)=>k===m?e.target.value:y)}))}/></td>)}
     <td className={'num'+(okT?'':' cell-warn')}><strong>{formatPct(sum)}%</strong></td><td><button onClick={()=>setR({...r,patterns:r.patterns.filter((_,j)=>j!==i)})}>Remove</button></td></tr>;})}
   {!r.patterns.length?<tr><td colSpan={15} className="empty">No saved patterns yet.</td></tr>:null}
  </tbody></table></div>
  <div className="actions"><button onClick={()=>setR({...r,patterns:[...r.patterns,{name:'',pct:evenBp().map(formatPct)}]})}>Add a pattern</button></div>
  <div className="actions"><button className="primary" onClick={async()=>{setError('');setMsg('');try{await api('rules',{method:'POST',data:r});setMsg('Planning rules saved.');}catch(e){setError(e.message);}}}>Save rules</button></div>
  <ul className="changes">
   <li>Every split (Group → segments → senior managers → teams → seats) must be within ± the tolerance of its target in every month and for the year before it is released or submitted.</li>
   <li>Suggest split shares a target by last year's plan of each line; a new seat without last year's plan gets the average, scaled by its rank weight. With "Rank weights" the shares follow the rank weights only.</li>
   <li>Approval: Manager → Senior Manager → Director → Admin (consistency check) → CCO → CFO → CEO. A rejection goes back one level with a comment. Changing an approved number reopens only its branch.</li>
  </ul></div></section>;
}
