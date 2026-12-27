// The Body tab: height in feet and inches, quick builds, and the words for the sliders.
const IN = .0254;
/** 1.778 -> 5′10″ */
export const feet = m => { const n = Math.round(m / IN); return `${Math.floor(n / 12)}′${n % 12}″`; };
export const spoken = m => { const n = Math.round(m / IN); return `${Math.floor(n / 12)} feet ${n % 12}`; };
/** Reads what people type for a height (5'10, 5 10, 5ft10, 70in, 178 cm, 1.78 m) and returns metres, or NaN. */
export function parseHeight(text) {
  const s = String(text).toLowerCase().replace(/[’‘′`´]/g, "'").replace(/[”“″]|''/g, '"').replace(/(\d),(\d)/g, '$1.$2').trim(); let m;
  if ((m = /^(\d+(?:\.\d+)?)\s*(?:cm|centimet\w*)\.?$/.exec(s))) return m[1] / 100;
  if ((m = /^([12])\s*m\s*(\d\d)$/.exec(s))) return +m[1] + m[2] / 100;
  if ((m = /^(\d(?:\.\d+)?)\s*(?:m|met(?:er|re)s?)\.?$/.exec(s))) return +m[1];
  if ((m = /^(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)\.?$/.exec(s))) return m[1] * IN;
  if ((m = /^(\d)\s*(?:'|ft\.?|f|foot|feet|-|\s)\s*(\d{1,2}(?:\.\d+)?)\s*(?:"|in|inch|inches)?\.?$/.exec(s))) return m[2] < 12 ? (m[1] * 12 + +m[2]) * IN : NaN;
  if ((m = /^(\d+(?:\.\d+)?)\s*(?:'|ft|foot|feet)\.?$/.exec(s))) return m[1] * 12 * IN;
  if ((m = /^([3-8])\.(\d|1[01])$/.exec(s))) return (m[1] * 12 + +m[2]) * IN;                     // 5.10 is how many people write 5′10″
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN; const n = +s; if (n > 299 && n % 100 < 12) return (Math.floor(n / 100) * 12 + n % 100) * IN; return n < 3 ? n : n < 9 ? n * 12 * IN : n < 100 ? n * IN : n / 100;
}
/** Standing height in metres: the body's own measure when it has one, else the top of the head for the present sliders. */
export function heights(H) {
  const S = H.meta.bodySliders, slot = S.indexOf('height'), n = H.nBody * 3; if (slot < 0) return null;
  if (H.stature && H.setStature && H.statureRange) return { get: () => H.stature(), set: m => H.setStature(m), range: () => H.statureRange() };
  let top = 0; for (let i = 0; i < H.nHead; i++) if (H.template[i * 3 + 1] > H.template[top * 3 + 1]) top = i; const y = top * 3 + 1, d = H.a.bodyDelta, by = d[slot * n + y], face = H.a.faceDelta, nf = H.nHead * 3;
  const at = h => S.reduce((s, k, i) => s + (k === 'height' ? h : H.sliders.body[k]) * d[i * n + y], H.personBase[y]) + H.meta.faceSliders.reduce((s, k, i) => s + H.sliders.face[k] * face[i * nf + y], 0);
  return { get: () => at(H.sliders.body.height), set: m => H.setBody('height', Math.max(-1, Math.min(1, (m - at(0)) / by))), range: () => [at(-1), at(1)] };
}
/** Quick builds. They leave height, figure and bust alone. */
export const BUILDS = {
  Slim: { weight: -.85, muscle: -.25, shoulders: -.25, chest: -.3, waist: -.35, hips: -.25, neckSize: -.3, arms: -.3, legs: -.25 },
  Average: { weight: 0, muscle: 0, shoulders: 0, chest: 0, waist: 0, hips: 0, neckSize: 0, arms: 0, legs: 0 },
  Athletic: { weight: -.3, muscle: .95, shoulders: .6, chest: .5, waist: -.5, hips: -.1, neckSize: .25, arms: .5, legs: .35 },
  Broad: { weight: .25, muscle: .6, shoulders: 1, chest: .85, waist: .1, hips: .2, neckSize: .7, arms: .65, legs: .4 },
  Fuller: { weight: 1, muscle: -.1, shoulders: .1, chest: .35, waist: .7, hips: .8, neckSize: .3, arms: .5, legs: .6 },
};
/** Outlines from behind, for how skirts, trousers, lingerie and swimwear fall (tools/seat.py). They leave every other slider alone. */
export const SEATS = {
  Natural: { seat: 0, seatHeight: 0, hipLine: 0 }, Round: { seat: 1, seatHeight: 0, hipLine: 0 }, Shelf: { seat: 1, seatHeight: 1, hipLine: .25 }, Heart: { seat: 1, seatHeight: -1, hipLine: -1 },
  Square: { seat: .35, seatHeight: -.4, hipLine: -.9 }, Inverted: { seat: 0, seatHeight: .8, hipLine: 1 }, Pancake: { seat: -1, seatHeight: 0, hipLine: 0 },
};
export const SEAT_WORDS = { seat: ['Seat', 'How far it stands out at the back'], seatHeight: ['Seat height', 'Where it is fullest: lower or higher'], hipLine: ['Hip line', 'Left: wider at the thighs. Right: wider at the upper hips'] };
/** Shapes of the bust (tools/bust.py; Size is the `bust` slider of bodyshape.py). They leave every other slider alone. */
export const BUSTS = {
  Natural: { bust: 0, bustHeight: 0, bustWidth: 0, bustFirm: 0 }, Round: { bust: .45, bustHeight: .15, bustWidth: .35, bustFirm: .35 }, Full: { bust: .8, bustHeight: 0, bustWidth: .5, bustFirm: 0 },
  Teardrop: { bust: .5, bustHeight: -.3, bustWidth: 0, bustFirm: -.4 }, Soft: { bust: .35, bustHeight: -.4, bustWidth: .15, bustFirm: -.5 }, Small: { bust: -.6, bustHeight: 0, bustWidth: -.2, bustFirm: 0 },
  Athletic: { bust: -.45, bustHeight: .36, bustWidth: -.35, bustFirm: .9 }, 'Narrow base': { bust: .3, bustHeight: -.1, bustWidth: -.6, bustFirm: -.2 },
};
export const BUST_WORDS = { bust: ['Size', 'Filling and projection'], bustHeight: ['Height', 'Left: lower on the chest. Right: higher. Fades out as Size goes to its minimum'], bustWidth: ['Width', 'Left: closer to the breastbone. Right: further towards the arms'], bustFirm: ['Firmness', 'Left: fuller below. Right: full above and lifted. Fades out as Size goes to its minimum'] };
export const WORDS = { Build: { height: 'Height', figure: 'Figure', weight: 'Weight', muscle: 'Muscle' }, Torso: { shoulders: 'Shoulders', chest: 'Chest', bust: 'Bust', waist: 'Waist', hips: 'Hips' }, 'Neck, arms and legs': { neckSize: 'Neck', arms: 'Arms', legs: 'Legs' } };
