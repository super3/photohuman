#!/usr/bin/env python3
"""Checks src/cloth/nedo.js against tools/cloth_ref.py: the same solver written down plainly in 64-bit numbers, and an exact solution of every step.

  python3 tools/test_cloth.py stages                 every stage of a round on its own: slope, network, step sizes, moves, end of a step
  python3 tools/test_cloth.py uniform                the same with the weights in uniform blocks (a software renderer needs minutes to compile that)
  python3 tools/test_cloth.py hang|ball|sweatshirt   how far from the exact solution? A square held at two corners, a sheet falling onto a ball, the sweatshirt on a body that turns
  python3 tools/test_cloth.py free|mirror|again      falls as fast as it should; the same left and right; the same every time
  python3 tools/test_cloth.py long                   a minute of jerks at 60 and at 30 pictures a second: nothing blows up
  python3 tools/test_cloth.py count                  work per round and picture

Needs numpy, scipy and node with Playwright; `sweatshirt` and `count` also assets/garments/sweatshirt_sim.bin. Folders to name in the environment if wanted: CLOTH_PICTURES for pictures
(first row exact, then the solver), CLOTH_CACHE to keep the exact solutions, which take long, CLOTH_ASSETS for other assets."""
import base64, json, os, subprocess, sys, tempfile
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from cloth_ref import Sheet, Net, Sim, norm
FOLLOW = .25                                  # as `follow` in CLOTH
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); ASSETS = os.environ.get('CLOTH_ASSETS', ROOT + '/assets'); BIN = ROOT + '/assets/cloth/nedo.bin'; PICTURES, CACHE = os.environ.get('CLOTH_PICTURES'), os.environ.get('CLOTH_CACHE')

# ---------------------------------------------------------------- running the real thing
def ice(v):
    if isinstance(v, np.ndarray): v = v.astype('<u4' if v.dtype.kind in 'ui' else '<f4'); return dict(type='u4' if v.dtype.kind == 'u' else 'f4', b64=base64.b64encode(v.tobytes()).decode())
    return {k: ice(x) for k, x in v.items()} if isinstance(v, dict) else [ice(x) for x in v] if isinstance(v, (list, tuple)) else v
def thaw(v):
    if isinstance(v, dict): return np.frombuffer(base64.b64decode(v['b64']), dict(f4='<f4', u4='<u4')[v['type']]) if 'b64' in v else {k: thaw(x) for k, x in v.items()}
    return [thaw(x) for x in v] if isinstance(v, list) else v
def run(js, **data):
    with tempfile.TemporaryDirectory() as d:
        json.dump(dict(js=js, data=ice(data)), open(d + '/i', 'w')); r = subprocess.run(['node', ROOT + '/tools/run_cloth.mjs', d + '/i', d + '/o'], stdout=subprocess.PIPE, text=True)
        if r.stdout.strip(): print(r.stdout.strip())
        if r.returncode: sys.exit(1)
        return thaw(json.load(open(d + '/o')))
SHEET = 'const D=io.data,s=await Nedo.load(gl,"/assets/",{weights:D.weights}); s.setSheet(D.sheet); const n=D.sheet.n,NT=io.up(D.sheet.rest); s.reset(NT);\n'
def given(c, bend=None): return dict(n=c.n, tri=c.T.astype(np.uint32).ravel(), rest=c.x0.ravel(), mass=c.m, bend=np.ones(c.n) if bend is None else bend, hold=c.h)

# ---------------------------------------------------------------- scenes
def grid(m, h, y=1.5):
    k = m; x = np.stack([(np.tile(np.arange(m), k) - (m - 1) / 2) * h, np.full(m * k, y), np.repeat(np.arange(k), m) * h], 1); a = (np.arange(k - 1)[:, None] * m + np.arange(m - 1)).ravel(); return x, np.concatenate([np.stack([a, a + m, a + 1], 1), np.stack([a + 1, a + m, a + m + 1], 1)])
def weigh(x, T, density=.25): A = norm(np.cross(x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]])) / 6; return np.bincount(T.ravel(), np.repeat(A, 3), len(x)) * density

