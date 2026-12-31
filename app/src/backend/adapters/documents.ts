import { existsSync } from 'node:fs'
import { join, extname } from 'node:path'
import { office } from './office.ts'
import { FILE_MAX, LocalError } from '../persistence/storage.ts'
import { tabulate, parseRows } from '../../core/extract.ts'
import type { DataRow } from '../../core/extract.ts'

type DocumentText = { text: string; note: string; rows?: DataRow[]; mime: string }
export function decodeText(data: Uint8Array) {
  if (data[0] === 255 && data[1] === 254) return new TextDecoder('utf-16le').decode(data)
  try {
    return new TextDecoder('utf8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('gb18030').decode(data)
  }
}
const compact = (s: string) => s.replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1').trim()

async function recognizer() {
  const { createWorker, OEM } = (await import('tesseract.js')).default
  const langPath = existsSync('ocr') ? join(process.cwd(), 'ocr') : join(process.cwd(), '.work', 'ocr')
  const languages = ['chi_sim', 'eng']
  if (!languages.every(code => existsSync(join(langPath, code + '.traineddata.gz'))))
    throw new LocalError('文字识别模型缺失，请重新解压后端。')
  const worker = await createWorker(languages, OEM.LSTM_ONLY, {
    langPath,
    cacheMethod: 'none',
    errorHandler: () => {},
  })
  return {
    run: async (b: Buffer) => compact((await worker.recognize(b)).data.text),
    close: () => worker.terminate(),
  }
}
async function pdf(data: Buffer, from = 1, to = 40) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { createCanvas } = await import('@napi-rs/canvas')
  const folder = join(process.cwd(), 'node_modules', 'pdfjs-dist').replaceAll('\\', '/') + '/'
  const job = pdfjs.getDocument({
    data: Uint8Array.from(data),
    cMapUrl: folder + 'cmaps/',
    standardFontDataUrl: folder + 'standard_fonts/',
    cMapPacked: true,
    wasmUrl: folder + 'wasm/',
    maxImageSize: 22000000,
  })
  let reader: Awaited<ReturnType<typeof recognizer>> | undefined
  let scanned = 0
  try {
    const doc = await job.promise
    if (from > doc.numPages || to < from || to - from > 79)
      throw new LocalError('请检查起止页，单次最多读取 80 页。')
    const last = Math.min(to, doc.numPages),
      parts: string[] = []
    for (let i = from; i <= last; i++) {
      const p = await doc.getPage(i)
      const content = await p.getTextContent()
      let text = content.items
        .map(t => ('str' in t ? t.str + (t.hasEOL ? '\n' : ' ') : ''))
        .join('')
        .trim()
      if (text.replace(/\s/g, '').length < 10) {
        const v = p.getViewport({ scale: 1 }),
          scale = Math.min(2.4, 2160 / Math.max(v.width, v.height))
        const viewport = p.getViewport({ scale })
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
        await p.render({
          canvas: null,
          canvasContext: canvas.getContext('2d') as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise
        reader ??= await recognizer()
        text = await reader.run(canvas.toBuffer('image/png'))
        scanned++
      }
      parts.push('【第 ' + i + ' 页】\n' + compact(text))
      p.cleanup()
    }
    const note =
      '共 ' +
      doc.numPages +
      ' 页，已读第 ' +
      from +
      ' 至 ' +
      last +
      ' 页。' +
      (last < doc.numPages ? '其余页可指定范围再次导入。' : '') +
      (scanned ? '其中 ' + scanned + ' 页用图像识别，请复核数字。' : '')
    return { text: parts.join('\n\n'), note, mime: 'application/pdf' }
  } finally {
    await reader?.close()
    await job.destroy()
  }
}
export async function documentText(
  name: string,
  data: Buffer,
  asRows = false,
  from = 1,
  to = 40,
): Promise<DocumentText> {
  if (!data.length || data.length > FILE_MAX) throw new LocalError('文件为空或超过 40 MB。')
  const ext = extname(name).toLowerCase().slice(1)
  try {
    if (['txt', 'md', 'json', 'csv', 'log', 'tsv'].includes(ext)) {
      const text = decodeText(data).trim()
      if (asRows && ext === 'tsv')
        return {
          text,
          rows: tabulate(text.split(/\r?\n/).map(t => t.split('\t'))),
          mime: 'text/plain',
          note: '',
        }
      const rows = asRows
        ? parseRows(text, ext === 'csv' ? 'csv' : ext === 'json' ? 'json' : 'lines')
        : undefined
      return { text, rows, mime: 'text/plain', note: '' }
    }
    if (ext === 'docx' || ext === 'xlsx') {
      const { text, sheets } = office(data, ext)
      const rows = ext === 'xlsx' && asRows ? sheets.flatMap(t => tabulate(t)) : undefined
      return {
        text,
        rows,
        note: ext === 'xlsx' ? '读取单元格现有值，未执行公式。' : '已提取 Word 正文。',
        mime: 'application/octet-stream',
      }
    }
    if (ext === 'pdf') return await pdf(data, from, to)
    if (['png', 'jpg', 'jpeg', 'webp', 'bmp'].includes(ext)) {
      const { loadImage, createCanvas } = await import('@napi-rs/canvas')
      const image = await loadImage(data)
      if (!image.width || !image.height || image.width * image.height > 30000000)
        throw new LocalError('请将图片缩小到 3000 万像素以内。')
      const scale = Math.min(2, 3000 / Math.max(image.width, image.height))
      const canvas = createCanvas(Math.ceil(image.width * scale), Math.ceil(image.height * scale))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const reader = await recognizer()
      try {
        const text = await reader.run(canvas.toBuffer('image/png'))
        return {
          text,
          note: text ? '图片已识别，请核对数字及地名。' : '未得到可读文字，已保留原件。',
          mime: 'image/' + (ext === 'jpg' ? 'jpeg' : ext),
        }
      } finally {
        await reader.close()
      }
    }
    throw new LocalError('支持图片、PDF、Word、Excel、CSV、JSON 和纯文本。')
  } catch (e) {
    if (e instanceof LocalError) throw e
    throw new LocalError('无法解析「' + name.slice(0, 100) + '」。请检查格式、表头或文件密码。')
  }
}
