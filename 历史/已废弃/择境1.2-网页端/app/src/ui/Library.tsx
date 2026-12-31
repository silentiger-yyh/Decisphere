import {Intake,useIntake,useSendAI} from './AiControls.tsx'
import {Archive,CalendarDays,History,Sparkles} from 'lucide-react'
import {archiveIndex,archiveResults,emptyFilters,validity,excerpt,savedTabs} from '../core/archive.ts'
import type {Filters,TimeBasis} from '../core/archive.ts'
import {Marked,SavedSearches} from './Archive.tsx'
import React,{useState,useMemo,useRef,useEffect} from 'react'
import {ArrowRight,ArrowUpRight,BookOpen,Check,CheckCheck,ChevronRight,Clock3,Copy,Download,FileText,Filter,FolderOpen,Globe2,Import as ImportIcon,Layers3,Link2,MonitorCheck,Network,Paperclip,Plus,RefreshCcw,ScanText,Settings2,Tags,Trash2,Upload,UploadCloud,X} from 'lucide-react'
import {day,fmt,id,unique,referenced,types,sources,checks,newDoc} from '../core/model.ts'
import type {Evidence,Feed,State} from '../core/model.ts'
import {parseRows,importRows,tabulate} from '../core/extract.ts'
import {reasonInactive,groupSources,claimCheck} from '../core/engine.ts'
import {Btn,Box,CheckTag,ChipInput,Divider,DocLink,Empty,EntitySelect,Field,H,IconBtn,More,Note,PageTitle,Pane,Pick,SaveButton,SearchBox,SettingRow,Switch,Tag,Toggle,classes,useApp,chars,time} from './shared.tsx'
import {download,request} from './api.ts'
import {readable,readWorkbook} from './files.ts'

