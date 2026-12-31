/** Test a built preset in isolation. No model or live chat is needed. */
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {flattenScriptTrees} from '../../../build/kami-doc.mjs';
const {chromium}=createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json')('playwright');
const skin=JSON.parse(readFileSync('.cache/frontend/skins.json','utf8')).find(s=>s.manifest.id==='horizon');
const scripts=flattenScriptTrees(JSON.parse(readFileSync(process.argv[2],'utf8')).extensions.tavern_helper.scripts);
const browser=await chromium.launch({executablePath:process.env.KAMI_CHROME});
try {
  for (const width of [1280,390]) {
    const page=await browser.newPage({viewport:{width,height:850}, reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message); console.error(e.message)});
    await page.route('**/*',route=>route.request().isNavigationRequest()
      ?route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}):route.abort());
    await page.goto('http://localhost/test');
    await page.evaluate(()=>{
      const ctx={chatId:'stub',characterId:0,chat:[],chatCompletionSettings:{chat_completion_source:'custom',custom_url:'https://openrouter.ai/api/v1'}};
      window.SillyTavern={getContext:()=>ctx};
      window.getVariables=()=>({});
      window.replaceVariables=()=>{};
      window.tavern_events={CHAT_COMPLETION_SETTINGS_READY:'settings',GENERATION_STARTED:'start',
        CHAT_COMPLETION_PROMPT_READY:'send',WORLD_INFO_ACTIVATED:'activated',CHAT_CHANGED:'change',GENERATION_ENDED:'end'};
      const bus={};
      window.eventOn=(ev,fn)=>{ (bus[ev]??=[]).push(fn); return {stop(){}} };
      window.emit=async(ev,...args)=>{for(const fn of bus[ev]||[]) await fn(...args)};
      window.generate=async(value)=>{
        const chat=[{role:'system',content:'<INFORMATION>\n'+value+'\n角色\n</INFORMATION>\n<CHAT_HISTORY>'},
          {role:'user',content:'提问'}, {role:'system',content:'</CHAT_HISTORY>'}];
        await window.emit('start','normal',{},false);
        await window.emit('activated',[{world:'城镇',uid:8,key:['海'],constant:false,order:100,position:0,comment:'港口',content:value}]);
        await window.emit('send',{chat,dryRun:false});
        await window.emit('end');
        return [chat[0].content.includes(value),chat[2].content.includes(value)];
      };
      window.KamiCacheStats={get:()=>({input:1000,hit:750,samples:2,rows:3,costSamples:1,costUsd:0.0015,last:{provider:'openrouter',model:'test',input:200,hit:100,costUsd:null}}),subscribe:()=>()=>{}};
    });
    const add=async name=>page.addScriptTag({content:scripts.find(s=>s.name.includes(name)&&s.enabled!==false).content});
    await add('运行库');
    await page.evaluate(s=>window.KamiRuntimeNext.applySkin(s.manifest,{motion:'off'},{skinCss:s.css}),skin);
    await add('提示词发送修改');
    await add('工具箱');
    await page.evaluate(()=>window.KamiToolbox.open('cache'));
    const toggle=page.locator('[aria-label*="session_id"]');
    await toggle.waitFor();
    const text=()=>page.evaluate(()=>window.KamiRuntimeNext.layer().shadow.textContent);
    for(const value of ['50.0%','75.0%','$0.0015','未提供']) assert.ok((await text()).includes(value),value);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-checked'),'true');
    assert.ok(await page.evaluate(async()=>{
      const body={type:'normal',chat_completion_source:'custom',custom_url:'https://openrouter.ai/api/v1',model:'test'};
      await window.emit('settings',body);
      return /^session_id: "kami-[a-f0-9]{32}"$/.test(body.custom_include_body);
    }));
    const world=page.locator('[aria-label="世界书缓存优化"]');
    assert.equal(await world.getAttribute('aria-checked'),'false');
    assert.deepEqual(await page.evaluate(()=>window.generate('早潮')),[true,false]);
    await page.getByText(/可后移 1 条/).first().waitFor();
    await world.click();
    assert.equal(await world.getAttribute('aria-checked'),'true');
    assert.deepEqual(await page.evaluate(()=>window.generate('晚潮')),[false,true]);
    await page.getByText(/已后移 1 条/).first().waitFor();
    await page.getByText('世界书诊断',{exact:true}).first().click();
    await page.getByText('内容变化',{exact:true}).first().waitFor();
    assert.ok((await text()).includes('城镇 · 港口'));
    await page.getByRole('tab',{name:'压缩',exact:true}).click();
    await page.getByText('分批压缩参数',{exact:true}).waitFor();
    await page.getByText('分批压缩',{exact:true}).first().click();
    await page.getByText('分批压缩参数',{exact:true}).waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.KamiToolbox.historyPolicy().batch),false);
    assert.deepEqual(errors,[]);
    console.log('缓存命中、会话标识与分批压缩交互通过',width);
    await page.close();
  }
} finally {await browser.close()}
