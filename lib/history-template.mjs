// The sales history Excel template (no database access, so the blank copy in public/templates can be built
// anywhere). The app's download fills the key lists from the database.
import ExcelJS from 'exceljs';
import {brandSheet} from './excel-brand.mjs';
export const SHEETS={
 salesperson:{name:'Sales_History_Salesperson',cols:['YearMonth','SalespersonKey','Salesperson','SalesTeamKey','Company','Segment','Region','EmployeeRank','Actual_Revenue','Actual_Volume','Invoices_Count','Customers_Count','Returns_Revenue','Working_Days','Notes']},
 team:{name:'Sales_History_Team',cols:['YearMonth','SalesTeamKey','SalesTeam','Company','Segment','Region','Unassigned_Revenue','Unassigned_Volume','Notes']},
 segment:{name:'Sales_History_Segment',cols:['YearMonth','Company','Segment','Actual_Revenue','Actual_Volume','Notes']},
};
export const RANKS=['Junior','Mid','Senior','Lead'],REGIONS=['East','West','Central'],SEGMENTS=['B2B','B2C'],COMPANIES=['Majaal','Tika'];

// ------------------------------------------------------------------ template
// lists: {people:[{key,name}],teams:[{key,name}]}. Without lists (the file in public/templates) the key lists are
// empty, so no business data is in the code repository; the app's download fills them from the database.
const ws_col=c=>String.fromCharCode(64+c);   // columns A–Z are enough here
export async function buildTemplate(lists={people:[],teams:[]}){
 const wb=new ExcelJS.Workbook();wb.creator='People STAP';wb.created=new Date();
 const head=(ws,cols)=>{ws.addRow(cols);const r=ws.getRow(1);r.font={bold:true,color:{argb:'FFFFFFFF'}};r.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF243746'}};ws.views=[{state:'frozen',ySplit:1}];cols.forEach((c,i)=>{ws.getColumn(i+1).width=Math.max(12,c.length+3);});};
 const sheets={};for(const [k,s] of Object.entries(SHEETS)){sheets[k]=wb.addWorksheet(s.name);head(sheets[k],s.cols);}
 const L=wb.addWorksheet('Lists');
 const lists2=[['SalespersonKey',lists.people.map(p=>p.key)],['Salesperson',lists.people.map(p=>p.name)],['SalesTeamKey',lists.teams.map(t=>t.key)],['SalesTeam',lists.teams.map(t=>t.name)],['Company',COMPANIES],['Segment',SEGMENTS],['Region',REGIONS],['EmployeeRank',RANKS]];
 lists2.forEach(([h,vals],c)=>{L.getCell(1,c+1).value=h;L.getCell(1,c+1).font={bold:true};vals.forEach((v,r)=>{L.getCell(r+2,c+1).value=v;});L.getColumn(c+1).width=18;});
 const range=(c,n)=>`Lists!$${String.fromCharCode(65+c)}$2:$${String.fromCharCode(65+c)}$${Math.max(2,n+1)}`;
 // one validation per column range (rows 2–2000), not one per cell: same file for Excel, ~40k fewer objects to squeeze
 const rows=col=>`${ws_col(col)}2:${ws_col(col)}2000`;
 const validate=(ws,col,formula)=>{ws.dataValidations.add(rows(col),{type:'list',allowBlank:true,formulae:[formula],showErrorMessage:true,errorTitle:'Not in the list',error:'Choose a value from the Lists sheet.'});};
 const num=(ws,col,{integer=false,min=0,max}={})=>{ws.dataValidations.add(rows(col),{type:integer?'whole':'decimal',operator:max===undefined?'greaterThanOrEqual':'between',allowBlank:true,formulae:max===undefined?[min]:[min,max],showErrorMessage:true,error:max===undefined?`Enter a number of ${min} or more.`:`Enter a number from ${min} to ${max}.`});};
 const text=(ws,col)=>{ws.getColumn(col).numFmt='@';};
 const sp=sheets.salesperson,tm=sheets.team,sg=sheets.segment;
 [sp,tm,sg].forEach(ws=>text(ws,1));
 if(lists.people.length){validate(sp,2,range(0,lists.people.length));validate(sp,3,range(1,lists.people.length));}
 if(lists.teams.length){validate(sp,4,range(2,lists.teams.length));validate(tm,2,range(2,lists.teams.length));validate(tm,3,range(3,lists.teams.length));}
 validate(sp,5,range(4,2));validate(sp,6,range(5,2));validate(sp,7,range(6,3));validate(sp,8,range(7,4));
 validate(tm,4,range(4,2));validate(tm,5,range(5,2));validate(tm,6,range(6,3));validate(sg,2,range(4,2));validate(sg,3,range(5,2));
 num(sp,10);num(sp,11,{integer:true});num(sp,12,{integer:true});num(sp,13);num(sp,14,{min:0,max:31});num(tm,8);num(sg,5);
 const R=wb.addWorksheet('README');R.getColumn(1).width=14;R.getColumn(2).width=120;
 const top=brandSheet(wb,R,'People STAP · sales history template','Ben Moussa Holding · fill one row per month');
 const lines=[['People STAP · sales history template',true],[''],['One row per month. YearMonth is text YYYY-MM (e.g. 2026-03). Amounts are LYD. Leave a cell blank when you do not have the number; do not type 0 for unknown.'],
  ['Use the keys from the Lists sheet (the download from STAP fills them; the copy in the code repository has them empty).'],[''],
  ['Sales_History_Salesperson',true],['One row per salesperson per month: what that person sold in that team. Actual_Revenue is net sales in LYD (after discounts, before returns); put returns in Returns_Revenue. Company, Segment and Region must match the team; EmployeeRank is checked against the rank history.'],
  ['Worked example: 2026-03 | 123 | Sample Salesperson | MJ-BEN-BC-01 | Majaal | B2C | East | Mid | 612500 | 3200 | 41 | 37 | 4800 | 25 | Ramadan promotion'],[''],
  ['Sales_History_Team',true],['One row per team per month for sales not tied to a person (walk-in, backoffice orders). Team actual = its salespeople + this row.'],
  ['Worked example: 2026-03 | MJ-BEN-BC-01 | فريق المعرض الرئيسي | Majaal | B2C | East | 85000 | 420 | walk-in customers'],[''],
  ['Sales_History_Segment',true],['Optional, only for months before people-level data exists: one row per company and segment per month. For a month that also has salesperson or team rows of that company and segment, those rows win and the segment row is ignored.'],
  ['Worked example: 2024-11 | Tika | B2B | 3150000 | 18500 | from the finance monthly report'],[''],
  ['Rules',true],['ASP (average selling price) is calculated by STAP as revenue ÷ volume; there is no ASP column to type.'],
  ['Upload the file under Admin setup → Sales history. STAP shows every error with its sheet and row; nothing is saved until you commit. Re-importing a month replaces that month for the same keys.']];
 lines.slice(1).forEach(([t,b],i)=>{const c=R.getCell(top+i,2);c.value=t;if(b)c.font={bold:true,size:i===0?14:11};c.alignment={wrapText:true,vertical:'top'};});
 wb.views=[{activeTab:Object.keys(SHEETS).length+1}];
 return Buffer.from(await wb.xlsx.writeBuffer());
}
