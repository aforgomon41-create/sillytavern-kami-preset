/* 新前端工具箱（05 号「🧪 工具箱」）用的读写桥。
   界面换成新运行库的 React 面板，逻辑与状态仍全部留在本脚本：桥只给纯数据快照（get）和动作，
   有变化时通知订阅者（renderContent / renderStatus / 搜索服务 / 手动搜索都会叫 bridgeNotify）。 */
  var bridgeSubs = [], bridgeVer = 0, bridgeQueued = false;
  /* 分模块通知：传模块名时只叫该模块的订阅者；不传（旧调用）仍叫全部，保持兼容 */
  var bridgeChannels = Object.create(null);
  function bridgeChannel(name) {
    var ch = bridgeChannels[name];
    if (!ch) { ch = bridgeChannels[name] = { ver: 0, subs: [], queued: false }; }
    return ch;
  }
  function bridgeFlush(list) {
    var copy = list.slice();
    for (var i = 0; i < copy.length; i++) { try { copy[i](); } catch (e) { } }
  }
  function bridgeScheduleGlobal() {
    if (bridgeQueued || !bridgeSubs.length) { return; }
    bridgeQueued = true;
    Promise.resolve().then(function () { bridgeQueued = false; bridgeFlush(bridgeSubs); });
  }
  function bridgeScheduleChannel(ch) {
    if (ch.queued || !ch.subs.length) { return; }
    ch.queued = true;
    Promise.resolve().then(function () { ch.queued = false; bridgeFlush(ch.subs); });
  }
