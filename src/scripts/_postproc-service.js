/* 二次处理服务（副模型后处理中心）：
 * - 共用集中化副模型配置池 env.llmPool
 * - 内置两个可独立开关的用途模块：
 *   1) 智能插图（illustration）：默认无痕写入 SOLVE Kernel 'kami' 楼层 imagetags，可选兜底改写原文包裹符号；
 *      illustration.enabled 为「生图」页签与「二次处理」页签双向联动的唯一真相。
 *   2) 角色档案与衣柜维护（character）：增量维护 SOLVE 双域角色档案（narrative + visual），
 *      并支持将干净的 narrative 域按开关注入主模型（零生图 tags）。
 * 零外部依赖，行首 export，供构建期内联。 */

export function createKamiPostProcService(env) {
  env = env || {};
  var host = env.host || (typeof window !== 'undefined' ? window : globalThis);
  var pool = env.llmPool;
  var solve = env.solve;
  var getImageDelims = env.getImageDelims || function () { return { openDelim: 'image###', closeDelim: '###' }; };
  var onChanged = env.onChanged || function () { };
  var onFloorImagetags = env.onFloorImagetags || function () { };
  var toast = env.toast || function () { };
  var runRaw = env.raw;
  var stopRaw = env.stopRaw || function () { };
  var fetchModelsFn = env.fetchModels;
  var profilesFn = env.profiles || function () { return []; };
  var readVars = env.readVariables || function () { return {}; };
  var writeVars = env.writeVariables || function () { };
  var contextFn = env.context || function () { return null; };
  var writeMessages = env.writeMessages || null;
  var StorageKey = 'kami-postproc';
  var disposed = false;

  var copy = {
    model: Object.assign({}, (env.copy && env.copy.model) || {}, {
      section: '二次处理副模型',
      note: '与压缩、手动搜索共用同一个副模型配置池：在任一处保存的 API 和密钥，此处可直接选择。',
      customHint: '自定义接口请填写完整地址、密钥和模型。',
      nameMissing: '请先输入配置名称', saveDone: '已保存配置「{name}」', delLast: '至少保留一个配置', delDone: '已删除配置「{name}」'
    }),
    prompts: Object.assign({}, (env.copy && env.copy.prompts) || {}, {
      section: '二次处理提示词模板',
      task: '任务正文',
      hint: '高级项：一般保持默认即可。',
      tplDefaultName: '默认', tplNameMissing: '请先输入模板名', tplSaved: '已保存模板「{name}」', tplDelLast: '至少保留一个模板', tplDeleted: '已删除模板「{name}」'
    }),
    toasts: (env.copy && env.copy.toasts) || { tooMany: '最多 {n} 条' }
  };

  function defaultState() {
    return {
      enabled: false,
      autoRun: true,
      minChars: 80,
      illustration: {
        enabled: true,
        minCount: 1,
        maxCount: 3,
        allowModelSize: true,
        writeMode: 'solve' // 'solve' | 'rewrite'
      },
      character: {
        enabled: true,
        injectNarrativeToMain: true
      },
      llm: {
        sumModel: { mode: 'tavern', current: '', tavernPick: '' },
        sumConfigs: [],
        prompts: { head: [], taskRole: 'system', task: DEFAULT_POSTPROC_TASK, tail: [] },
        promptTpls: [{ name: '默认', head: [], taskRole: 'system', task: DEFAULT_POSTPROC_TASK, tail: [] }],
        promptTplCurrent: '默认'
      }
    };
  }

  function loadState() {
    var d = defaultState();
    var all = readVars() || {};
    var saved = all[StorageKey];
    if (!saved || typeof saved !== 'object') { return d; }
    if (typeof saved.enabled === 'boolean') { d.enabled = saved.enabled; }
    if (typeof saved.autoRun === 'boolean') { d.autoRun = saved.autoRun; }
    if (typeof saved.minChars === 'number' && saved.minChars >= 0) { d.minChars = Math.floor(saved.minChars); }
    if (saved.illustration && typeof saved.illustration === 'object') {
      var il = saved.illustration;
      if (typeof il.enabled === 'boolean') { d.illustration.enabled = il.enabled; }
      if (typeof il.minCount === 'number' && il.minCount >= 1) { d.illustration.minCount = Math.min(8, Math.floor(il.minCount)); }
      if (typeof il.maxCount === 'number' && il.maxCount >= 1) { d.illustration.maxCount = Math.min(12, Math.floor(il.maxCount)); }
      if (d.illustration.maxCount < d.illustration.minCount) { d.illustration.maxCount = d.illustration.minCount; }
      if (typeof il.allowModelSize === 'boolean') { d.illustration.allowModelSize = il.allowModelSize; }
      if (il.writeMode === 'solve' || il.writeMode === 'rewrite') { d.illustration.writeMode = il.writeMode; }
    }
    if (saved.character && typeof saved.character === 'object') {
      var ch = saved.character;
      if (typeof ch.enabled === 'boolean') { d.character.enabled = ch.enabled; }
      if (typeof ch.injectNarrativeToMain === 'boolean') { d.character.injectNarrativeToMain = ch.injectNarrativeToMain; }
    }
    if (saved.llm && typeof saved.llm === 'object') {
      var l = saved.llm;
      if (l.sumModel && typeof l.sumModel === 'object') {
        d.llm.sumModel = {
          mode: l.sumModel.mode === 'custom' ? 'custom' : 'tavern',
          current: String(l.sumModel.current || ''),
          tavernPick: String(l.sumModel.tavernPick || '')
        };
      }
      if (l.prompts && typeof l.prompts === 'object') {
        d.llm.prompts = {
          head: Array.isArray(l.prompts.head) ? l.prompts.head.slice(0, 6) : [],
          taskRole: ['system', 'user', 'assistant'].indexOf(l.prompts.taskRole) >= 0 ? l.prompts.taskRole : 'system',
          task: typeof l.prompts.task === 'string' ? l.prompts.task : DEFAULT_POSTPROC_TASK,
          tail: Array.isArray(l.prompts.tail) ? l.prompts.tail.slice(0, 6) : []
        };
      }
      if (Array.isArray(l.promptTpls) && l.promptTpls.length) {
        d.llm.promptTpls = l.promptTpls;
        d.llm.promptTplCurrent = typeof l.promptTplCurrent === 'string' && l.promptTplCurrent ? l.promptTplCurrent : l.promptTpls[0].name;
      }
    }
    return d;
  }

  var state = loadState();
  var runtime = { running: false, status: '就绪', lastAt: 0, lastMs: 0, lastError: '', lastSummary: '', genId: '', floor: -1 };
  var fetchState = 'idle', fetchSeq = 0, fetchAbort = null, fetchTimer = null, modelCache = Object.create(null);
  var runSeq = 0, llmEditor = null, llmBridgeCache = null;

  function save() {
    if (disposed) { return; }
    var all = readVars() || {};
    all[StorageKey] = {
      enabled: state.enabled,
      autoRun: state.autoRun,
      minChars: state.minChars,
      illustration: Object.assign({}, state.illustration),
      character: Object.assign({}, state.character),
      llm: {
        sumModel: Object.assign({}, state.llm.sumModel),
        prompts: state.llm.prompts,
        promptTpls: state.llm.promptTpls,
        promptTplCurrent: state.llm.promptTplCurrent
      }
    };
    writeVars(all);
  }
  function notify() { onChanged(); }
  function configKey(cur) { return JSON.stringify([cur.source, cur.apiurl, cur.key]); }
  function cachedModels(cur) {
    var c = modelCache[cur.name];
    return c && c.key === configKey(cur) ? c.ids : null;
  }
  function invalidateModels(name) {
    if (name) { delete modelCache[name]; } else { modelCache = Object.create(null); }
    fetchSeq++;
    if (fetchAbort) { try { fetchAbort.abort(); } catch (e) { } fetchAbort = null; }
    if (fetchTimer !== null) { host.clearTimeout(fetchTimer); fetchTimer = null; }
    fetchState = 'idle';
    notify();
  }
  function editor() {
    if (!llmEditor) {
      llmEditor = createKamiLlmSettingsController({
        state: state.llm, pool: pool, copy: copy, defaultTask: DEFAULT_POSTPROC_TASK,
        save: save, render: notify, toast: toast, invalidate: invalidateModels
      });
    }
    return llmEditor;
  }
  async function fetchModels() {
    if (disposed || fetchState === 'busy' || !fetchModelsFn) { return; }
    var cur = editor().currentConfig();
    if (!cur) { toast('warning', '请先选择自定义接口配置'); return; }
    var cfgCopy = Object.assign({}, cur), key = configKey(cfgCopy), seq = ++fetchSeq;
    fetchState = 'busy'; fetchAbort = new host.AbortController(); notify();
    try {
      var dl = new Promise(function (_, reject) {
        fetchTimer = host.setTimeout(function () { if (fetchAbort) { fetchAbort.abort(); } reject(new Error('获取模型列表超时')); }, 30000);
      });
      var res = await Promise.race([fetchModelsFn(cfgCopy, fetchAbort.signal), dl]);
      if (disposed || seq !== fetchSeq) { return; }
      var ids = (res && res.data || []).map(function (r) { return String(typeof r === 'string' ? r : (r && (r.id || r.name)) || '').trim(); }).filter(Boolean);
      ids = Array.from(new Set(ids)).sort();
      if (!ids.length) { throw new Error('接口未返回可用模型'); }
      modelCache[cfgCopy.name] = { key: key, ids: ids };
      toast('success', '已获取 ' + ids.length + ' 个模型');
    } catch (err) {
      if (!disposed && seq === fetchSeq) {
        var msg = err && err.message ? err.message : String(err);
        if (cfgCopy.key) { msg = msg.split(cfgCopy.key).join('[密钥已隐藏]'); }
        toast('error', msg);
      }
    } finally {
      if (seq === fetchSeq) {
        if (fetchTimer !== null) { host.clearTimeout(fetchTimer); fetchTimer = null; }
        fetchAbort = null; fetchState = 'idle'; if (!disposed) { notify(); }
      }
    }
  }
  function llmBridge() {
    if (!llmBridgeCache) {
      llmBridgeCache = createKamiLlmBridge({
        state: state.llm, pool: pool, editor: editor(), models: cachedModels,
        fetch: fetchModels, busy: function () { return fetchState === 'busy'; }, profiles: profilesFn
      });
    }
    return llmBridgeCache;
  }

  function resolveSelection() {
    var sm = state.llm.sumModel;
    if (sm.mode === 'custom') {
      var cur = editor().currentConfig();
      if (!cur || !cur.key || !cur.model) { throw new Error('二次处理自定义副模型配置不完整'); }
      return 'config:' + cur.name;
    }
    return sm.tavernPick ? ('profile:' + sm.tavernPick) : '';
  }

  function floorKeyOf(msg, index) {
    var sw = msg && typeof msg.swipe_id === 'number' ? msg.swipe_id : 0;
    return 'f' + index + '_s' + sw;
  }

  function buildPromptMessages(mesText) {
    var tasks = [];
    if (state.illustration.enabled) {
      tasks.push('【任务 1：智能插图 imagetags】请生成 ' + state.illustration.minCount + '~' + state.illustration.maxCount + ' 组插图（anchor 紧扣正文段落；' + (state.illustration.allowModelSize ? '可按构图自选 portrait/landscape/square；' : '不要输出 size 字段；') + '已有角色尽量填 ref 并沿用衣柜 clothingMode）。');
    } else {
      tasks.push('【任务 1：智能插图】本次关闭，imagetags 返回 []。');
    }
    if (state.character.enabled) {
      tasks.push('【任务 2：角色档案与衣柜 characters】仅在出现新角色、或已有角色设定/当前服装发生明显变动时输出增量更新；无变化返回 []。visual 域仅写英文标签，narrative 域仅写中文剧情锚点（禁止生图 tags）。');
    } else {
      tasks.push('【任务 2：角色档案】本次关闭，characters 返回 []。');
    }
    var charSnap = {};
    if (solve && solve.ready()) {
      var allC = solve.getAllCharacters();
      for (var i = 0; i < allC.length; i++) {
        var c = allC[i];
        charSnap[c.id] = {
          name: (c.narrative && c.narrative.name) || (c.visual && c.visual.name) || c.id,
          role: c.narrative ? c.narrative.role : '',
          wardrobe: c.visual ? c.visual.wardrobe : '',
          outfits: c.visual ? Object.keys(c.visual.outfits || {}) : []
        };
      }
    }
    var ordered = [];
    ordered.push({ role: 'system', content: DEFAULT_POSTPROC_SYSTEM });
    var head = state.llm.prompts.head || [];
    for (var h = 0; h < head.length; h++) { if (head[h] && head[h].content) { ordered.push({ role: head[h].role, content: head[h].content }); } }
    var userBody = [
      tasks.join('\n'),
      '### 当前任务要求\n' + (state.llm.prompts.task || DEFAULT_POSTPROC_TASK),
      '### 已有角色库摘要\n' + (Object.keys(charSnap).length ? JSON.stringify(charSnap) : '（暂无）'),
      '### 当前回复正文\n' + String(mesText || '')
    ].join('\n\n');
    ordered.push({ role: state.llm.prompts.taskRole === 'system' ? 'user' : state.llm.prompts.taskRole, content: userBody });
    var tail = state.llm.prompts.tail || [];
    for (var t = 0; t < tail.length; t++) { if (tail[t] && tail[t].content) { ordered.push({ role: tail[t].role, content: tail[t].content }); } }
    return ordered;
  }

  function cancel() {
    if (!runtime.running) { return; }
    runSeq++;
    if (runtime.genId) { try { stopRaw(runtime.genId); } catch (e) { } }
    runtime.running = false;
    runtime.genId = '';
    runtime.status = '已中断';
    notify();
  }

  async function runForFloor(mesIndex, trigger) {
    if (disposed) { return { ok: false, error: '已注销' }; }
    if (!state.illustration.enabled && !state.character.enabled) {
      if (trigger === 'manual') { toast('warning', '请至少开启「智能插图」或「角色档案」之一'); }
      return { ok: false, error: '没有启用的用途模块' };
    }
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, error: '当前没有聊天消息' }; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < ctx.chat.length) ? mesIndex : (ctx.chat.length - 1);
    while (idx >= 0 && (ctx.chat[idx].is_user || ctx.chat[idx].is_system)) { idx--; }
    if (idx < 0) { return { ok: false, error: '未找到可处理的 AI 回复' }; }
    var msg = ctx.chat[idx];
    var rawText = String(msg.mes || '');
    if (trigger === 'auto' && rawText.replace(/\s/g, '').length < state.minChars) {
      runtime.status = '回复过短，已跳过';
      notify();
      return { ok: false, skipped: true };
    }
    if (runtime.running) {
      if (trigger === 'manual') { toast('warning', '二次处理正在进行中'); }
      return { ok: false, error: '运行中' };
    }

    var startAt = Date.now(), seq = ++runSeq;
    var genId = 'kami-pp-' + startAt.toString(36) + '-' + seq;
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    runtime.running = true; runtime.genId = genId; runtime.floor = idx;
    runtime.status = '正在调用副模型处理第 ' + (idx + 1) + ' 楼…'; runtime.lastError = '';
    notify();

    try {
      var selection = resolveSelection();
      var ordered = buildPromptMessages(rawText);
      var req = { ordered_prompts: ordered, should_stream: false, generation_id: genId };
      var resp = await runRaw(req, selection, function () { if (disposed || seq !== runSeq) { throw new Error('任务已取消'); } });
      if (disposed || seq !== runSeq) { return { ok: false, cancelled: true }; }
      var curCtx = contextFn();
      if (!curCtx || (curCtx.chatId || '') !== chatId) { throw new Error('聊天已切换，结果已丢弃'); }

      var parsed = parsePostProcJson(typeof resp === 'string' ? resp : String(resp || ''));
      var summaryParts = [];

      if (state.illustration.enabled && state.illustration.writeMode === 'rewrite' && parsed.imagetags.length && writeMessages) {
        var delims = getImageDelims();
        var nextText = insertImagetagsIntoText(rawText, parsed.imagetags, delims.openDelim, delims.closeDelim);
        await writeMessages([{ message_id: idx, message: nextText }]);
        summaryParts.push('写入原文插图 ' + parsed.imagetags.length + ' 处');
      }

      var useSolveForImg = state.illustration.enabled && state.illustration.writeMode === 'solve';
      var useSolveForChar = state.character.enabled && parsed.characterOps.length > 0;
      if (useSolveForImg || useSolveForChar) {
        if (solve && !solve.ready()) { await solve.connect(); }
        if (solve && solve.ready()) {
          var ops = buildSolveOpsFromPostProc({
            floorKey: fk,
            imagetags: parsed.imagetags,
            characterOps: parsed.characterOps,
            includeImagetags: useSolveForImg,
            includeCharacters: useSolveForChar,
            existingNarrative: solve.getNarrativeCharacters(),
            existingVisual: solve.getVisualCharacters()
          });
          if (ops.length) {
            await solve.submitOps(ops, idx);
            if (useSolveForImg) {
              summaryParts.push('挂接插图 ' + parsed.imagetags.length + ' 组');
              onFloorImagetags(idx, fk, parsed.imagetags, trigger === 'auto');
            }
            if (useSolveForChar) { summaryParts.push('更新角色 ' + parsed.characterOps.length + ' 位'); }
          }
        } else if (useSolveForImg && parsed.imagetags.length && writeMessages) {
          var d2 = getImageDelims();
          await writeMessages([{ message_id: idx, message: insertImagetagsIntoText(rawText, parsed.imagetags, d2.openDelim, d2.closeDelim) }]);
          summaryParts.push('SOLVE 离线，已兜底写入原文插图 ' + parsed.imagetags.length + ' 处');
        }
      }

      runtime.lastAt = Date.now();
      runtime.lastMs = runtime.lastAt - startAt;
      runtime.lastSummary = summaryParts.length ? summaryParts.join(' · ') : '无需更新';
      runtime.status = '已完成：' + runtime.lastSummary;
      if (trigger === 'manual') { toast('success', runtime.status); }
      return { ok: true, parsed: parsed };
    } catch (err) {
      var msgText = err && err.message ? err.message : String(err);
      runtime.lastError = msgText;
      runtime.status = '失败：' + msgText;
      if (trigger === 'manual') { toast('error', '二次处理失败：' + msgText); }
      return { ok: false, error: msgText };
    } finally {
      if (seq === runSeq) { runtime.running = false; runtime.genId = ''; notify(); }
    }
  }

  function configure(patch) {
    if (!patch || typeof patch !== 'object') { return; }
    if (typeof patch.enabled === 'boolean') { state.enabled = patch.enabled; }
    if (typeof patch.autoRun === 'boolean') { state.autoRun = patch.autoRun; }
    if (typeof patch.minChars === 'number' && Number.isFinite(patch.minChars) && patch.minChars >= 0) { state.minChars = Math.floor(patch.minChars); }
    if (patch.illustration && typeof patch.illustration === 'object') {
      var il = patch.illustration;
      if (typeof il.enabled === 'boolean') { state.illustration.enabled = il.enabled; }
      if (typeof il.minCount === 'number' && il.minCount >= 1) { state.illustration.minCount = Math.min(8, Math.floor(il.minCount)); }
      if (typeof il.maxCount === 'number' && il.maxCount >= 1) { state.illustration.maxCount = Math.min(12, Math.floor(il.maxCount)); }
      if (state.illustration.maxCount < state.illustration.minCount) { state.illustration.maxCount = state.illustration.minCount; }
      if (typeof il.allowModelSize === 'boolean') { state.illustration.allowModelSize = il.allowModelSize; }
      if (il.writeMode === 'solve' || il.writeMode === 'rewrite') { state.illustration.writeMode = il.writeMode; }
    }
    if (patch.character && typeof patch.character === 'object') {
      var ch = patch.character;
      if (typeof ch.enabled === 'boolean') { state.character.enabled = ch.enabled; }
      if (typeof ch.injectNarrativeToMain === 'boolean') { state.character.injectNarrativeToMain = ch.injectNarrativeToMain; }
    }
    save(); notify();
  }

  function setIllustrationLink(on) {
    state.illustration.enabled = !!on;
    if (on && !state.enabled) { state.enabled = true; }
    save(); notify();
  }

  function getNarrativeInjection() {
    if (!state.enabled || !state.character.enabled || !state.character.injectNarrativeToMain) { return ''; }
    if (!solve || !solve.ready()) { return ''; }
    return solve.formatNarrativeContext();
  }

  function onGenerationEnded() {
    if (disposed || !state.enabled || !state.autoRun) { return; }
    host.setTimeout(function () {
      if (disposed || !state.enabled || !state.autoRun || runtime.running) { return; }
      runForFloor(-1, 'auto');
    }, 350);
  }

  function bridge() {
    return {
      get: function () {
        var sv = solve ? solve.status() : { phase: 'offline', ready: false, characterCount: 0, mode: 'none', version: '', error: 'SOLVE 桥未挂载' };
        return {
          enabled: state.enabled,
          autoRun: state.autoRun,
          minChars: state.minChars,
          illustration: Object.assign({}, state.illustration),
          character: Object.assign({}, state.character),
          runtime: Object.assign({}, runtime),
          solve: sv
        };
      },
      llm: llmBridge(),
      configure: configure,
      setIllustrationLink: setIllustrationLink,
      runLatest: function () { return runForFloor(-1, 'manual'); },
      runFloor: function (idx) { return runForFloor(idx, 'manual'); },
      cancel: cancel
    };
  }

  return {
    getState: function () { return state; },
    isIllustrationLinked: function () { return state.enabled && state.illustration.enabled; },
    setIllustrationLink: setIllustrationLink,
    getNarrativeInjection: getNarrativeInjection,
    onGenerationEnded: onGenerationEnded,
    runForFloor: runForFloor,
    cancel: cancel,
    bridge: bridge,
    shutdown: function () {
      disposed = true;
      cancel();
      invalidateModels('');
    }
  };
}
