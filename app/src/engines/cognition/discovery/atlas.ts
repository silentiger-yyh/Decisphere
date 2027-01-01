import { setImmediate as pause } from 'node:timers/promises'
import { nearest } from '../../memory/neighbors.ts'
import type { Matrix, NeighborCache, Comparison } from '../../memory/neighbors.ts'
import type { VectorPoint } from '../../memory/contract.ts'
import type { Evidence, Entity } from '../../../core/model.ts'
import { collectSegments } from './corpus.ts'
import { lexicon } from './lexicon.ts'
import { semantic } from './semantic.ts'
import { paths, explainTrail } from './trails.ts'
import type { Trail } from './trails.ts'

export type Atlas = Awaited<ReturnType<typeof explore>>
export type Exploration = { stage: string; done: number; total: number; ready: boolean; error: string }
export type Inputs = {
  space: string
  model: string
  date: string
  docs: Evidence[]
  entities?: Entity[]
  groups: Map<string, string>
  vectors: () => Iterable<VectorPoint>
  matrix: Matrix
  cache?: NeighborCache
  current: () => boolean
  onProgress: (report: Exploration) => void
}
export async function explore(args: Inputs) {
  const { space, model, current } = args
  const progress = (stage: string, done = 0, total = 0) =>
    args.onProgress({ stage, done, total, ready: false, error: '' })
  const check = async () => {
    await pause()
    if (!current()) throw Error('资料变化，分析已停止')
  }
  progress('切分有效原文')
  await check()
  const corpus = collectSegments(args.docs, args.groups, args.date, args.entities)
  await check()
  const vectors = new Map<string, Float32Array>()
  for (const point of args.vectors())
    if (corpus.unique.has(point.hash)) vectors.set(point.hash, point.vector)
  await check()
  let similarity: Comparison
  let fault = ''
  try {
    similarity = await nearest(
      vectors,
      args.matrix,
      args.cache?.read(space, model),
      (done, total) => progress('全库语义比较', done, total),
      current,
    )
    if (!current()) throw Error('分析已停止')
    args.cache?.write(space, model, similarity)
  } catch {
    if (!current()) throw Error('分析已停止')
    fault = '语义比较未完成，本轮仅按原文连接。'
    similarity = {
      hashes: [],
      width: 0,
      ids: new Int32Array(),
      scores: new Float32Array(),
      computed: 0,
      pairs: 0,
    }
  }
  if (similarity.hashes.length < corpus.unique.size && !fault)
    fault = '部分正文没有语义向量，仍对全部可用原文查找罕见词组。'
  progress('查找罕见短语和编号')
  const lex = await lexicon(corpus, current)
  await check()
  const sem = semantic(corpus, similarity, lex.codesById, lex.pairs)
  await check()
  progress('追溯跨资料路径')
  const pairs = new Map([...lex.pairs, ...sem.cross])
  const graph = await paths(corpus, pairs, current)
  await check()
  const connected = new Set<string>()
  const pathsByDoc = new Map<string, Trail[]>()
  for (const trail of [...graph.routes, ...graph.direct]) {
    for (const index of trail.ids) {
      const e = corpus.all[index]
      connected.add(e.doc.id)
      const list = pathsByDoc.get(e.doc.id) ?? []
      list.push(trail)
      pathsByDoc.set(e.doc.id, list)
    }
  }
  const topics = lex.grouped
  const loose = [...corpus.ids].filter(id => !connected.has(id))
  const uncovered = loose.filter(id => !topics.included.has(id))
  const stats = {
    docs: corpus.ids.size,
    empty: corpus.empty,
    withheld: corpus.withheld,
    segments: corpus.all.length,
    unique: corpus.unique.size,
    copies: corpus.copies,
    vectors: similarity.hashes.length,
    pairs: similarity.pairs,
    computed: similarity.computed,
    neighbors: similarity.width,
    semantic: sem.cross.size,
    lexical: lex.pairs.size - lex.objects,
    objects: lex.objects,
    incompatible: sem.excluded,
    hubs: lex.hubs,
    maxDf: lex.maxDf,
    routes: graph.routes.length,
    direct: graph.direct.length,
    limited: graph.limited,
    dropped: graph.dropped,
    topics: topics.groups.length,
    grouped: topics.included.size,
    relayed: topics.relayed,
    ungrouped: uncovered.length,
    linked: connected.size,
    loose: loose.length,
  }
  // Limit just the feed preview. Full lists and per-source adjacency are retained.
  const highlightTrails = [
    ...graph.routes.slice(0, 12),
    ...graph.direct
      .filter(t => t.kind === '时间相交' || t.kind === '条件错开' || t.kind === '语义呼应')
      .slice(0, 5),
  ]
  const highlights = highlightTrails.map(t => explainTrail(corpus, t))
  return {
    corpus,
    stats,
    loose,
    topics,
    uncovered,
    pathsByDoc,
    graph,
    nearest: sem.nearest,
    highlights,
    highlightTrails,
    fault,
  }
}
