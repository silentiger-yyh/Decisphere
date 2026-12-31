import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { LocalError } from '../persistence/storage.ts'
import type { ModelRequest, ModelResult } from './codex.ts'
import type { CliSpec, Spec } from '../../core/connections.ts'
import { flags } from '../../core/connections.ts'
import { outputContract, decode, unpack, abortReason, limit, timeoutMs } from './model-io.ts'

type CLI = Spec & CliSpec
const script = /\.[cm]?js$/i
const presets = {
  dsh: { names: ['dsh'], scope: '@deepseek-ai', pkg: 'dsh', main: ['lib/bin.js'] },
  workbuddy: {
    names: ['codebuddy', 'cbc', 'codebuddy-code'],
    scope: '@tencent-ai',
    pkg: 'codebuddy-code',
    main: ['bin/codebuddy'],
  },
  'qwen-code': { names: ['qwen'], scope: '@qwen-code', pkg: 'qwen-code', main: ['cli-entry.js', 'cli.js'] },
}
function localFile(file: string) {
  if (!path.isAbsolute(file) || /^[/\\]{2}/.test(file) || /[\x00-\x1f"]/u.test(file)) return false
  if (process.platform === 'win32' && !/^[A-Z]:[\\/][^:]+$/i.test(file)) return false
  try {
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}
function npmEntry(kind: keyof typeof presets, folder: string) {
  const kit = presets[kind]
  for (const main of kit.main) {
    const entry = path.join(folder, 'node_modules', kit.scope, kit.pkg, main)
    if (localFile(entry)) return entry
  }
  return ''
}
export function detectCLI(kind: keyof typeof presets) {
  const kit = presets[kind]
  const home = os.homedir()
  const paths = new Set([
    ...(process.env.PATH || '').split(path.delimiter),
    ...(process.env.APPDATA ? [path.join(process.env.APPDATA, 'npm')] : []),
    path.join(home, '.local', 'bin'),
    path.join(home, '.codebuddy', 'bin'),
    path.join(home, '.qwen', 'bin'),
  ])
  for (const folder of paths) {
    if (!path.isAbsolute(folder) || /^[/\\]{2}/.test(folder)) continue
    for (const bin of kit.names) {
      const exe = path.join(folder, bin + (process.platform === 'win32' ? '.exe' : ''))
      if (localFile(exe)) return exe
    }
    const entry = npmEntry(kind, folder)
    if (entry) return entry
  }
  return ''
}
export function resolveCLI(spec: CLI) {
  let file = spec.path.trim().replace(/^"([^"]+)"$/, '$1')
  const issue = '模型程序未找到。请填写本机已安装的 CLI 绝对路径。'
  if (spec.kind !== 'cli') {
    const kit = presets[spec.kind]
    if (!file || kit.names.includes(file.toLowerCase())) file = detectCLI(spec.kind)
    if (
      /\.(cmd|ps1|bat)$/i.test(file) &&
      kit.names.includes(path.parse(file).name.toLowerCase()) &&
      localFile(file)
    )
      file = npmEntry(spec.kind, path.dirname(file))
  }
  if (!localFile(file)) throw new LocalError(issue)
  file = fs.realpathSync.native(file)
  if (!localFile(file)) throw new LocalError(issue)
  const exe = path
    .basename(file)
    .toLowerCase()
    .replace(/\.exe$/, '')
  const buddy = spec.kind === 'workbuddy' && /[\\/]bin[\\/]codebuddy$/i.test(file)
  const native = process.platform === 'win32' ? /\.exe$/i.test(file) : !path.extname(file)
  if (!native && !buddy && !script.test(file))
    throw new LocalError('模型程序需为 .exe 或 Node.js 入口文件。不能直接执行 shell、批处理或快捷方式。')
  if (
    native &&
    /^(?:cmd|command|powershell(?:_ise)?|pwsh|wscript|cscript|mshta|regsvr32|rundll32|bash|sh|zsh|fish|wsl|node|python\d*|perl|ruby|msiexec|explorer|conhost|wt)$/.test(
      exe,
    )
  )
    throw new LocalError('模型路径请直接指向受信任的 CLI 程序或脚本入口，不能使用命令解释器。')
  if (native && spec.kind !== 'cli' && !presets[spec.kind].names.includes(exe))
    throw new LocalError('模型预设与程序名称不匹配。其他可执行文件请用「通用 CLI」。')
  return file
}
// Seal the chosen entry point. A replacement on PATH or an update must not
// silently inherit consent for a different executable.
export async function signature(file: string) {
  const hash = createHash('sha256')
  try {
    for await (const c of fs.createReadStream(file)) hash.update(c)
    return hash.digest('hex')
  } catch {
    throw new LocalError('模型程序不可读，请确认路径和文件权限。')
  }
}
export function dshPatch(model: string) {
  return (
    [
      '- id: tool-registry-ptc',
      '  disabled: true',
      '- id: tool-registry-native',
      '  disabled: false',
      '  config:',
      '    allow: []',
      '- id: session-title-llm',
      '  disabled: true',
      '- id: agent-default-model',
      '  config:',
      '    provider: deepseek-official',
      '    model: ' + JSON.stringify(model || 'deepseek-flash'),
      '- id: llm-deepseek',
      '  config:',
      '    thinking: disabled',
      '    retryPolicy:',
      '      mode: normal',
      '      maxRetries: 0',
    ].join('\n') + '\n'
  )
}
function environment() {
  const env: Record<string, string> = {}
  for (const k of [
    'SystemRoot',
    'WINDIR',
    'COMSPEC',
    'SystemDrive',
    'USERPROFILE',
    'USERNAME',
    'APPDATA',
    'LOCALAPPDATA',
    'HOME',
    'HOMEDRIVE',
    'HOMEPATH',
    'TEMP',
    'TMP',
    'PATH',
    'PATHEXT',
    'ProgramFiles',
    'ProgramData',
    'LANG',
    'LC_ALL',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
  ]) {
    if (process.env[k]) env[k] = process.env[k]!
  }
  env.NO_COLOR = '1'
  env.DISABLE_AUTOUPDATER = '1'
  env.CODEBUDDY_DISABLE_NONESSENTIAL_TRAFFIC = '1'
  return env
}
function failure(detail: string) {
  if (
    /login|unauthorized|authentication|api.key|not signed|401|sign in|credentials|登录|鉴权/i.test(detail)
  )
    return '模型 CLI 未授权。请先在终端完成此 CLI 的登录和模型配置。'
  if (/quota|429|rate limit|余额|限流/i.test(detail)) return '模型 CLI 额度受限，请检查账户后重试。'
  if (/unknown option|unexpected argument|unknown argument|unrecognized|invalid option/i.test(detail))
    return '模型 CLI 不支持当前参数，请更新 CLI 或核对命令行选项。'
  return '模型 CLI 运行失败。请检查独立登录、版本和非交互参数。'
}
export async function callCLI(spec: CLI, seal: string, req: ModelRequest, key = ''): Promise<ModelResult> {
  const file = resolveCLI(spec)
  if (file !== spec.path || (await signature(file)) !== seal)
    throw new LocalError('模型 CLI 入口已变动。请核实程序后重新添加连接。')
  const node = script.test(file) || (spec.kind === 'workbuddy' && /[\\/]bin[\\/]codebuddy$/i.test(file))
  const args = [...(node ? [file] : []), ...flags(spec)]
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(timeoutMs)])
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'Decisphere-cli-'))
  try {
    const env = environment()
    if (spec.kind === 'dsh') {
      if (!key) throw new LocalError('模型 dsh 无可用密钥。请重新添加连接。')
      env.DSH_HOME = path.join(dir, 'home')
      env.DSH_TELEMETRY_DISABLED = '1'
      env.DSH_PERMISSION_MODE = 'read-only'
      env.DEEPSEEK_BASE_URL = 'https://api.deepseek.com/anthropic'
      env.DEEPSEEK_API_KEY = key
      await fs.promises.writeFile(path.join(dir, 'reader.yml'), dshPatch(spec.model), {
        encoding: 'utf8',
        flag: 'wx',
      })
    }
    if (signal.aborted) throw abortReason(signal)
    return await new Promise<ModelResult>((resolve, reject) => {
      const child = spawn(node ? process.execPath : file, args, {
        cwd: dir,
        windowsHide: true,
        env,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      let size = 0,
        stderr = '',
        stdout = '',
        ended = false
      const finish = (issue?: Error) => {
        if (ended) return
        ended = true
        signal.removeEventListener('abort', cancel)
        if (issue) {
          if (child.exitCode === null) child.kill()
          child.stdout.destroy()
          child.stderr.destroy()
          child.stdin.destroy()
          reject(issue)
          return
        }
        try {
          if (key && stdout.includes(key))
            throw new LocalError('模型程序意外返回了密钥，结果已丢弃。请更换密钥。')
          const value = decode(stdout)
          resolve(unpack(value, spec))
        } catch (e) {
          reject(e)
        }
      }
      const cancel = () => finish(abortReason(signal))
      signal.addEventListener('abort', cancel, { once: true })
      child.on('error', () => finish(new LocalError('模型 CLI 启动失败。请检查本机程序。')))
      child.stdin.on('error', () => {})
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (c: string) => {
        size += Buffer.byteLength(c)
        if (size > limit) return finish(new LocalError('模型 CLI 输出过大，请拆分资料或关闭调试日志。'))
        stdout += c
      })
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (c: string) => {
        stderr = (stderr + c).slice(-5000)
      })
      child.once('close', code =>
        finish(
          code !== 0 || !stdout.trim()
            ? new LocalError(failure(stderr + ' ' + stdout.slice(0, 800)))
            : undefined,
        ),
      )
      if (signal.aborted) return cancel()
      child.stdin.end(outputContract(req) + '\n\n' + req.input, 'utf8')
    })
  } finally {
    // The dsh profile and transient conversation logs are confined to this
    // unique directory. Never clean up a user-specified working directory.
    const owned =
      path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir()) &&
      /^Decisphere-cli-[A-Za-z0-9]{6}$/.test(path.basename(dir))
    if (spec.kind === 'dsh' && owned) {
      await fs.promises
        .rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 130 })
        .catch(() => {
          throw new LocalError(
            '模型运行结束，但 dsh 临时文件清理失败。请检查 Windows 临时目录下的 Decisphere-cli 文件夹。',
          )
        })
    } else await fs.promises.rmdir(dir).catch(() => {})
  }
}
