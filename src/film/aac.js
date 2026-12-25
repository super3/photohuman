// Sound for the film: a small AAC-LC encoder for one channel at 48,000 samples a second. Browsers differ in what they can encode (many have no AAC at all) and in how much silence they put in front;
// with our own the file opens everywhere and the lips stay in time. Every frame may take as many bits as it needs, so there is no psychoacoustic model, only a fixed distance between sound and noise.
/** Huffman codes of the format (ISO/IEC 14496-3), taken from the VisualOn AAC encoder (Apache 2.0, see docs/CREDITS.md): books 1-11, then the one for scale factors. In base 36, with a 1 put before each code to keep its length. */
const BOOKS = `
35k s1 35p 1kl 6g 1kg 35j rw 35h 1kh 6q 1kk 6s 1d 6u rv 6k 1km 35o rl 35d s0 69 s6 35e ru 35n s2 6h rx 6v 1j 6n rq 6c rp 6f 1h 6a 1e 2 1g 6d 1i 6l rt 6b ro 6j 1f 6p rn 6o s3 35q rr 35f rz 68 ry 35c rm 35m 1kj 6i rs 6t 1c 6r s4 6m 1kn 35i rk 35l 1ki 6e s5 35r s7 35g
s3 6n sd dn 2r dm s7 dk sa du 31 6o 2o 12 2z 6m 2w dl s9 6e e0 dj 2j dt s4 6j s5 do 2y 6k 30 16 2v 6f 2i dx 2s 14 2n 15 8 13 2l 17 34 dr 2k 6c 2m 18 2x dv 33 ds sc 6p s2 dw 2p di dz 6g s8 dq 2q 6d 35 i 2u dp 2t 6i sb 6q se 6h 32 dy sf 6l s6
2 p dr r 1l ds rv rq 1ki q 39 rz 38 3b rt rx rr 1kj ry 1kd cmy rw s2 35l 35k 1ko 6bc o 3c 1km 3a 6t 1kh 1kb 1kc 6b8 1k 6u 35g 3d 6s 1kf s3 s4 35i rs 1ka cn0 du s1 6bf 1kl 35f 6bg dq 1kn 1eke s0 35h 1ekd cmz pa2 2t4v dt 1kg pa4 ru 1ke pa3 6ba 6be 1ekc 35e 6b9 2t4u 1kk 35j 1ekb 6bb 6bd 1eka
n 1i dy 1k o dr rz dv 35k 1l 1j dp 1h h de ds 6o 1kg ry dt 35m dq dg 1ki 35i 1kf 35p l 1g du p k dh dw dk 1kk m i dj j g 6j df 6h s3 dn di 1km 6m 6i s4 1kc s0 1kp dx do 35n dm 6n 1kn 35l 1kj 6bj dl 6l 1ko 6k 6g s5 1ke s2 35g 35j 1kh 6bi 1kd s1 35h 35q 1kl 35o
cn3 6bb 35g 354 1kh 35a 35l 6bc cn1 6bh 35d 1k8 rs ds rw 1ke 35e 6be 6b8 1kf s2 dk 6o do s0 1ka 35f 357 rv dm 1m o 1l dq rz 359 1kg du 6r r 2 q 6p dv 355 35b ry dr 1k p 1n dn rt 358 35i 1kb s3 dp 6q dl s1 1kd 35j 6ba 35c 1k9 rx dt ru 1kc 35k 6bd cn0 6bg 6b9 356 1kj 1ki 35h 6bf cn2
35q 1kt s1 rv s4 ru s0 1ks 35p 1km rp dm 6k 6p 6g ds rq 1kn s3 dr 36 2v 2w 2u 35 dn s7 rs 6n 32 o k m 2x 6j ry rz 6q 31 i g j 33 6r sa rr 6m 2z n h l 30 6l rw s9 dq 34 2s 2y 2t 37 do s2 1ko ro dp 6i 6o 6h 6s dt 1kq 35r 1kp s6 rx s8 rt s5 1kr 35o
2 d 3b 6s du rv 1kd 35j c s 39 6p do dq ry s5 3a 38 6q dm dt rt s3 1kl 6r 6o dn ds s1 s0 1kc 1kq dv dp rs rz 1kf 1kh 1kp 35n rx dr ru s2 1kj 1ko 35l 35o 1ke rw s4 1kk 1kn 35k 6bh 6bi 35i 1kg 1ki 1km 35m 35p 6bg 6bj
1a l 1c 34 6n dt sa 1ku j 8 k 1e 30 6i 6t e0 1b i m 1g 32 6h 6q dx 33 1d 1f 2y 36 6k do e2 6p 2z 31 35 6l 6o du s9 dr 6g 37 6j 6m dq e1 1ks s8 6s 6r dp ds dy s6 sd 1kt dv dw dz s7 sb sc 1kv
2 d 3b dj ri 1ji 1jt 348 34d 6a0 6al cmc cmk c s 39 6q dm dp rm 1jl 1jn 1k0 34o 6a7 6ad 3a 38 6p dk do rl 1jj 1jx 1jv 34g 69z 6ac 6as di 6o dl rh rn 1jm 1jw 34c 34a 34u 6ag 6ay cm3 rj dn rg rq 1jp 1jy 34b 34t 34s 6a5 6aq 6av cm9 1jk rk ro 1jq 345 34h 34r 6aa 34w 6ah 6az cmb cmh 344 rp 1jr 346 34f 34q 6a3 6ai 6ar 6ax cme cmr cmv 34j 1js 1k1 34k 34p 6ab 6am cm5 cm1 cma cmi cmp cmu 34i 1jo 1ju 347 34n 34y 6a6 6aj cm0 cmm p9s cms p9u 34x 1jz 349 34m 6a2 6a8 6at 6au cmj cmn p9v p9w p9x 6ao 34e 34l 69y 6a9 6ap cm8 cmg cmo p9t pa0 p9y 1ekc 6aw 34v 6a1 6af 6ak cm4 cm7 cml cmt pa1 pa3 1ekd 1eke cmf 6a4 6ae 6an cm6 cm2 cmd cmq pa2 p9z pa4 pa5 1ekf
2q 14 2l 2u 67 cz r3 1jk 1jr 1kd 35c 35i 6bh 13 g h 15 2o 5w 68 d1 d8 r8 1jh 1jy 353 2k i 12 18 2m 2w 63 ct d5 r2 rg 1jt 1kh 2t 17 16 19 2s 5z 69 cs d9 r0 ri 1jn 1k7 65 2p 2n 2r 2v 61 6c d4 db r6 rm 1jx 1ke cx 5x 2x 5y 60 6a cu dc de re 1jo 1k3 357 qx 66 62 64 6b cq d6 qv qy rk 1jv 1k8 358 rn cy cr cw d3 d7 qu r9 rc 1je 1ju 356 35d rl d0 cv d2 da dd r4 ra 1jl 1jp 1ki 35a 35n 1k9 r1 qw qz r5 rb rj 1jj 1k0 1kf 352 35k 6be 1kb rh r7 rd rf 1jm 1jg 1jw 1ka 359 35f 35l 6bd 35e 1ji ro 1jf 1js 1jq 1k2 1k5 354 35g 35h 35j 6bf 35m 1kc 1jz 1k1 1k4 1k6 1kg 355 35b 6bc 6bi 6bg 6bj
g 12 2h 59 bg cm pz 1hs 1j6 1jz 352 35f 6bf 358 6be 6bi 1hq 11 h 14 2c 53 5e b6 bz pd px qd 1i6 1j4 1ia 1jh 34m by 2f 13 15 2g 55 5c b2 bn c8 pl q4 qp 1ip 1hy 1j2 1je bh 58 2d 2e 2i 57 5g b5 bp ce pi q6 qh 1i9 1ht 1id 1jp b8 be 52 54 56 5d b0 bf c0 cj pq q3 qk 1i7 1hr 1ih 1jj b7 cf 5a 5b 5f 5h bi br c9 pg pu qi qr 1ie 1if 1iz 1jo bj ps b3 b1 b4 bc bq c6 ck pr q7 qn 1i1 1j3 1is 1jd 1k7 bs qe bv bo bu c2 ci cl pk pw qg 1ho 1ic 1j8 1ja 1jx 1k8 bx 1in pe cd cc pa pj pm pv q9 1hp 1i0 1iv 1jn 1jl 1jv 34t c4 1jy q1 pn po pt q2 q5 qb 1hn 1iq 1iw 1ji 1k1 1k0 34i 351 c7 34z qj q0 py q8 qa qf 1i3 1i2 1iy 1it 1jq 34n 1k4 34o 356 ca 354 1i8 ql qc 1hm qs 1hu 1ii 1io 1j0 1jr 34k 34s 34r 34l 35c ch 35n 1jc 1ib 1hx 1i5 1ik 1im 1j9 1js 1k2 1k6 350 353 34w 355 35j pc 35e 1hv qm qo 1hw 1hz 1il 1j7 1j5 1jm 34q 34p 34v 357 35g 35m ph 35k 1j1 1i4 1ij 1ig 1ir 1ix 1jk 1k3 1k5 34y 34u 359 35d 35l 35o pf 6bh 1jw 1iu 1jb 1jg 1jf 1jt 1ju 34j 34x 35a 35b 35h 35i 6bg 6bj pp qq c5 bl ba bb b9 bd bk bm bw bt c1 c3 cb cg pb 10
b8iw b8iu b8iv b8it mh2t mh2p mh2l mh2u mh2m mh2n mh2o mh30 mh31 mh33 mh32 mh2v mh2w mh2z mh2x b8is mh2y b8ir 5m9b 5m9c 2t4l 5m9a 2t4i 2t4j 2t4k 2t4h 1ek6 1ek7 pa1 p9x p9z p9v p9y p9u cmv cmt 6bd 6bb 6ba 35l 6b8 35k 1kp 1kn 1kl s8 s7 e2 e0 dy 6x 3e 3c 1m r c 2 q s 1n 3d 3f 6w 6y dz e1 s6 s9 1kk 1km 1ko 35h 35g 35i 35j 6b9 6bc cms cmu cmw pa0 p9w 2t4g 1ek4 2t4m 1ek5 b8iq mh21 mh22 mh23 mh24 mh25 mh26 mh20 mh1u mh1v mh1w mh1x mh1y mh2q mh27 mh2f mh2g mh2h mh2i mh2j mh2e mh28 mh29 mh2a mh2b mh2c mh2d mh1z mh2k mh2s mh2r`.trim().split('\n').map(l => Uint32Array.from(l.split(' '), x => parseInt(x, 36)));
const N = 1024, RATE = 48000, BANDS = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 88, 96, 108, 120, 132, 144, 160, 176, 196, 216, 240, 264, 292, 320, 352, 384, 416, 448, 480, 512, 544, 576, 608, 640, 672, 704, 736, 768, 800, 832, 864, 896, 928, 1024], NB = BANDS.length - 1;
const TOP = [0, 1, 1, 2, 2, 4, 4, 7, 7, 12, 12, 8191]; // largest value each book can write
/** Before the first real sample come this many of silence; the file says so and players skip them. */
export const PRIMING = N;
/** What a decoder has to know first: AAC-LC, 48 kHz, one channel. */
export const CONFIG = new Uint8Array([0x11, 0x88]);

