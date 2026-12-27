const assert = require('assert'), M = require('../src/music.js'), C = require('../src/core.js'), { autochart } = require('../src/autochart.js'), fs = require('fs'), { execFileSync } = require('child_process');
(async () => {
  for (const s of M.songs()) { // arrange() itself throws if a bar does not add up
    const n = s.parts[0].notes; assert(fs.existsSync(`${__dirname}/../songs/${s.id}.mp3`), s.id); assert(n.every(x => x.pitch >= 48 && x.pitch <= 84 + 12));
    const c = ['easy', 'medium', 'hard', 'expert'].map(l => M.thin(n, l).length); assert(c[0] < c[1] && c[1] <= c[2] && c[2] <= c[3], s.id + c);
    const e = M.thin(n, 'easy'); for (let i = 1; i < e.length; i++) assert(e[i].t - e[i - 1].t >= 0.61);
    assert(M.asMidi(s.arrangement, s.feel).length && s.bars.length === s.arrangement.parts.length && M.asMidi(s.arrangement, s.feel).every((x, i, a) => !i || a[i - 1].t <= x.t));
  }
  // overdrive and ratings
  const g = new C.Game(Array.from({ length: 60 }, (_, i) => ({ t: i, d: .1, pitch: 60 })), { wait: false });
  for (let i = 0; i < 40; i++) { g.update(i); g.press(60, i, 0); } assert(g.over(40) && !g.over(52)); assert.equal(g.multiplier(40), 8); assert.equal(g.rating.perfect, 40);
  g.update(45); assert.equal(g.streak, 0); assert(g.stars() === 4);
  assert.deepEqual(C.TS.lights([[60, 105]]), [0xf0, 0, 5, 14, 4, 1, 60 , 5 , 0, 0xf7].map((x, i) => i === 7 ? (5 << 7 | 60) >> 7 & 127 : x));
  const all = Object.values(C.TONES).flat().map(t => t[0]).sort((a, b) => a - b); assert.deepEqual(all, Array.from({ length: 101 }, (_, i) => i));
  // auto chart: clean notes, then a real mix compared with its true chart
  const rate = 11025, x = new Float32Array(rate * 6), tune = [60, 64, 67, 72, 69, 65, 62, 71, 74, 76];
  tune.forEach((p, i) => { for (let j = 0; j < rate * .45; j++) x[Math.round((i * .5 + .3) * rate) + j] = Math.sin(2 * Math.PI * 440 * 2 ** ((p - 69) / 12) * j / rate) * Math.exp(-3 * j / rate) * Math.min(1, (rate * .45 - j) / (rate * .1)); });
  const a = await autochart(x, rate); assert.equal(a.length, 10); assert.deepEqual(a.map(n => n.pitch), tune); a.forEach((n, i) => assert(Math.abs(n.t - .3 - i * .5) < .04, n.t));
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', `${__dirname}/../songs/overdrive.mp3`, '-ac', '1', '-ar', '11025', '-f', 'f32le', '-'], { maxBuffer: 1e8 }), y = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const t0 = Date.now(), b = await autochart(y, rate), real = M.songs()[0].parts[0].notes, near = real.filter(n => b.some(m => Math.abs(m.t - n.t) < .06)), same = near.filter(n => b.some(m => Math.abs(m.t - n.t) < .06 && (m.pitch - n.pitch) % 12 === 0));
  console.log(`auto chart of a full mix: ${b.length} notes, ${Date.now() - t0} ms, timing found ${near.length}/${real.length}, right note ${same.length}`); assert(near.length > real.length * .7);
  console.log('music tests passed');
})().catch(e => { console.error(e); process.exit(1); });
