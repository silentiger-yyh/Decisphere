import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { bgeFiles } from './model-assets.ts'
import { Tokenizer } from '@huggingface/tokenizers'
import * as ort from 'onnxruntime-node'
import type { Encoder } from '../../engines/memory/contract.ts'
import { normalize } from '../../engines/memory/contract.ts'

function checked(folder: string, file: string, digest: string) {
  const data = readFileSync(join(folder, file))
  if (createHash('sha256').update(data).digest('hex') !== digest)
    throw Error('语义模型文件不完整，请重新解压服务包。')
  return data
}

/** CPU-only and local. No network model loader, telemetry, or query logging. */
export class BgeChinese implements Encoder {
  readonly version = 'bge-small-zh-v1.5@15b717c3:cls:2:single'
  private ready?: Promise<ort.InferenceSession>
  private tokenizer?: Tokenizer
  private dir: string
  constructor(dir: string) {
    this.dir = dir
  }
  private load() {
    if (this.ready) return this.ready
    const tokenizer = checked(this.dir, 'tokenizer.json', bgeFiles['tokenizer.json'])
    this.tokenizer = new Tokenizer(JSON.parse(tokenizer.toString('utf8')), {})
    const bytes = checked(this.dir, 'model_quantized.onnx', bgeFiles['model_quantized.onnx'])
    this.ready = ort.InferenceSession.create(new Uint8Array(bytes), {
      executionProviders: ['cpu'],
      intraOpNumThreads: 3,
      interOpNumThreads: 1,
      logSeverityLevel: 3,
    })
    return this.ready
  }
  async encode(texts: string[], purpose: 'query' | 'passage') {
    if (!texts.length) return []
    const session = await this.load()
    // Dynamic quantization scales may be shared within a batch. A vector
    // indexed by the text hash must not depend on neighboring passages,
    // padding or on the order of an incremental import.
    const vectors: Float32Array[] = []
    for (const text of texts) vectors.push(await this.individual(text, purpose, session))
    return vectors
  }
  private async individual(text: string, purpose: 'query' | 'passage', session: ort.InferenceSession) {
    const ids = this.tokenizer!.encode(
      (purpose === 'query' ? '为这个句子生成表示以用于检索相关文章：' : '') + text,
    ).ids
    const row = ids.length > 512 ? [...ids.slice(0, 511), 102] : ids
    const n = 1,
      w = row.length
    const buf = BigInt64Array.from(row, BigInt)
    const mask = new BigInt64Array(w).fill(1n)
    const tensor = (v: BigInt64Array) => new ort.Tensor('int64', v, [n, w])
    const feeds = {
      input_ids: tensor(buf),
      attention_mask: tensor(mask),
      token_type_ids: tensor(new BigInt64Array(n * w)),
    }
    try {
      const result = await session.run(feeds)
      const last = result.last_hidden_state
      try {
        if (!last || last.dims[2] !== 512 || !(last.data instanceof Float32Array))
          throw Error('模型输出维度异常。')
        const data = last.data
        return normalize(data.slice(0, 512))
      } finally {
        for (const v of Object.values(result)) v.dispose()
      }
    } finally {
      for (const t of Object.values(feeds)) t.dispose()
    }
  }
  async close() {
    if (this.ready) await (await this.ready).release()
  }
}
