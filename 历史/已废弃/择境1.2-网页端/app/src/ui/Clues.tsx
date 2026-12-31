import React,{useState,useMemo} from 'react'
import {ArrowRight,BookOpen,CheckCheck,ChevronRight,EyeOff,FileText,Filter,Fingerprint,GitBranch,GraduationCap,HelpCircle,Info,Lightbulb,Link2,Network,Plus,ScanText,ShieldAlert,Tags,Unlink,Waypoints} from 'lucide-react'
import {day,fmt,isLevel,kinds,makeMetric,newEntity,referenced,unique} from '../core/model.ts'
import type {Entity,Evidence,Item,Kind} from '../core/model.ts'
import {discover,identify,measurements,derivedKey} from '../core/extract.ts'
import type {Discovery} from '../core/extract.ts'
import {Fragility} from './Robust.tsx'
import {proposeSubjects} from '../core/identity.ts'
import {mine,materialize} from '../core/mining.ts'
import type {Pattern} from '../core/mining.ts'
import {analyze,bound,explain,reasonInactive,relationImpact,valueLabel} from '../core/engine.ts'
import {Bar,Box,Btn,CheckTag,Divider,DocLink,Empty,EntityIcon,EntitySelect,Field,H,IconBtn,More,Note,PageTitle,Pane,Pick,SaveButton,SearchBox,Switch,Tag,Toggle,classes,useApp,chars} from './shared.tsx'

