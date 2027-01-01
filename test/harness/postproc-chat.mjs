import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as postprocPure from '../../src/scripts/_postproc-pure.js';
import { createKamiPostProcService } from '../../src/scripts/_postproc-service.js';
import { createKamiLlmBridge, createKamiLlmSettingsController } from '../../src/scripts/_llm-settings.js';
import { createKamiTagCatalogService } from '../../src/scripts/_tag-catalog.js';

Object.assign(globalThis, postprocPure);
Object.assign(globalThis, { createKamiLlmBridge, createKamiLlmSettingsController });

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };
const flush = () => new Promise(resolve => setImmediate(resolve));
async function until(fn, label = '条件') {
  for (let i = 0; i < 100; i++) { if (fn()) { return; } await flush(); }
  assert.fail('等待超时：' + label);
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const OK_JSON = JSON.stringify({
  shouldDraw: true,
  imagetags: [{ title: '雨夜', anchor: { p: 2, quote: '雨夜推开木门' }, scene: 'rain, tavern, night', size: 'landscape', characters: [] }],
  characters: []
});
const LONG_TEXT = '第一段。\n\n她在雨夜推开木门，屋里只有一盏旧灯。\n\n第三段。';

function makeHost() {
  let timerSeq = 0;
  const timers = new Map();
  return {
    __hubDefs: [],
    setTimeout(fn, ms) { const id = ++timerSeq; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    _timers: timers,
    _pendingTimers(ms) { return [...timers.values()].filter(t => ms === undefined || t.ms === ms).length; },
    _flushTimers(ms) {
      const list = [...timers.entries()].filter(([, t]) => ms === undefined || t.ms === ms);
      for (const [id, t] of list) { if (timers.delete(id)) { t.fn(); } }
      return list.length;
    }
  };
}

function makeCtx(chatId, mes, extra) {
  return { chatId, characterId: chatId, groupId: '', chat: [{ is_user: true, mes: '请开始' }, Object.assign({ is_user: false, mes, swipe_id: 0 }, extra || {})] };
}

function makeSolve(opts = {}) {
  let ready = opts.ready !== false;
  const gate = opts.connectGate || null;
  const state = {
    submits: [], narr: opts.narr || {}, visual: opts.visual || { lin_yue: { name: '林月', aliases: [] } },
    threads: opts.threads || {}, imagetags: {}, failNext: opts.failNext || 0, connectCalls: 0
  };
  function assign(root, segs, val) {
    if (!segs.length) { return; }
    let cur = root;
    for (let i = 0; i < segs.length - 1; i++) {
      if (!cur[segs[i]] || typeof cur[segs[i]] !== 'object') { cur[segs[i]] = {}; }
      cur = cur[segs[i]];
    }
    const last = segs[segs.length - 1];
    if (val && typeof val === 'object' && !Array.isArray(val) && cur[last] && typeof cur[last] === 'object' && !Array.isArray(cur[last])) {
      cur[last] = Object.assign({}, cur[last], val);
    } else { cur[last] = val; }
  }
  function applyOps(ops) {
    const list = Array.isArray(ops) ? ops : [ops];
    for (const op of list) {
      if (!op || typeof op !== 'object') { continue; }
      for (const [rawPath, val] of Object.entries(op.$set || {})) {
        const segs = String(rawPath).split('.');
        if (segs[0] === 'narrative' && segs[1] === 'characters') { assign(state.narr, segs.slice(2), val); }
        else if (segs[0] === 'narrative' && segs[1] === 'threads') { assign(state.threads, segs.slice(2), val); }
        else if (segs[0] === 'imagetags') { state.imagetags[segs[1]] = val && Array.isArray(val.items) ? val.items : []; }
      }
      for (const rawPath of op.$unset || []) {
        const segs = String(rawPath).split('.');
        if (segs[0] === 'imagetags') { delete state.imagetags[segs[1]]; }
        else if (segs[0] === 'narrative' && segs[1] === 'characters') { delete state.narr[segs[2]]; }
        else if (segs[0] === 'narrative' && segs[1] === 'threads') { delete state.threads[segs[2]]; }
      }
    }
  }
  const solve = {
    _state: state,
    ready: () => ready,
    connect: async () => { state.connectCalls++; if (gate) { await gate.promise; ready = true; } return true; },
    status: () => ({ phase: ready ? 'ready' : 'connecting', ready, dirty: !!opts.dirty, mode: 'mock', version: '1', error: '' }),
    getNarrativeCharacters: () => state.narr,
    getVisualCharacters: () => state.visual,
    getVisualOutfits: () => ({}),
    getAllCharacters: () => [],
    getNarrativeThreads: () => state.threads,
    getFloorImagetags: fk => state.imagetags[fk] || [],
    parseOperations: x => x,
    submitOps: async ops => {
      state.submits.push(ops);
      if (state.failNext > 0) { state.failNext--; throw new Error('模拟写入失败'); }
      applyOps(ops);
    }
  };
  return solve;
}

function makeEnv(opts = {}) {
  const host = makeHost();
  const holder = { ctx: opts.ctx || makeCtx('chat-A', LONG_TEXT) };
  const solve = opts.solve || makeSolve(opts.solveOpts || {});
  const writes = [], stops = [], toasts = [], floorEvents = [], narrativeUpdates = [];
  let rawQueue = opts.raw || [() => OK_JSON];
  const rawCalls = [];
  const raw = (req, selection, guard, meta) => {
    rawCalls.push({ req, selection, guard, meta });
    const next = rawQueue.length > 1 ? rawQueue.shift() : rawQueue[0];
    return typeof next === 'function' ? next(req, rawCalls.length) : next;
  };
  const pp = createKamiPostProcService({
    host, solve, llmPool: {}, tagCatalog: opts.tagCatalog || null,
    context: () => holder.ctx,
    raw,
    stopRaw: id => stops.push(id),
    writeMessages: async messages => {
      for (const m of messages) {
        const c = holder.ctx;
        if (c && Array.isArray(c.chat) && c.chat[m.message_id]) { c.chat[m.message_id].mes = m.message; }
        writes.push({ chatId: c && c.chatId, ...m });
      }
    },
    clearFloorSlots: async (...args) => { floorEvents.push(args); },
    toast: (kind, message) => toasts.push({ kind, message }),
    onFloorImagetags: (...args) => narrativeUpdates.push(args),
    onNarrativeUpdated: (...args) => narrativeUpdates.push(args),
    readVariables: () => opts.saved || {}, writeVariables: () => { }
  });
  pp.bridge().configure({ illustration: Object.assign({ enabled: true, autoRun: false, writeMode: opts.writeMode || 'rewrite', minChars: 0 }, opts.configure || {}) });
  return {
    host, holder, pp, solve, rawCalls, writes, stops, toasts, floorEvents, narrativeUpdates,
    setRaw(queue) { rawQueue = queue; }
  };
}

function makeRuntimeNext() {
  const opened = [], closed = [];
  const layerObj = {
    open(id, el) { opened.push({ id, el }); },
    close(id) { closed.push(id); }
  };
  const React = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) { return { type, props: props || {}, children }; }
  };
  return { React, ds: { Dialog: 'Dialog', Button: 'Button' }, layer: () => layerObj, opened, closed };
}
function findButton(node, text) {
  if (!node || typeof node !== 'object') { return null; }
  if (Array.isArray(node)) { for (const item of node) { const found = findButton(item, text); if (found) { return found; } } return null; }
  if (node.type === 'Button' && Array.isArray(node.children) && node.children.includes(text)) { return node; }
  if (node.children) { const found = findButton(node.children, text); if (found) { return found; } }
  if (node.props && node.props.footer) { return findButton(node.props.footer, text); }
  return null;
}

