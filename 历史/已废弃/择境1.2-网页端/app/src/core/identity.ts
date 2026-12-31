import {isLevel,levels,newEntity,unique} from './model.ts'
import type {Level,Entity,State,Kind,Evidence} from './model.ts'
import {groupSources} from './engine.ts'
import {suggestNames,measurements} from './extract.ts'
import {mine} from './mining.ts'
import type {Pattern,PatternHit} from './mining.ts'

import {hasLocationConflict} from './model.ts'
const normalized=(s:string)=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase()
export type Guess={chain:Entity[],target?:Entity,reason:string}
export function resolver(s:State,candidates:{name:string,kind:Kind}[]){
  const proposals:Entity[]=[]
  const nodes=[...s.entities]
  const existing=new Set(nodes.map(n=>n.id))
  const compounds=nodes.filter(e=>e.kind==='小区').flatMap(e=>[e.name,...e.aliases].map(name=>({name,kind:e.kind})))
  const words=[...compounds,...candidates].sort((a,b)=>b.name.length-a.name.length)
  const lookup=(name:string,kind:Level,parent='')=>{
    const found=nodes.filter(e=>e.kind===kind&&(!parent||parent===e.parent)&&[e.name,...e.aliases].some(t=>normalized(t)===normalized(name)))
    if(found.length>1)return null
    if(found.length)return found[0]
    const e=newEntity(name,kind,parent)
    proposals.push(e);nodes.push(e);return e
  }
  function guess(hit:Pick<PatternHit,'doc'|'label'>):Guess{
    const text=normalized(hit.doc.text)
    const empty=(reason:string)=>({chain:[],reason})
    if(hasLocationConflict(hit.doc.text,s.profile.city))return empty('可能跨城市或地址不明')
    const typed=s.entities.filter(e=>isLevel(e.kind)&&[...e.aliases,e.name].some(t=>normalized(t).length>1&&text.includes(normalized(t))))
    const names=unique(words.filter(w=>text.includes(normalized(w.name))).map(t=>t.name)).filter(name=>!words.some(q=>q.name!==name&&q.name.includes(name)&&text.includes(normalized(q.name))))
    if(names.length>1)return empty('同一段提及多个范围')
    const direct=s.entities.filter(e=>hit.doc.targets.includes(e.id)&&isLevel(e.kind))
    if(/(?:房号|门牌|室号)(?:未公开|待定|不详|未知|没给|未披露|不明)/.test(text))return empty('原文未提供房号')
    if(/(?:栋|幢|号楼)(?:\d{1,2}单元)?\d{3,5}(?:室|房)?(?:和|及|,|、|\/|与|还有)\d{3,5}(?:室|房|,|、|\s|$)/.test(text))return empty('原文可能涉及多个门牌')
    const explicit=typed.filter(e=>e.kind==='房源'&&[e.name,...e.aliases].some(t=>/[^0-9\s]/.test(t)&&text.includes(normalized(t))))
    if(explicit.length===1&&!direct.some(e=>e.kind==='房源'&&e.id!==explicit[0].id))return {target:explicit[0],chain:[],reason:'完整名称命中'}
    if(explicit.length>1||direct.length>1)return empty('有多个候选对象')
    if(!names.length){
      if(direct.length===1)return {chain:[],target:direct[0],reason:'资料已明确关联'}
      if(typed.length===1)return {chain:[],target:typed[0],reason:'原文命中已有对象'}
      return empty('没有唯一名称')
    }
    const chosen=words.find(w=>w.name===names[0])!
    const loc=text.indexOf(normalized(chosen.name))
    const after=text.slice(loc+normalized(chosen.name).length)
    const phase=after.match(/^([一二三四五六七八九十0-9]{1,3}期)/)?.[1]||''
    const buildings=Array.from(after.matchAll(/(?:[一二三四五六七八九十0-9]{1,3}期)?(?:第)?(\d{1,3})(?:栋|幢|号楼)(?:(\d{1,2})单元)?(?:(\d{3,5})(?!\d|\.\d|平方米|平米|平|m2|m²|万|元|分钟|米|层|秒|分贝|年|月|天|户|套|个)(?:室|房)?)?/g))
    if(buildings.length>1)return empty('同一段包含多栋')
    if(chosen.kind==='板块'&&/成本|成交|挂牌|户型|面积|卧室/.test(hit.label))return empty('只有板块信息，不能判断具体房源')
    const phase2=phase||buildings[0]?.[0].match(/^([一二三四五六七八九十0-9]{1,3}期)/)?.[1]||''
    const baseName=chosen.name+phase2
    const compound=lookup(baseName,chosen.kind==='板块'?'板块':'小区')
    if(!compound)return empty('存在同名对象')
    const chain=[compound]
    let target=compound
    if(chosen.kind==='小区'&&buildings.length===1){
      const b=buildings[0]
      const title=baseName+' '+b[1]+' 栋'
      const building=lookup(title,'楼栋',compound.id)
      if(!building)return empty('楼栋不唯一')
      chain.push(building);target=building
      if(b[3]){
        const unit=b[2]?b[2]+' 单元 ':''
        const existingHome=s.entities.filter(e=>e.kind==='房源'&&e.parent===building.id&&normalized(e.name).endsWith(normalized(unit+b[3])))
        const home=existingHome.length===1?existingHome[0]:lookup(title+' '+unit+b[3],'房源',building.id)
        if(!home||existingHome.length>1)return empty('房号不唯一')
        chain.push(home);target=home
      }
    }
    if(direct.length===1&&direct[0].id!==target.id&&!chain.some(n=>n.id===direct[0].id))return empty('与资料已有归属不同')
    if(/成本|成交|挂牌|卧室|户型|建筑面积|套内面积/.test(hit.label)&&target.kind!=='房源')return empty('没有明确到房号')
    return {chain:chain.filter(e=>!existing.has(e.id)),target,reason:target.kind+'名称与原文相符'}
  }
  return {guess,proposals}
}
export function draftHierarchy(s:State,doc:Evidence){
  if(doc.text.length>3000||doc.claims.length||!/(栋|幢|号楼)/.test(doc.text))return null
  const candidates=suggestNames(doc.text).filter(t=>t.kind==='小区'||t.kind==='板块')
  const {guess}=resolver(s,candidates)
  const proposal=guess({doc,label:'购置总成本'})
  const {chain,target}=proposal
  if(!target||target.kind!=='房源'||!chain.length||!chain.some(n=>n.kind==='房源'))return null
  const claims=measurements(doc.text,s.profile.metrics,target.id)
  return {target,chain,claims}
}
export function proposeSubjects(s:State,p:Pattern){
  const {group}=groupSources(s.docs)
  const candidates=mine(s).mentions.filter(m=>m.kind==='小区'||m.kind==='板块')
  const {guess,proposals}=resolver(s,candidates)
  const guesses=p.hits.map(guess)
  const groups=new Map<string,number[]>()
  p.hits.forEach((v,i)=>{
    const key=group.get(v.doc.id)+'|'+v.value+'|'+(guesses[i].target?.id||'')
    if(!groups.has(key))groups.set(key,[])
    groups.get(key)!.push(i)
  })
  const first=Array.from(groups.values()).map(ns=>ns[0])
  return {guesses,proposals,first}
}
