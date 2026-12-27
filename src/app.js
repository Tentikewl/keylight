'use strict';
const C = window.Core, $ = id => document.getElementById(id), wall = () => performance.now();
let toastT; const toast = s => { $('toast').textContent = s; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 5000); };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('kl.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('kl.' + k, JSON.stringify(v)); } catch {} } };
let lo = store.get('lo', 48), hi = store.get('hi', 84), lightShift = store.get('shift', 0);

// ---------- keyboard connection ----------
const kb = { out: null, kind: '', close: null, ts: false };
let way = C.LIGHT_WAYS.find(w => w.id === store.get('way', 'direct')) || C.LIGHT_WAYS[0];
const info = {}; // what the keyboard and browser told us, for the light finder's report
const freshInfo = () => Object.assign(info, { name: '', services: '', props: '', sent: 0, failed: 0, error: '', notes: 0, packets: 0, raw: [], hello: 'no answer', other: [], litOk: 0, litNo: 0 });
freshInfo();
let queue = Promise.resolve();
function send(msg) { if (kb.out && msg) kb.out(msg); }
// The TS and TP keyboards need different messages for the same thing. Unsupported ones are skipped.
function ctl(name, v) { const f = (kb.ts ? C.TS : C.MSG)[name]; if (f) send(f(v)); }
function guide(on) { if (kb.ts) send(C.TS.guide(on)); else if (way.mode) send(C.MSG[way.mode](on)); }
const TP_ONLY = ['find1', 'soundL', 'volL'], menus = {};
function showMenus() {
  for (const id of TP_ONLY) $(id).hidden = kb.ts;
  for (const [id, n, label] of [['theme', 6, 'Theme'], ['effect', 3, 'Effect']]) {
    menus[id] ??= $(id).innerHTML;
    $(id).innerHTML = kb.ts ? '<option value="">Leave as is</option>' + Array.from({ length: n }, (_, i) => `<option value="${i + 1}">${label} ${i + 1}</option>`).join('') : menus[id];
  }
}
function connected(out, name, kind, close) {
  kb.ts = C.isTs(name); showMenus(); kb.out = out; kb.kind = kind; kb.close = close; shown.clear();
  $('status').textContent = `Connected: ${name}`; $('status').className = 'on';
  $('ble').hidden = $('usb').hidden = true; $('drop').hidden = false;
  info.name = `${name} (${kind})`; ctl('hello'); guide(true); ctl('allOff'); showHeard();
}
function disconnected(why) {
  kb.out = kb.close = null; shown.clear();
  $('status').textContent = why || 'Keyboard not connected'; $('status').className = '';
  $('ble').hidden = $('usb').hidden = false; $('drop').hidden = true; showHeard();
}
$('drop').onclick = () => { lightsOff(); guide(false); const c = kb.close; queue.then(() => { c && c(); disconnected(); }); };
const SVC = '03b80e5a-ede8-4b33-a751-6ce34ec4c700', CHR = '7772e5db-3868-4112-a1a9-f2669d106bf3';
// Services cheap Bluetooth chips often use for private commands. Only listed in the report, never written to.
const OTHER = [0xffe0, 0xfff0, 0xff00, 0xae00, 0xae30, 0x180a, 0x180f].map(n => `0000${n.toString(16)}-0000-1000-8000-00805f9b34fb`).concat('6e400001-b5a3-f393-e0a9-e50e24dcca9e');
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('no reply from Bluetooth')), ms))]);
$('ble').onclick = async () => {
  if (!navigator.bluetooth) return toast('This browser has no Bluetooth access. Use Chrome on a computer or Android phone, or Bluefy on iPhone.');
  try {
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC] }, { namePrefix: 'Tu' }, { namePrefix: 'TS' }, { namePrefix: 'TP' }], optionalServices: [SVC, ...OTHER] });
    $('status').textContent = 'Connecting…'; freshInfo();
    const server = await dev.gatt.connect(), ch = await (await server.getPrimaryService(SVC)).getCharacteristic(CHR);
    // The TS01 in Bluefy delivers its keys on a second channel, so every channel is decoded.
    // If the same packet arrives on two channels, only the first copy counts.
    const recent = [];
    const read = (c, main) => {
      const dec = new C.BleDecoder(onMidi);
      return e => {
        const v = (e.target && e.target.value) || c.value; if (!v) return;
        const b = new Uint8Array(v.buffer || v, v.byteOffset || 0, v.byteLength), id = b.join(), now = wall();
        while (recent.length && now - recent[0].t > 200) recent.shift();
        const copy = recent.findIndex(r => r.id === id && r.c !== c); if (copy >= 0) return void recent.splice(copy, 1);
        recent.push({ id, c, t: now }); heard(b, main ? '' : 'other channel '); dec.push(b);
      };
    };
    ch.addEventListener('characteristicvaluechanged', read(ch, true));
    await ch.startNotifications();
    const pr = ch.properties; info.props = pr ? ['read', 'write', 'writeWithoutResponse', 'notify'].filter(k => pr[k]).join(' ') : 'not reported';
    // Some browsers may only have the older writeValue, or no properties list.
    const write = p => {
      const fast = (!pr || pr.writeWithoutResponse !== false);
      if (fast && ch.writeValueWithoutResponse) return ch.writeValueWithoutResponse(p);
      return !fast && ch.writeValueWithResponse ? ch.writeValueWithResponse(p) : ch.writeValue(p);
    };
    dev.addEventListener('gattserverdisconnected', () => disconnected('Keyboard disconnected'), { once: true });
    const bare = C.isTs(dev.name), careful = bare && pr && pr.write && ch.writeValueWithResponse; // wait for each command to arrive
    connected(msg => {
      for (const p of bare ? C.tsPackets(msg) : C.blePackets(msg, Math.floor(wall()) & 8191))
        queue = queue.then(() => within(careful && msg[0] === 0xf0 ? ch.writeValueWithResponse(p) : write(p), 1500)).then(() => { info.sent++; }, e => { info.failed++; info.error = e.message; });
    },
      dev.name || 'keyboard', 'ble', () => dev.gatt.disconnect());
    listenElsewhere(server, ch, read);
    if (server.getPrimaryServices) within(server.getPrimaryServices(), 4000).then(l => { info.services = l.map(s => String(s.uuid).replace(/^0000|-0000-1000-8000-00805f9b34fb$/g, '')).join(', '); }).catch(() => { info.services = 'could not list'; });
  } catch (e) { disconnected(); if (e.name !== 'NotFoundError') toast('Bluetooth failed: ' + e.message + '. Close the TuPTuP app on every phone nearby and try again.'); }
};
$('usb').onclick = async () => {
  if (!navigator.requestMIDIAccess) return toast('This browser has no MIDI access. Use Chrome or Edge on a computer or Android phone.');
  try {
    let acc, sysex = true;
    try { acc = await navigator.requestMIDIAccess({ sysex: true }); } catch { sysex = false; acc = await navigator.requestMIDIAccess(); }
    // The TS01 shows up as two ports: "TupTup TS01-MIDI" and "SAM5704", with the keys on the second. Use both.
    const ports = m => { const l = [...m.values()].filter(p => p.state === 'connected' && !/through/i.test(p.name)), ours = l.filter(p => /tup|ts-?01|tp-?01|xinghai|sam57/i.test(p.name)); return ours.length ? ours : l.slice(0, 1); };
    const ins = ports(acc.inputs), outs = ports(acc.outputs);
    if (!ins.length) return toast('No USB keyboard found. Use a cable that carries data, not a charge-only one.');
    freshInfo(); const o = outs.length;
    for (const i of ins) i.onmidimessage = e => { if (e.data[0] < 0xf8) heard(e.data, ''); onMidi([...e.data]); };
    acc.onstatechange = e => { if (ins.some(i => i.id === e.port.id) && e.port.state === 'disconnected') disconnected('Keyboard unplugged'); };
    connected(msg => { if (sysex || msg[0] !== 0xf0) for (const p of outs) try { p.send(msg); info.sent++; } catch (e) { info.failed++; info.error = e.message; } }, ins.map(i => i.name).join(' + '), 'usb', () => { for (const i of ins) i.onmidimessage = null; acc.onstatechange = null; });
    if (!o) toast('Connected, but this keyboard does not accept messages over USB, so lights will not work. Try Bluetooth.');
  } catch (e) { toast('USB MIDI failed: ' + e.message); }
};
// Keys might be reported on a second channel. This only listens; it never writes there.
async function listenElsewhere(server, main, read) {
  try {
    for (const s of await within(server.getPrimaryServices(), 4000)) for (const c of await within(s.getCharacteristics(), 4000)) {
      if (String(c.uuid) === String(main.uuid) || !c.properties || !c.properties.notify) continue;
      c.addEventListener('characteristicvaluechanged', read(c, false)); await within(c.startNotifications(), 3000).catch(() => {});
    }
  } catch { /* the browser cannot list them */ }
}
function heard(b, from) {
  const h = [...b].indexOf(0xf0); if (kb.ts && h >= 0 && (C.parseTs([...b].slice(h)) || {}).light !== undefined) return; // light confirmations are counted, not listed
  info.packets++; info.raw.push(from + [...b].slice(0, 20).map(x => x.toString(16).padStart(2, '0')).join(' ')); if (info.raw.length > 6) info.raw.shift();
  showHeard();
}
function showHeard() {
  $('heard').textContent = !kb.out ? 'Connect your keyboard, then press a few keys.'
    : info.notes ? `Working. ${info.notes} notes heard, last one ${C.noteName(info.last)}.`
    : kb.ts && info.litOk ? 'The keyboard is accepting light commands. No piano keys heard yet, so press a few.'
    : info.packets ? 'Something arrived, but Keylight does not understand it yet. Send a screenshot of this box.' : 'Nothing heard yet. Press a few keys.';
  $('raw').textContent = [...(kb.ts && kb.out ? [`Firmware: ${info.hello}. Lights: ${info.litOk} accepted, ${info.litNo} refused. Sent: ${info.sent}, failed: ${info.failed}.`] : []), ...info.raw].join('\n');
}
function onMidi(m) {
  const st = m[0] & 0xf0;
  if (st === 0x90 && m[2]) { info.notes++; info.last = m[1]; showHeard(); keyDown(m[1], true); }
  else if (st === 0x80 || st === 0x90) keyUp(m[1]);
  else if (kb.ts) {
    const r = C.parseTs(m); if (!r) return;
    if (r.firmware) info.hello = r.firmware; else info[r.light ? 'litOk' : 'litNo']++;
    showHeard();
  } else { const h = C.parseHello(m); if (h) info.hello = `firmware ${h.firmware}`; else if (info.other.length < 6 && m[0] !== 0xb0) info.other.push(m.slice(0, 20).map(x => x.toString(16).padStart(2, '0')).join(' ')); if (h) $('log').textContent = `Keyboard answered: firmware ${h.firmware}, battery ${h.battery}%. `; }
}
// Only differences are sent, so Bluetooth is not flooded.
const shown = new Map(); let sweepId = 0;
function showLights(want) {
  if (kb.ts) {
    if (want.size === shown.size && [...want].every(([p, c]) => shown.get(p) === c)) return;
    shown.clear(); for (const [p, c] of want) shown.set(p, c);
    return send(C.TS.lights([...want].map(([p, c]) => [p + lightShift, c])));
  }
  for (const p of [...shown.keys()]) if (!want.has(p)) { send(C.encodeLight(way, p + lightShift, 0)); shown.delete(p); }
  for (const [p, c] of want) if (shown.get(p) !== c) { send(C.encodeLight(way, p + lightShift, c)); shown.set(p, c); }
}
function lightsOff() { if (!kb.ts && way.enc !== 'light') showLights(new Map()); shown.clear(); ctl('allOff'); }
const needKb = f => () => kb.out ? f() : toast('Connect your keyboard first.');
function useWay(w) {
  if (w === way) return;
  lightsOff(); if (way.mode) send(C.MSG[way.mode](false));
  way = w; if (way.mode) send(C.MSG[way.mode](true));
}

