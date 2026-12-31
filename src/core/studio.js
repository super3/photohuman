// A dark portrait studio with three soft boxes and a white card, worked out here instead of photographed: a large main light in front and above, a low wide one from the side, a narrow strip from behind.
// Directions, sizes and strengths of the lamps, their brighter middle and the dim room around them are those of "Nobody" by Ediz Ege Mercan (studyo.ts, renk.ts, temel.wgsl; MIT License, see docs/CREDITS.md), who measured them from studio portraits.
import { DEG, norm, cross, dot, scale } from './math.js';
/** yaw: degrees from the front, + = to the right in the picture; pitch: up; w, h, far in metres; power: light on a surface that faces the lamp, 1 = white comes out white; tint: colour. */
export const LAMPS = [
  { name: 'main', yaw: -44, pitch: 43, w: 1.25, h: 2.1, far: 1.3, power: 1, tint: [1.0, 1.0, .945], parts: 2 },
  { name: 'side', yaw: 87, pitch: 15, w: 3.6, h: 2.4, far: 1.7, power: .13, tint: [.985, 1, 1.035], parts: 0 },
  { name: 'strip', yaw: 129, pitch: 27, w: .3, h: 1.4, far: 1.4, power: .42, tint: [.99, 1, 1.02], parts: 1 },
  { name: 'card', yaw: 14, pitch: -36, w: 1.7, h: 1.0, far: 1.0, power: .12, tint: [1.02, 1, .97], parts: 0 }]; // not his: the white card photographers lay in front of a face so that eye sockets and chin do not go black
