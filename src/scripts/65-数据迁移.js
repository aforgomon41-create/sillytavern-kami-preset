/* ============================================================
 * 📦 数据迁移   v1.0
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

  var VERSION = '1.0';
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
  var chatChangedHandler = null;
  var lastChatId = '';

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
    var raw = extractLegacySolveData(ctx);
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

  async function migrate() {
    var ctx = stCtx();
    if (!ctx) { throw new Error('未能获取酒馆上下文'); }
    return executeChatMigration({
      getCtx: function () { return stCtx(); },
      disposeBridge: async function () {
        var b = solveBridge();
        if (b && typeof b.disposeLease === 'function') { await b.disposeLease(); }
        else if (b && typeof b.dispose === 'function') { await b.dispose(); }
      },
      reconnectBridge: async function () {
        var b = solveBridge();
        if (b && typeof b.reconnect === 'function') { return await b.reconnect(); }
        if (b && typeof b.ensureReady === 'function') { await b.ensureReady(); return b; }
        return b;
      },
      saveChat: async function () {
        var c = stCtx();
        if (c && typeof c.saveChat === 'function') { await c.saveChat(); }
      },
      saveMetadata: async function () {
        var c = stCtx();
        if (c && typeof c.saveMetadata === 'function') { await c.saveMetadata(); }
      },
      emitChanged: emitChanged
    });
  }

  function closeDialog() {
    if (dialogClose) {
      try { dialogClose(); } catch (e) { }
      dialogClose = null;
    }
  }

  function open(opts) {
    var force = !!(opts && opts.force);
    var info = detect();
    if (!info.needed && !force) { return false; }
    var rt = runtimeNext();
    if (!rt || !rt.panels || !rt.panels.MigrateDialog) {
      return false;
    }
    closeDialog();
    var layer = rt.layer(HDOC);
    dialogClose = layer.open('kami-migrate-dialog', function () {
      return rt.React.createElement(rt.panels.MigrateDialog, {
        info: info,
        onConfirm: migrate,
        onExportBackup: downloadBackup,
        onDismiss: function () {
          if (info.chatId) { dismissedChats[info.chatId] = true; }
          closeDialog();
        },
        onClose: closeDialog
      });
    });
    return true;
  }

  function checkAndPrompt() {
    if (disposed) { return; }
    var info = detect();
    if (!info.needed) { return; }
    if (info.chatId && dismissedChats[info.chatId]) { return; }
    if (dialogClose) { return; }
    if (!open({ force: false })) {
      /* 运行库尚未就绪时短暂重试一次 */
      setTimeout(function () {
        if (!disposed && detect().needed && !(info.chatId && dismissedChats[info.chatId]) && !dialogClose) {
          open({ force: false });
        }
      }, 1500);
    }
  }

  function scheduleCheck(delayMs) {
    if (checkTimer) { clearTimeout(checkTimer); checkTimer = null; }
    checkTimer = setTimeout(function () {
      checkTimer = null;
      checkAndPrompt();
    }, delayMs || 1200);
  }

  function bindEvents() {
    var ctx = stCtx();
    if (ctx && ctx.eventSource && ctx.eventTypes && ctx.eventTypes.CHAT_CHANGED) {
      chatChangedHandler = function () {
        var cur = stCtx();
        var cid = cur ? String(cur.chatId || '') : '';
        if (cid !== lastChatId) {
          lastChatId = cid;
          closeDialog();
          scheduleCheck(900);
        }
      };
      ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED, chatChangedHandler);
    }
  }

  function shutdown() {
    if (disposed) { return; }
    disposed = true;
    if (checkTimer) { clearTimeout(checkTimer); checkTimer = null; }
    closeDialog();
    try {
      var ctx = stCtx();
      if (ctx && ctx.eventSource && ctx.eventTypes && ctx.eventTypes.CHAT_CHANGED && chatChangedHandler) {
        ctx.eventSource.removeListener(ctx.eventTypes.CHAT_CHANGED, chatChangedHandler);
      }
    } catch (e0) { }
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
    open: function () { return open({ force: true }); },
    migrate: migrate,
    exportBackup: downloadBackup,
    status: function () {
      var info = detect();
      return { version: VERSION, disposed: disposed, targetSchemaVersion: CURRENT_SOLVE_SCHEMA_VERSION, needed: info.needed, info: info };
    },
    shutdown: shutdown
  };

  HOST[API_NAME] = api;
  bindEvents();
  scheduleCheck(1800);

  try {
    window.addEventListener('pagehide', function (ev) {
      if (ev && ev.persisted) { return; }
      shutdown();
    });
  } catch (e) { }
})();
