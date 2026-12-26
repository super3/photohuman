// People made up on the spot (the Random button). Everything about them follows from their id, 'any-' and a number: the same id gives the same person after a reload, in the history and in copied settings.
// The skin comes from one of the cast, the shape lies between two of them and is then changed further; hair, eyes, build and clothes are drawn to go with that skin.
const SHADES = ['#2f3947', '#6e3a35', '#686c55', '#cfd6d9', '#d8c7a8', '#26282b', '#8a8f94', '#e9e6df', '#3d5a6c', '#b98a3e', '#7c5a6b', '#4d6b57'];
export const isRandom = id => /^any-[0-9a-z]{1,7}$/.test(id || '');
/** An id nobody has had yet, whose skin is not that of `last`, so that every press shows a clearly different person. */
export const newId = (cast, last) => { let id; do id = 'any-' + (Math.random() * 2 ** 32 >>> 0).toString(36); while (cast.length > 1 && draw(id, cast).from.id === last); return id; };
/** Even numbers in 0..1 that depend on the id alone. */
function dice(id) { let s = parseInt(id.slice(4), 36) >>> 0; return () => { s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; }; }
function draw(id, cast) {
  const r = dice(id); for (let i = 0; i < 4; i++) r(); const man = p => p.params.body.figure > 0, side = r() < .5, L = cast.filter(p => man(p) === side), M = L.length ? L : cast, from = M[r() * M.length | 0], rest = cast.filter(p => p !== from), like = rest.filter(p => man(p) === man(from)), N = like.length ? like : rest; // two women or two men: anything else looks neither the one nor the other
  return { r, from, with: N[r() * N.length | 0] || from, man: man(from) };
}
/** The entry of a random person, in the form assets/people/index.json has for the cast. names: {face, body}, the sliders there are. */
export function invent(id, cast, names) {
  const d = draw(id, cast), { r, from, man } = d, P = from.params, u = (a, b) => a + (b - a) * r(), one = L => L[r() * L.length | 0], n2 = v => Math.round(v * 100) / 100, some = p => r() < p;
  const g = s => { let x = 0; for (let i = 0; i < 6; i++) x += r(); return (x - 3) / .707 * s; }, lim = (v, m = .85) => n2(Math.max(-m, Math.min(m, v))), build = g(.5), strong = g(.35); // neighbouring sliders lean the same way, so results stay believable
  const face = {}, body = {}; for (const n of names.face) face[n] = lim(g(/^(ear|noseTurn)/.test(n) ? .11 : .38) + (n === 'masculine' ? (man ? .25 : -.4) + strong * .5 : /^(browRidge|jawWidth|chinWidth)$/.test(n) ? (man ? .05 : -.18) + strong * .4 : /^(cheeks|faceWidth)$/.test(n) ? build * .5 : 0));
  for (const n of names.body) body[n] = lim(n === 'figure' ? man ? 1 : -1 : n === 'height' ? (man ? .22 : -.24) + g(.26) : g(.14) + (n === 'weight' ? build : n === 'muscle' ? (man ? .15 : -.05) + strong * .6 : n === 'bust' ? man ? .02 : .2 + build * .4 : /^(waist|hips|neckSize|arms|legs|chest)$/.test(n) ? build * .35 : n === 'shoulders' ? strong * .3 : 0), n === 'figure' ? 1 : .85);
  // hair: no lighter than goes with the skin; gray comes with age
  const m = P.hair.melanin, coily = P.hair.style === 'coils', light = m < .7, age = from.age || 35, melanin = n2(light ? u(.18, .9) : u(Math.max(.72, m - .15), 1)), grey = n2(age > 55 ? u(.25, .95) : age > 40 ? u(0, .4) : 0);
  const style = one(coily ? man ? ['coils', 'buzz', 'coils', 'afro', 'bald'] : ['afro', 'curls', 'bun', 'braids'] : man ? ['short', 'sidepart', 'slick', 'fringe', 'buzz', 'short', 'medium', ...(age > 40 ? ['bald'] : ['curls'])] : ['bob', 'long', 'longwavy', 'medium', 'ponytail', 'bun', 'sidebob', 'curls', 'braids']);
  const hair = { style, melanin, redness: n2(light ? some(.2) ? u(.6, 1) : u(0, .35) : u(0, .25)), grey, length: n2(u(.85, 1.15)), volume: n2(u(.35, .7)), shine: n2(u(.5, .75)), roughness: .4, temples: P.hair.temples ?? .5, ...(coily ? { curl: P.hair.curl, frizz: P.hair.frizz } : {}), ...(man && age > 40 ? { hairline: n2(u(.4, .9)) } : {}) };
  const beard = { style: man ? one(['none', 'stubble', 'short', 'full', 'goatee', 'none', 'stubble', 'short', 'moustache']) : 'none', grey: n2(grey * u(.5, 1)), ...(coily ? { curl: P.beard.curl, frizz: P.beard.frizz } : {}) };
  const glasses = some(.2), rings = some(man ? .06 : .5);
  return {
    id, name: 'Random', random: true, from: from.id, with: d.with.id, share: n2(u(.2, .65)), voice: one(man ? ['easton', 'preston', 'hugh', 'spencer'] : ['harper', 'zoey', 'delia', 'maeve']), params: {
      hair, beard, brows: { ...P.brows, grey: n2(grey * .4), thickness: n2(Math.max(.25, Math.min(.95, (P.brows.thickness ?? .5) + g(.14)))) }, ...(P.lashes ? { lashes: { ...P.lashes } } : {}),
      eyes: { ...P.eyes, color: one(light && melanin < .8 ? ['blue', 'greyblue', 'grey', 'green', 'hazel', 'amber', 'brown'] : light ? ['brown', 'hazel', 'darkbrown', 'green', 'greyblue'] : ['darkbrown', 'darkbrown', 'brown']) },
      skin: { ...P.skin, tone: lim((P.skin.tone || 0) + g(.13)), warmth: lim((P.skin.warmth || 0) + g(.13)), ...(light && some(.35) ? { freckles: n2(u(.1, .4)) } : {}) },
      clothes: { top: one(['tee', 'sweatshirt', 'turtleneck', 'shirt', 'hoodie']), topColor: one(SHADES) }, glasses: glasses ? { style: one(['round', 'rectangle', 'square', 'browline', 'aviator', 'halfrim', ...(man ? [] : ['cateye'])]), color: one(['black', 'tortoise', 'silver', 'gold']) } : { style: 'none' }, earrings: rings ? { style: one(man ? ['ball', 'huggie'] : ['ball', 'stone', 'pearl', 'huggie', 'hoop', 'drop']), metal: one(['gold', 'silver']) } : { style: 'none' }, face, body,
    },
  };
}
