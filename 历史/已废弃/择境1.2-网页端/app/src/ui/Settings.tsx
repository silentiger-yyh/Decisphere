import {Intake,useIntake,modeOf,disclosure} from './AiControls.tsx'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowRight,BookOpen,Check,ChevronRight,Database,Download,ExternalLink,FileBarChart,FileText,Flag,Folder,Globe2,HardDrive,HelpCircle,History,Info,Layers3,LockKeyhole,MapPin,Plus,Power,RefreshCcw,Settings2,ShieldCheck,Sparkles,Trash2,UploadCloud,UserRound,UsersRound} from 'lucide-react'
import {day,fmt,makeProfile,unique} from '../core/model.ts'
import {Box,Btn,Divider,Empty,Field,H,IconBtn,Note,Num,PageTitle,Pane,Pick,SaveButton,SettingRow,Switch,Tag,Toggle,classes,useApp,chars,time} from './shared.tsx'
import {download,request,urlFor} from './api.ts'

export function CreateSpace(){
  const {close,create,busy,notify,spaces}=useApp()
  const intake=useIntake(true)
  const [city,C]=useState('武汉市'),[title,T]=useState('我的购房决策'),[mode,M]=useState<'base'|'blank'>('base')
  const [budget,B]=useState<number|null>(null),[beds,R]=useState<number|null>(null)
  const [explicit,chosen]=useState(false)
  useEffect(()=>{if(!explicit)M(intake.on?'blank':'base')},[intake.on,explicit])
  const submit=async()=>{
    if(!title.trim()||!city.trim())return notify('请输入城市和空间名称',true)
    if(budget!==null&&budget<=0||beds!==null&&(!Number.isInteger(beds)||beds<1))return notify('预算应为正数，卧室数应为正整数',true)
    await create({city,title,blank:mode==='blank',budget,beds,understand:intake.on,aiMode:modeOf(intake.ai)})
  }
  return <Pane title="新建个人决策空间" desc="每个空间的对象、证据和家庭需求相互独立" icon={Plus} compact actions={<><Btn onClick={close}>取消</Btn><SaveButton onClick={submit}>创建并进入</SaveButton></>}>
    <Field label="意向城市" required><input value={city} onChange={e=>C(e.target.value)} list="cities" placeholder="请输入城市"/><datalist id="cities">{unique(['武汉市',...spaces.map(s=>s.city)]).map(c=><option key={c} value={c}/>)}</datalist></Field>
    <Field label="空间名称" required><input value={title} onChange={e=>T(e.target.value)}/></Field>
    <div className="grid2"><Field label="最高购置总成本"><Num value={budget} min={0} on={B} unit="万" placeholder="暂不确定"/></Field><Field label="最少卧室"><Num value={beds} min={1} on={R} step={1} unit="室" placeholder="不限"/></Field></div>
    <small>购置总成本包含房款、税费和必要服务费。两项可留空，之后在家庭需求中调整。</small>
    <Field label="如何起步"><Switch value={mode} on={v=>{chosen(true);M(v)}} options={[['base','使用可调整的参考指标'],['blank','从零发现指标']]}/></Field>
    <Note>{mode==='base'?'预置成本、面积、噪声、公园和日照的参考权重。请按实际家庭情况确认后再比较。':'保留基础字段用于识别，所有权重从零开始。AI 研判可以从资料中提炼指标并等权试算。正式判断仅使用你确认的指标和读数。'}不复制任何虚构资料。</Note>
    <Intake value={intake} start/>
  </Pane>
}
export function SpaceMenu(){
  const {s,spaces,space,open,go,load,close}=useApp()
  return <Pane title="意向城市与空间" compact actions={<><Btn kind="text" onClick={()=>go('settings')}>管理与备份</Btn><div className="grow"/><Btn kind="primary" icon={Plus} onClick={()=>open('newspace')}>新建空间</Btn></>}>
    {spaces.map(w=><button key={w.id} className="clickLine" onClick={()=>w.id===space.id?close():load(w.id)}><MapPin size={17}/><div className="grow"><b>{w.city} · {w.name}</b><div className="muted">{w.demo?'虚构示例':'本地个人空间'} · v{w.rev}</div></div>{w.id===space.id?<Check size={18}/>:<ChevronRight size={17}/>}</button>)}
  </Pane>
}
export function Guide(){
  const {open,go,close,space}=useApp()
  return <Pane title="开始使用择境" icon={BookOpen} actions={<><Btn onClick={close}>关闭</Btn>{space.demo?<Btn icon={Plus} kind="primary" onClick={()=>open('newspace')}>开始我的决策</Btn>:<Btn kind="primary" onClick={()=>open('doc')}>收集资料</Btn>}</>}>
    {[
      ['01','先让 AI 读两份资料','在「AI 研判 → 模型连接」选择 Codex、API 或本机 CLI。可用虚构笔记实测，再为个人空间开启自动理解。粘贴聊天、截图或拖入文件，每份原件单独保存。'],
      ['02','确认对象和观测','到分析发现检查反复提及的名称、数字和单位。将原文关联到板块、小区、楼栋或房源。在“集中核对”确认或否定各个读数，预览变化后再提交。'],
      ['03','让家人进入模型','在家庭需求里添加多个工作地点，分别设置时间上限和权重。可在“取舍校准”表达愿意用多少钱换多少分钟。每处路线需要同口径依据。'],
      ['04','从判断返回证据','首页选层级，点候选和单项得分。找出会改变决定的缺口，或在三维探索中选中一个对象，打开“影响追溯”查规划、传导路径和历史引用。'],
      ['05','尝试不同未来','试着给预算增加 20 万，假设某条规划落实或撤回可疑来源。“联合情景检验”可一起切换多个条件。保存推演不会改动现状。'],
      ['06','查回旧资料','资料库可按月回看，用空格分隔多个线索，保存常用筛选。点“回看”对照同一指标、网页快照或修订记录。编辑前的文字可从“查找旧版”找回。'],
      ['07','管理有效性','整份资料或单项读数都能设为无效，历史保留。恢复后仍按原日期和真实性核算。用“复核提醒”查到期线索，公开网页可以单独选择跟踪。'],
      ['08','保留当时的理由','记录决定、打印报告、回放历史并定期做完整备份。']
    ].map(([n,t,d])=><div className="taskLine" key={n}><span className="badgeIndex">{n}</span><div><b>{t}</b><p>{d}</p></div></div>)}
    <Note>打开「AI 研判」可以先用虚构资料实测。开启后，保存新资料就会自动分析，无需导入或导出模型文件。{disclosure}AI 初判可查证据，核实前不计入正式得分。</Note>
    <Btn kind="text" onClick={()=>open('how')}>查看完整评分说明</Btn>
  </Pane>
}
export function Settings(){
  const {s,spaces,space,open,dir,save,load,create,run,ask,notify,go,busy}=useApp()
  const [title,T]=useState(s.profile.title),[del,D]=useState('')
  const ref=useRef<HTMLInputElement>(null)
  const bytes=s.docs.flatMap(d=>d.files).reduce((n,f)=>n+f.size,0)
  async function backup(){
    await run(async()=>{
      const blob=await request<Blob>(urlFor(space.id,'backup'),undefined,true)
      download(blob,s.profile.city+'-'+s.profile.title+'-v'+space.rev+'-'+day()+'.decisphere.zip')
      notify('已生成完整备份，含所有保存版本和附件')
    })
  }
  async function restore(file:File){
    if(!file)return
    ask('从备份建立独立空间？','将导入「'+file.name+'」并核验历史与附件。当前空间不被覆盖，自动联网检查关闭。','导入副本',async()=>{
      const result=await run(()=>request<{sid:string}>('/api/import',file))
      if(result){await load(result.sid);notify('已在独立空间恢复，原空间保留')}
    })
  }
  const remove=()=>ask('永久删除这个本地空间？','将删除「'+space.name+'」全部版本、资料及附件，无法从历史找回。建议先导出完整备份。','永久删除',async()=>{
    const result=await run(()=>request(urlFor(space.id,'delete'),{name:del,base:space.rev}))
    if(result)await load(spaces.find(t=>t.id!==space.id)!.id)
  },true)
  const stop=()=>ask('停止本地服务？','所有窗口需要双击启动程序后才能再次使用。已保存的数据会保留。','停止服务',async()=>{
    await run(async()=>{await request('/api/quit',{});location.hash='stopped';document.body.replaceChildren();const p=document.createElement('p');p.textContent='择境已停止。已保存的资料留在本机，重新双击启动程序即可继续。';p.style.cssText='margin:20vh auto;text-align:center;color:#205e54';document.body.append(p)})
  })
  return <div className="page stack">
    <PageTitle title="空间与数据" sub="每座城市、每个家庭方案可以独立保存。"><Btn icon={Plus} kind="primary" onClick={()=>open('newspace')}>新建空间</Btn></PageTitle>
    <Box className="stack tight">
      <H title="本机空间" action={<Btn sm kind="text" icon={BookOpen} onClick={()=>open('guide')}>使用说明</Btn>}/>
      {spaces.map(w=><SettingRow key={w.id} title={w.city+' · '+w.name} hint={(w.demo?'虚构示例':'个人空间')+' · v'+w.rev+' · '+time(w.updated)}>{w.id===space.id?<Tag tone="green" dot>当前</Tag>:<Btn sm onClick={()=>load(w.id)}>切换</Btn>}</SettingRow>)}
      <div className="row wrap"><input aria-label="当前空间名称" className="grow" value={title} onChange={e=>T(e.target.value)}/><Btn disabled={!title.trim()||title===s.profile.title} onClick={()=>save({title:'修改空间名',put:[{...s.profile,title:title.trim()}]})}>保存名称</Btn><Btn icon={Plus} kind="text" disabled={busy} onClick={()=>create({sample:true})}>另建虚构示例</Btn></div>
    </Box>
    <Box className="stack">
      <H title="资料与备份" hint={s.docs.length+' 份资料 · '+s.entities.length+' 个对象 · 当前附件合计 '+fmt(bytes/1024**2,2)+' MB'}/>
      <Note icon={HardDrive}>存放位置　<span className="path">{dir}</span><br/>个人信息和附件保存在本机 SQLite 数据库。浏览器刷新不会清空，资料库未整体加密，模型密钥单独用 Windows 账户加密。共用设备上请保护 Windows 账号。</Note>
      <SettingRow title="完整空间备份" hint="包含历次原文、附件、对象、需求和推演。常用筛选、模型连接和密钥留在本机。备份未加密，请放在安全位置。单次上限 420 MB。"><Btn icon={Download} onClick={backup} disabled={busy}>导出备份</Btn><Btn icon={UploadCloud} disabled={busy} onClick={()=>ref.current?.click()}>导入备份</Btn><input ref={ref} type="file" hidden accept=".zip" onChange={e=>{if(e.target.files?.[0])void restore(e.target.files[0]);e.target.value=''}}/></SettingRow>
      <SettingRow title="决策报告" hint="包含本层级判断、依据与部分原文，不包含附件或完整历史。"><Btn icon={FileBarChart} onClick={()=>open('report')}>生成报告</Btn></SettingRow>
      <SettingRow title="AI 研判" hint={disclosure+' 每个空间单独授权。恢复备份后自动理解关闭。'}><Btn icon={Settings2} onClick={()=>open('models')}>模型连接</Btn><Btn icon={Sparkles} onClick={()=>go('intelligence')}>管理自动理解</Btn></SettingRow>
      <SettingRow title="网络访问" hint="本地规则与 OCR 离线运行。手动读取网址、已授权的网页检查和本次开启的底图会发起外部请求。"><Btn icon={Globe2} onClick={()=>go('library','',{filter:'网页来源'})}>管理来源</Btn></SettingRow>
      <SettingRow title="停止本地服务" hint="关闭浏览器页面后服务仍在本机运行。停止后可安全复制整个数据目录。"><Btn icon={Power} onClick={stop}>停止服务</Btn></SettingRow>
    </Box>
    <Box><details><summary>删除当前空间</summary>
      <p>移除资料后，旧版仍可查看。若要清除整个空间的本地历史，请在下方输入名称「{space.name}」。先确保至少有一个其他空间。导出的备份需自行保管。</p>
      <div className="row wrap"><input className="grow" value={del} aria-label="确认删除的空间名" onChange={e=>D(e.target.value)}/><Btn kind="danger" disabled={spaces.length<2||del!==space.name} icon={Trash2} onClick={remove}>永久删除</Btn></div>
    </details></Box>
    <small>择境 Decisphere · 1.2　当前为本机单用户版　·　<a href="/licenses.txt" target="_blank" rel="noreferrer">第三方许可</a></small>
  </div>
}
