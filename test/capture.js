// Builds a fake sysdiagnose (big filler, long path, split packets, another device) and reads it back.
const { chromium } = require('playwright'), zlib = require('zlib'), fs = require('fs'), assert = require('assert'), path = require('path');
const u16 = n => [n & 255, n >> 8];
function pklg(le) {
  const out = []; let t = 1000;
  const rec = (type, b) => { const h = Buffer.alloc(13), w = (v, o) => le ? h.writeUInt32LE(v, o) : h.writeUInt32BE(v, o); w(b.length + 9, 0); w(t++, 4); w(250000, 8); h[12] = type; out.push(h, Buffer.from(b)); };
  const att = (type, conn, op, handle, val, split) => { const a = [op, ...u16(handle), ...val], l = [...u16(a.length), 4, 0, ...a], cut = split || l.length;
    rec(type, [...u16(conn), ...u16(cut), ...l.slice(0, cut)]); if (split) rec(type, [...u16(conn | 0x1000), ...u16(l.length - cut), ...l.slice(cut)]); };
  rec(1, [0x3e, 19, 1, 0, 0x40, 0, ...Array(13).fill(0)]);
  for (let i = 0; i < 20; i++) att(3, 0x41, 0x1b, 9, [1, 2, 3, 4, 77]); // some other device
  att(2, 0x40, 0x52, 0x12, [0x80, 0x80, 0xf0, 0, 0x12, 1, 0x80, 0xf7]); att(3, 0x40, 0x1b, 0x12, [0xad, 0xe5, 0xf0, 0, 0x12, 0x0e, 3, 0, 0, 0, 0xe5, 0xf7], 6);
  att(3, 0x40, 0x1b, 0x12, [0x80, 0x80, 0x90, 60, 80]); att(2, 0x40, 0x12, 0x12, [0x80, 0x80, 0xa1, 60, 2]);
  return Buffer.concat(out);
}
const entry = (name, data, type = '0') => { const h = Buffer.alloc(512); h.write(name.slice(0, 100), 0); h.write('0000644\0', 100); h.write(data.length.toString(8).padStart(11, '0') + '\0', 124); h.write(type, 156); h.write('ustar\0' + '00', 257); return Buffer.concat([h, data, Buffer.alloc((512 - data.length % 512) % 512)]); };
const tar = (log, big) => { const p = 'sysdiagnose_' + 'x'.repeat(100) + '/logs/Bluetooth/bluetoothd-hci-latest.pklg', kv = ` path=${p}\n`, pax = Buffer.from((kv.length + 3) + kv); return zlib.gzipSync(Buffer.concat([entry('a/filler.bin', Buffer.alloc(big, 7)), ...(log ? [entry('pax', pax, 'x'), entry(p, log)] : []), entry('b/end.txt', Buffer.from('hi')), Buffer.alloc(1024)])); };
(async () => {
  fs.mkdirSync('fix', { recursive: true }); const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.resolve(__dirname, '../capture.html'));
  for (const le of [false, true]) {
    fs.writeFileSync('fix/s.tar.gz', tar(pklg(le), 30e6)); await p.setInputFiles('#f', 'fix/s.tar.gz'); await p.waitForFunction(() => /Done|Could not/.test(msg.textContent)); 
    const t = await p.inputValue('#out').catch(() => ''); if (!le) console.log(await p.textContent('#msg') + '\n' + t);
    assert(/app 12: 80 80 f0 00 12 01/.test(t) && /kbd 12: ad e5 f0 00 12 0e 03 00 00 00 e5 f7/.test(t) && /app 12w: 80 80 a1 3c 02/.test(t)); assert(!/01 02 03 04 4d/.test(t)); // other devices left out
    await p.screenshot({ path: 'capture.png' }); await p.reload();
  }
  fs.writeFileSync('fix/s.tar.gz', tar(null, 1000)); await p.setInputFiles('#f', 'fix/s.tar.gz'); await p.waitForFunction(() => /no Bluetooth log/.test(msg.textContent));
  assert.deepEqual(errs, []); await b.close(); console.log('capture tests passed');
})().catch(e => { console.error(e); process.exit(1); });
