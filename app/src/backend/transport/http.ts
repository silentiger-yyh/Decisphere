import { createServer as http } from 'node:http'
import { createServer as https } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { ZodError } from 'zod'
import { LocalError, MB } from '../persistence/storage.ts'
import type { DecisionService } from '../application/service.ts'
export type Endpoint = { host: string; port: number; token: string; tls?: { key: Buffer; cert: Buffer } }
const loopback = (host: string) => host === '127.0.0.1' || host === '::1'
export function validateEndpoint(opts: Endpoint) {
  if (!loopback(opts.host) && !opts.tls) throw Error('非本机监听必须设置 HTTPS 证书和私钥。')
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) throw Error('服务端口不合法。')
  if (!/^[A-Za-z0-9._~-]{32,255}$/.test(opts.token))
    throw Error('服务令牌需为 32–255 位字母、数字、点、横线、波浪号或下划线。')
}
function send(res: ServerResponse, code: number, value: unknown) {
  if (res.destroyed) return
  const body = Buffer.from(JSON.stringify(value))
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  })
  res.end(body)
}
async function bodyOf(req: IncomingMessage) {
  const parts: Buffer[] = []
  let size = 0
  const limit = req.headers['x-payload'] === 'backup' ? 575 * MB : 63 * MB
  if (Number(req.headers['content-length'] || 0) > limit)
    throw new LocalError('本次上传过大，请分批操作。', 413)
  for await (const data of req) {
    size += data.length
    if (size > limit) throw new LocalError('上传超过大小限制。', 413)
    parts.push(data)
  }
  try {
    return JSON.parse(
      Buffer.concat(parts)
        .toString('utf8')
        .replace(/^\uFEFF/, ''),
    )
  } catch {
    throw new LocalError('请求不是有效的 JSON。')
  }
}
function publicFault(e: unknown) {
  if (e instanceof LocalError) return e
  if (e instanceof ZodError) {
    const f = e.issues[0]?.path?.at(-1)
    const name: Record<string, string> = {
      date: '资料日期',
      until: '有效截止日期',
      title: '名称',
      limit: '门槛',
      ideal: '满分值',
      weight: '权重',
      maxAge: '复核天数',
      worst: '零分值',
      budget: '预算',
      beds: '室数',
      value: '观测值',
      source: '来源',
      lon: '经度',
      lat: '纬度',
    }
    return new LocalError(
      '请检查' + (name[String(f)] || '必填项、日期或数字') + '。日期格式为 YYYY-MM-DD。',
    )
  }
  if (
    e instanceof Error &&
    /^(?:空间缺少|有关联对象|每个指标|出现重复指标|请填写通勤|通勤使用|上级应为|有效截止日|观测有效|价格、面积|满分|理想值|50 分|「.{1,240}」|请为关系|资料刚有更新|没有可导入|单批最多|表头有重复)/.test(
      e.message,
    )
  )
    return new LocalError(e.message.slice(0, 300))
  return new LocalError('操作未完成。请核对数据格式、连接和服务状态。', 500)
}
export async function listen(service: DecisionService, opts: Endpoint) {
  validateEndpoint(opts)
  const required = Buffer.from('Bearer ' + opts.token)
  let active = 0
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST' || req.url !== '/v2/command')
      return send(res, 404, { error: '这是桌面分析服务。' })
    if (req.headers.origin || req.headers['sec-fetch-site'] || req.headers.referer)
      return send(res, 403, { error: '不接受浏览器请求。' })
    const auth = Buffer.from(req.headers.authorization || '')
    if (auth.length !== required.length || !timingSafeEqual(auth, required))
      return send(res, 401, { error: '服务令牌无效。' })
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return send(res, 415, { error: '请求格式不正确。' })
    if (active >= 12) return send(res, 429, { error: '服务较忙，稍后重试。' })
    active++
    try {
      send(res, 200, await service.command(await bodyOf(req)))
    } catch (e) {
      const err = publicFault(e)
      send(res, err.status, { ok: false, error: err.message })
    } finally {
      active--
    }
  }
  const server = opts.tls ? https({ ...opts.tls, minVersion: 'TLSv1.2' }, handle) : http(handle)
  server.headersTimeout = 15000
  server.requestTimeout = 120000
  server.keepAliveTimeout = 5000
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.port, opts.host, resolve)
  })
  const info = server.address()
  if (!info || typeof info === 'string') throw Error('服务监听失败。')
  const url =
    (opts.tls ? 'https' : 'http') +
    '://' +
    (opts.host.includes(':') ? '[' + opts.host + ']' : opts.host) +
    ':' +
    info.port
  return {
    url,
    server,
    close: async () => {
      await new Promise<void>(ok => server.close(() => ok()))
      await service.close()
    },
  }
}
