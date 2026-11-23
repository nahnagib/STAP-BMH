import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {parseV4,previewV4,commitV4} from '../lib/import-v4.mjs';
import {query,pool} from '../lib/db.mjs';
import {resetTestDb,makeAdmin} from './helpers.mjs';

// A small workbook in the V4 layout: one Majaal B2B team (Muhaned's own quota + a vacant seat), one Majaal
// B2C team (Samar), a 2025 row with no team, and the Director rows / Manager_Targets / Checks that verify them.
const people=[[53,'Muhaned Eljahawi','SalesManager'],[63,'Samar Elarebi','Teamleader'],[47,'Mohammad Al-Araibi','Salesperson'],[54,'Mustapha Shaddad','Director'],[42,'Mohamed Eljhawi','Director'],[37,'Marwan Alabbar','SalesManager'],[34,'Ibrahim Garguom','SalesManager'],[60,'Salam Madhoun','Salesperson']];
function build({checksOff=0,badTeam=false,unapplied=false}={}){
 const wb=new ExcelJS.Workbook(),sheet=(n,h,rows)=>{const ws=wb.addWorksheet(n);ws.addRow(h);rows.forEach(r=>ws.addRow(h.map(k=>r[k]??null)));};
 const T=[],months=[[2026,1],[2026,2]];
 for(const [y,m] of months){
  const ym=`${y}-${String(m).padStart(2,'0')}`;
  T.push({Year:y,Month:m,YearMonth:ym,TargetLevel:'Salesperson',Company:'Majaal',SalesTeam:'مبيعات الشركات',SalesTeamKey:'MJ-EST-BB',Salesperson:'Muhaned Eljahawi',SalesSegment:'B2B',Target_Revenue:1000000.5,Target_Volume:100,SalespersonKey:53,SeatKey:'MJ-EST-BB-S53',AssignmentType:'Planned'});
  T.push({Year:y,Month:m,YearMonth:ym,TargetLevel:'Salesperson',Company:'Majaal',SalesTeam:'مبيعات الشركات',SalesTeamKey:'MJ-EST-BB',Salesperson:'Vacant - MJ-EST-BB-S80',SalesSegment:'B2B',Target_Revenue:250000,SalespersonKey:9001,SeatKey:'MJ-EST-BB-S80',AssignmentType:'Vacant'});
  T.push({Year:y,Month:m,YearMonth:ym,TargetLevel:'Salesperson',Company:'Majaal',SalesTeam:'فريق المعرض الرئيسي',SalesTeamKey:badTeam?'MJ-NOPE-01':'MJ-BEN-BC-01',Salesperson:'Samar Elarebi',SalesSegment:'B2C',City:'Benghazi ',Target_Revenue:400000,Target_Volume:2000,SalespersonKey:63,SeatKey:'MJ-BEN-BC-01-S63',AssignmentType:'Planned'});
  T.push({Year:y,Month:m,YearMonth:ym,TargetLevel:'Salesperson',Company:'Majaal',SalesTeam:'فريق المعرض الرئيسي',SalesTeamKey:'MJ-BEN-BC-01',Salesperson:'Mohammad Al-Araibi',SalesSegment:'B2C',Target_Revenue:600000,SalespersonKey:47,SeatKey:'MJ-BEN-BC-01-S47',AssignmentType:'Planned'});
  T.push({Year:y,Month:m,YearMonth:ym,TargetLevel:'Director',SalesSegment:'B2B',Salesperson:'Mustapha Shaddad',SalesTeamKey:'-1',Target_Revenue:1250000.5,SalespersonKey:54});
  T.push({Year:y,Month:m,YearMonth:ym,TargetLevel:'Director',SalesSegment:'B2C',Salesperson:'Mohamed Eljhawi',SalesTeamKey:'-1',Target_Revenue:1000000,SalespersonKey:42});
 }
 T.push({Year:2025,Month:3,YearMonth:'2025-03',TargetLevel:'Salesperson',Salesperson:'Salam Madhoun',Target_Revenue:100000,SalespersonKey:60,SeatKey:'NOTEAM-S60',AssignmentType:'Planned'});
 sheet('Targets',Object.keys({Year:0,Month:0,YearMonth:0,TargetLevel:0,Company:0,SalesTeam:0,SalesTeamKey:0,Salesperson:0,SalesSegment:0,City:0,Target_Revenue:0,Target_Volume:0,ASP_LY:0,DistributionChannel:0,SalespersonKey:0,SeatKey:0,AssignmentType:0}),T);
 sheet('Employees',['SalespersonKey','Name','PrimaryRole','Status','HireDate','LeaveDate','Notes'],[...people.map(([k,n,r])=>({SalespersonKey:k,Name:n,PrimaryRole:r,Status:'Active'})),{SalespersonKey:9001,Name:'Vacant - MJ-EST-BB-S80',PrimaryRole:'Vacant seat',Status:'Vacant seat'}]);
 sheet('Rank_History',['SalespersonKey','Name','EmployeeRank','ValidFrom','ValidTo'],people.filter(p=>p[0]!==47).map(([k])=>({SalespersonKey:k,EmployeeRank:'Lead',ValidFrom:new Date('2025-01-01'),ValidTo:new Date('2099-12-31')})));
 sheet('Org_Hierarchy',['SalesTeamKey','SalesTeam','Company','SalesSegment','Region','TeamLeaderKey','SalesManagerKey','DirectorKey','ValidFrom','ValidTo'],[
  {SalesTeamKey:'MJ-EST-BB',SalesTeam:'مبيعات الشركات',Company:'Majaal',SalesSegment:'B2B',Region:'East',SalesManagerKey:53,DirectorKey:54,ValidFrom:new Date('2025-01-01'),ValidTo:new Date('2099-12-31')},
  {SalesTeamKey:'MJ-BEN-BC-01',SalesTeam:'فريق المعرض الرئيسي',Company:'Majaal',SalesSegment:'B2C',Region:'East',TeamLeaderKey:63,DirectorKey:42,ValidFrom:new Date('2025-01-01'),ValidTo:new Date('2099-12-31')}]);
 sheet('Assignments',['SalespersonKey','SalesTeamKey','SeatKey','Target_Revenue'],[{SalespersonKey:53,SalesTeamKey:'MJ-EST-BB',SeatKey:'MJ-EST-BB-S53',Target_Revenue:2000001}]);
 sheet('Turnover_Log',['EventID','EventType','EffectiveMonth','SalespersonKey','PersonName','ReplacesKey','SeatKey','NewSalesTeamKey','NewRank','AnnualTarget_Revenue','Applied','AppliedOn','Notes','LeaverAchieved_Revenue','SeatAnnual_Revenue'],
  [{EventID:1,EventType:'RemovePlaceholder',EffectiveMonth:'2026-01',SalespersonKey:80,Applied:unapplied?null:'Yes',AppliedOn:new Date('2026-11-19T11:56:55Z')}]);
 const MT=[];for(const [y,m] of months){const ym=`${y}-${String(m).padStart(2,'0')}`;
  MT.push({YearMonth:ym,TargetLevel:'Teamleader',ScopeKey:'MJ-EST-BB',Target_Revenue:1250000.5},{YearMonth:ym,TargetLevel:'Teamleader',ScopeKey:'MJ-BEN-BC-01',Target_Revenue:1000000},{YearMonth:ym,TargetLevel:'Director',ScopeKey:'B2B',Target_Revenue:1250000.5},{YearMonth:ym,TargetLevel:'Director',ScopeKey:'B2C',Target_Revenue:1000000});}
 sheet('Manager_Targets',['YearMonth','TargetLevel','ScopeKey','Target_Revenue'],MT);
 sheet('Checks',['YearMonth','Salesperson rows with a team','Status'],months.map(([y,m],i)=>({YearMonth:`${y}-${String(m).padStart(2,'0')}`,'Salesperson rows with a team':2250000.5+(i===1?checksOff:0),Status:'OK'})));
 return wb.xlsx.writeBuffer();
}

