import {frostFbm as noise, frostRng} from '../../../../src/frontend/fx/weather.ts';

const tau=Math.PI*2;
export const night=t=>t<330||t>=1140;
export const dusk=t=>(t>=285&&t<420)||(t>=990&&t<1170);
export function paletteKey(s) {
  return [s.light,s.sky,s.air,s.env,s.season,s.special.join(),s.temp<0,s.temp>32,Math.floor(s.minutes/20),s.index].join('/');
}
// 水墨山水。山、树、灯、倒影仅在环境变化时绘制。
export function paint(canvas,s,w,h,dpr){
 let R=frostRng(1671);const g=canvas.getContext('2d'),rr=(a,b)=>a+(b-a)*R();
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);g.scale(dpr,dpr);
 const light=s.light,t=s.minutes,dark=night(t),warm=dusk(t),blood=s.special.includes('血月'),sand=/沙|尘/.test(s.air);
 const small=w<700,shore=h*.677,unit=Math.min(h/850,w/1100),u=Math.max(.53,unit);
 const starry=s.env==='太空',water=s.env==='水下',cave=s.env==='地下';
 const colors=water?['#031c34','#156481','#65bdd0','#064062','#022237','#011725']:
 blood?['#160f26','#562942','#f7876a','#431e36','#251429','#100b1d']:
 sand?['#221f2b','#926644','#fed295','#7a4937','#412c28','#1a1a21']:
 warm?['#122138','#625878','#ffb674','#523e56','#30273c','#130f25']:
 dark||starry?['#071327','#1c4162','#94bcc8','#213f57','#102639','#06101e']:
 s.sky==='阴'?['#101f33','#345572','#90b2c2','#24445b','#102d41','#071927']:
 ['#102b4d','#2a7294','#b6d9da','#205870','#12394c','#071d2d'];
 const [top,mid,mist,ridge,near,black]=light?['#a8c1ce','#dde9ec',warm?'#ffe2af':'#f3f8f3','#7195a3','#406677','#1e3a4b']:colors;
 const grad=(y,Y,list)=>{let v=g.createLinearGradient(0,y,0,Y);list.forEach(([n,c])=>v.addColorStop(n,c));return v};
 const dot=(x,y,r,c)=>{g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,tau);g.fill()};
 const halo=(x,y,r,color)=>{let a=g.createRadialGradient(x,y,0,x,y,r);a.addColorStop(0,color);a.addColorStop(1,color.slice(0,7)+'00');g.fillStyle=a;g.fillRect(x-r,y-r,r*2,r*2)};
 const line=(points,color,thick=1,fill=false)=>{g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));if(fill){g.closePath();g.fillStyle=color;g.fill()}else{g.lineWidth=thick;g.strokeStyle=color;g.stroke()}};
 const lamp=(x,y,r)=>{halo(x,y,r*12,'#ff9a3244');halo(x,y,r*5,'#ffaf4966');dot(x,y,r,'#ffe1a2')};
 g.fillStyle=grad(0,shore,[[0,top],[.5,mid],[.99,mist]]);g.fillRect(0,0,w,h);
 if(cave){g.fillStyle=black;g.fillRect(0,0,w,h);halo(w*.5,h*.6,h*.8,'#755544a0');return}
 const cx=w*(small?.817:.784),cy=h*(.165+.026*Math.cos(t/220)),rad=Math.min(h*.051,w*.056);
 if(dark||starry||blood){
   g.globalAlpha=starry?1:s.sky==='阴'?.17:.78;
   for(let i=0;i<w*h/2600;i++)dot(R()*w,R()*shore,rr(.15,1.15),R()<.7?'#f4f5ff9f':'#adcfff90');
   g.globalAlpha=1;
 }
 if(!water&&(s.sky!=='阴'||blood)){
   const col=blood?'#ff694e':dark?'#d5efff':warm?'#ffcf81':'#fff2ce';
   g.globalAlpha=light?.78:s.sky==='多云'?.64:.94;
   halo(cx,cy,rad*6,col+'45');halo(cx,cy,rad*2.15,col+'65');halo(cx,cy,rad*1.22,col+'bb');
   dot(cx,cy,rad,col);
   if(dark||blood){g.save();g.clip();for(let i=0;i<125;i++)dot(cx+rr(-rad,rad),cy+rr(-rad,rad),R()*rad*.19,'#1b426c10');g.restore()}
   g.globalAlpha=1;
 }
 if(starry){halo(w*.1,h*.64,w*.64,'#7742ce65');halo(w*.83,h*.8,w*.54,'#14bcd255');return}
 // 两个尺度的云带，噪声用于勾出破碎边界。
 const cw=small?220:430,ch=130,cloud=document.createElement('canvas');cloud.width=cw;cloud.height=ch;
 const cg=cloud.getContext('2d'),img=cg.createImageData(cw,ch);
 for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){
   const v=y/ch,q=x/cw,n=noise(q*6,v*14+.7*noise(q*9,v*9,28),116,5);
   const k=(y*cw+x)*4;
   img.data[k]=warm?255:195;img.data[k+1]=warm?190:222;img.data[k+2]=warm?167:237;
   img.data[k+3]=Math.max(0,n-.42)*(s.sky==='晴'?60:s.sky==='少云'?109:208)*(1+.55*Math.cos(14*v));
 }
 cg.putImageData(img,0,0);g.drawImage(cloud,0,0,w,shore);
 if(s.special.includes('彩虹')){
   for(let i=0;i<7;i++){g.strokeStyle='hsla('+i*41+',90%,75%,.27)';g.lineWidth=4*u;g.beginPath();g.arc(w*.66,shore,w*.37-i*4*u,Math.PI,2*tau);g.stroke()}
 }
 function pine(x,y,len,col){
    g.strokeStyle=col;g.lineWidth=Math.max(.5,len*.026);g.beginPath();g.moveTo(x,y);g.lineTo(x+len*.035,y-len);g.stroke();
    for(let i=1;i<12;i++){
      let a=i/13,b=y-len*(1-a),dx=len*.26*a*rr(.46,1.09);
      line([[x+len*.026,b-len*.16],[x+dx,b+len*rr(.01,.12)],[x,b+len*.023],[x-dx*rr(.56,1.33),b+len*.14]],col,1,true)
    }
 }
 R=frostRng(4517);
 // 各山脊高度按距视野中心的距离变化，中央为河谷。
 for(let layer=0;layer<5;layer++){
   const path=[],a=layer,base=shore-h*(.138-.029*a),color=[ridge,ridge,near,near,black][a];
   const step=1.6;
   for(let x=-2;x<=w+step;x+=step){
     let f=x/w,e=Math.pow(Math.abs(f-.51)*1.96,1.34);
     const n=noise(f*5.6,2.27,181+a*167,7);
     const y=base-h*((.15-.026*a)+e*(.39-.041*a))*(n*.97+.32)+h*(.045*Math.sin(f*10+3*a));
     path.push([x,Math.min(shore-1,y)]);
   }
   g.globalAlpha=[.37,.48,.65,.81,.94][a];
   line([[0,shore],...path,[w,shore]],color,1,true);
   if(a>=2)for(let i=0;i<path.length;i+=2){
     const [x,y]=path[i];if(Math.abs(x/w-.5)<.28&&a===4)continue;
     pine(x,y+3,rr(2,4+2.5*a)*u,color);
   }
   g.globalAlpha=1;
   g.fillStyle=grad(shore-h*.25,shore,[[0,mist+'00'],[.58,mist+'24'],[1,mist+(a===4?'49':'a0')]]);g.fillRect(0,shore-h*.25,w,h*.25);
 }
 // 水平雾缕
 for(let i=0;i<62;i++){
   g.save();g.translate(rr(0,w),rr(h*.48,shore));g.scale(1,rr(.016,.075));halo(0,0,rr(.06,.32)*w,mist+'26');g.restore();
 }
 const edgeY=shore-3;
 const tx=w*(small?.131:.156),ty=edgeY-8*u;
 function roof(x,y,r){
   g.beginPath();g.moveTo(x-r,y-6*u);g.quadraticCurveTo(x-r*.36,y-3*u,x,y-r*.58);
   g.quadraticCurveTo(x+r*.36,y-3*u,x+r,y-6*u);g.lineTo(x+r*.68,y+1.4*u);g.lineTo(x-r*.68,y+1.4*u);g.closePath();g.fillStyle=black;g.fill();
   g.strokeStyle=s.season==='冬'?'#c9e0ecaf':'#a3bcc656';g.lineWidth=u;g.stroke();
 }
 function hall(x,y,r){
   g.fillStyle=near;g.fillRect(x-r*.69,y-r*.56,r*1.38,r*.56);
   g.fillStyle=black;g.fillRect(x-r*.62,y-r*.56,r*1.24,r*.56);
   for(let i=-2;i<=2;i++)if(R()<.75){
      g.fillStyle=dark||warm?'#ffce83':'#edba77a6';g.fillRect(x+i*r*.225-r*.06,y-r*.39,r*.115,r*.26);
      halo(x+i*r*.225,y-r*.27,r*.32,'#ff902738')
   }
   roof(x,y-r*.56,r);
 }
 // 左岸塔楼与沿岸民居
 for(let i=0;i<70;i++){
   let x=R()>.47?rr(0,w*.3):rr(.72*w,w);
   pine(x,shore,rr(6,65)*u*(.5+Math.abs(.5-x/w)),near);
 }
 let y=ty;
 for(let i=0;i<5;i++){let r=(32-i*3.7)*u;hall(tx,y,r);y-=r*.86}
 line([[tx,y+4*u],[tx,y-26*u]],black,1.5*u);for(let i=0;i<4;i++)dot(tx,y-u*(4+i*4),u*(2.8-i*.48),black);
 for(let i=0;i<40;i++){
   const x=R()<.64?rr(0,w*.35):rr(w*.71,w);
   if(Math.abs(x-tx)>23*u)hall(x,shore-rr(0,7)*u,rr(8,23)*u)
 }
 const lights=[];
 for(let i=0;i<56;i++){const x=R()<.6?R()*w*.38:rr(w*.68,w);const r=rr(.45,1.65)*u;lights.push([x,r]);lamp(x,shore-rr(2,9)*u,r)}
 g.fillStyle=grad(shore,h,[[0,mist],[.18,ridge],[.58,near],[1,black]]);g.fillRect(0,shore,w,h-shore);
 // 调用已绘制的河岸切片，倒映在波纹中。
 const ref=document.createElement('canvas');ref.width=canvas.width;ref.height=Math.round((h-shore)*dpr);
 ref.getContext('2d').drawImage(canvas,0,Math.round(shore*dpr)-ref.height,ref.width,ref.height,0,0,ref.width,ref.height);
 for(let y=0;y<h-shore;y+=1.5){
    const d=y/(h-shore),offset=rr(-1,1)*(3+d*30);
    g.globalAlpha=.5*(1-d);g.drawImage(ref,0,Math.max(0,ref.height-(y+2)*dpr),ref.width,2*dpr,offset,shore+y,w,2);
 }
 g.globalAlpha=1;
 for(let i=0;i<1600;i++){
   const q=R(),x=R()*w,y=shore+q*(h-shore);
   g.fillStyle=R()<.6?'#c0eeff24':'#031b3031';g.fillRect(x,y,rr(1,25)*(.38+q),rr(.35,1.2));
 }
 for(let [x,r] of lights)for(let i=0;i<20;i++){
   const d=R();g.globalAlpha=(1-d)*.61;g.fillStyle='#ffbd62';g.fillRect(x+rr(-4,4)*d,shore+d*d*r*88,rr(.8,6),.9);
 }
 g.globalAlpha=1;
 // 带篷小舟和一盏渔火
 const bx=w*(small?.73:.755),by=shore+h*.066,bu=small?.6:u;
 g.save();g.translate(bx,by);g.scale(bu,bu);
 line([[-57,-8],[-32,-4],[32,-4],[65,-12],[48,1],[32,4],[-43,4]],black,1,true);
 g.fillStyle=near;g.beginPath();g.ellipse(0,-5,23,17,0,Math.PI,tau);g.fill();g.strokeStyle=black;g.lineWidth=2;g.stroke();
 for(let a=-12;a<=13;a+=6)line([[a,-19+Math.abs(a)*.23],[a,-4]],black,1);
 line([[37,-6],[34,-31],[45,-31]],black,1.6);line([[43,-31],[43,-22]],black);
 lamp(43,-20,3.4);for(let i=0;i<32;i++){g.fillStyle='#ffd28f70';g.fillRect(43+rr(-6,5),rr(5,37),rr(1,6),.8)}
 g.restore();
 for(let side=0;side<2;side++){
   g.save();if(side){g.translate(w,0);g.scale(-1,1)}
   line([[0,h*.72],[w*.055,h*.756],[w*.177,h*.817],[w*.34,h],[0,h]],black,1,true);
   for(let i=0;i<17;i++){const x=rr(0,.12*w);pine(x,h*.77+x*.69,(1-x/(w*.15))*rr(40,173)*u,black)}
   g.restore()
 }
 if(water){g.fillStyle='#075a80ad';g.fillRect(0,0,w,h)}
 if(s.env==='室内'||s.env==='半室外'){
   const r=s.env==='室内'?.075:.027;g.fillStyle=black+'cf';
   for(let x of [0,w-w*r])g.fillRect(x,0,w*r,h);
   if(s.env==='室内')for(let x of [.17,.83])g.fillRect(w*x,0,7*u,h);
   g.fillRect(0,0,w,h*.055);g.fillRect(0,h*.78,w,h*.04);
 }
 // 细粒纸纹
 const paper=document.createElement('canvas');paper.width=paper.height=160;
 const p=paper.getContext('2d'),image=p.createImageData(160,160);
 for(let i=0;i<image.data.length;i+=4){image.data[i]=image.data[i+1]=image.data[i+2]=R()<.5?255:0;image.data[i+3]=R()*12}
 p.putImageData(image,0,0);g.fillStyle=g.createPattern(paper,'repeat');g.fillRect(0,0,w,h);
}
