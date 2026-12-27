// Is there room beside the list of muscles? The camera of the app in plain node, in pictures of many sizes: whoever stands, and whoever lies on the floor for push-ups, has to be right of the long list, below the short one, and whole.
// node tools/test_camera.mjs     exit code 1 if something is hidden
globalThis.window = globalThis; globalThis.matchMedia = () => ({ matches: false, addEventListener() { } });
const { CameraRig: Rig } = await import('../src/ui/camera.js'), TALL = 1.66, HALF = [.33, .92]; let n = 0, bad = 0;   // metres to each side of the middle: arms at rest, and from finger tips to toes seen from the side
/** px on the picture of the point [x, y, 0] */
function at(r, x, y) { const { eye, d2: d, fpx } = r.view3, a = [x - eye[0], y - eye[1], -eye[2]], c = Math.hypot(d[0], d[2]), X = [d[2] / c, 0, -d[0] / c], Y = [d[1] * X[2], d[2] * X[0] - d[0] * X[2], -d[1] * X[0]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], z = dot(a, d) * -1; return [r.size.w / 2 + dot(a, X) / Math.abs(z) * fpx, r.size.h / 2 + dot(a, Y) / Math.abs(z) * fpx * (Y[1] > 0 ? -1 : 1)]; }
for (const [w, h, left, top] of [[976, 720, 275, 0], [700, 700, 262, 0], [760, 1000, 300, 0], [1200, 650, 268, 0], [1616, 1080, 320, 0], [2200, 1300, 320, 0], [390, 470, 0, 150], [464, 1024, 0, 172], [976, 720, 0, 0]]) for (const lie of [0, 1]) {
  const r = Object.create(Rig.prototype); Object.assign(r, { e: { camera: {} }, size: { w, h }, rect: { x: 0, y: 0, w, h }, pad: 62, top, left, edge: null, more: [{ x: 0 }, { x: lie }], side: null, crop: null, sharp: null, near: null, eyeY: () => 1.55, tallY: () => TALL, floor: () => 0, tall: () => .1, _clear: () => 0 });
  const p = r.viewPose('body'); r.frame(null, r.size, { f: p.f, span: p.span, yaw: 0, pitch: 3, fov: 24 }); const a = at(r, -HALF[lie], .8), b = at(r, HALF[lie], .8), head = at(r, 0, lie ? .7 : TALL), foot = at(r, 0, 0), ok = a[0] >= left - 1 && b[0] <= w + 1 && head[1] >= top - 1 && foot[1] <= h - 8; n++; if (!ok) bad++;
  console.log(`${w} x ${h}, list ${left ? left + ' px at the left' : top ? top + ' px at the top' : 'off'}, ${lie ? 'lies' : 'stands'}: from ${Math.round(a[0])} to ${Math.round(b[0])}, head at ${Math.round(head[1])}, feet at ${Math.round(foot[1])}${ok ? '' : '  <-- hidden'}`);
}
console.log(`${n} views, ${bad} wrong`); process.exit(bad ? 1 : 0);
