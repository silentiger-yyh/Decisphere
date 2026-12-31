import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync } from 'fflate'
const version = '24.24.0'
const digest = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
const bins = {
  'node.exe': '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e',
  LICENSE: '64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6',
}
const trusted = () =>
  Object.entries(bins).every(
    ([file, expected]) =>
      fs.existsSync('.work/' + file) &&
      createHash('sha256')
        .update(fs.readFileSync('.work/' + file))
        .digest('hex') === expected,
  )
const local = '.work'
fs.mkdirSync(local, { recursive: true })
if (!trusted()) {
  const res = await fetch('https://nodejs.org/dist/v' + version + '/node-v' + version + '-win-x64.zip')
  if (!res.ok) throw Error('无法读取 Node.js Windows 运行时')
  const data = Buffer.from(await res.arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== digest) throw Error('运行时校验不匹配')
  const files = unzipSync(data, {
    filter: f => /\/(node.exe|LICENSE)$/.test(f.name) && f.name.split('/').length === 2,
  })
  for (const [name, body] of Object.entries(files))
    fs.writeFileSync(path.join(local, path.basename(name)), body)
  if (!trusted()) throw Error('运行时文件不匹配')
}
