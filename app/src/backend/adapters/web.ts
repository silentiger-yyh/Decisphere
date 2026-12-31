import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { request } from 'node:https'
import { convert } from 'html-to-text'
import { hash, LocalError, MB } from '../persistence/storage.ts'

// Ordinary public HTTPS pages only. No cookies or credentials. Each redirect is re-checked.
export function externalAddress(v: string) {
  if (isIP(v) !== 4) return false
  const [a, b, c] = v.split('.').map(Number)
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && [0, 168].includes(b)) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224 ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  )
}
export async function webPage(
  raw: string,
  redirect = 0,
): Promise<{ title: string; text: string; url: string; stamp: string }> {
  if (redirect > 3) throw new LocalError('重定向次数过多，请直接粘贴网页正文')
  const url = new URL(raw)
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    isIP(url.hostname) ||
    !url.hostname.includes('.') ||
    url.hostname.endsWith('.local') ||
    url.hostname.endsWith('.localhost')
  )
    throw new LocalError('只支持标准端口的公开 HTTPS 网页，不能含登录凭据')
  const ips = await lookup(url.hostname, { family: 4, all: true })
  if (!ips.length || !ips.every(a => externalAddress(a.address))) throw new LocalError('仅允许公开网络来源')
  const page = await new Promise<{ redirect?: string; html?: string }>((resolve, reject) => {
    const req = request(
      {
        protocol: 'https:',
        hostname: ips[0].address,
        servername: url.hostname,
        port: 443,
        agent: false,
        path: url.pathname + url.search,
        headers: {
          Host: url.hostname,
          'User-Agent': 'Decisphere/1.2 (individual research; public page only)',
          Accept: 'text/html,text/plain',
          'Accept-Encoding': 'identity',
        },
      },
      res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location) {
          res.resume()
          return resolve({ redirect: res.headers.location })
        }
        if (res.statusCode !== 200) {
          res.resume()
          return reject(new LocalError('来源返回 ' + res.statusCode + '，请使用有权保存的正文或文件'))
        }
        const content = res.headers['content-type'] || ''
        if (!/^text\/(html|plain)/i.test(content)) {
          res.resume()
          return reject(new LocalError('非普通网页，请添加下载后的文件'))
        }
        const chunks: Buffer[] = []
        let length = 0
        res.on('data', (c: Buffer) => {
          length += c.length
          if (length > 3 * MB) {
            res.destroy()
            reject(new LocalError('网页超过 3 MB，请粘贴相关内容'))
          } else chunks.push(c)
        })
        res.on('error', reject)
        res.on('end', () => {
          try {
            const buf = Buffer.concat(chunks)
            const enc = /charset=["']?(gbk|gb2312|gb18030)/i.test(
              content + ' ' + buf.subarray(0, 2048).toString('latin1'),
            )
              ? 'gb18030'
              : 'utf8'
            resolve({ html: new TextDecoder(enc).decode(buf) })
          } catch (e) {
            reject(e)
          }
        })
      },
    )
    const timer = setTimeout(() => req.destroy(new Error('连接超时')), 12000)
    req.on('close', () => clearTimeout(timer))
    req.on('error', reject)
    req.end()
  })
  if (page.redirect) return webPage(new URL(page.redirect, url).href, redirect + 1)
  const html = page.html || ''
  const title = (html.match(/<title[^>]*>([\s\S]{1,700}?)<\/title>/i)?.[1] || url.hostname)
    .replace(/\s+/g, ' ')
    .slice(0, 180)
  const text = convert(html, {
    wordwrap: false,
    selectors: ['script', 'style', 'nav', 'header', 'footer', 'img', 'aside', 'noscript', 'form', 'iframe']
      .map(selector => ({ selector, format: 'skip' }))
      .concat([{ selector: 'a', format: 'inline' }]),
  })
    .replace(/[\r\t]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 180000)
  if (text.length < 12) throw new LocalError('未取得正文，可能需要登录或网页动态加载，请粘贴原文')
  return { title, text, url: url.href, stamp: hash(Buffer.from(text)) }
}
