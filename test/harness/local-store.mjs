import assert from 'node:assert/strict';
import fs from 'node:fs';
import { kamiSharedScopeState, kamiResolveSharedScope, createKamiLocalStore } from '../../src/scripts/_local-store.js';
import * as postprocPure from '../../src/scripts/_postproc-pure.js';
import { createKamiPostProcService } from '../../src/scripts/_postproc-service.js';
import { createKamiLlmSettingsController, createKamiLlmBridge } from '../../src/scripts/_llm-settings.js';
import { createKamiLlmPool } from '../../src/scripts/_llm-pool.js';
import { createKamiSearchService } from '../../src/scripts/_search-service.js';
import { createKamiManualSearchUi } from '../../src/scripts/_search-manual-ui.js';
import { buildKamiSolveDefinition, createKamiSolveBridge, DEFAULT_SOLVE_KERNEL_SOURCES, fetchVerifiedSolveKernel, formatKamiNarrativeContext, formatKamiThreadsContext } from '../../src/scripts/_solve-kami.js';
import { detectLegacySolveChat, executeChatMigration } from '../../src/scripts/_data-migrate.js';
import * as searchPure from '../../src/scripts/_search-pure.js';
import * as searchProviders from '../../src/scripts/_search-providers.js';
import * as naiPure from '../../src/scripts/_nai-pure.js';
import { createKamiImageService } from '../../src/scripts/_image-service.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };

function makeMemLs() {
  const m = new Map();
  return {
    map: m,
    getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k)
  };
}
function makeHost(ls, fetchImpl) {
  const listeners = new Map();
  return {
    localStorage: ls,
    fetch: fetchImpl,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener: (t, fn) => { listeners.get(t)?.delete(fn); },
    dispatchEvent: (ev) => { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); },
    eventsSent: [],
    _listeners: listeners
  };
}

/* ① 全新预设导入（脚本变量为空，本机镜像有数据）→ 从本机恢复 */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  let vars = {};
  const s1 = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'guard', varKey: 'kami-guard', readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; } });
  const r1 = s1.save({ tool: true, noise: true });
  ok(r1.localOk && r1.varsOk, '双写成功');
  ok(vars._kami_ts['kami-guard'] === r1.ts, '脚本变量写入 _kami_ts 时间戳');
  s1.dispose();

  /* 模拟导入新预设：脚本变量被清空 */
  vars = {};
  const s2 = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'guard', varKey: 'kami-guard', readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; } });
  const loaded = s2.load();
  eq(loaded.source, 'local', '空变量时从本机恢复');
  eq(loaded.data, { tool: true, noise: true }, '恢复完整数据');
  s2.dispose();
}

/* ② 新浏览器/云酒馆首开（脚本变量有数据，本机为空）→ 从变量加载并种下本机镜像 */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  let vars = { 'kami-display': { skin: 'neon' }, _kami_ts: { 'kami-display': 5000 } };
  const st = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'display', varKey: 'kami-display', readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; } });
  const loaded = st.load();
  eq(loaded.source, 'vars', '本机为空时从脚本变量加载');
  eq(loaded.data, { skin: 'neon' });
  eq(st.readLocal().data, { skin: 'neon' }, '自动种下本机镜像');
  st.dispose();
}

/* ③ Last-Write-Wins：varTs > localTs 取变量；localTs >= varTs（含旧预设无 _kami_ts）取本机 */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  let vars = { 'kami-display': { skin: 'from-cloud' }, _kami_ts: { 'kami-display': 9000 } };
  const st = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'display', varKey: 'kami-display', readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; } });
  st.writeLocal({ skin: 'old-local' }, 4000);
  const winCloud = st.load();
  eq(winCloud.source, 'vars', '云端更新时取脚本变量');
  eq(winCloud.data, { skin: 'from-cloud' });
  eq(st.readLocal().data, { skin: 'from-cloud' }, '云端胜出后刷新本机镜像');

  st.writeLocal({ skin: 'new-local' }, 9500);
  vars = { 'kami-display': { skin: 'stale-preset' } }; // 无 _kami_ts
  const winLocal = st.load();
  eq(winLocal.source, 'local', '旧预设无时间戳或本机更新时取本机');
  eq(winLocal.data, { skin: 'new-local' });
  st.dispose();
}

/* ④ 多账号隔离（alice vs bob），不读取公共数据 */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  const st = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'preset', varKey: 'kami-preset' });
  st.writeLocal({ tagFix: 'complete' }, 100, 'local');
  st.setScope('alice');
  eq(st.readLocal(), null, 'alice 不继承公共记录');
  st.writeLocal({ tagFix: 'delete' }, 200, 'alice');
  eq(st.readLocal().data, { tagFix: 'delete' }, 'alice 读自己的专属记录');
  st.setScope('bob');
  eq(st.readLocal(), null, 'bob 与 alice 和公共存储隔离');
  st.dispose();
}

/* 账号未确认时只读取本次酒馆脚本变量，旧公共数据不参与竞争。 */
{
  const ls = makeMemLs();
  ls.setItem('kami-store-v1:local:vars', JSON.stringify({v:1, ts:999, data:{owner:'legacy'}}));
  for (const [owner, ts] of [['alice',200],['bob',100]]) {
    const host = makeHost(ls, async () => Response.json({handle:owner}));
    let vars = { prefs:{owner}, _kami_ts:{prefs:ts} };
    const store = createKamiLocalStore({host, namespace:'vars', varKey:'prefs',
      readVariables:()=>structuredClone(vars), writeVariables:v=>{vars=v;}});
    eq(store.load().data.owner,owner,'未解析时不能采用公共数据');
    await store.resolveScope();
    eq(store.readLocal().data.owner,owner,'解析后仅镜像到自己的账号');
    store.save({owner, changed:true});
    eq(vars.prefs.owner,owner);
    store.dispose();
  }
  eq(JSON.parse(ls.getItem('kami-store-v1:local:vars')).data.owner,'legacy','不覆盖旧公共存储');
  const late = createKamiLocalStore({host:makeHost(ls,async()=>Response.json({handle:'alice'})),
    namespace:'vars',varKey:'prefs',readVariables:()=>({prefs:{owner:'old'}})});
  late.load();
  await late.resolveScope();
  eq(late.readLocal().data.owner,'alice','旧预设缺少时间戳时，不覆盖账号已有设置');
  late.dispose();
  let calls = 0;
  const host = makeHost(ls, async () => ++calls === 1 ? new Response('',{status:500}) : Response.json({handle:'bob'}));
  const s = createKamiLocalStore({host, namespace:'vars'});
  eq(await s.resolveScope(),'bob','暂时失败后重试');
  eq(s.readLocal().data.owner,'bob');
  s.dispose();
}

/* 共享同一份脚本变量的多个模块连续异步保存。 */
{
  let vars = { other:1 }, release, attempts = 0;
  const writes = async next => {
    attempts++;
    if (attempts === 1) await new Promise(resolve=>{release=resolve;});
    if (attempts === 3) throw new Error('模拟写入失败');
    vars=next;
  };
  const make = varKey => createKamiLocalStore({varKey, readVariables:()=>structuredClone(vars), writeVariables:writes});
  const a=make('a'), b=make('b');
  const first=a.save({n:1}), data={n:2}, second=b.save(data);
  data.n=9;
  eq([first.varsOk,first.pending,second.pending,attempts],[false,true,true,1],'等待宿主确认，后续写入排队');
  release();
  await Promise.all([first.done,second.done]);
  eq([vars.other,vars.a.n,vars.b.n,first.varsOk,second.varsOk],[1,1,2,true,true],'串行合并，各自保留保存时的数据');
  const failed=a.save({n:3}), recovery=b.save({n:4});
  eq(await failed.done,false,'拒绝写入不误报成功');
  eq(await recovery.done,true,'失败后仍能继续保存');
  eq([vars.a.n,vars.b.n],[1,4]);
  a.dispose(); b.dispose();
}

/* ⑤ 跨 iframe 单次共享 /api/users/me + 广播 kami-scope-ready */
{
  const ls = makeMemLs();
  let fetchCount = 0;
  const host = makeHost(ls, async (url) => {
    fetchCount++;
    return { ok: true, status: 200, text: async () => JSON.stringify({ handle: 'kami-user' }) };
  });
  let heardScope = '';
  const listener = createKamiLocalStore({
    host,
    localStorage: () => ls,
    namespace: 'update',
    varKey: 'kami-update',
    onScopeChange: (next) => { heardScope = next; }
  });
  const [a, b] = await Promise.all([
    kamiResolveSharedScope(host),
    kamiResolveSharedScope(host)
  ]);
  eq([a, b, fetchCount], ['kami-user', 'kami-user', 1], '并发解析仅发一次 /api/users/me');
  eq(heardScope, 'kami-user', '其他监听者通过 kami-scope-ready 同步作用域');
  eq(kamiSharedScopeState(host).resolved, true);
  eq(await kamiResolveSharedScope(host), 'kami-user', '再次调用直接命中缓存');
  eq(fetchCount, 1);
  listener.dispose();
}

/* ⑥ TauriTavern 场景：/api/users/me 返回 HTML 网页 → 静默回退 local 且不重试 */
{
  const ls = makeMemLs();
  let fetchCount = 0;
  const host = makeHost(ls, async () => {
    fetchCount++;
    return { ok: true, status: 200, text: async () => '<!DOCTYPE html><html><title>TauriTavern</title></html>' };
  });
  eq(await kamiResolveSharedScope(host), 'local', 'HTML 响应回退 local');
  eq(await kamiResolveSharedScope(host), 'local', '永久不可用后不再重试');
  eq(fetchCount, 1, '仅探测一次');
}

/* ⑦ localStorage 拒绝/满额抛异常 → 优雅降级不崩 */
{
  const badLs = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError'); }
  };
  const host = makeHost(badLs);
  let vars = {};
  const st = createKamiLocalStore({ host, localStorage: () => badLs, namespace: 'guard', varKey: 'kami-guard', readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; } });
  const r = st.save({ tool: true });
  eq([r.localOk, r.varsOk], [false, true], 'localStorage 失败时仍成功写入脚本变量');
  eq(st.readLocal(), null, '读取异常安全返回 null');
  st.dispose();
}

