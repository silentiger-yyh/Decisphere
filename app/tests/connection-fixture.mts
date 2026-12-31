import type { Reading } from '../src/backend/ai/reading.ts'
import { sample } from '../src/core/connections.ts'
import { createServer } from 'node:http'
import type { ServerResponse } from 'node:http'
import { once } from 'node:events'

export function responseFor(text = sample, key = 's1'): Reading {
  const amount = Number(text.match(/挂牌价\s*(\d+)/)?.[1] || 318)
  const home = '星潮里 2 栋 901'
  return {
    key,
    summary: '挂牌价与面积来自虚构房源。',
    tags: ['虚构测试'],
    nodes: [
      { name: '星潮里', kind: '小区', parent: '', quote: text },
      { name: '星潮里 2 栋', kind: '楼栋', parent: '星潮里', quote: text },
      { name: home, kind: '房源', parent: '星潮里 2 栋', quote: text },
    ],
    observations: [
      {
        target: home,
        label: '挂牌价',
        value: amount,
        unit: '万',
        nature: '事实',
        condition: '',
        quote: text,
      },
      {
        target: home,
        label: '建筑面积',
        value: 106,
        unit: '㎡',
        nature: '事实',
        condition: '',
        quote: text,
      },
    ],
    links: [],
    ideas: [
      {
        label: '挂牌价',
        unit: '万',
        direction: '越低越好',
        quote: text,
        reason: '方便比较',
        question: '核实挂牌日期？',
      },
    ],
  }
}
export const simulated = (prompt: string) => {
  const data = JSON.parse(prompt.split('以下为数据\n').at(-1)!)
  return { readings: data.sources.map((s: any) => responseFor(s.text, s.key)) }
}
export async function mockEndpoint() {
  const calls: { path: string; authorization: string; body: any }[] = []
  let send = (res: ServerResponse, body: any) => {
    const content = JSON.stringify(simulated(body.messages.at(-1).content))
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify({
        choices: [{ finish_reason: 'stop', message: { content } }],
        usage: { prompt_tokens: 222, completion_tokens: 66 },
      }),
    )
  }
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const body = JSON.parse(raw || '{}')
    calls.push({ path: req.url || '', authorization: req.headers.authorization || '', body })
    send(res, body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = server.address()
  if (!host || typeof host === 'string') throw Error('test server not ready')
  return {
    base: 'http://127.0.0.1:' + host.port + '/v1',
    calls,
    handle: (fn: typeof send) => {
      send = fn
    },
    stop: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}
export function cliSource() {
  return [
    "let input='';process.stdin.setEncoding('utf8');for await(const c of process.stdin)input+=c;",
    'const expected=' + JSON.stringify({ readings: [responseFor()] }) + ';',
    "if(!input.includes('JSON Schema')||!input.includes('以下为数据')||!input.includes('星潮里')||process.env.DECISPHERE_TEST_PRIV||process.env.OPENAI_API_KEY||process.argv.some(x=>x.includes('星潮里')))process.exit(2);",
    "if(process.argv.includes('--fail')){console.error('login required secret-test-stderr');process.exit(1)}",
    "if(process.argv.includes('--wait')){await new Promise(r=>setTimeout(r,20000))}",
    'console.log(JSON.stringify({result:JSON.stringify(expected),usage:{input_tokens:61,output_tokens:39}}))',
  ].join('\n')
}
