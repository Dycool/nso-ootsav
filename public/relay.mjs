// CoralWeb's proxyFetch wire format. Keep binary request bodies intact.
const relay='https://nso-worker-backend.diogoenes0.workers.dev/api/nso/proxy';
export async function upstream(targetUrl,options) {
  if (globalThis.location?.origin!=='https://dycool.github.io') return fetch(targetUrl,options);
  const {method,body,signal}=options;
  const headers={...options.headers};
  const payload={targetUrl,method,headers};
  if (body instanceof Uint8Array) {
    let binary='';
    for(let i=0;i<body.length;i+=8192) binary+=String.fromCharCode(...body.subarray(i,i+8192));
    payload.dataBase64=btoa(binary);
  } else {
    if(body instanceof URLSearchParams) headers['Content-Type']='application/x-www-form-urlencoded';
    payload.data=body==null?null:String(body);
  }
  const response=await fetch(relay,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
    credentials:'omit',cache:'no-store',redirect:'error',signal
  });
  // Diagnostics deliberately exclude query strings, headers and bodies.
  const url=new URL(targetUrl);
  console.info('[OoT Save]',method,url.pathname,response.status);
  return response;
}
