/* ============================================================================
 * 卡密预设 · 提示词发送修改（v1.0）
 * ----------------------------------------------------------------------------
 * 这个脚本统管**所有「对发送提示词的修改」**（用户 2026-09-30 裁定）。
 * 目前有两件事：① 角色名包裹（下面的老正文）② 常驻附加指令（待并进来）。
 * ⚠️ 只改了**脚本名**：「角色名包裹」作为**功能名**照旧，一行都不动。
 *
 * ① 角色名包裹：它要解决什么（2026-09-28 用户点名）：
 *   有用户不喜欢正文里的角色名被反引号包着。可名字散落在 18 条示例与规范里，一共 69 处；
 *   要是每换一种包裹风格就回去改一遍预设，谁也受不了。
 *
 * 做法：**改的不是预设文件，是发给 AI 之前的那一份副本**。
 *   ① 预设正文里的角色名一律写成显式标记 `<n>奈亚子</n>`（2026-09-28 已一次性迁移完毕）。
 *      为什么不用反引号认：预设里的反引号有三种用途（角色名 / XML 标签 / 宏与代码），
 *      形状一模一样，脚本分不出来 —— 实测自动识别会把 `行动` `性格` `难度等级` 这类
 *      枚举值和字段名一起改掉（见 .audit/wrap-simulate.mjs）。换成 `<n>` 之后零猜测。
 *   ② 酒馆把提示词拼好、还没发出去时会广播「提示词已就绪」事件
 *      （public/scripts/openai.js:1501；那份数组随后被原样发出，见 public/script.js:4373）。
 *      本脚本接住它，把 `<n>…</n>` 按当前档位换成 反引号 / 双下划线 / 什么都不加。
 *   → 预设文件、屏幕上已显示的消息，两者都不动；只有发出去的那一份被改写。
 *
 * ⚠️ 文生图块（`<image_task>…</image_task>`）**一个字都不许动**：它产出的 tags 会被别的插件用正则抓走
 *    当绘图提示词，混进任何包裹符号都是灾难。保护只作用于**行首的完整块**，不能因为消息里出现
 *    `<image_task>` 就整条跳过 —— 酒馆合并系统消息后，整条跳过会连输出规范和几十处角色名一起漏掉。
 *    条目正文里顺口提到 `<image_task>` 的那句话不算块（HTML美化条目里就有一句这样的提及）。
 *
 * 三个档位存在酒馆的**全局变量** `kami_name_wrap` 里（跨聊天、跨角色都跟着账号走）：
 *   bt（默认，等于本预设一直以来的行为）/ ul / none
 * 「📌 输出规范」第 4 条读的是同源派生的 `kami_name_wrap_rule`，所以规范措辞与示例
 * 永远一致，不会出现「规范说反引号、示例却是下划线」这种自相矛盾。
 *
 * 控制台 API：KamiNameWrap.get() / .set(id) / .status() / .preview() / .shutdown()
 * ⚠️ 这个全局 API 名**保持 KamiNameWrap 不改**（2026-09-30 裁定）：30-皮肤管理.js 的「显示 →
 *    角色名样式」那一行与 50 号的引导页都在读它，改名没有用户可见收益、只会多冒一份风险。
 * ========================================================================== */
