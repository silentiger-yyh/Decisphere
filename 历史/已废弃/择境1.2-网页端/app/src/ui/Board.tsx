import {attention} from '../core/archive.ts'
import {AIJump} from './AiControls.tsx'
import React,{useMemo,useState} from 'react'
import {Activity,AlertCircle,ArrowDownRight,ArrowRight,ArrowUpRight,BookOpen,Box as Cube,Check,ChevronDown,ChevronRight,CircleCheck,CircleHelp,Clock3,Compass,FileBarChart,FilePlus2,Filter,Flag,Footprints,GitBranch,History,Layers3,Lightbulb,LineChart,ListFilter,LocateFixed,MapPin,Network,Plus,Scale,ScanSearch,ShieldCheck,SlidersHorizontal,Star,Target,TrendingUp,UploadCloud,Users,Waypoints} from 'lucide-react'
import {asState,day,fmt,isLevel,levels,unique} from '../core/model.ts'
import type {Entity} from '../core/model.ts'
import {analyze,bound,crossover,differences,explain,valueLabel} from '../core/engine.ts'
import type {Analysis,Row} from '../core/engine.ts'
import {relationScene} from '../core/geometry.ts'
import {discover} from '../core/extract.ts'
import {Box,Bar,Btn,Divider,Empty,EntityIcon,H,IconBtn,LevelBar,More,Note,PageTitle,Score,Status,Switch,Tag,Toggle,classes,useApp,chars,time,verdictColor} from './shared.tsx'
import {SceneView} from './Scene.tsx'

