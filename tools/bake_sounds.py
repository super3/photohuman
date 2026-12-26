"""Marks where a phoneme recogniser hears every sound of the clips made by `bake_sounds.mjs speak`: bake_sounds.py <folder>. Needs torch, transformers and scipy.
Model: facebook/wav2vec2-lv-60-espeak-cv-ft (Apache 2.0, 1.3 GB), used offline only."""
import glob, json, sys
import numpy as np, torch
from scipy.signal import resample_poly
from transformers import Wav2Vec2ForCTC
from huggingface_hub import hf_hub_download

NAME = sys.argv[2] if len(sys.argv) > 2 else 'facebook/wav2vec2-lv-60-espeak-cv-ft'
V = json.load(open(f'{NAME}/vocab.json' if len(sys.argv) > 2 else hf_hub_download(NAME, 'vocab.json')))
# our symbols -> the recogniser's; the first ones that exist are used
SAME = {'A': ['eɪ', 'e'], 'I': ['aɪ', 'a'], 'O': ['oʊ', 'əʊ', 'o'], 'Q': ['əʊ', 'oʊ'], 'W': ['aʊ'], 'Y': ['ɔɪ', 'oɪ'], 'T': ['ɾ', 't', 'd'], 'ᵊ': ['ə', 'ɐ'], 'ʤ': ['dʒ'], 'ʧ': ['tʃ'], 'ɹ': ['ɹ', 'ɚ', 'ɑːɹ', 'ɔːɹ', 'oːɹ', 'ɛɹ', 'ɪɹ', 'ʊɹ'], 'ɜ': ['ɜː', 'ɚ', 'ɜ'], 'i': ['iː', 'i', 'ɪ'], 'u': ['uː', 'u', 'ʊ'], 'ɑ': ['ɑː', 'ɑ', 'ɑːɹ', 'ɒ'], 'ɔ': ['ɔː', 'ɔ', 'oːɹ', 'ɔːɹ', 'oː'], 'ɒ': ['ɒ', 'ɔ', 'ɑː', 'ʌ'], 'ɐ': ['ɐ', 'ə', 'ʌ'], 'ə': ['ə', 'ɐ', 'ɚ', 'ᵻ', 'ʌ'], 'ɛ': ['ɛ', 'ɛɹ', 'eː'], 'a': ['æ', 'a'], 'æ': ['æ', 'a'], 'ɪ': ['ɪ', 'ᵻ', 'i', 'ɪɹ'], 'ʊ': ['ʊ', 'u', 'ʊɹ'], 'ʌ': ['ʌ', 'ɐ', 'ə'], 'l': ['l', 'əl', 'ɫ'], 't': ['t', 'ɾ'], 'ᵻ': ['ᵻ', 'ɪ']}


def marks(L, sounds):
    """CTC alignment: first and last frame of the spike of every sound, and how sure the recogniser is."""
    ids = [[V[a] for a in SAME.get(s, [s]) if a in V] for s in sounds]
    T, n = len(L), len(ids); S = 2 * n + 1; em = np.empty((T, S)); em[:, 0::2] = L[:, [V['<pad>']]]; em[:, 1::2] = np.stack([L[:, i].max(1) for i in ids], 1)
    twice = np.array([k > 1 and k % 2 == 1 and sounds[k // 2] == sounds[k // 2 - 1] for k in range(S)]); d = np.full(S, -1e9); d[:2] = em[0, :2]; back = np.zeros((T, S), np.int8)
    for t in range(1, T):
        one = np.r_[-1e9, d[:-1]]; two = np.r_[-1e9, -1e9, d[:-2]]; two[0::2] = -1e9; two[twice] = -1e9; Q = np.stack([d, one, two]); back[t] = Q.argmax(0); d = Q.max(0) + em[t]
    s = S - 1 if d[-1] > d[-2] else S - 2; way = [s]
    for t in range(T - 1, 0, -1): s -= int(back[t][s]); way.append(s)
    way = np.array(way[::-1]); return [(f[0], f[-1] + 1, em[f, 2 * k + 1].mean()) for k in range(n) for f in [np.where(way == 2 * k + 1)[0]]]


model = Wav2Vec2ForCTC.from_pretrained(NAME, torch_dtype=torch.float32).eval()
for f in sorted(glob.glob(sys.argv[1] + '/*.json')):
    j = json.load(open(f)); x = resample_poly(np.fromfile(f[:-5] + '.f32', '<f4'), 2, 3).astype('f4')
    with torch.inference_mode(): L = model(torch.tensor((x - x.mean()) / (x.std() + 1e-7))[None]).logits[0].log_softmax(-1).numpy().astype('f8')
    h = len(x) / 16000 / len(L); j['marks'] = [[round(a * h, 3), round(b * h, 3), round(float(p), 2)] for a, b, p in marks(L, j['sounds'])]; json.dump(j, open(f, 'w')); print(f, flush=True)
