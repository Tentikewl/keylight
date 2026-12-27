// Fake Bluetooth keyboard: modern API, then an old API with only writeValue.
const { chromium } = require('playwright'), assert = require('assert');
(async () => { const b = await chromium.launch();
 for (const old of [false, true]) { const p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(old => { window.sent = []; let cb; const w = async v => { sent.push([...v]); };
   const ch = { addEventListener: (_, f) => cb = f, startNotifications: async () => {}, ...(old ? { writeValue: w } : { properties: { writeWithoutResponse: true }, writeValueWithoutResponse: w }) };
   window.key = p => cb({ target: { value: new DataView(Uint8Array.from([128, 128, 0x90, p, 80]).buffer) } });
   Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => ({ name: 'TuPTuP', addEventListener() {}, gatt: { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => ch }) }), disconnect() {} } }) } }); }, old);
  await p.goto('file://' + require('path').resolve(__dirname, '../index.html')); await p.click('#ble'); await p.waitForSelector('#status.on'); await p.click('#t1'); await p.waitForTimeout(100);
  assert(await p.evaluate(() => sent.some(m => m.slice(2).join() === '161,60,2'))); await p.evaluate(() => key(64)); assert.equal(await p.textContent('#log'), 'You pressed E4'); assert.deepEqual(errs, []); await p.close(); }
 await b.close(); console.log('bluetooth tests passed'); })().catch(e => { console.error(e); process.exit(1); });
