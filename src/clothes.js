// The wardrobe: loads simulated garments (assets/garments, made by tools/bake_garments.py), fits them to the current body and colours them.
import { unpack, fetchBytes } from './core/human.js';
import { hexLinear } from './core/math.js';
import { imageTexture, picture, plainPixels, sampling, freeTex, download } from './core/gl.js';
import { createCloth, createFuzz, TILES, SLOTS } from './materials/cloth.js';
import { Cloth } from './cloth/cloth.js';
import { lining, HEM } from './cloth/lining.js';

const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const COLORS = { 'Off-white': '#e6e5e0', White: '#f1f1ee', Olive: '#7b846a', Sand: '#c3ae8d', 'Heather gray': '#a3a4a3', Charcoal: '#3a3c3f', Black: '#1b1b1d', Navy: '#28324a', 'Dusty blue': '#7d92a8', Burgundy: '#5e2430', Rust: '#a4583a', Mustard: '#bd8f3c', 'Forest green': '#2f4a3a', Blush: '#d3a9a0' };
const BOTTOM_COLORS = { White: '#f1f1ee', 'Dark indigo': '#222c43', 'Mid blue': '#5a7290', 'Light wash': '#93a6b8', 'Washed black': '#33353a', Khaki: '#a28d6d', Stone: '#c4b8a2', 'Olive drab': '#5f6048', Navy: '#28303f', Black: '#1b1b1d' };
const SHOE_COLORS = { White: '#eeeeea', Black: '#1d1d1f', Grey: '#8d9092', Navy: '#2a3550', Tan: '#a57c52', Olive: '#6d7257' };
/** Fabric: tile, relief strength, roughness, sheen, parallax depth (m), yarn variation, garment wash, second-colour amount. */
const FAB = {
  heavy: { tile: 'jersey', relief: .8, rough: .82, sheen: .16, depth: 0, yarn: .14, wash: .06 }, rib: { tile: 'rib', relief: 1.6, rough: .82, sheen: .16, depth: .0015, yarn: .10, wash: .06, scale: .85 },
  satin: { tile: 'jersey', relief: .3, rough: .66, sheen: .08, depth: 0, yarn: .02, wash: .01, scale: 2.2 },
  jersey: { tile: 'jersey', relief: .6, rough: .78, sheen: .09, depth: 0, yarn: .11, wash: .05, scale: 1.35 }, finerib: { tile: 'rib', relief: .7, rough: .78, sheen: .09, depth: .0005, yarn: .08, wash: .05, scale: 1.6 },
  wool: { tile: 'wool', relief: .85, rough: .88, sheen: .30, depth: .0004, yarn: .22, wash: .05 }, woolrib: { tile: 'rib', relief: .95, rough: .88, sheen: .30, depth: .0009, yarn: .18, wash: .05, scale: .85 },
  sport: { tile: 'jersey', relief: .35, rough: .6, sheen: .05, depth: 0, yarn: .04, wash: .02, scale: 1.9 }, shell: { tile: 'poplin', relief: .3, rough: .52, sheen: .03, depth: 0, yarn: .03, wash: .03, scale: 1.3 },
  tank: { tile: 'rib', relief: .8, rough: .8, sheen: .06, depth: 0, yarn: .03, wash: .02, scale: 2.1 }, elastic: { tile: 'rib', relief: .5, rough: .7, sheen: .05, depth: 0, yarn: .04, wash: .02, scale: 2.6 },
  poplin: { tile: 'poplin', relief: .5, rough: .62, sheen: .04, depth: 0, yarn: .07, wash: .05 }, collar: { tile: 'poplin', relief: .5, rough: .6, sheen: .04, depth: 0, yarn: .07, wash: .05 }, button: { tile: 'leather', relief: 0, rough: .28, sheen: 0, depth: 0, yarn: 0, wash: 0 }, denim: { tile: 'denim', relief: .8, rough: .8, sheen: .05, depth: 0, yarn: 0, wash: .24, weft: 1 }, twill: { tile: 'twill', relief: .6, rough: .72, sheen: .05, depth: 0, yarn: .10, wash: .14 },
  nappa: { tile: 'leather', relief: .28, rough: .34, sheen: 0, depth: 0, yarn: .05, wash: .02 }, fleece: { tile: 'fleece', relief: .7, rough: .9, sheen: .3, depth: 0, yarn: .2, wash: .1 }, leather: { tile: 'leather', relief: .5, rough: .5, sheen: 0, depth: 0, yarn: .1, wash: .04 }, rubber: { tile: 'leather', relief: .12, rough: .55, sheen: 0, depth: 0, yarn: .02, wash: .05, scale: .3 }, lace: { tile: 'poplin', relief: .9, rough: .75, sheen: .1, depth: 0, yarn: .1, wash: 0, scale: .5 }, mesh: { tile: 'poplin', relief: 1, rough: .82, sheen: .12, depth: 0, yarn: .12, wash: .04, scale: .42 }, suede: { tile: 'fleece', relief: .55, rough: .86, sheen: .14, depth: 0, yarn: .22, wash: .12, scale: .7 }, metal: { tile: 'leather', relief: 0, rough: .32, sheen: 0, depth: 0, yarn: 0, wash: 0 },
};
/** Shading between the yarns darkens a fabric; this gives back the average, so cloth ends up as light as its swatch. */
const GAIN = { jersey: 1.1, rib: 1.2, wool: 1.12, denim: 1.08, twill: 1.03, leather: 1.03, poplin: 1.02, fleece: 1.04 };
/** Cloth the main pieces of a top can be cut from, whatever its pattern. */
const FABRICS = { heavy: 'Sweatshirt jersey', jersey: 'Light jersey', wool: 'Wool knit', fleece: 'Fleece', poplin: 'Cotton poplin', twill: 'Brushed twill', denim: 'Denim' };
const BARE = .3, SOCK = [.28, .06];  // how much narrower a bare leg and a sock are drawn in inside a trouser leg, and how far the sock's top is pulled up (m)
const SPARE = 2;   // garments no longer worn that stay ready for a change back; the folds of each take 11 MB of graphics memory
/** Garments: file, menu, per-slot fabrics. A slot colour that is missing uses the garment's own colour; `mix` moves it towards `to` (a light grey if not given). */
export const GARMENTS = {
  sweatshirt: { kind: 'top', label: 'Sweatshirt', slots: ['heavy', 'rib'], stitch: .35, fuzz: .0009 },
  hoodie: { kind: 'top', label: 'Hoodie', slots: ['heavy', 'rib', { fab: 'lace', mix: .35 }], stitch: .5, fuzz: .0009 },
  turtleneck: { kind: 'top', label: 'Turtleneck', slots: ['wool', 'woolrib'], stitch: 0, fuzz: .0016, cling: 1 },
  shirt: { kind: 'top', label: 'Shirt', slots: ['poplin', 'poplin', 'collar', { fab: 'button', color: '#e8e4da' }], stitch: .8 },
  tee: { kind: 'top', label: 'T-shirt', slots: ['jersey', 'finerib'], stitch: .5, fuzz: .0005 },
  singlet: { kind: 'top', label: 'Singlet', slots: ['sport'], stitch: .4, sleeveless: true },
  tank: { kind: 'top', label: 'Tank top', slots: ['tank'], stitch: .3, sleeveless: true, snug: true, knit: [.007, .55] },   // snug clothes lie on the skin and go wherever it goes: cloth/snug.js; knit: metres from rib to rib (0: smooth) and how deep the furrows look, see `KNIT` in materials/cloth.js
  // a dress is a top without trousers under it; `tight`: follows the skin instead of hanging from the bust; `cast`: only for the invented people, not for those from photos
  minidress: { kind: 'top', label: 'Mini dress', slots: ['satin'], stitch: 0, dress: true, tight: true, sleeveless: true, cast: true },
  gown: { kind: 'top', label: 'Gown', slots: ['satin'], stitch: 0, dress: true, tight: true, sleeveless: true, cast: true },
  lining: { kind: 'under', label: 'Shorts under the dress', slots: ['jersey'], stitch: .35 }, // comes with every dress, cannot be chosen or taken off: cloth/lining.js
  jeans: { kind: 'bottom', label: 'Jeans', slots: ['denim', 'denim'], thread: '#b98a52', stitch: .9 },
  chinos: { kind: 'bottom', label: 'Chinos', slots: ['twill', 'twill'], stitch: .5 },
  shorts: { kind: 'bottom', label: 'Shorts', slots: ['shell', 'shell'], stitch: .4 },
  trunks: { kind: 'bottom', label: 'Sport shorts', slots: ['sport', 'elastic'], stitch: .3, snug: true, knit: [0, 0] },
  sneakers: { kind: 'shoes', label: 'Sneakers', slots: ['leather', { fab: 'mesh', mix: .12, to: '#8b8f90' }, { fab: 'rubber', color: '#e6e3da' }, { fab: 'lace', color: '#eeede8' }, { fab: 'leather', mix: .6, to: '#59635f' }, { fab: 'rubber', color: '#b9ab94' }, { fab: 'finerib', color: '#d5d5d1' }, { fab: 'metal', color: '#8f9092' }, { fab: 'suede', dim: .7, mix: .1, to: '#7e8183' }], threadMix: [.4, '#8a8a84'], stitch: .8 },
  flats: { kind: 'shoes', label: 'Flats', heel: true, snug: true, slots: ['nappa', { fab: 'leather', color: '#c9ab8c' }, { fab: 'rubber', color: '#2b2523' }, { fab: 'rubber', color: '#2b2523' }, { fab: 'rubber', color: '#1d1b1b' }], stitch: .5 },
  pumps: { kind: 'shoes', label: 'High heels', heel: true, snug: true, slots: ['nappa', { fab: 'leather', color: '#c9ab8c' }, { fab: 'rubber', color: '#2b2523' }, 'nappa', { fab: 'rubber', color: '#1d1b1b' }], stitch: .5 },
};
/** What people wear in the tab Moves (src/ui/moves.js), so that one sees the body move. The body has no toes, so the shoes stay on. */
const SPORT = { top: 'tank', topColor: '#c9c8c4', fabric: 'auto', bottom: 'trunks', bottomColor: '#cfcfcd', shoes: 'sneakers', shoeColor: SHOE_COLORS.White };   // white cotton: a little under the white of the menu, or its creases would drown in the light
/** Fabric tiles a garment needs as it was made; loose fibres are cut from the fleece. */
const tilesOf = d => [...new Set(d.slots.map(s => FAB[s.fab || s].tile).concat(d.fuzz ? 'fleece' : []))];
const plain = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '').replace('grey', 'gray'), ALL = Object.fromEntries(Object.entries({ ...COLORS, ...BOTTOM_COLORS, ...SHOE_COLORS, Cream: '#e4dcc8', Gray: '#8d9092', Red: '#8e2f2b', Blue: '#3c5a86', Green: '#4d6b4f', Brown: '#6a4b36', Denim: '#4a6484' }).map(([k, v]) => [plain(k), v]));
/** Accepts '#rrggbb', a preset name, or [r,g,b] in 0..1 sRGB. */
export const toHex = c => Array.isArray(c) ? '#' + c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('') : /^#[0-9a-f]{6}$/i.test(c || '') ? c : ALL[plain(c)] || '#8a8a88';

