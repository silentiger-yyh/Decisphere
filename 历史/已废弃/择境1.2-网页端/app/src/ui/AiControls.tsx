import React,{useState} from 'react'
import {Sparkles,RefreshCw,ArrowRight,LoaderCircle} from 'lucide-react'
import {Btn,Toggle,Tag,useApp,classes} from './shared.tsx'
import type {Change,Evidence} from '../core/model.ts'
import type {AiAction,QueueState} from '../core/intelligence.ts'
import {batchChars,batchCount} from '../core/intelligence.ts'

import {isConnection} from '../core/connections.ts'
import type {ConsentMode} from '../core/connections.ts'

export const modeOf=(ai?:QueueState):ConsentMode=>{
  const mode=ai?.provider.mode
  return isConnection(mode)||mode==='api'?mode:'chatgpt'
}
export const modelLabel=(ai?:QueueState)=>{
  const c=ai?.provider.connection
  if(c)return c.name+' · '+(c.model||'CLI 默认模型')
  return modeOf(ai)==='api'?'Codex · API':'Codex · ChatGPT'
}
export const billing=(ai?:QueueState)=>{
  const c=ai?.provider.connection
  if(c)return (c.cli?'由 CLI 的登录和配置决定实际服务及留存方式，可能消耗账户额度。':'服务商可能按量计费。')
  return modeOf(ai)==='api'?'当前为 API 登录，可能按量计费。':'会消耗本机 Codex 的可用额度。'
}
export const disclosure='模型可读标题、正文、日期、性质、城市、相关对象名及指标名称与单位。附件原件留在本机。'
export const destinationText=(ai?:QueueState)=>{
  const c=ai?.provider.connection
  return c?'将交给「'+modelLabel(ai)+'」'+(c.cli?'，由本机程序处理 ':'，发送至 ')+c.target+'。':'经本机 Codex 发往 OpenAI。'
}
export const consentText=(ai?:QueueState)=>destinationText(ai)+disclosure+billing(ai)
export function useIntake(start=false){
  const {ai}=useApp()
  const [choice,set]=useState<ConsentMode|false>()
  const on=choice===undefined?!start&&!!ai?.enabled:!!choice&&modeOf(ai)===choice&&!!ai?.provider.ready
  const choose=(v:boolean)=>set(v?modeOf(ai):false)
  const change:Pick<Change,'understand'|'aiMode'>=on&&choice&&!ai?.enabled?{understand:'on',aiMode:choice}:!on?{understand:'local'}:{}
  return {on,choose,change,ai}
}
export function Intake({value,files=false,many=false,start=false}:{value:ReturnType<typeof useIntake>,files?:boolean,many?:boolean,start?:boolean}){
  const {on,choose,ai}=value
  const {refreshAI,busy,open}=useApp()
  return <div className={classes('aiIntake',on&&'on')}>
    <div className="between wrap"><div className="row tight">
      <Sparkles size={16}/><Toggle value={on} on={choose} disabled={(start||!ai?.enabled)&&!ai?.provider.ready}>
        {start?'为这个空间开启自动理解':ai?.enabled?many?'理解这批资料':'保存后自动理解':'开启本空间自动理解'}
      </Toggle></div>
      {ai?.provider.ready?<Tag tone={modeOf(ai)==='chatgpt'?'green':'amber'}>{ai.provider.connection?ai.provider.connection.name:modeOf(ai)==='api'?'API · 可能计费':'ChatGPT 已登录'}</Tag>:
        ai?<Btn sm kind="text" icon={RefreshCw} disabled={busy} onClick={()=>refreshAI()}>重新检查</Btn>:<small>检查模型连接…</small>}
    </div>
    {ai&&!ai.provider.ready&&<small>{ai.provider.message} <Btn sm kind="text" onClick={()=>open('models')}>模型连接</Btn></small>}
    <small>{!start&&ai?.enabled&&!on?'这次只保存在本机。空间中的后续资料仍会自动理解。':<>
      {on?'新增和更改原文时自动分析。':'开启后，新增和更改原文时自动分析。'}{ai?consentText(ai):'正在确认模型和发送范围。'}
      {files&&on?'仅填网址时会访问对应公开 HTTPS 页面。':''}
      {many?'超出 '+batchCount+' 份或 '+batchChars.toLocaleString()+' 字会先等待授权。':''}
    </>}</small>
  </div>
}
export function useSendAI(){
  const {ai,manageAI,ask,notify,go}=useApp()
  return (docs:Evidence[],action:AiAction='run',stay=false)=>{
    if(!ai?.provider.ready)return notify(ai?.provider.message||'请等本机连接检查完成。',true)
    const items=docs.filter(d=>!d.inactiveAt&&d.check!=='已否定'&&d.text.trim())
    if(!items.length)return notify('请先选择有原文、有效且未否定的资料。',true)
    const chars=items.reduce((sum,d)=>sum+d.text.length,0)
    const id=items.map(d=>d.id)
    const min=Math.max(Math.ceil(id.length/5),Math.ceil(chars/9500))
    const body='共 '+id.length+' 份，约 '+chars.toLocaleString()+' 字。'+(action==='run'||action==='release'?'预计至少 '+min+' 轮请求。':'')+(items.length!==docs.length?'已排除无正文、无效及已否定资料。':'')+
      '\n'+items.slice(0,5).map(d=>'· '+d.title.slice(0,60)).join('\n')+(id.length>5?'\n…':'')+
      '\n\n'+consentText(ai)+'每轮最多 5 份或 9,500 字，长文会分段。'+
      (items.some(d=>d.ai)?'\n重新理解会替换上次未核实的 AI 提议，保留本人核实和否定的读数。':'')
    ask('让 AI 理解这 '+id.length+' 份资料？',body,modeOf(ai)!=='chatgpt'?'确认用量并开始':'开始理解',async()=>{
      if(await manageAI(action,id)&&!stay)go('intelligence')
    })
  }
}
export function AIJump(){
  const {s,ai,go}=useApp()
  const n=s.docs.filter(d=>!d.inactiveAt&&d.ai&&d.check!=='已否定').length
  const held=ai?.jobs.filter(j=>['已暂停','失败','待授权'].includes(j.state)).length||0
  return <button className={classes('aiJump',ai?.active&&'working')} onClick={()=>go('intelligence')}>
    {ai?.active?<LoaderCircle className="spin" size={19}/>:<Sparkles size={19}/>}
    <div className="grow"><b>{ai?.active?'AI 正在理解资料':held?'有 '+held+' 份资料等待处理':n?'AI 已理解 '+n+' 份资料':ai?.enabled?'自动理解已开启':'用 AI 理解原文并生成初判'}</b><span>
    {ai?.active?'还剩 '+ai.remaining+' 段，完成后自动更新':n?'查看提炼的指标、暂估得分和原文依据':ai?.enabled?'保存资料后自动更新对象、关系与评分':'可先用两份虚构笔记试跑'}</span></div>
    <strong>{n?'看初判':'AI 研判'}</strong><ArrowRight size={16}/>
  </button>
}
