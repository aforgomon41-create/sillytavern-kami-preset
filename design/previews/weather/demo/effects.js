import {composeAtmosphere,updateScene,drawScene,fallbackPalette} from '../../../../src/frontend/fx/weather.ts';
import {encode} from './model.js';
import {paint,night,paletteKey} from './landscape.js';

const canvas=document.querySelector('#fx'),ctx=canvas.getContext('2d');
let layers=[],cache=new Map(),backKey='',effectKey='',w,h,dpr,elapsed=0,flashAt=3,old;
const level=['light','medium','strong'];
export function refresh(s,fade=true){
 const a=innerWidth,b=innerHeight,d=Math.min(a<720?1.2:1.6,devicePixelRatio);
 const resize=w!==a||h!==b||dpr!==d;
 if(resize){
   w=a;h=b;dpr=d;canvas.width=w*d;canvas.height=h*d;ctx.setTransform(d,0,0,d,0,0);
   old?.remove();
 }
 const bg=paletteKey(s);
 if(resize||bg!==backKey){
   const vista=document.getElementById('vista');
   if(fade&&!resize&&!s.paused){
     old?.remove();
     const cover=document.createElement('canvas');old=cover;cover.id='old';
     cover.width=vista.width;cover.height=vista.height;cover.getContext('2d').drawImage(vista,0,0);
     vista.after(cover);
     requestAnimationFrame(()=>requestAnimationFrame(()=>cover.style.opacity='0'));setTimeout(()=>cover.remove(),910)
   }
   paint(vista,s,w,h,dpr);backKey=bg;
 }
 const key=[s.light,night(s.minutes),s.sky,s.rain,s.power,s.env,s.season,s.air,s.wind,s.temp<=-7,s.temp>=35,s.special.join(),s.level].join('|');
 if(!resize&&effectKey===key)return;
 layers=[];cache.clear();effectKey=key;elapsed=0;flashAt=1.8;
 if(!s.level)return;
 // 模拟器与酒馆共用合成逻辑。月盘由远景绘制，闪电由演示层绘制。
 const signal={atmosphere:encode(s).天气,environment:s.env,season:s.season,night:night(s.minutes)};
 layers=composeAtmosphere(signal,level[s.level-1],w,h,fallbackPalette(s.light?'light':'dark','#87b8db'),w<720);
 for(const scene of layers){
   scene.t=1;
   if(scene.kind==='moon')scene.family='other';
   scene.lightning=false;
 }
}
function lightning(){
 let x=.18*w,y=-1;
 ctx.strokeStyle='#d1ebff';ctx.shadowBlur=10;ctx.shadowColor='#c6deff';
 for(let i=0;i<23;i++){
   let nx=x+Math.sin(i*234+flashAt)*w*.014,ny=y+h*.018;
   ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(nx,ny);ctx.lineWidth=1.6-i*.054;ctx.stroke();
   if(i%6===0){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-12,y+7);ctx.lineTo(x-8,y+12);ctx.lineTo(x-25,y+29);ctx.lineWidth=.6;ctx.stroke()}
   x=nx;y=ny;
 }
}
export function frame(s,dt){
 ctx.clearRect(0,0,w,h);if(!s.level)return;
 elapsed+=dt;
 for(let scene of layers){
   if(dt)updateScene(scene,dt);
   drawScene(ctx,scene,document,cache,false);
 }
 if(['地下','水下','太空'].includes(s.env))return;
 if(s.special.includes('雷电')&&!s.paused){
   if(elapsed>flashAt+.65)flashAt=elapsed+6+Math.random()*5;
   const k=(elapsed-flashAt)/.65;
   if(k>0&&k<1){
     ctx.save();ctx.globalAlpha=.13*Math.sin(Math.PI*k);
     ctx.fillStyle='#c2dcff';ctx.fillRect(0,0,w,h);
     ctx.globalAlpha=.6*Math.sin(Math.PI*k);lightning();ctx.restore();
   }
 }
}
