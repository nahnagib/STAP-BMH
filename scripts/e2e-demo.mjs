// Demo browser E2E (DEMO_HOME_CRASH, D-153): headless Chrome over the DevTools protocol against a running instance
// (default the test instance http://localhost:4315), with its own demo visitor (a new sandbox). It plays the 9 steps,
// then, as each demo person (Admin, Director B2B, a manager, a team leader, a salesperson, the CCO) in EN and AR, light
// and dark, opens every menu item and the logo (Home), and checks that /demo (with the demo open) shows "Continue my
// demo" and that Continue lands back in the demo app (/demo/app). Any console error or uncaught exception — e.g. React
// error #310 — fails the run (exit 1), and so does the error page or the landing page showing up inside the demo.
//   node scripts/e2e-demo.mjs [url] [path-to-chrome]
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE=(process.argv[2]||'http://localhost:4315').replace(/\/$/,'');
const chrome=process.argv[3]||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>fs.existsSync(p));
if(!chrome){console.error('Chrome not found: pass its path.');process.exit(2);}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const st=await fetch(BASE+'/api/demo/start',{method:'POST',headers:{'content-type':'application/json',origin:BASE,'x-forwarded-for':'10.9.'+(Date.now()%250)+'.7'},body:'{}'});
if(!st.ok){console.error('demo start:',st.status,await st.text());process.exit(2);}
const ck=st.headers.get('set-cookie').split(';')[0],cname=ck.slice(0,ck.indexOf('=')),cval=ck.slice(ck.indexOf('=')+1);
const prof=fs.mkdtempSync(path.join(os.tmpdir(),'stap-e2e-')),port=9300+Math.floor(Math.random()*500);
const cp=spawn(chrome,['--headless=new','--disable-gpu',`--remote-debugging-port=${port}`,'--window-size=1366,768',`--user-data-dir=${prof}`,'about:blank'],{stdio:'ignore'});
let targets=[];for(let i=0;i<60&&!targets.length;i++){try{targets=await (await fetch(`http://127.0.0.1:${port}/json`)).json();}catch{}await sleep(250);}
const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
let n=0;const pending=new Map(),errors=[];let where='start';
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);return;}
 if(m.method==='Runtime.exceptionThrown')errors.push(`${where}: ${m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text}`.slice(0,300));
 if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(`${where}: console.error ${m.params.args.map(a=>a.value??a.description).join(' ')}`.slice(0,300));
 // the setup calls of the steps (this script's own API calls) may be refused on purpose (e.g. accept-provisional when not needed)
 if(m.method==='Log.entryAdded'&&m.params.entry.level==='error'&&!/favicon/.test(m.params.entry.url||'')&&!(where==='steps'&&m.params.entry.source==='network'))errors.push(`${where}: ${m.params.entry.text} ${m.params.entry.url||''}`.slice(0,300));};
