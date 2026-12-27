/* 卡密统一变量中枢（Schema v6 · 六大模块，角色与世界子开关）
 * 角色、剧情线、地图、世界按运行方式选择唯一写入者；场景时钟与插图分开处理。
 * - 自动联动：共享算子说明条目（prompt_kami_solve_ops_protocol）与伴生推理工具随 inline 状态自动启停
 * - 零外部依赖，行首 export，供 55-变量.js 内联与 Node 离线单测共用。 */

export var KAMI_VAR_MODULE_IDS = ['scene', 'characters', 'threads', 'map', 'world', 'illustration'];
export var KAMI_VAR_MODES = ['off', 'inline', 'postproc'];
export var KAMI_SOLVE_OP_MODULE_IDS = ['characters', 'threads', 'map', 'world'];
export var KAMI_CHAR_SLICE_IDS = ['drives', 'social', 'rp', 'assets', 'nsfw'];
export var KAMI_WORLD_SLICE_IDS = ['lore', 'factions', 'buildings'];
export var KAMI_ALL_SLICE_IDS = KAMI_CHAR_SLICE_IDS.concat(KAMI_WORLD_SLICE_IDS);
export var KAMI_ATTR_SYSTEM_IDS = ['attr_none', 'attr_dnd', 'attr_wod', 'attr_fate', 'attr_fu', 'attr_coc'];
export var KAMI_SCALE_MODE_IDS = ['scale_num', 'scale_text'];
export var KAMI_SOLVE_PROTOCOL_PROMPT_ID = 'prompt_kami_solve_ops_protocol';

