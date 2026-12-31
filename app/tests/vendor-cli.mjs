import path from 'node:path'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { preset, flags, sample } from '../src/core/connections.ts'
import { newDoc, makeProfile, asState } from '../src/core/model.ts'
import { buildRequest, validateReadings } from '../src/backend/ai/reading.ts'
import { dshPatch } from '../src/backend/ai/model-cli.ts'
import { outputContract, decode, unpack } from '../src/backend/ai/model-io.ts'
import { responseFor } from './connection-fixture.mts'

if (process.env.DECISPHERE_CLI_FIXTURES !== '1')
  throw Error('Optional test needs isolated official release fixtures. See README.')
const root = path.resolve('.work/cli-reference')
const entries = {
  dsh: 'dsh/node_modules/@deepseek-ai/dsh/lib/bin.js',
  workbuddy: '2.192.0/package/bin/codebuddy',
  'qwen-code': '0.35.0/package/cli-entry.js',
}
const content = JSON.stringify({ readings: [responseFor()] })
const doc = newDoc({ title: '虚构校验', text: sample })
const pieces = [{ doc, text: sample, part: 0 }],
  req = buildRequest(asState([makeProfile(), doc]), pieces)
const requested = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(entries)
const cases = requested.flatMap(kind =>
  kind === 'qwen-code'
    ? [
        { kind, probe: false },
        { kind, probe: true },
      ]
    : [{ kind, probe: false }],
)
for (const { kind, probe } of cases) {
  const spec = {
    ...preset(kind),
    path: path.join(root, entries[kind]),
    model: kind === 'workbuddy' ? 'default-model' : kind === 'dsh' ? 'deepseek-flash' : 'qwen3.8-flash',
  }
  const cwd = fs.mkdtempSync(path.join(root, 'fixture-'))
  let received = false,
    requests = 0,
    tools = 0
  if (kind === 'dsh') fs.writeFileSync(path.join(cwd, 'reader.yml'), dshPatch(spec.model), 'utf8')
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const c of req) text += c
    const body = JSON.parse(text || '{}')
    console.log(
      kind,
      req.method,
      req.url.split('?')[0],
      body.stream,
      'tools',
      body.tools?.length ?? 0,
      'has-sample',
      text.includes('星潮里'),
    )
    if (text.includes('星潮里')) received = true
    if (req.method === 'POST') {
      requests++
      tools += body.tools?.length ?? 0
    }
    if (req.url.startsWith('/models') || req.url.startsWith('/v1/models')) {
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify({ data: [{ id: spec.model, object: 'model' }] }))
    }
    if (req.url.includes('/messages')) {
      const msg = {
        id: 'msg_mock',
        type: 'message',
        role: 'assistant',
        model: spec.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 1 },
      }
      if (!body.stream)
        return res.end(
          JSON.stringify({ ...msg, content: [{ type: 'text', text: content }], stop_reason: 'end_turn' }),
        )
      res.setHeader('Content-Type', 'text/event-stream')
      function event(type, data) {
        res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
      }
      event('message_start', { message: msg })
      event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: content } })
      event('content_block_stop', { index: 0 })
      event('message_delta', {
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: 99 },
      })
      event('message_stop', {})
      return res.end()
    }
    const base = { id: 'chatcmpl-local', created: Math.floor(Date.now() / 1000), model: spec.model }
    if (!body.stream) {
      res.setHeader('Content-Type', 'application/json')
      return res.end(
        JSON.stringify({
          ...base,
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        }),
      )
    }
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    const part = (delta, finish_reason = null) =>
      res.write(
        'data: ' +
          JSON.stringify({
            ...base,
            object: 'chat.completion.chunk',
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          '\n\n',
      )
    part({ role: 'assistant', content: '' })
    if (probe && requests === 1) {
      // A tool schema may be advertised even at a zero budget. A benign
      // directory-list request in this empty fixture must abort the CLI.
      part({
        tool_calls: [
          {
            index: 0,
            id: 'call_fixture',
            type: 'function',
            function: { name: 'list_directory', arguments: JSON.stringify({ path: '.' }) },
          },
        ],
      })
      part({}, 'tool_calls')
    } else {
      part({ content })
      part({}, 'stop')
    }
    res.end('data: [DONE]\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = 'http://127.0.0.1:' + server.address().port
  const env = {
    HOME: cwd,
    USERPROFILE: cwd,
    TEMP: cwd,
    TMP: cwd,
    APPDATA: cwd,
    LOCALAPPDATA: cwd,
    PATH: path.dirname(process.execPath) + ';' + process.env.SystemRoot + '\\System32',
    CI: '1',
    NO_COLOR: '1',
    CODEBUDDY_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CODEBUDDY_DISABLE_AUTO_MEMORY: '1',
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
    HTTP_PROXY: 'http://127.0.0.1:9',
    HTTPS_PROXY: 'http://127.0.0.1:9',
    NO_PROXY: '127.0.0.1,localhost',
    ...(kind === 'dsh'
      ? {
          DEEPSEEK_API_KEY: 'synthetic-dsh',
          DEEPSEEK_BASE_URL: host + '/anthropic',
          DSH_HOME: path.join(cwd, 'home'),
          DSH_TELEMETRY_DISABLED: '1',
        }
      : kind === 'workbuddy'
        ? { CODEBUDDY_BASE_URL: host, CODEBUDDY_API_KEY: 'synthetic-cbc', CODEBUDDY_API_MODE: 'openai' }
        : { OPENAI_API_KEY: 'synthetic-qwen', OPENAI_BASE_URL: host + '/v1', OPENAI_MODEL: spec.model }),
  }
  for (const k of [
    'SystemRoot',
    'WINDIR',
    'ComSpec',
    'SystemDrive',
    'OS',
    'PROCESSOR_ARCHITECTURE',
    'ProgramFiles',
    'PATHEXT',
    'ProgramData',
  ])
    if (process.env[k]) env[k] = process.env[k]
  const child = spawn(process.execPath, [spec.path, ...flags(spec)], {
    shell: false,
    windowsHide: true,
    env,
    cwd,
    timeout: 60000,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let stdout = '',
    stderr = ''
  child.stdout.on('data', c => (stdout += c))
  child.stderr.on('data', c => (stderr += c))
  child.stdin.on('error', () => {})
  child.stdin.end(outputContract(req) + '\n\n' + req.input)
  const [code] = await once(child, 'close')
  server.closeAllConnections()
  server.close()
  try {
    if (probe) {
      assert(received)
      assert.equal(requests, 1)
      assert.equal(code, 55)
      console.log('PASS · Qwen Code 在工具预算为零时中止，未向模型回传工具结果')
      continue
    }
    assert.equal(code, 0)
    assert(received)
    assert.equal(requests, 1)
    if (kind !== 'qwen-code') assert.equal(tools, 0)
    const value = decode(stdout)
    if (kind === 'workbuddy' && Array.isArray(value)) assert.equal(value.at(-1).type, 'result')
    const data = unpack(value, spec)
    assert.equal(validateReadings(data.body, pieces)[0].reading.observations[0].value, 318)
    console.log('PASS · ' + kind + ' 真实 CLI、回环模拟模型、标准输入、结构化结果')
  } catch (e) {
    console.log(
      'Failure',
      code,
      kind,
      String(e).slice(0, 210),
      stdout.slice(-180),
      stderr.slice(0, 980),
      stderr.slice(-190),
    )
    process.exitCode = 1
  }
}
