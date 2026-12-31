import React,{useEffect,useMemo,useState} from 'react'
import {ArrowRight,ChevronRight,GitBranch,History,Network,ScanSearch} from 'lucide-react'
import {planImpact,reverseConditions,routes,trackedItem} from '../core/traces.ts'
import type {LinkPeriod} from '../core/traces.ts'
import type {Analysis,Row} from '../core/engine.ts'
import {valueLabel} from '../core/engine.ts'
import type {State} from '../core/model.ts'
import {toItems} from '../core/model.ts'
import {Btn,DocLink,Empty,H,More,Note,Pane,Switch,Tag,classes,useApp} from './shared.tsx'
import {request,urlFor} from './api.ts'

const which=(r:Row)=>r.verdict+(r.match==='—'?'':' · '+r.match+' 分')
function Versions({focus}:{focus:string}){
  const {space,go}=useApp()
  const [list,L]=useState<LinkPeriod[]>(),[error,E]=useState(''),[n,N]=useState(12)
  useEffect(()=>{
    let keep=true
    void request<LinkPeriod[]>(urlFor(space.id,'trace?id='+encodeURIComponent(focus))).then(t=>{if(keep)L(t)}).catch(e=>{if(keep)E(e.message)})
    return()=>{keep=false}
  },[focus,space.rev,space.id])
  if(error)return <Note tone="warn">{error}</Note>
  if(!list)return <Note>正在追溯本地各个版本…</Note>
  if(!list.length)return <Empty title="尚无历史引用" body="资料、情景或其他对象引用它时，版本会自动记录。"/>
  return <>
    <Note>按直接引用发生改动的版本分段，涵盖资料、已存情景、下级对象、网页来源和家庭决定。被记录不代表一定参与了得分。</Note>
    {list.slice(0,n).map(v=><div className="subcard stack tight" key={v.rev}>
      <div className="between wrap"><div className="row wrap"><Tag tone="green">v{v.rev}{v.to>v.rev?' – v'+v.to:''}</Tag><b>{v.removed?'直接引用已清空':v.docs+' 份资料 · '+v.scenarios+' 个情景'}</b></div>
        <div className="row wrap"><Btn sm onClick={()=>go('history','',{rev:v.rev,trace:focus})}>回到 v{v.rev}</Btn>{v.to>v.rev&&<Btn sm onClick={()=>go('history','',{rev:v.to,trace:focus})}>回到 v{v.to}</Btn>}</div></div>
      <small>{v.date}　{v.title}</small>
      {v.examples.map((t,i)=><p key={i}>{t}</p>)}
    </div>)}
    <More total={list.length} n={n} on={N}/>
  </>
}
export function HistoricTrace({a,focus}:{a:Analysis,focus:string}){
  const entity=a.entities.get(focus)
  const refs=useMemo(()=>toItems(a.source).map(t=>trackedItem(t,focus)).filter(Boolean),[a,focus])
  const trial=useMemo(()=>planImpact(a,focus),[a,focus])
  if(!entity)return <Note>追溯对象不在这一版中。</Note>
  return <div className="subcard stack tight">
    <H title={'当时的引用 · '+entity.name} hint={refs.length+' 项直接引用。'+(trial.effects.length?'以下只在旧版数据中试算，不修改现状。':'')}/>
    {trial.effects.length>0&&<>
      <div className="row wrap"><b>若当时启用该条件</b><Tag tone="purple">{trial.changed} 项变化</Tag></div>
      <p>当时优先 {a.headline||'未确定'} → {trial.after.headline||'未确定'}</p>
      {trial.effects.filter(r=>r.cells.some(t=>t.changed)).map(r=><p key={r.before.entity.id}>{r.before.entity.name}　{which(r.before)} → {which(r.after)}</p>)}
    </>}
    <details><summary>旧版中直接引用它的项目</summary>{refs.map((t,i)=><p key={i}>{t}</p>)}</details>
  </div>
}
export function TraceDialog({focus,data}:{focus:string,data?:{analysis?:Analysis,initial?:State,tab?:string}}){
  const {s,a:base,close,open,go}=useApp()
  const a=data?.analysis&&data.initial===s?data.analysis:base
  const e=a.entities.get(focus)
  const links=useMemo(()=>reverseConditions(a,focus),[focus,a])
  const impact=useMemo(()=>planImpact(a,focus),[focus,a])
  const [tab,T]=useState<string>(data?.tab||(impact.effects.length||links.length?'条件试算':'顺向关联'))
  const [n,N]=useState(10)
  const paths=useMemo(()=>routes(a,focus,tab==='反向依据'),[focus,a,tab])
  const name=(id:string)=>a.entities.get(id)?.name||'未命名'
  const usePlan=(key:string)=>open('trace',key,{analysis:a,tab:'条件试算'})
  if(!e)return <Pane title="对象已变更"><Note>请返回列表重新选择。</Note></Pane>
  return <Pane wide title={'影响追溯 · '+e.name} icon={GitBranch} desc={a.level+' 层级 · '+a.asOf+(a===base?' · 现状':' · 当前筛选或推演')} actions={<>
    <Btn onClick={close}>返回</Btn><div className="grow"/><Btn icon={Network} onClick={()=>go('model',focus)}>图中查看</Btn>
    {impact.effects.length>0&&<Btn kind="primary" onClick={()=>go('compare','',{plan:focus})}>从现状试算</Btn>}</>}>
    <Switch options={['条件试算','顺向关联','反向依据','历史引用']} value={tab} on={x=>{T(x);N(10)}}/>
    {tab==='历史引用'?<Versions focus={focus}/>:tab==='条件试算'?<>
      {!!links.length&&<>
        <H title="哪些条件可能改变它" hint="包括明确允许沿用的上级观测。点击比较条件成立与不成立两种判断。"/>
        {links.map(k=><button className="clickLine" key={k} onClick={()=>usePlan(k)}><b>{name(k)}</b><ChevronRight size={15}/></button>)}
      </>}
      {impact.effects.length>0?<><div className="subcard stack tight">
        <div className="between wrap"><b>{impact.active?'撤去':'启用'}「{e.name}」会怎样</b><Tag tone="purple">仅切换这一个条件</Tag></div>
        <div className="beforeAfter"><div><small>此前优先</small><h3>{a.headline||'未确定'}</h3></div><ArrowRight size={20}/><div><small>试算后优先</small><h3>{impact.after.headline||'未确定'}</h3></div></div>
        <small>关联 {impact.effects.length} 个对象，{impact.changed} 个对象的读数、状态或硬限制有变化。暂放对象是否参与排序沿用本次设置。</small>
      </div>
      {impact.effects.slice(0,n).map(r=><div className="subcard stack tight" key={r.before.entity.id}>
        <div className="between wrap"><b>{r.before.entity.name}{r.before.paused?' · 暂放':''}</b><span>{which(r.before)} → {which(r.after)}</span></div>
        {r.cells.map(c=><div className="stack tiny" key={c.before.metric.key}>
          <small>{[e.name,...c.via.map(t=>t.name)].join(' → ')}</small>
          <div className="between wrap"><span>{c.before.metric.label}　{valueLabel(c.before)} → {valueLabel(c.after)}</span>
            <Btn sm kind="soft" onClick={()=>open('cell',r.before.entity.id,{analysis:impact.after,state:a.source,key:c.after.metric.key})}>试算依据</Btn></div>
          {!c.changed&&<p>未改变当前判断。{c.after.refs.filter(t=>t.claim.condition===focus&&t.skip).map(t=>t.skip).join('、')||c.after.reason}</p>}
          {c.docs.slice(0,2).map(d=><DocLink key={d.id} doc={d}/>)}
        </div>)}
      </div>)}
      <More total={impact.effects.length} n={n} on={N}/></>:!links.length&&<Empty icon={ScanSearch} title="没有可切换的条件读数" body="顺向关联和反向依据可以查到记录过的关系。需要试算时，为相关对象添加一项有生效条件的观测。"/>}
    </>:<>
      <Note>沿资料记录的方向，给每个可达对象展示一条最短路径，最多五步。虚线标记待核、非事实或附带条件的关系。路径只提供核查线索，不自动证明因果或增加分数。</Note>
      {paths.paths.slice(0,n).map(r=><div className="subcard stack tight" key={r.end.id}>
        <div className="between wrap"><b>{r.end.name}</b><Btn sm onClick={()=>go('model',r.end.id)}>定位对象</Btn></div>
        <div className="traceChain">{r.steps.map((t,i)=><React.Fragment key={i}>
          {!i&&<b>{name(t.from)}</b>}<span className={classes('traceStep',(t.pending||!!t.condition)&&'possible')}>{t.verb} →</span><b>{name(t.to)}</b>
        </React.Fragment>)}</div>
        <details><summary>逐步核查 · {r.steps.length} 步</summary>{r.steps.map((t,i)=><div key={i} className="stack tiny">
          <b>{i+1}. {name(t.from)} → {name(t.to)}</b>
          <p>{t.verb}　{t.note}</p>
          {t.condition&&<small>取决于 {name(t.condition)} · {a.plans.has(t.condition)?'已启用':'未启用'}</small>}
          <DocLink doc={t.doc}/>
        </div>)}</details>
      </div>)}
      {!paths.paths.length&&<Empty title="没有这个方向的有效路径" body="选择其他方向，或在原始资料中为相关对象补充关系。"/>}
      {paths.limited&&<small>部分路径超过五步，可定位末端对象后继续追溯。</small>}
      <More total={paths.paths.length} n={n} on={N}/>
    </>}
  </Pane>
}