/* ⑧ 端到端集成：二次处理（_postproc-service.js）空变量导入新预设后恢复全部插图设置与模板 */
{
  Object.assign(globalThis, postprocPure, { createKamiLlmSettingsController, createKamiLlmBridge, createKamiLocalStore });
  const ls = makeMemLs();
  const host = makeHost(ls);
  let vars = {};
  const pool = createKamiLlmPool({ localStorage: () => ls, onSave: () => {} });
  pool.upsert({ name: '副模型A', source: 'openai', apiurl: 'https://a.example/v1', key: 'sk-pp-secret', model: 'gpt-4o-mini' });
  const pp1 = createKamiPostProcService({
    host, localStorage: () => ls, llmPool: pool,
    readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; },
    createLocalStore: createKamiLocalStore
  });
  pp1.bridge().configure({
    illustration: {
      autoRun: false, stream: false, minChars: 160, writeMode: 'rewrite', maintainWardrobe: false,
      allowModelSize: false,
      promptConfig: { modelAdapter: 'claude', claudePrefill: true, historyCount: 8, historyTrimMode: 'full' }
    }
  });
  pp1.bridge().illustrationLlm.mode('custom');
  pp1.bridge().illustrationLlm.selectConfig('副模型A');
  pp1.bridge().illustrationLlm.prompt('task', 0, 'content', '自定义插图任务要求');
  pp1.bridge().illustrationLlm.saveTemplate('我的模板');
  pp1.shutdown();

  /* 清空脚本变量，模拟导入全新预设 */
  vars = {};
  const pp2 = createKamiPostProcService({
    host, localStorage: () => ls, llmPool: pool,
    readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; },
    createLocalStore: createKamiLocalStore
  });
  const st2 = pp2.getState().illustration;
  eq(pp2.bridge().get().illustration.stream, false, '新预设恢复手动选择的非流式接收');
  eq([st2.autoRun, st2.minChars, st2.writeMode, st2.maintainWardrobe], [false, 160, 'rewrite', false], '新预设恢复二次处理开关与参数');
  eq([st2.promptConfig.modelAdapter, st2.promptConfig.claudePrefill, st2.promptConfig.historyCount, st2.promptConfig.historyTrimMode], ['claude', true, 8, 'full'], '新预设恢复模块化插图提示词配置');
  eq([st2.sumModel.mode, st2.sumModel.current], ['custom', '副模型A'], '新预设恢复插图独立副模型选择');
  eq(st2.prompts.task, '自定义插图任务要求', '新预设恢复自定义插图提示词');
  ok(st2.promptTpls.some(t => t.name === '我的模板'), '新预设恢复插图提示词模板');
  ok(!JSON.stringify(vars).includes('sk-pp-secret'), '脚本变量不含副模型明文密钥');

  /* allowModelSize 与生图服务双向同步 */
  let syncedImgSize = true;
  const ppSync = createKamiPostProcService({
    host: makeHost(makeMemLs()), localStorage: () => makeMemLs(), llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore,
    getImageContext: () => ({ allowModelSize: syncedImgSize, setAllowModelSize: v => { syncedImgSize = v; } })
  });
  ppSync.bridge().configure({ illustration: { allowModelSize: false } });
  eq(syncedImgSize, false, '二次处理关闭 allowModelSize 同步到生图');
  ppSync.syncAllowModelSize(true);
  eq(ppSync.bridge().get().illustration.allowModelSize, true, '生图开启 allowModelSize 同步回二次处理');
  ppSync.shutdown();

  /* 二次处理请求协议：should_silence:true + 占位工具 tool_choice:none + should_stream:true + 无空 required:[] + 传 task:'postproc' + 兼容对象响应 + 遇 405 自动剥离工具重试 */
  const rawCalls = [];
  const rawMetas = [];
  const ppRetry = createKamiPostProcService({
    host: makeHost(makeMemLs()), localStorage: () => makeMemLs(), llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore,
    context: () => ({ chatId: 'c-retry', chat: [{ is_user: false, mes: '她在窗前回头微笑。' }] }),
    raw: async (req, _sel, _guard, meta) => {
      rawCalls.push(req);
      rawMetas.push(meta);
      if (rawCalls.length === 1) { return '[API 错误] Google Gemini endpoint failed with status 405: Method Not Allowed'; }
      return { content: JSON.stringify({ shouldDraw: false, imagetags: [] }) };
    }
  });
  const retryRes = await ppRetry.runForFloor(0, 'manual');
  eq(retryRes.ok, true, '首次返回 405 后自动剥离占位工具重试成功且兼容对象响应');
  eq(rawCalls.length, 2, '共发起 2 次调用（带占位工具 + 干净重试）');
  eq([rawCalls[0].should_silence, rawCalls[0].should_stream, rawCalls[0].tool_choice], [true, true, 'none'], '首次请求静默流式并防反截断');
  eq(rawCalls[0].tools[0].function.parameters.required, undefined, 'kami_postproc_noop 不带空 required:[] 以兼容 DeepSeek');
  eq([rawMetas[0]?.task, rawMetas[1]?.task], ['postproc', 'postproc'], '两次调用均传递 task: postproc 供后台隔离');
  eq([rawCalls[1].should_silence, rawCalls[1].tools, rawCalls[1].tool_choice], [true, undefined, undefined], '重试请求保留静默并剥离占位工具');
  ppRetry.bridge().configure({ illustration: { stream: false } });
  rawCalls.length = 0;
  eq((await ppRetry.runForFloor(0, 'manual')).ok, true, '非流式可独立使用');
  eq(rawCalls.map(r=>r.should_stream), [false, false], '关闭流式后首次和工具兼容重试都不流式');
  ppRetry.bridge().configure({ illustration: { stream: true } });
  await ppRetry.runForFloor(0, 'manual');
  eq(rawCalls.at(-1).should_stream, true, '切回流式从下一次请求生效');
  ppRetry.shutdown();

  /* 默认关闭自动运行二次处理 */
  const ppDefault = createKamiPostProcService({
    host: makeHost(makeMemLs()), localStorage: () => makeMemLs(), llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore
  });
  eq(ppDefault.getState().illustration.autoRun, false, '默认关闭自动运行二次处理');
  eq(ppDefault.bridge().get().illustration.stream, true, '无设置时默认流式');
  ppDefault.shutdown();

  /* 预设按钮区「🖼 插图」自动注册与撤下（排在最右侧 order 90） */
  pp2.setIllustrationLink(true);
  const hubBtn = (host.__hubDefs || []).find(d => d && d.name === '🖼 插图');
  ok(!!hubBtn && hubBtn.order === 90, '开启插图二次处理时在预设按钮区注册「🖼 插图」(order 90)');
  pp2.setIllustrationLink(false);
  ok(!(host.__hubDefs || []).some(d => d && d.name === '🖼 插图'), '关闭插图二次处理时撤下按钮');
  pp2.setIllustrationLink(true);
  pp2.shutdown();
  ok(!(host.__hubDefs || []).some(d => d && d.name === '🖼 插图'), '注销时自动撤下「🖼 插图」按钮');

  /* 旧版未自定义内置提示词在导入新预设时自动被新版默认提示词覆盖，同时保留开关与自定义模型 */
  const lsUpg = makeMemLs();
  const hostUpg = makeHost(lsUpg);
  lsUpg.setItem('kami-store-v1:local:postproc', JSON.stringify({
    _ts: 1000,
    v2: true,
    illustration: {
      enabled: true,
      autoRun: true,
      minChars: 120,
      writeMode: 'rewrite',
      maintainWardrobe: true,
      sumModel: { mode: 'custom', current: '副模型A', tavernPick: '' },
      promptConfig: { modelAdapter: 'gemini', historyCount: 5, wardrobePrompt: '' },
      prompts: { head: [], taskRole: 'system', task: '你是「NovelAI V5 电影感视觉分镜导演」。\n旧版内置测试提示词', tail: [] },
      promptTpls: [{ name: '默认', head: [], taskRole: 'system', task: '你是「NovelAI V5 电影感视觉分镜导演」。\n旧版内置测试提示词', tail: [] }],
      promptTplCurrent: '默认'
    }
  }));
  const ppUpg = createKamiPostProcService({
    host: hostUpg, localStorage: () => lsUpg, llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore
  });
  const ilUpg = ppUpg.getState().illustration;
  eq([ilUpg.enabled, ilUpg.autoRun, ilUpg.minChars, ilUpg.writeMode, ilUpg.sumModel.current, ilUpg.promptConfig.modelAdapter, ilUpg.promptConfig.historyCount], [true, true, 120, 'rewrite', '副模型A', 'gemini', 5], '升级导入后完整保留开关/模型/提示词参数');
  eq(ilUpg.prompts.task, postprocPure.DEFAULT_POSTPROC_TASK, '旧版未自定义默认提示词自动被新版本覆盖');
  eq(ilUpg.promptTpls[0].task, postprocPure.DEFAULT_POSTPROC_TASK, '默认模板同步更新为新版本');
  eq(ilUpg.taskCustom, false, '升级后 taskCustom 仍为 false 以便后续继续跟随新版');
  eq(ppUpg.bridge().get().illustration.defaultWardrobePrompt, postprocPure.DEFAULT_POSTPROC_WARDROBE_PROMPT, 'bridge 暴露 defaultWardrobePrompt');
  ppUpg.shutdown();

  /* rev2/rev3 的旧默认任务提示词升级到 rev4 后被新版替换；自定义提示词与自定义模板原样保留 */
  const lsUpg2 = makeMemLs();
  const oldTask = '你是「NovelAI V5 电影感视觉分镜导演」。\n【一、自适应导演美学与构图】\n旧版 rev2 默认任务';
  lsUpg2.setItem('kami-store-v1:local:postproc', JSON.stringify({
    _ts: 1000, v2: true,
    illustration: {
      enabled: true, autoRun: false, minChars: 100, writeMode: 'solve', maintainWardrobe: true,
      defaultPromptRev: 2, taskCustom: false, wardrobeCustom: false,
      promptConfig: { modelAdapter: 'claude', wardrobePrompt: '' },
      prompts: { head: [], taskRole: 'system', task: oldTask, tail: [] },
      promptTpls: [{ name: '默认', head: [], taskRole: 'system', task: oldTask, tail: [] }, { name: '我的模板', head: [], taskRole: 'system', task: '保留我的自定义任务', tail: [] }],
      promptTplCurrent: '默认'
    }
  }));
  const ppUpg2 = createKamiPostProcService({
    host: makeHost(lsUpg2), localStorage: () => lsUpg2, llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore
  });
  const ilUpg2 = ppUpg2.getState().illustration;
  eq(ilUpg2.defaultPromptRev, 7, 'rev2 状态升级到当前默认提示词版本 7');
  eq(ilUpg2.prompts.task, postprocPure.DEFAULT_POSTPROC_TASK, 'rev2 旧默认任务提示词升级为新版');
  eq(ilUpg2.promptTpls.find(t => t.name === '默认').task, postprocPure.DEFAULT_POSTPROC_TASK, '「默认」模板同步换成新版');
  eq(ilUpg2.promptTpls.find(t => t.name === '我的模板').task, '保留我的自定义任务', '自定义任务模板不被升级覆盖');
  eq(ilUpg2.taskCustom, false, '未自定义的默认任务升级后继续跟随新版');
  ppUpg2.shutdown();

  /* rev3（v0.94-11/v0.94-36）未自定义任务与默认衣柜提示词平滑升级到 rev4 */
  const lsUpg3 = makeMemLs();
  const rev3Task = '你是「NovelAI V5 电影感视觉分镜导演」。\n【一、自适应导演美学与叙事节奏】\nrev3 默认任务';
  lsUpg3.setItem('kami-store-v1:local:postproc', JSON.stringify({
    _ts: 2000, v2: true,
    illustration: {
      enabled: true, autoRun: false, minChars: 100, writeMode: 'solve', maintainWardrobe: true,
      defaultPromptRev: 3, taskCustom: false, wardrobeCustom: false,
      promptConfig: { modelAdapter: 'auto', wardrobePrompt: '' },
      prompts: { head: [], taskRole: 'system', task: rev3Task, tail: [] },
      promptTpls: [{ name: '默认', head: [], taskRole: 'system', task: rev3Task, tail: [] }, { name: '定制', head: [], taskRole: 'system', task: '保留定制模板', tail: [] }],
      promptTplCurrent: '默认'
    }
  }));
  const ppUpg3 = createKamiPostProcService({
    host: makeHost(lsUpg3), localStorage: () => lsUpg3, llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore
  });
  const ilUpg3 = ppUpg3.getState().illustration;
  eq(ilUpg3.defaultPromptRev, 7, 'rev3 状态平滑升级到 rev7');
  eq(ilUpg3.prompts.task, postprocPure.DEFAULT_POSTPROC_TASK, 'rev3 未自定义默认任务同步更新至新版');
  eq(ilUpg3.promptTpls.find(t => t.name === '定制').task, '保留定制模板', 'rev3 升级保留自定义模板');
  ppUpg3.shutdown();

  /* rev4 未自定义默认任务升级到 rev5，自定义模板保留 */
  const lsUpg4 = makeMemLs();
  const rev4Task = '你是「NovelAI V5 电影感视觉分镜导演」。请仅针对 <target_message> 中带 [P1][P2]... 编号的最新正文，规划一组具有电影剪辑质感与画面张力的决定性瞬间插图分镜。';
  lsUpg4.setItem('kami-store-v1:local:postproc', JSON.stringify({
    _ts: 3000, v2: true,
    illustration: {
      enabled: true, autoRun: false, minChars: 100, writeMode: 'solve', maintainWardrobe: true,
      defaultPromptRev: 4, taskCustom: false, wardrobeCustom: false,
      promptConfig: { modelAdapter: 'auto', wardrobePrompt: '旧版未定制衣柜提示词' },
      prompts: { head: [], taskRole: 'system', task: rev4Task, tail: [] },
      promptTpls: [{ name: '默认', head: [], taskRole: 'system', task: rev4Task, tail: [] }, { name: '私人', head: [], taskRole: 'system', task: '保留私人模板', tail: [] }],
      promptTplCurrent: '默认'
    }
  }));
  const ppUpg4 = createKamiPostProcService({
    host: makeHost(lsUpg4), localStorage: () => lsUpg4, llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore
  });
  const ilUpg4 = ppUpg4.getState().illustration;
  eq(ilUpg4.defaultPromptRev, 7, 'rev4 状态平滑升级到 rev7');
  eq(ilUpg4.prompts.task, postprocPure.DEFAULT_POSTPROC_TASK, 'rev4 未自定义默认任务自动升级为轻小说插图新版');
  eq(ilUpg4.promptTpls.find(t => t.name === '私人').task, '保留私人模板', 'rev4 升级保留自定义模板');
  eq(ilUpg4.promptConfig.wardrobePrompt, '', 'rev4 未自定义衣柜提示词重置以跟随 rev5 默认');
  ppUpg4.shutdown();

  /* rev6 未自定义默认任务平滑升级到 rev7（同人优先与多形态分卡），自定义模板保留 */
  const lsUpg6 = makeMemLs();
  const rev6Task = '### 插图分镜规范（NovelAI V5 · 顶层 `shouldDraw` / `imagetags`）\n旧版 rev6 默认任务';
  lsUpg6.setItem('kami-store-v1:local:postproc', JSON.stringify({
    _ts: 4000, v2: true,
    illustration: {
      enabled: true, autoRun: false, minChars: 100, writeMode: 'solve', maintainWardrobe: true,
      defaultPromptRev: 6, taskCustom: false, wardrobeCustom: false,
      promptConfig: { modelAdapter: 'auto', wardrobePrompt: '' },
      prompts: { head: [], taskRole: 'system', task: rev6Task, tail: [] },
      promptTpls: [{ name: '默认', head: [], taskRole: 'system', task: rev6Task, tail: [] }, { name: '专属', head: [], taskRole: 'system', task: '保留专属模板', tail: [] }],
      promptTplCurrent: '默认'
    }
  }));
  const ppUpg6 = createKamiPostProcService({
    host: makeHost(lsUpg6), localStorage: () => lsUpg6, llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore
  });
  const ilUpg6 = ppUpg6.getState().illustration;
  eq(ilUpg6.defaultPromptRev, 7, 'rev6 状态平滑升级到 rev7');
  eq(ilUpg6.prompts.task, postprocPure.DEFAULT_POSTPROC_TASK, 'rev6 未自定义默认任务自动升级到 rev7');
  eq(ilUpg6.promptTpls.find(t => t.name === '专属').task, '保留专属模板', 'rev6 升级保留自定义模板');
  ppUpg6.shutdown();

  /* 主模型 <char_setting> 独立于二次处理开关落库、幂等去重与叙事注入解耦 */
  const submittedOps = [];
  let fakeNarr = {};
  const fakeSolve = {
    ready: () => true,
    connect: async () => true,
    getNarrativeCharacters: () => fakeNarr,
    getVisualCharacters: () => ({ lin_yue: { name: '林月', aliases: [] } }),
    formatNarrativeContext: () => Object.keys(fakeNarr).length ? '<kami_characters>\n- [id: lin_yue] 林月\n</kami_characters>' : '',
    submitOps: async (ops) => {
      submittedOps.push(ops);
      for (const o of ops) {
        for (const [k, v] of Object.entries(o.$set || {})) {
          if (k.startsWith('narrative.characters.')) { fakeNarr[k.slice('narrative.characters.'.length)] = v; }
        }
      }
    },
    status: () => ({ phase: 'ready', ready: true, mode: 'mock', version: '1', error: '', characterCount: Object.keys(fakeNarr).length })
  };
  let charArchiveOn = true;
  const ppMain = createKamiPostProcService({
    host: makeHost(makeMemLs()), localStorage: () => makeMemLs(), llmPool: pool, solve: fakeSolve,
    presetSync: { getImageCountRange: () => null, setImageCountRange: () => false, isText2ImgEnabled: () => false, disableText2Img: () => ({ ok: true }), isCharArchiveEnabled: () => charArchiveOn },
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore,
    context: () => ({ chatId: 'chat-main', chat: [{ is_user: false, mes: '<char_setting>[{"$set":{"narrative.characters.temp_lin":{"name":"林月","role":"侦探"}}}]</char_setting>' }] })
  });
  eq(ppMain.getState().illustration.enabled, false, '二次处理插图处于关闭态');
  const ing1 = await ppMain.ingestMainCharSetting(-1);
  eq([ing1.ok, ing1.opsCount, submittedOps.length], [true, 2, 1], '二次处理关闭时仍独立落库主模型叙事域（含 _sys 单批提交）');
  eq(ing1.touchedIds, ['lin_yue'], '主模型新建自动对齐视觉域已有 id');
  const ing2 = await ppMain.ingestMainCharSetting(-1);
  eq([ing2.ok, ing2.dedup, submittedOps.length], [true, true, 1], '同一楼层同一内容幂等去重');
  ok(ppMain.getNarrativeInjection().includes('<kami_characters>'), '开启角色存档时独立注入 <kami_characters>');
  eq(ppMain.shouldStripHistoryCharSetting(), true, 'SOLVE 有叙事数据时剥离历史 <char_setting>');
  charArchiveOn = false;
  eq(ppMain.getNarrativeInjection(), '', '关闭角色存档且未强制注入时不注入');
  ppMain.shutdown();

  /* availability 字段与同批次合并 + 去重 $unset */
  const batchSan = postprocPure.sanitizeMainNarrativeSolveOps(
    JSON.stringify([
      { $set: { 'narrative.characters.lin_yue': { name: '林月', role: '侦探', availability: 'away' } } },
      { $unset: ['narrative.characters.dup_lin'] }
    ]),
    { existingNarrative: { dup_lin: { name: '林月重复项' } }, existingVisual: {} }
  );
  eq(batchSan.ok, true, '同批次合并 + 去重 $unset 校验通过');
  eq(batchSan.ops[0]?.$set?.['narrative.characters.lin_yue']?.availability, 'away', 'sanitizeMainNarrativeSolveOps 放行 availability 字段');
  eq(batchSan.ops[1]?.$unset, ['narrative.characters.dup_lin'], '同批次去重 $unset 未被丢弃');
  const createThenUnset = postprocPure.sanitizeMainNarrativeSolveOps(
    JSON.stringify([
      { $set: { 'narrative.characters.tmp_a': { name: '临时甲', availability: 'active' } } },
      { $set: { 'narrative.characters.tmp_a.availability': 'deceased' } }
    ]),
    { existingNarrative: {}, existingVisual: {} }
  );
  eq(createThenUnset.ops.length, 2, '同批次先新建后更新叶子字段正常放行');
  ok(formatKamiNarrativeContext({ lin_yue: { name: '林月', tier: '核心', availability: 'away' } }).includes('状态：远离(away)'), 'formatKamiNarrativeContext 输出状态字段');
}

