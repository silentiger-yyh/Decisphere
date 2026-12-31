import test from 'node:test';
import a from 'node:assert/strict';
import {
  WUHAN,cityByName,freshCity,addCityEntry,normalizeWorkplaces,upsertNote,setEntryMeta,
  renameCityTag,nearbyWeight,sortLibrary,cityText,restoreCity,undoCity
} from './cities.mjs';
import {libraryItems,filterMaterials} from './materials.mjs';
import {run} from './engine.mjs';

// 用固定日期和虚构地点，直接通过项目 API 录入、更新、存档和重新计算。
const today='2026-12-21';
const project=(city=WUHAN)=>{
  const s=freshCity(city,today);
  s.data.workplaces=normalizeWorkplaces([
    {id:'WE',member:'甲',name:'东区',weight:'3',limit:''},
    {id:'WW',member:'乙',name:'西区',weight:'1',limit:'50'}
  ]);
  return s;
};
const trip=(workplaceId,label,t)=>({
  workplaceId,label,t1:t-1,day1:'2026-12-17',t2:t,day2:'2026-12-18'
});
const facts=(east=20,west=40)=>({
  ask:200,reserve:10,rooms:3,routes:[trip('WE','甲 · 东区',east),trip('WW','乙 · 西区',west)]
});
const entry=(s,patch={},target='')=>addCityEntry(s,{
  cityId:s.city.id,known:today,target,fields:{
    name:'候选甲',date:today,quote:'合成看房资料',source:'实地笔记',verification:'verified',...patch
  }
});
const note=(s,id,patch={})=>upsertNote(s,{
  cityId:s.city.id,id,date:today,quote:'网上摘录',source:'资料页',...patch
});
const byId=(s,id)=>libraryItems(s).find(x=>x.id===id);
const mark=(s,id,verification)=>setEntryMeta(s,id,{...byId(s,id),verification});
const reload=s=>restoreCity(s.city,cityText(s),today);
const first=s=>run(s.data).rows[0];
const ids=items=>items.map(x=>x.id);

test('项目重开后每条原文只占一项，核实状态同时控制数值、通勤和附近资料优先级',()=>{
  const s=project();
  note(s,'N1',{tags:'已核实',nearby:['WE']});
  entry(s,{...facts(),tags:'已核实，地铁',nearby:['WE','WW'],verification:'pending'});
  const pending=reload(s);
  a.equal(libraryItems(pending).length,2);
  a.equal(byId(pending,'N1').verification,'pending');
  a.equal(nearbyWeight(byId(pending,'N1'),pending.data.workplaces),0);
  a.equal(nearbyWeight(byId(pending,'C1'),pending.data.workplaces),0);
  const row=first(pending);
  a.equal(row.visible.length,7);a.equal(row.state,'待核');
  a.deepEqual([row.ask,row.reserve,row.rooms,row.commute],[null,null,null,null]);
  a.ok(row.visible.every(r=>r.confirmed===false&&r.usage==='未采纳'));
  mark(pending,'C1','verified');
  const verified=reload(pending),x=first(verified);
  a.equal(x.state,'可复看');a.equal(x.total,210);a.equal(x.commute,25);
  a.ok(x.visible.every(r=>r.confirmed&&r.tags.includes('地铁')));
  a.equal(nearbyWeight(byId(verified,'C1'),verified.data.workplaces),4);
  a.deepEqual(ids(filterMaterials(libraryItems(verified),{verification:'pending'})),['N1']);
  a.deepEqual(run(verified.data),run(pending.data));
});

test('未核实的取代不能撤销原始证据，确认更正、改为争议或证伪都触发重判',()=>{
  const s=project(),house=entry(s,facts());
  entry(s,{ask:399,reserve:16,rooms:2,replace:'yes',verification:'pending'},house.id);
  for(const [status,applied] of [['pending',false],['verified',true],['disputed',false],['refuted',false]]){
    mark(s,'C2',status);
    const restored=reload(s),x=first(restored);
    a.equal(byId(restored,'C2').verification,status);
    a.deepEqual([x.total,x.rooms,x.state],applied?[415,2,'超限']:[210,3,'可复看']);
    a.deepEqual(x.basis.askWan,[applied?'C2.1':'C1.1']);
    a.equal(x.visible.find(r=>r.id==='C1.1').usage,applied?'历史':'有效记录');
    a.equal(x.commute,25);
    a.deepEqual(x,first(s));
  }
  entry(s,{ask:212,verification:'pending'},house.id);
  a.equal(first(s).total,210);
  mark(s,'C3','verified');
  a.ok(first(reload(s)).unknown.includes('挂牌价冲突'));
  mark(s,'C3','disputed');
  a.equal(first(reload(s)).state,'可复看');
});

