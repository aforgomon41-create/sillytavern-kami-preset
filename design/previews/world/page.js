const rt=window.KamiRuntimeNext,shell=document.getElementById('host').attachShadow({mode:'open'})
rt.hub().attach(shell)
shell.append(document.getElementById('ui').content.cloneNode(true))
const $=id=>shell.getElementById(id),q=s=>shell.querySelector(s),all=s=>[...shell.querySelectorAll(s)]
const mgr=new rt.SkinManager({load:()=>null,save:()=>{}},rt,skins,window)
const sheet=$('sheet'),frame=$('frame')
Object.assign(paths,{
 world:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-10 10 0 20 10-10 0-20Z',
 user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 6 0 0 1 16 0v2',
 compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16 8l-2 6-6 2 2-6Z',
 grid:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
 list:'M4 5h16M4 12h16M4 19h16', crop:'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M8 8h8v8H8Z',
 pic:'M3 4h18v16H3ZM3 17l6-6 5 5 3-3 4 4M17 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
 gear:'M3 10l2-1 1-2-1-2 3-2 2 1h4l2-1 3 2-1 2 1 2 2 1v4l-2 1-1 2 1 2-3 2-2-1h-4l-2 1-3-2 1-2-1-2-2-1ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 check:'M4 12l5 5L20 6'
})
const people=[
 ['艾琳','航海手记的作者','我的角色',1,'用一本旧日记，追查三十年前消失的航线。','旧港 · 候船厅','把缺角的海图摊在长椅上，抄下灯塔的闪光间隔。','曾在王都档案馆修复航海日志，习惯把旅途见闻压在干花下面。','那本航海日志的最后一页是她亲手撕下的。'],
 ['云岚','南港引航员','核心',1,'能从潮声里分辨出回港的船。','旧港 · 候船厅','正比对潮汐表，手指停在午夜那一行。','来自北方群岛。十年前第一次来南港时，曾跟着渔船穿过整片暗礁。','她认得海图上的那枚旧印章。'],
 ['希尔薇','白塔守望者','核心',1,'很少谈起自己的过去，却记得每一艘船的名字。','旧港 · 观景台','隔着雾观察海面上忽明忽暗的灯火。','从白塔搬到港边后，仍按旧习每晚写一封寄往灯塔的信。','她保留着旧灯塔的第二把钥匙。'],
 ['洛汐','潮汐记录员','主要配角',1,'总是随身带着一只玻璃瓶，里面装着第一场春潮。','旧港 · 候船厅','在售票窗边替旅客登记改签的船票。','在沿海的孤岛长大。她绘制的潮汐图让许多船只平安返航。','她的潮汐记录缺了整整一天。'],
 ['莉娅','巡游乐师','主要配角',0,'一首无名的曲子让她在南港多留了三天。','灯塔 · 石阶','在台阶上辨认灯塔传来的三声音符。','曾在远洋船上为船员演奏。她相信最古老的航线都藏在歌谣里。','她听得懂灯塔传来的短讯。'],
 ['冬青','档案馆管理员','次要配角',0,'白天负责借阅，入夜后才开始真正的工作。','旧城 · 档案馆','把一份旧名册交给了信使。','她在旧城书库整理了十二年的公文，熟知所有航船的登记编号。','名册里有一艘从未出港的船。'],
 ['芙蕾雅','远洋船长','主要配角',0,'习惯在出港前反复擦拭一枚铜罗盘。','北堤 · 船坞','和修船师商量最后一班船的出航时间。','穿越过冰海的船长，三年前带着一箱旧航图回到了故乡。','她接到了延迟起航的密令。'],
 ['星弥','见习观星师','次要配角',1,'热衷为星星取名，夜里比白天更精神。','旧港 · 观景台','用小望远镜对准了灯塔上方的星群。','在山顶天文台抄写星表两年，随身携带着自制的星盘。','星图上多了一颗不该存在的星星。']
].map(([name,role,tier,here,bio,place,now,past,secret],id)=>({name,role,tier,here,bio,place,now,past,secret,id}))
const colors=['#bc6c36','#5b73a1','#947aa9','#356590','#807aaa','#656379','#a17843','#795fb2']
const types={all:'默认配图',bust:'仅半身',full:'仅立绘',avatar:'仅头像',none:'无图'}
const modes={mask:'防剧透',hero:'主角视角',all:'上帝视角'}
const menu={home:['compass','总览','世界总览'],me:['user','我的','我的角色'],cast:['people','图鉴','人物图鉴'],world:['wave','推演','世界推演']}
let page='home',person=0,tab=0,art=0,filter='全部',search='',list=false,open=true,archive=true,world=true,phone=false,style='all',mode='mask',prior=[],shown=new Set(),custom={},crops={},crop=null,uploads={},modal='',oldAttrs=[],timer
const any=()=>archive||world,who=()=>people[person],kind=p=>custom[p.id]||style
const image=p=>uploads[p.id]||imgs[p.id]
const options=(o,v)=>Object.entries(o).map(([k,n])=>`<option value="${k}" ${v===k?'selected':''}>${n}</option>`).join('')
function button(a,label,icon='',cls='',attrs=''){return `<button data-a="${a}" class="${cls}" ${attrs}>${icon?ic(icon,18):''}${label}</button>`}
function icon(a,k,name,cls=''){return button(a,'',k,'square '+cls,`aria-label="${name}" title="${name}"`)}
function radio(a,label,active,k=''){return button(a,label,k,'pill',`aria-pressed="${active}"`)}
function notify(text){clearTimeout(timer);$('toast').textContent=text;$('toast').hidden=false;timer=setTimeout(()=>$('toast').hidden=true,2200)}
function controls(){
 $('control').innerHTML=`<div class="demoBar"><strong class="brand">${ic('world',18)}世界 <small>交互预览</small></strong>
 <select aria-label="切换皮肤" id="skin">${options(Object.fromEntries(mgr.list().map(m=>[m.id,m.name])),mgr.current.manifest.id)}</select>
 ${icon('scheme',rt.current().scheme==='dark'?'moon':'sun','切换深浅配色')}
 <span class="wideOnly sep"></span><select class="wideOnly" aria-label="全局配图" id="images">${options(types,style)}</select>
 <span class="wideOnly">${toggle('archive','角色存档',archive)}${toggle('world','世界推演',world)}</span>
 ${icon('device',phone?'desktop':'phone',phone?'切换电脑布局':'切换手机布局','wideOnly')}
 ${button('demo','模拟','tune','low')} </div>`
}
function toggle(k,text,on){return button('toggle:'+k,`<i></i>${text}`,'','switch',`role="switch" aria-checked="${on}"`)}
function skinChanged(){
 const a=rt.current();oldAttrs.forEach(k=>$('stage').removeAttribute(k))
 for(const [k,v]of Object.entries(a.attrs))$('stage').setAttribute(k,v)
 oldAttrs=Object.keys(a.attrs);$('bg').innerHTML=harbor(a.mode==='light')
 controls()
}
function pages(){return ['home',...(archive?['me',...(mode==='hero'?[]:['cast'])]:[]),...(world?['world']:[])]}
function jump(next,id=0,remember=false){
 if(remember)prior.push({page,person,tab,art,y:q('.scroll')?.scrollTop||0})
 else prior=[]
 page=next;person=id;tab=art=0;shown.clear();draw()
}
function back(){
 const last=prior.pop()
 if(!last)return jump('home')
 ;({page,person,tab,art}=last);shown.clear();draw();if(q('.scroll'))q('.scroll').scrollTop=last.y
}
function nav(){
 return `<nav class="rail"><div class="logo">${ic('world',26)}世界</div>${pages().map(p=>button('page:'+p,`<span>${menu[p][1]}</span><b>${p==='home'?'总览':menu[p][2]}</b>`,menu[p][0],'navBtn',`aria-current="${page===p}"`)).join('')}
 <div class="grow"></div>${button('settings','设置','gear','navBtn opts')}</nav>`
}
function vision(){return `<label class="vision">${ic('eye',16)}${modes[mode]}${ic('down',13)}<select aria-label="视角" id="mode">${options(modes,mode)}</select></label>`}
function draw(){
 if(!any())open=false
 if(!pages().includes(page)&&!(page==='detail'&&archive&&(!person||mode!=='hero')))page='home'
 const detail=page==='me'||page==='detail'
 frame.dataset.phone=phone;frame.className=open?'opened':'closed'
 frame.innerHTML=open?`<main data-k="panel" data-k-level="surface-1" data-layout="floating" class="panel ${detail?'reading':''}">
 ${detail?'':nav()}<div class="body">${detail?profile():`<header><h1>${menu[page][2]}</h1><div class="grow"></div>${vision()}${icon('settings','gear','世界设置','mobile')}${icon('close','close','关闭世界')}</header>
 <div class="scroll content">${page==='home'?home():page==='cast'?gallery():sim()}</div>`}</div></main>`:closed()
 const scroll=q('.reader')
 if(scroll)scroll.onscroll=()=>scroll.style.setProperty('--fade',Math.min(1,scroll.scrollTop/180))
 if(open&&(page==='detail'||page==='me'))bindSwipe()
}
function closed(){
 return `<div class="mock"><div class="excerpt"><small>第 128 楼　·　南港旧街</small><p>最后一班渡轮没有进港。雾从海上翻过堤岸，白色灯塔亮了三次，又静了下来。</p>
 ${any()?button('open',world?'世界推演':'世界档案','book','fromChat'):'<small>角色存档和世界推演已关闭，可在「模拟」里重新开启。</small>'}</div>
 <div class="toolbar"><span>🎨 显示</span><span>🌟 预设设置</span>${any()?button('open','世界','world','primary'):''}<span>🧰 工具箱</span><span>🛡 防护</span></div></div>`
}
function avatar(p){return `<span class="avatar" style="--tone:${colors[p.id]}">${kind(p)==='none'?p.name[0]:`<img alt="" src="${image(p)}">`}</span>`}
function section(t,p=''){return `<div class="between"><h2>${t}</h2>${p?button('page:'+p,'查看全部'+ic('arrow',14),'','link'):''}</div>`}
function home(){
 const hero=people[0], show=archive&&kind(hero)!=='none',cast=archive&&mode!=='hero',present=people.slice(1).filter(p=>p.here)
 return `<section class="banner ${show?'hasHero':''}">${harbor(false,true)}
 ${show?kind(hero)==='avatar'?avatar(hero):`<img class="heroArt" src="${image(hero)}" alt="">`:''}
 <div class="sceneText"><small>${ic('location',15)} 北境群岛　/　南港</small><h2>南港旧街</h2>
 <span>${ic('clock',15)} 4 月 17 日　21:40　${ic('wave',16)} 薄雾</span>
 ${archive?button('page:me',hero.name+'　·　我的角色 '+ic('arrow',14),'','frost'):''}</div></section>
 <div class="columns ${!cast||!world?'single':''}">
 ${cast?`<section>${section('在场人物 <small>'+present.length+'</small>','cast')}<div class="faces">${present.map(p=>button('person:'+p.id,avatar(p)+p.name)).join('')}</div></section>`:''}
 ${world?`<section class="events">${section('环境事件','world')}${eventCard(0)}${mode==='hero'?'':eventCard(1)}</section>`:''}
 ${cast&&world?`<section>${section('最近的场外故事','world')}${story(0)}</section>`:''}
 ${!world&&!cast?`<section>${section('我的近况','me')}<p>${hero.now}</p></section>`:''}</div>`
}
const events=[['渡轮停航','港务处暂停了所有夜航，候船厅开始登记滞留的旅客。',65],['白塔的密信','一封未署名的信连夜送往灯塔，守塔人尚未签收。',30]]
const stories=[['21:25','128','莉娅和冬青在档案馆外交换了抄本，约定在下一次涨潮时碰面。',[4,5]],['20:54','125','芙蕾雅让水手熄灭北堤的引航灯，独自走进了修船厂。',[6]]]
const visible=key=>mode==='all'||shown.has(key)
function mask(k,t){return button('reveal:'+k,`<span>${t}</span><b>揭示</b>`,'lock','mask')}
function eventCard(i){
 const [title,text,n]=events[i]
 if(i&&!visible('e'))return mask('e','未获知的环境事件')
 return button('event:'+i,`<span class="between"><strong>${title}</strong><small>${i?'主角未知':'主角已知'} ${ic('arrow',13)}</small></span><span class="desc">${text}</span><span class="meter"><i style="width:${n}%"></i></span>`,'','event')
}
function story(i){
 const [time,num,text,ids]=stories[i]
 return `<article class="story"><small>${time}　·　第 ${num} 楼</small>${visible('s'+i)?`<p>${text}</p><div class="row">${ids.map(j=>button('person:'+j,avatar(people[j])+people[j].name,'','mini')).join('')}</div>`:mask('s'+i,'场外故事')}</article>`
}
function sim(){return `<div class="timeline">${section('进行中的事件')}${eventCard(0)}${mode==='hero'?'':eventCard(1)}
 ${archive&&mode!=='hero'?`<section>${section('场外故事')}<div class="track">${story(0)}${story(1)}</div></section>`:''}</div>`}
