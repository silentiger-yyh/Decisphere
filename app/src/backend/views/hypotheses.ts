import { z } from 'zod'
import { overlapCard, overlapCase, overlapExamples } from './overlap-card.ts'
import { groupTests } from './hypothesis-groups.ts'
import { groupOf, samePhrase, shareSentence } from '../../engines/cognition/hypotheses/cooccurrence.ts'
import { study } from '../../engines/cognition/hypotheses/index.ts'
import type { Book } from '../../engines/cognition/hypotheses/index.ts'
import { source } from '../../engines/cognition/hypotheses/observations.ts'
import { comparisonGrid } from './hypothesis-cards.ts'
import { later } from '../../engines/cognition/hypotheses/forward.ts'
import { pairs, within, forecast, benchmark } from '../../engines/cognition/hypotheses/fit.ts'
import { cmp, policy } from '../../engines/cognition/hypotheses/calibration.ts'
import { tradeoffs } from '../../engines/decision/tradeoff.ts'
import { conditionalTrial } from '../../engines/decision/conditional.ts'
import type { Decision } from '../../engines/decision/index.ts'
import { aiDirections, fmt } from '../../core/model.ts'
import type { Snapshot } from '../application/project.ts'
import type { ResearchService } from '../application/research.ts'
import {
  numbers,
  textCard,
  probeCard,
  pointRefs,
  sampleCase,
  formulaCard,
  formulaCase,
} from './hypothesis-cards.ts'
import type { Example } from './hypothesis-cards.ts'

const range = (n: number, hi: number) =>
  Math.abs(hi - n) < 1e-8 ? fmt(n, 2) : fmt(n, 2) + '–' + fmt(hi, 2)
