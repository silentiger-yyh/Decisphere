import React,{useEffect,useMemo,useState} from 'react'
import {Archive,Bookmark,BookmarkPlus,X,Clock3,FileText,History,Paperclip,Search} from 'lucide-react'
import {collectionDate,recordChanges,terms,reviewDate} from '../core/archive.ts'
import type {Edition,SavedSearch,Filters,SearchConditions} from '../core/archive.ts'
import type {Evidence} from '../core/model.ts'
import {fmt} from '../core/model.ts'
import {claimCheck,groupSources,reasonInactive} from '../core/engine.ts'
import {Btn,CheckTag,Empty,Field,More,Note,Pane,Pick,SearchBox,Switch,Tag,Toggle,chars,classes,useApp} from './shared.tsx'
import {request,urlFor} from './api.ts'

export function Marked({text,query}:{text:string,query:string[]}){
  if(!query.length)return <>{text}</>
  const needles=query.slice(0,24).filter(t=>t.length<125).sort((a,b)=>b.length-a.length)
  if(!needles.length)return <>{text}</>
  const rx=new RegExp('('+needles.map(t=>t.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&')).join('|')+')','ig')
  return <>{text.split(rx).map((v,i)=>i%2?<mark key={i}>{v}</mark>:v)}</>
}
const when=(n:number)=>new Date(n).toLocaleString('zh-CN',{hour12:false})
function Editions({id,q,removed}:{id?:string,q:string,removed:boolean}){
  const {open,space}=useApp()
  const [rows,set]=useState<Edition[]>([]),[next,more]=useState(0)
  const [pending,wait]=useState(true),[error,fail]=useState('')
  const load=async(cursor=0,signal?:AbortSignal)=>{
    wait(true);fail('')
    try{
      const batch=await request<{results:Edition[],next:number}>(urlFor(space.id,'editions'),{id,q,removed,cursor},false,signal)
      if(signal?.aborted)return
      set(old=>cursor?[...old,...batch.results]:batch.results);more(batch.next)
    }catch(e){if(!signal?.aborted)fail((e as Error).message)}
    finally{if(!signal?.aborted)wait(false)}
  }
  useEffect(()=>{
    const c=new AbortController()
    void load(0,c.signal)
    return()=>c.abort()
  },[space.id,space.rev,id,q,removed])
  const query=terms(q)
  return <div className="stack tight">
    {error&&<Note tone="warn">{error}</Note>}
    {!pending&&!rows.length&&!error&&<Empty title="没有命中的历史原文" body="可试试更短的关键词，或取消仅看已移除。"/>}
    {rows.map(t=><button className="archiveHit" key={t.rev+'-'+t.id} onClick={()=>open('edition',t.id,t)}>
      <div className="row wrap tight"><Tag tone="green">v{t.rev}</Tag><b><Marked text={chars(t.title,68)} query={query}/></b>
        {t.removed&&<Tag>已移除</Tag>}{t.off&&<Tag tone="amber">当时无效</Tag>}<CheckTag value={t.check}/></div>
      <small>{when(t.at)} · {chars(t.action,72)}</small>
      <p><Marked text={t.preview||t.source} query={query}/></p>
    </button>)}
    {pending?<small>正在检索本地版本…</small>:next>0&&<Btn onClick={()=>load(next)}>更多历史原文</Btn>}
  </div>
}
export function ArchiveDialog({initial=''}:{initial?:string}){
  const [q,Q]=useState(initial.slice(0,220)),[search,submit]=useState(q)
  const [removed,R]=useState(false)
  return <Pane title="查找旧版原文" icon={Archive} desc="仅搜索当前空间的本地保存版本，查看不会改动当前判断">
    <div className="row tight" onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)submit(q.trim().slice(0,220))}}>
      <SearchBox value={q} on={v=>Q(v.slice(0,220))} placeholder="查找编辑前或已移除的内容"/>
      <Btn icon={Search} kind="primary" onClick={()=>submit(q.trim())}>搜索</Btn>
    </div>
    <div className="between wrap"><Toggle value={removed} on={R}>仅看已移除</Toggle><small>含当前版，相同原文只列最近一次命中</small></div>
    <Editions key={JSON.stringify([search,removed])} q={search} removed={removed}/>
  </Pane>
}
export function EditionDialog({item}:{item:Edition}){
  const {space,open,go,s}=useApp()
  const [doc,D]=useState<Evidence>(),[error,fail]=useState('')
  useEffect(()=>{
    const c=new AbortController()
    void request<Evidence>(urlFor(space.id,'edition?id='+encodeURIComponent(item.id)+'&rev='+item.rev),undefined,false,c.signal)
      .then(D).catch(e=>{if(!c.signal.aborted)fail(e.message)})
    return()=>c.abort()
  },[item,space.id])
  return <Pane title={'原文快照 · v'+item.rev} desc={'只读 · '+when(item.at)} icon={FileText} actions={<>
    {s.docs.some(d=>d.id===item.id)&&<Btn onClick={()=>open('doc',item.id)}>查看当前版</Btn>}
    <Btn onClick={()=>go('history','',{rev:item.rev})}>查看当时的判断</Btn></>}>
    {!doc?<Note>{error||'正在读取本机原文…'}</Note>:<>
      <div className="row wrap"><h2>{doc.title}</h2><CheckTag value={doc.check}/><Tag>{doc.inactiveAt?'无效':'有效'}</Tag></div>
      <small>{doc.source} · 收集于 {collectionDate(doc)} · 发生日 {doc.date||'待补'}{doc.until?' · 有效至 '+doc.until:''}</small>
      <p className="pre excerpt">{doc.text||doc.url||'仅结构化资料或附件'}</p>
      {!!doc.tags.length&&<div className="row wrap tight">{doc.tags.map(t=><Tag key={t}># {t}</Tag>)}</div>}
      {(doc.memo||doc.inactiveNote)&&<p className="pre">{[doc.memo,doc.inactiveNote].filter(Boolean).join('\n')}</p>}
      {doc.files.map(f=><Btn key={f.hash} icon={Paperclip} onClick={()=>open('file','',f)}>{chars(f.name,46)}</Btn>)}
      {doc.claims.map((c,i)=><div className="row wrap tight" key={i}><b>{c.label} · {c.value}{c.unit}</b><small>{c.observedOn||doc.date||'发生日待补'}</small><CheckTag value={claimCheck(doc,c)}/>{c.inactiveAt&&<Tag>该项无效</Tag>}</div>)}
    </>}
  </Pane>
}
export function TrailDialog({docId,focus}:{docId:string,focus?:{target?:string,key?:string,source?:boolean}}){
  const {s,a,open,go}=useApp()
  const d=s.docs.find(t=>t.id===docId)
  const [n,N]=useState(12)
  const chain=useMemo(()=>{
    const {members,group}=groupSources(s.docs,true)
    const ids=new Set(members.get(group.get(docId)!))
    return s.docs.filter(t=>ids.has(t.id)).sort((x,y)=>y.addedAt-x.addedAt)
  },[s,docId])
  const pairs=useMemo(()=>{
    const seen=new Set<string>()
    return (d?.claims||[]).filter(c=>{
      const key=JSON.stringify([c.target,c.key,c.unit])
      if(c.condition||seen.has(key))return false
      seen.add(key);return true
    })
  },[d])
  const [index,P]=useState(Math.max(0,pairs.findIndex(c=>c.target===focus?.target&&c.key===focus?.key)))
  const selected=pairs[index]||pairs[0]
  const [tab,T]=useState<'指标变化'|'同源快照'|'修订记录'>(focus?.source?'同源快照':pairs.length?'指标变化':chain.length>1?'同源快照':'修订记录')
  const rows=useMemo(()=>selected?recordChanges(s.docs,selected.target,selected.key,selected.unit):[],[selected,s])
  const metric=s.profile.metrics.find(m=>m.key===selected?.key)
  return <Pane title="回看资料" icon={History} desc={chars(d?.title||'原件已移除',65)}>
    <Switch value={tab} on={t=>{N(12);T(t)}} options={['指标变化','同源快照','修订记录']}/>
    {tab==='修订记录'?<Editions id={docId} q="" removed={false}/>:tab==='同源快照'?<>
      <small>共 {chain.length} 份，按收集时间排序。相同正文、链接、文件或来源编号都可能归到同一来源链。对比显示首处不同的片段。</small>
      {chain.slice(0,n).map((x,i)=>{
        const before=chain[i+1]
        const diff=before&&before.text!==x.text?changeFragment(before.text,x.text):null
        return <button className="archiveHit" key={x.id} onClick={()=>open('doc',x.id)}>
          <div className="row wrap tight"><b>{chars(x.title,58)}</b>{x.id===docId&&<Tag tone="green">当前查看</Tag>}{x.inactiveAt&&<Tag>无效</Tag>}</div>
          <small>收集于 {when(x.addedAt)}　发生日 {x.date||'待补'}　{x.source}</small>
          {diff?<div className="captureChange"><p>前一份　<del>{diff.before}</del></p><p>本次　<mark>{diff.after}</mark></p></div>:<p>{before?'两份正文一致':chars(x.text||x.url,115)}</p>}
        </button>
      })}<More total={chain.length} n={n} on={N}/>
    </>:!selected?<Empty title="暂无可回看的数值" body="可查看同源快照或每一次原文修订。"/>:<>
      <Field label="同一对象与指标"><Pick label="回看指标" value={String(index)} on={v=>{P(Number(v));N(12)}} options={pairs.map((c,i)=>[String(i),(a.entities.get(c.target)?.name||'对象')+' · '+c.label+'（'+c.unit+'）'])}/></Field>
      <div className="between wrap"><small>{rows.length} 条观测 · 按发生日倒序</small><Btn sm icon={Clock3} kind="text" onClick={()=>go('library','',{target:selected.target,metric:selected.key,basis:'发生日'})}>在资料库中筛选</Btn></div>
      <div className="trail stack tight">{rows.slice(0,n).map(({c,date,doc,diff,prior,conflict},i)=>{
        const end=reviewDate(doc,c,metric)
        const why=reasonInactive(doc,a.asOf,c)||(end&&end<a.asOf?'已过复核期':'')
        return <button className="archiveHit" key={i} onClick={()=>open('doc',doc.id)}>
          <div className="row wrap tight"><small>{date||'发生日待补'}</small><b>{fmt(c.value,4)} {c.unit}</b><CheckTag value={claimCheck(doc,c)}/>
            {why&&<Tag tone="amber">{why}</Tag>}{conflict&&<Tag tone="amber">同日有分歧</Tag>}</div>
          {diff!==null&&<div className="archiveDelta">较 {prior} {diff===0?'未变':(diff>0?'增加 ':'减少 ')+fmt(Math.abs(diff),4)+' '+c.unit}</div>}
          <p>{chars(c.aiQuote||c.quote||doc.text,175)}</p><small>{doc.source} · {chars(doc.title,58)}</small>
        </button>
      })}</div><More total={rows.length} n={n} on={N}/>
      <small>差值仅比较同对象、同指标和单位、日期明确且已核实的历史事实。手动无效、情景值和同日冲突不计算差值。历史读数可能已过期。</small>
    </>}
  </Pane>
}
function changeFragment(before:string,after:string){
  let start=0
  while(start<before.length&&start<after.length&&before[start]===after[start])start++
  const from=Math.max(0,start-28)
  const read=(v:string)=>(from?'…':'')+v.slice(from,start+67)+(v.length>start+67?'…':'')
  return {before:read(before)||'空',after:read(after)||'空'}
}
export function SavedSearches({filters,apply,limited}:{filters:Filters,apply:(v:SearchConditions)=>void,limited:boolean}){
  const {space,a,s,notify,ask}=useApp()
  const [rows,set]=useState<SavedSearch[]>([])
  const [name,edit]=useState<string|null>(null)
  const [busy,wait]=useState(false)
  const [issue,alert]=useState('')
  const url=urlFor(space.id,'searches')
  const labels=useMemo(()=>new Map([...s.docs.flatMap(d=>d.claims.map(c=>[c.key,c.label] as const)),...s.profile.metrics.map(m=>[m.key,m.label] as const)]),[s])
  const {subset,...conditions}=filters
  const active=rows.find(r=>(Object.keys(conditions) as (keyof SearchConditions)[]).every(k=>r.conditions[k]===conditions[k]))
  const title=(v:SearchConditions)=>[v.q,v.target&&(a.entities.get(v.target)?.name||'已移除的对象'),v.metric&&(labels.get(v.metric)||'原指标'),
    v.tag,v.filter!=='全部资料'&&v.filter,v.nat,v.channel,v.source,v.manual,v.month,v.from,v.to].filter(Boolean).join(' · ')
  useEffect(()=>{
    const controller=new AbortController()
    void request<SavedSearch[]>(url,undefined,false,controller.signal).then(v=>{if(!controller.signal.aborted)set(v)})
      .catch(()=>{if(!controller.signal.aborted)alert('常用筛选暂时无法读取，请刷新页面。')})
    return()=>controller.abort()
  },[url])
  useEffect(()=>{edit(null)},[filters])
  const mutate=async(item?:SavedSearch)=>{
    if(busy)return
    wait(true);alert('')
    try{
      const input=item?{action:'remove',id:item.id}:{action:'save',name:name?.trim(),conditions}
      set(await request<SavedSearch[]>(url,input))
      edit(null)
      notify(item?'已移除常用筛选，资料保留。':'已保存筛选条件，新资料也会自动匹配。')
    }catch(e){alert((e as Error).message)}
    finally{wait(false)}
  }
  const remove=(r:SavedSearch)=>ask('移除「'+r.name+'」？','仅移除这个筛选入口，保留所有资料。','移除筛选',()=>mutate(r))
  const allowed=limited&&!subset&&!active&&!(filters.from&&filters.to&&filters.from>filters.to)
  if(!rows.length&&!allowed&&!issue)return null
  return <div className="stack tight">
    <div className="row tight wrap">
      {rows.length>0&&<small className="row tight"><Bookmark size={14}/>常用筛选</small>}
      {rows.length>0&&<div className="savedRail">{rows.map(r=><span key={r.id} className={classes('savedFilter',!subset&&active?.id===r.id&&'current')}>
        <button type="button" aria-pressed={!subset&&active?.id===r.id} title={title(r.conditions)+' · 按'+r.conditions.basis} disabled={busy} onClick={()=>{edit(null);apply(r.conditions)}}>{r.name}</button>
        <button type="button" aria-label={'移除筛选 · '+r.name} title="移除筛选" disabled={busy} onClick={()=>remove(r)}><X size={13}/></button>
      </span>)}</div>}
      {allowed&&name===null&&<Btn sm icon={BookmarkPlus} kind="text" disabled={busy} onClick={()=>edit(title(conditions).slice(0,48))}>保存筛选</Btn>}
    </div>
    {allowed&&name!==null&&<form className="savedForm stack tiny" onSubmit={e=>{e.preventDefault();if(name.trim())void mutate()}}>
      <div className="row wrap tight"><input autoFocus onFocus={e=>e.currentTarget.select()} disabled={busy} maxLength={48} aria-label="筛选名称" placeholder="给筛选起个名字" value={name} onChange={e=>edit(e.target.value)}/>
        <Btn sm kind="primary" loading={busy} type="submit" disabled={!name.trim()}>加入常用</Btn>
        <Btn sm disabled={busy} onClick={()=>{edit(null);alert('')}}>取消</Btn></div>
      <small>仅在本机此空间保留条件，不写入空间备份。新资料按相同条件匹配，已选的月份和日期范围保持固定。</small>
    </form>}
    {issue&&<small role="alert">{issue}</small>}
  </div>
}

