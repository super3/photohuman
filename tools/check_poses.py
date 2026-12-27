"""Measures dresses in poses on several bodies in the running app and names what is wrong. Needs the app on http://127.0.0.1:8080, Playwright for Python and a graphics card.
python3 tools/check_poses.py [--people mei,rosa] [--poses "Walking,Crouch"] [--json out.json]
With an installed Chrome: --channel chrome. More switches for the browser: --flags="--use-gl=angle --use-angle=gl-egl" """
import argparse, json, sys, time
from concurrent.futures import ProcessPoolExecutor
POSES = 'Natural,Crossed step,Walking,Leg forward,Heel kicked up,Wide stance,Crouch,Hand on hip'
DRESSES = [['gown', 'pumps'], ['gown', 'flats'], ['minidress', 'flats']]
def person(a):
    who, poses, url, channel, flags = a
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(channel=channel, args=['--ignore-gpu-blocklist', '--enable-gpu', *flags]); g = b.new_page(viewport={'width': 320, 'height': 400}); bad = []; g.on('pageerror', lambda e: bad.append(str(e))); g.goto(f'{url}/?dev&fresh&person={who}'); g.wait_for_function('window.ready===true', timeout=60000)
        r = g.evaluate("async([d,p])=>{const m=await import('./tools/check_poses.mjs');return m.run(app,d,p)}", [DRESSES, poses]); b.close(); return [{'who': who, **x} for x in r], bad
def faults(r):
    f = []; add = lambda c, t: f.append(t) if c else None
    add(not r['still'], 'pose never stood still'); add(r['skin']['worst'] > 2, f"skin {r['skin']['worst']} mm out ({r['skin']['n']}) at {r['skin']['where']}"); s = r['shoe']; add(s and s['worst'] > 2, s and f"shoe {s['worst']} mm out ({s['n']}) at {s['where']}")
    add(r['missing'] > 3, f"{r['missing']} points of skin missing"); add(r['folds'] > 8, f"{r['folds']} sharp folds, e.g. {r['foldAt']}"); add(r['stretch'][2] > 1.8, f"stretched x{r['stretch'][2]}"); add(r['pose'] != 'Crouch' and r['hem'] > 25, f"hem uneven by {r['hem']} mm"); add(r['floor'] < -2, f"hem {-r['floor']} mm in the floor"); return f
if __name__ == '__main__':
    q = argparse.ArgumentParser(); q.add_argument('--people', default='mei,ingrid,rosa,samuel'); q.add_argument('--poses', default=POSES); q.add_argument('--url', default='http://127.0.0.1:8080'); q.add_argument('--json'); q.add_argument('--channel'); q.add_argument('--flags', default=''); a = q.parse_args(); t = time.time()
    with ProcessPoolExecutor(4) as ex: out = list(ex.map(person, [(w, a.poses.split(','), a.url, a.channel, a.flags.split()) for w in a.people.split(',')]))
    rows = [r for o, _ in out for r in o]; n = 0
    for r in rows:
        f = faults(r)
        if f: n += 1; print(f"{r['who']:7} {r['top']}+{r['shoes']:6} {r['pose']:15} " + '; '.join(f))
    for _, e in out: [print('ERROR', x) for x in e]
    print(f'{n} of {len(rows)} states with faults, {time.time() - t:.0f} s'); a.json and json.dump(rows, open(a.json, 'w')); sys.exit(bool(n))
