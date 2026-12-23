// Small, uncompressed ZIP for browsers and Node. All paths are fixed by the app.
const encoder=new TextEncoder();
function crc32(bytes) {
  let n=-1;
  for (const byte of bytes) {
    n^=byte;
    for(let b=0;b<8;b++) n=(n>>>1)^((n&1)?0xedb88320:0);
  }
  return ~n>>>0;
}
function pack(size) {
  const b=new Uint8Array(size), v=new DataView(b.buffer);
  return { b, short:(i,x)=>v.setUint16(i,x,true), long:(i,x)=>v.setUint32(i,x,true) };
}
export function archive(result, notes) {
  const files={
    'slot_00/progress.sav':result.progress,
    'slot_00/caption.sav':result.caption,
    'conversion.json':encoder.encode(JSON.stringify(result.log,null,2)),
    'notes.json':encoder.encode(JSON.stringify(notes,null,2)),
    'README.txt':encoder.encode('Experimental reconstruction for Longshot. Back up your saves. Use a separate profile with the game closed. Copy only the slot_00 folder to the profile’s saves/save/<user>/ folder. The starter position is Kokiri Forest. Read conversion.json for assumptions. Keep notes.json private.\r\n')
  };
  const parts=[], directory=[];
  let offset=0, size=0;
  for (const [path,bytes] of Object.entries(files)) {
    const name=encoder.encode(path);
    const local=pack(30);
    local.long(0,0x04034b50);local.short(4,20);local.short(12,33);
    local.long(14,crc32(bytes));local.long(18,bytes.length);local.long(22,bytes.length);
    local.short(26,name.length);
    const central=pack(46);
    central.long(0,0x02014b50);central.short(4,20);
    central.b.set(local.b.subarray(4),6);central.long(42,offset);
    parts.push(local.b,name,bytes);directory.push(central.b,name);
    offset+=30+name.length+bytes.length;size+=46+name.length;
  }
  const end=pack(22), n=Object.keys(files).length;
  end.long(0,0x06054b50);end.short(8,n);end.short(10,n);end.long(12,size);end.long(16,offset);
  return new Blob([...parts,...directory,end.b],{type:'application/zip'});
}
