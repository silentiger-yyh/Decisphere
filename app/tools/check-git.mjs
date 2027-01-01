// Default to Git objects. --working also reviews non-ignored changed files in place.
// Never stage files, create Git objects, log contents or follow filesystem links.
import { execFileSync, spawn } from 'node:child_process'
import { createReadStream, lstatSync } from 'node:fs'
import { checkArtifact } from './privacy.ts'

const git = (...args) => execFileSync('git', args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
const list = (...args) =>
  git(...args)
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
const [mode, ...extra] = process.argv.slice(2)
const working = mode === '--working'
const range = working ? undefined : mode
if (extra.length || (range && !/^[A-Za-z0-9_][\w./~-]*\.\.[A-Za-z0-9_][\w./~-]*$/.test(range)))
  throw Error('用法 pnpm privacy [--working 或 origin/main..HEAD]')
process.chdir(git('rev-parse', '--show-toplevel').toString().trim())
async function inspectBlob(oid, size, name) {
  const proc = spawn('git', ['cat-file', 'blob', oid], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  })
  const done = new Promise((resolve, reject) => {
    proc.once('close', resolve)
    proc.once('error', reject)
  })
  const report = await inspectStream(proc.stdout, size, name)
  if ((await done) !== 0) throw Error('无法读取 Git 对象。')
  return report
}
async function inspectStream(stream, size, name) {
  let total = 0,
    head = Buffer.alloc(0),
    binary = false,
    key = false,
    tail = ''
  for await (const buf of stream) {
    total += buf.length
    if (head.length < 8192) head = Buffer.concat([head, buf.subarray(0, 8192 - head.length)])
    if (buf.includes(0)) binary = true
    const part = tail + buf.toString('latin1')
    if (/-----BEGIN (?:RSA |OPENSSH |EC |ENCRYPTED )?PRIVATE KEY-----/.test(part)) key = true
    tail = part.slice(-100)
  }
  if (total !== size) throw Error('输入内容已变化，请重新检查。')
  return {
    issue: checkArtifact(name, head) || (key ? '密钥文件头' : ''),
    binary,
    lfs: head.toString('utf8', 0, 90).startsWith('version https://git-lfs'),
  }
}
let blocked = 0,
  manual = 0,
  checked = 0
function report(name, { issue, binary, lfs }) {
  checked++
  if (issue) {
    blocked++
    console.error('拦截第 ' + checked + ' 项 · ' + issue)
  } else if (binary || lfs || /\.(pdf|zip|json|png|jpg|jpeg|webp)$/i.test(name)) manual++
}
async function inspectWorking(name) {
  const issue = checkArtifact(name, Buffer.alloc(0))
  if (issue) return { issue }
  let path = ''
  for (const part of name.split('/')) {
    path = path ? path + '/' + part : part
    const stat = lstatSync(path)
    if (stat.isSymbolicLink() || (path === name && (!stat.isFile() || stat.nlink !== 1)))
      return { issue: '链接或未确认的文件类型' }
    if (path === name) return inspectStream(createReadStream(name), stat.size, name)
  }
  throw Error('未能检查文件。')
}
const seen = new Set()
const objects = range ? git('rev-list', range, '--').toString().trim().split('\n').filter(Boolean) : ['']
for (const id of objects) {
  const opts = ['--raw', '--no-abbrev', '--no-renames', '--diff-filter=ACMTU', '-z']
  const parts = id
    ? list('diff-tree', '--root', '-r', '-m', '--no-commit-id', ...opts, id, '--')
    : list('diff', '--cached', ...opts, '--')
  if (parts.length % 2) throw Error('无法检查 Git 差异')
  for (let i = 0; i < parts.length; i += 2) {
    const [, mode, , oid] = parts[i].split(' ')
    const name = parts[i + 1]
    // An index symlink stores only its target name. A gitlink points at a
    // different repository. Neither is a verified regular program file.
    if (mode !== '100644' && mode !== '100755') {
      report(name, { issue: 'Git 链接、冲突或无法核对的文件类型' })
      continue
    }
    if (seen.has(oid + ':' + name)) continue
    seen.add(oid + ':' + name)
    const size = Number(git('cat-file', '-s', oid))
    report(name, await inspectBlob(oid, size, name))
  }
}
if (working) {
  const paths = new Set([
    ...list('diff', '--name-only', '--no-renames', '--diff-filter=ACMT', '-z', '--'),
    ...list('ls-files', '--others', '--exclude-standard', '-z'),
  ])
  for (const name of paths) {
    try {
      report(name, await inspectWorking(name))
    } catch {
      report(name, { issue: '工作区输入无法完整核对' })
    }
  }
}
const ignored = list('ls-files', '-ci', '--exclude-standard', '-z').length
console.log(
  '已查 ' +
    checked +
    ' 项，拦截 ' +
    blocked +
    ' 项，被忽略却仍受跟踪 ' +
    ignored +
    ' 项，附件或结构化内容 ' +
    manual +
    ' 项。仍须人工审查所有差异及 LFS 原件。',
)
if (blocked || ignored) process.exitCode = 1
