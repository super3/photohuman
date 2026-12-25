"""Makes flat-lit "scan" photos of people who do not exist with FLUX.2 [klein] 4B (Apache 2.0), on the CPU.
usage: scan.py outdir [ids...]     env HE_KLEIN = model folder, HE_THREADS. Photos: <id>_front.png, <id>_left.png, <id>_right.png"""
import os, sys, time, gc, torch
from diffusers import Flux2KleinPipeline
from PIL import Image
M = os.environ.get('HE_KLEIN') or os.path.join(os.environ.get('HE_MODELS') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'models'), 'klein'); torch.set_num_threads(int(os.environ.get('HE_THREADS', 4))); W, H = 832, 1024
CAST = {
 'samuel': ('a 64 year old Black man with deep brown skin, broad nose, full cheeks, kind heavy-lidded eyes, forehead lines and crow\'s feet, clear even complexion', 11),
 'ingrid': ('a 31 year old Scandinavian woman with very fair skin, natural freckles across nose and cheeks, high cheekbones, straight nose and pale pink lips', 21),
 'mei': ('a 27 year old East Asian woman with light even skin, soft oval face, small nose and natural full lips', 31),
 'arjun': ('a 34 year old Indian man with medium brown skin, strong jaw, straight prominent nose and slightly dark under-eyes', 41),
 'rosa': ('a 53 year old Latina woman with olive tan skin, warm round face, smile lines, fine wrinkles around the eyes and soft jawline', 51),
 'amara': ('a 28 year old West African woman with very dark smooth skin, wide cheekbones, broad nose and full lips', 61),
 'tomas': ('a 46 year old Central European man with ruddy weathered fair skin, long face, crooked nose, visible pores, frown lines and a cleft chin', 71),
 'kenji': ('a 73 year old Japanese man with thin wrinkled skin, sagging cheeks, deep forehead lines, two or three faint age spots and thin lips', 81),
}
LOOK = ('completely bald smooth shaved head, clean-shaven face, no eyebrows, no makeup, neutral relaxed expression, mouth closed, eyes open looking straight ahead. '
        'Flat, even, shadowless cross-polarized light from all sides, completely matte dry powdered skin without any highlights or shine, plain mid grey background, bare neck and shoulders. Extremely detailed natural skin with fine pores, no moles, slight natural asymmetry. '
        '85mm lens, whole head including the top and both ears inside the frame, everything in sharp focus.')
FRONT = lambda d: f'Photogrammetry skin scan photo of {d}. Exact front view, head upright and level, facing the camera. {LOOK}'
TURN = {'left': 'Same person, same bald head, same skin, same neutral expression, same flat shadowless lighting, same matte skin without shine, same grey background, same distance. The head is now turned 50 degrees toward the right edge of the picture, three-quarter view, showing the cheek, the side of the head and one full ear. Extremely detailed natural skin texture, sharp focus.',
        'right': 'Same person, same bald head, same skin, same neutral expression, same flat shadowless lighting, same matte skin without shine, same grey background, same distance. The head is now turned 50 degrees toward the left edge of the picture, three-quarter view, showing the cheek, the side of the head and one full ear. Extremely detailed natural skin texture, sharp focus.'}
def main(out, ids, views=('front', 'left', 'right'), seeds=None):
    os.makedirs(out, exist_ok=True); jobs = [(i, v) for v in views for i in ids if not os.path.exists(f'{out}/{i}_{v}.png')]; emb = f'{out}/prompts.pt'; E = torch.load(emb) if os.path.exists(emb) else {}
    need = {FRONT(CAST[i][0]) for i, v in jobs if v == 'front'} | {TURN[v] for i, v in jobs if v != 'front'}; need = [p for p in need if p not in E]
    if need:
        t = time.time(); p = Flux2KleinPipeline.from_pretrained(M, transformer=None, vae=None, torch_dtype=torch.bfloat16)
        with torch.no_grad():
            for q in need: E[q] = p.encode_prompt(q, device='cpu')[0].clone()
        torch.save(E, emb); del p; gc.collect(); print('prompts %.0fs' % (time.time() - t), flush=True)
    p = Flux2KleinPipeline.from_pretrained(M, text_encoder=None, tokenizer=None, torch_dtype=torch.bfloat16); p.set_progress_bar_config(disable=True)
    for i, v in jobs:
        t = time.time(); q = FRONT(CAST[i][0]) if v == 'front' else TURN[v]; ref = {} if v == 'front' else dict(image=[Image.open(f'{out}/{i}_front.png').convert('RGB')]); st = []
        with torch.inference_mode(): im = p(prompt_embeds=E[q], width=W, height=H, num_inference_steps=4, guidance_scale=1., generator=torch.Generator().manual_seed((seeds or {}).get(i, CAST[i][1]) + len(v)), callback_on_step_end=lambda a, k, tt, d: (st.append(round(time.time() - t)), d)[1], **ref).images[0]
        im.save(f'{out}/{i}_{v}.png'); print(i, v, '%.0fs' % (time.time() - t), st, flush=True)
if __name__ == '__main__': main(sys.argv[1], sys.argv[2:] or list(CAST))
