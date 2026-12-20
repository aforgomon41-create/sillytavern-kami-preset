/* 二次处理服务（副模型后处理中心，按用途独立开关与提示词）：
 * - 共用集中化副模型配置池 env.llmPool
 * - 无全局总控，各用途独立开关与子页签；目前首个用途为「插图（illustration）」，
 *   插图 LLM 同时负责智能插图与角色视觉域/衣柜维护：
 *   - 默认外挂变量写入 SOLVE Kernel 'kami'（不改原文）；可选修改原文模式；
 *   - illustration.enabled 为「生图」与「二次处理」双向联动的唯一真相；
 *   - minCount / maxCount 与预设变量 image_count_min / image_count_max 联动。
 * 零外部依赖，行首 export，供构建期内联。 */

export function createKamiPostProcService(env) {
  env = env || {};
  var host = env.host || (typeof window !== 'undefined' ? window : globalThis);
  var pool = env.llmPool;
  var solve = env.solve;
  var presetSync = env.presetSync || null;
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
  var mkStore = env.createLocalStore || (typeof createKamiLocalStore === 'function' ? createKamiLocalStore : null);
  var ppStore = mkStore ? mkStore({
    host: host,
    localStorage: env.localStorage,
    namespace: 'postproc',
    varKey: StorageKey,
    readVariables: readVars,
    writeVariables: writeVars,
    onScopeChange: function () { if (!disposed) { syncFromScope(); } }
  }) : null;

  var copy = {
    model: Object.assign({}, (env.copy && env.copy.model) || {}, {
      section: '副模型',
      note: '与压缩、手动搜索共用同一个副模型配置池。',
      customHint: '自定义接口请填写完整地址、密钥和模型。',
      nameMissing: '请先输入配置名称', saveDone: '已保存配置「{name}」', delLast: '至少保留一个配置', delDone: '已删除配置「{name}」'
    }),
    prompts: Object.assign({}, (env.copy && env.copy.prompts) || {}, {
      section: '插图提示词',
      task: '任务正文',
      hint: '每个用途独立保存提示词与模板。',
      tplDefaultName: '默认', tplNameMissing: '请先输入模板名', tplSaved: '已保存模板「{name}」', tplDelLast: '至少保留一个模板', tplDeleted: '已删除模板「{name}」'
    }),
    toasts: (env.copy && env.copy.toasts) || { tooMany: '最多 {n} 条' }
  };

  function defaultPromptState() {
    return {
      prompts: { head: [], taskRole: 'system', task: DEFAULT_POSTPROC_TASK, tail: [] },
      promptTpls: [{ name: '默认', head: [], taskRole: 'system', task: DEFAULT_POSTPROC_TASK, tail: [] }],
      promptTplCurrent: '默认'
    };
  }

  function defaultState() {
    var dp = defaultPromptState();
    return {
      v2: true,
      illustration: {
        enabled: false,
        autoRun: false,
        minChars: 80,
        minCount: 4,
        maxCount: 8,
        allowModelSize: true,
        writeMode: 'solve', // 'solve' | 'rewrite'
        maintainWardrobe: true,
        injectNarrativeToMain: false,
        sumModel: { mode: 'tavern', current: '', tavernPick: '' },
        prompts: dp.prompts,
        promptTpls: dp.promptTpls,
        promptTplCurrent: dp.promptTplCurrent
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

  function loadPromptSlice(src, target) {
    if (!src || typeof src !== 'object') { return; }
    if (src.prompts && typeof src.prompts === 'object') {
      target.prompts = {
        head: Array.isArray(src.prompts.head) ? src.prompts.head.slice(0, 6) : [],
        taskRole: ['system', 'user', 'assistant'].indexOf(src.prompts.taskRole) >= 0 ? src.prompts.taskRole : 'system',
        task: typeof src.prompts.task === 'string' ? src.prompts.task : DEFAULT_POSTPROC_TASK,
        tail: Array.isArray(src.prompts.tail) ? src.prompts.tail.slice(0, 6) : []
      };
    }
    if (Array.isArray(src.promptTpls) && src.promptTpls.length) {
      target.promptTpls = src.promptTpls;
      target.promptTplCurrent = typeof src.promptTplCurrent === 'string' && src.promptTplCurrent ? src.promptTplCurrent : src.promptTpls[0].name;
    }
  }

  function loadState() {
    var d = defaultState();
    var all = readVars() || {};
    var rawVar = all[StorageKey];
    var saved = ppStore ? (ppStore.load().data) : rawVar;
    if (!saved || typeof saved !== 'object') { return d; }

    var isV2 = !!saved.v2;
    if (saved.llm && typeof saved.llm === 'object' && saved.llm.sumModel && typeof saved.llm.sumModel === 'object') {
      d.llm.sumModel = {
        mode: saved.llm.sumModel.mode === 'custom' ? 'custom' : 'tavern',
        current: String(saved.llm.sumModel.current || ''),
        tavernPick: String(saved.llm.sumModel.tavernPick || '')
      };
    }
    if (saved.illustration && typeof saved.illustration === 'object') {
      var il = saved.illustration;
      if (typeof il.enabled === 'boolean') { d.illustration.enabled = il.enabled; }
      if (typeof il.autoRun === 'boolean') { d.illustration.autoRun = il.autoRun; }
      else if (typeof saved.autoRun === 'boolean') { d.illustration.autoRun = saved.autoRun; }
      if (typeof il.minChars === 'number' && il.minChars >= 0) { d.illustration.minChars = Math.floor(il.minChars); }
      else if (typeof saved.minChars === 'number' && saved.minChars >= 0) { d.illustration.minChars = Math.floor(saved.minChars); }
      if (typeof il.minCount === 'number' && il.minCount >= 0) { d.illustration.minCount = Math.min(20, Math.floor(il.minCount)); }
      if (typeof il.maxCount === 'number' && il.maxCount >= 0) { d.illustration.maxCount = Math.min(30, Math.floor(il.maxCount)); }
      if (d.illustration.maxCount < d.illustration.minCount) { d.illustration.maxCount = d.illustration.minCount; }
      if (typeof il.allowModelSize === 'boolean') { d.illustration.allowModelSize = il.allowModelSize; }
      if (il.writeMode === 'solve' || il.writeMode === 'rewrite') { d.illustration.writeMode = il.writeMode; }
      if (typeof il.maintainWardrobe === 'boolean') { d.illustration.maintainWardrobe = il.maintainWardrobe; }
      else if (saved.character && typeof saved.character.enabled === 'boolean') { d.illustration.maintainWardrobe = saved.character.enabled; }
      if (typeof il.injectNarrativeToMain === 'boolean') { d.illustration.injectNarrativeToMain = il.injectNarrativeToMain; }
      else if (saved.character && typeof saved.character.injectNarrativeToMain === 'boolean') { d.illustration.injectNarrativeToMain = saved.character.injectNarrativeToMain; }
      if (il.sumModel && typeof il.sumModel === 'object') {
        d.illustration.sumModel = {
          mode: il.sumModel.mode === 'custom' ? 'custom' : 'tavern',
          current: String(il.sumModel.current || ''),
          tavernPick: String(il.sumModel.tavernPick || '')
        };
      } else {
        d.illustration.sumModel = Object.assign({}, d.llm.sumModel);
      }
      loadPromptSlice(il, d.illustration);
    } else {
      d.illustration.sumModel = Object.assign({}, d.llm.sumModel);
    }
    if (!isV2) {
      /* 迁移旧版总控：旧版总开关关着时，迁移后用途默认保持关闭，避免升级后突然自动触发 */
      if (saved.enabled === false) {
        d.illustration.enabled = false;
        d.illustration.maintainWardrobe = false;
      }
      if (saved.llm) { loadPromptSlice(saved.llm, d.illustration); }
    }
    /* 让 llm 镜像插图用途的模型与提示词，兼容旧桥调用 */
    d.llm.sumModel = d.illustration.sumModel;
    d.llm.prompts = d.illustration.prompts;
    d.llm.promptTpls = d.illustration.promptTpls;
    d.llm.promptTplCurrent = d.illustration.promptTplCurrent;
    return d;
  }

  var state = loadState();
  var runtime = { running: false, status: '就绪', lastAt: 0, lastMs: 0, lastError: '', lastSummary: '', genId: '', floor: -1 };
  var fetchState = 'idle', fetchSeq = 0, fetchAbort = null, fetchTimer = null, modelCache = Object.create(null);
  var runSeq = 0, llmEditor = null, llmBridgeCache = null, illPromptEditor = null, illLlmBridgeCache = null;

  function effectiveCountRange() {
    var linked = presetSync ? presetSync.getImageCountRange() : null;
    if (linked) { return { min: linked.min, max: linked.max, linked: true }; }
    return { min: state.illustration.minCount, max: state.illustration.maxCount, linked: false };
  }

  function buildPayload() {
    return {
      v2: true,
      illustration: {
        enabled: state.illustration.enabled,
        autoRun: state.illustration.autoRun,
        minChars: state.illustration.minChars,
        minCount: state.illustration.minCount,
        maxCount: state.illustration.maxCount,
        allowModelSize: state.illustration.allowModelSize,
        writeMode: state.illustration.writeMode,
        maintainWardrobe: state.illustration.maintainWardrobe,
        injectNarrativeToMain: state.illustration.injectNarrativeToMain,
        sumModel: Object.assign({}, state.illustration.sumModel),
        prompts: state.illustration.prompts,
        promptTpls: state.illustration.promptTpls,
        promptTplCurrent: state.illustration.promptTplCurrent
      }
    };
  }
  function save(opts) {
    if (disposed) { return; }
    state.llm.prompts = state.illustration.prompts;
    state.llm.promptTpls = state.illustration.promptTpls;
    state.llm.promptTplCurrent = state.illustration.promptTplCurrent;
    var payload = buildPayload();
    if (ppStore) {
      ppStore.save(payload, opts);
      return;
    }
    var all = readVars() || {};
    all[StorageKey] = payload;
    writeVars(all);
  }
  function syncFromScope() {
    if (!ppStore || disposed) { return; }
    if (!ppStore.isDirty()) {
      var local = ppStore.readLocal();
      if (local && local.data && typeof local.data === 'object' && local.ts > ppStore.getLoadedTs()) {
        var next = loadState();
        Object.assign(state.illustration, next.illustration);
        state.llm.sumModel = state.illustration.sumModel;
        state.llm.prompts = state.illustration.prompts;
        state.llm.promptTpls = state.illustration.promptTpls;
        state.llm.promptTplCurrent = state.illustration.promptTplCurrent;
        save({ silentDirty: true });
        notify();
      }
    } else {
      save({ localOnly: true, silentDirty: true });
    }
  }
  function setScope(nextScope) {
    if (!ppStore) { return; }
    var prev = ppStore.setScope(nextScope);
    if (prev !== ppStore.getScope()) { syncFromScope(); }
  }
  /* 启动时若是从本机镜像恢复且脚本变量尚未写入，静默补写一份（保持 _kami_ts 一致） */
  if (ppStore && !((readVars() || {})[StorageKey]) && ppStore.getLoadedTs() > 0) {
    save({ silentDirty: true });
  }
  var hubDef = null;
  function emitHubDef() {
    try {
      if (!host || typeof host.dispatchEvent !== 'function') { return; }
      if (typeof host.Event === 'function') { host.dispatchEvent(new host.Event('kami-hub-def')); return; }
      if (host.document && typeof host.document.createEvent === 'function') {
        var ev = host.document.createEvent('Event');
        ev.initEvent('kami-hub-def', false, false);
        host.dispatchEvent(ev);
      }
    } catch (e) { }
  }
  function unregisterHubButton() {
    if (!hubDef) { return; }
    var old = hubDef;
    old.active = false;
    hubDef = null;
    try {
      var defs = host.__hubDefs || [];
      var at = defs.indexOf(old);
      if (at >= 0) { defs.splice(at, 1); }
    } catch (e) { }
    try { if (host.__hub && typeof host.__hub.unregister === 'function') { host.__hub.unregister(old.name); } } catch (e) { }
    emitHubDef();
  }
  function syncHubButton() {
    if (disposed || !host) { return; }
    var wanted = !!state.illustration.enabled;
    var defs = host.__hubDefs || (host.__hubDefs = []);
    if (wanted && !hubDef) {
      var reg = {
        name: '🖼 插图',
        order: 90,
        tip: '插图二次处理：点击立即处理最新回复（运行中点击中断）',
        ping: Date.now(),
        active: true,
        alive: function () { return !disposed && reg.active; },
        ready: function () { return true; },
        label: function () { return runtime.running ? '🖼 插图·处理中' : '🖼 插图'; },
        click: function () {
          if (runtime.running) {
            cancel();
            toast('info', '已中断插图二次处理');
            return;
          }
          runForFloor(-1, 'manual').then(function (r) {
            if (r && !r.ok && !r.skipped && !r.cancelled && !r.toasted && r.error && r.error !== '运行中') {
              toast('warning', '无法处理：' + r.error);
            }
          });
        }
      };
      for (var i = defs.length - 1; i >= 0; i--) {
        if (defs[i] && defs[i].name === reg.name) { defs.splice(i, 1); }
      }
      hubDef = reg;
      defs.push(reg);
      emitHubDef();
    } else if (!wanted && hubDef) {
      unregisterHubButton();
    }
    if (hubDef) { hubDef.ping = Date.now(); }
  }
  function notify() { syncHubButton(); onChanged(); }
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
  function illPromptTarget() {
    return {
      get sumModel() { return state.illustration.sumModel; },
      set sumModel(v) { state.illustration.sumModel = v; },
      get sumConfigs() { return state.llm.sumConfigs; },
      get prompts() { return state.illustration.prompts; },
      set prompts(v) { state.illustration.prompts = v; },
      get promptTpls() { return state.illustration.promptTpls; },
      set promptTpls(v) { state.illustration.promptTpls = v; },
      get promptTplCurrent() { return state.illustration.promptTplCurrent; },
      set promptTplCurrent(v) { state.illustration.promptTplCurrent = v; }
    };
  }
  var illTarget = illPromptTarget();
  function illustrationEditor() {
    if (!illPromptEditor) {
      illPromptEditor = createKamiLlmSettingsController({
        state: illTarget, pool: pool, copy: copy, defaultTask: DEFAULT_POSTPROC_TASK,
        save: save, render: notify, toast: toast, invalidate: invalidateModels
      });
    }
    return illPromptEditor;
  }
  async function fetchModels() {
    if (disposed || fetchState === 'busy' || !fetchModelsFn) { return; }
    var cur = illustrationEditor().currentConfig();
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
  function illustrationLlmBridge() {
    if (!illLlmBridgeCache) {
      illLlmBridgeCache = createKamiLlmBridge({
        state: illTarget, pool: pool, editor: illustrationEditor(), models: cachedModels,
        fetch: fetchModels, busy: function () { return fetchState === 'busy'; }, profiles: profilesFn
      });
    }
    return illLlmBridgeCache;
  }

  function resolveSelection() {
    var sm = state.illustration.sumModel;
    if (sm.mode === 'custom') {
      var cur = illustrationEditor().currentConfig();
      if (!cur || !cur.key || !cur.model) { throw new Error('插图副模型自定义接口配置不完整'); }
      return 'config:' + cur.name;
    }
    return sm.tavernPick ? ('profile:' + sm.tavernPick) : '';
  }

  function floorKeyOf(msg, index) {
    var sw = msg && typeof msg.swipe_id === 'number' ? msg.swipe_id : 0;
    return 'f' + index + '_s' + sw;
  }

  function buildPromptMessages(mesText) {
    var range = effectiveCountRange();
    var tasks = [];
    tasks.push('【任务 1：智能插图 imagetags】请生成 ' + range.min + '~' + range.max + ' 组插图（每项带 4~12 字简短 title；anchor 紧扣正文段落；' + (state.illustration.allowModelSize ? '可按构图自选 portrait/landscape/square；' : '不要输出 size 字段；') + '已有角色尽量填 ref 并沿用衣柜 clothingMode）。');
    if (state.illustration.maintainWardrobe) {
      tasks.push('【任务 2：角色视觉档案与衣柜 characters】仅在出现新角色、或已有角色设定/当前服装发生明显变动时输出增量更新；无变化返回 []。visual 域仅写英文标签，narrative 域仅写中文剧情锚点（禁止生图 tags）。');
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
          kind: (c.visual && c.visual.kind) || 'oc',
          role: c.narrative ? c.narrative.role : '',
          activeOutfitId: (c.visual && c.visual.activeOutfitId) || '',
          wardrobe: c.visual ? c.visual.wardrobe : '',
          outfits: c.visual ? Object.keys(c.visual.outfits || {}) : []
        };
      }
    }
    var sharedOutfits = {};
    if (solve && solve.ready() && typeof solve.getVisualOutfits === 'function') {
      var vo = solve.getVisualOutfits();
      var voKeys = Object.keys(vo || {});
      for (var vk = 0; vk < voKeys.length; vk++) { sharedOutfits[voKeys[vk]] = (vo[voKeys[vk]] && vo[voKeys[vk]].name) || voKeys[vk]; }
    }
    var ordered = [];
    ordered.push({ role: 'system', content: DEFAULT_POSTPROC_SYSTEM });
    var head = state.illustration.prompts.head || [];
    for (var h = 0; h < head.length; h++) { if (head[h] && head[h].content) { ordered.push({ role: head[h].role, content: head[h].content }); } }
    var userBody = [
      tasks.join('\n'),
      '### 当前任务要求\n' + (state.illustration.prompts.task || DEFAULT_POSTPROC_TASK),
      '### 已有角色库摘要\n' + (Object.keys(charSnap).length ? JSON.stringify(charSnap) : '（暂无）'),
      '### 可用共享衣柜 ID\n' + (Object.keys(sharedOutfits).length ? JSON.stringify(sharedOutfits) : '（暂无）'),
      '### 当前回复正文\n' + String(mesText || '')
    ].join('\n\n');
    ordered.push({ role: state.illustration.prompts.taskRole === 'system' ? 'user' : state.illustration.prompts.taskRole, content: userBody });
    var tail = state.illustration.prompts.tail || [];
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
    if (!state.illustration.enabled && trigger === 'auto') {
      return { ok: false, skipped: true };
    }
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, error: '当前没有聊天消息' }; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < ctx.chat.length) ? mesIndex : (ctx.chat.length - 1);
    while (idx >= 0 && (ctx.chat[idx].is_user || ctx.chat[idx].is_system)) { idx--; }
    if (idx < 0) { return { ok: false, error: '未找到可处理的 AI 回复' }; }
    var msg = ctx.chat[idx];
    var rawText = String(msg.mes || '');
    if (trigger === 'auto' && rawText.replace(/\s/g, '').length < state.illustration.minChars) {
      runtime.status = '回复过短，已跳过';
      notify();
      return { ok: false, skipped: true };
    }
    if (runtime.running) {
      if (trigger === 'manual') { toast('warning', '正在处理中'); }
      return { ok: false, error: '运行中' };
    }

    var startAt = Date.now(), seq = ++runSeq;
    var genId = 'kami-pp-' + startAt.toString(36) + '-' + seq;
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    runtime.running = true; runtime.genId = genId; runtime.floor = idx;
    runtime.status = '处理第 ' + (idx + 1) + ' 楼…'; runtime.lastError = '';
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

      if (state.illustration.writeMode === 'rewrite' && parsed.imagetags.length && writeMessages) {
        var delims = getImageDelims();
        var nextText = insertImagetagsIntoText(rawText, parsed.imagetags, delims.openDelim, delims.closeDelim);
        await writeMessages([{ message_id: idx, message: nextText }]);
        summaryParts.push('写入原文 ' + parsed.imagetags.length + ' 处');
      }

      var useSolveForImg = state.illustration.writeMode === 'solve';
      var useSolveForChar = state.illustration.maintainWardrobe && parsed.characterOps.length > 0;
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
              summaryParts.push('挂接 ' + parsed.imagetags.length + ' 组');
              onFloorImagetags(idx, fk, parsed.imagetags, trigger === 'auto');
            }
            if (useSolveForChar) { summaryParts.push('更新角色 ' + parsed.characterOps.length + ' 位'); }
          }
        } else if (useSolveForImg && parsed.imagetags.length && writeMessages) {
          var d2 = getImageDelims();
          await writeMessages([{ message_id: idx, message: insertImagetagsIntoText(rawText, parsed.imagetags, d2.openDelim, d2.closeDelim) }]);
          summaryParts.push('回退原文 ' + parsed.imagetags.length + ' 处');
        }
      }

      runtime.lastAt = Date.now();
      runtime.lastMs = runtime.lastAt - startAt;
      runtime.lastSummary = summaryParts.length ? summaryParts.join(' · ') : '无需更新';
      runtime.status = runtime.lastSummary;
      if (trigger === 'manual') { toast('success', '已完成：' + runtime.lastSummary); }
      return { ok: true, parsed: parsed };
    } catch (err) {
      var msgText = err && err.message ? err.message : String(err);
      runtime.lastError = msgText;
      runtime.status = '失败：' + msgText;
      if (trigger === 'manual') { toast('error', '处理失败：' + msgText); }
      return { ok: false, error: msgText, toasted: trigger === 'manual' };
    } finally {
      if (seq === runSeq) { runtime.running = false; runtime.genId = ''; notify(); }
    }
  }

  function configure(patch) {
    if (!patch || typeof patch !== 'object') { return; }
    if (patch.illustration && typeof patch.illustration === 'object') {
      var il = patch.illustration;
      if (typeof il.enabled === 'boolean') { state.illustration.enabled = il.enabled; }
      if (typeof il.autoRun === 'boolean') { state.illustration.autoRun = il.autoRun; }
      if (typeof il.minChars === 'number' && Number.isFinite(il.minChars) && il.minChars >= 0) { state.illustration.minChars = Math.floor(il.minChars); }
      var nextMin = state.illustration.minCount, nextMax = state.illustration.maxCount, rangeChanged = false;
      if (typeof il.minCount === 'number' && Number.isFinite(il.minCount) && il.minCount >= 0) { nextMin = Math.min(20, Math.floor(il.minCount)); rangeChanged = true; }
      if (typeof il.maxCount === 'number' && Number.isFinite(il.maxCount) && il.maxCount >= 0) { nextMax = Math.min(30, Math.floor(il.maxCount)); rangeChanged = true; }
      if (rangeChanged) {
        if (nextMax < nextMin) { nextMax = nextMin; }
        state.illustration.minCount = nextMin;
        state.illustration.maxCount = nextMax;
        if (presetSync) { presetSync.setImageCountRange(nextMin, nextMax); }
      }
      if (typeof il.allowModelSize === 'boolean') { state.illustration.allowModelSize = il.allowModelSize; }
      if (il.writeMode === 'solve' || il.writeMode === 'rewrite') { state.illustration.writeMode = il.writeMode; }
      if (typeof il.maintainWardrobe === 'boolean') { state.illustration.maintainWardrobe = il.maintainWardrobe; }
      if (typeof il.injectNarrativeToMain === 'boolean') { state.illustration.injectNarrativeToMain = il.injectNarrativeToMain; }
    }
    save(); notify();
  }

  function setIllustrationLink(on) {
    state.illustration.enabled = !!on;
    save(); notify();
  }

  function getNarrativeInjection() {
    if (!state.illustration.enabled || !state.illustration.maintainWardrobe || !state.illustration.injectNarrativeToMain) { return ''; }
    if (!solve || !solve.ready()) { return ''; }
    return solve.formatNarrativeContext();
  }

  function onGenerationEnded() {
    if (disposed || !state.illustration.enabled || !state.illustration.autoRun) { return; }
    host.setTimeout(function () {
      if (disposed || !state.illustration.enabled || !state.illustration.autoRun || runtime.running) { return; }
      runForFloor(-1, 'auto');
    }, 350);
  }

  var bridgeCache = null;
  function bridge() {
    if (bridgeCache) { return bridgeCache; }
    bridgeCache = {
      get: function () {
        var sv = solve ? solve.status() : { phase: 'offline', ready: false, characterCount: 0, mode: 'none', version: '', error: 'SOLVE 桥未挂载' };
        var range = effectiveCountRange();
        return {
          illustration: {
            enabled: state.illustration.enabled,
            autoRun: state.illustration.autoRun,
            minChars: state.illustration.minChars,
            minCount: range.min,
            maxCount: range.max,
            presetLinked: range.linked,
            allowModelSize: state.illustration.allowModelSize,
            writeMode: state.illustration.writeMode,
            maintainWardrobe: state.illustration.maintainWardrobe,
            injectNarrativeToMain: state.illustration.injectNarrativeToMain
          },
          runtime: Object.assign({}, runtime),
          solve: sv
        };
      },
      llm: illustrationLlmBridge(),
      illustrationLlm: illustrationLlmBridge(),
      configure: configure,
      setIllustrationLink: setIllustrationLink,
      isPresetText2ImgOn: function () { return presetSync ? !!presetSync.isText2ImgEnabled() : false; },
      disablePresetText2Img: function () { return presetSync ? presetSync.disableText2Img() : { ok: true }; },
      runLatest: function () { return runForFloor(-1, 'manual'); },
      runFloor: function (idx) { return runForFloor(idx, 'manual'); },
      cancel: cancel
    };
    return bridgeCache;
  }

  syncHubButton();

  return {
    getState: function () { return state; },
    setScope: setScope,
    isIllustrationLinked: function () { return !!state.illustration.enabled; },
    setIllustrationLink: setIllustrationLink,
    getNarrativeInjection: getNarrativeInjection,
    onGenerationEnded: onGenerationEnded,
    runForFloor: runForFloor,
    cancel: cancel,
    pingHub: syncHubButton,
    bridge: bridge,
    shutdown: function () {
      disposed = true;
      unregisterHubButton();
      if (ppStore) { try { ppStore.dispose(); } catch (e) { } }
      cancel();
      invalidateModels('');
    }
  };
}
