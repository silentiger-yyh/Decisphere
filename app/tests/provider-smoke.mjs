import assert from 'node:assert/strict'
import { CodexProvider } from '../src/backend/ai/codex.ts'
if (process.env.DECISPHERE_LIVE_TEST !== '1')
  throw Error('Set DECISPHERE_LIVE_TEST=1 to use Codex with fictional input.')
const model = new CodexProvider(m => console.log(Math.round(performance.now() / 1000) + 's', m))
const state = await model.status()
console.log(state)
if (!state.ready) throw Error(state.message)
const schema = {
  type: 'object',
  additionalProperties: false,
  properties: { quoteWan: { type: 'number' }, costWan: { type: 'number' } },
  required: ['quoteWan', 'costWan'],
}
const t = await model.infer({
  input:
    '仅提取结构化数值。虚构的测试资料「青浦湾开价为 354 万，计入全部费用后一共要 369 万」。quoteWan 是报价，costWan 是含费总额。不要使用工具。',
  schema,
  signal: new AbortController().signal,
})
assert.deepEqual(t.body, { quoteWan: 354, costWan: 369 })
console.log('PASS ChatGPT through Codex', t.usage)
