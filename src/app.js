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
function send(msg) { if (kb.out && msg) return kb.out(msg); }
// The TS and TP keyboards need different messages for the same thing. Unsupported ones are skipped.
function ctl(name, v) { const f = (kb.ts ? C.TS : C.MSG)[name]; if (f) send(f(v)); }
function guide(on) { if (kb.ts) return tsMode(on ? (singMode && (viaPiano() || trying || drumming) ? 'sing' : 'guide') : ''); if (way.mode) return send(C.MSG[way.mode](on)); }
// TuPTuP's app uses drums only in play-and-sing mode, and turns them off in follow-along mode. Never ask for both.
// In play-and-sing mode the piano mutes lit keys, so it is used only when the piano plays the band, and lit() plays the note instead.
let trying = false; // the drum tests need play-and-sing mode wherever the songs play
let tsNow = '';
function tsMode(want) { let p; if (tsNow && tsNow !== want) p = send(C.TS[tsNow](false)); tsNow = want; return want ? send(C.TS[want](true)) : p; }
const TP_ONLY = ['find1', 'soundL'], TS_ONLY = ['toneL', 'nextTone', 'reverbL', 'rhythmBox', 'matchL', 'quietL', 'tsNote', 'bandCheck'], menus = {};
function showMenus() {
  for (const id of TP_ONLY) $(id).hidden = kb.ts; for (const id of TS_ONLY) $(id).hidden = !kb.ts;
  for (const [id, n, label] of [['theme', 6, 'Theme'], ['effect', 3, 'Effect']]) {
    menus[id] ??= $(id).innerHTML;
    $(id).innerHTML = kb.ts ? '<option value="">Leave as is</option>' + Array.from({ length: n }, (_, i) => `<option value="${i + 1}">${label} ${i + 1}</option>`).join('') : menus[id];
  }
}
function connected(out, name, kind, close) {
  kb.ts = C.isTs(name); showMenus(); kb.out = out; kb.kind = kind; kb.close = close; shown.clear();
  $('status').textContent = `Connected: ${name}`; $('status').className = 'on';
  $('ble').hidden = $('usb').hidden = true; $('drop').hidden = false;
  if (kb.ts && !store.get('routeSet', false)) { $('route').value = 'piano'; store.set('route', 'piano'); store.set('routeSet', true); showSync(); } // the TS01 plays the band itself unless told otherwise
  info.name = `${name} (${kind})`; tsNow = ''; ctl('hello'); guide(true); pianoKeys(); ctl('allOff'); showHeard();
}
function disconnected(why) {
  kb.out = kb.close = null; shown.clear();
  $('status').textContent = why || 'Keyboard not connected'; $('status').className = '';
  $('ble').hidden = $('usb').hidden = false; $('drop').hidden = true; showHeard();
}
$('drop').onclick = () => { lightsOff(); const c = kb.close; Promise.all([guide(false), queue]).then(() => { c && c(); disconnected(); }); };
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
    connected(bare ? tsWriter(write, careful ? p => ch.writeValueWithResponse(p) : write) : msg => {
      for (const p of C.blePackets(msg, Math.floor(wall()) & 8191))
        queue = queue.then(() => within(write(p), 1500)).then(() => { info.sent++; }, e => { info.failed++; info.error = e.message; });
      return queue;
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
// The TS pianos want notes bare, with no Bluetooth MIDI header, several to a packet and at least 8 ms apart.
// Notes go before waiting commands, so the lights never hold up the band. A split command is never interrupted.
function tsWriter(fast, sure) {
  const cmds = []; let notes = [], done = [], busy = false, last = 0;
  const put = async (f, p) => {
    const w = 8 - (wall() - last); if (w > 0) await nap(w);
    try { await within(f(p), 1500); info.sent++; } catch (e) { info.failed++; info.error = e.message; } last = wall();
  };
  async function pump() {
    if (busy) return; busy = true; await null; // let the rest of a chord join the same packet
    while (notes.length || cmds.length) {
      if (notes.length) { const l = notes, d = done; notes = []; done = []; for (const p of C.notePackets(l)) await put(fast, p); for (const f of d) f(); }
      const c = cmds.shift(); if (c) { for (const p of C.tsPackets(c.msg)) await put(sure, p); c.done(); }
    }
    busy = false;
  }
  return msg => new Promise(r => { if (msg[0] === 0xf0) cmds[msg[2] === 0x30 ? 'unshift' : 'push']({ msg, done: r }); else { notes.push(msg); done.push(r); } pump(); });
}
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
  if (kb.ts && (m[0] & 15) && st <= 0x90 && playing.has((m[0] & 15) << 8 | m[1])) return; // the band's own note coming back, not a key
  if (st === 0x90 && m[2]) { info.notes++; info.last = m[1]; showHeard(); litKey(m[1]); keyDown(m[1], true); }
  else if (st === 0x80 || st === 0x90) keyUp(m[1]);
  else if (kb.ts) {
    if (m[0] === 0xf0 && m[1] === 0 && [0x22, 0x30, 0x38, 0x39, 0x72, 0x73].includes(m[2])) (info.acks ||= {})[m.slice(2, 4).map(x => x.toString(16).padStart(2, '0')).join('')] = m.slice(5, 9).join('.');
    const r = C.parseTs(m); if (!r) return;
    if (r.firmware) info.hello = r.firmware; else info[r.light ? 'litOk' : 'litNo']++;
    showHeard();
  } else { const h = C.parseHello(m); if (h) info.hello = `firmware ${h.firmware}`; else if (info.other.length < 6 && m[0] !== 0xb0) info.other.push(m.slice(0, 20).map(x => x.toString(16).padStart(2, '0')).join(' ')); if (h) $('log').textContent = `Keyboard answered: firmware ${h.firmware}, battery ${h.battery}%. `; }
}
// Only differences are sent, so Bluetooth is not flooded.
const shown = new Map(), wasLit = new Map(); let sweepId = 0;
function showLights(want) {
  if (kb.ts) {
    const same = want.size === shown.size && [...want].every(([p, c]) => shown.get(p) === c);
    if (same && (!want.size || !running || wall() - litAt < 1200)) return; // say it again now and then, in case one got lost
    litAt = wall();
    for (const p of shown.keys()) if (!want.has(p)) wasLit.set(p, litAt); shown.clear(); for (const [p, c] of want) shown.set(p, c);
    return sendTs();
  }
  for (const p of [...shown.keys()]) if (!want.has(p)) { send(C.encodeLight(way, p + lightShift, 0)); shown.delete(p); }
  for (const [p, c] of want) if (shown.get(p) !== c) { send(C.encodeLight(way, p + lightShift, c)); shown.set(p, c); }
}
// Bluetooth is slow, so only the newest set of lights waits in line.
let litAt = 0, tsBusy = false, tsAgain = false;
function sendTs() {
  if (tsBusy) { tsAgain = true; return; }
  tsBusy = true; tsAgain = false;
  Promise.resolve(send(C.TS.lights([...shown].map(([p, c]) => [p + lightShift, c])))).then(() => { tsBusy = false; if (tsAgain) sendTs(); });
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
async function sweep(one) {
  const id = ++sweepId;
  for (let p = lo; p <= hi && id === sweepId; p++) { showLights(new Map([0, 1, 2, 3, 4, 5, 6].filter(i => p - i >= lo).map(i => [p - i, one || i + 1]))); await new Promise(r => setTimeout(r, 35)); }
  if (id === sweepId) lightsOff();
}
$('t1').onclick = needKb(() => { sweepId++; ctl('effect', 0); showLights(new Map([[60, C.COLOR.green]])); });
$('t2').onclick = needKb(() => sweep());
$('t3').onclick = needKb(() => { sweepId++; lightsOff(); });
$('shift').value = lightShift; $('shift').onchange = e => { lightsOff(); lightShift = +e.target.value; store.set('shift', lightShift); };
for (const k of ['sound', 'theme', 'effect', 'tone']) $(k).onchange = e => { if (e.target.value !== '') needKb(() => ctl(k, +e.target.value))(); };
// ---------- piano sound ----------
$('tone').append(new Option('Leave as is', ''), ...Object.entries(C.TONES).map(([g, l]) => { const o = document.createElement('optgroup'); o.label = g; o.append(...l.map(([v, n]) => new Option(n, v))); return o; }));
$('nextTone').onclick = needKb(() => { const t = $('tone'); t.selectedIndex = (t.selectedIndex + 1) % t.options.length || 1; t.onchange({ target: t }); });
const keyVolume = v => ctl('volume', kb.ts ? Math.round(v / 20 * 127) : v);
$('vol').onchange = needKb(() => keyVolume(+$('vol').value));
$('reverb').onchange = needKb(() => ctl('reverb', $('reverb').checked));
$('rhythm').append(...C.RHYTHMS.map(([v, n]) => new Option(n, v))); let drumming = false;
function drums(on) { drumming = on; guide(true); if (on) { ctl('tempo', +$('bpm').value); ctl('rhythm', +$('rhythm').value); } ctl('rhythmOn', on); $('drum').textContent = on ? 'Stop drums' : 'Start drums'; }
$('drum').onclick = needKb(() => drums(!drumming)); $('rhythm').onchange = $('bpm').onchange = () => { if (drumming) drums(true); };
for (const [k, d] of [['match', true], ['quiet', false], ['route', 'phone'], ['tune', 'perform'], ['level', 'medium']]) {
  const e = $(k), f = e.type === 'checkbox' ? 'checked' : 'value'; e[f] = store.get(k, d);
  e.addEventListener('change', () => { store.set(k, e[f]); if (k === 'route' && kb.out) guide(true); if (!$('play').hidden) reload(k === 'route'); showSync(); });
}
// Difficulty is a row of buttons. The menu behind it holds the value.
$('level').after(...[...$('level').options].map(o => { const b = document.createElement('button'); b.type = 'button'; b.textContent = o.text; b.onclick = () => { $('level').value = o.value; $('level').dispatchEvent(new Event('change')); }; b.dataset.v = o.value; return b; }));
const showLevel = () => { for (const b of document.querySelectorAll('.levels button')) b.setAttribute('aria-pressed', b.dataset.v === $('level').value); };
$('level').addEventListener('change', showLevel); showLevel();
// A song with a recording always plays on the phone, because the piano can only play notes.
const viaPiano = () => $('route').value === 'piano' && !!kb.out && ($('play').hidden || !audio);
// Notes for the piano to play itself, on its own speaker. Short messages use the normal Bluetooth MIDI form.
const playing = new Map(), stuck = () => running && game.wait && game.next && songT === game.next.t;
function pianoNote(part, p, v, sec) { // part: 9 drums, 1 bass, 2 chords, 3 tune
  const ch = part === 9 ? 9 : 1; if (part === 1 && p < 40) p += 12; // the piano's small speaker cannot play very low notes
  const k = ch << 8 | p; if (playing.has(k)) { send([0x80 | ch, p, 0]); } const me = {}; playing.set(k, me); send([0x90 | ch, p, v]);
  const end = left => { // while practice waits for a key, bass and chords ring on for up to 8 seconds instead of going silent
    if (part < 3 && left && stuck()) return void setTimeout(end, 100, left - 1);
    if (playing.get(k) !== me) return; playing.delete(k); send([0x80 | ch, p, 0]);
  };
  setTimeout(end, Math.max(40, sec * 1000), 80);
}
// Sound numbers here are the piano's own (90 is a helicopter). Unless the band check finds that each channel can have its
// own instrument, everything uses the plain piano sound on channel 1, which is how TuPTuP's app plays its backing.
// Never pick an instrument for one channel only: the piano may give it to the keys as well.
const FIRST = { sing: true, by: 'box' }, pianoBand = () => { send([0xc1, 0]); };
const pianoKeys = () => { if (!kb.ts) return; ctl('percussion', false); send([0xc0, 0]); pianoBand(); const t = +$('tone').value; if (t >= 100) $('tone').value = ''; ctl('tone', t < 100 ? t : 0); }; // put the keys back to a normal sound
let beatOn = 0, drumWay = store.get('drumWay', FIRST); if (drumWay.by === 'perc') drumWay = FIRST;
let { sing: singMode, by: drumBy, vol: drumVol } = drumWay;
const click = (hi, v, sec) => drumBy === 'notes' ? pianoNote(9, hi ? 37 : 42, v, sec) : pianoNote(1, hi ? 84 : 79, v, sec);
async function testBeat() {
  const id = ++beatOn; audioCtx();
  for (let i = 0; i < 16 && id === beatOn; i++) { const play = (ch, p, v, d) => blip(p, d, v / 400, ch === 9 ? p : 0); if (i % 2 === 0) play(9, 36, 115, 0.1); else { play(9, 46, 80, 0.1); play(1, 33 + [0, 0, 8, 3][i >> 2], 100, 0.18); } if (i % 4 === 2) play(9, 39, 100, 0.1); if (i % 4 === 0) for (const n of [57, 60, 64]) play(2, n, 60, 0.4); await nap(215); }
}
$('beatPhone').onclick = testBeat;
// Built-in drums during a song. Choosing a beat takes a few slow commands, so that happens one beat before a section
// starts and only the start command is sent on the bar. In practice the beat stops when the song waits, and comes back in time.
let boxOn = false, boxAt = -1, boxPrep = -1, boxWait = 0, boxSlip = false, boxArmed = null;
const boxOff = () => { if (boxOn) ctl('rhythmOn', false); boxOn = false; };
const boxArm = (kit, bpm) => { if (drumVol) ctl('rhythmVolume', 127); ctl('rhythm', kit); ctl('tempo', Math.max(40, Math.min(240, Math.round(bpm)))); };
const boxReset = () => { boxOff(); boxAt = boxPrep = -1; boxWait = 0; boxSlip = false; boxArmed = null; };
function boxTick(stuck, dt) {
  const l = song.bars; if (!l || audio || drumBy !== 'box' || !viaPiano()) return;
  if (stuck) { boxWait += dt; if (boxWait > 0.4) boxOff(); return; }
  if (boxWait > 0.06) boxSlip = true; boxWait = 0;
  const now = songT + (game.wait ? -0.001 : 0.04); let i = boxAt; while (i + 1 < l.length && l[i + 1].t <= now) i++;
  if (i !== boxAt) { boxAt = i; if (!boxOn && boxArmed === i) { ctl('rhythmOn', true); boxOn = true; boxSlip = false; } if (l[i].kit === undefined) boxOff(); }
  const n = l[i + 1]; if (!n || boxPrep === i + 1 || songT < n.t - n.spb) return;
  boxPrep = i + 1; if (!(n.first || boxSlip || (n.kit !== undefined && !boxOn))) return;
  boxOff(); boxArmed = n.kit === undefined ? null : i + 1; if (boxArmed !== null) boxArm(n.kit, 60 / n.spb * n.mul * rate());
}
// ---------- find the drums ----------
// Plays every way we know to get drums out of the piano, one after another. The player taps the numbers that worked.
const useMode = (on, vol) => { singMode = on; guide(true); if (vol) ctl('rhythmVolume', 127); };
const boxTest = first => async live => { if (first) ctl('rhythmOn', true); boxArm(2, 120); if (!first) ctl('rhythmOn', true); boxOn = true; await nap(4000); if (live()) boxOff(); };
const hits = by => async live => { drumBy = by; for (let i = 0; i < 10 && live(); i++) { pianoNote(9, i % 2 ? 38 : 36, 118, 0.12); await nap(380); } };
const WAYS = [
  { id: 'song mode beat', run: async live => { useMode(true); await nap(150); await boxTest()(live); }, use: { sing: true, by: 'box' } },
  { id: 'follow mode beat', run: async live => { useMode(false); await nap(150); await boxTest()(live); }, use: { sing: false, by: 'box' } },
  { id: 'loud beat', run: async live => { useMode(true, true); await nap(150); await boxTest(true)(live); }, use: { sing: true, by: 'box', vol: true } },
  { id: 'drum notes', run: async live => { useMode(true); await hits('notes')(live); }, use: { sing: true, by: 'notes' } },
];
$('wayBtns').append(...WAYS.map((w, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = i + 1; b.setAttribute('aria-pressed', false); b.onclick = () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); return b; }));
const setDrums = d => { singMode = d.sing; drumBy = d.by; drumVol = !!d.vol; };
async function findDrums() {
  const id = ++beatOn, live = () => id === beatOn && !!kb.out; if (drumming) drums(false); boxOff(); trying = true;
  $('bandBox').hidden = false; $('bandOut').textContent = ''; $('bandSave').hidden = $('wayBtns').hidden = true; for (const b of $('wayBtns').children) b.setAttribute('aria-pressed', false);
  for (let i = 0; i < WAYS.length && live(); i++) { $('bandAsk').textContent = `Playing number ${i + 1} of ${WAYS.length}`; $('bandNum').textContent = i + 1; await nap(700); if (live()) await WAYS[i].run(live); await nap(500); }
  if (id !== beatOn) return; trying = false; boxOff(); setDrums(drumWay); if (kb.out) { guide(true); pianoKeys(); }
  $('bandNum').textContent = ''; $('bandAsk').textContent = 'Tap every number that had drums, then tap Done. If none did, just tap Done.';
  $('bandSave').hidden = $('wayBtns').hidden = false;
}
function saveDrums() {
  const yes = WAYS.map((w, i) => $('wayBtns').children[i].getAttribute('aria-pressed') === 'true'), n = WAYS.findIndex((w, i) => yes[i] && w.use);
  const way = n >= 0 ? WAYS[n].use : { sing: true, by: 'none' }; drumWay = way; setDrums(way); store.set('drumWay', way); if (kb.out) { guide(true); pianoKeys(); }
  $('bandSave').hidden = $('wayBtns').hidden = true;
  $('bandAsk').textContent = n >= 0 ? 'Saved. Your songs now have drums.' : 'No drums yet. Send me a screenshot of this box, because it shows what the piano answered.';
  $('bandOut').textContent = [WAYS.map((w, i) => `${i + 1} ${w.id}: ${yes[i] ? 'YES' : 'no'}`).join('\n'), `Sent: ${info.sent}, failed: ${info.failed}${info.error ? ` (${info.error})` : ''}. Firmware: ${info.hello}`, `Answers: ${Object.entries(info.acks || {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`].join('\n');
}
$('bandCheck').onclick = needKb(findDrums); $('bandSave').onclick = saveDrums;

// ---------- timing ----------
const syncKey = () => 'sync.' + (viaPiano() ? 'piano' : 'phone');
function showSync() { $('sync').value = store.get(syncKey(), 0); $('syncV').textContent = $('sync').value + ' ms'; }
$('sync').oninput = () => $('syncV').textContent = $('sync').value + ' ms';
$('sync').onchange = () => store.set(syncKey(), +$('sync').value);
let taps = null;
$('calib').onclick = async () => {
  if (taps) return; const mine = taps = { at: [], hits: [] }; audioCtx(); $('calibMsg').textContent = 'Listen first, then press any key exactly on each click.'; $('tap').hidden = false;
  await nap(900);
  for (let i = 0; i < 16; i++) { mine.at.push(wall()); if (viaPiano()) click(i % 4 === 0, 120, 0.05); else blip(i % 4 ? 84 : 91, 0.05, 0.4); await nap(560); }
  taps = null; $('tap').hidden = true;
  const off = mine.hits.map(h => mine.at.map(a => h - a).reduce((a, b) => Math.abs(b) < Math.abs(a) ? b : a)).sort((a, b) => a - b), mid = Math.round(off[off.length >> 1]);
  if (off.length < 6) { $('calibMsg').textContent = `Only ${off.length} presses heard. Try again and press on every click.`; return; }
  store.set(syncKey(), mid); showSync(); $('calibMsg').textContent = `Saved: ${mid} ms. ${Math.abs(mid) > 270 ? 'That is a big delay, so check it by playing a song.' : 'Notes will now line up with what you hear.'}`;
};
$('tap').onpointerdown = () => { if (taps) taps.hits.push(wall()); };

// ---------- key range ----------
let learn = null;
const showRange = () => $('range').textContent = `${C.noteName(lo)} to ${C.noteName(hi)}`;
showRange();
$('learn').onclick = () => { learn = []; $('log').textContent = 'Press the lowest key, then the highest key.'; };

// ---------- playing keys ----------
const held = new Set();
function keyDown(p, fromKb) {
  held.add(p); if (taps) return void taps.hits.push(wall());
  if (learn) {
    learn.push(p);
    if (learn.length === 2) {
      const [a, b] = learn.sort((x, y) => x - y); learn = null;
      if (b - a < 11) $('log').textContent = 'That is less than one octave. Press “Set key range” to try again.';
      else { lo = a; hi = b; store.set('lo', lo); store.set('hi', hi); showRange(); $('log').textContent = 'Key range saved.'; }
    }
  } else if (!$('home').hidden) $('log').textContent = `You pressed ${C.noteName(p)}`;
  if (!game || !running) { if (!fromKb) blip(p, 0.5, 0.2); return; }
  // Count the time since the last picture was drawn, so slow screens do not hurt your timing.
  const now = wall(), over = game.over(songT), before = game.misses, ok = game.press(p, Math.min(game.limit(), songT + Math.min(0.05, (now - last) / 1000) * rate()), now);
  if (!ok) { stage.miss(); judge(game.next && game.next.notes.some(n => !n.state && (n.pitch - p) % 12 === 0) ? 'Right note, wrong octave' : 'Wrong key', 'bad'); duck(true); if (!fromKb) blip(p, 0.12, 0.08); return; }
  const { rating, note } = game.last; stage.hit(note.pitch, rating, game.over(songT)); duck(false);
  judge(note.d >= Stage.HOLD ? 'Hold…' : game.wait ? 'Nice' : rating === 'perfect' ? 'Perfect' : rating === 'great' ? 'Great' : 'Good', rating);
  if (!audio && $('tune').value === 'perform' && !(fromKb && viaPiano() && !$('quiet').checked)) sing(note); // the piano already sounds its own key
  if (!over && game.over(songT)) { stage.boom(); shout('Overdrive'); } else if (game.streak && game.streak % 50 === 0) { stage.boom(); shout(`${game.streak} streak`); }
}
const sing = n => { const d = Math.max(0.12, n.d / rate()); if (viaPiano()) pianoNote(3, n.pitch, 100, d); else blip(n.pitch, d, 0.22); };
// Play a muted lit key ourselves until it is let go. A light needs a moment to change on the piano, so one that just went out still counts.
const litSound = new Map();
function litKey(k) {
  const p = k - lightShift; if (!kb.ts || tsNow !== 'sing' || (running && $('quiet').checked)) return;
  if (!shown.has(p) && !(wall() - wasLit.get(p) < 120)) return;
  const id = 1 << 8 | k, me = {}; if (playing.has(id)) send([0x81, k, 0]);
  playing.set(id, me); litSound.set(k, me); send([0x91, k, 110]); setTimeout(litOff, 8000, k, me);
}
function litOff(k, me = litSound.get(k)) {
  if (!me || litSound.get(k) !== me) return; litSound.delete(k);
  if (playing.get(1 << 8 | k) === me) { playing.delete(1 << 8 | k); send([0x81, k, 0]); }
}
const keyUp = p => { held.delete(p); litOff(p); };
const PC = 'awsedftgyhujkolp';
addEventListener('keydown', e => {
  if ($('play').hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /SELECT|INPUT/.test(e.target.tagName)) return;
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); $(running ? 'pause' : 'go').click(); return; }
  const i = PC.indexOf(e.key.toLowerCase()); if (i >= 0) keyDown(60 + i);
});
addEventListener('keyup', e => { const i = PC.indexOf(e.key.toLowerCase()); if (i >= 0) keyUp(60 + i); });