function gallery(){
 return `<div class="row"><label class="search">${ic('search')}<input id="find" aria-label="搜索人物" value="${esc(search)}" placeholder="搜索姓名或身份"></label>${icon('list',list?'grid':'list',list?'切换卡片':'切换列表')}</div>
 <div class="filters">${['全部','在场','离场','核心'].map(n=>radio('filter:'+n,n,filter===n)).join('')}</div><div id="cards" class="${list?'lines':'cards'}">${cards()}</div>`
}
function cards(){
 return people.slice(1).filter(p=>(p.name+p.role).includes(search.trim())&&({全部:true,在场:p.here,离场:!p.here,核心:p.tier==='核心'})[filter]).map(p=>button('person:'+p.id,
 `${list?avatar(p):picture(p,'card')}<span class="caption"><strong>${p.name}</strong><small>${p.role}</small></span>
 <span class="status ${p.here?'here':''}">${p.here?'在场':'离场'}</span>`,'','person')).join('')||'<p>没有符合条件的人物。</p>'
}
function frames(p){
 let k=kind(p)
 return k==='all'?['半身','立绘',...(visible('scene')?['场景']:[])]:[({bust:'半身',full:'立绘',avatar:'头像',none:'无图'})[k]]
}
const cropKey=()=>person+'-'+frames(who())[art]
const defaults=()=>({x:0,y:0,z:1,align:'left'})
function picture(p,context){
 let current=frames(p)[context==='card'?0:art]||frames(p)[0]
 const adj=context==='card'?crops[p.id+'-'+current]||defaults():crop||crops[cropKey()]||defaults()
 return `<span class="canvas" data-sample="${!uploads[p.id]}" data-type="${current}" style="--tone:${colors[p.id]};--x:${adj.x}%;--y:${adj.y}%;--z:${adj.z}">
 ${current==='无图'?`<span class="monogram">${p.name[0]}</span>`:`<span class="backdrop" style="background-image:url('${image(p)}')"></span>${current==='场景'?harbor(false):''}
 <img draggable="false" class="subject" alt="${p.name}" src="${image(p)}">`}</span>`
}
const sections=['近况','关系','认知与秘密','经历','配图']
function profile(){
 const p=who(),fs=frames(p),none=kind(p)==='none',c=crops[cropKey()]||defaults()
 return `<div class="reader scroll ${none?'empty':''}">
 <div class="photo">
 ${picture(p,'hero')}
 <div class="photoTools">${icon('back','back','返回')}<div class="grow"></div>${none?button('file','添加配图','plus','low'):icon('crop','crop','调整构图')}${icon('photoMenu','pic','配图展示')}${icon('close','close','关闭世界')}</div>
 ${none?'':button('zoom','','','zoom','aria-label="查看原图"')}
 <div class="bio" style="text-align:${c.align}"><small>${p.tier}　·　${p.here?'在场':'离场'}</small><h1>${p.name}</h1><strong>${p.role}</strong><p>${p.bio}</p></div>
 ${fs.length>1?`<div class="dots">${fs.map((n,i)=>radio('art:'+i,n,i===art)).join('')}</div>`:''}
 </div><div class="details">
 <div class="tabs">${sections.map((n,i)=>radio('tab:'+i,n,i===tab)).join('')}</div>
 <section id="info">${info(p)}</section></div></div>`
}
function info(p){
 const field=(label,text)=>`<h3>${label}</h3><p>${text}</p>`
 if(tab===0)return `${section('当前动态')}${!p.here&&!visible('away')?mask('away','场外地点与行动'):`<small>${ic('location',14)} ${p.place}</small><p>${p.now}</p>`}
 <hr>${section('基本资料')}${field('身份',p.role)}${field('性格与习惯',p.bio)}${field('背景经历',p.past)}
 ${mode==='hero'?'':visible('goal')?field('核心动机','寻找失航船只，弄清多年前那场雾的来历。'):mask('goal','核心动机')}`
 if(tab===1)return mode==='hero'?'<p>主角视角只显示已知的关系。</p>':people.filter(t=>p.id!==t.id).slice(0,3).map((t,i)=>button('person:'+t.id,avatar(t)+`<span>${t.name}<small>${['同行者','旧识','委托人'][i]}</small></span><span class="grow"></span>${ic('arrow')}`,'','relation')).join('')
 if(tab===2)return field('亲眼所见','港口悬挂起停航的红旗。')+field('听闻 · 港务处','今晚的渡轮可能改在清晨出发。')+(mode==='hero'?'':visible('secret')?field('秘密 · 仅本人知晓',p.secret):mask('secret','人物秘密'))
 if(tab===3)return (kind(p)==='all'&&mode!=='hero'?(visible('scene')?button('scene','查看场景图','pic','low'):mask('scene','场景图')):'')+field('第 117 楼 · 初到南港',p.past)+(world&&mode!=='hero'?stories.map((s,i)=>s[3].includes(p.id)?story(i):'').join(''):'')
 return `<p>${p.name}的展示方式</p>${styleSelect()}${button('file','选择本地图片','pic','low')} <p class="sub">图片只在本页临时展示。预览不请求生图。</p>${uploads[person]?button('remove','恢复示例图','refresh','link'):''}`
}
function styleSelect(){return `<select id="perImage" aria-label="当前人物配图">${options(types,kind(who()))}</select>`}
function pop(title,content,key='normal'){
 modal=key
 sheet.className=key
 sheet.innerHTML=`<div class="between"><h2 id="cap">${title}</h2>${icon('cancel','close','关闭对话框')}</div>${content}`
 if(!sheet.open)sheet.showModal()
}
function dismiss(){sheet.close();sheet.replaceChildren();crop=null;modal=''}
function demo(){pop('模拟预设状态',`<div class="stack">${toggle('archive','角色存档',archive)}${toggle('world','世界推演',world)}
 <label>所有人物配图<select id="allImages">${options(types,style)}</select></label>
 <small>两个功能都关掉时，按钮条里的「世界」消失。切换全局配图会重置单个人物的展示方式。</small>
 ${button('cancel','完成','','primary')}</div>`,'demo')}
