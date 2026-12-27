"""The 50 muscle groups of the panel, in its order, with the meshes of the source that belong to each (write "left" for {s}, or "right"), and where every muscle starts and ends (bones, for the direction of its fibres)."""
import re
GROUPS = [  # key, name in the panel, meshes, what we decided where the panel's name leaves it open
 ('neck_back', 'Back of neck', ['{S} splenius capitis', '{S} splenius cervicis', '{S} semispinalis capitis', '{S} semispinalis cervicis', '{S} longissimus capitis', '{S} longissimus cervicis', '{S} iliocostalis cervicis', '{S} multifidus cervicis', '{S} obliquus capitis inferior', '{S} obliquus capitis superior', '{S} rectus capitis posterior major', '{S} rectus capitis posterior minor'], ''),
 ('neck_front', 'Front of neck', ['{S} sternocleidomastoid', '{S} sternohyoid', '{S} sternothyroid', '{S} thyrohyoid', '{S} omohyoid'], 'sternocleidomastoid counted here (both together bend the neck forwards); the deep flexors longus colli and capitis are not in the source'),
 ('neck_side', 'Side of neck', ['{S} scalenus anterior', '{S} scalenus medius', '{S} scalenus posterior', '{S} levator scapulae'], 'levator scapulae counted here'),
 ('trapezius_upper', 'Upper trapezius', ['Descending part of {s} trapezius'], ''),
 ('supraspinatus', 'Supraspinatus', ['{S} supraspinatus'], ''),
 ('deltoid_front', 'Front deltoid', ['Clavicular part of {s} deltoid'], ''),
 ('deltoid_side', 'Side deltoid', ['Acromial part of {s} deltoid'], ''),
 ('deltoid_back', 'Back deltoid', ['Spinal part of {s} deltoid'], ''),
 ('infraspinatus', 'Infraspinatus', ['{S} infraspinatus muscle'], ''),
 ('teres_minor', 'Teres minor', ['{S} teres minor'], ''),
 ('subscapularis', 'Subscapularis', ['{S} subscapularis'], ''),
 ('teres_major', 'Teres major', ['{S} teres major'], ''),
 ('coracobrachialis', 'Coracobrachialis', ['{S} coracobrachialis'], ''),
 ('biceps', 'Biceps', ['Long head of {s} biceps brachii', 'Short head of {s} biceps brachii'], ''),
 ('brachialis', 'Brachialis', ['{S} brachialis'], ''),
 ('triceps', 'Triceps', ['Long head of {s} triceps brachii', 'Lateral head of {s} triceps brachii', 'Medial head of {s} triceps brachii', '{S} anconeus'], 'anconeus counted here'),
 ('brachioradialis', 'Brachioradialis', ['{S} brachioradialis'], ''),
 ('forearm_twist', 'Forearm twist', ['Humeral head of {s} pronator teres', 'Ulnar head of {s} pronator teres', '{S} pronator quadratus', '{S} supinator'], 'pronators and supinator'),
 ('forearm_inner', 'Inner forearm', ['{S} flexor carpi radialis', '{S} palmaris longus', 'Humeral head of {s} flexor carpi ulnaris', 'Ulnar head of {s} flexor carpi ulnaris', '{S} flexor digitorum superficialis', '{S} flexor digitorum superficialis (2)', '{S} flexor digitorum profundus', '{S} flexor pollicis longus'], 'all that bend wrist and fingers'),
 ('forearm_outer', 'Outer forearm', ['{S} extensor carpi radialis longus', '{S} extensor carpi radialis brevis', '{S} extensor digitorum', '{S} extensor digiti minimi', '{S} extensor carpi ulnaris', '{S} extensor carpi ulnaris (2)', '{S} extensor indicis', '{S} extensor pollicis longus', '{S} extensor pollicis brevis', '{S} abductor pollicis longus'], 'all that stretch wrist and fingers'),
 ('chest_upper', 'Upper chest', ['Clavicular part of {s} pectoralis major'], ''),
 ('chest_middle', 'Middle chest', ['Sternocostal part of {s} pectoralis major'], ''),
 ('chest_lower', 'Lower chest', ['Abdominal part of {s} pectoralis major', '{S} pectoralis minor'], 'pectoralis minor counted here (hidden under the others)'),
 ('serratus', 'Serratus', ['{S} serratus anterior'], ''),
 ('rhomboids', 'Rhomboids', ['{S} rhomboid major', '{S} rhomboid minor'], ''),
 ('trapezius_lower', 'Lower trapezius', ['Ascending part of {s} trapezius', 'Transverse part of {s} trapezius'], 'the middle (transverse) part counted here: it pulls the shoulder blade back, like its neighbours in the panel'),
 ('latissimus', 'Latissimus dorsi', ['{S} latissimus dorsi'], ''),
 ('erector', 'Erector spinae', ['{S} iliocostalis lumborum', '{S} iliocostalis thoracis', '{S} longissimus thoracis', '{S} spinalis thoracis', '{S} semispinalis thoracis', '{S} multifidus thoracis', '{S} multifidus lumborum', '{S} rotatores', '{S} posterior layer of thoracolumbar fascia'], 'with the tendon sheets over it (fascia and lumbar sheet of latissimus), so that its effort shows'),
 ('rectus_abdominis', 'Rectus abdominis', ['{S} rectus abdominis'], ''),
 ('oblique_outer', 'Outer oblique', ['{S} external oblique'], ''),
 ('oblique_inner', 'Inner oblique', ['{S} internal oblique', '{S} transversus abdominis'], 'transversus abdominis counted here'),
 ('quadratus_lumborum', 'Quadratus lumb.', ['{S} quadratus lumborum'], ''),
 ('iliopsoas', 'Iliopsoas', ['{S} psoas major', '{S} iliacus'], ''),
 ('gluteus_maximus', 'Gluteus maximus', ['{S} gluteus maximus'], ''),
 ('gluteus_medius', 'Gluteus medius', ['{S} gluteus medius', '{S} tensor fasciae latae'], 'tensor fasciae latae counted here (it lifts the thigh sideways too)'),
 ('gluteus_minimus', 'Gluteus minimus', ['{S} gluteus minimus'], ''),
 ('deep_rotators', 'Deep rotators', ['{S} piriformis', '{S} gemellus superior', '{S} gemellus inferior', '{S} obturator internus', '{S} obturator externus', '{S} quadratus femoris'], ''),
 ('rectus_femoris', 'Rectus femoris', ['{S} rectus femoris'], ''),
 ('vastus', 'Vastus', ['{S} vastus lateralis', '{S} vastus medialis', '{S} vastus intermedius'], ''),
 ('sartorius', 'Sartorius', ['{S} sartorius'], ''),
 ('adductor_longus', 'Adductor longus', ['{S} adductor longus', '{S} adductor brevis', '{S} pectineus', '{S} gracilis'], 'the short adductors and gracilis counted here'),
 ('adductor_magnus', 'Adductor magnus', ['{S} adductor magnus', '{S} adductor minimus'], ''),
 ('hamstrings', 'Hamstrings', ['{S} semimembranosus', '{S} semitendinosus', 'Long head of {s} biceps femoris'], ''),
 ('biceps_femoris_short', 'Short biceps fem.', ['Short head of {s} biceps femoris'], ''),
 ('gastrocnemius', 'Gastrocnemius', ['Medial head of {s} gastrocnemius', 'Lateral head of {s} gastrocnemius', '{S} plantaris'], 'plantaris counted here'),
 ('soleus', 'Soleus', ['{S} soleus'], ''),
 ('peroneus', 'Peroneus', ['{S} fibularis longus', '{S} fibularis brevis'], ''),
 ('tibialis_posterior', 'Tibialis posterior', ['{S} tibialis posterior', '{S} flexor digitorum longus', '{S} flexor hallucis longus'], 'the two long toe benders counted here: the panel has no group for them and they lie and work beside it'),
 ('tibialis_anterior', 'Tibialis anterior', ['{S} tibialis anterior'], ''),
 ('toe_lifters', 'Toe lifters', ['{S} extensor digitorum longus', '{S} extensor hallucis longus', '{S} fibularis tertius'], 'fibularis tertius counted here: it is the outer slip of the long toe lifter'),
]
# drawn, but without effort of their own
PASSIVE = {'tendon': ['{S} calcaneal tendon', '{S} iliotibial tract', 'Linea alba'], 'muscle': ['External intercostal muscle', '{S} subclavius', '{S} serratus posterior superior', '{S} serratus posterior inferior', '{S} popliteus']}
def meshes(m, side): return m.replace('{s}', side).replace('{S}', side.capitalize())
# where a muscle starts and ends: patterns of bones; 'y' = simply from below upwards, 'x' = from the middle outwards
R = [(r'splenius capitis', 'cervical|thoracic', 'occipital|temporal'), (r'splenius cervicis|levator scap', 'y', ''), (r'semispinalis|longissimus|iliocostalis|multifidus|rotatores|spinalis', 'y', ''), (r'capitis', 'y', ''), (r'sternocleido', 'manubrium|clavicle', 'temporal|occipital'), (r'hyoid|sternothyroid', 'y', ''), (r'scalen', 'y', ''),
 (r'descending part.*trapezius', 'occipital|cervical', 'clavicle|scapula'), (r'transverse part.*trapezius|ascending part.*trapezius', 'thoracic vertebra|seventh cervical', 'scapula|clavicle'), (r'supraspinatus|infraspinatus|subscapularis|teres', 'scapula', 'humerus'), (r'clavicular part.*deltoid', 'clavicle', 'humerus'), (r'deltoid', 'scapula', 'humerus'), (r'coracobrach', 'scapula', 'humerus'),
 (r'biceps brachii', 'scapula', 'radius|ulna'), (r'long head.*triceps', 'scapula', 'ulna'), (r'triceps|brachialis', 'humerus', 'ulna'), (r'anconeus', 'humerus', 'ulna'), (r'brachioradialis', 'humerus', 'radius'), (r'pronator teres', 'humerus|ulna', 'radius'), (r'pronator quad', 'ulna', 'radius'), (r'supinator', 'humerus|ulna', 'radius'), (r'flexor (carpi|digit|poll)|palmaris|extensor (carpi|digiti|digitorum$|digitorum \(|indicis|poll)|abductor poll|extensor digitorum$', '-y', ''),
 (r'clavicular part.*pectoralis', 'clavicle', 'humerus'), (r'sternocostal part.*pectoralis', 'sternum|manubrium|costal|rib', 'humerus'), (r'abdominal part.*pectoralis', 'costal|rib|xiphoid|sternum', 'humerus'), (r'pectoralis minor', 'rib', 'scapula'), (r'serratus anterior', 'rib', 'scapula'), (r'serratus posterior', 'vertebra', 'rib'), (r'subclavius', 'rib|costal', 'clavicle'), (r'rhomboid', 'vertebra', 'scapula'), (r'latissimus', 'vertebra|sacrum|hip bone', 'humerus'), (r'fascia$', 'y', ''),
 (r'rectus abdominis', 'y', ''), (r'external oblique', 'rib', 'hip bone'), (r'internal oblique', 'hip bone', 'rib'), (r'transversus abd', 'x', ''), (r'quadratus lumb', 'hip bone', 'rib|vertebra'), (r'psoas', 'vertebra', 'femur'), (r'iliacus', 'hip bone', 'femur'), (r'gluteus maximus', 'sacrum|hip bone', 'femur'), (r'gluteus|piriformis|gemellus|obturator|quadratus femoris', 'hip bone|sacrum', 'femur'), (r'tensor fasc', '-y', ''),
 (r'rectus femoris', 'hip bone', 'patella|tibia'), (r'vastus', 'femur', 'patella|tibia'), (r'sartorius|gracilis', 'hip bone', 'tibia'), (r'adductor|pectineus', 'hip bone', 'femur'), (r'semimem|semitend|long head.*biceps fem', 'hip bone', 'tibia|fibula'), (r'short head.*biceps fem', 'femur', 'fibula|tibia'), (r'gastroc|plantaris|soleus|calcaneal|fibularis|tibialis|(digitorum|hallucis) longus|iliotibial', '-y', ''), (r'popliteus', 'femur', 'tibia'), (r'linea alba', 'y', ''), (r'intercostal', '-y', '')]
