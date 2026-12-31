import path from 'node:path'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { LocalError } from '../persistence/storage.ts'

// Windows DPAPI CurrentUser. Neither the key nor its ciphertext goes in arguments,
// environment variables, a shell command, the change history or a backup.
export function credential(
  operation: 'Protect' | 'Unprotect',
  value: string,
  binding: string,
): Promise<string> {
  if (!value) return Promise.resolve('')
  if (process.platform !== 'win32')
    throw new LocalError('密钥保存需要 Windows 用户加密。可以选无需密钥的本机服务。')
  const windows = process.env.SystemRoot || 'C:\\Windows'
  const file = path.join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const command = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$salt=[Convert]::FromBase64String([Console]::ReadLine())',
    '$data=[Convert]::FromBase64String([Console]::ReadLine())',
    '$out=[Security.Cryptography.ProtectedData]::' +
      operation +
      '($data,$salt,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Write([Convert]::ToBase64String($out))',
  ].join(';')
  const salt = createHash('sha256')
    .update('Decisphere/model/' + binding)
    .digest('base64')
  const input = operation === 'Protect' ? Buffer.from(value, 'utf8').toString('base64') : value
  return new Promise((resolve, reject) => {
    const fail = () =>
      reject(
        new LocalError(
          operation === 'Protect'
            ? 'Windows 用户加密不可用，未保存密钥。'
            : '模型密钥无法解密，请使用原 Windows 账户或重新添加连接。',
        ),
      )
    const env: Record<string, string> = {}
    for (const k of [
      'SystemRoot',
      'WINDIR',
      'TEMP',
      'TMP',
      'USERPROFILE',
      'APPDATA',
      'LOCALAPPDATA',
      'ProgramData',
      'COMSPEC',
    ])
      if (process.env[k]) env[k] = process.env[k]!
    const child = spawn(
      file,
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(command, 'utf16le').toString('base64'),
      ],
      {
        cwd: path.dirname(file),
        env,
        windowsHide: true,
        shell: false,
        timeout: 12000,
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    )
    let result = ''
    child.stdin.on('error', () => {})
    child.on('error', fail)
    child.stdout.setEncoding('ascii')
    child.stdout.on('data', (s: string) => {
      result += s
      if (result.length > 48000) child.kill()
    })
    child.on('close', code => {
      if (code !== 0 || !/^[A-Za-z0-9+/]+=*$/.test(result)) return fail()
      resolve(operation === 'Protect' ? result : Buffer.from(result, 'base64').toString('utf8'))
    })
    child.stdin.end(salt + '\n' + input + '\n', 'ascii')
  })
}
