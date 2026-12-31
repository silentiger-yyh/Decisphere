<!doctype html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; img-src data:; base-uri 'none'; form-action 'none';">
<title>择境 · 购房决策</title>
<style>
:root{--pine:#123a3b;--ink:#203a3a;--sea:#076d5c;--bg:#f6f7f4;--paper:#fff;--dim:#566c69;--line:#d8e2de;--wash:#e9f5ef;--rust:#a44a1a;--light:#fcf0e3;--subtle:#f1f4f2;--serif:"Noto Serif SC","Songti SC","SimSun",serif}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.65 "Segoe UI","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}button,input,select,textarea{font:inherit;color:inherit;accent-color:var(--sea)}button,select{cursor:pointer}button,select,input:not([type=range]),textarea{border:1px solid #c6d6d0;border-radius:8px;background:var(--paper);padding:8px 13px;min-height:40px}button{font-weight:600;font-size:14px;transition:background .15s}button:hover{background:var(--subtle)}button[disabled]{opacity:.5;cursor:default}button:focus-visible,select:focus-visible,input:focus-visible,textarea:focus-visible,summary:focus-visible{outline:3px solid #df895c;outline-offset:3px}button.prime{background:var(--sea);color:white;border-color:var(--sea)}button.prime:hover{background:#025548}h1,h2,h3,p{margin:0}h1{font-family:var(--serif);font-size:clamp(26px,3vw,37px);line-height:1.45;font-weight:680;letter-spacing:.01em}h2{font-size:18px;font-weight:650}h3{font-size:15px}small,.small{font-size:13px;line-height:1.65;color:var(--dim)}button.sub{padding:4px 10px;min-height:33px;color:var(--sea);font-size:13px}a{color:var(--sea)}[hidden]{display:none!important}
.wrap{max-width:1304px;padding:0 42px;margin:auto}.flex{display:flex;flex-wrap:wrap;gap:9px;align-items:center}.across{justify-content:space-between}
header{background:var(--pine);color:#f8fffd;padding:15px 0}header .logo{display:flex;align-items:center;gap:11px}header b{font-family:var(--serif);font-size:24px;letter-spacing:3px}header .eng{font-size:11px;letter-spacing:2px;font-weight:600;color:#c5e7dc}header .scope{color:#aed7cd;border-left:1px solid #648380;padding-left:16px;margin-left:8px;font-size:14px}header button,header select{background:#214849;border:1px solid #517370;color:white;font-size:14px}header button:hover{background:#295354}header option{color:var(--ink);background:white}main{padding-top:28px!important;padding-bottom:38px!important}.intro{margin-bottom:20px}.intro p{margin-top:6px}.eyebrow{font-size:12px;font-weight:600;letter-spacing:1px;margin-bottom:6px;color:var(--sea)}
.switch{display:inline-flex;flex-wrap:wrap;border:1px solid var(--line);background:#eaf0ec;padding:3px;border-radius:11px;gap:2px}.switch button{border:0;background:transparent;color:var(--dim);font-size:13px;line-height:1.4;min-height:44px;padding:4px 16px}.switch button[aria-pressed=true]{box-shadow:0 1px 4px #193f3d20;background:white;color:var(--sea)}.switch button span{display:block;font-weight:450;font-size:12px;margin-bottom:2px}
.surface{background:var(--paper);border:1px solid var(--line);border-radius:15px;box-shadow:0 2px 4px #0c302f03;min-width:0}
#guide{padding:13px 18px;margin-bottom:14px;background:#faf6ee;border-left:3px solid var(--rust);font-size:14px}
#filters{padding:16px 22px 12px;margin-bottom:18px}.sliders{display:grid;grid-template-columns:1fr 1fr 1fr;gap:34px}.sliders label{min-width:0;display:block}.sliders .top{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;font-weight:550;font-size:14px}.top output{font-size:18px;color:var(--sea);font-weight:650}.sliders input{width:100%;margin:10px 0 6px;height:16px;display:block;cursor:pointer}.scale{display:flex;justify-content:space-between;color:var(--dim);font-size:12px}.under{border-top:1px solid var(--line);margin-top:14px;padding-top:11px}.under button[aria-pressed=true]{border-color:var(--sea);background:var(--wash)}
.grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(350px,1fr);gap:18px;align-items:start}.board{overflow:hidden}.pad{padding:20px 22px}.board .headline{background:#e6f2ed;padding:19px 22px 17px;border-bottom:1px solid #d2e4dd}.headline h2{color:#114e44;font-size:21px;line-height:1.55;font-family:var(--serif);margin-bottom:5px}.headline p{font-size:14px;color:#365853;line-height:1.75}.board .caption{padding:17px 22px 9px;gap:5px}.tag{display:inline-block;white-space:nowrap;padding:3px 9px;border-radius:6px;font-size:12px;font-weight:600;background:var(--subtle);color:#526866}.go{background:var(--wash);color:#086452}.warn{background:var(--light);color:var(--rust)}
#list{padding:0 12px 10px}.home{display:grid;grid-template-columns:minmax(102px,1fr) 78px 80px 59px minmax(110px,1.2fr);align-items:center;gap:8px;padding:12px 10px;width:100%;text-align:left;min-width:0;border:1px solid transparent}.home:not(.labels){background:white;min-height:69px;font-weight:500;border-top-color:#e5ebe9;border-radius:0}.home:not(.labels):hover{background:#f4f8f5}.home[aria-pressed=true]:not(.labels){background:#f0f8f5;border-color:#80b9ab;border-radius:9px}.labels{font-size:12px;color:var(--dim);padding-block:6px}.home b{font-size:15px;word-break:break-word}.home .sid{font-size:12px;font-weight:500;color:var(--dim);display:block}.home .reason{font-size:12px;line-height:1.4;display:block;color:var(--dim);margin-top:4px}.home .v{white-space:nowrap}.score{font-weight:650;color:var(--sea)}.footnote{border-top:1px solid var(--line);padding:13px 22px;background:#f9fbfa}.empty{padding:26px 12px 30px;line-height:1.8;color:var(--dim);font-size:14px}.log{margin-top:16px}.log textarea{display:block;width:100%;resize:vertical;min-height:82px;margin-top:10px;font-size:14px}.log select{font-size:14px}.log p{margin-top:7px}
#info .banner{padding-bottom:14px;border-bottom:1px solid var(--line);margin-bottom:14px}#info h2{font-size:21px;font-family:var(--serif)}.evidence{padding:10px 0;border-top:1px dashed #dce5e0;overflow-wrap:anywhere}.evidence p{font-size:14px;margin-top:5px;color:#264c48}.evidence small{font-size:12px}.evidence b{font-size:13px;color:var(--sea);padding-right:3px}.evidence.old p{color:#657976}.evidence:first-of-type{border:0}.choice{font-size:14px;background:#f0f6f3;border-radius:8px;padding:11px 13px;margin:14px 0}.choice.amber{background:#fcf3e8}.hint{color:var(--rust);font-weight:550;font-size:14px}
.line{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:14px;padding:3px 0}.line b{font-weight:600;text-align:right}.reasonblock{background:#f6f8f6;padding:11px 13px;border-radius:7px;margin-top:9px;font-size:13px}.sum{margin:12px 0 6px;display:flex;align-items:center;gap:5px}.sum span{height:7px}.seg{background:#097568}.seg:nth-child(2){background:#dc8842}.seg:nth-child(3){background:#879fbd}
details{margin-top:9px}summary{cursor:pointer;color:var(--sea);font-weight:600;font-size:14px;padding:9px 0}.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.bottom{margin-top:18px}.bottom p{margin-top:6px}
dialog{border:1px solid var(--line);color:var(--ink);border-radius:16px;width:min(570px,94%);max-height:90vh;padding:22px}dialog::backdrop{background:#09282965}.fields{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px;margin:14px 0}dialog label{font-size:14px}dialog input,dialog textarea,dialog select{display:block;width:100%;margin-top:4px}dialog form{margin-top:10px}dialog textarea{resize:vertical}.full{grid-column:1/-1}#err{color:#a53d13;min-height:22px}.print-only{display:none}
@media(max-width:1100px){.wrap{padding-inline:22px}.grid{grid-template-columns:minmax(0,1.4fr) minmax(320px,1fr)}.home{grid-template-columns:minmax(90px,1fr) 68px 64px 43px minmax(90px,1fr);gap:6px}.pad{padding:18px}}
@media(max-width:940px){.grid{grid-template-columns:1fr}.wrap{max-width:785px}.left{display:contents}.board{order:1}#info{order:2}.log{order:3;margin-top:0}.intro{align-items:flex-start;gap:14px}.sliders{gap:17px}.home{grid-template-columns:minmax(105px,1fr) 80px 80px 50px minmax(118px,1.2fr)}}
@media(max-width:630px){.wrap{padding-inline:13px}header .scope{display:none}header .eng{font-size:10px;letter-spacing:1.1px}header .wrap{gap:9px}header{padding:12px 0}header select{max-width:175px}header button,header select{font-size:13px;padding:6px 10px}header .logo{gap:7px}header b{font-size:22px}main{padding-top:19px!important}.intro{margin-bottom:13px}.switch{display:flex;width:100%}.switch button{flex:1;padding:7px 4px}.sliders{grid-template-columns:1fr;gap:12px}.sliders input{margin:4px 0 0;height:22px}.sliders .top{font-size:13px}.scale{display:none}.under{padding-top:10px}.under .small{width:100%}.under button.sub{font-size:12px;padding:6px 8px;min-height:40px}#filters{padding:15px 15px 12px;margin-bottom:13px}.home{grid-template-columns:1fr 1fr 1fr;gap:5px;padding:11px 8px}.home span:first-child{grid-area:1/1/2/3}.home span:last-child{grid-area:1/3/2/4;text-align:right}.home span.sid{display:inline;margin-left:5px}.home span.v{grid-row:2;font-size:13px}.home .v.score{text-align:right}.home.labels{display:none}.home span.reason{font-size:11px}.board .caption,.board .headline,.pad,.footnote{padding:14px 15px}.board .caption{padding-bottom:6px}.headline h2{font-size:19px}.grid{gap:13px}.log textarea,dialog input,dialog textarea{font-size:16px}dialog{padding:15px}.fields{gap:8px}.bottom{margin-top:13px}}
@media print{.wrap{padding:0}body{background:white;font-size:12px}header{background:white;color:#143c37}.eng,header .scope{color:#374f49!important}header .wrap>div:last-child,.switch,button:not(.home),input[type=range],.scale,.under,.bottom,dialog,.eyebrow{display:none!important}main{padding-top:0!important}.grid{display:block}.pad{break-inside:avoid;box-shadow:none}.board,.log{margin-bottom:12px}.board .headline{background:white}.print-only{display:block}.sliders output{font-size:14px}.home{min-height:auto!important;padding-block:6px}.evidence{break-inside:avoid}}
.headline #change{color:#075448;font-weight:600;margin-top:5px}.home b,.home .sid,.line b,.banner h2,.banner small,.city-item button,.storage,#criteriaHint{overflow-wrap:anywhere;min-width:0}#wlabel .top output{white-space:nowrap}
@media(max-width:630px){#wlabel .scale{display:flex;margin-top:2px}.home .reason{font-size:12px}.home .v{white-space:normal}.home .sid{font-size:11px}#wlabel .top{font-size:13px}}
/* 意向城市 */
#cityBar{gap:10px}.city-label{display:flex;gap:9px;align-items:center;color:var(--sea);font-size:14px;font-weight:600}
.city-label svg{flex-shrink:0}.city-label span{white-space:nowrap}
#citySelect{color:var(--pine);font-size:16px;font-weight:650;min-width:148px;max-width:230px}
#cityBar button{color:var(--sea);min-height:44px}
#cityTitle,#lead,#eheading,.city-summary,#change,#delta,#cityNotice,.sid,.city-name{overflow-wrap:anywhere}
.intro>div:first-child{min-width:0;flex:1 1 400px}.compactUnit{display:none}#defaultText,.intro .small,.city-editor h2,.city-editor p,#criteriaHint{overflow-wrap:anywhere;max-width:100%}
#cityFields .criteria{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:13px 0}
#cityFields .criteria label{border-radius:10px;background:#f6f9f7;padding:10px 14px;display:flex;gap:8px;align-items:center;justify-content:space-between;font-size:14px}
.measure{display:flex;align-items:center;gap:7px;color:var(--dim);font-size:13px}
#cityFields .measure input{font-size:17px;font-weight:600;text-align:right;color:var(--sea);padding:4px 6px;width:92px;min-height:37px;line-height:1.4}
#cityFields .measure input:invalid{border-color:var(--rust)}.criteria label:first-child .measure input{width:111px!important}
#areaRow{display:flex;gap:14px;align-items:baseline}#areaRow>span{flex:none;font-size:13px;color:var(--dim)}
#areas{display:flex;flex-wrap:wrap;gap:5px}
#areas button{min-height:32px;line-height:1.5;border-radius:7px;padding:5px 9px;font-size:13px;font-weight:500;border:1px solid transparent;overflow-wrap:anywhere}
#areas button[aria-pressed=true]{background:var(--wash);color:#075949;border-color:#b1d5c7;font-weight:650}
#areas button:hover{border-color:#8dbdb1}.storage{font-size:13px;color:var(--dim);gap:6px}
.storage input{margin:0;min-height:auto!important;width:16px;height:16px}.storage label{cursor:pointer}
#cityNotice{margin-top:8px;font-size:14px;color:var(--rust)}#cityNotice:empty{display:none}
#cityTools{gap:7px}#cityTools button{padding:6px 11px;min-height:38px;font-size:13px}
#cityTools .plain{background:transparent;border:0;color:var(--dim)}
.city-hero{margin:2px 10px 8px;border-radius:11px;background:linear-gradient(180deg,#fcfdfa,#f1f7f4);overflow:hidden}
.city-hero svg{display:block;width:100%;height:auto}
.step{display:grid;grid-template-columns:30px 1fr;gap:12px;padding:13px 0;border-top:1px solid var(--line)}
.step b{display:block;font-size:14px;margin-bottom:3px}
.step span{width:29px;height:29px;border-radius:50%;background:var(--wash);font-size:13px;display:grid;place-items:center;color:var(--sea);font-weight:650}
.intro-how h2{margin-bottom:12px}.intro-how button{margin-top:9px}
#cityDialog{width:min(470px,94%)}#cityDialog p{margin-top:7px}#cityError{min-height:25px;color:var(--rust);font-size:14px}
#cityDialog form{margin:17px 0}.city-item{border-top:1px solid var(--line);padding:10px 0;font-size:14px}
.city-item .remove-city{border:0;color:var(--rust)}#cityName{font-size:16px}
#editor.city-editor{width:min(625px,94%)}.city-editor .fields{gap:11px 14px}.fields>*{min-width:0}
#editor .triple{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
#editor .checkline{display:flex;align-items:center;gap:8px}#editor .checkline input{width:17px;min-height:0;height:17px;margin:0}
#fields details{margin-top:0}#fields details .fields{margin:4px 0}
@media(max-width:1100px){#cityFields .criteria{gap:9px}#cityFields .criteria label{padding:9px;font-size:13px}}
@media(max-width:940px){.intro>div:first-child{flex-basis:100%}#cityFields .criteria label{display:block}.measure{justify-content:space-between;margin-top:5px}#cityFields .criteria .measure input{width:70%!important}}
@media(max-width:630px){
#cityBar{width:100%;gap:7px}.city-label{flex:1;min-width:0;gap:6px;font-size:13px}.city-label svg{width:16px}
#citySelect{min-width:0;flex:1;max-width:none;padding:6px 5px;font-size:15px}
#cityBar button{font-size:13px;padding:6px 9px;min-height:40px}
#cityFields .criteria{gap:6px;margin:11px 0 12px}#cityFields .criteria label{padding:0;background:white;color:var(--dim);font-size:12px}
#cityFields .criteria .measure input{width:100%!important;padding:6px 5px;font-size:16px;min-width:0;text-align:center}
#cityFields .criteria .measure{gap:0}#cityFields .measure span{display:none}.compactUnit{display:inline}
#areaRow{display:block}#areaRow>span{display:block;margin-bottom:5px;font-size:12px}#areas{gap:4px}
#areas button{font-size:12px;padding:5px 7px;min-height:33px;background:#f6f9f7}
#areas button[aria-pressed=true]{background:var(--wash)}
#cityTools{justify-content:space-between;margin:4px 0 6px}#cityTools .prime{order:-1}#cityTools .plain{padding-inline:4px}#cityTools .plain:disabled{display:none}
.city-tools-wide{width:100%}header .wrap>div:last-child{flex:1 1 auto;justify-content:space-between}header #mode{flex:1;max-width:none;min-width:0}
#editor .triple{gap:7px}#editor .triple label{font-size:12px}#editor input,#editor select{padding-inline:6px;font-size:16px;min-width:0}
.city-editor .fields{gap:9px}#editor textarea{padding:6px 8px}#editor input[type=date]{width:100%;min-width:0}
.city-hero{margin:0 3px 3px}.step{padding:10px 0}.storage{font-size:12px}
}
@media print{#cityBar,.storage,#cityTools,#cityNotice,.city-hero,.intro-how,#areaRow{display:none!important}.under{display:flex!important}#cityFields .criteria label{padding:0;background:transparent}.measure input{border:none!important}}
/*RESEARCH_CSS*/
</style></head>
<body>
<header>
<div class="wrap flex across">
  <div class="logo"><svg viewBox="0 0 36 36" width="35" height="35" fill="none" aria-hidden="true"><g stroke="#a9e0d0" stroke-width="1.6"><circle cx="18" cy="18" r="15"/><ellipse cx="18" cy="18" rx="6.2" ry="15" transform="rotate(36 18 18)"/><path d="M4 22L32 14"/></g><circle cx="24.3" cy="16.1" r="3.4" fill="#f49d63"/></svg><b>择境</b><span class="eng">DECISPHERE</span><span class="scope">购房决策</span></div>
  <div class="flex">
   <select id="mode" aria-label="选择购房项目或练习"><option value="city">我的购房项目</option><option value="demo">澄屿市 · 虚构案例</option><option value="one">任务甲 · 手动练习</option><option value="two">任务乙 · 手动练习</option></select>
   <button id="save">导出复看单</button>
  </div>
</div>
</header>
<main class="wrap">
<div class="flex across intro">
  <div><div class="eyebrow" id="kicker"></div><h1 id="cityTitle">这个周末，先复看哪两套？</h1><p class="small" id="subtitle"></p></div>
  <div class="flex" id="cityBar">
   <label for="citySelect" class="city-label"><svg width="19" height="21" viewBox="0 0 20 22" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="1.7"><path d="M18 9c0 5-8 11.7-8 11.7S2 14 2 9a8 8 0 1 1 16 0Z"/><circle cx="10" cy="9" r="2.7"/></svg><span>意向城市</span><select id="citySelect"></select></label>
   <button id="addCity" aria-haspopup="dialog">＋ 添加城市</button>
  </div>
  <div class="switch" id="stages" role="group" aria-label="选择证据快照"></div>
</div>
<div id="projectNav" hidden>
  <div class="flex across navline">
    <nav aria-label="购房项目" class="flex">
      <button id="libraryTab" aria-pressed="true">资料库 <span id="libraryTotal"></span></button>
      <button id="compareTab" aria-pressed="false">候选比较 <span id="homeTotal"></span></button>
      <button id="familyTab" aria-haspopup="dialog">家庭通勤 <span id="placeTotal"></span></button>
    </nav>
    <div class="flex storage">
      <label class="flex" for="remember"><input type="checkbox" id="remember">本机保存本城资料（明文）</label>
      <span id="storeState" role="status"></span>
    </div>
  </div>
  <div id="cityNotice" role="status"></div>
</div>
<section id="library" hidden aria-label="城市资料库">
  <div class="research-main">
    <form class="surface pad" id="capture">
      <div class="flex across"><h2>收集一条信息</h2><small>可以先不选房源</small></div>
      <textarea rows="3" name="quote" id="captureQuote" aria-label="资料原文或网址" required maxlength="8000" placeholder="粘贴网页链接、聊天原文，或记下刚刚看房的感受…"></textarea>
      <div id="captureMeta" class="meta-fields"></div>
      <details id="moreInfo"><summary>来源、日期与关联候选</summary><div id="captureMore" class="fields"></div></details>
      <div class="flex across submitRow"><small>链接仅保存原文，核实状态由你标记。</small><button class="prime" type="submit">保存资料</button></div>
      <p id="captureError" role="alert" class="formError"></p>
    </form>
    <section class="surface pad archive" aria-labelledby="archiveTitle">
      <div class="flex across">
        <div class="flex"><h2 id="archiveTitle">全部资料</h2><small id="found" role="status"></small></div>
        <div class="flex"><button id="tagsManage" class="sub">管理标签</button>
          <select id="libraryOrder" aria-label="资料排序"><option value="priority">地点偏好优先</option><option value="date">资料日期优先</option></select>
        </div>
      </div>
      <div class="queryRow">
        <input id="libraryQuery" type="search" placeholder="搜索原文、来源、标签" aria-label="搜索资料">
        <select id="verifyFilter" aria-label="按核实状态筛选"></select>
        <select id="tagFilter" aria-label="按标签筛选"></select>
      </div>
      <div class="flex" id="extraQuery"><select id="houseFilter" aria-label="按候选筛选"></select><select id="placeFilter" aria-label="按附近地点筛选"></select><button class="sub" id="clearQuery">清空筛选</button></div>
      <div id="libraryList"></div>
      <button class="sub" id="moreNotes" hidden>显示更多资料</button>
    </section>
  </div>
  <aside class="research-side">
    <section class="surface pad family-box">
      <div class="flex across"><h2>家庭通勤</h2><button class="sub" id="editPlaces">设置地点</button></div>
      <div id="familyOverview"></div>
    </section>
    <section class="surface pad" id="verifyPanel">
      <h2>核实进度</h2><div id="verifyOverview"></div>
    </section>
  </aside>
</section>
<div id="comparison"><div id="guide" hidden></div>
<div class="surface" id="filters">
  <div id="cityFields">
    <div class="flex across">
      <div class="flex"><h2>购房条件</h2><small id="criteriaHint"></small></div>
    </div>
    <div class="criteria">
      <label>含预留预算<span class="compactUnit"> / 万</span><span class="measure"><input id="cityBudget" aria-label="预算含预留（万元）" type="number" min="1" max="100000" inputmode="numeric" required><span>万</span></span></label>
      <label><span id="cityCommuteLabel">通勤上限</span><span class="compactUnit"> / 分</span><span class="measure"><input id="cityCommute" aria-label="通勤上限（分钟）" type="number" min="1" max="480" inputmode="numeric" required><span>分钟</span></span></label>
      <label>最少卧室<span class="compactUnit"> / 间</span><span class="measure"><input id="cityRooms" aria-label="最少卧室（间）" type="number" min="1" max="20" inputmode="numeric" required><span>间</span></span></label>
    </div>
    <p id="limitsSummary" class="small" hidden></p>
    <div id="areaRow"><span>区域可多选</span><div id="areas" role="group" aria-label="按行政区筛选候选"></div></div>
  </div>
  <div class="sliders" id="exerciseSliders">
    <label><span class="top">含预留预算 <output id="bo" for="budget"></output></span>
      <input type="range" min="320" max="490" step="1" value="400" id="budget">
      <span class="scale"><span>320 万</span><span>490 万</span></span></label>
    <label><span class="top">门到门通勤上限 <output id="co" for="commute"></output></span>
      <input type="range" min="30" max="75" step="1" value="45" id="commute">
      <span class="scale"><span>30 分钟</span><span>75 分钟</span></span></label>
    <label id="wlabel"><span class="top">安静权重 <output id="wo" for="quiet"></output></span>
      <input type="range" min="0" max="80" step="1" value="50" id="quiet">
      <span class="scale"><span id="light"></span><span>户型固定 20%</span></span></label>
    <div id="practiceControls" hidden><div class="flex"><button class="prime" id="add">新增候选</button><button id="undo">撤销最后录入</button></div><div class="small" id="guide2"></div></div>
  </div>
  <div id="scenarios" class="under flex across"><span class="small" id="defaultText"></span><div class="flex"><button class="sub" id="boost"></button><button class="sub" id="longer"></button><button class="sub" id="back">恢复原条件</button></div></div>
</div>
<div class="grid">
 <div class="left">
   <div class="surface board">
    <div class="headline" aria-live="polite"><h2 id="lead"></h2><p id="change"></p><p id="delta"></p><p id="situation"></p></div>
    <div class="flex across caption"><h2 id="volume">我的候选</h2><small id="selectHint">选一套查看依据</small>
     <div class="flex" id="cityTools"><button id="cityUndo" class="plain">撤销上次录入</button><button id="cityAdd" class="prime">＋ 新增候选</button></div></div>
    <div id="list"></div>
    <div class="footnote small" id="method"></div>
   </div>
   <div class="surface pad log">
    <div class="flex across"><h2>这次的决定</h2><select aria-label="下一步行动" id="action"><option>先核实信息</option><option>安排复看</option><option>维持计划</option><option>暂停选房</option><option>放弃候选</option></select></div>
    <textarea id="notes" maxlength="450" rows="3" aria-label="判断理由和重开条件" placeholder="依据哪条记录？什么变化能让你重新考虑？请勿输入真实个人信息。"></textarea>
    <p class="small" id="notesHint"></p>
   </div>
 </div>
 <aside class="surface pad" id="info" aria-label="所选候选的证据详情"></aside>
</div>
</div>
<div class="bottom">
 <details><summary>资料保存、演练口径与使用边界</summary>
 <p class="small">本页离线运行。资料库可以保存原文和网址，附近地点由你指定。只有你标为已核实的附近关联才参与资料优先排序。候选的数字判断仅使用已核实的结构化录入，同一条资料包含不同可信程度的内容时，请拆开保存。内置武汉市行政区名称，未连接房源、地图或 AI，不核验原句。金额为整数万元，预留由你自行估计。挂牌满 14 天需复核。通勤按地点分别取近 30 天最近两个不同实测日的较慢值，请自行确认工作日和路线一致。所有地点都需满足各自上限，之后按权重计算平均通勤分钟数。新增地点不会复用未分地点的历史通勤。</p>
 <p class="small">默认仅在本浏览器记住城市名称和选择。勾选本机保存后，本城的条件、工作地点、候选、原句、标签和笔记会以明文保存在当前浏览器。取消勾选会删除这份本地副本，已导出的文件不受影响。换浏览器、移动文件或清理浏览器数据可能无法恢复。请勿输入真实姓名、详细地址、财务凭证等敏感信息。</p>
 <p class="small">澄屿市案例和任务甲、乙均为虚构，与各意向城市分开。练习材料见 validation 目录，刷新页面会清空练习。导出为本机明文摘要，请妥善处理。</p></details>
</div>
</main>
<dialog id="placesDialog" aria-labelledby="placesHeading">
  <div class="flex across"><h2 id="placesHeading">家庭工作地点</h2><button id="placesCancel" class="sub">取消</button></div>
  <p class="small dialogNote">可为同一成员添加多个地点。权重按比例换算，数值越高越优先。单程上限留空时沿用本城默认值。</p>
  <form id="placesForm">
    <div id="placeRows"></div>
    <button class="sub" id="addPlace" type="button">＋ 添加工作地点</button>
    <div id="placePreview" aria-live="polite" class="choice"></div>
    <p class="small">请用地点简称。修改名称会沿用原有记录。搬迁时请移除旧地点再添加新地点，旧通勤会留在原始资料里。</p>
    <p id="placesError" role="alert" class="formError"></p>
    <div class="actions flex across"><small id="defaultLimit"></small><button class="prime" type="submit">保存通勤偏好</button></div>
  </form>
</dialog>
<dialog id="editMaterial" aria-labelledby="editHeading">
  <div class="flex across"><h2 id="editHeading">编辑资料</h2><button class="sub" id="cancelMaterial">取消</button></div>
  <form id="materialForm">
    <div id="materialContent"></div>
    <div id="materialMeta" class="meta-fields"></div>
    <div id="materialMore" class="fields"></div>
    <p class="small" id="materialHint"></p>
    <p id="materialError" role="alert" class="formError"></p>
    <div class="actions flex across"><button class="sub dangerText" type="button" id="deleteMaterial">删除这条资料</button><button class="prime" type="submit">保存修改</button></div>
  </form>
</dialog>
<dialog id="labelsDialog" aria-labelledby="labelsTitle">
  <div class="flex across"><h2 id="labelsTitle">管理本城标签</h2><button id="labelsDone" class="sub">完成</button></div>
  <p class="small dialogNote">在资料里输入新标签即可创建。这里的改动作用于本城所有使用该标签的资料。重命名为已有标签会合并两者。</p>
  <div id="labelRows"></div><p id="labelsError" role="alert" class="formError"></p>
</dialog>
<datalist id="tagChoices"></datalist>
<dialog id="cityDialog" aria-labelledby="cityDialogTitle">
 <div class="flex across"><h2 id="cityDialogTitle">意向城市</h2><button class="sub" id="closeCity">关闭</button></div>
 <p class="small">每个城市有独立的资料、标签、工作地点和候选。浏览器会记住城市列表和上次选择。添加城市不会自动导入房源。</p>
 <form id="newCity">
  <label>城市名称<input id="cityName" placeholder="例如，长沙市" maxlength="24" autocomplete="off" required></label>
  <div id="cityError" role="alert"></div>
  <div class="flex across"><small>已有城市会直接切换</small><button class="prime" type="submit">添加并切换</button></div>
 </form>
 <div id="cityItems" aria-label="已添加城市"></div>
</dialog>
<dialog id="editor" aria-labelledby="eheading">
 <h2 id="eheading"></h2><form id="entry">
 <div id="fields" class="fields"></div><p class="small" id="formnote"></p><p id="err" role="alert"></p>
 <div class="flex across"><button type="button" id="cancel">取消</button><button class="prime" type="submit">确认录入</button></div>
 </form>
</dialog>
<script>
/*ENGINE*/
const sample=/*SAMPLE*/;

 const $=id=>document.getElementById(id);
 const h=v=>String(v??'').replace(/[&<>"']/g,e=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[e]));
 const bkeys=['budget','commute','quiet'];
 const blank=(label,base,first,next)=>({project:'虚构任务'+label,base:{...sample.base,...base},stages:[{date:first,name:'第一批资料'},{date:next,name:'第二批资料'}],houses:[]});
 function session(data,stage=0,selected=''){
   return {data,stage,selected,record:[],plan:{},inputs:[data.base.budgetWan,data.base.commuteMin,50]};
 }
 const work={
   demo:session(sample,1,'D'),
   one:session(blank('甲',{budgetWan:360,commuteMin:40},'2026-11-04','2026-11-05')),
   two:session(blank('乙',{budgetWan:450,commuteMin:50},'2026-11-11','2026-11-12'))
 };
 let s,model=null,editorType='';
 const personal=()=>Boolean(s?.city);
 const dateText=d=>d.slice(5).replace('-','.');
 const stage=()=>s.data.stages[s.stage];
 const demo=()=>s===work.demo;
 const base=()=>s.data.base;
 const value=id=>Number($(id).value);
 const selection=()=>model.rows.find(x=>x.id===s.selected);
 const pretty=(v,unit='')=>v==null?'待核':v+unit;
 const who=ids=>ids.map(id=>model.rows.find(x=>x.id===id).name).join('、');
 const status=x=>`<span class="tag ${x.state==='可复看'?'go':x.state==='待核'?'warn':''}">${x.state}</span>`;
 const reasons=x=>[...x.fail,...x.unknown].join('，');
 /*CITY_UI*/
 /*RESEARCH_UI*/
 function resetForm(){
    if(personal())resetCityFields();
    bkeys.forEach((k,i)=>$(k).value=s.inputs[i]);
    const p=s.plan[s.stage];
    $('notes').value=p?.words||'';
    $('action').value=p?.action||'先核实信息';
    render();
 }
 function keepPlan(){
    s.plan[s.stage]={words:$('notes').value,action:$('action').value};
    if(personal())saveCity();
 }
 function showStage(i){
    if(i<0||i>=s.data.stages.length)return;
    keepPlan();s.stage=i;resetForm();
 }
 function branch(){
   const [b,t,q]=s.inputs;
   return {budgetWan:b,commuteMin:t,weights:[q,80-q,20]};
 }
 function render(){
   const example=demo(),mine=personal(),p=branch(),baseP=base();
   if(mine)stage().date=localDay();
   const visibleData={...s.data,houses:s.data.houses.filter(x=>mine?inArea(s,x):(x.added||0)<=s.stage)};
   const here=(opt={})=>run(visibleData,{date:stage().date,profile:opt});
   const initial=here();model=here(p);
   if(!selection())s.selected=model.rows[0]?.id||'';
   for(const id of ['cityBar','cityFields','cityTools'])$(id).hidden=!mine;
   for(const id of ['stages','exerciseSliders','selectHint'])$(id).hidden=mine;
   $('save').disabled=mine&&!model.rows.length&&!$('notes').value.trim();
   $('notesHint').textContent='只在当前页面保留，刷新会清空。导出文件包含当前条件、清单、依据编号和这条记录。';
   $('cityTitle').textContent='这个周末，先复看哪两套？';
   $('kicker').textContent=`${s.data.project}  /  ${stage().date}  /  虚构材料`;
   $('subtitle').textContent='仅比较已录入的候选 · 3 卧起 · 工作日早高峰 · 复看参考';
   const stages=$('stages');
   if(stages.dataset.mode!==$('mode').value){
      stages.innerHTML=s.data.stages.map((v,i)=>`<button data-i="${i}"><span>${dateText(v.date)}</span>${h(v.name)}</button>`).join('');
      stages.dataset.mode=$('mode').value;
   }
   for(const b of stages.querySelectorAll('button'))b.setAttribute('aria-pressed',Number(b.dataset.i)===s.stage);
   $('guide').hidden=example||mine;
   $('guide').textContent='此处为手动练习。对照任务材料，先逐套录入第一批，切换到第二批后选择受影响的候选并追加材料。仅模拟虚构资料，请勿输入真实数据。';
   $('practiceControls').hidden=example;$('wlabel').hidden=!example;
   $('guide2').textContent='仅按硬条件分类，不设软分。';$('undo').disabled=!s.record.length;
   $('bo').textContent=p.budgetWan+' 万';$('co').textContent=p.commuteMin+' 分钟';$('wo').textContent=p.weights[0]+'%';$('light').textContent='采光 '+p.weights[1]+'%';
   $('quiet').setAttribute('aria-valuetext','安静 '+p.weights[0]+'%，采光 '+p.weights[1]+'%，户型 20%');
   const db=example||mine?20:10,dt=example||mine?15:6;
   $('boost').textContent='预算 +'+db+' 万';$('longer').textContent='通勤 +'+dt+' 分钟';
   $('boost').setAttribute('aria-pressed',p.budgetWan===baseP.budgetWan+db);
   $('longer').setAttribute('aria-pressed',p.commuteMin===baseP.commuteMin+dt);
   const modified=p.budgetWan!==baseP.budgetWan||p.commuteMin!==baseP.commuteMin||p.weights[0]!==50;
   $('scenarios').hidden=mine&&!s.data.houses.length&&!modified;
   $('back').disabled=!modified;
   $('defaultText').textContent=(modified?'正在试算 · 原条件 ':'原条件 · ')+baseP.budgetWan+' 万、'+baseP.commuteMin+' 分钟'+(example?'，安静 / 采光 / 户型 50 / 30 / 20':'');
   const add=model.eligible.filter(id=>!initial.eligible.includes(id)),drop=initial.eligible.filter(id=>!model.eligible.includes(id));
   const short=model.top.length?model.top:model.eligible;
   $('lead').textContent=!model.rows.length?'从第一套候选开始':short.length?(example?'本周优先复看':'符合底线的有')+who(short):'暂时没有符合全部底线的候选';
   let changes=[];
   if(s.stage>0){
     const then={...s.data,houses:s.data.houses.filter(x=>(x.added||0)<s.stage)};
     const previous=run(then,{date:s.data.stages[s.stage-1].date,profile:p});
     changes=diff(previous,model).map(d=>who([d.id])+' '+(d.from!==d.to?d.from+' → '+d.to:
       d.fromTotal!==d.toTotal?pretty(d.fromTotal,' 万')+' → '+pretty(d.toTotal,' 万'):'核实项变化'));
   }
   $('change').textContent=changes.length?'同样条件下，较上批资料有变化 · '+changes.join('，'):'';
   const news=[add.length?'新增 '+who(add):'',drop.length?'退出 '+who(drop):''].filter(Boolean).join('，');
   $('delta').textContent=modified?'与同日原条件相比，'+(news?news+'。':'可复看名单不变。')+(!news&&example&&model.order.join()!==initial.order.join()?'偏好顺序发生变化。':''):example?stage().detail:model.rows.length?(changes.length?'':'按题目条件分类，确认原句后再追加材料。'):'请按题目填写，不预置答案。';
   const d=model.rows.find(r=>r.id==='D');
   $('situation').textContent=example&&s.stage===1?
    (d?.fail.length?'松影台另有报价冲突，需要核实。':`松影台含预留为 398 或 408 万。${p.budgetWan>=398&&p.budgetWan<408?'这两种口径跨过预算线，':''}先确认当前挂牌。`):
    example&&s.stage===2&&d.state==='可复看'?`松影台当前含预留 396 万，余量 ${p.budgetWan-396} 万。请再核必付项目和夜间噪声。`:'';
   $('volume').textContent=`可复看 ${model.eligible.length} / ${model.rows.length} 套`;
   $('method').textContent=example?'偏好值仅在硬条件全部达标后计算。与最高值相差不超过 3 分列为同批。金额含预留，通勤取两次较慢值。':'选择候选可查原句或追加资料。若关键报价冲突，即使放宽预算也要先解决冲突。';
   $('projectNav').hidden=!mine;
   if(mine)paintCity(modified);
   paintProject(mine);
   paintRows();
   paintInfo();
 }


 function paintRows(){
   const r=model.rows;
   const seq=orderedRows().map(x=>x.id);
   const head=`<div class="home labels" aria-hidden="true"><span>候选</span><span>含预留</span><span>${familyOn()?'加权通勤':'通勤'}</span><span>${demo()?'偏好':'卧室'}</span><span>资格与原因</span></div>`;
   $('list').innerHTML=!seq.length?(personal()?cityEmpty():'<p class="empty">暂无记录。先新增一套，再查看完整的计算与引用。</p>'):head+seq.map(id=>{
      const x=r.find(a=>a.id===id);
      const selected=x.id===s.selected;
      const mark=reasons(x)||(model.top.includes(x.id)?'优先批次':'符合底线');
      return `<button class="home" data-id="${h(id)}" aria-pressed="${selected}">
      <span><b>${h(x.name)}</b><span class="sid">${h(x.id)} · ${h(personal()?x.unit.split(' · ').slice(1).join(' · ')||UNSPECIFIED:x.unit.split(' · ')[0])}</span></span>
      <span class="v">${pretty(x.total,' 万')}</span><span class="v">${pretty(x.commute,' 分钟')}</span>
      <span class="v score">${demo()?(x.score!=null?x.score+' 分':'—'):pretty(x.rooms,' 卧')}</span>
      <span>${status(x)}<span class="reason">${h(mark)}</span>${personal()?homeProximity(x.id):''}</span></button>`;
   }).join('');
 }
 function evidence(x){
   return `<div class="evidence ${x.usage==='历史'?'old':''}"><small><b>${h(x.id)}</b> · ${h(x.kind)}${personal()?h(cityValue(x)):''} · ${h(x.source)} · ${personal()?h(x.date):x.date.slice(5)}${x.known&&x.known!==x.date?'，'+x.known.slice(5)+' 收到':''} · ${h(x.field==='memo'?'仅供参考':x.usage)}</small><p>${h(x.quote)}</p>${personal()?entryBadge(x):''}</div>`;
 }
 function paintInfo(){
   const x=selection(),out=$('info');
   if(!x&&personal()){paintCityHelp(out);return;}
   if(!x){out.innerHTML='<h2>判断依据</h2><p class="small">录入后点击候选，查看公式和支持材料。</p>';return;}
   const p=model.profile,quotes=x.visible.filter(r=>r.field==='askWan'&&!r.copyOf).reverse(),others=x.visible.filter(r=>r.field!=='askWan'||r.copyOf);
   const conflict=x.unknown.includes('挂牌价冲突');
   const val=conflict&&x.reserve!==null?[...new Set(quotes.filter(q=>q.usage==='有效记录').map(q=>q.value+x.reserve))].sort((a,b)=>a-b).join(' 或 ')+' 万':pretty(x.total,' 万');
   const total=personal()&&x.total===null&&!(conflict&&x.reserve!==null)?pretty(x.ask,' 万')+' + '+pretty(x.reserve,' 万'):x.total===null?val:x.ask+' + '+x.reserve+' = '+val;
   const trip=x.visible.filter(t=>x.basis.tripMin.includes(t.id)).map(t=>t.value);
   const why=x.fail.length?'需要满足的条件 · '+reasons(x):conflict?'先核对同一套房的挂牌范围、生效日与附加费用。没有采信更低的数字。':x.unknown.length?reasons(x):'剩余预算 '+(p.budgetWan-x.total)+(familyOn()?' 万。各工作地点均在各自的通勤上限内。':' 万，通勤余量 '+(p.commuteMin-x.commute)+' 分钟。');
   const result=demo()&&x.ratings?`<div class="reasonblock">安静 ${x.ratings[0]} · 采光 ${x.ratings[1]} · 户型 ${x.ratings[2]}<br>${x.score===null?'硬条件未通过，不计算正式偏好值。':`<div class="sum" aria-hidden="true">${x.parts.map(v=>`<span class="seg" style="width:${v}%"></span>`).join('')}</div>${x.parts.join(' + ')} = ${x.score} 分。每项按个人等级 ÷ 5 × 权重。`}</div>`:'';
   const seen=new Set(quotes.map(r=>personal()?r.id:r.quote));
   const extra=others.filter(r=>{
     const key=personal()?r.id:r.quote;
     if(seen.has(key))return false;seen.add(key);return true;
   });
   out.innerHTML=`<div class="banner"><div class="flex across"><h2>${h(x.name)}</h2>${status(x)}</div><small>${h(x.unit)} · ${h(stage().date)} 快照</small></div>
    <div class="line">挂牌与预留<b>${h(total)}</b></div>
    ${familyOn()?routeBreakdown(x):'<div class="line">慢的一次<b>'+(trip.length===2?trip.join(' / ')+' → ':'')+pretty(x.commute,' 分钟')+'</b></div>'}
    <div class="line">已确认卧室<b>${pretty(x.rooms,' 间')}</b></div>
    ${result}<div class="choice ${x.state==='可复看'?'':'amber'}">${h(why)}</div>
    ${!demo()?'<div class="actions"><button id="append" class="prime">追加这套的资料</button></div>':''}
    ${personal()?relatedBlock(x):''}
    <div class="flex across" style="margin-top:14px"><h3>报价凭据</h3><small>${quotes.length} 条${personal()?'':' · 转发另列'}</small></div>
    ${quotes.map(q=>evidence(conflict&&q.usage==='有效记录'?{...q,usage:'存在冲突'}:q)).join('')}
    ${extra.length?`<details id="more" ${personal()&&!quotes.length?'open':''}><summary>其余记录与原句 · ${extra.length} 条</summary>${extra.map(evidence).join('')}</details>`:''}
    ${demo()&&x.id==='D'&&s.stage!==2?'<div class="actions"><button id="next" class="prime">'+(s.stage===0?'查看第二份报价':'查看 09.14 确认结果')+'</button></div>':''}
    ${!personal()&&x.fail.length&&!conflict&&x.rooms>=3&&x.total!==null&&x.total<=490&&x.commute!==null&&x.commute<=75?'<div class="actions"><button id="relax">试算刚好达标的条件</button></div>':''}`;
   if($('next'))$('next').onclick=()=>showStage(s.stage+1);
   if($('append'))$('append').onclick=()=>personal()?cityEditor('append'):edit('append');
   if($('relax'))$('relax').onclick=()=>{
      s.inputs[0]=Math.max(s.inputs[0],x.total);s.inputs[1]=Math.max(s.inputs[1],x.commute);resetForm();
   };
 }
 function choose(id){
    s.selected=id;
    for(const btn of $('list').querySelectorAll('button'))btn.setAttribute('aria-pressed',btn.dataset.id===id);
    paintInfo();
    if(window.innerWidth<941)$('info').scrollIntoView({block:'start',behavior:'instant'});
 }
 function save(){
   if(personal()&&stage().date!==localDay())render();
   if(personal()&&s.page!=='compare')return exportLibrary();
   const p=model.profile;
   const lines=[personal()?'择境 · '+s.city.name+'复看单（手动录入）':'择境 · 复看单（虚构演练）',s.data.project+' / '+stage().date,
      '范围仅限本页录入的候选。全包预算上限 '+p.budgetWan+' 万，'+(familyOn()?'默认单程上限 ':'通勤上限 ')+p.commuteMin+' 分钟，至少 '+p.roomsMin+' 卧。'+(demo()?'安静 / 采光 / 户型权重 '+p.weights.join(' / ')+'。':''),
      ...[$('lead').textContent,$('change').textContent,$('delta').textContent,$('situation').textContent].filter(Boolean),''];
   if(personal())lines.splice(2,0,'意向城市 · '+s.city.name+' / 区域 · '+(s.areas.join('、')||'全市')+' / 当前筛选 '+model.rows.length+' 套，本城合计 '+s.data.houses.length+' 套。');
   if(familyOn())lines.push('各地点上限分别判断，均通过后按加权通勤由短到长排列。');
   for(const x of (familyOn()?orderedRows():model.rows)){
      lines.push(x.id+' '+x.name+(personal()?' · '+x.unit:'')+' · '+x.state+'，合计 '+pretty(x.total,' 万')+(familyOn()?'，加权通勤 ':'，通勤 ')+pretty(x.commute,' 分钟')+'，'+pretty(x.rooms,' 卧')+(x.score!==null?'，偏好值 '+x.score:'')+'。'+reasons(x));
      if(familyOn())for(const r of x.routes)lines.push(placeLabel(r)+' · 权重 '+r.weight+' · '+pretty(r.minutes,' 分钟')+' / 上限 '+r.limit+' 分钟 · '+(r.basis.join('、')||'未实测'));
      const ids=[...new Set(x.visible.filter(v=>Object.values(x.basis).flat().includes(v.id)).map(v=>demo()?v.id:personal()?v.id+' '+v.source:v.source))];
      lines.push(ids.length?'依据 '+ids.join('、'):'尚无可用于计算的有效依据。');
      if(personal())for(const id of new Set(x.visible.map(v=>v.id.split('.')[0]))){
        const m=s.record[Number(id.slice(1))-1]?.fields;
        if(m)lines.push(id+' · '+VERIFICATIONS[m.verification]+(m.tags.length?' · '+m.tags.join('、'):''));
      }
      lines.push('');
   }
   lines.push('这次的决定 · '+$('action').value,$('notes').value||'未记录原因。',personal()?'仅为手动录入的本城筛选摘要，资料未经平台核实，不包含其他城市的候选。':'本记录仅供练习，包含手动输入或虚构的已整理数据，无法替代交易核验。');
   const file=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/plain;charset=utf-8'}));
   const a=document.createElement('a');a.href=file;a.download='择境-'+(personal()?s.city.name:'虚构')+'复看单-'+stage().date+'.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(file),1200);
 }


 function edit(kind){
   if(demo())return;
   editorType=kind;
   $('editor').classList.remove('city-editor');
   const input=(key,label,type='number',min=0,max=1000)=>`<label>${label}<input name="${key}" type="${type}" ${type==='number'?`min="${min}" max="${max}" step="1"`:'maxlength="28"'} required></label>`;
   const raw='<label class="full">材料原句<textarea name="quote" rows="3" maxlength="400" placeholder="粘贴相应虚构原句或行文" required></textarea></label>';
   $('eheading').textContent=kind==='new'?'录入一套候选':'追加材料 · '+selection().name;
   $('err').textContent='';
   $('fields').innerHTML=kind==='new'?
    input('name','候选昵称','text')+input('source','材料编号','text')+input('ask','挂牌（万元）','number',1)+input('reserve','预留（万元）')+input('t1','通勤一（分钟）','number',1,240)+input('t2','通勤二（分钟）','number',1,240)+input('rooms','实看卧室（间）','number',0,20)+raw:
    '<label class="full">这条资料与现有凭据的关系<select name="relation" id="relation"><option value="other">同一时点的另一份挂牌</option><option value="replace">已确认取代旧价的新挂牌</option><option value="copy">同源转发</option><option value="rumor">传闻或未来设想</option></select></label>'+input('source','新材料编号','text')+input('ask','挂牌（万元）','number',1)+raw;
   if($('relation'))$('relation').onchange=()=>{
     const disabled=['copy','rumor'].includes($('relation').value);
     const field=$('entry').elements.ask;field.disabled=disabled;field.closest('label').hidden=disabled;
   };
   $('formnote').textContent='只用于已给出的虚构题目。你确认题目中的时间、对象与数值口径。通勤按两个不同日处理，练习采用占位日期。脚本不会验证原句真假。';
   $('editor').showModal();
 }
 function commit(e){
   e.preventDefault();if(demo())return;
   const f=Object.fromEntries(new FormData($('entry')).entries());
   for(const k of Object.keys(f))f[k]=f[k].trim();
   const error=v=>$('err').textContent=v;
   if(personal())return commitCity(f);
   if(!f.quote||!f.source||f.name==='')return error('请填写原句、编号与候选昵称。');
   if(s.data.houses.some(x=>x.records.some(r=>r.source===f.source)))return error('材料编号已用过，请核对重复或使用新编号。');
   const old=structuredClone(s.data.houses);
   const index=s.record.length+1,date=stage().date,ref={source:f.source,quote:f.quote,known:date};
   const make=(i,field,kind,value,t=date)=>({...ref,id:'M'+index+'.'+i,field,kind,value,date:t});
   if(editorType==='new'){
     if(s.data.houses.length>=12)return error('练习最多录入 12 套。');
     if(s.data.houses.some(x=>x.name===f.name))return error('昵称重复，请区分不同候选。');
     const dayBefore=n=>new Date(Date.parse(date)-86400000*n).toISOString().slice(0,10);
     s.selected=String.fromCharCode(65+s.data.houses.length);
     s.data.houses.push({id:s.selected,name:f.name,unit:f.source,added:s.stage,records:[
         make(1,'askWan','报价',+f.ask),make(2,'reserveWan','假设',+f.reserve),make(3,'rooms','记录',+f.rooms),
         make(4,'tripMin','实测',+f.t1,dayBefore(2)),make(5,'tripMin','实测',+f.t2,dayBefore(1))]});
   }else{
     const target=s.data.houses.find(x=>x.id===s.selected);
     if(!target)return;
     const cur=selection().visible.filter(r=>r.field==='askWan'&&r.usage==='有效记录');
     const last=cur.at(-1);
     const r=f.relation==='other'?make(1,'askWan','报价',+f.ask,last.date):
       f.relation==='replace'?{...make(1,'askWan','报价',+f.ask),supersedes:cur.map(v=>v.id)}:
       f.relation==='copy'?{...make(1,'askWan','转发',last.value,last.date),copyOf:last.id}:make(1,'rumor','传闻',null);
     target.records.push(r);
   }
   s.record.push({old,at:s.stage});$('editor').close();render();
 }
 $('entry').onsubmit=commit;
 $('add').onclick=()=>edit('new');
 $('cancel').onclick=()=>$('editor').close();
 $('undo').onclick=()=>{
   if(!s.record.length||demo())return;
   const last=s.record.pop();s.data.houses=last.old;showStage(last.at);
 };
 $('mode').onchange=()=>switchMode($('mode').value);
 $('stages').onclick=e=>{const t=e.target.closest('button[data-i]');if(t)showStage(Number(t.dataset.i));};
 $('list').onclick=e=>{const t=e.target.closest('button[data-id]');if(t)choose(t.dataset.id)};
 $('notes').oninput=()=>{keepPlan();if(personal())$('save').disabled=!model.rows.length&&!$('notes').value.trim()};$('action').onchange=keepPlan;
 $('save').onclick=save;
 for(const k of bkeys)$(k).oninput=()=>{s.inputs=bkeys.map(value);render()};
 $('boost').onclick=()=>{
    const b=base().budgetWan+(demo()||personal()?20:10);
    s.inputs[0]=s.inputs[0]===b?base().budgetWan:b;resetForm();
 };
 $('longer').onclick=()=>{
    const t=base().commuteMin+(demo()||personal()?15:6);
    s.inputs[1]=s.inputs[1]===t?base().commuteMin:t;resetForm();
 };
 $('back').onclick=()=>{s.inputs=[base().budgetWan,base().commuteMin,50];resetForm()};
 initCities();

</script></body></html>
