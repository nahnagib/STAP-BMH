// STAP_DIST_DIR: the build slot (.next-a / .next-b, see scripts/build.mjs); scripts/start.mjs serves the current one.
// One id per build (STAP_BUILD_ID, set once by scripts/build.mjs — Next evaluates this file more than once per build):
// Next writes it to BUILD_ID (the server sends it on every API answer, lib/api.mjs) and it is compiled into the pages,
// so a page left open across a restart sees that STAP was updated and asks to reload (app/net.js). Without it (a bare
// `next build`) Next picks its own id and the check stays off.
const buildId=process.env.STAP_BUILD_ID||null;
export default {
  ...(buildId?{generateBuildId: async () => buildId}:{}),
  env: { NEXT_PUBLIC_STAP_BUILD: buildId||'' },
  distDir: process.env.STAP_DIST_DIR || '.next',
  poweredByHeader: false,
  serverExternalPackages: ['pg','exceljs','nodemailer'],
  async headers() { return [{ source: '/:path*', headers: [
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'X-Frame-Options',value:'DENY'},
    {key:'Referrer-Policy',value:'same-origin'},
    {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'}
  ]}]; }
};