def ends(name): l = name.lower(); return next(((a, b) for r, a, b in R if re.search(r, l)), None)
if __name__ == '__main__':
    import json; from parts import HIDDEN; from place import A; P = json.load(open(A + '/out/source.json')); N = {p['name']: p for p in P}; used = set(); assert len(GROUPS) == 50; out = []
    for k, t, m, note in GROUPS:
        r = dict(key=k, name=t, left=[meshes(q, 'left') for q in m], right=[meshes(q, 'right') for q in m]); out.append(dict(r, note=note) if note else r)
        for s in ('left', 'right'):
            for q in r[s]: assert q in N, q; assert q not in used; used.add(q)
    for v in PASSIVE.values():
        for q in v:
            for s in ('left', 'right'): q_ = meshes(q, s); assert q_ in N, q_; used.add(q_)
    rest = [p['name'] for p in P if p['layer'] != 'skeleton' and p['name'] not in used]; print('groups', len(out), 'meshes', len(used), '| hidden under the skin of head, hands and feet:', sum(bool(HIDDEN.search(n)) for n in rest), '| forgotten:', [n for n in rest if not HIDDEN.search(n)]); print('no ends:', [n for n in used if not ends(n)])
    json.dump(dict(groups=out, passive={k: [meshes(q, s) for q in v for s in (('left', 'right') if '{' in q else ('left',))] for k, v in PASSIVE.items()}, hidden=[n for n in rest if HIDDEN.search(n)]), open(A + '/out/groups.json', 'w'), indent=1)
