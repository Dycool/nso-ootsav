import { evidence, families } from './evidence.mjs';
import { Save, hash, REVISION } from './save.mjs';
import { bit, validate } from './notes.mjs';
import { areas, rooms, plots } from './world.mjs';
import { playerFrom } from './live.mjs';
import * as ids from './catalog.mjs';

// Indices from the Ocarina Complete Guide. Never count trap chests,
// alternate age markers, or the Skulltula appearance bit at index 100.
const rewards = {
  4:'Armor_GlassTruth',15:'Weapon_Shield_Mirror',17:'Armor_Adult_Gauntlet_Silver',
  19:'Item_BombBag_Small',28:'Item_Hammer',43:'Weapon_Range_Bow',63:'Item_Arrow_Ice',
  92:'Item_Hookshot',93:'Weapon_Shield_Hylian',106:'Armor_Adult_HeavyBoot',
  114:'Armor_Adult_Gauntlet_Gold',122:'Item_Boomerang',126:'Weapon_Range_SlingShot',
  134:'Weapon_Sword_Kokiri',144:'Armor_Adult_HoverBoot',172:'Item_Longshot'
};
const known = {
  11:rewards[134],12:rewards[126],17:rewards[93],18:rewards[19],19:rewards[122],
  20:rewards[43],21:rewards[92],22:rewards[106],23:rewards[28],24:rewards[172],
  25:rewards[17],26:rewards[4],27:rewards[15],28:rewards[144],29:rewards[114],30:rewards[63],
  31:'Item_Melody_StormSong',32:'Item_Melody_ShadowNocturne',33:'Item_Melody_SunSong',
  34:'Item_Melody_TimeSong',35:'Item_Melody_ZeldaLullaby',36:'Item_Melody_SariaSong',
  37:'Armor_Child_Gauntlet_Goron',39:'Item_DinFire',41:'Item_Arrow_Fire',
  42:'Item_Scale_Silver',46:'Item_Melody_ScarecrowSong',48:'Item_Scale_Gold',
  49:'Item_Ocarina_Fairy',50:'Item_Ocarina_Time'
};
const questItems = {
  Get_StoneOfForest:'Item_Stone_Forest',Get_StoneOfWater:'Item_Stone_Water',Get_StoneOfFire:'Item_Stone_Fire',
  DoorOfTime:'Weapon_Sword_Master',SageOfForest:'Item_Medal_Forest',SageOfFire:'Item_Medal_Fire',
  SageOfWater:'Item_Medal_Water',SageOfSpirit:'Item_Medal_Spirit',SageOfShadow:'Item_Medal_Shadow',
  SubEvent_GetSwordBigGoron:'Weapon_Sword_Biggoron',Get_Epona:'Item_Melody_EponaSong',
  SubEvent_GetStormSong:'Item_Melody_StormSong',SubEvent_GetMelodySun:'Item_Melody_SunSong',
  SubEvent_GetScarecrow:'Item_Melody_ScarecrowSong'
};
const keys = {
  BottomOfTheWell:[8], FireTemple:[27,29,30,33,34,36,37,42], ForestTemple:[44,45,49,50,52],
  GerudoTrainingGround:[59,61,62,66,68,69,71,74,77], InsideGanonCastle:[111],
  ShadowTemple:[141,145,147,150], SpiritTemple:[154,161,162,164,166], WaterTemple:[171,173,174,175]
};

function applyPlayer(save,card,player) {
  const p=playerFrom({...player,messageType:'map_sync_player_info'});
  if (!p || !Object.hasOwn(areas,p.stageId)) throw Error('A live position in a supported area is required. Move outside and retry.');
  const {stageId,playerPos:pos,playerFront:front,isChild}=p;
  const [index,folder,location,min,max]=areas[stageId];
  if (pos.some((v,i)=>v<min[i]||v>max[i]) || stageId.endsWith(isChild?'_Adult':'_Child'))
    throw Error('Position and map disagree. Stand on safe ground and retry.');
  const yaw=Math.atan2(front[0],front[2]);
  save.string('Sequence_CurrentBanc',stageId);
  save.set('System_CurrentBancIndex',index);
  save.set('Sequence_IsChildhood',Number(isChild));
  save.string(0x4A6BDB7D,stageId);
  for(const field of ['PlayerStatus.SavePos','Player_Pos_For_Map',0x8773F02D]) save.vector(field,pos);
  save.float('PlayerStatus.SavePosRadY',yaw);
  save.float('Player_Rot_For_Map',yaw*180/Math.PI+(yaw<0?180:-180));
  card.vector('CaptionData.Pos',pos);
  const subarea=stageId.startsWith('HyruleField_')&&['LakeHylia','LonLonRanch'].includes(p.zoneId);
  card.string('CaptionData.LocationName',subarea?p.zoneId:location);
  card.string(0x0CCCC6CD,folder+'/'+stageId);
}

