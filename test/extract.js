// Builds a fake app bigger than one part, extracts it in a browser, rejoins the parts and compares every byte.
const { chromium } = require('playwright'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync: run } = require('child_process'), crypto = require('crypto'), assert = require('assert');
(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'extract-')), src = d + '/src';
  const put = (n, b) => { fs.mkdirSync(path.dirname(src + '/' + n), { recursive: true }); fs.writeFileSync(src + '/' + n, b); };
  put('AndroidManifest.xml', 'm'); put('classes.dex', crypto.randomBytes(23e6)); put('classes2.dex', 'hello '.repeat(9999));
  put('lib/arm64-v8a/libapp.so', crypto.randomBytes(3e6)); put('lib/arm64-v8a/libflutter.so', 'skip');
  put('res/pic.png', 'skip'); put('assets/a.js', 'var a');
  run('zip', ['-qr', '../a.apk', '.'], { cwd: src });
  fs.writeFileSync(d + '/bad.apk', fs.readFileSync(d + '/a.apk').subarray(0, 1e6));
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 700 } });
  await p.goto('file://' + path.resolve(__dirname, '../extract.html'));
  await p.setInputFiles('#file', d + '/bad.apk');
  await p.waitForFunction(() => /complete app file/.test(document.getElementById('status').textContent));
  await p.setInputFiles('#file', d + '/a.apk');
  await p.waitForSelector('#out button');
  await p.screenshot({ path: __dirname + '/extract.png' });
  const buttons = await p.$$('#out button'), got = [];
  assert.equal(buttons.length, 2);
  for (const q of buttons) {
    const [dl] = await Promise.all([p.waitForEvent('download'), q.click()]);
    const f = d + '/' + dl.suggestedFilename(); await dl.saveAs(f);
    run('unzip', ['-tq', f]); got.push(run('unzip', ['-p', f], { maxBuffer: 1e9 }));
  }
  fs.writeFileSync(d + '/whole.zip', Buffer.concat(got));
  run('unzip', ['-q', d + '/whole.zip', '-d', d + '/res']);
  for (const n of ['AndroidManifest.xml', 'classes.dex', 'classes2.dex', 'lib/arm64-v8a/libapp.so', 'assets/a.js'])
    assert(fs.readFileSync(d + '/res/' + n).equals(fs.readFileSync(src + '/' + n)), n);
  assert(!fs.existsSync(d + '/res/lib/arm64-v8a/libflutter.so'));
  assert(/res\/pic\.png/.test(fs.readFileSync(d + '/res/listing.txt', 'utf8')));
  await b.close(); console.log('extract tests passed');
})().catch(e => { console.error(e); process.exit(1); });
