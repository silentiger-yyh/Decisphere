// Diagnostic tests. They condition on a fixed discovery sample. Treating the
// remaining source groups as exchangeable is an assumption, not a guarantee.
export const policy = Object.freeze({
  level: 0.05,
  perBand: 5,
  minTest: 10,
  minShift: 0.1,
  minBenefit: 0.1,
  measures: 2048,
  peersPerUnit: 128,
  peersPerAxis: 128,
  jointVisits: 6000000,
  tailExpressions: 80,
  tailEdges: 250000,
  expressions: 160,
  concepts: 32,
  cues: 6,
  pairs: 96,
  joint: 24,
  words: 48,
  mixed: 48,
  maxTokens: 80000,
  termsPerGroup: 96,
  maxCitations: 4,
  formulas: 24,
  maxFormulaNeighbors: 32,
  relativeGap: 0.01,
  minAgreement: 0.85,
  probes: 80,
})
const logs = [0]
function fact(n: number) {
  while (logs.length <= n) logs.push(logs.at(-1)! + Math.log(logs.length))
  return logs[n]
}
function choose(n: number, k: number) {
  return k < 0 || k > n ? -Infinity : fact(n) - fact(k) - fact(n - k)
}
function tail(start: number, end: number, logProb: (k: number) => number) {
  let total = 0
  for (let i = start; i <= end; i++) total += Math.exp(logProb(i))
  return Math.min(1, total)
}
// One outcome per group. Exact ties do not count as wins.
export function signTail(wins: number, losses: number) {
  const n = wins + losses
  return tail(wins, n, k => choose(n, k) - n * Math.LN2)
}
// P[X >= both | fixed margins]. Never treats non-mention as evidence
// of the absence of the underlying event.
export function coTail(both: number, left: number, right: number, total: number) {
  return tail(
    both,
    Math.min(left, right),
    k => choose(left, k) + choose(total - left, right - k) - choose(total, right),
  )
}
export function median(sorted: number[]) {
  const h = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[h] : (sorted[h - 1] + sorted[h]) / 2
}
export const asc = (a: number, b: number) => a - b
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
export const adjusted = (p: number, tests: number) => Math.min(1, p * Math.max(tests, 1))
export type Verdict = '支持复现' | '反向或变差' | '证据不足' | '未通过' | '待查线索'
export type Check = { state: Verdict; why: string; p: number; adjusted: number }
export function check(p: number, tests: number, few: string, against: string, other: string): Check {
  const value = adjusted(p, tests)
  const state = few
    ? '证据不足'
    : against
      ? '反向或变差'
      : other || value > policy.level
        ? '未通过'
        : '支持复现'
  return {
    state,
    p,
    adjusted: value,
    why:
      few ||
      against ||
      other ||
      (value > policy.level
        ? '留出差异未超过本轮多项检验的要求。'
        : '在本次留出组重现。仍需用新来源或后续资料复核。'),
  }
}
