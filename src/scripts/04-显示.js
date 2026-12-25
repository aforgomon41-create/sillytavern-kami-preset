/* 🧪 显示 v0.1（frontend-rewrite 支线测试）
 * ------------------------------------------------------------------
 * 新前端的「显示」面板（原皮肤管理；用户 2026-10-29 改名：总管所有前端与显示的事情）接进酒馆：
 *   · 向「🎛 脚本按钮」中转站登记按钮「🎨 显示」（用户 2026-10-29 定：维持酒馆助手原生按钮，只统一成「图标 + 空格 + 名字」）
 *   · 用新运行库的 SkinManager 管皮肤：内置皮肤来自构建期内联的 SKINS_NEXT；设置存本脚本的脚本变量 kami-display（跟着预设走）
 *   · 面板里的「消息」一组：角色名样式走 35 号脚本的 KamiNameWrap（酒馆全局变量），
 *     行动选项默认 / 点选项时写酒馆页面的 localStorage（与消息前端同一个键），写完叫消息前端重画
 *   · 本脚本在运行时，旧「🎨 皮肤管理」的按钮自己让位（它的 alive() 会看 KamiDisplay）
 * 关闭 / 删除本脚本：pagehide 时注销——按钮登记、面板、全局 API 全部收回；已套用的皮肤留在新运行库里，直到页面刷新。
 */
