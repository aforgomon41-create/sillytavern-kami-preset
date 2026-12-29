import {weatherChoices} from '../../../../src/scripts/_scene-weather.js';
export const options={
 sky:weatherChoices.天空,rain:weatherChoices.降水,power:weatherChoices.强度.filter(x=>x!=='无'),
 air:weatherChoices.能见度,env:weatherChoices.环境,season:['春','夏','秋','冬']
};
export const marks=['雷电','阵风','彩虹','霜冻','血月','灵潮','孢子','血雨','酸雨','黑雪'];
export const day=t=>t<240?'深夜':t<360?'黎明':t<480?'清晨':t<660?'上午':t<840?'正午':t<1020?'午后':t<1140?'黄昏':t<1320?'夜晚':'深夜';
export const pad=v=>String(v).padStart(2,'0');
export const clock=t=>pad(Math.floor(t/60))+':'+pad(t%60);
export const season=date=>['冬','春','夏','秋','冬'][Math.floor(Number(date.split('-')[1])/3)];
export const windName=n=>['无风','软风','轻风','微风','和风','清劲风','强风','疾风','大风','烈风','狂风','暴风','飓风'][Math.min(n,12)];
export const presets=[
 ['江南烟雨','rain','04-12',20,24,'江南','听雨渡','少云','雨','中',2,16,'薄雾',[],'一盏渔灯浮在水上，照亮了半截船桨。\n岸边有人收起纸伞，朝渡口轻轻招了招手。'],
 ['盛夏雷雨','storm','07-16',15,42,'临安','望潮亭','阴','雨','暴',7,28,'正常',['雷电','阵风'],'远山忽然亮了一瞬。\n还没数到三，雷声已经滚过了整片湖面。'],
 ['冬夜初雪','snow','12-21',21,8,'北境','寒江驿','多云','雪','中',3,-8,'正常',[],'屋檐下的灯笼晃了晃，落下一小簇雪。\n你伸手去接，它在掌心化成了一滴水。'],
 ['秋日斜阳','sun','10-08',17,26,'栖霞','枫桥','晴','无','中',4,21,'正常',[],'晚归的船慢慢靠岸，芦苇丛里惊起几只白鹭。\n一片枫叶旋了半圈，落在你的肩头。'],
 ['山间晨雾','fog','03-25',6,15,'云岫','松溪谷','多云','无','中',1,9,'雾',[],'隔着一层雾，先听见了对岸的钟声。\n等余音散尽，山腰才露出一角飞檐。'],
 ['月下灵潮','spark','08-19',23,12,'灵洲','照月湖','晴','无','中',0,17,'正常',['灵潮'],'湖面泛起点点青光，像有星辰从水底升起。\n你低头望去，倒影里的那个人先眨了眼。'],
 ['窗前听雨','window','05-18',20,32,'江南','客栈西窗','阴','雨','大',5,13,'正常',[],'茶盏还冒着热气，窗上的两道水痕汇作一道。\n楼下的说书人刚好讲到那封迟来的信。','室内'],
 ['雨后初晴','rainbow','06-04',16,3,'临川','白石堤','少云','无','中',1,23,'正常',['彩虹'],'青石板上的水还没干。\n有人指着山的那头，叫你快抬头看。'],
 ['血月降临','moon','11-09',22,36,'旧都','沉星台','晴','无','中',1,4,'薄雾',['血月'],'最后一扇窗也熄了灯。\n红色的月影在江心碎开，像一道缓慢睁开的眼睛。'],
 ['边城风沙','wind','09-12',14,50,'西陲','沙河镇','阴','无','中',8,32,'沙尘暴',['阵风'],'风把细沙推过长街，酒旗在门前绷得笔直。\n对岸的高塔只剩下一个模糊的轮廓。']
];
export function loadScene(index,previous={}){
 const [name,icon,md,hh,mm,region,spot,sky,rain,power,wind,temp,air,special,story,env='室外']=presets[index];
 const date='2026-'+md;
 return {name,icon,index,date,minutes:hh*60+mm,region,spot,sky,rain,power,wind,temp,air,special:[...special],story,env,season:season(date),level:previous.level??2,light:!!previous.light,paused:previous.paused??matchMedia('(prefers-reduced-motion: reduce)').matches}
}
export function describe(s){
 const {sky,rain,wind,minutes:t,special:m,air}=s;
 const strength=options.power.indexOf(s.power);
 const moon=t>=1140||t<330;
 let text=sky==='晴'?(moon?'晴夜':s.temp>33?'烈日':'晴朗'):sky;
 let icon=sky==='晴'?(moon?'moon':'sun'):'cloud';
 if(wind>=6){text=windName(wind);icon='wind'}
 if(air!=='正常'){text=air==='雾'&&t<540&&t>=270?'晨雾':air;icon='fog'}
 if(rain!=='无'){
    text=s.power+rain;icon='rain';
    if(rain==='雨'){
      text=['毛毛雨','小雨','中雨','大雨','暴雨'][strength];
      if(sky==='晴'&&!moon)text='太阳雨';
      if(m.includes('血雨'))text='血雨';
      if(m.includes('酸雨'))text='酸雨';
    }else if(rain==='雪'){
      icon='snow';text=m.includes('黑雪')?'黑雪':wind>=6&&strength>=3?'暴风雪':strength===0?'零星飘雪':s.power+'雪';
    }else{text=rain;if(rain==='雨夹雪')icon='snow'}
 }else if(m.includes('血月')){text='血月';icon='moon'}
 else if(m.includes('彩虹')){text='雨后彩虹';icon='rainbow'}
 else if(m.includes('灵潮')){text='灵潮';icon='spark'}
 else if(m.includes('孢子')){text='孢子';icon='spark'}
 if(m.includes('雷电')){
    text=rain==='雨'&&!m.includes('血雨')&&!m.includes('酸雨')?(strength===4?'雷暴雨':'雷雨'):rain==='无'?'雷电':text+'伴雷电';
    icon='storm';
 }
 const named=m.find(x=>!marks.includes(x));
 if(named)text=rain==='无'?named:text+' · '+named;
 return [text,icon]
}
export function encode(s){
 const [年,月,日]=s.date.split('-').map(Number);
 const 天气={天空:s.sky,降水:s.rain,强度:s.rain==='无'?'无':s.power,风力:s.wind,气温:s.temp,能见度:s.air,特殊:[...s.special]};
 return {历法:'公历',年,月,日,星期:'周'+'日一二三四五六'[new Date(s.date).getUTCDay()],节日:s.festival??'',时:Math.floor(s.minutes/60),分:s.minutes%60,区域:s.region,地点:s.spot,环境:s.env,...(s.season!==season(s.date)?{季节:s.season}:{}),天气}
}
export function decode(value,prev){
 const raw=JSON.parse(value.trim().replace(/^<scene_state>\s*|\s*<\/scene_state>$/g,''));
 const check=(ok,key)=>{if(!ok)throw Error('请检查「'+key+'」的格式或取值')};
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 check(obj(raw),'场景');
 const full=Object.hasOwn(raw,'天气'),wx=full?raw.天气:raw;
 check(obj(wx)&&['天空','降水','气温','风力','能见度','特殊'].some(key=>Object.hasOwn(wx,key)),'天气');
 const int=(x,min,max,k)=>{check(Number.isInteger(x)&&x>=min&&x<=max,k);return x};
 const s={...prev,sky:wx.天空??(wx.降水&&wx.降水!=='无'?'阴':'晴'),rain:wx.降水??'无',power:wx.强度??'中',air:wx.能见度??'正常',temp:int(wx.气温??prev.temp,-45,50,'气温'),wind:int(wx.风力??0,0,17,'风力'),special:wx.特殊??[]};
 if(s.rain==='无'&&s.power==='无')s.power='中';
 check(Array.isArray(s.special)&&s.special.length<=16&&s.special.every(x=>typeof x==='string'&&x.trim()&&x.length<=24),'特殊');
 s.special=[...new Set(s.special)];
 check(s.special.filter(x=>['血雨','酸雨','黑雪'].includes(x)).length<=1,'特殊降水');
 if(s.special.some(x=>x==='血雨'||x==='酸雨'))s.rain='雨';
 if(s.special.includes('黑雪'))s.rain='雪';
 if(full){
   check(!raw.历法||raw.历法==='公历','本演示支持公历');
   const d=encode(prev);
   s.date=int(raw.年??d.年,1000,9999,'年')+'-'+pad(int(raw.月??d.月,1,12,'月'))+'-'+pad(int(raw.日??d.日,1,31,'日'));
   check(new Date(s.date).toISOString().slice(0,10)===s.date,'日期');
   s.minutes=int(raw.时??d.时,0,23,'时')*60+int(raw.分??d.分,0,59,'分');
   s.festival=typeof raw.节日==='string'?raw.节日:'';s.env=raw.环境??'室外';s.season=raw.季节??season(s.date);
   s.region=raw.区域??s.region;s.spot=raw.地点??s.spot;
   for(const a of [s.region,s.spot])check(typeof a==='string'&&a.length<=20,'地点');
 }
 for(const [key,allowed] of Object.entries(options))check(allowed.includes(s[key]),allowed.join(' / '));
 return s;
}