test('parse: counts, vacant seats, dropped no-team rows, Checks per month',async()=>{
 const r=await parseV4(Buffer.from(await build()));
 assert.deepEqual(r.issues.filter(i=>i.severity==='error'),[]);
 assert.equal(r.counts.lines2026,8);assert.equal(r.counts.vacantLines,2);assert.equal(r.counts.droppedRows,1);assert.equal(r.counts.teams,22);
 assert.equal(r.counts.revenue2026,String(2n*2250000500n));
 assert.ok(r.issues.some(i=>/no team are not imported.*Salam Madhoun/.test(i.message)));
 assert.ok(r.issues.some(i=>i.field==='City'&&/trailing spaces/.test(i.message)));
 assert.ok(r.issues.some(i=>/Mohammad Al-Araibi \(47\) has target lines but no rank/.test(i.message)));
 assert.deepEqual(r.checks.map(c=>[c.ym,c.status]),[['2026-01','OK'],['2026-02','OK']]);
 assert.equal(r.payload.lines.find(l=>l.seat_key==='MJ-EST-BB-S80').employee_key,null);
 assert.equal(r.payload.employees.some(e=>e.key===9001),false,'vacant placeholders are not people');
});

test('parse: a workbook whose Checks disagree, an unknown team or an unapplied event cannot be committed',async()=>{
 const off=await parseV4(Buffer.from(await build({checksOff:5})));
 assert.equal(off.checks[1].status,'CHECK');assert.ok(off.issues.some(i=>i.severity==='error'&&i.sheet==='Checks'));
 const bad=await parseV4(Buffer.from(await build({badTeam:true})));
 assert.ok(bad.issues.some(i=>i.severity==='error'&&/MJ-NOPE-01/.test(i.message)));
 const un=await parseV4(Buffer.from(await build({unapplied:true})));
 assert.ok(un.issues.some(i=>i.severity==='error'&&i.sheet==='Turnover_Log'));
 assert.ok((await parseV4(Buffer.from('not a workbook'))).issues[0].severity==='error');
});