def stages(weights='texture'):
    """One step from a crumpled, moving sheet that touches two moving planes, some vertices half held; compared after every round."""
    rng = np.random.default_rng(5); x, T = grid(17, .018); n = len(x); hold = np.zeros(n); hold[[0, 1, 16]] = 1; hold[40:60] = rng.random(20) * .6; bend = 1 + 3 * rng.random(n); rest = x + rng.normal(size=x.shape) * .002; c = Sheet(rest, T, weigh(x, T), bend, hold)
    dt, N = 1 / 120, np.array([[0, .8, .6], [.6, .8, 0]]); X = rest + rng.normal(size=x.shape) * .001; V = rng.normal(size=x.shape) * .05 + [.2, -.3, 0]; before = rng.normal(size=n) * .1; slid = rng.normal(size=x.shape) * 2e-5; S = [rng.normal(size=x.shape) * 1e-4 for _ in N]; to = X + rng.normal(size=x.shape) * .001; start = to - [.004, 0, .002]; o = dict(gravity=(1., -9.6, .5), lift=True, stick=True, hold=20., fold=.8, accel=rng.normal(size=x.shape) * 5)
    P = [np.c_[np.tile(q, (n, 1)), np.where(rng.random(n) < .4, (X * q).sum(1) + rng.normal(size=n) * .001 - .001, -1e3)] for q in N]
    out = run(SHEET + '''const accel=io.up(D.accel),A=D.P.map(p=>io.up(p,4)),B=D.S.map(p=>io.up(p)),out=[],use=s.sheet.use,pick=(a,w=3)=>{const o=new Float32Array(256*Math.ceil(use.length/512)*8);use.forEach((i,k)=>{for(let c=0;c<w;c++)o[4*k+c]=a[w*i+c]});return o},put=(t,d)=>{gl.bindTexture(gl.TEXTURE_2D,t.tex);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,t.w,t.h,gl.RGBA,gl.FLOAT,d)};
      const X=pick(D.X),V=pick(D.V),K=pick(D.slid),to=io.up(D.to); use.forEach((i,k)=>V[4*k+3]=D.before[i]); X[3]=1;
      for(let k=1;k<=6;k++){ s.at=s.it=0; put(s.t.X0,X); put(s.t.S0,V); put(s.t.K0,K); s.step({dt:D.dt,substeps:1,iterations:k,target:to,planes:A,slip:B,accel,gravity:D.gravity,hold:20,fold:.8}); const r=q=>io.read(s.t[q]),i=s.it; out.push({g:r('tR'),h:[0,1,2,3].map(q=>r('tE'+q)),d:r('tD'),C:r('C'+i),U:r('U'+i),L:r('L'+i),G:r('tG'),S:r('S'+s.at),K:r('K'+s.at),x:io.xyz(s.tex,n)}); }
      const from=io.up(D.from); s.at=s.it=0; put(s.t.X0,X); put(s.t.S0,V); put(s.t.K0,K); s.step({dt:3*D.dt,substeps:3,iterations:4,target:to,targetPrev:from,home:[to,from],planes:A,slip:B,accel,gravity:D.gravity,hold:20,fold:.8});
      return {use:new Uint32Array(use),out,x3:io.xyz(s.tex,n)};''', sheet=given(c, bend), weights=weights, P=P, S=S, X=X, V=V, slid=slid, before=before, to=to, **{'from': start}, dt=dt, gravity=o['gravity'], accel=o['accel']); use = out['use']; N_ = len(use); print(f"  {n} vertices, {N_} in the solver")
    sim = Sim(c, Net(BIN), **o); sim.x, sim.v, sim.before, sim.slid = X.copy(), V.copy(), before, slid; worst = {}
    def cmp(name, a, b): e = abs(a - b).max() / max(abs(b).max(), 1e-30); worst.setdefault(name, []).append(e)
    get = lambda a: a.reshape(-1, 4)[:N_, :3]
    for k, r in enumerate(out['out']):
        s = Sim(c, Net(BIN), k + 1, **o); s.x, s.v, s.before, s.slid = X.copy(), V.copy(), before, slid; s.trace = []; y = s.step(dt, to, list(zip(P, S))); net = s.solve; f = ~c.held[use]
        cmp('pull', get(r['G'])[f], s.st.y[use][f]); cmp('slope', get(r['g'])[f], s.trace[-1]['g'][use][f]); h = np.concatenate([np.concatenate([r['h'][g].reshape(-1, 192, 4)[:, 64 * t:64 * t + 64].reshape(-1, 4)[:N_] for g in range(4)], 1) for t in range(3)], 1)
        cmp('hidden numbers', h, s.trace[-1]['h'][use]); cmp('direction', get(r['d']), s.trace[-1]['dir'][use]); cmp('step sizes', np.exp(np.array([r[q][3] for q in 'CUL'])), np.exp(net.ls)); cmp('move', get(r['U'])[f], net.move[use][f]); cmp('place - place before', get(r['C'])[f] - X[use][f], (s.trace[-1]['x'] - X)[use][f])
        cmp('speed', get(r['S'])[f], s.v[use][f]); edge = np.min([abs(s.st.gap(y, p) - .002) for p in P], 0)[use][f] > 2e-6; cmp('slid', get(r['K'])[f][edge], s.slid[use][f][edge]); cmp('result - place before', r['x'].reshape(-1, 3) - X, y - X)
    s = Sim(c, Net(BIN), 4, home=True, follow=FOLLOW, **o); s.x, s.v, s.before, s.slid, s.to = X.copy(), V.copy(), before, slid, start
    for q in (1, 2, 3): s.step(dt, start + (to - start) * q / 3, [(np.c_[p[:, :3], p[:, 3] - np.where(p[:, 3] > -999, (1 - q / 3) * (p[:, :3] * w).sum(1), 0)], w / 3) for p, w in zip(P, S)])
    cmp('three steps in one call', out['x3'].reshape(-1, 3) - X, s.x - X); print('  largest difference after 1 … 6 rounds, as a share of the largest value'); [print(f'  {k:24}', ' '.join(f'{e:.1e}' for e in v)) for k, v in worst.items()]; return worst

