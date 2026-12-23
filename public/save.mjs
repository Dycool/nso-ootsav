// Longshot's revision 2982123. Field IDs are MurmurHash3 x86_32 of UTF-8 names.
export const REVISION = 2982123;
const rotate = (n, k) => (n << k) | (n >>> (32 - k));
const mix = n => Math.imul(rotate(Math.imul(n, 0xcc9e2d51), 15), 0x1b873593);
export function hash(name) {
  const b = new TextEncoder().encode(name);
  const v = new DataView(b.buffer);
  let h = 0, i = 0, tail = 0;
  for (; i + 4 <= b.length; i += 4) {
    h ^= mix(v.getUint32(i, true));
    h = (Math.imul(rotate(h, 13), 5) + 0xe6546b64) | 0;
  }
  for (let j = b.length - 1; j >= i; --j) tail = (tail << 8) | b[j];
  h ^= mix(tail) ^ b.length;
  h = Math.imul(h ^ h >>> 16, 0x85ebca6b);
  h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
  return (h ^ h >>> 16) >>> 0;
}

const check = (ok, message = 'Damaged save structure.') => { if (!ok) throw new Error(message); };
const id = key => typeof key === 'string' ? hash(key) : key;

export class Save {
  constructor(input, kind = 'progress') {
    this.bytes = new Uint8Array(input).slice();
    const view = this.view = new DataView(this.bytes.buffer);
    const word = i => view.getUint32(i, true);
    check(view.byteLength >= 48 && view.byteLength <= 4194304 && word(0) === 0x01020304, 'Invalid save header.');
    check(word(4) === REVISION, 'Unsupported game revision. Expected ' + REVISION + '.');
    const start = this.start = word(8);
    check(start <= view.byteLength && start % 8 === 0 && start > 40);
    this.fields = new Map();
    this.keys = new Set();
    let group = 1;
    for (let i = 40; i < start; i += 8) {
      const field = word(i), value = word(i + 4);
      if (field === 0) {
        check(value === group++);
      } else if (field === 0xa3db7114) {
        check(i === start - 8 && group === 33 && value >= start && value + 8 <= view.byteLength);
        this.tail = value;
      } else {
        check(!this.fields.has(field));
        this.fields.set(field, { at: i + 4, group });
      }
    }
    const progress = kind === 'progress';
    check(group === 33 && !!this.tail === progress && this.has(progress ? 'PlayerStatus.MaxLife' : 'CaptionData.MaxLife'),
      'Expected ' + kind + '.sav from the Ocarina of Time remake.');
    if (progress) {
      const end = view.byteLength - 8;
      check((end - this.tail) % 8 === 0 && view.getBigUint64(end, true) === 0n);
      let prev = 0n;
      for (let i = this.tail; i < end; i += 8) {
        const key = view.getBigUint64(i, true);
        check(key > prev);
        this.keys.add(key);
        prev = key;
      }
    }
  }

  has(field) { return this.fields.has(id(field)); }
  get(field) {
    const entry = this.fields.get(id(field));
    return entry && this.view.getUint32(entry.at, true);
  }
  set(field, value) {
    const entry = this.fields.get(id(field));
    check(entry && [1, 3, 5, 7].includes(entry.group), 'Unsupported scalar field ' + field);
    check(Number.isInteger(value) && value >= 0 && value <= 0xffffffff &&
      (entry.group !== 1 || value <= 1), 'Invalid value for ' + field);
    this.view.setUint32(entry.at, value, true);
  }
  pointer(field, groups, size) {
    const entry=this.fields.get(id(field)), at=this.get(field);
    check(groups.includes(entry?.group) && at>=this.start && at+size<=(this.tail??this.bytes.length));
    return at;
  }
  string(field,value) {
    const size=this.fields.get(id(field))?.group===15?32:64;
    const at=this.pointer(field,[15,17],size);
    const bytes=new TextEncoder().encode(value);
    check(bytes.length<size);
    this.bytes.fill(0,at,at+size);
    this.bytes.set(bytes,at);
  }
  float(field,value) {
    const entry=this.fields.get(id(field));
    check(entry?.group===5 && Number.isFinite(value));
    this.view.setFloat32(entry.at,value,true);
  }
  vector(field,value) {
    const at=this.pointer(field,[11],12);
    check(value.length===3 && value.every(Number.isFinite));
    value.forEach((v,i)=>this.view.setFloat32(at+4*i,v,true));
  }
  serialize() {
    if (!this.tail) return this.bytes.slice();
    const output = new Uint8Array(this.tail + (this.keys.size + 1) * 8);
    output.set(this.bytes.subarray(0, this.tail));
    const view = new DataView(output.buffer);
    let at = this.tail;
    for (const key of [...this.keys].sort((a,b) => a < b ? -1 : 1)) {
      check(typeof key === 'bigint' && key > 0n && key <= 0xffffffffffffffffn);
      view.setBigUint64(at, key, true);
      at += 8;
    }
    return output;
  }
}
