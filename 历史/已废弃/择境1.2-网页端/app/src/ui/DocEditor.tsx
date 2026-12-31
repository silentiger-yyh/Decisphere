import {Intake,useIntake,useSendAI} from './AiControls.tsx'
import {Sparkles,History} from 'lucide-react'
import {validity,freshness,collectionDate} from '../core/archive.ts'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,Braces,CalendarDays,Check,ChevronDown,Download,ExternalLink,File,FileImage,FilePlus2,FileText,Globe2,Link2,ListFilter,LoaderCircle,Network,Paperclip,Plus,ScanText,SquarePen,Trash2,UploadCloud,X} from 'lucide-react'
import {draftHierarchy} from '../core/identity.ts'
import {ancestors,day,hasLocationConflict,exactKeys,fmt,isLevel,kinds,newDoc,newEntity,makeClaim,referenced,sources,types,unique,checks} from '../core/model.ts'
import type {Claim,Edge,Entity,Evidence,Attachment,Metric,Kind} from '../core/model.ts'
import {derivedKey,identify,measurements,suggestNames} from '../core/extract.ts'
import {Btn,Box,CheckTag,ChipInput,Divider,DocLink,Empty,EntityChips,EntitySelect,Field,FlagTag,H,IconBtn,Note,Num,Pane,Pick,SaveButton,Switch,Tag,Toggle,classes,useApp,chars} from './shared.tsx'
import {fetchFile,download,pageRead,upload,safeURL} from './api.ts'
import {readingText,ocr,pdfText} from './files.ts'
import {analyze,claimCheck,claimDate,claimNature} from '../core/engine.ts'

