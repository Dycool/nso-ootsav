import {login,ServiceError} from './public/auth.mjs';
import {extract} from './public/extract.mjs';
export {extract};

export async function api(request) {
  const url=new URL(request.url);
  const reply=(value,status=200)=>Response.json(value,{status,headers:{
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
  }});
  if (request.method!=='POST' || request.headers.get('Origin')!==url.origin ||
      request.headers.get('Content-Type')!=='application/json') return reply({error:'Invalid request.'},403);
  try {
    const text=await request.text();
    if (text.length>16384) return reply({error:'Request too large.'},413);
    const input=JSON.parse(text);
    if (url.pathname==='/api/login') return reply(await login(input));
    if (url.pathname==='/api/extract') return reply(await extract(input));
    return reply({error:'Unknown request.'},404);
  } catch(e) {
    if (e instanceof ServiceError) return reply({error:e.message},e.status>=400?e.status:502);
    if (/^(No active player|The Complete Guide|The Zelda Notes|Zelda Notes (map|could)|Your save changed|Game session changed)/.test(e.message)) return reply({error:e.message},422);
    return reply({error:'The service returned an unexpected response. Sign in again and retry.'},502);
  }
}
export default { fetch(request,env) {
  return new URL(request.url).pathname.startsWith('/api/') ? api(request) : env.ASSETS.fetch(request);
} };
