/* ============================================================
 * 📦 数据迁移   v1.1
 * 酒馆助手（TavernHelper / JS-Slash-Runner）独立脚本
 * ------------------------------------------------------------
 * 长期可维护的版本化存档迁移器：
 *   - 检测到旧版 SOLVE 数据（如 v0.94 kami-state-v1 / schemaVersion < 3）时弹出确认窗
 *   - 支持一键下载迁移前 JSON 备份，用户确认后才开始程序化迁移
 *   - 以后结构升级只需在 src/scripts/_data-migrate.js 的 MIGRATIONS 中追加步骤
 *   - 暴露 HOST.KamiMigrate = { version, detect, open, migrate, exportBackup, status, shutdown }
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.1';
  var API_NAME = 'KamiMigrate';
  var INSTANCE_ID = 'kami-migrate-' + Date.now() + '-' + Math.floor(Math.random() * 1000000);

  /* @@KAMI_NARRATIVE_SCHEMA@@ */
  /* @@KAMI_DATA_MIGRATE@@ */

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
    for (i = c.length - 1; i >= 0; i--) {
      try { if (c[i].SillyTavern || c[i].KamiRuntimeNext) { return c[i]; } } catch (e) { }
    }
    for (i = 0; i < c.length; i++) {
      w = c[i];
      try { if (w && w.document && w.document.documentElement) { return w; } } catch (e) { }
    }
    return window;
  })();

  var HDOC = HOST.document || document;
  var dismissedChats = Object.create(null);
  var dialogClose = null;
  var disposed = false;
  var checkTimer = null;
  var unbindChat = null;
  var activeChat = '';
  var pending = null;
  var dialogRuntime = null;

  function stCtx() {
    try {
      if (HOST.SillyTavern && typeof HOST.SillyTavern.getContext === 'function') {
        return HOST.SillyTavern.getContext();
      }
    } catch (e) { }
    return null;
  }

  function runtimeNext() {
    try { return HOST.KamiRuntimeNext || null; } catch (e) { return null; }
  }

  function solveBridge() {
    try { return HOST.KamiSolve || null; } catch (e) { return null; }
  }

  function detect() {
    return detectLegacySolveChat(stCtx());
  }

  function downloadBackup() {
    var ctx = stCtx();
    var info = detectLegacySolveChat(ctx);
    /* 只读引用即可：这里只序列化成 JSON，不再额外深拷贝一份大存档 */
    var raw = readLegacySolveData(ctx);
    if (!raw) { return false; }
    var text = buildMigrationBackupJson(raw, info);
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = HDOC.createElement('a');
    var safeId = String(info.chatId || 'chat').replace(/[^\w\-\u4e00-\u9fa5]+/g, '_').slice(0, 48);
    a.href = url;
    a.download = 'kami-backup-v' + info.fromVersion + '-' + safeId + '-' + Date.now() + '.json';
    HDOC.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { if (a.parentNode) { a.parentNode.removeChild(a); } } catch (e0) { }
      try { URL.revokeObjectURL(url); } catch (e1) { }
    }, 1000);
    return true;
  }

  function emitChanged() {
    try { HDOC.dispatchEvent(new HOST.CustomEvent('kami:solve-changed', { detail: { migrated: true } })); } catch (e0) { }
    try { HDOC.dispatchEvent(new HOST.CustomEvent('kami:image-slots-changed', { detail: { migrated: true } })); } catch (e1) { }
  }

  async function runMigration() {
    var ctx = stCtx();
    if (!ctx) { throw new Error('未能获取酒馆上下文'); }
    var bridge = solveBridge();
    if (!bridge || !bridge.disposeLease || !bridge.reconnect || !bridge.submit) {
      throw new Error('请先启用工具箱并等待存档服务加载完成。');
    }
    if (typeof ctx.saveChat !== 'function') { throw new Error('酒馆保存功能尚未就绪。'); }
    if (!Array.isArray(ctx.chat) || !ctx.chat.some(function (m) { return m && !m.is_user && !m.is_system; })) {
      throw new Error('当前聊天没有可写入存档的 AI 回复。');
    }
    return executeChatMigration({
      getCtx: stCtx,
      disposeBridge: function () { return bridge.disposeLease(); },
      reconnectBridge: function () { return bridge.reconnect(); },
      saveChat: function () { return ctx.saveChat(); },
      saveMetadata: function () { if (ctx.saveMetadata) return ctx.saveMetadata(); },
      emitChanged: emitChanged
    });
  }

  function migrate() {
    if (!pending) {
      pending = runMigration().finally(function () {
        pending = null;
        if (!disposed) scheduleCheck(400);
      });
    }
    return pending;
  }

  function closeDialog() {
    dialogRuntime = null;
    if (dialogClose) {
      try { dialogClose(); } catch (e) { }
      dialogClose = null;
    }
  }

  // 引导读取本机确认记录后才决定是否弹出。等待期间不挂遮罩，也不消耗旧档检测的重试次数。
  function occupied(automatic) {
    var guide = HOST.KamiGuide;
    try {
      var state = guide && guide.status && guide.status();
      if (state && (state.open || (automatic && state.autoPending))) return true;
    } catch (e) { }
    if (HDOC.querySelector('dialog[open]')) return true;
    var host = HDOC.querySelector('kami-layer');
    var shadow = host && host.shadowRoot;
    if (!shadow) return false;
    if (shadow.querySelector('[data-k="dialog"][data-k-part="content"]')) return true;
    // 手动检查从工具箱打开，允许保留下面的工具箱面板。
    return !!(automatic && shadow.querySelector('[data-k="panel"]'));
  }

  function open(automatic, retries) {
    if (disposed || pending) return false;
    var rt = runtimeNext();
    if (!rt || !rt.React || !rt.layer || !rt.panels || !rt.panels.MigrateDialog) {
      return false;
    }
    var ctx = stCtx();
    // 长时间使用引导时，仅检查窗口状态，避免每次都重新统计旧档里的角色和图片。
    if (automatic === true && occupied(true)) {
      scheduleCheck(600, retries);
      return false;
    }
    var info = detectLegacySolveChat(ctx);
    if (!info.needed) return false;
    if (dialogClose && dialogRuntime === rt && activeChat === info.chatId) return true;
    closeDialog();
    if (automatic !== true && occupied(false)) return false;
    activeChat = info.chatId;
    function current() {
      var now = stCtx();
      return !disposed && now && now.characterId === ctx.characterId && now.groupId === ctx.groupId &&
        (info.chatId || now.chat === ctx.chat) &&
        String(now.chatId || '') === info.chatId;
    }
    function dismiss() {
      if (info.chatId) dismissedChats[info.chatId] = true;
      closeDialog();
    }
    var layer = rt.layer(HDOC);
    // layer.open 直接渲染第二个参数，不能传返回组件的工厂函数。
    dialogClose = layer.open('kami-migrate-dialog', rt.React.createElement(rt.panels.MigrateDialog, {
      info: info,
      onConfirm: async function () {
        if (!current() || !detect().needed) throw new Error('聊天或存档已变化，请重新检查。');
        return migrate();
      },
      onExportBackup: function () { if (current()) downloadBackup(); },
      onDismiss: dismiss,
      onClose: dismiss
    }));
    dialogRuntime = rt;
    return true;
  }

  function checkAndPrompt(retries) {
    if (disposed || pending) return;
    var ctx = stCtx();
    if (!unbindChat) bindEvents(ctx);
    var id = String(ctx && ctx.chatId || '');
    if (activeChat !== id || dialogRuntime !== runtimeNext()) closeDialog();
    activeChat = id;
    if (dialogClose || dismissedChats[id]) return;
    var cm = ctx && ctx.chatMetadata;
    if (!cm || !(cm.kami || (cm.variables && cm.variables.kami)) || !runtimeNext()) {
      if (retries > 0) scheduleCheck(1000, retries - 1);
      return;
    }
    open(true, retries);
  }

  function scheduleCheck(delayMs, retries) {
    if (disposed) return;
    if (checkTimer) { clearTimeout(checkTimer); checkTimer = null; }
    checkTimer = setTimeout(function () {
      checkTimer = null;
      checkAndPrompt(retries == null ? 15 : retries);
    }, delayMs);
  }

  function onChatChanged() {
    if (pending && String(stCtx()?.chatId || '') === activeChat) return;
    closeDialog();
    scheduleCheck(600);
  }
  function onReady() { scheduleCheck(250); }
  function bindEvents(ctx) {
    var bus = ctx && ctx.eventSource;
    var name = ctx && ctx.eventTypes && ctx.eventTypes.CHAT_CHANGED;
    if (bus && name && typeof bus.on === 'function') {
      bus.on(name, onChatChanged);
      unbindChat = function () { bus.removeListener(name, onChatChanged); };
    } else if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined' && tavern_events.CHAT_CHANGED) {
      var sub = eventOn(tavern_events.CHAT_CHANGED, onChatChanged);
      unbindChat = function () { if (typeof sub === 'function') sub(); else if (sub && sub.stop) sub.stop(); };
    }
  }

  function shutdown() {
    if (disposed) { return; }
    disposed = true;
    if (checkTimer) { clearTimeout(checkTimer); checkTimer = null; }
    closeDialog();
    HDOC.removeEventListener('kami-runtime-ready', onReady);
    HDOC.removeEventListener('kami:solve-changed', onReady);
    try { if (unbindChat) unbindChat(); } catch (e0) { }
    try {
      if (HOST[API_NAME] && HOST[API_NAME].__instanceId === INSTANCE_ID) {
        delete HOST[API_NAME];
      }
    } catch (e1) { }
  }

  if (HOST[API_NAME] && typeof HOST[API_NAME].shutdown === 'function') {
    try { HOST[API_NAME].shutdown(); } catch (e) { }
  }

  var api = {
    __instanceId: INSTANCE_ID,
    version: VERSION,
    targetSchemaVersion: CURRENT_SOLVE_SCHEMA_VERSION,
    targetDefId: TARGET_DEF_ID,
    detect: detect,
    open: open,
    migrate: migrate,
    exportBackup: downloadBackup,
    status: function () {
      var info = detect();
      return { version: VERSION, disposed: disposed, targetSchemaVersion: CURRENT_SOLVE_SCHEMA_VERSION, needed: info.needed, info: info };
    },
    shutdown: shutdown
  };

  HOST[API_NAME] = api;
  HDOC.addEventListener('kami-runtime-ready', onReady);
  HDOC.addEventListener('kami:solve-changed', onReady);
  bindEvents(stCtx());
  scheduleCheck(600);

  try {
    window.addEventListener('pagehide', function (ev) {
      if (ev && ev.persisted) { return; }
      shutdown();
    });
  } catch (e) { }
})();
