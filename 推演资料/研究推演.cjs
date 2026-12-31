/* 章节推演的可复算底稿。模拟资料不是武汉市场数据。
   在当前目录运行 node 研究推演.cjs，使用 marked、playwright 和 Chrome。 */
const fs=require('node:fs'),path=require('node:path'),{marked}=require('marked'),{chromium}=require('playwright');
const root=path.dirname(__dirname),rfile=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const wfile=(f,t)=>fs.writeFileSync(path.join(__dirname,f),t);
const E=JSON.parse(rfile('原始摘录.json')),F=JSON.parse(rfile('家庭答复.json')),periph=JSON.parse(rfile('周边摘录.json'));
const raw=[],sizes=[146,204,247,233,218,152],batches=[],locs=['汀石里','竹笛湾','栖砚庭'];
const pad=n=>String(n).padStart(3,'0');
function push(d){raw.push({...d,seq:raw.length+1})}
for(let b=1;b<=6;b++){
 const start=raw.length;let e=E.filter(d=>d.batch===b),p=periph.filter(d=>d.batch===b),fam=F.filter(d=>d.batch===b);
 const a=[];let small=[27,9,18,24,15,21][b-1];
 for(let j=0;j<36;j++){
  let m=j<small,area=m?78:112,price=(m?155:221)+[0,4,-4][j%3],ref='L'+pad(36*(b-1)+j+1);
  let text=['澄湾西片 · '+area+'㎡，房东挂牌 '+price+' 万，房号未公开','【澄湾西片】'+price+'万元，建面'+area+'平方米，挂牌截图','在售速报｜澄湾西片 / 挂牌'+price+'万 / '+area+'平'][j%3];
  a.push({batch:b,ref,source:'房讯摘录 '+ref,text})
 }
 for(let j=0;j<24;j++){
   const ref='D'+pad((b-1)*24+j+1), name=locs[j%(b===1?2:3)],x=1+Math.floor(j/3);
   const txt=['临时车位需登记','大厅更换照明','清洗蓄水池，白天短暂停水','儿童区施工围挡','公告栏今天搬迁','旧衣回收箱迁移','健身区器械维修','垃圾分类点保洁排班'][x-1];
   a.push({batch:b,ref,source:'社区简讯 '+ref,text:`${name}公共区域｜第 ${b} 期，${txt}，摘录点 ${j+1}。`})
 }
 for(let j=0;j<12;j++)a.push({batch:b,ref:'U'+pad((b-1)*12+j+1),source:'收藏夹碎片',text:['这个盘看着还行，名字没截全','“离得蛮近”，图片下面一行看不清','朋友发的，没写哪个区','这份老表格只剩页尾，看不见表头'][j%4]+`（截图片段 ${b}-${j+1}）`});
 // 按确定性置换穿插各来源，E 在每批内部保持接收顺序。显式转发总在原文之后。
 let rows=a.map((d,i)=>[(((i*31+b*13)%72)+.3)/72,d]);
 for(const group of [e,p])group.forEach((d,j)=>rows.push([(j+.2)/group.length,d]));
 rows.sort((a,b)=>a[0]-b[0]);let rest=sizes[b-1]-rows.length-fam.length;
 const copyPool=raw.filter(d=>d.ref.startsWith('P')&&!d.parent);
 let c=0;
 for(const [j,[_,d]] of rows.entries()){
   push(d);if(!d.parent&&/^[PLD]/.test(d.ref))copyPool.push(d);
   let n=Math.floor(rest*(j+1)/rows.length);
   while(copyPool.length&&c<n){
     const base=copyPool[(c*13+b*7)%copyPool.length];
     push({batch:b,ref:'R'+b+'-'+pad(c+1),parent:base.ref,source:['群里转发','收藏副本','中介周报引文','截图重发'][c%4],text:base.text});c++
   }
 }
 fam.forEach(push);
 if(raw.length-start!==sizes[b-1])throw Error('批次对账失败');
 batches.push({batch:b,n:raw.length-start,end:raw.length,dup:raw.slice(start).filter(d=>d.parent).length});
}
const by=new Map(raw.map(d=>[d.ref,d]));
if(raw.length!==1200||by.size!==1200)throw Error('行数或编号');
for(let d of raw){let q=d;while(q.parent){const next=by.get(q.parent);if(!next||next.seq>=q.seq)throw Error('引用顺序 '+d.ref+' '+q.parent);q=next}d.origin=q.ref}
const numDup=raw.filter(d=>d.parent).length,g0=1200-numDup;
function sample(b){
 const rows=raw.filter(d=>d.batch===b&&d.ref.startsWith('L')).map(d=>{
   const m=d.text.match(/(\d+)(?:㎡|平方米|平)/),p=d.text.match(/(\d+)\s*万/);return {area:+m[1],price:+p[1]}
 });
 const mean=a=>a.reduce((s,t)=>s+t.price,0)/a.length;
 return [rows.filter(x=>x.area===78).length,rows.filter(x=>x.area===112).length,mean(rows),mean(rows.filter(x=>x.area===78)),mean(rows.filter(x=>x.area===112))]
}
wfile('来稿流水.json',JSON.stringify(raw,null,2));
console.log(batches,{numDup,g0,E:E.length,P:periph.length,F:F.length},sample(1),sample(2));


