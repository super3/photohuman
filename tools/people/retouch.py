"""Touches up skin pictures. Two jobs:
python3 retouch.py <in people dir> <out people dir>                    once per fresh bake, never twice: takes baked cheek stains out and softens Ingrid's few big freckles
python3 retouch.py --mend <in people dir> <out people dir> [ids...]    what the bake behind the present pictures left of brows, lashes, stubble and shadows (already done in assets/people).
The places in mend() belong to those pictures, which come from an earlier src/photo/texture.js. A bake with the present one leaves out the smudges, the torn patches and most of the stripe, but still
draws the crumbs in the necks: look at it first and keep only what it needs.
Pictures are written with the compression tables of the one that was read, so what is not touched stays as it was (single pixels differ by 1 to 4 of 255)."""
import sys, os, numpy as np
from PIL import Image, ImageDraw, JpegImagePlugin
from scipy.ndimage import gaussian_filter as G
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import splu
# ---- fresh bakes ----
# centre x,y and half sizes in pixels of the 2048 picture
S={'samuel':[(1256,968,48,62),(806,985,44,60)],'tomas':[(1262,1072,34,62),(800,1072,34,62)]}
# x0,x1,y0,y1: small dark marks that look like dirt on the finished person, kept at 40 %
SOFT={'tomas':[(1085,1195,555,655),(880,930,590,645),(1212,1300,862,932),(740,820,872,925)],'samuel':[]}
def fresh(who, a):
    y,x=np.mgrid[:2048,:2048]
    for cx,cy,rx,ry in S.get(who,[]):
        d=np.hypot((x-cx)/rx,(y-cy)/ry);m=np.clip((1.45-d)/.75,0,1);m=m*m*(3-2*m);w=((d>1.35)&(d<2.6)).astype(np.float32)+1e-4
        for c in range(3):
            lo=G(a[...,c],9);ring=G(a[...,c]*w,45)/G(w,45);a[...,c]*=(ring/np.maximum(lo,1))**m
    for x0,x1,y0,y1 in SOFT.get(who,[]):
        m=np.clip(np.minimum(np.minimum(x-x0+14,x1+14-x),np.minimum(y-y0+14,y1+14-y))/28,0,1);m=m*m*(3-2*m)*.62
        for c in range(3): a[...,c]-=(a[...,c]-G(a[...,c],9))*m
    if who=='ingrid':
        lum=a@np.float32([.3,.6,.1]);dark=G(lum,14)-G(lum,1.2)          # spots darker than their surroundings
        box=np.zeros_like(lum)
        for x0,x1,y0,y1 in ((740,880,810,1050),(1160,1310,810,1050),(900,1120,770,960)):
            box=np.maximum(box,np.clip(np.minimum(np.minimum(x-x0,x1-x),np.minimum(y-y0,y1-y))/24,0,1))
        m=np.clip((dark-3)/8,0,1)*box;m=np.minimum(1,G(m,2.5)*1.6)*.62
        for c in range(3):
            w=1-np.minimum(1,G((dark>3).astype(np.float32),2.5)*2)+1e-3;fill=G(a[...,c]*w,10)/G(w,10);a[...,c]+=(fill-G(a[...,c],1.))*m
# ---- mending: tools ----
LUM = np.float32([.3, .59, .11])
low = lambda a, s: np.dstack([G(a[..., c], s) for c in range(a.shape[2])])
flip = lambda p: (2047 - p[0], *p[1:]) if np.isscalar(p[0]) else [(2047 - x, y) for x, y in p]                                # the same place on the other half of the face
def area(p, soft, pad):
    """Window of the picture and soft mask in it for an ellipse (centre x, y, half sizes) or a list of corners."""
    e = np.isscalar(p[0]); q = [(p[0] - p[2], p[1] - p[3]), (p[0] + p[2], p[1] + p[3])] if e else p; X, Y = zip(*q); x0, x1, y0, y1 = int(min(X) - pad), int(max(X) + pad), int(min(Y) - pad), int(max(Y) + pad)
    im = Image.new('L', (x1 - x0, y1 - y0)); d = ImageDraw.Draw(im); q = [(x - x0, y - y0) for x, y in q]; d.ellipse([*q[0], *q[1]], 255) if e else d.polygon(q, 255); return (slice(y0, y1), slice(x0, x1)), G(np.asarray(im) / np.float32(255), soft)