// ---------- light finder ----------
const CHECKS = [
  { id: 'sound', ask: 'Play a few piano keys now. Does it sound like an organ instead of its normal sound?', yes: 'Yes, organ', no: 'No, same sound', run: () => { useWay(C.LIGHT_WAYS[0]); send(C.MSG.sound(16)); } },
  { id: 'glow off', ask: 'Watch for five seconds. The glow should start moving, then go dark. Did it change at all?', yes: 'Yes, it changed', no: 'No, same as before', run: async id => { send(C.MSG.sound(0)); send(C.MSG.theme(6)); send(C.MSG.effect(3)); await nap(3000); if (id === sweepId) send(C.MSG.effect(0)); } },
  ...C.LIGHT_WAYS.map(w => ({ id: w.id, way: w, ask: 'Every C and G should turn green, then red, then blue. Did only some keys change?', yes: 'Yes, some changed', no: 'No, nothing changed' })),
  // Some light-up keyboards show notes sent on another channel. A yes here is only noted in the report.
  { id: 'channels', ask: 'This plays notes for about ten seconds. Do any single keys light up?', yes: 'Yes, some lit', no: 'No, none', run: async id => {
    for (let ch = 1; ch < 16 && id === sweepId; ch++) { for (const v of [0x90, 0x80]) { for (const p of [60, 64, 67]) send([v | ch, p, v === 0x90 ? 60 : 0]); await nap(v === 0x90 ? 500 : 120); } }
  } },
];
let step = -1; const answers = [];
const nap = ms => new Promise(r => setTimeout(r, ms));
async function tryWay() {
  const id = ++sweepId, k = CHECKS[step];
  $('fh').textContent = `Test ${step + 1} of ${CHECKS.length}`; $('fp').textContent = k.ask; $('fyes').textContent = k.yes; $('fno').textContent = k.no;
  $('fyes').hidden = $('fno').hidden = $('fagain').hidden = $('fstop').hidden = false; $('report').hidden = $('fcopy').hidden = true;
  if (!k.way) return k.run(id);
  useWay(k.way); await nap(250); if (id !== sweepId) return;
  send(C.MSG.effect(0)); await nap(150); if (id !== sweepId) return; // a background effect can hide single-key lights
  // Every C and G across the keyboard, so an octave mix-up cannot hide a working light.
  for (const c of [2, 1, 3]) { const m = new Map(); for (let p = 36; p <= 96; p++) if (p % 12 === 0 || p % 12 === 7) m.set(p, c); showLights(m); await nap(900); if (id !== sweepId) return; }
  lightsOff();
}
$('find1').onclick = needKb(() => { answers.length = 0; step = 0; $('finder').hidden = false; tryWay(); });
$('fagain').onclick = needKb(() => tryWay());
function answer(yes) {
  const k = CHECKS[step]; answers.push(`${k.id}: ${yes ? 'YES' : 'no'}`);
  if (yes && k.way) endFinder(k.way); else if (++step < CHECKS.length) tryWay(); else endFinder(null);
}
$('fno').onclick = needKb(() => answer(false)); $('fyes').onclick = needKb(() => answer(true));
$('fstop').onclick = () => endFinder(null);
function endFinder(w) {
  sweepId++; lightsOff(); useWay(w || C.LIGHT_WAYS[0]); store.set('way', way.id);
  $('fh').textContent = w ? 'Found it' : 'No lights yet';
  $('fp').textContent = w ? 'Saved. Now press Light middle C. If the wrong key lights, change the octave menu below.' : 'Press a few piano keys, then tap Refresh and send a screenshot of this report.';
  $('fyes').hidden = $('fno').hidden = $('fagain').hidden = $('fstop').hidden = true; $('fcopy').hidden = $('report').hidden = false; showReport();
}
function showReport() {
  $('report').textContent = [`Keyboard: ${info.name}`, `Hello: ${info.hello}`, `Notes received: ${info.notes}`, `Messages: ${info.sent} sent, ${info.failed} failed${info.error ? ` (${info.error})` : ''}`,
    `Channel: ${info.props || 'USB'}`, `Services: ${info.services || 'none listed'}`, `Tests: ${answers.join(', ') || 'none'}`, `Other data: ${info.other.join(' | ') || 'none'}`].join('\n');
}
$('fcopy').onclick = showReport;
async function sweep() {
  const id = ++sweepId;
  for (let p = lo; p <= hi && id === sweepId; p++) { showLights(new Map([0, 1, 2, 3, 4, 5, 6].filter(i => p - i >= lo).map(i => [p - i, i + 1]))); await new Promise(r => setTimeout(r, 35)); }
  if (id === sweepId) lightsOff();
}
$('t1').onclick = needKb(() => { sweepId++; ctl('effect', 0); showLights(new Map([[60, C.COLOR.green]])); });
$('t2').onclick = needKb(sweep);
$('t3').onclick = needKb(() => { sweepId++; lightsOff(); });
$('shift').value = lightShift; $('shift').onchange = e => { lightsOff(); lightShift = +e.target.value; store.set('shift', lightShift); };
for (const k of ['sound', 'theme', 'effect']) $(k).onchange = e => { if (e.target.value !== '') needKb(() => ctl(k, +e.target.value))(); };
$('vol').onchange = e => needKb(() => ctl('volume', +e.target.value))();
let learn = null;
const showRange = () => $('range').textContent = `${C.noteName(lo)} to ${C.noteName(hi)}`;
showRange();
$('learn').onclick = () => { learn = []; $('log').textContent = 'Press the lowest key, then the highest key.'; };

