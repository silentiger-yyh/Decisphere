import { tmpdir } from 'node:os'
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, existsSync, readFileSync, unlinkSync } from 'node:fs'
import { resolve, join } from 'node:path'
import https from 'node:https'
import assert from 'node:assert/strict'
const openssl = process.env.OPENSSL || 'C:/Program Files/Git/usr/bin/openssl.exe'
const data = mkdtempSync(resolve(tmpdir(), 'tls-'))
const key = join(data, 'priv.pem'),
  cert = join(data, 'cert.pem')
const cwd = resolve(process.env.BACKEND_EXE_DIR || '.work/stagev2/择境/程序')
const token = randomBytes(32).toString('hex')
execFileSync(
  openssl,
  [
    'req',
    '-x509',
    '-nodes',
    '-newkey',
    'rsa:2048',
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=IP:127.0.0.1,DNS:localhost',
    '-days',
    '1',
    '-keyout',
    key,
    '-out',
    cert,
  ],
  { windowsHide: true, stdio: 'ignore' },
)
const env = {
  ...process.env,
  NODE_PATH: '',
  DECISPHERE_DATA: data,
  DECISPHERE_BIND: '127.0.0.1',
  DECISPHERE_PORT: '0',
  DECISPHERE_SERVER_TOKEN: token,
  DECISPHERE_TLS_KEY: key,
  DECISPHERE_TLS_CERT: cert,
}
const child = spawn(
  join(cwd, 'node.exe'),
  ['--no-warnings', 'service.cjs', '--serve', '--exit-with-input'],
  { stdio: 'pipe', env, cwd, windowsHide: true },
)
try {
  const [line] = await Promise.race([
    once(createInterface({ input: child.stdout }), 'line'),
    once(child, 'exit').then(() => {
      throw Error('HTTPS failed to start')
    }),
  ])
  assert(!line.includes(token))
  const { url } = JSON.parse(line)
  assert(url.startsWith('https://'))
  const test = async (auth, ca) =>
    await new Promise((ok, fail) => {
      const req = https.request(
        url + '/v2/command',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth },
          ca,
        },
        res => {
          let raw = ''
          res.on('data', b => (raw += b))
          res.on('end', () => ok({ status: res.statusCode, value: JSON.parse(raw) }))
        },
      )
      req.on('error', fail)
      req.end(JSON.stringify({ op: 'hello' }))
    })
  const trust = readFileSync(cert)
  await assert.rejects(() => test(token, undefined))
  assert.equal((await test('wrong', trust)).status, 401)
  const good = await test(token, trust)
  assert.equal(good.status, 200)
  assert.equal(good.value.data.protocol, 2)
  assert(good.value.data.hosted)
  console.log(
    'HTTPS · valid trust + correct access required; rejects untrusted certificate and wrong bearer',
  )
} finally {
  if (child.exitCode === null) {
    child.stdin.end()
    await once(child, 'exit')
  }
  unlinkSync(key)
}