export function bridgeNotify(module) {
    bridgeVer++;
    if (module) {
      var only = bridgeChannel(String(module));
      only.ver++;
      bridgeScheduleChannel(only);
      return;
    }
    var names = Object.keys(bridgeChannels);
    for (var n = 0; n < names.length; n++) {
      var ch = bridgeChannels[names[n]];
      ch.ver++;
      bridgeScheduleChannel(ch);
    }
    bridgeScheduleGlobal();
  }
  function bridgeModule(name) {
    var ch = bridgeChannel(name);
    return {
      version: function () { return ch.ver; },
      subscribe: function (fn) {
        ch.subs.push(fn);
        return function () { ch.subs = ch.subs.filter(function (x) { return x !== fn; }); };
      }
    };
  }
  /* 同一版本内反复读快照直接复用：面板重画或父组件刷新时不再重复解析 */
  function bridgeMemoGet(name, build) {
    var ch = bridgeChannel(name), lastVer = -1, lastValue;
    return function () {
      if (lastVer === ch.ver) { return lastValue; }
      lastValue = build();
      lastVer = ch.ver;
      return lastValue;
    };
  }
  function bridgeMemoApi(name, api, methods) {
    if (!api) { return api; }
    var ch = bridgeChannel(name), memoVer = -1, cached = Object.create(null);
    var out = {};
    Object.keys(api).forEach(function (k) { out[k] = api[k]; });
    (methods || ['get']).forEach(function (k) {
      if (typeof api[k] !== 'function') { return; }
      var fn = api[k].bind(api);
      /* 生图等服务按参数分区取快照（get('overview') / get('artist')…），缓存键要带上参数 */
      out[k] = function (arg) {
        var key = arg === undefined ? '' : String(arg);
        if (memoVer !== ch.ver) { memoVer = ch.ver; cached = Object.create(null); }
        if (!(key in cached)) { cached[key] = fn(arg); }
        return cached[key];
      };
    });
    return out;
  }
  function bridgeSubscribe(fn) {
    bridgeSubs.push(fn);
    return function () { bridgeSubs = bridgeSubs.filter(function (x) { return x !== fn; }); };
  }
  function bridgeGuard(p) {
    return Promise.resolve(p).then(function (r) { bridgeNotify(); return r; }, function (e) { toast('error', msgOf(e)); bridgeNotify(); return undefined; });
  }
  function compressBridge() {
    var get = bridgeMemoGet('compress', function () {
        var roll = rollInfo(), entry = summaryInfo(), len = chatLen();
        return {
          roll: roll.ok ? { ok: true, enabled: !!roll.enabled, depth: roll.minDepth } : { ok: false, error: String(roll.error || '') },
          batchOn: !!cfg.batchOn && !(roll.ok && roll.enabled), keepRounds: cfg.keepRounds || 10, batchRounds: cfg.batchRounds || 10,
          grandOn: !!cfg.grandOn, threshold: cfg.threshold, keep: cfg.keep, chunk: cfg.chunk,
          pins: st.pins.slice(), maxFloor: Math.max(0, len - 1),
          blocks: st.blocks.map(function (b, i) { return { from: b.from, to: b.to, depth: (b.depth === null || b.depth === undefined) ? null : b.depth, text: b.text, suspect: st.suspect.indexOf(i) >= 0 }; }),
          pending: st.pending.map(function (p) { return { from: p.from, to: p.to }; }),
          orphans: st.orphan.length, error: st.error || null, notice: st.notice.slice(), lorebook: st.lbName || '',
          entry: entry.ok ? { ok: true, enabled: !!entry.enabled, name: entry.name } : { ok: false, error: String(entry.error || '') },
          measured: (measure.last && measure.last.total) || 0,
          pipeline: { running: !!pipeline.running, done: pipeline.done, total: pipeline.total },
          lastError: lastError
        };
      });
    return {
      get: get,
      setHistoryMode: function (mode) { return bridgeGuard(selectHistoryMode(mode)); },
      setRoll: function (on) {
        var r = rollInfo();
        if (!r.ok) { toast('error', COPY.toasts.toggleFail.replace('{err}', r.error)); return Promise.resolve(); }
        if (!!r.enabled === !!on) { return Promise.resolve(); }
        return bridgeGuard(toggleMode('roll'));
      },
      setGrand: function (on) { if (!!cfg.grandOn === !!on) { return Promise.resolve(); } return bridgeGuard(toggleMode('grand')); },
      setNumber: function (key, value) { return bridgeGuard(applyNum(key, value, null)); },
      run: function () { return bridgeGuard(runPipeline('manual')); },
      unhideAll: function () { return bridgeGuard(unhideAll()); },
      clearData: function () { return bridgeGuard(clearChatData()); },
      addPin: function (n) { return bridgeGuard(addPin(String(n), false)); },
      removePin: function (n) { return bridgeGuard(addPin(String(n), true)); },
      refresh: function (reason) { return bridgeGuard(refreshState(reason || '手动刷新')); },
      repairOrphans: function () { return bridgeGuard(repairOrphans()); },
      setEntry: function (on) {
        var info = summaryInfo();
        if (!info.ok) { toast('error', info.error); return Promise.resolve(); }
        return bridgeGuard(writeSummaryEntry(!!on).then(function () { renderContent(); renderStatus(); }));
      }
    };
  }
  var compressLlmBridge = null, compressLlmWrap = null, compressApiCache = null;
  function toolboxBridge() {
    if (!compressLlmBridge) {
      compressLlmBridge = createKamiLlmBridge({ state: cfg, pool: LLM_POOL, editor: compressLlmEditor, models: cachedModelList, fetch: fetchModelList,
        busy: function () { return fetchState === 'busy'; }, profiles: tavernCCProfiles });
    }
    if (!compressLlmWrap) { compressLlmWrap = bridgeMemoApi('compress', compressLlmBridge, ['get']); }
    if (!compressApiCache) { compressApiCache = compressBridge(); }
    var manual = null;
    if (SEARCH && MANUAL_SEARCH_UI) {
      var manualStatus = bridgeMemoGet('manual', function () { return SEARCH.status(); });
      manual = {
        llm: bridgeMemoApi('manual', MANUAL_SEARCH_UI.llm(), ['get']),
        lastTopic: MANUAL_SEARCH_UI.lastTopic,
        setShortcut: MANUAL_SEARCH_UI.setShortcut,
        search: function (topic) { return SEARCH.search(topic); },
        cancel: function (reason) { SEARCH.cancel(reason || '手动搜索已中断'); bridgeNotify('manual'); },
        subscribeProgress: function (fn) { return SEARCH.subscribeProgress(fn); },
        status: manualStatus
      };
    }
    var search = SEARCH && SEARCH.bridge ? bridgeMemoApi('search', SEARCH.bridge(), ['get']) : null;
    var postprocBase = POSTPROC ? POSTPROC.bridge() : null;
    var postproc = postprocBase ? (function () {
      var out = {};
      Object.keys(postprocBase).forEach(function (k) { out[k] = postprocBase[k]; });
      /* 二次处理自己按修订号缓存快照（连 SOLVE 变化也会作废），这里直接透传 */
      if (typeof postprocBase.get === 'function') { out.get = postprocBase.get.bind(postprocBase); }
      if (postprocBase.llm) { out.llm = bridgeMemoApi('postproc', postprocBase.llm, ['get']); }
      if (postprocBase.illustrationLlm) { out.illustrationLlm = bridgeMemoApi('postproc', postprocBase.illustrationLlm, ['get']); }
      return out;
    })() : null;
    var imageGen = IMAGE_GEN ? bridgeMemoApi('image', IMAGE_GEN.bridge(), ['get']) : null;
    return {
      version: function () { return bridgeVer; },
      subscribe: bridgeSubscribe,
      scope: bridgeModule,
      cache: {
        world: function () {
          var state = HOST.KamiNameWrap?.worldCacheStatus?.();
          return {enabled:!!cfg.cacheWorld, supported:!!state, report:state?.report || null};
        },
        setWorld: function (v) { cfg.cacheWorld = !!v; saveVars(); bridgeNotify('cache'); },
        enabled: function () { return !!cfg.cacheSession; },
        setEnabled: function (v) { cfg.cacheSession = !!v; saveVars(); bridgeNotify('cache'); },
        status: function () { return cacheSession ? cacheSession.status() : {supported:false,route:'',note:'当前酒馆未提供会话标识支持'}; },
        stats: function () { return HOST.KamiCacheStats?.get() || null; },
        subscribe: function (fn) { return HOST.KamiCacheStats?.subscribe(fn) || function () {}; }
      },
      compress: compressApiCache,
      llm: compressLlmWrap,
      llmPool: {
        list: function () { return LLM_POOL.snapshot(); },
        get: function (n) { return LLM_POOL.get(n); }
      },
      search: search,
      manual: manual,
      world: POSTPROC && POSTPROC.threadsApi ? POSTPROC.threadsApi() : null,
      postproc: postproc,
      imageGen: imageGen,
      copy: COPY
    };
  }
