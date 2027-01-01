import type { Book } from '../../engines/cognition/hypotheses/index.ts'
import { cmp } from '../../engines/cognition/hypotheses/calibration.ts'
import type { Card } from './hypothesis-cards.ts'

// Presentation only: never pick a p-value for a family or feed a family
// representative back to discovery. Keep all directions, including failures.
export function groupTests(cards: Card[], book: Book) {
  const groups = new Map<string, Card[]>()
  const identity = new Map<string, string>()
  const size = new Map<string, number>()
  const veto = new Set<string>()
  for (const t of book.models) {
    const { outcome, cause, key } = t.proposal
    if (cause.type !== '数值') continue
    const variables = [outcome.key, cause.axis.key]
    if (cause.second) variables.push(cause.second.key)
    identity.set(key, JSON.stringify([outcome.document ?? false, ...variables.sort(cmp)]))
    size.set(key, t.valid)
    if (t.time?.blocked) veto.add(key)
  }
  for (const c of cards) {
    const code = identity.get(c.key)
    if (!code) continue
    const group = groups.get(code) ?? []
    group.push(c)
    groups.set(code, group)
  }
  const groupOf = (key: string) => groups.get(identity.get(key) ?? '') ?? []
  function summary(c: Card) {
    const all = groupOf(c.key)
    if (all.length < 2) return ''
    const yes = all.filter(r => r.state === '支持复现').length
    const no = all.filter(r => r.state === '反向或变差').length
    const paused = all.filter(r => veto.has(r.key)).length
    return (
      '同一组量有 ' +
      all.length +
      ' 项检验，' +
      yes +
      ' 项复现' +
      (no ? '，' + no + ' 项反向或变差' : '') +
      (paused ? '，' + paused + ' 项暂停试算' : '') +
      '。'
    )
  }
  const precedence = (c: Card) =>
    veto.has(c.key) ? 0 : c.state === '支持复现' ? 1 : c.state === '反向或变差' ? 2 : 3
  for (const group of groups.values())
    group.sort(
      (a, b) => precedence(a) - precedence(b) || size.get(b.key)! - size.get(a.key)! || cmp(a.key, b.key),
    )
  return {
    primary: (c: Card) => !identity.has(c.key) || groupOf(c.key)[0] === c,
    summary,
    alternatives: (key: string) =>
      groupOf(key)
        .filter(c => c.key !== key)
        .map(c => ({
          key: c.key,
          state: c.state,
          title: c.title,
          change: c.change,
          valid: size.get(c.key),
          paused: veto.has(c.key),
        })),
  }
}
