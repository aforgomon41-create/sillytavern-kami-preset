import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { expandPanelGestures, flattenScriptTrees } from '../../build/kami-doc.mjs';
import { sceneWeatherHint } from '../../src/scripts/_scene-weather.js';

// 可以直接跑源码，也可以传入构建后的预设，实际执行其中的发送脚本。
const artifact = process.argv[2];
const preset = JSON.parse(fs.readFileSync(artifact || 'src/preset.base.json', 'utf8'));
const clock = preset.prompts.find(p => p.identifier === 'prompt_kami_scene_clock').content;
const script = artifact
  ? flattenScriptTrees(preset.extensions.tavern_helper.scripts).find(s => s.name.includes('提示词发送修改')).content
  : expandPanelGestures(process.cwd(), fs.readFileSync('src/scripts/35-提示词发送修改.js', 'utf8'));

function conversation(weather, temp, turns = 1, hour = 7) {
  const state = { 年: 2026, 月: 12, 日: 24, 时: hour, 区域: '河谷', 天气: weather, 温度: temp };
  return [
    { role: 'system', content: clock + '\n<CHAT_HISTORY>' },
    ...Array.from({ length: turns }, () => ({
      role: 'assistant', content: '<introduction><scene_state>' + JSON.stringify(state) + '</scene_state></introduction>'
    })),
    { role: 'system', content: '</CHAT_HISTORY>' },
    { role: 'user', content: '出门散步。' }
  ];
}

test('发送时只在历史之后增加一次天气建议，关闭时钟时不注入，不依赖二次处理', () => {
  let send;
  const ctx = { chatId: 'test', extensionSettings: {} };
  vm.runInNewContext(script, {
    window: {}, SillyTavern: { getContext: () => ctx },
    tavern_events: { CHAT_COMPLETION_PROMPT_READY: 'ready' },
    eventOn: (event, listener) => { if (event === 'ready') send = listener; }
  });
  const chat = conversation('小雨', 8);
  const before = structuredClone(chat);
  send({ chat });
  send({ chat });
  assert.equal(chat[2].content, '</CHAT_HISTORY>\n\n' + sceneWeatherHint(before, ctx.chatId));
  assert.match(chat[2].content, /延续当前降水/);
  assert.deepEqual(chat.slice(0, 2), before.slice(0, 2));
  assert.deepEqual(chat.slice(3), before.slice(3));
  const off = before.slice(1);
  send({ chat: off });
  assert.equal(off[1].content, '</CHAT_HISTORY>');
  const parts = conversation('暴雪', -5, 4);
  parts[1] = conversation('暴雪', -5, 1, 4)[1];
  parts[5].content = [{ type: 'text', text: '</CHAT_HISTORY>' }];
  send({ chat: parts });
  assert.match(parts[5].content[0].text, /延续当前降水/);
});