def spread(know, v):
    """Fills v where it is not known as smoothly as a skin stretched between the known points (Laplace's equation)."""
    h, w = know.shape; n = h * w; i = np.arange(n).reshape(h, w); r = np.concatenate([i[:, 1:].ravel(), i[:, :-1].ravel(), i[1:].ravel(), i[:-1].ravel()]); c = np.concatenate([i[:, :-1].ravel(), i[:, 1:].ravel(), i[:-1].ravel(), i[1:].ravel()])
    k = know.ravel(); s = ~k[r]; r, c = r[s], c[s]; d = np.bincount(r, minlength=n); d[k] = 1; f = splu(coo_matrix((np.r_[-np.ones(len(r)), d], (np.r_[r, i.ravel()], np.r_[c, i.ravel()])), (n, n)).tocsc())
    return np.dstack([f.solve(np.where(k, v[..., j].ravel(), 0).astype(float)).reshape(h, w) for j in range(v.shape[2])])
def heal(a, p, off, soft=1.6, hair=10):
    """Like the healing brush: fine texture from the skin off = (x, y) pixels away, colour from all round. What is darker than that by more than hair does not count as skin; with a wide soft edge hairs run out into it."""
    s, m = area(p, soft, int(soft * 3) + 8); y, x = s; b = a[s]; d = a[y.start + off[1]:y.stop + off[1], x.start + off[0]:x.stop + off[0]]; L = G(b @ LUM, .8); ok = m <= .03; ok &= L > np.median(L[ok]) - hair
    t = spread(ok, low(b * ok[..., None], 1.5) / np.maximum(G(ok.astype(np.float32), 1.5), .05)[..., None] - low(d, 1.5)); b += (d + t - b) * m[..., None]
def tone(a, p, soft, colour, light, s=9, but=None):
    """Moves the broad colour and brightness (blurred by s) by these shares towards those of the skin round the place; pores stay. but: a place inside that is left alone."""
    w, m = area(p, soft, int(soft * 3)); b = a[w]; n = m
    if but: o = np.zeros(a.shape[:2], np.float32); v, q = area(but, 5, 20); o[v] = q; n = m * (1 - o[w])
    g = np.log(low(b, s) + 1); d = spread((m > .003) & (m < .06), g) - g; l = (d @ LUM)[..., None]; b *= np.exp(((d - l) * colour + l * light) * n[..., None])
def cap(a, p, soft=5, more=.05, light=.4):
    """Lets nothing inside be redder or yellower than the skin around it by more than a little, and lifts the shadow where it was."""
    w, m = area(p, soft, 40); b = a[w]; L = b @ LUM; g = np.log(low(b, 1.2) + 1); c = np.dstack([g[..., 0] - g[..., 1], g[..., 1] - g[..., 2]]); f = np.dstack([c, G(np.log(L + 1), 3)])
    ok = ((m < .05) & (L > np.median(L) - 22) & (c[..., 0] < np.median(c[..., 0]) + .12)).astype(np.float32); r = low(f * ok[..., None], 22) / np.maximum(G(ok, 22), 1e-3)[..., None]            # skin: neither hair nor the inside of the eye
    e = np.maximum(0, c - r[..., :2] - more) * m[..., None]; d = np.dstack([-e[..., 0], 0 * L, e[..., 1]]); d -= (d @ LUM)[..., None]; up = np.clip(e.sum(2) / .12, 0, 1) * np.maximum(0, r[..., 2] - f[..., 2]) * light; b *= np.exp(d + G(up, 1.5)[..., None])
def calm(a, p, soft=10, most=1.6, s=8):
    """Flattens crumbs that stand out from the skin around them by more than this; pores stay."""
    w, m = area(p, soft, soft * 3); b = a[w]; d = low(b, .8) - low(b, s); n = np.sqrt((d * d).mean(2, keepdims=True)) + 1e-6; b -= d * (1 - most * np.tanh(n / most) / n) * m[..., None]
# ---- mending: places, in pixels of the 2048 picture ----
UNDER = [(872, 650), (905, 650), (975, 700), (985, 735), (955, 745), (925, 715), (872, 690)]                                   # skin along the lower edge of a brow, its inner half
BEARD = [(850, 1010), (900, 1003), (1023, 1000), (1147, 1003), (1197, 1010), (1206, 1080), (1206, 1160), (1160, 1222), (1023, 1240), (887, 1222), (841, 1160), (841, 1080)]
LIPS = (1023.5, 1083, 112, 56)
LASH = [(820, 768), (829, 777), (840, 789), (852, 797), (866, 801), (882, 802), (896, 800), (908, 795), (912, 804), (896, 815), (876, 820), (854, 819), (836, 811), (822, 794), (814, 776)]        # strip along the lower lid
LID = [[(861, 713), (868, 711), (877, 710), (890, 711), (901, 717), (909, 725), (916, 736), (912, 738), (904, 728), (893, 719), (880, 716), (868, 716), (861, 717)], [(860, 700), (861, 696), (886, 695), (886, 705), (874, 705), (862, 707)],
       [(1165, 691), (1171, 687), (1178, 687), (1177, 700), (1172, 709), (1165, 709)], (1190, 702, 3, 8), (1151, 717, 3, 5)]                               # Ingrid's upper lids, below and above the folds
