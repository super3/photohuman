# Reference portraits

Eight people who do not exist, as better starting pictures for the people in the app. Mei and Ingrid in the app are made from theirs; the others are not used yet, and Rosa, Samuel and Tomas still come from `../source/`.

| | | | |
|---|---|---|---|
| ![Jun](jun.jpg) Jun, 21 | ![Ama](ama.jpg) Ama, 22 | ![Oliver](oliver.jpg) Oliver, 25 | ![Mei](mei.jpg) Mei, 27 |
| ![Ingrid](ingrid.jpg) Ingrid, 31 | ![Rohan](rohan.jpg) Rohan, 44 | ![Ewa](ewa.jpg) Ewa, 55 | ![Samuel](samuel.jpg) Samuel, 64 |

- **How they were made**: with MiniMax H3 Image in its [app on Hugging Face](https://huggingface.co/spaces/MiniMaxAI/minimax-h3-image), from words only. No photo and no earlier portrait went in. `prompts.json` has the settings, and the prompt and seed of each.
- **Format**: 2496 x 3360, uncropped and not retouched, saved as JPEG at quality 95 without colour subsampling.
- **Samuel** shares the name, the age and the kind of hair with the one in the app, but has a new face.
- **They smile a little.** The app adds expressions to a face at rest, so a head fitted to these pictures needs the smile taken out, or the front view below.

## Four views

Each of them from the front, the left, the right and the back in one picture, `<name>-views.jpg`.

| | |
|---|---|
| ![Jun from four sides](jun-views.jpg) Jun | ![Ama from four sides](ama-views.jpg) Ama |
| ![Oliver from four sides](oliver-views.jpg) Oliver | ![Mei from four sides](mei-views.jpg) Mei |
| ![Ingrid from four sides](ingrid-views.jpg) Ingrid | ![Rohan from four sides](rohan-views.jpg) Rohan |
| ![Ewa from four sides](ewa-views.jpg) Ewa | ![Samuel from four sides](samuel-views.jpg) Samuel |

- **How they were made**: with the same app, from words and the person's own portrait above. The prompts and seeds are under `views` in `prompts.json`.
- **Format**: 6272 x 2688, each view about a quarter of the width, saved like the portraits.
- **The face is at rest.** Only Oliver, Rohan and Ewa keep a hint of a smile.
- **Use them for the shape** of the head, the ears and the hair. Moles and freckles are not in exactly the same places in every view, so take the skin of the face from the front. The left and right views can be given to the app as side photos (`src/photo/sides.js`).
