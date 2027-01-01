import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../src/backend/persistence/storage.ts'
import { newDoc, asState } from '../src/core/model.ts'

const data = mkdtempSync(resolve(tmpdir(), 'migration-'))
const file = join(data, 'decisions.sqlite')
const snapshots = join(data, '迁移前备份')
const cwd = resolve(process.env.BACKEND_EXE_DIR || '.work/stagev2/择境/程序')
// v1 has the same version tables, with no semantic index. A synthetic private
// workspace covers old active and withdrawn documents, attachments and history.
const prior = new Store(file, false)
const space = prior.newSpace('武汉市', '虚构旧空间', true)
const bytes = Buffer.from('synthetic original')
const hash = prior.upload(space, bytes)
const doc = newDoc({
  title: '仅供迁移测试',
  text: '青檐湾 2 栋 301，等电梯 38 秒。',
  tags: ['旧标签'],
  files: [{ hash, name: '虚构.txt', size: bytes.length, mime: 'text/plain' }],
})
const other = newDoc({ title: '未采用', text: '历史材料已停用。', inactiveAt: Date.now() })
prior.save(space, 1, { title: '保存原件', put: [doc, other] })
const original = prior.items(space)
const history = prior.timeline(space)
prior.db.close()

async function start() {
  const p = spawn(join(cwd, 'node.exe'), ['--no-warnings', 'service.cjs', '--desktop'], {
    stdio: 'pipe',
    windowsHide: true,
    cwd,
    env: { ...process.env, NODE_OPTIONS: '', NODE_PATH: '', DECISPHERE_DATA: data },
  })
  const end = once(p, 'exit')
  const [line] = await once(createInterface({ input: p.stdout }), 'line')
  const info = JSON.parse(line)
  const run = async (op, args = {}, rev = 2) => {
    const r = await fetch(info.url + '/v2/command', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + info.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, space, rev, args }),
    })
    const result = await r.json()
    assert.equal(r.status, 200, result.error)
    return result.data
  }
  return {
    run,
    error: info.error,
    close: async () => {
      if (p.exitCode === null) p.stdin.end()
      return (await end)[0]
    },
  }
}
const first = await start()
try {
  assert.equal(first.error, undefined)
  assert.equal((await first.run('open')).current.rev, 2)
  assert.deepEqual((await first.run('source', { id: doc.id })).text, doc.text)
  assert.equal((await first.run('history')).total, 2)
  assert.equal((await first.run('attachment', { hash })).body, bytes.toString('base64'))
  const other = await start()
  assert.match(other.error, /另一个分析服务/)
  assert.notEqual(await other.close(), 0)
  assert(existsSync(join(data, 'backend.lock')))
} finally {
  assert.equal(await first.close(), 0)
}
const backups = readdirSync(snapshots)
assert.equal(backups.length, 1)
const saved = new DatabaseSync(join(snapshots, backups[0]), { readOnly: true })
assert.equal(saved.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='memory_documents'").get().n, 0)
assert.equal(saved.prepare('SELECT COUNT(*) n FROM changes').get().n, 2)
assert.equal(saved.prepare('SELECT body FROM files WHERE hash=?').get(hash).body.length, bytes.length)
saved.close()
const current = new Store(file, false)
assert.deepEqual(current.items(space), original)
assert.deepEqual(current.timeline(space), history)
current.db.close()
const second = await start()
try {
  await second.run('rebuild')
  const changed = await second.run('source', { id: doc.id }, 3)
  assert.equal(changed.observations[0].value, 38)
  assert.equal(changed.observations[0].check, '待核实')
  assert.equal((await second.run('pulse')).waiting, 0)
} finally {
  assert.equal(await second.close(), 0)
}
const final = new Store(file, false)
assert.deepEqual(
  readdirSync(snapshots).filter(f => f.endsWith('.sqlite')),
  backups,
)
assert.deepEqual(final.items(space, 2), original)
assert.deepEqual(
  asState(final.items(space)).docs.find(d => d.id === other.id),
  other,
)
final.db.close()
console.log('v1 合成库 · 一次性迁移前快照、并发锁、原件与附件、历史重放、旧资料离线关联通过')
