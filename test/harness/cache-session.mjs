import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createKamiCacheSession} from '../../src/scripts/_cache-session.js';

// 用酒馆同版本自带的 YAML 解析器核对追加后的文字确实能按其规则合并。
import YAML from 'yaml';

const ROOT = 'https://openrouter.ai/api/v1';
const MODEL = 'openai/gpt-4o-mini';
const ID_RE = /^kami-[0-9a-f]{32}$/;
let passed = 0;
let networkCalls = 0;
const ok = (value, label) => { assert.ok(value, label); passed++; };
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); passed++; };

function makeCtx(o = {}) {
  const chatId = Object.prototype.hasOwnProperty.call(o, 'chatId') ? o.chatId : 'chat-A';
  return {
    chatCompletionSettings: {
      chat_completion_source: o.source ?? 'custom',
      custom_url: Object.prototype.hasOwnProperty.call(o, 'url') ? o.url : ROOT,
      custom_model: Object.prototype.hasOwnProperty.call(o, 'model') ? o.model : MODEL,
    },
    chatId,
    characterId: Object.prototype.hasOwnProperty.call(o, 'charId') ? o.charId : 'char-1',
    groupId: o.groupId ?? '',
    getCurrentChatId: o.currentChatId === undefined ? () => chatId : () => o.currentChatId,
    chat: o.chat ?? [{is_user: false, mes: 'PRIVATE_CHAT_CONTENT'}],
    extraSecret: o.extraSecret ?? 'sk-context-secret',
  };
}

function makeEnv(o = {}) {
  const map = new Map();
  const storage = {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
  };
  if (o.writeThrows) storage.setItem = () => { throw new Error('quota'); };
  const host = {
    fetch() { networkCalls++; throw new Error('模块不得联网'); },
    sessionStorage: storage,
    crypto: o.crypto === false ? undefined : webcrypto,
  };
  if (o.storage === 'missing') delete host.sessionStorage;
  if (o.storage === 'throw') {
    Object.defineProperty(host, 'sessionStorage', {get() { throw new Error('blocked'); }, configurable: true});
  }
  const state = {
    ctx: Object.prototype.hasOwnProperty.call(o, 'ctx') ? o.ctx : makeCtx(o.ctxOptions),
    on: o.enabled !== false,
    enabledThrows: !!o.enabledThrows,
  };
  if (o.settings) host.oai_settings = o.settings;
  if (o.bg) host.__kamiBgRawActive = 'summary';
  const session = createKamiCacheSession(
    host,
    () => state.ctx,
    () => { if (state.enabledThrows) throw new Error('bad switch'); return state.on; },
  );
  return {host, session, state, map, storage};
}

function makeSessionOnStorage(storage, ctx) {
  return createKamiCacheSession(
    {sessionStorage: storage, crypto: webcrypto, fetch() { networkCalls++; }},
    () => ctx,
    () => true,
  );
}

function makeBody(o = {}) {
  return Object.assign({
    type: 'normal',
    chat_completion_source: 'custom',
    custom_url: ROOT,
    model: MODEL,
    messages: [{role: 'user', content: 'PRIVATE_CHAT_CONTENT'}],
    custom_include_body: 'top_k: 20',
    custom_include_headers: 'X-Title: kami-test',
    custom_exclude_body: '- frequency_penalty',
  }, o);
}

function parsed(body) {
  const value = YAML.parse(body.custom_include_body);
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), '追加后应是可合并的 YAML 对象');
  return value;
}
const sid = body => parsed(body).session_id;

function rejects(env, body, label, notePart) {
  const before = structuredClone(body);
  eq(env.session.apply(body), false, label + '：必须跳过');
  eq(body, before, label + '：跳过时请求体必须原样保留');
  if (notePart) ok(env.session.status().note.includes(notePart), label + '：状态应说明跳过原因');
}

