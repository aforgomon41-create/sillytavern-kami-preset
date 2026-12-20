/* 生图核心服务（NovelAI 官渠/中转 + 并发队列 + Vibe Transfer + 画师串预设 + 角色模板/SOLVE衣柜 + 全重roll历史与多相册画廊）：
 * - 生图脚本只管生图与渲染，不管谁插入 tags；同时支持包裹符号（默认 image###...###）与二次处理 imagetags 双来源共存。
 * - API Key 按用户作用域隔离存本机 localStorage（kami-nai-keys-v1:<scope>:<connId>），绝不进入脚本变量与预设导出。
 * 零外部依赖，行首 export，供构建期内联。 */

export function createKamiImageService(env) {
  env = env || {};
  var host = env.host || (typeof window !== 'undefined' ? window : globalThis);
  var db = env.db;
  var solve = env.solve;
  var tagCatalog = env.tagCatalog || null;
  var presetSync = env.presetSync || null;
  var getPostProc = env.getPostProc || function () { return null; };
  var readVars = env.readVariables || function () { return {}; };
  var writeVars = env.writeVariables || function () { };
  var contextFn = env.context || function () { return null; };
  var getLs = env.localStorage || function () { try { return host && host.localStorage; } catch (e) { return null; } };
  var fetcher = env.fetcher || function (u, o) { return (host && host.fetch ? host.fetch(u, o) : fetch(u, o)); };
  var toast = env.toast || function () { };
  var onChanged = env.onChanged || function () { };
  var STORAGE_KEY = 'kami-image-gen';
  var disposed = false;
  var keyScope = 'local';
  var loadedTs = 0;
  var lastWriteTs = 0;
  var dirty = false;

  function imUid(p) { return (p || 'im') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7); }
  function imKeyName(sc, id) { return 'kami-nai-keys-v1:' + encodeURIComponent(sc || 'local') + ':' + encodeURIComponent(id); }
  function imStoreKey(sc) { return 'kami-nai-store-v1:' + encodeURIComponent(sc || 'local'); }
  function nextStoreTs() {
    var ts = Math.max(Date.now(), lastWriteTs + 1, loadedTs + 1);
    lastWriteTs = ts;
    return ts;
  }
  function parseLocalEnvelope(raw) {
    if (!raw || typeof raw !== 'string') { return null; }
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') { return null; }
      if (typeof parsed._ts === 'number' && parsed._ts > 0) {
        return { ts: Math.floor(parsed._ts), data: parsed };
      }
      /* 兼容上一版无 _ts 的纯对象镜像 */
      return { ts: 1, data: parsed };
    } catch (e) { return null; }
  }
  function readLocalStore(sc) {
    var ls = getLs(); if (!ls) { return null; }
    try {
      var raw = ls.getItem(imStoreKey(sc || keyScope));
      if (!raw && (sc || keyScope) !== 'local') { raw = ls.getItem(imStoreKey('local')); }
      return parseLocalEnvelope(raw);
    } catch (e) { return null; }
  }
  function writeLocalStore(payload, ts) {
    var ls = getLs(); if (!ls) { return; }
    try {
      var wrapped = Object.assign({}, payload, { _ts: ts || nextStoreTs() });
      ls.setItem(imStoreKey(keyScope), JSON.stringify(wrapped));
    } catch (e) { }
  }
  function readKey(id) {
    var ls = getLs(); if (!ls || !id) { return ''; }
    try {
      var v = ls.getItem(imKeyName(keyScope, id));
      if (!v && keyScope !== 'local') { v = ls.getItem(imKeyName('local', id)); }
      return typeof v === 'string' ? v.trim() : '';
    } catch (e) { return ''; }
  }
  function writeKey(id, val) {
    var ls = getLs(); if (!ls || !id) { return; }
    try {
      var cleaned = String(val || '').trim();
      if (cleaned) { ls.setItem(imKeyName(keyScope, id), cleaned); }
      else { ls.removeItem(imKeyName(keyScope, id)); }
    } catch (e) { }
  }
  function removeKey(id) {
    var ls = getLs(); if (!ls || !id) { return; }
    try {
      ls.removeItem(imKeyName(keyScope, id));
      if (keyScope !== 'local') { ls.removeItem(imKeyName('local', id)); }
    } catch (e) { }
  }

  function defaultState() {
    return {
      enabled: true,
      wrapperEnabled: true,
      openDelim: 'image###',
      closeDelim: '###',
      autoGenerateLatest: false,
      webpStorage: true,
      vibesEnabled: true,
      followPresetVibes: true,
      useWardrobe: true,
      solveCustomSource: '',
      concurrencyEnabled: false,
      maxConcurrency: 2,
      minIntervalMs: 800,
      presetWidth: 832,
      presetHeight: 1216,
      allowModelSize: true,
      lockOpus1Mp: true,
      globalSampling: Object.assign({}, DEFAULT_GLOBAL_SAMPLING),
      globalPrompts: {
        prefix: 'best quality, very aesthetic, absurdres',
        suffix: '',
        negative: 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, jpeg artifacts, signature, watermark, blurry'
      },
      activeConnectionId: 'official-nai',
      connections: [
        { id: 'official-nai', name: 'NovelAI 官方', baseUrl: NAI_OFFICIAL_BASE, apiKey: '', model: 'nai-diffusion-4-5-full', useStProxy: false }
      ],
      activeArtistPresetId: '',
      artistPresets: [],
      charTemplates: [],
      outfitTemplates: [],
      dismissedBuiltins: []
    };
  }

  function applySavedObject(d, s) {
    if (!s || typeof s !== 'object') { return d; }
    var bools = ['enabled', 'wrapperEnabled', 'autoGenerateLatest', 'webpStorage', 'vibesEnabled', 'followPresetVibes', 'useWardrobe', 'concurrencyEnabled', 'allowModelSize', 'lockOpus1Mp'];
    for (var i = 0; i < bools.length; i++) { if (typeof s[bools[i]] === 'boolean') { d[bools[i]] = s[bools[i]]; } }
    if (typeof s.openDelim === 'string' && s.openDelim) { d.openDelim = s.openDelim; }
    if (typeof s.closeDelim === 'string' && s.closeDelim) { d.closeDelim = s.closeDelim; }
    if (typeof s.solveCustomSource === 'string') { d.solveCustomSource = s.solveCustomSource; }
    if (typeof s.maxConcurrency === 'number' && s.maxConcurrency >= 1) { d.maxConcurrency = Math.min(6, Math.floor(s.maxConcurrency)); }
    if (typeof s.minIntervalMs === 'number' && s.minIntervalMs >= 0) { d.minIntervalMs = Math.min(10000, Math.floor(s.minIntervalMs)); }
    if (typeof s.presetWidth === 'number' && s.presetWidth >= 64) { d.presetWidth = s.presetWidth; }
    if (typeof s.presetHeight === 'number' && s.presetHeight >= 64) { d.presetHeight = s.presetHeight; }
    if (s.globalSampling && typeof s.globalSampling === 'object') { d.globalSampling = Object.assign({}, DEFAULT_GLOBAL_SAMPLING, cleanSamplingOverride(s.globalSampling)); }
    if (s.globalPrompts && typeof s.globalPrompts === 'object') {
      d.globalPrompts = {
        prefix: typeof s.globalPrompts.prefix === 'string' ? s.globalPrompts.prefix : d.globalPrompts.prefix,
        suffix: typeof s.globalPrompts.suffix === 'string' ? s.globalPrompts.suffix : '',
        negative: typeof s.globalPrompts.negative === 'string' ? s.globalPrompts.negative : d.globalPrompts.negative
      };
    }
    if (Array.isArray(s.connections) && s.connections.length) {
      d.connections = s.connections.filter(function (c) { return c && c.id; }).map(function (c) {
        return {
          id: String(c.id),
          name: String(c.name || '未命名连接'),
          baseUrl: String(c.baseUrl || NAI_OFFICIAL_BASE).trim(),
          apiKey: readKey(c.id) || String(c.apiKey || '').trim(),
          model: String(c.model || 'nai-diffusion-4-5-full').trim(),
          useStProxy: !!c.useStProxy
        };
      });
    }
    if (typeof s.activeConnectionId === 'string' && d.connections.some(function (c) { return c.id === s.activeConnectionId; })) {
      d.activeConnectionId = s.activeConnectionId;
    } else if (d.connections.length) {
      d.activeConnectionId = d.connections[0].id;
    }
    if (Array.isArray(s.artistPresets)) {
      d.artistPresets = s.artistPresets.map(normalizeArtistPreset).filter(Boolean);
    }
    if (typeof s.activeArtistPresetId === 'string' && d.artistPresets.some(function (p) { return p.id === s.activeArtistPresetId; })) {
      d.activeArtistPresetId = s.activeArtistPresetId;
    }
    if (Array.isArray(s.charTemplates)) {
      d.charTemplates = s.charTemplates.filter(function (c) { return c && c.id; }).map(function (c) {
        return typeof normalizeVisualChar === 'function' ? normalizeVisualChar(c, c.id) : c;
      }).filter(Boolean);
    }
    if (Array.isArray(s.outfitTemplates)) {
      d.outfitTemplates = s.outfitTemplates.filter(function (o) { return o && o.id; }).map(function (o) {
        return typeof normalizeOutfitRecord === 'function' ? normalizeOutfitRecord(o, o.id) : o;
      }).filter(Boolean);
    }
    if (Array.isArray(s.dismissedBuiltins)) {
      d.dismissedBuiltins = s.dismissedBuiltins.map(String).filter(Boolean);
    }
    return d;
  }

  function seedBuiltins(d) {
    var dismissed = new Set(Array.isArray(d.dismissedBuiltins) ? d.dismissedBuiltins : []);
    if (typeof BUILTIN_GLOBAL_OUTFITS !== 'undefined' && Array.isArray(BUILTIN_GLOBAL_OUTFITS)) {
      for (var i = 0; i < BUILTIN_GLOBAL_OUTFITS.length; i++) {
        var bo = BUILTIN_GLOBAL_OUTFITS[i];
        if (!bo || dismissed.has(bo.id)) { continue; }
        if (!d.outfitTemplates.some(function (x) { return x && x.id === bo.id; })) {
          d.outfitTemplates.push(typeof normalizeOutfitRecord === 'function' ? normalizeOutfitRecord(bo, bo.id) : JSON.parse(JSON.stringify(bo)));
        }
      }
    }
    if (typeof BUILTIN_GLOBAL_CHARS !== 'undefined' && Array.isArray(BUILTIN_GLOBAL_CHARS)) {
      for (var j = 0; j < BUILTIN_GLOBAL_CHARS.length; j++) {
        var bc = BUILTIN_GLOBAL_CHARS[j];
        if (!bc || dismissed.has(bc.id)) { continue; }
        if (!d.charTemplates.some(function (x) { return x && x.id === bc.id; })) {
          d.charTemplates.push(typeof normalizeVisualChar === 'function' ? normalizeVisualChar(bc, bc.id) : JSON.parse(JSON.stringify(bc)));
        }
      }
    }
  }

  function mergePreservedCollections(d, primaryObj, secondaryObj) {
    var prevConns = secondaryObj && Array.isArray(secondaryObj.connections) ? secondaryObj.connections : [];
    var prevPresets = secondaryObj && Array.isArray(secondaryObj.artistPresets) ? secondaryObj.artistPresets : [];
    var prevTpls = secondaryObj && Array.isArray(secondaryObj.charTemplates) ? secondaryObj.charTemplates : [];
    var prevOutfits = secondaryObj && Array.isArray(secondaryObj.outfitTemplates) ? secondaryObj.outfitTemplates : [];
    var prevDismissed = secondaryObj && Array.isArray(secondaryObj.dismissedBuiltins) ? secondaryObj.dismissedBuiltins : [];
    applySavedObject(d, primaryObj);
    for (var i = 0; i < prevConns.length; i++) {
      if (prevConns[i] && prevConns[i].id && !d.connections.some(function (c) { return c.id === prevConns[i].id; })) {
        d.connections.push(Object.assign({}, prevConns[i], { apiKey: readKey(prevConns[i].id) || String(prevConns[i].apiKey || '').trim() }));
      }
    }
    for (var j = 0; j < prevPresets.length; j++) {
      var np = normalizeArtistPreset(prevPresets[j], j);
      if (np && !d.artistPresets.some(function (p) { return p.id === np.id; })) { d.artistPresets.push(np); }
    }
    for (var k = 0; k < prevTpls.length; k++) {
      if (prevTpls[k] && prevTpls[k].id && !d.charTemplates.some(function (t) { return t.id === prevTpls[k].id; })) {
        d.charTemplates.push(typeof normalizeVisualChar === 'function' ? normalizeVisualChar(prevTpls[k], prevTpls[k].id) : prevTpls[k]);
      }
    }
    for (var m = 0; m < prevOutfits.length; m++) {
      if (prevOutfits[m] && prevOutfits[m].id && !d.outfitTemplates.some(function (o) { return o.id === prevOutfits[m].id; })) {
        d.outfitTemplates.push(typeof normalizeOutfitRecord === 'function' ? normalizeOutfitRecord(prevOutfits[m], prevOutfits[m].id) : prevOutfits[m]);
      }
    }
    for (var q = 0; q < prevDismissed.length; q++) {
      if (d.dismissedBuiltins.indexOf(prevDismissed[q]) < 0) { d.dismissedBuiltins.push(prevDismissed[q]); }
    }
  }
  function loadState() {
    var d = defaultState();
    var all = readVars() || {};
    var fromVars = all[STORAGE_KEY];
    var varTs = Number(all && all._kami_ts ? all._kami_ts[STORAGE_KEY] : 0) || 0;
    var localEnv = readLocalStore(keyScope);
    var fromLocal = localEnv && localEnv.data;
    var localTs = localEnv ? localEnv.ts : 0;
    /* Last-Write-Wins：脚本变量更新时间严格晚于本机时取变量；否则（含导入新预设空变量）取本机并合并缺失集合 */
    if (fromVars && typeof fromVars === 'object' && (!fromLocal || varTs > localTs)) {
      var prevLocalSnap = fromLocal && typeof fromLocal === 'object' ? fromLocal : null;
      if (prevLocalSnap) { applySavedObject(d, prevLocalSnap); }
      mergePreservedCollections(d, fromVars, prevLocalSnap);
      loadedTs = varTs > 0 ? Math.floor(varTs) : Date.now();
    } else if (fromLocal && typeof fromLocal === 'object') {
      var prevVarsSnap = fromVars && typeof fromVars === 'object' ? fromVars : null;
      if (prevVarsSnap) { applySavedObject(d, prevVarsSnap); }
      mergePreservedCollections(d, fromLocal, prevVarsSnap);
      loadedTs = localTs;
    }
    seedBuiltins(d);
    return d;
  }

  var state = loadState();
  var globalSubs = [];
  var slotSubs = Object.create(null);
  var urlCache = Object.create(null); // imageId -> objectURL
  var autoTriggered = new Set();
  var slotStatus = Object.create(null); // slotKey -> { status, error, abort }
  var slotMetaCache = Object.create(null); // slotKey -> { history, activeImageId, override }
  var queue = []; // [{ slotKey, run, resolve, reject }]
  var activeCount = 0;
  var lastDispatchAt = 0;
  var dispatchTimer = null;
  var fetchedModels = Object.create(null); // connId -> Array<{ id, label }>
  var fetchingModelsConn = '';

  function save(opts) {
    if (disposed) { return; }
    opts = opts || {};
    if (!opts.silentDirty) { dirty = true; }
    var ts = nextStoreTs();
    loadedTs = ts;
    var connSafe = state.connections.map(function (c) {
      writeKey(c.id, c.apiKey);
      return { id: c.id, name: c.name, baseUrl: c.baseUrl, apiKey: '', model: c.model, useStProxy: !!c.useStProxy };
    });
    var presetsSafe = state.artistPresets.map(function (p) {
      return {
        id: p.id, name: p.name, positive: p.positive, positiveSuffix: p.positiveSuffix, negative: p.negative,
        params: cleanSamplingOverride(p.params),
        vibes: (p.vibes || []).map(function (v) {
          return { id: v.id, name: v.name || '', tensor: v.tensor || null, tensorModel: v.tensorModel || null, b64: '', thumbnail: v.thumbnail && v.thumbnail.length < 24000 ? v.thumbnail : '', info: v.info, strength: v.strength, enabled: v.enabled !== false };
        })
      };
    });
    var payload = {
      enabled: state.enabled, wrapperEnabled: state.wrapperEnabled, openDelim: state.openDelim, closeDelim: state.closeDelim,
      autoGenerateLatest: state.autoGenerateLatest, webpStorage: state.webpStorage,
      vibesEnabled: state.vibesEnabled, followPresetVibes: state.followPresetVibes, useWardrobe: state.useWardrobe,
      solveCustomSource: state.solveCustomSource,
      concurrencyEnabled: state.concurrencyEnabled, maxConcurrency: state.maxConcurrency, minIntervalMs: state.minIntervalMs,
      presetWidth: state.presetWidth, presetHeight: state.presetHeight, allowModelSize: state.allowModelSize, lockOpus1Mp: state.lockOpus1Mp,
      globalSampling: state.globalSampling, globalPrompts: state.globalPrompts,
      activeConnectionId: state.activeConnectionId, connections: connSafe,
      activeArtistPresetId: state.activeArtistPresetId, artistPresets: presetsSafe,
      charTemplates: state.charTemplates,
      outfitTemplates: state.outfitTemplates,
      dismissedBuiltins: state.dismissedBuiltins
    };
    writeLocalStore(payload, ts);
    if (!opts.localOnly) {
      var all = readVars() || {};
      all[STORAGE_KEY] = payload;
      var tsMap = (all._kami_ts && typeof all._kami_ts === 'object') ? Object.assign({}, all._kami_ts) : {};
      tsMap[STORAGE_KEY] = ts;
      all._kami_ts = tsMap;
      writeVars(all);
    }
  }

  function notifyGlobal() {
    onChanged();
    var list = globalSubs.slice();
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
  }
  function notifySlotsChanged(mesId) {
    try {
      if (host && host.document && typeof host.CustomEvent === 'function') {
        var detail = typeof mesId === 'number' ? { mesId: mesId } : {};
        host.document.dispatchEvent(new host.CustomEvent('kami:image-slots-changed', { detail: detail }));
      }
    } catch (e) { }
  }
  function notifySlot(slotKey) {
    var list = slotSubs[slotKey] ? slotSubs[slotKey].slice() : [];
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
  }
  function notifyAllSlots() {
    var keys = Object.keys(slotSubs);
    for (var i = 0; i < keys.length; i++) { notifySlot(keys[i]); }
  }
  function setKeyScope(next) {
    var nextSc = String(next || 'local').trim() || 'local';
    if (nextSc === keyScope) { return; }
    keyScope = nextSc;
    var localEnv = readLocalStore(keyScope);
    var prevRenderSig = state.enabled + '|' + state.wrapperEnabled + '|' + state.openDelim + '|' + state.closeDelim;
    if (!dirty && localEnv && localEnv.data && typeof localEnv.data === 'object' && localEnv.ts > loadedTs) {
      var prevConns = state.connections.slice();
      applySavedObject(state, localEnv.data);
      for (var j = 0; j < prevConns.length; j++) {
        if (!state.connections.some(function (c) { return c.id === prevConns[j].id; })) { state.connections.push(prevConns[j]); }
      }
      loadedTs = localEnv.ts;
    }
    for (var i = 0; i < state.connections.length; i++) {
      var k = readKey(state.connections[i].id);
      if (k) { state.connections[i].apiKey = k; }
      else if (state.connections[i].apiKey) { writeKey(state.connections[i].id, state.connections[i].apiKey); }
    }
    save({ silentDirty: true });
    notifyGlobal();
    var nextRenderSig = state.enabled + '|' + state.wrapperEnabled + '|' + state.openDelim + '|' + state.closeDelim;
    if (nextRenderSig !== prevRenderSig) { notifySlotsChanged(); }
  }

  function activeConnection() {
    for (var i = 0; i < state.connections.length; i++) {
      if (state.connections[i].id === state.activeConnectionId) { return state.connections[i]; }
    }
    return state.connections[0] || null;
  }
  function artistPresetById(id) {
    if (!id) { return null; }
    for (var i = 0; i < state.artistPresets.length; i++) {
      if (state.artistPresets[i].id === id) { return state.artistPresets[i]; }
    }
    return null;
  }
  function artistPresetByName(name) {
    var target = String(name || '').trim().toLowerCase();
    if (!target) { return null; }
    for (var i = 0; i < state.artistPresets.length; i++) {
      if (String(state.artistPresets[i].name || '').trim().toLowerCase() === target) { return state.artistPresets[i]; }
    }
    return null;
  }
  function activeArtistPreset() { return artistPresetById(state.activeArtistPresetId); }

  async function ensureImageUrl(imageId) {
    if (!imageId) { return ''; }
    if (urlCache[imageId]) { return urlCache[imageId]; }
    if (!db) { return ''; }
    var rec = await db.getImage(imageId);
    if (!rec || !rec.blob) { return ''; }
    var blob = rec.blob instanceof Blob ? rec.blob : new Blob([rec.blob], { type: rec.mime || 'image/png' });
    var url = URL.createObjectURL(blob);
    urlCache[imageId] = url;
    return url;
  }

  async function maybeConvertToWebp(bytes, mime) {
    if (!state.webpStorage || mime === 'image/webp' || typeof host.createImageBitmap !== 'function' || !host.document) {
      return { blob: new Blob([bytes], { type: mime }), thumbBlob: null, mime: mime, width: 0, height: 0 };
    }
    try {
      var origBlob = new Blob([bytes], { type: mime });
      var bmp = await host.createImageBitmap(origBlob);
      var w = bmp.width, h = bmp.height;
      var canvas = host.document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      var ctx2 = canvas.getContext('2d');
      ctx2.drawImage(bmp, 0, 0);
      var webpBlob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/webp', 0.9); });
      /* 缩略图 320px 宽 */
      var tw = Math.min(320, w), th = Math.max(1, Math.round(h * (tw / w)));
      var tc = host.document.createElement('canvas');
      tc.width = tw; tc.height = th;
      tc.getContext('2d').drawImage(bmp, 0, 0, tw, th);
      var thumbBlob = await new Promise(function (resolve) { tc.toBlob(resolve, 'image/webp', 0.78); });
      if (bmp.close) { bmp.close(); }
      if (webpBlob && webpBlob.size < origBlob.size) {
        return { blob: webpBlob, thumbBlob: thumbBlob || null, mime: 'image/webp', width: w, height: h };
      }
      return { blob: origBlob, thumbBlob: thumbBlob || null, mime: mime, width: w, height: h };
    } catch (e) {
      return { blob: new Blob([bytes], { type: mime }), thumbBlob: null, mime: mime, width: 0, height: 0 };
    }
  }

  async function refreshSlotCache(slotKey) {
    if (!db) { return null; }
    var sl = await db.getSlot(slotKey);
    slotMetaCache[slotKey] = sl || { slotKey: slotKey, history: [], activeImageId: '', override: null };
    if (slotMetaCache[slotKey].activeImageId) { await ensureImageUrl(slotMetaCache[slotKey].activeImageId); }
    notifySlot(slotKey);
    return slotMetaCache[slotKey];
  }

  function queueLimit() { return state.concurrencyEnabled ? Math.max(1, Math.min(6, state.maxConcurrency)) : 1; }
  function queuePosOf(slotKey) {
    for (var i = 0; i < queue.length; i++) {
      if (queue[i].slotKey === slotKey) { return i + 1; }
    }
    return 0;
  }
  function pumpQueue() {
    if (disposed || dispatchTimer) { return; }
    if (!queue.length || activeCount >= queueLimit()) { return; }
    var waitMs = Math.max(0, (lastDispatchAt + state.minIntervalMs) - Date.now());
    if (waitMs > 0) {
      dispatchTimer = host.setTimeout(function () { dispatchTimer = null; pumpQueue(); }, waitMs);
      return;
    }
    var job = queue.shift();
    activeCount++;
    lastDispatchAt = Date.now();
    for (var i = 0; i < queue.length; i++) { notifySlot(queue[i].slotKey); }
    notifyGlobal();
    Promise.resolve().then(job.run).then(job.resolve, job.reject).finally(function () {
      activeCount = Math.max(0, activeCount - 1);
      notifyGlobal();
      pumpQueue();
    });
    if (activeCount < queueLimit() && queue.length) { pumpQueue(); }
  }

  function resolveSlotBuild(slotCtx) {
    var conn = activeConnection();
    var ov = (slotMetaCache[slotCtx.slotKey] && slotMetaCache[slotCtx.slotKey].override) || slotCtx.override || null;
    var parsed = ov && ov.parsed ? ov.parsed : slotCtx.parsed;
    var preset = (ov && ov.artistPresetId === '__none__') ? null
      : (ov && ov.artistPresetId) ? artistPresetById(ov.artistPresetId)
      : (parsed && parsed.presetHint) ? (artistPresetByName(parsed.presetHint) || activeArtistPreset())
      : activeArtistPreset();
    /* 合并全局模板 + 当前聊天 SOLVE 角色/衣柜（当前聊天优先级高于全局） */
    var mergedChars = {};
    for (var tc = 0; tc < state.charTemplates.length; tc++) {
      var ct = state.charTemplates[tc];
      if (ct && ct.id) { mergedChars[ct.id] = ct; }
    }
    if (solve && solve.ready()) {
      var svc = solve.getVisualCharacters() || {};
      var svKeys = Object.keys(svc);
      for (var si = 0; si < svKeys.length; si++) { mergedChars[svKeys[si]] = svc[svKeys[si]]; }
    }
    var mergedOutfits = {};
    for (var to = 0; to < state.outfitTemplates.length; to++) {
      var ot = state.outfitTemplates[to];
      if (ot && ot.id) { mergedOutfits[ot.id] = ot; }
    }
    if (solve && solve.ready() && typeof solve.getVisualOutfits === 'function') {
      var svo = solve.getVisualOutfits() || {};
      var soKeys = Object.keys(svo);
      for (var oi = 0; oi < soKeys.length; oi++) { mergedOutfits[soKeys[oi]] = svo[soKeys[oi]]; }
    }
    var composed = composeNaiPrompt({
      parsed: parsed || { scene: '', negative: '', characters: [] },
      globalPrompts: state.globalPrompts,
      artistPreset: preset || {},
      visualChars: Object.keys(mergedChars).length ? mergedChars : null,
      visualOutfits: Object.keys(mergedOutfits).length ? mergedOutfits : null,
      useWardrobe: state.useWardrobe
    });
    var dims = resolveNaiDimensions({
      presetWidth: (ov && ov.width) || state.presetWidth,
      presetHeight: (ov && ov.height) || state.presetHeight,
      modelSize: (ov && ov.sizeHint) || (parsed && parsed.sizeHint) || '',
      allowModelSize: (ov && ov.width) ? false : state.allowModelSize,
      lockOpus1Mp: state.lockOpus1Mp
    });
    var model = conn ? conn.model : 'nai-diffusion-4-5-full';
    var family = inferNaiModelFamily(model);
    var presetSampling = Object.assign({}, (preset && preset.params) || {}, (ov && ov.seed !== undefined && ov.seed !== '' && Number(ov.seed) >= 0) ? { seed: Number(ov.seed) } : {});
    var vibes = (state.vibesEnabled && state.followPresetVibes && preset && Array.isArray(preset.vibes)) ? preset.vibes : [];
    var payload = buildNaiGeneratePayload({
      model: model, composed: composed, globalSampling: state.globalSampling, presetSampling: presetSampling,
      width: dims.width, height: dims.height, vibes: vibes
    });
    return { conn: conn, preset: preset, composed: composed, dims: dims, model: model, family: family, payload: payload, vibes: vibes };
  }

  async function runGenerateJob(slotCtx, signal) {
    var built = resolveSlotBuild(slotCtx);
    var conn = built.conn;
    if (!conn || !conn.baseUrl) { throw new Error('请先在「生图 → 概览」中配置 NovelAI 连接'); }
    if (!conn.apiKey) { throw new Error('请先在「生图 → 概览」中填写 API Key / Access Token'); }
    var eps = resolveNaiEndpoints(conn.baseUrl, conn.useStProxy);
    var bodyStr = JSON.stringify(built.payload);
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + conn.apiKey };
    slotStatus[slotCtx.slotKey] = { status: 'generating', error: '', abort: slotStatus[slotCtx.slotKey] && slotStatus[slotCtx.slotKey].abort };
    notifySlot(slotCtx.slotKey);

    var res = await fetcher(eps.generate, { method: 'POST', headers: headers, body: bodyStr, signal: signal });
    if (!res.ok && (res.status === 404 || res.status === 405) && eps.alternateGenerate && eps.alternateGenerate !== eps.generate) {
      res = await fetcher(eps.alternateGenerate, { method: 'POST', headers: headers, body: bodyStr, signal: signal });
    }
    if (!res.ok) {
      var errText = '';
      try { errText = (await res.text()).slice(0, 240); } catch (e) { }
      if (conn.apiKey) { errText = errText.split(conn.apiKey).join('[密钥已隐藏]'); }
      throw new Error('HTTP ' + res.status + (errText ? '：' + errText : ''));
    }
    var buf = await res.arrayBuffer();
    var extracted = await extractImageBytesFromResponse(buf, res.headers && res.headers.get ? res.headers.get('content-type') : '');
    var packed = await maybeConvertToWebp(extracted.bytes, extracted.mime);
    var ctx = contextFn();
    var snapshot = {
      model: built.model,
      width: packed.width || built.dims.width,
      height: packed.height || built.dims.height,
      seed: built.payload.parameters && built.payload.parameters.seed,
      steps: built.payload.parameters && built.payload.parameters.steps,
      scale: built.payload.parameters && built.payload.parameters.scale,
      sampler: built.payload.parameters && built.payload.parameters.sampler,
      artistPresetName: built.preset ? built.preset.name : '',
      baseCaption: built.composed.baseCaption,
      negativeCaption: built.composed.negativeCaption,
      charCaptions: built.composed.charCaptions
    };
    var saved = await db.saveGeneratedImage({
      slotKey: slotCtx.slotKey,
      blob: packed.blob,
      thumbBlob: packed.thumbBlob,
      mime: packed.mime,
      width: snapshot.width,
      height: snapshot.height,
      chatId: (ctx && ctx.chatId) || '',
      mesIndex: typeof slotCtx.mesId === 'number' ? slotCtx.mesId : -1,
      swipeId: typeof slotCtx.swipeId === 'number' ? slotCtx.swipeId : 0,
      source: slotCtx.source || 'wrapper',
      promptSnapshot: snapshot
    });
    slotMetaCache[slotCtx.slotKey] = saved.slot;
    await ensureImageUrl(saved.image.id);
    slotStatus[slotCtx.slotKey] = { status: 'done', error: '', abort: null };
    notifySlot(slotCtx.slotKey);
    notifyGlobal();
    return saved;
  }

  function generate(slotCtx) {
    if (!db) { return Promise.reject(new Error('图片数据库未就绪')); }
    var key = slotCtx.slotKey;
    if (queuePosOf(key) > 0 || (slotStatus[key] && slotStatus[key].status === 'generating')) {
      return Promise.resolve(null);
    }
    var ac = new host.AbortController();
    slotStatus[key] = { status: 'queued', error: '', abort: ac };
    notifySlot(key);
    return new Promise(function (resolve, reject) {
      queue.push({
        slotKey: key,
        run: async function () {
          try {
            return await runGenerateJob(slotCtx, ac.signal);
          } catch (err) {
            var aborted = ac.signal.aborted || (err && err.name === 'AbortError');
            var msg = aborted ? '' : (err && err.message ? err.message : String(err));
            slotStatus[key] = { status: aborted ? 'idle' : 'error', error: msg, abort: null };
            notifySlot(key);
            if (!aborted) { toast('error', '生图失败：' + msg); }
            return null;
          }
        },
        resolve: resolve,
        reject: reject
      });
      pumpQueue();
      notifyGlobal();
    });
  }

  function cancelSlot(slotKey) {
    var idx = -1;
    for (var i = 0; i < queue.length; i++) { if (queue[i].slotKey === slotKey) { idx = i; break; } }
    if (idx >= 0) {
      var job = queue.splice(idx, 1)[0];
      slotStatus[slotKey] = { status: 'idle', error: '', abort: null };
      job.resolve(null);
      notifySlot(slotKey);
      notifyGlobal();
      return;
    }
    var st = slotStatus[slotKey];
    if (st && st.abort) { try { st.abort.abort(); } catch (e) { } }
  }
  function cancelAll() {
    while (queue.length) {
      var job = queue.shift();
      slotStatus[job.slotKey] = { status: 'idle', error: '', abort: null };
      job.resolve(null);
      notifySlot(job.slotKey);
    }
    var keys = Object.keys(slotStatus);
    for (var i = 0; i < keys.length; i++) {
      if (slotStatus[keys[i]] && slotStatus[keys[i]].abort) { try { slotStatus[keys[i]].abort.abort(); } catch (e) { } }
    }
    notifyGlobal();
  }

  /* 全功能氛围转移：上传原图调用 /ai/encode-vibe */
  async function encodeVibeImage(presetId, fileOrBlob, infoExtracted) {
    var preset = artistPresetById(presetId);
    if (!preset) { throw new Error('请先选中一个画师串预设'); }
    if ((preset.vibes || []).length >= 6) { throw new Error('每个画师串最多绑定 6 张氛围图'); }
    var conn = activeConnection();
    if (!conn || !conn.apiKey) { throw new Error('请先在「接口」页配置 NAI API Key'); }
    var b64 = await new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '').split(',')[1] || ''); };
      reader.onerror = function () { reject(new Error('读取图片失败')); };
      reader.readAsDataURL(fileOrBlob);
    });
    var eps = resolveNaiEndpoints(conn.baseUrl, conn.useStProxy);
    var info = typeof infoExtracted === 'number' ? Math.max(0.01, Math.min(1, infoExtracted)) : 1;
    var payload = buildEncodeVibePayload({ imageBase64: b64, model: conn.model, informationExtracted: info });
    var res = await fetcher(eps.encodeVibe, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + conn.apiKey },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      var t = ''; try { t = (await res.text()).slice(0, 180); } catch (e) { }
      throw new Error('编码失败（HTTP ' + res.status + '）：' + (res.status === 404 ? '该中转不支持 /ai/encode-vibe，可改为导入 .naiv4vibe 文件' : t));
    }
    var buf = new Uint8Array(await res.arrayBuffer());
    var bin = '';
    for (var i = 0; i < buf.length; i++) { bin += String.fromCharCode(buf[i]); }
    var tensor = btoa(bin);
    var thumb = '';
    try {
      var bmp = await host.createImageBitmap(fileOrBlob);
      var tw = Math.min(96, bmp.width), th = Math.max(1, Math.round(bmp.height * (tw / bmp.width)));
      var tc = host.document.createElement('canvas'); tc.width = tw; tc.height = th;
      tc.getContext('2d').drawImage(bmp, 0, 0, tw, th);
      thumb = tc.toDataURL('image/webp', 0.72);
      if (bmp.close) { bmp.close(); }
    } catch (e) { }
    var entry = compactVibeEntry({
      name: (fileOrBlob && fileOrBlob.name) ? fileOrBlob.name.replace(/\.[^.]+$/, '') : '氛围图',
      tensor: tensor, tensorModel: conn.model, b64: '', thumbnail: thumb, info: info, strength: 0.6, enabled: true
    });
    preset.vibes = (preset.vibes || []).concat([entry]).slice(0, 6);
    save(); notifyGlobal();
    return entry;
  }

  async function saveImageDownload(imageId) {
    if (!db) { return false; }
    var rec = await db.getImage(imageId);
    if (!rec || !rec.blob) { return false; }
    var blob = rec.blob instanceof Blob ? rec.blob : new Blob([rec.blob], { type: rec.mime || 'image/png' });
    var ext = rec.mime === 'image/webp' ? 'webp' : rec.mime === 'image/jpeg' ? 'jpg' : 'png';
    var url = URL.createObjectURL(blob);
    var a = host.document.createElement('a');
    a.href = url;
    a.download = 'kami-' + imageId + '.' + ext;
    host.document.body.appendChild(a);
    a.click();
    a.remove();
    host.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    return true;
  }

  function getFloorSlots(mesId, mesText) {
    var ctx = contextFn();
    var chatId = (ctx && ctx.chatId) || 'chat';
    var msg = ctx && ctx.chat && ctx.chat[mesId];
    var swipeId = (msg && typeof msg.swipe_id === 'number') ? msg.swipe_id : 0;
    var fk = 'f' + mesId + '_s' + swipeId;
    var wrapperBlocks = [], pending = null;
    if (state.enabled && state.wrapperEnabled) {
      var res = parseImageWrapperBlocks(mesText || '', state.openDelim, state.closeDelim);
      wrapperBlocks = res.blocks.map(function (b) {
        return {
          slotKey: chatId + ':' + fk + ':w:' + b.index,
          mesId: mesId, swipeId: swipeId, source: 'wrapper', index: b.index,
          raw: b.raw, inner: b.inner, parsed: b.parsed, start: b.start, end: b.end
        };
      });
      pending = res.pending;
    }
    var postprocItems = [];
    if (state.enabled && solve && solve.ready()) {
      var items = solve.getFloorImagetags(fk);
      postprocItems = items.map(function (it, idx) {
        return {
          slotKey: chatId + ':' + fk + ':p:' + (it.id || idx),
          mesId: mesId, swipeId: swipeId, source: 'postproc', index: idx,
          title: it.title || '',
          anchor: it.anchor,
          parsed: {
            scene: it.scene || '', negative: it.negative || '',
            sizeHint: it.size || '', presetHint: it.preset || '',
            characters: Array.isArray(it.characters) ? it.characters : [],
            isMultiChar: Array.isArray(it.characters) && it.characters.length > 0
          }
        };
      });
    }
    return { wrapperBlocks: wrapperBlocks, pending: pending, postprocItems: postprocItems };
  }

  function maybeAutoTriggerFloor(mesId, slots) {
    if (!state.enabled || !state.autoGenerateLatest) { return; }
    var ctx = contextFn();
    if (!ctx || !ctx.chat || mesId !== ctx.chat.length - 1) { return; }
    var all = (slots.wrapperBlocks || []).concat(slots.postprocItems || []);
    for (var i = 0; i < all.length; i++) {
      var s = all[i];
      if (autoTriggered.has(s.slotKey)) { continue; }
      var cached = slotMetaCache[s.slotKey];
      if (cached && cached.history && cached.history.length) { autoTriggered.add(s.slotKey); continue; }
      autoTriggered.add(s.slotKey);
      generate(s);
    }
  }

  function configure(patch) {
    if (!patch || typeof patch !== 'object') { return; }
    var prevSig = state.enabled + '|' + state.wrapperEnabled + '|' + state.openDelim + '|' + state.closeDelim;
    var keys = ['enabled', 'wrapperEnabled', 'openDelim', 'closeDelim', 'autoGenerateLatest', 'webpStorage', 'vibesEnabled', 'followPresetVibes', 'useWardrobe', 'solveCustomSource', 'concurrencyEnabled', 'maxConcurrency', 'minIntervalMs', 'presetWidth', 'presetHeight', 'allowModelSize', 'lockOpus1Mp', 'activeConnectionId', 'activeArtistPresetId'];
    for (var i = 0; i < keys.length; i++) {
      if (Object.prototype.hasOwnProperty.call(patch, keys[i])) { state[keys[i]] = patch[keys[i]]; }
    }
    if (patch.globalSampling && typeof patch.globalSampling === 'object') {
      state.globalSampling = Object.assign({}, state.globalSampling, cleanSamplingOverride(patch.globalSampling));
    }
    if (patch.globalPrompts && typeof patch.globalPrompts === 'object') {
      state.globalPrompts = Object.assign({}, state.globalPrompts, patch.globalPrompts);
    }
    save(); notifyGlobal(); notifyAllSlots();
    var nextSig = state.enabled + '|' + state.wrapperEnabled + '|' + state.openDelim + '|' + state.closeDelim;
    if (nextSig !== prevSig) { notifySlotsChanged(); }
    if (Object.prototype.hasOwnProperty.call(patch, 'activeConnectionId')) {
      var ac = activeConnection();
      if (ac && ac.baseUrl && ac.apiKey && !fetchedModels[ac.id] && !/image\.novelai\.net|api\.novelai\.net/i.test(ac.baseUrl)) {
        fetchConnectionModels(ac.id, true).catch(function () { });
      }
    }
  }

  function upsertConnection(conn) {
    if (!conn || !conn.id) { conn = Object.assign({}, conn, { id: imUid('nai') }); }
    var idx = -1;
    for (var i = 0; i < state.connections.length; i++) { if (state.connections[i].id === conn.id) { idx = i; break; } }
    var clean = {
      id: conn.id, name: String(conn.name || '新连接').trim(),
      baseUrl: String(conn.baseUrl || NAI_OFFICIAL_BASE).trim(),
      apiKey: String(conn.apiKey || '').trim(),
      model: String(conn.model || 'nai-diffusion-4-5-full').trim(),
      useStProxy: !!conn.useStProxy
    };
    if (idx >= 0) { state.connections[idx] = clean; } else { state.connections.push(clean); }
    writeKey(clean.id, clean.apiKey);
    save(); notifyGlobal();
    return clean;
  }
  function deleteConnection(id) {
    if (state.connections.length <= 1) { toast('warning', '至少保留一个连接配置'); return false; }
    state.connections = state.connections.filter(function (c) { return c.id !== id; });
    removeKey(id);
    if (state.activeConnectionId === id) { state.activeConnectionId = state.connections[0].id; }
    save(); notifyGlobal();
    return true;
  }
  async function fetchConnectionModels(id, silent) {
    var conn = state.connections.find(function (c) { return c.id === id; }) || activeConnection();
    if (!conn) { return { ok: false, message: '未找到连接配置' }; }
    var base = String(conn.baseUrl || NAI_OFFICIAL_BASE).trim().replace(/\/+$/, '');
    if (/image\.novelai\.net|api\.novelai\.net/i.test(base)) {
      fetchedModels[conn.id] = NAI_MODELS.map(function (m) { return { id: m.id, label: m.label }; });
      notifyGlobal();
      return { ok: true, official: true, count: NAI_MODELS.length, models: fetchedModels[conn.id], message: '官渠已加载内置模型（' + NAI_MODELS.length + ' 个）' };
    }
    var rawUrls = /\/v1$/i.test(base)
      ? [base + '/models']
      : [base + '/v1/models', base + '/models', base + '/api/models', base + '/api/v1/models'];
    var urls = rawUrls.map(function (u) { return conn.useStProxy ? ('/proxy/' + encodeURIComponent(u)) : u; });
    fetchingModelsConn = conn.id;
    notifyGlobal();
    var lastErr = '';
    try {
      for (var i = 0; i < urls.length; i++) {
        var ac = typeof host.AbortController === 'function' ? new host.AbortController() : null;
        var timer = ac ? host.setTimeout(function () { try { ac.abort(); } catch (e) { } }, 15000) : null;
        try {
          var headers = { Accept: 'application/json' };
          if (conn.apiKey) { headers.Authorization = 'Bearer ' + conn.apiKey; }
          var res = await fetcher(urls[i], Object.assign({ method: 'GET', headers: headers }, ac ? { signal: ac.signal } : {}));
          if (!res.ok) { lastErr = 'HTTP ' + res.status; continue; }
          var json = await res.json();
          var rawArr = Array.isArray(json) ? json
            : (json && Array.isArray(json.data) ? json.data
            : (json && Array.isArray(json.models) ? json.models
            : (json && Array.isArray(json.result) ? json.result : null)));
          if (!rawArr || !rawArr.length) { lastErr = '返回列表为空'; continue; }
          var seen = Object.create(null);
          var list = [];
          for (var j = 0; j < rawArr.length; j++) {
            var it = rawArr[j];
            var mid = String(typeof it === 'string' ? it : (it && (it.id || it.name || it.model)) || '').trim();
            if (!mid || seen[mid]) { continue; }
            seen[mid] = 1;
            list.push({ id: mid, label: mid + '（站点）' });
          }
          if (!list.length) { lastErr = '未解析到有效模型 ID'; continue; }
          for (var k = 0; k < NAI_MODELS.length; k++) {
            if (!seen[NAI_MODELS[k].id]) { list.push({ id: NAI_MODELS[k].id, label: NAI_MODELS[k].label }); }
          }
          fetchedModels[conn.id] = list;
          notifyGlobal();
          return { ok: true, count: Object.keys(seen).length, models: list, message: '已拉取 ' + Object.keys(seen).length + ' 个站点模型' };
        } catch (err) {
          lastErr = err && err.message ? err.message : String(err);
        } finally {
          if (timer !== null) { host.clearTimeout(timer); }
        }
      }
      var failMsg = '未能拉取模型列表：' + (lastErr || '未知错误') + '（可手动填写自定义模型 ID）';
      if (!silent) { notifyGlobal(); }
      return { ok: false, message: failMsg };
    } finally {
      if (fetchingModelsConn === conn.id) { fetchingModelsConn = ''; }
      notifyGlobal();
    }
  }

  async function testConnection(id) {
    var conn = state.connections.find(function (c) { return c.id === id; }) || activeConnection();
    if (!conn || !conn.apiKey) { return { ok: false, message: '请先填写 API Key' }; }
    var eps = resolveNaiEndpoints(conn.baseUrl, conn.useStProxy);
    try {
      var res = await fetcher(eps.encodeVibe, { method: 'OPTIONS', headers: { Authorization: 'Bearer ' + conn.apiKey } });
      return { ok: res.status < 500, status: res.status, encodeVibe: res.status !== 404, message: res.status === 404 ? '连接可达（不支持 /ai/encode-vibe，可导入 .naiv4vibe）' : '连接可达（HTTP ' + res.status + '）' };
    } catch (err) {
      return { ok: false, encodeVibe: false, message: '网络或 CORS 异常：' + (err && err.message ? err.message : String(err)) + '（可尝试开启「经酒馆 /proxy/ 透传」）' };
    }
  }

  function upsertArtistPreset(p) {
    var norm = normalizeArtistPreset(p);
    if (!norm) { return null; }
    var idx = state.artistPresets.findIndex(function (x) { return x.id === norm.id; });
    if (idx >= 0) { state.artistPresets[idx] = norm; } else { state.artistPresets.push(norm); }
    if (!state.activeArtistPresetId) { state.activeArtistPresetId = norm.id; }
    save(); notifyGlobal();
    return norm;
  }
  function deleteArtistPreset(id) {
    state.artistPresets = state.artistPresets.filter(function (x) { return x.id !== id; });
    if (state.activeArtistPresetId === id) { state.activeArtistPresetId = state.artistPresets[0] ? state.artistPresets[0].id : ''; }
    save(); notifyGlobal();
  }
  function importArtistPresets(items) {
    var added = 0, firstId = '';
    for (var i = 0; i < (items || []).length; i++) {
      var norm = normalizeArtistPreset(items[i], i);
      if (!norm) { continue; }
      if (state.artistPresets.some(function (x) { return x.id === norm.id; })) { norm.id = imUid('pp'); }
      state.artistPresets.push(norm);
      if (!firstId) { firstId = norm.id; }
      added++;
    }
    if (firstId) { state.activeArtistPresetId = firstId; }
    save(); notifyGlobal();
    return added;
  }

  function upsertCharTemplate(tpl) {
    if (!tpl) { return null; }
    var id = String(tpl.id || imUid('tpl')).trim();
    var rec = typeof normalizeVisualChar === 'function'
      ? normalizeVisualChar(Object.assign({}, tpl, { id: id }), id)
      : Object.assign({ id: id, name: '新角色', aliases: [], nameTag: '', base: '', wardrobe: '', outfits: {}, defaultUc: [], role: '', appearanceText: '', personality: '' }, tpl, { id: id });
    if (!rec) { return null; }
    var idx = state.charTemplates.findIndex(function (x) { return x.id === id; });
    if (idx >= 0) { state.charTemplates[idx] = rec; } else { state.charTemplates.push(rec); }
    state.dismissedBuiltins = state.dismissedBuiltins.filter(function (x) { return x !== id; });
    save(); notifyGlobal();
    return rec;
  }
  function deleteCharTemplate(id) {
    var target = state.charTemplates.find(function (x) { return x.id === id; });
    state.charTemplates = state.charTemplates.filter(function (x) { return x.id !== id; });
    if ((target && target.builtin) || String(id).indexOf('builtin-') === 0) {
      if (state.dismissedBuiltins.indexOf(id) < 0) { state.dismissedBuiltins.push(id); }
    }
    save(); notifyGlobal();
  }
  function upsertOutfitTemplate(outfit) {
    if (!outfit) { return null; }
    var id = String(outfit.id || imUid('outfit')).trim();
    var rec = typeof normalizeOutfitRecord === 'function'
      ? normalizeOutfitRecord(Object.assign({}, outfit, { id: id }), id)
      : Object.assign({ id: id, name: '新衣服', parts: {}, uc: [] }, outfit, { id: id });
    if (!rec) { return null; }
    var idx = state.outfitTemplates.findIndex(function (x) { return x.id === id; });
    if (idx >= 0) { state.outfitTemplates[idx] = rec; } else { state.outfitTemplates.push(rec); }
    state.dismissedBuiltins = state.dismissedBuiltins.filter(function (x) { return x !== id; });
    save(); notifyGlobal();
    return rec;
  }
  function deleteOutfitTemplate(id) {
    var target = state.outfitTemplates.find(function (x) { return x.id === id; });
    state.outfitTemplates = state.outfitTemplates.filter(function (x) { return x.id !== id; });
    if ((target && target.builtin) || String(id).indexOf('builtin-') === 0) {
      if (state.dismissedBuiltins.indexOf(id) < 0) { state.dismissedBuiltins.push(id); }
    }
    save(); notifyGlobal();
  }
  function restoreBuiltinTemplates() {
    state.dismissedBuiltins = [];
    seedBuiltins(state);
    save(); notifyGlobal();
    return { chars: state.charTemplates.length, outfits: state.outfitTemplates.length };
  }
  function importTspCharacters(jsonText) {
    var parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
    var list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.characters) ? parsed.characters : [parsed]);
    var count = 0;
    for (var i = 0; i < list.length; i++) {
      var c = list[i]; if (!c || typeof c !== 'object') { continue; }
      var name = String(c.nameTrigger || c.name || ('导入角色' + (i + 1))).trim();
      var base = [c.fandom, c.hair, c.body].filter(Boolean).join(', ');
      var wardrobe = [c.clothes, c.pants].filter(Boolean).join(', ');
      upsertCharTemplate({ id: imUid('tsp'), name: name, aliases: c.aliases || [], nameTag: c.nameTag || c.nameTrigger || '', base: c.base || base, wardrobe: c.wardrobe || wardrobe, outfits: c.outfits || {}, defaultUc: c.defaultUc || '' });
      count++;
    }
    return count;
  }

  var slotApiCache = null;
  function slotApi() {
    if (slotApiCache) { return slotApiCache; }
    slotApiCache = {
      enabled: function () { return !!state.enabled; },
      wrapperConfig: function () { return { enabled: state.enabled && state.wrapperEnabled, openDelim: state.openDelim, closeDelim: state.closeDelim }; },
      stripText: function (text) { return (state.enabled && state.wrapperEnabled) ? stripImageWrapperBlocks(text, state.openDelim, state.closeDelim) : text; },
      getFloorSlots: getFloorSlots,
      maybeAutoTriggerFloor: maybeAutoTriggerFloor,
      getSlotState: function (slotKey) {
        var meta = slotMetaCache[slotKey] || { history: [], activeImageId: '', override: null };
        var st = slotStatus[slotKey] || { status: 'idle', error: '' };
        var qpos = queuePosOf(slotKey);
        return {
          status: qpos > 0 ? 'queued' : st.status,
          queuePos: qpos,
          error: st.error || '',
          history: Array.isArray(meta.history) ? meta.history.slice() : [],
          activeImageId: meta.activeImageId || '',
          activeUrl: meta.activeImageId ? (urlCache[meta.activeImageId] || '') : '',
          override: meta.override || null
        };
      },
      loadSlot: refreshSlotCache,
      subscribeSlot: function (slotKey, fn) {
        if (!slotSubs[slotKey]) { slotSubs[slotKey] = []; }
        slotSubs[slotKey].push(fn);
        refreshSlotCache(slotKey).catch(function () { });
        return function () {
          if (slotSubs[slotKey]) { slotSubs[slotKey] = slotSubs[slotKey].filter(function (x) { return x !== fn; }); }
        };
      },
      subscribeGlobal: function (fn) {
        globalSubs.push(fn);
        return function () { globalSubs = globalSubs.filter(function (x) { return x !== fn; }); };
      },
      generate: generate,
      cancel: cancelSlot,
      selectReroll: async function (slotKey, imageId) {
        if (!db) { return null; }
        var sl = await db.setSlotActive(slotKey, imageId);
        if (sl) { slotMetaCache[slotKey] = sl; await ensureImageUrl(imageId); notifySlot(slotKey); }
        return sl;
      },
      deleteReroll: async function (slotKey, imageId) {
        if (!db) { return null; }
        var res = await db.deleteSlotReroll(slotKey, imageId);
        if (res && res.slot) {
          slotMetaCache[slotKey] = res.slot;
          if (res.slot.activeImageId) { await ensureImageUrl(res.slot.activeImageId); }
          if (res.deletedImage && urlCache[imageId]) { try { URL.revokeObjectURL(urlCache[imageId]); } catch (e) { } delete urlCache[imageId]; }
          notifySlot(slotKey); notifyGlobal();
        }
        return res;
      },
      updateOverride: async function (slotKey, ov) {
        if (!db) { return null; }
        var sl = await db.updateSlotMeta(slotKey, { override: ov });
        slotMetaCache[slotKey] = sl;
        notifySlot(slotKey);
        return sl;
      },
      previewPrompt: function (slotCtx) {
        var b = resolveSlotBuild(slotCtx);
        return {
          model: b.model, family: b.family, width: b.dims.width, height: b.dims.height,
          baseCaption: b.composed.baseCaption, negativeCaption: b.composed.negativeCaption,
          charCaptions: b.composed.charCaptions,
          steps: b.payload.parameters.steps, scale: b.payload.parameters.scale,
          sampler: b.payload.parameters.sampler, seed: b.payload.parameters.seed
        };
      },
      getImageMeta: function (imageId) { return db ? db.getImage(imageId) : Promise.resolve(null); },
      ensureImageUrl: ensureImageUrl,
      listArtistPresets: function () { return state.artistPresets.map(function (p) { return { id: p.id, name: p.name }; }); },
      listGalleries: function () { return db ? db.listGalleries() : Promise.resolve([]); },
      createGallery: function (o) { return db ? db.createGallery(o).then(function (g) { notifyGlobal(); return g; }) : Promise.resolve(null); },
      addImagesToGallery: function (galId, ids) { return db ? db.addImagesToGallery(galId, ids).then(function (r) { notifyGlobal(); return r; }) : Promise.resolve(null); },
      saveImageDownload: saveImageDownload,
      sizePresets: NAI_SIZE_PRESETS
    };
    return slotApiCache;
  }

  var bridgeCache = null;
  function bridge() {
    if (bridgeCache) { return bridgeCache; }
    bridgeCache = {
      get: function () {
        var pp = getPostProc();
        var conn = activeConnection();
        var ap = activeArtistPreset();
        return {
          enabled: state.enabled, wrapperEnabled: state.wrapperEnabled, openDelim: state.openDelim, closeDelim: state.closeDelim,
          autoGenerateLatest: state.autoGenerateLatest, webpStorage: state.webpStorage,
          vibesEnabled: state.vibesEnabled, followPresetVibes: state.followPresetVibes, useWardrobe: state.useWardrobe,
          solveCustomSource: state.solveCustomSource,
          concurrencyEnabled: state.concurrencyEnabled, maxConcurrency: state.maxConcurrency, minIntervalMs: state.minIntervalMs,
          presetWidth: state.presetWidth, presetHeight: state.presetHeight, allowModelSize: state.allowModelSize, lockOpus1Mp: state.lockOpus1Mp,
          globalSampling: Object.assign({}, state.globalSampling),
          globalPrompts: Object.assign({}, state.globalPrompts),
          activeConnectionId: state.activeConnectionId,
          connections: state.connections.map(function (c) { return Object.assign({}, c); }),
          fetchedModels: Object.assign({}, fetchedModels),
          fetchingModelsConn: fetchingModelsConn,
          activeArtistPresetId: state.activeArtistPresetId,
          artistPresets: state.artistPresets.map(function (p) { return Object.assign({}, p, { vibes: (p.vibes || []).slice(), params: Object.assign({}, p.params || {}) }); }),
          charTemplates: state.charTemplates.slice(),
          outfitTemplates: state.outfitTemplates.slice(),
          dismissedBuiltins: state.dismissedBuiltins.slice(),
          queue: { active: activeCount, pending: queue.length, limit: queueLimit() },
          linkedPostProc: pp ? pp.isIllustrationLinked() : false,
          solve: solve ? solve.status() : { phase: 'offline', ready: false, mode: 'none', version: '', error: '', characterCount: 0 },
          solveCharacters: (solve && solve.ready()) ? solve.getAllCharacters() : [],
          solveOutfits: (solve && solve.ready() && typeof solve.getVisualOutfits === 'function') ? solve.getVisualOutfits() : {},
          summary: {
            connName: conn ? conn.name : '未配置',
            model: conn ? conn.model : '',
            family: conn ? inferNaiModelFamily(conn.model) : 'v4.5',
            artistName: ap ? ap.name : '未选择'
          }
        };
      },
      configure: configure,
      setLinkedPostProc: function (on) { var p = getPostProc(); if (p) { p.setIllustrationLink(!!on); notifyGlobal(); } },
      isPresetText2ImgOn: function () { return presetSync ? !!presetSync.isText2ImgEnabled() : false; },
      disablePresetText2Img: function () { return presetSync ? presetSync.disableText2Img() : { ok: true }; },
      upsertConnection: upsertConnection,
      deleteConnection: deleteConnection,
      testConnection: testConnection,
      fetchConnectionModels: fetchConnectionModels,
      upsertArtistPreset: upsertArtistPreset,
      deleteArtistPreset: deleteArtistPreset,
      parseArtistPresetsImport: parseArtistPresetsImport,
      importArtistPresets: importArtistPresets,
      exportArtistPresets: exportArtistPresets,
      parseNaiv4VibeFile: function (txt) { var c = activeConnection(); return parseNaiv4VibeFile(txt, c ? c.model : ''); },
      exportNaiv4VibeFile: exportNaiv4VibeFile,
      encodeVibeImage: encodeVibeImage,
      upsertCharTemplate: upsertCharTemplate,
      deleteCharTemplate: deleteCharTemplate,
      upsertOutfitTemplate: upsertOutfitTemplate,
      deleteOutfitTemplate: deleteOutfitTemplate,
      restoreBuiltinTemplates: restoreBuiltinTemplates,
      importTspCharacters: importTspCharacters,
      solveConnect: function () { return solve ? solve.connect() : Promise.resolve(false); },
      solveUpsertChar: function (id, narr, vis) { return solve ? solve.upsertCharacter(id, narr, vis).then(function (r) { notifyGlobal(); return r; }) : Promise.reject(new Error('SOLVE 未挂载')); },
      solveRemoveChar: function (id) { return solve ? solve.removeCharacter(id).then(function () { notifyGlobal(); }) : Promise.resolve(); },
      solveUpsertOutfit: function (id, outfit) { return solve && typeof solve.upsertOutfit === 'function' ? solve.upsertOutfit(id, outfit).then(function (r) { notifyGlobal(); return r; }) : Promise.reject(new Error('SOLVE 未挂载')); },
      solveRemoveOutfit: function (id) { return solve && typeof solve.removeOutfit === 'function' ? solve.removeOutfit(id).then(function () { notifyGlobal(); }) : Promise.resolve(); },
      tagCatalog: tagCatalog,
      cancelAll: cancelAll,
      db: db ? {
        stats: db.stats,
        requestPersist: db.requestPersist,
        listImages: db.listImages,
        getImage: db.getImage,
        ensureImageUrl: ensureImageUrl,
        deleteImages: function (ids, opts) { return db.deleteImages(ids, opts).then(function (r) { notifyGlobal(); notifyAllSlots(); return r; }); },
        clearCache: function (opts) { return db.clearCache(opts).then(function (r) { notifyGlobal(); notifyAllSlots(); return r; }); },
        listGalleries: db.listGalleries,
        createGallery: function (o) { return db.createGallery(o).then(function (g) { notifyGlobal(); return g; }); },
        updateGallery: function (id, p) { return db.updateGallery(id, p).then(function (g) { notifyGlobal(); return g; }); },
        addImagesToGallery: function (gid, ids) { return db.addImagesToGallery(gid, ids).then(function (r) { notifyGlobal(); return r; }); },
        removeImagesFromGallery: function (gid, ids) { return db.removeImagesFromGallery(gid, ids).then(function (r) { notifyGlobal(); return r; }); },
        removeImageFromAllGalleries: db.removeImageFromAllGalleries ? function (id) { return db.removeImageFromAllGalleries(id).then(function (r) { notifyGlobal(); return r; }); } : undefined,
        deleteGallery: function (gid, opts) { return db.deleteGallery(gid, opts).then(function (r) { notifyGlobal(); notifyAllSlots(); return r; }); },
        download: saveImageDownload
      } : null,
      models: NAI_MODELS,
      samplers: NAI_SAMPLERS,
      schedules: NAI_NOISE_SCHEDULES,
      sizePresets: NAI_SIZE_PRESETS,
      inferFamily: inferNaiModelFamily,
      countOverrides: countSamplingOverrides,
      currentChatId: function () { var c = contextFn(); return (c && c.chatId) || ''; }
    };
    return bridgeCache;
  }

  return {
    getState: function () { return state; },
    setKeyScope: setKeyScope,
    bridge: bridge,
    slotApi: slotApi,
    notifyGlobal: notifyGlobal,
    notifySlotsChanged: notifySlotsChanged,
    shutdown: function () {
      disposed = true;
      cancelAll();
      if (dispatchTimer) { host.clearTimeout(dispatchTimer); dispatchTimer = null; }
      var ids = Object.keys(urlCache);
      for (var i = 0; i < ids.length; i++) { try { URL.revokeObjectURL(urlCache[ids[i]]); } catch (e) { } }
      urlCache = Object.create(null);
      globalSubs = [];
      slotSubs = Object.create(null);
    }
  };
}