export function MentionDialog({data:g}:{data:ReturnType<typeof mine>['mentions'][number]}){
  const {s,a,save,close,notify}=useApp()
  const [name,N]=useState(g.name),[kind,K]=useState(g.kind),[known,E]=useState('')
  const [selected,S]=useState<string[]>([]),[n,L]=useState(20),[filter,F]=useState('')
  const refs=g.refs.filter(d=>d.text.includes(filter))
  const submit=async()=>{
    if(!name.trim())return
    const target=known?a.entities.get(known)!:newEntity(name.trim(),kind)
    if(!known&&s.entities.some(e=>e.name===name.trim()&&e.kind===kind))return notify('已有同名对象，请改为关联已知对象',true)
    const put:Item[]=known?[]:[target]
    for(const d of g.refs.filter(d=>selected.includes(d.id)))put.push({...d,targets:unique([...d.targets,target.id])})
    if(await save({title:'建立「'+target.name+'」与 '+selected.length+' 份资料的关联',put}))close()
  }
  return <Pane title={'核对「'+g.name+'」的提及'} icon={Fingerprint} wide actions={<><Btn onClick={close}>取消</Btn><SaveButton onClick={submit} disabled={!!known&&!selected.length}>{known?'关联':'建立对象并关联'} {selected.length} 条</SaveButton></>}>
    <Note>仅标记提及，暂不生成计分值。同名楼盘、不同分期和不同城市请分开检查。</Note>
    <Field label="关联已有对象，或新建"><EntitySelect value={known} on={E} empty="新建对象"/></Field>
    {!known&&<div className="grid2"><Field label="名称"><input value={name} onChange={e=>N(e.target.value)}/></Field><Field label="层级"><Pick value={kind} on={K} options={kinds}/></Field></div>}
    <div className="between wrap"><SearchBox value={filter} on={F} placeholder="在提及中筛选原文"/><Toggle value={refs.length>0&&refs.every(d=>selected.includes(d.id))} on={v=>S(v?unique([...selected,...refs.map(d=>d.id)]):selected.filter(k=>!refs.some(d=>d.id===k)))}>选择当前 {refs.length} 条</Toggle></div>
    <div className="list">{refs.slice(0,n).map(d=><label className="checkDoc" key={d.id}><input type="checkbox" checked={selected.includes(d.id)} onChange={e=>S(e.target.checked?[...selected,d.id]:selected.filter(k=>k!==d.id))}/><div><b>{d.source} · {d.date||'日期待补'}</b><p>{chars(d.text,260)}</p></div></label>)}</div>
    <More total={refs.length} n={n} on={L}/>
  </Pane>
}
export function PatternDialog({pattern:g}:{pattern:Pattern}){
  const {s,a,close,open,notify,save,go}=useApp()
  const [label,L]=useState(g.label),[metric,M]=useState(s.profile.metrics.find(m=>m.label===g.label&&m.unit===g.unit)?.key||'')
  const initial=useMemo(()=>proposeSubjects(s,g),[s,g])
  const [targets,T]=useState<Record<string,string>>({}),[verified,V]=useState<Record<string,boolean>>({})
  const [n,N]=useState(12),[expanded,E]=useState(false),[date,D]=useState(''),[tree,W]=useState<Record<string,boolean>>({})
  const indices=expanded?g.hits.map((h,i)=>i):initial.first
  const field=s.profile.metrics.find(m=>m.key===metric)||{label:label.trim(),key:derivedKey(label.trim(),g.unit),unit:g.unit}
  const selected=Object.keys(targets).filter(k=>!!targets[k]).map(Number)
  const choose=(i:number,k:string)=>{T(p=>({...p,[i]:k}));V(p=>({...p,[i]:false}));W(p=>({...p,[i]:false}))}
  const submit=async()=>{
    if(!field.label)return notify('请填写观测名称',true)
    const draft=new Map<string,Evidence>()
    const created=new Map<string,Entity>()
    for(const [i,hit] of g.hits.entries()){
      const guess=initial.guesses[i]
      const target=targets[i];if(!target)continue
      const doc=draft.get(hit.doc.id)??s.docs.find(d=>d.id===hit.doc.id)
      if(!doc||doc.check!=='待核实')continue
      const c=materialize(hit,target,field)
      if(doc.claims.some(x=>x.key===c.key&&x.target===target&&x.value===c.value))continue
      if(guess?.target?.id===target)guess.chain.forEach(e=>created.set(e.id,e))
      if(!doc.date&&date)c.observedOn=date
      if(verified[i]){
        if(!doc.date&&!date)return notify('已核实读数需要补上实际观测日期',true)
        c.check='已核实'
      }
      if(tree[i])c.tree=true
      draft.set(doc.id,{...doc,targets:unique([...doc.targets,target]),claims:[...doc.claims,c]})
    }
    if(!draft.size)return notify('请先指定对象，已存在的相同观测不会重复保存',true)
    if(await save({title:'提取 '+field.label+' · '+draft.size+' 份观测',put:[...created.values(),...draft.values()]},'已保存观测，可到候选指标确认计分口径')){
      close();go('clues','',{tab:'候选指标'})
    }
  }
  const candidates=indices.filter(i=>initial.guesses[i].target&&g.hits[i].doc.check==='待核实')
  const auto=()=>{const patch:Record<number,string>={};candidates.slice(0,80).forEach(i=>{patch[i]=initial.guesses[i].target!.id});T(p=>({...p,...patch}));V({});W({});N(Math.max(12,Math.min(candidates.length,80)))}
  return <Pane title={'复核「'+g.label+'」观测'} wide desc={'共 '+g.hits.length+' 组读数 · '+g.origins+' 条来源链'} icon={ScanText} actions={<><Btn onClick={close}>取消</Btn><SaveButton onClick={submit} disabled={!selected.length}>保存 {selected.length} 项观测</SaveButton></>}>
    <Note>同一组重复测量取中位数，单次读数原样保留。核对范围、日期与单位，再逐条确认。尚未确认的观测作为线索保存。</Note>
    <div className="grid2">
      <Field label="映射到已有指标"><Pick value={metric} on={v=>{M(v);V({});W({})}} options={[['','保留为新指标'],...s.profile.metrics.filter(m=>m.unit===g.unit).map(m=>[m.key,m.label] as [string,string])]}/></Field>
      {!metric?<Field label={'观测名称 · '+g.unit}><input value={label} onChange={e=>{L(e.target.value);V({})}}/></Field>:<Field label="当前指标口径"><small>{s.profile.metrics.find(m=>m.key===metric)?.desc||field.label}</small></Field>}
    </div>
    {g.hits.some(h=>!h.doc.date)&&<Field label="缺少日期时采用的观测日" hint="只在明确知道同一批测量日期时填写。未填写的读数仅作线索。"><input aria-label="补充观测日" type="date" value={date} onChange={e=>{D(e.target.value);V({})}}/></Field>}
    <div className="between wrap">
      <Btn sm kind="soft" onClick={auto} disabled={!candidates.length}>填入 {Math.min(80,candidates.length)} 项建议归属</Btn>
      {initial.first.length<g.hits.length&&<Toggle value={expanded} on={expanded=>{E(expanded);T({});V({});W({});N(12)}}>显示全部同源副本</Toggle>}
    </div>
    {initial.first.length<g.hits.length&&!expanded&&<small>同源、同值且建议对象相同的副本暂时折叠，显示 {initial.first.length} 组。展开会重置选择。原始材料没有删除。</small>}
    {indices.slice(0,n).map(i=>{
      const hit=g.hits[i],guess=initial.guesses[i],proposed=guess.target
      const existing=s.entities.find(e=>e.id===targets[i])
      const chosen=existing||proposed?.id===targets[i]&&proposed||null
      const canTree=chosen&&['板块','小区','楼栋'].includes(chosen.kind)&&!['cost','bed','quote','sold','area','floor'].includes(field.key)
      return <div key={i} className="subcard stack tight">
        <div className="between"><b>{hit.values.join('、')} {hit.unit} {hit.values.length>1?' → 中位数 '+fmt(hit.value,3):''}</b><Btn sm kind="text" onClick={()=>open('doc',hit.doc.id)}>原始资料</Btn></div>
        <p>{hit.quote}</p>
        <small>{hit.doc.source} · {hit.doc.date||date||'日期待补'}　{guess.reason}</small>
        {hit.doc.check==='待核实'?<>
          <Pick label="确认对象" value={targets[i]||''} on={k=>choose(i,k)} options={[['','跳过此条，选择对象才添加'],
            ...proposed&&guess.chain.length?[[proposed.id,'新建'+proposed.kind+' · '+proposed.name] as [string,string]]:[],
            ...s.entities.map(e=>[e.id,e.kind+' · '+e.name] as [string,string])]}/>
          {chosen&&<div className="row wrap">
            <Toggle value={!!verified[i]} disabled={!hit.doc.date&&!date} on={ok=>V({...verified,[i]:ok})}>已核对本项原文、归属和日期</Toggle>
            {canTree&&<Toggle value={!!tree[i]} on={v=>{W({...tree,[i]:v});V({...verified,[i]:false})}}>下级对象也适用</Toggle>}
          </div>}
        </>:<CheckTag value={hit.doc.check}/>}
      </div>
    })}<More total={indices.length} n={n} on={N}/>
    {!s.entities.length&&!candidates.length&&<Btn icon={Plus} onClick={()=>open('node')}>手动建立对象</Btn>}
  </Pane>
}
export function DiscoverDialog({item:g}:{item:Discovery}){
  const {s,a,save,open,close}=useApp()
  const [n,N]=useState(10)
  const next=useMemo(()=>analyze(s,{metrics:[...s.profile.metrics.filter(m=>m.key!==g.key),g.suggestion]}),[s,g])
  return <Pane title={g.label+' · 发现依据'} icon={Lightbulb} actions={<><Btn onClick={close}>关闭</Btn><Btn kind="primary" onClick={()=>{close();open('metric',g.key,{suggestion:g.suggestion})}}>设置口径与权重</Btn></>}>
    <div className="statsRow"><div><strong>{g.objects}</strong><small>涉及对象</small></div><div><strong>{g.sources}</strong><small>来源链</small></div><div><strong>{g.range}</strong><small>观测范围</small></div></div>
    <Note>{g.why}</Note>
    <div className="subcard"><b>用建议权重 {g.suggestion.weight} 试算，不写入当前偏好</b><p>{a.headline||'未定'} → {next.headline||'未定'}。{next.metrics.some(m=>m.key===g.key)?'只有已核实、口径相同的观测才能收窄分数区间。':'候选指标不适用于当前层级。'}</p></div>
    <div className="list">{g.docs.slice(0,n).map(d=><DocLink key={d.id} doc={d} extra={d.claims.filter(c=>c.key===g.key).map(c=>a.entities.get(c.target)?.name+' '+c.value+c.unit).join('，')}/>)}</div><More n={n} total={g.docs.length} on={N}/>
  </Pane>
}
export function Clues(){
  const {s,a,open,go,save,arg,space}=useApp()
  const data=useMemo(()=>discover(s,a.asOf),[s,a.asOf])
  const found=useMemo(()=>mine(s,a.asOf),[s,a.asOf])
  const [tab,T]=useState<string>(arg?.tab||'优先核实')
  const [n,N]=useState(12)
  const hide=(key:string)=>save({title:'暂不采用一项发现',put:[{...s.profile,ignored:unique([...s.profile.ignored,key])}]})
  const shared=useMemo(()=>s.entities.map(e=>({e,deps:relationImpact(s,a,e.id)})).filter(x=>x.deps.size>1&&(!isLevel(x.e.kind)||x.e.status==='背景')).sort((a,b)=>b.deps.size-a.deps.size),[s,a])
  const unlinked=s.docs.filter(d=>!referenced(d).length).length
  const duplicate=s.docs.length-a.members.size
  const paused=a.rows.filter(r=>r.paused&&r.verdict==='可比较')
  const observations=found.patterns.filter(g=>!data.some(x=>x.label===g.label))
  const tabs=[['优先核实',a.tasks.length],['候选指标',data.length],['提及对象',found.mentions.length],['数值模式',observations.length],['共同影响',shared.length+found.pairs.length],['来源依赖',''],['资料偏差',duplicate]] as const
  return <div className="page stack">
    <PageTitle title="分析发现" sub="从积累的原文中寻找共同对象、观测差异和风险。每项发现都能退回原文。">
      {space.demo&&<Btn icon={ScanText} onClick={()=>open('import','',{sample:true})}>试读 1,200 条来稿</Btn>}
      <Btn icon={CheckCheck} onClick={()=>open('review')}>集中核对</Btn>
      <Btn icon={Plus} kind="primary" onClick={()=>open('metric')}>定义指标</Btn>
    </PageTitle>
    <Box className="stack">
      <div className="filterLine">{tabs.map(([k,count])=><button key={k} className={classes(tab===k&&'active')} onClick={()=>{T(k);N(12)}}>{k} <span>{count}</span></button>)}</div>
      {tab==='优先核实'&&<>
        <Note>优先检查可能改变当前首选的硬门槛，再看冲突和可能影响的分值。这里的“可能”是分数上界判断，不是概率。</Note>
        {a.tasks.slice(0,n).map(({r,c,mayChange,action},i)=><div key={i} className="taskLine">
          <span className="badgeIndex">{String(i+1).padStart(2,'0')}</span><div className="grow"><div className="row wrap tight"><b>{r.entity.name} · {c.metric.label}</b><Tag tone={mayChange?'amber':'neutral'}>{mayChange?'可能影响首选':'补全信息'}</Tag>{c.gate==='待核'&&<Tag tone="red">硬限制</Tag>}</div>
            <div className="muted">{c.reason}。{c.metric.limit!==null?'需 '+bound(c.metric)+'。':''}最多影响 {fmt(c.hi-c.lo)} 分。</div></div><Btn sm onClick={()=>open('cell',r.entity.id,{key:c.metric.key})}>{action}</Btn>
        </div>)}
        {!a.tasks.length&&<Empty icon={CheckCheck} title={a.rows.length?'当前没有待核实的计分缺口':'先建立比较对象与家庭条件'} body="未关联的资料可以在“提及对象”或“数值模式”中整理。"/>}
        {paused.map(r=><div key={r.entity.id} className="suggestion"><div><b>重新关注 · {r.entity.name}</b><p>现有条件下可比较，{r.match} 分。{explain(r)}</p></div><Btn onClick={()=>open('detail',r.entity.id)}>重新查看</Btn></div>)}
        <More total={a.tasks.length} n={n} on={N}/>
      </>}
      {tab==='候选指标'&&<>
        <Note>对相同单位的观测分组，用不同对象间的范围找差异。未量化的重复词仅作问题线索。提及次数不决定权重。</Note>
        <div className="cards2">{data.slice(0,n).map(g=><div key={g.key} className="subcard stack tight">
          <div className="between"><b>{g.label}</b><Tag tone={g.quant?'green':'amber'}>{g.range}</Tag></div>
          <p>{g.why}</p><small>{g.sources} 条来源链 · {g.objects} 个对象 · {g.quant?'数值观测':'重复主题'}</small>
          <div className="row wrap"><Btn sm kind="soft" icon={ArrowRight} onClick={()=>open('discover','',g)}>依据和影响</Btn><Btn sm kind="quiet" icon={EyeOff} onClick={()=>hide(g.key)}>忽略</Btn></div>
        </div>)}</div>
        {!data.length&&<Empty icon={Lightbulb} title="还没有未采用的指标" body="在资料中添加自定义数值观测，或关联多份含相同主题的原文。"/>}
        <More total={data.length} n={n} on={N}/>
      </>}
      {tab==='提及对象'&&<>
        <Note>在不同来源中寻找反复出现的地名、站名和楼盘名。先确认名称、地点和层级，再决定关联哪些原文。</Note>
        <div className="cards2">{found.mentions.slice(0,n).map(g=><div key={g.name} className="subcard stack tight">
          <div className="between"><b>{g.name}</b><Tag>{g.kind} · {g.origins} 链 / {g.refs.length} 份</Tag></div>
          <p>{g.examples[0]}</p><div className="row"><Btn sm kind="soft" icon={Link2} onClick={()=>open('link','',g)}>检查并关联</Btn><Btn sm kind="quiet" onClick={()=>hide('name_'+g.name)}>忽略</Btn></div>
        </div>)}</div>
        {!found.mentions.length&&<Empty title="尚无重复出现的新对象" body="可以手动建立对象、添加别名，或在资料库选择多条记录后批量关联。"/>}<More total={found.mentions.length} n={n} on={N}/>
      </>}
      {tab==='数值模式'&&<>
        <Note>按“相邻短语 + 单位”归组，保留每组读数。这些数值未经人工核实，不直接给任何对象打分。</Note>
        {observations.slice(0,n).map(p=><div key={p.key} className="taskLine"><div className="grow"><b>{p.label} · {p.min}{p.max!==p.min?'–'+p.max:''}{p.unit}</b><p>{chars(p.hits[0].quote,110)}</p><small>{p.origins} 条来源链 · {p.hits.length} 组读数 {p.hits.some(t=>t.values.length>1)?' · 含重复测量':''}</small></div><Btn sm onClick={()=>open('pattern','',p)}>核对读数</Btn></div>)}
        {!observations.length&&<Empty icon={ScanText} title="暂无可归并的数值模式" body="尝试导入多次通勤、价格或生活设施记录。"/>}<More total={observations.length} n={n} on={N}/>
      </>}
      {tab==='共同影响'&&<>
        {shared.map(({e,deps})=><div className="taskLine" key={e.id}><EntityIcon kind={e.kind}/><div className="grow"><b>{e.name} · 关联 {deps.size} 个对象</b>
          <p>{Array.from(deps.keys()).map(k=>a.entities.get(k)?.name).join('、')}</p><small>{unique(Array.from(deps.values()).flatMap(v=>v.map(t=>t.reason))).join(' · ')}</small></div>
          <Btn sm icon={Network} onClick={()=>go('model',e.id)}>展开依赖</Btn><Btn sm icon={GitBranch} onClick={()=>open('trace',e.id)}>影响追溯</Btn>{s.docs.some(d=>d.claims.some(c=>c.condition===e.id))&&<Btn sm kind="soft" onClick={()=>go('compare','',{plan:e.id})}>试算条件</Btn>}</div>)}
        {found.pairs.slice(0,n).map(p=><div key={p.from.id+p.to.id} className="taskLine"><GitBranch size={18}/><div className="grow"><b>{p.from.name} 和 {p.to.name}</b><p>在 {p.refs.size} 条来源链中共同出现。尚未判断是否存在实际影响。</p></div><Btn sm onClick={()=>open('doc',Array.from(p.refs.values())[0].id)}>核对原文</Btn></div>)}
        {!shared.length&&!found.pairs.length&&<Empty title="暂无跨对象的共同线索" body="在资料中关联两个对象、建立关系或标记同一规划条件。"/>}
      </>}
      {tab==='来源依赖'&&<Fragility/>}
      {tab==='资料偏差'&&<>
        <div className="statsRow"><div><strong>{s.docs.length}</strong><small>原始资料</small></div><div><strong>{a.members.size}</strong><small>合并后来源链</small></div><div><strong>{unlinked}</strong><small>未关联</small></div><div><strong>{s.docs.filter(d=>!d.date).length}</strong><small>缺少日期</small></div></div>
        <Note>链数按声明的来源编号、重复正文、链接和文件保守合并，可能把相似模板归为同组。多链不等于已经验证来源彼此独立。</Note>
        <H title="关注是否过于集中" hint="直接关联资料量，只能反映关注程度，不能代表质量或适配性。"/>
        {a.rows.slice().sort((a,b)=>b.nDocs-a.nDocs).slice(0,n).map(r=><button className="clickLine" key={r.entity.id} onClick={()=>go('library','',{target:r.entity.id})}><b>{r.entity.name}</b><div className="grow"><Bar value={r.nDocs*100/Math.max(1,s.docs.length)}/></div><span>{r.nDocs} 份 · 核实 {fmt(r.firm,0)}%</span></button>)}
        <div className="row wrap"><Btn onClick={()=>go('library','',{filter:'同源'})}>检查同源资料</Btn><Btn onClick={()=>go('library','',{filter:'未关联'})}>整理未关联资料</Btn></div>
      </>}
      {!!s.profile.ignored.length&&<Btn kind="text" sm onClick={()=>save({title:'恢复被忽略的发现',put:[{...s.profile,ignored:[]}]})}>恢复 {s.profile.ignored.length} 条已忽略发现</Btn>}
    </Box>
  </div>
}
