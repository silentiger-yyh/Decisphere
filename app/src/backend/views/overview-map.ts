import type { Atlas } from '../../engines/cognition/discovery/atlas.ts'
import type { Snapshot } from '../application/project.ts'

// Compact source map. Show one neighborhood per connected component or hub,
// then a few isolated documents. These are real pages, never placeholder dots.
export function overviewMap(p: Snapshot, atlas: Atlas | undefined) {
  if (!atlas) return { ready: false, docs: p.active.length, chains: p.chains }
  const links = new Map<string, Set<string>>(),
    { corpus, stats } = atlas
  const add = (a: string, b: string) => {
    let by = links.get(a)
    if (!by) links.set(a, (by = new Set()))
    by.add(b)
  }
  for (const t of atlas.graph.direct) {
    const [a, b] = t.ids.map(i => corpus.all[i].doc.id)
    add(a, b)
    add(b, a)
  }
  const candidates = [...links.keys()].sort(
    (a, b) => links.get(b)!.size - links.get(a)!.size || a.localeCompare(b),
  )
  const chosen = new Map<
    string,
    { x: number; y: number; size: number; title: string; id: string; degree: number }
  >()
  const put = (id: string, x: number, y: number, center: boolean) => {
    const degree = links.get(id)?.size ?? 0
    const size = center ? 6.5 : degree > 3 ? 4.2 : 3.3
    chosen.set(id, {
      x,
      y,
      size,
      id,
      title: p.lookup.get(id)!.title + ' · ' + degree + ' 份相邻资料',
      degree,
    })
  }
  const centers = [
    [49, 42],
    [150, 31],
    [242, 51],
  ]
  const leaves = [
    [-32, 18],
    [-24, -20],
    [3, 26],
    [10, -23],
    [33, 9],
    [29, -14],
    [-28, 0],
    [-7, -25],
  ]
  let k = 0
  for (const id of candidates) {
    if (k >= centers.length) break
    if (chosen.has(id)) continue
    const [x, y] = centers[k++]
    put(id, x, y, true)
    let i = 0
    for (const target of links.get(id)!) {
      if (i === leaves.length) break
      if (chosen.has(target)) continue
      const [dx, dy] = leaves[i++]
      put(target, x + dx, y + dy, false)
    }
  }
  if (!links.size) {
    for (const [i, id] of atlas.loose.slice(0, 13).entries()) put(id, 12 + 22 * i, 20 + 20 * (i % 3), false)
  }
  const nodes = [...chosen.values()]
  const edges = nodes.flatMap((n, i) =>
    nodes
      .slice(i + 1)
      .filter(v => links.get(n.id)?.has(v.id))
      .map(v => ({ x: n.x, y: n.y, u: v.x, v: v.y })),
  )
  return {
    ready: true,
    docs: p.active.length,
    chains: p.chains,
    nodes,
    edges,
    linked: stats.linked,
    loose: stats.loose,
    routes: stats.routes,
    note: '展示 ' + nodes.length + ' 份资料及其直接联系，悬停可看来源。连线表示可能有关，不代表相互证实。',
  }
}
