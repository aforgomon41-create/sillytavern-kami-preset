/* SOLVE Kernel v1 接入桥（命名空间 'kami'）：
 * 1) 优先避让复用页面上已有的 window.__SOLVE_KERNEL__（abiVersion === 1，零下载）。
 * 2) 否则按源列表拉取 kernel-manifest.json + SHA-256 校验 + IndexedDB 离线缓存加载（允许用户配置自定义源）。
 * 3) 以 scope='all-chats' + 完全无头零干扰选项打开 'kami' 命名空间，承载双域角色档案与楼层 imagetags：
 *    - narrative：给主模型的角色记忆锚点（投影零 visual tags）
 *    - visual：角色固定外貌、衣柜与默认负面（internal，仅生图与二次处理使用）
 *    - imagetags：楼层结构化插图元数据（internal，不存图片二进制）
 * 零外部依赖，行首 export，供构建期内联与 Node 离线单测共用。 */

export var DEFAULT_SOLVE_KERNEL_SOURCES = [
  'https://testingcf.jsdelivr.net/gh/aforgomon41-create/SillyTavern-Oriented-LLM-Variable-Engine@gh-pages/kernel-v1/',
  'https://cdn.jsdelivr.net/gh/aforgomon41-create/SillyTavern-Oriented-LLM-Variable-Engine@gh-pages/kernel-v1/',
  'https://aforgomon41-create.github.io/SillyTavern-Oriented-LLM-Variable-Engine/kernel-v1/'
];

var KAMI_KERNEL_REG_KEY = '__SOLVE_KERNEL__';
var KAMI_KERNEL_LOAD_KEY = '__SOLVE_KERNEL_LOADING__';
var KAMI_KERNEL_CACHE_DB = 'solve-kernel-loader-cache';
var KAMI_KERNEL_CACHE_STORE = 'blobs';
var KAMI_KERNEL_CACHE_KEY = 'kernel-v1';

