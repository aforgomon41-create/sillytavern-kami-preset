// npm run build:frontend 后执行 node design/previews/world-archive/build.mjs [输出目录]
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const dir=dirname(fileURLToPath(import.meta.url));
const read=path=>readFileSync(resolve(dir,path),'utf8');
const skins=JSON.parse(read('../../../.cache/frontend/skins.json'));
// 离线页只加载预设自带的素材。保留字体栈，缺字体时按皮肤定义回退。
for(const {manifest} of skins){
  delete manifest.fonts;
  for(const asset of Object.values(manifest.assets||{}))delete asset.url;
}
const out=resolve(process.argv[2]||join(dir,'../../../output/世界档案预览'));
mkdirSync(out,{recursive:true});
const script=text=>'<script>'+text.replace(/<\/script/gi,'<\\/script')+'\n</script>';
const source=read('index.html')
  .replace('<!--RUNTIME-->',()=>script(read('../../../.cache/frontend/runtime.js')))
  .replace('<!--CATALOG-->',()=>script('const skins='+JSON.stringify(skins).replaceAll('<','\\u003c')+';'))
  .replace('<!--SKIN_JS-->',()=>script(read('skins.js')))
  .replace('/*LAYOUT*/',()=>read('layout.css'))
  .replace('/*PREVIEW*/',()=>read('preview.css'));
const file=join(out,'世界档案-皮肤联动.html');
writeFileSync(file,source);
console.log(file,skins.length,'套皮肤，',skins.reduce((n,e)=>n+Object.keys(e.manifest.schemes).length,0),'种配色');
