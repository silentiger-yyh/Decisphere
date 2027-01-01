import fs from 'node:fs'
import path from 'node:path'
import { verifyProgramInput } from './privacy.ts'
import { spawnSync } from 'node:child_process'
import { createCanvas, loadImage } from '@napi-rs/canvas'

const output = '.work/stagev2/择境'
fs.mkdirSync(output, { recursive: true })
const dotnet = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319')
const libs = [
  'System',
  'System.Core',
  'System.Xaml',
  'System.Security',
  'System.Net.Http',
  'System.Web.Extensions',
  'System.Xml',
  'System.Drawing',
  'WPF/PresentationFramework',
  'WPF/PresentationCore',
  'WPF/WindowsBase',
]
const files = fs.readdirSync('desktop', { recursive: true })
for (const file of [
  'host/Host.cs',
  'desktop/mark.svg',
  'desktop/desktop.manifest',
  ...files.filter(f => /\.(?:xaml|cs)$/.test(f)).map(f => path.join('desktop', f)),
])
  verifyProgramInput(process.cwd(), file)
const image = await loadImage(fs.readFileSync('desktop/mark.svg'))
const sizes = [16, 24, 32, 48, 64, 128, 256]
const bytes = Buffer.alloc(6 + 16 * sizes.length)
bytes.writeUInt16LE(1, 2)
bytes.writeUInt16LE(sizes.length, 4)
let offset = bytes.length
const chunks = []
for (const [i, w] of sizes.entries()) {
  const cv = createCanvas(w, w)
  cv.getContext('2d').drawImage(image, 0, 0, w, w)
  const data = cv.toBuffer('image/png')
  const j = 6 + i * 16
  bytes[j] = bytes[j + 1] = w % 256
  bytes.writeUInt16LE(1, j + 4)
  bytes.writeUInt16LE(32, j + 6)
  bytes.writeUInt32LE(data.length, j + 8)
  bytes.writeUInt32LE(offset, j + 12)
  chunks.push(data)
  offset += data.length
}
fs.writeFileSync('.work/desktop.ico', Buffer.concat([bytes, ...chunks]))
const args = [
  '/nologo',
  '/target:winexe',
  '/platform:x64',
  '/optimize+',
  '/codepage:65001',
  '/utf8output',
  '/warn:4',
  '/warnaserror+',
  '/win32icon:.work/desktop.ico',
  '/win32manifest:desktop/desktop.manifest',
  '/out:' + output + '/启动择境.exe',
  ...libs.map(s => '/r:' + path.join(dotnet, s + '.dll')),
  ...files.filter(s => s.endsWith('.xaml')).map(s => '/resource:desktop/' + s + ',' + path.basename(s)),
  ...files.filter(s => s.endsWith('.cs')).map(s => path.join('desktop', s)),
]
const r = spawnSync(path.join(dotnet, 'csc.exe'), args, { windowsHide: true, encoding: 'utf8' })
if (r.stdout) console.log(r.stdout)
if (r.stderr) console.error(r.stderr)
if (r.status !== 0) process.exit(r.status || 1)
const host = spawnSync(
  path.join(dotnet, 'csc.exe'),
  [
    '/nologo',
    '/target:exe',
    '/platform:x64',
    '/optimize+',
    '/codepage:65001',
    '/utf8output',
    '/warn:4',
    '/warnaserror+',
    '/win32icon:.work/desktop.ico',
    '/out:' + output + '/启动后端.exe',
    path.resolve('host', 'Host.cs'),
  ],
  { windowsHide: true, encoding: 'utf8' },
)
if (host.stdout) console.log(host.stdout)
if (host.stderr) console.error(host.stderr)
if (host.status !== 0) process.exit(host.status || 1)

fs.copyFileSync(path.join(output, '启动择境.exe'), path.join(output, '体验万条案例.exe'))
