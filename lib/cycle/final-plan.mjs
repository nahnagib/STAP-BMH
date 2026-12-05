// RETURNED_STEP Part 2 (D-151): "Final plan 2027" — the finalised plan person by person, read-only. Only FINALIZED
// segments (the CCO's approval, D-141); their figures are the plan version's allocations, locked since finalisation
// (rule 6: never a draft), and the published monthly targets. One row per person × segment in the Reports-to tree's
// order (a level's people, then its levels), a subtotal per manager (their whole subtree) and per segment, the group in
// value only (volumes of different units are never added, rule 5). Who sees what is decided here: the CCO and the Admin
// everyone, a person with people below them their subtree, a salesperson their own rows (access.mjs visibleNodes).
import {query,fail} from '../db.mjs';
import {D,fixed,sum,div,sub} from '../engine/decimal.mjs';
import {getCycle,employeeNames} from './store.mjs';
import {loadState} from './allocation.mjs';
import {visibleNodes} from './access.mjs';
import {cellsOf} from '../engine/hierarchy.mjs';
import {loadSegments,statusOf} from './segments.mjs';

const s6=x=>x===null||x===undefined?null:fixed(x,6);
const pct=(a,b)=>a===null||b===null||b===undefined||b===0n?null:s6((div(a,b)-D('1'))*100n);
const tot=xs=>{const v=xs.filter(x=>x!==null&&x!==undefined);return v.length?sum(v):null;};
export async function finalPlan(actor,id){
 const c=await getCycle({query},id),st=await loadState({query},c),ix=st.ctx.ix,names=await employeeNames({query});
 const segs=await loadSegments({query},c);
 const cells=st.cells.map(x=>({id:x.id,company:x.company_code,channel:x.segment_code,unit:x.unit_code,status:statusOf(segs,c,x.id)}));
 const final=cells.filter(x=>x.status==='FINALIZED');
 const approvals=(await query(`SELECT a.company_channel_id cell,a.decided_at at,u.display_name by FROM approval a LEFT JOIN app_user u ON u.id=a.decided_by
  WHERE a.cycle_id=$1 AND a.plan_version=$2 AND a.stage='CCO' AND a.status='APPROVED'`,[c.id,c.current_version])).rows;
 const vis=new Set(visibleNodes(actor,st.ctx).map(n=>n.id));
 const alloc=new Map((await query('SELECT org_node_id n,company_channel_id cell,value::text v,volume::text q,planned_asp::text a,justification j FROM allocation WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows.map(r=>[`${r.n}|${r.cell}`,r]));
 const months=new Map();for(const r of (await query('SELECT org_node_id n,company_channel_id cell,month,value::text v,volume::text q FROM monthly_target WHERE cycle_id=$1 AND plan_version=$2',[c.id,c.current_version])).rows){
  const k=`${r.n}|${r.cell}`;if(!months.has(k))months.set(k,Array(12).fill(null));months.get(k)[r.month-1]={value:D(r.v),volume:r.q===null?null:D(r.q)};}
 const teams=new Map((await query('SELECT key,team_label FROM employee WHERE team_label IS NOT NULL')).rows.map(r=>[r.key,r.team_label]));
 const member=n=>n.node_type==='EMPLOYEE_ASSIGNMENT'?st.ctx.members.get(n.workforce_member_id)||null:null;
 const kids=id=>ix.nodes.filter(n=>n.parent_id===id).sort((a,b)=>(b.node_type==='EMPLOYEE_ASSIGNMENT')-(a.node_type==='EMPLOYEE_ASSIGNMENT')||String(a.name).localeCompare(String(b.name)));
 const owner=n=>n?.responsible_employee_key??null;
 const out=[],monthTotals=(xs)=>Array.from({length:12},(_,i)=>{const ms=xs.map(x=>x.months?.[i]).filter(Boolean);return ms.length?{value:s6(sum(ms.map(m=>D(m.value)))),volume:ms.every(m=>m.volume!==null)?s6(sum(ms.map(m=>D(m.volume)))):null}:null;});
 for(const cell of final){
  const roots=ix.nodes.filter(n=>n.node_type==='DIRECTOR'&&cellsOf(ix,n.id,st.cells).some(x=>x.id===cell.id));
  const block=[];
  // rows of one level's subtree, then that level's subtotal (only what the actor may see)
  const walk=(n,depth,path=[n.id])=>{const mine=[];
   for(const k of kids(n.id).filter(k=>cellsOf(ix,k.id,st.cells).some(x=>x.id===cell.id))){
    if(k.node_type==='EMPLOYEE_ASSIGNMENT'){if(!vis.has(k.id))continue;const m=member(k),a=alloc.get(`${k.id}|${cell.id}`),l=m?st.lines.get(m.id):null;if(!a)continue;
     const value=D(a.v),volume=a.q===null?null:D(a.q),closed=l?.closed_value==null?null:D(String(l.closed_value)),prog=l?.forecast_value==null?null:D(String(l.forecast_value));
     const selfRow=m?.employee_key&&m.employee_key===owner(n),boss=selfRow?(ix.byId.get(n.parent_id)?owner(ix.byId.get(n.parent_id)):null):owner(n);
     const mo=months.get(`${k.id}|${cell.id}`)||null;
     const row={kind:'row',cell:cell.id,node:k.id,depth,path,key:m?.employee_key??null,name:m?.employee_key?names.get(m.employee_key)||k.name:k.name,self:!!selfRow,reportsTo:boss?names.get(boss)||null:null,
      team:m?.employee_key?teams.get(m.employee_key)??null:null,company:cell.company,channel:cell.channel,unit:cell.unit,
      h:{y24:{value:s6(l?.actual_2024_value==null?null:D(String(l.actual_2024_value))),volume:s6(l?.actual_2024_volume==null?null:D(String(l.actual_2024_volume)))},
       y25:{value:s6(l?.actual_2025_value==null?null:D(String(l.actual_2025_value))),volume:s6(l?.actual_2025_volume==null?null:D(String(l.actual_2025_volume)))},
       closed:{value:s6(closed),volume:s6(l?.closed_volume==null?null:D(String(l.closed_volume)))},prognosis:{value:s6(prog),volume:s6(l?.forecast_volume==null?null:D(String(l.forecast_volume)))}},
      value:s6(value),volume:s6(volume),asp:s6(a.a===null?null:D(a.a)),vsClosed:pct(value,closed),vsPrognosis:pct(value,prog),justification:a.j||null,
      months:mo?mo.map(x=>x&&{value:s6(x.value),volume:s6(x.volume)}):null};
     block.push(row);mine.push(row);}
    else{const sub=walk(k,depth+1,[...path,k.id]);if(sub.length){mine.push(...sub);
     block.push({kind:'subtotal',cell:cell.id,node:k.id,depth:depth+1,path:[...path,k.id],name:names.get(owner(k))||k.name,unit:cell.unit,value:s6(tot(sub.map(r=>D(r.value)))),volume:s6(tot(sub.map(r=>r.volume===null?null:D(r.volume)))),months:monthTotals(sub)});}}}
   return mine;};
  const rows=roots.flatMap(r=>walk(r,0,[r.id]));if(!rows.length)continue;
  out.push(...block,{kind:'segment',cell:cell.id,name:`${cell.company} ${cell.channel}`,unit:cell.unit,value:s6(tot(rows.map(r=>D(r.value)))),volume:s6(tot(rows.map(r=>r.volume===null?null:D(r.volume)))),months:monthTotals(rows)});
 }
 const segRows=out.filter(x=>x.kind==='segment'),people=out.filter(x=>x.kind==='row');
 const group={value:s6(tot(segRows.map(x=>D(x.value)))),months:Array.from({length:12},(_,i)=>{const ms=segRows.map(x=>x.months[i]).filter(Boolean);return ms.length?{value:s6(sum(ms.map(m=>D(m.value)))),volume:null}:null;})};
 const last=approvals.sort((a,b)=>new Date(b.at)-new Date(a.at))[0]||null;
 return {cycle:{id:c.id,name:c.name,year:c.planning_year,version:c.current_version,currency:c.config.currency},
  approval:last&&{by:last.by,at:last.at},finalCells:final.map(x=>x.id),notFinal:cells.filter(x=>x.status!=='FINALIZED').map(x=>({cell:x.id,company:x.company,channel:x.channel,status:x.status})),
  rows:out,group,people:people.length,cells};
}
// The menu / stepper: is at least one segment final (and may this actor open the page)?
export async function hasFinal(c){
 return (await query("SELECT 1 FROM segment_state WHERE cycle_id=$1 AND plan_version=$2 AND status='FINALIZED' LIMIT 1",[c.id,c.current_version])).rowCount>0;
}

// GET cycles/:id/final-plan/export — the same rows as the screen (same scope): one sheet per final segment, "All" and
// "Monthly" (Jan … Dec target value per person). Numbers are numbers; the header names the plan, version and approval.
export async function finalWorkbook(actor,id,{lang='en'}={}){
 const {translate}=await import('../i18n/messages.mjs'),{default:ExcelJS}=await import('exceljs');
 const L=lang==='ar'?'ar':'en',tr=(k,v)=>translate(L,k,v),f=await finalPlan(actor,id),wb=new ExcelJS.Workbook(),used=new Set();
 const n=x=>x===null||x===undefined?null:Number(x);
 const head=[tr('fp.col.name'),tr('fp.col.reportsTo'),tr('fp.col.team'),tr('fp.col.company'),tr('fp.col.segment'),String(f.cycle.year-3),String(f.cycle.year-2),tr('sv.col.closedY',{y:f.cycle.year-1}),tr('sv.col.prognosis',{y:f.cycle.year}),
  tr('fp.col.volume',{y:f.cycle.year}),tr('fp.col.unit'),tr('fp.col.value',{y:f.cycle.year}),tr('fp.col.asp'),tr('fp.col.vsClosed',{y:f.cycle.year-1}),tr('fp.col.vsPrognosis'),tr('fp.col.justification')];
 const line=r=>r.kind==='row'?[r.self?tr('sv.me'):r.name,r.reportsTo||'',r.team||'',r.company,r.channel,n(r.h.y24.value),n(r.h.y25.value),n(r.h.closed.value),n(r.h.prognosis.value),n(r.volume),r.unit,n(r.value),n(r.asp),n(r.vsClosed),n(r.vsPrognosis),r.justification||'']
  :[r.kind==='segment'?tr('fp.segmentTotal',{name:r.name}):tr('fp.subtotal',{name:r.name}),'','','','','','','','',n(r.volume),r.unit,n(r.value),'','','',''];
 const title=ws=>{ws.addRow([`${f.cycle.name} · ${tr('fp.title',{y:f.cycle.year})} · ${tr('common.version',{v:f.cycle.version})}${f.approval?' · '+tr('fp.approvedBy',{by:f.approval.by||'',date:String(f.approval.at).slice(0,10),version:f.cycle.version}):''}`]).font={bold:true};};
 const sheet=(name,rows)=>{let nm=String(name).replace(/[\\/?*[\]:]/g,' ').slice(0,31);while(used.has(nm))nm=nm.slice(0,28)+'_';used.add(nm);const ws=wb.addWorksheet(nm,{pageSetup:{orientation:'landscape',fitToPage:true,fitToWidth:1}});
  title(ws);ws.addRow(head).font={bold:true};for(const r of rows){const x=ws.addRow(line(r));if(r.kind!=='row')x.font={bold:true};}ws.columns.forEach((c,i)=>{c.width=i===0?28:14;});ws.views=[{rightToLeft:L==='ar',state:'frozen',xSplit:1,ySplit:2}];return ws;};
 for(const cell of f.finalCells){const rs=f.rows.filter(r=>r.cell===cell);if(rs.length)sheet(rs.at(-1).name,rs);}
 const all=sheet(tr('fp.all'),f.rows);const g=all.addRow([tr('fp.groupTotal',{cur:f.cycle.currency}),'','','','','','','','','','',n(f.group.value),'','','','']);g.font={bold:true};
 const ms=wb.addWorksheet(tr('fp.monthly').slice(0,31));title(ms);ms.addRow([tr('fp.col.name'),tr('fp.col.segment'),...Array.from({length:12},(_,i)=>tr('month.'+(i+1)))]).font={bold:true};
 for(const r of f.rows)ms.addRow([r.kind==='row'?(r.self?tr('sv.me'):r.name):r.kind==='segment'?tr('fp.segmentTotal',{name:r.name}):tr('fp.subtotal',{name:r.name}),r.kind==='row'?`${r.company} ${r.channel}`:'',...Array.from({length:12},(_,i)=>n(r.months?.[i]?.value??null))]).font={bold:r.kind!=='row'};
 ms.addRow([tr('fp.groupTotal',{cur:f.cycle.currency}),'',...f.group.months.map(m=>n(m?.value??null))]).font={bold:true};
 return Buffer.from(await wb.xlsx.writeBuffer());
}
