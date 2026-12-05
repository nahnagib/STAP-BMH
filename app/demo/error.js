'use client';
// D-153: when a page fails, a way back — "Back to my demo" (/demo/app) — besides Try again. Both languages (the page
// may fail before the language is known).
import {translate} from '../../lib/i18n/messages.mjs';
export default function ErrorPage({reset}){
 const t=k=>translate('en',k),a=k=>translate('ar',k);
 return <main className="error-page" style={{maxWidth:560,margin:'12vh auto',padding:'0 16px',fontFamily:'system-ui,sans-serif'}}>
  <h1>{t('err.page.title')}</h1><p>{t('err.page.body')}</p>
  <p dir="rtl" lang="ar"><strong>{a('err.page.title')}</strong> {a('err.page.body')}</p>
  <p style={{display:'flex',gap:12,flexWrap:'wrap'}}>
   <a className="primary" href="/demo/app" style={{padding:'8px 14px',border:'1px solid currentColor',borderRadius:6}}>{t('err.page.backDemo')} · {a('err.page.backDemo')}</a>
   <button type="button" onClick={()=>reset?.()} style={{padding:'8px 14px'}}>{t('err.page.retry')} · {a('err.page.retry')}</button></p>
 </main>;
}
