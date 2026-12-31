import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { ProviderStatus } from '../../core/connections.ts'

const exec = promisify(execFile)
export type { ProviderStatus }
export type ModelRequest = {
  purpose?: 'synthesis'
  input: string
  schema: Record<string, unknown>
  signal: AbortSignal
  expectedMode?: string
}
export type ModelResult = { body: unknown; usage: { input: number; output: number }; model: string }
export interface Provider {
  status(fresh?: boolean): Promise<ProviderStatus>
  infer(req: ModelRequest): Promise<ModelResult>
}
const emptyUsage = () => ({ input: 0, output: 0 })
function childEnv() {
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
    'CODEX_HOME',
    'LANG',
    'LC_ALL',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
  ]) {
    if (process.env[k]) env[k] = process.env[k]!
  }
  return env
}
const options = () => ({
  windowsHide: true,
  timeout: 15000,
  maxBuffer: 120000,
  cwd: os.tmpdir(),
  env: childEnv(),
})
async function locate() {
  // Use only an installed CLI. Never inspect the contents of user credential files.
  const valid = (p?: string) => !!p && path.isAbsolute(p) && fs.existsSync(p) && fs.statSync(p).isFile()
  if (
    valid(process.env.CODEX_APP_RUNTIME_CLI_PATH) &&
    /^codex(\.exe)?$/i.test(path.basename(process.env.CODEX_APP_RUNTIME_CLI_PATH!))
  )
    return process.env.CODEX_APP_RUNTIME_CLI_PATH!
  if (process.platform === 'win32') {
    try {
      const shell = path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      )
      const app = await exec(
        shell,
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation',
        ],
        options(),
      )
      const candidate = path.join(app.stdout.trim(), 'app', 'resources', 'codex.exe')
      if (valid(candidate)) return candidate
    } catch {}
  }
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    const candidate = path.join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
    if (valid(candidate)) return candidate
  }
  return ''
}
function trouble(s: string) {
  if (/rate limit|quota|limit reached|usage limit|429|exceeded your current|capacity|billing/i.test(s))
    return '模型用量暂时受限，请稍后在 AI 研判中重试。'
  if (/not logged|login required|authentication|refresh token|unauthorized|sign in|401/i.test(s))
    return 'Codex 登录已失效，请在 Codex 中重新登录。'
  if (/not supported|not found|unknown feature|unexpected argument|unsupported|invalid schema/i.test(s))
    return '当前 Codex 版本或模型不支持所需的结构化理解，请更新 Codex 后重试。'
  if (/timed out|timeout|dns|disconnected|network|connect/i.test(s))
    return '模型连接中断或超时，资料已保留，可稍后重试。'
  return '未能取得有效的结构化理解结果。请检查 Codex 状态后重试。'
}
export class CodexProvider implements Provider {
  constructor(privateTrace?: (phase: string) => void) {
    this.diagnostics = privateTrace
  }
  private diagnostics?: (phase: string) => void
  private exe = ''
  private cached?: { when: number; value: Promise<ProviderStatus> }
  async status(fresh = false) {
    if (fresh || !this.cached || Date.now() - this.cached.when > 90000)
      this.cached = { when: Date.now(), value: this.check() }
    return this.cached.value
  }
  private async check(): Promise<ProviderStatus> {
    this.exe = await locate()
    let version = ''
    try {
      if (this.exe) {
        version = (await exec(this.exe, ['--version'], options())).stdout.trim().slice(0, 75)
        const help = (await exec(this.exe, ['exec', '--help'], options())).stdout
        if (
          !['--ephemeral', '--ignore-user-config', '--no-subagents', '--output-schema'].every(k =>
            help.includes(k),
          )
        )
          return {
            ready: false,
            mode: 'unsupported',
            message: '本机 Codex 版本较旧，请更新后重新检查。',
            version,
          }
        try {
          const info = await exec(this.exe, ['login', 'status'], options())
          const login = info.stdout + ' ' + info.stderr
          if (/logged in using chatgpt/i.test(login))
            return { ready: true, mode: 'chatgpt', message: '已识别本机 ChatGPT 登录', version }
          if (/logged in.*api key/i.test(login))
            return { ready: true, mode: 'api', message: 'Codex 使用 API 密钥，调用可能按量计费', version }
        } catch {}
        return {
          ready: false,
          mode: 'signed-out',
          message: '请在本机 Codex 中登录 ChatGPT，再重新检查。',
          version,
        }
      }
    } catch {}
    return {
      ready: false,
      mode: 'missing',
      message: '未找到可运行的 Codex。请安装或打开本机 Codex 并登录。',
      version,
    }
  }
  async infer({ input, schema, signal, expectedMode }: ModelRequest): Promise<ModelResult> {
    const status = await this.status()
    if (!status.ready) throw Error(status.message)
    if (expectedMode && expectedMode !== status.mode)
      throw Error('Codex 登录方式已切换，请重新核对用量设置。')
    signal.throwIfAborted()
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'Decisphere-reader-'))
    const file = path.join(dir, 'contract.json')
    try {
      await fs.promises.writeFile(file, JSON.stringify(schema), 'utf8')
      const args = [
        '-a',
        'never',
        'exec',
        '--ephemeral',
        '--ignore-user-config',
        '--no-subagents',
        '--no-read-memories',
        '--sandbox',
        'read-only',
        '--skip-git-repo-check',
        '--web-search',
        'disabled',
        '--effort',
        'low',
        ...[
          'shell_tool',
          'unified_exec',
          'apps',
          'plugins',
          'hooks',
          'computer_use',
          'image_generation',
        ].flatMap(x => ['--disable', x]),
        '-c',
        'model_provider="decisphere_openai"',
        '-c',
        'model_providers.decisphere_openai.name="OpenAI"',
        '-c',
        'model_providers.decisphere_openai.requires_openai_auth=true',
        '-c',
        'model_providers.decisphere_openai.supports_websockets=false',
        '--output-schema',
        file,
        '--color',
        'never',
        '--json',
        '-',
      ]
      return await new Promise<ModelResult>((resolve, reject) => {
        const child = spawn(this.exe, args, {
          cwd: dir,
          windowsHide: true,
          env: childEnv(),
          shell: false,
          stdio: ['pipe', 'pipe', 'pipe'],
        })
        let pending = '',
          err = '',
          answer = '',
          issue = '',
          size = 0
        const usage = emptyUsage()
        const stop = () => {
          if (!child.killed) child.kill()
        }
        const cancel = () => {
          issue = '本次理解已取消'
          stop()
        }
        const timeout = setTimeout(() => {
          issue = '模型响应超时，原文已保留，请重试。'
          stop()
        }, 210000)
        const done = () => {
          clearTimeout(timeout)
          signal.removeEventListener('abort', cancel)
        }
        signal.addEventListener('abort', cancel, { once: true })
        if (signal.aborted) cancel()
        child.on('error', () => {
          done()
          reject(Error('本机 Codex 启动失败，请重新检查连接。'))
        })
        child.stdin.on('error', () => {})
        child.stderr.setEncoding('utf8')
        child.stderr.on('data', (c: string) => {
          err = (err + c).slice(-4000)
        })
        const handle = (line: string) => {
          if (!line) return
          let event: any
          try {
            event = JSON.parse(line)
          } catch {
            return
          }
          this.diagnostics?.(
            event.type +
              (event.type === 'error' || event.type === 'turn.failed'
                ? ' · ' +
                  String(event.message || event.error?.message || '')
                    .replace(/https?:[^ ]+/g, '[service]')
                    .slice(0, 220)
                : ''),
          )
          const item = event.item
          if (event.type === 'turn.completed') {
            usage.input = Number(event.usage?.input_tokens) || 0
            usage.output = Number(event.usage?.output_tokens) || 0
          }
          if (
            event.type === 'item.completed' &&
            item?.type === 'agent_message' &&
            typeof item.text === 'string'
          )
            answer = item.text
          if (
            [
              'command_execution',
              'file_change',
              'mcp_tool_call',
              'web_search',
              'collab_tool_call',
            ].includes(item?.type)
          ) {
            issue = '模型尝试了理解范围以外的操作，本次结果已丢弃。'
            stop()
          }
          if (event.type === 'error' || event.type === 'turn.failed')
            err = (err + ' ' + String(event.message || event.error?.message || '')).slice(-4000)
        }
        child.stdout.setEncoding('utf8')
        child.stdout.on('data', (chunk: string) => {
          size += chunk.length
          if (size > 3000000) {
            issue = '模型结果过大，请分批处理。'
            stop()
            return
          }
          const lines = (pending + chunk).split(/\r?\n/)
          pending = lines.pop() || ''
          for (const line of lines) handle(line)
        })
        child.once('close', code => {
          done()
          handle(pending)
          if (issue) return reject(Error(issue))
          if (code || !answer) {
            this.diagnostics?.('exit ' + code + ' ' + trouble(err))
            return reject(Error(trouble(err)))
          }
          try {
            resolve({
              body: JSON.parse(answer),
              usage,
              model: 'Codex · ' + (status.mode === 'api' ? 'API' : 'ChatGPT'),
            })
          } catch {
            reject(Error('模型未返回可解析的内容，原文已保留。'))
          }
        })
        child.stdin.end(input, 'utf8')
      })
    } finally {
      await fs.promises.unlink(file).catch(() => {})
      await fs.promises.rmdir(dir).catch(() => {})
    }
  }
}
