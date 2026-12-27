// Bakes skin pictures with the same code visitors' photos go through (src/photo/texture.js).
// node tools/people/bake_person.mjs <id | folder> fit.npz photo.png [masks.npz]     writes albedo.jpg and relief.jpg to assets/people/<id> or to the folder
// SKIN = {id: {lum, red, blue}} are deliberate changes to a cast member's tone (log units); none are needed since the photo steps read dark skin rightly (Samuel's -.32 came to the same). Pictures are read and written through python (numpy, opencv).
import { readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync } from 'fs'; import { spawnSync } from 'child_process'; import path from 'path'; import os from 'os'; import { fileURLToPath, pathToFileURL } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..'), { bake, prepare, headData, unpack } = await import(process.env.HE_TEXTURE ? pathToFileURL(process.env.HE_TEXTURE) : '../../src/photo/texture.js'), { browSet } = await import('../../src/photo/look.js');
export const SKIN = {};
const [id, fitFile, photoFile, maskFile] = process.argv.slice(2), out = /[\/.]/.test(id) ? path.resolve(id) : `${root}/assets/people/${id}`, tmp = mkdtempSync(os.tmpdir() + '/skin-'), size = +(process.env.HE_SIZE || 2048), py = (code, ...a) => { const r = spawnSync('python3', ['-c', code, ...a], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr.slice(-1500)); return r.stdout; };
try {
  const info = JSON.parse(py(`import sys,json,numpy as np,cv2
f=np.load(sys.argv[1]); t=sys.argv[3]+'/'; im=cv2.cvtColor(cv2.imread(sys.argv[2],cv2.IMREAD_COLOR),cv2.COLOR_BGR2RGBA); im.tofile(t+'px')
if 'posed' in f: P=f['posed'].reshape(-1,3); K=[float(x) for x in f['K'].ravel()[:4]]
else: v=f['verts'][0]; w=f['w2c'][0]; P=v@w[:3,:3].T+w[:3,3]; k=f['K'][0]; K=[float(k[0,0]),float(k[1,1]),float(k[0,2]),float(k[1,2])]
P.astype(np.float32).tofile(t+'posed'); m=None
if len(sys.argv)>4:
    q=np.load(sys.argv[4]); m=dict(width=int(q['hair'].shape[1]),height=int(q['hair'].shape[0]),box=[int(x) for x in q['box']] if 'box' in q else [0,0]); [q[k].astype(np.uint8).tofile(t+k) for k in ('hair','face','body','clothes','other')]
print(json.dumps(dict(w=im.shape[1],h=im.shape[0],K=K,m=m)))`, fitFile, photoFile, tmp, ...(maskFile ? [maskFile] : [])));
  const buf = f => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, photo = { width: info.w, height: info.h, data: new Uint8ClampedArray(buf(tmp + '/px')) }, fit = { K: info.K, posed: new Float32Array(buf(tmp + '/posed')) }, masks = info.m && { ...info.m, ...Object.fromEntries(['hair', 'face', 'body', 'clothes', 'other'].map(k => [k, new Uint8Array(buf(tmp + '/' + k))])) };
  const meta = JSON.parse(readFileSync(root + '/assets/human.json')), head = headData(meta, unpack(meta, buf(root + '/assets/human.bin')), new Uint8Array(buf(root + '/assets/tex/skin_bake.bin'))), t = Date.now(), it = bake({ ...prepare(photo, fit), masks, head, size, look: { ...SKIN[path.basename(id)], ...JSON.parse(process.env.HE_LOOK || '{}') }, debug: !!process.env.HE_LOG, dump: process.env.HE_DUMP ? (o => { for (const k in o) if (k !== 'N') writeFileSync(process.env.HE_DUMP + '/' + k + '.f32', o[k]); }) : null }); let s; while (!(s = it.next()).done); const k = s.value;
  mkdirSync(out, { recursive: true }); writeFileSync(tmp + '/a', k.albedo); writeFileSync(tmp + '/r', k.relief);
  py(`import sys,os,numpy as np,cv2
t,o,n=sys.argv[1]+'/',sys.argv[2]+'/',int(sys.argv[3]); a=np.fromfile(t+'a',np.uint8).reshape(n,n,4); r=np.fromfile(t+'r',np.uint8).reshape(n,n)
for f,im,q in (('albedo',a[...,2::-1],91),('relief',r,95)): cv2.imwrite(o+'.'+f+'.jpg',im,[cv2.IMWRITE_JPEG_QUALITY,q]); os.replace(o+'.'+f+'.jpg',o+f+'.jpg')`, tmp, out, String(size));
  console.log(path.basename(out), ((Date.now() - t) / 1e3).toFixed(1) + 's', 'tone', k.tone.map(v => +v.toFixed(3)), 'quality', +k.quality.toFixed(2), k.notes.join(', '), k.light && 'light ' + k.light.hard.toFixed(2) + (k.light.sun ? ' lamp' : ''), k.brows ? 'brow hairs that suit the painted brows (for cast.json): ' + JSON.stringify(browSet(k.brows)) : '');
} finally { rmSync(tmp, { recursive: true, force: true }); }