/* ⑨ 端到端集成：网络搜索（_search-service.js）空变量导入新预设后恢复来源/端点/手动模板且镜像无明文密钥 */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  let vars = {};
  const pool = createKamiLlmPool({ localStorage: () => ls, onSave: () => {} });
  const envBase = () => ({
    host, llmPool: pool, pure: searchPure,
    createLocalStore: createKamiLocalStore,
    providers: { list: searchProviders.webSearchProviders, get: searchProviders.webSearchProvider, endpoint: searchProviders.webSearchEndpoint, request: searchProviders.webSearchRequest, rows: searchProviders.webSearchRows },
    context: () => ({ chatId: 'c1', chat: [] }),
    headers: async () => ({}),
    stamp: () => ({ id: 'c1', chat: [], epoch: 0 }),
    validStamp: () => true,
    readVariables: () => ({ ...vars }),
    writeVariables: n => { vars = n; },
    canRun: () => true,
    count: async t => t.length,
    connections: () => [],
    fetchUserHandle: async () => 'local',
    responseText: r => r?.content || '',
    toast() {}, saveNotice() {}, stopRaw() {},
    raw: async () => '', createMessages: async () => {}, writeMessages: async () => {},
    on: () => ({ stop() {} }), events: {}
  });
  const s1 = createKamiSearchService(envBase());
  s1.configure({ mode: 'service', provider: 'searxng', endpoints: { searxng: 'https://searx.example.org', koboldcpp: 'http://127.0.0.1:5001' }, wikiLanguage: 'ja' });
  const manual = s1.manualSettings();
  manual.llm.prompts.task = '自定义手动搜索提示词';
  manual.llm.sumConfigs = [{ name: '泄漏测试', source: 'openai', apiurl: 'https://x', key: 'sk-must-not-leak', model: 'm' }];
  s1.saveManual();
  s1.shutdown();

  const rawMirror = ls.getItem('kami-store-v1:local:search') || '';
  ok(rawMirror.length > 0 && !rawMirror.includes('sk-must-not-leak'), '网络搜索本机镜像不含明文密钥');

  /* 清空脚本变量，模拟导入全新预设 */
  vars = {};
  const s2 = createKamiSearchService(envBase());
  const st2 = s2.bridge().get();
  eq(st2.provider, 'searxng', '新预设恢复搜索来源');
  eq(st2.endpoints.searxng, 'https://searx.example.org', '新预设恢复 SearXNG 端点');
  eq(st2.endpoints.koboldcpp, 'http://127.0.0.1:5001', '新预设恢复 KoboldCPP 端点');
  eq(st2.wikiLanguage, 'ja', '新预设恢复 Wiki 语言');
  eq(s2.manualSettings().llm.prompts.task, '自定义手动搜索提示词', '新预设恢复手动搜索提示词');
  s2.shutdown();
}

/* ⑩ 回归：Bug #1 每次重生成分配全局唯一 imagetags.id + 空 oldItems 也无条件调用 clearFloorSlots */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  const pool = createKamiLlmPool({ localStorage: () => ls, onSave: () => {} });
  const clearedCalls = [];
  const submitArgs = [];
  const floorData = {};
  const fakeSolve = {
    ready: () => true,
    connect: async () => true,
    getNarrativeCharacters: () => ({}),
    getVisualCharacters: () => ({}),
    getVisualOutfits: () => ({}),
    getAllCharacters: () => [],
    getFloorImagetags: (fk) => Array.isArray(floorData[fk]) ? floorData[fk] : [],
    formatNarrativeContext: () => '',
    submitOps: async (...args) => {
      submitArgs.push(args);
      const ops = Array.isArray(args[0]) ? args[0] : [args[0]];
      for (const o of ops) {
        if (o && o.$unset) {
          for (const p of o.$unset) {
            if (p.startsWith('imagetags.')) { delete floorData[p.slice('imagetags.'.length)]; }
          }
        }
        if (o && o.$set) {
          for (const [k, v] of Object.entries(o.$set)) {
            if (k.startsWith('imagetags.')) {
              floorData[k.slice('imagetags.'.length)] = Array.isArray(v?.items) ? v.items : [];
            }
          }
        }
      }
    },
    status: () => ({ phase: 'ready', ready: true, dirty: false, mode: 'mock', version: '1', error: '', characterCount: 0 })
  };
  const chat = [
    { is_user: false, mes: '第一楼剧情正文。', swipe_id: 0 },
    { is_user: true, mes: '用户回复。' },
    { is_user: false, mes: '最新楼剧情正文。', swipe_id: 0 }
  ];
  const ppBug1 = createKamiPostProcService({
    host, localStorage: () => ls, llmPool: pool, solve: fakeSolve,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore,
    context: () => ({ chatId: 'c-bug1', chat }),
    clearFloorSlots: async (mesIdx, fk, source, oldItems) => { clearedCalls.push({ mesIdx, fk, source, len: oldItems.length }); },
    raw: async () => ({ content: JSON.stringify({ shouldDraw: true, imagetags: [{ id: 'img1', title: '画面', scene: 'room', negative: '', characters: [] }] }) })
  });
  const r1 = await ppBug1.runForFloor(2, 'manual');
  eq(r1.ok, true, '第一次手动插图成功');
  eq(clearedCalls.length, 1, '即使 oldItems 为空，手动插图仍调用 clearFloorSlots');
  const firstId = floorData.f2_s0[0].id;
  ok(firstId && firstId.startsWith('img1_') && firstId !== 'img1', '插图 id 携带每轮唯一后缀：' + firstId);

  const r2 = await ppBug1.runForFloor(2, 'manual');
  eq(r2.ok, true, '第二次手动重生成成功');
  eq(clearedCalls.length, 2, '重生成再次调用 clearFloorSlots');
  const secondId = floorData.f2_s0[0].id;
  ok(secondId && secondId !== firstId, '连续两次手动重生成产生互不碰撞的 id');

  /* ⑪ 回归：Bug #2 过去楼层插图不向 submitOps 传楼层 index，且 SOLVE 脏态时 fail-fast 不调 LLM 也不静默改原文 */
  const pastRes = await ppBug1.runForFloor(0, 'manual');
  eq(pastRes.ok, true, '历史楼层手动插图成功');
  eq(submitArgs.every(a => a.length === 1), true, '所有 solve.submitOps 调用均不传递 targetIndex');
  ok((floorData.f0_s0 || []).length === 1, '历史楼层 imagetags 写入并可回读');

  let llmHit = 0;
  let rewriteHit = 0;
  const dirtySolve = {
    ...fakeSolve,
    ready: () => false,
    connect: async () => false,
    status: () => ({ phase: 'ready', ready: false, dirty: true, mode: 'mock', version: '1', error: 'HISTORY_BRANCH_CONFLICT', characterCount: 0 })
  };
  const ppDirty = createKamiPostProcService({
    host: makeHost(makeMemLs()), localStorage: () => makeMemLs(), llmPool: pool, solve: dirtySolve,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore,
    context: () => ({ chatId: 'c-dirty', chat }),
    writeMessages: async () => { rewriteHit++; },
    raw: async () => { llmHit++; return { content: JSON.stringify({ shouldDraw: true, imagetags: [{ id: 'img1', scene: 'x' }] }) }; }
  });
  const dirtyRes = await ppDirty.runForFloor(0, 'manual');
  eq([dirtyRes.ok, llmHit, rewriteHit], [false, 0, 0], 'SOLVE 脏态时立即报错，不浪费 LLM 调用也不静默改原文');
  ok(dirtyRes.error.includes('SOLVE') && dirtyRes.error.includes('HISTORY_BRANCH_CONFLICT'), '报错信息明确提示 SOLVE 分叉原因');
  ppBug1.shutdown();
  ppDirty.shutdown();
}

