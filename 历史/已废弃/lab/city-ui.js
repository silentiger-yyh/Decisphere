// 与 workbench.tpl 在同一离线页面运行。虚构项目不读写城市存档。
const openCities=new Map();
let directory,cityStorage=null,listWarning='';
const cityInputs={cityBudget:'budgetWan',cityCommute:'commuteMin',cityRooms:'roomsMin'};
function initCities(){
  try{
    cityStorage=window.localStorage;
    directory=cityList(cityStorage.getItem(CITY_LIST_KEY));
  }catch{
    directory=cityList();cityStorage=null;
    listWarning='无法访问原有城市列表。当前仅在本页使用，刷新后会清空。';
  }
  switchMode('city');
}
function saveDirectory(){
  if(!cityStorage)return;
  try{
    cityStorage.setItem(CITY_LIST_KEY,cityListText(directory));
    listWarning='';
  }catch{
    listWarning='城市列表无法写入本机，新选择仅在本页有效。';
  }
}
function saveCity(){
  if(!personal()||!s.remember||s.readError||!cityStorage)return;
  try{
    cityStorage.setItem(cityKey(s.city.id),cityText(s));
    s.writeError='';
  }catch{
    s.writeError='本城最新改动未能保存。请导出复看单，清理浏览器空间后再试。';
  }
  paintStorage();
}
function paintStorage(){
  const stored=s.remember&&!s.writeError;
  $('remember').checked=s.remember;
  $('remember').disabled=!cityStorage||!!s.readError;
  $('storeState').textContent=s.writeError?'请检查保存状态':stored?'已保存':'未保存，刷新清空';
  $('notesHint').textContent=(stored?'本城资料和地点明文保存在当前浏览器，取消勾选会删除本地副本。':'未保存的改动只在本页保留，刷新或关闭会丢失。')+'复看单仅导出当前筛选结果和本城笔记。';
  $('cityNotice').classList.toggle('warning',!!(listWarning||s.readError||s.writeError));
  $('cityNotice').textContent=[listWarning,s.readError,s.writeError,s.message].filter(Boolean).join(' ');
}
function citySession(id){
  if(openCities.has(id))return openCities.get(id);
  const city=directory.cities.get(id);
  let current;
  try{
    current=restoreCity(city,cityStorage?.getItem(cityKey(id)));
  }catch{
    current=freshCity(city);
    current.readError='本城旧存档读取失败，已保留原件。当前为临时清单，刷新前请导出。';
  }
  openCities.set(id,current);
  return current;
}
function switchMode(mode,id=directory.active){
  if(s)keepPlan();
  if(personal())cacheCapture();
  if(mode==='city'){
    if(!directory.cities.has(id))id=WUHAN.id;
    directory.active=id;
    s=citySession(id);
    $('citySelect').replaceChildren(...[...directory.cities.values()].map(city=>new Option(city.name,city.id)));
    $('citySelect').add(new Option('＋ 添加其他城市…','add'));
    $('citySelect').value=id;
    saveDirectory();
  }else s=work[mode];
  $('mode').value=mode;
  resetForm();
}
$('citySelect').onchange=()=>{
  if($('citySelect').value==='add'){
    $('citySelect').value=directory.active;$('addCity').click();
  }else switchMode('city',$('citySelect').value);
};
$('remember').onchange=()=>{
  if(!personal()||!cityStorage)return;
  if($('remember').checked){
    s.remember=true;saveCity();return;
  }
  try{
    cityStorage.removeItem(cityKey(s.city.id));s.remember=false;s.writeError='';
  }catch{
    s.writeError='本地副本删除失败，请检查浏览器的存储权限。';
  }
  paintStorage();
};
function renderCityItems(){
  $('cityItems').innerHTML=[...directory.cities.values()].map(city=>
    '<div class="city-item flex across"><button class="sub city-name" type="button" data-pick="'+h(city.id)+'">'+h(city.name)+(city.id===directory.active?' · 当前':'')+'</button>'+
    (city.id===WUHAN.id?'<small>内置</small>':'<button class="sub remove-city" data-remove="'+h(city.id)+'" type="button" aria-label="移除'+h(city.name)+'">移除</button>')+'</div>').join('');
}
$('addCity').onclick=()=>{
  $('cityError').textContent='';$('cityName').value='';
  renderCityItems();$('cityDialog').showModal();$('cityName').focus();
};
$('closeCity').onclick=()=>$('cityDialog').close();
$('newCity').onsubmit=e=>{
  e.preventDefault();
  try{
    const city=cityByName($('cityName').value);
    if(!directory.cities.has(city.id))directory.cities.set(city.id,city);
    $('cityDialog').close();switchMode('city',city.id);
  }catch(error){$('cityError').textContent=error.message;}
};
$('cityItems').onclick=e=>{
  const button=e.target.closest('button');
  if(!button)return;
  const {pick,remove}=button.dataset;
  if(pick){$('cityDialog').close();switchMode('city',pick);return;}
  if(!directory.cities.has(remove)||remove===WUHAN.id)return;
  const name=directory.cities.get(remove).name;
  if(!confirm('移除'+name+'？本页和本机保存的该城条件、候选与笔记将一起删除，无法撤销。'))return;
  try{cityStorage?.removeItem(cityKey(remove));}
  catch{$('cityError').textContent='无法删除本机副本，已取消移除。';return;}
  if(s.city.id===remove)s.remember=false;
  openCities.delete(remove);directory.cities.delete(remove);
  switchMode('city',s.city.id===remove?WUHAN.id:directory.active);
  renderCityItems();
};
function resetCityFields(){
  for(const [id,key] of Object.entries(cityInputs))$(id).value=base()[key];
}
function updateCriteria(){
  if(!personal())return;
  if(Object.keys(cityInputs).some(id=>!$(id).validity.valid)){
    s.message='请填完三项有效条件。当前仍按上次有效的条件计算。';paintStorage();return;
  }
  const values=Object.fromEntries(Object.entries(cityInputs).map(([id,key])=>[key,$(id).value]));
  Object.assign(base(),cityCriteria(values));
  s.customized=true;s.message='';
  s.inputs=[base().budgetWan,base().commuteMin,50];
  render();saveCity();
}
for(const id of Object.keys(cityInputs)){
  $(id).oninput=updateCriteria;
  $(id).onblur=()=>{
    if(!$(id).validity.valid){
      $(id).value=base()[cityInputs[id]];
      s.message='条件超出范围或未填，已恢复上一次有效值。';paintStorage();
    }
  };
}
function paintAreas(){
  const options=areaOptions(s);
  $('areaRow').hidden=!options.length;
  const labels=['',...options];
  const same=Array.from($('areas').children).every((el,i)=>el.dataset.area===labels[i]);
  if(!same||$('areas').children.length!==labels.length){
    $('areas').innerHTML=labels.map(a=>'<button data-area="'+h(a)+'">'+h(a||'全市')+'</button>').join('');
  }
  for(const button of $('areas').children){
    const a=button.dataset.area;
    button.setAttribute('aria-pressed',a?s.areas.includes(a):!s.areas.length);
  }
}
function selectArea(a){
  if(!a)s.areas=[];
  else s.areas=s.areas.includes(a)?s.areas.filter(x=>x!==a):[...s.areas,a];
  s.message='';render();saveCity();
}
$('areas').onclick=e=>{
  const btn=e.target.closest('button[data-area]');
  if(btn)selectArea(btn.dataset.area);
};
function paintCity(modified){
  const city=s.city.name,n=s.data.houses.length,count=model.rows.length,p=model.profile;
  $('kicker').textContent='离线模式  /  '+stage().date;
  $('cityTitle').textContent=city+'购房决策';
  $('subtitle').textContent=s.page==='compare'?'按本城条件比较候选，查看每条判断的来源。':'把网上搜集的资料和实地感受放在一起，保留来源与核实进度。';
  $('cityUndo').disabled=!s.record.length;
  $('cityTools').classList.toggle('city-tools-wide',!!s.record.length);
  $('criteriaHint').textContent=s.customized?'仅用于'+city:'初始值为示例，可直接修改';
  $('defaultText').textContent=modified?
     '正在试算 · '+p.budgetWan+' 万以内、'+(familyOn()?'各地点上限 +'+(p.commuteMin-base().commuteMin):'通勤不超过 '+p.commuteMin)+' 分钟、至少 '+p.roomsMin+' 卧':
    '当前范围 · '+city+' · '+(s.areas.join('、')||'全市');
  $('boost').textContent='试算 +20 万';$('longer').textContent='试算 +15 分钟';
  $('volume').textContent=count?'可复看 '+model.eligible.length+' / '+count+' 套'+(count<n?' · 全市 '+n+' 套':''):n?'当前范围 0 套 · 全市 '+n+' 套':'我的候选';
  if(!count){
    $('lead').textContent=n?'所选区域暂时没有候选':'记下第一套想去看的房子';
    $('delta').textContent=n?'其他区域仍有 '+n+' 套，清除筛选即可查看。':'填一个昵称，贴一条看房笔记。价格、卧室和通勤都可以以后再补。';
  }else{
    const names=model.eligible;
    $('lead').textContent=!names.length?'当前还没有符合全部条件的候选':
      names.length>3?names.length+' 套符合复看条件':'可安排复看 · '+who(names);
    if(!modified){
      const pending=model.rows.filter(x=>x.state==='待核').length;
      $('delta').textContent='当前范围有 '+pending+' 套待核、'+(count-pending-model.eligible.length)+' 套超限。选一套查看依据或补充资料。';
    }
  }
  $('method').textContent='含预留总额 = 挂牌价 + 自定预留。缺少依据时标记待核，未接入'+city+'的实时房源。';
  $('cityCommuteLabel').textContent=familyOn()?'默认上限':'通勤上限';
  $('limitsSummary').hidden=!familyOn();
  if(familyOn()){
    $('method').textContent='可复看候选按加权通勤从短到长排列。待核候选按已核实的附近地点权重排序，优先补查。';
    const delta=p.commuteMin-base().commuteMin;
    $('limitsSummary').textContent='各地单程上限 · '+s.data.workplaces.map(w=>placeLabel(w)+' '+((w.limit??base().commuteMin)+delta)+' 分钟').join('，');
  }
  paintAreas();paintStorage();
}
function cityValue(r){
  const label={askWan:'挂牌',reserveWan:'预留',rooms:'卧室',tripMin:'通勤'};
  if(!Object.hasOwn(label,r.field))return '';
  const destination=r.field==='tripMin'?(r.workplaceId?(r.placeLabel||'原工作地点')+' · ':familyOn()?'未分配 · ':''):'';
  return ' · '+destination+label[r.field]+' '+r.value+({askWan:' 万',reserveWan:' 万',rooms:' 间',tripMin:' 分钟'})[r.field];
}
function paintCityHelp(out){
  out.innerHTML='<div class="intro-how"><h2>怎么判断能否复看？</h2>'+
    [['先核对预算','用挂牌加预留对比预算。报价冲突时，先查清哪条有效。'],
    ['再看居住条件','核对卧室数，记录近 30 天两个不同工作日的通勤，取较慢的一次。'],
    ['按证据决定下一步','条件全满足才列为可复看。依据不足可以追加材料，确定超限会列明原因。']]
    .map(([title,desc],i)=>'<div class="step"><span>'+(i+1)+'</span><div><b>'+title+'</b><p class="small">'+desc+'</p></div></div>').join('')+
    '<button class="sub" id="showCase">查看澄屿市虚构案例 →</button></div>';
  $('showCase').onclick=()=>switchMode('demo');
}
function cityEmpty(){
  if(s.data.houses.length)return '<div class="empty"><button id="allAreas">查看全市 '+s.data.houses.length+' 套候选</button></div>';
  return cityDrawing();
}
function cityDrawing(){
  // 纯装饰性城市线稿，不代表实际地图或任何楼盘的位置。
  const skyline='<path d="M0 133V99H27V70H51V88H74V58L97 47V97H119V62H134V35H149V75H174V68H182V60H198V88H215V50H240V95H265V71H286V94H315V80H342V52H362V93H392V85H429V58H452V90H498V68H527V94H560V78H577V44H596V90H621V61H648V78H680V133Z" fill="#e2efea"/>';
  const tower='<g transform="translate(132 8)" stroke-linejoin="round" stroke="#408275" stroke-width="1.65" fill="#f5faf6">'+
    '<path fill="#d0e8df" d="M-30 103V74H-24V50H-17V29H17V50H24V74H30V103Z"/>'+
    '<path d="M-19 46V33H19V46M-22 64V51H22V64M-26 82V69H26V82M-29 103V87H29V103" fill="#fbf5e9"/>'+
    '<path d="M-25 30Q-11 33 0 13Q11 33 25 30L17 36H-17Z M-32 47Q-19 50-12 40H12Q19 50 32 47L22 54H-22Z M-36 65Q-25 67-15 58H15Q25 67 36 65L26 72H-26Z M-41 82Q-29 84-20 76H20Q29 84 41 82L29 89H-29Z" fill="#599687"/>'+
    '<path d="M0 4V16M-24 90V102M-14 90V102M-5 90V102M5 90V102M14 90V102M24 90V102M-21 72V79M21 72V79M-17 54V60M17 54V60M-14 36V42M14 36V42M-35 103H35L42 110H-42Z"/><circle cy="9" r="2" fill="#da9a64"/></g>';
  return '<div class="city-hero"><svg viewBox="0 0 680 168" fill="none" aria-hidden="true">'+
    '<circle cx="488" cy="51" r="30" fill="#f7d3ae"/><path d="M269 35H345M303 28H358M42 24H80M567 23H630" stroke="#d6e8e2" stroke-width="2" stroke-linecap="round"/>'+
    skyline+'<g fill="#c4dfd7"><path d="M0 133V110H58V88H84V100H122V109H159V92H189V103H255V133ZM289 132V106H320V86H331V107H360V95H424V107H459V80H474V107H533V97H604V82H613V105H659V91H680V133Z"/></g>'+
    (s.city.id===WUHAN.id?tower:'')+
    '<path d="M0 113Q25 93 55 104Q104 115 158 113Q212 110 245 133H0Z" fill="#8fbfac"/>'+
    '<g stroke="#538e82" stroke-width="2" stroke-linejoin="round"><path d="M186 120H680M196 106H680M222 106l16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14 16 14 16-14"/>'+
    '<path d="M276 121H295L292 135H279ZM442 121H461L458 135H445ZM601 121H620L617 135H604Z" fill="#b2d5ca"/></g>'+
    '<path d="M0 134H680M54 145H186M127 151H240M330 142H387M420 150H540M493 156H573M628 143H664" stroke="#9dc7bb" stroke-width="2" stroke-linecap="round"/>'+
    '<path d="M355 45q7-2 9 4q3-6 10-7M383 33q7-2 9 4q3-6 10-7" stroke="#50877c" stroke-width="1.6" stroke-linecap="round"/></svg></div>';
}
$('list').addEventListener('click',event=>{
  if(personal()&&event.target.closest('#allAreas'))selectArea('');
});
function cityEditor(kind){
  if(!personal())return;
  const item=kind==='append'?s.data.houses.find(x=>x.id===s.selected):null;
  if(kind==='append'&&!item)return;
  const district=item?.district??(s.areas.length===1&&s.areas[0]!==UNSPECIFIED?s.areas[0]:'');
  const areas=s.city.districts;
  const today=localDay();
  const number=(key,label,min,max)=>'<label>'+label+'<input type="number" name="'+key+'" min="'+min+'" max="'+max+'" step="1" inputmode="numeric"></label>';
  const trip=i=>'<label>实测日期 '+i+'<input type="date" name="day'+i+'" max="'+today+'"></label>'+number('t'+i,'门到门通勤 '+i+'（分）',1,480);
  editorType=kind;
  $('editor').classList.add('city-editor');
  $('eheading').textContent=s.city.name+' · '+(item?'追加资料':'新增候选');
  $('err').textContent='';
  $('fields').innerHTML='<label>候选昵称 *<input name="name" maxlength="28" value="'+h(item?.name)+'" placeholder="用简称区分房源" required></label>'+
    '<label>行政区'+(areas.length?'<select name="district"><option value="">暂未确定</option>'+areas.map(a=>'<option'+(a===district?' selected':'')+'>'+h(a)+'</option>').join('')+'</select>':
    '<input name="district" maxlength="24" value="'+h(district)+'" placeholder="可留空">')+'</label>'+
    '<label>片区或商圈<input name="area" maxlength="32" value="'+h(item?.area)+'" placeholder="可填开发区、板块等"></label>'+
    '<label>资料来源<input name="source" maxlength="40" placeholder="如实地笔记，留空自动编号"></label>'+
    '<label class="full">材料原句或看房笔记 *<textarea name="quote" rows="2" maxlength="400" placeholder="记下原句或亲身感受，避免姓名、门牌和联系方式" required></textarea></label>'+
    '<div class="full meta-fields" id="entryMeta">'+metaFields('entry',{})+'</div>'+
    '<div class="full triple">'+number('ask','挂牌（万）',1,100000)+number('reserve','预留（万）',0,100000)+number('rooms','卧室（间）',0,20)+'</div>'+
    '<label>挂牌或记录日期<input name="date" type="date" max="'+today+'" value="'+today+'" required></label>'+
    (item?'<label class="checkline"><input type="checkbox" name="replace" value="yes">确认新挂牌取代旧价</label>':'')+
    '<details class="full" id="routeDetails"><summary>补充通勤实测（选填）</summary>'+
    (familyOn()?tripFields(today):'<div class="fields">'+trip(1)+trip(2)+'</div>')+
    '<small>每处取近 30 天两个不同工作日的较慢值。可分次补录。</small></details>';
  $('formnote').textContent='只有标为“已核实”的数值才参与比较。'+(item?'留空沿用旧值，填写预留和卧室表示更正。':'星号为必填，未知金额请留空。');
  $('fields').querySelectorAll('input').forEach(el=>el.oninvalid=()=>{if(el.closest('details'))el.closest('details').open=true;});
  $('editor').showModal();
  $('entry').elements[item?'quote':'name'].focus();
}
function commitCity(fields){
  const today=localDay();
  stage().date=today;
  let row;
  try{
    Object.assign(fields,readMeta($('entry')));
    if(familyOn()){
      fields.routes=readTrips($('entry'));
      for(const key of Object.keys(fields))if(/^route\d+(day|t)[12]$/.test(key))delete fields[key];
    }
    if(fields.replace&&!fields.ask)throw new Error('确认取代旧价时请填入新的挂牌价。');
    row=addCityEntry(s,{cityId:s.city.id,target:editorType==='append'?s.selected:'',known:today,fields});
  }catch(error){$('err').textContent=error.message;return;}
  s.message=fields.verification==='verified'?'':'这条资料已保存。标为“已核实”后，数值才会用于比较。';
  if(!inArea(s,row)){
    s.areas.push(row.district||UNSPECIFIED);
    s.message='已将“'+(row.district||UNSPECIFIED)+'”加入当前筛选，方便查看刚录入的候选。';
  }
  const valid=areaOptions(s);
  s.areas=s.areas.filter(a=>valid.includes(a));
  $('editor').close();render();saveCity();
}
$('cityUndo').onclick=()=>{
  if(!personal())return;
  if(!s.record.length)return;
  const last=s.record.at(-1).fields.name;
  if(!confirm('撤销本城最后一次候选录入“'+last+'”？该次录入的资料和标签也会一并移除，独立资料仍会保留。'))return;
  undoCity(s);s.message='';render();saveCity();
};
$('cityAdd').onclick=()=>cityEditor('new');
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&personal()&&stage().date!==localDay())render();
});

