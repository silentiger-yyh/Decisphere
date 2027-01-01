// UTF-16 half-open intervals, as used by both String.slice and the desktop.
// Never rewrite a quote to include text between disjoint fragments.
export type Span = { start: number; end: number; quote: string; alignment: '原句' | '空白差异' }

const hidden = /\[(?:链接|邮箱|证件号|手机号)已隐藏\]/
const shrink = (s: string) => s.replace(/\s/g, '')
const joined = (s: string) => s.replace(/([0-9A-Za-z.])\s+(?=[0-9A-Za-z.])/g, '$1\u0000').replace(/\s/g, '')
function cutsNumber(text: string, start: number, end: number) {
  return (
    (/\d/.test(text[start]) && /(?:\d|\d\.)$/.test(text.slice(Math.max(0, start - 2), start))) ||
    (/\d/.test(text[end - 1]) && /^(?:\d|\.\d)/.test(text.slice(end, end + 2)))
  )
}

// One lazy index per window. Even a literal occurrence is ambiguous if
// another occurrence differs only in spacing.
export function quoteLocator(text: string) {
  let folded: string | undefined
  let offsets: Uint32Array | undefined
  return (raw: string, min = 2, max = 700): Span | undefined => {
    const q = raw.trim()
    if (q.length > max || hidden.test(q)) return
    const key = shrink(q)
    if (key.length < min) return
    if (folded === undefined) {
      folded = shrink(text)
      if (folded.length !== text.length) {
        offsets = new Uint32Array(folded.length)
        let n = 0
        for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i])) offsets[n++] = i
      }
    }
    const at = folded.indexOf(key)
    if (at < 0 || folded.indexOf(key, at + 1) >= 0) return
    const start = offsets?.[at] ?? at
    const end = (offsets?.[at + key.length - 1] ?? at + key.length - 1) + 1
    const quote = text.slice(start, end)
    if (quote.length > max || cutsNumber(text, start, end) || joined(quote) !== joined(q)) return
    // A blank paragraph is a boundary. Do not quietly bridge it.
    if (/\n\s*\n/.test(quote) && quote !== q) return
    return { start, end, quote, alignment: quote === q ? '原句' : '空白差异' }
  }
}

// A name can be rendered without its grouping signs by a reader. Restore
// only a unique, complete field in an already located excerpt. This does
// not change quote matching, and is not an alias or a global identity key.
export function nameSurface(label: string, excerpt: string) {
  const name = joined(label.trim())
  if (!name || name.length > 135 || /[|｜\n\r\t]/.test(label)) return
  const group = /[（(]([^()（）\r\n]+)[)）]/g
  const fields = excerpt
    .split(/[,，。;；|｜:：\t\r\n]/)
    .map(x => x.trim())
    .filter(Boolean)
  const candidates: string[] = []
  let qualifierLost = false
  for (const field of fields) {
    if (field.length > 135) continue
    const f = joined(field)
    if (f === name) {
      candidates.push(field)
      continue
    }
    if (!/[()（）]/.test(f)) continue
    if (f.startsWith(name + '(') || f.startsWith(name + '（')) qualifierLost = true
    if (/[()（）]/.test(name) || /\d[()（）]\d/.test(f)) continue
    const flat = f.replace(group, '$1')
    if (flat === name) candidates.push(field)
  }
  if (qualifierLost || (candidates.length > 1 && candidates.some(c => joined(c) !== name)))
    return { kind: 'ambiguous' } as const
  if (candidates.length === 1 && joined(candidates[0]) !== name)
    return { kind: 'surface', name: candidates[0] } as const
  // A short string within an unbroken field may be an abbreviation. The
  // surrounding text is never silently adopted as the full name.
  if (
    !candidates.length &&
    /[|｜\t]/.test(excerpt) &&
    fields.some(field => {
      const t = joined(field)
      return t !== name && t.endsWith(name) && /^[\p{L}\d]{2,60}$/u.test(t)
    })
  )
    return { kind: 'partial' } as const
}

// For redacted text, never transfer masked offsets to the original. Require
// an unambiguous exact slice there as well. A known unmasked window can
// disambiguate a repeated phrase in a different part of the document.
export function windowLocator(text: string, window: string, start?: number) {
  const visible = quoteLocator(window)
  const direct = start !== undefined && start >= 0 && text.slice(start, start + window.length) === window
  let original: ReturnType<typeof quoteLocator> | undefined
  return (q: string, min = 2, max = 700): Span | undefined => {
    const hit = visible(q, min, max)
    if (!hit) return
    if (direct) {
      const a = start + hit.start,
        b = start + hit.end
      return cutsNumber(text, a, b) ? undefined : { ...hit, start: a, end: b }
    }
    original ??= quoteLocator(text)
    const raw = original(hit.quote, min, max)
    if (raw?.quote === hit.quote) return { ...raw, alignment: hit.alignment }
  }
}