export function FileView({f}:{f:Attachment}){
  const {space,notify,close}=useApp()
  const [url,set]=useState(''),[blob,B]=useState<Blob>()
  useEffect(()=>{let active=true,link='';fetchFile(space.id,f).then(b=>{if(active){B(b);link=URL.createObjectURL(b);set(link)}}).catch(e=>notify(e.message,true));return()=>{active=false;if(link)URL.revokeObjectURL(link)}},[space.id,f.hash])
  return <Pane title={f.name} wide desc={fmt(f.size/1024)+' KB · 本地原件'} actions={<><Btn onClick={close}>关闭</Btn><Btn icon={Download} kind="primary" disabled={!blob} onClick={()=>blob&&download(blob,f.name)}>另存原件</Btn></>}>
    {!url?<Note>读取原件…</Note>:blob?.type.startsWith('image/')?<img className="filePreview" src={url} alt={f.name}/>:blob?.type.startsWith('audio/')?<audio controls src={url}/>:blob?.type.startsWith('video/')?<video controls src={url}/>:blob?.type==='application/pdf'?<iframe className="pdf" src={url} title={f.name}/>:<Note>当前文件格式请另存后用本机应用打开。</Note>}
  </Pane>
}
const shortLabel=(m:Pick<Metric,'label'|'unit'>)=>m.label+(m.unit?'（'+m.unit+'）':'')
function ClaimEditor({c,on,remove,es}:{c:Claim,on:(q:Claim)=>void,remove:()=>void,es:Entity[]}){
  const {s}=useApp()
  const current=s.profile.metrics.find(m=>m.key===c.key)
  const custom=!current
  const change=(patch:Partial<Claim>)=>on({...c,...patch,...(c.ai&&Object.keys(patch).some(k=>['target','value','unit','key','condition','quote','tree','personal'].includes(k))?{ai:undefined,aiQuote:undefined,check:'待核实' as const}:{})})
  const type=Number.isFinite(c.value)?String(c.value):''
  return <div className="subcard stack tight">
    <div className="row wrap tight"><Toggle value={!c.inactiveAt} on={v=>change({inactiveAt:v?undefined:Date.now()})}>此项有效</Toggle>
      <small>{c.inactiveAt?'该项已退出计分，其他观测不受影响。':'只控制此项数值。整份资料无效时，所有数值都会停用。'}</small></div>
    {c.outdated&&c.check!=='已核实'&&<Note tone="warn">原引文已更改。此读数不再参与计算，请根据新原文重新核对。</Note>}
    {c.ai&&<div className="aiSource"><Tag tone="purple">AI {c.ai}</Tag> {c.aiQuote}</div>}
    <div className="metricLine">
      <EntitySelect entities={es} value={c.target} on={target=>change({target})}/>
      <Pick label="观测指标" value={custom?'custom':c.key} on={v=>{const m=s.profile.metrics.find(m=>m.key===v);change(m?{key:m.key,label:m.label,unit:m.unit,tree:exactKeys.includes(v)?false:c.tree,personal:m.personal}:{key:'custom',label:'',unit:'',tree:false})}} options={[...s.profile.metrics.map(m=>[m.key,m.label] as [string,string]),['custom','＋ 自定义观测']]}/>
      <div className="inputWrap"><input aria-label={'数值 '+c.label} type="number" required placeholder="数值" value={type} step="any" onChange={e=>{change({value:e.target.valueAsNumber})}}/>{c.unit&&<span>{c.unit}</span>}</div>
      <IconBtn label="移除观测" icon={X} onClick={remove}/>
    </div>
    {custom&&<div className="grid2"><input placeholder="观测名称，如等电梯" aria-label="新观测名称" value={c.label} onChange={e=>change({label:e.target.value,key:derivedKey(e.target.value,c.unit)})}/><input placeholder="单位，如秒" aria-label="新观测单位" value={c.unit} onChange={e=>change({unit:e.target.value,key:derivedKey(c.label,e.target.value)})}/></div>}
    <div className="grid2 alignCenter"><Toggle value={c.tree} disabled={exactKeys.includes(c.key)} on={tree=>change({tree})}>下级对象也适用</Toggle>
      <EntitySelect entities={es} value={c.condition} on={condition=>change({condition})} empty="现状 · 不依赖其他条件" label="生效条件" include={e=>e.id!==c.target}/></div>
    {c.condition&&<small>仅在推演启用「{es.find(e=>e.id===c.condition)?.name}」时替代现状，核实的是假设口径。</small>}
    <details open={c.check||c.nature||c.observedOn||c.until?true:undefined}>
      <summary>单独核实此项{c.check?' · '+c.check:''}{c.nature?' · '+c.nature:''}</summary>
      <div className="grid2">
        <Field label="本项真实性"><Pick value={c.check||''} on={v=>change({check:v||undefined})} options={[[ '','沿用整份资料'],...checks]}/></Field>
        <Field label="本项性质"><Pick value={c.nature||''} on={v=>change({nature:v||undefined})} options={[[ '','沿用整份资料'],...types]}/></Field>
        <Field label="观测日（可留空）"><input type="date" value={c.observedOn||''} onChange={e=>change({observedOn:e.target.value||undefined})}/></Field>
        <Field label="有效至（可留空）"><input type="date" value={c.until||''} onChange={e=>change({until:e.target.value||undefined})}/></Field>
      </div><small>留空沿用资料日期。单项核实状态优先，整份资料已否定时所有观测失效。</small>
    </details>
    <input aria-label="观测依据" className="compactInput" value={c.quote} placeholder="原文摘录、页码或计算依据" onChange={e=>change({quote:e.target.value})}/>
  </div>
}
function EdgeEditor({edge:e,on,remove,es}:{edge:Edge,on:(e:Edge)=>void,remove:()=>void,es:Entity[]}){
  const change=(v:Partial<Edge>)=>on({...e,...v,...(e.ai&&!('check' in v)?{ai:undefined,quote:undefined,check:'待核实' as const}:{})})
  return <div className="subcard stack tight">
    <div className="metricLine edge"><EntitySelect entities={es} value={e.from} on={from=>change({from})} empty="起点"/><input aria-label="关系名称" placeholder="关系，如邻近" value={e.verb} onChange={v=>change({verb:v.target.value})}/><EntitySelect entities={es} value={e.to} on={to=>change({to})} empty="终点"/><IconBtn label="移除关系" icon={X} onClick={remove}/></div>
    <div className="grid2"><Pick value={e.polarity} on={polarity=>change({polarity})} options={['相关','利好','风险']} label="影响"/><EntitySelect entities={es} value={e.condition} on={condition=>change({condition})} empty="现状 · 无条件" label="关系生效条件"/></div>
    {(e.ai||e.check)&&<div className="row wrap"><Pick label="关系真实性" value={e.check||'待核实'} on={check=>change({check})} options={checks}/>{e.ai&&<small className="grow">AI 关系依据　{e.quote}</small>}</div>}
    <input placeholder="影响说明，如仅靠高架一侧" value={e.note} onChange={v=>change({note:v.target.value})}/>
  </div>
}
export function DocEditor({docId,data}:{docId?:string,data?:any}){
  const {s,a,space,open,close,ask,notify,save,go}=useApp()
  const intake=useIntake(),send=useSendAI()
  const old=s.docs.find(d=>d.id===docId)
  const [d,D]=useState<Evidence>(()=>structuredClone(old??newDoc({targets:data?.target?[data.target]:[],...data?.draft})))
  const [local,L]=useState<Entity[]>([])
  const [dateSet,setDate]=useState(!!old||!!data?.draft?.date)
  const age=freshness(d,new Map(s.profile.metrics.map(m=>[m.key,m])),a.asOf)
  const feed=s.feeds.find(t=>!!d.url&&t.url.split('#')[0]===d.url.split('#')[0]||!d.url&&t.id===d.origin)
  const [addName,N]=useState(''),[addKind,K]=useState<Kind>('小区'),[adding,A]=useState(false)
  const es=useMemo(()=>[...s.entities,...local],[s.entities,local])
  const [status,Q]=useState(''),[note,W]=useState(''),[drag,Drag]=useState(false)
  const [from,F]=useState(1),[to,T]=useState(10),[tab,B]=useState<'内容'|'观测与关系'|'影响'>(data?.edge?'观测与关系':'内容')
  const ref=useRef<HTMLInputElement>(null)
  const initial=useRef(JSON.stringify(d))
  const change=(patch:Partial<Evidence>)=>D(prev=>({...prev,...patch}))
  const [reviewed,R]=useState(false)
  useEffect(()=>{R(false)},[d.text,d.date,d.source,d.nature,d.until,d.files,d.origin,d.url,d.check,d.targets])
  const observationKey=(doc:Evidence)=>JSON.stringify([doc.text,doc.date,doc.until,doc.source,doc.nature,doc.files,doc.origin,doc.url,doc.check,doc.targets,doc.claims.map(({inactiveAt,...rest})=>rest)])
  const cityWarning=hasLocationConflict(d.text,s.profile.city)
  const suggested=useMemo(()=>draftHierarchy({...s,entities:es},d),[s,es,d.text,d.targets,d.claims])
  const useHierarchy=()=>{
    if(!suggested)return
    L([...local,...suggested.chain])
    change({targets:unique([...d.targets,suggested.target.id]),claims:suggested.claims.map(c=>old?{...c,check:'待核实' as const}:c)})
    R(false);B('观测与关系')
  }
  const names=useMemo(()=>suggestNames(d.text).filter(n=>!es.some(e=>e.name===n.name)),[d.text,es])
  const tags=useMemo(()=>unique(s.docs.flatMap(t=>t.tags)),[s.docs])
  const matches=useMemo(()=>identify(d,es,s.profile),[d.text,d.targets,es,s.profile])
  const present=matches.claims.filter(c=>!d.claims.some(t=>t.target===c.target&&t.value===c.value&&t.key===c.key))
  const other=matches.targets.filter(x=>!d.targets.includes(x))
  const peers=old?a.members.get(a.group.get(old.id)!)?.filter(k=>k!==old.id):[]
  const preview=useMemo(()=>{
    if(tab!=='影响')return null
    const copy=analyze({...s,docs:[d,...s.docs.filter(t=>t.id!==d.id)],entities:es})
    return copy.rows.flatMap(r=>{const prev=a.rows.find(p=>p.entity.id===r.entity.id)
      if(!r.cells.some(c=>c.refs.some(t=>t.doc.id===d.id))&&!prev?.cells.some(c=>c.refs.some(t=>t.doc.id===d.id)))return []
      return [{r,prev}]
    })
  },[tab,d,s,a,es])
  const makeObj=(name:string,kind:Kind)=>{
    if(!name.trim())return
    const hit=es.find(e=>e.name===name.trim()&&e.kind===kind)
    const e=hit||newEntity(name.trim(),kind)
    if(!hit)L([...local,e])
    change({targets:unique([...d.targets,e.id])});N('');A(false)
  }
  const insertText=(t:string)=>D(prev=>({...prev,text:[prev.text,t].filter(Boolean).join('\n\n')}))
  async function addFiles(files:File[]){
    if(!files.length||status)return
    if(d.files.length+files.length>30){notify('每条资料最多 30 个附件',true);return}
    try{
      W('')
      for(const file of files){
        Q('保存本地附件 · '+file.name)
        const info=await upload(space.id,file)
        D(prev=>({...prev,files:prev.files.some(f=>f.hash===info.hash)?prev.files:[...prev.files,info],title:prev.title||file.name,
          channel:prev.channel==='个人笔记'?'导入资料':prev.channel,source:prev.source==='个人笔记'?file.name:prev.source}))
        try{
          const res=await readingText(file,Q,intake.on)
          if(res.text){insertText(res.text.slice(0,700000));if(res.text.length>700000)W('原文过长，已截取 70 万字符，原件完整保留。')}
          if(res.note)W(res.note)
        }catch(e){W('已留存原件。读取失败，'+(e as Error).message)}
      }
    }catch(e){notify((e as Error).message,true)}finally{Q('')}
  }
  async function extract(f:Attachment,scan:boolean){
    Q('读取本地原件…');W('')
    try{
      const b=await fetchFile(space.id,f)
      const result=f.name.toLowerCase().endsWith('.pdf')?(await pdfText(b,Q,scan,from,to)).text:await ocr(b,Q)
      if(result){insertText(result);W('文字已附加到原文末尾，请对照原件检查数字和单位。')}else W('未提取到清晰文字，可手工输入摘录。')
    }catch(e){notify('未识别成功，'+(e as Error).message,true)}finally{Q('')}
  }
  const readUrl=async()=>{
    if(!d.url)return
    Q('正在读取你指定的公开页面…')
    try{const page=await pageRead(d.url);change({date:dateSet?d.date:'',title:d.title||page.title,text:[d.text,page.text].filter(Boolean).join('\n\n'),source:new URL(page.url).hostname,channel:'网页摘录',origin:d.origin||page.url.slice(0,235),check:'待核实'})}
    catch(e){W((e as Error).message)}finally{Q('')}
  }
  const cancel=()=>{if(status)return;if(initial.current!==JSON.stringify(d)||local.length)ask('放弃本次编辑？','已保存的资料不会受影响，当前草稿将被丢弃。','放弃草稿',close,true);else close()}
  async function submit(){
    if(status)return
    if(!d.text.trim()&&!d.files.length&&!d.url.trim()&&!d.claims.length&&!d.edges.length){B('内容');return notify('请至少填写一段原文、观测、关系、链接或附件',true)}
    if(d.url&&!safeURL(d.url)){B('内容');return notify('链接需以 http:// 或 https:// 开头',true)}
    if(d.claims.some(c=>!c.target||!c.label.trim()||!Number.isFinite(c.value))||d.edges.some(e=>!e.from||!e.to||!e.verb.trim())){B('观测与关系');return notify('请补全观测的对象、名称、数值及关系端点',true)}
    const accepted=d.claims.filter(c=>claimCheck(d,c)==='已核实')
    const noDate=accepted.some(c=>!claimDate(d,c))
    if(accepted.length&&(noDate||!reviewed&&(!old||observationKey(old)!==observationKey(d)))){
      B('观测与关系')
      if(noDate){B('内容');notify('需要先补充观测日期',true)}else notify('请核对观测对象、日期及数值，并勾选下方确认框',true)
      return
    }
    const auto=!suggested&&d.check==='待核实'&&!old&&!d.claims.length&&!data?.draft&&!reviewed&&d.nature==='事实'&&matches.claims.length>0&&tab==='内容'
    const out={...d,targets:!old&&!d.targets.length?matches.targets:d.targets,claims:auto?matches.claims:d.claims,source:d.source.trim()||d.channel,title:d.title.trim()||chars(d.text.trim().split('\n')[0],50)||d.files[0]?.name||d.url.slice(0,120)||'新的观测'}
    const link=(!out.text.trim()&&out.url)||(!out.url&&/^https?:\/\/\S+$/i.test(out.text.trim())&&out.text.trim())
    let issue=''
    if(link&&!d.inactiveAt&&intake.on&&(!old||old.text!==out.text||old.url!==out.url)){
      Q('正在读取指定的公开页面…')
      out.url=link
      if(!dateSet)out.date=''
      try{
        const p=await pageRead(link)
        out.text=p.text;out.title=d.title||p.title||out.title
        out.source=new URL(p.url).hostname;out.channel='网页摘录'
        out.origin=d.origin||p.url.slice(0,235);out.check='待核实'
      }catch{issue='链接已保存，但网页无法读取。请粘贴原文再分析。';out.text=''}
      finally{Q('')}
    }
    if(!d.inactiveAt&&intake.on&&!out.text.trim()&&out.files.length)issue='已保留原件，尚无可读正文。请在附件旁识别文字或补上摘录。'
    const queued=!d.inactiveAt&&intake.on&&!!out.text.trim()&&out.check!=='已否定'&&(!old||old.text!==out.text||old.title!==out.title||old.url!==out.url||old.files.map(f=>f.hash).join()!==out.files.map(f=>f.hash).join())
    const index=new Map(es.map(e=>[e.id,e]))
    const needed=new Set(referenced(out).flatMap(k=>index.has(k)?ancestors(index.get(k)!,index).map(e=>e.id):[k]))
    if(await save({...(d.inactiveAt?{understand:'local' as const}:intake.change),title:(old?'修订':'收录')+'「'+chars(out.title,50)+'」 · '+out.check+(d.inactiveAt?' · 无效':old?.inactiveAt?' · 恢复有效':''),put:[...local.filter(e=>needed.has(e.id)),out]},issue||(queued?'原文已保存，已加入 AI 研判。':auto?'已保存，提取的 '+out.claims.length+' 项观测待核实':'资料已保存，判断已更新'))){
      close()
      if(queued&&!old)go('intelligence')
    }
  }
  const remove=()=>ask('移除这条资料？','当前分析将立即排除这份证据。此前版本和附件仍可通过历史回看。','确认移除',async()=>{if(await save({title:'移除资料「'+chars(d.title,60)+'」',drop:[d.id]}))close()},true)
  const useFound=()=>{change({targets:matches.targets,claims:[...d.claims,...present]});R(false);B('观测与关系')}
  function addClaim(){
    const m=s.profile.metrics.find(m=>m.key===data?.metric)||s.profile.metrics[0]
    const target=d.targets.find(k=>es.some(e=>e.id===k&&isLevel(e.kind)))||''
    const claim=m?makeClaim(target,m,NaN):makeClaim(target,{key:'custom',label:'',unit:''},NaN)
    change({claims:[...d.claims,claim]});R(false)
  }
  const addEdge=()=>change({edges:[...d.edges,{from:d.targets[0]||'',to:d.targets[1]||'',verb:'',note:'',condition:'',polarity:'相关'}]})
  return <Pane title={old?'资料与证据':'收集资料'} desc={old?'可修订原文、拆分观测或查看判断影响':'允许只存原文，稍后再整理'} icon={FilePlus2} wide onClose={cancel} actions={<>
    {old&&<IconBtn label="移除此资料" icon={Trash2} onClick={remove}/>}<div className="grow"/><Btn onClick={cancel}>取消</Btn>
    <SaveButton onClick={submit} disabled={!!status}>{old?'保存修订':'保存资料'}</SaveButton></>}>
    <div className="between wrap"><Switch value={tab} on={B} options={['内容',['观测与关系','观测与关系 '+(d.claims.length+d.edges.length)],'影响']}/>
      <div className="row"><Pick label="资料性质" value={d.nature} on={nature=>change({nature})} options={types}/><Pick label="真实性" value={d.check} on={check=>{change({check});R(false)}} options={checks}/></div></div>
    {tab==='内容'&&<>
      <div className="docUse stack tiny">
        <div className="between wrap"><div className="row wrap tight">
          <Toggle value={!d.inactiveAt} on={on=>D(validity(d,on))}>资料有效</Toggle>
          <small>{d.inactiveAt?'无效 · 保留原件，退出当前分析':'仍需满足核实、时效与口径要求'}</small>
          {!d.inactiveAt&&age.label&&<Tag tone="amber">{age.label}</Tag>}</div>
          {old&&<div className="row tight wrap">
            {old.url===d.url&&/^https:\/\//i.test(old.url)&&<Btn sm kind="text" icon={Globe2} onClick={()=>open('source',feed?.id,feed?undefined:{name:old.title,url:old.url,target:old.targets[0]||''})}>{feed?'管理网页跟踪':'跟踪此网页'}</Btn>}
            <Btn sm kind="text" icon={History} onClick={()=>open('trail',old.id)}>回看资料</Btn></div>}
        </div>
        {!!d.inactiveAt&&<Field label="无效原因（可选）"><input maxLength={500} placeholder="如已下架、条件改变" value={d.inactiveNote||''} onChange={e=>change({inactiveNote:e.target.value})}/></Field>}
        {old&&<small>收集于 {collectionDate(d)}　最近核实的观测日 {age.last||'暂无'}　{age.next?'最早到期 '+age.next:age.late?'需补充新证据':'无待到期日期'}{feed&&'　来源上次检查 '+(feed.last?new Date(feed.last).toLocaleDateString('zh-CN')+(feed.error?'（失败）':''):'尚未检查')}</small>}
      </div>
      {old?.ai&&<div className="aiIntake on"><div className="between wrap"><b>{old.ai.model} · 阅读摘要</b><Tag tone="amber">AI 解读，待核实</Tag></div><span>{old.ai.summary}</span><small>{old.ai.ideas.length} 项指标提议 · {old.ai.parts} 段 · {old.ai.omitted} 项未通过校验。原文变更时，旧的未核提议会失效。</small></div>}
      <input className="titleInput" aria-label="资料标题" placeholder="资料标题，可留空自动生成" value={d.title} onChange={e=>change({title:e.target.value})}/>
      <div className="row"><div className="inputWrap iconStart grow"><Link2 size={17}/><input placeholder="粘贴网址，保存链接或按需读取公开 HTTPS 正文" aria-label="网址" value={d.url} onChange={e=>change({url:e.target.value.trim()})}/></div>{safeURL(d.url)&&<a href={safeURL(d.url)} target="_blank" rel="noopener noreferrer" title="浏览原始链接"><ExternalLink size={17}/></a>}<Btn icon={Globe2} disabled={!d.url||!!status} onClick={readUrl}>联网读取</Btn></div>
      <div className={'dropArea '+(drag?'dragging':'')} onDragOver={e=>{e.preventDefault();Drag(true)}} onDragLeave={()=>Drag(false)} onDrop={e=>{e.preventDefault();Drag(false);void addFiles(Array.from(e.dataTransfer.files))}}>
        <textarea rows={6} placeholder="粘贴聊天、网页摘录、实地笔记，或直接粘贴截图…&#10;例如：竹笛湾 3 栋 601，挂牌 371 万，购置总成本 378 万，夜间噪声 39 dB。" value={d.text} aria-label="资料原文" onChange={e=>change({text:e.target.value})} onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();void addFiles(Array.from(e.clipboardData.files))}}}/>
        <div className="between wrap"><Btn sm icon={Paperclip} disabled={!!status} kind="quiet" onClick={()=>ref.current?.click()}>添加本地文件</Btn><small>可拖放图片、PDF、文档、音视频 · 单件 40 MB</small><input ref={ref} type="file" hidden multiple onChange={e=>{void addFiles(Array.from(e.target.files||[]));e.target.value=''}}/></div>
      </div>
      {!d.inactiveAt&&<Intake value={intake} files/>}
      {d.channel==='网页摘录'&&!d.date&&<Note>收集日自动保留。网页的发生日待核实，未标明日期的读数需要补充日期才能计分。</Note>}
      {old&&!old.inactiveAt&&!d.inactiveAt&&old.text.trim()&&old.check!=='已否定'&&<div className="row wrap"><Btn kind="text" sm icon={Sparkles} disabled={!!status||JSON.stringify(d)!==initial.current||intake.ai?.jobs.some(j=>j.doc===old.id&&['排队','理解中'].includes(j.state))} onClick={()=>send([old])}>{old.ai?'重新理解这份原文':'只理解这一份'}</Btn><small>使用已保存的版本，单次运行。</small></div>}
      {status&&<Note icon={LoaderCircle}>{status}</Note>}{note&&<Note>{note}</Note>}
      {d.files.map(f=><div key={f.hash} className="row wrap subcard tight"><Btn className="grow truncate" kind="text" icon={File} onClick={()=>open('file','',f)}>{f.name}</Btn>
        {/^image\/(jpeg|png|bmp|webp)/.test(f.mime)&&<Btn icon={ScanText} sm disabled={!!status} onClick={()=>extract(f,true)}>本地识别</Btn>}
        {/\.pdf$/i.test(f.name)&&<><input className="pageInput" aria-label="起始页" type="number" min={1} value={from} onChange={e=>F(+e.target.value)}/><span>至</span><input aria-label="结束页" className="pageInput" type="number" value={to} min={from} onChange={e=>T(+e.target.value)}/><Btn sm disabled={!!status} onClick={()=>extract(f,false)}>读取页码</Btn><Btn sm disabled={!!status} onClick={()=>extract(f,true)}>扫描识别</Btn></>}
        <IconBtn label="取消关联附件" icon={X} disabled={!!status} onClick={()=>change({files:d.files.filter(x=>x!==f)})}/></div>)}
      <div className="stack tiny"><div className="between"><b>关联对象</b><Btn sm kind="text" icon={Plus} onClick={()=>A(!adding)}>新建对象</Btn></div>
        <EntityChips value={d.targets} on={targets=>change({targets})} entities={es}/>
        {adding&&<div className="row"><Pick value={addKind} on={K} options={kinds}/><input className="grow" value={addName} onChange={e=>N(e.target.value)} placeholder="对象名称"/><Btn onClick={()=>makeObj(addName,addKind)} disabled={!addName.trim()}>添加</Btn></div>}
         {cityWarning&&<Note tone="warn">原文中的城市或地址可能有歧义，已暂停自动关联。请确认与 {s.profile.city} 的归属。</Note>}
        {!cityWarning&&!!names.length&&<div className="row wrap"><small>可能的新对象</small>{names.map(n=><button className="hintChip" key={n.name} onClick={()=>{N(n.name);K(n.kind);A(true)}}>+ {n.name}</button>)}</div>}
      </div>
      {suggested&&<div className="suggestion"><div className="grow"><b>原文可能对应「{suggested.target.name}」</b>
        <p>待建 {suggested.chain.map(t=>t.kind).join(' → ')}。{suggested.claims.map(c=>c.label+' '+c.value+c.unit).join(' · ')}</p>
        <small>请核对归属。保存时才会建档，也可以直接存原文。</small></div>
        <Btn sm kind="soft" icon={ArrowRight} onClick={useHierarchy}>检查房源与读数</Btn></div>}
      {!suggested&&(other.length>0||present.length>0)&&<div className="suggestion"><div><b>本地规则发现 {other.length} 个未关联对象、{present.length} 个观测</b><div className="muted">{[...other.map(k=>es.find(e=>e.id===k)?.name),...present.map(c=>c.label+' '+c.value+c.unit)].join(' · ')}</div></div><Btn sm icon={ArrowRight} onClick={useFound}>检查并添加</Btn></div>}
      {d.claims.length>0&&<Btn kind="soft" onClick={()=>B('观测与关系')}>检查已记录的 {d.claims.length} 项观测 <ArrowRight size={15}/></Btn>}
      <div className="grid2"><Field label="来源类型"><Pick options={sources} value={d.channel} on={channel=>change({channel,source:d.source===d.channel?channel:d.source})}/></Field><Field label="来源名称"><input value={d.source} onChange={e=>change({source:e.target.value})}/></Field>
        <Field label="信息发生日"><input type="date" value={d.date} onChange={e=>{setDate(true);change({date:e.target.value})}}/></Field><Field label="有效至（含当天）"><input type="date" value={d.until} onChange={e=>change({until:e.target.value})}/></Field></div>
      <Field label="自定义标签"><ChipInput list={d.tags} on={tags=>change({tags})} suggestions={tags} placeholder="新标签，按回车添加"/></Field>
      <Field label="原始来源编号" hint="同一转发链填写相同编号。相同正文、链接或文件也会合并计源。"><input placeholder="可留空，如 2026-12 物业通知" value={d.origin} onChange={e=>change({origin:e.target.value})}/></Field>
      <Field label="补充说明"><textarea rows={2} value={d.memo} onChange={e=>change({memo:e.target.value})}/></Field>
    </>}
    {tab==='观测与关系'&&<>
      <Note>观测需要对象、指标和数值。仅使用已核实、在有效期内且口径一致的证据。可单独停用某个数值，或分别指定真实性、性质和日期，传闻和观点不计分。</Note>
      {d.text&&<details open={d.text.length<400}><summary>对照原文</summary><p className="pre excerpt">{d.text}</p></details>}
      <H title={'数值观测 · '+d.claims.length} action={<><Btn sm icon={Braces} disabled={!present.length} onClick={useFound}>提取 {present.length} 项</Btn><Btn sm icon={Plus} onClick={addClaim}>手工添加观测</Btn></>}/>
      {!d.claims.length&&<small>没有可用观测时可直接存档。出现多套房或多个数字时，请逐项确认归属。</small>}
      {d.claims.map((c,i)=><ClaimEditor key={i} c={c} es={es} on={next=>{R(false);change({claims:d.claims.map((v,j)=>i===j?next:v)})}} remove={()=>{R(false);change({claims:d.claims.filter((_,j)=>i!==j)})}}/>)}
      <H title={'关系 · '+d.edges.length} hint="用于解释关联。只有显式数值观测会参与评分。" action={<Btn sm icon={Plus} onClick={addEdge}>添加关系</Btn>}/>
      {d.edges.map((e,i)=><EdgeEditor key={i} edge={e} es={es} on={next=>change({edges:d.edges.map((v,j)=>i===j?next:v)})} remove={()=>change({edges:d.edges.filter((_,j)=>i!==j)})}/>)}
      {d.claims.some(c=>claimCheck(d,c)==='已核实')&&<div className="subcard"><Toggle value={reviewed} on={R}>我已核对日期、原文、对象、数值及适用范围。条件值只用于推演。</Toggle></div>}
      {d.check==='待核实'&&<Btn kind="soft" icon={Check} onClick={()=>{change({check:'已核实'});R(false)}}>将这条资料标记为已核实</Btn>}
    </>}
    {tab==='影响'&&<>
      <Note>以下按尚未保存的草稿试算，作用范围是当前{a.level}层级。信息状态、核实时间和数据冲突都会影响结果。</Note>
      {preview?.map(({r,prev})=><div key={r.entity.id} className="subcard"><b>{r.entity.name}</b><div className="row wrap">{prev?.verdict} {prev?.match}<ArrowRight size={14}/>{r.verdict} {r.match}</div>
        {r.cells.filter(c=>c.refs.some(t=>t.doc.id===d.id)).map(c=><p key={c.metric.key}>{c.metric.label} · {c.flag} · {c.refs.find(t=>t.doc.id===d.id)?.skip||c.reason}</p>)}</div>)}
      {!preview?.length&&<small>此资料暂未影响当前层级的计分项，可在模型中检查关联。</small>}
      {!!peers?.length&&<><H title={'同一来源链 · 另有 '+peers.length+' 条'}/>{peers.slice(0,12).map(k=><DocLink key={k} doc={s.docs.find(t=>t.id===k)!}/>)}</>}
    </>}
  </Pane>
}