/* ⑫ 回归：SOLVE 世界暗线时钟（narrative.threads）schema、算子白名单校验、注入与 threadsApi */
{
  const fakeNode = (extra) => Object.assign({
    optional() { return this; }, nullable() { return this; },
    int() { return this; }, min() { return this; }, max() { return this; },
    default(v) { this._def = v; return this; }, passthrough() { return this; }
  }, extra || {});
  const fakeZ = {
    object: (shape) => fakeNode({ _shape: shape }),
    string: () => fakeNode(), number: () => fakeNode(), boolean: () => fakeNode(),
    array: () => fakeNode(), record: () => fakeNode(), enum: () => fakeNode(),
    union: () => fakeNode(), any: () => fakeNode()
  };
  const def = buildKamiSolveDefinition(fakeZ);
  ok(def.initialData.narrative && def.initialData.narrative.threads && typeof def.initialData.narrative.threads === 'object', 'SOLVE initialData 含 narrative.threads');
  eq(def.initialData.meta?.schemaVersion, 3, 'SOLVE initialData 含 meta.schemaVersion === 3');
  ok(Array.isArray(def.internal) && def.internal.includes('meta'), 'SOLVE internal 包含 meta（主模型不可见）');

  const rawMsg = '正文。<world_threads>[{"$set":{"narrative.threads.audit":{"title":"旧校舍追查","actor":"风纪部","progress":3,"maxSteps":4,"stage":"逼近","trigger":"封锁活动室","visibility":"hidden"},"visual.characters.hack":{"name":"越界"}}},{"$inc":{"narrative.threads.audit.progress":5}},{"$set":{"narrative.threads.done_t":{"title":"已完结","status":"resolved","progress":2,"maxSteps":2}}}]</world_threads>';
  const blk = postprocPure.extractWorldThreadsBlock(rawMsg);
  ok(blk.startsWith('[') && blk.endsWith(']'), 'extractWorldThreadsBlock 提取最后一块 JSON');
  const san = postprocPure.sanitizeMainWorldThreadOps(blk, { existingThreads: {} });
  eq(san.ok, true, '暗线算子校验通过');
  ok(san.warnings.some(w => w.includes('visual.characters.hack')), '严格拦截越界路径 visual.*');
  const incOp = san.ops.find(o => o.$set && o.$set['narrative.threads.audit.progress'] !== undefined);
  eq(incOp?.$set['narrative.threads.audit.progress'], 4, '$inc 进度严格钳制在 maxSteps(4)');

  const fmt = formatKamiThreadsContext({
    audit: { title: '旧校舍追查', actor: '风纪部', status: 'active', progress: 4, maxSteps: 4, stage: '逼近', trigger: '封锁活动室', visibility: 'hidden' },
    done_t: { title: '已完结', status: 'resolved', progress: 2, maxSteps: 2 }
  });
  ok(fmt.includes('<kami_world_threads>') && fmt.includes('旧校舍追查') && fmt.includes('已满格') && fmt.includes('防全知'), 'formatKamiThreadsContext 输出满格提示与防全知说明');
  ok(!fmt.includes('已完结'), 'formatKamiThreadsContext 跳过已结案条目');

  let threadStore = {};
  let threadOn = true;
  const fakeSolveT = {
    ready: () => true,
    connect: async () => true,
    getNarrativeCharacters: () => ({}),
    getVisualCharacters: () => ({}),
    getVisualOutfits: () => ({}),
    getAllCharacters: () => [],
    getNarrativeThreads: () => threadStore,
    formatNarrativeContext: () => '',
    formatThreadsContext: () => formatKamiThreadsContext(threadStore),
    upsertThread: async (id, data) => { threadStore[id] = { ...(threadStore[id] || {}), ...data }; return id; },
    stepThread: async (id, delta) => { const t = threadStore[id]; if (t) t.progress = Math.max(0, Math.min(t.maxSteps, t.progress + delta)); },
    removeThread: async (id) => { delete threadStore[id]; },
    submitOps: async (ops) => {
      for (const o of ops) {
        if (o.$unset) { for (const p of o.$unset) { if (p.startsWith('narrative.threads.')) delete threadStore[p.slice(18)]; } }
        if (o.$set) {
          for (const [k, v] of Object.entries(o.$set)) {
            if (!k.startsWith('narrative.threads.')) continue;
            const rest = k.slice(18);
            const dot = rest.indexOf('.');
            if (dot < 0) threadStore[rest] = { ...(threadStore[rest] || {}), ...v };
            else {
              const tid = rest.slice(0, dot), fld = rest.slice(dot + 1);
              threadStore[tid] = { ...(threadStore[tid] || {}), [fld]: v };
            }
          }
        }
      }
    },
    status: () => ({ phase: 'ready', ready: true, dirty: false, mode: 'mock', version: '1', error: '', characterCount: 0 })
  };
  const lsT = makeMemLs();
  const ctxT = { chatId: 'c-th', chat: [{ is_user: false, mes: rawMsg, swipe_id: 0 }] };
  const ppT = createKamiPostProcService({
    host: makeHost(lsT), localStorage: () => lsT,
    llmPool: createKamiLlmPool({ localStorage: () => lsT, onSave: () => {} }),
    solve: fakeSolveT,
    presetSync: { getImageCountRange: () => null, setImageCountRange: () => false, isText2ImgEnabled: () => false, disableText2Img: () => ({ ok: true }), isCharArchiveEnabled: () => true, isWorldThreadsEnabled: () => threadOn },
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore,
    context: () => ctxT
  });
  const tIng = await ppT.ingestMainWorldThreads(-1);
  eq([tIng.ok, tIng.touchedIds.includes('audit')], [true, true], 'ingestMainWorldThreads 落库成功');
  ok(ppT.getThreadsInjection().includes('<kami_world_threads>'), 'getThreadsInjection 返回注入块');
  const submitT = fakeSolveT.submitOps;
  ctxT.chat[0].mes = '<world_threads>{"$set":{"narrative.threads.retry.title":"再试"}}</world_threads>';
  fakeSolveT.submitOps = async () => {};
  const rejected = await ppT.ingestMainWorldThreads(0);
  ok(!rejected.ok && rejected.error.includes('retry'), '内核返回成功但未写入时能识别失败');
  fakeSolveT.submitOps = submitT;
  ok((await ppT.ingestMainWorldThreads(0)).ok && threadStore.retry?.title === '再试', '未写入的操作允许重试');
  ctxT.chat[0].mes = '<world_threads>{"$inc":{"narrative.threads.retry.progress":1}}</world_threads>';
  let connected = false;
  fakeSolveT.ready = () => connected;
  fakeSolveT.connect = async () => { connected = true; ctxT.chatId = 'other'; };
  ok((await ppT.ingestMainWorldThreads(0)).skipped && !threadStore.retry.progress, '等待期间切换聊天不可串写');
  ctxT.chatId = 'c-th';
  connected = false;
  fakeSolveT.connect = async () => { await Promise.resolve(); connected = true; };
  await Promise.all([ppT.ingestMainWorldThreads(0), ppT.ingestMainWorldThreads(-1)]);
  eq(threadStore.retry.progress, 1, '两个事件同时等内核就绪，完成后只推进一次');
  const api = ppT.threadsApi();
  let notified = 0;
  const off = api.subscribe(() => { notified++; });
  await api.upsert('manual_t', { title: '手动暗线', actor: '酒保', status: 'active', progress: 1, maxSteps: 3, visibility: 'known' });
  await api.step('manual_t', 1);
  eq(api.list().find(x => x.id === 'manual_t')?.progress, 2, 'threadsApi.step 正常推进进度');
  ok(notified >= 2, 'threadsApi 变更触发订阅通知');
  await api.remove('manual_t');
  eq(api.list().some(x => x.id === 'manual_t'), false, 'threadsApi.remove 移除暗线');
  threadOn = false;
  eq(ppT.getThreadsInjection(), '', '关闭暗线时钟条目时不注入');
  off();
  ppT.shutdown();
}

