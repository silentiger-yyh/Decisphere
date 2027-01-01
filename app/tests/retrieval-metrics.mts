// Replay audit only. An extra participant on the same page does not turn
// a partial encounter into an intentional review of the whole nominated route.
type Primary = { keys: string[] }[]
type Plan = { batches: { items: { id: string }[] }[]; routes: { why: string; ids: string[] }[] }
export function classifyMeetings(primary: Primary, plan: Plan, budget: number) {
  const pages = plan.batches.slice(0, budget).map(b => new Set(b.items.map(u => u.id)))
  return (x: string, y: string) => {
    if (!x || !y || x === y) throw Error('回放目标缺失或重复。')
    const first = primary.some(b => b.keys.includes(x) && b.keys.includes(y))
    const meeting = pages.findIndex(page => page.has(x) && page.has(y)) + 1
    const proposals = plan.routes.filter(
      r => r.why !== '交错抽查' && r.ids.includes(x) && r.ids.includes(y),
    )
    const completed = proposals.find(r => pages.some(page => r.ids.every(id => page.has(id))))
    const category: 'first' | 'directed' | 'incidental' | 'missed' = first
      ? 'first'
      : completed
        ? 'directed'
        : meeting
          ? 'incidental'
          : 'missed'
    return { category, first, meeting, reason: completed?.why ?? '', nominated: proposals.length > 0 }
  }
}
export function countMeetings(pairs: [string, string][], primary: Primary, plan: Plan, budget: number) {
  const classify = classifyMeetings(primary, plan, budget)
  const counts = { first: 0, directed: 0, incidental: 0, missed: 0 }
  for (const [x, y] of pairs) counts[classify(x, y).category]++
  return { ...counts, directedPlusFirst: counts.first + counts.directed }
}
