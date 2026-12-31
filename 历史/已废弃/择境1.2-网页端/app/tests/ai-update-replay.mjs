// Verify and capture the real synthetic timeline without another network call.
import {chromium} from 'playwright'
import {Store} from '../src/server/storage.ts'
import {dropAuto} from '../src/core/intelligence.ts'
import {asState,toItems} from '../src/core/model.ts'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
const [snap]=JSON.parse(fs.readFileSync('.work/timeline-verified.json'))
const s=asState(snap.items)
assert.equal(s.profile.title,'虚构案例 · 更新前后')
assert(s.docs.length===3&&s.docs.every(d=>d.ai))
const root=fs.mkdtempSync(path.resolve('.work','update-artifacts-'))
const db=new Store(path.join(root,'decisions.sqlite'),false)
const sid=db.empty()
db.commit(sid,0,{title:'两份虚构历史资料',put:toItems({...s,docs:s.docs.slice(0,2)})})
const latest=s.docs.at(-1)
db.commit(sid,1,{title:'快速投递 1 份资料',put:[dropAuto(latest)]})
db.commit(sid,2,{title:'AI 理解 1 份资料',put:[latest]})
db.db.close()
process.env.DECISPHERE_DATA=root;process.env.DECISPHERE_PORT='18198'
await import('../dist/main.cjs')
const base='http://127.0.0.1:18198'
const browser=await chromium.launch({channel:'msedge',headless:true})
const p=await browser.newPage({locale:'zh-CN',viewport:{width:1370,height:1100}})
p.setDefaultTimeout(6000)
let ok=false
const errors=[]
p.on('pageerror',err=>errors.push(err.message))
try{
  await p.goto(base+'/#intelligence')
  await p.locator('.aiPanel').waitFor()
  await p.locator('.aiReason summary').filter({hasText:'与上一版相比'}).first().click()
  await p.mouse.move(2,2)
  const details=await p.locator('.aiDecision').innerText()
  assert.match(details,/第 1 名.*第 2 名/)
  assert.match(details,/购置总成本少7万/)
  assert.match(details,/412万 → 369万/)
  await p.locator('.aiDecision').screenshot({path:'test-results/AI-初判更新.png'})
  await p.locator('.aiCell').filter({hasText:'369万'}).first().click()
  const dlg=p.locator('dialog[open]').last()
  const text=await dlg.innerText()
  assert.match(text,/早于最近 AI 快照/)
  await p.mouse.move(2,2)
  await dlg.screenshot({path:'test-results/AI-原文核对.png'})
  await p.keyboard.press('Escape')
  await p.locator('.aiIdea').filter({hasText:'晚高峰电梯等候'}).first().getByText('指标关系图').click()
  await p.locator('.modelInspector').getByText('AI 提炼').waitFor()
  await p.mouse.move(2,2)
  await p.waitForTimeout(360)
  await p.locator('.modelGrid').screenshot({path:'test-results/AI-指标溯源.png'})
  assert.deepEqual(errors,[])
  ok=true
  console.log('PASS 复现跨期排名、7 万成本差异、旧快照和关系图')
}finally{await browser.close();if(ok)await fetch(base+'/api/quit',{method:'POST',headers:{'X-Decisphere':'1',Origin:base},body:'{}'});else setTimeout(()=>process.exit(1),400).unref()}
