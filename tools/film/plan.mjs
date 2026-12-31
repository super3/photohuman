// What the two videos are made of: scenes, their length in frames (30 a second) and where each starts in the finished video. Overlaps are cross-fades.
import path from 'path'; import { fileURLToPath } from 'url';
export const HERE = fileURLToPath(new URL('.', import.meta.url)), REPO = path.resolve(HERE, '../..'), OUT = path.resolve(process.env.FILM_OUT || HERE + 'out'), MADE = OUT + '/made';
/** Scenes with the app's panel at the right: the picture is only as wide as the app leaves it. */
export const PANEL = 1574, BODIES = ['mei', 'samuel', 'rosa', 'tomas', 'ingrid'];
export const DEMO = {
  open: { start: 0, len: 85, w: PANEL, person: 'mei' }, eyes: { start: 79, len: 87, person: 'mei' }, body: { start: 160, len: 84 }, people: { start: 238, len: 97, w: PANEL, person: 'mei' }, scan: { start: 335, len: 72, person: 'mei' },
  build: { start: 405, len: 90, person: 'mei' }, talk: { start: 495, len: 166, w: PANEL, person: 'mei' }, ingrid: { start: 655, len: 90, w: PANEL, person: 'ingrid' }, tomas: { start: 739, len: 93, w: PANEL, person: 'tomas' }, end: { start: 826, len: 74, person: 'rosa' } };
export const DEMO_FRAMES = 900, SAY = 33 /* frame of the scene talk where Say it is pressed */, VOICE_AT = (DEMO.talk.start + SAY + 14) / 30 /* seconds; the app waits half a second before it speaks */, LINE = 'Hi! A minute ago, I was just a photo.';
export const PAIR = ['mei', 'ingrid', 'marco', 'frank'], SHOT = 150, FADE = 8, COMPARE_FRAMES = PAIR.length * SHOT - (PAIR.length - 1) * FADE;
/** Every folder of raw pictures: [name, module, settings]. */
export const raws = kind => kind === 'demo' ? Object.entries(DEMO).flatMap(([s, d]) => s === 'body' ? BODIES.map(p => ({ name: 'body_' + p, scene: s, person: p, len: d.len, w: 366, h: 1030 })) : [{ name: s, scene: s, person: d.person, len: d.len, w: d.w || 1920, h: 1080 }])
  : PAIR.flatMap(p => ['before', 'after'].map(side => ({ name: `${p}_${side}`, scene: 'pair', person: p, side, len: SHOT, w: 960, h: 1080 })));
