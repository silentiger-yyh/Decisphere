import React,{useMemo,useState,useEffect} from 'react'
import {Activity,ArrowDown,ArrowDownRight,ArrowRight,ArrowUp,ArrowUpRight,Bookmark,Check,ChevronDown,ChevronRight,CircleHelp,Clock3,Equal,Flag,FlaskConical,GitBranch,History,Info,Lightbulb,ListRestart,MapPin,Minus,Plus,RefreshCw,RotateCcw,Save,Scale,Settings2,SlidersHorizontal,Trash2,Wallet,Waypoints,X} from 'lucide-react'
import {day,fmt,id,isLevel,levels,scenarioFor,unique} from '../core/model.ts'
import type {Metric,Scenario} from '../core/model.ts'
import {analyze,bound,claimCheck,crossover,differences,explain,valueLabel} from '../core/engine.ts'
import type {Analysis,Row} from '../core/engine.ts'
import {Bar,Box,Btn,CheckTag,Divider,Empty,EntitySelect,Field,H,IconBtn,LevelBar,Note,Num,PageTitle,Pane,Pick,SaveButton,Score,Status,Switch,Tag,Toggle,classes,useApp,chars,time,verdictColor} from './shared.tsx'
import {minimalRelaxations,trialLimits} from '../core/robustness.ts'
import {RobustStudy} from './Robust.tsx'
import {Ranking} from './Board.tsx'

