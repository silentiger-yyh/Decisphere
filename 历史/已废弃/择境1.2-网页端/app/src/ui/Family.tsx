import React,{useMemo,useState} from 'react'
import {ArrowDown,ArrowRight,ArrowUp,Blocks,BriefcaseBusiness,Check,ChevronRight,CircleHelp,Flag,Footprints,Goal,Heart,Info,LocateFixed,MapPin,Plus,Scale,Settings2,SlidersHorizontal,Sparkles,Trash2,UserRound,UsersRound,Waypoints,Wallet} from 'lucide-react'
import {Curve} from './Curve.tsx'
import {commute,validHalf,fmt,id,levels,makeMetric,makeProfile,unique} from '../core/model.ts'
import type {Metric,Profile,State,Level} from '../core/model.ts'
import {analyze,bound,utility} from '../core/engine.ts'
import {discover,derivedKey} from '../core/extract.ts'
import {Bar,Box,Btn,Divider,Empty,Field,H,IconBtn,LevelBar,Note,Num,PageTitle,Pane,Pick,PointInputs,SaveButton,SettingRow,Switch,Tag,Toggle,classes,useApp} from './shared.tsx'

export function MetricDialog({metricId,data}:{metricId?:string,data?:any}){
  const {s,a,close,notify,save,ask}=useApp()
  const p=s.profile,old=p.metrics.find(m=>m.key===metricId)
  const [m,M]=useState<Metric>(()=>structuredClone(data?.suggestion||old||(data?.commute?commute('',''):makeMetric(id('custom'),'','分',5,1,10,{personal:true,levels:[a.level]}))))
  const change=(patch:Partial<Metric>)=>M(o=>({...o,...patch}))
  const fixed=!!old&&['cost','bed','area','quote','sold','noise','park','light','fee'].includes(old.key)
  const refs=s.docs.filter(d=>d.claims.some(c=>c.key===m.key))
  const locked=!!refs.length||fixed
  const preview=useMemo(()=>{
    const ms=[...p.metrics.filter(t=>t.key!==m.key),m]
    if(!m.enabled||!m.levels.includes(a.level)||m.ideal===m.worst||!validHalf(m))return null
    const test=analyze(s,{metrics:ms})
    return {total:test.visible.length,known:test.visible.filter(r=>r.cells.some(c=>c.metric.key===m.key&&c.val!==null)).length,
      from:a.headline||'暂无',to:test.headline||'暂无',ready:test.ready.length,
      share:test.weight?100*m.weight/test.weight:0}
  },[s,m,a])
  const submit=async()=>{
    const k=!old&&!data?.suggestion&&!m.commute?derivedKey(m.label,m.unit):m.key
    const metric={...m,key:k,label:(m.commute?m.member+' · '+m.place:m.label).trim(),unit:m.unit.trim()}
    if(!metric.label||m.commute&&(!m.member.trim()||!m.place.trim()))return notify('请补全名称、成员和地点',true)
    if(m.key==='cost'&&m.limit!==null&&m.limit<=0||m.key==='bed'&&m.limit!==null&&(!Number.isInteger(m.limit)||m.limit<0)||m.commute&&m.limit!==null&&m.limit<0)return notify('请检查预算、卧室数或通勤上限的取值',true)
    if(!metric.levels.length)return notify('请选择适用层级',true)
    if(['cost','quote','sold','noise','fee','park'].includes(m.key)&&metric.ideal>metric.worst||['area','bed','light'].includes(m.key)&&metric.ideal<metric.worst)return notify('与基础字段的方向不符。若有不同评价口径，请单独新建指标。',true)
    if(!validHalf(metric))return notify('50 分对应值必须位于满分值和零分值之间',true)
    if(metric.ideal===metric.worst)return notify('满分值和零分值需要不同',true)
    if(p.metrics.some(t=>t.key!==old?.key&&(t.label.trim()===metric.label||t.key===k)))return notify('已存在同名指标，请编辑原有指标',true)
    if([m.ideal,m.worst,m.weight,m.maxAge].some(v=>!Number.isFinite(v))||m.weight<0||m.maxAge<0)return notify('请完整填写非负权重、复核期和评分锚点',true)
    if(m.commute&&m.ideal>=m.worst)return notify('通勤时间越短越好，满分值需低于零分值',true)
    const metrics=old?p.metrics.map(t=>t.key===old.key?metric:t):[...p.metrics,metric]
    if(await save({title:(old?'调整':'启用')+'「'+metric.label+'」 · 权重 '+metric.weight+' · '+bound(metric),put:[{...p,metrics,ignored:p.ignored.filter(t=>t!==k)}]}))close()
  }
  const off=async()=>{if(!old)return;if(await save({title:'停用「'+old.label+'」，保留证据',put:[{...p,metrics:p.metrics.map(t=>t.key===old.key?{...t,enabled:false}:t)}]}))close()}
  const low=m.ideal<m.worst
  return <Pane title={old?'调整指标':m.commute?'添加常去地点':data?.suggestion?'确认候选指标':'添加家庭指标'} desc={refs.length+' 份资料有此项观测'} icon={m.commute?MapPin:SlidersHorizontal} actions={<>
    {old&&old.enabled&&<Btn kind="text" onClick={()=>ask('停用「'+old.label+'」？','所有观测原文保留，可随时重新启用。','停用指标',off)}>停用指标</Btn>}
    <div className="grow"/><Btn onClick={close}>取消</Btn><SaveButton onClick={submit}>保存并重算</SaveButton></>}>
    {data?.suggestion&&<Note>{data?.fromAi?'AI 提炼指标，择境据此给出试算方向与起始权重。':'权重与方向由本地规则建议。'}请核对适用层级、方向，按家庭情况填写可接受范围。</Note>}
    {m.commute?<><div className="grid2"><Field label="家庭成员" required><input disabled={locked} value={m.member} placeholder="自己 / 伴侣 / 父母" onChange={e=>change({member:e.target.value})}/></Field>
      <Field label="工作地点或常去地点" required><input disabled={locked} value={m.place} placeholder="工作室、医院、学校…" onChange={e=>change({place:e.target.value})}/></Field></div>
      <PointInputs point={m.point} on={point=>change({point})}/>
      <small>每个地点独立计权，支持同一成员多地通勤。建议统一门到门观测口径，直线距离不作为路程。{locked?'已有路线资料，迁址请另建地点。':''}</small></>:<div className="grid2">
      <Field label="指标名称" required><input value={m.label} disabled={fixed} placeholder="例如 雨天门前积水" onChange={e=>change({label:e.target.value})}/></Field>
      <Field label="单位"><input value={m.unit} disabled={locked} placeholder="例如 次、秒、分" onChange={e=>change({unit:e.target.value})}/></Field>
    </div>}
    {!m.commute&&!fixed&&<Field label="什么方向更符合家庭需求" hint="方向同时决定硬限制是上限还是下限。切换方向会交换满分值和零分值。">
      <Switch value={low?'low':'high'} options={[[ 'low','越低越好'],['high','越高越好']]} on={v=>{if((v==='low')!==low)change({ideal:m.worst,worst:m.ideal})}}/>
    </Field>}
    {((['quote','sold'].includes(m.key)&&p.metrics.some(t=>t.key==='cost'&&t.enabled&&t.weight>0))||(/地铁站|到站|轨道站|距站|步行至地铁/.test(m.label)&&p.metrics.some(t=>t.commute&&t.enabled&&t.weight>0)))&&<Note tone="warn">这项可能已包含在总成本或通勤时间里。若不能说明额外价值，建议将本项权重设为 0，单独观察。</Note>}
    <div className="grid2"><Field label="相对权重" hint="填 0 可只设硬限制"><Num value={m.weight} min={0} on={v=>change({weight:v??0})}/></Field>
      <Field label={low?'最高可接受值':'最低可接受值'} hint="留空则不设硬限制"><Num value={m.limit} on={limit=>change({limit})} unit={m.unit} placeholder="不限"/></Field>
      <Field label="满分值"><Num value={m.ideal} on={v=>change({ideal:v??0})} unit={m.unit}/></Field>
      <Field label="零分值"><Num value={m.worst} on={v=>change({worst:v??0})} unit={m.unit}/></Field>
    </div>
    <details open={m.half!==undefined?true:undefined}><summary>调整分数曲线 · {m.half===undefined?'等比例变化':'两段变化'}</summary>
      <Field label="50 分对应值" hint="留空按等比例计分。可设成半数满意度的读数，例如 20 分钟满分、60 分钟零分、45 分钟得 50 分。之后每多 1 分钟扣分更多。"><Num value={m.half??null} unit={m.unit} on={v=>change({half:v??undefined})} placeholder={'默认 '+fmt((m.ideal+m.worst)/2,3)}/></Field>
      <Curve m={m}/>
    </details>
    <div className="scaleBox"><div className="between"><b>{m.ideal===m.worst?'锚点不能相同':low?'越低越好':'越高越好'}</b><Tag tone={m.limit===null?'neutral':'amber'}>{bound(m)}</Tag></div>
      {m.half===undefined?<><div className="scaleLine"><i/><i/><i/></div><div className="between"><small>{fmt(m.worst,3)}{m.unit} · 0 分</small><small>{fmt((m.worst+m.ideal)/2,3)}{m.unit} · 50 分</small><small>{fmt(m.ideal,3)}{m.unit} · 100 分</small></div></>:<small>50 分时为 {m.half}{m.unit} · 硬限制单独检查</small>}</div>
    <div className="stack tiny"><b>适用层级</b><div className="row wrap">{levels.map(l=><Toggle key={l} disabled={['cost','quote','sold','bed','area'].includes(m.key)&&l!=='房源'} value={m.levels.includes(l)} on={v=>change({levels:v?[...m.levels,l]:m.levels.filter(t=>t!==l)})}>{l}</Toggle>)}</div></div>
    <div className="grid2"><Field label="多少天后复核" hint="0 代表没有固定复核周期"><Num unit="天" value={m.maxAge} on={v=>change({maxAge:v??0})} min={0}/></Field>
      <Field label="不同日期的同类观测"><Pick value={m.latest?'new':'all'} on={v=>change({latest:v==='new'})} options={[['new','采用最近核实快照'],['all','保留全部，矛盾时复核']]}/></Field></div>
    <Field label="指标口径"><textarea rows={3} value={m.desc} placeholder="时间段、测量方法、评分标准等" onChange={e=>change({desc:e.target.value})}/></Field>
    {!m.commute&&!fixed&&<Toggle value={m.personal} on={personal=>change({personal})}>允许采用本人核实的主观体验量表</Toggle>}
    <Toggle value={m.enabled} on={enabled=>change({enabled})}>启用此指标</Toggle>
    {preview&&<Note>保存后占当前层级 {fmt(preview.share)}%，{preview.known}/{preview.total} 个对象有可用值。当前优先项从「{preview.from}」变为「{preview.to}」，共 {preview.ready} 个可比较。</Note>}
  </Pane>
}
export function Family(){
  const {s,a,space,save,open,go,ask}=useApp(),p=s.profile
  const [goal,G]=useState(p.goals)
  const [showInactive,I]=useState(false)
  const trips=p.metrics.filter(m=>m.commute&&m.enabled)
  const regular=p.metrics.filter(m=>!m.commute&&m.enabled&&(m.weight||m.limit!==null))
  const off=p.metrics.filter(m=>!m.enabled||!m.commute&&!m.weight&&m.limit===null)
  const cache=useMemo(()=>discover(s),[s])
  const total=trips.reduce((n,m)=>n+m.weight,0)
  function render(m:Metric){
    const used=a.metrics.some(c=>c.key===m.key)
    const count=s.docs.filter(d=>d.claims.some(c=>c.key===m.key)).length
    return <button key={m.key} className="ruleRow" onClick={()=>open('metric',m.key)}>
      <div className="grow"><div className="row wrap tight"><b>{m.label}</b>{m.limit!==null&&<Tag tone="amber">{bound(m)}</Tag>}{!m.enabled&&<Tag>已停用</Tag>}</div><div className="muted">{m.levels.join(' · ')}　{count} 份资料</div></div>
      <div className="anchorCols"><span>{m.ideal<m.worst?'越低越好':'越高越好'}</span><small>满分 {m.ideal}{m.unit} · 零分 {m.worst}{m.unit}{m.half!==undefined?' · 50 分 '+m.half+m.unit:''}</small></div>
      <div className="weightCol"><span>{used?(m.weight?fmt(a.weight?100*m.weight/a.weight:0)+'%':'仅门槛'):'未计权'}</span><Bar value={used&&a.weight?100*m.weight/a.weight:0}/></div><ChevronRight size={16}/></button>
  }
  return <div className="page stack">
    <PageTitle title="家庭需求" sub="先确定不能妥协的门槛，再分配可以权衡的偏好。所有调整都能回看。"><Btn icon={Scale} disabled={a.metrics.filter(m=>m.weight>0).length<2} onClick={()=>open('calibrate')}>取舍校准</Btn><Btn icon={SlidersHorizontal} onClick={()=>go('compare')}>先试算</Btn><Btn icon={Plus} kind="primary" onClick={()=>open('metric')}>自定义指标</Btn></PageTitle>
    <div className="grid2 familyTop">
      <Box className="stack"><H title="家庭与长期目标" action={<Tag tone="green">{p.city}</Tag>}/>
        <textarea rows={5} value={goal} onChange={e=>G(e.target.value)} placeholder="例如未来两年计划换工作，周末照顾父母。把涉及取舍的条件转为右侧地点或下方指标。"/>
        <div className="between wrap"><small>文字保留为决策背景，不会暗中加减分。</small><Btn disabled={goal===p.goals} sm onClick={()=>save({title:'更新家庭长期目标',put:[{...p,goals:goal}]})}>保存目标</Btn></div></Box>
      <Box className="stack"><H title="通勤与常去地点" action={<Btn sm icon={Plus} onClick={()=>open('metric','',{commute:true})}>添加地点</Btn>}/>
        {trips.length?<div className="list">{trips.map((m,i)=><button className="tripRow" key={m.key} onClick={()=>open('metric',m.key)}>
          <span className={'tripSymbol t'+i%3}><MapPin size={17}/></span><div className="grow"><b>{m.member} · {m.place}</b><div className="muted">{bound(m)} · {m.point?'有坐标':'未标坐标'} · 相对权重 {m.weight}</div></div><strong>{total?fmt(100*m.weight/total):0}%</strong><ChevronRight size={16}/></button>)}</div>:<Empty title="添加第一处常去地点" icon={MapPin} body="同一家庭多处目的地，各自设置重要性和最长时间。"/>}
        <small>百分比仅表示各地点在通勤组内的优先级。所有地点都单独检查门槛。</small></Box>
    </div>
    <Box className="stack"><H title="评分与门槛" hint={'当前按'+a.level+'计算，权重总和 '+fmt(a.weight)+'。仅在启用的同层指标中归一化。'} action={<LevelBar/>}/>
      {!space.demo&&!p.metrics.find(m=>m.key==='cost')?.limit&&<Note tone="warn">尚未设置最高购置总成本。默认锚点仅作起点，请按家庭实际情况调整。<Btn kind="text" sm onClick={()=>open('metric','cost')}>设置预算</Btn></Note>}
      <div className="list">{[...regular,...trips].map(render)}</div>
      <div className="between wrap"><Btn kind="text" onClick={()=>I(!showInactive)}>{showInactive?'收起':'展开'} {off.length} 项未计权或已停用指标</Btn>
        <Btn icon={CircleHelp} kind="quiet" sm onClick={()=>open('how')}>评分如何计算</Btn></div>
      {showInactive&&<div className="list">{off.map(render)}</div>}
    </Box>
    <Box><H title="从资料里发现的其他指标" action={<Btn kind="text" onClick={()=>go('clues')}>审阅全部 <ArrowRight size={15}/></Btn>}/>
      <div className="row wrap">{cache.length?cache.slice(0,6).map(g=><Btn key={g.key} kind="soft" sm icon={Plus} onClick={()=>open('metric',g.key,{suggestion:g.suggestion})}>{g.label} · {g.range}</Btn>):<p className="muted">录入自定义观测或重复出现的主题后，在这里确认新的评价方式。</p>}</div></Box>
  </div>
}
