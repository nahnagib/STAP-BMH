// STAP_DIST_DIR: the build slot (.next-a / .next-b, see scripts/build.mjs); scripts/start.mjs serves the current one.
export default {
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
