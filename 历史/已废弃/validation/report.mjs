import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const header='家庭代号,渠道,首用分钟,独立建档,主动回访间隔小时,实质更新,独立溯源,已核行动,已展示报价,净支付元,严重事件数,支持分钟,其他变动成本元,获客成本元,观察完成';
const hourlyRate=90;
const yuan=n=>n.toFixed(2)+' 元';
export function report(raw){
  const lines=raw.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/);
  const unwrap=v=>v.trim().replace(/^"([^"]*)"$/,'$1');
  if(lines.shift()?.split(',').map(unwrap).join(',')!==header)throw Error('表头与模板不一致');
  const ids=new Set(),rows=[];
  for(const [i,line] of lines.entries()){
    if(!line.trim())continue;
    const t=line.split(',').map(unwrap);
    const check=(ok,msg)=>{if(!ok)throw Error('第 '+(i+2)+' 行，'+msg);};
    check(t.length===15,'字段数不符，请不要输入备注或千位分隔符');
    if(t.slice(1).every(v=>!v))continue;
    const [id,source,...fields]=t;
    check(/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(id)&&!ids.has(id),'家庭代号无效或重复');
    ids.add(id);
    check(['熟人','社群','公开'].includes(source),'渠道不符');
    check(fields.every(x=>/^\d+(\.\d+)?$/.test(x)&&Number.isFinite(Number(x))),'存在空值或非数字，尚不能统计');
    const [min,solo,hours,change,trace,action,offer,net,faults,support,other,cac,done]=fields.map(Number);
    check([solo,change,trace,action,offer,done].every(x=>x===0||x===1),'标志位只能填 0 或 1');
    check(Number.isSafeInteger(faults),'严重事件必须为非负整数');
    check(!solo||min>0,'完成建档需要记录分钟数');
    check(net<=49&&(net===0||offer===1),'不符合统一 49 元试验报价或未记录展示');
    check(!change||(hours>=24&&hours<=336),'实质更新应在第 14 天结束前，且距基线至少 24 小时');
    check(change||hours===0,'无有效回访时间请填 0');
    check(change||(!trace&&!action),'独立溯源与行动必须对应实质更新');
    const progress=Boolean(change&&trace&&action);
    rows.push({stranger:source!=='熟人',source,activated:!!solo&&min<=10,returned:!!change,
      progress,paid:net===49,both:progress&&net===49,offer,done,faults,net,cac,
      cost:other+support*hourlyRate/60,support});
  }
  if(!rows.length)return '模板为空，尚无入组家庭。不能判断用户价值或付费意愿。';
  const sum=k=>rows.reduce((s,r)=>s+Number(r[k]),0),n=rows.length;
  const nDone=sum('done'),ready=n===20&&nDone===20,fullPrice=sum('paid');
  const balance=sum('net')-sum('cost');
  const counts=['stranger','activated','returned','progress','offer','paid','both'].map(sumKey=>sum(sumKey));
  const gates=[10,12,8,6,20,3,2],names=['非熟人','10 分钟激活','主动更新','有效推进','报价展示','满额净付','净付且推进'];
  const parts=['已入组 '+n+' 户，观察完成 '+nDone+' 户。'+(ready?'首轮 20 户已齐。':'观察中，不能作 20 户终局判断。')];
  parts.push(...names.map((name,i)=>name+' '+counts[i]+'/'+n+'，首轮目标 '+gates[i]+'/20'));
  for(const channel of ['熟人','社群','公开']){
    const rs=rows.filter(r=>r.source===channel);
    if(rs.length)parts.push(channel+' '+rs.length+' 户，其中独立推进 '+rs.filter(r=>r.progress).length+' 户，满额净付 '+rs.filter(r=>r.paid).length+' 户');
  }
  parts.push('严重事件 '+sum('faults')+' 次。支持共 '+sum('support')+' 分钟，折合 '+yuan(sum('support')*hourlyRate/60)+'。');
  parts.push('阶段实收 '+yuan(sum('net'))+'，整批变动成本 '+yuan(sum('cost'))+'，获客前余额 '+yuan(balance)+'。');
  parts.push('获客投入 '+yuan(sum('cac'))+'，扣除后余额 '+yuan(balance-sum('cac'))+'。尚需计入剩余履约成本、税费及固定开销。');
  parts.push('每个满额付费家庭分摊获客成本 '+(fullPrice?yuan(sum('cac')/fullPrice):'未定义（无满额净付）')+'。');
  if(sum('faults'))parts.push('暂停受影响功能，先处理严重事件。');
  else if(!ready)parts.push('尚未满足统一样本数和观察期。');
  else if(sum('returned')<4||sum('progress')<3)parts.push('暂停扩功能，优先查明缺少复用或行动的原因。');
  else if(counts.every((v,i)=>v>=gates[i])&&balance>0.0049)parts.push('达到首批预设门槛，建议另招一批独立复验。仍需核算 90 天全周期收益。');
  else parts.push('至少一个门槛未满足，请逐项复核，暂不扩大投入。');
  return parts.join('\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{console.log(report(readFileSync(process.argv[2]??new URL('试用记录.csv',import.meta.url),'utf8')))}
  catch(err){console.error(err.message);process.exitCode=1}
}