NECK = {'tomas': [(1105, 1580, 60, 36), (1025, 1640, 70, 34), (920, 1588, 44, 26), (1250, 1590, 60, 60), (1180, 1670, 44, 30), (832, 1640, 30, 34), (1160, 1562, 30, 20)],       # crumbs of folds that look like scars
        'samuel': [(765, 1500, 40, 40), (955, 1510, 40, 24), (890, 1590, 64, 26), (1110, 1520, 70, 50), (1030, 1632, 70, 30), (1250, 1610, 50, 50), (850, 1640, 30, 24), (1210, 1510, 30, 20)]}
def mend(who, a):
    both = lambda p: (p, flip(p))
    if who in ('tomas', 'samuel', 'arjun'):
        for p in both(UNDER): cap(a, p, more=.02 if who == 'tomas' else .05, light=.5 if who == 'tomas' else .4)              # orange-red stripe
        tone(a, BEARD, 12, .5, .1, s=6, but=LIPS)                                                                             # green tint of the shaved beard
    for p in NECK.get(who, []): calm(a, p)
    if who == 'ingrid':
        heal(a, (806, 707, 13, 11), (-34, 30), 3)                                                                             # shadow of lashes
        tone(a, (1031, 560, 80, 130), 24, .6, .3, s=14)                                                                       # grey where the forehead shone
        for p in both([(560, 420), (640, 400), (700, 470), (716, 560), (730, 620), (736, 720), (716, 790), (640, 800), (575, 700), (550, 560)]): tone(a, p, 20, .75, .6, s=14)   # grey-green temples
        for p in both((802, 1080, 30, 48)): tone(a, p, 14, .8, .7, s=10)                                                      # and stains beside the mouth
        heal(a, (1025, 732, 38, 30), (0, -62), 2.5)                                                                           # smudge between the eyes
        tone(a, [(772, 652), (800, 640), (818, 652), (812, 690), (780, 706)], 6, .8, .3, s=5)                                 # torn patches where the brows end
        heal(a, [(730, 700), (732, 670), (747, 645), (750, 614), (776, 609), (798, 616), (800, 636), (790, 648), (784, 660), (782, 680), (780, 700), (766, 718), (740, 720)], (0, -106), 5)
        heal(a, [(1262, 652), (1290, 645), (1314, 654), (1320, 687), (1308, 699), (1290, 692), (1268, 682)], (10, -84), 5)
        heal(a, [(764, 672), (784, 667), (806, 671), (818, 679), (800, 690), (764, 692)], (-6, 40), 3); heal(a, [(764, 636), (777, 640), (779, 700), (764, 700)], (-30, 0), 7)      # the ends run out to a point
        heal(a, [(1290, 664), (1264, 663), (1244, 668), (1232, 676), (1236, 684), (1290, 686)], (10, 36), 3); heal(a, [(1290, 636), (1269, 640), (1267, 696), (1290, 696)], (24, 0), 7)
        tone(a, [(776, 646), (800, 642), (806, 668), (776, 676)], 4, .85, .15, s=1.5)                                         # grey hairs at one end
        for p in both(LASH): heal(a, p, (0, 24), 1.8)                                                                         # violet crumbs of the lower lashes, which the app draws itself
        for p in LID: heal(a, p, (0, 130), 1.2)                                                                               # strokes of the upper lashes, seen when she blinks; the folds of the lids stay
        calm(a, (905, 1148, 46, 36), most=2.4); tone(a, (905, 1148, 44, 34), 12, .5, .5, s=5)                                 # two small spots on the chin had become a rash
    if who == 'arjun':
        for p in both([(838, 600), (850, 562), (890, 542), (950, 548), (1002, 590), (1000, 616), (950, 608), (900, 594), (860, 608)]): tone(a, p, 8, .7, .6, s=6)                # orange arcs under the shine of the forehead
        heal(a, (1022, 737, 28, 24), (0, -60)); [heal(a, (x, 677, 3, 3), (6, 5), .7, 99) for x in (913.5, 1133.5)]            # smudge between the eyes, white specks in the brows
        heal(a, [(1238, 640), (1248, 626), (1275, 628), (1294, 648), (1300, 676), (1291, 692), (1281, 677), (1268, 661), (1256, 652)], (20, -70))                              # grey round the ends of the brows
        heal(a, [(758, 630), (790, 610), (822, 614), (822, 632), (804, 645), (786, 659), (770, 671), (757, 684), (744, 684), (750, 660)], (-20, -70))
        heal(a, [(996, 1117), (1050, 1117), (1050, 1131), (996, 1131)], (0, 22), 1.6, 99); heal(a, (966, 983, 7, 6), (-14, 12), 1.6, 99)                                       # pale bar under the lip, white speck at a nostril
    if who == 'rosa':
        tone(a, [(1240, 640), (1284, 640), (1284, 690), (1240, 676)], 6, .8, .2, s=5); heal(a, [(1266, 656), (1282, 643), (1303, 649), (1315, 673), (1310, 691), (1294, 690), (1274, 680)], (10, -80), 5)
        tone(a, [(766, 652), (800, 640), (810, 664), (776, 690)], 6, .8, .2, s=5); heal(a, [(746, 690), (754, 664), (770, 645), (786, 616), (802, 618), (802, 634), (790, 646), (780, 660), (776, 674), (764, 690)], (-10, -84), 5)
        tone(a, (1025, 737, 24, 16), 6, .8, .6, s=5)
    if who == 'samuel':
        for p in both([(784, 560), (840, 520), (915, 520), (930, 569), (930, 610), (860, 622), (795, 626), (770, 600)]): tone(a, p, 9, .75, .6, s=4)                            # blue-grey band with a sharp upper edge
        heal(a, [(990, 1117), (1056, 1117), (1056, 1129), (990, 1129)], (0, 20), 1.6, 99)
        for p in (1245, 842, 16, 16), (1215, 888, 50, 26): calm(a, p, 8, 3)
    if who == 'mei':
        heal(a, (1127, 1085, 8, 11), (30, 26), 1.6, 99)                                                                       # pale speck at a corner of the mouth
        for p in both([(1325, 480), (1420, 470), (1455, 560), (1440, 650), (1370, 655), (1330, 590)]): tone(a, p, 20, .7, .6, s=12)
    if who == 'tomas':
        heal(a, [(742, 664), (744, 640), (762, 616), (786, 604), (802, 612), (796, 632), (777, 652), (764, 663)], (-20, -80))
        for p in both((944, 787, 9, 9)): tone(a, p, 3, .8, 0, s=2)                                                            # yellow at the inner corners of the eyes
        for p in both((1240, 790, 62, 38)): tone(a, p, 14, .6, .3, s=8)                                                       # green below the eyes
        tone(a, (1126, 625, 13, 28), 5, .7, .7, s=3); calm(a, (1030, 1006, 80, 11), 4, 2, s=6)
        for p, f in ((1155, 1165, 22, 18), 6), ((868, 1168, 34, 18), 6), ((1023, 1126, 50, 14), 5), ((1116, 1186, 12, 16), 5): tone(a, p, f, .8, .75, s=3)                                # stubble that turned into bruises
        tone(a, (1023, 1206, 14, 32), 5, .8, .3, s=3)                                                                         # the cleft of his chin stays
