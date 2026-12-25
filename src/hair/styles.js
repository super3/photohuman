// Hair styles as plain numbers. Lengths in metres. groom.js turns one of these plus the user's sliders into strands.
// len: [top, sides, back]; flow: how it is combed; lift: angle away from the skin (radians); r / adv: curl radius and how much of the
// strand length moves forward (1 = straight, .3 = tight spring); coh: neighbours curl together; lock / tuft: big and small clumps {size, pull at the tip};
// ears: the style hides them (the photo matcher asks);
// vol: thickness of the layer hair builds up as it lies on the head; bend: distance over which a strand can turn; fall: how soon gravity wins.
export const SCALP = {
  bald: null,
  buzz: { name: 'Buzz cut', len: [.0075, .0045, .005], flow: 'whorl', lift: .75, r: 0, adv: 1, coh: 0, lock: [.01, 0], tuft: [.003, .05], frizz: .25, vol: .004, bend: .05, fall: 0, per: 190, K: 6, w: 88, taper: .3, fade: .5 },
  coils: { name: 'Short coils', len: [.019, .0145, .015], flow: 'radial', lift: .8, r: .00105, adv: .56, flat: .6, tilt: .9, coh: .12, lock: [.009, .1], tuft: [.0024, .1], frizz: .7, vol: .008, bend: .03, fall: 0, per: 145, K: 14, w: 70, taper: .3, fade: .45, crev: .4, mix: 0 },
  short: { name: 'Short, textured', len: [.05, .015, .017], crown: .034, snug: .7, flow: 'crop', lift: .8, r: .004, adv: .985, coh: .8, lock: [.013, .35], tuft: [.0045, .66], frizz: .3, vol: .012, bend: .022, fall: .1, per: 145, K: 10, w: 80, taper: .8, fade: .75, mess: .3 },
  sidepart: { name: 'Side part', len: [.095, .021, .021], crown: .05, snug: .75, sweep: 1.2, flow: 'part', part: .68, lift: .62, r: .006, adv: .985, coh: .9, lock: [.02, .3], tuft: [.006, .55], frizz: .22, vol: .0115, bend: .02, fall: .15, per: 145, K: 14, w: 80, taper: .7, fade: .85, mess: .14, back: .55, halo: .006 },
  slick: { name: 'Slicked back', len: [.12, .055, .032], crown: .075, snug: .6, flow: 'back', lift: .42, r: .008, adv: .99, coh: .95, lock: [.016, .3], tuft: [.0036, .4], frizz: .18, vol: .009, bend: .015, fall: .1, per: 145, K: 14, w: 76, taper: .6, fade: .55, mess: .09, mix: .04, halo: .008 },
  medium: { name: 'Medium, wavy', len: [.42, .36, .30], flow: 'part', part: .25, lift: .7, r: .0082, adv: .84, coh: .95, lock: [.026, .2], tuft: [.0042, .36], frizz: .17, vol: .024, bend: .027, fall: .9, per: 122, K: 28, w: 78, taper: .55, fade: 0, mess: .08, back: .28, wave: 1, mix: 0, hem: .085, crownv: .36, rise: .014, lean: .1, split: 14, frame: .45, layers: .06, halo: .004 },
  long: { name: 'Long, straight', len: [.60, .54, .48], flow: 'part', part: .05, lift: .5, r: .004, adv: .996, coh: .95, lock: [.026, .2], tuft: [.0045, .35], frizz: .07, vol: .013, bend: .028, fall: 1, per: 105, K: 24, w: 78, taper: .55, fade: 0, mess: .06, back: .3, spread: .096, hem: .3, crownv: .42, rise: .02, lean: .25, frame: .5, layers: .17, halo: .005 },
  longwavy: { name: 'Long, wavy', len: [.60, .54, .48], flow: 'part', part: .2, lift: .65, r: .0105, adv: .82, coh: .96, lock: [.024, .18], tuft: [.0045, .46], frizz: .09, vol: .021, bend: .03, fall: .95, per: 100, K: 32, w: 78, taper: .55, fade: 0, mess: .05, back: .28, crev: .9, wave: 1, hem: .27, crownv: .36, rise: .026, lean: .25, frame: .5, layers: .17, halo: .008 },
  bob: { name: 'Bob', len: [.3, .22, .19], flow: 'part', part: -.3, lift: .55, r: .004, adv: .996, coh: .95, lock: [.02, .22], tuft: [.0055, .42], frizz: .12, vol: .017, bend: .026, fall: 1, per: 115, K: 18, w: 78, taper: .85, fade: 0, mess: .05, back: .2, cut: .012, tuck: 1, crownv: .45, rise: .02, lean: .25, halo: .004 },
  curls: { name: 'Big curls', len: [.27, .25, .22], flow: 'part', part: .3, lift: 1.05, r: .0094, adv: .63, coh: .985, lock: [.026, .22], tuft: [.0145, .97], loose: .09, frizz: .1, vol: .03, bend: .03, fall: .8, per: 100, K: 32, w: 76, taper: .5, fade: .12, mess: .18, back: .12, crev: 1.6, soft: 1, halo: .012 },
  afro: { name: 'Afro', len: [.155, .14, .135], flow: 'radial', lift: 1.4, r: .0021, adv: .46, coh: .3, lock: [.021, .34], tuft: [.0065, .42], lump: .12, frizz: .95, vol: .05, bend: .08, fall: .04, per: 104, K: 32, w: 90, taper: .4, fade: .1, round: [.146, .156, .152, 1.634, .008], edge: .02, crev: 1.45 },
  // tied and plaited hair is grown by tied.js. tie: where it is gathered (degrees from the top of the head), gather: radius there, tail: metres after the tie, part: the side the tail falls to; knot: radius of a bun
  ponytail: { name: 'Ponytail', len: [.56, .56, .5], flow: 'tie', tie: 66, up: .1, part: .55, tail: .41, gather: .012, pack: 1, swell: 2.4, kT: 14, wave: .0035, waveLen: .13, adv: .99, r: .004, lock: [.02, .17], tuft: [.0036, .3], frizz: .16, vol: .014, mess: .3, per: 86, K: 32, w: 80, taper: .6, fade: 0, halo: .01, wisps: 1, stiff: .85 },
  bun: { name: 'Bun', len: [.5, .5, .45], flow: 'tie', tie: 39, up: .15, gather: .0115, pack: 1, knot: .028, turns: 2.4, twist: .5, kT: 10, adv: .99, r: .004, lock: [.02, .3], tuft: [.0036, .3], frizz: .2, vol: .012, mess: .6, per: 72, K: 40, w: 80, taper: .4, fade: 0, halo: .012, wisps: 1 },
  braids: { name: 'Braids', len: [.62, .58, .54], flow: 'part', plait: 84, width: .0105, pitch: 2.4, hairs: 22, gap: .0010, part: 0, lift: .55, r: .004, adv: .56, lock: [.02, 0], tuft: [.004, 0], frizz: .16, vol: .012, bend: .02, fall: 1, per: 34, K: 24, w: 400, taper: .5, fade: 0, back: .55, spread: .1, hem: .30, crownv: .8, rise: .02, lean: .3, frame: .2, layers: .03 },
  sidebob: { name: 'Short bob, swept', ears: 1, len: [.13, .118, .06], flow: 'part', part: .55, lift: .72, r: .0055, adv: .985, coh: .95, lock: [.018, .3], tuft: [.005, .46], frizz: .16, vol: .013, bend: .024, fall: .6, per: 132, K: 18, w: 76, taper: .85, fade: .8, mess: .1, back: .3, swoop: .7, cut: .045, nape: .02, layers: .03, tuck: .7, crownv: .95, rise: .018, lean: .1, halo: .006 },
  fringe: { name: 'Tousled fringe', len: [.062, .017, .015], crown: .04, snug: .75, flow: 'crop', brow: .25, swing: .45, ragged: .75, lift: 1, r: .005, adv: .985, coh: .9, lock: [.013, .5], tuft: [.0052, .78], frizz: .3, vol: .022, bend: .015, fall: .6, per: 165, K: 12, w: 80, taper: .85, fade: .75, mess: .75, even: 1, cover: 1.9 },
};
export const BEARD = {
  none: null,
  stubble: { name: 'Stubble', len: [.0014, .0011, .0012], area: 'full', lift: .5, r: 0, adv: 1, per: 95, K: 4, w: 74, coh: 0, tuft: [.003, 0], frizz: .1 },
  short: { name: 'Short beard', len: [.0165, .0095, .0095], area: 'full', lift: .6, r: .00125, adv: .66, flat: .7, per: 165, K: 12, w: 80, coh: .2, tuft: [.003, .16], frizz: .6 },
  full: { name: 'Full beard', len: [.044, .026, .019], area: 'full', lift: .6, r: .0034, adv: .9, per: 135, K: 16, w: 80, coh: .6, tuft: [.006, .5], frizz: .36 },
  goatee: { name: 'Goatee', len: [.017, .009, .0095], area: 'goatee', lift: .55, r: .0022, adv: .85, per: 150, K: 12, w: 82, coh: .3, tuft: [.004, .35], frizz: .4 },
  moustache: { name: 'Moustache', len: [.012, .010, .0165], area: 'moustache', lift: .4, r: .003, adv: .95, per: 160, K: 12, w: 82, coh: .5, tuft: [.004, .4], frizz: .3 },
};
/** Other names people may use for the same thing. */
export const ALIAS = { none: 'bald', shaved: 'bald', crop: 'short', textured: 'short', straight: 'long', wavy: 'medium', slickback: 'slick', slicked: 'slick', side: 'sidepart', 'side-part': 'sidepart', coily: 'coils', curly: 'curls', 'long-wavy': 'longwavy', longWavy: 'longwavy', longstraight: 'long', 'long-straight': 'long' };
export const scalpStyle = s => s in SCALP ? s : ALIAS[s] in SCALP ? ALIAS[s] : 'short';
export const beardStyle = s => s in BEARD ? s : { shaved: 'none', clean: 'none', mustache: 'moustache', long: 'full', trimmed: 'short' }[s] || 'none';

