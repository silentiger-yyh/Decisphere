import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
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
  readonly version = 'bge-small-zh-v1.5@15b717c3:cls:1'
  private ready?: Promise<ort.InferenceSession>
  private tokenizer?: Tokenizer
  private dir: string
  constructor(dir: string) {
    this.dir = dir
  }
  private load() {
    if (this.ready) return this.ready
    const tokenizer = checked(
      this.dir,
      'tokenizer.json',
      '48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26',
    )
    this.tokenizer = new Tokenizer(JSON.parse(tokenizer.toString('utf8')), {})
    const bytes = checked(
      this.dir,
      'model_quantized.onnx',
      '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc',
    )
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
    const rows = texts.map(text => {
      const ids = this.tokenizer!.encode(
        (purpose === 'query' ? '为这个句子生成表示以用于检索相关文章：' : '') + text,
      ).ids
      if (ids.length > 512) return [...ids.slice(0, 511), 102]
      return ids
    })
    const n = rows.length,
      w = Math.max(...rows.map(r => r.length))
    const buf = new BigInt64Array(n * w),
      mask = new BigInt64Array(n * w)
    for (let j = 0; j < n; j++)
      for (let k = 0; k < rows[j].length; k++) {
        buf[j * w + k] = BigInt(rows[j][k])
        mask[j * w + k] = 1n
      }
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
        return rows.map((_, i) => normalize(data.slice(i * w * 512, i * w * 512 + 512)))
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
