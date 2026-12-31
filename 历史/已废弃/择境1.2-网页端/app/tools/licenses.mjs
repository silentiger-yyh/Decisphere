import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const cache=new Set(),content=['Decisphere · 本地程序采用的第三方组件\n\nNode.js 的许可与附加声明随 Windows 运行时保存在程序目录内的 NODE-LICENSE.txt。\n\n地图仅在用户明确选择时通过浏览器在线加载。© OpenStreetMap contributors，数据按 ODbL 授权。\nhttps://www.openstreetmap.org/copyright\nhttps://operations.osmfoundation.org/policies/tiles/\n\nOCR engine and language data: Tesseract (Apache License 2.0)\nhttps://github.com/tesseract-ocr/tessdata_fast\n']
function addModule(name,from){
  if(name.startsWith('@types')||['opencollective-postinstall','node-fetch','@napi-rs/canvas'].includes(name))return
  const p=path.join(from,'node_modules',name,'package.json')
  if(!fs.existsSync(p))return
  const folder=path.dirname(fs.realpathSync(p))
  if(cache.has(folder))return
  cache.add(folder)
  const meta=JSON.parse(fs.readFileSync(p,'utf8'))
  const files=fs.readdirSync(folder).filter(t=>/^(licen[cs]e|notice|copying)(\.|-|$)/i.test(t)&&fs.statSync(path.join(folder,t)).isFile())
  content.push('\n\n-------------- '+meta.name+' '+meta.version+' · '+JSON.stringify(meta.license)+' --------------\nhttps://www.npmjs.com/package/'+meta.name+'\n')
  for(const t of files)content.push(fs.readFileSync(path.join(folder,t),'utf8'))
  if(!files.length&&name.startsWith('@tesseract.js-data/'))content.push('Copyright (c) Balearica and the tesseract.js-data contributors\n'+fs.readFileSync('node_modules/react/LICENSE','utf8').split('Permission is hereby').map((t,i)=>i?'Permission is hereby'+t:'').join(''))
  for(const dep of Object.keys(meta.dependencies||{}))addModule(dep,folder.includes('.pnpm')?path.resolve(folder,name.startsWith('@')?'../../..':'../..'):'.')
}
for(const name of Object.keys(JSON.parse(fs.readFileSync('package.json','utf8')).dependencies))addModule(name,'.')
for(const f of ['node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt','node_modules/tesseract.js/dist/tesseract.min.js.LICENSE.txt'])content.push(fs.readFileSync(f,'utf8'))
fs.writeFileSync('dist/public/licenses.txt',content.join('\n'))