def level(who, r):
    """The same crumbs in the height picture."""
    for p in NECK.get(who, []): calm(r, p, most=.8)
    if who == 'ingrid':
        calm(r, (905, 1148, 46, 36), most=1.2)
        for p in (LASH, flip(LASH)): calm(r, p, 2, .8)
def save(im, a, f): os.makedirs(os.path.dirname(f), exist_ok=True); Image.fromarray(np.clip(a + .5, 0, 255).astype(np.uint8).squeeze()).save(f, qtables=im.quantization, subsampling=JpegImagePlugin.get_sampling(im) if a.shape[2] == 3 else -1)
if __name__ == '__main__':
    old = '--mend' in sys.argv; args = [x for x in sys.argv[1:] if x != '--mend']; src, dst = args[:2]
    for who in args[2:] or (('arjun', 'ingrid', 'mei', 'rosa', 'samuel', 'tomas') if old else ('samuel', 'tomas', 'ingrid')):
        for kind, job in (('albedo', mend if old else fresh), *([('relief', level)] if old and (who in NECK or who == 'ingrid') else [])):
            im = Image.open(f'{src}/{who}/{kind}.jpg'); im.load(); a = np.atleast_3d(np.asarray(im).astype(np.float32)); job(who, a); save(im, a, f'{dst}/{who}/{kind}.jpg'); print(who, kind, os.path.getsize(f'{src}/{who}/{kind}.jpg'), os.path.getsize(f'{dst}/{who}/{kind}.jpg'))
