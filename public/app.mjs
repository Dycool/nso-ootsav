import { begin,complete } from './oauth.mjs';
import { convert } from './convert.mjs';
import { archive } from './zip.mjs';

const $=id=>document.getElementById(id);
const hosted=location.origin==='https://dycool.github.io';
const apiRoot=hosted?'https://nso-worker-backend.diogoenes0.workers.dev/api/nso/ootsav/':'/api/';
let session, pending, notes, result, templates, busy=false;
function status(message='',error=false) {
  $('status').hidden=!message;
  $('status').classList.toggle('error',error);
  $('status').textContent=message;
}
function show(id) {
  for (const section of document.querySelectorAll('section')) section.hidden=section.id!==id;
  $('logout').hidden=!session;
  document.body.classList.toggle('compact',['result','login'].includes(id));
  status();
}
async function run(message,action) {
  if (busy) return;
  busy=true;
  const controls=[...document.querySelectorAll('article button,article input,#logout')].filter(e=>!e.disabled);
  for (const c of controls) c.disabled=true;
  status(message);
  try { await action(); }
  catch(e) {status(e instanceof SyntaxError?'The data could not be read. Try signing in again.':e.message,true);}
  finally {
    busy=false;
    for (const c of controls) c.disabled=false;
    $('open').disabled=!$('consent').checked;
  }
}
async function api(path,body) {
  const response=await fetch(apiRoot+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error'});
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Sign-in needs the OoT Save server.');
  const value=await response.json();
  if (!response.ok) {
    if (path==='extract' && [401,403].includes(response.status)) {
      session=null; reset();
      throw new Error('Zelda Notes access expired or was denied. Sign in again.');
    }
    throw new Error(value.error || 'Could not load Zelda Notes.');
  }
  return value;
}
$('begin').onclick=()=>run('Checking the sign-in service…',async()=>{
  if (hosted) {
    try {
      const response=await fetch(apiRoot+'health',{cache:'no-store',credentials:'omit',redirect:'error'});
      if (!response.ok || (await response.json()).service!=='ootsav') throw Error();
    } catch {
      throw new Error('The OoT Save service is unavailable. Try again later or run node server.mjs from the repository.');
    }
  }
  show('login');
});
$('consent').onchange=()=>{
  $('open').disabled=!$('consent').checked;
  if (!$('consent').checked) { pending=null;$('paste').hidden=true;$('link').value=''; }
};
$('open').onclick=()=>{
  const popup=window.open('about:blank','_blank');
  run('Opening Nintendo Account…',async()=>{
    if (!popup) throw new Error('Allow pop-ups to open Nintendo sign-in.');
    popup.opener=null;
    pending=await begin();
    popup.location.replace(pending.url);
    $('paste').hidden=false;
    status();
  });
};
function signIn() {
  if (!$('consent').checked || busy) return;
  run('Signing in to Nintendo Switch Online…',async()=>{
    const input=complete($('link').value,pending);
    $('link').value=''; pending=null;
    $('paste').hidden=true;
    session=await api('login',input);
    show('ready');
  });
}
$('link').oninput=()=>{if ($('link').value.includes('session_token_code=')) signIn();};
$('link').onchange=()=>{if ($('link').value) signIn();};
$('clipboard').onclick=async()=>{
  try { $('link').value=await navigator.clipboard.readText();signIn(); }
  catch { status('Paste the link directly into the field.',true); }
};
$('help').onclick=()=>$('guide').showModal();
function reset() {
  pending=null;notes=null;result=null;
  $('consent').checked=false;$('open').disabled=true;$('link').value='';$('paste').hidden=true;
  show(session?'ready':'landing');
}
$('logout').onclick=()=>{session=null;reset();};
for(const button of document.querySelectorAll('.back')) button.onclick=reset;
async function prepare(value) {
  if(!templates) templates=await Promise.all(['progress','caption'].map(async name=>{
    const response=await fetch('base/'+name+'.sav');
    if(!response.ok) throw new Error('Unable to load the Longshot starter slot.');
    return response.arrayBuffer();
  }));
  notes=value; render(); show('result');
}
function render() {
  const infer=$('infer').checked;
  result=convert(notes,...templates,{infer});
  const {stats:s,warnings}=result.log;
  $('stats').replaceChildren();
  for (const [label,total] of [['Skulltulas',s.goldSkulltula],['Chests',s.treasureBox],['Heart pieces',s.heartPieces],['Quests',s.quests],['Songs',s.songs],['Hearts',s.hearts]]) {
    const cell=document.createElement('div'),num=document.createElement('strong');
    num.textContent=total;cell.append(num,label);$('stats').append(cell);
  }
  $('summary').textContent='Your reconstructed save is ready.';
  $('detail').textContent=[
    'Starts as child Link in Kokiri Forest. Use a separate profile. Current supplies and world events may differ.',
    infer?'Includes '+s.containers+' assumed boss heart containers.':'Boss rewards and inferred equipment are excluded.',
    ...warnings,...(notes.report?[]:['Play report missing. Enemy counts are unavailable.']),
    ...(notes.missingPages?.length?['Some menus were unavailable. See notes.json.']:[])
  ].join(' ');
}
$('infer').onchange=render;
$('extract').onclick=()=>run('Reading the Complete Guide, reports and adventure records…',async()=>prepare(await api('extract',session)));
$('download').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(archive(result,notes));
  link.download='Ocarina-of-Time-save.zip';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
