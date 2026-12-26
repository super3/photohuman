// What src/acting/voice.core.js uses of the Phonon runtime. Copy this file into phonon-31m/ of https://github.com/blixt/phonon (commit 592d1985b760) and run there:
//   npx esbuild phonon.ts --bundle --format=esm --target=es2022 --define:__PROFILE__=false --outfile=phonon.js
// then put phonon.js (with the comment at its top), dist/cpu/*.wasm, LICENSE and NOTICE into vendor/phonon/.
export { unpackModel, withoutWeights, readVoice } from "./src/checkpoint";
export { CpuGraph, instantiate, simdLevel } from "./src/cpu";
export { GpuGraph } from "./src/gpu";
export { PhononEngine } from "./src/engine";
export { Tokenizer } from "./src/tokenizer";
export { WordTimes } from "./src/timing";
