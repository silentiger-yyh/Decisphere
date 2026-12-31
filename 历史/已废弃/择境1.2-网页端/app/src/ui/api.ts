import {asState,day,newDoc} from '../core/model.ts'
import type {Attachment,Feed,Item,Space,Version,State} from '../core/model.ts'
import {identify} from '../core/extract.ts'
export type Snapshot={space:Space,history:Version[],items:Item[]}
export type Workspace={spaces:Space[],dir:string}
export const urlFor=(space:string,op:string)=>'/api/'+space+'/'+op
export async function request<T=any>(path:string,body?:unknown,blob=false,signal?:AbortSignal):Promise<T>{
  const raw=body instanceof Blob
  const res=await fetch(path,{signal,method:body===undefined?'GET':'POST',headers:{'X-Decisphere':'1',...raw?{}:{'Content-Type':'application/json'}},
    body:body===undefined?undefined:raw?body:JSON.stringify(body)})
  if(!res.ok){let msg='操作没有完成';try{msg=(await res.json()).error||msg}catch{}throw Error(msg)}
  return blob?await res.blob() as T:await res.json()
}
export function download(file:Blob,name:string){
  const u=URL.createObjectURL(file)
  const a=document.createElement('a');a.href=u;a.download=name.replace(/[\\/:*?"<>|]/g,'_');a.click()
  window.setTimeout(()=>URL.revokeObjectURL(u),45000)
}
export const pageRead=(url:string)=>request<{url:string,text:string,title:string,stamp:string}>('/api/page',{url})
export const snap=(id:string,rev?:number)=>request<Snapshot>(urlFor(id,'state')+(rev?'?rev='+rev:''))
export async function upload(sid:string,file:File):Promise<Attachment>{
  if(!file.size||file.size>40*1024**2)throw Error(file.name+' 为空或大于 40 MB')
  const result=await request<{hash:string}>(urlFor(sid,'upload'),file)
  return {hash:result.hash,name:file.name,size:file.size,mime:file.type}
}
export async function fetchFile(sid:string,a:Attachment){
  const b=await request<Blob>(urlFor(sid,'file?hash='+a.hash),undefined,true)
  return b.slice(0,b.size,/^(?:image\/(png|jpeg|gif|webp|bmp)|video\/(mp4|webm)|audio\/(mpeg|wav|mp4|ogg|webm)|application\/pdf)$/.test(a.mime)?a.mime:'application/octet-stream')
}
export async function checkFeed(feed:Feed,s:State){
  const now=Date.now()
  try{
    const pg=await pageRead(feed.url)
    const next={...feed,last:now,lastSuccess:now,stamp:pg.stamp,error:''}
    if(feed.stamp===pg.stamp)return {feed:next,doc:null}
    if(!feed.stamp){
      const prior=s.docs.filter(d=>d.url&&d.url.split('#')[0]===feed.url.split('#')[0]).sort((a,b)=>b.addedAt-a.addedAt)[0]
      if(prior&&prior.text===pg.text)return {feed:next,doc:null}
    }
    const doc=newDoc({text:pg.text,source:feed.name,title:(feed.name+' · '+pg.title).slice(0,220),url:feed.url,
      targets:feed.target?[feed.target]:[],tags:['来源更新'],origin:feed.id,date:'',channel:'网页摘录',
      memo:'自动快照只记录收集日。请核实原文中的发生日和口径。'})
    const found=identify(doc,s.entities,s.profile)
    return {feed:next,doc:{...doc,...found}}
  }catch(e){return {feed:{...feed,last:now,error:(e as Error).message.slice(0,230)},doc:null}}
}
export const safeURL=(raw:string)=>/^https?:\/\/[^/\s]/i.test(raw)?raw:undefined
