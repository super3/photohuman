// The before and after video: one half of the picture, one person. The same scene runs on both versions of the app: room, light, camera, movement and frame are set here and not left to the app, whose usual room changed in between.
import { page, roll, sprinkle } from './kit.mjs';
const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ez = x => { x = cl(x); return x * x * (3 - 2 * x); }, mix = (a, b, k) => a + (b - a) * k;
export async function run(engine, o) {
  page(o.w, o.h); await engine.settled(600000); await engine.hair.ready?.(); const { CameraRig } = await import(globalThis.__base + 'src/ui/camera.js'), P = engine.params;
  P.backdrop = 'room'; await engine.env.set(P.env = 'office'); engine.env.yaw = 0; P.exposure = 1; await engine.settled(600000); P.acting.gaze = 'viewer';
  const rig = new CameraRig(engine, engine.canvas); rig.pad = rig.top = 0; rig.size = { w: o.w, h: o.h }; rig.rect = { x: 0, y: 0, w: o.w, h: o.h };
  const see = s => { rig.view = null; rig.tween = null; rig.enabled = false; Object.assign(rig.goal, s); rig.now = { ...rig.goal, f: s.f.slice() }; rig._focus?.(1 / 30); rig.frame(); };
  // 0 to 95: a slow turn, and a smile from 36 on. 96 to 149: the smile goes, and the camera moves in on the cheek and the nose.
  sprinkle(5); return roll(engine, o, { total: o.len, step: f => { if (f === 36) P.acting.feeling = 'Smile'; if (f === 88) P.acting.feeling = 'Neutral'; const t = ez(f / 95), k = ez((f - 92) / 36); see({ yaw: mix(mix(-28, 26, t), 17, k), pitch: mix(1.5, 1, k), fov: 23, span: mix(.40, .125, k), f: [mix(0, .022, k), rig.eyeY() - mix(.045, .038, k), .05] }); } });
}