test('完整天气在压缩前不重复，压缩后只补气象，重抽与切换聊天时不取错楼层', () => {
  const wx = { 天空:'阴', 降水:'雪', 强度:'大', 风力:5, 气温:-6, 能见度:'薄雾', 特殊:['雷电'] };
  const raw = conversation(wx, -6)[1].content + '<content>不回填私密原文</content><summary>摘要</summary>';
  const reg = preset.extensions.regex_scripts.find(x => x.scriptName.startsWith('压缩|摘要/设定'));
  assert.ok(reg.disabled && reg.promptOnly && reg.minDepth === 20, '默认使用分批，只有选择滚动模式才启用旧正则');
  const reduced = raw.replace(new RegExp(reg.findRegex.slice(1, -2), 'g'), reg.replaceString);
  assert.equal(reduced, '<summary>摘要</summary>');
  const ctx = { chatId:'A', chat:[{ mes:raw }], extensionSettings:{} };
  const handlers = {};
  const compressed = new Set();
  vm.runInNewContext(script, {
    window: { KamiToolbox:{ isCompressedFloor: id => compressed.has(id) } }, SillyTavern:{ getContext:() => ctx },
    tavern_events:{ CHAT_COMPLETION_PROMPT_READY:'ready', GENERATION_STARTED:'start', CHAT_CHANGED:'change' },
    eventOn:(event, listener) => { handlers[event] = listener; }
  });
  function send(depth) {
    const chat = conversation(wx, -6);
    chat[1].content = depth >= reg.minDepth ? reduced : raw;
    handlers.ready({ chat });
    handlers.ready({ chat });
    assert.equal(chat[2].content.split('<kami_weather>').length, 2);
    return chat[2].content;
  }
  assert.doesNotMatch(send(19), /上一场天气/);
  assert.ok(send(20).includes(JSON.stringify(wx)));
  assert.doesNotMatch(send(20), /私密原文|河谷|摘要/);
  ctx.chat[0].is_system = true;
  assert.doesNotMatch(send(20), /上一场天气/);
  compressed.add(0);
  assert.ok(send(20).includes(JSON.stringify(wx)));
  ctx.chat.push({ mes: conversation('晴', 25)[1].content });
  handlers.start('swipe');
  assert.ok(send(20).includes(JSON.stringify(wx)));
  ctx.chatId = 'B';
  ctx.chat = [{ mes: conversation('小雨', 10)[1].content }];
  handlers.change();
  assert.match(send(20), /上一场天气：小雨/);
  assert.doesNotMatch(send(20), /薄雾/);
});

function history(...states) {
  const chat = conversation('晴', 15, 0);
  const base = {历法:'公历',年:2026,月:12,日:30,时:0,分:0,区域:'河谷',天气:'晴',温度:15};
  chat.splice(1,0,...states.map(s => ({
    role:'assistant',content:'<introduction><scene_state>'+JSON.stringify({...base,...s})+'</scene_state></introduction>'
  })));
  return chat;
}
const hint = (chat, id='A', rate=1) => sceneWeatherHint(chat,id,undefined,false,undefined,rate);

test('跨午夜、跨年和闰日连续计时，满24小时才强制改变；不按楼层或现实时间抽签', () => {
  const start = {时:23,分:50}, next = {日:31,时:0};
  assert.match(hint(history(start,next)), /顺延/);
  assert.match(hint(history(start,{...next,时:23,分:49}),'A',0), /顺延/);
  assert.match(hint(history(start,{...start,日:31})), /满24小时/);
  assert.doesNotMatch(hint(history(start,{...start,日:31},{...start,日:31,分:55})), /本轮变天/);
  assert.match(hint(history({日:31,时:23},{年:2027,月:1,日:1,时:0})), /顺延/);
  assert.match(hint(history({年:2024,月:2,日:28},{年:2024,月:3,日:1})), /跨越多日/);
  assert.match(hint(history(...Array(130).fill(start))), /顺延/);
  assert.match(hint(history(...Array(97).fill({时:''}))), /满24小时/);
  const old = {历法:'农历',年:'景和三年',月:'冬月',日:'廿三',时:'戌时',分:'三刻'};
  assert.match(hint(history(old,{...old,日:'廿四'})), /满24小时/);
});

test('开场、区域、历法、跨多日、倒流重置，已在转场更换天气时避免二次变天', () => {
  assert.match(hint(history()), /开场/);
  for (const [state, pattern] of [[{区域:'海岛'},/区域改变/],[{历法:'星海历',年:3},/历法改变/],
    [{年:2000},/时间倒流/],[{日:29},/时间倒流/],[{时:9},/时间倒流/],[{年:2027,月:1,日:1},/跨越多日/]]) {
    assert.match(hint(history({时:10},state),'A',0), pattern);
    assert.match(hint(history({时:10},{...state,天气:'小雨'})), /延续当前降水/);
    assert.match(hint(history({时:10},state,state)), /顺延/);
  }
  assert.match(hint(history({},{历法:'西历',地点:'屋内',环境:'室内'})), /顺延/);
});

