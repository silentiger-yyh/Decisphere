// 择境 · 复看规则样本。接收虚构案例或按项目口径手动确认的结构化记录。
// 金额用整数万元方便演示。真实账本需用最小货币单位或 decimal，并区分费用范围。
const kinds={askWan:'报价',reserveWan:'假设',rooms:'记录',tripMin:'实测',ratings:'评价'};
const tags={askWan:'挂牌价',reserveWan:'预留',rooms:'卧室',tripMin:'通勤',ratings:'个人评价'};
function day(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||
    new Date(s).toISOString().slice(0,10)!==s) throw new Error('日期无效');
  return Date.parse(s)/86400000;
}
const integer=(v,min=0)=>Number.isSafeInteger(v)&&v>=min&&v<=1000000;
const validRatings=v=>Array.isArray(v)&&v.length===3&&v.every(n=>integer(n)&&n<=5);

export function validateSetup(p){
  if(!integer(p.budgetWan,1)||!integer(p.commuteMin,1)||!integer(p.roomsMin,1)||
     !Array.isArray(p.weights)||p.weights.length!==3||
     !p.weights.every(n=>integer(n))||p.weights.reduce((x,y)=>x+y,0)!==100){
    throw new Error('请用正整数设置预算、通勤与卧室，三项权重须为非负整数且和为 100');
  }
}
// 地点靠稳定 ID 区分。只有未指定地点时，旧版的无归属实测才参与计算。
function effectiveWorkplaces(data,p){
  const places=data.workplaces??[];
  if(!Array.isArray(places))throw new Error('工作地点列表无效');
  const map=new Map();
  for(const w of places){
    if(typeof w?.id!=='string'||!w.id.trim()||map.has(w.id))throw new Error('工作地点标识缺失或重复');
    if(typeof w.name!=='string'||!w.name.trim()||typeof (w.member??'')!=='string')
      throw new Error('工作地点或家庭成员名称无效');
    if(!integer(w.weight,1)||w.weight>100)throw new Error('地点权重须为 1 至 100 的整数');
    if(w.limit!=null&&(!integer(w.limit,1)||w.limit>480))throw new Error('地点上限须为 1 至 480 的整数');
    const delta=p.commuteMin-data.base.commuteMin;
    const limit=w.limit==null?p.commuteMin:Math.max(1,w.limit+delta);
    map.set(w.id,{id:w.id,member:w.member??'',name:w.name,weight:w.weight,limit});
  }
  return map;
}
function visibleRecords(h,at,known,places){
  const visible=h.records.filter(r=>day(r.date)<=at&&day(r.known??r.date)<=known);
  const valid=visible.filter(r=>!r.copyOf&&r.confirmed!==false&&
    typeof r.quote==='string'&&r.quote.trim()&&typeof r.source==='string'&&r.source.trim()&&
    Object.hasOwn(kinds,r.field)&&kinds[r.field]===r.kind&&
    (r.field!=='tripMin'||(places.size?places.has(r.workplaceId):r.workplaceId==null||r.workplaceId===''))&&
    (r.field==='ratings'?validRatings(r.value):integer(r.value,['askWan','tripMin'].includes(r.field)?1:0)));
  // 仅承认同套同属性、并且生效日不早于原断言的显式取代。
  const retired=new Set();
  for(const r of valid) for(const id of (r.supersedes??[])){
    const old=valid.find(item=>item.id===id);
    if(old&&old.field===r.field&&old.id!==r.id&&old.date<=r.date&&
       (r.field!=='tripMin'||old.workplaceId===r.workplaceId)) retired.add(old.id);
  }
  const expired=new Set();
  const active=valid.filter(r=>{
    const age=at-day(r.date);
    if((r.field==='askWan'&&age>=14)||(r.field==='tripMin'&&age>=30)){
      expired.add(r.id);return false;
    }
    return !retired.has(r.id);
  });
  return {active,visible:visible.map(r=>({...r,usage:
    r.copyOf?'同源':!valid.includes(r)?'未采纳':retired.has(r.id)?'历史':expired.has(r.id)?'过期':'有效记录'}))};
}
function measureCommute(trips){
  const days=new Map();
  for(const x of trips){
    if(!days.has(x.date)||x.value>days.get(x.date).value)days.set(x.date,x);
  }
  const last=[...days.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,2);
  return {minutes:last.length===2?Math.max(...last.map(r=>r.value)):null,basis:last.map(r=>r.id)};
}
function decide(h,p,at,known,places){
  const {active,visible}=visibleRecords(h,at,known,places);
  const unknown=[],fail=[],missingSoft=[],basis={};
  const one=f=>{
    const xs=active.filter(r=>r.field===f);
    basis[f]=xs.map(r=>r.id);
    const target=f==='ratings'?missingSoft:unknown;
    if(!xs.length){
      const expired=visible.some(r=>r.field===f&&r.usage==='过期');
      target.push(tags[f]+(expired?'过期':'待补'));return null;
    }
    if(xs.some(r=>JSON.stringify(r.value)!==JSON.stringify(xs[0].value))){
      target.push(tags[f]+'冲突');return null;
    }
    return xs[0].value;
  };
  const ask=one('askWan'),reserve=one('reserveWan'),rooms=one('rooms'),ratings=one('ratings');
  const total=ask!==null&&reserve!==null?ask+reserve:null;
  if(total!==null&&total>p.budgetWan)fail.push('超预算 '+(total-p.budgetWan)+' 万');
  const trips=active.filter(r=>r.field==='tripMin'),routes=[];
  let commute=null;
  if(!places.size){
    const measure=measureCommute(trips);
    commute=measure.minutes;
    basis.tripMin=measure.basis;
    if(commute===null)unknown.push('近 30 天不足两个通勤日');
    else if(commute>p.commuteMin)fail.push('超通勤 '+(commute-p.commuteMin)+' 分钟');
  }else{
    // 先逐地点核对硬上限，不能把缺测当成零或用其他人的短通勤抵消超限。
    let weighted=0,weights=0;
    for(const w of places.values()){
      const route={...w,...measureCommute(trips.filter(r=>r.workplaceId===w.id))};
      routes.push(route);
      const label=[w.member,w.name].filter(Boolean).join(' · ');
      if(route.minutes===null){
        unknown.push(label+' 近 30 天不足两个通勤日');
        continue;
      }
      if(route.minutes>w.limit)fail.push(label+' 超通勤 '+(route.minutes-w.limit)+' 分钟');
      weighted+=route.minutes*w.weight;
      weights+=w.weight;
    }
    basis.tripMin=routes.flatMap(r=>r.basis);
    if(routes.every(r=>r.minutes!==null))commute=Math.round(weighted*10/weights)/10;
  }
  if(rooms!==null&&rooms<p.roomsMin)fail.push('少 '+(p.roomsMin-rooms)+' 间卧室');
  const state=fail.length?'超限':unknown.length?'待核':'可复看';
  const parts=state==='可复看'&&ratings?ratings.map((v,i)=>v*p.weights[i]/5):null;
  const score=parts?Math.round(parts.reduce((x,y)=>x+y,0)*10)/10:null;
  return {id:h.id,name:h.name,unit:h.unit,visible,basis,ask,reserve,total,rooms,commute,routes,ratings,
    state,fail,unknown,missingSoft,parts,score};
}
export function run(data,options={}){
  const at=day(options.date??data.stages.at(-1).date),known=day(options.known??options.date??data.stages.at(-1).date);
  const p={...data.base,...options.profile};
  validateSetup(p);
  const places=effectiveWorkplaces(data,p);
  const ids=new Set(),evidence=new Set();
  for(const h of data.houses){
    if(h.cityId!==data.cityId)throw new Error('候选不属于当前意向城市');
    if(!h.id||ids.has(h.id))throw new Error('候选标识缺失或重复');
    ids.add(h.id);
    for(const r of h.records){
      if(!r.id||evidence.has(r.id))throw new Error('证据标识缺失或重复');
      evidence.add(r.id);
    }
  }
  const rows=data.houses.map(h=>decide(h,p,at,known,places));
  const eligible=rows.filter(r=>r.state==='可复看');
  if(places.size)eligible.sort((a,b)=>a.commute-b.commute);
  const order=eligible.filter(r=>r.score!==null).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
  const top=order.filter(r=>Math.round((order[0].score-r.score)*10)<=30);
  return {rows,eligible:eligible.map(r=>r.id),order:order.map(r=>r.id),top:top.map(r=>r.id),
    incomplete:eligible.filter(r=>r.score===null).map(r=>r.id),profile:p};
}
export function diff(before,after){
  return after.rows.flatMap(r=>{
    const old=before.rows.find(o=>o.id===r.id);
    const state=row=>row?[row.state,row.total,row.commute,row.routes,row.rooms,row.score,...row.fail,...row.unknown,...row.missingSoft]:[];
    if(JSON.stringify(state(r))===JSON.stringify(state(old)))return [];
    return [{id:r.id,from:old?.state??'新增',to:r.state,oldScore:old?.score??null,score:r.score,
      fromTotal:old?.total??null,toTotal:r.total,reasons:[...r.fail,...r.unknown,...r.missingSoft],basis:r.basis}];
  });
}
