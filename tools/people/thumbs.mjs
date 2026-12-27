// Renders a small portrait of every person for the picker: node tools/people/thumbs.mjs [ids...]
import { spawnSync } from 'child_process'; import { readFileSync, rmSync } from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), P = path.resolve(here, '../../assets/people'), all = JSON.parse(readFileSync(P + '/index.json')).filter(p => !p.more).map(p => p.id), ids = process.argv.length > 2 ? process.argv.slice(2) : all;
for (const id of ids) {
  const png = `${P}/${id}/thumb.png`, o = { w: 288, h: 360, photo: 24, person: id, timeout: 400, camera: { dist: .82, yaw: 16 }, js: 'const H = engine.human, tall = { afro: .045, curls: .035, bigcurls: .045, bun: .035, highpony: .045 }[engine.params.hair.style] || 0; H.shape(); engine.camera.target = [0, (H.eyes[0][1] + H.eyes[1][1]) / 2 - .029 + tall * .4, .02]; engine.camera.dist += tall * 2; if (engine.params.acting) engine.params.acting.alive = false;' };
  let r; for (let k = 0; k < 2; k++) { r = spawnSync(process.execPath, [here + '/../shot.mjs', png, JSON.stringify(o)], { encoding: 'utf8' }); if (!r.status) break; }
  if (r.status) { console.log(id, 'FAILED', r.stdout.slice(0, 600)); process.exitCode = 1; continue; }
  spawnSync('python3', ['-c', `import os; from PIL import Image; Image.open('${png}').convert('RGB').save('${png}.jpg', quality=86); os.replace('${png}.jpg', '${P}/${id}/thumb.jpg')`]); rmSync(png); console.log(id, 'ok');
}
