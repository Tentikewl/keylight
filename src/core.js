// Song parsing, MIDI framing and game rules. No DOM here, so it can be tested in Node.
(function (root) {
'use strict';
const NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const noteName = p => NOTE_NAMES[p % 12] + (Math.floor(p / 12) - 1);
const text = b => {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1252').decode(b); }
};
const stripTags = s => (s || '').replace(/<[^>]*>/g, '').trim();

// ---------- timing ----------
function tempoMap(ppq, tempos) { // tempos: [{tick, us}] microseconds per quarter note
  const list = [...tempos].sort((a, b) => a.tick - b.tick);
  if (!list.length || list[0].tick > 0) list.unshift({ tick: 0, us: 500000 });
  let sec = 0;
  const pts = list.map((p, i) => {
    if (i) sec += (p.tick - list[i - 1].tick) * list[i - 1].us / 1e6 / ppq;
    return { tick: p.tick, us: p.us, sec };
  });
  return tick => {
    let lo = 0, hi = pts.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pts[m].tick <= tick) lo = m; else hi = m - 1; }
    return pts[lo].sec + (tick - pts[lo].tick) * pts[lo].us / 1e6 / ppq;
  };
}

// ---------- standard MIDI file ----------
function parseMidi(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = o => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (b.length < 14 || tag(0) !== 'MThd') throw new Error('This is not a MIDI file');
  const ppq = dv.getUint16(12);
  if (ppq & 0x8000) throw new Error('This MIDI file uses SMPTE timing, which is not supported');
  let pos = 8 + dv.getUint32(4);
  const tracks = [], tempos = [], meters = [];
  while (pos + 8 <= b.length) {
    const id = tag(pos), end = Math.min(b.length, pos + 8 + dv.getUint32(pos + 4));
    let p = pos + 8; pos = end;
    if (id !== 'MTrk') continue;
    const vlq = () => { let v = 0, c; do { c = b[p++]; v = v * 128 + (c & 127); } while (c & 128 && p < end); return v; };
    const tr = { name: '', notes: [], texts: [] }, open = new Map();
    let tick = 0, run = 0;
    const close = (key, at) => {
      const q = open.get(key);
      if (q && q.length) { const n = q.shift(); n.end = at; }
    };
    while (p < end) {
      tick += vlq();
      let st = b[p];
      if (st & 128) p++; else st = run;
      if (st === 0xff) {
        const type = b[p++], len = vlq(), data = b.subarray(p, p + len); p += len;
        if (type === 0x51) tempos.push({ tick, us: data[0] << 16 | data[1] << 8 | data[2] });
        else if (type === 0x58) meters.push(data[0] + '/' + 2 ** data[1]);
        else if (type === 3 && !tr.name) tr.name = text(data).trim();
        else if (type === 5 || type === 1) tr.texts.push({ tick, text: text(data), lyric: type === 5 });
        else if (type === 0x2f) break;
      } else if (st === 0xf0 || st === 0xf7) { const len = vlq(); p += len; }
      else {
        run = st;
        const hi = st & 0xf0, ch = st & 15, d1 = b[p++], d2 = hi === 0xc0 || hi === 0xd0 ? 0 : b[p++];
        const key = ch * 128 + d1;
        if (hi === 0x90 && d2) {
          const n = { tick, end: tick, pitch: d1, ch };
          tr.notes.push(n); (open.get(key) || open.set(key, []).get(key)).push(n);
        } else if (hi === 0x80 || hi === 0x90) close(key, tick);
      }
    }
    for (const q of open.values()) for (const n of q) n.end = tick;
    tracks.push(tr);
  }
  return { ppq, tracks, tempos, meters, toSec: tempoMap(ppq, tempos) };
}

