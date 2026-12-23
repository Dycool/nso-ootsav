import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectPlayer } from '../public/live.mjs';
import { forget } from '../public/auth.mjs';
import { api } from '../worker.mjs';
import { begin, complete } from '../public/oauth.mjs';
import { lengths, pages } from '../public/notes.mjs';

const post=(path,input,origin='https://local.test')=>api(new Request('https://local.test/api/'+path,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(input)
}));

test('only accepts the current Nintendo authorization and same-origin requests',async()=>{
  const pending=await begin();
  const url=new URL(pending.url);
  const redirect=url.searchParams.get('redirect_uri')+'#session_token_code=sample&state=';
  assert.throws(()=>complete(redirect+'old',pending));
  assert.deepEqual(complete(redirect+pending.state,pending),{code:'sample',verifier:pending.verifier});
  assert.equal((await post('extract',{},'https://elsewhere.test')).status,403);
  assert.equal((await post('extract',{})).status,401);
});

const chunk='static/chunks/7201-abc.js';
const source=['sendMapSyncStartAction','sendAckAction','sendMapSyncEndAction'].map((name,i)=>
  'createServerReference)("a'+i+'",b,"'+name+'")').join(';');
const open={messageType:'open'};
const ack={messageType:'map_sync_start_ack',gameSessionId:'game',needsAck:true,messageRequestId:'ack'};
const player={isStopped:false,messageType:'map_sync_player_info',stageId:'Market_Child',zoneId:'Default',playerPos:[1,100,2],playerFront:[0,0,-1],isChild:true};
const events=rows=>new Response(rows.map(m=>'data: '+JSON.stringify(m)+'\r\n\r\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
test('a live position requires a current game, matching title and stable flags',async()=>{
  const read=rows=>detectPlayer(async path=>path.includes('/sse?')?events(rows):
    new Response(path.includes(chunk)?source:'1:{"isSuccess":true}'),chunk,{flags:{room:[0]}});
  for(const rows of [[open],[open,ack],[open,player],[open,ack,{...player,gameId:1}],
      [open,ack,{...player,stageId:'LoadSaveData'}],[open,ack,{...player,playerPos:null}],[open,ack,{...player,isStopped:null}],
      [open,ack,{messageType:'disconnected'},player]]) await assert.rejects(read(rows),/No active player/);
  await assert.rejects(read([open,ack,{messageType:'update_save_data_flags',flags:{room:[1]}},player]),/save changed/);
  await assert.rejects(read([open,ack,{...player,gameSessionId:'other'}]),/session changed/);
});

function guide() {
  const refs={};
  let body='f1:["'+chunk+'"]\n';
  for (const [k,n] of Object.entries(lengths)) {
    const id=Object.keys(refs).length.toString(16);
    refs[k]='$'+id;
    body+=id+':o'+n.toString(16)+','+String.fromCharCode(255)+'\0'.repeat(n-1);
  }
  return Buffer.from(body+'a0:'+JSON.stringify(refs)+'\n','latin1');
}

for (const hosted of [false,true]) test((hosted?'Pages relay':'Local API')+' signs in and reads every menu with synthetic responses',async t=>{
  if (hosted) {
    globalThis.location=new URL('https://dycool.github.io/nso-ootsav/');
    t.after(()=>{delete globalThis.location;});
  }
  let requests=0,launchId,closed=false;
  const json=Response.json.bind(Response);
  const flight=data=>new Response(data,{headers:{'Content-Type':'text/x-component'}});
  const sync=[],remember=[],actions=[],seen=[],attest=[];
  t.mock.method(globalThis,'fetch',async (url,{headers,body,credentials})=>{
    if (hosted) {
      const request=new URL(url);
      assert.equal(request.origin,'https://nso-worker-backend.diogoenes0.workers.dev');
      requests++;
      const service='https://api.lp1.87abc152.srv.nintendo.net';
      const root='/api/nso/service/session/';
      if (request.pathname==='/api/nso/proxy') {
        const payload=JSON.parse(body);
        url=payload.targetUrl;
        assert.notEqual(new URL(url).origin,service);
        headers=payload.headers;
        body=payload.data;
        if(url.includes('/v4/')) assert.equal(payload.dataBase64,'YWJj');
        if(url.endsWith('/session_token')) assert.match(body,/session_token_code=example/);
      } else {
        assert.equal(credentials,'include');
        if (request.pathname===root+'create') {
          const session=JSON.parse(body);
          assert.equal(session.token,'example-game-token');
          assert.equal(session.serviceId,'5935781783175168');
          launchId=session.launchId;
          return json({sessionId:launchId,webviewUrl:request.origin+'/api/nso/webview/'+launchId+'/proxy?url='+encodeURIComponent(service+'/title-select?lang=en')});
        }
        if(request.pathname.startsWith('/api/nso/remember/')) {
          const action=request.pathname.split('/').pop();
          remember.push(action);
          assert.deepEqual(JSON.parse(body),action==='save'?{sessionToken:'private'}:{});
          return json(action==='resume'?{idToken:'id',accessToken:'account'}:{success:true,expiresAt:12345});
        }
        assert.ok(launchId);
        if (request.pathname===root+launchId+'/close') {closed=true;return json({success:true});}
        if (['/oot','/continuous-connection/','/_next/'].some(x=>request.pathname.startsWith(x))) url=service+request.pathname+request.search;
        else {
          assert.ok(['/api/nso/webview/'+launchId+'/proxy','/api/nso/webview-static/5935781783175168'].includes(request.pathname));
          url=request.searchParams.get('url');
        }
      }
    }
    const {pathname:p,hostname}=new URL(url);
    if(p.endsWith('/session_token')) return json({session_token:'private'});
    if(p.endsWith('/api/token')) return json({access_token:'account',id_token:'id'});
    if(p.endsWith('/users/me')) return json({id:'player',language:'en-GB',country:'GB',birthday:'2000-01-01'});
    if(p==='/api/oauth/token') return json({access_token:'client'});
    if(p.endsWith('/config')) return json({nso_version:'3.5.0'});
    if(p.endsWith('/f')) {
      attest.push(JSON.parse(body));
      return json({f:'example',request_id:'sample',timestamp:123});
    }
    if(p.endsWith('/encrypt-request')) {
      const encrypted=JSON.parse(body);
      if (encrypted.token) assert.equal(JSON.parse(encrypted.data).parameter.id,5935781783175168);
      return json({data:'YWJj'});
    }
    if(p.endsWith('/Login')) return json({status:0,result:{webApiServerCredential:{accessToken:'coral'},user:{id:123}}});
    if(p.endsWith('/GetWebServiceToken')) return json({status:0,result:{accessToken:'example-game-token'}});
    assert.equal(hostname,'api.lp1.87abc152.srv.nintendo.net');
    if(p==='/') {
      assert.equal(headers['X-GameWebToken'],'example-game-token');
      if (hosted) return new Response('');
      return new Response(null,{status:302,headers:{'Set-Cookie':'a5_token=fake; HttpOnly'}});
    }
    if (!hosted) assert.match(headers.Cookie,/a5_token=fake/);
    else assert.equal(headers['X-GameWebToken'],undefined);
    if(p==='/title-select'&&!body) return new Response('/_next/static/chunks/app/title-select/page-123abc.js');
    if(p==='/_next/'+chunk) return new Response(source);
    if(p==='/continuous-connection/sse') {
      assert.equal(new URL(url).searchParams.get('gameId'),'2');
      return events([open,ack,player]);
    }
    if(p==='/oot/complete-guide'&&body) {
      sync.push([headers['Next-Action'],JSON.parse(body)]);
      return flight('1:{"isSuccess":true}');
    }
    if(p.startsWith('/_next/')) return new Response([
      'createServerReference)("abc",b,"existsNplnUserInA5TokenAction")',
      'createServerReference)("def",b,"resolveRedirectPathByTitleAction")'
    ].join(';'));
    if(p==='/title-select') {
      actions.push([headers['Next-Action'],JSON.parse(body)]);
      return flight('1:{"isSuccess":true}');
    }
    assert.equal(headers.RSC,'1');
    seen.push(p);
    if(p==='/oot/complete-guide') return flight(guide());
    if(p==='/oot/profile') return flight('1:{"playtimeTotal":10,"defeatedEnemies":{},"token":"secret"}');
    if(p==='/oot/play-report') return flight('1:{"userAllAreaPlayReport":{"playtimeTotal":9}}');
    return flight('1:{}');
  });
  const reply=await post('login',{code:'example',verifier:'a'.repeat(48)});
  const session=await reply.json();
  assert.deepEqual(session,{token:'example-game-token',language:'en-GB',country:'GB',version:'3.5.0'});
  assert.deepEqual(attest.map(x=>x.hash_method),['1','2']);
  assert.equal(attest[1].coral_user_id,'123');
  const result=await post('extract',session);
  const notes=await result.json();
  assert.equal(result.status,200,notes.error);
  assert.equal(result.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(actions,[['abc',[]],['def',[{title:'2',redirectPath:'/oot'}]]]);
  assert.deepEqual(seen,['/oot',...pages.map(p=>'/oot/'+p)]);
  assert.equal(seen.length,12);
  if (hosted) {assert.ok(requests>20);assert.ok(closed);}
  assert.equal(notes.player.stageId,'Market_Child');
  const porter=sync[0][1][1];
  assert.deepEqual(sync,[['a0',['2',porter,'complete-guide']],['a1',['ack']],['a2',['2',porter,'game']]]);
  if(hosted) {
    assert.deepEqual(remember,[]);
    const saved=await (await post('login',{code:'example',verifier:'a'.repeat(48),remember:true})).json();
    assert.deepEqual(saved,{...session,expiresAt:12345});
    assert.deepEqual(await (await post('login',{resume:true})).json(),session);
    await forget();
    assert.deepEqual(remember,['save','resume','forget']);
  }
  assert.equal(notes.flags.goldSkulltula[0],255);
  assert.deepEqual(notes.report,{playtimeTotal:10,defeatedEnemies:{}});
});
