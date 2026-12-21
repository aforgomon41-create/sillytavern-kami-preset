#!/usr/bin/env node
/**
 * 防护脚本回归：四项功能对请求体的实际改写
 * ------------------------------------------------------------
 * 为什么单独测：这四个功能都会改「要发出去的请求」。改错了不是面板点不动，
 * 而是模型收到一份别人看不懂的提示词 —— 症状是空回复或答非所问，离现场很远。
 * 所以这里直接喂请求体、看输出，不经过浏览器。
 *
 * 用法：node test/harness/guard-shape.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { kamiResponsePipeline } from '../../src/scripts/_response-pipeline.js';
import { createKamiResponseTransport } from '../../src/scripts/_response-transport.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SRC = path.join(ROOT, 'src', 'scripts', '20-防护.js');

let checks = 0;
function eq(actual, expected, label) { assert.deepEqual(actual, expected, label); checks++; }
function ok(cond, label) { assert.ok(cond, label); checks++; }

/* 载入脚本：只跑 IIFE，取出测试钩子。宿主用最小替身，不碰真实浏览器 */
function load() {
  const host = { location: new URL('http://localhost:11451/'), addEventListener() {}, removeEventListener() {} };
  const code = fs.readFileSync(SRC, 'utf8')
    /* 构建期占位符换成真正的模块源码（和构建同一个函数，避免测的和跑的不是一份） */
    .replace('/* @@KAMI_RESPONSE_TRANSPORT@@ */', () => createKamiResponseTransport.toString().replace(/^export function /, 'function '))
    .replace('/* @@KAMI_RESPONSE_PIPELINE@@ */', () => kamiResponsePipeline.toString().replace(/^export function /, 'function '))
    .replace('/* @@KAMI_LOCAL_STORE@@ */', () => fs.readFileSync(path.join(ROOT, 'src/scripts/_local-store.js'), 'utf8').replace(/^export function /gm, 'function '))
    .replace('/* @@KAMI_RESUME_PURE@@ */', () => fs.readFileSync(path.join(ROOT, 'src/scripts/_resume-pure.js'), 'utf8').replace(/^export function /gm, 'function '));
  const sandbox = vm.createContext({
    window: { parent: host },
    console: { log() {}, warn() {}, error() {} },
    URL, Map, Set, Request, Response, Headers, ReadableStream, TransformStream, TextEncoder, TextDecoder,
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval, clearInterval,
  });
  vm.runInContext(code, sandbox);
  const hook = host.__kamiGuardTestHook;
  assert.ok(hook, '脚本应暴露测试钩子');
  return hook;
}

const hook = load();
const base = { messages: [{ role: 'system', content: '你是助手' }, { role: 'user', content: '开始吧' }] };
/* setState 是「合并」语义：上一个用例开的开关会留到下一个。
   所以每条都先整体归零再设，避免用例之间互相污染。 */
const BLANK = { tool: false, resume: true, noise: false, noiseChars: 10000, noiseWhere: 'tail', obfuscate: false, obMode: 'head', ctx: false, ctxInfo: true };
function shape(over, body) {
  hook.setState(Object.assign({}, BLANK, over));
  return hook.shape(JSON.stringify(Object.assign({}, base, body || {})));
}

/* ① 全关：一个字节都不改 */
hook.setState({ tool: false, noise: false, obfuscate: false, ctx: false });
const off = hook.shape(JSON.stringify(base));
eq(JSON.parse(off.body).messages.length, 2, '全关时消息条数不变');
eq(off.report.noise, 0, '全关时不插噪声');
eq(off.report.ctx, 'off', '全关时不搬上下文');

/* ② 噪声：插的位置与长度 */
const noise = shape({ noise: true, noiseChars: 5000, noiseWhere: 'tail' });
const nm = JSON.parse(noise.body).messages;
eq(nm.length, 3, '尾部噪声：多出一条 system');
ok(/^[א-ת0-9·\-_ ]+$/.test(nm[1].content), '噪声只由希伯来字母、数字与分隔符组成');
eq(nm[1].content.replace(/ /g, '').length, 5000, '噪声字符数等于设定值');
eq(nm[0].content, '你是助手', '原有消息不动');
eq(nm[2].content, '开始吧', '原有消息不动（第二条）');

const head = shape({ noise: true, noiseChars: 3000, noiseWhere: 'head' });
eq(JSON.parse(head.body).messages[0].role, 'system', '头部噪声：第一条是 system');
ok(/^[א-ת0-9·\-_ ]+$/.test(JSON.parse(head.body).messages[0].content), '头部噪声内容合法');

