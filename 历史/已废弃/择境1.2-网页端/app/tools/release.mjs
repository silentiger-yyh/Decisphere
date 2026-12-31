import {execFileSync,spawnSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {zipSync,unzipSync} from 'fflate'
if(process.platform!=='win32')throw Error('请在 Windows x64 打包')
const run=(cmd,args)=>execFileSync(cmd,args,{windowsHide:true,stdio:'inherit'})
run(process.execPath,['build.mjs'])
await import('./runtime.mjs')
await import('./icon.mjs')
const cs=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
run(cs,['/nologo','/target:winexe','/optimize+','/codepage:65001','/win32icon:'+path.resolve('.work/icon.ico'),'/out:'+path.resolve('.work/Decisphere.exe'),path.resolve('tools/Launcher.cs')])
const publish=path.resolve(process.env.DECISPHERE_STAGE==='1'?'.work/staged-publish':'../发布包')
const folder=path.join(publish,'择境')
const program=path.join(folder,'程序')
const generated=new Set(JSON.parse(fs.readFileSync('dist/web-outputs.json','utf8')))
const files=new Map()
function append(rel,src){files.set('择境/'+rel,src)}
function gather(src,rel){
  for(const entry of fs.readdirSync(src,{withFileTypes:true})){
    if(rel==='程序/public/chunks/'&&!generated.has('chunks/'+entry.name))continue
    const p=path.join(src,entry.name)
    if(entry.isDirectory())gather(p,rel+entry.name+'/')
    else if(entry.isFile())append(rel+entry.name,p)
  }
}
append('启动择境.exe','.work/Decisphere.exe')
append('使用说明.txt','static/使用说明.txt')
append('程序/node.exe','.work/node.exe')
append('程序/NODE-LICENSE.txt','.work/LICENSE')
append('程序/main.cjs','dist/main.cjs')
if(fs.existsSync('dist/main.cjs.LEGAL.txt'))append('程序/main.cjs.LEGAL.txt','dist/main.cjs.LEGAL.txt')
gather('dist/public','程序/public/')
const blobs={}
for(const [out,file] of files){
  const dest=path.resolve(publish,out)
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  const val=fs.readFileSync(file)
  if(!fs.existsSync(dest)||Buffer.compare(fs.readFileSync(dest),val)!==0)fs.copyFileSync(file,dest)
  blobs[out]=val
}
const zip=path.join(publish,'择境-Windows-x64.zip')
const buf=zipSync(blobs,{level:5})
fs.writeFileSync(zip,buf)
const hash=createHash('sha256').update(buf).digest('hex')
fs.writeFileSync(zip+'.sha256',hash+'  '+path.basename(zip)+'\n')
console.log('ZIP',Math.round(buf.length/1024/1024*10)/10,'MB,',files.size,'个文件',hash)
const exe=path.join(folder,'启动择境.exe')
const check=spawnSync(exe,['--check'],{windowsHide:true,timeout:20000})
if(check.status!==0)throw Error('启动自检失败 '+check.status+' '+check.stderr+' '+check.error)
console.log('启动探测通过')
