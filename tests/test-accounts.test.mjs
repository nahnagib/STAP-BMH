// Test readiness, task 5: Salesperson logins from the Accounts screen (API), and the test-account script — every
// management role plus salespeople, the password only from the environment, the existing policy, D-12, and the
// one-step disable.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {query} from '../lib/db.mjs';
import {call,ok,planWorld} from './plan-world.mjs';

const root=path.resolve(import.meta.dirname,'..'),PW='Test-Acc0unts-2027';
const script=(args,env={})=>spawnSync(process.execPath,[path.join(root,'scripts','test-accounts.mjs'),...args],{cwd:root,env:{...process.env,...env},encoding:'utf8',windowsHide:true});
let S;
test.before(async()=>{S=await planWorld();});

test('the Admin issues Salesperson logins (once per person, active employees only); nobody else can', async()=>{
 const cand=await ok(call('accounts/salesperson-candidates',{s:S.Admin}),'candidates');
 const seller=cand.find(c=>c.key===7);assert.ok(seller,'Abdurrahman is a candidate');
 await ok(call('accounts',{method:'POST',data:{role:'Salesperson',employeeKey:7},s:S.Admin}),'add');
 assert.equal((await call('accounts',{method:'POST',data:{role:'Salesperson',employeeKey:7},s:S.Admin})).status,409);
 const left=(await query("SELECT key FROM employee WHERE status='Left' LIMIT 1")).rows[0];
 if(left)assert.equal((await call('accounts',{method:'POST',data:{role:'Salesperson',employeeKey:left.key},s:S.Admin})).status,422);
 assert.equal((await call('accounts',{method:'POST',data:{role:'Salesperson',employeeKey:3},s:S.Mohamed})).status,403);
 const acc=(await ok(call('accounts',{s:S.Admin}),'list')).find(u=>u.roles.some(r=>r.role==='Salesperson'&&r.employeeKey===7));
 assert.ok(acc);assert.equal(acc.status,'no_password');
 assert.ok(!(await ok(call('accounts/salesperson-candidates',{s:S.Admin}),'again')).some(c=>c.key===7));
});
test('test-account script: refuses a weak password, creates every management role + salespeople, D-12 holds, then disables all', async()=>{
 const weak=script(['create'],{STAP_TEST_PASSWORD:'short'});
 assert.notEqual(weak.status,0);assert.match(weak.stderr,/does not pass the password policy/);assert.ok(!weak.stdout.includes('short'));
 assert.equal(script(['create'],{STAP_TEST_PASSWORD:''}).status,1);
 const r=script(['create','--sellers','3,7'],{STAP_TEST_PASSWORD:PW});
 assert.equal(r.status,0,r.stderr);assert.ok(!r.stdout.includes(PW)&&!r.stderr.includes(PW),'the password is never printed');
 const rows=(await query("SELECT u.email,r.role,r.employee_key k,u.must_change_password m FROM app_user u JOIN role_assignment r ON r.user_id=u.id AND r.active WHERE u.test_account AND u.active")).rows;
 const roles=new Set(rows.map(x=>x.role));
 for(const role of ['Admin','Director','Sales Manager','Team Leader','CCO','CFO','CEO','Salesperson'])assert.ok(roles.has(role),role);
 assert.equal(rows.filter(x=>x.role==='Salesperson').length,2);
 const execs=rows.filter(x=>['CCO','CFO','CEO'].includes(x.role));assert.equal(new Set(execs.map(x=>x.email)).size,3,'D-12: three different accounts');
 assert.ok(rows.every(x=>x.m===false));
 for(const role of ['CFO','Salesperson']){const email=rows.find(x=>x.role===role).email;
  const l=await call('login',{method:'POST',data:{email,password:PW}});assert.equal(l.status,200,role+' signs in');}
 const d=script(['disable']);assert.equal(d.status,0,d.stderr);
 assert.equal((await query('SELECT count(*)::int n FROM app_user WHERE test_account AND active')).rows[0].n,0);
 assert.equal((await query('SELECT count(*)::int n FROM app_session s JOIN app_user u ON u.id=s.user_id WHERE u.test_account AND s.revoked_at IS NULL')).rows[0].n,0,'sessions ended');
 assert.equal((await call('login',{method:'POST',data:{email:rows[0].email,password:PW}})).status,401);
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE action IN ('TEST_ACCOUNTS_CREATED','TEST_ACCOUNTS_DISABLED')")).rows[0].n>=2,true);
});
