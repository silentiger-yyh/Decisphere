import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
const out = path.resolve('test-results', process.env.DESKTOP_RUN || 'native')
mkdirSync(out, { recursive: true })
const temp = mkdtempSync(path.resolve(tmpdir(), 'wpf-'))
const app = path.resolve(process.env.DESKTOP_EXE || '.work/stagev2/择境/启动择境.exe')
const key = randomBytes(32).toString('hex')
const root = path.join(path.dirname(app), '程序')
const env = {
  ...process.env,
  NODE_PATH: '',
  DECISPHERE_TLS_CERT: '',
  DECISPHERE_TLS_KEY: '',
  DECISPHERE_BIND: '127.0.0.1',
  DECISPHERE_PORT: '0',
}
const host = spawn(
  path.join(root, 'node.exe'),
  ['--no-warnings', 'service.cjs', '--serve', '--exit-with-input'],
  {
    cwd: root,
    windowsHide: true,
    env: { ...env, DECISPHERE_DATA: temp + '-server', DECISPHERE_SERVER_TOKEN: key },
  },
)
try {
  const { url } = await Promise.race([
    once(createInterface({ input: host.stdout }), 'line').then(([line]) => JSON.parse(line)),
    once(host, 'exit').then(() => {
      throw Error('测试分析服务未启动')
    }),
  ])
  const child = spawn(app, [], {
    cwd: path.dirname(app),
    windowsHide: true,
    timeout: 120000,
    env: {
      ...env,
      DECISPHERE_DATA: temp,
      DECISPHERE_SMOKE: out,
      DECISPHERE_TEST_URL: url,
      DECISPHERE_TEST_TOKEN: key,
    },
  })
  const [code] = await once(child, 'exit')
  if (code !== 0 && existsSync(path.join(out, 'error.txt')))
    console.log(readFileSync(path.join(out, 'error.txt'), 'utf-8').slice(-3400))
  console.log('Desktop', code, '·', out)
  assert.equal(code, 0)
  assert(!existsSync(path.join(temp, 'backend.lock')))
} finally {
  if (host.exitCode === null) {
    host.stdin.end()
    await once(host, 'exit')
  }
}
