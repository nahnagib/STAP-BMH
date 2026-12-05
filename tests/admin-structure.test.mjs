// ADMIN_ONLY_STRUCTURE Parts 1–2 (D-154…D-156): only the Admin creates or changes teams, people and Reports to — every
// other role gets 403 (STRUCTURE_ADMIN_ONLY) on every structure API, whatever it sends; the Admin's People & Teams
// page refuses loops, self-reporting, an inactive manager, a missing leader and a seller without a team; the template's
// "Export" example built on the page shows up in the plan (Name X a row on the Director's Split screen; Name X splits to
// Name 1, Name 2 and "Me (my own sales)"); a manager's request for a new position becomes a planned hire only when the
// Admin approves it; the Director's My Team screen has no team/person actions and names the Admin.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {query,pool} from '../lib/db.mjs';
import {passwordHash} from '../lib/auth.mjs';
import {en,ar} from '../lib/i18n/messages.mjs';
import {cycleWorld,ok,call} from './cycle-world.mjs';

let W,S,seller;
const P=(path,data,s)=>call('people-teams/'+path,{method:'POST',data,s});
// the template's example (keys 54, 201–203) built through the page, before the plan is set up
async function buildExport(S){
 await ok(P('people/54',{company:'Group',segment:'B2B',title:'Director',seller:false,status:'Active'},S.Admin),'54 B2B Director');
 await ok(P('people/42',{company:'Majaal',segment:'B2C',team:'MJ-BEN-BC-05',title:'Director',seller:true,status:'Active'},S.Admin),'42 B2C Director');
 await ok(P('teams',{key:'MJ-EXP-BB',name:'Export',company:'Majaal',segment:'B2B',city:'Tripoli',status:'Active',validFrom:'2027-01'},S.Admin),'team Export');
 await ok(P('people',{key:201,name:'Name X',email:'name.x@example.ly',company:'Majaal',segment:'B2B',team:'MJ-EXP-BB',reportsTo:54,title:'Team Leader',seller:true,status:'Active',joining:'2024-03-01'},S.Admin),'Name X');
 await ok(P('people',{key:202,name:'Name 1',company:'Majaal',segment:'B2B',team:'MJ-EXP-BB',reportsTo:201,title:'Salesperson',seller:true,status:'Active',joining:'2025-02-01'},S.Admin),'Name 1');
 await ok(P('people',{key:203,name:'Name 2',company:'Majaal',segment:'B2B',team:'MJ-EXP-BB',reportsTo:201,title:'Salesperson',seller:true,status:'Active',joining:'2027-01-01'},S.Admin),'Name 2');
 await ok(P('teams/MJ-EXP-BB',{leader:201},S.Admin),'leader Name X');
}
test.before(async()=>{
 W=await cycleWorld({launch:false,beforeSetup:async s=>{S=s;await buildExport(s);}});
 const u=(await query("INSERT INTO app_user(external_code,display_name,email) VALUES('T-SP202','Name 1','name1@test.local') RETURNING id")).rows[0];
 await query("INSERT INTO role_assignment(user_id,role,employee_key) VALUES($1,'Salesperson',202)",[u.id]);
 await query('INSERT INTO local_credential(user_id,password_hash) VALUES($1,$2)',[u.id,await passwordHash('salesperson-password-1')]);
 const l=await call('login',{method:'POST',data:{email:'name1@test.local',password:'salesperson-password-1'}}),se=await call('session',{s:{cookie:l.cookie,role:'Salesperson'}});
 seller={cookie:l.cookie,csrf:se.body.csrf,role:'Salesperson'};
});
test.after(()=>pool.end());

