/* SOLVE Kernel v1 接入桥（Schema v6 · 定义 kami-official-v1 · 命名空间 'kami'）：
 * 1) 优先避让复用页面上已有的 window.__SOLVE_KERNEL__（abiVersion === 1，零下载）。
 * 2) 否则按源列表拉取 kernel-manifest.json + SHA-256 校验 + IndexedDB 离线缓存加载（允许用户配置自定义源）。
 * 3) 以 scope='all-chats' + macroPrefix='kami' + blockTags={ model:'kami_vars' } 打开 'kami' 命名空间（省略 mutual 避免污染聊天正文与强制预先建锚）。
 * 4) 全面启用 SOLVE Kernel v1 能力：
 *    - 6 主干模块：scene / characters / threads / map / world / illustration
 *    - 9 个实体集合、角色与世界子开关，属性和量表互斥组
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

export var KAMI_SOLVE_SCHEMA_VERSION = 6;
export var KAMI_SOLVE_DEF_ID = 'kami-official-v1';
export var KAMI_SOLVE_DEF_VERSION = '1.0.0';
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
  var maxSteps = Number.isFinite(maxRaw) ? Math.max(1, Math.round(maxRaw)) : 4;
  var progRaw = src.progress !== undefined ? Number(src.progress) : (base.progress !== undefined ? Number(base.progress) : 0);
  var progress = Number.isFinite(progRaw) ? Math.max(0, Math.min(maxSteps, Math.round(progRaw))) : 0;
  var stRaw = src.status !== undefined ? svTrim(src.status) : svTrim(base.status || 'active');
  var status = (stRaw === 'paused' || stRaw === 'dormant') ? 'paused' : ((stRaw === 'resolved' || stRaw === 'failed') ? stRaw : 'active');
  var visRaw = src.visibility !== undefined ? svTrim(src.visibility) : svTrim(base.visibility || 'hidden');
  var visibility = (visRaw === 'known' || visRaw === 'parallel') ? visRaw : 'hidden';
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
  var hasTop = !!(svTrim(raw.tier) || svTrim(raw.role) || svTrim(raw.status) || svTrim(raw.condition) || svTrim(raw.intro) || svTrim(raw.appearance) || svTrim(raw.age) || svTrim(raw.alias) || svTrim(raw.rank) || svTrim(raw.longGoal) || svTrim(raw.shortGoal));
  var hasProf = !!(prof && svHasAnyKey(prof, KAMI_PROFILE_FIELDS));
  var hasRels = svIsObj(raw.relations) && Object.keys(raw.relations).length > 0;
  var hasNsfw = svIsObj(raw.nsfw) && svHasAnyKey(raw.nsfw, ['style', 'prefs', 'hiddenPrefs', 'state', 'libido', 'experience']);
  var hasRpg = (svIsObj(raw.rpg) && svHasAnyKey(raw.rpg, ['rank', 'meters', 'stats', 'skills', 'effects', 'wallet', 'bag']))
    || (svIsObj(raw.items) && Object.keys(raw.items).length > 0)
    || (svIsObj(raw.abilities) && Object.keys(raw.abilities).length > 0);
  if (!hasTop && !hasProf && !hasRels && !hasNsfw && !hasRpg) { return null; }
  var out = {};
  if (svTrim(raw.name)) { out.name = svTrim(raw.name); }
  if (svTrim(raw.tier)) { out.tier = svTrim(raw.tier); }
  if (svTrim(raw.role)) { out.role = svTrim(raw.role); }
  var st = svTrim(raw.status || raw.condition);
  if (st) { out.status = st; }
  var ageG = svTrim((prof && prof.ageGender) || raw.age);
  if (ageG) { out.ageGender = ageG; }
  var app = svTrim((prof && prof.appearance) || raw.appearance);
  if (app) { out.appearanceText = app; }
  if (prof && svTrim(prof.personality)) { out.personality = svTrim(prof.personality); }
  if (prof && svTrim(prof.speech)) { out.speech = svTrim(prof.speech); }
  var bg = svTrim((prof && prof.background) || raw.intro);
  if (bg) { out.background = bg; }
  var mot = svTrim((prof && prof.goal) || raw.longGoal || raw.shortGoal);
  if (mot) { out.motivation = mot; }
  if (prof && Array.isArray(prof.log) && prof.log.length) { out.log = svClone(prof.log); }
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
      threads: '剧情线',
      'threads.*.title': '标题',
      'threads.*.actor': '主导方',
      'threads.*.status': '状态',
      'threads.*.progress': '进度',
      'threads.*.maxSteps': '满格格数',
      'threads.*.stage': '当前阶段',
      'threads.*.trigger': '满格触发',
      'threads.*.visibility': '类型',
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
      threads: { type: 'record', entity: 'thread', hint: '剧情线（明线/暗线/平行线）；建议 t_ 前缀（如 t_audit），新建至少写 title' },
      'threads.*.title': { type: 'string', hint: '简短事件标题' },
      'threads.*.actor': { type: 'string', hint: '主导 NPC 或势力自由文本' },
      'threads.*.status': { type: 'enum', values: ['active', 'paused', 'resolved', 'failed'] },
      'threads.*.progress': { type: 'int', min: 0, hint: '使用 $inc 拨动进度（遵守单次上限，且不可超过 maxSteps）' },
      'threads.*.maxSteps': { type: 'int', min: 1, hint: '满格格数，默认 4' },
      'threads.*.stage': { type: 'string', hint: '当前阶段简述' },
      'threads.*.trigger': { type: 'string', hint: '满格后自然发生的事件' },
      'threads.*.visibility': { type: 'enum', values: ['known', 'hidden', 'parallel'], hint: 'known=明线（主角已知）；hidden=暗线（幕后酝酿，防全知）；parallel=平行线（叙事视角外随时间自然推进的独立剧情，未交汇前主角不可察觉）' },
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

function svExtractTimeScalar(val) {
  if (val === undefined || val === null || val === '') { return ''; }
  if (typeof val === 'number') { return Number.isFinite(val) ? val : ''; }
  var s = svTrim(val);
  if (!s) { return ''; }
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    var n = Number(s);
    if (Number.isFinite(n)) { return n; }
  }
  return s.slice(0, 80);
}
function svStripInternalFromCollection(collObj, stripKeys) {
  if (!svIsObj(collObj)) { return undefined; }
  var out = {};
  var ids = Object.keys(collObj);
  for (var i = 0; i < ids.length; i++) {
    var ent = collObj[ids[i]];
    if (!svIsObj(ent)) { continue; }
    var copy = Object.assign({}, ent);
    for (var s = 0; s < stripKeys.length; s++) { delete copy[stripKeys[s]]; }
    var cleaned = svPruneEmpty(copy);
    if (cleaned) { out[ids[i]] = cleaned; }
  }
  return Object.keys(out).length ? out : undefined;
}
function svBuildUnifiedViews(host) {
  var MEDIA_STRIP = ['visual', 'folder', 'thumb', 'image'];
  return {
    main_narrative: function (data) {
      if (!svIsObj(data)) { return svToHostJson({}, host); }
      var out = {};
      if (svIsObj(data.meta)) {
        var meta = svPruneEmpty(data.meta);
        if (meta) { out.meta = meta; }
      }
      var keepColls = ['characters', 'places', 'items', 'abilities', 'lore', 'factions', 'buildings'];
      for (var ci = 0; ci < keepColls.length; ci++) {
        var ck = keepColls[ci];
        var cleaned = svStripInternalFromCollection(data[ck], MEDIA_STRIP);
        if (cleaned) { out[ck] = cleaned; }
      }
      if (svIsObj(data.threads)) {
        var threadsOut = {};
        var tKeys = Object.keys(data.threads);
        for (var ti = 0; ti < tKeys.length; ti++) {
          var tk = tKeys[ti];
          var tr = data.threads[tk];
          if (!svIsObj(tr) || tr.status === 'resolved' || tr.status === 'failed') { continue; }
          var ct = svPruneEmpty(tr);
          if (ct) { threadsOut[tk] = ct; }
        }
        if (Object.keys(threadsOut).length) { out.threads = threadsOut; }
      }
      return svToHostJson(out, host);
    },
    postproc_all: function (data) {
      if (!svIsObj(data)) { return svToHostJson({}, host); }
      var out = {};
      var allKeys = ['meta', 'characters', 'threads', 'places', 'items', 'abilities', 'lore', 'factions', 'buildings', 'outfits', 'folders'];
      for (var i = 0; i < allKeys.length; i++) {
        var k = allKeys[i];
        if (!svIsObj(data[k])) { continue; }
        var c = svPruneEmpty(data[k]);
        if (c && Object.keys(c).length) { out[k] = c; }
      }
      return svToHostJson(out, host);
    },
    postproc_visual: function (data) {
      if (!svIsObj(data)) { return svToHostJson({}, host); }
      var vNext = {};
      if (svIsObj(data.characters)) {
        var vChars = {};
        var vcKeys = Object.keys(data.characters);
        for (var ci = 0; ci < vcKeys.length; ci++) {
          var ck = vcKeys[ci];
          var ch = data.characters[ck];
          if (!svIsObj(ch) || !svIsObj(ch.visual)) { continue; }
          var cv = svPruneEmpty(ch.visual);
          if (!cv) { continue; }
          var obj = { visual: cv };
          if (svTrim(ch.name)) { obj.name = svTrim(ch.name); }
          if (svTrim(ch.alias)) { obj.aliases = [svTrim(ch.alias)]; }
          else if (Array.isArray(ch.aliases) && ch.aliases.length) { obj.aliases = ch.aliases; }
          if (svTrim(ch.folder)) { obj.folder = svTrim(ch.folder); }
          vChars[ck] = obj;
        }
        if (Object.keys(vChars).length) { vNext.characters = vChars; }
      }
      var outfits = svFoldVisualOutfits(data.outfits, data.characters);
      if (outfits) { vNext.outfits = outfits; }
      if (svIsObj(data.folders)) {
        var f = svPruneEmpty(data.folders);
        if (f) { vNext.folders = f; }
      }
      return svToHostJson(vNext, host);
    }
  };
}

export function buildKamiSolveDefinition(z, engineApi, host) {
  var csFn = (engineApi && typeof engineApi.compileStructure === 'function')
    ? engineApi.compileStructure
    : (typeof compileStructure === 'function' ? compileStructure : null);
  var structDesc = (engineApi && engineApi.structureDescription)
    ? engineApi.structureDescription
    : (typeof KAMI_OFFICIAL_STRUCTURE !== 'undefined' ? KAMI_OFFICIAL_STRUCTURE : null);
  if (!csFn || !structDesc) {
    throw new Error('缺少 compileStructure 或 KAMI_OFFICIAL_STRUCTURE，无法构建 kami-official-v1 定义');
  }
  var compiled = csFn(structDesc, {
    z: z,
    EntityGraph: engineApi && engineApi.EntityGraph
  });
  var SolveErrWrapped = (engineApi && typeof engineApi.SolveError === 'function') ? engineApi.SolveError : null;
  var baseValidate = compiled.validateState;
  compiled.validateState = function (st) {
    if (typeof baseValidate === 'function') { baseValidate(st); }
    var data = (st && svIsObj(st.data)) ? st.data : {};
    var thrMap = svIsObj(data.threads) ? data.threads : {};
    var tids = Object.keys(thrMap);
    for (var ti = 0; ti < tids.length; ti++) {
      var tid = tids[ti];
      var t = thrMap[tid];
      if (!svIsObj(t)) { continue; }
      var p = Number(t.progress);
      var mx = Number(t.maxSteps);
      if (Number.isFinite(p) && Number.isFinite(mx) && mx >= 1 && p > mx) {
        var msg = '剧情线 ' + tid + ' 的进度 ' + p + ' 不能超过总步数 ' + mx;
        if (SolveErrWrapped) { throw new SolveErrWrapped('THREAD_PROGRESS_OVER_MAX', msg, '/threads/' + tid + '/progress'); }
        throw new Error(msg);
      }
    }
  };
  compiled.views = svBuildUnifiedViews(host);
  if (host && compiled.initialData !== undefined) {
    compiled.initialData = svToHostJson(compiled.initialData, host);
  }
  return compiled;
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
      '类型：' + (d.visibility === 'known' ? '明线' : d.visibility === 'parallel' ? '平行线（叙事视角外随时间自然推进，未交汇前主角不可凭空察觉）' : '暗线（场外酝酿，遵循防全知原则，未暴露前主角不可凭空察觉）')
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

/* 仅包装当前 kami 会话的执行入口。内核自动读块、预演、回放和面板写入
 * 共用这份校验。每次使用独立的定义副本，不改共享内核、存档结构或其他命名空间。 */
