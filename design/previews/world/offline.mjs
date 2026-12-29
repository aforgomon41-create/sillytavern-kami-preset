import {readFileSync as read, writeFileSync as save, mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const txt=p=>read(p,'utf8'),old=txt('../world-archive/index.html');
const util=old.slice(old.indexOf('const paths='),old.indexOf('const people='));
const skins=JSON.parse(txt('../../../.cache/frontend/skins.json'));
for(const {manifest} of skins){
  delete manifest.fonts;
  for(const asset of Object.values(manifest.assets||{}))delete asset.url;
}
const imgs=['claude','qwen','gpt','deepseek','kimi','glm','grok','gemini'].map(n=>'data:image/webp;base64,'+read('../../../src/skins-next/ai-'+n+'/assets/portrait.hd.webp').toString('base64'));
const js=s=>'<script>'+s.replace(/<\/script/gi,'<\\/script')+'\n</script>';
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>世界 · 独立面板预览</title><style>body{margin:0;background:#131b29}</style>
<body><div id="host"></div><template id="ui"><style>${txt('style.css')}</style>
<div data-k-surface="archive" id="stage"><div id="bg"></div><div id="control"></div><div id="frame"></div>
<dialog id="sheet" aria-labelledby="cap"></dialog><input id="file" type="file" hidden accept="image/png,image/jpeg,image/webp,image/avif"><div id="toast" hidden></div></div>
</template>`+js(txt('../../../.cache/frontend/runtime.js'))+js('const skins='+JSON.stringify(skins).replaceAll('<','\\u003c')+',imgs='+JSON.stringify(imgs)+';')+js('(()=>{\n'+util+txt('page.js')+'\n})()')+'</body></html>';
mkdirSync('../../../output',{recursive:true});
save('../../../output/世界-独立面板预览.html',html);
console.log('世界-独立面板预览.html',html.length);
