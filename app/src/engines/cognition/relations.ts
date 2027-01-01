import { localCounterexamples } from './counterexamples.ts'
import { repeatedConcerns } from './concerns.ts'
import { alerts } from './alerts.ts'
import { consequences } from './consequences.ts'
import { evidenceSlice, reasonInactive } from '../../core/engine.ts'
import { ancestors, referenced, unique } from '../../core/model.ts'
import type { State, Evidence } from '../../core/model.ts'
import type { Analysis } from '../../core/engine.ts'
import type { Anchor, Candidate } from './indicators.ts'
import type { Theme } from './themes.ts'

export interface Finding {
  support?: import('./support.ts').Support
  type:
    | '局部反例'
    | '反复关切'
    | '到期提醒'
    | '值得重看'
    | '门槛分析'
    | '时段核对'
    | '前后变化'
    | '冲突'
    | '跨资料关联'
    | '语义主题'
    | '模型研判'
    | '时间相交'
    | '条件错开'
    | '跨资料路径'
    | '语义呼应'
    | '共同线索'
    | '同一对象'
    | '概念联系'
    | '高频主题'
    | '条件推断'
    | '来源依赖'
  title: string
  body: string
  action: string
  anchors: Anchor[]
  subjects: string[]
  // A candidate to investigate, distinct from a subject explicitly attached to a source.
  possibleSubjects?: string[]
  priority: number
  method?: string
  key?: string
}
export function cite(d: Evidence, role: string, quote?: string): Anchor {
  return {
    doc: d.id,
    role,
    quote: quote && d.text.includes(quote) ? quote : d.text.slice(0, 260),
    subject: d.title,
    date: d.date,
  }
}
function minutes(raw: string) {
  const [h, m] = raw.split(/[:：]/).map(Number)
  return h * 60 + m
}
const stamp = /(?:[01]?\d|2[0-3])[:：][0-5]\d/
const hours =
  /((?:[01]?\d|2[0-3])[:：][0-5]\d)\s*[-至到—–~～]\s*(?:次日)?\s*((?:[01]?\d|2[0-3])[:：][0-5]\d)/
const gate = /[东西南北](?:一|二|三|[1-3])?门|[东西南北]出入口|正门|侧门/

