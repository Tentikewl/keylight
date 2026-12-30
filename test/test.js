const C = require('../src/core.js'), assert = require('assert'), fs = require('fs');
const enc = s => new TextEncoder().encode(s), be = (n, l) => Array.from({ length: l }, (_, i) => Math.floor(n / 256 ** (l - 1 - i)) & 255);
const vlq = n => { const o = [n & 127]; while (n >>= 7) o.unshift(n & 127 | 128); return o; };
const trk = (name, evs) => { let last = 0, o = [0, 255, 3, name.length, ...enc(name)]; for (const [t, ...b] of evs) { o.push(...vlq(t - last), ...b); last = t; } o.push(0, 255, 47, 0); return [...enc('MTrk'), ...be(o.length, 4), ...o]; };
const note = (t, d, p, ch = 0) => [[t, 0x90 | ch, p, 100], [t + d, 0x80 | ch, p, 0]];
const lyr = (t, s) => [t, 255, 5, enc(s).length, ...enc(s)];
const smf = tr => Uint8Array.from([...enc('MThd'), 0, 0, 0, 6, 0, 1, 0, tr.length, ...be(480, 2), ...tr.flat()]);
const order = e => e.sort((a, b) => a[0] - b[0]);
const tempo = trk('tempo', [[0, 255, 81, 3, ...be(500000, 3)], [960, 255, 81, 3, ...be(1000000, 3)]]);
const vox = order([lyr(480, 'Hel-'), lyr(960, 'lo'), lyr(1440, '+'), lyr(1920, 'talk#'), lyr(2400, 'big'), lyr(2880, 'world'), ...note(480, 240, 60), ...note(960, 240, 62), ...note(1440, 240, 64), ...note(1920, 240, 50), ...note(2400, 240, 65), ...note(2880, 240, 67), ...note(3360, 200, 69), ...note(470, 1700, 105), ...note(2390, 1200, 105)]);
const rb = smf([tempo, trk('PART VOCALS', vox), trk('PART REAL_KEYS_X', order([...note(0, 100, 0), ...note(480, 240, 48), ...note(480, 240, 72)])), trk('PART GUITAR', order([...note(480, 100, 96), ...note(960, 100, 100)]))]);
function sng(meta, files) {
  const le = (n, l) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return [...b.subarray(0, l)]; }, mask = Array.from({ length: 16 }, (_, i) => i * 13 + 7 & 255);
  const m = Object.entries(meta).flatMap(([k, v]) => [...le(enc(k).length, 4), ...enc(k), ...le(enc(v).length, 4), ...enc(v)]), head = [...enc('SNGPKG'), 1, 0, 0, 0, ...mask, ...le(m.length + 8, 8), ...le(Object.keys(meta).length, 8), ...m];
  const L = Object.entries(files), idx = 8 + L.reduce((s, [n]) => s + 17 + n.length, 0); let off = head.length + 8 + idx + 8, ix = [], data = [];
  for (const [n, d] of L) { ix.push(n.length, ...enc(n), ...le(d.length, 8), ...le(off, 8)); off += d.length; for (let i = 0; i < d.length; i++) data.push(d[i] ^ mask[i % 16] ^ (i & 255)); }
  return Uint8Array.from([...head, ...le(idx, 8), ...le(L.length, 8), ...ix, ...le(data.length, 8), ...data]);
}
module.exports = { rb, sng, smf, trk, note, order };
if (require.main === module) (async () => {
  const near = (a, b) => assert(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
  const s = await C.loadNotes(new Map([['notes.mid', async () => rb], ['song.ini', async () => enc('[song]\nname = <b>Test</b>\nartist=Me\ndelay = 500')], ['song.ogg', async () => 0], ['preview.ogg', async () => 0]]), {}, 'x');
  assert.equal(s.title, 'Test'); assert.deepEqual(s.audio, ['song.ogg']);
  const v = s.parts[0]; assert.equal(v.kind, 'melody'); assert.deepEqual(v.notes.map(n => n.pitch), [60, 62, 64, 65, 67, 69]); // talky dropped
  near(v.notes[0].t, 1); near(v.notes[2].t, 1 + .5 + 1); // tempo change + 500 ms delay
  assert.equal(s.lyrics.length, 2); assert.equal(s.lyrics[0].words.map(w => w.text + (w.join ? '' : ' ')).join(''), 'Hello talk ');
  assert.deepEqual(s.parts.find(p => p.kind === 'piano').notes.map(n => n.pitch), [48, 72]);
  assert.deepEqual(s.parts.find(p => p.kind === 'fret').notes.map(n => n.pitch), [60, 67]);
  const ch = C.parseChart('[Song]\r\n{\r\n  Name = "A"\r\n  Resolution = 192\r\n}\r\n[SyncTrack]\r\n{\r\n  0 = TS 4\r\n  0 = B 120000\r\n}\r\n[Events]\r\n{\r\n  0 = E "phrase_start"\r\n  192 = E "lyric Hi"\r\n  384 = E "phrase_end"\r\n}\r\n[ExpertSingle]\r\n{\r\n  192 = N 0 0\r\n  192 = N 5 0\r\n  384 = N 4 96\r\n}\r\n');
  assert.deepEqual(ch.parts[0].notes.map(n => [n.t, n.pitch]), [[.5, 60], [1, 67]]); assert.equal(ch.lyrics[0].words[0].text, 'Hi');
  const pack = sng({ name: 'Packed', artist: 'P' }, { 'notes.mid': rb, 'song.ogg': enc('abc') }), o = await C.openSng(async (a, b) => pack.slice(a, b), pack.length);
  assert.equal(Buffer.from(await o.files.get('song.ogg')()).toString(), 'abc'); assert.equal((await C.loadNotes(o.files, o.meta, '')).title, 'Packed');
  const pm = C.fitToRange([{ t: 0, pitch: 90 }, { t: 1, pitch: 30 }], 48, 72); assert(pm.every(n => n.pitch >= 48 && n.pitch <= 72));
  const g = new C.Game([{ t: 1, d: 1, pitch: 60 }, { t: 1, d: 1, pitch: 64 }, { t: 2, d: 1, pitch: 60 }]);
  assert.equal(g.limit(), 1); assert.deepEqual([...g.lights(0, 0)], [[60, 3], [64, 3]]); assert.equal(g.lights(1, 0).get(60), 2);
  assert(!g.press(61, 1, 0)); assert.equal(g.lights(1, 10).get(61), 1); assert(g.press(60, 1, 300)); assert(g.press(64, 1, 310)); assert.equal(g.limit(), 2);
  assert(!g.lights(1, 320).has(60)); assert(g.lights(1, 500).has(60)); // same key blinks off, then relights
  const f = new C.Game([{ t: 1, d: 1, pitch: 60 }], { wait: false }); f.update(1.1); assert.equal(f.misses, 0); f.update(1.3); assert.equal(f.misses, 1); assert(f.done);
  const got = [], d = new C.BleDecoder(m => got.push(m)); const long = [0xf0, ...Array(40).fill(5), 0xf7];
  for (const m of [[0x90, 60, 1], C.MSG.light(60, 2), C.MSG.volume(9), long]) for (const p of C.blePackets(m, 5000)) { assert(p.length <= 20); d.push(p); }
  assert.deepEqual(got, [[0x90, 60, 1], [0xa1, 60, 2], [0xf0, 0, 2, 1, 0, 0, 9, 0xf7], long]);
  assert.deepEqual([...C.blePackets(C.MSG.followMode(true), 0)[0]], [0x80, 0x80, 0xf0, 0, 0x71, 1, 0x11, 0, 1, 0xf7]); // same bytes as TuPTuP's factory tool
  got.length = 0; d.push([0x80, 0x80, 0xf0, 1, 2, 0x81, 0xf7]); assert.deepEqual(got, [[0xf0, 1, 2, 0xf7]]); // standard ending still read
  assert.deepEqual(C.encodeLight(C.LIGHT_WAYS[3], 60, 2), [0xf0, 5, 0x30, 0x7f, 0x7f, 0x20, 0, 0x71, 1, 60, 5, 0xf7]);
  assert.deepEqual(C.encodeLight(C.LIGHT_WAYS[4], 60, 1), [0xf0, 5, 0x30, 0x7f, 0x7f, 0x20, 0, 0x15, 1, 1, 127, 0, 0, 0, 0, 1, 12, 0xf7]); assert.equal(C.encodeLight(C.LIGHT_WAYS[4], 40, 1), null);
  got.length = 0; d.push([0x80, 0x80, 0x90, 60, 1, 0x81, 62, 1]); assert.deepEqual(got, [[0x90, 60, 1], [0x90, 62, 1]]);
  for (const p of [[0x90, 60, 80], [0x80, 0x90, 60, 80], [0x80, 0x81, 0x90, 60, 80]]) { got.length = 0; new C.BleDecoder(m => got.push(m)).push(Uint8Array.from(p)); assert.deepEqual(got, [[0x90, 60, 80]]); }
  const o8 = new C.Game([{ t: 1, d: 1, pitch: 60 }], { accept: 'octave' }); assert(!o8.press(74, 1, 0)); assert(o8.press(72, 1, 0)); assert(o8.done);
  const ak = new C.Game([{ t: 1, d: 1, pitch: 60 }, { t: 1, d: 1, pitch: 64 }], { accept: 'any' }); assert(ak.press(41, 1, 0)); assert.equal(ak.hits, 2); assert(ak.done);
  (async () => { // a MIDI file with drums tells the piano's own beat when to play
  const u32 = n => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255], trk = e => [77, 84, 114, 107, ...u32(e.length), ...e];
  const file = (us, extra = []) => { // bars 2 and 3 of 4 have drums
    const mel = [0, 0xff, 3, 6, ...Buffer.from('Melody')], dr = [];
    for (let i = 0; i < 16; i++) mel.push(0, 0x90, 60 + i % 5, 90, 96, 0x80, 60 + i % 5, 0);
    for (let i = 0; i < 16; i++) dr.push(...(i ? [0] : [131, 0]), 0x99, i % 2 ? 38 : 36, 100, 48, 0x89, i % 2 ? 38 : 36, 0);
    const e = [0, 0xff, 0x2f, 0]; return Uint8Array.from([77, 84, 104, 100, ...u32(6), 0, 1, 0, 3, 0, 96, ...trk([0, 0xff, 0x51, 3, ...u32(us).slice(1), ...extra, ...e]), ...trk([...mel, ...e]), ...trk([...dr, ...e])]);
  };
  const load = async b => (await C.loadNotes(new Map([['a.mid', async () => b]]), {}, 'A')).bars;
  const bars = await load(file(312500)); const a = require('assert');
  a.deepEqual(bars.map(b => b.kit), [undefined, 17, 17, undefined]); a.deepEqual(bars.map(b => b.t), [0, 1.25, 2.5, 3.75]); a(bars[1].first && !bars[2].first);
  a.equal((await load(file(500000)))[1].kit, 2); a.equal(await load(file(500000, [0, 0xff, 0x58, 4, 3, 2, 24, 8])), undefined); a.equal(await load(file(500000, [96, 0xff, 0x51, 3, 6, 26, 128])), undefined);
  console.log('core tests passed');
})().catch(e => { console.error(e); process.exit(1); });
// The children's songs: every line and the chords add up, and all notes fit the piano's 36 keys.
for (const [name, beats, bpm] of [['Jingle Bells', 128, 112], ['The Wheels on the Bus', 160, 108]]) {
  const C = require('../src/core.js'), assert = require('assert'), s = C.STARTERS.find(x => x.title === name), end = s.lyrics.at(-1).end * bpm / 60, back = s.backing[1].notes;
  assert(Math.abs(end - beats) < 1e-6, `${name}: ${end}`); assert(back.at(-1).t * bpm / 60 < beats + 1 && back.at(-1).t * bpm / 60 > beats - 2);
  assert(s.parts[0].notes.every(n => n.pitch >= 48 && n.pitch <= 84)); assert.equal(s.lyrics.flatMap(l => l.words).length, s.parts[0].notes.length);
}
// Through the phone, the first three songs keep the plain backing they always had.
{ const C = require('../src/core.js'), assert = require('assert'); for (const s of C.STARTERS.slice(0, 3)) assert(s.backing[1].notes.filter(n => n.t === s.backing[1].notes[0].t).length === 3 && s.pianoBack.length !== s.backing[1].notes.length && s.bars.length > 5, s.title); }
console.log('song tests passed'); })().catch(e => { console.error(e); process.exit(1); });
