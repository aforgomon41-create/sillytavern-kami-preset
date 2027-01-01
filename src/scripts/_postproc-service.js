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
  var tagCatalog = env.tagCatalog || null;
  var presetSync = env.presetSync || null;
  var getImageDelims = env.getImageDelims || function () { return { openDelim: 'image###', closeDelim: '###' }; };
  var getImageContext = env.getImageContext || null;
  var clearFloorSlots = typeof env.clearFloorSlots === 'function' ? env.clearFloorSlots : null;
  var onChanged = env.onChanged || function () { };
  var onFloorImagetags = env.onFloorImagetags || function () { };
  var onNarrativeUpdated = env.onNarrativeUpdated || function () { };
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

  var PROMPT_REV = typeof POSTPROC_DEFAULT_PROMPT_REV === 'number' ? POSTPROC_DEFAULT_PROMPT_REV : 5;
  var DEFAULT_WARDROBE_PROMPT = typeof DEFAULT_POSTPROC_WARDROBE_PROMPT === 'string' ? DEFAULT_POSTPROC_WARDROBE_PROMPT : '';
  function looksLikeBuiltinPostProcTask(text) {
    var s = String(text === undefined || text === null ? '' : text).trim();
    if (!s) { return true; }
    if (s === String(DEFAULT_POSTPROC_TASK || '').trim()) { return true; }
    return s.indexOf('### 插图分镜规范') === 0 || s.indexOf('你是「NovelAI V5') === 0 || s.indexOf('你是专业的轻小说') === 0 || s.indexOf('你是负责给小说') === 0;
  }

  function normPromptConfig(raw) {
    var base = Object.assign({}, typeof DEFAULT_POSTPROC_PROMPT_CONFIG === 'object' ? DEFAULT_POSTPROC_PROMPT_CONFIG : {
      modelAdapter: 'auto', geminiBlockCot: true, claudePrefill: false, customAdapterHead: '', customAdapterTail: '',
      wardrobePrompt: '',
      historyEnabled: true, historyCount: 6, historyIncludeAi: true, historyIncludeUser: true, historyTrimMode: 'smart',
      historyPerFloorChars: 1200, historyTotalChars: 6000, includeCardRef: true, includePersonaRef: true, includeWorldRef: false, referenceChars: 6000, worldBooksByChat: {}, includePrevFloor: true,
      includeGlobalChars: true, includeGlobalOutfits: true, globalCharFolders: [], globalOutfitFolders: []
    });
    if (!raw || typeof raw !== 'object') { return base; }
    if (['auto', 'gemini', 'ds_glm', 'claude', 'none'].indexOf(raw.modelAdapter) >= 0) { base.modelAdapter = raw.modelAdapter; }
    var boolKeys = ['geminiBlockCot', 'claudePrefill', 'historyEnabled', 'historyIncludeAi', 'historyIncludeUser', 'includeCardRef', 'includePersonaRef', 'includeWorldRef', 'includePrevFloor', 'includeGlobalChars', 'includeGlobalOutfits'];
    for (var i = 0; i < boolKeys.length; i++) {
      if (typeof raw[boolKeys[i]] === 'boolean') { base[boolKeys[i]] = raw[boolKeys[i]]; }
    }
    if (typeof raw.includePersonaRef !== 'boolean') base.includePersonaRef = base.includeCardRef;
    if (Number.isFinite(raw.referenceChars)) base.referenceChars = Math.min(24000, Math.max(500, Math.floor(raw.referenceChars)));
    base.worldBooksByChat = Object.create(null);
    Object.keys(raw.worldBooksByChat || {}).forEach(function (key) {
      if (key[0] === '[' && typeof raw.worldBooksByChat[key] === 'string') base.worldBooksByChat[key] = raw.worldBooksByChat[key];
    });
    if (typeof raw.customAdapterHead === 'string') { base.customAdapterHead = raw.customAdapterHead; }
    if (typeof raw.customAdapterTail === 'string') { base.customAdapterTail = raw.customAdapterTail; }
    if (typeof raw.wardrobePrompt === 'string') { base.wardrobePrompt = raw.wardrobePrompt; }
    if (typeof raw.historyCount === 'number' && Number.isFinite(raw.historyCount)) { base.historyCount = Math.max(0, Math.min(20, Math.floor(raw.historyCount))); }
    if (raw.historyTrimMode === 'smart' || raw.historyTrimMode === 'full') { base.historyTrimMode = raw.historyTrimMode; }
    if (typeof raw.historyPerFloorChars === 'number' && Number.isFinite(raw.historyPerFloorChars)) { base.historyPerFloorChars = Math.max(150, Math.min(8000, Math.floor(raw.historyPerFloorChars))); }
    if (typeof raw.historyTotalChars === 'number' && Number.isFinite(raw.historyTotalChars)) { base.historyTotalChars = Math.max(300, Math.min(24000, Math.floor(raw.historyTotalChars))); }
    if (Array.isArray(raw.globalCharFolders)) { base.globalCharFolders = raw.globalCharFolders.map(String).filter(Boolean); }
    if (Array.isArray(raw.globalOutfitFolders)) { base.globalOutfitFolders = raw.globalOutfitFolders.map(String).filter(Boolean); }
    return base;
  }

  function defaultState() {
    var dp = defaultPromptState();
    return {
      v2: true,
      illustration: {
        enabled: false,
        autoRun: false,
        stream: true,
        minChars: 80,
        minCount: 4,
        maxCount: 8,
        allowModelSize: getImageContext ? !!getImageContext().allowModelSize : true,
        writeMode: 'solve', // 'solve' | 'rewrite'
        maintainWardrobe: true,
        injectNarrativeToMain: false,
        defaultPromptRev: PROMPT_REV,
        taskCustom: false,
        wardrobeCustom: false,
        sumModel: { mode: 'tavern', current: '', tavernPick: '' },
        promptConfig: normPromptConfig(null),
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

    d.world = saved.world;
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
      if (typeof il.stream === 'boolean') { d.illustration.stream = il.stream; }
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
      if (il.promptConfig && typeof il.promptConfig === 'object') {
        d.illustration.promptConfig = normPromptConfig(il.promptConfig);
      }
      loadPromptSlice(il, d.illustration);
    } else {
      d.illustration.sumModel = Object.assign({}, d.llm.sumModel);
    }
    var savedIl = (saved.illustration && typeof saved.illustration === 'object') ? saved.illustration : null;
    if (!isV2) {
      /* 迁移旧版总控：旧版总开关关着时，迁移后用途默认保持关闭，避免升级后突然自动触发 */
      if (saved.enabled === false) {
        d.illustration.enabled = false;
        d.illustration.maintainWardrobe = false;
      }
      if (saved.llm) { loadPromptSlice(saved.llm, d.illustration); }
    }
    /* 导入新版预设时自动用最新内置默认提示词覆盖未自定义过的旧默认提示词；
       用户开关、模型选择、自定义提示词与自定义命名模板继续持久化。 */
    var rawTask = d.illustration.prompts.task;
    var isTaskCustom = (savedIl && typeof savedIl.taskCustom === 'boolean')
      ? (savedIl.taskCustom && String(rawTask || '').trim() !== String(DEFAULT_POSTPROC_TASK || '').trim())
      : !looksLikeBuiltinPostProcTask(rawTask);
    var rawWardrobe = String(d.illustration.promptConfig.wardrobePrompt || '').trim();
    var isWardrobeCustom = (savedIl && typeof savedIl.wardrobeCustom === 'boolean')
      ? (savedIl.wardrobeCustom && !!rawWardrobe && rawWardrobe !== DEFAULT_WARDROBE_PROMPT.trim())
      : (!!rawWardrobe && rawWardrobe !== DEFAULT_WARDROBE_PROMPT.trim());
    var promptUpgraded = false;
    if (!savedIl || savedIl.defaultPromptRev !== PROMPT_REV) {
      for (var ti = 0; ti < d.illustration.promptTpls.length; ti++) {
        var tpl = d.illustration.promptTpls[ti];
        if (tpl && tpl.name === '默认' && (looksLikeBuiltinPostProcTask(tpl.task) || !isTaskCustom)) {
          if (tpl.task !== DEFAULT_POSTPROC_TASK) {
            d.illustration.promptTpls[ti] = Object.assign({}, tpl, { task: DEFAULT_POSTPROC_TASK });
            promptUpgraded = true;
          }
        }
      }
      if (!isTaskCustom && d.illustration.prompts.task !== DEFAULT_POSTPROC_TASK) {
        d.illustration.prompts.task = DEFAULT_POSTPROC_TASK;
        promptUpgraded = true;
      }
      if (!isWardrobeCustom && d.illustration.promptConfig.wardrobePrompt !== '') {
        d.illustration.promptConfig.wardrobePrompt = '';
        promptUpgraded = true;
      }
      if (!savedIl || savedIl.defaultPromptRev !== PROMPT_REV) { promptUpgraded = true; }
    }
    d.illustration.defaultPromptRev = PROMPT_REV;
    d.illustration.taskCustom = isTaskCustom;
    d.illustration.wardrobeCustom = isWardrobeCustom;
    d.illustration._upgraded = promptUpgraded;
    /* 让 llm 镜像插图用途的模型与提示词，兼容旧桥调用 */
    d.llm.sumModel = d.illustration.sumModel;
    d.llm.prompts = d.illustration.prompts;
    d.llm.promptTpls = d.illustration.promptTpls;
    d.llm.promptTplCurrent = d.illustration.promptTplCurrent;
    return d;
  }

  var state = loadState();
  var didPromptUpgrade = !!state.illustration._upgraded;
  delete state.illustration._upgraded;
  var runtime = { running: false, status: '就绪', lastAt: 0, lastMs: 0, lastError: '', lastSummary: '', genId: '', floor: -1 };
  var fetchState = 'idle', fetchSeq = 0, fetchAbort = null, fetchTimer = null, modelCache = Object.create(null);
  var runSeq = 0, llmEditor = null, llmBridgeCache = null, illPromptEditor = null, illLlmBridgeCache = null;
  var pendingConfirm = null, autoTimer = null, cancelEpoch = 0, activeSignal = null, activeRequestId = '';

  function effectiveCountRange() {
    var linked = presetSync ? presetSync.getImageCountRange() : null;
    if (linked) { return { min: linked.min, max: linked.max, linked: true }; }
    return { min: state.illustration.minCount, max: state.illustration.maxCount, linked: false };
  }

  function buildPayload() {
    return {
      world: state.world,
      v2: true,
      illustration: {
        enabled: state.illustration.enabled,
        autoRun: state.illustration.autoRun,
        stream: state.illustration.stream,
        minChars: state.illustration.minChars,
        minCount: state.illustration.minCount,
        maxCount: state.illustration.maxCount,
        allowModelSize: state.illustration.allowModelSize,
        writeMode: state.illustration.writeMode,
        maintainWardrobe: state.illustration.maintainWardrobe,
        injectNarrativeToMain: state.illustration.injectNarrativeToMain,
        defaultPromptRev: PROMPT_REV,
        taskCustom: !!state.illustration.taskCustom,
        wardrobeCustom: !!state.illustration.wardrobeCustom,
        sumModel: Object.assign({}, state.illustration.sumModel),
        promptConfig: normPromptConfig(state.illustration.promptConfig),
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
        state.world = next.world;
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
  /* 启动时若是从本机镜像恢复且脚本变量尚未写入，或触发了默认提示词升级，静默补写一份（保持 _kami_ts 一致） */
  if (ppStore && ((!((readVars() || {})[StorageKey]) && ppStore.getLoadedTs() > 0) || didPromptUpgrade)) {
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
          triggerFloorManual(-1).then(function (r) {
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
  var threadSubs = [];
  var world = typeof createWorldEngine === 'function' ? createWorldEngine({
    solve:solve,host:host,context:contextFn,preset:presetSync,notify:notifyThreads,api:threadsApi,
    settings:function () { return worldSettings(state.world); },
    configure:function (patch) {
      state.world = worldSettings(Object.assign({},state.world,patch));
      save(); notify();
    }
  }) : null;
  function notifyThreads() {
    postprocRev++;
    var list = threadSubs.slice();
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
  }
  var unsubSolveForThreads = (solve && typeof solve.subscribe === 'function') ? solve.subscribe(function () {
    if (!disposed) { notifyThreads(); onChanged(); }
  }) : null;
  function notify() { syncHubButton(); scheduleFloorButtons(); notifyThreads(); onChanged(); }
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
        save: save, render: notify, toast: toast, invalidate: invalidateModels,
        onTaskChange: function (isCustom) { state.illustration.taskCustom = !!isCustom; }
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

  function getActiveModelName() {
    var sm = state.illustration.sumModel;
    if (sm.mode === 'custom') {
      var cur = illustrationEditor().currentConfig();
      return (cur && cur.model) ? String(cur.model) : '';
    }
    var profs = profilesFn() || [];
    if (sm.tavernPick) {
      for (var i = 0; i < profs.length; i++) {
        if (profs[i] && profs[i].name === sm.tavernPick && profs[i].model) { return String(profs[i].model); }
      }
    }
    try {
      var ctx = contextFn();
      var md = ctx && (ctx.chatCompletionSettings && ctx.chatCompletionSettings.model || ctx.model);
      if (md) { return String(md); }
    } catch (e) { }
    return '';
  }

  function collectFolderNames(explicit, items) {
    var out = [], seen = Object.create(null);
    var src = (Array.isArray(explicit) ? explicit : []).concat((Array.isArray(items) ? items : []).map(function (x) { return x && x.folder; }));
    for (var i = 0; i < src.length; i++) {
      var nm = String(src[i] || '').trim();
      if (!nm || seen[nm]) { continue; }
      seen[nm] = 1;
      out.push(nm);
    }
    return out;
  }

  function referenceKey(ctx) {
    if (!ctx || !ctx.chatId) return '';
    var card = ctx.characters && ctx.characters[ctx.characterId];
    return JSON.stringify([ctx.groupId || '', ctx.groupId ? '' : (card && card.avatar || ctx.characterId || ''), ctx.chatId]);
  }
  function worldBookNames(ctx) {
    try { return ctx && ctx.getWorldInfoNames ? ctx.getWorldInfoNames().filter(function (v) { return typeof v === 'string' && v; }) : []; }
    catch (e) { return []; }
  }
  function selectedBook(ctx, pc) {
    return (pc.worldBooksByChat || {})[referenceKey(ctx)] || '';
  }
  function worldText(entries) {
    var parts = [], size = 0;
    for (var item of entries) {
      if (!item || item.disable || item.disabled || item.enabled === false || typeof item.content !== 'string' || !item.content.trim()) continue;
      var line = (item.comment ? '【' + item.comment + '】\n' : '') + item.content.trim();
      parts.push(line.slice(0, 24001 - size));
      size += line.length;
      if (size >= 24001) break;
    }
    return parts.join('\n\n');
  }

  // 只记录酒馆真实触发结果，预览及补图不重新扫描世界书，也不改变条目的冷却。
  var triggeredBooks = new WeakMap(), pendingBook = null, bookListeners = [];
  function clearBookCache() { pendingBook = null; triggeredBooks = new WeakMap(); }
  function bindReferenceEvents() {
    var ctx = contextFn(), bus = ctx && ctx.eventSource, types = ctx && ctx.eventTypes;
    if (!bus || !bus.on || !types) return;
    function listen(key, fn) {
      if (!types[key]) return;
      bus.on(types[key], fn);
      bookListeners.push(function () { (bus.removeListener || bus.off).call(bus, types[key], fn); });
    }
    listen('GENERATION_STARTED', function (type, options, dry) {
      if (dry || host.__kamiBgRawActive || type === 'quiet' || type === 'impersonate') return;
      var now = contextFn(), pc = state.illustration.promptConfig;
      pendingBook = pc.includeWorldRef && !selectedBook(now, pc) ? { key: referenceKey(now), text: '' } : null;
    });
    listen('WORLD_INFO_ACTIVATED', function (entries) {
      if (pendingBook && state.illustration.promptConfig.includeWorldRef && !host.__kamiBgRawActive && Array.isArray(entries) && pendingBook.key === referenceKey(contextFn())) {
        pendingBook.text = worldText(entries);
      }
    });
    listen('MESSAGE_RECEIVED', function (index, type) {
      if (!pendingBook || host.__kamiBgRawActive || type === 'first_message') return;
      var now = contextFn(), row = now && now.chat && now.chat[index];
      if (!row || row.is_user || row.is_system || pendingBook.key !== referenceKey(now)) return;
      var bySwipe = triggeredBooks.get(row) || {};
      bySwipe[floorKeyOf(row, index)] = pendingBook;
      triggeredBooks.set(row, bySwipe);
      pendingBook = null;
    });
    function clearPending() { pendingBook = null; }
    listen('GENERATION_ENDED', clearPending);
    listen('GENERATION_STOPPED', clearPending);
    listen('CHAT_CHANGED', clearBookCache);
  }
  function collectCardRefs(ctx, row, pc) {
    var result = { card: '', persona: '' };
    if (!ctx || (!pc.includePersonaRef && !pc.includeCardRef)) return result;
    var cards = ctx.characters || {}, id = ctx.characterId, fields = {};
    if (ctx.groupId) {
      id = Object.keys(cards).find(function (key) { return row && row.original_avatar && cards[key] && cards[key].avatar === row.original_avatar; });
    }
    var ch = cards[id] || {}, data = ch.data || {};
    try {
      if (ctx.getCharacterCardFields && !ctx.groupId) fields = ctx.getCharacterCardFields({ chid: id }) || {};
    } catch (e) { /* 旧版酒馆使用原始卡片字段 */ }
    function format(name, lines) {
      var content = lines.filter(function (v) { return typeof v === 'string' && v.trim(); }).join('\n');
      return content ? (name ? '【' + name + '】\n' : '') + content : '';
    }
    if (pc.includeCardRef) result.card = format(ch.name || ctx.name2, [
      fields.description || ch.description || data.description || (!ctx.groupId && ctx.description),
      fields.personality || ch.personality || data.personality,
      fields.scenario || ch.scenario || data.scenario
    ]);
    if (pc.includePersonaRef) result.persona = format(ctx.name1, [
      fields.persona || (ctx.powerUserSettings && ctx.powerUserSettings.persona_description) || ctx.persona_description
    ]);
    return result;
  }

  async function buildPromptMessages(mesText, targetIndex, opts) {
    var ctx = contextFn(), row = ctx && ctx.chat && ctx.chat[targetIndex];
    var pc = state.illustration.promptConfig, book = selectedBook(ctx, pc), key = referenceKey(ctx);
    var fk = floorKeyOf(row, targetIndex), worldRef = '';
    if (pc.includeWorldRef && book) {
      if (!ctx.loadWorldInfo || !worldBookNames(ctx).includes(book)) throw new Error('指定世界书不可用，请重新选择或关闭世界书参考');
      var loaded = await ctx.loadWorldInfo(book);
      var current = contextFn();
      if (disposed || key !== referenceKey(current) || !current || current.chat[targetIndex] !== row ||
          floorKeyOf(row, targetIndex) !== fk || state.illustration.promptConfig !== pc) throw new Error('聊天、候选或参考设置已变化，请重试');
      if (!loaded || !loaded.entries) throw new Error('无法读取指定世界书');
      worldRef = worldText(Object.values(loaded.entries));
    } else if (pc.includeWorldRef && row) {
      var snapshot = (triggeredBooks.get(row) || {})[fk];
      if (snapshot && snapshot.key === key) worldRef = snapshot.text;
    }
    var refs = collectCardRefs(ctx, row, pc);
    opts = opts || {};
    var range = effectiveCountRange();
    var imgCtx = getImageContext ? getImageContext() : { allowModelSize: state.illustration.allowModelSize, openDelim: getImageDelims().openDelim, closeDelim: getImageDelims().closeDelim, charTemplates: [], outfitTemplates: [], charFolders: [], outfitFolders: [] };
    var chat = (ctx && Array.isArray(ctx.chat)) ? ctx.chat : [];
    var idx = (typeof targetIndex === 'number' && targetIndex >= 0 && targetIndex < chat.length) ? targetIndex : (chat.length - 1);
    while (idx >= 0 && chat[idx] && (chat[idx].is_user || chat[idx].is_system)) { idx--; }
    var historyMessages = [];
    for (var hi = 0; hi < idx; hi++) {
      var m = chat[hi];
      if (!m || m.is_system) { continue; }
      historyMessages.push({ floor: hi, isUser: !!m.is_user, text: String(m.mes || '') });
    }
    var prevFloorShots = [];
    if (solve && solve.ready() && idx > 0) {
      for (var pi = idx - 1; pi >= 0; pi--) {
        if (!chat[pi] || chat[pi].is_user || chat[pi].is_system) { continue; }
        var pfk = floorKeyOf(chat[pi], pi);
        prevFloorShots = solve.getFloorImagetags(pfk) || [];
        break;
      }
    }
    var chatChars = (solve && solve.ready()) ? solve.getAllCharacters() : [];
    var chatOutfits = (solve && solve.ready() && typeof solve.getVisualOutfits === 'function') ? solve.getVisualOutfits() : {};
    var fandomTagHints = [];
    if (tagCatalog && typeof tagCatalog.matchFandomHints === 'function') {
      try {
        var entityNames = [], entSeen = Object.create(null);
        function pushEnt(rawNm) {
          var nm = String(rawNm === undefined || rawNm === null ? '' : rawNm).trim();
          if (!nm) { return; }
          var keyNm = nm.toLowerCase();
          if (entSeen[keyNm]) { return; }
          entSeen[keyNm] = 1;
          entityNames.push(nm);
        }
        if (ctx) {
          if (ctx.name2) { pushEnt(ctx.name2); }
          if (ctx.name1) { pushEnt(ctx.name1); }
          var cardsMap = ctx.characters || {};
          var cardObj = !ctx.groupId ? cardsMap[ctx.characterId] : null;
          if (cardObj && cardObj.name) { pushEnt(cardObj.name); }
        }
        for (var cni = 0; cni < chatChars.length; cni++) {
          var cc = chatChars[cni];
          if (!cc) { continue; }
          if (cc.narrative && cc.narrative.name) { pushEnt(cc.narrative.name); }
          if (cc.visual && cc.visual.name) { pushEnt(cc.visual.name); }
          if (cc.visual && Array.isArray(cc.visual.aliases)) {
            for (var cai = 0; cai < cc.visual.aliases.length; cai++) { pushEnt(cc.visual.aliases[cai]); }
          }
        }
        var nSources = [String(mesText || '')];
        for (var nhi = Math.max(0, historyMessages.length - 2); nhi < historyMessages.length; nhi++) {
          if (historyMessages[nhi] && historyMessages[nhi].text) { nSources.push(String(historyMessages[nhi].text)); }
        }
        var nTagRe = /<n>([^<]{1,24})<\/n>/gi;
        for (var nsi = 0; nsi < nSources.length; nsi++) {
          var nmMatch;
          nTagRe.lastIndex = 0;
          while ((nmMatch = nTagRe.exec(nSources[nsi]))) { pushEnt(nmMatch[1]); }
        }
        var hintContext = [refs.card, refs.persona, worldRef, String(mesText || '')].filter(Boolean).join('\n').slice(0, 16000);
        fandomTagHints = tagCatalog.matchFandomHints({ entityNames: entityNames, contextText: hintContext, limit: 8 }) || [];
      } catch (eHint) { fandomTagHints = []; }
    }
    var activeModel = getActiveModelName();
    var built = buildIllustrationPromptMessages({
      promptConfig: state.illustration.promptConfig,
      activeModelName: activeModel,
      taskText: state.illustration.prompts.task || DEFAULT_POSTPROC_TASK,
      extraHead: state.illustration.prompts.head || [],
      extraTail: state.illustration.prompts.tail || [],
      allowModelSize: !!state.illustration.allowModelSize,
      maintainWardrobe: opts.isPastFloor ? false : !!state.illustration.maintainWardrobe,
      minCount: range.min,
      maxCount: range.max,
      chatCharacters: chatChars,
      chatOutfits: chatOutfits,
      globalCharacters: imgCtx.charTemplates || [],
      globalOutfits: imgCtx.outfitTemplates || [],
      fandomTagHints: fandomTagHints,
      cardRefText: refs.card, personaRefText: refs.persona, worldRefText: worldRef, namedWorld: !!book,
      historyMessages: historyMessages,
      prevFloorShots: prevFloorShots,
      targetText: String(mesText || ''),
      targetFloor: idx,
      openDelim: imgCtx.openDelim,
      closeDelim: imgCtx.closeDelim
    });
    built.activeModelName = activeModel;
    return built;
  }

  function findLatestAiIndex(chat) {
    if (!Array.isArray(chat)) { return -1; }
    for (var i = chat.length - 1; i >= 0; i--) {
      if (chat[i] && !chat[i].is_user && !chat[i].is_system) { return i; }
    }
    return -1;
  }

  function getExistingFloorInfo(idx, msg, fk) {
    if (state.illustration.writeMode === 'rewrite') {
      if (typeof parseImageWrapperBlocks === 'function') {
        var dl = getImageDelims();
        var pr = parseImageWrapperBlocks(String((msg && msg.mes) || ''), dl.openDelim, dl.closeDelim);
        var blks = (pr && Array.isArray(pr.blocks)) ? pr.blocks : [];
        return { mode: 'rewrite', count: blks.length, items: blks };
      }
      return { mode: 'rewrite', count: 0, items: [] };
    }
    var items = (solve && solve.ready()) ? (solve.getFloorImagetags(fk) || []) : [];
    return { mode: 'solve', count: items.length, items: items };
  }

  var CONFIRM_DIALOG_ID = 'kami-pp-confirm';
  function closeConfirmDialog() {
    try {
      var rt = host && host.KamiRuntimeNext;
      if (rt && typeof rt.layer === 'function') { rt.layer().close(CONFIRM_DIALOG_ID); }
    } catch (e) { }
  }
  function getSolveDirtyError() {
    if (state.illustration.writeMode === 'solve' && solve && typeof solve.status === 'function') {
      var sv = solve.status();
      if (sv && sv.dirty) {
        return '当前聊天 SOLVE 历史存在分叉，无法写入外挂变量（' + (sv.error || 'HISTORY_BRANCH_CONFLICT') + '）；可切换为「修改原文」模式，或在新聊天 / 分叉前楼层分支继续。';
      }
    }
    return '';
  }

  function confirmFloorRegen(info) {
    if (pendingConfirm && typeof pendingConfirm.finish === 'function') {
      var previousConfirm = pendingConfirm;
      pendingConfirm = null;
      try { previousConfirm.finish(false); } catch (ePrev) { }
    }
    var rt = null;
    try { rt = host && host.KamiRuntimeNext; } catch (e) { rt = null; }
    var targetLabel = info.writeMode === 'rewrite' ? '本楼旧包裹标签与未收藏旧槽位' : '本楼旧插图变量与未收藏旧槽位';
    var msgText = '第 ' + info.floorNum + ' 楼已有 ' + info.count + ' 组二次插图。生成成功后会替换' + targetLabel + '，已收入画廊相册的图片会保留。';
    var pastNote = info.isPastFloor ? '历史楼层仅重画本楼插图，不会改动角色库与衣柜。' : '';
    if (!rt || !rt.React || !rt.ds || !rt.ds.Dialog || !rt.ds.Button || typeof rt.layer !== 'function') {
      try {
        var okNative = typeof host.confirm === 'function' ? host.confirm(msgText + (pastNote ? ('\n' + pastNote) : '')) : true;
        return Promise.resolve(!!okNative);
      } catch (e2) { return Promise.resolve(true); }
    }
    var h = rt.React.createElement;
    var Dialog = rt.ds.Dialog;
    var Button = rt.ds.Button;
    return new Promise(function (resolve) {
      var settled = false;
      var ticket = { finish: null };
      var finish = function (yes) {
        if (settled) { return; }
        settled = true;
        if (pendingConfirm === ticket) { pendingConfirm = null; }
        closeConfirmDialog();
        resolve(!!yes);
      };
      ticket.finish = finish;
      pendingConfirm = ticket;
      try {
        var bodyKids = [h('p', { key: 'm', style: { margin: 0, lineHeight: 1.55 } }, msgText)];
        if (pastNote) {
          bodyKids.push(h('p', { key: 'n', style: { margin: '8px 0 0', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', lineHeight: 1.5 } }, pastNote));
        }
        var footer = h(rt.React.Fragment, null,
          h(Button, { key: 'no', size: 'sm', variant: 'ghost', onClick: function () { finish(false); } }, '取消'),
          h(Button, { key: 'yes', size: 'sm', variant: 'danger', onClick: function () { finish(true); } }, '删除并重新生成')
        );
        rt.layer().open(CONFIRM_DIALOG_ID, h(Dialog, {
          clean: true, open: true, size: 'sm',
          title: '重新生成第 ' + info.floorNum + ' 楼插图',
          onOpenChange: function (o) { if (!o) { finish(false); } },
          footer: footer
        }, bodyKids));
      } catch (err) {
        settled = true;
        if (pendingConfirm === ticket) { pendingConfirm = null; }
        closeConfirmDialog();
        try { resolve(typeof host.confirm === 'function' ? !!host.confirm(msgText) : true); }
        catch (e3) { resolve(true); }
      }
    });
  }

  async function triggerFloorManual(mesIndex) {
    if (disposed) { return { ok: false, error: '已注销' }; }
    var epoch = cancelEpoch;
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, error: '当前没有聊天消息' }; }
    var idx;
    if (typeof mesIndex === 'number' && mesIndex >= 0) {
      if (mesIndex >= ctx.chat.length || !ctx.chat[mesIndex] || ctx.chat[mesIndex].is_user || ctx.chat[mesIndex].is_system) {
        return { ok: false, error: '未找到可处理的 AI 回复' };
      }
      idx = mesIndex;
    } else {
      idx = findLatestAiIndex(ctx.chat);
      if (idx < 0) { return { ok: false, error: '未找到可处理的 AI 回复' }; }
    }
    var msg = ctx.chat[idx];
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    var rawText = String(msg.mes || '');
    var latestAiIdx = findLatestAiIndex(ctx.chat);
    var chatSize = ctx.chat.length;
    function stillTarget() {
      if (disposed || epoch !== cancelEpoch) { return false; }
      var current = contextFn(), chat = current && current.chat, row = chat && chat[idx];
      return !!(row && (current.chatId || '') === chatId && chat.length === chatSize &&
        floorKeyOf(row, idx) === fk && String(row.mes || '') === rawText &&
        findLatestAiIndex(chat) === latestAiIdx);
    }
    if (runtime.running) {
      if (runtime.floor === idx) {
        cancel();
        toast('info', '已中断第 ' + (idx + 1) + ' 楼插图处理');
        return { ok: false, cancelled: true };
      }
      toast('warning', '第 ' + (runtime.floor + 1) + ' 楼正在处理中，请稍候');
      return { ok: false, error: '运行中' };
    }
    clearAutoTimer();
    if (state.illustration.writeMode === 'solve' && solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!stillTarget()) { return { ok: false, skipped: true }; }
    var dirtyErr = getSolveDirtyError();
    if (dirtyErr) { return { ok: false, error: dirtyErr }; }
    var isPastFloor = latestAiIdx >= 0 && idx < latestAiIdx;
    var existing = getExistingFloorInfo(idx, msg, fk);
    if (existing.count > 0) {
      var ok = await confirmFloorRegen({ floorNum: idx + 1, count: existing.count, isPastFloor: isPastFloor, writeMode: state.illustration.writeMode });
      if (!ok || disposed || !stillTarget()) { return { ok: false, cancelled: true }; }
    }
    return runForFloor(idx, 'manual', { confirmedReplace: true });
  }

  /* ── 每楼原生按钮区（.mes_buttons）入口：完全独立于「正文外壳」与「消息前端」 ── */
  var FLOOR_BTN_ATTR = 'data-kami-floor-pp';
  var FLOOR_STYLE_ATTR = 'data-kami-floor-pp-style';
  var FLOOR_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
  var floorBtnTimer = null;
  var chatObs = null;
  var floorEvDoc = null;
  var onFloorEv = null;

  function ensureFloorBtnStyle() {
    var doc = host && host.document;
    if (!doc || !doc.head) { return; }
    if (doc.head.querySelector('style[' + FLOOR_STYLE_ATTR + ']')) { return; }
    try {
      var st = doc.createElement('style');
      st.setAttribute(FLOOR_STYLE_ATTR, '1');
      st.textContent = [
        '@keyframes kamiPpSpin{to{transform:rotate(360deg)}}',
        '.kami-floor-pp-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;opacity:.78;transition:opacity .15s,color .15s;}',
        '.kami-floor-pp-btn:hover{opacity:1;}',
        '.kami-floor-pp-btn[data-has-img="1"]{opacity:1;color:var(--SmartThemeQuoteColor,var(--k-accent,#e59866));}',
        '.kami-floor-pp-btn[data-has-img="1"]::after{content:"";position:absolute;top:2px;right:2px;width:5px;height:5px;border-radius:999px;background:currentColor;pointer-events:none;}',
        '.kami-floor-pp-btn[data-busy="1"]{opacity:1;color:var(--SmartThemeQuoteColor,var(--k-accent,#e59866));}',
        '.kami-floor-pp-btn[data-busy="1"] svg{animation:kamiPpSpin 1s linear infinite;}'
      ].join('\n');
      doc.head.appendChild(st);
    } catch (e) { }
  }
  function removeFloorButtons() {
    var doc = host && host.document;
    if (!doc) { return; }
    try {
      var list = doc.querySelectorAll('[' + FLOOR_BTN_ATTR + ']');
      for (var i = 0; i < list.length; i++) { list[i].remove(); }
    } catch (e) { }
  }
  function removeFloorBtnStyle() {
    var doc = host && host.document;
    if (!doc || !doc.head) { return; }
    try {
      var st = doc.head.querySelector('style[' + FLOOR_STYLE_ATTR + ']');
      if (st) { st.remove(); }
    } catch (e) { }
  }
  function createFloorBtnEl() {
    var doc = host.document;
    var btn = doc.createElement('div');
    btn.className = 'mes_button interactable kami-floor-pp-btn';
    btn.setAttribute(FLOOR_BTN_ATTR, '1');
    btn.setAttribute('role', 'button');
    btn.setAttribute('tabindex', '0');
    btn.innerHTML = FLOOR_ICON_SVG;
    var activate = function (ev) {
      ev.stopPropagation();
      ev.preventDefault();
      var mes = btn.closest ? btn.closest('.mes[mesid]') : null;
      if (!mes) { return; }
      var mid = Number(mes.getAttribute('mesid'));
      if (!Number.isFinite(mid) || mid < 0) { return; }
      triggerFloorManual(mid).then(function (r) {
        if (r && !r.ok && !r.skipped && !r.cancelled && !r.toasted && r.error && r.error !== '运行中') {
          toast('warning', '无法处理：' + r.error);
        }
      });
    };
    btn.addEventListener('click', activate);
    btn.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { activate(ev); }
    });
    return btn;
  }
  function syncFloorButtons() {
    if (disposed || !host || !host.document) { return; }
    if (!state.illustration.enabled) { removeFloorButtons(); return; }
    var doc = host.document;
    var chatEl = doc.getElementById('chat');
    if (!chatEl) { return; }
    ensureFloorBtnStyle();
    var ctx = contextFn();
    var chat = (ctx && Array.isArray(ctx.chat)) ? ctx.chat : [];
    var latestAiIdx = findLatestAiIndex(chat);
    var nodes = chatEl.querySelectorAll(':scope > .mes[mesid]');
    for (var i = 0; i < nodes.length; i++) {
      var mes = nodes[i];
      var isUser = mes.getAttribute('is_user') === 'true';
      var isSys = mes.getAttribute('is_system') === 'true';
      var existingBtn = mes.querySelector('[' + FLOOR_BTN_ATTR + ']');
      if (isUser || isSys) { if (existingBtn) { existingBtn.remove(); } continue; }
      var mid = Number(mes.getAttribute('mesid'));
      var msg = (Number.isFinite(mid) && mid >= 0 && mid < chat.length) ? chat[mid] : null;
      if (!msg || msg.is_user || msg.is_system) { if (existingBtn) { existingBtn.remove(); } continue; }
      var bar = mes.querySelector('.mes_buttons') || mes.querySelector('.ch_name');
      if (!bar) { continue; }
      var btn = existingBtn || createFloorBtnEl();
      if (!existingBtn) {
        var anchor = bar.querySelector('.extraMesButtonsHint') || bar.querySelector('.mes_edit');
        if (anchor && anchor.parentNode === bar) { bar.insertBefore(btn, anchor); }
        else { bar.appendChild(btn); }
      }
      var fk = floorKeyOf(msg, mid);
      var info = getExistingFloorInfo(mid, msg, fk);
      var busy = runtime.running && runtime.floor === mid;
      var isPast = latestAiIdx >= 0 && mid < latestAiIdx;
      if (info.count > 0) { btn.setAttribute('data-has-img', '1'); } else { btn.removeAttribute('data-has-img'); }
      if (busy) { btn.setAttribute('data-busy', '1'); } else { btn.removeAttribute('data-busy'); }
      var tip = busy
        ? ('正在为第 ' + (mid + 1) + ' 楼生成插图（点击取消）')
        : (info.count > 0
          ? ('重新生成第 ' + (mid + 1) + ' 楼插图（已有 ' + info.count + ' 组）' + (isPast ? ' · 仅画本楼' : ''))
          : ('为第 ' + (mid + 1) + ' 楼生成二次插图' + (isPast ? ' · 仅画本楼' : '')));
      btn.setAttribute('title', tip);
      btn.setAttribute('aria-label', tip);
    }
  }
  function scheduleFloorButtons() {
    if (disposed || !host || !host.document || typeof host.setTimeout !== 'function') { return; }
    if (floorBtnTimer) { return; }
    floorBtnTimer = host.setTimeout(function () {
      floorBtnTimer = null;
      syncFloorButtons();
    }, 120);
  }
  function bindFloorBtnEvents() {
    var doc = host && host.document;
    if (!doc) { return; }
    floorEvDoc = doc;
    onFloorEv = function () { scheduleFloorButtons(); };
    try { doc.addEventListener('kami:solve-changed', onFloorEv); } catch (e) { }
    try { doc.addEventListener('kami:image-slots-changed', onFloorEv); } catch (e) { }
    try {
      var chatEl = doc.getElementById('chat');
      if (chatEl && typeof host.MutationObserver === 'function') {
        chatObs = new host.MutationObserver(function () { scheduleFloorButtons(); });
        chatObs.observe(chatEl, { childList: true });
      }
    } catch (e) { }
  }
  function unbindFloorBtnEvents() {
    if (floorBtnTimer && host && typeof host.clearTimeout === 'function') {
      try { host.clearTimeout(floorBtnTimer); } catch (e) { }
    }
    floorBtnTimer = null;
    if (chatObs) { try { chatObs.disconnect(); } catch (e) { } chatObs = null; }
    if (floorEvDoc && onFloorEv) {
      try { floorEvDoc.removeEventListener('kami:solve-changed', onFloorEv); } catch (e) { }
      try { floorEvDoc.removeEventListener('kami:image-slots-changed', onFloorEv); } catch (e) { }
    }
    floorEvDoc = null;
    onFloorEv = null;
  }

  function clearAutoTimer() {
    if (autoTimer === null) { return; }
    try {
      if (host && typeof host.clearTimeout === 'function') { host.clearTimeout(autoTimer); }
      else { clearTimeout(autoTimer); }
    } catch (e) { }
    autoTimer = null;
  }
  function settlePendingConfirm(yes) {
    var ticket = pendingConfirm;
    pendingConfirm = null;
    if (ticket && typeof ticket.finish === 'function') {
      try { ticket.finish(!!yes); } catch (e) { }
    }
  }
  function makeRunSignal() {
    var signal = { cancelled: false, reject: null };
    signal.promise = new Promise(function (_, reject) { signal.reject = reject; });
    signal.promise.catch(function () { });
    signal.cancel = function () {
      if (signal.cancelled) { return; }
      signal.cancelled = true;
      try { signal.reject(new Error('任务已取消')); } catch (e) { }
    };
    return signal;
  }
  function cancel() {
    if (world) world.clear();
    cancelEpoch++;
    clearAutoTimer();
    settlePendingConfirm(false);
    if (!runtime.running) { return; }
    runSeq++;
    var signal = activeSignal;
    activeSignal = null;
    if (signal) { signal.cancel(); }
    var stopId = activeRequestId || runtime.genId;
    activeRequestId = '';
    if (stopId) { try { stopRaw(stopId); } catch (e) { } }
    runtime.running = false;
    runtime.genId = '';
    runtime.status = '已中断';
    notify();
  }

  async function runForFloor(mesIndex, trigger, opts) {
    opts = opts || {};
    if (disposed) { return { ok: false, error: '已注销' }; }
    if (!state.illustration.enabled && trigger === 'auto') {
      return { ok: false, skipped: true };
    }
    var epoch = cancelEpoch;
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, error: '当前没有聊天消息' }; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < ctx.chat.length) ? mesIndex : (ctx.chat.length - 1);
    while (idx >= 0 && (ctx.chat[idx].is_user || ctx.chat[idx].is_system)) { idx--; }
    if (idx < 0) { return { ok: false, error: '未找到可处理的 AI 回复' }; }
    var msg = ctx.chat[idx];
    var rawText = String(msg.mes || '');
    var latestAiIdx = findLatestAiIndex(ctx.chat);
    var isPastFloor = latestAiIdx >= 0 && idx < latestAiIdx;
    if (trigger === 'auto' && rawText.replace(/\s/g, '').length < state.illustration.minChars) {
      runtime.status = '回复过短，已跳过';
      notify();
      return { ok: false, skipped: true };
    }
    if (runtime.running) {
      if (trigger === 'manual') { toast('warning', '正在处理中'); }
      return { ok: false, error: '运行中' };
    }
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    var chatSize = ctx.chat.length;
    function matchesTarget() {
      if (disposed || epoch !== cancelEpoch) { return false; }
      var current = contextFn(), chat = current && current.chat, row = chat && chat[idx];
      return !!(row && (current.chatId || '') === chatId && chat.length === chatSize &&
        floorKeyOf(row, idx) === fk && String(row.mes || '') === rawText &&
        findLatestAiIndex(chat) === latestAiIdx);
    }

    var writeMode = state.illustration.writeMode;
    var useStream = state.illustration.stream;
    if (writeMode === 'solve' && solve) {
      if (!solve.ready()) { try { await solve.connect(); } catch (e) { } }
      if (!matchesTarget()) { return { ok: false, skipped: true }; }
      var preDirtyErr = getSolveDirtyError();
      if (preDirtyErr) {
        runtime.lastError = preDirtyErr;
        runtime.status = '失败：' + preDirtyErr;
        if (trigger === 'manual') { toast('error', '处理失败：' + preDirtyErr); }
        notify();
        return { ok: false, error: preDirtyErr, toasted: trigger === 'manual' };
      }
    }

    if (!matchesTarget() || runtime.running) { return { ok: false, skipped: true }; }
    if (pendingConfirm) { settlePendingConfirm(false); }
    clearAutoTimer();
    var startAt = Date.now(), seq = ++runSeq;
    var genId = 'kami-pp-' + startAt.toString(36) + '-' + seq;
    var signal = makeRunSignal();
    activeSignal = signal;
    runtime.running = true; runtime.genId = genId; runtime.floor = idx;
    runtime.status = '处理第 ' + (idx + 1) + ' 楼…'; runtime.lastError = '';
    notify();
    function checkTarget() {
      if (disposed || seq !== runSeq || epoch !== cancelEpoch || signal.cancelled) {
        var cancelledErr = new Error('任务已取消'); cancelledErr.cancelled = true; throw cancelledErr;
      }
      if (!matchesTarget() || state.illustration.writeMode !== writeMode) {
        var staleErr = new Error('楼层、候选回复或内容已改变，已丢弃过期结果'); staleErr.stale = true; throw staleErr;
      }
    }

    try {
      // 请求可能失败或被取消。先保留原楼，得到有效替换结果后再清理旧槽位。
      var replacing = trigger === 'manual' || opts.confirmedReplace;
      var oldItems = replacing && solve && solve.ready() && solve.getFloorImagetags ? solve.getFloorImagetags(fk) || [] : [];
      // 先保存上次结果。相同楼层的插图恢复成功后不再请求副模型。
      var imageKey = writeMode === 'solve' ? fk : '';
      async function recoverImage() {
        if (!solve || !solve.recoverPending || !solve.status().pendingCount) { return null; }
        checkTarget();
        var saved = await solve.recoverPending(imageKey, checkTarget);
        if (!saved) { return null; }
        checkTarget();
        return saved;
      }
      async function finishImages(items, replaceOld) {
        checkTarget();
        if (solve.settleImageSave) { await solve.settleImageSave(checkTarget); checkTarget(); }
        var stored = solve.getFloorImagetags(fk);
        if (stored.length !== items.length || stored.some(function (item, i) { return item.id !== items[i].id; })) {
          throw new Error('未读回第 ' + (idx + 1) + ' 楼的新插图，已保留旧图');
        }
        if (replaceOld && clearFloorSlots) {
          await clearFloorSlots(idx, fk, 'postproc', oldItems);
          checkTarget();
        }
        onFloorImagetags(idx, fk, stored, trigger === 'auto');
      }
      if ((imageKey || (!isPastFloor && state.illustration.maintainWardrobe)) && solve && solve.recoverPending && solve.status().pendingCount) {
        var restored = await recoverImage();
        if (restored && restored.items) {
          await finishImages(restored.items, true);
          runtime.lastAt = Date.now();
          runtime.lastMs = runtime.lastAt - startAt;
          runtime.lastSummary = restored.overwritten ? '已覆盖本楼旧插图' : '已恢复上次插图';
          runtime.status = runtime.lastSummary;
          if (trigger === 'manual') { toast('success', runtime.lastSummary); }
          return { ok: true, recovered: true, parsed: { shouldDraw: true, imagetags: restored.items } };
        }
        checkTarget();
      }
      var promptText = rawText, oldWrapBlocks = [];
      if (replacing && state.illustration.writeMode === 'rewrite' &&
          typeof parseImageWrapperBlocks === 'function' && typeof stripImageWrapperBlocks === 'function') {
        var delimiters = getImageDelims();
        oldWrapBlocks = parseImageWrapperBlocks(rawText, delimiters.openDelim, delimiters.closeDelim).blocks || [];
        promptText = stripImageWrapperBlocks(rawText, delimiters.openDelim, delimiters.closeDelim);
      }
      checkTarget();
      var selection = resolveSelection();
      var built = await Promise.race([buildPromptMessages(promptText, idx, { isPastFloor: isPastFloor }), signal.promise]);
      checkTarget();
      var ordered = built.messages.map(function (m) { return { role: m.role, content: m.content }; });
      var usePrefill = built.adapterId === 'claude' && !!state.illustration.promptConfig.claudePrefill;
      var guardRun = function () { if (disposed || seq !== runSeq || epoch !== cancelEpoch || signal.cancelled) { throw new Error('任务已取消'); } };
      var callRaw = function (req) {
        activeRequestId = req.generation_id;
        var p;
        try { p = Promise.resolve(runRaw(req, selection, guardRun, { task: 'postproc' })); }
        catch (e) { p = Promise.reject(e); }
        p.catch(function () { });
        return Promise.race([p, signal.promise]);
      };
      /* 酒馆助手省略 should_stream 时默认整段等待。流式仅用于接收，完整返回后才解析、写入。 */
      var extractRawText = function (val) {
        if (typeof val === 'string') { return val; }
        if (val && typeof val === 'object' && typeof val.content === 'string') { return val.content; }
        return String(val === undefined || val === null ? '' : val);
      };
      var makeReq = function (fallback) {
        var r = {
          ordered_prompts: ordered,
          should_silence: true,
          should_stream: useStream && fallback !== 'nonstream',
          generation_id: genId + (fallback ? '-' + fallback : '')
        };
        if (fallback !== 'plain') {
          r.tools = [{ type: 'function', function: { name: 'kami_postproc_noop', description: '占位工具，不要调用。', parameters: { type: 'object', properties: {} } } }];
          r.tool_choice = 'none';
        }
        return r;
      };
      // 仅参数拒绝和旧端点 405 可重发。普通返回正文里的数字、工具名称都不是错误。
      var resp, fallback = '';
      for (var attempt = 0; attempt < 2; attempt++) {
        checkTarget();
        var failure = null;
        resp = null;
        try { resp = await callRaw(makeReq(fallback)); }
        catch (err) { failure = err || new Error('副模型请求失败'); }
        checkTarget();
        var raw = failure ? '' : extractRawText(resp).trim();
        if (!failure && resp && (resp.error || Number(resp.status) >= 400)) { failure = resp.error || resp; }
        if (!failure && /^\{\s*"error"\s*:/.test(raw)) {
          try { failure = JSON.parse(raw).error; } catch (e) { /* 交给正文解析 */ }
        }
        if (!failure && !/^(?:\[API\s*(?:错误|Error)\]|HTTP\b|(?:Error[: ]+)?524\b|<!doctype html|<html|Failed to generate|Internal error:)/i.test(raw)) break;
        var reason = String(failure ? failure.message || failure : raw);
        var status = Number(failure?.status || failure?.response?.status || resp?.status || failure?.code);
        if (status === 524 || /\b524\b/.test(reason)) {
          throw new Error('副模型网关超时（524），没有收到完整结果。本次未写入，未自动重发，请稍后再试。');
        }
        var rejected = /(?:not supported|does not support|unsupported|not allowed|not permitted|unknown (?:field|parameter)|invalid (?:field|parameter)|unrecognized|must be false|only supports? non.stream|不支持|不允许|无法使用)/i.test(reason);
        var streamRejected = useStream && /(?:\bstream(?:ing)?\b|流式)/i.test(reason) && rejected;
        var toolRejected = status === 405 || /\b405\b|Method Not Allowed/i.test(reason) || /(?:\btools?\b|tool_choice|function calling|工具调用)/i.test(reason)
          && (rejected || /\b(?:400|405|422)\b/.test(reason) || /tool_choice/i.test(reason));
        if (attempt || (!streamRejected && !toolRejected) || status === 429 || status >= 500 || /\b(?:429|5\d\d)\b/.test(reason)) {
          throw new Error(reason.slice(0, 300));
        }
        fallback = streamRejected ? 'nonstream' : 'plain';
      }
      if (disposed || seq !== runSeq || epoch !== cancelEpoch || signal.cancelled) { return { ok: false, cancelled: true }; }
      checkTarget();

      var parsed = parsePostProcJson(extractRawText(resp), { prefillBrace: usePrefill });
      var summaryParts = [];

      if (parsed.shouldDraw === false && !parsed.imagetags.length && !(parsed.solveOps && parsed.solveOps.length) && !(parsed.characterOps && parsed.characterOps.length)) {
        runtime.lastAt = Date.now();
        runtime.lastMs = runtime.lastAt - startAt;
        runtime.lastSummary = '本楼无需插图';
        runtime.status = runtime.lastSummary;
        if (trigger === 'manual') { toast('info', '副模型判断本楼无需插图'); }
        return { ok: true, parsed: parsed };
      }

      if (state.illustration.writeMode === 'rewrite' && parsed.imagetags.length && writeMessages) {
        checkTarget();
        var delims = getImageDelims();
        var nextText = insertImagetagsIntoText(promptText, parsed.imagetags, delims.openDelim, delims.closeDelim);
        await writeMessages([{ message_id: idx, message: nextText }]);
        rawText = nextText;
        checkTarget();
        if (replacing && clearFloorSlots) { await clearFloorSlots(idx, fk, 'wrapper', oldWrapBlocks); checkTarget(); }
        summaryParts.push('写入原文 ' + parsed.imagetags.length + ' 处');
      }

      var useSolveForImg = state.illustration.writeMode === 'solve';
      var hasSolveOps = Array.isArray(parsed.solveOps) && parsed.solveOps.length > 0;
      var hasLegacyCharOps = Array.isArray(parsed.characterOps) && parsed.characterOps.length > 0;
      var useSolveForChar = !isPastFloor && state.illustration.maintainWardrobe && (hasSolveOps || hasLegacyCharOps);
      if (useSolveForImg || useSolveForChar) {
        if (solve && !solve.ready()) { await solve.connect(); }
        checkTarget();
        if (solve && solve.ready()) {
          var preVisualChars = {};
          try {
            var rawPre = solve.getVisualCharacters();
            if (rawPre && typeof rawPre === 'object') {
              preVisualChars = JSON.parse(JSON.stringify(rawPre));
            }
          } catch (ePre) { preVisualChars = {}; }
          if (useSolveForChar) {
            if (hasSolveOps && typeof sanitizeIllustrationSolveOps === 'function') {
              var cleaned = sanitizeIllustrationSolveOps(parsed.solveOps, {
                existingNarrative: solve.getNarrativeCharacters(),
                existingVisual: preVisualChars,
                existingOutfits: typeof solve.getVisualOutfits === 'function' ? (solve.getVisualOutfits() || {}) : {}
              });
              if (cleaned.ops.length) {
                /* 非 $group 顶层提交，单条算子校验失败不影响其余算子与 imagetags */
                checkTarget();
                await solve.submitOps(cleaned.ops);
                checkTarget();
                summaryParts.push('视觉算子 ' + cleaned.ops.length + ' 条');
              }
              if (cleaned.warnings.length) { summaryParts.push('拦 ' + cleaned.warnings.length); }
            }
            if (hasLegacyCharOps) {
              var legacyOps = buildSolveOpsFromPostProc({
                characterOps: parsed.characterOps,
                includeImagetags: false,
                includeCharacters: true,
                existingNarrative: solve.getNarrativeCharacters(),
                existingVisual: solve.getVisualCharacters()
              });
              if (legacyOps.length) {
                checkTarget();
                await solve.submitOps(legacyOps);
                checkTarget();
                summaryParts.push('更新角色 ' + parsed.characterOps.length + ' 位');
              }
            }
          }
          if (useSolveForImg && Array.isArray(parsed.imagetags) && parsed.imagetags.length) {
            if (typeof freezeImagetagOutfits === 'function') {
              var postVisualChars = solve.getVisualCharacters() || {};
              var mergedOutfits = {};
              var imgCtxForOutfits = getImageContext ? getImageContext() : null;
              var gOutfits = (imgCtxForOutfits && Array.isArray(imgCtxForOutfits.outfitTemplates)) ? imgCtxForOutfits.outfitTemplates : [];
              for (var goi = 0; goi < gOutfits.length; goi++) {
                if (gOutfits[goi] && gOutfits[goi].id) { mergedOutfits[gOutfits[goi].id] = gOutfits[goi]; }
              }
              if (typeof solve.getVisualOutfits === 'function') {
                var cOutfits = solve.getVisualOutfits() || {};
                var cKeys = Object.keys(cOutfits);
                for (var coi = 0; coi < cKeys.length; coi++) { mergedOutfits[cKeys[coi]] = cOutfits[cKeys[coi]]; }
              }
              parsed.imagetags = freezeImagetagOutfits(parsed.imagetags, {
                preVisualChars: preVisualChars,
                postVisualChars: postVisualChars,
                visualOutfits: mergedOutfits
              });
            }
            /* 为每次运行生成的插图条目分配全局唯一 ID，从根本上避免旧 slotKey 撞车复用旧图 */
            var runTag = startAt.toString(36) + '_' + seq + '_' + Math.random().toString(36).slice(2, 6);
            for (var ik = 0; ik < parsed.imagetags.length; ik++) {
              if (parsed.imagetags[ik] && typeof parsed.imagetags[ik] === 'object') {
                parsed.imagetags[ik].id = 'img' + (ik + 1) + '_' + runTag;
              }
            }
            var imgOps = buildSolveOpsFromPostProc({
              floorKey: fk,
              imagetags: parsed.imagetags,
              includeImagetags: true,
              includeCharacters: false
            });
            if (imgOps.length) {
              checkTarget();
              var recovered = null;
              try {
                await solve.submitOps(imgOps);
              } catch (saveError) {
                recovered = await recoverImage();
                if (!recovered || !recovered.items) { throw saveError; }
              }
              await finishImages(parsed.imagetags, replacing || !!recovered);
              summaryParts.push(recovered && recovered.overwritten ? '已覆盖本楼旧插图' : '挂接 ' + parsed.imagetags.length + ' 组');
            }
          }
        } else if (useSolveForImg && parsed.imagetags.length) {
          var postDirtyErr = getSolveDirtyError();
          if (postDirtyErr) { throw new Error(postDirtyErr); }
          if (writeMessages) {
            checkTarget();
            var d2 = getImageDelims();
            var fallbackText = insertImagetagsIntoText(rawText, parsed.imagetags, d2.openDelim, d2.closeDelim);
            await writeMessages([{ message_id: idx, message: fallbackText }]);
            rawText = fallbackText;
            checkTarget();
            summaryParts.push('回退原文 ' + parsed.imagetags.length + ' 处');
          }
        }
      }

      runtime.lastAt = Date.now();
      runtime.lastMs = runtime.lastAt - startAt;
      runtime.lastSummary = summaryParts.length ? summaryParts.join(' · ') : '无需更新';
      runtime.status = runtime.lastSummary;
      if (trigger === 'manual') { toast('success', '已完成：' + runtime.lastSummary); }
      return { ok: true, parsed: parsed };
    } catch (err) {
      if (disposed || seq !== runSeq || epoch !== cancelEpoch || signal.cancelled || (err && (err.cancelled || err.stale))) {
        return { ok: false, cancelled: true };
      }
      if (!matchesTarget()) {
        runtime.status = '已丢弃：楼层或内容已变化';
        return { ok: false, cancelled: true };
      }
      var msgText = err && err.message ? err.message : String(err);
      runtime.lastError = msgText;
      runtime.status = '失败：' + msgText;
      if (trigger === 'manual') { toast('error', '处理失败：' + msgText); }
      return { ok: false, error: msgText, toasted: trigger === 'manual' };
    } finally {
      if (seq === runSeq) {
        if (activeSignal === signal) { activeSignal = null; }
        activeRequestId = '';
        runtime.running = false; runtime.genId = ''; notify();
      }
    }
  }

  function configure(patch) {
    if (!patch || typeof patch !== 'object') { return; }
    if (patch.illustration && typeof patch.illustration === 'object') {
      var il = patch.illustration;
      if (typeof il.enabled === 'boolean') { state.illustration.enabled = il.enabled; }
      if (typeof il.stream === 'boolean') { state.illustration.stream = il.stream; }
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
      if (typeof il.allowModelSize === 'boolean') {
        state.illustration.allowModelSize = il.allowModelSize;
        if (getImageContext && typeof getImageContext().setAllowModelSize === 'function') {
          getImageContext().setAllowModelSize(il.allowModelSize);
        }
      }
      if (il.writeMode === 'solve' || il.writeMode === 'rewrite') { state.illustration.writeMode = il.writeMode; }
      if (typeof il.maintainWardrobe === 'boolean') { state.illustration.maintainWardrobe = il.maintainWardrobe; }
      if (typeof il.injectNarrativeToMain === 'boolean') { state.illustration.injectNarrativeToMain = il.injectNarrativeToMain; }
      if (il.promptConfig && typeof il.promptConfig === 'object') {
        var nextPc = normPromptConfig(Object.assign({}, state.illustration.promptConfig, il.promptConfig));
        if (typeof il.promptConfig.worldBook === 'string') {
          var key = referenceKey(contextFn());
          if (key && il.promptConfig.worldBook) nextPc.worldBooksByChat[key] = il.promptConfig.worldBook;
          else delete nextPc.worldBooksByChat[key];
        }
        if (!nextPc.includeWorldRef) clearBookCache();
        if (Object.prototype.hasOwnProperty.call(il.promptConfig, 'wardrobePrompt')) {
          var wpTrim = String(nextPc.wardrobePrompt || '').trim();
          if (!wpTrim || wpTrim === DEFAULT_WARDROBE_PROMPT.trim()) {
            nextPc.wardrobePrompt = '';
            state.illustration.wardrobeCustom = false;
          } else {
            state.illustration.wardrobeCustom = true;
          }
        }
        state.illustration.promptConfig = nextPc;
      }
    }
    save(); notify();
  }

  function syncAllowModelSize(val) {
    var next = !!val;
    if (state.illustration.allowModelSize === next) { return; }
    state.illustration.allowModelSize = next;
    save(); notify();
  }

  function resetPromptConfig() {
    clearBookCache();
    state.illustration.promptConfig = normPromptConfig(null);
    state.illustration.prompts.task = DEFAULT_POSTPROC_TASK;
    state.illustration.taskCustom = false;
    state.illustration.wardrobeCustom = false;
    state.illustration.defaultPromptRev = PROMPT_REV;
    for (var i = 0; i < state.illustration.promptTpls.length; i++) {
      if (state.illustration.promptTpls[i] && state.illustration.promptTpls[i].name === state.illustration.promptTplCurrent) {
        state.illustration.promptTpls[i].task = DEFAULT_POSTPROC_TASK;
      }
    }
    save(); notify();
  }

  function previewPrompt(mesIndex) {
    var ctx = contextFn();
    var chat = (ctx && Array.isArray(ctx.chat)) ? ctx.chat : [];
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < chat.length) ? mesIndex : (chat.length - 1);
    while (idx >= 0 && chat[idx] && (chat[idx].is_user || chat[idx].is_system)) { idx--; }
    var sampleText = idx >= 0 && chat[idx] ? String(chat[idx].mes || '') : '（当前尚无 AI 回复，以下为占位预览）';
    return buildPromptMessages(sampleText, idx);
  }

  function setIllustrationLink(on) {
    state.illustration.enabled = !!on;
    save(); notify();
  }

  var ingestedCharSigs = new Set();

  async function ingestMainCharSetting(mesIndex) {
    if (world && !world.flags().archive) { return {ok:true,skipped:true}; }
    if (disposed || typeof extractCharSettingBlock !== 'function' || typeof sanitizeMainNarrativeSolveOps !== 'function') {
      return { ok: false, skipped: true };
    }
    var epoch = cancelEpoch;
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, skipped: true }; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < ctx.chat.length) ? mesIndex : (ctx.chat.length - 1);
    while (idx >= 0 && ctx.chat[idx] && (ctx.chat[idx].is_user || ctx.chat[idx].is_system)) { idx--; }
    if (idx < 0 || !ctx.chat[idx]) { return { ok: false, skipped: true }; }
    var msg = ctx.chat[idx];
    var rawText = String(msg.mes || '');
    var block = extractCharSettingBlock(rawText);
    if (!block) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    var latestAiIdx = findLatestAiIndex(ctx.chat);
    var chatSize = ctx.chat.length;
    var sig = JSON.stringify([chatId, fk, block]);
    function stillCurrent() {
      if (disposed || epoch !== cancelEpoch) { return false; }
      var current = contextFn();
      if (!current || (current.chatId || '') !== chatId || !Array.isArray(current.chat)) { return false; }
      if (current.chat.length !== chatSize || findLatestAiIndex(current.chat) !== latestAiIdx) { return false; }
      var now = current.chat[idx];
      if (!now || floorKeyOf(now, idx) !== fk) { return false; }
      var text = String(now.mes || '');
      return text === rawText && extractCharSettingBlock(text) === block;
    }
    if (ingestedCharSigs.has(sig)) { return { ok: true, dedup: true }; }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready()) { return { ok: false, offline: true }; }
    if (!stillCurrent()) { return { ok: false, skipped: true }; }
    if (ingestedCharSigs.has(sig)) { return { ok: true, dedup: true }; }
    var existingNarr = solve.getNarrativeCharacters ? solve.getNarrativeCharacters() : {};
    var existingVis = solve.getVisualCharacters ? solve.getVisualCharacters() : {};
    var ws = typeof worldSettings === 'function'
      ? worldSettings(state.world)
      : Object.assign({ allowHeroModelWrite: false, intimacyInject: 'auto', recentActiveWindow: 10 }, state.world || {});
    var cleaned = sanitizeMainNarrativeSolveOps(block, { existingNarrative: existingNarr, existingVisual: existingVis });
    if (world && cleaned.ok) {
      cleaned.ops = world.protectHero(cleaned.ops, existingNarr, { allowHeroModelWrite: !!ws.allowHeroModelWrite });
    }
    if (!cleaned.ok || !cleaned.ops.length) {
      if (cleaned.ok || cleaned.legacy) { ingestedCharSigs.add(sig); }
      return { ok: cleaned.ok, legacy: !!cleaned.legacy, opsCount: 0, warnings: cleaned.warnings };
    }
    /* 在同一次 <char_setting> 提交中顺手更新 _sys.{createdFloor,lastSeenFloor,updatedFloor}（零额外 SOLVE commit） */
    if (Array.isArray(cleaned.touchedIds) && cleaned.touchedIds.length) {
      var sysSet = {};
      var floorNum = Math.max(0, Math.floor(idx));
      for (var si = 0; si < cleaned.touchedIds.length; si++) {
        var tid = cleaned.touchedIds[si];
        var prev = existingNarr[tid] || {};
        var prevSys = (prev._sys && typeof prev._sys === 'object') ? prev._sys : {};
        var isRemoved = cleaned.ops.some(function (op) {
          return Array.isArray(op.$unset) && op.$unset.indexOf('narrative.characters.' + tid) >= 0;
        });
        if (isRemoved) { continue; }
        var nextPresent = prev.present === true;
        for (var oi = 0; oi < cleaned.ops.length; oi++) {
          var sop = cleaned.ops[oi].$set;
          if (!sop) { continue; }
          if (sop['narrative.characters.' + tid] && typeof sop['narrative.characters.' + tid].present === 'boolean') {
            nextPresent = sop['narrative.characters.' + tid].present;
          } else if (typeof sop['narrative.characters.' + tid + '.present'] === 'boolean') {
            nextPresent = sop['narrative.characters.' + tid + '.present'];
          }
        }
        var created = Number.isFinite(Number(prevSys.createdFloor)) && Number(prevSys.createdFloor) > 0
          ? Math.floor(Number(prevSys.createdFloor))
          : floorNum;
        var lastSeen = nextPresent
          ? floorNum
          : (Number.isFinite(Number(prevSys.lastSeenFloor)) ? Math.floor(Number(prevSys.lastSeenFloor)) : 0);
        sysSet['narrative.characters.' + tid + '._sys'] = {
          createdFloor: created,
          lastSeenFloor: lastSeen,
          updatedFloor: floorNum
        };
      }
      if (Object.keys(sysSet).length) {
        cleaned.ops.push({ $set: sysSet });
      }
    }
    if (!stillCurrent()) { return { ok: false, skipped: true }; }
    if (ingestedCharSigs.has(sig)) { return { ok: true, dedup: true }; }
    ingestedCharSigs.add(sig);
    try {
      await solve.submitOps(cleaned.ops);
      if (!stillCurrent()) { return { ok: false, skipped: true }; }
    } catch (err) {
      ingestedCharSigs.delete(sig);
      if (!stillCurrent()) { return { ok: false, skipped: true }; }
      return { ok: false, error: (err && err.message) || String(err) };
    }
    try { onNarrativeUpdated(cleaned.touchedIds); } catch (e) { }
    notify();
    return { ok: true, opsCount: cleaned.ops.length, touchedIds: cleaned.touchedIds, warnings: cleaned.warnings };
  }

  function buildNarrativeFormatOpts() {
    var ws = typeof worldSettings === 'function'
      ? worldSettings(state.world)
      : Object.assign({ allowHeroModelWrite: false, intimacyInject: 'auto', recentActiveWindow: 10 }, state.world || {});
    var ctx = contextFn();
    var curFloor = (ctx && Array.isArray(ctx.chat)) ? ctx.chat.length : 0;
    var activeLinks = [];
    if (solve && typeof solve.getNarrativeThreads === 'function') {
      var threads = solve.getNarrativeThreads() || {};
      Object.keys(threads).forEach(function (tk) {
        var t = threads[tk];
        if (t && (!t.status || t.status === 'active') && Array.isArray(t.links)) {
          t.links.forEach(function (id) { if (id) { activeLinks.push(id); } });
        }
      });
    }
    var nsfwOn = !!(presetSync && typeof presetSync.isNsfwEnabled === 'function' && presetSync.isNsfwEnabled());
    var includeIntimacy = ws.intimacyInject === 'always' ? true : ws.intimacyInject === 'off' ? false : nsfwOn;
    var dispatchedIds = [];
    var wsData = (solve && typeof solve.getWorldState === 'function') ? solve.getWorldState() : {};
    if (wsData && wsData.worldMemory && wsData.worldMemory.last && Array.isArray(wsData.worldMemory.last.ids)) {
      dispatchedIds = wsData.worldMemory.last.ids;
    }
    return {
      currentFloor: curFloor,
      recentWindow: ws.recentActiveWindow,
      activeThreadLinks: activeLinks,
      dispatchedIds: dispatchedIds,
      includeIntimacy: includeIntimacy
    };
  }

  function getNarrativeInjection() {
    if (!solve || !solve.ready()) { return ''; }
    var archiveOn = presetSync && typeof presetSync.isCharArchiveEnabled === 'function'
      ? !!presetSync.isCharArchiveEnabled()
      : true;
    if (!archiveOn && !state.illustration.injectNarrativeToMain) { return ''; }
    return solve.formatNarrativeContext(buildNarrativeFormatOpts());
  }

  function shouldStripHistoryCharSetting() {
    return !!getNarrativeInjection();
  }

  var ingestedThreadSigs = new Set();

  async function ingestMainWorldThreads(mesIndex) {
    if (world && !world.flags().world) { return {ok:true,skipped:true}; }
    if (disposed || typeof extractWorldThreadsBlocks !== 'function' || typeof sanitizeMainWorldThreadBlocks !== 'function') {
      return { ok: false, skipped: true };
    }
    var epoch = cancelEpoch;
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, skipped: true }; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < ctx.chat.length) ? mesIndex : (ctx.chat.length - 1);
    while (idx >= 0 && ctx.chat[idx] && (ctx.chat[idx].is_user || ctx.chat[idx].is_system)) { idx--; }
    if (idx < 0 || !ctx.chat[idx]) { return { ok: false, skipped: true }; }
    var msg = ctx.chat[idx];
    var rawText = String(msg.mes || '');
    var blocks = extractWorldThreadsBlocks(rawText);
    if (!blocks.length && (!world || !/<\/offstage>/i.test(rawText))) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    var sig = JSON.stringify([chatId, fk, blocks]);
    if (ingestedThreadSigs.has(sig)) { return { ok: true, dedup: true }; }
    function stillCurrent() {
      if (disposed || epoch !== cancelEpoch) { return false; }
      var current = contextFn();
      if (!current || (current.chatId || '') !== chatId || !Array.isArray(current.chat)) { return false; }
      var last = current.chat.length - 1;
      while (last >= 0 && current.chat[last] && (current.chat[last].is_user || current.chat[last].is_system)) { last--; }
      var now = current.chat[idx];
      return last === idx && now && floorKeyOf(now, idx) === fk
        && String(now.mes || '') === rawText
        && JSON.stringify([chatId, fk, extractWorldThreadsBlocks(now.mes || '')]) === sig;
    }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready()) { return { ok: false, offline: true }; }
    if (!stillCurrent()) { return { ok: false, skipped: true }; }
    if (ingestedThreadSigs.has(sig)) { return { ok: true, dedup: true }; }
    var existingThreads = solve.getNarrativeThreads();
    var prepared = world && world.prepare(ctx,idx,fk,blocks);
    var usable = prepared ? prepared.blocks : blocks;
    var cleaned = usable.length ? sanitizeMainWorldThreadBlocks(usable, { existingThreads: existingThreads, parseOperations: solve.parseOperations })
      : {ok:true,ops:[],warnings:[],touchedIds:[],expected:{}};
    if (prepared && cleaned.ok) {
      var finalThreads = Object.assign({},existingThreads,cleaned.expected);
      var activeCount = function (all) { return Object.values(all).filter(function (t) {return t && (!t.status || t.status==='active');}).length; };
      if (activeCount(finalThreads)>Math.max(prepared.cap,activeCount(existingThreads))) {
        cleaned.ops=[]; cleaned.touchedIds=[]; cleaned.warnings.push('超出环境事件上限，已保留原事件');
      }
      if (prepared.change) cleaned.ops.push(prepared.change);
    }
    if (!cleaned.ok || !cleaned.ops.length) {
      return { ok: cleaned.ok, opsCount: 0, warnings: cleaned.warnings };
    }
    ingestedThreadSigs.add(sig);
    try {
      await solve.submitOps(cleaned.ops);
      if (!stillCurrent()) { return { ok: false, skipped: true }; }
      /* submit 完成也可能有单条操作被拒绝。按最终值核对，不能只看调用有没有抛错。 */
      if (prepared && prepared.change) {
        var updated = solve.getWorldState();
        var wantState = prepared.change.$set;
        if (!updated.worldMemory || updated.worldMemory.key !== wantState['narrative.worldMemory'].key ||
            (wantState['narrative.boredom'] !== undefined && updated.boredom !== wantState['narrative.boredom'])) {
          return {ok:false,error:'世界推演的计分或记录未保存',warnings:cleaned.warnings};
        }
      }
      if (prepared) prepared.done();
      var actual = solve.getNarrativeThreads();
      var missed = cleaned.touchedIds.filter(function (id) {
        var want = cleaned.expected[id], got = actual[id];
        if (!want) { return Object.prototype.hasOwnProperty.call(actual, id); }
        return !got || Object.keys(want).some(function (key) {
          return JSON.stringify(got[key]) !== JSON.stringify(want[key]);
        });
      });
      if (missed.length) {
        /* 部分成功时保留去重标记，避免已成功的 $inc 再加一次。 */
        if (missed.length === cleaned.touchedIds.length && JSON.stringify(actual) === JSON.stringify(existingThreads)) {
          ingestedThreadSigs.delete(sig);
        }
        return { ok: false, error: '暗线写入后未对齐：' + missed.join('、'), warnings: cleaned.warnings };
      }
    } catch (err) {
      ingestedThreadSigs.delete(sig);
      if (!stillCurrent()) { return { ok: false, skipped: true }; }
      return { ok: false, error: (err && err.message) || String(err) };
    }
    notify();
    return { ok: true, opsCount: cleaned.ops.length, touchedIds: cleaned.touchedIds, warnings: cleaned.warnings };
  }

  function getThreadsInjection() {
    if (!solve || !solve.ready() || typeof solve.formatThreadsContext !== 'function') { return ''; }
    var enabled = presetSync && typeof presetSync.isWorldThreadsEnabled === 'function'
      ? !!presetSync.isWorldThreadsEnabled()
      : true;
    if (!enabled || (world && !worldSettings(state.world).events)) { return ''; }
    return solve.formatThreadsContext();
  }

  var threadsApiCache = null;
  function threadsApi() {
    if (threadsApiCache) { return threadsApiCache; }
    threadsApiCache = {
      enabled: function () {
        return presetSync && typeof presetSync.isWorldThreadsEnabled === 'function'
          ? !!presetSync.isWorldThreadsEnabled()
          : true;
      },
      solveStatus: function () {
        return solve
          ? solve.status()
          : { phase: 'offline', ready: false, dirty: false, mode: 'none', version: '', error: 'SOLVE 未挂载', characterCount: 0 };
      },
      list: function () {
        if (!solve || !solve.ready() || typeof solve.getNarrativeThreads !== 'function') { return []; }
        var raw = solve.getNarrativeThreads() || {};
        var keys = Object.keys(raw);
        var out = [];
        for (var i = 0; i < keys.length; i++) {
          var id = keys[i];
          var t = raw[id];
          if (!t || typeof t !== 'object') { continue; }
          var maxRaw = Number(t.maxSteps);
          var maxSteps = Number.isFinite(maxRaw) ? Math.max(2, Math.min(8, Math.round(maxRaw))) : 4;
          var progRaw = Number(t.progress);
          var progress = Number.isFinite(progRaw) ? Math.max(0, Math.min(maxSteps, Math.round(progRaw))) : 0;
          var st = t.status === 'dormant' || t.status === 'resolved' ? t.status : 'active';
          var vis = t.visibility === 'known' ? 'known' : 'hidden';
          out.push({
            id: id,
            title: String(t.title || id),
            actor: String(t.actor || ''),
            status: st,
            progress: progress,
            maxSteps: maxSteps,
            stage: String(t.stage || ''),
            trigger: String(t.trigger || ''),
            scope: t.scope || '秘密',
            links: Array.isArray(t.links) ? t.links.slice() : [],
            visibility: vis
          });
        }
        var rank = { active: 0, dormant: 1, resolved: 2 };
        out.sort(function (a, b) {
          if (a.status !== b.status) { return rank[a.status] - rank[b.status]; }
          return (b.progress / b.maxSteps) - (a.progress / a.maxSteps);
        });
        return out;
      },
      upsert: function (id, data) {
        if (!solve || !solve.ready() || typeof solve.upsertThread !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.upsertThread(id, data).then(function (r) { notifyThreads(); return r; });
      },
      step: function (id, delta) {
        if (!solve || !solve.ready() || typeof solve.stepThread !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.stepThread(id, delta).then(function (r) { notifyThreads(); return r; });
      },
      remove: function (id) {
        if (!solve || !solve.ready() || typeof solve.removeThread !== 'function') {
          return Promise.reject(new Error('当前聊天 SOLVE 变量尚未就绪'));
        }
        return solve.removeThread(id).then(function (r) { notifyThreads(); return r; });
      },
      subscribe: function (fn) {
        if (typeof fn !== 'function') { return function () { }; }
        threadSubs.push(fn);
        return function () {
          threadSubs = threadSubs.filter(function (x) { return x !== fn; });
        };
      }
    };
    if (world) Object.assign(threadsApiCache,world.methods,{art:env.archiveArt || null,openImage:env.openImage,openWorld:env.openWorld,flags:world.flags});
    return threadsApiCache;
  }

  function shouldDeferByGuard() {
    try {
      return !!(host && host.KamiGuard && typeof host.KamiGuard.shouldDeferPostProc === 'function' && host.KamiGuard.shouldDeferPostProc());
    } catch (e) { return false; }
  }
  function onGenerationEnded() {
    if (disposed || !state.illustration.enabled || !state.illustration.autoRun) { return; }
    if (shouldDeferByGuard()) { return; }
    var epoch = cancelEpoch;
    var ctx = contextFn(), index = ctx && ctx.chat ? findLatestAiIndex(ctx.chat) : -1;
    if (index < 0) { return; }
    var chatId = ctx.chatId || '', target = ctx.chat[index], key = floorKeyOf(target, index);
    var text = String(target.mes || ''), chatSize = ctx.chat.length;
    function runIfCurrent() {
      autoTimer = null;
      if (disposed || epoch !== cancelEpoch || !state.illustration.enabled || !state.illustration.autoRun || runtime.running || pendingConfirm) { return; }
      if (shouldDeferByGuard()) { return; }
      var current = contextFn(), row = current && current.chat && current.chat[index];
      if (!row || (current.chatId || '') !== chatId || current.chat.length !== chatSize ||
          findLatestAiIndex(current.chat) !== index || floorKeyOf(row, index) !== key || String(row.mes || '') !== text) { return; }
      runForFloor(index, 'auto');
    }
    clearAutoTimer();
    var schedule = host && typeof host.setTimeout === 'function' ? host.setTimeout.bind(host) : setTimeout;
    autoTimer = schedule(runIfCurrent, 350);
  }

  var bridgeCache = null, postprocRev = 0, postprocSnapRev = -1, postprocSnap = null, postprocImgKey = null;
  function sameImgKey(a, b) {
    if (a === b) { return true; }
    if (!a || !b || a.length !== b.length) { return false; }
    for (var i = 0; i < a.length; i++) { if (a[i] !== b[i]) { return false; } }
    return true;
  }
  function bridge() {
    if (bridgeCache) { return bridgeCache; }
    bridgeCache = {
      get: function () {
        var sv = solve ? solve.status() : { phase: 'offline', ready: false, characterCount: 0, mode: 'none', version: '', error: 'SOLVE 桥未挂载' };
        var range = effectiveCountRange();
        var imgCtx = getImageContext ? getImageContext() : null;
        var imgKey = imgCtx ? [imgCtx.allowModelSize, imgCtx.openDelim, imgCtx.closeDelim, imgCtx.charTemplates, imgCtx.outfitTemplates, imgCtx.charFolders, imgCtx.outfitFolders] : null;
        /* 生图文件夹 / 服装模板变化也会影响二次处理的参考范围：把它们的引用并入快照指纹 */
        if (postprocSnap && postprocSnapRev === postprocRev && sameImgKey(postprocImgKey, imgKey)) { return postprocSnap; }
        var activeModelName = getActiveModelName();
        var detectedAdapter = typeof detectPostProcModelAdapter === 'function' ? detectPostProcModelAdapter(activeModelName) : 'none';
        postprocSnap = {
          illustration: {
            enabled: state.illustration.enabled,
            autoRun: state.illustration.autoRun,
            stream: state.illustration.stream,
            minChars: state.illustration.minChars,
            minCount: range.min,
            maxCount: range.max,
            presetLinked: range.linked,
            allowModelSize: state.illustration.allowModelSize,
            writeMode: state.illustration.writeMode,
            maintainWardrobe: state.illustration.maintainWardrobe,
            injectNarrativeToMain: state.illustration.injectNarrativeToMain,
            promptConfig: Object.assign({}, normPromptConfig(state.illustration.promptConfig), {
              worldBooksByChat: undefined, worldBook: selectedBook(contextFn(), state.illustration.promptConfig)
            }),
            availableWorldBooks: referenceKey(contextFn()) ? worldBookNames(contextFn()) : [],
            defaultWardrobePrompt: DEFAULT_WARDROBE_PROMPT,
            activeModelName: activeModelName,
            detectedAdapter: detectedAdapter,
            availableGlobalCharFolders: imgCtx ? collectFolderNames(imgCtx.charFolders, imgCtx.charTemplates) : [],
            availableGlobalOutfitFolders: imgCtx ? collectFolderNames(imgCtx.outfitFolders, imgCtx.outfitTemplates) : []
          },
          runtime: Object.assign({}, runtime),
          solve: sv
        };
        postprocSnapRev = postprocRev;
        postprocImgKey = imgKey;
        return postprocSnap;
      },
      llm: illustrationLlmBridge(),
      illustrationLlm: illustrationLlmBridge(),
      configure: configure,
      previewPrompt: previewPrompt,
      resetPromptConfig: resetPromptConfig,
      setIllustrationLink: setIllustrationLink,
      isPresetText2ImgOn: function () { return presetSync ? !!presetSync.isText2ImgEnabled() : false; },
      disablePresetText2Img: function () { return presetSync ? presetSync.disableText2Img() : { ok: false, msg: '预设设置未就绪' }; },
      runLatest: function () { return triggerFloorManual(-1); },
      runFloor: function (idx) { return triggerFloorManual(idx); },
      cancel: cancel
    };
    return bridgeCache;
  }

  syncHubButton();
  bindFloorBtnEvents();
  bindReferenceEvents();
  scheduleFloorButtons();

  return {
    getState: function () { return state; },
    setScope: setScope,
    syncAllowModelSize: syncAllowModelSize,
    isIllustrationLinked: function () { return !!state.illustration.enabled; },
    setIllustrationLink: setIllustrationLink,
    getNarrativeInjection: getNarrativeInjection,
    getThreadsInjection: getThreadsInjection,
    shouldStripHistoryCharSetting: shouldStripHistoryCharSetting,
    ingestMainCharSetting: ingestMainCharSetting,
    ingestMainWorldThreads: ingestMainWorldThreads,
    threadsApi: threadsApi,
    worldDispatch: world && world.dispatch,
    getWeatherFrequency: function () { return worldSettings(state.world).weatherFrequency; },
    notifyThreads: notifyThreads,
    onGenerationEnded: onGenerationEnded,
    runForFloor: runForFloor,
    triggerFloorManual: triggerFloorManual,
    refreshFloorButtons: scheduleFloorButtons,
    cancel: cancel,
    pingHub: syncHubButton,
    bridge: bridge,
    shutdown: function () {
      disposed = true;
      bookListeners.splice(0).forEach(function (off) { try { off(); } catch (e) {} });
      if (unsubSolveForThreads) { try { unsubSolveForThreads(); } catch (e) { } unsubSolveForThreads = null; }
      threadSubs = [];
      closeConfirmDialog();
      unbindFloorBtnEvents();
      removeFloorButtons();
      removeFloorBtnStyle();
      unregisterHubButton();
      if (ppStore) { try { ppStore.dispose(); } catch (e) { } }
      cancel();
      invalidateModels('');
    }
  };
}
