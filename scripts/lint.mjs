// npm run lint — syntax-checks every server module and script (node --check). The client components (JSX) are
// compiled and checked by `npm run build`. No linter dependency (DECISIONS.md D-39).
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..');
const files=[];
const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(/\.mjs$/.test(e.name))files.push(p);}};
for(const d of ['lib','scripts','tests'])walk(path.join(root,d));
let failed=0;
for(const f of files){const r=spawnSync(process.execPath,['--check',f],{encoding:'utf8'});if(r.status!==0){failed++;console.error(r.stderr.trim());}}
console.log(failed?`${failed} of ${files.length} modules failed the syntax check.`:`${files.length} modules pass the syntax check.`);
process.exitCode=failed?1:0;
