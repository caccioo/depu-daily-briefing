
/* ============ 本地数据适配层：由 local-cloud-adapter.js 提供 cloud ============ */

/* ============ 数据层（云端） ============ */
let DB = { meetings: [], principalEvals: [], monthlyCards: [] };
let isAdmin = !window._SHARE_MODE;
let state = { principal: '', startDate: '', endDate: '' };
let editingMeetingId = null;
let lastPrincipal = null;

/* ============ 工具 ============ */
function pad(n){return String(n).padStart(2,'0');}
function todayStr(){const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
function band(v){if(v==null||isNaN(v))return {cls:'',txt:'待录入'};if(v>=4.5)return {cls:'band-exc',txt:'优秀'};if(v>=3.5)return {cls:'band-good',txt:'良好'};if(v>=3)return {cls:'band-ok',txt:'达标'};return {cls:'band-low',txt:'待提升'};}
function fmt(v){return (v==null||isNaN(v))?'—':(Math.round(v*10)/10).toFixed(1);}
function esc(s){return (s==null?'':String(s)).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function avg3(a,b,c){const vals=[a,b,c].filter(v=>v>0);if(!vals.length)return null;return vals.reduce((s,v)=>s+v,0)/vals.length;}
function toast(msg){const t=document.getElementById('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),1800);}
function parseImportantMatters(raw){
  const s=(raw||'').trim();
  if(!s||!s.startsWith('['))return [];
  try{const a=JSON.parse(s);if(Array.isArray(a))return a.filter(it=>it&&typeof it==='object');}catch(e){}
  return [];
}

/* ============ 加载云端数据 ============ */
async function loadAll(){
  try{
    const [m,e,c] = await Promise.all([
      cloud.database.from('meetings').select('*').order('date',{ascending:false}),
      cloud.database.from('principal_evals').select('*'),
      cloud.database.from('monthly_cards').select('*')
    ]);
    DB.meetings = (m.data||[]).map(r=>({id:r.id,date:r.date,principal:r.principal||'',evaluator:r.evaluator||'',guide:r.guide,insight:r.insight,push:r.push,score:r.score,comment:r.comment||'',viewpoint:r.viewpoint||'',auto:r.auto||null,manualOverride:r.manualOverride||null,meetingTitle:r.meetingTitle||''}));
    DB.principalEvals = (e.data||[]).map(r=>({id:r.id,principal:r.principal||'',startDate:r.start_date,endDate:r.end_date,peName:r.pe_name||'',judge:r.judge,coord:r.coord,risk:r.risk,score:r.score,comment:r.comment||'',focus:r.focus||'',keyMatters:r.key_matters||'',keyDecisions:r.key_decisions||'',workResults:r.work_results||'',importantMatters:parseImportantMatters(r.key_matters)}));
    DB.monthlyCards = (c.data||[]).map(r=>({id:r.id,principal:r.principal||'',startDate:r.start_date,endDate:r.end_date,highlights:r.highlights||'',improve:r.improve||'',next:r.next||'',meetingManual:r.meeting_manual,mgmtManual:r.mgmt_manual}));
    refreshPrincipalList();
    refreshHome();
  }catch(err){
    toast('数据加载失败，请检查 data/data.js');
    console.error(err);
  }
}

/* ============ 自动汇总 ============ */
function inCycle(dateStr,s,e){if(!dateStr)return false;if(s&&dateStr<s)return false;if(e&&dateStr>e)return false;return true;}
function autoMeetingScore(p,s,e){
  const ms=DB.meetings.filter(x=>x.principal===p&&inCycle(x.date,s,e));
  if(!ms.length)return null;
  return ms.reduce((acc,x)=>acc+(x.score!=null&&!isNaN(x.score)?+x.score:(avg3(x.guide,x.insight,x.push)||0)),0)/ms.length;
}
function autoMgmtScore(p,s){const r=DB.principalEvals.find(x=>x.principal===p&&x.startDate===s);return r?r.score:null;}
function findCard(p,s){return DB.monthlyCards.find(x=>x.principal===p&&x.startDate===s)||null;}

/* ============ 视图切换 ============ */
function showView(v){
  ['home','meeting','monthly','standards'].forEach(id=>document.getElementById('view-'+id).classList.toggle('hidden',id!==v));
  if(v==='meeting'){syncMeetingView();}
  if(v==='monthly'){syncMonthlyView();refreshMonthly();showMonthlySplit();}
  if(v==='home'){refreshHome();}
  window.scrollTo(0,0);
}
function showStd(tab){
  document.getElementById('std-meet').classList.toggle('hidden',tab!=='meet');
  document.getElementById('std-month').classList.toggle('hidden',tab!=='month');
  document.getElementById('tab_meet').classList.toggle('on',tab==='meet');
  document.getElementById('tab_month').classList.toggle('on',tab==='month');
}

/* ============ 首页状态 ============ */
function radarAnalysis(name,dims){
  const labels=['会议引导力','管理洞察力','建议与推动力','决策与判断','协调与闭环','风险与责任意识'];
  const grade=v=>{if(v>=4.5)return '显著超出预期';if(v>=3.5)return '表现突出';if(v>=3)return '符合基本要求';if(v>=2)return '部分达到要求';return '未达到基本要求';};
  const avg=(dims.reduce((s,v)=>s+v,0)/6)||0;
  const minIdx=dims.indexOf(Math.min(...dims));
  const maxIdx=dims.indexOf(Math.max(...dims));
  const overall=avg>=4.5?'优秀':avg>=3.5?'良好':avg>=3?'达到基本要求':avg>=2?'部分达到要求':'有待系统提升';
  return '综合管理能力表现'+overall+'，'+labels[maxIdx]+'表现'+grade(dims[maxIdx])+'，'+labels[minIdx]+'处于'+grade(dims[minIdx])+'水平，建议结合历次记录持续强化短板维度，稳步提升管理效能。';
}
function radarSvg(dims){
  const labels=['会议引导力','管理洞察力','建议与推动力','决策与判断','协调与闭环','风险与责任意识'];
  const W=400,H=280,R=58,cx=W/2,cy=H/2;
  const angle=i=>-Math.PI/2+i*Math.PI/3;
  const pt=(v,i)=>{const a=angle(i);return [cx+R*(v/5)*Math.cos(a),cy+R*(v/5)*Math.sin(a)];};
  let grid='';
  for(let level=1;level<=5;level++){
    const pts=[0,1,2,3,4,5].map(i=>pt(level,i).join(',')).join(' ');
    grid+='<polygon points="'+pts+'" fill="none" stroke="#e1e7e3" stroke-width="1"/>';
  }
  [0,1,2,3,4,5].forEach(i=>{const [x,y]=pt(5,i);grid+='<line x1="'+cx+'" y1="'+cy+'" x2="'+x+'" y2="'+y+'" stroke="#e1e7e3" stroke-width="1"/>';});
  const dataPts=[0,1,2,3,4,5].map(i=>pt(dims[i]||0,i).join(',')).join(' ');
  const dataPoly='<polygon points="'+dataPts+'" fill="rgba(200,240,75,0.35)" stroke="#004844" stroke-width="2"/>';
  const dots=[0,1,2,3,4,5].map(i=>{const [x,y]=pt(dims[i]||0,i);return '<circle cx="'+x+'" cy="'+y+'" r="4" fill="#004844"/>';}).join('');
  const labelPts=[0,1,2,3,4,5].map(i=>{
    const a=angle(i);
    const lr=92;
    const x=cx+lr*Math.cos(a),y=cy+lr*Math.sin(a);
    const anchor=Math.abs(a)>Math.PI/2?'end':Math.abs(a)<Math.PI/2?'start':'middle';
    const score=(dims[i]||0).toFixed(1);
    return '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" font-size="15" fill="#5d6b65" font-weight="700" dominant-baseline="middle">'+labels[i]+'<tspan x="'+x+'" dy="19" fill="#004844" font-weight="900" font-size="17">'+score+'</tspan></text>';
  }).join('');
  return '<svg viewBox="0 0 '+W+' '+H+'" class="pd-radar-svg">'+grid+dataPoly+dots+labelPts+'</svg>';
}
function refreshHome(){
  document.getElementById('home_meeting_status').innerHTML='已记录 <span class="em">'+DB.meetings.length+'</span> 条校办会会议';
  document.getElementById('home_monthly_status').innerHTML='已记录 <span class="em">'+DB.principalEvals.length+'</span> 个轮值周期';
  renderPrincipalDashboard();
}
function analyzeGuide(x){
  const c=(x.comment||'').trim();
  if(c)return c.replace(/[。；]+$/,'');
  const map={5:'主动引导会议节奏，精准追问/打断，明显提升会议效率',4:'能主动介入并有效引导部分议题',3:'基本参与会议引导，达到轮值要求',2:'偶有介入，但作用有限',1:'基本未体现会议引导'};
  return map[x.guide]||'会议引导情况未记录';
}
function analyzeInsight(x,who){
  const t=(x.viewpoint||'').trim();const level=+(x.insight||0);
  if(t){
    const depthWords=['问题','原因','本质','深层','洞察','根源','规律','逻辑','分析','判断','现象','趋势','联系','思考','剖析','提炼'];
    const dCount=depthWords.reduce((s,w)=>s+(t.split(w).length-1),0);
    const len=t.length;
    if(level>=4&&(dCount>=2||len>=70))return '能深入剖析现象、提炼深层问题与规律，思考具备系统性';
    if(level>=4||(dCount>=1&&len>=40))return '能触及关键问题，思考有一定深度';
    if(level>=3||dCount>=1)return '能发现问题并提出一定思考';
    return '以事实陈述为主，对问题本质的挖掘可进一步加强';
  }
  const map={5:'能从现象发现深层问题，形成有价值的新洞察',4:'有较明显洞察，并能联系学校整体',3:'能发现问题并提出一定思考',2:'主要停留在现象描述',1:'观点较泛，缺乏有效思考'};
  return map[level]||'管理洞察力未记录';
}
function analyzePush(x,who){
  const t=(x.viewpoint||'').trim();const level=+(x.push||0);
  if(t){
    const solveWords=['建议','方案','措施','推动','落实','闭环','行动','执行','下一步','解决','优化','落地','跟进','完善','部署','计划','策略','方法','举措'];
    const sCount=solveWords.reduce((s,w)=>s+(t.split(w).length-1),0);
    const len=t.length;
    if(level>=4&&(sCount>=2||len>=70))return '提出较清晰的解决思路与可落地措施建议';
    if(level>=4||(sCount>=1&&len>=40))return '包含一定的改进方向或行动建议';
    if(level>=3||sCount>=1)return '能提出基本解决思路';
    return '对后续解决思路与具体措施的着墨较少';
  }
  const map={5:'建议清晰、可执行，并推动形成行动/闭环',4:'有明确且较可行的建议',3:'能提出基本解决思路',2:'建议较模糊或可执行性较弱',1:'只发现问题，缺乏建议'};
  return map[level]||'建议与推动力未记录';
}
function meetingAiSummary(x){
  const guide=(x.comment||'').trim()?x.comment.replace(/[。；]+$/,''):analyzeGuide(x);
  const insight=aiSummarize(x).replace(/^思考深度——/,'').replace(/；解决思路——.*/,'');
  const push=aiSummarize(x).replace(/.*；解决思路——/,'');
  const parts=[];
  if(guide)parts.push('引导力方面'+guide);
  if(insight)parts.push('洞察力方面'+insight);
  if(push)parts.push('推动力方面'+push);
  return parts.join('；');
}
function meetingSummaryCore(x,who){
  const whoLabel=who||'该轮值校长';
  return whoLabel+'：'+meetingAiSummary(x)+'。';
}
function buildSummary(ms,total,name){
  const who=name||'该轮值校长';
  if(ms.length===1){
    return meetingSummaryCore(ms[0],who)+'。';
  }
  const guideParts=ms.filter(x=>((x.comment||'').trim())).map(x=>'（'+(x.date||'未注明日期')+'）'+analyzeGuide(x));
  const insightParts=ms.filter(x=>((x.viewpoint||'').trim())||x.insight).map(x=>'（'+(x.date||'未注明日期')+'）'+analyzeInsight(x,who));
  const pushParts=ms.filter(x=>((x.viewpoint||'').trim())||x.push).map(x=>'（'+(x.date||'未注明日期')+'）'+analyzePush(x,who));
  const parts=[];
  if(guideParts.length)parts.push('引导力方面：'+guideParts.join('；'));
  if(insightParts.length)parts.push('洞察力方面：'+insightParts.join('；'));
  if(pushParts.length)parts.push('推动力方面：'+pushParts.join('；'));
  if(!parts.length)return who+'轮值周期内暂无充分记录生成总结。';
  return who+'轮值周期：'+parts.join('。')+'。';
}
function renderPrincipalDashboard(){
  const principals=[...new Set(DB.meetings.map(x=>x.principal).filter(Boolean))].sort();
  const box=document.getElementById('principal_dashboard');
  if(!principals.length){box.innerHTML='<div class="pd-empty">暂无轮值校长会议数据，录入后将自动生成个人得分看板。</div>';return;}
  let h='<div class="pd-title">轮值校长个人得分看板</div><div class="pd-grid">';
  principals.forEach(name=>{
    const ms=DB.meetings.filter(x=>x.principal===name).sort((a,b)=>(a.date||'').localeCompare(b.date||'')).reverse();
    const n=ms.length;
    const latest=ms[0];
    const meetingAvg=ms.reduce((s,x)=>s+((x.score!=null&&!isNaN(x.score))?+x.score:(avg3(x.guide,x.insight,x.push)||0)),0)/n;
    const guideAvg=ms.reduce((s,x)=>s+(x.guide||0),0)/n;
    const insightAvg=ms.reduce((s,x)=>s+(x.insight||0),0)/n;
    const pushAvg=ms.reduce((s,x)=>s+(x.push||0),0)/n;
    const pes=DB.principalEvals.filter(x=>x.principal===name);
    const monthlyAvg=pes.length?pes.reduce((s,x)=>s+((x.score!=null&&!isNaN(x.score))?+x.score:0),0)/pes.length:null;
    const judgeAvg=pes.length?pes.reduce((s,x)=>s+(x.judge||0),0)/pes.length:0;
    const coordAvg=pes.length?pes.reduce((s,x)=>s+(x.coord||0),0)/pes.length:0;
    const riskAvg=pes.length?pes.reduce((s,x)=>s+(x.risk||0),0)/pes.length:0;
    const overallAvg=monthlyAvg!=null?Math.round((0.6*meetingAvg+0.4*monthlyAvg)*10)/10:meetingAvg;
    const datesHtml=ms.map(x=>'<span class="pd-date-chip" onclick="openMeetingDetail('+x.id+')">'+esc(x.date)+'<em class="pd-score-mini">'+fmt(x.score)+'</em></span>').join('');
    const radarDims=[guideAvg,insightAvg,pushAvg,judgeAvg,coordAvg,riskAvg];
    const radarHtml='<div class="pd-radar"><div class="pd-radar-title">六维管理能力雷达</div><div class="pd-radar-wrap" data-principal="'+esc(name)+'" onclick="openRadarZoom(this)" title="点击放大查看">'+radarSvg(radarDims)+'</div></div>';
    const analysisHtml='<div class="pd-analysis">'+esc(radarAnalysis(name,radarDims))+'</div>';
    h+='<div class="pd-card">'+
       '<div class="pd-left">'+
         '<div class="pd-head">'+
           '<div class="pd-name" onclick="openMonthlyListDetail(\''+esc(name).replace(/'/g,'\\\'')+'\')">'+esc(name)+'</div>'+
           '<div class="pd-total"><span class="big">'+fmt(overallAvg)+'</span><span style="font-size:13px;color:var(--ink-soft);">综合平均分</span></div>'+
         '</div>'+
         '<div class="pd-section">'+
           '<div class="pd-block" onclick="openMeetingListDetail(\''+esc(name).replace(/'/g,'\\\'')+'\')"><div class="b-name">校办会会议管理</div><div class="b-score">'+fmt(meetingAvg)+'<span class="b-unit">/ 5</span></div></div>'+
           '<div class="pd-block" onclick="openMonthlyListDetail(\''+esc(name).replace(/'/g,'\\\'')+'\')"><div class="b-name">月度轮值管理</div><div class="b-score '+(monthlyAvg==null?'na':'')+'">'+(monthlyAvg==null?'—':fmt(monthlyAvg))+'<span class="b-unit">/ 5</span></div></div>'+
         '</div>'+
       '</div>'+
       radarHtml+
       '<div class="pd-dates"><div class="dt-title">校办会时间（点击查阅详情）</div><div class="pd-date-list">'+datesHtml+'</div>'+analysisHtml+'</div>'+
       '</div>';
  });
  h+='</div>';
  box.innerHTML=h;
}
function refreshPrincipalList(){
  const set=new Set();DB.meetings.forEach(x=>set.add(x.principal));DB.principalEvals.forEach(x=>set.add(x.principal));
  document.getElementById('principalList').innerHTML=[...set].filter(Boolean).map(s=>'<option value="'+esc(s)+'">').join('');
}

/* ============ 校办会会议管理 ============ */
function syncMeetingView(){
  const p=(document.getElementById('mt_principal').value||'').trim();
  if(p)state.principal=p;
  document.getElementById('mt_principal').value=state.principal;
}
const RUBRICS={
  guide:[
    '基本未体现会议引导',
    '偶有介入，但作用有限',
    '基本参与会议引导，达到轮值要求',
    '能主动介入并有效引导部分议题',
    '主动引导节奏，精准追问/打断，明显提升会议效率'
  ],
  insight:[
    '观点较泛，缺乏有效思考',
    '主要停留在现象描述',
    '能发现问题并提出一定思考',
    '有较明显洞察，并能联系学校整体',
    '能从现象发现深层问题，形成有价值的新洞察'
  ],
  push:[
    '只发现问题，缺乏建议',
    '建议较模糊或可执行性较弱',
    '能提出基本解决思路',
    '有明确且较可行的建议',
    '建议清晰、可执行，并推动形成行动/闭环'
  ],
  judge:[
    '判断明显不足，决策迟缓或失误，影响事务推进',
    '偶有判断偏差或响应偏慢，需要他人提醒或修正',
    '能按要求作出判断，基本满足日常管理需要',
    '判断较准确，能把握关键，决策稳妥且响应及时',
    '判断精准迅速，能从全局视角作出高质量决策，并主动预判问题'
  ],
  coord:[
    '协调困难，推动乏力，事项长期无进展',
    '协调主动性不足，推动力度有限，部分事项悬而未决',
    '能完成基本协调与跟进，推动常规事务推进',
    '协调较顺畅，能调动资源并持续跟进，多数事项落地',
    '主动跨部门协调，强力推动重点事项闭环，成效显著'
  ],
  risk:[
    '风险意识不足，出现明显疏漏或形象受损情况',
    '风险意识较弱，偶有疏漏；形象维护需加强',
    '基本具备风险意识，能按规范处理常规情况',
    '能识别常见风险并妥善处理；形象维护较好',
    '风险意识强，提前防范并妥善处置；对外形象得体，口碑佳'
  ]
};
const LEVEL_LABELS=['未达到基本要求','部分达到要求','符合基本要求','表现突出','显著超出预期'];
function buildScorePick(id,onClick){
  const box=document.getElementById(id);box.innerHTML='';
  const dim=box.dataset.dim;
  const descEl=dim?document.getElementById(id+'_desc'):null;
  const defaultText=descEl?descEl.textContent:'';
  for(let i=1;i<=5;i++){
    const b=document.createElement('button');
    b.type='button';b.textContent=i;b.dataset.v=i;
    const label=LEVEL_LABELS[i-1];
    if(dim&&RUBRICS[dim])b.title=label+'：'+RUBRICS[dim][i-1];
    b.onmouseenter=()=>{if(descEl&&dim&&RUBRICS[dim])descEl.textContent=label+'：'+RUBRICS[dim][i-1];};
    b.onmouseleave=()=>{if(descEl)descEl.textContent=defaultText;};
    b.onclick=()=>{if(b.disabled)return;box.dataset.v=i;box.querySelectorAll('button').forEach(x=>x.classList.remove('on'));b.classList.add('on');if(onClick)onClick();};
    box.appendChild(b);
  }
}
function getScorePick(id){return +document.getElementById(id).dataset.v||0;}
function setScorePick(id,v){if(!v)return;const box=document.getElementById(id);box.dataset.v=v;const btn=box.querySelector('button[data-v="'+v+'"]');if(btn)btn.classList.add('on');}
function calcMeetingTotal(){
  const g=getScorePick('mt_d_guide'),i=getScorePick('mt_d_insight'),p=getScorePick('mt_d_push');
  const v=avg3(g,i,p);
  document.getElementById('mt_total').textContent=fmt(v);
}
async function addMeeting(){
  if(!isAdmin){toast('请先以管理员身份登录');return;}
  const principal=document.getElementById('mt_principal').value.trim();
  const dateVal=document.getElementById('mt_date').value||todayStr();
  if(!principal){toast('请填写轮值校长');return;}
  if(!dateVal){toast('请选择会议日期');return;}
  const g=getScorePick('mt_d_guide'),i=getScorePick('mt_d_insight'),p=getScorePick('mt_d_push');
  if(!g||!i||!p){toast('请完成三项评分');return;}
  const score=avg3(g,i,p);
  const rec={principal,evaluator:document.getElementById('mt_evaluator').value.trim(),guide:g,insight:i,push:p,score:Math.round(score*10)/10,comment:document.getElementById('mt_comment').value.trim(),viewpoint:document.getElementById('mt_viewpoint').value.trim(),date:dateVal};
  let res;
  if(editingMeetingId){
    res=await cloud.database.from('meetings').update(rec).eq('id',editingMeetingId);
  }else{
    res=await cloud.database.from('meetings').insert(rec);
  }
  if(res.error){toast('保存失败：'+(res.error.message||res.error.code));return;}
  await loadAll();clearMeetingForm();refreshHome();toast(editingMeetingId?'已更新校办会会议':'已保存一条校办会会议');showView('home');
}
function clearMeetingForm(){
  editingMeetingId=null;updateMeetingButton();
  document.getElementById('mt_evaluator').value='';document.getElementById('mt_comment').value='';document.getElementById('mt_viewpoint').value='';document.getElementById('mt_date').value=todayStr();
  document.getElementById('ai_suggest_box').style.display='none';
  ['mt_d_guide','mt_d_insight','mt_d_push'].forEach(id=>{const box=document.getElementById(id);box.dataset.v='';box.querySelectorAll('button').forEach(b=>b.classList.remove('on'));});calcMeetingTotal();
}
function updateMeetingButton(){const btn=document.querySelector('#view-meeting .toolbar.admin-only .btn-lime');if(btn)btn.textContent=editingMeetingId?'保存修改':'＋ 保存本条记录';}
function editMeeting(id){
  if(!isAdmin){toast('请先以管理员身份登录');return;}
  const x=DB.meetings.find(m=>m.id===id);if(!x)return;
  editingMeetingId=id;
  document.getElementById('mt_principal').value=x.principal;state.principal=x.principal;
  document.getElementById('mt_date').value=x.date;
  document.getElementById('mt_evaluator').value=x.evaluator;
  document.getElementById('mt_comment').value=x.comment;
  document.getElementById('mt_viewpoint').value=x.viewpoint;
  setScorePick('mt_d_guide',x.guide);setScorePick('mt_d_insight',x.insight);setScorePick('mt_d_push',x.push);
  document.getElementById('ai_suggest_box').style.display='none';
  updateMeetingButton();calcMeetingTotal();
  window.scrollTo({top:0,behavior:'smooth'});
}
async function delMeeting(id){
  if(!isAdmin){toast('请先以管理员身份登录');return;}
  if(!confirm('确定删除这条会议记录吗？'))return;
  const {error}=await cloud.database.from('meetings').delete().eq('id',id);
  if(error){toast('删除失败：'+(error.message||error.code));return;}
  if(editingMeetingId===id)clearMeetingForm();
  await loadAll();renderPrincipalDashboard();refreshHome();toast('已删除会议记录');
}
function buildAutoBlock(a, override){
  if(!a)return '';
  const dq=a.dataQuality||{}, ind=a.indicators||{}, reasons=a.reasons||(a.scores&&a.scores.reasons)||{};
  const conf={high:'高',medium:'中',low:'低'}[dq.confidence]||'—';
  const ev=(a.evidence&&a.evidence.interventions)||[];
  let h='<div class="detail-block"><div class="lbl">自动评分依据'+(override?'（仅对照，最终分已人工覆盖）':'')+'</div>'+
    '<div class="ai-summary"><span class="ai-tag">自动</span>'+
    '置信度 '+conf+' · 可归因介入 '+(ind.effectiveInterventions||0)+' 次 · 追问 '+(ind.questions||0)+' 次 · 纠偏 '+(ind.redirections||0)+' 次 · 推动结论 '+(ind.conclusionsDriven||0)+' 次 · 建议 '+(ind.suggestions||0)+' 条，落地 '+(ind.suggestionsLanded||0)+' 条</div>'+
    '<div class="val" style="font-size:12.5px;line-height:1.8;margin-top:6px;">'+
    '<b>引导力：</b>'+esc(reasons.guide||'')+'<br>'+
    '<b>洞察力：</b>'+esc(reasons.insight||'')+'<br>'+
    '<b>推动力：</b>'+esc(reasons.push||'')+
    '</div>';
  if(ev.length){
    h+='<div class="val" style="font-size:12px;line-height:1.7;margin-top:6px;"><b>发言证据：</b><br>'+
      ev.slice(0,8).map(function(x){return '· '+esc(x.text||'');}).join('<br>')+'</div>';
  }
  if(a.audioReview){
    h+='<div class="val" style="font-size:12px;line-height:1.7;margin-top:6px;color:#8a5a00;">音频复核：'+esc(a.audioReview.confirmed?'已确认':'待确认')+'，候选 '+(a.audioReview.candidates||0)+' 条'+(a.audioReview.finalScore?'，最终分 '+fmt(a.audioReview.finalScore):'')+'。</div>';
  }
  h+='</div>';
  return h;
}
function openMeetingDetail(id){
  const from=lastPrincipal;
  const x=DB.meetings.find(m=>m.id===id);if(!x)return;
  const lvl=x.score>=4.5?5:x.score>=3.5?4:x.score>=3?3:x.score>=2?2:1;
  const backBtn=from?'<button class="btn-ghost btn-sm" onclick="openPrincipalDetail(\''+esc(from).replace(/'/g,'\\\'')+'\')">← 返回综合</button>':'';
  const editBtn=isAdmin?'<button class="btn-ghost btn-sm" onclick="editFromDetail('+x.id+')">编辑</button><button class="btn-danger" onclick="delFromDetail('+x.id+')">删除</button>':'';
  const actions=(backBtn||editBtn)?'<div class="detail-actions">'+backBtn+editBtn+'</div>':'';
  const viewpointHtml=(x.viewpoint||'').trim()?'<div class="detail-block"><div class="lbl">轮值校长观点</div><div class="val">'+esc(x.viewpoint)+'</div></div>':'<div class="detail-block"><div class="lbl">轮值校长观点</div><div class="detail-empty">未填写观点</div></div>';
  const commentHtml=(x.comment||'').trim()?'<div class="val">'+esc(x.comment)+'</div>':'<div class="detail-empty">未填写总结</div>';
  const aiBlock=(x.viewpoint||'').trim()?'<div class="detail-block"><div class="lbl">AI 总结</div>'+aiSummaryBlock(x)+'</div>':'';
  const autoBlock=buildAutoBlock(x.auto, x.manualOverride);
  const h=
    '<div class="detail-row"><div class="lbl">会议日期</div><div class="val">'+esc(x.date)+'</div></div>'+
    '<div class="grid g2"><div class="detail-row"><div class="lbl">轮值校长</div><div class="val">'+esc(x.principal)+'</div></div><div class="detail-row"><div class="lbl">填报人</div><div class="val">'+esc(x.evaluator||'—')+'</div></div></div>'+
    '<div class="detail-scores">'+
      '<div class="detail-score-box"><div class="num"><span class="pill p'+x.guide+'">'+x.guide+'</span></div><div class="lbl">引导力</div></div>'+
      '<div class="detail-score-box"><div class="num"><span class="pill p'+x.insight+'">'+x.insight+'</span></div><div class="lbl">洞察力</div></div>'+
      '<div class="detail-score-box"><div class="num"><span class="pill p'+x.push+'">'+x.push+'</span></div><div class="lbl">推动力</div></div>'+
      '<div class="detail-score-box"><div class="num"><span class="pill p'+lvl+'">'+fmt(x.score)+'</span></div><div class="lbl">会议表现</div></div>'+
    '</div>'+
    aiBlock+
    autoBlock+
    '<div class="detail-block"><div class="lbl">引导力记录</div>'+commentHtml+'</div>'+
    viewpointHtml+
    actions;
  document.getElementById('detail_body').innerHTML=h;
  document.getElementById('detail_mask').classList.add('show');
}
function peMattersHtml(x){
  let items=x.importantMatters||[];
  if(!items.length&&x.keyMatters){
    try{const a=JSON.parse(x.keyMatters);if(Array.isArray(a))items=a;}catch(e){items=[{date:(x.startDate||''),content:x.keyMatters}];}
  }
  if(!items.length&&(x.keyDecisions||x.workResults)){
    items=[{date:(x.startDate||''),content:[x.keyMatters,x.keyDecisions?'关键决策：'+x.keyDecisions:'',x.workResults?'工作结果：'+x.workResults:''].filter(Boolean).join('\n\n')}];
  }
  if(!items.length)return '';
  const html=items.map((m,i)=>{
    const rows=[];
    if(m.date)rows.push('<div class="mi-line"><b>日期</b> '+esc(m.date)+'</div>');
    if(m.title)rows.push('<div class="mi-line"><b>事项主题</b> '+esc(m.title)+'</div>');
    if(m.desc)rows.push('<div class="mi-line"><b>事项描述</b><br>'+esc(m.desc).replace(/\n/g,'<br>')+'</div>');
    if(m.content)rows.push('<div class="mi-line"><b>具体内容</b><br>'+esc(m.content).replace(/\n/g,'<br>')+'</div>');
    if(m.decision)rows.push('<div class="mi-line"><b>决策建议</b><br>'+esc(m.decision).replace(/\n/g,'<br>')+'</div>');
    if(m.result)rows.push('<div class="mi-line"><b>结果闭环</b><br>'+esc(m.result).replace(/\n/g,'<br>')+'</div>');
    return '<div class="matter-detail-item"><div class="mdi-title">重要事项 #'+(i+1)+'</div>'+rows.join('')+'</div>';
  }).join('');
  return '<div class="detail-row"><div class="lbl">重要事项记录</div><div class="val matters-detail">'+html+'</div></div>';
}
function openPrincipalDetail(name){
  lastPrincipal=name;
  const ms=DB.meetings.filter(x=>x.principal===name).sort((a,b)=>(a.date||'').localeCompare(b.date||'')).reverse();
  const pes=DB.principalEvals.filter(x=>x.principal===name).sort((a,b)=>(b.startDate||'').localeCompare(a.startDate||''));
  const meetingList=ms.length?ms.map(x=>'<div class="pd-date-row" onclick="openMeetingDetail('+x.id+')"><span>'+esc(x.date)+'</span><span class="pd-score-mini">'+fmt(x.score)+'</span></div>').join(''):'<div class="detail-empty">暂无校办会会议记录</div>';
  const monthlyList=pes.length?pes.map(x=>{
    const period=(x.startDate||'—')+(x.endDate?' 至 '+x.endDate:'');
    const dims='决策与判断 '+fmt(x.judge)+' · 协调与闭环 '+fmt(x.coord)+' · 风险与责任意识 '+fmt(x.risk);
    return '<div class="detail-block">'+
      '<div class="detail-row"><div class="lbl">周期</div><div class="val">'+esc(period)+'</div></div>'+
      '<div class="detail-row"><div class="lbl">总分</div><div class="val">'+fmt(x.score)+' / 5</div></div>'+
      '<div class="detail-row"><div class="lbl">三维度得分</div><div class="val">'+esc(dims)+'</div></div>'+
      (x.comment?'<div class="detail-row"><div class="lbl">综合评语</div><div class="val">'+esc(x.comment)+'</div></div>':'')+
      (x.focus?'<div class="detail-row"><div class="lbl">重点表现 / 改进点</div><div class="val">'+esc(x.focus)+'</div></div>':'')+
      peMattersHtml(x)+
    '</div>';
  }).join(''):'<div class="detail-empty">暂无月度轮值管理记录</div>';
  const h=
    '<div class="detail-row"><div class="lbl">轮值校长</div><div class="val">'+esc(name)+'</div></div>'+
    '<div class="detail-block"><div class="lbl">校办会时间（点击日期查阅详情）</div>'+meetingList+'</div>'+
    '<div class="detail-block"><div class="lbl">月度轮值记录</div>'+monthlyList+'</div>';
  document.getElementById('detail_title').textContent='轮值校长综合详情';
  document.getElementById('detail_body').innerHTML=h;
  document.getElementById('detail_mask').classList.add('show');
}
function openMeetingListDetail(name){
  lastPrincipal=name;
  const ms=DB.meetings.filter(x=>x.principal===name).sort((a,b)=>(a.date||'').localeCompare(b.date||'')).reverse();
  const listHtml=!ms.length?'<div class="detail-empty">暂无校办会会议记录</div>':(()=>{
    const cnt=ms.length;
    const avgScore=ms.reduce((s,x)=>s+(+x.score||0),0)/cnt;
    const avgGuide=ms.reduce((s,x)=>s+(+x.guide||0),0)/cnt;
    const avgInsight=ms.reduce((s,x)=>s+(+x.insight||0),0)/cnt;
    const avgPush=ms.reduce((s,x)=>s+(+x.push||0),0)/cnt;
    const lvl=Math.min(5,Math.max(1,Math.round(avgScore)));
    const label=LEVEL_LABELS[lvl-1];
    const dims='引导力 '+fmt(avgGuide)+' · 洞察力 '+fmt(avgInsight)+' · 推动力 '+fmt(avgPush);
    return '<div class="detail-block">'+
      '<div class="detail-row"><div class="lbl">本轮轮值期间共参与校办会</div><div class="val">'+cnt+' 次</div></div>'+
      '<div class="detail-row"><div class="lbl">三维度平均得分</div><div class="val">'+esc(dims)+'</div></div>'+
      '<div class="detail-row"><div class="lbl">会议表现综合平均</div><div class="val">'+fmt(avgScore)+' / 5</div></div>'+
      '<div class="detail-row"><div class="lbl">整体表现</div><div class="val">'+esc(label)+'</div></div>'+
    '</div>';
  })();
  const h=
    '<div class="detail-row"><div class="lbl">轮值校长</div><div class="val">'+esc(name)+'</div></div>'+
    '<div class="detail-block"><div class="lbl">校办会会议管理综合表现</div></div>'+listHtml;
  document.getElementById('detail_title').textContent='校办会会议管理综合表现';
  document.getElementById('detail_body').innerHTML=h;
  document.getElementById('detail_mask').classList.add('show');
}
function openMonthlyListDetail(name){
  lastPrincipal=name;
  const pes=DB.principalEvals.filter(x=>x.principal===name).sort((a,b)=>(b.startDate||'').localeCompare(a.startDate||''));
  const listHtml=pes.length?pes.map(x=>{
    const period=(x.startDate||'—')+(x.endDate?' 至 '+x.endDate:'');
    const dims='决策与判断 '+fmt(x.judge)+' · 协调与闭环 '+fmt(x.coord)+' · 风险与责任意识 '+fmt(x.risk);
    return '<div class="detail-block">'+
      '<div class="detail-row"><div class="lbl">周期</div><div class="val">'+esc(period)+'</div></div>'+
      '<div class="detail-row"><div class="lbl">总分</div><div class="val">'+fmt(x.score)+' / 5</div></div>'+
      '<div class="detail-row"><div class="lbl">三维度得分</div><div class="val">'+esc(dims)+'</div></div>'+
      (x.comment?'<div class="detail-row"><div class="lbl">综合评语</div><div class="val">'+esc(x.comment)+'</div></div>':'')+
      (x.focus?'<div class="detail-row"><div class="lbl">重点表现 / 改进点</div><div class="val">'+esc(x.focus)+'</div></div>':'')+
      peMattersHtml(x)+
      '<div class="detail-actions"><button class="btn-ghost btn-sm admin-only" onclick="editMonthlyFromDetail('+x.id+')">编辑该条月度记录</button></div>'+
    '</div>';
  }).join(''):'<div class="detail-empty">暂无月度轮值管理记录</div>';
  const h=
    '<div class="detail-row"><div class="lbl">轮值校长</div><div class="val">'+esc(name)+'</div></div>'+
    '<div class="detail-block"><div class="lbl">月度轮值记录</div></div>'+listHtml;
  document.getElementById('detail_title').textContent='月度轮值管理记录查询';
  document.getElementById('detail_body').innerHTML=h;
  document.getElementById('detail_mask').classList.add('show');
  applyEditLock();
}
function editMonthlyFromDetail(id){
  const x=DB.principalEvals.find(r=>r.id===id);if(!x)return;
  closeMeetingDetail();
  document.getElementById('pe_principal').value=x.principal||'';
  document.getElementById('pe_start_date').value=x.startDate||'';
  document.getElementById('pe_end_date').value=x.endDate||'';
  state.principal=x.principal||'';state.startDate=x.startDate||'';state.endDate=x.endDate||'';
  updateMonthlyDisplay();
  recalcPeFromStored();
  showView('monthly');
}
function aiSummarize(x){
  const t=(x.viewpoint||'').trim();
  const insightLevel=+(x.insight||0);
  const pushLevel=+(x.push||0);
  const depthMap={5:'能深入剖析现象、提炼深层问题与规律，思考具备系统性',4:'有较明显洞察，并能联系学校整体',3:'能发现问题并提出一定思考',2:'主要停留在现象描述',1:'观点较泛，缺乏有效思考'};
  const solveMap={5:'建议清晰、可执行，并推动形成行动/闭环',4:'有明确且较可行的建议',3:'能提出基本解决思路',2:'建议较模糊或可执行性较弱',1:'只发现问题，缺乏建议'};
  let depth,solve;
  if(t){
    const depthWords=['问题','原因','本质','深层','洞察','根源','规律','逻辑','分析','判断','现象','趋势','联系','思考','剖析','提炼'];
    const solveWords=['建议','方案','措施','推动','落实','闭环','行动','执行','下一步','解决','优化','落地','跟进','完善','部署','计划','策略','方法','举措'];
    const dCount=depthWords.reduce((s,w)=>s+(t.split(w).length-1),0);
    const sCount=solveWords.reduce((s,w)=>s+(t.split(w).length-1),0);
    const len=t.length;
    if(insightLevel>=4&&(dCount>=2||len>=70))depth='能深入剖析现象、提炼深层问题与规律，思考具备系统性';
    else if(insightLevel>=4||(dCount>=1&&len>=40))depth='能触及关键问题，思考有一定深度';
    else if(insightLevel>=3||dCount>=1)depth='能发现问题并提出一定思考';
    else depth='以事实陈述为主，对问题本质的挖掘可进一步加强';
    if(pushLevel>=4&&(sCount>=2||len>=70))solve='提出较清晰的解决思路与可落地措施建议';
    else if(pushLevel>=4||(sCount>=1&&len>=40))solve='包含一定的改进方向或行动建议';
    else if(pushLevel>=3||sCount>=1)solve='能提出基本解决思路';
    else solve='对后续解决思路与具体措施的着墨较少';
  } else {
    depth=depthMap[insightLevel]||'管理洞察力未记录';
    solve=solveMap[pushLevel]||'建议与推动力未记录';
  }
  return '思考深度——'+depth+'；解决思路——'+solve+'。';
}
function aiSummaryBlock(x){
  const guide=(x.comment||'').trim()?x.comment.replace(/[。；]+$/,'')+'。':analyzeGuide(x);
  const s=aiSummarize(x);
  const parts=[];
  if(guide)parts.push('结合引导力记录，'+guide.replace(/。$/,''));
  if(s)parts.push(s.replace(/。$/,''));
  if(!parts.length)return '';
  return '<div class="ai-summary"><span class="ai-tag">AI 观点总结</span>'+esc(parts.join('；'))+'</div>';
}
function closeMeetingDetail(){document.getElementById('detail_mask').classList.remove('show');}
function openRadarZoom(wrapEl){
  const svg=wrapEl.querySelector('svg');
  const body=document.getElementById('radar_zoom_body');
  body.innerHTML='';
  if(svg){const clone=svg.cloneNode(true);clone.removeAttribute('class');body.appendChild(clone);}
  const p=wrapEl.getAttribute('data-principal')||'';
  document.getElementById('radar_zoom_title').textContent=p?('六维管理能力雷达 · '+p):'六维管理能力雷达（放大）';
  document.getElementById('radar_mask').classList.add('show');
}
function closeRadarZoom(){document.getElementById('radar_mask').classList.remove('show');}
function editFromDetail(id){closeMeetingDetail();showView('meeting');editMeeting(id);}
async function delFromDetail(id){await delMeeting(id);closeMeetingDetail();}
/* ---- 云端 LLM（免密钥，WorkBuddy Cloud）---- */
let _llmModel=null;
function llmStream(body){
  return (async()=>{
    const ctrl=('AbortController' in window)?new AbortController():null;
    const timer=ctrl?setTimeout(()=>ctrl.abort(),150000):null;
    try{
      const stream=await cloud.chat.completions.create(Object.assign({signal:ctrl?ctrl.signal:undefined},body));
      let out='';
      for await(const chunk of stream){
        const d=chunk&&chunk.choices&&chunk.choices[0]&&chunk.choices[0].delta;
        if(d&&typeof d.content==='string')out+=d.content;
      }
      if(!out.trim())throw new Error('AI 返回为空');
      return out;
    }finally{if(timer)clearTimeout(timer);}
  })();
}
async function llmChat(messages){
  if(!_llmModel){
    let ids=[];
    try{const ms=await cloud.models.list();const arr=Array.isArray(ms)?ms:(ms&&ms.data)||[];ids=arr.map(m=>m.id||m.model||m.name).filter(Boolean);}catch(e){}
    _llmModel=['glm-5.3-flash','glm-5.2','glm-5.1','auto'].find(id=>ids.includes(id))||ids[0]||'glm-5.3-flash';
  }
  const body={model:_llmModel,messages:messages,stream:true};
  let out;
  try{out=await llmStream(body);}
  catch(e){
    if(_llmModel!=='auto'){_llmModel='auto';body.model='auto';body.reasoning_effort='low';out=await llmStream(body);}
    else throw e;
  }
  return out;
}
function extractJson(txt){
  const m=(txt||'').match(/\{[\s\S]*\}/);
  if(!m)throw new Error('AI 返回格式异常');
  return JSON.parse(m[0]);
}
const MEET_RUBRIC=`一、角色与任务
你是学校管理评价助手，负责对轮值校长在校办会中提出的管理观点、问题分析、改进建议进行客观评价。
你的任务不是评价文字表达是否漂亮，而是判断观点是否体现了有效的管理思考、清晰的问题分析、可行的解决思路及实际管理价值。
请严格依据提供的观点内容进行评价，不得臆测发言人的实际工作表现、个人能力或未提供的背景信息。

二、评价维度（每个维度1—5分）
维度一：管理分析与判断（重点：是否体现管理洞察力和系统思维）
5分：能够抓住问题本质，揭示底层逻辑，建立清晰的分析框架，并考虑组织整体、长期影响或不同层面的关系。
4分：问题分析深入，逻辑清晰，能够识别关键原因及管理影响。
3分：能够正确识别问题，分析基本合理，但深度、系统性或独特见解有限。
2分：分析较为表面，主要描述现象，关键原因或逻辑关系不够清晰。
1分：缺乏有效分析，观点混乱，或核心判断缺少必要依据。
维度二：建议质量与可执行性（重点：是否提出有效、具体、可落地的解决方案）
5分：建议具体、系统、可执行，能够明确关键行动、实施机制及衡量或复盘方式，具有较强的推广价值。
4分：建议清晰可行，具有明确的实施方向，能够指导实际管理改进。
3分：提出了基本可行的建议，但实施步骤、责任分工或效果衡量不够充分。
2分：建议较笼统，主要停留在原则或口号层面，难以直接执行。
1分：缺乏有效建议，或建议与所分析的问题不匹配。
维度三：管理价值与实际贡献潜力（重点：是否有助于解决学校管理实际问题、提升效率或优化机制）
5分：能够回应重要管理问题，提出具有系统性或创新性的解决思路，并清楚说明预期价值及适用条件。
4分：与学校管理实际联系紧密，能够为具体问题解决或管理机制优化提供明确参考。
3分：具有一定参考价值，但与具体管理场景的连接或预期效果说明不足。
2分：观点具有一般启发性，但与实际管理问题的关联较弱。
1分：难以看出明确的管理应用价值。

三、综合评分规则
三个维度分别评分，每项1—5分。综合评分取三个维度的算术平均值，保留1位小数。
整体等级：4.5—5.0 显著超出预期；3.5—4.4 表现突出；2.5—3.4 符合基本要求；1.5—2.4 部分达到要求；1.0—1.4 未达到基本要求。
3分代表符合基本要求，不应因观点没有特别创新就直接判为低分。4—5分必须有具体内容作为依据，不能仅因篇幅长、结构完整、语言流畅就给高分。若材料不足以判断某方面，应明确说明证据不足，不得自行推断。评价对象仅为本次校办会观点内容，不代表对轮值校长整体履职表现的最终评价。

四、输出格式
请只输出JSON，字段如下：
{"analyze":管理分析与判断得分(整数1-5),"exec":建议质量与可执行性得分(整数1-5),"value":管理价值与实际贡献潜力得分(整数1-5),"overall":综合评分(数字,保留1位小数),"level":"整体等级文本","comment":"一句话评价(简洁客观,适合出现在轮值校长月度评价卡中)","improve":"待提升之处与后续可追问(指出最值得完善的1-2个方面,优先实际问题/实施路径/责任机制/效果衡量/适用边界;提出1个有助于将观点转化为学校实际行动的问题)"}`;
const MONTH_RUBRIC='【决策与判断】（能否判断问题轻重缓急，在职责范围内及时决策；遇到超出权限的事项，能否及时上报或寻求支持）\n5分：判断精准迅速，能从全局视角作出高质量决策，并主动预判问题\n4分：判断较准确，能把握关键，决策稳妥且响应及时\n3分：能按要求作出判断，基本满足日常管理需要\n2分：偶有判断偏差或响应偏慢，需要他人提醒或修正\n1分：判断明显不足，决策迟缓或失误，影响事务推进\n【协调与闭环】（能否明确责任、协调资源、跟进进度，推动事项形成结果；遇到阻碍时能否及时协调解决）\n5分：主动跨部门协调，强力推动重点事项闭环，成效显著\n4分：协调较顺畅，能调动资源并持续跟进，多数事项落地\n3分：能完成基本协调与跟进，推动常规事务推进\n2分：协调主动性不足，推动力度有限，部分事项悬而未决\n1分：协调困难，推动乏力，事项长期无进展\n【风险与责任意识】（能否及时识别并报告安全、舆情、接待等风险，按职责妥善处理，避免问题扩大）\n5分：风险意识强，提前防范并妥善处置；对外形象得体，口碑佳\n4分：能识别常见风险并妥善处理；形象维护较好\n3分：基本具备风险意识，能按规范处理常规情况\n2分：风险意识较弱，偶有疏漏；形象维护需加强\n1分：风险意识不足，出现明显疏漏或形象受损情况';
function aiScoreByText(text){
  const t=(text||'').trim();if(!t)return {insight:null,push:null};
  const insightWords=['发现','问题','原因','分析','本质','深层','洞察','联系','整体','思考','趋势','现象','根源','逻辑','规律'];
  const pushWords=['建议','方案','措施','推动','落实','闭环','行动','执行','下一步','解决','优化','落地','跟进','完善','部署'];
  const iCount=insightWords.reduce((s,w)=>s+(t.split(w).length-1),0);
  const pCount=pushWords.reduce((s,w)=>s+(t.split(w).length-1),0);
  const len=t.length;
  function score(count,l){if(count===0)return 1;if(l<10)return 2;if(count<=2||l<25)return 3;if(count<=4||l<50)return 4;return 5;}
  return {insight:Math.min(5,score(iCount,len)),push:Math.min(5,score(pCount,len))};
}
function levelOf(o){o=+o;if(o>=4.5)return '显著超出预期';if(o>=3.5)return '表现突出';if(o>=2.5)return '符合基本要求';if(o>=1.5)return '部分达到要求';return '未达到基本要求';}
function meetFallback(text){
  const s=aiScoreByText(text);
  const analyze=s.insight,exec=s.push,value=Math.round((analyze+exec)/2);
  const overall=Math.round(((analyze+exec+value)/3)*10)/10;
  return {analyze,exec,value,overall,level:levelOf(overall),comment:'',improve:'',question:''};
}
async function suggestAiScores(){
  if(!isAdmin){toast('请先以管理员身份登录');return;}
  const text=document.getElementById('mt_viewpoint').value.trim();
  if(!text){toast('请先输入轮值校长观点');return;}
  const box=document.getElementById('ai_suggest_box');
  ['ai_analyze','ai_exec','ai_value','ai_overall','ai_level','ai_oneline','ai_improve','ai_question'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent='…';});
  document.getElementById('ai_reason').textContent='AI 正在阅读观点全文并对照评价标准评分…';
  box.style.display='block';box.dataset.insight='';box.dataset.push='';
  let s=null,byLlm=false;
  try{
    const out=await llmChat([
      {role:'system',content:MEET_RUBRIC},
      {role:'user',content:text}
    ]);
    const j=extractJson(out);
    const a=Math.min(5,Math.max(1,Math.round(+j.analyze))),e=Math.min(5,Math.max(1,Math.round(+j.exec))),v=Math.min(5,Math.max(1,Math.round(+j.value)));
    if(a&&e&&v){const ov=(+j.overall)||Math.round(((a+e+v)/3)*10)/10;s={analyze:a,exec:e,value:v,overall:ov,level:levelOf(ov),comment:j.comment||'',improve:j.improve||'',question:j.question||''};byLlm=true;}
  }catch(err){}
  if(!s)s=meetFallback(text);
  document.getElementById('ai_analyze').textContent=s.analyze;
  document.getElementById('ai_exec').textContent=s.exec;
  document.getElementById('ai_value').textContent=s.value;
  document.getElementById('ai_overall').textContent=s.overall;
  document.getElementById('ai_level').textContent=s.level;
  document.getElementById('ai_oneline').textContent=s.comment||'';
  document.getElementById('ai_improve').textContent=s.improve||'';
  document.getElementById('ai_question').textContent=s.question||'';
  document.getElementById('ai_reason').textContent=byLlm?'':'（AI 服务暂不可用，以上为关键词粗略参考分，建议人工复核）';
  box.dataset.insight=s.analyze;box.dataset.push=s.exec;
  toast(byLlm?'AI 已按三维评价标准完成评价':'AI 暂不可用，已生成关键词参考分');
}
function applyAiScores(){
  const box=document.getElementById('ai_suggest_box');
  const i=+box.dataset.insight,p=+box.dataset.push;
  if(!i||!p){toast('请先生成参考得分');return;}
  setScorePick('mt_d_insight',i);setScorePick('mt_d_push',p);
  calcMeetingTotal();toast('已应用参考得分');
}

/* ============ 月度轮值管理 ============ */
function curPeScope(){return {p:document.getElementById('pe_principal').value.trim(),s:document.getElementById('pe_start_date').value,e:document.getElementById('pe_end_date').value};}
function syncMonthlyView(){
  document.getElementById('pe_principal').value=state.principal;
  document.getElementById('pe_start_date').value=state.startDate;
  document.getElementById('pe_end_date').value=state.endDate;
  updateMonthlyDisplay();recalcPeFromStored();
}
function updateMonthlyDisplay(){
  const {p,s,e}=curPeScope();
  document.getElementById('card_principal_disp').textContent=p||'—';
  document.getElementById('card_cycle_disp').textContent=(s&&e)?(s+' 至 '+e):(s||e||'—');
}
function refreshMonthly(){
  // 月度核心结果板块已移除，本函数保留用于触发 recalcPeFromStored 时的同步占位
}
function showMonthlySplit(){
  document.getElementById('monthly_split').classList.remove('hidden');
  document.getElementById('monthly_scope').classList.add('hidden');
  document.getElementById('monthly_eval').classList.add('hidden');
  document.getElementById('monthly_matters').classList.add('hidden');
}
function showMonthlyEval(){
  document.getElementById('monthly_split').classList.add('hidden');
  document.getElementById('monthly_scope').classList.remove('hidden');
  document.getElementById('monthly_eval').classList.remove('hidden');
  document.getElementById('monthly_matters').classList.add('hidden');
}
function showMonthlyMatters(){
  document.getElementById('monthly_split').classList.add('hidden');
  document.getElementById('monthly_scope').classList.remove('hidden');
  document.getElementById('monthly_eval').classList.add('hidden');
  document.getElementById('monthly_matters').classList.remove('hidden');
}
function setBand(id,v){const b=band(v);const el=document.getElementById(id);el.className='band '+(b.cls||'');el.textContent=b.txt;}
async function saveMonthly(mattersOnly){
  if(!isAdmin){toast('请先以管理员身份登录');return;}
  const {p,s,e}=curPeScope();
  if(!p||!s){toast('请先在上方填写轮值校长与轮值周期起始日期');return;}
  const matters=JSON.stringify(getImportantMatters());
  const a=getScorePick('pe_d_judge'),b=getScorePick('pe_d_coord'),c=getScorePick('pe_d_risk');
  const manual=parseFloat(document.getElementById('pe_score_manual').value);
  let score=!isNaN(manual)?manual:avg3(a,b,c);
  const hasScores=(a!=null||b!=null||c!=null||!isNaN(manual));
  if(!mattersOnly&&!hasScores){toast('请完成三项评分或手动输入总分');return;}
  const rec={principal:p,start_date:s,end_date:e};
  if(!mattersOnly||hasScores){
    rec.pe_name=document.getElementById('pe_name').value.trim();
    rec.judge=a;rec.coord=b;rec.risk=c;
    rec.score=(score!=null)?Math.round(score*10)/10:null;
    rec.comment=document.getElementById('pe_comment').value.trim();
    rec.focus=document.getElementById('pe_focus').value.trim();
  }
  rec.key_matters=matters;rec.key_decisions='';rec.work_results='';
  const existEval=DB.principalEvals.find(x=>x.principal===p&&x.startDate===s);
  let re;
  if(existEval){re=await cloud.database.from('principal_evals').update(rec).eq('id',existEval.id);}
  else{re=await cloud.database.from('principal_evals').insert(rec);}
  if(re.error){toast('保存失败：'+(re.error.message||re.error.code));return;}

  state.principal=p;state.startDate=s;state.endDate=e;
  const flagId=document.getElementById('monthly_eval').classList.contains('hidden')?'monthly_saved_matters':'monthly_saved_eval';
  await loadAll();flash(flagId);refreshHome();toast(mattersOnly?'重要事项记录已保存':'月度轮值管理已保存');showMonthlySplit();
}
function calcPeTotal(){const a=getScorePick('pe_d_judge'),b=getScorePick('pe_d_coord'),c=getScorePick('pe_d_risk');const manual=parseFloat(document.getElementById('pe_score_manual').value);if(!isNaN(manual)){document.getElementById('pe_total').textContent=fmt(manual);return;}const v=avg3(a,b,c);document.getElementById('pe_total').textContent=fmt(v);}
function peScoreByText(text){
  const t=text||'';const len=t.length;
  const judgeWords=['决策','判断','决定','拍板','确定','明确','方案','选择','权衡','果断','审慎','分析','评估'];
  const coordWords=['协调','沟通','推动','跟进','落实','闭环','组织','联动','协同','催促','落地','部署','执行'];
  const riskWords=['风险','安全','舆情','形象','稳妥','隐患','预防','妥善处理','投诉','家长','社会','公开','稳定'];
  function count(arr){return arr.reduce((s,w)=>s+(t.split(w).length-1),0);}
  const jc=count(judgeWords),cc=count(coordWords),rc=count(riskWords);
  function score(c,l){if(c===0)return l<20?1:2;if(l<30)return c>=3?4:3;if(c<=2)return 3;if(c<=4)return 4;return 5;}
  const judge=Math.min(5,score(jc,len)),coord=Math.min(5,score(cc,len)),risk=Math.min(5,score(rc,len));
  const parts=[];
  if(judge>=4)parts.push('决策与判断维度展现出较强的分析能力与决断意识');else if(judge>=3)parts.push('决策与判断维度能够完成基本判断');else parts.push('决策与判断维度可进一步加强系统分析与果断决策');
  if(coord>=4)parts.push('协调与闭环维度体现出良好的跨部门联动与闭环能力');else if(coord>=3)parts.push('协调与闭环维度具备常规推动能力');else parts.push('协调与闭环维度可强化资源整合与执行跟进');
  if(risk>=4)parts.push('风险与责任意识维度体现出较强的预防意识与稳妥处置能力');else if(risk>=3)parts.push('风险与责任意识维度具备基本意识');else parts.push('风险与责任意识维度可进一步增强敏感性与应对能力');
  return {judge,coord,risk,comment:parts.join('；')+'。'};
}
function peOneLineSummary(s){
  const items=getImportantMatters();
  const titles=items.map(m=>(m.title||'').trim()).filter(Boolean);
  const dims=[['决策与判断',s.judge],['协调与闭环',s.coord],['风险与责任意识',s.risk]].sort((x,y)=>y[1]-x[1]);
  const strong=dims[0],weak=dims[dims.length-1];
  return '本轮共记录'+items.length+'项重要事项'+(titles.length?'（'+titles.slice(0,3).join('、')+(titles.length>3?'等':'')+'）':'')+'，AI判断'+strong[0]+'表现相对突出（'+strong[1]+'分），'+weak[0]+'仍有提升空间（'+weak[1]+'分），建议后续轮值中重点关注与改进。';
}
async function analyzePeByText(){
  if(!isAdmin){toast('请先以管理员身份登录');return;}
  const text=importantMattersText();
  if(!text){toast('请先添加并填写重要事项记录');return;}
  const box=document.getElementById('pe_ai_box');
  document.getElementById('pe_ai_judge').textContent='…';
  document.getElementById('pe_ai_coord').textContent='…';
  document.getElementById('pe_ai_risk').textContent='…';
  document.getElementById('pe_ai_comment').textContent='';
  document.getElementById('pe_ai_summary').textContent='';
  document.getElementById('pe_ai_reason').textContent='AI 正在阅读重要事项记录全文并对照分值说明评分…';
  box.style.display='block';box.dataset.judge='';box.dataset.coord='';box.dataset.risk='';
  let s=null,byLlm=false;
  try{
    const out=await llmChat([
      {role:'system',content:'你是学校行政管理评估专家。请完整阅读轮值校长本轮值周期内的重要事项记录，严格对照以下分值说明标准，对「决策与判断」「协调与闭环」「风险与责任意识」三个维度分别打分（1-5的整数）。只依据记录本身所体现的处理过程与结果评分，不臆测未提及的内容；某维度缺乏相关记录时从低给分并在理由中说明。\n'+MONTH_RUBRIC+'\n\n只输出JSON，格式：{"judge":整数,"coord":整数,"risk":整数,"comment":"三维度打分依据（可分维度简述）","summary":"一句话总结"}'},
      {role:'user',content:text}
    ]);
    const j=extractJson(out);
    const a=Math.min(5,Math.max(1,Math.round(+j.judge))),b=Math.min(5,Math.max(1,Math.round(+j.coord))),c=Math.min(5,Math.max(1,Math.round(+j.risk)));
    if(a&&b&&c){s={judge:a,coord:b,risk:c,comment:j.comment||'',summary:j.summary||''};byLlm=true;}
  }catch(e){}
  if(!s){
    s=peScoreByText(text);
    s.reason='（AI 服务暂不可用，以上为关键词粗略参考分，建议人工复核）';
    s.summary=peOneLineSummary(s);
  }
  document.getElementById('pe_ai_judge').textContent=s.judge;
  document.getElementById('pe_ai_coord').textContent=s.coord;
  document.getElementById('pe_ai_risk').textContent=s.risk;
  document.getElementById('pe_ai_comment').textContent=s.comment||'';
  document.getElementById('pe_ai_summary').textContent=s.summary||'';
  document.getElementById('pe_ai_reason').textContent=s.reason||'';
  box.dataset.judge=s.judge;box.dataset.coord=s.coord;box.dataset.risk=s.risk;
  toast(byLlm?'AI 已阅读重要事项记录并按分值说明完成评分':'AI 暂不可用，已生成关键词参考分');
}
function applyPeAiScores(){
  const box=document.getElementById('pe_ai_box');
  const j=+box.dataset.judge,c=+box.dataset.coord,r=+box.dataset.risk;
  if(!j||!c||!r){toast('请先生成AI管理分值分析');return;}
  setScorePick('pe_d_judge',j);setScorePick('pe_d_coord',c);setScorePick('pe_d_risk',r);
  calcPeTotal();toast('已应用参考得分');
}
function applyPeManual(){calcPeTotal();toast('已应用手动值');}
function resetPeManual(){document.getElementById('pe_score_manual').value='';calcPeTotal();toast('已恢复自动均值');}
let matterCounter=0;
function addMatterItem(item){
  item=item||{};
  const c=++matterCounter;
  let desc=item.desc||'';
  if(!desc&&(item.content||item.decision||item.result)){
    desc=[item.content,item.decision?('决策建议：'+item.decision):'',item.result?('结果闭环：'+item.result):''].filter(Boolean).join('\n');
  }
  const div=document.createElement('div');div.className='matter-item';div.dataset.id=c;
  div.innerHTML=
    '<div class="mi-head"><span class="mi-title">重要事项 #'+c+'</span><button type="button" class="btn-remove admin-only" onclick="removeMatterItem(this)">删除</button></div>'+
    '<div class="mi-grid">'+
      '<div><label class="fld">日期</label><input type="date" class="mi-date" value="'+esc(item.date||'')+'" data-admin-input></div>'+
      '<div><label class="fld">事项主题</label><input type="text" class="mi-title-input" value="'+esc(item.title||'')+'" placeholder="简要概括事项主题" data-admin-input></div>'+
    '</div>'+
    '<div class="mi-full"><label class="fld">事项描述</label><textarea class="mi-desc" rows="4" placeholder="记录事项背景、处理过程、关键决策与结果闭环等信息" data-admin-input>'+esc(desc)+'</textarea></div>';
  document.getElementById('pe_matters_list').appendChild(div);
  applyEditLock();
}
function removeMatterItem(btn){btn.closest('.matter-item').remove();}
function getImportantMatters(){
  return Array.from(document.querySelectorAll('#pe_matters_list .matter-item')).map(el=>({
    date:el.querySelector('.mi-date').value.trim(),
    title:el.querySelector('.mi-title-input').value.trim(),
    desc:el.querySelector('.mi-desc').value.trim()
  })).filter(it=>it.date||it.title||it.desc);
}
function setImportantMatters(arr){
  document.getElementById('pe_matters_list').innerHTML='';
  matterCounter=0;
  if(!arr||!arr.length){addMatterItem();return;}
  arr.forEach(addMatterItem);
}
function importantMattersText(){
  return getImportantMatters().map(m=>[m.title,m.desc].filter(Boolean).join('；')).join('\n\n').trim();
}
function recalcPeFromStored(){
  const {p,s}=curPeScope();const r=DB.principalEvals.find(x=>x.principal===p&&x.startDate===s);
  ['pe_d_judge','pe_d_coord','pe_d_risk'].forEach(id=>{const box=document.getElementById(id);box.dataset.v='';box.querySelectorAll('button').forEach(b=>b.classList.remove('on'));});
  document.getElementById('pe_name').value='';document.getElementById('pe_comment').value='';document.getElementById('pe_focus').value='';document.getElementById('pe_score_manual').value='';
  setImportantMatters([]);
  document.getElementById('pe_ai_box').style.display='none';
  if(r){
    setScorePick('pe_d_judge',r.judge);setScorePick('pe_d_coord',r.coord);setScorePick('pe_d_risk',r.risk);
    document.getElementById('pe_name').value=r.peName||'';document.getElementById('pe_comment').value=r.comment||'';document.getElementById('pe_focus').value=r.focus||'';
    document.getElementById('pe_score_manual').value=(r.score!=null&&!isNaN(r.score))?r.score:'';
    if(r.importantMatters&&r.importantMatters.length){setImportantMatters(r.importantMatters);}
    else if(r.keyMatters&&r.keyMatters.trim()&&!r.keyMatters.trim().startsWith('[')){setImportantMatters([{date:r.startDate,content:r.keyMatters}]);}
    else{setImportantMatters([]);}
  }
  calcPeTotal();
}
function flash(id){const el=document.getElementById(id);el.classList.add('show');setTimeout(()=>el.classList.remove('show'),1500);}

/* ============ 管理员登录 / 权限 ============ */
function openLogin(){
  if(!window._SHARE_MODE){ isAdmin=true; applyEditLock(); updateAdminUI(); return; }
  document.getElementById('login_mask').classList.add('show');document.getElementById('login_err').textContent='';
}
function closeLogin(){document.getElementById('login_mask').classList.remove('show');}
function switchTab(t){
  document.getElementById('lt_login').classList.toggle('on',t==='login');
  document.getElementById('lt_signup').classList.toggle('on',t==='signup');
  document.getElementById('login_pane').classList.toggle('hidden',t!=='login');
  document.getElementById('signup_pane').classList.toggle('hidden',t!=='signup');
  document.getElementById('login_err').textContent='';
}
async function doLogin(){
  const email=document.getElementById('lg_email').value.trim();
  const pwd=document.getElementById('lg_pwd').value;
  if(!email||!pwd){document.getElementById('login_err').textContent='请输入邮箱与密码';return;}
  const {error}=await cloud.auth.signInWithPassword({email,password:pwd});
  if(error){document.getElementById('login_err').textContent='登录失败：'+((error.message)||'账号或密码错误');return;}
  await afterLogin();
}
let pendingSignup=null;
async function sendCode(){
  const email=document.getElementById('su_email').value.trim();
  if(!email){document.getElementById('login_err').textContent='请输入邮箱';return;}
  const sent=await cloud.auth.sendOtp({email});
  if(sent.error){document.getElementById('login_err').textContent='发送失败：'+(sent.error.message||'');return;}
  pendingSignup={email,verificationId:sent.data.verificationId,isExistingUser:sent.data.isExistingUser};
  document.getElementById('login_err').textContent='验证码已发送，请查收邮箱';
}
async function doSignup(){
  const email=document.getElementById('su_email').value.trim();
  const code=document.getElementById('su_code').value.trim();
  const pwd=document.getElementById('su_pwd').value;
  if(!pendingSignup||pendingSignup.email!==email){document.getElementById('login_err').textContent='请先获取验证码';return;}
  if(!code||!pwd){document.getElementById('login_err').textContent='请输入验证码与密码';return;}
  const completed=await cloud.auth.verifyOtp({email,verificationId:pendingSignup.verificationId,isExistingUser:pendingSignup.isExistingUser,token:code,password:pwd});
  if(completed.error){document.getElementById('login_err').textContent='注册失败：'+(completed.error.message||'');return;}
  pendingSignup=null;
  await afterLogin();
}
async function afterLogin(){
  const {data:session}=await cloud.auth.getSession();
  if(!session){toast('登录状态获取失败');return;}
  const uid=session.user.id;
  const {data:adm}=await cloud.database.from('admins').select('uid').eq('uid',uid).maybeSingle();
  if(adm){isAdmin=true;}
  else{
    const {error}=await cloud.database.from('admins').insert({uid});
    if(!error){isAdmin=true;toast('您已成为首位管理员');}
    else{isAdmin=false;toast('您不是管理员，当前为只读模式');}
  }
  applyEditLock();updateAdminUI();closeLogin();
}
async function adminLogout(){
  if(!window._SHARE_MODE){ toast('本地版保持编辑模式'); return; }
  await cloud.auth.signOut();
  isAdmin=false;applyEditLock();updateAdminUI();toast('已退出管理员');
}
function applyEditLock(){
  document.querySelectorAll('[data-admin-input]').forEach(el=>{el.disabled=!isAdmin;});
  ['mt_d_guide','mt_d_insight','mt_d_push','pe_d_judge','pe_d_coord','pe_d_risk'].forEach(id=>{
    document.getElementById(id).querySelectorAll('button').forEach(b=>b.disabled=!isAdmin);
  });
  document.querySelectorAll('.admin-only').forEach(el=>el.style.display=isAdmin?'':'none');
  document.getElementById('meeting_readonly').classList.toggle('show',!isAdmin);
  document.getElementById('monthly_readonly').classList.toggle('show',!isAdmin);
}
function updateAdminUI(){
  document.getElementById('admin_tag').classList.toggle('show',isAdmin);
  document.getElementById('admin_out').classList.toggle('show',isAdmin);
  document.getElementById('admin_in').style.display=isAdmin?'none':'';
  if(window._SHARE_MODE){ document.querySelector('.admin-zone').style.display='none'; }
}

/* ============ 初始化 ============ */
document.getElementById('pe_principal').addEventListener('input',()=>{state.principal=document.getElementById('pe_principal').value.trim();updateMonthlyDisplay();recalcPeFromStored();refreshMonthly();});
document.getElementById('pe_start_date').addEventListener('input',()=>{state.startDate=document.getElementById('pe_start_date').value;updateMonthlyDisplay();recalcPeFromStored();refreshMonthly();});
document.getElementById('pe_end_date').addEventListener('input',()=>{state.endDate=document.getElementById('pe_end_date').value;updateMonthlyDisplay();refreshMonthly();});
document.getElementById('mt_principal').addEventListener('input',e=>{state.principal=e.target.value.trim();});

async function init(){
  document.getElementById('mt_date').value=todayStr();
  buildScorePick('mt_d_guide',calcMeetingTotal);buildScorePick('mt_d_insight',calcMeetingTotal);buildScorePick('mt_d_push',calcMeetingTotal);
  buildScorePick('pe_d_judge',calcPeTotal);buildScorePick('pe_d_coord',calcPeTotal);buildScorePick('pe_d_risk',calcPeTotal);
  // 已有会话则自动判定管理员
  try{
    const {data:session}=await cloud.auth.getSession();
    if(session){
      const {data:adm}=await cloud.database.from('admins').select('uid').eq('uid',session.user.id).maybeSingle();
      isAdmin=!!adm;
    }
  }catch(e){}
  applyEditLock();updateAdminUI();
  await loadAll();
  showView('home');
}
if(window.BOARD_DEFERRED){ window.__startBoard=init; } else { init(); }