const WINDOW = Float64Array.from({ length: 2 * N }, (_, i) => Math.sin(Math.PI * (i + .5) / (2 * N))), M = N / 2, TW = Float64Array.from({ length: 2 * M }, (_, i) => { const a = -Math.PI * ((i >> 1) + .125) / N; return i & 1 ? Math.sin(a) : Math.cos(a); }), FT = Float64Array.from({ length: M }, (_, i) => { const a = -2 * Math.PI * (i >> 1) / M; return i & 1 ? Math.sin(a) : Math.cos(a); });
/** The 1,024 frequencies in 2,048 windowed samples (an MDCT: folded in half, then by way of a complex Fourier transform of a quarter of the length). */
export function spectrum(x, out = new Float64Array(N)) {
  const u = new Float64Array(N), z = new Float64Array(N); for (let n = 0; n < M; n++) { u[n] = -x[3 * M - 1 - n] * WINDOW[3 * M - 1 - n] - x[3 * M + n] * WINDOW[3 * M + n]; u[M + n] = x[n] * WINDOW[n] - x[N - 1 - n] * WINDOW[N - 1 - n]; }
  for (let n = 0; n < M; n++) { const a = u[2 * n], b = u[N - 1 - 2 * n], c = TW[2 * n], s = TW[2 * n + 1]; z[2 * n] = a * c - b * s; z[2 * n + 1] = a * s + b * c; }
  for (let i = 1, j = 0; i < M; i++) { let b = M >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) for (const k of [0, 1]) { const t = z[2 * i + k]; z[2 * i + k] = z[2 * j + k]; z[2 * j + k] = t; } }
  for (let l = 2; l <= M; l <<= 1) for (let h = l >> 1, q = M / l, i = 0; i < M; i += l) for (let k = 0; k < h; k++) { const c = FT[2 * k * q], s = FT[2 * k * q + 1], a = 2 * (i + k), b = a + l, r = z[b] * c - z[b + 1] * s, m = z[b] * s + z[b + 1] * c; z[b] = z[a] - r; z[b + 1] = z[a + 1] - m; z[a] += r; z[a + 1] += m; }
  for (let n = 0; n < M; n++) { const c = TW[2 * n], s = TW[2 * n + 1], r = z[2 * n] * c - z[2 * n + 1] * s, i = z[2 * n] * s + z[2 * n + 1] * c; out[2 * n] = 2 * r; out[N - 1 - 2 * n] = -2 * i; } return out;
}