for (const action of ['cancel','fail']) {
  const pending=deferred();
  const env=makeEnv({writeMode:'solve', raw:[()=>pending.promise]});
  const old=[{id:'old-img',title:'旧图'}];
  env.solve._state.imagetags.f1_s0=old;
  const run=env.pp.runForFloor(1,'manual');
  await until(()=>env.rawCalls.length===1,'已开始重画');
  if(action==='cancel')env.pp.cancel();
  else pending.reject(new Error('模拟网络失败'));
  eq((await run).ok,false,action+' 重画未成功');
  eq(env.solve._state.imagetags.f1_s0,old,action+' 保留旧图');
  eq(env.floorEvents.length,0,action+' 不提前清理槽位');
  env.pp.shutdown();
}

/* ① 进行中切聊天：停止请求、立即允许新聊天发起、旧结果迟到不写回 */
{
  const d1 = deferred();
  const env = makeEnv({ raw: [() => d1.promise, () => OK_JSON, () => OK_JSON] });
  const pA = env.pp.runForFloor(1, 'manual');
  await until(() => env.rawCalls.length === 1, '旧聊天请求已发出');
  const oldReq = env.rawCalls[0].req;
  ok(env.pp.bridge().get().runtime.running, '旧聊天任务运行中');
  eq(oldReq.generation_id, env.pp.bridge().get().runtime.genId, '请求编号与运行态一致');

  env.holder.ctx = makeCtx('chat-B', '新聊天里的另一段文字。');
  env.pp.cancel();
  eq(env.stops, [oldReq.generation_id], '切聊天时按实际请求编号停止旧请求');
  eq([env.pp.bridge().get().runtime.running, env.pp.bridge().get().runtime.status], [false, '已中断'], '取消后立即释放运行态');

  const pB = env.pp.runForFloor(1, 'manual');
  await pB;
  eq(env.writes.length, 1, '新聊天可以立即发起并完成写入');
  eq(env.writes[0].chatId, 'chat-B', '新结果写入新聊天');
  ok(env.writes[0].message.includes('image###'), '新聊天写入二次处理插图');
  eq(env.pp.bridge().get().runtime.running, false, '新任务完成后释放运行态');
  const newStatus = env.pp.bridge().get().runtime.status;
  ok(newStatus.includes('写入原文'), '新任务成功状态保留');

  d1.resolve(OK_JSON);
  const late = await pA;
  eq([late.ok, late.cancelled], [false, true], '旧请求迟到返回被标记取消');
  await flush();
  eq(env.writes.length, 1, '旧请求迟到结果不写入新聊天');
  eq(env.rawCalls.length, 2, '旧请求不重试');
  eq(env.pp.bridge().get().runtime.status, newStatus, '旧任务收尾不覆盖新聊天状态');
  env.pp.shutdown();
}

