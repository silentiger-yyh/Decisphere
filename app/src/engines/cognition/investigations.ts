import { derivedKey } from '../../core/extract.ts'
import { makeMetric, ancestors, textNorm, hasLocationConflict } from '../../core/model.ts'
import type { State, Metric } from '../../core/model.ts'
import type { Analysis } from '../../core/engine.ts'
import { reasonInactive } from '../../core/engine.ts'
import {
  critical,
  dependent,
  windowOf,
  inconsistentScope,
  overlap,
  uncertain,
} from './discovery/conditions.ts'
import type { Trail } from './discovery/trails.ts'
import { explainTrail } from './discovery/trails.ts'
import type { Atlas } from './discovery/atlas.ts'
import type { Finding } from './relations.ts'
import type { Candidate } from './indicators.ts'
import type { Synthesis } from './synthesis.ts'

export interface Investigation {
  question: string
  because: string
  counter: string
  method: string
  scope: string
  affected: string[]
  hold: string
  candidate?: Candidate
}

type Measurement = {
  label: string
  unit: string
  method: string
  counter: string
  question: string
  direction: Candidate['direction']
}

// Local rules propose how to test a dependency. They never infer a measurement
// from a disruption. Cross-document model suggestions can use any label/unit.
function localMeasure(link: Finding): Measurement | undefined {
  const quotes = link.anchors.map(a => a.quote)
  const need = quotes.find(t => dependent(t) && !critical(t)) ?? quotes.find(dependent)
  const trigger = quotes.find(t => critical(t) && t !== need)
  if (!need || !trigger) return
  const time = windowOf(need)
  const prefix = time ? time.label + ' ' : ''
  const all = quotes.join('\n')
  const access = /轮椅|婴儿车|助行器|推车|无障碍|拐杖|行动不便/.test(all)
  const travel = access || /公交|地铁|出行|回家|接送|通勤|换乘|到岗|到校|下班|上班|经过/.test(need)
  if (travel && /通道|出入口|车站|停运|车次|末班|桥|路|廊|楼梯|直梯|电梯|侧门|大门|封闭|停用/.test(all)) {
    const mode = access ? '无障碍' : '出行'
    return {
      label: prefix + mode + '绕行增时',
      unit: '分钟',
      direction: '越低越好',
      question: prefix + (access ? '能否不依靠他人、全程无台阶通行？' : '原路线受限时，是否仍能按时抵达？'),
      method:
        '同一出发地、终点和时段，记录可行替代路线比常用路线多用的分钟数。' +
        (access ? '同时记录台阶、协助需求与绕行距离。' : '同时记录等待和换乘次数。') +
        '无法通行或未实测时留空，不能填零。',
      counter: '核对检修是否取消、实际日期是否适用，以及有没有同等可用的替代路线。',
    }
  }
  if (/迟到|接送|到岗|到校|托管|照护|上班|下班|到达|回家/.test(need)) {
    return {
      label: prefix + '到达余量',
      unit: '分钟',
      direction: '越高越好',
      question: '按当前安排，能否在截止时刻前到达？',
      method: '用实际截止时刻减去同一日的到达时刻，迟到记为负数。核对日期和服务对象。',
      counter: '寻找弹性时间、替代接送或新的开放通知。',
    }
  }
  if (/停电|停水|停用|取消|中断|暂停|关闭/.test(trigger))
    return {
      label: prefix + '所需服务中断时长',
      unit: '分钟',
      direction: '越低越好',
      question: '活动期间依赖的服务会实际中断多久？',
      method: '按相同服务和使用时段实测不可用的分钟数，记录有无备用设施。',
      counter: '核对备用设备、豁免对象和恢复通知。',
    }
}

function targets(a: Analysis, link: Finding) {
  const quotes = link.anchors.map(x => textNorm(x.quote))
  const direct = new Set(link.subjects)
  const named = new Set<string>()
  const matches = new Map<string, Set<string>>()
  for (const e of a.nodes) {
    for (const word of [e.name, ...e.aliases].map(textNorm)) {
      if (word.length < 3 || /^\d+$/.test(word) || !quotes.some(t => t.includes(word))) continue
      const ids = matches.get(word) ?? new Set<string>()
      ids.add(e.id)
      matches.set(word, ids)
    }
  }
  for (const ids of matches.values()) if (ids.size === 1) for (const id of ids) named.add(id)
  const rows = a.rows.filter(r => direct.has(r.entity.id))
  const inherited = a.rows.filter(r =>
    ancestors(r.entity, a.entities).some(n => named.has(n.id) || direct.has(n.id)),
  )
  const linked = rows.length ? rows : inherited
  return {
    ids: linked.map(r => r.entity.id),
    scope: linked.length
      ? (rows.length ? '资料关联到' : '名称或上级地点涉及') +
        linked
          .slice(0, 3)
          .map(r => r.entity.name)
          .join('、') +
        (linked.length > 3 ? '等 ' + linked.length + ' 项' : '') +
        '。请核对实际路线和适用对象。'
      : '暂未定位到当前层级的候选。先核实地点和使用者，不能把这条限制套用到全部候选。',
  }
}

