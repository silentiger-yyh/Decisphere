import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve, dirname } from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { requireDataDirectory } from '../src/backend/persistence/location.ts'

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('桌面启动需要 Windows x64。')
const exe = resolve('.work/stagev2/择境/启动择境.exe')
// Development never opens the regular desktop database by accident.
const legacy = resolve('.devdata/desktop-v2')
const previous = ['decisions.sqlite', 'desktop-connection.dpapi'].some(file =>
  existsSync(resolve(legacy, file)),
)
const data = resolve(
  process.env.DECISPHERE_DATA ||
    (previous ? legacy : resolve(process.env.LOCALAPPDATA || homedir(), 'Decisphere-Development')),
)
if (data === legacy)
  console.warn('沿用原开发库，不搬移文件。新建空间建议用 DECISPHERE_DATA 指定仓库外目录。')
requireDataDirectory(data)
mkdirSync(data, { recursive: true })
const app = spawn(exe, [], {
  stdio: 'inherit',
  cwd: dirname(exe),
  env: { ...process.env, DECISPHERE_DATA: data, NODE_OPTIONS: '', NODE_PATH: '', DECISPHERE_SMOKE: '' },
})
const [code] = await once(app, 'exit')
process.exitCode = code ?? 1
