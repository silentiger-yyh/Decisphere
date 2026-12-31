import type { DerivedMetric } from './intelligence.ts'
import { ancestors, fmt, isLevel, referenced, unique } from './model.ts'
import type { Entity, State, Kind } from './model.ts'
import { reasonInactive, claimCheck, evidenceSlice, visibleNodes } from './engine.ts'
import type { Analysis, Row } from './engine.ts'

export type Point = { x: number; y: number; z: number }
export type GraphNode = Point & {
  id: string
  label: string
  kind: Kind | '地点' | '证据' | '指标'
  sub?: string
  color?: string
  value?: number
  size?: number
}
export type GraphLink = {
  from: string
  to: string
  verb: string
  doc?: string
  docs?: string[]
  tone?: string
  note?: string
  hypothetical?: boolean
}
export type Axis = { name: string; unit: string; min: number; max: number; key: string }
export type Geo = { mx: number; my: number; scale: number; km: number }
export type Scene = {
  nodes: GraphNode[]
  links: GraphLink[]
  omitted: number
  hiddenLinks?: number
  axes?: Axis[]
  geo?: Geo
}
export type View = '知识关系' | '地理空间' | '决策空间'
export const graphColors: Record<GraphNode['kind'], string> = {
  板块: '#e2b572',
  小区: '#62dbc1',
  楼栋: '#87bcec',
  房源: '#a1e8db',
  配套: '#add884',
  道路: '#ff9986',
  规划: '#c2a4ff',
  交通: '#f8c47d',
  其他: '#bcc7d6',
  地点: '#ffc672',
  证据: '#91bce3',
  指标: '#ddb7ff',
}
type Coord = NonNullable<Entity['point']>
export function distance(p: Coord, q: Coord) {
  const rad = Math.PI / 180
  const a =
    Math.sin(((p.lat - q.lat) * rad) / 2) ** 2 +
    Math.cos(p.lat * rad) * Math.cos(q.lat * rad) * Math.sin(((p.lon - q.lon) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))))
}
export const mercator = (p: Coord) => ({
  x: (p.lon + 180) / 360,
  y: (1 - Math.asinh(Math.tan((Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180)) / Math.PI) / 2,
})
export function atPosition(g: Geo, x: number, y: number) {
  return {
    lon: 360 * (g.mx + x / g.scale) - 180,
    lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * (g.my + y / g.scale)))) * 180) / Math.PI,
  }
}
export const topicKey = (key: string) => 'topic:' + key
export function relationScene(
  s: State,
  a: Analysis,
  selected: string,
  strict = false,
  withDocs = false,
  focus = false,
  mini = false,
  topics: DerivedMetric[] = [],
): Scene {
  const nodes: GraphNode[] = [],
    links: GraphLink[] = []
  const relevant = evidenceSlice(s.docs, strict, '', a.asOf).filter(
    d => !a.excluded.has(a.group.get(d.id)!),
  )
  const visibleEntities = visibleNodes(s, relevant)
  const topic = topics.find(t => topicKey(t.metric.key) === selected)
  const topicIDs = new Set(topics.map(t => t.metric.key))
  const topicDocs = new Set(topic?.docs.map(d => d.id))
  for (const e of visibleEntities)
    if (e.parent && (!strict || !e.generated))
      links.push({ from: e.parent, to: e.id, verb: '包含', hypothetical: e.generated || false })
  for (const d of relevant) {
    for (const e of d.edges)
      links.push({
        ...e,
        doc: d.id,
        tone: e.polarity,
        hypothetical: (!!e.condition && !a.plans.has(e.condition)) || (e.check ?? d.check) !== '已核实',
      })
    for (const c of d.claims) {
      if (reasonInactive(d, a.asOf, c) || (strict && claimCheck(d, c) !== '已核实')) continue
      if (c.ai && topicIDs.has(c.key) && !c.condition && c.aiQuote && d.text.includes(c.aiQuote)) {
        links.push({
          from: c.target,
          to: topicKey(c.key),
          doc: d.id,
          verb: fmt(c.value, 3) + ' ' + c.unit,
          note: c.aiQuote,
          hypothetical: claimCheck(d, c) !== '已核实',
        })
      }
      if (c.condition && !d.edges.some(e => e.from === c.condition && e.to === c.target))
        links.push({
          from: c.condition,
          to: c.target,
          doc: d.id,
          verb: '改变 ' + c.label,
          note: c.quote,
          hypothetical: !a.plans.has(c.condition),
        })
      if (s.profile.metrics.some(m => m.commute && m.key === c.key && m.enabled))
        links.push({
          from: c.target,
          to: c.key,
          doc: d.id,
          verb: c.value + ' ' + c.unit,
          note: c.label,
          hypothetical: claimCheck(d, c) !== '已核实' || (!!c.condition && !a.plans.has(c.condition)),
        })
    }
  }
  const trips = s.profile.metrics.filter(m => m.commute && m.enabled)
  const allCount = visibleEntities.length + trips.length
  const include = new Set([selected])
  const focusEntity = a.entities.get(selected)
  if (focusEntity) ancestors(focusEntity, a.entities).forEach(e => include.add(e.id))
  for (let round = 0; round < 2; round++) {
    const before = new Set(include)
    for (const e of links) {
      if (before.has(e.from)) include.add(e.to)
      if (before.has(e.to)) include.add(e.from)
    }
    if (mini || focus) break
  }
  const candidates = visibleEntities
    .filter(e => !focus || include.has(e.id))
    .sort(
      (x, y) =>
        Number(y.id === selected) - Number(x.id === selected) ||
        Number(include.has(y.id)) - Number(include.has(x.id)),
    )
  const limit = mini ? 24 : 160
  const allowed = new Set(candidates.slice(0, limit).map(t => t.id))
  const es = visibleEntities.filter(e => allowed.has(e.id))
  const roots = es.filter(e => isLevel(e.kind) && !allowed.has(e.parent))
  const positions = new Map<string, Point>()
  const tree = (node: Entity, x: number, y: number, z: number, span: number) => {
    positions.set(node.id, { x, y, z })
    const kids = es.filter(e => e.parent === node.id && isLevel(e.kind))
    kids.forEach((k, i) => {
      const off = ((i - (kids.length - 1) / 2) * span) / Math.max(kids.length, 1)
      const side = x > 5 ? 1 : x < -5 ? -1 : 1
      tree(
        k,
        x + off + side * (kids.length === 1 ? 14 : 0),
        y + 45,
        z + (kids.length === 1 ? 36 : ((i % 2) * 2 - 1) * 40),
        Math.max(42, (span / kids.length) * 0.73),
      )
    })
  }
  roots.forEach((r, i) => {
    const many = roots.length > 6,
      cols = many ? Math.ceil(Math.sqrt(roots.length * 1.6)) : roots.length
    const x = ((i % cols) - (cols - 1) / 2) * Math.min(158, 395 / cols)
    const y = many
      ? (Math.floor(i / cols) - (Math.ceil(roots.length / cols) - 1) / 2) *
        Math.min(72, 270 / Math.ceil(roots.length / cols))
      : r.kind === '板块'
        ? -85
        : r.kind === '小区'
          ? -50
          : 0
    tree(r, x, y, Math.sin((i + 0.7) * 3.3) * 34, Math.min(143, 375 / cols))
  })
  const satellites = es.filter(e => !positions.has(e.id))
  satellites.forEach((e, i) => {
    const t = (2 * Math.PI * (i + 0.3)) / satellites.length
    positions.set(e.id, { x: 210 * Math.cos(t), y: 124 * Math.sin(t), z: 75 * Math.sin(t * 2) })
  })
  for (const e of es) {
    const p = positions.get(e.id)!
    nodes.push({
      ...p,
      id: e.id,
      label: e.name,
      kind: e.kind,
      size: e.kind === '板块' ? 7 : e.kind === '楼栋' ? 4 : 5,
    })
  }
  const tripNodes = trips.filter(m => !focus || include.has(m.key))
  tripNodes.forEach((m, i) =>
    nodes.push({
      id: m.key,
      label: m.place,
      kind: '地点',
      sub: m.member,
      x: (i - (tripNodes.length - 1) / 2) * Math.min(140, 350 / tripNodes.length),
      y: 123,
      z: -55,
      size: 6,
    }),
  )
  if (topics.length) {
    const nearby = new Set(
      links.filter(l => l.from === selected || l.to === selected).flatMap(l => [l.to, l.from]),
    )
    const topicsToShow = topics
      .filter(t => !focus || include.has(topicKey(t.metric.key)))
      .sort(
        (u, v) =>
          Number(v === topic) - Number(u === topic) ||
          Number(nearby.has(topicKey(v.metric.key))) - Number(nearby.has(topicKey(u.metric.key))),
      )
      .slice(0, 12)
    topicsToShow.forEach((t, i) => {
      const row = Math.floor(i / 4),
        cols = Math.min(4, topicsToShow.length - 4 * row)
      nodes.push({
        id: topicKey(t.metric.key),
        label: t.metric.label,
        kind: '指标',
        sub: t.metric.unit,
        size: 5.5,
        x: ((i % 4) - (cols - 1) / 2) * 121,
        y: 132 + row * 46,
        z: 62 + row * 34,
      })
    })
  }
  if (withDocs) {
    const candidates = relevant
      .filter(
        d =>
          topicDocs.has(d.id) || referenced(d).includes(selected) || d.claims.some(c => c.key === selected),
      )
      .slice(0, 15)
    const anchor = nodes.find(n => n.id === selected) || { x: 0, y: 0, z: 0 }
    candidates.forEach((d, i) => {
      const t = ((i + 0.25) * 2 * Math.PI) / candidates.length
      nodes.push({
        id: d.id,
        label: d.title.slice(0, 12),
        kind: '证据',
        size: 4,
        x: anchor.x + 72 * Math.cos(t),
        y: anchor.y + 68 * Math.sin(t),
        z: anchor.z + 48,
      })
      links.push({
        from: d.id,
        to: selected,
        verb: topic && !d.claims.some(c => c.key === topic.metric.key) ? '提出问题' : '提供依据',
        doc: d.id,
        hypothetical:
          (!!topic || d.check !== '已核实') &&
          !d.claims.some(
            c =>
              (c.target === selected || c.key === selected || c.key === topic?.metric.key) &&
              claimCheck(d, c) === '已核实',
          ),
      })
    })
  }
  const ids = new Set(nodes.map(n => n.id))
  const ordered = new Map<string, GraphLink>()
  for (const l of links) {
    if (!ids.has(l.from) || !ids.has(l.to)) continue
    const k = JSON.stringify([l.from, l.to, l.verb, l.tone, l.hypothetical])
    const old = ordered.get(k)
    if (!old) ordered.set(k, l)
    else if (l.doc && l.doc !== old.doc) {
      if (!old.docs) old.docs = old.doc ? [old.doc] : []
      old.docs.push(l.doc)
    }
  }
  const edgeLimit = mini ? 100 : 520
  const priority = (l: GraphLink) =>
    l.from === selected || l.to === selected ? 2 : l.verb === '包含' ? 1 : 0
  const visible = Array.from(ordered.values())
    .sort((a, b) => priority(b) - priority(a))
    .slice(0, edgeLimit)
  for (const l of visible) if (l.docs) l.docs = unique(l.docs)
  if (mini) {
    // Keep the decision context legible inside the compact overview.
    const redirects = new Map(
      es
        .filter(e => e.kind === '楼栋' && a.level !== '楼栋' && e.id !== selected && ids.has(e.parent))
        .map(e => [e.id, e.parent]),
    )
    const shown = nodes.filter(n => !redirects.has(n.id))
    // Do not turn building-specific observations into statements about the whole community.
    const compact = visible.filter(
      e => !redirects.has(e.to) && (!redirects.has(e.from) || (e.verb === '包含' && !e.doc)),
    )
    return {
      nodes: shown,
      links: compact.map(e => ({ ...e, from: redirects.get(e.from) || e.from })),
      omitted: 0,
    }
  }
  return {
    nodes,
    links: visible,
    hiddenLinks: ordered.size - visible.length,
    omitted: allCount - es.length - tripNodes.length,
  }
}
export function geoscene(s: State, a: Analysis, selection: string): Scene {
  const pts: { id: string; label: string; point: Coord; kind: GraphNode['kind']; row?: Row }[] = []
  const index = new Map(a.rows.map(r => [r.entity.id, r]))
  for (const e of s.entities) {
    const r = index.get(e.id)
    if (!r && e.id !== selection && isLevel(e.kind)) continue
    const coord = ancestors(e, a.entities).find(n => n.point)
    if (!coord?.point) continue
    pts.push({
      id: e.id,
      label: e.name + (coord.id !== e.id ? ' *' : ''),
      point: coord.point,
      kind: e.kind,
      row: r,
    })
  }
  for (const m of s.profile.metrics.filter(m => m.enabled && m.commute))
    if (m.point) pts.push({ id: m.key, label: m.place, point: m.point, kind: '地点' })
  const xy = pts.map(p => mercator(p.point))
  const lx = Math.min(...xy.map(p => p.x)),
    rx = Math.max(...xy.map(p => p.x)),
    ty = Math.min(...xy.map(p => p.y)),
    by = Math.max(...xy.map(p => p.y))
  const mx = xy.length ? (lx + rx) / 2 : 0.5,
    my = xy.length ? (ty + by) / 2 : 0.5
  const scale = Math.min(400 / Math.max(rx - lx, 0.000023), 260 / Math.max(by - ty, 0.00002))
  const geo = { mx, my, scale, km: scale / (40075 / Math.cosh((1 - 2 * my) * Math.PI)) }
  const nodes = pts.map((p, i) => ({
    id: p.id,
    label: p.label,
    kind: p.kind,
    x: (xy[i].x - mx) * scale,
    z: (xy[i].y - my) * scale,
    y: -(p.row && a.weight ? p.row.lo * 0.86 + 6 : p.kind === '地点' ? 51 : 12),
    size: p.row ? 6 : 5,
    sub: p.row?.match,
    color: p.row?.gate === '拦截' ? '#ed917f' : p.row?.gate === '待核' ? '#efbb70' : undefined,
  }))
  const links: GraphLink[] = []
  const chosen = pts.find(p => p.id === selection)
  if (chosen)
    for (const p of pts.filter(
      t => t.id !== chosen.id && (t.kind === '地点' || chosen.kind === '地点' || !isLevel(t.kind as Kind)),
    )) {
      const d = distance(chosen.point, p.point)
      links.push({
        from: chosen.id,
        to: p.id,
        verb: fmt(d, 2) + ' km',
        note: '球面直线距离，未包含路网和通勤方式',
      })
    }
  const shown = new Set(pts.map(p => p.id))
  return { nodes, links, geo, omitted: a.rows.filter(r => !shown.has(r.entity.id)).length }
}
export function decisionScene(a: Analysis, keys: string[]): Scene {
  const rows = a.rows.filter(
    r => keys.length && keys.every(k => r.cells.some(c => c.metric.key === k && c.val !== null)),
  )
  const axes = keys.map(k => {
    const m = a.metrics.find(t => t.key === k)
    const vals = rows.map(r => r.cells.find(c => c.metric.key === k)!.val!)
    return {
      name: m?.label || '未设定',
      unit: m?.unit || '',
      min: vals.length ? Math.min(...vals) : 0,
      max: vals.length ? Math.max(...vals) : 1,
      key: k,
    }
  })
  const coord = (r: Row, i: number) => {
    const ax = axes[i]
    if (!ax || ax.max === ax.min) return 0.5
    const v = r.cells.find(c => c.metric.key === ax.key)!.val!
    return (v - ax.min) / (ax.max - ax.min)
  }
  const nodes = rows.map(r => ({
    id: r.entity.id,
    kind: r.entity.kind,
    label: r.entity.name,
    x: (coord(r, 0) - 0.5) * 350,
    z: (coord(r, 1) - 0.5) * 230,
    y: 85 - coord(r, 2) * 170,
    size: 4 + r.lo * 0.052,
    sub: r.match,
    color: r.gate === '拦截' ? '#ff9e8a' : r.gate === '待核' ? '#ffc46d' : r.paused ? '#9fa9b5' : '#66e1c0',
  }))
  return { axes, nodes, links: [], omitted: a.rows.length - rows.length }
}
