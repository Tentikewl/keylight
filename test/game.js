// The arcade game on a fake TS01: remix audio, scoring, overdrive, colours, saved songs, auto charting, piano speaker.
const { chromium } = require('playwright'), assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path'), root = path.resolve(__dirname, '..');
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'audio/mpeg' }); fs.createReadStream(f).pipe(r); });
const fake = () => {
  window.lit = new Map(); window.seen = new Set(); window.midi = []; window.sys = []; let buf = [], cb;
  window.key = (n, on = true) => cb({ target: { value: new DataView(Uint8Array.from([0xbe, 0x93, on ? 0x90 : 0x80, n, 30]).buffer) } });
  const got = v => { const a = [...v]; if (!buf.length && a[0] !== 0xf0) { while (a.length) midi.push(a.splice(0, a[0] >> 4 === 12 ? 2 : 3)); return; } buf.push(...a); if (buf.at(-1) !== 0xf7) return; const m = buf; buf = []; sys.push(m);
    if (m[2] === 5 && m[3] === 14) { lit.clear(); for (let i = 0; i < m[5]; i++) { const n = m[6 + i * 3] | m[7 + i * 3] << 7; lit.set(n & 127, n >> 7); seen.add(n >> 7); } } };
  const ch = { addEventListener: (_, f) => cb = f, startNotifications: async () => {}, properties: { write: true, writeWithoutResponse: true, notify: true }, writeValueWithResponse: async v => { got(v); await new Promise(r => setTimeout(r, 20)); }, writeValueWithoutResponse: async v => got(v) };
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => ({ name: 'TuPTuP TS01-MIDI', addEventListener() {}, gatt: { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => ch }) }), disconnect() {} } }) } });
  // a robot that plays the right note on time
  window.robot = () => setInterval(() => { if (running && !game.wait && game.next && songT >= game.next.t - 0.02) for (const n of [...game.next.notes]) if (!n.state) { key(n.pitch); setTimeout(() => key(n.pitch, false), Math.max(30, n.d * 900)); } }, 4);
};
(async () => {
  await new Promise(r => srv.listen(0, r)); const url = `http://localhost:${srv.address().port}/`, b = await chromium.launch(), errs = [];
  const open = async (w, h, scale = 1) => { const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: true }), p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(fake); await p.addInitScript(() => { for (const [k, v] of [['practice', false], ['routeSet', true], ['route', 'phone']]) if (localStorage.getItem('kl.' + k) === null) localStorage.setItem('kl.' + k, JSON.stringify(v)); }); await p.goto(url); await p.click('#ble'); await p.waitForSelector('#status.on'); return p; };
  const shots = process.argv[2];
  const play = async p => { // robot plays well enough for overdrive, then the player stops
    await p.click('text=Overdrive'); await p.waitForSelector('#go:not([disabled])'); if (shots) await p.screenshot({ path: shots + '/ready.png' });
    await p.selectOption('#level', 'hard'); await p.evaluate(() => { window.bot = robot(); }); await p.click('#go');
    await p.waitForFunction(() => songT > 4); const st = await p.evaluate(() => [songT, audio.currentTime - (wall() - last) / 1000, audio.paused]); assert(!st[2] && Math.abs(st[0] - st[1]) < 0.08, st.join());
    await p.evaluate(() => { const x = document.createElement('canvas'); x.width = x.height = 8; const q = x.getContext('2d', { willReadFrequently: true }), d = stage.draw; let i = 0; window.white = 0; stage.draw = s => { d(s); if (++i % 6) return; q.drawImage(cv, 0, 0, 8, 8); const c = q.getImageData(0, 0, 8, 3).data; let n = 0; for (let j = 0; j < c.length; j += 4) if (c[j] + c[j + 1] + c[j + 2] > 740) n++; white = Math.max(white, n); }; });
    await p.waitForFunction(() => game.over(songT), null, { timeout: 50000 }); await p.waitForTimeout(1200); if (shots) await p.screenshot({ path: shots + '/drive.png' });
    const g = await p.evaluate(() => [game.hits, game.misses, game.multiplier(songT), [...seen], sys.map(m => m.slice(2, 6).join())]);
    console.log('hits, misses, multiplier', g.slice(0, 3)); assert(g[0] > 30 && g[2] >= 2, 'overdrive'); assert(await p.evaluate(() => white) < 10, 'the sky went white'); assert([3, 4].every(c => g[3].includes(c)) && g[3].every(c => c === 3 || c === 4), 'light colours ' + g[3]); assert(g[4].includes('16,14,3,64'), 'song tone');
    await p.evaluate(() => { clearInterval(bot); audio.currentTime = songT = length - 3; }); await p.waitForFunction(() => /accurate/.test(oh.textContent), null, { timeout: 15000 }); if (shots) await p.screenshot({ path: shots + '/end.png' });
    assert(await p.evaluate(() => best['Overdrive|hard'].score === game.score)); await p.click('#back'); await p.waitForSelector('#home:not([hidden])'); if (shots) await p.screenshot({ path: shots + '/home.png' });
  };
  const store = async p => { // an MP3 is charted, saved, and still there after a reload; then removed
    await p.setInputFiles('#files', { name: 'My Banger.mp3', mimeType: 'audio/mpeg', buffer: fs.readFileSync(root + '/songs/bumblebee.mp3') }); await p.waitForFunction(() => /1 read/.test(scan.textContent), null, { timeout: 30000 });
    await p.reload(); await p.click('text=My Banger'); await p.waitForSelector('#play:not([hidden])'); assert(await p.evaluate(() => game.total > 40 && !game.wait && audio.duration > 40));
    await p.click('#go'); await p.waitForFunction(() => songT > 0.5 && !audio.paused); await p.click('#pause'); await p.click('#back');
    p.on('dialog', d => d.accept()); await p.click('.del'); await p.waitForFunction(() => !/My Banger/.test(songs.textContent)); await p.reload(); await p.waitForTimeout(400); assert(!/My Banger/.test(await p.textContent('#songs')));
  };
  const speaker = async p => { // the piano plays the band, the screen piano works, misses count
    await p.click('#pianoTabB'); await p.selectOption('#route', 'piano'); if (shots) await p.screenshot({ path: shots + '/piano.png', fullPage: true });
    await p.click('#songsTabB'); await p.click('text=Mountain King'); await p.waitForSelector('#play:not([hidden])'); await p.click('summary'); await p.selectOption('#accept', 'exact'); await p.click('#go'); await p.waitForFunction(() => songT > 1.2);
    assert(await p.evaluate(() => audio === null && midi.filter(m => m[0] === 0x91).length > 3)); await p.waitForFunction(() => sys.some(m => m[2] === 0x30 && m[5] === 1), null, { timeout: 20000 }); if (shots) await p.screenshot({ path: shots + '/king.png' });
    await p.waitForFunction(() => game.misses > 1); const hits = await p.evaluate(() => game.hits);
    for (let i = 0; i < 40 && await p.evaluate(() => game.hits) === hits; i++) { const q = await p.evaluate(() => { const n = game.next; return n && Math.abs(n.t - songT) < 0.12 ? stage.keyScreen(n.notes[0].pitch) : null; }); if (q) await p.touchscreen.tap(q.x, q.y); await p.waitForTimeout(25); }
    assert(await p.evaluate(() => game.hits) > hits, 'tapping the screen');
  };
  const timing = async p => { await p.click('#pianoTabB'); await p.click('#calib'); await p.waitForFunction(() => taps && taps.at.length > 1); await p.evaluate(() => { let n = 0; const id = setInterval(() => { if (!taps) return clearInterval(id); if (taps.at.length > n) { n = taps.at.length; setTimeout(() => key(60), 120); } }, 5); }); await p.waitForFunction(() => /Saved/.test(calibMsg.textContent), null, { timeout: 15000 }); const v = await p.evaluate(() => +sync.value); console.log('calibrated', v); assert(v > 100 && v < 170); };
  const holds = async p => { // let the first long note go early, hold the second one properly; the piano key stays lit while held
    await p.click('text=Mountain King'); await p.waitForSelector('#play:not([hidden])'); await p.selectOption('#level', 'easy');
    await p.evaluate(() => { let c = 0; window.kept = new Set(); setInterval(() => { for (const k of holding.keys()) if (lit.has(k)) kept.add(k); if (!running || !game.next || songT < game.next.t - 0.02) return; const n = game.next.notes[0], long = n.d >= Stage.HOLD; key(n.pitch); if (!long || c++ === 0) setTimeout(() => key(n.pitch, false), 150); else setTimeout(() => key(n.pitch, false), n.d * 1000 + 400); }, 5); });
    await p.click('#go'); await p.waitForFunction(() => { const l = game.groups.flatMap(g => g.notes).filter(n => n.d >= Stage.HOLD); return l[0].drop && l.slice(1).some(n => n.held); }, null, { timeout: 45000 }); assert(await p.evaluate(() => kept.size > 0), 'held key stays lit');
    assert.equal(await p.evaluate(() => stage.probe()), 0);
  };
  const slow = async p => { // half speed: a real slowed copy, same pitch, and a clock that never jumps
    const f = await p.evaluate(async () => { const n = 48000, x = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 2 * Math.PI * 440 / 48000)), [y] = await stretch(x, x, 0.5); let c = 0, low = 9; for (let i = 4096; i < y.length - 4096; i++) if (y[i - 1] < 0 && y[i] >= 0) c++; for (let i = 4096; i < y.length - 4096; i += 1024) low = Math.min(low, Math.max(...y.subarray(i, i + 1024))); return [y.length / n, c / (y.length - 8192) * 48000, low]; });
    assert(f[0] === 2 && Math.abs(f[1] - 440) < 5 && f[2] > 0.8, 'stretch ' + f);
    await p.click('text=Mountain King'); await p.waitForSelector('#play:not([hidden])'); const full = await p.evaluate(() => audioEnd()); await p.click('summary'); const t0 = Date.now(); await p.selectOption('#speed', '0.5'); await p.waitForFunction(() => stretched === 0.5 && audio && !go.disabled, null, { timeout: 40000 }); console.log('slow copy took', Date.now() - t0, 'ms');
    assert(Math.abs(await p.evaluate(() => audioEnd()) - full) < 0.2);
    await p.evaluate(() => { window.steps = []; let a = 0; const d = stage.draw; stage.draw = s => { d(s); if (running && songT > 1.5 && a) steps.push([songT - a, s.dt]); a = songT; }; }); await p.click('#go'); await p.waitForFunction(() => songT > 5, null, { timeout: 40000 });
    const q = await p.evaluate(() => [audio.playbackRate, Math.max(...steps.map(([x, d]) => x / d)), Math.min(...steps.map(([x, d]) => x / d)), audioAt() - songT, steps.length]); console.log('speed range', q); assert(q[0] === 1 && q[1] < 0.65 && q[2] > 0.35 && Math.abs(q[3]) < 0.25, 'smooth ' + q);
  };
  const jobs = { slow: [320, 400], holds: [390, 500], play: [390, 844], store: [390, 844], speaker: [844, 390], timing: [390, 844] }, fns = { slow, holds, play, store, speaker, timing };
  await Promise.all(Object.entries(jobs).filter(([k]) => !process.argv[3] || process.argv[3].split(',').includes(k)).map(async ([k, [w, h]]) => { try { await fns[k](await open(w, h)); console.log(k, 'ok'); } catch (e) { errs.push(`${k}: ${e.message}`); } }));
  await b.close(); srv.close(); assert.deepEqual(errs, []); console.log('game tests passed');
})().catch(e => { console.error(e); process.exit(1); });
