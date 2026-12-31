// Opt-in test. Runs one real Codex reading of two fictional notes, using the local login.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {chromium} from 'playwright'
import {asState,day} from '../src/core/model.ts'
import {estimate} from '../src/core/intelligence.ts'
import {analyze} from '../src/core/engine.ts'
if(process.env.DECISPHERE_LIVE_TEST!=='1')throw Error('Set DECISPHERE_LIVE_TEST=1 to use the local ChatGPT allowance on two fictional notes.')
const port=18193,base='http://127.0.0.1:'+port
fs.mkdirSync('.work',{recursive:true})
process.env.DECISPHERE_PORT=String(port)
process.env.DECISPHERE_DATA=fs.mkdtempSync(path.resolve('.work','live-'))
await import('../dist/main.cjs')
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'chrome'})
const p=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:1040}})
const errors=[]
p.on('pageerror',e=>errors.push(String(e)))
p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text().slice(0,300))})
p.setDefaultTimeout(14000)
const click=async name=>p.getByRole('button',{name,exact:true}).first().click()
const shot=async name=>p.screenshot({path:'test-results/ai-'+name+'.png',fullPage:true})
let ok=false
try{
  await p.goto(base+'/#intelligence')
  await p.getByText('ChatGPT 已登录',{exact:true}).waitFor()
  await shot('intro')
  await click('用虚构笔记实测')
  const start=Date.now()
  await click('实测两份笔记')
  await p.locator('.aiJobs').waitFor()
  await shot('running')
  await p.locator('.aiDecision,.aiJobs .lucide-triangle-alert').first().waitFor({timeout:245000})
  await p.waitForTimeout(500)
  await shot('result')
  const data=await p.evaluate(async()=>{const id=localStorage.getItem('decisphere-current');return Promise.all(['state','ai'].map(async op=>(await fetch('/api/'+id+'/'+op,{headers:{'X-Decisphere':'1'}})).json()))})
  fs.writeFileSync('.work/live-verified.json',JSON.stringify(data))
  const [snap,ai]=data
  console.log('time',Math.round((Date.now()-start)/1000),'requests',ai.requests,ai.jobs.map(j=>[j.state,j.message]))
  assert.equal(ai.provider.mode,'chatgpt')
  assert.equal(ai.requests,1)
  assert(ai.jobs.every(j=>j.state==='完成'))
  const s=asState(snap.items)
  const {result,ideas}=estimate(s,day())
  console.log('objects',s.entities.map(e=>e.name),'ideas',ideas.map(i=>i.metric.label))
  console.log('draft',result.rows.map(r=>[r.entity.name,r.gate,r.match]),'strict',analyze(s).rows.map(r=>[r.gate,r.match]))
  assert(s.docs.length===2&&s.docs.every(d=>d.ai?.model.includes('ChatGPT')))
  assert(result.rows.length>=2)
  assert(result.rows.some(r=>r.gate==='拦截'))
  assert(result.leader?.entity.name.includes('汀棠湾'))
  assert(analyze(s).rows.every(r=>r.gate==='待核'))
  assert(s.docs.every(d=>d.claims.every(c=>!c.ai||d.text.includes(c.aiQuote))))
  await p.locator('.aiCell').filter({hasText:'购置总成本'}).first().click()
  await p.getByText(/证据链 · /).first().waitFor()
  await shot('quote')
  await p.reload()
  await p.locator('.aiDecision').waitFor()
  await p.setViewportSize({width:390,height:844})
  await shot('mobile')
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  ok=true
  console.log('PASS AI real login → two notes → background discovery → evidence-backed draft → browser reload')
}catch(e){console.log('errors',errors);await shot('failure');throw e}
finally{await browser.close();if(ok)process.exit(0);else process.exitCode=1;setTimeout(()=>process.exit(1),200).unref()}
