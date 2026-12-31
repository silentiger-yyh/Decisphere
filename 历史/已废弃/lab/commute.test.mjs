import test from 'node:test';
import a from 'node:assert/strict';
import {run,diff} from './engine.mjs';

// 纯合成资料。A 离甲较近，B 离乙较近，两个地点的通勤日可以重合。
const data=()=>({
  base:{budgetWan:300,commuteMin:50,roomsMin:2,weights:[50,30,20]},
  stages:[{date:'2026-06-30'}],
  workplaces:[
    {id:'w1',member:'甲',name:'东区',weight:3,limit:null},
    {id:'w2',member:'乙',name:'西区',weight:1,limit:45}
  ],
  houses:['A','B'].map((id,i)=>{
    const fact=(suffix,field,kind,value,date='2026-06-27',workplaceId)=>({
      id:id+suffix,source:'合成测试',quote:'虚构数据',field,kind,value,date,workplaceId
    });
    const trip=(suffix,place,value,d)=>fact(suffix,'tripMin','实测',value,d,place);
    return {id,name:id,records:[
      fact('a','askWan','报价',220),fact('r','reserveWan','假设',10),fact('b','rooms','记录',2),
      trip('1','w1',i?39:19,'2026-06-25'),trip('2','w1',i?40:20,'2026-06-26'),
      trip('3','w2',i?18:39,'2026-06-25'),trip('4','w2',i?20:40,'2026-06-26')
    ]};
  })
});
const first=d=>run(d).rows[0];
const evidence=(d,id)=>d.houses[0].records.find(x=>x.id===id);

test('按地点分别测量，权重变化翻转复看顺序，不伪造个人评分或改写输入',()=>{
  const d=data(),copy=structuredClone(d),model=run(d);
  a.deepEqual(d,copy);
  a.deepEqual(model.rows[0].routes,[
    {id:'w1',member:'甲',name:'东区',weight:3,limit:50,minutes:20,basis:['A2','A1']},
    {id:'w2',member:'乙',name:'西区',weight:1,limit:45,minutes:40,basis:['A4','A3']}
  ]);
  a.deepEqual(model.rows[0].basis.tripMin,['A2','A1','A4','A3']);
  a.deepEqual(model.rows.map(x=>x.commute),[25,35]);
  a.deepEqual(model.eligible,['A','B']);
  a.deepEqual(model.incomplete,model.eligible);
  a.deepEqual(model.order,[]);a.deepEqual(model.top,[]);
  d.workplaces[0].weight=1;d.workplaces[1].weight=2;
  const next=run(d);
  a.deepEqual(next.rows.map(x=>x.commute),[33.3,26.7]);
  a.deepEqual(next.eligible,['B','A']);
  a.deepEqual(next.incomplete,next.eligible);
});
test('每人限值独立，加权均值不能抵消超限，放宽通勤同时作用于跟随与自定上限',()=>{
  const d=data();
  d.workplaces[1].limit=25;
  const x=first(d);
  a.equal(x.commute,25);a.equal(x.state,'超限');a.deepEqual(x.fail,['乙 · 西区 超通勤 15 分钟']);
  a.deepEqual(run(d).eligible,['B']);
  a.deepEqual(run(d,{profile:{commuteMin:64}}).eligible,['B']);
  const relaxed=run(d,{profile:{commuteMin:65}});
  a.deepEqual(relaxed.rows[0].routes.map(r=>r.limit),[65,40]);
  a.deepEqual(relaxed.eligible,['A','B']);a.equal(d.workplaces[1].limit,25);
  d.workplaces[0].limit=60;d.workplaces[1].limit=60;d.base.commuteMin=15;
  a.deepEqual(run(d).eligible,['A','B']);
});
test('同日多次取慢值，按每条路线最近不同的两个日期取样',()=>{
  const d=data(),rs=d.houses[0].records;
  rs.push({...evidence(d,'A1'),id:'A5',value:180,date:'2026-06-23'});
  rs.push({...evidence(d,'A2'),id:'A6',value:32});
  const x=first(d);
  a.deepEqual(x.routes[0].basis,['A6','A1']);a.equal(x.routes[0].minutes,32);
  a.equal(x.routes[1].minutes,40);a.equal(x.commute,34);
  rs.reverse();
  a.deepEqual(first(d).routes,x.routes);
});
test('缺测不按零计算。其他地点、旧版无地点、已删除地点和同日资料均不能凑足天数',()=>{
  for(const patch of [{workplaceId:'w2'},{workplaceId:undefined},{workplaceId:'gone'},{date:'2026-06-26'}]){
    const d=data();Object.assign(evidence(d,'A1'),patch);
    const x=first(d);
    a.equal(x.commute,null);a.equal(x.state,'待核');
    a.equal(x.routes[0].minutes,null);a.deepEqual(x.routes[0].basis,['A2']);
    a.deepEqual(x.unknown,['甲 · 东区 近 30 天不足两个通勤日']);
    a.equal(x.routes[1].minutes,40);
  }
});
test('无地点时仅沿用无归属实测，移除全部地点不会混用有归属的通勤记录',()=>{
  const d=data();d.workplaces=[];
  a.equal(first(d).commute,null);a.deepEqual(first(d).routes,[]);
  const rs=d.houses[0].records;
  rs.push({...evidence(d,'A1'),id:'A5',workplaceId:undefined,value:34});
  rs.push({...evidence(d,'A2'),id:'A6',workplaceId:'',value:37});
  a.equal(first(d).commute,37);a.deepEqual(first(d).basis.tripMin,['A6','A5']);
});
test('未核实、同源、过期、尚未知悉及未来实测不参与。其他人已超限时保留缺口',()=>{
  for(const patch of [{confirmed:false},{copyOf:'A2'},{date:'2026-05-31'},{known:'2026-07-01'},{date:'2026-07-01'}]){
    const d=data();Object.assign(evidence(d,'A1'),patch);
    d.workplaces[1].limit=35;
    const x=first(d);
    a.equal(x.state,'超限');a.equal(x.commute,null);
    a.deepEqual(x.unknown,['甲 · 东区 近 30 天不足两个通勤日']);
    a.deepEqual(x.fail,['乙 · 西区 超通勤 5 分钟']);
  }
  const d=data();evidence(d,'A1').date='2026-06-01';
  a.equal(first(d).state,'可复看');
});
test('地点间取代无效，跨地点平均不变时也能追踪每人的变化',()=>{
  const d=data();evidence(d,'A4').supersedes=['A1'];
  const before=run(d);a.equal(before.rows[0].commute,25);
  evidence(d,'A2').value=19;evidence(d,'A4').value=43;
  const after=run(d);
  a.equal(after.rows[0].commute,25);
  a.deepEqual(diff(before,after).map(x=>x.id),['A']);a.deepEqual(diff(after,after),[]);
});
test('同名地点按 ID 分组，拒绝重复或缺失标识、越界权重和不合法上限',()=>{
  const d=data();d.workplaces[0].name='西区';d.workplaces[0].member='';
  a.equal(first(d).commute,25);
  for(const change of [{id:''},{id:'w2'},{weight:0},{weight:101},{weight:0.5},{name:' '},{limit:0},{limit:481}]){
    const broken=data();Object.assign(broken.workplaces[0],change);
    a.throws(()=>run(broken),/地点/);
  }
});