def uniform(): stages('uniform')

# ---------------------------------------------------------------- what the sheet meets; every one exists here and, for the real solver, in JS
class Ball:
    js = 'ball'
    def __init__(s, at, r): s.at, s.r = np.array(at, float), r; s.data = dict(at=s.at, r=s.r)
    def __call__(s, x, a, b): d = x - s.at; l = norm(d)[:, None]; return [(np.c_[d / l, (d / l) @ s.at + s.r], np.zeros_like(x))]
class Skin:
    """The body: every sheet vertex meets the skin around the nearest vertex of its own part (trunk or arm). keep: distance at which it was draped."""
    js, SOFT = 'skin', 6.4e-5
    def __init__(s, X, N, part, kind, rest): s.X, s.N, s.part, s.kind, s.n = np.asarray(X), np.asarray(N), part, kind, len(rest); s.keep = np.zeros(s.n); s.keep = np.clip(s.near(rest, 0.)[1], -1, .005); s.data = dict(X=s.X, N=s.N, part=part.astype(np.uint32), kind=kind.astype(np.uint32), keep=s.keep)
    def pose(s, A, f): i = int(f); return A[i % len(A)] + (f - i) * (A[(i + 1) % len(A)] - A[i % len(A)])   # begins again at the end
    def near(s, x, f, before=None):
        P, N = s.pose(s.X, f), s.pose(s.N, f); D = P - (P if before is None else s.pose(s.X, before)); n, w, m = np.zeros_like(x), np.zeros(len(x)), np.zeros_like(x); e = np.zeros(len(x))
        for p in np.unique(s.part):
            I = np.flatnonzero(s.kind == p); J = np.flatnonzero(s.part == p); d, k = cKDTree(P[J]).query(x[I], 40); u = np.exp((d[:, :1] ** 2 - d ** 2) / s.SOFT); j = J[k]; n[I] = (u[:, :, None] * N[j]).sum(1); m[I] = (u[:, :, None] * D[j]).sum(1); w[I] = u.sum(1); e[I] = (u * ((x[I][:, None] - P[j]) * N[j]).sum(2)).sum(1)
        return n / norm(n)[:, None], e / w, m / w[:, None]
    def __call__(s, x, a, b): n, d, m = s.near(x, b, a); return [(np.c_[n, (n * x).sum(1) - d + s.keep - .002], m)]