class Bits {
  constructor() { this.b = []; this.v = 0; this.n = 0; }
  put(v, n) { while (n > 0) { const k = Math.min(n, 8 - this.n); this.v = this.v << k | v >>> n - k & (1 << k) - 1; this.n += k; n -= k; if (this.n === 8) { this.b.push(this.v); this.v = this.n = 0; } } }
  code(c) { const n = 31 - Math.clz32(c); this.put(c ^ 1 << n, n); }
}
const size = c => 31 - Math.clz32(c), abs = Math.abs;
/** Writes (or with bits = null only counts) the values q[a..b) with one of the books. */
function values(bits, book, q, a, b) {
  const T = BOOKS[book - 1]; let n = 0; const code = c => { bits ? bits.code(c) : n += size(c); }, put = (v, k) => { bits ? bits.put(v, k) : n += k; };
  if (book < 5) for (let i = a; i < b; i += 4) { if (book < 3) { code(T[27 * q[i] + 9 * q[i + 1] + 3 * q[i + 2] + q[i + 3] + 40]); continue; } code(T[27 * abs(q[i]) + 9 * abs(q[i + 1]) + 3 * abs(q[i + 2]) + abs(q[i + 3])]); for (let k = i; k < i + 4; k++) if (q[k]) put(q[k] < 0 ? 1 : 0, 1); }
  else for (let i = a; i < b; i += 2) {
    const x = q[i], y = q[i + 1]; if (book < 7) { code(T[9 * x + y + 40]); continue; } const X = abs(x), Y = abs(y), w = book < 9 ? 8 : book < 11 ? 13 : 17; code(T[Math.min(X, 16) * w + Math.min(Y, 16)]); if (x) put(x < 0 ? 1 : 0, 1); if (y) put(y < 0 ? 1 : 0, 1);
    if (book === 11) for (const v of [X, Y]) if (v > 15) { const e = 31 - Math.clz32(v); put((1 << e - 4) - 1 << 1, e - 3); put(v ^ 1 << e, e); }
  }
  return n;
}
/** One frame from 1,024 frequencies. snr: decibels between a band and the noise that rounding adds to it. */
function frame(X, snr) {
  const q = new Int32Array(N), sf = new Int32Array(NB), used = new Uint8Array(NB); let last = 0;
  for (let b = 0; b < NB; b++) {
    let e = 0, r = 0, m = 0; for (let k = BANDS[b]; k < BANDS[b + 1]; k++) { const v = abs(X[k]); e += v * v; r += Math.sqrt(v); m = Math.max(m, v); } const w = BANDS[b + 1] - BANDS[b]; if (e / w < 6000) continue; // 80 decibels below the loudest: silence
    const noise = Math.max(e * 10 ** (-(snr - 7 * b / NB) / 10), 3000 * w); let s = Math.floor(100 + 8 / 3 * Math.log2(6.75 * noise / r)); s = Math.max(s, Math.ceil(100 + 4 * Math.log2(m / 8191 ** (4 / 3))), 0); const g = 2 ** (-.1875 * (s - 100)); let any = false;
    for (let k = BANDS[b]; k < BANDS[b + 1]; k++) { const v = Math.min(8191, Math.floor(abs(X[k]) ** .75 * g + .4054)); if (v) any = true; q[k] = X[k] < 0 ? -v : v; } if (any) { used[b] = 1; sf[b] = Math.min(255, s); last = b + 1; }
  }
  let near = null; for (let b = 0; b < last; b++) if (used[b]) { if (near != null) sf[b] = Math.min(near + 60, Math.max(near - 60, sf[b])); near = sf[b]; } // (steps between bands are far smaller than the 60 the format allows; this only keeps odd input legal)
  // which book for which band: the cheapest way through, given that every change of book costs nine bits
  let best = new Float64Array(12), from = []; for (let b = 0; b < last; b++) { const lo = best.indexOf(Math.min(...best)), nx = new Float64Array(12).fill(Infinity), f = new Uint8Array(12); let m = 0; for (let k = BANDS[b]; k < BANDS[b + 1]; k++) m = Math.max(m, abs(q[k])); for (let c = m ? 1 : 0; c < 12; c++) { if (c && TOP[c] < m) continue; const stay = b ? best[c] : 9, go = best[lo] + 9; f[c] = b && stay <= go ? c : lo; nx[c] = Math.min(stay, go) + (c ? values(null, c, q, BANDS[b], BANDS[b + 1]) : 0); if (!m) { for (let d = 1; d < 12; d++) { const st = b ? best[d] : 9, g2 = best[lo] + 9; f[d] = b && st <= g2 ? d : lo; nx[d] = Math.min(st, g2) + values(null, d, q, BANDS[b], BANDS[b + 1]); } break; } } best = nx; from.push(f); }
  const book = new Uint8Array(last); for (let b = last - 1, c = last ? best.indexOf(Math.min(...best)) : 0; b >= 0; b--) { book[b] = c; c = from[b][c]; }
  for (let b = 0, s = 0; b < last; b++) if (book[b]) { if (!used[b]) sf[b] = s || sf.find((v, i) => used[i]); s = sf[b]; } // a silent band inside a run of others repeats its neighbour's step
  const B = new Bits(), first = sf[book.findIndex(c => c)] || 100; B.put(0, 7); B.put(first, 8); B.put(0, 4); B.put(last, 6); B.put(0, 1);
  for (let b = 0; b < last;) { let e = b; while (e < last && book[e] === book[b]) e++; B.put(book[b], 4); let n = e - b; for (; n >= 31; n -= 31) B.put(31, 5); B.put(n, 5); b = e; }
  let s = first; for (let b = 0; b < last; b++) if (book[b]) { B.code(BOOKS[11][sf[b] - s + 60]); s = sf[b]; } B.put(0, 3);
  for (let b = 0; b < last; b++) if (book[b]) values(B, book[b], q, BANDS[b], BANDS[b + 1]); B.put(7, 3); if (B.n) B.put(0, 8 - B.n); return Uint8Array.from(B.b);
}
/** Sound (-1..1, 48 kHz) as a list of AAC frames of 1,024 samples each. */
export function aac(x) {
  const out = [], n = Math.ceil(x.length / N) + 1, part = new Float64Array(2 * N); for (let i = 0; i < n; i++) { for (let k = 0, o = (i - 1) * N; k < 2 * N; k++) part[k] = 32767 * Math.max(-1, Math.min(1, x[o + k] || 0)); const X = spectrum(part); let snr = 31, f; do { f = frame(X, snr); snr -= 3; } while (f.length > 760); /* the most a frame may hold is 768 bytes */ out.push(f); } return out;
}