function timeChecks(s: State, a: Analysis, docs: Evidence[]) {
  const cases: Finding[] = []
  const links = new Map<
    string,
    { doc: Evidence; place: string; g: string; from: string; to: string; negative: boolean }[]
  >()
  const commutes: { doc: Evidence; place: string; g: string; when: string }[] = []
  const places = s.entities.filter(e => e.kind === '小区').sort((x, y) => y.name.length - x.name.length)
  const potential = (d: Evidence) => {
    const names = referenced(d).flatMap(id => {
      const e = a.entities.get(id)
      return e ? ancestors(e, a.entities).filter(t => t.kind === '小区') : []
    })
    const text = d.source + ' ' + d.text
    const listed = places.filter(p => [p.name, ...p.aliases].some(w => w.length >= 3 && text.includes(w)))
    const explicit = listed.filter(
      p => !listed.some(q => q !== p && q.name.includes(p.name) && q.name.length > p.name.length),
    )
    const scope = unique([...names, ...explicit].map(p => p.id))
    return scope.filter(
      id => !scope.some(k => k !== id && a.entities.get(k)?.name.includes(a.entities.get(id)!.name)),
    )
  }
  for (const d of docs) {
    if (
      !stamp.test(d.text) ||
      !gate.test(d.text) ||
      /传闻|听说|预计|或许|将于|访客专用|施工计划/.test(d.text) ||
      d.nature === '传闻' ||
      d.nature === '推断'
    )
      continue
    const match = d.text.match(hours)
    const g = d.text.match(gate)![0]
    const possible = potential(d)
    if (possible.length !== 1) continue
    const place = possible[0]
    if (match && /开放|通行|住户|关闭|开门|门禁|关门|可用/.test(d.text)) {
      const key = place + '|' + g
      const record = {
        doc: d,
        place,
        g,
        from: match[1],
        to: match[2],
        negative: /停止常规通行|暂停通行|关闭时间|禁止通行|无法进入|禁止进入|闭门时段/.test(d.text),
      }
      if (!links.has(key)) links.set(key, [])
      links.get(key)!.push(record)
    } else if (/下班|出站|晚班|值班|回家|站.{0,15}(?:起步|开始走|进|穿)|夜间|晚归/.test(d.text)) {
      commutes.push({ doc: d, place, g, when: d.text.match(stamp)![0] })
    }
  }
  const seen = new Set<string>()
  for (const c of commutes) {
    const group = links
      .get(c.place + '|' + c.g)
      ?.filter(t => a.group.get(t.doc.id) !== a.group.get(c.doc.id))
    if (!group?.length || seen.has(c.place + c.g + c.when)) continue
    seen.add(c.place + c.g + c.when)
    const name = a.entities.get(c.place)!.name
    const ordered = group.sort((x, y) => y.doc.date.localeCompare(x.doc.date))
    const t = minutes(c.when)
    const covers = ({ from, to, negative }: (typeof group)[number]) => {
      const b = minutes(from),
        e = minutes(to)
      return (b < e ? t >= b && t < e : t >= b || t < e) !== negative
    }
    const variants = unique(ordered.map(covers))
    const states = ordered.filter(x => x.doc.date === ordered[0].doc.date)
    const conflict = unique(states.map(covers)).length > 1
    const status = conflict
      ? '不同材料给出相反的通行条件'
      : covers(ordered[0])
        ? '出发时刻在开放段内，仍需计入走到门前的时间'
        : '出发时已在常规开放段外'
    const timeline = ordered
      .slice(0, 3)
      .map(
        x => (x.doc.date || '日期不明') + ' ' + x.from + '–' + x.to + (x.negative ? ' 停止通行' : ' 开放'),
      )
      .join('，')
    cases.push({
      type: '时段核对',
      priority: conflict ? 99 : variants.length > 1 ? 94 : 86,
      subjects: [c.place],
      title: name + ' · ' + c.when + ' 能走' + c.g + '吗？',
      body: timeline + '。' + status + '。可能涉及不同有效期、住户权限或临时放行。',
      action: '核对普通住户刷卡权限，按实际到门时刻复走常规路线。暂不由开放时间推算通勤分钟数。',
      anchors: [
        cite(c.doc, '行程时刻'),
        ...ordered.slice(0, 4).map(x => cite(x.doc, x.negative ? '受限时段' : '开放时段')),
      ],
    })
  }
  return cases
}

