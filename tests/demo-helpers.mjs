// Demo test helpers: build the test demo stores (stap_test_demo, stap_test_demo_seed, sandboxes), open the demo period,
// and call /api/demo/* like the browser does.
import assert from 'node:assert/strict';
import pg from 'pg';
import {handle} from '../lib/api.mjs';
import {ensureDemo} from '../lib/demo/seed.mjs';
import {controlPool,cleanupSandboxes,demoUrls} from '../lib/demo/store.mjs';
import {demoCookieName} from '../lib/demo/api.mjs';

const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
export async function demoReady({force=false}={}){
 assert.match(demoUrls().controlName,/test/,'demo tests use the test demo store only');
 await ensureDemo({appUser:decodeURIComponent(new URL(process.env.DATABASE_URL).username),force,log:()=>{}});
 await openDemo();
 await cleanupSandboxes({all:true});
 await openDemo();
 await controlPool().query('DELETE FROM demo_start');
}
export const openDemo=(hours=48)=>controlPool().query(`UPDATE demo_setting SET enabled=true,ends_at=now()+make_interval(hours=>$1),max_sandboxes=25,starts_per_hour=6,idle_hours=24 WHERE id=1`,[hours]);
export async function demoCall(route,{method='GET',data,s,ip='10.0.0.1',headers:extra={}}={}){
 const headers={host:`127.0.0.1:${PORT}`,'x-forwarded-for':ip,...extra};if(method!=='GET')headers.origin=BASE;
 if(s){if(s.cookie)headers.cookie=s.cookie;if(s.role)headers['x-stap-role']=s.role;if(method!=='GET'&&s.csrf)headers['x-csrf-token']=s.csrf;}
 if(method!=='GET'){headers['content-type']='application/json';data??={};}
 const res=await handle(new Request(`${BASE}/api/demo/${route}`,{method,headers,body:data!==undefined?JSON.stringify(data):undefined}),['demo',...route.split('?')[0].split('/')]);
 const type=res.headers.get('content-type')||'';
 return {status:res.status,body:type.includes('json')?await res.json().catch(()=>null):Buffer.from(await res.arrayBuffer()),headers:res.headers,cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
export const okd=async(p,label)=>{const r=await p;assert.equal(r.status,200,`${label}: ${r.status} ${JSON.stringify(r.body)}`);return r.body;};
// A visitor: start the demo (as Admin); returns {cookie, csrf, role} and helpers to switch user.
export async function visitor(ip='10.0.0.1'){
 const r=await demoCall('start',{method:'POST',ip});assert.equal(r.status,200,JSON.stringify(r.body));
 const v={cookie:r.cookie,role:'Admin',ip};assert.ok(v.cookie.startsWith(demoCookieName+'=demo.'));
 const se=await okd(demoCall('session',{s:v,ip}),'session');v.csrf=se.csrf;v.user=se.user;
 return v;
}
// Counts and an md5 of every table of a database's stap schema (and public.stap_migration): the isolation proof.
export async function fingerprint(url){
 const c=new pg.Client({connectionString:url});await c.connect();
 try{
  const tables=(await c.query("SELECT table_schema s,table_name t FROM information_schema.tables WHERE table_schema IN ('stap','public') AND table_type='BASE TABLE' ORDER BY 1,2")).rows;
  const out={};
  for(const {s,t} of tables)out[`${s}.${t}`]=(await c.query(`SELECT count(*)::int n,md5(coalesce(string_agg(x::text,'|' ORDER BY x::text),'')) h FROM "${s}"."${t}" x`)).rows[0];
  return out;
 }finally{await c.end();}
}
