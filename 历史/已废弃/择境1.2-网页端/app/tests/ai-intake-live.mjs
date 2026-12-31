// Optional integration test with two fictional .txt notes, one request through an existing ChatGPT login.
import {chromium} from 'playwright'
import {asState,day} from '../src/core/model.ts'
import {estimate} from '../src/core/intelligence.ts'
import {analyze} from '../src/core/engine.ts'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
if(process.env.DECISPHERE_LIVE_TEST!=='1')throw Error('Use DECISPHERE_LIVE_TEST=1 for the opt-in synthetic test.')
fs.mkdirSync('.work',{recursive:true})
process.env.DECISPHERE_PORT='18194'
process.env.DECISPHERE_DATA=fs.mkdtempSync(path.resolve('.work','intake-live-'))
const base='http://127.0.0.1:18194'
await import('../dist/main.cjs')
const browser=await chromium.launch({channel:'msedge',headless:true})
const p=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:1010}})
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,270))})
p.setDefaultTimeout(11500)
const shot=async n=>p.screenshot({path:'test-results/intake-'+n+'.png',fullPage:true})
const btn=(name,root=p)=>root.getByRole('button',{name,exact:true}).first()
const dialog=p.locator('dialog[open]').last()
const txt=(name,s)=>({name,mimeType:'text/plain',buffer:Buffer.from(s)})
let ok=false
try{
  await p.goto(base)
  await p.locator('.demoCta').click()
  await dialog.getByText('ChatGPT 已登录',{exact:true}).waitFor()
  await dialog.getByLabel('空间名称').fill('虚构 · 真实投递测试')
  await dialog.getByLabel('最高购置总成本').fill('380')
  await btn('从零发现指标',dialog).click()
  await dialog.getByLabel('为这个空间开启自动理解').check()
  await btn('创建并进入',dialog).click()
  await dialog.waitFor({state:'hidden'})
  await btn('AI 研判',p.locator('.sidebar')).click()
  const pick=p.getByLabel('选取多份原件')
  await pick.setInputFiles([
    txt('虚构中介单页.txt','绛竹湾业主自售这套二手房，房号暂未公开。挂牌价 329 万，购置总成本 348 万。建筑面积 101 平方米，三室。绛竹湾西门到拾光站步行实测 9 分钟。'),
    txt('虚构购房笔记.txt','松果庭 8 栋 702 室，购置总成本 393 万，建筑面积 110 平方米，三室。松果庭北门到拾光站步行实测 18 分钟。中介说未来新出入口开通后只要 5 分钟，还没证实。')
  ])
  await shot('ready')
  const start=Date.now()
  await btn('保存并理解 2 份').click()
  await p.locator('.aiJobs').waitFor()
  await shot('working')
  await p.locator('.aiDecision,.aiJobs .lucide-triangle-alert').first().waitFor({timeout:248000})
  await p.waitForTimeout(460)
  const snapshot=await p.evaluate(async()=>{
    const k=localStorage.getItem('decisphere-current')
    return Promise.all(['state','ai'].map(async op=>(await fetch('/api/'+k+'/'+op,{headers:{'X-Decisphere':'1'}})).json()))
  })
  fs.writeFileSync('.work/intake-verified.json',JSON.stringify(snapshot,null,2))
  const [snap,ai]=snapshot
  const s=asState(snap.items)
  const {result}=estimate(s,day())
  console.log('time',Math.round((Date.now()-start)/1000),'requests',ai.requests,ai.jobs.map(j=>[j.state,j.message]))
  console.log('draft',result.rows.map(r=>[r.entity.name,r.gate,r.match]),'strict',analyze(s).rows.map(r=>[r.gate,r.match]))
  console.log('claims',s.docs.map(d=>d.claims.map(c=>[c.label,c.value,c.nature])))
  await shot('complete')
  assert.equal(ai.requests,1)
  assert.equal(ai.enabled,true)
  assert.equal(s.docs.length,2)
  assert(!snap.space.demo)
  assert(s.docs.every(d=>d.ai&&d.files.length===1&&d.claims.every(c=>!c.ai||d.text.includes(c.aiQuote))))
  assert(result.leader?.entity.name.includes('绛竹湾'))
  assert(result.rows.some(r=>r.gate==='拦截'&&r.entity.name.includes('松果庭')))
  assert(analyze(s).rows.every(r=>r.gate==='待核'))
  assert(!s.docs.some(d=>d.claims.some(c=>c.value===5&&!c.condition&&c.nature==='事实')))
  await p.reload()
  await p.locator('.aiDecision').waitFor()
  await btn('关闭自动理解').click()
  await btn('关闭并停止',dialog).click()
  await btn('开启自动理解').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS 从零建立空间 → 多文件自动理解 → 匿名挂牌和门牌 → 刷新与停用')
  ok=true
}catch(e){await shot('failed');console.error(e.message,errors)}
finally{await browser.close();await fetch(base+'/api/quit',{method:'POST',headers:{'X-Decisphere':'1',Origin:base},body:'{}'});if(!ok)process.exit(1)}
