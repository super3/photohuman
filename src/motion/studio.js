// The light of the plain studio in which people move (src/ui/moves.js): one large soft lamp high at the side, so that the body has a light and a dark side and throws a single soft shadow; the rest comes from pale walls.
// Bright enough for skin, but not so bright that white cloth burns out. It takes the place of the room's light while the studio is there, and gives it back. Loaded with the tab "Moves"; whoever never opens it never sees any of this.
const { sin, cos, exp, max, min, log2, ceil, PI } = Math, DEG = PI / 180, W = 512, H = 256;
/** Direction seen from the person (yaw: 0 = in front of them, to their left; degrees), how large it looks (degrees from the middle to the edge), light on a surface that faces it. */
const LAMP = { yaw: -30, pitch: 47, size: 21, irr: [2.18, 2.12, 2.04] };
/** What else is bright: direction, size as above, radiance in the middle. A pale screen on the other side; a strip behind them that draws the edge of the dark side; the ceiling. */
const REST = [{ yaw: 80, pitch: 10, size: 35, l: .15 }, { yaw: 150, pitch: 24, size: 12, l: 1.9 }, { yaw: 0, pitch: 88, size: 50, l: .14 }], WALLS = [.125, .122, .121], FLOOR = [.20, .193, .186];
const way = ({ yaw, pitch }) => [sin(yaw * DEG) * cos(pitch * DEG), sin(pitch * DEG), cos(yaw * DEG) * cos(pitch * DEG)], smooth = (a, b, x) => { x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

/** The studio as a place of src/core/env.js: what one sees all round (RGBE), its even light without the lamp, and the lamp. */
export function place() {
  const lamp = way(LAMP), disc = 1 / (PI * sin(LAMP.size * DEG) ** 2), edge = cos((LAMP.size + 1.5) * DEG), core = cos((LAMP.size - 1.5) * DEG), rest = REST.map(r => ({ d: way(r), k: 1 / (1 - cos(r.size * DEG)), l: r.l })), bytes = new Uint8Array(W * H * 4), sh = Array.from({ length: 9 }, () => [0, 0, 0]), c = [0, 0, 0];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const th = (y + .5) / H * PI, ph = ((x + .5) / W - .5) * 2 * PI, X = sin(th) * sin(ph), Y = cos(th), Z = -sin(th) * cos(ph), f = smooth(-.02, -.12, Y); let more = 0; for (const { d, k, l } of rest) more += l * exp((d[0] * X + d[1] * Y + d[2] * Z - 1) * k);
    const on = disc * smooth(edge, core, lamp[0] * X + lamp[1] * Y + lamp[2] * Z), i = (y * W + x) * 4; for (let k = 0; k < 3; k++) c[k] = WALLS[k] * (1 - f) + FLOOR[k] * f + more;
    if (!(x & 3) && !(y & 3)) { const w = sin(th) * (4 * PI / H) * (8 * PI / W), B = [.282095, .488603 * Y, .488603 * Z, .488603 * X, 1.092548 * X * Y, 1.092548 * Y * Z, .315392 * (3 * Z * Z - 1), 1.092548 * X * Z, .546274 * (X * X - Y * Y)]; B.forEach((b, q) => { const a = b * w * (q ? q < 4 ? 2 / 3 : 1 / 4 : 1); for (let k = 0; k < 3; k++) sh[q][k] += a * c[k]; }); }
    for (let k = 0; k < 3; k++) c[k] += on * LAMP.irr[k]; const e = ceil(log2(max(c[0], c[1], c[2]) / 255)); for (let k = 0; k < 3; k++) bytes[i + k] = max(0, min(255, c[k] / 2 ** e - .5)); bytes[i + 3] = e + 136;
  }
  return { id: 'studio', label: 'Studio', behind: .5, height: 1.6, sh, lights: [{ dir: lamp, irr: LAMP.irr, rad: LAMP.size * DEG }], bytes };
}

/** Even light (nine numbers a colour) and directions of a place, seen from one that is turned by a (radians, about the upright axis) against it. */
const turned = (sh, a) => {
  const c = cos(a), s = sin(a), o = sh.map(() => [0, 0, 0]), P = .546274, Z = .946175; for (let k = 0; k < 3; k++) {
    const h = sh.map(v => v[k]), M = [[P * h[8], P * h[4], P * h[7]], [P * h[4], -P * h[8], P * h[5]], [P * h[7], P * h[5], Z * h[6]]], R = [[c, 0, s], [0, 1, 0], [-s, 0, c]], N = [0, 1, 2].map(i => [0, 1, 2].map(j => { let v = 0; for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) v += R[p][i] * M[p][q] * R[q][j]; return v; })), z = (N[2][2] - (N[0][0] + N[1][1]) / 2) / Z;
    [h[0] + ((N[0][0] + N[1][1]) / 2 + (z - h[6]) * .315392) / .282095, h[1], s * h[3] + c * h[2], c * h[3] - s * h[2], N[0][1] / P, N[1][2] / P, z, N[0][2] / P, (N[0][0] - N[1][1]) / 2 / P].forEach((v, i) => o[i][k] = v);
  } return o;
}, along = ([x, y, z], a) => [cos(a) * x - sin(a) * z, y, sin(a) * x + cos(a) * z];

export class Light {
  constructor(engine) { this.v = engine.env; this.own = this.home = this.half = null; }
  /** Makes it ready, once. */
  load() { return this.wait ||= this.v._load(place()).then(o => { delete o.meta.bytes; return this.own = o; }).catch(e => { this.wait = null; throw e; }); }
  /** How much of the light is the studio's, 0 to 1; once a picture. A room that the visitor chooses meanwhile is there when they stand again. */
  mix(k) {
    const { v, own } = this; if (v.cur !== own && v.cur !== this.half) { this.home = v.cur; this.half = null; } if (!own) return; if (!(k > 0)) { v.cur = this.home; return; } if (k >= 1) { own.home = this.home; v.cur = own; return; }
    const H = this.half ||= this._between(), { from } = H, M = H.meta; M.sh.forEach((c, i) => { for (let q = 0; q < 3; q++) c[q] = from.a[i][q] * (1 - k) + from.b[i][q] * k; }); M.lights.forEach((l, i) => { for (let q = 0; q < 3; q++) l.irr[q] = from.irr[i][q] * (i < from.n ? k : 1 - k); }); v.cur = H;
  }
  /** On the way from one to the other: walls, floor and mirror images are those of the room, turned as it is; lamps and even light change over. */
  _between() {
    const { home, own } = this, a = home.meta, b = own.meta, g = a.level || 1, t = (a.behind - b.behind) * 2 * PI, lamps = [...b.lights.map(l => ({ ...l, dir: along(l.dir, t) })), ...a.lights];
    return Object.assign(Object.create(home), { home, from: { a: a.sh.map(c => c.map(x => x * g)), b: turned(b.sh, t), n: b.lights.length, irr: lamps.map((l, i) => l.irr.map(x => x * (i < b.lights.length ? 1 : g))) }, meta: { ...a, level: 1, sh: a.sh.map(() => [0, 0, 0]), lights: lamps.map(l => ({ ...l, irr: [0, 0, 0] })) } });
  }
}
