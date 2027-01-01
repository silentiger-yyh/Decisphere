import type { Row, Cell } from './engine.ts'
import { fmt } from './model.ts'

export const epsilon = 1e-7
export function sameUnknown(c: Cell, d: Cell) {
  return (
    c.metric.key === d.metric.key &&
    c.val === null &&
    d.val === null &&
    c.weight === d.weight &&
    c.used.length > 0 &&
    c.used.every(t => t.claim.tree) &&
    c.used.length === d.used.length &&
    c.used.every(t => d.used.some(q => q.doc.id === t.doc.id && q.claim === t.claim))
  )
}

export type TestOutcome =
  | '硬门槛'
  | '单项改序'
  | '联合核实'
  | '只能追平'
  | '巩固领先'
  | '共享证据'
  | '缩小区间'
  | '建立基准'
type Assessment = {
  kind: TestOutcome
  reason: string
  good: string
  bad: string
  target?: number
  cutoff?: number
  partners?: string[]
  against?: string
}
export type VerificationTask = Assessment & {
  r: Row
  c: Cell
  strength: number
  action: string
  mayChange: boolean
  canChangeAlone: boolean
  canSecureAlone: boolean
}

type Threat = { r: Row; tied: Set<string>; ceiling: number }
const title = (c: Cell) => c.metric.label
const points = (v: number) => fmt(Math.max(0, v), 3) + ' 分'
const span = (c: Cell) => c.hi - c.lo

// One inequality per distinct set of shared observations. Within a set, the
// highest rival ceiling dominates every lower ceiling. Across sets, no single
// total works: a contribution can cancel against one rival and help against another.
function jointDefence(leader: Row | undefined, relevant: Threat[]) {
  if (!leader || relevant.length < 2 || !relevant.some(t => t.tied.size)) return
  const gaps = leader.gaps.filter(g => span(g) > epsilon).sort((a, b) => span(b) - span(a))
  const seen = new Set<string>()
  const bounds = relevant.flatMap(({ r, tied, ceiling }) => {
    const cells = gaps.filter(c => !tied.has(c.metric.key))
    const key = JSON.stringify(cells.map(c => c.metric.key))
    if (seen.has(key)) return []
    seen.add(key)
    const room = cells.reduce((total, c) => total + span(c), 0)
    return [{ name: r.entity.name, cells, room, need: Math.max(0, ceiling - leader.lo) }]
  })
  if (bounds.length < 2) return
  const hard = bounds.find(b => b.room < b.need - epsilon) ?? bounds.find(b => b.room <= b.need + epsilon)
  const details =
    bounds
      .slice(0, 4)
      .map(({ name, cells, need }) => {
        const labels = cells.length > 4 ? '非共享项' : cells.map(title).join('、')
        return (
          '对' + name + '，' + labels + (cells.length > 1 ? '合计' : '') + '须超过 ' + points(need) + '。'
        )
      })
      .join('\n') +
    (bounds.length > 4 ? '\n列出前 4 组。试算会同时核对全部 ' + bounds.length + ' 组。' : '')
  return (c: Cell): Assessment | undefined => {
    const own = bounds.filter(b => b.cells.includes(c))
    if (!own.length || span(c) < epsilon) return
    if (hard) {
      const tie = Math.abs(hard.room - hard.need) <= epsilon
      return {
        kind: tie ? '只能追平' : '缩小区间',
        against: hard.name,
        reason: '与' + hard.name + '比较时要先抵消共享读数。',
        good: '其余缺口最多贡献 ' + points(hard.room) + '，要守住领先需超过 ' + points(hard.need) + '。',
        bad: (tie ? '全部补满也只能追平对方上界。' : '只补自己仍无法保证领先。') + '请核实对方的缺口。',
      }
    }
    const all = own.length === bounds.length
    const alone = all && span(c) > bounds[0].need + epsilon
    const required = new Set<string>()
    for (const b of bounds) {
      let total = b.cells.includes(c) ? span(c) : 0
      for (const g of b.cells) {
        if (total > b.need + epsilon) break
        if (g === c) continue
        required.add(title(g))
        total += span(g)
      }
    }
    // The limiting lower bound on this measurement can come from a rival
    // other than the one with the largest total score.
    const tight = own.reduce((a, b) => (b.need - b.room > a.need - a.room ? b : a))
    const cutoff = tight.need - (tight.room - span(c))
    return {
      kind: alone ? '巩固领先' : '联合核实',
      partners: [...required],
      target: alone ? bounds[0].need : undefined,
      cutoff: Math.max(0, cutoff),
      reason: alone
        ? '抵消共享项后，本项贡献超过 ' + points(bounds[0].need) + ' 即可守住领先。'
        : '共享读数只在部分候选之间抵消。要守住领先，以下条件必须同时成立。',
      good: details,
      bad:
        cutoff >= -epsilon
          ? '本项贡献不超过 ' + points(cutoff) + '，即使其他项满分也无法保证超过' + tight.name + '。'
          : '只看合计分不够，逐组试算后再决定是否继续核实。',
    }
  }
}

