// Shoes with a heel are made round the flat foot, heel included. Here the foot is put into them as it stands: it turns down at the ankle and the toes stay flat, until heel and ball of the shoe touch the floor together.
// All of it happens in the shape at rest and below the ankle, so the person keeps their place and it is the floor that lies lower (Human.drop).
import { smooth, sub, norm, rotAbout, xform } from './math.js';
const ANKLE = [.126, .078, -.050], BALL = [.150, .018, .075], AHEAD = norm([BALL[0] - ANKLE[0], 0, BALL[2] - ANKLE[2]]); // in the left foot of the template
/** How far forward along the foot a place lies, from the ball. x is counted outwards. */
const along = (x, z) => (x - BALL[0]) * AHEAD[0] + (z - BALL[2]) * AHEAD[2];
/** How much of the turn a place of the template takes part in: the foot, and the toes, which turn back again. */
const shares = (x, y, z) => [1 - smooth(-.036, .042, y - ANKLE[1] - .8 * Math.max(0, z - ANKLE[2])), smooth(-.024, .024, along(x, z))];
const TOP = .2; // nothing higher up takes part

export class Heel {
  constructor(H) { this.h = H; this.tips = [0, 0]; }
  /** What of a mesh lies below the ankle, by foot: numbers of the vertices and their shares, once for each. */
  _part(P, from, to) { return [1, -1].map(s => { const I = [], w = []; for (let i = from; i < to; i++) { const x = P[i * 3] * s, y = P[i * 3 + 1]; if (x < 0 || y > TOP) continue; const [f, t] = shares(x, y, P[i * 3 + 2]); if (f > 0) { I.push(i); w.push(f, t); } } return { I: Uint32Array.from(I), w: Float32Array.from(w) }; }); }
  /** The skin round ankle and ball, which says where they are on this person. */
  _marks(s) { const { template: T, nHead, nBody } = this.h, L = [[], []]; for (let i = nHead; i < nBody; i++) { const x = T[i * 3] * s, y = T[i * 3 + 1], z = T[i * 3 + 2]; if (x < 0) continue; if (Math.abs(y - ANKLE[1]) < .025 && z < 0) L[0].push(i); if (y < .06 && Math.abs(along(x, z)) < .03) L[1].push(i); } return L; }
  /** The lowest places of the sole, one for every centimetre from heel to toe, and whether each belongs to the front. */
  _sole(g, s) { const b = new Map(), P = g.base; for (let i = 0; i < g.n; i++) { const x = P[i * 3] * s, y = P[i * 3 + 1]; if (x < 0 || y > .06) continue; const a = along(x, P[i * 3 + 2]), k = Math.floor(a / .01), o = b.get(k); if (!o || y < o.y) b.set(k, { i, y, t: smooth(-.024, .024, a), front: a > -.03 }); } return [...b.values()]; }
  /** Turns the feet and the shoe g on them. Returns how far below 0 the shoe reaches then. */
  stand(g) {
    const { rest, template: T, nHead, nBody } = this.h, skin = this.skin ||= this._part(T, nHead, nBody), shoe = g.low ||= this._part(g.base, 0, g.n), marks = this.marks ||= [1, -1].map(s => this._marks(s)), soles = g.sole ||= [1, -1].map(s => this._sole(g, s)); let low = 0;
    [1, -1].forEach((s, e) => {
      const [A, B] = [ANKLE, BALL].map((p, m) => { const o = [p[0] * s, p[1], p[2]], L = marks[e][m]; for (const i of L) for (let k = 0; k < 3; k++) o[k] += (rest[i * 3 + k] - T[i * 3 + k]) / L.length; return o; }), d = norm([B[0] - A[0], 0, B[2] - A[2]]), about = (a, at) => rotAbout([d[2] * a, 0, -d[0] * a], at);
      const at = (p, f, t, a) => xform(about(f * a, A), t ? xform(about(-t * a, B), p) : p), lowest = (a, front) => soles[e].reduce((m, q) => { if (front !== undefined && q.front !== front) return m; const o = (g.off + q.i) * 3; return Math.min(m, at([rest[o], rest[o + 1], rest[o + 2]], 1, q.t, a)[1]); }, 9);
      let a = 0, b = 1.1; for (let k = 0; k < 24; k++) { const m = (a + b) / 2; if (lowest(m, false) < lowest(m, true)) a = m; else b = m; } this.tips[e] = a; low = Math.min(low, lowest(a));
      for (const [{ I, w }, off] of [[skin[e], 0], [shoe[e], g.off]]) I.forEach((i, k) => { const o = (off + i) * 3, q = at([rest[o], rest[o + 1], rest[o + 2]], w[k * 2], w[k * 2 + 1], a); rest[o] = q[0]; rest[o + 1] = q[1]; rest[o + 2] = q[2]; });
    });
    return -low;
  }
}