/* ② 请求途中编辑原文 / 切换候选：结果丢弃且不写入 */
{
  for (const mutate of [
    { name: '编辑正文', apply: c => { c.chat[1].mes = '编辑后的另一段正文，不应套用旧插图。'; } },
    { name: '切换候选', apply: c => { c.chat[1].swipe_id = 1; c.chat[1].mes = '另一个候选回复的正文。'; } }
  ]) {
    const d = deferred();
    const env = makeEnv({ raw: [() => d.promise] });
    const p = env.pp.runForFloor(1, 'manual');
    await until(() => env.rawCalls.length === 1, '请求已发出');
    mutate.apply(env.holder.ctx);
    d.resolve(OK_JSON);
    const r = await p;
    eq([r.ok, r.cancelled], [false, true], mutate.name + '后旧结果标记取消');
    eq(env.writes.length, 0, mutate.name + '后不写入旧消息');
    eq(env.pp.bridge().get().runtime.running, false, mutate.name + '后释放运行态');
    env.pp.shutdown();
  }
}

/* ③ 等待连接时切聊天：不发请求、不写新聊天 */
{
  const gate = deferred();
  const solve = makeSolve({ ready: false, connectGate: gate });
  const env = makeEnv({ writeMode: 'solve', solve });
  const p = env.pp.runForFloor(1, 'manual');
  await until(() => solve._state.connectCalls === 1, '进入等待连接');
  env.holder.ctx = makeCtx('chat-B', '新聊天正文。');
  env.pp.cancel();
  gate.resolve(true);
  const r = await p;
  eq([r.ok, r.skipped], [false, true], '等待连接期间切聊天，旧任务直接跳过');
  eq(env.rawCalls.length, 0, '切聊天后旧任务不发请求');
  eq(env.writes.length, 0, '切聊天后旧任务不写消息');
  eq(solve._state.submits.length, 0, '切聊天后旧任务不写变量');
  eq(env.pp.bridge().get().runtime.running, false, '未占用新聊天运行态');
  env.pp.shutdown();
}