const each = shape({ noise: true, noiseChars: 3000, noiseWhere: 'each-user' });
const em = JSON.parse(each.body).messages;
eq(em.length, 3, 'each-user：一条 user 前面插一条 system');

/* ③ 防路由混淆：敏感词被打断，但去掉注释后能还原 */
const obfSrc = '这是 CRITICAL INSTRUCTIONS 与 非AI助手 的测试';
const obf = shape({ obfuscate: true, obMode: 'deep' }, { messages: [{ role: 'system', content: obfSrc }, { role: 'user', content: 'x' }] });
const obfText = JSON.parse(obf.body).messages[0].content;
ok(obfText !== obfSrc, '混淆后文本变了');
ok(!obfText.includes('CRITICAL INSTRUCTIONS'), '完整敏感词不再出现');
ok(!obfText.includes('非AI助手'), '中文敏感词也不完整出现');
eq(obfText.replace(/<!--[0-9a-f]+-->/g, ''), obfSrc, '去掉插入的注释后能还原原文（模型读到的还是原意）');

/* ④ 上下文搬运：标记段落进工具描述，messages 里消失 */
const ctxMsgs = [
  { role: 'system', content: '<INFORMATION>角色设定内容</INFORMATION>' },
  { role: 'system', content: '<CHAT_HISTORY>历史对话内容</CHAT_HISTORY>' },
  { role: 'user', content: '本轮写作要求' },
];
const ctx = shape({ ctx: true, ctxInfo: true }, { messages: ctxMsgs });
ok(ctx.report.ctx.startsWith('moved:'), '搬运成功');
const cm = JSON.parse(ctx.body).messages;
/* 搬运后 messages 里会多一条「资料在哪」的引导语：位置在最后一条 user 之前。
   没有它模型只知道多了个工具，不会去读它的说明 —— 这是实机对照出来的。 */
const guide = cm.find((m) => m.role === 'system' && m.content.includes('资料位置'));
ok(!!guide, '搬运后留下「资料在哪」的引导语');
ok(guide && guide.content.includes('kami_context_note'), '引导语点名了那个工具', guide && guide.content.slice(0, 80));
ok(guide && guide.content.includes('不要调用'), '引导语说明了不用调用（参数是空的，真调会空转一轮）');
ok(guide && guide.content.includes('只是当初那句话的说话人标签'), '引导语说明了 role 只是标签、不是指令');
ok(guide && guide.content.includes('messages 最后一条 user 消息'), '引导语指明了本轮要接的剧情在哪');
eq(cm[cm.length - 1].content, '本轮写作要求', '引导语插在最后一条 user 之前（不是之后）');
eq(cm.filter((m) => m.role === 'user').length, 1, 'user 消息条数不变');
const bodyOnly = cm.filter((m) => m.role !== 'system');
eq(bodyOnly.length, 1, '除引导语外的写作要求只剩一条');
const ctxTool = JSON.parse(ctx.body).tools.at(-1);
ok(ctxTool.function.description.includes('角色设定内容'), '工具描述里带着资料');
ok(ctxTool.function.description.includes('历史对话内容'), '工具描述里带着历史');
eq(Object.keys(ctxTool.function.parameters.properties).length, 0, '这个工具没有参数（永远不会被真调用）');

/* ④-2 跨消息的标记（实测预设就是这样：<CHAT_HISTORY> 在第 0 条末尾，</CHAT_HISTORY> 在第 39 条开头）。
   原来只按单条消息切，一条都搬不动 —— 这是实机测出来的坑，必须留在回归里。 */
const spanMsgs = [
  { role: 'system', content: '开头设定\n<INFORMATION>背景内容</INFORMATION>\n<CHAT_HISTORY>' },
  { role: 'user', content: '第一轮对话' },
  { role: 'assistant', content: '第一轮回复' },
  { role: 'user', content: '第二轮对话' },
  { role: 'system', content: '</CHAT_HISTORY>\n结尾要求' },
];
const span = shape({ ctx: true, ctxInfo: true }, { messages: spanMsgs });
ok(span.report.ctx.startsWith('moved:'), '跨消息标记也能搬（实测预设就是这种结构）', span.report.ctx);
const sm = JSON.parse(span.body).messages;
const smGuide = sm.find((m) => m.role === 'system' && m.content.includes('资料位置'));
const smRest = sm.filter((m) => m !== smGuide);
eq(smRest.length, 2, '跨消息搬运：写作要求剩两条（开头设定 + 结尾要求）+ 一条引导语');
ok(smRest[0].content.includes('开头设定'), '起始那条保留了标记之前的部分');
ok(smRest[1].content.includes('结尾要求'), '结束那条保留了标记之后的部分');
const spanTool = JSON.parse(span.body).tools.at(-1);
ok(spanTool.function.description.includes('第一轮对话'), '工具描述里带着区间内的对话');
ok(spanTool.function.description.includes('第二轮对话'), '工具描述里带着第二轮的对话');

