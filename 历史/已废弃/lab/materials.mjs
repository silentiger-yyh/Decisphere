// 一份原文只占一个资料条目。房源录入事件可以生成多个结构化数值，
// 但筛选和标记始终针对同一份资料。核实状态独立于自定义标签。
export const VERIFICATIONS=Object.freeze({
  pending:'未核实',verified:'已核实',disputed:'有争议',refuted:'已证伪'
});

export function normalizeTags(input=[]){
  const unique=new Set();
  for(const text of Array.isArray(input)?input:[input]){
    if(typeof text!=='string')throw new Error('请用文字填写标签。');
    for(const part of text.normalize('NFKC').split(/[,、\r\n\u2028\u2029]+/u)){
      const tag=part.trim().replace(/\s+/gu,' ');
      if(!tag)continue;
      if([...tag].length>32||/\p{Cc}/u.test(tag))throw new Error('标签最多 32 个字符，不能包含控制字符。');
      unique.add(tag);
      if(unique.size>20)throw new Error('每条资料最多可添加 20 个不同标签。');
    }
  }
  return [...unique];
}

function materialSingleTag(input){
  const parts=normalizeTags(input);
  if(parts.length!==1)throw new Error('一次只能修改一个标签。');
  return parts[0];
}

export function changeTag(tags,oldTag,newTag){
  const old=materialSingleTag(oldTag);
  const replacement=typeof newTag==='string'&&!newTag.trim()?'':materialSingleTag(newTag);
  return normalizeTags(normalizeTags(tags).map(tag=>tag===old?replacement:tag));
}

export function materialMeta(fields,fallback='pending'){
  const {tags,verification=fallback,nearby=[]}=fields;
  if(typeof verification!=='string'||!Object.hasOwn(VERIFICATIONS,verification))
    throw new Error('请选择有效的核实状态。');
  const places=nearby===''?[]:Array.isArray(nearby)?nearby:[nearby];
  if(places.some(id=>typeof id!=='string'||!/^W[a-zA-Z0-9_-]{1,64}$/.test(id)))
    throw new Error('请检查关联的工作地点。');
  return {tags:normalizeTags(tags),verification,nearby:[...new Set(places)]};
}

function checkMaterialDate(date){
  return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&
    Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
}

export function normalizeMaterial(item,cityId,today){
  if(!cityId||typeof cityId!=='string'||item?.cityId!==cityId)throw new Error('资料不属于当前城市。');
  const {id,date,source='',houseId='',quote}=item;
  if(typeof id!=='string'||!/^N[a-zA-Z0-9_-]{1,80}$/.test(id))throw new Error('资料编号无效。');
  if(typeof houseId!=='string'||(houseId&&!/^H[1-9]\d*$/.test(houseId)))throw new Error('关联候选编号无效。');
  if(typeof quote!=='string'||!quote.trim()||quote.trim().length>8000)
    throw new Error('请填写资料原文或网址，最多 8000 个字符。');
  if(typeof source!=='string'||source.trim().length>200)throw new Error('资料来源最多 200 个字符。');
  if(!checkMaterialDate(today)||!checkMaterialDate(date)||date>today)
    throw new Error('请填写有效的资料日期，不能晚于今天。');
  return {id,cityId,quote:quote.trim(),source:source.trim(),date,houseId,...materialMeta(item)};
}

export function libraryItems(s){
  const cityId=s.city.id;
  if(!cityId||s.data.cityId!==cityId)throw new Error('资料与当前城市不符。');
  const ids=new Set();
  const notes=(s.materials??[]).map(note=>{
    const {id,quote,source='',date,houseId=''}=note;
    if(note.cityId!==cityId)throw new Error('资料不属于当前城市。');
    if(!id||ids.has(id))throw new Error('资料编号缺失或重复。');
    ids.add(id);
    return {id,cityId,quote,source,date,houseId,...materialMeta(note),kind:'note'};
  });
  let count=0;
  const entries=s.record.map(({cityId:owner,target,fields},i)=>{
    if(owner!==cityId)throw new Error('录入事件不属于当前城市。');
    const id='C'+(i+1),houseId=target||'H'+(++count);
    if(ids.has(id))throw new Error('资料编号重复。');
    // 旧版提交时已要求确认数据。这里只为无状态字段的旧事件保留原口径。
    const source=fields.source?.trim()||'笔记 '+(i+1);
    return {id,cityId,quote:fields.quote,source,date:fields.date,houseId,
      ...materialMeta(fields,'verified'),kind:'entry'};
  });
  return [...notes,...entries];
}

function materialSearchKey(text){
  return text.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
}

export function filterMaterials(items,{tag='',verification='',query='',houseId=''}={}){
  const needle=materialSearchKey(query),exact=tag?materialSingleTag(tag):'';
  return items.filter(item=>
    (!exact||item.tags.includes(exact))&&(!verification||verification===item.verification)&&
    (!houseId||houseId===item.houseId)&&
    (!needle||[item.quote,item.source,...item.tags].some(text=>materialSearchKey(text).includes(needle)))
  );
}
