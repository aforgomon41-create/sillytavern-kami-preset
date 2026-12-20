import assert from 'node:assert/strict';
import { kamiSharedScopeState, kamiResolveSharedScope, createKamiLocalStore } from '../../src/scripts/_local-store.js';
import * as postprocPure from '../../src/scripts/_postproc-pure.js';
import { createKamiPostProcService } from '../../src/scripts/_postproc-service.js';
import { createKamiLlmSettingsController, createKamiLlmBridge } from '../../src/scripts/_llm-settings.js';
import { createKamiLlmPool } from '../../src/scripts/_llm-pool.js';
import { createKamiSearchService } from '../../src/scripts/_search-service.js';
import * as searchPure from '../../src/scripts/_search-pure.js';
import * as searchProviders from '../../src/scripts/_search-providers.js';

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

/* ④ 多账号隔离（alice vs bob）+ 回退读取 local */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  const st = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'preset', varKey: 'kami-preset' });
  st.writeLocal({ tagFix: 'complete' }, 100, 'local');
  st.setScope('alice');
  eq(st.readLocal().data, { tagFix: 'complete' }, 'alice 无专属记录时回退读 local');
  st.writeLocal({ tagFix: 'delete' }, 200, 'alice');
  eq(st.readLocal().data, { tagFix: 'delete' }, 'alice 读自己的专属记录');
  st.setScope('bob');
  eq(st.readLocal().data, { tagFix: 'complete' }, 'bob 与 alice 隔离，只回退读 local');
  st.dispose();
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
  pp1.bridge().configure({ illustration: { autoRun: false, minChars: 160, writeMode: 'rewrite', maintainWardrobe: false } });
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
  eq([st2.autoRun, st2.minChars, st2.writeMode, st2.maintainWardrobe], [false, 160, 'rewrite', false], '新预设恢复二次处理开关与参数');
  eq([st2.sumModel.mode, st2.sumModel.current], ['custom', '副模型A'], '新预设恢复插图独立副模型选择');
  eq(st2.prompts.task, '自定义插图任务要求', '新预设恢复自定义插图提示词');
  ok(st2.promptTpls.some(t => t.name === '我的模板'), '新预设恢复插图提示词模板');
  ok(!JSON.stringify(vars).includes('sk-pp-secret'), '脚本变量不含副模型明文密钥');

  /* 默认关闭自动运行二次处理 */
  const ppDefault = createKamiPostProcService({
    host: makeHost(makeMemLs()), localStorage: () => makeMemLs(), llmPool: pool,
    readVariables: () => ({}), writeVariables: () => {},
    createLocalStore: createKamiLocalStore
  });
  eq(ppDefault.getState().illustration.autoRun, false, '默认关闭自动运行二次处理');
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

console.log('✓ 统一本机持久化镜像：' + count + ' 项通过');