// ---------- playing keys ----------
const held = new Set();
function keyDown(p, fromKb) {
  held.add(p);
  if (learn) {
    learn.push(p);
    if (learn.length === 2) {
      const [a, b] = learn.sort((x, y) => x - y); learn = null;
      if (b - a < 11) $('log').textContent = 'That is less than one octave. Press “Set key range” to try again.';
      else { lo = a; hi = b; store.set('lo', lo); store.set('hi', hi); showRange(); $('log').textContent = 'Key range saved.'; }
    }
  } else if (!$('home').hidden) $('log').textContent = `You pressed ${C.noteName(p)}`;
  if (!fromKb) blip(p, 0.5, 0.2);
  if (game && running) game.press(p, songT, wall());
}
const keyUp = p => held.delete(p);
const PC = 'awsedftgyhujkolp';
addEventListener('keydown', e => {
  if ($('play').hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /SELECT|INPUT/.test(e.target.tagName)) return;
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); $(running ? 'pause' : 'go').click(); return; }
  const i = PC.indexOf(e.key.toLowerCase()); if (i >= 0) keyDown(60 + i);
});
addEventListener('keyup', e => { const i = PC.indexOf(e.key.toLowerCase()); if (i >= 0) keyUp(60 + i); });

// ---------- sound ----------
let ac; const audioCtx = () => { ac ||= new (window.AudioContext || webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; };
function blip(p, d, vol, drum) {
  const a = audioCtx(), t = a.currentTime, g = a.createGain(), o = a.createOscillator();
  o.type = 'triangle'; o.frequency.value = drum ? 90 : 440 * 2 ** ((p - 69) / 12);
  const len = drum ? 0.08 : Math.min(d, 4);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(vol * 0.3, t + 0.02 + len * 0.7); g.gain.linearRampToValueAtTime(0, t + 0.05 + len);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.1 + len);
}
async function mix(files, names) { // several stems -> one WAV, so speed changes keep pitch and stems cannot drift
  if (names.length === 1) return new Blob([await files.get(names[0])()]);
  const a = audioCtx(); let L = new Float32Array(0), R = L;
  const grow = (x, n) => { if (x.length >= n) return x; const y = new Float32Array(n); y.set(x); return y; };
  let ok = 0;
  for (const n of names) {
    let buf; try { buf = await a.decodeAudioData((await files.get(n)()).slice().buffer); } catch { continue; }
    ok++; L = grow(L, buf.length); R = grow(R, buf.length);
    const l = buf.getChannelData(0), r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
    for (let i = 0; i < l.length; i++) { L[i] += l[i]; R[i] += r[i]; }
  }
  if (!ok) throw new Error('This browser cannot play the audio in this song');
  let peak = 1; for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const n = L.length, b = new ArrayBuffer(44 + n * 4), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, a.sampleRate, true); v.setUint32(28, a.sampleRate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
  const s = new Int16Array(b, 44); for (let i = 0; i < n; i++) { s[2 * i] = L[i] / peak * 32767; s[2 * i + 1] = R[i] / peak * 32767; }
  return new Blob([b], { type: 'audio/wav' });
}

