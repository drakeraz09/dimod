#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
DIMOD_SKIP_FRONTEND=1 ./redeploy.sh
node -e "
const fs = require('fs'), path = require('path'), zlib = require('zlib')
const ext = new Set(['.js', '.css', '.html', '.json', '.svg', '.xml', '.txt', '.ttf', '.otf'])
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
let n = 0
for (const f of walk('build')) {
  if (!ext.has(path.extname(f)) || (fs.existsSync(f + '.br') && fs.statSync(f + '.br').mtimeMs >= fs.statSync(f).mtimeMs)) continue
  const src = fs.readFileSync(f), live = path.join('../frontend/dist/studio', path.relative('build', f))
  if (fs.existsSync(live + '.br') && fs.existsSync(live + '.gz') && fs.existsSync(live) && src.equals(fs.readFileSync(live))) {
    fs.copyFileSync(live + '.gz', f + '.gz')
    fs.copyFileSync(live + '.br', f + '.br')
    continue
  }
  fs.writeFileSync(f + '.gz', zlib.gzipSync(src, { level: 9 }))
  fs.writeFileSync(f + '.br', zlib.brotliCompressSync(src, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 10 } }))
  n++
}
console.log('recompressed', n)
"
# html + build-info go last so nothing points at a script before it (and its .br) is live
rsync -a --checksum --exclude '*.html' --exclude '*.html.br' --exclude '*.html.gz' --exclude 'build-info.json*' build/ ../frontend/dist/studio/
rsync -a --checksum build/ ../frontend/dist/studio/
(cd ../frontend && node scripts/desktop-manifest.cjs)
