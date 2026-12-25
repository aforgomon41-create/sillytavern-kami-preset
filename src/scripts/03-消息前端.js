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
  var VERSION = '0.6';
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
  function log(msg) { try { console.log('[消息前端] ' + msg); } catch (e) { } }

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
      if (HOST.KamiVars && typeof HOST.KamiVars.getModuleMode === 'function') {
        return HOST.KamiVars.getModuleMode('scene') !== 'off';
      }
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
      var again = function () { if (cf) { if (typeof cf.rescan === 'function') { cf.rescan(); } else { cf.refresh(); } } };
      on('GENERATION_STARTED', again);
      ['OAI_PRESET_CHANGED_AFTER', 'SETTINGS_UPDATED'].forEach(function (n) { on(n, function () { if (cf) { cf.refresh(); } }); });
      var nearTimer, lateTimer;
      var cancelFollowups = function () { clearTimeout(nearTimer); clearTimeout(lateTimer); };
      unsubs.push(cancelFollowups);
      ['GENERATION_ENDED', 'GENERATION_STOPPED', 'CHAT_CHANGED', 'MESSAGE_RECEIVED'].forEach(function (n) {
        on(n, function () {
          again();
          cancelFollowups();
          nearTimer = setTimeout(again, 300);
          lateTimer = setTimeout(again, 1200);
        });
      });
      /* 只涉及一楼的事件：只重查那一楼（长聊天里流式每个片段都全部重画太重）；参数不是楼层号时按最后一楼 */
      var one = function (id) { if (cf) { var n = Number(id); cf.touch(isFinite(n) && String(id) !== '' && typeof id !== 'object' ? n : undefined); } };
      on('MESSAGE_DELETED', again);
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
        HDOC.addEventListener('kami:vars-ready', onSolveEv);
        HDOC.addEventListener('kami:vars-changed', onSolveEv);
        HDOC.addEventListener('kami:resume-changed', onResumeEv);
        unsubs.push(function () {
          if (imgRescanTimer) { try { clearTimeout(imgRescanTimer); } catch (e) { } imgRescanTimer = null; }
          try { HDOC.removeEventListener('kami:image-slots-changed', onImgEv); } catch (e) { }
          try { HDOC.removeEventListener('kami:solve-changed', onSolveEv); } catch (e) { }
          try { HDOC.removeEventListener('kami:vars-ready', onSolveEv); } catch (e) { }
          try { HDOC.removeEventListener('kami:vars-changed', onSolveEv); } catch (e) { }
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
      floorScene: function (mesId) {
        try {
          if (!HOST.KamiVars || typeof HOST.KamiVars.sceneApi !== 'function') { return null; }
          var c = ctx();
          var m = c && c.chat && c.chat[mesId];
          if (!m) { return null; }
          var sw = typeof m.swipe_id === 'number' ? Math.floor(m.swipe_id) : 0;
          return HOST.KamiVars.sceneApi().getFloor('f' + mesId + '_s' + sw);
        } catch (e) { return null; }
      },
      skinColors: function () { try { return HOST.localStorage.getItem('kami.msg.skincolors') !== '0'; } catch (e) { return true; } },
      liveThink: function () { try { return HOST.KamiCot && typeof HOST.KamiCot.live === 'function' ? HOST.KamiCot.live() : null; } catch (e) { return null; } },
      count: function () { var c = ctx(); return c ? c.chat.length : 0; },
      /* 「正在生成」以停止键为准：酒馆统计提示词（dry run）时也发 GENERATION_STARTED，却没有对应的结束事件，
         拿事件记状态会一直卡在「生成中」（2026-10-28 实测）。事件只用来叫一次重画 */
      generating: stopVisible,
      imageSlots: function () { try { return HOST.KamiImageGen && typeof HOST.KamiImageGen.slotApi === 'function' ? HOST.KamiImageGen.slotApi() : null; } catch (e) { return null; } },
      worldThreads: function () {
        try {
          if (HOST.KamiVars && typeof HOST.KamiVars.threadsApi === 'function') { return HOST.KamiVars.threadsApi(); }
          return HOST.KamiPostProc && typeof HOST.KamiPostProc.threadsApi === 'function' ? HOST.KamiPostProc.threadsApi() : null;
        } catch (e) { return null; }
      },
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
  wait();
})();
