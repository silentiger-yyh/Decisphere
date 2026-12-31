/** Row offsets are UTF-16 positions in the unmodified source, not in normalized search text. */
export interface Passage {
  doc: string
  start: number
  text: string
  hash: string
}
export interface Recall extends Passage {
  score: number
  similarity: number | null
  reasons: string[]
}
export interface Encoder {
  readonly version: string
  encode(texts: string[], purpose: 'query' | 'passage'): Promise<Float32Array[]>
}
export type VectorPoint = { hash: string; doc: string; vector: Float32Array; text?: string; start?: number }
export const dot = (a: Float32Array, b: Float32Array) => {
  if (a.length !== b.length) return 0
  let value = 0
  for (let i = 0; i < a.length; ++i) value += a[i] * b[i]
  return value
}
export function normalize(x: Float32Array) {
  const scale = Math.sqrt(dot(x, x))
  if (!Number.isFinite(scale) || scale === 0) throw Error('向量异常，已停止写入索引。')
  for (let i = 0; i < x.length; i++) x[i] /= scale
  return x
}
