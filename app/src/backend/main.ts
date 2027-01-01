import { readFileSync, existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DatabaseSync, backup } from 'node:sqlite'
import { Store } from './persistence/storage.ts'
import { requireDataDirectory } from './persistence/location.ts'
import { BgeChinese } from './adapters/bge.ts'
import { DecisionService } from './application/service.ts'
import { listen, validateEndpoint } from './transport/http.ts'
import type { Endpoint } from './transport/http.ts'

const env = process.env
const hosted = process.argv.includes('--serve')
const desktop = process.argv.includes('--desktop')
const folder = resolve(
  env.DECISPHERE_DATA || join(env.LOCALAPPDATA || homedir(), hosted ? 'DecisphereServer' : 'Decisphere'),
)
const lock = join(folder, 'backend.lock')
const dbName = join(folder, 'decisions.sqlite')
const root = process.cwd()
let owner = false
function acquire() {
  requireDataDirectory(folder)
  mkdirSync(folder, { recursive: true })
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, 'utf8'))
    let live = false
    if (pid > 0 && Number.isInteger(pid)) {
      try {
        process.kill(pid, 0)
        live = true
      } catch (e) {
        live = (e as NodeJS.ErrnoException).code !== 'ESRCH'
      }
    }
    if (live) throw Error('另一个分析服务正在使用此数据目录。')
    unlinkSync(lock)
  }
  writeFileSync(lock, String(process.pid), { flag: 'wx' })
  owner = true
}
function release() {
  try {
    if (owner && readFileSync(lock, 'utf8') === String(process.pid)) unlinkSync(lock)
  } catch {}
  owner = false
}
async function preserveV1() {
  if (!existsSync(dbName)) return
  const db = new DatabaseSync(dbName, { readOnly: true })
  try {
    const old = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('spaces','memory_documents')",
      )
      .all()
    if (old.length === 1 && old[0].name === 'spaces') {
      const snapshots = join(folder, '迁移前备份')
      mkdirSync(snapshots, { recursive: true })
      await backup(db, join(snapshots, 'v1-' + Date.now() + '.sqlite'))
    }
  } finally {
    db.close()
  }
}
async function boot() {
  if (hosted === desktop) throw Error('请使用桌面启动器，或以 --serve 启动独立服务。')
  const opts: Endpoint = hosted
    ? {
        host: env.DECISPHERE_BIND || '127.0.0.1',
        port: Number(env.DECISPHERE_PORT || 18420),
        token: env.DECISPHERE_SERVER_TOKEN || '',
        tls:
          env.DECISPHERE_TLS_CERT && env.DECISPHERE_TLS_KEY
            ? { cert: readFileSync(env.DECISPHERE_TLS_CERT), key: readFileSync(env.DECISPHERE_TLS_KEY) }
            : undefined,
      }
    : { host: '127.0.0.1', port: 0, token: randomBytes(32).toString('hex') }
  if (hosted && !!env.DECISPHERE_TLS_CERT !== !!env.DECISPHERE_TLS_KEY)
    throw Error('请同时提供 HTTPS 证书及私钥。')
  // A model subprocess never needs credentials for the desktop transport.
  delete env.DECISPHERE_SERVER_TOKEN
  delete env.DECISPHERE_TLS_KEY
  delete env.DECISPHERE_TEST_TOKEN
  const reviewFlag = process.argv.find(v => v.startsWith('--review-as-of='))
  const reviewDate = reviewFlag?.slice('--review-as-of='.length)
  if (
    reviewFlag &&
    (!desktop ||
      hosted ||
      !env.DECISPHERE_DATA ||
      !existsSync(dbName) ||
      !/^\d{4}-\d\d-\d\d$/.test(reviewDate ?? ''))
  )
    throw Error('请为本机复核模式指定独立副本和复核日期。')
  validateEndpoint(opts)
  acquire()
  process.on('exit', release)
  if (!reviewFlag) await preserveV1()
  const model = existsSync(join(root, 'bge-small-zh-v1.5'))
    ? join(root, 'bge-small-zh-v1.5')
    : join(root, '.work', 'bge-small-zh-v1.5')
  const corpus = existsSync(join(root, 'corpus.json'))
    ? join(root, 'corpus.json')
    : resolve(root, '../推演资料/来稿流水.json')
  const store = new Store(dbName, !reviewFlag)
  const app = new DecisionService({ store, encoder: new BgeChinese(model), corpus, hosted, reviewDate })
  const endpoint = await listen(app, opts)
  let closing = false
  async function stop() {
    if (closing) return
    closing = true
    try {
      await endpoint.close()
    } finally {
      release()
      process.exit(0)
    }
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  if (desktop) {
    process.stdin.on('end', stop)
    process.stdin.on('error', stop)
    process.stdin.resume()
    process.stdout.write(JSON.stringify({ url: endpoint.url, token: opts.token }) + '\n')
  } else {
    process.stdout.write(JSON.stringify({ url: endpoint.url, protocol: 2 }) + '\n')
    if (process.argv.includes('--exit-with-input')) {
      process.stdin.on('end', stop)
      process.stdin.resume()
    }
  }
}
void boot().catch(e => {
  const error =
    e instanceof Error && /^[\u4e00-\u9fff]/.test(e.message)
      ? e.message
      : '服务启动失败，请检查数据目录权限、证书和端口。'
  if (desktop) process.stdout.write(JSON.stringify({ error }) + '\n')
  else console.error(error)
  process.exit(1)
})