test('原始聊天回溯超过四楼，风、气温和雨势不打断计时，改天气、重抽和删除会重新计算', () => {
  const wx = {天空:'阴',降水:'雨',强度:'小',气温:14,能见度:'正常',特殊:[]};
  const rows = [0,4,8,12,16,20,24].map(h=>({日:h===24?31:30,时:h%24,天气:{...wx,风力:h%4,气温:12+h/4,强度:h>10?'大':'小'}}));
  const source = history(...rows).slice(1,-2).map(m=>({mes:m.content}));
  const read = swipe=>sceneWeatherHint(history(), 'A', source, swipe, null, 0);
  assert.match(read(false), /满24小时.*降水渐弱/);
  assert.doesNotMatch(read(true), /满24小时/);
  for (const change of [{天空:'多云'},{降水:'雪'},{能见度:'薄雾'}]) {
    source[3].mes = history({时:12,天气:{...wx,...change}})[1].content;
    assert.doesNotMatch(read(false), /满24小时/);
  }
  source.splice(3,1);
  assert.match(read(false), /满24小时/);
});

test('每个新满小时按梯度判定，跳时补判，倍数与重试稳定，同一小时不重复触发', () => {
  function sample(hour, rate, start=hour-1) {
    const chat = history({},{时:start},{时:hour});
    return Array.from({length:1000},(_,i)=>hint(chat,'id'+i,rate)).filter(t=>t.includes('本轮变天')).length;
  }
  for (const [h,expected] of [[1,0],[2,30],[4,50],[8,100],[12,150],[16,250],[20,400]]) {
    const hits = sample(h,1);
    assert.ok(Math.abs(hits-expected)<45, h+'h: '+hits);
  }
  assert.equal(sample(23,0),0);
  assert.ok(sample(20,2)>720);
  assert.ok(sample(20,1,0)>sample(20,1));
  const chat = history({},{时:20});
  const id = Array.from({length:100},(_,i)=>'id'+i).find(id=>hint(chat,id).includes('本轮变天'));
  assert.ok(id);
  assert.equal(hint(chat,id),hint(structuredClone(chat),id));
  assert.match(hint(history({},{时:20},{时:20,分:59}),id),/顺延/);
});

test('实际发送脚本读取频率，静止天气不重抽，冷暖地区和晴天走不同的转变方向', () => {
  let send, rate=0;
  vm.runInNewContext(script,{
    window:{KamiPostProc:{getWeatherFrequency:()=>rate}}, SillyTavern:{getContext:()=>({chatId:'A'})},
    tavern_events:{CHAT_COMPLETION_PROMPT_READY:'ready'},eventOn:(e,f)=>{if(e==='ready')send=f;}
  });
  const request=()=>{const chat=history({},{时:23});send({chat});return chat.at(-2).content;};
  assert.match(request(),/顺延/);
  rate=2;
  assert.match(request(),/本轮变天/);
  const sample=(天气,温度)=>{
    const chat=history({天气,温度,时:7},{天气,温度,时:7,日:31});
    return Array.from({length:200},(_,i)=>hint(chat,'id'+i)).join(' ');
  };
  const warm=sample('阴',25), cold=sample('阴',-6);
  assert.match(warm,/雷阵雨/);
  assert.match(warm,/薄雾/);
  assert.doesNotMatch(warm,/雪/);
  assert.match(cold,/小雪/);
  assert.doesNotMatch(cold,/雨|薄雾/);
  assert.match(sample('阴',1),/雨夹雪/);
  assert.doesNotMatch(sample('晴',25),/雨|雪/);
});

test('稳定时段不重抽，特殊天气不强行切雨雪，忽略用户引用及残缺数据', () => {
  assert.equal(sceneWeatherHint(conversation('晴', 12, 1, 12), 'a'), sceneWeatherHint(conversation('晴', 12, 1, 15), 'a'));
  const chat = conversation('灵雾', 10);
  chat.splice(2, 0, { role: 'assistant', content: '<introduction><scene_state>{bad}</scene_state></introduction>' });
  chat.at(-1).content = conversation('暴雨', 10)[1].content;
  assert.match(sceneWeatherHint(chat, 'a'), /顺延当前现象/);
  assert.equal(sceneWeatherHint(chat.slice(0, 3), 'a'), '');
});
