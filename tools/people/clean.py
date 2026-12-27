"""Small stains in the skin pictures of the people behind the Random button: python3 tools/people/clean.py <in people dir> <out people dir> [ids...]
Already done in assets/people; run it on the pictures of the commit before, never twice. No ids: everybody it has places for. The tools are those of retouch.py: the broad colour of a place moves towards the skin around it, pores and freckles stay.
Places are in pixels of the 2048 picture; low x is the person's right half."""
import os, sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
from retouch import area, calm, cap, flip, heal, low, save, tone
both = lambda p: (p, flip(p))
FACE = [(800, 350), (1250, 350), (1290, 560), (1304, 700), (1290, 900), (1230, 1060), (1190, 1236), (860, 1236), (826, 1060), (770, 960), (744, 900), (752, 700), (756, 560)]
NOSE = [(1014, 742), (1036, 740), (1056, 752), (1058, 772), (1048, 800), (1044, 900), (1040, 944), (1006, 944), (996, 912), (996, 860), (1004, 800)]
def sticks(a, lo, hi):
    """Takes out short straight strokes that stand out by more than lo to hi, everywhere but in the face itself."""
    d = low(a, .8) - low(a, 8); n = np.sqrt((d * d).mean(2)); m = np.clip((n - lo) / (hi - lo), 0, 1); m = np.minimum(1, G(m, 1.3) * 1.8); w, f = area(FACE, 14, 50); m[w] *= 1 - f; m[:160] = 0; m[:260, 1700:] = 0; a -= d * m[..., None] * .92
