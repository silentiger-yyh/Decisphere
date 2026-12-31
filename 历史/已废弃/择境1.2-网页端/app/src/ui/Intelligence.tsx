import React,{useMemo,useState} from 'react'
import {ArrowRight,ChevronRight,ChevronDown,Network,Eye,CheckCheck,RefreshCw,FlaskConical,Sparkles,FilePlus2,UploadCloud,Pause,Play,RotateCw,LoaderCircle,Link2,ScanSearch,Lightbulb,TriangleAlert,SlidersHorizontal} from 'lucide-react'
import {topicKey} from '../core/geometry.ts'
import {tradeOff,thresholdTest,changesBetween} from '../core/ai-reason.ts'
import {levels,fmt,unique,asState} from '../core/model.ts'
import type {Evidence,Level,Metric} from '../core/model.ts'
import {analyze,bound,claimCheck,claimNature,explain,valueLabel} from '../core/engine.ts'
import type {Analysis,Cell,Row} from '../core/engine.ts'
import {estimate,bridges} from '../core/intelligence.ts'
import type {DerivedMetric,JobInfo,QueueState} from '../core/intelligence.ts'
import {Box,Btn,DocLink,Empty,FlagTag,H,More,Note,PageTitle,Pick,Switch,Tag,useApp,chars,time} from './shared.tsx'
import {QuickIntake} from './QuickIntake.tsx'
import {aiSample} from '../core/ai-example.ts'
import {useSendAI,billing,consentText,modeOf,destinationText,modelLabel} from './AiControls.tsx'