// ---------- sound ----------
let ac, out, meter, levels, wave, hissBuf;
function audioCtx() {
  if (!ac) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {} // keep playing with the iPhone's silent switch on
    ac = new (window.AudioContext || webkitAudioContext)({ latencyHint: 'interactive' }); out = ac.createDynamicsCompressor(); out.threshold.value = -8; out.ratio.value = 8; meter = ac.createAnalyser(); meter.fftSize = 256; meter.smoothingTimeConstant = 0.7; levels = new Uint8Array(128); wave = new Uint8Array(256); out.connect(meter).connect(ac.destination);
  }
  if (ac.state !== 'running') ac.resume(); return ac;
}
function blip(p, d, vol, drum) { // the live synth, for songs without a recording
  const a = audioCtx(), t = a.currentTime, g = a.createGain(), len = drum ? 0.12 : Math.min(d, 4); g.connect(out);
  if (drum && drum > 36) {
    if (!hissBuf) { hissBuf = a.createBuffer(1, a.sampleRate / 2, a.sampleRate); const x = hissBuf.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; }
    const n = a.createBufferSource(), f = a.createBiquadFilter(); n.buffer = hissBuf; f.type = drum < 41 ? 'bandpass' : 'highpass'; f.frequency.value = drum < 41 ? 1700 : 7500; g.gain.setValueAtTime(vol * 1.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + (drum < 41 ? 0.16 : 0.06)); n.connect(f).connect(g); n.start(t); n.stop(t + 0.2); return;
  }
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.setTargetAtTime(vol * 0.45, t + 0.02, 0.12); g.gain.setTargetAtTime(0, t + len, 0.04);
  if (drum) { const o = a.createOscillator(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.1); g.gain.setValueAtTime(vol * 2.6, t); o.connect(g); o.start(t); o.stop(t + 0.4); return; }
  const hz = 440 * 2 ** ((p - 69) / 12), f = a.createBiquadFilter(); f.frequency.setValueAtTime(Math.min(9000, hz * 8), t); f.frequency.setTargetAtTime(Math.min(3500, hz * 3), t, 0.15); f.connect(g);
  for (const [type, det, v] of [['sawtooth', -7, 0.5], ['sawtooth', 7, 0.5], ['triangle', 0, 0.6]]) { const o = a.createOscillator(), h = a.createGain(); h.gain.value = v; o.type = type; o.frequency.value = hz; o.detune.value = det; o.connect(h).connect(f); o.start(t); o.stop(t + len + 0.3); }
}
let leadGain = null;
function wire(a, split) { // remix files hold the band on the left and the lead on the right
  const src = audioCtx().createMediaElementSource(a); leadGain = null; if (!split) return src.connect(out);
  const s = ac.createChannelSplitter(2), band = ac.createGain(); leadGain = ac.createGain(); src.connect(s); s.connect(band, 0); s.connect(leadGain, 1); band.connect(out); leadGain.connect(out);
  // widen the highs a little, since each part is mono
  const hp = ac.createBiquadFilter(), late = ac.createDelay(0.05), l = ac.createGain(), r = ac.createGain(), m = ac.createChannelMerger(2); hp.type = 'highpass'; hp.frequency.value = 900; late.delayTime.value = 0.013; l.gain.value = 0.4; r.gain.value = -0.4;
  band.connect(hp).connect(late); late.connect(l).connect(m, 0, 0); late.connect(r).connect(m, 0, 1); m.connect(out);
}
function duck(missed) { // the lead drops out when you miss, and comes back when you hit
  if (!leadGain) return; const v = $('tune').value;
  leadGain.gain.setTargetAtTime(v === 'off' ? 0 : v === 'always' || !missed ? 0.9 : 0.06, ac.currentTime, 0.012);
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
  return wav(L, R, a.sampleRate);
}
function wav(L, R, rate) {
  let peak = 1; for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const n = L.length, b = new ArrayBuffer(44 + n * 4), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
  const s = new Int16Array(b, 44); for (let i = 0; i < n; i++) { s[2 * i] = L[i] / peak * 32767; s[2 * i + 1] = R[i] / peak * 32767; }
  return new Blob([b], { type: 'audio/wav' });
}
// A slower copy at the same pitch, made before the song starts. Letting the phone stretch the sound live makes it stutter.
// Short overlapping slices are laid out further apart, each nudged to where it best continues the one before.
async function stretch(L, R, rate) {
  const N = 2048, H = N / 2, SEEK = 512, STEP = 4, n = Math.floor(L.length / rate), oL = new Float32Array(n + N), oR = new Float32Array(n + N), win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const M = new Float32Array(Math.ceil(L.length / STEP)); for (let i = 0; i < M.length; i++) M[i] = L[i * STEP] + R[i * STEP];
  let prev = 0, breath = wall();
  for (let o = 0; o < n; o += H) {
    const want = Math.round(o * rate); let from = want;
    if (o) { // compare with what would have followed the last slice
      const ref = (prev + H) / STEP | 0, base = want / STEP | 0; let best = -Infinity;
      for (let d = -SEEK / STEP; d <= SEEK / STEP; d++) { const c = base + d; if (c < 0) continue; let sum = 0, e = 1e-6; for (let k = 0; k < H / STEP; k += 2) { const x = M[c + k] || 0; sum += x * (M[ref + k] || 0); e += x * x; } const q = sum / Math.sqrt(e); if (q > best) { best = q; from = c * STEP; } }
    }
    for (let k = 0; k < N; k++) { const x = from + k; if (x >= L.length) break; const g = o || k >= H ? win[k] : 1; oL[o + k] += L[x] * g; oR[o + k] += R[x] * g; }
    prev = from; if (wall() - breath > 40) { await nap(0); breath = wall(); }
  }
  return [oL.subarray(0, n), oR.subarray(0, n)];
}
let slowCopy = {};
async function slowed(blob, rate) {
  if (slowCopy.of === blob && slowCopy.rate === rate) return slowCopy.out;
  const a = audioCtx(), buf = await a.decodeAudioData(await blob.arrayBuffer()), l = buf.getChannelData(0), x = await stretch(l, buf.numberOfChannels > 1 ? buf.getChannelData(1) : l, rate);
  slowCopy = { of: blob, rate, out: wav(x[0], x[1], a.sampleRate) }; return slowCopy.out;
}

