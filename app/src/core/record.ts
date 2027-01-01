// A contiguous key/value form is evidence of co-membership. Reject mixed
// prose and repeated keys instead of stitching a multi-record page together.
export type CellSpan = { label: string; value: string; start: number; end: number; quote: string }
export function recordCells(text: string) {
  if (text.length > 2500) return
  const cells: CellSpan[] = []
  const seen = new Set<string>()
  for (const hit of text.matchAll(/[^\r\n；;|｜]+/gu)) {
    const quote = hit[0].trim()
    if (!quote) continue
    const cell = quote.match(/^([\p{L}][\p{L}\d _()（）/㎡%·-]{0,23})\s*[:：=]\s*(.{1,95})$/u)
    if (!cell || /[：:=。？！!?]/.test(cell[2])) return
    const label = cell[1].trim(),
      value = cell[2].trim()
    const key = label.normalize('NFKC').replace(/\s/g, '').toLowerCase()
    if (!value || seen.has(key) || cells.length >= 40) return
    const start = hit.index! + hit[0].indexOf(quote)
    if (text.indexOf(quote) !== start || text.indexOf(quote, start + 1) >= 0) return
    seen.add(key)
    cells.push({ label, value, start, end: start + quote.length, quote })
  }
  return cells.length >= 3 ? cells : undefined
}