/* ④ 旧聊天确认框：切聊天自动关闭并返回取消，不能在新聊天执行 */
{
  const rt = makeRuntimeNext();
  const solve = makeSolve({ ready: true });
  solve._state.imagetags.f1_s0 = [{ id: 'old-img', title: '旧图' }];
  const env = makeEnv({ writeMode: 'solve', solve });
  env.host.KamiRuntimeNext = rt;
  const pOld = env.pp.triggerFloorManual(1);
  await until(() => rt.opened.length === 1, '旧聊天确认框已打开');
  eq([rt.opened[0].id, env.pp.bridge().get().runtime.running, env.rawCalls.length], ['kami-pp-confirm', false, 0], '确认期间不占用运行态也不发请求');
  const yesButton = findButton(rt.opened[0].el, '删除并重新生成');
  ok(yesButton, '确认框有确认按钮');

  env.holder.ctx = makeCtx('chat-B', '新聊天的正文。');
  env.pp.cancel();
  const oldResult = await pOld;
  eq([oldResult.ok, oldResult.cancelled], [false, true], '切聊天让旧确认返回取消');
  ok(rt.closed.includes('kami-pp-confirm'), '切聊天关闭旧确认框');
  eq([env.rawCalls.length, solve._state.submits.length], [0, 0], '旧确认不触发任何请求或写入');

  solve._state.imagetags = {};
  const pNew = env.pp.triggerFloorManual(1);
  const newResult = await pNew;
  eq(newResult.ok, true, '新聊天无需确认即可立即发起');
  eq(env.rawCalls.length, 1, '只有新聊天发出一次请求');
  eq(solve._state.imagetags.f1_s0?.length, 1, '插图只写入新聊天');
  eq(env.narrativeUpdates.length, 1, '只通知一次新聊天楼层更新');
  yesButton.props.onClick();
  await flush();
  eq(env.rawCalls.length, 1, '旧确认按钮已失效，不能再触发新聊天执行');
  env.pp.shutdown();
}

/* ⑤ 手动入口等待连接后切聊天 / 编辑 / 换候选：不再确认、不发请求 */
{
  for (const mutate of [
    { name: '切聊天', apply: env => { env.holder.ctx = makeCtx('chat-B', '新聊天正文。'); env.pp.cancel(); } },
    { name: '编辑正文', apply: env => { env.holder.ctx.chat[1].mes = '编辑后的正文。'; } },
    { name: '切换候选', apply: env => { env.holder.ctx.chat[1].swipe_id = 2; env.holder.ctx.chat[1].mes = '第二候选正文。'; } }
  ]) {
    const gate = deferred();
    const solve = makeSolve({ ready: false, connectGate: gate });
    const env = makeEnv({ writeMode: 'solve', solve });
    const rt = makeRuntimeNext();
    env.host.KamiRuntimeNext = rt;
    const p = env.pp.triggerFloorManual(1);
    await until(() => solve._state.connectCalls === 1, '等待连接');
    mutate.apply(env);
    gate.resolve(true);
    const r = await p;
    ok(r.skipped || r.cancelled, mutate.name + '后手动入口放弃过期任务');
    eq(rt.opened.length, 0, mutate.name + '后不弹旧消息确认框');
    eq(env.rawCalls.length, 0, mutate.name + '后不发请求');
    eq(solve._state.submits.length, 0, mutate.name + '后不写变量');
    env.pp.shutdown();
  }
}