test('preview → commit writes the organisation and lines, re-runs Checks from the views, creates logins',async()=>{
 await resetTestDb();const admin=await makeAdmin();
 const p=await previewV4(admin,Buffer.from(await build()),'test.xlsx');
 assert.equal(p.canCommit,true);
 const c=await commitV4(admin,p.id);
 assert.deepEqual(c.checks.map(x=>x.status),['OK','OK']);
 assert.equal(c.logins.length,6);
 const n=async q=>(await query(q)).rows[0].n;
 assert.equal(await n('SELECT count(*)::int n FROM sales_team'),22);
 assert.equal(await n("SELECT count(*)::int n FROM sales_team WHERE NOT active"),2);
 assert.equal(await n("SELECT count(*)::int n FROM sales_team WHERE city<>btrim(city)"),0);
 assert.equal(await n('SELECT count(*)::int n FROM target_line'),8);
 assert.equal(await n("SELECT sum(revenue)::text n FROM target_line WHERE year=2026 AND month=1"),'2250000.500');
 // golden rule from the database views
 assert.equal(await n("SELECT sum(revenue)::text n FROM manager_month_total WHERE year=2026 AND month=1"),'2250000.500');
 assert.equal(await n("SELECT revenue::text n FROM manager_month_total WHERE year=2026 AND month=1 AND sales_manager_key=53"),'1250000.500');
 assert.equal(await n("SELECT team_leader_key n FROM target_line_view WHERE seat_key='MJ-BEN-BC-01-S47' AND month=1"),63);
 assert.equal(await n("SELECT count(*)::int n FROM app_user WHERE email IS NULL"),6);
 assert.equal(await n("SELECT count(*)::int n FROM local_credential"),0,'no passwords are created by the import');
 assert.equal(await n("SELECT count(*)::int n FROM turnover_event WHERE applied_at IS NOT NULL AND source='import'"),1);
 await assert.rejects(()=>commitV4(admin,p.id),/already committed/);
 // 2026 is locked outside an import or turnover transaction
 await assert.rejects(()=>query("UPDATE target_line SET revenue=1 WHERE year=2026"),/locked history/);
 // re-import replaces, it does not add
 const p2=await previewV4(admin,Buffer.from(await build()),'test.xlsx');await commitV4(admin,p2.id);
 assert.equal(await n('SELECT count(*)::int n FROM target_line'),8);
 assert.equal(await n('SELECT count(*)::int n FROM role_assignment WHERE employee_key IS NOT NULL'),6);
});

test.after(()=>pool.end());
