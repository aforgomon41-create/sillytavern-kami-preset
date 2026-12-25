/* 卡密统一变量中枢（领域模块三态注册表 + 主模型标签入库 + 上下文注入聚合 + 领域 API）：
 * - 四大模块：characters（角色档案）/ threads（暗线时钟）/ scene（场景时钟）/ illustration（插图与衣柜）
 * - 每个模块统一支持三态：'off'（关闭） / 'inline'（随正文直出） / 'postproc'（统一二次处理）
 * - 托管权威 solveCustomSource 配置，并平滑继承旧 kami-nai-store-v1 中的值
 * - 零外部依赖，行首 export，供 55-变量.js 内联与 Node 离线单测共用。 */

export var KAMI_VAR_MODULE_IDS = ['characters', 'threads', 'scene', 'illustration'];
export var KAMI_VAR_MODES = ['off', 'inline', 'postproc'];

export var KAMI_VAR_MODULES = {
  characters: {
    id: 'characters',
    label: '角色档案',
    defaultMode: 'inline',
    primaryPromptId: '3ef16a01-56ce-4c5a-ba6c-4310361bbdda',
    companionPromptIds: ['b4d90a34-14e3-41ed-b13a-69e573fcb60e']
  },
  threads: {
    id: 'threads',
    label: '暗线时钟',
    defaultMode: 'off',
    primaryPromptId: 'prompt_kami_world_threads_task',
    companionPromptIds: ['prompt_kami_world_threads_think']
  },
  scene: {
    id: 'scene',
    label: '场景时钟',
    defaultMode: 'inline',
    primaryPromptId: 'prompt_kami_scene_clock',
    companionPromptIds: []
  },
  illustration: {
    id: 'illustration',
    label: '插图与衣柜',
    defaultMode: 'off',
    primaryPromptId: 'prompt_1789310982400_v7fihu3',
    companionPromptIds: []
  }
};

function vhTrim(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function vhIsObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function vhNormMode(v, fallback) {
  return KAMI_VAR_MODES.indexOf(v) >= 0 ? v : (fallback || 'off');
}
function vhFloorKeyOf(msg, idx) {
  var swipeId = (msg && typeof msg.swipe_id === 'number' && Number.isFinite(msg.swipe_id)) ? Math.floor(msg.swipe_id) : 0;
  return 'f' + idx + '_s' + swipeId;
}
function vhHasAnySceneField(obj) {
  if (!vhIsObj(obj)) { return false; }
  var keys = Object.keys(obj);
  for (var i = 0; i < keys.length; i++) {
    if (vhTrim(obj[keys[i]])) { return true; }
  }
  return false;
}

export function extractSceneStateBlock(rawText) {
  var s = String(rawText === undefined || rawText === null ? '' : rawText);
  if (!s || s.indexOf('scene_state') < 0) { return null; }
  s = s
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<nyaruko_think>[\s\S]*?<\/nyaruko_think>/gi, '');
  var re = /<scene_state(?:\s[^<>]*)?>([\s\S]*?)<\/scene_state>/gi;
  var m, last = null;
  while ((m = re.exec(s)) !== null) { last = m[1]; }
  if (!last) { return null; }
  var inner = vhTrim(last);
  if (!inner || inner.length > 4000) { return null; }
  inner = inner.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  var parsed;
  try { parsed = JSON.parse(inner); } catch (e) { return null; }
  if (!vhIsObj(parsed)) { return null; }
  var norm = typeof normalizeSceneState === 'function' ? normalizeSceneState(parsed, null) : parsed;
  return vhHasAnySceneField(norm) ? norm : null;
}

function vhDefaultModes() {
  var out = {};
  for (var i = 0; i < KAMI_VAR_MODULE_IDS.length; i++) {
    var id = KAMI_VAR_MODULE_IDS[i];
    out[id] = KAMI_VAR_MODULES[id].defaultMode;
  }
  return out;
}

