/* ============================================================
 * 🧬 变量   v1.0
 * 酒馆助手（TavernHelper / JS-Slash-Runner）脚本
 * ------------------------------------------------------------
 * 卡密预设 SOLVE 变量状态中枢（权威宿主）：
 *   · 持有全局唯一的 HOST.KamiSolve（SOLVE Kernel v1 'kami' 命名空间桥）
 *   · 持有全局唯一的 HOST.KamiVars（四大模块三态注册表、主模型标签入库、发送前上下文注入聚合）
 *   · 阶段 1 为无界面底座（不注册顶层按钮）；阶段 2/3 将在此挂载统一二次处理引擎与「🧬 变量」面板。
 * 注销零残留：订阅、监听、全局 API 与 SOLVE 租约全部收回。
 * ============================================================ */
(function () {
  'use strict';

  /* @@KAMI_USER_SCOPE@@ */
  /* @@KAMI_LOCAL_STORE@@ */
  /* @@KAMI_SOLVE_KAMI@@ */
  /* @@KAMI_POSTPROC_PURE@@ */
  /* @@KAMI_VARS_HUB@@ */

  var VERSION = '1.0';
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
  var disposed = false, unsubs = [], presetSubOff = null, hideHandler = null;
  var SOLVE_BRIDGE = null, VARS_HUB = null;

  function log(msg) { try { console.log('[变量] ' + msg); } catch (e) { } }
  function msgOf(e) { return e && e.message ? e.message : String(e); }
  function stCtx() { try { return (HOST.SillyTavern && HOST.SillyTavern.getContext) ? HOST.SillyTavern.getContext() : null; } catch (e) { return null; } }
  function hostLocalStorage() { try { return HOST.localStorage; } catch (e) { return null; } }
  function readToolVars() { try { return typeof getVariables === 'function' ? getVariables({ type: 'script' }) || {} : {}; } catch (e) { return {}; } }
  function writeToolVars(data) { try { if (typeof replaceVariables === 'function') { replaceVariables(data, { type: 'script' }); } } catch (e) { } }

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
    if (hideHandler) { try { window.removeEventListener('pagehide', hideHandler); } catch (e) { } hideHandler = null; }
    if (presetSubOff) { try { presetSubOff(); } catch (e) { } presetSubOff = null; }
    while (unsubs.length) {
      var u = unsubs.pop();
      try { if (typeof u === 'function') { u(); } else if (u && typeof u.stop === 'function') { u.stop(); } } catch (e) { }
    }
    if (VARS_HUB) { try { VARS_HUB.shutdown(); } catch (e) { } }
    if (SOLVE_BRIDGE) { try { SOLVE_BRIDGE.dispose(); } catch (e) { } }
    try { if (HOST.KamiVars && HOST.KamiVars.__instance === INSTANCE_ID) { delete HOST.KamiVars; } } catch (e) { }
    try { if (HOST.KamiSolve && HOST.KamiSolve.__instance === INSTANCE_ID) { delete HOST.KamiSolve; } } catch (e) { }
    VARS_HUB = null;
    SOLVE_BRIDGE = null;
  }

  function boot() {
    /* 若已有旧实例，先安全注销以免双持命名空间租约 */
    try {
      if (HOST.KamiVars && typeof HOST.KamiVars.shutdown === 'function') { HOST.KamiVars.shutdown(); }
      else if (HOST.KamiSolve && typeof HOST.KamiSolve.dispose === 'function') { HOST.KamiSolve.dispose(); }
    } catch (e) { }

    SOLVE_BRIDGE = createKamiSolveBridge({
      host: HOST,
      getCustomSource: function () { return VARS_HUB ? VARS_HUB.getSolveCustomSource() : ''; },
      onChanged: function () { }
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
      onIllustrationModeChange: function (mode) {
        try {
          if (HOST.KamiPostProc && typeof HOST.KamiPostProc.setIllustrationLink === 'function') {
            var want = mode === 'postproc';
            if (!!HOST.KamiPostProc.isIllustrationLinked() !== want) {
              HOST.KamiPostProc.setIllustrationLink(want);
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
    VARS_HUB.shutdown = shutdown;

    HOST.KamiSolve = SOLVE_BRIDGE;
    HOST.KamiVars = VARS_HUB;
    emitReady();

    /* 初次同步预设开关状态 */
    VARS_HUB.syncFromPreset();

    /* 账号作用域解析（与工具箱共用同一 kamiResolveSharedScope） */
    if (typeof kamiResolveSharedScope === 'function') {
      kamiResolveSharedScope(HOST, typeof kamiUserHandle === 'function' ? kamiUserHandle : null, function () { return Promise.resolve({}); }).then(function (h) {
        if (!disposed && h && typeof h === 'string' && VARS_HUB) { VARS_HUB.setScope(h); }
      }).catch(function () { });
    }

    /* 连接 SOLVE Kernel v1 'kami' 命名空间并同步原生模块开关 */
    Promise.resolve().then(function () {
      if (!disposed && SOLVE_BRIDGE) {
        return SOLVE_BRIDGE.connect().then(function (ok) {
          if (ok && !disposed && VARS_HUB) {
            return VARS_HUB.syncModulesToSolve();
          }
        }).catch(function () { });
      }
    });

    /* 监听主模型回复完成与预设变更 */
    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined') {
      var on = function (name, fn) {
        var ev = tavern_events[name];
        if (!ev) { return; }
        try { var s = eventOn(ev, fn); if (s) { unsubs.push(s); } } catch (e) { }
      };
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
      ['OAI_PRESET_CHANGED_AFTER', 'SETTINGS_UPDATED'].forEach(function (evName) {
        on(evName, function () {
          if (!disposed && VARS_HUB) { VARS_HUB.syncFromPreset(); }
        });
      });
    }

    hideHandler = function (ev) { if (!ev || !ev.persisted) { shutdown(); } };
    window.addEventListener('pagehide', hideHandler);
    log('已启动 v' + VERSION);
  }

  boot();
})();
