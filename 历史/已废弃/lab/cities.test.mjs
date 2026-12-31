import test from 'node:test';
import a from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {run} from './engine.mjs';
import {WUHAN,CITY_DEFAULTS,UNSPECIFIED,cityKey,cityByName,cityList,cityListText,localDay,
  freshCity,areaOptions,inArea,addCityEntry,cityCriteria,cityText,restoreCity,undoCity} from './cities.mjs';

const today='2026-12-21';
const blank=()=>freshCity(WUHAN,today);
const other=cityByName('长沙市');
const add=(s,fields={},target='')=>addCityEntry(s,{
  cityId:s.city.id,target,known:today,fields:{name:'候选甲',date:today,quote:'虚构测试笔记',...fields}
});
const complete={ask:'180',reserve:'20',rooms:'3',t1:'35',t2:'41',day1:'2026-12-17',day2:'2026-12-18'};
const first=s=>run(s.data).rows[0];

test('首次只有武汉市，13 个行政区不包含开发区，空白清单不混入案例',()=>{
  const d=cityList(),s=blank();
  a.equal(d.active,WUHAN.id);a.deepEqual([...d.cities.values()],[WUHAN]);
  a.equal(new Set(areaOptions(s)).size,13);
  a.ok(areaOptions(s).includes('硚口区'));a.ok(areaOptions(s).includes('汉南区'));
  a.ok(!areaOptions(s).includes('东湖高新区'));a.deepEqual(run(s.data).rows,[]);
});
test('城市输入去重、全半角兼容、非法条目拦截、保留手填地名',()=>{
  for(const val of ['武汉',' 武 汉 市、','武汉市，','湖北省武汉市','ＷｕＨａｎ'])a.equal(cityByName(val),WUHAN);
  a.equal(cityByName('长沙').id,other.id);
  a.equal(cityByName('香港').name,'香港');a.equal(cityByName('New York').name,'New York');
  for(const v of ['',null,'市','武汉市市','武汉、长沙','<script>','澄屿市','123','武汉/房源','__proto__'])
    a.throws(()=>cityByName(v));
  const d=cityList(JSON.stringify({names:['长沙市','长沙','武汉'],active:other.id}));
  a.equal(d.cities.size,2);a.equal(d.active,other.id);a.equal(d.cities.get(other.id).name,'长沙市');
  a.deepEqual(cityList(cityListText(d)),d);
  a.equal(cityList('{"names":["长沙"],"active":"missing"}').active,WUHAN.id);
  a.notEqual(cityKey(WUHAN.id),cityKey(other.id));
});
test('同名、同记录编号可以在不同城市独立使用，拒绝跨城混算和覆盖',()=>{
  const x=blank(),y=freshCity(other,today);
  add(x,{...complete,district:'武昌区',area:'测试片区'});add(y,{...complete,ask:'490',district:'测试区'});
  a.equal(first(x).name,first(y).name);a.equal(first(x).state,'可复看');a.equal(first(y).state,'超限');
  a.deepEqual(areaOptions(y),['测试区']);a.equal(first(x).unit,'武汉市 · 武昌区 · 测试片区');
  a.throws(()=>run({...x.data,houses:y.data.houses}),/意向城市/);
  a.throws(()=>run({...x.data,houses:[{...x.data.houses[0],cityId:undefined}]}),/意向城市/);
  a.throws(()=>addCityEntry(x,y.record[0]),/其他城市/);
  a.throws(()=>restoreCity(other,cityText(x),today),/无效/);
  a.throws(()=>restoreCity(WUHAN,JSON.stringify({...JSON.parse(cityText(x)),record:y.record}),today));
  a.throws(()=>add(x,{name:'候选乙',district:'非武汉行政区'}));
  a.throws(()=>add(x),/同名/);a.equal(x.record.length,1);
});
test('多选区域只改变视图，不删记录，未定区独立，片区和行政区分开',()=>{
  const s=blank();
  add(s,{district:'武昌区'});add(s,{name:'候选乙',district:'洪山区',area:'测试片区'});add(s,{name:'候选丙'});
  const visible=()=>s.data.houses.filter(h=>inArea(s,h)).map(h=>h.name);
  s.areas=['江汉区'];a.deepEqual(visible(),[]);
  s.areas=['武昌区','洪山区'];a.deepEqual(visible(),['候选甲','候选乙']);
  s.areas=[UNSPECIFIED];a.deepEqual(visible(),['候选丙']);
  s.areas=[];a.equal(visible().length,3);a.equal(s.record.length,3);
});
test('不虚构预留、通勤和日期，允许分批补录，缺少任何必要条件均不放行',()=>{
  const s=blank(),row=add(s,{district:'洪山区',ask:'180'});
  a.equal(first(s).commute,null);a.equal(first(s).reserve,null);a.equal(first(s).state,'待核');
  add(s,{reserve:'0',rooms:3,t1:35,day1:'2026-12-17'},row.id);
  a.equal(first(s).commute,null);a.equal(first(s).total,180);
  add(s,{t1:41,day1:'2026-12-18'},row.id);a.equal(first(s).commute,41);a.equal(first(s).state,'可复看');
  a.throws(()=>add(s,{...complete,day2:complete.day1},row.id),/不同/);
  a.throws(()=>add(s,{...complete,day1:''},row.id),/同时/);
  a.throws(()=>add(s,{...complete,date:'2027-01-01'},row.id),/日期/);
  a.throws(()=>add(s,{date:'2026-02-30'},row.id),/日期/);
  a.throws(()=>add(s,{...complete,ask:'1.1'},row.id),/整数/);
  a.throws(()=>add(s,{...complete,quote:'  '},row.id),/不能为空/);
  a.equal(s.record.length,3);
});
test('多城条件在允许范围内独立修改，情景试算不覆盖持久化基线',()=>{
  const x=blank(),y=freshCity(other,today);
  for(const s of [x,y])add(s,complete);
  Object.assign(x.data.base,cityCriteria({budgetWan:199,commuteMin:41,roomsMin:2}));
  a.equal(first(x).state,'超限');a.equal(first(y).state,'可复看');
  x.inputs=[219,56,50];
  const re=restoreCity(WUHAN,cityText(x),today);
  a.deepEqual(re.inputs,[199,41,50]);a.equal(first(re).state,'超限');
  a.equal(re.data.base.roomsMin,2);a.equal(y.data.base.budgetWan,CITY_DEFAULTS.budgetWan);
  for(const v of [{budgetWan:0},{roomsMin:1.5},{commuteMin:''}])a.throws(()=>cityCriteria({...CITY_DEFAULTS,...v}));
});
test('只存当前城市的事件、条件和笔记，重开按本地日期重算到期和撤销',()=>{
  const s=blank();add(s,{...complete,district:'汉阳区'});
  s.plan[0]={words:'虚构笔记',action:'先核实信息'};s.areas=['汉阳区'];
  const raw=cityText(s);
  a.ok(!raw.includes('可复看'));a.ok(!raw.includes('澄屿'));a.ok(!raw.includes('长沙'));
  const restored=restoreCity(WUHAN,raw,today);
  a.equal(first(restored).state,'可复看');a.deepEqual(restored.areas,s.areas);a.deepEqual(restored.plan,s.plan);
  const late=restoreCity(WUHAN,raw,'2027-01-04');
  a.equal(first(late).state,'待核');a.ok(first(late).unknown.includes('挂牌价过期'));
  undoCity(late);a.equal(late.data.houses.length,0);a.equal(s.data.houses.length,1);
  a.equal(localDay(new Date(2026,0,1,0,1)),'2026-01-01');
});
test('城市报价并存，明确更正后可恢复，撤销能重放冲突，编号不串用',()=>{
  const s=blank(),x=add(s,complete);
  add(s,{ask:185},x.id);a.ok(first(s).unknown.includes('挂牌价冲突'));
  add(s,{ask:182,replace:'yes'},x.id);a.equal(first(s).total,202);
  const restored=restoreCity(WUHAN,cityText(s),today);
  undoCity(restored);a.ok(first(restored).unknown.includes('挂牌价冲突'));
  add(restored,{ask:183,replace:'yes'},x.id);a.equal(first(restored).total,203);
  undoCity(restored);undoCity(restored);a.equal(first(restored).total,200);
  a.throws(()=>add(restored,{date:'2026-12-20',ask:'150',replace:'yes'},x.id),/不能早于/);
});
test('构建产物包含城市模块和武汉入口，无外部脚本，保留虚构回放',()=>{
  const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
  const html=read('复看演练台.html');
  a.match(html,/id="citySelect"/);a.match(html,/武汉市/);a.match(html,/澄屿市 · 虚构案例/);
  a.doesNotMatch(html,/\/\*(?:ENGINE|SAMPLE|CITY_UI|RESEARCH_UI|RESEARCH_CSS)\*\/|<script[^>]*\bsrc=/i);
  for(const file of ['cities.mjs','engine.mjs','city-ui.js','research-ui.js','research.css','materials.mjs'])
    a.ok(html.includes(read(file).replace(/^import .* from '\.\/materials\.mjs';\r?\n/m,'').replace(/^export (function|const) /gm,'$1 ')),file+' 需要重建');
  a.match(html,/connect-src 'none'/);
});