export function convert(notes, base, caption, { infer = true } = {}) {
  const { flags:f, report:r={} } = validate(notes);
  const save = new Save(base), card = new Save(caption,'caption');
  applyPlayer(save,card,notes.player);
  const log = { revision:REVISION, base:'Longshot kokiri-start', infer, stats:{}, mapped:[], inferred:[], warnings:[],
    retained:'Wallet balance, ammo, equipment slots, local switches and other unobserved values use the starter save. Some quest transitions and doors may not work.' };
  const acquired = new Map(), stats=log.stats;
  const set = (name, value, reason, inferred=false) => {
    save.set(name,value);
    (inferred?log.inferred:log.mapped).push({field:name,value,reason});
  };
  function add(item, why, amount=1, inferred=true) {
    if (!item || (inferred&&!infer) || acquired.has(item)) return;
    acquired.set(item,{why,amount,inferred});
  }
  for (const group of ['goldSkulltula','treasureBox','heartPieces','businessScrub']) {
    stats[group]=0;
    ids[group].forEach((target,i)=>{
      if (target===null || !bit(f[group],i)) return;
      stats[group]++;
      const reason=group+' #'+i;
      if (typeof target==='string') {
        save.keys.add(BigInt(target));
        log.mapped.push({actor:target,reason});
      } else set(target,1,reason);
    });
  }
  for (const [k,v] of [['goldSkulltula','goldSkulltulaCount'],['treasureBox','treasureBoxCount']]) {
    if (Number.isInteger(r[v]) && r[v]!==stats[k])
      log.warnings.push('Play report '+v+' differs from the map. Used the individual map flags.');
  }
  if (stats.goldSkulltula) add('Item_Token_Gold','Gold Skulltulas',stats.goldSkulltula,false);
  if (stats.heartPieces) add('Obj_Heart_Piece','Heart pieces remaining after full hearts',stats.heartPieces%4,false);
  stats.locations=0;
  ids.locations.forEach((name,i)=>{
    if (name && bit(f.location,i)) {set('IsVisitLocation.'+name,1,'Location #'+i);stats.locations++;}
  });
  // The floor history proves a visit, but does not identify locks or switches.
  const floorLocations=[22,22,22,22,22,26,26,26,26,26,24,24,24,25,25,25,25,25,30,30,29,29,
    29,29,31,27,27,27,27,32,32,28,28,28,28,23,23,33,33,33,33,33,33,33];
  if(infer) floorLocations.forEach((location,i)=>{
    const field='IsVisitLocation.'+ids.locations[location];
    if(bit(f.floor,i)&&!save.get(field)) set(field,1,'Dungeon floor #'+i,true);
  });
  // The room and soil fields match the guide's stage/room and actor IDs.
  // Their boolean semantics are inferred, so leave them alone in strict mode.
  for (const [group,fields] of Object.entries({room:rooms,softSoil:plots})) {
    stats[group]=0;
    for (let i=0;i<f[group].length*8;i++) if(bit(f[group],i)&&infer&&fields[i]) {
      set(fields[i],1,group+' #'+i,true);
      stats[group]++;
    }
  }
  if(stats.softSoil) add('Item_MagicBean','Planted beans',0);
  for(const [index,name] of Object.entries({
    192:'KakarikoVillage_LeaveKakariko_Npc_Hylia_Talon_Adult',
    193:'IsMalonAppear_Market',194:'IsMalonAppear_HyruleCastleSecondTime'
  })) if(bit(f.episode,index)) set(name,1,'Guide episode #'+index);
  const quests=[];
  for (const [i,name] of Object.entries(ids.quests)) if (bit(f.episode,i)) {
    quests.push(name);
    set('Step_'+name,hash('Complete'),'Completed quest #'+i);
    add(questItems[name],name);
  }
  stats.quests=quests.length;
  evidence(notes,save,set,add,log);
  if (quests.includes('Defeat_Ganon')) set('IsGameClear',1,'Final quest completed');
  const songs=['EponaSong','FireBolero','ForestMinuet','LightPrelude','SariaSong','ShadowNocturne',
    'SpiritRequiem','StormSong','SunSong','TimeSong','WaterSerenade','ZeldaLullaby'];
  stats.songs=0;
  songs.forEach((name,i)=>{
    if (bit(f.ocarinaScore,i)) {
      acquired.delete('Item_Melody_'+name);
      add('Item_Melody_'+name,'Ocarina score #'+i,1,false);
      stats.songs++;
    }
  });
  if (infer) for (const [i,events] of Object.entries(ids.events)) {
    if (bit(f.episode,i)) for (const event of events)
      set('HavePlayedEvent.'+event,1,'Trajectory of Time unlock #'+i,true);
  }
  for (const [i,name] of Object.entries(ids.dungeon)) if (bit(f.treasureBox,i))
    set(name,1,'Dungeon chest #'+i);
  if (infer) for (const [name,indices] of Object.entries(keys)) {
    const total = indices.filter(i=>bit(f.treasureBox,i)).length;
    if (!total) continue;
    for (const key of ['SmallKeyNum','SmallKeyTotalNum'])
      set('DungeonInfo.'+name+'.'+key,total,'Return keys from opened chests because door state is unknown',true);
  }
  stats.enemies=0;
  const counted=new Set();
  for (const [enemy,n] of Object.entries(r.defeatedEnemies||{})) {
    const field='DefeatedEnemyNum.'+enemy;
    if (!/^Enemy_\w+$/.test(enemy)||!Number.isInteger(n)||n<0||n>0x7fffffff||!ids.enemyFields.has(hash(field))||!save.has(field)) continue;
    counted.add(enemy);
    set(field,n,'Play report');stats.enemies+=n;
  }
  // The guide identifies individual variants. A family total cannot tell us
  // the exact split, so only restore the lower bound for each confirmed type.
  if(infer) families(f,r,counted,set,stats);
  stats.minimumCounters=0;
  if (infer) for (const [i,enemy] of Object.entries(ids.enemies)) {
    if (counted.has(enemy) || !bit(f.defeatedEnemy,i)) continue;
    counted.add(enemy);
    set('DefeatedEnemyNum.'+enemy,1,'At least one defeat in guide entry #'+i,true);
    stats.minimumCounters++;
  }
  log.coverage={reportedDefeats:r.defeatTotal,reportedLocations:r.visitLocationCount,
    reportedQuests:r.questClearCount,
    note:'Family and variant totals can overlap. Only matched counters are restored.'};
  for (const [i,name] of Object.entries(rewards)) if (bit(f.treasureBox,i)) add(name,'Chest #'+i);
  for (const [i,name] of Object.entries(known)) if (bit(f.knowledge,i)) add(name,'Guide knowledge #'+i);
  for (const [k,name] of Object.entries({dins_fire:'Item_DinFire',farores_wind:'Item_FaroreWind',
    nayrus_love:'Item_NayruLove',fire_arrow:'Item_Arrow_Fire',light_arrow:'Item_Arrow_Light',
    ice_arrow:'Item_Arrow_Ice',lens_of_truth:'Armor_GlassTruth'}))
    if (r.usedMagicPower?.[k]>0) add(name,'Magic used: '+k);
  for (const [k,name] of Object.entries({boomerang:'Item_Boomerang',fairy_bow:'Weapon_Range_Bow',
    fairy_slingshot:'Weapon_Range_SlingShot',hookshot:'Item_Hookshot',megaton_hammer:'Item_Hammer'}))
    if (r.usedSpecialItems?.[k]>0) add(name,'Item used: '+k);
  for(const [i,name] of Object.entries({38:'DekuStick',40:'Bottle_BlueFire',43:'Bottle_Letter',
      44:'Bottle_Fish',45:'MagicBean',47:'Bottle_Bug'})) if(bit(f.knowledge,i)) {
    add('Item_'+name,'Guide knowledge #'+i,0);
    if(name.startsWith('Bottle_')) add('Item_Bottle','Bottle contents known');
  }
  if (bit(f.knowledge,54)) add('Item_Melody_EponaSong','Epona');
  if (!notes.player.isChild || bit(f.knowledge,52)) {
    add('Item_Medal_Light','Reached adulthood');
    add('Weapon_Sword_Master','Reached adulthood');
  }
  if (quests.includes('AllSage')) {
    add('Item_Arrow_Light','All sages rescued');
  }
  if (quests.includes('Get_StoneOfFire')) add('Armor_Child_Gauntlet_Goron','Goron Ruby');
  if (quests.includes('Get_StoneOfWater')) add('Item_Scale_Silver','Zora Sapphire');
  if(r.usedItems?.arrow>0) add('Weapon_Range_Bow','Arrow use');
  if (acquired.has('Weapon_Range_Bow')) add('Item_Quiver_Small','Bow');
  if (acquired.has('Weapon_Range_SlingShot')) add('Item_BulletBag_Small','Slingshot');
  if (r.usedItems?.bomb>0) add('Item_BombBag_Small','Bomb use');
  for (const [key,item] of Object.entries({
    deku_stick:'DekuStick',deku_nut:'DekuNut',deku_seed:'DekuSeed',bombchu:'Bombchu',
    milk:'Bottle_Milk',fairy:'Bottle_Fairy',poe:'Bottle_Poe',big_poe:'Bottle_BigPoe',
    red_potion:'Bottle_RedPotion',green_potion:'Bottle_GreenPotion',blue_potion:'Bottle_BluePotion'
  })) if (r.usedItems?.[key]>0) {
    add('Item_'+item,'Previously used '+key,0);
    if (item.startsWith('Bottle_')) add('Item_Bottle','Bottle contents used');
  }
  if (acquired.has('Item_DekuStick')) add('Item_StickBag_Small','Deku stick use');
  if (acquired.has('Item_DekuNut')) add('Item_NutBag_Small','Deku nut use');
  if (quests.includes('Get_StoneOfWater')) {
    add('Item_Bottle_Letter','Zora Sapphire quest');
    add('Item_Bottle','Zora Sapphire quest');
  }
  if (r.usedMagicPowerTotal>0 || acquired.has('Item_DinFire')) {
    add('Item_FairyBless_MP','Magic use');
    if (infer) for (const k of ['MPMax','MP']) set('PlayerStatus.'+k,24,'Basic magic meter',true);
  }
  for (const [item,{why,amount,inferred}] of acquired) {
    set('IsGet.'+item,1,why,inferred);
    const stock='PouchData.'+item+'.StockNum';
    const replaced = ({Item_Hookshot:'Item_Longshot',Item_Ocarina_Fairy:'Item_Ocarina_Time',
      Armor_Adult_Gauntlet_Silver:'Armor_Adult_Gauntlet_Gold',Item_Scale_Silver:'Item_Scale_Gold'})[item];
    if (save.has(stock)) set(stock,acquired.has(replaced)?0:amount,why,inferred);
    if (card.has('CaptionData.Item.'+item)) card.set('CaptionData.Item.'+item,1);
  }
  stats.containers=0;
  if (infer) for (const [i,actor] of Object.entries(ids.containers)) if (bit(f.defeatedEnemy,i)) {
    stats.containers++;
    save.keys.add(BigInt(actor));
    log.inferred.push({actor,reason:'Assumed heart container taken after boss #'+i});
  }
  if (stats.containers) set('IsGet.Obj_Heart_Container',1,'Boss reward',true);
  stats.hearts=3+Math.floor(stats.heartPieces/4)+stats.containers;
  for (const name of ['MaxLife','Life']) {
    set('PlayerStatus.'+name,stats.hearts*4,'Start at full health based on reconstructed hearts',true);
    card.set('CaptionData.'+name,stats.hearts*4);
  }
  stats.items=acquired.size;
  const progress=save.serialize(), preview=card.serialize();
  new Save(progress);
  new Save(preview,'caption');
  return {progress,caption:preview,log};
}
