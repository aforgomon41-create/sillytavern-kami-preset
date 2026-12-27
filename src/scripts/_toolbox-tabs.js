/* 工具箱入口与服务装配：界面由运行库的工具箱面板画（本脚本第二段「界面接线」），这里只留全局 API 与搜索服务。 */
  var toolboxTab = 'compress';
  var SEARCH = null, MANUAL_SEARCH_UI = null, SOLVE_BRIDGE = null, IMAGE_DB = null, IMAGE_GEN = null, POSTPROC = null;
  var VALID_TABS = ['compress', 'search', 'image', 'other', 'update'];
export function openToolbox(key, sub) {
    if (key === 'postproc') {
      try {
        if (HOST.KamiVars && typeof HOST.KamiVars.open === 'function') { HOST.KamiVars.open('postproc'); return; }
      } catch (e) { }
    }
    if (key && VALID_TABS.indexOf(key) >= 0 && toolboxTab !== key) { toolboxTab = key; saveVars(); }
    var n = nextUi(); if (n) { n.open(toolboxTab, sub); }
  }
  function toggleToolbox() { togglePanel(); }

  function exposeToolbox() {
    var api = {
      __instance: INSTANCE_ID,
      open: openToolbox, close: closePanel, toggle: toggleToolbox,
      selectTab: function (key) { openToolbox(key); },
      setTab: function (key) { if (key && VALID_TABS.indexOf(key) >= 0 && toolboxTab !== key) { toolboxTab = key; saveVars(); } },
      status: function () { return { open: isOpen(), tab: toolboxTab, compression: status(), search: SEARCH ? SEARCH.status() : null, postproc: POSTPROC ? POSTPROC.bridge().get().runtime : null, image: IMAGE_GEN ? IMAGE_GEN.bridge().get().queue : null }; },
      manualSearch: function () { if (MANUAL_SEARCH_UI) { MANUAL_SEARCH_UI.open(); } },
      bridge: function () { return toolboxBridge(); },
      shutdown: teardown
    };
    HOST.KamiToolbox = api;
    try { window.KamiToolbox = api; } catch (e) { }
  }

  function initToolboxServices() {
    if (typeof createKamiSearchService === 'function') {
      var taskBinding = createKamiSearchTaskBinding({ read: readRaw,
        mirror: function (raw, prompt, order) {
          var manager = raw.ctx.getPresetManager && raw.ctx.getPresetManager('openai');
          var data = manager && manager.getPresetList(), target = data && data.presets[Number(manager.getSelectedPreset())];
          if (!target) { return; }
          var prompts = target.prompts || (target.prompts = []), orders = pickOrder(target);
          var p = prompts.find(function (row) { return row.identifier === prompt.identifier; });
          var beforePrompt = p && { content: p.content, enabled: p.enabled }, addedPrompt = null, addedOrder = null;
          if (p) { p.content = prompt.content; p.enabled = prompt.enabled; } else { addedPrompt = JSON.parse(JSON.stringify(prompt)); prompts.push(addedPrompt); }
          if (orders) { var o = orders.order.find(function (row) { return row.identifier === order.identifier; }), beforeOrder = o && o.enabled; if (o) { o.enabled = order.enabled; } else { var at = orders.order.findIndex(function (row) { return row.identifier === 'prompt_1789213927315_4s0dsfk'; }); addedOrder = JSON.parse(JSON.stringify(order)); orders.order.splice(at < 0 ? orders.order.length : at + 1, 0, addedOrder); } }
          return function () {
            if (p && p !== prompt) { p.content = beforePrompt.content; p.enabled = beforePrompt.enabled; }
            if (addedPrompt) { prompts.splice(prompts.indexOf(addedPrompt), 1); }
            if (o && o !== order) { o.enabled = beforeOrder; }
            if (addedOrder) { orders.order.splice(orders.order.indexOf(addedOrder), 1); }
          };
        },
        save: function (raw) { if (typeof raw.ctx.saveSettingsDebounced !== 'function') { throw new Error('当前酒馆无法保存任务条目'); } raw.ctx.saveSettingsDebounced(); notifyPresetChanged(raw.ctx); }
      }, WEB_SEARCH_TASK_DEF);
      var searchEnv = {
        task: taskBinding, taskDefinition: WEB_SEARCH_TASK_DEF, llmPool: LLM_POOL,
        providers: { list: webSearchProviders, get: webSearchProvider, endpoint: webSearchEndpoint, request: webSearchRequest, rows: webSearchRows },
        pure: { webSearchTaskGuide: webSearchTaskGuide, webSearchLimitFields: webSearchLimitFields, normalizeWebSearchLimits: normalizeWebSearchLimits, normalizeWebSearchManualSettings: normalizeWebSearchManualSettings, parseWebSearchJSON: parseWebSearchJSON, webSearchSource: webSearchSource, webSearchTag: webSearchTag,
          readWebSearchRecords: readWebSearchRecords, normalizeWebSearchRecord: normalizeWebSearchRecord, attachWebSearchRecord: attachWebSearchRecord },
        host: HOST, document: HDOC, context: stCtx, changed: function () { bridgeNotify(); },
        saveNotice: function () { renderStatus(); updateDef(); },
        profile: withTavernProfile, profiles: tavernCCProfiles,
        legacyConfigs: function () { return cfg.sumConfigs; },
        modelRequest: modelListRequest, responseText: responseTextOf,
        readVariables: function () { return typeof getVariables === 'function' ? getVariables({ type: 'script' }) || {} : {}; },
        writeVariables: function (data) { if (typeof replaceVariables === 'function') { replaceVariables(data, { type: 'script' }); } },
        headers: modelListHeaders, fetchUserHandle: kamiUserHandle,
        stamp: chatStamp, validStamp: sameChat,
        connections: function () {
          var choices = [{ value: '', label: '当前剧情连接' }];
          tavernCCProfiles().forEach(function (item) { choices.push({ value: 'profile:' + item.name, label: '酒馆：' + item.name }); });
          var poolRows = (typeof LLM_POOL !== 'undefined' && LLM_POOL && typeof LLM_POOL.list === 'function') ? LLM_POOL.list() : cfg.sumConfigs;
          poolRows.forEach(function (item) { choices.push({ value: 'config:' + item.name, label: '已存自定义：' + item.name }); });
          return choices;
        },
        canRun: function () { return !pipeline.running; },
        count: countText,
        openManual: function (trigger) { if (MANUAL_SEARCH_UI) { MANUAL_SEARCH_UI.open(trigger); } },
        raw: async function (request, selection, guard, meta) {
          function normalizeCustomApi(picked, fallbackUrl) {
            var src = picked.source || 'custom';
            var apiurl = String(fallbackUrl || picked.apiurl || '').trim();
            var model = String(picked.model || '').trim();
            if (src === 'makersuite') {
              apiurl = apiurl
                .replace(/\/+$/, '')
                .replace(/\/(?:chat\/completions|messages|models)$/i, '')
                .replace(/\/v1beta\/openai$/i, '')
                .replace(/\/(?:v1|v1beta)$/i, '')
                .replace(/\/+$/, '');
              model = model.replace(/^models\//i, '');
            }
            return { apiurl: apiurl, key: picked.key, model: model, source: src };
          }
          var task = (meta && meta.task) || 'web_search';
          function callRaw() { if (guard) { guard(); } return generateRaw(request); }
          if (typeof generateRaw !== 'function') { throw new Error('需要更新酒馆助手才能调用搜索模型'); }
          if (selection && typeof selection === 'object' && selection.custom_api) {
            request.custom_api = normalizeCustomApi(selection.custom_api, selection.custom_api.apiurl);
            return withRawRequest({ task: task, customApi: request.custom_api }, function () { return callRaw(); });
          }
          if (selection && selection.indexOf('profile:') === 0) {
            if (!findTavernProfile(selection.slice(8))) { throw new Error('所选酒馆连接已不存在，请重新选择搜索模型'); }
            var result;
            await withRawRequest({ task: task, profileName: selection.slice(8) }, async function () { result = await callRaw(); });
            return result;
          }
          if (selection && selection.indexOf('config:') === 0) {
            var name = selection.slice(7), picked = null;
            if (typeof LLM_POOL !== 'undefined' && LLM_POOL && typeof LLM_POOL.get === 'function') { picked = LLM_POOL.get(name); }
            if (!picked) { for (var i = 0; i < cfg.sumConfigs.length; i++) { if (cfg.sumConfigs[i].name === name) { picked = cfg.sumConfigs[i]; break; } } }
            var pickedUrl = picked ? (picked.apiurl || defaultApiUrl(picked.source)) : '';
            if (!picked || !pickedUrl || !picked.key || !picked.model) { throw new Error('所选自定义连接不存在或配置不完整，请在副模型配置中检查'); }
            request.custom_api = normalizeCustomApi(picked, pickedUrl);
            return withRawRequest({ task: task, customApi: request.custom_api }, function () { return callRaw(); });
          }
          return withRawRequest({ task: task }, function () { return callRaw(); });
        },
        stopRaw: function (id) { if (typeof stopGenerationById === 'function') { stopGenerationById(id); } },
        createMessages: function (messages) { if (typeof createChatMessages !== 'function') { throw new Error('缺少聊天消息接口'); } return createChatMessages(messages); },
        writeMessages: function (messages) { if (typeof setChatMessages !== 'function') { throw new Error('缺少聊天消息更新接口'); } return setChatMessages(messages); },
        on: typeof eventOn === 'function' ? eventOn : null,
        events: typeof tavern_events !== 'undefined' ? tavern_events : {},
        toast: function (kind, message) { toast(kind, message, '网络搜索'); }
      };
      searchEnv.nativeProbe = createKamiNativeSearchProbe(Object.assign({}, searchEnv, {pipeline:function(){return kamiResponsePipeline(HOST);},transport:createKamiResponseTransport(),canRun:function(){if(pipeline.running)return false;var ctx=stCtx(),processor=ctx&&ctx.streamingProcessor;if(processor&&processor.isFinished===false)return false;var stop=HDOC.getElementById('mes_stop');return !stop||HOST.getComputedStyle(stop).display==='none';}}));
      SEARCH = createKamiSearchService(searchEnv);
      if (searchEnv.nativeProbe) { try { var offProbe = searchEnv.nativeProbe.subscribe(function () { bridgeNotify(); }); unsubs.push({ stop: offProbe }); } catch (e) { } }
    }
    MANUAL_SEARCH_UI = createKamiManualSearchUi({search:SEARCH,llmPool:LLM_POOL,host:HOST,changed:function(){bridgeNotify();},copy:COPY,profiles:tavernCCProfiles,
      defaultTask:normalizeWebSearchManualSettings().llm.prompts.task,fetchModels:fetchLlmModelCatalog,toast:function(kind,text){toast(kind,text,'手动搜索');}});
    MANUAL_SEARCH_UI.ping();
    /* SOLVE Kernel v1（'kami' 命名空间）+ IndexedDB 图片库 + 生图服务 + 二次处理中心 */
    try {
      IMAGE_DB = createKamiImageDb({ indexedDB: HOST.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null), navigator: HOST.navigator || (typeof navigator !== 'undefined' ? navigator : null) });
    } catch (e) { log('图片数据库初始化失败：' + msgOf(e)); IMAGE_DB = null; }
    /* SOLVE Kernel v1（'kami' 命名空间）由 55-变量.js 权威持有；此处用延迟代理委托，仅在其未运行时按需兜底。 */
    var ownedSolve = null, proxySubs = [], boundTarget = null, boundOff = null, fallbackTimer = null;
    function emitProxySubs() {
      var list = proxySubs.slice();
      for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
      bridgeNotify();
    }
    function targetSolve() {
      if (HOST.KamiSolve && HOST.KamiSolve !== SOLVE_BRIDGE) { return HOST.KamiSolve; }
      return ownedSolve;
    }
    function rebindSolveTarget() {
      var next = targetSolve();
      if (next === boundTarget) { return next; }
      if (boundOff) { try { boundOff(); } catch (e) { } boundOff = null; }
      boundTarget = next;
      /* 55-变量.js 就位后立即释放临时兜底实例，杜绝双持租约 */
      if (ownedSolve && next && next !== ownedSolve) {
        var old = ownedSolve; ownedSolve = null;
        try { old.dispose(); } catch (e) { }
      }
      if (next && typeof next.subscribe === 'function') {
        boundOff = next.subscribe(emitProxySubs);
      }
      emitProxySubs();
      return next;
    }
    function ensureFallbackSolve() {
      if (disposed) { return null; }
      var cur = rebindSolveTarget();
      if (cur) { return cur; }
      try {
        ownedSolve = createKamiSolveBridge({
          host: HOST,
          getCustomSource: function () {
            if (HOST.KamiVars && typeof HOST.KamiVars.getSolveCustomSource === 'function') {
              return HOST.KamiVars.getSolveCustomSource();
            }
            return IMAGE_GEN ? IMAGE_GEN.getState().solveCustomSource : '';
          },
          onChanged: function () { emitProxySubs(); }
        });
        HOST.KamiSolve = ownedSolve;
        rebindSolveTarget();
      } catch (e) { log('SOLVE 兜底桥初始化失败：' + msgOf(e)); ownedSolve = null; }
      return ownedSolve;
    }
    function offlineStatus() {
      return { phase: 'offline', sessionPhase: 'offline', mode: 'none', version: '', schemaVersion: 5, defId: 'kami-state-v3', round: 0, error: '变量中枢尚未就绪', dirty: false, chatId: '', ready: false, characterCount: 0, threadCount: 0, worldCount: 0, outfitCount: 0 };
    }
    SOLVE_BRIDGE = {
      __isProxy: true,
      connect: function () { var t = ensureFallbackSolve(); return t ? t.connect() : Promise.resolve(false); },
      ensureMigrated: function () { return Promise.resolve(false); },
      hasLegacyData: function () { return false; },
      parseOperations: function (text) { var t = targetSolve(); if (!t || !t.parseOperations) { throw new Error('SOLVE 内核未就绪'); } return t.parseOperations(text); },
      ready: function () { var t = targetSolve(); return !!(t && t.ready()); },
      status: function () { var t = targetSolve(); return t ? t.status() : offlineStatus(); },
      getUnifiedCharacters: function () { var t = targetSolve(); return (t && t.getUnifiedCharacters) ? t.getUnifiedCharacters() : {}; },
      getNarrativeCharacters: function () { var t = targetSolve(); return t ? t.getNarrativeCharacters() : {}; },
      getVisualCharacters: function () { var t = targetSolve(); return t ? t.getVisualCharacters() : {}; },
      getOutfits: function () { var t = targetSolve(); return (t && t.getOutfits) ? t.getOutfits() : ((t && t.getVisualOutfits) ? t.getVisualOutfits() : {}); },
      getVisualOutfits: function () { var t = targetSolve(); return t ? t.getVisualOutfits() : {}; },
      getFolders: function () { var t = targetSolve(); return (t && t.getFolders) ? t.getFolders() : ((t && t.getVisualFolders) ? t.getVisualFolders() : { characters: [], outfits: [] }); },
      getVisualFolders: function () { var t = targetSolve(); return t ? t.getVisualFolders() : { characters: [], outfits: [] }; },
      createVisualFolder: function (k, n) { var t = targetSolve(); return t ? t.createVisualFolder(k, n) : Promise.reject(new Error('SOLVE 未就绪')); },
      renameVisualFolder: function (k, a, b) { var t = targetSolve(); return t ? t.renameVisualFolder(k, a, b) : Promise.reject(new Error('SOLVE 未就绪')); },
      deleteVisualFolder: function (k, n) { var t = targetSolve(); return t ? t.deleteVisualFolder(k, n) : Promise.reject(new Error('SOLVE 未就绪')); },
      getAllCharacters: function () { var t = targetSolve(); return t ? t.getAllCharacters() : []; },
      getFloorImagetags: function (fk) { var t = targetSolve(); return t ? t.getFloorImagetags(fk) : []; },
      setFloorImagetags: function (fk, items) { var t = targetSolve(); return t ? t.setFloorImagetags(fk, items) : Promise.reject(new Error('SOLVE 未就绪')); },
      upsertCharacter: function (id, n, v, m) { var t = targetSolve(); return t ? t.upsertCharacter(id, n, v, m) : Promise.reject(new Error('SOLVE 未就绪')); },
      removeCharacter: function (id) { var t = targetSolve(); return t ? t.removeCharacter(id) : Promise.reject(new Error('SOLVE 未就绪')); },
      upsertOutfit: function (id, o) { var t = targetSolve(); return t ? t.upsertOutfit(id, o) : Promise.reject(new Error('SOLVE 未就绪')); },
      removeOutfit: function (id) { var t = targetSolve(); return t ? t.removeOutfit(id) : Promise.reject(new Error('SOLVE 未就绪')); },
      submitOps: function (ops, opts) { var t = targetSolve(); return t ? t.submitOps(ops, opts) : Promise.reject(new Error('SOLVE 未就绪')); },
      getThreads: function () { var t = targetSolve(); return (t && t.getThreads) ? t.getThreads() : ((t && t.getNarrativeThreads) ? t.getNarrativeThreads() : {}); },
      getNarrativeThreads: function () { var t = targetSolve(); return t ? t.getNarrativeThreads() : {}; },
      upsertThread: function (id, p) { var t = targetSolve(); return t ? t.upsertThread(id, p) : Promise.reject(new Error('SOLVE 未就绪')); },
      stepThread: function (id, d) { var t = targetSolve(); return t ? t.stepThread(id, d) : Promise.reject(new Error('SOLVE 未就绪')); },
      removeThread: function (id) { var t = targetSolve(); return t ? t.removeThread(id) : Promise.reject(new Error('SOLVE 未就绪')); },
      getHeadId: function () { var t = targetSolve(); return (t && t.getHeadId) ? t.getHeadId() : undefined; },
      getPlaces: function () { var t = targetSolve(); return (t && t.getPlaces) ? t.getPlaces() : {}; },
      getFactions: function () { var t = targetSolve(); return (t && t.getFactions) ? t.getFactions() : {}; },
      getBuildings: function () { var t = targetSolve(); return (t && t.getBuildings) ? t.getBuildings() : {}; },
      getItems: function () { var t = targetSolve(); return (t && t.getItems) ? t.getItems() : {}; },
      getAbilities: function () { var t = targetSolve(); return (t && t.getAbilities) ? t.getAbilities() : {}; },
      getPendingNarrations: function () { var t = targetSolve(); return (t && t.getPendingNarrations) ? t.getPendingNarrations() : []; },
      ensureUserCharacter: function () { var t = targetSolve(); return (t && t.ensureUserCharacter) ? t.ensureUserCharacter() : Promise.resolve({ ok: false }); },
      getWorldEntries: function () { var t = targetSolve(); return (t && t.getWorldEntries) ? t.getWorldEntries() : {}; },
      upsertWorldEntry: function (id, p) { var t = targetSolve(); return (t && t.upsertWorldEntry) ? t.upsertWorldEntry(id, p) : Promise.reject(new Error('SOLVE 未就绪')); },
      removeWorldEntry: function (id) { var t = targetSolve(); return (t && t.removeWorldEntry) ? t.removeWorldEntry(id) : Promise.reject(new Error('SOLVE 未就绪')); },
      transferWallet: function (a, b, c, d) { var t = targetSolve(); return (t && t.transferWallet) ? t.transferWallet(a, b, c, d) : Promise.reject(new Error('SOLVE 未就绪')); },
      getSceneCurrent: function () { var t = targetSolve(); return (t && t.getSceneCurrent) ? t.getSceneCurrent() : null; },
      getFloorScene: function (fk) { var t = targetSolve(); return (t && t.getFloorScene) ? t.getFloorScene(fk) : null; },
      setFloorScene: function (fk, p, o) { var t = targetSolve(); return (t && t.setFloorScene) ? t.setFloorScene(fk, p, o) : Promise.reject(new Error('SOLVE 未就绪')); },
      updateSceneCurrent: function (p) { var t = targetSolve(); return (t && t.updateSceneCurrent) ? t.updateSceneCurrent(p) : Promise.reject(new Error('SOLVE 未就绪')); },
      formatNarrativeContext: function () { var t = targetSolve(); return t ? t.formatNarrativeContext() : ''; },
      formatThreadsContext: function () { var t = targetSolve(); return t ? t.formatThreadsContext() : ''; },
      formatSceneContext: function () { var t = targetSolve(); return (t && t.formatSceneContext) ? t.formatSceneContext() : ''; },
      getRound: function () { var t = targetSolve(); return (t && t.getRound) ? t.getRound() : 0; },
      getValue: function (p) { var t = targetSolve(); return (t && t.getValue) ? t.getValue(p) : undefined; },
      projectToon: function (v) { var t = targetSolve(); return (t && t.projectToon) ? t.projectToon(v) : ''; },
      projectJson: function (v) { var t = targetSolve(); return (t && t.projectJson) ? t.projectJson(v) : ''; },
      getSchemaText: function (o) { var t = targetSolve(); return (t && t.getSchemaText) ? t.getSchemaText(o) : ''; },
      getGuide: function (o) { var t = targetSolve(); return (t && t.getGuide) ? t.getGuide(o) : ''; },
      getLastFeedback: function () { var t = targetSolve(); return (t && t.getLastFeedback) ? t.getLastFeedback() : []; },
      getContextPreview: function (o) { var t = targetSolve(); return (t && t.getContextPreview) ? t.getContextPreview(o) : null; },
      getModules: function () { var t = targetSolve(); return (t && t.getModules) ? t.getModules() : []; },
      setModule: function (n, e) { var t = targetSolve(); return (t && t.setModule) ? t.setModule(n, e) : Promise.resolve(null); },
      getSettings: function () { var t = targetSolve(); return (t && t.getSettings) ? t.getSettings() : null; },
      setSettings: function (p) { var t = targetSolve(); return (t && t.setSettings) ? t.setSettings(p) : Promise.resolve(null); },
      deleteFloorScene: function (fk) { var t = targetSolve(); return (t && t.deleteFloorScene) ? t.deleteFloorScene(fk) : Promise.reject(new Error('SOLVE 未就绪')); },
      deleteFloorImagetags: function (fk) { var t = targetSolve(); return (t && t.deleteFloorImagetags) ? t.deleteFloorImagetags(fk) : Promise.reject(new Error('SOLVE 未就绪')); },
      previewOps: function (ops) { var t = targetSolve(); return (t && t.previewOps) ? t.previewOps(ops) : Promise.reject(new Error('SOLVE 未就绪')); },
      getHistory: function () { var t = targetSolve(); return (t && t.getHistory) ? t.getHistory() : []; },
      inspectCommit: function (id) { var t = targetSolve(); return (t && t.inspectCommit) ? t.inspectCommit(id) : Promise.reject(new Error('SOLVE 未就绪')); },
      compareCommits: function (a, b) { var t = targetSolve(); return (t && t.compareCommits) ? t.compareCommits(a, b) : Promise.reject(new Error('SOLVE 未就绪')); },
      undoUser: function (o) { var t = targetSolve(); return (t && t.undoUser) ? t.undoUser(o) : Promise.reject(new Error('SOLVE 未就绪')); },
      replayMessage: function (i) { var t = targetSolve(); return (t && t.replayMessage) ? t.replayMessage(i) : Promise.reject(new Error('SOLVE 未就绪')); },
      replayFrom: function (i) { var t = targetSolve(); return (t && t.replayFrom) ? t.replayFrom(i) : Promise.reject(new Error('SOLVE 未就绪')); },
      reprocessLatest: function () { var t = targetSolve(); return (t && t.reprocessLatest) ? t.reprocessLatest() : Promise.reject(new Error('SOLVE 未就绪')); },
      rebuild: function () { var t = targetSolve(); return (t && t.rebuild) ? t.rebuild() : Promise.reject(new Error('SOLVE 未就绪')); },
      subscribe: function (fn) {
        if (typeof fn !== 'function') { return function () { }; }
        proxySubs.push(fn);
        return function () { proxySubs = proxySubs.filter(function (x) { return x !== fn; }); };
      },
      dispose: function () {
        if (fallbackTimer !== null) { try { HOST.clearTimeout(fallbackTimer); } catch (e) { } fallbackTimer = null; }
        if (boundOff) { try { boundOff(); } catch (e) { } boundOff = null; }
        boundTarget = null;
        proxySubs = [];
        if (ownedSolve) {
          var old = ownedSolve; ownedSolve = null;
          try { if (HOST.KamiSolve === old) { delete HOST.KamiSolve; } } catch (e) { }
          try { old.dispose(); } catch (e) { }
        }
      }
    };
    rebindSolveTarget();
    var onVarsReady = function () { if (!disposed) { rebindSolveTarget(); } };
    HDOC.addEventListener('kami:vars-ready', onVarsReady);
    unsubs.push({ stop: function () { try { HDOC.removeEventListener('kami:vars-ready', onVarsReady); } catch (e) { } } });
    var readToolVars = function () { return typeof getVariables === 'function' ? getVariables({ type: 'script' }) || {} : {}; };
    var writeToolVars = function (data) { if (typeof replaceVariables === 'function') { replaceVariables(data, { type: 'script' }); } };
    var PRESET_TEXT2IMG_ID = 'prompt_1789310982400_v7fihu3';
    var PRESET_CHAR_ARCHIVE_ID = '3ef16a01-56ce-4c5a-ba6c-4310361bbdda';
    var PRESET_WORLD_THREADS_ID = 'prompt_kami_world_threads_task';
    var presetSubOff = null;
    var getPresetBridge = function () {
      try {
        var pb = HOST.KamiPreset && typeof HOST.KamiPreset.presetBridge === 'function' ? HOST.KamiPreset.presetBridge() : null;
        if (pb && !presetSubOff && typeof pb.subscribe === 'function') {
          presetSubOff = pb.subscribe(function () {
            if (disposed) { return; }
            bridgeNotify();
            if (POSTPROC && typeof POSTPROC.notifyThreads === 'function') { POSTPROC.notifyThreads(); }
            try {
              if (HOST && HOST.document && typeof HOST.CustomEvent === 'function') {
                HOST.document.dispatchEvent(new HOST.CustomEvent('kami:solve-changed', { detail: { phase: 'preset' } }));
              }
            } catch (e) { }
          });
          unsubs.push({ stop: function () { if (presetSubOff) { try { presetSubOff(); } catch (e) { } presetSubOff = null; } } });
        }
        return pb;
      } catch (e) { return null; }
    };
    var presetSync = {
      getImageCountRange: function () {
        var pb = getPresetBridge();
        if (!pb) { return null; }
        var v = pb.view();
        if (!v || !v.ok || !v.state || !v.state.vars) { return null; }
        var mn = Number(v.state.vars.image_count_min), mx = Number(v.state.vars.image_count_max);
        if (!Number.isFinite(mn) && !Number.isFinite(mx)) { return null; }
        var lo = Number.isFinite(mn) ? Math.max(0, Math.round(mn)) : 4;
        var hi = Number.isFinite(mx) ? Math.max(lo, Math.round(mx)) : Math.max(lo, 8);
        return { min: lo, max: hi };
      },
      setImageCountRange: function (min, max) {
        var pb = getPresetBridge();
        if (!pb) { return false; }
        var lo = Math.max(0, Math.round(Number(min) || 0));
        var hi = Math.max(lo, Math.round(Number(max) || lo));
        try {
          pb.setVar('image_count_min', lo);
          pb.setVar('image_count_max', hi);
          return true;
        } catch (e) { return false; }
      },
      isText2ImgEnabled: function () {
        var pb = getPresetBridge();
        if (!pb) { return false; }
        var v = pb.view();
        return !!(v && v.ok && v.state && v.state.on && v.state.on[PRESET_TEXT2IMG_ID]);
      },
      disableText2Img: function () {
        var pb = getPresetBridge();
        if (!pb) { return { ok: false, msg: '预设设置未就绪' }; }
        var v = pb.view();
        if (!v || !v.ok || !v.state || !v.state.on) { return { ok: false, msg: '无法读取预设状态' }; }
        if (!v.state.on[PRESET_TEXT2IMG_ID]) {
          return { ok: true, alreadyOff: true };
        }
        return pb.toggle(PRESET_TEXT2IMG_ID);
      },
      isCharArchiveEnabled: function () {
        var pb = getPresetBridge();
        if (!pb) { return true; }
        var v = pb.view();
        if (!v || !v.ok || !v.state || !v.state.on) { return true; }
        return v.state.on[PRESET_CHAR_ARCHIVE_ID] !== false;
      },
      isWorldThreadsEnabled: function () {
        var pb = getPresetBridge();
        if (!pb) { return true; }
        var v = pb.view();
        if (!v || !v.ok || !v.state || !v.state.on) { return true; }
        return v.state.on[PRESET_WORLD_THREADS_ID] !== false;
      }
    };
    var TAG_CATALOG = null;
    try {
      if (typeof createKamiTagCatalogService === 'function') {
        TAG_CATALOG = createKamiTagCatalogService({
          db: IMAGE_DB,
          host: HOST,
          fetcher: function (u, o) { return (HOST && HOST.fetch ? HOST.fetch(u, o) : fetch(u, o)); },
          onChanged: function () { bridgeNotify(); }
        });
      }
    } catch (e) { log('标签超市初始化失败：' + msgOf(e)); TAG_CATALOG = null; }
    try {
      IMAGE_GEN = createKamiImageService({
        host: HOST, db: IMAGE_DB, solve: SOLVE_BRIDGE, tagCatalog: TAG_CATALOG, presetSync: presetSync,
        getPostProc: function () { return POSTPROC; },
        readVariables: readToolVars, writeVariables: writeToolVars,
        context: stCtx, localStorage: hostLocalStorage,
        fetcher: function (u, o) { return (HOST && HOST.fetch ? HOST.fetch(u, o) : fetch(u, o)); },
        toast: function (kind, msg) { toast(kind, msg, '生图'); },
        onChanged: function () { bridgeNotify(); }
      });
      HOST.KamiImageGen = IMAGE_GEN;
    } catch (e) { log('生图服务初始化失败：' + msgOf(e)); IMAGE_GEN = null; }
    try {
      POSTPROC = createKamiPostProcService({
        host: HOST, llmPool: LLM_POOL, solve: SOLVE_BRIDGE, presetSync: presetSync,
        getImageDelims: function () {
          var stImg = IMAGE_GEN ? IMAGE_GEN.getState() : null;
          return { openDelim: (stImg && stImg.openDelim) || 'image###', closeDelim: (stImg && stImg.closeDelim) || '###' };
        },
        getImageContext: function () {
          var stImg = IMAGE_GEN ? IMAGE_GEN.getState() : null;
          return {
            allowModelSize: stImg ? !!stImg.allowModelSize : true,
            setAllowModelSize: function (v) { if (IMAGE_GEN && typeof IMAGE_GEN.setAllowModelSizeQuiet === 'function') { IMAGE_GEN.setAllowModelSizeQuiet(!!v); } },
            openDelim: (stImg && stImg.openDelim) || 'image###',
            closeDelim: (stImg && stImg.closeDelim) || '###',
            charTemplates: stImg && Array.isArray(stImg.charTemplates) ? stImg.charTemplates : [],
            outfitTemplates: stImg && Array.isArray(stImg.outfitTemplates) ? stImg.outfitTemplates : [],
            charFolders: stImg && Array.isArray(stImg.charFolders) ? stImg.charFolders : [],
            outfitFolders: stImg && Array.isArray(stImg.outfitFolders) ? stImg.outfitFolders : []
          };
        },
        readVariables: readToolVars, writeVariables: writeToolVars,
        context: stCtx, localStorage: hostLocalStorage,
        raw: searchEnv ? searchEnv.raw : async function () { throw new Error('模型调用接口未就绪'); },
        stopRaw: function (id) { if (typeof stopGenerationById === 'function') { stopGenerationById(id); } },
        fetchModels: fetchLlmModelCatalog, profiles: tavernCCProfiles, copy: COPY,
        writeMessages: function (messages) { if (typeof setChatMessages === 'function') { return setChatMessages(messages); } },
        clearFloorSlots: function (mesIdx, fk, source, oldItems) {
          return (IMAGE_GEN && typeof IMAGE_GEN.clearFloorSlots === 'function')
            ? IMAGE_GEN.clearFloorSlots(mesIdx, fk, source, oldItems)
            : Promise.resolve();
        },
        toast: function (kind, msg) { toast(kind, msg, '二次处理'); },
        onFloorImagetags: function (mesIdx) {
          if (IMAGE_GEN) {
            IMAGE_GEN.notifyGlobal();
            if (typeof IMAGE_GEN.notifySlotsChanged === 'function') { IMAGE_GEN.notifySlotsChanged(mesIdx); }
            var ctxNow = stCtx();
            var msgNow = ctxNow && ctxNow.chat && ctxNow.chat[mesIdx];
            if (msgNow) {
              var slots = IMAGE_GEN.slotApi().getFloorSlots(mesIdx, String(msgNow.mes || ''));
              IMAGE_GEN.slotApi().maybeAutoTriggerFloor(mesIdx, slots);
            }
          }
        },
        onNarrativeUpdated: function () {
          if (IMAGE_GEN) { IMAGE_GEN.notifyGlobal(); }
        },
        onChanged: function () { bridgeNotify(); }
      });
      HOST.KamiPostProc = POSTPROC;
    } catch (e) { log('二次处理服务初始化失败：' + msgOf(e)); POSTPROC = null; }
    if (SOLVE_BRIDGE) {
      /* 仅当 55-变量.js 未在短宽限期内注册权威实例时，才惰性启动兜底 SOLVE 连接 */
      fallbackTimer = HOST.setTimeout(function () {
        fallbackTimer = null;
        if (!disposed && SOLVE_BRIDGE && !targetSolve()) {
          var fb = ensureFallbackSolve();
          if (fb) { fb.connect(); }
        }
      }, 1500);
    }
    function ingestThreads(target) {
      if (typeof POSTPROC.ingestMainWorldThreads !== 'function') { return; }
      POSTPROC.ingestMainWorldThreads(target).then(function (result) {
        if (disposed || result.skipped || result.dedup) { return; }
        if (result.offline) { log('暗线未写入，SOLVE 尚未就绪'); }
        else if (result.error) { log('暗线写入失败：' + result.error); }
        else if (result.warnings && result.warnings.length) { log('暗线处理提示：' + result.warnings.join('、')); }
      }).catch(function (err) { log('暗线处理失败：' + msgOf(err)); });
    }
    function varsHubAlive() {
      return !!(HOST.KamiVars && typeof HOST.KamiVars.alive === 'function' && HOST.KamiVars.alive());
    }
    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined' && tavern_events.GENERATION_ENDED) {
      try {
        unsubs.push(eventOn(tavern_events.GENERATION_ENDED, function () {
          if (!disposed && POSTPROC) {
            if (!varsHubAlive()) {
              if (typeof POSTPROC.ingestMainCharSetting === 'function') { POSTPROC.ingestMainCharSetting(-1).catch(function () { }); }
              ingestThreads(-1);
            }
            POSTPROC.onGenerationEnded();
          }
        }));
      } catch (e) { }
    }
    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined' && tavern_events.MESSAGE_RECEIVED) {
      try {
        unsubs.push(eventOn(tavern_events.MESSAGE_RECEIVED, function (mesId) {
          if (!disposed && POSTPROC) {
            var targetId = typeof mesId === 'number' ? mesId : -1;
            if (!varsHubAlive()) {
              if (typeof POSTPROC.ingestMainCharSetting === 'function') { POSTPROC.ingestMainCharSetting(targetId).catch(function () { }); }
              ingestThreads(targetId);
            }
            if (typeof POSTPROC.refreshFloorButtons === 'function') { POSTPROC.refreshFloorButtons(); }
          }
        }));
      } catch (e) { }
    }
    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined') {
      ['CHAT_CHANGED', 'CHARACTER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'MESSAGE_DELETED', 'GENERATION_ENDED'].forEach(function (evName) {
        if (!tavern_events[evName]) { return; }
        try {
          unsubs.push(eventOn(tavern_events[evName], function () {
            if (!disposed && POSTPROC && typeof POSTPROC.refreshFloorButtons === 'function') {
              POSTPROC.refreshFloorButtons();
            }
          }));
        } catch (e) { }
      });
    }
    var promptChanged = function (event) {
      var target = event.target;
      if (target && target.closest && target.closest('.prompt-manager-toggle-action, [id$="prompt_manager_popup_entry_form_save"]')) {
        HOST.setTimeout(function () {
          if (disposed) { return; }
          if (SEARCH) { SEARCH.syncTask(); }
          if (POSTPROC && POSTPROC.isIllustrationLinked() && presetSync.isText2ImgEnabled()) {
            POSTPROC.setIllustrationLink(false);
            toast('warning', '已开启预设「文生图」，已自动关闭「二次处理插图」以避免重复插图', '插图互斥');
          }
        }, 0);
      }
    };
    HDOC.addEventListener('click', promptChanged, true); unsubs.push({ stop: function () { HDOC.removeEventListener('click', promptChanged, true); } });
  }

  function disposeToolboxServices() {
    if (POSTPROC) { try { POSTPROC.shutdown(); } catch (e) { } POSTPROC = null; }
    if (IMAGE_GEN) { try { IMAGE_GEN.shutdown(); } catch (e) { } IMAGE_GEN = null; }
    if (SOLVE_BRIDGE) { try { SOLVE_BRIDGE.dispose(); } catch (e) { } SOLVE_BRIDGE = null; }
    IMAGE_DB = null;
    try { if (HOST.KamiPostProc) { delete HOST.KamiPostProc; } } catch (e5) { }
    try { if (HOST.KamiImageGen) { delete HOST.KamiImageGen; } } catch (e6) { }
    /* 绝不删除 55-变量.js 持有的权威 HOST.KamiSolve（代理 dispose 只清自己创建的兜底实例） */
    if (MANUAL_SEARCH_UI) { try { MANUAL_SEARCH_UI.dispose(); } catch (e) { } MANUAL_SEARCH_UI = null; }
    if (SEARCH) { try { SEARCH.shutdown(); } catch (e) { } SEARCH = null; }
    try { if (HOST.KamiToolbox && HOST.KamiToolbox.__instance === INSTANCE_ID) { delete HOST.KamiToolbox; } } catch (e3) { }
    try { if (window.KamiToolbox && window.KamiToolbox.__instance === INSTANCE_ID) { delete window.KamiToolbox; } } catch (e4) { }
  }
