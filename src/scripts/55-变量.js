/* ============================================================
 * 🧬 变量   v2.0
 * 酒馆助手（TavernHelper / JS-Slash-Runner）脚本
 * ------------------------------------------------------------
 * 卡密预设 SOLVE 变量状态中枢与「🧬 变量」5 页签面板宿主：
 *   · 持有全局唯一的 HOST.KamiSolve（SOLVE Kernel v1 'kami' 命名空间桥）
 *   · 持有全局唯一的 HOST.KamiVars（四大模块三态注册表、注入聚合、一/二梯队高级 API 透传）
 *   · 向「🎛 脚本按钮」登记顶层按钮「🧬 变量」（order: 35），打开 VarsPanel（5 页签）：
 *     总览 / 二次处理 / 角色档案 / 暗线与场景 / 历史与调试
 * 注销零残留：订阅、监听、按钮登记、面板、全局 API 与 SOLVE 租约全部收回。
 * ============================================================ */
(function () {
  'use strict';

  /* @@KAMI_USER_SCOPE@@ */
  /* @@KAMI_LOCAL_STORE@@ */
  /* @@KAMI_SOLVE_INTERACT@@ */
  /* @@KAMI_SOLVE_STRUCTURE@@ */
  /* @@KAMI_SOLVE_KAMI@@ */
  /* @@KAMI_POSTPROC_PURE@@ */
  /* @@KAMI_VARS_HUB@@ */

  var VERSION = '2.0';
  var HUB_NAME = '🧬 变量';
  var HUB_ORDER = 35;
  var LAYER_ID = 'kami-vars';
  var INSTANCE_ID = 'vars-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);

  function looksLikeTavern(w) {
    try {
      var d = w.document;
      if (!d) { return false; }
      if (d.getElementById('send_textarea')) { return true; }
      if (d.querySelector('#chat')) { return true; }
      if (d.querySelector('.mes_text')) { return true; }
      if (d.querySelector('#sheld')) { return true; }
    } catch (e) { }
    return false;
  }
  var HOST = (function () {
    var c = [window], i, w;
    try { if (window.parent && window.parent !== window) { c.push(window.parent); } } catch (e) { }
    try { if (window.top && window.top !== window && window.top !== window.parent) { c.push(window.top); } } catch (e) { }
    for (i = 0; i < c.length; i++) { if (looksLikeTavern(c[i])) { return c[i]; } }
    try { if (window.parent && window.parent !== window && window.parent.document) { return window.parent; } } catch (e) { }
    for (i = 0; i < c.length; i++) {
      w = c[i];
      try { if (w && w.document && w.document.documentElement) { return w; } } catch (e) { }
    }
    return window;
  })();
  var HDOC = HOST.document;
  var disposed = false, unsubs = [], presetSubOff = null, hideHandler = null, readyHandler = null;
  var SOLVE_BRIDGE = null, VARS_HUB = null;
  var rt = null, ownDef = null, waitTimer = null, pingTimer = null, presetWaitTimer = null, isOpen = false, curTab = '主角';
  var uiVer = 0, uiSubs = [], varsUiBridge = null;

  function log(msg) { try { console.log('[变量] ' + msg); } catch (e) { } }
  function msgOf(e) { return e && e.message ? e.message : String(e); }
  function stCtx() { try { return (HOST.SillyTavern && HOST.SillyTavern.getContext) ? HOST.SillyTavern.getContext() : null; } catch (e) { return null; } }
  function hostLocalStorage() { try { return HOST.localStorage; } catch (e) { return null; } }
  function readToolVars() { try { return typeof getVariables === 'function' ? getVariables({ type: 'script' }) || {} : {}; } catch (e) { return {}; } }
  function writeToolVars(data) { try { if (typeof replaceVariables === 'function') { replaceVariables(data, { type: 'script' }); } } catch (e) { } }
  function toast(kind, msg) {
    try {
      var box = (HOST && HOST.toastr) || (typeof toastr !== 'undefined' ? toastr : null);
      if (box && typeof box[kind] === 'function') { box[kind](msg, '变量中心'); return; }
    } catch (e) { }
    log(msg);
  }
  function emitUiChange() {
    uiVer++;
    var list = uiSubs.slice();
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
  }

  function getPresetBridge() {
    try {
      var pb = HOST.KamiPreset && typeof HOST.KamiPreset.presetBridge === 'function' ? HOST.KamiPreset.presetBridge() : null;
      if (pb && !presetSubOff && typeof pb.subscribe === 'function') {
        presetSubOff = pb.subscribe(function () {
          if (disposed || !VARS_HUB) { return; }
          VARS_HUB.syncFromPreset();
        });
      }
      return pb;
    } catch (e) { return null; }
  }

  var presetSync = {
    isReady: function () { return !!getPresetBridge(); },
    isPromptEnabled: function (id) {
      var pb = getPresetBridge();
      if (pb) {
        var v = pb.view();
        if (v && v.ok && v.state && v.state.on && Object.prototype.hasOwnProperty.call(v.state.on, id)) {
          return v.state.on[id] !== false;
        }
      }
      try {
        var c = stCtx();
        var s = (c && c.chatCompletionSettings) || HOST.oai_settings;
        if (!s || !(s.prompts || []).some(function (p) { return p && p.identifier === id; })) { return null; }
        var po = s.prompt_order || [], order = null, i;
        for (i = 0; i < po.length; i++) {
          if (po[i] && po[i].character_id === 100001 && po[i].order) { order = po[i].order; break; }
        }
        if (!order) {
          for (i = 0; i < po.length; i++) { if (po[i] && po[i].order && (!order || po[i].order.length > order.length)) { order = po[i].order; } }
        }
        if (!order) { return null; }
        for (i = 0; i < order.length; i++) {
          if (order[i] && order[i].identifier === id) { return order[i].enabled === true; }
        }
      } catch (e) { }
      return null;
    },
    setPromptEnabled: function (id, wantOn) {
      var pb = getPresetBridge();
      if (!pb) { return false; }
      var v = pb.view();
      if (!v || !v.ok || !v.state || !v.state.on) { return false; }
      var cur = v.state.on[id] === true;
      if (cur === !!wantOn) { return true; }
      var r = pb.toggle(id);
      return !!(r && r.ok);
    }
  };

  function getPostProcBridge() {
    try {
      return HOST.KamiPostProc && typeof HOST.KamiPostProc.bridge === 'function' ? HOST.KamiPostProc.bridge() : null;
    } catch (e) { return null; }
  }

  function buildVarsUiBridge() {
    return {
      version: function () { return uiVer; },
      subscribe: function (fn) {
        if (typeof fn !== 'function') { return function () { }; }
        uiSubs.push(fn);
        return function () { uiSubs = uiSubs.filter(function (x) { return x !== fn; }); };
      },
      status: function () { return VARS_HUB ? VARS_HUB.status() : { phase: 'offline', ready: false, mode: 'none', version: '', schemaVersion: 6, defId: 'kami-official-v1', error: '未就绪', characterCount: 0, threadCount: 0, worldCount: 0, outfitCount: 0 }; },
      getModes: function () { return VARS_HUB ? VARS_HUB.getModes() : { scene: 'inline', characters: 'inline', threads: 'inline', map: 'inline', world: 'inline', illustration: 'off' }; },
      setModuleMode: function (id, mode) { return VARS_HUB ? VARS_HUB.setModuleMode(id, mode) : { ok: false, msg: '未就绪' }; },
      getSlices: function () { return VARS_HUB && VARS_HUB.getSlices ? VARS_HUB.getSlices() : { drives: true, social: true, rp: false, assets: false, nsfw: false, lore: true, factions: true, buildings: true }; },
      setSlice: function (id, enabled) { return VARS_HUB && VARS_HUB.setSlice ? VARS_HUB.setSlice(id, enabled) : { ok: false, msg: '未就绪' }; },
      saveSlicesAsGlobalDefault: function () { return VARS_HUB && VARS_HUB.saveSlicesAsGlobalDefault ? VARS_HUB.saveSlicesAsGlobalDefault() : { ok: false }; },
      getHideDormantTabs: function () { return VARS_HUB && VARS_HUB.getHideDormantTabs ? VARS_HUB.getHideDormantTabs() : true; },
      setHideDormantTabs: function (v) { return VARS_HUB && VARS_HUB.setHideDormantTabs ? VARS_HUB.setHideDormantTabs(v) : true; },
      ensureUserCharacter: function (opts) { return VARS_HUB && VARS_HUB.ensureUserCharacter ? VARS_HUB.ensureUserCharacter(opts) : Promise.resolve({ ok: false, error: '未就绪' }); },
      mergeEntities: function (coll, keepId, dropId) { return VARS_HUB && VARS_HUB.mergeEntities ? VARS_HUB.mergeEntities(coll, keepId, dropId) : Promise.resolve({ ok: false, error: '未就绪' }); },
      getAttrSystem: function () { return VARS_HUB && VARS_HUB.getAttrSystem ? VARS_HUB.getAttrSystem() : 'attr_dnd'; },
      setAttrSystem: function (id) { return VARS_HUB && VARS_HUB.setAttrSystem ? VARS_HUB.setAttrSystem(id) : { ok: false, msg: '未就绪' }; },
      getScaleMode: function () { return VARS_HUB && VARS_HUB.getScaleMode ? VARS_HUB.getScaleMode() : 'scale_num'; },
      setScaleMode: function (id) { return VARS_HUB && VARS_HUB.setScaleMode ? VARS_HUB.setScaleMode(id) : { ok: false, msg: '未就绪' }; },
      get settingsPresets() { return VARS_HUB ? VARS_HUB.settingsPresets : null; },
      getDefinition: function () { return VARS_HUB && VARS_HUB.getDefinition ? VARS_HUB.getDefinition() : null; },
      getLogicalState: function () { return VARS_HUB && VARS_HUB.getLogicalState ? VARS_HUB.getLogicalState() : null; },
      getComputed: function () { return VARS_HUB && VARS_HUB.getComputed ? VARS_HUB.getComputed() : {}; },
      getDisplay: function () { return VARS_HUB && VARS_HUB.getDisplay ? VARS_HUB.getDisplay() : null; },
      getMigration: function () { return VARS_HUB && VARS_HUB.getMigration ? VARS_HUB.getMigration() : undefined; },
      getPendingNarrations: function () { return VARS_HUB && VARS_HUB.getPendingNarrations ? VARS_HUB.getPendingNarrations() : []; },
      runUserAction: function (req) { return VARS_HUB && VARS_HUB.runUserAction ? VARS_HUB.runUserAction(req) : Promise.resolve({ ok: false, error: '未就绪' }); },
      getFilteredContext: function (opts) { return VARS_HUB && VARS_HUB.getFilteredContext ? VARS_HUB.getFilteredContext(opts) : { schema: '', guide: '', migration: '', warnings: [] }; },
      getSpoilerMode: function () { return VARS_HUB && VARS_HUB.getSpoilerMode ? VARS_HUB.getSpoilerMode() : true; },
      setSpoilerMode: function (v) { return VARS_HUB && VARS_HUB.setSpoilerMode ? VARS_HUB.setSpoilerMode(v) : true; },
      getPostProcEnabledModules: function () { return VARS_HUB ? VARS_HUB.getPostProcEnabledModules() : []; },
      getInlineSolveModules: function () { return VARS_HUB ? VARS_HUB.getInlineSolveModules() : []; },
      getSolveCustomSource: function () { return VARS_HUB ? VARS_HUB.getSolveCustomSource() : ''; },
      setSolveCustomSource: function (url) { return VARS_HUB ? VARS_HUB.setSolveCustomSource(url) : ''; },
      getForceInjectNarrative: function () { return VARS_HUB ? VARS_HUB.getForceInjectNarrative() : false; },
      setForceInjectNarrative: function (v) { return VARS_HUB ? VARS_HUB.setForceInjectNarrative(v) : false; },
      getSettings: function () { return VARS_HUB ? VARS_HUB.getSettings() : null; },
      setSettings: function (p) { return VARS_HUB ? VARS_HUB.setSettings(p) : Promise.reject(new Error('未就绪')); },
      getModules: function () { return VARS_HUB ? VARS_HUB.getModules() : []; },
      getRound: function () { return VARS_HUB ? VARS_HUB.getRound() : 0; },
      reconnect: function () { return VARS_HUB ? VARS_HUB.reconnect() : Promise.resolve(false); },
      get postproc() { return getPostProcBridge(); },
      get copy() {
        try {
          var tb = HOST.KamiToolbox && typeof HOST.KamiToolbox.bridge === 'function' ? HOST.KamiToolbox.bridge() : null;
          return tb ? tb.copy : null;
        } catch (e) { return null; }
      },
      characters: {
        list: function () { return VARS_HUB ? VARS_HUB.charactersApi().list() : []; },
        upsert: function (id, n, v, m) { return VARS_HUB ? VARS_HUB.charactersApi().upsert(id, n, v, m) : Promise.reject(new Error('未就绪')); },
        remove: function (id) { return VARS_HUB ? VARS_HUB.charactersApi().remove(id) : Promise.reject(new Error('未就绪')); }
      },
      threads: {
        list: function () { return VARS_HUB ? VARS_HUB.threadsApi().list() : []; },
        upsert: function (id, d) { return VARS_HUB ? VARS_HUB.threadsApi().upsert(id, d) : Promise.reject(new Error('未就绪')); },
        step: function (id, d) { return VARS_HUB ? VARS_HUB.threadsApi().step(id, d) : Promise.reject(new Error('未就绪')); },
        remove: function (id) { return VARS_HUB ? VARS_HUB.threadsApi().remove(id) : Promise.reject(new Error('未就绪')); }
      },
      world: {
        list: function () { return VARS_HUB && VARS_HUB.worldApi ? VARS_HUB.worldApi().list() : []; },
        upsert: function (id, d) { return VARS_HUB && VARS_HUB.worldApi ? VARS_HUB.worldApi().upsert(id, d) : Promise.reject(new Error('未就绪')); },
        remove: function (id) { return VARS_HUB && VARS_HUB.worldApi ? VARS_HUB.worldApi().remove(id) : Promise.reject(new Error('未就绪')); }
      },
      transferWallet: function (fromId, toId, currency, amount) {
        return VARS_HUB && VARS_HUB.transferWallet
          ? VARS_HUB.transferWallet(fromId, toId, currency, amount)
          : Promise.reject(new Error('SOLVE 未就绪'));
      },
      scene: {
        getCurrent: function () { return VARS_HUB ? VARS_HUB.sceneApi().getCurrent() : null; },
        updateCurrent: function (patch) {
          return (SOLVE_BRIDGE && typeof SOLVE_BRIDGE.updateSceneCurrent === 'function')
            ? SOLVE_BRIDGE.updateSceneCurrent(patch)
            : Promise.reject(new Error('SOLVE 未就绪'));
        }
      },
      getPromptInjections: function () { return VARS_HUB ? VARS_HUB.getPromptInjections() : { stateBlock: '', schemaBlock: '', guideBlock: '', feedbackBlock: '' }; },
      getLastFeedback: function () { return VARS_HUB ? VARS_HUB.getLastFeedback() : []; },
      getContextPreview: function (opts) { return VARS_HUB ? VARS_HUB.getContextPreview(opts) : null; },
      previewOps: function (ops) { return VARS_HUB ? VARS_HUB.previewOps(ops) : Promise.reject(new Error('未就绪')); },
      submitOps: function (ops) {
        return (SOLVE_BRIDGE && typeof SOLVE_BRIDGE.submitOps === 'function')
          ? SOLVE_BRIDGE.submitOps(ops)
          : Promise.reject(new Error('SOLVE 未就绪'));
      },
      getHistory: function () { return VARS_HUB ? VARS_HUB.getHistory() : []; },
      inspectCommit: function (cid) { return VARS_HUB ? VARS_HUB.inspectCommit(cid) : Promise.reject(new Error('未就绪')); },
      compareCommits: function (a, b) { return VARS_HUB ? VARS_HUB.compareCommits(a, b) : Promise.reject(new Error('未就绪')); },
      undoUser: function () { return VARS_HUB ? VARS_HUB.undoUser() : Promise.reject(new Error('未就绪')); },
      reprocessLatest: function () {
        return (SOLVE_BRIDGE && typeof SOLVE_BRIDGE.reprocessLatest === 'function')
          ? SOLVE_BRIDGE.reprocessLatest()
          : Promise.reject(new Error('SOLVE 未就绪'));
      },
      rebuild: function () { return VARS_HUB ? VARS_HUB.rebuild() : Promise.reject(new Error('未就绪')); },
      openImagePanel: function (sub) {
        try {
          if (HOST.KamiToolbox && typeof HOST.KamiToolbox.open === 'function') {
            HOST.KamiToolbox.open('image', sub || 'overview');
          } else { toast('info', '「🧰 工具箱」脚本未运行，无法打开生图设置'); }
        } catch (e) { }
      }
    };
  }

  function openPanel(which) {
    if (disposed) { return; }
    var fresh = null;
    try { fresh = HOST.KamiRuntimeNext; } catch (e) { }
    if (fresh && fresh.panels && fresh.panels.VarsPanel) { rt = fresh; }
    if (!rt || !rt.panels || !rt.panels.VarsPanel) { toast('warning', '变量面板还没就绪（🧩 运行库 是否开着？）'); return; }
    if (which && typeof which === 'string') { curTab = which; }
    if (!varsUiBridge) { varsUiBridge = buildVarsUiBridge(); }
    rt.layer().open(LAYER_ID, rt.React.createElement(rt.panels.VarsPanel, {
      api: varsUiBridge,
      tab: curTab,
      onTabChange: function (t) { curTab = t; },
      onClose: closePanel
    }));
    isOpen = true;
  }
  function closePanel() {
    isOpen = false;
    try { if (rt) { rt.layer().close(LAYER_ID); } } catch (e) { }
  }
  function togglePanel() { if (isOpen) { closePanel(); } else { openPanel(); } }

  function registerButton() {
    try {
      var defs = HOST.__hubDefs || (HOST.__hubDefs = []);
      for (var i = defs.length - 1; i >= 0; i -= 1) { if (defs[i] && defs[i].__kamiNext === HUB_NAME) { defs.splice(i, 1); } }
      ownDef = {
        name: HUB_NAME,
        __kamiNext: HUB_NAME,
        order: HUB_ORDER,
        tip: '变量中心：模块开关、统一二次处理、角色档案、剧情线、世界志、历史调试',
        ping: Date.now(),
        alive: function () { return !disposed; },
        label: function () { return HUB_NAME; },
        ready: function () { return !!rt; },
        absent: '变量面板还没就绪（🧩 运行库 是否开着？）',
        click: function () { togglePanel(); }
      };
      defs.push(ownDef);
      try { var ev = HOST.document.createEvent('Event'); ev.initEvent('kami-hub-def', false, false); HOST.dispatchEvent(ev); } catch (e) { }
    } catch (e) { log('⚠ 登记按钮失败：' + e.message); }
  }

  function bootUi(r) {
    if (disposed) { return; }
    if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    if (presetWaitTimer) { clearInterval(presetWaitTimer); presetWaitTimer = null; }
    rt = r;
    registerButton();
    pingTimer = setInterval(function () { if (ownDef && !disposed) { ownDef.ping = Date.now(); } }, 2500);
    log('界面已就绪 v' + VERSION);
  }

  var waited = 0;
  function waitRuntime() {
    if (disposed) { return; }
    var r = null;
    try { r = HOST.KamiRuntimeNext; } catch (e) { }
    if (r && r.panels && r.panels.VarsPanel) { bootUi(r); return; }
    if ((waited += 100) > 15000) { log('⚠ 等不到运行库 VarsPanel（🧩 运行库 是否开着？）'); return; }
    waitTimer = setTimeout(waitRuntime, 100);
  }

  function emitReady() {
    try {
      if (HDOC && typeof HOST.CustomEvent === 'function') {
        HDOC.dispatchEvent(new HOST.CustomEvent('kami:vars-ready', { detail: { instance: INSTANCE_ID, version: VERSION } }));
      }
    } catch (e) { }
  }

  function shutdown() {
    if (disposed) { return; }
    disposed = true;
    if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    if (presetWaitTimer) { clearInterval(presetWaitTimer); presetWaitTimer = null; }
    closePanel();
    try {
      var defs = HOST.__hubDefs || [];
      for (var j = defs.length - 1; j >= 0; j -= 1) { if (defs[j] === ownDef) { defs.splice(j, 1); } }
      var ev = HOST.document.createEvent('Event'); ev.initEvent('kami-hub-def', false, false); HOST.dispatchEvent(ev);
    } catch (e) { }
    ownDef = null;
    if (hideHandler) { try { window.removeEventListener('pagehide', hideHandler); } catch (e) { } hideHandler = null; }
    if (readyHandler && HDOC) { try { HDOC.removeEventListener('kami-runtime-ready', readyHandler); } catch (e) { } readyHandler = null; }
    if (presetSubOff) { try { presetSubOff(); } catch (e) { } presetSubOff = null; }
    while (unsubs.length) {
      var u = unsubs.pop();
      try { if (typeof u === 'function') { u(); } else if (u && typeof u.stop === 'function') { u.stop(); } } catch (e) { }
    }
    uiSubs = [];
    varsUiBridge = null;
    if (VARS_HUB) { try { VARS_HUB.shutdown(); } catch (e) { } }
    if (SOLVE_BRIDGE) { try { SOLVE_BRIDGE.dispose(); } catch (e) { } }
    try { if (HOST.KamiVars && HOST.KamiVars.__instance === INSTANCE_ID) { delete HOST.KamiVars; } } catch (e) { }
    try { if (HOST.KamiVarsUi && HOST.KamiVarsUi.__instance === INSTANCE_ID) { delete HOST.KamiVarsUi; } } catch (e) { }
    try { if (HOST.KamiSolve && HOST.KamiSolve.__instance === INSTANCE_ID) { delete HOST.KamiSolve; } } catch (e) { }
    VARS_HUB = null;
    SOLVE_BRIDGE = null;
  }

  function boot() {
    try {
      if (HOST.KamiVars && typeof HOST.KamiVars.shutdown === 'function') { HOST.KamiVars.shutdown(); }
      else if (HOST.KamiSolve && typeof HOST.KamiSolve.dispose === 'function') { HOST.KamiSolve.dispose(); }
    } catch (e) { }

    SOLVE_BRIDGE = createKamiSolveBridge({
      host: HOST,
      getCustomSource: function () { return VARS_HUB ? VARS_HUB.getSolveCustomSource() : ''; },
      onChanged: function () { emitUiChange(); }
    });
    SOLVE_BRIDGE.__instance = INSTANCE_ID;
    SOLVE_BRIDGE.__owner = 'kami-vars';

    VARS_HUB = createKamiVarsHub({
      host: HOST,
      solve: SOLVE_BRIDGE,
      presetSync: presetSync,
      context: stCtx,
      readVariables: readToolVars,
      writeVariables: writeToolVars,
      localStorage: hostLocalStorage,
      createLocalStore: createKamiLocalStore,
      log: log,
      onChanged: function () { emitUiChange(); },
      onIllustrationModeChange: function (mode) {
        try {
          if (HOST.KamiPostProc && typeof HOST.KamiPostProc.setIllustrationLink === 'function') {
            var want = mode === 'postproc';
            if (!!HOST.KamiPostProc.isIllustrationLinked() !== want) {
              HOST.KamiPostProc.setIllustrationLink(want, { fromVarsHub: true });
            }
          }
        } catch (e) { }
      },
      onNarrativeUpdated: function () {
        try {
          if (HOST.KamiImageGen && typeof HOST.KamiImageGen.notifyGlobal === 'function') {
            HOST.KamiImageGen.notifyGlobal();
          }
        } catch (e) { }
      }
    });
    VARS_HUB.__instance = INSTANCE_ID;
    VARS_HUB.version = VERSION;
    VARS_HUB.alive = function () { return !disposed; };
    VARS_HUB.open = openPanel;
    VARS_HUB.close = closePanel;
    VARS_HUB.toggle = togglePanel;
    VARS_HUB.isOpen = function () { return isOpen; };
    VARS_HUB.shutdown = shutdown;

    HOST.KamiSolve = SOLVE_BRIDGE;
    HOST.KamiVars = VARS_HUB;
    HOST.KamiVarsUi = { __instance: INSTANCE_ID, open: openPanel, close: closePanel, toggle: togglePanel, isOpen: function () { return isOpen; }, alive: function () { return !disposed; } };
    emitReady();

    var bootRes = VARS_HUB.reconcileBoot();
    if (bootRes && bootRes.pending) {
      var pWaited = 0;
      presetWaitTimer = setInterval(function () {
        if (disposed || !VARS_HUB) {
          if (presetWaitTimer) { clearInterval(presetWaitTimer); presetWaitTimer = null; }
          return;
        }
        var pbNow = getPresetBridge();
        if (pbNow) {
          clearInterval(presetWaitTimer);
          presetWaitTimer = null;
          VARS_HUB.applyModesToPreset();
          return;
        }
        if ((pWaited += 150) >= 10000) {
          clearInterval(presetWaitTimer);
          presetWaitTimer = null;
        }
      }, 150);
    }

    if (typeof kamiResolveSharedScope === 'function') {
      kamiResolveSharedScope(HOST, typeof kamiUserHandle === 'function' ? kamiUserHandle : null, function () { return Promise.resolve({}); }).then(function (h) {
        if (!disposed && h && typeof h === 'string' && VARS_HUB) { VARS_HUB.setScope(h); }
      }).catch(function () { });
    }

    var lastSyncedCtrl = null;
    function syncAllToSolve() {
      if (disposed || !VARS_HUB || !SOLVE_BRIDGE || !SOLVE_BRIDGE.ready()) { return Promise.resolve(); }
      return Promise.all([
        VARS_HUB.syncModulesToSolve({ onChatSwitch: true }).catch(function () { }),
        VARS_HUB.syncSettingsToSolve ? VARS_HUB.syncSettingsToSolve().catch(function () { }) : Promise.resolve()
      ]);
    }
    function alignPostProcIllustration() {
      try {
        if (disposed || !VARS_HUB || !HOST.KamiPostProc || typeof HOST.KamiPostProc.setIllustrationLink !== 'function') { return; }
        var want = VARS_HUB.getModuleMode('illustration') === 'postproc';
        if (typeof HOST.KamiPostProc.isIllustrationLinked === 'function' && !!HOST.KamiPostProc.isIllustrationLinked() !== want) {
          HOST.KamiPostProc.setIllustrationLink(want, { fromVarsHub: true });
        }
      } catch (e) { }
    }
    alignPostProcIllustration();
    if (SOLVE_BRIDGE && typeof SOLVE_BRIDGE.subscribe === 'function') {
      unsubs.push(SOLVE_BRIDGE.subscribe(function () {
        if (disposed || !VARS_HUB || !SOLVE_BRIDGE || !SOLVE_BRIDGE.ready()) { return; }
        var ctrl = typeof SOLVE_BRIDGE.getController === 'function' ? SOLVE_BRIDGE.getController() : null;
        if (ctrl && ctrl !== lastSyncedCtrl) {
          lastSyncedCtrl = ctrl;
          syncAllToSolve();
        }
      }));
    }

    Promise.resolve().then(function () {
      if (!disposed && SOLVE_BRIDGE) {
        return SOLVE_BRIDGE.connect().then(function (ok) {
          if (ok && !disposed && VARS_HUB) {
            var ctrlNow = typeof SOLVE_BRIDGE.getController === 'function' ? SOLVE_BRIDGE.getController() : null;
            if (ctrlNow) { lastSyncedCtrl = ctrlNow; }
            return syncAllToSolve();
          }
        }).catch(function () { });
      }
    });

    if (HDOC) {
      var onExtEv = function () { if (!disposed) { emitUiChange(); } };
      var onPpEv = function () { if (!disposed) { alignPostProcIllustration(); emitUiChange(); } };
      try {
        HDOC.addEventListener('kami:solve-changed', onExtEv);
        HDOC.addEventListener('kami:vars-changed', onExtEv);
        HDOC.addEventListener('kami:postproc-changed', onPpEv);
        unsubs.push(function () {
          try { HDOC.removeEventListener('kami:solve-changed', onExtEv); } catch (e) { }
          try { HDOC.removeEventListener('kami:vars-changed', onExtEv); } catch (e) { }
          try { HDOC.removeEventListener('kami:postproc-changed', onPpEv); } catch (e) { }
        });
      } catch (e) { }
    }

    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined') {
      var on = function (name, fn) {
        var ev = tavern_events[name];
        if (!ev) { return; }
        try { var s = eventOn(ev, fn); if (s) { unsubs.push(s); } } catch (e) { }
      };
      on('GENERATION_STARTED', function (_t, _o, dryRun) {
        if (dryRun) { return; }
        if (!disposed && VARS_HUB && VARS_HUB.getModuleMode('characters') !== 'off' && typeof VARS_HUB.ensureUserCharacter === 'function') {
          VARS_HUB.ensureUserCharacter().catch(function () { });
        }
      });
      on('GENERATION_ENDED', function () {
        if (!disposed && VARS_HUB) {
          VARS_HUB.ingestAssistantMessage(-1).catch(function (err) { log('入库失败：' + msgOf(err)); });
        }
      });
      on('MESSAGE_RECEIVED', function (mesId) {
        if (!disposed && VARS_HUB) {
          var targetId = typeof mesId === 'number' ? mesId : -1;
          VARS_HUB.ingestAssistantMessage(targetId).catch(function (err) { log('入库失败：' + msgOf(err)); });
        }
      });
      on('OAI_PRESET_CHANGED_AFTER', function () {
        if (!disposed && VARS_HUB) {
          if (VARS_HUB.hasSavedState && VARS_HUB.hasSavedState()) { VARS_HUB.applyModesToPreset(); }
          else { VARS_HUB.syncFromPreset(); }
        }
      });
      on('SETTINGS_UPDATED', function () {
        if (!disposed && VARS_HUB) { VARS_HUB.syncFromPreset(); }
      });
    }

    hideHandler = function (ev) { if (!ev || !ev.persisted) { shutdown(); } };
    readyHandler = function () {
      if (disposed) { return; }
      var nr = null;
      try { nr = HOST.KamiRuntimeNext; } catch (e) { }
      if (nr && nr.panels && nr.panels.VarsPanel && nr !== rt) { bootUi(nr); }
    };
    window.addEventListener('pagehide', hideHandler);
    if (HDOC) { try { HDOC.addEventListener('kami-runtime-ready', readyHandler); } catch (e) { } }
    waitRuntime();
    log('已启动 v' + VERSION);
  }

  boot();
})();