test('every structure API answers 403 to the Director, managers, Team Leader, salesperson and CCO',async()=>{
 const team=await W.node(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible===201),dir=await W.director(54);
 const routes=[['people-teams','GET'],['people-teams/teams','POST',{key:'MJ-NEW-BB',name:'New',company:'Majaal',segment:'B2B'}],['people-teams/teams/MJ-EXP-BB','POST',{name:'Renamed'}],
  ['people-teams/teams/MJ-EXP-BB/delete','POST'],['people-teams/people','POST',{key:300,name:'New person',company:'Majaal',segment:'B2B'}],['people-teams/people/202','POST',{reportsTo:54,confirm:true}],
  ['people/202/reports-to','POST',{reportsTo:54,confirm:true}],['org/teams','POST',{key:'MJ-NEW-BB',name:'x',region:'East',segment:'B2B'}],['org/teams/MJ-EXP-BB','POST',{name:'x'}],
  [`cycles/${W.id}/workforce/teams`,'POST',{name:'Director team',parent:dir.id}],[`cycles/${W.id}/workforce/hires`,'POST',{title:'x',parent:team.id,city:'Tripoli',grade:'Junior',joiningDate:'2027-03-01'}],
  [`cycles/${W.id}/workforce/members`,'POST',{employeeKey:7,parent:team.id}],['hire-requests/00000000-0000-0000-0000-000000000000/decide','POST',{approve:true}]];
 for(const [who,s] of [['Director',S.Mustapha],['Director B2C',S.Mohamed],['Sales Manager',S.Muhaned],['Team Leader',S.Samar],['Salesperson',seller],['CCO',S.CCO]])
  for(const [route,method,data] of routes){const r=await call(route,{method,data,s});
   assert.equal(r.status,403,`${who} ${method} ${route}: ${r.status} ${JSON.stringify(r.body)}`);
   if(route.startsWith('people-teams')||route.includes('/workforce/')||route.startsWith('hire-requests'))assert.equal(r.body.details?.code,'STRUCTURE_ADMIN_ONLY',`${who} ${route}`);}
 assert.equal((await query("SELECT count(*)::int n FROM sales_team WHERE key='MJ-NEW-BB'")).rows[0].n,0,'nothing created');
});
test('the Export example: Name X is a row on the Director\'s Split screen; Name X splits to Name 1, Name 2 and "Me (my own sales)"',async()=>{
 const c=(await query('SELECT config FROM planning_cycle WHERE id=$1',[W.id])).rows[0].config;assert.equal(c.structure,'REPORTS_TO');
 await W.setReferences();
 await ok(W.post('accept-provisional',{version:await W.version(),comment:'December later'},S.Admin),'accept');
 await ok(W.post('launch',{version:await W.version()},S.Admin),'launch');
 await ok(W.post('workforce/complete',{},S.Mustapha),'complete B2B');
 const v=await ok(W.get('split',S.Mustapha),'Director split');
 assert.ok(v.rows.some(r=>r.name.startsWith('Name X')),`Name X on the Director's screen: ${v.rows.map(r=>r.name).join(', ')}`);
 const x=await W.node(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible===201);
 const xv=await ok(W.get('split/'+x.id,S.Admin),'Name X split');
 const names=xv.rows.map(r=>r.self?'Me':r.name);
 for(const n of ['Name 1','Name 2','Me'])assert.ok(names.some(y=>y.startsWith(n)),`${n} in ${names.join(', ')}`);
});
test('the page refuses a loop, self-reporting, an inactive manager, a missing leader and a seller without a team; audited',async()=>{
 const code=r=>r.body?.details?.problems?.map(p=>p.code)||[r.body?.details?.code];
 let r=await P('people/202',{reportsTo:202},S.Admin);assert.equal(r.status,422);assert.ok(code(r).includes('SELF'),JSON.stringify(r.body));
 r=await P('people/201',{reportsTo:202,confirm:true},S.Admin);assert.equal(r.status,422);assert.ok(code(r).includes('LOOP')||code(r).includes('REPORTING_LOOP'),JSON.stringify(r.body));
 await ok(P('people',{key:204,name:'Name Left',company:'Majaal',segment:'B2B',title:'Salesperson',seller:false,status:'Left',leftMonth:'2026-06',reportsTo:54},S.Admin),'a person who left');
 r=await P('people/203',{reportsTo:204,confirm:true},S.Admin);assert.equal(r.status,422);assert.ok(code(r).includes('MANAGER_NOT_ACTIVE'));
 r=await P('teams',{key:'MJ-NEW-BB',name:'New',company:'Majaal',segment:'B2B',leader:999},S.Admin);assert.equal(r.status,422);assert.ok(code(r).includes('LEADER_MISSING'));
 r=await P('people',{key:205,name:'No team',company:'Majaal',segment:'B2B',title:'Salesperson',seller:true,status:'Active',reportsTo:201},S.Admin);assert.equal(r.status,422);assert.ok(code(r).includes('SELLER_WITHOUT_TEAM'));
 r=await P('teams/MJ-EXP-BB',{status:'Closed'},S.Admin);assert.equal(r.status,409,'a team with active people is not closed');assert.equal(r.body.details.code,'TEAM_HAS_PEOPLE');
 r=await P('teams/MJ-EXP-BB/delete',{},S.Admin);assert.equal(r.status,409,'a team with people is never deleted');
 // a move during an open plan asks first, naming the plan
 r=await P('people/203',{reportsTo:54},S.Admin);assert.equal(r.status,409);assert.equal(r.body.details.code,'CONFIRM_STRUCTURE');assert.ok(r.body.details.plans.length>=1);
 const acts=(await query("SELECT action FROM audit_event WHERE created_at>=(SELECT created_at FROM planning_cycle WHERE id=$1)-interval '1 minute' AND action IN ('TEAM_ADDED','PERSON_ADDED','PERSON_CHANGED','TEAM_CHANGED')",[W.id])).rows.map(a=>a.action);
 for(const a of ['TEAM_ADDED','PERSON_ADDED','PERSON_CHANGED','TEAM_CHANGED'])assert.ok(acts.includes(a),a);
 const pt=await ok(call('people-teams',{s:S.Admin}),'page');assert.ok(pt.teams.some(t=>t.key==='MJ-EXP-BB'&&t.leader===201));assert.deepEqual(pt.byDirector,[],'no team created by a Director');
});
test('a request for a new position becomes a planned hire only when the Admin approves; rejected with a comment',async()=>{
 const x=await W.node(n=>n.type!=='EMPLOYEE_ASSIGNMENT'&&n.responsible===201);
 const base={parent:x.id,title:'Export seller',city:'Tripoli',joiningDate:'2027-04-01',grade:'Junior'};
 assert.equal((await W.post('hire-requests',base,S.Mohamed)).status,403,'not in the B2C Director\'s part');
 const q1=await ok(W.post('hire-requests',base,S.Mustapha),'request');const q2=await ok(W.post('hire-requests',{...base,title:'Second'},S.Mustapha),'request 2');
 const planned=async()=>(await query("SELECT count(*)::int n FROM workforce_member WHERE cycle_id=$1 AND kind='PLANNED' AND status<>'CANCELLED'",[W.id])).rows[0].n,before=await planned();
 assert.equal((await ok(W.get('hire-requests',S.Mustapha),'mine')).length,2);
 assert.equal((await call(`hire-requests/${q1.id}/decide`,{method:'POST',data:{approve:true},s:S.Mustapha})).status,403);
 // B2B gate is completed: reopen first, so the Admin may add the hire (the same rule as adding it directly)
 await ok(W.post('workforce/reopen',{comment:'new position'},S.Mustapha),'reopen');
 await ok(call(`hire-requests/${q1.id}/decide`,{method:'POST',data:{approve:true},s:S.Admin}),'approve');
 assert.equal(await planned(),before+1,'approved → a planned hire');
 assert.equal((await call(`hire-requests/${q2.id}/decide`,{method:'POST',data:{approve:false},s:S.Admin})).status,422,'a rejection needs a comment');
 await ok(call(`hire-requests/${q2.id}/decide`,{method:'POST',data:{approve:false,comment:'No budget'},s:S.Admin}),'reject');
 assert.equal(await planned(),before+1,'rejected → nothing created');
 const list=(await ok(call('people-teams',{s:S.Admin}),'page')).requests;assert.deepEqual(list.filter(r=>r.plan.id===W.id).map(r=>r.status).sort(),['APPROVED','REJECTED']);
 assert.equal((await query("SELECT count(*)::int n FROM audit_event WHERE cycle_id=$1 AND action IN ('HIRE_REQUESTED','HIRE_REQUEST_APPROVED','HIRE_REQUEST_REJECTED')",[W.id])).rows[0].n,4);
});
test('My Team (Director): no team or person actions, the Admin named; workforce answers canEdit false',async()=>{
 const wf=await ok(W.get('workforce',S.Mustapha),'workforce');
 assert.equal(wf.channels[0].canEdit,false);assert.equal(wf.channels[0].canRequest,true);assert.equal(wf.admin.name,'Test Admin');
 const src=fs.readFileSync(new URL('../app/cycle/team-tab.js',import.meta.url),'utf8');
 assert.ok(src.includes("t('team.adminOnly'"),'the one line naming the Admin');
 assert.ok(/editable=ch\.canEdit/.test(src),'actions only when the server says canEdit (Admin)');
 for(const k of ['team.adminOnly','team.act.request','pt.title','pt.tab.teams','pt.tab.people','pt.tab.requests'])assert.ok(en[k]&&ar[k],k);
 assert.match(en['team.adminOnly'],/Teams and people are managed by the Admin\. Ask the Admin to change this\./);
});
