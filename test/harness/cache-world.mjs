import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { expandPanelGestures, flattenScriptTrees } from '../../build/kami-doc.mjs';
import { createKamiWorldCache } from '../../src/scripts/_cache-world.js';

const sys = content=>({role:'system',content});
const entry = (uid,content,more={})=>({world:'港口',uid,comment:'记录'+uid,constant:false,key:['海'],order:100,position:0,role:0,content,...more});
const base = [entry(1,'常驻',{constant:true}),entry(2,'潮汐'),entry(3,'渔民'),entry(4,'货物',{position:1}),
  entry(5,'规则',{position:1,order:500}),entry(6,'深度',{position:4})];
function messages(entries,merged=true){
  const group = pos=>entries.filter(e=>e.position===pos).sort((a,b)=>b.order-a.order).reverse().map(e=>e.content).join('\n');
  const prefix=['头部','<INFORMATION>',group(0),'<char_user>角色</char_user>',group(1),'</INFORMATION>','<CHAT_HISTORY>'].filter(Boolean);
  return [...(merged ? [sys(prefix.join('\n'))] : prefix.map(sys)),{role:'user',content:'潮汐'},sys('深度'),
    {role:'assistant',content:'潮汐\n</CHAT_HISTORY>'},sys('</CHAT_HISTORY>\n原尾部'),{role:'user',content:'当前输入'}];
}
const ctx = {chatId:'a',characterId:0,chatCompletionSettings:{wi_format:'{0}'}};
let enabled=false, renders=0;
const cache = createKamiWorldCache(()=>ctx,()=>enabled,()=>renders++);
function run(entries,chat=messages(entries),type='normal'){
  cache.begin(type,false);
  if(entries.length)cache.activate(entries);
  cache.prepare({chat});
  return chat;
}
const fixed = structuredClone(base);
const disabled=messages(base);
assert.deepEqual(run(base,disabled),messages(base));
assert.equal(cache.get().changes,null);
assert.equal(cache.get().candidates,3);
assert.equal(cache.get().moved,0);
enabled=true;
for(const merged of [true,false]){
  const rows=messages(base,merged), source=rows.slice();
  run(base,rows,'swipe');
  assert.deepEqual(source,messages(base,merged));
  assert.deepEqual(base,fixed);
  const expected = messages([base[0],base[4],base[5]],merged);
  expected.at(-2).content='</CHAT_HISTORY>\n渔民\n潮汐\n货物\n原尾部';
  assert.deepEqual(rows,expected);
  assert.equal(cache.get().changes,0);
  assert.equal(cache.get().moved,3);
  cache.prepare({chat:rows});
  assert.deepEqual(rows,expected);
}
const changed=[base[0],entry(2,'退潮'),entry(7,'码头'),base[3],base[4],base[5]];
const newer=run(changed);
assert.equal(cache.get().changes,3);
assert.deepEqual(cache.get().details.slice(0,3).map(d=>d.change),['内容变化','新触发','不再触发']);
assert.equal(newer[0].content, messages([base[0],base[4]])[0].content);
assert.ok(!JSON.stringify(cache.get()).includes('退潮'));
run([]);
assert.equal(cache.get().changes,6);
assert.equal(cache.get().total,0);
for (const fields of [{constant:true},{sticky:2},{order:500},{group:'g'},{role:1},{role:2},{vectorized:true},
  {position:2},{position:3},{position:4},{position:5},{position:6},{position:7},{automationId:'a'},{key:[]},
  {delayUntilRecursion:1},{constant:undefined},{content:'{{user}}'},{content:'<x>'},{content:'</x>'}]) {
  const items=[entry(1,'保护',fields)];
  assert.deepEqual(run(items),messages(items));
  assert.equal(cache.get().moved,0);
}
for(const merged of [true,false]){
  const items=[entry(9,'活动')];
  const out=run(items,messages(items,merged));
  const expected=messages([],merged);
  expected.at(-2).content='</CHAT_HISTORY>\n活动\n原尾部';
  assert.deepEqual(out,expected);
}
const structural=[entry(1,'</group>',{constant:true}),entry(2,'动态'),entry(3,'<group>',{constant:true})];
assert.deepEqual(run(structural),messages(structural));
const items=[entry(1,'活动')];
for(const patch of [
  rows=>{rows[0].content=rows[0].content.replace('活动','已改写')},
  rows=>{rows[0].role='user'},
  rows=>{rows[0].name='example'},
  rows=>{rows.at(-2).content='关闭标记缺失'},
  rows=>{rows[0].content+='\n<INFORMATION>'},
  rows=>{rows[0].content=[{type:'text',text:rows[0].content}]},
  rows=>{rows.push(sys('</CHAT_HISTORY>'))},
  ()=>{ctx.chatCompletionSettings.wi_format='[{0}]'}
]){
  const rows=messages(items);patch(rows);
  const copy=structuredClone(rows);
  assert.deepEqual(run(items,rows),copy);
  assert.equal(cache.get().moved,0);
  ctx.chatCompletionSettings.wi_format='{0}';
}
const old=cache.get();
for(const kind of ['quiet','impersonate','other']){
  assert.deepEqual(run(items,messages(items),kind),messages(items));
  assert.equal(cache.get(),old);
}
cache.begin('normal',true);cache.activate(items);cache.prepare({chat:messages(items),dryRun:true});
assert.equal(cache.get(),old);
cache.begin('normal');cache.activate(items);cache.end();
const untouched=messages(items);
cache.prepare({chat:untouched});
assert.deepEqual(untouched,messages(items));
cache.begin('normal');cache.activate(items);ctx.chatId='b';
cache.prepare({chat:untouched});
assert.equal(cache.get(),null);
assert.deepEqual(untouched,messages(items));
run(items);
assert.equal(cache.get().changes,null);
assert.ok(renders>0);

