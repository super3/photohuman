// Photos that say little about somebody's colors: black-and-white or brown-toned ones, and ones that are far too dark or too bright.
// mend() hands the later steps a picture they can read, and says how far to trust it. An ordinary photo passes through untouched.
const { min, max, exp, log, round, floor } = Math, sat = x => x < 0 ? 0 : x > 1 ? 1 : x, ss = (a, b, x) => { x = sat((x - a) / (b - a)); return x * x * (3 - 2 * x); }, lum = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
const LIN = Float32Array.from({ length: 256 }, (_, i) => i <= 10 ? i / 255 / 12.92 : ((i / 255 + .055) / 1.055) ** 2.4), ENC = Uint8Array.from({ length: 4097 }, (_, i) => { const x = (i / 4096) ** 2; return round((x <= .0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - .055) * 255); }), enc = x => ENC[Math.sqrt(sat(x)) * 4096 + .5 | 0];
const at = (v, q) => { if (!v.length) return 0; const s = Float32Array.from(v).sort(); return s[round(q * (s.length - 1))]; }, along = (T, x) => { let i = 0; while (i < T.length - 2 && T[i + 1][0] < x) i++; const [a, b] = [T[i], T[i + 1]], t = sat((x - a[0]) / (b[0] - a[0])); return [1, 2].map(k => a[k] + (b[k] - a[k]) * t); };
// [ln brightness, ln R/Y, ln B/Y] of ordinary skin as photos show it; the same for hair, by its brightness when the skin has .25. Light hair stays grey: without color blond looks the same, and is rarer
const SKIN = [[-4.2, .25, -.28], [-3.1, .4, -.42], [-2.5, .49, -.58], [-1.8, .5, -.66], [-1, .38, -.45], [-.5, .23, -.26]], HAIR = [[.008, .1, -.1], [.03, .3, -.4], [.07, .38, -.6], [.12, .3, -.45], [.17, .02, -.04]], LIPS = [.15, -.01], IRIS = [.5, -.7];

/** How different the colors of equally bright places are. 0 = black-and-white, also when the paper has turned brown; the plainest color photo tried has .14. */
export function colors({ n, out, c, L }) {
  const B = Array.from({ length: 10 }, () => [[], []]); for (let i = 0; i < n; i++) { if (out[i] || L[i] < .012 || L[i] > .85) continue; const b = B[min(9, floor(log(L[i] / .012) * 2.348))]; b[0].push(log(max(c[0][i], 1e-4) / L[i])); b[1].push(log(max(c[2][i], 1e-4) / L[i])); }
  let r = 0, b = 0, w = 0; for (const [u, v] of B) { if (u.length < 50) continue; r += (at(u, .9) - at(u, .1)) * u.length; b += (at(v, .9) - at(v, .1)) * v.length; w += u.length; } return w ? max(r, b * .6) / w : 1;
}
/** patch: look.js's patchOf() at a small scale. all: the whole picture, when `photo` is only the part of it round the head. -> { photo, notes, sure: 0..1 }. */
export function mend(photo, masks, patch, all = photo) {
  const { n, w, h, s, box, out, L, M, R } = patch, { width: W, height: H, data: D } = photo, notes = [], pick = (m, q) => { const v = []; for (let i = 0; i < n; i++) if (!out[i] && m[i] > .8 && R[i] < 128) v.push(L[i]); return v.length > 60 ? at(v, q) : 0; }, face = pick(M.face, .5), grey = colors(patch) < .075, top = []; let sure = 1;
  for (let i = 0, A = all.data, d = 4 * max(1, floor(all.width * all.height / 40000)); i < A.length; i += d) top.push(LIN[max(A[i], A[i + 1], A[i + 2])]); const most = at(top, .995), gain = 1 + ss(.45, .2, most) * (min(8, .8 / max(most, .01)) - 1); // nothing in the whole picture is bright: it was exposed too briefly. Only a little at first, because it may also be somebody with dark skin in front of a dark wall
  let clip = 0, full = 0; { const [x0, y0] = masks.box; for (let y = 0; y < masks.height; y += 3) for (let x = 0; x < masks.width; x += 3) if (masks.face[y * masks.width + x] > 200) { const i = ((y + y0) * W + x + x0) * 4; full++; if (max(D[i], D[i + 1], D[i + 2]) >= 250) clip++; } }
  if (grey) { sure *= .7; notes.push('The photo has no color, so all colors are a guess. You can change them under Skin, Eyes and Hair.'); }
  if (gain > 2.2 || face * gain < .02) { sure *= .6; if (!grey) notes.push('The photo is very dark, so the skin color is a guess. You can change it under Skin.'); } else if (clip > full * .45) { sure *= .6; if (!grey) notes.push('The photo is very bright, so the skin color is a guess. You can change it under Skin.'); }
  if (!grey && gain === 1) return { photo, notes, sure }; const o = new Uint8ClampedArray(D.length), G = LIN.map(v => v * gain);
  if (!grey) { for (let i = 0; i < D.length; i += 4) { o[i] = enc(G[D[i]]); o[i + 1] = enc(G[D[i + 1]]); o[i + 2] = enc(G[D[i + 2]]); o[i + 3] = 255; } return { photo: { ...photo, data: o }, notes, sure }; }
  // without color: brightness as it is, skin, hair, lips and dark eyes in ordinary colors, everything else grey
  const f = max(face * gain, .01), skin = along(SKIN, log(f)), red = ss(.05, .25, f) /* on dark skin lips are hardly redder than the rest */, hair = along(HAIR, pick(M.hair, .5) / max(face, .001) * .25), lip = new Float32Array(n), eye = new Float32Array(n); for (let i = 0; i < n; i++) { lip[i] = R[i] < 128 && R[i] & 1; eye[i] = R[i] >= 128 || R[i] & 4 ? 1 : 0; }
  const soft = (a, x, y) => { x = min(w - 1.01, max(0, (x - box[0]) * s - .5)); y = min(h - 1.01, max(0, (y - box[1]) * s - .5)); const i = floor(x), j = floor(y), u = x - i, v = y - j, k = j * w + i; return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + w] * (1 - u) + a[k + w + 1] * u) * v; }, [bx, by] = masks.box;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, l = lum(G[D[i]], G[D[i + 1]], G[D[i + 2]]), u = x - bx, v = y - by; let a = 0, b = 0;
    if (u >= 0 && v >= 0 && u < masks.width && v < masks.height) { const k = v * masks.width + u, hr = masks.hair[k] / 255, sk = min(1, (masks.face[k] + masks.body[k]) / 255), e = sk && soft(eye, x, y), t = sk * (1 - e), d = t * (1 - .5 * ss(1.4, 2.6, l / f)) /* shine has less color */, p = t && soft(lip, x, y) * t * red, q = e * sk * ss(.4, .15, l / f); a = d * skin[0] + hr * hair[0] + p * LIPS[0] + q * IRIS[0]; b = d * skin[1] + hr * hair[1] + p * LIPS[1] + q * IRIS[1]; }
    const r = min(1, l * exp(a)), z = l * exp(b); o[i] = enc(r); o[i + 1] = enc((l - .2126 * r - .0722 * z) / .7152); o[i + 2] = enc(z); o[i + 3] = 255;
  } return { photo: { ...photo, data: o }, notes, sure };
}
