import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { api } from './worker.mjs';

const port=Number(process.env.PORT||4173);
const types={html:'text/html; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css',svg:'image/svg+xml',sav:'application/octet-stream'};
createServer(async (req,res)=>{
  try {
    if (!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)) throw Error();
    const url=new URL(req.url,'http://'+req.headers.host);
    if (url.pathname.startsWith('/api/')) {
      const chunks=[];let size=0;
      for await (const chunk of req) {
        size+=chunk.length;
        if(size>16384) {res.writeHead(413).end();return;}
        chunks.push(chunk);
      }
      const result=await api(new Request(url,{method:req.method,headers:req.headers,
        body:req.method==='POST'?Buffer.concat(chunks):undefined}));
      res.writeHead(result.status,Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));return;
    }
    const path=url.pathname==='/'?'/index.html':url.pathname;
    if (!/^\/(base\/)?[a-z0-9-]+\.(mjs|css|html|svg|sav)$/.test(path)) throw Error();
    const bytes=await readFile(new URL('./public'+path,import.meta.url));
    res.writeHead(200,{'Content-Type':types[path.split('.').pop()],'X-Content-Type-Options':'nosniff'});
    res.end(bytes);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port,'127.0.0.1',()=>console.log('Open http://127.0.0.1:'+port));