const cdp=(method,params={})=>new Promise(r=>{const i=++n;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
const ev=async expr=>{const r=await cdp('Runtime.evaluate',{expression:`(async()=>{${expr}})()`,awaitPromise:true,returnByValue:true});if(r.result?.exceptionDetails)throw Error(where+': '+JSON.stringify(r.result.exceptionDetails).slice(0,300));return r.result?.result?.value;};
await cdp('Runtime.enable');await cdp('Log.enable');await cdp('Page.enable');await cdp('Network.enable');
await cdp('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
await cdp('Network.setCookie',{name:cname,value:cval,domain:new URL(BASE).hostname,path:'/'});
const nav=async url=>{await cdp('Page.navigate',{url});await sleep(2500);};
const problems=[];const check=async label=>{const s=await ev(`return JSON.stringify({path:location.pathname,err:!!document.querySelector('.error-page')||/couldn.t load|Application error/i.test(document.body.innerText),landing:!!document.querySelector('.demo-landing')&&!document.querySelector('.demo-bar'),app:!!document.querySelector('.demo-bar')});`).then(JSON.parse);
 if(s.err)problems.push(label+': error page');if(!s.app)problems.push(label+': not in the demo app ('+s.path+(s.landing?', landing':'')+')');return s;};
// the 9 steps through the demo API (the same calls the screens make), so every page has data
const LIB=`let se=null;const call=async(p,data,raw)=>{const h={};if(!raw)h['content-type']='application/json';if(se){h['x-stap-role']=se.role;h['x-csrf-token']=se.csrf;}const r=await fetch('/api/demo/'+p,{method:data||raw?'POST':'GET',headers:h,body:raw||(data?JSON.stringify(data):undefined),cache:'no-store'});const j=await r.json().catch(()=>null);if(!r.ok)throw Error(p+': '+r.status+' '+JSON.stringify(j));return j;};
se=await call('session');let users=(await call('users')).flatMap(g=>g.users);const as=async(role,name)=>{const u=users.find(x=>x.role===role&&(!name||x.name===name));se=await call('switch',{userId:u.id,role});};`;
where='steps';await nav(BASE+'/api/demo/status');
await ev(LIB+`await as('Admin');const id=(await call('cycles'))[0].id,C=p=>'cycles/'+id+'/'+p,ver=async()=>(await call('cycles/'+id)).cycle.version;
const request=async nid=>{const t=await call(C('scopes/'+nid));return call(C('scopes/'+nid+'/submit'),{version:t.scope?.version,planVersion:t.cycle.planVersion,referenceVersion:t.cycle.referenceVersion});};
const file=await (await fetch('/api/demo/files/demo-sales-history.xlsx')).blob();const fd=new FormData();fd.append('file',file,'demo-sales-history.xlsx');const p=await call('data/sales-upload/preview',null,fd);await call('data/sales-upload/'+p.batch+'/load',{cycleId:id});await call(C('forecasts/run'),{reason:'e2e'});
const sf=await (await fetch('/api/demo/files/demo-template-structure.xlsx')).blob();const sd=new FormData();sd.append('file',sf,'demo-template-structure.xlsx');const sp=await call('data/structure-upload/preview',null,sd);await call('data/structure-upload/'+sp.batch+'/load',{confirm:true});users=(await call('users')).flatMap(g=>g.users);
const sug=await call(C('suggestions'));await call(C('references'),{version:await ver(),cells:sug.cells.map(x=>({cell:x.cell,value:x.value,asp:x.asp}))});try{await call(C('accept-provisional'),{version:await ver(),comment:'Dec later'});}catch(e){}await call(C('launch'),{version:await ver()});
for(const n of ['Laila Mansour','Karim Haddad']){await as('Director',n);try{await call(C('workforce/complete'),{});}catch(e){}}
await as('Admin');const org=(await call('cycles/'+id)).org,by=new Map(org.map(n=>[n.id,n])),ROLE={DIRECTOR:'Director',MANAGER:'Sales Manager',TEAM:'Team Leader'};const people=(await call('people/structure')).people,pn=k=>people.find(x=>x.key===k)?.name;const asOwner=n=>as(ROLE[n.type],pn(n.responsible));
const split=async n=>{const v=await call(C('split/'+n.id));if(v.view.sent)return;const cells=v.bars.filter(b=>b.assigned!==null).map(b=>{const rows=v.rows.filter(r=>r.cells[b.cell]);const cents=BigInt(Math.round(Number(b.assigned)*100)),base=cents/BigInt(rows.length);return {cell:b.cell,version:b.version,rows:rows.map((r,i)=>{const c=i===rows.length-1?cents-base*BigInt(rows.length-1):base;return {child:r.cells[b.cell].node,volume:(c/100n)+'.'+String(c%100n).padStart(2,'0'),justification:'e2e'};})};});await call(C('split/'+n.id+'/save'),{cells});await call(C('split/'+n.id+'/send'),{confirm:true});};
const dir=org.find(n=>n.type==='DIRECTOR'&&n.responsible===801);await as('Director','Karim Haddad');await split(dir);
const levels=[];const walk=x=>{for(const k of org.filter(y=>y.parent===x.id&&y.type!=='EMPLOYEE_ASSIGNMENT')){levels.push(k);walk(k);}};walk(dir);const depth=n=>{let d=0,x=n;while(x.parent){d++;x=by.get(x.parent);}return d;};
for(const n of levels.sort((a,b)=>depth(a)-depth(b))){await asOwner(n);await split(n);}
for(const n of [...levels].sort((a,b)=>depth(b)-depth(a))){await asOwner(n);await request(n.id);await asOwner(by.get(n.parent));await call(C('scopes/'+n.id+'/approve'),{});}
const omar=levels.find(n=>n.responsible===802);await as('Director','Karim Haddad');await call(C('return'),{node:omar.id,version:(await call(C('scopes/'+omar.id))).scope.version,comment:'e2e'});
await as('Sales Manager','Omar Fadel');await request(omar.id);await as('Director','Karim Haddad');await call(C('scopes/'+omar.id+'/approve'),{});await request(dir.id);
await as('Admin');await call(C('gate'),{idempotencyKey:'e2e-gate'});await as('CCO');await call(C('executive/approve'),{idempotencyKey:'e2e-cco'});
const s=(await call('steps')).steps.map(x=>x.done?1:0).join('');if(s!=='111111111')throw Error('steps '+s);`);
// every menu item and the logo, as each person, EN/AR × light/dark
const PEOPLE=[['Admin',null],['Director','Karim Haddad'],['Sales Manager','Omar Fadel'],['Team Leader','Huda Salem'],['Salesperson','Aya Kamel'],['CCO',null]];
let pages=0;
for(const [role,name] of PEOPLE)for(const lang of ['en','ar'])for(const theme of ['light','dark']){
 where=`${role}${name?' '+name:''} ${lang}/${theme} switch`;
 await nav(BASE+'/api/demo/status');
 await ev(LIB+`await as('${role}'${name?`,'${name}'`:''});localStorage.setItem('stap.locale','${lang}');localStorage.setItem('stap.theme','${theme}');for(const k of Object.keys(localStorage))if(k.startsWith('stap.theme.'))localStorage.setItem(k,'${theme}');`);
 where=`${role} ${lang}/${theme} /demo/app`;await nav(BASE+'/demo/app');await sleep(1500);await check(where);
 const items=await ev(`return [...document.querySelectorAll('.sidebar .nav button')].length;`);
 for(let i=0;i<items;i++){
  const label=await ev(`const b=[...document.querySelectorAll('.sidebar .nav button')][${i}];b.click();return b.innerText.trim();`);where=`${role} ${lang}/${theme} menu «${label}»`;await sleep(1800);await check(where);pages++;
  // back Home from that page (the bug: Home crashed the demo)
  await ev(`[...document.querySelectorAll('.sidebar .nav button')][0].click();`);where+=' → Home';await sleep(1500);await check(where);pages++;}
 await ev(`(document.querySelector('.sidebar .brand-home')||document.querySelector('.sidebar button'))?.click();`);where=`${role} ${lang}/${theme} logo`;await sleep(1200);await check(where);
}
// /demo with the demo open: the landing with "Continue my demo", which goes back into the demo app
where='/demo with an open demo';await nav(BASE+'/demo');
const land=await ev(`return JSON.stringify({cont:!![...document.querySelectorAll('button')].find(b=>/Continue my demo|تابع تجربتي/.test(b.textContent)),err:!!document.querySelector('.error-page')});`).then(JSON.parse);
if(!land.cont)problems.push('/demo: no "Continue my demo"');
await ev(`[...document.querySelectorAll('button')].find(b=>/Continue my demo|تابع تجربتي/.test(b.textContent))?.click();`);await sleep(3000);where='Continue my demo';const back=await check(where);
if(back.path!=='/demo/app')problems.push('Continue: the address is '+back.path+', not /demo/app');
ws.close();cp.kill();try{fs.rmSync(prof,{recursive:true,force:true});}catch{}
console.log(`pages opened: ${pages} · console errors / exceptions: ${errors.length} · problems: ${problems.length}`);
for(const x of [...errors,...problems].slice(0,40))console.log(' ✖',x);
process.exit(errors.length||problems.length?1:0);
