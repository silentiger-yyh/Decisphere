import type { windowLocator } from '../../core/anchors.ts'

type Locator = ReturnType<typeof windowLocator>

// The model can point instead of copying. The alias has meaning only in one
// slot of one request. Do not accept offsets supplied by the model. Resolve
// a whole, visible, unique slice again at validation, with the same limits.
export function quoteBook(
  key: string,
  text: string,
  measurements: { quote: string }[],
  locate: Locator,
  budget: number,
) {
  const choices = new Map<string, string>()
  const seen = new Set<string>()
  const lines = text.split(/(?:\r?\n|(?<=[。！？；]))/u)
  // Prefer complete clauses to shorter measurements so qualifications survive.
  for (const quote of [...lines, ...measurements.map(x => x.quote)]) {
    if (choices.size >= 8 || budget < 5) break
    const value = quote.trim()
    if (value.length > Math.min(100, budget) || seen.has(value) || /@s\d+\./.test(value)) continue
    const span = locate(value, 5, 100)
    if (!span || span.quote !== value) continue
    choices.set('@' + key + '.' + (choices.size + 1), value)
    seen.add(value)
    budget -= value.length
  }
  return choices
}

export function resolveQuote(
  slot: { choices: Map<string, string>; locate: Locator },
  raw: string,
  limit: number,
) {
  const q = raw.trim()
  const value = q.startsWith('@') ? slot.choices.get(q) : q
  if (!value) return
  return slot.locate(value, 5, limit)
}
