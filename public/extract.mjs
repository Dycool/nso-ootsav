import { openSession } from './session.mjs';
import { detectPlayer } from './live.mjs';
import { ServiceError } from './auth.mjs';
import { ingest, validate, binaryText, pages } from './notes.mjs';

const origin='https://api.lp1.87abc152.srv.nintendo.net';
const tree = page => ['', {children:['oot',{children:[page,{children:['__PAGE__',{},null,null]},null,'refetch']},null,null]},null,null];
const titleTree=['',{children:['title-select',{children:['__PAGE__',{},null,null]},null,null]},null,null,true];
const homeTree=['',{children:['oot',{children:['__PAGE__',{},null,null]},null,null,true]},null,null,true];
const refetch=new Set(['profile','play-report','trajectory-of-time','gossip-research','pandemonium']);
const router=state=>encodeURIComponent(JSON.stringify(state));

export async function extract({token,language,country,version}) {
  if (typeof token!=='string' || !/^[\w.\-+/=~]{10,8192}$/.test(token) ||
      !/^[a-zA-Z-]{2,20}$/.test(language) || !/^[A-Z]{2}$/.test(country) || !/^\d+\.\d+\.\d+$/.test(version))
    throw new ServiceError('Zelda Notes session',401);
  const jar=new Map();
  const query='?'+new URLSearchParams({lang:language,na_lang:language,na_country:country});
  if (globalThis.location?.origin==='https://dycool.github.io') {
    const session=await openSession({token,language,country});
    try { return await readMenus(session.get,query); }
    finally { await session.close(); }
  }
  async function get(path, extra={}, body) {
    const headers={
      'User-Agent':'Mozilla/5.0 (Linux; Android 10; Build/QP1A.190711.020; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/80.0.3987.162 Mobile Safari/537.36 com.nintendo.znca/'+version,
      'X-NACountry':country,
      'Accept-Language':language,'X-Requested-With':'com.nintendo.znca','X-AppPlatform':'android','X-AppColorScheme':'DARK',
      ...extra
    };
    if (!path.startsWith('/_next/') && !jar.has('a5_token') && ![...jar.keys()].some(k=>k.includes('session')))
      headers['X-GameWebToken']=token;
    if (jar.size) headers.Cookie=Array.from(jar,([key,value])=>key+'='+value).join('; ');
    if(body) {headers.Origin=origin;headers.Referer=origin+path;}
    const response=await fetch(origin+path,{method:body?'POST':'GET',body,headers,redirect:'manual',signal:AbortSignal.timeout(30000)});
    const cookies=response.headers.getSetCookie?.() ?? response.headers.getAll?.('Set-Cookie') ?? [];
    for (const header of cookies) {
      const pair=header.split(';',1)[0], i=pair.indexOf('=');
      if (i>0) jar.set(pair.slice(0,i),pair.slice(i+1));
    }
    jar.set('lang',language);
    jar.set('na_country',country);
    return response;
  }
  const start=await get('/'+query,{Accept:'text/html'});
  await start.body?.cancel();
  if (start.status>=400) throw new ServiceError('Zelda Notes launch',start.status);
  return readMenus(get,query);
}

async function readMenus(get,query) {
  const notes={};
  const select=await get('/title-select'+query,{Accept:'text/html'});
  if (!select.ok) throw new ServiceError('Zelda Notes selector',select.status);
  // Next.js action IDs change on deploy. Read only the selector's own chunk,
  // and invoke only the two lookups used when entering title 2.
  const script=(await select.text()).replace(/%2F/gi,'/').replace(/%3F/gi,'?').replace(/%3D/gi,'=').match(/static\/chunks\/app\/title-select\/page-[a-zA-Z0-9_-]+\.js(?:\?dpl=[a-zA-Z0-9_-]+)?/)?.[0];
  if (script) {
    const source=await (await get('/_next/'+script)).text();
    const actions=new Map();
    for (const m of source.matchAll(/createServerReference\)\("([a-f0-9]+)",[^)]{1,160}?"(existsNplnUserInA5TokenAction|resolveRedirectPathByTitleAction)"\)/g))
      actions.set(m[2],m[1]);
    for (const [action,args] of [['existsNplnUserInA5TokenAction',[]],['resolveRedirectPathByTitleAction',[{title:'2',redirectPath:'/oot'}]]]) {
      if (!actions.has(action)) continue;
      const response=await get('/title-select',{
        'Next-Action':actions.get(action),'Next-Router-State-Tree':router(titleTree),
        Accept:'text/x-component','Content-Type':'text/plain;charset=UTF-8', Origin:origin,Referer:origin+'/title-select'
      },JSON.stringify(args));
      const result=await response.text();
      if (!response.ok || result.includes('"isSuccess":false') || result.includes('"data":false'))
        throw new ServiceError('Ocarina of Time selection',response.ok?422:response.status);
    }
  }
  const missing=[];
  let guide;
  for (const page of ['',...pages]) {
    const path='/oot'+(page?'/'+page:'');
    const state=refetch.has(page)?tree(page):page?homeTree:titleTree;
    const response=await get(path+'?_rsc='+crypto.randomUUID().slice(0,5),{
      RSC:'1','Next-Router-State-Tree':router(state),
      ...(!refetch.has(page) && {'Next-Url':page?'/oot':'/title-select'}), Referer:origin+(page?'/oot':'/title-select')
    });
    if ([401,403,429].includes(response.status)) throw new ServiceError('Zelda Notes',response.status);
    if (!response.ok || !response.headers.get('content-type')?.includes('text/x-component')) {
      missing.push(path);await response.body?.cancel();continue;
    }
    const text=binaryText(new Uint8Array(await response.arrayBuffer()));
    if(page==='complete-guide') guide=text;
    ingest(notes,page,text);
  }
  if (!notes.flags) throw new ServiceError('No synced Complete Guide data. Sync your game and retry. Zelda Notes',422);
  if (missing.length) notes.missingPages=missing;
  if(!guide) throw Error('Complete Guide unavailable. Retry with your game connected.');
  notes.player=await detectPlayer(get,guide,notes);
  return validate(notes);
}
