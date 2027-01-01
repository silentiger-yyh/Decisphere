import { claimCheck } from '../../core/engine.ts'
import type { Row, Cell } from '../../core/engine.ts'
import { fmt } from '../../core/model.ts'

/** The evidence audit describes the data. It never acts as a multiplier on utility. */
export function strength(cell: Cell) {
  const chains = new Set<string>(),
    verified = new Set<string>()
  for (const r of cell.used) {
    chains.add(r.origin)
    if (!r.autoScope && claimCheck(r.doc, r.claim) === '已核实') verified.add(r.origin)
  }
  return {
    supporting: chains.size,
    confirmed: verified.size,
    copies: cell.used.length - chains.size,
    text: cell.used.length
      ? cell.used.length + ' 份观测来自 ' + chains.size + ' 条来源链，其中 ' + verified.size + ' 条已核实。'
      : '',
  }
}
export function evidenceReport(r: Row) {
  const cells = r.cells
  const measured = cells.filter(c => c.val !== null)
  const current = measured.filter(c => c.flag === '确定')
  const corroborated = current.filter(c => c.count >= 2)
  const conflicts = cells.filter(c => c.flag === '冲突')
  const gates = cells.filter(c => c.metric.limit !== null)
  const missingGates = gates.filter(c => c.flag !== '确定')
  const pct = (n: number) => (cells.length ? fmt((100 * n) / cells.length, 0) + '%' : '—')
  const coveredWeight = measured.reduce((n, c) => n + c.weight, 0)
  const summary = !cells.length
    ? '还没有适用的指标'
    : conflicts.length
      ? '存在分歧'
      : cells.some(c => c.flag === '假设')
        ? '依赖假设'
        : measured.some(c => c.flag === '初判')
          ? '含待核读数'
          : !measured.length
            ? '缺少证据'
            : missingGates.length
              ? '门槛待核'
              : current.length < cells.length
                ? '证据不全'
                : corroborated.length === current.length
                  ? '多源相符'
                  : '含单源'
  const scope = cells.length
    ? '已核实 ' +
      current.length +
      ' 项，' +
      corroborated.length +
      ' 项有至少两条已核实来源链。' +
      (conflicts.length ? '另有 ' + conflicts.length + ' 项冲突。' : '') +
      (gates.length ? '硬门槛 ' + gates.length + ' 项，' + missingGates.length + ' 项未核实。' : '')
    : '先选择评价指标。'
  return {
    complete: pct(measured.length),
    measured: measured.length,
    total: cells.length,
    confirmed: current.length,
    confirmedShare: pct(current.length),
    corroborated: corroborated.length,
    uncertainGates: missingGates.length,
    conflicts: conflicts.length,
    summary,
    scope,
    explain:
      measured.length +
      ' / ' +
      cells.length +
      ' 项有可用读数' +
      (cells.some(c => c.weight) ? '，覆盖 ' + fmt(coveredWeight * 100, 1) + '% 的权重。' : '。'),
    meaning:
      '完整度按有可用读数的规则项数计算，初判和情景读数也计入。按声明、网址、附件、相同正文和疑似转载保守计数。未合并的来源也可能共用上游。证据状态不改变匹配分。',
  }
}
