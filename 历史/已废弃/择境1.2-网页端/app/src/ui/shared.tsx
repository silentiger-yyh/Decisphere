import React,{createContext,useContext,useRef,useState,useEffect,useMemo} from 'react'
import {ArrowLeft,ArrowRight,Check,ChevronDown,ChevronRight,ChevronUp,CircleHelp,FileText,LoaderCircle,Plus,Search,X,Home,Blocks,MapPin,Network,Building2,TrainFront,Route,Trees,Milestone,Layers3,CheckCircle2,TriangleAlert,Flag,Printer} from 'lucide-react'
import {fmt,levels,day,unique} from '../core/model.ts'
import type {State,Space,Version,Change,Level,Entity,Metric,Evidence,Kind,Item} from '../core/model.ts'
import type {Analysis,Cell,Row,Flag as CellFlag} from '../core/engine.ts'
import {valueLabel,bound} from '../core/engine.ts'
import type {Snapshot} from './api.ts'
import type {AiAction,QueueState} from '../core/intelligence.ts'
export type Page='intelligence'|'board'|'model'|'compare'|'clues'|'library'|'objects'|'family'|'history'|'settings'
export type DialogName='archive'|'edition'|'trail'|'models'|'doc'|'node'|'detail'|'import'|'newspace'|'metric'|'how'|'confirm'|'file'|'source'|'tag'|'report'|'final'|'cell'|'discover'|'hypothesis'|'link'|'space'|'timeline'|'guide'|'pattern'|'note'|'merge'|'calibrate'|'proposals'|'trace'|'review'
export type OpenDialog={name:DialogName,id?:string,data?:any,uid:number}
export type Context={
  s:State,a:Analysis,space:Space,spaces:Space[],dir:string,history:Version[],busy:boolean,previous:Snapshot|null,
  ai?:QueueState,manageAI:(action:AiAction,ids?:string[])=>Promise<boolean>,refreshAI:()=>Promise<void>,
  save:(change:Change,success?:string)=>Promise<boolean>,notify:(s:string,err?:boolean)=>void,
  open:(name:DialogName,id?:string,data?:any)=>void,close:()=>void,clear:()=>void,
  go:(name:Page,focus?:string,arg?:any)=>void,page:Page,arg:any,selected:string,pick:(id:string)=>void,
  load:(id:string)=>Promise<void>,create:(opts:any)=>Promise<void>,run:<T,>(fn:()=>Promise<T>)=>Promise<T|undefined>,
  changeLevel:(v:Level)=>void,ask:(title:string,body:string,confirm:string,act:()=>Promise<void>|void,danger?:boolean)=>void,
  reload:()=>Promise<void>,stack:OpenDialog[],checkSources:(ids:string[])=>Promise<void>
}
export const AppContext=createContext<Context>(null as any)
export const useApp=()=>useContext(AppContext)
export const classes=(...x:(string|boolean|undefined|null)[])=>x.filter(Boolean).join(' ')
export const chars=(s:string,n=70)=>s.length>n?s.slice(0,n)+'…':s
export const time=(n:number)=>new Date(n).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
export const kindIcon:Record<Kind,typeof Home>={'板块':Blocks,'小区':Building2,'楼栋':Layers3,'房源':Home,'配套':Trees,'交通':TrainFront,'道路':Route,'规划':Milestone,'其他':MapPin}
export const paint:Record<Kind,string>={'板块':'#ba8c50','小区':'#26887c','楼栋':'#668ac0','房源':'#426aac','配套':'#629843','交通':'#aa8055','道路':'#c16c4e','规划':'#8e72bf','其他':'#779197'}
export function EntityIcon({kind,size=18}:{kind:Kind,size?:number}){
  const I=kindIcon[kind];return <span className="entityIcon" style={{background:paint[kind]+'16',color:paint[kind]}}><I size={size}/></span>
}
export const Logo=({size=34}:{size?:number})=><svg width={size} height={size} viewBox="0 0 44 44" fill="none" aria-hidden><path d="M22 2.5 39 12v20L22 41.5 5 32V12Z" stroke="currentColor" strokeWidth="2.7" strokeLinejoin="round"/><path d="M6 12.6 22 22l16-9.4M22 40V22m-8-5v10l8 4.8M30 8l-16 9" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round"/><circle cx="30" cy="26" r="3.1" fill="#dba55f"/></svg>
type BtnProps=React.ButtonHTMLAttributes<HTMLButtonElement>&{icon?:typeof Home,kind?:'primary'|'ghost'|'text'|'danger'|'quiet'|'dark'|'soft',sm?:boolean,loading?:boolean}
export function Btn({icon:I,children,kind='ghost',sm,loading,className,disabled,...rest}:BtnProps){
  return <button type="button" className={classes('btn',kind,sm&&'sm',!children&&'square',className)} {...rest} disabled={disabled||loading}>{loading?<LoaderCircle className="spin" size={16}/>:I?<I size={sm?15:17}/>:null}{children}</button>
}
export const IconBtn=({label,icon,...rest}:BtnProps&{label:string})=><Btn icon={icon} title={label} aria-label={label} kind="quiet" {...rest}/>
export function Tag({children,tone='neutral',dot=false,title}:{children:React.ReactNode,tone?:string,dot?:boolean,title?:string}){
  return <span className={'tag '+tone} title={title}>{dot&&<i/>}{children}</span>
}
export const verdictColor=(r:Row)=>r.paused&&!r.rank?'neutral':r.verdict==='可比较'?'green':r.gate==='拦截'?'red':r.verdict==='未设指标'?'neutral':'amber'
export const Status=({row:r}:{row:Row})=><Tag dot tone={verdictColor(r)}>{r.paused&&!r.rank?'已暂放':r.verdict}</Tag>
export const FlagTag=({flag:f}:{flag:CellFlag})=><Tag tone={f==='确定'?'green':f==='冲突'?'red':f==='缺失'||f==='不适用'?'neutral':f==='假设'?'purple':'amber'}>{f}</Tag>
export const CheckTag=({value:v}:{value:Evidence['check']})=><Tag tone={v==='已核实'?'green':v==='已否定'?'red':'amber'}>{v}</Tag>
export const H=({title,hint,action,kicker}:{title:React.ReactNode,hint?:React.ReactNode,action?:React.ReactNode,kicker?:string})=><div className="sectionTitle"><div>{kicker&&<div className="kicker">{kicker}</div>}<h2>{title}</h2>{hint&&<div className="muted">{hint}</div>}</div>{action&&<div className="row wrap">{action}</div>}</div>
export function PageTitle({children,title,sub}:{children?:React.ReactNode,title:string,sub?:React.ReactNode}){
  return <div className="pageTitle"><div><h1>{title}</h1>{sub&&<div className="subtitle">{sub}</div>}</div><div className="row wrap actions">{children}</div></div>
}
export function Box({children,className='',...rest}:React.HTMLAttributes<HTMLElement>){
  return <section className={'box '+className} {...rest}>{children}</section>
}
export function Empty({title,body,children,icon:I=Network}:{title:string,body?:string,children?:React.ReactNode,icon?:typeof Home}){
  return <div className="empty"><div className="emptyMark"><I size={26}/></div><h3>{title}</h3>{body&&<p>{body}</p>}<div className="row wrap center">{children}</div></div>
}
export function Note({children,tone='',icon:I=CircleHelp}:{children:React.ReactNode,tone?:string,icon?:typeof Home}){
  return <div className={'note '+tone}><I size={17}/><div>{children}</div></div>
}
export function Field({label,children,hint,className='',required}:{label:React.ReactNode,children:React.ReactNode,hint?:React.ReactNode,className?:string,required?:boolean}){
  return <label className={'field '+className}><span className="fieldLabel">{label}{required&&<b className="req">*</b>}</span>{children}{hint&&<small>{hint}</small>}</label>
}
export function Num({value,on,unit,placeholder,min,max,disabled=false,step='any',label}:{value:number|null,on:(n:number|null)=>void,unit?:string,placeholder?:string,min?:number,max?:number,step?:string|number,disabled?:boolean,label?:string}){
  return <div className="inputWrap"><input type="number" aria-label={label} value={value??''} step={step} onChange={e=>on(e.target.value===''?null:e.target.valueAsNumber)} placeholder={placeholder} min={min} max={max} disabled={disabled}/>{unit&&<span>{unit}</span>}</div>
}
export function Pick<T extends string>({value,on,options,label,disabled,className}:{value:T,on:(x:T)=>void,options:readonly (T|[T,string])[],label?:string,disabled?:boolean,className?:string}){
  return <span className={'picker '+(className||'')}><select aria-label={label} disabled={disabled} value={value} onChange={e=>on(e.target.value as T)}>{options.map(t=>{const [v,s]=typeof t==='string'?[t,t]:t;return <option key={v} value={v}>{s}</option>})}</select><ChevronDown size={15}/></span>
}
export function Switch<T extends string>({value,on,options,light=false}:{value:T,on:(x:T)=>void,options:readonly (T|[T,string])[],light?:boolean}){
  return <div className={'switch '+(light?'light':'')}>{options.map(t=>{const [v,s]=typeof t==='string'?[t,t]:t;return <button type="button" aria-label={s} aria-pressed={value===v} key={v} onClick={()=>on(v)}>{s}</button>})}</div>
}
export function LevelBar({value,on}:{value?:Level,on?:(v:Level)=>void}){
  const {a,changeLevel}=useApp()
  return <Switch value={value||a.level} options={levels} on={on||changeLevel}/>
}
export function Toggle({value,on,children,disabled}:{value:boolean,on:(v:boolean)=>void,children:React.ReactNode,disabled?:boolean}){
  return <label className={'toggle '+(disabled?'disabled':'')}><input type="checkbox" checked={value} disabled={disabled} onChange={e=>on(e.target.checked)}/><span>{children}</span></label>
}
export function SearchBox({value,on,placeholder='搜索'}:{value:string,on:(s:string)=>void,placeholder?:string}){
  return <div className="search"><Search size={17}/><input aria-label={placeholder} type="search" value={value} placeholder={placeholder} onChange={e=>on(e.target.value)}/></div>
}
export function ChipInput({list,on,suggestions=[],placeholder='输入后按回车'}:{list:string[],on:(v:string[])=>void,suggestions?:string[],placeholder?:string}){
  const [q,Q]=useState('')
  function add(s:string){if(s.trim())on(unique([...list,...s.split(/[,，、|\n]/).map(t=>t.trim()).filter(Boolean)]));Q('')}
  return <div className="stack tiny"><div className="chips">{list.map(x=><button type="button" key={x} onClick={()=>on(list.filter(t=>t!==x))}>{x}<X size={13}/></button>)}<input aria-label={placeholder} value={q} placeholder={placeholder} onChange={e=>Q(e.target.value)} onBlur={()=>add(q)} onKeyDown={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Enter'||e.key===','){e.preventDefault();add(q)}}}/></div>
  {!!suggestions.length&&<div className="row wrap tiny">{suggestions.filter(t=>!list.includes(t)&&t.includes(q)).slice(0,9).map(x=><button key={x} className="hintChip" type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>add(x)}>+ {x}</button>)}</div>}</div>
}
export function EntitySelect({value,on,include,empty='选择对象',entities,label='关联对象'}:{value:string,on:(v:string)=>void,include?:(e:Entity)=>boolean,empty?:string,entities?:Entity[],label?:string}){
  const {s}=useApp()
  const es=(entities??s.entities).filter(e=>!include||include(e))
  return <Pick value={value} on={on} label={label} options={[['',empty],...es.map(e=>[e.id,e.kind+' · '+e.name+(e.parent?' / '+(entities??s.entities).find(n=>n.id===e.parent)?.name:'')] as [string,string])]}/>
}
export function EntityChips({value,on,entities}:{value:string[],on:(v:string[])=>void,entities?:Entity[]}){
  const {s}=useApp(),es=entities||s.entities
  return <div className="stack tiny"><div className="row wrap tiny">{value.map(k=><button key={k} className="token" type="button" onClick={()=>on(value.filter(v=>v!==k))}>{es.find(e=>e.id===k)?.name||'未知对象'} <X size={13}/></button>)}</div>
    <EntitySelect value="" on={x=>x&&on([...value,x])} entities={es} empty="添加关联对象" include={e=>!value.includes(e.id)}/></div>
}
export function PointInputs({point,on}:{point:Entity['point'],on:(p:Entity['point'])=>void}){
  const [lng,L]=useState(point?.lon.toString()||''),[lat,A]=useState(point?.lat.toString()||'')
  function set(x:string,y:string){L(x);A(y);on(x&&y?{lon:Number(x),lat:Number(y)}:null)}
  return <div><div className="grid2"><Field label="经度"><input type="number" step="any" min="-180" max="180" placeholder="例 114.305" value={lng} onChange={e=>set(e.target.value,lat)}/></Field><Field label="纬度"><input type="number" step="any" min="-90" max="90" placeholder="例 30.593" value={lat} onChange={e=>set(lng,e.target.value)}/></Field></div>
    <small>{!!lng!==!!lat?'请同时填写经度和纬度，否则不保存位置。':'可留空。空间内使用同一坐标系，建议 WGS84。'}</small></div>
}
export const Divider=()=> <div className="divider"/>
export function Pane({title,desc,children,actions,wide=false,compact=false,onClose,icon:I}:{title:string,desc?:React.ReactNode,children:React.ReactNode,actions?:React.ReactNode,wide?:boolean,compact?:boolean,onClose?:()=>void,icon?:typeof Home}){
  const {close,stack}=useApp()
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close()},[])
  return <dialog ref={ref} className={classes('pane',wide&&'wide',compact&&'compact')} onCancel={e=>{e.preventDefault();(onClose||close)()}} aria-label={title}>
    <header><div className="row">{stack.length>1&&<IconBtn label="返回" icon={ArrowLeft} onClick={onClose||close}/>}{I&&<I size={20}/>}<div><h2>{title}</h2>{desc&&<div className="muted">{desc}</div>}</div></div><IconBtn label="关闭" icon={X} onClick={onClose||close}/></header>
    <div className="paneBody stack">{children}</div>
    {actions&&<footer>{actions}</footer>}
  </dialog>
}
export function Confirm({data}:{data:any}){
  const {close,busy}=useApp()
  return <Pane title={data.title} compact icon={data.danger?TriangleAlert:CheckCircle2} actions={<><Btn onClick={close}>取消</Btn><Btn loading={busy} kind={data.danger?'danger':'primary'} onClick={()=>{close();void data.act()}}>{data.confirm}</Btn></>}><p className="pre">{data.body}</p></Pane>
}
export const Score=({r}:{r:Row})=><span className={'score '+(r.gate==='拦截'?'dim':'')}>{r.match}</span>
export function Bar({value,hi,tone=''}:{value:number,hi?:number,tone?:string}){
  return <div className={'bar '+tone}><i className="limit" style={{width:(hi??value)+'%'}}/><i style={{width:Math.min(100,Math.max(0,value))+'%'}}/></div>
}
export function DocLink({doc,extra,muted}:{doc:Evidence,extra?:React.ReactNode,muted?:boolean}){
  const {open}=useApp()
  return <button className={classes('docLink',muted&&'faded')} onClick={()=>open('doc',doc.id)}><FileText size={17}/><div className="grow"><b>{doc.title}</b>{doc.inactiveAt&&<Tag tone="amber">手动无效</Tag>}<div className="muted">{doc.date||'日期待补'} · {doc.source}{extra&&<> · {extra}</>}</div></div><CheckTag value={doc.check}/><ChevronRight size={15}/></button>
}
export function More({total,n,on}:{total:number,n:number,on:(x:number)=>void}){
  return total>n?<Btn kind="quiet" icon={ChevronDown} onClick={()=>on(n+40)}>再显示 {Math.min(total-n,40)} 条 · 余 {total-n}</Btn>:null
}
export function SettingRow({title,hint,children}:{title:string,hint:string,children:React.ReactNode}){return <div className="settingRow"><div><b>{title}</b><div className="muted">{hint}</div></div><div className="row wrap">{children}</div></div>}
export function SaveButton({onClick,children='保存',disabled=false}:{onClick:()=>void,children?:React.ReactNode,disabled?:boolean}){
  const {busy}=useApp();return <Btn icon={Check} kind="primary" loading={busy} onClick={onClick} disabled={disabled}>{children}</Btn>
}
