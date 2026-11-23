// Local development only: run a script with this machine's STAP environment.
//   node scripts/local/with-env.mjs [--test] <script.mjs> [args…]
import {spawn} from 'node:child_process';
import {localEnv} from './env.mjs';
const args=process.argv.slice(2),test=args[0]==='--test';if(test)args.shift();
if(!args.length){console.error('Usage: node scripts/local/with-env.mjs [--test] <script.mjs> [args…]');process.exit(2);}
const child=spawn(process.execPath,args,{env:{...process.env,...localEnv({test})},stdio:'inherit',windowsHide:true});
child.on('exit',code=>process.exit(code??1));
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>child.kill(s));
