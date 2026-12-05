// The two demo Excel files (DEMO_V2 Part 2, D-149), built from the demo seed (docs/specs/fixtures/demo-seed.json) in
// the same formats as the real ones, so the team sees what they look like and the Admin uploads them in the demo:
//   demo-structure.xlsx      like Sales_Target_Structure.xlsx: People, Org, Org_View (Reports to)
//   demo-sales-history.xlsx  like STAP_Sales_Data_and_2027_Prognosis.xlsx: Sales_Monthly (Jan 2024 – Nov 2026), People,
//                            Assumptions, Cells, Persons, Expected_Results — the expected results are the ENGINE's own
//                            prognosis on these rows (lib/engine/prognosis.mjs), so the upload's check is ✓ everywhere
// Made-up people and scaled sales; deterministic (same seed → same bytes apart from the file timestamps).
import ExcelJS from 'exceljs';
import {D,div,fixed,sum} from '../engine/decimal.mjs';
import {topDownPrognosis} from '../engine/prognosis.mjs';
import {readDemoFixture,historyOf} from './fixture.mjs';

const CO={MAJAAL:'Majaal',TIKA:'Tika'},SEG_KEY={B2B:1,B2C:2},CO_KEY={MAJAAL:1,TIKA:3};
const sellers=f=>f.people.filter(p=>p.value);
const teamOf=(f,k)=>f.teams.find(t=>t.key===k);
const companyOf=(f,p)=>teamOf(f,p.team)?.company??null,segmentOf=(f,p)=>teamOf(f,p.team)?.segment??p.segment;
const num=x=>Number(fixed(D(String(x)),6));

// Sales_Monthly rows (golden columns) for every seller in the history (also the one who left in 2026)
export function salesRows(f){
 const rows=[];
 for(const p of sellers(f)){const t=teamOf(f,p.team);
  for(const h of historyOf(f,p))rows.push({year:h.year,month:h.month,company:CO[t.company],segment:t.segment,odooTeamId:Number(t.key.replace(/\D/g,''))||null,team:t.name,odooUserId:p.key,odooUser:p.name,key:p.key,name:p.name,value:h.value,volume:h.volume});}
 return rows.sort((a,b)=>a.year-b.year||a.month-b.month||a.key-b.key);
}
// The People sheet: the active salespeople in scope (the one who left is not in it), joining = first sale
export function sourcePeople(f){
 return sellers(f).filter(p=>p.status!=='Left').map(p=>{const h=historyOf(f,p)[0];
  return {key:p.key,name:p.name,company:CO[companyOf(f,p)],segment:segmentOf(f,p),teamKey:p.team,odooUserIds:[p.key],joining:h?`${h.year}-${String(h.month).padStart(2,'0')}-01`:p.joined};});
}
// The engine's prognosis on the demo history (the expected results of the sales file)
export function demoExpected(f){
 const sales=salesRows(f),people=sourcePeople(f),code={Majaal:'MAJAAL',Tika:'TIKA'};
 const cells=[['MAJAAL','B2B'],['MAJAAL','B2C'],['TIKA','B2B'],['TIKA','B2C']].map(([company,segment])=>({id:`${company}|${segment}`,company,segment,unit:company}));
 const r=topDownPrognosis({rows:sales.map(x=>({year:x.year,month:x.month,company:code[x.company],segment:x.segment,employeeKey:x.key,value:D(String(x.value)),volume:D(String(x.volume))})),cells,
  people:people.map(p=>({id:p.key,employeeKey:p.key,cell:`${code[p.company]}|${p.segment}`,joining:p.joining,planned:false})),year:f.cycle.planningYear,uplift:D(f.cycle.aspUplift)});
 return {cells:r.cells.map(c=>({company:c.company,segment:c.segment,closed:c.closed,prognosis:c.prognosis,growth:c.closed&&c.prognosis!==null&&c.closed>0n?div(c.prognosis,c.closed)-D('1'):null})),
  people:r.people.map(p=>({key:p.employeeKey??p.id,cell:p.cell,closed:p.closed,prognosis:p.prognosis,volume:p.volume27??null})),group:{closed:sum(r.cells.map(c=>c.closed)),prognosis:sum(r.cells.map(c=>c.prognosis))}};
}
const sheet=(wb,name,cols,rows)=>{const ws=wb.addWorksheet(name);ws.addRow(cols).font={bold:true};for(const r of rows)ws.addRow(r);ws.columns.forEach(c=>{c.width=18;});return ws;};
const book=()=>{const wb=new ExcelJS.Workbook();wb.creator='STAP demo';wb.created=new Date('2026-12-01T00:00:00Z');wb.modified=wb.created;return wb;};

