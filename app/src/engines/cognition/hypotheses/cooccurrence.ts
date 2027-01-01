import type { Expression, Hit } from './language.ts'
import type { Partition, Unit } from './partition.ts'
import { groupOf } from './representation.ts'
import { overlaps } from './lexicon.ts'
import { fingerprint } from './partition.ts'
import { distinctPairs } from './context.ts'
import { coTail, check, policy } from './calibration.ts'

type Counts = { both: number; left: number; right: number; total: number }
export type LanguagePlan = {
  key: string
  a: Expression
  b: Expression
  stratum: string
  train: Counts
  priority: number
}
export { groupOf } from './representation.ts'
// A selected example is not the full posting list. A recurring stock
// phrase can also be in another sentence or a different record of this
// subject. Keep a bounded, literal index of short joins. Count each join
// once per subject; never splice separate records to create a phrase.
function repeatedJoin(
  u: Unit,
  x: Hit,
  y: Hit,
  a: string,
  b: string,
  counts: Map<string, number>,
  threshold: number,
) {
  const forms = new Set<string>()
  for (const d of u.docs) {
    if (d.id !== x.doc && d.id !== y.doc) continue
    if (!d.text.includes(a) || !d.text.includes(b)) continue
    for (const [left, right] of [
      [a, b],
      [b, a],
    ]) {
      let at = -1
      for (let n = 0; n < 32; n++) {
        at = d.text.indexOf(left, at + 1)
        if (at < 0) break
        const start = at + left.length
        const chunk = d.text.slice(start, start + 12 + right.length)
        const end = chunk.indexOf(right)
        if (end < 0) continue
        const bridge = chunk.slice(0, end)
        if (!/^[\p{L}\d \t-]*$/u.test(bridge)) continue
        // A short identifier can vary inside the same printed phrase.
        // Treat the slot, not its current name or serial, as the join.
        const shape = bridge
          .replace(/^[\p{L}]{1,6}[- ]?\d{3,10}/u, '#')
          .replace(/\d+/g, '#')
          .replace(/\s/g, '')
        forms.add(JSON.stringify([left, shape, right]))
      }
    }
  }
  for (const form of forms) {
    const count = (counts.get(form) ?? 0) + 1
    if (count >= threshold) return true
    counts.set(form, count)
  }
  return false
}

