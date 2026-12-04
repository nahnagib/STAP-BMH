// Writes the two demo Excel files (DEMO_V2 Part 2, D-149) from docs/specs/fixtures/demo-seed.json into
// docs/specs/fixtures/demo/: demo-structure.xlsx and demo-sales-history.xlsx (made-up data, safe to commit).
//   node scripts/demo-files.mjs
import fs from 'node:fs';
import path from 'node:path';
import {DEMO_FILES} from '../lib/demo/files.mjs';
import {readDemoFixture} from '../lib/demo/fixture.mjs';
const dir=path.resolve(import.meta.dirname,'..','docs','specs','fixtures','demo');fs.mkdirSync(dir,{recursive:true});
const f=await readDemoFixture();
for(const [name,build] of Object.entries(DEMO_FILES)){const buf=await build(f);fs.writeFileSync(path.join(dir,name),buf);console.log(name,buf.length,'bytes');}
