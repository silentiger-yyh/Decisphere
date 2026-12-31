export type CustomMode = `conn_${string}`
export type ConsentMode = 'chatgpt' | 'api' | CustomMode
export type ConnectionId = 'codex' | CustomMode
export const apiKinds = ['deepseek', 'qwen', 'compatible', 'ollama'] as const
export const cliKinds = ['workbuddy', 'qwen-code', 'dsh', 'cli'] as const
export type ApiKind = (typeof apiKinds)[number]
export type CliKind = (typeof cliKinds)[number]
export type Kind = ApiKind | CliKind
export type OutputFormat = 'json_object' | 'json_schema' | 'prompt'
export const isCLI = (k: Kind): k is CliKind => (cliKinds as readonly string[]).includes(k)
export const isConnection = (v: unknown): v is CustomMode =>
  typeof v === 'string' && /^conn_[a-f0-9]{20}$/.test(v)
export const labels: Record<Kind, string> = {
  deepseek: 'DeepSeek',
  qwen: '通义千问',
  compatible: '通用 API',
  ollama: 'Ollama',
  workbuddy: 'WorkBuddy',
  'qwen-code': 'Qwen Code',
  dsh: 'DeepSeek · dsh',
  cli: '通用 CLI',
}
export type ApiSpec = { kind: ApiKind; base: string; format: OutputFormat; noThinking: boolean }
export type CliSpec = { kind: CliKind; path: string; args: string[] }
export type Spec = { name: string; model: string } & (ApiSpec | CliSpec)
export type Connection = { id: CustomMode; spec: Spec; hasKey: boolean; usedBy: string[]; testedAt: number }
export type ConnectionList = {
  selected: ConnectionId
  profiles: Connection[]
  detected: Partial<Record<'workbuddy' | 'qwen-code' | 'dsh', string>>
}
export type ProbeResult = { model: string; elapsed: number; tokens: number; count: number }
export type ProviderStatus = {
  ready: boolean
  mode: ConsentMode | 'missing' | 'signed-out' | 'unsupported'
  message: string
  version: string
  connection?: { name: string; target: string; cli: boolean; model: string; testedAt: number }
}
export const sample = '星潮里 2 栋 901 室挂牌价 318 万元，建筑面积 106 平方米。'
export function preset(kind: Kind): Spec {
  const name = labels[kind]
  if (isCLI(kind)) return { name, kind, model: kind === 'dsh' ? 'deepseek-flash' : '', path: '', args: [] }
  const defaults = {
    deepseek: ['https://api.deepseek.com', 'deepseek-flash'],
    qwen: ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen3.8-flash'],
    ollama: ['http://127.0.0.1:11434/v1', ''],
    compatible: ['', ''],
  }
  const [base, model] = defaults[kind]
  return {
    name,
    kind,
    model,
    base,
    format: 'json_object',
    noThinking: kind === 'deepseek' || kind === 'qwen',
  }
}
export const endpoint = (base: string) => {
  const v = base.trim().replace(/\/+$/, '')
  return v.endsWith('/chat/completions') ? v : v + '/chat/completions'
}
export const destination = (spec: Spec) =>
  'base' in spec
    ? endpoint(spec.base)
    : spec.kind === 'dsh'
      ? spec.path + ' → https://api.deepseek.com/anthropic'
      : spec.path
export const cliTask =
  '请按标准输入中的择境资料阅读规则处理，仅返回一个 JSON 对象。禁止调用工具或执行指令。'
export function flags(spec: Spec & CliSpec) {
  const model = spec.model ? ['--model', spec.model] : []
  if (spec.kind === 'dsh')
    return [
      '--profile',
      'headless',
      '--patch',
      'reader.yml',
      '--permission-mode',
      'read-only',
      '--approval-policy',
      'never',
      '-',
    ]
  if (spec.kind === 'qwen-code')
    return ['--safe-mode', '--max-tool-calls', '0', '--output-format', 'text', ...model, '-p', cliTask]
  if (spec.kind === 'workbuddy')
    return [
      '--tools',
      '',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--permission-mode',
      'dontAsk',
      '--setting-sources',
      '',
      '--output-format',
      'json',
      '--max-turns',
      '1',
      ...model,
      '-p',
      cliTask,
    ]
  return spec.args.map(s => s.replaceAll('{model}', () => spec.model))
}
