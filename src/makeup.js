// Make-up: the settings, the ready-made looks and when the painted skin shader is used. Costs nothing while nobody wears any: src/materials/makeup.js is fetched and compiled when the tab opens or the first product goes on.
// Mascara is part of the lashes (src/hair/hair.js), everything else is laid on in the skin's shader.
const DEFAULTS = { makeup: {
  look: 'none', depth: 0, amount: 1, clean: 0, base: 0, shade: 0, conceal: 0, finish: 0, blush: 0, blushColor: '#cf6577', blushPlace: 'apples', contour: 0, contourPlace: 'cheeks', glow: 0,
  shadow: 0, shadowColor: '#9a7f6d', crease: 0, creaseColor: '#6a4433', height: .5, lower: 0, shimmer: 0, liner: 0, linerColor: '#14110f', wing: 0, linerLow: 0, soft: .1, mascara: 0, mascaraColor: 'black', brows: 0, browShade: 0,
  lips: 0, lipColor: '#b4505c', lipFinish: 'satin', lipLine: 0, lipEdge: 0, lipBlur: 0,
} };
/** What makes a visible difference by itself; everything else only shapes these. */
const ON = ['clean', 'base', 'conceal', 'finish', 'blush', 'contour', 'glow', 'shadow', 'crease', 'lower', 'liner', 'linerLow', 'brows', 'lips'];
const sw = o => Object.entries(o).map(([label, value]) => ({ value, label, swatch: value }));
const BLUSH = { Peach: '#e39070', Rose: '#cf6577', Pink: '#e0708f', Coral: '#de6b55', Berry: '#a23a5a', Brick: '#a8492f' };
const EYES = { Champagne: '#dcc3a0', Rose: '#c08a86', Taupe: '#9a7f6d', Gold: '#bd924c', Copper: '#a85c38', Bronze: '#8a5c3a', Brown: '#6a4433', Plum: '#5e3a4e', Smoke: '#45403f', Navy: '#2c3852', Olive: '#5a5a3c', Teal: '#2f5a5c' };
const LINER = { Black: '#14110f', Brown: '#3b251b', Grey: '#4a4a4e', Navy: '#1a2544', Plum: '#3b1c33', Green: '#1f3a2e' };
const LIPS = { 'Nude rose': '#b8736c', Peach: '#c97e68', Caramel: '#a5644c', Rose: '#b4505c', Pink: '#cb4f76', Coral: '#d4553f', Red: '#a50f1b', 'Deep red': '#780e1e', Berry: '#77213f', Plum: '#54213c', Cocoa: '#5f3428', 'Black cherry': '#3a1018' };
/** The looks. A colour with three values has one each for pale, medium and deep skin and is mixed for the skin at hand. */
const LOOKS = {
  none: { label: 'None' },
  bare: { label: 'Barely there', base: .3, conceal: .45, finish: .1, blush: .28, blushColor: ['#e08a7c', '#d0705c', '#b04a3c'], mascara: .35, brows: .25, lips: .4, lipColor: ['#c07a74', '#a25c50', '#6e3f37'] },
  day: { label: 'Everyday', base: .5, conceal: .6, finish: -.15, blush: .42, blushColor: ['#d86f7a', '#c9604f', '#a83e40'], blushPlace: 'cheekbones', contour: .22, shadow: .4, shadowColor: ['#b3907c', '#9a7258', '#8a5a40'], crease: .35, creaseColor: ['#86604c', '#6f4632', '#4a2a1e'], mascara: .65, brows: .4, lips: .6, lipColor: ['#b65e63', '#96473f', '#66302c'] },
  fresh: { label: 'Fresh glow', base: .3, conceal: .5, finish: .55, glow: .55, blush: .5, blushColor: ['#ea8068', '#dc6a4c', '#bc4632'], blushPlace: 'nose', shadow: .45, shadowColor: ['#e0bba4', '#cf9673', '#b5734c'], shimmer: .6, mascara: .5, brows: .3, lips: .5, lipColor: ['#cf6f66', '#b5523f', '#7e3830'], lipFinish: 'gloss' },
  red: { label: 'Red lips', base: .6, conceal: .6, finish: -.35, blush: .22, blushColor: ['#d0686c', '#c0584a', '#983838'], blushPlace: 'cheekbones', contour: .3, shadow: .3, shadowColor: ['#d2b498', '#b28a66', '#9a6a48'], crease: .3, creaseColor: ['#8a6852', '#704a36', '#482a1e'], liner: .42, wing: .45, soft: 0, mascara: .75, brows: .5, lips: .95, lipColor: ['#a80f1c', '#980c18', '#6c060f'], lipFinish: 'matte', lipLine: .35 },
  evening: { label: 'Evening', base: .65, conceal: .7, finish: -.2, glow: .55, blush: .4, blushColor: ['#c25a66', '#b04a48', '#8c3036'], blushPlace: 'lifted', contour: .45, contourPlace: 'jaw', shadow: .75, shadowColor: ['#8f6448', '#8a5836', '#8a5024'], shimmer: .55, crease: .7, creaseColor: ['#573222', '#472a1e', '#2a1610'], height: .6, lower: .5, liner: .55, wing: .3, soft: .45, linerLow: .4, mascara: 1, brows: .55, lips: .8, lipColor: ['#9a4550', '#84343e', '#541f2b'], lipLine: .4 },
};
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
/** One of three colours, or what lies between two of them, for a skin from 0 pale to 1 deep. */
export const fitted = (c, dark) => { if (!Array.isArray(c)) return c; const x = Math.max(0, Math.min(2, dark * 2.7 - .1)), i = Math.min(1, x | 0), a = rgb(c[i]), b = rgb(c[i + 1]); return hex(a.map((v, k) => v + (b[k] - v) * (x - i))); };

