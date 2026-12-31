// Inspect the exact synthetic trial from ai-live.mjs without a second model request.
import {Store} from '../src/server/storage.ts'
import {chromium} from 'playwright'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const [snap]=JSON.parse(fs.readFileSync('.work/live-verified.json'))
assert(snap.space.demo&&snap.items.filter(t=>t.type==='evidence').every(d=>d.tags.includes('虚构')))
const root=fs.mkdtempSync(path.resolve('.work','test-ui-'))
const db=new Store(path.join(root,'decisions.sqlite'),false)
const sid=db.empty(true)
db.commit(sid,0,{title:'回放虚构试验',put:snap.items})
db.db.close()
process.env.DECISPHERE_DATA=root;process.env.DECISPHERE_PORT='18196'
await import('../dist/main.cjs')
const base='http://127.0.0.1:18196'
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'chrome'})
const p=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:980}})
const errors=[]
p.on('pageerror',e=>errors.push(String(e)))
p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text().slice(0,300))})
p.setDefaultTimeout(7000)
const shot=async key=>{await p.waitForTimeout(120);await p.screenshot({path:'test-results/ai-style-'+key+'.png',fullPage:true})}
let ok=false
try{
  await p.goto(base+'/#intelligence')
  await p.locator('.aiPanel').waitFor()
  for(const width of [1440,1120,820,414,360]){
    await p.setViewportSize({width,height:960})
    await shot(width)
    const overflow=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,[...document.querySelectorAll('main *')].filter(n=>n.getBoundingClientRect().right>innerWidth+1).slice(0,4).map(n=>n.className)])
    console.log(width,overflow)
    assert(!overflow[0])
  }
  await p.setViewportSize({width:1440,height:1000})
  await p.locator('.aiCell').filter({hasText:'购置总成本'}).first().click()
  await shot('quote')
  await p.keyboard.press('Escape')
  await p.getByLabel('AI 分析层级').selectOption('楼栋')
  await shot('building')
  await p.locator('.aiRead .docLink').first().click()
  await shot('doc')
  await p.keyboard.press('Escape')
  await p.locator('.aiRank .btn').filter({hasText:'三维关系'}).first().click()
  await p.waitForTimeout(620);await shot('model')
  await p.locator('.navLink[aria-label="决策总览"]').click()
  await shot('board')
  await p.locator('.aiJump').click()
  await p.locator('.aiDecision').waitFor()
  await p.locator('.aiIdea').filter({hasText:'晚高峰电梯等候'}).first().getByText('指标关系图').click()
  await p.locator('.modelInspector').getByText('AI 提炼').waitFor()
  await p.waitForTimeout(420);await shot('topic')
  assert((await p.locator('.modelInspector').innerText()).includes('2 条可用读数'))
  await p.getByText('返回 AI 研判').click()
  await p.locator('.aiRank .btn').filter({hasText:'核实原文'}).first().click()
  await shot('review')
  console.log(errors);assert.deepEqual(errors,[]);ok=true
}finally{await browser.close();if(!ok){setTimeout(()=>process.exit(1),400).unref()}else await fetch(base+'/api/quit',{method:'POST',headers:{Origin:base,'X-Decisphere':'1'},body:'{}'})}
