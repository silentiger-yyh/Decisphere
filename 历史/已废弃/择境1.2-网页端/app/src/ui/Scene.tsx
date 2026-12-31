import React,{useCallback,useEffect,useId,useMemo,useRef,useState} from 'react'
import {ArrowDownLeft,Expand,Hand,Maximize,Minus,MousePointer2,Move,Orbit,Plus,RefreshCcw,RotateCcw,UnfoldHorizontal,X} from 'lucide-react'
import {graphColors} from '../core/geometry.ts'
import type {Scene,Point,GraphLink,Geo,GraphNode} from '../core/geometry.ts'
import {fmt,unique} from '../core/model.ts'
import {Btn,IconBtn,classes,chars} from './shared.tsx'
type Camera={yaw:number,pitch:number,zoom:number,x:number,y:number}
const base=(s:Scene):Camera=>({yaw:s.axes?-.54:s.geo?-.18:-.22,pitch:s.axes?.42:s.geo?.86:.28,zoom:1,x:0,y:0})
const limit=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(v,lo))
type Projected={x:number,y:number,z:number}
function Tiles({geo:g,project,dim,error}:{geo:Geo,project:(p:Point)=>Projected,dim:{w:number,h:number},error:()=>void}){
  const o=project({x:0,y:0,z:0}),u=project({x:1,y:0,z:0}),v=project({x:0,y:0,z:1})
  const a=u.x-o.x,b=u.y-o.y,c=v.x-o.x,d=v.y-o.y,det=a*d-b*c
  const z=limit(Math.round(Math.log2(Math.hypot(a,b)*g.scale/256)),1,18)
  const size=2**z,step=g.scale/size
  const world=[[0,0],[dim.w,0],[0,dim.h],[dim.w,dim.h]].map(([x,y])=>({x:(g.mx+((x-o.x)*d-(y-o.y)*c)/det/g.scale)*size,y:(g.my+((y-o.y)*a-(x-o.x)*b)/det/g.scale)*size}))
  const minX=Math.max(0,Math.floor(Math.min(...world.map(p=>p.x)))),maxX=Math.min(size-1,Math.floor(Math.max(...world.map(p=>p.x))))
  const minY=Math.max(0,Math.floor(Math.min(...world.map(p=>p.y)))),maxY=Math.min(size-1,Math.floor(Math.max(...world.map(p=>p.y))))
  const tiles:React.ReactElement[]=[]
  if((maxX-minX+1)*(maxY-minY+1)>100)return null
  for(let x=minX;x<=maxX;x++)for(let y=minY;y<=maxY;y++){
    const wx=(x/size-g.mx)*g.scale,wy=(y/size-g.my)*g.scale
    const points=[project({x:wx,y:0,z:wy}),project({x:wx+step,y:0,z:wy}),project({x:wx,y:0,z:wy+step}),project({x:wx+step,y:0,z:wy+step})]
    if(points.every(p=>p.x<0)||points.every(p=>p.x>dim.w)||points.every(p=>p.y<0)||points.every(p=>p.y>dim.h))continue
    tiles.push(<image key={[z,x,y].join('-')} x={wx} y={wy} width={step+.04} height={step+.04} preserveAspectRatio="none" onError={error} href={'https://tile.openstreetmap.org/'+z+'/'+x+'/'+y+'.png'}/>)
  }
  return <g transform={'matrix('+[a,b,c,d,o.x,o.y].join(' ')+')'} opacity={.66} pointerEvents="none">{tiles}</g>
}

