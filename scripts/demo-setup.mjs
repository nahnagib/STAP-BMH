// npm run demo:setup [-- --force]  (server)  ·  npm run local:demo-setup [-- --force]  (this PC)
// Creates the demo control database and (re)builds the demo seed when it is missing or out of date (D-131). The live
// database is not touched. Needs the owner connection (MIGRATION_DATABASE_URL) with permission to create databases.
import {ensureDemo} from '../lib/demo/seed.mjs';
const appUser=process.env.APP_DB_USER||decodeURIComponent(new URL(process.env.DATABASE_URL).username||'')||null;
try{await ensureDemo({appUser,force:process.argv.includes('--force')});}
catch(e){console.error('Demo setup failed: '+e.message);process.exitCode=1;}
finally{const {controlPool}=await import('../lib/demo/store.mjs');await controlPool().end().catch(()=>{});}
