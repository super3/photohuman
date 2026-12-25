// Finds when every speech sound is heard: a small forced aligner (one Gaussian per third of a sound, Viterbi search) for the voices this app ships.
// The voice model says when a word begins, to about 65 ms; the lips need the sounds inside it, and closed lips to the frame. Trained by tools/bake_sounds.mjs on the voices' own speech.
// Runs wherever voice.core.js runs.
export const RATE = 24000, HOP = 240, DIM = 26, PARTS = 3; const N = 1024, WIN = 600, MEL = 26, CEP = 13, TAU = 2 * Math.PI;
/** The sounds the aligner knows; '_' is silence. 'T' is the quick t of "water". */
export const UNITS = [...'_iɪᵻɛæaʌəɐᵊɑɒɔʊuɜpbmfvθðtdnTlszʃʒʧʤkɡŋhɹwjAIOQWY']; const UNIT = Object.fromEntries(UNITS.map((c, i) => [c, i]));
const STOP = new Set([...'pbtdkɡ'].map(c => UNIT[c])), shape = Float32Array.from({ length: WIN }, (_, i) => .5 - .5 * Math.cos(TAU * (i + .5) / WIN)), cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos(TAU * i / N)), sin = Float32Array.from({ length: N / 2 }, (_, i) => Math.sin(TAU * i / N)), rev = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 1, q = N >> 1; b < N; b <<= 1, q >>= 1) if (i & b) r |= q; return r; });
const mel = f => 1127 * Math.log(1 + f / 700), edge = Array.from({ length: MEL + 2 }, (_, i) => 700 * (Math.exp((mel(80) + (mel(11000) - mel(80)) * i / (MEL + 1)) / 1127) - 1) * N / RATE);
const dct = Array.from({ length: CEP }, (_, k) => Float32Array.from({ length: MEL }, (_, m) => Math.cos(Math.PI * k * (m + .5) / MEL) * Math.sqrt(2 / MEL)));
/** What the ear hears, 100 times a second: 13 cepstra of the mel spectrum and how they change. */
export function features(x) {
  const n = Math.floor(x.length / HOP), c = new Float32Array(n * CEP), o = new Float32Array(n * DIM), re = new Float32Array(N), im = new Float32Array(N), L = new Float32Array(MEL);
  for (let t = 0; t < n; t++) {
    re.fill(0); im.fill(0); const s = (t * HOP + HOP / 2 - WIN / 2) | 0; for (let i = 0; i < WIN; i++) re[rev[i]] = (x[s + i] || 0) * shape[i];
    for (let h = 1; h < N; h <<= 1) for (let i = 0, st = N / 2 / h; i < N; i += 2 * h) for (let j = 0; j < h; j++) { const a = i + j, b = a + h, wr = cos[j * st], wi = -sin[j * st], r = re[b] * wr - im[b] * wi, q = re[b] * wi + im[b] * wr; re[b] = re[a] - r; im[b] = im[a] - q; re[a] += r; im[a] += q; }
    for (let m = 0; m < MEL; m++) { const [a, b, d] = [edge[m], edge[m + 1], edge[m + 2]]; let e = 0; for (let k = Math.ceil(a); k < d; k++) e += (re[k] * re[k] + im[k] * im[k]) * (k < b ? (k - a) / (b - a) : (d - k) / (d - b)); L[m] = Math.log(e + 1e-3); }
    for (let k = 0; k < CEP; k++) { let v = 0; for (let m = 0; m < MEL; m++) v += dct[k][m] * L[m]; c[t * CEP + k] = k ? v : v * .5; }
  }
  const at = (t, k) => c[Math.min(n - 1, Math.max(0, t)) * CEP + k]; for (let t = 0; t < n; t++) for (let k = 0; k < CEP; k++) { o[t * DIM + k] = at(t, k); o[t * DIM + CEP + k] = (2 * (at(t + 2, k) - at(t - 2, k)) + at(t + 1, k) - at(t - 1, k)) * .4; } return { n, x: o };
}
/** The trained numbers: {mean, vari: Float32Array(sounds * 3 * DIM), stay: frames spent in each part, off: {voice: DIM offsets}}. */
export function unpack(buf) { const n = new Uint32Array(buf, 0, 1)[0], h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), S = UNITS.length * PARTS, f = new Float32Array(buf.slice(4 + n)), M = { mean: f.subarray(0, S * DIM), vari: f.subarray(S * DIM, 2 * S * DIM), stay: f.subarray(2 * S * DIM, 2 * S * DIM + S), off: {} }; h.voices.forEach((v, i) => { M.off[v] = f.subarray(2 * S * DIM + S + i * DIM, 2 * S * DIM + S + (i + 1) * DIM); }); return M; }
/** Best path. sounds: [{u: number in UNITS, a, b: seconds between which it must lie}], a pause may stand before each one with `gap`: 1 between words, where it is rare, 2 at punctuation and at both ends. Returns [from, release, to] in frames for every sound, and `pauses`. */
export function path(M, F, sounds, voice) {
  const T = F.n, S = [], dim = DIM, off = M.off[voice]; for (const [i, s] of [...sounds, { gap: 2, end: 1 }].entries()) { if (s.gap) S.push({ u: 0, i, opt: 1, cost: i && s.gap < 2 ? 60 : 0, a: -1, b: 1e9 }); if (!s.end) S.push({ ...s, i }); }
  const n = S.length * PARTS, ll = new Map(), like = m => { let L = ll.get(m); if (L) return L; ll.set(m, L = new Float32Array(T)); let g = 0; for (let k = 0; k < dim; k++) g += Math.log(M.vari[m * dim + k]); for (let t = 0; t < T; t++) { let e = g; for (let k = 0; k < dim; k++) { const d = F.x[t * dim + k] - (off ? off[k] : 0) - M.mean[m * dim + k]; e += d * d / M.vari[m * dim + k]; } L[t] = -.5 * e; } return L; };
  const st = S.flatMap((s, j) => [0, 1, 2].map(k => { const m = s.u * PARTS + k, d = Math.max(1.15, M.stay[m]); return { L: like(m), k, j, stay: Math.log(1 - 1 / d), go: -Math.log(d), cost: k ? 0 : s.cost || 0, a: Math.max(0, Math.floor(s.a * 100)), b: Math.min(T, Math.ceil(s.b * 100)) }; }));
  const from = j => { const o = []; for (let p = j - 1; p >= 0; p--) { o.push(p * PARTS + 2); if (STOP.has(S[p].u)) o.push(p * PARTS); /* a stop at the end of a word may never open */ if (!S[p].opt) break; } return o; }, into = st.map((s, q) => s.k ? s.k === 2 ? [q - 1, q - 2] : [q - 1] : from(s.j));
  let D = new Float64Array(n).fill(-1e12), E = new Float64Array(n); const back = new Int16Array(n * T); D[0] = st[0].L[0]; if (S[0].opt && n > PARTS) D[PARTS] = st[PARTS].L[0];
  for (let t = 1; t < T; t++) { for (let q = 0; q < n; q++) { const s = st[q]; if (t < s.a || t >= s.b) { E[q] = -1e12; continue; } let v = D[q] + s.stay, p = q; for (const r of into[q]) { const w = D[r] + st[r].go - s.cost - (q - r === 2 && s.k ? 1.5 : 0); if (w > v) { v = w; p = r; } } E[q] = v + s.L[t]; back[t * n + q] = p; } [D, E] = [E, D]; }
  const ends = [n - 1, ...(S.at(-1).opt ? [n - 1 - PARTS] : [])]; let q = ends.reduce((a, b) => D[b] > D[a] ? b : a); const score = D[q] / T, hits = new Int32Array(T); for (let t = T - 1; t >= 0; t--) { hits[t] = q; q = back[t * n + q]; }
  const out = sounds.map(() => null), pauses = []; for (let t = 0; t < T;) { const j = st[hits[t]].j; let e = t, r = -1; while (e < T && st[hits[e]].j === j) { if (r < 0 && st[hits[e]].k) r = e; e++; } if (S[j].opt) pauses.push([S[j].i, t, e]); else out[S[j].i] = [t, r < 0 ? e : r, e]; t = e; } return { out, pauses, hits: Array.from(hits, h => S[st[h].j].u * PARTS + st[h].k), score };
}