// 通过酒馆事件测试实际内联脚本，验证关闭、后台、试算、换聊天和注销。
const script = process.argv[2]
  ? flattenScriptTrees(JSON.parse(fs.readFileSync(process.argv[2],'utf8')).extensions.tavern_helper.scripts).find(s=>s.name.includes('提示词发送修改')).content
  : expandPanelGestures(process.cwd(),fs.readFileSync('src/scripts/35-提示词发送修改.js','utf8'));
const win={KamiToolbox:{worldCacheEnabled:()=>enabled}};
const handlers={},types={GENERATION_STARTED:'start',GENERATION_ENDED:'end',WORLD_INFO_ACTIVATED:'wi',
  CHAT_COMPLETION_PROMPT_READY:'send',CHAT_CHANGED:'change',GENERATION_STOPPED:'stop'};
vm.runInNewContext(script,{window:win,SillyTavern:{getContext:()=>ctx},tavern_events:types,
  eventOn:(ev,fn)=>{handlers[ev]=fn;return ()=>delete handlers[ev]}});
for(const on of [false,true]){
  enabled=on;
  const rows=messages(items);
  handlers.start('normal',{},false);
  handlers.wi(items);
  handlers.send({chat:rows,dryRun:true});
  assert.deepEqual(rows,messages(items));
  handlers.send({chat:rows,dryRun:false});
  assert.equal(rows.at(-2).content.includes('活动'),on);
  assert.equal(win.KamiNameWrap.worldCacheStatus().report.moved,on?1:0);
  handlers.end();
}
handlers.change();
assert.equal(win.KamiNameWrap.worldCacheStatus().report,null);
win.__kamiBgRawActive=true;
handlers.start('normal',{},false); handlers.wi(items); handlers.send({chat:untouched});handlers.end();
assert.deepEqual(untouched,messages(items));
assert.equal(win.KamiNameWrap.worldCacheStatus().report,null);
win.KamiNameWrap.shutdown();
assert.deepEqual(Object.keys(handlers),[]);
console.log('世界书缓存通过：前后入口、合并与分离、顺序与结构保护、诊断、聊天隔离及实际发送事件');
