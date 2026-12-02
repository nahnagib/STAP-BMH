'use client';
// The two Excel-style blocks of the 2026 plan workbook (finish-stap Step 3), shared by Split Target (slice 4, D-88)
// and Monthly Targets / My Target (slice 9, D-94): the 2-column info block and the monthly split
// (Month | % | Volume | Value, Total = the annual). Figures are the server's; `fmt` formats them, `hi` marks a month.
import {useT} from '../i18n.js';
import {D,fixed} from '../../lib/engine/decimal.mjs';

export function KvTable({rows,label}){
 const {t}=useT();
 return <table className="xl-kv" aria-label={label}><tbody>{rows.map(([k,v])=><tr key={k}><th scope="row">{t('split.info.'+k)}</th><td>{v}</td></tr>)}</tbody></table>;
}
export function MonthTable({months,total,unit,cur,fmt,vdp,hi=null,caption=null}){
 const {t,num}=useT(),allPct=months.every(m=>m.pct!==null&&m.pct!==undefined);
 return <table className="xl-mini">{caption?<caption>{caption}</caption>:null}
  <thead><tr><th scope="col">{t('split.col.month')}</th><th scope="col" className="n">{t('split.col.pct')}</th><th scope="col" className="n">{t('split.col.volume')}{unit?` (${unit})`:''}</th><th scope="col" className="n">{t('split.col.value')}{cur?` (${cur})`:''}</th></tr></thead>
  <tbody>{months.map(m=><tr key={m.month} className={hi===m.month?'xl-hi':undefined} aria-current={hi===m.month?'date':undefined}><th scope="row">{t('month.'+m.month)}</th><td className="n">{m.pct===null||m.pct===undefined?'—':num(fixed(D(m.pct),2),2)}</td><td className="n">{fmt(m.volume,vdp)}</td><td className="n">{fmt(m.value)}</td></tr>)}</tbody>
  <tfoot><tr><th scope="row">{t('alloc.total')}</th><td className="n">{allPct?num('100',2):'—'}</td><td className="n">{fmt(total.volume,vdp)}</td><td className="n">{fmt(total.value)}</td></tr></tfoot></table>;
}
