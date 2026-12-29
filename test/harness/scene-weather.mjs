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
  assert.match(parts[5].content[0].text, /降水渐弱/);
});

test('完整天气在压缩前不重复，压缩后只补气象，重抽与切换聊天时不取错楼层', () => {
  const wx = { 天空:'阴', 降水:'雪', 强度:'大', 风力:5, 气温:-6, 能见度:'薄雾', 特殊:['雷电'] };
  const raw = conversation(wx, -6)[1].content + '<content>不回填私密原文</content><summary>摘要</summary>';
  const reg = preset.extensions.regex_scripts.find(x => x.scriptName.startsWith('压缩|摘要/设定'));
  assert.ok(!reg.disabled && reg.promptOnly && reg.minDepth === 20);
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

test('连续晴阴提高降水倾向，雨雪、晨雾和霜冻符合上轮气温', () => {
  const sample = (t, turns) => {
    const chat = conversation('阴', t, turns);
    return Array.from({ length: 1000 }, (_, i) => sceneWeatherHint(chat, 'chat-' + i));
  };
  const warm = sample('25℃', 3), cold = sample(-6, 3);
  const count = (rows, re) => rows.filter(row => re.test(row)).length;
  const rain = count(warm, /雨/);
  assert.ok(rain > 580 && rain < 720);
  assert.ok(rain > count(sample(25, 1), /雨/) + 180);
  assert.equal(count(cold, /雪/), rain);
  assert.equal(count(sample(1, 3), /雨夹雪/), rain);
  assert.equal(count(warm, /雪|霜冻/) + count(cold, /雨|晨雾/), 0);
  for (const word of ['雷阵雨', '晨雾', '小雨']) assert.ok(count(warm, new RegExp(word)) > 0);
  assert.ok(count(cold, /霜冻/) > 0);
});

test('稳定时段不重抽，特殊天气不强行切雨雪，忽略用户引用及残缺数据', () => {
  assert.equal(sceneWeatherHint(conversation('晴', 12, 1, 12), 'a'), sceneWeatherHint(conversation('晴', 12, 1, 15), 'a'));
  const chat = conversation('灵雾', 10);
  chat.splice(2, 0, { role: 'assistant', content: '<introduction><scene_state>{bad}</scene_state></introduction>' });
  chat.at(-1).content = conversation('暴雨', 10)[1].content;
  assert.match(sceneWeatherHint(chat, 'a'), /顺延当前现象/);
  assert.equal(sceneWeatherHint(chat.slice(0, 3), 'a'), '');
});
