import {parseArgs} from 'node:util';
import {seedAdmin} from '../lib/admin-seed.mjs';
import {pool} from '../lib/db.mjs';

try {
 const {values}=parseArgs({options:{email:{type:'string'},name:{type:'string'},'reset-password':{type:'boolean',default:false}}});
 const result=await seedAdmin({email:values.email,name:values.name,resetPassword:values['reset-password']});
 console.log(result.created?'Local Admin account created.':result.changed?'Local Admin password reset.':'Local Admin already exists; password unchanged.');
 console.log('Email: '+result.email);
 if(result.changed){
  console.log('Password: '+result.password);
  console.log('This password works once: STAP asks for a new one at sign-in. Close this window afterwards.');
 }else console.log('To recover access, run: npm run seed -- --reset-password');
} catch(e) {
 console.error('Admin seeding failed: '+e.message);
 process.exitCode=1;
} finally { await pool.end(); }