// ---------- library ----------
const lib = C.STARTERS.map(s => ({ title: s.title, artist: s.artist, kind: 'melody', song: s }));
const bytes = f => async () => new Uint8Array(await f.arrayBuffer());
const KIND = { melody: 'Sung melody', piano: 'Piano notes', fret: 'Rhythm only' };
function draw() {
  const q = $('find').value.toLowerCase(), real = $('realOnly').checked;
  const list = lib.filter(s => (!real || s.kind !== 'fret') && `${s.title} ${s.artist}`.toLowerCase().includes(q));
  $('songs').replaceChildren(...list.slice(0, 400).map(s => {
    const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('span'), n = document.createElement('b'), a = document.createElement('small'), k = document.createElement('span');
    t.className = 't'; n.textContent = s.title; a.textContent = s.artist || 'Unknown artist'; k.className = 'k ' + s.kind; k.textContent = KIND[s.kind];
    t.append(n, a); b.append(t, k); b.onclick = () => openSong(s); li.append(b); return li;
  }));
  if (!list.length) { const li = document.createElement('li'); li.textContent = 'No songs match.'; li.style.padding = '14px 6px'; $('songs').append(li); }
  else if (list.length > 400) { const li = document.createElement('li'); li.textContent = `Showing 400 of ${list.length}. Search to narrow it down.`; $('songs').append(li); }
}
$('find').oninput = $('realOnly').onchange = draw;
async function addFiles(fileList) {
  const dirs = new Map(), jobs = [];
  for (const f of fileList) { const path = f.webkitRelativePath || f.name, d = path.slice(0, path.lastIndexOf('/') + 1); (dirs.get(d) || dirs.set(d, []).get(d)).push(f); }
  for (const [d, fs] of dirs) {
    const notes = fs.find(f => /^notes\.(mid|chart)$/i.test(f.name));
    if (notes) jobs.push({ name: d.split('/').at(-2) || 'Song', open: async () => ({ meta: {}, files: new Map(fs.map(f => [f.name.toLowerCase(), bytes(f)])) }) });
    for (const f of fs) {
      const name = f.name.replace(/\.[^.]+$/, '');
      if (/\.sng$/i.test(f.name)) jobs.push({ name, open: () => C.openSng(async (a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer()), f.size) });
      else if (f !== notes && /\.(midi?|chart)$/i.test(f.name) && !(notes && /^notes\./i.test(f.name))) jobs.push({ name, open: async () => ({ meta: {}, files: new Map([[f.name.toLowerCase(), bytes(f)]]) }) });
    }
  }
  if (!jobs.length) return toast('No songs found there. Look for .sng files, .mid files, or folders with notes.chart or notes.mid.');
  let done = 0, bad = 0, why = '';
  for (const j of jobs) {
    try {
      const s = await C.loadNotes(...await j.open().then(o => [o.files, o.meta, j.name]));
      const kind = ['melody', 'piano', 'fret'].find(k => s.parts.some(p => p.kind === k));
      if (!lib.some(x => x.title === s.title && x.artist === s.artist && x.charter === s.charter)) lib.push({ title: s.title, artist: s.artist, charter: s.charter, kind, open: j.open, name: j.name });
    } catch (e) { bad++; why = `${j.name}: ${e.message}`; }
    if (++done % 20 === 0) { $('scan').textContent = `Reading ${done} of ${jobs.length}…`; draw(); await new Promise(r => setTimeout(r)); }
  }
  lib.sort((a, b) => !!b.song - !!a.song || a.title.localeCompare(b.title));
  $('scan').textContent = `${done - bad} read` + (bad ? `, ${bad} skipped (last: ${why})` : ''); draw();
}
for (const id of ['dir', 'files']) $(id).onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await addFiles(f); };
draw();