export function SceneView({scene,selected,onPick,onLink,mini=false,online=false,resetKey,fill=false,labels=true,onDbl,onMapError}:{
  scene:Scene,selected:string,onPick:(id:string)=>void,onLink?:(l:GraphLink)=>void,mini?:boolean,online?:boolean,resetKey?:string,fill?:boolean,labels?:boolean,onDbl?:(id:string)=>void,onMapError?:()=>void}){
  const el=useRef<HTMLDivElement>(null)
  const [dimensions,D]=useState({w:mini?450:880,h:mini?230:580})
  const [cam,C]=useState<Camera>(base(scene)),[panning,P]=useState(false),[hover,H]=useState(''),[dragging,G]=useState(false)
  const pid=useId().replaceAll(':','')
  const start=useRef<{x:number,y:number,cam:Camera,pan:boolean,item:string|null,edge:number,shifted:boolean}|null>(null)
  const pointers=useRef(new Map<number,{x:number,y:number}>())
  const pinch=useRef({length:0,zoom:0})
  const geo=scene.geo,axes=scene.axes,knowledge=!geo&&!axes
  const reset=()=>C(base(scene))
  useEffect(()=>{reset();P(false);H('')},[resetKey])
  useEffect(()=>{
    const node=el.current!
    const obs=new ResizeObserver(([e])=>D({w:Math.max(100,Math.round(e.contentRect.width)),h:Math.max(100,Math.round(e.contentRect.height))}))
    obs.observe(node)
    function wheel(e:WheelEvent){
      if(mini&&!e.ctrlKey)return
      e.preventDefault()
      C(old=>({...old,zoom:limit(old.zoom*Math.exp(-e.deltaY*.0012),.3,geo?32:5)}))
    }
    node.addEventListener('wheel',wheel,{passive:false})
    return()=>{obs.disconnect();node.removeEventListener('wheel',wheel)}
  },[mini,!!geo])
  const {w,h}=dimensions
  const zoom=cam.zoom
  // Frame the whole topic graph, including evidence satellites, on first load and reset.
  let centerX=0,centerY=0,height=330,width=485
  if(knowledge&&scene.nodes.some(n=>n.kind==='指标')){
    const home=base(scene)
    const X=scene.nodes.map(p=>Math.cos(home.yaw)*p.x-Math.sin(home.yaw)*p.z)
    const Y=scene.nodes.map(p=>Math.cos(home.pitch)*p.y+Math.sin(home.pitch)*(p.x*Math.sin(home.yaw)+p.z*Math.cos(home.yaw)))
    centerX=(Math.max(...X)+Math.min(...X))/2
    centerY=(Math.max(...Y)+Math.min(...Y))/2
    width=Math.max(width,Math.max(...X)-Math.min(...X)+18)
    height=Math.max(height,Math.max(...Y)-Math.min(...Y)+18)
  }
  const scale=zoom*Math.min((w-(mini?42:75))/(geo?500:width),(h-(mini?9:64))/(axes?340:geo?360:height))
  const cy=Math.cos(cam.yaw),sy=Math.sin(cam.yaw),cp=Math.cos(cam.pitch),sp=Math.sin(cam.pitch)
  function project(t:Point){
    const dx=t.x*cy-t.z*sy,dz=t.x*sy+t.z*cy
    return {x:w/2+(dx-centerX)*scale+cam.x,y:h/2+(t.y*cp+dz*sp+(geo?22:0)-centerY)*scale+cam.y,z:dz*cp-t.y*sp}
  }
  const points=scene.nodes.map(n=>({...n,...project(n),pos:n,color:n.color||graphColors[n.kind]}))
  const map=new Map(points.map(n=>[n.id,n]))
  const focus=hover||selected
  const close=new Set([focus])
  for(const l of scene.links){if(l.from===focus)close.add(l.to);if(l.to===focus)close.add(l.from)}
  const attention=close.size>1
  const grid:React.ReactElement[]=[]
  function line(p:Point,q:Point,opacity=.15,color='#9bccca',dash=''){
    const x=project(p),y=project(q)
    grid.push(<line key={grid.length} x1={x.x} y1={x.y} x2={y.x} y2={y.y} stroke={color} strokeOpacity={opacity} strokeDasharray={dash}/>)
  }
  if(knowledge){
    for(let i=-7;i<=7;i++){
      line({x:i*44,y:97,z:-310},{x:i*44,y:97,z:310},.073)
      line({x:-330,y:97,z:i*44},{x:330,y:97,z:i*44},.073)
    }
  }else if(geo){
    const step=2**Math.round(Math.log2(74/(geo.km*scale)))*geo.km
    for(let i=-18;i<=18;i++){
      line({x:i*step,y:0,z:-step*18},{x:i*step,y:0,z:step*18},.12)
      line({x:-step*18,y:0,z:i*step},{x:step*18,y:0,z:i*step},.12)
    }
  }else if(axes){
    for(let i=0;i<=5;i++){
      const x=i*70-175,z=i*46-115,y=85-i*34
      line({x,y:85,z:-115},{x,y:85,z:115})
      line({x:-175,y:85,z},{x:175,y:85,z})
      line({x:-175,y,z:-115},{x:175,y,z:-115})
      line({x,y:-85,z:-115},{x,y:85,z:-115})
      line({x:-175,y,z:-115},{x:-175,y,z:115})
    }
    const origin={x:-175,y:85,z:-115}
    ;[{x:175,y:85,z:-115},{x:-175,y:85,z:115},{x:-175,y:-85,z:-115}].forEach((p,i)=>{
      if(!axes[i])return
      const ax=axes[i],end=project(p)
      line(origin,p,.7)
      grid.push(<text key={grid.length} x={limit(end.x,96,w-96)} y={limit(end.y+(i===2?-20:23),26,h-26)} className="axis" textAnchor="middle">{chars(ax.name,10)} · {fmt(ax.min)}–{fmt(ax.max)}{ax.unit}</text>)
    })
  }
  const edgeEls:React.ReactElement[]=[]
  const labelsForLinks:React.ReactElement[]=[]
  const occupied=points.map(p=>({x:p.x-6,y:p.y-6,w:12,h:12}))
  const used=new Set<string>()
  const links=scene.links.map((l,i)=>({l,i,bright:l.from===focus||l.to===focus})).sort((a,b)=>Number(a.bright)-Number(b.bright))
  for(const {l,i,bright} of links){
    const v=map.get(l.from),t=map.get(l.to)
    if(!v||!t)continue
    const key=l.from+'-'+l.to
    if(mini&&used.has(key))continue
    used.add(key)
    const color=l.tone==='风险'?'#fa9984':l.hypothetical?'#bb9cdf':bright?'#99e6ca':v.kind==='地点'||t.kind==='地点'?'#e9c187':'#93c2c2'
    const dx=t.x-v.x,dy=t.y-v.y
    const len=Math.hypot(dx,dy)||1
    const arc=knowledge?Math.min(len*.1,22)*(i%2?-1:1):0
    const mx=(v.x+t.x)/2-dy/len*arc,my=(v.y+t.y)/2+dx/len*arc
    const d='M'+v.x+' '+v.y+' Q'+mx+' '+my+' '+t.x+' '+t.y
    const opacity=bright?.91:attention&&!mini?.28:mini?.46:.48
    edgeEls.push(<g key={i} opacity={opacity}>
      <path d={d} stroke={color} fill="none" strokeWidth={bright?1.7:1.05} strokeDasharray={l.hypothetical?'5 5':l.doc&&knowledge?'3 3':''}/>
      {!mini&&len>35&&<path d="M-3 -2.8 3 0 -3 2.8Z" fill={color} transform={'translate('+[v.x+dx*.64-dy/len*arc*.46,v.y+dy*.64+dx/len*arc*.46].join(' ')+') rotate('+Math.atan2(dy,dx)*180/Math.PI+')'}/>}
      {!mini&&onLink&&<path data-edge={i} d={d} stroke="transparent" strokeWidth={10} fill="none" className="hot"><title>{v.label} → {l.verb} → {t.label}</title></path>}</g>)
    if(bright&&!mini&&labels&&len>69&&labelsForLinks.length<7){
      const text=chars(l.verb,10),width=text.length*11+14
      const placement=[.5,.37,.63,.25,.75].map(f=>{
        const bend=2*f*(1-f)*arc
        return {x:v.x+dx*f-dy/len*bend,y:v.y+dy*f+dx/len*bend}
      }).find(({x,y})=>x>width/2&&x+width/2<w&&y>12&&y<h-12&&!occupied.some(r=>r.x<x+width/2&&r.x+r.w>x-width/2&&r.y<y+11&&r.y+r.h>y-11))
      if(!placement)continue
      const {x,y}=placement
      occupied.push({x:x-width/2-2,y:y-12,w:width+4,h:24})
      labelsForLinks.push(<g key={i} data-edge={i} className="hot" transform={'translate('+x+' '+y+')'}><rect x={-width/2} y={-10} height={19} width={width} fill="#123d40" rx={5}/><text fill={color} textAnchor="middle" y={3.5} fontSize="11">{text}</text></g>)
    }
  }
  const texts:React.ReactElement[]=[]
  const order=(p:typeof points[number])=>(p.id===focus?120:p.id===selected?100:close.has(p.id)?50:0)+(p.kind==='房源'?20:p.kind==='地点'?16:p.kind==='板块'?10:0)
  for(const v of [...points].sort((a,b)=>order(b)-order(a))){
    if(!labels&&v.id!==focus)continue
    if(mini&&texts.length>=7||texts.length>65)continue
    const label=mini?chars(v.label,10):chars(v.label,14)
    const content=label+(!mini&&v.sub?'  '+v.sub:'')
    const width=Array.from(content).reduce((w,ch)=>w+(/[^\x00-\xff]/.test(ch)?(mini?11:12):6.3),0)+15
    const height=mini?19:22
    const options=[[v.x+11,v.y-height/2],[v.x-11-width,v.y-height/2],[v.x-width/2,v.y-height-10],[v.x-width/2,v.y+10],[v.x+7,v.y-height-8],[v.x-7-width,v.y+8]]
    const fit=options.find(([x,y])=>x>=4&&x+width<=w-2&&y>3&&y+height<h-3&&!occupied.some(o=>o.x<x+width&&o.x+o.w>x&&o.y<y+height&&o.y+o.h>y))
    if(!fit&&v.id!==focus&&v.id!==selected)continue
    const [x,y]=fit||[limit(options[0][0],3,w-width-3),limit(options[0][1],3,h-height-3)]
    occupied.push({x,y,w:width,h:height})
    const hot=v.id===focus||v.id===selected
    texts.push(<g key={v.id} className="hot" data-node={v.id} transform={'translate('+x+' '+y+')'}>
      <rect width={width} height={height} rx={5} fill={hot?'#b1f1d6':'#123738'} fillOpacity={hot?1:online?.96:.78}/>
      <text x={width/2} y={height*.5+.4} fontSize={mini?11:12} fill={hot?'#123a35':close.has(v.id)?'#fff':'#d8ebe9'} dominantBaseline="central" fontWeight={hot?700:500} textAnchor="middle">{content}</text></g>)
  }
  const pointer=(e:React.PointerEvent<SVGSVGElement>)=>{
    if(e.button!==0&&e.button!==1)return
    const target=e.target as Element
    const node=target.closest('[data-node]')?.getAttribute('data-node')||null
    const edge=Number(target.closest('[data-edge]')?.getAttribute('data-edge')??-1)
    pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY})
    e.currentTarget.setPointerCapture(e.pointerId)
    if(pointers.current.size===2){
      const [p,q]=Array.from(pointers.current.values())
      pinch.current={length:Math.hypot(p.x-q.x,p.y-q.y),zoom:cam.zoom}
      start.current=null
    }else start.current={x:e.clientX,y:e.clientY,cam,pan:panning||e.shiftKey||e.button===1,item:node,edge,shifted:false}
  }
  const move=(e:React.PointerEvent<SVGSVGElement>)=>{
    if(pointers.current.has(e.pointerId))pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY})
    if(pointers.current.size===2){
      const [p,q]=Array.from(pointers.current.values())
      C({...cam,zoom:limit(pinch.current.zoom*Math.hypot(p.x-q.x,p.y-q.y)/Math.max(1,pinch.current.length),.3,geo?32:5)});G(true);return
    }
    const o=start.current
    if(!o){if(e.pointerType==='mouse')H((e.target as Element).closest('[data-node]')?.getAttribute('data-node')||'');return}
    const dx=e.clientX-o.x,dy=e.clientY-o.y
    if(!o.shifted&&Math.hypot(dx,dy)<4)return
    G(true);o.shifted=true
    C(o.pan?{...o.cam,x:o.cam.x+dx,y:o.cam.y+dy}:{...o.cam,yaw:o.cam.yaw+dx*.009,pitch:limit(o.cam.pitch-dy*.008,geo?.26:axes?.06:-1.48,1.56)})
  }
  const up=(e:React.PointerEvent<SVGSVGElement>)=>{
    pointers.current.delete(e.pointerId)
    const o=start.current
    start.current=null;G(false);H('')
    if(!o||o.shifted||e.type==='pointercancel')return
    if(o.item)onPick(o.item)
    else if(o.edge>=0)onLink?.(scene.links[o.edge])
  }
  return <div className={classes('scene',mini&&'mini',dragging&&'drag',panning&&'pan',fill&&'fill')} ref={el}>
    <svg width="100%" height="100%" viewBox={'0 0 '+w+' '+h} aria-label="可旋转的三维数据视图" tabIndex={0}
      onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();C({...cam,yaw:cam.yaw+(e.key==='ArrowLeft'?-.2:.2)})}if(e.key==='0')reset()}}
      onPointerDown={pointer} onPointerMove={move} onPointerLeave={()=>H('')} onPointerUp={up} onPointerCancel={up}>
      <defs><radialGradient id={'glow'+pid}><stop offset="0" stopColor="#80d9bc" stopOpacity=".17"/><stop offset="1" stopColor="#40b694" stopOpacity="0"/></radialGradient></defs>
      <ellipse cx={w*.45} cy={h*.52} rx={w*.47} ry={h*.56} fill={'url(#glow'+pid+')'}/>
      {online&&geo&&!dragging&&<Tiles geo={geo} project={project} dim={dimensions} error={()=>onMapError?.()}/>}
      {grid}
      {!knowledge&&points.map(v=>{const p=project({...v.pos,y:geo?0:85});return <g key={v.id} pointerEvents="none"><line x1={v.x} y1={v.y} x2={p.x} y2={p.y} stroke={v.color} strokeWidth={v.id===selected?2.5:1.5} opacity=".74"/><ellipse cx={p.x} cy={p.y} rx={6} ry={Math.max(2,sp*6)} fill={v.color} opacity=".62"/></g>})}
      {edgeEls}{labelsForLinks}
      {points.sort((x,y)=>x.z-y.z).map(v=>{
        const active=v.id===selected||v.id===hover
        const r=(v.size||6)*(mini?.77:1)*limit(1+v.z/670,.77,1.34)*(active?1.35:1)
        return <g className="hot" key={v.id} role="button" tabIndex={mini?-1:0} aria-label={v.kind+' '+v.label} data-node={v.id} transform={'translate('+v.x+' '+v.y+')'} onDoubleClick={()=>onDbl?.(v.id)} onKeyDown={e=>{if(e.key==='Enter')onPick(v.id)}}>
          <title>{v.kind} · {v.label}</title>
          <circle r={Math.max(r*2,11)} fill="transparent"/>
          <circle r={r*2.2} fill={v.color} opacity={active?.21:.075}/>
          {active&&<circle r={r*1.8} fill="none" stroke={v.color} opacity=".94"/>}
          <circle r={r} fill={v.color} stroke={active?'#fff':v.color} strokeWidth={active?1.7:1} opacity={attention&&!close.has(v.id)&&!mini?.68:1}/>
          <circle cx={-r*.25} cy={-r*.3} r={r*.38} fill="white" opacity=".57"/>
        </g>})}
      {texts.reverse()}
    </svg>
    {!mini&&<>
      <div className="sceneTools">
        <IconBtn label="放大" icon={Plus} onClick={()=>C({...cam,zoom:Math.min(geo?32:5,zoom*1.25)})}/>
        <IconBtn label="缩小" icon={Minus} onClick={()=>C({...cam,zoom:Math.max(.3,zoom/1.25)})}/>
        <IconBtn label={panning?'切换至旋转':'切换至平移'} className={panning?'active':''} icon={panning?Orbit:Hand} onClick={()=>P(!panning)}/>
        <IconBtn label="复位视角" icon={RotateCcw} onClick={reset}/>
      </div>
      <div className="sceneHint">{panning?'拖动平移':'拖动旋转'} · 滚轮缩放 · Shift 平移</div>
      {geo&&online&&<div className="attribution"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL</a></div>}
    </>}
  </div>
}
