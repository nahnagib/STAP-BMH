// DEMO_HOME_CRASH (D-153): React requires the same hooks in the same order on every render. A hook called after a
// component's early `return` (e.g. "loading…") runs only on some renders → React error #310 (the Control Tower crashed
// the demo's Home this way). This scans every client component (top-level functions of app/**/*.js) and fails when a
// hook (useX(…)) appears after the component's first top-level `return` line. Source-level, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root=path.resolve(import.meta.dirname,'..','app');
const files=fs.readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.js')).map(f=>path.join(root,f));
// a component: a top-level `function Name(` or `export default function Name(` with a capital name; its body ends at the
// next top-level function / export / const at column 0
function components(src){
 const lines=src.split(/\r?\n/),out=[];let cur=null;
 for(const [i,l] of lines.entries()){
  const m=l.match(/^(?:export\s+(?:default\s+)?)?function\s+([A-Z]\w*)\s*\(/);
  if(m){if(cur)out.push(cur);cur={name:m[1],start:i,lines:[]};continue;}
  if(cur&&/^(?:export|function|const|import|class)\b/.test(l)){out.push(cur);cur=null;continue;}
  if(cur)cur.lines.push([i,l]);
 }
 if(cur)out.push(cur);return out;
}
test('no hook after an early return in any component (React #310)',()=>{
 const bad=[];
 for(const f of files){const src=fs.readFileSync(f,'utf8');if(!/['"]use client['"]/.test(src)&&!/\buse[A-Z]\w*\(/.test(src))continue;
  for(const c of components(src)){
   // the component's own top level: one space of indentation (the code base writes component bodies at one space)
   const top=c.lines.filter(([,l])=>/^ \S/.test(l));
   const ret=top.find(([,l])=>/^ (if\s*\(.*\)\s*)?return\b/.test(l)&&!/^ return\s*(<|\()/.test(l)||/^ if\s*\(.*\)\s*return\b/.test(l));
   if(!ret)continue;
   for(const [i,l] of top.filter(([j])=>j>ret[0]))if(/(^|[^.\w])use[A-Z]\w*\(/.test(l.replace(/'[^']*'|"[^"]*"|`[^`]*`/g,'')))bad.push(`${path.relative(root,f)}:${i+1} ${c.name}: ${l.trim().slice(0,80)}`);
  }}
 assert.deepEqual(bad,[],'hooks after an early return:\n'+bad.join('\n'));
});
test('the scan sees the components (sanity)',()=>{
 const tw=fs.readFileSync(path.join(root,'cycle','tower-page.js'),'utf8');
 assert.ok(components(tw).some(c=>c.name==='ControlTower'));
});
