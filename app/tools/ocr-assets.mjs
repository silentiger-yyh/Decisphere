import { mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
mkdirSync('.work/ocr', { recursive: true })
for (const code of ['chi_sim', 'eng']) {
  const file = code + '.traineddata.gz'
  copyFileSync(
    join('node_modules', '@tesseract.js-data', code, '4.0.0_best_int', file),
    join('.work/ocr', file),
  )
}
