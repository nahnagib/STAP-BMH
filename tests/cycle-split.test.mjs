// UX redesign slice 4 (D-88): Split Target — balance per company-channel for the top bars, and "Send to my team":
// only when every cell is split exactly, only by the owner, only where someone below splits their own part;
// audited and queued for email; the page shows when it was sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import {query} from '../lib/db.mjs';
import {cycleWorld,completeWorkforce,ok} from './cycle-world.mjs';

let W,S,N={};
const equal=(total,kids)=>{const cents=BigInt(Math.round(Number(total)*100)),base=cents/BigInt(kids.length);
 return kids.map((k,i)=>{const v=i===kids.length-1?cents-base*BigInt(kids.length-1):base;return {child:k.id,volume:`${v/100n}.${String(v%100n).padStart(2,'0')}`};});};   // D-119: volume
const takers=t=>t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT'||r.hasChildren);

test.before(async()=>{W=await cycleWorld();S=W.S;await completeWorkforce(W);N.b2c=await W.director(42);N.samar=await W.team('MJ-BEN-BC-01');});

test('the page gets one balance per company-channel and knows whether "Send to my team" applies', async()=>{
 const t=await W.table(N.b2c.id,null,S.Mohamed);
 assert.deepEqual(t.balances.map(b=>[b.assigned,b.ok]).sort(),[['2500.000000',false],['6000.000000',false]],'volume: 100,000 @ 40 and 300,000 @ 50');
 assert.deepEqual(t.send,{sentAt:null},'Samar splits her own team');
 assert.equal((await W.table(N.samar.id,null,S.Samar)).send,null,'a team leader splits to people: nothing to send');
});

test('send is refused until every cell is split exactly, naming each cell', async()=>{
 const mj=W.cell('MAJAAL','B2C'),tk=W.cell('TIKA','B2C');
 let r=await W.post(`scopes/${N.b2c.id}/send`,{},S.Mohamed);
 assert.equal(r.status,422);assert.equal(r.body.details.code,'NOT_BALANCED');assert.equal(r.body.details.problems.length,2);
 await W.allocate(N.b2c.id,mj,equal('6000',takers(await W.table(N.b2c.id,mj,S.Mohamed))),S.Mohamed);
 r=await W.post(`scopes/${N.b2c.id}/send`,{},S.Mohamed);
 assert.deepEqual(r.body.details.problems.map(p=>[p.company,p.channel,p.remaining]),[['TIKA','B2C','2500.000000']],'one cell balanced cannot hide the other');
 assert.equal((await W.post(`scopes/${N.b2c.id}/send`,{},S.Mustapha)).status,403,'not the owner');
 await W.allocate(N.b2c.id,tk,equal('2500',takers(await W.table(N.b2c.id,tk,S.Mohamed))),S.Mohamed);
});

test('once balanced: sent, audited, queued for the team leader, and shown on the page', async()=>{
 const r=await ok(W.post(`scopes/${N.b2c.id}/send`,{},S.Mohamed),'send');
 assert.ok(r.sentTo.includes(N.samar.name));assert.ok(r.recipients>=1);
 const q=await query(`SELECT count(*)::int n FROM notification_outbox o JOIN role_assignment ra ON ra.user_id=o.recipient_user_id AND ra.employee_key=63 AND ra.active
  JOIN audit_event e ON e.id=o.event_id WHERE o.template='targets-sent' AND e.cycle_id=$1`,[W.id]);
 assert.equal(q.rows[0].n,1);
 assert.ok((await W.table(N.b2c.id,null,S.Mohamed)).send.sentAt);
 // the team leader now has her figure on Home
 const h=await ok(W.get('home',S.Samar),'home');assert.ok(h.targets.some(x=>x.value!==null));
});

// D-88 Excel style: the info block, the seasonality (Total 100.00) and the monthly split come from the server's engines.
test('the page carries the info block, a seasonality that adds up to 100 and monthly splits equal to the annual', async()=>{
 const mj=W.cell('MAJAAL','B2C'),t=await W.table(N.b2c.id,mj,S.Mohamed);
 assert.deepEqual([t.info.company,t.info.channel,t.info.level,t.info.year],['MAJAAL','B2C','DIRECTOR',2027]);
 assert.equal(t.info.status,'READY_FOR_SUBMISSION');
 assert.equal(t.seasonality.total,'100.000000');assert.equal(t.seasonality.ok,true);assert.equal(t.seasonality.months.length,12);
 const sumOf=(list,f)=>list.reduce((a,m)=>a+BigInt(Math.round(Number(m[f])*100)),0n);
 assert.equal(sumOf(t.monthly.scope.months,'value'),30000000n,'months of the whole scope = its annual target');
 assert.equal(t.monthly.scope.total.value,'300000.000000');assert.equal(t.monthly.scope.total.volume,'6000.000000','and its annual volume');
 assert.equal(sumOf(t.monthly.scope.months,'volume'),600000n,'months in volume add up exactly (D-119)');
 for(const r of t.rows.filter(r=>r.plan)){const m=t.monthly.rows[r.id];assert.equal(m.total.value,r.plan.value,r.name);assert.equal(m.total.volume,r.plan.volume,r.name);assert.equal(sumOf(m.months,'pct'),10000n,'row % = 100');
  for(const x of m.months)assert.ok(Math.abs(Number(x.value)-Number(x.volume)*Number(r.plan.asp))<=0.02,'month value = month volume × ASP (rounding residual in the last month)');}
 const empty=await W.table(N.samar.id,mj,S.Samar);
 const person=empty.rows.find(r=>!r.plan);if(person)assert.deepEqual(empty.monthly.rows[person.id],{months:null,note:'NO_TARGET'},'no target, no months (never zero)');
});

