import React,{useMemo,useState,useEffect} from 'react'
import {ArrowRight,ArrowUpRight,Box as Cube,CalendarDays,ChevronRight,CircleHelp,Compass,ExternalLink,FileSearch2,Globe2,Layers3,MapPin,Maximize2,Minimize2,Network,Orbit,Plus,RotateCcw,ScanSearch,Settings2,SlidersHorizontal,Workflow} from 'lucide-react'
import {analyze,bound,explain,relationImpact,valueLabel,evidenceSlice,claimDate} from '../core/engine.ts'
import {ancestors,day,fmt,isLevel,levels,referenced,unique} from '../core/model.ts'
import {estimate,graphEvidence} from '../core/intelligence.ts'
import type {Level} from '../core/model.ts'
import {topicKey,decisionScene,distance,geoscene,graphColors,relationScene} from '../core/geometry.ts'
import type {GraphLink,View} from '../core/geometry.ts'
import {Box,Btn,Divider,DocLink,Empty,EntityIcon,Field,H,IconBtn,LevelBar,Note,PageTitle,Pane,Pick,Score,Status,Switch,Tag,Toggle,classes,useApp,chars} from './shared.tsx'
import {SceneView} from './Scene.tsx'

export function Model(){
  const {s,a:base,open,go,selected,pick,arg,ask,changeLevel:levelAction}=useApp()
  const [view,V]=useState<View>(arg?.view||'知识关系')
  const [preview,P]=useState<boolean>(!!arg?.preview),[chosen,U]=useState<Level|undefined>(arg?.level)
  const [strict,F]=useState(false),[withDocs,D]=useState(!!arg?.withDocs),[localOnly,L]=useState(false),[online,O]=useState(false)
  const [offlineError,B]=useState(false),[full,Z]=useState(false),[labels,Hl]=useState(true),[link,R]=useState<GraphLink|null>(null)
  const [sc,S]=useState(''),[stamp,Y]=useState(''),[axis,A]=useState<string[]>([])
  const dates=useMemo(()=>unique([...s.docs.filter(d=>!d.inactiveAt&&d.check!=='已否定').flatMap(d=>[d.date,...d.claims.filter(c=>!c.inactiveAt&&c.check!=='已否定').map(c=>claimDate(d,c))]).filter(x=>x&&x<=base.asOf),base.asOf,...(stamp?[stamp]:[])]).sort(),[s,stamp,base.asOf])
  const asOf=stamp||day(),scenario=s.scenarios.find(v=>v.id===sc)
  const state=useMemo(()=>({...s,docs:graphEvidence(s,strict,stamp),
    profile:scenario?{...s.profile,metrics:scenario.metrics}:s.profile}),[s,strict,stamp,scenario])
  const hasAI=s.docs.some(d=>!d.inactiveAt&&d.ai&&d.check!=='已否定')
  const aiMode=hasAI&&preview&&!strict&&!scenario
  const study=useMemo(()=>aiMode?estimate(state,asOf,chosen??base.level,!!arg?.force):null,[aiMode,state,asOf,chosen,base.level,arg?.force])
  const a=useMemo(()=>study?.result??analyze(state,{...scenario,asOf,level:scenario?.level??base.level}),[state,scenario,asOf,base.level,study])
  const topics=study?.ideas
  const topic=topics?.find(g=>topicKey(g.metric.key)===selected)
  const focus=(selected.startsWith('topic:')&&(!topic||view!=='知识关系')?'':selected)||a.leader?.entity.id||s.entities[0]?.id||''
  const keys=useMemo(()=>unique([...axis.filter(k=>a.metrics.some(m=>m.key===k)),...a.metrics.filter(m=>m.weight>0).map(m=>m.key),...a.metrics.map(m=>m.key)]).slice(0,3),[axis,a])
  const scene=useMemo(()=>view==='知识关系'?relationScene(state,a,focus,strict,withDocs,localOnly,false,topics):view==='地理空间'?geoscene(state,a,focus):decisionScene(a,keys),[view,state,a,focus,strict,withDocs,localOnly,keys,topics])
  const obj=a.entities.get(focus),row=a.rows.find(r=>r.entity.id===focus)
  const work=state.profile.metrics.find(m=>m.key===focus)
  const related=scene.links.filter(e=>e.from===focus||e.to===focus)
  const refs=topic&&view==='知识关系'?topic.docs:evidenceSlice(state.docs,strict,'',asOf).filter(d=>!a.excluded.has(a.group.get(d.id)!)&&(referenced(d).includes(focus)||d.claims.some(c=>c.key===focus)))
  const coords=obj&&ancestors(obj,a.entities).find(t=>t.point)?.point
  const name=(k:string)=>scene.nodes.find(n=>n.id===k)?.label||a.entities.get(k)?.name||state.profile.metrics.find(m=>m.key===k)?.label||'未命名'
  const jump=(key:string)=>{
    if(s.docs.some(d=>d.id===key))open('doc',key)
    else {pick(key);R(null)}
  }
  useEffect(()=>{R(null)},[view,asOf,sc,strict])
  useEffect(()=>{if(!full)return;const fn=(e:KeyboardEvent)=>{if(e.key==='Escape')Z(false)};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)},[full])
  function swap(i:number,k:string){
    const next=[...keys],pos=next.indexOf(k)
    if(pos>=0)next[pos]=next[i]
    next[i]=k;A(next)
  }
  const network=()=>online?O(false):ask('为这次查看加载在线底图？','将向 OpenStreetMap 请求当前视野内的地图瓦片。对方可获知 IP 和大致查看范围。不会发送你的笔记、名称或评分。切换页面后关闭。','本次开启',()=>{B(false);O(true)})
  useEffect(()=>{R(null)},[strict,stamp,view,sc,preview,chosen,s])
  const coordsMissing=view==='地理空间'&&!scene.nodes.length
  const notEnough=view==='决策空间'&&keys.length<3
  const empty=!scene.nodes.length||notEnough
  const axisLabels=['X · 横向','Y · 纵深','Z · 高度']
  return <div className={classes('page stack modelPage',full&&'fullscreen')}>
    {!full&&<PageTitle title="三维探索" sub="在三种视角之间保留同一选择。点击节点或关系，检查来源与影响。">
      <Btn icon={Plus} onClick={()=>open('node')}>新增对象</Btn>
      <Btn icon={SlidersHorizontal} onClick={()=>go('compare',focus)}>情景推演</Btn></PageTitle>}
    <div className="modelTop between wrap"><Switch options={['知识关系','地理空间','决策空间']} value={view} on={V}/>
      <div className="row wrap tight">
        {hasAI&&<Toggle value={aiMode} on={P} disabled={!!scenario||strict}>AI 初判</Toggle>}
        <Pick value={sc} on={k=>{S(k);Y(s.scenarios.find(x=>x.id===k)?.asOf||'')}} label="推演版本" options={[['','现状'],...s.scenarios.map(f=>[f.id,f.name] as [string,string])]}/>
        {!sc?<Pick value={a.level} on={k=>{S('');if(aiMode)U(k);else levelAction(k)}} options={levels} label="研究层级"/>:<Tag tone="purple">{scenario?.level} · 假设</Tag>}
        <IconBtn label={full?'退出全屏':'全屏观察'} icon={full?Minimize2:Maximize2} onClick={()=>Z(!full)}/>
      </div>
    </div>
    {aiMode&&!full&&<div className="aiModelNote between wrap"><span>{view==='知识关系'?'紫色指标节点连接同口径观测，虚线表示待核实或条件关联。可勾选“证据节点”追溯原文。':'本视图包含未核实的 AI 读数。'} {study?.cold?'当前为等权试算。':'当前按家庭需求初判。'}</span><Btn sm kind="text" onClick={()=>go('intelligence')}>返回 AI 研判</Btn></div>}
    <div className="modelGrid">
      <div className="modelStage">
        <div className="stageTop">
          {view==='知识关系'&&<><Toggle value={withDocs} on={D}>证据节点</Toggle><Toggle value={localOnly} on={L}>只看邻接</Toggle></>}
          {view==='地理空间'&&<Btn kind="quiet" sm icon={Globe2} onClick={network}>{online?'关闭在线底图':'在线底图'}</Btn>}
          {view==='决策空间'&&keys.map((k,i)=><Pick key={i} label={axisLabels[i]} value={k} on={v=>swap(i,v)} options={a.metrics.map(m=>[m.key,axisLabels[i][0]+' · '+m.label])}/>)}
          <Toggle value={labels} on={Hl}>名称</Toggle>
        </div>
        {empty?<Empty icon={Cube} title={coordsMissing?'还没有坐标':notEnough?'需要三个指标':view==='决策空间'?'没有三项数值齐全的对象':'尚未建立研究对象'} body={coordsMissing?'在对象档案或家庭地点中添加经纬度。':view==='决策空间'?'可切换坐标轴、补全证据或增加本层级的指标。':'先从一个板块、地点或房源开始。'}>
          <Btn sm kind="soft" onClick={()=>view==='决策空间'?go('family'):open('node',obj?.id)}>{view==='决策空间'?'家庭需求':obj?'编辑对象':'新增对象'}</Btn>
        </Empty>:<SceneView scene={scene} selected={focus} onPick={jump} onLink={R} resetKey={view} online={online} labels={labels} fill onMapError={()=>B(true)}/>}
        <div className="stageBottom">
          {view==='知识关系'?unique(scene.nodes.map(n=>n.kind)).map(k=><span key={k}><i style={{background:graphColors[k]}}/>{k}</span>):view==='决策空间'?<><span><i style={{background:'#68dcbd'}}/>可比较</span><span><i style={{background:'#ffb65d'}}/>待核</span><span><i style={{background:'#ed917f'}}/>拦截</span><span>半径表示分数下界</span></>:<><span>高度代表分数下界</span><span>星号表示借用上级坐标</span><span>直线距离不等于通勤</span></>}
        </div>
      </div>
      <Box className="modelInspector stack">
        <div className="between"><b>定位与检查</b><Tag>{scene.nodes.length} 节点</Tag></div>
        <Pick label="定位研究对象" value={focus} on={jump} options={[...s.entities.map(e=>[e.id,e.kind+' · '+e.name] as [string,string]),...state.profile.metrics.filter(m=>m.commute).map(m=>[m.key,'地点 · '+m.place] as [string,string]),...(view==='知识关系'&&topics?topics.map(t=>[topicKey(t.metric.key),'指标 · '+t.metric.label] as [string,string]):[])]}/>
        {link?<><div className="stack tight">
          <div className="row wrap"><b>{name(link.from)}</b><ArrowRight size={16}/><b>{name(link.to)}</b></div>
          <div className="row wrap"><Tag tone="green">{link.verb}</Tag>{link.hypothetical&&<Tag tone="purple">条件或待核实</Tag>}</div>
          <p>{link.note||'对象档案中记录的上级与下级关系。'}</p>
          {link.docs?<><b>同一关系 · {link.docs.length} 份资料</b><small>上方为第一份说明。多份资料可能来自同一来源。</small>
            {link.docs.slice(0,8).map(id=><DocLink key={id} doc={s.docs.find(d=>d.id===id)!}/>)}
            {link.docs.length>8&&<Btn sm onClick={()=>go('library','',{ids:link.docs})}>查看这组资料</Btn>}</>:link.doc&&s.docs.find(d=>d.id===link.doc)&&<DocLink doc={s.docs.find(d=>d.id===link.doc)!}/>}
          <Btn sm onClick={()=>R(null)}>返回对象</Btn></div></>:<>
          {obj&&<div className="stack tight">
            <div className="row"><EntityIcon kind={obj.kind}/><div className="grow"><h3>{obj.name}</h3><small>{ancestors(obj,a.entities).reverse().map(e=>e.kind).join(' / ')}</small></div>
              {row&&<Score r={row}/>}</div>
            {row&&<><div className="row wrap"><Status row={row}/><Tag>{row.signal}</Tag></div><p>{explain(row)}</p></>}
            {view==='决策空间'&&row&&keys.map((k,i)=>{const c=row.cells.find(c=>c.metric.key===k);return c&&<div className="between" key={k}><small>{axisLabels[i]} · {c.metric.label}</small><b>{valueLabel(c)}</b></div>})}
            {view==='地理空间'&&coords&&<div className="subcard"><small>经纬度 {fmt(coords.lon,5)}, {fmt(coords.lat,5)}</small>{state.profile.metrics.filter(m=>m.commute&&m.enabled&&m.point).map(m=><p key={m.key}>{m.place} · {fmt(distance(coords,m.point!),2)} km</p>)}</div>}
            {!scene.nodes.some(n=>n.id===obj.id)&&<small>当前对象未进入该视图。请检查层级、坐标或选定的三个观测。</small>}
            <div className="row wrap"><Btn sm icon={Settings2} onClick={()=>open('node',obj.id)}>对象档案</Btn>
              <Btn sm icon={Workflow} onClick={()=>open('trace',obj.id,{analysis:a})}>影响追溯</Btn>
              {row&&<Btn sm kind="soft" onClick={()=>open('detail',obj.id,{analysis:a,state})}>分析依据</Btn>}</div>
          </div>}
          {topic&&view==='知识关系'&&<div className="stack tight"><div className="row wrap"><h3>{topic.metric.label}</h3><Tag tone="purple">AI 提炼</Tag></div>
            <small>{topic.direction} · {topic.values.length} 条可用读数 · {topic.docs.length} 份资料</small>
            <p>{topic.reason}</p><Note>{topic.question}</Note>
            <Btn sm onClick={()=>open('metric',topic.metric.key,{suggestion:topic.adopted?undefined:topic.metric,fromAi:true})}>{topic.adopted?'检查家庭设置':'设为家庭指标'}</Btn></div>}
          {work&&<><h3>{work.label}</h3><p>{bound(work)} · 权重 {work.weight}</p><Btn sm onClick={()=>go('family')}>家庭设置</Btn></>}
          {related.length>0&&<div><H title={'相邻关系 · '+related.length}/>{related.slice(0,15).map((l,i)=><button key={i} className="clickLine" onClick={()=>R(l)}><div><b>{name(l.from===focus?l.to:l.from)}</b><div className="muted">{l.verb}{l.hypothetical?' · 条件或待核':''}</div></div><ChevronRight size={14}/></button>)}</div>}
          {refs.length>0&&<div><H title={'关联资料 · '+refs.length}/>{refs.slice(0,4).map(d=><DocLink key={d.id} doc={d}/>)}<Btn sm kind="text" onClick={()=>go('library','',topic?{ids:refs.map(d=>d.id)}:{target:obj?.id})}>完整资料库</Btn></div>}
        </>}
      </Box>
    </div>
    <Box className="timeStrip"><div className="between wrap"><b>按资料日期回放</b><Tag tone="green">{asOf}{!stamp?' · 今天':''}</Tag><Toggle value={strict} on={F}>仅已核实</Toggle></div>
      <input aria-label="资料日期回放" type="range" min={0} max={dates.length-1} disabled={dates.length<2} value={Math.max(0,dates.indexOf(asOf))} onChange={e=>Y(dates[+e.target.value]===day()?'':dates[+e.target.value])}/>
      <div className="between wrap"><small>{dates[0]}　{strict?'只用已核实的单项观测和关系试算，待核冲突会隐藏。':'按观测日期和选定条件回放。'}历史版本保留当时的对象和判断。</small><Btn sm kind="text" onClick={()=>go('history')}>版本回看</Btn></div>
    </Box>
    {offlineError&&online&&<Note tone="warn">部分底图未能加载。坐标、距离和其他功能仍可离线使用。</Note>}
    {!!scene.hiddenLinks&&<small>已优先显示选中对象的关系。其余 {scene.hiddenLinks} 条关系可切换焦点或只看邻接。</small>}
    {scene.omitted>0&&<small>{scene.omitted} 个对象未显示。{view==='地理空间'?'缺少坐标。':view==='决策空间'?aiMode?'缺少可用于所选坐标轴的读数。':'缺少一个或多个坐标轴的已核实值。':'当前已过滤或超过 160 个对象，选择对象后优先显示邻居。'}</small>}
  </div>

}
