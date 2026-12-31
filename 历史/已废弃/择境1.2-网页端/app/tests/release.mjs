import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {chromium} from 'playwright'
import {mockEndpoint,cliSource} from './connection-fixture.mts'
import {emptyFilters} from '../src/core/archive.ts'
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'Decisphere Release 测试-'))
const file=path.resolve(process.env.DECISPHERE_STAGE==='1'?'.work/staged-publish':'../发布包','择境-Windows-x64.zip')
const content=fs.readFileSync(file)
assert.equal(createHash('sha256').update(content).digest('hex'),fs.readFileSync(file+'.sha256','utf8').trim().split(' ')[0])
const list=unzipSync(content)
const root='择境/程序/public/'
for(const rel of ['app.js','app.css','index.html','licenses.txt','assets/pdf/pdf.worker.min.mjs','assets/ocr/tesseract-core-lstm.wasm.js','assets/ocr/chi_sim.traineddata.gz'])assert(list[root+rel]?.length,rel)
assert.equal(JSON.parse(Buffer.from(list[root+'corpus.json']).toString()).length,1200)
console.log('PASS 安装包校验、离线资源与研究样本')
for(const [rel,body] of Object.entries(list)){
  const out=path.resolve(folder,rel)
  assert(out.startsWith(folder+path.sep))
  assert(!rel.endsWith('.sqlite')&&!rel.includes('node_modules')&&!rel.includes('test-results'))
  fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,body)
}
const binary=path.join(folder,'择境','启动择境.exe')
const data=path.join(folder,'user test','本地资料')
const port=18187,url='http://127.0.0.1:'+port
const run=()=>spawn(binary,['--serve'],{cwd:folder,windowsHide:true,env:{...process.env,DECISPHERE_PORT:String(port),DECISPHERE_DATA:data,NODE_PATH:'',NODE_OPTIONS:'',CODEX_APP_RUNTIME_CLI_PATH:'',PATH:process.env.WINDIR+'\\System32'}})
const delay=(ms)=>new Promise(r=>setTimeout(r,ms))
async function ready(){
  for(let i=0;i<70;i++){
    try{const r=await fetch(url+'/health');if((await r.json()).app==='Decisphere')return}catch{}
    await delay(120)
  }
  throw Error('解压启动超时')
}
async function quit(){
  return fetch(url+'/api/quit',{method:'POST',headers:{Origin:url,'X-Decisphere':'1'},body:'{}'})
}
async function waitEnd(proc){
  const t=Date.now()
  while(proc.exitCode===null&&Date.now()-t<10000)await delay(80)
  assert.equal(proc.exitCode,0)
  console.log('PASS 关闭服务',Date.now()-t,'ms')
}
const browser=await chromium.launch({channel:'msedge',headless:true})
const fake=await mockEndpoint()
let proc
try{
  proc=run()
  await ready()
  const p=await browser.newPage({locale:'zh-CN'})
  p.setDefaultTimeout(8000)
  await p.goto(url)
  await p.locator('.leadCopy h2').waitFor()
  assert.match(await p.locator('.leadCopy h2').innerText(),/竹笛湾/)
  console.log('PASS 独立解压运行，Edge 验证示例')
  const opts={method:'POST',headers:{Origin:url,'X-Decisphere':'1'},body:JSON.stringify({city:'武汉市',title:'重启后仍保留'})}
  const sid=(await(await fetch(url+'/api/new',opts)).json()).sid
  assert(sid)
  const health=await (await fetch(url+'/health')).json()
  assert.equal(health.version,'1.2.0')
  const ai=await (await fetch(url+'/api/'+sid+'/ai',{headers:{'X-Decisphere':'1'}})).json()
  assert.equal(ai.enabled,false)
  assert.equal(ai.requests,0)
  if(process.env.DECISPHERE_CHECK_LOGIN==='1')assert.equal(ai.provider.mode,'chatgpt')
  const models=async payload=>{
    const res=await fetch(url+'/api/'+sid+'/models',{method:'POST',headers:{Origin:url,'X-Decisphere':'1'},body:JSON.stringify(payload)})
    const x=await res.json()
    assert(res.ok,x.error)
    return x
  }
  const {subset,...conditions}=emptyFilters
  const saved=await fetch(url+'/api/'+sid+'/searches',{method:'POST',headers:{Origin:url,'X-Decisphere':'1'},body:JSON.stringify({action:'save',name:'价格回看',conditions:{...conditions,metric:'quote',basis:'发生日'}})})
  assert.equal((await saved.json())[0].name,'价格回看')
  const key='sk-dummy-package-only-1234'
  const apiId=(await models({action:'add',spec:{kind:'compatible',name:'回环测试',model:'mock',base:fake.base,noThinking:false,format:'json_object'},key})).added
  const file=path.join(folder,'离线程序测试.mjs')
  fs.writeFileSync(file,cliSource(),'utf8')
  const cliId=(await models({action:'add',spec:{kind:'cli',name:'程序测试',model:'',path:file,args:[]}})).added
  assert.equal(fake.calls.length,0)
  await p.getByRole('button',{name:'AI 研判',exact:true}).first().click()
  await p.locator('.aiPanel').waitFor()
  assert(await p.getByText('开启自动理解',{exact:true}).count())
  console.log('PASS 独立启动状态检查 · '+ai.provider.message+' · 个人空间默认未授权')
  await p.getByRole('button',{name:'空间与数据',exact:true}).first().click()
  await p.getByRole('button',{name:'停止服务',exact:true}).click()
  await p.locator('dialog').getByRole('button',{name:'停止服务',exact:true}).click()
  await p.getByText('择境已停止',{exact:false}).waitFor()
  await waitEnd(proc)
  proc=run();await ready()
  const spaces=await(await fetch(url+'/api/spaces',{headers:{'X-Decisphere':'1'}})).json()
  assert(spaces.spaces.find(x=>x.id===sid&&x.name==='重启后仍保留'))
  assert.equal(spaces.dir,data)
  const after=await(await fetch(url+'/api/'+sid+'/searches',{headers:{'X-Decisphere':'1'}})).json()
  assert.equal(after[0].conditions.metric,'quote')
  assert.equal(after[0].conditions.basis,'发生日')
  assert.equal(spaces.spaces.find(x=>x.id===sid).rev,1)
  console.log('PASS 重启持久化、常用筛选与数据目录隔离')
  assert.equal((await models({action:'test',id:apiId})).count,2)
  assert.equal((await models({action:'test',id:cliId})).count,2)
  assert.equal(fake.calls.length,1)
  assert.equal(fake.calls[0].authorization,'Bearer '+key)
  console.log('PASS 独立发布包重启后本机密钥解密、兼容服务及 CLI 完整阅读与校验')
  await p.goto(url)
  await p.locator('.leadCopy h2').waitFor()
  await p.close()
  await quit()
  await waitEnd(proc)
  console.log('验证完成，发布文件',Object.keys(list).length)
}finally{
  fake.stop()
  await browser.close()
  if(proc?.exitCode===null)await quit().catch(()=>{})
}