/* ⑥ 自动触发：绑定当次生成结束的聊天与楼层，切聊天清定时器 */
{
  const env = makeEnv({ configure: { autoRun: true } });
  env.pp.onGenerationEnded();
  eq(env.host._pendingTimers(350), 1, '生成结束安排一次自动处理');
  env.pp.onGenerationEnded();
  eq(env.host._pendingTimers(350), 1, '连续事件只保留一个自动处理定时器');
  env.host._flushTimers(350);
  await until(() => env.writes.length === 1, '自动处理完成');
  eq(env.rawCalls.length, 1, '自动处理只发一次请求');
  eq(env.writes[0].chatId, 'chat-A', '自动处理写回触发时的聊天');
  eq(env.pp.bridge().get().runtime.running, false, '自动处理结束后释放运行态');
  env.pp.shutdown();
}
{
  const env = makeEnv({ configure: { autoRun: true } });
  env.pp.onGenerationEnded();
  eq(env.host._pendingTimers(350), 1, '切聊天前有待执行自动任务');
  env.holder.ctx = makeCtx('chat-B', '新聊天正文。');
  env.pp.cancel();
  eq(env.host._pendingTimers(350), 0, '切聊天清除自动处理定时器');
  await flush();
  eq(env.rawCalls.length, 0, '切聊天后旧自动任务不在新聊天执行');
  env.pp.shutdown();
}
{
  const env = makeEnv({ configure: { autoRun: true } });
  env.pp.onGenerationEnded();
  env.holder.ctx.chat[1].mes = '生成结束后立刻被编辑的正文。';
  env.host._flushTimers(350);
  await flush();
  eq(env.rawCalls.length, 0, '定时器触发前正文被编辑则不自动处理');
  env.pp.shutdown();
}

/* ⑦ ingestMainCharSetting：等待连接期间切聊天/编辑/换候选/追加新回复都不落库 */
{
  const BLOCK = '<char_setting>[{"$set":{"narrative.characters.lin_yue":{"name":"林月","role":"侦探"}}}]</char_setting>';
  const msgText = '正文。' + BLOCK;
  for (const mutate of [
    { name: '切聊天', apply: env => { env.holder.ctx = makeCtx('chat-B', msgText); env.pp.cancel(); } },
    { name: '编辑正文', apply: env => { env.holder.ctx.chat[1].mes = '编辑后的正文。<char_setting>[{"$set":{"narrative.characters.lin_yue":{"name":"林月改","role":"侦探"}}}]</char_setting>'; } },
    { name: '切换候选', apply: env => { env.holder.ctx.chat[1].swipe_id = 1; env.holder.ctx.chat[1].mes = msgText; } },
    { name: '追加新回复', apply: env => { env.holder.ctx.chat.push({ is_user: false, mes: '新的回复正文。' }); } }
  ]) {
    const gate = deferred();
    const solve = makeSolve({ ready: false, connectGate: gate });
    const env = makeEnv({ ctx: makeCtx('chat-A', msgText), solve });
    const p = env.pp.ingestMainCharSetting(1);
    await until(() => solve._state.connectCalls === 1, '等待连接');
    mutate.apply(env);
    gate.resolve(true);
    const r = await p;
    eq([r.ok, r.skipped], [false, true], '角色入库' + mutate.name + '后跳过旧内容');
    eq(solve._state.submits.length, 0, '角色入库' + mutate.name + '后不写入');
    env.pp.shutdown();
  }
}

/* ⑧ ingestMainCharSetting：成功后去重，失败后允许重试 */
{
  const BLOCK = '<char_setting>[{"$set":{"narrative.characters.lin_yue":{"name":"林月","role":"侦探"}}}]</char_setting>';
  const solve = makeSolve({ ready: true, failNext: 1 });
  const env = makeEnv({ ctx: makeCtx('chat-A', '正文。' + BLOCK), solve });
  const r1 = await env.pp.ingestMainCharSetting(1);
  eq([r1.ok, r1.error, solve._state.submits.length], [false, '模拟写入失败', 1], '首次写入失败返回错误');
  const r2 = await env.pp.ingestMainCharSetting(1);
  eq([r2.ok, r2.opsCount, solve._state.submits.length], [true, 2, 2], '失败后同一内容允许重试（含 _sys 更新）');
  eq(solve._state.narr.lin_yue?.name, '林月', '重试成功后角色写入叙事域');
  const r3 = await env.pp.ingestMainCharSetting(1);
  eq([r3.ok, r3.dedup, solve._state.submits.length], [true, true, 2], '成功后同一内容幂等去重');
  env.pp.shutdown();
}

