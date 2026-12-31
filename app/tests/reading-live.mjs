import fs from 'node:fs'
import { CodexProvider } from '../src/backend/ai/codex.ts'
import { buildRequest, validateReadings } from '../src/backend/ai/reading.ts'
import { makeProfile, newDoc, asState } from '../src/core/model.ts'
if (process.env.DECISPHERE_LIVE_TEST !== '1')
  throw Error('Set DECISPHERE_LIVE_TEST=1 to use Codex with fictional input.')
const p = makeProfile()
p.metrics[0].limit = 400
const docs = [
  newDoc({
    title: '虚构聊天一',
    text: '汀棠湾 3 栋 602 室，挂牌 363 万，算上税费和中介费，购置总成本 376 万。建筑面积 103 平方米，三室。实测晚高峰等电梯 84 秒。我推着婴儿车在门口干等，错过了接驳车。北门旁边是流萤站。',
  }),
  newDoc({
    title: '虚构聊天二',
    text: '雾岚庭 5 栋 801 室，房主开价 398 万，购置总成本 412 万。三室，建筑面积 112 平方米。晚高峰等电梯实测 21 秒。中介说地铁明年会通，不确定。',
  }),
]
const pieces = docs.map((doc, i) => ({ doc, text: doc.text, part: 0 }))
const provider = new CodexProvider(t => console.log(Math.round(performance.now() / 1000) + 's', t))
const request = buildRequest(asState([p, ...docs]), pieces)
const r = await provider.infer({ ...request, signal: new AbortController().signal })
const out = validateReadings(r.body, pieces).map(x => x.reading)
fs.mkdirSync('.work', { recursive: true })
fs.writeFileSync('.work/real-synthetic.json', JSON.stringify({ p, docs, r }, null, 2))
console.log('model', r.model, 'usage', r.usage)
for (const t of out)
  console.log(
    t.key,
    t.nodes.map(n => n.name),
    t.observations.map(c => [c.label, c.value]),
    t.links.length,
    t.ideas.map(v => v.label),
  )
