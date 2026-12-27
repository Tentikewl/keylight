// Renders the remixes in src/music.js to songs/<id>.mp3. Needs Playwright and ffmpeg.
// Left channel: the band. Right channel: the lead, so the game can drop the lead when you miss.
const { chromium } = require('playwright'), fs = require('fs'), { execFileSync } = require('child_process'), os = require('os'), path = require('path');
const M = require('./src/music.js'), only = process.argv.slice(2), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kl-'));
(async () => {
  const b = await chromium.launch(); fs.mkdirSync(__dirname + '/songs', { recursive: true });
  await Promise.all(M.REMIXES.filter(r => !only.length || only.includes(r.id)).map(async r => {
    const p = await b.newPage(); await p.addScriptTag({ path: __dirname + '/src/music.js' });
    const tracks = await Promise.all(['band', 'lead'].map(w => p.evaluate(async ([id, w]) => {
      const buf = await Music.render(Music.arrange(Music.REMIXES.find(r => r.id === id)), w), l = buf.getChannelData(0), r = buf.getChannelData(1), o = new Int16Array(l.length);
      let peak = 0; for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i] + r[i]) / 2);
      for (let i = 0; i < l.length; i++) o[i] = (l[i] + r[i]) / 2 / peak * 32000;
      const u = new Uint8Array(o.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
      return [btoa(s), peak];
    }, [r.id, w])));
    const files = tracks.map(([d], i) => { const f = path.join(dir, r.id + i + '.pcm'); fs.writeFileSync(f, Buffer.from(d, 'base64')); return f; }), raw = f => ['-f', 's16le', '-ar', '44100', '-ac', '1', '-i', f];
    execFileSync('ffmpeg', ['-y', '-v', 'error', ...raw(files[0]), ...raw(files[1]), '-filter_complex', '[0][1]join=inputs=2:channel_layout=stereo', '-c:a', 'libmp3lame', '-joint_stereo', '0', '-b:a', '160k', `${__dirname}/songs/${r.id}.mp3`]);
    console.log(r.id, tracks.map(t => t[1].toFixed(2)).join('/'), fs.statSync(`${__dirname}/songs/${r.id}.mp3`).size >> 10, 'KB'); await p.close();
  }));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
