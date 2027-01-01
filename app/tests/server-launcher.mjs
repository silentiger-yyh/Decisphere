import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { resolve, join, dirname } from 'node:path'
import assert from 'node:assert/strict'

const root = dirname(resolve(process.env.BACKEND_EXE_DIR || '.work/stagev2/择境/程序'))
const data = mkdtempSync(resolve(tmpdir(), 'host-'))
const token = randomBytes(32).toString('hex')
const env = { ...process.env, NODE_PATH: '', DECISPHERE_SERVER_TOKEN: token }
const shell = join(root, '启动后端.exe')
const free = createServer()
free.listen(0, '127.0.0.1')
await once(free, 'listening')
const { port } = free.address()
await new Promise(resolve => free.close(resolve))
const exe = spawn(shell, ['--port', String(port), '--data', data, '--exit-with-input'], {
  env,
  stdio: 'pipe',
  windowsHide: true,
  timeout: 30000,
})
let errors = ''
exe.stderr.on('data', d => {
  errors += d.toString().slice(0, 220)
})
const ended = once(exe, 'exit')
try {
  const [line] = await Promise.race([
    once(createInterface({ input: exe.stdout }), 'line'),
    ended.then(() => {
      throw Error('服务提前退出 ' + errors)
    }),
  ])
  assert(!line.includes(token))
  const endpoint = JSON.parse(line)
  assert.equal(endpoint.url, 'http://127.0.0.1:' + port)
  const headers = { 'Content-Type': 'application/json', authorization: 'Bearer ' + token }
  const result = await (
    await fetch(endpoint.url + '/v2/command', {
      method: 'POST',
      headers,
      body: JSON.stringify({ op: 'hello' }),
    })
  ).json()
  assert.equal(result.data.hosted, true)
  assert(existsSync(join(data, 'backend.lock')))
  console.log('独立启动器 · 数据目录、访问令牌、监听地址及退出可用')
} finally {
  if (exe.exitCode === null) exe.stdin.end()
  const [exit] = await ended
  assert.equal(exit, 0, errors.slice(0, 400))
  assert(!existsSync(join(data, 'backend.lock')))
}
