// Turns any recording into something to play: finds where new sounds start and which pitch stands out there.
// It is a guess, not a transcription.
(function (root) {
'use strict';
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, wr = Math.cos(-2 * Math.PI / len), wi = Math.sin(-2 * Math.PI / len);
    for (let i = 0; i < n; i += len) for (let k = 0, cr = 1, ci = 0; k < h; k++) {
      const a = i + k, b = a + h, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
    }
  }
}
// x: mono samples at `rate` (about 11 kHz is plenty). Returns notes like a chart's: { t, d, pitch, strength }.
async function autochart(x, rate, onProgress) {
  const N = 1024, hop = 256, B = N / 2, frames = Math.max(0, Math.floor((x.length - N) / hop)), win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const LO = 57, HI = 88, bins = []; for (let p = LO; p <= HI; p++) { const f = 440 * 2 ** ((p - 69) / 12) * N / rate; bins.push([f, 2 * f, 3 * f]); }
  const flux = new Float32Array(frames), sal = new Float32Array(frames * bins.length), re = new Float32Array(N), im = new Float32Array(N);
  let prev = new Float32Array(B), cur = new Float32Array(B);
  const at = f => { const i = Math.floor(f); return i + 1 < B ? cur[i] + (cur[i + 1] - cur[i]) * (f - i) : 0; };
  for (let k = 0; k < frames; k++) {
    for (let i = 0; i < N; i++) { re[i] = x[k * hop + i] * win[i]; im[i] = 0; }
    fft(re, im); let s = 0;
    for (let i = 1; i < B; i++) { cur[i] = Math.log1p(20 * Math.hypot(re[i], im[i]) / 32); const d = cur[i] - prev[i]; if (d > 0) s += d; }
    flux[k] = k ? s : 0; bins.forEach(([a, b, c], j) => { sal[k * bins.length + j] = at(a) + 0.5 * at(b) + 0.3 * at(c); });
    [prev, cur] = [cur, prev];
    if (k % 1500 === 1499) { onProgress && onProgress(k / frames); await new Promise(r => setTimeout(r)); }
  }
  const on = [], W = 20; let sum = 0; const mean = new Float32Array(frames);
  for (let k = 0; k < frames + W; k++) { if (k < frames) sum += flux[k]; if (k > 2 * W) sum -= flux[k - 2 * W - 1]; if (k >= W) mean[k - W] = sum / (2 * W + 1); }
  const floor = [...flux].sort((a, b) => a - b)[frames * 0.6 | 0] || 0;
  for (let k = 2; k < frames - 2; k++) {
    const v = flux[k]; if (v < mean[k] * 1.35 || v < floor || v < flux[k - 1] || v < flux[k + 1] || v < flux[k - 2] || v < flux[k + 2]) continue;
    const last = on.at(-1); if (last && (k - last.k) * hop / rate < 0.11) { if (v > last.v) on[on.length - 1] = { k, v }; } else on.push({ k, v });
  }
  const usual = on.map(o => o.v).sort((a, b) => a - b)[on.length >> 1] || 0;
  for (let i = on.length; i--;) if (on[i].v < usual * 0.25) on.splice(i, 1); // ripples inside a fading note
  const order = [...on].sort((a, b) => a.v - b.v), rank = new Map(order.map((o, i) => [o, i / order.length])); let was = -1;
  return on.map((o, i) => {
    const P = bins.length, tot = new Float32Array(P); for (let j = 2; j < 6 && o.k + j < frames; j++) for (let p = 0; p < P; p++) tot[p] += sal[(o.k + j) * P + p];
    let best = 0, top = -1; for (let p = 0; p < P; p++) { const v = tot[p] * (Math.abs(p - was) < 8 ? 1.05 : 1); if (v > top) { top = v; best = p; } } was = best;
    const next = i + 1 < on.length ? on[i + 1].k : frames, start = sal[(Math.min(frames - 1, o.k + 3)) * P + best]; let e = o.k + 4; while (e < next && sal[e * P + best] > start * 0.65) e++;
    const d = (e - o.k) * hop / rate * 0.9;
    return { t: (o.k * hop + N / 2) / rate, d: Math.min(4, d > 0.35 ? d : 0.12), pitch: LO + best, strength: Math.floor(rank.get(o) * 4.99) };
  });
}
if (typeof module !== 'undefined') module.exports = { autochart }; else root.autochart = autochart;
})(typeof window !== 'undefined' ? window : globalThis);
