/* 卡密统一变量中枢（Schema v5 · 5 主干三态 + 3 强依附角色切片 + 一键风格预设 + 防剧透开关）：
 * - 五大主干模块：characters（角色档案）/ threads（剧情暗线）/ world（统一世界志）/ scene（场景时钟）/ illustration（插图与衣柜）
 * - 每个主干支持三态：'off'（关闭·SOLVE原生模块休眠） / 'inline'（随正文直出） / 'postproc'（统一二次处理）
 * - 三大角色强依附切片（parent:'characters'，无独立三态）：char_score（好感数值）/ char_rpg（通用语义容器）/ char_nsfw（轻叙事亲密域）
 * - 自动联动：共享算子说明条目（prompt_kami_solve_ops_protocol）与伴生推理工具随 inline 状态自动启停
 * - 零外部依赖，行首 export，供 55-变量.js 内联与 Node 离线单测共用。 */

export var KAMI_VAR_MODULE_IDS = ['characters', 'threads', 'world', 'scene', 'illustration'];
export var KAMI_VAR_MODES = ['off', 'inline', 'postproc'];
export var KAMI_SOLVE_OP_MODULE_IDS = ['characters', 'threads', 'world'];
export var KAMI_CHAR_SLICE_IDS = ['char_score', 'char_rpg', 'char_nsfw'];
export var KAMI_SOLVE_PROTOCOL_PROMPT_ID = 'prompt_kami_solve_ops_protocol';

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
    label: '剧情暗线',
    defaultMode: 'inline',
    primaryPromptId: 'prompt_kami_world_threads_task',
    companionPromptIds: ['prompt_kami_world_threads_think']
  },
  world: {
    id: 'world',
    label: '世界志',
    defaultMode: 'inline',
    primaryPromptId: 'prompt_kami_world_codex_task',
    companionPromptIds: []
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

export var KAMI_CHAR_SLICE_DEFAULTS = {
  char_score: true,
  char_rpg: false,
  char_nsfw: false
};

export var KAMI_VAR_PRESETS = {
  light: {
    id: 'light',
    label: '轻叙事',
    modes: { scene: 'inline', characters: 'inline', threads: 'off', world: 'inline', illustration: 'off' },
    slices: { char_score: true, char_rpg: false, char_nsfw: false }
  },
  living: {
    id: 'living',
    label: '活世界·推荐',
    modes: { scene: 'inline', characters: 'inline', threads: 'inline', world: 'inline', illustration: 'off' },
    slices: { char_score: true, char_rpg: false, char_nsfw: false }
  },
  adventure: {
    id: 'adventure',
    label: '冒险数值',
    modes: { scene: 'inline', characters: 'inline', threads: 'inline', world: 'inline', illustration: 'off' },
    slices: { char_score: true, char_rpg: true, char_nsfw: false }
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
    var v = obj[keys[i]];
    if (Array.isArray(v) ? v.length > 0 : !!vhTrim(v)) { return true; }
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

function vhStripToonSection(toon, sectionName) {
  if (!toon || !sectionName) { return toon; }
  var lines = String(toon).split('\n');
  var out = [];
  var skipping = false;
  var headerRe = new RegExp('^' + sectionName + '(?:\\s*:|\\s*\\[|\\s*\\{|$)');
  for (var i = 0; i < lines.length; i++) {
    var ln = lines[i];
    var isTop = ln.length > 0 && ln.charAt(0) !== ' ' && ln.charAt(0) !== '\t';
    if (isTop) {
      skipping = headerRe.test(ln);
    }
    if (!skipping) { out.push(ln); }
  }
  return out.join('\n').trim();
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
      schemaVersion: 3,
      modes: vhDefaultModes(),
      slices: Object.assign({}, KAMI_CHAR_SLICE_DEFAULTS),
      spoilerMode: true,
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
      if (vhIsObj(saved.slices)) {
        for (var si = 0; si < KAMI_CHAR_SLICE_IDS.length; si++) {
          var sid = KAMI_CHAR_SLICE_IDS[si];
          if (typeof saved.slices[sid] === 'boolean') {
            d.slices[sid] = saved.slices[sid];
          }
        }
      }
      if (typeof saved.spoilerMode === 'boolean') {
        d.spoilerMode = saved.spoilerMode;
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
  var worldSubs = [];
  var sceneSubs = [];
  var ingestedVarsSigs = new Set();
  var ingestedSceneSigs = new Set();

  function emitList(arr) {
    var list = arr.slice();
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
  }
  function notify() {
    emitList(subs);
    emitList(threadSubs);
    emitList(worldSubs);
    emitList(sceneSubs);
    try { onChanged(); } catch (e) { }
    try {
      if (host && host.document && typeof host.CustomEvent === 'function') {
        host.document.dispatchEvent(new host.CustomEvent('kami:vars-changed', { detail: { modes: Object.assign({}, state.modes), slices: Object.assign({}, state.slices) } }));
      }
    } catch (e) { }
  }

  var unsubSolve = (solve && typeof solve.subscribe === 'function') ? solve.subscribe(function () {
    if (!disposed) {
      emitList(subs);
      emitList(threadSubs);
      emitList(worldSubs);
      emitList(sceneSubs);
      try { onChanged(); } catch (e) { }
    }
  }) : null;

  function buildPayload() {
    return {
      schemaVersion: 3,
      modes: Object.assign({}, state.modes),
      slices: Object.assign({}, state.slices),
      spoilerMode: !!state.spoilerMode,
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
        state.slices = next.slices;
        state.spoilerMode = next.spoilerMode;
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

  function getInlineSolveModules() {
    var out = [];
    for (var i = 0; i < KAMI_SOLVE_OP_MODULE_IDS.length; i++) {
      var id = KAMI_SOLVE_OP_MODULE_IDS[i];
      if (state.modes[id] === 'inline') { out.push(id); }
    }
    return out;
  }

  function syncSolveProtocolPrompt() {
    if (disposed || !presetSync || typeof presetSync.setPromptEnabled !== 'function') { return false; }
    var want = getInlineSolveModules().length > 0;
    try {
      var cur = typeof presetSync.isPromptEnabled === 'function'
        ? presetSync.isPromptEnabled(KAMI_SOLVE_PROTOCOL_PROMPT_ID)
        : null;
      if (cur === want) { return false; }
      return !!presetSync.setPromptEnabled(KAMI_SOLVE_PROTOCOL_PROMPT_ID, want);
    } catch (e) { return false; }
  }

  function syncCompanionsForModule(mod, isInline) {
    if (!presetSync || typeof presetSync.setPromptEnabled !== 'function' || !mod || !Array.isArray(mod.companionPromptIds)) { return; }
    for (var i = 0; i < mod.companionPromptIds.length; i++) {
      var cid = mod.companionPromptIds[i];
      if (!cid) { continue; }
      try { presetSync.setPromptEnabled(cid, !!isInline); } catch (e) { }
    }
  }

  async function syncModulesToSolve() {
    if (disposed || !solve || !solve.ready() || typeof solve.setModule !== 'function') { return false; }
    var currentList = typeof solve.getModules === 'function' ? (solve.getModules() || []) : [];
    var curMap = {};
    for (var i = 0; i < currentList.length; i++) {
      if (currentList[i] && currentList[i].name) { curMap[currentList[i].name] = !!currentList[i].enabled; }
    }
    var changed = false;
    for (var j = 0; j < KAMI_VAR_MODULE_IDS.length; j++) {
      var id = KAMI_VAR_MODULE_IDS[j];
      var want = state.modes[id] !== 'off';
      if (Object.prototype.hasOwnProperty.call(curMap, id) && curMap[id] === want) { continue; }
      try {
        await solve.setModule(id, want);
        changed = true;
      } catch (e) {
        log('同步模块休眠状态失败（' + id + '）：' + ((e && e.message) || e));
      }
    }
    var charActive = state.modes.characters !== 'off';
    for (var si = 0; si < KAMI_CHAR_SLICE_IDS.length; si++) {
      var sid = KAMI_CHAR_SLICE_IDS[si];
      var wantSlice = charActive && !!state.slices[sid];
      if (Object.prototype.hasOwnProperty.call(curMap, sid) && curMap[sid] === wantSlice) { continue; }
      try {
        await solve.setModule(sid, wantSlice);
        changed = true;
      } catch (e) {
        log('同步切片状态失败（' + sid + '）：' + ((e && e.message) || e));
      }
    }
    return changed;
  }

  function presetEnabledOf(mod) {
    if (!presetSync || !mod || !mod.primaryPromptId) { return null; }
    try {
      if (typeof presetSync.isPromptEnabled === 'function') {
        var r = presetSync.isPromptEnabled(mod.primaryPromptId);
        return (r === true || r === false) ? r : null;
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
        state.modes[id] = 'inline';
        syncCompanionsForModule(mod, true);
        changed = true;
        if (id === 'illustration' && onIllustrationModeChange) {
          try { onIllustrationModeChange('inline'); } catch (e) { }
        }
      } else if (!on && cur === 'inline') {
        state.modes[id] = 'off';
        syncCompanionsForModule(mod, false);
        changed = true;
      }
    }
    var protoChanged = syncSolveProtocolPrompt();
    if (changed) {
      save();
      if (solve && solve.ready()) { syncModulesToSolve().catch(function () { }); }
      notify();
    } else if (protoChanged) {
      notify();
    }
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

  function getSlices() { return Object.assign({}, state.slices); }
  function setSlice(id, enabled) {
    if (KAMI_CHAR_SLICE_IDS.indexOf(id) < 0) {
      return { ok: false, msg: '无效的角色切片' };
    }
    var want = !!enabled;
    var prev = !!state.slices[id];
    state.slices[id] = want;
    if (solve && solve.ready() && typeof solve.setModule === 'function') {
      var active = state.modes.characters !== 'off' && want;
      Promise.resolve(solve.setModule(id, active)).catch(function (e) {
        log('切换切片失败（' + id + '）：' + ((e && e.message) || e));
      });
    }
    save();
    notify();
    return { ok: true, id: id, enabled: want, changed: prev !== want };
  }
  function applyPreset(presetId) {
    var preset = KAMI_VAR_PRESETS[presetId];
    if (!preset) { return { ok: false, msg: '未知风格预设' }; }
    for (var i = 0; i < KAMI_VAR_MODULE_IDS.length; i++) {
      var mid = KAMI_VAR_MODULE_IDS[i];
      if (preset.modes[mid] !== undefined && mid !== 'illustration') {
        setModuleMode(mid, preset.modes[mid], {});
      }
    }
    for (var si = 0; si < KAMI_CHAR_SLICE_IDS.length; si++) {
      var sid = KAMI_CHAR_SLICE_IDS[si];
      if (preset.slices[sid] !== undefined) {
        setSlice(sid, preset.slices[sid]);
      }
    }
    notify();
    return { ok: true, preset: presetId };
  }
  function getSpoilerMode() { return !!state.spoilerMode; }
  function setSpoilerMode(val) {
    state.spoilerMode = !!val;
    save();
    notify();
    return state.spoilerMode;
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
    if (!opts.skipPreset && presetSync && typeof presetSync.setPromptEnabled === 'function') {
      var wantInline = mode === 'inline';
      if (mod.primaryPromptId) {
        try { presetSync.setPromptEnabled(mod.primaryPromptId, wantInline); } catch (e) { }
      }
      syncCompanionsForModule(mod, wantInline);
      syncSolveProtocolPrompt();
    }
    if (id === 'illustration' && !opts.skipIllustSync && onIllustrationModeChange) {
      try { onIllustrationModeChange(mode); } catch (e) { }
    }
    if (solve && solve.ready() && typeof solve.setModule === 'function') {
      var wantActive = mode !== 'off';
      Promise.resolve(solve.setModule(id, wantActive)).catch(function (e) {
        log('切换模块状态失败（' + id + '）：' + ((e && e.message) || e));
      });
      if (id === 'characters') {
        for (var si = 0; si < KAMI_CHAR_SLICE_IDS.length; si++) {
          var sid = KAMI_CHAR_SLICE_IDS[si];
          Promise.resolve(solve.setModule(sid, wantActive && !!state.slices[sid])).catch(function () { });
        }
      }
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

  async function ingestMainKamiVars(mesIndex) {
    if (disposed || typeof extractKamiVarsBlock !== 'function' || typeof sanitizeMainKamiVarsOps !== 'function') {
      return { ok: false, skipped: true };
    }
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, skipped: true }; }
    var idx = resolveLatestAiIndex(ctx.chat, mesIndex);
    if (idx < 0) { return { ok: false, skipped: true }; }
    var msg = ctx.chat[idx];
    /* 若 SOLVE 原生控制器已通过 blockTags 自动归档该楼，跳过重复提交 */
    if (msg && msg.extra && msg.extra.kami && msg.extra.kami.headId) {
      return { ok: true, handledByKernel: true };
    }
    var block = extractKamiVarsBlock(msg.mes || '');
    if (!block) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = vhFloorKeyOf(msg, idx);
    var sig = chatId + ':' + fk + ':' + block;
    if (ingestedVarsSigs.has(sig)) { return { ok: true, dedup: true }; }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready()) { return { ok: false, offline: true }; }
    var existingChars = solve.getUnifiedCharacters ? solve.getUnifiedCharacters() : {};
    var existingThreads = solve.getNarrativeThreads ? solve.getNarrativeThreads() : {};
    var existingWorld = solve.getWorldEntries ? solve.getWorldEntries() : {};
    var cleaned = sanitizeMainKamiVarsOps(block, {
      existingCharacters: existingChars,
      existingThreads: existingThreads,
      existingWorld: existingWorld,
      allowCharacters: state.modes.characters === 'inline',
      allowThreads: state.modes.threads === 'inline',
      allowWorld: state.modes.world === 'inline',
      allowScore: state.modes.characters === 'inline' && !!state.slices.char_score,
      allowRpg: state.modes.characters === 'inline' && !!state.slices.char_rpg,
      allowNsfw: state.modes.characters === 'inline' && !!state.slices.char_nsfw,
      parseOperations: solve.parseOperations
    });
    if (!cleaned.ok || !cleaned.ops.length) {
      if (cleaned.ok) { ingestedVarsSigs.add(sig); }
      return { ok: cleaned.ok, opsCount: 0, warnings: cleaned.warnings };
    }
    ingestedVarsSigs.add(sig);
    try {
      await solve.submitOps(cleaned.ops);
    } catch (err) {
      ingestedVarsSigs.delete(sig);
      return { ok: false, error: (err && err.message) || String(err) };
    }
    try { onNarrativeUpdated(); } catch (e) { }
    notify();
    return { ok: true, opsCount: cleaned.ops.length, warnings: cleaned.warnings };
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
    var rScene = syncInlineScene ? await ingestMainSceneState(mesIndex) : { ok: true, skipped: true };
    /* 当 SOLVE 内核启用 blockTags.model 时，由内核 GENERATION_ENDED 独占解析 <kami_vars>，避免与 MESSAGE_RECEIVED 双写竞态 */
    var kernelOwnsBlocks = !!(solve && solve.blockTags && solve.blockTags.model);
    var rVars = kernelOwnsBlocks ? { ok: true, handledByKernel: true } : await ingestMainKamiVars(mesIndex);
    if (rVars && rVars.error) { log('变量入库失败：' + rVars.error); }
    return { vars: rVars, scene: rScene };
  }

  function formatFeedbackBlock(fb) {
    if (!Array.isArray(fb) || !fb.length) { return ''; }
    var lines = ['<kami_vars_feedback>'];
    for (var i = 0; i < fb.length; i++) {
      var item = fb[i];
      if (!item || typeof item !== 'object') { continue; }
      var lv = item.level || 'L2';
      var code = item.code ? '[' + item.code + '] ' : '';
      var p = item.path ? ' (' + item.path + ')' : '';
      lines.push('- ' + lv + ' ' + code + (item.message || '') + p);
    }
    lines.push('</kami_vars_feedback>');
    return lines.length > 2 ? lines.join('\n') : '';
  }

  function getPromptInjections() {
    var empty = {
      stateBlock: '', schemaBlock: '', guideBlock: '', feedbackBlock: '',
      charBlock: '', threadBlock: '', sceneBlock: '',
      blocks: [], stripTags: []
    };
    if (!solve || !solve.ready()) { return empty; }
    var inlineSolveMods = getInlineSolveModules();
    var schemaMods = inlineSolveMods.slice();
    if (inlineSolveMods.indexOf('characters') >= 0) {
      for (var si = 0; si < KAMI_CHAR_SLICE_IDS.length; si++) {
        var sid = KAMI_CHAR_SLICE_IDS[si];
        if (state.slices[sid]) { schemaMods.push(sid); }
      }
    }
    var anyActive = state.modes.characters !== 'off' || state.modes.threads !== 'off' || state.modes.world !== 'off' || state.modes.scene === 'postproc' || !!state.forceInjectNarrative;
    var stateBlock = '';
    if (anyActive && typeof solve.projectToon === 'function') {
      var rawToon = vhTrim(solve.projectToon('main_narrative'));
      if (state.modes.scene !== 'postproc' && rawToon) {
        rawToon = vhStripToonSection(rawToon, 'scene');
      }
      if (rawToon) {
        stateBlock = '<kami_state format="toon">\n' + rawToon + '\n</kami_state>';
      }
    }
    var schemaBlock = '';
    if (inlineSolveMods.length && typeof solve.getSchemaText === 'function') {
      var schemaText = vhTrim(solve.getSchemaText({ onlyModules: schemaMods }));
      if (schemaText) {
        schemaBlock = '<kami_vars_schema>\n' + schemaText + '\n</kami_vars_schema>';
      }
    }
    var guideBlock = '';
    if (inlineSolveMods.length && typeof solve.getGuide === 'function') {
      var gText = vhTrim(solve.getGuide({ onlyModules: schemaMods, includeListWarnings: inlineSolveMods.indexOf('threads') >= 0 || inlineSolveMods.indexOf('world') >= 0 }));
      if (gText) {
        guideBlock = '<kami_vars_guide>\n' + gText + '\n</kami_vars_guide>';
      }
    }
    var feedbackBlock = '';
    if (inlineSolveMods.length && typeof solve.getLastFeedback === 'function') {
      var fb = solve.getLastFeedback() || [];
      if (fb.length) {
        feedbackBlock = formatFeedbackBlock(fb);
      }
    }
    var blocks = [];
    if (stateBlock) { blocks.push(stateBlock); }
    if (schemaBlock) { blocks.push(schemaBlock); }
    if (guideBlock) { blocks.push(guideBlock); }
    if (feedbackBlock) { blocks.push(feedbackBlock); }
    return {
      stateBlock: stateBlock,
      schemaBlock: schemaBlock,
      guideBlock: guideBlock,
      feedbackBlock: feedbackBlock,
      charBlock: '',
      threadBlock: '',
      sceneBlock: '',
      blocks: blocks,
      stripTags: ['kami_vars', 'kami_vars_mutual']
    };
  }

  function solveStatus() {
    return solve && typeof solve.status === 'function'
      ? solve.status()
      : { phase: 'offline', ready: false, dirty: false, mode: 'none', version: '', schemaVersion: 5, defId: 'kami-state-v3', round: 0, error: 'SOLVE 未挂载', characterCount: 0, threadCount: 0, worldCount: 0, outfitCount: 0 };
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
            visibility: vis,
            links: Array.isArray(t.links) ? t.links.slice() : [],
            log: Array.isArray(t.log) ? t.log.slice() : []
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

  var worldApiCache = null;
  function worldApi() {
    if (worldApiCache) { return worldApiCache; }
    worldApiCache = {
      enabled: function () { return state.modes.world !== 'off'; },
      mode: function () { return state.modes.world; },
      list: function () {
        if (!solve || !solve.ready() || typeof solve.getWorldEntries !== 'function') { return []; }
        var raw = solve.getWorldEntries() || {};
        var keys = Object.keys(raw);
        var out = [];
        for (var i = 0; i < keys.length; i++) {
          var id = keys[i];
          var w = raw[id];
          if (!w || typeof w !== 'object') { continue; }
          out.push({
            id: id,
            name: String(w.name || id),
            kind: String(w.kind || '设定'),
            summary: String(w.summary || ''),
            secret: String(w.secret || ''),
            known: w.known !== false,
            status: String(w.status || ''),
            parent: w.parent ? String(w.parent) : null,
            links: Array.isArray(w.links) ? w.links.slice() : [],
            source: w.source === '玩家' ? '玩家' : '剧情'
          });
        }
        return out;
      },
      upsert: function (id, data) {
        if (!solve || !solve.ready() || typeof solve.upsertWorldEntry !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.upsertWorldEntry(id, data).then(function (r) { emitList(worldSubs); return r; });
      },
      remove: function (id) {
        if (!solve || !solve.ready() || typeof solve.removeWorldEntry !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.removeWorldEntry(id).then(function (r) { emitList(worldSubs); return r; });
      },
      subscribe: function (fn) {
        if (typeof fn !== 'function') { return function () { }; }
        worldSubs.push(fn);
        return function () { worldSubs = worldSubs.filter(function (x) { return x !== fn; }); };
      }
    };
    return worldApiCache;
  }
  function transferWallet(fromCharId, toCharId, currency, amount) {
    if (!solve || !solve.ready() || typeof solve.transferWallet !== 'function') {
      return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
    }
    return solve.transferWallet(fromCharId, toCharId, currency, amount);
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
    getSlices: getSlices,
    setSlice: setSlice,
    applyPreset: applyPreset,
    getSpoilerMode: getSpoilerMode,
    setSpoilerMode: setSpoilerMode,
    getInlineSolveModules: getInlineSolveModules,
    getPostProcEnabledModules: getPostProcEnabledModules,
    setModuleMode: setModuleMode,
    syncFromPreset: syncFromPreset,
    syncSolveProtocolPrompt: syncSolveProtocolPrompt,
    syncModulesToSolve: syncModulesToSolve,
    getSolveCustomSource: getSolveCustomSource,
    setSolveCustomSource: setSolveCustomSource,
    getForceInjectNarrative: function () { return !!state.forceInjectNarrative; },
    setForceInjectNarrative: setForceInjectNarrative,
    ingestMainKamiVars: ingestMainKamiVars,
    ingestMainSceneState: ingestMainSceneState,
    ingestAssistantMessage: ingestAssistantMessage,
    getPromptInjections: getPromptInjections,
    getNarrativeInjection: function () { return getPromptInjections().stateBlock; },
    getThreadsInjection: function () { return ''; },
    getSceneInjection: function () { return ''; },
    status: solveStatus,
    reconnect: reconnect,
    threadsApi: threadsApi,
    worldApi: worldApi,
    transferWallet: transferWallet,
    sceneApi: sceneApi,
    charactersApi: charactersApi,
    outfitsApi: outfitsApi,
    /* SOLVE 一/二梯队高级能力透传（供阶段 3 🧬 变量 面板直接使用） */
    previewOps: function (ops) { return solve && solve.previewOps ? solve.previewOps(ops) : Promise.reject(new Error('SOLVE 未就绪')); },
    getHistory: function () { return solve && solve.getHistory ? solve.getHistory() : []; },
    inspectCommit: function (cid) { return solve && solve.inspectCommit ? solve.inspectCommit(cid) : Promise.reject(new Error('SOLVE 未就绪')); },
    compareCommits: function (a, b) { return solve && solve.compareCommits ? solve.compareCommits(a, b) : Promise.reject(new Error('SOLVE 未就绪')); },
    undoUser: function (opts) { return solve && solve.undoUser ? solve.undoUser(opts) : Promise.reject(new Error('SOLVE 未就绪')); },
    replayMessage: function (i) { return solve && solve.replayMessage ? solve.replayMessage(i) : Promise.reject(new Error('SOLVE 未就绪')); },
    rebuild: function () { return solve && solve.rebuild ? solve.rebuild() : Promise.reject(new Error('SOLVE 未就绪')); },
    getLastFeedback: function () { return solve && solve.getLastFeedback ? solve.getLastFeedback() : []; },
    getContextPreview: function (opts) { return solve && solve.getContextPreview ? solve.getContextPreview(opts) : null; },
    getSettings: function () { return solve && solve.getSettings ? solve.getSettings() : null; },
    setSettings: function (p) { return solve && solve.setSettings ? solve.setSettings(p) : Promise.reject(new Error('SOLVE 未就绪')); },
    getModules: function () { return solve && solve.getModules ? solve.getModules() : []; },
    getRound: function () { return solve && solve.getRound ? solve.getRound() : 0; },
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
      worldSubs = [];
      sceneSubs = [];
    }
  };
}
