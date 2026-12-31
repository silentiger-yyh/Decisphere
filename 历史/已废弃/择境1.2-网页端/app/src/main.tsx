import React,{useEffect,useMemo,useRef,useState,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {createPortal} from 'react-dom'
import {Activity,AlertCircle,ArrowLeft,ArrowRight,BarChart3,BookOpen,Box as Cube,Check,ChevronDown,ChevronRight,ChevronLeft,CircleHelp,Clock3,Compass,Database,FileBarChart,FolderOpen,GitBranch,History,Home,Import as ImportIcon,LayoutDashboard,Layers3,Lightbulb,LoaderCircle,MapPin,Menu,MonitorCheck,Network,Plus,RotateCcw,Scale,ScanSearch,Settings2,SlidersHorizontal,SquarePen,Unplug,UploadCloud,Users,UsersRound,WifiOff,X} from 'lucide-react'
import type {QueueState} from './core/intelligence.ts'
import {ArchiveDialog,EditionDialog,TrailDialog} from './ui/Archive.tsx'
import {ModelConnections} from './ui/ModelConnections.tsx'
import {Intelligence} from './ui/Intelligence.tsx'
import {Sparkles} from 'lucide-react'
import {analyze} from './core/engine.ts'
import {asState,day,fmt,unique} from './core/model.ts'
import type {Change,Item,Space,State} from './core/model.ts'
import {AppContext,Btn,Box,Confirm,Empty,IconBtn,Logo,Note,Tag,classes,chars,useApp} from './ui/shared.tsx'
import type {Context,Page,OpenDialog,DialogName} from './ui/shared.tsx'
import {request,snap,urlFor,checkFeed} from './ui/api.ts'
import type {Snapshot,Workspace} from './ui/api.ts'
import {DocEditor,FileView} from './ui/DocEditor.tsx'
import {BatchDialog,Library,SourceDialog,TagsDialog} from './ui/Library.tsx'
import {CreateSpace,Settings,Guide,SpaceMenu} from './ui/Settings.tsx'
import {Family,MetricDialog} from './ui/Family.tsx'
import {MergeDialog,NodeEditor,Objects} from './ui/Objects.tsx'
import {Clues,DiscoverDialog,MentionDialog,PatternDialog} from './ui/Clues.tsx'
import {Board} from './ui/Board.tsx'
import {Compare} from './ui/Compare.tsx'
import {Model} from './ui/Model.tsx'
import {ReviewDialog} from './ui/Review.tsx'
import {TraceDialog} from './ui/Traces.tsx'
import {ProposalDialog} from './ui/Proposals.tsx'
import {Calibration} from './ui/Robust.tsx'
import {HistoryPage,ReportDialog} from './ui/History.tsx'
import {CellDialog,DetailDialog,FinalDialog,How} from './ui/Details.tsx'
import './ui/app.css'
const nav:{key:Page,name:string,icon:typeof Home,component:React.ComponentType,group?:string}[]=[
  {key:'board',name:'决策总览',icon:LayoutDashboard,component:Board,group:'研判'},
  {key:'intelligence',name:'AI 研判',icon:Sparkles,component:Intelligence},
  {key:'model',name:'三维探索',icon:Cube,component:Model},
  {key:'compare',name:'对比与推演',icon:Scale,component:Compare},
  {key:'clues',name:'分析发现',icon:ScanSearch,component:Clues},
  {key:'library',name:'资料库',icon:FolderOpen,component:Library,group:'研究'},
  {key:'objects',name:'研究对象',icon:Layers3,component:Objects},
  {key:'family',name:'家庭需求',icon:UsersRound,component:Family},
  {key:'history',name:'判断历史',icon:History,component:HistoryPage},
  {key:'settings',name:'空间与数据',icon:Database,component:Settings}
]
let uid=1
const route=():Page=>nav.find(x=>x.key===location.hash.slice(1))?.key||'board'
function Modal({dialog:d}:{dialog:OpenDialog}){
  switch(d.name){
    case 'archive':return <ArchiveDialog initial={d.data?.q}/>
    case 'edition':return <EditionDialog item={d.data}/>
    case 'trail':return <TrailDialog docId={d.id!} focus={d.data}/>
    case 'models':return <ModelConnections/>
    case 'doc':return <DocEditor docId={d.id} data={d.data}/>
    case 'file':return <FileView f={d.data}/>
    case 'node':return <NodeEditor entityId={d.id} data={d.data}/>
    case 'merge':return <MergeDialog entityId={d.id!}/>
    case 'metric':return <MetricDialog metricId={d.id} data={d.data}/>
    case 'detail':return <DetailDialog entityId={d.id!} data={d.data}/>
    case 'cell':return <CellDialog entityId={d.id!} data={d.data}/>
    case 'link':return <MentionDialog data={d.data}/>
    case 'discover':return <DiscoverDialog item={d.data}/>
    case 'pattern':return <PatternDialog pattern={d.data}/>
    case 'confirm':return <Confirm data={d.data}/>
    case 'newspace':return <CreateSpace/>
    case 'space':return <SpaceMenu/>
    case 'import':return <BatchDialog data={d.data}/>
    case 'tag':return <TagsDialog/>
    case 'source':return <SourceDialog feedId={d.id} draft={d.data}/>
    case 'how':return <How/>
    case 'guide':return <Guide/>
    case 'final':return <FinalDialog entityId={d.id}/>
    case 'review':return <ReviewDialog ids={d.data||[]}/>
    case 'trace':return <TraceDialog focus={d.id!} data={d.data}/>
    case 'proposals':return <ProposalDialog ids={d.data||[]}/>
    case 'calibrate':return <Calibration/>
    case 'report':return <ReportDialog/>
    default:return null
  }
}
function Shell({navId}:{navId:number}){
  const {s,a,space,spaces,open,go,page,busy,stack,load,ai}=useApp()
  const here=nav.find(p=>p.key===page)!
  const [menu,M]=useState(false)
  const personal=spaces.find(w=>!w.demo)
  const start=()=>personal?load(personal.id):open('newspace')
  const goto=(p:Page)=>{M(false);go(p)}
  useEffect(()=>{M(false)},[navId,stack.length])
  const focusCount=a.tasks.filter(t=>t.mayChange).length
  return <div className="app">
    {menu&&<button aria-label="关闭导航" className="scrim" onClick={()=>M(false)}/>}
    <aside className={classes('sidebar',menu&&'show')}>
      <button className="brand" onClick={()=>goto('board')}><Logo size={38}/><div><b>择境</b><span>Decisphere</span></div></button>
      <button className="spaceCard" onClick={()=>open('space')}>
        <div className="row tight"><MapPin size={15}/><b>{s.profile.city}</b>{space.demo&&<Tag tone="amber">示例</Tag>}</div>
        <span>{s.profile.title}</span><ChevronDown size={15}/>
      </button>
      <nav>{nav.slice(0,-1).map(p=><React.Fragment key={p.key}>{p.group&&<div className="navGroup">{p.group}</div>}
        <button className={classes('navLink',p.key===page&&'active')} aria-label={p.name} aria-current={p.key===page?'page':undefined} onClick={()=>goto(p.key)}><p.icon size={19}/><span>{p.name}</span>
          {p.key==='intelligence'&&ai?.active&&<LoaderCircle size={15} className="spin"/>}
          {p.key==='intelligence'&&!ai?.active&&ai?.jobs.some(j=>['失败','已暂停','待授权'].includes(j.state))&&<i>!</i>}
          {p.key==='clues'&&focusCount>0&&<i>{Math.min(99,focusCount)}</i>}
          {p.key==='library'&&s.docs.length>0&&<small>{s.docs.length.toLocaleString()}</small>}
        </button></React.Fragment>)}</nav>
      <div className="sidebarBottom">
        <button className={classes('navLink',page==='settings'&&'active')} onClick={()=>goto('settings')}><Database size={18}/>空间与数据</button>
        <button className="navLink" onClick={()=>open('guide')}><CircleHelp size={18}/>使用指南</button>
        <div className="device"><span className="live"/>{busy?'正在处理…':ai?.active?'AI 正在理解':ai?.enabled?'本机存储 · AI 已开':'本机存储'}<small>v{space.rev}</small></div>
      </div>
    </aside>
    <div className="main">
      <header className="topbar">
        <div className="row tight"><IconBtn className="menuButton" label="打开导航" icon={Menu} onClick={()=>M(true)}/>
          <button className="mobileLogo" aria-label={'切换空间 · '+s.profile.city} onClick={()=>open('space')}><Logo size={28}/><b>{s.profile.city}</b><ChevronDown size={14}/></button>
          <div className="breadcrumbs"><span>购房决策</span><ChevronRight size={13}/><b>{here.name}</b></div>
        </div>
        <div className="row topActions">
          {space.demo?<button className="demoCta" onClick={start}><span>虚构示例</span><b>{personal?'回到个人空间':'开始我的决策'}</b><ArrowRight size={14}/></button>:<span className="saveState"><span className="live"/>{busy?'正在保存':'已在本机保存'}</span>}
          <div className="topSep"/>
          <IconBtn icon={UploadCloud} label="批量导入资料" className="desktop" onClick={()=>open('import')}/>
          <Btn className="capture" kind="primary" icon={Plus} onClick={()=>open('doc')}>收集资料</Btn>
        </div>
      </header>
      <main><here.component key={navId}/></main>
    </div>
    <nav className="mobileNav">{nav.filter(k=>k.key!=='clues').slice(0,5).map(t=><button key={t.key} onClick={()=>goto(t.key)} className={page===t.key?'active':''}><t.icon size={19}/>{t.key==='intelligence'?'AI 研判':t.key==='compare'?'推演':t.key==='board'?'总览':t.key==='clues'?'发现':t.key==='model'?'三维':t.name}</button>)}<button onClick={()=>M(true)}><Menu size={19}/>更多</button></nav>
    {stack.map(d=><Modal key={d.uid} dialog={d}/>)}
  </div>
}
function Toast({msg,hide}:{msg:{text:string,err:boolean},hide:()=>void}){
  const dialogs=document.querySelectorAll('dialog[open]')
  const node=dialogs[dialogs.length-1]||document.body
  return createPortal(<div className={classes('toast',msg.err&&'bad')} role={msg.err?'alert':'status'}>{msg.err?<AlertCircle size={18}/>:<Check size={18}/>}<span>{msg.text}</span><IconBtn icon={X} label="关闭提示" onClick={hide}/></div>,node)
}
const EMPTY=asState([])
function App(){
  const [workspace,W]=useState<Workspace>({spaces:[],dir:''}),[snapshot,S]=useState<Snapshot|null>(null),[previous,Prev]=useState<Snapshot|null>(null)
  const [view,V]=useState<{page:Page,arg?:any,index:number}>({page:route(),index:1})
  const [selected,Pick]=useState(''),[busy,B]=useState(false),[stack,Stack]=useState<OpenDialog[]>([])
  const [error,E]=useState(''),[msg,Msg]=useState<{text:string,err:boolean}|null>(null)
  const [status,Status]=useState<QueueState>()
  const ai=status?.space===snapshot?.space.id?status:undefined
  const [now,Now]=useState(day())
  const [feedTick,FeedTick]=useState(()=>Math.floor(Date.now()/900000))
  const timer=useRef(0),lock=useRef(false),initial=useRef(true),loading=useRef(false)
  const notify=useCallback((text:string,err=false)=>{
    window.clearTimeout(timer.current);Msg({text,err});timer.current=window.setTimeout(()=>Msg(null),err?8500:3900)
  },[])
  const run=async<T,>(fn:()=>Promise<T>)=>{
    if(lock.current||loading.current){notify('上一个操作尚未完成，请稍后再试',true);return}
    try{lock.current=true;B(true);return await fn()}catch(e){notify((e as Error).message||'操作暂时无法完成',true)}finally{lock.current=false;B(false)}
  }
  const clear=()=>Stack([])
  const go=(page:Page,focus?:string,arg?:any)=>{
    clear();if(focus)Pick(focus)
    V(v=>({page,arg,index:v.index+1}))
    if(location.hash!=='#'+page)window.history.pushState({},'','#'+page)
    window.scrollTo({top:0})
  }
  const load=async(sid='',first=false)=>{
    if(loading.current)return
    loading.current=true
    try{
      const info=await request<Workspace>('/api/spaces')
      const k=info.spaces.find(s=>s.id===(sid||localStorage.getItem('decisphere-current')))?.id||info.spaces[0]?.id
      if(!k)throw Error('尚未找到本地空间')
      const data=await snap(k)
      W(info);S(data);Prev(null);clear();Pick('');E('');localStorage.setItem('decisphere-current',k)
      if(!first)go('board')
    }catch(e){E((e as Error).message)}finally{loading.current=false}
  }
  useEffect(()=>{
    if(initial.current){initial.current=false;void load('',true)}
    const back=()=>{clear();V(v=>({page:route(),index:v.index+1}));window.scrollTo({top:0})}
    const show=()=>{Now(day());FeedTick(Math.floor(Date.now()/900000))}
    const tick=window.setInterval(show,60000)
    window.addEventListener('popstate',back);document.addEventListener('visibilitychange',show)
    return()=>{window.removeEventListener('popstate',back);document.removeEventListener('visibilitychange',show);window.clearInterval(tick)}
  },[])
  useEffect(()=>{
    if(!snapshot||snapshot.space.rev<=1){Prev(null);return}
    let current=true
    const {id,rev}=snapshot.space
    if(previous&&previous.space.id===id&&previous.space.rev===rev-1)return
    void snap(id,rev-1).then(s=>{if(current)Prev({...s,space:{...s.space,rev:rev-1}})}).catch(()=>Prev(null))
    return()=>{current=false}
  },[snapshot?.space.id,snapshot?.space.rev])
  const seq=useRef(0)
  useEffect(()=>{
    if(!snapshot)return
    const sid=snapshot.space.id
    let stale=false,timer=0
    const poll=async()=>{
      const prev=seq.current
      let next=12000
      try{
        const status=await request<QueueState>(urlFor(sid,'ai'))
        if(stale)return
        if(status.active)next=1950
        if(prev===seq.current)Status(status)
        if(prev!==seq.current)next=2200
      }catch{next=6000}
      if(!stale)timer=window.setTimeout(poll,next)
    }
    void poll()
    return()=>{stale=true;clearTimeout(timer)}
  },[snapshot?.space.id,snapshot?.space.rev,view.page,ai?.active])
  useEffect(()=>{
    if(!snapshot||!ai||busy||stack.length||ai.rev<=snapshot.space.rev)return
    let stale=false
    const sid=ai.space
    void snap(sid).then(data=>{
      if(stale||lock.current||loading.current)return
      if(data.space.rev<=snapshot.space.rev)return
      Prev(snapshot);S(data)
      W(o=>({...o,spaces:o.spaces.map(w=>w.id===sid?data.space:w)}))
      const added=data.history.filter(h=>h.rev>snapshot.space.rev&&h.title.startsWith('AI 理解'))
      if(added.length&&!ai.active&&view.page!=='intelligence')notify('AI 已更新认知模型，打开「AI 研判」查看分数和依据。')
    }).catch(()=>{})
    return()=>{stale=true}
  },[snapshot,ai,busy,stack.length,view.page])
  const refreshAI=async()=>{
    await run(async()=>{
      const stamp=++seq.current
      const status=await request<QueueState>(urlFor(snapshot!.space.id,'ai?fresh=1'))
      if(stamp===seq.current)Status(status)
    })
  }
  const manageAI:Context['manageAI']=async(action,ids)=>!!await run(async()=>{
    const stamp=++seq.current
    const {id,rev}=snapshot!.space
    const result=await request<QueueState>(urlFor(id,'ai'),{action,ids,base:rev,mode:ai?.provider.ready?ai.provider.mode:undefined})
    if(stamp===seq.current)Status(result)
    if(action==='enable')notify('已开启自动理解。新加入或修改原文的资料会自动排队。')
    if(action==='disable')notify('自动理解已关闭，已停止未完成的任务。')
    return true
  })
  const s=useMemo(()=>snapshot?asState(snapshot.items):EMPTY,[snapshot])
  const a=useMemo(()=>snapshot?analyze(s,{},now):null,[s,now])
  const open=(name:DialogName,id?:string,data?:any)=>{Msg(null);Stack(v=>[...v,{name,id,data:name==='cell'||name==='detail'||name==='trace'?{...data,initial:s}:data,uid:++uid}])}
  const close=()=>Stack(v=>v.slice(0,-1))
  const ask:Context['ask']=(title,body,confirm,act,danger=false)=>open('confirm','',{title,body,confirm,act,danger})
  const saveDirect=async(change:Change,success='已保存，分析已更新')=>{
    const current=snapshot!.space
    const data=await request<Snapshot>(urlFor(current.id,'change'),{base:current.rev,change:{expectedAuto:ai?.mode||'',...change}})
    S(data);Prev(snapshot);W(o=>({...o,spaces:o.spaces.map(w=>w.id===current.id?data.space:w)}))
    if(selected&&!data.items.some(t=>t.id===selected)&&!asState(data.items).profile.metrics.some(m=>m.key===selected))Pick('')
    if(success)notify(success)
    return true
  }
  const save:Context['save']=async(c,msg)=>!!await run(()=>saveDirect(c,msg))
  const create=async(opts:any)=>{
    const r=await run(()=>request<{sid:string}>('/api/new',{...opts,fromSpace:snapshot?.space.id}))
    if(r){await load(r.sid);if(opts.aiTrial||opts.understand)go('intelligence');if(opts.corpus)go('clues','',{tab:'提及对象'});notify(opts.aiTrial?'已加入两份虚构笔记，正在用所选模型测试。':opts.corpus?'已打开独立的虚构研究空间':opts.sample?'已进入虚构示例':'已创建独立个人空间')}
  }
  const checkSources=async(ids:string[])=>{
    await run(async()=>{
      const put:Item[]=[]
      let docs=0,errors=0
      const updates=await Promise.all(s.feeds.filter(f=>ids.includes(f.id)).map(f=>checkFeed(f,s)))
      for(const {feed,doc} of updates){
        put.push(feed);if(feed.error)errors++;if(doc){docs++;put.push(doc)}
      }
      if(put.length){await saveDirect({title:'检查网页来源 · 新增 '+docs+' 份待核资料',put},'');notify('网页检查完成，新增 '+docs+' 份待核资料'+(errors?'，'+errors+' 个来源未取得内容':''),!!errors)}
    })
  }
  const autoChecked=useRef(new Set<string>())
  useEffect(()=>{
    if(!s.feeds||!snapshot||!ai||stack.length||busy)return
    const stamp=(k:string)=>[snapshot.space.id,k,now].join('/')
    const due=s.feeds.filter(f=>f.auto&&Date.now()-f.last>=86400000&&!autoChecked.current.has(stamp(f.id))).slice(0,4)
    if(!due.length)return
    due.forEach(f=>autoChecked.current.add(stamp(f.id)));void checkSources(due.map(f=>f.id))
  },[snapshot,now,feedTick,busy,stack.length,ai?.space,ai?.mode])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(stack.length||e.isComposing||e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable]'))return
      if(e.key.toLowerCase()==='n'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();open('doc')}
      if(e.key==='?'){e.preventDefault();open('guide')}
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  },[stack.length])
  if(error)return <div className="splash"><Logo size={54}/><h2>暂时无法读取本地空间</h2><p>{error}</p><Btn onClick={()=>location.reload()}>重新连接</Btn></div>
  if(!snapshot||!a)return <div className="splash"><Logo size={54}/><h2>择境</h2><p>正在读取本地数据…</p></div>
  const {space,history}=snapshot
  const value:Context={s,a,ai,manageAI,refreshAI,space,spaces:workspace.spaces,dir:workspace.dir,history,busy,previous,save,open,close,clear,ask,notify,go,page:view.page,arg:view.arg,selected,pick:Pick,
    load:async id=>{if(lock.current){notify('正在处理当前空间的修改，完成后即可切换');return}await load(id)},create,run,reload:()=>load(space.id),stack,checkSources,changeLevel:level=>{if(level!==a.level)void save({title:'切换研究层级到'+level,put:[{...s.profile,level}]},'')}}
  return <AppContext.Provider value={value}><Shell key={space.id} navId={view.index}/>{msg&&<Toast key={stack.length} msg={msg} hide={()=>Msg(null)}/>}</AppContext.Provider>
}
class Boundary extends React.Component<React.PropsWithChildren,{error:string}>{
  state={error:''}
  static getDerivedStateFromError(e:Error){return {error:e.message}}
  render(){return this.state.error?<div className="splash"><Logo size={50}/><h2>页面遇到问题</h2><p>{this.state.error}</p><Btn onClick={()=>{location.hash='board';location.reload()}}>重新载入总览</Btn></div>:this.props.children}
}
createRoot(document.getElementById('root')!).render(<Boundary><App/></Boundary>)
