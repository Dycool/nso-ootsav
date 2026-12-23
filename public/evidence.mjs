import {bit,count} from './notes.mjs';
import {locations,enemies} from './catalog.mjs';
import {hash} from './save.mjs';

// Guide flag -> parent location. Gaps are not markers.
const parents={
  hiddenGrotto:[0,7,7,7,8,8,null,16,9,null,9,null,9,null,null,10,1,1,12,12,13,13,4,14,14,17,17,19,null,8,6,14,5,null,null,null,null,2,9,9,9,9,9,11,11,11,11],
  scarecrow:[13,13,23,26,25,6,32,16,16,16,8,28,28,29,27,15],
  icon:[0,7,7,3,3,3,3,3,3,3,3,2,2,16,1,1,1,1,1,11,11,4,14,14,5,5,17,6,6,10,12,13,15,19,20,27],
  state:[1,1,20,20,17,17,0,0,16,16,22,22,22,22,30,30,11,11,19,19,25,25,25,25,27,27,27,27,27,27,27,27,27,26,26,26,26,26,26,26,26,29,29,29,29,29,29,29,28,28,33,33,32,32]
};
const requirements=[
  [[0,4,12,41,15,19,31,25],'Item_Melody_StormSong'],
  [[20],'Item_Hammer'],[[22],'Item_Hookshot'],[[26,27],'Armor_Adult_Gauntlet_Silver']
];

export function evidence(notes,save,set,add,log) {
  const {flags:f,report:r={},songs={},gossip={}}=notes;
  const details=log.omissions=[];
  const visits=new Set(),icons=new Set(),states=new Set();
  for(const [key,indices] of Object.entries(parents)) {
    let n=0;
    indices.forEach((location,i)=>{
      if(location==null||!bit(f[key],i)) return;
      n++;
      (key==='icon'?icons:key==='state'?states:visits).add(location);
    });
    log.stats[key]=n;
  }
  const recordings=['bonooru','pierre'].filter(k=>Array.isArray(songs[k])&&songs[k].some(x=>x?.fingering>0));
  if(recordings.length) details.push('Custom song timing and notes for '+recordings.join(' and ')+'.');
  if(Object.keys(gossip).length) {
    const total=k=>Array.isArray(gossip[k])?count(gossip[k]):0;
    const stones=total('unlockedTargetStonesFlag'),actors=total('unlockedTargetActorsFlag');
    const hints=total('hintedTargetStonesFlag')+total('hintedTargetActorsFlag');
    if(stones||actors||hints||gossip.points) details.push('Gossip research ('+stones+' stones, '+actors+' targets, '+hints+' hints, '+(gossip.points||0)+' points).');
  }
  if(Number.isFinite(r.playtimeTotal)) {
    const minutes=Math.round(r.playtimeTotal*60);
    details.push('Reported playtime ('+Math.floor(minutes/60)+'h '+minutes%60+'m) is account history. Slot time is unverified.');
  }
  if(!log.infer) return;
  // A marker can appear remotely. Require independent map evidence too.
  for(const i of icons) if(states.has(i)) visits.add(i);
  for(const i of visits) {
    const field='IsVisitLocation.'+locations[i];
    if(!save.get(field)) set(field,1,'Guide activity in '+locations[i],true);
  }
  for(const [indices,item] of requirements)
    if(indices.some(i=>bit(f.hiddenGrotto,i))) add(item,'Grotto access requirement');
  if(log.stats.scarecrow||recordings.includes('pierre')) add('Item_Melody_ScarecrowSong','Scarecrow song evidence');
  // Guide milestone order matches these challenge transitions. A completed
  // quest always wins. Skip branches with no unique next step.
  for(const [name,steps] of Object.entries({
    Goto_HyruleCastle:[[7,'Step01'],[8,'Step02']],
    SubEvent_GetScarecrow:[[148,'MeetPierre'],[149,'MeetBonooru'],[150,'IntoThePast'],[151,'PlayScarecrowSong'],[152,'IntoTheFuture']],
    SubEvent_GetMelodySun:[[191,'GetMelodySun']],
    Get_StoneOfWater:[[42,'Step01'],[43,'Step02'],[44,'Step03'],[179,'Step03_Impa']]
  })) {
    const field='Step_'+name;
    if(save.get(field)===hash('Complete')) continue;
    if(name==='Goto_HyruleCastle'&&[9,10,11,12,13].some(i=>bit(f.episode,i))) continue;
    if(name==='Get_StoneOfWater'&&Array.from({length:12},(_,i)=>45+i).some(i=>bit(f.episode,i))) continue;
    const last=steps.filter(([i])=>bit(f.episode,i)).at(-1);
    if(last) set(field,hash(last[1]),'Guide milestone #'+last[0],true);
  }
}

// Report totals are per family. Split only among guide-confirmed variants.
export function families(f,report,counted,set,stats) {
  stats.familyDefeats=0;
  stats.estimatedFamilies=[];
  for(const family of ['Bubble','Gohma','IronKnuckle','Scrub','Tektite']) {
    const key='Enemy_'+family,n=report.defeatedEnemies?.[key];
    if(!Number.isInteger(n)||n<=0||n>0x7fffffff) continue;
    const variants=[...new Set(Object.entries(enemies).filter(([i,x])=>
      x.startsWith(key+'_')&&bit(f.defeatedEnemy,i)).map(([,x])=>x))];
    if(!variants.length||variants.some(x=>counted.has(x))||n<variants.length) continue;
    variants.forEach((x,i)=>{
      set('DefeatedEnemyNum.'+x,Math.floor(n/variants.length)+Number(i<n%variants.length),
        'Guide variants of '+family,true);
      counted.add(x);
    });
    stats.familyDefeats+=n;
    if(variants.length>1) stats.estimatedFamilies.push(family);
  }
}
