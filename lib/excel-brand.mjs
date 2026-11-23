// CR-06: the BMH logo and a title row at the top of Excel exports. Returns the next free row.
import fs from 'node:fs';
import path from 'node:path';
const LOGO=path.join(process.cwd(),'public','brand','bmh','bmh-mark-dark.png');
export function brandSheet(wb,ws,title,subtitle=''){
 ws.getRow(1).height=40;
 if(fs.existsSync(LOGO)){const id=wb.addImage({buffer:fs.readFileSync(LOGO),extension:'png'});ws.addImage(id,{tl:{col:0.15,row:0.15},ext:{width:88,height:44}});}
 const t=ws.getCell(1,2);t.value=title;t.font={bold:true,size:14};t.alignment={vertical:'middle'};
 if(subtitle){const s=ws.getCell(2,2);s.value=subtitle;s.font={italic:true,size:10,color:{argb:'FF666666'}};}
 return 4;
}