/* 1. 基本行为、只写 custom_include_body、状态读取 */
{
  const env = makeEnv();
  const initial = env.session.status();
  eq(initial.supported, true, '自定义官方 OpenRouter 应显示可用');
  eq(initial.route, 'custom-openrouter', '路由名称');
  ok(initial.note.includes('已就绪'), '首次状态提示就绪');
  eq(env.map.size, 0, '只看状态不应产生编号或写存储');

  const body = makeBody();
  const originalMessages = structuredClone(body.messages);
  eq(env.session.apply(body), true, '主请求应写入');
  const id = sid(body);
  ok(ID_RE.test(id), '编号是带前缀的 128 位十六进制匿名值');
  eq(parsed(body).top_k, 20, '不覆盖原有请求参数');
  eq(body.custom_include_body, 'top_k: 20\nsession_id: "' + id + '"', '只在原 YAML 末尾追加一行');
  eq(body.messages, originalMessages, '不修改聊天内容');
  eq(body.custom_include_headers, 'X-Title: kami-test', '不改已有请求头 YAML');
  eq(body.custom_exclude_body, '- frequency_penalty', '不改排除规则');
  ok(!Object.prototype.hasOwnProperty.call(body, 'session_id'), '不往事件对象顶层乱塞字段');
  eq(env.map.size, 1, '编号写入会话存储');
  const applied = env.session.status();
  eq(applied.supported, true, '应用后仍可用');
  ok(applied.note.includes('已生效'), '状态反映最近一次成功请求');
  eq(networkCalls, 0, '整个模块不发网络请求');
}

/* 2. 普通、切换候选、续写、重新生成保持同一编号 */
{
  const env = makeEnv({ctxOptions: {chatId: 'chat-stable'}});
  const ids = [];
  for (const type of ['normal', 'swipe', 'continue', 'regenerate', 'group_chat']) {
    const body = makeBody({type});
    eq(env.session.apply(body), true, type + ' 属于主请求');
    ids.push(sid(body));
  }
  ok(ids.every(id => id === ids[0]), '同一聊天与连接的各类主请求编号稳定');
  eq(env.map.size, 1, '候选切换与续写不新建编号');
}

/* 3. 聊天隔离、群聊成员稳定、连接变化隔离 */
{
  const env = makeEnv({ctxOptions: {chatId: 'chat-A', charId: 'char-1'}});
  let body = makeBody();
  eq(env.session.apply(body), true, '聊天 A');
  const idA = sid(body);

  env.state.ctx = makeCtx({chatId: 'chat-B', charId: 'char-1'});
  ok(env.session.status().note.includes('已就绪'), '切聊天后状态不沿用上一次已生效');
  body = makeBody();
  eq(env.session.apply(body), true, '聊天 B');
  const idB = sid(body);
  ok(idA !== idB, '切聊天必须换编号');

  env.state.ctx = makeCtx({chatId: 'chat-B', charId: 'char-2'});
  body = makeBody();
  eq(env.session.apply(body), true, '同聊天换角色');
  ok(sid(body) !== idB, '角色变化属于另一聊天范围');

  env.state.ctx = makeCtx({chatId: 'chat-A', charId: 'char-1'});
  body = makeBody();
  eq(env.session.apply(body), true, '切回聊天 A');
  eq(sid(body), idA, '同一会话内切回原聊天恢复原编号');

  body = makeBody({model: 'anthropic/claude-sonnet-4'});
  eq(env.session.apply(body), true, '同一聊天换模型连接');
  const idOtherModel = sid(body);
  ok(idOtherModel !== idA, '连接变化使用独立编号');
  body = makeBody();
  eq(env.session.apply(body), true, '换回原模型连接');
  eq(sid(body), idA, '换回原连接仍恢复原编号');

  const groupCtx = makeCtx({chatId: 'group-chat-1', charId: 'char-1', groupId: 'group-1'});
  const group = makeEnv({ctx: groupCtx});
  body = makeBody();
  eq(group.session.apply(body), true, '群聊成员一');
  const idGroup = sid(body);
  group.state.ctx = makeCtx({chatId: 'group-chat-1', charId: 'char-2', groupId: 'group-1'});
  body = makeBody();
  eq(group.session.apply(body), true, '群聊成员二');
  eq(sid(body), idGroup, '同一群聊切换发言成员仍保持编号');
  group.state.ctx = makeCtx({chatId: 'group-chat-2', charId: 'char-1', groupId: 'group-1'});
  body = makeBody();
  eq(group.session.apply(body), true, '同群聊的另一个群聊编号');
  ok(sid(body) !== idGroup, '群聊编号也随聊天隔离');
}

