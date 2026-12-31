import React,{useMemo,useState} from 'react'
import {ArrowRight,Blocks,Check,ChevronRight,ClipboardPlus,Edit3,Eye,FilePlus,FolderTree,GitMerge,Layers3,LocateFixed,MapPinned,Navigation,Network,Plus,Settings2,Trash2} from 'lucide-react'
import {ancestors,day,isLevel,kinds,levels,newDoc,newEntity,referenced,unique} from '../core/model.ts'
import type {Entity,Kind,Evidence,Item} from '../core/model.ts'
import {relationImpact} from '../core/engine.ts'
import {Box,Btn,ChipInput,Divider,DocLink,Empty,EntityChips,EntityIcon,EntitySelect,Field,H,IconBtn,More,Note,PageTitle,Pane,Pick,PointInputs,SaveButton,SearchBox,SettingRow,Switch,Tag,Toggle,classes,useApp} from './shared.tsx'

export function MergeDialog({entityId}:{entityId:string}){
  const {s,a,ask,save,close,clear,notify}=useApp()
  const source=a.entities.get(entityId)!
  const [target,T]=useState('')
  const dest=a.entities.get(target)
  const docs=a.byEntity.get(entityId)||[]
  const replace=(x:string)=>x===entityId?target:x
  async function submit(){
    if(!dest)return
    const put:Item[]=[{...dest,generated:undefined,aliases:unique([...dest.aliases,...source.aliases,source.name]).filter(x=>x!==dest.name),
      note:[dest.note,source.note?'合并自 '+source.name+' · '+source.note:''].filter(Boolean).join('\n')}]
    for(const d of docs){
      const edges=d.edges.map(e=>({...e,from:replace(e.from),to:replace(e.to),condition:replace(e.condition)}))
      if(edges.some(e=>e.from===e.to))return notify('两对象之间存在直接关系，请先核对资料「'+d.title+'」并移除该关系',true)
      put.push({...d,ai:d.ai?{...d.ai,targets:unique(d.ai.targets.map(replace))}:undefined,targets:unique(d.targets.map(replace)),claims:d.claims.map(c=>({...c,target:replace(c.target),condition:replace(c.condition)})),edges})
    }
    for(const n of s.entities.filter(n=>n.parent===source.id))put.push({...n,parent:target})
    for(const f of s.feeds.filter(f=>f.target===source.id))put.push({...f,target})
    for(const sc of s.scenarios.filter(sc=>sc.plans.includes(source.id)))put.push({...sc,plans:unique(sc.plans.map(replace))})
    if(s.profile.decided===source.id)put.push({...s.profile,decided:target})
    if(await save({title:'合并「'+source.name+'」到「'+dest.name+'」',put,drop:[source.id]}))clear()
  }
  return <Pane title={'合并「'+source.name+'」'} compact icon={GitMerge} actions={<><Btn onClick={close}>取消</Btn><Btn kind="primary" disabled={!dest} onClick={()=>ask('确认是同一个对象？','原名称会成为别名，历史观测原值保留。目标对象的位置、上级和关注状态优先。','合并并重算',submit)}>合并并重算</Btn></>}>
    <Field label="保留的对象"><EntitySelect value={target} on={T} include={e=>e.kind===source.kind&&e.id!==source.id} empty="选择同层对象"/></Field>
    <Note tone="warn">将迁移 {docs.length} 份关联资料和 {s.entities.filter(n=>n.parent===source.id).length} 个下级对象。同名不一定同址，请先核实。</Note>
  </Pane>
}
export function NodeEditor({entityId,data}:{entityId?:string,data?:any}){
  const {a,s,save,open,notify,close,go,ask}=useApp()
  const old=entityId?a.entities.get(entityId):undefined
  const [e,E]=useState<Entity>(()=>structuredClone(old||newEntity(data?.name||'',data?.kind||a.level,data?.parent||'')))
  const change=(p:Partial<Entity>)=>E({...e,...p})
  const refs=a.byEntity.get(e.id)||[]
  const children=s.entities.filter(t=>t.parent===e.id)
  const deps=relationImpact(s,a,e.id)
  const inUse=!!refs.length||!!children.length||s.profile.decided===e.id||s.feeds.some(f=>f.target===e.id)||s.scenarios.some(t=>t.plans.includes(e.id))
  const submit=async()=>{
    if(!e.name.trim())return notify('请填写对象名称',true)
    if(s.entities.some(t=>t.id!==e.id&&t.kind===e.kind&&t.parent===e.parent&&t.name===e.name.trim()))return notify('同一上级下有同名对象，请补充期数、门牌或确认使用现有对象',true)
    const out={...e,generated:undefined,name:e.name.trim(),status:isLevel(e.kind)?e.status:'背景' as const}
    if(data?.onSelect){data.onSelect(out);close();return}
    if(await save({title:(old?'调整':'新增')+e.kind+'「'+e.name+'」',put:[out]}))close()
  }
  return <Pane title={old?'对象档案':'新增研究对象'} desc={old?old.kind+' · '+refs.length+' 份直接资料':'可以先从板块、小区或一项规划开始'} icon={Layers3}
    actions={<>{old&&!inUse&&<IconBtn icon={Trash2} label="删除对象" onClick={()=>ask('删除「'+e.name+'」？','删除后可从历史版本恢复。','删除对象',async()=>{if(await save({title:'移除「'+e.name+'」',drop:[e.id]}))close()},true)}/>}
    {old&&<Btn sm icon={GitMerge} kind="text" onClick={()=>open('merge',old.id)}>合并重复</Btn>}<div className="grow"/><Btn onClick={close}>取消</Btn><SaveButton onClick={submit}>{old?'保存修改':'创建对象'}</SaveButton></>}>
    {old?.generated&&<Note>这是 AI 从原文提取的对象。请核对名称、层级和上级对象，保存后作为本人维护的档案。</Note>}
    <div className="grid2"><Field label="对象名称" required><input placeholder="例如 青禾里 3 栋" value={e.name} onChange={v=>change({name:v.target.value})}/></Field>
      <Field label="层级或类型"><Pick options={kinds} value={e.kind} disabled={!!old&&inUse} on={kind=>change({kind,parent:'',status:isLevel(kind)?'比较中':'背景'})}/></Field></div>
    <div className="grid2"><Field label="上级范围"><EntitySelect value={e.parent} on={parent=>change({parent})} empty="暂不指定" include={p=>p.id!==e.id&&isLevel(p.kind)&&(!isLevel(e.kind)||levels.indexOf(p.kind)<levels.indexOf(e.kind))}/></Field>
      <Field label="研究状态"><Pick value={e.status} on={status=>change({status})} disabled={!isLevel(e.kind)} options={['比较中','重点关注','暂放','背景']}/></Field></div>
    <small>“暂放”可在推演中重新纳入。“背景”保留关联，不进入比较。已有依赖的对象可停用或合并。</small>
    <Field label="别名" hint="用于发现更多提及。重名时请核对具体范围。"><ChipInput list={e.aliases} on={aliases=>change({aliases})}/></Field>
    <PointInputs point={e.point} on={point=>change({point})}/>
    <Field label="备注"><textarea value={e.note} onChange={v=>change({note:v.target.value})} placeholder="对象背景、期数、边界和待查问题。影响评分的证据请单独收录。" rows={3}/></Field>
    {old&&<>
      <div className="row wrap"><Btn kind="soft" icon={Network} onClick={()=>go('model',old.id)}>在模型中定位</Btn><Btn kind="soft" icon={FilePlus} onClick={()=>open('doc','',{target:old.id})}>补充资料</Btn>
      {isLevel(old.kind)&&old.status!=='背景'&&<Btn icon={ArrowRight} kind="soft" onClick={()=>open('detail',old.id)}>查看分析</Btn>}</div>
      {!!children.length&&<div><H title="下级对象"/><div className="row wrap tight">{children.map(c=><Btn key={c.id} sm onClick={()=>open('node',c.id)}>{c.name}</Btn>)}</div></div>}
      {!!deps.size&&<div><H title="关系与依赖"/>{Array.from(deps).map(([k,rows])=><button key={k} className="clickLine" onClick={()=>open('node',k)}><span>{a.entities.get(k)?.name}</span><small>{unique(rows.map(t=>t.reason)).join(' · ')}</small></button>)}</div>}
      {!!refs.length&&<div><H title={'直接资料 · '+refs.length} action={<Btn kind="text" sm onClick={()=>go('library','',{target:old.id})}>查看全部</Btn>}/>{refs.slice(0,6).map(d=><DocLink doc={d} key={d.id}/>)}</div>}
    </>}
  </Pane>
}
export function Objects(){
  const {s,a,open,go,save}=useApp()
  const [filter,F]=useState('全部对象'),[q,Q]=useState(''),[n,N]=useState(40)
  const sorted=useMemo(()=>s.entities.map(e=>({e,path:ancestors(e,a.entities).reverse()})).sort((x,y)=>x.path.map(t=>t.name).join('/').localeCompare(y.path.map(t=>t.name).join('/'),'zh-CN')),[s,a])
  const rows=sorted.filter(({e,path})=>(filter==='全部对象'||filter===e.kind||filter===e.status)&&[...path.map(t=>t.name),...e.aliases].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  return <div className="page stack">
    <PageTitle title="研究对象" sub="从板块到房间，沿范围追溯资料。交通、道路和规划可以独立建模。"><Btn icon={Network} onClick={()=>go('model')}>三维探索</Btn><Btn icon={Plus} kind="primary" onClick={()=>open('node')}>新增对象</Btn></PageTitle>
    <Box className="stack">
      <div className="toolbar"><SearchBox value={q} on={Q} placeholder="名称、别名或上级范围"/><Pick value={filter} on={F} label="筛选类型" options={['全部对象',...kinds,'暂放','重点关注','背景']}/><small>{rows.length} 个对象</small></div>
      <div className="list">{rows.slice(0,n).map(({e,path})=>{
        const kind=e.kind
        return <div className="objRow" key={e.id}>
          <button className="objMain" onClick={()=>open('node',e.id)} style={{paddingLeft:filter==='全部对象'&&!q?(path.length-1)*15:0}}>
            <EntityIcon kind={kind}/><div className="grow"><div className="row wrap tight"><b>{e.name}</b><Tag>{kind}</Tag>{e.status!=='比较中'&&e.status!=='背景'&&<Tag tone={e.status==='暂放'?'amber':'green'}>{e.status}</Tag>}</div><small>{[s.profile.city,...path.slice(0,-1).map(t=>t.name)].join(' / ')} · {a.byEntity.get(e.id)?.length||0} 份资料</small></div>{e.point&&<MapPinned size={15}/>}</button>
          <div className="row tight">{isLevel(kind)&&kind!=='房源'&&<IconBtn label="新建下级" icon={FolderTree} onClick={()=>open('node','',{parent:e.id,kind:levels[levels.indexOf(kind)+1]})}/>}
            <IconBtn label="补充资料" icon={ClipboardPlus} onClick={()=>open('doc','',{target:e.id})}/>
            <IconBtn label="图中定位" icon={Network} onClick={()=>go('model',e.id)}/>
            <Btn sm kind="soft" onClick={()=>open(isLevel(kind)&&e.status!=='背景'?'detail':'node',e.id)}>{isLevel(kind)&&e.status!=='背景'?'分析':'档案'}</Btn></div>
        </div>})}</div>
      {!rows.length&&<Empty title={s.entities.length?'没有匹配对象':'从正在考虑的对象开始'} body="输入一项规划、一座车站、一个板块或一处明确房源。" icon={Layers3}><Btn icon={Plus} onClick={()=>open('node')}>新增对象</Btn></Empty>}
      <More total={rows.length} n={n} on={N}/>
    </Box>
  </div>
}
