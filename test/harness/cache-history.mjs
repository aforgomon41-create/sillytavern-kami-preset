import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { expandPanelGestures, flattenScriptTrees } from '../../build/kami-doc.mjs';
import { kamiPrepareHistory } from '../../src/scripts/_cache-history.js';

const policy = {batch:true, keepRounds:10, batchRounds:10};
function make(n) {
  const source = [], messages = [{role:'assistant',content:'<options>示例</options>'},{role:'system',content:'开头\n<CHAT_HISTORY>'}];
  for (let i=1; i<=n; i++) {
    const text = '<content>正文'+i+'</content><summary>摘要'+i+'</summary><options>选项'+i+'</options>'
      + (i===1?'<medium>卡片</medium><world_threads>暗线</world_threads>':'')
      + (i===4?'<image>旧图</image>':'') + (i===7?'<MakeImage>甲</MakeImage><image_Tag>乙</image_Tag>':'');
    source.push({is_user:true,mes:'用户'+i},{mes:text});
    messages.push({role:'user',content:'用户'+i},{role:'assistant',content:text});
  }
  messages.push({role:'system',content:'</CHAT_HISTORY>\n尾部'},{role:'user',content:'<options>用户</options>'});
  return {source,messages};
}
const reply=(messages,i)=>messages[2*i+1].content;
for (const [n,count] of [[19,0],[20,10],[21,10],[29,10],[30,20]]) {
  const {source,messages}=make(n), before=structuredClone({source,messages});
  kamiPrepareHistory(messages,source,policy,'normal');
  assert.deepEqual(source,before.source);
  for (let i=1;i<=n;i++) {
    assert.equal(reply(messages,i).includes('<content>'),i>count);
    assert.equal(reply(messages,i).includes('<options>'),i===n);
    assert.ok(reply(messages,i).includes('<summary>摘要'+i+'</summary>'));
  }
  assert.ok(reply(messages,1).includes('<medium>卡片</medium>'));
  assert.ok(reply(messages,1).includes('<world_threads>暗线</world_threads>'));
  assert.ok(!reply(messages,4).includes('旧图'));
  assert.match(reply(messages,7),/甲[\s\S]*乙/);
  messages.forEach((m,i)=>{if (i<2 || m.role!=='assistant') assert.deepEqual(m,before.messages[i])});
  const once=structuredClone(messages);
  kamiPrepareHistory(messages,source,policy,'normal');
  assert.deepEqual(messages,once);
}
{
  const {source,messages}=make(20);
  messages[3].content='<content>缺摘要</content>';
  messages[5].content='<content>空摘要</content><summary> </summary>';
  messages[7].signature='signed';
  messages[9].content=[{type:'text',text:messages[9].content},{type:'image_url',image_url:{url:'test'}}];
  messages[13].content='<content>注入</content><summary>别的摘要</summary>';
  source.splice(24,0,{is_system:true,mes:'隐藏'});
  kamiPrepareHistory(messages,source,{...policy,pins:[9]},'normal');
  for(let i=1;i<=6;i++) assert.ok(JSON.stringify(reply(messages,i)).includes('<content>'));
  assert.equal(reply(messages,4)[1].image_url.url,'test');
  assert.ok(!reply(messages,7).includes('<content>'));
}
{
  const {source,messages}=make(19);
  source.push({mes:'重生成前的旧回复'});
  kamiPrepareHistory(messages,source,policy,'swipe');
  assert.ok(reply(messages,1).includes('<content>'));
  const noBounds=messages.slice(2,-2), before=structuredClone(noBounds);
  kamiPrepareHistory(noBounds,source,policy,'normal');
  assert.deepEqual(noBounds,before);
}
const script = process.argv[2]
  ? flattenScriptTrees(JSON.parse(fs.readFileSync(process.argv[2],'utf8')).extensions.tavern_helper.scripts).find(s=>s.name.includes('提示词发送修改')).content
  : expandPanelGestures(process.cwd(),fs.readFileSync('src/scripts/35-提示词发送修改.js','utf8'));
for(const batch of [true,false]){
  const {source,messages}=make(20);
  let send;
  vm.runInNewContext(script,{
    window:{KamiToolbox:{historyPolicy:()=>({...policy,batch})}},
    SillyTavern:{getContext:()=>({chatId:'test',chat:source})},
    tavern_events:{CHAT_COMPLETION_PROMPT_READY:'ready'},
    eventOn:(event,fn)=>{if(event==='ready')send=fn}
  });
  send({chat:messages});
  assert.equal(reply(messages,1).includes('<content>'),!batch);
  assert.ok(!reply(messages,1).includes('<options>'));
  assert.ok(reply(messages,20).includes('<options>'));
}
console.log('历史整理通过，已核对分批边界、示范、保护楼层、候选、原文和实际发送脚本');
