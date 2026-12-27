// Techno remixes of tunes that are out of copyright, plus one original, and the synth that plays them.
// Everything here is synthesised, so there are no recordings to license. The rendered result is in songs/.
(function (root) {
'use strict';
const PC = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const pitchOf = s => { const m = s.match(/^([A-G]#?)(\d)$/); if (!m) throw new Error('bad note ' + s); return PC[m[1]] + 12 * (+m[2] + 1); };

// ---------- the tunes. "C#5:2" is a note and its length in units, "r" is a rest, "|" ends a bar. ----------
// unit: units per beat. bar: beats per bar. Each section: tune, chords (split evenly over each bar), style, octave shift, tempo.
const T = {
  mk1: ['A3 B3 C4 D4 E4 C4 E4:2 | D#4 B3 D#4:2 D4 A#3 D4:2 | A3 B3 C4 D4 E4 C4 E4 A4 | G4 E4 C4 E4 G4:4', 'Am | B A# | Am | C'],
  mk2: ['E4 F#4 G#4 A4 B4 G#4 B4:2 | C5 G#4 C5:2 B4 G#4 B4:2 | E4 F#4 G#4 A4 B4 G#4 B4:2 | C5 G#4 C5:2 B4:4', 'E | F E | E | F E'],
  mkEnd: ['A4 r:3 A4 r:3 | A4 r A4 r A4 r A4 r | A4:8', 'Am | Am | Am'],
  can: ['C4:4 D4 F4 E4 D4 | G4:2 G4:2 G4 A4 E4 F4 | D4:2 D4:2 D4 F4 E4 D4 | C4 C5 B4 A4 G4 F4 E4 D4 | C4:4 D4 F4 E4 D4 | G4:2 G4:2 G4 A4 E4 F4 | D4:2 D4:2 D4 F4 E4 D4 | C4 G4 D4 E4 C4:4', 'C G | C | G | C G | C G | C | G | C'],
  wtUp: ['r:14 G4 G4', 'C'],
  wt: ['G4:2 G4 G4 G4:2 G4 G4 C5:2 D5:2 E5:2 G4 G4 | G4:2 G4 G4 C5:2 E5 E5 D5:2 B4:2 G4:2 G4 G4 | G4:2 G4 G4 G4:2 G4 G4 C5:2 D5:2 E5:2 C5 E5 | G5:5 F5 E5 D5 C5:2 E5:2 C5:2 G4 G4', 'C | C G | C | G C'],
  elUp: ['r:4 E5 D#5', 'Am'],
  el1: ['E5 D#5 E5 B4 D5 C5 | A4:2 r C4 E4 A4 | B4:2 r E4 G#4 B4 | C5:2 r E4 E5 D#5 | E5 D#5 E5 B4 D5 C5 | A4:2 r C4 E4 A4 | B4:2 r E4 C5 B4 | A4:4 E5 D#5', 'Am | Am | E | Am | Am | Am | E | Am'],
  el2: ['A4:2 r B4 C5 D5 | E5:3 G4 F5 E5 | D5:3 F4 E5 D5 | C5:3 E4 D5 C5 | B4:2 E4 E5:2 D#5 | E5 D#5 E5 D#5 E5 D#5', 'Am | C | G | Am | E | E'],
  cb1: ['A#4:2 A4 A#4 G4:2 | A#4:2 A4 A#4 G4:2 | A#4:2 A4 A#4 G4:2 | A#4:2 A4 A#4 G4:2', 'Gm | F | D# | Gm'],
  cb2: ['D5:2 C5 D5 A#4:2 | D5:2 C5 D5 A#4:2 | D5:2 C5 D5 A#4:2 | D5:2 C5 D5 A#4:2', 'Gm | F | D# | Gm'],
  cb3: ['G5:2 G5 G5 F5 D#5 | D5:2 D5 D5 C5 A#4 | C5:2 C5 D5 C5 A#4 | G4:2 G4 A4 G4:2', 'D# | Gm | Cm | Gm'],
  cb4: ['D4 E4 F#4 G4 A4 A#4 | C5 A#4 A4:2 G4:2 | D4 E4 F#4 G4 A4 A#4 | C5 A#4 A4:2 G4:2', 'D | Gm | D | Gm'],
  pc1: ['E5:8 D5:8 | C5:8 B4:8 | A4:8 G4:8 | A4:8 B4:8', 'C G | Am Em | F C | F G'],
  pc2: ['G5:2 E5 F5 G5:2 E5 F5 G5 G4 A4 B4 C5 D5 E5 F5 | E5:2 C5 D5 E5:2 E4 F4 G4 A4 G4 F4 G4 E4 F4 G4 | F4:2 A4 G4 F4:2 E4 D4 E4 D4 C4 D4 E4 F4 G4 A4 | F4:2 A4 G4 A4:2 B4 C5 G4 A4 B4 C5 D5 E5 F5 G5', 'C G | Am Em | F C | F G'],
  pcEnd: ['C5:16', 'C'],
  trUp: ['r:12 B4 A4 G#4 A4', 'Am'],
  tr: ['C5:4 D5 C5 B4 C5 E5:4 F5 E5 D#5 E5 | B5 A5 G#5 A5 B5 A5 G#5 A5 C6:4 A5:2 C6:2 | B5:2 A5:2 G5:2 A5:2 B5:2 A5:2 G5:2 A5:2 | B5:2 A5:2 G5:2 F#5:2 E5:4 B4 A4 G#4 A4', 'Am | Am | Em | B Em'],
  bbRun: ['E5 D#5 D5 C#5 D5 C#5 C5 B4 C5 B4 A#4 A4 G#4 G4 F#4 F4 | E4 F4 E4 D#4 E4 F4 E4 D#4 E4 F4 E4 D#4 E4 F4 E4 D#4', 'Am | E'],
  bb1: ['E4 D#4 D4 C#4 C4 F4 E4 D#4 E4 D#4 D4 C#4 C4 C#4 D4 D#4 | E4 D#4 D4 C#4 C4 F4 E4 D#4 E4 D#4 D4 C#4 C4 C#4 D4 D#4', 'Am | Am'],
  bb2: ['A4 G#4 G4 F#4 F4 A#4 A4 G#4 A4 G#4 G4 F#4 F4 F#4 G4 G#4 | A4 G#4 G4 F#4 F4 A#4 A4 G#4 A4 G#4 G4 F#4 F4 E4 D#4 D4', 'Dm | Dm E'],
  bbEnd: ['A4:4 r:4 A4:8', 'Am'],
  to0: ['A5 G5 A5:6 r:2 G5 F5 E5 D5 C#5 r | D5:8 r:8', 'Dm | Dm'],
  to1: ['A4 G4 A4 F4 A4 E4 A4 D4 A4 C#4 A4 D4 A4 E4 A4 F4 | A4 D4 A4 E4 A4 F4 A4 G4 A4 F4 A4 E4 A4 D4 A4 C#4', 'Dm | Dm A'],
  to2: ['D5 C5 D5 A#4 D5 A4 D5 G4 D5 F#4 D5 G4 D5 A4 D5 A#4 | D5 G4 D5 A4 D5 A#4 D5 C5 D5 A#4 D5 A4 D5 G4 D5 F#4', 'Gm | Gm D'],
  toEnd: ['D5:16', 'Dm'],
  od1: ['A4 r A4 C5 r A4 E5:2 | F4 r F4 A4 r C5 A4:2 | G4 r G4 C5 r E5 G5:2 | E5 r D5 r B4 r G4:2', 'Am | F | C | G'],
  od2: ['A5 E5 C5 E5 A5 E5 C5 E5 | A5 F5 C5 F5 A5 F5 C5 F5 | G5 E5 C5 E5 G5 E5 C5 E5 | G5 D5 B4 D5 G5:2 G#5:2', 'Am | F | C | G E'],
  od3: ['E5:3 D5 C5:2 B4:2 | C5:3 A4 F4:4 | E5:3 D5 C5:2 E5:2 | D5:4 B4:4', 'Am | F | C | G'],
};
const s = (tune, style, o = {}) => ({ tune, style, ...o });
// voice: the TS01's own tone number. level: 1 (gentle) to 5 (brutal) on Expert.
const REMIXES = [
  { id: 'overdrive', feel: 'trance', kit: { groove: 2, build: 2, drop: 3 }, title: 'Overdrive', artist: 'Keylight original', bpm: 138, unit: 2, bar: 4, voice: 64, look: 'ember', level: 2,
    form: [s('od1', 'intro'), s('od1', 'groove'), s('od3', 'break'), s('od3', 'build'), s('od2', 'drop'), s('od2', 'drop'), s('od1', 'groove'), s('od3', 'break'), s('od3', 'build'), s('od2', 'drop'), s('od1', 'drop', { oct: 12 }), s('od1', 'drop')] },
  { id: 'mountain', feel: 'creep', kit: { groove: 4, build: 4, drop: 17 }, title: 'Hall of the Mountain King', artist: 'Grieg · Hardstyle', bpm: 112, unit: 2, bar: 4, voice: 67, look: 'inferno', level: 3,
    form: [s('mk1', 'intro'), s('mk1', 'groove', { bpm: 116 }), s('mk2', 'groove', { bpm: 120 }), s('mk2', 'build', { bpm: 126 }), s('mk1', 'drop', { bpm: 136, oct: 12 }), s('mk1', 'drop', { bpm: 140, oct: 12 }), s('mk2', 'drop', { bpm: 146 }), s('mk2', 'build', { bpm: 152 }), s('mk1', 'drop', { bpm: 160, oct: 12 }), s('mk2', 'drop', { bpm: 166 }), s('mk1', 'drop', { bpm: 172, oct: 12 }), s('mkEnd', 'drop', { bpm: 172 })] },
  { id: 'cancan', feel: 'oompah', kit: { groove: 5, build: 5, drop: 6 }, title: 'Can-Can', artist: 'Offenbach · Happy Hardcore', bpm: 156, unit: 2, bar: 4, voice: 63, look: 'ash', level: 3,
    form: [s('can', 'intro'), s('can', 'groove', { oct: 12 }), s('can', 'build'), s('can', 'drop', { oct: 12 }), s('can', 'break'), s('can', 'build', { oct: 12, bpm: 160 }), s('can', 'drop', { oct: 12, bpm: 166 })] },
  { id: 'william', feel: 'gallop', kit: { groove: 7, build: 7, drop: 17 }, title: 'William Tell', artist: 'Rossini · Gabber Gallop', bpm: 132, unit: 4, bar: 4, voice: 32, look: 'inferno', level: 4,
    form: [s('wtUp', 'intro'), s('wt', 'intro'), s('wt', 'groove'), s('wt', 'build'), s('wt', 'drop'), s('wt', 'drop'), s('wt', 'break'), s('wt', 'build', { bpm: 138 }), s('wt', 'drop', { bpm: 144 }), s('wt', 'drop', { bpm: 148 }), s('pcEnd', 'drop', { bpm: 148 })] },
  { id: 'elise', feel: 'roll', kit: { groove: 18, build: 18, drop: 19, mul: 1.5 }, title: 'Für Elise', artist: 'Beethoven · Midnight Techno', bpm: 118, unit: 3, bar: 2, voice: 73, look: 'ash', level: 3,
    form: [s('elUp', 'intro'), s('el1', 'intro'), s('el1', 'groove'), s('el2', 'build'), s('el1', 'drop'), s('el2', 'break'), s('el1', 'groove'), s('el2', 'build'), s('el1', 'drop'), s('el1', 'drop')] },
  { id: 'toccata', feel: 'organ', kit: { groove: 8, build: 8, drop: 17 }, title: 'Toccata', artist: 'Bach · Vampire Rave', bpm: 126, unit: 4, bar: 4, voice: 18, look: 'blood', level: 5,
    form: [s('to0', 'break'), s('to0', 'break', { oct: -12 }), s('to1', 'intro'), s('to1', 'groove'), s('to2', 'groove'), s('to1', 'build'), s('to1', 'drop'), s('to2', 'drop'), s('to1', 'drop'), s('to0', 'break'), s('to2', 'build'), s('to1', 'drop'), s('to2', 'drop'), s('to1', 'drop'), s('toEnd', 'drop')] },
  { id: 'canon', feel: 'trance', kit: { groove: 2, build: 2, drop: 9 }, title: 'Canon in C', artist: 'Pachelbel · Trance', bpm: 134, unit: 4, bar: 4, voice: 69, look: 'ash', level: 4,
    form: [s('pc1', 'intro'), s('pc1', 'groove'), s('pc2', 'groove'), s('pc1', 'break'), s('pc1', 'build'), s('pc2', 'drop'), s('pc2', 'drop'), s('pc1', 'break'), s('pc2', 'build'), s('pc2', 'drop'), s('pc1', 'drop'), s('pcEnd', 'drop')] },
  { id: 'turca', feel: 'oompah', kit: { groove: 13, build: 13, drop: 14 }, title: 'Turkish March', artist: 'Mozart · Speed Garage', bpm: 126, unit: 4, bar: 4, voice: 65, look: 'ember', level: 4,
    form: [s('trUp', 'intro'), s('tr', 'intro'), s('tr', 'groove'), s('tr', 'build'), s('tr', 'drop'), s('tr', 'drop'), s('tr', 'break'), s('tr', 'build', { bpm: 132 }), s('tr', 'drop', { bpm: 136 }), s('mkEnd', 'drop', { bpm: 136, unit: 2 })] },
  { id: 'carol', feel: 'waltz', kit: { groove: 0, build: 0, drop: 1 }, title: 'Carol of the Bells', artist: 'Leontovych · Dark Techno', bpm: 168, unit: 2, bar: 3, voice: 36, look: 'blood', level: 2,
    form: [s('cb1', 'intro'), s('cb1', 'groove'), s('cb2', 'groove'), s('cb3', 'groove'), s('cb4', 'build'), s('cb1', 'drop', { oct: 12 }), s('cb2', 'drop'), s('cb3', 'drop'), s('cb4', 'break'), s('cb1', 'break'), s('cb4', 'build'), s('cb3', 'drop'), s('cb2', 'drop'), s('cb1', 'drop')] },
  { id: 'bumblebee', feel: 'rock', kit: { groove: 17, build: 17, drop: 17 }, title: 'Flight of the Bumblebee', artist: 'Rimsky-Korsakov · Boss Fight', bpm: 128, unit: 4, bar: 4, voice: 64, look: 'blood', level: 5,
    form: [s('bbRun', 'intro'), s('bb1', 'groove'), s('bb2', 'groove'), s('bb1', 'groove', { oct: 12 }), s('bbRun', 'build'), s('bb1', 'drop'), s('bb2', 'drop'), s('bb1', 'drop', { oct: 12 }), s('bbRun', 'break'), s('bb2', 'build', { bpm: 134 }), s('bb1', 'drop', { bpm: 140 }), s('bb2', 'drop', { bpm: 140 }), s('bbRun', 'drop', { bpm: 146 }), s('bbEnd', 'drop', { bpm: 146 })] },
];

function chordNotes(name) { // root position triad, root between C3 and B3
  const m = name.match(/^([A-G]#?)(m?)$/); if (!m) throw new Error('bad chord ' + name);
  const r = 48 + PC[m[1]]; return [r, r + (m[2] ? 3 : 4), r + 7];
}
// Song form -> notes to play, beat grid, and the list of backing events for the synth.
function arrange(def) {
  let t = 0; const notes = [], beats = [], parts = [];
  for (const sec of def.form) {
    const unit = sec.unit || def.unit, spb = 60 / (sec.bpm || def.bpm), [mel, ch] = T[sec.tune];
    const bars = mel.split('|'), chords = ch.split('|').map(x => x.trim().split(/\s+/)), barLen = def.bar * spb;
    if (bars.length !== chords.length) throw new Error(`${sec.tune}: ${bars.length} bars but ${chords.length} chords`);
    bars.forEach((bar, i) => {
      let u = 0;
      for (const tok of bar.trim().split(/\s+/)) {
        const [n, l] = tok.split(':'), len = +(l || 1);
        // strength: how strongly the beat is felt here. Easier levels keep the strong ones.
        if (n !== 'r') notes.push({ t: t + u / unit * spb, d: len / unit * spb * 0.92, pitch: pitchOf(n) + (sec.oct || 0), strength: u === 0 ? 4 : u % (unit * 2) === 0 ? 3 : u % unit === 0 ? 2 : u % (unit / 2) === 0 ? 1 : 0 });
        u += len;
      }
      if (u !== unit * def.bar) throw new Error(`${sec.tune} bar ${i + 1} has ${u} units, not ${unit * def.bar}`);
      for (let b = 0; b < def.bar; b++) beats.push({ t: t + b * spb, bar: b === 0, style: sec.style });
      parts.push({ t, spb, beats: def.bar, chords: chords[i], style: sec.style, first: i === 0, left: bars.length - i, len: barLen });
      t += barLen;
    });
  }
  return { notes, beats, parts, length: t };
}
const songs = () => REMIXES.map(def => {
  const a = arrange(def);
  return { ...def, kind: 'melody', parts: [{ id: 'lead', name: 'Lead', kind: 'melody', notes: a.notes }], lyrics: [], audio: [], backing: [], beats: a.beats, arrangement: a, bars: barsOf(a, def.kit), remix: true };
});

// ---------- difficulty ----------
const LEVELS = { easy: 0.62, medium: 0.36, hard: 0.2, expert: 0 };
function thin(notes, level) { // keep strong beats first, then fill in wherever there is room
  const gap = LEVELS[level] ?? 0; if (!gap) return notes;
  const starts = [], by = new Map();
  for (const n of [...notes].sort((a, b) => a.t - b.t)) { const last = starts.at(-1); if (last !== undefined && n.t - last < 0.03) by.get(last).push(n); else { starts.push(n.t); by.set(n.t, [n]); } }
  const rank = t => Math.max(...by.get(t).map(n => (n.strength ?? 0) + Math.min(n.d, 1.5)));
  const keep = [];
  for (const t of [...starts].sort((a, b) => rank(b) - rank(a) || a - b)) {
    let lo = 0, hi = keep.length; while (lo < hi) { const m = lo + hi >> 1; if (keep[m] < t) lo = m + 1; else hi = m; }
    if ((lo && t - keep[lo - 1] < gap - 1e-6) || (lo < keep.length && keep[lo] - t < gap - 1e-6)) continue;
    keep.splice(lo, 0, t);
  }
  const most = level === 'easy' ? 1 : level === 'medium' ? 2 : 9;
  return keep.flatMap(t => by.get(t).sort((a, b) => b.pitch - a.pitch).slice(0, most));
}

// ---------- synth ----------
const hz = p => 440 * 2 ** ((p - 69) / 12);
// Only used by build-audio.js. which: 'band' or 'lead'. Returns an AudioBuffer.
async function render(arr, which, rate = 44100) {
  const end = arr.length + 2.5;
  const OC = root.OfflineAudioContext || root.webkitOfflineAudioContext, ac = new OC(2, Math.ceil(end * rate), rate);
  const gain = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const filt = (type, f, q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  const pan = (v, to) => { if (!ac.createStereoPanner) return to; const p = ac.createStereoPanner(); p.pan.value = v; p.connect(to); return p; };
  const osc = (type, f, det, t, d, to) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(to); o.start(Math.max(0, t)); o.stop(t + d); return o; };
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.14; comp.connect(gain(0.95, ac.destination));
  const master = gain(0.72, comp), duck = gain(1, master); // everything but the drums dips on each kick
  // noise and reverb. A small fixed generator keeps every render the same.
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741824 - 1;
  const noise = ac.createBuffer(1, rate * 2, rate), nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = rnd();
  const ir = ac.createBuffer(2, rate * 1.8 | 0, rate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = rnd() * (1 - i / d.length) ** 3; }
  const verb = ac.createConvolver(); verb.buffer = ir; verb.connect(gain(0.5, duck)); const send = gain(0.35, verb);
  const hiss = (t, d, v, type, f, q, to = master) => { const n = ac.createBufferSource(), g = gain(0, filt(type, f, q, to)); n.buffer = noise; n.loop = true; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d); n.connect(g); n.start(t, (t * 7.3) % 1); n.stop(t + d + 0.02); return g; };
  const kick = (t, hard) => {
    const g = gain(0, master), o = osc('sine', 165, 0, t, 0.36, g); o.frequency.setValueAtTime(hard ? 210 : 165, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.09);
    g.gain.setValueAtTime(hard ? 1.05 : 0.9, t); g.gain.setValueAtTime(hard ? 1.05 : 0.9, t + 0.07); g.gain.exponentialRampToValueAtTime(0.001, t + 0.34); hiss(t, 0.02, 0.35, 'highpass', 2500, 0.5);
    duck.gain.setValueAtTime(0.28, t); duck.gain.linearRampToValueAtTime(1, t + 0.24);
  };
  const clap = (t, v = 0.55) => { for (const o of [0, 0.011, 0.023]) hiss(t + o, 0.13, v * 0.6, 'bandpass', 1700, 0.9); hiss(t, 0.22, v * 0.35, 'bandpass', 1700, 0.7, send); };
  const hat = (t, open) => hiss(t, open ? 0.16 : 0.04, open ? 0.2 : 0.12, 'highpass', 8000, 0.7);
  const crash = t => { hiss(t, 1.7, 0.34, 'highpass', 5000, 0.4); hiss(t, 0.9, 0.3, 'lowpass', 220, 0.5); };
  const leadNote = (n, bright, v) => {
    const len = Math.max(0.09, Math.min(n.d, 1.6)), g = gain(0), f = filt('lowpass', bright, 1.5, g); g.connect(duck); g.connect(send);
    f.frequency.setValueAtTime(bright * 1.6, n.t); f.frequency.exponentialRampToValueAtTime(bright * 0.6, n.t + len);
    g.gain.setValueAtTime(0, n.t); g.gain.linearRampToValueAtTime(v, n.t + 0.006); g.gain.setTargetAtTime(v * 0.6, n.t + 0.03, 0.09); g.gain.setTargetAtTime(0, n.t + len, 0.035);
    osc('sawtooth', hz(n.pitch), -9, n.t, len + 0.25, f); osc('sawtooth', hz(n.pitch), 9, n.t, len + 0.25, f); osc('square', hz(n.pitch - 12), 0, n.t, len + 0.25, gain(0.4, f));
  };
  if (which === 'band') {
    for (const p of arr.parts) {
      const { t, spb, style } = p, drop = style === 'drop', part = p.len / p.chords.length;
      if (p.first && drop) crash(t);
      for (let b = 0; b < p.beats; b++) {
        const bt = t + b * spb;
        if (style === 'intro' || style === 'groove' || drop) kick(bt, drop);
        if (style === 'groove' || drop) { hat(bt + spb / 2, true); if (b % 2) clap(bt); }
        if (drop) for (const q of [0.25, 0.75]) hat(bt + spb * q);
        if (style === 'intro' && p.left < 3) hat(bt + spb / 2, true);
        if (style === 'build') { const per = p.left > 2 ? 1 : p.left === 2 ? 2 : 4; for (let i = 0; i < per; i++) clap(bt + i * spb / per, 0.22 + 0.3 * (1 - p.left / 9)); if (p.left > 1) kick(bt); }
      }
      if (style === 'build' && p.first) { // rising sweep up to the drop
        const d = p.len * p.left, n = ac.createBufferSource(), g = gain(0, duck), f = filt('bandpass', 300, 1.2, g); n.buffer = noise; n.loop = true; n.connect(f); n.start(t); n.stop(t + d);
        f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(8500, t + d); g.gain.setValueAtTime(0.01, t); g.gain.linearRampToValueAtTime(0.38, t + d * 0.97); g.gain.linearRampToValueAtTime(0, t + d);
      }
      p.chords.forEach((name, i) => {
        const ct = t + i * part, [r, m, f5] = chordNotes(name), eighths = Math.round(part / spb * 2);
        // bass: off the beat in the groove, rolling in the drop
        if (style === 'groove' || drop) {
          const g = gain(0), f = filt('lowpass', drop ? 900 : 480, 4, g); g.connect(duck);
          osc('sawtooth', hz(r - 12), 0, ct, part, f); osc('square', hz(r - 24), 0, ct, part, gain(0.7, f));
          for (let e = 0; e < eighths; e++) { const st = ct + e * spb / 2; if (!drop && e % 2 === 0) continue; g.gain.setValueAtTime(drop && e % 2 === 0 ? 0.18 : 0.36, st); g.gain.setTargetAtTime(0.02, st + spb * 0.3, 0.03); f.frequency.setValueAtTime(drop ? 1500 : 700, st); f.frequency.setTargetAtTime(drop ? 350 : 220, st, 0.09); }
        }
        // chords: gated supersaw in the drop, soft pad elsewhere
        const g = gain(0), cut = { intro: 420, groove: 800, build: 900, break: 1300, drop: 4200 }[style], f = filt('lowpass', cut, 0.8, g); g.connect(duck); g.connect(send);
        if (style === 'build') { const a = 1 - p.left / 9; f.frequency.setValueAtTime(600 + 3200 * a, ct); f.frequency.linearRampToValueAtTime(900 + 3600 * a, ct + part); }
        for (const [k, n] of [r + 12, m + 12, f5 + 12, r + 24].entries()) for (const [j, det] of (drop ? [-14, 0, 13] : [-7, 8]).entries()) osc('sawtooth', hz(n), det + k * 2, ct, part + 0.1, pan((j - 1) * 0.7, f));
        const v = drop ? 0.075 : style === 'break' ? 0.07 : 0.045;
        if (drop) for (let e = 0; e < eighths; e++) { const st = ct + e * spb / 2; g.gain.setValueAtTime(v, st); g.gain.setTargetAtTime(v * 0.25, st + spb * 0.28, 0.03); }
        else { g.gain.setValueAtTime(0, ct); g.gain.linearRampToValueAtTime(v, ct + 0.05); }
        g.gain.setTargetAtTime(0, ct + part - 0.03, 0.02);
      });
    }
  } else {
    let i = 0;
    for (const n of arr.notes) { while (arr.parts[i + 1] && arr.parts[i + 1].t <= n.t + 1e-4) i++; const st = arr.parts[i].style; leadNote(n, { intro: 1500, groove: 2600, build: 2400, break: 2000, drop: 4800 }[st], st === 'drop' ? 0.15 : 0.13); }
  }
  return new Promise((ok, no) => { ac.oncomplete = e => ok(e.renderedBuffer); const r = ac.startRendering(); if (r && r.catch) r.catch(no); });
}
// The backing for the piano's own speaker, written for what it can play: bass and chord notes, over its built-in beats.
// kit: the piano's beat number for each kind of section. feel: how the bass (B) and chords (C) move, one step per half beat.
const FEELS = { //      groove                        drop
  trance: { groove: ['B..C B.C.', 'B.BC B.CC'], pad: 73 }, creep: { groove: ['B.B.', 'BCBC'], pad: 27 },
  oompah: { groove: ['B.C.', 'BCBC'], pad: 6 }, gallop: { groove: ['B.C.C.C.', 'BCCCBCCC'], pad: 33 },
  organ: { groove: ['B.C.B.C.', 'BBCBBBCB'], pad: 18 }, waltz: { groove: ['B.C.C.', 'BCC.CC'], pad: 36 },
  rock: { groove: ['BB.CB.C.', 'BCBBCBCB'], pad: 15 }, roll: { groove: ['a', 'a'], pad: 73 },
};
const low = p => { while (p > 62) p -= 12; return p; }; // chords stay under the tune
function asMidi(arr, feel = 'trance') {
  const out = [], f = FEELS[feel], add = (t, ch, p, v, d) => out.push({ t, ch, pitch: p, vel: v, d });
  for (const p of arr.parts) {
    const at = b => chordNotes(p.chords[Math.min(p.chords.length - 1, Math.floor(b / p.beats * p.chords.length + 1e-6))]);
    const root = (b, v, d) => add(p.t + b * p.spb, 1, at(b)[0] - 12, v, d * p.spb), chord = (b, v, d) => { for (const n of at(b)) add(p.t + b * p.spb, 2, low(n), v, d * p.spb); };
    const roll = (v, per) => { for (let k = 0; k < p.beats * per; k++) { const b = k / per, c = at(b); add(p.t + b * p.spb, 2, low([c[0], c[1], c[2], c[1]][k % 4]), v, p.spb / per * 1.4); } };
    if (p.style === 'intro') { const step = p.beats / p.chords.length; for (let b = 0; b < p.beats - 1e-6; b += step) { root(b, 80, step * 0.9); chord(b, 66, step * 0.9); } }
    else if (p.style === 'break') { root(0, 74, p.beats * 0.9); roll(62, feel === 'roll' ? 3 : 2); }
    else if (p.style === 'build') { const per = p.left > 2 ? 1 : 2; for (let k = 0; k < p.beats * per; k++) { root(k / per, 84, 0.4); chord(k / per, Math.min(112, 70 + 40 / p.left), 0.4 / per + 0.1); } }
    else if (feel === 'roll') { for (let b = 0; b < p.beats; b++) root(b, 92, 0.7); roll(p.style === 'drop' ? 84 : 72, 3); }
    else {
      const pat = f.groove[p.style === 'drop' ? 1 : 0].replace(/ /g, ''), loud = p.style === 'drop' ? 12 : 0;
      for (let k = 0; k < p.beats * 2; k++) { const x = pat[k % pat.length], b = k / 2; if (x === 'B') root(b, 92 + loud, 0.42); else if (x === 'C') chord(b, 78 + loud, 0.36); }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
// One entry a bar, so the app can start, stop and change the piano's beat in time. No beat in intros and breaks.
const barsOf = (arr, kit) => arr.parts.map((p, i, l) => ({ t: p.t, spb: p.spb, beats: p.beats, style: p.style, first: p.first, kit: kit[p.style], mul: kit.mul || 1 }));
// The same beats as drum notes, for pianos that play those.
function drumNotes(bars) {
  const out = [], add = (t, p, v) => out.push({ t, ch: 9, pitch: p, vel: v, d: 0.1 });
  for (const b of bars) if (b.kit !== undefined) for (let i = 0; i < b.beats; i++) {
    const t = b.t + i * b.spb, three = b.beats === 3, back = three ? i > 0 : i % 2 === 1;
    if (!back || b.style === 'drop') add(t, 36, 112); if (back) add(t, 38, 100); add(t, 42, 70); add(t + b.spb / 2, b.style === 'drop' ? 46 : 42, 62);
    if (b.first && !i) add(t, 49, 95);
  }
  return out;
}
const api = { songs, arrange, REMIXES, thin, LEVELS, render, asMidi, drumNotes, FEELS };
if (typeof module !== 'undefined') module.exports = api; else root.Music = api;
})(typeof window !== 'undefined' ? window : globalThis);
