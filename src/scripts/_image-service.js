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
  var IMAGE_STORE_SCHEMA_VERSION = 2;
  var disposed = false;
  var keyScope = env.deferScope ? null : 'local';
  var loadedTs = 0;
  var lastWriteTs = 0;
  var dirty = false;
  var needsMigrationPersist = false;
  var migrationLocalOnly = false;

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
    if (!keyScope) { return null; }
    var ls = getLs(); if (!ls) { return null; }
    try {
      var raw = ls.getItem(imStoreKey(sc || keyScope));
      return parseLocalEnvelope(raw);
    } catch (e) { return null; }
  }
  function writeLocalStore(payload, ts) {
    if (!keyScope) { return null; }
    var ls = getLs(); if (!ls) { return; }
    try {
      var wrapped = Object.assign({}, payload, { _ts: ts || nextStoreTs() });
      ls.setItem(imStoreKey(keyScope), JSON.stringify(wrapped));
    } catch (e) { }
  }
  function readKey(id) {
    if (!keyScope) { return null; }
    var ls = getLs(); if (!ls || !id) { return ''; }
    try {
      var v = ls.getItem(imKeyName(keyScope, id));
      return typeof v === 'string' ? v.trim() : '';
    } catch (e) { return ''; }
  }
  function writeKey(id, val) {
    if (!keyScope) { return null; }
    var ls = getLs(); if (!ls || !id) { return; }
    try {
      var cleaned = String(val || '').trim();
      if (cleaned) { ls.setItem(imKeyName(keyScope, id), cleaned); }
      else { ls.removeItem(imKeyName(keyScope, id)); }
    } catch (e) { }
  }
  function removeKey(id) {
    if (!keyScope) { return null; }
    var ls = getLs(); if (!ls || !id) { return; }
    try {
      ls.removeItem(imKeyName(keyScope, id));
    } catch (e) { }
  }

  function defaultState() {
    return {
      schemaVersion: IMAGE_STORE_SCHEMA_VERSION,
      enabled: false,
      wrapperEnabled: false,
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
        negative: 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, worst quality, low quality, jpeg artifacts, signature, watermark, blurry'
      },
      activeConnectionId: 'official-nai',
      connections: [
        { id: 'official-nai', name: 'NovelAI 官方', baseUrl: NAI_OFFICIAL_BASE, apiKey: '', model: 'nai-diffusion-4-5-full', useStProxy: false }
      ],
      activeArtistPresetId: '',
      artistPresetExplicitNone: false,
      artistPresets: [],
      previewConfig: Object.assign({}, typeof DEFAULT_PREVIEW_CONFIG === 'object' ? DEFAULT_PREVIEW_CONFIG : {
        artistPrompt: '1girl, solo, upper body, long silver hair, amber eyes, white sundress, standing under dappled tree shade, soft smile, looking at viewer, breeze, floating petals, shallow depth of field',
        artistNegative: '',
        artistSeed: 20261220,
        artistSize: 'portrait'
      }),
      artPresets: [], artCombos: [],
      charTemplates: [],
      outfitTemplates: [],
      charFolders: [],
      outfitFolders: [],
      dismissedBuiltins: []
    };
  }

  function applySavedObject(d, s) {
    if (!s || typeof s !== 'object') { return d; }
    if (Array.isArray(s.artCombos)) d.artCombos = cleanArtCombos(s.artCombos);
    if (Array.isArray(s.artPresets)) d.artPresets = cleanArtPresets(s.artPresets);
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
    if (typeof s.artistPresetExplicitNone === 'boolean') { d.artistPresetExplicitNone = s.artistPresetExplicitNone; }
    if (s.previewConfig && typeof s.previewConfig === 'object') {
      d.previewConfig = {
        artistPrompt: typeof s.previewConfig.artistPrompt === 'string' ? s.previewConfig.artistPrompt : d.previewConfig.artistPrompt,
        artistNegative: typeof s.previewConfig.artistNegative === 'string' ? s.previewConfig.artistNegative : '',
        artistSeed: typeof s.previewConfig.artistSeed === 'number' && Number.isFinite(s.previewConfig.artistSeed) ? Math.floor(s.previewConfig.artistSeed) : d.previewConfig.artistSeed,
        artistSize: typeof s.previewConfig.artistSize === 'string' && s.previewConfig.artistSize ? s.previewConfig.artistSize : d.previewConfig.artistSize
      };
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
    if (Array.isArray(s.charFolders)) { d.charFolders = normFolderList(s.charFolders); }
    if (Array.isArray(s.outfitFolders)) { d.outfitFolders = normFolderList(s.outfitFolders); }
    if (Array.isArray(s.dismissedBuiltins)) {
      d.dismissedBuiltins = s.dismissedBuiltins.map(String).filter(Boolean);
    }
    return d;
  }
  function normFolderList(arr) {
    var out = [], seen = Object.create(null);
    if (!Array.isArray(arr)) { return out; }
    for (var i = 0; i < arr.length; i++) {
      var nm = String(arr[i] === undefined || arr[i] === null ? '' : arr[i]).trim();
      if (!nm || seen[nm]) { continue; }
      seen[nm] = 1;
      out.push(nm);
    }
    return out;
  }

  function seedBuiltins(d) {
    var dismissed = new Set(Array.isArray(d.dismissedBuiltins) ? d.dismissedBuiltins : []);
    if (typeof BUILTIN_GLOBAL_OUTFITS !== 'undefined' && Array.isArray(BUILTIN_GLOBAL_OUTFITS)) {
      for (var i = 0; i < BUILTIN_GLOBAL_OUTFITS.length; i++) {
        var bo = BUILTIN_GLOBAL_OUTFITS[i];
        if (!bo || dismissed.has(bo.id)) { continue; }
        var oIdx = d.outfitTemplates.findIndex(function (x) { return x && x.id === bo.id; });
        var freshO = typeof normalizeOutfitRecord === 'function' ? normalizeOutfitRecord(bo, bo.id) : JSON.parse(JSON.stringify(bo));
        if (oIdx < 0) {
          d.outfitTemplates.push(freshO);
        } else if (!d.outfitTemplates[oIdx].userEdited) {
          var keepOF = d.outfitTemplates[oIdx].folder;
          d.outfitTemplates[oIdx] = Object.assign({}, freshO, { folder: typeof keepOF === 'string' && keepOF ? keepOF : freshO.folder, userEdited: false });
        }
      }
    }
    if (typeof BUILTIN_GLOBAL_CHARS !== 'undefined' && Array.isArray(BUILTIN_GLOBAL_CHARS)) {
      for (var j = 0; j < BUILTIN_GLOBAL_CHARS.length; j++) {
        var bc = BUILTIN_GLOBAL_CHARS[j];
        if (!bc || dismissed.has(bc.id)) { continue; }
        var cIdx = d.charTemplates.findIndex(function (x) { return x && x.id === bc.id; });
        var freshC = typeof normalizeVisualChar === 'function' ? normalizeVisualChar(bc, bc.id) : JSON.parse(JSON.stringify(bc));
        if (cIdx < 0) {
          d.charTemplates.push(freshC);
        } else if (!d.charTemplates[cIdx].userEdited) {
          var keepCF = d.charTemplates[cIdx].folder;
          d.charTemplates[cIdx] = Object.assign({}, freshC, { folder: typeof keepCF === 'string' && keepCF ? keepCF : freshC.folder, userEdited: false });
        }
      }
    }
    if (typeof BUILTIN_ARTIST_PRESETS !== 'undefined' && Array.isArray(BUILTIN_ARTIST_PRESETS)) {
      var insertCursor = 0;
      for (var ai = 0; ai < BUILTIN_ARTIST_PRESETS.length; ai++) {
        var ba = BUILTIN_ARTIST_PRESETS[ai];
        if (!ba || dismissed.has(ba.id)) { continue; }
        var aIdx = d.artistPresets.findIndex(function (x) { return x && x.id === ba.id; });
        var freshA = normalizeArtistPreset(ba, ai);
        if (aIdx < 0) {
          d.artistPresets.splice(insertCursor, 0, freshA);
          insertCursor++;
        } else {
          if (!d.artistPresets[aIdx].userEdited) {
            d.artistPresets[aIdx] = Object.assign({}, freshA, { userEdited: false });
          }
          insertCursor = Math.max(insertCursor, aIdx + 1);
        }
      }
    }
    if (!d.activeArtistPresetId && !d.artistPresetExplicitNone && d.artistPresets.length) {
      var defHit = d.artistPresets.find(function (p) { return p && p.id === 'builtin-artist-default'; });
      d.activeArtistPresetId = defHit ? defHit.id : d.artistPresets[0].id;
    }
  }

  function mergePreservedCollections(d, primaryObj, secondaryObj) {
    var prevConns = secondaryObj && Array.isArray(secondaryObj.connections) ? secondaryObj.connections : [];
    var prevPresets = secondaryObj && Array.isArray(secondaryObj.artistPresets) ? secondaryObj.artistPresets : [];
    var prevTpls = secondaryObj && Array.isArray(secondaryObj.charTemplates) ? secondaryObj.charTemplates : [];
    var prevOutfits = secondaryObj && Array.isArray(secondaryObj.outfitTemplates) ? secondaryObj.outfitTemplates : [];
    var prevCharFolders = secondaryObj && Array.isArray(secondaryObj.charFolders) ? secondaryObj.charFolders : [];
    var prevOutfitFolders = secondaryObj && Array.isArray(secondaryObj.outfitFolders) ? secondaryObj.outfitFolders : [];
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
    d.charFolders = normFolderList((d.charFolders || []).concat(prevCharFolders));
    d.outfitFolders = normFolderList((d.outfitFolders || []).concat(prevOutfitFolders));
    for (var q = 0; q < prevDismissed.length; q++) {
      if (d.dismissedBuiltins.indexOf(prevDismissed[q]) < 0) { d.dismissedBuiltins.push(prevDismissed[q]); }
    }
  }
  function hasUserImageConfig(d) {
    if (Array.isArray(d.connections)) {
      for (var i = 0; i < d.connections.length; i++) {
        var c = d.connections[i];
        if (!c) { continue; }
        if (String(c.apiKey || '').trim()) { return true; }
        if (c.id !== 'official-nai') { return true; }
        if (c.baseUrl && String(c.baseUrl).trim() && String(c.baseUrl).trim() !== NAI_OFFICIAL_BASE) { return true; }
      }
    }
    if (Array.isArray(d.artistPresets)) {
      for (var j = 0; j < d.artistPresets.length; j++) {
        var p = d.artistPresets[j];
        if (p && (!p.builtin || p.userEdited)) { return true; }
      }
    }
    try {
      var pp = getPostProc && getPostProc();
      if (pp && typeof pp.isIllustrationLinked === 'function' && pp.isIllustrationLinked()) { return true; }
    } catch (e) { }
    return false;
  }

  function migrateLegacyState(d, loadedSchema) {
    if (loadedSchema >= IMAGE_STORE_SCHEMA_VERSION) { return false; }
    if ((d.enabled || d.wrapperEnabled) && !hasUserImageConfig(d)) {
      d.enabled = false;
      d.wrapperEnabled = false;
    }
    d.schemaVersion = IMAGE_STORE_SCHEMA_VERSION;
    return true;
  }

  function loadState() {
    var d = defaultState();
    var all = readVars() || {};
    var fromVars = all[STORAGE_KEY];
    var varTs = Number(all && all._kami_ts ? all._kami_ts[STORAGE_KEY] : 0) || 0;
    var localEnv = readLocalStore(keyScope);
    var fromLocal = localEnv && localEnv.data;
    var localTs = localEnv ? localEnv.ts : 0;
    var hasSaved = false;
    var loadedSchema = Math.max(
      Number(fromVars && fromVars.schemaVersion) || 0,
      Number(fromLocal && fromLocal.schemaVersion) || 0
    );
    /* Last-Write-Wins：脚本变量更新时间严格晚于本机时取变量；否则（含导入新预设空变量）取本机并合并缺失集合 */
    if (fromVars && typeof fromVars === 'object' && (!fromLocal || varTs > localTs)) {
      hasSaved = true;
      var prevLocalSnap = fromLocal && typeof fromLocal === 'object' ? fromLocal : null;
      if (prevLocalSnap) { applySavedObject(d, prevLocalSnap); }
      mergePreservedCollections(d, fromVars, prevLocalSnap);
      loadedTs = varTs > 0 ? Math.floor(varTs) : (keyScope ? Date.now() : 1);
    } else if (fromLocal && typeof fromLocal === 'object') {
      hasSaved = true;
      var prevVarsSnap = fromVars && typeof fromVars === 'object' ? fromVars : null;
      if (prevVarsSnap) { applySavedObject(d, prevVarsSnap); }
      mergePreservedCollections(d, fromLocal, prevVarsSnap);
      loadedTs = localTs;
    }
    seedBuiltins(d);
    if (hasSaved && migrateLegacyState(d, loadedSchema)) {
      needsMigrationPersist = true;
      migrationLocalOnly = !(fromVars && typeof fromVars === 'object');
    }
    return d;
  }

  var state = loadState();
  var globalSubs = [];
  var slotSubs = Object.create(null);
  /* 图片地址缓存：原图与缩略图分开，原图只给槽位预览 / 大图 / 下载使用。
   * - 有上限的 LRU，回收时调用 revokeObjectURL；仍被槽位或画廊持有的地址不回收。
   * - 同一张图同一版本的并发读取合并成一个 Promise，避免重复解码与重复建地址。 */
  var urlCache = Object.create(null);       // imageId -> 原图 objectURL
  var thumbUrlCache = Object.create(null);  // imageId -> 缩略图 objectURL
  var urlCacheOrder = [];                   // 原图 LRU（最近使用在末尾）
  var thumbUrlCacheOrder = [];              // 缩略图 LRU
  var urlInflight = Object.create(null);    // imageId|variant -> Promise<{url, kind}|null>
  var urlRefs = Object.create(null);        // objectURL -> 画廊 / 预览持有的引用计数
  var urlEpoch = Object.create(null);       // imageId -> 删除计数，防止删除后旧异步读取回填缓存
  var URL_FULL_LIMIT = 16;
  var URL_THUMB_LIMIT = 160;
  function urlCacheVariant(key, variant) { return variant === 'thumb' ? thumbUrlCache[key] : urlCache[key]; }
  function urlCacheOrderOf(variant) { return variant === 'thumb' ? thumbUrlCacheOrder : urlCacheOrder; }
  function urlIsProtected(id, variant) {
    var slots = Object.keys(slotMetaCache);
    for (var i = 0; i < slots.length; i++) {
      var m = slotMetaCache[slots[i]];
      if (m && m.activeImageId === id) { return true; }
    }
    return false;
  }
  function touchUrlCache(id, variant) {
    var order = urlCacheOrderOf(variant);
    var at = order.indexOf(id);
    if (at >= 0) { order.splice(at, 1); }
    order.push(id);
  }
  function revokeObjectUrlSafe(url) {
    if (!url) { return; }
    try { URL.revokeObjectURL(url); } catch (e) { }
  }
  function evictUrlCache(variant, pendingId) {
    var cache = variant === 'thumb' ? thumbUrlCache : urlCache;
    var order = urlCacheOrderOf(variant);
    var limit = variant === 'thumb' ? URL_THUMB_LIMIT : URL_FULL_LIMIT;
    // 只走一轮。调用者拿到刚建的地址前，不能把它当作未使用的旧地址回收。
    for (var i = 0; order.length > limit && i < order.length;) {
      var id = order[i], url = cache[id];
      if (id === pendingId || urlRefs[url] > 0 || urlIsProtected(id, variant)) { i++; continue; }
      order.splice(i, 1);
      delete cache[id];
      revokeObjectUrlSafe(url);
    }
  }
  function revokeImageUrls(id) {
    if (!id) { return; }
    urlEpoch[id] = (urlEpoch[id] || 0) + 1;
    var full = urlCache[id], thumb = thumbUrlCache[id];
    if (full) { delete urlCache[id]; var fi = urlCacheOrder.indexOf(id); if (fi >= 0) { urlCacheOrder.splice(fi, 1); } revokeObjectUrlSafe(full); }
    if (thumb) { delete thumbUrlCache[id]; var ti = thumbUrlCacheOrder.indexOf(id); if (ti >= 0) { thumbUrlCacheOrder.splice(ti, 1); } revokeObjectUrlSafe(thumb); }
  }
  function cachedFullUrl(imageId) { return imageId ? (urlCache[imageId] || '') : ''; }
  var autoTriggered = new Set();
  var slotStatus = Object.create(null); // slotKey -> { status, error, abort }
  var slotMetaCache = Object.create(null); // slotKey -> { history, activeImageId, override }
  var slotEpoch = Object.create(null); // slotKey -> number（防止清理/删除前发起的旧异步读取回写脏缓存）
  function bumpSlotEpoch(sk) {
    if (!sk) { return 0; }
    slotEpoch[sk] = (slotEpoch[sk] || 0) + 1;
    return slotEpoch[sk];
  }
  function purgeDeletedImages(ids) {
    if (!Array.isArray(ids) || !ids.length) { return; }
    var delSet = new Set();
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (!id) { continue; }
      delSet.add(id);
      revokeImageUrls(id);
    }
    if (!delSet.size) { return; }
    var keys = Object.keys(slotMetaCache);
    for (var k = 0; k < keys.length; k++) {
      var sk = keys[k];
      var meta = slotMetaCache[sk];
      if (!meta || !Array.isArray(meta.history)) { continue; }
      var nextHist = meta.history.filter(function (x) { return !delSet.has(x); });
      var activeHit = meta.activeImageId && delSet.has(meta.activeImageId);
      if (nextHist.length !== meta.history.length || activeHit) {
        meta.history = nextHist;
        if (activeHit) { meta.activeImageId = nextHist.length ? nextHist[nextHist.length - 1] : ''; }
        bumpSlotEpoch(sk);
        notifySlot(sk);
      }
    }
  }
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
        id: p.id, name: p.name, builtin: !!p.builtin, userEdited: !!p.userEdited,
        positive: p.positive, positiveSuffix: p.positiveSuffix, negative: p.negative,
        params: cleanSamplingOverride(p.params),
        vibes: (p.vibes || []).map(function (v) {
          return { id: v.id, name: v.name || '', tensor: v.tensor || null, tensorModel: v.tensorModel || null, b64: '', thumbnail: v.thumbnail && v.thumbnail.length < 24000 ? v.thumbnail : '', info: v.info, strength: v.strength, enabled: v.enabled !== false };
        })
      };
    });
    var payload = {
      schemaVersion: IMAGE_STORE_SCHEMA_VERSION,
      enabled: state.enabled, wrapperEnabled: state.wrapperEnabled, openDelim: state.openDelim, closeDelim: state.closeDelim,
      autoGenerateLatest: state.autoGenerateLatest, webpStorage: state.webpStorage,
      vibesEnabled: state.vibesEnabled, followPresetVibes: state.followPresetVibes, useWardrobe: state.useWardrobe,
      solveCustomSource: state.solveCustomSource,
      concurrencyEnabled: state.concurrencyEnabled, maxConcurrency: state.maxConcurrency, minIntervalMs: state.minIntervalMs,
      presetWidth: state.presetWidth, presetHeight: state.presetHeight, allowModelSize: state.allowModelSize, lockOpus1Mp: state.lockOpus1Mp,
      globalSampling: state.globalSampling, globalPrompts: state.globalPrompts,
      activeConnectionId: state.activeConnectionId, connections: connSafe,
      activeArtistPresetId: state.activeArtistPresetId, artistPresetExplicitNone: !!state.artistPresetExplicitNone,
      artistPresets: presetsSafe,
      artPresets: cleanArtPresets(state.artPresets), artCombos: cleanArtCombos(state.artCombos),
      previewConfig: Object.assign({}, state.previewConfig),
      charTemplates: state.charTemplates,
      outfitTemplates: state.outfitTemplates,
      charFolders: state.charFolders,
      outfitFolders: state.outfitFolders,
      dismissedBuiltins: state.dismissedBuiltins
    };
    writeLocalStore(payload, ts);
    if (!opts.localOnly) {
      var snapshot = JSON.parse(JSON.stringify(payload));
      function merge(all) {
        all[STORAGE_KEY] = snapshot;
        all._kami_ts = Object.assign({}, all._kami_ts || {});
        all._kami_ts[STORAGE_KEY] = ts;
      }
      if (typeof kamiQueueVariableWrite === 'function') {
        kamiQueueVariableWrite(readVars, writeVars, merge, {});
      } else {
        var all = readVars() || {};
        merge(all);
        writeVars(all);
      }
    }
  }
  if (needsMigrationPersist) {
    needsMigrationPersist = false;
    save({ silentDirty: true, localOnly: migrationLocalOnly });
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
    if (keyScope !== null) {
      dirty = false;
      loadedTs = 0;
      state = defaultState();
      seedBuiltins(state);
    }
    keyScope = nextSc;
    var localEnv = readLocalStore(keyScope);
    var prevRenderSig = state.enabled + '|' + state.wrapperEnabled + '|' + state.openDelim + '|' + state.closeDelim;
    var scopeSchemaToMigrate = -1;
    if (!dirty && localEnv && localEnv.data && typeof localEnv.data === 'object' && localEnv.ts > loadedTs) {
      var prevConns = state.connections.slice();
      scopeSchemaToMigrate = Number(localEnv.data.schemaVersion) || 0;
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
    if (scopeSchemaToMigrate >= 0) { migrateLegacyState(state, scopeSchemaToMigrate); }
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

  function isThumbVariant(opts) {
    return !!(opts && (opts === 'thumb' || opts.variant === 'thumb' || opts.thumb === true || opts.thumbnail === true));
  }

  /* 读取单张图片地址。默认读原图（槽位预览、大图、下载）；传 { variant: 'thumb' } 优先读缩略图，
   * 旧图没有缩略图时回退到原图并把回退结果显示为原图地址。并发请求合并，不重复读取。 */
  async function loadImageUrl(imageId, want) {
    if (!imageId || !db) { return null; }
    var cached = urlCacheVariant(imageId, want);
    if (cached) { touchUrlCache(imageId, want); return { url: cached, kind: want }; }
    var key = imageId + '|' + want;
    if (urlInflight[key]) { return urlInflight[key]; }
    var epoch = urlEpoch[imageId] || 0;
    var task = (async function () {
      var payload = null;
      if (typeof db.getImagePayload === 'function') {
        payload = await db.getImagePayload(imageId, { variant: want, fallbackFull: want === 'thumb' });
      } else {
        /* 兼容未拆分图表的旧数据库对象 */
        var rec = await db.getImage(imageId);
        if (rec) {
          if (want === 'thumb' && rec.thumbBlob) { payload = { blob: rec.thumbBlob, kind: 'thumb' }; }
          else if (rec.blob) { payload = { blob: rec.blob, kind: 'full' }; }
          else if (rec.thumbBlob) { payload = { blob: rec.thumbBlob, kind: 'thumb' }; }
        }
      }
      if (!payload || !payload.blob) { return null; }
      var actual = payload.kind === 'full' ? 'full' : 'thumb';
      if (disposed || (urlEpoch[imageId] || 0) !== epoch) { return null; }
      // 旧图只在网格首次需要时生成小图，原始文件和存储设置保持不变。
      if (actual === 'full' && want === 'thumb' && host.document && typeof host.createImageBitmap === 'function') {
        var bmp;
        try {
          bmp = await host.createImageBitmap(payload.blob, {resizeWidth:320, resizeQuality:'medium'});
          var small = await makeThumbnail(bmp);
          if (small) { payload = {blob:small}; actual = 'thumb'; }
        } catch (e) { /* 不支持解码的图片仍可直接展示 */ }
        finally { if (bmp && bmp.close) { bmp.close(); } }
      }
      if (disposed || (urlEpoch[imageId] || 0) !== epoch) { return null; }
      /* 回退到原图时若原图已在缓存，直接复用同一地址，避免同一张图建两份地址 */
      if (actual === 'full' && urlCache[imageId]) {
        touchUrlCache(imageId, 'full');
        return { url: urlCache[imageId], kind: 'full' };
      }
      var blob = payload.blob instanceof Blob ? payload.blob : new Blob([payload.blob], { type: 'image/png' });
      var url = URL.createObjectURL(blob);
      var cache = actual === 'thumb' ? thumbUrlCache : urlCache;
      var existing = cache[imageId];
      if (existing) { revokeObjectUrlSafe(url); touchUrlCache(imageId, actual); return { url: existing, kind: actual }; }
      cache[imageId] = url;
      touchUrlCache(imageId, actual);
      evictUrlCache(actual, imageId);
      return { url: url, kind: actual };
    })();
    urlInflight[key] = task;
    try { return await task; } finally { if (urlInflight[key] === task) { delete urlInflight[key]; } }
  }

  async function ensureImageUrl(imageId, opts) {
    if (!imageId) { return ''; }
    var want = isThumbVariant(opts) ? 'thumb' : 'full';
    var hit = urlCacheVariant(imageId, want);
    if (hit) { touchUrlCache(imageId, want); return hit; }
    if (!db) { return ''; }
    try {
      var loaded = await loadImageUrl(imageId, want);
      return loaded ? loaded.url : '';
    } catch (e) { return ''; }
  }

  /* 前端显式持有图片地址（画廊分页窗口）：持有期间不会被 LRU 回收，用完调用 releaseImageUrl。 */
  async function retainImageUrl(imageId, opts) {
    var url = await ensureImageUrl(imageId, opts);
    if (!url) { return ''; }
    urlRefs[url] = (urlRefs[url] || 0) + 1;
    return url;
  }
  function releaseImageUrl(url) {
    if (!url || !urlRefs[url]) { return; }
    urlRefs[url]--;
    if (urlRefs[url] > 0) { return; }
    delete urlRefs[url];
    evictUrlCache("thumb");
    evictUrlCache("full");
    /* 仍留在缓存里的地址留给 LRU 复用；已不在缓存中的立即回收 */
    var stillCached = false;
    var ids = Object.keys(urlCache);
    for (var i = 0; i < ids.length; i++) { if (urlCache[ids[i]] === url) { stillCached = true; break; } }
    if (!stillCached) {
      var tids = Object.keys(thumbUrlCache);
      for (var j = 0; j < tids.length; j++) { if (thumbUrlCache[tids[j]] === url) { stillCached = true; break; } }
    }
    if (!stillCached) { revokeObjectUrlSafe(url); }
  }

  async function makeThumbnail(bmp) {
    var scale = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
    var tc = host.document.createElement('canvas');
    tc.width = Math.max(1, Math.round(bmp.width * scale));
    tc.height = Math.max(1, Math.round(bmp.height * scale));
    tc.getContext('2d').drawImage(bmp, 0, 0, tc.width, tc.height);
    return new Promise(function (resolve) { tc.toBlob(resolve, 'image/webp', 0.78); });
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
      var thumbBlob = await makeThumbnail(bmp);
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
    var ep = slotEpoch[slotKey] || 0;
    var sl = await db.getSlot(slotKey);
    if (disposed || (slotEpoch[slotKey] || 0) !== ep) { return slotMetaCache[slotKey] || null; }
    slotMetaCache[slotKey] = sl || { slotKey: slotKey, history: [], activeImageId: '', override: null };
    if (slotMetaCache[slotKey].activeImageId) { await ensureImageUrl(slotMetaCache[slotKey].activeImageId); }
    if (disposed || (slotEpoch[slotKey] || 0) !== ep) { return slotMetaCache[slotKey] || null; }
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

  function getMergedVisualMaps() {
    /* 合并全局模板 + 当前聊天 SOLVE 角色/衣柜（当前聊天优先级高于全局） */
    var chars = {};
    for (var tc = 0; tc < state.charTemplates.length; tc++) {
      var ct = state.charTemplates[tc];
      if (ct && ct.id) { chars[ct.id] = ct; }
    }
    if (solve && solve.ready()) {
      var svc = solve.getVisualCharacters() || {};
      var svKeys = Object.keys(svc);
      for (var si = 0; si < svKeys.length; si++) { chars[svKeys[si]] = svc[svKeys[si]]; }
    }
    var outfits = {};
    for (var to = 0; to < state.outfitTemplates.length; to++) {
      var ot = state.outfitTemplates[to];
      if (ot && ot.id) { outfits[ot.id] = ot; }
    }
    if (solve && solve.ready() && typeof solve.getVisualOutfits === 'function') {
      var svo = solve.getVisualOutfits() || {};
      var soKeys = Object.keys(svo);
      for (var oi = 0; oi < soKeys.length; oi++) { outfits[soKeys[oi]] = svo[soKeys[oi]]; }
    }
    return { chars: chars, outfits: outfits };
  }

  function resolveSlotBuild(slotCtx, overrideArg) {
    var conn = activeConnection();
    var ov = overrideArg !== undefined
      ? overrideArg
      : ((slotMetaCache[slotCtx.slotKey] && slotMetaCache[slotCtx.slotKey].override) || slotCtx.override || null);
    var parsed = ov && ov.parsed ? ov.parsed : slotCtx.parsed;
    var preset = (ov && ov.artistPresetId === '__none__') ? null
      : (ov && ov.artistPresetId) ? artistPresetById(ov.artistPresetId)
      : (parsed && parsed.presetHint) ? (artistPresetByName(parsed.presetHint) || activeArtistPreset())
      : activeArtistPreset();
    var composed;
    if (ov && ov.editMode === 'raw' && ov.rawPrompt && typeof ov.rawPrompt === 'object') {
      var rawChars = Array.isArray(ov.rawPrompt.charCaptions) ? ov.rawPrompt.charCaptions : [];
      var cleanChars = [];
      for (var rc = 0; rc < rawChars.length; rc++) {
        var rci = rawChars[rc];
        if (!rci || typeof rci !== 'object') { continue; }
        var pTxt = sanitizeNaiWeightSyntax(String(rci.prompt || '').trim());
        if (!pTxt) { continue; }
        var ctr = (rci.center && typeof rci.center.x === 'number' && typeof rci.center.y === 'number')
          ? { x: Math.max(0, Math.min(1, rci.center.x)), y: Math.max(0, Math.min(1, rci.center.y)) }
          : { x: 0.5, y: 0.5 };
        cleanChars.push({ prompt: pTxt, uc: sanitizeNaiWeightSyntax(String(rci.uc || '').trim()), center: ctr });
      }
      composed = {
        baseCaption: sanitizeNaiWeightSyntax(String(ov.rawPrompt.baseCaption || '').trim()),
        negativeCaption: sanitizeNaiWeightSyntax(String(ov.rawPrompt.negativeCaption || '').trim()),
        charCaptions: cleanChars,
        useCoords: cleanChars.some(function (c) { return c.center.x !== 0.5 || c.center.y !== 0.5; }),
        sizeHint: (ov && ov.sizeHint) || (parsed && parsed.sizeHint) || '',
        presetHint: (parsed && parsed.presetHint) || ''
      };
    } else {
      var maps = getMergedVisualMaps();
      composed = composeNaiPrompt({
        model: conn ? conn.model : '',
        parsed: parsed || { scene: '', negative: '', characters: [] },
        globalPrompts: state.globalPrompts,
        artistPreset: preset || {},
        visualChars: Object.keys(maps.chars).length ? maps.chars : null,
        visualOutfits: Object.keys(maps.outfits).length ? maps.outfits : null,
        useWardrobe: state.useWardrobe
      });
    }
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
    var charRefs = [];
    if (parsed && Array.isArray(parsed.characters)) {
      parsed.characters.forEach(function (c) {
        if (c && c.ref && charRefs.indexOf(c.ref) < 0) { charRefs.push(c.ref); }
      });
    }
    return { conn: conn, preset: preset, composed: composed, dims: dims, model: model, family: family, payload: payload, vibes: vibes, charRefs: charRefs, title: (slotCtx && slotCtx.title) || (parsed && parsed.title) || '' };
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
    var paramsNow = (built.payload && built.payload.parameters) || {};
    var snapshot = {
      model: built.model,
      width: packed.width || built.dims.width,
      height: packed.height || built.dims.height,
      seed: paramsNow.seed,
      steps: paramsNow.steps,
      scale: paramsNow.scale,
      sampler: paramsNow.sampler,
      cfgRescale: paramsNow.cfg_rescale,
      noiseSchedule: paramsNow.noise_schedule,
      varietyBoost: !!paramsNow.skip_cfg_above_sigma,
      vibeCount: Array.isArray(built.vibes) ? built.vibes.length : 0,
      artistPresetId: built.preset ? (built.preset.id || '') : '',
      artistPresetName: built.preset ? built.preset.name : '',
      baseCaption: built.composed.baseCaption,
      negativeCaption: built.composed.negativeCaption,
      charCaptions: built.composed.charCaptions
    };
    if (disposed || (signal && signal.aborted)) {
      var abErr1 = new Error('已取消');
      abErr1.name = 'AbortError';
      throw abErr1;
    }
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
      title: built.title || '',
      charRefs: Array.isArray(built.charRefs) ? built.charRefs : [],
      promptSnapshot: snapshot
    });
    slotMetaCache[slotCtx.slotKey] = saved.slot;
    await ensureImageUrl(saved.image.id);
    slotStatus[slotCtx.slotKey] = { status: 'done', error: '', abort: null };
    notifySlot(slotCtx.slotKey);
    notifyGlobal();
    return saved;
  }

  function previewKey(kind, id, scope) {
    var cleanId = String(id || '').trim();
    if (!cleanId) { return ''; }
    if (kind === 'artist') { return 'preview:artist:' + cleanId; }
    var sc = String(scope || 'global').trim() || 'global';
    if (sc === 'chat') {
      var ctx = contextFn();
      sc = (ctx && ctx.chatId) ? ('chat_' + ctx.chatId) : 'chat_default';
    }
    return 'preview:' + kind + ':' + sc + ':' + cleanId;
  }

  function inferPreviewGenderTag(charObj) {
    var raw = '';
    if (charObj && charObj.traits && Array.isArray(charObj.traits.gender)) {
      raw += ' ' + charObj.traits.gender.join(' ');
    }
    if (charObj && typeof charObj.base === 'string') { raw += ' ' + charObj.base; }
    if (charObj && Array.isArray(charObj.prose)) {
      raw += ' ' + charObj.prose.map(function (p) { return (p && p.enabled !== false && p.text) ? p.text : ''; }).join(' ');
    }
    if (charObj && typeof charObj.name === 'string') { raw += ' ' + charObj.name; }
    if (charObj && typeof charObj.gender === 'string') { raw += ' ' + charObj.gender; }
    var lo = raw.toLowerCase();
    if (/\b(?:1boy|boy|male|man|shota|otoko)\b/.test(lo) || /男|少年|大叔|先生/.test(raw)) { return '1boy'; }
    return '1girl';
  }

  function inferOutfitGenderTag(outfitObj) {
    var parts = outfitObj && outfitObj.parts ? outfitObj.parts : {};
    var all = [];
    Object.keys(parts).forEach(function (k) { if (Array.isArray(parts[k])) { all = all.concat(parts[k]); } });
    if (outfitObj && Array.isArray(outfitObj.prose)) {
      outfitObj.prose.forEach(function (p) { if (p && p.enabled !== false && p.text) { all.push(p.text); } });
    }
    var hay = (String((outfitObj && outfitObj.name) || '') + ' ' + all.join(' ')).toLowerCase();
    if (/\b(?:menswear|male clothes|suit)\b/.test(hay) || /男士|男装/.test(hay)) { return '1boy'; }
    return '1girl';
  }

  function cleanupPreviewSlot(slotKey) {
    if (!db || !slotKey || typeof db.deleteSlot !== 'function') { return Promise.resolve(null); }
    bumpSlotEpoch(slotKey);
    return db.deleteSlot(slotKey).then(function (r) {
      if (r && Array.isArray(r.deletedImages)) {
        for (var i = 0; i < r.deletedImages.length; i++) {
          var imgId = r.deletedImages[i];
          revokeImageUrls(imgId);
        }
      }
      bumpSlotEpoch(slotKey);
      delete slotMetaCache[slotKey];
      notifySlot(slotKey);
      return r;
    }).catch(function () { return null; });
  }

  async function clearFloorSlots(mesIdx, fk, source, oldItems) {
    var ctx = contextFn();
    var chatId = (ctx && ctx.chatId) || 'chat';
    var tag = source === 'wrapper' ? ':w:' : ':p:';
    var prefix = chatId + ':' + fk + tag;
    var keySet = new Set();
    if (Array.isArray(oldItems)) {
      for (var i = 0; i < oldItems.length; i++) {
        var it = oldItems[i];
        var suffix = source === 'wrapper'
          ? (it && typeof it.index === 'number' ? it.index : i)
          : ((it && it.id) ? it.id : i);
        keySet.add(prefix + suffix);
      }
    }
    var cachedKeys = Object.keys(slotMetaCache);
    for (var ci = 0; ci < cachedKeys.length; ci++) {
      if (cachedKeys[ci].indexOf(prefix) === 0) { keySet.add(cachedKeys[ci]); }
    }
    var statusKeys = Object.keys(slotStatus);
    for (var si = 0; si < statusKeys.length; si++) {
      if (statusKeys[si].indexOf(prefix) === 0) { keySet.add(statusKeys[si]); }
    }
    for (var qi = 0; qi < queue.length; qi++) {
      if (queue[qi] && queue[qi].slotKey && queue[qi].slotKey.indexOf(prefix) === 0) { keySet.add(queue[qi].slotKey); }
    }
    autoTriggered.forEach(function (ak) {
      if (ak.indexOf(prefix) === 0) { keySet.add(ak); }
    });
    var keys = Array.from(keySet);
    for (var k = 0; k < keys.length; k++) {
      var sk = keys[k];
      bumpSlotEpoch(sk);
      cancelSlot(sk);
      autoTriggered.delete(sk);
      delete slotStatus[sk];
      delete slotMetaCache[sk];
    }
    if (db && typeof db.deleteSlotsByPrefix === 'function') {
      try {
        var res = await db.deleteSlotsByPrefix(prefix);
        if (res && Array.isArray(res.deletedImages)) {
          for (var di = 0; di < res.deletedImages.length; di++) {
            var imgId = res.deletedImages[di];
            revokeImageUrls(imgId);
          }
        }
        if (res && Array.isArray(res.deletedSlots)) {
          for (var ds = 0; ds < res.deletedSlots.length; ds++) {
            var dKey = res.deletedSlots[ds];
            keySet.add(dKey);
            bumpSlotEpoch(dKey);
            autoTriggered.delete(dKey);
            delete slotStatus[dKey];
            delete slotMetaCache[dKey];
          }
        }
      } catch (e) {
        try { console.warn('[生图] deleteSlotsByPrefix 失败，回退逐条清理', e); } catch (_) { }
        for (var fb = 0; fb < keys.length; fb++) {
          await cleanupPreviewSlot(keys[fb]);
        }
      }
    } else {
      for (var fkIdx = 0; fkIdx < keys.length; fkIdx++) {
        await cleanupPreviewSlot(keys[fkIdx]);
      }
    }
    keySet.forEach(function (nk) { notifySlot(nk); });
    notifySlotsChanged(mesIdx);
    notifyGlobal();
    return keySet.size;
  }

  async function runDirectPreviewJob(slotKey, built, signal) {
    var conn = built.conn;
    if (!conn || !conn.baseUrl) { throw new Error('请先在「生图 → 概览」中配置 NovelAI 连接'); }
    if (!conn.apiKey) { throw new Error('请先在「生图 → 概览」中填写 API Key / Access Token'); }
    var eps = resolveNaiEndpoints(conn.baseUrl, conn.useStProxy);
    var bodyStr = JSON.stringify(built.payload);
    var headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + conn.apiKey };
    slotStatus[slotKey] = { status: 'generating', error: '', abort: slotStatus[slotKey] && slotStatus[slotKey].abort };
    notifySlot(slotKey);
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
    var pParams = (built.payload && built.payload.parameters) || {};
    var snapshot = {
      model: built.model,
      width: packed.width || built.dims.width,
      height: packed.height || built.dims.height,
      seed: pParams.seed,
      steps: pParams.steps,
      scale: pParams.scale,
      sampler: pParams.sampler,
      cfgRescale: pParams.cfg_rescale,
      noiseSchedule: pParams.noise_schedule,
      varietyBoost: !!pParams.skip_cfg_above_sigma,
      vibeCount: Array.isArray(built.vibes) ? built.vibes.length : 0,
      artistPresetId: built.preset ? (built.preset.id || '') : '',
      artistPresetName: built.preset ? built.preset.name : '',
      baseCaption: built.composed.baseCaption,
      negativeCaption: built.composed.negativeCaption,
      charCaptions: built.composed.charCaptions
    };
    if (disposed || (signal && signal.aborted)) {
      var abErr2 = new Error('已取消');
      abErr2.name = 'AbortError';
      throw abErr2;
    }
    var saved = await db.saveGeneratedImage({
      slotKey: slotKey,
      blob: packed.blob,
      thumbBlob: packed.thumbBlob,
      mime: packed.mime,
      width: snapshot.width,
      height: snapshot.height,
      chatId: built.chatId || '',
      mesIndex: -1,
      swipeId: 0,
      source: 'preview',
      promptSnapshot: snapshot
    });
    slotMetaCache[slotKey] = saved.slot;
    await ensureImageUrl(saved.image.id);
    slotStatus[slotKey] = { status: 'done', error: '', abort: null };
    notifySlot(slotKey);
    notifyGlobal();
    return saved;
  }

  function enqueuePreview(slotKey, buildFn) {
    if (!db) { return Promise.reject(new Error('图片数据库未就绪')); }
    if (!slotKey) { return Promise.reject(new Error('无效的预览槽位')); }
    if (queuePosOf(slotKey) > 0 || (slotStatus[slotKey] && ['queued','generating'].includes(slotStatus[slotKey].status))) {
      return Promise.resolve(null);
    }
    var ac = new host.AbortController();
    slotStatus[slotKey] = { status: 'queued', error: '', abort: ac };
    notifySlot(slotKey);
    return new Promise(function (resolve, reject) {
      queue.push({
        slotKey: slotKey,
        run: async function () {
          try {
            var built = buildFn();
            return await runDirectPreviewJob(slotKey, built, ac.signal);
          } catch (err) {
            var aborted = ac.signal.aborted || (err && err.name === 'AbortError');
            var msg = aborted ? '' : (err && err.message ? err.message : String(err));
            slotStatus[slotKey] = { status: aborted ? 'idle' : 'error', error: msg, abort: null };
            notifySlot(slotKey);
            if (!aborted) { toast('error', '预览生成失败：' + msg); }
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

  // 画师试图、人物配图、衣柜试穿共用参数、画幅和模型适配。
  function buildPreviewRequest(options) {
    var conn = activeConnection(), preset = options.preset || activeArtistPreset();
    var model = conn ? conn.model : 'nai-diffusion-4-5-full';
    var composed = composeNaiPrompt({
      model:model, parsed:options.parsed, globalPrompts:state.globalPrompts, artistPreset:preset || {},
      visualChars:options.chars, visualOutfits:options.outfits, useWardrobe:!!options.outfits
    });
    // V5 Medium 的角色负面词由 buildNaiGeneratePayload 统一转换为负权重。
    var dims = resolveNaiDimensions({
      presetWidth:options.width, presetHeight:options.height,
      allowModelSize:!!options.size, modelSize:options.size, lockOpus1Mp:state.lockOpus1Mp
    });
    var sampling = Object.assign({},preset && preset.params || {});
    if (typeof options.seed === 'number' && options.seed >= 0) sampling.seed = Math.floor(options.seed);
    var vibes = state.vibesEnabled && state.followPresetVibes && preset && Array.isArray(preset.vibes) ? preset.vibes : [];
    var payload = buildNaiGeneratePayload({model:model,composed:composed,globalSampling:state.globalSampling,
      presetSampling:sampling,width:dims.width,height:dims.height,vibes:vibes});
    return {conn:conn,preset:preset,composed:composed,dims:dims,model:model,payload:payload,vibes:vibes,
      family:inferNaiModelFamily(model),chatId:options.chatId || ''};
  }

  function generateArtistPreview(presetId) {
    var preset = artistPresetById(presetId);
    if (!preset) { return Promise.reject(new Error('未找到画师串预设')); }
    var key = previewKey('artist', preset.id);
    return enqueuePreview(key, function () {
      var pc = state.previewConfig || {};
      var scene = String(pc.artistPrompt || '').trim() || '1girl, solo, upper body, long silver hair, amber eyes, white sundress, soft smile, looking at viewer';
      var neg = String(pc.artistNegative || '').trim();
      return buildPreviewRequest({preset:preset, parsed:{scene:scene,negative:neg,characters:[]},
        width:state.presetWidth,height:state.presetHeight,size:pc.artistSize || 'portrait',seed:pc.artistSeed});
    });
  }

  async function generateMissingArtistPreviews() {
    if (!db) { return { queued: 0 }; }
    var queued = 0;
    for (var i = 0; i < state.artistPresets.length; i++) {
      var p = state.artistPresets[i];
      if (!p || !p.id) { continue; }
      var key = previewKey('artist', p.id);
      var sl = slotMetaCache[key] || await db.getSlot(key);
      if (sl) { slotMetaCache[key] = sl; }
      if (sl && Array.isArray(sl.history) && sl.history.length > 0) { continue; }
      if (queuePosOf(key) > 0 || (slotStatus[key] && slotStatus[key].status === 'generating')) { continue; }
      queued++;
      generateArtistPreview(p.id).catch(function () { });
    }
    return { queued: queued };
  }

  // 图鉴只读取本聊天同一 ID 的视觉数据。全身图沿用生图面板已有的角色预览。
  var archiveFrames = {
    avatar: [1024,1024,'portrait, close-up, face focus, centered, looking at viewer, simple background'],
    bust: [832,1216,'upper body, three-quarter view, relaxed pose, soft lighting, simple background'],
    full: [832,1216,'1.3::full body::, standing, feet in frame, neutral pose, simple background, character reference sheet'],
    scene: [1216,832,'cinematic composition, medium shot, detailed background, atmospheric lighting']
  };
  function archiveKey(chatId, id, frame, global) {
    if ((!global && !chatId) || !id || (frame !== 'expression' && !Object.hasOwn(archiveFrames,frame))) return '';
    return previewKey(frame === 'full' ? 'char' : 'archive-' + frame, id, global ? 'global' : 'chat_' + chatId);
  }
  function artGroups() { return ['expression','pose','action','gaze','background','camera','lighting']; }

  // 组合只保存所选标签，不携带人物外貌、聊天标识或衣柜引用。
  function cleanArtCombos(rows) {
    return (Array.isArray(rows) ? rows : []).flatMap(function (row) {
      if (!row || typeof row.name !== 'string' || !row.name.trim() || !/^combo-[\w-]+$/.test(row.id) ||
          !['avatar','bust','full','scene'].includes(row.frame) || !row.picks) return [];
      var picks = {};
      artGroups().forEach(function (group) {
        var item = row.picks[group];
        if (item && typeof item.tags === 'string' && item.tags.trim()) {
          picks[group] = { group:group, id:String(item.id || 'draft'), name:String(item.name || ''), tags:item.tags.trim() };
        }
      });
      return Object.keys(picks).length ? [{id:row.id,name:row.name.trim(),frame:row.frame,picks:picks}] : [];
    });
  }
  function saveArtCombo(name, frame, picks) {
    var combo = cleanArtCombos([{id:imUid('combo'),name:name,frame:frame,picks:picks}])[0];
    if (!combo) throw new Error('请填写名称并至少选择一项配图标签。');
    if (state.artCombos.some(function (r) { return r.frame===frame && r.name===combo.name; })) {
      throw new Error('当前取景已有同名组合，请换个名称。');
    }
    state.artCombos.push(combo);
    save(); notifyGlobal();
    return combo.id;
  }
  function deleteArtCombo(id) {
    state.artCombos = state.artCombos.filter(function (r) { return r.id!==id; });
    save(); notifyGlobal();
  }
  function cleanArtPresets(rows) {
    return (Array.isArray(rows) ? rows : []).filter(function (r) {
      return r && artGroups().includes(r.group) && typeof r.id === 'string' &&
        /^art-[\w-]+$/.test(r.id) && typeof r.name === 'string' && r.name.trim() && typeof r.tags === 'string' && r.tags.trim();
    }).map(function (r) { return {group:r.group,id:r.id,name:r.name.trim(),tags:r.tags.trim()}; });
  }
  function saveArtPreset(group, name, tags, id) {
    var row = cleanArtPresets([{group:group,name:name,tags:tags,id:id || imUid('art')}])[0];
    if (!row) throw new Error('请填写名称和标签。');
    var list = state.artPresets;
    if (list.some(function (r) { return r.group === group && r.name === row.name && r.id !== id; })) {
      throw new Error('已有同名组合，请换个名称或更新原组合。');
    }
    if (id) {
      var index = list.findIndex(function (r) { return r.group === group && r.id === id; });
      if (index < 0) throw new Error('原组合已不存在。');
      list[index] = row;
    } else list.push(row);
    save(); notifyGlobal();
    return Object.assign({},row);
  }
  function deleteArtPreset(id) {
    state.artPresets = state.artPresets.filter(function (r) { return r.id !== id; });
    save(); notifyGlobal();
  }
  function archiveSubject(chatId,id,outfit,frame,picks,global,templateDraft) {
    var chars = {}, v, wardrobe = {};
    if (global) {
      v = templateDraft || state.charTemplates.find(function (row) { return row.id === id; });
      if (!v) return null;
    } else {
      var ctx = contextFn();
      if (!chatId || !ctx || String(ctx.chatId) !== chatId || !solve || !solve.ready()) return null;
      chars = solve.getWorldState().characters || {};
      var visual = solve.getVisualCharacters() || {};
      if (!Object.hasOwn(chars,id) && !Object.hasOwn(visual,id)) return null;
      v = Object.hasOwn(visual,id) ? visual[id] : {};
      wardrobe = typeof solve.getVisualOutfits === 'function' ? solve.getVisualOutfits() || {} : {};
    }
    var matched = Object.assign({},v,{id:id});
    var choices = [];
    var selected;
    function offer(scope,label,key,rec) {
      if (!rec || !key) return;
      var value = scope + ':' + key;
      choices.push({value:value,label:label+' · '+(rec.name || key)});
      if (outfit === value) selected = rec;
    }
    Object.entries(wardrobe).forEach(function (p) { offer('chat','聊天',p[0],p[1]); });
    state.outfitTemplates.forEach(function (o) { offer('tpl','模板',o.id,o); });
    // 同名或同 ID 的套装按来源取值。临时换装不套用原衣服的增删词。
    var entry = {ref:id,outfit:'',add:[],remove:[]};
    var clothes = Object.assign(Object.fromEntries(state.outfitTemplates.map(function (o) { return [o.id,o]; })), wardrobe);
    if (outfit && outfit !== 'current') {
      if (outfit === 'plain') {
        entry.outfit = '__none__';
        entry.add = ['plain white sleeveless shirt','simple dark shorts'];
      } else if (outfit === 'manual') entry.outfit = '__none__';
      else if (selected) {
        entry.outfit = 'archive-selection';
        entry._frozenOverride = {add:[],remove:[]};
        clothes = {'archive-selection':selected};
      } else return null;
    }
    var built = archiveCharacterCaption(entry,matched,clothes);
    var ch = chars[id] || {};
    var gender = [ch.gender,ch.age,v.traits && v.traits.gender].join(' ');
    var tag = /男|\b(?:1boy|boy|male|man)\b/i.test(gender) ? '1boy' :
      /女|\b(?:1girl|girl|female|woman)\b/i.test(gender) ? '1girl' : '';
    var traits = v.traits || {};
    var hasLook = !!(hasVisualProse(v) || v.nameTag || Object.keys(traits).some(function (k) {
      return k !== 'gender' && Array.isArray(traits[k]) && traits[k].length;
    }));
    var prompt = [!(/\b1(?:girl|boy)\b/i.test(built && built.prompt || '')) && tag, !hasLook && ch.appearance, built && built.prompt].filter(Boolean).join(', ');
    var framing = frame === 'avatar' ? 'head' : frame === 'bust' ? 'upper' : 'full';
    var cropped = framing === 'full' ? built : archiveCharacterCaption(Object.assign({},entry,{framing:framing}),matched,clothes);
    var view = frameArchiveTags(prompt,frame,v,built,cropped,picks);
    var p = picks || {};
    var artist = activeArtistPreset() || {};
    var gp = state.globalPrompts || {};
    var shotUc = archiveShotUc(frame,[p.look == null ? view.prompt : p.look, p.detail,p.expression,p.pose,p.action,p.gaze,p.background,p.camera,p.lighting,
      gp.prefix,gp.suffix,artist.positive,artist.positiveSuffix,gp.negative,artist.negative,cropped.uc]);
    return {outfits:choices, shotUc:shotUc, prompt:view.prompt, original:prompt, removed:view.removed, uc:cropped.uc || '', hasLook:hasLook};
  }
  function archiveProblem() {
    if (!state.enabled) return '生图已关闭。请在工具箱的「生图」中开启。';
    if (!db) return '本地图片库暂不可用。';
    var conn = activeConnection();
    if (!conn || !conn.baseUrl || !conn.apiKey) return '请先在「生图 → 概览」配置连接和密钥。';
    return '';
  }
  async function generateArchiveArt(opts,global,templateDraft) {
    if (!Object.hasOwn(archiveFrames,opts.frame)) throw new Error('不支持的配图类型。');
    var key = archiveKey(opts.chatId,opts.id,opts.frame,global);
    function readSubject() { return archiveSubject(opts.chatId,opts.id,opts.outfit,opts.frame,opts,global,templateDraft); }
    var subject = readSubject();
    if (!key || !subject) throw new Error('聊天或人物、服装已变更，请重新打开配图。');
    if (archiveProblem()) throw new Error(archiveProblem());
    var look = String(opts.look == null ? subject.prompt : opts.look).trim();
    if (!look) throw new Error('请先填写人物外貌。');
    var frame = archiveFrames[opts.frame];
    var selection = composeArtSelection(frame[2],opts);
    var request = buildPreviewRequest({
      width:frame[0],height:frame[1],chatId:global ? '' : opts.chatId,
      parsed:{
        scene:['solo',selection.composition,String(opts.detail || '').trim()].filter(Boolean).join(', '),
        background:selection.background,lighting:selection.lighting,
        negative:opts.shotUc == null ? subject.shotUc : String(opts.shotUc).trim(),
        characters:[{prompt:[look,selection.character].filter(Boolean).join(', '),uc:subject.uc}]
      }
    });
    return enqueuePreview(key,function () {
      if (!state.enabled || activeConnection() !== request.conn || !readSubject()) {
        throw new Error('聊天、角色或生图设置已变更，请重新生成。');
      }
      return request;
    });
  }

  var artApis = {};
  function archiveArt(scope) {
    var global = scope === 'global', kind = global ? 'global' : 'chat';
    if (artApis[kind]) return artApis[kind];
    var b = bridge();
    return artApis[kind] = {
      key:function (chatId,id,frame) { return archiveKey(chatId,id,frame,global); },
      subject:function (chatId,id,outfit,frame,picks) { return archiveSubject(chatId,id,outfit,frame,picks,global); },
      problem:archiveProblem,generate:function (opts) { return generateArchiveArt(opts,global); },
      favorites:db ? {
        albums:db.listGalleries,
        read:async function (imageId,thumb) {
          if (typeof db.getImagePayload === 'function') {
            var payload = await db.getImagePayload(imageId, { variant: thumb ? 'thumb' : 'full', fallbackFull: !!thumb });
            return payload && payload.blob || null;
          }
          var rec = await db.getImage(imageId);
          return rec && ((thumb && rec.thumbBlob) || rec.blob) || null;
        },
        use:async function (chatId,id,frame,imageId) {
          var key = archiveKey(chatId,id,frame,global);
          if (!key || !Object.hasOwn(archiveFrames,frame)) throw new Error('请选择配图类型。');
          var albums = await db.listGalleries();
          if (!albums.some(function (g) { return g.imageIds.includes(imageId); })) throw new Error('图片已移出收藏夹，请重新选择。');
          var rec = await db.getImage(imageId);
          if (!rec || !rec.blob) throw new Error('没有找到原图，请重新选择。');
          if (!archiveSubject(chatId,id,'current',frame,null,global)) throw new Error('聊天或人物已变更，请重新打开配图。');
          // 独立保存原始图像，不把原图的聊天、楼层或提示词带入人物配图。
          return saveLocalPreview(key,rec,{fromGallery:true});
        }
      } : null,
      presets:function () { return cleanArtPresets(state.artPresets); },savePreset:saveArtPreset,deletePreset:deleteArtPreset,
      combos:function () { return cleanArtCombos(state.artCombos); },saveCombo:saveArtCombo,deleteCombo:deleteArtCombo,
      getPreviewState:b.getPreviewState,subscribePreview:b.subscribePreview,cancelPreview:b.cancelPreview,
      selectPreviewReroll:b.selectPreviewReroll,deletePreviewReroll:b.deletePreviewReroll,
      uploadPreviewImage:b.uploadPreviewImage,db:db ? {download:saveImageDownload} : null};
  }

  // 兼容已有调用方，旧的角色预览默认选全身。
  function generateCharPreview(opts) {
    opts = opts || {};
    var id = String(opts.id || opts.char && opts.char.id || '').trim();
    if (!id) return Promise.reject(new Error('请先保存角色后再生成预览图'));
    var global = opts.scope !== 'chat';
    return generateArchiveArt(Object.assign({},opts,{
      chatId:global ? '' : opts.chatId || (contextFn() || {}).chatId,
      id:id,frame:opts.frame || 'full',outfit:opts.outfit || (opts.withOutfit === false ? 'plain' : 'current')
    }),global,global && opts.char);
  }

  function generateOutfitPreview(opts) {
    opts = opts || {};
    var outfit = opts.outfit;
    if (!outfit) { return Promise.reject(new Error('缺少衣服数据')); }
    var oid = String(opts.id || outfit.id || '').trim();
    if (!oid) { return Promise.reject(new Error('请先保存衣服后再生成预览图')); }
    var key = previewKey('outfit', oid, opts.scope || 'global');
    var modelChar = opts.modelChar || null;
    return enqueuePreview(key, function () {
      var maps = getMergedVisualMaps();
      var outfitMap = Object.assign({}, maps.outfits);
      outfitMap[oid] = Object.assign({}, outfit, { id: oid });
      var charMap = Object.assign({}, maps.chars);
      var parsedChars;
      var genderTag;
      if (modelChar && modelChar.id) {
        charMap[modelChar.id] = modelChar;
        genderTag = inferPreviewGenderTag(modelChar);
        parsedChars = [{
          ref: modelChar.id,
          outfit: oid,
          add: [],
          remove: [],
          prompt: 'standing straight, arms slightly out, showing outfit clearly, neutral expression, looking at viewer'
        }];
      } else {
        genderTag = inferOutfitGenderTag(outfit);
        var modelId = '__preview_model__';
        charMap[modelId] = {
          id: modelId, kind: 'oc', name: '标准模特',
          traits: {
            gender: [genderTag === '1boy' ? 'male' : 'female'],
            body: ['average build', 'slender'],
            hairColor: ['brown hair'],
            hairStyle: [genderTag === '1boy' ? 'short hair' : 'medium hair'],
            eyes: ['brown eyes']
          },
          activeOutfitId: oid, defaultUc: []
        };
        parsedChars = [{
          ref: modelId,
          outfit: oid,
          add: [],
          remove: [],
          prompt: 'standing straight, facing viewer, showing outfit clearly, neutral expression'
        }];
      }
      return buildPreviewRequest({
        width:832,height:1216,chars:charMap,outfits:outfitMap,
        parsed: {
          scene: genderTag + ', solo, 1.3::full body::, standing, simple background, white background, soft studio lighting, looking at viewer, outfit showcase',
          negative: 'multiple girls, multiple boys, crowd, complex background, cropped, cut off, dark background',
          characters: parsedChars
        },
      });
    });
  }

  async function uploadPreviewImage(slotKey, fileOrBlob) {
    if (!db) { throw new Error('图片数据库未就绪'); }
    if (!slotKey || !fileOrBlob) { throw new Error('参数不完整'); }
    var buf = await fileOrBlob.arrayBuffer();
    var bytes = new Uint8Array(buf);
    var mime = (fileOrBlob.type && /^image\//.test(fileOrBlob.type)) ? fileOrBlob.type : 'image/png';
    var packed = await maybeConvertToWebp(bytes, mime);
    return saveLocalPreview(slotKey,packed,{uploaded:true,name:fileOrBlob.name || '本地封面'});
  }

  async function saveLocalPreview(slotKey,packed,snapshot) {
    if (disposed) {
      var abErrUp = new Error('已取消');
      abErrUp.name = 'AbortError';
      throw abErrUp;
    }
    var saved = await db.saveGeneratedImage({
      slotKey: slotKey,
      blob: packed.blob,
      thumbBlob: packed.thumbBlob,
      mime: packed.mime,
      width: packed.width || 0,
      height: packed.height || 0,
      chatId: '',
      mesIndex: -1,
      swipeId: 0,
      source: 'preview',
      promptSnapshot: snapshot
    });
    slotMetaCache[slotKey] = saved.slot;
    await ensureImageUrl(saved.image.id);
    notifySlot(slotKey);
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
          title: b.title || '',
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
            scene: it.scene || '',
            background: it.background || '',
            lighting: it.lighting || '',
            composition: it.composition || '',
            negative: it.negative || '',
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
    if (disposed || !db || !state.enabled || !state.autoGenerateLatest) return;
    var ctx = contextFn();
    if (!ctx || !ctx.chat || mesId !== ctx.chat.length - 1) return;
    var message = ctx.chat[mesId], chatId = ctx.chatId, swipe = message && message.swipe_id;
    var all = (slots.wrapperBlocks || []).concat(slots.postprocItems || []);
    // 热切换时新服务的内存缓存为空。必须先确认图片库里也没有历史，避免重复付费生图。
    return Promise.all(all.map(async function (slot) {
      var key = slot.slotKey, epoch = slotEpoch[key] || 0;
      if (autoTriggered.has(key)) return;
      autoTriggered.add(key);
      var cached = slotMetaCache[key];
      if (cached && (cached.activeImageId || cached.history?.length)) return;
      var saved;
      try { saved = await db.getSlot(key); }
      catch (e) { return; } // 无法读取时保持原样，仍可以手动生成。
      if (disposed || !state.enabled || !state.autoGenerateLatest || (slotEpoch[key] || 0) !== epoch) return;
      if (saved && (saved.activeImageId || saved.history?.length)) return;
      var now = contextFn();
      if (!now || now.chatId !== chatId || !now.chat || mesId !== now.chat.length - 1 ||
          now.chat[mesId] !== message || message?.swipe_id !== swipe) return;
      if (slotStatus[key] || slotMetaCache[key]?.history?.length) return;
      return generate(slot);
    }));
  }

  function configure(patch) {
    if (!patch || typeof patch !== 'object') { return; }
    var prevSig = state.enabled + '|' + state.wrapperEnabled + '|' + state.openDelim + '|' + state.closeDelim;
    var keys = ['enabled', 'wrapperEnabled', 'openDelim', 'closeDelim', 'autoGenerateLatest', 'webpStorage', 'vibesEnabled', 'followPresetVibes', 'useWardrobe', 'solveCustomSource', 'concurrencyEnabled', 'maxConcurrency', 'minIntervalMs', 'presetWidth', 'presetHeight', 'allowModelSize', 'lockOpus1Mp', 'activeConnectionId', 'activeArtistPresetId'];
    for (var i = 0; i < keys.length; i++) {
      if (Object.prototype.hasOwnProperty.call(patch, keys[i])) { state[keys[i]] = patch[keys[i]]; }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'activeArtistPresetId')) {
      state.artistPresetExplicitNone = !patch.activeArtistPresetId;
    }
    if (patch.previewConfig && typeof patch.previewConfig === 'object') {
      state.previewConfig = Object.assign({}, state.previewConfig, patch.previewConfig);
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
    if (Object.prototype.hasOwnProperty.call(patch, 'allowModelSize')) {
      var ppSync = getPostProc();
      if (ppSync && typeof ppSync.syncAllowModelSize === 'function') { ppSync.syncAllowModelSize(!!state.allowModelSize); }
    }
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
    if (norm.builtin || String(norm.id).indexOf('builtin-artist-') === 0) {
      if (p && p.userEdited === false) { norm.userEdited = false; }
      else if (idx >= 0) {
        var prev = Object.assign({}, state.artistPresets[idx], { userEdited: false });
        var nextC = Object.assign({}, norm, { userEdited: false });
        try { norm.userEdited = !!state.artistPresets[idx].userEdited || JSON.stringify(prev) !== JSON.stringify(nextC); } catch (e) { norm.userEdited = true; }
      } else { norm.userEdited = true; }
    }
    if (idx >= 0) { state.artistPresets[idx] = norm; } else { state.artistPresets.push(norm); }
    state.dismissedBuiltins = state.dismissedBuiltins.filter(function (x) { return x !== norm.id; });
    if (!state.activeArtistPresetId && !state.artistPresetExplicitNone) { state.activeArtistPresetId = norm.id; }
    save(); notifyGlobal();
    return norm;
  }
  function deleteArtistPreset(id) {
    var target = state.artistPresets.find(function (x) { return x && x.id === id; });
    state.artistPresets = state.artistPresets.filter(function (x) { return x.id !== id; });
    if ((target && target.builtin) || String(id).indexOf('builtin-artist-') === 0) {
      if (state.dismissedBuiltins.indexOf(id) < 0) { state.dismissedBuiltins.push(id); }
    }
    if (state.activeArtistPresetId === id) {
      state.activeArtistPresetId = state.artistPresets[0] ? state.artistPresets[0].id : '';
      state.artistPresetExplicitNone = !state.activeArtistPresetId;
    }
    cleanupPreviewSlot(previewKey('artist', id));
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

  function sameContentExceptFolder(a, b) {
    var ca = Object.assign({}, a || {}, { folder: '', userEdited: false });
    var cb = Object.assign({}, b || {}, { folder: '', userEdited: false });
    try { return JSON.stringify(ca) === JSON.stringify(cb); } catch (e) { return false; }
  }
  function upsertCharTemplate(tpl) {
    if (!tpl) { return null; }
    var id = String(tpl.id || imUid('tpl')).trim();
    var rec = typeof normalizeVisualChar === 'function'
      ? normalizeVisualChar(Object.assign({}, tpl, { id: id }), id)
      : Object.assign({ id: id, name: '新角色', aliases: [], nameTag: '', traits: {}, prose: [], activeOutfitId: '', outfitOverride: { add: [], remove: [] }, defaultUc: [] }, tpl, { id: id });
    if (!rec) { return null; }
    var idx = state.charTemplates.findIndex(function (x) { return x.id === id; });
    if (rec.builtin || id.indexOf('builtin-') === 0) {
      if (tpl.userEdited === false) { rec.userEdited = false; }
      else if (idx >= 0) { rec.userEdited = !!state.charTemplates[idx].userEdited || !sameContentExceptFolder(state.charTemplates[idx], rec); }
      else { rec.userEdited = true; }
    }
    if (idx >= 0) { state.charTemplates[idx] = rec; } else { state.charTemplates.push(rec); }
    if (rec.folder && state.charFolders.indexOf(rec.folder) < 0) { state.charFolders.push(rec.folder); }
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
    Object.keys(archiveFrames).forEach(function (frame) {
      var key = archiveKey('',id,frame,true);
      cancelSlot(key);
      cleanupPreviewSlot(key);
    });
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
    if (rec.builtin || id.indexOf('builtin-') === 0) {
      if (outfit.userEdited === false) { rec.userEdited = false; }
      else if (idx >= 0) { rec.userEdited = !!state.outfitTemplates[idx].userEdited || !sameContentExceptFolder(state.outfitTemplates[idx], rec); }
      else { rec.userEdited = true; }
    }
    if (idx >= 0) { state.outfitTemplates[idx] = rec; } else { state.outfitTemplates.push(rec); }
    if (rec.folder && state.outfitFolders.indexOf(rec.folder) < 0) { state.outfitFolders.push(rec.folder); }
    state.dismissedBuiltins = state.dismissedBuiltins.filter(function (x) { return x !== id; });
    save(); notifyGlobal();
    return rec;
  }
  function deleteOutfitTemplate(id) {
    var targetId = String(id || '').trim();
    if (!targetId) { return; }
    var target = state.outfitTemplates.find(function (x) { return x && x.id === targetId; });
    state.outfitTemplates = state.outfitTemplates.filter(function (x) { return x && x.id !== targetId; });
    for (var i = 0; i < state.charTemplates.length; i++) {
      if (state.charTemplates[i] && String(state.charTemplates[i].activeOutfitId || '').trim() === targetId) {
        state.charTemplates[i] = Object.assign({}, state.charTemplates[i], { activeOutfitId: '' });
      }
    }
    if ((target && target.builtin) || targetId.indexOf('builtin-') === 0) {
      if (state.dismissedBuiltins.indexOf(targetId) < 0) { state.dismissedBuiltins.push(targetId); }
    }
    cleanupPreviewSlot(previewKey('outfit', targetId, 'global'));
    save(); notifyGlobal();
  }
  function restoreBuiltinTemplates() {
    state.dismissedBuiltins = [];
    for (var ai = 0; ai < state.artistPresets.length; ai++) {
      if (state.artistPresets[ai] && (state.artistPresets[ai].builtin || String(state.artistPresets[ai].id || '').indexOf('builtin-artist-') === 0)) {
        state.artistPresets[ai].userEdited = false;
      }
    }
    state.artistPresetExplicitNone = false;
    for (var i = 0; i < state.charTemplates.length; i++) {
      if (state.charTemplates[i] && (state.charTemplates[i].builtin || String(state.charTemplates[i].id || '').indexOf('builtin-') === 0)) {
        state.charTemplates[i].userEdited = false;
      }
    }
    for (var j = 0; j < state.outfitTemplates.length; j++) {
      if (state.outfitTemplates[j] && (state.outfitTemplates[j].builtin || String(state.outfitTemplates[j].id || '').indexOf('builtin-') === 0)) {
        state.outfitTemplates[j].userEdited = false;
      }
    }
    seedBuiltins(state);
    save(); notifyGlobal();
    return { chars: state.charTemplates.length, outfits: state.outfitTemplates.length };
  }
  function manageFolder(scope, kind, action, name, nextName) {
    var k = kind === 'outfits' ? 'outfits' : 'characters';
    var target = String(name === undefined || name === null ? '' : name).trim();
    var dest = String(nextName === undefined || nextName === null ? '' : nextName).trim();
    if (scope === 'chat') {
      if (!solve) { return Promise.reject(new Error('SOLVE 未挂载')); }
      var fn = action === 'create' ? solve.createVisualFolder
        : action === 'rename' ? solve.renameVisualFolder
        : action === 'delete' ? solve.deleteVisualFolder
        : null;
      if (typeof fn !== 'function') { return Promise.reject(new Error('当前 SOLVE 桥不支持文件夹操作')); }
      var p = action === 'rename' ? fn(k, target, dest) : fn(k, target);
      return Promise.resolve(p).then(function (res) { notifyGlobal(); return res; });
    }
    var listKey = k === 'outfits' ? 'outfitFolders' : 'charFolders';
    var itemsKey = k === 'outfits' ? 'outfitTemplates' : 'charTemplates';
    var folders = normFolderList(state[listKey]);
    var items = state[itemsKey];
    if (action === 'create') {
      if (target && folders.indexOf(target) < 0) { folders.push(target); }
    } else if (action === 'rename') {
      if (!target || !dest || target === dest) { return folders; }
      folders = normFolderList(folders.map(function (f) { return f === target ? dest : f; }).concat([dest]));
      for (var i = 0; i < items.length; i++) {
        if (items[i] && String(items[i].folder || '').trim() === target) {
          items[i] = Object.assign({}, items[i], { folder: dest });
        }
      }
    } else if (action === 'delete') {
      if (!target) { return folders; }
      folders = folders.filter(function (f) { return f !== target; });
      for (var j = 0; j < items.length; j++) {
        if (items[j] && String(items[j].folder || '').trim() === target) {
          items[j] = Object.assign({}, items[j], { folder: '' });
        }
      }
    }
    state[listKey] = folders;
    save(); notifyGlobal();
    return folders;
  }
  function sanitizeImportId(raw) {
    return String(raw === undefined || raw === null ? '' : raw).trim().replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
  }
  function parseCharactersImportSvc(txt) {
    if (typeof parseCharactersImport === 'function') { return parseCharactersImport(txt); }
    throw new Error('当前运行环境缺少角色导入解析器');
  }
  function exportCharactersDataSvc(items) {
    if (typeof exportCharactersData === 'function') { return exportCharactersData(items); }
    return { format: 'kami-characters-v1', exportedAt: new Date().toISOString(), characters: Array.isArray(items) ? items : [] };
  }
  function parseOutfitsImportSvc(txt) {
    if (typeof parseOutfitsImport === 'function') { return parseOutfitsImport(txt); }
    throw new Error('当前运行环境缺少衣服导入解析器');
  }
  function exportOutfitsDataSvc(items) {
    if (typeof exportOutfitsData === 'function') { return exportOutfitsData(items); }
    return { format: 'kami-outfits-v1', exportedAt: new Date().toISOString(), outfits: Array.isArray(items) ? items : [] };
  }
  var IMPORT_CHAR_NARR_KEYS = ['role', 'tier', 'availability', 'faction', 'gender', 'age', 'appearance', 'background', 'publicPersona', 'attire', 'condition', 'mood', 'action', 'motivation', 'plan'];
  async function importCharacters(items, scope) {
    var targetScope = scope === 'chat' ? 'chat' : 'tpl';
    var list = Array.isArray(items) ? items : [];
    var added = 0;
    if (targetScope === 'tpl') {
      var usedTplIds = new Set();
      for (var ei = 0; ei < state.charTemplates.length; ei++) {
        if (state.charTemplates[ei] && state.charTemplates[ei].id) { usedTplIds.add(String(state.charTemplates[ei].id).trim()); }
      }
      for (var i = 0; i < list.length; i++) {
        var raw = list[i];
        if (!raw || typeof raw !== 'object') { continue; }
        var candId = sanitizeImportId(raw.id);
        var id = (candId && candId.indexOf('builtin-') !== 0 && !usedTplIds.has(candId)) ? candId : imUid('tpl');
        while (usedTplIds.has(id)) { id = imUid('tpl'); }
        usedTplIds.add(id);
        var rec = typeof normalizeVisualChar === 'function'
          ? normalizeVisualChar(Object.assign({}, raw, { id: id, builtin: false, userEdited: false }), id)
          : Object.assign({ id: id, name: '新角色', aliases: [], nameTag: '', traits: {}, prose: [], activeOutfitId: '', outfitOverride: { add: [], remove: [] }, defaultUc: [] }, raw, { id: id, builtin: false, userEdited: false });
        if (!rec) { continue; }
        state.charTemplates.push(rec);
        if (rec.folder && state.charFolders.indexOf(rec.folder) < 0) { state.charFolders.push(rec.folder); }
        added++;
      }
      save(); notifyGlobal();
      return added;
    }
    if (!solve || !solve.ready()) { throw new Error('当前聊天 SOLVE 变量尚未就绪，无法导入到当前聊天'); }
    var existingChars = solve.getAllCharacters() || [];
    var usedChatIds = new Set();
    for (var ci = 0; ci < existingChars.length; ci++) {
      if (existingChars[ci] && existingChars[ci].id) { usedChatIds.add(String(existingChars[ci].id).trim()); }
    }
    var curFolders = (typeof solve.getVisualFolders === 'function' ? (solve.getVisualFolders() || {}).characters : []) || [];
    var knownFolders = new Set(Array.isArray(curFolders) ? curFolders.map(function (f) { return String(f || '').trim(); }).filter(Boolean) : []);
    for (var j = 0; j < list.length; j++) {
      var craw = list[j];
      if (!craw || typeof craw !== 'object') { continue; }
      var ccand = sanitizeImportId(craw.id);
      var cid = (ccand && ccand.indexOf('builtin-') !== 0 && !usedChatIds.has(ccand)) ? ccand : imUid('ch');
      while (usedChatIds.has(cid)) { cid = imUid('ch'); }
      usedChatIds.add(cid);
      var crec = typeof normalizeVisualChar === 'function'
        ? normalizeVisualChar(Object.assign({}, craw, { id: cid, builtin: false, userEdited: false }), cid)
        : Object.assign({ id: cid, name: '新角色', aliases: [], nameTag: '', traits: {}, prose: [], activeOutfitId: '', outfitOverride: { add: [], remove: [] }, defaultUc: [] }, craw, { id: cid, builtin: false, userEdited: false });
      if (!crec) { continue; }
      var narr = { name: crec.name || cid };
      for (var ni = 0; ni < IMPORT_CHAR_NARR_KEYS.length; ni++) {
        var nk = IMPORT_CHAR_NARR_KEYS[ni];
        if (typeof crec[nk] === 'string') { narr[nk] = crec[nk]; }
      }
      if (!narr.tier) { narr.tier = '次要配角'; }
      if (crec.narrativeExtra && typeof crec.narrativeExtra === 'object') {
        var ek = Object.keys(crec.narrativeExtra);
        for (var ex = 0; ex < ek.length; ex++) {
          if (!Object.prototype.hasOwnProperty.call(narr, ek[ex])) {
            narr[ek[ex]] = crec.narrativeExtra[ek[ex]];
          }
        }
      }
      var vis = Object.assign({}, crec, { id: cid, builtin: false });
      delete vis.narrativeExtra;
      delete vis.userEdited;
      if (crec.folder && !knownFolders.has(crec.folder) && typeof solve.createVisualFolder === 'function') {
        await solve.createVisualFolder('characters', crec.folder);
        knownFolders.add(crec.folder);
      }
      await solve.upsertCharacter(cid, narr, vis);
      added++;
    }
    notifyGlobal();
    return added;
  }
  async function importOutfits(items, scope) {
    var targetScope = scope === 'chat' ? 'chat' : 'tpl';
    var list = Array.isArray(items) ? items : [];
    var added = 0;
    if (targetScope === 'tpl') {
      var usedTplIds = new Set();
      for (var ei = 0; ei < state.outfitTemplates.length; ei++) {
        if (state.outfitTemplates[ei] && state.outfitTemplates[ei].id) { usedTplIds.add(String(state.outfitTemplates[ei].id).trim()); }
      }
      for (var i = 0; i < list.length; i++) {
        var raw = list[i];
        if (!raw || typeof raw !== 'object') { continue; }
        var candId = sanitizeImportId(raw.id);
        var id = (candId && candId.indexOf('builtin-') !== 0 && !usedTplIds.has(candId)) ? candId : imUid('outfit');
        while (usedTplIds.has(id)) { id = imUid('outfit'); }
        usedTplIds.add(id);
        var rec = typeof normalizeOutfitRecord === 'function'
          ? normalizeOutfitRecord(Object.assign({}, raw, { id: id, builtin: false, userEdited: false }), id)
          : Object.assign({ id: id, name: '新衣服', parts: {}, uc: [] }, raw, { id: id, builtin: false, userEdited: false });
        if (!rec) { continue; }
        state.outfitTemplates.push(rec);
        if (rec.folder && state.outfitFolders.indexOf(rec.folder) < 0) { state.outfitFolders.push(rec.folder); }
        added++;
      }
      save(); notifyGlobal();
      return added;
    }
    if (!solve || !solve.ready() || typeof solve.upsertOutfit !== 'function') { throw new Error('当前聊天 SOLVE 变量尚未就绪，无法导入到当前聊天'); }
    var existingOutfits = (typeof solve.getVisualOutfits === 'function' ? solve.getVisualOutfits() : {}) || {};
    var usedChatIds = new Set(Object.keys(existingOutfits));
    var curFolders = (typeof solve.getVisualFolders === 'function' ? (solve.getVisualFolders() || {}).outfits : []) || [];
    var knownFolders = new Set(Array.isArray(curFolders) ? curFolders.map(function (f) { return String(f || '').trim(); }).filter(Boolean) : []);
    for (var j = 0; j < list.length; j++) {
      var oraw = list[j];
      if (!oraw || typeof oraw !== 'object') { continue; }
      var ocand = sanitizeImportId(oraw.id);
      var oid = (ocand && ocand.indexOf('builtin-') !== 0 && !usedChatIds.has(ocand)) ? ocand : imUid('outfit');
      while (usedChatIds.has(oid)) { oid = imUid('outfit'); }
      usedChatIds.add(oid);
      var orec = typeof normalizeOutfitRecord === 'function'
        ? normalizeOutfitRecord(Object.assign({}, oraw, { id: oid, builtin: false, userEdited: false }), oid)
        : Object.assign({ id: oid, name: '新衣服', parts: {}, uc: [] }, oraw, { id: oid, builtin: false, userEdited: false });
      if (!orec) { continue; }
      delete orec.userEdited;
      if (orec.folder && !knownFolders.has(orec.folder) && typeof solve.createVisualFolder === 'function') {
        await solve.createVisualFolder('outfits', orec.folder);
        knownFolders.add(orec.folder);
      }
      await solve.upsertOutfit(oid, orec);
      added++;
    }
    notifyGlobal();
    return added;
  }
  function importTspCharacters(jsonText) {
    if (typeof parseCharactersImport === 'function') {
      var parsedList = parseCharactersImport(jsonText);
      for (var pi = 0; pi < parsedList.length; pi++) {
        upsertCharTemplate(Object.assign({}, parsedList[pi], { id: imUid('tsp'), builtin: false, userEdited: false }));
      }
      return parsedList.length;
    }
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

  function hasVisualProse(v) {
    var list = Array.isArray(v.prose) ? v.prose : [v.prose];
    return list.some(function (p) {
      return p && p.enabled !== false && !!String(typeof p === 'string' ? p : p.text || '').trim();
    });
  }

  function hasVisualPayload(v) {
    if (!v || typeof v !== 'object') { return false; }
    if (hasVisualProse(v) || String(v.nameTag || '').trim() || String(v.base || '').trim()) { return true; }
    if (v.traits && typeof v.traits === 'object') {
      var tk = Object.keys(v.traits);
      for (var i = 0; i < tk.length; i++) {
        var tv = v.traits[tk[i]];
        if (Array.isArray(tv) ? tv.some(function (x) { return !!String(x || '').trim(); }) : !!String(tv || '').trim()) {
          return true;
        }
      }
    }
    return false;
  }

  function getVisualIndex() {
    var chars = [], seenC = Object.create(null);
    if (solve && solve.ready()) {
      var list = solve.getAllCharacters() || [];
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (!e || !e.id) { continue; }
        var v = e.visual || {}, n = e.narrative || {};
        if (!hasVisualPayload(v)) { continue; }
        seenC[e.id] = 1;
        chars.push({
          id: e.id,
          name: String(n.name || v.name || e.id),
          aliases: Array.isArray(v.aliases) ? v.aliases : [],
          kind: v.kind === 'fandom' ? 'fandom' : 'oc',
          nameTag: String(v.nameTag || '').trim(),
          copyright: String(v.copyright || '').trim(),
          useDefaultOutfit: !!v.useDefaultOutfit,
          activeOutfitId: String(v.activeOutfitId || ''),
          scope: 'chat'
        });
      }
    }
    for (var j = 0; j < state.charTemplates.length; j++) {
      var ct = state.charTemplates[j];
      if (!ct || !ct.id || seenC[ct.id] || !hasVisualPayload(ct)) { continue; }
      seenC[ct.id] = 1;
      chars.push({
        id: ct.id,
        name: String(ct.name || ct.id),
        aliases: Array.isArray(ct.aliases) ? ct.aliases : [],
        kind: ct.kind === 'fandom' ? 'fandom' : 'oc',
        nameTag: String(ct.nameTag || '').trim(),
        copyright: String(ct.copyright || '').trim(),
        useDefaultOutfit: !!ct.useDefaultOutfit,
        activeOutfitId: String(ct.activeOutfitId || ''),
        scope: 'global'
      });
    }
    var outfits = [], seenO = Object.create(null);
    if (solve && solve.ready() && typeof solve.getVisualOutfits === 'function') {
      var svo = solve.getVisualOutfits() || {};
      var keys = Object.keys(svo);
      for (var ok = 0; ok < keys.length; ok++) {
        var co = svo[keys[ok]];
        if (!co) { continue; }
        var oid = String(co.id || keys[ok]);
        seenO[oid] = 1;
        outfits.push({ id: oid, name: String(co.name || oid), scope: 'chat' });
      }
    }
    for (var oj = 0; oj < state.outfitTemplates.length; oj++) {
      var ot = state.outfitTemplates[oj];
      if (!ot || !ot.id || seenO[ot.id]) { continue; }
      seenO[ot.id] = 1;
      outfits.push({ id: String(ot.id), name: String(ot.name || ot.id), scope: 'global' });
    }
    return { chars: chars, outfits: outfits };
  }

  function getVisualIndexBlock() {
    if (state.useWardrobe === false) { return ''; }
    if (typeof formatVisualIndexBlock !== 'function') { return ''; }
    return formatVisualIndexBlock(getVisualIndex());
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
      getVisualIndex: getVisualIndex,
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
          activeUrl: cachedFullUrl(meta.activeImageId),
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
          if (res.deletedImage) { revokeImageUrls(imageId); }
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
      compileSlot: function (slotCtx, draftOverride) {
        var b = resolveSlotBuild(slotCtx, Object.assign({}, draftOverride || {}, { editMode: 'structured', rawPrompt: null }));
        return {
          model: b.model, family: b.family, width: b.dims.width, height: b.dims.height,
          baseCaption: b.composed.baseCaption, negativeCaption: b.composed.negativeCaption,
          charCaptions: (b.composed.charCaptions || []).map(function (c) {
            return { prompt: c.prompt || '', uc: c.uc || '', center: c.center ? { x: c.center.x, y: c.center.y } : { x: 0.5, y: 0.5 } };
          })
        };
      },
      listCharacters: function () {
        var out = [], seen = Object.create(null);
        if (solve && solve.ready()) {
          var list = solve.getAllCharacters() || [];
          for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (!e || !e.id) { continue; }
            seen[e.id] = 1;
            var v = e.visual || {}, n = e.narrative || {};
            out.push({ id: e.id, name: String(n.name || v.name || e.id), scope: 'chat', kind: v.kind === 'fandom' ? 'fandom' : 'oc', activeOutfitId: String(v.activeOutfitId || '') });
          }
        }
        for (var j = 0; j < state.charTemplates.length; j++) {
          var ct = state.charTemplates[j];
          if (!ct || !ct.id || seen[ct.id]) { continue; }
          seen[ct.id] = 1;
          out.push({ id: ct.id, name: String(ct.name || ct.id), scope: 'global', kind: ct.kind === 'fandom' ? 'fandom' : 'oc', activeOutfitId: String(ct.activeOutfitId || '') });
        }
        return out;
      },
      listOutfits: function () {
        var out = [], seen = Object.create(null);
        if (solve && solve.ready() && typeof solve.getVisualOutfits === 'function') {
          var svo = solve.getVisualOutfits() || {};
          var keys = Object.keys(svo);
          for (var i = 0; i < keys.length; i++) {
            var co = svo[keys[i]];
            if (!co) { continue; }
            var cid = String(co.id || keys[i]);
            seen[cid] = 1;
            out.push({ id: cid, name: String(co.name || cid), scope: 'chat' });
          }
        }
        for (var j = 0; j < state.outfitTemplates.length; j++) {
          var ot = state.outfitTemplates[j];
          if (!ot || !ot.id || seen[ot.id]) { continue; }
          seen[ot.id] = 1;
          out.push({ id: String(ot.id), name: String(ot.name || ot.id), scope: 'global' });
        }
        return out;
      },
      getImageMeta: function (imageId) { return db ? (typeof db.getImageMeta === 'function' ? db.getImageMeta(imageId) : db.getImage(imageId)) : Promise.resolve(null); },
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

  var solveViewCache = null, offSolveViews = null;
  if (solve && typeof solve.subscribe === 'function') {
    try {
      offSolveViews = solve.subscribe(function () {
        solveViewCache = null;
        // 同步作废工具箱按子页保存的快照，避免切换聊天后显示旧角色。
        if (!disposed) { onChanged(); }
      });
    } catch (e) { }
  }
  var OFFLINE_SOLVE_STATUS = { phase: 'offline', ready: false, mode: 'none', version: '', error: '', characterCount: 0 };

  /* 角色 / 衣柜列表按需读取：同一份 SOLVE 数据只构造一次，SOLVE 通知变化时失效。 */
  function readSolveViews(needOutfits) {
    if (!solveViewCache) { solveViewCache = { status: null, chars: null, outfits: null, folders: null }; }
    if (!solveViewCache.status) { solveViewCache.status = solve ? solve.status() : OFFLINE_SOLVE_STATUS; }
    var ready = false;
    try { ready = !!(solve && solve.ready()); } catch (e) { ready = false; }
    if (!solveViewCache.chars) {
      solveViewCache.chars = (ready && typeof solve.getAllCharacters === 'function') ? (solve.getAllCharacters() || []) : [];
    }
    if (needOutfits === false) { return solveViewCache; }
    if (!solveViewCache.outfits) {
      solveViewCache.outfits = (ready && typeof solve.getVisualOutfits === 'function') ? (solve.getVisualOutfits() || {}) : {};
    }
    if (!solveViewCache.folders) {
      solveViewCache.folders = (ready && typeof solve.getVisualFolders === 'function') ? (solve.getVisualFolders() || { characters: [], outfits: [] }) : { characters: [], outfits: [] };
    }
    return solveViewCache;
  }

  /* 按当前子页按需生成快照：
   * - 概览只读连接、开关与队列；画师只读画师串与采样；角色 / 衣柜只读 SOLVE 与模板；画廊只取筛选角色名。
   * - 不传 section 时与旧行为一致，返回完整状态。 */
  function getBridgeState(section) {
    section = section || 'all';
    var all = section === 'all';
    var needOverview = all || section === 'overview';
    var needArtist = all || section === 'artist';
    var needSolve = all || section === 'characters' || section === 'wardrobe' || section === 'gallery';
    var needTemplates = all || section === 'characters' || section === 'wardrobe';
    var pp = needOverview ? getPostProc() : null;
    var conn = activeConnection();
    var ap = activeArtistPreset();
    var sv = needSolve ? readSolveViews(section !== 'gallery') : null;
    var templateList = needTemplates ? state.charTemplates.slice() : [];
    var outfitList = needTemplates ? state.outfitTemplates.slice() : [];
    return {
      enabled: state.enabled, wrapperEnabled: state.wrapperEnabled, openDelim: state.openDelim, closeDelim: state.closeDelim,
      autoGenerateLatest: state.autoGenerateLatest, webpStorage: state.webpStorage,
      vibesEnabled: state.vibesEnabled, followPresetVibes: state.followPresetVibes, useWardrobe: state.useWardrobe,
      solveCustomSource: state.solveCustomSource,
      concurrencyEnabled: state.concurrencyEnabled, maxConcurrency: state.maxConcurrency, minIntervalMs: state.minIntervalMs,
      presetWidth: state.presetWidth, presetHeight: state.presetHeight, allowModelSize: state.allowModelSize, lockOpus1Mp: state.lockOpus1Mp,
      globalSampling: needArtist ? Object.assign({}, state.globalSampling) : state.globalSampling,
      globalPrompts: needArtist ? Object.assign({}, state.globalPrompts) : state.globalPrompts,
      activeConnectionId: state.activeConnectionId,
      connections: needOverview ? state.connections.map(function (c) { return Object.assign({}, c); }) : [],
      fetchedModels: needOverview ? Object.assign({}, fetchedModels) : {},
      fetchingModelsConn: needOverview ? fetchingModelsConn : '',
      activeArtistPresetId: state.activeArtistPresetId,
      artistPresets: needArtist ? state.artistPresets.map(function (p) { return Object.assign({}, p, { vibes: (p.vibes || []).slice(), params: Object.assign({}, p.params || {}) }); }) : [],
      previewConfig: needArtist ? Object.assign({}, state.previewConfig) : state.previewConfig,
      previewTemplates: needArtist ? ((typeof PREVIEW_ARTIST_TEMPLATES !== 'undefined' && Array.isArray(PREVIEW_ARTIST_TEMPLATES)) ? PREVIEW_ARTIST_TEMPLATES.slice() : []) : [],
      charTemplates: templateList,
      outfitTemplates: outfitList,
      charFolders: (all || section === 'characters') ? state.charFolders.slice() : [],
      outfitFolders: (all || section === 'wardrobe') ? state.outfitFolders.slice() : [],
      dismissedBuiltins: (all || section === 'artist' || section === 'characters' || section === 'wardrobe') ? state.dismissedBuiltins.slice() : [],
      queue: { active: activeCount, pending: queue.length, limit: queueLimit() },
      linkedPostProc: pp ? pp.isIllustrationLinked() : false,
      solve: sv ? sv.status : OFFLINE_SOLVE_STATUS,
      solveCharacters: sv ? sv.chars : [],
      solveOutfits: (sv && section !== 'gallery') ? sv.outfits : {},
      solveFolders: (sv && section !== 'gallery') ? sv.folders : { characters: [], outfits: [] },
      summary: {
        connName: conn ? conn.name : '未配置',
        model: conn ? conn.model : '',
        family: conn ? inferNaiModelFamily(conn.model) : 'v4.5',
        artistName: ap ? ap.name : '未选择'
      }
    };
  }

  var bridgeCache = null;
  function bridge() {
    if (bridgeCache) { return bridgeCache; }
    bridgeCache = {
      get: getBridgeState,
      configure: configure,
      setLinkedPostProc: function (on) { var p = getPostProc(); if (!p) { return { ok: false, msg: '二次处理未就绪' }; } p.setIllustrationLink(!!on); notifyGlobal(); return { ok: true }; },
      isPresetText2ImgOn: function () { return presetSync ? !!presetSync.isText2ImgEnabled() : false; },
      disablePresetText2Img: function () { return presetSync ? presetSync.disableText2Img() : { ok: false, msg: '预设设置未就绪' }; },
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
      parseCharactersImport: parseCharactersImportSvc,
      importCharacters: importCharacters,
      exportCharactersData: exportCharactersDataSvc,
      parseOutfitsImport: parseOutfitsImportSvc,
      importOutfits: importOutfits,
      exportOutfitsData: exportOutfitsDataSvc,
      solveConnect: function () { return solve ? solve.connect() : Promise.resolve(false); },
      solveUpsertChar: function (id, narr, vis) { return solve ? solve.upsertCharacter(id, narr, vis).then(function (r) { notifyGlobal(); return r; }) : Promise.reject(new Error('SOLVE 未挂载')); },
      solveRemoveChar: function (id) {
        var chatId = (contextFn() || {}).chatId;
        var keys = Object.keys(archiveFrames).concat('expression').map(function (frame) { return archiveKey(chatId,id,frame); });
        return solve ? solve.removeCharacter(id).then(function () {
          keys.forEach(function (key) { if (key) { cancelSlot(key); cleanupPreviewSlot(key); } });
          notifyGlobal();
        }) : Promise.resolve();
      },
      solveUpsertOutfit: function (id, outfit) { return solve && typeof solve.upsertOutfit === 'function' ? solve.upsertOutfit(id, outfit).then(function (r) { notifyGlobal(); return r; }) : Promise.reject(new Error('SOLVE 未挂载')); },
      solveRemoveOutfit: function (id) { return solve && typeof solve.removeOutfit === 'function' ? solve.removeOutfit(id).then(function () { cleanupPreviewSlot(previewKey('outfit', id, 'chat')); notifyGlobal(); }) : Promise.resolve(); },
      artFor: archiveArt,
      previewKey: previewKey,
      getPreviewState: function (slotKey) {
        var meta = slotMetaCache[slotKey] || { history: [], activeImageId: '' };
        var st = slotStatus[slotKey] || { status: 'idle', error: '' };
        var qpos = queuePosOf(slotKey);
        return {
          status: qpos > 0 ? 'queued' : st.status,
          queuePos: qpos,
          error: st.error || '',
          history: Array.isArray(meta.history) ? meta.history.slice() : [],
          activeImageId: meta.activeImageId || '',
          activeUrl: cachedFullUrl(meta.activeImageId)
        };
      },
      loadPreviewSlot: refreshSlotCache,
      subscribePreview: function (slotKey, fn) {
        if (!slotKey) { return function () { }; }
        if (!slotSubs[slotKey]) { slotSubs[slotKey] = []; }
        slotSubs[slotKey].push(fn);
        refreshSlotCache(slotKey).catch(function () { });
        return function () {
          if (slotSubs[slotKey]) { slotSubs[slotKey] = slotSubs[slotKey].filter(function (x) { return x !== fn; }); }
        };
      },
      cancelPreview: cancelSlot,
      selectPreviewReroll: async function (slotKey, imageId) {
        if (!db) { return null; }
        var sl = await db.setSlotActive(slotKey, imageId);
        if (sl) { slotMetaCache[slotKey] = sl; await ensureImageUrl(imageId); notifySlot(slotKey); }
        return sl;
      },
      deletePreviewReroll: async function (slotKey, imageId) {
        if (!db) { return null; }
        var res = await db.deleteSlotReroll(slotKey, imageId);
        if (res && res.slot) {
          slotMetaCache[slotKey] = res.slot;
          if (res.slot.activeImageId) { await ensureImageUrl(res.slot.activeImageId); }
          if (res.deletedImage) { revokeImageUrls(imageId); }
          notifySlot(slotKey); notifyGlobal();
        }
        return res;
      },
      uploadPreviewImage: uploadPreviewImage,
      generateArtistPreview: generateArtistPreview,
      generateMissingArtistPreviews: generateMissingArtistPreviews,
      generateCharPreview: generateCharPreview,
      generateOutfitPreview: generateOutfitPreview,
      manageFolder: manageFolder,
      tagCatalog: tagCatalog,
      cancelAll: cancelAll,
      db: db ? {
        stats: db.stats,
        requestPersist: db.requestPersist,
        listImages: db.listImages,
        getImage: db.getImage,
        ensureImageUrl: ensureImageUrl,
        ensureImageThumbUrl: function (imageId) { return ensureImageUrl(imageId, { variant: 'thumb' }); },
        retainImageUrl: retainImageUrl,
        releaseImageUrl: releaseImageUrl,
        deleteImages: function (ids, opts) { return db.deleteImages(ids, opts).then(function (r) { if (r && r.deletedIds && r.deletedIds.length) { purgeDeletedImages(r.deletedIds); } notifyGlobal(); notifyAllSlots(); return r; }); },
        clearCache: function (opts) { return db.clearCache(opts).then(function (r) { if (r && r.deletedIds && r.deletedIds.length) { purgeDeletedImages(r.deletedIds); } notifyGlobal(); notifyAllSlots(); return r; }); },
        listGalleries: db.listGalleries,
        createGallery: function (o) { return db.createGallery(o).then(function (g) { notifyGlobal(); return g; }); },
        updateGallery: function (id, p) { return db.updateGallery(id, p).then(function (g) { notifyGlobal(); return g; }); },
        addImagesToGallery: function (gid, ids) { return db.addImagesToGallery(gid, ids).then(function (r) { notifyGlobal(); return r; }); },
        removeImagesFromGallery: function (gid, ids) { return db.removeImagesFromGallery(gid, ids).then(function (r) { notifyGlobal(); return r; }); },
        removeImageFromAllGalleries: db.removeImageFromAllGalleries ? function (id) { return db.removeImageFromAllGalleries(id).then(function (r) { notifyGlobal(); return r; }); } : undefined,
        deleteGallery: function (gid, opts) { return db.deleteGallery(gid, opts).then(function (r) { if (r && r.deletedIds && r.deletedIds.length) { purgeDeletedImages(r.deletedIds); } notifyGlobal(); notifyAllSlots(); return r; }); },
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

  function setAllowModelSizeQuiet(val) {
    var next = !!val;
    if (state.allowModelSize === next) { return; }
    state.allowModelSize = next;
    save(); notifyGlobal();
  }

  return {
    getState: function () { return state; },
    setKeyScope: setKeyScope,
    setAllowModelSizeQuiet: setAllowModelSizeQuiet,
    archiveArt: archiveArt,
    bridge: bridge,
    slotApi: slotApi,
    getVisualIndex: getVisualIndex,
    getVisualIndexBlock: getVisualIndexBlock,
    notifyGlobal: notifyGlobal,
    notifySlotsChanged: notifySlotsChanged,
    clearFloorSlots: clearFloorSlots,
    shutdown: function () {
      disposed = true;
      if (typeof offSolveViews === 'function') { offSolveViews(); offSolveViews = null; }
      solveViewCache = null;
      cancelAll();
      if (dispatchTimer) { host.clearTimeout(dispatchTimer); dispatchTimer = null; }
      var ids = Object.keys(urlCache);
      for (var i = 0; i < ids.length; i++) { revokeObjectUrlSafe(urlCache[ids[i]]); }
      var tids = Object.keys(thumbUrlCache);
      for (var ti = 0; ti < tids.length; ti++) { revokeObjectUrlSafe(thumbUrlCache[tids[ti]]); }
      var refUrls = Object.keys(urlRefs);
      for (var ri = 0; ri < refUrls.length; ri++) { revokeObjectUrlSafe(refUrls[ri]); }
      urlCache = Object.create(null); thumbUrlCache = Object.create(null);
      urlCacheOrder = []; thumbUrlCacheOrder = []; urlInflight = Object.create(null);
      urlRefs = Object.create(null); urlEpoch = Object.create(null);
      globalSubs = [];
      slotSubs = Object.create(null);
    }
  };
}
