// Smoke test over HTTP against a running STAP: signs in as each login, opens every page its role can see and calls
// every endpoint that page uses (read-only: Suggest split only fills a draft). Records status, time and error.
//   node scripts/smoke.mjs <base-url> <logins.json>      logins.json: [{"label":"Admin","email":"…","password":"…"}]
// Use test logins only (e.g. a test-database copy on 127.0.0.1:4311). Passwords are never printed.
import fs from 'node:fs/promises';
export const BUDGET_MS=1000;
const PAGES={cycle:'Planning cycle',planning:'2027 cascade (Advanced)',inbox:'Old approvals inbox (Advanced)',teams:'Teams 2026 (Advanced)',reports:'Explore / Reports',setup:'Data and Users',activity:'Audit'};
// D-95: the pages each role can open from its menu (lib/ux/flow.mjs). Field roles and the salesperson: the planning
// cycle only; executives: the cycle (Approve, Monthly Targets) and Explore; the Admin: everything incl. Data › Advanced.
export const pagesFor=role=>role==='Admin'?['cycle','setup','activity','reports','teams','planning','inbox']:['CCO','CFO','CEO'].includes(role)?['cycle','reports']:['cycle'];

export async function smoke(base,logins,{budget=BUDGET_MS}={}){
 const rows=[];
 for(const login of logins){
  let cookie='',csrf='',role='';
  const call=async(page,endpoint,{method='GET',data}={})=>{
   const t=performance.now(),row={login:login.label,role,page:PAGES[page]||page,endpoint:`${method} ${endpoint}`,status:0,ms:0,error:''};
   try{
    const headers={cookie};if(role)headers['x-stap-role']=role;if(method!=='GET'){headers.origin=base;headers['x-csrf-token']=csrf;headers['content-type']='application/json';}
    const res=await fetch(`${base}/api/${endpoint}`,{method,headers,body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(15000)});
    row.status=res.status;const type=res.headers.get('content-type')||'';const body=type.includes('json')?await res.json():(await res.arrayBuffer(),null);
    if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
    if(!res.ok)row.error=body?.error||res.statusText;
    row.ms=Math.round(performance.now()-t);
    if(row.ms>budget&&!row.error)row.error=`slow: ${row.ms} ms (budget ${budget} ms)`;
    rows.push(row);return body;
   }catch(e){row.ms=Math.round(performance.now()-t);row.error=e.cause?.code||e.message;rows.push(row);return null;}
  };
  await call('sign-in','login',{method:'POST',data:{email:login.email,password:login.password}});
  const s=await call('sign-in','session');if(!s){continue;}role=s.role;csrf=s.csrf;
  for(const r of rows.filter(x=>x.login===login.label))r.role=role;
  for(const page of pagesFor(role)){
   if(page==='planning'){const o=await call(page,'plan');
    for(const n of (Array.isArray(o?.nodes)?o.nodes:[])){await call(page,`plan/nodes/${n.id}`);if(n.rights?.edit&&Number(n.assignedAnnual)>0)await call(page,`plan/nodes/${n.id}/suggest`,{method:'POST',data:{method:'default'}});}}
   if(page==='cycle'){const list=await call(page,'cycles');const c=Array.isArray(list)?list[0]:null;
    if(c){const base='cycles/'+c.id,exec=['CCO','CFO','CEO'].includes(role);
     const field=['Director','Sales Manager','Team Leader'].includes(role);
     const d=await call(page,base);const scopes=await call(page,base+'/scopes');
     for(const x of (Array.isArray(scopes)?scopes:[]).slice(0,4))await call(page,`${base}/scopes/${x.id}`);   // Split Target / Approve drill / Advanced
     const tg=await call(page,base+'/targets');   // Monthly Targets (D-94, D-95: whole group for Admin and executives)
     if(tg?.finalized)for(const x of [...tg.scopes,...tg.people].slice(0,3))await call(page,`${base}/targets/${x.id}?cell=${x.cell}`);
     if(field){for(const e of ['home','dashboard','reviews','split'])await call(page,`${base}/${e}`);   // Home (+ figures), Reviews, Split my target (D-100)
      for(const x of (Array.isArray(scopes)?scopes:[]).filter(x=>x.allocates).slice(0,2))await call(page,`${base}/scopes/${x.id}/preflight`);}   // Submit
     if(role==='Director'||role==='Admin')await call(page,base+'/workforce');   // My Team / Advanced workforce details
     if(role==='Admin'||exec)await call(page,base+'/approve');   // D-92
     if(role==='Admin'){for(const e of ['tower','gate','matrix','dashboard','audit',...(d?.cycle?.status==='ADMIN_SETUP'?['guide']:[])])await call(page,`${base}/${e}`);}}}   // Control Tower, wizard, Advanced, Audit
   if(page==='inbox')await call(page,'plan/inbox');
   if(page==='teams'){const t=await call(page,'teams');for(const x of (Array.isArray(t)?t:[]).slice(0,3))await call(page,`teams/${encodeURIComponent(x.key)}?year=2026`);}
   if(page==='reports'){for(const y of [2025,2026,2027])await call(page,`reports/targets?year=${y}`);await call(page,'reports/actuals?year=2026');await call(page,'reports/prognosis');await call(page,'reports/forecast');}
   if(page==='setup')for(const e of ['org','rules','accounts','email','history/template','plans'])await call(page,e);
   if(page==='activity'){await call(page,'activity');await call(page,'activity/export');}
  }
  await call('sign-out','logout',{method:'POST',data:{}});
 }
 return rows;
}
export const failures=rows=>rows.filter(r=>r.error||r.status===0||r.status>=400);
export function table(rows){
 const head=['Login','Role','Page','Endpoint','Status','ms','Error'],lines=rows.map(r=>[r.login,r.role,r.page,r.endpoint.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g,':id'),r.status||'—',r.ms,r.error||'']);
 return [head,...lines].map(l=>'| '+l.join(' | ')+' |').join('\n');
}
if(import.meta.url===`file:///${process.argv[1].replace(/\\/g,'/')}`||import.meta.filename===process.argv[1]){
 const [base,file]=process.argv.slice(2);if(!base||!file){console.error('Usage: node scripts/smoke.mjs <base-url> <logins.json>');process.exit(2);}
 const rows=await smoke(base.replace(/\/$/,''),JSON.parse(await fs.readFile(file,'utf8'))),bad=failures(rows);
 const slow=[...rows].sort((a,b)=>b.ms-a.ms).slice(0,5);
 console.log(`${rows.length} calls, ${bad.length} failing.`);if(bad.length)console.log(table(bad));
 console.log('Slowest:\n'+table(slow));process.exit(bad.length?1:0);
}