(function () {
  /* @@KAMI_SKINS_NEXT@@ */
  /* @@KAMI_LOCAL_STORE@@ */
  var VERSION = '0.1';
  var HUB_NAME = '🎨 显示';
  var HUB_ORDER = 20;
  var VAR_KEY = 'kami-display';
  var LAYER_ID = 'kami-display';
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
  var disposed = false, rt = null, mgr = null, ownDef = null, timer = null, isOpen = false, pingTimer = null, hideHandler = null, readyHandler = null;
  function log(msg) { try { console.log('[显示] ' + msg); } catch (e) { } }

  /* 设置同时存本机 localStorage（按账号隔离）与脚本变量（带 _kami_ts，导入新预设后自动保留） */
  function readDisplayVars() {
    try { return (typeof getVariables === 'function') ? (getVariables({ type: 'script' }) || {}) : {}; } catch (e) { return {}; }
  }
  function writeDisplayVars(all) {
    try { if (typeof replaceVariables === 'function') { replaceVariables(all, { type: 'script' }); } } catch (e) { log('⚠ 保存设置失败：' + e.message); }
  }
  var displayStore = typeof createKamiLocalStore === 'function' ? createKamiLocalStore({
    host: HOST,
    namespace: 'display',
    varKey: VAR_KEY,
    readVariables: readDisplayVars,
    writeVariables: writeDisplayVars,
    onScopeChange: function () {
      if (disposed || !mgr) { return; }
      if (!displayStore.isDirty()) {
        var local = displayStore.readLocal();
        if (local && local.data && local.ts > displayStore.getLoadedTs()) {
          mgr.reload();
          displayStore.save(JSON.parse(JSON.stringify(mgr.settings)), { silentDirty: true });
        }
      } else {
        displayStore.save(JSON.parse(JSON.stringify(mgr.settings)), { localOnly: true, silentDirty: true });
      }
    }
  }) : null;
  var store = {
    load: function () {
      if (displayStore) {
        var loaded = displayStore.load();
        if (loaded && loaded.source === 'local' && loaded.data && !readDisplayVars()[VAR_KEY]) {
          displayStore.save(JSON.parse(JSON.stringify(loaded.data)), { silentDirty: true });
        }
        return loaded ? loaded.data : null;
      }
      try { var all = readDisplayVars(); return all[VAR_KEY] || null; } catch (e) { return null; }
    },
    save: function (s) {
      try {
        var clean = JSON.parse(JSON.stringify(s));
        if (displayStore) { displayStore.save(clean); return; }
        if (typeof replaceVariables !== 'function') { return; }
        var all = readDisplayVars();
        all[VAR_KEY] = clean;
        replaceVariables(all, { type: 'script' });
      } catch (e) { log('⚠ 保存设置失败：' + e.message); }
    }
  };

  /* 「消息」一组的读写适配器：每次打开面板时现建，晚启动的 35 号脚本也能接上 */
  function ls() { try { return HOST.localStorage; } catch (e) { return null; } }
  function chatRefresh() { try { if (HOST.KamiChatFrontend && HOST.KamiChatFrontend.instance) { HOST.KamiChatFrontend.instance.refresh(); } } catch (e) { } }
  /* 全屏天气的开关与档位（localStorage，与消息前端共用同一组键）；变更后广播一声，运行库的天气层立即重读 */
  function weatherFxChanged() {
    try {
      var doc = HOST.document;
      if (!doc) { return; }
      var ev = doc.createEvent('Event');
      ev.initEvent('kami:weatherfx-changed', false, false);
      doc.dispatchEvent(ev);
    } catch (e) { }
  }
  function prefs() {
    var p = {};
    var nw = null;
    try { nw = HOST.KamiNameWrap || null; } catch (e) { nw = null; }
    if (nw && typeof nw.get === 'function' && typeof nw.set === 'function' && nw.MODES && nw.MODES.length) {
      p.nameWrap = {
        modes: nw.MODES.map(function (m) { return { id: String(m.id), label: m.label, demo: m.demo || m.label }; }),
        get: function () { try { return String(nw.get()); } catch (e) { return ''; } },
        set: function (id) { try { return nw.set(id) === true; } catch (e) { return false; } }
      };
    }
    var fe = null;
    try { fe = HOST.KamiChatFrontend && typeof HOST.KamiChatFrontend.setEnabled === 'function' ? HOST.KamiChatFrontend : null; } catch (e) { fe = null; }
    if (fe) {
      p.chatFrontend = {
        get: function () { try { return !!fe.enabled(); } catch (e) { return true; } },
        set: function (v) { try { return fe.setEnabled(!!v) === true; } catch (e) { return false; } }
      };
      /* 分块开关（消息前端 0.5 起才有；老版本的消息前端没有就不出这一组） */
      if (typeof fe.parts === 'function' && typeof fe.setPart === 'function') {
        p.chatParts = {
          get: function () { try { return fe.parts(); } catch (e) { return { body: true, think: true, search: true, options: true }; } },
          set: function (id, v) { try { return fe.setPart(id, !!v) === true; } catch (e) { return false; } }
        };
      }
    }
    var s = ls();
    if (s) {
      p.optionsFolded = {
        get: function () { try { return s.getItem('kami.options.folded') === '1'; } catch (e) { return false; } },
        set: function (v) { try { s.setItem('kami.options.folded', v ? '1' : '0'); chatRefresh(); return true; } catch (e) { return false; } }
      };
      p.skinColors = {
        get: function () { try { return s.getItem('kami.msg.skincolors') !== '0'; } catch (e) { return true; } },
        set: function (v) { try { s.setItem('kami.msg.skincolors', v ? '1' : '0'); chatRefresh(); return true; } catch (e) { return false; } }
      };
      p.weatherFx = {
        get: function () {
          try {
            var lv = s.getItem('kami.weatherfx.level');
            return { enabled: s.getItem('kami.weatherfx') !== '0', level: (lv === 'medium' || lv === 'strong') ? lv : 'light' };
          } catch (e) { return { enabled: true, level: 'light' }; }
        },
        setEnabled: function (v) { try { s.setItem('kami.weatherfx', v ? '1' : '0'); weatherFxChanged(); return true; } catch (e) { return false; } },
        setLevel: function (v) {
          try {
            s.setItem('kami.weatherfx.level', (v === 'medium' || v === 'strong') ? v : 'light');
            weatherFxChanged();
            return true;
          } catch (e) { return false; }
        }
      };
      p.optionMode = {
        get: function () {
          try {
            var v = s.getItem('kami-option-mode') || s.getItem('kami.options.mode');
            return (v === 'send' || v === 'pick') ? v : 'fill';
          } catch (e) { return 'fill'; }
        },
        set: function (v) {
          try {
            s.setItem('kami-option-mode', v);
            if (v === 'fill' || v === 'send') { s.setItem('kami.options.mode', v); }
            chatRefresh();
            return true;
          } catch (e) { return false; }
        }
      };
      p.optionsConfirmSend = {
        get: function () { try { return s.getItem('kami.options.confirmSend') === '1'; } catch (e) { return false; } },
        set: function (v) { try { s.setItem('kami.options.confirmSend', v ? '1' : '0'); chatRefresh(); return true; } catch (e) { return false; } }
      };
    }
    return p;
  }

  function open() {
    if (disposed || !rt || !mgr) { return; }
    var h = rt.React.createElement;
    rt.layer().open(LAYER_ID, h(rt.panels.DisplayPanel, { manager: mgr, prefs: prefs(), onClose: close }));
    isOpen = true;
  }
  function close() {
    isOpen = false;
    try { if (rt) { rt.layer().close(LAYER_ID); } } catch (e) { }
  }
  function toggle() { if (isOpen) { close(); } else { open(); } }

  function registerButton() {
    try {
      var defs = HOST.__hubDefs || (HOST.__hubDefs = []);
      for (var i = defs.length - 1; i >= 0; i -= 1) { if (defs[i] && defs[i].name === HUB_NAME) { defs.splice(i, 1); } }
      ownDef = {
        name: HUB_NAME,
        order: HUB_ORDER,
        tip: '显示：皮肤、配色、动效与消息显示（点击展开面板）',
        ping: Date.now(),
        alive: function () { return !disposed; },
        label: function () { return HUB_NAME; },
        ready: function () { return !!mgr; },
        absent: '显示面板还没就绪（🧩 运行库 是否开着？）',
        click: function () { toggle(); }
      };
      defs.push(ownDef);
      try { var ev = HOST.document.createEvent('Event'); ev.initEvent('kami-hub-def', false, false); HOST.dispatchEvent(ev); } catch (e) { }
    } catch (e) { log('⚠ 登记按钮失败：' + e.message); }
  }

  function boot(r) {
    if (disposed) { return; }
    if (timer) { clearTimeout(timer); timer = null; }
    try { if (HOST.KamiDisplay && typeof HOST.KamiDisplay.shutdown === 'function' && HOST.KamiDisplay.shutdown !== shutdown) { HOST.KamiDisplay.shutdown(); } } catch (e) { }
    if (mgr) { try { mgr.dispose(); } catch (e) { } mgr = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    rt = r;
    var entries = (typeof SKINS_NEXT !== 'undefined' && SKINS_NEXT) || [];
    try {
      mgr = new rt.SkinManager(store, rt, entries, HOST);
      mgr.apply();
    } catch (e) { log('⚠ 皮肤管理器启动失败：' + e.message); mgr = null; return; }
    try { HOST.KamiDisplay = { version: VERSION, alive: function () { return !disposed; }, open: open, close: close, toggle: toggle, manager: mgr, shutdown: shutdown }; } catch (e) { }
    if (displayStore) { displayStore.resolveScope(); }
    registerButton();
    /* 心跳：按钮中转站超过 3 分钟没收到 ping 就当登记方已死、撤下按钮（之前漏了这一条，按钮用一会儿就掉） */
    pingTimer = setInterval(function () { if (ownDef && !disposed) { ownDef.ping = Date.now(); } }, 2500);
    log('启动 v' + VERSION + '：' + entries.length + ' 套内置皮肤，当前「' + mgr.current.manifest.name + '」');
  }

  /* 运行库由另一个脚本加载，脚本是并行跑的：最多等 15 秒 */
  var waited = 0;
  function wait() {
    if (disposed) { return; }
    var r = HOST.KamiRuntimeNext;
    if (r && r.SkinManager && r.panels) { boot(r); return; }
    if ((waited += 100) > 15000) { log('⚠ 等不到新运行库（🧩 运行库 是否开着？）'); return; }
    timer = setTimeout(wait, 100);
  }

  function shutdown() {
    if (disposed) { return; }
    disposed = true;
    if (timer) { clearTimeout(timer); timer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    close();
    try {
      var defs = HOST.__hubDefs || [];
      for (var j = defs.length - 1; j >= 0; j -= 1) { if (defs[j] === ownDef) { defs.splice(j, 1); } }
      var ev = HOST.document.createEvent('Event'); ev.initEvent('kami-hub-def', false, false); HOST.dispatchEvent(ev);
    } catch (e) { }
    ownDef = null;
    if (mgr) { try { mgr.dispose(); } catch (e) { } mgr = null; }
    if (displayStore) { try { displayStore.dispose(); } catch (e) { } }
    try { if (HOST.KamiDisplay && HOST.KamiDisplay.shutdown === shutdown) { delete HOST.KamiDisplay; } } catch (e) { }
    try { if (hideHandler) { window.removeEventListener('pagehide', hideHandler); hideHandler = null; } } catch (e) { }
    try { if (readyHandler && HOST.document) { HOST.document.removeEventListener('kami-runtime-ready', readyHandler); readyHandler = null; } } catch (e) { }
    log('已注销');
  }
  hideHandler = function (ev) { if (ev && ev.persisted) { return; } shutdown(); };
  readyHandler = function () {
    if (disposed) { return; }
    var nr = HOST.KamiRuntimeNext;
    if (nr && nr.SkinManager && nr.panels && nr !== rt) { boot(nr); }
  };
  try { window.addEventListener('pagehide', hideHandler); } catch (e) { }
  try { if (HOST.document) { HOST.document.addEventListener('kami-runtime-ready', readyHandler); } } catch (e) { }
  wait();
})();