// A printed form or a compound word can repeat flawlessly in both halves.
// When two expressions occupy the same fixed local template, abstain.
function template(a: Expression, b: Expression, units: Unit[], total: number) {
  const forms = new Map<string, number>()
  const joins = new Map<string, number>()
  let lists = 0
  for (const u of units) {
    const x = a.hits.get(u.id),
      y = b.hits.get(u.id)
    if (!x || !y) continue
    if (repeatedJoin(u, x, y, x.literal ?? a.word, y.literal ?? b.word, joins, total * 0.9)) return true
    const lo = Math.min(x.at, y.at),
      hi = Math.max(x.at + (x.literal ?? a.word).length, y.at + (y.literal ?? b.word).length)
    if (x.doc !== y.doc) continue
    const text = u.docs.find(d => d.id === x.doc)!.text
    if (hi - lo < 256) {
      const from = text.lastIndexOf('\n', lo) + 1
      const end = text.indexOf('\n', lo)
      if (hi <= (end === -1 ? text.length : end)) {
        const line = text.slice(from, end === -1 ? text.length : end)
        const cells = line
          .split(/[|｜\t]/)
          .map(t => t.trim())
          .filter(Boolean)
        if (
          cells.length >= 2 &&
          cells.every(t => t.length <= 18 && !/[=。：:！?？]/.test(t)) &&
          ++lists >= total * 0.9
        )
          return true
      }
    }
    if (hi - lo > 45) continue
    const raw = text.slice(lo, hi)
    const form = raw.replace(/[0-9.]+/g, '#').replace(/\s/g, '')
    const n = (forms.get(form) ?? 0) + 1
    if (n >= total * 0.9) return true
    forms.set(form, n)
  }
  return false
}
export function languagePlans(part: Partition, terms: Expression[]) {
  const train = part.units.filter(u => !u.test)
  const index = new Map<string, number[]>()
  for (const [i, t] of terms.entries()) {
    for (const key of t.hits.keys()) {
      const bucket = index.get(key) ?? []
      bucket.push(i)
      index.set(key, bucket)
    }
  }
  const proposals: LanguagePlan[] = []
  const strata = new Map<string, Unit[]>()
  let probes = 0,
    templates = 0,
    constant = 0
  // Compare like reporting opportunities. Otherwise fields present in every
  // structured form become "correlated" merely because other notes are short.
  for (const stratum of new Set(train.map(groupOf))) {
    const cohort = train.filter(u => groupOf(u) === stratum)
    strata.set(stratum, cohort)
    const total = cohort.length
    const margins = terms.map(() => 0)
    const counts = new Map<number, number>()
    for (const u of cohort) {
      const ids = index.get(u.id) ?? []
      for (let i = 0; i < ids.length; i++) {
        margins[ids[i]]++
        for (let j = i + 1; j < ids.length; j++) {
          const key = ids[i] * terms.length + ids[j]
          counts.set(key, (counts.get(key) ?? 0) + 1)
        }
      }
    }
    probes += counts.size
    for (const [key, both] of counts) {
      if (both < policy.perBand) continue
      const i = Math.floor(key / terms.length),
        j = key % terms.length
      const a = terms[i],
        b = terms[j],
        left = margins[i],
        right = margins[j]
      if (overlaps(a, b)) continue
      if (Math.max(left, right) > total * 0.8 || Math.min(total - left, total - right) < policy.perBand) {
        constant++
        continue
      }
      const lift = (both * total) / (left * right)
      if (lift < 1.25) continue
      if (template(a, b, cohort, both)) {
        templates++
        continue
      }
      const priority = Math.log(lift) * Math.sqrt(both) * (a.ai || b.ai ? 1.1 : 1)
      proposals.push({
        key: fingerprint(
          'mention',
          stratum,
          ...[a, b].map(t => (t.cues ? JSON.stringify([t.word, t.cues]) : t.word)).sort(),
        ),
        a,
        b,
        stratum,
        priority,
        train: { left, right, total, both },
      })
    }
  }
  return { ...distinctPairs(proposals, strata), probes, templates, constant }
}
// A rare modifier followed by either of two unrelated outcomes may look
// significant. Recheck the association after dropping entire units whose
// representative hits are in the same local phrase. This stress test can
// only veto. Its post-exclusion estimate is not a population effect.
export function samePhrase(x: Hit, y: Hit, u: Unit) {
  if (x.doc !== y.doc) return false
  const [a, b] = x.at <= y.at ? [x, y] : [y, x]
  const end = a.at + (a.literal?.length ?? 0)
  if (b.at <= end) return true
  if (b.at - end > 12) return false
  const doc = u.docs.find(d => d.id === a.doc)
  if (!doc) return false
  return !/[\n，。！？；:：;,!?、·｜|.]/u.test(doc.text.slice(end, b.at))
}
// Sentence-level sensitivity only. A later joint use inside one sentence
// still matters if the representative hits are far apart. No new votes.
export function shareSentence(x: Hit, y: Hit, u: Unit) {
  if (x.doc !== y.doc || !x.literal || !y.literal) return false
  const doc = u.docs.find(d => d.id === x.doc)
  if (!doc) return false
  const a = x.literal,
    b = y.literal
  return doc.text
    .split(/[。；！？!?;\n]|(?<!\d)\.(?!\d)/u)
    .some(line => line.includes(a) && line.includes(b))
}

