import { createServer } from 'node:http'
import type { IncomingMessage,ServerResponse } from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { ZodError } from 'zod'
import { Store,LocalError,MB,FILE_MAX,BUNDLE_MAX } from './storage.ts'
import { webPage } from './web.ts'
import {editions,edition,savedSearches} from './editions.ts'
import {Connections} from './connections.ts'
import {isConnection} from '../core/connections.ts'
import {IntelligenceQueue} from './ai-queue.ts'
import {aiSample} from '../core/ai-example.ts'
import {makeProfile,asState,newDoc} from '../core/model.ts'
import {importRows} from '../core/extract.ts'

const port=Number(process.env.DECISPHERE_PORT||17382)
const host='127.0.0.1:'+port
const base='http://'+host
const dir=process.env.DECISPHERE_DATA||path.join(process.env.LOCALAPPDATA||os.homedir(),'Decisphere')
const root=path.join(__dirname,'public')
fs.mkdirSync(dir,{recursive:true})
const db=new Store(path.join(dir,'decisions.sqlite'))
const models=new Connections(db)
const ai=new IntelligenceQueue(db,models)
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.wasm':'application/wasm','.txt':'text/plain; charset=utf-8','.csv':'text/csv; charset=utf-8','.woff2':'font/woff2','.ttf':'font/ttf','.bcmap':'application/octet-stream','.gz':'application/octet-stream'}
function reply(res:ServerResponse,data:unknown,status=200){
  res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'});res.end(JSON.stringify(data))
}
async function bytes(req:IncomingMessage,max:number){
  if(Number(req.headers['content-length'])>max)throw new LocalError('超出本次请求大小限制')
  const chunks:Buffer[]=[]
  let len=0
  for await(const c of req){len+=c.length;if(len>max)throw new LocalError('单次提交过大，请分批');chunks.push(c)}
  return Buffer.concat(chunks)
}
const read=async(req:IncomingMessage)=>JSON.parse((await bytes(req,45*MB)).toString('utf8')||'{}')
let closing=false
const http=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; font-src 'self' blob: data:; connect-src 'self' blob:; frame-src blob:; worker-src 'self' blob:; object-src 'none'; media-src blob: 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  try{
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==base)throw new LocalError('仅限本机应用访问',403)
    const u=new URL(req.url||'/',base)
    const route=decodeURIComponent(u.pathname)
    const post=req.method==='POST'
    if(route==='/health'&&!post)return reply(res,{app:'Decisphere',version:'1.2.0'})
    if(route.startsWith('/api/')){
      if(req.headers['x-decisphere']!=='1'||post&&req.headers.origin!==base)throw new LocalError('请在择境页面操作',403)
      if(!post&&req.method!=='GET')throw new LocalError('不支持的请求',405)
      if(!post&&route==='/api/spaces')return reply(res,{spaces:db.list(),dir})
      if(post&&route==='/api/new'){
        const b=await read(req)
        if(b.aiTrial===true||b.understand===true){
          if(isConnection(b.aiMode)){
            if(!b.fromSpace||models.selected(b.fromSpace)!==b.aiMode)throw new LocalError('模型连接已变更，请刷新后再创建空间。',409)
          }else if(!['api','chatgpt'].includes(b.aiMode))throw new LocalError('请先选择模型连接。')
        }
        if(b.aiTrial===true){
          const sid=db.transaction(()=>{
            const key=db.empty(true),p=makeProfile('武汉市','AI 试验 · 虚构资料')
            p.metrics.forEach(m=>{m.weight=0})
            p.metrics[0].limit=400;p.metrics[1].limit=3
            db.commit(key,0,{title:'创建虚构试验 · 400 万以内，至少三室，暂不设权重',put:[p]})
            if(isConnection(b.aiMode))models.use(key,b.aiMode)
            return key
          })
          ai.save(sid,1,{title:'加入两段虚构笔记',put:aiSample.map(note=>newDoc({...note,tags:['虚构']})),understand:'once',aiMode:b.aiMode})
          return reply(res,{sid})
        }
        if(b.sample===true)return reply(res,{sid:db.sample()})
        if(b.corpus===true){
          const sid=db.transaction(()=>{
            const key=db.empty(true)
            const p=makeProfile('武汉市','从零发现 · 1,200 条虚构来稿')
            p.metrics.forEach(m=>{m.weight=0;m.enabled=false})
            const rows=JSON.parse(fs.readFileSync(path.join(root,'corpus.json'),'utf8'))
            const batch=importRows(rows,asState([p]),'','虚构来稿')
            db.commit(key,0,{title:'导入 1,200 条虚构碎片 · 尚未确认任何指标',put:[p,...batch.docs]})
            return key
          })
          return reply(res,{sid})
        }
        const sid=db.newSpace(String(b.city||'武汉市').trim(),String(b.title||'我的购房决策').trim(),b.blank===true,b.budget??null,b.beds??null)
        if(b.understand===true){
          if(isConnection(b.aiMode))models.use(sid,b.aiMode)
          ai.enable(sid,b.aiMode)
        }
        return reply(res,{sid})
      }
      if(post&&route==='/api/import')return reply(res,{sid:db.importBackup(await bytes(req,BUNDLE_MAX+4*MB))})
      if(post&&route==='/api/page'){
        const b=await read(req)
        try{return reply(res,await webPage(String(b.url)))}catch(e){throw e instanceof LocalError?e:new LocalError('来源暂时不可读，请检查地址、网络或直接保存粘贴的原文')}
      }
      if(post&&route==='/api/quit'){
        await bytes(req,2048)
        closing=true;ai.close();models.close()
        res.setHeader('Connection','close')
        res.once('finish',()=>{
          http.close(()=>{db.db.close();process.exit(0)})
          http.closeIdleConnections()
        })
        reply(res,{ok:true});return
      }
      const match=route.match(/^\/api\/(space_[a-f0-9]{20})\/([a-z]+)$/)
      if(!match)throw new LocalError('没有此操作',404)
      const [,sid,op]=match
      if(op==='models'){
        db.get(sid)
        if(!post)return reply(res,models.list(sid))
        try{
          const b=JSON.parse((await bytes(req,64*1024)).toString('utf8'))
          if(b.action==='test'){
            const signal=new AbortController()
            res.once('close',()=>signal.abort())
            return reply(res,await models.test(b.id,signal.signal))
          }
          let added
          if(b.action==='add')added=await models.add(b.spec,b.key)
          else if(b.action==='choose')ai.choose(sid,b.id,b.previous)
          else if(b.action==='delete')models.drop(b.id)
          else throw new LocalError('请检查连接操作。')
          return reply(res,{...models.list(sid),added})
        }catch(e){
          throw e instanceof LocalError?e:new LocalError('未能操作模型连接，请检查输入。')
        }
      }
      if(op==='ai'){
        if(post)ai.act(sid,await read(req))
        return reply(res,await ai.status(sid,u.searchParams.get('fresh')==='1'))
      }
      if(op==='searches')return reply(res,savedSearches(db,sid,post?JSON.parse((await bytes(req,24*1024)).toString('utf8')):undefined))
      if(post&&op==='editions')return reply(res,editions(db,sid,JSON.parse((await bytes(req,8192)).toString('utf8'))))
      if(!post&&op==='edition')return reply(res,edition(db,sid,u.searchParams.get('id')||'',Number(u.searchParams.get('rev')||'')))
      if(!post&&op==='trace')return reply(res,db.references(sid,u.searchParams.get('id')||''))
      if(!post&&op==='state')return reply(res,db.publicState(sid,u.searchParams.has('rev')?Number(u.searchParams.get('rev')):undefined))
      if(!post&&op==='file'){
        const buf=db.file(sid,String(u.searchParams.get('hash')))
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment','Content-Length':buf.length});return res.end(buf)
      }
      if(!post&&op==='backup'){
        const out=db.backup(sid)
        res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename=backup.zip'});return res.end(out)
      }
      if(post&&op==='upload')return reply(res,{hash:db.upload(sid,await bytes(req,FILE_MAX))})
      if(post&&op==='change'){const b=await read(req);ai.save(sid,b.base,b.change);return reply(res,db.publicState(sid))}
      if(post&&op==='restore'){const b=await read(req);db.restore(sid,b.base,b.rev);ai.restored(sid);return reply(res,db.publicState(sid))}
      if(post&&op==='delete'){const b=await read(req);db.remove(sid,b.name,b.base);ai.removed();return reply(res,{ok:true})}
      throw new LocalError('未知接口',404)
    }
    if(post||!/^\/[a-zA-Z0-9_.\/-]*$/.test(route)||route.includes('..'))throw new LocalError('路径无效',400)
    const target=path.join(root,route==='/'?'index.html':route.slice(1))
    if(!fs.existsSync(target)||!fs.statSync(target).isFile())throw new LocalError('资源不存在',404)
    res.setHeader('Content-Type',mime[path.extname(target)]||'application/octet-stream')
    if(route.startsWith('/assets/'))res.setHeader('Cache-Control','private,max-age=3600')
    fs.createReadStream(target).on('error',()=>res.destroy()).pipe(res)
  }catch(err){
    if(res.headersSent||res.destroyed)return
    const e=err as Error
    const msg=e instanceof ZodError?'请检查输入 '+e.issues.slice(0,2).map(i=>i.path.join('.')+' '+i.message).join('，'):
      e.message.includes('SQLITE')?'本地数据库写入失败，请检查磁盘空间':e.message
    reply(res,{error:msg.slice(0,500)},e instanceof LocalError?e.status:400)
  }
})
http.on('error',e=>{console.error(e);if(!closing)db.db.close();process.exit(1)})
http.listen(port,'127.0.0.1',()=>console.log('Decisphere '+base+' · '+dir))
