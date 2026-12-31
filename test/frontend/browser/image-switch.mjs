/** 用旧版发布包的实际工具箱和图片库进行热切换。独立浏览器，拦截所有网络请求。
 * node test/frontend/browser/image-switch.mjs [新包.json 或 --src] [旧包.json] */
import {createRequire} from 'node:module';
import {existsSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {expandPanelGestures,flattenScriptTrees} from '../../../build/kami-doc.mjs';

const {chromium}=createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json')('playwright');
const fromPreset=file=>flattenScriptTrees(JSON.parse(readFileSync(file,'utf8')).extensions.tavern_helper.scripts)
  .find(x=>x.name.includes('工具箱')).content;
const legacy='kami-v0.94-70-20261230.json';
const old=fromPreset(process.argv[3] || (existsSync('mirror/'+legacy)?'mirror/':'dist/')+legacy);
const current=process.argv[2] && process.argv[2]!=='--src' ? fromPreset(process.argv[2])
  : expandPanelGestures(process.cwd(),readFileSync('src/scripts/60-工具箱.js','utf8'));
const browser=await chromium.launch({executablePath:process.env.KAMI_CHROME});
try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.request().isNavigationRequest()
    ?route.fulfill({contentType:'text/html',body:'<!doctype html><body><div id="chat"></div></body>'}):route.abort());
  await page.addInitScript(()=>{
    if (parent!==window) return;
    window.KamiRuntimeNext={};
    window.SillyTavern={getContext:()=>({chatId:'chat',characterId:1,chat:[],chatCompletionSettings:{}})};
    window.closes=0;
    window.blocked=0;
    const close=IDBDatabase.prototype.close, open=IDBFactory.prototype.open;
    IDBDatabase.prototype.close=function(){
      if(this.name==='kami-image-db-v1') window.closes++;
      return close.call(this);
    };
    IDBFactory.prototype.open=function(...args){
      const req=open.apply(this,args);
      if(args[0]==='kami-image-db-v1') req.addEventListener('blocked',()=>window.blocked++);
      return req;
    };
    window.check=async(fn)=>Promise.race([fn(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('读取图片超时')),4000))]);
    window.seed=async id=>{
      const canvas=document.createElement('canvas');
      canvas.width=id==='first'?80:640;canvas.height=id==='first'?72:720;
      canvas.getContext('2d').fillRect(0,0,32,32);
      const blob=await new Promise(r=>canvas.toBlob(r));
      await window.db.saveGeneratedImage({id,chatId:'chat',slotKey:'key',blob,thumbBlob:id==='first'?blob:null,source:'wrapper'});
      return [...new Uint8Array(await blob.arrayBuffer())];
    };
  });
  await page.goto('http://localhost/upgrade');
  async function mount(script){
    await page.evaluate(()=>document.querySelector('iframe')?.remove());
    const handle=await page.evaluateHandle(()=>document.body.appendChild(document.createElement('iframe')));
    const frame=await handle.contentFrame();
    await frame.evaluate(()=>{window.SillyTavern=parent.SillyTavern;window.getVariables=()=>({});window.replaceVariables=()=>{};});
    // 暴露当前实例的 db 引用，仅供测试写入与核对合成图片。
    const code=script.replace('IMAGE_DB = createKamiImageDb(','HOST.db = IMAGE_DB = createKamiImageDb(');
    assert.notEqual(script,code);
    await frame.addScriptTag({content:code});
  }
  await mount(old);
  const first=await page.evaluate(()=>window.check(async()=>{
    const bytes=await window.seed('first');
    await window.db.createGallery({name:'保留',imageIds:['first']});
    await window.db.putTagDict({id:'dictionary',entries:[{name:'test'}]});
    return bytes;
  }));
  async function verify(version,expected){
    const result=await page.evaluate(()=>window.check(async()=>{
      const db=window.db,api=window.KamiImageGen.slotApi(),gallery=window.KamiToolbox.bridge().imageGen.db;
      const all=await gallery.listImages({limit:24});
      const [album]=await gallery.listGalleries();
      const kept=await gallery.listImages({galleryId:album.id,limit:24});
      await api.loadSlot('key');
      const slot=api.getSlotState('key');
      const decode=async src=>{const img=new Image();img.src=src;await img.decode();return img.width;};
      const width=await decode(slot.activeUrl);
      const data=[];
      for(const id of slot.history){
        const row=await gallery.getImage(id);
        const original=await gallery.ensureImageUrl(id);
        const thumbnail=await gallery.ensureImageThumbUrl(id);
        data.push({id,bytes:[...new Uint8Array(await row.blob.arrayBuffer())],size:await decode(original),thumb:await decode(thumbnail)});
      }
      return {all:all.total,album:kept.items.map(i=>i.id),width,data,
        word:(await db.getTagDict('dictionary')).entries[0].name,
        version:(await indexedDB.databases()).find(d=>d.name==='kami-image-db-v1').version,blocked:window.blocked};
    }));
    assert.deepEqual(result,{all:expected.length,album:['first'],width:expected.at(-1).size,data:expected,word:'test',version,blocked:0});
  }
  const expected=[{id:'first',bytes:first,size:80,thumb:80}];
  await mount(current);
  await verify(2,expected);
  const second=await page.evaluate(()=>window.check(async()=>{
    await window.db.putTagDict({id:'temp',entries:[{name:'test'}]});
    await window.db.deleteTagDict('temp');
    await window.seed('temp');
    await window.db.deleteImages(['temp']);
    return window.seed('second');
  }));
  expected.push({id:'second',bytes:second,size:640,thumb:284});
  await mount(current);
  await verify(2,expected);
  assert.ok(await page.evaluate(()=>window.closes>=1));
  await page.reload();
  await mount(current);
  await verify(4,expected);
  await mount(current);
  await verify(4,expected);
  assert.ok(await page.evaluate(()=>window.closes>=1));
  assert.deepEqual(errors,[]);
  console.log('图片热切换通过：旧版 → 新版 → 再切换 → 刷新升级 → 再切换，聊天原图、缩略图、收藏、词库、历史与新写入图片逐项核对。');
} finally {await browser.close()}
