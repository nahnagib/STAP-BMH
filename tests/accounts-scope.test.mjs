// Accounts and scope permissions, end to end through the API handler (the same code the browser calls):
// first-run Admin, one-time passwords, the forced change at first sign-in, and what each role can and cannot see.
import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../lib/api.mjs';
import {query,pool} from '../lib/db.mjs';
import {previewV4,commitV4} from '../lib/import-v4.mjs';
import {resetTestDb} from './helpers.mjs';
import {buildWorkbook} from './fixture-v4.mjs';

const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
async function call(route,{method='GET',data,s,role}={}){
 const headers={host:`127.0.0.1:${PORT}`};
 if(method!=='GET')headers.origin=BASE;
 if(s?.cookie)headers.cookie=s.cookie;if(s?.csrf&&method!=='GET')headers['x-csrf-token']=s.csrf;if(role||s?.role)headers['x-stap-role']=role||s.role;
 if(data!==undefined)headers['content-type']='application/json';
 const res=await handle(new Request(`${BASE}/api/${route}`,{method,headers,body:data!==undefined?JSON.stringify(data):undefined}),route.split('?')[0].split('/'));
 return {status:res.status,body:await res.json().catch(()=>null),cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
async function login(email,password){
 const r=await call('login',{method:'POST',data:{email,password}});if(r.status!==200)return r;
 const s={cookie:r.cookie};const me=await call('session',{s});return {...r,s:{...s,csrf:me.body.csrf,role:me.body.role},me:me.body};
}
const ADMIN={name:'Test Admin',email:'admin@test.local',password:'admin-password-123'};
const USERS={};   // name → {id,email}
let admin;
const keys=r=>r.body.map(t=>t.key).sort();
const B2B=['MJ-EST-BB','MJ-EST-BB-02','MJ-WST-BB','TK-CNT-BB','TK-EST-BB','TK-WST-BB'];

test.before(async()=>{
 await resetTestDb();
 const r=await call('setup',{method:'POST',data:ADMIN});assert.equal(r.status,200,JSON.stringify(r.body));
 const me=await call('session',{s:{cookie:r.cookie}});admin={cookie:r.cookie,csrf:me.body.csrf,role:'Admin'};
 const actor={id:me.body.user.id,display_name:ADMIN.name,role:'Admin'};
 const p=await previewV4(actor,await buildWorkbook(),'fixture.xlsx');assert.equal(p.canCommit,true,JSON.stringify(p.issues.filter(i=>i.severity==='error')));
 await commitV4(actor,p.id);
 // a CEO account: C-level accounts are added by the Admin by name
 assert.equal((await call('accounts',{method:'POST',data:{name:'Test CEO',role:'CEO'},s:admin})).status,200);
 for(const a of (await call('accounts',{s:admin})).body)USERS[a.display_name]={id:a.id,email:a.display_name.toLowerCase().replace(/[^a-z]+/g,'.')+'@test.local'};
});

test('the import creates the six logins with no email and no password',async()=>{
 const rows=(await call('accounts',{s:admin})).body;
 const pending=rows.filter(a=>a.status==='no_password').map(a=>`${a.display_name}|${a.roles[0].role}`).sort();
 assert.deepEqual(pending,['Ibrahim Garguom|Sales Manager','Marwan Alabbar|Sales Manager','Mohamed Eljhawi|Director','Muhaned Eljahawi|Sales Manager','Mustapha Shaddad|Director','Samar Elarebi|Team Leader','Test CEO|CEO']);
 assert.equal(rows.find(a=>a.display_name==='Muhaned Eljahawi').roles[0].scope,'Majaal B2B · any region');
 assert.equal(rows.find(a=>a.display_name==='Ibrahim Garguom').roles[0].scope,'Tika B2B · Central; Tika B2B · West');
});

test('one-time password: shown once, never stored or logged, must be changed before anything else',async()=>{
 const u=USERS['Samar Elarebi'],since=(await query('SELECT clock_timestamp() t')).rows[0].t;   // the log is append-only and keeps earlier runs
 const issued=await call(`accounts/${u.id}/issue-password`,{method:'POST',data:{email:u.email},s:admin});
 assert.equal(issued.status,200);const otp=issued.body.password;assert.match(otp,/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/);
 assert.equal((await query('SELECT count(*)::int n FROM local_credential WHERE password_hash LIKE $1',['%'+otp+'%'])).rows[0].n,0,'only a hash is stored');
 const logged=(await query("SELECT count(*)::int n FROM activity_log WHERE comment LIKE $1 OR details::text LIKE $1",['%'+otp+'%'])).rows[0].n;assert.equal(logged,0,'the password is not in the activity log');
 assert.equal((await query("SELECT count(*)::int n FROM activity_log WHERE action='password_issued' AND recipient_name='Samar Elarebi' AND created_at>=$1",[since])).rows[0].n,1);
 assert.equal((await call('accounts',{s:admin})).body.find(a=>a.id===u.id).password,undefined,'the accounts list never returns a password');
 const first=await login(u.email,otp);assert.equal(first.status,200);assert.equal(first.me.mustChangePassword,true);
 for(const r of ['teams','targets?year=2026','teams/MJ-BEN-BC-01'])assert.equal((await call(r,{s:first.s})).status,403,r+' is blocked until the password is changed');
 assert.equal((await call('password',{method:'POST',data:{current:'wrong-password-1',password:'samar-own-password'},s:first.s})).status,403);
 assert.equal((await call('password',{method:'POST',data:{current:otp,password:otp},s:first.s})).status,422);
 assert.equal((await call('password',{method:'POST',data:{current:otp,password:'short'},s:first.s})).status,422);
 assert.equal((await call('password',{method:'POST',data:{current:otp,password:'samar-own-password'},s:first.s})).status,200);
 assert.equal((await call('teams',{s:first.s})).status,200,'the same session continues after the change');
 assert.equal((await login(u.email,otp)).status,401,'the one-time password no longer works');
 assert.equal((await login(u.email,'samar-own-password')).me.mustChangePassword,false);
 // a new one-time password replaces the person's own and ends their sessions
 const again=await call(`accounts/${u.id}/issue-password`,{method:'POST',data:{email:u.email},s:admin});
 assert.equal((await call('teams',{s:first.s})).status,401);
 assert.equal((await login(u.email,'samar-own-password')).status,401);
 assert.equal((await login(u.email,again.body.password)).me.mustChangePassword,true);
});

test('issuing is Admin-only and checks the email',async()=>{
 const u=USERS['Marwan Alabbar'];
 assert.equal((await call(`accounts/${u.id}/issue-password`,{method:'POST',data:{email:'not-an-email'},s:admin})).status,422);
 const ok=await call(`accounts/${u.id}/issue-password`,{method:'POST',data:{email:u.email},s:admin});
 const m=await login(u.email,ok.body.password);await call('password',{method:'POST',data:{current:ok.body.password,password:'marwan-own-password'},s:m.s});
 const other=USERS['Ibrahim Garguom'];
 assert.equal((await call(`accounts/${other.id}/issue-password`,{method:'POST',data:{email:other.email},s:m.s})).status,403);
 assert.equal((await call(`accounts/${other.id}/issue-password`,{method:'POST',data:{email:u.email},s:admin})).status,409,'an email belongs to one account');
});

test('C-level accounts: Admin-only, one per role, a deactivated holder hands the role over',async()=>{
 const since=(await query('SELECT clock_timestamp() t')).rows[0].t;   // the activity log keeps earlier runs
 assert.equal((await call('accounts',{method:'POST',data:{name:'Test CFO',role:'Director'},s:admin})).status,422,'only CCO, CFO or CEO');
 assert.equal((await call('accounts',{method:'POST',data:{name:'Second CEO',role:'CEO'},s:admin})).status,409,'one CEO at a time');
 const m=await login(USERS['Marwan Alabbar'].email,'marwan-own-password');
 assert.equal((await call('accounts',{method:'POST',data:{name:'Test CFO',role:'CFO'},s:m.s})).status,403,'Admin only');
 const cfo=await call('accounts',{method:'POST',data:{name:'Old CFO',role:'CFO'},s:admin});assert.equal(cfo.status,200);
 assert.equal((await call(`accounts/${cfo.body.id}/active`,{method:'POST',data:{active:false},s:admin})).status,200);
 const next=await call('accounts',{method:'POST',data:{name:'New CFO',role:'CFO'},s:admin});assert.equal(next.status,200,JSON.stringify(next.body));
 const rows=(await call('accounts',{s:admin})).body;
 assert.deepEqual(rows.find(a=>a.display_name==='New CFO').roles.map(r=>r.role),['CFO']);
 assert.deepEqual(rows.find(a=>a.display_name==='Old CFO').roles,[]);
 const otp=await call(`accounts/${next.body.id}/issue-password`,{method:'POST',data:{email:'cfo@test.local'},s:admin});assert.equal(otp.status,200);
 assert.equal((await login('cfo@test.local',otp.body.password)).me.role,'CFO');
 const log=(await query("SELECT count(*)::int n FROM activity_log WHERE action='account_added' AND created_at>=$1",[since])).rows[0].n;assert.equal(log,2,'Old CFO and New CFO');
});

// Sign everyone in with their own password, then check what each role sees and is refused.
const sessions={};
async function signedIn(name){
 if(sessions[name])return sessions[name];
 const u=USERS[name],r=await call(`accounts/${u.id}/issue-password`,{method:'POST',data:{email:u.email},s:admin});
 const l=await login(u.email,r.body.password);await call('password',{method:'POST',data:{current:r.body.password,password:name.replace(/\W/g,'')+'-own-password'},s:l.s});
 return sessions[name]=l.s;
}
const EXPECT={
 'Mustapha Shaddad':{teams:B2B,blocked:['MJ-BEN-BC-01','TK-TRI-BC-01'],total2026:'660000'},
 'Mohamed Eljhawi':{teams:null,count:16,includes:['MJ-BEN-BC-05','MJ-BEN-BC-01','TK-TRI-BC-01'],blocked:['MJ-EST-BB','TK-WST-BB'],total2026:'170000'},
 'Muhaned Eljahawi':{teams:['MJ-EST-BB','MJ-EST-BB-02','MJ-WST-BB'],blocked:['TK-EST-BB','MJ-BEN-BC-01'],total2026:'300000'},
 'Marwan Alabbar':{teams:['TK-EST-BB'],blocked:['TK-WST-BB','MJ-EST-BB'],total2026:'160000'},
 'Ibrahim Garguom':{teams:['TK-CNT-BB','TK-WST-BB'],blocked:['TK-EST-BB','MJ-WST-BB'],total2026:'200000'},
 'Samar Elarebi':{teams:['MJ-BEN-BC-01'],blocked:['MJ-BD-BC-01','TK-TRI-BC-01','MJ-EST-BB'],total2026:'100000'},
 'Test CEO':{teams:null,count:22,blocked:[],total2026:'830000'},
};
const sumTargets=r=>r.body.teams.reduce((a,t)=>a+t.months.reduce((x,v)=>x+Number(v),0),0).toFixed(0);
for(const [name,e] of Object.entries(EXPECT))test(`scope: ${name}`,async()=>{
 const s=await signedIn(name),list=await call('teams',{s});assert.equal(list.status,200);
 if(e.teams)assert.deepEqual(keys(list),e.teams);else assert.equal(list.body.length,e.count);
 for(const k of e.includes||[])assert.ok(keys(list).includes(k),k);
 for(const k of e.teams||e.includes||[])assert.equal((await call('teams/'+k,{s})).status,200,k);
 for(const k of e.blocked)assert.equal((await call('teams/'+k,{s})).status,403,'blocked '+k);
 assert.equal(sumTargets(await call('targets?year=2026',{s})),e.total2026);
 for(const r of ['accounts','activity','imports/x'])assert.equal((await call(r,{s})).status,403,'Admin-only '+r);
 assert.equal((await call(`accounts/${USERS['Marwan Alabbar'].id}/active`,{method:'POST',data:{active:false},s})).status,403);
});

test('Admin sees every team; the golden rule holds across the scopes',async()=>{
 const all=await call('teams',{s:admin});assert.equal(all.body.length,22);
 assert.equal(sumTargets(await call('targets?year=2026',{s:admin})),'830000');
 // B2B managers + B2C director = group: the views are the same money, not extra
 assert.equal(300000+160000+200000+170000,830000);
});

test('a new team falls under the right manager by rule, with no code change',async()=>{
 await query(`INSERT INTO sales_team(key,name,display_name,company_id,segment_id,region) SELECT 'TK-MST-BB','new','مبيعات مصراتة الجديدة',c.id,s.id,'Central' FROM company c,segment s WHERE c.code='TIKA' AND s.code='B2B'`);
 assert.ok(keys(await call('teams',{s:await signedIn('Ibrahim Garguom')})).includes('TK-MST-BB'));
 assert.ok(!keys(await call('teams',{s:await signedIn('Marwan Alabbar')})).includes('TK-MST-BB'));
 assert.ok(keys(await call('teams',{s:await signedIn('Mustapha Shaddad')})).includes('TK-MST-BB'));
 assert.ok(!keys(await call('teams',{s:await signedIn('Mohamed Eljhawi')})).includes('TK-MST-BB'));
});

test('a deactivated account is signed out and cannot sign in',async()=>{
 const s=await signedIn('Marwan Alabbar'),u=USERS['Marwan Alabbar'];
 assert.equal((await call(`accounts/${u.id}/active`,{method:'POST',data:{active:false},s:admin})).status,200);
 assert.equal((await call('teams',{s})).status,401);
 assert.equal((await login(u.email,'MarwanAlabbar-own-password')).status,401);
 assert.equal((await call(`accounts/${u.id}/active`,{method:'POST',data:{active:true},s:admin})).status,200);
});

test.after(()=>pool.end());
