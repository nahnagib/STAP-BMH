import {handle} from '../../../lib/api.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
// handle() answers every error itself; this catches anything thrown before it runs, so the browser always gets JSON.
async function guarded(request,context){try{return await handle(request,(await context.params).path);}
 catch(e){console.error(`[${new Date().toISOString()}] STAP route failed:`,e?.stack||e);return Response.json({error:'The local server could not complete this request.',detail:String(e?.message||e).slice(0,300)},{status:500,headers:{'Cache-Control':'no-store'}});}}
export const GET=guarded,POST=guarded;