// ---------- songs kept on this device ----------
let dbP; const db = () => dbP ||= new Promise((ok, no) => { const r = indexedDB.open('keylight', 1); r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id', autoIncrement: true }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const inDb = async (mode, f) => { const t = (await db()).transaction('songs', mode), r = f(t.objectStore('songs')); return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error || new Error('storage is full')); }); };
const bytes = f => async () => new Uint8Array(await f.arrayBuffer());
// rec: { title, artist, charter, kind, name, sng, files: [[name, Blob]], notes }
const opener = rec => async () => {
  if (rec.sng) { const f = rec.files[0][1]; return C.openSng(async (a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer()), f.size); }
  return { meta: {}, files: new Map(rec.files.map(([n, f]) => [n, bytes(f)])) };
};
const entry = rec => ({ ...rec, open: opener(rec), files: null });

// ---------- library ----------
const lib = [...Music.songs(), ...C.STARTERS].map(s => ({ title: s.title, artist: s.artist, kind: s.remix ? 'remix' : 'melody', song: s }));
const best = store.get('best', {});
const starText = n => '★'.repeat(n) + '☆'.repeat(5 - n);
function draw() {
  const q = $('find').value.toLowerCase(), real = $('realOnly').checked;
  const list = lib.filter(s => (!real || s.kind !== 'fret') && `${s.title} ${s.artist}`.toLowerCase().includes(q));
  const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
  $('songs').replaceChildren(...list.slice(0, 400).map(s => {
    const li = el('li', ''), b = el('button', 'song'), top = Math.max(0, ...Object.entries(best).filter(([k]) => k.startsWith(s.title + '|')).map(([, v]) => v.stars));
    b.append(el('b', '', s.title), el('small', '', (s.artist || 'Unknown artist') + (s.kind === 'fret' ? ' · Rhythm only' : s.kind === 'auto' ? ' · Auto-charted' : ''))); if (top) b.append(el('span', 'stars', starText(top)));
    b.onclick = () => openSong(s); li.append(b);
    if (s.id) { const x = el('button', 'del', '✕'); x.setAttribute('aria-label', `Remove ${s.title}`); x.onclick = async () => { if (!confirm(`Remove ${s.title} from this device?`)) return; await inDb('readwrite', o => o.delete(s.id)); lib.splice(lib.indexOf(s), 1); draw(); }; li.append(x); }
    return li;
  }));
  if (!list.length) $('songs').append(el('li', 'note', 'No songs match.'));
  else if (list.length > 400) $('songs').append(el('li', 'note', `Showing 400 of ${list.length}. Search to narrow it down.`));
}
$('find').oninput = $('realOnly').onchange = draw;
const sortLib = () => lib.sort((a, b) => !!b.song - !!a.song || (a.song ? 0 : a.title.localeCompare(b.title)));
async function chartFrom(blob, say) { // any recording -> notes
  const buf = await audioCtx().decodeAudioData(await blob.arrayBuffer()), rate = 11025, step = buf.sampleRate / rate, n = Math.floor(buf.length / step), x = new Float32Array(n), ch = [...Array(Math.min(2, buf.numberOfChannels)).keys()].map(c => buf.getChannelData(c));
  for (let i = 0; i < n; i++) { const a = Math.floor(i * step), b = Math.floor((i + 1) * step); let s = 0; for (const c of ch) for (let j = a; j < b; j++) s += c[j]; x[i] = s / (b - a) / ch.length; }
  const notes = await autochart(x, rate, say); if (notes.length < 5) throw new Error('no clear notes found in it'); return notes;
}
const SOUND = /\.(ogg|opus|mp3|wav|m4a|flac|aac)$/i;
async function addFiles(fileList) {
  const dirs = new Map(), jobs = [];
  for (const f of fileList) { const path = f.webkitRelativePath || f.name, d = path.slice(0, path.lastIndexOf('/') + 1); (dirs.get(d) || dirs.set(d, []).get(d)).push(f); }
  for (const [d, fs] of dirs) {
    const notes = fs.find(f => /^notes\.(mid|chart)$/i.test(f.name));
    if (notes) jobs.push({ name: d.split('/').at(-2) || 'Song', files: fs.filter(f => SOUND.test(f.name) || /^(notes\.(mid|chart)|song\.ini)$/i.test(f.name)).map(f => [f.name.toLowerCase(), f]) });
    for (const f of fs) {
      const name = f.name.replace(/\.[^.]+$/, '');
      if (/\.sng$/i.test(f.name)) jobs.push({ name, sng: true, files: [[f.name, f]] });
      else if (f !== notes && /\.(midi?|chart)$/i.test(f.name) && !(notes && /^notes\./i.test(f.name))) jobs.push({ name, files: [[f.name.toLowerCase(), f]] });
      else if (!notes && SOUND.test(f.name)) jobs.push({ name, auto: true, files: [[f.name.toLowerCase(), f]] });
    }
  }
  if (!jobs.length) return toast('No songs found there. Use .sng files, .mid files, MP3s, or folders with notes.chart or notes.mid.');
  let done = 0, bad = 0, why = '', full = '';
  const say = t => { $('scan').textContent = t; };
  for (const j of jobs) {
    say(jobs.length > 1 ? `Reading ${done + 1} of ${jobs.length}…` : `Reading ${j.name}…`);
    try {
      let rec = { name: j.name, sng: !!j.sng, files: j.files };
      if (j.auto) Object.assign(rec, { title: j.name, artist: 'Your music', kind: 'auto', notes: await chartFrom(j.files[0][1], p => say(`Charting ${j.name}: ${Math.round(p * 100)}%`)) });
      else {
        const o = await opener(rec)(), s = await C.loadNotes(o.files, o.meta, j.name);
        Object.assign(rec, { title: s.title, artist: s.artist, charter: s.charter, kind: ['melody', 'piano', 'fret'].find(k => s.parts.some(p => p.kind === k)) });
      }
      if (!lib.some(x => x.title === rec.title && x.artist === rec.artist && x.charter === rec.charter)) {
        if (!full) try { // copy the bytes, because the phone may take back the picked file
          rec.files = await Promise.all(rec.files.map(async ([n, f]) => [n, new Blob([await f.arrayBuffer()])])); const id = await inDb('readwrite', o => o.add(rec)); rec = { ...rec, id };
        } catch (e) { full = e.message || String(e); }
        lib.push(entry(rec));
      }
    } catch (e) { bad++; why = `${j.name}: ${e.message}`; }
    if (++done % 20 === 0) { draw(); await nap(0); }
  }
  sortLib(); say(`${done - bad} read` + (bad ? `, ${bad} skipped (last: ${why})` : '')); draw();
  if (full) toast(`Added, but not all could be saved for next time (${full}).`); else try { navigator.storage?.persist?.(); } catch {}
}
for (const id of ['dir', 'files']) $(id).onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await addFiles(f); };
draw(); inDb('readonly', o => o.getAll()).then(l => { for (const r of l) lib.push(entry(r)); sortLib(); draw(); }).catch(() => {});
function tab(name) { for (const t of ['songsTab', 'pianoTab']) { $(t).hidden = t !== name; $(t + 'B').setAttribute('aria-selected', t === name); } }
for (const t of ['songsTab', 'pianoTab']) $(t + 'B').onclick = () => tab(t);

// ---------- playing a song ----------
let song = null, part = null, game = null, notes = [], audio = null, audioURL = null, back = [], backI = 0, running = false, finished = false, songT = 0, last = 0, length = 0, openId = 0, stage = null, counted = 9, lock = null;
const rate = () => +$('speed').value, cv = $('cv'), files = new Map();
async function openSong(e) {
  const id = ++openId; beatOn++; trying = false; audioCtx(); toast('Loading ' + e.title + '…');
  try {
    if (!stage) throw new Error('this browser cannot draw 3D');
    let fl = null, s = e.song;
    if (!s) {
      const o = await e.open(); fl = o.files;
      s = e.notes ? { title: e.title, artist: e.artist, parts: [{ id: 'auto', name: 'Auto chart', kind: 'auto', notes: e.notes }], lyrics: [], audio: [...fl.keys()], backing: [], look: 'inferno' } : await C.loadNotes(o.files, o.meta, e.name);
    }
    if (id !== openId) return;
    song = s; song.files = fl;
    $('karaokeL').hidden = !s.audio.some(n => n.startsWith('vocals')) || s.audio.length < 2; $('karaoke').checked = false;
    $('part').replaceChildren(...s.parts.map((p, i) => new Option(p.name, i))); $('part').value = ['melody', 'piano', 'auto', 'fret'].map(k => s.parts.findIndex(p => p.kind === k)).find(i => i >= 0); $('partL').hidden = s.parts.length < 2;
    $('wait').checked = store.get('practice', true); showMode();
    await loadAudio(); if (id !== openId) return;
    sweepId++; $('home').hidden = true; $('play').hidden = false; document.body.classList.add('inplay'); $('toast').hidden = true;
    $('title').textContent = s.title; stage.home = false; $('artist').textContent = s.artist || '';
    setup(); size();
  } catch (err) { if (id === openId) toast('Could not open this song: ' + err.message); }
}
// Song time and file time differ when a slowed copy is playing.
let stretched = 1, loadId = 0; const audioAt = () => audio.currentTime * stretched, audioTo = t => { audio.currentTime = Math.max(0, Math.min(t, audioEnd() || t)) / stretched; }, audioEnd = () => isFinite(audio.duration) ? audio.duration * stretched : 0;
async function loadAudio() {
  const id = ++loadId; if (audio) audio.pause(); if (audioURL) URL.revokeObjectURL(audioURL); audio = audioURL = leadGain = null;
  let blob;
  if (song.remix) {
    if (viaPiano()) return; // the piano plays the band from notes instead
    try { blob = files.get(song.id); if (!blob) { const r = await fetch(`songs/${song.id}.mp3`); if (!r.ok) throw 0; files.set(song.id, blob = await r.blob()); } }
    catch { return toast('Could not download the music, so a simpler version will play.'); }
  } else {
    if (!song.files || !song.audio.length) return;
    blob = await mix(song.files, song.audio.filter(n => !($('karaoke').checked && n.startsWith('vocals'))));
  }
  let k = 1; if (rate() < 1) try { toast('Making the slower version…'); const r = rate(); blob = await slowed(blob, r); k = r; } catch (e) { console.warn(e); }
  if (id !== loadId) return;
  audioURL = URL.createObjectURL(blob); stretched = k;
  const a = new Audio(audioURL); a.preservesPitch = true;
  await new Promise((ok, no) => { a.oncanplay = ok; a.onerror = () => no(new Error('this browser cannot play its audio')); a.load(); });
  audio = a; wire(a, song.remix);
}
async function reload(sound) { if (sound) { pause(); over('Loading…', '', 'Play'); $('go').disabled = true; try { await loadAudio(); } catch (e) { toast(e.message); } $('go').disabled = false; } setup(); }
const mkGame = list => new C.Game(list, { wait: $('wait').checked, single: $('single').checked, ahead: $('ahead').checked, accept: $('accept').value });
function setup() { // new part, option or restart
  pause(); showSync(); part = song.parts[+$('part').value];
  const off = +$('sync').value / 1000;
  const mine = Music.thin(part.notes, $('level').value);
  notes = C.fitToRange(mine, lo, hi).map(n => ({ ...n, t: n.t + off }));
  game = mkGame(notes); held.clear(); holding.clear();
  // The rewritten backing is only for the piano's speaker. Through the phone, songs stay as they were.
  back = audio ? [] : viaPiano() && song.pianoBack ? song.pianoBack.map(n => ({ ...n, ch: n.pitch < 48 ? 1 : 2, vel: 84 })) : song.remix ? Music.asMidi(song.arrangement, song.feel) : song.backing.filter(b => b.id !== part.id).flatMap(b => b.notes.map(n => ({ ...n, ch: b.ch === 9 ? 9 : 2, vel: 60 })));
  // In your own MIDI files, the notes an easier level leaves out move to the band, so the music stays whole.
  if (!audio && song.files && part.kind === 'piano') { const kept = new Set(mine); back = back.concat(part.notes.filter(n => !kept.has(n)).map(n => ({ ...n, ch: 2, vel: 60 }))); }
  if (!audio && $('tune').value === 'always') back = back.concat(notes.map(n => ({ ...n, ch: 3, vel: 100 })));
  if (!audio && song.bars && !song.files && viaPiano() && drumBy === 'notes') back = back.concat(Music.drumNotes(song.bars));
  back.sort((a, b) => a.t - b.t); backI = 0;
  length = Math.max(audio ? audioEnd() : 0, ...game.groups.map(g => g.t + 1), 1);
  songT = game.wait ? -2 : -3.2; counted = 9; finished = false; if (audio) audio.currentTime = 0; if (leadGain) duck(false);
  stage.setSong({ groups: game.groups, beats: (song.beats || []).map(b => ({ ...b, t: b.t + off })), look: song.look || 'inferno' }); lineKey = '';
  $('result').hidden = true;
  const b = best[`${song.title}|${$('level').value}`];
  over(b ? `Best: ${b.score.toLocaleString()} ${starText(b.stars)}` : 'Ready?', !game.groups.length ? 'None of these notes fit your key range. Set the range again under Piano.'
    : part.kind === 'fret' ? 'This song only has guitar-style buttons, so the five colours become C, D, E, F and G. The rhythm is right, but the notes will not match the tune.'
    : part.kind === 'auto' ? 'Keylight worked out these notes by listening, so expect some odd ones.'
    : game.wait ? `The song stops and waits until you press the right key. ${keyHelp()}` : `The song keeps going, so miss a note and it is gone. ${keyHelp()} On long notes, keep the key down until the bar runs out.`, 'Play');
}
const keyHelp = () => kb.ts ? 'On the piano, red means get ready and green means press now.' : 'Keys light up orange, then turn white when it is time.';
function over(h, p, b) { $('oh').textContent = h; $('op').textContent = p; $('go').textContent = b; $('over').hidden = false; $('hud').hidden = true; }
function start() {
  if (finished) setup();
  audioCtx(); if (audio) audio.playbackRate = rate() / stretched; if (viaPiano()) pianoBand();
  if (drumming) drums(false); ctl('effect', 0); // the background glow can hide the guide lights
  if (kb.ts) { if ($('match').checked) ctl('tone', song.voice ?? +$('tone').value); if ($('quiet').checked) ctl('volume', 0); guide(true); shown.clear(); } // changing the tone might leave follow-along mode, so ask for it again
  sweepId++; running = true; document.body.classList.add('live'); last = wall(); $('over').hidden = true; $('hud').hidden = false; $('go').blur();
  navigator.wakeLock?.request('screen').then(l => { if (running) lock = l; else l.release(); }).catch(() => {}); // both hands are on the piano, so stop the phone going to sleep
  if (kb.out && !info.notes) setTimeout(() => { if (running && !info.notes) toast('Keylight has not heard your keyboard yet. You can tap the piano on screen.'); }, 9000);
}
function pause() {
  if (running && kb.ts && $('quiet').checked) keyVolume(+$('vol').value);
  boxReset();
  running = false; document.body.classList.remove('live'); if (audio) audio.pause(); showLights(new Map()); if (lock) { lock.release().catch(() => {}); lock = null; }
}
$('go').onclick = start;
$('pause').onclick = () => { if (running) { pause(); over('Paused', '', 'Continue'); } else if (!finished) start(); };
$('again').onclick = () => { setup(); start(); };
$('back').onclick = () => { openId++; pause(); if (kb.ts && $('match').checked) ctl('tone', +$('tone').value); if ($('effect').value !== '') ctl('effect', +$('effect').value); $('play').hidden = true; $('home').hidden = false; document.body.classList.remove('inplay'); draw(); lobby(); };
for (const id of ['part', 'single', 'ahead']) $(id).onchange = setup;
// Practice stops until the right key is pressed. Perform keeps going whatever happens.
const showMode = () => { $('practice').setAttribute('aria-pressed', $('wait').checked); $('perform').setAttribute('aria-pressed', !$('wait').checked); };
for (const id of ['practice', 'perform']) $(id).onclick = () => { $('wait').checked = id === 'practice'; store.set('practice', $('wait').checked); showMode(); setup(); };
$('accept').value = store.get('accept2', 'exact'); $('accept').onchange = () => { store.set('accept2', $('accept').value); setup(); };
$('speed').onchange = async () => { // same place, new speed
  if (!audio) return; const id = loadId + 1, was = $('go').textContent; $('go').disabled = true; $('go').textContent = 'Loading…';
  try { await loadAudio(); } catch (e) { toast(e.message); } if (id !== loadId) return; $('go').disabled = false; $('go').textContent = was; $('toast').hidden = true;
};
$('karaoke').onchange = () => reload(true);
$('seek').onchange = () => {
  if (finished) setup();
  songT = $('seek').value / 1000 * length; counted = 0;
  game = mkGame(notes.filter(n => n.t >= songT)); backI = back.findIndex(n => n.t >= songT); if (backI < 0) backI = back.length;
  if (audio) audioTo(songT); showLights(new Map()); stage.setSong({ groups: game.groups, beats: song.beats || [], look: song.look || 'inferno' });
};
document.addEventListener('visibilitychange', () => { if (document.hidden && running) $('pause').click(); });
addEventListener('pagehide', () => ctl('allOff'));
showSync();

// Two lights to learn: red is coming up, green is now. A held key stays green until it is time to let go.
// Only these: TuPTuP's own app never sends palette colours outside 1-7 and replaces 0, so others may stay dark.
const holding = new Map(); // keys being held, lit until it is time to let go
const NEXT = 103, NOW = 104, PRACTICE = { 1: 13, 2: 12, 3: 11, 5: 11 };
let screenLit = new Map();
function arcadeLights(now) {
  const m = new Map(), s = new Map(), base = game.lights(songT, now);
  if (songT < 0 && songT > -3 && notes[0]?.t - songT > 1) for (let i = 0; i < 9; i++) m.set(lo + Math.round(i * (hi - lo) / 8), songT > -1 ? NOW : NEXT); // the count-in uses the same two colours
  else for (let i = game.idx; i < game.groups.length && game.groups[i].t - songT < 0.9 && m.size < 9; i++) for (const n of game.groups[i].notes) if (!n.state && !m.has(n.pitch) && !game.dark.has(n.pitch)) { const hot = game.groups[i].t - songT < 0.14; m.set(n.pitch, hot ? NOW : NEXT); s.set(n.pitch, hot ? 12 : 11); }
  for (const p of holding.keys()) { m.delete(p); m.set(p, NOW); s.set(p, 12); }
  for (const [p, c] of base) if (c === C.COLOR.red && !m.has(p)) s.set(p, 13);
  screenLit = s; return kb.ts ? m : base;
}
let slow = 0, quality = Math.min(2, devicePixelRatio || 1), frames = 0;
// Behind the menus the hall keeps turning quietly, at a third of the frame rate to save the battery.
let idle = 0, idleT = 0;
function lobby() { stage.home = true; stage.setSong({ groups: [], look: 'inferno' }); size(); }
function frame() {
  requestAnimationFrame(frame);
  if ($('play').hidden) { last = wall(); if (!taps && ++idle % 3 === 0 && scrollY < innerHeight) { const dt = Math.min(0.1, (last - idleT) / 1000); idleT = last; stage.draw({ t: last / 3000, dt, held, lit: screenLit, over: false, heat: 0, levels: null, wave: null }); } return; }
  const now = wall(), gap = (now - last) / 1000, dt = Math.min(0.1, gap); last = now;
  if (gap < 0.5 && ++frames > 20) { slow = slow * 0.96 + gap * 0.04; if (slow > 0.026 && quality > 0.7) { quality = Math.max(0.7, quality * 0.8); slow = 0; frames = 0; size(); } } // keep it smooth on weaker phones
  if (running) {
    const lim = game.limit(), stuck = songT >= lim, r = rate();
    if (stuck) { if (audio && !audio.paused) audio.pause(); }
    else {
      songT = Math.min(lim, songT + dt * r);
      if (audio && songT >= 0 && !audio.ended) {
        if (audio.paused) { if (Math.abs(audioAt() - songT) > 0.12) audioTo(songT); audio.play().catch(() => {}); }
        else { // glide towards the sound. Phones report its position in rough steps, so following it exactly looks like stutter.
          const err = audioAt() - songT, most = dt * r * 0.2; songT = Math.min(lim, songT + (Math.abs(err) > 0.4 ? err : Math.max(-most, Math.min(most, err * dt * 5)))); }
      }
    }
    const c = Math.ceil(-songT); if (!game.wait && c < counted && c >= 0 && c <= 3) { counted = c; shout(c ? String(c) : 'Go'); if (viaPiano()) click(!c, 110, 0.05); else blip(c ? 72 : 84, 0.08, 0.25); }
    while (backI < back.length && back[backI].t <= songT) { const n = back[backI++]; if (songT - n.t > 0.3) continue; if (viaPiano()) { if (n.ch !== 9 || drumBy === 'notes') pianoNote(n.ch, n.pitch, n.ch === 2 ? 80 : n.vel, n.d / r); } else blip(n.pitch, n.d / r, n.vel / 700, n.ch === 9 ? n.pitch : 0); }
    boxTick(stuck, dt);
    const miss = game.misses; game.update(songT); if (game.misses > miss) { duck(true); stage.miss(); judge('Miss', 'bad'); }
    holding.clear();
    for (const g of game.groups.slice(Math.max(0, game.idx - 8), game.idx + 1)) for (const n of g.notes) {
      if (n.state !== 1 || n.d < Stage.HOLD || n.drop || n.held) continue; const left = n.t + n.d - songT;
      if (left <= 0.12) { n.held = true; game.score += 100 * game.multiplier(songT); judge('Held', 'great'); } // a little early is fine
      else if (held.has(n.by)) { game.score += Math.round(dt * 200 * game.multiplier(songT)); holding.set(n.by, n.pitch % 12); }
      else if (songT > n.t + 0.1) { n.drop = true; duck(true); judge('Let go too soon', 'bad'); }
    }
    if (game.wait) { const l = game.lights(songT, now); screenLit = new Map([...l].map(([p, c]) => [p, PRACTICE[c] ?? 12])); showLights(kb.ts ? new Map([...l].filter(([, c]) => c !== C.COLOR.red).map(([p, c]) => [p, c === C.COLOR.green ? NOW : NEXT])) : l); } else showLights(arcadeLights(now));
    if (songT >= length || (game.done && !audio && backI >= back.length && songT > game.groups.at(-1)?.t + 1.2)) finish();
  } else screenLit = new Map();
  if (audio && meter) { meter.getByteFrequencyData(levels); meter.getByteTimeDomainData(wave); }
  stage.draw({ t: songT, dt, held, lit: screenLit, over: running && game.over(songT), heat: running ? Math.min(1, game.streak / 40) : 0.25, levels: audio && running ? levels : null, wave: audio && running ? wave : null });
  hud(); lyrics();
}
function finish() {
  pause(); finished = true; const stars = game.stars(), key = `${song.title}|${$('level').value}`, old = best[key], record = !game.wait && rate() === 1 && game.score > (old?.score || 0);
  if (record) { best[key] = { score: game.score, stars: Math.max(stars, old?.stars || 0) }; store.set('best', best); }
  const acc = Math.round(game.accuracy() * 100), full = game.hits === game.total && !game.wrong;
  over(`${acc}% accurate`, `${game.hits} of ${game.total} notes, ${game.wrong} wrong keys, best streak ${game.best}.` + (game.wait ? '' : ` ${game.rating.perfect} perfect, ${game.rating.great} great, ${game.rating.good} good.`), 'Play again');
  $('result').hidden = false; $('stars').textContent = starText(stars); $('final').textContent = game.score.toLocaleString(); $('record').textContent = full ? 'Full combo!' : record && old ? 'New best score' : ''; stage.boom();
  if (kb.out) sweep(kb.ts ? NEXT : 0).then(() => stars > 4 && finished && sweep(kb.ts ? NEXT : 0)).then(() => { if (finished && $('effect').value !== '') ctl('effect', +$('effect').value); });
}

// ---------- score and messages ----------
const replay = (e, text, cls) => { e.textContent = text; e.className = cls; e.getAnimations().forEach(a => { a.cancel(); a.play(); }); };
const judge = (t, cls) => replay($('judge'), t, cls), shout = t => replay($('shout'), t, 'go');
$('charge').innerHTML = '<i></i>'.repeat(12);
const drawn = {}; const put = (id, v) => { if (drawn[id] !== v) { drawn[id] = v; $(id).textContent = v; } };
function hud() {
  put('score', game.score.toLocaleString()); put('mult', `×${game.multiplier(songT)}`); const fill = game.over(songT) ? (game.overUntil - songT) / 12 : game.charge; $('charge').childNodes.forEach((e, i) => { e.style.opacity = Math.max(0.13, Math.min(1, fill * 12 - i)); }); put('streak', game.streak > 1 ? `${game.streak} streak` : '');
  const o = game.over(songT); $('hud').classList.toggle('od', o); $('done').style.transform = `scaleX(${Math.min(1, Math.max(0, songT / length))})`;
  const mm = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
  put('time', `${mm(songT)} / ${mm(length)}`); if (document.activeElement !== $('seek') || running) $('seek').value = Math.max(0, songT / length * 1000);
}
let lineKey = '';
function lyrics() {
  const L = song.lyrics, t = songT - +$('sync').value / 1000; $('lyrics').hidden = !L.length || !$('over').hidden; if (!L.length) return;
  let i = L.findIndex(l => l.end > t); if (i < 0) i = L.length - 1;
  const n = L[i].words.filter(w => w.t <= t + 0.03).length, key = song.title + i + '/' + n; if (key === lineKey) return; lineKey = key;
  $('line').replaceChildren(...L[i].words.map((w, j) => { const s = document.createElement('span'); s.textContent = w.text + (w.join ? '' : ' '); if (j < n) s.className = 'sung'; return s; }));
  $('after').textContent = L[i + 1] ? L[i + 1].words.map(w => w.text + (w.join ? '' : ' ')).join('') : '';
}
function size() { if (stage) stage.resize(cv.clientWidth, cv.clientHeight, $('play').hidden ? Math.min(1, quality) : quality); }
new ResizeObserver(size).observe(cv);
const ptr = new Map();
cv.onpointerdown = e => { const r = cv.getBoundingClientRect(), p = stage.pick(e.clientX - r.left, e.clientY - r.top); if (p !== null) { ptr.set(e.pointerId, p); keyDown(p); } };
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { keyUp(ptr.get(e.pointerId)); ptr.delete(e.pointerId); });
if (!navigator.bluetooth && !navigator.requestMIDIAccess) $('status').textContent = 'This browser cannot reach the piano. Use Bluefy on iPhone, or Chrome on a computer or Android. You can still play on screen.';
showMenus(); showHeard();
try { stage = Stage.createStage(cv, matchMedia('(prefers-reduced-motion: reduce)').matches); lobby(); requestAnimationFrame(frame); } catch (e) { console.warn(e); toast('This browser cannot draw 3D, so the game will not run here.'); }
// The title nearest the middle of the screen catches fire as you scroll.
const near = new IntersectionObserver(l => { for (const e of l) e.target.classList.toggle('near', e.isIntersecting); }, { rootMargin: '-56% 0px -43% 0px' }), watchRows = () => { near.disconnect(); for (const li of $('songs').children) near.observe(li); };
new MutationObserver(watchRows).observe($('songs'), { childList: true }); watchRows();