const offset = z.number().int().min(0).max(1e7).default(0)
const query = z.object({
  key: z.string().max(80).default(''),
  offset,
  filter: z
    .enum([
      '按变量合并',
      '全部',
      '可做对照',
      '按时间',
      '条件指标',
      '联合条件',
      '待核口径',
      '未归属读数',
      '算式核对',
      '读数重叠',
      '用词与读数',
      '表达共现',
      'AI 反查',
      '支持复现',
      '反向或变差',
      '未通过',
      '证据不足',
    ])
    .default('全部'),
  evidence: z
    .enum(['重点', '支持', '反例', '相同', '后期反例', '后期支持', '发现组', '留出组'])
    .default('重点'),
  direction: z.enum(aiDirections).default('先调查'),
  q: z.string().trim().max(120).default(''),
  evidenceAt: offset,
  scoreAt: offset,
  compare: z.boolean().default(false),
})
function page<T>(items: T[], requested: number, size = 7) {
  const total = items.length
  const start = Math.min(requested, Math.max(0, Math.floor((total - 1) / size) * size))
  return {
    rows: items.slice(start, start + size),
    offset: start,
    prev: start ? Math.max(0, start - size) : -1,
    next: start + size < total ? start + size : -1,
    total,
    range: total ? start + 1 + '–' + Math.min(total, start + size) + ' / ' + total : '0',
  }
}
function numericCard(d: Decision, b: Book, t: Book['models'][number]) {
  const card = numbers(t, d)
  const n = b.siblings.get(card.key) ?? 0
  if (n > 1)
    card.warning =
      '这些变量在不同方向或时间段有 ' + n + ' 项通过。它们共享观测，不能累加为独立支持。' + card.warning
  return { ...card, historical: t.proposal.cause.type === '数值' && !!t.proposal.cause.window }
}
function details(d: Decision, b: Book, o: z.infer<typeof query>) {
  const match = b.models.find(t => t.proposal.key === o.key)
  if (match) {
    const after = o.evidence.startsWith('后期')
    const selected = after ? match.time?.result : match
    const { cause, outcome, model } = (selected ?? match).proposal
    const chosen =
      o.evidence === '重点'
        ? [...match.worst.slice(0, 2), ...match.best.slice(0, 2)]
        : pairs(
            b.part.units.filter(t => t.test),
            cause,
            outcome,
          ).filter(r => {
            const diff = Math.abs(r.y - benchmark(model, r)) - Math.abs(r.y - forecast(model, r))
            return (
              (!after || (!!selected && !!match.time && later(r, match.time.cut))) &&
              within(model, r) &&
              (Math.abs(diff) < 1e-9 ? '相同' : diff > 0 ? '支持' : '反例') ===
                o.evidence.replace('后期', '')
            )
          })
    const shown = page(chosen, o.evidenceAt, 4)
    const evidence = { ...shown, rows: shown.rows.map(row => sampleCase(d, selected ?? match, row)) }
    const trial = conditionalTrial(d, b.part, match, o.direction)
    const available = o.compare
      ? trial.rows
          .filter(r => r.total)
          .sort((a, b) => a.total!.newRank - b.total!.newRank || cmp(a.id, b.id))
      : trial.rows
    const scores = page(
      available.filter(t => !o.q || t.name.includes(o.q)),
      o.scoreAt,
      10,
    )
    const metric = outcome.metric
    const rows = scores.rows.map(t => ({
      name: t.name,
      id: t.id,
      rank: t.rank,
      before: t.before,
      points: t.points,
      raw: t.raw,
      value: t.row.y,
      condition: t.row.x,
      second: t.row.companion?.value,
      median: t.median,
      peers: t.peers,
      ties: t.ties,
      worse: t.worse,
      delta: t.delta,
      band: t.band,
      split: t.row.unit.test ? '留出' : '发现',
      refs: pointRefs(d, t.row, '试算依据'),
      replacement: t.total,
      barBefore: o.compare && t.total ? t.total.before : t.raw,
      barAfter: o.compare && t.total ? t.total.after : t.points,
      movement:
        o.compare && t.total
          ? t.total.newRank
            ? '第 ' + t.total.oldRank + ' → ' + t.total.newRank + ' 名'
            : '区间暂不排名'
          : '第 ' + t.before + ' → ' + t.rank + ' 名',
      reading:
        metric.label +
        ' ' +
        fmt(t.row.y, 4) +
        metric.unit +
        '，同组中位数 ' +
        fmt(t.median, 4) +
        metric.unit +
        '，差 ' +
        fmt(t.delta, 4) +
        metric.unit,
      explain:
        '同组另有 ' +
        t.peers +
        ' 个对照。100 × (' +
        t.worse +
        ' 个较差 + ' +
        t.ties +
        ' 个同值 ÷ 2) ÷ ' +
        t.peers +
        ' = ' +
        fmt(t.points, 2) +
        ' 分。',
      change: t.total
        ? '原总分 ' +
          range(t.total.before, t.total.beforeHi) +
          '，减去原单项贡献 ' +
          fmt(t.total.removed, 3) +
          '，加入 ' +
          fmt(t.points, 3) +
          ' × ' +
          fmt(100 * t.total.weight, 3) +
          '% = ' +
          fmt(t.total.added, 3) +
          '，得到 ' +
          range(t.total.after, t.total.afterHi) +
          '。其余项不变。'
        : '',
      score:
        o.compare && t.total
          ? range(t.total.before, t.total.beforeHi) + ' → ' + range(t.total.after, t.total.afterHi)
          : fmt(t.raw, 2) + ' → ' + fmt(t.points, 2),
    }))
    return {
      card: numericCard(d, b, match),
      family: 'numeric',
      chart: comparisonGrid(selected ?? match),
      after: after && !!selected,
      evidence,
      trial: {
        ...scores,
        rows,
        totals: trial.totals,
        direction: trial.direction,
        origin: trial.origin,
        hold: trial.hold,
        count: trial.rows.length,
        compare: o.compare,
        replaceable: trial.replacement.eligible,
        impact: trial.replacement.incomplete
          ? '其他项存在缺失，保留分数区间，暂不排名。'
          : trial.replacement.eligible >= 2
            ? '在原权重下替换本项，' +
              trial.replacement.eligible +
              ' 个可比对象中有 ' +
              trial.replacement.changed +
              ' 个名次变化。'
            : '当前没有足够的同向加权对象，保留条件单项对照。',
        scope:
          cause.type === '数值' && cause.window
            ? '仅回顾历史。只在固定时间段内比较，参照来自发现组，剔除本人。先后的两项观测不作为当前状态，不替换综合分。'
            : o.compare
              ? '仅对当前已计权且方向一致的目标作替换。保留其他分项及门槛。比较对象限于可试算的共同子集，不回写原决策。'
              : '只在通过家庭门槛、有成对读数且位于发现范围内的对象中试算。参照组来自发现组，剔除本人。缺失不补值。原排名与新排名分别是全组与条件组的单项相对分，均不写回综合分。',
      },
    }
  }
  const overlap = b.overlap.find(t => t.plan.key === o.key)
  if (overlap) {
    const shown = page(overlapExamples(overlap, o.evidence), o.evidenceAt, 4)
    const evidence = { ...shown, rows: shown.rows.map(row => overlapCase(d, overlap, row)) }
    return { card: overlapCard(overlap), family: 'overlap', evidence }
  }
  const formula = b.arithmetic.find(t => t.plan.key === o.key)
  if (formula) {
    const shown = page(formula.values, o.evidenceAt, 4)
    const evidence = { ...shown, rows: shown.rows.map(row => formulaCase(d, formula, row)) }
    return { card: formulaCard(formula), family: 'arithmetic', evidence }
  }
  const text = b.phrases.find(t => t.plan.key === o.key)
  if (text) {
    const list: Example[] = []
    for (const u of b.part.units) {
      if (!u.test || groupOf(u) !== text.plan.stratum) continue
      const x = text.plan.a.hits.get(u.id),
        y = text.plan.b.hits.get(u.id)
      if (!x && !y) continue
      const refs = [...(x ? [x] : []), ...(y ? [y] : [])]
      const both = x && y,
        possible = both && refs.some(t => t.stance !== '提及')
      const attached = x && y && samePhrase(x, y, u)
      const same = x && y && !possible && !attached && shareSentence(x, y, u)
      const role = possible
        ? '否定或限定'
        : attached
          ? '同一短语'
          : same
            ? '同句用词'
            : both
              ? '共同提及'
              : '仅提到一侧'
      list.push({
        role,
        name: refs[0].subject,
        detail: same
          ? '同一资料中存在这两个词同句出现的情况。请核对是否只是固定句式。'
          : attached
            ? '代表命中相邻或共用短语，单独检验时排除整组。'
            : both
              ? '原句可回查，需核实是否存在实际联系。'
              : '未提及不构成反证。',
        refs,
      })
    }
    const order = ['否定或限定', '共同提及', '同句用词', '同一短语', '仅提到一侧']
    return {
      card: textCard(text),
      family: 'text',
      evidence: page(
        list.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)),
        o.evidenceAt,
        4,
      ),
    }
  }
  const ai = b.challenges.find(t => t.key === o.key)
  if (ai) {
    const list: Example[] = ai.examples.map(r => ({
      name: r.subject,
      role: r.role,
      detail: '全库反查，先核对对象与日期。',
      refs: [r],
    }))
    const order = ai.comparison
    if (order) {
      for (const pair of [order.support, order.counter]) {
        if (!pair) continue
        const [a, b] = pair
        const role = pair === order.counter ? '反例' : '符合顺序'
        const show = (x: number, y: number) => fmt(x, 4) + (x < y ? ' < ' : ' > ') + fmt(y, 4)
        list.unshift({
          name: a.name + ' · ' + b.name,
          role,
          detail:
            order.x +
            ' ' +
            show(a.x, b.x) +
            '，' +
            order.y +
            ' ' +
            show(a.y, b.y) +
            '。两个对象均在原引文之外。',
          refs: pair.flatMap(row => [
            source(row.first, row.name, role),
            source(row.second, row.name, role),
          ]),
        })
      }
    }
    for (const anchor of ai.link.anchors)
      list.push({ name: anchor.subject, role: anchor.role, detail: '原提议的引文', refs: [anchor] })
    return { card: probeCard(ai), family: 'ai', evidence: page(list, o.evidenceAt, 4) }
  }
  return null
}
function nextCheck(b: Book) {
  const v = b.stats
  if (v.acceptedNumeric > v.historicalVetoes)
    return '先打开「可做对照」，检查误差增大的对象，再比较同条件分数。跨日关系只允许回顾。'
  if (v.historicalVetoes) return '整体关系在后期资料中出现反向或恶化。请先查看后期反例，暂时不能据此评分。'
  if (v.explored.supported)
    return '发现可能依赖不同写法的关系。请展开「待核口径」并对照原文，确认是否同一条件下的量。'
  const where = '发现组有 ' + v.trainSubjects + ' 个明确对象，留出组有 ' + v.testSubjects + ' 个。'
  if (!v.total) return '先输入几份不同对象的原始资料。保留名称、日期和单位，方便跨篇核对。'
  if (!v.active) return '没有可用于分组的有效资料。请先核对日期、撤回状态或多对象归属。'
  if (v.trainSubjects < policy.perBand * 2 || v.testSubjects < policy.minTest)
    return (
      where +
      '一次单条件检验至少需要 ' +
      policy.perBand * 2 +
      ' 个发现对象和 ' +
      policy.minTest +
      ' 个留出对象。优先核对没有归属的记录，或补充不同对象的同口径读数。'
    )
  if (v.axes < 2)
    return (
      where +
      '目前有 ' +
      v.axes +
      ' 个量达到样本要求，另外 ' +
      v.rare +
      ' 个量样本较少。先查看原始指标，核对单位、归属和同日冲突。'
    )
  if (!v.numeric)
    return (
      where +
      '有 ' +
      v.axes +
      ' 个量可以检查。暂未找到满足样本、日期和误差改善要求的数值关系。留意同一对象在不同资料里的可配对读数。'
    )
  return where + '已有数值提议，但留出检验未确认可用条件。查看未通过的理由，优先查验方向相反的原始证据。'
}
export function present(d: Decision, b: Book, args: unknown = {}) {
  const o = query.parse(args)
  const cards = [
    ...b.models.map(t => numericCard(d, b, t)),
    ...b.arithmetic.map(formulaCard),
    ...b.overlap.map(overlapCard),
    ...b.phrases.map(textCard),
    ...b.challenges.map(probeCard),
  ].sort((x, y) => x.rank - y.rank || (x.adjusted ?? 1) - (y.adjusted ?? 1) || cmp(x.key, y.key))
  const grouped = groupTests(cards, b)
  const merged = o.filter === '按变量合并'
  const set = cards.filter(
    c =>
      ((merged && (!!o.q || grouped.primary(c))) ||
        o.filter === '全部' ||
        c.kind === o.filter ||
        c.state === o.filter ||
        (o.filter === '可做对照' && c.scoreable) ||
        (o.filter === '按时间' && 'historical' in c && c.historical)) &&
      (o.key || !o.q || (c.title + ' ' + c.metric + ' ' + c.lead).includes(o.q)),
  )
  const detail = o.key ? details(d, b, o) : null
  const stats = b.stats
  const hidden = stats.language
  const result = page(set, o.offset)
  const alternatives =
    !o.key && !o.q && !o.offset && ['按变量合并', '全部'].includes(o.filter) ? tradeoffs(d, b) : []
  return {
    ...result,
    rows: result.rows.map(row => ({ ...row, related: merged ? grouped.summary(row) : '' })),
    grouped: merged && !o.q,
    stats,
    options: query.shape.filter.removeDefault().options,
    canTry: cards.filter(c => c.scoreable).length,
    tradeoffs: alternatives.slice(0, 3),
    otherOptions: Math.max(0, alternatives.length - 3),
    nextCheck: nextCheck(b),
    detail: detail
      ? { ...detail, related: grouped.summary(detail.card), alternatives: grouped.alternatives(o.key) }
      : null,
    message: cards.length
      ? '条件指标和文字联系分开展示。点击查看没有参与提议的证据。'
      : '还没有满足条件的提议。以下是目前可以补查的部分。',
    reach:
      stats.total +
      ' 份资料，参与分组 ' +
      stats.active +
      ' 份。无效或空白 ' +
      stats.inactive +
      '，无日期 ' +
      stats.dating +
      '，撤回或受限 ' +
      stats.restricted +
      '，多对象混合 ' +
      stats.mixed +
      '。' +
      '同对象和同源记录合并。发现 ' +
      stats.train +
      ' 组，留出 ' +
      stats.test +
      ' 组。可定位读数 ' +
      stats.observations.observed +
      ' 个，冲突 ' +
      stats.observations.conflict +
      ' 个。' +
      '另对 ' +
      stats.searchDocs +
      ' 份文档做 AI 引用外反查。',
    coverage:
      '数值轴 ' +
      stats.axes +
      ' 个。另从未归属文档读到 ' +
      stats.documentAxes +
      ' 个重复量（其中没有字段名 ' +
      stats.unlabeled +
      ' 个）、' +
      stats.documentRows +
      ' 个原值，因限额跳过 ' +
      stats.documentDropped +
      ' 个量。对象层暂缺样本 ' +
      stats.rare +
      ' 个。因多种量共用修饰语而暂缓 ' +
      stats.scopeHeld +
      ' 项' +
      (stats.examples.length
        ? '，例如 ' +
          stats.examples.map(x => '「' + x.label + '」与「' + x.shorter + '」').join('、') +
          '，需另核口径'
        : '') +
      '。候选检索词 ' +
      hidden.selected +
      ' 个，低频补选 ' +
      hidden.promoted +
      ' 个，候选计数压缩 ' +
      hidden.reductions +
      ' 次，其中有模型提示 ' +
      hidden.ai +
      ' 个。由模型锚定的概念组 ' +
      hidden.semanticGroups +
      ' 个，归纳多种表达 ' +
      hidden.semantic +
      ' 个，限额跳过 ' +
      hidden.semanticDropped +
      ' 个。' +
      '分组补入 ' +
      hidden.local +
      ' 个非高频词。' +
      (hidden.groups.length
        ? '按发现组分配文字检验名额，' +
          hidden.outsideHead +
          ' 项来自全局强度前 ' +
          policy.words +
          ' 项之外。各组按“检验 / 候选”列出，候选含后续排除的依附表达。' +
          hidden.groups
            .map(g => g.name + '（' + g.units + ' 组）' + g.selected + ' / ' + g.candidates)
            .join('，') +
          '。'
        : '') +
      '排除同层近常量组合 ' +
      hidden.constant +
      ' 项，固定措辞 ' +
      hidden.templates +
      ' 项，依附于其他表达且独立用例不足的组合 ' +
      hidden.nested +
      ' 项，以语法或语气标记为主的词 ' +
      hidden.operators +
      ' 个，不重复提名的语气变体 ' +
      hidden.variants +
      ' 个。原文索引保留，自动提名排除对象名称中的 ' +
      hidden.masked.identity +
      ' 次命中、数值字段名中的 ' +
      hidden.masked.field +
      ' 次命中和数字后疑似单位的 ' +
      hidden.masked.suffix +
      ' 次命中。共同观测足够的有向组合 ' +
      stats.neighbors +
      ' 个，过宽对象 ' +
      stats.clippedUnits +
      ' 组，配对筛选跳过 ' +
      stats.clippedPairs +
      ' 项，联合条件跳过 ' +
      stats.jointExcluded +
      ' 个组合。候选组合 ' +
      stats.candidates +
      ' 项，本轮检验 ' +
      stats.tested +
      ' 项。对象数值通过 ' +
      stats.acceptedNumeric +
      ' 项，去掉重复方向和时段得到 ' +
      stats.structures +
      ' 组变量。另外有 ' +
      stats.explored.widened +
      ' 个量按可能的等价表达探索，排除多种口径并存的对象读数 ' +
      stats.explored.conflicts +
      ' 组。' +
      stats.explored.tested +
      ' 项假设中 ' +
      stats.explored.supported +
      ' 项在该假定下重现，均不评分。表达共现通过 ' +
      stats.acceptedTerms +
      ' 项。另筛查同单位字段对 ' +
      stats.overlap.screened +
      ' 对，读数重叠提示 ' +
      stats.overlap.candidates +
      ' 项，其中可能重叠 ' +
      stats.overlap.flagged +
      ' 项。受限跳过 ' +
      stats.overlap.skipped +
      ' 次。核对算式 ' +
      stats.arithmetic +
      ' 项，带内比例与交换检验通过 ' +
      stats.consistent +
      ' 项，疑似重复的联合提议 ' +
      stats.dependent +
      ' 项。按先后日期检验 ' +
      stats.delayed +
      ' 项。可用早期资料复查后期的有 ' +
      stats.temporal +
      ' 项，其中后期反向或恶化暂停试算 ' +
      stats.historicalVetoes +
      ' 项。受限未选的轴 ' +
      stats.observations.dropped +
      ' 个，词项 ' +
      hidden.dropped +
      ' 个，组合 ' +
      stats.dropped +
      ' 个，AI 反查暂缓 ' +
      stats.aiWithheld +
      ' 条。组内或词表容量省略 ' +
      (hidden.overflow + hidden.skipped) +
      ' 次。',
    caution:
      '每组资料只投一票。留出检验至少 ' +
      policy.minTest +
      ' 组。误差至少下降 ' +
      fmt(policy.minBenefit * 100) +
      '%，且单侧 p 乘本轮检验数不超过 ' +
      policy.level +
      '。共同提及另用列联表。独立性和可交换性未必成立，重复尝试不算新的独立验证。',
  }
}
const books = new WeakMap<Snapshot, { stamp: string; coverage: unknown; book: Book }>()
export function hypothesisView(p: Snapshot, research: ResearchService, sid: string, args: unknown) {
  const item = research.read(sid)
  const coverage = research.coverage(sid)
  const stamp = JSON.stringify([item.mode, item.status, item.at, item.calls, item.result?.links])
  let cached = books.get(p)
  if (!cached || cached.stamp !== stamp || cached.coverage !== coverage) {
    const book = study(p.s, p.decision, item.result?.links ?? [], coverage?.prompts() ?? [])
    cached = { book, stamp, coverage }
    books.set(p, cached)
  }
  return present(p.decision, cached.book, args)
}
