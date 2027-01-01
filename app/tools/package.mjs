import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { verifyExample, verifyStage } from './privacy.ts'

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('只能在 Windows x64 构建。')
const source = path.resolve('.work/stagev2/择境')
const built = JSON.parse(fs.readFileSync(path.join(source, '../manifest.json'), 'utf8'))
verifyStage(source, built)
verifyExample(path.join(source, '程序/corpus.json'))
const folder = fs.mkdtempSync(path.resolve('.work/release-'))
const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
const compress = [
  "$ErrorActionPreference='Stop'",
  'Add-Type -AssemblyName System.IO.Compression.FileSystem',
  '[IO.Compression.ZipFile]::CreateFromDirectory($env:PACK_INPUT,$env:PACK_OUTPUT,[IO.Compression.CompressionLevel]::Optimal,$true,[Text.Encoding]::UTF8)',
].join(';')
const digest = filename => createHash('sha256').update(fs.readFileSync(filename)).digest('hex')
const files = fs
  .readdirSync(source, { recursive: true })
  .filter(f => fs.lstatSync(path.join(source, f)).isFile())
const desktopOnly = [
  '启动择境.exe',
  '体验万条案例.exe',
  '使用说明.md',
  '全库关联研究.md',
  '自主指标与假设验证.md',
  '关联发现.png',
]
const whitelist = new Set([...desktopOnly, '启动后端.exe', '独立服务.md'])
const baseFiles = new Set([
  'node.exe',
  'service.cjs',
  'service.cjs.LEGAL.txt',
  'Node-LICENSE.txt',
  '第三方许可.txt',
  'corpus.json',
])
for (const rel of files) {
  const parts = rel.split(path.sep)
  assert(
    parts[0] === '程序'
      ? parts.length === 2
        ? baseFiles.has(parts[1])
        : ['node_modules', 'ocr', 'bge-small-zh-v1.5'].includes(parts[1])
      : parts.length === 1 && whitelist.has(rel),
    '不应发布的文件 ' + rel,
  )
  assert(
    !/\.sqlite|\.lock$|\.dpapi$|\.decisphere$|\.env|\.log$|\.pem$|\.key$|\.bak$|\.pfx$|\.html?$|\.ps1$/i.test(
      rel,
    ),
    rel,
  )
}
for (const required of whitelist) assert(files.includes(required), required + ' 未就绪')
for (const required of baseFiles) assert(files.includes(path.join('程序', required)), required + ' 未就绪')
const releases = []
for (const label of ['择境', '择境-独立后端']) {
  const tree = path.join(folder, label)
  const entries = []
  for (const file of files) {
    if (label !== '择境' && desktopOnly.includes(file)) continue
    const copy = path.join(tree, file)
    fs.mkdirSync(path.dirname(copy), { recursive: true })
    fs.copyFileSync(path.join(source, file), copy)
    const rel = file.split(path.sep).join('/')
    assert.equal(digest(copy), built[rel], '打包时文件发生变化。')
    entries.push(built[rel] + '  ' + rel)
  }
  fs.writeFileSync(path.join(tree, '校验清单.sha256'), entries.sort().join('\n') + '\n')
  const zip = label + '-Windows-x64.zip'
  const artifact = path.join(folder, zip)
  execFileSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', compress], {
    env: { ...process.env, PACK_INPUT: tree, PACK_OUTPUT: artifact },
    windowsHide: true,
  })
  const hash = digest(artifact)
  fs.writeFileSync(artifact + '.sha256', hash + '  ' + zip + '\n')
  releases.push({ label, zip, hash })
  console.log(zip, hash, Math.round(fs.statSync(artifact).size / 1048576) + ' MiB')
}
fs.writeFileSync('.work/release-info.json', JSON.stringify({ folder, releases }, null, 2))
console.log(folder)
