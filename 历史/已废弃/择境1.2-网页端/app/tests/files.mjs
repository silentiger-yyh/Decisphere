import {chromium} from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import {zipSync,strToU8} from 'fflate'
import assert from 'node:assert/strict'
const base='http://127.0.0.1:18176'
process.env.DECISPHERE_PORT='18176';process.env.DECISPHERE_DATA=fs.mkdtempSync(path.resolve('.work','files-'))
await import('../dist/main.cjs')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true})
const p=await browser.newPage({viewport:{width:1340,height:900},locale:'zh-CN'})
const errors=[],external=[]
p.on('pageerror',e=>errors.push(String(e)))
p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text().slice(0,260))})
p.on('request',r=>{if(![base,'blob:','data:'].some(x=>r.url().startsWith(x)))external.push(r.url().slice(0,180))})
p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])})
function makePdf(){
  const data='BT /F1 24 Tf 30 100 Td (Decisphere 12345) Tj ET'
  const items=['<</Type/Catalog/Pages 2 0 R>>','<</Type/Pages/Count 1/Kids[3 0 R]>>',
    '<</Type/Page/Parent 2 0 R/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R/MediaBox[0 0 550 250]>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>','<</Length '+data.length+'>>\nstream\n'+data+'\nendstream']
  let pdf='%PDF-1.4\n'
  const offsets=items.map((item,i)=>{const off=pdf.length;pdf+=(i+1)+' 0 obj\n'+item+'\nendobj\n';return String(off).padStart(10,'0')+' 00000 n \n'})
  return Buffer.from(pdf+'xref\n0 '+(items.length+1)+'\n0000000000 65535 f \n'+offsets.join('')+'trailer\n<</Size '+(items.length+1)+'/Root 1 0 R>>\nstartxref\n'+pdf.length+'\n%%EOF\n')
}
const word=Buffer.from(zipSync({'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>文档片段，购置总成本 365 万</w:t></w:r></w:p></w:body></w:document>')}))
const sheet=Buffer.from(zipSync({'xl/worksheets/sheet1.xml':strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row><c r="A1" t="inlineStr"><is><t>房源</t></is></c><c r="B1" t="inlineStr"><is><t>挂牌价(万)</t></is></c></row><row><c r="A2" t="inlineStr"><is><t>晴川五栋 201</t></is></c><c r="B2"><v>343</v></c></row></sheetData></worksheet>')}))
const file=(name,buffer,mimeType='application/octet-stream')=>({name,buffer,mimeType})
const dlg=()=>p.locator('dialog[open]').last()
const btn=(name,scope=dlg())=>scope.getByRole('button',{name,exact:true}).first()
const wait=(v,timeout=16000)=>p.waitForFunction(x=>document.querySelector('dialog textarea')?.value.includes(x),v,{timeout})
const upload=async f=>dlg().locator('input[type=file]').setInputFiles(f)
p.setDefaultTimeout(6000)
let ok=false
try{
  await p.goto(base)
  await btn('收集资料',p).click()
  await upload(file('样本文档.docx',word))
  await wait('购置总成本 365 万')
  console.log('PASS DOCX')
  await upload(file('样本表格.xlsx',sheet))
  await wait('晴川五栋 201')
  console.log('PASS XLSX')
  await upload(file('样本报告.pdf',makePdf(),'application/pdf'))
  await wait('Decisphere 12345')
  console.log('PASS PDF TEXT')
  const png=await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=990;c.height=210
    const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
    ctx.font='54px "Microsoft YaHei"';ctx.fillStyle='black';ctx.fillText('城市资料  123456  武汉市',60,120)
    return c.toDataURL('image/png').split(',')[1]
  })
  await upload(file('截图.png',Buffer.from(png,'base64'),'image/png'))
  await btn('本地识别').click()
  await p.waitForTimeout(1400)
  console.log('OCR stage',await p.locator('.toast,.pane .note').allTextContents(),(await dlg().locator('textarea').first().inputValue()).slice(-120))
  await wait('123456',6000)
  console.log('PASS OCR', (await dlg().locator('textarea').first().inputValue()).split('\n').slice(-2).join(' '))
  await btn('扫描识别').click()
  await p.waitForFunction(()=>document.querySelector('dialog textarea')?.value.split('12345').length>=4,null,{timeout:25000})
  console.log('PASS PDF SCAN')
  await btn('截图.png').click()
  await dlg().locator('img').waitFor()
  assert(await dlg().locator('img').evaluate(i=>i.naturalWidth>0))
  await btn('关闭').click()
  await btn('保存资料').click()
  await p.locator('dialog[open]').waitFor({state:'hidden'})
  await p.getByRole('button',{name:'批量导入资料'}).click()
  await upload(file('批量.xlsx',sheet))
  await btn('导入 1 条').waitFor()
  assert.match(await dlg().innerText(),/343万/)
  console.log('PASS 图片预览与 Excel 批量导入')
  assert.deepEqual(external,[])
  const obsolete=/^Warning: Parameter not found: (language_model_ngram_on|segsearch_max_char_wh_ratio|language_model_ngram_space_delimited_language|language_model_use_sigmoidal_certainty|language_model_ngram_nonmatch_score|classify_integer_matcher_multiplier|assume_fixed_pitch_char_segment|allow_blob_division)$/
  assert.deepEqual(errors.filter(x=>!obsolete.test(x)),[])
  console.log('Tesseract 4 language pack legacy parameter notices',new Set(errors.filter(x=>obsolete.test(x))).size)
  ok=true
}catch(e){
  console.log(String(e).slice(0,500),e.stack?.slice(-310))
  console.log((await p.locator('body').innerText()).slice(-550))
  await p.screenshot({path:'test-results/files-fail.png'})
}finally{console.log('unexpected errors',ok?[]:errors.slice(0,9),'external',external);await browser.close();process.exit(ok?0:1)}
