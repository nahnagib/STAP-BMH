// Shared set-up for the 2027 plan tests: an empty test database with the V4 fixture imported, a test Admin,
// the CCO/CFO/CEO and every imported login signed in with their own password. Calls go through the API handler
// (the same code the browser calls).
import assert from 'node:assert/strict';
import {handle} from '../lib/api.mjs';
import {query} from '../lib/db.mjs';
import {previewV4,commitV4} from '../lib/import-v4.mjs';
import {resetTestDb} from './helpers.mjs';
import {buildWorkbook} from './fixture-v4.mjs';

const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
export async function call(route,{method='GET',data,s}={}){
 const headers={host:`127.0.0.1:${PORT}`};if(method!=='GET')headers.origin=BASE;
 if(s){headers.cookie=s.cookie;headers['x-stap-role']=s.role;if(method!=='GET')headers['x-csrf-token']=s.csrf;}
 if(method!=='GET'){headers['content-type']='application/json';data??={};}
 const res=await handle(new Request(`${BASE}/api/${route}`,{method,headers,body:data!==undefined?JSON.stringify(data):undefined}),route.split('?')[0].split('/'));
 return {status:res.status,body:await res.json().catch(()=>null),cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
export const ok=async(p,label)=>{const r=await p;assert.equal(r.status,200,`${label}: ${r.status} ${JSON.stringify(r.body)}`);return r.body;};
// Returns {Admin, CCO, CFO, CEO, Mustapha, Mohamed, Muhaned, Marwan, Ibrahim, Samar}: sessions by first name.
export async function planWorld(){
 const S={};
 await resetTestDb();
 const a=await call('setup',{method:'POST',data:{name:'Test Admin',email:'admin@test.local',password:'admin-password-123'}});
 const me=await call('session',{s:{cookie:a.cookie,role:'Admin'}});S.Admin={cookie:a.cookie,csrf:me.body.csrf,role:'Admin'};
 const admin={id:me.body.user.id,display_name:'Test Admin',role:'Admin'};
 const p=await previewV4(admin,await buildWorkbook({months:[1,2,3,4,5,6,7,8,9,10,11,12]}),'fixture.xlsx');
 assert.equal(p.canCommit,true,JSON.stringify(p.issues.filter(i=>i.severity==='error')));await commitV4(admin,p.id);
 for(const r of ['CCO','CFO','CEO']){const u=(await query("INSERT INTO app_user(external_code,display_name) VALUES($1,$2) RETURNING id",['T-'+r,'Test '+r])).rows[0];await query('INSERT INTO role_assignment(user_id,role) VALUES($1,$2)',[u.id,r]);}
 for(const u of (await call('accounts',{s:S.Admin})).body.filter(x=>!x.roles.some(r=>r.role==='Admin'))){
  const email=u.display_name.toLowerCase().replace(/[^a-z]+/g,'.')+'@test.local';
  const otp=(await call(`accounts/${u.id}/issue-password`,{method:'POST',data:{email},s:S.Admin})).body.password;
  const l=await call('login',{method:'POST',data:{email,password:otp}}),se=await call('session',{s:{cookie:l.cookie,role:u.roles[0].role}});
  const s={cookie:l.cookie,csrf:se.body.csrf,role:u.roles[0].role};
  await ok(call('password',{method:'POST',data:{current:otp,password:'own-password-'+u.display_name.length+'xyz'},s}),'password');
  S[u.display_name.startsWith('Test ')?u.roles[0].role:u.display_name.split(' ')[0]]=s;   // C-level by role, others by first name
 }
 return S;
}
// Plan helpers bound to a session map: find nodes by name, read details, save and release splits.
export function planTools(S){
 let nodes=[];
 const m=v=>Array(12).fill(String(v));
 const node=(name,level)=>{const n=nodes.find(x=>x.name===name&&(!level||x.level===level));assert.ok(n,`node ${name}`);return n;};
 const refresh=async(s=S.Admin)=>{nodes=(await ok(call('plan',{s}),'overview')).nodes;return nodes;};
 const detail=(name,s,level)=>ok(call('plan/nodes/'+node(name,level).id,{s}),'detail '+name);
 async function split(name,s,amounts,{level,release=true}={}){
  const d=await detail(name,s,level),children=d.children.map(c=>({key:c.key,months:m(amounts[c.name]??amounts[c.key]??0)}));
  await ok(call(`plan/nodes/${d.node.id}/split`,{method:'POST',data:{children,version:d.node.version},s}),'split '+name);
  if(release&&d.node.level!=='team')await ok(call(`plan/nodes/${d.node.id}/release`,{method:'POST',s}),'release '+name);
  return d;
 }
 const act=(name,what,s,data,level)=>call(`plan/nodes/${node(name,level).id}/${what}`,{method:'POST',data,s});
 return {m,node,refresh,detail,split,act,nodes:()=>nodes};
}
