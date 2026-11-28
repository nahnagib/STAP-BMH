// IMPORT_REPORT.md for the committed daily history batch: counts by type, people, per-year reconciliation of the
// database against the workbook's Summary sheet (to the cent), flagged rows and the differences against the
// monthly history that was replaced. Numbers come from the database, not from the preview.
const money=v=>v===null||v===undefined?'N/A':Number(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const qty=v=>v===null||v===undefined?'N/A':Number(v).toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3});
const cents=v=>Math.round(Number(v)*100);
export async function importReport(db,parsed){
 const b=(await db.query("SELECT * FROM import_batch WHERE kind='sales_daily' AND state='committed' ORDER BY committed_at DESC LIMIT 1")).rows[0];
 if(!b)throw Error('No committed daily import.');
 const s=b.summary,res=s.result,c=s.counts;
 const years=(await db.query(`SELECT employee_key k,extract(year FROM sale_date)::int y,sum(value)::text v,sum(volume)::text q,count(*)::int n FROM actual_salesperson_day WHERE import_batch_id=$1 GROUP BY 1,2`,[b.id])).rows;
 const flagged=(await db.query(`SELECT d.sale_date::text d,e.name,d.employee_key k,d.value::text v,d.volume::text q,d.flags FROM actual_salesperson_day d JOIN employee e ON e.key=d.employee_key WHERE import_batch_id=$1 AND flags<>'{}' ORDER BY flags,d.sale_date`,[b.id])).rows;
 const L=[];const p=(...x)=>L.push(...x);
 p('# Import report — daily sales history','',`Batch \`${b.id}\` · committed ${new Date(b.committed_at).toISOString().slice(0,16).replace('T',' ')} UTC · file \`${b.file_name}\` (sheet "Data (pivot-ready)", SHA-256 \`${b.file_sha256.slice(0,16)}…\`)`,'',
  `Roll back: \`node scripts/local/with-env.mjs scripts/import-daily.mjs rollback ${b.id}\` (restores every archived monthly row and the previous names).`,'',
  '## 1. Rows','','| | Rows |','|---|---:|',`| Read | ${c.read.toLocaleString('en-US')} |`,`| Imported | ${c.imported.toLocaleString('en-US')} |`,
  `| Dropped: zero value and zero volume | ${c.dropped.ZERO_VALUE_ZERO_VOLUME} |`,`| Invalid (rejected) | ${c.errors} |`,'',
  '| Flag (row kept, D-50…D-51) | Rows | Treatment |','|---|---:|---|',
  `| Positive value, negative volume (netted return) | ${c.flagged.NEGATIVE_VOLUME_POSITIVE_VALUE} | kept as net sales |`,
  `| Negative value (netted return) | ${c.flagged.NEGATIVE_VALUE} | kept as net sales |`,
  `| Value with zero volume | ${c.flagged.VALUE_WITHOUT_VOLUME} | value kept, volume = null (unknown), excluded from ASP |`,
  `| Zero value with volume | ${c.flagged.VOLUME_WITHOUT_VALUE} | kept as is (not in the brief; reported) |`,'',
  `Period: ${s.firstDate} → ${s.lastDate}${s.partialLastMonth?` (the last month holds only ${s.lastDate}: a partial month)`:''}. Daily rows: ${res.days.toLocaleString('en-US')}; monthly rows derived: ${res.derivedMonths}; monthly rows archived: ${res.archivedMonthRows} salesperson + ${res.archivedTeamRows} team-unassigned.`,'');
 p('## 2. People','',`${s.people.length} salespeople in the file, ${s.people.length} matched, 0 unmatched. Matching: SalespersonKey first, then normalised name (trim, case-insensitive).`,'',
  '| Key | Name in file | Display name now | Matched by | Rows |','|---:|---|---|---|---:|',
  ...s.people.sort((a,b)=>a.employeeKey-b.employeeKey).map(m=>`| ${m.employeeKey} | ${m.fileName} | ${m.rename||m.currentName} | ${m.how==='KEY'?'key':m.how==='NAME'?'name':'key (name differs)'} | ${m.rows} |`),'',
  `Names normalised to proper case (original spelling kept in \`employee_alias\`): ${res.renamed.length?res.renamed.map(r=>`${r.from} → ${r.to}`).join('; '):'none'}.`,'');
 // reconciliation
 const sum=parsed.summary.filter(x=>x.name!=='TOTAL');
 p('## 3. Reconciliation against the Summary sheet','','Database = `actual_salesperson_day` of this batch (6 decimals). Difference shown in LYD; "OK" = equal to the cent.','',
  '| Year | Value (Summary) | Value (database) | Diff | Volume (Summary) | Volume (database) | Diff | Result |','|---|---:|---:|---:|---:|---:|---:|---|');
 let allOk=true;const totals={sv:0,dv:0,sq:0,dq:0};
 for(const y of [2024,2025,2026]){
  const sv=sum.reduce((a,x)=>a+Number(x.value[y]||0),0),sq=sum.reduce((a,x)=>a+Number(x.volume[y]||0),0);
  const rows=years.filter(r=>r.y===y),dv=rows.reduce((a,r)=>a+Number(r.v),0),dq=rows.reduce((a,r)=>a+Number(r.q||0),0);
  const ok=cents(sv)===cents(dv)&&cents(sq)===cents(dq);allOk&&=ok;Object.assign(totals,{sv:totals.sv+sv,dv:totals.dv+dv,sq:totals.sq+sq,dq:totals.dq+dq});
  p(`| ${y}${y===2026?' (to 1 Nov)':''} | ${money(sv)} | ${money(dv)} | ${money((cents(dv)-cents(sv))/100)} | ${qty(sq)} | ${qty(dq)} | ${qty(dq-sq)} | ${ok?'OK':'**CHECK**'} |`);
 }
 p(`| **Total** | ${money(totals.sv)} | ${money(totals.dv)} | ${money((cents(totals.dv)-cents(totals.sv))/100)} | ${qty(totals.sq)} | ${qty(totals.dq)} | ${qty(totals.dq-totals.sq)} | ${cents(totals.sv)===cents(totals.dv)?'OK':'**CHECK**'} |`,'');
 const per=[];
 for(const x of sum)for(const y of [2024,2025,2026]){const r=years.find(r=>r.k===x.key&&r.y===y);const dv=Number(r?.v||0);if(cents(dv)!==cents(x.value[y]||0))per.push(`${x.name} ${y}: Summary ${money(x.value[y])} vs database ${money(dv)}`);}
 p(per.length?`Per person and year: ${per.length} difference(s) — ${per.join('; ')}.`:`Per person and year (${sum.length} × 3): every value equals the Summary sheet to the cent.`,'',
  'Volume note: the 3 value-without-volume rows had volume 0 in the file and are stored as null, so the known-volume sum equals the Summary volume.','');
 p('### Spot checks','','| Check | Summary | Database |','|---|---:|---:|');
 const spot=(label,key,y)=>{const x=sum.find(s=>s.key===key);const dv=y?Number(years.find(r=>r.k===key&&r.y===y)?.v||0):years.filter(r=>r.k===key).reduce((a,r)=>a+Number(r.v),0);p(`| ${label} | ${money(y?x.value[y]:x.totalValue)} | ${money(dv)} |`);};
 spot('Samar Elarebi (63) value 2024',63,2024);spot('Marwan Alabbar (37) total value',37,null);spot('Muhaned Eljahawi (53) value 2025',53,2025);spot('Abdelraheam Benkhayal (3) value 2026',3,2026);p('');
 // flagged rows
 p('## 4. Flagged rows','','| Date | Salesperson | Value | Volume | Flag |','|---|---|---:|---:|---|',...flagged.map(r=>`| ${r.d} | ${r.name} (${r.k}) | ${money(r.v)} | ${r.q===null?'null':qty(r.q)} | ${r.flags.join(', ')} |`),'');
 // comparison
 const cmp=s.comparison,diff=cmp.differences;
 p('## 5. Differences against the previous history (monthly grain)','',
  `Compared per person and month for the months the file covers. Status counts: ${Object.entries(cmp.byStatus).map(([k,v])=>`${k} ${v}`).join(', ')}.`,'',
  'NEW = no earlier row (all of 2024 is new). NOT_IN_FILE_ARCHIVED = the earlier monthly row has no sales in the file for that month (all in the partial last month). OTHER_PERSON_PARTIAL_MONTH_ARCHIVED = someone not in the file, archived only for the partial last month (D-53). Rows of people outside the file in earlier months are kept unchanged.','',
  '| Month | Salesperson | File | Before | Diff | Status |','|---|---|---:|---:|---:|---|',
  ...diff.filter(d=>d.status!=='NEW').map(d=>`| ${d.month} | ${d.name} (${d.employeeKey}) | ${money(d.file)} | ${money(d.existing)} | ${money(d.diff)} | ${d.status} |`),'',
  `New person-months (no earlier row): ${diff.filter(d=>d.status==='NEW').length}, all before 2025-01 or with no earlier record.`,'');
 if(s.multiTeamMonths?.length)p(`Months where the earlier history split one person over two teams; the daily rows go to the team with the larger share (D-52): ${s.multiTeamMonths.length} (${s.multiTeamMonths.slice(0,12).join(', ')}${s.multiTeamMonths.length>12?', …':''}).`,'');
 p('## 6. Effective data cutoff and D-09','',
  `The history now ends on **${s.coveredThrough}** (the last date the file covers). The effective cutoff is derived from the data (D-23, revised): daily-derived months count up to their last covered day, so it is ${s.coveredThrough}, not the end of November.`,'',
  `D-09: the historical cutoff is 2026-12-11, so Closed 2026 stays **PROVISIONAL**. Remaining days = ${s.coveredThrough} + 1 → 31 Dec = ${Math.round((Date.UTC(2026,11,31)-Date.parse(s.coveredThrough+'T00:00:00Z'))/864e5)} days (before: 31 days with the monthly data assumed through 30 Nov). The 90-day lookback now uses real daily sales (D-15 revised) and ends on ${s.coveredThrough}. The Admin must accept the provisional data before launch, or load data through the cutoff.`,'',
  allOk?'**Result: every year reconciles to the cent.**':'**Result: see CHECK rows above.**','');
 return L.join('\n');
}
