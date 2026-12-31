import { z } from 'zod'
import { LocalError, Store } from '../persistence/storage.ts'
import type { Provider, ProviderStatus } from './codex.ts'
import { CodexProvider } from './codex.ts'
import { buildRequest, validateReadings } from './reading.ts'
import { mergeReadings } from './linker.ts'
import { asState, id, makeProfile, newDoc } from '../../core/model.ts'
import { destination, apiKinds, cliKinds, isConnection, sample } from '../../core/connections.ts'
import type { ConnectionList, ConnectionId, CustomMode, Spec, ProbeResult } from '../../core/connections.ts'
import { callAPI, address } from './model-io.ts'
import { callCLI, detectCLI, resolveCLI, signature } from './model-cli.ts'
import { credential } from './credential.ts'

const simple = z
  .string()
  .trim()
  .regex(/^[^\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]*$/u)
const name = simple.min(1).max(60)
const model = simple.max(145).refine(v => !v || /^[\p{L}\p{N}][\p{L}\p{N}_.:@+/-]*$/u.test(v))
const config = z.union([
  z
    .object({
      kind: z.enum(apiKinds),
      name,
      model,
      base: simple.min(1).max(700),
      format: z.enum(['json_object', 'json_schema', 'prompt']),
      noThinking: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.enum(cliKinds),
      name,
      model,
      path: simple.max(1200),
      args: z
        .array(
          z
            .string()
            .regex(/^[^\x00-\x1f\x7f]*$/)
            .max(600),
        )
        .max(50),
    })
    .strict(),
])
type Row = { id: CustomMode; spec: string; encrypted: string; seal: string; testedAt: number }
const errChanged = () => new LocalError('模型连接已更改，请刷新页面后按当前连接重新确认。', 409)
function parseSpec(raw: unknown, key: string) {
  const p = config.safeParse(raw)
  if (!p.success) throw new LocalError('请检查连接名称、模型 ID、地址和参数格式。')
  const spec = p.data
  if (key.length > 4096 || !/^([!-~]+)?$/.test(key))
    throw new LocalError('请检查 API Key 格式，不能包含空格或换行。')
  const publicText = JSON.stringify(spec)
  if (
    (key && publicText.includes(key)) ||
    /sk-[a-zA-Z0-9_-]{12,}|(?:api[_-]?key|--token|authorization|bearer |password[=:])/i.test(publicText)
  )
    throw new LocalError('请勿把凭据写入连接名称、地址、模型 ID 或启动参数。')
  if ('base' in spec) {
    spec.base = address(spec.base)
    if (!spec.model) throw new LocalError('请输入服务商的模型 ID。')
    if (!key && (spec.kind === 'deepseek' || spec.kind === 'qwen'))
      throw new LocalError('请在本机填写 API Key。')
  } else {
    if (spec.kind === 'dsh') {
      if (!key) throw new LocalError('DeepSeek dsh 无头模式需要在本机填写 API Key。')
      if (!spec.model) spec.model = 'deepseek-flash'
    } else if (key) throw new LocalError('CLI 使用自身的登录设置，请勿填写 API Key。')
    if (spec.kind !== 'cli' && spec.args.length) throw new LocalError('内置 CLI 的启动参数由择境管理。')
    if (spec.kind === 'cli') {
      if (
        spec.args.some(t =>
          /\{(?:prompt|input|text|key)\}|--(?:dangerously-skip-permissions|yolo|bypass-permissions)/i.test(
            t,
          ),
        )
      )
        throw new LocalError('资料只能通过标准输入传递。请勿跳过 CLI 的权限检查。')
      if (spec.args.some(t => t.includes('{model}')) && !spec.model)
        throw new LocalError('参数中使用了 {model}，请填写模型 ID。')
      if (spec.model && !spec.args.some(t => t.includes('{model}')))
        throw new LocalError('请在参数中加入 {model}，或者留空模型 ID 以使用 CLI 默认设置。')
    }
    spec.path = resolveCLI(spec)
  }
  return spec
}
export class Connections {
  private store: Store
  private codex: Provider
  private get db() {
    return this.store.db
  }
  private probes = new Map<CustomMode, AbortController>()
  private stale = new Set<CustomMode>()
  constructor(store: Store, codex: Provider = new CodexProvider()) {
    this.store = store
    this.codex = codex
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS model_profiles(id TEXT PRIMARY KEY,spec TEXT NOT NULL,encrypted TEXT NOT NULL,seal TEXT NOT NULL,testedAt INTEGER NOT NULL DEFAULT 0);' +
        'CREATE TABLE IF NOT EXISTS model_choice(space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,profile TEXT NOT NULL REFERENCES model_profiles(id) ON DELETE RESTRICT);',
    )
  }
  private row(key: unknown): Row {
    if (!isConnection(key)) throw errChanged()
    const row = this.db.prepare('SELECT * FROM model_profiles WHERE id=?').get(key) as Row | undefined
    if (!row) throw errChanged()
    return row
  }
  selected(sid: string): ConnectionId {
    this.store.get(sid)
    const value = this.db.prepare('SELECT profile FROM model_choice WHERE space=?').get(sid)?.profile
    if (value === undefined) return 'codex'
    if (!isConnection(value)) throw errChanged()
    return value
  }
  assertMode(sid: string, mode: string) {
    const choice = this.selected(sid)
    if (choice === 'codex' ? mode !== 'chatgpt' && mode !== 'api' : mode !== choice) throw errChanged()
  }
  list(sid: string): ConnectionList {
    const rows = this.db
      .prepare(
        'SELECT id,spec,length(encrypted) AS hasKey,testedAt FROM model_profiles ORDER BY rowid DESC',
      )
      .all()
    const users = this.db
      .prepare('SELECT c.profile,s.name FROM model_choice c JOIN spaces s ON c.space=s.id ORDER BY s.name')
      .all()
    return {
      selected: this.selected(sid),
      profiles: rows.map(r => ({
        id: r.id as CustomMode,
        spec: config.parse(JSON.parse(String(r.spec))),
        hasKey: !!r.hasKey,
        testedAt: Number(r.testedAt),
        usedBy: users.filter(v => v.profile === r.id).map(v => String(v.name)),
      })),
      detected: {
        dsh: detectCLI('dsh'),
        workbuddy: detectCLI('workbuddy'),
        'qwen-code': detectCLI('qwen-code'),
      },
    }
  }
  async add(raw: unknown, token: unknown) {
    if (typeof token !== 'string' && token !== undefined) throw new LocalError('请检查密钥格式。')
    const key = token?.trim() || ''
    const spec = parseSpec(raw, key)
    const uid = id('conn') as CustomMode
    const body = JSON.stringify(spec)
    const seal = 'path' in spec ? await signature(spec.path) : ''
    const encrypted = await credential('Protect', key, uid + body)
    this.db
      .prepare('INSERT INTO model_profiles(id,spec,encrypted,seal) VALUES(?,?,?,?)')
      .run(uid, body, encrypted, seal)
    return uid
  }
  drop(key: unknown) {
    const { id } = this.row(key)
    if (this.probes.has(id)) throw new LocalError('模型正在测试，请先停止。')
    if (this.db.prepare('SELECT 1 FROM model_choice WHERE profile=?').get(id))
      throw new LocalError('仍有空间正在使用这个连接，请先为它们选择其他模型。')
    this.db.prepare('DELETE FROM model_profiles WHERE id=?').run(id)
    this.stale.delete(id)
  }
  use(sid: string, key: unknown) {
    this.store.get(sid)
    if (key === 'codex') this.db.prepare('DELETE FROM model_choice WHERE space=?').run(sid)
    else
      this.db
        .prepare(
          'INSERT INTO model_choice VALUES(?,?) ON CONFLICT(space) DO UPDATE SET profile=excluded.profile',
        )
        .run(sid, this.row(key).id)
  }
  forSpace(sid: string): Provider {
    const id = this.selected(sid)
    return id === 'codex' ? this.codex : this.custom(this.row(id))
  }
  private custom(row: Row): Provider {
    const spec: Spec = config.parse(JSON.parse(row.spec))
    const stale = this.stale
    const connection = {
      name: spec.name,
      cli: 'path' in spec,
      target: destination(spec),
      model: spec.model,
      testedAt: row.testedAt,
    }
    return {
      async status(fresh = false): Promise<ProviderStatus> {
        const base = {
          mode: row.id,
          connection,
          version: spec.name + ' · ' + (spec.model || 'CLI 默认模型'),
        }
        if ('path' in spec) {
          try {
            const file = resolveCLI(spec)
            if (
              file !== spec.path ||
              ((fresh || stale.has(row.id)) && (await signature(file)) !== row.seal)
            )
              throw errChanged()
            stale.delete(row.id)
          } catch {
            stale.add(row.id)
            return { ...base, ready: false, message: '模型 CLI 入口不可用或已变动，请核对后重新添加连接。' }
          }
        }
        return { ...base, ready: true, message: row.testedAt ? '已通过虚构资料测试' : '已配置，尚未实测。' }
      },
      async infer(req) {
        if (req.expectedMode && req.expectedMode !== row.id) throw errChanged()
        req.signal.throwIfAborted()
        const key = await credential('Unprotect', row.encrypted, row.id + row.spec)
        req.signal.throwIfAborted()
        if ('path' in spec) return callCLI(spec, row.seal, req, key)
        return callAPI(spec, key, req)
      },
    }
  }
  async test(key: unknown, external?: AbortSignal): Promise<ProbeResult> {
    const row = this.row(key)
    if (this.probes.has(row.id)) throw new LocalError('这条连接正在测试，请勿重复提交。')
    const abort = new AbortController()
    this.probes.set(row.id, abort)
    const signal = external ? AbortSignal.any([abort.signal, external]) : abort.signal
    const started = Date.now()
    try {
      // Never read a workspace, its tags, metrics or object names for a test.
      const doc = newDoc({ title: '虚构连接测试', text: sample, nature: '事实' })
      const s = asState([makeProfile('武汉市', '虚构连接测试'), doc])
      const pieces = [{ doc, text: doc.text, part: 0 }]
      const r = await this.custom(row).infer({ ...buildRequest(s, pieces), signal, expectedMode: row.id })
      signal.throwIfAborted()
      const parsed = validateReadings(r.body, pieces)
      const merged = mergeReadings(s, doc, parsed, r.model)
      const found = new Set(
        merged.doc.claims
          .filter(
            c => c.ai && ((c.key === 'quote' && c.value === 318) || (c.key === 'area' && c.value === 106)),
          )
          .map(c => c.key),
      )
      if (!found.size)
        throw new LocalError(
          '模型返回了 JSON，但未从虚构样本中提取到有原文依据的挂牌价或建筑面积。请确认模型能力。',
        )
      this.db.prepare('UPDATE model_profiles SET testedAt=? WHERE id=?').run(Date.now(), row.id)
      return {
        model: r.model,
        count: found.size,
        tokens: r.usage.input + r.usage.output,
        elapsed: Date.now() - started,
      }
    } catch (e) {
      if (signal.aborted) throw new LocalError('模型测试已停止。已发出的请求仍可能产生用量。')
      if (!this.store.db.isOpen) throw new LocalError('服务正在退出。')
      this.db.prepare('UPDATE model_profiles SET testedAt=0 WHERE id=?').run(row.id)
      if (e instanceof LocalError) throw e
      if (e instanceof Error && /^(模型返回的资料|无法将模型结果|模型结果超出)/.test(e.message))
        throw new LocalError(e.message)
      throw new LocalError('模型测试失败。请核对连接参数与结构化输出支持。')
    } finally {
      this.probes.delete(row.id)
    }
  }
  close() {
    for (const p of this.probes.values()) p.abort()
  }
}