const template='城市,板块,小区,楼栋,房源,日期,来源,来源链,标签,性质,标题,内容,购置总成本(万),挂牌价(万),建筑面积(㎡),卧室数量(室),夜间噪声(dB),电梯等候(秒)\r\n武汉市,示例板块,示例花园,示例花园 2 栋,示例花园 802,'+day()+',房源页,样例1,虚构|待核实,事实,示例户型,这是示例请替换,365,358,112,3,41,32\r\n'
export function BatchDialog({data}:{data?:any}){
  const {s,close,notify,save,go,space,create}=useApp()
  const intake=useIntake()
  const [raw,R]=useState(''),[name,N]=useState(''),[mode,M]=useState<'csv'|'json'|'lines'>('lines'),[pending,P]=useState(false)
  const [date,D]=useState(''),[tag,T]=useState(''),[target,B]=useState(''),[error,E]=useState('')
  const [workbook,W]=useState<string[][][]|null>(null),[sheet,S]=useState('0')
  const [result,A]=useState<ReturnType<typeof importRows>|null>(null)
  const ref=useRef<HTMLInputElement>(null)
  const [sample,Example]=useState(false)
  const parse=(text=raw,method=mode,pages=workbook,n=sheet,activeTag=tag,isolated=false)=>{
    try{
      const rows=pages?tabulate(pages[+n]):parseRows(text,method)
      const out=importRows(rows,isolated?{...s,docs:[],entities:[]}:s,date,activeTag,target)
      A(out);E('')
    }catch(e){E((e as Error).message);A(null)}
  }
  async function choose(file?:File){
    if(!file)return
    P(true);E('');A(null);N(file.name);Example(false)
    try{
      if(file.size>35*1024**2)throw Error('批次文件过大，请拆为 35 MB 以下')
      const bytes=await file.arrayBuffer()
      if(file.name.toLowerCase().endsWith('.xlsx')){
        const sheets=readWorkbook(bytes)
        W(sheets);S('0');R('');parse('','csv',sheets,'0')
      }else{
        const m=/\.json$/i.test(file.name)?'json':/\.(tsv|csv)$/i.test(file.name)?'csv':'lines'
        const t=readable(bytes);M(m);R(t);W(null);parse(t,m,null)
      }
    }catch(e){E((e as Error).message)}finally{P(false)}
  }
  async function example(){
    P(true)
    try{const t=await (await fetch('/corpus.json')).text()
      R(t);M('json');N('研究样本 · 1,200 条虚构来稿');W(null);T('虚构来稿');Example(true);parse(t,'json',null,'0','虚构来稿',true)
    }catch(e){E((e as Error).message)}finally{P(false)}
  }
  useEffect(()=>{if(data?.sample)void example()},[])
  const info=useMemo(()=>{
    if(!result)return null
    const groups=groupSources([...(sample?[]:s.docs),...result.docs])
    const old=new Set((sample?[]:s.docs).map(d=>groups.group.get(d.id)))
    const extra=unique(result.docs.map(d=>groups.group.get(d.id))).filter(k=>!old.has(k)).length
    return {extra,overlap:result.docs.length-extra,claims:result.docs.reduce((n,d)=>n+d.claims.length,0),unbound:result.docs.filter(d=>!d.targets.length).length}
  },[result,s,sample])
  const [keep,K]=useState(true)
  async function submit(){
    if(!result?.docs.length)return
    if(sample){await create({corpus:true});return}
    const seen=new Set(s.docs.map(d=>d.text.trim()+'\n'+d.date+'\n'+d.source+'\n'+d.targets.join()))
    const docs=keep?result.docs:result.docs.filter(d=>{
      const key=d.text.trim()+'\n'+d.date+'\n'+d.source+'\n'+d.targets.join()
      if(seen.has(key))return false
      seen.add(key);return true
    })
    if(!docs.length)return notify('这些记录均已存在，未重复导入',true)
    if(await save({...intake.change,title:'批量导入 '+docs.length+' 份资料'+(name?' · '+chars(name,90):''),put:[...result.created,...docs]},'已保存 '+docs.length+' 份资料，均为待核实')){
      close();go(intake.on?'intelligence':sample?'clues':'library','',sample?{tab:'提及对象'}:{q:tag})
    }
  }
  return <Pane title="批量导入" desc="每行一份资料 · 导入前检查关联和单位" wide icon={UploadCloud} actions={<><Btn onClick={close}>取消</Btn>
    <Btn onClick={()=>parse(raw,mode,workbook,sheet,tag,sample)} disabled={pending||!raw&&!workbook}>预览解析</Btn><SaveButton disabled={pending||!result?.docs.length} onClick={submit}>导入 {result?.docs.length||''} 条</SaveButton></>}>
    <div className="fileArea" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void choose(e.dataTransfer.files[0])}}>
      <UploadCloud/><b>{name||'拖入 CSV、Excel、JSON 或逐行文本'}</b><div className="row wrap center">
        <Btn sm onClick={()=>ref.current?.click()} loading={pending}>选择文件</Btn><Btn sm icon={Download} onClick={()=>download(new Blob(['\ufeff'+template],{type:'text/csv;charset=utf-8'}),'择境批量导入模板.csv')}>下载模板</Btn>
        {space.demo&&<Btn sm kind="text" onClick={example}>使用 1,200 条虚构来稿</Btn>}</div>
      <input type="file" hidden accept=".csv,.tsv,.txt,.json,.xlsx" ref={ref} onChange={e=>{void choose(e.target.files?.[0]);e.target.value=''}}/>
    </div>
    {workbook?<Field label="选择工作表"><Pick value={sheet} on={v=>{S(v);parse('',mode,workbook,v)}} options={workbook.map((t,i)=>[String(i),'工作表 '+(i+1)+' · '+Math.max(0,t.length-1)+' 行'])}/></Field>:<>
      {!sample&&<Switch value={mode} on={v=>{M(v);A(null)}} options={[['lines','每行一条'],['csv','CSV / 表格粘贴'],['json','JSON 数组']]}/>} 
      {raw.length<180000?<textarea aria-label="批量导入内容" rows={5} placeholder={mode==='lines'?'每行一条，可先导入再关联对象':mode==='csv'?'对象,层级,内容,日期,来源,购置总成本(万),建筑面积(㎡)':'[{"text":"原文","source":"来源","date":"2026-12-01"}]'} value={raw} onChange={e=>{R(e.target.value);A(null)}}/>:<small>已载入 {fmt(raw.length/10000)} 万字符。请检查下方预览。</small>}
    </>}
    {!sample&&<><Intake value={intake} many/>{intake.on&&!date&&<Note>没有日期的资料也会分析。有明确发生日的读数按原文日期入模，其余读数保留待核。如本批来自今天，可在下方“缺少日期时”统一指定收集日。</Note>}</>}
    {sample?<Note>这批来稿会打开独立的虚构空间。没有预先设置的候选和评分权重，原空间不会被修改。</Note>:<div className="grid3"><Field label="批次标签"><input value={tag} onChange={e=>{T(e.target.value);A(null)}} placeholder="可选"/></Field><Field label="缺少日期时"><input type="date" value={date} onChange={e=>{D(e.target.value);A(null)}}/></Field><Field label="缺少对象时"><EntitySelect value={target} on={v=>{B(v);A(null)}} empty="保留未关联"/></Field></div>}
    <small>支持列名“板块、小区、楼栋、房源”，也可用“对象、层级”。其他数值列用“名称(单位)”。空日期不参与评分。Excel 日期请用年-月-日文本。每批最多 5,000 条。</small>
    {error&&<Note tone="warn">{error}</Note>}
    {result&&info&&<><div className="statsRow">{[['资料',result.docs.length],['新对象',result.created.length],['观测',info.claims],['疑似同源',info.overlap],['未关联',info.unbound]].map(([l,n])=><div key={l}><strong>{n}</strong><small>{l}</small></div>)}</div>
      {(result.foreign+result.skipped+result.ambiguous)>0&&<Note tone="warn">跳过其他城市 {result.foreign} 行、空信息 {result.skipped} 行。同名待确认 {result.ambiguous} 行。</Note>}
      {result.docs.slice(0,4).map(d=><div className="line" key={d.id}><div className="grow"><b>{d.title}</b><div className="muted">{d.source} · {d.date||'日期待补'} · {d.claims.map(c=>c.label+' '+c.value+c.unit).join('，')||chars(d.text,66)}</div></div><Tag>{d.targets.length?'已关联':'待关联'}</Tag></div>)}
      {!sample&&<Toggle value={keep} on={K}>保留完全重复的原件（相同正文、日期、来源和对象）</Toggle>}
      <Note>批量导入均为待核实，不自动采信。相同来源编号、链接、文件或重复正文归入同一来源链，原文仍能分别查看。</Note></>}
  </Pane>
}
export function SourceDialog({feedId,draft}:{feedId?:string,draft?:{name:string,url:string,target:string}}){
  const {s,save,close,notify,ask}=useApp()
  const old=s.feeds.find(f=>f.id===feedId)
  const [f,F]=useState<Feed>(old||{type:'feed',id:id('feed'),name:draft?.name?.slice(0,200)||'',url:draft?.url||'',target:draft?.target||'',auto:false,last:0,stamp:'',error:''})
  const update=(p:Partial<Feed>)=>F({...f,...p})
  const saveFeed=async()=>{
    if(!f.name.trim()||!/^https:\/\/[^/\s]+/i.test(f.url))return notify('请填写来源名称和公开 HTTPS 网址',true)
    if(s.feeds.some(t=>t.id!==f.id&&t.url.split('#')[0]===f.url.split('#')[0]))return notify('已经添加了这个网页来源，请直接管理现有来源。',true)
    if(await save({title:'保存网页来源 '+f.name,put:[old?.url===f.url?f:{...f,last:0,lastSuccess:0,stamp:'',error:''}]}))close()
  }
  return <Pane title={old?'管理网页来源':'添加网页来源'} compact icon={Globe2} actions={<>{old&&<Btn kind="danger" onClick={()=>ask('删除网页来源？','已保存的网页资料仍会保留。','删除来源',async()=>{if(await save({title:'停止检查网页来源 '+f.name,drop:[f.id]}))close()},true)}>删除来源</Btn>}<div className="grow"/><Btn onClick={close}>取消</Btn><SaveButton onClick={saveFeed}/></>}>
    <Field label="来源名称"><input value={f.name} onChange={e=>update({name:e.target.value})}/></Field><Field label="公开网页地址"><input type="url" placeholder="https://" value={f.url} onChange={e=>update({url:e.target.value.trim()})}/></Field>
    <Field label="关联对象"><EntitySelect value={f.target} on={target=>update({target})} empty="不预先指定"/></Field>
    {draft&&<small>已带入保存的网址。开启自动检查后，页面正文有变化时会单独保存一份待核实快照。</small>}
    <Toggle value={f.auto} on={auto=>update({auto})}>打开该空间时自动检查，间隔至少 24 小时</Toggle>
    <Note>仅添加允许访问和留存的静态公开网页。联网时只向指定网站请求页面，可能发生公开跳转。正文变化留作待核实快照，不支持登录、付费内容或绕过限制。</Note>
  </Pane>
}
export function TagsDialog(){
  const {s,ask,save,close,notify}=useApp()
  const tags=unique(s.docs.flatMap(d=>d.tags))
  const [pick,P]=useState(tags[0]||''),[name,N]=useState('')
  const docs=s.docs.filter(d=>d.tags.includes(pick))
  async function submit(next:string){
    if(await save({title:next?'修改标签 '+pick+' 为 '+next:'移除标签 '+pick,put:docs.map(d=>({...d,tags:unique(d.tags.map(t=>t===pick?next:t).filter(Boolean))}))}))close()
  }
  return <Pane title="管理标签" compact actions={<><Btn onClick={close}>关闭</Btn><SaveButton onClick={()=>submit(name.trim())} disabled={!name.trim()||!pick||pick===name.trim()}>批量改名</SaveButton></>}>
    {!tags.length?<Note>在任一资料的标签栏输入标签，按回车即可创建。</Note>:<><Field label="选择标签"><Pick value={pick} on={P} options={tags}/></Field>
    <Field label="新名称" hint={'影响 '+docs.length+' 条资料。已有同名标签时自动合并。'}><input value={name} onChange={e=>N(e.target.value)}/></Field>
    <Btn icon={Trash2} kind="danger" onClick={()=>ask('移除标签「'+pick+'」？','从 '+docs.length+' 条资料中去掉标签，保留原文。','移除标签',()=>submit(''),true)}>移除此标签</Btn></>}
  </Pane>
}
export function Library(){
  const {s,a,open,save,notify,ask,go,arg,busy,checkSources,ai}=useApp()
  const send=useSendAI()
  const [filters,setFilters]=useState<Filters>(()=>({...emptyFilters,q:arg?.q||'',filter:arg?.filter||'全部资料',target:arg?.target||'',
    metric:arg?.metric||'',basis:arg?.basis||'收集日',subset:arg?.ids?new Set<string>(arg.ids):null}))
  const {filter,tag,nat,channel,target,metric,manual,source,basis,month,from,to,subset,q}=filters
  const [n,N]=useState(32)
  const [selected,S]=useState<string[]>([]),[bulk,L]=useState(''),[newTag,Z]=useState(''),[adv,V]=useState(!!arg?.metric)
  const [timeline,show]=useState(!!arg?.basis)
  const change=(update:Partial<Filters>)=>setFilters(f=>({...f,...update.basis&&update.basis!==f.basis?{month:''}:{},...update}))
  const clear=()=>setFilters({...emptyFilters})
  const tags=useMemo(()=>unique(s.docs.flatMap(d=>d.tags)).sort(),[s])
  const index=useMemo(()=>archiveIndex(s,a.asOf),[s,a.asOf])
  const sourcesInUse=useMemo(()=>unique(s.docs.map(d=>d.source)).sort(),[s])
  const metricOptions=useMemo(()=>[...new Map(s.docs.flatMap(d=>d.claims.map(c=>[c.key,c.label+' · '+c.unit] as [string,string]))).entries()],[s])
  const {results,buckets,query}=useMemo(()=>archiveResults(index.records,filters),[index,filters])
  const docs=useMemo(()=>results.map(row=>row.row.d),[results])
  const overdue=index.records.filter(r=>r.status.due).length
  const offCount=s.docs.filter(d=>d.inactiveAt).length
  const filterCount=[nat,channel,source,metric,from,to].filter(Boolean).length
  const limited=!!(filterCount||tag||q||manual||month||target||subset||filter!=='全部资料')
  const maxBucket=Math.max(1,...buckets.map(x=>x[1]))
  const selectedSet=new Set(selected)
  const chosen=docs.filter(d=>selectedSet.has(d.id))
  useEffect(()=>{N(32);S([])},[filters])
  const toggle=async(list:Evidence[],on:boolean)=>{
    const changed=list.filter(d=>!!d.inactiveAt===on)
    if(!changed.length)return notify('所选资料已经是该状态。')
    const title=(on?'恢复有效':'设为无效')+' · '+(changed.length===1?chars(changed[0].title,80):changed.length+' 份资料')
    const update=async()=>{
      const at=Date.now()
      if(await save({title,understand:'local',put:changed.map(d=>validity(d,on,at))},on?'已恢复有效，仍按原日期及核实状态判断。':'已设为无效，原件保留，已退出当前分析。'))S([])
    }
    if(list.length===1)await update()
    else ask(title+'？',on?'将按照原有日期与核实状态重新分析。已过期资料不会自动续期。':'原文及核实记录会保留。待处理的 AI 任务将停止，相关读数和关系将退出当前分析。已发送的内容无法撤回。','确认更改',update)
  }
  const bulkEdit=async(verify=false)=>{
    const put=chosen.map(d=>verify?{...d,check:'已核实' as const}:{...d,targets:unique([...d.targets,bulk].filter(Boolean)),tags:unique([...d.tags,newTag.trim()].filter(Boolean))})
    if(await save({title:'批量'+(verify?'核实':'整理')+' '+put.length+' 条资料',put})){S([]);L('');Z('')}
  }
  const verify=()=>{
    if(chosen.length>20||chosen.some(d=>d.inactiveAt||!d.date||d.check!=='待核实'||d.claims.length))return notify('批量核实限 20 条有效、有日期、没有数值观测的待核实资料。计分项请使用“集中核对”。',true)
    ask('已经逐条核实以下资料？',chosen.map(d=>d.title).join('\n'),'确认核实',()=>bulkEdit(true))
  }
  return <div className="stack page">
    <PageTitle title="资料库" sub={s.docs.length+' 份原始资料 · '+index.chains.members.size+' 条来源链 · '+s.docs.filter(d=>d.check==='待核实').length+' 份待核实'}>
      <Btn icon={Sparkles} kind="soft" onClick={()=>go('intelligence')}>{ai?.active?'AI 理解中':'AI 研判'}</Btn><Btn icon={CheckCheck} onClick={()=>open('review','',selected)}>集中核对</Btn><Btn icon={Archive} onClick={()=>open('archive','',{q})}>查找旧版</Btn><Btn icon={Tags} onClick={()=>open('tag')}>管理标签</Btn><Btn icon={Upload} onClick={()=>open('import')}>批量导入</Btn>
    </PageTitle>
    <details className="advancedAI"><summary>高级工具</summary><Btn sm icon={Layers3} onClick={()=>open('proposals','',selected)}>理解接口</Btn><small>仅供旧版模型文件互操作，自动理解无需此项。</small></details>
    {subset&&<Note>当前限定为图中的 {subset.size} 份关系资料。<Btn sm kind="text" onClick={()=>change({subset:null})}>取消限定</Btn></Note>}
    <Box className="stack tight">
      <div className="between wrap"><div className="filterLine">{[...savedTabs,'网页来源'].map(t=><button key={t} className={classes(t===filter&&'active')} onClick={()=>change({filter:t})}>{t}{t==='网页来源'?' '+s.feeds.length:t==='复核提醒'&&overdue?' '+overdue:''}</button>)}</div></div>
      {filter==='网页来源'?<>
        <div className="between wrap"><small>网页检查只在打开本空间时执行。查看上次检查时间与同源快照，正文无变化不会更新事实日期。</small><Btn icon={Plus} onClick={()=>open('source')}>新增来源</Btn></div>
        {!s.feeds.length?<Empty title="尚未添加网页来源" body="可手动检查，或为指定网页开启每天一次的检查。" icon={Globe2}/>:s.feeds.map(f=><SettingRow key={f.id} title={f.name} hint={f.url+' · '+(f.auto?'自动':'手动')+' · '+(f.last?'上次检查 '+time(f.last):'尚未检查')+(f.error?' · 检查失败，旧快照保留。'+f.error+(f.lastSuccess?' · 上次成功 '+time(f.lastSuccess):''):'')}>{s.docs.some(d=>d.origin===f.id)&&<Btn sm icon={History} onClick={()=>open('trail',s.docs.filter(d=>d.origin===f.id).at(-1)?.id,{source:true})}>回看快照</Btn>}<Btn sm icon={Settings2} onClick={()=>open('source',f.id)}>编辑</Btn><Btn sm icon={RefreshCcw} disabled={busy} onClick={()=>checkSources([f.id])}>立即检查</Btn></SettingRow>)}
      </>:<>
        <SavedSearches filters={filters} limited={limited} apply={v=>{
          setFilters({...v,subset:null})
          V(!!(v.from||v.to||v.nat||v.channel||v.source||v.metric))
          show(!!v.month||v.basis==='发生日')
        }}/>
        <div className="archiveTools">
          <SearchBox value={q} on={v=>change({q:v.slice(0,220)})} placeholder="搜索原文、来源、对象或指标"/>
          <Pick value={manual} label="手动有效性" on={manual=>change({manual})} options={[['','全部有效性'],['有效','有效 · '+(s.docs.length-offCount)],['无效','无效 · '+offCount]]}/>
          <Pick value={tag} on={tag=>change({tag})} label="标签筛选" options={[['','所有标签'],...tags]}/>
          <EntitySelect value={target} on={target=>change({target})} empty="所有对象" label="对象筛选"/>
          <Btn icon={CalendarDays} kind={timeline?'soft':'ghost'} aria-pressed={timeline} onClick={()=>show(!timeline)}>按月回看</Btn>
          <Btn icon={Filter} kind={adv?'soft':'ghost'} aria-pressed={adv} onClick={()=>V(!adv)}>筛选{filterCount?' '+filterCount:''}</Btn>
        </div>
        {adv&&<div className="archiveMore">
          <Pick value={nat} label="信息性质" on={nat=>change({nat})} options={[['','所有性质'],...types]}/>
          <Pick value={channel} label="来源类型" on={channel=>change({channel})} options={[['','所有来源类型'],...sources]}/>
          <Pick value={source} label="来源名称" on={source=>change({source})} options={[['','所有来源名称'],...sourcesInUse]}/>
          <Pick value={metric} label="指标筛选" on={metric=>change({metric})} options={[['','所有观测指标'],...metricOptions]}/>
        </div>}
        {(adv||timeline)&&<div className="archiveRange">
          <Switch<TimeBasis> value={basis} on={basis=>change({basis})} options={['收集日','发生日']}/>
          <Field label="起始日"><input type="date" aria-label="起始日" value={from} onChange={e=>change({from:e.target.value})}/></Field>
          <Field label="截止日"><input type="date" aria-label="截止日" value={to} onChange={e=>change({to:e.target.value})}/></Field>
          {timeline&&<Pick value={month} label="回看月份" on={month=>change({month})} options={[['','全部月份'],...month&&!buckets.some(([k])=>k===month)?[[month,month+' · 0 份'] as [string,string]]:[],...buckets.map(([k,v])=>[k,k+' · '+v+' 份'] as [string,string])]}/>}
        </div>}
        {target&&!a.entities.has(target)&&<Note tone="warn">原筛选中的对象已移除或合并。请重新选择对象或清除筛选。</Note>}
        {(tag&&!tags.includes(tag)||source&&!sourcesInUse.includes(source)||metric&&!metricOptions.some(([key])=>key===metric))&&<Note tone="warn">筛选中有当前资料未使用的标签、来源或指标，请调整条件。</Note>}
        {from&&to&&from>to&&<Note tone="warn">起始日晚于截止日，请修改日期范围。</Note>}
        {timeline&&buckets.length>0&&<div className="monthRail" aria-label="按月回看资料">
          {buckets.map(([stamp,count])=><button key={stamp} aria-pressed={month===stamp} onClick={()=>change({month:month===stamp?'':stamp})}>
            <span>{stamp}</span><b>{count} 份</b><i style={{width:(100*count/maxBucket)+'%'}}/></button>)}
        </div>}
        <div className="between wrap archiveSummary">
          <small>匹配 <b>{docs.length.toLocaleString()}</b> 份 · 按{basis}倒序 {month?' · '+month:''}
            {from||to?' · '+(from||'最早')+' 至 '+(to||'不限'):''}
            {manual&&' · 手动'+manual}{!adv&&filterCount>0&&' · 附加条件 '+filterCount}
            {query.length?' · 同时包含 '+query.length+' 个关键词':' · 空格分隔多个关键词'}</small>
          {limited&&<div className="row tight">{month&&<Btn sm kind="text" icon={X} onClick={()=>change({month:''})}>不限月份</Btn>}<Btn sm kind="text" onClick={clear}>清除筛选</Btn></div>}
        </div>
        {filter==='复核提醒'&&<Note>显示已过期或 7 天内到期的资料。单项过期不会抹去其他观测。<Btn sm kind="text" onClick={()=>go('clues')}>查看对首选的影响</Btn></Note>}
        {manual&&<small>手动有效性与真实性、复核期分别判断。恢复有效不会自动核实或续期。</small>}
        {docs.length>0&&<div className="between wrap"><Toggle value={chosen.length>0&&chosen.length===docs.length} on={v=>S(v?docs.map(d=>d.id):[])}>选择全部 {docs.length} 条</Toggle><Btn icon={Network} kind="text" sm onClick={()=>go('clues')}>发现关联 <ArrowRight size={14}/></Btn></div>}
        {chosen.length>0&&<div className="bulk row wrap"><b>已选 {chosen.length}</b><EntitySelect value={bulk} on={L} empty="批量关联"/><input aria-label="批量标签" placeholder="添加标签" value={newTag} onChange={e=>Z(e.target.value)}/><Btn sm kind="primary" disabled={!bulk&&!newTag.trim()} onClick={()=>bulkEdit()}>应用</Btn><Btn sm onClick={verify}>批量核实</Btn><Btn sm icon={Sparkles} onClick={()=>send(chosen)}>AI 理解所选</Btn>{chosen.some(t=>!t.inactiveAt)&&<Btn sm disabled={busy} onClick={()=>toggle(chosen,false)}>设为无效</Btn>}{chosen.some(t=>t.inactiveAt)&&<Btn sm disabled={busy} onClick={()=>toggle(chosen,true)}>恢复有效</Btn>}<Btn kind="text" sm onClick={()=>S([])}>取消</Btn></div>}
        {!docs.length&&<Empty icon={FolderOpen} title={s.docs.length?'没有符合条件的资料':'从一条碎片开始'} body={s.docs.length?'可放宽筛选，或搜索编辑前与已移除的资料。':'没有小区名称也能先存，后续可随时建立关联。'}><Btn icon={Archive} onClick={()=>open('archive','',{q})}>查找旧版原文</Btn><Btn icon={Plus} onClick={()=>open('doc')}>收集资料</Btn></Empty>}
        <div className="list">{results.slice(0,n).map(({row,date})=>{
          const {d,chain,ids:refs,status}=row
          const preview=excerpt(row,query)
          return <div className={classes('libraryRow',!!d.inactiveAt&&'deactivated')} key={d.id}>
            <input type="checkbox" aria-label={'选择 '+d.title} checked={selectedSet.has(d.id)} onChange={e=>S(e.target.checked?[...selected,d.id]:selected.filter(k=>k!==d.id))}/>
            <button className="record" onClick={()=>open('doc',d.id)}><div className="recordIcon">{d.files.length?<Paperclip size={18}/>:d.url?<Globe2 size={18}/>:<FileText size={18}/>}</div>
              <div className="grow"><div className="row wrap tight"><b><Marked text={chars(d.title,62)} query={query}/></b><CheckTag value={d.check}/>{d.ai&&<Tag tone="green">AI 已读</Tag>}{chain>1&&<Tag tone="blue">同源 {chain}</Tag>}{status.label&&!d.inactiveAt&&d.check!=='已否定'&&<Tag tone="amber">{status.label}</Tag>}</div>
                <p>{preview.label&&<small>{preview.label} · </small>}<Marked text={preview.text} query={query}/></p>
                <div className="row wrap tight"><small>{basis==='发生日'?'发生 '+(date||'日期待补'):'收集 '+row.created}{basis==='收集日'&&d.date!==row.created&&' · 发生 '+(d.date||row.occurred[0]||'日期待补')} · {chars(d.source,28)} · {d.nature}{!d.inactiveAt&&status.next&&' · 到期 '+status.next}</small>{refs.slice(0,3).map(k=><Tag key={k} tone="green">{a.entities.get(k)?.name}</Tag>)}{d.tags.slice(0,4).map(t=><Tag key={t}># {t}</Tag>)}</div>
              </div>
              <div className="right counts"><b>{d.claims.length?d.claims.filter(c=>claimCheck(d,c)==='已核实').length+'/'+d.claims.length+' 观测已核':'无观测'}</b><small>{d.edges.length} 关系{d.claims.some(c=>c.inactiveAt)?' · '+d.claims.filter(c=>c.inactiveAt).length+' 项无效':''}</small></div><ChevronRight size={16}/>
            </button>
            <div className="recordActions">
              <button type="button" role="switch" aria-checked={!d.inactiveAt} aria-label={'资料有效 · '+d.title} className="useSwitch" disabled={busy} title={'点击'+(d.inactiveAt?'恢复有效':'设为无效，退出当前分析')} onClick={()=>toggle([d],!!d.inactiveAt)}><i/>{d.inactiveAt?'无效':'有效'}</button>
              <Btn sm kind="text" icon={History} onClick={()=>open('trail',d.id)}>回看</Btn>
            </div>
          </div>
        })}</div><More total={docs.length} n={n} on={N}/>
      </>}
    </Box>
  </div>
}
