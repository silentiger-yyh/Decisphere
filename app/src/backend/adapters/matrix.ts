import * as ort from 'onnxruntime-node'
import type { Matrix } from '../../engines/memory/neighbors.ts'
import { scalar } from '../../engines/memory/neighbors.ts'

// ONNX IR 8, opset 13. Single parameter-free MatMul(X[n,d],Y[d,m]) -> P[n,m].
// No model files or external data. Inputs are already L2-normalized by the encoder.
const multiply = Buffer.from(
  'CAg6XQoRCgFYCgFZEgFQIgZNYXRNdWwSA2RvdFoVCgFYEhAKDggBEgoKAxIBbgoDEgFkWhUKAVkSEAoOCAESCgoDEgFkCgMSAW1iFQoBUBIQCg4IARIKCgMSAW4KAxIBbUICEA0=',
  'base64',
)
export class CpuMatrix implements Matrix {
  readonly refine = true
  private session?: Promise<ort.InferenceSession>
  async compare(a: Float32Array[], b: Float32Array[]) {
    if (a.length * b.length < 2500) return scalar.compare(a, b)
    this.session ??= ort.InferenceSession.create(multiply, {
      executionProviders: ['cpu'],
      intraOpNumThreads: 3,
      interOpNumThreads: 1,
      logSeverityLevel: 3,
    })
    const session = await this.session
    const d = a[0].length
    const x = new Float32Array(a.length * d)
    const y = new Float32Array(b.length * d)
    for (let i = 0; i < a.length; i++) x.set(a[i], d * i)
    for (let j = 0; j < b.length; j++) for (let k = 0; k < d; k++) y[k * b.length + j] = b[j][k]
    const X = new ort.Tensor('float32', x, [a.length, d])
    const Y = new ort.Tensor('float32', y, [d, b.length])
    try {
      const out = await session.run({ X, Y })
      try {
        if (!(out.P.data instanceof Float32Array)) throw Error('相似度计算失败。')
        return out.P.data.slice()
      } finally {
        out.P.dispose()
      }
    } finally {
      X.dispose()
      Y.dispose()
    }
  }
  async close() {
    if (this.session)
      await this.session.then(
        s => s.release(),
        () => {},
      )
  }
}
