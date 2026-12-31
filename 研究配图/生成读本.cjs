/* 按研究稿中的图号生成独立离线阅读本。执行 node 生成读本.cjs。 */
const {figs}=require('./绘图.cjs'),{marked}=require('marked'),fs=require('node:fs'),path=require('node:path');
const get=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const file='择境第六章分析与决策模型研究',md=get('../'+file+'.md').replace(/\r/g,'');
const map=Object.fromEntries(figs.map(f=>[f.id,f]));
const names=['从一条消息开始','从城市到候选','判断哪些证据能用','空间与共同前提','家庭取舍如何量化','把每一分算出来','不确定的分数','什么会推翻排名','历史与主动发现','三维联动实验','验证与审查','研究结论'];
const sub=['把一次报价、一段体验和一项规划，追到同一个家庭选择。','先问现在能回答什么，再决定是否给出排名。','同一个来源重复十次，仍然只有一个来源。','用同一处入口检验交集，用同一个未来检验线路。','把“很方便”拆成具体任务，把“不能接受”放在加权之前。','安静、采光、活动空间，如何得到 75 分？','判断资料缺口是否足以让第一名换人。','从三条评分曲线，找到下一条值得核实的证据。','把现实变化和判断修正分开，再找回值得复查的旧选择。','切换线路或撤销一条记录，看哪些位置和数字真的改变。','遮住后来才知道的答案，检验早期建议是否有用。','一份判断应该允许别人沿证据独立复算。'];
const primary=new Set(['01','06','08','13','17','19','22','26','27','33','35','36']);
const side=names.map((s,i)=>`<a href="#c${i}"><small>${String(i).padStart(2,'0')}</small>${s}</a>`).join('');
const css=`
:root{color-scheme:light;--a:#00796f;--i:#162f43;--m:#4c6374;--l:#d4dfe6;--p:#f2f6f6;--b:#b45b17;--c:#535bb2}
*{box-sizing:border-box}
html{scroll-padding-top:75px}
body{margin:0;background:#f4f7f7;color:var(--i);font:16px/1.8 "Microsoft YaHei","PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
button,input,select{font:inherit;color:inherit}
a{color:var(--a);text-underline-offset:4px}
button,select,summary{cursor:pointer}
button:focus-visible,a:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid #c27d24;outline-offset:2px}
.shell{display:grid;grid-template-columns:236px minmax(0,930px);gap:46px;margin:auto;max-width:1290px;padding:0 36px 92px}
nav{position:sticky;top:0;height:100vh;padding:38px 16px 32px 0;overflow:auto}
.logo{display:block;color:var(--a);font-weight:700;font-size:24px;letter-spacing:.05em}
.logo span,.eyebrow{font:700 12px/1.6 Arial,sans-serif;letter-spacing:.13em}
nav p{color:var(--m);font-size:13px;margin:5px 0 23px}
nav a{display:flex;align-items:baseline;text-decoration:none;color:var(--m);margin:3px 0;padding:8px 9px;border-radius:7px;font-size:15px;line-height:1.55}
nav a small{min-width:32px;font:12px Arial,sans-serif;color:var(--a)}
nav a.active,nav a:hover{background:#dfeeea;color:#00645c;font-weight:700}
main{min-width:0}
.top{position:sticky;top:0;z-index:8;background:#f4f7f7f7;display:flex;align-items:center;gap:15px;padding:12px 0;border-bottom:1px solid var(--l)}
.top span{font-size:14px;color:var(--m);flex:1}
.top select{display:none}
.modes{display:flex;gap:3px;padding:3px;background:#e4ebec;border-radius:8px}
.modes button,.pick button,.jump a{font-size:14px;line-height:1.6;border:0;background:none;padding:6px 14px;border-radius:6px}
.modes button[aria-pressed=true],.pick button[aria-pressed=true]{background:var(--i);color:white}
header{padding:34px 0 24px}
.eyebrow{color:var(--a)}
h1{margin:7px 0 6px;font-size:clamp(28px,3.1vw,44px);letter-spacing:-.03em;line-height:1.4}
header p,.intro{color:var(--m);margin:5px 0 14px;font-size:16px}
.jump{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.jump a{background:white;border:1px solid var(--l);text-decoration:none;padding:6px 12px}
.jump a:hover{border-color:var(--a)}
.chapter{padding:28px 0 12px;border-top:1px solid var(--l)}
.chapter h2{margin:0;font-size:27px;line-height:1.5}
.chapter h2 span{font:700 15px Arial,sans-serif;color:var(--a);margin-right:12px;letter-spacing:.08em}
.chapter h2 a{text-decoration:none;color:var(--i)}
.page{margin:22px 0 30px}
figure{margin:0;background:white;border:1px solid var(--l);border-radius:12px;overflow:hidden}
.figpic{display:block;width:100%;padding:0;margin:0;border:none;background:white;cursor:zoom-in}
.figpic svg{display:block;width:100%;height:auto}
figcaption{line-height:1.7;color:#334e61;padding:15px 25px 20px;border-top:1px solid #e7edef;font-size:16px}
figcaption b{color:var(--a);white-space:nowrap;margin-right:14px;font-size:14px}
details{margin:14px 0;color:var(--i);border-left:3px solid var(--l);background:#ffffff94}
details[open]{background:white;border-color:var(--a)}
summary{font-weight:600;font-size:15px;padding:12px 17px;color:var(--a)}
.copy{padding:0 22px 14px;overflow-wrap:anywhere;line-height:1.95}
.copy h3{font-size:20px;line-height:1.6;margin:30px 0 8px}
.copy h3:first-child{margin-top:10px}
.copy ul,.copy ol{padding-left:23px}
.copy li{margin-bottom:7px}
.copy p{margin:14px 0}
.copy blockquote{margin:1em 0;padding:1px 20px;background:#eef6f4;border-radius:8px}
.table-wrap{overflow:auto;margin:18px 0}
table{border-collapse:collapse;width:100%;font-size:14px;line-height:1.65}
th,td{border-bottom:1px solid #dae4e9;text-align:left;padding:9px 10px;vertical-align:top;min-width:88px}
th{background:#e8f0f1;font-weight:700;white-space:nowrap}
tbody tr:nth-child(even){background:#f6f9fa}
.lab{padding:18px 21px;background:white;border-radius:12px;border:1px solid var(--l);margin:18px 0}
.lab h3{font-size:19px;margin:0 0 6px}
.lab .help{font-size:14px;color:var(--m);margin:0 0 10px}
.pick,.param,.results{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.pick button{border:1px solid var(--l);font-size:15px}
.param{margin:8px 0 0;font-size:15px}
.param input{flex:1 1 156px;min-width:110px;accent-color:var(--a);height:33px}
.param output{font-weight:700}
#trace svg{display:block;width:100%;height:auto}
.results{font-weight:700}
.results span{flex:1 0 auto}
#picknote{border-top:1px solid var(--l);margin-top:14px;padding-top:12px;font-size:15px;color:var(--i)}
dialog{width:min(96vw,1500px);max-width:none;max-height:94vh;border:none;border-radius:15px;padding:12px;box-shadow:0 16px 70px #102f4440}
dialog::backdrop{background:#102c40a8}
dialog .close{display:block;margin:0 0 6px auto;border:none;background:#eaf0f2;padding:4px 14px;border-radius:6px;font-size:14px}
#large{overflow:auto}#large svg{display:block;width:100%;min-width:780px;height:auto}
.figpic svg.narrow,#large svg.narrow{display:none}
@media screen and (max-width:640px){.figpic.dual svg:first-child{display:none}.figpic.dual svg.narrow{display:block;max-width:470px;margin:auto}}
[hidden]{display:none!important}
@media(max-width:980px){nav{display:none}.shell{display:block;padding:0 20px 52px}.top span{display:none}.top select{display:block;background:white;border:1px solid var(--l);border-radius:7px;min-width:0;max-width:290px;flex:1;font-size:14px;padding:7px 5px}.top{justify-content:space-between}.top .modes{flex-shrink:0}}
@media(max-width:595px){.shell{padding:0 10px 40px}.modes button{padding:6px 7px;font-size:13px}.top{gap:4px}.chapter h2{font-size:21px}.copy,figcaption,.lab{padding:12px;font-size:15px}.copy{padding-top:0}.page{margin:14px 0}header{padding:18px 0}details{margin:10px 0}summary{font-size:14px;padding:10px}.jump a{font-size:13px;padding:4px 8px}.intro,header p{font-size:15px}.lab .help{font-size:13px}.pick{gap:6px}.pick button{font-size:14px;padding:5px 9px}.results{font-size:14px}.figpic{overflow:auto}.figpic svg{min-width:0}.chapter{padding:20px 0 5px}}
@media print{.top,nav,header .jump,dialog{display:none!important}.shell{display:block;padding:0}body{background:white;font-size:12pt}.page,figure,.lab,tr{break-inside:avoid}.chapter h2,h3{break-after:avoid}}
`;
const control=`<section class="lab" id="weightLab">
<h3>试一试 · 谁会成为第一名？</h3>
<p class="help">转移的是总权重的百分点。其他四项固定，Q04 与 Q05 都满足。此处与第九节的操作互相独立。</p>
<div class="pick"><button data-plan="1" aria-pressed="true">S1 开通</button><button data-plan="0" aria-pressed="false">S0 未开通</button></div>
<label class="param">从通勤移给环境 <input id="move" type="range" min="0" max="25" step="0.1" value="0"><output id="n">0 点</output></label>
<div id="trace"></div><div id="out" class="results" aria-live="polite"></div>
<div id="picknote"></div></section>`;
function bind(){
  const all=s=>Array.from(document.querySelectorAll(s)),q=s=>document.querySelector(s);
  const detail=all('main details'),modes=all('[data-mode]');let view='atlas';
  function showMode(m){
    view=m;modes.forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.mode===m)));
    all('.chapter').forEach(c=>{
      c.querySelectorAll('.page').forEach(p=>p.hidden=m==='brief'&&p.dataset.essential!=='true');
      c.hidden=m==='brief'&&!c.querySelector('.page:not([hidden])')&&c.id!=='c11';
      if(c.id==='c11')c.hidden=false;
    });
    detail.forEach(d=>{d.open=m==='full'||d.closest('.chapter').id==='c11';d.hidden=m==='brief'&&d.closest('.chapter').id!=='c11'});
    q('#count').textContent=m==='brief'?all('.page[data-essential="true"]').length+' 张核心图  /  研究速览':all('.figpic').length+(m==='full'?' 张图  /  逐章核对证据与计算':' 张图  /  按章展开详细推导');
    updatePlot();
  }
  modes.forEach(el=>el.onclick=()=>{const h=all('.chapter').filter(s=>!s.hidden&&s.getBoundingClientRect().top<90).at(-1);showMode(el.dataset.mode);if(h&&!h.hidden)h.scrollIntoView()});
  function go(h){const tg=document.getElementById(h.slice(1));if(!tg)return;
    if(tg.closest('[hidden]'))showMode('atlas');if(tg.matches('details'))tg.open=true;tg.scrollIntoView({block:'start'});
  }
  all('a[href^="#"]').forEach(el=>el.addEventListener('click',e=>{e.preventDefault();let h=el.getAttribute('href');history.pushState(null,'',h);go(h)}));
  q('#choose').onchange=e=>{const h=e.target.value;history.pushState(null,'',h);go(h)};
  window.addEventListener('hashchange',()=>go(location.hash));
  const updateNav=()=>{let c=all('.chapter').filter(el=>!el.hidden&&el.getBoundingClientRect().top<=130).at(-1)||q('#c0');
    if(window.innerHeight+scrollY>document.documentElement.scrollHeight-8)c=q('#c11');
    for(const a of all('nav a'))a.classList.toggle('active',a.getAttribute('href')==='#'+c.id);q('#choose').value='#'+c.id
  };window.addEventListener('scroll',updateNav,{passive:true});
  const dialog=q('#view');all('.figpic').forEach(el=>el.onclick=()=>{q('#large').innerHTML=el.innerHTML;dialog.showModal()});q('.close').onclick=()=>dialog.close();dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
  let s=1;const x=q('#move'),cs=['#007F75','#B45B17','#535BB2'];
  const calc=d=>[s?83.5-.15*d:81-.15*d,s?80.75+.20*d:80.25+.20*d,81.5+.15*d];
  function updatePlot(){
    const d=Number(x.value),v=calc(d),names=['A','B','C'],m=Math.max(...v);
    q('#n').value=d.toFixed(1)+' 点';
    const w=Math.max(245,q('#trace').clientWidth),h=230,px=n=>33+(w-54)*n/25,py=y=>h-32-(y-77)*18;
    let a=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="通勤权重转给环境后的三个评分变化">`;
    for(const y of [78,80,82,84,86])a+=`<path d="M33,${py(y)}H${w-21}" stroke="#d7e3e6"/><text x="0" y="${py(y)+5}" fill="#516779" font-size="13">${y}</text>`;
    for(const n of [0,5,10,15,20,25])a+=`<text x="${px(n)}" y="219" text-anchor="middle" fill="#516779" font-size="13">${n}</text>`;
    a+=`<path d="M${px(d)},22V201" stroke="#162f43" stroke-dasharray="5 4"/>`;
    for(let i=0;i<3;i++)a+=`<path d="M${px(0)},${py(calc(0)[i])}L${px(25)},${py(calc(25)[i])}" stroke="${cs[i]}" stroke-width="2.7" stroke-dasharray="${['none','9 3','4 2'][i]}"/><circle cx="${px(d)}" cy="${py(v[i])}" r="5.5" fill="${cs[i]}" stroke="white" stroke-width="1.5"/>`;
    q('#trace').innerHTML=a+'</svg>';
    q('#out').innerHTML=v.map((n,i)=>`<span style="color:${cs[i]}">${names[i]}　${n.toFixed(3).replace(/0$/,'')}${Math.abs(n-m)<1e-7?' ◀':''}</span>`).join('');
    const winners=names.filter((_,i)=>Math.abs(m-v[i])<1e-7);
    q('#picknote').textContent=`通勤 ${(25-d).toFixed(1)}%　环境 ${(20+d).toFixed(1)}%　${winners.join('、')}${winners.length>1?' 并列第一':' 领先'}。${s?'开通情景在约 6.67 点和 15 点换位。':'未开通时，C 在 25 点才与 B 打平。'}`
  }
  all('[data-plan]').forEach(el=>el.onclick=()=>{s=+el.dataset.plan;all('[data-plan]').forEach(b=>b.setAttribute('aria-pressed',String(b===el)));updatePlot()});
  x.addEventListener('input',updatePlot);window.addEventListener('resize',updatePlot);
  showMode('atlas');updateNav();if(location.hash)requestAnimationFrame(()=>go(location.hash));
  window.addEventListener('beforeprint',()=>{window.prevMode=view;showMode('full')});window.addEventListener('afterprint',()=>showMode(window.prevMode||'atlas'));
}


const head=md.split('\n## ')[0].split('\n')[2];
const chapters=md.split('\n## ').slice(1);
const recordLinks=[['01-揭晓前的判断','before35'],['02-武汉回放与复核','evidence35'],['03-调图前的家庭判断','before36'],['04-两人通勤与复核','evidence36']];
function recordAnchors(source){
  for(const [fileName,anchor] of recordLinks) source=source.replaceAll('./模型验证/'+fileName+'.md','#'+anchor);
  return source;
}
function verification(fileName,title,anchor,start){
  const source=get('../模型验证/'+fileName+'.md').replace(/\r/g,'');
  const i=source.indexOf(start);
  if(i<0)throw new Error('未找到复核正文 '+fileName);
  const prose=marked.parse(recordAnchors(source.slice(i).replace(/^## /gm,'### ').replaceAll('./复测材料/','./模型验证/复测材料/').replaceAll('./01-揭晓前的判断.md','./模型验证/01-揭晓前的判断.md')))
    .replaceAll('<table>','<div class="table-wrap"><table>').replaceAll('</table>','</table></div>');
  return '<details id="'+anchor+'"><summary>'+title+'</summary><div class="copy" style="overflow-wrap:anywhere">'+prose+'</div></details>';
}
const wuhan=verification('02-武汉回放与复核','核对图 35 · 哪些变化漏查了，哪些会误报？','evidence35','**本轮改动**')
  +verification('01-揭晓前的判断','查看事前记录 · 三组名单与原判据','before35','**固定版本');
const commute=verification('04-两人通勤与复核','核对图 36 · 每人的时间账与逐趟停运模拟','evidence36','**决策摘要**')
  +verification('03-调图前的家庭判断','查看事前记录 · 两人的任务与限制','before36','**固定版本');
function compose(part,i){
  const [h,...lines]=part.split('\n');
  let txt=(i===0?head+'\n\n':'')+lines.join('\n');
  const frames=[];
  txt=txt.replace(/!\[图 ([\da-z]+)　[^\n]+\]\([^\n]+\)\n\n\*\*图 [0-9a-z]+\*\*　([^\n]+)/g,(_,id,cap)=>{
    let f=map[id];if(!f)throw new Error(id);
    const addon=id==='22'?control:id==='33'?'<div class="lab"><h3>用同一个方案联动三种视角</h3><p class="help">Q05 是 9 栋周末晚间的体验。先撤销 Q05，再切换竖轴。两个环境分值可以在另一种坐标下重合。</p>'+get('联动图.html')+'</div>':'';
    frames.push(`<div class="page" id="fig${id}" data-essential="${primary.has(id)}"><figure><button class="figpic${f.narrow?' dual':''}" aria-label="放大图 ${id} ${f.title}">${f.svg}${f.narrow||''}</button><figcaption><b>图 ${id}</b>${cap}</figcaption></figure>${addon}${id==='35'?wuhan:id==='36'?commute:''}</div>`);
    return '';
  });
  txt=txt.replaceAll('./'+file+'·图解.html#','#');
  const prose=marked.parse(recordAnchors(txt)).replaceAll('<table>','<div class="table-wrap"><table>').replaceAll('</table>','</table></div>');
  return `<section class="chapter" id="c${i}"><h2><span>${String(i).padStart(2,'0')}</span><a href="#c${i}">${names[i]}</a></h2><p class="intro">${sub[i]}</p>${frames.join('')}<details><summary>${i===11?'研究结论':h.replace(/^[一二三四五六七八九十]+、/,'')+'　·　展开正文与依据'}</summary><div class="copy">${prose}</div></details></section>`;
}
const body=chapters.map(compose).join('\n');
const output=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>择境 · 从碎片证据到家庭决策｜第六章图解</title><style>${css}</style></head><body>
<div class="shell"><nav aria-label="跳转章节"><div class="logo">择境 <span>DECISPHERE</span></div><p>第六章　分析与决策模型</p>${side}</nav>
<main><div class="top"><span id="count"></span><select aria-label="选择章节" id="choose">${names.map((s,i)=>`<option value="#c${i}">${i}　${s}</option>`).join('')}</select>
<div class="modes"><button data-mode="brief">速读</button><button data-mode="atlas">看图</button><button data-mode="full">全文</button></div></div>
<header><div class="eyebrow">择境　/　DECISPHERE　 ·　06　/　模型研究</div><h1>从碎片证据到家庭决策</h1>
<p>6 栋的噪声，能排除 9 栋吗？收齐了 96% 的输入，为什么还选不出第一名？</p>
<p style="font-size:14px">前 34 张图为虚构演算或原理示意。图 35 和 36 使用武汉公开文件，家庭目标为假设。点击图可放大。</p>
<div class="jump"><a href="#fig36">两人通勤回放</a><a href="#fig35">学校名单回放</a><a href="./择境案例·从零开始.html">从 1,200 条来稿发现指标</a><a href="#fig13">75 分怎么算</a><a href="#weightLab">调一次权重</a><a href="#fig26">哪些条件会换位</a><a href="#linkedGeom">试三维联动</a></div></header>
${body}</main></div><dialog id="view" aria-label="放大查看插图"><button class="close">关闭　×</button><div id="large"></div></dialog>
<script>(${bind.toString()})();</script></body></html>`;
if(chapters.length!==12||output.includes('![图')||output.split('class="figpic').length-1!==figs.length)throw new Error('图文对应异常');
fs.writeFileSync(path.join(__dirname,'..',file+'·图解.html'),output);console.log('已生成 '+chapters.length+' 节、'+figs.length+' 图。')
