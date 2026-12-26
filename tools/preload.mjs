// Writes the list of program files into index.html, so the browser asks for all of them at once instead of finding them one import after the other (that costs a trip to the server per level).
// Run it after adding, renaming or removing a file under src/: node tools/preload.mjs. A list that is out of date does no harm, the start only takes longer.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), read = f => fs.readFileSync(path.join(root, f), 'utf8'), found = new Set();
const visit = f => { if (found.has(f)) return; found.add(f); for (const m of read(f).matchAll(/^\s*(?:import|export)\s(?:[^;'"]*?\sfrom\s*)?['"](\.[^'"]+)['"]/gm)) visit(path.posix.join(path.posix.dirname(f), m[1])); };
visit('src/ui/main.js'); visit('src/assemble.js'); // and what assemble.js brings in by itself
for (const m of read('src/assemble.js').match(/MODULES = \{([^}]*)\}/)[1].matchAll(/'\.\/([^']+)'/g)) visit('src/' + m[1]);
const list = [...found].map(f => `<link rel="modulepreload" href="${f}">`).join(''), html = read('index.html'), old = /(<link rel="modulepreload"[^>]*>)+/, put = old.test(html) ? html.replace(old, list) : html.replace('</head>', list + '\n</head>');
if (put !== html) fs.writeFileSync(path.join(root, 'index.html'), put); console.log(`${found.size} files, ${put === html ? 'the list was right' : 'index.html changed'}`);
