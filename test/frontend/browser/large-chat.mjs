/** Run after build:frontend. Optional KAMI_PERF_BEFORE points at a saved runtime.js. */
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {worldSettings} from '../../../src/scripts/_world.js';
const {chromium}=createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json')('playwright');
const browser=await chromium.launch({executablePath:process.env.KAMI_CHROME});
const skin=JSON.parse(readFileSync('.cache/frontend/skins.json','utf8')).find(s=>s.manifest.id==='horizon');
async function run(runtime,width) {
  const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><meta charset="utf-8"><body><div id="chat"></div>'}):r.abort());
  await page.goto('http://localhost/perf');
  await page.addScriptTag({path:runtime});
  const metrics=await page.evaluate(async({skin,settings})=>{
    const rt=window.KamiRuntimeNext,chat=document.querySelector('#chat');
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const apply=fontScale=>rt.applySkin(skin.manifest,{motion:'off',fontScale},{skinCss:skin.css});
    apply(1);
    const rows=Array.from({length:500},(_,i)=>({mes:'<content>楼层'+i+'。</content>',isUser:false,reasoning:''}));
    chat.innerHTML=rows.map((r,i)=>'<div class="mes" mesid="'+i+'"><div class="mes_block"><div class="mes_text"><p>楼层'+i+'。</p></div></div></div>').join('');
    let reads=0;
    const cf=rt.chatFrontend({chat:()=>chat,count:()=>rows.length,getMessage:i=>{reads++;return rows[i]},generating:()=>false,sceneClockEnabled:()=>true,onPick:()=>({ok:true})});
    cf.start();
    await frame();
    reads=0;
    const start=performance.now();
    for(let i=0;i<5;i++)apply(1.05+i/20);
    const skinMs=Math.round(performance.now()-start),skinReads=reads;
    await frame();
    reads=0;
    cf.touch(499);
    await Promise.resolve();
    const localReads=reads;
    // A new weather source, editing that source and switching to an older branch
    // must remain observable even if the previous lookup found no clock.
    const clock='<introduction><scene_state>{"天气":"雨","地点":"南港","时":12,"分":30}</scene_state></introduction>';
    rows[497].mes=clock+'<content>雨</content>';
    cf.touch(497);
    await Promise.resolve();
    const foundClock=!!rt.layer().shadow.querySelector('[data-kami-weather]');
    rows[497].mes='<content>清空时计</content>';
    cf.touch(497);
    await Promise.resolve();
    const clearedClock=!rt.layer().shadow.querySelector('[data-kami-weather]');
    cf.stop();
    chat.replaceChildren();
    const data={settings,chatId:'perf',world:true,archive:true,ready:true,error:'',debug:{},
      characters:Array.from({length:200},(_,i)=>({id:'p'+i,name:'角色'+i,tier:'核心',present:true})),
      events:Array.from({length:300},(_,i)=>({id:'e'+i,title:'事件'+i,visibility:'known',status:'active',links:[]})),
      stories:Array.from({length:500},(_,i)=>({floor:i,place:'码头',ids:['p0'],text:'记录'+i}))};
    const api={snapshot:()=>data,subscribe:()=>()=>{},configure:()=>{}};
    const show=()=>rt.layer().open('world',rt.React.createElement(rt.panels.WorldPanel,{api,initialPage:'events',onClose:()=>{}}));
    const t=performance.now();show();
    const eventMs=Math.round(performance.now()-t);
    await frame();
    const root=rt.layer().shadow;
    return {skinMs,skinReads,localReads,foundClock,clearedClock,eventMs,events:root.querySelectorAll('.kwa-event').length,storiesInEvents:root.querySelectorAll('.kwa-stories-tools').length};
  },{skin,settings:worldSettings({mode:'all'})});
  await page.locator('.kwa-sim-nav').getByText('场外故事').click();
  await page.locator('.kwa-stories-tools').waitFor();
  metrics.eventsInStories=await page.locator('.kwa-event').count();
  metrics.stories=await page.locator('.kwa-story').count();
  await page.close();
  assert.deepEqual(errors,[]);
  return metrics;
}
try {
  for(const width of [1200,390]) {
    if(process.env.KAMI_PERF_BEFORE) console.log(width,'before',await run(process.env.KAMI_PERF_BEFORE,width));
    const m=await run('.cache/frontend/runtime.js',width);
    console.log(width,'after',m);
    assert.equal(m.storiesInEvents+m.eventsInStories,0);
    assert.ok(m.events>0 && m.events<100 && m.stories>0 && m.stories<100);
    assert.ok(m.localReads<20 && m.skinReads<20);
    assert.ok(m.foundClock && m.clearedClock);
  }
} finally {await browser.close();}
