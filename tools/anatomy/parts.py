"""Which bone or cartilage of the source belongs to which segment of bones.py, and which joint of ours carries it."""
import re
# muscles that lie where head, hands and feet keep their skin: never seen, left out
HIDDEN = re.compile(r'orbicularis|anguli oris|oculi|frontalis|zygomaticus|labii|risorius|mentalis|procerus|nasalis|corrugator|temporalis|masseter|pterygoid|lumbrical|interosse|of (left|right) (foot|hand)$|brevis of|(abductor|flexor|adductor|extensor) (pollicis brevis|hallucis brevis|digitorum brevis|hallucis$|pollicis$)|(flexor|adductor) (hallucis brevis|pollicis brevis)|abductor hallucis|opponens|adductor (hallucis|pollicis)|retinaculum', re.I)
KEEP = re.compile(r'extensor pollicis brevis', re.I)
class _H:
    def __init__(s, a, b): s.a, s.b = a, b
    def search(s, n): return s.a.search(n) and not s.b.search(n)
HIDDEN = _H(HIDDEN, KEEP)
D = {'thumb': 'thumb', 'index': 'index', 'middle': 'middle', 'ring': 'ring', 'little': 'pinky'}
def segment(n):
    l = n.lower()
    if re.search('patella|tibia|fibula', l): return 'tibia'
    if 'femur' in l: return 'femur'
    if 'metatarsal' in l or re.search('calcaneus|talus|navicular|cuneiform|cuboid', l): return 'foot'
    if 'phalanx' in l and 'toe' in l: return 'toes'
    if 'phalanx' in l: f = next(v for k, v in D.items() if k in l.replace('middle phalanx', '')); return f + ('_1' if 'proximal' in l else '_3' if 'distal' in l else '_2') if f != 'thumb' else ('thumb_2' if 'proximal' in l else 'thumb_3')
    if 'first metacarpal' in l: return 'thumb_1'
    if 'metacarpal' in l or re.search('scaphoid|lunate|pisiform|hamate|capitate|trapezium|trapezoid|triquetr', l): return 'hand'
    for k in ('humerus', 'ulna', 'radius', 'clavicle', 'scapula'):
        if k in l: return k
    if re.search('hip bone|sacrum|coccyx', l): return 'pelvis'
    if 'lumbar' in l: return 'lumbar'
    if 'cervical' in l or re.search('atlas|axis', l): return 'neck'
    if re.search(r'thoracic|\brib\b|costal|sternum|manubrium|xiphoid', l): return 'thorax'
    return 'head'
