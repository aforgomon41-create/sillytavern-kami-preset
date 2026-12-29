import {options,marks,clock,day,season,windName,presets,loadScene,describe,encode,decode} from './model.js';
import {refresh,frame} from './effects.js';
const $=id=>document.getElementById(id);
const cloud='M6 16a4.7 4.7 0 0 1-.5-9.2A6.7 6.7 0 0 1 18 8.2a4 4 0 0 1 .2 7.8';
const paths={
 cloud:cloud+'H6',rain:cloud+'M9 14l-2 5m7-4-2 6m7-3-1 3',storm:cloud+'M13 12l-4 5h5l-3 5',
 snow:'M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-1-1-4M20 14l-4 1 1 4M4 14l4 1-1 4M20 10l-4-1 1-4',
 sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.6 1.6M19 5l-1.6 1.6M5 19l1.6-1.6M19 19l-1.6-1.6M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
 moon:'M20.8 14.4A9 9 0 0 1 9.6 3.2a9 9 0 1 0 11.2 11.2Z',
 fog:'M5 10a4 4 0 0 1 2-3 6 6 0 0 1 10.7.8A4 4 0 0 1 21 10M2 13h14m3 0h3M6 17h16M2 21h11',
 spark:'M10 3Q10 12 2 13q8 1 8 9 1-8 9-9-8-1-9-10ZM19 2v6m-3-3h6',
 window:'M4 21V9a8 8 0 0 1 16 0v12H4M12 2v19M4 11h16',
 rainbow:'M2 18a10 10 0 0 1 20 0M6 18a6 6 0 0 1 12 0M10 18a2 2 0 0 1 4 0',
 wind:'M3 8h10a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2.5-2.5M6 16h8a2.5 2.5 0 1 1-2.5 2.5',
 pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',pause:'M8 5v14m8-14v14',
 play:'M6 4v16l14-8Z',focus:'M8 3H3v5m13-5h5v5M8 21H3v-5m13 5h5v-5',
 back:'M3 8h5V3m13 5h-5V3M3 16h5v5m13-5h-5v5',
 sliders:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 code:'M8 3H6v6l-3 3 3 3v6h2M16 3h2v6l3 3-3 3v6h-2',close:'M6 6l12 12M6 18 18 6'
};
function icon(k){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(k==='pause'?2.8:1.65)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'}
for(const node of document.querySelectorAll('[data-i]')){
 if(node.textContent)node.title=node.textContent;
 node.insertAdjacentHTML('afterbegin',icon(node.dataset.i))
}
function action(id,k,title){
 const button=$(id);button.title=title;button.setAttribute('aria-label',title);button.innerHTML=icon(k)
}
let s=loadScene(0),saved=null,mode='',auto=false,focus=false,notifyId;
const panel=$('panel');
function toast(msg){clearTimeout(notifyId);$('notice').textContent=msg;notifyId=setTimeout(()=>$('notice').textContent='',2100)}
function paintRange(node){node.style.setProperty('--fill',(node.value-node.min)/(node.max-node.min)*100+'%')}
function chooseButton(target,text,fn,key){
 const b=document.createElement('button');b.type='button';b.textContent=text;
 if(key)b.insertAdjacentHTML('afterbegin',icon(key));
 b.onclick=fn;target.append(b);return b
}
function pressed(node,v){node.setAttribute('aria-pressed',String(v))}
const sceneButtons=presets.map(([name,key],i)=>chooseButton($('scenes'),name,()=>choose(i),key));
const levelButtons=['关','轻','中','强'].map((x,i)=>chooseButton($('levels'),x,()=>{s.level=i;render()}));
function choose(i){
 stopAuto();s=loadScene((i+presets.length)%presets.length,s);
 render();sceneButtons[s.index].scrollIntoView({inline:'center',block:'nearest',behavior:'smooth'})
}
$('prev').onclick=()=>choose(s.index-1);$('next').onclick=()=>choose(s.index+1);
const selectLabels={env:'环境',season:'季节',sky:'天空',rain:'降水',power:'降水强度',air:'空气状况'};
for(const [key,choices] of Object.entries(options)){
 const el=$(key);el.setAttribute('aria-label',selectLabels[key]);
 for(const value of choices)el.add(new Option(value,value));
 el.onchange=()=>{
   s[key]=el.value;
   if(key==='rain'&&s.rain==='无')s.special=s.special.filter(x=>!['血雨','酸雨','黑雪'].includes(x));
   if(key==='rain'&&s.rain==='雪')s.special=s.special.filter(x=>!['血雨','酸雨'].includes(x));
   if(key==='rain'&&s.rain!=='雪')s.special=s.special.filter(x=>x!=='黑雪');
   render();
 }
}
function toggleTag(tag){
 if(s.special.includes(tag))s.special=s.special.filter(t=>t!==tag);
 else{
  if(s.special.length>=24)return;
  if(tag==='血雨'||tag==='酸雨'||tag==='黑雪'){
   s.special=s.special.filter(x=>!['血雨','酸雨','黑雪'].includes(x));
   s.rain=tag==='黑雪'?'雪':'雨';
  }
  s.special.push(tag)
 }
 render()
}
function addTag(){
 const v=$('custom').value.trim();if(!v)return;
 if(!s.special.includes(v))toggleTag(v);
 $('custom').value='';
}
$('add').onclick=addTag;$('custom').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();addTag()}};
function syncFields(){
 for(const key of [...Object.keys(options),'date','region','spot','wind','temp'])$(key).value=s[key];
 $('localTime').value=clock(s.minutes);
 $('power').disabled=s.rain==='无';
 $('windOut').textContent=s.wind+' 级 · '+windName(s.wind);$('tempOut').textContent=s.temp+' °C';
 paintRange($('wind'));paintRange($('temp'));
 const tags=[...new Set([...marks,...s.special])];
 const root=$('marks');
 if(root.dataset.list!==JSON.stringify(tags)){
   root.dataset.list=JSON.stringify(tags);root.replaceChildren();
   tags.forEach(x=>chooseButton(root,x,()=>toggleTag(x)))
 }
 for(const b of root.children)pressed(b,s.special.includes(b.textContent));
 levelButtons.forEach((b,i)=>pressed(b,s.level===i));
}
function render(fade=true){
 const [desc,key]=describe(s),time=clock(s.minutes);
 document.documentElement.classList.toggle('light',s.light);
 $('calendar').textContent=s.date.split('-').join(' . ')+'　星期'+'日一二三四五六'[new Date(s.date+'T12:00:00').getDay()];
 $('clock').innerHTML=time.replace(':','<b>:</b>');
 $('time').value=s.minutes;$('time').setAttribute('aria-valuetext',time);paintRange($('time'));
 const place=[s.region,s.spot].filter(Boolean).join(' · ')||s.env;
 for(const [id,k,label] of [['weather',key,desc+'  '+s.temp+'°C'],['place','pin',place],['summary',key,desc+' · '+s.temp+'°C · '+s.season+'季 · '+day(s.minutes)]]){
   const span=document.createElement('span');span.textContent=label;$(id).innerHTML=icon(k);$(id).append(span)
 }
 const origin=loadScene(s.index,s);
 const sameSetting=origin.rain===s.rain&&origin.env===s.env&&origin.sky===s.sky&&origin.air===s.air&&origin.special.join()===s.special.join()&&day(s.minutes)===day(origin.minutes);
 $('story').textContent=sameSetting||auto?s.story:'你在这里停下了脚步。\n片刻的安静过后，身后有人轻轻唤了你的名字。';
 action('motion',s.paused?'play':'pause',s.paused?'继续天气动画':'暂停天气动画');
 action('theme',s.light?'moon':'sun',s.light?'切换深色':'切换浅色');
 action('focus',focus?'back':'focus',focus?'退出沉浸':'沉浸阅读');
 action('play',auto?'pause':'play',auto?'停止时间推演':'播放一天的天气演变');
 sceneButtons.forEach((b,i)=>pressed(b,i===s.index&&sameSetting&&!auto));
 if(panel.open&&mode==='controls')syncFields();
 refresh(s,fade);frame(s,0);
}
function show(which,field){
 stopAuto();mode=which;saved=structuredClone(s);
 const json=mode==='source';
 $('heading').textContent=json?'场景 JSON':'气象与场景';
 $('source').hidden=!json;$('controls').hidden=json;
 $('reset').textContent=json?'复制 JSON':'恢复预设';$('apply').textContent=json?'应用':'完成';
 if(json){
   $('editor').value=JSON.stringify(encode(s),null,2);
   $('status').textContent='本演示使用公历，天气七项始终完整输出。'
 }else{syncFields();$('custom').value=''}
 panel.showModal();$('scroll').scrollTop=0;
 if(field)$(field).focus()
}
function dismiss(keep){
 if(!keep&&saved)s=saved;
 saved=null;panel.close();render()
}
panel.oncancel=e=>{e.preventDefault();dismiss(false)};
panel.onclick=e=>{if(e.target===panel){
 const r=panel.getBoundingClientRect();if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)dismiss(false)
}};
$('cancel').onclick=$('close').onclick=()=>dismiss(false);
$('apply').onclick=()=>{
 if(mode==='source'){
  try{s=decode($('editor').value,s)}catch(e){$('status').textContent=e instanceof SyntaxError?'JSON 格式有误，请检查引号和逗号。':e.message;return}
 }else if(!$('date').reportValidity()||!$('localTime').reportValidity())return;
 dismiss(true)
};
$('reset').onclick=async()=>{
 if(mode==='controls'){s=loadScene(s.index,s);s.level=2;render();return}
 const e=$('editor');
 try{await navigator.clipboard.writeText(e.value);$('status').textContent='已复制到剪贴板'}
 catch{e.focus();e.select();$('status').textContent=document.execCommand('copy')?'已复制到剪贴板':'已选中内容，请手动复制'}
};
for(const k of ['region','spot','wind','temp'])$(k).oninput=()=>{
 s[k]=['wind','temp'].includes(k)?Number($(k).value):$(k).value;render(false)
};
$('date').min='1000-01-01';$('date').max='9999-12-31';
$('date').onchange=()=>{if($('date').value){s.date=$('date').value;s.season=season(s.date);render()}};
$('localTime').onchange=()=>{if($('localTime').value){let [a,b]=$('localTime').value.split(':');s.minutes=+a*60+Number(b);render(false)}};
$('settings').onclick=$('weather').onclick=()=>show('controls');
$('clock').onclick=()=>show('controls','localTime');$('place').onclick=()=>show('controls','spot');
$('json').onclick=()=>show('source');
$('theme').onclick=()=>{s.light=!s.light;render()};
$('focus').onclick=()=>{focus=!focus;document.body.classList.toggle('focus',focus);render(false)};
$('motion').onclick=()=>{s.paused=!s.paused;if(s.paused)stopAuto();render(false)};
$('time').oninput=e=>{stopAuto();s.minutes=+e.target.value;render(false)};
function stopAuto(){if(auto){auto=false;action('play','play','播放一天的天气演变')}}
let acc=0,passed=0;
$('play').onclick=()=>{
 if(auto){stopAuto();render(false);return}
 auto=true;acc=0;passed=0;s.paused=false;
 toast('天气推演中 · 一分钟走过一天');advance(0)
};
// 单日演示按场景时刻切换趋势，低温自动换成雨夹雪或雪。
function advance(n){
 if(s.minutes+n>=1440){
    const date=new Date(s.date+'T00:00:00Z');
    date.setUTCDate(date.getUTCDate()+1);
    if(date.getUTCFullYear()<=9999)s.date=date.toISOString().slice(0,10);
 }
 s.minutes=(s.minutes+n)%1440;
 passed+=n;
 const hh=s.minutes/60;
 const row=[
  [0,'晴','无','中',0,'正常'],[4,'少云','无','中',1,'薄雾'],
  [7,'多云','无','中',2,'雾'],[9,'多云','无','中',3,'正常'],
  [11,'阴','雨','小',3,'正常'],[13,'阴','雨','中',4,'正常'],
  [14,'阴','雨','暴',7,'正常','雷电'],[16,'阴','雨','小',3,'薄雾'],
  [17,'少云','无','中',1,'正常','彩虹'],[18,'晴','无','中',2,'正常'],
  [21,'晴','无','中',0,'正常']
 ].filter(r=>hh>=r[0]).pop();
 const [,sky,rain,power,wind,air,tag]=row;
 Object.assign(s,{sky,rain:rain==='无'?rain:s.temp<=0?'雪':s.temp<=2?'雨夹雪':rain,power,wind,air,special:tag&&s.temp>2?[tag]:[]});
 s.story='一叶小舟从桥下穿过，慢慢驶向对岸。\n你坐在渡口的长椅上，看天色一点点变换。';
 if(passed>=1440){stopAuto();toast('一天的天气推演已结束')}
 render(true)
}
let last=0;
function animate(now){
 if(!last)last=now;
 if(!document.hidden&&!s.paused&&now-last>=1000/48){
   const delta=(now-last)/1000,dt=Math.min(.05,delta);last=now;
   if(auto){acc+=delta;if(acc>=60/144){acc-=60/144;advance(10)}}
   frame(s,dt)
 }else if(s.paused)last=now;
 requestAnimationFrame(animate)
}
window.addEventListener('keydown',e=>{
 if(panel.open||e.target.tagName==='INPUT')return;
 if(e.key==='Escape'&&focus)$('focus').click();
 if(e.key==='ArrowRight')$('next').click();
 if(e.key==='ArrowLeft')$('prev').click()
});
document.addEventListener('visibilitychange',()=>{last=0});
let resizing;window.onresize=()=>{clearTimeout(resizing);resizing=setTimeout(()=>render(false),100)};
render(false);requestAnimationFrame(animate);
