// The demo seed (DEMO_PROMPT Part 2, D-132; v2 D-149: Reports-to tree, CCO only, the Admin uploads the sales history): docs/specs/fixtures/demo-seed.json loads into the demo seed database with
// the shape of the real plan (holding, Majaal and Tika, B2B and B2C, directors, senior managers, managers, a team with
// no Manager, a Senior Manager who also sells, salespeople with 2024–2026 history, two planned hires), made-up names
// only, units per company; the prognosis runs without blocking errors; "Use prognosis" fills a balanced 8-number
// matrix; building the seed twice gives the same demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {pool} from '../lib/db.mjs';
import {D,sum,fixed,cmp} from '../lib/engine/decimal.mjs';
import {controlPool,cleanupSandboxes,demoUrls} from '../lib/demo/store.mjs';
import {readDemoFixture,historyOf,spread} from '../lib/demo/fixture.mjs';
import {PEOPLE} from './fixture-v4.mjs';
import {demoReady,demoCall,okd,visitor} from './demo-helpers.mjs';

let V,cycle;
const seedRows=async sql=>{const c=new pg.Client({connectionString:demoUrls().owner(demoUrls().seedName)});await c.connect();try{await c.query('SET search_path=stap,public');return (await c.query(sql)).rows;}finally{await c.end();}};
// The business content of the seed, without generated ids and timestamps: what "the same demo" means.
const content=()=>seedRows(`SELECT json_build_object(
 'people',(SELECT json_agg(json_build_object('k',key,'n',name,'r',primary_role) ORDER BY key) FROM employee),
 'teams',(SELECT json_agg(key ORDER BY key) FROM sales_team),
 'actuals',(SELECT json_agg(json_build_object('y',year,'m',month,'e',employee_key,'v',revenue::text,'q',volume::text) ORDER BY year,month,employee_key) FROM actual_salesperson_month),
 'forecast',(SELECT json_agg(json_build_object('e',m.employee_key,'t',m.title,'c',l.closed_value::text,'f',l.forecast_value::text,'q',l.forecast_volume::text) ORDER BY m.employee_key,m.title) FROM cycle_forecast_line l JOIN workforce_member m ON m.id=l.workforce_member_id),
 'workforce',(SELECT json_agg(json_build_object('k',kind,'e',employee_key,'t',title,'g',grade,'j',expected_joining_date) ORDER BY kind,employee_key,title) FROM workforce_member),
 'users',(SELECT json_agg(json_build_object('c',u.external_code,'r',r.role) ORDER BY u.external_code,r.role) FROM app_user u JOIN role_assignment r ON r.user_id=u.id)) x`).then(r=>r[0].x);
test.before(async()=>{await demoReady({force:true});V=await visitor('10.1.0.1');cycle=(await okd(demoCall('cycles',{s:V}),'cycles'))[0];});
test.after(async()=>{await cleanupSandboxes({all:true});await controlPool().end();await pool.end();});

test('history is spread exactly: every year adds up to the fixture to the dinar, from the joining month to the last month, Dec 2026 not loaded',async()=>{
 const f=await readDemoFixture();
 assert.deepEqual(spread(1000,[1,2,3],[1,1,1]).map(x=>x.value),[333,333,334]);
 for(const s of f.people.filter(p=>p.value)){const h=historyOf(f,s);
  for(const [y,v] of Object.entries(s.value))assert.equal(fixed(sum(h.filter(x=>x.year===Number(y)).map(x=>D(x.value))),0),String(v),`${s.name} ${y}`);
  assert.ok(!h.some(x=>x.year===2026&&x.month===12),'cutoff 30/11');
  assert.ok(h.every(x=>`${x.year}-${String(x.month).padStart(2,'0')}`>=s.joined.slice(0,7)),'nothing before joining');
  if(s.lastMonth)assert.ok(h.every(x=>`${x.year}-${String(x.month).padStart(2,'0')}`<=s.lastMonth),'nothing after leaving');
 }
});
test('made-up people only, no CFO or CEO: no name of the real organisation fixture appears in the demo seed',async()=>{
 const f=await readDemoFixture(),names=[...f.people,...f.executives].map(x=>x.name.toLowerCase());
 for(const [,real] of PEOPLE){const family=real.toLowerCase().split(' ').at(-1);assert.ok(!names.some(n=>n===real.toLowerCase()||n.split(' ').includes(family)),real);}
 assert.ok(f.teams.every(t=>/^(MJ|TK)-DMO-/.test(t.key)),'demo team keys');
 assert.deepEqual(f.executives.map(x=>x.role),['CCO'],'the CCO only');
 const roles=await seedRows('SELECT DISTINCT role FROM role_assignment ORDER BY 1');assert.ok(!roles.some(r=>['CFO','CEO'].includes(r.role)),'no CFO / CEO account');
});
test('the demo plan is built from the Reports-to tree and opens at step 1 (Admin setup), with no sales source loaded yet',async()=>{
 assert.equal(cycle.name,'DEMO 2027 — training only');
 const r=await okd(demoCall('cycles/'+cycle.id,{s:V}),'read');
 assert.equal(r.cycle.status,'ADMIN_SETUP');
 const org=r.org,kinds=t=>org.filter(n=>n.type===t);
 assert.equal(kinds('DIRECTOR').length,2);assert.ok(org.filter(n=>n.type!=='EMPLOYEE_ASSIGNMENT').every(n=>n.responsible),'every level has its own owner (no acting)');
 const omar=org.find(n=>n.type==='MANAGER'&&n.responsible===802);assert.ok(omar,'Omar leads a level');
 assert.ok(org.some(n=>n.type==='EMPLOYEE_ASSIGNMENT'&&n.parent===omar.id&&n.name==='Omar Fadel'),'Omar\'s own sales row under his own level ("Me")');
 assert.ok(org.some(n=>n.type==='EMPLOYEE_ASSIGNMENT'&&n.name==='Nour Saad'),'the new hire without history is in the plan');
 assert.ok(!org.some(n=>n.name==='Majed Tahir'),'the person who left is not');
 assert.equal(r.cells.length,4);
 const cfg=await seedRows("SELECT config->>'structure' s FROM planning_cycle");assert.equal(cfg[0].s,'REPORTS_TO');
 const src=await seedRows("SELECT count(*)::int n FROM import_batch WHERE kind='sales_monthly_source' AND state='committed'");assert.equal(src[0].n,0,'the Admin uploads the sales history in step 1');
 const units=await seedRows('SELECT c.code,cc.unit_code FROM company_channel cc JOIN company c ON c.id=cc.company_id GROUP BY 1,2 ORDER BY 1');
 assert.deepEqual(units,[{code:'MAJAAL',unit_code:'M2'},{code:'TIKA',unit_code:'KG'}],'one unit per company');
});
test('deterministic: building the seed again gives the same demo',async()=>{
 const before=await content();
 await demoReady({force:true});
 assert.deepEqual(await content(),before);
});
