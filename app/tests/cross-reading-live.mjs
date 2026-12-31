// Optional manual check. Only invented non-user data is sent to the selected ChatGPT CLI.
import assert from 'node:assert/strict'
import { Store } from '../src/backend/persistence/storage.ts'
import { Connections } from '../src/backend/ai/connections.ts'
import { newDoc } from '../src/core/model.ts'
import { MemoryEngine } from '../src/engines/memory/index.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { SqliteMemory } from '../src/backend/adapters/sqlite-memory.ts'
import { Projects } from '../src/backend/application/project.ts'
import { ResearchService } from '../src/backend/application/research.ts'

const db = new Store(':memory:', false),
  sid = db.newSpace('武汉市', '虚构研判', true)
const encoder = new BgeChinese('.work/bge-small-zh-v1.5')
const memory = new MemoryEngine(new SqliteMemory(db.db), encoder)
const projects = new Projects(db, memory)
const hub = new Connections(db)
const job = new ResearchService(projects, hub)
try {
  const status = await hub.forSpace(sid).status()
  assert.equal(status.mode, 'chatgpt')
  assert(status.ready)
  const notes = [
    '临时看房记录。树影城周日到访，从北侧天桥进门，全程地面干燥，试走用了五分钟。',
    '轨道站物业通知，树影城北侧天桥电梯每逢周一检修，全天关闭，西口无障碍坡道常年开放。',
    '家庭情况记录，每周一早晨需推儿童车通过树影城北侧天桥去轨道站，希望全程无台阶。',
    '小区步行复测，推车从树影城绕到西口无障碍坡道，到轨道站需要十八分钟。',
  ]
  db.save(sid, 1, { title: '虚构资料', put: notes.map((text, i) => newDoc({ title: '虚构' + i, text })) })
  await job.start(sid, 2, 'chatgpt')
  const value = job.read(sid)
  console.log(
    value.message,
    value.usage,
    value.result?.links.map(t => [t.title, t.anchors.length]),
  )
  assert.equal(value.status, '已完成')
  assert(value.result.links.length > 0)
  for (const link of value.result.links)
    assert(link.anchors.length >= 2 && link.anchors.every(a => notes.some(t => t.includes(a.quote))))
} finally {
  await job.close()
  await memory.close()
  await encoder.close()
  hub.close()
  db.db.close()
}
