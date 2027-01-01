import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { unzipSync } from 'fflate'
import { Store } from '../src/backend/persistence/storage.ts'
import { Connections } from '../src/backend/ai/connections.ts'
import { IntelligenceQueue } from '../src/backend/ai/ai-queue.ts'
import { credential } from '../src/backend/ai/credential.ts'
import { address, apiPayload, decode, unpack, callAPI } from '../src/backend/ai/model-io.ts'
import { preset, endpoint, sample, flags } from '../src/core/connections.ts'
import type { Spec, CliSpec, ApiSpec } from '../src/core/connections.ts'
import { newDoc, asState, day } from '../src/core/model.ts'
import { estimate } from '../src/engines/decision/estimate.ts'
import { cliSource, mockEndpoint, responseFor } from './connection-fixture.mts'
import { validity } from '../src/core/archive.ts'

const doc = () => newDoc({ title: '虚构测试', text: sample })
const stub = {
  status: async () => ({ ready: true, mode: 'chatgpt' as const, message: '离线替身', version: '0' }),
  infer: async () => {
    throw Error('never fallback')
  },
}
function setup() {
  const db = new Store(':memory:', false),
    sid = db.newSpace('武汉市', '测试'),
    second = db.newSpace('武汉市', '隔离')
  const hub = new Connections(db, stub),
    q = new IntelligenceQueue(db, hub, 200000)
  const state = () => asState(db.items(sid))
  return {
    db,
    q,
    hub,
    sid,
    second,
    state,
    close: () => {
      q.close()
      hub.close()
      db.db.close()
    },
  }
}
const plain = (base: string): Spec & ApiSpec => ({
  ...(preset('compatible') as Spec & ApiSpec),
  name: '样本兼容服务',
  base,
  model: 'mock-reader',
})
const cli = (file: string, args: string[] = []): Spec & CliSpec => ({
  kind: 'cli',
  name: '样本程序',
  path: file,
  args,
  model: '',
})
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'Decisphere 多模型 '))
const req = () => ({ input: '合法资料', schema: { type: 'object' }, signal: new AbortController().signal })
test('厂商请求与 URL 规范、结构化模式和 CLI 最小权限参数', () => {
  const ds = preset('deepseek') as Spec & ApiSpec,
    qn = preset('qwen') as Spec & ApiSpec
  assert.equal(endpoint(address(ds.base)), 'https://api.deepseek.com/chat/completions')
  assert.equal(
    endpoint(address(qn.base + '/chat/completions/')),
    'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  )
  assert.equal(endpoint(address('http://[::1]:11434/v1')), 'http://[::1]:11434/v1/chat/completions')
  for (const bad of [
    'https://name:pass@example.com',
    'http://example.com',
    'http://192.168.0.9',
    'file:///a',
    'https://example.com?key=bb',
    'https://example.com/#x',
    'http://localhost.example.com',
    'javascript:alert(1)',
  ])
    assert.throws(() => address(bad))
  const first = apiPayload(ds, req()),
    second = apiPayload(qn, req())
  assert.equal(first.thinking?.type, 'disabled')
  assert(!('enable_thinking' in first))
  assert.equal(second.enable_thinking, false)
  assert(!('thinking' in second))
  assert.equal(first.response_format?.type, 'json_object')
  assert.match(first.messages[0].content, /JSON Schema/)
  const strict = apiPayload({ ...qn, format: 'json_schema' }, req())
  assert.deepEqual(strict.response_format?.json_schema?.schema, req().schema)
  assert(!JSON.stringify(apiPayload({ ...ds, format: 'prompt' }, req())).includes('response_format'))
  const wb = flags(preset('workbuddy') as Spec & CliSpec),
    qw = flags(preset('qwen-code') as Spec & CliSpec)
  assert.equal(wb[wb.indexOf('--tools') + 1], '')
  assert(wb.includes('--no-session-persistence') && wb.includes('--strict-mcp-config'))
  assert.equal(qw[qw.indexOf('--max-tool-calls') + 1], '0')
  assert(qw.includes('--safe-mode'))
  assert.deepEqual(flags({ ...cli('f', ['--model', '{model}']), model: 'foo' }), ['--model', 'foo'])
  assert.deepEqual(decode('\x60\x60\x60json\n{"ok":1}\n\x60\x60\x60'), { ok: 1 })
  assert.throws(() => unpack({ choices: [{ finish_reason: 'length' }] }, ds), /截断/)
  assert.throws(() => unpack({ choices: [{ message: { tool_calls: [{}] } }] }, ds), /没有正常完成/)
})
test(
  'Windows 密钥只绑定原配置。重启仍可读取，响应、设置和备份里无密钥',
  { skip: process.platform !== 'win32' },
  async () => {
    const api = await mockEndpoint()
    const tempDir = temp(),
      file = path.join(tempDir, 'protect.sqlite')
    const key = 'sk-dummy-key-local-check-04544795'
    let db = new Store(file, false)
    const sid = db.newSpace('武汉市', '密钥测试')
    let hub = new Connections(db, stub)
    try {
      const spec = plain(api.base)
      const id = await hub.add(spec, key)
      assert.equal(api.calls.length, 0)
      const row = db.db.prepare('SELECT encrypted FROM model_profiles').get()
      assert(row?.encrypted && !String(row.encrypted).includes(key))
      await assert.rejects(credential('Unprotect', String(row.encrypted), 'other-destination'), /无法解密/)
      hub.use(sid, id)
      const view = JSON.stringify(hub.list(sid))
      assert(!view.includes(key) && !view.includes(String(row.encrypted)))
      for (const bytes of Object.values(unzipSync(db.backup(sid)))) {
        const raw = Buffer.from(bytes).toString()
        assert(!raw.includes(key) && !raw.includes(id) && !raw.includes(api.base))
      }
      hub.close()
      db.db.close()
      assert(!fs.readFileSync(file).includes(key))
      db = new Store(file, false)
      hub = new Connections(db, stub)
      assert.equal(hub.selected(sid), id)
      const r = await hub.test(id)
      assert.equal(r.count, 2)
      assert.equal(r.tokens, 288)
      assert.equal(api.calls[0].authorization, 'Bearer ' + key)
      assert(!JSON.stringify(api.calls[0].body).includes('密钥测试'))
      assert.equal(hub.list(sid).profiles[0].hasKey, true)
      api.handle(res => {
        res.statusCode = 401
        res.end(key + ' 机密')
      })
      await assert.rejects(
        hub.test(id),
        e =>
          e instanceof Error &&
          e.message.includes('401') &&
          !e.message.includes(key) &&
          !e.message.includes('机密'),
      )
      assert.equal(hub.list(sid).profiles[0].testedAt, 0)
      await assert.rejects(hub.add({ ...spec, name: key }, key), /勿把凭据/)
    } finally {
      api.stop()
      hub.close()
      db.db.close()
      fs.rmSync(file, { force: true })
      fs.rmdirSync(tempDir)
    }
  },
)
test('连接测试无空间内容，保存和查看不发送。用户授权后自动提取、回溯、估分并隔离其他空间', async () => {
  const api = await mockEndpoint(),
    { hub, q, db, sid, second, state, close } = setup()
  try {
    const id = await hub.add(plain(api.base), '')
    assert.equal((await q.status(sid)).provider.mode, 'chatgpt')
    q.choose(sid, id, 'codex')
    assert.equal(api.calls.length, 0)
    assert.equal((await q.status(sid)).enabled, false)
    assert.equal((await q.status(second)).provider.mode, 'chatgpt')
    const local = newDoc({ title: '已存私密资料', text: '仅本机，测试绝不能发出。' })
    q.save(sid, 1, { title: '保留本机', put: [local] })
    assert.equal((await hub.test(id)).count, 2)
    assert(!JSON.stringify(api.calls[0].body).includes('已存私密资料'))
    assert.equal(db.get(sid).rev, 2)
    assert.equal((await q.status(sid)).requests, 0)
    assert.throws(() => q.act(sid, { action: 'enable', mode: 'chatgpt' }), /已更改/)
    assert.throws(() => q.choose(sid, 'codex', 'codex'), /已经切换/)
    assert.throws(() => q.act(second, { action: 'enable', mode: id }), /已更改/)
    assert.throws(() => hub.drop(id), /仍有空间/)
    q.act(sid, { action: 'enable', mode: id })
    assert.throws(() => q.save(sid, 2, { title: '旧版无连接确认', put: [doc()] }), /已变更/)
    assert.throws(() => q.save(sid, 2, { title: '旧窗口', expectedAuto: '', put: [doc()] }), /已变更/)
    assert.equal(db.get(sid).rev, 2)
    const one = doc()
    q.save(sid, 2, { title: '一份样本', put: [one], expectedAuto: id })
    await q.work()
    const status = await q.status(sid)
    assert.equal(status.jobs[0].state, '完成', status.jobs[0].message)
    assert.equal(status.tokens, 288)
    assert.equal(status.requests, 1)
    const x = state(),
      generated = x.docs.find(d => d.id === one.id)!
    assert.equal(generated.claims.length, 2)
    assert.equal(generated.ai?.model, '样本兼容服务 · mock-reader')
    assert.equal(generated.ai?.ideas.length, 1)
    assert.equal(x.docs.find(d => d.id === local.id)?.ai, undefined)
    assert.equal(estimate(x, day()).result.rows[0].cells.find(c => c.metric.key === 'area')?.val, 106)
    assert.equal(api.calls[1].path, '/v1/chat/completions')
    assert(!JSON.stringify(api.calls[1].body).includes(local.text))
    const restored = db.importBackup(db.backup(sid))
    assert.equal(hub.selected(restored), 'codex')
    assert.equal((await q.status(restored)).enabled, false)
    q.choose(sid, 'codex', id)
    assert.equal((await q.status(sid)).enabled, false)
    assert.equal((await q.status(sid)).jobs[0].state, '完成')
    hub.drop(id)
    assert.equal(hub.list(sid).profiles.length, 0)
    assert.equal(state().docs.find(d => d.id === one.id)?.ai?.model, generated.ai?.model)
  } finally {
    close()
    api.stop()
  }
})
test('错误正文、跳转、错误映射、取消和容量限制不写入，不自动重试其他模型', async () => {
  const api = await mockEndpoint(),
    { hub, q, sid, state, close } = setup()
  try {
    const id = await hub.add(plain(api.base), '')
    api.handle(res => {
      res.writeHead(307, { Location: api.base + '/other' })
      res.end()
    })
    await assert.rejects(hub.test(id), /跳转/)
    assert.equal(api.calls.length, 1)
    api.handle(res => res.end('invalid SECRET'))
    await assert.rejects(
      hub.test(id),
      e => e instanceof Error && e.message.includes('JSON') && !e.message.includes('SECRET'),
    )
    api.handle(res => res.end('x'.repeat(3000002)))
    await assert.rejects(hub.test(id), /过大/)
    api.handle(res =>
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ readings: [responseFor(sample, 's2')] }) } }],
        }),
      ),
    )
    await assert.rejects(hub.test(id), /唯一原件/)
    api.handle(res =>
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ readings: [responseFor('无关的一套')] }) } }],
        }),
      ),
    )
    await assert.rejects(hub.test(id), /原文依据/)
    api.handle(res => {
      res.statusCode = 429
      res.end('secret auth key')
    })
    q.choose(sid, id, 'codex')
    q.save(sid, 1, { title: '压力测试', put: [doc()], understand: 'on', aiMode: id })
    await q.work()
    const job = (await q.status(sid)).jobs[0]
    assert.equal(job.state, '失败')
    assert.match(job.message, /429/)
    assert(!job.message.includes('secret'))
    assert(!state().docs[0].ai)
    const signal = new AbortController()
    signal.abort()
    await assert.rejects(callAPI(plain(api.base), '', { ...req(), signal: signal.signal }), /取消/)
  } finally {
    api.stop()
    close()
  }
})
test('真实启动的通用 CLI 使用 stdin、无 shell、不给无关凭据，解析受限并检测入口改动', async () => {
  const folder = temp(),
    file = path.join(folder, '我的阅读程序.mjs')
  const { hub, sid, q, state, close } = setup()
  const was = process.env.DECISPHERE_TEST_PRIV
  try {
    fs.writeFileSync(file, cliSource(), 'utf8')
    process.env.DECISPHERE_TEST_PRIV = 'dummy session'
    const id = await hub.add(
      { ...cli(file, ['--model', '{model}', '包含 空格和 & 符号']), model: 'fixture' },
      '',
    )
    assert.equal((await hub.test(id)).tokens, 100)
    q.choose(sid, id, 'codex')
    q.save(sid, 1, { title: '单次测试', put: [doc()], understand: 'once', aiMode: id })
    await q.work()
    assert.equal(state().docs[0].ai?.model, '样本程序 · fixture')
    const fail = await hub.add(cli(file, ['--fail']), '')
    await assert.rejects(
      hub.test(fail),
      e => e instanceof Error && /未授权/.test(e.message) && !e.message.includes('secret-test-stderr'),
    )
    const hang = await hub.add(cli(file, ['--wait']), '')
    const task = hub.test(hang, AbortSignal.timeout(150))
    await assert.rejects(task, /停止/)
    await assert.rejects(hub.add(cli(file, ['--prompt', '{prompt}']), ''), /标准输入/)
    await assert.rejects(hub.add(cli(process.execPath), ''), /不能使用命令解释器/)
    await assert.rejects(hub.add(cli(file, ['--api-key', 'test']), ''), /凭据/)
    fs.appendFileSync(file, '\n// new version')
    assert.equal((await hub.forSpace(sid).status(true)).ready, false)
    assert.equal((await hub.forSpace(sid).status()).ready, false)
    await assert.rejects(hub.test(id), /变动/)
  } finally {
    close()
    if (was === undefined) delete process.env.DECISPHERE_TEST_PRIV
    else process.env.DECISPHERE_TEST_PRIV = was
    fs.unlinkSync(file)
    fs.rmdirSync(folder)
  }
})
test('WorkBuddy 会话数组只取最终成功消息，回显、工具事件、截断和错误都不采信', () => {
  const spec = preset('workbuddy')
  const body = { readings: [responseFor()] },
    ok = {
      type: 'result',
      subtype: 'success',
      result: JSON.stringify(body),
      usage: { input_tokens: 10, output_tokens: 7 },
    }
  const echo = { type: 'message', role: 'user', content: [{ type: 'input_text', text: sample }] }
  const result = unpack([echo, { type: 'message', role: 'assistant' }, ok], spec)
  assert.deepEqual(result.body, body)
  assert.equal(result.usage.output, 7)
  for (const input of [
    [echo],
    [ok, ok],
    [echo, { type: 'tool_result' }, ok],
    [echo, { ...ok, is_error: true }],
    [echo, { ...ok, subtype: 'error' }],
    [echo, { ...ok, permission_denials: [{}] }],
  ])
    assert.throws(() => unpack(input, spec), /JSON/)
})
test('切换模型会中止在途请求、清空旧分段，不会自动重发或误用旧授权', async () => {
  const api = await mockEndpoint(),
    { hub, sid, q, db, state, close } = setup()
  try {
    const a = await hub.add(plain(api.base), ''),
      b = await hub.add({ ...plain(api.base), name: '另一服务' }, '')
    let signal!: () => void
    const started = new Promise<void>(resolve => (signal = resolve))
    api.handle(() => signal())
    q.choose(sid, a, 'codex')
    q.save(sid, 1, { title: '测试', put: [doc()], understand: 'on', aiMode: a })
    const work = q.work()
    await started
    q.choose(sid, b, a)
    await work
    assert(!state().docs[0].ai)
    const status = await q.status(sid)
    assert.equal(status.jobs.length, 0)
    assert.equal(status.enabled, false)
    assert.equal(status.provider.mode, b)
    assert.throws(
      () =>
        q.save(sid, db.get(sid).rev, { title: '过时指令', put: [doc()], understand: 'once', aiMode: a }),
      /已更改/,
    )
    q.save(sid, db.get(sid).rev, { title: '切换后仅本机', put: [doc()] })
    await q.work()
    assert.equal(api.calls.length, 1)
  } finally {
    api.stop()
    close()
  }
})
test('手动无效的资料不会排队，正在收取的结果作废，恢复状态不会自动转送', async () => {
  const api = await mockEndpoint(),
    { hub, sid, q, db, state, close } = setup()
  try {
    const id = await hub.add(plain(api.base), '')
    q.choose(sid, id, 'codex')
    const d = doc()
    const off = validity(d, false)
    q.save(sid, 1, { title: '已无效', put: [off], understand: 'on', aiMode: id })
    await q.work()
    assert.equal(api.calls.length, 0)
    assert.throws(() => q.act(sid, { action: 'run', base: 2, ids: [d.id], mode: id }), /有效资料/)
    q.save(sid, 2, { title: '恢复', put: [d] })
    await q.work()
    assert.equal(api.calls.length, 0)
    let signal!: () => void
    const started = new Promise<void>(resolve => (signal = resolve))
    api.handle(() => signal())
    q.act(sid, { action: 'run', base: 3, ids: [d.id], mode: id })
    const work = q.work()
    await started
    q.save(sid, 3, { title: '手动停用', put: [off] })
    await work
    assert.equal((await q.status(sid)).jobs.length, 0)
    assert(!state().docs[0].ai)
    assert.equal(db.get(sid).rev, 4)
  } finally {
    api.stop()
    close()
  }
})
test(
  'DeepSeek dsh 只给隔离子进程传密钥，用只读配置运行，输出完成后清理临时目录',
  { skip: process.platform !== 'win32' },
  async () => {
    const folder = temp(),
      file = path.join(folder, 'dsh.mjs'),
      marker = path.join(folder, 'scope.txt')
    const { hub, close } = setup()
    try {
      const key = 'sk-dummy-key-dsh-isolated'
      fs.writeFileSync(
        file,
        [
          "import fs from 'node:fs';import path from 'node:path';",
          'const {DEEPSEEK_API_KEY:key,DSH_HOME:home}=process.env;',
          "const rules=fs.readFileSync('./reader.yml','utf8');",
          "if(key!=='sk-dummy-key-dsh-isolated'||process.argv.join(' ').includes(key)||process.argv.at(-1)!=='-'||!process.argv.includes('read-only')||!process.argv.includes('never')||home!==path.join(process.cwd(),'home')||!rules.includes('allow: []')||!rules.includes('maxRetries: 0')||!rules.includes('deepseek-flash'))process.exit(1);",
          "fs.mkdirSync(home);fs.writeFileSync(path.join(home,'sample.txt'),'only transient');fs.writeFileSync(" +
            JSON.stringify(marker) +
            ',process.cwd());',
          cliSource(),
        ].join('\n'),
        'utf8',
      )
      const conf = { ...cli(file), kind: 'dsh' }
      await assert.rejects(hub.add(conf, ''), /API Key/)
      const id = await hub.add(conf, key)
      assert.equal((await hub.test(id)).count, 2)
      const dir = fs.readFileSync(marker, 'utf8')
      assert.match(path.basename(dir), /^Decisphere-cli-/)
      assert(!fs.existsSync(dir))
    } finally {
      close()
      fs.rmSync(file, { force: true })
      fs.rmSync(marker, { force: true })
      fs.rmdirSync(folder)
    }
  },
)
