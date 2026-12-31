import React,{useMemo,useState,useEffect} from 'react'
import {ArrowLeft,ArrowRight,BookOpen,CalendarDays,Check,ChevronRight,Clock3,Copy,Download,FileBarChart,FileText,Flag,History,LoaderCircle,Printer,RefreshCw,RotateCcw,Search,ShieldCheck,TriangleAlert} from 'lucide-react'
import {analyze,bound,explain,valueLabel,claimDate,claimCheck,claimNature,utilityFormula} from '../core/engine.ts'
import type {Analysis,Row} from '../core/engine.ts'
import {asState,day,fmt,isLevel,levels,scoreText,unique} from '../core/model.ts'
import type {State,Level,Version} from '../core/model.ts'
import {Box,Bar,Btn,CheckTag,Divider,DocLink,Empty,EntitySelect,Field,H,IconBtn,LevelBar,More,Note,PageTitle,Pane,Pick,SaveButton,Score,SearchBox,Status,Switch,Tag,Toggle,classes,useApp,chars,time} from './shared.tsx'
import {HistoricTrace} from './Traces.tsx'
import {download,request,snap,urlFor} from './api.ts'
import type {Snapshot} from './api.ts'

function stamp(v:Version){return new Date(v.at).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}
function nameOf(r?:Row){return r?(r.rank?'第 '+r.rank+' 位':'')+' '+r.verdict+' '+r.match:'未参与'}
export function HistoryPage(){
  const {s,a,history,space,arg,open,ask,run,reload,notify}=useApp()
  const [rev,R]=useState<number>(arg?.rev||history[Math.min(1,history.length-1)].rev),[raw,B]=useState<Snapshot|null>(null)
  const [q,Q]=useState(''),[n,N]=useState(30),[selected,P]=useState('')
  const v=history.find(t=>t.rev===rev)||history[0]
  useEffect(()=>{let current=true;B(null);void snap(space.id,rev).then(x=>{if(current)B(x)}).catch(e=>notify(e.message,true));return()=>{current=false}},[rev,space.id,space.rev])
  const at=useMemo(()=>raw?asState(raw.items):null,[raw])
  const old=useMemo(()=>at?analyze(at,{},v.date):null,[at,v.date])
  const aged=useMemo(()=>at?analyze(at,{},day()):null,[at])
  const rebase=useMemo(()=>at?analyze(s,{level:at.profile.level,metrics:at.profile.metrics}):null,[at,s])
  const today=useMemo(()=>at?analyze(s,{level:at.profile.level}):null,[at,s])
  const compare=useMemo(()=>unique([...(old?.rows||[]),...(today?.rows||[])].map(r=>r.entity.id)).map(k=>{
    const states=[old,aged,rebase,today].map(t=>t?.rows.find(r=>r.entity.id===k))
    const names=states.map(nameOf)
    const why=[names[0]!==names[1]?'时效':'',names[1]!==names[2]?'资料或对象':'',names[2]!==names[3]?'偏好':''].filter(Boolean)
    return {k,states,why,name:(states[0]||states[3])?.entity.name}
  }),[old,aged,rebase,today])
  const view=history.filter(t=>(t.title+' v'+t.rev+' '+t.date).includes(q.trim()))
  const restore=()=>ask('恢复到第 '+rev+' 版？','当前空间将使用旧版资料、对象和偏好。产生新版本，后续记录不会丢失。过期规则仍按今天生效。恢复后将停止本空间未完成的 AI 任务，并关闭自动理解。','建立恢复版本',async()=>{
    await run(async()=>{await request(urlFor(space.id,'restore'),{base:space.rev,rev});await reload();notify('已恢复并建立新版本')})
  })
  return <div className="page stack">
    <PageTitle title="判断历史" sub={'每次保存都留下依据。当前第 '+space.rev+' 版，旧版使用当时的资料和家庭偏好。'}><Btn icon={Search} onClick={()=>open('archive')}>查找旧版原文</Btn><Btn icon={FileBarChart} onClick={()=>open('report')}>当前报告</Btn></PageTitle>
    <div className="historyGrid">
      <Box className="stack tight historyIndex"><SearchBox value={q} on={Q} placeholder="搜索操作或日期"/>
        <div className="timeline">{view.slice(0,n).map(t=><button key={t.rev} className={classes('moment',t.rev===rev&&'active')} onClick={()=>{R(t.rev);P('')}}><div className="row wrap"><Tag tone={t.rev===rev?'green':'neutral'}>v{t.rev}</Tag><small>{stamp(t)}</small></div><b>{t.title}</b></button>)}</div>
        <More total={view.length} n={n} on={N}/>
      </Box>
      <div className="stack">
        <Box className="stack">
          <H title={'v'+rev+' · '+v.title} hint={stamp(v)} action={<Btn sm icon={RotateCcw} disabled={space.rev===rev} onClick={restore}>恢复此版</Btn>}/>
          {!old||!at||!rebase||!today?<Note icon={LoaderCircle}>正在还原…</Note>:<>
            <div className="statsRow"><div><strong>{at.docs.length}</strong><small>当时的资料</small></div><div><strong>{at.entities.length}</strong><small>对象</small></div><div><strong>{old.ready.length}</strong><small>可比较{old.level}</small></div></div>
            <div className="beforeAfter"><div><small>当时优先 · {old.level}</small><h2>{old.headline||'未确定'}</h2><b>{old.leader?.match||'—'}</b></div><ArrowRight size={22}/><div><small>今天重算 · {old.level}</small><h2>{today.headline||'未确定'}</h2><b>{today.leader?.match||'—'}</b></div></div>
            {arg?.trace&&<HistoricTrace a={old} focus={arg.trace}/>}
            {at.profile.finalNote&&<Note icon={Flag}>当时的决定　{old.entities.get(at.profile.decided)?.name||'暂缓'} · {at.profile.finalNote}</Note>}
            <details><summary>当时的家庭要求</summary><p className="pre">{at.profile.goals}</p>{old.metrics.map(m=><div className="between wrap line" key={m.key}><b>{m.label}</b><small>{bound(m)} · 权重 {m.weight} · 满分 {m.ideal} · 零分 {m.worst}{m.half===undefined?'':' · 50 分 '+m.half}</small></div>)}</details>
            <H title="哪些判断发生了变化" hint="保持原层级，依次替换分析日期、资料与对象、家庭偏好。每次只换一部分，顺序可能影响归因。"/>
            {compare.map(t=><div className="stack tight historyDiff" key={t.k}>
              <button className="between wrap" onClick={()=>P(t.k===selected?'':t.k)}><div className="left"><b>{t.name}</b><div className="muted">{nameOf(t.states[0])} → {nameOf(t.states[3])}</div></div><div className="row tight">{t.why.map(w=><Tag tone="green" key={w}>{w}</Tag>)}{!t.why.length&&<Tag>不变</Tag>}<ChevronRight size={15}/></div></button>
              {selected===t.k&&<div className="subcard stack tight">
                {['保存时','只把日期移到今天','再使用今天的资料和对象','最后换成今天的偏好'].map((label,i)=><div className="between wrap" key={i}><small>{label}</small><b>{nameOf(t.states[i])}</b></div>)}
                {t.states[0]&&<><Divider/><b>当时的观测和依据</b>
                {t.states[0].cells.map(c=><details key={c.metric.key}><summary>{c.metric.label} · {valueLabel(c)} · {scoreText(c.lo,c.hi)} 分</summary><p>{c.reason}</p>
                  {c.refs.map((r,i)=><blockquote key={i}>{r.doc.date||'未注明日期'} · {r.doc.source} · {r.skip||r.doc.check}<p>{r.claim.quote||r.doc.text}</p></blockquote>)}</details>)}</>}
              </div>}
            </div>)}
            {!compare.length&&<Note>当时还没有可比较的{at.profile.level}，原资料可在下面展开回看。</Note>}
            <details><summary>旧版原文 · {at.docs.length} 份</summary>{at.docs.slice(0,n).map(d=><details key={d.id}><summary>{d.title} · {d.check}</summary><small>{d.date} · {d.source}</small><p className="pre">{d.text}</p>{d.files.map(f=><Btn key={f.hash} sm onClick={()=>open('file','',f)}>{f.name}</Btn>)}</details>)}<More n={n} total={at.docs.length} on={N}/></details>
          </>}
        </Box>
      </div>
    </div>
  </div>
}
export function reportHtml(s:State,a:Analysis,rev:number,demo:boolean){
  const h=(x:unknown)=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
  const p=s.profile
  const refs=unique(a.visible.flatMap(r=>r.cells.flatMap(c=>c.refs.map(v=>v.doc.id))))
  const num=new Map(refs.map((k,i)=>[k,i+1]))
  const docMap=new Map(s.docs.map(d=>[d.id,d]))
  const top=a.leader
  const criteria=(c:Row['cells'][number])=>{
    const formula=c.val!==null&&c.score!==null?'<br><small>'+h(utilityFormula(c.metric,c.val))+' → '+fmt(c.score,2)+' 分 × '+fmt(c.weight*100,2)+'%</small>':''
    const sources=c.refs.map(v=>{
      const {doc,claim}=v
      return '<a href="#d'+num.get(doc.id)+'">['+num.get(doc.id)+']</a> '+h([claim.value+claim.unit,claimDate(doc,claim)||'日期待补',claimNature(doc,claim),claimCheck(doc,claim),v.skip||'',claim.tree?'可向下适用':''].filter(Boolean).join(' · '))
    }).join('<br>')
    return '<tr><td>'+h(c.metric.label)+'</td><td>'+h(valueLabel(c))+'</td><td>'+scoreText(c.lo,c.hi)+formula+'</td><td>'+h(c.reason)+'<br>'+sources+'</td></tr>'
  }
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+h(p.title)+' · 择境</title><style>'+
  'body{margin:35px auto;padding:0 5vw;max-width:1000px;font:15px/1.7 "Segoe UI","Microsoft YaHei",sans-serif;color:#233a38}h1,h2,h3{line-height:1.45;break-after:avoid}h1{font-size:31px}h2{border-top:1px solid #c8d8d6;padding-top:22px;margin-top:32px;color:#185c52;font-size:20px}small{color:#577570}section{background:#eaf5ef;padding:15px 22px;border-radius:12px}td,th{text-align:left;padding:9px;border-bottom:1px solid #dae5e1;vertical-align:top;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;font-size:13px}th{background:#f2f7f5}tr,li{break-inside:avoid}li{margin:.6em 0}p,li{overflow-wrap:anywhere;white-space:pre-wrap}a{color:#186557}@media print{body{margin:0;padding:0}h1{font-size:26px}td,th{padding:6px}section{border:1px solid #9fc3b9}}@page{size:A4;margin:15mm}</style></head><body>'+
  '<small>择境　DECISPHERE　/　'+h(p.city)+' · '+a.level+'　/　'+a.asOf+'　/　v'+rev+(demo?'　/　虚构案例，所有数据均为演示':'')+'</small><h1>'+h(p.title)+' · 决策报告</h1>'+
  '<section><b>当前优先研究　'+h(a.headline||'暂不确定')+'　'+(top&&!a.tie?top.match+' 分':'')+'</b><p>'+h(a.tie?'优先项并列，请对照关键取舍，不按名称打破平局。':top?explain(top):'请先补充适用的已核实观测、偏好和硬限制。')+'</p>'+
  '<small>共 '+a.visible.length+' 项，'+a.ready.length+' 项可比较，'+a.contenders.length+' 项仍可能改变首选。按匹配下界排列，区间重合时不保证顺序。</small></section>'+
  '<h2>家庭目标与门槛</h2><p>'+h(p.goals||'未填写长期目标')+'</p><ul>'+a.metrics.map(m=>'<li>'+h(m.label)+' · '+h(bound(m))+' · 权重 '+fmt(m.weight)+' · 满分 '+m.ideal+h(m.unit)+' · 零分 '+m.worst+h(m.unit)+(m.half===undefined?'':' · 50 分 '+m.half+h(m.unit))+'<br><small>'+h(m.desc)+'</small></li>').join('')+'</ul>'+
  '<h2>候选比较</h2><table><thead><tr><th>候选</th><th>匹配</th><th>状态</th><th>证据 / 覆盖</th><th>主要依据</th></tr></thead><tbody>'+a.visible.map(r=>'<tr><td>'+h(r.entity.name)+'</td><td>'+r.match+'</td><td>'+r.verdict+'</td><td>'+r.signal+' · '+fmt(r.coverage,0)+'%</td><td>'+h(explain(r))+'</td></tr>').join('')+'</tbody></table>'+
  '<h2>优先核实</h2><ol>'+(a.tasks.slice(0,12).map(t=>'<li>'+h(t.r.entity.name+' · '+t.c.metric.label+' · '+t.c.reason)+'。最多影响 '+fmt(t.c.hi-t.c.lo)+' 分。</li>').join('')||'<li>当前没有未决的计分缺口，请另行核对非量化风险。</li>')+'</ol>'+
  (p.finalNote?'<h2>家庭决定</h2><p>'+h(a.entities.get(p.decided)?.name||'暂缓')+' · '+h(p.finalNote)+'</p>':'')+
  '<h2>逐项依据</h2>'+a.visible.map(r=>'<h3>'+h(r.entity.name)+'</h3><table><thead><tr><th>指标</th><th>观测</th><th>贡献</th><th>理由与来源</th></tr></thead><tbody>'+r.cells.map(criteria).join('')+'</tbody></table>').join('')+
  '<h2>证据索引</h2><p>下方标的是整份资料的性质和核实状态。单项观测可以单独核对，逐项依据中保留其实际状态。</p><ol>'+refs.map((k,i)=>{const d=docMap.get(k)!;return '<li id="d'+(i+1)+'"><b>'+h(d.title)+'</b>　'+h([d.source,d.date||'日期待补',d.nature,d.check].join(' · '))+'<br><small>'+h(chars(d.text||d.claims.map(c=>c.quote).join(' · '),300))+'</small></li>'}).join('')+'</ol>'+
  '<h2>计算说明</h2><p>默认单项分为 100 ×（观测值 − 零分值）÷（满分值 − 零分值）。若指定了 50 分对应值，先选取所在区间，再按相同比例映射到 0 至 50 或 50 至 100 分。超出范围时截取到 0 至 100。按当前适用权重占比加总。缺失、过期和冲突保留完整区间。覆盖率表示有适用观测的指标比例，可能含待核信息。硬限制不允许用分数抵消。资料以用户核对结果为准，未量化风险需另行复查。</p><small>择境 · 让复杂世界，成为清晰选择。</small></body></html>'
}
export function ReportDialog(){
  const {s,a,space,close}=useApp()
  const html=useMemo(()=>reportHtml(s,a,space.rev,space.demo),[s,a,space])
  const src=useMemo(()=>URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'})),[html])
  useEffect(()=>()=>URL.revokeObjectURL(src),[src])
  const print=()=>{const frame=document.getElementById('reportFrame') as HTMLIFrameElement;frame?.contentWindow?.focus();frame?.contentWindow?.print()}
  return <Pane title="决策报告" wide icon={FileBarChart} desc="包含家庭偏好、评分依据和资料摘录，请妥善保存" actions={<><Btn onClick={close}>关闭</Btn><Btn icon={Printer} onClick={print}>打印 / 存为 PDF</Btn><Btn kind="primary" icon={Download} onClick={()=>download(new Blob([html],{type:'text/html;charset=utf-8'}),s.profile.title+'-'+day()+'-决策报告.html')}>导出离线报告</Btn></>}>
    <iframe id="reportFrame" title="决策报告预览" src={src} className="reportFrame"/>
  </Pane>
}
