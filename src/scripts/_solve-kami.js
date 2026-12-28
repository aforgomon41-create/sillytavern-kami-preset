/* SOLVE Kernel v1 接入桥（命名空间 'kami'）：
 * 1) 优先避让复用页面上已有的 window.__SOLVE_KERNEL__（abiVersion === 1，零下载）。
 * 2) 否则按源列表拉取 kernel-manifest.json + SHA-256 校验 + IndexedDB 离线缓存加载（允许用户配置自定义源）。
 * 3) 以 scope='all-chats' + 完全无头零干扰选项打开 'kami' 命名空间，承载双域角色档案与楼层 imagetags：
 *    - narrative：给主模型的角色记忆锚点（投影零 visual tags）
 *    - visual：角色固定外貌、衣柜与默认负面（internal，仅生图与二次处理使用）
 *    - imagetags：楼层结构化插图元数据（internal，不存图片二进制）
 * 零外部依赖，行首 export，供构建期内联与 Node 离线单测共用。 */

export var DEFAULT_SOLVE_KERNEL_SOURCES = [
  'https://cdn.jsdelivr.net/gh/aforgomon41-create/SillyTavern-Oriented-LLM-Variable-Engine@gh-pages/kernel-v1/',
  'https://aforgomon41-create.github.io/SillyTavern-Oriented-LLM-Variable-Engine/kernel-v1/',
  'https://testingcf.jsdelivr.net/gh/aforgomon41-create/SillyTavern-Oriented-LLM-Variable-Engine@gh-pages/kernel-v1/'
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
function svManifestTime(manifest) {
  var raw = manifest && manifest.generatedAt;
  if (!raw) { return 0; }
  var t = Date.parse(String(raw));
  return Number.isFinite(t) ? t : 0;
}
async function svFetchTimeout(fetcher, url, ms, fetchOpts, externalAc) {
  var ac = externalAc || new AbortController();
  var t = setTimeout(function () { try { ac.abort(new Error('timeout:' + url)); } catch (e) { } }, ms);
  try {
    var opts = Object.assign({}, fetchOpts || {}, { signal: ac.signal });
    return await fetcher(url, opts);
  } finally { clearTimeout(t); }
}
async function svFetchVerified(sources, fetcher, timeoutMs, cryptoApi, graceMs) {
  var list = Array.isArray(sources) ? sources : [];
  var entries = [];
  for (var i = 0; i < list.length; i++) {
    var base = svTrim(list[i]);
    if (!base) { continue; }
    var norm = base.charAt(base.length - 1) === '/' ? base : base + '/';
    try {
      var baseUrl = new URL(norm);
      entries.push({ index: i, norm: norm, baseUrl: baseUrl });
    } catch (err) {
      /* 忽略非法源地址 */
    }
  }
  if (!entries.length) {
    throw new Error('所有 SOLVE Kernel 下载源均不可用');
  }
  var totalTimeout = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : 15000;
  var waitMs = typeof graceMs === 'number' ? graceMs : Math.min(2500, Math.max(400, Math.floor(totalTimeout / 3)));
  var candidates = [];
  var lastErr = null;
  var incompatErr = null;
  var controllers = entries.map(function () { return new AbortController(); });

  await new Promise(function (resolveAll) {
    var settled = 0;
    var done = false;
    var graceTimer = null;
    function finish() {
      if (done) { return; }
      done = true;
      if (graceTimer !== null) { clearTimeout(graceTimer); graceTimer = null; }
      for (var k = 0; k < controllers.length; k++) {
        try { controllers[k].abort(new Error('grace-end')); } catch (e) { }
      }
      resolveAll();
    }
    entries.forEach(function (entry, idx) {
      var ac = controllers[idx];
      (async function () {
        try {
          var mRes = await svFetchTimeout(fetcher, entry.norm + 'kernel-manifest.json', totalTimeout, { cache: 'no-cache' }, ac);
          if (!mRes.ok) { throw new Error('HTTP ' + mRes.status); }
          var manifest = await mRes.json();
          if (!manifest || manifest.abiVersion !== 1 || typeof manifest.sha256 !== 'string' || !manifest.url) {
            throw Object.assign(new Error('不兼容的 SOLVE Kernel manifest（abiVersion=' + String(manifest && manifest.abiVersion) + '）'), { code: 'KERNEL_ABI_INCOMPATIBLE' });
          }
          var sUrl = new URL(manifest.url, entry.baseUrl);
          if ((sUrl.protocol !== 'https:' && sUrl.protocol !== 'http:') || sUrl.origin !== entry.baseUrl.origin) {
            throw new Error('SOLVE Kernel 地址不允许跨源或非法协议');
          }
          if (!done) {
            candidates.push({ index: entry.index, manifest: manifest, sUrl: sUrl, ts: svManifestTime(manifest) });
            if (entries.length > 1 && graceTimer === null) {
              graceTimer = setTimeout(finish, waitMs);
            }
          }
        } catch (err) {
          if (err && err.code === 'KERNEL_ABI_INCOMPATIBLE') {
            incompatErr = err;
          } else if (!done) {
            lastErr = err;
          }
        } finally {
          settled++;
          if (settled >= entries.length) { finish(); }
        }
      })();
    });
  });

  if (!candidates.length) {
    if (incompatErr) { throw incompatErr; }
    throw lastErr || new Error('所有 SOLVE Kernel 下载源均不可用');
  }
  candidates.sort(function (a, b) {
    if (b.ts !== a.ts) { return b.ts - a.ts; }
    return a.index - b.index;
  });
  for (var c = 0; c < candidates.length; c++) {
    var cand = candidates[c];
    try {
      var cRes = await svFetchTimeout(fetcher, cand.sUrl.href, totalTimeout, { cache: 'no-cache' });
      if (!cRes.ok) { throw new Error('HTTP ' + cRes.status); }
      var bytes = new Uint8Array(await cRes.arrayBuffer());
      var actual = await svSha256(bytes, cryptoApi);
      if (actual !== cand.manifest.sha256.toLowerCase()) { throw new Error('SOLVE Kernel SHA-256 校验失败'); }
      return { manifest: cand.manifest, bytes: bytes };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('所有 SOLVE Kernel 下载源均不可用');
}
export var fetchVerifiedSolveKernel = svFetchVerified;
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
  /* SOLVE schema 演化契约：
   * 1) z.record(...) 内部对象字段必须使用 .optional().default(...)：SOLVE storedProjection 会剥离外层 .default(...)
   *    但保留 .optional()，这样旧聊天平滑迁移时缺少新字段仍能通过 validateStored，新写入时仍自动补全默认值。
   * 2) 后续若仅为既有角色/衣服/暗线对象新增可选属性，依赖 .passthrough() 即可持久化，无需修改 schema 指纹；
   *    若确需变更顶层结构，递增 meta.schemaVersion 以确保 SOLVE controller.adopt() 判定 schemaChanged === true 进入平滑迁移。 */
  var narrativeChar = z.object({
    name: z.string().optional().default(''),
    role: z.string().optional().default(''),
    tier: z.string().optional().default('配角'),
    status: z.string().optional().default(''),
    ageGender: z.string().optional().default(''),
    appearanceText: z.string().optional().default(''),
    personality: z.string().optional().default(''),
    background: z.string().optional().default(''),
    relationships: z.string().optional().default(''),
    speech: z.string().optional().default(''),
    motivation: z.string().optional().default(''),
    nsfwModel: z.string().optional().default(''),
    nsfwTraits: z.string().optional().default('')
  }).passthrough();
  var narrativeThread = z.object({
    title: z.string().optional().default(''),
    actor: z.string().optional().default(''),
    status: z.enum(['active', 'dormant', 'resolved']).optional().default('active'),
    progress: z.number().optional().default(0),
    maxSteps: z.number().optional().default(4),
    stage: z.string().optional().default(''),
    trigger: z.string().optional().default(''),
    visibility: z.enum(['known', 'hidden']).optional().default('hidden')
  }).passthrough();
  var visualChar = z.object({
    name: z.string().optional().default(''),
    folder: z.string().optional().default(''),
    aliases: z.array(z.string()).optional().default([]),
    kind: z.enum(['oc', 'fandom']).optional().default('oc'),
    nameTag: z.string().optional().default(''),
    copyright: z.string().optional().default(''),
    useDefaultOutfit: z.boolean().optional().default(false),
    traits: z.record(z.string(), z.array(z.string())).optional().default({}),
    activeOutfitId: z.string().optional().default(''),
    outfitOverride: z.object({
      add: z.array(z.string()).optional().default([]),
      remove: z.array(z.string()).optional().default([])
    }).passthrough().optional().default({ add: [], remove: [] }),
    base: z.string().optional().default(''),
    wardrobe: z.string().optional().default(''),
    outfits: z.record(z.string(), z.string()).optional().default({}),
    defaultUc: z.union([z.string(), z.array(z.string())]).optional().default([])
  }).passthrough();
  var visualOutfit = z.object({
    id: z.string().optional().default(''),
    name: z.string().optional().default(''),
    folder: z.string().optional().default(''),
    parts: z.record(z.string(), z.array(z.string())).optional().default({}),
    uc: z.array(z.string()).optional().default([])
  }).passthrough();
  var visualFolders = z.object({
    characters: z.array(z.string()).optional().default([]),
    outfits: z.array(z.string()).optional().default([])
  }).passthrough().default({ characters: [], outfits: [] });
  return {
    id: 'kami-state-v1',
    version: '1.0.0',
    schema: z.object({
      meta: z.object({
        schemaVersion: z.number().default(2)
      }).passthrough().default({ schemaVersion: 2 }),
      narrative: z.object({
        characters: z.record(z.string(), narrativeChar).default({}),
        threads: z.record(z.string(), narrativeThread).default({})
      }).passthrough().default({ characters: {}, threads: {} }),
      visual: z.object({
        characters: z.record(z.string(), visualChar).default({}),
        outfits: z.record(z.string(), visualOutfit).default({}),
        folders: visualFolders
      }).passthrough().default({ characters: {}, outfits: {}, folders: { characters: [], outfits: [] } }),
      imagetags: z.record(z.string(), z.object({
        items: z.array(z.any()).optional().default([])
      }).passthrough()).default({})
    }),
    internal: ['meta', 'visual', 'imagetags'],
    initialData: {
      meta: { schemaVersion: 2 },
      narrative: { characters: {}, threads: {} },
      visual: { characters: {}, outfits: {}, folders: { characters: [], outfits: [] } },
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
    if (ch.status) { parts.push('状态：' + ch.status); }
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
      lines.push('- [id: ' + keys[i] + '] ' + name + '｜' + parts.join('；'));
    } else {
      lines.push('- [id: ' + keys[i] + '] ' + name);
    }
  }
  lines.push('</kami_characters>');
  return lines.length > 2 ? lines.join('\n') : '';
}

function svNormThreadObj(raw, prev) {
  var base = (prev && typeof prev === 'object') ? prev : {};
  var src = (raw && typeof raw === 'object') ? raw : {};
  var maxRaw = src.maxSteps !== undefined ? Number(src.maxSteps) : (base.maxSteps !== undefined ? Number(base.maxSteps) : 4);
  var maxSteps = Number.isFinite(maxRaw) ? Math.max(2, Math.min(8, Math.round(maxRaw))) : 4;
  var progRaw = src.progress !== undefined ? Number(src.progress) : (base.progress !== undefined ? Number(base.progress) : 0);
  var progress = Number.isFinite(progRaw) ? Math.max(0, Math.min(maxSteps, Math.round(progRaw))) : 0;
  var stRaw = src.status !== undefined ? svTrim(src.status) : svTrim(base.status || 'active');
  var status = (stRaw === 'dormant' || stRaw === 'resolved') ? stRaw : 'active';
  var visRaw = src.visibility !== undefined ? svTrim(src.visibility) : svTrim(base.visibility || 'hidden');
  var visibility = visRaw === 'known' ? 'known' : 'hidden';
  return {
    title: svTrim(src.title !== undefined ? src.title : (base.title || '')),
    actor: svTrim(src.actor !== undefined ? src.actor : (base.actor || '')),
    status: status,
    progress: progress,
    maxSteps: maxSteps,
    stage: svTrim(src.stage !== undefined ? src.stage : (base.stage || '')),
    trigger: svTrim(src.trigger !== undefined ? src.trigger : (base.trigger || '')),
    visibility: visibility
  };
}

export function formatKamiThreadsContext(narrativeThreads) {
  if (!narrativeThreads || typeof narrativeThreads !== 'object') { return ''; }
  var keys = Object.keys(narrativeThreads);
  var list = [];
  for (var i = 0; i < keys.length; i++) {
    var id = keys[i];
    var t = narrativeThreads[id];
    if (!t || typeof t !== 'object') { continue; }
    var norm = svNormThreadObj(t, null);
    if (norm.status === 'resolved') { continue; }
    list.push({ id: id, data: norm, ratio: norm.maxSteps > 0 ? norm.progress / norm.maxSteps : 0 });
  }
  if (!list.length) { return ''; }
  list.sort(function (a, b) {
    if (a.data.status !== b.data.status) { return a.data.status === 'active' ? -1 : 1; }
    return b.ratio - a.ratio;
  });
  var lines = ['<kami_world_threads>'];
  for (var j = 0; j < list.length; j++) {
    var item = list[j];
    var d = item.data;
    var parts = [
      '主导：' + (d.actor || '未知'),
      '进度：' + d.progress + '/' + d.maxSteps,
      '状态：' + (d.status === 'active' ? '进行中' : '休眠'),
      '明暗：' + (d.visibility === 'known' ? '明线' : '暗线（场外酝酿，遵循防全知原则，未暴露前主角不可凭空察觉）')
    ];
    if (d.stage) { parts.push('现状：' + d.stage); }
    if (d.trigger) { parts.push('满格触发：' + d.trigger); }
    if (d.status === 'active' && d.progress >= d.maxSteps) {
      parts.push('【已满格：本轮或近期自然落地/爆发，落地后结案或移除】');
    }
    lines.push('- [id: ' + item.id + '] ' + (d.title || item.id) + '｜' + parts.join('｜'));
  }
  lines.push('</kami_world_threads>');
  return lines.length > 2 ? lines.join('\n') : '';
}

/* 仅识别本楼本候选的整组插图写入。历史中更早的动作已经归档，只看草稿的最后一个动作。 */
export async function recoverKamiPending(ctrl, floorKey, guard) {
  var status = ctrl.getStatus();
  if (!status.pendingCount) { return null; }
  if (status.pendingImportError || status.pendingCount !== 1 || !ctrl.getPending || !ctrl.retryPending) {
    throw new Error('变量草稿无法安全恢复，已保留原记录：' + (status.pendingImportError || '请检查变量内核版本和草稿数量'));
  }
  var draft = ctrl.getPending()[0];
  if (!draft || !draft.commit || !draft.binding || draft.binding.chatId !== status.chatId ||
      (status.boundChatId && status.boundChatId !== status.chatId)) {
    throw new Error('待保存草稿与当前聊天不一致，已停止处理');
  }
  var actions = draft.commit.actions || [];
  var last = actions[actions.length - 1];
  var op = last && last.operations;
  if (Array.isArray(op) && op.length === 1) { op = op[0]; }
  var key = 'imagetags.' + floorKey;
  var images = !draft.prepared && /^f[0-9]+_s[0-9]+$/.test(floorKey) && last && last.kind === 'operations' &&
    last.source === 'user' && op && Object.keys(op).length === 1 && op.$set &&
    Object.keys(op.$set).length === 1 && op.$set[key];
  var items = images && Array.isArray(images.items) && images.items.length ? images.items : null;
  guard(draft);
  var commit;
  try {
    commit = await ctrl.retryPending();
  } catch (err) {
    guard(draft);
    var current = ctrl.getStatus();
    var pending = ctrl.getPending();
    if (!items || !ctrl.discardPending || !draft.commit.id || !current.ready || current.pendingImportError ||
        pending.length !== 1 || pending[0].commit.id !== draft.commit.id || current.headId !== draft.expectedHead ||
        current.chatId !== draft.binding.chatId) {
      throw new Error('重试保存失败，已保留原记录：' + (err.message || err));
    }
    // 内核撤回前会先查磁盘。若上次其实已写入，仅恢复结果，不重复覆盖。
    await ctrl.discardPending();
    current = ctrl.getStatus();
    if (current.headId === draft.commit.id) {
      return { commit: draft.commit, items: items, overwritten: false };
    }
    guard(draft);
    if (current.pendingCount || !current.ready || current.headId !== draft.expectedHead || current.chatId !== draft.binding.chatId) {
      throw new Error('变量或聊天已改变，已停止覆盖插图');
    }
    // 单次 $set 整组替换，避免先删除后写入失败而留下空楼层。
    commit = await ctrl.submit(op, { expectedHead: draft.expectedHead, authorInputs: last.authorInputs });
    return { commit: commit, items: items, overwritten: true };
  }
  return { commit: commit, items: items, overwritten: false };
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
  function sessionStatus() {
    try {
      return (lease && lease.sessions && typeof lease.sessions.getStatus === 'function') ? lease.sessions.getStatus() : null;
    } catch (e) { return null; }
  }
  function bindControllerWatch(forceNotify) {
    if (!lease || !lease.sessions) { return; }
    var ctrl = lease.controller || null;
    if (ctrl !== boundCtrl) {
      if (unwatchCtrl) { try { unwatchCtrl(); } catch (e) { } unwatchCtrl = null; }
      boundCtrl = ctrl;
      if (ctrl && typeof ctrl.subscribe === 'function') {
        unwatchCtrl = ctrl.subscribe(function () { notify(); });
      }
      notify();
      return;
    }
    if (forceNotify) { notify(); }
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
          /* 后台静默更新缓存（运行时不热替换；仅接受不早于当前缓存时间戳的新版本，防旧 CDN 节点降级） */
          var cachedTs = svManifestTime(cached.manifest);
          Promise.resolve().then(function () {
            svFetchVerified(sources, fetcher, 12000, cryptoApi).then(function (fresh) {
              var freshTs = svManifestTime(fresh.manifest);
              if (fresh.manifest.sha256 !== cached.manifest.sha256 && (!cachedTs || !freshTs || freshTs >= cachedTs)) {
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
    if (lease && state.phase === 'ready') {
      /* 切换聊天时内核已经加载，但新聊天仍在恢复。 */
      if (!ready() && typeof lease.sessions.settled === 'function') {
        return lease.sessions.settled().then(function () { return ready(); });
      }
      return Promise.resolve(true);
    }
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
        if (disposed || !lease) { return false; }
        if (typeof lease.sessions.settled === 'function') { await lease.sessions.settled(); }
        if (disposed || !lease) { return false; }
        if (unwatchSess) { try { unwatchSess(); } catch (e) { } }
        unwatchSess = lease.sessions.subscribe(function () { bindControllerWatch(true); });
        bindControllerWatch(false);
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

  function controllerStatus() {
    if (!lease || !lease.controller) {
      var st = sessionStatus();
      var sessReason = (st && st.reason) ? String(st.reason) : '';
      return { ready: false, reason: sessReason || state.error || state.phase };
    }
    if (typeof lease.controller.getStatus !== 'function') { return { ready: true, reason: '' }; }
    try {
      var cs = lease.controller.getStatus();
      return {
        ready: !!(cs && cs.ready !== false),
        pendingCount: (cs && cs.pendingCount) || 0,
        reason: (cs && cs.reason) ? String(cs.reason) : ''
      };
    } catch (e) {
      return { ready: false, reason: e && e.message ? e.message : String(e) };
    }
  }
  function ready() {
    return !disposed && state.phase === 'ready' && !!lease && !!lease.controller && controllerStatus().ready;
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
  function getNarrativeThreads() {
    var d = getData();
    return (d && d.narrative && d.narrative.threads && typeof d.narrative.threads === 'object') ? d.narrative.threads : {};
  }
  function getVisualCharacters() {
    var d = getData();
    return (d && d.visual && d.visual.characters) ? d.visual.characters : {};
  }
  function getVisualOutfits() {
    var d = getData();
    var raw = (d && d.visual && d.visual.outfits && typeof d.visual.outfits === 'object') ? d.visual.outfits : {};
    var out = {};
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var item = raw[k];
      if (!item || typeof item !== 'object') { continue; }
      out[k] = Object.assign({}, item, { id: k });
    }
    return out;
  }
  function svNormFolders(arr) {
    var out = [], seen = Object.create(null);
    if (!Array.isArray(arr)) { return out; }
    for (var i = 0; i < arr.length; i++) {
      var nm = svTrim(arr[i]);
      if (!nm || seen[nm]) { continue; }
      seen[nm] = 1;
      out.push(nm);
    }
    return out;
  }
  function getVisualFolders() {
    var d = getData();
    var f = (d && d.visual && d.visual.folders && typeof d.visual.folders === 'object') ? d.visual.folders : {};
    return {
      characters: svNormFolders(f.characters),
      outfits: svNormFolders(f.outfits)
    };
  }
  async function createVisualFolder(kind, name) {
    var k = kind === 'outfits' ? 'outfits' : 'characters';
    var nm = svTrim(name);
    if (!nm) { return getVisualFolders()[k]; }
    var cur = getVisualFolders()[k];
    if (cur.indexOf(nm) >= 0) { return cur; }
    var next = cur.concat([nm]);
    var setMap = {};
    setMap['visual.folders.' + k] = next;
    await submitOps({ $set: setMap });
    return next;
  }
  async function renameVisualFolder(kind, oldName, newName) {
    var k = kind === 'outfits' ? 'outfits' : 'characters';
    var from = svTrim(oldName);
    var to = svTrim(newName);
    if (!from || !to || from === to) { return getVisualFolders()[k]; }
    var cur = getVisualFolders()[k];
    var next = svNormFolders(cur.map(function (x) { return x === from ? to : x; }).concat([to]));
    var setMap = {};
    setMap['visual.folders.' + k] = next;
    var items = k === 'outfits' ? getVisualOutfits() : getVisualCharacters();
    var ids = Object.keys(items);
    for (var i = 0; i < ids.length; i++) {
      var it = items[ids[i]];
      if (it && svTrim(it.folder) === from) {
        setMap['visual.' + k + '.' + ids[i]] = Object.assign({}, it, { folder: to });
      }
    }
    await submitOps({ $set: setMap });
    return next;
  }
  async function deleteVisualFolder(kind, name) {
    var k = kind === 'outfits' ? 'outfits' : 'characters';
    var target = svTrim(name);
    if (!target) { return getVisualFolders()[k]; }
    var next = getVisualFolders()[k].filter(function (x) { return x !== target; });
    var setMap = {};
    setMap['visual.folders.' + k] = next;
    var items = k === 'outfits' ? getVisualOutfits() : getVisualCharacters();
    var ids = Object.keys(items);
    for (var i = 0; i < ids.length; i++) {
      var it = items[ids[i]];
      if (it && svTrim(it.folder) === target) {
        setMap['visual.' + k + '.' + ids[i]] = Object.assign({}, it, { folder: '' });
      }
    }
    await submitOps({ $set: setMap });
    return next;
  }
  async function upsertOutfit(outfitId, outfit) {
    var id = svTrim(outfitId).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { throw new Error('衣服 ID 不能为空'); }
    if (!outfit || typeof outfit !== 'object') { return id; }
    var payload = {};
    payload['visual.outfits.' + id] = Object.assign({}, outfit, { id: id });
    await submitOps({ $set: payload });
    return id;
  }
  async function removeOutfit(outfitId) {
    var target = svTrim(outfitId);
    if (!target) { return; }
    var d = getData();
    var raw = (d && d.visual && d.visual.outfits && typeof d.visual.outfits === 'object') ? d.visual.outfits : {};
    var realKey = Object.prototype.hasOwnProperty.call(raw, target) ? target : '';
    if (!realKey) {
      var keys = Object.keys(raw);
      for (var i = 0; i < keys.length; i++) {
        var it = raw[keys[i]];
        if (it && typeof it === 'object' && svTrim(it.id) === target) { realKey = keys[i]; break; }
      }
    }
    if (!realKey) { return; }
    var chars = getVisualCharacters();
    var cids = Object.keys(chars);
    var clearMap = {};
    for (var j = 0; j < cids.length; j++) {
      var cid = cids[j];
      var ch = chars[cid];
      var aid = ch && typeof ch === 'object' ? svTrim(ch.activeOutfitId) : '';
      if (aid && (aid === realKey || aid === target)) {
        clearMap['visual.characters.' + cid + '.activeOutfitId'] = '';
      }
    }
    var op = { $unset: ['visual.outfits.' + realKey] };
    if (Object.keys(clearMap).length) { op.$set = clearMap; }
    await submitOps(op);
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
  // 酒馆会在取到写锁前就复制聊天。若旧快照正在排队，等它保存后再同步已确认的插图版本。
  async function settleImageSave(guard) {
    var ctrl = lease && lease.controller;
    if (!ctrl || !ctrl.adapter || !ctrl.adapter.syncVariables || !ctrl.runtime) { return; }
    var head = ctrl.runtime.headId;
    var chatId = ctrl.getStatus().chatId;
    var locks = host.navigator && host.navigator.locks;
    if (locks && locks.query) {
      var name = 'solve-kernel:' + chatId;
      var snapshot = await locks.query();
      if (!snapshot.held.concat(snapshot.pending).some(function (lock) { return lock.name === name; })) { return; }
      await locks.request(name, function () { });
    }
    guard();
    if (disposed || !lease || lease.controller !== ctrl || ctrl.runtime.headId !== head ||
        ctrl.getStatus().pendingCount || ctrl.getStatus().chatId !== chatId) {
      throw new Error('插图保存期间聊天或变量已改变，已停止清理旧图');
    }
    await ctrl.adapter.syncVariables(ctrl.runtime.archive, head);
    guard();
  }
  async function recoverPending(floorKey, guard) {
    var ctrl = lease && lease.controller;
    if (!ctrl || !ctrl.getStatus || !ctrl.getStatus().pendingCount) { return null; }
    try {
      return await recoverKamiPending(ctrl, floorKey, function (draft) {
        guard();
        if (disposed || !lease || lease.controller !== ctrl) { throw new Error('聊天已切换，已停止恢复草稿'); }
        var ctx = host.SillyTavern.getContext();
        var row = ctx.chat.find(function (m) { return m.extra && m.extra.kami && m.extra.kami.messageId === draft.binding.messageId; });
        if (ctx.chatId !== draft.binding.chatId || !row || row.extra.kami.swipeId !== draft.binding.swipeId ||
            (typeof draft.text === 'string' && row.mes !== draft.text)) {
          throw new Error('草稿所属回复已改变，请切回原聊天和候选再试');
        }
      });
    } finally { notify(); }
  }
  async function submitOps(ops, opts) {
    if (!ready()) { throw new Error('SOLVE 内核未就绪：' + (status().error || state.phase)); }
    var ctx = host.SillyTavern && host.SillyTavern.getContext ? host.SillyTavern.getContext() : null;
    var hasAssistant = false;
    if (ctx && Array.isArray(ctx.chat)) {
      for (var ci = ctx.chat.length - 1; ci >= 0; ci--) {
        var cm = ctx.chat[ci];
        if (cm && !cm.is_user && !cm.is_system) { hasAssistant = true; break; }
      }
    }
    if (!hasAssistant) { throw new Error('当前聊天尚无 AI 回复，无法写入聊天变量'); }
    var atomic = !!(opts && typeof opts === 'object' && opts.atomic === true);
    var batch = Array.isArray(ops) ? (ops.length === 1 ? ops[0] : (atomic ? { $group: ops } : ops)) : ops;
    await lease.controller.submit(batch);
    var postSt = controllerStatus();
    if (!postSt.ready) {
      notify();
      throw new Error('SOLVE 写入后状态未对齐：' + (postSt.reason || '历史存在分叉'));
    }
    notify();
  }
  async function setFloorImagetags(floorKey, items) {
    var obj = {};
    obj['imagetags.' + floorKey] = { items: Array.isArray(items) ? items : [] };
    await submitOps({ $set: obj });
  }
  async function upsertCharacter(charId, narrative, visual) {
    var id = svTrim(charId).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { throw new Error('角色 ID 不能为空'); }
    var payload = {};
    if (narrative && typeof narrative === 'object') { payload['narrative.characters.' + id] = narrative; }
    if (visual && typeof visual === 'object') { payload['visual.characters.' + id] = visual; }
    if (!Object.keys(payload).length) { return id; }
    await submitOps({ $set: payload });
    return id;
  }
  async function removeCharacter(charId) {
    var id = svTrim(charId);
    if (!id) { return; }
    var narr = getNarrativeCharacters();
    var vis = getVisualCharacters();
    var unsets = [];
    if (Object.prototype.hasOwnProperty.call(narr, id)) { unsets.push('narrative.characters.' + id); }
    if (Object.prototype.hasOwnProperty.call(vis, id)) { unsets.push('visual.characters.' + id); }
    if (!unsets.length) { return; }
    await submitOps({ $unset: unsets });
  }
  function formatNarrativeContext() {
    if (!ready()) { return ''; }
    return formatKamiNarrativeContext(getNarrativeCharacters());
  }
  async function upsertThread(threadId, patch) {
    var id = svTrim(threadId).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { throw new Error('暗线 ID 不能为空'); }
    var existing = getNarrativeThreads()[id] || null;
    var next = svNormThreadObj(patch, existing);
    if (!next.title) { throw new Error('暗线标题不能为空'); }
    var payload = {};
    payload['narrative.threads.' + id] = next;
    await submitOps({ $set: payload });
    return id;
  }
  async function stepThread(threadId, delta) {
    var id = svTrim(threadId);
    if (!id) { return; }
    var existing = getNarrativeThreads()[id];
    if (!existing || typeof existing !== 'object') { return; }
    var norm = svNormThreadObj(existing, null);
    var d = Number(delta);
    if (!Number.isFinite(d) || d === 0) { return; }
    var nextProg = Math.max(0, Math.min(norm.maxSteps, norm.progress + Math.round(d)));
    if (nextProg === norm.progress) { return; }
    var payload = {};
    payload['narrative.threads.' + id + '.progress'] = nextProg;
    await submitOps({ $set: payload });
  }
  async function removeThread(threadId) {
    var id = svTrim(threadId);
    if (!id) { return; }
    var threads = getNarrativeThreads();
    if (!Object.prototype.hasOwnProperty.call(threads, id)) { return; }
    await submitOps({ $unset: ['narrative.threads.' + id] });
  }
  function formatThreadsContext() {
    if (!ready()) { return ''; }
    return formatKamiThreadsContext(getNarrativeThreads());
  }
  function status() {
    var chatId = '', sessionPhase = state.phase, sessionErr = '';
    var st = sessionStatus();
    if (st) {
      chatId = st.chatId || '';
      if (st.phase) { sessionPhase = String(st.phase); }
      if (st.phase && st.phase !== 'ready' && st.reason) { sessionErr = String(st.reason); }
    }
    var cs = (state.phase === 'ready' && lease && lease.controller) ? controllerStatus() : null;
    var dirty = !!(cs && !cs.ready);
    return {
      phase: state.phase,
      sessionPhase: sessionPhase,
      mode: state.mode,
      version: state.version,
      error: state.error || (dirty ? (cs.reason || 'SOLVE 历史状态未对齐') : '') || sessionErr,
      dirty: dirty,
      pendingCount: (cs && cs.pendingCount) || 0,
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
    parseOperations: function (text) { return host[KAMI_KERNEL_REG_KEY].engine.parseOperations(text); },
    ready: ready,
    status: status,
    getNarrativeCharacters: getNarrativeCharacters,
    getVisualCharacters: getVisualCharacters,
    getVisualOutfits: getVisualOutfits,
    getVisualFolders: getVisualFolders,
    createVisualFolder: createVisualFolder,
    renameVisualFolder: renameVisualFolder,
    deleteVisualFolder: deleteVisualFolder,
    getAllCharacters: getAllCharacters,
    getFloorImagetags: getFloorImagetags,
    setFloorImagetags: setFloorImagetags,
    upsertCharacter: upsertCharacter,
    removeCharacter: removeCharacter,
    upsertOutfit: upsertOutfit,
    removeOutfit: removeOutfit,
    submitOps: submitOps,
    recoverPending: recoverPending,
    settleImageSave: settleImageSave,
    getNarrativeThreads: getNarrativeThreads,
    upsertThread: upsertThread,
    stepThread: stepThread,
    removeThread: removeThread,
    formatNarrativeContext: formatNarrativeContext,
    formatThreadsContext: formatThreadsContext,
    subscribe: subscribe,
    dispose: dispose
  };
}
