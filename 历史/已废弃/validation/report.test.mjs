import test from 'node:test';
import a from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {report} from './report.mjs';
const template=readFileSync(new URL('试用记录.csv',import.meta.url),'utf8');
const head=template.split(/\r?\n/)[0];
// 合成边界输入，只在内存中构造，不写进试点原始记录。
function synth(edit=()=>{},n=20){
  const out=[head];
  for(let i=1;i<=n;i++){
    const row=['T'+i,i<=10?'熟人':'社群',10,+(i<=12),i<=8?24:0,+(i<=8),+(i<=6),+(i<=6),1,i<=3?49:0,0,2,1,1,1];
    edit(row,i);
    out.push(row.join(','));
  }
  return out.join('\r\n');
}
test('空表无结论',()=>a.match(report(template),/尚无入组/));
test('门槛、全户成本与分母',()=>{
  const t=report(synth());
  for(const s of ['有效推进 6/20','满额净付 3/20','阶段实收 147.00 元','整批变动成本 80.00 元','扣除后余额 47.00 元','达到首批'])a.ok(t.includes(s));
});
test('不满 20 户、不满观察期、部分退款、未展示报价均不能通过',()=>{
  const edit=f=>synth((r,i)=>{if(i===20)f(r)});
  for(const s of [synth(undefined,19),edit(r=>r[14]=0),edit(r=>r[8]=0),synth((r,i)=>{if(i===2)r[9]=10})])
    a.doesNotMatch(report(s),/达到首批/);
});
test('严重事件优先于增长，人工过高拒绝通过',()=>{
  a.match(report(synth(r=>r[10]=1)),/暂停受影响/);
  a.match(report(synth(r=>r[11]=30)),/至少一个门槛/);
});
test('不接受缺字段、重复代号、虚假的回访与错误金额',()=>{
  for(const fn of [r=>r[9]='',r=>r[0]='T',r=>r[9]=88,r=>r[4]=12,r=>r[5]=0])a.throws(()=>report(synth(fn)));
});
test('无付款时获客成本分母不成立',()=>a.match(report(synth(r=>r[9]=0)),/未定义/));

