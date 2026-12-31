import React,{useEffect,useRef,useState} from 'react'
import {FileUp,Paperclip,Sparkles,X} from 'lucide-react'
import {newDoc,day} from '../core/model.ts'
import type {Evidence} from '../core/model.ts'
import {Btn,IconBtn,Note,chars,classes,useApp} from './shared.tsx'
import {readingText} from './files.ts'
import {pageRead,upload} from './api.ts'

export function QuickIntake(){
  const {ai,space,busy,notify,save,open}=useApp()
  const input=useRef<HTMLInputElement>(null)
  const live=useRef(true)
  const [text,T]=useState(''),[status,Q]=useState(''),[drag,D]=useState(false),[errors,E]=useState<string[]>([])
  const [files,F]=useState<File[]>([])
  const [date,Y]=useState(day())
  const [dateSet,setDate]=useState(false)
  useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
  const disabled=busy||!!status||!ai?.enabled
  function add(next:File[]){
    if(disabled)return
    if(files.length+next.length>50){notify('快速投递每次最多选 50 个文件。更大的表格可直接批量导入。',true);return}
    F([...files,...next])
  }
  async function send(){
    if(disabled||(!text.trim()&&!files.length))return
    if(!date)return notify('请指定资料日期，或使用常规收集入口保留日期待核。',true)
    const docs:Evidence[]=[],errors:string[]=[],remain:File[]=[]
    const alive=()=>live.current&&localStorage.getItem('decisphere-current')===space.id
    const progress=(m:string)=>{if(live.current)Q(m)}
    let size=0
    E([])
    try{
      if(text.trim()){
        const raw=text.trim()
        const d=newDoc({date,title:chars(raw.split('\n')[0],55),text})
        if(/^https?:\/\/\S+$/i.test(raw)){
          Q('读取你提供的公开网页…')
          if(!dateSet)d.date=''
          d.text='';d.url=raw;d.channel='网页摘录';d.source='网页链接'
          try{
            const page=await pageRead(raw)
            d.text=page.text;d.title=page.title||d.title;d.source=new URL(page.url).hostname;d.origin=page.url.slice(0,235)
          }catch{errors.push('已保存链接，未取得网页正文。可打开原件补充网页摘录。')}
        }
        if(d.text.length>1500000||d.url.length>4096)return notify('单份正文或链接过长，请拆分后再投递。',true)
        docs.push(d)
        size+=d.text.length
      }
      for(const [i,file] of files.entries()){
        if(!alive())return
        progress('保存文件 '+(i+1)+' / '+files.length+' · '+file.name)
        try{
          const attachment=await upload(space.id,file)
          const d=newDoc({title:file.name.slice(0,235),source:file.name.slice(0,200),channel:'导入资料',files:[attachment],date})
          try{
            const r=await readingText(file,m=>progress((i+1)+' / '+files.length+' · '+m),true)
            d.text=r.text
            d.memo=r.note
            if(d.text.length>1000000){
              d.text=d.text.slice(0,1000000)
              d.memo+=' 原件完整保存，已截取前 100 万字符。'
            }
            if(r.note&&(!r.text||r.note.includes('仅')||r.note.includes('前 ')))errors.push(file.name+' · '+d.memo)
          }catch{d.memo='已保存原件，未提取到文字。';errors.push(file.name+' · 可打开原件补充说明或重新识别。')}
          if(size+d.text.length>5500000){
            errors.push(file.name+' · 总正文过长，本轮没有加入，稍后可单独保存。')
            remain.push(file);continue
          }
          size+=d.text.length
          docs.push(d)
        }catch(e){remain.push(file);errors.push(file.name+' · '+(e as Error).message)}
      }
      if(!alive())return
      if(!docs.length){E(errors);return}
      Q('写入本机资料库…')
      const count=docs.filter(d=>d.text.trim()).length
      const stored=await save({title:'快速投递 '+docs.length+' 份资料',put:docs},
        count?'已保存 '+docs.length+' 份，'+count+' 份有正文，可在下方查看进度。':'已保存原件，需补充可读正文。')
      if(stored&&alive()){F(remain);T('');E(errors)}
    }catch(e){if(live.current)notify((e as Error).message,true)}
    finally{if(live.current)Q('')}
  }
  return <div className={classes('aiDrop',drag&&'over')} onDragOver={e=>{e.preventDefault();D(true)}} onDragLeave={()=>D(false)} onDrop={e=>{
    e.preventDefault();D(false)
    if(e.dataTransfer.files.length)add(Array.from(e.dataTransfer.files))
    else if(!disabled)T([text,e.dataTransfer.getData('text/plain')].filter(Boolean).join('\n'))
  }}>
    <textarea rows={2} disabled={!!status} value={text} aria-label="快速投递原文" placeholder="粘贴聊天、笔记、单个公开网页地址或截图，也可同时拖入多份文件…" onChange={e=>T(e.target.value)}
      onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();add(Array.from(e.clipboardData.files))}}}
      onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();void send()}}}/>
    <input ref={input} aria-label="选取多份原件" type="file" multiple hidden onChange={e=>{add(Array.from(e.target.files||[]));e.target.value=''}}/>
    {!!files.length&&<div className="row wrap tight">{files.map((f,i)=><span key={i} className="aiAttachment"><Paperclip size={13}/>{chars(f.name,37)}<IconBtn label={'移除 '+f.name} sm icon={X} disabled={!!status} onClick={()=>F(files.filter((_,j)=>i!==j))}/></span>)}</div>}
    <div className="between wrap"><div className="row wrap tight">
      <Btn sm icon={FileUp} disabled={disabled} onClick={()=>input.current?.click()}>添加文件</Btn>
      <input type="date" aria-label="快速投递日期" value={date} disabled={!!status} onChange={e=>{Y(e.target.value);setDate(true)}}/>
      <Btn kind="text" sm disabled={!!status} onClick={()=>open('doc')}>详细收集</Btn></div>
      <Btn kind="primary" icon={Sparkles} disabled={disabled||(!text.trim()&&!files.length)} loading={!!status} onClick={send}>保存并理解{files.length?' '+(files.length+Number(!!text.trim()))+' 份':''}</Btn></div>
    <small>{status||'每个文件单独立档，文本另存一份。单独粘贴网址会联网取正文。仅发送文字与必要上下文，发送前请脱敏。'}</small>
    {errors.length>0&&<Note tone="warn"><span className="pre">{errors.join('\n')}</span></Note>}
  </div>
}