/* ── SOLVE bridge session 错误透传与真实 kernel 历史迁移回归 ── */
{
  const fakeNode = (extra) => Object.assign({
    optional() { return this; }, nullable() { return this; },
    int() { return this; }, min() { return this; }, max() { return this; },
    default(v) { this._def = v; return this; }, passthrough() { return this; }
  }, extra || {});
  const fakeZ = {
    object: (shape) => fakeNode({ _shape: shape }),
    string: () => fakeNode(), number: () => fakeNode(), boolean: () => fakeNode(),
    array: () => fakeNode(), record: () => fakeNode(), enum: () => fakeNode(),
    union: () => fakeNode(), any: () => fakeNode()
  };
  let sessListener = null;
  let mockSessStatus = { phase: 'loading', reason: '加载中', chatId: 'c1' };
  const fakeHostErr = {
    __SOLVE_KERNEL__: {
      abiVersion: 1,
      version: '1.0.0-mock',
      isNative: true,
      engine: { z: fakeZ },
      openNamespace: () => ({
        controller: undefined,
        sessions: {
          register: async () => {},
          settled: async () => {},
          subscribe: (fn) => { sessListener = fn; return () => { sessListener = null; }; },
          getStatus: () => mockSessStatus
        },
        dispose: async () => {}
      })
    }
  };
  const errBridge = createKamiSolveBridge({ host: fakeHostErr });
  let notifyCount = 0;
  const offSub = errBridge.subscribe(() => { notifyCount++; });
  await errBridge.connect();
  const prevNotifies = notifyCount;
  mockSessStatus = { phase: 'error', reason: '测试迁移失败', chatId: 'c1' };
  sessListener();
  const stErr = errBridge.status();
  eq(errBridge.ready(), false, 'controller 为空时 bridge.ready() 为 false');
  eq(stErr.sessionPhase, 'error', 'status().sessionPhase 透传 error');
  eq(stErr.error, '测试迁移失败', 'status().error 透传 session reason');
  ok(notifyCount > prevNotifies, 'session 状态变化（controller 仍为空）触发 subscribe 回调');
  offSub();
  await errBridge.dispose();

  // 同聊天的重复请求共享一次读取，等待期间如发生切换、生成或有未保存数据，绝不能覆盖。
  {
    const ctx={chatId:'c1'};
    let current={ready:false,chatId:'c1',boundChatId:'c1',reason:'选中历史尚未对齐，请重放后续楼层'};
    let reads=0,settle=async()=>{};
    const controller={getStatus:()=>current,getState:()=>({data:{}}),refresh:async()=>{
      reads++;
      if(reads===1)throw Error('临时读取失败');
      current={...current,ready:true,reason:''};
    }};
    const sessions={register:async()=>{},settled:()=>settle(),subscribe:()=>()=>{},getStatus:()=>({phase:'ready',chatId:ctx.chatId})};
    const host={SillyTavern:{getContext:()=>ctx},__SOLVE_KERNEL__:{...fakeHostErr.__SOLVE_KERNEL__,
      openNamespace:()=>({controller,sessions,dispose:async()=>{}})}};
    const bridge=createKamiSolveBridge({host});
    await bridge.connect();
    const initial=current;
    for(const change of [{busy:true},{generating:true},{operatorBusy:true},{pendingCount:1},{pendingImportError:'待恢复'},
      {boundChatId:'c2'},{reason:'当前选中的回复版本与后续楼层不属于同一历史，请从变更处重放'}]){
      current={...initial,...change};
      eq(bridge.status().canRefreshHistory,false,'不可安全刷新时不自动尝试');
      eq(await bridge.refreshHistory('c1'),false,'不能绕过保护直接恢复');
    }
    current=initial;
    settle=async()=>{ctx.chatId='c2';};
    eq(await bridge.refreshHistory('c1'),false,'等待内核期间换聊天，立即终止');
    eq(reads,0,'受保护状态没有执行任何重读');
    ctx.chatId='c1';settle=async()=>{};
    const first=bridge.refreshHistory('c1');
    ok(first===bridge.refreshHistory('c1'),'并发读取共用同一个恢复任务');
    await assert.rejects(first,/临时读取失败/);
    ok(await bridge.refreshHistory('c1') && bridge.ready(),'自动恢复失败后可手动再试');
    eq(reads,2,'失败一次，重试一次');
    await bridge.dispose();
  }

  const kernelPath = process.env.SOLVE_KERNEL_PATH || '../面向LLM的酒馆变量框架/dist/kernel.min.js';
  if (process.env.SOLVE_KERNEL_PATH) assert.ok(fs.existsSync(kernelPath), '指定的 SOLVE 内核不存在');
  if (fs.existsSync(kernelPath)) {
    const kernelCode = fs.readFileSync(kernelPath, 'utf8');
    const modUrl = 'data:text/javascript;base64,' + Buffer.from(kernelCode, 'utf8').toString('base64');
    const { installKernel } = await import(modUrl);

    const makeRealHost = (chatId) => {
      const listeners = new Map();
      let savedFile = null;
      const ctx = {
        chatId,
        characterId: '0',
        groupId: null,
        characters: { '0': { avatar: 'seraphina.png', name: 'Seraphina' } },
        chat: [
          { is_user: false, is_system: false, mes: 'Greeting message', swipe_id: 0, swipes: ['Greeting message'], swipe_info: [{}], extra: {}, variables: [{}] },
          { is_user: true, is_system: false, mes: 'Hi', extra: {} },
          { is_user: false, is_system: false, mes: 'Second reply', swipe_id: 0, swipes: ['Second reply'], swipe_info: [{}], extra: {}, variables: [{}] }
        ],
        chatMetadata: {},
        eventTypes: {
          CHAT_CHANGED: 'CHAT_CHANGED', MESSAGE_SWIPE_DELETED: 'MESSAGE_SWIPE_DELETED',
          MESSAGE_RECEIVED: 'MESSAGE_RECEIVED', MESSAGE_EDITED: 'MESSAGE_EDITED',
          MESSAGE_SWIPED: 'MESSAGE_SWIPED', MESSAGE_DELETED: 'MESSAGE_DELETED',
          GENERATION_STARTED: 'GENERATION_STARTED', GENERATION_STOPPED: 'GENERATION_STOPPED',
          GENERATION_ENDED: 'GENERATION_ENDED'
        },
        eventSource: {
          on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); },
          makeLast(ev, fn) { this.on(ev, fn); },
          removeListener(ev, fn) { listeners.get(ev)?.delete(fn); },
          emit(ev, ...args) { for (const fn of (listeners.get(ev) || [])) fn(...args); }
        },
        getRequestHeaders() { return { 'Content-Type': 'application/json' }; },
        saveChat: async () => { savedFile = [{ chat_metadata: structuredClone(ctx.chatMetadata) }, ...structuredClone(ctx.chat)]; },
        saveMetadata: async () => { if (savedFile && savedFile[0]) { savedFile[0].chat_metadata = structuredClone(ctx.chatMetadata); } }
      };
      const host = {
        location: { origin: 'http://localhost:8000', href: 'http://localhost:8000/' },
        SillyTavern: { getContext: () => ctx },
        crypto: globalThis.crypto,
        structuredClone: globalThis.structuredClone,
        fetch: async (url, init) => {
          const u = String(typeof url === 'string' ? url : url.url);
          if (u.includes('/version')) return new Response(JSON.stringify({ pkgVersion: '1.19.0' }), { status: 200 });
          if (u.includes('/api/chats/get')) {
            if (!savedFile) return new Response(JSON.stringify([{ chat_metadata: ctx.chatMetadata }, ...ctx.chat]), { status: 200 });
            return new Response(JSON.stringify(savedFile), { status: 200 });
          }
          if (u.includes('/api/chats/save')) {
            const body = JSON.parse(init.body);
            savedFile = structuredClone(body.chat);
            if (savedFile[0]?.chat_metadata) ctx.chatMetadata = structuredClone(savedFile[0].chat_metadata);
            for (let i = 1; i < savedFile.length; i++) {
              if (ctx.chat[i - 1]) ctx.chat[i - 1] = structuredClone(savedFile[i]);
            }
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          return new Response('{}', { status: 200 });
        }
      };
      return { host, ctx };
    };

    {
      const {host,ctx}=makeRealHost('world-realign');
      installKernel({scope:host});
      const bridge=createKamiSolveBridge({host});
      await bridge.connect();
      const bundle=['_narrative-schema','_postproc-pure','_world','_postproc-service'].map(f=>
        fs.readFileSync(new URL('../../src/scripts/'+f+'.js',import.meta.url),'utf8').replace(/^export /gm,'')).join('\n');
      const service=new Function(bundle+';return createKamiPostProcService;')()({host,context:()=>ctx,solve:bridge,llmPool:{}});
      const api=service.threadsApi();
      await api.saveCharacter('lin',{name:'林月',role:'旅人'});
      ctx.chat.push({is_user:true,mes:'Next',extra:{}},
        {is_user:false,mes:'A',swipe_id:0,swipes:['A'],swipe_info:[{}],extra:{},variables:[{}]});
      await ctx.saveChat();
      await api.saveCharacter('lin',{role:'侦探'});
      const a=ctx.chat[4];
      a.swipes.push('B');a.swipe_info.push({extra:{}});a.variables.push({});
      a.swipe_id=1;a.mes='B';a.extra={};
      ctx.eventSource.emit('MESSAGE_SWIPED',4);
      for(let i=0;i<100&&!bridge.ready();i++)await new Promise(r=>setTimeout(r,10));
      await api.saveCharacter('lin',{role:'医生'});
      const role=()=>api.snapshot().characters.find(c=>c.id==='lin')?.role;
      eq(role(),'医生','候选 B 状态已写入');
      // 模拟宿主已保存 A，但切换事件没有交给内核，世界按钮此时恰好打开。
      const b=ctx.chat[4];
      b.swipe_id=0;b.mes='A';b.extra=structuredClone(b.swipe_info[0].extra);await ctx.saveChat();
      const recoverSelection=async()=>{
        const initial=api.snapshot();
        if(initial.ready)return true;
        if(initial.canRefreshHistory){
          assert.match(initial.error,/选中历史尚未对齐/);
          return api.retryRead(ctx.chatId);
        }
        // 新内核在查询状态时自行恢复。不能依赖打开世界面板或再点一次重试。
        eq(initial.error,'','自动恢复期间不显示错误');
        for(let i=0;i<100&&!bridge.ready();i++)await new Promise(r=>setTimeout(r,10));
        return api.snapshot().ready;
      };
      const selection=()=>ctx.chat.map(m=>[m.mes,m.swipe_id,m.swipe_info?.map(s=>s.extra?.kami?.headId)]);
      const before=selection();
      ok(await recoverSelection(),'真实内核不退出聊天即可恢复');
      eq(role(),'侦探','读取 A 的人物档案，不继续显示 B');
      eq(selection(),before,'重读保留楼层内容、选中版本和所有候选的存档编号');
      eq(ctx.chat[4].extra.kami.headId,before.at(-1)[2][0],'楼层当前指针与所选候选一致');
      ctx.chat.pop();await ctx.saveChat();
      ok(await recoverSelection(),'未收到末楼删除事件也能重新读取');
      eq(role(),'旅人','删除末楼后恢复上个楼层的人物档案');
      service.shutdown();await bridge.dispose();
    }
    {
      const { host, ctx } = makeRealHost('world-archive');
      installKernel({ scope: host });
      const bridge = createKamiSolveBridge({ host });
      ok(await bridge.connect() && bridge.ready(), '世界档案连接真实内核');
      const bundle = ['_narrative-schema','_postproc-pure','_world','_postproc-service'].map(f=>
        fs.readFileSync(new URL('../../src/scripts/'+f+'.js',import.meta.url),'utf8').replace(/^export /gm,'')).join('\n');
      const createWorldService = new Function(bundle+';return createKamiPostProcService;')();
      const pp = createWorldService({host,context:()=>ctx,solve:bridge,llmPool:{},presetSync:{worldPace:()=>1.5}});
      const api = pp.threadsApi();
      ok(pp.worldDispatch(1,'regenerate').includes('narrative.boredom'), '动态派发');
      ctx.chat[2].mes = ctx.chat[2].swipes[0] = '<world_threads>[{"$inc":{"narrative.boredom":10}}]</world_threads>';
      const result = await pp.ingestMainWorldThreads(2);
      ok(result.ok, '无聊值写入成功 '+JSON.stringify(result));
      await pp.ingestMainWorldThreads(2);
      eq(bridge.getWorldState().boredom,15,'真实内核同候选计分一次，应用推进系数');
      await api.saveCharacter('me',{name:'玩家',tier:'玩家角色'});
      await api.saveCharacter('lin',{name:'林月',tier:'核心',present:false,relations:{me:{role:'朋友',attitude:'信任',bond:'',intimacy:''}},
        knowledge:{k1:{content:'陈风失踪',source:'苏雨转述',type:'听闻'}},secrets:{s1:{content:'隐藏身份',exposed:false,knownBy:[]}}});
      eq(api.snapshot().characters.find(c=>c.id==='lin').knowledge.k1.type,'听闻','实际回读保留认知来源层次');
      ok(!bridge.getNarrativeCharacters().me.relations?.lin,'单向关系不自动反写');
      await api.saveCharacter('lin',{relations:{}});
      eq(bridge.getNarrativeCharacters().lin.relations,{},'清空原有关联');
      pp.shutdown(); await bridge.dispose();
      delete host.__SOLVE_KERNEL__;
      installKernel({scope:host});
      const reopened = createKamiSolveBridge({host});
      ok(await reopened.connect() && reopened.ready(),'世界档案重新加载');
      eq(reopened.getWorldState().boredom,15,'重新打开后无聊值仍在');
      eq(reopened.getNarrativeCharacters().lin.secrets.s1.content,'隐藏身份','独立秘密持久化');
      await reopened.dispose();
    }
    {
      const { host, ctx } = makeRealHost('live-threads');
      installKernel({ scope: host });
      const bridge = createKamiSolveBridge({ host });
      ok(await bridge.connect() && bridge.ready(), '真实内核连接成功');
      const ls = makeMemLs();
      const pp = createKamiPostProcService({
        host, context: () => ctx, solve: bridge, localStorage: () => ls,
        llmPool: createKamiLlmPool({ localStorage: () => ls, onSave: () => {} }),
        createLocalStore: createKamiLocalStore
      });
      const raw = '<char_setting>{"$set":{"narrative.characters.lin.name":"林月"}}</char_setting>'
        + '<think><world_threads>{"$set":{"narrative.threads.draft":{"title":"草稿"}}}</world_threads></think>'
        + '<WORLD_THREADS >{"$set":{"narrative.threads.audit.title":"追查","narrative.threads.audit.progress":"1"}}</WORLD_THREADS>'
        + '<world_threads>无</world_threads>'
        + '<world_threads>[{"$inc":{"/narrative/threads/audit/progress":"+1"}},{"$set":{"narrative":{"threads":{"plan":{"title":"计划"}},"characters":{"bad":{}}}}}]</world_threads>'
        + "<world_threads>{'$set':{'narrative.threads.plan.stage':'核对'}}</world_threads>";
      ctx.chat[2].mes = ctx.chat[2].swipes[0] = raw;
      const [character, result] = await Promise.all([pp.ingestMainCharSetting(2), pp.ingestMainWorldThreads(2), pp.ingestMainWorldThreads(-1)]);
      ok(character.ok && bridge.getNarrativeCharacters().lin?.name === '林月', '同楼角色与暗线并发提交，分字段建档成功');
      ok(result.ok, '真实内核入库成功 ' + JSON.stringify(result));
      eq(Object.keys(bridge.getNarrativeThreads()).sort(), ['audit', 'plan'], '合并有效块，忽略草稿和无效块');
      eq(Object.keys(bridge.getNarrativeCharacters()), ['lin'], '暗线嵌套写入不可越界');
      ok(pp.getThreadsInjection().includes('进度：2/4'), '重复通知只推进一次，默认值正常注入');
      pp.shutdown();
      await bridge.dispose();
      delete host.__SOLVE_KERNEL__;
      installKernel({ scope: host });
      const reopened = createKamiSolveBridge({ host });
      ok(await reopened.connect() && reopened.ready(), '重开聊天就绪');
      eq(reopened.getNarrativeCharacters().lin?.name, '林月', '重开保留同楼角色');
      eq(reopened.getNarrativeThreads().audit?.progress, 2, '重开保留暗线进度');
      eq(reopened.getNarrativeThreads().plan?.title, '计划', '重开保留第二条暗线');
      eq(reopened.getNarrativeThreads().plan?.stage, '核对', '内核修复单引号后仍经过白名单并保留');
      await reopened.dispose();
    }

    const extractDefFn = (file) => {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const find = (obj) => {
        if (!obj) return null;
        if (typeof obj === 'string') {
          const i = obj.indexOf('function buildKamiSolveDefinition(z)');
          if (i >= 0) {
            const j = obj.indexOf('function formatKamiNarrativeContext', i);
            return obj.slice(i, j).trim();
          }
          return null;
        }
        if (Array.isArray(obj)) { for (const x of obj) { const r = find(x); if (r) return r; } return null; }
        if (typeof obj === 'object') { for (const v of Object.values(obj)) { const r = find(v); if (r) return r; } }
        return null;
      };
      const src = find(data);
      assert.ok(src, 'dist 中提取 buildKamiSolveDefinition 失败：' + file);
      return new Function('z', src + '\nreturn buildKamiSolveDefinition(z);');
    };

    const eraConfigs = [
      {
        label: 'v0.94-1',
        file: 'dist/kami-v0.94-1-20261220-frontend-rewrite.json',
        ops: [
          { $set: { 'narrative.characters.rin': { name: '白石凛', role: '女主' }, 'visual.characters.rin': { name: '白石凛', base: '1girl' } } },
          { $set: { 'imagetags.floor_2': { items: [{ id: 'img1', prompt: '1girl' }] } } }
        ],
        expectOutfit: false,
        expectThread: false
      },
      {
        label: 'v0.94-6',
        file: 'dist/kami-v0.94-6-20261220-frontend-rewrite.json',
        ops: [
          { $set: { 'narrative.characters.rin': { name: '白石凛', role: '女主' }, 'visual.characters.rin': { name: '白石凛', kind: 'oc', activeOutfitId: 'sailor' }, 'visual.outfits.sailor': { id: 'sailor', name: '水手服', parts: { top: ['serafuku'] } } } },
          { $set: { 'imagetags.floor_2': { items: [{ id: 'img1', prompt: '1girl' }] } } }
        ],
        expectOutfit: true,
        expectThread: false
      },
      {
        label: 'v0.94-17',
        file: 'dist/kami-v0.94-17-20261220-frontend-rewrite.json',
        ops: [
          { $set: { 'narrative.characters.rin': { name: '白石凛', role: '女主' }, 'visual.characters.rin': { name: '白石凛', folder: '主角团', kind: 'oc', activeOutfitId: 'sailor' }, 'visual.outfits.sailor': { id: 'sailor', name: '水手服', folder: '校服' }, 'visual.folders.characters': ['主角团'] } },
          { $set: { 'imagetags.floor_2': { items: [{ id: 'img1', prompt: '1girl' }] } } }
        ],
        expectOutfit: true,
        expectThread: false
      },
      {
        label: 'v0.94-18',
        file: 'dist/kami-v0.94-18-20261220-frontend-rewrite.json',
        ops: [
          { $set: { 'narrative.characters.rin': { name: '白石凛', role: '女主' }, 'narrative.threads.th1': { title: '失窃案', actor: '风纪部', progress: 2, maxSteps: 4 }, 'visual.characters.rin': { name: '白石凛', folder: '主角团', kind: 'oc', activeOutfitId: 'sailor' }, 'visual.outfits.sailor': { id: 'sailor', name: '水手服', folder: '校服' } } },
          { $set: { 'imagetags.floor_2': { items: [{ id: 'img1', prompt: '1girl' }] } } }
        ],
        expectOutfit: true,
        expectThread: true,
        multiSwipe: true
      },
      {
        label: 'v0.94-19',
        file: 'dist/kami-v0.94-19-20261220-frontend-rewrite.json',
        ops: [
          { $set: { 'narrative.characters.rin': { name: '白石凛', role: '女主', status: '在教室' }, 'narrative.threads.th1': { title: '失窃案', actor: '风纪部', progress: 2, maxSteps: 4 }, 'visual.characters.rin': { name: '白石凛', folder: '主角团', kind: 'oc', activeOutfitId: 'sailor' }, 'visual.outfits.sailor': { id: 'sailor', name: '水手服', folder: '校服' } } },
          { $set: { 'imagetags.floor_2': { items: [{ id: 'img1', prompt: '1girl' }] } } }
        ],
        expectOutfit: true,
        expectThread: true
      }
    ];

    for (const era of eraConfigs) {
      if (!fs.existsSync(era.file)) { continue; }
      const fromDef = extractDefFn(era.file);
      const { host, ctx } = makeRealHost('mig-' + era.label);
      const k1 = installKernel({ scope: host });
      const l1 = k1.openNamespace('kami', { kind: 'external', scope: 'all-chats', macroPrefix: false, blockTags: false, waitBeforeRequest: false, toastWarnings: false, enableGate: false, enableStatusBar: false, enableLauncher: false, cache: false });
      await l1.sessions.register(fromDef(k1.engine.z), { attach: {} });
      await l1.sessions.settled();
      for (const op of era.ops) { await l1.controller.submit(op); }
      if (era.multiSwipe) {
        ctx.chat.push(
          { is_user: true, is_system: false, mes: 'Next turn', extra: {} },
          { is_user: false, is_system: false, mes: 'Reply A', swipe_id: 0, swipes: ['Reply A'], swipe_info: [{}], extra: {}, variables: [{}] }
        );
        await l1.controller.submit({ $set: { 'narrative.characters.rin.role': '女主1' } });
        ctx.chat[4].swipes.push('Reply B');
        ctx.chat[4].swipe_info.push({ extra: {} });
        ctx.chat[4].variables.push({});
        ctx.chat[4].swipe_id = 1;
        ctx.chat[4].mes = 'Reply B';
        ctx.chat[4].extra = {};
        ctx.eventSource.emit('MESSAGE_SWIPED', 4);
        await new Promise(r => setTimeout(r, 40));
        await l1.controller.submit({ $set: { 'narrative.characters.rin.role': '女主2' } });
      }
      await l1.dispose();
      delete host.__SOLVE_KERNEL__;

      // Reload through REAL createKamiSolveBridge (v0.95 kami-state-v2) + standalone migration script
      const k2 = installKernel({ scope: host });
      const bridge2 = createKamiSolveBridge({ host });
      await bridge2.connect();
      ok(detectLegacySolveChat(ctx).needed === true, era.label + ' 应被检测为需要迁移的旧档');
      const migRes = await executeChatMigration({
        getCtx: () => ctx,
        disposeBridge: () => bridge2.disposeLease(),
        reconnectBridge: () => bridge2.reconnect(),
        saveChat: () => ctx.saveChat(),
        saveMetadata: () => ctx.saveMetadata()
      });
      ok(migRes.ok && bridge2.ready(), era.label + ' 迁移后 bridge 应就绪（error=' + bridge2.status().error + '）');
      eq(bridge2.getNarrativeCharacters().rin?.name, '白石凛', era.label + ' 保留 narrative.characters.rin');
      if (era.multiSwipe) {
        eq(bridge2.getNarrativeCharacters().rin?.role, '女主2', era.label + ' 多 swipe 保留最新角色状态');
      }
      eq(bridge2.getVisualCharacters().rin?.name, '白石凛', era.label + ' 保留 visual.characters.rin');
      eq(bridge2.getFloorImagetags('floor_2').length, 1, era.label + ' 保留 imagetags.floor_2');
      if (era.expectOutfit) {
        eq(bridge2.getVisualOutfits().sailor?.name, '水手服', era.label + ' 保留 visual.outfits.sailor');
      }
      if (era.expectThread) {
        eq(bridge2.getNarrativeThreads().th1?.title, '失窃案', era.label + ' 保留 narrative.threads.th1');
      }

      // Verify post-migration partial field update & v0.95 default filling (+ prose persistence)
      await bridge2.submitOps({
        $set: {
          'narrative.characters.rin.availability': 'incapacitated',
          'narrative.characters.newbie': { name: '新人' },
          'narrative.threads.th_new': { title: '新暗线' },
          'visual.characters.rin.prose': [{ id: 'cp1', label: '泪痣', text: 'a tiny mole beneath her left eye, paired with a silver crescent earring', weight: 1.25, zone: 'head', enabled: true }]
        }
      });
      if (era.expectOutfit) {
        await bridge2.submitOps({
          $set: {
            'visual.outfits.sailor.prose': [{ id: 'op1', label: '领结刺绣', text: 'a crimson silk bow stitched with gold waves, brass anchor pin', weight: 1.2, zone: 'upper', enabled: true }]
          }
        });
      }
      eq(bridge2.getNarrativeCharacters().rin?.availability, 'incapacitated', era.label + ' 迁移后支持部分字段 $set');
      eq(bridge2.getNarrativeCharacters().newbie?.tier, '次要配角', era.label + ' 迁移后新建角色自动补齐 tier 默认值');
      eq(bridge2.getNarrativeCharacters().newbie?.availability, 'active', era.label + ' 迁移后新建角色自动补齐 availability 默认值');
      eq(bridge2.getNarrativeThreads().th_new?.maxSteps, 4, era.label + ' 迁移后新建暗线自动补齐 maxSteps 默认值');
      await bridge2.dispose();
      delete host.__SOLVE_KERNEL__;

      // Verify second reload directly matches kami-state-v2 without migration
      const k3 = installKernel({ scope: host });
      const bridge3 = createKamiSolveBridge({ host });
      ok(await bridge3.connect() && bridge3.ready(), era.label + ' 二次重载直接就绪');
      eq(detectLegacySolveChat(ctx).needed, false, era.label + ' 二次重载不再需要迁移');
      eq(bridge3.getNarrativeCharacters().rin?.availability, 'incapacitated', era.label + ' 二次重载保留更新后字段');
      eq(bridge3.getNarrativeCharacters().newbie?.name, '新人', era.label + ' 二次重载保留新建角色');
      eq(bridge3.getVisualCharacters().rin?.name, '白石凛', era.label + ' 二次重载保留视觉角色');
      eq(bridge3.getVisualCharacters().rin?.prose?.[0]?.label, '泪痣', era.label + ' 二次重载保留角色 prose');
      if (era.expectOutfit) {
        eq(bridge3.getVisualOutfits().sailor?.prose?.[0]?.weight, 1.2, era.label + ' 二次重载保留衣服 prose');
      }
      eq(bridge3.getFloorImagetags('floor_2').length, 1, era.label + ' 二次重载保留 imagetags');
      await bridge3.dispose();
      void k2; void k3;
    }
  } else {
    console.log('  (跳过真实 SOLVE kernel 迁移回归：未找到 ' + kernelPath + ')');
  }
}

