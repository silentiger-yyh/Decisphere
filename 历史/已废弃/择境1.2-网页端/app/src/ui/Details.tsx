import React,{useState,useMemo} from 'react'
import {AlertCircle,ArrowRight,ArrowUpRight,BookOpen,CalendarClock,ChartNoAxesCombined,Check,ChevronRight,CircleHelp,Clock3,FileBarChart,FilePlus2,Flag,GitBranch,Info,MapPin,Network,PauseCircle,Plus,Scale,ScanText,Settings2,ShieldCheck,SlidersHorizontal,Star,Target,TriangleAlert,Waypoints} from 'lucide-react'
import {ancestors,asState,day,fmt,isLevel,makeClaim,newDoc,referenced,scoreText,unique} from '../core/model.ts'
import type {State,Entity,Metric} from '../core/model.ts'
import {Curve} from './Curve.tsx'
import {branches} from '../core/robustness.ts'
import {analyze,utilityFormula,claimCheck,claimNature,claimDate,bound,crossover,differences,explain,valueLabel,reasonInactive,utility} from '../core/engine.ts'
import type {Analysis,Row,Cell,RecordRef} from '../core/engine.ts'
import {Box,Bar,Btn,CheckTag,Divider,DocLink,Empty,EntityIcon,EntitySelect,Field,FlagTag,H,IconBtn,More,Note,PageTitle,Pane,Pick,SaveButton,Score,Status,Switch,Tag,Toggle,classes,useApp,chars,time} from './shared.tsx'
import {ScoreRing} from './Board.tsx'