// Evaluate the contribution needed to tie. This is an attainable-score
// envelope, not an expectation, likelihood or recommendation to change weights.
export function verificationScope(rows: Row[], leader: Row | undefined, weight: number) {
  const tasks: VerificationTask[] = []
  const active = rows.filter(r => r.gate !== '拦截')
  const rivals = active.filter(r => r !== leader)
  const leaderCells = new Map(leader?.cells.map(c => [c.metric.key, c]))
  const comparable = (r: Row) =>
    r.gaps.filter(
      c =>
        c.weight &&
        c.hi - c.lo > epsilon &&
        !(leader && r !== leader && sameUnknown(c, leaderCells.get(c.metric.key)!)),
    )
  const available = new Map(rivals.map(r => [r, comparable(r)]))
  const threats = rivals
    .map(r => {
      const tied = new Set(
        r.gaps.filter(c => leader && sameUnknown(c, leaderCells.get(c.metric.key)!)).map(c => c.metric.key),
      )
      return { r, tied, ceiling: r.lo + available.get(r)!.reduce((v, c) => v + c.hi - c.lo, 0) }
    })
    .sort((x, y) => y.ceiling - x.ceiling)
  const relevant = leader ? threats.filter(t => t.ceiling >= leader.lo - epsilon) : []
  const defence = jointDefence(leader, relevant)
  for (const r of active) {
    if (!r.gaps.length) continue
    const gaps = r === leader ? r.gaps.filter(c => c.hi - c.lo > epsilon) : available.get(r)!
    const upper = r.lo + gaps.reduce((v, c) => v + c.hi - c.lo, 0)
    const threshold = leader ? leader.lo - r.lo : 0
    function assess(c: Cell): Assessment {
      const size = c.hi - c.lo
      if (c.gate === '待核') {
        const rule = (c.metric.ideal > c.metric.worst ? '至少 ' : '至多 ') + c.metric.limit + c.unit
        const others = r.pending.filter(t => t !== c)
        return {
          kind: '硬门槛',
          reason: title(c) + '要求' + rule + '，不符合即拦截。',
          good: others.length
            ? '通过本项后，仍需核实' + others.slice(0, 3).map(title).join('、') + '。'
            : weight && leader && upper < leader.lo - epsilon
              ? '通过后即使其余项满分，也无法追平当前领先下界。'
              : '若通过，所有硬门槛均已满足。仍要看可用读数。',
          bad: '若不通过，先停止为该候选补充软偏好。其他指标无法补偿门槛。',
        }
      }
      if (!leader || !weight || !rivals.length) {
        return {
          kind: '建立基准',
          reason: '暂无两项可比较的候选，先建立同口径基准。',
          good: '补充后可缩小 ' + points(size) + ' 的不确定范围。',
          bad: '没有对照时不推断排名变化。',
        }
      }
      const lock = r === leader
      const top = threats[0]
      if (!lock && threshold < -epsilon)
        return {
          kind: '缩小区间',
          against: leader.entity.name,
          reason: '已有下界高于目前首位，先确认该候选能否通过全部门槛。',
          good: '核实本项会缩小 ' + points(size) + ' 的区间。',
          bad: '即使本项不得分，已有下界不变。',
        }
      if (lock && defence) {
        const assessment = defence(c)
        if (assessment) return assessment
      }
      const against = lock ? top.r.entity.name : leader.entity.name
      const shared = lock ? top.tied.has(c.metric.key) : sameUnknown(c, leaderCells.get(c.metric.key)!)
      if (shared)
        return {
          kind: '共享证据',
          against,
          reason: '与' + against + '共享同一组上级观测。',
          good: '核实一次可同时更新关联候选。',
          bad: '在相同权重下，本项对这两者的分差相互抵消。',
        }
      const goal = lock ? top.ceiling - r.lo : threshold
      // For the leader use the most competitive non-blocked rival, assuming
      // its pending gates pass. A shared unknown cannot secure an advantage.
      const usable = lock ? gaps.filter(g => !top.tied.has(g.metric.key)) : gaps
      const room = lock ? usable.reduce((v, g) => v + g.hi - g.lo, 0) : upper - r.lo
      if (goal > room + epsilon || goal < -epsilon || size < epsilon) {
        return {
          kind: '缩小区间',
          against,
          reason:
            goal < -epsilon
              ? '现有下界已经领先其余可行上界。'
              : goal > room + epsilon
                ? '即使补满可用分差也不能超过' + against + '。'
                : '这一项不会增加当前下界。',
          good: '最多缩小 ' + points(size) + ' 的不确定范围。',
          bad:
            lock && goal > room + epsilon
              ? '还需核实对方的缺口才能排除反超。'
              : '仅为判断首位时，可暂缓核实。',
        }
      }
      const cutoff = goal - (room - size)
      const stop =
        cutoff > epsilon
          ? '本项若低于 ' + points(cutoff) + '，其余项满分也无法' + (lock ? '确保领先。' : '追平。')
          : '只查这一项得到低值，仍需看其他缺口。'
      const base = { against, target: Math.max(0, goal), cutoff: Math.max(0, cutoff) }
      if (Math.abs(goal - room) <= epsilon)
        return {
          ...base,
          kind: '只能追平',
          reason: lock ? '即使补满也只能追平对方上界。' : '即使全部拿满也只能追平当前首位下界。',
          good: '刚好相等是并列，不能据此宣称反超。',
          bad: stop,
        }
      if (!lock && r.pending.length && size > goal + epsilon)
        return {
          ...base,
          kind: '联合核实',
          partners: r.pending.map(title),
          reason: '贡献超过 ' + points(goal) + ' 还需通过 ' + r.pending.length + ' 个待核门槛。',
          good: '先查' + r.pending.slice(0, 3).map(title).join('、') + '，再比较可用分数。',
          bad: stop,
        }
      if (size > goal + epsilon) {
        return {
          ...base,
          kind: lock ? '巩固领先' : '单项改序',
          reason: '本项贡献超过 ' + points(goal) + (lock ? ' 可守住领先。' : ' 即可超过首位下界。'),
          good: lock
            ? '只补这一项，便可能使下界高于所有竞争上界。'
            : '只补这一项，可能使下界反超' + against + '。其他候选补证后可能再变化。',
          bad: stop,
        }
      }
      const partners = usable.filter(x => x !== c).sort((x, y) => y.hi - y.lo - (x.hi - x.lo))
      let sum = size
      const required: string[] = []
      for (const partner of partners) {
        if (sum > goal + epsilon) break
        required.push(title(partner))
        sum += partner.hi - partner.lo
      }
      return {
        ...base,
        kind: '联合核实',
        partners: required,
        reason: '单查最多补 ' + points(size) + '，需合计超过 ' + points(goal) + '。',
        good:
          '若本项满分，其他缺口仍需贡献超过 ' +
          points(goal - size) +
          '。可一起核实' +
          required.slice(0, 3).join('、') +
          (required.length > 3 ? '等 ' + required.length + ' 项' : '') +
          '。',
        bad: stop,
      }
    }
    for (const c of r.gaps) {
      const info = assess(c)
      const reachable = !leader || r === leader || upper >= leader.lo - epsilon
      const priority = {
        硬门槛: reachable ? 8 : 2,
        单项改序: 7,
        巩固领先: 6,
        联合核实: 5,
        只能追平: 4,
        建立基准: 3,
        共享证据: 1,
        缩小区间: 0,
      }[info.kind]
      const action =
        c.flag === '冲突'
          ? '核对不同口径'
          : c.flag === '过期'
            ? '更新已过期资料'
            : c.flag === '待核'
              ? '核实原始资料'
              : '补充同口径数据'
      tasks.push({
        ...info,
        r,
        c,
        action,
        mayChange: reachable && priority >= 4,
        canChangeAlone: info.kind === '单项改序',
        canSecureAlone: info.kind === '巩固领先',
        strength: priority * 1000 + (c.flag === '冲突' ? 150 : 0) + Math.round((c.hi - c.lo) * 1000) / 1000,
      })
    }
  }
  tasks.sort((x, y) => y.strength - x.strength)
  // Compare time only between tasks with known costs of equivalent priority.
  // Unspecified time is not an estimate of zero.
  for (let i = 0; i < tasks.length; ) {
    let j = i + 1
    while (j < tasks.length && Math.abs(tasks[j].strength - tasks[i].strength) < epsilon) j++
    const known = tasks
      .slice(i, j)
      .filter(t => t.c.metric.verificationMinutes !== undefined)
      .sort((a, b) => a.c.metric.verificationMinutes! - b.c.metric.verificationMinutes!)
    let n = 0
    for (let k = i; k < j; k++)
      if (tasks[k].c.metric.verificationMinutes !== undefined) tasks[k] = known[n++]
    i = j
  }
  const threatsInRange = new Set(relevant.map(t => t.r))
  return { tasks, contenders: rivals.filter(r => r.rank !== 1 && threatsInRange.has(r)) }
}
