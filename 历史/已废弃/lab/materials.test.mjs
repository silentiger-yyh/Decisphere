import test from 'node:test';
import a from 'node:assert/strict';
import {VERIFICATIONS,normalizeTags,materialMeta,normalizeMaterial,libraryItems,
  filterMaterials,changeTag} from './materials.mjs';

const cityId='cn-wuhan',today='2026-12-21';
const original={id:'Ntest-1',cityId,quote:'  https://example.org/plan  ',date:today};
const note=(values={})=>normalizeMaterial({...original,...values},cityId,today);
const entry=(fields={},target='')=>({cityId,known:today,target,
  fields:{name:'示例',date:today,quote:'现场听到车流声',...fields}});
function session(){
  return {
    city:{id:cityId},data:{cityId,houses:[{id:'H1',name:'示例甲'},{id:'H2',name:'示例乙'}]},
    materials:[note({tags:'规划,地铁延长线',source:'公开信息',nearby:'W1'}),
      note({id:'N2',quote:'夜间录音',tags:['实地','噪声'],houseId:'H1',verification:'verified'})],
    record:[entry({ask:220,rooms:2,tags:'实地，夜看',nearby:['W2']}),
      entry({source:'笔记追加',tags:'噪声',verification:'disputed'},'H1'),
      entry({name:'示例乙',tags:'实地',verification:'refuted'}),
      entry({tags:'实地',verification:'pending'},'H2')]
  };
}

test('中英文分隔符、空白和全半角归一，去重后仍按用户输入次序排列',()=>{
  a.deepEqual(normalizeTags(),[]);
  a.deepEqual(normalizeTags(' 地铁， 规划、、地铁,实地\r\n汉口　 滨江\n汉口 滨江,  '),['地铁','规划','实地','汉口 滨江']);
  a.deepEqual(normalizeTags(['Ａ区','A区','楼栋２、楼栋2','交通，','　']),['A区','楼栋2','交通']);
  a.deepEqual(normalizeTags(['__proto__','constructor']),['__proto__','constructor']);
  a.equal(normalizeTags('🏡'.repeat(32)).length,1);
  a.equal(normalizeTags(Array(25).fill('重复')).length,1);
  for(const invalid of [null,{},['噪声',7],'\u0000abc','字'.repeat(33),Array.from({length:21},(_,i)=>''+i)])
    a.throws(()=>normalizeTags(invalid),/标签/);
});

test('单标签重命名、删除和合并不改变原数组，不允许修改时意外引入多个标签',()=>{
  const before=Object.freeze(['A区','夜看','交通']);
  a.deepEqual(changeTag(before,'Ａ区','Ｂ区'),['B区','夜看','交通']);
  a.deepEqual(changeTag(before,'夜看','  '),['A区','交通']);
  a.deepEqual(changeTag(before,'交通','A区'),['A区','夜看']);
  a.deepEqual(changeTag(before,'其他','新名'),before);
  for(const value of ['地铁,商业','、',null])a.throws(()=>changeTag(before,'交通',value),/标签/);
});

test('自定义标签不改变核实状态，未明确核实的新资料默认不可信，工作地点 ID 单独校验',()=>{
  a.deepEqual(VERIFICATIONS,{pending:'未核实',verified:'已核实',disputed:'有争议',refuted:'已证伪'});
  a.deepEqual(materialMeta({tags:'已核实'}),{tags:['已核实'],verification:'pending',nearby:[]});
  a.deepEqual(materialMeta({nearby:'W1'}).nearby,['W1']);
  a.deepEqual(materialMeta({nearby:['W2','W-A_0','W2']}).nearby,['W2','W-A_0']);
  a.deepEqual(materialMeta({nearby:''}).nearby,[]);
  for(const invalid of ['constructor','__proto__','已核实',null,[],true,''])
    a.throws(()=>materialMeta({verification:invalid},'verified'),/核实/);
  for(const invalid of [null,'W','W!','H1',['W1',''],[1],'W'+'X'.repeat(65)])
    a.throws(()=>materialMeta({nearby:invalid}),/工作地点/);
});

test('支持独立网址或笔记，保留来源、日期和原文，忽略外来字段，严格验证归属和边界',()=>{
  a.deepEqual(note({source:'  网站  ',extra:true}),{id:original.id,cityId,quote:'https://example.org/plan',
    source:'网站',date:today,houseId:'',verification:'pending',tags:[],nearby:[]});
  a.equal(note({quote:'交通\n现场原话'}).quote,'交通\n现场原话');
  a.equal(note({houseId:'H17',quote:'文'.repeat(8000),source:'源'.repeat(200),date:'2024-02-29'}).houseId,'H17');
  for(const invalid of [{cityId:'other'},{id:''},{id:'C1'},{houseId:'H0'},{houseId:'X2'},{date:'2026-12-22'},
    {date:'2026-02-29'},{date:'2026-2-1'},{quote:'   '},{quote:null},{quote:'文'.repeat(8001)},{source:'字'.repeat(201)}])
    a.throws(()=>note(invalid));
});

test('合并资料时每次录入对应一条原文，正确定位后续追加，保留旧版核实口径与自定义标签',()=>{
  const s=session(),copy=structuredClone(s);
  const listing=libraryItems(s);
  a.deepEqual(listing.map(i=>[i.id,i.kind,i.houseId,i.verification]),[
    ['Ntest-1','note','','pending'],['N2','note','H1','verified'],['C1','entry','H1','verified'],
    ['C2','entry','H1','disputed'],['C3','entry','H2','refuted'],['C4','entry','H2','pending']]);
  a.deepEqual(listing[0].nearby,['W1']);a.deepEqual(listing[2].nearby,['W2']);
  a.equal(listing[2].source,'笔记 1');a.equal(listing[3].source,'笔记追加');
  a.deepEqual(listing[2].tags,['实地','夜看']);
  listing[2].nearby.pop();listing[0].tags.push('测试');a.deepEqual(s,copy);
  delete s.materials;delete s.record[0].fields.tags;
  a.deepEqual(libraryItems(s)[0].tags,[]);
});

test('精准标签、核实状态、候选、来源与原文检索条件取交集',()=>{
  const items=libraryItems(session());
  const ids=opts=>filterMaterials(items,opts).map(i=>i.id);
  a.deepEqual(filterMaterials(items),items);
  a.deepEqual(ids({query:'  ＰＬＡＮ  '}),['Ntest-1']);
  a.deepEqual(ids({query:'公开信息'}),['Ntest-1']);
  a.deepEqual(ids({tag:'地铁'}),[]);
  a.deepEqual(ids({query:'地铁'}),['Ntest-1']);
  a.deepEqual(ids({verification:'pending'}),['Ntest-1','C4']);
  a.deepEqual(ids({houseId:'H1',verification:'verified',tag:'实地'}),['N2','C1']);
  a.deepEqual(ids({houseId:'H1',verification:'verified',tag:'实地',query:'车流声'}),['C1']);
  a.deepEqual(ids({tag:'实地',verification:'disputed'}),[]);
});

test('拒绝混入跨城市的独立资料与录入事件，拒绝重复 ID',()=>{
  for(const edit of [s=>s.data.cityId='other',s=>s.record[0].cityId='other',
    s=>s.materials[0].cityId='other',s=>s.materials.push(s.materials[0]),s=>s.materials[0].id='C1']){
    const s=session();edit(s);a.throws(()=>libraryItems(s),/城市|编号/);
  }
});
