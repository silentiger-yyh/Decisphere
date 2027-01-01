import { canPlot, graphLinks } from './graph-links.ts'
import { globalGraph } from './global-graph.ts'
import { z } from 'zod'
import { decisionScene, geoscene } from '../../core/geometry.ts'
import type { Scene } from '../../core/geometry.ts'
import { ancestors, fmt, referenced, unique } from '../../core/model.ts'
import { valueLabel, reasonInactive, claimCheck, claimDate } from '../../core/engine.ts'
import type { Snapshot } from '../application/project.ts'
import type { Finding } from '../../engines/cognition/relations.ts'

const drag = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  endX: z.number().finite(),
  endY: z.number().finite(),
})
const request = z.object({
  drag: drag.optional(),
  view: z.enum(['认知关联', '全局对照', '指标空间', '地理位置', '时间演变']).default('认知关联'),
  focus: z.string().max(160).default(''),
  yaw: z.number().min(-100000).max(100000).default(0),
  pitch: z.number().min(-85).max(85).default(24),
  zoom: z.number().min(0.5).max(2.2).default(1),
  rotate: z.enum(['left', 'right', 'up', 'down', 'in', 'out', 'reset', '']).default(''),
  axes: z.array(z.string().max(150)).max(3).default([]),
})
const palette: Record<string, string> = {
  候选: '#4C64EB',
  指标: '#A9650D',
  证据: '#17817D',
  关系: '#8257CF',
  风险: '#CA4D52',
}
export type Node = {
  finding?: Finding
  values?: string[]
  id: string
  name: string
  kind: string
  info: string
  x: number
  y: number
  z: number
  action: string
  target: string
  doc: string
  central?: boolean
}
export type Link = { a: string; b: string; label: string; open?: boolean }
type Coords = { x: number; y: number; z: number }
const shorten = (s: string, len = 13) => (s.length > len ? s.slice(0, len - 1) + '…' : s)
function network(p: Snapshot, links: Finding[], id: string) {
  const a = p.decision.result
  const nodes: Node[] = [],
    edges: Link[] = []
  const focus =
    a.rows.find(r => r.entity.id === id)?.entity ||
    a.entities.get(id) ||
    a.leader?.entity ||
    a.visible[0]?.entity ||
    a.nodes[0]
  if (!focus) return { nodes, edges, missing: 0, description: '从带有地点与观测值的资料开始建立联系。' }
  const row = a.rows.find(x => x.entity.id === focus.id)
  const family = ancestors(focus, a.entities)
  const ids = new Set(family.map(n => n.id))
  const relevant = p.active.filter(d => referenced(d).some(key => ids.has(key)))
  const name = focus.name
  const root = {
    id: focus.id,
    name,
    kind: '候选',
    info: row ? row.verdict + '  ·  ' + row.match + ' 分' : focus.kind,
    x: 0,
    y: 0,
    z: 0,
    action: row ? 'detail' : 'entity',
    target: focus.id,
    doc: '',
    central: true,
  }
  nodes.push(root)
  const inner: Node[] = [],
    outer: Node[] = []
  const included = new Set<string>()
  function connect(n: Node, parent: string, label: string, pending = false, isOuter = false) {
    if (!included.has(n.id)) {
      included.add(n.id)
      ;(isOuter ? outer : inner).push(n)
    }
    edges.push({ a: parent, b: n.id, label, open: pending })
  }
  function source(doc: string, parent: string, label: string, pending = false) {
    const record = p.lookup.get(doc)
    if (!record || reasonInactive(record, p.date) || outer.length >= 9) return
    connect(
      {
        id: 'source:' + doc,
        name: record.title,
        kind: '证据',
        info: record.date || '未注明日期',
        x: 0,
        y: 0,
        z: 0,
        action: 'doc',
        target: doc,
        doc,
      },
      parent,
      label,
      pending,
      true,
    )
  }
  const pos = { x: 0, y: 0, z: 0 }
  for (const n of family.slice(1, 3)) {
    const index = family.indexOf(n)
    connect(
      {
        ...pos,
        id: n.id,
        name: n.name,
        kind: '关系',
        info: n.kind + ' · 上级范围',
        action: 'focus',
        target: n.id,
        doc: '',
      },
      family[index - 1].id,
      '归属',
      !!family[index - 1].generated,
    )
  }
  const relevantLinks = links.filter(
    t =>
      (t.subjects.some(v => ids.has(v)) || t.possibleSubjects?.includes(focus.id)) &&
      t.priority >= 60 &&
      t.type !== '条件推断' &&
      t.type !== '跨资料关联',
  )
  for (const [i, t] of relevantLinks.slice(0, 2).entries()) {
    const nid = 'link:' + i
    connect(
      {
        ...pos,
        id: nid,
        name: t.title,
        kind: t.type === '冲突' ? '风险' : '关系',
        info: t.type + '  ·  ' + t.anchors.length + ' 处引文',
        action: 'link',
        target: t.title,
        finding: t,
        doc: t.anchors[0]?.doc || '',
      },
      focus.id,
      t.type,
      true,
    )
    for (const anchor of t.anchors.slice(0, 2)) source(anchor.doc, nid, anchor.role, true)
  }
  if (row)
    for (const c of [...row.cells]
      .filter(c => c.used.length || c.refs.some(r => !reasonInactive(r.doc, p.date, r.claim)))
      .sort((a, b) => Number(b.gate !== '通过') - Number(a.gate !== '通过') || b.weight - a.weight)
      .slice(0, 6)) {
      const first = c.used[0] || c.refs.find(r => !reasonInactive(r.doc, p.date, r.claim))
      const nid = 'metric:' + c.metric.key
      connect(
        {
          ...pos,
          id: nid,
          name: c.metric.label,
          kind: c.gate === '拦截' ? '风险' : '指标',
          info: valueLabel(c) + '  ·  ' + c.flag,
          action: 'detail',
          target: row.entity.id,
          doc: first?.doc.id || '',
        },
        focus.id,
        valueLabel(c),
        c.flag !== '确定',
      )
      if (first) source(first.doc.id, nid, c.metric.label, c.flag !== '确定')
    }
  const extras = unique(relevant.flatMap(d => referenced(d))).filter(k => !ids.has(k))
  for (const k of extras.slice(0, Math.max(0, 8 - inner.length))) {
    const n = a.entities.get(k)
    if (n)
      connect(
        {
          ...pos,
          id: k,
          name: n.name,
          kind: '关系',
          info: '共同提及 · ' + n.kind,
          action: 'focus',
          target: k,
          doc: '',
        },
        focus.id,
        '共同提及',
        true,
      )
  }
  if (!row)
    for (const child of a.nodes.filter(n => n.parent === focus.id).slice(0, 5)) {
      if (!included.has(child.id))
        connect(
          {
            ...pos,
            id: child.id,
            name: child.name,
            kind: '候选',
            info: child.kind,
            action: 'focus',
            target: child.id,
            doc: '',
          },
          focus.id,
          '包含',
          !!child.generated,
        )
    }
  for (const d of relevant) {
    if (outer.length >= Math.max(5, inner.length)) break
    if (!included.has('source:' + d.id)) source(d.id, focus.id, '依据', d.check !== '已核实')
  }
  const place = (list: Node[], radius: number, offset: number) => {
    for (let i = 0; i < list.length; i++) {
      const theta = (2 * Math.PI * i) / list.length + offset
      const node = list[i]
      node.x = radius * Math.cos(theta)
      node.z =
        radius * Math.sin(theta) +
        (node.kind === '风险' ? -108 : node.kind === '关系' ? 72 : node.kind === '指标' ? -38 : 0)
      node.y = radius * 0.4 * Math.sin(theta)
      nodes.push(node)
    }
  }
  place(inner, 184, -0.15)
  place(outer, 342, 0.2)
  // Sort outer evidence by the angle of its closest cause before laying it out.
  const keyAngle = new Map(inner.map((n, i) => [n.id, i]))
  const parent = (n: Node) => keyAngle.get(edges.find(e => e.b === n.id)?.a || '') ?? -1
  outer.sort((x, y) => parent(x) - parent(y))
  for (let i = 0; i < outer.length; i++) {
    const theta = (2 * Math.PI * i) / outer.length + 0.07
    Object.assign(outer[i], {
      x: 342 * Math.cos(theta),
      z: 342 * Math.sin(theta) + 96,
      y: 136 * Math.sin(theta),
    })
  }
  return {
    nodes,
    edges,
    missing: Math.max(0, relevant.length - outer.length),
    description: '从中心读到外圈，依次看对象、指标与原文。虚线代表待核实关系。',
    focus: focus.id,
  }
}
function other(scene: Scene, p: Snapshot, focus: string) {
  const linked = new Set(scene.links.flatMap(e => [e.to, e.from]))
  const priority = (id: string) => (id === focus ? 2 : linked.has(id) ? 1 : 0)
  const nodes = scene.nodes
    .slice()
    .sort((a, b) => priority(b.id) - priority(a.id))
    .slice(0, 80)
    .map(n => {
      const row = p.decision.result.rows.find(r => r.entity.id === n.id)
      return {
        ...n,
        y: -n.y,
        z: scene.geo ? -n.z * 1.3 : n.z,
        x: scene.geo ? n.x * 1.3 : n.x,
        values: scene.axes?.flatMap((axis, i) => {
          const c = row?.cells.find(t => t.metric.key === axis.key)
          return c ? [['X', 'Z', 'Y'][i] + ' · ' + axis.name + '  ' + valueLabel(c)] : []
        }),
        name: n.label,
        kind: row?.gate === '拦截' ? '风险' : row ? '候选' : '关系',
        info: n.kind + (n.sub ? '  ·  ' + n.sub : ''),
        action: row ? 'detail' : n.kind === '地点' ? 'household' : 'entity',
        target: n.id,
        doc: '',
      }
    })
  const edges = scene.links.map(l => ({ a: l.from, b: l.to, label: l.verb }))
  return {
    nodes,
    edges,
    missing: scene.omitted + Math.max(0, scene.nodes.length - 80),
    description: scene.geo
      ? '水平位置取自坐标，高度为分数下界。* 表示使用上级坐标，距离仅为直线距离。'
      : (scene.axes || [])
          .map(
            (axis, i) =>
              ['X', 'Z', 'Y'][i] + '  ' + axis.name + ' ' + fmt(axis.min) + '–' + fmt(axis.max) + axis.unit,
          )
          .join('    '),
  }
}
function events(p: Snapshot, focus: string, key: string) {
  const a = p.decision.result
  const focusRow = a.rows.find(r => r.entity.id === focus)
  const all = focusRow?.cells || []
  const chosen =
    all.find(c => c.metric.key === key) ?? all.slice().sort((x, y) => y.refs.length - x.refs.length)[0]
  const eligible = chosen?.refs.filter(r => canPlot(r, chosen)) ?? []
  const selected = eligible.slice(0, 24).reverse()
  const xs = selected.map(r => Date.parse(claimDate(r.doc, r.claim))),
    ys = selected.map(r => r.claim.value)
  const scale = (v: number, values: number[]) =>
    Math.max(...values) === Math.min(...values)
      ? 0.5
      : (v - Math.min(...values)) / (Math.max(...values) - Math.min(...values))
  const nodes: Node[] = selected.map((r, i) => ({
    id: 't' + i,
    name: claimDate(r.doc, r.claim),
    kind: r.skip ? '风险' : r.claim.value === chosen?.val ? '候选' : '证据',
    info: fmt(r.claim.value, 3) + r.claim.unit + ' · ' + (r.skip || claimCheck(r.doc, r.claim)),
    x: (scale(xs[i], xs) - 0.5) * 548,
    y: (scale(ys[i], ys) - 0.5) * 290,
    z: ((i % 3) - 1) * 35,
    action: 'doc',
    target: r.doc.id,
    doc: r.doc.id,
  }))
  return {
    nodes,
    edges: nodes.slice(1).map((n, i) => ({ a: nodes[i].id, b: n.id, label: '记录先后', open: true })),
    missing: eligible.length - selected.length,
    description: chosen
      ? focusRow!.entity.name +
        ' · ' +
        chosen.metric.label +
        '。横向为记录日期，纵向为读数，包含被替代和过期的快照。'
      : '等待同一对象的带日期观测。',
  }
}
export function graph(p: Snapshot, findings: Finding[], raw: unknown) {
  const data = request.parse(raw)
  const { view, rotate } = data
  const a = p.decision.result
  let { yaw, pitch, zoom } = data
  yaw += rotate === 'left' ? -20 : rotate === 'right' ? 20 : 0
  pitch = Math.max(-60, Math.min(80, pitch + (rotate === 'up' ? 10 : rotate === 'down' ? -10 : 0)))
  zoom = Math.min(2.2, Math.max(0.5, zoom + (rotate === 'in' ? 0.15 : rotate === 'out' ? -0.15 : 0)))
  if (data.drag) {
    yaw = (yaw + (data.drag.endX - data.drag.x) * 0.27) % 360
    pitch = Math.max(-60, Math.min(80, pitch + (data.drag.y - data.drag.endY) * 0.2))
  }
  if (rotate === 'reset') {
    yaw = 0
    pitch = 24
    zoom = 1
  }
  const axisKeys = data.axes.length
    ? unique(data.axes.filter(t => a.metrics.some(m => m.key === t)))
    : [...a.metrics]
        .sort((x, y) => y.weight - x.weight)
        .slice(0, 3)
        .map(m => m.key)
  const focus =
    (a.nodes.some(n => n.id === data.focus) || a.rows.some(r => r.entity.id === data.focus)
      ? data.focus
      : '') ||
    a.leader?.entity.id ||
    a.visible[0]?.entity.id ||
    a.nodes[0]?.id ||
    ''
  const scene =
    view === '全局对照'
      ? globalGraph(p, findings, focus)
      : view === '认知关联'
        ? network(p, findings, focus)
        : view === '指标空间'
          ? other(decisionScene(a, axisKeys), p, focus)
          : view === '地理位置'
            ? other(geoscene(p.s, a, focus), p, focus)
            : events(p, focus, axisKeys[0])
  const y = (yaw * Math.PI) / 180,
    t = (pitch * Math.PI) / 180
  let fit = 1
  const project = (v: Coords) => {
    const h = v.x * Math.cos(y) - v.z * Math.sin(y),
      z = v.z * Math.cos(y) + v.x * Math.sin(y)
    const up = v.y * Math.cos(t) + z * Math.sin(t)
    const depth = z * Math.cos(t) - v.y * Math.sin(t)
    const ratio = (1040 / (1040 + depth * 0.45)) * zoom * fit
    return { x: 475 + h * ratio, y: 298 - up * ratio, depth, ratio }
  }
  const linked = graphLinks(p, focus, view, axisKeys[0])
  const selected = a.entities.get(focus)
  const nodes = scene.nodes as Node[],
    edges = scene.edges as Link[]
  // Fit before explicit zoom. No point should be clipped at the default scale,
  // even after orbiting a narrow scene.
  const bounds = nodes.map(n => project(n))
  for (const c of bounds) {
    fit = Math.min(
      fit,
      (441 * zoom) / Math.max(1, Math.abs(c.x - 475)),
      (258 * zoom) / Math.max(1, Math.abs(c.y - 298)),
    )
  }
  const byId = new Map(nodes.map(n => [n.id, n]))
  const between = (a: Coords, b: Coords, color: string, width: number, dash = false) => {
    const u = project(a),
      v = project(b)
    return { x: u.x, y: u.y, x2: v.x, y2: v.y, color, width, dash }
  }
  const lines = edges.flatMap(e => {
    const x = byId.get(e.a),
      y = byId.get(e.b)
    return x && y
      ? [
          {
            ...between(
              x,
              y,
              e.open ? '#BBC4E0' : y.kind === '证据' ? '#BBCADA' : '#AFBFE0',
              y.kind === '证据' ? 1.25 : 1.7,
              e.open,
            ),
            a: e.a,
            b: e.b,
          },
        ]
      : []
  })
  const plane: ReturnType<typeof between>[] = []
  if (view === '地理位置' || view === '指标空间') {
    for (let i = -4; i <= 4; i++) {
      plane.push(between({ x: -300, y: -98, z: i * 45 }, { x: 300, y: -98, z: i * 45 }, '#E2E8F4', 1))
      plane.push(between({ x: i * 75, y: -98, z: -180 }, { x: i * 75, y: -98, z: 180 }, '#E2E8F4', 1))
    }
    for (const v of nodes) plane.push(between(v, { ...v, y: -98 }, '#9DAAC6', 1, true))
  }
  const ticks: { text: string; x: number; y: number; color: string }[] = []
  const axis = (base: Coords, tip: Coords, text: string, color: string) => {
    plane.push(between(base, tip, color, 1.75))
    const p = project(tip)
    ticks.push({ text, x: p.x - 12, y: p.y - 24, color })
  }
  if (view === '指标空间' && nodes.length) {
    const base = { x: -209, y: -98, z: -148 }
    const tips = [
      { ...base, x: 234 },
      { ...base, z: 163 },
      { ...base, y: 147 },
    ]
    for (const [i, key] of axisKeys.entries()) {
      const m = a.metrics.find(v => v.key === key)
      if (m) axis(base, tips[i], ['X', 'Z', 'Y'][i], ['#288486', '#455DC6', '#9D6025'][i])
    }
  }
  if (view === '地理位置' && nodes.length)
    axis({ x: -290, y: -98, z: 0 }, { x: -290, y: -98, z: 195 }, '北', '#5278AB')
  const occupied: { l: number; r: number; t: number; b: number }[] = nodes.map(v => {
    const c = project(v)
    const r = (v.central ? 24 : v.kind === '证据' ? 9 : 13) * c.ratio
    return { l: c.x - r, r: c.x + r, t: c.y - r, b: c.y + r }
  })
  const ordered = nodes
    .slice()
    .sort((a, b) => Number(!!b.central) - Number(!!a.central) || project(a).depth - project(b).depth)
  const marks = ordered.map(n => {
    const c = project(n)
    const side = n.central ? 43 : n.kind === '证据' ? 14 : 22
    const size = side * Math.min(1.36, Math.max(0.79, c.ratio))
    const name = shorten(n.name, n.central ? 20 : 13)
    const width = Math.min(
      242,
      Math.max(72, Math.max(name.length * 14, Math.min(15, n.info.length) * 11) + 22),
    )
    const left = Math.min(940 - width, Math.max(8, c.x - width / 2))
    const candidates = [c.y + size / 2 + 5, c.y - size / 2 - 47, c.y + size / 2 + 42, c.y - size / 2 - 83]
    const top = candidates.find(
      k =>
        k > 4 &&
        k < 550 &&
        !occupied.some(b => left < b.r && b.l < left + width && k < b.b && b.t < k + 40),
    )
    if (top !== undefined) occupied.push({ l: left, r: left + width, t: top, b: top + 40 })
    const neighbors = unique(edges.flatMap(e => (e.a === n.id ? [e.b] : e.b === n.id ? [e.a] : [])))
    const secondary = unique(
      edges
        .filter(e => e.a === n.id || e.b === n.id)
        .slice(0, 5)
        .map(e => (byId.get(e.a === n.id ? e.b : e.a)?.name || '') + ' · ' + e.label),
    )
    return {
      id: n.id,
      kind: n.kind,
      name,
      full: n.name,
      info: shorten(n.info, 16),
      detail: n.info,
      color: palette[n.kind] || palette['关系'],
      left: c.x - size / 2,
      top: c.y - size / 2,
      size,
      finding: n.finding,
      ...linked(n),
      labelLeft: left,
      labelTop: top ?? 0,
      labelWidth: width,
      show: top !== undefined,
      action: n.action,
      target: n.target,
      doc: n.doc,
      neighbors,
      preselect: n.id === focus || !!n.central,
      secondary: n.values?.length ? n.values : secondary,
      main: !!n.central,
    }
  })
  return {
    view,
    focus,
    subject: selected?.name || '',
    focusNote: !selected
      ? ''
      : view === '时间演变' && !nodes.length
        ? selected.name + ' 缺少当前指标同口径、有日期的观测。'
        : view === '地理位置' && !nodes.some(n => n.id === focus)
          ? selected.name + ' 暂无坐标，图中仅显示其他已有坐标的地点。'
          : !['时间演变', '认知关联'].includes(view) && !nodes.some(n => n.id === focus)
            ? selected.name + ' 当前不在这个视图的可比较范围内。'
            : '',
    axes: axisKeys,
    yaw,
    pitch,
    zoom,
    nodes: marks.reverse(),
    ticks,
    lines: [...plane, ...lines],
    description: scene.description,
    choices:
      view === '认知关联' || (selected && !a.rows.some(r => r.entity.id === focus))
        ? a.nodes.map(e => ({ id: e.id, name: e.name }))
        : a.rows.map(r => ({ id: r.entity.id, name: r.entity.name })),
    axisChoices: a.metrics.map(m => ({ id: m.key, name: m.label })),
    count:
      marks.length +
      ' 个节点 · ' +
      lines.length +
      ' 条关系' +
      (scene.missing ? ' · 另有 ' + scene.missing + ' 项未显示' : ''),
    legend: Object.entries(palette).map(([title, color]) => ({ title, color })),
  }
}
