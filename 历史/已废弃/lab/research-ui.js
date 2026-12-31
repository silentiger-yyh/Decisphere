// 资料库与候选比较共享同一份城市资料。核实针对原始录入，标签只用于组织和检索。
const familyOn=()=>personal()&&s.data.workplaces.length>0;
const placeLabel=p=>[p.member,p.name].filter(Boolean).join(' · ');
const placeTotalWeight=places=>places.reduce((n,p)=>n+p.weight,0);
const weightShare=(weight,total)=>total?Math.round(1000*weight/total)/10:0;
const optionList=(pairs,selected)=>pairs.map(([v,t])=>`<option value="${h(v)}"${v===selected?' selected':''}>${h(t)}</option>`).join('');
const uniqueKey=prefix=>prefix+crypto.randomUUID();
const homeName=id=>s.data.houses.find(x=>x.id===id)?.name||'';
const statusText=state=>`<span class="tag check-${h(state)}">${h(VERIFICATIONS[state])}</span>`;
const tagCounts=items=>{
  const counts=new Map();
  for(const item of items)for(const tag of item.tags)counts.set(tag,(counts.get(tag)||0)+1);
  return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN'));
};
// 同一地点只计一次。优先补查有已核实地点依据的待核候选，不改变资格。
function homeMatches(items,places){
  const idsByHome=new Map();
  for(const item of items){
    if(!item.houseId||item.verification!=='verified')continue;
    if(!idsByHome.has(item.houseId))idsByHome.set(item.houseId,new Set());
    for(const id of item.nearby)idsByHome.get(item.houseId).add(id);
  }
  return new Map([...idsByHome].map(([id,ids])=>[id,places.filter(p=>ids.has(p.id))]));
}
function orderedRows(){
  const byId=new Map(model.rows.map(x=>[x.id,x]));
  const pending=model.rows.filter(x=>x.state==='待核');
  if(familyOn()){
    const weight=x=>placeTotalWeight(homeMatchesById.get(x.id)||[]);
    pending.sort((a,b)=>weight(b)-weight(a));
  }
  return [...model.order,...model.incomplete].map(id=>byId.get(id)).concat(pending,model.rows.filter(x=>x.state==='超限'));
}
let captureOwner=null,editId='',activeItems=[],homeMatchesById=new Map(),landingCount=24;
function metaFields(prefix,item){
  const selected=item.nearby||[],tags=Array.isArray(item.tags)?item.tags.join('，'):item.tags||'';
  const buttons=s.data.workplaces.map(p=>`<label class="near-option">
    <input name="nearby" type="checkbox" value="${h(p.id)}"${selected.includes(p.id)?' checked':''}>
    <span>${h(placeLabel(p))}</span></label>`).join('');
  return `<label class="tagInput">自定义标签
      <input name="tags" id="${prefix}Tags" list="tagChoices" autocomplete="off" value="${h(tags)}" placeholder="如 地铁规划、实地体验，用逗号分隔">
    </label>
    <label>核实状态<select name="verification" id="${prefix}Verification">${optionList(Object.entries(VERIFICATIONS),item.verification||'pending')}</select></label>
    <div class="full tagPreview flex">${tagButtons(tags)}</div>
    ${buttons?`<fieldset class="full near-group"><legend>靠近哪些工作地点？<small> 选填，可多选</small></legend><div class="flex">${buttons}</div></fieldset>`:''}`;
}
function tagButtons(raw){
  let names;
  try{names=normalizeTags(raw);}catch(err){return `<small class="formError">${h(err.message)}</small>`;}
  return names.map((name,i)=>`<button type="button" class="chip" data-remove-label="${i}" aria-label="移除标签 ${h(name)}">#${h(name)} ×</button>`).join('');
}
document.addEventListener('input',e=>{
  if(!e.target.matches('.meta-fields [name=tags]'))return;
  e.target.closest('.meta-fields').querySelector('.tagPreview').innerHTML=tagButtons(e.target.value);
});
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-remove-label]');
  if(!t)return;
  const input=t.closest('.meta-fields').querySelector('[name=tags]');
  input.value=normalizeTags(input.value).filter((_,i)=>i!==Number(t.dataset.removeLabel)).join('，');
  input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
});
function readMeta(form){
  const data=new FormData(form);
  return materialMeta({tags:data.get('tags'),verification:data.get('verification'),nearby:data.getAll('nearby')});
}
function sourceFields(item){
  return `<label>来源（选填）<input name="source" maxlength="200" placeholder="例如业主访谈、网页标题" value="${h(item.source)}"></label>
    <label>资料日期<input name="date" type="date" required max="${localDay()}" value="${h(item.date||localDay())}"></label>
    <label class="full">关联候选（选填）<select name="houseId">${optionList([['','暂不关联'],...s.data.houses.map(x=>[x.id,x.name])],item.houseId)}</select></label>`;
}
function cacheCapture(){
  if(!captureOwner)return;
  const data=new FormData($('capture'));
  captureOwner.draft={...Object.fromEntries(data),nearby:data.getAll('nearby'),expanded:$('moreInfo').open};
}
function fillCapture(){
  const draft=s.draft||{};
  captureOwner=s;
  $('captureQuote').value=draft.quote||'';
  $('captureMeta').innerHTML=metaFields('capture',draft);
  $('captureMore').innerHTML=sourceFields(draft);
  $('moreInfo').open=!!draft.expanded;
  $('captureError').textContent='';
  $('captureMore').querySelector('[name=date]').oninvalid=()=>$('moreInfo').open=true;
}
function currentNote(form,id){
  const data=new FormData(form);
  return {id,cityId:s.city.id,quote:data.get('quote'),date:data.get('date'),houseId:data.get('houseId'),
    source:data.get('source'),...readMeta(form)};
}
function afterLibraryChange(message){
  s.message=message;render();saveCity();
}
$('capture').onsubmit=e=>{
  e.preventDefault();
  try{
    stage().date=localDay();
    const note=upsertNote(s,currentNote($('capture'),uniqueKey('N')));
    s.draft=null;fillCapture();resetQueries();
    afterLibraryChange('资料已收录 · '+VERIFICATIONS[note.verification]);
  }catch(error){$('captureError').textContent=error.message;}
};
function pageTo(next){
  if(!personal())return;
  cacheCapture();s.page=next;s.message='';
  render();
}
$('libraryTab').onclick=()=>pageTo('library');
$('compareTab').onclick=()=>pageTo('compare');
function paintProject(mine){
  const browsing=mine&&s.page!=='compare';
  $('comparison').hidden=browsing;$('library').hidden=!browsing;
  $('save').textContent=browsing?'导出资料':'导出复看单';
  if(!mine){
    captureOwner=null;activeItems=[];
    $('captureQuote').value='';$('captureMeta').replaceChildren();$('captureMore').replaceChildren();
    return;
  }
  if(captureOwner!==s){
    fillCapture();resetQueries();$('libraryOrder').value='priority';
  }else{
    const selected=$('capture').elements.houseId;
    const id=selected.value;
    selected.innerHTML=optionList([['','暂不关联'],...s.data.houses.map(x=>[x.id,x.name])],id);
  }
  activeItems=libraryItems(s);
  homeMatchesById=homeMatches(activeItems,s.data.workplaces);
  $('libraryTotal').textContent=activeItems.length;
  $('placeTotal').textContent=s.data.workplaces.length;
  $('homeTotal').textContent=s.data.houses.length;
  $('libraryTab').setAttribute('aria-pressed',browsing);
  $('compareTab').setAttribute('aria-pressed',!browsing);
  $('tagChoices').innerHTML=tagCounts(activeItems).map(([tag])=>`<option value="${h(tag)}"></option>`).join('');
  if(browsing){
    paintQueries();paintLibrary();paintFamilyCard();paintVerification();
  }
}
function setPicker(id,pairs){
  const picker=$(id);
  picker.innerHTML=optionList(pairs,picker.value);
}
function paintQueries(){
  setPicker('verifyFilter',[['','全部状态'],...Object.entries(VERIFICATIONS)]);
  setPicker('tagFilter',[['','全部标签'],...tagCounts(activeItems).map(([tag,n])=>[tag,`${tag} (${n})`])]);
  setPicker('houseFilter',[['','全部候选'],...s.data.houses.map(x=>[x.id,x.name])]);
  setPicker('placeFilter',[['','全部地点'],...s.data.workplaces.map(x=>[x.id,placeLabel(x)])]);
  $('houseFilter').hidden=!s.data.houses.length;$('placeFilter').hidden=!familyOn();
  $('libraryOrder').hidden=!familyOn();
}
const queryIds=['libraryQuery','tagFilter','verifyFilter','houseFilter','placeFilter'];
function resetQueries(){
  for(const id of queryIds)$(id).value='';
  landingCount=24;
}
function queriedItems(){
  const filtered=filterMaterials(activeItems,{query:$('libraryQuery').value,tag:$('tagFilter').value,
    verification:$('verifyFilter').value,houseId:$('houseFilter').value});
  const place=$('placeFilter').value;
  return sortLibrary(place?filtered.filter(x=>x.nearby.includes(place)):filtered,s.data.workplaces,$('libraryOrder').value==='priority');
}
function paintLibrary(){
  const list=queriedItems(),count=activeItems.length;
  $('found').textContent=list.length+' / '+count+' 条';$('save').disabled=!list.length;
  $('clearQuery').hidden=!queryIds.some(k=>$(k).value);
  $('extraQuery').hidden=!count||(!familyOn()&&!s.data.houses.length&&$('clearQuery').hidden);
  $('moreNotes').hidden=list.length<=landingCount;
  $('libraryList').innerHTML=list.length?list.slice(0,landingCount).map(materialCard).join(''):count?
    '<p class="empty">没有符合当前筛选的资料，试试清空筛选。</p>':
    '<div class="libraryBlank">'+cityDrawing()+'<p>还没有资料。可以从一条网上看到的消息开始。</p></div>';
}
for(const id of [...queryIds,'libraryOrder'])$(id).addEventListener(id==='libraryQuery'?'input':'change',()=>{
  landingCount=24;paintLibrary();
});
$('clearQuery').onclick=()=>{resetQueries();paintLibrary();};
$('moreNotes').onclick=()=>{landingCount+=24;paintLibrary();};
function nearBadges(item){
  const hits=s.data.workplaces.filter(p=>item.nearby.includes(p.id));
  if(!hits.length)return '';
  const weight=nearbyWeight(item,hits);
  return `<div class="proximity">靠近 ${h(hits.map(placeLabel).join('、'))}${weight?' · 关联权重 '+weightShare(weight,placeTotalWeight(s.data.workplaces))+'%':' · 未计入偏好排序'}</div>`;
}
function materialCard(item){
  const title=item.source||(item.kind==='note'?'随手收集':'候选资料');
  const priority=nearbyWeight(item,s.data.workplaces);
  const tags=item.tags.map(name=>`<button class="chip" data-tag="${h(name)}">#${h(name)}</button>`).join('');
  const house=item.houseId?`<button class="chip linked" data-home="${h(item.houseId)}">↗ ${h(homeName(item.houseId))}</button>`:'';
  const body=h(item.quote);
  return `<article class="material${priority?' priority':''}" data-material="${h(item.id)}">
    <div class="flex across">
      <div class="flex m-source">${statusText(item.verification)}<b>${h(title)}</b><small>${h(item.date)}</small></div>
      <button class="quietBtn" data-edit="${h(item.id)}" aria-label="编辑资料 ${h(title)}">编辑</button>
    </div>
    ${item.quote.length>240?`<details class="longNote"><summary>${h(item.quote.slice(0,150))}… 展开原文</summary><p>${body}</p></details>`:`<p>${body}</p>`}
    ${nearBadges(item)}
    ${tags||house?`<div class="flex chips">${tags}${house}</div>`:''}
  </article>`;
}
function paintVerification(){
  const rows=Object.entries(VERIFICATIONS).map(([v,label])=>[v,label,activeItems.filter(item=>item.verification===v).length]);
  $('verifyOverview').innerHTML=`<div class="checkGrid">${rows.map(([v,label,n])=>`<button data-state="${v}" class="count-${v}"><strong>${n}</strong>${label}</button>`).join('')}</div>
    <p class="small">点状态查看相关资料。自定义标签只用于分类，核实状态会影响计算。</p>`;
}
$('verifyOverview').onclick=e=>{
  const b=e.target.closest('[data-state]');if(!b)return;
  resetQueries();$('verifyFilter').value=b.dataset.state;paintLibrary();
  $('archiveTitle').scrollIntoView({block:'nearest'});
};
$('libraryList').onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  const {tag,edit,home}=b.dataset;
  if(tag){$('tagFilter').value=tag;paintLibrary();}
  if(edit)openMaterial(edit);
  if(home){
    const row=s.data.houses.find(x=>x.id===home);
    if(!row)return;
    if(!inArea(s,row))s.areas=[];
    s.selected=home;pageTo('compare');saveCity();
  }
};
function structuredValues(item){
  const house=s.data.houses.find(x=>x.id===item.houseId);
  const rows=house.records.filter(r=>r.id.startsWith(item.id+'.')&&r.field!=='memo');
  if(!rows.length)return '';
  const values=rows.map(r=>{
    const note=r.supersedes?.length?' · 更正 '+r.supersedes.join('、'):'';
    return `<li>${h(r.date)}${h(cityValue(r))}${h(note)}</li>`;
  }).join('');
  return `<div class="verification-list"><b>本次一起核实的数值</b><ul>${values}</ul>
    <p class="small">确认后仍需检查时效和冲突。若只核实了一部分，请分开追加。</p></div>`;
}
function openMaterial(id){
  const item=activeItems.find(m=>m.id===id);
  if(!item)return;
  editId=id;
  const note=item.kind==='note';
  $('editHeading').textContent=note?'编辑资料':'核实候选资料 · '+homeName(item.houseId);
  $('materialError').textContent='';
  $('materialContent').innerHTML=note?
    `<label>原文或网址<textarea name="quote" rows="4" required maxlength="8000">${h(item.quote)}</textarea></label>`:
    `<div class="choice"><small>${h(item.source)} · ${h(item.date)}</small><p>${h(item.quote)}</p></div>`+structuredValues(item);
  $('materialMeta').innerHTML=metaFields('edit',item);
  $('materialMore').innerHTML=note?sourceFields(item):'';
  $('deleteMaterial').hidden=!note;
  $('materialHint').textContent=note?'如关联候选，原文会显示在它的资料里。原文中的数字不会自动用于比较。':
    '核实状态适用于这次录入的全部数值，仅已核实的数值用于计算。更正价格等原始数据请到候选中追加资料。';
  $('editMaterial').showModal();
}
$('cancelMaterial').onclick=()=>$('editMaterial').close();
$('materialForm').onsubmit=e=>{
  e.preventDefault();
  const item=activeItems.find(x=>x.id===editId);
  if(!item)return;
  try{
    stage().date=localDay();
    if(item.kind==='entry')setEntryMeta(s,item.id,readMeta(e.currentTarget));
    else upsertNote(s,currentNote(e.currentTarget,item.id));
    $('editMaterial').close();afterLibraryChange('修改已应用，相关判断已更新。');
  }catch(error){$('materialError').textContent=error.message;}
};
$('deleteMaterial').onclick=()=>{
  if(!confirm('从本城资料库删除这条原文和标签？此操作不能撤销。'))return;
  s.materials=s.materials.filter(note=>note.id!==editId);
  $('editMaterial').close();afterLibraryChange('资料已删除。');
};
function paintLabels(){
  $('labelsError').textContent='';
  $('labelRows').innerHTML=tagCounts(activeItems).map(([name,n])=>
    `<form class="labelRow" data-original="${h(name)}">
       <input aria-label="修改标签 ${h(name)}" value="${h(name)}" required>
       <small>${n} 条</small><button class="sub" type="submit">重命名</button><button class="sub dangerText" type="button">删除</button>
     </form>`).join('')||'<p class="empty">暂无标签。收集或编辑资料时可以填写多个标签。</p>';
}
$('tagsManage').onclick=()=>{paintLabels();$('labelsDialog').showModal();};
$('labelsDone').onclick=()=>$('labelsDialog').close();
function modifyLabels(form,drop){
  const old=form.dataset.original,value=drop?'':form.querySelector('input').value.trim();
  if(!drop&&!value){$('labelsError').textContent='请先填写新的标签名。';return;}
  if(drop&&!confirm('从本城全部资料移除“'+old+'”？原文与核实状态会保留。'))return;
  try{
    const count=renameCityTag(s,old,value);
    if($('tagFilter').value===old)$('tagFilter').value='';
    afterLibraryChange('已更新 '+count+' 条资料的标签。');paintLabels();
  }catch(error){$('labelsError').textContent=error.message;}
}
$('labelRows').onsubmit=e=>{e.preventDefault();modifyLabels(e.target,false);};
$('labelRows').onclick=e=>{
  if(e.target.closest('button[type=button]'))modifyLabels(e.target.closest('form'),true);
};
function paintFamilyCard(){
  const places=s.data.workplaces,total=placeTotalWeight(places);
  $('editPlaces').textContent=places.length?'调整偏好':'＋ 添加工作地点';
  $('familyOverview').innerHTML=!places.length?
    `<div class="familyLead"><h3>一家人，通勤怎么取舍？</h3><p>分别填写工作地点和重要程度。收集资料时可以标记它靠近哪些地点。</p></div>
    <p class="small">例如两处权重设为 7 和 3，靠近前者的已核实资料会优先展示。</p>`:
    `<div class="locations">${[...places].sort((a,b)=>b.weight-a.weight).map(p=>{
      const share=weightShare(p.weight,total);
      return `<div class="place-stat">
        <div class="flex across"><b>${h(placeLabel(p))}</b><strong>${share}%</strong></div>
        <div class="meter"><i style="width:${share}%"></i></div>
        <small>单程 ≤ ${p.limit??base().commuteMin} 分钟 · ${activeItems.filter(x=>x.nearby.includes(p.id)&&x.verification==='verified').length} 条已核实的附近资料</small></div>`;
    }).join('')}</div>
    <p class="small">按你标记的附近地点合计权重，优先展示已核实的相关资料。比较候选时，每处通勤都要达标。</p>`;
}
function addPlaceRow(p={}){
  const row=document.createElement('div');
  row.className='placeEdit';row.dataset.id=p.id||uniqueKey('W');
  row.innerHTML=`<div class="flex across"><b class="placeIndex"></b><button class="quietBtn dangerText" type="button" data-delete-place>移除</button></div>
   <div class="placeFields">
    <label>成员（选填）<input name="member" value="${h(p.member)}" maxlength="20" placeholder="如 伴侣"></label>
    <label>工作地点简称<input name="name" value="${h(p.name)}" maxlength="36" required placeholder="如 光谷广场"></label>
    <label>权重 1–100<input name="weight" type="number" min="1" max="100" value="${p.weight??50}" inputmode="numeric" required></label>
    <label>单程上限（分）<input name="limit" type="number" min="1" max="480" value="${p.limit??''}" inputmode="numeric" placeholder="默认 ${base().commuteMin}"></label>
   </div>`;
  $('placeRows').append(row);
  return row;
}
function collectPlaces(){
  return Array.from($('placeRows').children,row=>{
    const fields=Object.fromEntries([...row.querySelectorAll('input')].map(el=>[el.name,el.value.trim()]));
    return {id:row.dataset.id,...fields};
  });
}
function previewWeights(){
  const rows=collectPlaces(),total=rows.reduce((sum,row)=>sum+Number(row.weight),0);
  Array.from($('placeRows').children).forEach((el,i)=>{
    el.querySelector('.placeIndex').textContent='地点 '+(i+1)+' · 占比 '+weightShare(Number(rows[i].weight),total)+'%';
  });
  const out=$('placePreview');
  out.textContent='所有地点都要在各自上限内。通过后，按实测时间的加权平均值从短到长比较。';
  if(!rows.length){out.textContent='保存后使用原来的单程通勤规则，已移除地点的数据不再参与计算。';return;}
  let places;
  try{places=normalizeWorkplaces(rows);}catch{return;}
  const visible={...s.data,workplaces:places,houses:s.data.houses.filter(x=>inArea(s,x))};
  const result=run(visible,{date:localDay()});
  const best=sortLibrary(activeItems,places).find(x=>nearbyWeight(x,places)>0);
  const hint=best?'优先资料 · '+best.quote.slice(0,54)+(best.quote.length>54?'…':''):'';
  const rank=result.eligible.map(id=>result.rows.find(x=>x.id===id)).map(x=>x.name+' '+x.commute+' 分').join(' → ');
  const caption=visible.houses.length?'原条件下的复看顺序 · '+(rank||'没有全部达标的候选'):'';
  if(caption||hint)out.textContent=[hint,caption].filter(Boolean).join('\n');
}
function editWorkplaces(){
  $('placesError').textContent='';
  $('placeRows').replaceChildren();
  const places=s.data.workplaces;
  for(const p of places)addPlaceRow(p);
  if(!places.length)addPlaceRow();
  $('defaultLimit').textContent='本城默认单程上限 '+base().commuteMin+' 分钟';
  previewWeights();$('placesDialog').showModal();
  if(!places.length)$('placeRows').querySelector('input[name=name]').focus();
}
$('editPlaces').onclick=$('familyTab').onclick=editWorkplaces;
$('placesCancel').onclick=()=>$('placesDialog').close();
$('addPlace').onclick=()=>{const row=addPlaceRow();previewWeights();row.querySelector('input[name=name]').focus();};
$('placeRows').onclick=e=>{
  const b=e.target.closest('[data-delete-place]');
  if(b){b.closest('.placeEdit').remove();previewWeights();}
};
$('placeRows').oninput=previewWeights;
$('placesForm').onsubmit=e=>{
  e.preventDefault();
  try{
    const next=normalizeWorkplaces(collectPlaces());
    const removed=s.data.workplaces.filter(p=>!next.some(n=>n.id===p.id));
    if(removed.length&&!confirm('将移除 '+removed.map(placeLabel).join('、')+'。历史实测仍保留，相关的附近标记不再用于排序。'))return;
    cacheCapture();
    s.data.workplaces=next;fillCapture();$('placesDialog').close();
    afterLibraryChange('已更新家庭通勤偏好。'+(next.length?'未指定目的地的旧通勤记录不参与家庭计算。':''));
  }catch(error){$('placesError').textContent=error.message;}
};
function tripFields(today){
  return s.data.workplaces.map((p,index)=>{
    const keys=[1,2].map(i=>`<label>实测日期 ${i}<input type="date" name="route${index}day${i}" max="${today}"></label>
      <label>通勤 ${i}（分）<input type="number" name="route${index}t${i}" min="1" max="480" inputmode="numeric"></label>`).join('');
    return `<fieldset class="routeInput" data-workplace="${h(p.id)}"><legend>${h(placeLabel(p))} · 上限 ${p.limit??base().commuteMin} 分钟</legend><div class="fields">${keys}</div></fieldset>`;
  }).join('');
}
function readTrips(form){
  return s.data.workplaces.map((p,index)=>{
    const route={workplaceId:p.id,label:placeLabel(p)};
    for(const key of ['day1','day2','t1','t2'])route[key]=form.elements['route'+index+key].value;
    return route;
  }).filter(r=>r.t1||r.t2||r.day1||r.day2);
}
function routeBreakdown(x){
  const total=placeTotalWeight(x.routes);
  const rows=x.routes.map(r=>{
    const obs=r.basis.map(id=>x.visible.find(record=>record.id===id)?.value).filter(Number.isFinite);
    const measured=obs.length===2?obs.join(' / ')+' → '+r.minutes+' 分钟':obs.length?'已测 '+obs[0]+' 分钟，还差 1 天':'缺少 2 天实测';
    return `<div class="routeLine">
       <div class="flex across"><b>${h(placeLabel(r))}</b><span>${weightShare(r.weight,total)}%</span></div>
       <small class="${r.minutes!==null&&r.minutes>r.limit?'formError':''}">${measured} · 上限 ${r.limit} 分钟</small>
     </div>`;
  }).join('');
  const math=x.commute===null?'每处需近 30 天两个不同工作日的已核实记录。':
    '('+x.routes.map(r=>r.minutes+' × '+r.weight).join(' + ')+') ÷ '+total+' ≈ '+x.commute+' 分钟';
  return `<div class="line">家庭加权通勤<b>${pretty(x.commute,' 分钟')}</b></div><div class="reasonblock">${rows}<small>${h(math)}</small></div>`;
}
function entryBadge(record){
  const id=record.id.split('.')[0];
  return `<div class="flex chips">${statusText(record.verification)}
    ${record.tags.map(tag=>`<span class="chip">#${h(tag)}</span>`).join('')}
    <button class="quietBtn" data-edit="${h(id)}">修改标签与核实状态</button></div>`;
}
function homeProximity(id){
  if(!familyOn())return '';
  const hits=homeMatchesById.get(id)||[];
  return hits.length?`<span class="reason nearLabel">邻近 ${h(hits.map(p=>p.name).join('、'))} · 权重 ${weightShare(placeTotalWeight(hits),placeTotalWeight(s.data.workplaces))}%</span>`:'';
}
function relatedBlock(x){
  const matches=activeItems.filter(m=>m.houseId===x.id);
  const notes=matches.filter(m=>m.kind==='note');
  const pending=matches.filter(m=>m.kind==='entry'&&m.verification!=='verified').length;
  return `${pending?`<p class="small formError">${pending} 份候选资料未经核实或存在争议，数值未参与判断。</p>`:''}
    <button class="quietBtn" data-library="${h(x.id)}">查看关联资料 ${matches.length} 条 →</button>
    ${notes.length?`<details><summary>关联原文与笔记 · ${notes.length} 条</summary>${notes.map(item=>`<div class="evidence">
    <div class="flex">${statusText(item.verification)}<small>${h(item.date)} · ${h(item.source||'随手收集')}</small></div>
    <p>${h(item.quote)}</p>${nearBadges(item)}<button class="quietBtn" data-edit="${h(item.id)}">编辑资料</button></div>`).join('')}</details>`:''}`;
}
$('info').addEventListener('click',e=>{
  if(!personal())return;
  const b=e.target.closest('[data-edit],[data-library]');if(!b)return;
  if(b.dataset.edit)openMaterial(b.dataset.edit);
  if(b.dataset.library){
    resetQueries();pageTo('library');$('houseFilter').value=b.dataset.library;paintLibrary();
    $('archiveTitle').scrollIntoView({block:'start'});
  }
});
function exportLibrary(){
  const items=queriedItems();
  if(!items.length)return;
  const lines=[s.city.name+' · 购房资料 · '+localDay(),`当前筛选 ${items.length} / ${activeItems.length} 条。核实状态与地点关联由用户标记。`,''];
  for(const item of items){
    const near=s.data.workplaces.filter(p=>item.nearby.includes(p.id)).map(placeLabel);
    lines.push([item.date,item.source||'随手收集',VERIFICATIONS[item.verification],homeName(item.houseId)].filter(Boolean).join(' · '));
    if(item.tags.length)lines.push('标签 · '+item.tags.join('、'));
    if(near.length)lines.push('附近地点 · '+near.join('、'));
    lines.push(item.quote,'');
  }
  const file=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=file;a.download='择境-'+s.city.name+'资料-'+localDay()+'.txt';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(file),1200);
}
