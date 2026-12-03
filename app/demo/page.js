// /demo (D-133, D-134): the training demo while the demo period is active; otherwise straight to /login with
// "The demo period has ended". Read on every request (force-dynamic), so the switch at the end date needs no restart.
import {redirect} from 'next/navigation';
import {demoStatus} from '../../lib/demo/store.mjs';
import DemoClient from './demo-client.js';
export const dynamic='force-dynamic';
export const metadata={title:'STAP demo · training only'};
export default async function DemoPage(){
 let st=null;try{st=await demoStatus();}catch{st=null;}
 if(!st?.active)redirect('/login?demo=ended');
 return <DemoClient ends={st.ends}/>;
}