function joined(a: Analysis, docs: Evidence[]) {
  const by = new Map<string, Map<string, { doc: Evidence; ids: string[]; verb: string }>>()
  for (const d of docs) {
    const ids = referenced(d).filter(id => a.entities.has(id))
    for (const edge of d.edges) {
      if (edge.condition || edge.check === '已否定') continue
      for (const k of [edge.to, edge.from]) {
        if (!by.has(k)) by.set(k, new Map())
        by.get(k)!.set(a.group.get(d.id)!, {
          doc: d,
          ids: [edge.to, edge.from].filter(i => i !== k),
          verb: edge.verb,
        })
      }
    }
    for (const k of ids) {
      if (!by.has(k)) by.set(k, new Map())
      const direct = by.get(k)!,
        origin = a.group.get(d.id)!
      const kinds = unique(d.claims.filter(c => c.target === k).map(c => c.label))
      if (!direct.has(origin) && (ids.length > 1 || kinds.length))
        direct.set(origin, {
          doc: d,
          ids: ids.filter(i => i !== k),
          verb: kinds.slice(0, 2).join('、') || '共同提及',
        })
    }
  }
  const findings: Finding[] = []
  for (const [id, map] of by) {
    const entity = a.entities.get(id)
    if (!entity || map.size < 2) continue
    const samples = Array.from(map.values())
    const uniqueVerbs = unique(samples.map(x => x.verb))
    const others = unique(samples.flatMap(x => x.ids))
    if (others.length < 2 && uniqueVerbs.length < 2) continue
    const names = others
      .slice(0, 3)
      .map(x => a.entities.get(x)?.name)
      .filter(Boolean)
    const body =
      names.length >= 2
        ? names.slice(0, 2).join(' 和 ') + ' 的信息可以通过「' + entity.name + '」一起复核。'
        : '同一对象有多项不同观测，可以并排核查。'
    findings.push({
      type: '跨资料关联',
      priority: names.length >= 2 ? 65 : 41,
      title: entity.name + ' 连接了 ' + map.size + ' 条来源链',
      body: body + '关联内容包括' + uniqueVerbs.slice(0, 3).join('、') + '。',
      action: '对照原文确认时间与适用范围。共同提及本身不计分。',
      subjects: [id, ...others.slice(0, 4)],
      anchors: samples.slice(0, 5).map(x => cite(x.doc, x.verb)),
    })
  }
  return findings
}
export function relations(s: State, a: Analysis, indicators: Candidate[], clusters: Theme[] = []) {
  const docs = evidenceSlice(s.docs, false, '', a.asOf).filter(d => !reasonInactive(d, a.asOf))
  const byId = new Map(docs.map(d => [d.id, d]))
  const findings = [
    ...consequences(a),
    ...localCounterexamples(a, indicators),
    ...alerts(a),
    ...repeatedConcerns(a, docs),
    ...timeChecks(s, a, docs),
    ...joined(a, docs),
  ]
  for (const c of indicators) {
    if (!c.changes && !c.disputes) continue
    if (c.disputes && findings.some(t => t.type === '冲突' && t.key === c.metric.key)) continue
    const refs = c.examples
    const evidence = refs.filter(x => x.role.startsWith(c.disputes ? '冲突' : '较早读数'))
    const anchors = c.disputes
      ? evidence
      : [...evidence, ...refs.filter(x => evidence.some(v => v.subject === x.subject && v.doc !== x.doc))]
    if (anchors.length < 2) continue
    findings.push({
      type: c.disputes ? '冲突' : '前后变化',
      priority: c.disputes ? 97 : 82,
      key: c.metric.key,
      subjects: unique(
        anchors.flatMap(
          x =>
            byId
              .get(x.doc)
              ?.claims.filter(v => v.key === c.metric.key)
              .map(v => v.target) ?? [],
        ),
      ),
      title: c.metric.label + (c.disputes ? ' 有不同读数' : ' 出现变化'),
      body:
        unique(anchors.map(x => x.subject + ' ' + x.role))
          .slice(0, 4)
          .join('，') +
        '。' +
        (c.disputes ? '受影响项留空，区间保留全部可能值。' : '按日期保留前后记录。'),
      action: c.disputes ? '检查日期、路线、样本口径，核实前不取平均。' : '检查新材料的适用范围和有效期。',
      anchors,
    })
  }
  for (const t of clusters) {
    const anchors = t.examples.flatMap(({ doc, quote }) =>
      byId.has(doc) ? [cite(byId.get(doc)!, '语义近邻', quote)] : [],
    )
    if (anchors.length < 2) continue
    findings.push({
      type: '语义主题',
      priority: Math.min(79, 44 + t.score),
      title: t.label,
      body:
        t.origins +
        ' 条不同来源链谈到相近的内容。' +
        (t.subjects.length ? '涉及 ' + t.subjects.length + ' 个对象。' : '暂未明确到单个对象。'),
      action: '检查是否存在相同的测量口径或相反的说法。相似度不参与评分。',
      anchors,
      subjects: t.subjects.slice(0, 6),
    })
  }
  return findings.sort((x, y) => y.priority - x.priority).slice(0, 160)
}
