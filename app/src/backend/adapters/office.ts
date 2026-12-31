import { unzipSync, strFromU8 } from 'fflate'
import { SaxesParser } from 'saxes'
import { LocalError, MB } from '../persistence/storage.ts'

function xml(
  bytes: Uint8Array,
  start: (tag: string, attrs: Record<string, string>) => void,
  text: (value: string) => void,
  end: (tag: string) => void,
) {
  const reader = new SaxesParser({ xmlns: false })
  let depth = 0
  reader.on('doctype', () => {
    throw new LocalError('不读取外部文档定义。')
  })
  reader.on('opentag', tag => {
    if (++depth > 128) throw new LocalError('文档层次过深，请另存为文本。')
    start(tag.name.split(':').pop()!, tag.attributes)
  })
  reader.on('text', text)
  reader.on('cdata', text)
  reader.on('closetag', tag => {
    end(tag.name.split(':').pop()!)
    depth--
  })
  reader.write(strFromU8(bytes)).close()
}

export function office(data: Uint8Array, kind: 'docx' | 'xlsx') {
  let size = 0,
    entries = 0,
    chars = 0
  const cap = (s: string) => {
    chars += s.length
    if (chars > 1_500_000) throw new LocalError('文档文字超过 150 万字，请分开导入。')
    return s
  }
  const files = unzipSync(data, {
    filter: f => {
      if (++entries > 5500) throw new LocalError('文档内文件过多。')
      if (!/^(word\/document\.xml|xl\/worksheets\/sheet\d+\.xml|xl\/sharedStrings\.xml)$/.test(f.name))
        return false
      size += f.originalSize
      if (size > 56 * MB) throw new LocalError('解压内容超过 56 MB，请拆分。')
      return true
    },
  })
  if (kind === 'docx') {
    const doc = files['word/document.xml']
    if (!doc) throw new LocalError('找不到 Word 正文。')
    const pieces: string[] = []
    let run = false
    xml(
      doc,
      t => {
        if (t === 't') run = true
        else if (t === 'tab') pieces.push('\t')
        else if (t === 'br') pieces.push('\n')
      },
      s => {
        if (run) pieces.push(cap(s))
      },
      t => {
        if (t === 't') run = false
        else if (t === 'p') pieces.push('\n')
      },
    )
    return { text: pieces.join('').trim(), sheets: [] }
  }
  const strings: string[] = []
  let v = '',
    read = false
  if (files['xl/sharedStrings.xml'])
    xml(
      files['xl/sharedStrings.xml'],
      tag => {
        if (tag === 'si') v = ''
        if (tag === 't') read = true
      },
      s => {
        if (read) v += cap(s)
      },
      tag => {
        if (tag === 't') read = false
        if (tag === 'si') strings.push(v)
      },
    )
  const names = Object.keys(files)
    .filter(n => n.startsWith('xl/worksheets/'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  if (!names.length) throw new LocalError('找不到工作表。')
  let rows = 0
  const sheets = names.map(n => {
    let row: string[] = [],
      col = -1,
      type = '',
      value = '',
      capture = false
    const grid: string[][] = []
    xml(
      files[n],
      (tag, a) => {
        if (tag === 'row') {
          row = []
          col = -1
        }
        if (tag === 'c') {
          const abc = (a.r || '').match(/^[A-Z]+/)?.[0]
          col = abc ? [...abc].reduce((i, t) => 26 * i + t.charCodeAt(0) - 64, 0) - 1 : col + 1
          if (col < 0 || col >= 512) throw new LocalError('表格超过 512 列，请精简。')
          type = a.t || ''
          value = ''
        }
        if (tag === 'v' || tag === 't') capture = true
      },
      s => {
        if (capture) value += s
      },
      tag => {
        if (tag === 'v' || tag === 't') capture = false
        if (tag === 'c') row[col] = cap(type === 's' ? strings[Number(value)] || '' : value)
        if (tag === 'row' && row.some(Boolean)) {
          if (++rows > 5200) throw new LocalError('请将表格拆成每批不超过 5000 条。')
          grid.push(Array.from(row, v => v || ''))
        }
      },
    )
    return grid
  })
  return { text: sheets.map(sh => sh.map(row => row.join('\t')).join('\n')).join('\n\n'), sheets }
}
