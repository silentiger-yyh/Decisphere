import {materialMeta,normalizeMaterial,changeTag,libraryItems} from './materials.mjs';
// 城市目录只记录地名和当前城市。每个城市的录入与条件单独保存，虚构项目不在目录中。
// 武汉市民政局公布的行政区名单及口径见 README.md。开发区、商圈另填入片区。
export const WUHAN={
  id:'cn-wuhan',name:'武汉市',
  districts:['江岸区','江汉区','硚口区','汉阳区','武昌区','青山区','洪山区',
    '东西湖区','汉南区','蔡甸区','江夏区','黄陂区','新洲区']
};
export const CITY_LIST_KEY='decisphere:city-list:v1';
export const CITY_DEFAULTS={budgetWan:400,commuteMin:45,roomsMin:3};
export const UNSPECIFIED='未定区';
export const cityKey=id=>'decisphere:city:v1:'+id;

export function cityByName(input){
  if(typeof input!=='string')throw new Error('请填写城市名称。');
  const name=input.normalize('NFKC').trim().replace(/[、,]+$/u,'').trim().replace(/\s+/gu,' ');
  const stem=name.replace(/\s+/gu,'').replace(/市$/u,'').toLowerCase();
  if(/^(?:(?:湖北省?)?武汉|wuhan)$/u.test(stem))return WUHAN;
  if(!/^\p{L}[\p{L}\p{M} ·'-]{0,22}\p{L}$/u.test(name)||stem.length<2||stem.endsWith('市'))
    throw new Error('请一次填写一个城市名称，如“长沙市”。');
  if(stem==='澄屿')throw new Error('澄屿市是虚构案例，请从顶部的项目菜单进入。');
  return {id:'custom-'+stem,name,districts:[]};
}

export function cityList(raw=null){
  const cities=new Map([[WUHAN.id,WUHAN]]);
  if(!raw)return {cities,active:WUHAN.id};
  const {names,active}=JSON.parse(raw);
  if(!Array.isArray(names))throw new Error('无法读取城市列表');
  for(const name of names){
    const city=cityByName(name);
    if(!cities.has(city.id))cities.set(city.id,city);
  }
  return {cities,active:cities.has(active)?active:WUHAN.id};
}
export function cityListText({cities,active}){
  return JSON.stringify({names:[...cities.values()].map(c=>c.name),active});
}

export function localDay(now=new Date()){
  return [String(now.getFullYear()),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
}

function noteText(value,max,required=false){
  const text=typeof value==='string'?value.trim():'';
  if(text.length>max||(required&&!text))throw new Error('请核对昵称和材料原句，文字不能为空或超出长度。');
  return text;
}
function inputDay(raw,today){
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw)||!Number.isFinite(Date.parse(raw))||
     new Date(raw).toISOString().slice(0,10)!==raw||raw>today)throw new Error('请填写有效日期，不能晚于今天。');
  return raw;
}
function inputNumber(raw,min,max,label){
  const value=Number(raw);
  if(raw==null||String(raw).trim()===''||!Number.isSafeInteger(value)||value<min||value>max)
    throw new Error(label+'应为 '+min+' 至 '+max+' 的整数。');
  return value;
}

export function cityCriteria(values){
  return {
    budgetWan:inputNumber(values.budgetWan,1,100000,'预算'),
    commuteMin:inputNumber(values.commuteMin,1,480,'通勤时间'),
    roomsMin:inputNumber(values.roomsMin,1,20,'卧室数')
  };
}
export function freshCity(city,today=localDay()){
  const data={cityId:city.id,project:city.name+' · 购房决策',workplaces:[],base:{...CITY_DEFAULTS,weights:[50,30,20]},
    stages:[{date:today,name:'今日'}],houses:[]};
  return {city,data,selected:'',stage:0,record:[],plan:{},inputs:[data.base.budgetWan,data.base.commuteMin,50],
    materials:[],areas:[],customized:false,remember:false};
}
export function areaOptions(s){
  const areas=new Set(s.city.districts);
  for(const house of s.data.houses)if(house.district)areas.add(house.district);
  if(s.data.houses.some(house=>!house.district))areas.add(UNSPECIFIED);
  return [...areas];
}
export function inArea(s,house){
  return !s.areas.length||s.areas.includes(house.district||UNSPECIFIED);
}

// 事件只保存用户输入，不保存推导出的资格和试算结果。重开页面按新的本地日期判断有效期。
export function addCityEntry(s,entry){
  const {cityId,target='',known,fields:f}=entry;
  if(cityId!==s.city.id||cityId!==s.data.cityId)throw new Error('不能向其他城市录入资料。');
  inputDay(known,s.data.stages[0].date);
  const date=inputDay(f.date,known),houses=s.data.houses;
  const old=target?houses.find(x=>x.id===target):null;
  if(target&&!old)throw new Error('请在当前城市中选择候选。');
  const name=noteText(f.name,28,true),district=noteText(f.district,24),area=noteText(f.area,32);
  if(houses.some(x=>x.name===name&&x!==old))throw new Error('本城已有同名候选，请用昵称区分。');
  if(district&&([UNSPECIFIED,'全市'].includes(district)||s.city.districts.length&&!s.city.districts.includes(district)))
    throw new Error('请选择本市的行政区，暂不清楚可以留空。');
  // 旧表单在提交时已要求人工确认。新版 UI 明确提交每份资料的核实状态。
  const meta=materialMeta(f,'verified');
  const quote=noteText(f.quote,400,true),n=s.record.length+1,source=noteText(f.source,40)||'笔记 '+n;
  const row={cityId,id:old?.id||'H'+(houses.length+1),name,district,area,
    unit:[s.city.name,district,area].filter(Boolean).join(' · '),records:[...(old?.records||[])]};
  const records=[];
  const make=(field,kind,value,effective=date,replace=false)=>{
    const record={id:'C'+n+'.'+(records.length+1),field,kind,value,date:effective,known,source,quote,
      ...meta,confirmed:meta.verification==='verified'};
    if(replace){
      const previous=row.records.filter(r=>r.field===field);
      if(previous.some(r=>r.date>effective))throw new Error('更正日期不能早于被取代的材料。');
      record.supersedes=previous.map(r=>r.id);
    }
    records.push(record);
  };
  const present=k=>f[k]!=null&&String(f[k]).trim()!=='';
  if(present('ask'))make('askWan','报价',inputNumber(f.ask,1,100000,'挂牌价'),date,f.replace==='yes');
  if(present('reserve'))make('reserveWan','假设',inputNumber(f.reserve,0,100000,'预留'),date,true);
  if(present('rooms'))make('rooms','记录',inputNumber(f.rooms,0,20,'卧室数'),date,true);
  // 历史通勤没有目的地，不分派给任何家庭成员。移除地点后也保留旧记录及原始简称。
  if(f.routes!==undefined&&!Array.isArray(f.routes))throw new Error('实测路线无效。');
  const usedPlaces=new Set();
  for(const route of [f,...(f.routes||[])]){
    const id=route===f?'':route.workplaceId;
    if(route!==f&&(!validPlaceId(id)||usedPlaces.has(id)))throw new Error('请检查通勤目的地。');
    usedPlaces.add(id);
    for(const i of [1,2]){
      const t=route['t'+i],d=route['day'+i];
      const hasTime=t!=null&&String(t).trim()!=='';
      if(!hasTime&&!d)continue;
      if(!hasTime||!d)throw new Error('每次通勤请同时填入实测日期和分钟数。');
      const tripDay=inputDay(d,known);
      if(i===2&&tripDay===route.day1)throw new Error('同一地点的两次通勤请填写不同的实测日期。');
      make('tripMin','实测',inputNumber(t,1,480,'通勤时间'),tripDay);
      if(id)Object.assign(records.at(-1),{workplaceId:id,placeLabel:noteText(route.label,80)});
    }
  }
  if(!records.length)make('memo','笔记',null);
  row.records.push(...records);
  if(old)houses[houses.indexOf(old)]=row;
  else houses.push(row);
  s.selected=row.id;
  s.record.push({cityId,target,known,fields:{...f,quote,source,...meta}});
  return row;
}
export function cityText(s){
  if(!s.city||s.city.id!==s.data.cityId)throw new Error('仅支持保存当前意向城市。');
  return JSON.stringify({cityId:s.city.id,criteria:cityCriteria(s.data.base),customized:s.customized,
    areas:s.areas,record:s.record,plan:s.plan[0],selected:s.selected,
    materials:s.materials,workplaces:s.data.workplaces});
}
export function restoreCity(city,raw,today=localDay()){
  const s=freshCity(city,today);
  if(!raw)return s;
  const v=JSON.parse(raw);
  if(v.cityId!==city.id||!Array.isArray(v.record)||!Array.isArray(v.areas))throw new Error('城市存档无效。');
  Object.assign(s.data.base,cityCriteria(v.criteria));
  s.inputs=[s.data.base.budgetWan,s.data.base.commuteMin,50];
  s.customized=v.customized===true;
  s.data.workplaces=normalizeWorkplaces(v.workplaces??[]);
  for(const e of v.record)addCityEntry(s,e);
  s.materials=(v.materials??[]).map(m=>normalizeMaterial(m,city.id,today));
  checkNoteLinks(s);
  libraryItems(s); // 包括跨城、重复编号检查
  if(v.plan)s.plan[0]={words:noteText(v.plan.words,450),action:noteText(v.plan.action,16)};
  const options=areaOptions(s);
  s.areas=[...new Set(v.areas.filter(x=>options.includes(x)))];
  if(s.data.houses.some(x=>x.id===v.selected))s.selected=v.selected;
  s.remember=true;
  return s;
}
export function undoCity(s){
  if(!s.record.length)return;
  const prev=freshCity(s.city,s.data.stages[0].date);
  for(const e of s.record.slice(0,-1))addCityEntry(prev,e);
  s.record=prev.record;s.data.houses=prev.data.houses;s.selected=prev.selected;
  // 原编号可能被复用，撤销候选时只解除资料关联，保留原文。
  checkNoteLinks(s);
  const options=areaOptions(s);
  s.areas=s.areas.filter(a=>options.includes(a));
}

function validPlaceId(id){
  return typeof id==='string'&&/^W[a-zA-Z0-9_-]{1,64}$/.test(id);
}
export function normalizeWorkplaces(rows){
  if(!Array.isArray(rows))throw new Error('请检查工作地点列表。');
  const ids=new Set(),labels=new Set();
  return rows.map(row=>{
    if(!validPlaceId(row.id)||ids.has(row.id))throw new Error('工作地点编号无效或重复。');
    if(typeof row.name!=='string'||!row.name.trim()||row.name.trim().length>36)
      throw new Error('请填写工作地点简称，最多 36 个字符。');
    const member=noteText(row.member,20),name=row.name.trim();
    const key=JSON.stringify([member,name]).normalize('NFKC').toLowerCase();
    if(labels.has(key))throw new Error('同一成员的地点重复，请检查成员或地点简称。');
    ids.add(row.id);labels.add(key);
    const weight=inputNumber(row.weight,1,100,'偏好权重');
    const limit=row.limit==null||row.limit===''?null:inputNumber(row.limit,1,480,'单程通勤上限');
    return {id:row.id,member,name,weight,limit};
  });
}
function checkNoteLinks(s){
  const ids=new Set(s.data.houses.map(row=>row.id));
  for(const note of s.materials)if(!ids.has(note.houseId))note.houseId='';
}
export function upsertNote(s,raw){
  const note=normalizeMaterial(raw,s.city.id,s.data.stages[0].date);
  if(note.houseId&&!s.data.houses.some(x=>x.id===note.houseId))throw new Error('请重新选择本城候选。');
  const pos=s.materials.findIndex(item=>item.id===note.id);
  if(pos<0)s.materials.push(note);
  else s.materials[pos]=note;
  return note;
}
// 只修改整份原始资料的元数据。一次录入衍生的所有断言保持相同状态，计算时重判取代关系。
export function setEntryMeta(s,id,raw){
  if(!/^C[1-9]\d*$/.test(id))throw new Error('资料编号无效。');
  const entry=s.record[Number(id.slice(1))-1];
  if(!entry||entry.cityId!==s.city.id)throw new Error('当前城市中没有这条资料。');
  const meta=materialMeta(raw);
  entry.fields={...entry.fields,...meta};
  for(const house of s.data.houses){
    for(const r of house.records){
      if(r.id.startsWith(id+'.'))Object.assign(r,meta,{confirmed:meta.verification==='verified'});
    }
  }
}
export function renameCityTag(s,oldTag,newTag){
  const edits=libraryItems(s).filter(item=>item.tags.includes(oldTag))
    .map(item=>({...item,tags:changeTag(item.tags,oldTag,newTag)}));
  for(const item of edits){
    if(item.kind==='entry')setEntryMeta(s,item.id,item);
    else s.materials.find(m=>m.id===item.id).tags=item.tags;
  }
  return edits.length;
}
// 用户明确标为“附近”的已核实资料可优先展示。标签文字和重复转载都不作为通勤时间。
export function nearbyWeight(item,places){
  if(item.verification!=='verified')return 0;
  return places.reduce((sum,p)=>sum+(item.nearby.includes(p.id)?p.weight:0),0);
}
export function sortLibrary(items,places,byPreference=true){
  return [...items].reverse().sort((a,b)=>
    (byPreference?nearbyWeight(b,places)-nearbyWeight(a,places):0)||b.date.localeCompare(a.date));
}
