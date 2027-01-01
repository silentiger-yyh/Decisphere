import { tmpdir } from 'node:os'
import { lateBridge } from './late-bridge.mjs'
import { day } from '../src/core/model.ts'
import { picture, word, pdfBytes, workbook } from './fixtures.mjs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'

const root = resolve(process.env.BACKEND_EXE_DIR || '.work/stagev2/择境/程序')
const cwd = process.argv.includes('--packaged') ? root : process.cwd()
const data = mkdtempSync(resolve(tmpdir(), 'api2-'))
const token = randomBytes(32).toString('hex')
async function api(hosted) {
  let errors = ''
  const child = spawn(
    join(root, 'node.exe'),
    [
      '--no-warnings',
      join(root, 'service.cjs'),
      ...(hosted ? ['--serve', '--exit-with-input'] : ['--desktop']),
    ],
    {
      cwd,
      stdio: 'pipe',
      windowsHide: true,
      env: {
        ...process.env,
        NODE_PATH: '',
        DECISPHERE_DATA: join(data, hosted ? 'remote' : 'local'),
        DECISPHERE_PORT: '0',
        DECISPHERE_SERVER_TOKEN: token,
        DECISPHERE_BIND: '127.0.0.1',
      },
    },
  )
  child.stderr.on('data', b => {
    errors += b.toString().slice(0, 200)
  })
  const init = await Promise.race([
    once(createInterface({ input: child.stdout }), 'line').then(([s]) => JSON.parse(s)),
    once(child, 'exit').then(() => {
      throw Error(errors || '启动失败')
    }),
  ])
  const url = init.url + '/v2/command'
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (init.token || token) }
  const close = async () => {
    if (child.exitCode === null) {
      child.stdin.end()
      const [code] = await once(child, 'exit')
      assert.equal(code, 0, errors)
    }
  }
  let space = '',
    rev = 0
  const raw = async (op, args = {}, base = rev) =>
    await fetch(url, { method: 'POST', headers, body: JSON.stringify({ op, space, rev: base, args }) })
  const run = async (op, args = {}) => {
    const res = await raw(op, args)
    const body = await res.json()
    assert.equal(res.status, 200, op + ': ' + body.error)
    space = body.space
    rev = body.rev
    return body.data
  }
  return {
    run,
    raw,
    url,
    headers,
    close,
    get id() {
      return space
    },
    get rev() {
      return rev
    },
  }
}
const local = await api(false),
  remote = await api(true)
try {
  for (const service of [local, remote]) {
    const { url, headers, run } = service
    assert.equal((await fetch(url)).status, 404)
    assert.equal((await fetch(new URL('/', url))).status, 404)
    assert.equal((await fetch(url, { method: 'POST' })).status, 401)
    assert.equal(
      (await fetch(url, { method: 'POST', headers: { ...headers, Origin: 'https://localhost' } })).status,
      403,
    )
    const hello = await run('hello')
    assert.equal(hello.hosted, service === remote)
    assert.equal(hello.supportsHypotheses, true)
    const open = await run('open')
    assert(open.current.demo)
    const ov = await run('overview')
    assert.equal(ov.rows.length, 5)
    const detail = await run('detail', { id: ov.heroId })
    assert(detail.cells.length && detail.risks.length)
    assert((await run('experiment')).metrics.length)
    for (const view of ['认知关联', '全局对照', '时间演变', '指标空间', '地理位置']) {
      const g = await run('graph', { view, rotate: 'right' })
      assert(g.nodes.length > 0 && g.nodes.every(n => Number.isFinite(n.left)))
    }
    const lib = await run('library', { filters: { q: '晚班' } })
    assert(lib.rows.length)
    assert((await run('source', { id: lib.rows[0].id })).text)
    assert((await run('insights')).links.length)
    const book = await run('hypotheses')
    assert(book.stats.total > 0 && book.stats.tested >= book.stats.confirmed)
    assert(book.options.includes('条件指标'))
    if (book.rows.length) {
      const key = book.rows[0].key
      assert.equal((await run('hypotheses', { key })).detail.card.key, key)
    }
    assert((await run('history')).rows.length >= 3)
  }
  assert.notEqual(local.id, remote.id)
  assert.equal((await remote.raw('addModel')).status, 403)
  await local.run('create', { city: '武汉市', title: '仅本机' })
  await local.run('collect', {
    date: day(),
    split: true,
    text: '青鸟湾 5 栋 1001，等电梯 45 秒。\n南风里 3 栋 705，等电梯 19 秒。',
  })
  const ov = await local.run('overview')
  assert.equal(ov.heroScore, '100')
  assert.equal((await local.raw('validity', { id: 'bad', active: false }, 1)).status, 409)
  assert.equal((await remote.run('open')).spaces.length, 1)
  const item = (await local.run('library')).rows[0]
  await local.run('validity', { id: item.id, active: false })
  assert.equal((await local.run('overview')).heroScore, '—')
  await local.run('validity', { id: item.id, active: true })
  assert.equal((await local.run('overview')).heroScore, '100')
  const files = [
    ['示例.png', picture()],
    ['示例.pdf', pdfBytes()],
    ['笔记.docx', word()],
    ['明细.xlsx', workbook()],
  ].map(([name, data]) => ({ name, body: data.toString('base64') }))
  const result = await local.run('collect', { date: day(), files })
  assert.equal(result.count, 5)
  const found = await local.run('library', { semantic: false, filters: { q: '315' } })
  assert.equal(found.rows.length, 2)
  assert((await local.run('pulse')).memory.error === '')
  await lateBridge(local)
  console.log(
    'Two services · scope, authentication, graph views, rankings, evidence withdrawal and restore OK',
  )
} finally {
  await Promise.all([local.close(), remote.close()])
}