// ---------- playing a song ----------
let song = null, part = null, game = null, notes = [], audio = null, audioURL = null, back = [], backI = 0, running = false, finished = false, songT = 0, last = 0, length = 0, openId = 0;
async function openSong(e) {
  const id = ++openId; audioCtx(); toast('Loading ' + e.title + '…');
  try {
    let files = null, s = e.song;
    if (!s) { const o = await e.open(); files = o.files; s = await C.loadNotes(o.files, o.meta, e.name); }
    if (id !== openId) return;
    song = s; song.files = files;
    $('karaokeL').hidden = !s.audio.some(n => n.startsWith('vocals')) || s.audio.length < 2; $('karaoke').checked = false;
    $('part').replaceChildren(...s.parts.map((p, i) => new Option(p.name, i)));
    const best = ['melody', 'piano', 'fret'].map(k => s.parts.findIndex(p => p.kind === k)).find(i => i >= 0);
    $('part').value = best;
    await loadAudio(); if (id !== openId) return;
    sweepId++; $('home').hidden = true; $('play').hidden = false; $('toast').hidden = true;
    $('title').textContent = s.artist ? `${s.title}, ${s.artist}` : s.title;
    setup(); size();
  } catch (err) { if (id === openId) toast('Could not open this song: ' + err.message); }
}
async function loadAudio() {
  if (audio) audio.pause(); if (audioURL) URL.revokeObjectURL(audioURL); audio = audioURL = null;
  if (!song.files || !song.audio.length) return;
  const names = song.audio.filter(n => !($('karaoke').checked && n.startsWith('vocals')));
  audioURL = URL.createObjectURL(await mix(song.files, names));
  const a = new Audio(audioURL); a.preservesPitch = true;
  await new Promise((ok, no) => { a.oncanplay = ok; a.onerror = () => no(new Error('this browser cannot play its audio')); });
  audio = a;
}
function setup() { // new part, option or restart
  pause(); part = song.parts[+$('part').value];
  const off = +$('sync').value / 1000;
  notes = C.fitToRange(part.notes, lo, hi).map(n => ({ ...n, t: n.t + off }));
  game = new C.Game(notes, { wait: $('wait').checked, single: $('single').checked, ahead: $('ahead').checked, accept: $('accept').value });
  back = audio ? [] : song.backing.filter(b => b.id !== part.id).flatMap(b => b.notes.map(n => ({ ...n, drum: b.ch === 9 })));
  if ($('guide').checked) back = back.concat(notes.map(n => ({ ...n, tune: true })));
  back.sort((a, b) => a.t - b.t); backI = 0;
  length = Math.max(audio && isFinite(audio.duration) ? audio.duration : 0, ...game.groups.map(g => g.t + 1), 1);
  songT = -2; finished = false; if (audio) audio.currentTime = 0;
  over('Ready?', part.kind === 'fret' ? 'This song only has guitar-style buttons, so the five colours become C, D, E, F and G. The rhythm is right, but the notes will not match the tune. Turn your keyboard volume down.'
    : game.groups.length ? 'Blue is the next key. Green means press it now.' : 'None of these notes fit your key range. Set the range again on the Songs page.', 'Start');
}
function over(h, p, b) { $('oh').textContent = h; $('op').textContent = p; $('go').textContent = b; $('over').hidden = false; }
function start() {
  if (finished) setup();
  audioCtx(); if (audio) audio.playbackRate = +$('speed').value;
  ctl('effect', 0); // the background glow can hide the guide lights
  sweepId++; running = true; document.body.classList.add('live'); last = wall(); $('over').hidden = true; $('go').blur(); requestAnimationFrame(frame);
  if (kb.out && !info.notes) setTimeout(() => { if (running && !info.notes) toast('Keylight has not heard your keyboard yet. You can tap the piano on screen. See “Can it hear you?” on the Songs page.'); }, 9000);
}
function pause() { running = false; document.body.classList.remove('live'); if (audio) audio.pause(); showLights(new Map()); }
$('go').onclick = start;
$('pause').onclick = () => { if (running) { pause(); over('Paused', '', 'Continue'); } else if (!finished) start(); };
$('again').onclick = () => { setup(); start(); };
$('back').onclick = () => { openId++; pause(); if ($('effect').value !== '') ctl('effect', +$('effect').value); $('play').hidden = true; $('home').hidden = false; };
for (const id of ['part', 'wait', 'single', 'ahead', 'guide']) $(id).onchange = setup;
$('accept').value = store.get('accept', 'any'); $('accept').onchange = () => { store.set('accept', $('accept').value); setup(); };
$('speed').onchange = () => { if (audio) audio.playbackRate = +$('speed').value; };
$('sync').oninput = () => $('syncV').textContent = $('sync').value + ' ms'; $('sync').onchange = setup;
$('karaoke').onchange = async () => { pause(); over('Loading…', '', 'Start'); $('go').disabled = true; try { await loadAudio(); } catch (e) { toast(e.message); } $('go').disabled = false; setup(); };
$('seek').onchange = () => {
  if (finished) setup();
  songT = $('seek').value / 1000 * length;
  const opts = { wait: game.wait, single: $('single').checked, ahead: game.ahead, accept: game.accept };
  game = new C.Game(notes.filter(n => n.t >= songT), opts); backI = back.findIndex(n => n.t >= songT); if (backI < 0) backI = back.length;
  if (audio) audio.currentTime = Math.min(songT, audio.duration || songT); showLights(new Map()); render();
};
document.addEventListener('visibilitychange', () => { if (document.hidden && running) $('pause').click(); });
addEventListener('pagehide', () => ctl('allOff'));

