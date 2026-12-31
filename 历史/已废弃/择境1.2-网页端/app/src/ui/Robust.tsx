import React,{useMemo,useState} from 'react'
import {Activity,ArrowRight,Check,ChevronRight,GitBranch,HelpCircle,Info,Network,RefreshCcw,Scale,ShieldCheck,ShieldQuestion,SlidersHorizontal,Unlink,Waypoints} from 'lucide-react'
import {analyze,bound,valueLabel} from '../core/engine.ts'
import {dependencyChecks,tradeStep,exchange,jointStudy,optionsFor,pairAcross,worlds} from '../core/robustness.ts'
import {fmt,scoreText,unique} from '../core/model.ts'
import type {Scenario,Metric} from '../core/model.ts'
import {Box,Btn,Divider,Empty,EntitySelect,Field,H,More,Note,Num,Pane,Pick,SaveButton,Tag,Toggle,classes,useApp,chars} from './shared.tsx'

export function RobustStudy({base,apply}:{base:Scenario,apply:(p:string[])=>void}){
  const {s,open,go}=useApp()
  const options=useMemo(()=>optionsFor(s,base),[s,base])
  const [keys,K]=useState<string[]>(()=>options.slice(0,Math.min(3,options.length)).map(e=>e.id))
  const scope=keys.filter(k=>options.some(o=>o.id===k))
  const trials=useMemo(()=>worlds(s,base,scope),[s,base,scope.join('|')])
  const joint=useMemo(()=>jointStudy(trials),[trials])
  const [left,L]=useState(''),[right,R]=useState('')
  const opts=joint.outcomes.map(o=>[o.entity.id,o.entity.name] as [string,string])
  const one=opts.find(t=>t[0]===left)?.[0]||opts[0]?.[0]||''
  const two=opts.find(t=>t[0]===right&&right!==one)?.[0]||opts.find(t=>t[0]!==one)?.[0]||''
  const pair=useMemo(()=>pairAcross(trials,one,two),[trials,one,two])
  const sign=pair.low&&pair.high?(pair.low.min>1e-7?'左侧始终领先':pair.high.max<-1e-7?'右侧始终领先':pair.positive&&pair.negative?'出现明确反转':'无法确定唯一领先者'):'缺少同时可比的情景'
  const [n,N]=useState(10)
  return <Box className="stack">
    <H title="多个未来一起检验" hint="每个共同条件在同一情景中同时影响所有相关候选。未选的条件固定为本次推演设置。"/>
    {options.length?<div className="row wrap">{options.map(e=><Toggle key={e.id} value={scope.includes(e.id)} disabled={scope.length>=5&&!scope.includes(e.id)}
      on={v=>K(v?[...scope,e.id]:scope.filter(t=>t!==e.id))}>{e.name}</Toggle>)}</div>:<Note>暂无条件观测。在资料的数值观测里指定“生效条件”，例如只有东门开放时才采用的晚归时间。</Note>}
    <div className="statsRow"><div><strong>{trials.length}</strong><small>开关联动组合</small></div><div><strong>{joint.always.length}</strong><small>全部组合可比较</small></div><div><strong>{joint.pending.length}</strong><small>仍有待核候选的组合</small></div><div><strong>{joint.empty.length}</strong><small>无可评分候选</small></div></div>
    {!!scope.length&&<small>穷举所选 {scope.length} 个条件的开与关，最多 5 个条件、32 组。只适用于可以同时成立的组合，不代表各种未来的概率。</small>}
    {joint.best?<div className="suggestion"><div>
      <b>{joint.fixedWinner?joint.fixedWinner.entity.name+' 在所检验的组合中始终领先':joint.best.entity.name+' 的最大分差上界最小'}</b>
      <p>限每种情景中已通过且可比较的对象，最坏可能少得 {scoreText(joint.best.lower!,joint.best.upper!)} 分。{joint.pending.length?'仍有待核候选，不足以判定最终赢家。':joint.decisive?'其上界低于其他全程可比对象的下界。':'区间、并列和资格变化仍需核对。'}</p>
    </div></div>:<Note tone="warn">没有能在所有受检情景里都参与比较的候选。请先核实门槛，不建议用平均值忽略失去资格的情景。</Note>}
    <div className="tableScroll"><table className="matrix robustTable"><thead><tr><th>对象</th><th>可比较次数</th><th>独自领先</th><th>最大分差</th><th>影响最大的条件组合</th></tr></thead>
      <tbody>{joint.outcomes.slice(0,n).map(o=><tr key={o.entity.id}><td>{o.entity.name}</td><td>{o.count} / {trials.length}</td><td>{o.wins}</td><td>{o.eligible?scoreText(o.lower!,o.upper!)+' 分':'不全程可比'}</td>
        <td>{o.binding&&o.upper!>1e-7?<button className="tableLink" onClick={()=>apply(o.binding!.s.plans)}>{o.binding.s.name}</button>:o.eligible?'无落后分差':o.observations.find(x=>!x.loss)?.r?.verdict||'—'}</td></tr>)}</tbody></table></div>
    <More total={joint.outcomes.length} n={n} on={N}/>
    <details><summary>最大分差怎么算</summary><p>对每个组合，将同一选择与当时可比较的最好对象对照。最大分差是所有组合中可能错过的最高分值，最低为 0。遇到缺值，取保守上下界。两对象沿用同一条上级未定观测时，在同一指标内一起变化。</p>
      <p>这里比较错过的匹配分，不能换算为金钱损失或未来发生概率。只展示共同门槛下的比较，待核候选可能改变结论。</p></details>
    {!!two&&<>
      <H title="两项会反转吗" hint="每次只在相同条件组合中相减，两者都可比较时才计算分差。"/>
      <div className="grid2"><Field label="左侧候选"><Pick value={one} options={opts} on={L}/></Field><Field label="右侧候选"><Pick value={two} options={opts.filter(t=>t[0]!==one)} on={R}/></Field></div>
      <Note>共同可比 {pair.values.length} / {trials.length} 次。{pair.low&&pair.high?'左侧减右侧的分差为 '+scoreText(pair.low.min,pair.high.max)+' 分。':''}{sign}。{!pair.complete?'其余组合须先处理资格或证据缺口。':''}</Note>
      <div className="list">{trials.map((t,i)=>{
        const p=pair.values.find(x=>x.s===t),a=t.a.rows.find(r=>r.entity.id===one),b=t.a.rows.find(r=>r.entity.id===two)
        return <div className="taskLine" key={i}><span className="badgeIndex">{i+1}</span><div className="grow"><b>{t.name}</b><p>{a?.verdict==='可比较'?a.match:a?.verdict} / {b?.verdict==='可比较'?b.match:b?.verdict}　{p?'分差 '+scoreText(p.min,p.max):'不可直接比较'}</p>
          <small>当前优先 {t.a.headline||'未定'} · {t.a.ready.length} 项可比较{p?.tied.length?' · 已抵消 '+p.tied.length+' 个共用未知项':''}</small></div>
          <Btn sm onClick={()=>apply(t.plans)}>查看组合</Btn></div>
      })}</div>
    </>}
  </Box>
}
export function Fragility(){
  const {s,a,go,open}=useApp()
  const study=useMemo(()=>dependencyChecks(s,a),[s,a])
  const [all,A]=useState(false)
  return <div className="stack">
    <H title="哪份证据最能改变决定" hint={'逐条撤去整条来源链重算。当前检查 '+study.audits.length+' / '+study.total+' 条计分来源链，优先首选和门槛。'}/>
    <Note>暂时撤去一组证据，保留其他资料与设置。若首选变更或资格失效，应优先为这组判断寻找独立依据。这是压力测试，不表示原始来源不可信。</Note>
    <div className="list">{study.audits.slice(0,all?undefined:9).map(t=>{
      const d=s.docs.find(d=>d.id===t.ref)
      return d&&<div className="taskLine" key={t.key}>
        <div className="grow"><div className="row wrap tight"><button onClick={()=>open('doc',d.id)} className="tableLink">{chars(d.title,42)}</button>
          {t.flip?<Tag tone="amber">首选变更</Tag>:t.gates?<Tag tone="amber">资格变化</Tag>:<Tag>首选不变</Tag>}</div>
          <p>若撤回 {t.members} 份同源记录，{t.changed.length? t.changed.slice(0,2).map(x=>x.r.entity.name+' · '+x.cells.slice(0,2).map(c=>c.metric.label+'变为'+valueLabel(c)).join('、')).join('，'):'未改变单项取值'}。</p>
          <small>重算后优先 {t.headline||'未定'}</small>
        </div><Btn sm kind="soft" icon={GitBranch} onClick={()=>go('compare','',{mute:t.ref})}>看变化</Btn>
      </div>
    })}</div>
    {!study.total&&<Empty icon={ShieldQuestion} title="还没有参与判断的观测" body="补充与当前层级匹配的观测后，可以检查哪些结论依赖单一来源。"/>}
    {study.audits.length>9&&<Btn sm kind="text" onClick={()=>A(!all)}>{all?'收起':'显示其余检验'}</Btn>}
  </div>
}
export function Calibration(){
  const {s,a,open,save,notify,close}=useApp()
  const ms=a.metrics.filter(m=>m.weight>0)
  const [k1,A]=useState(ms.find(m=>m.key==='cost')?.key||ms[0]?.key||'')
  const [k2,B]=useState(ms.find(m=>m.commute&&m.key!==k1)?.key||ms.find(m=>m.key!==k1)?.key||'')
  const first=ms.find(m=>m.key===k1),second=ms.find(m=>m.key===k2)
  const step=(m?:Metric)=>m?m.key==='cost'?20:m.commute?15:Number((Math.abs(m.ideal-m.worst)*.25).toFixed(2)):1
  const [x,X]=useState<number|null>(step(first)),[y,Y]=useState<number|null>(step(second))
  const lower=(m?:Metric)=>!m?null:m.limit===null?m.worst:m.ideal>m.worst?Math.max(m.limit,m.worst):Math.min(m.limit,m.worst)
  const [startA,SA]=useState<number|null>(first?.ideal??null),[startB,SB]=useState<number|null>(lower(second))
  const changeA=first&&x!==null&&startA!==null?tradeStep(first,startA,x,false):null
  const changeB=second&&y!==null&&startB!==null?tradeStep(second,startB,y,true):null
  const adjust=first&&second&&x!==null&&y!==null&&startA!==null&&startB!==null?exchange(first,second,x,y,startA,startB):null
  const edited=s.profile.metrics.map(m=>adjust&&m.key===k1?{...m,weight:adjust.first}:adjust&&m.key===k2?{...m,weight:adjust.second}:m)
  const after=adjust?analyze(s,{metrics:edited}):null
  const submit=async()=>{
    if(!adjust||!first||!second)return
    if(await save({title:'家庭取舍 · '+first.label.slice(0,52)+' '+startA+'→'+changeA?.end+first.unit+' 换 '+second.label.slice(0,52)+' '+startB+'→'+changeB?.end+second.unit,put:[{...s.profile,metrics:edited}]}))close()
  }
  const opts=ms.map(m=>[m.key,m.label] as [string,string])
  return <Pane title="用真实取舍校准权重" desc="把愿意付出的代价换算为两项相对重要性" icon={Scale} actions={<><Btn onClick={close}>取消</Btn><SaveButton disabled={!adjust} onClick={submit}>采用这组权重</SaveButton></>}>
    {first&&second?<><Note>在两项都处于零分到满分之间、且不触碰硬限制的前提下，填入让家庭觉得恰好值得交换的数量。</Note>
      <div className="grid2"><Field label="愿意接受这一项变差"><Pick value={k1} options={opts.filter(t=>t[0]!==k2)} on={k=>{A(k);const t=ms.find(m=>m.key===k);X(step(t));SA(t?.ideal??null)}}/></Field>
      <Field label="换取这一项改善"><Pick value={k2} options={opts.filter(t=>t[0]!==k1)} on={k=>{B(k);const t=ms.find(m=>m.key===k);Y(step(t));SB(lower(t))}}/></Field>
      <Field label="付出前的读数"><Num value={startA} on={SA} unit={first.unit}/></Field>
      <Field label="改善前的读数"><Num value={startB} on={SB} unit={second.unit}/></Field>
      <Field label={first.ideal<first.worst?'增加':'减少'}><Num value={x} on={X} unit={first.unit} min={0}/></Field>
      <Field label={second.ideal<second.worst?'减少':'增加'}><Num value={y} on={Y} unit={second.unit} min={0}/></Field></div>
      {adjust&&after?<><div className="subcard stack tight"><b>按同等价值换算，保持两项总权重不变</b>
        {[first,second].map((m,i)=><div className="between" key={m.key}><span>{m.label}</span><b>{fmt(m.weight*100/a.weight)}% → {fmt((i?adjust.second:adjust.first)*100/a.weight)}%</b></div>)}
        {changeA&&changeB&&<p>{first.label}从 {startA} 到 {fmt(changeA.end,3)}{first.unit}，少 {fmt(changeA.difference,2)} 分。{second.label}从 {startB} 到 {fmt(changeB.end,3)}{second.unit}，多 {fmt(changeB.difference,2)} 分。</p>}
        <small>让两项分数变化乘以各自权重后恰好相抵。保留其他权重与硬限制。曲线分段时，换一个起点，换算结果也可能变化。</small></div>
        <H title={'优先研究　'+(a.headline||'未定')+' → '+(after.headline||'未定')}/>
        {after.ready.slice(0,5).map(r=><div key={r.entity.id} className="between"><b>{r.entity.name}</b><span>{a.rows.find(x=>x.entity.id===r.entity.id)?.match} → {r.match}</span></div>)}</>:<Note tone="warn">改变量应为正。起点和终点都必须通过硬限制，且落在评分范围内。两项的跨度分别为 {fmt(Math.abs(first.ideal-first.worst))}{first.unit}、{fmt(Math.abs(second.ideal-second.worst))}{second.unit}。</Note>}
    </>:<Empty title="至少需要两个参与评分的指标"/>}
  </Pane>
}
