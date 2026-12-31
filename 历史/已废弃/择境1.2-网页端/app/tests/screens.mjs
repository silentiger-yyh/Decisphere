import fs from 'node:fs'
import path from 'node:path'
import {chromium} from 'playwright'
process.env.DECISPHERE_PORT='18174'
process.env.DECISPHERE_DATA=path.resolve('.work/screens')
await import('../dist/main.cjs')
const url='http://127.0.0.1:'+process.env.DECISPHERE_PORT
fs.mkdirSync('test-results',{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})
const errors=[]
const page=await browser.newPage({viewport:{width:1440,height:980},deviceScaleFactor:1,locale:'zh-CN'})
page.on('pageerror',e=>errors.push(String(e)))
page.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.type()+' '+m.text().slice(0,280))})
page.setDefaultTimeout(6000)
const routes=['board','model','compare','clues','library','objects','family','history','settings']
try{
for(const width of (process.env.WIDTHS||'1440,390').split(',').map(Number)){
  await page.setViewportSize({width,height:width>800?980:844})
  for(const route of (process.env.ROUTES||routes.join(',')).split(',')){
    await page.goto(url+'/#'+route)
    await page.locator('h1').first().waitFor()
    await page.waitForTimeout(240)
    const capture=async key=>{
      const info=await page.evaluate(()=>({w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,issues:[...document.querySelectorAll('button,span,input,select,small,h2,.muted,.score,.rankName,.levelHeader')].filter(n=>n.clientWidth>0&&n.scrollWidth-n.clientWidth>5).slice(0,5).map(n=>n.className+' '+n.textContent.slice(0,15)+' '+(n.scrollWidth-n.clientWidth))}))
      console.log(key,width,info.w,info.h,JSON.stringify(info.issues))
      await page.screenshot({path:'test-results/'+key+'-'+width+'.png',fullPage:true,animations:'disabled'})
    }
    await capture(route)
    if(route==='model')for(const [view,key] of [['地理空间','geo'],['决策空间','scatter']]){
      await page.getByRole('button',{name:view,exact:true}).click()
      await page.waitForTimeout(90);await capture(key)
    }
    if(route==='board'){
      await page.locator('.leadFooter .btn').first().click()
      await page.waitForTimeout(150)
      await capture('detail')
      await page.locator('dialog .cellRow').first().click()
      await page.waitForTimeout(180);await capture('cell')
    }
  }
}
}catch(e){errors.push(String(e));await page.screenshot({path:'test-results/fail.png'});console.log((await page.locator('body').innerText()).slice(0,300))}
await browser.close()
console.log('ERRORS',errors.slice(0,12))
process.exit(errors.length?1:0)
