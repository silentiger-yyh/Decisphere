// One optional, real packaged-app update on a synthetic copy of the prior ai-live run.
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import {spawn} from 'node:child_process'
import {chromium} from 'playwright'
import {Store} from '../src/server/storage.ts'
import {asState,day,toItems} from '../src/core/model.ts'
import {estimate} from '../src/core/intelligence.ts'
import {analyze} from '../src/core/engine.ts'
import {aiSample} from '../src/core/ai-example.ts'
if(process.env.DECISPHERE_LIVE_TEST!=='1')throw Error('Enable only for a single synthetic request through ChatGPT.')
const [prior]=JSON.parse(fs.readFileSync('.work/live-verified.json'))
assert(prior.space.demo)
const s=asState(prior.items)
assert(s.docs.length===2&&s.docs.every(d=>d.tags.includes('虚构')&&aiSample.some(p=>p.text===d.text)))
const root=fs.mkdtempSync(path.resolve('.work','timeline-'))
const db=new Store(path.join(root,'decisions.sqlite'),false)
const sid=db.empty()
s.profile.title='虚构案例 · 更新前后'
for(const doc of s.docs){doc.date=day(-2);doc.addedAt-=2*86400000}
db.commit(sid,0,{title:'两份虚构历史阅读记录',put:toItems(s)})
db.db.close()
const was=estimate(s,day()).result
const target=was.rows.find(r=>r.entity.name.includes('雾岚庭'))
assert(target?.gate==='拦截'&&was.leader?.entity.name.includes('汀棠湾'))
const port=18195,base='http://127.0.0.1:'+port
const binary=path.resolve('../发布包/择境/启动择境.exe')
const proc=spawn(binary,['--serve'],{windowsHide:true,env:{...process.env,DECISPHERE_PORT:''+port,DECISPHERE_DATA:root,NODE_PATH:'',NODE_OPTIONS:'',CODEX_APP_RUNTIME_CLI_PATH:'',PATH:process.env.WINDIR+'\\System32'}})
const browser=await chromium.launch({channel:'msedge',headless:true})
const p=await browser.newPage({locale:'zh-CN',viewport:{width:1450,height:1120}})
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
p.setDefaultTimeout(10000)
const shot=async name=>p.screenshot({path:'test-results/timeline-'+name+'.png',fullPage:true})
const get=async op=>(await fetch(base+'/api/'+sid+'/'+op,{headers:{'X-Decisphere':'1'}})).json()
const click=async name=>p.getByRole('button',{name,exact:true}).first().click()
const delta=ms=>new Promise(ok=>setTimeout(ok,ms))
let running=false
try{
  for(let i=0;i<60;i++){
    try{const h=await (await fetch(base+'/health')).json();if(h.version==='1.2.0'){running=true;break}}catch{}
    await delta(150)
  }
  assert(running)
  assert.equal((await get('ai')).provider.mode,'chatgpt')
  await p.goto(base+'/#intelligence')
  await p.locator('.aiPanel').waitFor()
  await click('开启自动理解')
  await p.locator('dialog[open]').last().getByRole('button',{name:'开启自动理解'}).click()
  await p.getByLabel('快速投递原文').fill('雾岚庭 5 号楼 801 室，今天拿到了重新核算的税费和服务费用明细。最新购置总成本 369 万，包含房款、税费和中介费。')
  const start=Date.now()
  await click('保存并理解')
  await p.locator('.aiJobs').waitFor()
  await p.locator('.aiJobs').waitFor({state:'detached',timeout:225000})
  await p.locator('.aiRead').nth(2).waitFor()
  await p.waitForTimeout(350)
  const snap=await get('state'),q=await get('ai')
  fs.writeFileSync('.work/timeline-verified.json',JSON.stringify([snap,q],null,2))
  const after=asState(snap.items)
  const draft=estimate(after,day()).result
  console.log('elapsed',Math.round((Date.now()-start)/1000),'requests',q.requests)
  console.log('before',was.rows.map(r=>[r.entity.name,r.match,r.gate]),'after',draft.rows.map(r=>[r.entity.name,r.match,r.gate]))
  console.log('last',after.docs.at(-1).ai?.summary,'omitted',after.docs.at(-1).ai?.omitted)
  await shot('after')
  assert.equal(q.requests,1)
  assert.equal(after.docs.length,3)
  assert.equal(after.entities.filter(e=>e.kind==='房源').length,2)
  assert.equal(draft.leader?.entity.id,target.entity.id)
  const cost=draft.leader.cells.find(c=>c.metric.key==='cost')
  assert.equal(cost.val,369)
  assert.equal(cost.refs.length,2)
  assert.equal(cost.refs.find(r=>r.claim.value===412).skip,'早于最近 AI 快照，仅在初判中让位')
  assert(analyze(after).rows.every(r=>r.gate==='待核'))
  const diff=p.locator('.aiReason summary').filter({hasText:'与上一版相比'})
  await diff.first().click()
  await shot('diff')
  await p.locator('.aiCell').filter({hasText:'369万'}).first().click()
  const text=await p.locator('dialog[open]').last().innerText()
  assert(text.includes('369')&&text.includes('412')&&text.includes('早于最近 AI 快照'))
  await shot('source')
  assert.deepEqual(errors,[])
  console.log('PASS 已发布 EXE：自然语言补充 → 号楼与栋归一 → 保留旧快照 → 改变初判首选 → 核对公式与历史引文')
}catch(e){await shot('failure');console.error(errors);throw e}
finally{
  await browser.close()
  if(running)await fetch(base+'/api/quit',{method:'POST',headers:{Origin:base,'X-Decisphere':'1'},body:'{}'})
  if(proc.exitCode===null)await new Promise(resolve=>proc.once('exit',resolve))
}