/* 4. sessionStorage 持久化、内存回退、损坏值与缺失随机源 */
{
  const first = makeEnv({ctxOptions: {chatId: 'persist-chat'}});
  let body = makeBody();
  eq(first.session.apply(body), true, '首次写入');
  const savedId = sid(body);
  const second = makeSessionOnStorage(first.storage, makeCtx({chatId: 'persist-chat'}));
  body = makeBody();
  eq(second.apply(body), true, '同一页会话中重建模块');
  eq(sid(body), savedId, '同标签页同一聊天可沿用 sessionStorage 编号');

  for (const key of first.map.keys()) first.map.set(key, 'someone-else');
  const repaired = makeSessionOnStorage(first.storage, makeCtx({chatId: 'persist-chat'}));
  body = makeBody();
  eq(repaired.apply(body), true, '存储值损坏时重新生成');
  ok(ID_RE.test(sid(body)) && sid(body) !== savedId, '不把损坏的存储文本当成编号');

  let memory = makeEnv({storage: 'missing', ctxOptions: {chatId: 'memory-chat'}});
  body = makeBody();
  eq(memory.session.apply(body), true, '无 sessionStorage 时用内存');
  const memoryId = sid(body);
  body = makeBody({type: 'swipe'});
  eq(memory.session.apply(body), true, '内存回退下切换候选');
  eq(sid(body), memoryId, '内存回退下同一聊天保持稳定');
  ok(memory.session.status().note.includes('仅当前页面有效'), '状态说明内存回退只在本页有效');

  memory = makeEnv({storage: 'throw', ctxOptions: {chatId: 'blocked-chat'}});
  body = makeBody();
  eq(memory.session.apply(body), true, '访问 sessionStorage 抛错时仍可用内存');
  ok(ID_RE.test(sid(body)), '受限存储下仍生成安全随机编号');
  ok(memory.session.status().note.includes('仅当前页面有效'), '存储受限时提示仅当前页面有效');

  memory = makeEnv({writeThrows: true, ctxOptions: {chatId: 'quota-chat'}});
  body = makeBody();
  eq(memory.session.apply(body), true, '写入配额不足时仍可用内存');
  memory = makeEnv({crypto: false, ctxOptions: {chatId: 'no-crypto'}});
  body = makeBody();
  rejects(memory, body, '没有安全随机源', '安全随机源');
  const ns = memory.session.status();
  eq(ns.supported, false, '没有随机源时不宣称支持');
  eq(ns.route, 'custom-openrouter', '仍如实报告连接路由');
}

/* 5. 原生 OpenRouter 与其它供应商：不改请求，并明确限制 */
{
  const native = makeEnv({ctxOptions: {source: 'openrouter'}});
  const ns = native.session.status();
  eq(ns.supported, false, '原生 OpenRouter 不可用');
  eq(ns.route, 'native-openrouter', '标明原生 OpenRouter 路由');
  ok(ns.note.includes('原生 OpenRouter') && ns.note.includes('不透传'), '明确提示原生后端不透传');
  let body = makeBody({chat_completion_source: 'openrouter', custom_include_body: ''});
  rejects(native, body, '原生 OpenRouter 不改写请求', '原生 OpenRouter');

  for (const source of ['makersuite', 'deepseek', 'openai', 'anthropic', 'xai', 'unknown']) {
    const env = makeEnv({ctxOptions: {source}});
    const st = env.session.status();
    eq(st.supported, false, source + ' 不应宣称支持');
    eq(st.route, 'unsupported', source + ' 的路由状态');
    body = makeBody({chat_completion_source: source, custom_include_body: ''});
    rejects(env, body, source + ' 不改写请求', '未声明支持');
  }

  const relay = makeEnv({ctxOptions: {url: 'https://relay.example/v1'}});
  const rs = relay.session.status();
  eq(rs.supported, false, '未知中转不可用');
  eq(rs.route, 'custom-other', '未知中转路由');
  body = makeBody({custom_url: 'https://relay.example/v1', custom_include_body: ''});
  rejects(relay, body, '未知中转不改写请求', '官方 OpenRouter');
}

