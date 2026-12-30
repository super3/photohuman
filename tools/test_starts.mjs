// node tools/test_starts.mjs [short] [only=rosa]   How one movement goes over into the next in the app, where breath, gaze and posture go on and feet do not stand at their ideal places: src/motion.js, acting, feet and skeleton together, on the processor alone.
// A foot that stands on the floor keeps its place, the pelvis never hops up and down for one picture, whoever is paused is still. test_motion.mjs looks at the movements by themselves. Prints what is wrong and ends with 1.
import { human, person, garment } from './nogl.mjs'; import { alive } from './alive.mjs'; import { rng } from '../src/core/math.js';
const short = process.argv.includes('short'), V = process.argv.includes('list'), only = process.argv.find(a => a.startsWith('only='))?.slice(5), h = await human(), SIDES = ['left', 'right'], cm = x => (x * 100).toFixed(2), bad = [], ok = (yes, what) => { if (!yes) bad.push(what); };
const LIMIT = { foot: .005, hop: .004, still: .001, deep: .005 }; // metres in one picture of a 60th of a second: a foot that stands | pelvis up and down again | anything of a foot while paused | in the floor
const BODIES = { rosa: 'rosa', samuel: 'samuel', mei: 'mei', tallest: { height: 1, figure: 1, weight: -.2 }, 'short and wide': { height: -1, figure: -1, weight: 1 } };
async function someone(b) {
  h.clearGeometry(); if (typeof b === 'string') await person(h, b); else { h.setPerson({ base: h.template, joints: h.templateJoints, eyes: h.meta.eyes.map(e => e.slice()) }); for (const k in h.sliders.body) h.setBody(k, b[k] || 0); for (const k in h.sliders.face) h.setFace(k, 0); } await garment(h, 'sneakers'); h.shape();
  const { M, e, wait, step } = await alive(h, ['walk', 'run', 'squat', 'jump', 'side', 'pushup', 'curl', 'wave']);
  const S = [[], []]; let y0 = 9; for (let i = h.nHead; i < h.nGeo; i++) y0 = Math.min(y0, h.rest[i * 3 + 1]); for (let i = h.nHead; i < h.nGeo; i++) if (h.rest[i * 3 + 1] < y0 + .006) S[h.rest[i * 3] > 0 ? 0 : 1].push(i); for (const k of [0, 1]) S[k] = S[k].filter((_, i) => i % Math.max(1, S[k].length / 90 | 0) === 0);
  const w = { M, t: 0, said: [], worst: { foot: [0], hop: [0], still: [0], deep: [0] }, n: { foot: 0, hop: 0, still: 0, deep: 0 }, was: null, Y: [] }, note = (k, v, what = '') => { if (v > w.worst[k][0]) w.worst[k] = [v, `${w.t.toFixed(2)} ${what}`, w.said.slice(-3).join(', ')]; if (v > LIMIT[k]) { w.n[k]++; if (V) console.log(k, cm(v), w.t.toFixed(3), what, M.state.id, M.r.p.mode, '|', w.said.slice(-3).join(', ')); } };
  /** Whether a foot stands, as whoever moves it says. */
  const stands = k => { const R = M.r; return R.p.free ? false : R.held ? R.p.feet[k].down && !R.plant.feet[k].air : h.feet[SIDES[k]].down; };
  w.forget = () => { w.was = w.y = null; w.Y = []; };
  w.step = async (dt = 1 / 60) => {
    await step(dt); w.t += dt; if (!h.pose.every(Number.isFinite) || !h.root.every(Number.isFinite)) throw new Error('not a number: ' + w.said.slice(-3).join(', '));
    const now = S.map((L, k) => ({ on: stands(k), at: L.map(i => { const q = h.posed(i); return [q[0] + M.place[0], q[1] - y0, q[2] + M.place[1]]; }) })), was = w.was, frozen = M.opts.paused; if (was) for (const k of [0, 1]) {
      let m = 9, all = 0; now[k].at.forEach((q, i) => { const p = was[k].at[i], d = Math.hypot(q[0] - p[0], q[2] - p[2]); all = Math.max(all, d); if (p[1] < .003 && q[1] < .003) m = Math.min(m, d); }); if (now[k].on && was[k].on && m < 9) note('foot', m / Math.max(1, dt * 40), SIDES[k]); /* a picture that takes three times as long may hold twice as much */ if (frozen && w.frozen) note('still', all, SIDES[k]);
    } for (const k of [0, 1]) note('deep', -Math.min(...now[k].at.map(q => q[1])), SIDES[k]); w.was = now; w.frozen = frozen;
    const Y = w.Y, v = w.y == null || !dt ? 0 : (h.root[1] - w.y) / dt; w.y = h.root[1]; if (dt) Y.push([v, dt]); if (Y.length > 2) Y.shift(); if (Y.length > 1 && Y[0][0] * Y[1][0] < 0) note('hop', Math.min(Math.abs(Y[0][0]), Math.abs(Y[1][0])) / 60 / Math.max(1, (Y[0][1] + Y[1][1]) * 30));
  };
  w.run = async (secs, dt) => { for (let t = 0; t < secs - 1e-9; t += dt || 1 / 60) await w.step(dt); };
  w.go = async what => { w.said.push(what); const [a, b, c] = what.split(' '); if (a === 'stop') M.stop(); else if (a === 'to') M.goTo([M.place[0] + +b, M.place[1] + +c]); else if (a === 'face') M.face(+b); else if (a === 'arms') M.layer('arms_up', b === 'on'); else if (a === 'speed') M.set({ speed: +b || null }); else if (a === 'slow') M.set({ slow: b === 'on' }); else if (a === 'pause') M.set({ paused: b !== 'off' }); else if (a === 'reset') { M.reset(); w.forget(); } else M.play(a, b ? { weight: +b } : {}).catch(e => bad.push(what + ': ' + e.message)); await wait(); await wait(); };
  w.stand = async () => { await w.go('stop'); for (let i = 0; i < 40 && M.state.moving; i++) await w.run(.25); };
  w.tell = (who, what) => { console.log(`${who}, ${what}: a standing foot moves ${cm(w.worst.foot[0])} cm at most in a picture (${w.worst.foot.slice(1).join(': ')}), the pelvis hops ${cm(w.worst.hop[0])} cm (${w.worst.hop.slice(1).join(': ')}), paused ${cm(w.worst.still[0])} cm, ${cm(w.worst.deep[0])} cm in the floor (${w.worst.deep.slice(1).join(': ')})`); for (const k in LIMIT) ok(!w.n[k], `${who}, ${what}: ${k} ${cm(w.worst[k][0])} cm, ${w.n[k]} pictures over ${cm(LIMIT[k])}: ${w.worst[k].slice(1).join(': ')}`); };
  return w;
}
for (const [who, b] of Object.entries(BODIES)) {
  if (only && who !== only) continue;
  // what a visitor does: one movement, another one or a stop in the middle of it, and one more
  { const w = await someone(b); let n = 0; for (const A of ['walk', 'to 0 -2', 'run', 'squat', 'face 1.5']) for (const d of short ? [.5] : [.15, .5, .9, 1.7]) for (const B of ['stop', 'squat', 'walk', 'jump']) for (const u of short ? [.2, 1] : [.2, 1, 2.5]) { if (A === B) continue; await w.stand(); await w.run([.1, .6, 1.4][n % 3]); await w.go(A); await w.run(d); await w.go(B); await w.run(u); if (B !== 'stop') { await w.go('stop'); await w.run([.3, 1.2, 2.5][n % 3]); } await w.go(['walk', 'squat', 'curl 5', 'side'][n++ % 4]); await w.run(1.2); } w.tell(who, n + ' chains'); }
  // anything at any moment; also with pictures that take their time, and with everything put back in the middle
  for (const mode of ['', 'uneven', 'put back']) {
    const w = await someone(b), R = rng(5 + mode.length), ids = w.M.list.filter(m => m.kind !== 'layer').map(m => m.id), f = (a, b) => (a + (b - a) * R()).toFixed(2); let left = 1, n = 0, off = 0; const N = short ? 80 : 400;
    const wish = [...ids, 'walk', 'walk', 'run', 'curl 10', 'stop', 'stop', 'stop', () => `to ${f(-3, 3)} ${f(-3, 3)}`, () => `to ${f(-3, 3)} ${f(-3, 3)}`, () => `to ${f(-.3, .3)} ${f(-.3, .3)}`, () => 'face ' + f(-3, 3), 'arms on', 'arms off', () => 'speed ' + f(.8, 1.8), 'speed 0', 'slow on', 'slow off', 'pause', ...(mode === 'put back' ? ['reset', 'reset'] : [])];
    while (n < N) { const dt = mode === 'uneven' ? [1 / 60, 1 / 60, 1 / 30, 1 / 20, 1 / 144][R() * 5 | 0] : 1 / 60; if (off > 0 && (off -= dt) <= 0) await w.go('pause off'); if ((left -= dt) <= 0) { left = R() < .3 ? .02 + .1 * R() : .1 + 1.6 * R(); const a = wish[R() * wish.length | 0]; await w.go(typeof a === 'string' ? a : a()); if (a === 'pause') off = .3; n++; } await w.step(dt); }
    await w.go('pause off'); await w.go('slow off'); await w.stand(); ok(!w.M.state.moving, `${who}: does not come to stand`); w.tell(who, `${N} wishes${mode ? ', ' + mode : ''}`);
  }
}
console.log(bad.length ? `${bad.length} wrong\n` + bad.join('\n') : 'all right'); process.exit(bad.length ? 1 : 0);
