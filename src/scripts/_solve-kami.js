/* SOLVE Kernel v1 接入桥（Clean-Slate Schema v5 · 定义 kami-state-v3 · 命名空间 'kami'）：
 * 1) 优先避让复用页面上已有的 window.__SOLVE_KERNEL__（abiVersion === 1，零下载）。
 * 2) 否则按源列表拉取 kernel-manifest.json + SHA-256 校验 + IndexedDB 离线缓存加载（允许用户配置自定义源）。
 * 3) 以 scope='all-chats' + macroPrefix='kami' + blockTags={ model:'kami_vars' } 打开 'kami' 命名空间（省略 mutual 避免污染聊天正文与强制预先建锚）。
 * 4) 全面启用 SOLVE Kernel v1 能力：
 *    - 5 主干模块：scene / characters / threads / world（统一世界志）/ illustration（独立视觉层）
 *    - 3 角色强依附切片（parent:'characters'）：char_score / char_rpg / char_nsfw
 *    - 4 实体集合（characters / threads / world / outfits）+ 6 条外键级联（refs）
 *    - round + stamps（profile.log / threads.log 自动打轮次戳）
 *    - numeric（±10 好感 / ±2 暗线 / wallet>=0）+ lists（暗线 8/4、世界志 40/32、日志上限）+ validateState
 *    - guides + templates + 视图投影（离场折叠 / 主角豁免 / related 人际裁剪 / neighborhood 地点邻域 / 未引用衣柜折叠）
 *    - 货币守恒 $transfer + 换装自动清微调 + display.spoiler 剧透分级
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

export var KAMI_SOLVE_SCHEMA_VERSION = 5;
export var KAMI_SOLVE_DEF_ID = 'kami-state-v3';
export var KAMI_SOLVE_DEF_VERSION = '3.0.0';
export var KAMI_SOLVE_BLOCK_TAGS = { model: 'kami_vars' };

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
var KAMI_PROFILE_FIELDS = ['ageGender', 'appearance', 'personality', 'speech', 'background', 'goal', 'mind', 'log'];
var KAMI_NARR_FIELDS = [
  'tier', 'role', 'status', 'ageGender', 'appearance', 'appearanceText', 'personality',
  'background', 'relationships', 'speech', 'motivation', 'goal', 'mind', 'nsfwModel', 'nsfwTraits', 'log',
  'profile', 'relations', 'nsfw', 'rpg'
];
var KAMI_VIS_FIELDS = [
  'kind', 'nameTag', 'copyright', 'useDefaultOutfit', 'traits',
  'activeOutfitId', 'outfitOverride', 'base', 'wardrobe', 'outfits', 'defaultUc'
];
var KAMI_WORLD_KINDS = ['地点', '势力', '设定', '秘密', '器物'];
var KAMI_CHAR_TIERS = ['主角', '核心', '配角', '龙套'];
var KAMI_AWAY_STATUS_RE = /(?:暂离|离场|失联|休养|昏迷|已故|已退场|退场|死亡)/;

function svEmptyScene(withPresent) {
  var base = {
    calendar: '', year: '', month: '', day: '', weekday: '', festival: '',
    hour: '', minute: '', region: '', place: '', weather: '', temperature: ''
  };
  if (withPresent) {
    base.present = [];
    base.locationId = null;
  }
  return base;
}
function svIsObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function svClone(v) {
  if (v === null || v === undefined || typeof v !== 'object') { return v; }
  try { return JSON.parse(JSON.stringify(v)); } catch (e) { return Array.isArray(v) ? v.slice() : Object.assign({}, v); }
}
function svToHostJson(val, host) {
  if (val === null || val === undefined || typeof val !== 'object') { return val; }
  try {
    var parse = (host && host.JSON && typeof host.JSON.parse === 'function') ? host.JSON.parse : JSON.parse;
    return parse(JSON.stringify(val));
  } catch (e) { return val; }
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
function svStripAt(id) {
  var s = svTrim(id);
  return s.charAt(0) === '@' ? s.slice(1) : s;
}
function svSafeId(raw, fallbackPrefix) {
  var s = svTrim(raw).replace(/^@/, '').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
  if (!s || s === '__proto__' || s === 'prototype' || s === 'constructor') { return ''; }
  if (fallbackPrefix && s.indexOf(fallbackPrefix) !== 0) { return fallbackPrefix + s; }
  return s;
}
function svCleanSceneVal(v) {
  if (v === undefined || v === null) { return ''; }
  if (typeof v === 'number') { return Number.isFinite(v) ? String(v) : ''; }
  if (typeof v === 'string') { return v.trim().slice(0, 80); }
  return '';
}
function svCleanPresentList(raw) {
  var out = [], seen = Object.create(null);
  var src = Array.isArray(raw) ? raw : (typeof raw === 'string' && svTrim(raw) ? raw.split(/[,，、;\n]+/) : []);
  for (var i = 0; i < src.length; i++) {
    var s = svStripAt(src[i]);
    if (!s || seen[s]) { continue; }
    seen[s] = 1;
    out.push(s);
  }
  return out;
}
export function normalizeSceneState(raw, prev, opts) {
  var includePresent = !(opts && opts.includePresent === false);
  var out = svEmptyScene(includePresent);
  if (svIsObj(prev)) {
    for (var p = 0; p < KAMI_SCENE_FIELD_MAP.length; p++) {
      var pk = KAMI_SCENE_FIELD_MAP[p][0];
      if (prev[pk] !== undefined) { out[pk] = svCleanSceneVal(prev[pk]); }
    }
    if (includePresent && Array.isArray(prev.present)) {
      out.present = svCleanPresentList(prev.present);
    }
  }
  if (!svIsObj(raw)) { return out; }
  for (var i = 0; i < KAMI_SCENE_FIELD_MAP.length; i++) {
    var en = KAMI_SCENE_FIELD_MAP[i][0];
    var cn = KAMI_SCENE_FIELD_MAP[i][1];
    if (Object.prototype.hasOwnProperty.call(raw, cn)) { out[en] = svCleanSceneVal(raw[cn]); }
    else if (Object.prototype.hasOwnProperty.call(raw, en)) { out[en] = svCleanSceneVal(raw[en]); }
  }
  if (includePresent) {
    if (Object.prototype.hasOwnProperty.call(raw, '在场')) { out.present = svCleanPresentList(raw['在场']); }
    else if (Object.prototype.hasOwnProperty.call(raw, 'present')) { out.present = svCleanPresentList(raw.present); }
    var locVal;
    if (Object.prototype.hasOwnProperty.call(raw, '地点ID')) { locVal = raw['地点ID']; }
    else if (Object.prototype.hasOwnProperty.call(raw, 'locationId')) { locVal = raw.locationId; }
    else if (svIsObj(prev) && Object.prototype.hasOwnProperty.call(prev, 'locationId')) { locVal = prev.locationId; }
    else { locVal = null; }
    var locClean = svStripAt(locVal);
    out.locationId = locClean ? locClean : null;
  }
  return out;
}
function svSceneHasAny(s) {
  if (!svIsObj(s)) { return false; }
  for (var i = 0; i < KAMI_SCENE_FIELD_MAP.length; i++) {
    if (svTrim(s[KAMI_SCENE_FIELD_MAP[i][0]])) { return true; }
  }
  return (Array.isArray(s.present) && s.present.length > 0) || !!svTrim(s.locationId);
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
function svPruneEmpty(val) {
  if (val === '' || val === null || val === undefined) { return undefined; }
  if (Array.isArray(val)) {
    var arr = [];
    for (var i = 0; i < val.length; i++) {
      var item = svPruneEmpty(val[i]);
      if (item !== undefined) { arr.push(item); }
    }
    return arr.length ? arr : undefined;
  }
  if (svIsObj(val)) {
    var out = {};
    var keys = Object.keys(val);
    var kept = 0;
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      var cleaned = svPruneEmpty(val[k]);
      if (cleaned !== undefined) {
        out[k] = cleaned;
        kept++;
      }
    }
    return kept > 0 ? out : undefined;
  }
  return val;
}
function svNormLinks(raw) {
  var out = [], seen = Object.create(null);
  var src = Array.isArray(raw) ? raw : [];
  for (var i = 0; i < src.length; i++) {
    var s = svStripAt(src[i]);
    if (!s || seen[s]) { continue; }
    seen[s] = 1;
    out.push(s);
  }
  return out;
}
function svNormTier(v) {
  var s = svTrim(v);
  if (s === '主角' || s === '核心' || s === '配角' || s === '龙套') { return s; }
  return '配角';
}
function svNormThreadObj(raw, prev) {
  var base = svIsObj(prev) ? prev : {};
  var src = svIsObj(raw) ? raw : {};
  var maxRaw = src.maxSteps !== undefined ? Number(src.maxSteps) : (base.maxSteps !== undefined ? Number(base.maxSteps) : 4);
  var maxSteps = Number.isFinite(maxRaw) ? Math.max(2, Math.min(8, Math.round(maxRaw))) : 4;
  var progRaw = src.progress !== undefined ? Number(src.progress) : (base.progress !== undefined ? Number(base.progress) : 0);
  var progress = Number.isFinite(progRaw) ? Math.max(0, Math.min(maxSteps, Math.round(progRaw))) : 0;
  var stRaw = src.status !== undefined ? svTrim(src.status) : svTrim(base.status || 'active');
  var status = (stRaw === 'dormant' || stRaw === 'resolved') ? stRaw : 'active';
  var visRaw = src.visibility !== undefined ? svTrim(src.visibility) : svTrim(base.visibility || 'hidden');
  var visibility = visRaw === 'known' ? 'known' : 'hidden';
  var logArr = Array.isArray(src.log) ? svClone(src.log) : (Array.isArray(base.log) ? svClone(base.log) : []);
  var linksArr = Array.isArray(src.links) ? svNormLinks(src.links) : (Array.isArray(base.links) ? svNormLinks(base.links) : []);
  return {
    title: svTrim(src.title !== undefined ? src.title : (base.title || '')),
    actor: svTrim(src.actor !== undefined ? src.actor : (base.actor || '')),
    status: status,
    progress: progress,
    maxSteps: maxSteps,
    stage: svTrim(src.stage !== undefined ? src.stage : (base.stage || '')),
    trigger: svTrim(src.trigger !== undefined ? src.trigger : (base.trigger || '')),
    visibility: visibility,
    links: linksArr,
    log: logArr
  };
}
function svNormWorldObj(raw, prev) {
  var base = svIsObj(prev) ? prev : {};
  var src = svIsObj(raw) ? raw : {};
  var kRaw = svTrim(src.kind !== undefined ? src.kind : (base.kind || '设定'));
  var kind = KAMI_WORLD_KINDS.indexOf(kRaw) >= 0 ? kRaw : '设定';
  var sRaw = svTrim(src.source !== undefined ? src.source : (base.source || '剧情'));
  var source = sRaw === '玩家' ? '玩家' : '剧情';
  var parentRaw = src.parent !== undefined ? src.parent : (base.parent !== undefined ? base.parent : null);
  var parentClean = svStripAt(parentRaw);
  var known = src.known !== undefined ? !!src.known : (base.known !== undefined ? !!base.known : true);
  return {
    name: svTrim(src.name !== undefined ? src.name : (base.name || '')),
    kind: kind,
    summary: svTrim(src.summary !== undefined ? src.summary : (base.summary || '')),
    secret: svTrim(src.secret !== undefined ? src.secret : (base.secret || '')),
    known: known,
    status: svTrim(src.status !== undefined ? src.status : (base.status || '')),
    parent: parentClean ? parentClean : null,
    links: Array.isArray(src.links) ? svNormLinks(src.links) : (Array.isArray(base.links) ? svNormLinks(base.links) : []),
    source: source
  };
}
function svBuildCompatNarrative(raw) {
  if (!svIsObj(raw)) { return null; }
  var prof = svIsObj(raw.profile) ? raw.profile : null;
  var hasTop = !!(svTrim(raw.tier) || svTrim(raw.role) || svTrim(raw.status));
  var hasProf = !!(prof && svHasAnyKey(prof, KAMI_PROFILE_FIELDS));
  var hasRels = svIsObj(raw.relations) && Object.keys(raw.relations).length > 0;
  var hasNsfw = svIsObj(raw.nsfw) && svHasAnyKey(raw.nsfw, ['style', 'prefs', 'hiddenPrefs', 'state']);
  var hasRpg = svIsObj(raw.rpg) && svHasAnyKey(raw.rpg, ['rank', 'meters', 'stats', 'skills', 'effects', 'wallet', 'bag']);
  if (!hasTop && !hasProf && !hasRels && !hasNsfw && !hasRpg) { return null; }
  var out = {};
  if (svTrim(raw.name)) { out.name = svTrim(raw.name); }
  if (svTrim(raw.tier)) { out.tier = svTrim(raw.tier); }
  if (svTrim(raw.role)) { out.role = svTrim(raw.role); }
  if (svTrim(raw.status)) { out.status = svTrim(raw.status); }
  if (prof) {
    if (svTrim(prof.ageGender)) { out.ageGender = svTrim(prof.ageGender); }
    if (svTrim(prof.appearance)) { out.appearanceText = svTrim(prof.appearance); }
    if (svTrim(prof.personality)) { out.personality = svTrim(prof.personality); }
    if (svTrim(prof.speech)) { out.speech = svTrim(prof.speech); }
    if (svTrim(prof.background)) { out.background = svTrim(prof.background); }
    if (svTrim(prof.goal)) { out.motivation = svTrim(prof.goal); }
    if (Array.isArray(prof.log) && prof.log.length) { out.log = svClone(prof.log); }
  }
  return out;
}

function svBuildDisplayMeta() {
  return {
    spoilerExempt: { collection: 'characters', field: 'tier', equals: '主角' },
    spoiler: {
      'characters.*.profile.goal': 'spoiler',
      'characters.*.profile.mind': 'spoiler',
      'characters.*.relations': 'spoiler',
      'characters.*.relations.*.score': 'public',
      'characters.*.relations.*.label': 'public',
      'characters.*.relations.*.note': 'spoiler',
      'characters.*.nsfw': 'spoiler',
      'characters.*.nsfw.hiddenPrefs': 'hidden',
      'characters.*.rpg.bag': 'spoiler',
      'characters.*.rpg.bag.*.equipped': 'public',
      'threads.*.stage': 'spoiler',
      'threads.*.trigger': 'spoiler',
      'threads.*.visibility': 'hidden',
      'world.*.secret': 'hidden',
      'world.*.known': 'spoiler'
    },
    labels: {
      characters: '角色档案',
      'characters.*.name': '姓名',
      'characters.*.aliases': '别名',
      'characters.*.tier': '阶层',
      'characters.*.role': '身份定位',
      'characters.*.status': '此刻状态',
      'characters.*.folder': '文件夹',
      'characters.*.profile': '基础叙事芯',
      'characters.*.profile.ageGender': '年龄/性别',
      'characters.*.profile.appearance': '中文外貌',
      'characters.*.profile.personality': '性格',
      'characters.*.profile.speech': '说话方式',
      'characters.*.profile.background': '背景来历',
      'characters.*.profile.goal': '长期执念',
      'characters.*.profile.mind': '此刻心事',
      'characters.*.profile.log': '关键经历日志',
      'characters.*.relations': '单向人际',
      'characters.*.relations.*.score': '好感态度',
      'characters.*.relations.*.label': '关系定位',
      'characters.*.relations.*.note': '看法与约定',
      'characters.*.nsfw': '亲密域',
      'characters.*.nsfw.style': '定位与气质',
      'characters.*.nsfw.prefs': '已知偏好',
      'characters.*.nsfw.hiddenPrefs': '潜在倾向',
      'characters.*.nsfw.state': '亲密状态',
      'characters.*.rpg': '数值与背包',
      'characters.*.rpg.rank': '位阶/境界',
      'characters.*.rpg.meters': '弹性量表',
      'characters.*.rpg.stats': '开放属性',
      'characters.*.rpg.skills': '技能功法',
      'characters.*.rpg.effects': '临时状态',
      'characters.*.rpg.wallet': '货币资源',
      'characters.*.rpg.bag': '随身物品',
      'characters.*.visual': '视觉资产',
      'characters.*.visual.kind': '角色类型',
      'characters.*.visual.nameTag': '同人Tag',
      'characters.*.visual.copyright': '作品Tag',
      'characters.*.visual.useDefaultOutfit': '原作常服',
      'characters.*.visual.traits': '外貌Tags',
      'characters.*.visual.activeOutfitId': '当前穿搭ID',
      'characters.*.visual.outfitOverride': '穿搭微调',
      'characters.*.visual.defaultUc': '默认负面',
      threads: '剧情暗线',
      'threads.*.title': '标题',
      'threads.*.actor': '主导方',
      'threads.*.status': '状态',
      'threads.*.progress': '进度',
      'threads.*.maxSteps': '满格格数',
      'threads.*.stage': '当前阶段',
      'threads.*.trigger': '满格触发',
      'threads.*.visibility': '明暗线',
      'threads.*.links': '关联实体',
      'threads.*.log': '推进日志',
      world: '世界志',
      'world.*.name': '名称',
      'world.*.kind': '分类',
      'world.*.summary': '表层内容',
      'world.*.secret': '幕后真相',
      'world.*.known': '主角已知',
      'world.*.status': '当前状态',
      'world.*.parent': '上级归属',
      'world.*.links': '关联实体',
      'world.*.source': '来源',
      outfits: '共享衣柜',
      'outfits.*.name': '服装名',
      'outfits.*.folder': '文件夹',
      'outfits.*.parts': '部位Tags',
      'outfits.*.uc': '排除衣物UC',
      scene: '场景时钟',
      'scene.current': '当前场景',
      'scene.current.calendar': '历法',
      'scene.current.year': '年',
      'scene.current.month': '月',
      'scene.current.day': '日',
      'scene.current.weekday': '星期',
      'scene.current.festival': '节日',
      'scene.current.hour': '时',
      'scene.current.minute': '分',
      'scene.current.region': '区域',
      'scene.current.place': '地点',
      'scene.current.weather': '天气',
      'scene.current.temperature': '温度',
      'scene.current.present': '在场角色',
      'scene.current.locationId': '关联地点ID',
      folders: '资产文件夹'
    },
    fields: {
      characters: { type: 'record', entity: 'character', hint: '角色ID用小写英文/拼音下划线（如 lin_yue）；创建可 "$from": "@tpl_npc_minor"' },
      'characters.*.name': { type: 'string', required: true, hint: '角色中文名' },
      'characters.*.aliases': { type: 'array', of: { type: 'string' }, hint: '常见简称或别名' },
      'characters.*.tier': { type: 'enum', values: KAMI_CHAR_TIERS, hint: '主角永不折叠且豁免剧透；龙套随戏份升格' },
      'characters.*.role': { type: 'string', hint: '自由身份或职业定位' },
      'characters.*.status': { type: 'string', hint: '此刻状态一句话（如 在场·左臂擦伤 / 暂离·去往北城）' },
      'characters.*.folder': { type: 'string' },
      'characters.*.profile': { type: 'object', hint: '纯中文基础叙事芯，禁写英文生图标签' },
      'characters.*.profile.ageGender': { type: 'string', hint: '如 26岁/女' },
      'characters.*.profile.appearance': { type: 'string', hint: '中文外貌与着装特征' },
      'characters.*.profile.personality': { type: 'string' },
      'characters.*.profile.speech': { type: 'string', hint: '口吻、口癖与用词特点' },
      'characters.*.profile.background': { type: 'string' },
      'characters.*.profile.goal': { type: 'string', hint: '长期执念或底色（不写进度格；离场推进事升格到 threads）' },
      'characters.*.profile.mind': { type: 'string', hint: '此刻一两回合内的瞬时想法或暗中打算' },
      'characters.*.profile.log': { type: 'array', stamp: true, hint: '用 $push 写入纯中文短句，引擎自动附带当前轮次 round' },
      'characters.*.relations': { type: 'record', keys: 'character', hint: '键为对方角色 ID，记录单向关系（删角色自动清理）' },
      'characters.*.relations.*.score': { type: 'int', min: -100, max: 100, hint: '好感/态度（单次 ±10 内）' },
      'characters.*.relations.*.label': { type: 'string', hint: '关系定位短词（如 交易伙伴 / 死对头）' },
      'characters.*.relations.*.note': { type: 'string', hint: '私下看法、心结与未了约定' },
      'characters.*.nsfw': { type: 'object', hint: '轻叙事 4 字段亲密域（仅开启亲密域切片时可写）' },
      'characters.*.nsfw.style': { type: 'string', hint: '亲密定位与反应气质' },
      'characters.*.nsfw.prefs': { type: 'array', of: { type: 'string' }, hint: '已知偏好/敏感点' },
      'characters.*.nsfw.hiddenPrefs': { type: 'array', of: { type: 'string' }, hint: '潜在倾向（防全知隐藏）' },
      'characters.*.nsfw.state': { type: 'string', hint: '当前亲密状态短句（日常留空）' },
      'characters.*.rpg': { type: 'object', hint: '通用语义数值与背包容器（仅开启数值与背包切片时可写）' },
      'characters.*.rpg.rank': { type: 'string', hint: '位阶/境界/等级（如 筑基初期 / Lv.5）' },
      'characters.*.rpg.meters': { type: 'record', hint: '弹性量表：值可写 {cur, max?} 数值条或纯文字伤势描写' },
      'characters.*.rpg.meters.*': { type: 'oneOf', variants: ['string', 'object'] },
      'characters.*.rpg.meters.*.cur': { type: 'number' },
      'characters.*.rpg.meters.*.max': { type: 'number' },
      'characters.*.rpg.stats': { type: 'record', hint: '开放属性键值（数字或文字，全题材通吃）' },
      'characters.*.rpg.stats.*': { type: 'oneOf', variants: ['number', 'string'] },
      'characters.*.rpg.skills': { type: 'record', hint: '键=技能/功法名，值=熟练度与效果' },
      'characters.*.rpg.skills.*': { type: 'string' },
      'characters.*.rpg.effects': { type: 'record', hint: '临时状态/Buff/伤病，结束即 $unset' },
      'characters.*.rpg.effects.*': { type: 'string' },
      'characters.*.rpg.wallet': { type: 'record', hint: '货币/资源；转移时用 $transfer 保证总数守恒' },
      'characters.*.rpg.wallet.*': { type: 'number', min: 0 },
      'characters.*.rpg.bag': { type: 'record', hint: '随身物品，一步写入：{name, count?, equipped?, note?}' },
      'characters.*.rpg.bag.*.name': { type: 'string' },
      'characters.*.rpg.bag.*.count': { type: 'int', min: 0 },
      'characters.*.rpg.bag.*.equipped': { type: 'bool' },
      'characters.*.rpg.bag.*.note': { type: 'string' },
      'characters.*.visual': { type: 'object', hint: '纯英文 NovelAI V5 视觉域（仅二次处理可写）' },
      'characters.*.visual.kind': { type: 'enum', values: ['oc', 'fandom'] },
      'characters.*.visual.nameTag': { type: 'string', hint: '同人角色 Danbooru Tag' },
      'characters.*.visual.copyright': { type: 'string', hint: '作品 Danbooru Tag' },
      'characters.*.visual.useDefaultOutfit': { type: 'bool' },
      'characters.*.visual.traits': { type: 'record', hint: '10维外貌英文 Tags 数组' },
      'characters.*.visual.activeOutfitId': { type: 'string', hint: '可填聊天 outfits ID、全局 builtin-outfit-* 或 __fandom_default__' },
      'characters.*.visual.outfitOverride': { type: 'object', hint: '永久穿搭微调 { add:[], remove:[] }，切换 activeOutfitId 后自动清空' },
      'characters.*.visual.defaultUc': { type: 'array', hint: '角色默认负面英文 Tags' },
      threads: { type: 'record', entity: 'thread', hint: '建议 t_ 前缀（如 t_audit）；活跃维持 1-4 条，创建可 "$from": "@tpl_thread_clock"' },
      'threads.*.title': { type: 'string', hint: '简短事件标题' },
      'threads.*.actor': { type: 'string', hint: '主导 NPC 或势力自由文本' },
      'threads.*.status': { type: 'enum', values: ['active', 'dormant', 'resolved'] },
      'threads.*.progress': { type: 'int', min: 0, max: 8, hint: '使用 $inc 拨动进度（单次 ±2 内，且不可超过 maxSteps）' },
      'threads.*.maxSteps': { type: 'int', min: 2, max: 8, hint: '满格格数，默认 4' },
      'threads.*.stage': { type: 'string', hint: '当前阶段简述' },
      'threads.*.trigger': { type: 'string', hint: '满格后自然发生的事件' },
      'threads.*.visibility': { type: 'enum', values: ['known', 'hidden'], hint: 'hidden 暗线未暴露前主角不可察觉' },
      'threads.*.links': { type: 'refs', to: ['character', 'world'], hint: '关联的主导角色或世界志实体 ID，用于反向聚合' },
      'threads.*.log': { type: 'array', stamp: true, hint: '用 $push 写入推进短句，引擎自动附带轮次 round' },
      world: { type: 'record', entity: 'world', hint: '统一世界志：建议 w_ 前缀，创建可 "$from": "@tpl_world_entry"' },
      'world.*.name': { type: 'string', required: true, hint: '条目名称' },
      'world.*.kind': { type: 'enum', values: KAMI_WORLD_KINDS, hint: '地点/势力/设定/秘密/器物' },
      'world.*.summary': { type: 'string', hint: '表层内容或公开描述' },
      'world.*.secret': { type: 'string', hint: '幕后真相（防全知，未揭晓勿泄露给主角）' },
      'world.*.known': { type: 'bool', hint: '主角是否已知；未知时前端整卡折叠防剧透' },
      'world.*.status': { type: 'string', hint: '伏笔进度 / 势力立场 / 器物下落 / 地点封锁态' },
      'world.*.parent': { type: 'ref', to: 'world', nullable: true, hint: '上级归属（地点→区域、分舵→总教、子规则→总则）' },
      'world.*.links': { type: 'refs', to: ['character', 'world'], hint: '关联角色/相邻地点/领袖/持有者' },
      'world.*.source': { type: 'enum', values: ['剧情', '玩家'], hint: '来源为「玩家」的条目是玩家铁律，禁止改写或删除' },
      outfits: { type: 'record', entity: 'outfit', hint: '建议 o_ 前缀；创建可 "$from": "@tpl_outfit_casual"' },
      'outfits.*.name': { type: 'string' },
      'outfits.*.folder': { type: 'string' },
      'outfits.*.parts': { type: 'record', hint: 'top/bottom/dress/outer/legwear/footwear/accessories/extra 英文 Tags' },
      'outfits.*.uc': { type: 'array', hint: '需排除的遮挡衣物英文 Tags' },
      scene: { type: 'object' },
      'scene.current': { type: 'object', hint: '当前楼层场景快照' },
      'scene.current.calendar': { type: 'string' },
      'scene.current.year': { type: 'string' },
      'scene.current.month': { type: 'string' },
      'scene.current.day': { type: 'string' },
      'scene.current.weekday': { type: 'string' },
      'scene.current.festival': { type: 'string' },
      'scene.current.hour': { type: 'string' },
      'scene.current.minute': { type: 'string' },
      'scene.current.region': { type: 'string' },
      'scene.current.place': { type: 'string' },
      'scene.current.weather': { type: 'string' },
      'scene.current.temperature': { type: 'string' },
      'scene.current.present': { type: 'refs', to: 'character', hint: '当前在场角色 ID 列表，删角色时自动级联移除' },
      'scene.current.locationId': { type: 'ref', to: 'world', nullable: true, hint: '指向世界志 kind=地点 的 ID，启用邻域裁剪' },
      folders: { type: 'object' }
    }
  };
}

function svFoldNarrativeCharacters(charsObj, presentSet) {
  if (!svIsObj(charsObj)) { return undefined; }
  var out = {};
  var keys = Object.keys(charsObj);
  var hasPresent = presentSet && presentSet.size > 0;
  var kept = 0;
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var raw = charsObj[k];
    if (!svIsObj(raw)) { continue; }
    var id = svStripAt(k);
    var tier = svTrim(raw.tier);
    var status = svTrim(raw.status);
    var fold = tier === '主角'
      ? false
      : (hasPresent ? !presentSet.has(id) : KAMI_AWAY_STATUS_RE.test(status));
    var entry = {};
    if (svTrim(raw.name)) { entry.name = svTrim(raw.name); }
    if (Array.isArray(raw.aliases) && raw.aliases.length && !fold) { entry.aliases = raw.aliases; }
    if (tier) { entry.tier = tier; }
    if (svTrim(raw.role)) { entry.role = svTrim(raw.role); }
    if (status) { entry.status = status; }
    if (!fold) {
      if (svIsObj(raw.profile)) {
        var cp = svPruneEmpty(raw.profile);
        if (cp) { entry.profile = cp; }
      }
      if (svIsObj(raw.relations)) {
        var relOut = {};
        var rKeys = Object.keys(raw.relations);
        for (var ri = 0; ri < rKeys.length; ri++) {
          var rk = rKeys[ri];
          var rid = svStripAt(rk);
          var targetRaw = charsObj[rid] || charsObj['@' + rid];
          var targetIsProtag = svIsObj(targetRaw) && svTrim(targetRaw.tier) === '主角';
          if (hasPresent && !presentSet.has(rid) && !targetIsProtag) { continue; }
          var cr = svPruneEmpty(raw.relations[rk]);
          if (cr) { relOut[rk] = cr; }
        }
        if (Object.keys(relOut).length) { entry.relations = relOut; }
      }
      if (svIsObj(raw.nsfw)) {
        var cn = svPruneEmpty(raw.nsfw);
        if (cn) { entry.nsfw = cn; }
      }
      if (svIsObj(raw.rpg)) {
        var crpg = svPruneEmpty(raw.rpg);
        if (crpg) { entry.rpg = crpg; }
      }
    }
    if (Object.keys(entry).length) {
      out[k] = entry;
      kept++;
    }
  }
  return kept > 0 ? out : undefined;
}

function svFoldWorldEntries(worldObj, locationId) {
  if (!svIsObj(worldObj)) { return undefined; }
  var locClean = svStripAt(locationId);
  var locEntry = locClean ? (worldObj[locClean] || worldObj['@' + locClean]) : null;
  var near = null;
  if (locClean && svIsObj(locEntry)) {
    near = new Set([locClean]);
    var curP = svStripAt(locEntry.parent);
    var guard = 0;
    while (curP && guard < 32 && !near.has(curP)) {
      var pObj = worldObj[curP] || worldObj['@' + curP];
      if (!svIsObj(pObj)) { break; }
      near.add(curP);
      curP = svStripAt(pObj.parent);
      guard++;
    }
    if (Array.isArray(locEntry.links)) {
      for (var li = 0; li < locEntry.links.length; li++) {
        var lid = svStripAt(locEntry.links[li]);
        if (lid && svIsObj(worldObj[lid] || worldObj['@' + lid])) { near.add(lid); }
      }
    }
  }
  var out = {};
  var keys = Object.keys(worldObj);
  var kept = 0;
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var raw = worldObj[k];
    if (!svIsObj(raw)) { continue; }
    var id = svStripAt(k);
    if (near && svTrim(raw.kind) === '地点' && !near.has(id)) {
      var brief = {};
      if (svTrim(raw.name)) { brief.name = svTrim(raw.name); }
      if (svTrim(raw.kind)) { brief.kind = svTrim(raw.kind); }
      if (raw.parent) { brief.parent = raw.parent; }
      if (Object.keys(brief).length) { out[k] = brief; kept++; }
      continue;
    }
    var cleaned = svPruneEmpty(raw);
    if (cleaned) { out[k] = cleaned; kept++; }
  }
  return kept > 0 ? out : undefined;
}

function svFoldVisualOutfits(outfitsObj, charsObj) {
  if (!svIsObj(outfitsObj)) { return undefined; }
  var activeIds = Object.create(null);
  if (svIsObj(charsObj)) {
    var cKeys = Object.keys(charsObj);
    for (var i = 0; i < cKeys.length; i++) {
      var ch = charsObj[cKeys[i]];
      var aid = (svIsObj(ch) && svIsObj(ch.visual)) ? svTrim(ch.visual.activeOutfitId) : '';
      if (aid) { activeIds[svStripAt(aid)] = 1; }
    }
  }
  var out = {};
  var oKeys = Object.keys(outfitsObj);
  var kept = 0;
  for (var j = 0; j < oKeys.length; j++) {
    var ok = oKeys[j];
    var raw = outfitsObj[ok];
    if (!svIsObj(raw)) { continue; }
    var id = svStripAt(ok);
    if (activeIds[id]) {
      var full = svPruneEmpty(raw);
      if (full) { out[ok] = full; kept++; }
    } else {
      var brief = {};
      if (svTrim(raw.name)) { brief.name = svTrim(raw.name); }
      if (svTrim(raw.folder)) { brief.folder = svTrim(raw.folder); }
      if (Object.keys(brief).length) { out[ok] = brief; kept++; }
    }
  }
  return kept > 0 ? out : undefined;
}

export function attachOutfitOverrideResets(ops, curData) {
  var list = Array.isArray(ops) ? ops : (ops ? [ops] : []);
  var changedIds = Object.create(null);
  var overrideTouched = Object.create(null);
  var chars = (svIsObj(curData) && svIsObj(curData.characters)) ? curData.characters : {};
  function scanObj(obj) {
    if (!svIsObj(obj)) { return; }
    if (Array.isArray(obj.$group)) {
      for (var gi = 0; gi < obj.$group.length; gi++) { scanObj(obj.$group[gi]); }
    }
    if (!svIsObj(obj.$set)) { return; }
    var keys = Object.keys(obj.$set);
    for (var i = 0; i < keys.length; i++) {
      var rawP = svTrim(keys[i]);
      var p = rawP.charAt(0) === '@' ? ('characters.' + rawP.slice(1)) : rawP.replace(/^\//, '').replace(/\//g, '.');
      var val = obj.$set[keys[i]];
      var mAid = /^characters\.([^.]+)\.visual\.activeOutfitId$/.exec(p);
      if (mAid) {
        var curAid = (svIsObj(chars[mAid[1]]) && svIsObj(chars[mAid[1]].visual)) ? svTrim(chars[mAid[1]].visual.activeOutfitId) : '';
        if (curAid !== svTrim(val)) { changedIds[mAid[1]] = 1; }
        continue;
      }
      var mVis = /^characters\.([^.]+)\.visual$/.exec(p);
      if (mVis && svIsObj(val)) {
        if (Object.prototype.hasOwnProperty.call(val, 'outfitOverride')) { overrideTouched[mVis[1]] = 1; }
        if (Object.prototype.hasOwnProperty.call(val, 'activeOutfitId')) {
          var curAid2 = (svIsObj(chars[mVis[1]]) && svIsObj(chars[mVis[1]].visual)) ? svTrim(chars[mVis[1]].visual.activeOutfitId) : '';
          if (curAid2 !== svTrim(val.activeOutfitId)) { changedIds[mVis[1]] = 1; }
        }
        continue;
      }
      var mOvr = /^characters\.([^.]+)\.visual\.outfitOverride(?:\.|$)/.exec(p);
      if (mOvr) { overrideTouched[mOvr[1]] = 1; }
    }
  }
  for (var li = 0; li < list.length; li++) { scanObj(list[li]); }
  var resetMap = {};
  var ids = Object.keys(changedIds);
  for (var j = 0; j < ids.length; j++) {
    var cid = ids[j];
    if (overrideTouched[cid]) { continue; }
    var ch = chars[cid];
    var ovr = (svIsObj(ch) && svIsObj(ch.visual) && svIsObj(ch.visual.outfitOverride)) ? ch.visual.outfitOverride : null;
    if (!ovr) { continue; }
    var hasAdd = Array.isArray(ovr.add) && ovr.add.length > 0;
    var hasRem = Array.isArray(ovr.remove) && ovr.remove.length > 0;
    if (hasAdd || hasRem) {
      resetMap['characters.' + cid + '.visual.outfitOverride'] = { add: [], remove: [] };
    }
  }
  if (!Object.keys(resetMap).length) { return ops; }
  if (Array.isArray(ops)) { return ops.concat([{ $set: resetMap }]); }
  var cloned = svClone(ops);
  if (svIsObj(cloned)) {
    if (svIsObj(cloned.$set)) {
      var rk = Object.keys(resetMap);
      for (var ri = 0; ri < rk.length; ri++) { cloned.$set[rk[ri]] = resetMap[rk[ri]]; }
      return cloned;
    }
    if (Array.isArray(cloned.$group)) {
      cloned.$group.push({ $set: resetMap });
      return cloned;
    }
    return [cloned, { $set: resetMap }];
  }
  return ops;
}

export function buildKamiSolveDefinition(z, engineApi, host) {
  var SolveErrCtor = (engineApi && typeof engineApi.SolveError === 'function') ? engineApi.SolveError : null;
  var stampLogEntry = z.object({
    round: z.number().optional().default(0),
    text: z.string().optional().default('')
  }).passthrough();
  var profileSchema = z.object({
    ageGender: z.string().optional().default(''),
    appearance: z.string().optional().default(''),
    personality: z.string().optional().default(''),
    speech: z.string().optional().default(''),
    background: z.string().optional().default(''),
    goal: z.string().optional().default(''),
    mind: z.string().optional().default(''),
    log: z.array(stampLogEntry).optional().default([])
  }).passthrough();
  var relationEntrySchema = z.object({
    score: z.number().int().min(-100).max(100).optional(),
    label: z.string().optional().default(''),
    note: z.string().optional().default('')
  }).passthrough();
  var nsfwSchema = z.object({
    style: z.string().optional().default(''),
    prefs: z.array(z.string()).optional().default([]),
    hiddenPrefs: z.array(z.string()).optional().default([]),
    state: z.string().optional().default('')
  }).passthrough();
  var meterObjSchema = z.object({
    cur: z.number(),
    max: z.number().optional()
  }).passthrough();
  var bagItemSchema = z.object({
    name: z.string().optional().default(''),
    count: z.number().int().min(0).optional().default(1),
    equipped: z.boolean().optional().default(false),
    note: z.string().optional().default('')
  }).passthrough();
  var rpgSchema = z.object({
    rank: z.string().optional().default(''),
    meters: z.record(z.string(), z.union([z.string(), meterObjSchema])).optional().default({}),
    stats: z.record(z.string(), z.union([z.number(), z.string()])).optional().default({}),
    skills: z.record(z.string(), z.string()).optional().default({}),
    effects: z.record(z.string(), z.string()).optional().default({}),
    wallet: z.record(z.string(), z.number().min(0)).optional().default({}),
    bag: z.record(z.string(), bagItemSchema).optional().default({})
  }).passthrough();
  var visualCharFields = z.object({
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
  var unifiedChar = z.object({
    name: z.string().optional().default(''),
    aliases: z.array(z.string()).optional().default([]),
    tier: z.enum(['主角', '核心', '配角', '龙套']).optional(),
    role: z.string().optional(),
    status: z.string().optional(),
    folder: z.string().optional().default(''),
    profile: profileSchema.optional(),
    relations: z.record(z.string(), relationEntrySchema).optional(),
    nsfw: nsfwSchema.optional(),
    rpg: rpgSchema.optional(),
    visual: visualCharFields.optional()
  }).passthrough();
  var threadObj = z.object({
    title: z.string().optional().default(''),
    actor: z.string().optional().default(''),
    status: z.enum(['active', 'dormant', 'resolved']).optional().default('active'),
    progress: z.number().optional().default(0),
    maxSteps: z.number().optional().default(4),
    stage: z.string().optional().default(''),
    trigger: z.string().optional().default(''),
    visibility: z.enum(['known', 'hidden']).optional().default('hidden'),
    links: z.array(z.string()).optional().default([]),
    log: z.array(stampLogEntry).optional().default([])
  }).passthrough();
  var worldObj = z.object({
    name: z.string().optional().default(''),
    kind: z.enum(['地点', '势力', '设定', '秘密', '器物']).optional().default('设定'),
    summary: z.string().optional().default(''),
    secret: z.string().optional().default(''),
    known: z.boolean().optional().default(true),
    status: z.string().optional().default(''),
    parent: z.string().nullable().optional().default(null),
    links: z.array(z.string()).optional().default([]),
    source: z.enum(['剧情', '玩家']).optional().default('剧情')
  }).passthrough();
  var visualOutfit = z.object({
    id: z.string().optional().default(''),
    name: z.string().optional().default(''),
    folder: z.string().optional().default(''),
    parts: z.record(z.string(), z.array(z.string())).optional().default({}),
    uc: z.array(z.string()).optional().default([])
  }).passthrough();
  var sceneStr = function () { return z.string().optional().default(''); };
  var sceneFlex = function () { return z.union([z.string(), z.number()]).optional().default(''); };
  var sceneBaseShape = {
    calendar: sceneStr(), year: sceneFlex(), month: sceneFlex(), day: sceneFlex(),
    weekday: sceneStr(), festival: sceneStr(), hour: sceneFlex(), minute: sceneFlex(),
    region: sceneStr(), place: sceneStr(), weather: sceneStr(), temperature: sceneFlex()
  };
  var sceneState = z.object(sceneBaseShape).passthrough();
  var sceneStateCurrent = z.object(Object.assign({}, sceneBaseShape, {
    present: z.array(z.string()).optional().default([]),
    locationId: z.string().nullable().optional().default(null)
  })).passthrough();
  var foldersSchema = z.object({
    characters: z.array(z.string()).optional().default([]),
    outfits: z.array(z.string()).optional().default([])
  }).passthrough().default({ characters: [], outfits: [] });

  return {
    id: KAMI_SOLVE_DEF_ID,
    version: KAMI_SOLVE_DEF_VERSION,
    label: '卡密统一变量状态 v3（Schema v5）',
    schema: z.object({
      meta: z.object({
        schemaVersion: z.number().default(KAMI_SOLVE_SCHEMA_VERSION),
        round: z.number().int().min(0).default(0)
      }).passthrough().default({ schemaVersion: KAMI_SOLVE_SCHEMA_VERSION, round: 0 }),
      characters: z.record(z.string(), unifiedChar).default({}),
      threads: z.record(z.string(), threadObj).default({}),
      world: z.record(z.string(), worldObj).default({}),
      outfits: z.record(z.string(), visualOutfit).default({}),
      scene: z.object({
        current: sceneStateCurrent.optional().default(svEmptyScene(true)),
        floors: z.record(z.string(), sceneState).optional().default({})
      }).passthrough().default({ current: svEmptyScene(true), floors: {} }),
      folders: foldersSchema,
      imagetags: z.record(z.string(), z.object({
        items: z.array(z.any()).optional().default([])
      }).passthrough()).default({})
    }),
    entities: [
      { path: 'characters', type: 'character' },
      { path: 'threads', type: 'thread' },
      { path: 'world', type: 'world' },
      { path: 'outfits', type: 'outfit' }
    ],
    refs: [
      { path: 'scene.current.present', kind: 'array', onDelete: 'remove' },
      { path: 'scene.current.locationId', kind: 'single', onDelete: 'null' },
      { path: 'characters.*.relations', kind: 'record-key', onDelete: 'unset' },
      { path: 'threads.*.links', kind: 'array', onDelete: 'remove' },
      { path: 'world.*.parent', kind: 'single', onDelete: 'null' },
      { path: 'world.*.links', kind: 'array', onDelete: 'remove' }
    ],
    round: 'meta.round',
    stamps: {
      'characters.*.profile.log': { field: 'round', text: 'text' },
      'threads.*.log': { field: 'round', text: 'text' }
    },
    modules: {
      characters: {
        label: '角色档案',
        enabled: true,
        paths: ['characters.*.tier', 'characters.*.role', 'characters.*.status', 'characters.*.profile', 'characters.*.relations', 'scene.current.present'],
        guide: '维护角色中文档案：新建用 $createEntity characters.<id>（可 "$from": "@tpl_npc_minor"）；长期执念写 profile.goal、瞬时念头写 profile.mind，离场推进的跨回合行动升格为 threads 暗线并挂 links；关键经历用 $push @<id>.profile.log。'
      },
      char_score: {
        label: '好感数值',
        parent: 'characters',
        enabled: true,
        paths: ['characters.*.relations.*.score'],
        guide: '单向好感度 relations.<对方ID>.score 取值 -100..100（单次 ±10 内）。'
      },
      char_rpg: {
        label: '数值与背包',
        parent: 'characters',
        enabled: false,
        paths: ['characters.*.rpg'],
        guide: '通用语义数值容器：meters 支持 {cur, max?} 数值条或纯文字描写；wallet 转移使用 $transfer 保证总数守恒；bag 一步写入 {name, count?, equipped?, note?}。'
      },
      char_nsfw: {
        label: '亲密域',
        parent: 'characters',
        enabled: false,
        paths: ['characters.*.nsfw'],
        guide: '轻叙事 4 字段亲密域：style / prefs / hiddenPrefs（防全知） / state（日常留空）。'
      },
      threads: {
        label: '剧情暗线',
        enabled: true,
        paths: ['threads'],
        guide: '维护剧情暗线：建议 t_ 前缀 ID；活跃保持 1-4 条，拨动进度用 $inc @<id>.progress（单次 ±2 内），links 关联主导角色或世界志实体 ID，推进日志用 $push @<id>.log。'
      },
      world: {
        label: '世界志',
        enabled: true,
        paths: ['world', 'scene.current.locationId'],
        guide: '统一世界志（地点/势力/设定/秘密/器物）：建议 w_ 前缀 ID；幕后真相写 secret 并设 known: false（防全知）；source 为「玩家」的条目是铁律，严禁改写或删除。'
      },
      scene: {
        label: '场景时钟',
        enabled: true,
        paths: ['scene.current'],
        guide: '场景时空快照（直出模式下随 <introduction> 的 <scene_state> 自动同步，可选「在场」角色 ID 列表与「地点ID」）。'
      },
      illustration: {
        label: '插图与衣柜',
        enabled: false,
        paths: ['characters.*.visual', 'outfits', 'folders', 'imagetags']
      }
    },
    numeric: {
      'threads.*.progress': { min: 0, max: 8, integer: true, maxDelta: 2 },
      'threads.*.maxSteps': { min: 2, max: 8, integer: true },
      'characters.*.relations.*.score': { min: -100, max: 100, integer: true, maxDelta: 10 },
      'characters.*.rpg.wallet.*': { min: 0 }
    },
    lists: {
      threads: { warn: 4, max: 8, label: '剧情暗线' },
      world: { warn: 32, max: 40, label: '世界志' },
      'characters.*.profile.log': { warn: 6, max: 10, label: '角色经历日志' },
      'threads.*.log': { warn: 5, max: 8, label: '暗线推进日志' }
    },
    internal: ['meta', 'scene.floors', 'outfits', 'folders', 'imagetags', 'characters.*.visual', 'characters.*.folder'],
    readonly: ['meta.schemaVersion'],
    validateState: function (state) {
      var threads = (state && state.data && svIsObj(state.data.threads)) ? state.data.threads : {};
      var keys = Object.keys(threads);
      for (var i = 0; i < keys.length; i++) {
        var tid = keys[i];
        var t = threads[tid];
        if (!svIsObj(t)) { continue; }
        var max = (typeof t.maxSteps === 'number' && Number.isFinite(t.maxSteps)) ? t.maxSteps : 4;
        var prog = (typeof t.progress === 'number' && Number.isFinite(t.progress)) ? t.progress : 0;
        if (prog > max) {
          var msg = '暗线 ' + tid + ' 进度 (' + prog + ') 不能超过 maxSteps (' + max + ')';
          if (SolveErrCtor) { throw new SolveErrCtor('THREAD_PROGRESS_OVER_MAX', msg, '/threads/' + tid + '/progress'); }
          throw new Error(msg);
        }
      }
    },
    guides: [
      {
        id: 'init_characters',
        module: 'characters',
        when: function (ctx) {
          var c = ctx.get('characters');
          return !c || (typeof c === 'object' && Object.keys(c).length === 0);
        },
        text: '【首次建档】当前角色库为空。若本轮已登场或角色卡/世界书已有明确的重要角色，请在变量块中首次收编建档。'
      },
      {
        id: 'threads_full_alert',
        module: 'threads',
        when: function (ctx) {
          var ts = ctx.get('threads');
          if (!ts || typeof ts !== 'object') { return false; }
          var keys = Object.keys(ts);
          for (var i = 0; i < keys.length; i++) {
            var t = ts[keys[i]];
            if (t && t.status === 'active' && typeof t.progress === 'number' && typeof t.maxSteps === 'number' && t.progress >= t.maxSteps) {
              return true;
            }
          }
          return false;
        },
        text: '【暗线满格】当前存在已满格的活跃暗线（progress >= maxSteps），请在本轮或近期顺应剧情让其 trigger 自然兑现，兑现后改为 resolved 或 $deleteEntity 退场。'
      },
      {
        id: 'world_player_protect',
        module: 'world',
        when: function (ctx) {
          var w = ctx.get('world');
          if (!w || typeof w !== 'object') { return false; }
          var keys = Object.keys(w);
          for (var i = 0; i < keys.length; i++) {
            if (w[keys[i]] && w[keys[i]].source === '玩家') { return true; }
          }
          return false;
        },
        text: '【玩家铁律保护】世界志中存在 source 为「玩家」的条目，必须严格遵守，禁止改写或删除。'
      },
      {
        id: 'scene_present_sync',
        module: 'scene',
        when: function (ctx) {
          var c = ctx.get('characters');
          var sc = ctx.get('scene.current');
          if (!c || typeof c !== 'object' || !Object.keys(c).length) { return false; }
          return !sc || !Array.isArray(sc.present) || sc.present.length === 0;
        },
        text: '【在场同步】当前角色库已有档案但在场列表为空，请在 <scene_state> 的「在场」或 scene.current.present 中填入当前场景在场角色的 ID。'
      }
    ],
    templates: svToHostJson({
      tpl_npc_minor: {
        type: 'character',
        data: {
          name: '',
          aliases: [],
          folder: '',
          tier: '龙套',
          status: '在场',
          profile: {}
        }
      },
      tpl_thread_clock: {
        type: 'thread',
        data: {
          title: '',
          actor: '',
          status: 'active',
          progress: 0,
          maxSteps: 4,
          stage: '',
          trigger: '',
          visibility: 'hidden',
          links: [],
          log: []
        }
      },
      tpl_world_entry: {
        type: 'world',
        data: {
          name: '',
          kind: '设定',
          summary: '',
          secret: '',
          known: true,
          status: '',
          parent: null,
          links: [],
          source: '剧情'
        }
      },
      tpl_outfit_casual: {
        type: 'outfit',
        data: {
          name: '',
          folder: '',
          parts: { top: [], bottom: [], dress: [], outer: [], legwear: [], footwear: [], accessories: [], extra: [] },
          uc: []
        }
      }
    }, host),
    views: {
      main_narrative: function (data) {
        if (!svIsObj(data)) { return svToHostJson({}, host); }
        var next = {};
        var curSc = (svIsObj(data.scene) && svIsObj(data.scene.current)) ? data.scene.current : null;
        var presentArr = (curSc && Array.isArray(curSc.present)) ? curSc.present : [];
        var presentSet = new Set();
        for (var i = 0; i < presentArr.length; i++) {
          var pid = svStripAt(presentArr[i]);
          if (pid) { presentSet.add(pid); }
        }
        var chars = svFoldNarrativeCharacters(data.characters, presentSet);
        if (chars) { next.characters = chars; }
        if (svIsObj(data.threads)) {
          var threadsOut = {};
          var tKeys = Object.keys(data.threads);
          var tKept = 0;
          for (var ti = 0; ti < tKeys.length; ti++) {
            var tk = tKeys[ti];
            var tr = data.threads[tk];
            if (!svIsObj(tr) || tr.status === 'resolved') { continue; }
            var ct = svPruneEmpty(tr);
            if (ct) { threadsOut[tk] = ct; tKept++; }
          }
          if (tKept > 0) { next.threads = threadsOut; }
        }
        var worldOut = svFoldWorldEntries(data.world, curSc ? curSc.locationId : null);
        if (worldOut) { next.world = worldOut; }
        if (curSc) {
          var sc = svPruneEmpty(curSc);
          if (sc) { next.scene = { current: sc }; }
        }
        return svToHostJson(next, host);
      },
      postproc_all: function (data) {
        if (!svIsObj(data)) { return svToHostJson({}, host); }
        var out = {};
        if (svIsObj(data.characters) && Object.keys(data.characters).length) { out.characters = data.characters; }
        if (svIsObj(data.threads) && Object.keys(data.threads).length) { out.threads = data.threads; }
        if (svIsObj(data.world) && Object.keys(data.world).length) { out.world = data.world; }
        if (svIsObj(data.scene) && svIsObj(data.scene.current)) {
          var psc = svPruneEmpty(data.scene.current);
          if (psc) { out.scene = { current: psc }; }
        }
        if (svIsObj(data.outfits) && Object.keys(data.outfits).length) { out.outfits = data.outfits; }
        if (svIsObj(data.folders)) {
          var pf = svPruneEmpty(data.folders);
          if (pf) { out.folders = pf; }
        }
        return svToHostJson(out, host);
      },
      postproc_visual: function (data) {
        if (!svIsObj(data)) { return svToHostJson({}, host); }
        var vNext = {};
        if (svIsObj(data.characters)) {
          var vChars = {};
          var vcKeys = Object.keys(data.characters);
          var vcKept = 0;
          for (var ci = 0; ci < vcKeys.length; ci++) {
            var ck = vcKeys[ci];
            var ch = data.characters[ck];
            if (!svIsObj(ch) || !svIsObj(ch.visual)) { continue; }
            var cv = svPruneEmpty(ch.visual);
            if (!cv) { continue; }
            var obj = { visual: cv };
            if (svTrim(ch.name)) { obj.name = svTrim(ch.name); }
            if (Array.isArray(ch.aliases) && ch.aliases.length) { obj.aliases = ch.aliases; }
            if (svTrim(ch.folder)) { obj.folder = svTrim(ch.folder); }
            vChars[ck] = obj;
            vcKept++;
          }
          if (vcKept > 0) { vNext.characters = vChars; }
        }
        var outfits = svFoldVisualOutfits(data.outfits, data.characters);
        if (outfits) { vNext.outfits = outfits; }
        if (svIsObj(data.folders)) {
          var f = svPruneEmpty(data.folders);
          if (f) { vNext.folders = f; }
        }
        return svToHostJson(vNext, host);
      }
    },
    display: svBuildDisplayMeta(),
    initialData: svToHostJson({
      meta: { schemaVersion: KAMI_SOLVE_SCHEMA_VERSION, round: 0 },
      characters: {},
      threads: {},
      world: {},
      outfits: {},
      scene: { current: svEmptyScene(true), floors: {} },
      folders: { characters: [], outfits: [] },
      imagetags: {}
    }, host)
  };
}

export function formatKamiNarrativeContext(charsInput) {
  if (!charsInput || typeof charsInput !== 'object') { return ''; }
  var keys = Object.keys(charsInput);
  if (!keys.length) { return ''; }
  var lines = ['<kami_characters>'];
  for (var i = 0; i < keys.length; i++) {
    var raw = charsInput[keys[i]];
    if (!raw || typeof raw !== 'object') { continue; }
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
    if (Array.isArray(ch.log) && ch.log.length) {
      var recent = ch.log.slice(-3).map(function (it) { return 'R' + (it.round || 0) + ':' + (it.text || ''); }).join(' / ');
      parts.push('近况：' + recent);
    }
    if (parts.length) {
      lines.push('- [id: ' + keys[i] + '] ' + name + '｜' + parts.join('；'));
    } else if (svTrim(raw.name) || svTrim(ch.name) || !svIsObj(raw.visual)) {
      lines.push('- [id: ' + keys[i] + '] ' + name);
    }
  }
  lines.push('</kami_characters>');
  return lines.length > 2 ? lines.join('\n') : '';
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
  if (Array.isArray(norm.present) && norm.present.length) {
    lines.push('- 在场：' + norm.present.join('、'));
  }
  lines.push('</kami_scene_state>');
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
  var lease = null, kernelRef = null, compiledDef = null;
  var unwatchCtrl = null, unwatchSess = null, disposed = false, connectTask = null, boundCtrl = null;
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
        kernelRef = kernel;
        lease = kernel.openNamespace('kami', {
          kind: 'external',
          scope: 'all-chats',
          macroPrefix: 'kami',
          blockTags: KAMI_SOLVE_BLOCK_TAGS,
          waitBeforeRequest: false,
          toastWarnings: false,
          enableGate: false,
          enableStatusBar: false,
          enableLauncher: false
        });
        var def = buildKamiSolveDefinition(kernel.engine.z, kernel.engine, host);
        compiledDef = (typeof kernel.engine.compile === 'function') ? await kernel.engine.compile(def) : def;
        await lease.sessions.register(compiledDef, { attach: { mode: 'in-band', adopt: true } });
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
  function getEngine() {
    if (kernelRef && kernelRef.engine) { return kernelRef.engine; }
    var reg = host && host[KAMI_KERNEL_REG_KEY];
    return reg && reg.engine ? reg.engine : null;
  }
  function getController() { return (lease && lease.controller) ? lease.controller : null; }
  function getLogicalState() {
    if (!ready()) { return null; }
    try { return lease.controller.getState() || null; } catch (e) { return null; }
  }
  function getData() {
    var st = getLogicalState();
    return st && st.data ? st.data : null;
  }
  function getRound() {
    var d = getData();
    return (d && svIsObj(d.meta) && typeof d.meta.round === 'number') ? d.meta.round : 0;
  }
  function getUnifiedCharacters() {
    var d = getData();
    var src = (d && svIsObj(d.characters)) ? d.characters : {};
    var out = {};
    var ids = Object.keys(src);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var r = src[id];
      if (!svIsObj(r)) { continue; }
      out[id] = {
        id: id,
        name: svTrim(r.name),
        aliases: Array.isArray(r.aliases) ? svClone(r.aliases) : [],
        tier: svTrim(r.tier),
        role: svTrim(r.role),
        status: svTrim(r.status),
        folder: svTrim(r.folder),
        profile: svIsObj(r.profile) ? svClone(r.profile) : null,
        relations: svIsObj(r.relations) ? svClone(r.relations) : null,
        nsfw: svIsObj(r.nsfw) ? svClone(r.nsfw) : null,
        rpg: svIsObj(r.rpg) ? svClone(r.rpg) : null,
        narrative: svBuildCompatNarrative(r),
        visual: svIsObj(r.visual) ? svClone(r.visual) : null
      };
    }
    return out;
  }
  function getNarrativeCharacters() {
    var uni = getUnifiedCharacters();
    var out = {};
    var ids = Object.keys(uni);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var u = uni[id];
      var hasNarr = !!u.narrative;
      var hasVis = u.visual && svHasAnyKey(u.visual, KAMI_VIS_FIELDS);
      if (!hasNarr && hasVis) { continue; }
      var flat = svClone(u.narrative || {});
      if (u.name && !flat.name) { flat.name = u.name; }
      out[id] = flat;
    }
    return out;
  }
  function getVisualCharacters() {
    var uni = getUnifiedCharacters();
    var out = {};
    var ids = Object.keys(uni);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var u = uni[id];
      var hasVis = u.visual && svHasAnyKey(u.visual, KAMI_VIS_FIELDS);
      var hasNarr = !!u.narrative;
      if (!hasVis && hasNarr && !u.folder && !(u.aliases && u.aliases.length)) { continue; }
      var flat = svClone(u.visual || {});
      if (u.name !== undefined && flat.name === undefined) { flat.name = u.name; }
      if (u.aliases && u.aliases.length && (!flat.aliases || !flat.aliases.length)) { flat.aliases = svClone(u.aliases); }
      if (u.folder && !flat.folder) { flat.folder = u.folder; }
      out[id] = flat;
    }
    return out;
  }
  function getWorldEntries() {
    var d = getData();
    var src = (d && svIsObj(d.world)) ? d.world : {};
    var out = {};
    var ids = Object.keys(src);
    for (var i = 0; i < ids.length; i++) {
      if (svIsObj(src[ids[i]])) { out[ids[i]] = Object.assign(svNormWorldObj(src[ids[i]], null), { id: ids[i] }); }
    }
    return out;
  }
  function getNarrativeThreads() {
    var d = getData();
    var src = (d && svIsObj(d.threads)) ? d.threads : {};
    var out = {};
    var ids = Object.keys(src);
    for (var i = 0; i < ids.length; i++) {
      if (svIsObj(src[ids[i]])) { out[ids[i]] = svClone(src[ids[i]]); }
    }
    return out;
  }
  function getVisualOutfits() {
    var d = getData();
    var src = (d && svIsObj(d.outfits)) ? d.outfits : {};
    var out = {};
    var ids = Object.keys(src);
    for (var i = 0; i < ids.length; i++) {
      if (svIsObj(src[ids[i]])) { out[ids[i]] = Object.assign(svClone(src[ids[i]]), { id: ids[i] }); }
    }
    return out;
  }
  function getVisualFolders() {
    var d = getData();
    var cf = (d && svIsObj(d.folders)) ? d.folders : {};
    return {
      characters: svNormFolders(cf.characters),
      outfits: svNormFolders(cf.outfits)
    };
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
    var norm = normalizeSceneState(raw, null, { includePresent: false });
    return svSceneHasAny(norm) ? norm : null;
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
      var vOut = null;
      if (u.visual && svHasAnyKey(u.visual, KAMI_VIS_FIELDS)) {
        vOut = Object.assign({ name: u.name || '', aliases: u.aliases || [], folder: u.folder || '' }, u.visual);
      } else if (u.folder || (u.aliases && u.aliases.length)) {
        vOut = { name: u.name || '', aliases: u.aliases || [], folder: u.folder || '' };
      }
      return {
        id: id,
        name: u.name || '',
        aliases: Array.isArray(u.aliases) ? u.aliases : [],
        tier: u.tier || '',
        role: u.role || '',
        status: u.status || '',
        folder: u.folder || '',
        profile: u.profile || null,
        relations: u.relations || null,
        nsfw: u.nsfw || null,
        rpg: u.rpg || null,
        narrative: u.narrative || (u.name && !u.visual ? { name: u.name } : null),
        visual: vOut
      };
    });
  }
  function entityExistsOutside(id, collectionKey) {
    var d = getData();
    if (!d) { return false; }
    if (collectionKey !== 'characters' && svIsObj(d.characters) && Object.prototype.hasOwnProperty.call(d.characters, id)) { return true; }
    if (collectionKey !== 'threads' && svIsObj(d.threads) && Object.prototype.hasOwnProperty.call(d.threads, id)) { return true; }
    if (collectionKey !== 'world' && svIsObj(d.world) && Object.prototype.hasOwnProperty.call(d.world, id)) { return true; }
    if (collectionKey !== 'outfits' && svIsObj(d.outfits) && Object.prototype.hasOwnProperty.call(d.outfits, id)) { return true; }
    return false;
  }
  function isModuleActiveInSolve(name) {
    var st = getLogicalState();
    if (!st || !st.engineState || !svIsObj(st.engineState.activeModules)) { return false; }
    return !!st.engineState.activeModules[name];
  }
  function filterValidEntityLinks(rawLinks, allowTypes) {
    var clean = svNormLinks(rawLinks);
    if (!clean.length) { return []; }
    var d = getData() || {};
    var chars = svIsObj(d.characters) ? d.characters : {};
    var worlds = svIsObj(d.world) ? d.world : {};
    var allowChar = !allowTypes || allowTypes.indexOf('character') >= 0;
    var allowWorld = !allowTypes || allowTypes.indexOf('world') >= 0;
    var out = [];
    for (var i = 0; i < clean.length; i++) {
      var id = clean[i];
      if ((allowChar && Object.prototype.hasOwnProperty.call(chars, id)) || (allowWorld && Object.prototype.hasOwnProperty.call(worlds, id))) {
        out.push(id);
      }
    }
    return out;
  }
  function resolvePresentCharacterIds(rawList) {
    var clean = svCleanPresentList(rawList);
    if (!clean.length) { return []; }
    var uni = getUnifiedCharacters();
    var cids = Object.keys(uni);
    var nameMap = Object.create(null);
    for (var i = 0; i < cids.length; i++) {
      var id = cids[i];
      var u = uni[id];
      if (u.name) { nameMap[u.name.toLowerCase()] = id; }
      if (Array.isArray(u.aliases)) {
        for (var a = 0; a < u.aliases.length; a++) {
          var al = svTrim(u.aliases[a]).toLowerCase();
          if (al && !nameMap[al]) { nameMap[al] = id; }
        }
      }
    }
    var out = [], seen = Object.create(null);
    for (var j = 0; j < clean.length; j++) {
      var token = clean[j];
      var resolved = Object.prototype.hasOwnProperty.call(uni, token) ? token : (nameMap[token.toLowerCase()] || '');
      if (resolved && !seen[resolved]) { seen[resolved] = 1; out.push(resolved); }
    }
    return out;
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
  async function submitOps(ops, opts) {
    if (!ready()) { throw new Error('SOLVE 内核未就绪：' + (status().error || state.phase)); }
    ensureAssistantExists();
    var withResets = attachOutfitOverrideResets(ops, getData());
    var atomic = !!(opts && typeof opts === 'object' && opts.atomic === true);
    var batch = Array.isArray(withResets) ? (withResets.length === 1 ? withResets[0] : (atomic ? { $group: withResets } : withResets)) : withResets;
    await lease.controller.submit(batch);
    var postSt = controllerStatus();
    if (!postSt.ready) {
      notify();
      throw new Error('SOLVE 写入后状态未对齐：' + (postSt.reason || '历史存在分叉'));
    }
    notify();
  }

  /* ── 领域 CRUD ── */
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
        if (outs[oids[i]] && svTrim(outs[oids[i]].folder) === from) { setMap['outfits.' + oids[i] + '.folder'] = to; }
      }
    } else {
      var chars = getUnifiedCharacters();
      var cids = Object.keys(chars);
      for (var j = 0; j < cids.length; j++) {
        if (chars[cids[j]] && svTrim(chars[cids[j]].folder) === from) { setMap['characters.' + cids[j] + '.folder'] = to; }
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
        if (outs[oids[i]] && svTrim(outs[oids[i]].folder) === target) { setMap['outfits.' + oids[i] + '.folder'] = ''; }
      }
    } else {
      var chars = getUnifiedCharacters();
      var cids = Object.keys(chars);
      for (var j = 0; j < cids.length; j++) {
        if (chars[cids[j]] && svTrim(chars[cids[j]].folder) === target) { setMap['characters.' + cids[j] + '.folder'] = ''; }
      }
    }
    await submitOps({ $set: setMap });
    return next;
  }
  async function setVisualFolders(folders) {
    var f = svIsObj(folders) ? folders : {};
    await submitOps({
      $set: {
        'folders.characters': svNormFolders(f.characters),
        'folders.outfits': svNormFolders(f.outfits)
      }
    });
  }
  async function upsertOutfit(outfitId, outfit) {
    var id = svSafeId(outfitId);
    if (!id) { throw new Error('衣服 ID 不能为空'); }
    if (entityExistsOutside(id, 'outfits')) { id = svSafeId(id, 'o_'); }
    if (!svIsObj(outfit)) { return id; }
    var payload = {};
    payload['outfits.' + id] = Object.assign({}, outfit, { id: id });
    await submitOps({ $set: payload });
    return id;
  }
  async function removeOutfit(outfitId) {
    var target = svStripAt(outfitId);
    if (!target) { return; }
    var raw = getVisualOutfits();
    var realKey = Object.prototype.hasOwnProperty.call(raw, target) ? target : '';
    if (!realKey) {
      var keys = Object.keys(raw);
      for (var i = 0; i < keys.length; i++) {
        if (raw[keys[i]] && svTrim(raw[keys[i]].id) === target) { realKey = keys[i]; break; }
      }
    }
    if (!realKey) { return; }
    var chars = getUnifiedCharacters();
    var cids = Object.keys(chars);
    var clearMap = {};
    for (var j = 0; j < cids.length; j++) {
      var cid = cids[j];
      var aid = (chars[cid] && svIsObj(chars[cid].visual)) ? svTrim(chars[cid].visual.activeOutfitId) : '';
      if (aid && (svStripAt(aid) === realKey || svStripAt(aid) === target)) {
        clearMap['characters.' + cid + '.visual.activeOutfitId'] = '';
      }
    }
    var op = { $deleteEntity: ['@' + realKey] };
    if (Object.keys(clearMap).length) { op.$set = clearMap; }
    await submitOps(op);
  }
  async function setFloorImagetags(floorKey, items) {
    var obj = {};
    obj['imagetags.' + floorKey] = { items: Array.isArray(items) ? items : [] };
    await submitOps({ $set: obj });
  }
  async function deleteFloorImagetags(floorKey) {
    var fk = svTrim(floorKey);
    if (!fk) { return; }
    await submitOps({ $unset: ['imagetags.' + fk] });
  }
  function svExtractCharV5Patch(raw) {
    if (!svIsObj(raw)) { return null; }
    var out = {};
    var isNativeV5 = svIsObj(raw.profile) || svIsObj(raw.relations) || svIsObj(raw.nsfw) || svIsObj(raw.rpg)
      || Object.prototype.hasOwnProperty.call(raw, 'tier')
      || Object.prototype.hasOwnProperty.call(raw, 'role')
      || Object.prototype.hasOwnProperty.call(raw, 'status');
    if (raw.tier !== undefined && svTrim(raw.tier)) { out.tier = svNormTier(raw.tier); }
    if (raw.role !== undefined) { out.role = svTrim(raw.role); }
    if (raw.status !== undefined) { out.status = svTrim(raw.status); }
    if (svIsObj(raw.profile)) { out.profile = svClone(raw.profile); }
    if (svIsObj(raw.relations)) { out.relations = svClone(raw.relations); }
    if (svIsObj(raw.nsfw)) { out.nsfw = svClone(raw.nsfw); }
    if (svIsObj(raw.rpg)) { out.rpg = svClone(raw.rpg); }
    /* 兼容扁平叙事字段传入 */
    if (!isNativeV5 || raw.ageGender !== undefined || raw.appearanceText !== undefined || raw.personality !== undefined || raw.speech !== undefined || raw.background !== undefined || raw.motivation !== undefined || Array.isArray(raw.log)) {
      var prof = svIsObj(out.profile) ? out.profile : {};
      if (raw.ageGender !== undefined) { prof.ageGender = svTrim(raw.ageGender); }
      if (raw.appearanceText !== undefined) { prof.appearance = svTrim(raw.appearanceText); }
      if (raw.appearance !== undefined) { prof.appearance = svTrim(raw.appearance); }
      if (raw.personality !== undefined) { prof.personality = svTrim(raw.personality); }
      if (raw.speech !== undefined) { prof.speech = svTrim(raw.speech); }
      if (raw.background !== undefined) { prof.background = svTrim(raw.background); }
      if (raw.motivation !== undefined) { prof.goal = svTrim(raw.motivation); }
      if (raw.goal !== undefined) { prof.goal = svTrim(raw.goal); }
      if (raw.mind !== undefined) { prof.mind = svTrim(raw.mind); }
      if (Array.isArray(raw.log)) { prof.log = svClone(raw.log); }
      if (Object.keys(prof).length) { out.profile = prof; }
    }
    return Object.keys(out).length ? out : null;
  }
  async function upsertCharacter(charId, charPatch, visual, meta) {
    var id = svSafeId(charId);
    if (!id) { throw new Error('角色 ID 不能为空'); }
    var payload = {};
    var m = svIsObj(meta) ? meta : {};
    var name = svTrim(m.name) || svTrim(charPatch && charPatch.name) || svTrim(visual && visual.name);
    var d = getData();
    var exists = !!(d && svIsObj(d.characters) && Object.prototype.hasOwnProperty.call(d.characters, id));
    var v5 = svExtractCharV5Patch(charPatch);
    var charActive = isModuleActiveInSolve('characters');
    var scoreActive = charActive && isModuleActiveInSolve('char_score');
    var rpgActive = charActive && isModuleActiveInSolve('char_rpg');
    var nsfwActive = charActive && isModuleActiveInSolve('char_nsfw');
    var visActive = isModuleActiveInSolve('illustration');
    if (v5) {
      if (!charActive) { delete v5.tier; delete v5.role; delete v5.status; delete v5.profile; delete v5.relations; }
      if (!rpgActive) { delete v5.rpg; }
      if (!nsfwActive) { delete v5.nsfw; }
      if (v5.relations && !scoreActive) {
        var rKeys = Object.keys(v5.relations);
        for (var rk = 0; rk < rKeys.length; rk++) {
          if (svIsObj(v5.relations[rKeys[rk]])) { delete v5.relations[rKeys[rk]].score; }
        }
      }
      if (v5.relations) {
        var validRels = {};
        var uniMap = getUnifiedCharacters();
        var relIds = Object.keys(v5.relations);
        for (var rj = 0; rj < relIds.length; rj++) {
          var rid = svStripAt(relIds[rj]);
          if (rid && Object.prototype.hasOwnProperty.call(uniMap, rid)) { validRels[rid] = v5.relations[relIds[rj]]; }
        }
        v5.relations = validRels;
      }
    }
    if (!exists) {
      var obj = { name: name || '', aliases: [], folder: '' };
      if (Array.isArray(m.aliases)) { obj.aliases = m.aliases; }
      else if (Array.isArray(charPatch && charPatch.aliases)) { obj.aliases = charPatch.aliases; }
      else if (visual && Array.isArray(visual.aliases)) { obj.aliases = visual.aliases; }
      if (m.folder !== undefined) { obj.folder = svTrim(m.folder); }
      else if (visual && visual.folder !== undefined) { obj.folder = svTrim(visual.folder); }
      if (v5) {
        if (v5.tier !== undefined) { obj.tier = v5.tier; }
        if (v5.role !== undefined) { obj.role = v5.role; }
        if (v5.status !== undefined) { obj.status = v5.status; }
        if (v5.profile) { obj.profile = v5.profile; }
        if (v5.relations && Object.keys(v5.relations).length) { obj.relations = v5.relations; }
        if (v5.nsfw) { obj.nsfw = v5.nsfw; }
        if (v5.rpg) { obj.rpg = v5.rpg; }
      }
      if (svIsObj(visual) && visActive) {
        var vc = svClone(visual); delete vc.name; delete vc.aliases; delete vc.folder;
        if (Object.keys(vc).length) { obj.visual = vc; }
      }
      payload['characters.' + id] = obj;
      await submitOps({ $createEntity: payload });
      return id;
    }
    if (name) { payload['@' + id + '.name'] = name; }
    if (Array.isArray(m.aliases)) { payload['@' + id + '.aliases'] = m.aliases; }
    else if (Array.isArray(charPatch && charPatch.aliases)) { payload['@' + id + '.aliases'] = charPatch.aliases; }
    else if (visual && Array.isArray(visual.aliases)) { payload['@' + id + '.aliases'] = visual.aliases; }
    if (m.folder !== undefined) { payload['@' + id + '.folder'] = svTrim(m.folder); }
    else if (visual && visual.folder !== undefined) { payload['@' + id + '.folder'] = svTrim(visual.folder); }
    if (v5) {
      if (v5.tier !== undefined) { payload['@' + id + '.tier'] = v5.tier; }
      if (v5.role !== undefined) { payload['@' + id + '.role'] = v5.role; }
      if (v5.status !== undefined) { payload['@' + id + '.status'] = v5.status; }
      if (v5.profile) { payload['@' + id + '.profile'] = v5.profile; }
      if (v5.relations) { payload['@' + id + '.relations'] = v5.relations; }
      if (v5.nsfw) { payload['@' + id + '.nsfw'] = v5.nsfw; }
      if (v5.rpg) { payload['@' + id + '.rpg'] = v5.rpg; }
    }
    if (svIsObj(visual) && visActive) {
      var vClean = svClone(visual); delete vClean.name; delete vClean.aliases; delete vClean.folder;
      var vKeys = Object.keys(vClean);
      for (var vi = 0; vi < vKeys.length; vi++) { payload['@' + id + '.visual.' + vKeys[vi]] = vClean[vKeys[vi]]; }
    }
    if (!Object.keys(payload).length) { return id; }
    await submitOps({ $set: payload });
    return id;
  }
  async function removeCharacter(charId) {
    var id = svStripAt(charId);
    if (!id) { return; }
    var uni = getUnifiedCharacters();
    if (!Object.prototype.hasOwnProperty.call(uni, id)) { return; }
    await submitOps({ $deleteEntity: ['@' + id] });
  }
  async function upsertThread(threadId, patch) {
    var id = svSafeId(threadId);
    if (!id) { throw new Error('暗线 ID 不能为空'); }
    if (entityExistsOutside(id, 'threads')) { id = svSafeId(id, 't_'); }
    var threads = getNarrativeThreads();
    var existing = threads[id] || null;
    var next = svNormThreadObj(patch, existing);
    next.links = filterValidEntityLinks(next.links, ['character', 'world']);
    if (!next.title) { throw new Error('暗线标题不能为空'); }
    var payload = {};
    if (!existing) {
      payload['threads.' + id] = next;
      await submitOps({ $createEntity: payload });
    } else {
      payload['@' + id] = next;
      await submitOps({ $set: payload });
    }
    return id;
  }
  async function upsertWorldEntry(entryId, patch) {
    var id = svSafeId(entryId);
    if (!id) { throw new Error('世界志 ID 不能为空'); }
    if (entityExistsOutside(id, 'world')) { id = svSafeId(id, 'w_'); }
    var all = getWorldEntries();
    var existing = all[id] || null;
    var next = svNormWorldObj(patch, existing);
    if (!next.name) { throw new Error('世界志名称不能为空'); }
    if (next.parent && (next.parent === id || !Object.prototype.hasOwnProperty.call(all, next.parent))) {
      next.parent = null;
    }
    next.links = filterValidEntityLinks(next.links, ['character', 'world']).filter(function (x) { return x !== id; });
    var payload = {};
    if (!existing) {
      payload['world.' + id] = next;
      await submitOps({ $createEntity: payload });
    } else {
      payload['@' + id] = next;
      await submitOps({ $set: payload });
    }
    return id;
  }
  async function removeWorldEntry(entryId) {
    var id = svStripAt(entryId);
    if (!id) { return; }
    var all = getWorldEntries();
    if (!Object.prototype.hasOwnProperty.call(all, id)) { return; }
    await submitOps({ $deleteEntity: ['@' + id] });
  }
  async function transferWallet(fromCharId, toCharId, currency, amount) {
    var fromId = svStripAt(fromCharId);
    var toId = svStripAt(toCharId);
    var cur = svTrim(currency);
    var amt = Number(amount);
    if (!fromId || !toId || fromId === toId) { throw new Error('转账双方角色 ID 无效'); }
    if (!cur) { throw new Error('货币名称不能为空'); }
    if (!Number.isFinite(amt) || amt <= 0) { throw new Error('转账金额必须为正数'); }
    var dest = {};
    dest['@' + toId + '.rpg.wallet.' + cur] = amt;
    var tr = {};
    tr['@' + fromId + '.rpg.wallet.' + cur] = dest;
    await submitOps({ $transfer: tr });
  }
  async function stepThread(threadId, delta) {
    var id = svStripAt(threadId);
    if (!id) { return; }
    var existing = getNarrativeThreads()[id];
    if (!svIsObj(existing)) { return; }
    var d = Number(delta);
    if (!Number.isFinite(d) || d === 0) { return; }
    var norm = svNormThreadObj(existing, null);
    var nextProg = Math.max(0, Math.min(norm.maxSteps, norm.progress + Math.round(d)));
    if (nextProg === norm.progress) { return; }
    var payload = {};
    payload['@' + id + '.progress'] = nextProg - norm.progress;
    await submitOps({ $inc: payload });
  }
  async function removeThread(threadId) {
    var id = svStripAt(threadId);
    if (!id) { return; }
    var threads = getNarrativeThreads();
    if (!Object.prototype.hasOwnProperty.call(threads, id)) { return; }
    await submitOps({ $deleteEntity: ['@' + id] });
  }
  function svBuildSceneCurrentWrite(scenePatch, prevCur) {
    var nextCur = normalizeSceneState(scenePatch, prevCur, { includePresent: true });
    var charActive = isModuleActiveInSolve('characters');
    var worldActive = isModuleActiveInSolve('world');
    if (charActive) {
      nextCur.present = resolvePresentCharacterIds(
        (svIsObj(scenePatch) && (Object.prototype.hasOwnProperty.call(scenePatch, 'present') || Object.prototype.hasOwnProperty.call(scenePatch, '在场')))
          ? nextCur.present
          : prevCur.present
      );
    } else {
      delete nextCur.present;
    }
    if (worldActive) {
      var worlds = getWorldEntries();
      var lid = svStripAt(nextCur.locationId);
      nextCur.locationId = (lid && Object.prototype.hasOwnProperty.call(worlds, lid)) ? lid : null;
    } else {
      delete nextCur.locationId;
    }
    return nextCur;
  }
  async function setFloorScene(floorKey, scenePatch, opts) {
    var fk = svTrim(floorKey);
    if (!fk) { throw new Error('楼层键不能为空'); }
    var prevFloor = getFloorScene(fk) || getSceneCurrent();
    var floorVal = normalizeSceneState(scenePatch, prevFloor, { includePresent: false });
    var payload = {};
    payload['scene.floors.' + fk] = floorVal;
    if (!opts || opts.updateCurrent !== false) {
      var prevCur = getSceneCurrent();
      payload['scene.current'] = svBuildSceneCurrentWrite(scenePatch, prevCur);
    }
    await submitOps({ $set: payload });
    return (opts && opts.updateCurrent === false) ? floorVal : payload['scene.current'];
  }
  async function deleteFloorScene(floorKey) {
    var fk = svTrim(floorKey);
    if (!fk) { return; }
    await submitOps({ $unset: ['scene.floors.' + fk] });
  }
  async function updateSceneCurrent(scenePatch) {
    var prev = getSceneCurrent();
    var next = svBuildSceneCurrentWrite(scenePatch, prev);
    await submitOps({ $set: { 'scene.current': next } });
    return next;
  }

  /* ── 一/二梯队 SOLVE 内核高级能力 ── */
  async function setModule(name, enabled) {
    if (!ready() || typeof lease.controller.setModule !== 'function') { return null; }
    var res = await lease.controller.setModule(name, !!enabled);
    notify();
    return res;
  }
  function getModules() {
    if (!ready() || typeof lease.controller.getModules !== 'function') { return []; }
    try { return lease.controller.getModules() || []; } catch (e) { return []; }
  }
  async function setSettings(patch) {
    if (!ready() || typeof lease.controller.setSettings !== 'function') { return null; }
    var res = await lease.controller.setSettings(patch);
    notify();
    return res;
  }
  function getSettings() {
    if (!ready() || typeof lease.controller.getSettings !== 'function') { return null; }
    try { return lease.controller.getSettings(); } catch (e) { return null; }
  }
  function getContextPreview(opts) {
    if (!ready() || typeof lease.controller.getContextPreview !== 'function') { return null; }
    try { return lease.controller.getContextPreview(opts || {}); } catch (e) { return null; }
  }
  function projectToon(viewOrOpts) {
    if (!ready()) { return ''; }
    var eng = getEngine();
    var st = getLogicalState();
    if (!eng || typeof eng.toToon !== 'function' || !st || !compiledDef) { return ''; }
    var opts = typeof viewOrOpts === 'string' ? { view: viewOrOpts } : (viewOrOpts || { view: 'main_narrative' });
    try {
      var out = eng.toToon(compiledDef, st, opts) || '';
      return out === 'null' ? '' : out;
    } catch (e) { return ''; }
  }
  function projectJson(viewOrOpts) {
    if (!ready()) { return ''; }
    var eng = getEngine();
    var st = getLogicalState();
    if (!eng || typeof eng.toJson !== 'function' || !st || !compiledDef) { return ''; }
    var opts = typeof viewOrOpts === 'string' ? { view: viewOrOpts } : (viewOrOpts || { view: 'main_narrative' });
    try { return eng.toJson(compiledDef, st, opts) || ''; } catch (e) { return ''; }
  }
  function getSchemaText(opts) {
    opts = opts || {};
    var eng = getEngine();
    var st = getLogicalState();
    if (!eng || typeof eng.schemaText !== 'function' || !st || !compiledDef) { return ''; }
    var defToUse = compiledDef;
    if (opts.includeInternal) {
      defToUse = Object.assign({}, compiledDef, {
        internal: ['meta', 'scene.floors', 'imagetags']
      });
    }
    var stToUse = st;
    if (Array.isArray(opts.onlyModules)) {
      var activeMap = {};
      var modNames = Object.keys(compiledDef.modules || {});
      for (var i = 0; i < modNames.length; i++) {
        activeMap[modNames[i]] = opts.onlyModules.indexOf(modNames[i]) >= 0;
      }
      stToUse = Object.assign({}, st, {
        engineState: Object.assign({}, st.engineState, { activeModules: activeMap })
      });
    }
    try { return eng.schemaText(defToUse, stToUse) || ''; } catch (e) { return ''; }
  }
  function getGuide(tagOrOpts) {
    var eng = getEngine();
    var st = getLogicalState();
    if (!eng || typeof eng.guide !== 'function' || !st || !compiledDef) { return ''; }
    if (typeof tagOrOpts === 'string' || tagOrOpts === undefined) {
      try { return eng.guide(compiledDef, st, tagOrOpts) || ''; } catch (e) { return ''; }
    }
    var opts = tagOrOpts || {};
    if (Array.isArray(opts.onlyModules)) {
      var parts = [];
      for (var i = 0; i < opts.onlyModules.length; i++) {
        try {
          var g = eng.guide(compiledDef, st, opts.onlyModules[i]);
          if (g && svTrim(g)) { parts.push(svTrim(g)); }
        } catch (e) { }
      }
      if (opts.includeListWarnings !== false && typeof eng.listWarnings === 'function') {
        try {
          var warns = eng.listWarnings(compiledDef, st, function () { return false; }) || [];
          for (var w = 0; w < warns.length; w++) {
            if (warns[w]) { parts.push(warns[w]); }
          }
        } catch (e) { }
      }
      return parts.join('\n');
    }
    try { return eng.guide(compiledDef, st) || ''; } catch (e) { return ''; }
  }
  function getLastFeedback() {
    if (!ready()) { return []; }
    try {
      var hist = typeof lease.controller.getHistory === 'function' ? lease.controller.getHistory() : [];
      var cur = null;
      for (var i = 0; i < hist.length; i++) {
        if (hist[i] && hist[i].current) { cur = hist[i]; break; }
      }
      if (!cur && hist.length) { cur = hist[hist.length - 1]; }
      return (cur && Array.isArray(cur.feedback)) ? cur.feedback : [];
    } catch (e) { return []; }
  }
  function parseOperations(text) {
    var eng = getEngine();
    if (!eng || typeof eng.parseOperations !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    return eng.parseOperations(text);
  }
  async function previewOps(ops) {
    if (!ready() || typeof lease.controller.preview !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    return lease.controller.preview(ops);
  }
  function getHistory() {
    if (!ready() || typeof lease.controller.getHistory !== 'function') { return []; }
    try { return lease.controller.getHistory() || []; } catch (e) { return []; }
  }
  async function inspectCommit(commitId) {
    if (!ready() || typeof lease.controller.inspectCommit !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    return lease.controller.inspectCommit(commitId);
  }
  async function compareCommits(beforeId, afterId) {
    if (!ready() || typeof lease.controller.compareCommits !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    return lease.controller.compareCommits(beforeId, afterId);
  }
  async function undoUser(opts) {
    if (!ready() || typeof lease.controller.undoUser !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    var r = await lease.controller.undoUser(opts || {});
    notify();
    return r;
  }
  async function replayMessage(index) {
    if (!ready() || typeof lease.controller.replayMessage !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    var r = await lease.controller.replayMessage(index);
    notify();
    return r;
  }
  async function replayFrom(index) {
    if (!ready() || typeof lease.controller.replayFrom !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    var r = await lease.controller.replayFrom(index);
    notify();
    return r;
  }
  async function reprocessLatest() {
    if (!ready() || typeof lease.controller.reprocessLatest !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    var r = await lease.controller.reprocessLatest();
    notify();
    return r;
  }
  async function rebuild() {
    if (!lease || !lease.controller || typeof lease.controller.rebuild !== 'function') { throw new Error('SOLVE 内核未就绪'); }
    var r = await lease.controller.rebuild();
    notify();
    return r;
  }
  function getValue(path) {
    if (!ready() || typeof lease.controller.getValue !== 'function') { return undefined; }
    try { return lease.controller.getValue(path); } catch (e) { return undefined; }
  }
  function formatNarrativeContext() {
    if (!ready()) { return ''; }
    return formatKamiNarrativeContext(getNarrativeCharacters());
  }
  function formatThreadsContext() {
    if (!ready()) { return ''; }
    return formatKamiThreadsContext(getNarrativeThreads());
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
    var archiveVer = (d && svIsObj(d.meta) && typeof d.meta.schemaVersion === 'number') ? d.meta.schemaVersion : KAMI_SOLVE_SCHEMA_VERSION;
    return {
      phase: state.phase,
      sessionPhase: sessionPhase,
      mode: state.mode,
      version: state.version,
      schemaVersion: KAMI_SOLVE_SCHEMA_VERSION,
      archiveSchemaVersion: archiveVer,
      defId: KAMI_SOLVE_DEF_ID,
      round: getRound(),
      error: state.error || (dirty ? (cs.reason || 'SOLVE 历史状态未对齐') : '') || sessionErr,
      dirty: dirty,
      chatId: chatId,
      ready: ready(),
      characterCount: getAllCharacters().length,
      threadCount: Object.keys(getNarrativeThreads()).length,
      worldCount: Object.keys(getWorldEntries()).length,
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
    compiledDef = null;
    kernelRef = null;
    subs = [];
  }

  return {
    connect: connect,
    ready: ready,
    status: status,
    getEngine: getEngine,
    getController: getController,
    getData: getData,
    getRound: getRound,
    getValue: getValue,
    getUnifiedCharacters: getUnifiedCharacters,
    getNarrativeCharacters: getNarrativeCharacters,
    getVisualCharacters: getVisualCharacters,
    getOutfits: getVisualOutfits,
    getVisualOutfits: getVisualOutfits,
    getFolders: getVisualFolders,
    getVisualFolders: getVisualFolders,
    setVisualFolders: setVisualFolders,
    createVisualFolder: createVisualFolder,
    renameVisualFolder: renameVisualFolder,
    deleteVisualFolder: deleteVisualFolder,
    getAllCharacters: getAllCharacters,
    getFloorImagetags: getFloorImagetags,
    setFloorImagetags: setFloorImagetags,
    deleteFloorImagetags: deleteFloorImagetags,
    upsertCharacter: upsertCharacter,
    upsertVisualCharacter: function (id, visual, meta) { return upsertCharacter(id, null, visual, meta); },
    upsertNarrativeCharacter: function (id, narrative, meta) { return upsertCharacter(id, narrative, null, meta); },
    removeCharacter: removeCharacter,
    deleteVisualCharacter: removeCharacter,
    deleteNarrativeCharacter: removeCharacter,
    upsertOutfit: upsertOutfit,
    upsertVisualOutfit: upsertOutfit,
    removeOutfit: removeOutfit,
    deleteVisualOutfit: removeOutfit,
    submitOps: submitOps,
    getThreads: getNarrativeThreads,
    getNarrativeThreads: getNarrativeThreads,
    upsertThread: upsertThread,
    stepThread: stepThread,
    removeThread: removeThread,
    deleteThread: removeThread,
    getWorldEntries: getWorldEntries,
    upsertWorldEntry: upsertWorldEntry,
    removeWorldEntry: removeWorldEntry,
    transferWallet: transferWallet,
    getSceneCurrent: getSceneCurrent,
    getFloorScene: getFloorScene,
    setFloorScene: setFloorScene,
    setSceneState: setFloorScene,
    deleteFloorScene: deleteFloorScene,
    updateSceneCurrent: updateSceneCurrent,
    setModule: setModule,
    getModules: getModules,
    setSettings: setSettings,
    getSettings: getSettings,
    getContextPreview: getContextPreview,
    projectToon: projectToon,
    projectJson: projectJson,
    getSchemaText: getSchemaText,
    getGuide: getGuide,
    getLastFeedback: getLastFeedback,
    parseOperations: parseOperations,
    previewOps: previewOps,
    getHistory: getHistory,
    inspectCommit: inspectCommit,
    compareCommits: compareCommits,
    undoUser: undoUser,
    replayMessage: replayMessage,
    replayFrom: replayFrom,
    reprocessLatest: reprocessLatest,
    rebuild: rebuild,
    blockTags: KAMI_SOLVE_BLOCK_TAGS,
    formatNarrativeContext: formatNarrativeContext,
    formatThreadsContext: formatThreadsContext,
    formatSceneContext: formatSceneContext,
    subscribe: subscribe,
    dispose: dispose
  };
}