function svTrim(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function svIdbReq(req) {
  return new Promise(function (resolve, reject) {
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error); };
  });
}
async function svSha256(bytes, cryptoApi) {
  var buf = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes);
  var digest = await cryptoApi.subtle.digest('SHA-256', buf);
  var arr = new Uint8Array(digest), out = '';
  for (var i = 0; i < arr.length; i++) { out += arr[i].toString(16).padStart(2, '0'); }
  return out;
}
function svOpenCache(idb) {
  if (!idb) { return Promise.resolve(null); }
  return new Promise(function (resolve) {
    try {
      var req = idb.open(KAMI_KERNEL_CACHE_DB, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(KAMI_KERNEL_CACHE_STORE)) {
          req.result.createObjectStore(KAMI_KERNEL_CACHE_STORE);
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
    } catch (e) { resolve(null); }
  });
}
async function svReadCache(idb) {
  var db = await svOpenCache(idb);
  if (!db) { return null; }
  try {
    var tx = db.transaction(KAMI_KERNEL_CACHE_STORE, 'readonly');
    return await svIdbReq(tx.objectStore(KAMI_KERNEL_CACHE_STORE).get(KAMI_KERNEL_CACHE_KEY));
  } catch (e) { return null; } finally { try { db.close(); } catch (e2) { } }
}
async function svWriteCache(idb, entry) {
  var db = await svOpenCache(idb);
  if (!db) { return; }
  try {
    var tx = db.transaction(KAMI_KERNEL_CACHE_STORE, 'readwrite');
    await svIdbReq(tx.objectStore(KAMI_KERNEL_CACHE_STORE).put(entry, KAMI_KERNEL_CACHE_KEY));
  } catch (e) { } finally { try { db.close(); } catch (e2) { } }
}
async function svFetchTimeout(fetcher, url, ms) {
  var ac = new AbortController();
  var t = setTimeout(function () { ac.abort(new Error('timeout:' + url)); }, ms);
  try { return await fetcher(url, { signal: ac.signal }); } finally { clearTimeout(t); }
}
async function svFetchVerified(sources, fetcher, timeoutMs, cryptoApi) {
  var lastErr = null;
  for (var i = 0; i < sources.length; i++) {
    var base = svTrim(sources[i]);
    if (!base) { continue; }
    var norm = base.charAt(base.length - 1) === '/' ? base : base + '/';
    try {
      var baseUrl = new URL(norm);
      var mRes = await svFetchTimeout(fetcher, norm + 'kernel-manifest.json', timeoutMs);
      if (!mRes.ok) { throw new Error('HTTP ' + mRes.status); }
      var manifest = await mRes.json();
      if (!manifest || manifest.abiVersion !== 1 || typeof manifest.sha256 !== 'string' || !manifest.url) {
        throw Object.assign(new Error('不兼容的 SOLVE Kernel manifest（abiVersion=' + String(manifest && manifest.abiVersion) + '）'), { code: 'KERNEL_ABI_INCOMPATIBLE' });
      }
      var sUrl = new URL(manifest.url, baseUrl);
      if ((sUrl.protocol !== 'https:' && sUrl.protocol !== 'http:') || sUrl.origin !== baseUrl.origin) {
        throw new Error('SOLVE Kernel 地址不允许跨源或非法协议');
      }
      var cRes = await svFetchTimeout(fetcher, sUrl.href, timeoutMs);
      if (!cRes.ok) { throw new Error('HTTP ' + cRes.status); }
      var bytes = new Uint8Array(await cRes.arrayBuffer());
      var actual = await svSha256(bytes, cryptoApi);
      if (actual !== manifest.sha256.toLowerCase()) { throw new Error('SOLVE Kernel SHA-256 校验失败'); }
      return { manifest: manifest, bytes: bytes };
    } catch (err) {
      if (err && err.code === 'KERNEL_ABI_INCOMPATIBLE') { throw err; }
      lastErr = err;
    }
  }
  throw lastErr || new Error('所有 SOLVE Kernel 下载源均不可用');
}
async function svExecModule(scope, code) {
  var doc = scope && scope.document;
  var urlApi = (scope && scope.URL) || URL;
  var BlobCtor = (scope && scope.Blob) || Blob;
  var url = urlApi.createObjectURL(new BlobCtor([code], { type: 'text/javascript' }));
  try {
    if (doc && doc.head && typeof doc.createElement === 'function') {
      await new Promise(function (resolve, reject) {
        var el = doc.createElement('script');
        el.type = 'module';
        el.src = url;
        el.onload = function () { if (el.remove) { el.remove(); } resolve(); };
        el.onerror = function () { if (el.remove) { el.remove(); } reject(new Error('SOLVE Kernel 模块执行失败')); };
        doc.head.append(el);
      });
    } else {
      throw new Error('当前环境缺少 document，无法执行远程 SOLVE Kernel');
    }
  } finally {
    try { urlApi.revokeObjectURL(url); } catch (e) { }
  }
}

export function buildKamiSolveDefinition(z) {
  var narrativeChar = z.object({
    name: z.string().default(''),
    role: z.string().default(''),
    tier: z.string().default('配角'),
    ageGender: z.string().default(''),
    appearanceText: z.string().default(''),
    personality: z.string().default(''),
    background: z.string().default(''),
    relationships: z.string().default(''),
    speech: z.string().default(''),
    motivation: z.string().default(''),
    nsfwModel: z.string().default(''),
    nsfwTraits: z.string().default('')
  }).passthrough();
  var visualChar = z.object({
    name: z.string().default(''),
    aliases: z.array(z.string()).default([]),
    kind: z.enum(['oc', 'fandom']).default('oc'),
    nameTag: z.string().default(''),
    copyright: z.string().default(''),
    useDefaultOutfit: z.boolean().default(false),
    traits: z.record(z.string(), z.array(z.string())).default({}),
    activeOutfitId: z.string().default(''),
    outfitOverride: z.object({
      add: z.array(z.string()).default([]),
      remove: z.array(z.string()).default([])
    }).passthrough().default({ add: [], remove: [] }),
    base: z.string().default(''),
    wardrobe: z.string().default(''),
    outfits: z.record(z.string(), z.string()).default({}),
    defaultUc: z.union([z.string(), z.array(z.string())]).default([])
  }).passthrough();
  var visualOutfit = z.object({
    id: z.string().default(''),
    name: z.string().default(''),
    parts: z.record(z.string(), z.array(z.string())).default({}),
    uc: z.array(z.string()).default([])
  }).passthrough();
  return {
    id: 'kami-state-v1',
    version: '1.0.0',
    schema: z.object({
      narrative: z.object({
        characters: z.record(z.string(), narrativeChar).default({})
      }).default({ characters: {} }),
      visual: z.object({
        characters: z.record(z.string(), visualChar).default({}),
        outfits: z.record(z.string(), visualOutfit).default({})
      }).default({ characters: {}, outfits: {} }),
      imagetags: z.record(z.string(), z.object({
        items: z.array(z.any()).default([])
      }).passthrough()).default({})
    }),
    internal: ['visual', 'imagetags'],
    initialData: {
      narrative: { characters: {} },
      visual: { characters: {}, outfits: {} },
      imagetags: {}
    }
  };
}

export function formatKamiNarrativeContext(narrativeChars) {
  if (!narrativeChars || typeof narrativeChars !== 'object') { return ''; }
  var keys = Object.keys(narrativeChars);
  if (!keys.length) { return ''; }
  var lines = ['<kami_characters>'];
  for (var i = 0; i < keys.length; i++) {
    var ch = narrativeChars[keys[i]];
    if (!ch || typeof ch !== 'object') { continue; }
    var name = svTrim(ch.name) || keys[i];
    var parts = [];
    if (ch.role) { parts.push('定位：' + ch.role); }
    if (ch.tier) { parts.push('评级：' + ch.tier); }
    if (ch.ageGender) { parts.push('特征：' + ch.ageGender); }
    if (ch.appearanceText) { parts.push('外貌：' + ch.appearanceText); }
    if (ch.personality) { parts.push('性格：' + ch.personality); }
    if (ch.motivation) { parts.push('动机：' + ch.motivation); }
    if (ch.background) { parts.push('背景：' + ch.background); }
    if (ch.relationships) { parts.push('关系：' + ch.relationships); }
    if (ch.speech) { parts.push('语言：' + ch.speech); }
    if (ch.nsfwModel) { parts.push('NSFW建模：' + ch.nsfwModel); }
    if (ch.nsfwTraits) { parts.push('NSFW设定：' + ch.nsfwTraits); }
    if (parts.length) {
      lines.push('- [' + name + '] ' + parts.join('；'));
    }
  }
  lines.push('</kami_characters>');
  return lines.length > 2 ? lines.join('\n') : '';
}

export function createKamiSolveBridge(env) {
  env = env || {};
  var host = env.host || (typeof window !== 'undefined' ? window : globalThis);
  var getCustomSource = env.getCustomSource || function () { return ''; };
  var onChanged = env.onChanged || function () { };
  var state = {
    phase: 'idle', // idle | loading | ready | offline
    mode: 'none',  // none | reused-native | reused-shared | remote | cached
    version: '',
    error: ''
  };
  var lease = null, unwatchCtrl = null, unwatchSess = null, disposed = false, connectTask = null, boundCtrl = null;
  var subs = [];

  function notify() {
    onChanged();
    var list = subs.slice();
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) { } }
    try {
      if (host && host.document && typeof host.CustomEvent === 'function') {
        host.document.dispatchEvent(new host.CustomEvent('kami:solve-changed', { detail: { phase: state.phase } }));
      }
    } catch (e) { }
  }
  function bindControllerWatch() {
    if (!lease || !lease.sessions) { return; }
    var ctrl = lease.controller || null;
    if (ctrl === boundCtrl) { return; }
    if (unwatchCtrl) { try { unwatchCtrl(); } catch (e) { } unwatchCtrl = null; }
    boundCtrl = ctrl;
    if (ctrl && typeof ctrl.subscribe === 'function') {
      unwatchCtrl = ctrl.subscribe(function () { notify(); });
    }
    notify();
  }
  function getSources() {
    var custom = svTrim(getCustomSource());
    if (custom) { return [custom].concat(DEFAULT_SOLVE_KERNEL_SOURCES); }
    return DEFAULT_SOLVE_KERNEL_SOURCES.slice();
  }

  async function loadKernel() {
    var existing = host && host[KAMI_KERNEL_REG_KEY];
    if (existing) {
      if (existing.abiVersion !== 1) {
        throw new Error('页面已加载不兼容的 SOLVE Kernel（ABI v' + existing.abiVersion + '，需要 v1）');
      }
      state.mode = existing.isNative ? 'reused-native' : 'reused-shared';
      return existing;
    }
    if (host && host[KAMI_KERNEL_LOAD_KEY]) {
      var k = await host[KAMI_KERNEL_LOAD_KEY];
      state.mode = k && k.isNative ? 'reused-native' : 'reused-shared';
      return k;
    }
    var fetcher = (host && host.fetch ? host.fetch.bind(host) : fetch);
    var cryptoApi = (host && host.crypto) || crypto;
    var idb = (host && host.indexedDB) || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    var sources = getSources();
    var task = (async function () {
      var cached = await svReadCache(idb);
      var usedCache = false;
      if (cached && cached.manifest && cached.manifest.abiVersion === 1 && cached.bytes) {
        var cBytes = cached.bytes instanceof Uint8Array ? cached.bytes : new Uint8Array(cached.bytes);
        var digest = await svSha256(cBytes, cryptoApi);
        if (digest === String(cached.manifest.sha256 || '').toLowerCase()) {
          await svExecModule(host, new TextDecoder().decode(cBytes));
          usedCache = true;
          state.mode = 'cached';
          /* 后台静默更新缓存（运行时不热替换） */
          Promise.resolve().then(function () {
            svFetchVerified(sources, fetcher, 12000, cryptoApi).then(function (fresh) {
              if (fresh.manifest.sha256 !== cached.manifest.sha256) {
                return svWriteCache(idb, fresh);
              }
            }).catch(function () { });
          });
        }
      }
      if (!usedCache) {
        var fresh = await svFetchVerified(sources, fetcher, 15000, cryptoApi);
        await svWriteCache(idb, fresh);
        await svExecModule(host, new TextDecoder().decode(fresh.bytes));
        state.mode = 'remote';
      }
      var loaded = host[KAMI_KERNEL_REG_KEY];
      if (!loaded || loaded.abiVersion !== 1) {
        throw new Error('SOLVE Kernel 加载完成但未注册 ABI v1 实例');
      }
      return loaded;
    })();
    host[KAMI_KERNEL_LOAD_KEY] = task;
    try { return await task; } finally { try { delete host[KAMI_KERNEL_LOAD_KEY]; } catch (e) { } }
  }

  function connect() {
    if (disposed) { return Promise.resolve(false); }
    if (lease && state.phase === 'ready') { return Promise.resolve(true); }
    if (connectTask) { return connectTask; }
    state.phase = 'loading';
    state.error = '';
    notify();
    connectTask = (async function () {
      try {
        var kernel = await loadKernel();
        if (disposed) { return false; }
        lease = kernel.openNamespace('kami', {
          kind: 'external',
          scope: 'all-chats',
          macroPrefix: false,
          blockTags: false,
          waitBeforeRequest: false,
          toastWarnings: false,
          enableGate: false,
          enableStatusBar: false,
          enableLauncher: false
        });
        var def = buildKamiSolveDefinition(kernel.engine.z);
        await lease.sessions.register(def, { attach: {} });
        if (typeof lease.sessions.settled === 'function') { await lease.sessions.settled(); }
        if (unwatchSess) { try { unwatchSess(); } catch (e) { } }
        unwatchSess = lease.sessions.subscribe(function () { bindControllerWatch(); });
        bindControllerWatch();
        state.phase = 'ready';
        state.version = String(kernel.version || '');
        state.error = '';
        notify();
        return true;
      } catch (err) {
        state.phase = 'offline';
        state.error = err && err.message ? err.message : String(err);
        notify();
        return false;
      } finally {
        connectTask = null;
      }
    })();
    return connectTask;
  }

  function ready() {
    return !disposed && state.phase === 'ready' && !!lease && !!lease.controller;
  }
  function getData() {
    if (!ready()) { return null; }
    try {
      var st = lease.controller.getState();
      return st && st.data ? st.data : null;
    } catch (e) { return null; }
  }
  function getNarrativeCharacters() {
    var d = getData();
    return (d && d.narrative && d.narrative.characters) ? d.narrative.characters : {};
  }
  function getVisualCharacters() {
    var d = getData();
    return (d && d.visual && d.visual.characters) ? d.visual.characters : {};
  }
  function getVisualOutfits() {
    var d = getData();
    return (d && d.visual && d.visual.outfits) ? d.visual.outfits : {};
  }
  async function upsertOutfit(outfitId, outfit, targetIndex) {
    var id = svTrim(outfitId).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { throw new Error('衣服 ID 不能为空'); }
    if (!outfit || typeof outfit !== 'object') { return id; }
    var payload = {};
    payload['visual.outfits.' + id] = Object.assign({}, outfit, { id: id });
    await submitOps({ $set: payload }, targetIndex);
    return id;
  }
  async function removeOutfit(outfitId) {
    if (!outfitId) { return; }
    await submitOps({ $unset: ['visual.outfits.' + outfitId] });
  }
  function getFloorImagetags(floorKey) {
    var d = getData();
    if (!d || !d.imagetags || !d.imagetags[floorKey]) { return []; }
    return Array.isArray(d.imagetags[floorKey].items) ? d.imagetags[floorKey].items : [];
  }
  function getAllCharacters() {
    var n = getNarrativeCharacters(), v = getVisualCharacters();
    var keys = Array.from(new Set(Object.keys(n).concat(Object.keys(v))));
    return keys.map(function (id) {
      return {
        id: id,
        narrative: n[id] || null,
        visual: v[id] || null
      };
    });
  }
  async function submitOps(ops, targetIndex) {
    if (!ready()) { throw new Error('SOLVE 内核未就绪：' + (state.error || state.phase)); }
    var ctx = host.SillyTavern && host.SillyTavern.getContext ? host.SillyTavern.getContext() : null;
    var idx = typeof targetIndex === 'number' && targetIndex >= 0 ? targetIndex : (ctx && ctx.chat ? Math.max(0, ctx.chat.length - 1) : 0);
    var batch = Array.isArray(ops) ? (ops.length === 1 ? ops[0] : { $group: ops }) : ops;
    await lease.controller.submit(batch, { index: idx });
    notify();
  }
  async function setFloorImagetags(floorKey, items, targetIndex) {
    var obj = {};
    obj['imagetags.' + floorKey] = { items: Array.isArray(items) ? items : [] };
    await submitOps({ $set: obj }, targetIndex);
  }
  async function upsertCharacter(charId, narrative, visual, targetIndex) {
    var id = svTrim(charId).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { throw new Error('角色 ID 不能为空'); }
    var payload = {};
    if (narrative && typeof narrative === 'object') { payload['narrative.characters.' + id] = narrative; }
    if (visual && typeof visual === 'object') { payload['visual.characters.' + id] = visual; }
    if (!Object.keys(payload).length) { return id; }
    await submitOps({ $set: payload }, targetIndex);
    return id;
  }
  async function removeCharacter(charId) {
    if (!charId) { return; }
    await submitOps({ $unset: ['narrative.characters.' + charId, 'visual.characters.' + charId] });
  }
  function formatNarrativeContext() {
    if (!ready()) { return ''; }
    return formatKamiNarrativeContext(getNarrativeCharacters());
  }
  function status() {
    var chatId = '', phase = state.phase;
    try {
      var st = lease && lease.sessions ? lease.sessions.getStatus() : null;
      if (st) { chatId = st.chatId || ''; if (state.phase === 'ready' && st.phase) { phase = st.phase === 'ready' ? 'ready' : state.phase; } }
    } catch (e) { }
    return {
      phase: state.phase,
      sessionPhase: phase,
      mode: state.mode,
      version: state.version,
      error: state.error,
      chatId: chatId,
      ready: ready(),
      characterCount: getAllCharacters().length
    };
  }
  function subscribe(fn) {
    if (typeof fn !== 'function') { return function () { }; }
    subs.push(fn);
    return function () { subs = subs.filter(function (x) { return x !== fn; }); };
  }
  async function dispose() {
    if (disposed) { return; }
    disposed = true;
    if (unwatchCtrl) { try { unwatchCtrl(); } catch (e) { } unwatchCtrl = null; }
    if (unwatchSess) { try { unwatchSess(); } catch (e) { } unwatchSess = null; }
    boundCtrl = null;
    if (lease) {
      var old = lease; lease = null;
      try { await old.dispose(); } catch (e) { }
    }
    subs = [];
  }

  return {
    connect: connect,
    ready: ready,
    status: status,
    getNarrativeCharacters: getNarrativeCharacters,
    getVisualCharacters: getVisualCharacters,
    getVisualOutfits: getVisualOutfits,
    getAllCharacters: getAllCharacters,
    getFloorImagetags: getFloorImagetags,
    setFloorImagetags: setFloorImagetags,
    upsertCharacter: upsertCharacter,
    removeCharacter: removeCharacter,
    upsertOutfit: upsertOutfit,
    removeOutfit: removeOutfit,
    submitOps: submitOps,
    formatNarrativeContext: formatNarrativeContext,
    subscribe: subscribe,
    dispose: dispose
  };
}
