import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { convert } from '../public/convert.mjs';
import { lengths, validate } from '../public/notes.mjs';
import { Save } from '../public/save.mjs';
import { archive } from '../public/zip.mjs';

const base=name=>new Uint8Array(readFileSync(new URL('../public/base/'+name+'.sav',import.meta.url)));
const progress=base('progress'), caption=base('caption');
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
  const notes={flags};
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
  const result=convert({flags},progress,caption);
  const {stats}=result.log;
  assert.equal(stats.goldSkulltula,100);
  assert.equal(stats.treasureBox,179);
  assert.equal(stats.heartPieces,36);
  assert.equal(stats.quests,20);
  assert.equal(stats.songs,12);
  assert.equal(stats.hearts,20);
  assert.deepEqual(new Save(result.progress).serialize(),result.progress);
});