// ---------- lyrics ----------
// Rock Band markers: "-" and "=" join syllables, "+" slides, "#" and "^" are unpitched, "$" hides, "%" range split.
function cleanSyllable(raw) {
  const s = stripTags(raw.replace(/[\r\n]/g, ''));
  const slide = /^\+/.test(s);
  const unpitched = /[#^*]/.test(s);
  let t = s.replace(/[+#^*%$/\\"]/g, '').replace(/_/g, ' ').replace(/§/g, '‿').trim();
  const join = /[-=]$/.test(t);
  if (join) t = t.replace(/-$/, '').replace(/=$/, '-');
  return { text: t, join, slide, unpitched };
}
function makeLines(words, phrases) {
  const lines = [];
  if (phrases && phrases.length) {
    for (const p of phrases) {
      const w = words.filter(x => x.t >= p.t - 0.01 && x.t < p.end - 0.001);
      if (w.length) lines.push({ t: p.t, end: p.end, words: w });
    }
    if (lines.length) return lines;
  }
  let cur = null;
  for (const w of words) {
    const prev = cur && cur.words[cur.words.length - 1];
    if (!cur || w.newLine || (!prev.join && (w.t - prev.t > 2 || cur.words.length >= 10))) lines.push(cur = { t: w.t, end: w.t, words: [] });
    cur.words.push(w); cur.end = w.t + 2;
  }
  return lines;
}

// ---------- parts ----------
const FRET_KEYS = [60, 62, 64, 65, 67]; // green..orange become C D E F G
const secNotes = (notes, toSec, pitch) => notes.map(n => {
  const t = toSec(n.tick);
  return { t, d: Math.max(0.05, toSec(n.end) - t), pitch: pitch ? pitch(n) : n.pitch };
}).sort((a, b) => a.t - b.t || a.pitch - b.pitch);

function fromHarmonix(mid) {
  const parts = []; let lyrics = [];
  const get = n => mid.tracks.find(t => t.name.toUpperCase() === n);
  const vocals = [['PART VOCALS', 'Vocal melody'], ['HARM1', 'Harmony 1'], ['HARM2', 'Harmony 2'], ['HARM3', 'Harmony 3']];
  for (const [id, name] of vocals) {
    const tr = get(id); if (!tr) continue;
    const syl = new Map();
    for (const x of tr.texts) if (!/^\s*\[/.test(x.text)) syl.set(x.tick, cleanSyllable(x.text));
    const sung = tr.notes.filter(n => n.pitch >= 36 && n.pitch <= 84 && !(syl.get(n.tick) || {}).unpitched);
    // Charts without real pitch put every syllable on one note; that is no melody.
    if (sung.length > 4 && new Set(sung.map(n => n.pitch)).size > 2)
      parts.push({ id, name, kind: 'melody', notes: secNotes(sung, mid.toSec) });
    if (!lyrics.length) {
      const words = [...syl].filter(([, s]) => s.text && !s.slide).map(([tick, s]) => ({ t: mid.toSec(tick), text: s.text, join: s.join })).sort((a, b) => a.t - b.t);
      const seen = new Set();
      const phr = tr.notes.filter(n => (n.pitch === 105 || n.pitch === 106) && !seen.has(n.tick) && seen.add(n.tick))
        .map(n => ({ t: mid.toSec(n.tick), end: mid.toSec(n.end) })).sort((a, b) => a.t - b.t);
      lyrics = makeLines(words, phr);
    }
  }
  for (const [s, lab] of [['X', 'Expert'], ['H', 'Hard'], ['M', 'Medium'], ['E', 'Easy']]) {
    const tr = get('PART REAL_KEYS_' + s);
    const ns = tr ? tr.notes.filter(n => n.pitch >= 48 && n.pitch <= 72) : [];
    if (ns.length) parts.push({ id: 'PK' + s, name: `Piano part, ${lab}`, kind: 'piano', notes: secNotes(ns, mid.toSec) });
  }
  const frets = [['PART KEYS', 'Keys'], ['PART GUITAR', 'Guitar'], ['T1 GEMS', 'Guitar'], ['PART BASS', 'Bass'], ['PART RHYTHM', 'Rhythm']];
  for (const [id, inst] of frets) {
    const tr = get(id); if (!tr) continue;
    for (const [base, lab] of [[96, 'Expert'], [84, 'Hard'], [72, 'Medium'], [60, 'Easy']]) {
      const ns = tr.notes.filter(n => n.pitch >= base && n.pitch < base + 5);
      if (ns.length) parts.push({ id: id + lab, name: `${inst} buttons, ${lab}`, kind: 'fret', notes: secNotes(ns, mid.toSec, n => FRET_KEYS[n.pitch - base]) });
    }
  }
  return { parts, lyrics, backing: [] };
}

function fromPlainMidi(mid) {
  const groups = [];
  mid.tracks.forEach((tr, i) => {
    const by = new Map();
    for (const n of tr.notes) (by.get(n.ch) || by.set(n.ch, []).get(n.ch)).push(n);
    for (const [ch, ns] of by) groups.push({ id: `${i}/${ch}`, ch, name: (tr.name || `Track ${i + 1}`) + (by.size > 1 ? ` (channel ${ch + 1})` : ''), notes: secNotes(ns, mid.toSec) });
  });
  const score = g => (/melod|vocal|voice|lead|right|treble/i.test(g.name) ? 1000 : 0) + (/bass|left|drum/i.test(g.name) ? -500 : 0)
    + g.notes.reduce((s, n) => s + n.pitch, 0) / g.notes.length;
  const parts = groups.filter(g => g.ch !== 9).sort((a, b) => score(b) - score(a))
    .map(g => ({ id: g.id, name: g.name, kind: 'piano', notes: g.notes }));
  const src = mid.tracks.map(t => t.texts.filter(x => x.lyric || (t.name !== x.text && /^[\\/ ]?[\p{L}'’,.!? -]{1,16}$/u.test(x.text))))
    .sort((a, b) => b.length - a.length)[0] || [];
  let lyrics = [];
  if (src.length > 8) {
    const spaced = src.some(x => /^ | $/.test(x.text.replace(/[\r\n]/g, '')));
    const words = src.map((x, i) => {
      const s = cleanSyllable(x.text), nx = src[i + 1];
      const join = spaced ? !/ $/.test(x.text) && !!nx && !/^[ \\/\r\n]/.test(nx.text) : s.join;
      return { t: mid.toSec(x.tick), text: s.text, join, newLine: /^[\\/\r\n]/.test(x.text) };
    }).filter(w => w.text);
    lyrics = makeLines(words);
  }
  return { parts, lyrics, backing: groups };
}

// ---------- .chart ----------
function parseChart(str) {
  const sec = {};
  for (const m of str.matchAll(/\[([^\]\r\n]+)\]\s*\{([\s\S]*?)\r?\n\s*\}/g)) sec[m[1].trim()] = m[2].split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!sec.Song) throw new Error('This .chart file has no [Song] section');
  const meta = {};
  for (const l of sec.Song) { const m = l.match(/^(\w+)\s*=\s*"?(.*?)"?$/); if (m) meta[m[1].toLowerCase()] = m[2]; }
  const ev = k => (sec[k] || []).map(l => l.match(/^(\d+)\s*=\s*(\w+)\s*(.*)$/)).filter(Boolean).map(m => ({ tick: +m[1], type: m[2], rest: m[3] }));
  const toSec = tempoMap(+meta.resolution || 192, ev('SyncTrack').filter(e => e.type === 'B').map(e => ({ tick: e.tick, us: 6e10 / +e.rest })));
  const parts = [];
  for (const [key, inst] of [['Keyboard', 'Keys'], ['Single', 'Guitar'], ['DoubleBass', 'Bass'], ['DoubleRhythm', 'Rhythm']])
    for (const lab of ['Expert', 'Hard', 'Medium', 'Easy']) {
      const ns = ev(lab + key).filter(e => e.type === 'N').map(e => { const [f, len] = e.rest.split(/\s+/).map(Number); return { tick: e.tick, end: e.tick + len, pitch: f }; }).filter(n => n.pitch < 5);
      if (ns.length) parts.push({ id: lab + key, name: `${inst} buttons, ${lab}`, kind: 'fret', notes: secNotes(ns, toSec, n => FRET_KEYS[n.pitch]) });
    }
  const words = [], phrases = [];
  for (const e of ev('Events')) {
    const s = e.rest.replace(/^"|"$/g, ''), t = toSec(e.tick), open = phrases[phrases.length - 1];
    if (/^phrase_start/.test(s)) { if (open && open.end === Infinity) open.end = t; phrases.push({ t, end: Infinity }); }
    else if (/^phrase_end/.test(s)) { if (open) open.end = t; }
    else if (/^lyric /.test(s)) { const c = cleanSyllable(s.slice(6)); if (c.text) words.push({ t, text: c.text, join: c.join }); }
  }
  return { parts, lyrics: makeLines(words, phrases), backing: [], meta };
}

function parseIni(str) {
  const o = {};
  for (const l of str.split(/\r?\n/)) { const m = l.match(/^\s*([^=;[]+?)\s*=\s*(.*?)\s*$/); if (m) o[m[1].toLowerCase()] = m[2]; }
  return o;
}

// ---------- .sng container. read(from, to) returns bytes, so big files are never loaded whole. ----------
async function openSng(read, size) {
  let b = await read(0, Math.min(size, 65536));
  if (text(b.subarray(0, 6)) !== 'SNGPKG') throw new Error('This is not a .sng song');
  const need = async n => { if (n > size) throw new Error('This .sng file is damaged'); if (n > b.length) b = await read(0, Math.min(size, n + 65536)); };
  const dv = () => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u64 = o => Number(dv().getBigUint64(o, true));
  const mask = b.slice(10, 26);
  let p = 26;
  const metaEnd = p + 8 + u64(p); await need(metaEnd + 16);
  const count = u64(p + 8); p += 16;
  const meta = {};
  const str = () => { const n = dv().getInt32(p, true); p += 4; const s = text(b.subarray(p, p + n)); p += n; return s; };
  for (let i = 0; i < count; i++) { const k = str(); meta[k.toLowerCase()] = str(); }
  p = metaEnd;
  await need(p + 8 + u64(p));
  const n = u64(p + 8); p += 16;
  const files = new Map();
  for (let i = 0; i < n; i++) {
    const l = b[p++], name = text(b.subarray(p, p + l)); p += l;
    const len = u64(p), off = u64(p + 8); p += 16;
    if (off + len > size) throw new Error('This .sng file is damaged');
    files.set(name.toLowerCase(), async () => {
      const d = (await read(off, off + len)).slice();
      for (let j = 0; j < d.length; j++) d[j] ^= mask[j & 15] ^ (j & 255);
      return d;
    });
  }
  return { meta, files };
}

// A MIDI file with drums, one speed and four beats to the bar can use the piano's built-in beats. Bars without drums stay quiet.
function drumBars(mid) {
  const hits = mid.tracks.flatMap(t => t.notes.filter(n => n.ch === 9)), us = new Set(mid.tempos.map(t => t.us));
  if (hits.length < 16 || us.size > 1 || mid.meters.some(m => m !== '4/4')) return;
  const bar = mid.ppq * 4, spb = mid.toSec(mid.ppq), on = new Set(hits.map(n => Math.floor(n.tick / bar))), kit = spb < 0.4 ? 17 : 2, out = [];
  for (let i = 0; i <= Math.max(...on) + 1; i++) { const k = on.has(i) ? kit : undefined; out.push({ t: i * 4 * spb, spb, beats: 4, style: 'groove', first: i % 8 === 0 || (i > 0 && out[i - 1].kit !== k), kit: k, mul: 1 }); }
  return out;
}
// files: Map(lowercase name -> async () => bytes)
const AUDIO = /\.(ogg|opus|mp3|wav|m4a|flac)$/;
async function loadNotes(files, meta, fallbackTitle) {
  if (files.has('song.ini')) meta = { ...parseIni(text(await files.get('song.ini')())), ...meta };
  let r;
  const names = [...files.keys()], midName = files.has('notes.mid') ? 'notes.mid' : names.find(n => /\.midi?$/.test(n)), chartName = names.find(n => /\.chart$/.test(n));
  if (midName) {
    const mid = parseMidi(await files.get(midName)());
    r = mid.tracks.some(t => /^(PART |HARM\d|T1 GEMS)/i.test(t.name)) ? fromHarmonix(mid) : { ...fromPlainMidi(mid), bars: drumBars(mid) };
  } else if (chartName) r = parseChart(text(await files.get(chartName)()));
  else throw new Error('No notes file found');
  meta = { ...(r.meta || {}), ...meta };
  const shift = meta.delay !== undefined ? (+meta.delay || 0) / 1000 : (+meta.offset || 0);
  if (shift) {
    for (const g of new Set([...r.parts, ...r.backing])) for (const n of g.notes) n.t += r.backing.includes(g) ? 0 : shift;
    for (const l of r.lyrics) { l.t += shift; l.end += shift; for (const w of l.words) w.t += shift; }
  }
  if (!r.parts.length) throw new Error('No playable notes found');
  return {
    title: stripTags(meta.name) || fallbackTitle, artist: stripTags(meta.artist), charter: stripTags(meta.charter || meta.frets),
    parts: r.parts, lyrics: r.lyrics, backing: r.backing, bars: shift ? undefined : r.bars,
    audio: names.filter(n => AUDIO.test(n) && !/^(preview|crowd)/.test(n)),
  };
}

// ---------- keyboard range ----------
function fitToRange(notes, lo, hi) { // move by whole octaves, then fold whatever still sticks out
  let best = 0, bestIn = -1;
  for (const s of [0, 12, -12, 24, -24, 36, -36]) {
    const n = notes.filter(x => x.pitch + s >= lo && x.pitch + s <= hi).length;
    if (n > bestIn) { bestIn = n; best = s; }
  }
  return notes.map(x => {
    let p = x.pitch + best;
    while (p > hi && p - 12 >= lo) p -= 12;
    while (p < lo && p + 12 <= hi) p += 12;
    return { ...x, pitch: p };
  }).filter(x => x.pitch >= lo && x.pitch <= hi);
}

function groupNotes(notes, single) { // chords: starts within 30 ms belong together
  const gs = [];
  for (const n of [...notes].sort((a, b) => a.t - b.t)) {
    const g = gs[gs.length - 1];
    if (g && n.t - g.t < 0.03) { if (!g.notes.some(x => x.pitch === n.pitch)) g.notes.push({ ...n, state: 0 }); }
    else gs.push({ t: n.t, notes: [{ ...n, state: 0 }] });
  }
  if (single) for (const g of gs) g.notes = [g.notes.reduce((a, b) => b.pitch > a.pitch ? b : a)];
  return gs;
}

// ---------- game ----------
const COLOR = { off: 0, red: 1, green: 2, blue: 3, yellow: 4, purple: 5, cyan: 6, white: 7 };
class Game {
  constructor(notes, { wait = true, single = false, ahead = false, accept = 'exact', win = 0.18 } = {}) {
    this.groups = groupNotes(notes, single);
    Object.assign(this, { wait, ahead, accept, win, idx: 0, hits: 0, misses: 0, wrong: 0, streak: 0, best: 0, score: 0, flash: new Map(), dark: new Map(), charge: 0, overUntil: -1e9, rating: { perfect: 0, great: 0, good: 0 }, last: null });
    this.total = this.groups.reduce((s, g) => s + g.notes.length, 0);
  }
  get next() { return this.groups[this.idx]; }
  get done() { return this.idx >= this.groups.length; }
  // Latest moment the song may reach. In wait mode it stops at the next unplayed note.
  limit() { return this.wait && this.next ? this.next.t : Infinity; }
  update(t) {
    while (this.next) {
      const g = this.next;
      if (g.notes.every(n => n.state === 1)) { this.idx++; continue; }
      if (this.wait || t <= g.t + this.win) break;
      for (const n of g.notes) if (!n.state) { n.state = 2; this.misses++; this.streak = 0; this.charge = Math.max(0, this.charge - 0.05); }
      this.idx++;
    }
  }
  press(pitch, t, wall) {
    for (let i = this.idx; i < this.groups.length && this.groups[i].t - t <= (this.wait ? 1 : this.win); i++) {
      if (this.wait && i > this.idx) break; // wait mode is strictly in order
      const left = this.groups[i].notes.filter(n => !n.state);
      const n = left.find(n => n.pitch === pitch) || (this.accept !== 'exact' && left.find(n => (n.pitch - pitch) % 12 === 0)) || (this.accept === 'any' && left[0]);
      if (!n) continue;
      // With "any key", one press plays the whole chord.
      if (this.accept === 'any') for (const o of left) if (o !== n) { o.state = 1; o.by = pitch; this.hits++; this.dark.set(o.pitch, wall + 90); }
      n.state = 1; n.by = pitch; this.hits++; this.streak++; this.best = Math.max(this.best, this.streak);
      const off = Math.abs(this.groups[i].t - t), rating = off <= 0.05 ? 'perfect' : off <= 0.1 ? 'great' : 'good'; this.rating[rating]++;
      this.last = { rating, note: n, late: t > this.groups[i].t };
      // Forty clean hits fill the overdrive bar. It then goes off by itself, because both hands are busy.
      if (!this.over(t) && (this.charge += 1 / 40) >= 1) { this.charge = 0; this.overUntil = t + 12; }
      this.score += (rating === 'perfect' ? 100 : rating === 'great' ? 75 : 50) * this.multiplier(t);
      this.dark.set(n.pitch, wall + 90); // brief dark gap, so a repeated key visibly lights again
      this.update(t);
      return true;
    }
    this.wrong++; this.streak = 0; this.flash.set(pitch, wall + 220);
    return false;
  }
  lights(t, wall) { // Map(pitch -> colour) that the keyboard should show now
    const m = new Map();
    const second = this.ahead && this.groups[this.idx + 1];
    if (second) for (const n of second.notes) if (!n.state) m.set(n.pitch, COLOR.purple);
    if (this.next) for (const n of this.next.notes) if (!n.state) m.set(n.pitch, this.next.t - t <= 0.2 ? COLOR.green : COLOR.blue);
    for (const [p, until] of this.dark) if (wall < until) m.delete(p); else this.dark.delete(p);
    for (const [p, until] of this.flash) if (wall < until) { if (!m.has(p)) m.set(p, COLOR.red); } else this.flash.delete(p);
    return m;
  }
  over(t) { return t < this.overUntil; }
  multiplier(t) { return Math.min(4, 1 + Math.floor(this.streak / 10)) * (this.over(t) ? 2 : 1); }
  stars() { const a = this.accuracy(); return [0.5, 0.7, 0.85, 0.95].filter(x => a >= x).length + 1; }
  accuracy() { const n = this.hits + this.misses + this.wrong; return n ? this.hits / n : 0; }
}

// ---------- keyboard messages (as documented for the TuPTuP TP-01) ----------
const cmd = (major, minor, value, flow = 0) => [0xf0, 0, major, minor, flow, 0, value & 127, 0xf7];
const MSG = {
  light: (p, c) => c ? [0xa1, p & 127, c] : [0xa0, p & 127, 0],
  allOff: () => [0xa0, 0, 0],
  hello: () => cmd(0x5e, 1, 1, 0x11),
  followMode: on => cmd(0x71, 1, on ? 1 : 0, 0x11), playMode: on => cmd(0x72, 1, on ? 1 : 0, 0x11),
  theme: v => cmd(1, 1, v), effect: v => cmd(1, 2, v), volume: v => cmd(2, 1, v), sound: v => cmd(2, 2, v),
};
// PartyKeys lighting, for keyboards that share its SAM5704 firmware. Message format from
// https://protocol.partykeys.org and the MIT-licensed https://github.com/LinkyJayy/openmidi
const PARTY = [0xf0, 0x05, 0x30, 0x7f, 0x7f, 0x20, 0x00];
MSG.partyPalette = on => on ? [0xf0, 0x7f, 0x30, 0x7f, 0x7f, 0x20, 0x00, 0x0f, 0x05, 0xf7] : [...PARTY, 0x71, 0, 0xf7];
MSG.partyRgb = on => on ? [...PARTY, 0x0f, 0x01, 0xf7] : null;
const SLOT = [0, 1, 5, 10, 3, 12, 7, 26]; // our colour numbers -> PartyKeys palette
const RGB = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]];

// Ways a keyboard might accept "light this key". The light finder tries them in order.
// mode: a mode the keyboard must be in first.
const LIGHT_WAYS = [
  { id: 'direct', enc: 'light' },
  { id: 'follow', enc: 'light', mode: 'followMode' },
  { id: 'play', enc: 'light', mode: 'playMode' },
  { id: 'party-palette', enc: 'palette', mode: 'partyPalette' },
  { id: 'party-rgb', enc: 'rgb', mode: 'partyRgb' },
];
function encodeLight(way, p, c) { // null when this method cannot reach the key
  if (way.enc === 'palette') return [...PARTY, 0x71, 1, p & 127, SLOT[c], 0xf7];
  if (way.enc === 'rgb') return p < 48 || p > 83 ? null : [...PARTY, 0x15, 1, ...RGB[c].flatMap(v => v ? [1, 127] : [0, 0]), 1, p - 48, 0xf7];
  return MSG.light(p, c);
}
// TuPTuP TS keyboards (such as the TS01) use a different command set from the TP-01: F0 00, two command bytes,
// a length, the data, F7. Over Bluetooth they only accept it bare, without the usual Bluetooth MIDI header.
const isTs = name => /tuptup ts/i.test(name || '');
const tsCmd = (a, b, data = []) => [0xf0, 0, a, b, data.length, ...data, 0xf7];
const ts3 = v => [v & 127, v >> 7 & 127, v >> 14 & 127];
const TS_COLOR = [0, 3, 4, 5, 6, 7, 8, 23]; // our colour numbers -> theirs
// The TS01's tone numbers, from its own app.
const TONES = {
  'Synth': [[64, 'Saw lead'], [63, 'Square lead'], [67, 'Charang lead'], [70, 'Bass and lead'], [69, 'Fifths lead'], [65, 'Calliope lead'], [66, 'Chiff lead'], [68, 'Voice lead'], [73, 'Polysynth'], [71, 'New age pad'], [72, 'Warm pad'], [74, 'Choir pad'], [75, 'Bowed pad'], [76, 'Metallic pad'], [77, 'Halo pad'], [78, 'Sweep pad']],
  'Effects': [[86, 'Sci-fi'], [84, 'Goblins'], [81, 'Crystal'], [82, 'Atmosphere'], [83, 'Brightness'], [85, 'Echoes'], [79, 'Rain'], [80, 'Soundtrack'], [100, 'Drum kit'], [91, 'Applause'], [90, 'Helicopter'], [89, 'Telephone'], [88, 'Birds'], [87, 'Seashore']],
  'Keys': [[0, 'Grand piano'], [1, 'Warm electric piano'], [2, 'Tremolo electric piano'], [7, 'Electric piano 1'], [9, 'Electric piano 2'], [8, 'Rhodes'], [10, 'Clavinet 1'], [11, 'Clavinet 2'], [18, 'Church organ'], [5, 'Slow organ'], [12, 'Rock organ'], [6, 'Accordion'], [3, 'Soft vibraphone'], [4, 'Harp']],
  'Guitar and strings': [[13, 'Nylon guitar'], [14, 'Steel guitar'], [15, 'Chorus guitar'], [16, 'Finger bass'], [17, 'Ukulele'], [19, 'Violin'], [20, 'Viola'], [21, 'Cello'], [22, 'Double bass']],
  'Wind and brass': [[23, 'Piccolo'], [24, 'Flute'], [25, 'Clarinet'], [26, 'Oboe'], [27, 'Bassoon'], [28, 'Soprano sax'], [29, 'Alto sax'], [30, 'Tenor sax'], [31, 'Baritone sax'], [32, 'Trumpet'], [33, 'French horn'], [34, 'Trombone'], [35, 'Tuba']],
  'Bells and percussion': [[36, 'Glockenspiel'], [37, 'Vibraphone'], [38, 'Celesta'], [39, 'Marimba'], [40, 'Xylophone'], [41, 'Timpani'], [42, 'Bronze bells'], [43, 'Percussion'], [44, 'Chinese percussion']],
  'Chinese': [[45, 'Erhu'], [46, 'Zhonghu'], [47, 'Gaohu'], [48, 'Morin khuur'], [49, 'Jinghu'], [50, 'Dizi'], [51, 'Suona'], [52, 'Sheng'], [53, 'Hulusi'], [54, 'Guanzi'], [55, 'Xiao'], [56, 'Xun'], [57, 'Guzheng'], [58, 'Pipa'], [59, 'Yangqin'], [60, 'Zhongruan'], [61, 'Daruan'], [62, 'Liuqin']],
  'World': [[92, 'Sitar'], [93, 'Banjo'], [94, 'Shamisen'], [95, 'Koto'], [96, 'Kalimba'], [97, 'Bagpipe'], [98, 'Harmonica'], [99, 'Tango accordion']],
};
const RHYTHMS = [[17, 'Metal'], [2, 'Pop rock 1'], [3, 'Pop rock 2'], [4, 'Pop rock 3'], [5, 'Pop rock 4'], [6, 'Pop rock 5'], [7, 'Pop rock 7'], [8, 'Pop rock 8'], [9, 'Pop rock 9'], [10, 'Pop rock 10'], [13, 'Funk 1'], [14, 'Funk 2'], [15, 'Funk 3'], [11, 'Blues 1'], [12, 'Blues 2'], [16, 'Jazz'], [0, 'Waltz blues 1 (3/4)'], [1, 'Waltz blues 2 (3/4)'], [18, 'Pop rock 1 (6/8)'], [19, 'Pop rock 2 (6/8)'], [20, 'Pop rock 3 (6/8)'], [21, 'Blues (6/8)'], [22, 'Jazz (6/8)']];
const TS = {
  hello: () => tsCmd(5, 7), // asks for the firmware version
  guide: on => tsCmd(0x73, 1, ts3(on ? 1 : 0)), // follow-along mode
  sing: on => tsCmd(0x72, 1, ts3(on ? 1 : 0)), // play-and-sing mode, which TuPTuP's app turns on for its songs
  allOff: () => tsCmd(4, 9),
  // One message holds every key that should be lit and replaces the previous set. It may carry 30 bytes, so 9 keys.
  // Colours of 100 and up are the keyboard's own palette numbers plus 100.
  lights: map => { const l = [...map].slice(0, 9); return l.length ? tsCmd(5, 14, [l.length, ...l.flatMap(([p, c]) => ts3((c >= 100 ? c - 100 : TS_COLOR[c]) << 7 | p & 127))]) : TS.allOff(); },
  theme: v => tsCmd(0x2b, 14, [v, ...Array(28).fill(0)]), // zeros mean the keyboard's own colours for that theme
  tone: v => v >= 100 ? tsCmd(0x10, 15, ts3(v - 100)) : tsCmd(0x10, 14, ts3(v)), // 0-99 are tones, 100 is a drum kit
  volume: v => [0xf0, 0x5c, 0x77, v, 0xf7], // the keys' own sound, 0-127
  reverb: on => tsCmd(0x50, 9, ts3(on ? 1 : 0)),
  rhythm: v => tsCmd(0x38, 14, ts3(v)),
  percussion: on => tsCmd(0x1b, 9, ts3(on ? 1 : 0)), // the piano's own setting that turns the keys into drum pads
  rhythmVolume: v => tsCmd(0x39, 14, ts3(v)),
  rhythmOn: on => tsCmd(0x30, 9, ts3(on ? 1 : 0)),
  tempo: v => tsCmd(0x22, 14, ts3(v)),
  effect: v => v ? tsCmd(8, 7, ts3(v - 1)) : null, // 0 is only used to quiet the TP-01, not needed here
};
function parseTs(m) {
  if (m[0] !== 0xf0 || m[1] !== 0 || m.length < 6) return null;
  const id = m[2] << 8 | m[3], d = m.slice(5, 5 + m[4]);
  if (id === 0x0507 && d.length >= 4) return { firmware: d.slice(1, 4).join('.') };
  if (id === 0x050e || id === 0x0409) return { light: d[0] === 1 };
  return null;
}
const tsPackets = msg => { const out = []; for (let i = 0; i < msg.length; i += 16) out.push(Uint8Array.from(msg.slice(i, i + 16))); return out; };
function notePackets(msgs, max = 16) { // whole messages only, never split across packets
  const out = []; let cur = [];
  for (const m of msgs) { if (cur.length + m.length > max) { out.push(Uint8Array.from(cur)); cur = []; } cur.push(...m); }
  if (cur.length) out.push(Uint8Array.from(cur)); return out;
}
function parseHello(m) {
  if (m[0] !== 0xf0 || m[1] !== 0 || m[2] !== 0x5e || m[3] !== 1 || m.length < 16) return null;
  const d = m.slice(5, 15);
  return { firmware: `${d[6]}.${d[7]}.${d[8]}`, battery: d[9] };
}
function blePackets(msg, ms, max = 20) {
  const h = 0x80 | (ms >> 7 & 63), ts = 0x80 | (ms & 127);
  if (msg[0] !== 0xf0) return [Uint8Array.from([h, ts, ...msg])];
  // No timestamp before the closing F7. The standard has one, but TuPTuP's own tool leaves it out,
  // and its keyboards may treat that extra byte as part of the command.
  const out = [], rest = [...msg];
  out.push(Uint8Array.from([h, ts, ...rest.splice(0, max - 2)]));
  while (rest.length) out.push(Uint8Array.from([h, ...rest.splice(0, max - 1)]));
  return out;
}
class BleDecoder { // Bluetooth MIDI packet -> plain MIDI messages
  constructor(cb) { this.cb = cb; this.run = 0; this.sys = null; }
  push(b) {
    if (!b.length) return;
    if (!this.sys && b[0] === 0xf0) { if (b[b.length - 1] === 0xf7) this.cb([...b]); return; } // a bare command, no header
    // Some cheap keyboards leave out the timestamp, or the whole Bluetooth MIDI header. Both are recognisable
    // for note messages, because a note status byte is followed directly by data where a second marker belongs.
    const note = s => s >= 0x80 && s <= 0x9f, plain = (o, n) => note(b[o]) && b.length - o === n && [...b.slice(o + 1)].every(v => v < 128);
    if (!this.sys && plain(0, 3)) return this.cb([...b]);
    if (!this.sys && b[0] & 128 && plain(1, 4 - 1)) return this.cb([...b.slice(1)]);
    if (!(b[0] & 128)) return;
    let i = 1, data = [];
    const need = s => (s & 0xf0) === 0xc0 || (s & 0xf0) === 0xd0 ? 1 : 2;
    while (i < b.length) {
      if (this.sys && b[i] === 0xf7 && b[i + 1] !== 0xf7) { this.cb([...this.sys, 0xf7]); this.sys = null; i++; continue; } // end without a timestamp
      if (b[i] & 128) { // timestamp, maybe followed by a status byte
        i++;
        if (i >= b.length) break;
        if (b[i] & 128) {
          const s = b[i++];
          if (s >= 0xf8) continue;
          if (s === 0xf0) this.sys = [0xf0];
          else if (s === 0xf7) { if (this.sys) this.cb([...this.sys, 0xf7]); this.sys = null; }
          else { this.sys = null; this.run = s < 0xf0 ? s : 0; }
          data = [];
        }
        continue;
      }
      const v = b[i++];
      if (this.sys) { this.sys.push(v); continue; }
      if (!this.run) continue;
      data.push(v);
      if (data.length === need(this.run)) { this.cb([this.run, ...data]); data = []; }
    }
  }
}

// ---------- public-domain starter songs ----------
function tune(title, artist, bpm, score, chords, bounce, drum) { // bounce: bass and chord take turns on each beat. drum: the piano's beat number, beats a bar, beats before bar one
  const beat = 60 / bpm, notes = [], words = []; let b = 0;
  const lines = score.trim().split('\n').map(line => {
    const start = b * beat, ws = [];
    for (const tok of line.trim().split(/\s+/)) {
      const [n, len, syl] = tok.split(':');
      if (n !== 'r') {
        const m = n.match(/^([A-G])(#?)(\d)$/), pitch = NOTE_NAMES.indexOf(m[1] + m[2]) + 12 * (+m[3] + 1);
        notes.push({ t: b * beat, d: len * beat * 0.9, pitch });
        if (syl) ws.push({ t: b * beat, text: syl.replace(/-$/, ''), join: /-$/.test(syl) });
      }
      b += +len;
    }
    return { t: start, end: b * beat, words: ws };
  });
  const TRIAD = { C: [48, 52, 55], F: [53, 57, 60], G: [43, 47, 50], G7: [43, 47, 53], D7: [50, 54, 60] };
  const chordsAs = bouncy => {
    const back = []; let c = 0;
    for (const tok of chords.trim().split(/\s+/)) {
      const [n, len] = tok.split(':');
      if (n !== 'r' && bouncy) for (let i = 0; i < len; i++) for (const p of i % (drum && drum[1] === 3 ? 3 : 2) ? TRIAD[n].map(p => p < 48 ? p + 12 : p) : [TRIAD[n][0] - 12]) back.push({ t: (c + i) * beat, d: beat * 0.8, pitch: p });
      else if (n !== 'r') for (const p of TRIAD[n]) back.push({ t: c * beat, d: len * beat * 0.95, pitch: p });
      c += +len;
    }
    return back;
  };
  const parts = [{ id: 'melody', name: 'Melody', kind: 'melody', notes }];
  const bars = []; if (drum) for (let i = 0, at = drum[2] || 0; at + drum[1] <= b + drum[1] - 1; at += drum[1], i++) bars.push({ t: at * beat, spb: beat, beats: drum[1], style: 'groove', first: i % 8 === 0, kit: drum[0], mul: 1 });
  return { title, artist, parts, bars, pianoBack: chordsAs(true), lyrics: lines, audio: [], backing: [parts[0], { id: 'chords', ch: 0, notes: chordsAs(bounce) }].map((g, i) => i ? g : { ...g, ch: 0 }) };
}
// One verse of The Wheels on the Bus. who: the two beats after "The". does: a three-note phrase, sung three times.
function busVerse(who, goes, does) {
  const say = (keys, end) => does.map((w, i) => `${keys[Math.max(0, i - does.length + 3)]}:${i === does.length - 1 ? end : does.length === 4 && i < 2 ? 0.5 : 1}:${w}`).join(' ');
  const first = `G4:1:The ${who} C5:0.5:on C5:0.5:the C5:1:bus E5:1:${goes}`, high = ['G5', 'E5', 'C5'], low = ['D5', 'B4', 'G4'];
  return `${first} ${say(high, 2)}
${say(low, 2)} ${say(high, 1)}
${first} ${say(high, 2)}
D5:2:all G4:1:through G4:1:the C5:3:town.`;
}
const STARTERS = [
  tune('Twinkle, Twinkle, Little Star', 'Traditional', 90, `
C4:1:Twin- C4:1:kle, G4:1:twin- G4:1:kle, A4:1:lit- A4:1:tle G4:2:star,
F4:1:how F4:1:I E4:1:won- E4:1:der D4:1:what D4:1:you C4:2:are.
G4:1:Up G4:1:a- F4:1:bove F4:1:the E4:1:world E4:1:so D4:2:high,
G4:1:like G4:1:a F4:1:dia- F4:1:mond E4:1:in E4:1:the D4:2:sky.
C4:1:Twin- C4:1:kle, G4:1:twin- G4:1:kle, A4:1:lit- A4:1:tle G4:2:star,
F4:1:how F4:1:I E4:1:won- E4:1:der D4:1:what D4:1:you C4:2:are.`,
  'C:4 F:2 C:2 F:2 C:2 G:2 C:2 C:2 F:2 C:2 G:2 C:2 F:2 C:2 G:2 C:4 F:2 C:2 F:2 C:2 G:2 C:2', false, [2, 4]),
  tune('Joyful, Joyful (Ode to Joy)', 'Beethoven, words by Henry van Dyke', 108, `
E4:1:Joy- E4:1:ful, F4:1:joy- G4:1:ful, G4:1:we F4:1:a- E4:1:dore D4:1:Thee,
C4:1:God C4:1:of D4:1:glo- E4:1:ry, E4:1.5:Lord D4:0.5:of D4:2:love;
E4:1:Hearts E4:1:un- F4:1:fold G4:1:like G4:1:flowers F4:1:be- E4:1:fore D4:1:Thee,
C4:1:open- C4:1:ing D4:1:to E4:1:the D4:1.5:sun C4:0.5:a- C4:2:bove.`,
  'C:4 G:4 C:4 G:4 C:4 G:4 C:4 G:2 C:2', false, [3, 4]),
  tune('Happy Birthday', 'Traditional', 100, `
G4:0.75:Hap- G4:0.25:py A4:1:birth- G4:1:day C5:1:to B4:2:you,
G4:0.75:hap- G4:0.25:py A4:1:birth- G4:1:day D5:1:to C5:2:you,
G4:0.75:hap- G4:0.25:py G5:1:birth- E5:1:day C5:1:dear B4:1:ev- A4:1:eryone,
F5:0.75:hap- F5:0.25:py E5:1:birth- C5:1:day D5:1:to C5:3:you!`,
  'r:1 C:3 G:3 G:3 C:3 C:3 F:3 C:2 G:1 C:3', false, [0, 3, 1]),
  tune('Jingle Bells', 'James Lord Pierpont', 112, `
G4:1:Dash- E5:1:ing D5:1:through C5:1:the G4:3:snow, G4:0.5:in G4:0.5:a
G4:1:one- E5:1:horse D5:1:o- C5:1:pen A4:4:sleigh,
A4:1:o'er F5:1:the E5:1:fields D5:1:we B4:4:go,
G5:1:laugh- G5:1:ing F5:1:all D5:1:the E5:4:way.
G4:1:Bells E5:1:on D5:1:bob- C5:1:tail G4:4:ring,
G4:1:mak- E5:1:ing D5:1:spi- C5:1:rits A4:3:bright, A4:1:what
A4:1:fun F5:1:it E5:1:is D5:1:to G5:1:ride G5:1:and G5:1:sing G5:1:a
A5:1:sleigh- G5:1:ing F5:1:song D5:1:to- C5:4:night!
E5:1:Jin- E5:1:gle E5:2:bells, E5:1:jin- E5:1:gle E5:2:bells,
E5:1:jin- G5:1:gle C5:1.5:all D5:0.5:the E5:4:way!
F5:1:Oh F5:1:what F5:1.5:fun F5:0.5:it F5:1:is E5:1:to E5:1:ride E5:0.5:in E5:0.5:a
E5:1:one- D5:1:horse D5:1:o- E5:1:pen D5:2:sleigh, G5:2:hey!
E5:1:Jin- E5:1:gle E5:2:bells, E5:1:jin- E5:1:gle E5:2:bells,
E5:1:jin- G5:1:gle C5:1.5:all D5:0.5:the E5:4:way!
F5:1:Oh F5:1:what F5:1.5:fun F5:0.5:it F5:1:is E5:1:to E5:1:ride E5:0.5:in E5:0.5:a
G5:1:one- G5:1:horse F5:1:o- D5:1:pen C5:4:sleigh!`,
  'C:4 C:4 C:4 F:4 F:4 G7:4 G7:4 C:4 C:4 C:4 C:4 F:4 F:4 G:4 G7:4 C:4 C:4 C:4 C:4 C:4 F:4 C:4 D7:4 G:4 C:4 C:4 C:4 C:4 F:4 C:4 G7:4 C:4', true, [2, 4]),
  tune('The Wheels on the Bus', 'Traditional', 108, [
    busVerse('C5:1:wheels', 'go', ['round', 'and', 'round,']),
    busVerse('C5:0.5:wi- C5:0.5:pers', 'go', ['swish,', 'swish,', 'swish,']),
    busVerse('C5:1:horn', 'goes', ['beep,', 'beep,', 'beep,']),
    busVerse('C5:1:doors', 'go', ['o-', 'pen', 'and', 'shut,']),
    busVerse('C5:0.5:ba- C5:0.5:bies', 'go', ['wah,', 'wah,', 'wah,']),
  ].join('\n'), 'r:1' + ' C:4 C:4 G7:4 C:4 C:4 C:4 G7:4 C:4'.repeat(5), true, [2, 4, 1]),
];

const api = { noteName, parseMidi, parseChart, parseIni, openSng, loadNotes, fitToRange, groupNotes, Game, MSG, COLOR, LIGHT_WAYS, encodeLight, parseHello, isTs, TS, parseTs, tsPackets, notePackets, blePackets, BleDecoder, STARTERS, TONES, RHYTHMS, tempoMap };
if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
