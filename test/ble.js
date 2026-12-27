// Fake Bluetooth keyboard: modern API, then an old API with only writeValue.
const { chromium } = require('playwright'), assert = require('assert');
// A keyboard that only lights keys once it is in follow-the-lights mode, and whose first write hangs.
async function finder(b) {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { window.lit = new Set(); let mode = 0, glow = 1, n = 0;
    const w = v => { if (!n++) return new Promise(() => {}); const m = [...v].slice(2); if (m[0] === 0xf0 && m.slice(1, -1).some(x => x > 127)) return Promise.resolve(); /* like a strict chip: stray byte spoils the command */ if (m[0] === 0xf0 && m[2] === 0x71) mode = m[6]; if (m[0] === 0xf0 && m[2] === 1 && m[3] === 2) glow = m[6]; if (mode && !glow && m[0] === 0xa1) lit.add(m[1]); if (m[0] === 0xa0) m[1] ? lit.delete(m[1]) : lit.clear(); return Promise.resolve(); };
    const ch = { addEventListener() {}, startNotifications: async () => {}, writeValue: w };
    Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => ({ name: 'TuPTuP', addEventListener() {}, gatt: { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => ch }), getPrimaryServices: async () => [{ uuid: '0000ffe0-0000-1000-8000-00805f9b34fb' }] }), disconnect() {} } }) } }); });
  const url = 'file://' + require('path').resolve(__dirname, '../index.html'); await p.goto(url); await p.click('#ble'); await p.waitForSelector('#status.on'); await p.waitForTimeout(1700);
  await p.click('#pianoTabB'); await p.click('#find1'); await p.screenshot({ path: 'finder1.png' }); for (let i = 0; i < 3; i++) { await p.waitForTimeout(500); assert.equal(await p.evaluate(() => lit.size), 0); await p.click('#fno'); }
  await p.waitForFunction(() => lit.size > 5); await p.screenshot({ path: 'finder.png' }); await p.click('#fyes'); await p.waitForTimeout(100);
  const r = await p.textContent('#report'); assert(/follow: YES/.test(r) && /1 failed/.test(r) && /ffe0/.test(r), r); console.log(r);
  await p.click('#songsTabB'); await p.click('text=Twinkle'); await p.click('#go'); await p.waitForFunction(() => lit.has(60)); // the song now lights the next key
  await p.reload(); await p.click('#ble'); await p.waitForSelector('#status.on'); await p.waitForTimeout(1700); await p.click('#pianoTabB'); await p.click('#t1'); await p.waitForFunction(() => lit.has(60)); // remembered
  assert.deepEqual(errs, []);
}
(async () => { const b = await chromium.launch();
 for (const old of [false, true]) { const p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(old => { window.sent = []; let cb; const w = async v => { sent.push([...v]); };
   const ch = { addEventListener: (_, f) => cb = f, startNotifications: async () => {}, ...(old ? { writeValue: w } : { properties: { writeWithoutResponse: true }, writeValueWithoutResponse: w }) };
   window.key = p => cb({ target: { value: new DataView(Uint8Array.from([128, 128, 0x90, p, 80]).buffer) } });
   Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => ({ name: 'TuPTuP', addEventListener() {}, gatt: { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => ch }) }), disconnect() {} } }) } }); }, old);
  await p.goto('file://' + require('path').resolve(__dirname, '../index.html')); await p.click('#ble'); await p.waitForSelector('#status.on'); await p.click('#pianoTabB'); await p.click('#t1'); await p.waitForTimeout(100);
  assert(await p.evaluate(() => sent.some(m => m.slice(2).join() === '161,60,2'))); await p.evaluate(() => key(64)); assert.equal(await p.textContent('#log'), 'You pressed E4'); assert(/1 notes heard, last one E4/.test(await p.textContent('#heard'))); assert.equal(await p.textContent('#raw'), '80 80 90 40 50');
  await p.click('#songsTabB'); await p.click('text=Twinkle'); await p.click('#go'); await p.waitForFunction(() => songT === 0); await p.evaluate(() => key(77)); await p.waitForFunction(() => game.wrong === 1); assert.deepEqual(await p.evaluate(() => [game.hits, game.score, songT]), [0, 0, 0]); await p.evaluate(() => key(60)); await p.waitForFunction(() => game.hits === 1 && songT > 0.3);
  assert.deepEqual(errs, []); await p.close(); }
 await finder(b); await b.close(); console.log('bluetooth tests passed'); })().catch(e => { console.error(e); process.exit(1); });
