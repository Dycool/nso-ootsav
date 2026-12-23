import { begin,complete } from './oauth.mjs';
import { bit, count } from './notes.mjs';
import { convert } from './convert.mjs';
import { archive } from './zip.mjs';

const $=id=>document.getElementById(id);
const hosted=location.origin==='https://dycool.github.io';

let session, pending, notes, result, templates, busy=false;
function status(message='',error=false) {
  $('status').hidden=!message;
  $('status').classList.toggle('error',error);
  $('status').textContent=message;
}
function show(id) {
  for (const section of document.querySelectorAll('section')) section.hidden=section.id!==id;
  $('controls').hidden=!session;
  $('saved').hidden=!hasSaved();
  $('begin').textContent=hasSaved()?'Sign in with another account':'Sign In';
  document.body.classList.toggle('compact',id!=='landing');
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
  if (hosted) {
    const {login}=await import('./auth.mjs');
    const {extract}=await import('./extract.mjs');
    try { return await (path==='login'?login(body):extract(body)); }
    catch (error) {
      if (path==='extract' && [401,403].includes(error.status)) {
        session=null; reset();
      }
      throw error;
    }
  }
  const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error'});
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
const marker='ootsav.rememberUntil';
let usingSaved=false;
function hasSaved() {
  try {return hosted&&Number(localStorage.getItem(marker))>Date.now();}
  catch {return false;}
}
function clearMarker() {
  try {localStorage.removeItem(marker);} catch {}
  usingSaved=false;
}
async function forgetSaved() {
  const {forget}=await import('./auth.mjs');
  await forget();
  clearMarker();
}
$('rememberBox').hidden=!hosted;
$('forget').onclick=()=>run('Removing saved sign-in...',async()=>{
  await forgetSaved();
  reset();
});
$('resume').onclick=()=>run('Signing in with Nintendo...',async()=>{
  if(!hasSaved()) return reset();
  try {
    session=await api('login',{resume:true});
    usingSaved=true;
    show('ready');
  } catch(e) {
    if(e.status!==401) throw e;
    clearMarker();
    reset();
    throw Error('Saved sign-in expired or cookies are blocked. Sign in again.');
  }
});
$('begin').onclick=()=>show('login');
$('consent').onchange=()=>{
  $('open').disabled=!$('consent').checked;
  if (!$('consent').checked) { pending=null;$('paste').disabled=true;$('link').value=''; }
};
$('open').onclick=()=>{
  const popup=window.open('about:blank','_blank');
  run('Opening Nintendo Account…',async()=>{
    if (!popup) throw new Error('Allow pop-ups to open Nintendo sign-in.');
    popup.opener=null;
    pending=await begin();
    popup.location.replace(pending.url);
    $('paste').disabled=false;
    status();
  });
};
function signIn() {
  if (!$('consent').checked || busy) return;
  run('Signing in to Nintendo Switch Online…',async()=>{
    const input=complete($('link').value,pending);
    $('link').value=''; pending=null;
    $('paste').disabled=true;
    const remember=$('remember').checked&&hosted;
    session=await api('login',{...input,remember});
    usingSaved=remember&&!!session.expiresAt;
    let stored=false;
    if(usingSaved) {
      try {localStorage.setItem(marker,String(session.expiresAt));stored=true;} catch {}
    }
    show('ready');
    if(remember&&!stored) status('Signed in, but this browser could not remember your account.',true);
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
  pending=null;notes=null;result=null;$('remember').checked=false;
  $('consent').checked=false;$('open').disabled=true;$('link').value='';$('paste').disabled=true;
  show(session?'ready':'landing');
}
$('logout').onclick=()=>run('Signing out...',async()=>{
  session=null;
  try { if(usingSaved) await forgetSaved(); }
  catch {throw Error('Signed out here, but the saved login could not be removed. Retry Forget saved sign-in.');}
  finally {reset();}
});
reset();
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
  const f=notes.flags;
  const missing=[
    'Current health, magic, rupees, ammo, bottle contents and equipped slots are unavailable. Health starts full.',
    'Door locks, switches, partial quests and exact spawn conditions may differ. Use a separate profile.',
    infer?'Equipment, keys, room visits, planted beans and '+s.containers+' boss heart containers are inferred.':'Inferred equipment, keys, visits and boss rewards are excluded.',
    'Photos, mini-games and app statistics are omitted.',
    ...result.log.omissions,...warnings
  ];
  if(bit(f.location,21)) missing.push('Enemy Museum visit.');
  if(infer&&bit(f.room,275)) missing.push("Room 27 in Ganon's Castle.");
  for(const [key,label] of [['floor','Dungeon floors'],['hiddenGrotto','Hidden grottos'],['scarecrow','Scarecrow spots'],['state','World states'],['icon','Map icons']]) {
    const n=s[key]??count(f[key]);
    if(n) missing.push(label+' not copied individually ('+n+').');
  }
  if(s.estimatedFamilies?.length) missing.push('Estimated enemy variant counts for '+s.estimatedFamilies.join(', ')+'.');
  if(!notes.report) missing.push('Enemy totals were unavailable.');
  else if(s.minimumCounters||notes.report.defeatTotal!==s.enemies) missing.push('Exact defeat counts are unavailable for some enemies.');
  if(notes.missingPages?.length) missing.push('Unavailable menus: '+notes.missingPages.join(', '));
  $('detail').replaceChildren(...missing.map(text=>{
    const li=document.createElement('li');li.textContent=text;return li;
  }));
}
$('infer').onchange=render;
$('extract').onclick=()=>run('Reading Zelda Notes and checking for a live player…',async()=>prepare(await api('extract',session)));
$('download').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(archive(result));
  link.download='Ocarina-of-Time-save.zip';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