test('a row far from its forecast is a flag only; the reason is optional (D-98 reverses D-88)', async()=>{
 const mj=W.cell('MAJAAL','B2C'),t=await W.table(N.samar.id,mj,S.Samar);
 const kids=t.rows.filter(r=>r.type==='EMPLOYEE_ASSIGNMENT'),total=Number(t.balance.assigned);
 // everything on the first person, nothing on the others: both far from their forecasts, no reason written
 const rows=kids.map((k,i)=>({child:k.id,volume:i===0?String(total):'0',justification:''}));
 await W.allocate(N.samar.id,mj,rows,S.Samar);
 const after=await W.table(N.samar.id,mj,S.Samar);
 assert.deepEqual(after.submit.blockers.filter(x=>x.code==='REASON_MISSING'),[],'no reason needed');
 assert.ok(after.submit.flags.some(f=>f.code==='FAR_FROM_FORECAST'),'the amber flag stays as information');
 const r=await W.submit(N.samar.id,S.Samar);
 assert.ok(!(r.body?.details?.problems||[]).some(p=>p.code==='REASON_MISSING'),'Submit is not refused for a missing reason');
});

// The Excel export: server side, scope-checked, one sheet per scope and company-channel, numbers as numbers.
async function download(path,s){
 const {handle}=await import('../lib/api.mjs');
 const PORT=process.env.PORT||'4310',route=`cycles/${W.id}/${path}`;
 const res=await handle(new Request(`http://127.0.0.1:${PORT}/api/${route}`,{headers:{host:`127.0.0.1:${PORT}`,cookie:s.cookie,'x-stap-role':s.role}}),route.split('?')[0].split('/'));
 return {status:res.status,buf:Buffer.from(await res.arrayBuffer())};
}
test('Export to Excel: one sheet per scope and company-channel, totals = the annual target, only within scope', async()=>{
 const {default:ExcelJS}=await import('exceljs');
 const r=await download(`scopes/${N.b2c.id}/export`,S.Mohamed);assert.equal(r.status,200);
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(r.buf);
 const names=wb.worksheets.map(w=>w.name);
 assert.ok(names.some(n=>n.includes('MAJAAL B2C'))&&names.some(n=>n.includes('TIKA B2C')),names.join(' | '));
 assert.ok(names.some(n=>n.startsWith(N.samar.name.slice(0,20))),'the scopes below get their own sheet');
 const ws=wb.worksheets.find(w=>w.name.startsWith(N.b2c.name.slice(0,15))&&w.name.includes('MAJAAL'));
 const rows=[];ws.eachRow(row=>rows.push(row.values.slice(1)));
 const at=label=>rows.findIndex(v=>v[0]===label);
 assert.ok(at('Seasonality')>0&&at('People')>0&&at('Monthly split')>0,'info block, seasonality, grid, monthly split');
 assert.equal(rows[at('Plan')][1],(await W.read()).cycle.name);
 const totals=rows.filter(v=>v[0]==='Total');
 assert.equal(totals[0][1],100,'seasonality Total = 100.00');assert.equal(totals[0][2],'OK');
 assert.equal(rows[at('People')+1][9],'Target Value','SPLIT_CLEANUP Part 2: no Grade column, Target Value is the 10th column');
 assert.ok(!rows[at('People')+1].includes('Grade'),'no Grade column in the export');
 assert.equal(totals[1][9],300000,'grid Total target value = annual');
 assert.equal(totals[2][3],300000,'monthly Total = annual');
 assert.equal(typeof rows[at('Monthly split')+2][3],'number','numbers are numbers');
 const months=rows.slice(at('Monthly split')+2,at('Monthly split')+14).reduce((a,v)=>a+Math.round(v[3]*100),0);
 assert.equal(months,30000000,'Σ months = the annual target');
 assert.notEqual((await download(`scopes/${N.b2c.id}/export`,S.Mustapha)).status,200,'another channel’s director cannot export it');
 const ar=await download(`scopes/${N.b2c.id}/export?lang=ar`,S.Mohamed);const w2=new ExcelJS.Workbook();await w2.xlsx.load(ar.buf);
 assert.equal(w2.worksheets[0].views[0].rightToLeft,true,'Arabic sheets read right to left');
});
