// node design/previews/weather/demo/build.mjs
import {build} from 'esbuild';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('.',import.meta.url));
const result=await build({absWorkingDir:dir,entryPoints:['main.js'],write:false,bundle:true,format:'iife',target:'es2020',minify:true,charset:'utf8',legalComments:'none',
  plugins:[{name:'demo-weather',setup(b){
    // 仅在演示打包时开放场景绘制函数。合成多个天气层时，每帧只清屏一次。
    b.onLoad({filter:/[\\/]fx[\\/]weather\.ts$/},({path})=>{
      const code=fs.readFileSync(path,'utf8');
      return {loader:'ts',contents:code+'\nexport {composeAtmosphere,updateScene,drawScene,fallbackPalette,frostFbm,frostRng};'};
    });
  }}]});
const read=name=>fs.readFileSync(dir+name,'utf8');
const html=read('demo.html').replace('/*styles*/',()=>read('style.css')).replace('/*bundle*/',()=>result.outputFiles[0].text.replace(/<\/script/ig,'<\\/script'));
const out=dir+'../../../../dist/场景时钟2.0-天气模拟器.html';
fs.mkdirSync(dir+'../../../../dist/',{recursive:true});
fs.writeFileSync(out,html);
console.log(out,Buffer.byteLength(html));
