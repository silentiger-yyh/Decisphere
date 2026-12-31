import {chromium} from 'playwright'
import fs from 'node:fs'
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const p=await browser.newPage()
  const icon=fs.readFileSync('static/logo.svg','utf8')
  const sizes=[16,24,32,48,64,128,256]
  const head=Buffer.alloc(6+16*sizes.length);head.writeUInt16LE(1,2);head.writeUInt16LE(sizes.length,4)
  const images=[]
  let off=head.length
  for(const [i,size] of sizes.entries()){
    await p.setViewportSize({width:size,height:size})
    await p.setContent('<style>body{margin:0}svg{width:100%;height:100%;display:block}</style>'+icon)
    const img=await p.screenshot({omitBackground:true})
    const j=6+i*16
    head[j]=head[j+1]=size%256;head.writeUInt16LE(1,j+4);head.writeUInt16LE(32,j+6)
    head.writeUInt32LE(img.length,j+8);head.writeUInt32LE(off,j+12)
    off+=img.length;images.push(img)
  }
  fs.writeFileSync('.work/icon.ico',Buffer.concat([head,...images]))
}finally{await browser.close()}