export async function create(engine) {
  const { gl, human } = engine, base = engine.base + 'garments/', index = await download(base + 'index.json', r => r.json()), cache = new Map(); let worn = [], masks = [null, null], loose = 0, wantKey = '', job = Promise.resolve(), failed = 0;
  engine.addDefaults({ clothes: { top: 'sweatshirt', topColor: COLORS['Off-white'], fabric: 'auto', bottom: 'jeans', bottomColor: BOTTOM_COLORS['Dark indigo'], shoes: 'sneakers', shoeColor: SHOE_COLORS.White, moving: true } });
  const motion = human.cloth = new Cloth(engine), tiles = loadTiles(engine), surface = createCloth(engine, () => worn.filter(g => g.uCol), tiles); const offered = k => index[k] && GARMENTS[k]; let local = false; let lent = null; const want = () => lent || engine.params.clothes; /* what they wear for a while in place of the visitor's choice, see lend() */ const cut = (c = want()) => { const f = c.fabric; return FABRICS[f] ? FAB[f].tile : null; } /* tile of the cloth the visitor has chosen for the top */, dressed = () => local || engine.people?.current?.local === true, castOnly = id => !!GARMENTS[id]?.cast && dressed(), pick = (kind, id) => id === 'none' && kind === 'shoes' ? null : offered(id) && GARMENTS[id].kind === kind && !castOnly(id) ? id : Object.keys(GARMENTS).find(k => offered(k) && GARMENTS[k].kind === kind) || null;

  /** Buffers of the vertices as they are drawn. */
  function drawn(a) {
    const vao = gl.createVertexArray(), bufs = []; gl.bindVertexArray(vao); const buf_ = (d, loc, size, type, int) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); int ? gl.vertexAttribIPointer(loc, size, type, 0, 0) : gl.vertexAttribPointer(loc, size, type, false, 0, 0); };
    buf_(Uint32Array.from(a.rGeo), 0, 1, gl.UNSIGNED_INT, true); buf_(a.rUV, 1, 2, gl.FLOAT); buf_(Uint32Array.from(a.rTan), 2, 1, gl.UNSIGNED_INT, true); buf_(a.rAng, 3, 2, gl.FLOAT); buf_(a.rSeam, 4, 2, gl.FLOAT); buf_(a.rInfo, 5, 2, gl.UNSIGNED_BYTE, true); if (a.round) buf_(a.round, 6, 4, gl.UNSIGNED_INT, true);
    const eb = gl.createBuffer(); bufs.push(eb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint32Array.from(a.idx), gl.DYNAMIC_DRAW); gl.bindVertexArray(null); return { vao, bufs };
  }
  function load(id) {
    if (id === 'lining' && !cache.has(id)) cache.set(id, tiles.load(tilesOf(GARMENTS[id])).then(() => {
      const a = lining(human, arm), hem = new Uint8Array(human.nBody); /* what it hides: see wear() */ return { id, meta: { stance: human.meta.stance }, def: GARMENTS[id], n: a.n, base: a.pos, skinIdx: a.skinIdx, skinWgt: a.skinWgt, ring: a.ring, rGeo: a.rGeo, bindIdx: a.bindIdx, bindWgt: a.bindWgt, hidden: hem, idx: a.idx, ...drawn(a), count: a.idx.length, size: 1, fold: engine.flatFold ||= flat(gl), afterShape: (h, g) => onSkin(h, g, a.off) };
    }).catch(e => { cache.delete(id); throw e; }));
    if (!cache.has(id)) cache.set(id, (async () => {
      const m = index[id], folds = m.map && imageTexture(gl, base + m.map, { aniso: 8 }), [buf, fold] = await Promise.all([fetchBytes(base + id + '.bin'), folds || (engine.flatFold ||= flat(gl)), tiles.load(tilesOf(GARMENTS[id]))]).catch(e => { folds?.then(t => freeTex(gl, t), () => { }); throw e; }) /* it is tried again and again: without a part of it the folds must not stay behind */, a = unpack(m, buf), n = m.n; if (m.snug) return tight(id, m, a, fold); const bp = new Float32Array(n * 3), turn = a.posF && new Float32Array(n * 3), carry = a.posF && new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) { if (turn) turn[i] = (a.pos[i] - a.posF[i]) / 2; bp[i] = a.pos[i] - (turn ? turn[i] : 0) + m.centre[i % 3]; }   // two simulations, on a man's and on a woman's body: half way is the neutral figure
      const wg = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) wg[i] = a.bindWgt[i] / 65535;
      if (carry) { const s = human.meta.bodySliders.indexOf('figure') * human.nBody * 3, d = human.a.bodyDelta; for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const w = wg[i * 4 + c], b = s + a.bindIdx[i * 4 + c] * 3; if (w) for (let k = 0; k < 3; k++) carry[i * 3 + k] += w * d[b + k]; } }   // how the skin below moves with the figure slider: already part of the two simulations
      const carryM = carry?.slice(); if (carry) (human.meta.bodyMix || []).forEach((q, s) => { if (!m.mixed?.includes(q.name)) return; const { mixIdx: I, mixDelta: d } = human.a, z = new Float32Array(human.nBody); for (let i = 0; i < I.length; i++) z[I[i]] = d[s * I.length + i]; for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) carryM[i * 3 + 2] += wg[i * 4 + c] * z[a.bindIdx[i * 4 + c]]; });   // and on the man's side so is the chest every man has (tools/bodymix.py), if the one it was draped on had it
      const { vao, bufs } = drawn(a);
      const hid = new Uint8Array(human.nBody); for (let i = 0; i < hid.length; i++) hid[i] = a.hidden[i >> 3] >> (i & 7) & 1; if (GARMENTS[id].kind === 'bottom') close(hid, human.a.ring);
      return { id, meta: m, def: GARMENTS[id], n, base: bp, turn, carry, carryM, skinIdx: a.skinIdx, skinWgt: a.skinWgt, ring: a.ring, rGeo: a.rGeo, bindIdx: a.bindIdx, bindWgt: wg, gap: a.gap, rim: GARMENTS[id].sleeveless && rim(a, n), hidden: hid, idx: a.idx, vao, bufs, count: a.idx.length, size: m.size, fold, afterShape: fit, bends: m.bend && (() => lies(`${base}${id}_bend.bin`, m)) /* how it lies at bent legs, asked for by src/core/bend.js when it is needed */ };
    })().catch(e => { cache.delete(id); throw e; })); return cache.get(id);
  }
  /** One that lies on the skin (tools/bake_snug.py): src/cloth/snug.js puts it there. */
  async function tight(id, m, a, fold) {
    const { snug, lay, slip } = await import('./cloth/snug.js'), hid = new Uint8Array(human.nBody); for (let i = 0; i < hid.length; i++) hid[i] = a.hidden[i >> 3] >> (i & 7) & 1; if (GARMENTS[id].kind === 'bottom') close(hid, human.a.ring);
    const { round, ...o } = snug(a, m, human); return { id, meta: m, def: GARMENTS[id], n: m.n, ...o, ring: a.ring, rGeo: a.rGeo, bindIdx: a.bindIdx, hidden: hid, idx: a.idx, round, rTan: a.rTan, rAng: a.rAng, ...drawn({ ...a, round }), count: a.idx.length, size: m.size, fold, slip: GARMENTS[id].sleeveless && slip, afterShape: (h, g) => lay(h, g, bodyNormals(h), g.def.kind === 'top' && worn.find(e => e.def.kind === 'bottom' && !e.def.snug)) };
  }
  /** The file of tools/bake_folds.py: length of the description, description, numbers. Which points take part is a bit for each; bend.js wants their numbers. A file that the browser still holds from before an update is fetched again. */
  async function lies(url, m) {
    const read = b => { const k = new Uint32Array(b, 0, 1)[0], meta = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, k))), d = new Uint8Array(b, 4 + k), who = meta.lists.map(a => { const o = []; for (let i = 0; i < meta.n; i++) if (d[a + (i >> 3)] >> (i & 7) & 1) o.push(i); return o; }), at = []; let s = 0; for (const o of who) { at.push(s); s += o.length * 2; } const buf = new Uint8Array(s + d.length); new Uint16Array(buf.buffer, 0, s / 2).set(who.flat()); buf.set(d, s); for (const L of meta.layers) { L.n = who[L.list].length; L.at = at[L.list]; L.d += s; } return { meta, buf: buf.buffer }; }, fits = f => f.meta.n === m.n && f.meta.stance === m.stance; let f = read(await fetchBytes(url));
    if (!fits(f)) { f = read(await (await fetch(url, { cache: 'reload' })).arrayBuffer()); if (!fits(f)) throw new Error('made for another version of this garment'); } return f;
  }
  /** Which vertices lie on a finished edge. */
  const rim = (a, n) => { const o = new Uint8Array(n); a.rGeo.forEach((g, i) => { if (a.rInfo[i * 2 + 1] === 3 && Math.abs(a.rSeam[i * 2]) < .002) o[g] = 1; }); return o; };
  /** Frees what has not been worn for longest, except the last few pieces. */
  function tidy() {
    for (const { id } of worn) { const p = cache.get(id); cache.delete(id); if (p) cache.set(id, p); } const off = [...cache.keys()].filter(id => !worn.some(g => g.id === id));
    for (const id of off.slice(0, -SPARE - !!lent)) { cache.get(id).then(g => { gl.deleteVertexArray(g.vao); for (const b of g.bufs) gl.deleteBuffer(b); if (g.fold !== engine.flatFold) freeTex(gl, g.fold); g.bend?.free(); }, () => { }); cache.delete(id); }
  }
  let turns = 0;
  /** A top with trousers, or a dress with the shorts that belong under it. */
  const whole = L => { const at = k => L.find(g => g.def.kind === k), top = at('top'); return !!top && !!(top.def.dress ? at('under') : at('bottom')); };
  /** Puts on a set of garments, all at once. */
  async function wear(ids) {
    const key = ids.join(); if (key === wantKey) return job; wantKey = key; const turn = ++turns; /* only the latest change goes on: an earlier one for the same clothes may hold pieces that have been freed since */ return job = (async () => {
      const set = (await Promise.all(ids.map(id => load(id).catch(e => { console.warn(`clothes: ${id}: ${e.message}`); failed = performance.now(); return worn.find(g => g.def.kind === GARMENTS[id].kind); /* nobody undresses for clothes that did not arrive */ })))).filter(Boolean); if (whole(worn) && !whole(set) || lent && set.some(g => !ids.includes(g.id))) return; /* a dress without its shorts, its shorts without the dress, or only half of what is lent */ if (turn === turns && worn.length && set.length === worn.length && set.every((g, i) => g === worn[i])) return; if (cut()) await tiles.load([cut()]).catch(() => { }); if (set.some(g => g.def.knit)) await surface.warm(); if (turn !== turns) return job;
      while (engine.photo) await new Promise(r => setTimeout(r, 100)); if (turn !== turns) return job; /* never change clothes in the middle of a photo */ human.clearGeometry(); worn = set; const hid = new Uint8Array(human.nBody); for (const g of set) { g.off = human.addGeometry(g); const h = g.def.kind !== 'bottom' || g.def.snug ? g.hidden : long(g) ? legs(g.hidden, bare() ? .27 : .15) : between(g.hidden, g.base); for (let i = 0; i < hid.length; i++) hid[i] |= h[i]; }
      const dress = set.find(g => g.def.dress), shod = set.find(g => g.def.kind === 'shoes'); if (dress) for (let i = human.nHead; i < hid.length; i++) { const y = human.template[i * 3 + 1]; if (y < HEM + .012) hid[i] = shod ? shod.hidden[i] : 0; else if (y < 1 && !arm(i)) hid[i] = 1; }   // one looks in under the skirt: there are legs, and above them the shorts that go with it
      masks = set.length ? open(hid, set.find(g => g.def.kind === 'top'), set.find(g => g.def.kind === 'bottom')) : [null, null]; motion.wear(set.find(g => g.def.kind === 'top'), set.find(g => g.def.kind === 'bottom')); cover(true); tint(true); tidy(); engine.reset = true;
    })().catch(e => { failed = performance.now(); console.warn('clothes: ' + e.message); });
  }
  /** Hides the skin under the clothes, and the trousers under the top; less of both at the edges while the top moves. One that could move but follows the skeleton at the moment (just put on, or after a jump) is covered like one that never does: with arms held forwards the skin of the shoulders would come through it. */
  function cover(force) { const m = +(!self.still && motion.on); if (!force && m === loose) return; loose = m; self.mask = masks[m]; human.setHidden(self.mask); trim(worn); }
  const arm = (i, I = human.a.skinIdx, W = human.a.skinWgt) => { let w = 0; for (let k = i * 4; k < i * 4 + 4; k++) if (human.isArm[I[k]]) w += W[k]; return w > 127; };
  /** What trousers hide once legs move: all skin from the thighs to the belt, also the few points between the legs that no cloth lies on (they would hang out of a long stride), but none lower than `from`, because the hem rises when a knee bends (shoes hide it there; bare legs are drawn further up, see tuck()) */
  function legs(hid, from) { const { skinIdx: I, skinWgt: V } = human.a, T = human.template; return hid.map((h, i) => { const y = T[i * 3 + 1]; if (y < from) return 0; if (h || y < .45 || y > .95 || i < human.nHead) return h; let w = 0; for (let k = i * 4; k < i * 4 + 4; k++) if (human.isArm[I[k]]) w += V[k]; return +(w < 80); }); }
  /** Shorts: between the thighs the skin goes too, down to the hem. In a stride one leg pushes through the cloth of the other there. */
  function between(hid, b) { let hem = 9; for (let i = 1; i < b.length; i += 3) hem = Math.min(hem, b[i]); const T = human.template; return hid.map((h, i) => +(h || i >= human.nHead && Math.abs(T[i * 3]) < .055 && T[i * 3 + 1] > hem && T[i * 3 + 1] < .9)); }
  /** The two masks of hidden skin. For a top that only follows the skeleton: also the armpits down to the sleeve, where skin would come through when the arms go up; on the side towards the trunk nearly down to its edge, or it shows when they swing. For one that moves: skin under the edges of sleeves and hem stays, a few centimetres deep, more on the arms, because it uncovers them. Not round the neck, and single gaps in the armpit are closed. Without a top nothing moves, and the skin stays hidden as far as the waistband covers it: a raised thigh would push it through. Nor in shoes, nor under the trousers: the thighs would come through the inner seam of shorts. */
  function open(hid, top, low) {
    if (!top || top.def.snug) return [hid, hid];
    const R = human.a.ring, seen = new Uint8Array(hid.length), deep = i => low?.hidden[i] || top.def.dress ? 0 : arm(i) ? 9 : human.template[i * 3 + 1] < 1.38 && human.template[i * 3 + 1] > .3 ? 4 : 0; let edge = [];
    for (let i = human.nHead; i < hid.length; i++) if (!hid[i] && !seen[i]) { const L = [i]; seen[i] = 1; for (let q = 0; q < L.length; q++) for (let k = 0; k < 8; k++) { const j = R[L[q] * 8 + k]; if (j >= human.nHead && !hid[j] && !seen[j]) { seen[j] = 1; L.push(j); } } if (L.length > 300) edge.push(...L); else if (Math.abs(human.template[i * 3]) > .1) for (const j of L) hid[j] = 1; }
    const o = hid.slice(); for (let r = 0; r < 9; r++) { const next = []; for (const i of edge) for (let k = 0; k < 8; k++) { const j = R[i * 8 + k]; if (o[j] && r < deep(j)) { o[j] = 0; next.push(j); } } edge = next; }
    if (top.def.sleeveless) {   // one looks in at the edges round arms, neck and back: 4.5 cm of skin stay under them, below the armpit less, or it comes through when the trunk bends. The cloth lies on it there and moves with it
      const L = [], P = human.template, b = top.base; top.rim.forEach((v, i) => { if (v && b[i * 3 + 1] > 1.05) L.push(i * 3); }); for (let i = human.nHead; i < hid.length; i++) if (hid[i] && P[i * 3 + 1] > 1.04) for (const j of L) if ((P[i * 3] - b[j]) ** 2 + (P[i * 3 + 1] - b[j + 1]) ** 2 + (P[i * 3 + 2] - b[j + 2]) ** 2 < (Math.abs(P[i * 3]) > .12 && P[i * 3 + 1] < 1.26 ? .009 : .045) ** 2) { hid[i] = o[i] = 0; break; }
    } else { let cuff = 9; for (let i = 0; i < top.n; i++) if (arm(i, top.skinIdx, top.skinWgt)) cuff = Math.min(cuff, top.base[i * 3 + 1]); cuff = Math.max(cuff + .055, 1.2); const T = human.templateJoints, a = human.jointIndex.left_arm * 3, b = human.jointIndex.left_elbow * 3; for (let i = human.nHead; i < hid.length; i++) { const x = Math.abs(human.template[i * 3]), y = human.template[i * 3 + 1], inner = x < T[a] + (y - T[a + 1]) / (T[b + 1] - T[a + 1]) * (T[b] - T[a]) + .004; if (x > .12 && y > (inner ? cuff - .035 : cuff)) hid[i] = 1; } } return [hid, o];
  }
  /** Leaves out triangles that another garment covers completely: trousers under a top, shoes inside the trouser legs. */
  function trim(set) {
    const top = set.find(g => g.def.kind === 'top'), low = set.find(g => g.def.kind === 'bottom');
    const cut = (g, keep) => { const q = g.idx, o = new Uint32Array(q.length); let n = 0; for (let i = 0; i < q.length; i += 3) if (keep(g.rGeo[q[i]]) || keep(g.rGeo[q[i + 1]]) || keep(g.rGeo[q[i + 2]])) { o[n++] = q[i]; o[n++] = q[i + 1]; o[n++] = q[i + 2]; } gl.bindVertexArray(g.vao); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, o); gl.bindVertexArray(null); g.count = n; g.shown = o; };
    for (const g of set) if (g.def.kind === 'bottom') { const lim = !top ? 9 : top.def.snug ? top.meta.hem + .025 : !loose ? top.meta.hem + .09 : top.meta.hem > .9 ? 1.1 : Math.min(top.meta.hem + .16, 1.01); /* a top that moves shows more of them; belt and button would push through the long ones */ cut(g, v => g.base[v * 3 + 1] < lim); }
      else if (g.def.kind === 'shoes') {
        const hem = low && hemLine(low), b = g.base; cut(g, v => { if (!hem) return true; const x = b[v * 3], s = x < 0 ? 0 : 1, h = hem[s], q = (Math.atan2(b[v * 3 + 2] - h.z, x - h.x) / 6.28319 + 1) * 24, i = Math.floor(q), t = q - i; return b[v * 3 + 1] < h.y[i % 24] * (1 - t) + h.y[(i + 1) % 24] * t + .16; });   /* the hem rises by 8 cm when the leg bends, and tilts */
      }
  }
  /** Height of the lower trouser edge round each ankle, in 24 directions. */
  function hemLine(g) {
    return g.hem ||= [-1, 1].map(s => {
      const b = g.base, L = []; let x = 0, z = 0; for (let i = 0; i < g.n; i++) if (b[i * 3] * s > 0 && b[i * 3 + 1] < .17) { L.push(i); x += b[i * 3]; z += b[i * 3 + 2]; } x /= L.length || 1; z /= L.length || 1;
      const y = new Float32Array(24).fill(9); for (const i of L) { const k = Math.round((Math.atan2(b[i * 3 + 2] - z, b[i * 3] - x) / 6.28319 + 1) * 24) % 24; y[k] = Math.min(y[k], b[i * 3 + 1]); } return { x, z, y: y.map((v, k) => v < 9 ? v : Math.min(y[(k + 1) % 24], y[(k + 23) % 24])) };
    });
  }
  let tintKey = '', lends = 0, held = 0;   // held: clothes lent or taken back are on their way; until then what is worn keeps its color
  function tint(force) {
    const c = lent && !worn.some(g => g.def.snug) ? engine.params.clothes : want() /* they did not arrive: the own ones stay on, in their colors */, own = cut(c), have = own ? tiles.need(own) : 1, k = JSON.stringify(c) + have; if (!force && (k === tintKey || !have || held)) return; tintKey = k;   /* a fabric on its way: everything stays as it is until it has arrived; one that cannot be had: as made */
    for (const g of worn) {
      const main = hexLinear(toHex(g.def.kind === 'top' || g.def.kind === 'under' ? c.topColor : g.def.kind === 'bottom' ? c.bottomColor : c.shoeColor)); g.uCol = new Float32Array(SLOTS * 4); g.uMat = new Float32Array(SLOTS * 4); g.uMat2 = new Float32Array(SLOTS * 4);
      for (let i = 0; i < SLOTS; i++) { const s = g.def.slots[Math.min(i, g.def.slots.length - 1)], f = FAB[i === 0 && g.def.kind === 'top' && own && have > 0 ? c.fabric : s.fab || s], t = TILES[f.tile], to = s.to ? hexLinear(s.to) : [.8, .8, .8], col = s.color ? hexLinear(s.color) : s.mix ? main.map((v, k) => v * (s.dim || 1) * (1 - s.mix) + to[k] * s.mix) : main, weft = f.weft ? .12 + .5 * Math.sqrt(main[0] * .2126 + main[1] * .7152 + main[2] * .0722) : 0;   /* the undyed cross threads show less on dark denim */ g.uCol.set([...col.map(v => Math.min(.9, v * GAIN[f.tile])), f.sheen], i * 4); g.uMat.set([t[0], (f.scale || 1) / t[1], f.relief, f.rough], i * 4); g.uMat2.set([f.depth, f.yarn, f.wash, weft], i * 4); }
      const tm = g.def.threadMix, tc = tm && hexLinear(tm[1]), th = g.def.thread ? hexLinear(g.def.thread) : tm ? main.map((v, k) => v + (tc[k] - v) * tm[0]) : main.map(v => v * 1.08 + .01); g.uThread = [...th, g.def.stitch ?? .5];
    }
  }

  /** Runs inside human.shape(): carries the garment along with the body as one soft sheet and keeps it off the skin.
   *  Everything passes through two sets of control points (6 cm and 3 cm apart in reach), so the cloth moves smoothly and both faces of a hem move alike. */
  function fit(h, g) {
    const { rest } = h, n = g.n, o = g.off * 3, B = g.bindIdx, W = g.bindWgt, b0 = g.now ||= g.base.slice(), A = g.ctl ||= [controls(g, .06), controls(g, .03)], D = g._d ||= new Float32Array(n * 3), E = g._e ||= new Float32Array(n * 3), M = g._m ||= new Float32Array(n * 3), P = g._p ||= new Float32Array(n);
    const fig = g.turn ? Math.min(1, Math.max(-1, h.sliders.body.figure || 0)) : 0; if (g.turn && g.fig !== fig) { g.fig = fig; for (let i = 0; i < n * 3; i++) b0[i] = g.base[i] + fig * g.turn[i]; }
    const carry = fig > 0 ? g.carryM : g.carry; let moved = 0; for (let i = 0; i < n * 3; i++) { D[i] = rest[o + i] - g.base[i] - (fig && fig * carry[i]); moved = Math.max(moved, Math.abs(D[i])); } if (moved < 1e-5 && !g.def.sleeveless) { for (let i = 0; i < n * 3; i++) rest[o + i] = b0[i]; if (g.def.kind === 'shoes') sock(h, g); return; }
    if (g.def.kind === 'shoes') { shoes(h, g, D, E); sock(h, g); return; }
    const on = smooth(0, .012, moved);   // on the body it was draped on a garment is drawn as it is; what follows sets in with the first centimetre of difference, or the first touch of a slider would make the cloth jump
    const top = g.def.kind === 'top', chest = top && fig > 0; if (chest) average(A[1], D, M);
    average(A[0], D, E); average(A[0], E, D); average(A[1], D, E); average(A[1], E, D);
    if (chest) {   // what lies on a man's chest follows it closely: evened out over 6 cm it would stand off again at the fullest part
      average(A[1], M, E); for (let i = 0; i < n; i++) { const q = i * 3, y = g.base[q + 1], w = fig * smooth(1.14, 1.22, y) * (1 - smooth(1.34, 1.4, y)) * smooth(0, .06, g.base[q + 2]) * (1 - smooth(.006, .014, g.gap[i])); for (let k = q; w && k < q + 3; k++) D[k] += w * (E[k] - D[k]); }
    }
    if (top && !g.def.tight) { E.fill(0); hang(h, g, b0, D, E); average(A[1], E, M); for (let i = 0; i < n * 3; i++) D[i] += on * M[i]; }
    const strap = y => g.def.tight ? smooth(1.39, 1.45, y) : 0;   // the narrow strap of a halter goes with the skin right under it: evened out over 6 cm it would stand off the neck like a collar
    if (g.def.tight) for (let i = 0; i < n; i++) { const w = strap(g.base[i * 3 + 1]); for (let k = i * 3; w && k < i * 3 + 3; k++) D[k] += w * (rest[o + k] - g.base[k] - (fig && fig * carry[k]) - D[k]); }
    const N = bodyNormals(h);
    for (let i = 0; i < n; i++) { let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { const v = B[i * 4 + k] * 3, w = W[i * 4 + k]; x += w * N[v]; y += w * N[v + 1]; z += w * N[v + 2]; } const l = Math.hypot(x, y, z) || 1, q = i * 3; E[q] = x / l; E[q + 1] = y / l; E[q + 2] = z / l; }
    average(A[0], E, M); for (let i = 0; i < n * 3; i += 3) { const l = Math.max(.6, Math.hypot(M[i], M[i + 1], M[i + 2])); M[i] /= l; M[i + 1] /= l; M[i + 2] /= l; }   // short where opposite sides meet, e.g. between the legs
    const cap = top ? .015 : .006;
    for (const c of [A[0], A[1], A[1]]) {   // how far each point has to move out, spread as the largest need nearby
      let any = false; for (let i = 0; i < n; i++) {
        const q = i * 3; let x = b0[q] + D[q], y = b0[q + 1] + D[q + 1], z = b0[q + 2] + D[q + 2]; for (let k = 0; k < 3; k++) { const v = B[i * 4 + k] * 3, w = W[i * 4 + k]; x -= w * rest[v]; y -= w * rest[v + 1]; z -= w * rest[v + 2]; }
        const lim = b0[q + 1] < 1.06 ? cap : g.hidden[B[i * 4]] ? .002 : .006, need = (g.def.tight ? .007 - .0045 * strap(b0[q + 1]) : Math.min(g.gap[i], lim)) - (x * E[q] + y * E[q + 1] + z * E[q + 2]), al = E[q] * M[q] + E[q + 1] * M[q + 1] + E[q + 2] * M[q + 2]; P[i] = need > 0 && al > .3 ? Math.min(.03, need / Math.max(.6, al)) * on * (fig > 0 ? 1 - fig * (1 - smooth(.3, .6, al)) : 1) : 0;   /* in the armpit and between the legs there is no outwards; on men this fades in, so that nothing jumps when a slider passes it */ if (need > 2e-4) any = true;
      }
      if (!any) break; spread(c, P); spread(A[1], P, true); for (let i = 0; i < n; i++) { const p = P[i], q = i * 3; D[q] += M[q] * p; D[q + 1] += M[q + 1] * p; D[q + 2] += M[q + 2] * p; }
    }
    if (g.def.sleeveless) lie(h, g, b0, D, E);
    for (let i = 0; i < n * 3; i++) rest[o + i] = b0[i] + D[i];
  }
  /** Without sleeves the edges round arms, neck and back are seen from the side: they are elastic and lie on the skin instead of standing off it, and the cloth goes over into them within a few centimetres. E: which way is out. */
  function lie(h, g, b0, D, E) {
    const { rest, template: T } = h, n = g.n, B = g.bindIdx, W = g.bindWgt, b = g.base, { near, thick, L, N, off, to, by, skin } = g.edge ||= (() => {   // near: 1 at an edge, 0 further in; the hem at the bottom hangs free. thick: a hem is folded over, its inner side lies closer
      const L = [], near = new Float32Array(n), thick = new Float32Array(n), R = g.ring, [r0, r1] = g.def.tight ? [.02, .075] : [.006, .05], off = new Uint32Array(n + 1), to = [], by = [], at = new Map(); g.rim.forEach((r, i) => { if (r && b[i * 3 + 1] > 1.08) { at.set(i, L.length); L.push(i); } });
      const N = L.map(i => [...new Set(R.subarray(i * 8, i * 8 + 8))].filter(j => j !== i && at.has(j)).map(j => at.get(j)));   // along the edge
      for (let i = 0; i < n; i++) {
        const q = i * 3, k0 = to.length; let d = r1 * r1, sum = 0; if (b[q + 1] > 1.) L.forEach((v, m) => { const j = v * 3, e = (b[q] - b[j]) ** 2 + (b[q + 1] - b[j + 1]) ** 2 + (b[q + 2] - b[j + 2]) ** 2; d = Math.min(d, e); if (e < 9e-4) { const u = v === i ? 1e9 : (1 - e / 9e-4) ** 2 / (e + 4e-6); sum += u; to.push(m); by.push(u); } }); d = Math.sqrt(d); near[i] = 1 - smooth(r0, r1, d); for (let k = k0; k < to.length; k++) by[k] *= (1 - smooth(.002, .03, d)) / sum; off[i + 1] = to.length;   // which part of the edge a vertex goes along with
        let s = 0; for (let k = 0, j = R[i * 8 + 7] * 3; k < 8; k++) { const l = R[i * 8 + k] * 3, u = [0, 1, 2].map(c => b[j + c] - b[q + c]), v = [0, 1, 2].map(c => b[l + c] - b[q + c]); s += (u[1] * v[2] - u[2] * v[1]) * E[q] + (u[2] * v[0] - u[0] * v[2]) * E[q + 1] + (u[0] * v[1] - u[1] * v[0]) * E[q + 2]; j = l; } thick[i] = s > 0 ? .0042 : .003;
      } const bare = []; for (let v = 0; v < h.nBody; v++) if (T[v * 3 + 1] > 1. && T[v * 3 + 1] < 1.6 && !arm(v)) bare.push(v);
      const skin = L.map(i => { const p = [0, 1, 2].map(k => { let s = 0; for (let c = 0; c < 3; c++) s += W[i * 4 + c] * T[B[i * 4 + c] * 3 + k]; return s; }); return bare.filter(v => (T[v * 3] - p[0]) ** 2 + (T[v * 3 + 1] - p[1]) ** 2 + (T[v * 3 + 2] - p[2]) ** 2 < .024 ** 2); });   // what an edge may touch on another body
      return { near, thick, L, N, off, to, by, skin };
    })();
    const w = g._w ||= new Float32Array(n); for (let i = 0; i < n; i++) w[i] = b[i * 3 + 2] > .02 && b[i * 3 + 1] < 1.27 ? smooth(.1, .3, -E[i * 3 + 1]) * (1 - smooth(.09, .12, Math.abs(b[i * 3]))) : 0; spread(g.ctl[1], w); spread(g.ctl[1], w, true);   // under the bust it runs straight on to the ribs
    for (let i = 0; i < n; i++) if (near[i]) { const q = i * 3; let d = 0; for (let k = 0; k < 3; k++) { let s = b0[q + k] + D[q + k]; for (let c = 0; c < 4; c++) s -= W[i * 4 + c] * rest[B[i * 4 + c] * 3 + k]; d += s * E[q + k]; } d = (thick[i] - d) * near[i] * (1 - w[i]); for (let k = q; k < q + 3; k++) D[k] += d * E[k]; }
    const P = L.flatMap(i => [0, 1, 2].map(k => b0[i * 3 + k] + D[i * 3 + k])), was = P.slice(), Q = P.slice(); for (let r = 0; r < 40; r++) { const h = r & 1 ? -.52 : .5; N.forEach((e, m) => { if (e.length > 1) for (let k = m * 3; k < m * 3 + 3; k++) { let s = 0; for (const j of e) s += P[j * 3 + k - m * 3]; Q[k] = P[k] + h * (s / e.length - P[k]); } }); P.splice(0, P.length, ...Q); }   // the small jags of the edge go; there and back again, so that it does not shrink
    const SN = bodyNormals(h);   // over a collarbone it would dip into the skin: out again. Skin that faces another way, as in the fold of an armpit, is not asked
    for (let r = 0; r < 3; r++) L.forEach((i, m) => {
      const p = m * 3, o = i * 3; let w = 0, d = 0, x = 0, y = 0, z = 0; for (const v of skin[m]) { const q = v * 3; if (SN[q] * E[o] + SN[q + 1] * E[o + 1] + SN[q + 2] * E[o + 2] < .6) continue; const a = P[p] - rest[q], b = P[p + 1] - rest[q + 1], c = P[p + 2] - rest[q + 2], u = 1 / (a * a + b * b + c * c + 1e-6) ** 2; w += u; x += u * SN[q]; y += u * SN[q + 1]; z += u * SN[q + 2]; d += u * (a * SN[q] + b * SN[q + 1] + c * SN[q + 2]); }
      d = w ? Math.min(.002, .002 - d / w) : 0; if (d > 0) { d /= Math.hypot(x, y, z); P[p] += x * d; P[p + 1] += y * d; P[p + 2] += z * d; }
    });
    for (let i = 0; i < n; i++) for (let e = off[i]; e < off[i + 1]; e++) for (let k = 0; k < 3; k++) D[i * 3 + k] += by[e] * (P[to[e] * 3 + k] - was[to[e] * 3 + k]);
  }
  /** Cloth hangs: below a fuller bust or belly it falls instead of following the skin back in, and on a slimmer body it does not stand out below. Works on the distance from the middle of the body, by angle and height. */
  function hang(h, g, b0, D, E) {
    const { rest, template: P, nHead, nBody, a: A } = h, man = g.turn ? Math.min(1, Math.max(0, h.sliders.body.figure || 0)) : 0, SN = man && bodyNormals(h);
    const n = g.n, NA = 48, dy = .02, B = g.bindIdx, W = g.bindWgt, k = (g.def.cling ? .5 : .22) * dy;
    const H = g.hang ||= (() => {
      const aside = j => h.isArm[j] || j === h.jointIndex.right_shoulder;   // the right collarbone, but not the left, has always counted here, and every top was looked at that way
      let lo = 9, cz = 0, L = [], far = []; for (let i = 0; i < n; i++) { let a = 0; for (let k = 0; k < 4; k++) if (aside(g.skinIdx[i * 4 + k])) a += g.skinWgt[i * 4 + k]; if (a < 110 && g.base[i * 3 + 1] < 1.33) { L.push(i); far.push(1 - smooth(0, 100, a)); lo = Math.min(lo, g.base[i * 3 + 1]); cz += g.base[i * 3 + 2]; } }
      cz /= L.length; const NY = Math.ceil((1.33 - lo) / dy) + 1, c = new Uint16Array(L.length * 4), w = new Float32Array(L.length * 4), G = () => new Float32Array(NA * NY);
      L.forEach((i, m) => { const a = (Math.atan2(g.base[i * 3], g.base[i * 3 + 2] - cz) / (2 * Math.PI) + 1) % 1 * NA, y = (g.base[i * 3 + 1] - lo) / dy, a0 = Math.floor(a), y0 = Math.min(NY - 2, Math.floor(y)), u = a - a0, v = y - y0; for (let q = 0; q < 4; q++) { c[m * 4 + q] = (y0 + (q >> 1)) * NA + (a0 + (q & 1)) % NA; w[m * 4 + q] = (q & 1 ? u : 1 - u) * (q >> 1 ? v : 1 - v); } });
      const skin = []; for (let i = nHead; i < nBody; i++) { const y = P[i * 3 + 1]; let a = 0; for (let k = 0; k < 4; k++) if (aside(A.skinIdx[i * 4 + k])) a += A.skinWgt[i * 4 + k]; if (a < 25 && y > lo - .02 && y < 1.36) skin.push(i); }
      return { L, far, lo, cz, NY, c, w, skin, R0: G(), R: G(), F: G(), T: G(), S: G(), Y: G(), V: G(), r: new Float32Array(L.length) };
    })(), { L, far, lo, NY, c, w, skin, R0, R: R1, F, T, S, Y, V, r } = H;
    let mz = 0; for (const i of L) mz += D[i * 3 + 2]; mz = H.cz + mz / L.length;
    const grid = (G, f) => {   // mean over what falls in a cell; empty cells take the mean of their neighbours
      G.fill(0); S.fill(0); L.forEach((i, m) => { const v = f(i, m); for (let q = 0; q < 4; q++) { G[c[m * 4 + q]] += w[m * 4 + q] * v; S[c[m * 4 + q]] += w[m * 4 + q]; } }); for (let j = 0; j < G.length; j++) if (S[j] > 1e-3) G[j] /= S[j]; else S[j] = 0;
      for (let it = 0, left = true; left && it < 24; it++) { left = false; for (let y = 0; y < NY; y++) for (let a = 0; a < NA; a++) { const j = y * NA + a; if (S[j]) continue; let s = 0, e = 0; for (const o of [y * NA + (a + 1) % NA, y * NA + (a + NA - 1) % NA, y ? j - NA : j, y < NY - 1 ? j + NA : j]) if (S[o] > 0) { s += G[o]; e++; } if (e) { G[j] = s / e; S[j] = -1; } else left = true; } for (let j = 0; j < S.length; j++) if (S[j] < 0) S[j] = 1; }
    };
    grid(R0, i => Math.hypot(b0[i * 3], b0[i * 3 + 2] - H.cz)); grid(R1, (i, m) => r[m] = Math.hypot(b0[i * 3] + D[i * 3], b0[i * 3 + 2] + D[i * 3 + 2] - mz));
    const soft = T => { for (let y = 0; y < NY; y++) for (let a = 0; a < NA; a++) { const o = Math.max(0, y - 1) * NA, q = Math.min(NY - 1, y + 1) * NA, l = (a + NA - 1) % NA, e = (a + 1) % NA, m = y * NA; S[m + a] = (4 * T[m + a] + 2 * (T[m + l] + T[m + e] + T[o + a] + T[q + a]) + T[o + l] + T[o + e] + T[q + l] + T[q + e]) / 16; } T.set(S); }; for (let i = 0; i < 4; i++) { soft(R0); soft(R1); }   // folds are none of its business
    grid(F, i => { let x = 0, z = 0; for (let k = 0; k < 3; k++) { const v = B[i * 4 + k] * 3, u = W[i * 4 + k]; x += u * rest[v]; z += u * rest[v + 2]; } return Math.hypot(x, z - mz) + Math.min(.012, g.gap[i]); });
    grid(Y, i => b0[i * 3 + 1] + D[i * 3 + 1]); const low = worn.find(e => e.def.kind === 'bottom'), under = (i, off, up = 0, side = 0) => {
      const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2] - mz, a = (Math.atan2(x, z) / (2 * Math.PI) + 1) % 1 * NA, l = Math.hypot(x, z) + off, a0 = Math.floor(a);
      for (const p of [a0, a0 + 1]) { const q = p % NA; let j = 0; while (j < NY - 2 && Y[(j + 1) * NA + q] < y) j++; if (y < Y[q] - .02 || y > Y[(NY - 1) * NA + q]) continue; for (const o of [j * NA + q, (j + 1) * NA + q]) F[o] = Math.max(F[o], l + up * Math.min(.03, Math.max(-.03, Y[o] - y)) + side * (p - a)); }
    };
    for (const i of skin) {   // a man's cloth lies on the slope of his chest: its height is carried from the point of the skin to the point of the grid along that slope. Without that every slope stands off by a centimetre or two and ends in a point where a bust would have one
      if (!man) { under(i, .010); continue; } const k = i * 3, x = rest[k], z = rest[k + 2] - mz, l = Math.hypot(x, z) || 1, c = Math.max(.35, (SN[k] * x + SN[k + 2] * z) / l); under(i, .010 - .006 * man * smooth(1.08, 1.2, P[k + 1]), -man * SN[k + 1] / c, -man * (SN[k] * z - SN[k + 2] * x) / c * 2 * Math.PI / NA);
    }
    if (low?.off) for (let i = 0; i < low.n; i++) if (low.base[i * 3 + 1] > .8) under(low.off + i, .004 + .003 * man);   // the skin and the trousers themselves, where they are now
    for (let a = 0; a < NA; a++) {
      const at = y => y * NA + a, front = man * smooth(.1, .6, Math.cos(2 * Math.PI * a / NA)), lie = y => R1[at(y)] + front * smooth(1.14, 1.2, lo + y * dy) * Math.min(0, F[at(y)] - R1[at(y)]);   // a man's chest carries it: there it does not stand off
      const fall = y => k * (1 - .8 * man * smooth(1.02, 1.12, lo + y * dy)); T[at(NY - 1)] = lie(NY - 1);   // and from there it hangs straight down
      for (let y = NY - 2; y >= 0; y--) { const j = at(y), s = R0[j] - R0[j + NA], up = T[j + NA]; T[j] = Math.max(F[j], Math.min(up + Math.max(0, .5 * s) + .05 * dy, Math.max(up + Math.min(s, -fall(y)), lie(y)))); }
      for (let y = 0, u = 0; y < NY; y++) { const j = at(y); u = y ? Math.max(T[j], u - .35 * dy) : T[j]; if (T[j] < R1[j]) T[j] = Math.min(R1[j], u); }   // from the chest down to a belly it is one straight line
      if (front) {   // over a man's belly the front is taut: one line from the chest to where the belly stands out, without a ledge under the chest and without a corner at it
        const y0 = Math.max(1, Math.round((1 - lo) / dy)), up = [], rise = (i, j) => (T[at(j)] - T[at(i)]) / (j - i); for (let y = y0; lo + y * dy < 1.28; y++) { while (up.length > 1 && rise(up.at(-1), y) >= rise(up.at(-2), up.at(-1))) up.pop(); up.push(y); }
        for (let i = 1; i < up.length; i++) for (let p = up[i - 1], y = p + 1, m = rise(p, up[i]), t = T[at(p)]; y < up[i]; y++) T[at(y)] += front * (t + m * (y - p) - T[at(y)]);
        for (let n = 0; n < 3; n++) for (let y = y0, o = T[at(y - 1)]; y < NY - 1; y++) { const t = T[at(y)]; T[at(y)] += front * (o - 2 * t + T[at(y + 1)]) / 4; o = t; }
      }
    }
    for (let a = 0; a < NA; a++) for (let y = NY - 2, v = V[(NY - 1) * NA + a] = 0; y >= 0; y--) { const j = y * NA + a, l = Math.max(.01, Y[j + NA] - Y[j]); v += l * Math.hypot(1, (R0[j] - R0[j + NA]) / dy) - Math.hypot(l, T[j] - T[j + NA]); V[j] = .45 * Math.min(.03, Math.max(-.025, v)); }   // cloth does not stretch: what no longer runs over a belly hangs lower
    for (let j = 0; j < T.length; j++) T[j] -= R1[j];
    soft(T); for (let i = 0; i < 10; i++) soft(V);
    L.forEach((i, m) => {
      let d = 0, v = 0, f = 0; for (let q = 0; q < 4; q++) { const j = c[m * 4 + q]; d += w[m * 4 + q] * T[j]; v += w[m * 4 + q] * V[j]; f += w[m * 4 + q] * F[j]; }
      const q = i * 3; if (man) d += man * (1 - smooth(1.06, 1.14, g.base[q + 1])) * Math.max(0, f - r[m] - d);   /* a fold that dips in keeps clear of the waistband behind it, too */ const s = (1 - smooth(1.27, 1.33, g.base[q + 1])) * far[m], e = d * s / Math.max(.02, r[m]); E[q + 1] = -v * (1 - smooth(.92, 1.1, g.base[q + 1])); E[q] = (b0[q] + D[q]) * e; E[q + 2] = (b0[q + 2] + D[q + 2] - mz) * e;
    });
  }
  /** Lays the shorts under a dress on the skin they are cut from. */
  function onSkin(h, g, off) { const N = bodyNormals(h), { rest } = h, B = g.bindIdx, W = g.bindWgt; for (let i = 0; i < g.n; i++) { const p = B[i * 4] * 3, q = B[i * 4 + 1] * 3, u = W[i * 4], v = W[i * 4 + 1], n = [0, 1, 2].map(k => N[p + k] * u + N[q + k] * v), l = Math.hypot(...n) || 1; for (let k = 0; k < 3; k++) rest[(g.off + i) * 3 + k] = rest[p + k] * u + rest[q + k] * v + n[k] / l * off[i]; } }
  /** A shoe grows and moves as one piece with its foot; the sock follows the leg. */
  function shoes({ rest, template: T, nHead, nBody }, g, D, E) {
    const n = g.n, o = g.off * 3, b = g.base; average(g.ctl[1], D, E);
    for (const s of [1, -1]) {   // least squares: the turn, stretch and shift that best explain how the skin of this foot has moved
      const F = (g.feet ||= {})[s] ||= (() => { const L = []; for (let i = nHead; i < nBody; i++) if (T[i * 3 + 1] < .09 && T[i * 3] * s > 0) L.push(i); return { L, inv: inverse(L, T) }; })(), Y = new Float64Array(12), M = new Float64Array(12);
      for (const i of F.L) for (let k = 0; k < 3; k++) { const d = rest[i * 3 + k] - T[i * 3 + k]; for (let c = 0; c < 4; c++) Y[c * 3 + k] += d * (c < 3 ? T[i * 3 + c] : 1); } for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) for (let c = 0; c < 4; c++) M[r * 3 + k] += F.inv[r][c] * Y[c * 3 + k];
      for (let i = 0; i < n; i++) if (b[i * 3] * s > 0) { const q = i * 3, x = b[q], y = b[q + 1], z = b[q + 2], w = g.def.snug ? smooth(.006, .026, y) : smooth(.055, .10, y); /* thin leather goes with the skin under it */ for (let k = 0; k < 3; k++) rest[o + q + k] = b[q + k] + (M[k] * x + M[3 + k] * y + M[6 + k] * z + M[9 + k]) * (1 - w) + E[q + k] * w; }
    }
  }
  const long = g => g.long ??= g.base.some((y, i) => i % 3 === 1 && y < .2); /* trousers down to the shoe, not shorts */
  const bare = () => worn.some(g => g.def.kind === 'bottom' && long(g)) && !worn.some(g => g.def.kind === 'shoes');
  /** Bare legs inside trousers get narrower upwards from where only somebody who sits shows them: there they can be drawn without coming through the cloth, and nobody looks into an empty trouser leg. */
  human.tuck = ({ rest, template: T, nBody }) => {
    if (!bare()) return; const L = human._shins ||= [1, -1].map(s => { const o = []; for (let i = human.nHead; i < nBody; i++) if (T[i * 3] * s > 0 && T[i * 3 + 1] > .12 && T[i * 3 + 1] < .32) o.push(i); return o; });
    for (const l of L) { const m = [[0, 0, 0], [0, 0, 0]]; for (const i of l) { const y = T[i * 3 + 1], c = y < .17 ? m[0] : y > .25 && y < .3 ? m[1] : null; if (c) { c[0] += rest[i * 3]; c[1] += rest[i * 3 + 2]; c[2]++; } } for (const i of l) { const y = T[i * 3 + 1], t = (y - .145) / .13, w = BARE * smooth(.13, .22, y); for (const [k, c] of [[0, 0], [2, 1]]) { const a = m[0][c] / m[0][2], b = m[1][c] / m[1][2]; rest[i * 3 + k] += w * (a + (b - a) * t - rest[i * 3 + k]); } } }
  };
  /** In a trouser leg the sock is drawn in above the shoe: with the foot bent up it would come through the cloth. It also reaches higher, or its end would show below the hem of somebody who sits. */
  function sock({ rest }, g) {
    if (!worn.some(g => g.def.kind === 'bottom' && long(g))) return; const b = g.base, o = g.off * 3; for (const s of [1, -1]) {
      let x = 0, z = 0, m = 0; for (let i = 0; i < g.n; i++) if (b[i * 3] * s > 0 && b[i * 3 + 1] > .11) { x += rest[o + i * 3]; z += rest[o + i * 3 + 2]; m++; } x /= m || 1; z /= m || 1; for (let i = 0; i < g.n; i++) if (b[i * 3] * s > 0) { const q = o + i * 3, w = SOCK[0] * smooth(.09, .14, b[i * 3 + 1]); rest[q] += w * (x - rest[q]); rest[q + 1] += SOCK[1] * smooth(.12, .2, b[i * 3 + 1]); rest[q + 2] += w * (z - rest[q + 2]); }
    }
  }
  /** Inverse of the sums of products of (x, y, z, 1) over the listed points. */
  function inverse(L, T) {
    const A = Array.from({ length: 4 }, (_, r) => Float64Array.from({ length: 8 }, (_, c) => +(c === r + 4))); for (const i of L) { const v = [T[i * 3], T[i * 3 + 1], T[i * 3 + 2], 1]; for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) A[r][c] += v[r] * v[c]; }
    for (let p = 0; p < 4; p++) { let m = p; for (let r = p; r < 4; r++) if (Math.abs(A[r][p]) > Math.abs(A[m][p])) m = r; [A[p], A[m]] = [A[m], A[p]]; const k = 1 / A[p][p]; for (let c = 0; c < 8; c++) A[p][c] *= k; for (let r = 0; r < 4; r++) if (r !== p) { const f = A[r][p]; for (let c = 0; c < 8; c++) A[r][c] -= f * A[p][c]; } } return A.map(r => r.slice(4));
  }
  /** Control points of a garment with reach r (m) and, for every vertex, its six nearest with smooth weights. Sleeves and body never share one. */
  function controls(g, r) {
    const n = g.n, b = g.base, f = new Float32Array(n), H = new Map(), key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512, C = [], X = i => Math.floor(b[i] / r);
    for (let i = 0; i < n; i++) { let a = 0; for (let k = 0; k < 4; k++) a += human.arm(g.skinIdx[i * 4 + k]) * g.skinWgt[i * 4 + k]; f[i] = a / 255 * .14; }
    // cells of size r hold the control points found so far; `scan` lists those within r of vertex i, nearest seven first
    const id = new Uint16Array(64), ds = new Float32Array(64); let cnt = 0;
    const scan = (i, lim) => { cnt = 0; const px = b[i * 3], py = b[i * 3 + 1], pz = b[i * 3 + 2], pf = f[i], x = X(i * 3), y = X(i * 3 + 1), z = X(i * 3 + 2); for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (let w = -1; w < 2; w++) { const L = H.get(key(x + u, y + v, z + w)); if (L) for (let t = 0; t < L.length; t++) { const j = C[L[t]], q = (px - b[j * 3]) ** 2 + (py - b[j * 3 + 1]) ** 2 + (pz - b[j * 3 + 2]) ** 2 + (pf - f[j]) ** 2; if (q < lim * lim && cnt < 64) { let k = cnt++; const d = Math.sqrt(q); while (k && ds[k - 1] > d) { ds[k] = ds[k - 1]; id[k] = id[k - 1]; k--; } ds[k] = d; id[k] = L[t]; } } } };
    for (let i = 0; i < n; i++) { scan(i, r * .55); if (!cnt) { const k = key(X(i * 3), X(i * 3 + 1), X(i * 3 + 2)); let L = H.get(k); if (!L) H.set(k, L = []); L.push(C.length); C.push(i); } }
    const I = new Uint16Array(n * 6), W = new Float32Array(n * 6), S = new Float32Array(C.length);
    for (let i = 0; i < n; i++) { scan(i, r); const R = cnt > 6 ? ds[6] : r, m = Math.min(6, cnt); let s = 0; for (let k = 0; k < m; k++) s += W[i * 6 + k] = (1 - (ds[k] / R) ** 2) ** 2 + 1e-6; for (let k = 0; k < m; k++) { I[i * 6 + k] = id[k]; S[id[k]] += W[i * 6 + k] /= s; } }   // weights reach zero at the seventh, so nothing jumps
    // U: the same weights bent so that a stretch or a turn comes back exactly, or a slimmer body would leave dents between the control points
    const m = C.length, V = new Float32Array(m * 3), G = new Float32Array(m * 3), U = W.slice(); for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) for (let c = 0; c < 3; c++) G[I[i * 6 + k] * 3 + c] += W[i * 6 + k] * b[i * 3 + c] / S[I[i * 6 + k]];
    for (let i = 0; i < n; i++) {
      const d = []; let x = 0, y = 0, z = 0, xx = .02, yy = .02, zz = .02, xy = 0, xz = 0, yz = 0;
      for (let k = 0; k < 6; k++) { const w = W[i * 6 + k], c = I[i * 6 + k] * 3, u = (G[c] - b[i * 3]) / r, v = (G[c + 1] - b[i * 3 + 1]) / r, t = (G[c + 2] - b[i * 3 + 2]) / r; d.push(u, v, t); x += w * u; y += w * v; z += w * t; xx += w * u * u; yy += w * v * v; zz += w * t * t; xy += w * u * v; xz += w * u * t; yz += w * v * t; }
      const p = yy * zz - yz * yz, q = xz * yz - xy * zz, s = xy * yz - xz * yy, e = xx * zz - xz * xz, h = xy * xz - xx * yz, l = xx * yy - xy * xy, D = xx * p + xy * q + xz * s, X = (p * x + q * y + s * z) / D, Y = (q * x + e * y + h * z) / D, Z = (s * x + h * y + l * z) / D, a = 1 / Math.max(.3, 1 - x * X - y * Y - z * Z);
      let sum = 0; for (let k = 0; k < 6; k++) sum += U[i * 6 + k] = W[i * 6 + k] * a * (1 - X * d[k * 3] - Y * d[k * 3 + 1] - Z * d[k * 3 + 2]); for (let k = 0; k < 6; k++) U[i * 6 + k] /= sum;
    }
    return { n, m, I, W, U, S, V };
  }
  function average({ n, m, I, W, U, S, V }, a, o) { // to the control points and back
    V.fill(0); for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) { const w = W[i * 6 + k]; if (!w) break; const c = I[i * 6 + k] * 3; V[c] += w * a[i * 3]; V[c + 1] += w * a[i * 3 + 1]; V[c + 2] += w * a[i * 3 + 2]; } for (let c = 0; c < m; c++) { const s = 1 / (S[c] || 1); V[c * 3] *= s; V[c * 3 + 1] *= s; V[c * 3 + 2] *= s; }
    for (let i = 0; i < n; i++) { let x = 0, y = 0, z = 0; for (let k = 0; k < 6; k++) { const w = U[i * 6 + k]; if (!w) break; const c = I[i * 6 + k] * 3; x += w * V[c]; y += w * V[c + 1]; z += w * V[c + 2]; } o[i * 3] = x; o[i * 3 + 1] = y; o[i * 3 + 2] = z; }
  }
  function spread({ n, m, I, W, S, V }, p, mean) { // largest value nearby, or the average
    V.fill(0, 0, m); if (mean) { for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) V[I[i * 6 + k]] += W[i * 6 + k] * p[i]; for (let c = 0; c < m; c++) V[c] /= S[c] || 1; } else for (let i = 0; i < n; i++) if (p[i] > 0) for (let k = 0; k < 6; k++) { const w = W[i * 6 + k]; if (w < .04) break; V[I[i * 6 + k]] = Math.max(V[I[i * 6 + k]], p[i]); } for (let i = 0; i < n; i++) { let x = 0; for (let k = 0; k < 6; k++) x += W[i * 6 + k] * V[I[i * 6 + k]]; p[i] = x; }
  }
  let nbVer = -1, nb; function bodyNormals(h) { // rest-pose normals of the body for the current shape; once per shape() call
    if (nbVer === (h.shapeVersion | 0) && nb) return nb; nbVer = h.shapeVersion | 0; const n = h.nBody, R = h.a.ring, P = h.rest; nb ||= new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const o = i * 3, p0 = P[o], p1 = P[o + 1], p2 = P[o + 2]; let x = 0, y = 0, z = 0, j = R[i * 8 + 7] * 3, a0 = P[j] - p0, a1 = P[j + 1] - p1, a2 = P[j + 2] - p2; for (let k = 0; k < 8; k++) { j = R[i * 8 + k] * 3; const b0 = P[j] - p0, b1 = P[j + 1] - p1, b2 = P[j + 2] - p2; x += a1 * b2 - a2 * b1; y += a2 * b0 - a0 * b2; z += a0 * b1 - a1 * b0; a0 = b0; a1 = b1; a2 = b2; } const l = Math.hypot(x, y, z) || 1; nb[o] = x / l; nb[o + 1] = y / l; nb[o + 2] = z / l; } return nb;
  }

  const wanted = () => { const c = want(); const top = pick('top', c.top); return [GARMENTS[top]?.dress ? 'lining' : pick('bottom', c.bottom), top, pick('shoes', c.shoes)].filter(Boolean); };
  const self = {
    garments: GARMENTS, colors: COLORS, get worn() { return worn; }, wear, fit, cover, /** Set while a 3D file is made: skin is hidden as under a top that cannot move. */ still: false, busy: () => cut() && !tiles.need(cut()) ? Promise.all([job, tiles.load([cut()]).catch(() => { })]) : job,
    /** Colours from people files may be preset names; the menu compares hex values. */
    normalise() { const c = engine.params.clothes; for (const k of ['topColor', 'bottomColor', 'shoeColor']) { const h = toHex(c[k]); if (h !== c[k]) c[k] = h; } },
    /** White clothes for sport on (true) or off again, over whatever the visitor has chosen: that stays as it is, and nothing of this is saved. Resolves when they are on, all at once as ever. */
    lend(on) { if (!!lent !== on) { lent = on && offered('tank') && offered('trunks') ? SPORT : null; const n = held = ++lends; wear(wanted()).finally(() => { if (n === held) { held = 0; tint(); } }); } return job; }, get lent() { return !!lent; },
    async setPerson(p) { local = p?.local === true; self.normalise(); await wear(wanted()); },
    update() { if (failed && performance.now() - failed > 6000) { failed = 0; wantKey = ''; } wear(wanted()); tint(); cover(); },   // after a failed download: another try now and then
  };
  const opt = kind => Object.keys(GARMENTS).filter(k => offered(k) && GARMENTS[k].kind === kind).map(k => ({ value: k, label: GARMENTS[k].label })), sw = o => Object.entries(o).map(([label, value]) => ({ value, label, swatch: value })), C = (group, key, label, type, options) => ({ tab: 'Clothes', group, key: 'clothes.' + key, label, type, options });
  const inDress = () => !!GARMENTS[pick('top', engine.params.clothes.top)]?.dress, apart = c => ({ ...c, when: () => !inDress() }); /* a dress is worn without trousers; those chosen before come back after it */
  self.controls = [{ ...C('Top', 'top', 'Top', 'choice', opt('top')), off: castOnly, white: { tank: COLORS.White } }, C('Top', 'topColor', 'Color', 'choice', sw(COLORS)), C('Top', 'topColor', 'Custom color', 'color'), C('Top', 'fabric', 'Fabric', 'choice', [{ value: 'auto', label: 'As made' }, ...Object.entries(FABRICS).map(([value, label]) => ({ value, label }))]), { ...apart(C('Top', 'moving', 'Moving cloth', 'toggle')), hint: 'Tops swing and fold with the body. Switches itself off on slow devices.', get: () => motion.asked && !motion.off, note: () => motion.asked ? { slow: 'Off for now: too slow on this device', broken: 'Off: did not work on this device' }[motion.off] : '', run: () => motion.retry() }];
  if (opt('bottom').length) self.controls.push(...[{ ...C('Trousers', 'bottom', 'Trousers', 'choice', opt('bottom')), white: { trunks: BOTTOM_COLORS.White } }, C('Trousers', 'bottomColor', 'Color', 'choice', sw(BOTTOM_COLORS)), C('Trousers', 'bottomColor', 'Custom color', 'color')].map(apart));
  if (opt('shoes').length) self.controls.push(C('Shoes', 'shoes', 'Shoes', 'choice', [...opt('shoes'), { value: 'none', label: 'None' }]), ...[C('Shoes', 'shoeColor', 'Color', 'choice', sw(SHOE_COLORS)), C('Shoes', 'shoeColor', 'Custom color', 'color')].map(c => ({ ...c, when: () => engine.params.clothes.shoes !== 'none' })));
  engine.addMaterial(surface); engine.addMaterial(createFuzz(engine, () => worn.filter(g => g.uCol && g.def.fuzz), tiles)); engine.addModule(self); self.normalise(); await wear(wanted()); return self;
}
/** Small openings in the skin that trousers hide are closed: a few points between the legs were left out when they were made, and came through when the legs went apart. hid: one byte per vertex of the body; ring: eight neighbours of each. */
function close(hid, ring) {
  const seen = new Uint8Array(hid.length); for (let i = 0; i < hid.length; i++) { if (hid[i] || seen[i]) continue; const part = [i]; seen[i] = 1; for (let k = 0; k < part.length; k++) for (let c = part[k] * 8; c < part[k] * 8 + 8; c++) { const j = ring[c]; if (j < hid.length && !hid[j] && !seen[j]) { seen[j] = 1; part.push(j); } } if (part.length < 40) for (const j of part) hid[j] = 1; }
}
function flat(gl) { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255])); const o = { tex: t, target: gl.TEXTURE_2D, w: 1, h: 1 }; sampling(gl, o, { filter: 'nearest' }); return o; }
/** All fabric tiles in one mipmapped array texture. Each is fetched when something first needs it: load(names) waits for them, need(name) says 1 there, 0 on its way, -1 not to be had (after some seconds it is asked for again). */
function loadTiles(engine) {
  const { gl } = engine, S = 512, n = Object.keys(TILES).length, tex = gl.createTexture(), o = { tex, target: gl.TEXTURE_2D_ARRAY, w: S, h: S }, jobs = new Map(), got = {}; let stale = true;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 10, gl.RGBA8, S, S, n);
  const fetchTile = async k => {
    const img = await picture(gl, await download(`${engine.base}tex/cloth_${k}.png`, r => r.blob()));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); plainPixels(gl); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, TILES[k][0], S, S, 1, gl.RGBA, gl.UNSIGNED_BYTE, img); img.close(); got[k] = 1; stale = true;
  };
  const one = k => { if (!jobs.has(k)) { got[k] = 0; jobs.set(k, fetchTile(k)); jobs.get(k).catch(() => { got[k] = -1; setTimeout(() => jobs.delete(k), 5000); }); } return jobs.get(k); }, mips = () => { if (stale) sampling(gl, o, { filter: 'mip', wrap: 'repeat', aniso: 8 }); stale = false; };
  o.load = names => Promise.all(names.map(one)).then(mips); o.need = k => { if (!jobs.has(k)) o.load([k]).catch(() => { }); if (got[k] > 0) mips(); return got[k]; }; return o;
}