test('核实单份通勤资料只影响对应路线，编号 C1 不误改 C10',()=>{
  const s=project(),house=entry(s,{...facts(),routes:[trip('WE','东区',20)]});
  for(let i=2;i<10;i++)entry(s,{quote:'补充笔记 '+i},house.id);
  entry(s,{routes:[trip('WW','西区',40)],verification:'pending'},house.id);
  a.equal(first(s).commute,null);
  mark(s,'C10','verified');
  a.equal(first(reload(s)).commute,25);
  mark(s,'C1','refuted');
  const x=first(reload(s));
  a.deepEqual(x.routes.map(route=>route.minutes),[null,40]);
  a.deepEqual(x.basis.tripMin,['C10.2','C10.1']);
  a.equal(x.commute,null);a.equal(x.state,'待核');
});

test('偏好反转时附近资料与合格候选各自重排，日期排序可独立查看，重复标记不重复加权',()=>{
  const s=project();
  entry(s,{...facts(),nearby:['WE','WE'],date:'2026-12-15'});
  entry(s,{...facts(40,20),name:'候选乙',nearby:['WW'],date:'2026-12-16'});
  note(s,'N1',{nearby:['WE','WW'],verification:'verified',date:'2026-12-14'});
  note(s,'N2',{nearby:['WE','WW'],verification:'disputed'});
  note(s,'N3',{tags:'东区，附近',verification:'verified',date:'2026-12-20'});
  const items=libraryItems(s),original=structuredClone(items);
  a.equal(nearbyWeight(byId(s,'C1'),s.data.workplaces),3);
  a.equal(nearbyWeight(byId(s,'N3'),s.data.workplaces),0);
  a.deepEqual(ids(sortLibrary(items,s.data.workplaces)),['N1','C1','C2','N2','N3']);
  a.deepEqual(ids(sortLibrary(items,s.data.workplaces,false)),['N2','N3','C2','C1','N1']);
  a.deepEqual(items,original);
  a.deepEqual(run(s.data).eligible,['H1','H2']);
  s.data.workplaces[0].weight=1;
  s.data.workplaces[1].weight=3;
  const restored=reload(s);
  a.deepEqual(ids(sortLibrary(libraryItems(restored),restored.data.workplaces)),['N1','C2','C1','N2','N3']);
  a.deepEqual(run(restored.data).eligible,['H2','H1']);
  a.deepEqual(first(restored).routes.map(r=>r.minutes),[20,40]);
});

test('项目标签批量合并、删除同时更新摘录、事件及派生证据，保留核实状态与地点',()=>{
  const s=project(),h=entry(s,{...facts(),tags:'交通、通勤',nearby:['WE']});
  note(s,'N1',{tags:'通勤、生活',houseId:h.id,verification:'disputed',nearby:['WW']});
  note(s,'N2',{tags:'其他'});
  const saved=cityText(s);
  a.throws(()=>renameCityTag(s,'通勤','非法、多标签'));
  a.equal(cityText(s),saved);
  a.equal(renameCityTag(s,'通勤','交通'),2);
  const merged=reload(s);
  a.deepEqual(byId(merged,'C1').tags,['交通']);
  a.deepEqual(byId(merged,'N1').tags,['交通','生活']);
  a.ok(first(merged).visible.every(r=>r.tags.length===1&&r.tags[0]==='交通'));
  a.equal(renameCityTag(merged,'交通',''),2);
  const cleared=reload(merged);
  a.deepEqual(byId(cleared,'N1').tags,['生活']);a.deepEqual(byId(cleared,'N2').tags,['其他']);
  a.equal(byId(cleared,'N1').verification,'disputed');a.deepEqual(byId(cleared,'N1').nearby,['WW']);
  a.equal(first(cleared).state,'可复看');a.deepEqual(byId(cleared,'C1').nearby,['WE']);
  a.ok(first(cleared).visible.every(r=>r.tags.length===0));
});