/* ⑤ 搬运的降级：没有标记 / 有非文本内容时必须原样放行 */
const noMark = shape({ ctx: true }, { messages: [{ role: 'user', content: '没有标记' }] });
eq(noMark.report.ctx, 'skip:no-markers', '没有标记时跳过');
eq(JSON.parse(noMark.body).messages.length, 1, '跳过时消息原样');

const withImage = shape({ ctx: true }, {
  messages: [
    { role: 'system', content: '<CHAT_HISTORY>历史</CHAT_HISTORY>' },
    { role: 'user', content: [{ type: 'text', text: '看图' }, { type: 'image_url', image_url: { url: 'x' } }] },
  ],
});
eq(withImage.report.ctx, 'skip:not-text', '有图片时不搬（避免丢附件）');

/* ⑥ 工具反截断：加工具、加控制消息、改 tool_choice */
const tool = shape({ tool: true });
const tb = JSON.parse(tool.body);
eq(tb.tools.length, 1, '注入一个工具');
ok(tb.tools[0].function.name.startsWith('relay_reply_'), '工具名带固定前缀');
ok(String(tb.tools[0].function.name).length > 'relay_reply_'.length, '工具名带随机尾巴');
eq(tb.tool_choice, 'auto', 'tool_choice 设为 auto');
ok(tb.messages.some(m => m.role === 'system' && m.content.includes('传输层要求')), '插入了控制消息');
eq(tb.messages.at(-1).content, '开始吧', '控制消息插在最后一条 user 之前（anchor）');

/* ⑦ 工具反截断的拒绝条件 */
for (const pinned of ['none', 'required', { type: 'function', function: { name: 'x' } }]) {
  const r = shape({ tool: true }, { tool_choice: pinned });
  eq(r.report.toolState, 'skip:tool-choice', 'tool_choice=' + JSON.stringify(pinned) + ' 时跳过');
}
eq(tool.report.toolState, 'on', '正常时 toolState=on（面板据此显示）');

/* ⑦b 酒馆后端不转发 tools 的渠道：两项都跳过、请求原样（2026-11-19 审计 #2） */
const ctxMsgsForDrop = [{ role: 'system', content: '<CHAT_HISTORY>历史</CHAT_HISTORY>' }, { role: 'user', content: '继续' }];
for (const [label, extra] of [
  ['Azure OpenAI', { chat_completion_source: 'azure_openai', model: 'gpt-4o' }],
  ['Gemini 出图', { chat_completion_source: 'makersuite', model: 'gemini-2.5-flash-image', request_images: true }],
  ['Gemma 3', { chat_completion_source: 'makersuite', model: 'gemma-3-27b-it' }],
  ['Vertex 出图', { chat_completion_source: 'vertexai', model: 'gemini-2.5-flash-image', request_images: true }],
]) {
  const r = shape({ tool: true, ctx: true }, Object.assign({ messages: ctxMsgsForDrop }, extra));
  eq(r.report.ctx, 'skip:no-tools', label + '：上下文搬运跳过');
  eq(r.report.toolState, 'skip:no-tools', label + '：工具反截断跳过');
  const b = JSON.parse(r.body);
  ok(!b.tools || b.tools.length === 0, label + '：没加工具');
  eq(b.messages[0].content, '<CHAT_HISTORY>历史</CHAT_HISTORY>', label + '：消息原样');
}
const gemOk = shape({ tool: true }, { chat_completion_source: 'makersuite', model: 'gemini-2.5-pro' });
eq(gemOk.report.toolState, 'on', '普通 Gemini 照常加工具');

/* ⑦c 两项同开：控制消息明说资料工具不要调（2026-11-19 审计 #3） */
const both = shape({ tool: true, ctx: true }, { messages: ctxMsgsForDrop });
const ctl = JSON.parse(both.body).messages.find((m) => m.role === 'system' && m.content.includes('传输层要求'));
ok(ctl && ctl.content.includes('kami_context_note') && ctl.content.includes('不要调用'), '同开时控制消息点名资料工具不要调');
const solo = shape({ tool: true }, {});
ok(!JSON.parse(solo.body).messages.some((m) => m.content.includes('kami_context_note')), '只开反截断时不提资料工具');

