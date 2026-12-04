// The team guide as PDF (DEMO_V2 Part 4, D-149): docs/DEMO_GUIDE.md and docs/DEMO_GUIDE.ar.md → docs/DEMO_GUIDE.pdf and
// docs/DEMO_GUIDE.ar.pdf, A4, for WhatsApp or email. The guides use only headings, paragraphs, lists, bold, code and
// links, converted here; the PDF is printed by the installed Chrome (headless).
//   node scripts/demo-guide-pdf.mjs [path-to-chrome]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..');
const chrome=process.argv[2]||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>fs.existsSync(p));
if(!chrome)throw Error('Chrome or Edge not found: pass its path.');
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const inline=s=>esc(s).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1');
function html(md,rtl){
 const out=[];let list=null;const close=()=>{if(list){out.push(`</${list}>`);list=null;}};
 for(const line of md.split(/\r?\n/)){
  if(/^<\/?div/.test(line))continue;
  let m;
  if((m=line.match(/^(#{1,3}) (.*)$/))){close();out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`);}
  else if((m=line.match(/^- (.*)$/))){if(list!=='ul'){close();out.push('<ul>');list='ul';}out.push(`<li>${inline(m[1])}</li>`);}
  else if((m=line.match(/^\d+\. (.*)$/))){if(list!=='ol'){close();out.push('<ol>');list='ol';}out.push(`<li>${inline(m[1])}</li>`);}
  else if(line.trim()===''){close();}
  else{close();out.push(`<p>${inline(line)}</p>`);}
 }
 close();
 return `<!doctype html><html lang="${rtl?'ar':'en'}" dir="${rtl?'rtl':'ltr'}"><head><meta charset="utf-8"><title>STAP demo guide</title><style>
 @page{size:A4;margin:9mm 11mm 9mm}body{font-family:"Segoe UI",Tahoma,Arial,sans-serif;font-size:9pt;line-height:1.28;color:#1f2933}
 h1{font-size:14pt;margin:0 0 4px;color:#0b3a5b}h2{font-size:10.5pt;margin:7px 0 2px;color:#0b3a5b;border-bottom:1px solid #d3d7dc;padding-bottom:2px}
 p,li{margin:1px 0}ol,ul{margin:4px 0;padding-inline-start:22px}code{font-family:Consolas,monospace;background:#f2f3f5;padding:0 3px;border-radius:3px}
 .mark{position:fixed;top:0;inset-inline-end:0;font-size:8pt;color:#a15c00;border:1px solid #e0a200;padding:1px 6px;border-radius:8px}</style></head>
 <body><div class="mark">DEMO</div>${out.join('\n')}</body></html>`;
}
for(const [md,pdf,rtl] of [['DEMO_GUIDE.md','DEMO_GUIDE.pdf',false],['DEMO_GUIDE.ar.md','DEMO_GUIDE.ar.pdf',true]]){
 const tmp=path.join(os.tmpdir(),`stap-${pdf}.html`);fs.writeFileSync(tmp,html(fs.readFileSync(path.join(root,'docs',md),'utf8'),rtl));
 const out=path.join(root,'docs',pdf);
 const r=spawnSync(chrome,['--headless=new','--disable-gpu','--no-pdf-header-footer',`--print-to-pdf=${out}`,'file:///'+tmp.replace(/\\/g,'/')],{encoding:'utf8',timeout:120000});
 if(!fs.existsSync(out))throw Error(`${pdf} was not written: ${r.stderr||r.error}`);
 console.log(pdf,fs.statSync(out).size,'bytes');fs.rmSync(tmp);
}
