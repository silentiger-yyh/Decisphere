import test from 'node:test';
import a from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {run,diff} from './engine.mjs';
const data=JSON.parse(readFileSync(new URL('case.json',import.meta.url),'utf8'));
const sim=(i,profile={},d=data)=>run(d,{date:d.stages[i].date,profile});
const row=(s,id)=>s.rows.find(r=>r.id===id);
const withA=fn=>{
  const d=structuredClone(data);
  const records=d.houses[0].records;
  fn(records);
  return sim(1,{},d);
};
test('09-10 · 只看到当时材料，超限不计入评分',()=>{
  const s=sim(0);a.deepEqual(s.order,['A','E']);a.deepEqual(s.top,['A','E']);
  a.deepEqual(s.rows.map(r=>r.total),[394,415,366,408,380]);
  a.deepEqual(s.rows.map(r=>r.score),[78,null,null,null,76]);
  a.deepEqual(row(s,'D').visible.map(r=>r.id),['D1','D2','D3','D4','D5','D6']);
});
test('09-11 · 冲突不平均，转载不投票，两份报价都保留',()=>{
  const d=row(sim(1),'D');a.equal(d.state,'待核');a.equal(d.total,null);
  a.deepEqual(d.basis.askWan,['D1','D7']);a.equal(d.visible.find(r=>r.id==='D8').usage,'同源');
});
test('09-14 · 显式替换报价，恢复复看并只影响 D',()=>{
  const s=sim(2),d=row(s,'D');a.deepEqual(s.order,['D','A','E']);a.deepEqual(s.top,['D']);
  a.deepEqual(d.parts,[50,24,20]);a.equal(d.score,94);a.equal(d.total,396);
  a.deepEqual(d.basis.askWan,['D9']);a.equal(d.visible[0].usage,'历史');
  a.deepEqual(diff(sim(1),s).map(i=>i.id),['D']);a.deepEqual(diff(s,s),[]);
});
test('按事后所知重建过去，不让晚到、未生效或未来资料穿越',()=>{
  const rowD=opts=>row(run(data,opts),'D');
  a.equal(rowD({date:'2026-09-10',known:'2026-09-11'}).state,'待核');
  a.equal(rowD({date:'2026-09-10',known:'2026-09-10'}).state,'超限');
  a.equal(rowD({date:'2026-09-14',known:'2026-09-10'}).ask,394);
});
test('加 20 万只新增 B，D 两个旧值都能负担仍不自动放行',()=>{
  const s=sim(1,{budgetWan:420});a.deepEqual(s.order,['B','A','E']);
  a.equal(row(s,'B').score,90);a.equal(row(s,'D').state,'待核');
});
test('多 15 分钟只新增 C，传闻不计入通勤',()=>{
  const s=sim(1,{commuteMin:60});a.deepEqual(s.order,['C','A','E']);
  a.equal(row(s,'C').score,92);a.equal(row(s,'C').commute,54);a.deepEqual(row(s,'C').basis.tripMin,['C5','C4']);
});
test('情景叠加与权重翻转，不污染基线',()=>{
  const n=sim(2,{budgetWan:420,commuteMin:60});
  a.deepEqual(n.order,['D','C','B','A','E']);a.deepEqual(n.top,['D','C']);
  const l=sim(1,{weights:[30,50,20]});a.deepEqual(l.order,['E','A']);
  a.equal(row(l,'A').score,74);a.equal(row(l,'E').score,84);a.deepEqual(sim(1).order,['A','E']);
});
test('限值可取等号，阈值一步之差',()=>{
  a.equal(row(sim(1,{budgetWan:415}),'B').state,'可复看');a.equal(row(sim(1,{budgetWan:414}),'B').state,'超限');
  a.equal(row(sim(1,{commuteMin:54}),'C').state,'可复看');a.equal(row(sim(1,{commuteMin:53}),'C').state,'超限');
  a.deepEqual(sim(2,{budgetWan:350}).top,[]);
});
test('跨日过期，不复活旧报价',()=>{
  a.equal(row(run(data,{date:'2026-09-23'}),'A').ask,380);
  a.equal(row(run(data,{date:'2026-09-24'}),'A').ask,null);
  a.equal(row(run(data,{date:'2026-09-28'}),'D').ask,null);
  a.deepEqual(run(data,{date:'2026-10-02'}).eligible,[]);
});
test('硬条件不明时待核，已知超限同时保留缺口',()=>{
  const m=row(withA(rs=>rs[0].confirmed=false),'A');a.equal(m.state,'待核');a.equal(m.score,null);
  const n=row(withA(rs=>{rs[0].confirmed=false;rs[2].value=2}),'A');
  a.equal(n.state,'超限');a.deepEqual(n.unknown,['挂牌价待补']);
});
test('重复日、非实测、缺引用、非法值均不能满足通勤',()=>{
  for(const f of [rs=>rs[3].date=rs[4].date,rs=>rs[3].kind='传闻',rs=>rs[3].quote=' ',rs=>rs[3].value=-8]){
    a.equal(row(withA(f),'A').state,'待核');
  }
});
test('缺失软项不补零，不给出伪排名',()=>{
  const s=withA(rs=>rs[5].value=[4,null,5]);a.deepEqual(s.incomplete,['A']);
  a.equal(row(s,'A').state,'可复看');a.equal(row(s,'A').score,null);a.deepEqual(s.order,['E']);
});
test('拒绝越权替换、错误 ID、无效日期和权重',()=>{
  const s=withA(rs=>rs[5].supersedes=['A1','D1']);a.equal(row(s,'A').ask,380);
  a.throws(()=>withA(rs=>rs[4].id='D7'));a.throws(()=>sim(2,{weights:[0,0,0]}));
  a.throws(()=>run(data,{date:'2026-02-31'}));a.throws(()=>sim(2,{budgetWan:-1}));
});
test('回放与输入顺序无关，不改写原数据',()=>{
  const d=structuredClone(data);d.houses.forEach(h=>h.records.reverse());
  a.deepEqual(sim(2,{},d).order,sim(2).order);a.equal(data.houses[3].records.length,9);
});
test('所有基线和情景组合均遵守硬门槛且放宽条件不丢失原可行集',()=>{
  for(const i of [0,1,2]) for(const b of [340,379,380,394,396,400,414,415,420]) for(const t of [34,37,38,42,44,45,53,54,60]){
    const s=sim(i,{budgetWan:b,commuteMin:t}),w=sim(i,{budgetWan:b+1,commuteMin:t+1});
    for(const r of s.rows){
      if(r.state==='可复看'){a.ok(r.total<=b&&r.commute<=t&&r.rooms>=3);a.ok(w.eligible.includes(r.id));}
      else a.equal(r.score,null);
    }
  }
});