/* 6. 官方根地址必须精确匹配 HTTPS 的 OpenRouter 根路径 */
{
  const badUrls = [
    'http://openrouter.ai/api/v1',
    'https://api.openrouter.ai/api/v1',
    'https://openrouter.ai.evil.example/api/v1',
    'https://openrouter.ai/api/v1/',
    'https://openrouter.ai/api/v2',
    'https://openrouter.ai/api/v1/chat/completions',
    'https://openrouter.ai/api/v1?next=evil',
    'https://openrouter.ai/api/v1#fragment',
    'https://user:pass@openrouter.ai/api/v1',
    'https://openrouter.ai:444/api/v1',
    ' https://openrouter.ai/api/v1',
    'https://openrouter.ai/api/v1 ',
    'https://openrouter.ai/api/v1\n',
    'https://openrouter.ai\\@evil.example/api/v1',
    '',
    null,
    42,
  ];
  for (const url of badUrls) {
    const env = makeEnv({ctxOptions: {url}});
    eq(env.session.status().supported, false, '拒绝地址：' + JSON.stringify(url));
    eq(env.session.status().route, 'custom-other', '错误地址标成其它自定义连接：' + JSON.stringify(url));
    const body = makeBody({custom_url: url, custom_include_body: ''});
    rejects(env, body, '错误地址不改写：' + JSON.stringify(url));
  }
  const upper = makeEnv({ctxOptions: {url: 'https://OPENROUTER.AI/api/v1'}});
  eq(upper.session.status().supported, true, '主机大小写不改变官方主机身份');
  const body = makeBody({custom_url: 'https://OPENROUTER.AI/api/v1', custom_include_body: ''});
  eq(upper.session.apply(body), true, '规范化后仍是精确官方根地址');
  ok(ID_RE.test(sid(body)), '规范主机也可写入');
}

/* 7. 保留原 YAML 文本，并确认酒馆的 YAML 解析器能正确合并 */
{
  const env = makeEnv({ctxOptions: {chatId: 'yaml-chat'}});
  const original = [
    'top_k: 20',
    'repetition_penalty: 1.1 # 保留注释',
    'nested:',
    '  enabled: true',
    '  list:',
    '    - first',
    '    - second',
    'prompt: |',
    '  keep line 1',
    '  keep line 2',
    '',
  ].join('\r\n');
  let body = makeBody({custom_include_body: original});
  eq(env.session.apply(body), true, '复杂但结构明确的块映射可安全追加');
  const id = sid(body);
  eq(body.custom_include_body, original + 'session_id: "' + id + '"', '只追加一行，原文本一个字符不改');
  const parsedBody = parsed(body);
  eq(parsedBody.top_k, 20, '顶层标量保持');
  eq(parsedBody.repetition_penalty, 1.1, '带注释的数值保持');
  eq(parsedBody.nested, {enabled: true, list: ['first', 'second']}, '嵌套对象与数组保持');
  eq(parsedBody.prompt, 'keep line 1\nkeep line 2\n', '块文本保持');

  for (const text of ['', '   ', '# 只有注释\n']) {
    const e = makeEnv({ctxOptions: {chatId: 'yaml-' + text.length}});
    body = makeBody({custom_include_body: text});
    eq(e.session.apply(body), true, '空 YAML 或注释 YAML 可写入：' + JSON.stringify(text));
    ok(body.custom_include_body.startsWith(text), '仍然不改原文本');
    ok(ID_RE.test(sid(body)), '解析后包含匿名编号');
  }

  // 模拟酒馆 custom 分支：YAML 合并进请求体，再按排除列表删字段。
  body = makeBody({custom_include_body: 'top_k: 20\ncustom_flag: keep'});
  eq(env.session.apply(body), true, '模拟后端合并');
  const merged = Object.assign({model: body.model}, YAML.parse(body.custom_include_body));
  for (const key of YAML.parse(body.custom_exclude_body)) delete merged[key];
  eq(merged.session_id, sid(body), 'session_id 能随 custom_include_body 进入发往模型的对象');
  eq(merged.top_k, 20, '其它自定义字段仍在');
  eq(merged.custom_flag, 'keep', '新增的其它字段仍在');
  ok(!Object.prototype.hasOwnProperty.call(merged, 'frequency_penalty'), '不改变原有排除规则的效果');
}

