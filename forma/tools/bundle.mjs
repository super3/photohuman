// Vite builds one JS entrypoint and one stylesheet. Inline assets so that loading
// via file:// requires neither a local server nor access to a remote CDN.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const root = 'dist',
  read = (p) => readFileSync(join(root, p), 'utf8')
const assets = {}
const mime = {
  webp: 'image/webp',
  svg: 'image/svg+xml',
  js: 'text/javascript',
  wasm: 'application/wasm',
  mp4: 'video/mp4',
}
for (const name of [
  'forma.svg',
  ...['models', 'thumbs', 'vision'].flatMap((dir) =>
    readdirSync(join(root, dir)).map((f) => dir + '/' + f),
  ),
]) {
  const enc = readFileSync(join(root, name)).toString('base64')
  assets[name] = 'data:' + (mime[name.split('.').pop()] || 'application/octet-stream') + ';base64,' + enc
}
let html = read('index.html')
const script = read(html.match(/<script [^>]*src="\.\/([^"]+)"/)[1])
const style = read(html.match(/<link rel="stylesheet" [^>]*href="\.\/([^"]+)"/)[1])
const notes = readFileSync('public/THIRD-PARTY.txt', 'utf8')
html = html
  .replace(/<script [^>]*src="[^"]+"><\/script>/, '')
  .replace(/<link rel="stylesheet" [^>]*>/, () => '<style>' + style + '</style>')
  .replace('./forma.svg', assets['forma.svg'])
  .replace(
    '</body>',
    () =>
      '<script>window.FORMA_ASSETS=' +
      JSON.stringify(assets) +
      '</script>\n<script type="module">' +
      script.replaceAll('</script', '<\\/script') +
      '</script>\n<script type="text/plain" id="licenses">' +
      notes.replaceAll('</script', '<\\/script') +
      '</script>\n</body>',
  )
writeFileSync('Forma.html', html)
