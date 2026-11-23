import {handle} from '../../../lib/api.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request,context){return handle(request,(await context.params).path);}
export async function POST(request,context){return handle(request,(await context.params).path);}