/* 8. 已有会话标识或排除规则涉及会话标识：一律不覆盖、不改文本 */
{
  const includeCases = [
    'session_id: keep',
    '"session_id": keep',
    "'session_id': keep",
    'prompt_cache_key: keep',
    'x-session-id: keep',
    'top_k: 20\n# 保留 session_id',
    'top_k: 20\nnote: "prompt_cache_key"',
  ];
  for (const include of includeCases) {
    const env = makeEnv();
    const body = makeBody({custom_include_body: include});
    rejects(env, body, '已有会话字段：' + include, '已有会话标识');
  }
  const headerCases = [
    'X-Session-Id: keep',
    'X-SESSION-ID: keep',
    'X-Title: ok\nx-session-id: keep',
    'Authorization: Bearer keep\nX-Session-Id: keep',
  ];
  for (const headers of headerCases) {
    const env = makeEnv();
    const body = makeBody({custom_include_headers: headers});
    rejects(env, body, '已有会话请求头：' + headers, '已有会话标识');
  }
  const excludeCases = [
    '- session_id',
    '- prompt_cache_key',
    '- x-session-id',
    '- frequency_penalty\n- session_id',
    'session_id: true',
  ];
  for (const exclude of excludeCases) {
    const env = makeEnv();
    const body = makeBody({custom_exclude_body: exclude});
    rejects(env, body, '排除规则保护：' + exclude, '排除规则');
  }
  for (const key of ['session_id', 'prompt_cache_key', 'x-session-id']) {
    const env = makeEnv();
    const body = makeBody({[key]: 'keep'});
    rejects(env, body, '事件对象已有字段 ' + key, '已有会话标识');
  }
}

/* 9. 不能确认安全的 YAML 形态和非字符串设置：跳过而不是重写 */
{
  const unsafe = [
    '{top_k: 20}',
    '[top_k, 20]',
    '- top_k: 20',
    '- frequency_penalty',
    '---\ntop_k: 20\n',
    'top_k: 20\n...\n',
    '? top_k\n: 20',
    '<<: *defaults\ntop_k: 20',
    'top_k:\n\tbad: 1',
    'just a scalar',
    'top_k: 20\n? another',
    '\u0000top_k: 20',
  ];
  for (const include of unsafe) {
    const env = makeEnv();
    const body = makeBody({custom_include_body: include});
    rejects(env, body, '不安全 YAML 形态：' + JSON.stringify(include), '无法安全合并');
  }
  let env = makeEnv();
  rejects(env, makeBody({custom_include_body: {top_k: 20}}), '非字符串请求体参数', '无法安全合并');
  env = makeEnv();
  rejects(env, makeBody({custom_include_headers: {X: '1'}}), '非字符串请求头参数', '无法安全合并');
  env = makeEnv();
  rejects(env, makeBody({custom_exclude_body: ['frequency_penalty']}), '非字符串排除参数', '无法安全合并');
}

/* 10. 后台、静默、非主请求全部跳过；主请求未到时状态可解释 */
{
  for (const type of ['quiet']) {
    const env = makeEnv();
    const body = makeBody({type});
    rejects(env, body, '静默生成 ' + type, '静默生成');
  }
  for (const type of ['impersonate', 'first_message', '', 'unknown']) {
    const env = makeEnv();
    rejects(env, makeBody({type}), '非主请求 ' + JSON.stringify(type), '非主请求');
  }
  for (const marker of [
    {_kami_background_task: 'summary'},
    {_kami_native_probe: 'probe-1'},
    {should_silence: true},
  ]) {
    const env = makeEnv();
    rejects(env, makeBody(marker), '后台标记 ' + JSON.stringify(marker), '后台请求');
  }
  const env = makeEnv({bg: true});
  rejects(env, makeBody(), '宿主后台开关开启', '后台请求');
  env.host.__kamiBgRawActive = '';
  const body = makeBody();
  eq(env.session.apply(body), true, '后台结束后的主请求正常写入');
  ok(ID_RE.test(sid(body)), '后台结束后的编号合法');
}

