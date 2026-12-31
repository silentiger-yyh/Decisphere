import { zipSync, strToU8 } from 'fflate'
import { createCanvas } from '@napi-rs/canvas'

export function picture() {
  const canvas = createCanvas(1000, 165)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1000, 165)
  ctx.fillStyle = 'black'
  ctx.font = '46px "Microsoft YaHei"'
  ctx.fillText('武汉市 竹笛湾 3 栋 601  总成本 315 万元', 28, 89)
  return canvas.toBuffer('image/png')
}
export function pdfBytes() {
  const instructions = 'BT /F1 16 Tf 26 152 Td (Wuhan - building 5 - total 315) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 380 196] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + instructions.length + ' >>\nstream\n' + instructions + '\nendstream',
  ]
  let file = '%PDF-1.5\n'
  const offsets = []
  for (const [i, text] of objects.entries()) {
    offsets.push(file.length)
    file += String(i + 1) + ' 0 obj\n' + text + '\nendobj\n'
  }
  const at = file.length
  file += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  for (const n of offsets) file += String(n).padStart(10, '0') + ' 00000 n \n'
  file += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + at + '\n%%EOF'
  return Buffer.from(file)
}
export const word = () =>
  Buffer.from(
    zipSync({
      'word/document.xml': strToU8(
        '<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>锦帆里 9 栋 702，</w:t></w:r><w:r><w:t>步行到公园 18 分钟。</w:t></w:r></w:p></w:body></w:document>',
      ),
    }),
  )
export const workbook = () =>
  Buffer.from(
    zipSync({
      'xl/sharedStrings.xml': strToU8('<sst><si><t>来源链</t></si><si><t>内容</t></si></sst>'),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row><c r="A2" t="inlineStr"><is><t>甲来源</t></is></c><c r="B2" t="inlineStr"><is><t>桃李湾 2 栋 701，实测候梯 24 秒。</t></is></c></row><row><c r="A3" t="inlineStr"><is><t>乙来源</t></is></c><c r="B3" t="inlineStr"><is><t>月牙庭 5 栋 805，实测候梯 36 秒。</t></is></c></row></sheetData></worksheet>',
      ),
    }),
  )
