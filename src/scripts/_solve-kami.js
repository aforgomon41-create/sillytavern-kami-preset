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

export var KAMI_SOLVE_SCHEMA_VERSION = 3;

var KAMI_SCENE_FIELD_MAP = [
  ['calendar', '历法'],
  ['year', '年'],
  ['month', '月'],
  ['day', '日'],
  ['weekday', '星期'],
  ['festival', '节日'],
  ['hour', '时'],
  ['minute', '分'],
  ['region', '区域'],
  ['place', '地点'],
  ['weather', '天气'],
  ['temperature', '温度']
];
var KAMI_NARR_FIELDS = [
  'role', 'tier', 'status', 'ageGender', 'appearanceText', 'personality',
  'background', 'relationships', 'speech', 'motivation', 'nsfwModel', 'nsfwTraits'
];
var KAMI_VIS_FIELDS = [
  'kind', 'nameTag', 'copyright', 'useDefaultOutfit', 'traits',
  'activeOutfitId', 'outfitOverride', 'base', 'wardrobe', 'outfits', 'defaultUc'
];
var KAMI_SHARED_CHAR_FIELDS = ['name', 'aliases', 'folder'];

function svEmptyScene() {
  return {
    calendar: '', year: '', month: '', day: '', weekday: '', festival: '',
    hour: '', minute: '', region: '', place: '', weather: '', temperature: ''
  };
}
function svIsObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function svClone(v) {
  if (v === null || v === undefined || typeof v !== 'object') { return v; }
  try { return JSON.parse(JSON.stringify(v)); } catch (e) { return Array.isArray(v) ? v.slice() : Object.assign({}, v); }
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
function svCleanSceneVal(v) {
  if (v === undefined || v === null) { return ''; }
  if (typeof v === 'number') { return Number.isFinite(v) ? String(v) : ''; }
  if (typeof v === 'string') { return v.trim().slice(0, 80); }
  return '';
}
export function normalizeSceneState(raw, prev) {
  var out = svEmptyScene();
  if (svIsObj(prev)) {
    for (var p = 0; p < KAMI_SCENE_FIELD_MAP.length; p++) {
      var pk = KAMI_SCENE_FIELD_MAP[p][0];
      if (prev[pk] !== undefined) { out[pk] = svCleanSceneVal(prev[pk]); }
    }
  }
  if (!svIsObj(raw)) { return out; }
  for (var i = 0; i < KAMI_SCENE_FIELD_MAP.length; i++) {
    var en = KAMI_SCENE_FIELD_MAP[i][0];
    var cn = KAMI_SCENE_FIELD_MAP[i][1];
    if (Object.prototype.hasOwnProperty.call(raw, cn)) { out[en] = svCleanSceneVal(raw[cn]); }
    else if (Object.prototype.hasOwnProperty.call(raw, en)) { out[en] = svCleanSceneVal(raw[en]); }
  }
  return out;
}
function svSceneHasAny(s) {
  if (!svIsObj(s)) { return false; }
  for (var i = 0; i < KAMI_SCENE_FIELD_MAP.length; i++) {
    if (svTrim(s[KAMI_SCENE_FIELD_MAP[i][0]])) { return true; }
  }
  return false;
}
export function formatKamiSceneContext(sceneObj) {
  if (!svIsObj(sceneObj)) { return ''; }
  var norm = normalizeSceneState(sceneObj, null);
  if (!svSceneHasAny(norm)) { return ''; }
  var lines = ['<kami_scene_state>'];
  for (var i = 0; i < KAMI_SCENE_FIELD_MAP.length; i++) {
    var en = KAMI_SCENE_FIELD_MAP[i][0];
    var cn = KAMI_SCENE_FIELD_MAP[i][1];
    var val = svTrim(norm[en]);
    if (val) { lines.push('- ' + cn + '：' + val); }
  }
  lines.push('</kami_scene_state>');
  return lines.length > 2 ? lines.join('\n') : '';
}

export function buildKamiSolveDefinition(z) {
  /* SOLVE schema v3 演化契约：
   * 1) z.record(...) 内部对象字段必须使用 .optional().default(...)：SOLVE storedProjection 会剥离外层 .default(...)
   *    但保留 .optional()，这样旧聊天平滑迁移时缺少新字段仍能通过 validateStored，新写入时仍自动补全默认值。
   * 2) 零损耗迁移红线：旧顶层 narrative / visual 保留为纯 .optional()（不加 .default()）只读兼容槽位，
   *    防止 SOLVE adopt.ts compatibleAdoption 丢弃未声明的旧顶层键；首次写入时通过 buildV2ToV3MigrationOps 原子迁移并 $unset。
   * 3) 后续若仅为既有对象新增可选属性，依赖 .passthrough() 即可持久化；顶层结构变化需递增 meta.schemaVersion。 */
  var makeNarrShape = function () {
    return {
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
    };
  };
  var makeVisShape = function () {
    return {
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
    };
  };
  var defaultNarr = {
    role: '', tier: '配角', status: '', ageGender: '', appearanceText: '',
    personality: '', background: '', relationships: '', speech: '',
    motivation: '', nsfwModel: '', nsfwTraits: ''
  };
  var defaultVis = {
    kind: 'oc', nameTag: '', copyright: '', useDefaultOutfit: false, traits: {},
    activeOutfitId: '', outfitOverride: { add: [], remove: [] },
    base: '', wardrobe: '', outfits: {}, defaultUc: []
  };
  var narrativeCharFields = z.object(makeNarrShape()).passthrough();
  var visualCharFields = z.object(makeVisShape()).passthrough();
  var unifiedChar = z.object({
    name: z.string().optional().default(''),
    aliases: z.array(z.string()).optional().default([]),
    folder: z.string().optional().default(''),
    narrative: narrativeCharFields.optional().default(defaultNarr),
    visual: visualCharFields.optional().default(defaultVis)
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
  var sceneStr = function () { return z.string().optional().default(''); };
  var sceneFlex = function () { return z.union([z.string(), z.number()]).optional().default(''); };
  var sceneState = z.object({
    calendar: sceneStr(), year: sceneFlex(), month: sceneFlex(), day: sceneFlex(),
    weekday: sceneStr(), festival: sceneStr(), hour: sceneFlex(), minute: sceneFlex(),
    region: sceneStr(), place: sceneStr(), weather: sceneStr(), temperature: sceneFlex()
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
  var visualFoldersOpt = z.object({
    characters: z.array(z.string()).optional(),
    outfits: z.array(z.string()).optional()
  }).passthrough();
  var legacyNarrativeChar = z.object(Object.assign({ name: z.string().optional().default('') }, makeNarrShape())).passthrough();
  var legacyVisualChar = z.object(Object.assign({
    name: z.string().optional().default(''),
    folder: z.string().optional().default(''),
    aliases: z.array(z.string()).optional().default([])
  }, makeVisShape())).passthrough();
  return {
    id: 'kami-state-v1',
    version: '1.0.0',
    schema: z.object({
      meta: z.object({
        schemaVersion: z.number().default(KAMI_SOLVE_SCHEMA_VERSION)
      }).passthrough().default({ schemaVersion: KAMI_SOLVE_SCHEMA_VERSION }),
      characters: z.record(z.string(), unifiedChar).default({}),
      threads: z.record(z.string(), narrativeThread).default({}),
      scene: z.object({
        current: sceneState.optional().default(svEmptyScene()),
        floors: z.record(z.string(), sceneState).optional().default({})
      }).passthrough().default({ current: svEmptyScene(), floors: {} }),
      outfits: z.record(z.string(), visualOutfit).default({}),
      folders: visualFolders,
      imagetags: z.record(z.string(), z.object({
        items: z.array(z.any()).optional().default([])
      }).passthrough()).default({}),
      /* 仅用于兼容读取并无损迁移 v2 旧聊天（严禁加 .default()，新聊天 initialData 不含这两项） */
      narrative: z.object({
        characters: z.record(z.string(), legacyNarrativeChar).optional(),
        threads: z.record(z.string(), narrativeThread).optional()
      }).passthrough().optional(),
      visual: z.object({
        characters: z.record(z.string(), legacyVisualChar).optional(),
        outfits: z.record(z.string(), visualOutfit).optional(),
        folders: visualFoldersOpt.optional()
      }).passthrough().optional()
    }),
    internal: ['meta', 'outfits', 'folders', 'imagetags', 'visual'],
    initialData: {
      meta: { schemaVersion: KAMI_SOLVE_SCHEMA_VERSION },
      characters: {},
      threads: {},
      scene: { current: svEmptyScene(), floors: {} },
      outfits: {},
      folders: { characters: [], outfits: [] },
      imagetags: {}
    }
  };
}

function svPickFields(src, keys) {
  var out = {};
  if (!svIsObj(src)) { return out; }
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined) {
      out[k] = svClone(src[k]);
    }
  }
  return out;
}
function svHasAnyKey(obj, keys) {
  if (!svIsObj(obj)) { return false; }
  for (var i = 0; i < keys.length; i++) {
    var v = obj[keys[i]];
    if (v === undefined || v === null || v === '') { continue; }
    if (Array.isArray(v) && !v.length) { continue; }
    if (svIsObj(v) && !Object.keys(v).length) { continue; }
    return true;
  }
  return false;
}
function svMergeNonEmpty(base, overlay) {
  var out = svClone(svIsObj(base) ? base : {});
  if (!svIsObj(overlay)) { return out; }
  var keys = Object.keys(overlay);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var v = overlay[k];
    if (v === undefined) { continue; }
    if (svIsObj(v) && svIsObj(out[k])) {
      out[k] = svMergeNonEmpty(out[k], v);
    } else if (out[k] === undefined || out[k] === '' || out[k] === null || (Array.isArray(out[k]) && !out[k].length)) {
      out[k] = svClone(v);
    } else if (k === 'name' && !svTrim(out[k]) && svTrim(v)) {
      out[k] = svClone(v);
    }
  }
  return out;
}
function svBuildUnifiedCharRecord(id, v3Rec, legacyNarr, legacyVis) {
  var rec = svIsObj(v3Rec) ? svClone(v3Rec) : {};
  var narr = svIsObj(rec.narrative) ? svClone(rec.narrative) : {};
  var vis = svIsObj(rec.visual) ? svClone(rec.visual) : {};
  var name = svTrim(rec.name);
  var aliases = Array.isArray(rec.aliases) ? svClone(rec.aliases) : [];
  var folder = svTrim(rec.folder);
  if (svIsObj(legacyNarr)) {
    if (!name && svTrim(legacyNarr.name)) { name = svTrim(legacyNarr.name); }
    narr = svMergeNonEmpty(narr, svPickFields(legacyNarr, KAMI_NARR_FIELDS));
    var lnKeys = Object.keys(legacyNarr);
    for (var ni = 0; ni < lnKeys.length; ni++) {
      var nk = lnKeys[ni];
      if (nk === 'name' || KAMI_NARR_FIELDS.indexOf(nk) >= 0) { continue; }
      if (narr[nk] === undefined) { narr[nk] = svClone(legacyNarr[nk]); }
    }
  }
  if (svIsObj(legacyVis)) {
    if (!name && svTrim(legacyVis.name)) { name = svTrim(legacyVis.name); }
    if (!aliases.length && Array.isArray(legacyVis.aliases)) { aliases = svClone(legacyVis.aliases); }
    if (!folder && svTrim(legacyVis.folder)) { folder = svTrim(legacyVis.folder); }
    vis = svMergeNonEmpty(vis, svPickFields(legacyVis, KAMI_VIS_FIELDS));
    var lvKeys = Object.keys(legacyVis);
    for (var vi = 0; vi < lvKeys.length; vi++) {
      var vk = lvKeys[vi];
      if (KAMI_SHARED_CHAR_FIELDS.indexOf(vk) >= 0 || KAMI_VIS_FIELDS.indexOf(vk) >= 0) { continue; }
      if (vis[vk] === undefined) { vis[vk] = svClone(legacyVis[vk]); }
    }
  }
  return {
    id: id,
    name: name,
    aliases: aliases,
    folder: folder,
    narrative: Object.keys(narr).length ? narr : null,
    visual: Object.keys(vis).length ? vis : null
  };
}
function svMergeUnifiedCharactersMap(data) {
  var out = {};
  if (!svIsObj(data)) { return out; }
  var v3Chars = svIsObj(data.characters) ? data.characters : {};
  var legNarr = (svIsObj(data.narrative) && svIsObj(data.narrative.characters)) ? data.narrative.characters : {};
  var legVis = (svIsObj(data.visual) && svIsObj(data.visual.characters)) ? data.visual.characters : {};
  var idByName = Object.create(null);
  function regName(id, nm) {
    var k = svTrim(nm).toLowerCase();
    if (k && !idByName[k]) { idByName[k] = id; }
  }
  var v3Ids = Object.keys(v3Chars);
  for (var a = 0; a < v3Ids.length; a++) {
    var vid = v3Ids[a];
    if (svIsObj(v3Chars[vid])) { regName(vid, v3Chars[vid].name); }
  }
  var lnIds = Object.keys(legNarr);
  for (var b = 0; b < lnIds.length; b++) {
    var nid = lnIds[b];
    if (svIsObj(legNarr[nid])) { regName(nid, legNarr[nid].name); }
  }
  var targetOfVis = Object.create(null);
  var lvIds = Object.keys(legVis);
  for (var c = 0; c < lvIds.length; c++) {
    var oldVid = lvIds[c];
    var vObj = legVis[oldVid];
    if (Object.prototype.hasOwnProperty.call(v3Chars, oldVid) || Object.prototype.hasOwnProperty.call(legNarr, oldVid)) {
      targetOfVis[oldVid] = oldVid;
    } else {
      var match = vObj && svTrim(vObj.name) ? idByName[svTrim(vObj.name).toLowerCase()] : '';
      targetOfVis[oldVid] = match || oldVid;
    }
  }
  var allIds = Object.create(null);
  for (var i = 0; i < v3Ids.length; i++) { allIds[v3Ids[i]] = 1; }
  for (var j = 0; j < lnIds.length; j++) { allIds[lnIds[j]] = 1; }
  for (var k = 0; k < lvIds.length; k++) { allIds[targetOfVis[lvIds[k]]] = 1; }
  var visByTarget = Object.create(null);
  for (var m = 0; m < lvIds.length; m++) {
    var srcId = lvIds[m];
    var dstId = targetOfVis[srcId];
    visByTarget[dstId] = visByTarget[dstId] ? svMergeNonEmpty(visByTarget[dstId], legVis[srcId]) : legVis[srcId];
  }
  var keys = Object.keys(allIds);
  for (var q = 0; q < keys.length; q++) {
    var cid = keys[q];
    out[cid] = svBuildUnifiedCharRecord(cid, v3Chars[cid], legNarr[cid], visByTarget[cid]);
  }
  return out;
}
function svMergeThreadsMap(data) {
  var out = {};
  if (!svIsObj(data)) { return out; }
  var leg = (svIsObj(data.narrative) && svIsObj(data.narrative.threads)) ? data.narrative.threads : {};
  var cur = svIsObj(data.threads) ? data.threads : {};
  var lKeys = Object.keys(leg);
  for (var i = 0; i < lKeys.length; i++) {
    if (svIsObj(leg[lKeys[i]])) { out[lKeys[i]] = svClone(leg[lKeys[i]]); }
  }
  var cKeys = Object.keys(cur);
  for (var j = 0; j < cKeys.length; j++) {
    if (svIsObj(cur[cKeys[j]])) { out[cKeys[j]] = svClone(cur[cKeys[j]]); }
  }
  return out;
}
function svMergeOutfitsMap(data) {
  var out = {};
  if (!svIsObj(data)) { return out; }
  var leg = (svIsObj(data.visual) && svIsObj(data.visual.outfits)) ? data.visual.outfits : {};
  var cur = svIsObj(data.outfits) ? data.outfits : {};
  var lKeys = Object.keys(leg);
  for (var i = 0; i < lKeys.length; i++) {
    var lk = lKeys[i];
    if (svIsObj(leg[lk])) { out[lk] = Object.assign(svClone(leg[lk]), { id: lk }); }
  }
  var cKeys = Object.keys(cur);
  for (var j = 0; j < cKeys.length; j++) {
    var ck = cKeys[j];
    if (svIsObj(cur[ck])) { out[ck] = Object.assign(svClone(cur[ck]), { id: ck }); }
  }
  return out;
}
function svMergeFoldersObj(data) {
  var lf = (svIsObj(data) && svIsObj(data.visual) && svIsObj(data.visual.folders)) ? data.visual.folders : {};
  var cf = (svIsObj(data) && svIsObj(data.folders)) ? data.folders : {};
  return {
    characters: svNormFolders((Array.isArray(cf.characters) ? cf.characters : []).concat(Array.isArray(lf.characters) ? lf.characters : [])),
    outfits: svNormFolders((Array.isArray(cf.outfits) ? cf.outfits : []).concat(Array.isArray(lf.outfits) ? lf.outfits : []))
  };
}

export function hasLegacyV2Data(data) {
  if (!svIsObj(data)) { return false; }
  if (Object.prototype.hasOwnProperty.call(data, 'narrative') && svIsObj(data.narrative)) {
    if (svIsObj(data.narrative.characters) && Object.keys(data.narrative.characters).length) { return true; }
    if (svIsObj(data.narrative.threads) && Object.keys(data.narrative.threads).length) { return true; }
    if (Object.keys(data.narrative).length) { return true; }
  }
  if (Object.prototype.hasOwnProperty.call(data, 'visual') && svIsObj(data.visual)) {
    if (svIsObj(data.visual.characters) && Object.keys(data.visual.characters).length) { return true; }
    if (svIsObj(data.visual.outfits) && Object.keys(data.visual.outfits).length) { return true; }
    if (svIsObj(data.visual.folders)) {
      if ((Array.isArray(data.visual.folders.characters) && data.visual.folders.characters.length)
        || (Array.isArray(data.visual.folders.outfits) && data.visual.folders.outfits.length)) { return true; }
    }
    if (Object.keys(data.visual).length) { return true; }
  }
  return false;
}

export function buildV2ToV3MigrationOps(data) {
  if (!svIsObj(data)) { return []; }
  var hasNarr = Object.prototype.hasOwnProperty.call(data, 'narrative') && data.narrative !== undefined;
  var hasVis = Object.prototype.hasOwnProperty.call(data, 'visual') && data.visual !== undefined;
  var curVer = (svIsObj(data.meta) && typeof data.meta.schemaVersion === 'number') ? data.meta.schemaVersion : 0;
  if (!hasNarr && !hasVis && curVer >= KAMI_SOLVE_SCHEMA_VERSION) { return []; }
  var setMap = { 'meta.schemaVersion': KAMI_SOLVE_SCHEMA_VERSION };
  var chars = svMergeUnifiedCharactersMap(data);
  var cIds = Object.keys(chars);
  for (var i = 0; i < cIds.length; i++) {
    var cid = cIds[i];
    var u = chars[cid];
    setMap['characters.' + cid] = {
      name: u.name || '',
      aliases: Array.isArray(u.aliases) ? u.aliases : [],
      folder: u.folder || '',
      narrative: u.narrative || {},
      visual: u.visual || {}
    };
  }
  var threads = svMergeThreadsMap(data);
  var tIds = Object.keys(threads);
  for (var j = 0; j < tIds.length; j++) {
    setMap['threads.' + tIds[j]] = threads[tIds[j]];
  }
  var outfits = svMergeOutfitsMap(data);
  var oIds = Object.keys(outfits);
  for (var k = 0; k < oIds.length; k++) {
    setMap['outfits.' + oIds[k]] = outfits[oIds[k]];
  }
  var folders = svMergeFoldersObj(data);
  if (folders.characters.length || folders.outfits.length) {
    setMap['folders.characters'] = folders.characters;
    setMap['folders.outfits'] = folders.outfits;
  }
  var unsets = [];
  if (hasNarr) { unsets.push('narrative'); }
  if (hasVis) { unsets.push('visual'); }
  var ops = [{ $set: setMap }];
  if (unsets.length) { ops.push({ $unset: unsets }); }
  return ops;
}

function svNormPathStr(rawPath) {
  var p = svTrim(rawPath);
  if (p.charAt(0) === '/') { p = p.slice(1).replace(/\//g, '.'); }
  return p;
}
function svRewriteSinglePath(rawPath) {
  var p = svNormPathStr(rawPath);
  if (p === 'narrative.threads') { return 'threads'; }
  if (p.indexOf('narrative.threads.') === 0) { return 'threads.' + p.slice(18); }
  if (p === 'visual.outfits') { return 'outfits'; }
  if (p.indexOf('visual.outfits.') === 0) { return 'outfits.' + p.slice(15); }
  if (p === 'visual.folders') { return 'folders'; }
  if (p.indexOf('visual.folders.') === 0) { return 'folders.' + p.slice(15); }
  if (p.indexOf('narrative.characters.') === 0) {
    var nRest = p.slice(21);
    var nDot = nRest.indexOf('.');
    if (nDot < 0) { return 'characters.' + nRest + '.narrative'; }
    var nId = nRest.slice(0, nDot);
    var nSub = nRest.slice(nDot + 1);
    if (nSub === 'name') { return 'characters.' + nId + '.name'; }
    return 'characters.' + nId + '.narrative.' + nSub;
  }
  if (p.indexOf('visual.characters.') === 0) {
    var vRest = p.slice(18);
    var vDot = vRest.indexOf('.');
    if (vDot < 0) { return 'characters.' + vRest + '.visual'; }
    var vId = vRest.slice(0, vDot);
    var vSub = vRest.slice(vDot + 1);
    if (KAMI_SHARED_CHAR_FIELDS.indexOf(vSub) >= 0) { return 'characters.' + vId + '.' + vSub; }
    return 'characters.' + vId + '.visual.' + vSub;
  }
  return p;
}
function svExpandLegacySetEntry(setMap, rawKey, val) {
  var key = svNormPathStr(rawKey);
  if (key === 'narrative' && svIsObj(val)) {
    if (svIsObj(val.characters)) {
      var nIds = Object.keys(val.characters);
      for (var i = 0; i < nIds.length; i++) {
        svExpandLegacySetEntry(setMap, 'narrative.characters.' + nIds[i], val.characters[nIds[i]]);
      }
    }
    if (svIsObj(val.threads)) {
      var tIds = Object.keys(val.threads);
      for (var j = 0; j < tIds.length; j++) {
        setMap['threads.' + tIds[j]] = val.threads[tIds[j]];
      }
    }
    return;
  }
  if (key === 'visual' && svIsObj(val)) {
    if (svIsObj(val.characters)) {
      var vIds = Object.keys(val.characters);
      for (var vi = 0; vi < vIds.length; vi++) {
        svExpandLegacySetEntry(setMap, 'visual.characters.' + vIds[vi], val.characters[vIds[vi]]);
      }
    }
    if (svIsObj(val.outfits)) {
      var oIds = Object.keys(val.outfits);
      for (var oi = 0; oi < oIds.length; oi++) {
        setMap['outfits.' + oIds[oi]] = val.outfits[oIds[oi]];
      }
    }
    if (svIsObj(val.folders)) {
      var fKeys = Object.keys(val.folders);
      for (var fi = 0; fi < fKeys.length; fi++) {
        setMap['folders.' + fKeys[fi]] = val.folders[fKeys[fi]];
      }
    }
    return;
  }
  if (key.indexOf('narrative.characters.') === 0) {
    var nRest = key.slice(21);
    if (nRest.indexOf('.') < 0 && svIsObj(val)) {
      var nKeys = Object.keys(val);
      for (var nk = 0; nk < nKeys.length; nk++) {
        var nf = nKeys[nk];
        if (nf === 'name') { setMap['characters.' + nRest + '.name'] = val[nf]; }
        else { setMap['characters.' + nRest + '.narrative.' + nf] = val[nf]; }
      }
      return;
    }
  }
  if (key.indexOf('visual.characters.') === 0) {
    var vRest = key.slice(18);
    if (vRest.indexOf('.') < 0 && svIsObj(val)) {
      var vKeys = Object.keys(val);
      for (var vk = 0; vk < vKeys.length; vk++) {
        var vf = vKeys[vk];
        if (KAMI_SHARED_CHAR_FIELDS.indexOf(vf) >= 0) { setMap['characters.' + vRest + '.' + vf] = val[vf]; }
        else { setMap['characters.' + vRest + '.visual.' + vf] = val[vf]; }
      }
      return;
    }
  }
  setMap[svRewriteSinglePath(key)] = val;
}
function svRewriteSingleOp(op) {
  if (!svIsObj(op)) { return op; }
  var out = {};
  var keys = Object.keys(op);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var v = op[k];
    if (k === '$group' && Array.isArray(v)) {
      out.$group = v.map(svRewriteSingleOp);
    } else if (k === '$set' && svIsObj(v)) {
      var nextSet = {};
      var sk = Object.keys(v);
      for (var si = 0; si < sk.length; si++) { svExpandLegacySetEntry(nextSet, sk[si], v[sk[si]]); }
      out.$set = nextSet;
    } else if ((k === '$push' || k === '$pull' || k === '$inc') && svIsObj(v)) {
      var nextMap = {};
      var mk = Object.keys(v);
      for (var mi = 0; mi < mk.length; mi++) { nextMap[svRewriteSinglePath(mk[mi])] = v[mk[mi]]; }
      out[k] = nextMap;
    } else if (k === '$unset') {
      var arr = Array.isArray(v) ? v : (typeof v === 'string' ? [v] : []);
      var hasNarrChar = Object.create(null);
      var hasVisChar = Object.create(null);
      for (var ui = 0; ui < arr.length; ui++) {
        var up = svNormPathStr(arr[ui]);
        if (up.indexOf('narrative.characters.') === 0 && up.slice(21).indexOf('.') < 0) { hasNarrChar[up.slice(21)] = 1; }
        if (up.indexOf('visual.characters.') === 0 && up.slice(18).indexOf('.') < 0) { hasVisChar[up.slice(18)] = 1; }
      }
      var nextUnset = [];
      var seenU = Object.create(null);
      for (var uj = 0; uj < arr.length; uj++) {
        var rp = svNormPathStr(arr[uj]);
        var mapped = rp;
        if (rp.indexOf('narrative.characters.') === 0 && rp.slice(21).indexOf('.') < 0 && hasVisChar[rp.slice(21)]) {
          mapped = 'characters.' + rp.slice(21);
        } else if (rp.indexOf('visual.characters.') === 0 && rp.slice(18).indexOf('.') < 0 && hasNarrChar[rp.slice(18)]) {
          mapped = 'characters.' + rp.slice(18);
        } else {
          mapped = svRewriteSinglePath(rp);
        }
        if (!seenU[mapped]) { seenU[mapped] = 1; nextUnset.push(mapped); }
      }
      out.$unset = nextUnset;
    } else {
      out[k] = v;
    }
  }
  return out;
}
export function rewriteLegacySolveOps(ops) {
  if (Array.isArray(ops)) { return ops.map(svRewriteSingleOp); }
  return svRewriteSingleOp(ops);
}

export function formatKamiNarrativeContext(charsInput) {
  if (!charsInput || typeof charsInput !== 'object') { return ''; }
  var keys = Object.keys(charsInput);
  if (!keys.length) { return ''; }
  var lines = ['<kami_characters>'];
  for (var i = 0; i < keys.length; i++) {
    var raw = charsInput[keys[i]];
    if (!raw || typeof raw !== 'object') { continue; }
    /* 同时兼容扁平旧叙事对象与 v3 统一角色对象（严格零 visual 标签泄漏） */
    var ch = svIsObj(raw.narrative) ? raw.narrative : raw;
    var name = svTrim(raw.name) || svTrim(ch.name) || keys[i];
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
    } else if (svTrim(raw.name) || svTrim(ch.name) || !svIsObj(raw.visual)) {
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
  function getUnifiedCharacters() {
    return svMergeUnifiedCharactersMap(getData());
  }
  function getNarrativeCharacters() {
    var uni = getUnifiedCharacters();
    var out = {};
    var ids = Object.keys(uni);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var u = uni[id];
      if (!u) { continue; }
      var hasNarr = u.narrative && svHasAnyKey(u.narrative, KAMI_NARR_FIELDS.concat(Object.keys(u.narrative)));
      var hasVis = u.visual && svHasAnyKey(u.visual, KAMI_VIS_FIELDS.concat(Object.keys(u.visual)));
      /* 纯视觉且没有任何叙事字段的角色，不混入旧 getNarrativeCharacters 视图以免污染旧调用方 */
      if (!hasNarr && hasVis) { continue; }
      var flat = svClone(u.narrative || {});
      if (u.name && !flat.name) { flat.name = u.name; }
      out[id] = flat;
    }
    return out;
  }
  function getNarrativeThreads() {
    return svMergeThreadsMap(getData());
  }
  function getVisualCharacters() {
    var uni = getUnifiedCharacters();
    var out = {};
    var ids = Object.keys(uni);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var u = uni[id];
      if (!u) { continue; }
      var hasVis = u.visual && svHasAnyKey(u.visual, KAMI_VIS_FIELDS.concat(Object.keys(u.visual)));
      var hasNarr = u.narrative && svHasAnyKey(u.narrative, KAMI_NARR_FIELDS.concat(Object.keys(u.narrative)));
      if (!hasVis && hasNarr && !u.folder && !(u.aliases && u.aliases.length)) { continue; }
      var flat = svClone(u.visual || {});
      if (u.name !== undefined && flat.name === undefined) { flat.name = u.name; }
      if (u.aliases && u.aliases.length && (!flat.aliases || !flat.aliases.length)) { flat.aliases = svClone(u.aliases); }
      if (u.folder && !flat.folder) { flat.folder = u.folder; }
      out[id] = flat;
    }
    return out;
  }
  function getVisualOutfits() {
    return svMergeOutfitsMap(getData());
  }
  function getVisualFolders() {
    return svMergeFoldersObj(getData());
  }
  function getSceneCurrent() {
    var d = getData();
    var sc = (d && svIsObj(d.scene) && svIsObj(d.scene.current)) ? d.scene.current : null;
    return normalizeSceneState(sc, null);
  }
  function getFloorScene(floorKey) {
    var d = getData();
    if (!d || !svIsObj(d.scene) || !svIsObj(d.scene.floors)) { return null; }
    var raw = d.scene.floors[floorKey];
    if (!svIsObj(raw)) { return null; }
    var norm = normalizeSceneState(raw, null);
    return svSceneHasAny(norm) ? norm : null;
  }
  function hasLegacyData() {
    return hasLegacyV2Data(getData());
  }
  function ensureAssistantExists() {
    var ctx = host.SillyTavern && host.SillyTavern.getContext ? host.SillyTavern.getContext() : null;
    var hasAssistant = false;
    if (ctx && Array.isArray(ctx.chat)) {
      for (var ci = ctx.chat.length - 1; ci >= 0; ci--) {
        var cm = ctx.chat[ci];
        if (cm && !cm.is_user && !cm.is_system) { hasAssistant = true; break; }
      }
    }
    if (!hasAssistant) { throw new Error('当前聊天尚无 AI 回复，无法写入聊天变量'); }
  }
  var migPromise = null;
  async function ensureMigrated() {
    if (!ready()) { return false; }
    if (migPromise) { return migPromise; }
    var d = getData();
    if (!hasLegacyV2Data(d)) { return false; }
    var migOps = buildV2ToV3MigrationOps(d);
    if (!migOps.length) { return false; }
    ensureAssistantExists();
    migPromise = (async function () {
      try {
        var batch = migOps.length === 1 ? migOps[0] : { $group: migOps };
        await lease.controller.submit(batch);
        var postSt = controllerStatus();
        if (!postSt.ready) {
          notify();
          throw new Error('SOLVE v2→v3 迁移后状态未对齐：' + (postSt.reason || '历史存在分叉'));
        }
        notify();
        return true;
      } finally {
        migPromise = null;
      }
    })();
    return migPromise;
  }
  async function createVisualFolder(kind, name) {
    var k = kind === 'outfits' ? 'outfits' : 'characters';
    var nm = svTrim(name);
    if (!nm) { return getVisualFolders()[k]; }
    var cur = getVisualFolders()[k];
    if (cur.indexOf(nm) >= 0) { return cur; }
    var next = cur.concat([nm]);
    var setMap = {};
    setMap['folders.' + k] = next;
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
    setMap['folders.' + k] = next;
    if (k === 'outfits') {
      var outs = getVisualOutfits();
      var oids = Object.keys(outs);
      for (var i = 0; i < oids.length; i++) {
        var ot = outs[oids[i]];
        if (ot && svTrim(ot.folder) === from) {
          setMap['outfits.' + oids[i] + '.folder'] = to;
        }
      }
    } else {
      var chars = getUnifiedCharacters();
      var cids = Object.keys(chars);
      for (var j = 0; j < cids.length; j++) {
        var ch = chars[cids[j]];
        if (ch && svTrim(ch.folder) === from) {
          setMap['characters.' + cids[j] + '.folder'] = to;
        }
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
    setMap['folders.' + k] = next;
    if (k === 'outfits') {
      var outs = getVisualOutfits();
      var oids = Object.keys(outs);
      for (var i = 0; i < oids.length; i++) {
        var ot = outs[oids[i]];
        if (ot && svTrim(ot.folder) === target) {
          setMap['outfits.' + oids[i] + '.folder'] = '';
        }
      }
    } else {
      var chars = getUnifiedCharacters();
      var cids = Object.keys(chars);
      for (var j = 0; j < cids.length; j++) {
        var ch = chars[cids[j]];
        if (ch && svTrim(ch.folder) === target) {
          setMap['characters.' + cids[j] + '.folder'] = '';
        }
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
    payload['outfits.' + id] = Object.assign({}, outfit, { id: id });
    await submitOps({ $set: payload });
    return id;
  }
  async function removeOutfit(outfitId) {
    var target = svTrim(outfitId);
    if (!target) { return; }
    var raw = getVisualOutfits();
    var realKey = Object.prototype.hasOwnProperty.call(raw, target) ? target : '';
    if (!realKey) {
      var keys = Object.keys(raw);
      for (var i = 0; i < keys.length; i++) {
        var it = raw[keys[i]];
        if (it && typeof it === 'object' && svTrim(it.id) === target) { realKey = keys[i]; break; }
      }
    }
    if (!realKey) { return; }
    var chars = getUnifiedCharacters();
    var cids = Object.keys(chars);
    var clearMap = {};
    for (var j = 0; j < cids.length; j++) {
      var cid = cids[j];
      var ch = chars[cid];
      var aid = (ch && svIsObj(ch.visual)) ? svTrim(ch.visual.activeOutfitId) : '';
      if (aid && (aid === realKey || aid === target)) {
        clearMap['characters.' + cid + '.visual.activeOutfitId'] = '';
      }
    }
    var op = { $unset: ['outfits.' + realKey] };
    if (Object.keys(clearMap).length) { op.$set = clearMap; }
    await submitOps(op);
  }
  function getFloorImagetags(floorKey) {
    var d = getData();
    if (!d || !d.imagetags || !d.imagetags[floorKey]) { return []; }
    return Array.isArray(d.imagetags[floorKey].items) ? d.imagetags[floorKey].items : [];
  }
  function getAllCharacters() {
    var uni = getUnifiedCharacters();
    return Object.keys(uni).map(function (id) {
      var u = uni[id];
      var nOut = null;
      if (u.narrative && svHasAnyKey(u.narrative, KAMI_NARR_FIELDS.concat(Object.keys(u.narrative)))) {
        nOut = Object.assign({ name: u.name || '' }, u.narrative);
      } else if (u.name && !u.visual) {
        nOut = { name: u.name };
      }
      var vOut = null;
      if (u.visual && svHasAnyKey(u.visual, KAMI_VIS_FIELDS.concat(Object.keys(u.visual)))) {
        vOut = Object.assign({ name: u.name || '', aliases: u.aliases || [], folder: u.folder || '' }, u.visual);
      } else if (u.folder || (u.aliases && u.aliases.length)) {
        vOut = { name: u.name || '', aliases: u.aliases || [], folder: u.folder || '' };
      }
      return {
        id: id,
        name: u.name || '',
        aliases: Array.isArray(u.aliases) ? u.aliases : [],
        folder: u.folder || '',
        narrative: nOut,
        visual: vOut
      };
    });
  }
  async function submitOps(ops, opts) {
    if (!ready()) { throw new Error('SOLVE 内核未就绪：' + (status().error || state.phase)); }
    ensureAssistantExists();
    if (!(opts && opts.skipMigrate)) {
      await ensureMigrated();
    }
    var rewritten = rewriteLegacySolveOps(ops);
    var atomic = !!(opts && typeof opts === 'object' && opts.atomic === true);
    var batch = Array.isArray(rewritten) ? (rewritten.length === 1 ? rewritten[0] : (atomic ? { $group: rewritten } : rewritten)) : rewritten;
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
  async function upsertCharacter(charId, narrative, visual, meta) {
    var id = svTrim(charId).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { throw new Error('角色 ID 不能为空'); }
    var payload = {};
    var m = svIsObj(meta) ? meta : {};
    var name = svTrim(m.name) || svTrim(narrative && narrative.name) || svTrim(visual && visual.name);
    if (name) { payload['characters.' + id + '.name'] = name; }
    if (Array.isArray(m.aliases)) { payload['characters.' + id + '.aliases'] = m.aliases; }
    else if (visual && Array.isArray(visual.aliases)) { payload['characters.' + id + '.aliases'] = visual.aliases; }
    if (m.folder !== undefined) { payload['characters.' + id + '.folder'] = svTrim(m.folder); }
    else if (visual && visual.folder !== undefined) { payload['characters.' + id + '.folder'] = svTrim(visual.folder); }
    if (narrative && typeof narrative === 'object') {
      var nClean = svClone(narrative);
      delete nClean.name;
      var nKeys = Object.keys(nClean);
      for (var ni = 0; ni < nKeys.length; ni++) {
        payload['characters.' + id + '.narrative.' + nKeys[ni]] = nClean[nKeys[ni]];
      }
    }
    if (visual && typeof visual === 'object') {
      var vClean = svClone(visual);
      delete vClean.name;
      delete vClean.aliases;
      delete vClean.folder;
      var vKeys = Object.keys(vClean);
      for (var vi = 0; vi < vKeys.length; vi++) {
        payload['characters.' + id + '.visual.' + vKeys[vi]] = vClean[vKeys[vi]];
      }
    }
    if (!Object.keys(payload).length) { return id; }
    await submitOps({ $set: payload });
    return id;
  }
  async function removeCharacter(charId) {
    var id = svTrim(charId);
    if (!id) { return; }
    var uni = getUnifiedCharacters();
    if (!Object.prototype.hasOwnProperty.call(uni, id)) { return; }
    await submitOps({ $unset: ['characters.' + id] });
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
    payload['threads.' + id] = next;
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
    payload['threads.' + id + '.progress'] = nextProg;
    await submitOps({ $set: payload });
  }
  async function removeThread(threadId) {
    var id = svTrim(threadId);
    if (!id) { return; }
    var threads = getNarrativeThreads();
    if (!Object.prototype.hasOwnProperty.call(threads, id)) { return; }
    await submitOps({ $unset: ['threads.' + id] });
  }
  function formatThreadsContext() {
    if (!ready()) { return ''; }
    return formatKamiThreadsContext(getNarrativeThreads());
  }
  async function setFloorScene(floorKey, scenePatch, opts) {
    var fk = svTrim(floorKey);
    if (!fk) { throw new Error('楼层键不能为空'); }
    var prev = getFloorScene(fk) || getSceneCurrent();
    var next = normalizeSceneState(scenePatch, prev);
    var payload = {};
    payload['scene.floors.' + fk] = next;
    if (!opts || opts.updateCurrent !== false) {
      payload['scene.current'] = next;
    }
    await submitOps({ $set: payload });
    return next;
  }
  async function updateSceneCurrent(scenePatch) {
    var prev = getSceneCurrent();
    var next = normalizeSceneState(scenePatch, prev);
    await submitOps({ $set: { 'scene.current': next } });
    return next;
  }
  function formatSceneContext() {
    if (!ready()) { return ''; }
    return formatKamiSceneContext(getSceneCurrent());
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
    var d = getData();
    var svVer = (d && svIsObj(d.meta) && typeof d.meta.schemaVersion === 'number') ? d.meta.schemaVersion : (d ? 0 : KAMI_SOLVE_SCHEMA_VERSION);
    return {
      phase: state.phase,
      sessionPhase: sessionPhase,
      mode: state.mode,
      version: state.version,
      schemaVersion: svVer,
      hasLegacyData: hasLegacyV2Data(d),
      error: state.error || (dirty ? (cs.reason || 'SOLVE 历史状态未对齐') : '') || sessionErr,
      dirty: dirty,
      chatId: chatId,
      ready: ready(),
      characterCount: getAllCharacters().length,
      threadCount: Object.keys(getNarrativeThreads()).length,
      outfitCount: Object.keys(getVisualOutfits()).length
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
    ensureMigrated: ensureMigrated,
    hasLegacyData: hasLegacyData,
    parseOperations: function (text) { return host[KAMI_KERNEL_REG_KEY].engine.parseOperations(text); },
    ready: ready,
    status: status,
    getUnifiedCharacters: getUnifiedCharacters,
    getNarrativeCharacters: getNarrativeCharacters,
    getVisualCharacters: getVisualCharacters,
    getOutfits: getVisualOutfits,
    getVisualOutfits: getVisualOutfits,
    getFolders: getVisualFolders,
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
    getThreads: getNarrativeThreads,
    getNarrativeThreads: getNarrativeThreads,
    upsertThread: upsertThread,
    stepThread: stepThread,
    removeThread: removeThread,
    getSceneCurrent: getSceneCurrent,
    getFloorScene: getFloorScene,
    setFloorScene: setFloorScene,
    updateSceneCurrent: updateSceneCurrent,
    formatNarrativeContext: formatNarrativeContext,
    formatThreadsContext: formatThreadsContext,
    formatSceneContext: formatSceneContext,
    subscribe: subscribe,
    dispose: dispose
  };
}