def skin(who, a):
    if who == 'anjali':   # brown smudges beside the smile lines; the lines themselves stay
        tone(a, [(812, 992), (838, 976), (868, 966), (888, 962), (889, 985), (884, 1004), (876, 1026), (866, 1042), (834, 1042), (812, 1022)], 6, .85, .95, s=4)
        tone(a, [(1166, 1000), (1172, 986), (1200, 976), (1240, 982), (1264, 1000), (1262, 1024), (1236, 1044), (1200, 1048), (1184, 1040), (1174, 1022)], 6, .85, .95, s=4)
        tone(a, [(884, 950), (902, 932), (906, 950), (898, 980), (888, 1000), (884, 980)], 4, .7, .6, s=4); calm(a, (850, 1008, 38, 34), 8, 3.5); calm(a, (1214, 1012, 46, 32), 8, 3.5)
        for p in (767, 1000, 14, 18), (1279, 999, 12, 14): tone(a, p, 5, .7, .7, s=4)
    if who == 'freya':
        heal(a, [(1226, 744), (1238, 734), (1240, 720), (1256, 714), (1280, 724), (1296, 742), (1292, 762), (1272, 774), (1244, 770), (1226, 766)], (24, 70), 3)   # smear at the outer corner of the eye
        heal(a, NOSE, (-56, 0), 5, 99)   # red line down the nose
        for p in both([(1078, 650), (1096, 612), (1150, 596), (1236, 596), (1256, 624), (1250, 652), (1204, 648), (1160, 654), (1122, 668), (1092, 694), (1076, 700)]): cap(a, p, 6, .01, .3)   # orange above the brow
        cap(a, [(1206, 668), (1240, 666), (1250, 684), (1236, 700), (1212, 690)], 4, .02, .2)
        tone(a, (1022, 500, 60, 66), 14, .6, .8, s=4); tone(a, (1112, 530, 46, 60), 14, .5, .6, s=5); tone(a, (950, 500, 70, 50), 14, .5, .6, s=5)   # pale blotch of the forehead, and the dark rim it had
        for p in both([(836, 822), (858, 812), (890, 806), (912, 806), (940, 800), (948, 816), (926, 838), (892, 858), (860, 858), (838, 842)]): tone(a, p, 6, .75, .6, s=5)   # violet under the eyes
        for p in (880, 1118, 28, 40), (1180, 1112, 30, 38), (1104, 1016, 34, 20): tone(a, p, 9, .7, .4, s=7)   # olive beside the mouth, orange above it
        tone(a, [(1160, 686), (1184, 670), (1226, 676), (1240, 698), (1222, 708), (1196, 700), (1164, 700)], 5, .75, .5, s=4)  # and on one lid
    if who == 'frank':
        for p in both([(842, 640), (858, 612), (900, 606), (946, 614), (962, 642), (956, 672), (930, 676), (900, 656), (860, 654)]): cap(a, p, 7, .05, .4)   # orange above the brows
        for p in both([(834, 694), (850, 684), (884, 686), (900, 700), (890, 712), (850, 712)]): cap(a, p, 4, .02, .3)
        for p in both([(896, 700), (930, 700), (966, 700), (964, 722), (938, 728), (906, 716)]): cap(a, p, 5, .04, .5)
        cap(a, [(1080, 640), (1110, 632), (1120, 650), (1100, 684), (1078, 684)], 5, .04, .3); cap(a, [(1180, 628), (1216, 628), (1240, 660), (1216, 672), (1186, 652)], 5, .05, .3)
    if who == 'walter':
        for p in both([(886, 672), (920, 668), (962, 674), (968, 700), (950, 716), (912, 712), (888, 696)]): cap(a, p, 6, .02, .3)   # orange where the brows begin
        for p in both([(774, 660), (800, 640), (836, 648), (836, 690), (800, 700), (776, 690)]): cap(a, p, 6, .01, .4)   # brown where they end
    if who == 'marco':
        for p in [(764, 880), (800, 868), (842, 880), (842, 960), (836, 1040), (822, 1120), (776, 1120), (764, 1000)], [(1222, 870), (1262, 862), (1304, 880), (1306, 1000), (1300, 1114), (1246, 1120), (1226, 1040), (1216, 960)]: calm(a, p, 10, 2, s=9)   # dark scratches on the cheeks
    if who == 'paul':
        tone(a, [(1196, 1040), (1198, 960), (1216, 900), (1250, 866), (1280, 846), (1296, 860), (1294, 892), (1262, 912), (1232, 936), (1222, 980), (1218, 1040), (1206, 1056), (1194, 1052)], 6, .85, .95, s=3)   # pink scar on one cheek
        heal(a, [(1240, 1106), (1258, 1086), (1266, 1096), (1260, 1130), (1246, 1146), (1236, 1138)], (34, 0), 4, 99)   # nick below it
        heal(a, [(996, 1040), (1002, 1006), (1016, 998), (1030, 1002), (1026, 1026), (1012, 1048)], (34, 6), 4, 99)   # spot between nose and lip
    if who == 'kenji': sticks(a, 2.1, 3.4)   # crossed strokes on temples, cheeks and neck
def height(who, r):
    """The same places in the height picture."""
    if who == 'freya':
        heal(r, NOSE, (-56, 0), 5, 99)
        calm(r, (1000, 486, 60, 40), 12, 1)
    if who == 'paul':
        heal(r, [(1234, 1106), (1254, 1086), (1272, 1090), (1264, 1130), (1246, 1152), (1230, 1144)], (40, 0), 4, 99); heal(r, [(990, 1044), (998, 1004), (1014, 996), (1046, 1000), (1046, 1034), (1012, 1050)], (0, 62), 4, 99)
    if who == 'marco':
        for p in both([(764, 880), (800, 868), (842, 880), (842, 960), (836, 1040), (822, 1120), (776, 1120), (764, 1000)]): calm(r, p, 10, 1, s=9)
    if who == 'kenji': sticks(r, .7, 1.3)
if __name__ == '__main__':
    src, dst, *who = sys.argv[1:]
    for w in who or ('anjali', 'freya', 'frank', 'walter', 'marco', 'paul', 'kenji'):
        for kind, job in ('albedo', skin), *([('relief', height)] if w in ('freya', 'paul', 'marco', 'kenji') else []):
            im = Image.open(f'{src}/{w}/{kind}.jpg'); im.load(); a = np.atleast_3d(np.asarray(im).astype(np.float32)); job(w, a); f = f'{dst}/{w}/{kind}.jpg'; save(im, a, f); print(w, kind, os.path.getsize(f'{src}/{w}/{kind}.jpg'), os.path.getsize(f))