function frame() {
  if (!running) return;
  const now = wall(), rate = +$('speed').value, dt = Math.min(0.1, (now - last) / 1000); last = now;
  const lim = game.limit(), stuck = songT >= lim;
  if (stuck) { if (audio && !audio.paused) audio.pause(); }
  else {
    songT = Math.min(lim, songT + dt * rate);
    if (audio && songT >= 0 && !audio.ended) {
      if (audio.paused) { if (Math.abs(audio.currentTime - songT) > 0.12) audio.currentTime = songT; audio.play().catch(() => {}); }
      else { const err = audio.currentTime - songT; songT = Math.min(lim, songT + (Math.abs(err) > 0.2 ? err : err * 0.08)); }
    }
  }
  while (backI < back.length && back[backI].t <= songT) { const n = back[backI++]; if (songT - n.t < 0.3) blip(n.pitch, n.d / rate, n.tune ? 0.14 : 0.05, n.drum); }
  game.update(songT); showLights(game.lights(songT, now)); render();
  if (songT >= length || (game.done && !audio && songT > game.groups.at(-1)?.t + 1.2)) return finish();
  requestAnimationFrame(frame);
}
function finish() {
  pause(); finished = true;
  over(`${Math.round(game.accuracy() * 100)}% accurate`, `${game.hits} of ${game.total} notes, ${game.wrong} wrong keys, best streak ${game.best}, score ${game.score}.`, 'Play again');
  if (kb.out) sweep().then(() => { if (finished && $('effect').value !== '') ctl('effect', +$('effect').value); });
}