def turned(axis, a): k = np.asarray(axis, float); K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]); return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
def unpack(meta, path):
    b = open(path, 'rb').read(); return {k: np.frombuffer(b, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape']) * a.get('scale', 1) for k, a in meta['arrays'].items()}
def shirt(seconds=1.5, fps=60, name='sweatshirt'):
    """The sweatshirt's sheet on the body, which turns its trunk quickly to one side and back while the arms swing: targets for every picture, and the skin."""
    if not os.path.exists(f'{ASSETS}/garments/{name}_sim.bin'): sys.exit(f'{ASSETS}/garments/{name}_sim.bin is missing: tools/bake_garments.py makes it')
    m = json.load(open(ASSETS + '/human.json')); h = unpack(m, ASSETS + '/human.bin'); g = json.load(open(ASSETS + '/garments/index.json'))[name]; G = unpack(g, f'{ASSETS}/garments/{name}.bin'); S = unpack(g['sim'], f'{ASSETS}/garments/{name}_sim.bin')
    T = S['tri'].astype(np.int64); n = len(S['at']); at, w = S['at'].astype(int), S['atWgt']; w = w / w.sum(1, keepdims=True); rest = ((G['pos'] + g['centre'])[at] * w[:, :, None]).sum(1); W = np.zeros((n, 16)); gw = G['skinWgt'] / G['skinWgt'].sum(1, keepdims=True).astype(float)
    for k in range(3):
        for c in range(4): np.add.at(W, (np.arange(n), G['skinIdx'][at[:, k], c].astype(int)), w[:, k] * gw[at[:, k], c])
    B = h['base'].astype(float); bw = h['skinWgt'] / h['skinWgt'].sum(1, keepdims=True).astype(float); BW = np.zeros((len(B), 16)); [np.add.at(BW, (np.arange(len(B)), h['skinIdx'][:, c].astype(int)), bw[:, c]) for c in range(4)]
    F = h['rGeo'][h['idx_skinBody']].reshape(-1, 3).astype(int); u = np.unique(F); u = u[cKDTree(rest).query(B[u])[0] < .07]; arm = BW[:, 9:12].sum(1) + BW[:, 13:].sum(1); part = np.where(arm > .5, np.where(B[:, 0] > 0, 1, 2), 0); J0, up = h['joints'].astype(float), m['parents']
    def pose(t):
        a = 1.1 * np.sin(np.pi * min(1, max(0, t - .1) / .5)) ** 2; R = dict(spine_1=turned((0, 1, 0), .5 * a), spine_2=turned((0, 1, 0), .4 * a), left_arm=turned((1, 0, 0), -.5 * a), right_arm=turned((1, 0, 0), .4 * a), left_elbow=turned((1, 0, 0), -.6 * a)); J = []
        for j in range(16): L = np.eye(4); q = R.get(m['joints'][j], np.eye(3)); L[:3, :3] = q; L[:3, 3] = J0[j] - q @ J0[j]; J.append(L if up[j] < 0 else J[up[j]] @ L)
        return np.array(J)
    def move(W, X, J): M = np.einsum('ij,jkl->ikl', W, J); return np.einsum('nij,nj->ni', M[:, :3, :3], X) + M[:, :3, 3]
    K = int(seconds * fps) + 1; Js = [pose(k / fps) for k in range(K)]; BX = np.array([move(BW, B, J)[u] for J in Js]); BN = np.zeros_like(BX)
    for k, J in enumerate(Js): X = move(BW, B, J); f = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]]); N = np.stack([np.bincount(F.ravel(), np.repeat(f[:, c], 3), len(B)) for c in range(3)], 1)[u]; BN[k] = N / norm(N)[:, None]
    return dict(rest=rest, T=T, hold=S['hold'], bend=S['bend'], to=np.array([move(W, rest, J) for J in Js]), meet=Skin(BX, BN, part[u], S['kind'].astype(int), rest), fps=fps)

