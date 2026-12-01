'use client';
// Locale for the planning-cycle screens: Arabic (RTL) or English (LTR). The choice is kept per browser; the page
// direction and language follow it. Numbers, money, percentages and dates are formatted for the locale.
// Formatting is display only: every authoritative number comes from the server as a decimal string.
import {createContext,useContext,useEffect,useMemo,useState} from 'react';
import {translate,roleLabel,gradeLabel} from '../lib/i18n/messages.mjs';

const Ctx=createContext(null);
const read=()=>{try{return localStorage.getItem('stap.locale')==='ar'?'ar':'en';}catch{return 'en';}};
export function LocaleProvider({children}){
 const [locale,setLocale]=useState('en');
 useEffect(()=>{setLocale(read());},[]);
 useEffect(()=>{document.documentElement.lang=locale;document.documentElement.dir=locale==='ar'?'rtl':'ltr';try{localStorage.setItem('stap.locale',locale);}catch{}},[locale]);
 const value=useMemo(()=>makeT(locale,setLocale),[locale]);
 return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
function makeT(locale,setLocale){
 const tag=locale==='ar'?'ar-LY':'en-GB';
 const t=(key,vars)=>translate(locale,key,vars);
 const num=(s,dp=2)=>{if(s===null||s===undefined||s==='')return t('common.na');const n=Number(s);return Number.isFinite(n)?n.toLocaleString(tag,{minimumFractionDigits:dp,maximumFractionDigits:dp}):t('common.na');};
 const money=(s,currency='LYD',dp=2)=>s===null||s===undefined||s===''?t('common.na'):`${num(s,dp)} ${currency}`;
 const pct=(s,dp=1)=>s===null||s===undefined||s===''?t('common.na'):`${num(s,dp)}%`;
 const date=s=>{if(!s)return t('common.na');const d=new Date(String(s).length===10?s+'T00:00:00Z':s);return d.toLocaleDateString(tag,{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});};
 const company=code=>t('company.'+code);
 const role=r=>roleLabel(locale,r),grade=g=>gradeLabel(locale,g);   // D-89: rank labels
 return {locale,dir:locale==='ar'?'rtl':'ltr',t,num,money,pct,date,company,role,grade,toggle:()=>setLocale(locale==='ar'?'en':'ar')};
}
export function useT(){return useContext(Ctx)||makeT('en',()=>{});}
export function LanguageToggle(){const {t,toggle}=useT();return <button type="button" className="ghost lang-toggle" onClick={toggle} aria-label="Language / اللغة">{t('app.language')}</button>;}