export async function demoStructureWorkbook(f){
 const wb=book();
 sheet(wb,'README',['DEMO — made-up people. Same format as Sales_Target_Structure.xlsx (People, Org, Org_View with ReportsTo).'],[]);
 sheet(wb,'People',['SalespersonKey','Name','TeamKey','Status','LeftMonth','DistributionChannel','ChannelKey','Seller','Notes'],
  f.people.map(p=>[p.key,p.name,p.team||0,p.status||'Active',p.left||0,segmentOf(f,p)==='B2B'?'Projects':'Retail',segmentOf(f,p)==='B2B'?2:3,p.value&&Object.keys(p.value).length||p.joined?'Yes':'No',p.note||'']));
 const dir=s=>f.people.find(p=>p.roleTitle==='Director'&&p.segment===s);
 const lead=(t,role)=>f.people.find(p=>p.team===t.key&&p.roleTitle===role);
 sheet(wb,'Org',['TeamKey','TeamName','Company','CompanyKey','City','Territory','Segment','SegmentKey','TeamStatus','TeamLeaderKey','TeamLeaderName','ManagerKey','ManagerName','DirectorKey','DirectorName'],
  f.teams.map(t=>{const tl=lead(t,'Team Leader'),m=lead(t,'Manager'),d=dir(t.segment);return [t.key,t.name,CO[t.company],CO_KEY[t.company],t.city,t.region,t.segment,SEG_KEY[t.segment],'Active',tl?.key||'',tl?.name||0,m?.key||'',m?.name||0,d.key,d.name];}));
 const nameOf=k=>f.people.find(p=>p.key===k)?.name;
 sheet(wb,'Org_View',['SalespersonKey','Name','Status','LeftMonth','TeamKey','TeamName','Company','Segment','TeamLeader','Manager','Director','ReportsTo','RolesToday'],
  f.people.map(p=>{const t=teamOf(f,p.team),d=dir(segmentOf(f,p));return [p.key,p.name,p.status||'Active',p.left||'',p.team||'',t?.name||'',t?CO[t.company]:'',segmentOf(f,p),'','',`${d.name} (${d.key})`,p.reportsTo?`${nameOf(p.reportsTo)} (${p.reportsTo})`:'',p.roleTitle&&p.roleTitle!=='Salesperson'?p.roleTitle:''];}));
 return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function demoSalesWorkbook(f){
 const wb=book(),ex=demoExpected(f),nameOf=k=>f.people.find(p=>p.key===k)?.name,lyd=x=>x===null?null:num(fixed(x,6));
 sheet(wb,'README',['DEMO — made-up sales, scaled. Same format as STAP_Sales_Data_and_2027_Prognosis.xlsx. Expected results = the system calculation on these rows.'],[]);
 sheet(wb,'Assumptions',['Parameter','Value','Note'],[['Cutoff year',f.cycle.planningYear-1,'Actuals year of the open cycle'],['Cutoff month (last actual month)',Number(f.cycle.historicalCutoffDate.slice(5,7)),`Actuals through ${f.cycle.historicalCutoffDate}`],['ASP uplift 2027',Number(f.cycle.aspUplift),'+10% on each person\'s 2026 ASP']]);
 sheet(wb,'Sales_Monthly',['Year','Month','Company','Segment','Odoo Team ID','Team','Odoo User ID','Odoo User','Salesperson Key','Salesperson','Value (LYD)','Volume'],
  salesRows(f).map(r=>[r.year,r.month,r.company,r.segment,r.odooTeamId,r.team,r.odooUserId,r.odooUser,r.key,r.name,Number(r.value),num(r.volume)]));
 sheet(wb,'People',['Salesperson Key','Salesperson','Company','Segment','Team key','Odoo user IDs','Joining date (first sale)'],sourcePeople(f).map(p=>[p.key,p.name,p.company,p.segment,p.teamKey,String(p.odooUserIds.join(',')),p.joining]));
 sheet(wb,'Cells',['Company','Segment','Closed 2026','Prognosis 2027','Growth'],ex.cells.map(c=>[CO[c.company],c.segment,lyd(c.closed),lyd(c.prognosis),c.growth===null?null:num(fixed(c.growth,6))]));
 const cellName=id=>{const [co,sg]=id.split('|');return [CO[co],sg];};
 sheet(wb,'Persons',['Salesperson Key','Salesperson','Company','Segment','Closed 2026','Prognosis 2027'],ex.people.map(p=>[p.key,nameOf(p.key),...cellName(p.cell),lyd(p.closed),lyd(p.prognosis)]));
 const er=wb.addWorksheet('Expected_Results');er.addRow(['Expected results (system calculation on the demo history)']);er.addRow([]);
 er.addRow(['Company','Segment','Closed 2026','Trend','Prognosis 2027','Growth']).font={bold:true};
 for(const c of ex.cells)er.addRow([CO[c.company],c.segment,lyd(c.closed),'',lyd(c.prognosis),c.growth===null?null:num(fixed(c.growth,6))]);
 er.addRow(['Group','',lyd(ex.group.closed),'',lyd(ex.group.prognosis)]);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
// ADMIN_ONLY_STRUCTURE Part 6 (D-159): the three upload templates (docs/implementation/templates) filled with the demo's
// made-up data — README and Lists as they are, the example rows replaced by the demo rows. The structure adds the team
// "Export" (Majaal B2B) under the B2B Director, so the Admin sees a new team arrive in the preview and on the Split screen.
const TEMPLATES='docs/implementation/templates';
export const EXPORT_TEAM={key:'MJ-EXP-BB',name:'Export',company:'MAJAAL',segment:'B2B',city:'Tripoli',validFrom:'2027-01',
 people:[{key:841,name:'Sami Nouri',title:'Team Leader',joined:'2024-03-01',lead:true},{key:842,name:'Rana Belkheir',title:'Salesperson',joined:'2025-02-01'},{key:843,name:'Hadi Zawi',title:'Salesperson',joined:'2027-01-01'}]};
async function fromTemplate(file,fill){
 const {join}=await import('node:path'),wb=new ExcelJS.Workbook();await wb.xlsx.readFile(join(process.cwd(),TEMPLATES,file));
 for(const [name,rows] of Object.entries(fill)){const ws=wb.getWorksheet(name),n=ws.rowCount;   // the example rows emptied, the demo rows written from row 2
  for(let i=2;i<=Math.max(n,rows.length+1);i++){const row=ws.getRow(i);row.values=i-2<rows.length?[,...rows[i-2]]:[];row.font={italic:false,color:{argb:'FF000000'}};}}
 wb.creator='STAP demo';wb.created=new Date('2026-12-01T00:00:00Z');wb.modified=wb.created;
 return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function demoStructureTemplate(f){
 const dir=f.people.find(p=>p.roleTitle==='Director'&&p.segment==='B2B');
 const leadOf=t=>f.people.find(p=>p.team===t.key&&p.roleTitle==='Team Leader')?.key??'';
 const teams=[...f.teams.map(t=>[t.key,t.name,CO[t.company],t.segment,t.city,leadOf(t),'Active','2024-01','']),
  [EXPORT_TEAM.key,EXPORT_TEAM.name,CO[EXPORT_TEAM.company],EXPORT_TEAM.segment,EXPORT_TEAM.city,EXPORT_TEAM.people.find(p=>p.lead).key,'Active',EXPORT_TEAM.validFrom,'New team in the demo']];
 const people=[...f.people.map(p=>{const co=p.roleTitle==='Director'?'Group':CO[companyOf(f,p)];
   return [p.key,p.name,'',co,segmentOf(f,p),p.team||'',p.reportsTo||'',p.roleTitle||'Salesperson',p.roleTitle==='Director'?'No':'Yes',p.status||'Active',p.joined||'',p.left||'','',''];}),
  ...EXPORT_TEAM.people.map(p=>[p.key,p.name,'','Majaal','B2B',EXPORT_TEAM.key,p.lead?dir.key:EXPORT_TEAM.people.find(x=>x.lead).key,p.title,'Yes','Active',p.joined,'','',p.lead?'Leads Export':''])];
 return fromTemplate('STAP_Template_Structure.xlsx',{Teams:teams,People:people});
}
export async function demoSalesTemplate(f){
 const unit=c=>f.units[c==='Majaal'?'MAJAAL':'TIKA'];
 return fromTemplate('STAP_Template_Sales_History.xlsx',{Sales_Monthly:salesRows(f).map(r=>[r.year,r.month,r.company,r.segment,r.odooTeamId,r.team,r.odooUserId,r.odooUser,r.key,r.name,Number(r.value),num(r.volume),unit(r.company)]),
  Assumptions:[['Cutoff year',f.cycle.planningYear-1,'Year of the last actual month'],['Cutoff month (last actual month)',Number(f.cycle.historicalCutoffDate.slice(5,7)),'Last actual month'],['ASP uplift 2027',Number(f.cycle.aspUplift),'0.10 = +10% on 2026 ASP']]});
}
export async function demoPrognosisTemplate(f){
 const ex=demoExpected(f),y=f.cycle.planningYear,nameOf=k=>f.people.find(p=>p.key===k)?.name,v2=x=>x===null?null:num(fixed(x,2));
 const persons=ex.people.filter(p=>p.prognosis!==null&&p.volume!==null).map(p=>{const [co,sg]=p.cell.split('|');return {co,sg,row:[y,p.key,nameOf(p.key),CO[co],sg,v2(p.prognosis),v2(p.volume),f.units[co],p.volume>0n?v2(div(p.prognosis,p.volume)):null,'Demo: the system calculation']};});
 const cells=[...new Set(persons.map(p=>p.co+'|'+p.sg))].map(k=>{const [co,sg]=k.split('|'),ps=persons.filter(p=>p.co===co&&p.sg===sg);
  return [y,CO[co],sg,num(ps.reduce((a,p)=>a+D(String(p.row[5])),0n)===0n?0:fixed(ps.reduce((a,p)=>a+D(String(p.row[5])),0n),2)),num(fixed(ps.reduce((a,p)=>a+D(String(p.row[6])),0n),2)),f.units[co]];});
 return fromTemplate('STAP_Template_Prognosis.xlsx',{Persons:persons.map(p=>p.row),Cells:cells});
}
export const DEMO_FILES={'demo-structure.xlsx':demoStructureWorkbook,'demo-sales-history.xlsx':demoSalesWorkbook,
 'demo-template-structure.xlsx':demoStructureTemplate,'demo-template-sales-history.xlsx':demoSalesTemplate,'demo-template-prognosis.xlsx':demoPrognosisTemplate};
// The files offered on /demo: the committed ones (scripts/demo-files.mjs writes them; a test checks they match the seed),
// read from the project folder — only these two names
export async function demoFile(name){
 if(!DEMO_FILES[name])return null;
 const {readFile}=await import('node:fs/promises'),{join}=await import('node:path');
 return readFile(join(process.cwd(),'docs','specs','fixtures','demo',name));
}
