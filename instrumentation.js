// Next.js calls register() once when the server starts. One failing request must never take the server down:
// errors that escape a request are logged with a timestamp and the server keeps answering.
export function register(){
 if(process.env.NEXT_RUNTIME!=='nodejs'||globalThis.__stapGuards)return;
 globalThis.__stapGuards=true;
 const log=(kind,e)=>console.error(`[${new Date().toISOString()}] STAP ${kind}:`,e?.stack||e?.message||e);
 process.on('unhandledRejection',e=>log('unhandled rejection (server kept running)',e));
 process.on('uncaughtException',e=>log('uncaught exception (server kept running)',e));
}
