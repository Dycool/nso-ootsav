// Same Complete Guide handshake as the Ocarina map. An open stream and
// map_sync_start_ack can both occur before the console sends a position.
const router=encodeURIComponent(JSON.stringify(['',{children:['oot',{children:['complete-guide',
  {children:['__PAGE__',{},null,null]},null,null]},null,null,true]},null,null,true]));
const offline='No active player detected. Open Ocarina of Time on your Switch 2, load your save with Zelda Notes connected, then retry.';
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);

export function playerFrom(message) {
  const {messageType,stageId,zoneId,playerPos,playerFront,isChild,gameId}=message;
  if (messageType!=='map_sync_player_info'||(gameId!=null&&String(gameId)!=='2')||
      !stageId||stageId==='LoadSaveData'||typeof stageId!=='string'||zoneId==null||
      typeof isChild!=='boolean'||!vector(playerPos)||!vector(playerFront)||
      Math.hypot(playerFront[0],playerFront[2])<0.00001) return null;
  return {stageId,zoneId:String(zoneId),playerPos,playerFront,isChild};
}

async function* messages(stream) {
  const reader=stream.getReader(), decoder=new TextDecoder();
  let buffer='';
  try {
    while (true) {
      const {value,done}=await reader.read();
      if(done) return;
      buffer+=decoder.decode(value,{stream:true});
      if(buffer.length>1048576) throw Error('Unexpected map stream size.');
      let boundary;
      while ((boundary=/\r?\n\r?\n/.exec(buffer))) {
        const block=buffer.slice(0,boundary.index);
        buffer=buffer.slice(boundary.index+boundary[0].length);
        const data=block.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');
        if (data) yield JSON.parse(data);
      }
    }
  } finally { void reader.cancel().catch(()=>{}); }
}

export async function detectPlayer(get,guide,notes) {
  const chunk=guide.match(/static\/chunks\/7201-[a-f0-9]+\.js/)?.[0];
  if (!chunk) throw Error('The Complete Guide map module could not be identified. No save created.');
  const source=await (await get('/_next/'+chunk)).text();
  const ids=new Map();
  for (const match of source.matchAll(/createServerReference\)\("([a-f0-9]+)",[^)]{1,160}?"(sendMapSyncStartAction|sendAckAction|sendMapSyncEndAction)"\)/g))
    ids.set(match[2],match[1]);
  if(ids.size!==3) throw Error('The Zelda Notes map protocol has changed. No save created.');
  const porter=crypto.randomUUID().slice(0,5);
  async function send(action,args) {
    const response=await get('/oot/complete-guide',{
      'Next-Action':ids.get(action),'Next-Router-State-Tree':router,
      Accept:'text/x-component','Content-Type':'text/plain;charset=UTF-8'
    },JSON.stringify(args));
    if(!response.ok||!(await response.text()).includes('"isSuccess":true'))
      throw Error('Zelda Notes could not synchronize the map. Retry while playing.');
  }
  let game,started=false;
  try {
    const response=await get('/continuous-connection/sse?gameId=2&porterSessionId='+porter,{Accept:'text/event-stream'});
    if (!response.ok||!response.body||!response.headers.get('content-type')?.includes('text/event-stream'))
      throw Error('Zelda Notes map stream unavailable. Reconnect and try again.');
    for await(const message of messages(response.body)) {
      if(message.gameId!=null && String(message.gameId)!=='2') continue;
      if(message.porterSessionId!=null && message.porterSessionId!==porter) continue;
      if(message.needsAck&&message.messageRequestId) await send('sendAckAction',[message.messageRequestId]);
      if(message.messageType==='open') {
        if(started) throw Error(offline);
        if(message.gameSessionId) await send('sendMapSyncEndAction',['2',porter,message.gameSessionId]);
        await send('sendMapSyncStartAction',['2',porter,'complete-guide']);
        started=true;
        continue;
      }
      if(!started) continue;
      if(message.gameSessionId) {
        if(game&&game!==message.gameSessionId) throw Error('Game session changed. Retry extraction.');
        game=message.gameSessionId;
      }
      if(message.messageType==='disconnected') break;
      if(message.messageType==='update_save_data_flags') {
        for(const [key,bytes] of Object.entries(message.flags||{})) {
          if(!Object.hasOwn(notes.flags,key)) continue;
          // Match the guide's zero-padding and truncation of each byte vector.
          const values=new Uint8Array(notes.flags[key].length);
          values.set(Object.values(bytes).slice(0,values.length));
          if(values.some((v,i)=>v!==notes.flags[key][i]))
            throw Error('Your save changed during extraction. Pause in a safe area and retry.');
        }
      }
      const player=playerFrom(message);
      if(player&&game&&typeof message.isStopped==='boolean') return player;
    }
  } catch(e) {
    if(!['TimeoutError','AbortError'].includes(e.name)) throw e;
  } finally {
    if(started&&game) await send('sendMapSyncEndAction',['2',porter,game]).catch(()=>{});
  }
  throw Error(offline);
}