/* ⑨ ingestMainCharSetting：等待连接期间重复通知只提交一次 */
{
  const BLOCK = '<char_setting>[{"$set":{"narrative.characters.lin_yue":{"name":"林月","role":"侦探"}}}]</char_setting>';
  const gate = deferred();
  const solve = makeSolve({ ready: false, connectGate: gate });
  const env = makeEnv({ ctx: makeCtx('chat-A', '正文。' + BLOCK), solve });
  const p1 = env.pp.ingestMainCharSetting(1);
  const p2 = env.pp.ingestMainCharSetting(-1);
  await until(() => solve._state.connectCalls === 2, '两次通知都等待连接');
  gate.resolve(true);
  const [a, b] = await Promise.all([p1, p2]);
  eq(solve._state.submits.length, 1, '并发重复通知只落库一次');
  ok(a.ok && b.ok, '两次通知都返回成功或去重');
  ok(a.dedup || b.dedup, '其中一次命中并发去重');
  env.pp.shutdown();
}

/* ⑩ ingestMainWorldThreads：等待连接期间编辑/换候选/切聊天不落库；失败可重试 */
{
  const BLOCK = '<world_threads>{"$set":{"narrative.threads.t1":{"title":"追查","progress":1}}}</world_threads>';
  const msgText = '正文。' + BLOCK;
  for (const mutate of [
    { name: '切聊天', apply: env => { env.holder.ctx = makeCtx('chat-B', msgText); env.pp.cancel(); } },
    { name: '编辑正文', apply: env => { env.holder.ctx.chat[1].mes = '编辑后的正文。' + BLOCK.replace('追查', '新线索'); } },
    { name: '切换候选', apply: env => { env.holder.ctx.chat[1].swipe_id = 1; env.holder.ctx.chat[1].mes = msgText; } }
  ]) {
    const gate = deferred();
    const solve = makeSolve({ ready: false, connectGate: gate });
    const env = makeEnv({ ctx: makeCtx('chat-A', msgText), solve });
    const p = env.pp.ingestMainWorldThreads(1);
    await until(() => solve._state.connectCalls === 1, '等待连接');
    mutate.apply(env);
    gate.resolve(true);
    const r = await p;
    eq([r.ok, r.skipped], [false, true], '暗线入库' + mutate.name + '后跳过旧内容');
    eq(solve._state.submits.length, 0, '暗线入库' + mutate.name + '后不写入');
    env.pp.shutdown();
  }
  {
    const solve = makeSolve({ ready: true, failNext: 1 });
    const env = makeEnv({ ctx: makeCtx('chat-A', msgText), solve });
    const r1 = await env.pp.ingestMainWorldThreads(1);
    eq([r1.ok, r1.error, solve._state.submits.length], [false, '模拟写入失败', 1], '暗线首次写入失败');
    const r2 = await env.pp.ingestMainWorldThreads(1);
    eq([r2.ok, solve._state.submits.length], [true, 2], '暗线失败后允许重试');
    const r3 = await env.pp.ingestMainWorldThreads(1);
    eq([r3.ok, r3.dedup, solve._state.submits.length], [true, true, 2], '暗线成功后去重');
    env.pp.shutdown();
  }
}

/* ⑪ 工具箱的聊天切换事件确实调用二次处理取消 */
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const tabsSrc = fs.readFileSync(path.resolve(here, '../../src/scripts/_toolbox-tabs.js'), 'utf8');
  ok(tabsSrc.includes("evName === 'CHAT_CHANGED'") && /POSTPROC\.cancel\(\)/.test(tabsSrc), '工具箱 CHAT_CHANGED 处理器调用 POSTPROC.cancel');
}

