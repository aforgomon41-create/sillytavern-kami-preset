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

  var PROMPT_REV = typeof POSTPROC_DEFAULT_PROMPT_REV === 'number' ? POSTPROC_DEFAULT_PROMPT_REV : 9;
  var DEFAULT_WARDROBE_PROMPT = typeof DEFAULT_POSTPROC_WARDROBE_PROMPT === 'string' ? DEFAULT_POSTPROC_WARDROBE_PROMPT : '';
  function cloneEntries(list) {
    return (Array.isArray(list) ? list : []).map(function (e) { return Object.assign({}, e); });
  }
  function defaultEntriesList() {
    return typeof buildDefaultPostProcPromptEntries === 'function' ? buildDefaultPostProcPromptEntries() : [];
  }
  function normEntriesSafe(list) {
    return typeof normPostProcPromptEntries === 'function' ? normPostProcPromptEntries(list) : defaultEntriesList();
  }
  function extractAdapterSnap(pc) {
    pc = pc || {};
    return {
      modelAdapter: ['auto', 'gemini', 'ds_glm', 'claude', 'none'].indexOf(pc.modelAdapter) >= 0 ? pc.modelAdapter : 'auto',
      geminiBlockCot: typeof pc.geminiBlockCot === 'boolean' ? pc.geminiBlockCot : true,
      claudePrefill: typeof pc.claudePrefill === 'boolean' ? pc.claudePrefill : false,
      customAdapterHead: typeof pc.customAdapterHead === 'string' ? pc.customAdapterHead : '',
      customAdapterTail: typeof pc.customAdapterTail === 'string' ? pc.customAdapterTail : ''
    };
  }
  function buildDefaultsMap() {
    var out = {};
    if (typeof getPostProcBuiltinPromptText !== 'function') { return out; }
    var activeMods = getActivePostProcModules();
    var hasMap = activeMods.indexOf('map') >= 0;
    var hasWorld = activeMods.indexOf('world') >= 0;
    var hasIllust = activeMods.indexOf('illustration') >= 0;
    var maintainWardrobe = hasIllust && !!state.illustration.maintainWardrobe;
    var charSlices = (host && host.KamiVars && typeof host.KamiVars.getSlices === 'function') ? host.KamiVars.getSlices() : { rp: false, assets: false, nsfw: false };
    var opts = { charSlices: charSlices, hasMap: hasMap, hasWorld: hasWorld, maintainWardrobe: maintainWardrobe };
    var defs = defaultEntriesList();
    for (var i = 0; i < defs.length; i++) {
      out[defs[i].id] = getPostProcBuiltinPromptText(defs[i].id, opts);
    }
    return out;
  }
  function collectLivePresetPrompts() {
    var list = [], byId = Object.create(null);
    try {
      var ctx = contextFn();
      var s = (ctx && ctx.chatCompletionSettings) || (host && host.oai_settings);
      var arr = s && Array.isArray(s.prompts) ? s.prompts : [];
      for (var i = 0; i < arr.length; i++) {
        var p = arr[i];
        if (!p || p.marker === true) { continue; }
        var id = String(p.identifier || '').trim();
        var content = typeof p.content === 'string' ? p.content : '';
        if (!id || !content.trim()) { continue; }
        var rec = { id: id, name: String(p.name || id), content: content };
        list.push(rec);
        byId[id] = rec;
      }
    } catch (e) { }
    return { list: list, byId: byId };
  }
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
      historyPerFloorChars: 3000, historyTotalChars: 18000, includeCardRef: true, includePrevFloor: true,
      includeGlobalChars: true, includeGlobalOutfits: true, globalCharFolders: [], globalOutfitFolders: []
    });
    if (!raw || typeof raw !== 'object') { return base; }
    if (['auto', 'gemini', 'ds_glm', 'claude', 'none'].indexOf(raw.modelAdapter) >= 0) { base.modelAdapter = raw.modelAdapter; }
    var boolKeys = ['geminiBlockCot', 'claudePrefill', 'historyEnabled', 'historyIncludeAi', 'historyIncludeUser', 'includeCardRef', 'includePrevFloor', 'includeGlobalChars', 'includeGlobalOutfits'];
    for (var i = 0; i < boolKeys.length; i++) {
      if (typeof raw[boolKeys[i]] === 'boolean') { base[boolKeys[i]] = raw[boolKeys[i]]; }
    }
    if (typeof raw.customAdapterHead === 'string') { base.customAdapterHead = raw.customAdapterHead; }
    if (typeof raw.customAdapterTail === 'string') { base.customAdapterTail = raw.customAdapterTail; }
    if (typeof raw.wardrobePrompt === 'string') { base.wardrobePrompt = raw.wardrobePrompt; }
    if (typeof raw.historyCount === 'number' && Number.isFinite(raw.historyCount)) { base.historyCount = Math.max(0, Math.min(20, Math.floor(raw.historyCount))); }
    if (raw.historyTrimMode === 'smart' || raw.historyTrimMode === 'full') { base.historyTrimMode = raw.historyTrimMode; }
    if (typeof raw.historyPerFloorChars === 'number' && Number.isFinite(raw.historyPerFloorChars)) { base.historyPerFloorChars = Math.max(150, Math.min(20000, Math.floor(raw.historyPerFloorChars))); }
    if (typeof raw.historyTotalChars === 'number' && Number.isFinite(raw.historyTotalChars)) { base.historyTotalChars = Math.max(300, Math.min(100000, Math.floor(raw.historyTotalChars))); }
    if (Array.isArray(raw.globalCharFolders)) { base.globalCharFolders = raw.globalCharFolders.map(String).filter(Boolean); }
    if (Array.isArray(raw.globalOutfitFolders)) { base.globalOutfitFolders = raw.globalOutfitFolders.map(String).filter(Boolean); }
    return base;
  }

  function defaultState() {
    var dp = defaultPromptState();
    var pc = normPromptConfig(null);
    var defEntries = defaultEntriesList();
    return {
      v2: true,
      illustration: {
        enabled: false,
        autoRun: false,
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
        promptConfig: pc,
        promptEntries: cloneEntries(defEntries),
        promptPresetTpls: [{ name: '默认', entries: cloneEntries(defEntries), adapter: extractAdapterSnap(pc) }],
        promptPresetCurrent: '默认',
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
      if (savedIl && (savedIl.defaultPromptRev || 0) < 5 && d.illustration.promptConfig.historyPerFloorChars === 1200 && d.illustration.promptConfig.historyTotalChars === 6000) {
        d.illustration.promptConfig.historyPerFloorChars = 3000;
        d.illustration.promptConfig.historyTotalChars = 18000;
        promptUpgraded = true;
      }
      if (!savedIl || savedIl.defaultPromptRev !== PROMPT_REV) { promptUpgraded = true; }
    }
    if (savedIl && Array.isArray(savedIl.promptEntries)) {
      d.illustration.promptEntries = normEntriesSafe(savedIl.promptEntries);
      if (Array.isArray(savedIl.promptPresetTpls) && savedIl.promptPresetTpls.length) {
        d.illustration.promptPresetTpls = savedIl.promptPresetTpls.filter(function (pt) { return pt && typeof pt === 'object' && String(pt.name || '').trim(); }).map(function (pt) {
          return {
            name: String(pt.name).trim(),
            entries: normEntriesSafe(pt.entries),
            adapter: extractAdapterSnap(pt.adapter || d.illustration.promptConfig)
          };
        });
      }
      if (!d.illustration.promptPresetTpls.length) {
        d.illustration.promptPresetTpls = [{ name: '默认', entries: cloneEntries(d.illustration.promptEntries), adapter: extractAdapterSnap(d.illustration.promptConfig) }];
      }
      var wantCur = savedIl && typeof savedIl.promptPresetCurrent === 'string' ? savedIl.promptPresetCurrent.trim() : '';
      d.illustration.promptPresetCurrent = d.illustration.promptPresetTpls.some(function (pt) { return pt.name === wantCur; })
        ? wantCur
        : d.illustration.promptPresetTpls[0].name;
    } else {
      /* 从旧版插图独立提示词迁移至统一动态任务提示词（v7） */
      var mig = [];
      var oldHead = Array.isArray(d.illustration.prompts.head) ? d.illustration.prompts.head : [];
      for (var mh = 0; mh < oldHead.length; mh++) {
        if (oldHead[mh] && String(oldHead[mh].content || '').trim()) {
          mig.push({ id: 'migrated_head_' + (mh + 1), name: '前置条目 #' + (mh + 1), role: oldHead[mh].role || 'system', position: 'head', scope: 'always', enabled: true, source: 'custom', content: oldHead[mh].content, builtin: false });
        }
      }
      var baseDef = defaultEntriesList();
      for (var bd = 0; bd < baseDef.length; bd++) {
        var eCopy = Object.assign({}, baseDef[bd]);
        if (eCopy.id === 'pp_illust_task' && isTaskCustom && String(d.illustration.prompts.task || '').trim()) {
          eCopy.source = 'custom';
          eCopy.content = d.illustration.prompts.task;
        }
        if (eCopy.id === 'pp_wardrobe' && isWardrobeCustom && rawWardrobe) {
          eCopy.source = 'custom';
          eCopy.content = d.illustration.promptConfig.wardrobePrompt;
        }
        mig.push(eCopy);
      }
      var oldTail = Array.isArray(d.illustration.prompts.tail) ? d.illustration.prompts.tail : [];
      for (var mt = 0; mt < oldTail.length; mt++) {
        if (oldTail[mt] && String(oldTail[mt].content || '').trim()) {
          mig.push({ id: 'migrated_tail_' + (mt + 1), name: '后置条目 #' + (mt + 1), role: oldTail[mt].role || 'system', position: 'tail', scope: 'always', enabled: true, source: 'custom', content: oldTail[mt].content, builtin: false });
        }
      }
      d.illustration.promptEntries = normEntriesSafe(mig);
      var migTpls = [{ name: '默认', entries: cloneEntries(d.illustration.promptEntries), adapter: extractAdapterSnap(d.illustration.promptConfig) }];
      for (var oti = 0; oti < d.illustration.promptTpls.length; oti++) {
        var oldTpl = d.illustration.promptTpls[oti];
        if (!oldTpl || !oldTpl.name || oldTpl.name === '默认') { continue; }
        var tplEntries = cloneEntries(defaultEntriesList());
        for (var tei = 0; tei < tplEntries.length; tei++) {
          if (tplEntries[tei].id === 'pp_illust_task' && typeof oldTpl.task === 'string' && oldTpl.task.trim() && oldTpl.task.trim() !== String(DEFAULT_POSTPROC_TASK || '').trim()) {
            tplEntries[tei].source = 'custom';
            tplEntries[tei].content = oldTpl.task;
          }
        }
        migTpls.push({ name: String(oldTpl.name), entries: normEntriesSafe(tplEntries), adapter: extractAdapterSnap(d.illustration.promptConfig) });
      }
      d.illustration.promptPresetTpls = migTpls;
      d.illustration.promptPresetCurrent = migTpls.some(function (pt) { return pt.name === d.illustration.promptTplCurrent; }) ? d.illustration.promptTplCurrent : '默认';
      if (savedIl) { promptUpgraded = true; }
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
  var runtime = { running: false, status: '就绪', lastAt: 0, lastMs: 0, lastError: '', lastSummary: '', genId: '', floor: -1, history: [] };
  function recordHistory(entry) {
    runtime.history.unshift(entry);
    if (runtime.history.length > 10) { runtime.history.length = 10; }
  }
  function getActivePostProcModules() {
    try {
      var vh = host && host.KamiVars;
      if (vh && typeof vh.getPostProcEnabledModules === 'function') {
        var list = vh.getPostProcEnabledModules();
        return Array.isArray(list) ? list.slice() : [];
      }
    } catch (e) { }
    return state.illustration.enabled ? ['illustration'] : [];
  }
  var fetchState = 'idle', fetchSeq = 0, fetchAbort = null, fetchTimer = null, modelCache = Object.create(null);
  var runSeq = 0, llmEditor = null, llmBridgeCache = null, illPromptEditor = null, illLlmBridgeCache = null;

  function effectiveCountRange() {
    var linked = presetSync ? presetSync.getImageCountRange() : null;
    if (linked) { return { min: linked.min, max: linked.max, linked: true }; }
    return { min: state.illustration.minCount, max: state.illustration.maxCount, linked: false };
  }

  function syncCurrentPresetTpl() {
    var list = state.illustration.promptPresetTpls;
    if (!Array.isArray(list) || !list.length) {
      state.illustration.promptPresetTpls = [{
        name: state.illustration.promptPresetCurrent || '默认',
        entries: cloneEntries(state.illustration.promptEntries),
        adapter: extractAdapterSnap(state.illustration.promptConfig)
      }];
      return;
    }
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].name === state.illustration.promptPresetCurrent) {
        list[i].entries = cloneEntries(state.illustration.promptEntries);
        list[i].adapter = extractAdapterSnap(state.illustration.promptConfig);
        return;
      }
    }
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
        defaultPromptRev: PROMPT_REV,
        taskCustom: !!state.illustration.taskCustom,
        wardrobeCustom: !!state.illustration.wardrobeCustom,
        sumModel: Object.assign({}, state.illustration.sumModel),
        promptConfig: normPromptConfig(state.illustration.promptConfig),
        promptEntries: cloneEntries(state.illustration.promptEntries),
        promptPresetTpls: (state.illustration.promptPresetTpls || []).map(function (pt) {
          return { name: pt.name, entries: cloneEntries(pt.entries), adapter: extractAdapterSnap(pt.adapter) };
        }),
        promptPresetCurrent: state.illustration.promptPresetCurrent || '默认',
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
    var activeMods = getActivePostProcModules();
    var wanted = activeMods.length > 0;
    var desiredName = '⚡ 二次处理';
    var desiredTip = '统一二次处理（' + activeMods.join('/') + '）：点击立即处理最新回复（运行中点击中断）';
    var defs = host.__hubDefs || (host.__hubDefs = []);
    if (hubDef && hubDef.name !== desiredName) { unregisterHubButton(); }
    if (wanted && !hubDef) {
      var reg = {
        name: desiredName,
        order: 90,
        tip: desiredTip,
        ping: Date.now(),
        active: true,
        alive: function () { return !disposed && reg.active; },
        ready: function () { return true; },
        label: function () { return runtime.running ? (desiredName + '·处理中') : desiredName; },
        click: function () {
          if (runtime.running) {
            cancel();
            toast('info', '已中断二次处理');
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
        if (defs[i] && (defs[i].name === '🖼 插图' || defs[i].name === '🧬 后处理' || defs[i].name === '⚡ 二次处理')) { defs.splice(i, 1); }
      }
      hubDef = reg;
      defs.push(reg);
      emitHubDef();
    } else if (!wanted && hubDef) {
      unregisterHubButton();
    }
    if (hubDef) { hubDef.tip = desiredTip; hubDef.ping = Date.now(); }
  }
  var threadSubs = [];
  function notifyThreads() {
    var list = threadSubs.slice();
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
  }
  var unsubSolveForThreads = (solve && typeof solve.subscribe === 'function') ? solve.subscribe(function () {
    if (!disposed) { notifyThreads(); }
  }) : null;
  function notify() {
    syncHubButton();
    scheduleFloorButtons();
    notifyThreads();
    try {
      if (host && host.document && typeof host.CustomEvent === 'function') {
        host.document.dispatchEvent(new host.CustomEvent('kami:postproc-changed'));
      }
    } catch (e) { }
    onChanged();
  }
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

  function collectCardRef(ctx) {
    if (!ctx) { return ''; }
    var parts = [];
    try {
      var ch = ctx.characters && typeof ctx.characterId === 'number' ? ctx.characters[ctx.characterId] : (ctx.characters && ctx.characterId ? ctx.characters[ctx.characterId] : null);
      if (ch && ch.description) { parts.push('【AI角色卡描述】\n' + String(ch.description).trim()); }
      else if (typeof ctx.description === 'string' && ctx.description.trim()) { parts.push('【AI角色卡描述】\n' + ctx.description.trim()); }
      var persona = (ctx.powerUserSettings && ctx.powerUserSettings.persona_description) || ctx.persona_description || '';
      if (persona && String(persona).trim()) { parts.push('【用户人设】\n' + String(persona).trim()); }
    } catch (e) { }
    return parts.join('\n\n');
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

  function buildPromptMessages(mesText, targetIndex, opts) {
    opts = opts || {};
    var activeMods = getActivePostProcModules();
    if (opts.isPastFloor) { activeMods = activeMods.indexOf('illustration') >= 0 ? ['illustration'] : []; }
    if (!activeMods.length) { activeMods = ['illustration']; }
    var hasChar = activeMods.indexOf('characters') >= 0;
    var hasIllust = activeMods.indexOf('illustration') >= 0;
    var hasThread = activeMods.indexOf('threads') >= 0;
    var hasMap = activeMods.indexOf('map') >= 0;
    var hasWorld = activeMods.indexOf('world') >= 0;
    var hasScene = activeMods.indexOf('scene') >= 0;
    var charSlices = (host && host.KamiVars && typeof host.KamiVars.getSlices === 'function') ? host.KamiVars.getSlices() : { drives: true, social: true, rp: false, assets: false, nsfw: false, lore: true, factions: true, buildings: true };
    var attrSystem = (host && host.KamiVars && typeof host.KamiVars.getAttrSystem === 'function') ? host.KamiVars.getAttrSystem() : 'attr_dnd';
    var scaleMode = (host && host.KamiVars && typeof host.KamiVars.getScaleMode === 'function') ? host.KamiVars.getScaleMode() : 'scale_num';
    var schemaMods = activeMods.slice();
    if (hasChar) {
      if (charSlices.drives !== false) { schemaMods.push('drives'); }
      if (charSlices.social !== false) { schemaMods.push('social'); }
      if (charSlices.rp || charSlices.char_rpg) {
        schemaMods.push('rp');
        if (attrSystem && attrSystem !== 'attr_none') { schemaMods.push(attrSystem); }
        if (scaleMode) { schemaMods.push(scaleMode); }
      }
      if (charSlices.assets) { schemaMods.push('assets'); }
      if (charSlices.nsfw || charSlices.char_nsfw) { schemaMods.push('nsfw'); }
    }
    if (hasWorld) {
      if (charSlices.lore !== false) { schemaMods.push('lore'); }
      if (charSlices.factions !== false) { schemaMods.push('factions'); }
      if (charSlices.buildings !== false) { schemaMods.push('buildings'); }
    }
    var range = effectiveCountRange();
    var ctx = contextFn();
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
    if (hasIllust && solve && solve.ready() && idx > 0) {
      for (var pi = idx - 1; pi >= 0; pi--) {
        if (!chat[pi] || chat[pi].is_user || chat[pi].is_system) { continue; }
        var pfk = floorKeyOf(chat[pi], pi);
        prevFloorShots = solve.getFloorImagetags(pfk) || [];
        break;
      }
    }
    var chatChars = (solve && solve.ready()) ? solve.getAllCharacters() : [];
    var chatOutfits = (hasIllust && solve && solve.ready() && typeof solve.getVisualOutfits === 'function') ? solve.getVisualOutfits() : {};
    var solveToon = '', solveSchema = '', solveGuide = '', solveFeedback = [], currentScene = null;
    if (solve && solve.ready()) {
      try {
        var toonView = hasIllust
          ? ((hasChar || hasThread || hasMap || hasWorld || hasScene) ? 'postproc_all' : 'postproc_visual')
          : 'main_narrative';
        if (typeof solve.projectToon === 'function') { solveToon = solve.projectToon(toonView) || ''; }
        if (typeof solve.getSchemaText === 'function') { solveSchema = solve.getSchemaText({ onlyModules: schemaMods, includeInternal: hasIllust }) || ''; }
        if (typeof solve.getGuide === 'function') { solveGuide = solve.getGuide({ onlyModules: schemaMods, includeListWarnings: hasThread || hasWorld || hasMap }) || ''; }
        if (typeof solve.getLastFeedback === 'function') { solveFeedback = solve.getLastFeedback() || []; }
        if (hasScene && typeof solve.getSceneCurrent === 'function') { currentScene = solve.getSceneCurrent(); }
      } catch (eMeta) { }
    }
    var activeModel = getActiveModelName();
    var livePresets = collectLivePresetPrompts();
    var pendingNarrations = (solve && solve.ready() && typeof solve.getPendingNarrations === 'function') ? (solve.getPendingNarrations() || []) : [];
    var built = buildIllustrationPromptMessages({
      activeModules: activeMods,
      charSlices: charSlices,
      pendingNarrations: pendingNarrations,
      promptConfig: state.illustration.promptConfig,
      promptEntries: state.illustration.promptEntries,
      presetPrompts: livePresets.byId,
      activeModelName: activeModel,
      taskText: state.illustration.prompts.task || DEFAULT_POSTPROC_TASK,
      extraHead: state.illustration.prompts.head || [],
      extraTail: state.illustration.prompts.tail || [],
      allowModelSize: hasIllust && !!state.illustration.allowModelSize,
      maintainWardrobe: (opts.isPastFloor || !hasIllust) ? false : !!state.illustration.maintainWardrobe,
      minCount: range.min,
      maxCount: range.max,
      chatCharacters: chatChars,
      chatOutfits: chatOutfits,
      globalCharacters: imgCtx.charTemplates || [],
      globalOutfits: imgCtx.outfitTemplates || [],
      cardRefText: collectCardRef(ctx),
      historyMessages: historyMessages,
      prevFloorShots: prevFloorShots,
      solveToon: solveToon,
      solveSchema: solveSchema,
      solveGuide: solveGuide,
      solveFeedback: solveFeedback,
      currentScene: currentScene,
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
    var rt = null;
    try { rt = host && host.KamiRuntimeNext; } catch (e) { rt = null; }
    var targetLabel = info.writeMode === 'rewrite' ? '本楼旧包裹标签与未收藏旧槽位' : '本楼旧插图变量与未收藏旧槽位';
    var msgText = '第 ' + info.floorNum + ' 楼已有 ' + info.count + ' 组二次插图。继续将先删除' + targetLabel + '（已收入画廊相册的图片会保留），再重新生成。';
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
      var finish = function (yes) {
        if (settled) { return; }
        settled = true;
        closeConfirmDialog();
        resolve(!!yes);
      };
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
        closeConfirmDialog();
        try { resolve(typeof host.confirm === 'function' ? !!host.confirm(msgText) : true); }
        catch (e3) { resolve(true); }
      }
    });
  }

  async function triggerFloorManual(mesIndex) {
    if (disposed) { return { ok: false, error: '已注销' }; }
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
    if (runtime.running) {
      if (runtime.floor === idx) {
        cancel();
        toast('info', '已中断第 ' + (idx + 1) + ' 楼插图处理');
        return { ok: false, cancelled: true };
      }
      toast('warning', '第 ' + (runtime.floor + 1) + ' 楼正在处理中，请稍候');
      return { ok: false, error: '运行中' };
    }
    if (state.illustration.writeMode === 'solve' && solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    var dirtyErr = getSolveDirtyError();
    if (dirtyErr) { return { ok: false, error: dirtyErr }; }
    var msg = ctx.chat[idx];
    var fk = floorKeyOf(msg, idx);
    var latestAiIdx = findLatestAiIndex(ctx.chat);
    var isPastFloor = latestAiIdx >= 0 && idx < latestAiIdx;
    var existing = getExistingFloorInfo(idx, msg, fk);
    if (existing.count > 0) {
      var ok = await confirmFloorRegen({ floorNum: idx + 1, count: existing.count, isPastFloor: isPastFloor, writeMode: state.illustration.writeMode });
      if (!ok || disposed) { return { ok: false, cancelled: true }; }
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
    var activeMods = getActivePostProcModules();
    if (!activeMods.length) { removeFloorButtons(); return; }
    var hasIllust = activeMods.indexOf('illustration') >= 0;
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
      var isPast = latestAiIdx >= 0 && mid < latestAiIdx;
      if (!hasIllust && isPast) { if (existingBtn) { existingBtn.remove(); } continue; }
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
  var onVarsEv = null;
  function bindFloorBtnEvents() {
    var doc = host && host.document;
    if (!doc) { return; }
    floorEvDoc = doc;
    onFloorEv = function () { scheduleFloorButtons(); };
    onVarsEv = function () { notify(); };
    try { doc.addEventListener('kami:solve-changed', onFloorEv); } catch (e) { }
    try { doc.addEventListener('kami:image-slots-changed', onFloorEv); } catch (e) { }
    try { doc.addEventListener('kami:vars-changed', onVarsEv); } catch (e) { }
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
    if (floorEvDoc && onVarsEv) {
      try { floorEvDoc.removeEventListener('kami:vars-changed', onVarsEv); } catch (e) { }
    }
    floorEvDoc = null;
    onFloorEv = null;
    onVarsEv = null;
  }

  var pendingFloor = null;
  function cancel() {
    pendingFloor = null;
    if (!runtime.running) { return; }
    runSeq++;
    if (runtime.genId) { try { stopRaw(runtime.genId); } catch (e) { } }
    runtime.running = false;
    runtime.genId = '';
    runtime.status = '已中断';
    notify();
  }

  async function runForFloor(mesIndex, trigger, opts) {
    opts = opts || {};
    if (disposed) { return { ok: false, error: '已注销' }; }
    var activeMods = getActivePostProcModules();
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, error: '当前没有聊天消息' }; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < ctx.chat.length) ? mesIndex : (ctx.chat.length - 1);
    while (idx >= 0 && (ctx.chat[idx].is_user || ctx.chat[idx].is_system)) { idx--; }
    if (idx < 0) { return { ok: false, error: '未找到可处理的 AI 回复' }; }
    var msg = ctx.chat[idx];
    var rawText = String(msg.mes || '');
    var latestAiIdx = findLatestAiIndex(ctx.chat);
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    var chatSize = ctx.chat.length;
    var expectedHead;
    function head() { return solve && solve.getHeadId ? solve.getHeadId() : undefined; }
    function matchesTarget() {
      var current = contextFn(), chat = current && current.chat, row = chat && chat[idx];
      return row && (current.chatId || '') === chatId && chat.length === chatSize &&
        floorKeyOf(row, idx) === fk && String(row.mes || '') === rawText &&
        findLatestAiIndex(chat) === latestAiIdx && JSON.stringify(getActivePostProcModules()) === JSON.stringify(activeMods);
    }
    function checkTarget() {
      if (disposed || seq !== runSeq) { throw new Error('任务已取消'); }
      if (!matchesTarget() || expectedHead !== head()) { throw new Error('楼层、候选回复或变量已改变，已丢弃过期结果'); }
    }
    function advance(commit) { expectedHead = commit && commit.id || head(); }
    async function submitCurrent(ops, tag) {
      checkTarget();
      var author = { sourceTag: tag || 'postproc', summary: '二次处理写入 ' + ops.length + ' 条算子' };
      if (host.KamiVars && host.KamiVars.getModes) { author.kamiModes = host.KamiVars.getModes(); }
      var commit = await solve.submitOps(ops, { authorInputs: author, expectedHead: expectedHead, guard: checkTarget, atomic: true });
      advance(commit);
    }
    var isPastFloor = latestAiIdx >= 0 && idx < latestAiIdx;
    var runMods = isPastFloor
      ? (activeMods.indexOf('illustration') >= 0 ? ['illustration'] : [])
      : activeMods.slice();
    if (!runMods.length) {
      if (trigger === 'auto') { return { ok: false, skipped: true }; }
      var noModMsg = isPastFloor
        ? '历史楼层仅支持重画插图二次处理（请先在「总览」开启插图二次处理）'
        : '请先在「总览」中将至少一个模块设为「二次处理」';
      toast('warning', noModMsg);
      return { ok: false, skipped: true, error: noModMsg, toasted: true };
    }
    var allowChar = !isPastFloor && runMods.indexOf('characters') >= 0;
    var allowThread = !isPastFloor && runMods.indexOf('threads') >= 0;
    var allowMap = !isPastFloor && runMods.indexOf('map') >= 0;
    var allowWorld = !isPastFloor && runMods.indexOf('world') >= 0;
    var allowScene = !isPastFloor && runMods.indexOf('scene') >= 0;
    var allowIllust = runMods.indexOf('illustration') >= 0;
    var allowVisual = allowIllust && !isPastFloor && !!state.illustration.maintainWardrobe;
    if (trigger === 'auto' && rawText.replace(/\s/g, '').length < state.illustration.minChars) {
      runtime.status = '回复过短，已跳过';
      notify();
      return { ok: false, skipped: true };
    }
    if (runtime.running) {
      if (trigger === 'manual') { toast('warning', '正在处理中'); }
      return { ok: false, error: '运行中' };
    }

    var needsSolve = allowChar || allowThread || allowMap || allowWorld || allowScene || allowVisual || (allowIllust && state.illustration.writeMode === 'solve');
    if (needsSolve && solve) {
      if (!solve.ready()) { try { await solve.connect(); } catch (e) { } }
      var preDirtyErr = getSolveDirtyError();
      if (preDirtyErr) {
        runtime.lastError = preDirtyErr;
        runtime.status = '失败：' + preDirtyErr;
        if (trigger === 'manual') { toast('error', '处理失败：' + preDirtyErr); }
        notify();
        return { ok: false, error: preDirtyErr, toasted: trigger === 'manual' };
      }
      if (solve.ready() && host && host.KamiVars && typeof host.KamiVars.syncModulesToSolve === 'function') {
        try { await host.KamiVars.syncModulesToSolve(); } catch (eSync) { }
      }
      if (allowChar && solve.ready() && typeof solve.ensureUserCharacter === 'function') {
        try { await solve.ensureUserCharacter(); } catch (eUser) { }
      }
    }

    if (!matchesTarget() || runtime.running) { return { ok: false, skipped: true, error: '请求开始前楼层已改变或已有任务' }; }
    // 独立插图可以直接写原文。角色等状态任务必须先连上变量内核。
    if ((allowChar || allowThread || allowMap || allowWorld || allowScene) && (!solve || !solve.ready())) { return { ok: false, error: '变量尚未就绪，未运行二次处理' }; }
    expectedHead = head();
    var startAt = Date.now(), seq = ++runSeq;
    var genId = 'kami-pp-' + startAt.toString(36) + '-' + seq;
    runtime.running = true; runtime.genId = genId; runtime.floor = idx;
    runtime.status = '处理第 ' + (idx + 1) + ' 楼…'; runtime.lastError = '';
    notify();

    try {
      // 保留原始楼层直到收到有效响应。等待期间切换聊天、编辑、换候选或继续生成均作废。
      var replacing = allowIllust && (trigger === 'manual' || opts.confirmedReplace);
      var oldItems = replacing && solve && solve.ready() ? solve.getFloorImagetags(fk) || [] : [];
      var selection = resolveSelection();
      var built = buildPromptMessages(rawText, idx, { isPastFloor: isPastFloor });
      var ordered = built.messages.map(function (m) { return { role: m.role, content: m.content }; });
      var usePrefill = built.adapterId === 'claude' && !!state.illustration.promptConfig.claudePrefill;
      var guardRun = function () { if (disposed || seq !== runSeq) { throw new Error('任务已取消'); } };
      /* 与大总结 / 搜索保持一致：带 should_silence:true 防护脚本放行，带占位工具 + tool_choice:'none' 防外部反截断接管；
         不强锁 should_stream:false，兼容仅支持流式端点的 Gemini 中转/反代。 */
      var extractRawText = function (val) {
        if (typeof val === 'string') { return val; }
        if (val && typeof val === 'object' && typeof val.content === 'string') { return val.content; }
        return String(val === undefined || val === null ? '' : val);
      };
      var makeReq = function (withNoopTool, suffix) {
        var r = {
          ordered_prompts: ordered,
          should_silence: true,
          generation_id: genId + (suffix || '')
        };
        if (withNoopTool) {
          r.tools = [{ type: 'function', function: { name: 'kami_postproc_noop', description: '占位工具，不要调用。', parameters: { type: 'object', properties: {} } } }];
          r.tool_choice = 'none';
        }
        return r;
      };
      var isRetryableRawErr = function (val) {
        var s = extractRawText(val);
        return /^\[API\s*(?:错误|Error)\]/i.test(s.trim())
          || /\b(?:405|400|Method Not Allowed|tool_choice|tools? (?:is |are )?not supported|function calling)\b/i.test(s);
      };
      var resp;
      var firstErr = null;
      try {
        resp = await runRaw(makeReq(true, ''), selection, guardRun, { task: 'postproc' });
      } catch (eFirst) {
        if (disposed || seq !== runSeq) { throw eFirst; }
        firstErr = eFirst;
        if (!isRetryableRawErr(eFirst && eFirst.message ? eFirst.message : eFirst)) { throw eFirst; }
      }
      if (firstErr || isRetryableRawErr(resp)) {
        if (disposed || seq !== runSeq) { return { ok: false, cancelled: true }; }
        /* 首次因 tools / tool_choice 或端点兼容问题返回错误时，自动剥离占位工具做一次干净重试 */
        resp = await runRaw(makeReq(false, '-plain'), selection, guardRun, { task: 'postproc' });
      }
      if (disposed || seq !== runSeq) { return { ok: false, cancelled: true }; }
      checkTarget();

      var parsed = parsePostProcJson(extractRawText(resp), { prefillBrace: usePrefill });
      var summaryParts = [];
      var runWarnings = [];

      if (parsed.shouldDraw === false && !parsed.imagetags.length && !parsed.scene && !(parsed.solveOps && parsed.solveOps.length) && !(parsed.characterOps && parsed.characterOps.length)) {
        runtime.lastAt = Date.now();
        runtime.lastMs = runtime.lastAt - startAt;
        runtime.lastSummary = allowIllust ? '本楼无需插图' : '本楼无状态变更';
        runtime.status = runtime.lastSummary;
        recordHistory({ at: runtime.lastAt, floor: idx + 1, modules: runMods.slice(), ms: runtime.lastMs, summary: runtime.lastSummary, error: '', warnings: [] });
        if (trigger === 'manual') { toast('info', '副模型判断' + runtime.lastSummary); }
        return { ok: true, parsed: parsed };
      }

      if (allowIllust && state.illustration.writeMode === 'rewrite' && parsed.imagetags.length && writeMessages) {
        var delims = getImageDelims();
        var baseText = rawText, oldWrap = [];
        if (replacing && typeof stripImageWrapperBlocks === 'function' && typeof parseImageWrapperBlocks === 'function') {
          oldWrap = parseImageWrapperBlocks(rawText, delims.openDelim, delims.closeDelim).blocks || [];
          baseText = stripImageWrapperBlocks(rawText, delims.openDelim, delims.closeDelim);
        }
        var nextText = insertImagetagsIntoText(baseText, parsed.imagetags, delims.openDelim, delims.closeDelim);
        checkTarget();
        await writeMessages([{ message_id: idx, message: nextText }]);
        rawText = nextText;
        if (replacing && clearFloorSlots) { checkTarget(); await clearFloorSlots(idx, fk, 'wrapper', oldWrap); }
        summaryParts.push('写入原文 ' + parsed.imagetags.length + ' 处');
      }

      var useSolveForImg = allowIllust && state.illustration.writeMode === 'solve';
      var hasSolveOps = Array.isArray(parsed.solveOps) && parsed.solveOps.length > 0;
      var hasLegacyCharOps = Array.isArray(parsed.characterOps) && parsed.characterOps.length > 0;
      var hasSceneOut = allowScene && !!parsed.scene;
      var useUnifiedOps = allowChar || allowThread || allowMap || allowWorld || allowScene;
      var useSolveForOps = hasSolveOps && (allowVisual || useUnifiedOps);
      var useSolveForChar = allowVisual && hasLegacyCharOps;
      if (useSolveForImg || useSolveForOps || useSolveForChar || hasSceneOut) {
        if (solve && !solve.ready()) { await solve.connect(); }
        if (solve && solve.ready()) {
          var preVisualChars = {};
          try {
            var rawPre = solve.getVisualCharacters();
            if (rawPre && typeof rawPre === 'object') {
              preVisualChars = JSON.parse(JSON.stringify(rawPre));
            }
          } catch (ePre) { preVisualChars = {}; }
          if (useSolveForOps) {
            if (useUnifiedOps && typeof sanitizeUnifiedPostProcSolveOps === 'function') {
              var runSlices = (host && host.KamiVars && typeof host.KamiVars.getSlices === 'function') ? host.KamiVars.getSlices() : { drives: true, social: true, rp: false, assets: false, nsfw: false, lore: true, factions: true, buildings: true };
              var uCleaned = sanitizeUnifiedPostProcSolveOps(parsed.solveOps, {
                allowCharacters: allowChar,
                allowThreads: allowThread,
                allowMap: allowMap,
                allowWorld: allowWorld,
                allowLore: runSlices.lore !== false,
                allowFactions: runSlices.factions !== false,
                allowBuildings: runSlices.buildings !== false,
                allowScene: allowScene,
                allowVisual: allowVisual,
                allowScore: allowChar && runSlices.social !== false,
                allowDrives: runSlices.drives !== false,
                allowSocial: runSlices.social !== false,
                allowRpg: !!(runSlices.rp || runSlices.char_rpg),
                allowAssets: !!runSlices.assets,
                allowNsfw: !!(runSlices.nsfw || runSlices.char_nsfw),
                existingNarrative: solve.getNarrativeCharacters ? solve.getNarrativeCharacters() : {},
                existingVisual: preVisualChars,
                existingThreads: solve.getNarrativeThreads ? solve.getNarrativeThreads() : {},
                existingWorld: solve.getWorldEntries ? solve.getWorldEntries() : {},
                existingPlaces: solve.getPlaces ? solve.getPlaces() : {},
                existingFactions: solve.getFactions ? solve.getFactions() : {},
                existingBuildings: solve.getBuildings ? solve.getBuildings() : {},
                existingItems: solve.getItems ? solve.getItems() : {},
                existingAbilities: solve.getAbilities ? solve.getAbilities() : {},
                parseOperations: solve.parseOperations
              });
              if (uCleaned.ops.length) {
                await submitCurrent(uCleaned.ops);
                summaryParts.push('算子 ' + uCleaned.ops.length + ' 条');
                if (uCleaned.counts.characters || uCleaned.counts.threads || uCleaned.counts.world) {
                  try { onNarrativeUpdated(); } catch (eN) { }
                }
              }
              if (uCleaned.warnings.length) {
                runWarnings = runWarnings.concat(uCleaned.warnings);
                summaryParts.push('拦 ' + uCleaned.warnings.length);
              }
            } else if (typeof sanitizeIllustrationSolveOps === 'function') {
              var cleaned = sanitizeIllustrationSolveOps(parsed.solveOps, {
                existingNarrative: solve.getNarrativeCharacters(),
                existingVisual: preVisualChars
              });
              if (cleaned.ops.length) {
                await submitCurrent(cleaned.ops, 'postproc-visual');
                summaryParts.push('视觉算子 ' + cleaned.ops.length + ' 条');
              }
              if (cleaned.warnings.length) {
                runWarnings = runWarnings.concat(cleaned.warnings);
                summaryParts.push('拦 ' + cleaned.warnings.length);
              }
            }
          }
          if (useSolveForChar) {
            var legacyOps = buildSolveOpsFromPostProc({
              characterOps: parsed.characterOps,
              includeImagetags: false,
              includeCharacters: true,
              existingNarrative: solve.getNarrativeCharacters(),
              existingVisual: solve.getVisualCharacters()
            });
            if (legacyOps.length) {
              await submitCurrent(legacyOps, 'postproc-visual');
              summaryParts.push('更新角色 ' + parsed.characterOps.length + ' 位');
            }
          }
          if (hasSceneOut && typeof solve.setFloorScene === 'function') {
            checkTarget();
            await solve.setFloorScene(fk, parsed.scene, { updateCurrent: !isPastFloor, expectedHead: expectedHead, guard: checkTarget, onCommit: advance, keepLocation: !allowMap, keepPresent: !allowChar });
            summaryParts.push('更新场景');
            try {
              if (host && host.document && typeof host.CustomEvent === 'function') {
                host.document.dispatchEvent(new host.CustomEvent('kami:vars-changed', { detail: { sceneFloor: fk } }));
              }
            } catch (eSc) { }
          }
          if (useSolveForImg && Array.isArray(parsed.imagetags)) {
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
              await submitCurrent(imgOps, 'postproc-image');
              if (replacing && clearFloorSlots) { checkTarget(); await clearFloorSlots(idx, fk, 'postproc', oldItems); }
              if (parsed.imagetags.length > 0 && solve.getFloorImagetags(fk).length === 0) {
                throw new Error('SOLVE 写入后未读回第 ' + (idx + 1) + ' 楼插图数据，请检查当前聊天 SOLVE 状态');
              }
              summaryParts.push('挂接 ' + parsed.imagetags.length + ' 组');
              onFloorImagetags(idx, fk, parsed.imagetags, trigger === 'auto');
            }
          }
        } else if (useSolveForOps || useSolveForChar || hasSceneOut) {
          throw new Error('变量连接已中断，本次结果未写入');
        } else if (useSolveForImg && parsed.imagetags.length) {
          var postDirtyErr = getSolveDirtyError();
          if (postDirtyErr) { throw new Error(postDirtyErr); }
          if (writeMessages) {
            var d2 = getImageDelims();
            checkTarget();
            await writeMessages([{ message_id: idx, message: insertImagetagsIntoText(rawText, parsed.imagetags, d2.openDelim, d2.closeDelim) }]);
            summaryParts.push('回退原文 ' + parsed.imagetags.length + ' 处');
          }
        }
      }

      runtime.lastAt = Date.now();
      runtime.lastMs = runtime.lastAt - startAt;
      runtime.lastSummary = summaryParts.length ? summaryParts.join(' · ') : '无需更新';
      runtime.status = runtime.lastSummary;
      recordHistory({ at: runtime.lastAt, floor: idx + 1, modules: runMods.slice(), ms: runtime.lastMs, summary: runtime.lastSummary, error: '', warnings: runWarnings });
      if (runWarnings.length) {
        runtime.lastError = runWarnings.join('；');
        runtime.status = '部分或全部操作被拦截：' + runtime.lastError;
        if (trigger === 'manual') { toast('warning', runtime.status); }
        return { ok: false, partial: true, error: runtime.lastError, toasted: trigger === 'manual', parsed: parsed };
      }
      if (trigger === 'manual') { toast('success', '已完成：' + runtime.lastSummary); }
      return { ok: true, parsed: parsed };
    } catch (err) {
      if (disposed || seq !== runSeq) { return { ok: false, cancelled: true }; }
      var msgText = err && err.message ? err.message : String(err);
      runtime.lastError = msgText;
      runtime.status = '失败：' + msgText;
      recordHistory({ at: Date.now(), floor: idx + 1, modules: runMods.slice(), ms: Date.now() - startAt, summary: '', error: msgText, warnings: [] });
      if (trigger === 'manual') { toast('error', '处理失败：' + msgText); }
      return { ok: false, error: msgText, toasted: trigger === 'manual' };
    } finally {
      if (seq === runSeq) {
        runtime.running = false; runtime.genId = ''; notify();
        var nextFloor = pendingFloor;
        pendingFloor = null;
        if (nextFloor) { nextFloor(); }
      }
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
        syncCurrentPresetTpl();
      }
    }
    save(); notify();
  }

  function setPresetEntries(entries) {
    state.illustration.promptEntries = normEntriesSafe(entries);
    syncCurrentPresetTpl();
    save(); notify();
  }
  function switchPresetTemplate(name) {
    var target = String(name || '').trim();
    var list = state.illustration.promptPresetTpls || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].name === target) {
        state.illustration.promptPresetCurrent = target;
        state.illustration.promptEntries = normEntriesSafe(list[i].entries);
        state.illustration.promptConfig = normPromptConfig(Object.assign({}, state.illustration.promptConfig, extractAdapterSnap(list[i].adapter)));
        save(); notify();
        return true;
      }
    }
    return false;
  }
  function savePresetTemplate(name) {
    var target = String(name || '').trim();
    if (!target) { toast('warning', '请先输入模板名'); return false; }
    var snap = {
      name: target,
      entries: cloneEntries(state.illustration.promptEntries),
      adapter: extractAdapterSnap(state.illustration.promptConfig)
    };
    var list = state.illustration.promptPresetTpls || (state.illustration.promptPresetTpls = []);
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].name === target) { list[i] = snap; found = true; break; }
    }
    if (!found) { list.push(snap); }
    state.illustration.promptPresetCurrent = target;
    save();
    toast('success', '已保存提示词模板「' + target + '」');
    notify();
    return true;
  }
  function deletePresetTemplate(name) {
    var list = state.illustration.promptPresetTpls || [];
    if (list.length <= 1) { toast('warning', '至少保留一个提示词模板'); return false; }
    var target = String(name || state.illustration.promptPresetCurrent || '').trim();
    var next = list.filter(function (pt) { return pt && pt.name !== target; });
    if (next.length === list.length) { return false; }
    state.illustration.promptPresetTpls = next;
    state.illustration.promptPresetCurrent = next[0].name;
    state.illustration.promptEntries = normEntriesSafe(next[0].entries);
    state.illustration.promptConfig = normPromptConfig(Object.assign({}, state.illustration.promptConfig, extractAdapterSnap(next[0].adapter)));
    save();
    toast('success', '已删除提示词模板「' + target + '」');
    notify();
    return true;
  }
  function resetPresetEntry(entryId) {
    var defs = defaultEntriesList();
    var defItem = null;
    for (var di = 0; di < defs.length; di++) {
      if (defs[di].id === entryId) { defItem = defs[di]; break; }
    }
    if (!defItem) { return false; }
    var list = state.illustration.promptEntries || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === entryId) {
        list[i] = Object.assign({}, defItem);
        syncCurrentPresetTpl();
        save(); notify();
        return true;
      }
    }
    return false;
  }

  function syncAllowModelSize(val) {
    var next = !!val;
    if (state.illustration.allowModelSize === next) { return; }
    state.illustration.allowModelSize = next;
    save(); notify();
  }

  function resetPromptConfig() {
    state.illustration.promptConfig = normPromptConfig(null);
    state.illustration.promptEntries = cloneEntries(defaultEntriesList());
    state.illustration.prompts.task = DEFAULT_POSTPROC_TASK;
    state.illustration.taskCustom = false;
    state.illustration.wardrobeCustom = false;
    state.illustration.defaultPromptRev = PROMPT_REV;
    if ((state.illustration.promptPresetTpls || []).some(function (pt) { return pt && pt.name === '默认'; })) {
      state.illustration.promptPresetCurrent = '默认';
    }
    syncCurrentPresetTpl();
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

  function setIllustrationLink(on, opts) {
    state.illustration.enabled = !!on;
    if (!(opts && opts.fromVarsHub)) {
      try {
        var vh = host && host.KamiVars;
        if (vh && typeof vh.setModuleMode === 'function') {
          if (on) { vh.setModuleMode('illustration', 'postproc', { skipIllustSync: true }); }
          else if (typeof vh.getModuleMode === 'function' && vh.getModuleMode('illustration') === 'postproc') {
            vh.setModuleMode('illustration', 'off', { skipIllustSync: true });
          }
        }
      } catch (e) { }
    }
    save(); notify();
  }

  var ingestedCharSigs = new Set();

  async function ingestMainCharSetting(mesIndex) {
    if (disposed || typeof extractCharSettingBlock !== 'function' || typeof sanitizeMainNarrativeSolveOps !== 'function') {
      return { ok: false, skipped: true };
    }
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, skipped: true }; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < ctx.chat.length) ? mesIndex : (ctx.chat.length - 1);
    while (idx >= 0 && ctx.chat[idx] && (ctx.chat[idx].is_user || ctx.chat[idx].is_system)) { idx--; }
    if (idx < 0 || !ctx.chat[idx]) { return { ok: false, skipped: true }; }
    var msg = ctx.chat[idx];
    var block = extractCharSettingBlock(msg.mes || '');
    if (!block) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    var sig = chatId + ':' + fk + ':' + block;
    if (ingestedCharSigs.has(sig)) { return { ok: true, dedup: true }; }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready()) { return { ok: false, offline: true }; }
    var existingNarr = solve.getNarrativeCharacters ? solve.getNarrativeCharacters() : {};
    var existingVis = solve.getVisualCharacters ? solve.getVisualCharacters() : {};
    var cleaned = sanitizeMainNarrativeSolveOps(block, { existingNarrative: existingNarr, existingVisual: existingVis });
    if (!cleaned.ok || !cleaned.ops.length) {
      if (cleaned.ok || cleaned.legacy) { ingestedCharSigs.add(sig); }
      return { ok: cleaned.ok, legacy: !!cleaned.legacy, opsCount: 0, warnings: cleaned.warnings };
    }
    ingestedCharSigs.add(sig);
    try {
      await solve.submitOps(cleaned.ops);
    } catch (err) {
      ingestedCharSigs.delete(sig);
      return { ok: false, error: (err && err.message) || String(err) };
    }
    try { onNarrativeUpdated(cleaned.touchedIds); } catch (e) { }
    notify();
    return { ok: true, opsCount: cleaned.ops.length, touchedIds: cleaned.touchedIds, warnings: cleaned.warnings };
  }

  function getNarrativeInjection() {
    if (!solve || !solve.ready()) { return ''; }
    var archiveOn = presetSync && typeof presetSync.isCharArchiveEnabled === 'function'
      ? !!presetSync.isCharArchiveEnabled()
      : true;
    if (!archiveOn && !state.illustration.injectNarrativeToMain) { return ''; }
    return solve.formatNarrativeContext();
  }

  function shouldStripHistoryCharSetting() {
    return !!getNarrativeInjection();
  }

  var ingestedThreadSigs = new Set();

  async function ingestMainWorldThreads(mesIndex) {
    if (disposed || typeof extractWorldThreadsBlocks !== 'function' || typeof sanitizeMainWorldThreadBlocks !== 'function') {
      return { ok: false, skipped: true };
    }
    var ctx = contextFn();
    if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) { return { ok: false, skipped: true }; }
    var idx = (typeof mesIndex === 'number' && mesIndex >= 0 && mesIndex < ctx.chat.length) ? mesIndex : (ctx.chat.length - 1);
    while (idx >= 0 && ctx.chat[idx] && (ctx.chat[idx].is_user || ctx.chat[idx].is_system)) { idx--; }
    if (idx < 0 || !ctx.chat[idx]) { return { ok: false, skipped: true }; }
    var msg = ctx.chat[idx];
    var blocks = extractWorldThreadsBlocks(msg.mes || '');
    if (!blocks.length) { return { ok: true, skipped: true }; }
    var chatId = ctx.chatId || '';
    var fk = floorKeyOf(msg, idx);
    var sig = JSON.stringify([chatId, fk, blocks]);
    if (ingestedThreadSigs.has(sig)) { return { ok: true, dedup: true }; }
    function stillCurrent() {
      var current = contextFn();
      if (disposed || !current || (current.chatId || '') !== chatId || !Array.isArray(current.chat)) { return false; }
      var last = current.chat.length - 1;
      while (last >= 0 && current.chat[last] && (current.chat[last].is_user || current.chat[last].is_system)) { last--; }
      var now = current.chat[idx];
      return last === idx && now && floorKeyOf(now, idx) === fk
        && JSON.stringify([chatId, fk, extractWorldThreadsBlocks(now.mes || '')]) === sig;
    }
    if (solve && !solve.ready()) {
      try { await solve.connect(); } catch (e) { }
    }
    if (!solve || !solve.ready()) { return { ok: false, offline: true }; }
    if (!stillCurrent()) { return { ok: false, skipped: true }; }
    if (ingestedThreadSigs.has(sig)) { return { ok: true, dedup: true }; }
    var existingThreads = solve.getNarrativeThreads();
    var cleaned = sanitizeMainWorldThreadBlocks(blocks, { existingThreads: existingThreads, parseOperations: solve.parseOperations });
    if (!cleaned.ok || !cleaned.ops.length) {
      return { ok: cleaned.ok, opsCount: 0, warnings: cleaned.warnings };
    }
    ingestedThreadSigs.add(sig);
    try {
      await solve.submitOps(cleaned.ops);
      if (!stillCurrent()) { return { ok: false, skipped: true }; }
      /* submit 完成也可能有单条操作被拒绝。按最终值核对，不能只看调用有没有抛错。 */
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
    if (!enabled) { return ''; }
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
          var maxSteps = Number.isFinite(maxRaw) ? Math.max(1, Math.round(maxRaw)) : 4;
          var progRaw = Number(t.progress);
          var progress = Number.isFinite(progRaw) ? Math.max(0, Math.min(maxSteps, Math.round(progRaw))) : 0;
          var st = t.status === 'dormant' ? 'paused' : (['paused', 'resolved', 'failed'].indexOf(t.status) >= 0 ? t.status : 'active');
          var vis = (t.visibility === 'known' || t.visibility === 'parallel') ? t.visibility : 'hidden';
          out.push({
            id: id,
            title: String(t.title || id),
            actor: String(t.actor || ''),
            status: st,
            progress: progress,
            maxSteps: maxSteps,
            stage: String(t.stage || ''),
            trigger: String(t.trigger || ''),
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
    return threadsApiCache;
  }

  function shouldDeferByGuard() {
    try {
      return !!(host && host.KamiGuard && typeof host.KamiGuard.shouldDeferPostProc === 'function' && host.KamiGuard.shouldDeferPostProc());
    } catch (e) { return false; }
  }
  function onGenerationEnded() {
    if (disposed || !getActivePostProcModules().length || !state.illustration.autoRun) { return; }
    if (shouldDeferByGuard()) { return; }
    var ctx = contextFn(), index = ctx && ctx.chat ? findLatestAiIndex(ctx.chat) : -1;
    if (index < 0) { return; }
    var chatId = ctx.chatId, target = ctx.chat[index], key = floorKeyOf(target, index), text = target.mes;
    function runIfCurrent() {
      if (disposed || !getActivePostProcModules().length || !state.illustration.autoRun || shouldDeferByGuard()) { return; }
      var current = contextFn(), row = current && current.chat && current.chat[index];
      if (!row || current.chatId !== chatId || findLatestAiIndex(current.chat) !== index ||
          floorKeyOf(row, index) !== key || row.mes !== text) { return; }
      if (runtime.running) { pendingFloor = runIfCurrent; return; }
      runForFloor(index, 'auto');
    }
    host.setTimeout(runIfCurrent, 350);
  }

  var bridgeCache = null;
  function bridge() {
    if (bridgeCache) { return bridgeCache; }
    bridgeCache = {
      get: function () {
        var sv = solve ? solve.status() : { phase: 'offline', ready: false, characterCount: 0, mode: 'none', version: '', error: 'SOLVE 桥未挂载' };
        var range = effectiveCountRange();
        var imgCtx = getImageContext ? getImageContext() : null;
        var activeModelName = getActiveModelName();
        var detectedAdapter = typeof detectPostProcModelAdapter === 'function' ? detectPostProcModelAdapter(activeModelName) : 'none';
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
            injectNarrativeToMain: state.illustration.injectNarrativeToMain,
            promptConfig: normPromptConfig(state.illustration.promptConfig),
            defaultWardrobePrompt: DEFAULT_WARDROBE_PROMPT,
            activeModelName: activeModelName,
            detectedAdapter: detectedAdapter,
            availableGlobalCharFolders: imgCtx ? collectFolderNames(imgCtx.charFolders, imgCtx.charTemplates) : [],
            availableGlobalOutfitFolders: imgCtx ? collectFolderNames(imgCtx.outfitFolders, imgCtx.outfitTemplates) : []
          },
          activeModules: getActivePostProcModules(),
          preset: {
            entries: cloneEntries(state.illustration.promptEntries),
            templates: (state.illustration.promptPresetTpls || []).map(function (pt) { return pt.name; }),
            currentTemplate: state.illustration.promptPresetCurrent || '默认',
            defaults: buildDefaultsMap()
          },
          runtime: Object.assign({}, runtime, { history: runtime.history.slice() }),
          solve: sv
        };
      },
      llm: illustrationLlmBridge(),
      illustrationLlm: illustrationLlmBridge(),
      configure: configure,
      setPresetEntries: setPresetEntries,
      switchPresetTemplate: switchPresetTemplate,
      savePresetTemplate: savePresetTemplate,
      deletePresetTemplate: deletePresetTemplate,
      resetPresetEntry: resetPresetEntry,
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