function sentenceCheck(base: Counts, removed: number, family: number) {
  const both = base.both - removed,
    total = base.total - removed,
    left = base.left - removed,
    right = base.right - removed
  const lift = left && right ? (both * total) / (left * right) : 0
  const p = coTail(both, left, right, total)
  const sensitive = removed > 0 && (both < policy.perBand || lift < 1.25 || p * family > policy.level)
  return { removed, total, both, lift, p, sensitive }
}
export function testTerms(plan: LanguagePlan, part: Partition, family: number) {
  let left = 0,
    right = 0,
    both = 0,
    negative = 0,
    caution = 0,
    across = 0
  const clear = { total: 0, left: 0, right: 0, both: 0 }
  let together = 0,
    sameSentence = 0
  const eligible = part.units.filter(u => u.test && groupOf(u) === plan.stratum)
  const total = eligible.length
  const examples: Hit[][] = [],
    counter: Hit[][] = [],
    controls: Hit[][] = []
  for (const u of eligible) {
    const x = plan.a.hits.get(u.id),
      y = plan.b.hits.get(u.id)
    // Do not turn negation or unresolved scope into silent controls.
    // Exclude the entire unit from the second, stricter mention test.
    if ((!x || x.stance === '提及') && (!y || y.stance === '提及')) {
      clear.total++
      if (x) clear.left++
      if (y) clear.right++
      if (x && y) {
        clear.both++
        if (samePhrase(x, y, u)) together++
        else if (shareSentence(x, y, u)) sameSentence++
      }
    }
    if (x) left++
    if (y) right++
    if (x && y) {
      both++
      if (x.doc !== y.doc) across++
      const neg = x.stance === '否定线索' || y.stance === '否定线索'
      const ambiguous = x.stance === '范围待核' || y.stance === '范围待核'
      if (neg) negative++
      else if (ambiguous) caution++
      const bag = neg || ambiguous ? counter : examples
      if (bag.length < policy.maxCitations) bag.push([x, y])
    } else if ((x || y) && controls.length < policy.maxCitations) controls.push([(x ?? y)!])
  }
  const lift = left && right ? (both * total) / (left * right) : 0
  const allP = coTail(both, left, right, total)
  const clearP = coTail(clear.both, clear.left, clear.right, clear.total)
  const clearLift = clear.left && clear.right ? (clear.both * clear.total) / (clear.left * clear.right) : 0
  const separate = {
    total: clear.total - together,
    left: clear.left - together,
    right: clear.right - together,
    both: clear.both - together,
  }
  const separateP = coTail(separate.both, separate.left, separate.right, separate.total)
  const separateLift =
    separate.left && separate.right
      ? (separate.both * separate.total) / (separate.left * separate.right)
      : 0
  const sentence = sentenceCheck(separate, sameSentence, family)
  const tooFew =
    Math.min(clear.left, clear.right, clear.total - clear.left, clear.total - clear.right) < policy.perBand
  // Intersection–union test. Require all controls to survive, without
  // independence assumptions or picking the better of two p-values.
  const vote = check(
    Math.max(allP, clearP, separateP),
    family,
    Math.min(left, right, total - left, total - right) < policy.perBand
      ? '两侧提及或对照组太少。'
      : tooFew
        ? '移除含否定或范围待核的组后，提及或对照不足。'
        : '',
    lift < 1 ? '留出组中两个表达反而更少一起出现。' : '',
    both < policy.perBand || lift < 1.25
      ? '留出组共提次数或相对频率不足。'
      : clear.both < policy.perBand || clearLift < 1.25
        ? '排除否定与范围待核后，共提次数或相对频率不足。'
        : separate.both < policy.perBand ||
            separateLift < 1.25 ||
            (separateP * family > policy.level && clearP * family <= policy.level)
          ? '去掉同一短语后，分开提及的证据不够。'
          : template(plan.a, plan.b, eligible, both)
            ? '留出组高度依赖同一固定措辞。'
            : '',
  )
  return {
    plan,
    vote,
    clear,
    allP,
    clearP,
    clearLift,
    separate,
    separateLift,
    separateP,
    sentence,
    together,
    total,
    left,
    right,
    both,
    negative,
    caution,
    across,
    lift,
    examples,
    counter,
    controls,
  }
}
export type TermTest = ReturnType<typeof testTerms>