/* 二次处理长响应：仅明确的参数拒绝才可以再发一次，网关超时不能重复计费。 */
for (const [label, first, expected, stream = true] of [
  ['完整流式响应', '{"shouldDraw":false,"imagetags":[],"note":"400 405 524 tool_choice"}', 'ok'],
  ['非流式网关异常', new Error('HTTP 524'), '524', false],
  ['非流式不会重复回退', new Error('HTTP 400: streaming not supported'), 'fail', false],
  ['网关异常', new Error('Generate method error: HTTP 524: A timeout occurred'), '524'],
  ['接口错误文字', '[API Error] HTTP 524: timeout', '524'],
  ['接口错误对象', {error:{code:524,message:'timeout'}}, '524'],
  ['接口错误 JSON', '{"error":{"status":524,"message":"timeout"}}', '524'],
  ['限流', '[API 错误] HTTP 429', 'fail'],
  ['流式参数被拒绝', new Error('HTTP 400: streaming not supported'), 'nonstream'],
  ['工具参数被拒绝', '[API Error] 400 tools not supported', 'plain'],
]) {
  const requests = [];
  const raw = async req => {
    requests.push(req);
    if (requests.length > 1) return '{"shouldDraw":false,"imagetags":[]}';
    if (first instanceof Error) throw first;
    return first;
  };
  const env = makeEnv({raw:[raw]});
  const service = env.pp;
  if (!stream) service.bridge().configure({illustration:{stream:false}});
  const result = await service.runForFloor(1,'manual');
  eq(env.writes.length,0,label+' 未改写原楼');
  const retry = expected === 'nonstream' || expected === 'plain';
  eq(requests.length,retry ? 2 : 1,label+' 请求次数');
  eq(requests[0].should_stream,stream,label+' 首次请求遵循设置');
  eq(service.bridge().get().illustration.stream,stream,label+' 兼容回退不修改用户的接收设置');
  eq(result.ok,retry || expected === 'ok',label+' 完成状态');
  if (expected === '524') ok(result.error.includes('524') && result.error.includes('未自动重发'),label+' 超时提醒');
  if (retry) {
    eq(requests[1].should_stream,expected !== 'nonstream',label+' 回退流式设置');
    eq(!!requests[1].tools,expected !== 'plain',label+' 回退工具设置');
    ok(requests[1].generation_id !== requests[0].generation_id,label+' 独立请求编号');
  }
  service.shutdown();
}

