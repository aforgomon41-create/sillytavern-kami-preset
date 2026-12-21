/** 预览用的玻璃折射样片，改变构图时手工运行。浏览器配置同 audit:skins。 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json')('playwright');

function render(dark) {
  const canvas = document.createElement('canvas');
  const w = canvas.width = 2160, h = canvas.height = 480;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const { sin, cos, atan2, hypot, exp, min, max, pow } = Math;
  const mix = (a,b,t) => a + (b-a) * min(1,max(0,t));
  const bell = v => exp(-v*v);
  // 以画面高度为一单位。透镜下的同一条光带按曲面法线偏移，三个色道轻微错位。
  const drops = [[.105,.012,.295,.377],[-.52,.168,.111,.108],[.67,-.19,.067,.064],[.56,.29,.039,.038]];
  const backdrop = (x,y,c) => {
    const wave = y + .24*sin(3.7*x + .32) + .32*x - .015;
    const bg = dark ? [16,27,58] : [218,244,255];
    const color = dark ? [29,140,238] : [95,188,255];
    const purple = dark ? [142,85,250] : [171,155,255];
    let v = mix(bg[c],mix(color[c],purple[c],x+.43),bell((wave-.11)/.32));
    v = mix(v,[102,251,255][c],bell((wave+.07)/.105)*bell((x+.32)/.72));
    v = mix(v,[255,193,241][c],bell((wave-.18)/.09)*bell((x-.49)/.32));
    return mix(v,255,bell(wave/.019)*.7+bell((wave-.056)/.006)*.32);
  };
  for (let i=0; i<w*h; i++) {
    const x=(i%w-w/2)/h, y=(Math.floor(i/w)-h/2)/h;
    let rgb=[0,1,2].map(c=>backdrop(x,y,c));
    for(const [cx,cy,rx,ry] of drops) {
      const u=(x-cx)/rx, v=(y-cy)/ry;
      if(Math.abs(u)>2 || Math.abs(v)>2) continue;
      const a=atan2(v,u), r=hypot(u,v)*(rx>.3 ? 1+.12*sin(2*a)+.075*cos(3*a+.72)+.048*sin(4*a-.6) : 1);
      if(r>1) {
        const shade=bell((r-1)/.22)*(.14+.13*sin(a));
        rgb=rgb.map(t=>t*(1-shade));continue;
      }
      const rim=pow(r,7), edge=bell((1-r)/.018);
      const glint=bell((r-.915+.038*sin(a*3))/.033)*pow(Math.abs(cos(a+.87)),12);
      const light=bell((r-.77)/.17)*pow(max(0,cos(a+2)),10);
      for(let c=0;c<3;c++){
        const bend=.7-1.32*rim+.095*(c-1)*rim;
        let t=backdrop(cx+rx*u*bend,cy+ry*v*bend,c);
        t*=1-.42*bell((r-.90)/.083);
        t+=bell((r-.835-.019*(c-1))/.035)*(sin(3*a+.7)+1)*53;
        t+=bell((r-.68)/.06)*pow(max(0,cos(a-1.32)),8)*94;
        rgb[c]=mix(t,255,edge*.95+glint*1.65+light*.84+rim*.1);
      }
      break;
    }
    // 超宽卡片中逐渐融入底色，避免把水滴拉伸成横椭圆。
    const mist = dark ? [27,29,32] : [244,245,247];
    const silver = .23*rgb[0]+.64*rgb[1]+.13*rgb[2];
    for(let c=0;c<3;c++) img.data[i*4+c]=mix(mix(silver,rgb[c],.12),mist[c],(Math.abs(x)-1.4)/.79);
    img.data[i*4+3]=255;
  }
  ctx.putImageData(img,0,0);
  return canvas.toDataURL('image/webp',.935).split(',')[1];
}
const browser = await chromium.launch({executablePath:process.env.KAMI_CHROME});
try {
  const page = await browser.newPage();
  for (const mode of ['light','dark']) {
    const data = await page.evaluate(render,mode==='dark');
    writeFileSync('src/skins-next/horizon/assets/'+mode+'.webp',Buffer.from(data,'base64'));
  }
} finally {await browser.close()}
