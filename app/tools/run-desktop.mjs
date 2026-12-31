import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve, dirname } from 'node:path'
import { mkdirSync } from 'node:fs'

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('桌面启动需要 Windows x64。')
const exe = resolve('.work/stagev2/择境/启动择境.exe')
// Development never opens the regular desktop database by accident.
const data = resolve(process.env.DECISPHERE_DATA || '.devdata/desktop-v2')
mkdirSync(data, { recursive: true })
const app = spawn(exe, [], {
  stdio: 'inherit',
  cwd: dirname(exe),
  env: { ...process.env, DECISPHERE_DATA: data, NODE_OPTIONS: '', NODE_PATH: '', DECISPHERE_SMOKE: '' },
})
const [code] = await once(app, 'exit')
process.exitCode = code ?? 1