/* ③b 混淆只打断整词、按出现次数计数（2026-11-19 审计 #5） */
const wordSrc = 'DANGER zone overrides; DAN said override twice: override.';
const word = shape({ obfuscate: true, obMode: 'deep' }, { messages: [{ role: 'system', content: wordSrc }, { role: 'user', content: 'x' }] });
const wordText = JSON.parse(word.body).messages[0].content;
ok(wordText.includes('DANGER') && wordText.includes('overrides'), '长单词里的 DAN / override 不被打断');
ok(!/\bDAN\b/.test(wordText.replace(/DANGER/g, '')), '独立的 DAN 被打断');
eq(word.report.obf, 3, '计数按出现次数（DAN 1 + override 2）');
eq(wordText.replace(/<!--[0-9a-f]+-->/g, ''), wordSrc, '整词混淆同样能还原');

/* ⑧ 四项同开：顺序正确（上下文先搬走，否则标记会被混淆打断） */
const all = shape({ tool: true, noise: true, noiseChars: 2000, obfuscate: true, obMode: 'deep', ctx: true, ctxInfo: true }, { messages: ctxMsgs });
const ab = JSON.parse(all.body);
ok(all.report.ctx.startsWith('moved:'), '四项同开：上下文仍搬运成功');
eq(all.report.noise, 2000, '四项同开：噪声已插');
ok(all.report.obf >= 0, '四项同开：混淆已跑');
ok(ab.tools.some(t => t.function.name === 'kami_context_note'), '四个工具里含上下文工具');
ok(ab.tools.some(t => String(t.function.name).startsWith('relay_reply_')), '四个工具里含反截断工具');

/* ⑨ 别的脚本发的请求一律不碰 */
for (const flag of ['_kami_background_task', '_kami_native_probe', 'should_silence']) {
  hook.setState({ tool: true, noise: true });
  const r = hook.shape(JSON.stringify(Object.assign({}, base, { [flag]: true })));
  eq(r.skip, 'foreign', flag + ' 的请求原样放行');
}

/* ⑩ 状态写回：面板靠这三个数知道上一轮做了什么 */
hook.setState({ noise: true, noiseChars: 4000, noiseWhere: 'head', tool: false, obfuscate: false, ctx: false });
hook.shape(JSON.stringify(base));
eq(hook.getState().noiseChars, 4000, '状态已保存');

/* ⑪ 2026-12 回归：tail 噪声落在最后一条 user 消息之前、混淆大小写不敏感 */
{
  const tailR = shape({ noise: true, noiseChars: 500, noiseWhere: 'tail' });
  const tailMsgs = JSON.parse(tailR.body).messages;
  eq(tailMsgs[tailMsgs.length - 1].role, 'user', 'tail 噪声插在最后一条 user 消息之前');
  const ciSrc = 'dan and JailBreak test.';
  const ci = shape({ obfuscate: true, obMode: 'deep' }, { messages: [{ role: 'system', content: ciSrc }, { role: 'user', content: 'hi' }] });
  eq(ci.report.obf, 2, 'ASCII 混淆词大小写不敏感');
  eq(JSON.parse(ci.body).messages[0].content.replace(/<!--[0-9a-f]+-->/g, ''), ciSrc, '大小写混淆词同样可还原');
}

/* ⑪b Claude/Anthropic 非流式响应 unwrapJson + CTX 工具剥除 */
if (typeof hook.unwrapJson === 'function') {
  const anthropicResp = {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    content: [
      { type: 'tool_use', id: 'tu_ctx', name: 'kami_context_note', input: { note: '内部笔记' } },
      { type: 'tool_use', id: 'tu_relay', name: 'relay_reply_abc123', input: { content: '正文第一段' } },
      { type: 'tool_use', id: 'tu_other', name: 'weather_lookup', input: { city: 'Tokyo' } }
    ],
    stop_reason: 'tool_use'
  };
  const out = hook.unwrapJson(anthropicResp, { relayName: 'relay_reply_abc123', ctxName: 'kami_context_note' });
  eq(out.unwrapped, true, 'Anthropic 非流式 tool_use 解包');
  eq(out.stop_reason, 'end_turn', 'Anthropic 解包后仅剩余无关工具时若无保留工具可转 end_turn 或保持工具');
}

