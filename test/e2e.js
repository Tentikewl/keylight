const { chromium } = require('playwright'), assert = require('assert'), fs = require('fs'), T = require('./test.js');
const only = process.argv[2]; // 'a' or 'b' runs half
(async () => {
  const wav = (sec, hz) => { const n = 22050 * sec, b = Buffer.alloc(44 + n * 2); b.write('RIFF'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(8000 * Math.sin(i * hz * 6.283 / 22050), 44 + i * 2); return b; };
  fs.mkdirSync('fix/Test Song', { recursive: true }); fs.writeFileSync('fix/Test Song/notes.mid', T.rb); fs.writeFileSync('fix/Test Song/song.ini', '[song]\nname=Folder Song\nartist=Me'); fs.writeFileSync('fix/Test Song/song.wav', wav(7, 220)); fs.writeFileSync('fix/Test Song/vocals.wav', wav(7, 330));
  fs.writeFileSync('fix/pack.sng', T.sng({ name: 'Packed Song', artist: 'P' }, { 'notes.mid': T.rb, 'song.wav': wav(7, 220) }));
  fs.writeFileSync('fix/broken.sng', 'SNGPKGxx');
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 480, height: 300 } }), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.addInitScript(() => {
    window.sent = []; const inp = { id: 'i', name: 'TuPTuP TP-01', state: 'connected' };
    const keys = { id: 'k', name: 'SAM5704', state: 'connected' }; const emit = d => keys.onmidimessage && keys.onmidimessage({ data: Uint8Array.from(d) }); window.emit = emit; window.robot = true;
    const out = { id: 'o', name: 'TuPTuP TP-01', state: 'connected', send(m) { sent.push([...m]);
      if (m[0] === 0xf0 && m[2] === 0x5e) setTimeout(() => emit([0xf0, 0, 0x5e, 1, 0x11, 1, 0, 0, 0, 0, 0, 1, 0, 2, 88, 0xf7]));
      if (robot && m[0] === 0xa1 && m[2] === 2) setTimeout(() => { emit([0x90, m[1], 90]); emit([0x80, m[1], 0]); }, 30); } };
    window.realMidi = 'requestMIDIAccess' in navigator;
    navigator.requestMIDIAccess = async () => ({ inputs: new Map([['i', inp], ['k', keys]]), outputs: new Map([['o', out]]) });
  });
  await p.goto('file://' + require('path').resolve(__dirname, '../index.html'));
  console.log('file:// secure:', await p.evaluate(() => [isSecureContext, realMidi, 'bluetooth' in navigator]));
  await p.click('#pianoTabB'); await p.click('#usb'); await p.waitForFunction(() => /firmware 1.0.2, battery 88/.test(log.textContent));
  await p.click('#t1'); assert(await p.evaluate(() => sent.some(m => m.join() === '161,60,2')));
  await p.click('#t3'); await p.click('#songsTabB');
  await p.setInputFiles('#dir', 'fix'); await p.waitForFunction(() => /3|2 read/.test(scan.textContent));
  console.log('scan:', await p.textContent('#scan')); await p.screenshot({ path: 'home.png' });
  if (only !== 'b') {
  // starter song, robot plays in wait mode
  await p.click('text=Joyful, Joyful'); await p.click('#go'); await p.waitForTimeout(6000); await p.screenshot({ path: 'play.png' });
  await p.waitForFunction(() => /accurate/.test(oh.textContent), null, { timeout: 40000 }); console.log('starter:', await p.textContent('#oh'), await p.textContent('#op'));
  assert.equal(await p.textContent('#oh'), '100% accurate');
  // nobody plays: wait mode must stop, audio must hold
  await p.click('#back'); await p.evaluate(() => { robot = false; }); await p.click('text=Folder Song'); await p.waitForSelector('#play:not([hidden])');
  console.log('parts:', await p.$$eval('#part option', o => o.map(x => x.text))); await p.click('#go'); await p.waitForTimeout(4500);
  let st = await p.evaluate(() => [songT, audio.paused, game.limit()]); console.log('held', st); assert(st[1] && Math.abs(st[0] - st[2]) < .01);
  await p.click('#pause'); await p.click('summary'); await p.check('#karaoke', { timeout: 5000 }); await p.waitForFunction(() => !go.disabled);
  // play-along with audio: clock tracks audio, misses are counted
  await p.click('#perform'); await p.click('#go'); await p.waitForFunction(() => songT > 1.5 && game.misses);
  st = await p.evaluate(() => [songT, audio.currentTime - (wall() - last) / 1000, audio.paused, game.misses]); console.log('along', st); assert(!st[2] && Math.abs(st[0] - st[1]) < .06 && st[3] > 0);
  await p.waitForFunction(() => /accurate/.test(oh.textContent), null, { timeout: 15000 });
  await p.click('#back'); }
  // sng + robot
  if (only !== 'a') { await p.evaluate(() => { robot = true; sent.length = 0; }); await p.click('text=Packed Song'); await p.waitForSelector('#play:not([hidden])'); if (only === 'b') await p.click('summary'); await p.click('#practice'); await p.click('#go');
  await p.waitForFunction(() => /accurate/.test(oh.textContent), null, { timeout: 20000 }); console.log('sng:', await p.textContent('#oh'), await p.textContent('#op'));
  await p.waitForFunction(() => shown.size === 0 && sweepId, null, { timeout: 9000 });
  await p.click('#back'); await p.setViewportSize({ width: 800, height: 360 }); await p.click('text=Twinkle'); await p.click('#go'); await p.waitForTimeout(3000); await p.screenshot({ path: 'phone.png' });
  }
  assert.deepEqual(errs, []); await b.close(); console.log('browser tests passed');
})().catch(e => { console.error(e); process.exit(1); });