export function ScoreRing({r}:{r:Row}){
  const p=2*Math.PI*47
  return <div className={'scoreRing '+(r.gate==='拦截'?'halt':'')} title="已核实部分得分至所有未知项满分时的上界">
    <svg viewBox="0 0 110 110" aria-hidden><circle className="track" cx={55} cy={55} r={47}/><circle className="potential" cx={55} cy={55} r={47} strokeDasharray={p*r.hi/100+' '+p}/><circle className="progress" cx={55} cy={55} r={47} strokeDasharray={p*r.lo/100+' '+p}/></svg>
    <div><strong className={r.match.includes('–')?'range':''}>{r.match}</strong><small>匹配分</small></div>
  </div>
}
export function Ranking({a,onPick,paused=false,compact=false}:{a:Analysis,onPick?:(r:Row)=>void,paused?:boolean,compact?:boolean}){
  const {open,go,pick}=useApp()
  const [n,N]=useState(12)
  const rows=paused?a.rows:a.visible
  if(!rows.length)return <Empty title={'暂无参与比较的'+a.level} body="可以先收集资料，或切换到已有对象的层级。"><Btn sm icon={Plus} onClick={()=>open('node','',{kind:a.level})}>添加{a.level}</Btn></Empty>
  return <div className={'ranking '+(compact?'condensed':'')}>
    <div className="rankHeader rankGrid"><span>候选{a.level}</span><span>门槛状态</span><span>匹配分</span><span>证据</span><span title="当前适用的指标中有观测线索的比例，含冲突和待核实">覆盖率</span><span/></div>
    {rows.slice(0,n).map(r=><button key={r.entity.id} className={classes('rankGrid','rankEntry',r.rank===1&&'winner')} onClick={()=>{pick(r.entity.id);if(onPick)onPick(r);else open('detail',r.entity.id,{analysis:a})}}>
      <div className="rankName"><span className={'rankIndex '+(r.rank?'good':'')}>{r.rank?String(r.rank).padStart(2,'0'):'–'}</span>
        <div><b>{r.entity.name}{r.entity.status==='重点关注'&&<Star size={13} fill="currentColor" className="gold"/>}</b><small>{r.blocked[0]?r.blocked[0].metric.label+'超限':r.pending[0]?r.pending[0].metric.label+'待核':r.paused?'曾暂放':r.origins+' 条支持来源链'}</small></div></div>
      <div><Status row={r}/></div>
      <div className="rankPoints"><Score r={r}/><Bar value={r.lo} hi={r.hi} tone={verdictColor(r)}/></div>
      <span className="rankSignal">{r.signal}</span><span className="rankCoverage">{fmt(r.coverage,0)}%</span><ChevronRight size={15}/>
    </button>)}
    <More total={rows.length} n={n} on={N}/>
  </div>
}
export function MiniMap({focus}:{focus?:string}){
  const {s,a,go,selected}=useApp()
  const key=focus||selected||a.leader?.entity.id||s.entities[0]?.id||''
  const scene=useMemo(()=>relationScene(s,a,key,false,false,false,true),[s,a,key])
  return <section className="miniMap">
    <div className="mapHeader"><div><div className="kicker">RELATIONS</div><h2>认知关系图</h2></div><button onClick={()=>go('model',key)} aria-label="打开三维探索"><ArrowUpRight size={19}/></button></div>
    {scene.nodes.length?<SceneView scene={scene} mini selected={key} onPick={k=>go('model',k)}/>:<div className="orbPlaceholder"><Cube size={44}/></div>}
    <div className="miniBottom"><span>{s.entities.length} 个对象 · {s.docs.length} 份资料</span><button onClick={()=>go('model',key)}>三维探索 <ArrowRight size={14}/></button></div>
  </section>
}
function Setup(){
  const {s,a,space,open,go}=useApp()
  const p=s.profile
  const active=unique(s.entities.filter(e=>isLevel(e.kind)&&e.status!=='背景').map(e=>e.kind))
  const budget=p.metrics.find(m=>m.key==='cost')
  return <>
    <div className="leadGrid">
      <Box className="startBox">
        <div className="kicker">DECISPHERE　/　{p.city}</div>
        <h2>{!s.docs.length?'从你手头已有的材料开始':s.entities.length?'选择一个有资料的层级':'把反复出现的对象关联起来'}</h2>
        <p>{s.docs.length?'已收录 '+s.docs.length+' 份资料。可以先比较板块或小区，再逐步研究楼栋和房源。':'一段聊天、一张截图或一份表格都可以。暂时不清楚对象和指标也能先保存，后续再检查线索。'}</p>
        <div className="row wrap">
          <Btn icon={FilePlus2} kind="primary" onClick={()=>open('doc')}>收集资料</Btn>
          <Btn icon={UploadCloud} onClick={()=>open('import')}>批量导入</Btn>
          <Btn icon={Plus} onClick={()=>open('node')}>添加对象</Btn>
        </div>
      </Box>
      <MiniMap/>
    </div>
    <Box className="stack">
      <H title="准备第一次比较" hint="顺序不限，随时可以回来补充。" action={<LevelBar/>}/>
      {!!active.length&&<Note>已有对象层级　{active.join('、')}。请切换到对应层级，或检查暂放和背景对象。</Note>}
      <div className="setupSteps">
        <button onClick={()=>go('clues','',{tab:'提及对象'})}><ScanSearch size={23}/><h3>发现关联与观测</h3><p>从 {s.docs.length} 份原文中检查重复出现的对象和数值。</p><ArrowRight size={16}/></button>
        <button onClick={()=>go('family')}><Users size={23}/><h3>确认家庭条件</h3><p>{budget?.limit!=null?'总成本上限 '+budget.limit+' 万。':'还未设置总成本上限。'}可以给每位家人单独加地点。</p><ArrowRight size={16}/></button>
        <button onClick={()=>go('objects')}><Layers3 size={23}/><h3>选择研究对象</h3><p>{s.entities.length} 个对象。资料未核实时显示缺口，核实后自动重算。</p><ArrowRight size={16}/></button>
      </div>
    </Box>
  </>
}
function FreshnessNotice(){
  const {a,s,open,go}=useApp()
  const issues=useMemo(()=>attention(a),[a])
  const top=issues[0]
  const broken=s.feeds.filter(f=>f.error)
  const later=useMemo(()=>top&&!top.expired?analyze(s,{level:a.level,asOf:top.next}):undefined,[s,a,top])
  if(!top&&!broken.length)return null
  const follow=later?.rows.find(t=>t.entity.id===top.row.entity.id)
  const firstChanged=later&&later.firstKey!==a.firstKey
  return <section className="freshNotice stack tiny">
    {top&&<div className="between wrap">
      <div className="grow"><div className="row tight wrap"><Clock3 size={16}/><b>{top.row.entity.name} · {top.cell.metric.label}</b>
        <Tag tone="amber">{top.expired?'已过期':top.end+' 到期'}</Tag>{top.gate&&<Tag tone="red">硬限制</Tag>}</div>
        <p>{top.expired?'旧读数已退出计分。'+(top.gate?'该门槛需要新证据。':'请核实最新情况。'):
          '若无新增资料，按 '+top.next+' 试算，'+(firstChanged?'届时优先研究项将变为'+(later?.headline||'待定')+'。':follow?.gate==='待核'&&top.row.gate!=='待核'?'该对象将有门槛待核。':follow&&follow.match!==top.row.match?'匹配分由 '+top.row.match+' 变为 '+follow.match+'。':'请在到期前确认该信息是否仍适用。')}
          {issues.length>1&&' 本层级共 '+issues.length+' 项需关注。'}</p></div>
      <div className="row wrap tight"><Btn sm onClick={()=>open('cell',top.row.entity.id,{key:top.cell.metric.key})}>核对依据</Btn>
      <Btn kind="text" sm onClick={()=>go('library','',{filter:'复核提醒'})}>查看复核提醒</Btn></div>
    </div>}
    {!!broken.length&&<div className="between wrap"><small>{broken.length} 个网页来源最近检查失败。上次快照保留，无法确认现状。</small><Btn sm kind="text" onClick={()=>go('library','',{filter:'网页来源'})}>检查网页来源</Btn></div>}
  </section>
}
export function Board(){
  const {s,a,space,open,go,history,previous}=useApp()
  const [paused,P]=useState(false)
  const m=s.profile.metrics.find(t=>t.key==='cost'&&t.enabled)
  const before=useMemo(()=>previous?analyze(asState(previous.items),{level:a.level},previous.history.find(h=>h.rev===space.rev-1)?.date||day()):null,[previous,a.level,space.rev])
  const lead=a.leader,second=a.ready[1],task=a.tasks[0]
  const swing=lead&&second?crossover(lead,second)[0]:null
  const findings=useMemo(()=>discover(s,a.asOf),[s,a.asOf])
  const oldLead=before?.leader
  const diff=lead&&second?differences(lead,second).filter(c=>c.lo>1e-7).sort((x,y)=>y.lo-x.lo)[0]:null
  const title=a.tie?a.leaders.length+' 项'+(a.exactTie?'同分并列':'下界相同'):!lead?a.weight?'还没有稳妥的可比项':'请先确认评分指标':lead.entity.name
  const quiet=a.rows.filter(r=>r.paused)
  const pending=a.visible.filter(r=>r.gate==='待核').length
  const blocked=a.visible.filter(r=>r.gate==='拦截').length
  const uncertainty=a.contenders.length
  const info=blocked>0&&blocked===a.visible.length?'全部 '+blocked+' 个候选都触发了硬限制。可查看刚好能过关的条件，或保留底线继续寻找。':a.tie?'目前没有唯一领先者，建议对照各自优势与硬限制。':lead?second?(a.robust?'在可比较对象中，下界领先 '+fmt(lead.lo-Math.max(...a.ready.slice(1).map(t=>t.hi)))+' 分。':'仍有分值区间重叠，暂按下界排序。'):'当前仅这一项可比较。':task?'最值得先查的是'+task.r.entity.name+'的'+task.c.metric.label+'。':'请补充符合条件的对象，或先在推演中调整条件。'
  return <div className="page stack">
    <PageTitle title="决策总览" sub={<>{s.profile.city} <span className="separator"/> {m?.limit!=null?'购置总成本 ≤ '+m.limit+' 万':'总成本未设上限'} <span className="separator"/> {s.profile.metrics.filter(m=>m.commute&&m.enabled).length} 处常去地点</>}>
      <Btn icon={FileBarChart} onClick={()=>open('report')}>决策报告</Btn><Btn icon={SlidersHorizontal} kind="primary" onClick={()=>go('compare')}>情景推演</Btn>
    </PageTitle>
    <AIJump/>
    <FreshnessNotice/>
    {!!(s.profile.decided||s.profile.finalNote)&&<div className="suggestion"><div><b>已记录家庭决定 · {a.entities.get(s.profile.decided)?.name||'暂缓决定'}</b><p>{chars(s.profile.finalNote,120)}</p></div><Btn sm onClick={()=>open('final')}>回看决定</Btn></div>}
    {!a.rows.length?<Setup/>:<>
      <div className="levelHeader between wrap"><div className="row wrap"><LevelBar/><small>{a.visible.length} 个候选　{a.ready.length} 可比较　{pending} 待核门槛　{blocked} 已拦截</small></div><Btn sm kind="text" icon={CircleHelp} onClick={()=>open('how')}>判断依据</Btn></div>
      <div className="leadGrid">
        <Box className="leadBox">
          <div className="leadContent">
            <div className="leadCopy">
              <div className="row tight"><Tag tone="green" dot>{lead?'当前优先研究':'判断待补全'}</Tag>{lead&&<small>{a.level} · 按匹配下界</small>}</div>
              <h2>{title}</h2>
              <p>{lead&&a.metrics.filter(m=>m.weight>0).length===1?'仅 1 项指标参与计分。':''}{info}{!!uncertainty&&lead&&<>另有 {uncertainty} 项可能改变顺序。</>}</p>
            </div>
            {lead&&!a.tie&&<ScoreRing r={lead}/>} 
          </div>
          {a.tie?<><div className="row wrap">{a.leaders.slice(0,4).map(r=><Btn key={r.entity.id} sm kind="soft" onClick={()=>open('detail',r.entity.id)}>{r.entity.name}　{r.match} 分</Btn>)}</div><div className="between wrap leadFooter"><small>同分项保持并列，不以名称决定优先级。</small><Btn sm kind="text" onClick={()=>go('compare','',{weights:true})}>对照决定性取舍 <ArrowRight size={14}/></Btn></div></>:lead?<><div className="keyFacts">{lead.pros.slice(0,3).map(c=><button key={c.metric.key} onClick={()=>open('cell',lead.entity.id,{key:c.metric.key})}><small>{c.metric.label}</small><strong>{fmt(c.val!,2)} <span>{c.unit}</span></strong><small>贡献 {fmt(c.lo)} 分</small></button>)}</div>
            <div className="between wrap leadFooter"><span><ShieldCheck size={16}/>{lead.signal} · 核实 {fmt(lead.firm,0)}%</span><Btn sm kind="text" onClick={()=>open('detail',lead.entity.id)}>查看推理依据 <ArrowRight size={15}/></Btn></div></>:<div className="row wrap">{blocked&&blocked===a.visible.length?<Btn onClick={()=>go('compare')}>检查门槛冲突</Btn>:<Btn onClick={()=>go('clues')}>查看待核项</Btn>}<Btn onClick={()=>go('family')}>家庭条件</Btn></div>}
        </Box>
        <MiniMap focus={a.tie?'':lead?.entity.id}/>
      </div>
      <div className="bodyGrid">
        <div className="stack">
          <Box className="rankBox">
            <H title={'候选'+a.level} action={<Btn sm kind="text" icon={Scale} onClick={()=>go('compare')}>逐项对比</Btn>}/>
            <Ranking a={a} paused={paused}/>
            <div className="between wrap rankFooter"><small>区间表示未知项的影响，硬门槛优先于得分。</small>{!!quiet.length&&<Toggle value={paused} on={P}>显示暂放 {quiet.length}</Toggle>}</div>
          </Box>
          <Box className="stack tight"><H title="判断变化" action={<Btn sm kind="text" onClick={()=>go('history')}>回看版本 <ArrowRight size={14}/></Btn>}/>
            {oldLead&&lead&&before?.firstKey!==a.firstKey&&<div className="changeLine"><span>{before?.headline}</span><ArrowRight size={16}/><b>{a.headline}</b><Tag tone="green">优先项变更</Tag></div>}
            {history.slice(0,3).map(v=><button className="historyLine" key={v.rev} onClick={()=>go('history','',{rev:v.rev})}><span>v{v.rev}</span><div className="grow">{v.title}</div><small>{time(v.at)}</small></button>)}
          </Box>
        </div>
        <div className="stack">
          <Box className="stack tight actionBox">
            <H title="接下来查什么" action={<Btn sm kind="text" onClick={()=>go('clues')}>全部发现 <ChevronRight size={14}/></Btn>}/>
            {task?<button className="finding warn" onClick={()=>open('cell',task.r.entity.id,{key:task.c.metric.key})}>
              <div><AlertCircle size={17}/><b>{task.action} · {task.c.metric.label}</b></div>
              <p>{task.r.entity.name}，{task.c.reason}。{task.mayChange?'核实后可能改变首选。':'最多影响 '+fmt(task.c.weight*100)+' 分。'}</p><span>查看证据 <ArrowRight size={13}/></span></button>:
              <button className="finding" onClick={()=>go('library','',{filter:'待核实'})}><div><CircleCheck size={17}/><b>当前计分缺口已检查</b></div><p>还有 {s.docs.filter(d=>d.check==='待核实').length} 份资料待核实，请留意尚未关联的风险。</p></button>}
            {swing&&second&&<button className="finding" onClick={()=>go('compare','',{weights:true})}><div><SlidersHorizontal size={17}/><b>什么变化会反转前两名</b></div><p>仅调整{chars(swing.metric.label,16)}的占比，其他项等比例变化。占比高于 {fmt(swing.share*100)}% 时，{swing.winner} 领先。</p><span>试算权重 <ArrowRight size={13}/></span></button>}
            {findings[0]&&<button className="finding" onClick={()=>open('discover','',findings[0])}><div><Lightbulb size={17}/><b>发现新指标 · {findings[0].label}</b></div><p>{findings[0].objects} 个对象，{findings[0].sources} 条来源链。观测范围 {findings[0].range}。</p><span>检查口径 <ArrowRight size={13}/></span></button>}
            {diff&&lead&&second&&<small>与{second.entity.name}相比，{lead.entity.name}在{diff.a.metric.label}一项多得 {fmt(diff.lo)} 分。</small>}
          </Box>
          <Box className="stack tight"><H title="下一步决定"/><p>确定接下来重点调查的对象、保留的备选和暂时不能接受的风险。</p><Btn icon={Flag} onClick={()=>open('final',a.tie?undefined:lead?.entity.id)}>记录家庭决定</Btn></Box>
        </div>
      </div>
    </>}
  </div>
}
