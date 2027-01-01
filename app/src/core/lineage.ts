import { referenced } from './model.ts'
import type { Evidence } from './model.ts'

export type Grouping = {
  group: Map<string, string>
  members: Map<string, string[]>
  reasons: Map<string, string[]>
  suspected: Set<string>
  examined: number
  limited: number
}

// Retain product IDs, pagination and hash routes. Only remove known analytics parameters.
export function sourceAddress(raw: string) {
  try {
    const u = new URL(raw)
    if (!/^https?:$/.test(u.protocol)) return raw
    if (!/^#(?:!|\/)/.test(u.hash)) u.hash = ''
    for (const k of [...u.searchParams.keys()])
      if (/^(?:utm_\w+|gclid|fbclid|msclkid)$/i.test(k)) u.searchParams.delete(k)
    return u.href
  } catch {
    return raw
  }
}

type Sketch = { body: string; marks: string; head: string; slots: number[] }
const cache = new WeakMap<Evidence, { text: string; normalized: string; sketch: Sketch | null }>()
const strip = /^(?:【转发】|(?:转发|转载|转自|摘录|原文|分享|据悉|快讯)[:：])\s*/
function sketch(t: string): Sketch | null {
  // Candidate generation only. A match still has to pass the full comparison.
  if (t.length < 36 || t.length > 4096) return null
  const body = t.replace(/[，,。；;、！!：:“”‘’《》【】]/g, '')
  if (body.length < 32) return null
  const marks = (
    t.match(
      /[+-]?\d+(?:[.:/-]\d+)*|[a-z]+|[零〇一二三四五六七八九十百千万两]+|[无未不否禁停限仅失关开南北东西左右上下新旧冷热早晚增降远近内外单双甲乙丙丁正负]|除外|取消|恢复|暂停|撤销|可能|预计|计划|辟谣|传闻|据说|工作日|周末|每天|明天|昨天|今天|(?:星期|周)[日天]|(?:\p{Script=Han}{2,4})(?=小区|大厦|园区|片区|街道|大道|号楼|单元|小镇)/gu,
    ) ?? []
  ).join('|')
  const bottom = [Infinity, Infinity, Infinity, Infinity, Infinity, Infinity, Infinity, Infinity]
  for (let i = 0; i <= body.length - 4; i++) {
    let h = 2166136261
    for (let j = i; j < i + 4; j++) h = Math.imul(h ^ body.charCodeAt(j), 16777619)
    const n = h >>> 0
    const slot = n % bottom.length
    if (n < bottom[slot]) bottom[slot] = n
  }
  return { body, marks, head: body.slice(0, 8), slots: bottom.filter(Number.isFinite) }
}
function fingerprint(d: Evidence) {
  const old = cache.get(d)
  if (old?.text === d.text) return old
  const normalized = d.text
    .normalize('NFKC')
    .toLowerCase()
    .replace(strip, '')
    .replace(/\s+/g, (m: string, offset: number, s: string) =>
      /\d/.test(s[offset - 1] ?? '') && /\d/.test(s[offset + m.length] ?? '') ? ' ' : '',
    )
  const result = { text: d.text, normalized, sketch: sketch(normalized) }
  cache.set(d, result)
  return result
}
function similar(a: Sketch, b: Sketch) {
  if (
    a.marks !== b.marks ||
    a.head !== b.head ||
    Math.min(a.body.length, b.body.length) < 0.84 * Math.max(a.body.length, b.body.length)
  )
    return false
  if (a.body === b.body) return true
  // Use actual words for the final decision, so collisions in the index cannot group documents.
  let common = 0
  const words = new Set<string>()
  for (let i = 0; i <= a.body.length - 4; i++) words.add(a.body.slice(i, i + 4))
  const other = new Set<string>()
  for (let i = 0; i <= b.body.length - 4; i++) other.add(b.body.slice(i, i + 4))
  for (const w of words) if (other.has(w)) common++
  return 2 * common >= 0.81 * (words.size + other.size)
}
type Probe = { doc: Evidence; item: Sketch; root: string; targets: string }

export function groupSources(docs: Evidence[], includeInactive = false): Grouping {
  const parent = new Map<string, string>(),
    tags = new Map<string, string>()
  const reasons = new Map<string, string[]>()
  const root = (x: string) => {
    let y = x
    while (parent.get(y) && parent.get(y) !== y) y = parent.get(y)!
    if (y !== x) parent.set(x, y)
    return y
  }
  const note = (id: string, why: string) => {
    const list = reasons.get(id) ?? []
    if (!list.includes(why)) list.push(why)
    reasons.set(id, list)
  }
  const prepared: { doc: Evidence; item: Sketch }[] = []
  let limited = 0,
    examined = 0
  for (const d of docs) {
    parent.set(d.id, d.id)
    if (d.inactiveAt && !includeInactive) continue
    const { normalized, sketch: item } = fingerprint(d)
    function connect(key: string, why: string) {
      const other = tags.get(key)
      if (!other) {
        tags.set(key, d.id)
        return
      }
      parent.set(root(d.id), root(other))
      note(other, why)
      note(d.id, why)
    }
    if (d.origin.trim()) connect('origin:' + d.origin.trim().toLowerCase(), '相同的来源链标识')
    if (d.url) connect('url:' + sourceAddress(d.url), '同一网址（忽略跟踪参数）')
    for (const f of d.files) if (!f.container || !d.origin.trim()) connect('file:' + f.hash, '同一附件')
    if (normalized.length >= 8) connect('body:' + normalized, '相同正文或明确转发')
    else if (normalized && !d.origin.trim() && !d.url && !d.files.length)
      connect(
        'short:' + JSON.stringify([d.source, normalized, d.date, referenced(d).sort()]),
        '同一来源、日期、对象的相同短文',
      )
    if (!item && normalized.length > 4096) limited++
    if (item && !d.independent && d.channel !== '实地考察' && d.nature !== '体验')
      prepared.push({ doc: d, item })
  }

  // A suspected repost is counted conservatively, never used as a transitive bridge:
  // compare only with a representative of a hard chain, not with other inferred copies.
  const seen = new Set<string>(),
    suspected = new Set<string>()
  const probes = new Map<number, Probe[]>()
  const candidates = prepared.map(x => ({ ...x, root: root(x.doc.id) }))
  for (const { doc, item, root: base } of candidates) {
    if (seen.has(base)) continue
    seen.add(base)
    const targets = JSON.stringify(referenced(doc).sort())
    const near = new Set<Probe>()
    for (const key of item.slots) for (const p of probes.get(key) ?? []) near.add(p)
    let match: Probe | undefined
    for (const p of near) {
      if (
        p.doc.date !== doc.date ||
        p.targets !== targets ||
        p.item.marks !== item.marks ||
        p.item.head !== item.head
      )
        continue
      examined++
      if (similar(p.item, item)) {
        match = p
        break
      }
    }
    if (match) {
      parent.set(base, match.root)
      suspected.add(match.root)
      for (const id of [doc.id, match.doc.id]) note(id, '同日同范围、关键数字一致，正文高度重合，疑似转载')
      continue
    }
    const p = { doc, item, root: base, targets }
    let full = false
    for (const key of item.slots) {
      const list = probes.get(key) ?? []
      if (list.length >= 12) {
        full = true
        continue
      }
      list.push(p)
      probes.set(key, list)
    }
    if (full) limited++
  }
  const group = new Map<string, string>(),
    members = new Map<string, string[]>()
  for (const d of docs) {
    const k = root(d.id)
    group.set(d.id, k)
    if (!members.has(k)) members.set(k, [])
    members.get(k)!.push(d.id)
  }
  return { group, members, reasons, suspected, examined, limited }
}
