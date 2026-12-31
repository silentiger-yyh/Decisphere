// Optional manual, bounded provider smoke. Four invented notes, two different
// upstream publishers. No workspace data, profile, personal address or key.
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { DecisionService } from '../src/backend/application/service.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { newDoc } from '../src/core/model.ts'
import { collectSegments } from '../src/engines/cognition/discovery/corpus.ts'
import { roster, planFirst } from '../src/engines/cognition/discovery/reading.ts'
import { groupSources } from '../src/core/engine.ts'
import { masked } from '../src/backend/ai/reading.ts'
const texts = [
  '外婆说髋部受伤后只能靠助行器，路面有个小坎都过不去。她希望以后能单独出门。',
  '家人喜欢浅色橡木的餐桌，桌边需留出摆放落地灯的位置。',
  '维修公示。西侧斜坡将封闭五周，在此期间进出楼栋仅剩十二级水泥楼梯。',
  '物业发送了屋顶光伏发电量月报，本期数据已送交电力部门复核。',
]
const store = new Store(':memory:', false)
const session = new DecisionService({
  store,
  encoder: new BgeChinese('.work/bge-small-zh-v1.5'),
  hosted: false,
  watch: false,
  corpus: '../推演资料/来稿流水.json',
})
try {
  const space = store.newSpace('武汉市', '跨批对照 · 四份合成资料', true)
  let notes
  // Fix an initial split with the two clues in different batches. No order or
  // annotation is given to the model or the discovery engine.
  for (let n = 0; n < 24; n++) {
    const proposed = texts.map((text, i) =>
      newDoc({
        id: 'd' + i + '_' + n,
        title: '虚构记录 ' + i,
        text,
        origin: i < 2 ? '家庭纪要' : '物业来函',
        date: '2026-10-01',
      }),
    )
    const outline = roster(collectSegments(proposed, groupSources(proposed).group, '2026-12-30'), masked)
    const plan = planFirst(outline, undefined, [], [])
    if (
      plan.length === 2 &&
      !plan.some(b => b.items.some(u => u.text === texts[0]) && b.items.some(u => u.text === texts[2]))
    ) {
      notes = proposed
      break
    }
  }
  assert(notes)
  store.save(space, 1, { title: '仅测试', put: notes })
  const job = session.research
  session.projects.get(space)
  const atlas = await session.projects.discovery.wait(space)
  console.log('local', atlas.stats)
  const plan = await job.preview(space, 2, 'chatgpt', 2)
  assert.equal(plan.calls, 2)
  const syntheticOnly = process.argv.includes('--live')
  if (syntheticOnly) {
    const details = await session.command({ op: 'models', space, rev: 2 })
    assert.equal(details.data.mode, 'chatgpt')
    assert(details.data.ready)
    await job.start(space, 2, 'chatgpt', 2, plan.ticket)
    const first = job.read(space)
    console.log(first.message, first.coverage)
    assert.equal(first.status, '已完成')
    const check = await job.preview(space, 2, 'chatgpt', 2)
    assert.equal(check.coverage.phase, '交叉复核')
    assert(check.calls >= 1 && check.calls <= 2)
    await job.start(space, 2, 'chatgpt', 2, check.ticket)
    const final = job.read(space)
    const within = store.db
      .prepare('SELECT body FROM research_pages ORDER BY rowid')
      .all()
      .map(row => {
        const b = JSON.parse(row.body)
        return {
          phase: b.phase,
          concepts: b.facets.map(t => [t.concept, t.quote]),
          findings: b.result.links,
        }
      })
    console.log(
      final.message,
      final.coverage,
      final.result?.links.map(l => l.title),
    )
    assert.equal(final.status, '已完成')
    assert.equal(final.coverage.pending, 0)
    assert(
      final.result.links.every(
        f => f.anchors.length >= 2 && f.anchors.every(a => texts.some(t => t.includes(a.quote))),
      ),
    )
    mkdirSync('test-results', { recursive: true })
    writeFileSync(
      'test-results/cross-round-live.json',
      JSON.stringify(
        {
          fixture: 'synthetic',
          when: new Date().toISOString(),
          local: atlas.stats,
          within,
          usage: final.usage,
          coverage: final.coverage,
        },
        null,
        2,
      ),
    )
  }
} finally {
  await session.close()
}