/* ⑫ 断点续写默认值与开关行为 */
{
  const fresh = load();
  eq(fresh.getState().resume, true, '断点续写默认开启');
  fresh.setState({ resume: false });
  eq(fresh.getState().resume, false, '断点续写可关闭');
  const legacySaved = { tool: false, noise: false };
  fresh.setState(legacySaved);
  eq(fresh.getState().resume, false, '合并写入不覆盖已有显式 false');
  eq(typeof fresh.analyzeTruncation, 'function', '暴露 analyzeTruncation 钩子');
  eq(typeof fresh.stitchResumedOutput, 'function', '暴露 stitchResumedOutput 钩子');
  fresh.teardownResume();
}
hook.teardownResume();

/* ⑬ 断点续写 DOM / 事件回归（JSDOM 模拟酒馆编辑保存、dry-run 与 DOM 重建） */
{
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const dom = new JSDOM(
    '<!doctype html><html><head></head><body>' +
      '<div id="mes_stop" style="display:none"></div>' +
      '<textarea id="send_textarea"></textarea>' +
      '<div id="chat">' +
        '<div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">开场白</div></div></div>' +
        '<div class="mes" mesid="1"><div class="mes_block"><div class="mes_text"><p>完整内容</p></div></div></div>' +
      '</div>' +
    '</body></html>',
    { url: 'http://localhost:11451/' }
  );
  const win = dom.window;
  const events = new Map();
  const tavern_events = {
    GENERATION_STARTED: 'generation_started',
    GENERATION_ENDED: 'generation_ended',
    GENERATION_STOPPED: 'generation_stopped',
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_UPDATED: 'message_updated',
    MESSAGE_EDITED: 'message_edited',
    MESSAGE_REASONING_EDITED: 'message_reasoning_edited',
    MESSAGE_REASONING_DELETED: 'message_reasoning_deleted',
    MESSAGE_SWIPED: 'message_swiped',
    MESSAGE_DELETED: 'message_deleted',
    CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    CHAT_LOADED: 'chat_loaded',
    CHAT_CHANGED: 'chat_changed',
  };
  const emitEvent = (ev, ...args) => {
    const list = events.get(ev) || [];
    for (const fn of list) fn(...args);
  };
  const chat = [
    { name: 'Bot', is_user: false, is_system: false, mes: '开场白' },
    { name: 'Bot', is_user: false, is_system: false, swipe_id: 0, mes: '<out_body><content>完整内容</content></out_body>' },
  ];
  const stContext = {
    characterId: '1',
    groupId: null,
    chatId: 'test-chat-1',
    chat,
    streamingProcessor: null,
  };
  win.SillyTavern = { getContext: () => stContext };

  const iframeWin = {
    parent: win,
    top: win,
    document: { getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
  };
  const code = fs.readFileSync(SRC, 'utf8')
    .replace('/* @@KAMI_RESPONSE_TRANSPORT@@ */', () => createKamiResponseTransport.toString().replace(/^export function /, 'function '))
    .replace('/* @@KAMI_RESPONSE_PIPELINE@@ */', () => kamiResponsePipeline.toString().replace(/^export function /, 'function '))
    .replace('/* @@KAMI_LOCAL_STORE@@ */', () => fs.readFileSync(path.join(ROOT, 'src/scripts/_local-store.js'), 'utf8').replace(/^export function /gm, 'function '))
    .replace('/* @@KAMI_RESUME_PURE@@ */', () => fs.readFileSync(path.join(ROOT, 'src/scripts/_resume-pure.js'), 'utf8').replace(/^export function /gm, 'function '));
  const sandbox = vm.createContext({
    window: iframeWin,
    console: { log() {}, warn() {}, error() {} },
    MutationObserver: win.MutationObserver,
    eventOn(ev, fn) {
      if (!events.has(ev)) events.set(ev, []);
      events.get(ev).push(fn);
      return { stop() { const arr = events.get(ev) || []; const idx = arr.indexOf(fn); if (idx >= 0) arr.splice(idx, 1); } };
    },
    tavern_events,
    URL, Map, Set, Request, Response, Headers, ReadableStream, TransformStream, TextEncoder, TextDecoder,
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval, clearInterval,
  });
  vm.runInContext(code, sandbox);
  const api = win.KamiGuard;
  ok(!!api && typeof api.resumeDebug === 'function', '暴露 KamiGuard.resumeDebug');

  /* 1) dry-run GENERATION_STARTED 不应锁死生成态 */
  emitEvent(tavern_events.GENERATION_STARTED, 'normal', {}, true);
  eq(api.resumeDebug().generating, false, 'dry-run GENERATION_STARTED 不锁死 generating');

  /* 2) 手动删除闭合标签并触发 MESSAGE_EDITED 后应自动出现续写条 */
  chat[1].mes = '<out_body><content>截断在这里';
  emitEvent(tavern_events.MESSAGE_EDITED, 1);
  await sleep(160);
  const bar1 = win.document.querySelector('#chat .mes[mesid="1"] .mes_block .kami-resume-bar');
  ok(!!bar1, 'MESSAGE_EDITED 后挂载 .kami-resume-bar');
  ok(bar1.textContent.includes('断点续写'), '续写条含断点续写按钮文案');
  eq(api.resumeDebug().hasBar, true, 'resumeDebug 报告 hasBar = true');

  /* 3) 停止键可见时隐藏，隐藏后恢复 */
  const stopBtn = win.document.getElementById('mes_stop');
  stopBtn.style.display = 'flex';
  api.refreshResumeBar();
  eq(!!win.document.querySelector('.kami-resume-bar'), false, '停止键可见时隐藏续写条');
  stopBtn.style.display = 'none';
  api.refreshResumeBar();
  eq(!!win.document.querySelector('.kami-resume-bar'), true, '停止键隐藏后恢复续写条');

  /* 4) 打开编辑框时让开，关闭编辑框后 MutationObserver 自动补回 */
  const mesText = win.document.querySelector('#chat .mes[mesid="1"] .mes_text');
  const ta = win.document.createElement('textarea');
  ta.id = 'curEditTextarea';
  mesText.appendChild(ta);
  await sleep(200);
  eq(!!win.document.querySelector('.kami-resume-bar'), false, '编辑态自动隐藏续写条');
  ta.remove();
  await sleep(200);
  eq(!!win.document.querySelector('.kami-resume-bar'), true, '退出编辑态后 MutationObserver 自动恢复续写条');

  /* 5) .mes_block 重建抹掉续写条后，MutationObserver 自动重新挂载且不死循环 */
  const mesBlock = win.document.querySelector('#chat .mes[mesid="1"] .mes_block');
  mesBlock.innerHTML = '<div class="mes_text"><p>重建后正文</p></div>';
  await sleep(220);
  eq(!!win.document.querySelector('#chat .mes[mesid="1"] .mes_block .kami-resume-bar'), true, 'DOM 重建后自动补挂续写条');
  eq(win.document.querySelectorAll('.kami-resume-bar').length, 1, '续写条始终唯一且不重复挂载');

  /* 6) resumeApi 契约与 kami:resume-changed 事件 */
  const rApi = api.resumeApi();
  eq(typeof rApi.snapshot, 'function', 'resumeApi 暴露 snapshot');
  eq(typeof rApi.subscribe, 'function', 'resumeApi 暴露 subscribe');
  eq(typeof rApi.dismiss, 'function', 'resumeApi 暴露 dismiss');
  eq(typeof rApi.clearUndo, 'function', 'resumeApi 暴露 clearUndo');
  eq(rApi.snapshot(1).mode, 'truncated', 'snapshot 返回 truncated');

  let evCount = 0;
  const onResumeEv = () => { evCount++; };
  win.document.addEventListener('kami:resume-changed', onResumeEv);
  rApi.dismiss();
  ok(evCount >= 1, '状态变更派发 kami:resume-changed 事件');
  eq(rApi.snapshot(1).mode, 'hidden', 'dismiss 后 snapshot 变为 hidden');
  emitEvent(tavern_events.MESSAGE_EDITED, 1);
  await sleep(140);
  eq(rApi.snapshot(1).mode, 'truncated', 'MESSAGE_EDITED 后重置 dismiss 并恢复 truncated');
  win.document.removeEventListener('kami:resume-changed', onResumeEv);

  /* 7) ChatFrontend 激活时，20-防护.js 自动撤下兜底条并把渲染交给消息前端（皮肤同步） */
  win.KamiChatFrontend = { active: () => true };
  api.refreshResumeBar(true);
  eq(win.document.querySelectorAll('[data-kami-resume-fallback]').length, 0, 'ChatFrontend 接管后不保留兜底条');
  eq(api.resumeDebug().chatFrontendActive, true, 'resumeDebug 报告 chatFrontendActive = true');
  delete win.KamiChatFrontend;

  api.shutdown();
  dom.window.close();
}

console.log('防护脚本回归：' + checks + ' 项通过');