/** What each style looks like in plain numbers, for matching a photo: metres of hair at the middle settings. `reach` is how far the hair gets, `volume` how thick a layer it
 *  builds on the head, `curl` the radius of its curls (0 = straight), `coil` how much a curl shortens it (0 = not at all), `hem` how far below the chin long hair is cut. */
export function styleInfo() {
  const mm = v => Math.round(v * 1e4) / 1e4, one = ([id, s]) => { const a = s.adv ?? 1, c = a < .97 ? s.r : 0; return { id, name: s.name, reach: s.len.map(l => mm(l * a)), length: s.len.map(mm), curl: mm(c), coil: mm(1 - a), volume: mm(s.vol || Math.max(...s.len) * a * .6) }; };
  return { hair: [{ id: 'bald', name: 'Shaved', reach: [0, 0, 0], length: [0, 0, 0], curl: 0, coil: 0, volume: 0, order: ['crown', 'sides', 'back'] }, ...Object.entries(SCALP).filter(([, s]) => s).map(e => ({ ...one(e), parted: e[1].flow === 'part', part: e[1].part || 0, hem: e[1].hem ?? (e[1].cut != null ? -e[1].cut : null), order: ['crown', 'sides', 'back'] }))],
    beard: [{ id: 'none', name: 'None', reach: [0, 0, 0], length: [0, 0, 0], curl: 0, coil: 0, volume: 0, area: null, order: ['chin', 'cheeks', 'lip'] }, ...Object.entries(BEARD).filter(([, s]) => s).map(e => ({ ...one(e), area: e[1].area, order: ['chin', 'cheeks', 'lip'] }))] };
}
