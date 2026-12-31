import React,{useRef,useState} from 'react'
import {Boxes,Braces,Check,CircleHelp,Download,FileUp,Upload} from 'lucide-react'
import {prepareJob,resolveProposal,acceptDrafts} from '../core/proposals.ts'
import {day,fmt} from '../core/model.ts'
import {Box,Btn,Divider,Field,H,More,Note,Pane,SaveButton,Tag,Toggle,useApp} from './shared.tsx'
import {download} from './api.ts'
export function ProposalDialog({ids}:{ids:string[]}){
  const {s,open,notify,close,save,run,go}=useApp()
  const [packet,P]=useState<Awaited<ReturnType<typeof resolveProposal>>>(),[chosen,C]=useState<number[]>([]),[n,N]=useState(18)
  const ref=useRef<HTMLInputElement>(null)
  const [raw,T]=useState('')
  const send=async()=>run(async()=>{
    const job=await prepareJob(s,ids)
    download(new Blob([JSON.stringify(job,null,2)],{type:'application/json'}),'择境-理解任务-'+day()+'.json')
    notify('文件已保存到本机，此次导出未调用模型')
  })
  const read=async(text:string)=>{
    C([]);P(undefined)
    await run(async()=>{P(await resolveProposal(s,JSON.parse(text)))})
  }
  async function load(file:File){
    if(!file)return
    if(file.size>5*1024*1024)return notify('请按 5 MB 以下分批导入',true)
    const txt=await file.text()
    T(txt);await read(txt)
  }
  async function submit(){
    if(!packet||!chosen.length)return
    const items=acceptDrafts(chosen.map(i=>packet.rows[i]))
    if(await save({title:'审阅并新增 '+chosen.length+' 项理解提议',put:items},'已作为待核实的单项观测保存')){
      close();go('library','',{q:'理解提议'})
    }
  }
  return <Pane title="模型理解接口" icon={Braces} wide desc="文件交换 · 可选功能 · 不自动联网" actions={<><Btn onClick={close}>关闭</Btn><SaveButton disabled={!chosen.length} onClick={submit}>添加 {chosen.length} 项待核实观测</SaveButton></>}>
    <Note>这里保留旧版文件交换工具。日常使用请在「AI 研判」开启自动理解，无需在这里操作。文件可能包含原文，对外提供前请先脱敏。</Note>
    <div className="subcard stack tight"><H title="1　导出所选原文" action={<Btn sm icon={Download} disabled={!ids.length} onClick={send}>导出任务 JSON</Btn>}/>
      <p>{ids.length?'已选 '+ids.length+' 份资料。':'请在资料库勾选希望分析的原文，再点“理解接口”。'}导出包括所选正文、标题、日期、城市、对象名称与别名、指标名称和单位。不另行导出附件、经纬度、评分和权重。正文仍可能包含隐私。</p></div>
    <div className="subcard stack tight"><H title="2　导入提议" action={<Btn sm icon={Upload} onClick={()=>ref.current?.click()}>选取 JSON</Btn>}/>
      <input type="file" accept=".json" ref={ref} hidden onChange={e=>{void load(e.target.files?.[0]!);e.target.value=''}}/>
      <textarea rows={4} value={raw} aria-label="粘贴模型提议" onChange={e=>{P(undefined);C([]);T(e.target.value)}} placeholder="粘贴符合导出文件中 output 结构的 JSON，或使用上方按钮选择文件。"/>
      <div className="between wrap"><small>检查原件版本、对象、单位、原文引文和重复观测。</small><Btn sm disabled={!raw.trim()} onClick={()=>read(raw)}>检查提议</Btn></div>
    </div>
    {packet&&<><H title={'3　核对可添加项 · '+packet.rows.length} hint="每项需主动选择。核对原文后可把提议加入资料，后续在资料里逐项核实。"/>
      {!!packet.omitted.length&&<details><summary>已拦下 {packet.omitted.length} 项</summary>{packet.omitted.map(t=><p key={t}>{t}</p>)}</details>}
      {packet.rows.slice(0,n).map((r,i)=><div key={i} className="subcard stack tiny">
        <Toggle value={chosen.includes(i)} on={on=>C(on?[...chosen,i]:chosen.filter(k=>k!==i))}>{r.isNew?'新建'+r.entity.kind+' · ':''}{r.entity.name}　{r.claim.label} {fmt(r.claim.value,4)}{r.claim.unit}</Toggle>
        <div className="row wrap"><Tag>{r.claim.nature}</Tag><small>{r.doc.title}</small>{r.errors.map(t=><Tag tone="amber" key={t}>{t}</Tag>)}</div>
        <blockquote>{r.claim.quote}</blockquote></div>)}
      <More total={packet.rows.length} n={n} on={N}/>
    </>}
  </Pane>
}
