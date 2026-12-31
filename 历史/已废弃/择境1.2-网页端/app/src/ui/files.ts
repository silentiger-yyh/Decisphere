import {strFromU8,unzipSync} from 'fflate'
import {tabulate} from '../core/extract.ts'
type Progress=(s:string)=>void
export function readable(b:ArrayBuffer){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{return new TextDecoder('gb18030').decode(b)}
}
const XML=(bytes:Uint8Array)=>{
  const text=strFromU8(bytes)
  if(/<!DOCTYPE/i.test(text))throw Error('不支持带外部定义的文档')
  const xml=new DOMParser().parseFromString(text,'application/xml')
  if(xml.getElementsByTagName('parsererror').length)throw Error('文档结构无法解析')
  return xml
}
function unpack(data:ArrayBuffer){
  let total=0
  return unzipSync(new Uint8Array(data),{filter:f=>{
    if(!/^(word\/document\.xml|xl\/worksheets\/sheet\d+\.xml|xl\/sharedStrings\.xml)$/.test(f.name))return false
    total+=f.originalSize
    if(total>64*1024*1024)throw Error('文档解压后超过 64 MB，请拆分')
    return true
  }})
}
function get(node:Document|Element,key:string){return Array.from(node.getElementsByTagNameNS('*',key))}
function readSheet(bytes:Uint8Array,str:string[]){
  const xml=XML(bytes),lines:string[][]=[]
  for(const r of get(xml,'row')){
    const line:string[]=[]
    for(const c of get(r,'c')){
      const ref=c.getAttribute('r')||''
      const ix=Array.from(ref.replace(/\d/g,'')).reduce((a,x)=>26*a+x.charCodeAt(0)-64,0)-1
      if(ix<0||ix>1024)continue
      const val=get(c,'v')[0]?.textContent||''
      const type=c.getAttribute('t')
      line[ix]=type==='s'?str[+val]||'':type==='inlineStr'?get(c,'t').map(t=>t.textContent).join(''):val
    }
    if(line.some(Boolean))lines.push(Array.from(line,v=>v||''))
  }
  return lines
}
export function readWorkbook(data:ArrayBuffer){
  const files=unpack(data)
  const strings=files['xl/sharedStrings.xml']?get(XML(files['xl/sharedStrings.xml']),'si').map(x=>get(x,'t').map(t=>t.textContent).join('')):[]
  const sheets=Object.keys(files).filter(k=>k.startsWith('xl/worksheets/')).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
  if(!sheets.length)throw Error('没有可读取的工作表')
  return sheets.map(name=>readSheet(files[name],strings))
}
export async function ocr(file:Blob,progress:Progress){
  progress('载入本地中英文识别模型…')
  const {createWorker,OEM}=(await import('tesseract.js')).default
  const root=location.origin+'/assets/ocr'
  const worker=await createWorker(['chi_sim','eng'],OEM.LSTM_ONLY,{workerBlobURL:false,workerPath:root+'/worker.min.js',langPath:root,corePath:root+'/tesseract-core-lstm.wasm.js',cacheMethod:'none',
    logger:m=>{if(m.status==='recognizing text')progress('本地识别 '+Math.round(m.progress*100)+'%')}})
  try{
    const {data}=await worker.recognize(file)
    return data.text.replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g,'$1').trim()
  }finally{await worker.terminate()}
}
export async function pdfText(file:Blob,progress:Progress,scan=false,from=1,to=40){
  const pdfjs=await import('pdfjs-dist')
  const root=location.origin+'/assets/pdf/'
  pdfjs.GlobalWorkerOptions.workerSrc=root+'pdf.worker.min.mjs'
  const load=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),cMapUrl:root+'cmaps/',cMapPacked:true,standardFontDataUrl:root+'standard_fonts/',wasmUrl:root+'wasm/'})
  try{
    const pdf=await load.promise
    const lines:string[]=[]
    const last=Math.min(to,pdf.numPages,from+(scan?9:99))
    if(from>last||from<1)throw Error('页码范围超出文档')
    for(let i=from;i<=last;i++){
      progress('读取第 '+i+' / '+pdf.numPages+' 页…')
      const page=await pdf.getPage(i)
      let text=''
      if(scan){
        const raw=page.getViewport({scale:1})
        const view=page.getViewport({scale:Math.min(2.4,2000/Math.max(raw.width,raw.height))})
        const canvas=document.createElement('canvas')
        canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height)
        await page.render({canvas,canvasContext:canvas.getContext('2d')!,viewport:view}).promise
        const image=await new Promise<Blob>((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('页面转换失败'))))
        text=await ocr(image,msg=>progress('第 '+i+' 页 · '+msg))
      }else{
        const content=await page.getTextContent()
        text=content.items.flatMap(it=>'str' in it?[it.str+(it.hasEOL?'\n':' ')]:[]).join('').trim()
      }
      if(text)lines.push('〔第 '+i+' 页〕\n'+text)
      page.cleanup()
    }
    return {text:lines.join('\n\n'),pages:pdf.numPages,last}
  }finally{await load.destroy()}
}
export async function readingText(file:File,progress:Progress,scan:boolean){
  const res=await fileText(file,progress)
  if(!scan||res.text)return res
  if(/^image\/(jpeg|png|bmp|webp)/.test(file.type)){
    const text=await ocr(file,progress)
    return {text,note:text?'已在本机识别图片。请对照原件核对数值。':'未能识别文字，请补充说明。'}
  }
  if(/\.pdf$/i.test(file.name)){
    const o=await pdfText(file,progress,true,1,10)
    return {text:o.text,note:o.last<o.pages?'已在本机识别前 '+o.last+' 页，可在附件处指定其余页。':'已在本机识别扫描件，请核对数字。'}
  }
  return res
}
export async function fileText(file:File,progress:Progress){
  const end=file.name.split('.').pop()?.toLowerCase()
  if(end==='pdf'){
    const data=await pdfText(file,progress)
    if(!data.text)return {text:'',note:'PDF 未检测到文本层，可点“扫描识别”提取图片文字。'}
    return {text:data.text,note:data.last<data.pages?'共 '+data.pages+' 页，已取前 '+data.last+' 页。可在附件处指定其他页码。':''}
  }
  if(end==='docx'){
    const bytes=unpack(await file.arrayBuffer())['word/document.xml']
    if(!bytes)throw Error('找不到 DOCX 正文')
    return {text:get(XML(bytes),'p').map(p=>get(p,'t').map(t=>t.textContent).join('')).join('\n'),note:''}
  }
  if(end==='xlsx')return {text:readWorkbook(await file.arrayBuffer()).map((sheet,i)=>'〔表 '+(i+1)+'〕\n'+sheet.map(r=>r.join('\t')).join('\n')).join('\n\n'),note:'若要按行建立资料，请用批量导入。'}
  if(['txt','md','csv','json','tsv','log'].includes(end||''))return {text:readable(await file.arrayBuffer()),note:''}
  return {text:'',note:/^image\//.test(file.type)?'图片已留存。需要文字可选择本地识别。':'已保存原文件，可补充说明或摘录。'}
}