/* ⑪ 回归（v0.94-1 Bug 1 & Bug 2）：手动搜索在共享副模型池下刷新/切 scope 不回弹「默认」且绝不衍生 默认(manual)(-N) */
{
  Object.assign(globalThis, { createKamiLlmSettingsController, createKamiLlmBridge, createKamiLocalStore });
  const copy = {
    model: { nameMissing: '缺名', saveDone: '存{name}', delLast: '至少留一', delDone: '删{name}' },
    prompts: { tplNameMissing: '缺', tplSaved: '存', tplDelLast: '留', tplDeleted: '删' },
    toasts: { tooMany: '{n}' }
  };
  const providersObj = { list: searchProviders.webSearchProviders, get: searchProviders.webSearchProvider, endpoint: searchProviders.webSearchEndpoint, request: searchProviders.webSearchRequest, rows: searchProviders.webSearchRows };
  const ls = makeMemLs();
  const host = makeHost(ls);
  let vars = {};

  function mountCycle(scope) {
    const pool = createKamiLlmPool({ localStorage: () => ls, onSave: () => { vars.llmPool = pool.serializeForVars(); }, scope: scope || 'local' });
    pool.load(Array.isArray(vars.llmPool) ? vars.llmPool : []);
    const search = createKamiSearchService({
      host, pure: searchPure, providers: providersObj, llmPool: pool,
      createLocalStore: createKamiLocalStore,
      readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; },
      events: {}, context: () => ({ chat: [] }), validStamp: () => true,
      headers: async () => ({}), fetchUserHandle: async () => scope || 'local',
      toast() {}, saveNotice() {}, stopRaw() {}, writeMessages: async () => {},
      legacyConfigs: () => []
    });
    const manualUi = createKamiManualSearchUi({
      search, host, llmPool: pool, copy, defaultTask: '默认任务',
      changed() {}, toast() {}, profiles: () => [], fetchModels: async () => ({ data: [] })
    });
    return { pool, search, manualUi };
  }

  /* 场景 A：已存「默认」和「自定义」，手动搜索选「自定义」并刷新 5 次 + 切换 scope → 始终保持「自定义」 */
  {
    const c1 = mountCycle('local');
    c1.pool.upsert({ name: '默认', source: 'openai', apiurl: 'https://a.example/v1', key: 'sk-def', model: 'gpt-4o-mini' });
    c1.pool.upsert({ name: '自定义', source: 'deepseek', apiurl: 'https://api.deepseek.com/v1', key: 'sk-ds', model: 'deepseek-chat' });
    const br1 = c1.manualUi.llm();
    br1.mode('custom');
    br1.selectConfig('自定义');
    eq(br1.get().current.name, '自定义', '手动搜索已选中「自定义」');
    c1.manualUi.dispose(); c1.search.shutdown();

    for (let i = 0; i < 5; i++) {
      const ci = mountCycle('local');
      eq(ci.manualUi.llm().get().current.name, '自定义', '第 ' + (i + 1) + ' 次刷新仍保留「自定义」，绝不回弹默认');
      eq(ci.pool.names(), ['默认', '自定义'], '第 ' + (i + 1) + ' 次刷新池内绝不衍生 默认(manual)');
      ci.manualUi.dispose(); ci.search.shutdown();
    }

    /* 模拟异步 /api/users/me 切到 alice 后，刷新再切回 alice，仍保持「自定义」 */
    ls.setItem('kami-llm-pool-v1:alice', ls.getItem('kami-llm-pool-v1:local'));
    const cScope = mountCycle('local');
    cScope.pool.setScope('alice');
    cScope.search.setScope('alice');
    cScope.manualUi.llm().selectConfig('自定义');
    cScope.manualUi.dispose(); cScope.search.shutdown();

    const cScope2 = mountCycle('local');
    cScope2.pool.setScope('alice');
    cScope2.search.setScope('alice');
    eq(cScope2.manualUi.llm().get().current.name, '自定义', '异步解析 scope 后仍保留「自定义」');
    eq(cScope2.pool.names(), ['默认', '自定义'], '异步 scope 同步后池内无幽灵配置');
    cScope2.manualUi.dispose(); cScope2.search.shutdown();
  }

  /* 场景 B：仅在「默认」里填写 API 后在手动搜索页连续刷新 5 次 → 绝不生成 默认(manual) */
  {
    const lsB = makeMemLs();
    const hostB = makeHost(lsB);
    let varsB = {};
    const mkB = () => {
      const pool = createKamiLlmPool({ localStorage: () => lsB, onSave: () => { varsB.llmPool = pool.serializeForVars(); }, scope: 'local' });
      pool.load(Array.isArray(varsB.llmPool) ? varsB.llmPool : []);
      const search = createKamiSearchService({
        host: hostB, pure: searchPure, providers: providersObj, llmPool: pool,
        createLocalStore: createKamiLocalStore,
        readVariables: () => ({ ...varsB }), writeVariables: n => { varsB = n; },
        events: {}, context: () => ({ chat: [] }), validStamp: () => true,
        headers: async () => ({}), fetchUserHandle: async () => 'local',
        toast() {}, saveNotice() {}, stopRaw() {}, writeMessages: async () => {},
        legacyConfigs: () => []
      });
      const manualUi = createKamiManualSearchUi({
        search, host: hostB, llmPool: pool, copy, defaultTask: '默认任务',
        changed() {}, toast() {}, profiles: () => [], fetchModels: async () => ({ data: [] })
      });
      return { pool, search, manualUi };
    };
    const b0 = mkB();
    const bBr = b0.manualUi.llm();
    bBr.mode('custom');
    bBr.input('apiurl', 'https://my.relay/v1');
    bBr.input('key', 'sk-relay-1');
    bBr.input('model', 'deepseek-chat');
    b0.manualUi.dispose(); b0.search.shutdown();

    for (let i = 0; i < 5; i++) {
      const bi = mkB();
      eq(bi.pool.names(), ['默认'], '默认配置填值后第 ' + (i + 1) + ' 次刷新池中只有「默认」');
      eq(bi.manualUi.llm().get().current.apiurl, 'https://my.relay/v1', '默认配置 API 完好保留');
      eq(bi.manualUi.llm().get().current.key, 'sk-relay-1', '默认配置密钥完好保留');
      bi.manualUi.dispose(); bi.search.shutdown();
    }
  }

  /* 场景 C：从已被 v0.94-1 污染的本机存储启动 → 自动清理空白幽灵项并自愈手动搜索选中项 */
  {
    const lsC = makeMemLs();
    const hostC = makeHost(lsC);
    lsC.setItem('kami-llm-pool-v1:local', JSON.stringify({
      configs: [
        { name: '默认', source: 'openai', apiurl: 'https://ok.relay/v1', key: '', model: 'deepseek-chat' },
        { name: '默认(manual)', source: 'custom', apiurl: '', key: '', model: '' },
        { name: '默认(manual)-2', source: 'custom', apiurl: '', key: '', model: '' },
        { name: '默认(manual)-3', source: 'custom', apiurl: 'https://keep.me/v1', key: '', model: 'kept-model' }
      ]
    }));
    lsC.setItem('kami-llm-keys-v1:local:shared:' + encodeURIComponent('默认'), 'sk-ok');
    lsC.setItem('kami-store-v1:local:search', JSON.stringify({
      _ts: Date.now(),
      enabled: true, mode: 'service', provider: 'firecrawl-keyless',
      manual: { shortcut: false, llm: { sumModel: { mode: 'custom', current: '默认(manual)-2', tavernPick: '' }, sumConfigs: [] } }
    }));
    let varsC = {};
    const poolC = createKamiLlmPool({ localStorage: () => lsC, onSave: () => { varsC.llmPool = poolC.serializeForVars(); }, scope: 'local' });
    poolC.load([]);
    const searchC = createKamiSearchService({
      host: hostC, pure: searchPure, providers: providersObj, llmPool: poolC,
      createLocalStore: createKamiLocalStore,
      readVariables: () => ({ ...varsC }), writeVariables: n => { varsC = n; },
      events: {}, context: () => ({ chat: [] }), validStamp: () => true,
      headers: async () => ({}), fetchUserHandle: async () => 'local',
      toast() {}, saveNotice() {}, stopRaw() {}, writeMessages: async () => {},
      legacyConfigs: () => []
    });
    eq(poolC.names(), ['默认', '默认(manual)-3'], '自动清理空白幽灵项，保留用户真填过内容的 默认(manual)-3');
    eq(searchC.manualSettings().llm.sumModel.current, '默认', '指向已清理幽灵项的手动搜索选择自动自愈回「默认」');
    searchC.shutdown();
  }

  /* 场景 D：v0.94-1 alice 账号下存在窃取密钥的 默认(manual)(-N) → 先 local 启动再切 alice，清理幽灵并实际跑通手动搜索 */
  {
    const lsD = makeMemLs();
    const hostD = makeHost(lsD);
    const stolenKey = 'sk-alice-real';
    lsD.setItem('kami-llm-keys-v1:local:shared:' + encodeURIComponent('默认'), stolenKey);
    lsD.setItem('kami-llm-keys-v1:alice:shared:' + encodeURIComponent('默认'), stolenKey);
    lsD.setItem('kami-llm-keys-v1:alice:shared:' + encodeURIComponent('默认(manual)'), stolenKey);
    lsD.setItem('kami-llm-keys-v1:alice:shared:' + encodeURIComponent('默认(manual)-2'), stolenKey);
    const contaminated = [
      { name: '默认', source: 'openai', apiurl: 'https://alice.relay/v1', key: '', model: 'gpt-4.1-mini' },
      { name: '默认(manual)', source: 'custom', apiurl: '', key: '', model: '' },
      { name: '默认(manual)-2', source: 'custom', apiurl: '', key: '', model: '' }
    ];
    lsD.setItem('kami-llm-pool-v1:local', JSON.stringify({ configs: contaminated }));
    lsD.setItem('kami-llm-pool-v1:alice', JSON.stringify({ configs: contaminated }));
    lsD.setItem('kami-store-v1:alice:search', JSON.stringify({
      _ts: Date.now(),
      enabled: true, mode: 'service', provider: 'firecrawl-keyless',
      manual: { shortcut: false, llm: { sumModel: { mode: 'custom', current: '默认(manual)-2', tavernPick: '' }, sumConfigs: [] } }
    }));
    let varsD = {};
    const rawSelections = [];
    const poolD = createKamiLlmPool({ localStorage: () => lsD, onSave: () => { varsD.llmPool = poolD.serializeForVars(); }, scope: 'local' });
    poolD.load([]);
    const searchD = createKamiSearchService({
      host: hostD, pure: searchPure, providers: providersObj, llmPool: poolD,
      createLocalStore: createKamiLocalStore,
      readVariables: () => ({ ...varsD }), writeVariables: n => { varsD = n; },
      events: {}, context: () => ({ chatId: 'd1', chat: [{ is_user: true, mes: 'hi' }], chatCompletionSettings: {} }),
      stamp: () => ({ id: 'd1' }), validStamp: () => true,
      canRun: () => true, count: async t => String(t || '').length,
      headers: async () => ({}), fetchUserHandle: async () => 'alice',
      responseText: r => (r && r.content) || '',
      raw: async (_req, sel) => {
        rawSelections.push(sel);
        return JSON.stringify({ needed: false, task_type: '综合资料', target: '测试主题', focus: [], world: '测试', scope: '', queries: [] });
      },
      createMessages: async () => {}, writeMessages: async () => {},
      toast() {}, saveNotice() {}, stopRaw() {}, legacyConfigs: () => [], profiles: () => []
    });
    poolD.setScope('alice');
    searchD.setScope('alice');
    eq(poolD.names(), ['默认'], 'alice 账号下窃取密钥的 默认(manual)(-2) 已全部清理');
    eq(JSON.parse(lsD.getItem('kami-llm-pool-v1:local')).configs.map(c => c.name), ['默认'], 'local 池中的幽灵项同步被剥离');
    eq(searchD.manualSettings().llm.sumModel.current, '默认', '手动搜索当前选中项自动自愈回「默认」');
    await searchD.search('测试主题');
    eq(rawSelections.length, 1, '自愈后手动搜索成功调用副模型');
    eq(rawSelections[0], { custom_api: { apiurl: 'https://alice.relay/v1', key: stolenKey, model: 'gpt-4.1-mini', source: 'openai' } }, '手动搜索正确读取共享池中的 默认 配置');
    searchD.shutdown();
  }
}

