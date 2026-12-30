// A fake TuPTuP TS01: ignores commands with a Bluetooth MIDI header, joins split ones, confirms lights,
// and only reports keys once follow-along mode is on.
const { chromium } = require('playwright'), assert = require('assert'), path = require('path');
const C = require('../src/core.js');
const hex = m => m.map(x => x.toString(16).padStart(2, '0')).join(' ');
assert.equal(hex(C.TS.hello()), 'f0 00 05 07 00 f7');
assert.equal(hex(C.TS.guide(true)), 'f0 00 73 01 03 01 00 00 f7');
assert.equal(hex(C.TS.lights([[60, 2]])), 'f0 00 05 0e 04 01 3c 04 00 f7');
assert.equal(hex(C.TS.lights([])), 'f0 00 04 09 00 f7');
assert(C.isTs('TuPTuP TS01-MIDI') && C.isTs('TupTup TS01-MIDI + SAM5704') && !C.isTs('TuPTuP TP-01'));
assert(C.TS.lights(Array.from({ length: 40 }, (_, i) => [40 + i, 1])).every((b, i, a) => i === 0 || i === a.length - 1 || b < 128));
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => {
    window.lit = new Map(); window.most = 0; window.sent = []; const mode = window.modes = {}; window.heardDrums = []; let buf = [], cb, cb2;
    const tell = a => setTimeout(() => cb({ target: { value: new DataView(Uint8Array.from(a).buffer) } }), 2);
    const reply = (...m) => tell([0xad, 0xe5, 0xf0, 0, ...m, 0xe5, 0xf7]);
    // Notes must be bare. Anything else, such as a Bluetooth MIDI header, counts as bad.
    window.band = []; window.bad = 0;
    const notesIn = a => { while (a.length) { const h = a[0] & 0xf0, n = h === 0xc0 ? 2 : h === 0x80 || h === 0x90 ? 3 : 0, m = a.splice(0, n || a.length); if (!n || m.length < n || m.slice(1).some(x => x > 127)) { bad++; return; } band.push(m); } };
    const got = v => {
      const a = [...v]; sent.push(a); if (a.length > 16) throw Error('too long'); if (!buf.length && a[0] !== 0xf0) return notesIn(a);
      buf.push(...a); if (buf[buf.length - 1] !== 0xf7) return; const m = buf; buf = [];
      if (m.length !== m[4] + 6) return; const id = m[2] << 8 | m[3], d = m.slice(5, -1);
      if (id === 0x7301 || id === 0x7201) mode[id] = d[0];
      if (id === 0x3009) { if (d[0]) heardDrums.push({ sing: mode[0x7201] || 0 }); reply(0x30, 9, 3, d[0], 0, 0); }
      if (id === 0x0507) reply(5, 7, 4, 0, 1, 2, 3);
      if (id === 0x0409) { lit.clear(); reply(4, 9, 1, 1); }
      if (id === 0x050e) { lit.clear(); for (let i = 0; i < d[0]; i++) { const n = d[1 + i * 3] | d[2 + i * 3] << 7; if (n >> 7 > 0 && (n >> 7 < 9 || n >> 7 === 23)) lit.set(n & 127, n >> 7); } most = Math.max(most, lit.size); reply(5, 14, 1, 1); }
    };
    // Keys arrive only on the second channel, as seen on a real TS01 in Bluefy. twice: on both channels.
    const say = (f, a) => setTimeout(() => f({ target: { value: new DataView(Uint8Array.from(a).buffer) } }), 2); let ts = 0;
    window.key = (n, twice) => { if (!mode[0x7301] && !mode[0x7201]) return; const a = [0xbe, 128 | ts++ & 127, 0x90, n, 30]; say(cb2, a); if (twice) say(cb, a); };
    window.up2 = () => say(cb2, [0x85, 0xa3, 0x80, 0x4c, 0, 0xa3, 0x80, 0x45, 0]);
    const ch2 = { uuid: 'second', addEventListener: (_, f) => cb2 = f, startNotifications: async () => {}, properties: { notify: true } };
    const ch = { addEventListener: (_, f) => cb = f, startNotifications: async () => {}, properties: { write: true, writeWithoutResponse: true, notify: true }, writeValueWithResponse: async v => got(v), writeValueWithoutResponse: async v => got(v) };
    Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => ({ name: 'TuPTuP TS01-MIDI', addEventListener() {}, gatt: { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => ch }), getPrimaryServices: async () => [{ uuid: 'x', getCharacteristics: async () => [ch2] }] }), disconnect() {} } }) } });
  });
  await p.goto('file://' + path.resolve(__dirname, process.env.PAGE || '../index.html')); await p.click('#ble'); await p.waitForSelector('#status.on');
  assert(await p.isHidden('#find1') && await p.isHidden('#soundL'));
  await p.click('#pianoTabB'); await p.click('#t1'); await p.waitForFunction(() => lit.size === 1 && lit.get(60) === 4);
  await p.waitForFunction(() => /Firmware: 1\.2\.3\. Lights: [2-9] accepted, 0 refused/.test(document.getElementById('raw').textContent));
  await p.screenshot({ path: 'ts01.png', fullPage: true });
  await p.click('#t2'); await p.waitForFunction(() => most >= 7); await p.waitForFunction(() => lit.size === 0, null, { timeout: 8000 }); // 7 keys needs a split message
  await p.evaluate(() => key(64)); await p.waitForFunction(() => /1 notes heard, last one E4/.test(document.getElementById('heard').textContent));
  await p.evaluate(() => { key(76, true); key(69); up2(); }); await p.waitForFunction(() => info.notes === 3 && info.last === 69); await p.waitForTimeout(100);
  assert.deepEqual(await p.evaluate(() => [info.notes, held.size]), [3, 1]); // the copy was dropped, and both releases in one packet were read (E4 is still down)
  await p.selectOption('#effect', '2'); await p.waitForFunction(() => sent.some(m => m.join() === '240,0,8,7,3,1,0,0,247'));
  // tones, volume and notes for the piano's own speaker
  await p.selectOption('#tone', '64'); await p.waitForFunction(() => sent.some(m => m.join() === '240,0,16,14,3,64,0,0,247'));
  await p.selectOption('#tone', '100'); await p.waitForFunction(() => sent.some(m => m.join() === '240,0,16,15,3,0,0,0,247'));
  await p.click('#drum'); await p.waitForFunction(() => sent.some(m => m.join() === '240,0,48,9,3,1,0,0,247')); await p.click('#drum');
  // Drums only sound in play-and-sing mode here, as in TuPTuP's app. By default that is the mode in use, and never both.
  assert(await p.evaluate(() => modes[0x7201] === 1 && !modes[0x7301]));
  await p.evaluate(() => { heardDrums.length = 0; }); await p.click('#bandCheck'); await p.waitForFunction(() => /Tap every/.test(bandAsk.textContent), null, { timeout: 45000 });
  assert.deepEqual(await p.evaluate(() => [heardDrums.map(d => d.sing), band.some(m => m[0] === 0x99), band.every(m => m[0] >> 4 !== 12 || m[1] === 0)]), [[1, 0, 1], true, true]); // never another instrument
  await p.waitForFunction(() => { const at = f => sent.findLastIndex(f); return at(m => m.join() === '240,0,16,14,3,0,0,0,247') > at(m => m[2] === 0x30) && sent.some(m => m.join() === '240,0,27,9,3,0,0,0,247'); }, null, { timeout: 5000 }); // keys go back to piano afterwards
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('#wayBtns button:nth-child(1)'); await p.click('#bandSave');
  assert.deepEqual(await p.evaluate(() => [store.get('drumWay'), boxOn, /1 song mode beat: YES[^]*failed: 0[^]*3009/.test(bandOut.textContent), modes[0x7201], modes[0x7301] || 0]), [{ sing: true, by: 'box' }, false, true, 1, 0]);
  await p.click('#songsTabB'); await p.click('text=Twinkle'); await p.evaluate(() => { band.length = 0; }); await p.click('#go'); await p.waitForFunction(() => songT === 0 && lit.has(60));
  await p.waitForTimeout(3600); // the first chord is written to last 2.5 seconds, but rings on while practice waits
  assert.deepEqual(await p.evaluate(() => [band.filter(m => m[0] === 0x91 && m[2]).length, band.filter(m => m[0] === 0x81).length]), [1, 0]);
  for (const n of [1, 2]) { await p.evaluate(() => key(60)); await p.waitForFunction(n => game.hits === n, n); await p.waitForTimeout(700); } // C C, then G
  await p.waitForFunction(() => lit.has(67), null, { timeout: 8000 }).catch(() => { throw Error('next key did not light'); });
  // the wrong key must change nothing: same place, no points, same light
  const at = () => p.evaluate(() => [game.idx, game.hits, game.score, songT]); await p.waitForFunction(() => songT === game.next.t); const was = await at();
  for (const n of [60, 62, 55, 79]) await p.evaluate(n => key(n), n); await p.waitForFunction(() => game.wrong >= 4); await p.waitForTimeout(1500); assert.deepEqual(await at(), was); assert(await p.evaluate(() => lit.has(67) && /octave|Wrong/.test(judge.textContent || 'Wrong')));
  // In play-and-sing mode the piano mutes lit keys. So Keylight plays a lit key itself until it is let go, and leaves the others alone.
  const tune = n => p.evaluate(n => band.filter(m => m[1] === n && (m[0] === 0x91 ? m[2] === 110 : m[0] === 0x81)).map(m => m[0]), n);
  assert(await p.evaluate(() => !band.some(m => m[0] === 0x91 && m[2] === 110 && [62, 55, 79].includes(m[1]))));
  await p.evaluate(() => { band.length = 0; key(67); }); await p.waitForFunction(i => game.idx > i, was[0]); await p.waitForTimeout(300); assert.deepEqual(await tune(67), [0x91]);
  await p.evaluate(() => keyUp(67)); await p.waitForFunction(() => band.some(m => m[0] === 0x81 && m[1] === 67), null, { timeout: 3000 }); assert.deepEqual(await tune(67), [0x91, 0x81]);
  // a remix starts in practice too, with the band coming from the piano and no phone audio
  await p.click('#pause'); await p.click('#back');
  // with the band on the phone, follow-along mode is used, where every key makes its own sound
  await p.evaluate(() => { route.value = 'phone'; route.dispatchEvent(new Event('change')); }); await p.waitForFunction(() => modes[0x7301] === 1 && !modes[0x7201]);
  await p.evaluate(() => { band.length = 0; shown.set(50, 4); litKey(50); shown.delete(50); }); await p.waitForTimeout(100); assert.deepEqual(await tune(50), []);
  await p.evaluate(() => { route.value = 'piano'; route.dispatchEvent(new Event('change')); }); await p.waitForFunction(() => modes[0x7201] === 1 && !modes[0x7301]);
  await p.evaluate(() => { sent.length = band.length = 0; }); await p.click('text=Mountain King'); await p.waitForSelector('#play:not([hidden])'); assert.equal(await p.evaluate(() => route.value + wait.checked + accept.value), 'pianotrueexact');
  await p.click('#perform');
  await p.evaluate(() => { window.ons = []; const push = sent.push.bind(sent); sent.push = m => { if (m.join() === '240,0,48,9,3,1,0,0,247') ons.push(songT); return push(m); }; window.gaps = []; let l = 0; const f = t => { if (l) gaps.push(t - l); l = t; requestAnimationFrame(f); }; requestAnimationFrame(f); const c0 = ctl; window.asked = []; ctl = (n, v) => { if (n === 'rhythmOn' && v) asked.push([songT, song.bars[boxAt].t]); return c0(n, v); }; });
  await p.click('#go'); await p.waitForFunction(() => band.filter(m => m[0] === 0x91 && m[2]).length > 12 && sent.some(m => m.join() === '240,0,48,9,3,1,0,0,247') && audio === null, null, { timeout: 15000 });
  await p.waitForTimeout(1500);
  assert.deepEqual(await p.evaluate(() => [bad, info.failed, lit.size > 0]), [0, 0, true]); // lights keep going while the band plays
  assert(await p.evaluate(() => { const on = new Map(); for (const [s, n, v] of band) if (s >> 4 === 9 || s >> 4 === 8) { const k = (s & 15) << 8 | n; on.set(k, s >> 4 === 9 && v); } return [...on.values()].filter(Boolean).length < 12; })); // notes are let go
  assert(await p.evaluate(() => boxOn && band.every(m => (m[0] & 15) === 1 && (m[0] >> 4 !== 12 || m[1] === 0)))); // only channel 1, only the piano sound
  { const off = await p.evaluate(() => Math.min(...song.bars.map(b => Math.abs(b.t - ons[0])))); console.log('drums start', Math.round(off * 1000), 'ms from the bar', await p.evaluate(() => JSON.stringify({ asked: asked[0], sentAt: ons[0], frame: gaps.sort((a, b) => a - b)[gaps.length >> 1], worst: gaps.at(-1) }))); assert(await p.evaluate(() => Math.abs(asked[0][0] - asked[0][1]) < 0.12)); assert(off < 0.4); }
  await p.click('#pause'); assert(await p.evaluate(() => !boxOn && sent.some(m => m.join() === '240,0,48,9,3,0,0,0,247')));
  // in practice the beat starts with the player, stops when the song waits, and comes back
  await p.click('#back'); await p.click('text=Wheels on the Bus'); await p.click('#practice'); await p.click('#go'); await p.waitForFunction(() => songT === 0);
  assert(await p.evaluate(() => !boxOn));
  const robot = () => p.evaluate(() => { window.bot = setInterval(() => { if (songT === game.next.t) key(game.next.notes[0].pitch); }, 10); });
  await robot(); await p.waitForFunction(() => boxOn, null, { timeout: 8000 }); await p.evaluate(() => clearInterval(bot)); await p.waitForFunction(() => !boxOn, null, { timeout: 5000 });
  await robot(); await p.waitForFunction(() => boxOn, null, { timeout: 8000 });
  // your own recording plays on the phone, so the piano goes to follow-along mode, where every key sounds by itself, and gets no band
  await p.evaluate(() => clearInterval(bot)); await p.click('#pause'); await p.click('#back');
  await p.setInputFiles('#files', path.resolve(__dirname, '../songs/elise.mp3')); await p.waitForFunction(() => /1 read/.test(scan.textContent), null, { timeout: 30000 });
  await p.click('.song:has-text("Your music")'); await p.click('#go'); await p.waitForFunction(() => running && audio && modes[0x7301] === 1 && !modes[0x7201]);
  await p.evaluate(() => { band.length = 0; }); await p.waitForFunction(() => lit.size > 0); await p.evaluate(() => key([...lit.keys()][0])); await p.waitForTimeout(500);
  assert.deepEqual(await p.evaluate(() => [route.value, band.filter(m => m[0] >> 4 === 9).length]), ['piano', 0]);
  // a seven-minute piano piece at 200 beats a minute, both hands on one track: what an easier level leaves out goes to the band
  const ev = [0, 0xff, 0x51, 3, 0x04, 0x93, 0xe0]; let count = 0;
  for (let i = 0; i < 5800; i++) { const r = 72 + [0, 3, 7, 12][i % 4], l = i % 4 ? 0 : 48 + i / 16 % 2 * 5; ev.push(0, 0x90, r, 90); count++; if (l) { ev.push(0, 0x90, l | 0, 80); count++; } ev.push(120, 0x80, r, 0); if (l) ev.push(0, 0x80, l | 0, 0); }
  ev.push(0, 0xff, 0x2f, 0); const u32 = n => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255];
  await p.click('#pause'); await p.click('#back'); await p.setInputFiles('#files', { name: 'Fast Piece.mid', mimeType: 'audio/midi', buffer: Buffer.from([77, 84, 104, 100, ...u32(6), 0, 0, 0, 1, 1, 224, 77, 84, 114, 107, ...u32(ev.length), ...ev]) });
  await p.waitForFunction(() => /1 read/.test(scan.textContent) && lib.some(s => s.title === 'Fast Piece')); await p.click('.song:has-text("Fast Piece")'); await p.waitForFunction(() => song.title === 'Fast Piece' && !document.getElementById('play').hidden);
  for (const l of ['easy', 'medium', 'hard']) { const g = await p.evaluate(l => { level.value = l; level.dispatchEvent(new Event('change')); return [notes.length, back.length, audio, Math.round(notes.at(-1).t)]; }, l); console.log(l, ...g); assert(g[0] > 300 && g[1] > 100 && g[0] + g[1] === count && g[2] === null && g[3] > 430); }
  assert.deepEqual(errs, []); await b.close(); console.log('ts01 tests passed');
})().catch(e => { console.error(e); process.exit(1); });