/* 11. 状态跟随真实配置、开关和最近请求 */
{
  const env = makeEnv();
  env.state.on = false;
  let st = env.session.status();
  eq(st, {supported: false, route: 'disabled', note: '缓存会话保持已关闭'}, '关闭开关状态');
  let body = makeBody();
  rejects(env, body, '关闭开关不改请求');

  env.state.on = true;
  env.state.enabledThrows = true;
  st = env.session.status();
  eq(st.supported, false, '开关读取抛错时不启用');
  eq(st.route, 'disabled', '开关抛错的路由');
  rejects(env, body, '开关读取抛错时不改请求');

  const noCtx = makeEnv({ctx: null});
  st = noCtx.session.status();
  eq(st, {supported: false, route: 'unavailable', note: '读不到酒馆连接设置'}, '拿不到上下文状态');
  rejects(noCtx, makeBody(), '拿不到上下文不改请求');

  const noChat = makeEnv({ctxOptions: {chatId: '', currentChatId: ''}, storage: 'missing'});
  st = noChat.session.status();
  eq(st.supported, true, '连接可支持但尚无聊天');
  ok(st.note.includes('进入聊天后生效'), '没有聊天时提示等待进入聊天');
  rejects(noChat, makeBody(), '无法确定聊天时不写入');

  env.state.enabledThrows = false;
  st = env.session.status();
  eq(st.supported, true, '恢复开关后可用');
  ok(st.note.includes('已就绪'), '恢复开关后提示就绪');
  const noStorage = makeEnv({storage: 'missing'});
  ok(noStorage.session.status().note.includes('仅当前页面有效'), '没有会话存储时在就绪状态说明仅当前页面有效');

  body = makeBody();
  eq(env.session.apply(body), true, '正常主请求');
  ok(env.session.status().note.includes('已生效'), '成功状态');
  env.state.ctx = makeCtx({chatId: 'another-chat'});
  st = env.session.status();
  ok(st.note.includes('已就绪'), '切聊天后不冒称当前聊天已生效');

  const viaFn = makeEnv({
    ctxOptions: {chatId: '', currentChatId: 'chat-from-function'},
    ctx: undefined,
  });
  const fnCtx = makeCtx({chatId: ''});
  fnCtx.getCurrentChatId = () => 'chat-from-function';
  viaFn.state.ctx = fnCtx;
  st = viaFn.session.status();
  ok(st.note.includes('已就绪'), 'chatId 为空时可从 getCurrentChatId 取得聊天范围');
  body = makeBody();
  eq(viaFn.session.apply(body), true, '使用 getCurrentChatId 的聊天编号');
  ok(ID_RE.test(sid(body)), '后备聊天编号可正常写入');

  const fallbackSettings = makeEnv({ctx: null, settings: makeCtx().chatCompletionSettings});
  st = fallbackSettings.session.status();
  eq(st.supported, true, '上下文中无设置时回退 host.oai_settings');
  eq(fallbackSettings.session.status().route, 'custom-openrouter', '回退设置的官方路由');
}

/* 12. 本地存储不落聊天名与密钥，只保存随机编号 */
{
  const secretChat = '很私密的聊天名-0420';
  const secretKey = 'sk-super-secret-key';
  const secretContext = '这段正文绝不能写进会话编号';
  const ctx = makeCtx({chatId: secretChat, charId: 'char-secret', chat: [{is_user: true, mes: secretContext}]});
  ctx.chatCompletionSettings.proxy_password = secretKey;
  ctx.chatCompletionSettings.custom_include_headers = 'Authorization: Bearer ' + secretKey;
  const env = makeEnv({ctx});
  const body = makeBody();
  eq(env.session.apply(body), true, '隐私范围测试写入');
  const id = sid(body);
  const stored = Array.from(env.map.entries()).map(([k, v]) => k + '=' + v).join('\n');
  ok(!stored.includes(secretChat), '会话存储键值不含聊天名');
  ok(!stored.includes('char-secret'), '会话存储键值不含角色标识');
  ok(!stored.includes(secretKey), '会话存储键值不含密钥');
  ok(!stored.includes(secretContext), '会话存储键值不含聊天正文');
  eq(env.map.size, 1, '一份范围只存一个编号');
  eq(Array.from(env.map.values())[0], id, '存储值就是匿名随机编号');
  const injected = body.custom_include_body;
  ok(!injected.includes(secretChat) && !injected.includes(secretKey) && !injected.includes(secretContext), '写进请求的只有随机编号');
  ok(injected.endsWith('session_id: "' + id + '"'), '注入字段只有 session_id');
  ok(!/(private|secret|私密|chat-A|char-1)/i.test(id), '编号不编码聊天范围');

  // 同一聊天再应用一次不得重复追加或改动原字段。
  const again = makeBody({custom_include_body: injected});
  rejects(env, again, '二次处理已注入的请求体', '已有会话标识');
  eq(injected.match(/session_id/g).length, 1, '只出现一个 session_id');
}

console.log('缓存会话保持：' + passed + ' 项通过；未发网络请求=' + (networkCalls === 0));