// ---------- drawing ----------
const cv = $('cv'), g = cv.getContext('2d'); let W = 0, H = 0;
function size() { const r = $('stage').getBoundingClientRect(), d = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); if (game) render(); }
new ResizeObserver(size).observe($('stage'));
const black = p => [1, 3, 6, 8, 10].includes(p % 12);
function keys() {
  const whites = []; for (let p = lo; p <= hi; p++) if (!black(p)) whites.push(p);
  const w = W / whites.length, m = new Map(); let i = 0;
  for (let p = lo; p <= hi; p++) if (black(p)) m.set(p, { x: Math.max(0, i * w - w * 0.3), w: w * 0.6, b: true }); else m.set(p, { x: i++ * w, w });
  return m;
}
const HUE = { 1: '#ff6b63', 2: '#4fd68a', 3: '#5aa2ff', 5: '#b98cff' };
function render() {
  if (!W || !game) return;
  const K = keys(), kh = Math.min(150, H * 0.34), y0 = H - kh, pps = (y0) / 3.2, lit = running ? game.lights(songT, wall()) : new Map();
  g.clearRect(0, 0, W, H);
  g.strokeStyle = '#2a2633'; g.lineWidth = 1; for (const [p, k] of K) if (p % 12 === 0) { g.beginPath(); g.moveTo(k.x + .5, 0); g.lineTo(k.x + .5, y0); g.stroke(); }
  g.textAlign = 'center';
  for (const grp of game.groups) {
    const y = y0 - (grp.t - songT) * pps; if (y < -20) break;
    for (const n of grp.notes) {
      const k = K.get(n.pitch), h = Math.max(14, n.d * pps - 3); if (!k || y - h > y0 || (n.state === 1 && y > y0)) continue;
      g.fillStyle = n.state === 1 ? '#3a5b49' : n.state === 2 ? '#51343a' : grp === game.next ? (lit.get(n.pitch) === 2 ? HUE[2] : HUE[3]) : k.b ? '#7d72a0' : '#a79cc9';
      g.beginPath(); g.roundRect(k.x + 1.5, y - h, k.w - 3, Math.min(h, y0 - y + h), 4); g.fill();
      if (k.w > 17 && y < y0 + 2) { g.fillStyle = '#17151c'; g.font = '600 12px system-ui'; g.fillText(C.noteName(n.pitch).replace(/-?\d/, ''), k.x + k.w / 2, y - 4); }
    }
  }
  for (const pass of [false, true]) for (const [p, k] of K) if (!!k.b === pass) {
    g.fillStyle = HUE[lit.get(p)] || (held.has(p) ? '#ffc45c' : k.b ? '#1d1a24' : '#f1edf6');
    g.beginPath(); g.roundRect(k.x + .5, y0, k.w - 1, k.b ? kh * 0.6 : kh, [0, 0, 5, 5]); g.fill();
    if (k.b) { g.strokeStyle = '#000'; g.stroke(); }
    else if (k.w > 15 && (p % 12 === 0 || lit.has(p))) { g.fillStyle = '#4b4558'; g.font = '12px system-ui'; g.fillText(C.noteName(p), k.x + k.w / 2, H - 8); }
  }
  $('stats').textContent = `${game.score} points, streak ${game.streak}`;
  const mm = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
  $('time').textContent = `${mm(songT)} / ${mm(length)}`; if (document.activeElement !== $('seek') || running) $('seek').value = Math.max(0, songT / length * 1000);
  lyrics();
}
let lineKey = '';
function lyrics() {
  const L = song.lyrics, t = songT - +$('sync').value / 1000; $('lyrics').hidden = !L.length; if (!L.length) return;
  let i = L.findIndex(l => l.end > t); if (i < 0) i = L.length - 1;
  const n = L[i].words.filter(w => w.t <= t + 0.03).length, key = song.title + i + '/' + n; if (key === lineKey) return; lineKey = key;
  $('line').replaceChildren(...L[i].words.map((w, j) => { const s = document.createElement('span'); s.textContent = w.text + (w.join ? '' : ' '); if (j < n) s.className = 'sung'; return s; }));
  $('after').textContent = L[i + 1] ? L[i + 1].words.map(w => w.text + (w.join ? '' : ' ')).join('') : '';
}
const ptr = new Map();
cv.onpointerdown = e => {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, kh = Math.min(150, H * 0.34); if (y < H - kh) return;
  const hit = [...keys()].filter(([, k]) => x >= k.x && x < k.x + k.w && (!k.b || y < H - kh * 0.4)).sort((a, b) => !!b[1].b - !!a[1].b)[0];
  if (hit) { ptr.set(e.pointerId, hit[0]); keyDown(hit[0]); }
};
addEventListener('pointerup', e => { keyUp(ptr.get(e.pointerId)); ptr.delete(e.pointerId); }); addEventListener('pointercancel', e => { keyUp(ptr.get(e.pointerId)); ptr.delete(e.pointerId); });
if (!navigator.bluetooth && !navigator.requestMIDIAccess) $('status').textContent = 'This browser cannot reach the keyboard. Use Chrome on a computer or Android, or Bluefy on iPhone.';
showHeard();