def tube(fps=60, seconds=12, m=36, k=20, h=.018, seed=1):
    """A sleeve of cloth around a post that is moved in jerks: turned, thrown about, and now and then put somewhere else from one picture to the next. The last three seconds are quiet."""
    rng = np.random.default_rng(seed); R = m * h / 2 / np.pi; a = np.arange(m) * 2 * np.pi / m; ring = np.stack([np.cos(a), 0 * a, np.sin(a)], 1); x = np.concatenate([ring * R + [0, 1.4 - h * j, 0] for j in range(k)]); i = np.arange(m); T = np.concatenate([np.concatenate([np.stack([i + m * j, (i + 1) % m + m * j, i + m * j + m], 1), np.stack([(i + 1) % m + m * j, (i + 1) % m + m * j + m, i + m * j + m], 1)]) for j in range(k - 1)])
    F = seconds * fps; t = np.arange(F) / fps; on = np.clip((seconds - 3 - t) * 2, 0, 1) * np.clip(t * 2, 0, 1); at = np.stack([.12 * np.sin(5 * t + c) * np.sin(2.3 * t * (c + 1)) for c in range(3)], 1) * [1, .4, 1]; turn = 1.2 * np.sin(4 * t) * np.sin(1.7 * t)
    for q in rng.uniform(1, seconds - 3, seconds): at += (t[:, None] >= q) * (t[:, None] < q + .4) * rng.uniform(-.08, .08, 3)
    at *= on[:, None]; turn = turn * on; X0 = np.concatenate([ring * (R - .008) + [0, y, 0] for y in np.arange(.9, 1.45, .018)]); N0 = np.tile(ring, (len(X0) // m, 1)); spin = np.array([turned((0, 1, 0), q) for q in turn]); hold = np.zeros(len(x)); hold[:m] = 1
    to = np.einsum('fij,nj->fni', spin, x) + at[:, None]; X = np.einsum('fij,nj->fni', spin, X0) + at[:, None]; N = np.einsum('fij,nj->fni', spin, N0); z = np.zeros(len(x), int); return dict(rest=x, T=T, to=to, fps=fps, c=Sheet(x, T, weigh(x, T), None, hold), meet=Skin(X, N, np.zeros(len(X0), int), z, x))

PLAY = SHEET + """
const near=(P,N,Q,x)=>{ const K=D.meet,m=K.part.length,A=new Float32Array(4*n),S=new Float32Array(3*n); for(let i=0;i<n;i++){ const X=x[3*i],Y=x[3*i+1],Z=x[3*i+2],k=K.kind[i],d=j=>(P[3*j]-X)**2+(P[3*j+1]-Y)**2+(P[3*j+2]-Z)**2; let b=9; for(let j=0;j<m;j++) if(K.part[j]===k) b=Math.min(b,d(j));
  let w=0,e=0,u,v,g,r=[0,0,0],q=[0,0,0]; for(let j=0;j<m;j++) if(K.part[j]===k&&(g=d(j))<b+1e-3){ u=Math.exp((b-g)/6.4e-5); w+=u; e+=u*((X-P[3*j])*N[3*j]+(Y-P[3*j+1])*N[3*j+1]+(Z-P[3*j+2])*N[3*j+2]); for(let c=0;c<3;c++){ r[c]+=u*N[3*j+c]; q[c]+=u*(P[3*j+c]-Q[3*j+c]); } }
  const l=Math.hypot(...r); r=r.map(c=>c/l); A.set([...r,r[0]*X+r[1]*Y+r[2]*Z-e/w+K.keep[i]-.002],4*i); S.set(q.map(c=>c/w),3*i); } return [A,S]; };
const pose=(A,m,f)=>{ const K=A.length/m,e=Math.floor(f),i=e%K,j=(e+1)%K,t=f-e; if(t<=0) return A.subarray(i*m,i*m+m); const o=new Float32Array(m); for(let k=0;k<m;k++) o[k]=A[i*m+k]+t*(A[j*m+k]-A[i*m+k]); return o; };
const meets={ skin(x,a,b){ const K=D.meet,m=3*K.part.length; return near(pose(K.X,m,b),pose(K.N,m,b),pose(K.X,m,a),x); }, ball(x){ const A=new Float32Array(4*n),{at:c,r}=D.meet; for(let i=0;i<n;i++){ const d=[0,1,2].map(k=>x[3*i+k]-c[k]),l=Math.hypot(...d); A.set([d[0]/l,d[1]/l,d[2]/l,(d[0]*c[0]+d[1]*c[1]+d[2]*c[2])/l+r],4*i); } return [A,new Float32Array(3*n)]; } }[D.kind];
const none=io.up(new Float32Array(4*n).map((_,i)=>i%4===3?-1e3:0),4),still=io.up(new Float32Array(3*n)),out=[]; let tA,tS,tT,tQ,ms=0; const O=D.options,L=D.parts,T0=performance.now();
for(let f=1;f<=D.frames;f++){ for(let q=0;q<L;q++){ const a=f-1+q/L,b=f-1+(q+1)/L; let P; if(meets){ const [A,S]=meets(io.xyz(s.tex,n),a,b); tA=io.up(A,4,tA); tS=io.up(S,3,tS); P={planes:[tA,none],slip:[tS,still]}; } tQ=io.up(pose(D.to,3*n,a),3,tQ); tT=io.up(pose(D.to,3*n,b),3,tT); s.step({dt:1/D.fps/L,substeps:D.substeps,iterations:D.iterations,target:tT,targetPrev:tQ,...(D.home?{home:[tT,tQ]}:{}),...P,...O}); } if(f%D.every===0) out.push(io.xyz(s.tex,n)); }
console.log(`${D.frames} pictures, ${(performance.now()-T0)/D.frames|0} ms each`); return out;"""
def play(sc, parts=1, substeps=1, iterations=5, frames=None, weights='texture', every=1, home=False, **o):
    """The scene in the browser. parts: contact is looked for that often in every picture; substeps: of each of those."""
    c, m = sc['c'], sc['meet']; r = run(PLAY, sheet=given(c, sc.get('bend')), weights=weights, kind=m.js if m else '', meet=m.data if m else {}, to=sc['to'], frames=frames or len(sc['to']) - 1, fps=sc['fps'], parts=parts, substeps=substeps, iterations=iterations, every=every, home=int(home), options=o); return np.array([a.reshape(-1, 3) for a in r]).astype(float)
def plain(sc, parts=1, iterations=5, frames=None, net=BIN, every=1, home=False, near=2e-5, most=18, **o):
    """The same with cloth_ref.py; iterations=0: solved exactly."""
    sim = Sim(sc['c'], Net(net) if iterations else 'exact', iterations, **{**dict(lift=True, stick=True, home=home, follow=FOLLOW * home), **o}); sim.near, sim.most = near, most; out = []
    for f in range(1, (frames or len(sc['to']) - 1) + 1):
        for q in range(parts): a, b = f - 1 + q / parts, f - 1 + (q + 1) / parts; sim.step(1 / sc['fps'] / parts, Skin.pose(None, sc['to'], b), sc['meet'](sim.x, a, b) if sc['meet'] else ())
        if f % every == 0: out.append(sim.x.copy())
    return np.array(out)

def draw(x, T, eye=(.5, .25, 1), size=420, span=.6, at=None):
    """A plain picture of a sheet: both sides lit from the camera, the back darker."""
    e = np.array(eye, float); e /= norm(e); r = np.cross((0, 1, 0), e); r /= norm(r); u = np.cross(e, r); c = x.mean(0) if at is None else np.array(at); p = np.stack([(x - c) @ r, -(x - c) @ u, (x - c) @ e], 1); p[:, :2] = (p[:, :2] / span + .5) * size; Z = np.full((size, size), -9.); I = np.full((size, size, 3), 255, np.uint8)
    for t in p[T]:
        x0, y0 = np.maximum(np.floor(t[:, :2].min(0)).astype(int), 0); x1, y1 = np.minimum(np.ceil(t[:, :2].max(0)).astype(int) + 1, size); a, b = t[1] - t[0], t[2] - t[0]; d = a[0] * b[1] - a[1] * b[0]
        if x1 <= x0 or y1 <= y0 or abs(d) < 1e-9: continue
        X, Y = np.meshgrid(np.arange(x0, x1) - t[0, 0], np.arange(y0, y1) - t[0, 1]); v = (X * b[1] - Y * b[0]) / d; w = (Y * a[0] - X * a[1]) / d; z = t[0, 2] + v * a[2] + w * b[2]; ok = (v >= -1e-6) & (w >= -1e-6) & (v + w <= 1 + 1e-6) & (z > Z[y0:y1, x0:x1]); n = np.cross(a * [1 / size * span, 1 / size * span, 1], b * [1 / size * span, 1 / size * span, 1]); l = (n @ (.35, -.5, .8)) / max(norm(n), 1e-12) / 1.01; Z[y0:y1, x0:x1][ok] = z[ok]; I[y0:y1, x0:x1][ok] = (np.array([90, 130, 190]) if d < 0 else np.array([170, 110, 90])) * (.35 + .65 * abs(l))
    return I
def picture(name, rows, T, **o):
    from PIL import Image
    if PICTURES: os.makedirs(PICTURES, exist_ok=True); f = os.path.join(PICTURES, f'cloth_{name}.png'); Image.fromarray(np.concatenate([np.concatenate([draw(x, T, **o) for x in r], 1) for r in rows])).save(f); print('  ', f)
def exact(name, sc, parts, **o):
    f = f'{CACHE}/{name}_{parts}.npy' if CACHE else ''
    if f and os.path.exists(f): return np.load(f).astype(float)
    y = plain(sc, parts, 0, **o)
    if f: np.save(f, y.astype(np.float32))
    return y
def against(name, sc, tries, shots, view={}, by=3, **o):
    """How far the browser's sheet is from the exactly solved one, next to how far that one has moved, in mm (middle and 95 of 100 vertices). by: steps per picture of the exact solution."""
    c = sc['c']; A, B = c.E.T; L = norm(c.x0[A] - c.x0[B]); free = ~c.held; row = lambda y, z: ' '.join('%6.1f/%5.1f' % tuple(np.percentile(norm(y[f - 1] - z[f - 1])[free], [50, 95]) * 1e3) for f in shots); long = lambda y: max(np.percentile(norm(y[f - 1][A] - y[f - 1][B]) / L, 99) for f in shots); h = {k: o.pop(k) for k in ('home',) if k in o}
    print('  after pictures', shots, '  longest edges'); most = exact(name, sc, by, **o); print(f'  {"moved":26}', row(most, np.array([sc['to'][f] if h else c.x0 for f in range(1, len(most) + 1)])), f'{long(most):.2f}'); shown = [[most[f - 1] for f in shots]]
    for parts, k in tries: y = play(sc, parts, 1, k, **h, **o); print(f'  {f"{parts} x {k}, off by":26}', row(y, most), f'{long(y):.2f}'); shown.append([y[f - 1] for f in shots])
    if by == 3: print(f'  {"exact in 1/60 s, off by":26}', row(exact(name, sc, 1, **o), most))
    picture(name, shown, c.T, **view)
def hang():
    x, T = grid(21, .02); hold = np.zeros(len(x)); hold[[0, 20]] = 1; against('hang', dict(rest=x, T=T, meet=None, fps=60, to=np.repeat(x[None], 61, 0), c=Sheet(x, T, weigh(x, T), None, hold)), ((2, 5), (3, 5), (3, 10)), (6, 12, 18, 30, 60), dict(at=(0, 1.3, .1), span=.8))
def ball():
    x, T = grid(25, .018, y=1.32); x[:, 2] -= .216; against('ball', dict(rest=x, T=T, meet=Ball((.02, 1.15, .01), .15), fps=60, to=np.repeat(x[None], 46, 0), c=Sheet(x, T, weigh(x, T))), ((2, 5), (3, 5), (3, 10)), (6, 12, 18, 30, 45), dict(at=(0, 1.15, 0), eye=(.3, .5, 1)))
def grip(h): k = 26 + 874 * h ** 4; return np.where(h > .97, 1, k / (k + 400))   # springs of the moving clothes: 26/s² where the cloth hangs, 900/s² near the held parts
def worn():
    sc = shirt(.75); sc['c'] = Sheet(sc['rest'], sc['T'], weigh(sc['rest'], sc['T']), sc['bend'], grip(sc['hold'])); return sc
def sweatshirt(): against('sweatshirt', worn(), ((2, 5), (3, 5)), (9, 15, 21, 30, 45), dict(at=(0, 1.13, 0), span=.85), by=2, home=True, gravity=[0, 0, 0])
def free():
    """Nothing holds the sheet: every vertex has to fall like a stone."""
    x, T = grid(17, .018); sc = dict(rest=x, T=T, meet=None, fps=60, to=np.repeat(x[None], 61, 0), c=Sheet(x, T, weigh(x, T)))
    for parts, k in ((1, 5), (3, 5)): y = play(sc, parts, 1, k); h = 1 / 60 / parts; [print(f'  {parts} x {k}, after {f / 60:.2f} s: fell {np.mean(x[:, 1] - y[f - 1][:, 1]) * 1e3:.2f} mm, should {9.81 * h * h * f * parts * (f * parts + 1) / 2 * 1e3:.2f}; drifted {norm((y[f - 1] - x).mean(0) * [1, 0, 1]) * 1e3:.2f}; crumpled {norm(y[f - 1] - x - (y[f - 1] - x).mean(0)).max() * 1e3:.2f}') for f in (6, 30, 60)]
def again():
    sc = tube(seconds=4); a, b = (play(sc, 1, 2, 5, frames=60, home=True) for _ in range(2)); print('  two runs differ by', abs(a - b).max()); assert (a == b).all()
def mirror():
    """A mirrored sheet with mirrored triangles has to do the mirrored thing. The network has not learnt that exactly."""
    m = 20; x, T = grid(m + 1, .018); left = x[T].mean(1)[:, 0] < 0; other = lambda i: i // (m + 1) * (m + 1) + m - i % (m + 1); T = np.concatenate([T[left], other(T[left])[:, ::-1]]); hold = np.zeros(len(x)); hold[[0, m]] = 1; sc = dict(rest=x, T=T, meet=None, fps=60, to=np.repeat(x[None], 91, 0), c=Sheet(x, T, weigh(x, T), None, hold))
    for parts, k in ((2, 5), (3, 5)): y = play(sc, parts, 1, k); z = y[:, other(np.arange(len(x)))] * [-1, 1, 1]; [print(f'  {parts} x {k}, picture {f}: left and right differ by {np.median(norm(y[f - 1] - z[f - 1])) * 1e3:.2f} mm (largest {norm(y[f - 1] - z[f - 1]).max() * 1e3:.1f}), moved {np.median(norm(y[f - 1] - x)) * 1e3:.0f} mm') for f in (10, 30, 60, 90)]
def long(seconds=60):
    """A minute of jerks at 60 and at 30 pictures a second."""
    for fps, parts in ((60, 1), (30, 2)):
        sc = tube(fps); c = sc['c']; A, B = c.E.T; t = play(sc, 1, parts, 5, frames=seconds * fps, home=True); s = norm(t[:, A] - t[:, B]) / norm(c.x0[A] - c.x0[B]); d = norm(t - sc['to'][np.arange(1, len(t) + 1) % len(sc['to'])]); P = len(sc['to']); v = norm(np.diff(t, axis=0)).max(1) * fps * 1e3; still = [v[k - fps:k - 1].max() for k in range(P, len(t) + 1, P)]
        print(f'  {fps} pictures a second, {parts} x 5: edges at most {s.max():.2f} times as long (99 of 100 in the worst picture {np.percentile(s, 99, 1).max():.2f}), farthest from home {d.max() * 1e3:.0f} mm, fastest vertex in the last quiet second of every round', ' '.join(f'{q:.1f}' for q in still), 'mm/s'); assert np.isfinite(t).all() and s.max() < 8
def count(parts=2, rounds=5):
    """What a round costs for the sheet of the sweatshirt: passes, pixels, texture reads, multiplications of the network."""
    c = worn()['c']; n = int((~c.held).sum()); n += int(np.isin(np.arange(c.n), np.unique(c.T[(~c.held)[c.T].any(1)])).sum() - n); rows = -(-n // 512) * 8; px = rows * 64; d = np.bincount(c.E.ravel(), minlength=c.n)[:n].mean(); W = 48
    reads = dict(slope=7 + d * 4.5 + 3, sum=1, encode=9, think=1 + 12 * (d + 1) + d / 2, pool=3, move=5); mul = dict(encode=3 * 9 * W + W * W, think=W * W + 2 * 4 * W * W + W * W + 4 * W); total = parts * rounds
    print(f'  {n} vertices in {px} pixels, {d:.1f} neighbours each'); print('  passes: 6 a round, 2 a step, 2 a call:', parts * (6 * rounds + 4)); print('  reads per vertex and round:', {k: round(v) for k, v in reads.items()}, round(sum(reads.values()))); print('  multiplications per vertex and round:', mul, sum(mul.values())); print(f'  one picture with {parts} x {rounds}: {n * total * sum(reads.values()) / 1e6:.1f} million reads, {n * total * sum(mul.values()) / 1e9:.2f} thousand million multiplications')

if __name__ == '__main__':
    for k in sys.argv[1:] or ['stages']: print(k); globals()[k]()
