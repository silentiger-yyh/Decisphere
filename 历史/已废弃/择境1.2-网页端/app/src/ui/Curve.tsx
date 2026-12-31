import React from 'react'
import {utility} from '../core/engine.ts'
import {fmt,validHalf} from '../core/model.ts'
import type {Metric} from '../core/model.ts'
export function Curve({m,value}:{m:Metric,value?:number|null}){
  if(m.ideal===m.worst||!validHalf(m))return <small>请让 50 分对应值严格位于零分值与满分值之间。</small>
  const half=m.half??(m.ideal+m.worst)/2
  const lo=Math.min(m.ideal,m.worst),hi=Math.max(m.ideal,m.worst)
  const x=(v:number)=>36+334*(Math.max(lo,Math.min(hi,v))-lo)/(hi-lo)
  const y=(v:number)=>84-utility(m,v)*.7
  const unit=m.unit.length<6?m.unit:''
  const text=fmt(half,3)+unit
  const show=value!=null
  return <div className="curveView">
    <svg viewBox="0 0 398 109" width="100%" role="img" aria-label={'从 '+m.worst+m.unit+' 的 0 分到 '+m.ideal+m.unit+' 的 100 分，'+text+' 对应 50 分'}>
      {[0,50,100].map(v=><g key={v}><text x="26" textAnchor="end" y={88-v*.7} fontSize="10" fill="#59766d">{v}</text>
        <line x1={36} x2={370} y1={84-v*.7} y2={84-v*.7} stroke="#cfdfd8" strokeDasharray={v?'3 4':''}/></g>)}
      <polyline fill="none" stroke="#138370" strokeWidth="2.8" strokeLinejoin="round" points={[lo,half,hi].map(v=>x(v)+','+y(v)).join(' ')}/>
      <line x1={x(half)} x2={x(half)} y1="50" y2="84" stroke="#61a59c" strokeDasharray="3 3"/>
      <circle cx={x(half)} cy={y(half)} r="4" fill="white" stroke="#138370" strokeWidth="2"/>
      {show&&<circle cx={x(value)} cy={y(value)} r="5" fill="#bd6d22" stroke="#fff" strokeWidth="1.5"/>}
      <g fontSize="11" fill="#43655e">
        <text x="35" y="102" textAnchor="start">{fmt(lo,3)+unit}</text>
        <text x={Math.max(138,Math.min(268,x(half)))} y="102" textAnchor="middle" fill="#087362">{text} · 50 分</text>
        <text x="371" y="102" textAnchor="end">{fmt(hi,3)+unit}</text>
      </g>
    </svg>
    {show&&<small>橙点为本项 {fmt(value,3)}{m.unit}，超出参照范围时显示在端点。</small>}
  </div>
}
