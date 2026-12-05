// /demo/app (D-153): the demo app itself — its own address, so Home, reloads and deep links stay inside the demo.
// /demo stays the landing page. With no open demo of this visitor the client goes back to /demo.
import {redirect} from 'next/navigation';
import {demoStatus} from '../../../lib/demo/store.mjs';
import DemoClient from '../demo-client.js';
export const dynamic='force-dynamic';
export const metadata={title:'STAP demo · training only'};
export default async function DemoAppPage(){
 let st=null;try{st=await demoStatus();}catch{st=null;}
 if(!st?.active)redirect('/login?demo=ended');
 return <DemoClient ends={st.ends} inApp/>;
}
