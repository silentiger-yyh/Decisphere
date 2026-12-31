import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { DecisionService } from '../src/backend/application/service.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { day } from '../src/core/model.ts'

mkdirSync('test-results', { recursive: true })
const directory = mkdtempSync(resolve('.work/ten-k-'))
const file = join(directory, 'decisions.sqlite')
const timing = {}
async function measure(key, task) {
  const start = performance.now()
  const result = await task()
  timing[key] = Math.round(performance.now() - start)
  console.log(key, timing[key], 'ms')
  return result
}
let encoded = 0
class CountEncoder extends BgeChinese {
  async encode(texts, purpose) {
    if (purpose === 'passage') encoded += texts.length
    return super.encode(texts, purpose)
  }
}
const open = () =>
  new DecisionService({
    store: new Store(file, false),
    encoder: new CountEncoder('.work/bge-small-zh-v1.5'),
    corpus: '../推演资料/来稿流水.json',
    hosted: false,
    watch: false,
  })
let service = open(),
  space = '',
  rev = 0
const run = async (op, args = {}) => {
  const reply = await service.command({ op, space, rev, args })
  space = reply.space
  rev = reply.rev
  return reply.data
}
// All invented. 200 homes, 50 distinct notes apiece with stable measurement values.
const places = [
  '青檐湾',
  '兰溪庭',
  '白鹭里',
  '星海湾',
  '云杉苑',
  '蓝羽湾',
  '锦花里',
  '鹤鸣庭',
  '澄木苑',
  '新竹湾',
]
const context = [
  '下午接孩子',
  '早八点出行',
  '雨天拿快递',
  '晚上倒垃圾',
  '周末买菜',
  '遛狗回来',
  '带着婴儿车',
  '下夜班回家',
  '早起赶车',
  '傍晚去公园',
]
function entry(i) {
  const place = places[i % 10],
    floor = Math.floor(i / 10) % 20
  const room = (floor + 2) * 100 + 1
  const n = Math.floor(i / 200),
    wait = (i % 200) + 15
  return (
    place +
    ' 2 栋 ' +
    room +
    '，等电梯 ' +
    wait +
    ' 秒，' +
    context[n % 10] +
    '，记录编号 ' +
    (10001 + i) +
    '。'
  )
}
try {
  await run('create', { title: '一万条合成资料', city: '武汉市' })
  for (let index = 0; index < 2; index++) {
    const text = Array.from({ length: 5000 }, (_, i) => entry(i + 5000 * index)).join('\n')
    const imported = await measure('batch' + (index + 1), () =>
      run('collect', { date: day(), split: true, text }),
    )
    assert.equal(imported.count, 5000)
    assert.equal(imported.observations, 5000)
  }
  const overview = await measure('compare', () => run('overview'))
  assert.equal(overview.active, 10000)
  assert.equal(overview.total, 200)
  assert.equal(overview.comparable, 200)
  assert.equal(overview.rows.length, 12)
  assert.equal(overview.heroScore, '100')
  const memory = service.projects.memory
  await measure('indexTail', () => memory.drain(space))
  const status = memory.status(space)
  assert.equal(status.error, '')
  assert.equal(status.pending, 0)
  assert.equal(encoded, 10000)
  const scene = await measure('themes', () => run('insights'))
  assert(scene.ready)
  await measure('search', async () => {
    const matches = await run('library', { filters: { q: '记录编号 16739' } })
    assert(matches.rows[0].preview.includes('16739'))
  })
  const snap = service.projects.get(space)
  const leader = snap.decision.result.leader
  const newer = entry(0).replace('15 秒', '400 秒').replace('10001', '49999')
  const id = leader.cells[0].used[0].doc.id
  await measure('appendOne', async () => {
    await run('collect', { text: newer, date: day() })
    const next = await run('overview')
    await memory.drain(space)
    assert.notEqual(next.heroId, overview.heroId)
    assert.equal(encoded, 10001)
    const row = service.projects.get(space).decision.result.rows.find(t => t.entity.id === leader.entity.id)
    assert.equal(row.cells[0].flag, '冲突')
  })
  const last = service.projects.get(space).s.docs.find(d => d.text === newer)
  assert(last && last.id !== id)
  await run('validity', { id: last.id, active: false })
  assert.equal((await run('overview')).heroId, overview.heroId)
  await service.close()
  service = open()
  await measure('reopen', async () => {
    assert.equal((await run('overview')).heroId, overview.heroId)
    assert.equal(service.projects.memory.status(space).pending, 0)
    assert.equal(encoded, 10001)
  })
  const report = {
    generatedAt: new Date().toISOString(),
    fixture: 'synthetic',
    docs: 10000,
    comparable: overview.comparable,
    distinctTextsEncoded: encoded,
    themes: scene.themes,
    ms: timing,
    peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
    dbMiB: Math.round(statSync(file).size / 1048576),
  }
  console.log(report)
  writeFileSync('test-results/scale-desktop.json', JSON.stringify(report, null, 2))
} finally {
  await service.close()
}
