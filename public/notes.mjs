// Ocarina of Time Next.js Flight responses. Only read data rows and byte vectors.
// Never run scripts or forward URLs, cookies, or request data.
export const pages = ['complete-guide','profile','play-report','trajectory-of-time','gossip-research',
  'ocarina','daily-report','pandemonium','quiz','amiibo','album'];
export const lengths = {
  location:5, room:35, hiddenGrotto:6, softSoil:2, episode:30, defeatedEnemy:17, businessScrub:3,
  goldSkulltula:13, heartPieces:5, treasureBox:24, ocarinaScore:2, scarecrow:2, icon:5,
  knowledge:7, state:7, floor:6
};
export const bit = (bytes, i) => !!(bytes?.[i >> 3] & (1 << (i & 7)));
export const count = bytes => (bytes || []).reduce((n,b) => n + b.toString(2).replaceAll('0','').length, 0);

export function binaryText(bytes) {
  let s = '';
  for (let i=0; i<bytes.length; i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return s;
}
function flight(text) {
  const buffers = new Map(), rows = new Map();
  const pattern = /([a-f0-9]+):(?:o([a-f0-9]+),|(?=[\[{]))/g;
  for (let m; (m = pattern.exec(text));) {
    if (m[2]) {
      const n = parseInt(m[2],16);
      if (n > 65536) throw new Error('Invalid Notes vector.');
      const raw = text.slice(pattern.lastIndex, pattern.lastIndex+n);
      buffers.set('$'+m[1], Array.from(raw, c => c.charCodeAt(0)));
      pattern.lastIndex += n;
    } else {
      const end = text.indexOf('\n', pattern.lastIndex);
      const line = text.slice(pattern.lastIndex, end < 0 ? undefined : end);
      try { rows.set('$'+m[1], JSON.parse(new TextDecoder().decode(Uint8Array.from(line,c=>c.charCodeAt(0))))); } catch { /* unrelated Flight rows */ }
      pattern.lastIndex += line.length;
    }
  }
  return { buffers, rows };
}
function* objects(v, depth=0) {
  if (!v || typeof v !== 'object' || depth>16) return;
  if (!Array.isArray(v)) yield v;
  for (const x of Object.values(v)) yield* objects(x,depth+1);
}
const pick = (obj,keys) => Object.fromEntries(keys.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
const reportFields = ('playtimeTotal defeatedEnemies defeatTotal usedItems usedItemTotal usedSpecialItems usedSpecialItemTotal usedMagicPower usedMagicPowerTotal deathTimes deathTimesByReason damages damageTotal rupeeTotal travelDistanceTotal questClearCount visitLocationCount treasureBoxCount goldSkulltulaCount npcTalkedCount completeGuideAchievementRate virtualAmiiboUsedTotal pandemoniumPlayTotal fishingTotal miniGamePlayTotal ocarinaPlayTotal grassCutCountTotal potsBrokenTotal clearTime pandemoniumAchievementTotal correctStreakCount gossipStoneAchieved playtimeOnSavedata cuccoFlightDistanceTotal zTargetingTotal jumpCountTotal rollCountTotal gossipStoneAccessTotal underwaterTimeTotal stonesLiftedTotal swordSwingCountTotal naviTalkCountTotal lastUpdatedAt').split(' ');
export function ingest(notes, page, text) {
  const { buffers, rows } = flight(text);
  for (const row of rows.values()) {
    if (page==='profile' && Array.isArray(row) && row[0]?.achievementId)
      notes.achievements = row.map(v=>pick(v,['achievementId','grade','acquiredAt']));
    if (!page && Array.isArray(row) && row.length && row.every(v=>typeof v==='string' && /^[a-z_0-9]+$/.test(v)))
      notes.milestones = row;
    if (page==='album' && Array.isArray(row) && row[0]?.capturedAt)
      notes.photos = row.map(v=>pick(v,['width','height','capturedAt','uploadedAt']));
    for (const o of objects(row)) {
      if ((page==='complete-guide'||page==='gossip-research') && o.goldSkulltula && o.treasureBox) {
        const flags = {};
        for (const [k,n] of Object.entries(lengths)) {
          const values = buffers.get(o[k]);
          if (values?.length!==n) throw new Error('Incomplete or unsupported Notes flags for '+k+'.');
          flags[k] = values;
        }
        if (notes.flags && JSON.stringify(notes.flags)!==JSON.stringify(flags))
          throw new Error('Zelda Notes changed during extraction. Sync the game and retry.');
        notes.flags = flags;
      }
      // A play report also contains global statistics. Never use them for a player.
      const user = page==='profile' && o.defeatedEnemies ? o : page==='play-report' && o.userAllAreaPlayReport;
      // The profile preserves fractions of hours and damage that play-report rounds down.
      if (user && Number.isFinite(user.playtimeTotal) && (page==='profile'||!notes.report))
        notes.report = pick(user,reportFields);
      if (page==='trajectory-of-time' && o.unlockedPanelIds) notes.story = pick(o,['unlockedPanelIds','unwatchedMovies']);
      if (page==='ocarina' && (o.bonooru || o.pierre)) notes.songs = pick(o,['bonooru','pierre']);
      if (page==='ocarina' && o.scores) notes.music = { ...pick(o,['scores','favoriteOfficialScores']), unlocked:buffers.get(o.unlockedAdditionalScoresFlag) };
      if (page==='daily-report' && o.dailyReport) notes.daily = pick(o,['dailyReport','localDate','updateTime']);
      if (page==='pandemonium' && o.unlockedCharacters) notes.battle = pick(o,['unlockedCharacters','allTimeBestScores']);
      if (page==='quiz' && o.beginner) {
        notes.quiz = {};
        for (const key of ['beginner','advanced','endless']) if (o[key]) {
          const q = o[key];
          notes.quiz[key] = {...pick(q,['lastPlayedAt','bestScore','sessionCount']),history:rows.get(q.history?.replace('$Q','$'))};
        }
      }
      if (page==='gossip-research' && o.unlockedTargetStonesFlag) {
        notes.gossip = { points:o.points };
        for (const k of ['unlockedTargetStonesFlag','unlockedTargetActorsFlag','hintedTargetStonesFlag','hintedTargetActorsFlag'])
          notes.gossip[k]=buffers.get(o[k]);
      }
      if (page==='amiibo' && o.isSuccess && Array.isArray(o.data)) notes.amiibo = o.data.map(v=>
        pick(v,['id','totalUsageCount','usageCount','porterRegistered','createTime']));
    }
  }
}

export function validate(notes) {
  if (!notes.flags) throw new Error('No Ocarina progress found. Sync your adventure with Zelda Notes and retry.');
  for (const [k,n] of Object.entries(lengths)) {
    const a=notes.flags[k];
    if (!Array.isArray(a)||a.length!==n||a.some(b=>!Number.isInteger(b)||b<0||b>255))
      throw new Error('Invalid flag data for '+k+'.');
  }
  if (!count(notes.flags.location) && !count(notes.flags.episode)) throw new Error('No synced adventure found.');
  return notes;
}
