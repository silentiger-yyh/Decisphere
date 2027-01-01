import { generalUnits, metricalTail, literalReading } from '../../../core/measurement.ts'
import { recordCells } from '../../../core/record.ts'
import type { Entity, Evidence, Metric } from '../../../core/model.ts'
import type { Unit } from './partition.ts'

const familiar = new RegExp('^(?:' + generalUnits + ')$', 'i')
// A measured cell is a reporting opportunity, not a free mention of its
// field label. This includes approximate amounts which are not admissible
// as facts. Only consider a short single scalar clause with an actual unit.
const scalar =
  /(?:^|[\n，。！？；;,!?、｜|\t])([ \p{L}]{2,26}[：:= ]{0,3})[+-]?\d+(?:\.\d+)?[ \t]*([mM]2|[\p{L}℃°%‰㎡²³μµ/·]{1,18})(?=[ \t]*(?:[\n，。！？；;,!?、｜|]|$))/gu

function measured(match: RegExpMatchArray) {
  const raw = match[0].slice(match[0].indexOf(match[1]))
  return familiar.test(match[2]) || !!metricalTail(match[2]) || !!literalReading(raw)
}

// Controls must have a similar opportunity to mention the same information.
// No value, field name, document title or outcome determines the stratum.
export function reportingForm(u: Unit) {
  let hasQuantity = false
  for (const d of u.docs) {
    if (recordCells(d.text)) return '多字段表'
    if (hasQuantity) continue
    if (d.claims.some(c => c.unit && !c.condition && !c.personal)) hasQuantity = true
    else
      for (const m of d.text.matchAll(scalar))
        if (measured(m)) {
          hasQuantity = true
          break
        }
  }
  return hasQuantity ? '含读数的资料' : '普通叙述'
}

// A product code or an entity's alias occurring within an ICU segment is
// identity evidence, not a second observation about that entity. Only mask
// occurrences of the complete known name in this subject's own records.
// The same word elsewhere, and the unfiltered counterexample index, survive.
export function structureGuard(entities: Entity[]) {
  const names = new Map(entities.map(e => [e.id, [e.name, ...e.aliases].filter(s => s.length >= 2)]))
  const cache = new WeakMap<Evidence, Uint8Array | null>()
  function identity(u: Unit, d: Evidence) {
    const old = cache.get(d)
    if (old !== undefined) return old
    let bits: Uint8Array | null = null
    for (const name of names.get(u.subject) ?? []) {
      for (let i = d.text.indexOf(name); i !== -1; i = d.text.indexOf(name, i + 1)) {
        bits ??= new Uint8Array(d.text.length)
        bits.fill(1, i, i + name.length)
      }
    }
    // Explicit field labels can co-occur mechanically with the contents
    // of a form. Require an unambiguous, literal occurrence in this cell.
    for (const c of d.claims) {
      if (!c.unit || !c.quote || c.label.length < 2 || !c.quote.includes(c.label)) continue
      const q = d.text.indexOf(c.quote)
      const at = c.quote.indexOf(c.label)
      const after = c.quote.slice(at + c.label.length)
      if (q < 0 || d.text.indexOf(c.quote, q + 1) >= 0 || !/^[ \t:：=为是约]*[+\-]?\d/.test(after)) continue
      bits ??= new Uint8Array(d.text.length)
      bits.fill(2, q + at, q + at + c.label.length)
    }
    for (const match of d.text.matchAll(scalar)) {
      if (!measured(match)) continue
      const start = match.index! + match[0].indexOf(match[1])
      bits ??= new Uint8Array(d.text.length)
      bits.fill(2, start, start + match[1].length)
    }
    cache.set(d, bits)
    return bits
  }

  const counts = { identity: 0, suffix: 0, field: 0 }
  function allow(u: Unit, d: Evidence, word: string, at: number) {
    const bits = identity(u, d)
    if (bits) {
      let overlap = 0
      for (let k = at; k < at + word.length; k++)
        if (bits[k] && ++overlap >= 2) {
          if (bits[k] === 2) counts.field++
          else counts.identity++
          return false
        }
    }
    // Unit-like uses (including a truncated unit) right after a number
    // cannot independently verify a relationship with the quantity label.
    // Do not reject a named field value, e.g. a categorical multi-word cell.
    if (/^\p{L}{1,16}$/u.test(word) && /\d[ \t]*$/.test(d.text.slice(Math.max(0, at - 12), at))) {
      counts.suffix++
      return false
    }
    return true
  }
  // Apply the very same structural mask before allocating the limited
  // discovery vocabulary, so boilerplate cannot occupy the scarce slots.
  function prose(u: Unit, d: Evidence) {
    const bits = identity(u, d)
    if (!bits) return d.text
    const pieces: string[] = []
    let last = 0
    for (let i = 0; i < bits.length; ) {
      if (!bits[i]) {
        i++
        continue
      }
      pieces.push(d.text.slice(last, i), ' ')
      while (i < bits.length && bits[i]) i++
      last = i
    }
    pieces.push(d.text.slice(last))
    return pieces.join('')
  }
  return { allow, counts, prose }
}

type Label = Pick<Metric, 'label' | 'key' | 'unit'>
export type Hold = { key: string; label: string; unit: string; shorter: string; wrapper: string }

// Detect recurrent *framing*, without hard-coding a vocabulary, stripping
// domain qualifiers or merging different measurements. The same affix has
// to recur around distinct labels spanning distinct units. A qualified
// measurement can be meaningful: keep it for review and respect adoption.
export function repeatedFrames(metrics: Label[], adopted: Set<string>) {
  const key = (label: string, unit: string) => JSON.stringify([unit, label])
  const names = new Set(metrics.map(m => key(m.label, m.unit)))
  const frames = new Map<string, { labels: Set<string>; units: Set<string> }>()
  const seen: Hold[] = []
  for (const m of metrics) {
    if (!m.key.startsWith('field_') || !m.unit || m.label.length > 80) continue
    for (let n = 2; n < m.label.length; n++) {
      for (const side of ['prefix', 'suffix']) {
        const prefix = side === 'prefix'
        const shorter = prefix ? m.label.slice(-n) : m.label.slice(0, n)
        if (!names.has(key(shorter, m.unit))) continue
        const wrapper = prefix ? m.label.slice(0, -n) + '…' : '…' + m.label.slice(n)
        const scope = frames.get(wrapper) ?? { labels: new Set<string>(), units: new Set<string>() }
        scope.labels.add(shorter)
        scope.units.add(m.unit)
        frames.set(wrapper, scope)
        if (!adopted.has(m.key)) seen.push({ key: m.key, label: m.label, unit: m.unit, shorter, wrapper })
      }
    }
  }
  const held = new Map<string, Hold>()
  for (const v of seen) {
    const scope = frames.get(v.wrapper)!
    if (scope.labels.size < 3 || scope.units.size < 3 || held.has(v.key)) continue
    held.set(v.key, v)
  }
  return held
}
