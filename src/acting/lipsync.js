// Sounds with their times -> mouth movement. Every sound pulls each part of the mouth towards its own shape with its own strength and reach
// (dominance blending), so neighbours colour each other as in real speech; lip closures and the lip-on-teeth sounds are enforced afterwards.
import { weights } from './face.js';
import { clamp, smooth } from '../core/math.js';
export const CH = ['jaw', 'wide', 'pucker', 'funnel', 'up', 'low', 'tuck', 'press', 'tUp', 'tOut', 'seal'], N = CH.length, C = Object.fromEntries(CH.map((c, i) => [c, i])); const HZ = 100;
/** What one full unit of each part does to the face. */
export const PARTS = {
  jaw: { jaw_drop: 1 }, wide: { lip_stretcher: .42, lip_corner_puller: .3, dimpler: .12 }, pucker: { lip_pucker: 1 }, funnel: { lip_funneler: 1 }, up: { upper_lip_raiser: 1 }, low: { lower_lip_depressor: 1 },
  tuck: { lip_suck_b: .62, chin_raiser_b: .3, upper_lip_raiser: .4, lips_toward: .02 }, press: { lip_pressor: 1, lip_tightener: .2 }, tUp: { tongue_up: 1 }, tOut: { tongue_out: 1 }, seal: {},
};
// target: [parts], pull: how strongly each part is claimed (default .9 for what is named, `o` for the rest), kind: v vowel, c consonant
const V = (t, o = .55) => ({ t, o, v: 1 }), K = (t, o = .3, a = 1.1) => ({ t, o, a });
export const SOUND = {
  i: V({ jaw: .085, wide: .62, up: .08, low: .2 }), 'ɪ': V({ jaw: .13, wide: .36, low: .14, up: .05 }), 'ᵻ': V({ jaw: .11, wide: .28, low: .12 }), 'ɛ': V({ jaw: .22, wide: .34, low: .16, up: .07 }), 'æ': V({ jaw: .3, wide: .4, low: .2, up: .1 }), a: V({ jaw: .31, wide: .32, low: .18, up: .08 }), 'ʌ': V({ jaw: .22, wide: .12, low: .12 }), 'ə': V({ jaw: .125, wide: .1, low: .08 }, .35), 'ɐ': V({ jaw: .14, wide: .1, low: .08 }, .35), 'ᵊ': V({ jaw: .1, wide: .06 }, .25),
  'ɑ': V({ jaw: .35, wide: .08, low: .14, up: .04 }), 'ɒ': V({ jaw: .31, funnel: .26, pucker: .12, low: .1 }), 'ɔ': V({ jaw: .27, funnel: .34, pucker: .2, low: .08 }), 'ʊ': V({ jaw: .13, pucker: .42, funnel: .14 }), u: V({ jaw: .085, pucker: .78, funnel: .12 }), 'ɜ': V({ jaw: .14, pucker: .24, funnel: .2, low: .08 }),
  p: K({ jaw: .05, press: .28 }, .25), b: K({ jaw: .055, press: .2 }, .25), m: K({ jaw: .05, press: .22 }, .25), f: K({ jaw: .075, tuck: 1 }, .3, 1.3), v: K({ jaw: .08, tuck: .9 }, .3, 1.3), 'θ': K({ jaw: .15, tOut: .42, low: .2, up: .1, wide: .1 }, .3, 1.3), 'ð': K({ jaw: .14, tOut: .34, low: .18, up: .08, wide: .1 }, .25),
  t: K({ jaw: .075, tUp: .5, low: .2, wide: .18, up: .06 }, .16, .8), d: K({ jaw: .085, tUp: .5, low: .18, wide: .16 }, .16, .8), n: K({ jaw: .09, tUp: .55, low: .15, wide: .14 }, .16, .8), 'ɾ': K({ jaw: .12, tUp: .45, low: .1 }, .1, .55), l: K({ jaw: .14, tUp: .85, low: .14, wide: .1 }, .16, .9),
  s: K({ jaw: .045, wide: .36, low: .36, up: .14 }, .3, 1.15), z: K({ jaw: .05, wide: .34, low: .34, up: .12 }, .3, 1.1), 'ʃ': K({ jaw: .06, funnel: .48, pucker: .28, low: .1, up: .04 }, .3, 1.4), 'ʒ': K({ jaw: .065, funnel: .46, pucker: .28, low: .1 }, .3, 1.4), 'ʧ': K({ jaw: .055, funnel: .46, pucker: .26, low: .12 }, .3, 1.35), 'ʤ': K({ jaw: .06, funnel: .44, pucker: .26, low: .12 }, .3, 1.35),
  k: K({ jaw: .11 }, .1, .5), 'ɡ': K({ jaw: .11 }, .1, .5), 'ŋ': K({ jaw: .11 }, .1, .5), h: K({ jaw: .14 }, .04, .25), 'ɹ': K({ jaw: .1, pucker: .34, funnel: .2 }, .22, 1), w: K({ jaw: .075, pucker: .88, funnel: .08 }, .3, 1.5), j: K({ jaw: .085, wide: .42, low: .1 }, .2, .8), 'ʔ': K({ jaw: .1 }, .05, .3),
};
const GLIDE = { A: ['ɛ', 'i', .5], I: ['ɑ', 'ɪ', .58], O: ['ɔ', 'u', .48], Q: ['ə', 'u', .42], W: ['a', 'u', .55], Y: ['ɔ', 'ɪ', .52] };
const LEAD = { jaw: .06, wide: .07, pucker: .115, funnel: .1, up: .06, low: .06, press: .05, tUp: .045, tOut: .05, tuck: .055 }, LAG = { jaw: .065, wide: .075, pucker: .075, funnel: .075, up: .065, low: .065, press: .05, tUp: .05, tOut: .05, tuck: .05 };
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** track {dur, ph:[[symbol, from, to, stress, moment a stop opens?]], words, env?, f0?, hz} -> {n, hz, m: Float32Array(n*N), events} */
export function compile(track) {
  const pre = .5, post = .6, n = Math.ceil((track.dur + pre + post) * HZ), m = new Float32Array(n * N), W = new Float32Array(n * N), seg = [], env = track.env, loud = (a, b) => { if (!env) return .75; let s = 0; for (let i = Math.max(0, a * track.hz | 0); i < Math.min(env.length, b * track.hz + 1); i++) s = Math.max(s, env[i]); return s / 200; };
  // ---- list of targets; spaces between words belong to the sounds around them
  const P = track.ph.map(p => p.slice()); for (let i = 0; i < P.length; i++) if (P[i][0] === ' ') { const mid = (P[i][1] + P[i][2]) / 2; if (P[i - 1]) P[i - 1][2] = mid; if (P[i + 1]) P[i + 1][1] = mid; } const S = P.filter(p => p[0] !== ' '); const closures = [], tucks = [], rests = [];
  for (let i = 0; i < S.length; i++) {
    let [c, a, b, st = 0, open] = S[i]; if (c === 'T') c = 'ɾ'; if (!SOUND[c] && !GLIDE[c]) { rests.push([a, b]); continue; } const vow = !!GLIDE[c] || SOUND[c].v, L = loud(a, b), size = vow ? (st === 2 ? 1.12 : st === 1 ? 1 : .84) * (.55 + .5 * clamp(L, .3, 1.15)) : 1;
    if (GLIDE[c]) { const [x, y, k] = GLIDE[c], mid = a + (b - a) * k; seg.push([SOUND[x], a, mid, size, 1]); seg.push([SOUND[y], mid + (b - mid) * .35, b, .5 + .5 * size, .85]); } else seg.push([SOUND[c], a, b, size, 1]);
    if ('pbm'.includes(c)) { const e = c === 'm' ? b - .012 : open != null ? open - .01 : a + Math.max(.045, (b - a) * .66); closures.push([a - .012, Math.max(a + .035, e), i]); } if ('fv'.includes(c)) tucks.push([a, b]);
  }
  rests.push([-pre, 0], [track.dur, track.dur + post]); for (const [a, b] of rests) { const long = b - a > .22; seg.push([{ t: { jaw: long ? .012 : .045 }, o: long ? 1 : .35, a: long ? 1 : .4 }, a, b, 1, 1]); }
  for (const [s, a, b, size, w] of seg) for (let c = 0; c < N; c++) { // plateau in the middle of the sound, exponential skirts outside
    const k = CH[c]; if (k === 'seal') continue; const named = k in s.t, al = (named ? s.a || .95 : s.o) * w; if (al < .02) continue; const v = (s.t[k] || 0) * (k === 'jaw' || s.v ? size : 1), len = b - a, p0 = a + len * .25, p1 = Math.max(p0 + .004, b - len * .3), ld = LEAD[k], lg = LAG[k], i0 = Math.max(0, Math.floor((p0 - ld * 3.2 + pre) * HZ)), i1 = Math.min(n - 1, Math.ceil((p1 + lg * 3.2 + pre) * HZ));
    for (let i = i0; i <= i1; i++) { const t = i / HZ - pre, d = t < p0 ? (p0 - t) / ld : t > p1 ? (t - p1) / lg : 0, q = al * Math.exp(-Math.pow(d, 1.35) * 1.5) * Math.min(1, .55 + len * 5); m[i * N + c] += q * v; W[i * N + c] += q; }
  }
  for (let i = 0; i < n * N; i++) m[i] /= W[i] + .06;
  const box = (T, c, up, down, amp = 1) => { for (const [a, b] of T) for (let i = Math.max(0, Math.floor((a - up + pre) * HZ)); i <= Math.min(n - 1, Math.ceil((b + down + pre) * HZ)); i++) { const t = i / HZ - pre, v = amp * smooth(a - up, a, t) * (1 - smooth(b, b + down, t)); m[i * N + c] = Math.max(m[i * N + c], v); } }; box(closures, C.seal, .06, .055); box(tucks.map(([a, b]) => [a + .005, b - .015]), C.tuck, .06, .06, .95);
  const tmp = new Float32Array(n); for (let c = 0; c < N - 1; c++) { for (let i = 0; i < n; i++) { const g = j => m[clamp(i + j, 0, n - 1) * N + c]; tmp[i] = .36 * g(0) + .24 * (g(-1) + g(1)) + .08 * (g(-2) + g(2)); } for (let i = 0; i < n; i++) m[i * N + c] = tmp[i]; }
  for (let i = 0; i < n; i++) { const s = m[i * N + C.seal], t = m[i * N + C.tuck], k = i * N; m[k + C.up] *= 1 - .85 * s; m[k + C.low] *= (1 - .8 * s) * (1 - .9 * t); m[k + C.funnel] *= 1 - .75 * Math.max(s, t); m[k + C.jaw] *= 1 - .35 * Math.max(s, t); m[k + C.wide] *= 1 - .3 * s; m[k + C.tOut] *= 1 - s; } // the lips have to get there
  return { n, hz: HZ, pre, m, dur: track.dur, ...gestures(track, S) };
}
/** Head beats, brow lifts, breaths, blinks and glances that go with the voice: [time, kind, size, ...]. */
function gestures(track, S) {
  let seed = hash(track.words?.map(w => w[0]).join(' ') || 'x'); const R = () => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; }; const f0 = track.f0, hz = track.hz, voiced = f0 ? [...f0].filter(Boolean).sort((a, b) => a - b) : [], med = voiced[voiced.length >> 1] || 0, pitch = (a, b) => { if (!med) return 0; let m = 0; for (let i = a * hz | 0; i < Math.min(f0.length, b * hz); i++) if (f0[i] && f0[i] < med * 2.2) m = Math.max(m, f0[i]); return m ? Math.log2(m / med) : 0; };
  const phr = []; let cur = null; for (const [k, [c, a, b, st]] of S.entries()) { if (/[.,!?;:—…]/.test(c) && (b - a > .1 || k === S.length - 1)) { if (cur) { cur.end = a; cur.mark = c; phr.push(cur); cur = null; } } else { cur ||= { a, stress: [] }; cur.end = b; if (st === 2) cur.stress.push([(a + b) / 2, pitch(a, b), b - a]); } } if (cur) phr.push(cur);
  const ev = []; let side = R() < .5 ? -1 : 1; phr.forEach((p, i) => {
    side = R() < .7 ? -side : side; p.pose = [(R() - .35) * .05, side * (.02 + R() * .055), side * (.01 + R() * .04) * (R() < .6 ? 1 : -1)]; if (p.mark === '?') { p.pose[2] *= 1.8; p.pose[0] -= .025; ev.push([p.end - .45, 'brow', .5, .5]); }
    const B = p.stress.map(s => ({ t: s[0], v: s[1] * 1.6 + s[2] * 2 + R() * .45 })).sort((x, y) => y.v - x.v).slice(0, Math.max(1, Math.round(p.stress.length * .42))); for (const [k, b] of B.entries()) { ev.push([b.t, 'beat', (.55 + .6 * clamp(b.v)) * (k ? .8 : 1.15)]); if (k === 0 && R() < .75) ev.push([b.t - .06, 'brow', .3 + .45 * clamp(b.v), .32]); }
    if (i === 0 || p.a - phr[i - 1].end > .16) { ev.push([p.a - (i ? Math.min(.34, p.a - phr[i - 1].end) : .42), 'breath', i ? .6 : 1]); } if (R() < .55) ev.push([p.end + .02, 'blink']); if (i && R() < .4) ev.push([p.a - .05, 'glance', (R() < .5 ? -1 : 1) * (.12 + R() * .16), R() < .4 ? -.08 : .06, .35 + R() * .6]);
  }); return { phrases: phr, events: ev.sort((a, b) => a[0] - b[0]) };
}
/** Timings for reading without sound: rough but natural sound lengths. */
export function estimate(ps, words, rate = 1) { const ph = []; let t = .05, s = 0; const at = []; for (const c of ps) { at.push(t); if (c === 'ˈ' || c === 'ˌ') { s = c === 'ˈ' ? 2 : 1; continue; } if (c === 'ː') { t += .035; if (ph.length) ph[ph.length - 1][2] = t; continue; } const d = /[.!?…]/.test(c) ? .42 : /[,;:—]/.test(c) ? .24 : c === ' ' ? .012 : 'AIOQWY'.includes(c) ? .13 + .035 * s : SOUND[c]?.v ? .072 + .03 * s : 'szʃʧʤfθm'.includes(c) ? .085 : .062; ph.push([c, t, t + d / rate, s]); t += d / rate; s = 0; } at.push(t); return { dur: t, ph, words: words.map(w => [w.text, at[w.a], at[w.b]]), hz: 100 }; }

/** Plays a compiled track into a face: call at(t) each frame. */
export class Mouth {
  constructor(human) { this.P = CH.map(c => weights(human, PARTS[c])); this.sparse = this.P.map(e => [...e.keys()].filter(i => e[i])); this.v = new Float32Array(N); }
  /** Adds the mouth at time t into e, scaled by k; returns the lip closure 0..1. */
  at(c, t, e, k = 1) { const x = clamp((t + c.pre) * c.hz, 0, c.n - 1.001), i = Math.floor(x), f = x - i, v = this.v; for (let j = 0; j < N; j++) { v[j] = (c.m[i * N + j] * (1 - f) + c.m[(i + 1) * N + j] * f) * k; if (j < N - 1 && v[j] > 1e-3) for (const s of this.sparse[j]) e[s] += this.P[j][s] * v[j]; } return v[C.seal]; }
}
