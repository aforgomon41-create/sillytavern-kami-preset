/* 🧪 消息前端 v0.2（frontend-rewrite 支线测试）
 * ------------------------------------------------------------------
 * 用新运行库（KamiRuntimeNext）的 chatFrontend 给每条 AI 回复加外壳：正文 / 思维链 / 搜索资料 / 行动选项。
 * v0.2（2026-10-29 用户实测意见）：**内容留在酒馆的 DOM 里**——正文由酒馆渲染（插件插的按钮、HTML 美化、酒馆的字体颜色都照常），
 * 思维链读酒馆原生思维链块（「💭 思维链」负责把它从正文流里搬进去），搜索资料 / 行动选项换掉酒馆助手的 iframe。
 * 与 main 的两个脚本分工：「💭 思维链」照常搬运、只是不美化；「📄 正文外壳」让位。本前端关掉（显示面板「消息前端」开关、
 * 或关掉本脚本）时，它们自动接回。
 * 皮肤：由「🧪 显示」脚本管；它没开时先用内置的「碎光」，跟随系统明暗。
 * 关闭 / 删除本脚本：pagehide 时 stop()——正文放回原处、宿主与样式全部移除，酒馆恢复原样。
 */
(function () {
  /* @@KAMI_SKINS_NEXT_DEFAULT@@ */
  /* @@KAMI_RESPONSE_PIPELINE@@ */
  /* @@KAMI_CACHE_USAGE@@ */
  /* @@KAMI_CACHE_METER@@ */
  var VERSION = '0.8';
  var ENABLE_KEY = 'kami.msgfe';   /* localStorage：'0' = 关（显示面板「消息前端」开关） */
  var PARTS_KEY = 'kami.msgfe.parts';   /* localStorage：分块开关 {"body":false,…}，只记关掉的；显示面板「消息前端」下面那一组 */
  var PART_IDS = ['body', 'think', 'search', 'options'];
  var SCENE_CLOCK_ID = 'prompt_kami_scene_clock';   /* 预设头部任务「🕰️ 场景时钟」：开时显示，关时内嵌与兜底一起消失 */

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
  var disposed = false, cf = null, unsubs = [], timer = null, rtRef = null, hideHandler = null, readyHandler = null;
  var thRecObserver = null, thRecChatEl = null, thRecRetryTimer = null, thRecUnsubs = [];
  var thRecRecovered = new WeakSet(), thRecPending = new Map(), thRecLastAt = new Map();
  var TH_REC_DEBOUNCE_MS = 180, TH_REC_COOLDOWN_MS = 500;
  function log(msg) { try { console.log('[消息前端] ' + msg); } catch (e) { } }

  /* ── .TH-render 静默被冲掉后的轻量恢复守卫（即使关闭消息前端外壳也工作） ──
     典型场景：RUBY 的 formatMarks / sex-combat 直接调 ST 的 updateMessageBlock(idx, m)
     而不派发 MESSAGE_UPDATED / CHARACTER_MESSAGE_RENDERED，导致酒馆助手（JS-Slash-Runner）
     的 .TH-render 与 iframe 全部退化成裸 <pre><code><!doctype html>...</code></pre>。 */
  function jsrRenderConfig() {
    var c = ctx();
    var r = c && c.extensionSettings && c.extensionSettings.tavern_helper && c.extensionSettings.tavern_helper.render;
    if (!r || r.enabled === false) { return null; }
    var d = (typeof r.depth === 'number' && isFinite(r.depth)) ? Math.max(0, Math.floor(r.depth)) : 0;
    return {
      allowStreaming: r.allow_streaming === true,
      depth: d,
      depthIgnoreHidden: r.depth_ignore_hidden === true
    };
  }
  function isInJsrDepth(mesId, cfg, chatArr) {
    if (cfg.depth <= 0) { return true; }
    if (!cfg.depthIgnoreHidden) { return mesId >= chatArr.length - cfg.depth; }
    var counted = 0, i;
    for (i = chatArr.length - 1; i >= 0; i--) {
      var msg = chatArr[i];
      if (!msg || msg.is_system) { continue; }
      counted++;
      if (i === mesId) { return true; }
      if (counted >= cfg.depth) { break; }
    }
    return false;
  }
  function looksLikeFrontendHtml(src) {
    return src.indexOf('html>') >= 0 || src.indexOf('<head>') >= 0 || src.indexOf('<body') >= 0;
  }
  function markExistingPresKnown(mesId) {
    var cfg = jsrRenderConfig();
    if (!cfg || !cfg.allowStreaming) { return; }
    var scope = null;
    if (typeof mesId === 'number' && isFinite(mesId) && mesId >= 0) {
      scope = HDOC.querySelector('#chat > .mes[mesid="' + mesId + '"] .mes_text');
      if (!scope) { return; }
      var pres1 = scope.querySelectorAll('pre');
      for (var i = 0; i < pres1.length; i++) { thRecRecovered.add(pres1[i]); }
      return;
    }
    var chat = HDOC.getElementById('chat');
    if (!chat) { return; }
    var pres = chat.querySelectorAll('.mes .mes_text pre');
    for (var j = 0; j < pres.length; j++) { thRecRecovered.add(pres[j]); }
  }
  function scheduleFloorThCheck(mesId, delayMs) {
    if (disposed || !(typeof mesId === 'number' && isFinite(mesId) && mesId >= 0)) { return; }
    var prev = thRecPending.get(mesId);
    if (prev) { clearTimeout(prev); }
    var waitMs = (typeof delayMs === 'number' && delayMs >= 0) ? delayMs : TH_REC_DEBOUNCE_MS;
    thRecPending.set(mesId, setTimeout(function () {
      thRecPending.delete(mesId);
      checkFloorTh(mesId);
    }, waitMs));
  }
  function checkFloorTh(mesId) {
    if (disposed) { return; }
    var cfg = jsrRenderConfig();
    if (!cfg) { return; }
    var c = ctx();
    var chatArr = c && c.chat;
    if (!Array.isArray(chatArr) || mesId < 0 || mesId >= chatArr.length) { return; }
    var m = chatArr[mesId];
    if (!m || m.is_user || m.is_system) { return; }
    if (!isInJsrDepth(mesId, cfg, chatArr)) { return; }
    if (stopVisible() && mesId === chatArr.length - 1) { return; }
    var mes = HDOC.querySelector('#chat > .mes[mesid="' + mesId + '"]');
    if (!mes || mes.getAttribute('is_user') === 'true' || mes.getAttribute('is_system') === 'true') { return; }
    if (mes.querySelector('.mes_streaming')) { return; }
    var text = mes.querySelector('.mes_text');
    if (!text) { return; }
    var curEdit = HDOC.getElementById('curEditTextarea');
    if (text.querySelector('textarea') || (curEdit && curEdit.closest('.mes_text') === text)) { return; }
    var pres = text.querySelectorAll('pre');
    if (!pres.length) { return; }
    var orphans = [];
    for (var i = 0; i < pres.length; i++) {
      var pre = pres[i];
      if (pre.closest('.TH-render')) { continue; }
      if (pre.hasAttribute('data-kami-msg-hidden') || pre.closest('[data-kami-msg-hidden]')) { continue; }
      if (thRecRecovered.has(pre)) { continue; }
      if (looksLikeFrontendHtml(pre.textContent || '')) { orphans.push(pre); }
    }
    if (!orphans.length) { return; }
    var now = Date.now();
    var elapsed = now - (thRecLastAt.get(mesId) || 0);
    if (elapsed < TH_REC_COOLDOWN_MS) {
      scheduleFloorThCheck(mesId, TH_REC_COOLDOWN_MS - elapsed + 20);
      return;
    }
    for (var j = 0; j < orphans.length; j++) { thRecRecovered.add(orphans[j]); }
    thRecLastAt.set(mesId, now);
    var evTypes = c.eventTypes || {};
    var evName = cfg.allowStreaming ? evTypes.CHARACTER_MESSAGE_RENDERED : evTypes.MESSAGE_UPDATED;
    if (evName && c.eventSource && typeof c.eventSource.emit === 'function') {
      try {
        Promise.resolve(c.eventSource.emit(evName, mesId)).catch(function () { });
      } catch (e) { }
    }
  }
  function onThMutations(records) {
    if (disposed || !records || !records.length) { return; }
    var touched = new Set();
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      var el = r.target && (r.target.nodeType === 1 ? r.target : r.target.parentElement);
      if (!el) { continue; }
      if (el.closest('.TH-render, [data-kami-msg-host], [data-kami-img-host], [data-kami-resume-bar]')) { continue; }
      var mesText = el.closest('.mes_text');
      if (mesText) {
        if (mesText.querySelector('pre')) {
          var mes = mesText.closest('.mes[mesid]');
          if (mes) {
            var id = Number(mes.getAttribute('mesid'));
            if (isFinite(id) && id >= 0) { touched.add(id); }
          }
        }
        continue;
      }
      if (r.type === 'childList' && r.addedNodes && r.addedNodes.length) {
        for (var j = 0; j < r.addedNodes.length; j++) {
          var n = r.addedNodes[j];
          if (!n || n.nodeType !== 1) { continue; }
          if (n.matches && n.matches('.mes[mesid]') && n.querySelector('.mes_text pre')) {
            var nid = Number(n.getAttribute('mesid'));
            if (isFinite(nid) && nid >= 0) { touched.add(nid); }
          } else if (n.querySelectorAll) {
            var nested = n.querySelectorAll('.mes[mesid]');
            for (var k = 0; k < nested.length; k++) {
              if (nested[k].querySelector('.mes_text pre')) {
                var kid = Number(nested[k].getAttribute('mesid'));
                if (isFinite(kid) && kid >= 0) { touched.add(kid); }
              }
            }
          }
        }
      }
    }
    touched.forEach(function (mid) { scheduleFloorThCheck(mid, TH_REC_DEBOUNCE_MS); });
  }
  function attachThObserver() {
    if (disposed) { return false; }
    var chat = HDOC.getElementById('chat');
    if (!chat) { return false; }
    if (thRecObserver && thRecChatEl === chat) { return true; }
    if (thRecObserver) { try { thRecObserver.disconnect(); } catch (e) { } thRecObserver = null; }
    var MO = HOST.MutationObserver || MutationObserver;
    if (!MO) { return false; }
    thRecChatEl = chat;
    thRecObserver = new MO(onThMutations);
    thRecObserver.observe(chat, { childList: true, subtree: true });
    return true;
  }
  function startThRecovery() {
    stopThRecovery();
    if (disposed) { return; }
    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined') {
      var sub = function (name, fn) {
        var ev = tavern_events[name];
        if (!ev) { return; }
        try { var s = eventOn(ev, fn); if (s) { thRecUnsubs.push(s); } } catch (e) { }
      };
      sub('CHAT_CHANGED', function () {
        thRecLastAt.clear();
        attachThObserver();
        setTimeout(function () { if (!disposed) { markExistingPresKnown(); } }, 0);
      });
      sub('CHARACTER_MESSAGE_RENDERED', function (id) {
        var n = Number(id);
        setTimeout(function () {
          if (!disposed) { markExistingPresKnown(isFinite(n) && String(id) !== '' && typeof id !== 'object' ? n : undefined); }
        }, 0);
      });
    }
    if (!attachThObserver()) {
      var tries = 0;
      (function retryAttach() {
        if (disposed || attachThObserver()) { thRecRetryTimer = null; return; }
        if (++tries < 50) { thRecRetryTimer = setTimeout(retryAttach, 200); }
      })();
    } else {
      markExistingPresKnown();
    }
  }
  function stopThRecovery() {
    if (thRecRetryTimer) { clearTimeout(thRecRetryTimer); thRecRetryTimer = null; }
    if (thRecObserver) { try { thRecObserver.disconnect(); } catch (e) { } thRecObserver = null; }
    thRecChatEl = null;
    thRecPending.forEach(function (tid) { try { clearTimeout(tid); } catch (e) { } });
    thRecPending.clear();
    thRecLastAt.clear();
    thRecUnsubs.forEach(function (u) { try { if (typeof u === 'function') { u(); } else if (u && typeof u.stop === 'function') { u.stop(); } } catch (e) { } });
    thRecUnsubs = [];
  }

  /* 酒馆的 getContext() 每次都新拼一个大对象：流式时每个片段都要扫描，一轮里取消息、数楼层、渲染各叫一次，手机上很显眼。
     同一轮（同一个任务）里复用一次（chat 是活数组，取到的始终是最新内容；下一个微任务就作废） */
  var ctxCache = null;
  function ctx() {
    if (ctxCache) { return ctxCache; }
    try { ctxCache = SillyTavern.getContext(); } catch (e) { return null; }
    Promise.resolve().then(function () { ctxCache = null; });
    return ctxCache;
  }
  /* 读「🕰️ 场景时钟」条目的实时开关：只认 prompt_order（character_id 100001，酒馆原生开关与「🌟 预设设置」改的就是它）；
     条目本身不存在（例如旧预设没更新过来）时默认关——不凭空显示时计。 */
  function sceneClockEntryEnabled() {
    try {
      var c = ctx();
      var s = (c && c.chatCompletionSettings) || HOST.oai_settings;
      if (!s) { return false; }
      var list = (s.prompts || []).some(function (p) { return p && p.identifier === SCENE_CLOCK_ID; });
      if (!list) { return false; }
      var po = s.prompt_order || [], order = null, i;
      for (i = 0; i < po.length; i++) {
        if (po[i] && po[i].character_id === 100001 && po[i].order) { order = po[i].order; break; }
      }
      if (!order) {
        for (i = 0; i < po.length; i++) { if (po[i] && po[i].order && (!order || po[i].order.length > order.length)) { order = po[i].order; } }
      }
      if (!order) { return false; }
      for (i = 0; i < order.length; i++) {
        if (order[i] && order[i].identifier === SCENE_CLOCK_ID) { return order[i].enabled === true; }
      }
      return false;
    } catch (e) { return false; }
  }
  function enabledPref() { try { return HOST.localStorage.getItem(ENABLE_KEY) !== '0'; } catch (e) { return true; } }
  /* 分块开关：缺省全开；只有明确写了 false 的那块交回酒馆 */
  function partsPref() {
    var out = { body: true, think: true, search: true, options: true };
    try {
      var j = JSON.parse(HOST.localStorage.getItem(PARTS_KEY) || '{}') || {};
      PART_IDS.forEach(function (k) { if (j[k] === false) { out[k] = false; } });
    } catch (e) { }
    return out;
  }
  function setPart(id, v) {
    if (PART_IDS.indexOf(id) < 0) { return false; }
    var cur = partsPref(), save = {};
    cur[id] = !!v;
    PART_IDS.forEach(function (k) { if (!cur[k]) { save[k] = false; } });
    try { HOST.localStorage.setItem(PARTS_KEY, JSON.stringify(save)); } catch (e) { return false; }
    /* 思维链：交回时让「💭 思维链」重新美化；收回时先让它收起装饰 */
    if (id === 'think' && v) { oldScripts('release'); }
    if (cf) { cf.refresh(); }
    if (id === 'think' && !v) { setTimeout(function () { oldScripts('scan'); }, 0); }
    log('分块开关：' + id + (v ? ' 开' : ' 关（交回酒馆原样）'));
    return true;
  }
  /* 「📄 正文外壳」「💭 思维链」：我们接管时让它们收起装饰；我们退出后让它们重新扫一遍 */
  function oldScripts(fn) {
    ['KamiBodyShell', 'KamiCot'].forEach(function (n) { try { var a = HOST[n]; if (a && typeof a[fn] === 'function') { a[fn](); } } catch (e) { } });
  }
  /* 酒馆用行内样式开关停止键（$('#mes_stop').css({ display: 'flex' / 'none' })）：先读行内样式。
     不要每次都 getComputedStyle——流式时每个片段都会问一次，强制整页重算样式，长回复越到后面越卡（用户 2026-11-15 报：八千字以后整个酒馆卡死） */
  function stopVisible() {
    var b = HDOC.getElementById('mes_stop');
    if (!b) { return false; }
    var d = b.style.display;
    if (d) { return d !== 'none'; }
    return HOST.getComputedStyle(b).display !== 'none';
  }

  /* 行动选项：填入（追加或替换）、发送与撤销 */
  function input() { return HDOC.getElementById('send_textarea'); }
  function setInput(el, v) {
    el.value = v;
    try { el.dispatchEvent(new HOST.Event('input', { bubbles: true })); } catch (e) { }
  }
  function fill(text, meta) {
    var el = input();
    if (!el) { return { ok: false, message: '未找到酒馆输入框' }; }
    var prev = String(el.value || '');
    var cur = prev.replace(/\s+$/, '');
    var next = (meta && meta.replace) ? text : (cur ? cur + '\n' + text : text);
    setInput(el, next);
    var focusInput = function () {
      try { el.focus(); el.selectionStart = el.selectionEnd = el.value.length; el.scrollIntoView({ block: 'nearest' }); } catch (e) { }
    };
    var coarse = false;
    try { coarse = !!(HOST.matchMedia && HOST.matchMedia('(pointer: coarse)').matches); } catch (e) { }
    if ((meta && meta.focus === true) || !coarse) {
      try { el.focus({ preventScroll: true }); el.selectionStart = el.selectionEnd = el.value.length; } catch (e) { }
    }
    return {
      ok: true,
      undo: function () {
        if (String(el.value || '') !== next) { return false; }
        setInput(el, prev);
        return true;
      },
      focusInput: focusInput
    };
  }
  /* 发送：走酒馆自己的发送流程（选项内容放进输入框 → 点发送键），不用斜杠命令。
     ⚠️ 不用酒馆助手的 generate()：它只生成文本、不写进聊天（2026-10-28 测试酒馆实测；旧行动选项前端也踩了这个坑）。
     输入框里原来有用户写了一半的内容：发送后酒馆会清空输入框，再把原来的内容放回去 */
  function send(text) {
    if (stopVisible()) { return { ok: false, message: '正在生成中，请稍候' }; }
    var el = input(), btn = HDOC.getElementById('send_but');
    if (!el || !btn) { return { ok: false, message: '未找到酒馆输入框或发送按钮' }; }
    var keep = String(el.value || '');
    setInput(el, text);
    try { btn.click(); } catch (e) { setInput(el, keep); return { ok: false, message: '发送失败，请手动发送' }; }
    var tries = 0;
    (function restore() {
      if (disposed) { return; }
      if (el.value === '') { if (keep.trim()) { setInput(el, keep); } return; }
      if (++tries < 40) { setTimeout(restore, 50); return; }
      if (el.value === text) { setInput(el, keep); }
    })();
    return { ok: true };
  }

  function boot(rt) {
    if (disposed) { return; }
    if (timer) { clearTimeout(timer); timer = null; }
    try { if (HOST.KamiChatFrontend && typeof HOST.KamiChatFrontend.shutdown === 'function' && HOST.KamiChatFrontend.shutdown !== shutdown) { HOST.KamiChatFrontend.shutdown(); } } catch (e) { }
    unsubs.forEach(function (u) { try { if (typeof u === 'function') { u(); } else if (u && typeof u.stop === 'function') { u.stop(); } } catch (e) { } });
    unsubs = [];
    if (cf) { try { cf.stop(); } catch (e) { } cf = null; }
    startThRecovery();
    /* 皮肤归「🎨 显示」管（它记住用户选的皮肤）；它没在运行、运行库还是兜底皮肤时，才先套内置的默认皮肤（series.json 的 default） */
    var skin = (SKINS_NEXT || [])[0];   /* 构建只内联默认皮肤（series.json 的 default） */
    var managed = false;
    try { managed = !!(HOST.KamiDisplay && HOST.KamiDisplay.alive()) || rt.current().attrs['data-k-skin'] !== 'fallback'; } catch (e) { managed = false; }
    if (skin && !managed) {
      try { rt.applySkin(skin.manifest, { scheme: 'auto', density: 'cozy', motion: 'full', fontScale: 1 }, { skinCss: skin.css, assetUrls: skin.assetUrls }); }
      catch (e) { log('套皮肤失败，用运行库内置兜底：' + e.message); }
    }
    rtRef = rt;
    try { HOST.KamiChatFrontend = { version: VERSION, active: function () { return !disposed && !!cf; }, enabled: enabledPref, setEnabled: setEnabled, parts: partsPref, setPart: setPart, get instance() { return cf; }, shutdown: shutdown }; } catch (e) { }
    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined') {
      var on = function (name, fn) { var ev = tavern_events[name]; if (!ev) { return; } try { var s = eventOn(ev, fn); if (s) { unsubs.push(s); } } catch (e) { } };
      /* 事件只叫一次全部重查（rescan：内容没变的不重画）；旧版运行库没有 rescan 时退回 refresh */
      try {
        unsubs.push(mountKamiCacheMeter(HOST, rt, ctx, on, kamiResponsePipeline(HOST)));
      } catch (e) { log('缓存用量显示未启动：' + e.message); }
      var again = function () { if (cf) { if (typeof cf.rescan === 'function') { cf.rescan(); } else { cf.refresh(); } } };
      /* 生成开始 / 结束 / 收到新回复：只重查当前与原先最新的 AI 楼层（结束时会连来几个事件）；
         旧版运行库没有 rescanRecent 时退回全量重查。删楼、切聊天与第三方生图的异常场景仍走 again 全扫兜底。 */
      var recent = function () {
        if (!cf) { return; }
        if (typeof cf.rescanRecent === 'function') { cf.rescanRecent(); }
        else if (typeof cf.rescan === 'function') { cf.rescan(); }
        else { cf.refresh(); }
      };
      on('GENERATION_STARTED', recent);
      ['OAI_PRESET_CHANGED_AFTER', 'SETTINGS_UPDATED'].forEach(function (n) { on(n, function () { if (cf) { cf.refresh(); } }); });
      var nearTimer, lateTimer;
      var cancelFollowups = function () { clearTimeout(nearTimer); clearTimeout(lateTimer); };
      unsubs.push(cancelFollowups);
      ['GENERATION_ENDED', 'GENERATION_STOPPED', 'MESSAGE_RECEIVED'].forEach(function (n) {
        on(n, function () {
          recent();
          cancelFollowups();
          nearTimer = setTimeout(recent, 300);
          lateTimer = setTimeout(recent, 1200);
        });
      });
      ['CHAT_CHANGED', 'MESSAGE_DELETED'].forEach(function (n) {
        on(n, function () {
          again();
          cancelFollowups();
          nearTimer = setTimeout(again, 300);
          lateTimer = setTimeout(again, 1200);
        });
      });
      /* 只涉及一楼的事件：只重查那一楼（长聊天里流式每个片段都全部重画太重）；参数不是楼层号时按最后一楼 */
      var one = function (id) { if (cf) { var n = Number(id); cf.touch(isFinite(n) && String(id) !== '' && typeof id !== 'object' ? n : undefined); } };
      ['MESSAGE_UPDATED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED', 'CHARACTER_MESSAGE_RENDERED', 'MESSAGE_REASONING_EDITED', 'MESSAGE_REASONING_DELETED'].forEach(function (n) { on(n, one); });
      ['STREAM_TOKEN_RECEIVED', 'STREAM_REASONING_DONE'].forEach(function (n) { on(n, function () { one(); }); });
      try {
        var imgRescanTimer = null;
        var scheduleImgRescan = function () {
          if (imgRescanTimer) { return; }
          imgRescanTimer = setTimeout(function () { imgRescanTimer = null; again(); }, 120);
        };
        var onImgEv = function (ev) {
          var mid = ev && ev.detail && typeof ev.detail.mesId === 'number' ? ev.detail.mesId : -1;
          if (mid >= 0) { one(mid); } else { scheduleImgRescan(); }
        };
        var onSolveEv = function () { scheduleImgRescan(); };
        var onResumeEv = function (ev) {
          var mid = ev && ev.detail && typeof ev.detail.mesId === 'number' ? ev.detail.mesId : -1;
          if (mid >= 0) { one(mid); } else { scheduleImgRescan(); }
        };
        HDOC.addEventListener('kami:image-slots-changed', onImgEv);
        HDOC.addEventListener('kami:solve-changed', onSolveEv);
        HDOC.addEventListener('kami:resume-changed', onResumeEv);
        unsubs.push(function () {
          if (imgRescanTimer) { try { clearTimeout(imgRescanTimer); } catch (e) { } imgRescanTimer = null; }
          try { HDOC.removeEventListener('kami:image-slots-changed', onImgEv); } catch (e) { }
          try { HDOC.removeEventListener('kami:solve-changed', onSolveEv); } catch (e) { }
          try { HDOC.removeEventListener('kami:resume-changed', onResumeEv); } catch (e) { }
        });
      } catch (e) { }
    }
    if (enabledPref()) { startFrontend(); } else { log('启动 v' + VERSION + '：消息前端已在显示面板里关闭'); }
  }

  function startFrontend() {
    if (disposed || cf || !rtRef) { return; }
    var rt = rtRef;
    cf = rt.chatFrontend({
      chat: function () { return HDOC.getElementById('chat'); },
      getMessage: function (id) {
        var c = ctx(); var m = c && c.chat[id];
        if (!m) { return undefined; }
        var r = m.extra && typeof m.extra.reasoning === 'string' ? m.extra.reasoning : '';
        return { mes: String(m.mes || ''), isUser: !!m.is_user, isSystem: !!m.is_system, reasoning: r };
      },
      /* 统一管线：思维链 / 搜索资料 / 行动选项的内容交给酒馆自己的渲染（Markdown、HTML 美化、正则与正文一致） */
      format: function (md, o) {
        var c = ctx();
        if (!c || typeof c.messageFormatting !== 'function') { return null; }
        try { var m = c.chat[o.id]; return String(c.messageFormatting(md, m ? m.name : '', false, false, o.id, {}, !!o.reasoning)); } catch (e) { return null; }
      },
      parts: partsPref,
      sceneClockEnabled: sceneClockEntryEnabled,
      sceneClockEditor: function (id) {
        var chatId, msg, swipe, raw;
        return {
          begin: function () {
            var c = ctx();
            chatId = c && c.chatId;
            msg = c && c.chat && c.chat[id];
            swipe = msg && msg.swipe_id;
            raw = msg && msg.mes;
          },
          save: async function (mesId, fields) {
            var c = ctx();
            if (disposed || !c || c.chatId !== chatId || !msg || id !== mesId || !c.chat ||
                c.chat[id] !== msg || msg.swipe_id !== swipe || msg.mes !== raw) {
              throw new Error('聊天或回复已改变，请重新打开时钟');
            }
            var save = c.saveChat || c.saveChatConditional;
            if (typeof save !== 'function') { throw new Error('当前无法保存聊天'); }
            var next = rt.upsertSceneStateInRaw(raw, fields);
            if (next === raw) { return; }
            var swipes = msg.swipes;
            var hasSwipe = Array.isArray(swipes) && Number.isInteger(swipe) && swipe >= 0 && swipe < swipes.length;
            var before = hasSwipe ? swipes[swipe] : null;
            msg.mes = next;
            if (hasSwipe) { swipes[swipe] = next; }
            try {
              if ((await save.call(c)) === false) { throw new Error('聊天未保存，请重试'); }
            } catch (err) {
              if (msg.swipe_id === swipe && msg.mes === next) { msg.mes = raw; }
              if (hasSwipe && swipes[swipe] === next) { swipes[swipe] = before; }
              throw err;
            }
            if (cf && ctx() && ctx().chat[id] === msg) { cf.touch(id); }
          }
        };
      },
      skinColors: function () { try { return HOST.localStorage.getItem('kami.msg.skincolors') !== '0'; } catch (e) { return true; } },
      liveThink: function () { try { return HOST.KamiCot && typeof HOST.KamiCot.live === 'function' ? HOST.KamiCot.live() : null; } catch (e) { return null; } },
      count: function () { var c = ctx(); return c ? c.chat.length : 0; },
      /* 「正在生成」以停止键为准：酒馆统计提示词（dry run）时也发 GENERATION_STARTED，却没有对应的结束事件，
         拿事件记状态会一直卡在「生成中」（2026-10-28 实测）。事件只用来叫一次重画 */
      generating: stopVisible,
      imageSlots: function () { try { return HOST.KamiImageGen && typeof HOST.KamiImageGen.slotApi === 'function' ? HOST.KamiImageGen.slotApi() : null; } catch (e) { return null; } },
      worldThreads: function () { try { return HOST.KamiPostProc && typeof HOST.KamiPostProc.threadsApi === 'function' ? HOST.KamiPostProc.threadsApi() : null; } catch (e) { return null; } },
      resumeBar: function () { try { return HOST.KamiGuard && typeof HOST.KamiGuard.resumeApi === 'function' ? HOST.KamiGuard.resumeApi() : null; } catch (e) { return null; } },
      onPick: function (item, mode, meta) { return mode === 'send' ? send(item.content) : fill(item.content, meta); }
    });
    /* 先让「📄 正文外壳」「💭 思维链」收起已有的装饰（它们的 dress 看 active() 让位），再开始接管 */
    oldScripts('release');
    cf.start();
    log('启动 v' + VERSION + '：已接管 ' + cf.size + ' 处');
  }

  function stopFrontend() {
    if (!cf) { return; }
    try { cf.stop(); } catch (e) { }
    cf = null;
    oldScripts('scan');
    log('消息前端已关闭：交回酒馆与「📄 正文外壳」「💭 思维链」');
  }

  /* 显示面板的「消息前端」开关 */
  function setEnabled(v) {
    if (disposed) { return false; }
    try { HOST.localStorage.setItem(ENABLE_KEY, v ? '1' : '0'); } catch (e) { return false; }
    if (v) {
      if (!rtRef) { return false; }
      startFrontend();
      return !!cf;
    } else {
      stopFrontend();
      return true;
    }
  }

  /* 运行库由另一个脚本加载，脚本是并行跑的：最多等 15 秒 */
  var waited = 0;
  function wait() {
    if (disposed) { return; }
    var rt = HOST.KamiRuntimeNext;
    if (rt && rt.chatFrontend) { boot(rt); return; }
    if ((waited += 100) > 15000) { log('⚠ 等不到新运行库（🧩 运行库 是否开着？）'); return; }
    timer = setTimeout(wait, 100);
  }

  function shutdown() {
    if (disposed) { return; }
    disposed = true;
    if (timer) { clearTimeout(timer); timer = null; }
    unsubs.forEach(function (u) { try { if (typeof u === 'function') { u(); } else if (u && typeof u.stop === 'function') { u.stop(); } } catch (e) { } });
    unsubs = [];
    stopThRecovery();
    if (cf) { try { cf.stop(); } catch (e) { } cf = null; oldScripts('scan'); }
    try { if (HOST.KamiChatFrontend && HOST.KamiChatFrontend.shutdown === shutdown) { delete HOST.KamiChatFrontend; } } catch (e) { }
    try { if (hideHandler) { window.removeEventListener('pagehide', hideHandler); hideHandler = null; } } catch (e) { }
    try { if (readyHandler && HDOC) { HDOC.removeEventListener('kami-runtime-ready', readyHandler); readyHandler = null; } } catch (e) { }
    log('已注销');
  }
  hideHandler = function (ev) { if (ev && ev.persisted) { return; } shutdown(); };
  readyHandler = function () {
    if (disposed) { return; }
    var nr = HOST.KamiRuntimeNext;
    if (nr && nr.chatFrontend && nr !== rtRef) { boot(nr); }
  };
  try { window.addEventListener('pagehide', hideHandler); } catch (e) { }
  try { if (HDOC) { HDOC.addEventListener('kami-runtime-ready', readyHandler); } } catch (e) { }
  startThRecovery();
  wait();
})();
