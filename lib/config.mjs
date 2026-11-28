// Every setting comes from environment variables (see .env.example). No file paths or OS specifics here:
// the local Windows launcher builds these variables from its runtime.json (scripts/local/env.mjs).
const env=process.env;
const bool=(v,d=false)=>v===undefined||v===''?d:/^(1|true|yes|on)$/i.test(v);
// `next build` loads the route modules but never connects, so it needs no secrets.
const building=env.NEXT_PHASE==='phase-production-build';
const need=name=>{const v=env[name];if(!v&&!building)throw Error(`Environment variable ${name} is required (see .env.example).`);return v||'';};
export const isTest=env.STAP_TEST==='1';
export const port=Number(env.PORT||4310);
export const host=env.HOST||'127.0.0.1';
export const databaseUrl=need('DATABASE_URL');
export const runtime={installationId:env.INSTALLATION_ID||'stap',sessionSecret:need('SESSION_SECRET')};
// Behind a reverse proxy: trust X-Forwarded-Proto/Host from it, and send cookies over HTTPS only.
export const trustProxy=bool(env.TRUST_PROXY);
export const cookieSecure=bool(env.COOKIE_SECURE,trustProxy);
// Host headers the app answers to (e.g. "stap.example.com"). Default: this machine on PORT.
export const allowedHosts=(env.ALLOWED_HOSTS||`127.0.0.1:${port},localhost:${port}`).split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
// A second local instance (the test instance) sets STAP_COOKIE_NAME so its sign-in never replaces the main one's.
export const cookieName=env.STAP_COOKIE_NAME||(isTest?'stap_test_session':'stap_session');
// SMTP for notification emails; without SMTP_HOST the messages stay in the outbox.
export function mailConfig(){
 if(!env.SMTP_HOST)return null;
 return {configured:true,host:env.SMTP_HOST,port:Number(env.SMTP_PORT||587),secure:bool(env.SMTP_SECURE),user:env.SMTP_USER||'',password:env.SMTP_PASSWORD||'',from:need('SMTP_FROM')};
}
