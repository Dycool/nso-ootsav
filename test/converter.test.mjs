import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { convert } from '../public/convert.mjs';
import { lengths, validate } from '../public/notes.mjs';
import { Save } from '../public/save.mjs';
import { archive } from '../public/zip.mjs';

const base=name=>new Uint8Array(readFileSync(new URL('../public/base/'+name+'.sav',import.meta.url)));
const progress=base('progress'), caption=base('caption');
const player={stageId:'Market_Child',zoneId:'Default',playerPos:[-1.74,102.117195,64],playerFront:[0,0,-1],isChild:true};
const blank=()=>Object.fromEntries(Object.entries(lengths).map(([k,n])=>[k,Array(n).fill(0)]));

test('both starter files round-trip byte for byte and reject damaged data',()=>{
  for (const [kind,bytes] of Object.entries({progress,caption})) {
    assert.deepEqual(new Save(bytes,kind).serialize(),bytes);
    const bad=bytes.slice(); bad[4]^=1;
    assert.throws(()=>new Save(bad,kind),/revision/);
  }
  assert.throws(()=>new Save(caption));
  assert.throws(()=>new Save(progress.slice(0,-1)));
});

test('rejects empty or incomplete progress',()=>{
  const flags=blank();
  assert.throws(()=>validate({flags}),/synced/);
  flags.location[0]=1;
  flags.room.pop();
  assert.throws(()=>validate({flags}),/room/);
});

test('guide counts exclude appearance bits and traps, and inference is optional',async()=>{
  const flags=blank();
  flags.location[0]=1;
  flags.treasureBox[11]=8;
  flags.goldSkulltula[12]=16;
  flags.goldSkulltula[0]=1;
  flags.defeatedEnemy[11]=1;
  flags.heartPieces[0]=31;
  const notes={flags,player};
  const full=convert(notes,progress,caption);
  const strict=convert(notes,progress,caption,{infer:false});
  assert.equal(full.log.stats.treasureBox,0);
  assert.equal(full.log.stats.goldSkulltula,1);
  assert.equal(full.log.stats.hearts,5);
  assert.equal(strict.log.stats.hearts,4);
  assert.equal(new Save(full.progress).get('PlayerStatus.MaxLife'),20);
  assert.equal(new Save(full.caption,'caption').get('CaptionData.MaxLife'),20);
  assert.deepEqual(progress,base('progress'));
  assert.equal(new DataView(await archive(full,notes).arrayBuffer()).getUint32(0,true),0x04034b50);
});

test('all mapped flags serialize together, including sorted actor keys',()=>{
  const flags=blank();
  for (const arr of Object.values(flags)) arr.fill(255);
  const result=convert({flags,player},progress,caption);
  const {stats}=result.log;
  assert.equal(stats.goldSkulltula,100);
  assert.equal(stats.treasureBox,179);
  assert.equal(stats.heartPieces,36);
  assert.equal(stats.room,275);
  assert.equal(stats.softSoil,10);
  assert.equal(stats.quests,20);
  assert.equal(stats.songs,12);
  assert.equal(stats.hearts,20);
  assert.deepEqual(new Save(result.progress).serialize(),result.progress);
});

test('live position updates both files and archive contains only one slot',async()=>{
  const flags=blank();
  flags.location[0]=1;
  flags.softSoil[0]=1;
  flags.room[0]=1;
  assert.throws(()=>convert({flags},progress,caption),/live position/);
  assert.throws(()=>convert({flags,player:{...player,isChild:false}},progress,caption),/disagree/);
  const result=convert({flags,player},progress,caption);
  assert.equal(result.log.stats.room,1);
  assert.equal(result.log.stats.softSoil,1);
  const save=new Save(result.progress),card=new Save(result.caption,'caption');
  assert.equal(save.get('System_CurrentBancIndex'),23);
  assert.equal(save.get('Sequence_IsChildhood'),1);
  for(const [file,key] of [[save,'PlayerStatus.SavePos'],[save,'Player_Pos_For_Map'],[save,0x8773F02D],[card,'CaptionData.Pos']])
    assert.deepEqual([0,4,8].map(i=>file.view.getFloat32(file.get(key)+i,true)),player.playerPos.map(Math.fround));
  const zip=Buffer.from(await archive(result).arrayBuffer());
  assert.equal(zip.readUInt16LE(zip.length-12),2);
  let offset=0;
  for(const key of ['progress','caption']) {
    const end=offset+30+zip.readUInt16LE(offset+26);
    assert.equal(zip.toString('utf8',offset+30,end),'slot_00/'+key+'.sav');
    offset=end+zip.readUInt32LE(offset+18);
    assert.ok(zip.subarray(end,offset).equals(result[key]));
  }
  assert.equal(zip.readUInt32LE(offset),0x02014b50);
});

test('guide evidence and enemy families are optional and preserve completed quests',()=>{
  const flags=blank();
  flags.location[0]=1;
  for(const [key,i] of [['hiddenGrotto',4],['scarecrow',7],['episode',149],['defeatedEnemy',16],['defeatedEnemy',17]]) flags[key][i>>3]|=1<<(i%8);
  const notes={flags,player,report:{playtimeTotal:1.25,defeatedEnemies:{Enemy_Tektite:5}},
    songs:{bonooru:[{fingering:2}]},gossip:{unlockedTargetStonesFlag:[3]}};
  const full=convert(notes,progress,caption),save=new Save(full.progress);
  assert.equal(save.get('DefeatedEnemyNum.Enemy_Tektite_Red')+save.get('DefeatedEnemyNum.Enemy_Tektite_Blue'),5);
  assert.equal(save.get('IsGet.Item_Melody_StormSong'),1);
  assert.equal(save.get('IsVisitLocation.LakeHylia'),1);
  assert.match(full.log.omissions.join(' '),/bonooru.*2 stones.*1h 15m/);
  const strict=new Save(convert(notes,progress,caption,{infer:false}).progress);
  assert.equal(strict.get('DefeatedEnemyNum.Enemy_Tektite_Red'),0);
  flags.episode[19]|=2;
  const done=convert(notes,progress,caption);
  assert.equal(done.log.inferred.some(x=>x.field==='Step_SubEvent_GetScarecrow'),false);
});
