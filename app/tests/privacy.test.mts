import { test } from 'node:test'
import assert from 'node:assert/strict'
import { symlinkSync, linkSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync, execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { requireDataDirectory } from '../src/backend/persistence/location.ts'
import {
  checkArtifact,
  checkBuildInput,
  digest,
  verifyExample,
  verifyProgramInput,
  verifyStage,
} from '../tools/privacy.ts'

test('隔离 · 在实际写入之前阻止仓库内的新库、Git 工作树和伪装的导出', t => {
  const temp = mkdtempSync(join(tmpdir(), 'decisphere-privacy-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const folder = join(temp, 'project')
  mkdirSync(folder)
  writeFileSync(join(folder, '.git'), 'gitdir: synthetic')
  assert.throws(() => requireDataDirectory(join(folder, 'a', 'b', 'new')), /Git/)
  assert.throws(() => requireDataDirectory(join(folder, 'app', '.devdata', 'desktop-v2')), /Git/)
  requireDataDirectory(join(temp, 'separate'))
  const alias = join(temp, 'alias')
  symlinkSync(folder, alias, 'junction')
  assert.throws(() => requireDataDirectory(join(alias, 'new')), /Git/)
  const other = join(temp, 'outside')
  mkdirSync(other)
  writeFileSync(join(folder, 'sample'), 'synthetic')
  linkSync(join(folder, 'sample'), join(other, 'decisions.sqlite'))
  assert.throws(() => requireDataDirectory(other), /链接/)
  for (const name of [
    'local.sqlite-wal',
    'folder/x.decisphere.old',
    'x.dpapi',
    '个人资料/story.md',
    'data.csv',
    'sub/.env.dev',
    'sub/.env',
    'archive.zip',
    'data.arrow',
  ])
    assert.ok(checkArtifact(name, Buffer.alloc(0)))
  assert.equal(checkArtifact('.env.example', Buffer.alloc(0)), '')
  assert.ok(checkArtifact('a.txt', Buffer.from('SQLite format 3\0')))
  assert.ok(checkArtifact('a.txt', Buffer.from([80, 75, 3, 4])))
  assert.equal(checkArtifact('app/src/core/model.ts', Buffer.from('export const a=1')), '')
  const stage = join(temp, 'stage')
  mkdirSync(stage)
  const sources = join(folder, 'src')
  mkdirSync(sources)
  const unit = join(sources, 'test.ts')
  writeFileSync(unit, 'export const v=2')
  verifyProgramInput(folder, 'src/test.ts')
  assert.throws(() => verifyProgramInput(folder, 'src/extra.json'), /非源码/)
  assert.throws(() => verifyProgramInput(folder, '../temp.ts'), /非源码/)
  writeFileSync(unit, 'SQLite format 3\0')
  assert.throws(() => verifyProgramInput(folder, 'src/test.ts'), /受保护/)
  assert.throws(() => checkBuildInput('程序/service.cjs', unit), /本地资料/)
  writeFileSync(join(other, 'test.ts'), 'export const v=1')
  symlinkSync(other, join(sources, 'alias'), 'junction')
  assert.throws(() => verifyProgramInput(folder, 'src/alias/test.ts'), /链接/)
  const entry = join(stage, 'service.cjs')
  writeFileSync(entry, 'synthetic')
  const expected = { 'service.cjs': digest(entry) }
  verifyStage(stage, expected)
  const runtime = '程序/bge-small-zh-v1.5/model_quantized.onnx'
  assert.ok(checkArtifact(runtime, Buffer.alloc(0)))
  assert.throws(() => checkBuildInput(runtime, entry), /核准/)
  assert.throws(() => checkBuildInput('其他/model_quantized.onnx', entry), /本地资料/)
  const clone = join(temp, 'link')
  linkSync(entry, clone)
  assert.throws(() => verifyStage(stage, expected), /链接/)
  rmSync(clone)
  assert.throws(() => verifyExample(entry), /虚构/)
  writeFileSync(entry, 'changed')
  assert.throws(() => verifyStage(stage, expected), /不符/)
  writeFileSync(entry, 'synthetic')
  writeFileSync(join(stage, 'stale.json'), '{}')
  assert.throws(() => verifyStage(stage, expected), /未登记/)
})

test('本地预检只读 Git 暂存内容，长文本尾部的密钥标记也拦截，输出不带内容', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'decisphere-index-test-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { ...process.env }
  for (const k of Object.keys(env)) if (k.startsWith('GIT_')) delete env[k]
  const run = (...args: string[]) => execFileSync('git', args, { cwd, env, windowsHide: true })
  run('init', '--quiet')
  const path = join(cwd, 'example.txt')
  const check = (...args: string[]) =>
    spawnSync(process.execPath, [resolve('tools/check-git.mjs'), ...args], {
      cwd,
      env,
      encoding: 'utf8',
      windowsHide: true,
    })
  writeFileSync(path, 'synthetic text')
  run('add', '--', 'example.txt')
  const prefix = 'demo'.repeat(20000)
  writeFileSync(path, prefix + '-----BEGIN ' + 'PRIVATE KEY-----' + 'marker-private-synthetic')
  assert.equal(check().status, 0)
  const entries = run('ls-files', '--stage')
  const work = check('--working')
  assert.equal(work.status, 1)
  assert(!work.stderr.includes('marker-private-synthetic'))
  assert.deepEqual(run('ls-files', '--stage'), entries)
  writeFileSync(path, 'synthetic text')
  const disguised = join(cwd, 'innocent.md')
  writeFileSync(disguised, Buffer.from('SQLite format 3\0'))
  assert.match(check('--working').stderr, /SQLite/)
  rmSync(disguised)
  assert.equal(check('--working').status, 0)
  writeFileSync(path, prefix + '-----BEGIN ' + 'PRIVATE KEY-----' + 'marker-private-synthetic')
  run('add', '--', 'example.txt')
  writeFileSync(path, 'unrelated working copy')
  const r = check()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /密钥/)
  assert(!r.stderr.includes('marker-private-synthetic'))
  // Build a disposable history without touching a real branch, user identity
  // or remote. Even if the tip is clean the whole proposed range must fail.
  writeFileSync(disguised, Buffer.from('SQLite format 3\0'))
  run('add', '--', 'innocent.md')
  const treeWithMarker = run('write-tree').toString().trim()
  rmSync(disguised)
  run('add', '--', 'innocent.md')
  run('add', '--', 'example.txt')
  const cleanTree = run('write-tree').toString().trim()
  const revision = (tree: string, parent?: string) =>
    run(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=synthetic@example.invalid',
      '-c',
      'commit.gpgSign=false',
      'commit-tree',
      tree,
      '-m',
      'Synthetic privacy check',
      ...(parent ? ['-p', parent] : []),
    )
      .toString()
      .trim()
  const base = revision(cleanTree)
  const unsafe = revision(treeWithMarker, base)
  const tip = revision(cleanTree, unsafe)
  assert.equal(check(unsafe + '..' + tip).status, 0)
  const history = check(base + '..' + tip)
  assert.equal(history.status, 1)
  assert.match(history.stderr, /密钥/)
  assert.match(history.stderr, /SQLite/)
  assert(!history.stderr.includes('marker-private-synthetic'))

  // Simulate a staged link even on Windows without creating a real symlink.
  const oid = run('rev-parse', ':example.txt').toString().trim()
  run('update-index', '--add', '--cacheinfo', '120000,' + oid + ',alias.md')
  const linked = check()
  assert.equal(linked.status, 1)
  assert.match(linked.stderr, /链接/)
  assert(!linked.stderr.includes('alias.md'))
})