export var KAMI_VAR_MODULES = {
  scene: {
    id: 'scene',
    label: '场景时钟',
    defaultMode: 'inline',
    primaryPromptId: 'prompt_kami_scene_clock',
    companionPromptIds: []
  },
  characters: {
    id: 'characters',
    label: '角色与社交',
    defaultMode: 'inline',
    primaryPromptId: '3ef16a01-56ce-4c5a-ba6c-4310361bbdda',
    companionPromptIds: ['b4d90a34-14e3-41ed-b13a-69e573fcb60e']
  },
  threads: {
    id: 'threads',
    label: '剧情线',
    defaultMode: 'inline',
    primaryPromptId: 'prompt_kami_world_threads_task',
    companionPromptIds: ['prompt_kami_world_threads_think']
  },
  map: {
    id: 'map',
    label: '地图',
    defaultMode: 'inline',
    primaryPromptId: 'prompt_kami_map_task',
    companionPromptIds: []
  },
  world: {
    id: 'world',
    label: '世界',
    defaultMode: 'inline',
    primaryPromptId: 'prompt_kami_world_codex_task',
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
  drives: true,
  social: true,
  rp: false,
  assets: false,
  nsfw: false,
  lore: true,
  factions: true,
  buildings: true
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

export function extractSceneStateBlock(rawText, opts) {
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
  if (!vhHasAnySceneField(norm)) { return null; }
  // 入库时保留缺省与显式清空的区别，交给写入端与上一场景合并。
  if (opts && opts.sparse) { return parsed; }
  if (parsed.present === undefined && parsed['在场'] === undefined) { delete norm.present; }
  if (parsed.locationId === undefined && parsed['地点ID'] === undefined) { delete norm.locationId; }
  return norm;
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
  var syncInlineScene = env.syncInlineScene !== false;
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

  var DEFAULT_SOLVE_LISTS = {
    threads: { label: '剧情线', warn: 20, max: 30 },
    lore: { label: '设定', warn: 64, max: 80 },
    'characters.*.tags': { label: '角色身份', warn: 12, max: 16 },
    'characters.*.plan': { label: '角色规划', warn: 9, max: 12 },
    'characters.*.relations.*.labels': { label: '关系标签', warn: 8, max: 10 },
    'characters.*.relations.*.promises': { label: '约定', warn: 9, max: 12 },
    'characters.*.relations.*.keyEvents': { label: '关键事件', warn: 16, max: 20 },
    'threads.*.log': { label: '剧情线推进日志', warn: 24, max: 30 }
  };
  var DEFAULT_SOLVE_MAX_DELTA = {
    'threads.*.progress': 2,
    'characters.*.relations.*.affection': 10,
    'factions.*.reputation.*.value': 10
  };
  function normSolveSettings(raw) {
    var out = { lists: {}, maxDelta: {} };
    if (!vhIsObj(raw)) { return out; }
    if (vhIsObj(raw.lists)) {
      var lk = Object.keys(raw.lists);
      for (var i = 0; i < lk.length; i++) {
        var k = lk[i];
        var v = raw.lists[k];
        if (!vhIsObj(v)) { continue; }
        var maxN = Math.round(Number(v.max));
        var warnN = Math.round(Number(v.warn));
        if (Number.isFinite(maxN) && maxN >= 1) {
          maxN = Math.max(1, Math.min(9999, maxN));
          warnN = Number.isFinite(warnN) ? Math.max(0, Math.min(maxN, warnN)) : 0;
          out.lists[k] = { max: maxN, warn: warnN };
        }
      }
    }
    if (vhIsObj(raw.maxDelta)) {
      var dk = Object.keys(raw.maxDelta);
      for (var j = 0; j < dk.length; j++) {
        var dKey = dk[j];
        var dv = raw.maxDelta[dKey];
        if (typeof dv === 'number' && Number.isFinite(dv) && dv >= 0) {
          out.maxDelta[dKey] = Math.round(dv);
        }
      }
    }
    return out;
  }

  function defaultState() {
    return {
      schemaVersion: 4,
      modes: vhDefaultModes(),
      slices: Object.assign({}, KAMI_CHAR_SLICE_DEFAULTS),
      attrSystem: 'attr_dnd',
      scaleMode: 'scale_num',
      spoilerMode: true,
      hideDormantTabs: true,
      solveCustomSource: '',
      forceInjectNarrative: false,
      solveSettings: { lists: {}, maxDelta: {} },
      settingsPresets: []
    };
  }

  function loadState() {
    var d = defaultState();
    var all = readVars() || {};
    var loadRes = store ? store.load() : { data: all[STORAGE_KEY], source: vhIsObj(all[STORAGE_KEY]) ? 'vars' : 'none', ts: 0 };
    var saved = loadRes.data;
    var hasSaved = store ? (loadRes.source !== 'none' && vhIsObj(saved)) : vhIsObj(saved);
    var needsBackfill = !!(store && !all[STORAGE_KEY] && store.getLoadedTs() > 0);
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
        for (var si = 0; si < KAMI_ALL_SLICE_IDS.length; si++) {
          var sid = KAMI_ALL_SLICE_IDS[si];
          if (typeof saved.slices[sid] === 'boolean') {
            d.slices[sid] = saved.slices[sid];
          }
        }
        /* 兼容旧切片名 char_rpg -> rp, char_nsfw -> nsfw */
        if (saved.slices.rp === undefined && typeof saved.slices.char_rpg === 'boolean') {
          d.slices.rp = saved.slices.char_rpg;
        }
        if (saved.slices.nsfw === undefined && typeof saved.slices.char_nsfw === 'boolean') {
          d.slices.nsfw = saved.slices.char_nsfw;
        }
      }
      if (typeof saved.hideDormantTabs === 'boolean') {
        d.hideDormantTabs = saved.hideDormantTabs;
      }
      if (typeof saved.attrSystem === 'string' && KAMI_ATTR_SYSTEM_IDS.indexOf(saved.attrSystem) >= 0) {
        d.attrSystem = saved.attrSystem;
      }
      if (typeof saved.scaleMode === 'string' && KAMI_SCALE_MODE_IDS.indexOf(saved.scaleMode) >= 0) {
        d.scaleMode = saved.scaleMode;
      }
      if (Array.isArray(saved.settingsPresets)) {
        d.settingsPresets = saved.settingsPresets.filter(function (p) { return p && typeof p.id === 'string' && typeof p.name === 'string'; });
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
      if (vhIsObj(saved.solveSettings)) {
        d.solveSettings = normSolveSettings(saved.solveSettings);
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
    d._hasSaved = hasSaved;
    d._needsBackfill = needsBackfill;
    return d;
  }

  var state = loadState();
  function captureDefaults() {
    return { slices: Object.assign({}, state.slices), attrSystem: state.attrSystem, scaleMode: state.scaleMode, modes: Object.assign({}, state.modes) };
  }
  var defaults = captureDefaults();
  var usingChat = false;
  var didMigrateSource = !!state._migratedSource;
  var hasSavedState = !!state._hasSaved;
  var didNeedBackfill = !!state._needsBackfill;
  delete state._migratedSource;
  delete state._hasSaved;
  delete state._needsBackfill;
  var lastPresetOn = Object.create(null);

  var subs = [];
  var threadSubs = [];
  var worldSubs = [];
  var sceneSubs = [];
  var ingestedVarsSigs = new Set();
  var pendingScenes = new Set();
  var lastScene = null;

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
      schemaVersion: 4,
      modes: Object.assign({}, usingChat ? defaults.modes : state.modes),
      slices: Object.assign({}, usingChat ? defaults.slices : state.slices),
      attrSystem: usingChat ? defaults.attrSystem : state.attrSystem,
      scaleMode: usingChat ? defaults.scaleMode : state.scaleMode,
      spoilerMode: !!state.spoilerMode,
      hideDormantTabs: state.hideDormantTabs !== false,
      solveCustomSource: state.solveCustomSource,
      forceInjectNarrative: !!state.forceInjectNarrative,
      solveSettings: normSolveSettings(state.solveSettings),
      settingsPresets: Array.isArray(state.settingsPresets) ? state.settingsPresets.slice() : []
    };
  }
  function save(opts) {
    if (disposed) { return; }
    hasSavedState = true;
    if (!usingChat) { defaults = captureDefaults(); }
    var payload = buildPayload();
    if (store) {
      store.save(payload, opts);
      return;
    }
    var all = readVars() || {};
    all[STORAGE_KEY] = payload;
    writeVars(all);
  }
  if (didMigrateSource || didNeedBackfill) {
    save({ silentDirty: true });
  }

  function syncFromScope() {
    if (!store || disposed) { return; }
    if (!store.isDirty()) {
      var local = store.readLocal();
      if (local && local.data && typeof local.data === 'object' && local.ts > store.getLoadedTs()) {
        var next = loadState();
        hasSavedState = hasSavedState || !!next._hasSaved;
        delete next._migratedSource;
        delete next._hasSaved;
        delete next._needsBackfill;
        state.modes = next.modes;
        state.slices = next.slices;
        state.attrSystem = next.attrSystem;
        state.scaleMode = next.scaleMode;
        state.settingsPresets = next.settingsPresets;
        defaults = captureDefaults();
        usingChat = false;
        state.spoilerMode = next.spoilerMode;
        state.hideDormantTabs = next.hideDormantTabs;
        state.solveCustomSource = next.solveCustomSource;
        state.forceInjectNarrative = next.forceInjectNarrative;
        state.solveSettings = next.solveSettings;
        save({ silentDirty: true });
        applyModesToPreset();
        if (solve && solve.ready()) {
          syncModulesToSolve().catch(function () { });
          syncSettingsToSolve().catch(function () { });
        }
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

  var moduleSyncChain = Promise.resolve(false);
  async function syncModulesToSolveNow(opts) {
    if (disposed || !solve || !solve.ready()) { return false; }
    var currentList = typeof solve.getModules === 'function' ? (solve.getModules() || []) : [];
    var curMap = {};
    for (var i = 0; i < currentList.length; i++) {
      if (currentList[i] && currentList[i].name) { curMap[currentList[i].name] = !!currentList[i].enabled; }
    }
    var onChatSwitch = !!(opts && opts.onChatSwitch);
    var hasHistory = false;
    if (onChatSwitch && typeof solve.getHistory === 'function') {
      try {
        var hist = solve.getHistory();
        hasHistory = Array.isArray(hist) && hist.some(function (row) {
          return row && (!Array.isArray(row.actions) || row.actions.length > 0);
        });
      } catch (e) { hasHistory = false; }
    }
    if (onChatSwitch && hasHistory) {
      /* 已有提交历史的聊天（含导入演示存档）：被动读取该聊天的子开关与互斥体系到内存，不向聊天写入多余 MODULE_CHANGED，也不覆盖本地保存的全局默认值 */
      usingChat = true;
      var adopted = false;
      KAMI_VAR_MODULE_IDS.forEach(function (name) {
        if (!Object.prototype.hasOwnProperty.call(curMap, name)) { return; }
        var mode = !curMap[name] ? 'off' : defaults.modes[name];
        if (mode === 'off' && curMap[name] && name !== 'illustration') { mode = 'inline'; }
        if (state.modes[name] !== mode) { state.modes[name] = mode; adopted = true; }
      });
      for (var as = 0; as < KAMI_ALL_SLICE_IDS.length; as++) {
        var asid = KAMI_ALL_SLICE_IDS[as];
        if (Object.prototype.hasOwnProperty.call(curMap, asid) && !!state.slices[asid] !== !!curMap[asid]) {
          state.slices[asid] = !!curMap[asid];
          adopted = true;
        }
      }
      for (var aa = 0; aa < KAMI_ATTR_SYSTEM_IDS.length; aa++) {
        var aaid = KAMI_ATTR_SYSTEM_IDS[aa];
        if (curMap[aaid] && state.attrSystem !== aaid) {
          state.attrSystem = aaid;
          adopted = true;
          break;
        }
      }
      for (var asc = 0; asc < KAMI_SCALE_MODE_IDS.length; asc++) {
        var ascid = KAMI_SCALE_MODE_IDS[asc];
        if (curMap[ascid] && state.scaleMode !== ascid) {
          state.scaleMode = ascid;
          adopted = true;
          break;
        }
      }
      if (adopted) { applyModesToPreset(); notify(); }
      return adopted;
    }
    if (onChatSwitch && usingChat) {
      usingChat = false;
      state.slices = Object.assign({}, defaults.slices);
      state.attrSystem = defaults.attrSystem;
      state.scaleMode = defaults.scaleMode;
      state.modes = Object.assign({}, defaults.modes);
      applyModesToPreset();
      notify();
    }
    if (typeof solve.setModule !== 'function') { return false; }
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
    var worldActive = state.modes.world !== 'off';
    for (var wi = 0; wi < KAMI_WORLD_SLICE_IDS.length; wi++) {
      var wid = KAMI_WORLD_SLICE_IDS[wi];
      var wantWSlice = worldActive && !!state.slices[wid];
      if (Object.prototype.hasOwnProperty.call(curMap, wid) && curMap[wid] === wantWSlice) { continue; }
      try {
        await solve.setModule(wid, wantWSlice);
        changed = true;
      } catch (e) {
        log('同步世界子模块状态失败（' + wid + '）：' + ((e && e.message) || e));
      }
    }
    var rpActive = charActive && !!state.slices.rp;
    if (rpActive) {
      for (var ai = 0; ai < KAMI_ATTR_SYSTEM_IDS.length; ai++) {
        var aid = KAMI_ATTR_SYSTEM_IDS[ai];
        var wantAttr = state.attrSystem === aid;
        if (wantAttr && (!Object.prototype.hasOwnProperty.call(curMap, aid) || !curMap[aid])) {
          try { await solve.setModule(aid, true); changed = true; } catch (e) { log('同步属性体系失败（' + aid + '）：' + ((e && e.message) || e)); }
        }
      }
      for (var sci = 0; sci < KAMI_SCALE_MODE_IDS.length; sci++) {
        var scid = KAMI_SCALE_MODE_IDS[sci];
        var wantScale = state.scaleMode === scid;
        if (wantScale && (!Object.prototype.hasOwnProperty.call(curMap, scid) || !curMap[scid])) {
          try { await solve.setModule(scid, true); changed = true; } catch (e) { log('同步量表模式失败（' + scid + '）：' + ((e && e.message) || e)); }
        }
      }
    }
    return changed;
  }
  function syncModulesToSolve(opts) {
    var next = moduleSyncChain.then(function () { return syncModulesToSolveNow(opts); }, function () { return syncModulesToSolveNow(opts); });
    moduleSyncChain = next.then(function () { return false; }, function () { return false; });
    return next;
  }

  var settingsSyncChain = Promise.resolve(false);
  async function syncSettingsToSolveNow() {
    if (disposed || !solve || !solve.ready() || typeof solve.setSettings !== 'function') { return false; }
    var saved = normSolveSettings(state.solveSettings);
    var savedListKeys = Object.keys(saved.lists);
    var savedDeltaKeys = Object.keys(saved.maxDelta);
    if (!savedListKeys.length && !savedDeltaKeys.length) { return false; }
    var cur = typeof solve.getSettings === 'function' ? (solve.getSettings() || {}) : {};
    var patchLists = {};
    var patchDelta = {};
    var hasPatch = false;
    for (var i = 0; i < savedListKeys.length; i++) {
      var lk = savedListKeys[i];
      var wantL = saved.lists[lk];
      var curL = cur.lists && cur.lists[lk];
      if (!curL || curL.max !== wantL.max || curL.warn !== wantL.warn) {
        patchLists[lk] = { max: wantL.max, warn: wantL.warn };
        hasPatch = true;
      }
    }
    for (var j = 0; j < savedDeltaKeys.length; j++) {
      var dk = savedDeltaKeys[j];
      var wantD = saved.maxDelta[dk];
      var curD = cur.maxDelta && cur.maxDelta[dk];
      var curVal = vhIsObj(curD) ? curD.value : curD;
      if (curVal !== wantD) {
        patchDelta[dk] = wantD;
        hasPatch = true;
      }
    }
    if (!hasPatch) { return false; }
    var patch = {};
    if (Object.keys(patchLists).length) { patch.lists = patchLists; }
    if (Object.keys(patchDelta).length) { patch.maxDelta = patchDelta; }
    try {
      await solve.setSettings(patch);
      return true;
    } catch (e) {
      log('同步 SOLVE 高级设置失败：' + ((e && e.message) || e));
      return false;
    }
  }
  function syncSettingsToSolve() {
    var next = settingsSyncChain.then(syncSettingsToSolveNow, syncSettingsToSolveNow);
    settingsSyncChain = next.then(function () { return false; }, function () { return false; });
    return next;
  }

  function getMergedSettings() {
    var saved = normSolveSettings(state.solveSettings);
    var live = (solve && typeof solve.getSettings === 'function') ? solve.getSettings() : null;
    var listsOut = {};
    var deltaOut = {};
    var baseLists = (live && vhIsObj(live.lists)) ? live.lists : DEFAULT_SOLVE_LISTS;
    var lKeys = Object.keys(baseLists);
    for (var i = 0; i < lKeys.length; i++) {
      var lk = lKeys[i];
      var b = baseLists[lk] || {};
      var defInfo = vhIsObj(b.default) ? b.default : { warn: b.warn ?? DEFAULT_SOLVE_LISTS[lk]?.warn ?? 0, max: b.max ?? DEFAULT_SOLVE_LISTS[lk]?.max ?? 30 };
      var ov = saved.lists[lk];
      listsOut[lk] = {
        label: b.label || (DEFAULT_SOLVE_LISTS[lk] && DEFAULT_SOLVE_LISTS[lk].label) || lk,
        warn: ov ? ov.warn : (b.warn ?? defInfo.warn),
        max: ov ? ov.max : (b.max ?? defInfo.max),
        default: { warn: defInfo.warn, max: defInfo.max }
      };
    }
    var baseDelta = (live && vhIsObj(live.maxDelta)) ? live.maxDelta : DEFAULT_SOLVE_MAX_DELTA;
    var dKeys = Object.keys(baseDelta);
    for (var j = 0; j < dKeys.length; j++) {
      var dk = dKeys[j];
      var bd = baseDelta[dk];
      var defVal = vhIsObj(bd) ? (bd.default ?? bd.value ?? DEFAULT_SOLVE_MAX_DELTA[dk] ?? 2) : (typeof bd === 'number' ? bd : (DEFAULT_SOLVE_MAX_DELTA[dk] ?? 2));
      var curVal = vhIsObj(bd) ? (bd.value ?? defVal) : defVal;
      var ovD = Object.prototype.hasOwnProperty.call(saved.maxDelta, dk) ? saved.maxDelta[dk] : undefined;
      deltaOut[dk] = {
        value: ovD !== undefined ? ovD : curVal,
        default: defVal
      };
    }
    var extraKeys = Object.keys(saved.maxDelta);
    for (var ek = 0; ek < extraKeys.length; ek++) {
      var xk = extraKeys[ek];
      if (!Object.prototype.hasOwnProperty.call(deltaOut, xk)) {
        deltaOut[xk] = { value: saved.maxDelta[xk], default: DEFAULT_SOLVE_MAX_DELTA[xk] ?? 2 };
      }
    }
    return { lists: listsOut, maxDelta: deltaOut };
  }

  async function setPersistedSettings(patch) {
    if (!vhIsObj(patch)) { return getMergedSettings(); }
    var next = normSolveSettings(state.solveSettings);
    if (vhIsObj(patch.lists)) {
      var lk = Object.keys(patch.lists);
      for (var i = 0; i < lk.length; i++) {
        var k = lk[i];
        var v = patch.lists[k];
        if (v === null) {
          delete next.lists[k];
        } else if (vhIsObj(v)) {
          var maxN = Math.max(1, Math.min(9999, Math.round(Number(v.max) || (DEFAULT_SOLVE_LISTS[k] ? DEFAULT_SOLVE_LISTS[k].max : 30))));
          var warnN = Math.max(0, Math.min(maxN, Math.round(Number(v.warn) || 0)));
          next.lists[k] = { max: maxN, warn: warnN };
        }
      }
    }
    if (vhIsObj(patch.maxDelta)) {
      var dk = Object.keys(patch.maxDelta);
      for (var j = 0; j < dk.length; j++) {
        var dKey = dk[j];
        var dv = patch.maxDelta[dKey];
        if (dv === null) {
          delete next.maxDelta[dKey];
        } else if (typeof dv === 'number' && Number.isFinite(dv) && dv >= 0) {
          next.maxDelta[dKey] = Math.round(dv);
        }
      }
    }
    if (solve && solve.ready() && typeof solve.setSettings === 'function') {
      await solve.setSettings(patch);
    }
    state.solveSettings = next;
    save();
    notify();
    return getMergedSettings();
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

  function applyModesToPreset() {
    if (disposed || !presetSync || typeof presetSync.setPromptEnabled !== 'function') {
      return { applied: false, pending: true };
    }
    if (typeof presetSync.isReady === 'function' && !presetSync.isReady()) {
      return { applied: false, pending: true };
    }
    var changedAny = false;
    for (var i = 0; i < KAMI_VAR_MODULE_IDS.length; i++) {
      var id = KAMI_VAR_MODULE_IDS[i];
      var mod = KAMI_VAR_MODULES[id];
      var wantInline = state.modes[id] === 'inline';
      if (mod.primaryPromptId) {
        try {
          var cur = typeof presetSync.isPromptEnabled === 'function' ? presetSync.isPromptEnabled(mod.primaryPromptId) : null;
          if (cur !== wantInline) {
            if (presetSync.setPromptEnabled(mod.primaryPromptId, wantInline)) { changedAny = true; }
          }
          lastPresetOn[id] = wantInline;
        } catch (e) { }
      }
      syncCompanionsForModule(mod, wantInline);
      if (id === 'illustration' && onIllustrationModeChange) {
        try { onIllustrationModeChange(state.modes[id]); } catch (e2) { }
      }
    }
    if (syncSolveProtocolPrompt()) { changedAny = true; }
    return { applied: true, pending: false, changed: changedAny };
  }

  function reconcileBoot() {
    if (hasSavedState) {
      return applyModesToPreset();
    }
    var changed = syncFromPreset({ force: true });
    return { applied: true, pending: false, changed: changed };
  }

  function syncFromPreset(opts) {
    if (disposed || !presetSync) { return false; }
    var force = !!(opts && opts.force);
    var changed = false;
    for (var i = 0; i < KAMI_VAR_MODULE_IDS.length; i++) {
      var id = KAMI_VAR_MODULE_IDS[i];
      var mod = KAMI_VAR_MODULES[id];
      var on = presetEnabledOf(mod);
      if (on === null) { continue; }
      var hadPrev = Object.prototype.hasOwnProperty.call(lastPresetOn, id);
      var prevOn = lastPresetOn[id];
      lastPresetOn[id] = on;
      if (!force && hasSavedState && (!hadPrev || on === prevOn)) { continue; }
      var cur = state.modes[id];
      if (on !== (cur === 'inline')) { defaults.modes[id] = on ? 'inline' : 'off'; }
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
    if (KAMI_ALL_SLICE_IDS.indexOf(id) < 0) {
      return { ok: false, msg: '无效的子模块开关' };
    }
    var want = !!enabled;
    var prev = !!state.slices[id];
    state.slices[id] = want;
    if (solve && solve.ready() && typeof solve.setModule === 'function') {
      syncModulesToSolve().catch(function () { });
    }
    save();
    notify();
    return { ok: true, id: id, enabled: want, changed: prev !== want };
  }
  function saveSlicesAsGlobalDefault() {
    defaults.slices = Object.assign({}, state.slices);
    defaults.attrSystem = state.attrSystem;
    defaults.scaleMode = state.scaleMode;
    save();
    notify();
    return { ok: true, slices: Object.assign({}, state.slices), attrSystem: state.attrSystem, scaleMode: state.scaleMode };
  }
  function getHideDormantTabs() { return state.hideDormantTabs !== false; }
  function setHideDormantTabs(val) {
    state.hideDormantTabs = !!val;
    save();
    notify();
    return state.hideDormantTabs;
  }
  function getAttrSystem() { return state.attrSystem || 'attr_dnd'; }
  function setAttrSystem(id) {
    if (KAMI_ATTR_SYSTEM_IDS.indexOf(id) < 0) { return { ok: false, msg: '无效的属性体系' }; }
    var prev = state.attrSystem;
    state.attrSystem = id;
    if (solve && solve.ready() && typeof solve.setModule === 'function') {
      syncModulesToSolve().catch(function () { });
    }
    save();
    notify();
    return { ok: true, id: id, changed: prev !== id };
  }
  function getScaleMode() { return state.scaleMode || 'scale_num'; }
  function setScaleMode(id) {
    if (KAMI_SCALE_MODE_IDS.indexOf(id) < 0) { return { ok: false, msg: '无效的量表模式' }; }
    var prev = state.scaleMode;
    state.scaleMode = id;
    if (solve && solve.ready() && typeof solve.setModule === 'function') {
      syncModulesToSolve().catch(function () { });
    }
    save();
    notify();
    return { ok: true, id: id, changed: prev !== id };
  }
  var settingsPresetsApi = {
    list: function () { return (state.settingsPresets || []).map(function (p) { return { id: p.id, name: p.name, savedAt: p.savedAt || 0 }; }); },
    save: function (name) {
      var nm = vhTrim(name);
      if (!nm) { return { ok: false, error: '名称不能为空' }; }
      var snap = {
        id: 'sp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
        name: nm,
        savedAt: Date.now(),
        modes: Object.assign({}, state.modes),
        slices: Object.assign({}, state.slices),
        attrSystem: state.attrSystem,
        scaleMode: state.scaleMode,
        solveSettings: normSolveSettings(state.solveSettings)
      };
      state.settingsPresets = (state.settingsPresets || []).concat([snap]);
      save();
      notify();
      return { ok: true, id: snap.id };
    },
    overwrite: function (id) {
      var idx = (state.settingsPresets || []).findIndex(function (p) { return p.id === id; });
      if (idx < 0) { return { ok: false, error: '未找到该存档' }; }
      var cur = state.settingsPresets[idx];
      state.settingsPresets[idx] = {
        id: cur.id,
        name: cur.name,
        savedAt: Date.now(),
        modes: Object.assign({}, state.modes),
        slices: Object.assign({}, state.slices),
        attrSystem: state.attrSystem,
        scaleMode: state.scaleMode,
        solveSettings: normSolveSettings(state.solveSettings)
      };
      save();
      notify();
      return { ok: true };
    },
    remove: function (id) {
      state.settingsPresets = (state.settingsPresets || []).filter(function (p) { return p.id !== id; });
      save();
      notify();
    },
    apply: async function (id) {
      var p = (state.settingsPresets || []).find(function (x) { return x.id === id; });
      if (!p) { return { ok: false, error: '这套存档已经不在了' }; }
      if (vhIsObj(p.modes)) {
        for (var i = 0; i < KAMI_VAR_MODULE_IDS.length; i++) {
          var mid = KAMI_VAR_MODULE_IDS[i];
          if (p.modes[mid] !== undefined) { state.modes[mid] = vhNormMode(p.modes[mid], KAMI_VAR_MODULES[mid].defaultMode); }
        }
      }
      if (vhIsObj(p.slices)) {
        for (var si = 0; si < KAMI_ALL_SLICE_IDS.length; si++) {
          var sid = KAMI_ALL_SLICE_IDS[si];
          if (typeof p.slices[sid] === 'boolean') { state.slices[sid] = p.slices[sid]; }
        }
      }
      if (typeof p.attrSystem === 'string' && KAMI_ATTR_SYSTEM_IDS.indexOf(p.attrSystem) >= 0) { state.attrSystem = p.attrSystem; }
      if (typeof p.scaleMode === 'string' && KAMI_SCALE_MODE_IDS.indexOf(p.scaleMode) >= 0) { state.scaleMode = p.scaleMode; }
      if (vhIsObj(p.solveSettings)) { state.solveSettings = normSolveSettings(p.solveSettings); }
      defaults.modes = Object.assign({}, state.modes);
      applyModesToPreset();
      save();
      if (solve && solve.ready()) {
        await syncModulesToSolve().catch(function () { });
        await syncSettingsToSolve().catch(function () { });
      }
      notify();
      return { ok: true };
    }
  };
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
    if (prev === mode && !opts.force) {
      if (solve && solve.ready() && typeof solve.setModule === 'function') {
        syncModulesToSolve().catch(function () { });
      }
      return { ok: true, mode: mode, changed: false };
    }
    state.modes[id] = mode;
    defaults.modes[id] = mode;
    if (!opts.skipPreset && presetSync && typeof presetSync.setPromptEnabled === 'function') {
      var wantInline = mode === 'inline';
      if (mod.primaryPromptId) {
        try {
          presetSync.setPromptEnabled(mod.primaryPromptId, wantInline);
          lastPresetOn[id] = wantInline;
        } catch (e) { }
      }
      syncCompanionsForModule(mod, wantInline);
      syncSolveProtocolPrompt();
    }
    if (id === 'illustration' && !opts.skipIllustSync && onIllustrationModeChange) {
      try { onIllustrationModeChange(mode); } catch (e) { }
    }
    if (solve && solve.ready() && typeof solve.setModule === 'function') {
      syncModulesToSolve().catch(function () { });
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
    try { await syncModulesToSolve(); } catch (eSync) { }
    if (state.modes.characters !== 'off' && typeof solve.ensureUserCharacter === 'function') {
      try { await solve.ensureUserCharacter(); } catch (eUser) { }
    }
    var existingChars = solve.getUnifiedCharacters ? solve.getUnifiedCharacters() : {};
    var existingThreads = solve.getNarrativeThreads ? solve.getNarrativeThreads() : {};
    var existingWorld = solve.getWorldEntries ? solve.getWorldEntries() : {};
    var existingPlaces = solve.getPlaces ? solve.getPlaces() : {};
    var existingFactions = solve.getFactions ? solve.getFactions() : {};
    var existingBuildings = solve.getBuildings ? solve.getBuildings() : {};
    var existingItems = solve.getItems ? solve.getItems() : {};
    var existingAbilities = solve.getAbilities ? solve.getAbilities() : {};
    var cleaned = sanitizeMainKamiVarsOps(block, {
      existingCharacters: existingChars,
      existingThreads: existingThreads,
      existingWorld: existingWorld,
      existingPlaces: existingPlaces,
      existingFactions: existingFactions,
      existingBuildings: existingBuildings,
      existingItems: existingItems,
      existingAbilities: existingAbilities,
      allowCharacters: state.modes.characters === 'inline',
      allowThreads: state.modes.threads === 'inline',
      allowMap: state.modes.map === 'inline',
      allowScene: state.modes.scene === 'inline',
      allowWorld: state.modes.world === 'inline',
      allowLore: state.modes.world === 'inline' && state.slices.lore !== false,
      allowFactions: state.modes.world === 'inline' && state.slices.factions !== false,
      allowBuildings: state.modes.world === 'inline' && state.slices.buildings !== false,
      allowScore: state.modes.characters === 'inline' && state.slices.social !== false,
      allowDrives: state.modes.characters === 'inline' && state.slices.drives !== false,
      allowSocial: state.modes.characters === 'inline' && state.slices.social !== false,
      allowRpg: state.modes.characters === 'inline' && !!(state.slices.rp || state.slices.char_rpg),
      allowAssets: state.modes.characters === 'inline' && !!state.slices.assets,
      allowNsfw: state.modes.characters === 'inline' && !!(state.slices.nsfw || state.slices.char_nsfw),
      parseOperations: solve.parseOperations
    });
    if (!cleaned.ok || !cleaned.ops.length) {
      if (cleaned.ok) { ingestedVarsSigs.add(sig); }
      return { ok: cleaned.ok, opsCount: 0, warnings: cleaned.warnings };
    }
    ingestedVarsSigs.add(sig);
    try {
      await solve.submitOps(cleaned.ops, { authorInputs: { sourceTag: 'main-inline', kamiModes: getModes() } });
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
    var parsed = extractSceneStateBlock(msg.mes || '', { sparse: true });
    if (!parsed) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = vhFloorKeyOf(msg, idx);
    var sig = JSON.stringify([chatId, fk, parsed]);
    if (pendingScenes.has(sig)) { return { ok: true, dedup: true }; }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready() || typeof solve.setFloorScene !== 'function') { return { ok: false, offline: true }; }
    var ctrl = solve.getController && solve.getController();
    // 内核先完成本轮角色与地点建档，再同步同一候选的场景。
    if (ctrl && ctrl.getStatus) {
      for (var i = 0; i < 120; i++) {
        var status = ctrl.getStatus();
        if (!status.generating && !status.busy) { break; }
        await new Promise(function (done) { setTimeout(done, 50); });
        if (disposed || solve.getController() !== ctrl) { return { ok: false, skipped: true }; }
      }
      if (i === 120) { return { ok: false, error: '本轮变量尚未写入，场景未同步' }; }
    }
    var now = contextFn();
    if (!now || (now.chatId || '') !== chatId || !now.chat || !now.chat[idx] ||
        vhFloorKeyOf(now.chat[idx], idx) !== fk || JSON.stringify([chatId, fk, extractSceneStateBlock(now.chat[idx].mes, { sparse: true })]) !== sig ||
        pendingScenes.has(sig)) { return { ok: false, skipped: true }; }
    if (!force && (state.modes.scene !== 'inline' || idx !== resolveLatestAiIndex(now.chat, -1))) { return { ok: false, skipped: true }; }
    var head = solve.getHeadId && solve.getHeadId();
    if (!force && head && lastScene && lastScene.sig === sig && lastScene.head === head && lastScene.ctrl === ctrl) {
      return { ok: true, dedup: true };
    }
    if (!force && state.modes.characters !== 'inline') { delete parsed.present; delete parsed['在场']; }
    if (!force && state.modes.map !== 'inline') { delete parsed.locationId; delete parsed['地点ID']; }
    pendingScenes.add(sig);
    try {
      await solve.setFloorScene(fk, parsed, { updateCurrent: idx === resolveLatestAiIndex(now.chat, -1),
        expectedHead: head, keepLocation: !force && state.modes.map === 'postproc',
        keepPresent: !force && state.modes.characters !== 'inline', authorInputs: { sourceTag: 'scene-inline' } });
      lastScene = { sig: sig, head: solve.getHeadId && solve.getHeadId(), ctrl: ctrl };
    } catch (err) {
      return { ok: false, error: (err && err.message) || String(err) };
    } finally {
      pendingScenes.delete(sig);
    }
    notify();
    return { ok: true, floorKey: fk, scene: parsed };
  }

  async function ingestAssistantMessage(mesIndex) {
    if (!disposed && state.modes.characters !== 'off' && solve && solve.ready() && typeof solve.ensureUserCharacter === 'function') {
      try { await solve.ensureUserCharacter(); } catch (eUser) { }
    }
    var rScene = syncInlineScene ? await ingestMainSceneState(mesIndex) : { ok: true, skipped: true };
    /* 当 SOLVE 内核启用 blockTags.model 时，由内核 GENERATION_ENDED 独占解析 <kami_vars>，避免与 MESSAGE_RECEIVED 双写竞态 */
    var kernelOwnsBlocks = !!(solve && solve.blockTags && solve.blockTags.model);
    var rVars = kernelOwnsBlocks ? { ok: true, handledByKernel: true } : await ingestMainKamiVars(mesIndex);
    if (rVars && rVars.error) { log('变量入库失败：' + rVars.error); }
    if (rScene && rScene.error) { log('时钟未同步：' + rScene.error); }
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
      stateBlock: '', userActionsBlock: '', schemaBlock: '', guideBlock: '', feedbackBlock: '',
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
      if (state.slices.rp) {
        if (state.attrSystem) { schemaMods.push(state.attrSystem); }
        if (state.scaleMode) { schemaMods.push(state.scaleMode); }
      }
    }
    if (inlineSolveMods.indexOf('world') >= 0) {
      for (var wi = 0; wi < KAMI_WORLD_SLICE_IDS.length; wi++) {
        var wid = KAMI_WORLD_SLICE_IDS[wi];
        if (state.slices[wid] !== false) { schemaMods.push(wid); }
      }
    }
    var anyActive = state.modes.characters !== 'off' || state.modes.threads !== 'off' || state.modes.map !== 'off' || state.modes.world !== 'off' || state.modes.scene === 'postproc' || !!state.forceInjectNarrative;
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
    var userActionsBlock = '';
    if (typeof solve.getPendingNarrations === 'function') {
      var pendings = solve.getPendingNarrations() || [];
      if (pendings.length) {
        userActionsBlock = '<kami_player_actions>\n' + pendings.map(function (ln) { return '- ' + ln; }).join('\n') + '\n</kami_player_actions>';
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
      var fb = (solve.getLastFeedback() || []).filter(function (entry) { return entry && entry.code !== 'MODULE_CHANGED'; });
      if (fb.length) {
        feedbackBlock = formatFeedbackBlock(fb);
      }
    }
    var blocks = [];
    if (stateBlock) { blocks.push(stateBlock); }
    if (userActionsBlock) { blocks.push(userActionsBlock); }
    if (schemaBlock) { blocks.push(schemaBlock); }
    if (guideBlock) { blocks.push(guideBlock); }
    if (feedbackBlock) { blocks.push(feedbackBlock); }
    return {
      stateBlock: stateBlock,
      userActionsBlock: userActionsBlock,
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
      getSpoilerMode: getSpoilerMode,
      setSpoilerMode: setSpoilerMode,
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
          var maxSteps = Number.isFinite(maxRaw) ? Math.max(1, Math.round(maxRaw)) : 4;
          var progRaw = Number(t.progress);
          var progress = Number.isFinite(progRaw) ? Math.max(0, Math.min(maxSteps, Math.round(progRaw))) : 0;
          var stRaw = String(t.status || 'active');
          var st = (stRaw === 'dormant' || stRaw === 'paused') ? 'paused' : ((stRaw === 'resolved' || stRaw === 'failed') ? stRaw : 'active');
          var vis = (t.visibility === 'known' || t.visibility === 'parallel') ? t.visibility : 'hidden';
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
        var rank = { active: 0, paused: 1, resolved: 2, failed: 3 };
        out.sort(function (a, b) {
          if (a.status !== b.status) { return rank[a.status] - rank[b.status]; }
          if (a.status === 'active') {
            var aFull = a.progress >= a.maxSteps ? 1 : 0;
            var bFull = b.progress >= b.maxSteps ? 1 : 0;
            if (aFull !== bFull) { return bFull - aFull; }
          }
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
    saveSlicesAsGlobalDefault: saveSlicesAsGlobalDefault,
    getHideDormantTabs: getHideDormantTabs,
    setHideDormantTabs: setHideDormantTabs,
    ensureUserCharacter: function (opts) { return solve && solve.ensureUserCharacter ? solve.ensureUserCharacter(opts) : Promise.resolve({ ok: false, skipped: true }); },
    mergeEntities: function (coll, keepId, dropId) { return solve && solve.mergeEntities ? solve.mergeEntities(coll, keepId, dropId) : Promise.resolve({ ok: false, error: 'SOLVE 未就绪' }); },
    getAttrSystem: getAttrSystem,
    setAttrSystem: setAttrSystem,
    getScaleMode: getScaleMode,
    setScaleMode: setScaleMode,
    settingsPresets: settingsPresetsApi,
    getSpoilerMode: getSpoilerMode,
    setSpoilerMode: setSpoilerMode,
    getInlineSolveModules: getInlineSolveModules,
    getPostProcEnabledModules: getPostProcEnabledModules,
    setModuleMode: setModuleMode,
    hasSavedState: function () { return !!hasSavedState; },
    applyModesToPreset: applyModesToPreset,
    reconcileBoot: reconcileBoot,
    syncFromPreset: syncFromPreset,
    syncSolveProtocolPrompt: syncSolveProtocolPrompt,
    syncModulesToSolve: syncModulesToSolve,
    syncSettingsToSolve: syncSettingsToSolve,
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
    getSettings: getMergedSettings,
    setSettings: setPersistedSettings,
    getModules: function () { return solve && solve.getModules ? solve.getModules() : []; },
    getRound: function () { return solve && solve.getRound ? solve.getRound() : 0; },
    getDefinition: function () { return solve && solve.getDefinition ? solve.getDefinition() : null; },
    getLogicalState: function () { return solve && solve.getLogicalState ? solve.getLogicalState() : null; },
    getComputed: function () { return solve && solve.getComputed ? solve.getComputed() : {}; },
    getDisplay: function () { return solve && solve.getDisplay ? solve.getDisplay() : null; },
    getMigration: function () { return solve && solve.getMigration ? solve.getMigration() : undefined; },
    getPendingNarrations: function () { return solve && solve.getPendingNarrations ? solve.getPendingNarrations() : []; },
    runUserAction: function (req) { return solve && solve.runUserAction ? solve.runUserAction(req) : Promise.resolve({ ok: false, error: 'SOLVE 未就绪' }); },
    getFilteredContext: function (opts) { return solve && solve.getFilteredContext ? solve.getFilteredContext(opts) : { schema: '', guide: '', migration: '', warnings: [] }; },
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
