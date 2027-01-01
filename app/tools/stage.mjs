import fs from 'node:fs'
import path from 'node:path'
import { checkBuildInput, digest, verifyStage } from './privacy.ts'

const output = path.resolve('.work/stagev2/择境')
const root = path.join(output, '程序')
const mkdir = dir => fs.mkdirSync(dir, { recursive: true })
const manifest = new Map()
const written = new Set([
  '启动择境.exe',
  '启动后端.exe',
  '体验万条案例.exe',
  ...[
    'node.exe',
    'service.cjs',
    'service.cjs.LEGAL.txt',
    'Node-LICENSE.txt',
    'corpus.json',
    '第三方许可.txt',
  ].map(f => '程序/' + f),
])
function copy(src, dest) {
  if (!path.resolve(dest).startsWith(output + path.sep)) throw Error('Invalid stage destination')
  mkdir(path.dirname(dest))
  const rel = path.relative(output, dest).split(path.sep).join('/')
  checkBuildInput(rel, src)
  written.add(rel)
  fs.copyFileSync(src, dest)
}
for (const [name, files] of Object.entries({
  'bge-small-zh-v1.5': ['model_quantized.onnx', 'tokenizer.json'],
  ocr: ['chi_sim.traineddata.gz', 'eng.traineddata.gz'],
})) {
  for (const file of files) copy(path.join('.work', name, file), path.join(root, name, file))
}
function findPackage(name, from) {
  let dir = from
  while (dir !== path.dirname(dir)) {
    const file = path.join(dir, 'node_modules', name, 'package.json')
    if (fs.existsSync(file)) return path.dirname(fs.realpathSync(file))
    dir = path.dirname(dir)
  }
  throw Error('没有找到运行依赖 ' + name)
}
const licenseName = /^(LICENSE|NOTICE|COPYING)([.-]|$)/i
const licenses = [
  '择境 2.2 / Windows x64',
  'The Node.js license is included in Node-LICENSE.txt. Legal annotations from bundled code are included in service.cjs.LEGAL.txt.',
  'BAAI/bge-small-zh-v1.5 · BAAI FlagEmbedding and contributors · MIT\nhttps://huggingface.co/BAAI/bge-small-zh-v1.5\nXenova/bge-small-zh-v1.5 · Quantized ONNX conversion · MIT\nhttps://huggingface.co/Xenova/bge-small-zh-v1.5',
  'ONNX Runtime · Microsoft Corporation · MIT\nhttps://github.com/microsoft/onnxruntime\nTesseract OCR language data · Apache 2.0\nhttps://github.com/tesseract-ocr/tessdata_fast',
]
const mit = fs.readFileSync('node_modules/@napi-rs/canvas/LICENSE', 'utf8')
if (mit.includes('Permission is hereby granted'))
  licenses.push(mit.slice(mit.indexOf('Permission is hereby granted')))
const used = new Set()
function license(dir, pkg) {
  if (used.has(dir)) return
  used.add(dir)
  licenses.push(
    '----------------- ' +
      pkg.name +
      ' ' +
      pkg.version +
      ' / ' +
      (pkg.license || 'refer to project') +
      ' -----------------\nhttps://www.npmjs.com/package/' +
      pkg.name,
  )
  for (const file of fs.readdirSync(dir))
    if (licenseName.test(file) && fs.statSync(path.join(dir, file)).isFile())
      licenses.push(fs.readFileSync(path.join(dir, file), 'utf8'))
}
function include(name, file) {
  if (file === 'package.json' || licenseName.test(file)) return true
  if (file.split('/').some(p => p.startsWith('.')) || /\.(?:iml|ejs|yml|cts)$/.test(file)) return false
  if (
    file.startsWith('node_modules/') ||
    file.includes('/node_modules/') ||
    /\.map$|\.d\.ts$|\.d\.mts$/.test(file)
  )
    return false
  if (name === 'onnxruntime-node')
    return file.startsWith('dist/') || file.startsWith('bin/napi-v6/win32/x64/')
  if (name === 'onnxruntime-common') return file.startsWith('dist/cjs/') || file.startsWith('dist/esm/')
  if (name === 'pdfjs-dist')
    return /^(legacy\/build\/pdf(\.worker)?\.mjs|cmaps\/.*|standard_fonts\/.*|wasm\/.*|iccs\/.*)$/.test(
      file,
    )
  if (name === 'tesseract.js') return file.startsWith('src/')
  if (name === 'tesseract.js-core') return /^tesseract-core(-simd)?(-lstm)?\.(wasm\.js|js|wasm)$/.test(file)
  return (
    !/^(?:test|tests|\.git|example|examples|docs|bench|benchmark|scripts|\.github)\//.test(file) &&
    !/\.(md|tsx?|html)$/.test(file)
  )
}
function walk(name, base, copyRuntime) {
  const from = findPackage(name, base)
  const pkg = JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8'))
  const existed = used.has(from)
  license(from, pkg)
  if (copyRuntime) {
    if (manifest.has(name)) {
      if (manifest.get(name) !== pkg.version) throw Error('Runtime package version conflict: ' + name)
      return
    }
    manifest.set(name, pkg.version)
    for (const rel of fs.readdirSync(from, { recursive: true })) {
      const file = rel.replaceAll('\\', '/')
      if (!include(name, file)) continue
      const src = path.join(from, file)
      if (fs.statSync(src).isFile()) copy(src, path.join(root, 'node_modules', name, file))
    }
  } else if (existed) return
  let deps = Object.keys(pkg.dependencies || {})
  if (name === 'onnxruntime-node') deps = ['onnxruntime-common']
  if (name === '@napi-rs/canvas') deps = ['@napi-rs/canvas-win32-x64-msvc']
  if (name === 'tesseract.js') deps = deps.filter(t => t !== 'opencollective-postinstall')
  for (const dep of deps) if (!dep.startsWith('@types/')) walk(dep, from, copyRuntime)
}
for (const id of ['onnxruntime-node', 'pdfjs-dist', '@napi-rs/canvas', 'tesseract.js'])
  walk(id, process.cwd(), true)
for (const id of [
  'fflate',
  'html-to-text',
  'saxes',
  'zod',
  '@huggingface/tokenizers',
  '@tesseract.js-data/chi_sim',
  '@tesseract.js-data/eng',
])
  walk(id, process.cwd(), false)
fs.writeFileSync(path.join(root, '第三方许可.txt'), licenses.join('\r\n\r\n'))
for (const name of ['使用说明.md', '全库关联研究.md', '自主指标与假设验证.md', '关联发现.png'])
  copy(path.join('docs', name), path.join(output, name))
// The desktop package contains the guide, but not the developer source tree.
const guide = path.join(output, '自主指标与假设验证.md')
const portable = fs
  .readFileSync(guide, 'utf8')
  .replace(/\[([^\]\n]+)\]\(\.\.\/((?:src|tests)\/[^)\n]+)\)/g, '$1（源码 $2）')
fs.writeFileSync(guide, portable, 'utf8')
if (fs.existsSync('docs/独立服务.md')) copy('docs/独立服务.md', path.join(output, '独立服务.md'))

const built = Object.fromEntries([...written].map(rel => [rel, digest(path.join(output, rel))]))
verifyStage(output, built)
fs.writeFileSync(path.join(output, '../manifest.json'), JSON.stringify(built))
const total = fs
  .readdirSync(root, { recursive: true })
  .reduce((n, item) => n + fs.statSync(path.join(root, item)).size, 0)
console.log(
  'Windows x64 · ' + manifest.size + ' runtime packages · ' + (total / 1024 / 1024).toFixed(1) + ' MiB',
)