function missingContext(s: State, link: Finding) {
  const quotes = link.anchors.map(a => a.quote)
  if (quotes.some(q => hasLocationConflict(q, s.profile.city))) return '所指城市可能不同。'
  const scope = inconsistentScope(quotes)
  if (scope) return scope
  if (link.type === '条件错开') return '已知时段错开，保留为反例。'
  if (link.anchors.some(a => a.role === '反例' || a.role === '核对变更' || a.role === '变化'))
    return '存在反例或更新，先核对当前有效的通知。'
  if (quotes.some(uncertain)) return '有否定、传闻或不确定表达，先查证前提。'
  const times = quotes.filter(q => windowOf(q))
  if (times.length >= 2 && overlap(times).classification === '错开') return '资料中间环节的时段不匹配。'
  return ''
}

export function investigations(s: State, a: Analysis, atlas?: Atlas, model?: Synthesis) {
  const byLink = new Map<Finding | Trail, Investigation>()
  const candidates = new Map<string, Candidate>()
  const docs = new Map(s.docs.map(d => [d.id, d]))
  const suggested = new Map(model?.ideas.map(c => [c.metric.key, c]))
  const profile = new Map(s.profile.metrics.map(m => [m.key, m]))
  const study = (link: Finding, trail?: Trail) => {
    const orig = link.key ? suggested.get(link.key) : undefined
    const prior = link.key ? profile.get(link.key) : undefined
    const local = trail ? localMeasure(link) : undefined
    if (!local && !orig && !prior) return
    const refs = link.anchors.map(r => docs.get(r.doc))
    if (refs.some((d, i) => !d || reasonInactive(d, a.asOf) || !d.text.includes(link.anchors[i].quote)))
      return
    const origins = new Set(refs.map(d => a.group.get(d!.id))).size
    if (origins < 2) return
    const label = (local?.label ?? orig?.metric.label ?? prior!.label).trim()
    const unit = (local?.unit ?? orig?.metric.unit ?? prior!.unit).trim()
    const existing = prior ?? s.profile.metrics.find(m => textNorm(m.label) === textNorm(label))
    const key = existing?.key ?? orig?.metric.key ?? derivedKey(label, unit)
    if (s.profile.ignored.includes(key)) return
    const question = local?.question ?? link.action
    const method = local?.method ?? link.action
    const counter = local?.counter ?? '核对反例、同名地点、来源和生效日期。确认是否存在其他解释。'
    const affected = targets(a, link)
    const hold =
      link.support?.hold ||
      missingContext(s, link) ||
      (refs.some(d => d?.nature === '传闻' || d?.nature === '推断') ? '存在未证实前提。' : '') ||
      (trail?.uncertain ? '联系中的对象或条件尚未核实。' : '') ||
      (trail && trail.kind !== '时间相交' ? '适用时段或依赖关系仍待核实。' : '') ||
      (!unit ? '尚未约定可测单位。' : '') ||
      (existing && existing.unit !== unit ? '已有同名规则的单位不同，不能合并。' : '')
    const because = local
      ? '家庭活动依赖的条件与服务变化可能同时出现。需要测量实际影响，通知本身无法说明损失有多大。'
      : link.body
    const entry: Investigation = {
      question,
      method,
      counter,
      because,
      hold,
      scope: affected.scope,
      affected: affected.ids,
    }
    byLink.set(trail ?? link, entry)
    if (hold) return
    const direction =
      local?.direction ?? orig?.direction ?? (existing!.ideal > existing!.worst ? '越高越好' : '越低越好')
    const ascending = direction === '越高越好'
    const inspiration: Metric['inspiration'] = {
      title: link.title.slice(0, 500),
      check: method.slice(0, 600),
      anchors: link.anchors.slice(0, 8).map(({ doc, quote, date, role }) => ({ doc, quote, date, role })),
    }
    const metric =
      existing ??
      makeMetric(key, label, unit, ascending ? 1 : 0, ascending ? 0 : 1, 0, {
        levels: [a.level],
        desc: method,
        latest: true,
        inspiration,
      })
    const idea: Candidate = {
      metric,
      direction,
      origins,
      rationale: because,
      question,
      rule: counter,
      method: local ? '条件交集推导' : '跨资料模型提议',
      range: '请自行设定满分和零分读数',
      subjects: affected.ids.length,
      changes: 0,
      disputes: 0,
      trial: false,
      adopted: !!existing,
      hold: '推断不计分。请设定家庭规则，再为各候选补充同口径的实测值。',
      examples: link.anchors,
    }
    entry.candidate = idea
    if (!candidates.has(key)) candidates.set(key, idea)
  }
  if (atlas)
    for (const t of [...atlas.graph.routes, ...atlas.graph.direct]) {
      if (t.kind === '时间相交' || t.kind === '条件错开' || t.kind === '跨资料路径')
        study(explainTrail(atlas.corpus, t), t)
    }
  for (const link of model?.links ?? []) if (link.key) study(link)
  return { byLink, candidates }
}