test('撤销追加保留笔记关联，撤销整套候选解除关联，复用编号后也不挪用原文',()=>{
  const s=project(),one=entry(s,facts()),two=entry(s,{name:'候选乙'});
  note(s,'N1',{houseId:one.id});note(s,'N2',{houseId:two.id,quote:'原乙房源的笔记',tags:'夜看'});
  entry(s,{name:'候选乙',...facts()},two.id);
  undoCity(s);
  a.equal(byId(s,'N2').houseId,two.id);
  undoCity(s);
  a.equal(byId(s,'N2').houseId,'');
  const newHouse=entry(s,{name:'候选丙'});
  a.equal(newHouse.id,two.id);
  const restored=reload(s);
  a.deepEqual(ids(filterMaterials(libraryItems(restored),{houseId:newHouse.id})),['C2']);
  a.equal(byId(restored,'N1').houseId,one.id);
  a.equal(byId(restored,'N2').quote,'原乙房源的笔记');
  a.deepEqual(byId(restored,'N2').tags,['夜看']);
  a.equal(first(restored).commute,25);
});

test('移除地点保留历史实测原称，删除后同名新地点不沿用实测或附近权重',()=>{
  const s=project();
  entry(s,{...facts(),nearby:['WE']});
  note(s,'N1',{nearby:['WE'],verification:'verified'});
  const removed=s.data.workplaces.shift();
  const reduced=reload(s),x=first(reduced);
  a.equal(x.commute,40);a.deepEqual(x.routes.map(r=>r.id),['WW']);
  a.deepEqual(x.visible.filter(r=>r.workplaceId==='WE').map(r=>r.placeLabel),['甲 · 东区','甲 · 东区']);
  a.ok(libraryItems(reduced).every(i=>nearbyWeight(i,reduced.data.workplaces)===0));
  reduced.data.workplaces.push({...removed,id:'Wnew'});
  const restored=reload(reduced),y=first(restored);
  a.equal(y.commute,null);a.deepEqual(y.routes.map(r=>r.minutes),[40,null]);
  a.ok(libraryItems(restored).every(i=>nearbyWeight(i,restored.data.workplaces)===0));
  restored.data.workplaces=[];
  a.equal(first(reload(restored)).commute,null);
});

test('旧版无核实、标签或工作地点字段的存档可迁移，历史通勤不自动分配给家人',()=>{
  const old={
    cityId:WUHAN.id,criteria:{budgetWan:350,commuteMin:45,roomsMin:2},areas:[],selected:'H1',
    record:[{cityId:WUHAN.id,known:today,fields:{
      name:'旧候选',date:today,quote:'旧版手动确认',ask:285,reserve:10,rooms:3,
      t1:25,t2:31,day1:'2026-12-17',day2:'2026-12-18'
    }}]
  };
  const s=restoreCity(WUHAN,JSON.stringify(old),today);
  a.equal(first(s).state,'可复看');a.equal(first(s).commute,31);
  a.equal(byId(s,'C1').verification,'verified');
  a.deepEqual(byId(s,'C1').tags,[]);a.deepEqual(byId(s,'C1').nearby,[]);
  s.data.workplaces=project().data.workplaces;
  const x=first(reload(s));
  a.equal(x.state,'待核');a.equal(x.total,295);
  a.deepEqual(x.routes.map(r=>r.minutes),[null,null]);a.deepEqual(x.basis.tripMin,[]);
});

test('同名房源与同号资料仅在本城修改，拦截跨城写入、混合存档和重复资料',()=>{
  const aCity=project(),bCity=project(cityByName('长沙市'));
  for(const s of [aCity,bCity]){
    entry(s,{...facts(),tags:'同名'});note(s,'N1',{tags:'同名',houseId:'H1'});
  }
  const original=cityText(bCity);
  renameCityTag(aCity,'同名','武汉');mark(aCity,'C1','disputed');
  a.equal(cityText(bCity),original);
  a.throws(()=>upsertNote(bCity,aCity.materials[0]),/城市/);
  a.throws(()=>note(bCity,'N2',{houseId:'H2'}),/候选/);
  a.throws(()=>addCityEntry(bCity,aCity.record[0]),/城市/);
  a.equal(cityText(bCity),original);
  for(const patch of [{materials:aCity.materials},{record:aCity.record},{materials:[...bCity.materials,...bCity.materials]}]){
    const mixed=JSON.stringify({...JSON.parse(original),...patch});
    a.throws(()=>restoreCity(bCity.city,mixed,today),/城市|重复/);
  }
});