/** A photographer sets the exposure for the face: darker skin gets more light into the camera, though it stays darker. y: brightness of the skin's own colour. */
const EXPOSE = (y = .32) => Math.min(1.5, Math.max(1, Math.pow(.32 / Math.max(y, .02), .23)));
/** In the dark studio fair skin would come out nearly white under the main lamp and lose its shine and its colour, so the camera takes less light the fairer it is. */
const FACE = (y = .32) => 1 - .13 * Math.min(1, Math.max(0, (y - .24) / .14));
/** The same camera in a room: more contrast and quieter colours than the bare film curve, which leaves skin flat and orange in light from all sides. */
export const CAMERA = { ton: 1.2, contrast: 1.28, saturation: .78, sky: .65 /* how much of the wide shine of a bright room: all of it turns skin to chalk */, portrait: 4.8 /* the lamp by the camera, per light that reaches the face there */, flag: .8 /* how much of the light from the side a black screen beside them takes: a cheek lit from a window as bright as the front makes the whole head look wide */, even: .5 /* light from all sides shows every patch of blood and shine at once: half of them is what one lamp shows */, exposure: (y, light) => EXPOSE(y) * .88 * Math.min(1.6, Math.max(.85, Math.pow(.52 / light, .55))) /* light: how much of it reaches the face there */ };
const ROOM = [[.0204, .0199, .0192], [.0329, .0345, .0378]].map(c => c.map(v => v * 1.05)); // radiance of the room in front of and behind the person
/** Light of a rectangle w x h at distance d straight ahead, per radiance. */
const facing = (w, h, d) => { const x = w / 2 / d, y = h / 2 / d, p = Math.sqrt(1 + x * x), q = Math.sqrt(1 + y * y); return 2 * (x / p * Math.atan(y / p) + y / q * Math.atan(x / q)); };
const frame = l => { const y = l.yaw * DEG, p = l.pitch * DEG, n = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)], u = norm(cross([0, 1, 0], n)), v = cross(n, u), k = Math.PI * l.power / (.65 * facing(l.w, l.h, l.far) + .35 * facing(.55 * l.w, .55 * l.h, l.far)); return { ...l, n, u, v, L: l.tint.map(t => t * k) }; };
/** Radiance of a lamp in direction d: the box, and a brighter middle of .55 its size. */
function shine(l, d) { const c = dot(d, l.n); if (c < .02) return 0; const t = l.far / c, x = Math.abs(dot(d, l.u)) * t / (l.w / 2), y = Math.abs(dot(d, l.v)) * t / (l.h / 2), edge = (a, s) => Math.min(1, Math.max(0, (1 - a) / s + .5)), box = (x, y, sx, sy) => edge(x, sx) * edge(y, sy); return .65 * box(x, y, .04 / l.w, .04 / l.h) + .35 * box(x / .55, y / .55, .3 / l.w, .3 / l.h); }
/** The studio as an entry of the list of places: picture of the light all round (RGBE), its strongest lamps, and the rest as spherical harmonics. */
export function studio([w, h]) {
  const all = LAMPS.map(frame), o = new Uint8Array(w * h * 4), sh = Array.from({ length: 9 }, () => [0, 0, 0]), A = [Math.PI, ...Array(3).fill(2 * Math.PI / 3), ...Array(5).fill(Math.PI / 4)].map(v => v / Math.PI), parts = [];
  for (const l of all) for (let i = 0; i < l.parts; i++) parts.push({ l, i, dir: [0, 0, 0], irr: [0, 0, 0], sq: 0 });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const th = (y + .5) / h * Math.PI, ph = ((x + .5) / w - .5) * 2 * Math.PI, s = Math.sin(th), d = [Math.sin(ph) * s, Math.cos(th), -Math.cos(ph) * s], dw = s * Math.PI / h * 2 * Math.PI / w, back = Math.min(1, Math.max(0, -d[2])), k = back * back * (3 - 2 * back), c = [0, 1, 2].map(j => ROOM[0][j] * (1 - k) + ROOM[1][j] * k), rest = c.slice();
    for (const l of all) { const g = shine(l, d); if (g <= 0) continue; const e = l.L.map(v => v * g); for (let j = 0; j < 3; j++) c[j] += e[j]; if (!l.parts) { for (let j = 0; j < 3; j++) rest[j] += e[j]; continue; } const t = l.far / dot(d, l.n) * dot(d, l.v) / l.h + .5, p = parts.find(p => p.l === l && p.i === Math.min(l.parts - 1, Math.max(0, Math.floor(t * l.parts)))); for (let j = 0; j < 3; j++) { p.irr[j] += e[j] * dw; p.dir[j] += d[j] * e[1] * dw; } }
    const Y = [.282095, .488603 * d[1], .488603 * d[2], .488603 * d[0], 1.092548 * d[0] * d[1], 1.092548 * d[1] * d[2], .315392 * (3 * d[2] * d[2] - 1), 1.092548 * d[0] * d[2], .546274 * (d[0] * d[0] - d[1] * d[1])];
    for (let n = 0; n < 9; n++) for (let j = 0; j < 3; j++) sh[n][j] += rest[j] * Y[n] * A[n] * dw;
    const m = Math.max(...c), e = Math.ceil(Math.log2(m / 255)), i = (y * w + x) * 4; for (let j = 0; j < 3; j++) o[i + j] = Math.max(0, Math.min(255, c[j] / 2 ** e - .5)); o[i + 3] = e + 136;
  }
  const lights = parts.map(p => { const s = Math.hypot(...p.dir), { l } = p; return { dir: scale(p.dir, 1 / s), irr: p.irr, rad: Math.atan(Math.sqrt(l.w * l.h / l.parts / Math.PI) / l.far) }; });
  return { id: 'studio', label: 'Dark studio', behind: .5, lights, sh, bytes: o, follow: .8, lamps: [-.54, .42, .73] /* where the eyes mirror the main lamp, a little below its middle, which the upper lid covers */, exposure: y => EXPOSE(y) * FACE(y) * 1.08, ton: 1.5, contrast: 1.76, warmth: -.35, saturation: .74, pale: .12, wall: [.0160, .0164, .0179], pool: 1.9 };
}
