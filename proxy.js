// The domain root (DEMO_PROMPT Part 4, D-134): while the demo period is active `/` opens `/demo`, otherwise `/login`.
// Next 16 Proxy (ex-middleware, Node.js runtime) runs before the page renders and only for `/`: it reads the demo
// period on every request (no restart at the switch) and answers a temporary 302 with Cache-Control: no-store, so no
// browser or proxy keeps the old target. Never 301. Next needs an absolute Location: it is built from the request's
// own host, so a reverse proxy in front must pass the public Host header through. The app itself is served at /login
// (app/login/page.js); app/page.js stays as it was.
import {NextResponse} from 'next/server.js';
import {rootTarget} from './lib/demo/period.mjs';
export async function proxy(request){
 const res=NextResponse.redirect(new URL(await rootTarget(),request.url),302);
 res.headers.set('Cache-Control','no-store');return res;
}
export const config={matcher:'/'};
