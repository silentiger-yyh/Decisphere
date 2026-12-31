import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {chromium} from 'playwright'
const port=18183,base='http://127.0.0.1:'+port
fs.mkdirSync('.work',{recursive:true});fs.mkdirSync('test-results',{recursive:true})
process.env.DECISPHERE_PORT=String(port)
process.env.DECISPHERE_DATA=fs.mkdtempSync(path.resolve('.work','notes-'))
await import('../dist/main.cjs')
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'})
const p=await browser.newPage({locale:'zh-CN',viewport:{width:1350,height:910},acceptDownloads:true})
const errors=[],failures=[]
p.on('pageerror',e=>errors.push(String(e)))
p.on('request',r=>{if(!r.url().startsWith(base)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))errors.push(r.url())})
p.on('response',r=>{if(r.status()>=400)failures.push(r.url())})
p.setDefaultTimeout(5000)
const dialog=()=>p.locator('dialog[open]').last()
const btn=(x,s=p)=>s.getByRole('button',{name:x,exact:true}).first()
const hit=(x,s=p)=>btn(x,s).click()
const inside=x=>hit(x,dialog())
const nav=async x=>{await hit(x,p.locator('.sidebar'));await p.locator('h1').filter({hasText:x}).first().waitFor()}
const noDialog=()=>p.locator('dialog[open]').first().waitFor({state:'hidden'})
const get=()=>p.evaluate(async()=>await(await fetch('/api/'+localStorage.getItem('decisphere-current')+'/state',{headers:{'X-Decisphere':'1'}})).json())
const shot=async key=>{await p.waitForTimeout(110);await p.screenshot({path:'test-results/note-'+key+'.png'})}
let ok=false
try{
  await p.goto(base);await p.locator('.demoCta').click()
  await dialog().getByLabel('最高购置总成本').fill('400')
  await dialog().getByLabel('最少卧室').fill('3')
  await inside('创建并进入');await noDialog()
  await p.locator('.startBox').waitFor()
  for(const [n,cost,area] of [[701,368,102],[502,402,108]]){
    await hit('收集资料')
    await dialog().getByLabel('资料原文').fill('晴澄湾 2 栋 '+n+'室，购置总成本 '+cost+' 万，建筑面积 '+area+' 平，三室')
    await btn('检查房源与读数',dialog()).waitFor()
    if(n===701)await shot('capture')
    await inside('检查房源与读数')
    await inside('保存资料');await noDialog()
  }
  const docs=async()=>(await get()).items.filter(d=>d.type==='evidence')
  assert.equal((await get()).items.filter(e=>e.type==='entity').length,4)
  assert.equal((await docs()).length,2)
  assert((await docs()).every(d=>d.claims.length===3&&d.check==='待核实'))
  await nav('分析发现')
  await hit('集中核对')
  await dialog().locator('.reviewRow').first().waitFor()
  assert.equal(await dialog().locator('.reviewRow').count(),6)
  await p.setViewportSize({width:390,height:844})
  await shot('mobile')
  const width=await dialog().evaluate(e=>[e.scrollWidth,e.clientWidth,...Array.from(e.querySelectorAll('.reviewRow')).map(x=>x.scrollWidth-x.clientWidth)])
  assert(width[0]<=width[1]+1&&width.slice(2).every(x=>x<2),JSON.stringify(width))
  await p.setViewportSize({width:1350,height:910})
  for(let i=0;i<6;i++)await hit('核实此项',dialog())
  await inside('预览 6 项变化')
  await dialog().getByLabel(/我已逐项核对原文/).check()
  await inside('确认提交 6 项');await noDialog()
  await nav('决策总览')
  assert.match(await p.locator('.leadCopy').innerText(),/701/)
  assert.match(await p.locator('.rankEntry').last().innerText(),/已拦截/)
  await shot('board')
  console.log('PASS Edge 两条手写笔记 → 同楼两套 → 窄屏核对 → 保留分数区间、超预算拦截')
  await nav('资料库')
  await p.getByRole('button',{name:/网页来源 0/}).click()
  await hit('新增来源')
  await dialog().getByLabel('来源名称').fill('内容变化测试')
  await dialog().getByLabel('公开网页地址').fill('https://updates.example.invalid/')
  await inside('保存');await noDialog()
  let reads=0
  await p.route('**/api/page',route=>{
    reads++
    const changed=reads>2
    if(reads===4)return route.fulfill({status:400,json:{error:'本次模拟离线'}})
    return route.fulfill({status:200,json:{title:'通告',stamp:changed?'b':'a',text:changed?'下周开放时间可能变化，待核实。':'开放时间通知，暂时维持原状。',url:'https://updates.example.invalid/'}})
  })
  for(const [idx,count] of [3,3,4,4].entries()){
    const [resp]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/change')),hit('立即检查')])
    assert.equal(resp.status(),200)
    assert.equal((await docs()).length,count)
    assert.equal(reads,idx+1)
  }
  const saved=await get()
  assert.equal(saved.items.find(t=>t.type==='feed').error,'本次模拟离线')
  assert(saved.items.filter(t=>t.type==='evidence'&&t.url).every(t=>t.check==='待核实'))
  assert.deepEqual(failures,[base+'/api/page'])
  assert.deepEqual(errors,[])
  console.log('PASS 模拟来源首次获取、未变去重、变化留档、断网保留原件')
  ok=true
}catch(e){
  console.error(String(e).slice(0,620),e.stack?.slice(-310))
  console.log('页面',(await p.locator('body').innerText()).slice(-420))
  await shot('failed')
}finally{await browser.close();process.exit(ok?0:1)}
