import { build } from 'esbuild'
import { mkdirSync, copyFileSync } from 'node:fs'
import './runtime.mjs'
import './ocr-assets.mjs'
import './embedding-assets.mjs'
const folder = '.work/stagev2/择境/程序'
mkdirSync(folder, { recursive: true })
const result = await build({
  entryPoints: ['src/backend/main.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node24',
  outfile: folder + '/service.cjs',
  charset: 'utf8',
  legalComments: 'external',
  minify: !process.argv.includes('--debug'),
  metafile: true,
  external: ['onnxruntime-node', 'pdfjs-dist/*', 'tesseract.js', '@napi-rs/canvas'],
})
if (Object.keys(result.metafile.inputs).some(p => /\/(react|react-dom|lucide-react|ui)\//.test(p)))
  throw Error('分析服务意外引入了网页组件。')
copyFileSync('../推演资料/来稿流水.json', folder + '/corpus.json')
copyFileSync('.work/node.exe', folder + '/node.exe')
copyFileSync('.work/LICENSE', folder + '/Node-LICENSE.txt')