(function () {
  var VERSION = '1.0';
  var VAR_MODE = 'kami_name_wrap';        /* 档位（唯一真值来源） */
  var VAR_RULE = 'kami_name_wrap_rule';   /* 输出规范那句的措辞（由档位派生） */
  var VAR_GODCMD = 'kami_god_cmd';        /* 常驻附加指令的正文（面板在 40 号里写） */
  var VAR_GODCMD_ON = 'kami_god_cmd_on';  /* 它的开关：'1' 开 / 其余（含缺省）关 */
  var SKIP_MARK = '<image_task>';         /* 文生图块指纹：行首的完整块不改 */
  var DEFAULT_MODE = 'bt';

  /* 三个档位。rule 是嵌进「所有出现的角色名___，同一条回复内不得混用。」中间那一句 */
  var MODES = [
    { id: 'bt', label: '反引号', open: '`', close: '`', rule: '必须使用反引号包裹', demo: '`角色名`' },
    { id: 'ul', label: '双下划线', open: '__', close: '__', rule: '必须使用双下划线包裹（Markdown 加粗）', demo: '__角色名__' },
    { id: 'none', label: '无包裹', open: '', close: '', rule: '一律直接书写、不加包裹', demo: '角色名' }
  ];

  var modeCache = DEFAULT_MODE;

  /* 宿主窗口：酒馆助手把**每个脚本各自**放进一个 iframe 跑，所以 `window` 不是酒馆页面。
     别的脚本（40 号面板 / 50 号引导）要看这个 API，就得挂到父窗口上去
     —— 与 45-正文外壳.js 同一套取法，两处都挂一份，谁在哪个窗口都能拿到。 */
  function looksLikeTavern(w) {
    try {
      var d = w && w.document;
      if (!d) { return false; }
      if (d.getElementById && d.getElementById('send_textarea')) { return true; }
      if (d.querySelector && d.querySelector('#chat')) { return true; }
      if (d.querySelector && d.querySelector('.mes_text')) { return true; }
      if (d.querySelector && d.querySelector('#sheld')) { return true; }
    } catch (e) { }
    return false;
  }

  var HOST = (function () {
    var c = [window], i;
    try { if (window.parent && window.parent !== window) { c.push(window.parent); } } catch (e) { }
    try { if (window.top && window.top !== window && window.top !== window.parent) { c.push(window.top); } } catch (e) { }
    for (i = 0; i < c.length; i++) { if (looksLikeTavern(c[i])) { return c[i]; } }
    try {
      if (window.parent && window.parent !== window) { return window.parent; }
    } catch (e) { }
    return window;
  })();

  function log(msg) { try { if (window.console && console.log) { console.log('[角色名包裹] ' + msg); } } catch (e) { } }
  function warn(msg) { log('⚠ ' + msg); }

  function modeOf(id) {
    for (var i = 0; i < MODES.length; i++) { if (MODES[i].id === id) { return MODES[i]; } }
    return null;
  }

  function stCtx() {
    try {
      if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) { return SillyTavern.getContext(); }
    } catch (e) { }
    /* 兜底：有些版本的 iframe 里没有全局 SillyTavern，得去父窗口拿。 */
    try {
      if (HOST && HOST.SillyTavern && HOST.SillyTavern.getContext) { return HOST.SillyTavern.getContext(); }
    } catch (e) { }
    return null;
  }

  /* ── 「常驻附加指令」的纯逻辑（唯一真相：src/scripts/_godcmd-pure.js，构建期内联） ──
     它的判据与包块形状全在那份模块里（可离线单测），本脚本只负责：读两个全局变量开关、
     在提示词已就绪时把包块**原地接到最后一条 user 消息末尾**。面板在 40 号「🧰 其他功能」。 */
  /* @@KAMI_GODCMD_PURE@@ */
  /* @@KAMI_NAME_WRAP_PURE@@ */
  /* @@KAMI_SCENE_WEATHER@@ */
  /* @@KAMI_CACHE_HISTORY@@ */
  /* @@KAMI_CACHE_WORLD@@ */
  var worldCache = typeof createKamiWorldCache === 'function' ? createKamiWorldCache(stCtx,
    function () { return HOST?.KamiToolbox?.worldCacheEnabled?.() === true; },
    function () { HOST?.KamiToolbox?.worldCacheChanged?.(); }) : null;
  var worldCacheReady = false;
  /* @@KAMI_RESUME_PURE@@ */

  /* ───────── 全局变量：优先走酒馆自己的通道（st-context.js:204 的 variables.global） ───────── */
  function readGlobal(name) {
    var c = stCtx();
    try {
      if (c && c.variables && c.variables.global && typeof c.variables.global.get === 'function') {
        var v = c.variables.global.get(name);
        return (v === undefined || v === null) ? null : String(v);
      }
    } catch (e) { }
    try {
      var g = c && c.extensionSettings && c.extensionSettings.variables && c.extensionSettings.variables.global;
      if (g && Object.prototype.hasOwnProperty.call(g, name)) { return String(g[name]); }
    } catch (e) { }
    return null;
  }

  function writeGlobal(name, value) {
    var c = stCtx();
    if (!c) { return false; }
    try {
      if (c.variables && c.variables.global && typeof c.variables.global.set === 'function') {
        c.variables.global.set(name, value);
      } else {
        /* 兜底：直接写酒馆存全局变量的那张表（variables.js:84 的 extension_settings.variables.global） */
        if (!c.extensionSettings) { return false; }
        if (!c.extensionSettings.variables) { c.extensionSettings.variables = {}; }
        if (!c.extensionSettings.variables.global) { c.extensionSettings.variables.global = {}; }
        c.extensionSettings.variables.global[name] = value;
      }
    } catch (e) {
      warn('写全局变量失败：' + ((e && e.message) || e));
      return false;
    }
    try { if (typeof c.saveSettingsDebounced === 'function') { c.saveSettingsDebounced(); } } catch (e) { }
    return true;
  }

  /* 档位 → 变量。缺了、认不出、或措辞与档位对不上，都当场修正（幂等） */
  function syncVars(force) {
    var mode = modeOf(readGlobal(VAR_MODE));
    if (!mode) { mode = modeOf(DEFAULT_MODE); }
    var changed = false;
    if (readGlobal(VAR_MODE) !== mode.id) { changed = writeGlobal(VAR_MODE, mode.id) || changed; }
    if (readGlobal(VAR_RULE) !== mode.rule) { changed = writeGlobal(VAR_RULE, mode.rule) || changed; }
    modeCache = mode.id;
    if (changed || force) { log('档位 = ' + mode.label + '（规范措辞：' + mode.rule + '）'); }
    return mode;
  }

  function currentMode() { return modeOf(modeCache) || modeOf(DEFAULT_MODE); }

  /* 把一段文本里的 <n>…</n> 换成该档位的写法；counter 用来数改了几处。
     纯逻辑在 _name-wrap-pure.js（构建期内联），文生图块保护也在那边。 */
  function applyMode(text, mode, counter) {
    return nameWrapReplace(text, mode.open, mode.close, counter);
  }

  /* ───────── 提示词已就绪：在这里把标记换成当前档位 ─────────
     dryRun（酒馆自己数 token 的那一趟）也照改，改的是当趟的临时数组，无副作用。 */
  function onPromptReady(data) {
    if (disposed || (HOST && HOST.__kamiBgRawActive)) { return; }
    try {
      var chat = data && data.chat;
      if (!chat || !chat.length) { return; }
      if (worldCacheReady) {
        try { worldCache.prepare(data); }
        catch (e) { worldCache.reset(); warn('无法核对本次世界书，跳过后移'); }
      }
      // 仅修改本次发送副本。历史整理先于角色名替换、世界档案及续写注入。
      if (typeof kamiPrepareHistory === 'function' && !/^(quiet|impersonate)$/.test(worldGen)) {
        try {
          var tb = HOST && HOST.KamiToolbox;
          var policy = tb && tb.historyPolicy ? tb.historyPolicy() : null;
          kamiPrepareHistory(chat, (stCtx() || {}).chat, policy, worldGen);
        } catch (e) { warn('历史整理失败，沿用原消息：' + e); }
      }
      var mode = currentMode();
      var counter = { n: 0 };
      var skippedTokens = 0, skippedBlocks = 0;
      for (var i = 0; i < chat.length; i++) {
        var m = chat[i];
        if (!m || typeof m.content !== 'string') { continue; }
        if (m.content.indexOf('<n>') < 0) { continue; }
        if (SKIP_MARK && m.content.indexOf(SKIP_MARK) >= 0) {
          /* 只保护行首的文生图块；同一条合并系统消息里的其它 <n> 照常替换。
             整条跳过会把「输出规范」和 62 处角色名一起漏掉（2026-10-20 真机 bug）。 */
          var res = nameWrapExceptImageTask(m.content, mode.open, mode.close, counter);
          m.content = res.text;
          skippedBlocks += res.skippedBlocks;
          skippedTokens += res.skippedTokens;
        } else {
          m.content = applyMode(m.content, mode, counter);
        }
      }
      injectGodCmd(data);
      stripImageWrappers(data);
      injectNarrativeCharacters(data);
      applyResumeContinuation(data);
      if (counter.n > 0 || skippedTokens > 0) {
        log('本次替换 ' + counter.n + ' 处角色名标记 → ' + mode.label +
          (skippedBlocks ? ('；文生图块 ' + skippedBlocks + ' 个原样保留' +
            (skippedTokens ? ('，块内 ' + skippedTokens + ' 处 <n> 没动') : '')) : '') +
          (data && data.dryRun ? '（试算）' : ''));
        if (skippedTokens > 0) {
          warn('文生图块里出现了 <n> 标记 —— 该块已跳过（那条会被别的插件抓 tags，不能有包裹符号）');
        }
      }
    } catch (e) {
      warn('改写提示词失败：' + ((e && e.message) || e));
    }
  }

  /* ───────── 常驻附加指令：把用户那段话接到最后一条 user 消息末尾 ─────────
     开关与文本存在**全局变量**里（kami_god_cmd_on / kami_god_cmd），面板在 40 号那张卡里写，
     这里只读 —— 跨脚本只能走全局变量（脚本变量是每个脚本各自一份，读不到别的脚本的）。
     ⚠️ 必须**原地改 content**：写成 data.chat = [...] 整体替换会静默失效
     （酒馆 openai.js 派发后回读的是它自己闭包里的数组），还会把上面角色名包裹的改动一起丢掉。
     ⚠️ 本函数也挂在 dryRun（酒馆自己数 token 的那趟）上：照改，改的是当趟临时数组；
     幂等由模块的 appendGodCmd 保证，一轮派发两次也不会叠成两段。 */
  function injectGodCmd(data) {
    try {
      if (readGlobal(VAR_GODCMD_ON) !== '1') { return; }
      var text = readGlobal(VAR_GODCMD);
      if (!text || !shouldInject(data && data.chat)) { return; }
      var last = (typeof findGodCmdTarget === 'function') ? findGodCmdTarget(data.chat) : data.chat[data.chat.length - 1];
      if (!last) { return; }
      if (typeof last.content === 'string') {
        var next = appendGodCmd(last.content, text);
        if (next === last.content) { return; }
        last.content = next;
      } else if (Array.isArray(last.content)) {
        var idx = -1, i;
        for (i = last.content.length - 1; i >= 0; i--) {
          if (last.content[i] && last.content[i].type === 'text' && typeof last.content[i].text === 'string') { idx = i; break; }
        }
        if (idx >= 0) {
          var nextPart = appendGodCmd(last.content[idx].text, text);
          if (nextPart === last.content[idx].text) { return; }
          last.content[idx].text = nextPart;
        } else {
          var block = buildGodCmdBlock(text);
          if (!block) { return; }
          last.content.push({ type: 'text', text: block.replace(/^\n+/, '') });
        }
      } else {
        return;
      }
      /* 这条属于另一件事，不能顶着「[角色名包裹]」前缀 —— 用户看控制台会以为是包裹功能 */
      console.log('[常驻指令] 已把附加指令接到最后一条 user 消息末尾（' + text.length + ' 字）');
    } catch (e) {
      warn('追加常驻附加指令失败：' + ((e && e.message) || e));
    }
  }

  /* ───────── 生图包裹符号剥离（避免历史 image###...### 污染主模型上下文） ───────── */
  function stripImageWrappers(data) {
    try {
      var imgApi = HOST && HOST.KamiImageGen && typeof HOST.KamiImageGen.slotApi === 'function' ? HOST.KamiImageGen.slotApi() : null;
      if (!imgApi || !imgApi.wrapperConfig || !imgApi.stripText) { return; }
      var wc = imgApi.wrapperConfig();
      if (!wc || !wc.enabled || !wc.openDelim) { return; }
      var chat = data && data.chat;
      if (!Array.isArray(chat)) { return; }
      for (var i = 0; i < chat.length; i++) {
        var m = chat[i];
        if (!m || m.role === 'system') { continue; }
        if (typeof m.content === 'string' && m.content.indexOf(wc.openDelim) >= 0) {
          m.content = imgApi.stripText(m.content);
        } else if (Array.isArray(m.content)) {
          for (var j = 0; j < m.content.length; j++) {
            var part = m.content[j];
            if (part && part.type === 'text' && typeof part.text === 'string' && part.text.indexOf(wc.openDelim) >= 0) {
              part.text = imgApi.stripText(part.text);
            }
          }
        }
      }
    } catch (e) {
      warn('剥离生图包裹符号失败：' + ((e && e.message) || e));
    }
  }

  /* ───────── 注入 SOLVE 角色档案（narrative.characters）与世界暗线时钟（narrative.threads） ─────────
     精准锚定在 </CHAT_HISTORY> 之后、🧠 推理选项之前：前置预设/世界书/历史 100% 命中 KV-Cache，
     且紧贴最新对话与规则；自动剥离历史消息中的旧 <char_setting> / <world_threads> 去重。 */
  var KAMI_CHAR_BLOCK_RE = /(?:^|\n)[ \t]*<kami_characters>[ \t]*\n[\s\S]*?\n[ \t]*<\/kami_characters>(?=\n|$)/;
  var KAMI_THREAD_BLOCK_RE = /(?:^|\n)[ \t]*<kami_world_threads>[ \t]*\n[\s\S]*?\n[ \t]*<\/kami_world_threads>(?=\n|$)/;
  var KAMI_VISUAL_INDEX_RE = /(?:^|\n)[ \t]*<kami_visual_index\b[^>]*>[ \t]*\n[\s\S]*?\n[ \t]*<\/kami_visual_index>(?=\n|$)/;
  var CHAT_HISTORY_END_RE = /(^|\n)([ \t]*<\/CHAT_HISTORY>[ \t]*)(?=\n|$)/;
  function stripTagBlockText(txt, tag) {
    var re = new RegExp('<' + tag + '\\s*>[\\s\\S]*?<\\/' + tag + '\\s*>', 'gi');
    return String(txt || '').replace(re, '').replace(/\n{3,}/g, '\n\n');
  }
  function stripAssistantTag(chat, tag) {
    var needle = new RegExp('<' + tag + '\\s*>', 'i');
    for (var si = 0; si < chat.length; si++) {
      var sm = chat[si];
      if (!sm || sm.role !== 'assistant') { continue; }
      if (typeof sm.content === 'string' && needle.test(sm.content)) {
        sm.content = stripTagBlockText(sm.content, tag);
      } else if (Array.isArray(sm.content)) {
        for (var sj = 0; sj < sm.content.length; sj++) {
          var sp = sm.content[sj];
          if (sp && sp.type === 'text' && typeof sp.text === 'string' && needle.test(sp.text)) {
            sp.text = stripTagBlockText(sp.text, tag);
          }
        }
      }
    }
  }
  function chatHasBlock(chat, re) {
    for (var i = 0; i < chat.length; i++) {
      var c = chat[i] && chat[i].content;
      if (typeof c === 'string' && re.test(c)) { return true; }
      if (Array.isArray(c) && c.some(function (p) { return p && typeof p.text === 'string' && re.test(p.text); })) { return true; }
    }
    return false;
  }
  function injectNarrativeCharacters(data) {
    try {
      var pp = HOST && HOST.KamiPostProc;
      var chat = data && data.chat;
      if (!Array.isArray(chat) || !chat.length) { return; }
      var charBlock = pp && typeof pp.getNarrativeInjection === 'function' ? pp.getNarrativeInjection() : '';
      var threadBlock = pp && typeof pp.getThreadsInjection === 'function' ? pp.getThreadsInjection() : '';
      if (pp) {
        stripAssistantTag(chat, 'char_setting');
        stripAssistantTag(chat, 'world_threads');
      }
      var toInject = [];
      if (charBlock && !chatHasBlock(chat, KAMI_CHAR_BLOCK_RE)) { toInject.push(charBlock); }
      if (threadBlock && !chatHasBlock(chat, KAMI_THREAD_BLOCK_RE)) { toInject.push(threadBlock); }
      var imgGen = HOST && HOST.KamiImageGen;
      if (imgGen && typeof imgGen.getVisualIndexBlock === 'function' && chatHasBlock(chat, /<image_task>/) && !chatHasBlock(chat, KAMI_VISUAL_INDEX_RE)) {
        var visBlock = imgGen.getVisualIndexBlock();
        if (visBlock) { toInject.push(visBlock); }
      }
      // 只放在真实的历史结束标记后，保留前缀缓存；时钟关闭或缺少标记时不生成。
      var ctx = stCtx();
      var toolbox = HOST && HOST.KamiToolbox;
      var hint = sceneWeatherHint(chat, ctx && ctx.chatId, ctx && ctx.chat, weatherSwipe,
        toolbox && typeof toolbox.isCompressedFloor === 'function' ? toolbox.isCompressedFloor : null,
        pp && typeof pp.getWeatherFrequency === 'function' ? pp.getWeatherFrequency() : 1);
      if (hint) { toInject.push(hint); }
      var pendingResume = HOST && HOST.__kamiResumePending;
      var resuming = pendingResume && pendingResume.armedAt && Date.now()-pendingResume.armedAt<=60000;
      var hasWorld = chatHasBlock(chat, /<world_threads_task>/);
      if (pp && pp.worldDispatch && hasWorld && !data.dryRun && !/^(?:quiet|impersonate|continue|continueFinalMessage)$/.test(worldGen) &&
          !resuming && !chatHasBlock(chat, /<world_dispatch>\s*\n/)) {
        var directive = pp.worldDispatch(worldRun, worldGen);
        if (directive) {
          // 只给本次请求的最后一条用户消息追加派发，复制后再写，不改变酒馆原始楼层。
          var attached = false;
          for (var wi=chat.length-1; wi>=0; wi--) {
            var wm=chat[wi];
            if (!wm || wm.role!=='user') continue;
            if (typeof wm.content==='string' || Array.isArray(wm.content)) {
              chat[wi]=Object.assign({},wm,{content:typeof wm.content==='string'
                ? wm.content+'\n\n'+directive : wm.content.concat([{type:'text',text:directive}])});
              attached=true;
            }
            break;
          }
          if (!attached) toInject.push(directive);
        }
      }
      // 独立的核对开关只在对应任务启用时生效，避免停用模块后仍白白占用推理。
      var charTask = chatHasBlock(chat, /<char_maintenance_task>/);
      function trimChecks(content) {
        if (!charTask) content = content.replace(/^### 角色数据维护\r?\n- \*\*仅启用角色存档时\*\*[^\n]*/gm,'');
        if (!hasWorld || !directive) content = content.replace(/^### 世界推演核对\r?\n- \*\*仅收到世界派发时\*\*[^\n]*/gm,'');
        return content;
      }
      chat.forEach(function (m) {
        if (!m || m.role==='assistant') return;
        if (typeof m.content==='string') m.content=trimChecks(m.content);
        else if (Array.isArray(m.content)) m.content.forEach(function (p) {
          if (p && p.type==='text' && typeof p.text==='string') p.text=trimChecks(p.text);
        });
      });
      if (!toInject.length) { return; }
      var block = toInject.join('\n\n');
      /* 优先紧贴独立的 </CHAT_HISTORY> 行之后原地插入（跳过 assistant 引用与正文内行内提及） */
      for (var k = chat.length - 1; k >= 0; k--) {
        var msg = chat[k];
        if (!msg || msg.role === 'assistant' || (hint && msg.role !== 'system')) { continue; }
        if (typeof msg.content === 'string' && CHAT_HISTORY_END_RE.test(msg.content)) {
          msg.content = msg.content.replace(CHAT_HISTORY_END_RE, function (_m, pre, tag) { return pre + tag + '\n\n' + block; });
          return;
        }
        if (Array.isArray(msg.content)) {
          for (var p = msg.content.length - 1; p >= 0; p--) {
            var part = msg.content[p];
            if (part && part.type === 'text' && typeof part.text === 'string' && CHAT_HISTORY_END_RE.test(part.text)) {
              part.text = part.text.replace(CHAT_HISTORY_END_RE, function (_m, pre, tag) { return pre + tag + '\n\n' + block; });
              return;
            }
          }
        }
      }
      /* 回退：最后一条 user/assistant 消息之后（尾部 system 之前） */
      var lastConv = -1;
      for (var u = chat.length - 1; u >= 0; u--) {
        if (chat[u] && (chat[u].role === 'user' || chat[u].role === 'assistant')) { lastConv = u; break; }
      }
      if (lastConv >= 0) {
        chat.splice(lastConv + 1, 0, { role: 'system', content: block });
      } else {
        chat.push({ role: 'system', content: block });
      }
    } catch (e) {
      warn('注入叙事档案/暗线时钟/天气趋势失败：' + ((e && e.message) || e));
    }
  }

  function applyResumeContinuation(data) {
    try {
      var pending = HOST && HOST.__kamiResumePending;
      if (!pending || typeof pending !== 'object') { return; }
      if (pending.armedAt && (Date.now() - pending.armedAt > 60000)) { return; }
      if (!data || !Array.isArray(data.chat) || !data.chat.length) { return; }
      if (typeof patchMessagesForResume !== 'function') { return; }
      var res = patchMessagesForResume(data.chat, pending);
      if (res && res.applied) {
        console.log('[断点续写] 已注入续写指令与本楼思维链（清理尾部重启条目 ' + res.strippedTailCount + ' 处）');
      }
    } catch (e) {
      warn('注入断点续写指令失败：' + ((e && e.message) || e));
    }
  }

  var unsubs = [];
  var worldGen = '', worldRun = 0;
  var weatherSwipe = false;
  var disposed = false, retryTimer = null;
  var hideHandler = function (ev) { if (!ev || !ev.persisted) { api.shutdown(); } };
  function subscribe() {
    try {
      if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined' && tavern_events.CHAT_COMPLETION_PROMPT_READY) {
        /* 新老版本 eventOn 的返回值形状不一样：有的返回函数、有的返回带 .stop() 的对象。
           统一包成 { stop } 再收，否则注销时 .stop() 取不到，而且会被 catch 吞掉（既有缺陷）。
           写法照 40-预设设置.js 的 bindTagFixEvents（那边两种形状都认）。 */
        var stop = eventOn(tavern_events.CHAT_COMPLETION_PROMPT_READY, onPromptReady);
        if (typeof stop === 'function') { unsubs.push({ stop: stop }); }
        else if (stop && typeof stop.stop === 'function') { unsubs.push(stop); }
        ['GENERATION_STARTED','GENERATION_STOPPED','GENERATION_ENDED','CHAT_CHANGED'].forEach(function (name) {
          if (!tavern_events[name]) return;
          var sub = eventOn(tavern_events[name], function (type, options, dry) {
            worldGen = name === 'GENERATION_STARTED' ? (type || 'normal') : '';
            if (worldCacheReady) {
              if (name === 'CHAT_CHANGED') worldCache.reset();
              else if (!HOST?.__kamiBgRawActive) {
                if (worldGen) worldCache.begin(worldGen, dry);
                else worldCache.end();
              }
            }
            if (worldGen) worldRun++;
            weatherSwipe = name === 'GENERATION_STARTED' && type === 'swipe';
          });
          if (typeof sub === 'function') unsubs.push({ stop: sub });
          else if (sub && typeof sub.stop === 'function') unsubs.push(sub);
        });
        if (worldCache && tavern_events.WORLD_INFO_ACTIVATED && tavern_events.GENERATION_STARTED) {
          var offWorld = eventOn(tavern_events.WORLD_INFO_ACTIVATED, function (entries) {
            if (disposed || HOST?.__kamiBgRawActive) return;
            try { worldCache.activate(entries); } catch (e) { worldCache.end(); }
          });
          if (typeof offWorld === 'function') unsubs.push({stop:offWorld});
          else if (offWorld && typeof offWorld.stop === 'function') unsubs.push(offWorld);
          worldCacheReady = true;
        }
        log('已订阅「提示词已就绪」');
      } else {
        warn('拿不到 eventOn / tavern_events.CHAT_COMPLETION_PROMPT_READY：角色名包裹切换不会生效');
      }
    } catch (e) { warn('订阅失败：' + ((e && e.message) || e)); }
  }

  function boot(attempt) {
    if (disposed) { return; }
    attempt = attempt || 0;
    /* 脚本可能比酒馆上下文先就绪，给它几次机会（最多 5 秒） */
    if (!stCtx()) {
      if (attempt < 10) { retryTimer = setTimeout(function () { retryTimer = null; boot(attempt + 1); }, 500); }
      else { warn('拿不到酒馆上下文：档位变量读不到，包裹切换不会生效'); }
      return;
    }
    syncVars(true);
    subscribe();
  }

  var api = {
    version: VERSION,
    MODES: MODES,
    worldCacheStatus: function () { return worldCacheReady ? { report:worldCache.get() } : null; },
    /* 当前档位 id */
    get: function () { return currentMode().id; },
    /* 切换档位；成功返回 true */
    set: function (id) {
      if (disposed) { return false; }
      var mode = modeOf(id);
      if (!mode) { return false; }
      if (!writeGlobal(VAR_MODE, mode.id)) { return false; }
      if (!writeGlobal(VAR_RULE, mode.rule)) { return false; }
      modeCache = mode.id;
      log('已切到「' + mode.label + '」');
      return true;
    },
    /* 说明文案与效果示例，面板直接用 */
    describe: function (id) {
      var m = modeOf(id) || currentMode();
      return { id: m.id, label: m.label, demo: m.demo, desc: m.rule };
    },
    /* 三档的效果对照，面板/引导页拿去展示 */
    preview: function () {
      var sample = '<n>奈亚子</n>在此！';
      return MODES.map(function (m) { return { id: m.id, label: m.label, text: applyMode(sample, m, null) }; });
    },
    refresh: function () { if (!disposed) { syncVars(false); } },
    status: function () {
      return {
        version: VERSION,
        mode: currentMode().id,
        varMode: readGlobal(VAR_MODE),
        varRule: readGlobal(VAR_RULE),
        subscribed: unsubs.length
      };
    },
    shutdown: function () {
      if (disposed) { return; }
      disposed = true;
      if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null; }
      unsubs.forEach(function (u) { try { u.stop(); } catch (e) { } });
      unsubs = [];
      try { window.removeEventListener('pagehide', hideHandler); } catch (e) { }
      try { if (HOST !== window) { HOST.removeEventListener('pagehide', hideHandler); } } catch (e) { }
      try { if (HOST.KamiNameWrap === api) { delete HOST.KamiNameWrap; } } catch (e) { }
      try { if (window.KamiNameWrap === api) { delete window.KamiNameWrap; } } catch (e) { }
      log('已注销');
    }
  };
  try { HOST.KamiNameWrap = api; } catch (e) { }
  try { window.KamiNameWrap = api; } catch (e) { }
  try { window.addEventListener('pagehide', hideHandler); } catch (e) { }
  try { if (HOST !== window) { HOST.addEventListener('pagehide', hideHandler); } } catch (e) { }

  boot();
})();