const source=id=>by.get('E'+String(id).padStart(2,'0')).text;
function minutes(id){let m=source(id).match(/(\d+)、(\d+)、(\d+) 分钟/);if(!m)throw Error(id);return m.slice(1).map(Number).sort((a,b)=>a-b)}
function derive(b,i){
 let c=minutes(31+2*i),h=minutes(32+2*i),l=minutes(b===6&&!i?57:41+i),q=+source(i+44).match(/(\d+) 分钟/)[1],
 p=+source(48+i).match(/总支出 (\d+) 万/)[1];
 let m=c[1]*5+h[1]*3,w=m+2*l[1]+q,s=354-w-3*(p-300);
 let range=[2,0].map(j=>354-c[j]*5-h[j]*3-l[j]*2-q-3*(p-300));
 return {name:locs[i],p,c,h,l,q,m,w,s,range,pass:l.every(v=>v<=15)&&p<=330};
}
const res=[5,6].map(b=>locs.map((_,i)=>derive(b,i)));
console.log(res.map(rr=>rr.map(({name,p,m,w,s,range,pass})=>({name,p,m,w,s,range,pass}))));
console.log('非模板的转引',E.concat(periph).filter(a=>a.parent).map(d=>[d.ref,d.parent]),'扩写',raw.filter(d=>d.ref[0]==='R').length);
console.log('话题总量', ['蒲叶汇','车位','晚班','D 口'].map(k=>{const h=raw.filter(d=>d.batch<=3&&d.text.includes(k));return[k,h.length,new Set(h.map(d=>d.origin)).size]}));
console.log([1,2,3,4,5,6].map(b=>[b,...['E','P','R','F'].map(x=>raw.filter(d=>d.batch===b&&d.ref[0]===x).length)]));
const I='#162F43',A='#007F75',B='#B45B17',C='#535BB2',R='#BE4640',M='#516779',L='#D4DFE6',H='#F0F5F7',W='#FFFFFF',U='#DFEEE9',O='#FCF0E4',V='#EBEDFC',P='#FBECE9',colors=[A,B,C],light=[U,O,V];
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const figs=[];
let z;
function t(x,y,s,size=22,c=I,w=500,anchor='middle'){z+=`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${c}" font-size="${size}" font-weight="${w}">${esc(s)}</text>`}
function rect(x,y,w,h,f=H,r=8,sc='none',sw=1){z+=`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" stroke="${sc}" stroke-width="${sw}"/>`}
function ln(x,y,X,Y,c=L,w=2,d=''){z+=`<line x1="${x}" y1="${y}" x2="${X}" y2="${Y}" stroke="${c}" stroke-width="${w}" stroke-dasharray="${d||'none'}"/>`}
function ar(x,y,X,Y,c=M,w=2.5,d=''){ln(x,y,X,Y,c,w,d);let a=Math.atan2(Y-y,X-x);for(let k of [-.56,.56])ln(X,Y,X-12*Math.cos(a+k),Y-12*Math.sin(a+k),c,w)}
function dot(x,y,r=8,c=A,sc=W,sw=2){z+=`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${sc}" stroke-width="${sw}"/>`}
function poly(ps,f,stroke='none',width=1){z+=`<polygon points="${ps.map(q=>q.join(',')).join(' ')}" fill="${f}" stroke="${stroke}" stroke-width="${width}"/>`}
function mark(x,y,v,c,r=9){if(v===1)poly([[x,y-r],[x+r,y],[x,y+r],[x-r,y]],c,W,1.4);else if(v===2)rect(x-r,y-r,r*2,r*2,c,1,W,1.5);else dot(x,y,r,c)}
function tag(x,y,w,s,c=A,bg=U,size=21){rect(x-w/2,y-24,w,40,bg,8);t(x,y+4,s,size,c,700)}
function cell(x,y,w,h,s,k,c=A,bg=U){rect(x,y,w,h,bg,11);t(x+w/2,y+h/2-4,s,23,c,700);t(x+w/2,y+h/2+26,k,19,I)}
function fig(id,title,cap,draw,height=440){
  z='';rect(0,0,1040,height,W,0);rect(0,0,8,72,A,0);t(32,46,'图 '+id,22,A,700,'start');t(124,47,title,28,I,700,'start');t(1008,45,'择境  /  虚构案例',17,M,500,'end');ln(32,74,1008,74);
  draw();
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="${height}" viewBox="0 0 1040 ${height}" style="font-family:'Microsoft YaHei','Noto Sans SC',sans-serif;font-variant-numeric:tabular-nums" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title><desc>${esc(cap)}</desc>${z}</svg>`;
  figs.push({id,title,cap,svg,height});
}
function block(x,y,w,h,d,c,bg){
  poly([[x,y],[x+w,y],[x+w,y-h],[x,y-h]],bg,c,1.6);
  poly([[x+w,y],[x+w+d,y-d*.58],[x+w+d,y-h-d*.58],[x+w,y-h]],c);
  poly([[x,y-h],[x+d,y-h-d*.58],[x+w+d,y-h-d*.58],[x+w,y-h]],W,c,1.6);
  for(let j=1;j<h/20;j++)for(let i=10;i<w-7;i+=17)rect(x+i,y-j*18-2,8,7,c,1);
}
function doc(x,y,c,fill){rect(x,y,68,80,fill,5,c,2);[16,32,48,64].forEach((n,i)=>ln(x+11,y+n,x+(i===3?37:57),y+n,c,3))}
function mode(a,b,c){return [a,b,c].map((s,i)=>[s,colors[i],light[i]])}

async function drawCharts(){
  const browser=await chromium.launch({channel:process.env.DS_CHROME||'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1040,height:600},deviceScaleFactor:1.6});
    await page.setContent('<style>body{margin:0}svg{display:block}</style><main></main>');
    for(const f of figs){
      const issues=await page.evaluate(async svg=>{
        document.querySelector('main').innerHTML=svg;await document.fonts.ready;
        const texts=[...document.querySelectorAll('text')],boxes=texts.map(t=>t.getBoundingClientRect()),h=document.querySelector('svg').getBoundingClientRect().height;
        const issues=[];
        boxes.forEach((b,i)=>{if(b.right>1037||b.bottom>h-1||b.left<2)issues.push('边界 '+texts[i].textContent);boxes.slice(0,i).forEach((a,j)=>{
          if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>4)issues.push(texts[i].textContent+'/'+texts[j].textContent)
        })});return issues;
      },f.svg)
      if(issues.length)console.log(f.id,issues);
      await page.screenshot({path:path.join(__dirname,f.id+'.png'),clip:{x:0,y:0,width:1040,height:f.height}})
    }
  }finally{await browser.close()}
}


const seq=batches.map(d=>d.end);
function axisRow(x,y,s,e,c=A){ln(x,y,x+e,y,c,14);t(x+e+15,y+8,s,21,c,700,'start')}
fig('01','没有评分表的第一天，系统先知道什么？','这家人只说要在武汉自住。此时能提取对象、观察和说话者，尚无依据给三分钟这样的数字定价值。',()=>{
  const items=[['E01','房源页','汀石里 7 栋 902'],['E02','视频字幕','D 口走到东门 3 分钟'],['E05','语音备忘','两个人朝不同方向上班'],['P05','探店评论','听说蒲叶汇十一开业'],['E06','旧帖','一期靠货场，晚上有声音']];
  
  items.forEach(([id,s,v],i)=>{let y=129+i*56;tag(84,y,86,id,M,H,18);t(164,y+5,s,19,M,500,'start');t(277,y+5,v,21,I,600,'start');ln(44,y+25,515,y+25,L,1)});
  ar(530,241,598,241,M);rect(618,100,389,293,H,13);t(646,142,'可以保留',21,A,700,'start');t(646,184,'人、地点、来源、发生条件',22,I,600,'start');ln(642,219,972,219,L);t(646,262,'尚不能确定',21,B,700,'start');t(646,304,'在意什么？哪些不能妥协？',21,I,600,'start');t(646,348,'如何比较？谁更适合？',21,I,600,'start');
},424)
fig('02','同一句“三分钟”，传播一次就换了终点','E02 只记录白天从出站口到东门。E03 里的“到家”扩大了范围，仍没有东门到 7 栋的时间。',()=>{
  tag(165,128,218,'E02　原视频',A,U);ar(284,124,440,124,M);tag(561,128,209,'E03　姨妈转发',C,V);t(867,131,'同一个来源',21,M,700);ln(49,182,984,182);
  t(118,246,'鹭汊站 D 口',22,I,700);rect(78,268,81,67,I,6);t(119,315,'D',36,W,700);ln(180,303,506,303,A,6);t(342,273,'15:00 实拍 · 3 分钟',21,A,700);dot(182,303,9,A);dot(501,303,9,A);
  rect(539,254,15,86,M,2);rect(611,254,15,86,M,2);ln(538,255,625,255,M,9);t(581,229,'东门',21,I,700);
  ln(649,303,838,303,B,4,'10 7');t(741,274,'还要多久？',21,B,700);block(862,338,83,104,28,C,V);
  t(907,386,'7 栋门厅',21,I,700);t(582,384,'一期与二期还需核对',18,M);
},420)
fig('03','候选可以从一条买菜回帖里出现','E12 提供新小区名称，E13 说明这家人的生活习惯，E14 才带来可追踪的具体户。E15 的异地同名图不能合并。',()=>{
  cell(40,108,237,92,'E12　买藕的回帖','武汉 · 栖砚庭');cell(40,270,237,92,'E13　家庭便签','周末买菜，不开车',C,V);
  ar(292,154,395,205,A);ar(292,316,395,250,C);cell(407,174,236,110,'新问题','从家走到菜场多久？',I,H);
  ar(656,205,760,146,A);cell(772,97,236,94,'E14　房源卡','武汉 · 5 栋 1103');
  ln(656,252,760,314,M,2,'7 5');ln(697,269,719,297,R,4);ln(719,269,697,297,R,4);cell(772,266,236,94,'E15　物业图片','襄阳 · 同名，分开',R,P);
},397)
fig('04','同片区挂牌均值多了 33 万，哪里变了？','按面积重新分组，两个面积组的均价都没变。变化来自样本结构。挂牌记录没有变成可比成交证据。',()=>{
  tag(287,129,308,'78 ㎡ · 组内均价 155 万',A,U,19);tag(660,129,315,'112 ㎡ · 组内均价 221 万',C,V,19);
  [1,2].forEach((b,i)=>{const [n,l,avg]=sample(b),y=204+104*i;t(97,y+16,'第'+b+'批',22,I,700);
    for(let j=0;j<36;j++)rect(167+18*j,y,15,33,j<n?A:C,2);
    t(167+9*n,y+64,n+' 条',18,A,700);t(167+18*n+9*l,y+64,l+' 条',18,C,700);
    t(916,y+26,avg.toFixed(1)+' 万',24,I,700)
  });t(916,171,'混合均值',18,M)
},413)
fig('05','三个孤立的事实，第一次连成同一个问题','共同的连接点是阿衡、普通晚班和汀石里二期东门。一次获准通过与每天都能凭住户卡通过是两个命题。',()=>{
  [['E16　平面图','7 栋可查东门与南门'],['E21　排班','周二、四约 22:35 出站'],['E23　门岗照片','东门写着 22:00 关闭']].forEach(([s,k],i)=>{let x=44+i*337;cell(x,100,278,85,s,k,colors[i],light[i]);ar(x+139,192,520+(i-1)*126,250,M)});
  tag(520,287,547,'普通住户在晚班后能独自经东门回家吗？',I,H);
  ar(205,388,363,321,B);ar(827,388,684,321,C);
  t(199,417,'E25  确实走通，6 分钟',21,B,700);t(817,417,'E24  认识保安就好说',21,C,700)
},453)
fig('06','哪些事值得问家庭，不能由热度决定','前 597 条按字面检索并沿已知转载链折叠。同一条证据可涉及多个词。来源原点数仍不等于独立事件数。',()=>{
 const xs=['车位','蒲叶汇','晚班'];t(345,126,'含词条数',20,M,700);t(680,126,'来源原点',20,M,700);t(910,126,'如何处置',20,M,700);
 xs.forEach((key,i)=>{let rows=raw.filter(d=>d.seq<=597&&d.text.includes(key)),n=rows.length,k=new Set(rows.map(d=>d.origin)).size,y=185+82*i;
 t(91,y+7,key,22,I,700);axisRow(181,y,n,5.8*n,M);axisRow(592,y,k,5.8*k,A);
 tag(909,y,182,['家庭暂不关心','追溯到一条传闻','直接问当事人'][i],[M,B,A][i],[H,O,U][i],19)
 })
},409)
fig('07','先问不能接受什么，再问怎样交换','四条答复在收到正式计时和总支出之前加入。阈值与比例只属于这个虚构家庭。',()=>{
  cell(42,114,284,90,'硬条件一','总支出不超过 330 万',I,H);cell(42,265,284,90,'硬条件二','正常独行，夜路 ≤ 15 分',I,H);
  ar(340,166,453,212,A);ar(340,300,453,251,A);tag(526,237,132,'均通过');ar(599,233,667,233,A);
  cell(678,106,326,96,'每周可比较的时间','5 次早行 ＋ 3 次早行',C,V);
  t(840,244,'＋ 2 次晚归 ＋ 1 次买菜',20,C,700);ln(685,272,1003,272);t(840,312,'多花 10 万 ⇄ 每周省 30 分',21,A,700);t(840,350,'1 万对应每周 3 分钟',19,M);t(211,408,'未知先核实，超限先放下',20,B,700);
},442)
fig('08','同一次六分钟实测，后来为什么失去代表性？','同一站口、同一栋，变化的是入口使用条件。此时还未拿到南门耗时，不可以推算它要走多少分钟。',()=>{
  ['调试夜 · E25 / E38','普通晚班 · E37'].forEach((s,i)=>{let dx=i*498,xx=n=>dx+n;
    t(xx(268),126,s,22,I,700);if(i)ln(519,99,519,404,L);
    rect(xx(60),209,66,52,I,6);t(xx(93),245,'D',26,W,700);t(xx(97),188,'22:35',19,I,700);
    let col=i?L:A;ln(xx(126),236,xx(378),236,col,5,i?'7 5':'');rect(xx(228),211,13,50,col,2);rect(xx(248),211,13,50,col,2);
    t(xx(241),190,i?'东门关闭':'东门临开',20,i?R:A,700);
    if(i){ln(xx(226),217,xx(264),255,R,5);ln(xx(264),217,xx(226),255,R,5)}
    block(xx(386),255,69,83,20,C,V);t(xx(425),291,'7 栋',20,C,700);
    let v=i?B:L;ln(xx(93),260,xx(93),328,v,3);ln(xx(93),328,xx(355),328,v,3);ar(xx(355),328,xx(390),264,v,3);
    tag(xx(235),330,112,'南门',i?B:M,i?O:H,19);t(xx(265),399,i?'常规可走，耗时还未知':'确实走了 6 分钟',21,i?B:A,700);
  })
},434)
fig('09','两个人讲述的是不同优势，合起来几乎打平','小岑早上出门 5 次，阿衡早上出门 3 次。只算早行，三个方案每周相差最多 1 分钟。',()=>{
 tag(293,122,216,'小岑 · 每周 5 次',A,U,20);tag(616,122,218,'阿衡 · 每周 3 次',C,V,20);t(918,128,'每周小计',19,M,700);
 res[0].forEach(({name,c,h,m},i)=>{let y=182+77*i;t(101,y+29,name,23,I,700);
 let l=c[1]*5*2.24,r=h[1]*3*2.24;rect(182,y,l,43,A,3);rect(182+l,y,r,43,C,3);
 t(182+l/2,y+29,`${c[1]} × 5 = ${c[1]*5}`,21,W,700);t(182+l+r/2,y+29,`${h[1]} × 3 = ${h[1]*3}`,21,W,700);
 t(918,y+29,m+' 分钟',22,I,700)})
},420)


fig('10','先看夜路能否通过，三次实测逐个保留','图中每个点是一次普通晚班走路的实测。三次都在同一侧时，判断不依赖选哪次作典型值。',()=>{
 const xx=n=>181+34*n;rect(181,148,510,243,U,0);rect(691,148,298,243,P,0);
 t(329,120,'正常独行可接受',21,A,700);t(855,120,'超出上限',21,R,700);
 ln(xx(15),135,xx(15),400,R,3);
 for(let n of [0,5,10,15,20])t(xx(n),425,n,19,M);
 t(979,425,'分钟',18,M);
 res[0].forEach(({l,name},i)=>{let y=191+81*i;t(95,y+6,name,22,I,700);ln(185,y,985,y,L,2);
 l.forEach((p,j)=>{dot(xx(p),y,j===1?10:7,i?A:R);t(xx(p),y-18,p,17,I,600)})})
},454)
fig('11','少花 18 万，能否抵过每周多走的 1 分钟？','只比较已过门槛的两套。把家庭的局部交换比例外推到 18 万，才得到 53 分的差距。先复查谁并不依赖这个精确分值。',()=>{
  t(521,124,'每周纳入比较的时间',21,M,700);
  for(let i=1;i<=2;i++){let y=172+(i-1)*75,q=res[0][i];t(96,y+6,q.name,22,I,700);
    t(384,y+6,`${q.m} + ${2*q.l[1]} + ${q.q} = ${q.w} 分钟`,22,I,700);
    t(722,y+6,q.p+' 万',21,M,700);tag(922,y,124,(q.s>0?'+':'−')+Math.abs(q.s)+' 分',i===1?A:C,i===1?U:V)}
  ln(46,295,994,295);t(523,340,'竹笛湾相对栖砚庭',21,M,700);t(520,394,'时间差  −1     ＋     支出差  +54     ＝     综合差  +53',25,A,700)
},432)
fig('12','同一扇门，哪一天开始允许重新比较？','一张读卡器照片只触发跟踪。新公告给条件，验收确认启用，之后的普通住户实测才补齐时间。',()=>{
  const row=[['2—3 日','群里转发','以后通宵？','仍是传言'],['4 日','物业发公告','计划延至 23 点','等待生效'],['8 日','验收完成','住户卡可用','耗时未知'],['18 日','三次正常复走','6、7、8 分钟','恢复比较'],['19 日','23:12 出站','南门走 22 分钟','另列晚点风险']];
  ln(111,221,928,221,M,3);row.forEach(([d,s,v,k],i)=>{let x=117+i*201,c=[M,B,B,A,R][i];t(x,132,'次月 '+d,20,M,600);t(x,181,s,21,I,700);dot(x,221,11,c);t(x,277,v,19,I,600);tag(x,342,176,k,c,[H,O,O,U,P][i],19)})
},393)
fig('13','资格恢复之后，为什么仍是第二位？','以家庭参照为零点，按局部比例试算。绿色为节约的时间，橙色为超出参照支出的等值时间，相加得到右侧分数。',()=>{
  t(274,121,'相对 300 万的支出差',20,B,700);t(697,121,'相对 354 分钟的时间差',20,A,700);t(943,121,'取舍分',20,M,700);ln(535,147,535,399,M,2);
  res[1].forEach(({name,p,w,s},i)=>{let y=200+i*76,cost=3*(p-300),time=354-w; t(95,y+7,name,21,I,700);rect(535-4.4*cost,y-14,4.4*cost,28,B,3);rect(535,y-14,4.4*time,28,A,3);t(519-4.4*cost,y+8,'−'+cost,22,B,700,'end');t(552+4.4*time,y+8,'+'+time,22,A,700,'start');tag(943,y,108,(s>0?'+':'−')+Math.abs(s),s>0?A:I,s>0?U:H,23)})
},424)
fig('14','下一次观察，最可能在哪儿推翻结论？','若竹笛湾两个晨间时间同时接近样本里较慢的一端，比较结果会变。虚线代表组合试算，不能据此推算发生概率。',()=>{
 const xx=v=>226+(v+20)*18.4;
 t(570,120,'比较分（越高越优）',20,M,700);
 for(let v of [-20,-10,0,10,20]){ln(xx(v),161,xx(v),375,L,2);t(xx(v),408,v,18,M)}
 ;[['汀石里',-2,'常规'],['竹笛湾',14,'常规'],['竹笛湾',-5,'较慢组合']].forEach(([s,k,p],i)=>{let y=187+79*i,c=i===0?C:i===1?A:B;t(97,y+5,s,22,I,700);t(97,y+31,p,18,M);ln(xx(0),y,xx(k),y,c,8);dot(xx(k),y,9,c);
 t(xx(k)+(k>0?18:-18),y+8,(k>0?'+':'−')+Math.abs(k),22,c,700,k<0?'end':'start')});
 ar(xx(14),281,xx(-5),323,B,2,'6 5');t(801,337,'早行多 19 分钟',19,B,700)
},443)
fig('15','六批资料的累积，何时能回答哪种问题？','灰色表示缺少必要条件。第三批后才有家庭认可的衡量方法。第五批才开始比较，第六批重新检查旧结论。',()=>{
 const rows=[['候选对象','2 套','3 套','3 套','3 套','3 套','3 套'],['晚归关系','—','旧家经历','发现冲突','确认权限','计时到位','规则更新'],['家庭边界','—','有线索','已确认','保持','保持','保持'],['可计算内容','—','样本结构','公式待值','早行小计','首次比较','局部重算'],['合理行动','保留出处','查新区域','问家庭','查夜路','先查竹笛湾','保留汀石里']];
 seq.forEach((n,i)=>t(275+132*i,121,n+' 条',18,M,700));
 rows.forEach(([key,...ss],j)=>{let y=168+j*60;t(114,y+7,key,21,I,700);ss.forEach((s,i)=>{const f=s==='—'?H:(j===4||j===3)&&i>=4?U:i>=2?V:O;tag(275+132*i,y,125,s,f===U?A:f===V?C:f===H?M:B,f,17)})})
},457)
fig('16','拿掉一条关键依据，模型会在哪里停下？','先固定在第五批末，再分别做四个删减实验。真正的依赖会改变能说的话，冗余的转载不会。',()=>{
 const entries=[['移除所有转载','原始视频和通知仍在','资格与分数不变'],['移除 F01','不知道 15 分钟是否为底线','不能据此排除汀石里'],['移除 F03','少花 18 万与多用 1 分钟','保留取舍，不排唯一第一'],['移除 E52','试走卡权限是否等同住户？','核对后再确认常规耗时']];
 entries.forEach(([a,b,c],i)=>{let y=136+i*79;tag(148,y,219,a,i===0?A:B,i===0?U:O,20);ar(274,y,322,y,M);t(494,y+6,b,19,I,600);ar(653,y,703,y,M);t(853,y+6,c,20,i===0?A:I,700)})
},436)
if(!process.argv.includes('--text'))drawCharts().catch(e=>{console.error(e);process.exitCode=1});
const md=rfile('从零开始的完整案例.md').replace(/\r/g,'');
const chunks=md.split('\n## ').slice(1);
const cards=[
['从一条转发开始','现在只需要问原话里的起点和终点。别急着给“近”打分。','谁会在什么时候走这条路？',['E01','E02','E03','E05','E06','E09']],
['新候选从哪来','这次意外的发现，来自一条没有提到买房的回帖。','当家人的作息不同，白天拍到的近路还算数吗？',['E12','E13','E14','E15','E16','E19','E20']],
['产生一个新指标','排班、地图、告示和一次与经纪人同行的经历，第一次连在一起。','要区分门禁失效、住户例外、当晚特例，应该找哪份材料？',['E20','E21','E22','E23','E24','E25','F01','F02','F03','F04']],
['留下反证','一件亲历可以是真的，从它得出的日常判断却可能不成立。','三条路径用时还不知道，足够给家庭排出第一名吗？',['E31','E32','E33','E34','E35','E36','E37','E38','E39','E40']],
['第一次比较','三套都能核价，三处都有夜路实测。先过门槛，再谈取舍。','一项条件改变时，曾经出局的对象应该怎么回来？',['E41','E42','E43','E44','E45','E46','E47','E48','E49','E50','E52']],
['新证据到来','同一座小区，同一家庭，同一套取舍规则。只更新真的发生变化的关系。','如果抽掉关键材料，模型还能说出哪些结论？',['E53','E54','E55','E56','E57','E58','E59','P50']],
['回放与撤证','看一条关系在不同阶段怎样从线索变成可用的判断，哪些内容从始至终都未知。','回到前面任一批，检查当时是否有足够的依据。',['E02','E16','E21','E25','E37','E52','E57','F01','F03']]
];
const htmlize=s=>marked.parse(s).replace(/<table>/g,'<div class="overflow"><table>').replace(/<\/table>/g,'</table></div>').replace(/([EPFL]\d{2,3})(?!\d)/g,(id)=>by.has(id)?`<button class="cite" data-id="${id}">${id}</button>`:id);
const intro=htmlize(chunks[0].split('\n').slice(1).join('\n'));
const illustrations=Object.fromEntries(figs.map(f=>[f.id,f]));
const labels=['第 1 批','第 2 批','第 3 批','第 4 批','第 5 批','第 6 批','回放'];
function linkMap(i){
 const j=Math.min(i,5);
 const state=[
 ['只有白天片段','目标户主要入口未知','待核','时段未知','缺少权限与门内路段','E02','E09'],
 ['总平面图画出双门','旧家晚归经历另存','路径待核','晚班','不能从旧住处推断新住处','E16','E20'],
 ['22:00 后疑似关闭','当晚有人帮忙，6 分钟','待核','22:35 出站','要查正常住户能否进门','E23','E25'],
 ['普通住户夜间不能进','南门通行，步行未测','东门不可用','22:35 出站','先查南门，不给夜路分数','E37','E38'],
 ['东门仍关闭','南门实测 19 / 21 / 20 分钟','夜路超限','22:35 出站','南门典型耗时超出 5 分钟','E41','E52'],
 ['住户开放到 23:00','东门实测 7 / 8 / 6 分钟','恢复资格','22:35 出站','23:12 的另一趟仍有风险','E56','E57']
 ][j],c=j===5?A:j>=3?R:B,shade=j===5?U:j>=3?P:O;
 z='';rect(0,0,1040,368,W,0);t(38,45,'阿衡',22,I,700,'start');ar(100,37,164,37,M);t(188,45,state[3],21,C,700,'start');t(996,45,state[4],21,M,600,'end');ln(36,69,1003,69);
 tag(115,209,166,'鹭汊站 D 口',I,H,20);tag(928,209,160,'7 栋门厅',I,H,20);
 const dash=j<=2?'7 7':'';
 ar(207,192,355,124,c,3,dash);ar(674,124,832,192,c,3,dash);
 cell(364,84,301,88,'二期东门'+(j===0?'？':''),state[0],c,shade);
 if(j===3||j===4){ln(734,134,765,166,R,4);ln(765,134,734,166,R,4)}
 if(j>=1){ar(207,225,355,297,j>=3?A:M,3,dash);ar(674,297,832,225,j>=3?A:M,3,dash);cell(364,251,301,89,'二期南门',['','开放时段未知','通行规则未知','夜间通行，耗时未知','正常刷卡，典型 20 分钟','全天可走，保留备选'][j],j>=3?A:M,j>=3?U:H)}
 tag(514,213,288,state[2],c,shade,20);
 return `<div class="map"><svg style="font-family:'Microsoft YaHei',sans-serif" viewBox="0 0 1040 368" aria-label="第 ${j+1} 批时阿衡与汀石里入口的条件关系" role="img">${z}</svg><div class="relation">${state[1]}　<button class="cite" data-id="${state[5]}">${state[5]}</button> <button class="cite" data-id="${state[6]}">${state[6]}</button></div></div>`
}
function explore(i){
 const n=Math.min(i+1,6);
 return `<details class="graph" ${i===2||i===6?'open':''}><summary>跟踪同一条关系　·　阿衡晚归能否走东门？</summary><label>回看第 <b>${n}</b> 批 <input type="range" min="1" max="${n}" value="${n}" aria-label="查看当前及更早的关系图" ${n===1?'disabled':''}></label>${Array.from({length:n},(_,k)=>`<div class="state" ${k===n-1?'':'hidden'}>${linkMap(k)}</div>`).join('')}<p>虚线表示路线仍待核。连接表示可查的关系，不等于距离或真实地形。</p></details>`
}
function gallery(source,i){
 const [h,...lines]=source.split('\n'),c=cards[i],n=Math.min(i,5);
 const blocks=lines.join('\n').split(/!\[图 (\d+) [^\]]*\]\(\d+\.png\)/);
 let figset='',body=blocks[0];
 for(let j=1;j<blocks.length;j+=2){
   let id=blocks[j],f=illustrations[id];
   body+='\n\n'+blocks[j+1];
   figset+=`<figure><button class="picture" aria-label="放大图 ${id}">${f.svg}</button><figcaption>${f.cap}</figcaption></figure>`;
 }
 const samples=c[3].slice(0,2).map(k=>`<button class="extract" data-id="${k}"><b>${k}　${esc(by.get(k).source)}</b><span>${esc(by.get(k).text)}</span></button>`).join('');
 const extra=i===5?`<div class="outcome"><b>按已约定的局部比例试算，先复查竹笛湾，汀石里恢复为备选。</b><p>若家庭认可将同一交换比例用于 9 万差价，二者相差 16 个取舍分。若不确定，就直接问愿不愿多付 9 万换每周少走 11 分钟。先问极晚班是否也必须达标，再对齐两处的早高峰观察。</p></div>`:'';
 const cases=[
 '东门还没有连到某栋某户。先把缺口留下，不把“三分钟”写成全程。',
 '把同名异地的物业图分开。栖砚庭从一个地名变成需要核查的具体住处。早期均价变化还需按面积分组。',
 '家庭确认预算与独行上限，并给出时间和费用的交换比例。此时只有规则，仍然没有可比的观测值。',
 '汀石里当时只有南门允许普通住户夜间通行。三套的家庭早行每周只差 1 分钟，谁承担通勤却大不相同。',
 '竹笛湾先复查。它比栖砚庭每周多用 1 分钟，却少付 18 万。汀石里普通夜路要走 20 分钟，先放下。',
 '保持 330 万、15 分钟和同一取舍公式不变，只更新东门状态和夜路用时。不能把一次 23:12 的晚点归入 22:35 的普通班。',
 '删除转载不改结果。删除家庭换算答复，就只能比较时间与花费，不能宣布唯一第一。'
 ];
 return `<article id="batch${i+1}" ${i?'hidden':''}>
 <div class="meta">${labels[i]}　 · 　${i<6?'本批 '+batches[n].n+' 条，累计 '+seq[n].toLocaleString('en-US')+' 条':'全程可见 1,200 条'}</div>
 <h2>${h.split('，').slice(1).join('，')||h.split('｜').at(-1)}</h2><p class="lead">${c[1]}</p>
 ${i===0?`<blockquote>“我们打算在武汉买套自住房，看到什么就往里扔。先别问我要一张评分表。”</blockquote><details class="context"><summary>从哪开始？哪些是合成材料？</summary>${intro}</details>`:''}
 ${i<6?`<div class="samples">${samples}</div>`:''}
 <div class="citebar"><span>查原文</span>${c[3].map(s=>`<button data-id="${s}" class="cite">${s}</button>`).join('')}<button class="browse">查看流水</button></div>
 ${explore(i)}
 ${figset}${extra}<div class="finding"><strong>${i<6?'本批能说到哪一步':'复核原则'}</strong><p>${cases[i]}</p></div>
 <details class="detail"><summary>${i===2?'展开指标诞生过程、竞争解释与家庭答复':i===6?'展开审查记录、数据组成与方法限制':'展开完整推演、证据与计算'}</summary><div class="prose">${htmlize(body)}</div></details>
 <footer><p>${c[2]}</p><div><button class="prev" ${i?'':'disabled'}>上一步</button> <button class="next">${i===6?'重新开始':i===5?'回看全程':'接收下一批　→'}</button></div></footer>
 </article>`;
}
const css=`
.graph{background:#fff;border:1px solid var(--line);padding:0 16px;border-radius:12px}.graph label{display:flex;align-items:center;gap:9px;color:var(--m);font-size:15px;white-space:nowrap}.graph input{flex:1;margin:0;accent-color:var(--a);min-width:100px}.graph p,.relation{font-size:14px;color:var(--m)}.relation{margin:8px auto;text-align:center}.map>svg{background:white}
:root{--ink:#173345;--m:#526c7c;--a:#006d64;--line:#d3e0e0;--wash:#eef4f2;--blue:#535bb2;color-scheme:light}
*{box-sizing:border-box}
body{margin:0;color:var(--ink);background:#f4f7f6;font:16px/1.8 "Microsoft YaHei","PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
button,input{font:inherit;color:inherit}
button,summary{cursor:pointer}button{background:#fff;border:1px solid var(--line);border-radius:7px;padding:6px 12px;line-height:1.55}
button:hover{border-color:var(--a)}button:disabled{opacity:.5;cursor:default}
button:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid #bd751b;outline-offset:3px}
a{color:var(--a)}[hidden]{display:none!important}
main{max-width:1160px;margin:auto;padding:30px 28px 72px}
.head{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}
.head span,.meta{font:700 14px/1.5 "Microsoft YaHei",sans-serif;letter-spacing:.05em;color:var(--a)}
h1{font-size:clamp(27px,3.45vw,41px);margin:14px 0 2px;line-height:1.4;letter-spacing:-.02em}
.sub,.lead{color:var(--m);margin:5px 0 17px}
.sub{font-size:15px}
nav{display:grid;grid-template-columns:repeat(7,1fr);gap:7px;position:sticky;top:0;background:#f4f7f6f5;z-index:3;padding:10px 0 15px;border-bottom:1px solid var(--line)}
nav button{text-align:left;min-width:0;border:0;border-top:3px solid #cedad9;background:transparent;padding:8px 6px;border-radius:0;font-size:14px}
nav small{display:block;color:var(--m);font-size:12px;margin-bottom:3px}
nav button.active{background:#dfeee8;border-color:var(--a);color:var(--a);font-weight:700}
article{max-width:935px;margin:26px auto 0;scroll-margin-top:102px}
h2{font-size:clamp(23px,3vw,31px);line-height:1.4;margin:6px 0}
blockquote{margin:10px 0;padding:10px 19px;background:#e3efe9;border-left:3px solid var(--a);font-weight:600}
blockquote p{margin:0}
.samples{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:15px 0}
.extract{text-align:left;padding:12px 16px;font-size:15px;display:flex;flex-direction:column;gap:6px;line-height:1.73}
.extract b{color:var(--a);font-size:13px}
.citebar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:12px 0;color:var(--m);font-size:14px}
.cite,.origin{color:var(--a);border-radius:5px;background:#e6f1ee;border:none;font-weight:bold;font-size:13px;padding:3px 8px;vertical-align:baseline}
.cite:hover,.origin:hover{background:#cae5dc}
.browse{font-size:14px;color:var(--a);padding:3px 8px}
.citebar .browse{margin-left:auto}
figure{margin:20px 0;background:white;border:1px solid var(--line);border-radius:12px;overflow:hidden;break-inside:avoid}
.picture{display:block;padding:0;border:none;width:100%;cursor:zoom-in}
svg{width:100%;height:auto;display:block}
figcaption{padding:14px 23px 18px;color:#355266;border-top:1px solid #e4eceb;line-height:1.75}
.finding,.outcome{background:#e2eee9;padding:16px 22px;margin:18px 0;border-radius:10px}
.finding strong{font-size:14px;color:var(--a)}.finding p,.outcome p{margin:3px 0}
.outcome{background:var(--ink);color:white}.outcome b{font-size:20px}
details{margin:14px 0}summary{font-weight:700;color:var(--a);padding:12px 0}
.context{font-size:14px;margin:6px 0}.context summary{padding:2px 0}
.detail{background:white;border:1px solid var(--line);border-radius:10px;padding:0 20px}
.prose{padding-bottom:14px;overflow-wrap:anywhere}
h3{margin:22px 0 10px;font-size:20px}
.overflow{overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{border-bottom:1px solid var(--line);padding:9px;text-align:left;vertical-align:top;min-width:92px}
th{background:#edf5f2}.prose ul{padding-left:22px}
footer{margin-top:26px;padding:17px 0;border-top:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
footer p{margin:0;max-width:600px;font-weight:700}
.next{background:var(--a);color:white;border-color:var(--a)}
dialog{border:0;border-radius:15px;max-height:90vh;width:min(760px,94vw);max-width:none;padding:18px 24px;color:var(--ink)}
dialog::backdrop{background:#122a3bb5}
.dhead{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:18px}
.dhead button{font-size:14px}input{display:block;padding:9px 12px;border:1px solid var(--line);border-radius:6px;width:100%;margin:12px auto 3px}
#stats,.srcmeta{font-size:13px;color:var(--m)}
#lines{max-height:56vh;overflow:auto}
.row{border-bottom:1px solid var(--line);padding:11px 0}.row p{margin:6px 0}
.row b{color:var(--a)}.row div{font-size:14px}
#view{width:min(97vw,1380px)}#zoom{overflow:auto;margin-top:15px}#zoom svg{min-width:800px}
@media(max-width:850px){main{padding:16px 14px 54px}nav{gap:4px}nav button{font-size:12px}nav button span{display:none}nav small{margin:0;text-align:center}article{margin-top:14px;scroll-margin-top:69px}}
@media(max-width:560px){.samples{grid-template-columns:1fr}body{font-size:15px}figure{margin:13px 0}figcaption{font-size:14px;padding:10px 13px}nav{gap:3px}nav button{padding:9px 0}nav small{font-size:11px}.sub,.lead{font-size:14px}.detail{padding:0 13px}main{padding:14px 10px 48px}dialog{padding:13px}.dhead{font-size:16px}}
@media print{body{background:white}.head button,nav,footer,.citebar,dialog{display:none}article[hidden]{display:block!important}article{break-before:page}article:first-of-type{break-before:auto}figure,table tr{break-inside:avoid}.detail{border:0}.cite{background:transparent;color:inherit;padding:0}}
`


function init(rows,seq){
 const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
 all('.graph').forEach(box=>{let r=box.querySelector('input');r.oninput=()=>{box.querySelector('b').textContent=r.value;box.querySelectorAll('.state').forEach((st,i)=>st.hidden=i+1!==+r.value)}});
 const g=q('#log'),view=q('#view'),articles=all('article'),nav=all('nav button'),search=q('#query'),container=q('#lines'),stats=q('#stats');
 let chapter=0,step=1;
 const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 function setChap(i,scroll=true){
   chapter=i;step=Math.min(6,i+1);articles.forEach((n,j)=>n.hidden=i!==j);
   nav.forEach((n,j)=>{n.classList.toggle('active',i===j);n.setAttribute('aria-current',i===j?'step':'false')});
   if(scroll){articles[i].scrollIntoView({block:'start'});history.replaceState(null,'','#batch'+(i+1))}
   q('#label').textContent='查阅来稿 · '+seq[step-1].toLocaleString('en-US');
 }
 nav.forEach((n,i)=>n.onclick=()=>setChap(i));all('.next').forEach(el=>el.onclick=()=>setChap((chapter+1)%7));
 all('.prev').forEach(el=>el.onclick=()=>setChap(Math.max(chapter-1,0)));
 function drawList(){
  let str=search.value.trim().toLowerCase();
  const visible=rows.filter(d=>d.batch<=step);const orig=visible.find(d=>d.ref.toLowerCase()===str);
  let set=orig?[orig]:visible.filter(d=>[d.ref,d.text,d.source,d.parent||''].some(x=>x.toLowerCase().includes(str)));
  stats.textContent=`截至第 ${step} 批，${visible.length} 条中命中 ${set.length} 条。可点引用号向上追溯。`;
  container.innerHTML=set.map(d=>`<div class="row"><div><b>${d.ref}</b>　${esc(d.source)}</div><p>${esc(d.text)}</p><div class="srcmeta">第 ${d.batch} 批 · 流水 ${d.seq}　${d.parent?`转自 <button class="origin" data-id="${d.parent}">${d.parent}</button>　原点 <button class="origin" data-id="${d.origin}">${d.origin}</button>`:'未标出更早来源'}</div></div>`).join('');container.scrollTop=0
 }
 function show(s=''){search.value=s;drawList();if(!g.open)g.showModal()}
 document.addEventListener('click',e=>{let el=e.target.closest('[data-id]');if(el)show(el.dataset.id)});
 search.oninput=drawList;all('.browse').forEach(el=>el.onclick=()=>show());all('.close').forEach(el=>el.onclick=()=>el.closest('dialog').close());
 all('.picture').forEach(el=>el.onclick=()=>{q('#zoom').innerHTML=el.innerHTML;view.showModal()});
 for(const d of [g,view])d.addEventListener('click',e=>{if(e.target===d)d.close()});
 const pos=Number(location.hash.slice(6));setChap(pos>=1&&pos<=7?pos-1:0,false);
 let saved;window.addEventListener('beforeprint',()=>{saved=all('details').map(d=>d.open);all('details').forEach(d=>d.open=true)});
 window.addEventListener('afterprint',()=>all('details').forEach((d,i)=>d.open=saved[i]));
}
const nav=cards.map((d,i)=>`<button aria-label="${labels[i]} · ${d[0]}"><small>${labels[i]}</small><span>${d[0]}</span></button>`).join('');
const out=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>择境｜从没有指标到第一次有依据的选择</title><style>${css}</style></head>
<body><main><div class="head"><span>择境　/　DECISPHERE　　研究案例</span><button id="label" class="browse">查阅来稿</button></div>
<h1>1,200 条资料，怎样变成一个选择？</h1>
<p class="sub">武汉自住购房 · 合成案例，含模板记录及转载。点编号查原话，点图放大。每批都能回看当时的关系与完整推演。</p>
<nav aria-label="按批次打开">${nav}</nav>${chunks.slice(1).map(gallery).join('\n')}</main>
<dialog id="log" aria-label="当时收到的材料"><div class="dhead"><strong>当时可见的来稿</strong><button class="close">关闭 ×</button></div><input type="search" id="query" placeholder="按编号、来源或关键词查找，清空可看全部" aria-label="查找已收到的资料"/><p id="stats" aria-live="polite"></p><div id="lines"></div></dialog>
<dialog id="view" aria-label="放大插图"><div class="dhead"><b>研究插图</b><button class="close">关闭 ×</button></div><div id="zoom"></div></dialog>
<script>(${init.toString()})(${JSON.stringify(raw).replaceAll('<','\\u003c')},${JSON.stringify(seq)});</script></body></html>`;
fs.writeFileSync(path.join(root,'择境案例·从零开始.html'),out);
console.log('逐批图解就绪',chunks.length-1,figs.length,raw.length)