function svOpenThreads(threads) {
  var out = {};
  Object.keys(threads || {}).forEach(function (id) {
    var t = threads[id];
    if (t && t.status !== 'resolved' && t.status !== 'failed') { out[id] = t; }
  });
  return out;
}

function svGuardCore(ctrl, host, engine) {
  var core = ctrl.core;
  if (!core || typeof core.execute !== 'function' || !core.definition || !core.definition.lists || !core.definition.lists.threads) {
    throw new Error('当前内核不支持变量写入校验，请更新 SOLVE');
  }
  var original = core.execute;
  var def = core.definition;
  var lists = Object.assign({}, def.lists);
  delete lists.threads; // 其他清单仍由内核检查，剧情线按未结案数量计算
  function reject(code, message, path) {
    if (engine.SolveError) { throw new engine.SolveError(code, message, path); }
    throw new Error(message);
  }
  function same(a, b) { return a === b || JSON.stringify(a) === JSON.stringify(b); }
  function checkWriter(prev, next, modes, source) {
    var isMain = source === 'inline';
    var roots = { abilities: 'characters', items: 'characters',
      threads: 'threads', places: 'map', lore: 'world', factions: 'world', buildings: 'world' };
    Object.keys(roots).forEach(function (root) {
      if (modes[roots[root]] !== source && !same(prev[root], next[root])) {
        reject('KAMI_MODULE_OWNER', '当前模型无权更新 ' + root, '/' + root);
      }
    });
    var metaOwners = { present: 'characters', location: 'map' };
    Object.keys(Object.assign({}, prev.meta, next.meta)).forEach(function (key) {
      if (key === 'round') { return; }
      if (modes[metaOwners[key] || 'scene'] !== source && !same(prev.meta[key], next.meta[key])) {
        reject('KAMI_MODULE_OWNER', '当前模型无权更新 meta.' + key, '/meta/' + key);
      }
    });
    var canVisual = !isMain && modes.illustration === 'postproc';
    if (!canVisual && !same(prev.outfits, next.outfits)) {
      reject('KAMI_VISUAL', '当前模型不能修改衣柜', '/outfits');
    }
    var oldChars = prev.characters || {}, newChars = next.characters || {};
    Object.keys(Object.assign({}, oldChars, newChars)).forEach(function (id) {
      var a = oldChars[id] || {}, b = newChars[id] || {};
      if (!canVisual && (!same(a.visual, b.visual) || a.folder !== b.folder)) {
        reject('KAMI_VISUAL', '当前模型不能修改角色视觉资料', '/characters/' + id);
      }
      if (modes.characters === source) { return; }
      if (!canVisual || !newChars[id]) {
        if (!same(oldChars[id], newChars[id])) { reject('KAMI_MODULE_OWNER', '当前模型无权更新角色档案', '/characters/' + id); }
      } else if (oldChars[id]) {
        Object.keys(Object.assign({}, a, b)).forEach(function (key) {
          if (key !== 'visual' && key !== 'folder' && !same(a[key], b[key])) {
            reject('KAMI_MODULE_OWNER', '仅允许更新角色视觉资料', '/characters/' + id + '/' + key);
          }
        });
      }
    });
  }
  async function execute(ops, before, ctx) {
    var inputs = ctx && ctx.authorInputs || {};
    var isModel = ctx && ctx.source === 'model';
    var source = isModel || inputs.sourceTag === 'main-inline' ? 'inline'
      : (inputs.sourceTag === 'postproc' || inputs.sourceTag === 'postproc-visual') ? 'postproc' : '';
    var hub = host && host.KamiVars;
    var modes = inputs.kamiModes || (hub && hub.getModes ? hub.getModes() : null);
    // 主模型的 authorInputs 随动作一起保存，重放时沿用原楼的分工。
    if (isModel && modes && !inputs.kamiModes && ctx.authorInputs && Object.isExtensible(inputs)) {
      inputs.kamiModes = Object.assign({}, modes);
    }
    var previous = before.data;
    var max = ((before.engineState.settings || {}).lists || {}).threads || def.lists.threads;
    var allowed = Math.max(max.max, Object.keys(svOpenThreads(previous.threads)).length);
    var local = Object.create(core);
    local.definition = Object.assign({}, def, {
      lists: lists,
      validateState: function (st, context) {
        var next = st.data;
        if (Object.keys(svOpenThreads(next.threads)).length > allowed) {
          reject('LIST_FULL', '未结案剧情线已满，请先结案或调高上限', '/threads');
        }
        if (source) {
          var a = previous.lore || {}, b = next.lore || {};
          Object.keys(Object.assign({}, a, b)).forEach(function (id) {
            if (((a[id] && a[id].source === '玩家') || (b[id] && b[id].source === '玩家')) && !same(a[id], b[id])) {
              reject('KAMI_PLAYER_LORE', '模型不能创建、修改或删除玩家设定', '/lore/' + id);
            }
          });
          if (modes) { checkWriter(previous, next, modes, source); }
        }
        return def.validateState(st, context);
      }
    });
    return original.call(local, ops, before, ctx);
  }
  core.execute = execute;
  return function () { if (core.execute === execute) { core.execute = original; } };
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
  var releaseGuard = null;
  function bindControllerWatch(forceNotify) {
    if (!lease || !lease.sessions) { return; }
    var ctrl = lease.controller || null;
    if (ctrl !== boundCtrl) {
      if (unwatchCtrl) { try { unwatchCtrl(); } catch (e) { } unwatchCtrl = null; }
      if (releaseGuard) { releaseGuard(); releaseGuard = null; }
      if (ctrl) { releaseGuard = svGuardCore(ctrl, host, kernelRef.engine); }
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
        aliases: Array.isArray(r.aliases) ? svClone(r.aliases) : (svTrim(r.alias) ? [svTrim(r.alias)] : []),
        tier: svTrim(r.tier),
        role: svTrim(r.role),
        status: svTrim(r.status || r.condition),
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
    var src = (d && svIsObj(d.lore)) ? d.lore : ((d && svIsObj(d.world)) ? d.world : {});
    var out = {};
    var ids = Object.keys(src);
    for (var i = 0; i < ids.length; i++) {
      var r = src[ids[i]];
      if (!svIsObj(r)) { continue; }
      if (r.title !== undefined && r.name === undefined) {
        out[ids[i]] = {
          id: ids[i],
          name: svTrim(r.title),
          kind: svTrim(r.kind || '世界观'),
          summary: svTrim(r.content || ''),
          secret: svTrim(r.truth || ''),
          known: r.known !== false,
          status: '',
          parent: null,
          links: Array.isArray(r.related) ? svNormLinks(r.related) : [],
          source: r.source === '玩家' ? '玩家' : '剧情'
        };
      } else {
        out[ids[i]] = Object.assign(svNormWorldObj(r, null), { id: ids[i] });
      }
    }
    return out;
  }
  function getPlaces() {
    var d = getData();
    return (d && svIsObj(d.places)) ? svClone(d.places) : {};
  }
  function getFactions() {
    var d = getData();
    return (d && svIsObj(d.factions)) ? svClone(d.factions) : {};
  }
  function getBuildings() {
    var d = getData();
    return (d && svIsObj(d.buildings)) ? svClone(d.buildings) : {};
  }
  function getItems() {
    var d = getData();
    return (d && svIsObj(d.items)) ? svClone(d.items) : {};
  }
  function getAbilities() {
    var d = getData();
    return (d && svIsObj(d.abilities)) ? svClone(d.abilities) : {};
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
    if (d && svIsObj(d.meta)) {
      var m = d.meta;
      var tm = svIsObj(m.time) ? m.time : {};
      var hourStr = '';
      var minStr = '';
      if (tm.hour !== undefined && tm.hour !== null && tm.hour !== '') {
        hourStr = String(tm.hour);
      } else if (svTrim(tm.clock || '')) {
        var clockParts = svTrim(tm.clock).split(':');
        hourStr = clockParts[0] ? svTrim(clockParts[0]) : '';
        minStr = clockParts[1] ? svTrim(clockParts[1]) : '';
      }
      if (tm.minute !== undefined && tm.minute !== null && tm.minute !== '') {
        minStr = String(tm.minute);
      }
      var locId = svStripAt(m.location);
      var places = svIsObj(d.places) ? d.places : {};
      var locObj = (locId && svIsObj(places[locId])) ? places[locId] : null;
      var region = svTrim(m.region || '');
      if (!region && locObj && locObj.parent && svIsObj(places[locObj.parent])) {
        region = svTrim(places[locObj.parent].name || '');
      }
      var placeName = (locObj && svTrim(locObj.name)) ? svTrim(locObj.name) : svTrim(m.place || '');
      return {
        calendar: svTrim(tm.calendar !== undefined ? tm.calendar : (tm.era || '')),
        year: (tm.year !== undefined && tm.year !== null && tm.year !== 0 && tm.year !== '') ? String(tm.year) : '',
        month: (tm.month !== undefined && tm.month !== null && tm.month !== 0 && tm.month !== '') ? String(tm.month) : '',
        day: (tm.day !== undefined && tm.day !== null && tm.day !== 0 && tm.day !== '') ? String(tm.day) : '',
        weekday: svTrim(tm.weekday || ''),
        festival: svTrim(tm.festival || ''),
        hour: hourStr,
        minute: minStr,
        region: region,
        place: placeName,
        weather: svTrim(m.weather || ''),
        temperature: (m.temperature !== undefined && m.temperature !== null) ? String(m.temperature) : '',
        present: Array.isArray(m.present) ? svCleanPresentList(m.present) : [],
        locationId: locId || null,
        mood: svTrim(m.mood || '')
      };
    }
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
    var colls = ['characters', 'threads', 'places', 'items', 'abilities', 'lore', 'buildings', 'factions', 'outfits', 'world'];
    for (var i = 0; i < colls.length; i++) {
      var c = colls[i];
      if (c === collectionKey) { continue; }
      if (svIsObj(d[c]) && Object.prototype.hasOwnProperty.call(d[c], id)) { return true; }
    }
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
    var typeToColl = {
      character: 'characters',
      place: 'places',
      faction: 'factions',
      lore: 'lore',
      building: 'buildings',
      item: 'items',
      ability: 'abilities',
      thread: 'threads',
      world: 'lore'
    };
    var allow = Array.isArray(allowTypes) && allowTypes.length ? allowTypes : Object.keys(typeToColl);
    var out = [];
    for (var i = 0; i < clean.length; i++) {
      var id = clean[i];
      var hit = false;
      for (var t = 0; t < allow.length; t++) {
        var coll = typeToColl[allow[t]];
        if (coll && svIsObj(d[coll]) && Object.prototype.hasOwnProperty.call(d[coll], id)) { hit = true; break; }
      }
      if (hit) { out.push(id); }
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
  function getHeadId() {
    var ctrl = getController();
    return ctrl && ctrl.runtime ? ctrl.runtime.headId : undefined;
  }
  async function submitOps(ops, opts) {
    if (!ready()) { throw new Error('SOLVE 内核未就绪：' + (status().error || state.phase)); }
    ensureAssistantExists();
    var withResets = attachOutfitOverrideResets(ops, getData());
    var atomic = !!(opts && typeof opts === 'object' && opts.atomic === true);
    var batch = Array.isArray(withResets) ? (withResets.length === 1 ? withResets[0] : (atomic ? { $group: withResets } : withResets)) : withResets;
    var ctrl = lease.controller;
    var prev = ctrl.runtime && ctrl.runtime.getCommit();
    var submitOpts = {};
    if (opts && opts.expectedHead) { submitOpts.expectedHead = opts.expectedHead; }
    if (opts && svIsObj(opts.authorInputs)) { submitOpts.authorInputs = opts.authorInputs; }
    if (opts && opts.guard) { opts.guard(); }
    var commit = await ctrl.submit(batch, submitOpts);
    var feedback = commit.feedback || [];
    // 同一候选回复的后续提交会带上此前所有反馈，不能把上次失败算给本次。
    if (prev && commit.parentId === prev.parentId && commit.actions.length > prev.actions.length) {
      feedback = feedback.slice(prev.feedback.length);
    }
    var errors = feedback.filter(function (f) { return f.level === 'L3'; });
    if (errors.length) {
      throw new Error(errors.map(function (f) { return (f.path ? f.path + ' ' : '') + (f.message || f.code); }).join('；'));
    }
    var postSt = controllerStatus();
    if (!postSt.ready) {
      notify();
      throw new Error('SOLVE 写入后状态未对齐：' + (postSt.reason || '历史存在分叉'));
    }
    notify();
    return commit;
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
  function svExtractCharV6Patch(raw) {
    if (!svIsObj(raw)) { return null; }
    var out = {};
    var roleMap = { '主角': '用户角色', '核心': '核心角色', '配角': '次要配角', '龙套': '次要配角' };
    if (raw.role !== undefined && svTrim(raw.role)) {
      var rStr = svTrim(raw.role);
      var validRoles = ['用户角色', '核心角色', '主要配角', '次要配角', '一次性敌人'];
      out.role = validRoles.indexOf(rStr) >= 0 ? rStr : (roleMap[rStr] || '次要配角');
    } else if (raw.tier !== undefined && svTrim(raw.tier)) {
      out.role = roleMap[svTrim(raw.tier)] || '次要配角';
    }
    if (raw.alias !== undefined) { out.alias = svTrim(raw.alias); }
    else if (Array.isArray(raw.aliases) && raw.aliases.length) { out.alias = svTrim(raw.aliases[0]); }
    if (raw.age !== undefined) { out.age = svTrim(raw.age); }
    if (raw.intro !== undefined) { out.intro = svTrim(raw.intro); }
    if (raw.appearance !== undefined) { out.appearance = svTrim(raw.appearance); }
    if (raw.condition !== undefined) { out.condition = svTrim(raw.condition); }
    else if (raw.status !== undefined) { out.condition = svTrim(raw.status); }
    if (Array.isArray(raw.tags)) { out.tags = raw.tags.map(svTrim).filter(Boolean); }
    if (raw.longGoal !== undefined) { out.longGoal = svTrim(raw.longGoal); }
    if (raw.shortGoal !== undefined) { out.shortGoal = svTrim(raw.shortGoal); }
    if (raw.thoughts !== undefined) { out.thoughts = svTrim(raw.thoughts); }
    if (Array.isArray(raw.plan)) { out.plan = svClone(raw.plan); }
    if (svIsObj(raw.relations)) { out.relations = svClone(raw.relations); }
    if (svIsObj(raw.nsfw)) { out.nsfw = svClone(raw.nsfw); }
    if (raw.rank !== undefined) { out.rank = svTrim(raw.rank); }
    if (svIsObj(raw.special)) { out.special = svClone(raw.special); }
    if (svIsObj(raw.abilities)) { out.abilities = svClone(raw.abilities); }
    if (svIsObj(raw.gauges)) { out.gauges = svClone(raw.gauges); }
    if (svIsObj(raw.gaugesText)) { out.gaugesText = svClone(raw.gaugesText); }
    if (svIsObj(raw.effects)) { out.effects = svClone(raw.effects); }
    if (svIsObj(raw.items)) { out.items = svClone(raw.items); }
    var attrKeys = ['attributes_dnd', 'attributes_wod', 'attributes_fate', 'attributes_fu', 'attributes_coc'];
    for (var ai = 0; ai < attrKeys.length; ai++) {
      if (svIsObj(raw[attrKeys[ai]])) { out[attrKeys[ai]] = svClone(raw[attrKeys[ai]]); }
    }
    if (svIsObj(raw.profile)) {
      var pf = raw.profile;
      if (pf.ageGender !== undefined && out.age === undefined) { out.age = svTrim(pf.ageGender); }
      if (pf.appearance !== undefined && out.appearance === undefined) { out.appearance = svTrim(pf.appearance); }
      if (pf.background !== undefined && out.intro === undefined) { out.intro = svTrim(pf.background); }
      if (pf.goal !== undefined && out.longGoal === undefined) { out.longGoal = svTrim(pf.goal); }
      if (pf.mind !== undefined && out.thoughts === undefined) { out.thoughts = svTrim(pf.mind); }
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
    var v6 = svExtractCharV6Patch(charPatch);
    var charActive = isModuleActiveInSolve('characters');
    var drivesActive = charActive && isModuleActiveInSolve('drives');
    var socialActive = charActive && isModuleActiveInSolve('social');
    var rpgActive = charActive && isModuleActiveInSolve('rp');
    var assetsActive = charActive && isModuleActiveInSolve('assets');
    var nsfwActive = charActive && isModuleActiveInSolve('nsfw');
    var visActive = isModuleActiveInSolve('illustration');
    if (v6) {
      if (!charActive) {
        delete v6.role; delete v6.alias; delete v6.age; delete v6.intro;
        delete v6.appearance; delete v6.condition; delete v6.tags;
      }
      if (!drivesActive) { delete v6.longGoal; delete v6.shortGoal; delete v6.thoughts; delete v6.plan; }
      if (!socialActive) { delete v6.relations; }
      if (!rpgActive) {
        delete v6.rank; delete v6.special; delete v6.abilities; delete v6.gauges; delete v6.gaugesText; delete v6.effects;
        delete v6.attributes_dnd; delete v6.attributes_wod; delete v6.attributes_fate; delete v6.attributes_fu; delete v6.attributes_coc;
      }
      if (!assetsActive) { delete v6.items; }
      if (!nsfwActive) { delete v6.nsfw; }
      if (v6.relations) {
        var validRels = {};
        var uniMap = getUnifiedCharacters();
        var relIds = Object.keys(v6.relations);
        for (var rj = 0; rj < relIds.length; rj++) {
          var rid = svStripAt(relIds[rj]);
          if (rid && Object.prototype.hasOwnProperty.call(uniMap, rid)) { validRels[rid] = v6.relations[relIds[rj]]; }
        }
        v6.relations = validRels;
      }
    }
    var aliasFromMeta = '';
    if (Array.isArray(m.aliases) && m.aliases.length) { aliasFromMeta = svTrim(m.aliases[0]); }
    else if (visual && Array.isArray(visual.aliases) && visual.aliases.length) { aliasFromMeta = svTrim(visual.aliases[0]); }
    if (!exists) {
      var obj = { name: name || id };
      if (aliasFromMeta) { obj.alias = aliasFromMeta; }
      if (m.folder !== undefined && visActive) { obj.folder = svTrim(m.folder); }
      else if (visual && visual.folder !== undefined && visActive) { obj.folder = svTrim(visual.folder); }
      if (v6) { Object.assign(obj, v6); }
      if (svIsObj(visual) && visActive) {
        var vc = svClone(visual); delete vc.name; delete vc.aliases; delete vc.folder;
        if (Object.keys(vc).length) { obj.visual = vc; }
      }
      payload['characters.' + id] = obj;
      await submitOps({ $createEntity: payload });
      return id;
    }
    if (name) { payload['@' + id + '.name'] = name; }
    if (aliasFromMeta) { payload['@' + id + '.alias'] = aliasFromMeta; }
    if (m.folder !== undefined && visActive) { payload['@' + id + '.folder'] = svTrim(m.folder); }
    else if (visual && visual.folder !== undefined && visActive) { payload['@' + id + '.folder'] = svTrim(visual.folder); }
    if (v6) {
      var k6 = Object.keys(v6);
      for (var i6 = 0; i6 < k6.length; i6++) {
        payload['@' + id + '.' + k6[i6]] = v6[k6[i6]];
      }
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
    if (!id) { throw new Error('剧情线 ID 不能为空'); }
    if (entityExistsOutside(id, 'threads')) { id = svSafeId(id, 't_'); }
    var threads = getNarrativeThreads();
    var existing = threads[id] || null;
    var next = svNormThreadObj(patch, existing);
    next.links = filterValidEntityLinks(next.links, ['character', 'place', 'faction', 'lore', 'building']);
    if (!next.title) { throw new Error('剧情线标题不能为空'); }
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
    if (!id) { throw new Error('设定 ID 不能为空'); }
    if (entityExistsOutside(id, 'lore')) { id = svSafeId(id, 'l_'); }
    var d = getData() || {};
    var loreMap = svIsObj(d.lore) ? d.lore : {};
    var existing = svIsObj(loreMap[id]) ? loreMap[id] : null;
    var src = svIsObj(patch) ? patch : {};
    var validKinds = ['世界观', '历史', '规则', '秘密', '传闻'];
    var kRaw = svTrim(src.kind !== undefined ? src.kind : (existing ? existing.kind : '世界观'));
    var kind = validKinds.indexOf(kRaw) >= 0 ? kRaw : '世界观';
    var next = {
      title: svTrim(src.title !== undefined ? src.title : (src.name !== undefined ? src.name : (existing ? existing.title : ''))),
      kind: kind,
      content: svTrim(src.content !== undefined ? src.content : (src.summary !== undefined ? src.summary : (existing ? existing.content : ''))),
      truth: svTrim(src.truth !== undefined ? src.truth : (src.secret !== undefined ? src.secret : (existing ? existing.truth : ''))),
      known: src.known !== undefined ? !!src.known : (existing ? existing.known !== false : true),
      related: filterValidEntityLinks(
        src.related !== undefined ? src.related : (src.links !== undefined ? src.links : (existing ? existing.related : [])),
        ['character', 'place', 'faction', 'item', 'building', 'thread']
      ).filter(function (x) { return x !== id; }),
      source: (src.source === '玩家' || (existing && existing.source === '玩家' && src.source === undefined)) ? '玩家' : '剧情'
    };
    if (!next.title) { throw new Error('设定标题不能为空'); }
    var payload = {};
    if (!existing) {
      payload['lore.' + id] = next;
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
    var d = getData() || {};
    var loreMap = svIsObj(d.lore) ? d.lore : {};
    if (!Object.prototype.hasOwnProperty.call(loreMap, id)) { return; }
    await submitOps({ $deleteEntity: ['@' + id] });
  }
  async function transferWallet(fromCharId, toCharId, currencyOrItemId, amount) {
    var fromId = svStripAt(fromCharId);
    var toId = svStripAt(toCharId);
    var key = svTrim(currencyOrItemId);
    var amt = Number(amount);
    if (!fromId || !toId || fromId === toId) { throw new Error('转账双方角色 ID 无效'); }
    if (!key) { throw new Error('货币物品不能为空'); }
    if (!Number.isFinite(amt) || amt <= 0) { throw new Error('转账金额必须为正数'); }
    var items = getItems();
    var itemId = '';
    if (Object.prototype.hasOwnProperty.call(items, key)) {
      itemId = key;
    } else {
      var iKeys = Object.keys(items);
      for (var i = 0; i < iKeys.length; i++) {
        var it = items[iKeys[i]];
        if (svIsObj(it) && svTrim(it.name) === key) { itemId = iKeys[i]; break; }
      }
    }
    if (!itemId) { throw new Error('未在物品图鉴中找到货币：' + key); }
    var dest = {};
    dest['characters.' + toId + '.items.' + itemId + '.count'] = amt;
    var tr = {};
    tr['characters.' + fromId + '.items.' + itemId + '.count'] = dest;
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
  function svFindPlaceIdByName(placesObj, placeName) {
    var nm = svTrim(placeName);
    if (!nm || !svIsObj(placesObj)) { return null; }
    var ids = Object.keys(placesObj);
    for (var i = 0; i < ids.length; i++) {
      var p = placesObj[ids[i]];
      if (svIsObj(p) && svTrim(p.name) === nm) { return ids[i]; }
    }
    return null;
  }
  function svBuildSceneCurrentWrite(scenePatch, prevCur) {
    var nextCur = normalizeSceneState(scenePatch, prevCur, { includePresent: true });
    var charActive = isModuleActiveInSolve('characters');
    if (charActive) {
      nextCur.present = resolvePresentCharacterIds(
        (svIsObj(scenePatch) && (Object.prototype.hasOwnProperty.call(scenePatch, 'present') || Object.prototype.hasOwnProperty.call(scenePatch, '在场')))
          ? nextCur.present
          : prevCur.present
      );
    } else {
      delete nextCur.present;
    }
    var places = getPlaces();
    var patch = scenePatch || {};
    var moved = (patch.place !== undefined || patch['地点'] !== undefined) && nextCur.place !== prevCur.place;
    var clearId = patch.locationId === null || patch['地点ID'] === null;
    var lid = moved && patch.locationId === undefined && patch['地点ID'] === undefined ? '' : svStripAt(nextCur.locationId);
    if (clearId) { nextCur.locationId = null; }
    else if (lid && Object.prototype.hasOwnProperty.call(places, lid)) {
      nextCur.locationId = lid;
    } else if (svTrim(nextCur.place)) {
      nextCur.locationId = svFindPlaceIdByName(places, nextCur.place);
    } else {
      nextCur.locationId = null;
    }
    return nextCur;
  }
  function svApplySceneToMetaSet(payload, floorVal, nextCur, d) {
    payload['meta.time'] = {};
    ['calendar','year','month','day','weekday','festival','hour','minute'].forEach(function (key) {
      payload['meta.time'][key] = svExtractTimeScalar(floorVal[key]);
    });
    if (floorVal.region !== undefined) { payload['meta.region'] = svTrim(floorVal.region); }
    if (floorVal.place !== undefined) { payload['meta.place'] = svTrim(floorVal.place); }
    if (floorVal.weather !== undefined && svTrim(floorVal.weather)) { payload['meta.weather'] = svTrim(floorVal.weather); }
    if (floorVal.temperature !== undefined) { payload['meta.temperature'] = svExtractTimeScalar(floorVal.temperature); }
    if (floorVal.mood !== undefined && svTrim(floorVal.mood)) {
      var validMoods = ['日常', '紧张', '战斗', '悲伤', '浪漫', '神秘', '欢快', '恐怖'];
      if (validMoods.indexOf(svTrim(floorVal.mood)) >= 0) { payload['meta.mood'] = svTrim(floorVal.mood); }
    }
    if (Array.isArray(nextCur.present)) { payload['meta.present'] = nextCur.present; }
    var lid = svStripAt(nextCur.locationId);
    if (lid && d && svIsObj(d.places) && Object.prototype.hasOwnProperty.call(d.places, lid)) {
      payload['meta.location'] = lid;
      if (!svTrim(payload['meta.place'])) { payload['meta.place'] = svTrim(d.places[lid].name || ''); }
    } else if (d && d.meta && d.meta.location) {
      payload['meta.location'] = null;
    }
  }
  async function setFloorScene(floorKey, scenePatch, opts) {
    var fk = svTrim(floorKey);
    if (!fk) { throw new Error('楼层键不能为空'); }
    var prevFloor = getFloorScene(fk) || getSceneCurrent();
    var floorVal = normalizeSceneState(scenePatch, prevFloor, { includePresent: false });
    if (svIsObj(scenePatch) && svTrim(scenePatch.mood)) { floorVal.mood = svTrim(scenePatch.mood); }
    var payload = {};
    payload['scene.floors.' + fk] = floorVal;
    if (!opts || opts.updateCurrent !== false) {
      var d = getData();
      var prevCur = getSceneCurrent();
      var nextCur = svBuildSceneCurrentWrite(scenePatch, prevCur);
      svApplySceneToMetaSet(payload, floorVal, nextCur, d);
      if (opts && opts.keepLocation) { delete payload['meta.location']; }
      if (opts && opts.keepPresent) { delete payload['meta.present']; }
      var commit = await submitOps({ $set: payload }, opts);
      if (opts && opts.onCommit) { opts.onCommit(commit); }
      return nextCur;
    }
    var pastCommit = await submitOps({ $set: payload }, opts);
    if (opts && opts.onCommit) { opts.onCommit(pastCommit); }
    return floorVal;
  }
  async function deleteFloorScene(floorKey) {
    var fk = svTrim(floorKey);
    if (!fk) { return; }
    await submitOps({ $unset: ['scene.floors.' + fk] });
  }
  async function updateSceneCurrent(scenePatch) {
    var d = getData();
    var prev = getSceneCurrent();
    var next = svBuildSceneCurrentWrite(scenePatch, prev);
    var floorVal = normalizeSceneState(scenePatch, prev, { includePresent: false });
    if (svIsObj(scenePatch) && svTrim(scenePatch.mood)) { floorVal.mood = svTrim(scenePatch.mood); }
    var payload = {};
    svApplySceneToMetaSet(payload, floorVal, next, d);
    await submitOps({ $set: payload });
    return next;
  }
  var ensureUserInFlight = null;
  async function ensureUserCharacter(opts) {
    if (ensureUserInFlight) { return ensureUserInFlight; }
    ensureUserInFlight = (async function () {
      if (!ready()) { return { ok: false, skipped: true, reason: 'not-ready' }; }
      if (!isModuleActiveInSolve('characters')) { return { ok: false, skipped: true, reason: 'characters-off' }; }
      var d = getData() || {};
      var chars = svIsObj(d.characters) ? d.characters : {};
      var cids = Object.keys(chars);
      for (var i = 0; i < cids.length; i++) {
        var ch = chars[cids[i]];
        if (svIsObj(ch) && ch.role === '用户角色') {
          return { ok: true, existed: true, id: cids[i] };
        }
      }
      try { ensureAssistantExists(); } catch (e) {
        return { ok: false, skipped: true, reason: 'no-assistant' };
      }
      var ctx = (host && host.SillyTavern && typeof host.SillyTavern.getContext === 'function') ? host.SillyTavern.getContext() : null;
      var name = svTrim((opts && opts.name) || (ctx && (ctx.name1 || ctx.user_name)) || (host && host.name1) || '主角');
      if (!name) { name = '主角'; }
      var descRaw = '';
      if (opts && typeof opts.intro === 'string') { descRaw = opts.intro; }
      else if (ctx && ctx.powerUserSettings && typeof ctx.powerUserSettings.persona_description === 'string') {
        descRaw = ctx.powerUserSettings.persona_description;
      } else if (ctx && typeof ctx.persona_description === 'string') {
        descRaw = ctx.persona_description;
      }
      var intro = svTrim(descRaw).slice(0, 160);
      var candidates = ['player', 'user_mc'];
      var id = '';
      for (var ci = 0; ci < candidates.length; ci++) {
        if (!Object.prototype.hasOwnProperty.call(chars, candidates[ci]) && !entityExistsOutside(candidates[ci], 'characters')) {
          id = candidates[ci]; break;
        }
      }
      if (!id) {
        var seq = 1;
        while (Object.prototype.hasOwnProperty.call(chars, 'player_' + seq) || entityExistsOutside('player_' + seq, 'characters')) { seq++; }
        id = 'player_' + seq;
      }
      var entityObj = {
        name: name,
        role: '用户角色',
        intro: intro,
        condition: '正常'
      };
      var createMap = {};
      createMap['characters.' + id] = entityObj;
      var batch = [{ $createEntity: createMap }];
      var present = (svIsObj(d.meta) && Array.isArray(d.meta.present)) ? d.meta.present : [];
      if (!present.length) {
        batch.push({ $push: { 'meta.present': id } });
      }
      try {
        await submitOps(batch, {
          atomic: true,
          authorInputs: { sourceTag: 'auto-init', summary: '自动创建主角档案：' + name }
        });
        return { ok: true, created: true, id: id, name: name };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    })();
    try { return await ensureUserInFlight; } finally { ensureUserInFlight = null; }
  }
  async function mergeEntities(collection, keepIdRaw, dropIdRaw) {
    if (collection !== 'characters' && collection !== 'places') {
      return { ok: false, error: '目前仅支持合并角色（characters）或地点（places）' };
    }
    var keepId = svStripAt(keepIdRaw);
    var dropId = svStripAt(dropIdRaw);
    if (!keepId || !dropId || keepId === dropId) {
      return { ok: false, error: '请选择两个不同的实体进行合并' };
    }
    if (!ready()) { return { ok: false, error: 'SOLVE 内核未就绪' }; }
    var d = getData() || {};
    var coll = svIsObj(d[collection]) ? d[collection] : {};
    if (!svIsObj(coll[keepId]) || !svIsObj(coll[dropId])) {
      return { ok: false, error: '目标实体不存在' };
    }
    var keep = svClone(coll[keepId]);
    var drop = svClone(coll[dropId]);
    if (collection === 'characters' && drop.role === '用户角色') {
      return { ok: false, error: '请把用户角色选为保留项，以免丢失玩家身份' };
    }
    var ops = [];
    var setMap = {};
    var moveOps = [];
    // 只自动合并无歧义的值。任何冲突或休眠字段都不能借删除重复项丢失。
    var conflicts = [];
    function combine(a, b, path) {
      if (b === undefined || b === null || b === '' || JSON.stringify(a) === JSON.stringify(b)) { return a; }
      if (a === undefined || a === null || a === '') { return svClone(b); }
      if (Array.isArray(a) && Array.isArray(b)) {
        var seen = new Set(a.map(function (v) { return JSON.stringify(v); }));
        return a.concat(b.filter(function (v) { return !seen.has(JSON.stringify(v)); }));
      }
      if (svIsObj(a) && svIsObj(b)) {
        var result = svClone(a);
        Object.keys(b).forEach(function (key) {
          var value = combine(a[key], b[key], path + '.' + key);
          if (value !== undefined) { result[key] = value; }
        });
        return result;
      }
      conflicts.push(path);
      return a;
    }
    function mergeField(path, a, b) {
      var merged = combine(a, b, path);
      if (JSON.stringify(a) !== JSON.stringify(merged)) { setMap[path] = merged; }
    }
    var prefix = collection + '.' + keepId + '.';
    Object.keys(drop).forEach(function (key) {
      if (key === 'name' || key === 'items' || key === 'links' || key === 'discovered') { return; }
      if (key === 'role' && drop.role === '次要配角') { return; }
      if (key === 'role' && keep.role === '次要配角') { setMap[prefix + key] = drop.role; return; }
      if (key === 'relations' && (drop.relations[keepId] || drop.relations[dropId])) { conflicts.push('合并后存在自己指向自己的关系'); return; }
      if (key === 'parent' && drop.parent === keepId) { conflicts.push('地点层级'); return; }
      mergeField(prefix + key, keep[key], drop[key]);
    });
    function replaceInArr(arr, selfId) {
      if (!Array.isArray(arr)) { return null; }
      var changed = false;
      var out = [], seen = Object.create(null);
      for (var i = 0; i < arr.length; i++) {
        var raw = arr[i];
        var next = (raw === dropId) ? keepId : raw;
        if (next === selfId) { changed = true; continue; }
        if (next !== raw) { changed = true; }
        if (typeof next === 'string') {
          if (seen[next]) { changed = true; continue; }
          seen[next] = 1;
        }
        out.push(next);
      }
      return changed ? out : null;
    }
    if (collection === 'characters') {
      if (svIsObj(drop.items)) {
        var itemsDef = svIsObj(d.items) ? d.items : {};
        var keepItems = svIsObj(keep.items) ? keep.items : {};
        var diKeys = Object.keys(drop.items);
        for (var ii = 0; ii < diKeys.length; ii++) {
          var itemKey = diKeys[ii];
          var dItem = drop.items[itemKey];
          if (!svIsObj(dItem)) { continue; }
          var kItem = keepItems[itemKey];
          var isUnique = !!(svIsObj(itemsDef[itemKey]) && itemsDef[itemKey].unique);
          if (!svIsObj(kItem)) {
            if (isUnique) {
              var mv = {};
              mv['characters.' + dropId + '.items.' + itemKey] = 'characters.' + keepId + '.items.' + itemKey;
              moveOps.push({ $move: mv });
            } else {
              setMap['characters.' + keepId + '.items.' + itemKey] = svClone(dItem);
            }
          } else if (!isUnique) {
            var sumCount = (Number(kItem.count) || 0) + (Number(dItem.count) || 0);
            var joined = svClone(kItem);
            joined.count = sumCount;
            joined.equipped = !!(kItem.equipped || dItem.equipped);
            if (dItem.note) { joined.note = combine(kItem.note, dItem.note, '物品备注 ' + itemKey); }
            if (dItem.stored) {
              joined.stored = joined.stored || {};
              Object.keys(dItem.stored).forEach(function (place) {
                joined.stored[place] = (joined.stored[place] || 0) + dItem.stored[place];
              });
            }
            setMap[prefix + 'items.' + itemKey] = joined;
          } else { conflicts.push('唯一物品 ' + itemKey);
          }
        }
      }
      if (svIsObj(d.meta) && Array.isArray(d.meta.present)) {
        var np = replaceInArr(d.meta.present, null);
        if (np) { setMap['meta.present'] = np; }
      }
      if (d.characters) {
        var allChars = svIsObj(d.characters) ? d.characters : {};
        var cIds = Object.keys(allChars);
        for (var ci = 0; ci < cIds.length; ci++) {
          var cid = cIds[ci];
          if (cid === dropId) { continue; }
          var rels = svIsObj(allChars[cid] && allChars[cid].relations) ? allChars[cid].relations : null;
          if (rels && Object.prototype.hasOwnProperty.call(rels, dropId)) {
            if (cid === keepId) { conflicts.push('两个角色之间存在关系'); }
            else { mergeField('characters.' + cid + '.relations.' + keepId, rels[keepId], rels[dropId]); }
          }
        }
      }
      if (svIsObj(d.factions)) {
        var fIds = Object.keys(d.factions);
        for (var fxi = 0; fxi < fIds.length; fxi++) {
          var fid = fIds[fxi];
          var fac = d.factions[fid];
          if (!svIsObj(fac)) { continue; }
          if (fac.leader === dropId) { setMap['factions.' + fid + '.leader'] = keepId; }
          if (svIsObj(fac.reputation) && Object.prototype.hasOwnProperty.call(fac.reputation, dropId)) {
            mergeField('factions.' + fid + '.reputation.' + keepId, fac.reputation[keepId], fac.reputation[dropId]);
          }
        }
      }
      if (svIsObj(d.buildings)) {
        var bIds = Object.keys(d.buildings);
        for (var bi = 0; bi < bIds.length; bi++) {
          var bid = bIds[bi];
          if (svIsObj(d.buildings[bid]) && d.buildings[bid].owner === dropId) {
            setMap['buildings.' + bid + '.owner'] = keepId;
          }
        }
      }
    } else {
      if (drop.discovered && !keep.discovered) { setMap[prefix + 'discovered'] = true; }
      if (keep.parent === dropId) { conflicts.push('地点层级'); }
      var combinedLinks = Array.from(new Set((keep.links || []).concat(drop.links || []))).filter(function (id) {
        return id !== dropId && id !== keepId;
      });
      if (combinedLinks.length || (keep.links || []).length) { setMap[prefix + 'links'] = combinedLinks; }
      if (svIsObj(d.meta) && d.meta.location === dropId) { setMap['meta.location'] = keepId; }
      var allPlaces = svIsObj(d.places) ? d.places : {};
      var pIds = Object.keys(allPlaces);
      for (var pi = 0; pi < pIds.length; pi++) {
        var pid = pIds[pi];
        if (pid === dropId) { continue; }
        var pl = allPlaces[pid];
        if (!svIsObj(pl)) { continue; }
        if (pl.parent === dropId && pid !== keepId) { setMap['places.' + pid + '.parent'] = keepId; }
        if (pid !== keepId) {
          var plLinks = replaceInArr(pl.links, pid);
          if (plLinks) { setMap['places.' + pid + '.links'] = plLinks; }
        }
      }
      if (svIsObj(d.factions)) {
        var pfIds = Object.keys(d.factions);
        for (var pfi = 0; pfi < pfIds.length; pfi++) {
          var pfid = pfIds[pfi];
          var pfac = d.factions[pfid];
          if (!svIsObj(pfac)) { continue; }
          if (pfac.base === dropId) { setMap['factions.' + pfid + '.base'] = keepId; }
          var pTerr = replaceInArr(pfac.territory, null);
          if (pTerr) { setMap['factions.' + pfid + '.territory'] = pTerr; }
        }
      }
      if (svIsObj(d.buildings)) {
        var pbIds = Object.keys(d.buildings);
        for (var pbi = 0; pbi < pbIds.length; pbi++) {
          var pbid = pbIds[pbi];
          if (svIsObj(d.buildings[pbid]) && d.buildings[pbid].place === dropId) {
            setMap['buildings.' + pbid + '.place'] = keepId;
          }
        }
      }
    }
    if (svIsObj(d.threads)) {
      var tIds = Object.keys(d.threads);
      for (var ti = 0; ti < tIds.length; ti++) {
        var tid = tIds[ti];
        var tl = replaceInArr(d.threads[tid] && d.threads[tid].links, null);
        if (tl) { setMap['threads.' + tid + '.links'] = tl; }
      }
    }
    if (svIsObj(d.lore)) {
      var lIds = Object.keys(d.lore);
      for (var li = 0; li < lIds.length; li++) {
        var lid = lIds[li];
        var lr = replaceInArr(d.lore[lid] && d.lore[lid].related, null);
        if (lr) { setMap['lore.' + lid + '.related'] = lr; }
      }
    }
    if (conflicts.length) {
      return { ok: false, error: '资料有冲突，未删除任何记录。请先核对 ' + conflicts.slice(0, 5).join('、') };
    }
    for (var mvi = 0; mvi < moveOps.length; mvi++) { ops.push(moveOps[mvi]); }
    if (Object.keys(setMap).length) { ops.push({ $set: setMap }); }
    ops.push({ $deleteEntity: ['@' + dropId] });
    var keepName = svTrim(keep.name) || keepId;
    var dropName = svTrim(drop.name) || dropId;
    return runUserAction({
      ops: ops,
      narrate: '玩家将重复实体「' + dropName + '」（' + dropId + '）合并入了「' + keepName + '」（' + keepId + '）',
      sourceTag: 'user-ui'
    });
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
  function svDefForProjectionView(viewName) {
    if (!compiledDef) { return null; }
    if (viewName === 'postproc_all' || viewName === 'postproc_visual') {
      return Object.assign({}, compiledDef, {
        internal: ['scene', 'scene.floors', 'imagetags']
      });
    }
    return compiledDef;
  }
  function projectToon(viewOrOpts) {
    if (!ready()) { return ''; }
    var eng = getEngine();
    var st = getLogicalState();
    if (!eng || typeof eng.toToon !== 'function' || !st || !compiledDef) { return ''; }
    var opts = typeof viewOrOpts === 'string' ? { view: viewOrOpts } : (viewOrOpts || { view: 'main_narrative' });
    var defToUse = svDefForProjectionView(opts.view);
    try {
      var out = eng.toToon(defToUse, st, opts) || '';
      return out === 'null' ? '' : out;
    } catch (e) { return ''; }
  }
  function projectJson(viewOrOpts) {
    if (!ready()) { return ''; }
    var eng = getEngine();
    var st = getLogicalState();
    if (!eng || typeof eng.toJson !== 'function' || !st || !compiledDef) { return ''; }
    var opts = typeof viewOrOpts === 'string' ? { view: viewOrOpts } : (viewOrOpts || { view: 'main_narrative' });
    var defToUse = svDefForProjectionView(opts.view);
    try { return eng.toJson(defToUse, st, opts) || ''; } catch (e) { return ''; }
  }
  function getDefinition() { return compiledDef; }
  function getComputed() {
    if (!ready() || typeof lease.controller.getComputed !== 'function') { return {}; }
    try { return lease.controller.getComputed() || {}; } catch (e) { return {}; }
  }
  function getDisplay() { return (compiledDef && compiledDef.display) ? compiledDef.display : null; }
  function getMigration() {
    if (!ready() || typeof lease.controller.getMigration !== 'function') { return undefined; }
    try { return lease.controller.getMigration(); } catch (e) { return undefined; }
  }
  function getPendingNarrations() {
    if (!ready() || !lease.controller.runtime || typeof lease.controller.runtime.getCommit !== 'function') { return []; }
    try {
      var commit = lease.controller.runtime.getCommit();
      var actions = (commit && Array.isArray(commit.actions)) ? commit.actions : [];
      var out = [];
      for (var i = 0; i < actions.length; i++) {
        var a = actions[i];
        if (a && a.source === 'user' && a.authorInputs && typeof a.authorInputs.narrate === 'string') {
          var t = svTrim(a.authorInputs.narrate);
          if (t) { out.push(t); }
        }
      }
      return out;
    } catch (e) { return []; }
  }
  async function runUserAction(req) {
    if (!ready()) { return { ok: false, error: 'SOLVE 状态尚未就绪' }; }
    var ops = (req && Array.isArray(req.ops)) ? req.ops : [];
    var narrate = (req && typeof req.narrate === 'string' && svTrim(req.narrate)) ? svTrim(req.narrate) : '';
    var sourceTag = (req && typeof req.sourceTag === 'string' && svTrim(req.sourceTag)) ? svTrim(req.sourceTag) : 'user-ui';
    var batch = ops.length ? [{ $group: ops }] : [];
    var authorInputs = { sourceTag: sourceTag };
    if (narrate) { authorInputs.narrate = narrate; }
    try {
      var ctrl = lease.controller;
      var expectedHead = getHeadId();
      var trial = await ctrl.preview(batch, authorInputs);
      var errs = (trial && Array.isArray(trial.feedback)) ? trial.feedback.filter(function (f) { return f && f.level === 'L3'; }) : [];
      if (errs.length) {
        return { ok: false, error: errs.map(function (f) { return f.message || String(f.code || '校验未通过'); }).join('；') };
      }
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
    try {
      if (ctrl !== getController()) { throw new Error('聊天已切换，请重新操作'); }
      await submitOps(batch, { authorInputs: authorInputs, expectedHead: expectedHead });
      notify();
      return { ok: true };
    } catch (e2) {
      return { ok: false, error: e2 && e2.message ? e2.message : String(e2) };
    }
  }
  function getFilteredContext(opts) {
    opts = opts || {};
    var onlyMods = Array.isArray(opts.activeModules) ? opts.activeModules : null;
    var schema = getSchemaText(onlyMods ? { onlyModules: onlyMods } : {});
    var guide = getGuide(onlyMods ? { onlyModules: onlyMods, includeListWarnings: opts.includeListWarnings !== false } : {});
    var migration = '';
    var warnings = [];
    var eng = getEngine();
    var st = getLogicalState();
    if (eng && st && compiledDef) {
      if (typeof eng.migrationText === 'function') {
        try { migration = eng.migrationText(compiledDef, st) || ''; } catch (e) { }
      }
      if (typeof eng.listWarnings === 'function') {
        try { warnings = eng.listWarnings(compiledDef, st, function () { return false; }) || []; } catch (e) { }
      }
    }
    return { schema: schema, guide: guide, migration: migration, warnings: warnings };
  }
  function getSchemaText(opts) {
    opts = opts || {};
    var eng = getEngine();
    var st = getLogicalState();
    if (!eng || typeof eng.schemaText !== 'function' || !st || !compiledDef) { return ''; }
    var defToUse = compiledDef;
    if (opts.includeInternal) {
      defToUse = Object.assign({}, compiledDef, {
        internal: ['scene', 'scene.floors', 'imagetags', 'folders']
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
    try {
      var text = eng.schemaText(defToUse, stToUse) || '';
      // 场景里的跨模块引用只能由负责目标模块的模型写入。
      if (Array.isArray(opts.onlyModules)) {
        if (!activeMap.map) { text = text.replace(/^  location（地点）.*\n?/gm, ''); }
        if (!activeMap.characters) { text = text.replace(/^  present（在场角色）.*\n?/gm, ''); }
      }
      return text;
    } catch (e) { return ''; }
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
      var parts = ['玩家明确设定优先。只更新本轮可写字段，不替玩家做决定。秘密、暗线、平行线与他人想法只供叙事参考，角色仅能使用自己知晓的信息。'];
      for (var i = 0; i < opts.onlyModules.length; i++) {
        try {
          var g = eng.guide(compiledDef, st, opts.onlyModules[i]);
          if (g && svTrim(g)) { parts.push(svTrim(g)); }
        } catch (e) { }
      }
      if (opts.includeListWarnings !== false && typeof eng.listWarnings === 'function') {
        try {
          var warnState = Object.assign({}, st, { data: Object.assign({}, st.data, { threads: svOpenThreads(st.data.threads) }) });
          var warns = eng.listWarnings(compiledDef, warnState, function () { return false; }) || [];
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
    if (releaseGuard) { releaseGuard(); releaseGuard = null; }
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
    getDefinition: getDefinition,
    getLogicalState: getLogicalState,
    getComputed: getComputed,
    getDisplay: getDisplay,
    getMigration: getMigration,
    getPendingNarrations: getPendingNarrations,
    runUserAction: runUserAction,
    ensureUserCharacter: ensureUserCharacter,
    mergeEntities: mergeEntities,
    getFilteredContext: getFilteredContext,
    getPlaces: getPlaces,
    getFactions: getFactions,
    getBuildings: getBuildings,
    getItems: getItems,
    getAbilities: getAbilities,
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
    getHeadId: getHeadId,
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
