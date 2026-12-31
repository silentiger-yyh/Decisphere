import React,{useMemo,useState,useEffect} from 'react'
import {ArrowRight,BookOpen,Check,CheckCheck,FileSearch,Info,ScanSearch,X} from 'lucide-react'
import {reviewQueue,previewReview} from '../core/review.ts'
import type {Decision,Decisions,ReviewRow} from '../core/review.ts'
import {Btn,Empty,H,More,Note,Pane,Pick,SaveButton,SearchBox,Tag,Toggle,classes,chars,useApp} from './shared.tsx'

export function ReviewDialog({ids}:{ids:string[]}){
  const {a,save,open,close,ask,space,notify}=useApp()
  const [filter,F]=useState(''),[q,Q]=useState(''),[chosenOnly,O]=useState(false),[n,N]=useState(12)
  const [choices,C]=useState<Decisions>({}),[dates,D]=useState<Record<string,string>>({})
  const [second,S]=useState(false),[confirm,Y]=useState(false)
  const queue=useMemo(()=>reviewQueue(a,ids),[a,ids])
  const groups=useMemo(()=>{
    const m=new Map<string,{label:string,n:number}>()
    for(const r of queue){
      const t=m.get(r.c.key)??{label:r.c.label+' · '+r.c.unit,n:0}
      t.n++
      m.set(r.c.key,t)
    }
    return Array.from(m).map(([k,r])=>[k,r.label+' ('+r.n+')'] as [string,string])
  },[queue])
  const count=Object.keys(choices).length
  const active=queue.filter(r=>choices[r.id])
  useEffect(()=>{N(12)},[q,filter,chosenOnly,second])
  useEffect(()=>{C({});D({});S(false);Y(false)},[space.rev])
  const shown=useMemo(()=>queue.filter(r=>(!filter||filter===r.c.key)&&(!chosenOnly||choices[r.id])&&
    (!q||[r.title,r.c.label,r.doc.title,r.doc.source,r.value,r.c.quote].join(' ').toLowerCase().includes(q.trim().toLowerCase()))),[queue,filter,q,chosenOnly,choices])
  const decision=(r:ReviewRow,status:Decision['status'])=>{
    const next={...choices}
    if(next[r.id]?.status===status)delete next[r.id]
    else next[r.id]={status,date:r.date||dates[r.id]||''}
    C(next);Y(false)
  }
  const preview=useMemo(()=>{
    if(!count||!second)return null
    try{return {data:previewReview(a,queue,choices)}}catch(e){return {error:(e as Error).message}}
  },[a,queue,choices,second,count])
  const data=preview?.data
  const submit=async()=>{
    if(!data||!confirm)return
    if(await save({title:'逐项核对 · 核实 '+data.confirmed+' 项，否定 '+data.rejected+' 项',put:data.put},'已保存 '+count+' 项观测的核实结果，判断已更新'))close()
  }
  const cancel=()=>count?ask('退出本次集中核对？','本次选择和补充的日期尚未写入，原资料不会被修改。','放弃选择',close,true):close()
  const back=()=>{S(false);Y(false)}
  const openDoc=(r:ReviewRow)=>{
    if(count)return notify('请先提交本组或清空选择，再打开编辑。可直接展开下方原文核对。',true)
    open('doc',r.doc.id)
  }
  return <Pane title={second?'核对后什么会变':'集中核对观测'} desc={(ids.length?'从所选 '+ids.length+' 份资料中':'当前空间')+'共 '+queue.length+' 项待核实'} icon={CheckCheck} onClose={cancel} wide actions={<>
    <Btn onClick={second?back:cancel}>{second?'返回核对':'关闭'}</Btn>
    {!second&&count>0&&<Btn sm kind="text" onClick={()=>{C({});O(false)}}>清空选择</Btn>}
    <div className="grow"/>
    {second?<SaveButton disabled={!data||!confirm} onClick={submit}>确认提交 {count} 项</SaveButton>:<Btn kind="primary" disabled={!count} onClick={()=>S(true)}>预览 {count} 项变化 <ArrowRight size={16}/></Btn>}
  </>}>
    {second?<>{preview?.error&&<Note tone="warn">{preview.error}</Note>}
      {data&&<>
        <div className="subcard stack tight"><b>试算结果 · 未写入</b>
          <div className="beforeAfter"><div><small>核对前 · {a.ready.length} 可比较</small><h3>{a.headline||'尚未确定'}</h3></div><ArrowRight size={18}/><div><small>核对后 · {data.after.ready.length} 可比较</small><h3>{data.after.headline||'尚未确定'}</h3></div></div>
          {data.diffs.slice(0,8).map(x=><div className="between wrap" key={x.after.entity.id}><b>{x.after.entity.name}</b><span>{x.before.verdict} {x.before.match} → {x.after.verdict} {x.after.match}</span></div>)}
          <small>{!data.diffs.length?'当前层级的匹配分、门槛与顺序没有变化。':data.diffs.length+' 个候选的状态、顺序、分数或证据有变化。'}冲突未解决时仍会保留待核状态。</small>
        </div>
        <H title={'写入 '+data.put.length+' 份资料'} hint={'核实 '+data.confirmed+' 项，否定 '+data.rejected+' 项。其他观测和整条资料的真实性保持原样。'}/>
        {active.map(r=><div className="between wrap" key={r.id}><div><b>{r.title}</b><p>{r.c.label} {r.value}　{choices[r.id].date} · {r.doc.title}</p></div><Tag tone={choices[r.id].status==='已核实'?'green':'red'}>{choices[r.id].status}</Tag></div>)}
        <Toggle value={confirm} on={Y}>我已逐项核对原文、日期、对象、数值及适用范围，确认以上处理。</Toggle>
      </>}
    </>:!queue.length?<Empty title="没有待核的数值观测" body="导入资料后可以在这里逐项查证。没有数值的原文仍可在分析发现中核对关联和读数。"/>:<>
      <Note>逐条选择要核实或否定的数字。排序优先考虑可能改变首选的门槛与冲突。资料的其他内容会保留原状态。</Note>
      <div className="row wrap"><SearchBox value={q} on={Q} placeholder="搜索对象、观测、来源"/><Pick value={filter} on={F} label="按观测指标筛选" options={[['','全部指标'],...groups]}/><Toggle value={chosenOnly} on={O}>只看选择 ({count})</Toggle></div>
      <small>筛选后 {shown.length} 项 · 切换筛选会保留已选项，提交前可逐项复查。</small>
      {shown.slice(0,n).map(r=>{
        const x=choices[r.id],d=r.doc
        return <div key={r.id} className={classes('subcard stack tight reviewRow',x&&(x.status==='已核实'?'approve':'decline'))}>
          <div className="between wrap">
            <div><b>{r.title}</b><p>{r.c.label}　<strong>{r.value}</strong></p></div>
            <div className="row wrap tight"><Tag>{r.nature}</Tag><Tag tone={r.priority>=200?'amber':'neutral'}>{r.info}</Tag>{r.c.tree&&<Tag tone="blue">下级也适用</Tag>}</div>
          </div>
          {r.c.condition&&<small>仅核对假设口径 · 需「{a.entities.get(r.c.condition)?.name}」成立</small>}
          <blockquote>{r.c.aiQuote||r.c.quote||chars(d.text,250)||'未附逐字摘录，需核对原件'}</blockquote>
          <details><summary>{chars(d.title,52)} · {d.source}</summary>
            <p className="pre">{d.text||'未附文字'}</p>{d.memo&&<p className="pre">{d.memo}</p>}
            {d.files.map(f=><Btn key={f.hash} sm icon={BookOpen} onClick={()=>open('file','',f)}>{f.name}</Btn>)}
            <Btn sm kind="text" onClick={()=>openDoc(r)}>打开资料修订</Btn>
          </details>
          {r.problem&&<small>{r.problem}</small>}
          <div className="between wrap">{r.date?<small>观测日　{r.date}</small>:<label className="row tight">观测日<input aria-label={'补充日期 '+r.c.label} type="date" value={dates[r.id]||''} onChange={e=>{D({...dates,[r.id]:e.target.value});if(x){const next={...choices};delete next[r.id];C(next)}}}/></label>}
            <div className="row wrap tight">
              <Btn sm icon={X} aria-pressed={x?.status==='已否定'} kind={x?.status==='已否定'?'danger':'quiet'} onClick={()=>decision(r,'已否定')}>{x?.status==='已否定'?'已选否定':'否定此项'}</Btn>
              <Btn sm icon={Check} aria-pressed={x?.status==='已核实'} kind={x?.status==='已核实'?'primary':'soft'} disabled={!!r.problem||!(r.date||dates[r.id])} onClick={()=>decision(r,'已核实')}>{x?.status==='已核实'?'已选核实':'核实此项'}</Btn>
            </div>
          </div>
        </div>
      })}
      <More total={shown.length} n={n} on={N}/>
    </>}
  </Pane>
}
