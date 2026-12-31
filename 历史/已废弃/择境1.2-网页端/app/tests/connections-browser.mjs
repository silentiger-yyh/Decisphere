import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {chromium} from 'playwright'
import {cliSource,mockEndpoint} from './connection-fixture.mts'
import {sample} from '../src/core/connections.ts'
import {Store} from '../src/server/storage.ts'
import {newDoc,asState} from '../src/core/model.ts'

fs.mkdirSync('.work',{recursive:true})
fs.mkdirSync('test-results',{recursive:true})
const dir=fs.mkdtempSync(path.resolve('.work','model-browser-'))
const cli=path.join(dir,'本机测试 CLI.mjs')
fs.writeFileSync(cli,cliSource())
const db=new Store(path.join(dir,'decisions.sqlite'),false)
const sid=db.newSpace('武汉市','多种连接验证 · 虚构')
db.save(sid,1,{title:'仅本机存档',put:[newDoc({title:'不应发出',text:'仅存本地的虚构记录'})]})
db.db.close()
process.env.DECISPHERE_PORT='18212';process.env.DECISPHERE_DATA=dir
await import('../dist/main.cjs')
const fake=await mockEndpoint()
const base='http://127.0.0.1:18212'
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'})
const p=await browser.newPage({locale:'zh-CN',viewport:{width:1350,height:940}})
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text().slice(0,250))})
const dialog=p.locator('dialog[open]').last()
const btn=(name,root=p)=>root.getByRole('button',{name,exact:true}).first()
const shot=async key=>{await p.waitForTimeout(235);await p.screenshot({path:'test-results/connection-'+key+'.png'})}
const get=async key=>(await fetch(base+'/api/'+sid+'/'+key,{headers:{'X-Decisphere':'1'}})).json()
async function width(w,h=900){
  await p.setViewportSize({width:w,height:h})
  await p.waitForTimeout(170)
  const result=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll('dialog[open],dialog[open]>.paneBody')].map(n=>n.scrollWidth-n.clientWidth)])
  assert(result.every(x=>x<2),w+' '+result.join(','))
}
async function choose(name){
  const card=dialog.locator('.modelCard').filter({has:p.locator('b').filter({hasText:name})}).first()
  await btn('用于此空间',card).click()
  await btn('确认切换',dialog).click()
  await dialog.getByText(/本空间已切换/).waitFor()
  await dialog.locator('.modelCard.chosen').filter({hasText:name}).waitFor()
}
async function probe(name){
  const card=dialog.locator('.modelCard').filter({has:p.locator('b').filter({hasText:name})}).first()
  await btn('测试连接',card).click()
  await dialog.getByText(/只发送这条虚构样本/).waitFor()
  await btn('发送虚构样本',dialog).click()
  await dialog.getByText(/项读数通过原文校验/).waitFor()
}
p.setDefaultTimeout(11500)
let ok=false
try{
  await p.goto(base+'/#intelligence')
  await btn('模型连接').click()
  await dialog.locator('.connectionTiles').first().waitFor()
  await shot('home')
  for(const w of [1024,640,390,360]){await width(w,840);if(w===390)await shot('mobile')}
  for(const kind of ['DeepSeek','通义千问','WorkBuddy','Qwen Code','DeepSeek · dsh','Ollama']){
    await dialog.locator('.connectionTiles button').filter({hasText:kind}).first().click()
    if(kind==='WorkBuddy'||kind==='Qwen Code'||kind==='DeepSeek · dsh'){
      await dialog.getByLabel('程序路径',{exact:true}).waitFor()
      if(kind==='WorkBuddy')await shot('workbuddy')
    }else await dialog.getByLabel('Base URL',{exact:true}).waitFor()
    await width(360,830)
    await btn('返回连接列表',dialog).click()
  }
  await width(1350,940)
  await dialog.locator('.connectionTiles button').filter({hasText:'通义千问'}).click()
  await shot('qwen')
  assert.equal(await dialog.getByLabel('模型 ID',{exact:true}).inputValue(),'qwen3.8-flash')
  const key='sk-browser-fictional-only-54811'
  await dialog.getByLabel('API Key',{exact:true}).fill(key)
  await dialog.getByLabel('Base URL',{exact:true}).fill(fake.base)
  assert.equal(await dialog.getByLabel('API Key',{exact:true}).inputValue(),'')
  await dialog.getByLabel('API Key',{exact:true}).fill(key)
  await dialog.getByLabel('连接名称',{exact:true}).fill('千问协议 · 回环测试')
  await btn('保存连接',dialog).click()
  await dialog.getByText(/已保存。先测试/).waitFor()
  assert.equal(fake.calls.length,0)
  assert(!JSON.stringify(await get('models')).includes(key))
  await probe('千问协议')
  assert.equal(fake.calls.length,1)
  assert.equal(fake.calls[0].body.enable_thinking,false)
  assert(!JSON.stringify(fake.calls[0].body).includes('仅存本地'))
  await choose('千问协议')
  await shot('selected')
  await btn('完成',dialog).click()
  await p.locator('.aiPanel').getByText(/千问协议/).first().waitFor()
  await btn('开启自动理解').click()
  assert((await dialog.innerText()).includes(fake.base+'/chat/completions'))
  await btn('开启自动理解',dialog).click()
  await p.getByLabel('快速投递原文').fill(sample)
  await btn('保存并理解').click()
  await p.waitForFunction(()=>document.querySelector('.aiPanel')?.innerText.includes('1 份已读'),undefined,{timeout:20000})
  assert.equal(fake.calls.length,2)
  assert.equal(fake.calls[1].authorization,'Bearer '+key)
  const snap=await get('state'),s=asState(snap.items)
  assert(s.docs.some(t=>t.ai?.model?.includes('千问协议')&&t.claims.length===2))
  assert(!s.docs.find(t=>t.title==='不应发出').ai)
  assert(!JSON.stringify(snap).includes(key))
  await shot('live')
  await btn('模型连接').click()
  await dialog.locator('.connectionTiles button').filter({hasText:'通用 CLI'}).click()
  await dialog.getByLabel('程序路径',{exact:true}).fill(cli)
  await dialog.getByLabel('连接名称',{exact:true}).fill('本机 CLI 回环验证')
  await dialog.getByLabel('模型 ID',{exact:true}).fill('example-model')
  await dialog.getByLabel('固定参数',{exact:true}).fill('--model\n{model}')
  await btn('保存连接',dialog).click()
  await probe('本机 CLI 回环验证')
  await choose('本机 CLI 回环验证')
  assert(!(await get('ai')).enabled)
  await btn('完成',dialog).click()
  await p.reload()
  await p.locator('.aiPanel').getByText(/本机 CLI 回环验证/).first().waitFor()
  assert.equal(fake.calls.length,2)
  await btn('模型连接').click()
  await choose('Codex')
  await btn('删除连接',dialog.locator('.modelCard').filter({hasText:'千问协议'})).click()
  await dialog.getByText(/同时移除此连接/).waitFor()
  await btn('删除连接',dialog).click()
  await dialog.getByText(/已删除该连接/).waitFor()
  const current=await get('models')
  assert.equal(current.profiles.length,1);assert.equal(current.selected,'codex')
  assert(!JSON.stringify(await p.evaluate(()=>localStorage)).includes(key))
  assert.deepEqual(errors,[])
  console.log('PASS 浏览器 · API 与本地 CLI 的添加、测试、使用、切换、重启保留、授权隔离、移除，含 360px')
  ok=true
}catch(e){
  await shot('error')
  console.log(errors,(await p.locator('body').innerText()).slice(-510))
  throw e
}finally{
  fake.stop()
  await browser.close()
  if(ok)await fetch(base+'/api/quit',{method:'POST',headers:{'X-Decisphere':'1',Origin:base},body:'{}'})
  else setTimeout(()=>process.exit(1),300)
}