/* ⑫ 回归：SOLVE 内核防陈旧 CDN 选源、SHA-256 失败回退与 SWR 防降级 */
{
  ok(DEFAULT_SOLVE_KERNEL_SOURCES[0].startsWith('https://cdn.jsdelivr.net/'), '默认首选源为 cdn.jsdelivr.net');
  ok(!DEFAULT_SOLVE_KERNEL_SOURCES[0].includes('testingcf.jsdelivr.net'), 'testingcf 不再位于第一顺位');

  const shaHex = async (bytes) => {
    const dig = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(dig)).map(b => b.toString(16).padStart(2, '0')).join('');
  };
  const oldBytes = new TextEncoder().encode('// old kernel 2026-12-19');
  const newBytes = new TextEncoder().encode('// new kernel 2026-12-21');
  const oldSha = await shaHex(oldBytes);
  const newSha = await shaHex(newBytes);
  const oldManifest = { abiVersion: 1, version: '0.9.0', url: 'kernel.min.js', sha256: oldSha, generatedAt: '2026-12-19T17:35:24.633Z' };
  const newManifest = { abiVersion: 1, version: '0.9.0', url: 'kernel.min.js', sha256: newSha, generatedAt: '2026-12-21T00:28:48.403Z' };

  const sleepAbort = (ms, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('aborted')); return; }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); }, { once: true });
  });

  /* 场景 A：快源旧（5ms）、慢源新（25ms）、第三源挂死（5000ms）→ 宽限期 80ms 内选出最新源且不拖死超时 */
  const s1 = 'https://stale.example/kernel-v1/';
  const s2 = 'https://fresh.example/kernel-v1/';
  const s3 = 'https://hang.example/kernel-v1/';
  const tStart = Date.now();
  const picked = await fetchVerifiedSolveKernel([s1, s2, s3], async (url, init) => {
    if (url.startsWith(s1)) {
      await sleepAbort(5, init?.signal);
      if (url.endsWith('kernel-manifest.json')) return { ok: true, json: async () => oldManifest };
      return { ok: true, arrayBuffer: async () => oldBytes.buffer.slice(0) };
    }
    if (url.startsWith(s2)) {
      await sleepAbort(25, init?.signal);
      if (url.endsWith('kernel-manifest.json')) return { ok: true, json: async () => newManifest };
      return { ok: true, arrayBuffer: async () => newBytes.buffer.slice(0) };
    }
    await sleepAbort(5000, init?.signal);
    return { ok: false, status: 504 };
  }, 5000, globalThis.crypto, 80);
  const elapsed = Date.now() - tStart;
  eq(picked.manifest.sha256, newSha, '快源陈旧时仍选出 generatedAt 最新的内核');
  ok(elapsed < 500, '挂死源被宽限期 abort，耗时 ' + elapsed + 'ms < 500ms');

  /* 场景 B：最新源下载脚本 SHA-256 校验失败 → 自动回退次新可用源 */
  const badBytes = new TextEncoder().encode('// corrupted');
  const fallback = await fetchVerifiedSolveKernel([s2, s1], async (url) => {
    if (url.startsWith(s2)) {
      if (url.endsWith('kernel-manifest.json')) return { ok: true, json: async () => newManifest };
      return { ok: true, arrayBuffer: async () => badBytes.buffer.slice(0) };
    }
    if (url.endsWith('kernel-manifest.json')) return { ok: true, json: async () => oldManifest };
    return { ok: true, arrayBuffer: async () => oldBytes.buffer.slice(0) };
  }, 2000, globalThis.crypto, 80);
  eq(fallback.manifest.sha256, oldSha, '最新源校验失败后自动回退到次新校验通过源');

  /* 场景 C：IndexedDB 已缓存 2026-12-21 内核，后台静默刷新仅返回 2026-12-19 旧版 → 绝不降级覆盖缓存 */
  const idbData = new Map([['kernel-v1', { manifest: newManifest, bytes: newBytes }]]);
  const fakeIdb = {
    open: () => {
      const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      req.result = {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => {},
        close: () => {},
        transaction: () => ({
          objectStore: () => ({
            get: (k) => {
              const g = { result: idbData.get(k), onsuccess: null, onerror: null };
              queueMicrotask(() => g.onsuccess && g.onsuccess());
              return g;
            },
            put: (v, k) => {
              idbData.set(k, v);
              const p = { result: k, onsuccess: null, onerror: null };
              queueMicrotask(() => p.onsuccess && p.onsuccess());
              return p;
            }
          })
        })
      };
      queueMicrotask(() => req.onsuccess && req.onsuccess());
      return req;
    }
  };
  let swrFetched = false;
  const fakeHostSwr = {
    crypto: globalThis.crypto,
    indexedDB: fakeIdb,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    Blob,
    document: {
      head: {
        append: (el) => {
          fakeHostSwr.__SOLVE_KERNEL__ = {
            abiVersion: 1,
            isNative: false,
            engine: { z: { object: () => ({ passthrough: () => ({}) }), string: () => ({ optional: () => ({ default: () => ({}) }) }), array: () => ({ optional: () => ({ default: () => ({}) }) }), record: () => ({ optional: () => ({ default: () => ({}) }) }), enum: () => ({ optional: () => ({ default: () => ({}) }) }), number: () => ({ optional: () => ({ default: () => ({}) }) }), boolean: () => ({ optional: () => ({ default: () => ({}) }) }), union: () => ({ optional: () => ({ default: () => ({}) }) }) } },
            openNamespace: () => ({
              sessions: {
                register: async () => {},
                settled: async () => {},
                getStatus: () => ({ phase: 'ready', version: '0.9.0' }),
                subscribe: () => () => {}
              },
              controller: { getStatus: () => ({ ready: true }), getState: () => ({ data: {} }), subscribe: () => () => {} },
              dispose: async () => {}
            })
          };
          queueMicrotask(() => el.onload && el.onload());
        }
      },
      createElement: () => ({ type: '', src: '', onload: null, onerror: null, remove: () => {} }),
      dispatchEvent: () => {}
    },
    CustomEvent: class CustomEvent { constructor(t, i) { this.type = t; this.detail = i?.detail; } },
    fetch: async (url) => {
      swrFetched = true;
      if (String(url).endsWith('kernel-manifest.json')) return { ok: true, json: async () => oldManifest };
      return { ok: true, arrayBuffer: async () => oldBytes.buffer.slice(0) };
    }
  };
  const swrBridge = createKamiSolveBridge({ host: fakeHostSwr });
  await swrBridge.connect();
  await new Promise(r => setTimeout(r, 80));
  ok(swrFetched, 'SWR 后台静默拉取已触发');
  eq(idbData.get('kernel-v1').manifest.sha256, newSha, '后台拿到更旧 manifest 时绝不降级覆盖 IndexedDB 缓存');
  await swrBridge.dispose();
}