const active=(j:JobInfo)=>j.state==='理解中'||j.state==='排队'
const needs=(j:JobInfo)=>j.state==='失败'||j.state==='已暂停'
function IntakePanel({read}:{read:Evidence[]}){
  const {ai,s,open,refreshAI,busy,manageAI,ask,create,go,space}=useApp()
  const send=useSendAI()
  if(!ai)return <Box className="row"><LoaderCircle size={19} className="spin"/>正在检查模型与任务队列…<Btn sm onClick={()=>open('models')}>模型连接</Btn></Box>
  const pending=new Set(ai.jobs.filter(j=>j.state!=='已取消'&&j.state!=='完成').map(j=>j.doc))
  const unused=s.docs.filter(d=>!d.inactiveAt&&!d.ai&&d.check!=='已否定'&&d.text.trim()&&!pending.has(d.id))
  const trial=()=>ask('用两份虚构笔记实测？','将在新的武汉市虚构空间内运行一次。预算上限 400 万，至少三室，不预设评分权重。只发送下列虚构材料，不发送当前空间内容。\n\n'+aiSample.map(x=>x.text).join('\n\n')+'\n\n'+destinationText(ai)+billing(ai),'实测两份笔记',()=>create({aiTrial:true,aiMode:modeOf(ai)}))
  const enable=()=>ask('开启「'+space.name+'」的自动理解？','新资料、网页检查收集到的新正文和后续修改的原文会自动排队。此前资料需单独选择。超过 20 份或 40,000 字的单次提交会暂停等待授权。\n\n'+consentText(ai)+'请先去除不愿发送的个人信息。','开启自动理解',async()=>{await manageAI('enable')})
  const off=()=>ask('关闭本空间自动理解？','尚未完成的请求会停止，已经发送的内容无法撤回。保留本机原文、已完成的分析与历史版本。','关闭并停止',async()=>{await manageAI('disable')})
  const tried=space.demo&&s.profile.title.startsWith('AI 试验')
  return <Box className="aiPanel stack">
    <div className="between wrap">
      <div className="row"><span className="aiLogo"><Sparkles size={23}/></span>
        <div><div className="row wrap tight"><h2>{ai.enabled?'新资料会自动分析':tried?'虚构笔记 · 单次试验':'保存资料，自动更新判断'}</h2>
        <Tag dot tone={ai.provider.ready?'green':'amber'}>{ai.provider.connection?modelLabel(ai):ai.provider.ready?modeOf(ai)==='chatgpt'?'Codex · ChatGPT 已登录':'Codex · API 已登录':'Codex 待连接'}</Tag></div>
        <small>{tried?'本空间没有预先录入的对象和评分权重。':ai.enabled?'可继续收集资料，结果完成后自动刷新。':'当前空间未开启自动理解。可以先试一次，或只分析你选中的资料。'}</small></div>
      </div>
      <div className="row wrap">
        <Btn icon={SlidersHorizontal} disabled={busy} onClick={()=>open('models')}>模型连接</Btn>
        {!ai.enabled&&!tried&&<Btn kind="primary" icon={Sparkles} disabled={busy||!ai.provider.ready} onClick={enable}>开启自动理解</Btn>}
        {(!ai.enabled&&tried)&&<Btn kind="primary" icon={FilePlus2} onClick={()=>open('doc')}>添加资料</Btn>}
        {!tried&&<Btn icon={FlaskConical} disabled={!ai.provider.ready||busy} onClick={trial}>用虚构笔记实测</Btn>}
        {ai.enabled&&<Btn kind="text" sm onClick={off}>关闭自动理解</Btn>}
      </div>
    </div>
    {ai.provider.connection&&ai.provider.ready&&<div className="modelTarget">{ai.provider.connection.testedAt?'已通过虚构资料测试':'已配置，尚未实测'} · {ai.provider.connection.cli?'CLI':'API'}　{ai.provider.connection.target}</div>}
    {!ai.provider.ready&&<Note tone="warn">{ai.provider.message} 未连接期间可继续在本机保存材料。<Btn sm kind="text" icon={RefreshCw} disabled={busy} onClick={refreshAI}>重新检查</Btn></Note>}
    {ai.enabled&&<QuickIntake/>}
    <div className="between wrap aiFoot">
      <div className="row wrap">
        <span><strong>{read.length}</strong> 份已读</span>
        <span><strong>{read.reduce((n,d)=>n+d.claims.filter(c=>!c.inactiveAt&&c.ai&&claimCheck(d,c)!=='已否定').length,0)}</strong> 条读数</span>
        <span><strong>{read.reduce((n,d)=>n+d.edges.filter(e=>e.ai&&e.check!=='已否定').length,0)}</strong> 条关系</span>
        {unused.length>0&&<Btn sm kind="text" icon={ScanSearch} disabled={!ai.provider.ready||busy} onClick={()=>send(unused)}>分析已有 {unused.length} 份</Btn>}
      </div>
      <div className="row wrap tight">
        <Btn kind="text" sm icon={UploadCloud} onClick={()=>open('import')}>批量导入</Btn>
        <Btn kind="text" sm onClick={()=>go('library')}>从资料库选择 <ChevronRight size={14}/></Btn>
      </div>
    </div>
    <details className="aiPrivacy">
      <summary>发送范围与用量 · 本空间已发起 {ai.requests} 次请求 {ai.provider.mode==='api'||ai.provider.connection?'· 可能计费':''}</summary>
      <p>{consentText(ai)} 一次最多 5 份、9,500 字。接近边界时保留少量重叠以免断句。发送前会尝试遮盖常见的大陆手机号、身份证号、邮箱和网址。仍可能漏掉敏感信息，请先自行脱敏。</p>
      <p>不发送附件二进制、家庭目标、权重和坐标字段。指标名与相关对象名可能包含家庭成员或工作地点。仅分析存下来的正文，不自动搜索外部事实。</p>
      <div className="row wrap"><small>{ai.provider.version||'尚未检测到版本'} · 本空间累计回报 {ai.tokens.toLocaleString()} 个 token，未含无用量回报的 CLI 或单独连接测试。</small>{!ai.provider.connection&&<Btn kind="text" sm icon={RefreshCw} disabled={busy} onClick={refreshAI}>重新检查连接</Btn>}</div>
    </details>
  </Box>
}
function Progress({q}:{q:QueueState}){
  const {s,manageAI,open,busy}=useApp()
  const send=useSendAI()
  const [n,N]=useState(6)
  const jobs=q.jobs.filter(j=>active(j)||needs(j)||j.state==='待授权')
  if(!jobs.length)return null
  const held=jobs.filter(j=>j.state==='待授权')
  const paused=jobs.filter(needs)
  const live=jobs.filter(active)
  const working=live.filter(j=>j.state==='理解中')
  const lookup=new Map(s.docs.map(d=>[d.id,d]))
  const docs=(list:JobInfo[])=>list.map(j=>lookup.get(j.doc)).filter((t):t is Evidence=>!!t)
  const done=jobs.reduce((a,j)=>a+j.completed,0)
  const total=jobs.reduce((a,j)=>a+j.total,0)
  return <Box className="stack aiJobs">
    <div className="between wrap">
      <div className="row">{q.active?<LoaderCircle size={22} className="spin"/>:<TriangleAlert size={22}/>}
        <div><h2>{working.length?'正在阅读 '+working.length+' 份资料':q.active?'正在排队':'等待你处理'}</h2>
        <small aria-live="polite">{live.length} 份进行中 · {held.length} 份待授权 · {paused.length} 份暂停或失败{total>jobs.length?' · 分段完成 '+done+'/'+total:''}</small></div></div>
      <div className="row wrap">
        {q.active&&<Btn sm icon={Pause} onClick={()=>manageAI('pause')}>暂停</Btn>}
        {!!held.length&&<Btn sm kind="primary" icon={Play} disabled={busy||!q.provider.ready} onClick={()=>send(docs(held),'release',true)}>检查并授权 {held.length} 份</Btn>}
        {!!paused.length&&<Btn sm kind="soft" icon={RotateCw} disabled={busy||!q.provider.ready} onClick={()=>send(docs(paused),'retry',true)}>继续或重试 {paused.length} 份</Btn>}
      </div>
    </div>
    {q.active&&<div className="aiTrack"><i/></div>}
    <div>
      {jobs.sort((x,y)=>Number(y.state==='理解中')-Number(x.state==='理解中')).slice(0,n).map(j=>{
        const doc=lookup.get(j.doc)
        return <div key={j.doc} className="between wrap aiJob">
          <Tag tone={active(j)?'green':'amber'}>{j.state}</Tag><div className="grow"><b>{doc?chars(doc.title,60):'原件同步中'}</b>
          <small>{j.message}{j.total>1?' 已完成 '+j.completed+' / '+j.total+' 段。':''}</small></div>
          {doc&&<Btn sm kind="text" onClick={()=>open('doc',doc.id)}>原文</Btn>}
          <Btn sm kind="quiet" onClick={()=>manageAI('cancel',[j.doc])}>取消任务</Btn>
        </div>
      })}
    </div>
    <More total={jobs.length} n={n} on={N}/>
    {q.active&&<small>可以继续使用择境。运行时可关闭浏览器，请保留本机服务。单次请求超时后会暂停并保留原文。</small>}
  </Box>
}
function AiRow({r,official,analysis}:{r:Row,official?:Row,analysis:Analysis}){
  const {open,go}=useApp()
  const [all,show]=useState(false)
  const detail=(c:Cell)=>open('cell',r.entity.id,{analysis,key:c.metric.key})
  const ready=r.verdict==='可比较'
  const weighted=!!analysis.weight&&r.cells.some(c=>c.weight&&c.score!==null)
  const changes=r.cells.filter(c=>c.flag==='初判')
  const cells=[...r.cells].sort((a,b)=>Number(b.gate!=='通过')-Number(a.gate!=='通过')||Number(b.score!==null)-Number(a.score!==null)||b.weight-a.weight)
  const tone=r.gate==='拦截'?'red':ready?'green':'amber'
  const officialLabel=official?.verdict==='可比较'&&official.match!=='—'?official.match+' 分':official?.verdict||'待补资料'
  return <div className={'aiRank '+tone} data-testid="ai-result">
    <div className="between wrap aiRankTop">
      <div className="grow">
        <div className="row wrap"><h3>{r.entity.name}</h3><Tag tone={tone}>{r.gate==='拦截'?'触发硬限制':r.gate==='待核'?'门槛待核':ready?r.rank===1?'初判领先':'可比较':'待补数据'}</Tag></div>
        <p>{explain(r)}</p>
      </div>
      <div className="aiNumber"><span>{weighted?r.match:'—'}{weighted&&<small> 分</small>}</span><small>{changes.length?'含 '+changes.length+' 项 AI 初判':'按本页口径'} · 正式判断 {officialLabel}</small></div>
    </div>
    <div className="aiMetrics">
      {cells.slice(0,all?undefined:4).map(c=>{
        const key=c.metric.key
        const source=c.used.find(x=>x.claim.aiQuote)||c.used[0]||c.refs[0]
        const label=c.val!==null?valueLabel(c):c.flag
        return <button key={key} className={'aiCell '+(c.gate==='拦截'?'red':'')} onClick={()=>detail(c)} title={c.reason}>
          <div className="between"><span>{c.metric.label}</span><ChevronRight size={15}/></div>
          <div className="row wrap tight"><b>{label}</b>{c.val!==null&&<FlagTag flag={c.flag}/>}</div>
          <small>{c.metric.limit!==null?bound(c.metric)+' · ':''}{!c.weight?'只查门槛':c.score!==null?'贡献 '+fmt(c.lo)+' 分':'影响 0–'+fmt(c.hi)+' 分'}</small>
          {source&&<span className="aiExcerpt">{c.flag==='冲突'?c.reason:'“'+chars(source.claim.aiQuote||source.claim.quote||source.doc.text,62)+'”'}</span>}
        </button>
      })}
    </div>
    <div className="between wrap">
      <div className="row wrap tight">
        {cells.length>4&&<Btn kind="text" sm icon={ChevronDown} onClick={()=>show(!all)}>{all?'收起':'全部 '+cells.length+' 项'}</Btn>}
        <Btn kind="text" sm icon={Eye} onClick={()=>open('detail',r.entity.id,{analysis})}>评分明细</Btn>
        <Btn kind="text" sm icon={Network} onClick={()=>go('model',r.entity.id,{preview:true,level:analysis.level,force:analysis.params?.discovery})}>三维关系</Btn>
      </div>
      {changes.length>0&&<Btn sm kind="soft" icon={CheckCheck} onClick={()=>open('review','',unique(changes.flatMap(c=>c.used.filter(t=>t.claim.ai).map(t=>t.doc.id))))}>核实原文</Btn>}
    </div>
  </div>
}
function Rationale({t,cold}:{t:Analysis,cold:boolean}){
  const {open,s,space,previous,go}=useApp()
  const test=useMemo(()=>thresholdTest(t),[t])
  const change=useMemo(()=>{
    if(!previous||previous.space.id!==space.id||previous.space.rev!==space.rev-1)return
    const old=asState(previous.items)
    if(!old.docs.some(d=>d.ai))return
    return changesBetween(estimate(old,t.asOf,t.level,!!t.params?.discovery).result,t)
  },[t,previous,space])
  return <div className="aiReason">
    {!!change&&(!!change.changes.length||!!change.count)&&<details><summary>与上一版相比 · {change.count} 个新增候选，{change.changes.length} 个已有候选有变化{change.leaderChanged?'，领先项改变':''}</summary>
      {change.revised&&<small>两版的评分口径有变化。家庭设置、纳入的指标或样本范围可能改变分数。</small>}
      {change.changes.slice(0,5).map(({row,old,changed})=><div className="aiDelta" key={row.entity.id}>
        <b>{row.entity.name}　{old.gate} {old.match}{old.rank?'（第 '+old.rank+' 名）':''} → {row.gate} {row.match}{row.rank?'（第 '+row.rank+' 名）':''}</b>
        <div className="row wrap tight">{changed.slice(0,3).map(c=>{
          const past=old.cells.find(j=>j.metric.key===c.metric.key)
          return <Btn sm key={c.metric.key} kind="text" onClick={()=>open('cell',row.entity.id,{analysis:t,key:c.metric.key})}>{c.metric.label} {past?valueLabel(past):'未使用'} → {valueLabel(c)}</Btn>
        })}</div></div>)}
      <Btn kind="text" sm onClick={()=>go('history')}>回看 v{space.rev-1} 的资料与设置</Btn>
    </details>}
    {test&&<details className="aiWhatIf"><summary>{test.question}</summary>
      <p>{test.explanation}这次试算不会修改家庭需求。</p>
      <Btn kind="text" sm onClick={()=>open('detail',test.next.entity.id,{analysis:test.after,readOnly:true})}>核对假设下的得分与门槛 <ChevronRight size={14}/></Btn>
    </details>}
    {t.metrics.length>0&&<details><summary>分数如何算出来 · {t.metrics.length} 项指标</summary>
      <p>{cold?'先按已有硬限制筛选，选取最多 10 项有适用读数和明确方向的指标等权试算。已有指标使用当前参照，新指标用样本高低值暂定两端。样本增减可能改变得分。':'先按硬限制筛选，再按照本层级家庭权重折算。每项贡献为单项分乘以权重占比。'} 未知项的最低贡献为 0，最高为其全部权重。展示数值经过四舍五入，总分按未舍入值计算。</p>
      {t.metrics.map(m=><div className="aiScale" key={m.key}>
        <b>{m.label}</b><span>{!m.weight?'只查门槛':fmt(100*m.weight/t.weight)+'%'}</span>
        <small>{m.weight?'0 分 '+fmt(m.worst,3)+m.unit+(m.half!==undefined?' · 50 分 '+m.half+m.unit:'')+' · 100 分 '+fmt(m.ideal,3)+m.unit+' · ':''}{bound(m)}</small>
        <Tag>{s.profile.metrics.some(x=>x.key===m.key)?'已有设置':'样本参照'}</Tag>
      </div>)}
    </details>}
  </div>
}
function Results({value,level,set,force,change}:{value:ReturnType<typeof estimate>,level:Level,set:(l:Level)=>void,force:boolean,change:(x:boolean)=>void}){
  const {s,a,go,open}=useApp()
  const [n,N]=useState(6)
  const {result:t,extra,cold}=value
  const official=useMemo(()=>a.level===level?a:analyze(s,{level,asOf:a.asOf}),[a,s,level])
  const map=new Map(official.rows.map(r=>[r.entity.id,r]))
  const weighted=s.profile.metrics.some(m=>m.enabled&&m.weight&&m.levels.includes(level))
  const blocked=t.visible.filter(r=>r.gate==='拦截')
  const pair=useMemo(()=>tradeOff(t),[t])
  const lead=t.leader
  const gate=blocked[0]
  const story=lead?(t.tie?'当前有 '+t.leaders.length+' 项暂时并列':lead.entity.name+(t.ready.length>1?' 暂时领先':' 目前可比较')):gate&&t.visible.length===blocked.length?'所有候选都触发了硬限制':'先补充能改变取舍的证据'
  const first=gate?.blocked[0]
  const conflicts=t.visible.flatMap(r=>r.cells.filter(c=>c.flag==='冲突').map(c=>({r,c})))
  const supports=lead?.cells.filter(c=>c.flag==='初判'&&c.metric.limit!==null).map(c=>c.metric.label)
  const storyWhy=first?gate.entity.name+' 的'+first.metric.label+'为 '+valueLabel(first)+'，家庭要求 '+bound(first.metric)+'。':
    t.contenders.length?'分数区间仍有重叠，其他候选有机会反超。':t.tasks[0]?t.tasks[0].r.entity.name+' 需要'+t.tasks[0].action+'，重点看'+t.tasks[0].c.metric.label+'。':
    lead?pair?.text?'':explain(lead)+'。':'没有可计分的同口径观测。可先查看下方指标提议和原文。'
  return <Box className="stack aiDecision">
    <H title="决策初判" hint="按硬限制筛选，再按加权得分下界排序。点任一读数可查公式、原文和排除理由。" action={<div className="row wrap">
      {weighted&&<Switch value={force?'发现':'家庭'} on={x=>change(x==='发现')} options={[['家庭','家庭需求'],['发现','资料发现']]}/>}
      <Pick label="AI 分析层级" value={level} on={set} options={levels.map(l=>[l,l+' · '+a.nodes.filter(e=>e.kind===l&&e.status!=='背景').length] as [Level,string])}/>
    </div>}/>
    {t.visible.length?<><div className="aiStory">
      <div className="row"><ScanSearch size={20}/><b>{story}</b></div><p>{pair?.text}{storyWhy}{!!supports?.length&&'请先核对'+(t.tie?'并列候选':'领先项')+'的'+supports.join('、')+'。'}</p>
      <small>{cold?extra.length?'此页按 '+extra.map(m=>m.label).join('、')+' 等权试算，仍保留家庭硬限制。':'这个层级尚无可试算的指标。':'沿用家庭设置的权重与硬限制。'}未核实的 AI 读数只影响本页初判。未知值保留分数区间。</small>
    </div>
    <Rationale t={t} cold={cold}/>
    {conflicts.length>0&&<Note tone="warn">有 {conflicts.length} 项读数冲突，不取平均。<Btn sm kind="text" onClick={()=>open('cell',conflicts[0].r.entity.id,{analysis:t,key:conflicts[0].c.metric.key})}>核对{conflicts[0].r.entity.name}的{conflicts[0].c.metric.label}</Btn></Note>}
    {t.visible.slice(0,n).map(r=><AiRow key={r.entity.id} r={r} official={map.get(r.entity.id)} analysis={t}/>)}
    <More n={n} total={t.visible.length} on={N}/></>:<Note>当前层级还没有参与判断的对象。可以切换层级，或补充具体名称、楼栋、房号及可比较的读数。</Note>}
    <div className="between wrap"><small>分数反映本次口径下的匹配度，无法衡量信息真实性或房产价值。</small>
      <div className="row wrap"><Btn sm icon={SlidersHorizontal} onClick={()=>go('family')}>调整家庭需求</Btn><Btn sm kind="text" onClick={()=>go('board')}>查看正式判断 <ArrowRight size={14}/></Btn></div></div>
  </Box>
}
function Ideas({ideas,extra}:{ideas:DerivedMetric[],extra:Metric[]}){
  const {s,open,go}=useApp()
  const [n,N]=useState(6)
  if(!ideas.length)return null
  return <Box className="stack">
    <H title="从原文提炼的指标" hint="有明确读数的指标可以参与试算。只有生活线索时，先给出可验证的问题。"/>
    <div className="aiGrid">{ideas.slice(0,n).map(g=>{
      const m=g.metric
      const trial=extra.some(t=>t.key===m.key)
      const old=s.profile.metrics.find(x=>x.key===m.key)
      const pending=!g.values.length
      const min=g.values.reduce((a,v)=>Math.min(a,v),Infinity),max=g.values.reduce((a,v)=>Math.max(a,v),-Infinity)
      return <article className="aiIdea stack tight" key={m.key}>
        <div className="between wrap"><h3>{m.label}</h3><Tag tone={trial?'green':pending?'amber':'blue'}>{trial?'等权试算':g.adopted?'家庭已用':pending?'待调查':'候选指标'}</Tag></div>
        <small>{g.docs.length} 份资料 · {pending?'暂无可用读数':g.values.length+' 条读数 · '+fmt(min)+(max!==min?'–'+fmt(max):'')+m.unit} · {g.direction}{!pending&&' · '+m.levels.join('/')}</small>
        <button className="aiQuote" onClick={()=>open('doc',g.first.id)}>“{chars(g.quote,110)}” <ChevronRight size={13}/></button>
        <p>{g.reason}</p>
        <div className="aiQuestion"><Lightbulb size={15}/><span>{g.question}</span></div>
        <div className="between wrap"><Btn sm kind="text" icon={Network} onClick={()=>go('model',topicKey(m.key),{preview:true,withDocs:true,level:m.levels.at(-1)})}>指标关系图</Btn>
          <Btn sm kind="text" onClick={()=>open('metric',old?.key||m.key,{suggestion:g.adopted?undefined:m,fromAi:true})}>{g.adopted?'查看设置':'设为家庭指标'} <ArrowRight size={14}/></Btn></div>
      </article>
    })}</div>
    <More total={ideas.length} n={n} on={N}/>
  </Box>
}
function Connections({read}:{read:Evidence[]}){
  const {s,a,open,go}=useApp()
  const links=useMemo(()=>bridges(s,a.asOf),[s,a.asOf])
  const [n,N]=useState(5)
  const [count,C]=useState(4)
  const entities=a.entities
  const title=(id:string)=>entities.get(id)?.name||'待确认对象'
  const edges=read.flatMap(d=>d.edges.filter(e=>e.ai&&e.check!=='已否定').map(e=>({d,e})))
  if(!edges.length&&!links.length)return null
  return <Box className="stack">
    <H title="跨资料关联" hint="相同对象连接不同来源。共同出现只能提示调查方向，关系本身不会给候选加分。" action={<Btn sm kind="soft" icon={Network} onClick={()=>go('model','',{preview:true})}>探索三维关系</Btn>}/>
    {links.slice(0,count).map(l=><div key={l.entity.id} className="aiBridge">
      <button className="row" onClick={()=>go('model',l.entity.id,{preview:true})}><Link2 size={17}/><b>{l.entity.name}</b><Tag tone="green">{l.origins.size} 条来源链</Tag></button>
      <p>{l.others.size>1?'多份资料把它与 '+[...l.others].slice(0,4).map(title).join('、')+' 联系起来。':'同一对象出现在 '+l.docs.length+' 份资料里，核对说法是否随时间变化。'}</p>
      <div className="row wrap tight">{l.docs.slice(0,4).map(d=><Btn key={d.id} sm kind="text" onClick={()=>open('doc',d.id)}>{chars(d.title,30)}</Btn>)}</div>
    </div>)}
    <More total={links.length} n={count} on={C}/>
    {edges.slice(0,n).map(({d,e},i)=><button key={i} className="aiEdge" onClick={()=>open('doc',d.id)}>
      <div className="row wrap tight"><b>{title(e.from)}</b><span>— {e.verb} →</span><b>{title(e.to)}</b><Tag tone={e.check==='已核实'?'green':'amber'}>{e.condition?'条件关系':e.check}</Tag></div>
      <small>{chars(e.quote||e.note,108)}</small><ChevronRight size={16}/>
    </button>)}
    <More total={edges.length} n={n} on={N}/>
  </Box>
}
function Readings({read}:{read:Evidence[]}){
  const {open,a}=useApp()
  const [n,N]=useState(6)
  return <Box className="stack">
    <H title="阅读记录" hint="摘要由 AI 生成。可返回原文核对对象、日期、情景条件和读数。" action={<Btn sm kind="soft" icon={CheckCheck} onClick={()=>open('review','',read.map(d=>d.id))}>集中核实</Btn>}/>
    {read.slice(0,n).map(d=>{
      const note=d.ai!
      const claims=d.claims.filter(c=>!c.inactiveAt&&c.ai)
      return <article key={d.id} className="aiRead">
        <DocLink doc={d} extra={note.model+' · '+time(note.at)}/>
        <p>{chars(note.summary,350)}</p>
        <div className="row wrap tight">{claims.slice(0,12).map((c,i)=>
          <button key={i} title={c.aiQuote} onClick={()=>open('doc',d.id)}><Tag tone={claimCheck(d,c)==='已核实'?'green':claimCheck(d,c)==='已否定'?'red':'neutral'}>{a.entities.get(c.target)?.kind} · {c.label} {c.value}{c.unit}{claimNature(d,c)!=='事实'?' · '+claimNature(d,c):''}</Tag></button>)}</div>
        <small>{claims.length} 条读数 · {note.ideas.length} 项指标提议 · {note.parts} 段{note.omitted?' · '+note.omitted+' 项因对象、口径或引文未通过校验，未写入':''}</small>
      </article>
    })}
    <More total={read.length} n={n} on={N}/>
  </Box>
}
export function Intelligence(){
  const {s,a,ai,open,space}=useApp()
  const read=useMemo(()=>s.docs.filter(d=>!d.inactiveAt&&d.ai&&d.check!=='已否定').sort((x,y)=>y.ai!.at-x.ai!.at),[s])
  const [choice,set]=useState<Level>()
  const [forced,change]=useState(false)
  const available=levels.filter(l=>a.nodes.some(e=>e.kind===l&&['比较中','重点关注'].includes(e.status)))
  const level:Level=choice??(available.includes(a.level)?a.level:available.at(-1)||a.level)
  const study=useMemo(()=>estimate(s,a.asOf,level,forced),[s,a.asOf,level,forced])
  return <div className="page stack aiPage">
    <PageTitle title="AI 研判" sub={s.profile.city+' · '+s.profile.title+' · 依据当前资料与家庭需求动态计算'}>
      {space.demo?<Btn icon={FilePlus2} onClick={()=>open('newspace')}>新建个人空间</Btn>:null}
    </PageTitle>
    <IntakePanel read={read}/>
    {ai&&<Progress q={ai}/>}
    {!!read.length?<><Results value={study} level={level} set={set} force={forced} change={change}/>
      <Connections read={read}/><Ideas ideas={study.ideas} extra={study.extra}/><Readings read={read}/></>:
      !ai?.active&&!ai?.enabled&&<Box><Empty icon={ScanSearch} title="加一段原文，看看它会改变什么" body="可以先放两条聊天、网页或截图。AI 会尝试识别对象、关联同名线索、提出可比较的指标，读数有据时再给出初判。">
        <Btn icon={FilePlus2} kind={ai?.enabled?'primary':'ghost'} onClick={()=>open('doc')}>粘贴原文或拖入附件</Btn>
      </Empty></Box>}
  </div>
}
