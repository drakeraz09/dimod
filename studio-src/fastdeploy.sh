#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
DIMOD_SKIP_FRONTEND=1 ./redeploy.sh
rsync -a --checksum --exclude '*.br' --exclude '*.gz' build/ ../frontend/dist/studio/
node -e "
const fs = require('fs'), path = require('path'), zlib = require('zlib')
const ext = new Set(['.js', '.css', '.html', '.json', '.svg', '.xml', '.txt', '.ttf', '.otf'])
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
let n = 0
for (const f of walk('../frontend/dist/studio')) {
  if (!ext.has(path.extname(f)) || (fs.existsSync(f + '.br') && fs.statSync(f + '.br').mtimeMs >= fs.statSync(f).mtimeMs)) continue
  const src = fs.readFileSync(f)
  fs.writeFileSync(f + '.gz', zlib.gzipSync(src, { level: 9 }))
  fs.writeFileSync(f + '.br', zlib.brotliCompressSync(src, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 10 } }))
  n++
}
console.log('recompressed', n)
"
(cd ../frontend && node scripts/desktop-manifest.cjs)