export async function create(engine) { engine.addDefaults(structuredClone(DEFAULTS)); return engine.addModule(new Makeup(engine)); }
class Makeup {
  constructor(engine) {
    this.engine = engine; this.on = false; this.fails = this.wait = this.n = 0; const T = 'Make-up', P = () => engine.params.makeup, r = (group, key, label, hint, when, min = 0, max = 1) => ({ tab: T, group, key: 'makeup.' + key, label, type: 'range', min, max, step: .01, hint, when }), pick = (group, key, label, list, when) => ({ tab: T, group, key: 'makeup.' + key, label, type: 'choice', options: Array.isArray(list) ? list : sw(list), when }), own = (group, key, label, when) => ({ tab: T, group, key: 'makeup.' + key, label, type: 'color', when });
    const shade = (group, key, hint, when) => ({ ...r(group, key, 'Shade', hint, when, -1, 1), ends: ['Lighter', 'Darker'] });
    const has = (...k) => () => k.some(n => P()[n] > 0);
    this.controls = [
      { tab: T, group: 'Looks', key: 'makeup.look', label: 'Looks', type: 'choice', cols: 2, options: Object.entries(LOOKS).map(([value, l]) => ({ value, label: l.label })), get: () => { const m = P(); return m.look === 'none' && (m.mascara > 0 || ON.some(k => k !== 'clean' && m[k])) ? '' : m.look; }, run: (e, v) => this.wear(v) }, r('Looks', 'amount', 'Strength', 'Fades the whole make-up', () => this.any()),
      r('Skin', 'base', 'Foundation', 'Evens the skin; pores and freckles stay'), shade('Skin', 'shade', 'Lighter or darker than the skin', has('base')), r('Skin', 'conceal', 'Concealer', 'Under the eyes and on red spots'), { ...r('Skin', 'finish', 'Powder or glow', '', null, -1, 1), ends: ['Matte', 'Dewy'] }, r('Skin', 'clean', 'Cleanser', 'Takes off make-up that is already in the photo. Lipstick close to a natural lip colour stays'),
      r('Cheeks', 'blush', 'Blush'), pick('Cheeks', 'blushColor', 'Blush colour', BLUSH, has('blush')), own('Cheeks', 'blushColor', 'Other colour', has('blush')), pick('Cheeks', 'blushPlace', 'Where the blush goes', [['apples', 'Apples'], ['cheekbones', 'Cheekbones'], ['lifted', 'Up to the temples'], ['nose', 'Across the nose']].map(([value, label]) => ({ value, label })), has('blush')), r('Cheeks', 'contour', 'Contour', 'Shade that shapes the face'), pick('Cheeks', 'contourPlace', 'Where the contour goes', [['cheeks', 'Cheeks'], ['jaw', 'Cheeks and jaw'], ['all', 'Cheeks, jaw and nose']].map(([value, label]) => ({ value, label })), has('contour')), r('Cheeks', 'glow', 'Highlighter', 'Shine on the cheekbones and the nose'),
      r('Eye shadow', 'shadow', 'On the lid'), pick('Eye shadow', 'shadowColor', 'Lid colour', EYES, has('shadow')), own('Eye shadow', 'shadowColor', 'Other colour', has('shadow')), r('Eye shadow', 'crease', 'In the crease', 'A second colour in the crease and at the outer corner'), pick('Eye shadow', 'creaseColor', 'Crease colour', EYES, has('crease')), own('Eye shadow', 'creaseColor', 'Other colour', has('crease')), r('Eye shadow', 'lower', 'Below the eye'), r('Eye shadow', 'height', 'How high', 'How far up it goes', has('shadow', 'crease')), r('Eye shadow', 'shimmer', 'Shimmer', '', has('shadow')),
      r('Eyeliner and mascara', 'liner', 'Eyeliner', 'From hair-thin to bold'), r('Eyeliner and mascara', 'wing', 'Wing', '', has('liner')), r('Eyeliner and mascara', 'linerLow', 'Below the eye'), pick('Eyeliner and mascara', 'linerColor', 'Liner colour', LINER, has('liner', 'linerLow')), own('Eyeliner and mascara', 'linerColor', 'Other colour', has('liner', 'linerLow')), r('Eyeliner and mascara', 'soft', 'Smudged', 'From a sharp line to a soft one', has('liner', 'linerLow')), r('Eyeliner and mascara', 'mascara', 'Mascara'), pick('Eyeliner and mascara', 'mascaraColor', 'Mascara colour', [['black', 'Black'], ['brown', 'Brown']].map(([value, label]) => ({ value, label })), has('mascara')),
      r('Brows', 'brows', 'Fill in', 'Colour between the hairs'), shade('Brows', 'browShade', 'Lighter or darker than the brows', has('brows')),
      r('Lipstick', 'lips', 'Lipstick', 'From a tint to full colour'), pick('Lipstick', 'lipColor', 'Lipstick colour', LIPS, has('lips')), own('Lipstick', 'lipColor', 'Other colour', has('lips')), pick('Lipstick', 'lipFinish', 'Finish', [['matte', 'Matte'], ['satin', 'Satin'], ['gloss', 'Gloss']].map(([value, label]) => ({ value, label })), has('lips')), r('Lipstick', 'lipLine', 'Lip liner', 'A deeper line along the edge', has('lips')), r('Lipstick', 'lipEdge', 'Smaller or fuller', 'Where the edge runs', has('lips'), -1, 1), r('Lipstick', 'lipBlur', 'Soft edge', '', has('lips')),
    ].map(c => { if (!c.when) delete c.when; if (!c.hint) delete c.hint; return c; });
  }
  any() { const m = this.engine.params.makeup; return ON.some(k => m[k]) || m.mascara > 0; }
  /** How deep the skin is, in steps, so that the colours of a look are mixed again only when it makes a difference. */
  deep() { const d = this.engine.skin?.depth?.(); return d >= 0 ? Math.round(d * 100) / 100 : .3; }
  /** Puts on one of the looks, in place of everything there was except the cleanser. */
  wear(name) { const m = this.engine.params.makeup, look = LOOKS[name] ? name : 'none', { label, ...L } = LOOKS[look], { clean } = m, depth = look === 'none' ? 0 : this.deep(); Object.assign(m, DEFAULTS.makeup, { clean, look, depth }); for (const k in L) m[k] = fitted(L[k], depth); if (look !== 'none') this.warm(true); }
  /** The colours of a look follow when the skin gets lighter or deeper; a colour picked by hand stays. */
  refit() { const m = this.engine.params.makeup, L = LOOKS[m.look]; if (!L || m.look === 'none') return; const to = this.deep(); if (to === m.depth) return; for (const k in L) if (Array.isArray(L[k]) && m[k] === fitted(L[k], m.depth)) m[k] = fitted(L[k], to); m.depth = to; }
  /** Starts loading and compiling; until that is done the skin is drawn without make-up. Without a connection it tries again by itself, with longer and longer pauses. asked: somebody is waiting for it, so try now and say so if it does not work. */
  warm(asked) { if (asked) { this.asked = true; this.wait = 0; } if (this.paint || this.broken || performance.now() < this.wait) return this.coming; return this.coming ||= this.load().finally(() => { this.coming = null; }); }
  async load() {
    let M; try { M = await (this.fails ? import(`./materials/makeup.js?again=${this.fails}`) /* some browsers remember that an address failed */ : import('./materials/makeup.js')); } catch (e) { console.warn('make-up: ' + e.message); this.wait = performance.now() + 1e3 * Math.min(60, 5 * 2 ** this.fails++); if (this.asked && this.engine.tell) { this.asked = false; this.engine.tell('Make-up could not be loaded. Check the connection and try again.'); } return; }
    try { this.paint = new M.Paint(this.engine); } catch (e) { this.give(e); }
  }
  /** This graphics chip cannot draw it. */
  give(e) { console.warn('make-up: ' + (e.stack || e)); this.paint = null; this.broken = true; this.engine.tell?.('Make-up cannot be shown on this device.'); }
  async ready() { this.sure = true; if (this._worn()) { await this.warm(); this.update(); } }
  _worn() { const m = this.engine.params.makeup; return !!this.engine.skin?.variant && !this.broken && m.amount > 0 && ON.some(k => m[k]); }
  update() {
    const S = this.engine.skin, m = this.engine.params.makeup; this.refit(); const on = this._worn(), n = on ? ON.filter(k => m[k]).length : 0; if (on && !this.paint) this.warm(n > this.n); this.n = n; let ok = on && !!this.paint;
    if (ok && !this.paint.done) try { ok = this.sure ? this.paint.compiled(true) : this.paint.compiled(); } catch (e) { this.give(e); ok = false; } this.sure = false; if (ok) this.paint.even();
    if (ok === this.on) return; this.on = ok; this.bare ||= S.material.prog.SHADE; S.material.prog.SHADE = ok ? this.paint.shade : this.bare; S.extra = ok ? P => this.paint.uniforms(P) : null;
  }
}