export function createKamiVarsHub(env) {
  env = env || {};
  var host = env.host || (typeof window !== 'undefined' ? window : globalThis);
  var solve = env.solve || null;
  var presetSync = env.presetSync || null;
  var contextFn = env.context || function () { return null; };
  var readVars = env.readVariables || function () { return {}; };
  var writeVars = env.writeVariables || function () { };
  var getLs = typeof env.localStorage === 'function'
    ? env.localStorage
    : function () { return env.localStorage || (host && host.localStorage) || null; };
  var onChanged = env.onChanged || function () { };
  var onIllustrationModeChange = typeof env.onIllustrationModeChange === 'function' ? env.onIllustrationModeChange : null;
  var onNarrativeUpdated = typeof env.onNarrativeUpdated === 'function' ? env.onNarrativeUpdated : function () { };
  var syncInlineScene = !!env.syncInlineScene;
  var log = typeof env.log === 'function' ? env.log : function () { };
  var STORAGE_KEY = 'kami-vars';
  var disposed = false;

  var mkStore = env.createLocalStore || (typeof createKamiLocalStore === 'function' ? createKamiLocalStore : null);
  var store = mkStore ? mkStore({
    host: host,
    localStorage: getLs,
    namespace: 'vars',
    varKey: STORAGE_KEY,
    readVariables: readVars,
    writeVariables: writeVars,
    onScopeChange: function () { if (!disposed) { syncFromScope(); } }
  }) : null;

  function readLegacySolveSource(sc) {
    var ls = getLs();
    if (!ls) { return ''; }
    var tryScopes = sc && sc !== 'local' ? [sc, 'local'] : ['local'];
    for (var i = 0; i < tryScopes.length; i++) {
      try {
        var raw = ls.getItem('kami-nai-store-v1:' + encodeURIComponent(tryScopes[i]));
        if (!raw) { continue; }
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.solveCustomSource === 'string' && vhTrim(parsed.solveCustomSource)) {
          return vhTrim(parsed.solveCustomSource);
        }
      } catch (e) { }
    }
    return '';
  }

  function defaultState() {
    return {
      schemaVersion: 1,
      modes: vhDefaultModes(),
      solveCustomSource: '',
      forceInjectNarrative: false
    };
  }

  function loadState() {
    var d = defaultState();
    var all = readVars() || {};
    var saved = store ? (store.load().data) : all[STORAGE_KEY];
    var migratedSource = false;
    if (vhIsObj(saved)) {
      if (vhIsObj(saved.modes)) {
        for (var i = 0; i < KAMI_VAR_MODULE_IDS.length; i++) {
          var id = KAMI_VAR_MODULE_IDS[i];
          if (saved.modes[id] !== undefined) {
            d.modes[id] = vhNormMode(saved.modes[id], KAMI_VAR_MODULES[id].defaultMode);
          }
        }
      }
      if (typeof saved.solveCustomSource === 'string') {
        d.solveCustomSource = vhTrim(saved.solveCustomSource);
      }
      if (typeof saved.forceInjectNarrative === 'boolean') {
        d.forceInjectNarrative = saved.forceInjectNarrative;
      }
    }
    if (!d.solveCustomSource) {
      var legacySrc = readLegacySolveSource(store ? store.getScope() : 'local');
      if (legacySrc) {
        d.solveCustomSource = legacySrc;
        migratedSource = true;
      }
    }
    d._migratedSource = migratedSource;
    return d;
  }

  var state = loadState();
  var didMigrateSource = !!state._migratedSource;
  delete state._migratedSource;

  var subs = [];
  var threadSubs = [];
  var sceneSubs = [];
  var ingestedCharSigs = new Set();
  var ingestedThreadSigs = new Set();
  var ingestedSceneSigs = new Set();

  function emitList(arr) {
    var list = arr.slice();
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
  }
  function notify() {
    emitList(subs);
    emitList(threadSubs);
    emitList(sceneSubs);
    try { onChanged(); } catch (e) { }
    try {
      if (host && host.document && typeof host.CustomEvent === 'function') {
        host.document.dispatchEvent(new host.CustomEvent('kami:vars-changed', { detail: { modes: Object.assign({}, state.modes) } }));
      }
    } catch (e) { }
  }

  var unsubSolve = (solve && typeof solve.subscribe === 'function') ? solve.subscribe(function () {
    if (!disposed) {
      emitList(subs);
      emitList(threadSubs);
      emitList(sceneSubs);
      try { onChanged(); } catch (e) { }
    }
  }) : null;

  function buildPayload() {
    return {
      schemaVersion: 1,
      modes: Object.assign({}, state.modes),
      solveCustomSource: state.solveCustomSource,
      forceInjectNarrative: !!state.forceInjectNarrative
    };
  }
  function save(opts) {
    if (disposed) { return; }
    var payload = buildPayload();
    if (store) {
      store.save(payload, opts);
      return;
    }
    var all = readVars() || {};
    all[STORAGE_KEY] = payload;
    writeVars(all);
  }
  if (didMigrateSource) {
    save({ silentDirty: true });
  }

  function syncFromScope() {
    if (!store || disposed) { return; }
    if (!store.isDirty()) {
      var local = store.readLocal();
      if (local && local.data && typeof local.data === 'object' && local.ts > store.getLoadedTs()) {
        var next = loadState();
        delete next._migratedSource;
        state.modes = next.modes;
        state.solveCustomSource = next.solveCustomSource;
        state.forceInjectNarrative = next.forceInjectNarrative;
        save({ silentDirty: true });
        notify();
      }
    } else {
      save({ localOnly: true, silentDirty: true });
    }
  }
  function setScope(nextScope) {
    if (!store) { return; }
    var prev = store.setScope(nextScope);
    if (prev !== store.getScope()) { syncFromScope(); }
  }

  function presetEnabledOf(mod) {
    if (!presetSync || !mod || !mod.primaryPromptId) { return null; }
    try {
      if (typeof presetSync.isPromptEnabled === 'function') {
        var r = presetSync.isPromptEnabled(mod.primaryPromptId);
        return (r === true || r === false) ? r : null;
      }
      if (mod.id === 'characters' && typeof presetSync.isCharArchiveEnabled === 'function') {
        return !!presetSync.isCharArchiveEnabled();
      }
      if (mod.id === 'threads' && typeof presetSync.isWorldThreadsEnabled === 'function') {
        return !!presetSync.isWorldThreadsEnabled();
      }
      if (mod.id === 'illustration' && typeof presetSync.isText2ImgEnabled === 'function') {
        return !!presetSync.isText2ImgEnabled();
      }
    } catch (e) { }
    return null;
  }

  function syncFromPreset() {
    if (disposed || !presetSync) { return false; }
    var changed = false;
    for (var i = 0; i < KAMI_VAR_MODULE_IDS.length; i++) {
      var id = KAMI_VAR_MODULE_IDS[i];
      var mod = KAMI_VAR_MODULES[id];
      var on = presetEnabledOf(mod);
      if (on === null) { continue; }
      var cur = state.modes[id];
      if (on && cur !== 'inline') {
        /* 预设里直接打开了直出条目 → 自动切回 inline */
        state.modes[id] = 'inline';
        changed = true;
        if (id === 'illustration' && onIllustrationModeChange) {
          try { onIllustrationModeChange('inline'); } catch (e) { }
        }
      } else if (!on && cur === 'inline') {
        /* 预设里手动关掉了直出条目 → 从 inline 变为 off（postproc 状态下条目本就关着，不动！） */
        state.modes[id] = 'off';
        changed = true;
      }
    }
    if (changed) { save(); notify(); }
    return changed;
  }

  function getModes() { return Object.assign({}, state.modes); }
  function getModuleMode(id) {
    return KAMI_VAR_MODULES[id] ? vhNormMode(state.modes[id], KAMI_VAR_MODULES[id].defaultMode) : 'off';
  }
  function getPostProcEnabledModules() {
    var out = [];
    for (var i = 0; i < KAMI_VAR_MODULE_IDS.length; i++) {
      var id = KAMI_VAR_MODULE_IDS[i];
      if (state.modes[id] === 'postproc') { out.push(id); }
    }
    return out;
  }

  function setModuleMode(id, mode, opts) {
    if (!KAMI_VAR_MODULES[id] || KAMI_VAR_MODES.indexOf(mode) < 0) {
      return { ok: false, msg: '无效的模块或模式' };
    }
    opts = opts || {};
    var mod = KAMI_VAR_MODULES[id];
    var prev = state.modes[id];
    if (prev === mode && !opts.force) { return { ok: true, mode: mode, changed: false }; }
    state.modes[id] = mode;
    if (!opts.skipPreset && presetSync && typeof presetSync.setPromptEnabled === 'function' && mod.primaryPromptId) {
      var wantOn = mode === 'inline';
      try { presetSync.setPromptEnabled(mod.primaryPromptId, wantOn); } catch (e) { }
    }
    if (id === 'illustration' && !opts.skipIllustSync && onIllustrationModeChange) {
      try { onIllustrationModeChange(mode); } catch (e) { }
    }
    save();
    notify();
    return { ok: true, mode: mode, prev: prev, changed: prev !== mode };
  }

  function getSolveCustomSource() { return state.solveCustomSource || ''; }
  function setSolveCustomSource(url) {
    var next = vhTrim(url);
    if (next === state.solveCustomSource) { return next; }
    state.solveCustomSource = next;
    save();
    notify();
    return next;
  }
  function setForceInjectNarrative(val) {
    var next = !!val;
    if (next === state.forceInjectNarrative) { return next; }
    state.forceInjectNarrative = next;
    save();
    notify();
    return next;
  }

  function resolveLatestAiIndex(chat, mesIndex) {
    if (!Array.isArray(chat) || !chat.length) { return -1; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < chat.length) ? mesIndex : (chat.length - 1);
    while (idx >= 0 && chat[idx] && (chat[idx].is_user || chat[idx].is_system)) { idx--; }
    return (idx >= 0 && chat[idx]) ? idx : -1;
  }

  async function ingestMainCharSetting(mesIndex) {
    if (disposed || typeof extractCharSettingBlock !== 'function' || typeof sanitizeMainNarrativeSolveOps !== 'function') {
      return { ok: false, skipped: true };
    }
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, skipped: true }; }
    var idx = resolveLatestAiIndex(ctx.chat, mesIndex);
    if (idx < 0) { return { ok: false, skipped: true }; }
    var msg = ctx.chat[idx];
    var block = extractCharSettingBlock(msg.mes || '');
    if (!block) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = vhFloorKeyOf(msg, idx);
    var sig = chatId + ':' + fk + ':' + block;
    if (ingestedCharSigs.has(sig)) { return { ok: true, dedup: true }; }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready()) { return { ok: false, offline: true }; }
    var existingNarr = solve.getNarrativeCharacters ? solve.getNarrativeCharacters() : {};
    var existingVis = solve.getVisualCharacters ? solve.getVisualCharacters() : {};
    var cleaned = sanitizeMainNarrativeSolveOps(block, { existingNarrative: existingNarr, existingVisual: existingVis });
    if (!cleaned.ok || !cleaned.ops.length) {
      if (cleaned.ok || cleaned.legacy) { ingestedCharSigs.add(sig); }
      return { ok: cleaned.ok, legacy: !!cleaned.legacy, opsCount: 0, warnings: cleaned.warnings };
    }
    ingestedCharSigs.add(sig);
    try {
      await solve.submitOps(cleaned.ops);
    } catch (err) {
      ingestedCharSigs.delete(sig);
      return { ok: false, error: (err && err.message) || String(err) };
    }
    try { onNarrativeUpdated(cleaned.touchedIds); } catch (e) { }
    notify();
    return { ok: true, opsCount: cleaned.ops.length, touchedIds: cleaned.touchedIds, warnings: cleaned.warnings };
  }

  async function ingestMainWorldThreads(mesIndex) {
    if (disposed || typeof extractWorldThreadsBlocks !== 'function' || typeof sanitizeMainWorldThreadBlocks !== 'function') {
      return { ok: false, skipped: true };
    }
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, skipped: true }; }
    var idx = resolveLatestAiIndex(ctx.chat, mesIndex);
    if (idx < 0) { return { ok: false, skipped: true }; }
    var msg = ctx.chat[idx];
    var blocks = extractWorldThreadsBlocks(msg.mes || '');
    if (!blocks.length) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = vhFloorKeyOf(msg, idx);
    var sig = JSON.stringify([chatId, fk, blocks]);
    if (ingestedThreadSigs.has(sig)) { return { ok: true, dedup: true }; }
    function stillCurrent() {
      var current = contextFn();
      if (disposed || !current || (current.chatId || '') !== chatId || !Array.isArray(current.chat)) { return false; }
      var last = resolveLatestAiIndex(current.chat, -1);
      var now = current.chat[idx];
      return last === idx && now && vhFloorKeyOf(now, idx) === fk
        && JSON.stringify([chatId, fk, extractWorldThreadsBlocks(now.mes || '')]) === sig;
    }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready()) { return { ok: false, offline: true }; }
    if (!stillCurrent()) { return { ok: false, skipped: true }; }
    if (ingestedThreadSigs.has(sig)) { return { ok: true, dedup: true }; }
    var existingThreads = solve.getNarrativeThreads ? solve.getNarrativeThreads() : {};
    var cleaned = sanitizeMainWorldThreadBlocks(blocks, { existingThreads: existingThreads, parseOperations: solve.parseOperations });
    if (!cleaned.ok || !cleaned.ops.length) {
      return { ok: cleaned.ok, opsCount: 0, warnings: cleaned.warnings };
    }
    ingestedThreadSigs.add(sig);
    try {
      await solve.submitOps(cleaned.ops);
      if (!stillCurrent()) { return { ok: false, skipped: true }; }
      var actual = solve.getNarrativeThreads ? solve.getNarrativeThreads() : {};
      var missed = cleaned.touchedIds.filter(function (id) {
        var want = cleaned.expected[id], got = actual[id];
        if (!want) { return Object.prototype.hasOwnProperty.call(actual, id); }
        return !got || Object.keys(want).some(function (key) {
          return JSON.stringify(got[key]) !== JSON.stringify(want[key]);
        });
      });
      if (missed.length) {
        if (missed.length === cleaned.touchedIds.length && JSON.stringify(actual) === JSON.stringify(existingThreads)) {
          ingestedThreadSigs.delete(sig);
        }
        return { ok: false, error: '暗线写入后未对齐：' + missed.join('、'), warnings: cleaned.warnings };
      }
    } catch (err) {
      ingestedThreadSigs.delete(sig);
      return { ok: false, error: (err && err.message) || String(err) };
    }
    notify();
    return { ok: true, opsCount: cleaned.ops.length, touchedIds: cleaned.touchedIds, warnings: cleaned.warnings };
  }

  async function ingestMainSceneState(mesIndex, opts) {
    if (disposed) { return { ok: false, skipped: true }; }
    var force = !!(opts && opts.force);
    if (!force && (!syncInlineScene || state.modes.scene !== 'inline')) {
      return { ok: true, skipped: true };
    }
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, skipped: true }; }
    var idx = resolveLatestAiIndex(ctx.chat, mesIndex);
    if (idx < 0) { return { ok: false, skipped: true }; }
    var msg = ctx.chat[idx];
    var parsed = extractSceneStateBlock(msg.mes || '');
    if (!parsed) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = vhFloorKeyOf(msg, idx);
    var sig = JSON.stringify([chatId, fk, parsed]);
    if (ingestedSceneSigs.has(sig)) { return { ok: true, dedup: true }; }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready() || typeof solve.setFloorScene !== 'function') { return { ok: false, offline: true }; }
    ingestedSceneSigs.add(sig);
    try {
      await solve.setFloorScene(fk, parsed, { updateCurrent: idx === resolveLatestAiIndex(ctx.chat, -1) });
    } catch (err) {
      ingestedSceneSigs.delete(sig);
      return { ok: false, error: (err && err.message) || String(err) };
    }
    notify();
    return { ok: true, floorKey: fk, scene: parsed };
  }

  async function ingestAssistantMessage(mesIndex) {
    var rChar = await ingestMainCharSetting(mesIndex);
    var rThread = await ingestMainWorldThreads(mesIndex);
    var rScene = syncInlineScene ? await ingestMainSceneState(mesIndex) : { ok: true, skipped: true };
    if (rThread && rThread.error) { log('暗线写入失败：' + rThread.error); }
    return { characters: rChar, threads: rThread, scene: rScene };
  }

  function getPromptInjections() {
    var empty = { charBlock: '', threadBlock: '', sceneBlock: '', blocks: [], stripTags: [] };
    if (!solve || !solve.ready()) { return empty; }
    var charOn = state.modes.characters !== 'off' || !!state.forceInjectNarrative;
    var threadOn = state.modes.threads !== 'off';
    var sceneOn = state.modes.scene === 'postproc';
    var charBlock = (charOn && typeof solve.formatNarrativeContext === 'function') ? solve.formatNarrativeContext() : '';
    var threadBlock = (threadOn && typeof solve.formatThreadsContext === 'function') ? solve.formatThreadsContext() : '';
    var sceneBlock = (sceneOn && typeof solve.formatSceneContext === 'function') ? solve.formatSceneContext() : '';
    var blocks = [];
    var stripTags = [];
    if (charBlock) { blocks.push(charBlock); stripTags.push('char_setting'); }
    if (threadBlock) { blocks.push(threadBlock); stripTags.push('world_threads'); }
    if (sceneBlock) { blocks.push(sceneBlock); }
    return {
      charBlock: charBlock,
      threadBlock: threadBlock,
      sceneBlock: sceneBlock,
      blocks: blocks,
      stripTags: stripTags
    };
  }

  function solveStatus() {
    return solve && typeof solve.status === 'function'
      ? solve.status()
      : { phase: 'offline', ready: false, dirty: false, mode: 'none', version: '', schemaVersion: 3, hasLegacyData: false, error: 'SOLVE 未挂载', characterCount: 0, threadCount: 0, outfitCount: 0 };
  }

  var threadsApiCache = null;
  function threadsApi() {
    if (threadsApiCache) { return threadsApiCache; }
    threadsApiCache = {
      enabled: function () { return state.modes.threads !== 'off'; },
      mode: function () { return state.modes.threads; },
      solveStatus: solveStatus,
      list: function () {
        if (!solve || !solve.ready() || typeof solve.getNarrativeThreads !== 'function') { return []; }
        var raw = solve.getNarrativeThreads() || {};
        var keys = Object.keys(raw);
        var out = [];
        for (var i = 0; i < keys.length; i++) {
          var id = keys[i];
          var t = raw[id];
          if (!t || typeof t !== 'object') { continue; }
          var maxRaw = Number(t.maxSteps);
          var maxSteps = Number.isFinite(maxRaw) ? Math.max(2, Math.min(8, Math.round(maxRaw))) : 4;
          var progRaw = Number(t.progress);
          var progress = Number.isFinite(progRaw) ? Math.max(0, Math.min(maxSteps, Math.round(progRaw))) : 0;
          var st = t.status === 'dormant' || t.status === 'resolved' ? t.status : 'active';
          var vis = t.visibility === 'known' ? 'known' : 'hidden';
          out.push({
            id: id,
            title: String(t.title || id),
            actor: String(t.actor || ''),
            status: st,
            progress: progress,
            maxSteps: maxSteps,
            stage: String(t.stage || ''),
            trigger: String(t.trigger || ''),
            visibility: vis
          });
        }
        var rank = { active: 0, dormant: 1, resolved: 2 };
        out.sort(function (a, b) {
          if (a.status !== b.status) { return rank[a.status] - rank[b.status]; }
          return (b.progress / b.maxSteps) - (a.progress / a.maxSteps);
        });
        return out;
      },
      upsert: function (id, data) {
        if (!solve || !solve.ready() || typeof solve.upsertThread !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.upsertThread(id, data).then(function (r) { emitList(threadSubs); return r; });
      },
      step: function (id, delta) {
        if (!solve || !solve.ready() || typeof solve.stepThread !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.stepThread(id, delta).then(function (r) { emitList(threadSubs); return r; });
      },
      remove: function (id) {
        if (!solve || !solve.ready() || typeof solve.removeThread !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.removeThread(id).then(function (r) { emitList(threadSubs); return r; });
      },
      subscribe: function (fn) {
        if (typeof fn !== 'function') { return function () { }; }
        threadSubs.push(fn);
        return function () { threadSubs = threadSubs.filter(function (x) { return x !== fn; }); };
      }
    };
    return threadsApiCache;
  }

  var sceneApiCache = null;
  function sceneApi() {
    if (sceneApiCache) { return sceneApiCache; }
    sceneApiCache = {
      enabled: function () { return state.modes.scene !== 'off'; },
      mode: function () { return state.modes.scene; },
      getCurrent: function () {
        return (solve && solve.ready() && typeof solve.getSceneCurrent === 'function')
          ? solve.getSceneCurrent()
          : null;
      },
      getFloor: function (floorKey) {
        return (solve && solve.ready() && typeof solve.getFloorScene === 'function')
          ? solve.getFloorScene(floorKey)
          : null;
      },
      setFloor: function (floorKey, patch, opts) {
        if (!solve || !solve.ready() || typeof solve.setFloorScene !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.setFloorScene(floorKey, patch, opts).then(function (r) { emitList(sceneSubs); return r; });
      },
      subscribe: function (fn) {
        if (typeof fn !== 'function') { return function () { }; }
        sceneSubs.push(fn);
        return function () { sceneSubs = sceneSubs.filter(function (x) { return x !== fn; }); };
      }
    };
    return sceneApiCache;
  }

  var charactersApiCache = null;
  function charactersApi() {
    if (charactersApiCache) { return charactersApiCache; }
    charactersApiCache = {
      list: function () {
        return (solve && solve.ready() && typeof solve.getAllCharacters === 'function') ? solve.getAllCharacters() : [];
      },
      upsert: function (id, narrative, visual, meta) {
        if (!solve || !solve.ready() || typeof solve.upsertCharacter !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.upsertCharacter(id, narrative, visual, meta);
      },
      remove: function (id) {
        if (!solve || !solve.ready() || typeof solve.removeCharacter !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.removeCharacter(id);
      }
    };
    return charactersApiCache;
  }

  var outfitsApiCache = null;
  function outfitsApi() {
    if (outfitsApiCache) { return outfitsApiCache; }
    outfitsApiCache = {
      list: function () {
        return (solve && solve.ready() && typeof solve.getVisualOutfits === 'function') ? solve.getVisualOutfits() : {};
      },
      folders: function () {
        return (solve && solve.ready() && typeof solve.getVisualFolders === 'function')
          ? solve.getVisualFolders()
          : { characters: [], outfits: [] };
      },
      upsert: function (id, outfit) {
        if (!solve || !solve.ready() || typeof solve.upsertOutfit !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.upsertOutfit(id, outfit);
      },
      remove: function (id) {
        if (!solve || !solve.ready() || typeof solve.removeOutfit !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.removeOutfit(id);
      }
    };
    return outfitsApiCache;
  }

  function reconnect() {
    if (!solve || typeof solve.connect !== 'function') { return Promise.resolve(false); }
    return solve.connect();
  }

  return {
    solve: solve,
    modules: KAMI_VAR_MODULES,
    getModes: getModes,
    getModuleMode: getModuleMode,
    getPostProcEnabledModules: getPostProcEnabledModules,
    setModuleMode: setModuleMode,
    syncFromPreset: syncFromPreset,
    getSolveCustomSource: getSolveCustomSource,
    setSolveCustomSource: setSolveCustomSource,
    getForceInjectNarrative: function () { return !!state.forceInjectNarrative; },
    setForceInjectNarrative: setForceInjectNarrative,
    ingestMainCharSetting: ingestMainCharSetting,
    ingestMainWorldThreads: ingestMainWorldThreads,
    ingestMainSceneState: ingestMainSceneState,
    ingestAssistantMessage: ingestAssistantMessage,
    getPromptInjections: getPromptInjections,
    getNarrativeInjection: function () { return getPromptInjections().charBlock; },
    getThreadsInjection: function () { return getPromptInjections().threadBlock; },
    getSceneInjection: function () { return getPromptInjections().sceneBlock; },
    status: solveStatus,
    reconnect: reconnect,
    threadsApi: threadsApi,
    sceneApi: sceneApi,
    charactersApi: charactersApi,
    outfitsApi: outfitsApi,
    setScope: setScope,
    subscribe: function (fn) {
      if (typeof fn !== 'function') { return function () { }; }
      subs.push(fn);
      return function () { subs = subs.filter(function (x) { return x !== fn; }); };
    },
    shutdown: function () {
      disposed = true;
      if (unsubSolve) { try { unsubSolve(); } catch (e) { } unsubSolve = null; }
      if (store) { try { store.dispose(); } catch (e) { } }
      subs = [];
      threadSubs = [];
      sceneSubs = [];
    }
  };
}
