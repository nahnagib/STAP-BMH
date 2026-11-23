// Builds a small workbook in the sales_targets_V4 layout from a list of seats, with Director rows,
// Manager_Targets and Checks computed so they agree (the importer verifies them).
import ExcelJS from 'exceljs';
import {TEAMS} from '../lib/org-2026.mjs';
export const PEOPLE=[[53,'Muhaned Eljahawi','SalesManager'],[37,'Marwan Alabbar','SalesManager'],[34,'Ibrahim Garguom','SalesManager'],[54,'Mustapha Shaddad','Director'],
 [42,'Mohamed Eljhawi','Director'],[63,'Samar Elarebi','Teamleader'],[3,'Abdelraheam Benkhayal','Salesperson'],[2,'Abdala Baitelmal','Salesperson'],[71,'abdulmuhaymin','Salesperson'],
 [47,'Mohammad Al-Araibi','Salesperson'],[7,'Abdurrahman Laayrij','Salesperson']];
// One seat in every manager's patch, two in Samar's team, Mohamed Eljhawi's own quota in مبيعات الإدارة.
export const SEATS=[['MJ-EST-BB',53,100000],['MJ-WST-BB',3,50000],['TK-EST-BB',37,80000],['TK-WST-BB',2,60000],['TK-CNT-BB',71,40000],
 ['MJ-BEN-BC-01',63,30000],['MJ-BEN-BC-01',47,20000],['TK-TRI-BC-01',7,10000],['MJ-BEN-BC-05',42,25000]];
export const MONTHS=[1,2];
export async function buildWorkbook({seats=SEATS,people=PEOPLE,months=MONTHS,year=2026}={}){
 const wb=new ExcelJS.Workbook(),sheet=(n,h,rows)=>{const ws=wb.addWorksheet(n);ws.addRow(h);rows.forEach(r=>ws.addRow(h.map(k=>r[k]??null)));};
 const team=k=>TEAMS.find(t=>t.key===k),name=k=>people.find(p=>p[0]===k)[1],ym=m=>`${year}-${String(m).padStart(2,'0')}`;
 const T=[],MT=[],C=[];
 for(const m of months){
  const seg={B2B:0,B2C:0},byTeam={};
  for(const [tk,k,rev] of seats){const t=team(tk);seg[t.segment]+=rev;byTeam[tk]=(byTeam[tk]||0)+rev;
   T.push({Year:year,Month:m,YearMonth:ym(m),TargetLevel:'Salesperson',Company:t.company,SalesTeam:t.name,SalesTeamKey:tk,Salesperson:name(k),SalesSegment:t.segment,City:t.city,Target_Revenue:rev,Target_Volume:rev/100,SalespersonKey:k,SeatKey:`${tk}-S${k}`,AssignmentType:'Planned'});}
  for(const [s,v] of Object.entries(seg)){T.push({Year:year,Month:m,YearMonth:ym(m),TargetLevel:'Director',SalesSegment:s,SalesTeamKey:'-1',Target_Revenue:v});MT.push({YearMonth:ym(m),TargetLevel:'Director',ScopeKey:s,Target_Revenue:v});}
  for(const [tk,v] of Object.entries(byTeam))MT.push({YearMonth:ym(m),TargetLevel:'Teamleader',ScopeKey:tk,Target_Revenue:v});
  C.push({YearMonth:ym(m),'Salesperson rows with a team':seg.B2B+seg.B2C,Status:'OK'});
 }
 sheet('Targets',['Year','Month','YearMonth','TargetLevel','Company','SalesTeam','SalesTeamKey','Salesperson','SalesSegment','City','Target_Revenue','Target_Volume','ASP_LY','DistributionChannel','SalespersonKey','SeatKey','AssignmentType'],T);
 sheet('Employees',['SalespersonKey','Name','PrimaryRole','Status','HireDate','LeaveDate','Notes'],people.map(([k,n,r])=>({SalespersonKey:k,Name:n,PrimaryRole:r,Status:'Active'})));
 sheet('Rank_History',['SalespersonKey','Name','EmployeeRank','ValidFrom','ValidTo'],people.map(([k])=>({SalespersonKey:k,EmployeeRank:'Junior',ValidFrom:new Date('2025-01-01'),ValidTo:new Date('2099-12-31')})));
 sheet('Org_Hierarchy',['SalesTeamKey','SalesTeam','Company','SalesSegment','Region','TeamLeaderKey','SalesManagerKey','DirectorKey','ValidFrom','ValidTo'],
  [...new Set(seats.map(s=>s[0]))].filter(k=>!team(k).isNew).map(k=>{const t=team(k);return {SalesTeamKey:k,SalesTeam:t.name,Company:t.company,SalesSegment:t.segment,Region:t.region,TeamLeaderKey:k==='MJ-BEN-BC-01'?63:null,DirectorKey:t.segment==='B2B'?54:42,ValidFrom:new Date('2025-01-01'),ValidTo:new Date('2099-12-31')};}));
 sheet('Assignments',['SalespersonKey','SalesTeamKey','SeatKey','Target_Revenue'],[]);
 sheet('Turnover_Log',['EventID','EventType','EffectiveMonth','SalespersonKey','Applied'],[]);
 sheet('Manager_Targets',['YearMonth','TargetLevel','ScopeKey','Target_Revenue'],MT);
 sheet('Checks',['YearMonth','Salesperson rows with a team','Status'],C);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
