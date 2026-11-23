// Writes the blank sales history template to public/templates (no business data: the key lists are empty;
// the app's Download template fills them from the database).   node scripts/make-templates.mjs
import fs from 'node:fs';
import path from 'node:path';
import {buildTemplate} from '../lib/history-template.mjs';
const file=path.resolve(import.meta.dirname,'..','public','templates','STAP-Sales-History-Template.xlsx');
fs.writeFileSync(file,await buildTemplate());console.log('Written '+file);