function cropper(){
 const p=who();crop={...(crops[cropKey()]||defaults())}
 const {width:w,height:h}=q('.photo').getBoundingClientRect()
 pop('调整构图',`<div class="editPic" style="aspect-ratio:${w}/${h};width:min(100%,${w/h*51}dvh);height:auto">${picture(p,'crop')}<div class="bio" style="text-align:${crop.align}"><small>${p.tier} · ${p.role}</small><h1>${p.name}</h1><p>${p.bio}</p></div></div>
 <div class="between"><small>拖动图片 · 双指缩放</small>${button('reset','重置','refresh','link')}</div>
 <input type="range" min="1" max="2.5" step=".01" id="scale" aria-label="图片缩放" value="${crop.z}">
 <div class="filters">${['左下','居中','右下'].map((v,i)=>radio('align:'+i,v,['left','center','right'][i]===crop.align)).join('')}</div>
 ${button('save','应用构图','check','primary')}`,'crop')
 const box=q('.editPic'),ptr=new Map()
 let prev
 function center(){
  const [a,b=a]=[...ptr.values()]
  return {x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,d:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)}
 }
 box.onpointerdown=e=>{box.setPointerCapture(e.pointerId);ptr.set(e.pointerId,e);prev=center()}
 box.onpointermove=e=>{
  if(!ptr.has(e.pointerId))return
  ptr.set(e.pointerId,e);const v=center()
  if(prev.d&&v.d)crop.z=Math.min(2.5,Math.max(1,crop.z*v.d/prev.d))
  for(const k of ['x','y'])crop[k]=Math.min(40,Math.max(-40,crop[k]+(v[k]-prev[k])*100/(k==='x'?box.clientWidth:box.clientHeight)))
  prev=v;syncCrop()
 }
 box.onpointercancel=box.onpointerup=e=>{ptr.delete(e.pointerId);if(ptr.size)prev=center()}
}
function syncCrop(){
 const canvas=q('.editPic .canvas')
 for(const k of ['x','y','z'])canvas.style.setProperty('--'+k,crop[k]+(k==='z'?'':'%'))
 q('.editPic .bio').style.textAlign=crop.align;$('scale').value=crop.z
 all('#sheet .pill').forEach((b,i)=>b.setAttribute('aria-pressed',String(['left','center','right'][i]===crop.align)))
}
function bindSwipe(){
 const el=q('.photo')
 if(!el)return
 let start
 el.ontouchstart=e=>{start=e.touches.length===1?e.touches[0]:null}
 el.ontouchend=e=>{
  if(!start)return
  const dx=e.changedTouches[0].clientX-start.clientX,dy=e.changedTouches[0].clientY-start.clientY,n=frames(who()).length
  if(n>1&&Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.4){art=(art+(dx<0?1:-1)+n)%n;draw()}
 }
}
function redraw(){
 const y=q('.scroll')?.scrollTop||0;draw()
 if(q('.scroll'))q('.scroll').scrollTop=y
}
function resetStyle(v){style=v;custom={};art=0;draw();controls()}
function scheme(id,name){const m=mgr.entry(id).manifest;mgr.applyPreview(id,m.schemes[name]?name:m.defaultScheme)}
function changeMode(v){mode=v;shown.clear();art=0;prior=[];draw()}
shell.addEventListener('change',e=>{
 const {id,value}=e.target
 if(id==='skin')scheme(value,rt.current().scheme)
 if(id==='images'||id==='allImages')resetStyle(value)
 if(id==='perImage'){custom[person]=value;art=0;dismiss();draw()}
 if(id==='mode'||id==='viewMode')changeMode(value)
 if(id==='file'){
  const file=e.target.files[0]
  if(!file||!/^image\/(png|jpeg|webp|avif)$/.test(file.type))return
  const url=URL.createObjectURL(file),img=new Image(),i=person
  img.onload=()=>{if(uploads[i])URL.revokeObjectURL(uploads[i]);uploads[i]=url;custom[i]='bust';delete crops[i+'-半身'];art=0;dismiss();draw()}
  img.onerror=()=>{URL.revokeObjectURL(url);notify('图片读取失败')};img.src=url;e.target.value=''
 }
})
shell.addEventListener('input',e=>{
 if(e.target.id==='find'){search=e.target.value;$('cards').innerHTML=cards()}
 if(e.target.id==='scale'){crop.z=+e.target.value;syncCrop()}
})
sheet.oncancel=()=>{sheet.replaceChildren();crop=null;modal=''}
shell.addEventListener('click',e=>{
 const btn=e.target.closest('[data-a]')
 if(!btn)return
 const [a,v]=btn.dataset.a.split(':')
 switch(a){
 case 'scheme':{const choices=Object.keys(mgr.current.manifest.schemes);scheme(mgr.current.manifest.id,choices[(choices.indexOf(rt.current().scheme)+1)%choices.length]);return}
 case 'device':phone=!phone;controls();break
 case 'toggle':
  if(v==='archive')archive=!archive;else world=!world
  if(!any())open=false
  else if(!open&&modal==='demo')open=true
  prior=[];shown.clear();if(!archive||!world)page='home';art=0
  controls();draw();if(modal==='demo')demo();return
 case 'close':open=false;break
 case 'open':open=true;return jump('home')
 case 'demo':return demo()
 case 'settings':return pop('世界设置',`<div class="stack"><label>信息视角<select id="viewMode">${options(modes,mode)}</select></label>
 ${world?'<label>同时进行的环境事件<select><option>2 件</option><option>1 件</option></select></label><label>戏剧冲突频率<input type="range" aria-label="戏剧冲突频率" value="50"></label>':''}
 ${archive&&world?'<label>每轮场外人物<select><option>2 人</option><option>1 人</option><option>3 人</option><option>暂停</option></select></label>':''}
 <small>推演参数仅作布局演示，视角切换在本页生效。</small>${button('cancel','完成','','primary')}</div>`)
 case 'page':return jump(v,0,page==='home'&&v==='me')
 case 'person':return jump('detail',+v,true)
 case 'back':return back()
 case 'cancel':return dismiss()
 case 'reveal':shown.add(v);return redraw()
 case 'list':list=!list;break
 case 'filter':filter=v;break
 case 'event':return pop(events[v][0],`<p>${events[v][1]}</p><p>${+v?'主角未知 · 仅守塔人知晓':'主角已知 · 港口公开告示'}</p><small>事件进度　${events[v][2]}%</small>`)
 case 'art':art=+v;break
 case 'tab':tab=+v;redraw();if(q('.reader').clientWidth<720)q('.reader').scrollTo({top:q('.photo').offsetHeight-56,behavior:'smooth'});return
 case 'scene':art=2;break
 case 'photoMenu':return pop('人物配图',`<div class="stack">${styleSelect()}${button('file','选择本地图片','pic','low')}${kind(who())!=='none'?button('crop','调整构图','crop','low'):''}<small>所选图片仅在本页展示。</small></div>`)
 case 'zoom':return pop(who().name+' · '+frames(who())[art],frames(who())[art]==='场景'?q('.canvas').outerHTML:`<img alt="${who().name}" src="${image(who())}">`,'lightbox')
 case 'file':return $('file').click()
 case 'remove':URL.revokeObjectURL(uploads[person]);delete uploads[person];delete custom[person];art=0;break
 case 'crop':return cropper()
 case 'align':crop.align=['left','center','right'][+v];return syncCrop()
 case 'reset':crop=defaults();return syncCrop()
 case 'save':crops[cropKey()]={...crop};dismiss();break
 }
 draw()
})
document.addEventListener('kami:skin-changed',skinChanged)
scheme('horizon','dark');skinChanged();draw()
