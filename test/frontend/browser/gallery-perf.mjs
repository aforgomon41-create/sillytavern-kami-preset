/** 在新浏览器上下文的临时库里验证 v3 升级与分页的实际读数。 */
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const {chromium}=createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json')('playwright');
const browser=await chromium.launch({executablePath:process.env.KAMI_CHROME});
try {
  const page=await browser.newPage();
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
  await page.goto('http://localhost/gallery-test');
  const script=readFileSync('src/scripts/_image-db.js','utf8').replace(/^export /gm,'');
  await page.addScriptTag({content:script});
  const result=await page.evaluate(async()=>{
    const dbName='gallery-upgrade-test';
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open(dbName,3);
      req.onerror=()=>reject(req.error);
      req.onupgradeneeded=()=>{
        const db=req.result;
        const images=db.createObjectStore('images',{keyPath:'id'});
        images.createIndex('chatId','chatId');
        images.createIndex('createdAt','createdAt');
        images.createIndex('charRefs','charRefs',{multiEntry:true});
        for(let i=0;i<1000;i++) {
          images.put({id:'i'+i, createdAt:i+1, chatId:i%2?'b':'a', charRefs:i%3?[]:['x'],
            blob:new Blob(['original'+i]),thumbBlob:i%2?new Blob(['thumb'+i]):null,
            source:i===999?'preview':'wrapper', promptSnapshot:{text:'A'.repeat(1024)}});
        }
        db.createObjectStore('galleries',{keyPath:'id'}).put({id:'album',
          imageIds:['missing','i17','i1','i17',...Array.from({length:90},(_,i)=>'i'+i)]});
        db.createObjectStore('tag_dicts',{keyPath:'id'}).put({id:'words',entries:[{name:'test'}]});
      };
      req.onsuccess=()=>{req.result.close();resolve();};
    });
    const db=window.createKamiImageDb({dbName});
    const stats=await db.stats();
    const counts={records:0,whole:0,payloads:0};
    for(const op of ['get','getAll']){
      const original=IDBObjectStore.prototype[op];
      IDBObjectStore.prototype[op]=function(...args){
        if(this.name==='images') counts[op==='get'?'records':'whole']++;
        if(this.name==='image_blobs') counts.payloads++;
        return original.apply(this,args);
      };
    }
    const all=await db.listImages({offset:24,limit:24});
    const album=await db.listImages({galleryId:'album',limit:24});
    const filtered=await db.listImages({chatId:'a',charRef:'x',ungroupedOnly:true,limit:24});
    const reads={...counts};
    const image=await db.getImage('i17');
    const thumb=await db.getImagePayload('i17',{variant:'thumb'});
    const old=await db.getImagePayload('i18',{variant:'thumb',fallbackFull:true});
    const words=await db.getTagDict('words');
    const removed=await db.deleteImages(['i17','i998']);
    return {total:stats.totalCount,previews:stats.previewCount,first:all.items[0].id,
      album:album.items.slice(0,3).map(item=>item.id),albumCount:album.total,
      filtered:filtered.total,reads,original:await image.blob.text(),thumb:await thumb.blob.text(),
      fallback:await old.blob.text(),word:words.entries[0].name,deleted:removed.deletedCount,
      gone:await db.getImagePayload('i998',{variant:'full'}),kept:await (await db.getImage('i17')).blob.text()};
  });
  assert.deepEqual(result,{total:999,previews:1,first:'i974',album:['i17','i1','i0'],albumCount:90,
    filtered:152,reads:{records:72,whole:0,payloads:0},original:'original17',thumb:'thumb17',
    fallback:'original18',word:'test',deleted:1,gone:null,kept:'original17'});
  console.log('图库升级与分页通过',result);
} finally {await browser.close();}
