import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft,Check,CheckCircle2,Cloud,Copy,FlaskConical,KeyRound,LockKeyhole,Monitor,Plug,Plus,RefreshCw,Server,ShieldCheck,SquareTerminal,Trash2} from 'lucide-react'
import {Btn,Field,IconBtn,Note,Pane,Pick,Tag,Toggle,classes,time,useApp} from './shared.tsx'
import {request,urlFor} from './api.ts'
import {apiKinds,cliKinds,labels,destination,flags,preset,sample} from '../core/connections.ts'
import type {Connection,ConnectionList,Kind,Spec,ProbeResult} from '../core/connections.ts'

const tips:Record<Kind,string>={
  deepseek:'兼容接口 · 官方地址',qwen:'阿里云百炼 · 北京',compatible:'Chat Completions',ollama:'本机模型服务',
  workbuddy:'腾讯 · codebuddy / cbc',dsh:'官方 Harness','qwen-code':'阿里 · qwen',cli:'标准输入与输出'
}
type Saved=ConnectionList&{added?:string}
export function ModelConnections(){
  const {space,ai,ask,close,refreshAI,busy}=useApp()
  const [data,setData]=useState<Saved>()
  const [form,edit]=useState<Spec>()
  const [key,setKey]=useState('')
  const [pending,wait]=useState('')
  const [flash,report]=useState<{id?:string,text:string,error?:boolean}>()
  const feedback=useRef<HTMLDivElement>(null)
  useEffect(()=>{feedback.current?.scrollIntoView({block:'nearest'})},[flash,pending])
  const abort=useRef<AbortController|null>(null)
  const url=urlFor(space.id,'models')
  const locked=!!pending||busy
  const list=async()=>{
    try{setData(await request<Saved>(url))}
    catch(e){report({error:true,text:(e as Error).message})}
  }
  useEffect(()=>{void list();return()=>abort.current?.abort()},[url])
  const reset=(s?:Spec)=>{
    edit(s);setKey('');report(undefined)
  }
  const start=(kind:Kind)=>{
    const s=preset(kind)
    if('path' in s&&s.kind!=='cli')s.path=data?.detected[s.kind]||''
    reset(s)
  }
  const act=async(action:'add'|'choose'|'delete'|'test',id?:string)=>{
    if(locked||!data)return
    report(undefined);wait(action)
    try{
      if(action==='test'){
        const controller=new AbortController()
        abort.current=controller
        const r=await request<ProbeResult>(url,{action,id},false,controller.signal)
        report({id,text:'测试通过 · '+r.model+' 用时 '+(r.elapsed/1000).toFixed(1)+' 秒，'+r.count+' 项读数通过原文校验。'+(r.tokens?'本次回报 '+r.tokens.toLocaleString()+' token。':'未回报用量。')})
      }else{
        const fresh=await request<Saved>(url,action==='add'?{action,spec:form,key}:{action,id,previous:data.selected})
        setData(fresh);reset()
        if(action==='choose'){
          await refreshAI()
          report({id,text:'本空间已切换，自动理解已关闭。可先分析一份资料，或在 AI 研判里重新开启。'})
        }else if(action==='add')report({id:fresh.added,text:'已保存。先测试连接，再选择是否用于当前空间。'})
        else report({text:'已删除该连接和本机保存的密钥。'})
      }
    }catch(e){
      const text=abort.current?.signal.aborted?'已停止等候。发出的请求仍可能消耗用量。':(e as Error).message
      report({id,error:true,text})
    }finally{
      if(action==='test'&&!abort.current?.signal.aborted){
        await list()
        if(id===data.selected)await refreshAI().catch(()=>{})
      }
      abort.current=null;wait('')
    }
  }
  const choose=(c?:Connection)=>{
    const desc=c?c.spec.name+' · '+(c.spec.model||'CLI 默认模型')+'\n'+destination(c.spec):'Codex · 本机登录，发往 OpenAI'
    ask('切换「'+space.name+'」的模型？',desc+'\n\n本空间的自动理解会关闭，所有未完成任务将取消。已发出的请求无法撤回。历史资料和已有结论保留，切换不会向新连接发送任何资料。','确认切换',()=>act('choose',c?.id||'codex'))
  }
  const test=(c:Connection)=>ask('用一条虚构资料测试？',c.spec.name+' · '+(c.spec.model||'CLI 默认模型')+'\n'+destination(c.spec)+'\n\n「'+sample+'」\n\n只发送这条虚构样本、示例指标及阅读规则。会实际调用所选服务，可能产生用量。'+('path' in c.spec?'请确认程序可信。CLI 可能访问网络、读取本机配置或保留会话。':''),'发送虚构样本',()=>act('test',c.id))
  const forget=(c:Connection)=>ask('删除「'+c.spec.name+'」？','同时移除此连接的本地密钥。已保存的分析和原文保留。','删除连接',()=>act('delete',c.id),true)
  const message=flash&&<div ref={feedback} role={flash.error?'alert':'status'}><Note tone={flash.error?'warn':''} icon={flash.error?undefined:CheckCircle2}>{flash.text}</Note></div>
  if(form){
    const cli='path' in form
    const missing=cli?!form.path.trim()||form.kind==='dsh'&&!key.trim():!form.model.trim()||!form.base.trim()||['deepseek','qwen'].includes(form.kind)&&!key.trim()
    const built=cli&&form.kind!=='cli'
    return <Pane key="add" icon={cli?SquareTerminal:Cloud} title={'添加 '+labels[form.kind]+(cli?' 连接':form.kind==='compatible'?' 连接':' API')}
      desc="保存后可单独测试，不会更改当前空间" onClose={()=>{if(!locked)reset()}}
      actions={<><Btn kind="text" icon={ArrowLeft} disabled={locked} onClick={()=>reset()}>返回连接列表</Btn><div className="grow"/>
        <Btn icon={Check} kind="primary" disabled={locked||missing||!form.name.trim()} loading={pending==='add'} onClick={()=>act('add')}>保存连接</Btn></>}>
      <div className="grid2">
        <Field label="连接名称" required><input aria-label="连接名称" maxLength={60} value={form.name} onChange={e=>edit({...form,name:e.target.value})}/></Field>
        <Field label="模型 ID" required={!cli}><input aria-label="模型 ID" autoComplete="off" spellCheck={false} placeholder={cli?'留空使用 CLI 默认模型':'服务商提供的模型名'} maxLength={145} value={form.model} onChange={e=>edit({...form,model:e.target.value})}/></Field>
      </div>
      {cli?<div className="stack tight">
        {form.kind==='dsh'?<Note icon={Monitor}>需要 DeepSeek Harness 的 dsh 程序。使用独立的无头配置，临时会话在完成后清理。<a target="_blank" rel="noreferrer" href="https://github.com/deepseek-ai/deepseek-harness">官方安装说明</a></Note>:built&&<Note icon={Monitor}>{form.kind==='workbuddy'?'需要 WorkBuddy Code CLI，终端命令为 codebuddy 或 cbc。桌面端与 CLI 的安装及登录可能不同。':'需要 Qwen Code CLI，终端命令为 qwen。'}请先在终端完成登录，择境使用 CLI 自身的账户配置。<br/>
          <a target="_blank" rel="noreferrer" href={form.kind==='workbuddy'?'https://www.codebuddy.cn/docs/cli/installation':'https://qwenlm.github.io/qwen-code-docs/en/users/overview/'}>查看官方安装说明</a></Note>}
        <Field label="程序路径" required hint={built?'可识别 Windows 的官方 npm 入口。若刚安装，请重新打开本窗口。':'支持本机 .exe、.js、.mjs 或 .cjs 文件。JS 使用随附 Node 运行。'}>
          <input aria-label="程序路径" spellCheck={false} placeholder={built?'未检测到，请填写 CLI 绝对路径':'例如 D:\Tools\reader.exe'} value={form.path} onChange={e=>{edit({...form,path:e.target.value});setKey('')}}/>
        </Field>
        {form.kind==='dsh'&&<Field label="DeepSeek API Key" required hint="用 Windows 当前账户加密保存。仅将密钥交给所选的 dsh 子进程，请核对程序路径。调用官方服务 api.deepseek.com，可能按量计费。">
          <input type="password" aria-label="DeepSeek API Key" maxLength={4096} value={key} autoComplete="new-password" onChange={e=>setKey(e.target.value)}/>
        </Field>}
        {built?<details className="advancedAI"><summary>查看固定启动参数</summary><p className="modelTarget">{flags(form).map(x=>JSON.stringify(x)).join(' ')}</p></details>:
          <Field label="固定参数 · 每行一个" hint="原文只经标准输入发送。输出应为一个 JSON 对象，可包在 result 或 response 字段中。设置模型 ID 时用 {model} 占位。">
            <textarea aria-label="固定参数" spellCheck={false} rows={4} placeholder={'--model\n{model}'} value={form.args.join('\n')} onChange={e=>edit({...form,args:e.target.value?e.target.value.split('\n'):[]})}/>
          </Field>}
        <Note tone="warn" icon={ShieldCheck}>仅选择可信程序。CLI 以当前 Windows 用户权限运行，可能联网或在本机保存会话。请在授权前核对程序及其配置，勿把密钥写进参数。</Note>
      </div>:<div className="stack tight">
        <Field label="Base URL" required hint={form.kind==='qwen'?'默认北京地域。请核对账户地域，支持粘贴工作空间专属的兼容模式地址。':'兼容 OpenAI Chat Completions。可填写基础地址或完整接口地址。'}>
          <input aria-label="Base URL" autoComplete="off" spellCheck={false} value={form.base} placeholder="https://example.com/v1" onChange={e=>{edit({...form,base:e.target.value});setKey('')}}/>
        </Field>
        {form.base.trim()&&<small className="modelTarget">请求将发往 {destination(form)}</small>}
        <Field label="API Key" required={['deepseek','qwen'].includes(form.kind)} hint="仅本机 Windows 当前用户加密保存。更改地址会清空本次输入，导出的空间备份不含密钥。">
          <input aria-label="API Key" type="password" value={key} maxLength={4096} autoComplete="new-password" placeholder={['ollama','compatible'].includes(form.kind)?'服务无需密钥时可留空':'在此粘贴密钥'} onChange={e=>setKey(e.target.value)}/>
        </Field>
        <Field label="输出格式" hint="三种模式都会经过同一套结构和原文校验。若模型不支持格式参数，可选仅提示词。">
          <Pick label="输出格式" value={form.format} on={format=>edit({...form,format})} options={[['json_object','JSON 对象'],['json_schema','严格 JSON Schema'],['prompt','仅提示词']]}/>
        </Field>
        {['qwen','deepseek'].includes(form.kind)&&<Toggle value={form.noThinking} on={noThinking=>edit({...form,noThinking})}>请求关闭深度思考以减少额外用量</Toggle>}
      </div>}
      {message}
    </Pane>
  }
  const card=(c?:Connection)=>{
    const id=c?.id||'codex',active=data?.selected===id
    const Icon=c?'path' in c.spec?SquareTerminal:Cloud:Monitor
    return <div key={id} className={classes('modelCard',active&&'chosen')}>
      <div className="row tight wrap"><Icon size={18}/><b>{c?.spec.name||'Codex'}</b>
        {active&&<Tag tone="green" dot>当前空间</Tag>}
        {c?<><Tag>{'path' in c.spec?'CLI':'API'}</Tag>{c.hasKey&&<Tag title="已用 Windows 当前账户加密"><KeyRound size={12}/> 已存密钥</Tag>}</>:<Tag>内置</Tag>}
      </div>
      <div className="muted">{c?(c.spec.model||'CLI 默认模型')+' · '+(c.testedAt?time(c.testedAt)+' 测试通过':'尚未测试'):active?ai?.provider.message||'正在检查登录…':'使用本机 Codex 的登录状态'}</div>
      {c&&<div className="modelTarget">{destination(c.spec)}</div>}
      {c&&c.usedBy.length>0&&<small>使用中　{c.usedBy.join('、')}</small>}
      <div className="row wrap tight">
        {!active&&<Btn sm kind="primary" disabled={locked} onClick={()=>choose(c)}>用于此空间</Btn>}
        {c?<><Btn sm icon={FlaskConical} disabled={locked} onClick={()=>test(c)}>测试连接</Btn>
          <Btn sm kind="text" icon={Copy} disabled={locked} onClick={()=>reset({...c.spec,name:(c.spec.name+' 副本').slice(0,60)})}>复制修改</Btn>
          <div className="grow"/><IconBtn sm label={c.usedBy.length?'请先切换使用此连接的空间':'删除连接'} icon={Trash2} disabled={locked||!!c.usedBy.length} onClick={()=>forget(c)}/></>:active?<Btn sm icon={RefreshCw} disabled={locked} onClick={()=>refreshAI()}>检查登录</Btn>:null}
      </div>
    </div>
  }
  const tiles=(kinds:readonly Kind[])=>kinds.map(k=><button type="button" disabled={locked} key={k} onClick={()=>start(k)}>
    <span>{labels[k]}<Plus size={14}/></span><small>{tips[k]}</small></button>)
  const current=data?.profiles.find(t=>t.id===data.selected)
  return <Pane key="list" title="模型连接" icon={Plug} desc={'当前空间 · '+space.name}
    actions={<><small className="grow">保存连接可跨空间复用，分析授权按空间独立管理。</small><Btn onClick={close} disabled={!!pending&&pending!=='test'}>完成</Btn></>}>
    {pending==='test'&&!flash&&<div ref={feedback} className="between wrap"><Btn loading sm kind="text">正在校验虚构资料…</Btn><Btn sm onClick={()=>abort.current?.abort()}>停止测试</Btn></div>}
    {message}
    {data?<div className="stack tight modelHub">
      {card(current)}
      <div className="row tight"><Server size={16}/><b>添加 API</b></div>
      <div className="connectionTiles">{tiles(apiKinds)}</div>
      <div className="row tight"><SquareTerminal size={16}/><b>添加本机 CLI</b></div>
      <div className="connectionTiles cli">{tiles(cliKinds)}</div>
      <small className="row tight"><LockKeyhole size={14}/>仅保存配置不会发起请求。测试只用虚构样本，可能产生用量。</small>
      {data.profiles.length>0&&<><div className="divider"/><b>其他连接</b>
        {current&&card()}{data.profiles.filter(t=>t!==current).map(card)}</>}
    </div>:!flash?<small>正在读取本机配置…</small>:<Btn onClick={list}>重试</Btn>}
  </Pane>
}
