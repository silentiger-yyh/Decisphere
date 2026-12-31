import { existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { records, expected, docId } from './discovery-corpus.mts'
import { Projects } from '../src/backend/application/project.ts'
import { Store } from '../src/backend/persistence/storage.ts'
import { BgeChinese } from '../src/backend/adapters/bge.ts'
import { MemoryEngine } from '../src/engines/memory/index.ts'
import { SqliteMemory } from '../src/backend/adapters/sqlite-memory.ts'
import { discoverThemes } from '../src/engines/cognition/themes.ts'
import { relations } from '../src/engines/cognition/relations.ts'
import { prepareResearch } from '../src/engines/cognition/synthesis.ts'
import { masked } from '../src/backend/ai/reading.ts'

const dir = resolve('.work/reserved-discovery-qa')
mkdirSync(dir, { recursive: true })
mkdirSync('test-results', { recursive: true })
const file = join(dir, 'synthetic-only.sqlite')
const fresh = !existsSync(file)
const store = new Store(file, false)
const sid = fresh
  ? store.newSpace('武汉市', '虚构盲测 10000', true)
  : store.db.prepare('SELECT id FROM spaces').get().id
if (store.get(sid).rev === 1) store.save(sid, 1, { title: '虚构资料', put: records() })
const encoder = new BgeChinese('.work/bge-small-zh-v1.5')
const memory = new MemoryEngine(new SqliteMemory(store.db), encoder)
const projects = new Projects(store, memory)
try {
  const start = performance.now()
  const p = projects.get(sid)
  await memory.drain(sid)
  if (memory.status(sid).error) throw Error(memory.status(sid).error)
  const report = discoverThemes(p.s, p.date, memory.vectors(sid, true))
  const old = relations(p.s, p.decision.result, p.decision.candidates, report.topics)
  const goal =
    p.s.profile.goals ||
    p.s.profile.metrics
      .filter(m => m.weight || m.limit !== null)
      .map(m => m.label)
      .join(' ')
  const hits = goal ? await memory.search(sid, goal, 10) : []
  const request = prepareResearch(p.s, p.decision, old, report.topics, hits, masked)
  const selection = new Set([...request.slots.values()].map(x => x.doc.id))
  const labels = Object.entries(expected).slice(0, 4)
  const result = {
    testedAt: new Date().toISOString(),
    total: p.s.docs.length,
    active: p.active.length,
    chains: p.chains,
    scanned: report.scanned,
    proposed: report.proposed,
    shown: report.topics.length,
    links: old.length,
    slots: selection.size,
    hit: Object.fromEntries(labels.map(([name, ids]) => [name, ids.filter(i => selection.has(docId(i)))])),
    ms: Math.round(performance.now() - start),
  }
  console.log(result)
  writeFileSync('test-results/global-baseline.json', JSON.stringify(result, null, 2))
} finally {
  await memory.close()
  await encoder.close()
  store.db.close()
}