function Changes({base,test}:{base:Analysis,test:Analysis}){
  const {open}=useApp()
  const [all,A]=useState(false)
  const changed=test.visible.flatMap(r=>{
    const prev=base.rows.find(b=>b.entity.id===r.entity.id)
    if(!prev)return []
    const cells=r.cells.filter(c=>{
      const old=prev.cells.find(t=>t.metric.key===c.metric.key)
      return !old||old.gate!==c.gate||old.flag!==c.flag||old.val!==c.val||Math.abs(old.lo-c.lo)>.001
    })
    if(r.rank===prev.rank&&r.verdict===prev.verdict&&!cells.length&&r.match===prev.match)return []
    return [{r,prev,cells}]
  })
  if(!changed.length)return <Note>与同层级的现状相比，候选顺序、分值和门槛目前没有变化。</Note>
  return <div className="list">{changed.slice(0,all?undefined:6).map(({r,prev,cells})=>{
    const unlocked=r.verdict==='可比较'&&prev.verdict!=='可比较'
    return <button key={r.entity.id} className="deltaRow" onClick={()=>open('detail',r.entity.id,{analysis:test})}><span className={'impactArrow '+(unlocked||r.rank&&r.rank<prev.rank?'plus':r.gate==='拦截'?'minus':'')}>
      {unlocked?<ArrowUpRight size={18}/>:r.rank===prev.rank?<Equal size={18}/>:r.rank&&(prev.rank===0||r.rank<prev.rank)?<ArrowUp size={18}/>:<ArrowDown size={18}/>}</span>
      <div className="grow"><b>{r.entity.name}</b><div className="muted">{cells.length?cells.slice(0,3).map(c=>c.metric.label+' '+valueLabel(c)).join(' · '):'其他候选变化带动顺位调整'}</div></div>
      <div className="right"><span>{prev.rank?'第 '+prev.rank+' 位':prev.paused?'暂放':prev.verdict} → {r.rank?'第 '+r.rank+' 位':r.verdict}</span><div className="muted">{prev.match} → {r.match}</div></div><ChevronRight size={14}/></button>
  })}{changed.length>6&&<Btn sm kind="text" onClick={()=>A(!all)}>{all?'收起':'展开其余 '+(changed.length-6)+' 项'}</Btn>}</div>
}
function Matrix({a,focus}:{a:Analysis,focus:string}){
  const {open}=useApp()
  const [chosen,C]=useState(()=>unique([focus,...a.visible.map(r=>r.entity.id)].filter(Boolean)).slice(0,3))
  const rows=chosen.flatMap(k=>a.visible.filter(r=>r.entity.id===k))
  const swing=rows.length>1?crossover(rows[0],rows[1]):[]
  const [more,M]=useState(false)
  const missing=a.visible.filter(r=>!chosen.includes(r.entity.id))
  return <Box className="stack">
    <H title="逐项对比" hint="选取最多四项，点数值查看本次推演的证据和计算。" action={<Btn sm icon={RotateCcw} kind="quiet" onClick={()=>C(a.visible.slice(0,3).map(r=>r.entity.id))}>取前三项</Btn>}/>
    <div className="row wrap tight">{a.visible.slice(0,more?undefined:12).map(r=><button key={r.entity.id} className={classes('choiceChip',chosen.includes(r.entity.id)&&'selected')} disabled={!chosen.includes(r.entity.id)&&rows.length>=4} onClick={()=>C(chosen.includes(r.entity.id)?chosen.filter(k=>k!==r.entity.id):[...rows.map(t=>t.entity.id),r.entity.id])}>{chosen.includes(r.entity.id)&&<Check size={13}/>}{r.entity.name}</button>)}{a.visible.length>12&&<Btn sm kind="text" onClick={()=>M(!more)}>{more?'收起':'更多候选'}</Btn>}</div>
    {!rows.length?<Empty title="请选择要比较的对象"/>:<div className="tableScroll"><table className="matrix"><thead><tr><th>比较项</th>{rows.map(r=><th key={r.entity.id}><button className="tableLink" onClick={()=>open('detail',r.entity.id,{analysis:a})}>{r.entity.name} <ChevronRight size={13}/></button></th>)}</tr></thead>
    <tbody><tr><td>匹配与门槛</td>{rows.map(r=><td key={r.entity.id}><Score r={r}/><div><Status row={r}/></div></td>)}</tr>
      {a.metrics.map(m=>{
        const cells=rows.map(r=>r.cells.find(c=>c.metric.key===m.key)!)
        return <tr key={m.key}><td>{m.label}<small className="block">{m.weight?fmt(a.weight?m.weight/a.weight*100:0)+'%':'门槛'} · {bound(m)}</small></td>
          {cells.map((c,i)=><td key={rows[i].entity.id}><button className={classes('tableLink',c.gate==='拦截'&&'redText',c.val===null&&'amberText')} onClick={()=>open('cell',rows[i].entity.id,{key:m.key,analysis:a})}>{valueLabel(c)}</button><small className="block">{c.gate==='拦截'?'超出限制':c.val===null?'需核实':m.weight?'贡献 '+fmt(c.lo)+' 分':'已满足'}</small></td>)}</tr>
      })}</tbody></table></div>}
    {swing.length>0&&<Note icon={Scale}>仅对前两列做敏感性分析，其他指标权重等比例调整。{swing.slice(0,2).map(t=>'当「'+t.metric.label+'」占比从当前 '+fmt(t.current*100)+'% 调到 '+fmt(t.share*100,2)+'% 时两项持平，再提高则 '+t.winner+' 领先。').join(' ')}</Note>}
  </Box>
}
export function Compare(){
  const {s,a,space,open,save,go,ask,notify,arg,selected}=useApp()
  const [sc,S]=useState<Scenario>(()=>({...scenarioFor(s.profile),includePaused:false,plans:arg?.plan?[arg.plan]:[],muted:arg?.mute?[arg.mute]:[],name:arg?.plan?'启用'+a.entities.get(arg.plan)?.name:arg?.mute?'撤回一组证据':'我的推演'}))
  const [saved,R]=useState(''),[robust,Show]=useState(!!arg?.robust)
  const [tableOnly,U]=useState(false)
  const level=sc.level
  const baseline=useMemo(()=>analyze(s,{level}),[s,level])
  const test=useMemo(()=>analyze(s,sc),[s,sc])
  const ids=unique(s.docs.filter(d=>!d.inactiveAt).flatMap(d=>d.claims.filter(c=>!c.inactiveAt&&claimCheck(d,c)!=='已否定').map(c=>c.condition).filter(Boolean)))
  const update=(patch:Partial<Scenario>)=>S(t=>({...t,...patch}))
  const edit=(key:string,patch:Partial<Metric>)=>update({metrics:sc.metrics.map(m=>m.key===key?{...m,...patch}:m)})
  const budget=sc.metrics.find(m=>m.key==='cost')
  const trips=sc.metrics.filter(m=>m.enabled&&m.commute)
  const active=sc.metrics.filter(m=>m.enabled&&m.levels.includes(level)&&(m.weight||m.limit!==null))
  const muted=unique(sc.muted.map(k=>test.group.get(k)||k))
  const selectable=s.docs.filter(d=>!d.inactiveAt&&!muted.includes(test.group.get(d.id)!)&&d.claims.some(c=>!c.inactiveAt&&claimCheck(d,c)!=='已否定'))
  const liveName=test.headline
  const reset=()=>{R('');S({...scenarioFor(s.profile),includePaused:false})}
  function choose(k:string){
    if(!k)return reset()
    const item=s.scenarios.find(s=>s.id===k)
    if(item){S(structuredClone(item));R(k)}
  }
  async function persist(copy:boolean){
    if(!sc.name.trim())return notify('请填写情景名称',true)
    const name=sc.name.trim()
    const out={...sc,id:copy?id('s'):sc.id,name:copy&&s.scenarios.some(t=>t.name===name)?name+' · 副本 '+(s.scenarios.length+1):name}
    if(await save({title:'保存推演「'+out.name+'」',put:[out]},'已保存推演。现状与家庭设置未变。')){S(out);R(out.id)}
  }
  const apply=async()=>{
    const byKey=new Map(sc.metrics.map(m=>[m.key,m]))
    const metrics=s.profile.metrics.map(m=>{
      const old=byKey.get(m.key)
      return old?{...m,weight:old.weight,limit:old.limit,enabled:old.enabled}:m
    })
    if(await save({title:'采用推演中的权重与硬限制「'+sc.name+'」',put:[{...s.profile,level,metrics}]}))go('board')
  }
  const remove=async()=>{if(await save({title:'删除推演「'+sc.name+'」',drop:[sc.id]}))reset()}
  const plan=ids.map(k=>a.entities.get(k)).filter(Boolean)
  const unlocks=test.ready.filter(r=>!baseline.ready.some(b=>b.entity.id===r.entity.id))
  const frontier=useMemo(()=>minimalRelaxations(test),[test])
  const [limit,More]=useState(5)
  const cutoffs=baseline.visible.filter(r=>r.blocked.length===1&&!r.pending.length).slice(0,4)
  return <div className="page stack">
    <PageTitle title="对比与推演" sub="左侧改动立即试算。保存情景只留存这次假设，现状保持不变。">
      <Btn icon={RotateCcw} onClick={reset}>重置现状</Btn><Btn icon={Waypoints} kind={robust?'primary':'ghost'} onClick={()=>{U(false);Show(!robust)}}>{robust?'回到单次试算':'联合情景检验'}</Btn><Btn icon={Scale} onClick={()=>U(!tableOnly)}>{tableOnly?'回到推演':'全宽对比'}</Btn>
    </PageTitle>
    {!tableOnly&&<div className="compareGrid">
      <div className="stack">
        <Box className="stack">
          <H title="推演条件" action={<Tag tone="purple">仅试算</Tag>}/>
          <Pick label="载入推演" value={saved} on={choose} options={[['','新建推演'],...s.scenarios.map(g=>[g.id,g.name] as [string,string])]}/>
          <LevelBar value={level} on={level=>update({level})}/>
          {budget&&level==='房源'&&<div className="stack tiny">
            <Field label="最高购置总成本"><Num value={budget.limit} on={v=>edit('cost',{limit:v,enabled:true})} unit="万" placeholder="不限" min={0}/></Field>
            <div className="row wrap tight">{[-20,20,50].map(n=><Btn sm key={n} disabled={budget.limit===null} onClick={()=>edit('cost',{limit:Math.max(0,(budget.limit||0)+n),enabled:true})}>{n>0?'+':''}{n} 万</Btn>)}</div></div>}
          {trips.length>0&&<div className="stack tight">
            <div className="between wrap"><b>通勤上限</b><Btn sm kind="text" onClick={()=>update({metrics:sc.metrics.map(m=>m.commute&&m.limit!==null?{...m,limit:m.limit+15}:m)})}>各放宽 15 分钟</Btn></div>
            {trips.map(m=><Field key={m.key} label={m.label}><Num value={m.limit} on={limit=>edit(m.key,{limit})} unit="分钟" min={0} placeholder="不限"/></Field>)}</div>}
          {plan.length>0&&<div className="stack tight"><b>假设条件成立</b>
            {plan.map(e=>e&&<Toggle key={e.id} value={sc.plans.includes(e.id)} on={v=>update({plans:v?[...sc.plans,e.id]:sc.plans.filter(k=>k!==e.id)})}>{e.name}</Toggle>)}
            <small>仅应用已有的条件观测，没有测算值的影响不计分。</small>
          </div>}
          <Toggle value={sc.includePaused} on={includePaused=>update({includePaused})}>重新考虑已暂放对象</Toggle>
          <details open={!!sc.muted.length}><summary>撤回来源与日期</summary><div className="stack tight">
            <Field label="假设一组证据失效"><Pick value="" on={k=>k&&update({muted:[...sc.muted,k]})} options={[['','选择资料，整条来源链生效'],...selectable.map(d=>[d.id,chars(d.title,28)] as [string,string])]}/></Field>
            {sc.muted.map(k=><button key={k} className="token" onClick={()=>update({muted:sc.muted.filter(t=>t!==k)})}>{s.docs.find(d=>d.id===k)?.title||'已移除的资料'}<X size={14}/></button>)}
            <Field label="分析日期" hint="留空为今天。未来日期会检查过期，不预测未来价格。"><input type="date" value={sc.asOf} onChange={e=>update({asOf:e.target.value})}/></Field>
          </div></details>
          <details open={!!arg?.weights}><summary>权重与其他门槛</summary>
            <div className="stack tight"><small>相对权重自动换算占比。权重为 0 时只检查已设置的门槛。</small>
              {sc.metrics.filter(m=>m.enabled&&m.levels.includes(level)).map(m=><div className="stack tiny rangeRule" key={m.key}>
                <div className="between"><b>{m.label}</b><span>{fmt(test.weight?100*m.weight/test.weight:0)}%</span></div>
                <div className="row"><input type="range" aria-label={m.label+' 权重'} min={0} max={Math.max(100,m.weight)} step={1} value={m.weight} onChange={e=>edit(m.key,{weight:+e.target.value})}/><input type="number" className="weightInput" aria-label={m.label+' 相对权重'} min={0} max={10000} value={m.weight} onChange={e=>edit(m.key,{weight:Math.max(0,Math.min(10000,+e.target.value))})}/></div>
                {!m.commute&&m.key!=='cost'&&<Num label={m.label+' 限制'} unit={m.unit} placeholder={m.ideal>m.worst?'最低值 · 不限':'最高值 · 不限'} value={m.limit} on={limit=>edit(m.key,{limit})}/>}
              </div>)}
            </div></details>
          <Divider/>
          <Field label="情景名称"><input value={sc.name} onChange={e=>update({name:e.target.value})}/></Field>
          <div className="row wrap"><Btn kind="primary" icon={Save} onClick={()=>persist(false)}>{saved?'更新情景':'保存情景'}</Btn>{saved&&<><Btn sm onClick={()=>persist(true)}>另存</Btn><IconBtn label="删除情景" icon={Trash2} onClick={()=>ask('删除此情景？','不会影响已存的原始资料与家庭偏好。','删除',remove,true)}/></>}</div>
          <Btn kind="text" icon={Check} onClick={()=>ask('正式采用这些权重与门槛？','将更新同名指标的权重、启用状态、硬限制及研究层级。规划、日期、撤回来源与暂放状态不写入现状。','更新家庭设置',apply)}>把权重和门槛用于现状</Btn>
        </Box>
      </div>
      <div className="stack">
        {robust?<RobustStudy base={sc} apply={plans=>{update({plans});Show(false)}}/>:<><Box className="stack compareLead">
          <div className="between"><b>优先研究对象</b><Tag tone="green">实时试算</Tag></div>
          <div className="beforeAfter"><div><small>现状 · {baseline.ready.length} 可比较</small><h2>{baseline.headline||'尚未确定'}</h2><b>{baseline.leader?.match||'—'}</b></div>
            <ArrowRight size={22}/><div><small>本次推演 · {test.ready.length} 可比较</small><h2>{liveName||'尚未确定'}</h2><b>{test.leader?.match||'—'}</b></div></div>
          <p>{unlocks.length?'新进入可比较组的有 '+unlocks.map(r=>r.entity.name).join('、')+'。':'目前没有新对象进入可比较组。'}{test.contenders.length?'另有 '+test.contenders.length+' 项区间可能影响首选。':''}</p>
        </Box>
        {frontier.length>0&&<Box className="stack tight">
          <H title="目前没有对象通过所有门槛" hint="以下组合刚好能让列出的对象过关。若另一组合在每一项上都能少让步或持平且至少一项更好，这里只保留更小的改动。"/>
          {frontier.slice(0,limit).map((f,i)=><div className="settingRow" key={i}><div className="grow">
            <b>{f.rows.map(r=>r.entity.name).join('、')}</b>
            {f.changes.map(c=><p key={c.metric.key}>{c.metric.label}　{bound(c.metric)} → {bound({...c.metric,limit:c.val})}</p>)}
          </div><Btn sm onClick={()=>{R('');S({...trialLimits(sc,f),id:id('s'),name:'试算 · '+f.rows[0].entity.name.slice(0,100)})}}>试算这组条件</Btn></div>)}
          {frontier.length>limit&&<Btn sm kind="text" onClick={()=>More(limit+10)}>再看其他组合 · 剩余 {frontier.length-limit} 组</Btn>}
          <small>仅考虑本次推演中门槛信息齐全的候选，不将时间与金额相加。{test.visible.some(r=>r.pending.length)?'部分对象还有门槛待核实。':''}保留其余假设，不会修改家庭条件。</small>
        </Box>}
        <Box className="stack tight"><H title="变化与原因"/><Changes base={baseline} test={test}/></Box>
        <Box className="rankBox"><H title="推演结果" hint="进入候选或具体指标，检查采用的假设与分数。"/><Ranking a={test}/></Box>
        {!frontier.length&&cutoffs.length>0&&<Box className="stack tight"><H title="哪些对象只差一个条件" hint="固定其他条件，列出现状下刚好通过硬限制所需的边界。"/>
          {cutoffs.map(r=>{const c=r.blocked[0];return <div className="settingRow" key={r.entity.id}><div><b>{r.entity.name}</b><p>{c.metric.label} 当前要求 {bound(c.metric)}，需放宽至 {valueLabel(c)}。</p></div>
            <Btn sm onClick={()=>{R('');S({...scenarioFor(s.profile),includePaused:false,level,metrics:s.profile.metrics.map(m=>m.key===c.metric.key?{...m,limit:c.val}:m),name:'放宽'+c.metric.label+'到'+c.val+c.unit})}}>单独试算</Btn></div>})}</Box>}</>}
      </div>
    </div>}
    <Matrix key={level+saved} a={test} focus={selected}/>
  </div>
}