/* ⑫ 回归：v0.94-1 残留的默认开启态在升级到 v0.94-2（schemaVersion: 2）时自动回落关闭，有用户配置或手动开启的保留 */
{
  const prevKeys = new Map();
  for (const [k, v] of Object.entries(naiPure)) {
    prevKeys.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    globalThis[k] = v;
  }
  try {
    // 未识别账号前禁止读取公共连接，换账号时清空上个账号的密钥。
    {
      const ls = makeMemLs();
      for (const scope of ['local', 'alice']) {
        ls.setItem('kami-nai-keys-v1:' + scope + ':official-nai', 'test-image-' + scope);
        ls.setItem('kami-llm-keys-v1:' + scope + ':shared:test', 'test-model-' + scope);
        ls.setItem('kami-llm-pool-v1:' + scope, JSON.stringify({ configs: [{ name: 'test', apiurl: 'https://test.invalid', key: '', model: 'test' }] }));
      }
      const image = createKamiImageService({ host: makeHost(ls), localStorage: () => ls, deferScope: true, readVariables: () => ({}), writeVariables() {} });
      const pool = createKamiLlmPool({ localStorage: () => ls, deferScope: true });
      pool.load([]);
      eq(pool.list().length, 0, '等待账号时不读取公共连接');
      ok(!image.getState().connections.some(c => c.apiKey), '等待账号时不读取公共生图密钥');
      pool.setScope('alice');
      image.setKeyScope('alice');
      eq(pool.get('test').key, 'test-model-alice', '读取当前账号副模型密钥');
      eq(image.getState().connections.find(c => c.id === 'official-nai')?.apiKey, 'test-image-alice', '读取当前账号生图密钥');
      pool.setScope('bob');
      image.setKeyScope('bob');
      eq(pool.list().length, 0, '新账号不会继承前一账号的连接');
      ok(!image.getState().connections.some(c => c.apiKey), '新账号不继承生图密钥');
      ok(![...ls.map.keys()].some(k => k.includes('keys-v1:bob')), '不会复制任何旧密钥给新账号');
      image.shutdown();
    }

    // A) 未配置过 Key / 自定义连接的旧版（无 schemaVersion）默认开启态 → 自动关闭并落盘 schemaVersion: 2
    {
      const ls = makeMemLs();
      ls.setItem('kami-nai-store-v1:local', JSON.stringify({
        _ts: 1000,
        enabled: true,
        wrapperEnabled: true,
        activeConnectionId: 'official-nai',
        connections: [{ id: 'official-nai', name: 'NovelAI 官方', baseUrl: naiPure.NAI_OFFICIAL_BASE, apiKey: '', model: 'nai-diffusion-4-5-full', useStProxy: false }],
        artistPresets: [{ id: 'builtin-artist-default', name: '默认画师', builtin: true, userEdited: false, positive: 'artist:a' }]
      }));
      let vars = {};
      const svc = createKamiImageService({
        host: { localStorage: ls, setTimeout, clearTimeout },
        localStorage: () => ls,
        readVariables: () => ({ ...vars }),
        writeVariables: n => { vars = n; }
      });
      eq(svc.bridge().get().enabled, false, 'v0.94-1 无配置残留 enabled 自动回落关闭');
      eq(svc.bridge().get().wrapperEnabled, false, 'v0.94-1 无配置残留 wrapperEnabled 自动回落关闭');
      const saved = JSON.parse(ls.getItem('kami-nai-store-v1:local') || '{}');
      eq(saved.schemaVersion, 2, '迁移后落盘 schemaVersion: 2');
      svc.shutdown();
    }

    // B) 旧版已配置 API Key（存在独立 key 槽）→ 保留开启并升级 schemaVersion: 2
    {
      const ls = makeMemLs();
      ls.setItem('kami-nai-keys-v1:local:official-nai', 'pst-user-token');
      ls.setItem('kami-nai-store-v1:local', JSON.stringify({
        _ts: 1000,
        enabled: true,
        wrapperEnabled: true,
        activeConnectionId: 'official-nai',
        connections: [{ id: 'official-nai', name: 'NovelAI 官方', baseUrl: naiPure.NAI_OFFICIAL_BASE, apiKey: '', model: 'nai-diffusion-4-5-full', useStProxy: false }]
      }));
      const svc = createKamiImageService({
        host: { localStorage: ls, setTimeout, clearTimeout },
        localStorage: () => ls,
        readVariables: () => ({}),
        writeVariables: () => {}
      });
      eq(svc.bridge().get().enabled, true, '已填官方 Key 的旧版配置保留 enabled');
      eq(svc.bridge().get().wrapperEnabled, true, '已填官方 Key 的旧版配置保留 wrapperEnabled');
      eq(JSON.parse(ls.getItem('kami-nai-store-v1:local') || '{}').schemaVersion, 2, '有配置迁移后写入 schemaVersion: 2');
      svc.shutdown();
    }

    // C) 旧版添加了自定义中转连接 → 保留开启
    {
      const ls = makeMemLs();
      ls.setItem('kami-nai-store-v1:local', JSON.stringify({
        _ts: 1000,
        enabled: true,
        wrapperEnabled: true,
        activeConnectionId: 'relay-1',
        connections: [{ id: 'relay-1', name: '中转', baseUrl: 'https://relay.example.com', apiKey: '', model: 'v5f', useStProxy: false }]
      }));
      const svc = createKamiImageService({
        host: { localStorage: ls, setTimeout, clearTimeout },
        localStorage: () => ls,
        readVariables: () => ({}),
        writeVariables: () => {}
      });
      eq(svc.bridge().get().enabled, true, '已建自定义中转连接的旧版配置保留 enabled');
      svc.shutdown();
    }

    // D) schemaVersion: 2 下用户手动开启（即使暂未填 Key）→ 重载后保持开启
    {
      const ls = makeMemLs();
      const s1 = createKamiImageService({
        host: { localStorage: ls, setTimeout, clearTimeout },
        localStorage: () => ls,
        readVariables: () => ({}),
        writeVariables: () => {}
      });
      s1.bridge().configure({ enabled: true, wrapperEnabled: true });
      s1.shutdown();
      const s2 = createKamiImageService({
        host: { localStorage: ls, setTimeout, clearTimeout },
        localStorage: () => ls,
        readVariables: () => ({}),
        writeVariables: () => {}
      });
      eq(s2.bridge().get().enabled, true, 'schemaVersion 2 手动开启无 Key 重载后保持 enabled');
      eq(s2.bridge().get().wrapperEnabled, true, 'schemaVersion 2 手动开启无 Key 重载后保持 wrapperEnabled');
      s2.shutdown();
    }
  } finally {
    for (const [k, desc] of prevKeys) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  }
}

console.log('✓ 统一本机持久化镜像：' + count + ' 项通过');
