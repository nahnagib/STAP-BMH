// CR-05: the one place that turns numbers into text for the screens (browser-safe).
// Money is held as integer milli-LYD (BigInt) everywhere; strings such as "26996000.000" are LYD.
const LIMIT=15;
// Accepts BigInt milli-LYD, or a LYD decimal string/number. Null when unavailable.
export function toMilli(v){
 if(v===null||v===undefined||v==='')return null;
 if(typeof v==='bigint')return v;
 const s=String(v).trim(),neg=s.startsWith('-'),t=neg?s.slice(1):s;
 const m=/^(\d+)(?:\.(\d+))?$/.exec(t);if(!m||m[1].length>LIMIT)return null;
 const frac=(m[2]||'').padEnd(4,'0');let n=BigInt(m[1])*1000n+BigInt(frac.slice(0,3));if(Number(frac[3])>=5)n+=1n;
 return neg?-n:n;
}
const abs=n=>n<0n?-n:n;
const groups=n=>n.toLocaleString('en');
// Whole LYD, half away from zero.
const wholeLyd=milli=>{const a=abs(milli),w=(a+500n)/1000n;return milli<0n?-w:w;};
// Table values: whole LYD with thousand separators, no decimals ("39,999,600").
export function lydTable(v){const m=toMilli(v);if(m===null)return '—';const w=wholeLyd(m);return (w<0n?'-':'')+groups(abs(w));}
// The exact figure for tooltips ("39,999,600.000 LYD").
export function lydExact(v){const m=toMilli(v);if(m===null)return null;const a=abs(m);return (m<0n?'-':'')+groups(a/1000n)+'.'+String(a%1000n).padStart(3,'0')+' LYD';}
// Plain amounts in sentences and tooltips (UX redesign, D-84): thousands separators, at most 2 decimals, no ".00"
// ("25,000,000" · "25,714,285.71").
export function lydPlain(v){const m=toMilli(v);if(m===null)return '—';const c=(abs(m)+5n)/10n,f=c%100n;return (m<0n&&c?'-':'')+groups(c/100n)+(f?'.'+String(f).padStart(2,'0'):'');}
// Headline values: M with 1 decimal, K (1 decimal under 100K, whole above), whole LYD below 1,000.
export function lydShort(v,{unit=false}={}){
 const m=toMilli(v);if(m===null)return '—';const a=abs(m),sign=m<0n?'-':'';let t;
 if(a>=999950000n)t=(Number(a)/1e9).toFixed(1)+'M';
 else if(a>=99999500n)t=Math.round(Number(a)/1e6)+'K';
 else if(a>=999500n)t=(Number(a)/1e6).toFixed(1).replace(/\.0$/,'')+'K';
 else t=groups(wholeLyd(a));
 return sign+t+(unit?' LYD':'');
}
// Amounts in sentences: exact whole LYD under 10,000, short above ("1,200" · "444K" · "1.2M").
export function lydAmount(v){const m=toMilli(v);if(m===null)return '—';return abs(m)<10000000n?lydTable(m):lydShort(m);}
// ASP: 2 decimals ("450.00"); the exact 6-decimal figure goes in the tooltip.
export function aspText(v){
 if(v===null||v===undefined||v==='')return '—';
 const s=String(v),neg=s.startsWith('-'),m=/^(\d+)(?:\.(\d+))?$/.exec(neg?s.slice(1):s);if(!m)return '—';
 const f=(m[2]||'').padEnd(3,'0');let c=BigInt(m[1])*100n+BigInt(f.slice(0,2));if(Number(f[2])>=5)c+=1n;
 return (neg?'-':'')+groups(c/100n)+'.'+String(c%100n).padStart(2,'0');
}
// Units: whole with separators; fractional history volumes are rounded for display.
export function unitsText(v){
 if(v===null||v===undefined||v==='')return '—';
 if(typeof v==='bigint')return (v<0n?'-':'')+groups(abs(v));
 const s=String(v),neg=s.startsWith('-'),m=/^(\d+)(?:\.(\d+))?$/.exec(neg?s.slice(1):s);if(!m)return '—';
 let w=BigInt(m[1]);if(m[2]&&Number(m[2][0])>=5)w+=1n;return (neg&&w>0n?'-':'')+groups(w);
}
export const unitsExact=v=>{if(v===null||v===undefined||v==='')return null;const s=String(v);return /\./.test(s)&&!/\.0*$/.test(s)?s.replace(/0+$/,'')+' Unit':unitsText(v)+' Unit';};
// Missing = target − planned. oneSided: within when 0 ≤ missing ≤ tolerance (segment and company totals,
// CR-01); otherwise within when |missing| ≤ tolerance (salesperson split, CR-04).
export function gapStatus(missing,tolerance='1000.000',{oneSided=false}={}){
 const m=toMilli(missing),tol=toMilli(tolerance)??1000000n;
 if(m===null)return {tone:'none',text:'—',icon:'',within:false};
 const within=oneSided?m>=0n&&m<=tol:abs(m)<=tol;
 if(within)return {tone:'ok',text:'On target',icon:'✓',within:true};
 if(m>0n)return {tone:'togo',text:lydAmount(m)+' LYD to go',icon:'●',within:false};
 return {tone:'over',text:'Over by '+lydAmount(-m)+' LYD',icon:'▲',within:false};
}
export const pct=bps=>(bps/100).toFixed(2)+'%';
// D-93: a server decimal for an input box without trailing zeros (60000000.000000 → 60000000, 5371089.200000 →
// 5371089.2). Text only: no digit is ever dropped or rounded.
export const decimalInput=v=>v===null||v===undefined?'':String(v).includes('.')?String(v).replace(/0+$/,'').replace(/\.$/,''):String(v);
// VOLUME_PLAN Part 9 (D-130): the suggested PDF file name, STAP_<year>_<segment>_<owner>_<yyyy-mm-dd> (browsers take
// the document title as the file name when printing to PDF).
export function printName({year,segment,owner,date=new Date()}){
 return ['STAP',year,segment,owner,date.toISOString().slice(0,10)].filter(x=>x!==null&&x!==undefined&&String(x).trim()!=='').map(x=>String(x).trim().replace(/[\\/:*?"<>|\s]+/g,'-')).join('_');
}
// Dates typed and shown as dd/mm/yyyy everywhere (never the browser's locale order, which made 2026-12-11 read
// "12/11/2026"). isoFromDmy: 'd/m/yyyy' (also '-' or '.') → 'YYYY-MM-DD', '' → '', anything invalid → null.
export function dmyFromIso(s){const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(s??''));return m?`${m[3]}/${m[2]}/${m[1]}`:'';}
export function isoFromDmy(s){
 const x=String(s??'').trim();if(!x)return '';
 const m=/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(x);if(!m)return null;
 const [d,mo,y]=[Number(m[1]),Number(m[2]),Number(m[3])],dt=new Date(Date.UTC(y,mo-1,d));
 return dt.getUTCFullYear()===y&&dt.getUTCMonth()===mo-1&&dt.getUTCDate()===d?`${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`:null;
}
