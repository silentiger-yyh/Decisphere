import test from 'node:test'
import assert from 'node:assert/strict'
import { newDoc, asState, day, makeProfile, newEntity } from '../src/core/model.ts'
import { discoveryExample } from '../src/core/discovery-example.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { DecisionService } from '../src/backend/application/service.ts'
import { investigations } from '../src/engines/cognition/investigations.ts'
import { decide } from '../src/engines/decision/index.ts'
import { explore } from '../src/engines/cognition/discovery/atlas.ts'
import { scalar } from '../src/engines/memory/neighbors.ts'
import { prepareResearch, validateResearch } from '../src/engines/cognition/synthesis.ts'
import { masked } from '../src/backend/ai/reading.ts'

const build = async (s: ReturnType<typeof asState>) => {
  const a = decide(s, 1).result
  const atlas = await explore({
    space: 'synthetic',
    model: 'none',
    date: day(),
    docs: s.docs,
    entities: s.entities,
    groups: a.group,
    vectors: () => [],
    matrix: scalar,
    current: () => true,
    onProgress: () => {},
  })
  return { a, atlas, ...investigations(s, a, atlas) }
}
test('万条虚构原文 · 从关联形成测量方法与候选范围，撤回、替代、错误设备和时段错开均不得扣分', async () => {
  const s = asState(discoveryExample())
  const { a, atlas, byLink, candidates } = await build(s)
  const study = byLink.get(atlas.graph.routes.find(t => t.kind === '时间相交')!)!
  assert.match(study.question, /独立|不依靠/)
  assert.match(study.method, /无法通行/)
  assert.equal(study.affected.length, 1)
  assert.match(a.entities.get(study.affected[0])!.name, /竹笛湾/)
  const c = study.candidate!
  assert.equal(candidates.size, 1)
  assert.equal(c.trial, false)
  assert.equal(c.metric.weight, 0)
  assert.equal(c.origins, 3)
  assert(!a.metrics.some(v => v.key === c.metric.key))
  assert(!c.examples.some(e => e.quote.includes('LN-6280')))
  assert(byLink.get(atlas.graph.routes.find(t => t.kind === '条件错开')!)!.hold)
  const trigger = s.docs.find(d => d.title === '夜间设备维护')!
  const original = s.docs.filter(d => c.examples.some(e => e.doc === d.id))
  s.docs = original
  s.docs.push(newDoc({ text: '设备 LN-628 维保通知更正，已恢复使用，另有备用直梯。' }))
  assert.equal((await build(s)).candidates.size, 0)
  s.docs = original.filter(d => d.id !== trigger.id)
  assert.equal((await build(s)).candidates.size, 0)
})
test('模型开放提议 · 候选指标不依赖预置单位，需逐字引文和独立来源，反例阻止采用捷径', () => {
  const p = makeProfile(),
    e = newEntity('虚构青禾', '房源')
  const docs = ['陶艺烘干室需要通风', '楼道回风窗每晚关闭'].map(text => newDoc({ targets: [e.id], text }))
  const s = asState([p, e, ...docs]),
    d = decide(s, 1)
  const job = prepareResearch(s, d, [], [], [], masked)
  const references = [...job.slots].map(([source, v]) => ({
    source,
    quote: v.doc.text,
    measurement: '',
    role: '支持',
  }))
  const raw = {
    findings: [
      {
        title: '工坊通风与楼道换气',
        label: '夜间换气次数',
        direction: '越高越好',
        unit: '次/小时',
        references,
        explanation: '通风条件可能影响烘干。',
        check: '晚间关闭回风窗后实测完整房间的换气频次。',
      },
    ],
  }
  const run = () => investigations(s, d.result, undefined, validateResearch(raw, job, s))
  const candidate = [...run().candidates.values()][0]
  assert.equal(candidate.metric.label, '夜间换气次数')
  assert.equal(candidate.metric.unit, '次/小时')
  assert.equal(candidate.metric.weight, 0)
  assert.equal(candidate.trial, false)
  assert.equal(candidate.metric.inspiration?.anchors.length, 2)
  references[0].role = '反例'
  assert.equal(run().candidates.size, 0)
  references[0].quote = '找不到的句子'
  assert.equal(run().byLink.size, 0)
})

test('服务端闭环 · 只读试算、确认规则、两次实测改序，作废后恢复未知且仍可查来由', async t => {
  const store = new Store(':memory:', false)
  const service = new DecisionService({
    store,
    encoder: {
      version: 'fake',
      async encode(texts) {
        return texts.map(() => Float32Array.of(1, 0))
      },
    },
    hosted: false,
    watch: false,
    corpus: '',
  })
  t.after(() => service.close())
  const s = asState(discoveryExample())
  const kept = s.docs.filter(
    d =>
      !d.origin.startsWith('虚构档案-') ||
      ['家人的回家路线', '连廊设施清单', '夜间设备维护'].includes(d.title),
  )
  const space = store.empty(true)
  store.commit(space, 0, { title: '虚构资料', put: [s.profile, ...s.entities, ...kept] })
  const call = async (op: string, args: unknown = {}) =>
    (await service.command({ space, rev: store.get(space).rev, op, args })).data as Record<string, any>
  const current = () => service.projects.get(space)
  const before = current().decision.result
  await service.projects.discovery!.wait(space)
  const first = before.leader!.entity.id
  const other = before.ready[1].entity.id
  const study = (await call('discovery', { kind: '时间相交' })).rows.find(
    (r: any) => r.study?.candidate,
  ).study
  const m = study.candidate.metric
  assert.equal(m.weight, '')
  assert.match(study.impact, /10%/)
  assert.match(study.impact, /11\.111/)
  assert.equal(store.get(space).rev, 1)
  assert((await call('insights', { tab: '指标' })).ideas.some((c: any) => c.metric.key === m.key))
  await call('metric', { ...m, weight: 11.111, ideal: 0, worst: 20 })
  const key = m.key
  const cell = () =>
    current()
      .decision.official.rows.find(r => r.entity.id === first)!
      .cells.find(c => c.metric.key === key)!
  assert.equal(cell().score, null)
  assert(Math.abs(cell().weight - 0.1) < 0.00001)
  assert.equal(cell().metric.inspiration!.anchors.length, 3)
  const measure = (target: string, value: number) =>
    call('measure', {
      key,
      target,
      value,
      verified: true,
      note: '虚构实测，按规则同日起终点一致',
      date: day(),
    })
  await assert.rejects(measure(first, -1))
  await measure(first, 20)
  assert.equal(cell().score, 0)
  assert(cell().used[0].doc.localOnly)
  const id = cell().used[0].doc.id
  await measure(other, 0)
  assert.equal(current().decision.official.leader!.entity.id, other)
  const detail = await call('detail', { id: first })
  assert.equal(detail.cells.find((c: any) => c.key === key).inspiration.length, 3)
  await call('validity', { id, active: false })
  assert.equal(cell().score, null)
  assert.equal(cell().used.length, 0)
  assert(cell().hi > 0)
})