type Inspect={analysis?:Analysis,state?:State,key?:string,readOnly?:boolean,initial?:State}
function useAnalysis(entityId:string,data?:Inspect){
  const {s,a}=useApp()
  const stale=!!data?.initial&&data.initial!==s
  const state=stale?s:data?.state||s
  const e=state.entities.find(t=>t.id===entityId)
  const study=useMemo(()=>{
    if(data?.analysis&&!stale)return data.analysis
    if(data?.analysis?.params&&stale)return analyze(s,data.analysis.params)
    return e&&e.kind!==a.level&&isLevel(e.kind)?analyze(state,{level:e.kind}):a
  },[s,a,e,data?.analysis,stale])
  const row=study.rows.find(r=>r.entity.id===entityId)||(e?study.assess(e):undefined)
  return {study,state,e,row}
}
export function DetailDialog({entityId,data}:{entityId:string,data?:Inspect}){
  const {s,a,open,go,save,close,clear,previous}=useApp()
  const {study,state,e,row:r}=useAnalysis(entityId,data)
  const [tab,T]=useState<string>('评分依据')
  if(!e||!r)return <Pane title="对象已变更"><Note>请返回列表重新选择。</Note></Pane>
  const versions=previous?asState(previous.items):undefined
  const old=versions&&isLevel(e.kind)?analyze(versions,{level:e.kind},previous?.history.find(h=>h.rev===(previous?.space.rev||0)-1)?.date||day()).rows.find(q=>q.entity.id===e.id):undefined
  const explainCell=(c:Cell)=>open('cell',e.id,{...data,key:c.metric.key,analysis:study,state})
  const compare=study.ready.find(t=>t.entity.id!==e.id)
  const lineage=ancestors(e,study.entities).reverse()
  const evidence=state.docs.filter(d=>referenced(d).includes(e.id)||d.claims.some(c=>c.tree&&lineage.some(n=>n.id===c.target)))
  const unknown=evidence.filter(d=>!d.inactiveAt&&d.check!=='已否定'&&!d.claims.length)
  const pause=async()=>{
    const next=e.status==='暂放'?'比较中':'暂放'
    if(await save({title:(next==='暂放'?'暂放':'重新纳入')+'「'+e.name+'」',put:[{...e,status:next}]}))clear()
  }
  const context=study!==a&&data?.analysis
  return <Pane title={e.name} wide icon={Target} desc={lineage.slice(0,-1).map(t=>t.name).concat(e.kind).join(' / ')} actions={<>
    {!context&&!data?.readOnly&&<><Btn kind="quiet" icon={PauseCircle} onClick={pause}>{e.status==='暂放'?'重新纳入':'暂放'}</Btn><Btn kind="text" icon={Settings2} onClick={()=>open('node',e.id)}>档案</Btn></>}
    <div className="grow"/>{!data?.readOnly&&<Btn icon={GitBranch} onClick={()=>open('trace',e.id,{analysis:study})}>影响追溯</Btn>}<Btn icon={Network} onClick={()=>go('model',e.id)}>图中查看</Btn>
    {!data?.readOnly&&<Btn kind="primary" icon={FilePlus2} onClick={()=>open('doc','',{target:e.id})}>补充证据</Btn>}</>}>
    {study.params?.estimate?<Note>当前为 AI 初判，未核实的读数尚未计入正式判断。</Note>:context&&<Note>当前为筛选或推演结果，采用 {study.asOf} 的分析条件。原始资料仍对应本地档案。</Note>}
    <div className="detailHero"><ScoreRing r={r}/><div className="grow stack tiny">
      <div className="row wrap"><Status row={r}/><Tag>{r.signal}</Tag>{e.status==='重点关注'&&<Tag tone="amber">重点关注</Tag>}</div>
      <h3>{explain(r)}</h3><small>观测覆盖 {fmt(r.coverage,0)}%　已核实采用 {fmt(r.firm,0)}%　{r.origins} 条核实来源链</small>
      {r.gaps.length>0&&<small>尚有 {r.gaps.length} 项不确定，可能改变 {fmt(r.hi-r.lo)} 分。</small>}
    </div></div>
    <Switch value={tab} on={T} options={['评分依据','差距与变化','资料与风险']}/>
    {tab==='评分依据'&&<>
      <div className="list">{r.cells.map(c=><button key={c.metric.key} className="cellRow" onClick={()=>explainCell(c)}>
        <div className="grow"><b>{c.metric.label}</b><div className="muted">{c.metric.limit!==null?bound(c.metric)+' · ':''}{c.weight?'占比 '+fmt(100*c.weight)+'%':'只查门槛'}</div></div>
        <div><b>{valueLabel(c)}</b><div className="muted">{c.gate==='拦截'?'超出硬限制':c.flag==='初判'?'AI 暂估':c.val!==null?c.count+' 来源链':c.refs.length+' 份相关'}</div></div>
        <div className="cellBar"><Bar value={c.score||0} hi={c.score??100} tone={c.gate==='拦截'?'red':''}/><small>{c.score!==null?fmt(c.score)+' / 100':'尚未确定'}</small></div>
        <div className="right"><b>{c.weight?scoreText(c.lo,c.hi)+' 分':'—'}</b><div><FlagTag flag={c.flag}/></div></div>
        <ChevronRight size={16}/>
      </button>)}</div>
      {!r.cells.length&&<Empty title="此层级没有启用的指标"><Btn onClick={()=>go('family')}>设置指标</Btn></Empty>}
      <div className="between"><small>点击任一项查看观测值、来源、计算过程和冲突处理。</small><Btn sm kind="text" icon={CircleHelp} onClick={()=>open('how')}>评分说明</Btn></div>
      {r.blocked.length>0&&<Note tone="warn">硬限制无法用高分抵消。只有所有限制都通过，才能进入可比较组。</Note>}
    </>}
    {tab==='差距与变化'&&<>
      {compare?<><H title={'与 '+compare.entity.name+' 对照'} hint="正值表示该项相对对方多得的分数。区间包含两边未确定的影响。"/>
        <div className="list">{differences(r,compare).map(g=><button key={g.a.metric.key} className="clickLine" onClick={()=>explainCell(g.a)}>
          <div className="grow"><b>{g.a.metric.label}</b><small className="block">{valueLabel(g.a)} / {valueLabel(g.b)}</small></div>
          <b className={g.lo>0?'greenText':g.hi<0?'redText':''}>{g.lo>0?'+':''}{scoreText(g.lo,g.hi)} 分</b><ChevronRight size={15}/></button>)}</div>
        {crossover(r,compare).slice(0,2).map(t=><Note key={t.metric.key}>只改变「{t.metric.label}」的相对占比，其他权重保持比例。调到 {fmt(100*t.share,2)}% 时两者持平，再调高则{t.winner}领先。</Note>)}</>:<Note>暂无另一项已通过门槛的对象可对照。</Note>}
      {old&&!context&&<Setting note={old.verdict+' '+old.match+' → '+r.verdict+' '+r.match} title="与上一保存版本相比"/>}
      <Btn icon={SlidersHorizontal} onClick={()=>go('compare',e.id)}>进入推演</Btn>
    </>}
    {tab==='资料与风险'&&<>
      {!!unknown.length&&<Note tone="warn">有 {unknown.length} 条关联资料没有数值观测。未计分不代表没有风险，建议逐条检查。</Note>}
      <div className="list">{evidence.slice(0,50).map(d=><DocLink key={d.id} doc={d} extra={d.nature+(d.edges.some(t=>t.polarity==='风险'&&t.check!=='已否定')?' · 风险线索':'')}/>)}</div>
      {!evidence.length&&<Empty title="尚无直接资料"/>}
      <Btn kind="text" onClick={()=>go('library','',{target:e.id})}>查看直接关联的全部资料</Btn>
    </>}
  </Pane>
}
const Setting=({title,note}:{title:string,note:string})=><div className="subcard"><b>{title}</b><p>{note}</p></div>
function Trend({cell:c}:{cell:Cell}){
  const rows=c.refs.filter(r=>!r.doc.inactiveAt&&!r.claim.inactiveAt&&claimDate(r.doc,r.claim)&&!r.claim.condition&&claimCheck(r.doc,r.claim)==='已核实'&&claimNature(r.doc,r.claim)==='事实'&&!['推演中撤回此来源','尚未生效','单位不同'].includes(r.skip))
    .sort((a,b)=>claimDate(a.doc,a.claim).localeCompare(claimDate(b.doc,b.claim)))
  const dots=Array.from(new Map(rows.map(r=>[claimDate(r.doc,r.claim)+'|'+r.claim.value,r])).values())
  if(dots.length<2)return null
  const vals=dots.map(x=>x.claim.value),lo=Math.min(...vals),hi=Math.max(...vals)
  const start=Date.parse(claimDate(dots[0].doc,dots[0].claim)),end=Date.parse(claimDate(dots[dots.length-1].doc,dots[dots.length-1].claim))
  const pts=dots.map((r,i)=>({x:38+484*(end===start?i/(dots.length-1):(Date.parse(claimDate(r.doc,r.claim))-start)/(end-start)),y:hi===lo?49:77-49*(r.claim.value-lo)/(hi-lo),v:r.claim.value,d:claimDate(r.doc,r.claim)}))
  return <div className="trend"><b>已核实历史观测 · {c.unit}</b><svg viewBox="0 0 560 114" role="img" aria-label="历次观测变化">
    {[27,52,77].map(y=><path key={y} d={'M38 '+y+'H522'} stroke="#dfebe6"/>)}
    <polyline fill="none" points={pts.map(t=>t.x+','+t.y).join(' ')} stroke="#278470" strokeWidth="2.5"/>
    {pts.map((p,i)=><g key={i}><circle cx={p.x} cy={p.y} r="4" fill="#18735f"/><title>{p.d} · {p.v}</title>
      {(!i||i===pts.length-1||pts.length<6)&&<text x={p.x} y={p.y-10} textAnchor="middle" fill="#285049">{p.v}</text>}</g>)}
    <text x="4" y="106" fill="#647e77">{claimDate(dots[0].doc,dots[0].claim)}</text><text x="552" y="106" fill="#647e77" textAnchor="end">{claimDate(dots[dots.length-1].doc,dots[dots.length-1].claim)}</text>
  </svg><small>按发生日展示原始已核实数值。折线不代表连续变化或未来走势。</small></div>
}
export function CellDialog({entityId,data}:{entityId:string,data:Inspect}){
  const {s,a:base,open,go,close}=useApp()
  const {study,state,e,row}=useAnalysis(entityId,data)
  const [n,N]=useState(10)
  const c=row?.cells.find(t=>t.metric.key===data.key)
  if(!e||!row||!c)return <Pane title="已更新"><Note>这个指标已经不参与本轮计算，请返回列表。</Note></Pane>
  const m=c.metric,known=c.val!==null
  const choices=study===base&&state===s?branches(state,study,row,c):[]
  const lower=m.ideal<m.worst
  const raw=c.val===null?'':utilityFormula(m,c.val)
  const add=()=>open('doc','',{target:e.id,metric:m.key,draft:newDoc({title:e.name+' · '+m.label,targets:[e.id],claims:[makeClaim(e.id,m,NaN)]})})
  return <Pane title={m.label} desc={e.name+' · '+study.asOf} icon={ScanText} actions={<>
    <Btn kind="text" onClick={close}>返回</Btn><div className="grow"/>
    <Btn onClick={()=>go('compare',e.id)}>推演变动</Btn><Btn icon={Plus} kind="primary" onClick={add}>补充此项</Btn></>}>
    <div className="between wrap"><div className="row"><h2>{valueLabel(c)}</h2><FlagTag flag={c.flag}/></div>
      <Tag tone={c.gate==='拦截'?'red':c.gate==='待核'?'amber':'green'}>{bound(m)}　{c.gate}</Tag></div>
    <Note tone={known?'':'warn'}>{c.reason}。{m.desc}</Note>
    <div className="subcard stack tight">
      <div className="between"><b>{lower?'越低越好':'越高越好'}</b><span>满分 {m.ideal}{m.unit}　零分 {m.worst}{m.unit}</span></div>
      {m.half===undefined?<Bar value={c.score||0} hi={c.score??100}/>:<Curve m={m} value={c.val}/>}
      {known?<><div className="formula">{raw} → {fmt(c.score!,2)} 分</div>
        <small>结果限制在 0–100 分之间。{m.maxAge?'超过 '+m.maxAge+' 天需复核。':''}</small></>:<p>单项值未知，保留 0–100 分全区间。不会用其他对象的值填空。</p>}
      <div className="formula">{m.weight?known?fmt(c.score!,2)+' × '+fmt(c.weight*100,2)+'% ≈ '+fmt(c.lo,2)+' 分':'对总分影响 0–'+fmt(c.hi)+' 分':'仅作硬限制，不贡献分数'}</div>
      {m.limit!==null&&c.val!==null&&<small>{c.gate==='拦截'?'至少再放宽 ':'距边界 '}{fmt(Math.abs(m.limit-c.val),3)}{m.unit}{c.gate==='拦截'?' 才能满足本项。':'。'}</small>}
    </div>
    <Trend cell={c}/>
    {study===base&&c.refs.length>0&&<Btn sm icon={CalendarClock} onClick={()=>open('trail',c.refs[0].doc.id,{target:c.refs[0].claim.target,key:m.key})}>回看该指标的历史读数</Btn>}
    {choices.length>0&&<div className="subcard stack tight">
      <b>如果复核得到不同结果</b>
      <small>以下各分支只采用一个数值，其他冲突值暂时排除。{choices[0].shared?'下级共用观测会同步变化。':''}不改动原文。</small>
      {choices.map(t=><div className="between wrap" key={t.value}><b>{fmt(t.value,3)}{m.unit}</b><span>{t.next.verdict} · {t.next.match}</span><small>优先研究 {t.headline||'未定'}</small></div>)}
    </div>}
    <H title={'证据链 · '+c.refs.length+' 项'} hint={m.latest?study.params?.estimate?'初判按发生日比较。没有已核实值时可暂用最新 AI 读数。同日冲突，或新读数与已核实值矛盾时，保留待核。':'按发生日取最近已核实快照。较新或同日的矛盾观测仍需处理。':'所有有效观测共同检查，不同数值会触发复核。'}/>
    {c.refs.slice(0,n).map((v,i)=><article className="evidenceRef" key={i}>
      <DocLink doc={v.doc} extra={claimNature(v.doc,v.claim)+' · '+(claimDate(v.doc,v.claim)||'日期待补')}/>
      <div className="row wrap"><b>{study.entities.get(v.claim.target)?.name} · {v.claim.value}{v.claim.unit}</b><Tag tone={v.skip?'neutral':c.flag==='冲突'?'amber':'green'}>{v.skip|| (claimCheck(v.doc,v.claim)!=='已核实'?'待核实':c.flag==='冲突'?'存在不同口径':'采用')}</Tag>
        {(study.members.get(v.origin)?.length||0)>1&&<Tag>同源 {study.members.get(v.origin)?.length} 份</Tag>}</div>
      <blockquote>{chars(v.claim.aiQuote||v.claim.quote||v.doc.text||v.doc.memo||'请核对关联原件',380)}</blockquote>
      {v.claim.tree&&v.claim.target!==e.id&&<small>来源范围显式覆盖下级对象，沿隶属关系传递。</small>}
      {v.claim.condition&&<small>需满足条件「{study.entities.get(v.claim.condition)?.name}」。</small>}
      <Btn sm kind="text" icon={GitBranch} onClick={()=>go('compare',e.id,{mute:v.doc.id})}>假设整条来源链失效</Btn>
    </article>)}
    {!c.refs.length&&<Empty title="暂无适用观测" body="同小区别的楼栋或房间资料不会自动套用。"/>}
    <More total={c.refs.length} n={n} on={N}/>
  </Pane>
}
export function How(){
  const {close}=useApp()
  return <Pane title="怎样读懂判断" icon={CircleHelp} actions={<Btn kind="primary" onClick={close}>知道了</Btn>}>
    <Setting title="先问能否接受" note="单项超过硬限制，整项候选进入已拦截组。缺少可核实的门槛观测则单独待核。再高的其他分数也不能抵消。"/>
    <Setting title="只按同一口径采用观测" note="已核实的事实可以计分。个人量表需允许使用体验。已否定、超期、无日期、观点和传闻不计分。规划的条件值只能在你启用它的推演中使用。"/>
    <div className="subcard stack tight"><b>把观测变成分数</b><div className="formula">单项分 = 100 × (观测值 − 零分值) ÷ (满分值 − 零分值)</div><p>如果设了“50 分对应值”，以它为界分两段按比例换算。截取到 0–100 分，乘以本层级中该项权重占比。例如 20 分钟满分、60 分钟零分，实测 30 分钟得 75 分。若占 20%，贡献 15 分。</p></div>
    <Setting title="不确定性不被平均掉" note="缺失、冲突或只有未核实观测时保留该项 0–100 分。总分区间是各项边界加权之和，未建模的风险不在区间里。按下界排序，区间交叠时无法断言谁更好。"/>
    <Setting title="覆盖率、采用率与来源情况" note="覆盖率是有适用观测或待核线索的指标数量占比。采用率是有确定数值的指标数量占比，推演时包含明确的假设值。来源链按声明编号、链接、附件和正文去重。不以转载数量提高评分，多源相符仍需核实独立性。"/>
    <Setting title="判断随数据更新" note="影响排序的权重和锚点由家庭确认。新版报价按日期更新，同日差异保留为冲突。历史保留修改前的条目和设置，可随时重演。所有分数用于安排调查和比较，由家庭做最终取舍。"/>
  </Pane>
}
export function FinalDialog({entityId}:{entityId?:string}){
  const {s,a,notify,save,close}=useApp(),p=s.profile
  const [choice,C]=useState(entityId||p.decided||(!a.tie&&a.leader?.entity.id)||''),[note,N]=useState(p.finalNote)
  const submit=async()=>{
    if(!note.trim())return notify('请写下选择理由或暂缓原因',true)
    if(await save({title:'记录决定 · '+(a.entities.get(choice)?.name||'暂缓选择'),put:[{...p,decided:choice,finalNote:note}]}))close()
  }
  const row=a.rows.find(t=>t.entity.id===choice)
  return <Pane compact title="记录家庭决定" icon={Flag} actions={<><Btn onClick={close}>取消</Btn><SaveButton onClick={submit}>保存决定</SaveButton></>}>
    <Field label="当前选择"><EntitySelect value={choice} on={C} empty="暂缓决定" include={e=>isLevel(e.kind)}/></Field>
    {row&&<Note tone={row.gate!=='通过'?'warn':''}>{row.verdict} · {row.match}　{explain(row)}</Note>}
    <Field label="为什么这样选择" hint="建议写下备选、仍未核实的风险和下次回看的条件。"><textarea rows={6} value={note} onChange={e=>N(e.target.value)} placeholder="我们决定先重点复核…"/></Field>
    <small>这条决定保留在版本历史里，不会改变评分规则。</small>
  </Pane>
}
