// The whole 2027 cycle on the test database, through the API with each person's own login and made-up numbers:
// Admin targets → Directors → Managers → seat splits → approvals back up → Admin check → CCO → CFO → CEO,
// with a Director rejection (one item), a CFO rejection, refused gaps, scope blocks and a branch reopen.
import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../lib/api.mjs';
import {query,pool} from '../lib/db.mjs';
import {previewV4,commitV4} from '../lib/import-v4.mjs';
import {resetTestDb} from './helpers.mjs';
import {buildWorkbook} from './fixture-v4.mjs';

const PORT=process.env.PORT||'4310',BASE=`http://127.0.0.1:${PORT}`;
async function call(route,{method='GET',data,s}={}){
 const headers={host:`127.0.0.1:${PORT}`};if(method!=='GET')headers.origin=BASE;
 if(s){headers.cookie=s.cookie;headers['x-stap-role']=s.role;if(method!=='GET')headers['x-csrf-token']=s.csrf;}
 if(method!=='GET'){headers['content-type']='application/json';data??={};}
 const res=await handle(new Request(`${BASE}/api/${route}`,{method,headers,body:data!==undefined?JSON.stringify(data):undefined}),route.split('?')[0].split('/'));
 return {status:res.status,body:await res.json().catch(()=>null),cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
const ok=async(p,label)=>{const r=await p;assert.equal(r.status,200,`${label}: ${r.status} ${JSON.stringify(r.body)}`);return r.body;};
const m=v=>Array(12).fill(String(v));
const LOG=[];const note=(who,what)=>LOG.push(`${who.padEnd(18)} ${what}`);
const S={};   // name → session
let nodes=[];
const node=(name,level)=>{const n=nodes.find(x=>x.name===name&&(!level||x.level===level));assert.ok(n,`node ${name}`);return n;};
async function refresh(s=S.Admin){nodes=(await ok(call('plan',{s}),'overview')).nodes;return nodes;}
async function detail(name,s,level){return ok(call('plan/nodes/'+node(name,level).id,{s}),'detail '+name);}
// Save a split given {childName|seatKey: monthly amount}, then (for non-team nodes) release it.
async function split(name,s,amounts,{level,release=true}={}){
 const d=await detail(name,s,level),children=d.children.map(c=>({key:c.key,months:m(amounts[c.name]??amounts[c.key]??0)}));
 await ok(call(`plan/nodes/${d.node.id}/split`,{method:'POST',data:{children,version:d.node.version},s}),'split '+name);
 if(release&&d.node.level!=='team')await ok(call(`plan/nodes/${d.node.id}/release`,{method:'POST',s}),'release '+name);
 return d;
}
const act=(name,what,s,data,level)=>call(`plan/nodes/${node(name,level).id}/${what}`,{method:'POST',data,s});
const B2B_TEAMS=['مبيعات الشركات','مبيعات الشركات - غرب','التوزيع','مبيعات المنطقة الشرقية B2B','مبيعات طرابلس B2B','مبيعات مصراتة B2B'];

test.before(async()=>{
 await resetTestDb();
 const a=await call('setup',{method:'POST',data:{name:'Test Admin',email:'admin@test.local',password:'admin-password-123'}});
 const me=await call('session',{s:{cookie:a.cookie,role:'Admin'}});S.Admin={cookie:a.cookie,csrf:me.body.csrf,role:'Admin'};
 const p=await previewV4({id:me.body.user.id,display_name:'Test Admin',role:'Admin'},await buildWorkbook({months:[1,2,3,4,5,6,7,8,9,10,11,12]}),'fixture.xlsx');
 assert.equal(p.canCommit,true,JSON.stringify(p.issues.filter(i=>i.severity==='error')));await commitV4({id:me.body.user.id,display_name:'Test Admin',role:'Admin'},p.id);
 for(const r of ['CCO','CFO','CEO']){const u=(await query("INSERT INTO app_user(external_code,display_name) VALUES($1,$2) RETURNING id",['T-'+r,'Test '+r])).rows[0];await query('INSERT INTO role_assignment(user_id,role) VALUES($1,$2)',[u.id,r]);}
 for(const u of (await call('accounts',{s:S.Admin})).body.filter(x=>!x.roles.some(r=>r.role==='Admin'))){
  const email=u.display_name.toLowerCase().replace(/[^a-z]+/g,'.')+'@test.local';
  const otp=(await call(`accounts/${u.id}/issue-password`,{method:'POST',data:{email},s:S.Admin})).body.password;
  const l=await call('login',{method:'POST',data:{email,password:otp}}),se=await call('session',{s:{cookie:l.cookie,role:u.roles[0].role}});
  const s={cookie:l.cookie,csrf:se.body.csrf,role:u.roles[0].role};
  await ok(call('password',{method:'POST',data:{current:otp,password:'own-password-'+u.display_name.length+'xyz'},s}),'password');
  S[u.display_name.startsWith('Test ')?u.roles[0].role:u.display_name.split(' ')[0]]=s;   // C-level by role, others by first name
 }
});

test('2027 cycle: Admin targets → Directors → Managers → seats → approvals → CCO → CFO → CEO',async()=>{
 const since=(await query('SELECT clock_timestamp() t')).rows[0].t;   // the activity log is append-only and keeps earlier runs
 const {Admin,Mustapha,Mohamed,Muhaned,Marwan,Ibrahim,Samar}=S,C={CCO:S.CCO,CFO:S.CFO,CEO:S.CEO};
 // ---- Admin starts the plan
 assert.equal((await call('plan/start',{method:'POST',s:Samar})).status,403,'only the Admin starts the plan');
 const started=await ok(call('plan/start',{method:'POST',s:Admin}),'start');note('Admin',`started the 2027 plan: ${started.nodes} nodes, ${started.seats} seats`);
 await refresh();
 assert.equal(nodes.filter(n=>n.level==='segment').length,2);
 assert.deepEqual(nodes.filter(n=>n.level==='manager').map(n=>n.name).sort(),['Ibrahim Garguom · B2B','Marwan Alabbar · B2B','Muhaned Eljahawi · B2B']);
 assert.equal(nodes.filter(n=>n.level==='team').length,20,'6 B2B + 14 active B2C teams; the 2 inactive teams get no targets');
 assert.equal(node('فريق المعرض الرئيسي').splitter.name,'Samar Elarebi');
 assert.equal(node('مبيعات 11 يونيو').splitter.name,'Mohamed Eljhawi','B2C team without a leader: the Director splits it');
 assert.equal(node('مبيعات الشركات - غرب').splitter.name,'Muhaned Eljahawi','B2B team without a leader: the Manager splits it');
 assert.equal(node('مبيعات الإدارة').seats,1,"Mohamed Eljhawi's own quota seat");
 // ---- Admin: Group 12,000,000 (1,000,000 a month), B2B 700,000 and B2C 300,000 a month
 const g=node('Group 2027');
 await ok(call('plan/group-target',{method:'POST',data:{months:m(1000000),version:g.version},s:Admin}),'group target');
 await split('Group 2027',Admin,{B2B:700000,B2C:299000},{release:false});
 const refused=await call(`plan/nodes/${g.id}/release`,{method:'POST',s:Admin});
 assert.equal(refused.status,422,'B2B + B2C 1,000 short every month (12,000 for the year) is refused');
 note('Admin','segments 1,000 LYD/month short of the Group: refused (year gap 12,000 > 1,000 tolerance)');
 await split('Group 2027',Admin,{B2B:700000,B2C:300000});note('Admin','Group 12,000,000; B2B 8,400,000; B2C 3,600,000 → released');
 // ---- scope: nobody sees outside their part
 await refresh(Samar);assert.deepEqual(nodes.map(n=>n.name),['فريق المعرض الرئيسي'],'Samar sees only her team');
 await refresh(Marwan);assert.ok(!nodes.some(n=>n.name==='مبيعات طرابلس B2B'));
 await refresh(Mohamed);assert.ok(!nodes.some(n=>n.level==='manager'),'B2C Director sees no B2B managers');
 await refresh(Admin);
 assert.equal((await call('plan/nodes/'+node('B2B').id,{s:Mohamed})).status,403,'B2C Director blocked from B2B');
 assert.equal((await act('B2B','release',Muhaned)).status,403,'a Manager cannot release the Director\'s split');
 // ---- Directors
 await split('B2B',Mustapha,{'Muhaned Eljahawi · B2B':300000,'Marwan Alabbar · B2B':250000,'Ibrahim Garguom · B2B':150000});note('Mustapha Shaddad','B2B → Muhaned 3.6M, Marwan 3.0M, Ibrahim 1.8M → released');
 await split('B2C',Mohamed,{'فريق المعرض الرئيسي':150000,'مبيعات 11 يونيو':100000,'مبيعات الإدارة':50000});note('Mohamed Eljhawi','B2C straight to teams: المعرض الرئيسي 1.8M, 11 يونيو 1.2M, الإدارة (own) 0.6M → released');
 // ---- Managers
 await refresh(Admin);
 await split('Muhaned Eljahawi · B2B',Muhaned,{'مبيعات الشركات':200000,'مبيعات الشركات - غرب':100000});
 await split('Marwan Alabbar · B2B',Marwan,{'مبيعات المنطقة الشرقية B2B':250000});
 await split('Ibrahim Garguom · B2B',Ibrahim,{'مبيعات طرابلس B2B':90000,'مبيعات مصراتة B2B':60000});
 note('Managers','split to their teams → released');
 // ---- Seats. Samar uses Suggest split (last year's seat plan: 20,000 vs 30,000 a month → 60,000 / 90,000)
 await refresh(Admin);
 const sam=await detail('فريق المعرض الرئيسي',Samar);
 const sug=await ok(call(`plan/nodes/${sam.node.id}/suggest`,{s:Samar}),'suggest');
 assert.deepEqual(sug.children.map(c=>[c.key,c.months[0]]),[['MJ-BEN-BC-01-S47','60000.000'],['MJ-BEN-BC-01-S63','90000.000']]);
 await ok(call(`plan/nodes/${sam.node.id}/split`,{method:'POST',data:{children:sug.children.map((c,i)=>({key:c.key,months:i===0?c.months.map((v,j)=>j===3?'85000':v):c.months})),version:sam.node.version},s:Samar}),'samar split');
 const gapRefused=await act('فريق المعرض الرئيسي','submit',Samar);
 assert.equal(gapRefused.status,422,'April 5,000 short: submit refused');note('Samar Elarebi','April 5,000 LYD short → submit refused');
 await split('فريق المعرض الرئيسي',Samar,{'MJ-BEN-BC-01-S63':90000,'MJ-BEN-BC-01-S47':60000});
 assert.equal((await act('فريق المعرض الرئيسي','approve',Marwan)).status,403,'a Manager of another scope cannot approve');
 await ok(act('فريق المعرض الرئيسي','submit',Samar),'samar submit');note('Samar Elarebi','team split to 2 seats (Suggest split) → submitted to Mohamed Eljhawi');
 // teams without a leader: the next level up splits and its submission is its approval
 const seatSplit=async(team,s,amounts)=>{await split(team,s,amounts);const r=await ok(act(team,'submit',s),'submit '+team);assert.equal(r.status,'approved');};
 await seatSplit('مبيعات الشركات',Muhaned,{'MJ-EST-BB-S53':200000});
 await seatSplit('مبيعات الشركات - غرب',Muhaned,{'MJ-WST-BB-S3':100000});
 await seatSplit('التوزيع',Muhaned,{});
 await seatSplit('مبيعات المنطقة الشرقية B2B',Marwan,{'TK-EST-BB-S37':250000});
 await seatSplit('مبيعات طرابلس B2B',Ibrahim,{'TK-WST-BB-S2':90000});
 await seatSplit('مبيعات مصراتة B2B',Ibrahim,{'TK-CNT-BB-S71':60000});
 await refresh(Admin);
 for(const t of nodes.filter(n=>n.level==='team'&&n.parent===node('B2C').id&&n.name!=='فريق المعرض الرئيسي'))await seatSplit(t.name,Mohamed,{'TK-TRI-BC-01-S7':100000,'MJ-BEN-BC-05-S42':50000});
 note('Managers/Director','teams without a Team Leader split to seats by the next level up (approved with the submission)');
 await ok(act('فريق المعرض الرئيسي','approve',Mohamed),'approve samar');note('Mohamed Eljhawi',"approved Samar's team");
 // ---- Managers submit; the Director rejects Muhaned's, naming one team
 for(const [mg,s] of [['Muhaned Eljahawi · B2B',Muhaned],['Marwan Alabbar · B2B',Marwan],['Ibrahim Garguom · B2B',Ibrahim]])await ok(act(mg,'submit',s),'submit '+mg);
 assert.equal((await act('Muhaned Eljahawi · B2B','reject',Mustapha,{comment:''})).status,422,'a rejection needs a comment');
 await refresh(Admin);const west=node('مبيعات الشركات - غرب');
 await ok(act('Muhaned Eljahawi · B2B','reject',Mustapha,{comment:'West is too low for 2027.',items:[{key:west.id,reason:'Raise West to 120,000 a month; take it from مبيعات الشركات.'}]}),'reject');
 await refresh(Admin);
 assert.equal(node('Muhaned Eljahawi · B2B').status,'rejected');assert.equal(node('مبيعات الشركات - غرب').status,'rejected','the named team goes back too');
 assert.equal(node('مبيعات الشركات').status,'approved');assert.equal(node('Marwan Alabbar · B2B').status,'submitted','other managers are untouched');
 note('Mustapha Shaddad','REJECTED Muhaned (back one level): "West is too low for 2027." item: مبيعات الشركات - غرب');
 // Muhaned moves 20,000 a month from مبيعات الشركات to West: that approved team reopens, nothing else
 await split('Muhaned Eljahawi · B2B',Muhaned,{'مبيعات الشركات':180000,'مبيعات الشركات - غرب':120000});
 await refresh(Admin);assert.equal(node('مبيعات الشركات').status,'draft','changed approved number → that team reopens');assert.equal(node('التوزيع').status,'approved','unchanged team keeps its approval');
 await seatSplit('مبيعات الشركات',Muhaned,{'MJ-EST-BB-S53':180000});await seatSplit('مبيعات الشركات - غرب',Muhaned,{'MJ-WST-BB-S3':120000});
 await ok(act('Muhaned Eljahawi · B2B','submit',Muhaned),'resubmit');note('Muhaned Eljahawi','moved 240,000/year to West, re-split both seats, resubmitted');
 for(const mg of ['Muhaned Eljahawi · B2B','Marwan Alabbar · B2B','Ibrahim Garguom · B2B'])await ok(act(mg,'approve',Mustapha),'approve '+mg);
 note('Mustapha Shaddad','approved the three managers');
 // ---- Directors submit to the Admin; Admin approves and runs the consistency check
 await ok(act('B2B','submit',Mustapha),'B2B submit');await ok(act('B2C','submit',Mohamed),'B2C submit');
 assert.equal((await call('plan/check',{method:'POST',s:Admin})).status,422,'check refused while segments are only submitted');
 await ok(act('B2B','approve',Admin),'B2B approve');await ok(act('B2C','approve',Admin),'B2C approve');
 const chk=await ok(call('plan/check',{method:'POST',s:Admin}),'check');assert.ok(chk.checks.every(c=>c.ok));
 note('Admin',`approved both segments; consistency check passed (${chk.checks.length} checks) → CCO`);
 // ---- CCO → CFO (rejects, back to CCO) → CCO → CFO → CEO
 assert.equal((await call('plan/approve',{method:'POST',s:C.CFO})).status,403,'the CFO waits for the CCO');
 await ok(call('plan/approve',{method:'POST',s:C.CCO}),'CCO');note('CCO','approved → CFO');
 await ok(call('plan/reject',{method:'POST',data:{comment:'Explain the B2C phasing before I approve.'},s:C.CFO}),'CFO reject');
 assert.equal((await ok(call('plan',{s:Admin}),'o')).plan.stage,'CCO');note('CFO','REJECTED (back to CCO): "Explain the B2C phasing before I approve."');
 await ok(call('plan/approve',{method:'POST',data:{comment:'Phasing explained.'},s:C.CCO}),'CCO again');
 await ok(call('plan/approve',{method:'POST',s:C.CFO}),'CFO');await ok(call('plan/approve',{method:'POST',s:C.CEO}),'CEO');
 note('CCO → CFO → CEO','approved; the plan is final');
 const o=await ok(call('plan',{s:Admin}),'final');assert.equal(o.plan.stage,'approved');
 // ---- the seat lines are now the 2027 targets; golden rule
 const t=(await query("SELECT count(*)::int n,sum(revenue)::text total FROM target_line WHERE year=2027")).rows[0];
 assert.equal(t.total,'12000000.000');
 const months=(await query("SELECT month,sum(revenue)::text r FROM target_line WHERE year=2027 GROUP BY month ORDER BY month")).rows;assert.ok(months.every(r=>r.r==='1000000.000'));
 const seg=(await query("SELECT segment_code,sum(revenue)::text r FROM target_line_view WHERE year=2027 GROUP BY 1 ORDER BY 1")).rows;assert.deepEqual(seg.map(r=>r.r),['8400000.000','3600000.000']);
 const mg=(await query("SELECT sales_manager_key k,sum(revenue)::text r FROM target_line_view WHERE year=2027 AND segment_code='B2B' GROUP BY 1 ORDER BY 1")).rows;
 assert.deepEqual(mg.map(r=>[r.k,r.r]),[[34,'1800000.000'],[37,'3000000.000'],[53,'3600000.000']]);
 note('Result',`2027 targets written: ${t.n} seat-months, ${t.total} LYD; B2B ${seg[0].r}, B2C ${seg[1].r}; every month 1,000,000`);
 // ---- timeline and activity log
 const d=(await query("SELECT decision,count(*)::int n FROM plan_decision GROUP BY 1 ORDER BY 1")).rows;
 assert.ok(d.find(x=>x.decision==='reject').n>=3,'the Director rejection, its item and the CFO rejection are in the timeline');
 const logged=(await query("SELECT count(*)::int n FROM activity_log WHERE action='plan_rejected' AND created_at>=$1 AND comment IN ('West is too low for 2027.','Explain the B2C phasing before I approve.')",[since])).rows[0].n;assert.equal(logged,2);
 note('Timeline',d.map(x=>`${x.decision} ${x.n}`).join(', '));
 // ---- after approval, Ibrahim changes a number: only his branch reopens; 2027 stays as approved until re-approval
 await ok(act('مبيعات مصراتة B2B','reopen',Ibrahim,{comment:'A new hire in Misrata'}),'reopen');
 await refresh(Admin);
 assert.deepEqual(['مبيعات مصراتة B2B','Ibrahim Garguom · B2B','B2B','Group 2027'].map(n=>node(n).status),['draft','draft','draft','draft']);
 assert.deepEqual(['Marwan Alabbar · B2B','Muhaned Eljahawi · B2B','B2C','مبيعات طرابلس B2B'].map(n=>node(n).status),['approved','approved','approved','approved']);
 assert.equal((await ok(call('plan',{s:Admin}),'o')).plan.stage,'building');
 assert.equal((await query("SELECT sum(revenue)::text t FROM target_line WHERE year=2027")).rows[0].t,'12000000.000','the approved 2027 targets stand until the change is approved');
 note('Ibrahim Garguom','reopened مبيعات مصراتة B2B after approval: only that branch (team → Ibrahim → B2B → Group) reopened');
 console.log('\n2027 test cycle (test database, made-up numbers):\n'+LOG.map(l=>'  '+l).join('\n'));
});

test.after(()=>pool.end());
