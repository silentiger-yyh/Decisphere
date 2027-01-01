import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { bgeFiles } from '../src/backend/adapters/model-assets.ts'
import path from 'node:path'

const revision = '08d7186b7de51be7c12444137221ad96825593d6'
const assets = {
  'onnx/model_quantized.onnx': bgeFiles['model_quantized.onnx'],
  'tokenizer.json': bgeFiles['tokenizer.json'],
}
const folder = path.resolve('.work', 'bge-small-zh-v1.5')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
mkdirSync(folder, { recursive: true })
for (const [name, expected] of Object.entries(assets)) {
  const target = path.join(folder, path.basename(name))
  if (existsSync(target) && digest(readFileSync(target)) === expected) continue
  const urls = [
    'https://www.modelscope.cn/models/Xenova/bge-small-zh-v1.5/resolve/' + revision + '/' + name,
    'https://www.modelscope.cn/models/Xenova/bge-small-zh-v1.5/resolve/master/' + name,
    'https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/main/' + name,
  ]
  let done = false
  for (const url of urls) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(100000) })
      if (!r.ok) throw Error('HTTP ' + r.status)
      const bytes = Buffer.from(await r.arrayBuffer())
      if (digest(bytes) !== expected) throw Error('checksum mismatch')
      writeFileSync(target, bytes)
      console.log('Verified', name, bytes.length)
      done = true
      break
    } catch (e) {
      console.warn('Unavailable', new URL(url).host, name, e.message)
    }
  }
  if (!done) throw Error('Missing verified ' + name)
}
