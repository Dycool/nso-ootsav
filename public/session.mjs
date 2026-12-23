// Same Game Web Service session as CoralWeb's Cloudflare adapter.
// Chrome manages the partitioned HttpOnly cookie. No iframe is mounted.
const worker='https://nso-worker-backend.diogoenes0.workers.dev';
const serviceId='5935781783175168';
const serviceUri='https://api.lp1.87abc152.srv.nintendo.net/';
const sessionRoot=worker+'/api/nso/service/session/';

async function read(url,stage,options={}) {
  const response=await fetch(url,{
    credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000),...options
  });
  console.info('[OoT Save]',stage,response.status);
  return response;
}

export async function openSession({token,language,country}) {
  const launchId=crypto.randomUUID();
  const response=await read(sessionRoot+'create','Open Zelda Notes',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({serviceId,serviceUri,whiteList:[new URL(serviceUri).hostname],token,language,country,launchId})
  });
  if (!response.ok) throw Error('Could not open Zelda Notes (HTTP '+response.status+').');
  const {sessionId,webviewUrl}=await response.json();
  const proxy=worker+'/api/nso/webview/'+launchId+'/proxy';
  const selector=new URL(webviewUrl);
  const target=new URL(selector.searchParams.get('url'));
  if (sessionId!==launchId || selector.origin+selector.pathname!==proxy ||
      target.origin+target.pathname!==serviceUri+'title-select') throw Error('Unexpected Zelda Notes session.');
  const get=async (path,extra={},body)=>{
    const {Origin,Referer,...headers}=extra;
    let url;
    if(path.startsWith('/title-select?')) url=webviewUrl;
    else if(path==='/title-select'||(path==='/oot/complete-guide'&&body))
      url=proxy+'?url='+encodeURIComponent(serviceUri+path.slice(1));
    else if(path.startsWith('/continuous-connection/sse?')||path.startsWith('/_next/static/chunks/7201-'))
      url=worker+path;
    else if(path.startsWith('/_next/static/chunks/app/title-select/'))
      url=worker+'/api/nso/webview-static/'+serviceId+'?v=20261117-inline-video-v2&url='+encodeURIComponent(serviceUri+path.slice(1));
    else if(path.startsWith('/oot')) url=worker+path;
    else throw Error('Unexpected menu request.');
    return read(url,path.split('?')[0],{method:body?'POST':'GET',headers,body,
      signal:AbortSignal.timeout(path.startsWith('/continuous-connection/')?30000:25000)});
  };
  return {
    get,
    async close() {
      try { await read(sessionRoot+launchId+'/close','Close Zelda Notes',{method:'POST'}); }
      catch { console.warn('[OoT Save] Session cleanup failed.'); }
    }
  };
}
