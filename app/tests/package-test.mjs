import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const { folder, releases } = JSON.parse(fs.readFileSync('.work/release-info.json', 'utf8'))
const check = fs.mkdtempSync(path.join(os.tmpdir(), 'Decisphere QA 中文 '))
const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
const uncompress = [
  "$ErrorActionPreference='Stop'",
  'Add-Type -AssemblyName System.IO.Compression.FileSystem',
  '[IO.Compression.ZipFile]::ExtractToDirectory($env:PACK_INPUT,$env:PACK_OUTPUT,[Text.Encoding]::UTF8)',
].join(';')
const digest = filename => createHash('sha256').update(fs.readFileSync(filename)).digest('hex')
const root = process.env.DECISPHERE_RELEASE_FOLDER
  ? path.resolve(process.env.DECISPHERE_RELEASE_FOLDER)
  : folder
function verify(base) {
  const manifest = fs.readFileSync(path.join(base, '校验清单.sha256'), 'utf8').trim().split(/\r?\n/)
  const expected = new Set(
    manifest.map(entry => {
      const [expected, rel] = entry.split('  ')
      assert(!path.isAbsolute(rel) && !rel.split('/').includes('..'))
      assert.equal(digest(path.join(base, rel)), expected, rel)
      return rel
    }),
  )
  const present = fs
    .readdirSync(base, { recursive: true })
    .map(String)
    .filter(f => fs.statSync(path.join(base, f)).isFile() && f !== '校验清单.sha256')
    .map(f => f.split(path.sep).join('/'))
  assert.deepEqual(new Set(present), expected)
  console.log(path.basename(base) + ' · ' + expected.size + ' 个文件的内容与清单一致')
}
for (const { label, zip, hash } of releases) {
  const file = path.join(root, zip)
  assert.equal(digest(file), hash)
  assert.equal(fs.readFileSync(file + '.sha256', 'utf8').trim(), hash + '  ' + zip)
  execFileSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', uncompress], {
    env: { ...process.env, PACK_INPUT: file, PACK_OUTPUT: check },
    windowsHide: true,
  })
  const sub = path.join(check, label)
  verify(sub)
  const env = {
    ...process.env,
    BACKEND_EXE_DIR: path.join(sub, '程序'),
    DESKTOP_EXE: path.join(sub, '启动择境.exe'),
    DESKTOP_RUN: 'release',
  }
  const test = (...args) =>
    execFileSync(process.execPath, ['--no-warnings', ...args], {
      windowsHide: true,
      env,
      stdio: 'inherit',
      timeout: 165000,
    })
  const guide = path.join(sub, '自主指标与假设验证.md')
  if (label === '择境') {
    const chapter = fs.readFileSync(guide, 'utf8')
    assert.match(chapter, /认知探索 → 假设验证/)
    assert(!chapter.includes('](../src/'))
    assert(fs.readFileSync(path.join(sub, '使用说明.md'), 'utf8').includes('](自主指标与假设验证.md)'))
    verify(path.join(root, '择境'))
    test('tests/migration.mjs')
    test('tools/window-test.mjs')
    env.DESKTOP_EXE = path.join(sub, '体验万条案例.exe')
    env.DESKTOP_RUN = 'release-demo'
    test('tools/window-test.mjs')
  } else {
    assert.equal(fs.existsSync(guide), false)
    assert.equal(fs.existsSync(env.DESKTOP_EXE), false)
    assert(!fs.existsSync(path.join(sub, '体验万条案例.exe')))
    test('tests/server-launcher.mjs')
    test('tests/desktop-api.mjs', '--packaged')
    if (fs.existsSync(process.env.OPENSSL || 'C:/Program Files/Git/usr/bin/openssl.exe'))
      test('tests/secure-service.mjs')
    else console.warn('未指定 OpenSSL，仅跳过临时证书测试。')
  }
}
// Remove only the exact, disposable mkdtemp tree after all checks pass.
// Leave failed runs where they are for diagnosis.
const tempBase = fs.realpathSync(os.tmpdir())
const qa = fs.realpathSync(check)
assert.equal(path.dirname(qa), tempBase)
assert.match(path.basename(qa), /^Decisphere QA 中文 [A-Za-z0-9]{6}$/)
assert(!fs.lstatSync(check).isSymbolicLink())
assert.deepEqual(fs.readdirSync(qa).sort(), ['择境', '择境-独立后端'].sort())
fs.rmSync(qa, { recursive: true, force: false, maxRetries: 3 })
console.log('解压验收完成，已清理本次隔离目录。')
