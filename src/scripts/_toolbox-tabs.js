/* 工具箱入口与服务装配：界面由运行库的工具箱面板画（本脚本第二段「界面接线」），这里只留全局 API 与搜索服务。 */
  var toolboxTab = 'compress';
  var SEARCH = null, MANUAL_SEARCH_UI = null, SOLVE_BRIDGE = null, IMAGE_DB = null, IMAGE_GEN = null, POSTPROC = null;
  var VALID_TABS = ['compress', 'cache', 'search', 'postproc', 'image', 'other', 'update'];
export function openToolbox(key, sub) {
    if (key === 'world') { var ui = nextUi(); if (ui && ui.openWorld) ui.openWorld(sub); return; }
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
      historyPolicy: historyPolicy,
      worldCacheEnabled: function () { return cfg.cacheWorld === true; },
      worldCacheChanged: function () { bridgeNotify("cache"); },
      isCompressedFloor: function (id) { return st.hiddenByUs.indexOf(id) >= 0 && sameChat(loadedChatStamp); },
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
        host: HOST, document: HDOC, context: stCtx, changed: function () { bridgeNotify('search'); },
        /* 搜索进度只更新搜索页与手动搜索入口，不再让压缩 / 二次处理 / 生图 / 其他页跟着重画 */
        saveNotice: function () {
          if (MANUAL_SEARCH_UI && typeof MANUAL_SEARCH_UI.ping === 'function') { MANUAL_SEARCH_UI.ping(); }
          bridgeNotify('search');
          bridgeNotify('manual');
        },
        profile: withTavernProfile, profiles: tavernCCProfiles,
        legacyConfigs: function () { return cfg.sumConfigs; },
        modelRequest: modelListRequest, responseText: responseTextOf,
        readVariables: function () { return typeof getVariables === 'function' ? getVariables({ type: 'script' }) || {} : {}; },
        writeVariables: function (data) { return typeof replaceVariables === 'function' && replaceVariables(data, { type: 'script' }); },
        headers: modelListHeaders, fetchUserHandle: kamiUserHandle,
        resolveAccount: function () { return kamiResolveSharedScope(HOST, kamiUserHandle, modelListHeaders); },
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
      if (searchEnv.nativeProbe) { try { var offProbe = searchEnv.nativeProbe.subscribe(function () { bridgeNotify('search'); }); unsubs.push({ stop: offProbe }); } catch (e) { } }
    }
    MANUAL_SEARCH_UI = createKamiManualSearchUi({search:SEARCH,llmPool:LLM_POOL,host:HOST,changed:function(){bridgeNotify('manual');bridgeNotify('search');},copy:COPY,profiles:tavernCCProfiles,
      defaultTask:normalizeWebSearchManualSettings().llm.prompts.task,fetchModels:fetchLlmModelCatalog,toast:function(kind,text){toast(kind,text,'手动搜索');}});
    MANUAL_SEARCH_UI.ping();
    /* SOLVE Kernel v1（'kami' 命名空间）+ IndexedDB 图片库 + 生图服务 + 二次处理中心 */
    try {
      IMAGE_DB = createKamiImageDb({
        host: HOST, indexedDB: HOST.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null),
        navigator: HOST.navigator || (typeof navigator !== 'undefined' ? navigator : null),
        onBlocked: function () {
          if (!disposed) toast('warning', '图片库仍在等待连接。请关闭其他酒馆标签页，再刷新当前页面，无需清理图片缓存。', '生图');
        }
      });
    } catch (e) { log('图片数据库初始化失败：' + msgOf(e)); IMAGE_DB = null; }
    try {
      if (HOST.KamiSolve && typeof HOST.KamiSolve.dispose === 'function') {
        try { HOST.KamiSolve.dispose(); } catch (e0) { }
      }
      SOLVE_BRIDGE = createKamiSolveBridge({
        host: HOST,
        getCustomSource: function () { return IMAGE_GEN ? IMAGE_GEN.getState().solveCustomSource : ''; },
        onChanged: function () { bridgeNotify(); }
      });
      HOST.KamiSolve = SOLVE_BRIDGE;
    } catch (e) { log('SOLVE 桥初始化失败：' + msgOf(e)); SOLVE_BRIDGE = null; }
    var readToolVars = function () { return typeof getVariables === 'function' ? getVariables({ type: 'script' }) || {} : {}; };
    var writeToolVars = function (data) { return typeof replaceVariables === 'function' && replaceVariables(data, { type: 'script' }); };
    var PRESET_TEXT2IMG_ID = 'prompt_1789310982400_v7fihu3';
    var PRESET_CHAR_ARCHIVE_ID = '3ef16a01-56ce-4c5a-ba6c-4310361bbdda';
    var PRESET_WORLD_THREADS_ID = 'prompt_kami_world_threads_task';
    var PRESET_NSFW_BASE_ID = 'prompt_1789211733662_xia9ii1';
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
      sceneClockEnabled: function () {
        var pb = getPresetBridge(), v = pb && pb.view();
        return !!(v && v.ok && v.state && v.state.on && v.state.on.prompt_kami_scene_clock);
      },
      worldPace: function () {
        var pb = getPresetBridge(), v = pb && pb.view(), on = v && v.state && v.state.on || {};
        var ctx = stCtx(), entries = ctx && ctx.chatCompletionSettings && ctx.chatCompletionSettings.prompts;
        var active = Array.isArray(entries) && entries.find(function (p) {
          return on[p.identifier] && /setvar::kami_pace::[.\d]+/.test(p.content);
        });
        var m = active && /setvar::kami_pace::([.\d]+)/.exec(active.content);
        if (m && Number(m[1])>0) return Math.min(3,Number(m[1]));
        return on.prompt_1788958152723_dnu95j3 ? 1.5 : on.prompt_1788958211748_jr6lsvp ? 0.5 : 1;
      },
      isWorldThreadsEnabled: function () {
        var pb = getPresetBridge();
        if (!pb) { return true; }
        var v = pb.view();
        if (!v || !v.ok || !v.state || !v.state.on) { return true; }
        return v.state.on[PRESET_WORLD_THREADS_ID] !== false;
      },
      isNsfwEnabled: function () {
        var pb = getPresetBridge();
        if (!pb) { return false; }
        var v = pb.view();
        return !!(v && v.ok && v.state && v.state.on && v.state.on[PRESET_NSFW_BASE_ID]);
      }
    };
    var TAG_CATALOG = null;
    try {
      if (typeof createKamiTagCatalogService === 'function') {
        TAG_CATALOG = createKamiTagCatalogService({
          db: IMAGE_DB,
          host: HOST,
          fetcher: function (u, o) { return (HOST && HOST.fetch ? HOST.fetch(u, o) : fetch(u, o)); },
          onChanged: function () { bridgeNotify('image'); }
        });
      }
    } catch (e) { log('标签超市初始化失败：' + msgOf(e)); TAG_CATALOG = null; }
    try {
      IMAGE_GEN = createKamiImageService({
        host: HOST, db: IMAGE_DB, solve: SOLVE_BRIDGE, tagCatalog: TAG_CATALOG, presetSync: presetSync,
        getPostProc: function () { return POSTPROC; },
        readVariables: readToolVars, writeVariables: writeToolVars,
        context: stCtx, localStorage: hostLocalStorage, deferScope: true,
        fetcher: function (u, o) { return (HOST && HOST.fetch ? HOST.fetch(u, o) : fetch(u, o)); },
        toast: function (kind, msg) { toast(kind, msg, '生图'); },
        onChanged: function () { bridgeNotify('image'); }
      });
      HOST.KamiImageGen = IMAGE_GEN;
      IMAGE_GEN.notifySlotsChanged();
    } catch (e) { log('生图服务初始化失败：' + msgOf(e)); IMAGE_GEN = null; }
    try {
      POSTPROC = createKamiPostProcService({
        openWorld: function (target) { openToolbox('world',target); },
        openImage: function (sub) { openToolbox('image',sub); },
        archiveArt: IMAGE_GEN && IMAGE_GEN.archiveArt ? IMAGE_GEN.archiveArt() : null,
        host: HOST, llmPool: LLM_POOL, solve: SOLVE_BRIDGE, tagCatalog: TAG_CATALOG, presetSync: presetSync,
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
        onChanged: function () { bridgeNotify('postproc'); }
      });
      HOST.KamiPostProc = POSTPROC;
    } catch (e) { log('二次处理服务初始化失败：' + msgOf(e)); POSTPROC = null; }
    if (SOLVE_BRIDGE) {
      Promise.resolve().then(function () { if (!disposed && SOLVE_BRIDGE) { SOLVE_BRIDGE.connect(); } });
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
    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined' && tavern_events.GENERATION_ENDED) {
      try {
        unsubs.push(eventOn(tavern_events.GENERATION_ENDED, function () {
          if (!disposed && POSTPROC) {
            if (typeof POSTPROC.ingestMainCharSetting === 'function') { POSTPROC.ingestMainCharSetting(-1).catch(function () { }); }
            ingestThreads(-1);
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
            if (typeof POSTPROC.ingestMainCharSetting === 'function') { POSTPROC.ingestMainCharSetting(targetId).catch(function () { }); }
            ingestThreads(targetId);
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
            if (evName === 'CHAT_CHANGED' && !disposed && POSTPROC && typeof POSTPROC.cancel === 'function') {
              try { POSTPROC.cancel(); } catch (eCancel) { }
            }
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
    // 新工具箱可能已经接管父页。旧脚本迟到的注销只能移除自己的引用。
    try { if (POSTPROC && HOST.KamiPostProc === POSTPROC) { delete HOST.KamiPostProc; } } catch (e) { }
    try { if (IMAGE_GEN && HOST.KamiImageGen === IMAGE_GEN) { delete HOST.KamiImageGen; } } catch (e) { }
    try { if (SOLVE_BRIDGE && HOST.KamiSolve === SOLVE_BRIDGE) { delete HOST.KamiSolve; } } catch (e) { }
    if (POSTPROC) { try { POSTPROC.shutdown(); } catch (e) { } POSTPROC = null; }
    if (IMAGE_GEN) { try { IMAGE_GEN.shutdown(); } catch (e) { } IMAGE_GEN = null; }
    if (SOLVE_BRIDGE) { try { SOLVE_BRIDGE.dispose(); } catch (e) { } SOLVE_BRIDGE = null; }
    if (IMAGE_DB) { try { IMAGE_DB.dispose(); } catch (e) { } IMAGE_DB = null; }
    if (MANUAL_SEARCH_UI) { try { MANUAL_SEARCH_UI.dispose(); } catch (e) { } MANUAL_SEARCH_UI = null; }
    if (SEARCH) { try { SEARCH.shutdown(); } catch (e) { } SEARCH = null; }
    try { if (HOST.KamiToolbox && HOST.KamiToolbox.__instance === INSTANCE_ID) { delete HOST.KamiToolbox; } } catch (e3) { }
    try { if (window.KamiToolbox && window.KamiToolbox.__instance === INSTANCE_ID) { delete window.KamiToolbox; } } catch (e4) { }
  }
