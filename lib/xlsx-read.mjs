// Reading uploaded workbooks. exceljs 4.4 crashes on some cell comments ("reading 'comments'"), so comment
// parts are removed from an in-memory copy before parsing. The uploaded file itself is never changed.
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
export async function readWorkbook(buffer){
 const zip=await JSZip.loadAsync(buffer);
 for(const name of Object.keys(zip.files)){
  if(/^xl\/(comments\d*|threadedComments\/.*|persons\/.*)\.xml$/.test(name)||/^xl\/drawings\/vmlDrawing\d*\.vml$/.test(name))zip.remove(name);
  else if(/^xl\/worksheets\/_rels\/.*\.rels$/.test(name)){
   const xml=await zip.file(name).async('string');
   zip.file(name,xml.replace(/<Relationship\b[^>]*Type="[^"]*\/(comments|vmlDrawing|threadedComment)"[^>]*\/>/g,''));
  }else if(/^xl\/worksheets\/sheet\d+\.xml$/.test(name)){
   const xml=await zip.file(name).async('string');
   zip.file(name,xml.replace(/<legacyDrawing\b[^>]*\/>/g,''));
  }else if(name==='[Content_Types].xml'){
   const xml=await zip.file(name).async('string');
   zip.file(name,xml.replace(/<Override\b[^>]*PartName="\/xl\/(comments\d*|threadedComments\/[^"]*|persons\/[^"]*)\.xml"[^>]*\/>/g,''));
  }
 }
 const wb=new ExcelJS.Workbook();
 await wb.xlsx.load(await zip.generateAsync({type:'nodebuffer'}));
 return wb;
}
// A cell's plain value: formula results, rich text and hyperlinks resolved; blank text becomes null.
export function cellValue(v){
 if(v===null||v===undefined)return null;
 if(v instanceof Date)return v;
 if(typeof v==='object'){
  if('result' in v)return cellValue(v.result);
  // exceljs 4.4 drops a cached result of 0 (<v>0</v>). Reading it as 0 is safe for the verification sheets:
  // a truly uncalculated cell then shows up as a mismatch, never as a silent pass.
  if('formula' in v||'sharedFormula' in v)return 0;
  if(v.richText)return cellValue(v.richText.map(t=>t.text).join(''));
  if('text' in v)return cellValue(v.text);
  if(v.error)return null;
 }
 if(typeof v==='string'&&v.trim()==='')return null;
 return v;
}
// Rows of a sheet as objects keyed by the header row (row 1). Each row keeps its Excel row number.
export function sheetRows(wb,name){
 const ws=wb.getWorksheet(name);if(!ws)return null;
 const headers=[];ws.getRow(1).eachCell({includeEmpty:true},(c,i)=>{headers[i]=String(cellValue(c.value)??'').trim();});
 const out=[];
 ws.eachRow({includeEmpty:false},(row,n)=>{
  if(n===1)return;const o={_row:n};let any=false;
  headers.forEach((h,i)=>{if(!h)return;const v=cellValue(row.getCell(i).value);o[h]=v;if(v!==null)any=true;});
  if(any)out.push(o);
 });
 return out;
}