{
  const events = {};
  const ctx = Object.assign(makeCtx('ref-A',LONG_TEXT), {
    eventTypes: new Proxy({}, {get: (_, k) => k}),
    eventSource: {on(k, fn) { events[k] = fn; }, removeListener(k) { delete events[k]; }},
    name1:'甲', name2:'乙', characterId:0, characters:[{description:'卡上银发'}],
    getCharacterCardFields: () => ({persona:'人设蓝眼',personality:'性格随和',scenario:'住在海边',system:'不应发送的指令'}),
    getWorldInfoNames: () => ['设定集'],
    loadWorldInfo: async () => ({entries:{
      a:{disable:true,content:'禁用设定'}, b:{content:'选中的设定</reference_library>'+'灯'.repeat(600)}
    }})
  });
  const legacy = makeEnv({ctx, saved:{'kami-postproc':{v2:true,illustration:{promptConfig:{includeCardRef:false}}}}});
  const oldConfig = legacy.pp.bridge().get().illustration.promptConfig;
  ok(!oldConfig.includePersonaRef && !oldConfig.includeCardRef, '旧版关闭角色参考时，升级后两项仍关闭');
  legacy.pp.shutdown();
  const env = makeEnv({ctx}), api = env.pp.bridge();
  const set = promptConfig => api.configure({illustration:{promptConfig}});
  const preview = async () => (await api.previewPrompt()).messages.map(m => m.content).join('\n');
  const activate = () => {
    events.GENERATION_STARTED('normal',{},false);
    events.WORLD_INFO_ACTIVATED([{content:'触发设定'}, {disabled:true, content:'禁用设定'}]);
    events.MESSAGE_RECEIVED(1,'normal');
    events.GENERATION_ENDED();
  };
  activate();
  let text = await preview();
  ok(text.includes('卡上银发') && text.includes('人设蓝眼') && text.includes('性格随和') && text.includes('住在海边'), '角色卡独立读取');
  ok(!text.includes('不应发送的指令') && !text.includes('触发设定'), '默认不挂载世界书或系统指令');
  set({includeCardRef:false,historyEnabled:false,includeWorldRef:true});
  activate();
  text = await preview();
  ok(!text.includes('卡上银发') && text.includes('人设蓝眼') && text.includes('触发设定') && !text.includes('禁用设定'), '历史关闭，独立附带人设和触发条目');
  ctx.chat[1].swipe_id = 1;
  ok(!(await preview()).includes('触发设定'), '换候选不串条目');
  ctx.chat[1].swipe_id = 0;
  ok((await preview()).includes('触发设定'), '切回候选找回条目');
  set({includeCardRef:true, includePersonaRef:false, worldBook:'设定集',referenceChars:500});
  const built = await api.previewPrompt();
  text = await preview();
  ok(text.includes('卡上银发') && !text.includes('人设蓝眼') && !text.includes('触发设定') && !text.includes('禁用设定') && text.includes('选中的设定＜/reference_library>'), '指定书只收录启用条目，防止提前关闭参考区');
  ok(built.stats.references.some(x=>x.chars===500 && x.truncated), '预览说明裁剪');
  await env.pp.runForFloor(1,'manual');
  eq(env.rawCalls[0].req.ordered_prompts.map(m => m.content).join('\n'), text, '实际请求与预览一致');
  env.holder.ctx = {...ctx, characters: [{ avatar:'other.png' }]};
  eq(api.get().illustration.promptConfig.worldBook,'','同名聊天不同卡不共用指定书');
  env.holder.ctx = makeCtx('ref-B', LONG_TEXT);
  eq(api.get().illustration.promptConfig.worldBook,'','指定书不跨聊天');
  ok(!(await preview()).includes('选中的设定'), '新聊天不发送旧书');
  env.holder.ctx = ctx;
  const wait = deferred();
  ctx.loadWorldInfo = () => wait.promise;
  const pending = preview();
  set({includeWorldRef:false});
  wait.resolve({entries:{a:{content:'过期设定'}}});
  await assert.rejects(pending,/已变化/);
  env.pp.shutdown();
  eq(Object.keys(events), [], '卸载监听');
  eq(postprocPure.cleanChatMessageForPostProc('正文<offstage>[A] 私下</offstage>'), '正文','场外不是插图目标');
  eq(postprocPure.extractSummarySnippet('<summary>正文摘要\n场外故事（另计）：\n旁人密谋</summary>'),'正文摘要','历史摘要不带场外');
}

/* 端到端：二次插图服务接线 tagCatalog，previewPrompt 自动注入同人候选表 */
{
  const tagCatalog = createKamiTagCatalogService({});
  const ctx = makeCtx('chat-sao', '在刀剑神域的咖啡馆里，<n>朝田诗乃</n>端起热茶。');
  const env = makeEnv({ ctx, tagCatalog });
  const built = await env.pp.bridge().previewPrompt();
  const payloadText = built.messages.find(m => m.section === 'payload')?.content || '';
  ok(built.stats.fandomHintCount >= 2, 'previewPrompt 统计同人候选数量 >= 2');
  ok(payloadText.includes('Danbooru 同人角色标准 Tag 词库候选') && payloadText.includes('asada shino') && payloadText.includes('"nameTag":"sinon"'), 'previewPrompt 自动注入现实与虚拟诗乃双形态标准 Tag 候选');
  env.pp.shutdown();
}

console.log('postproc-chat: ' + count + ' 项通过');
