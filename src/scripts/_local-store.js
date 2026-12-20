/* 统一本机持久化镜像模块（脚本变量 + 浏览器 localStorage 双向 Last-Write-Wins）：
 * - 解决导入全新预设 JSON（脚本变量为空）时，用户保存的各项配置被重置的问题。
 * - 同一页面所有脚本 iframe 共享一次 /api/users/me 解析，通过 kami-scope-ready 事件广播。
 * - 只镜像非敏感配置；API Key 等密钥仍由各自独立键按账号隔离存储，绝不进入通用镜像与脚本变量。
 * - 全部 localStorage 与宿主事件操作包 try/catch，无浏览器存储或无 fetch 的沙盒环境自动降级。
 * 零外部依赖，行首 export，供构建期内联与 Node 离线单测共用。 */

export function kamiSharedScopeState(host) {
  var target = host || (typeof globalThis !== 'undefined' ? globalThis : null);
  if (!target) { return { resolved: false, handle: 'local', promise: null }; }
  try {
    if (!target.__kamiScopeState || typeof target.__kamiScopeState !== 'object') {
      target.__kamiScopeState = { resolved: false, handle: 'local', promise: null };
    }
    return target.__kamiScopeState;
  } catch (e) {
    return { resolved: false, handle: 'local', promise: null };
  }
}

function kamiEmitScopeReady(host, scope) {
  try {
    if (!host || typeof host.dispatchEvent !== 'function') { return; }
    if (typeof host.CustomEvent === 'function') {
      host.dispatchEvent(new host.CustomEvent('kami-scope-ready', { detail: { scope: scope } }));
      return;
    }
    if (host.document && typeof host.document.createEvent === 'function') {
      var ev = host.document.createEvent('CustomEvent');
      if (ev && typeof ev.initCustomEvent === 'function') {
        ev.initCustomEvent('kami-scope-ready', false, false, { scope: scope });
        host.dispatchEvent(ev);
      }
    }
  } catch (e) { }
}

function kamiDefaultFetchUserHandle(fetcher, headers) {
  return fetcher('/api/users/me', {
    method: 'GET',
    headers: headers || {},
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store'
  }).then(function (response) {
    if (!response || !response.ok) {
      var status = response ? response.status : 0;
      var err = new Error('读不到当前酒馆账号（HTTP ' + status + '）');
      err.transient = status >= 500 || status === 429;
      throw err;
    }
    var readText = typeof response.text === 'function'
      ? response.text()
      : response.json().then(function (obj) { return JSON.stringify(obj); });
    return readText.then(function (raw) {
      var user = null;
      try { user = JSON.parse(raw); } catch (parseErr) {
        var htmlErr = new Error('账号接口返回非 JSON');
        htmlErr.transient = false;
        throw htmlErr;
      }
      if (!user || typeof user.handle !== 'string' || !user.handle || user.handle.length > 255) {
        var badErr = new Error('账号标识无效');
        badErr.transient = false;
        throw badErr;
      }
      return user.handle;
    });
  });
}

export function kamiResolveSharedScope(host, fetchUserHandleFn, getHeadersFn) {
  var st = kamiSharedScopeState(host);
  if (st.resolved) { return Promise.resolve(st.handle || 'local'); }
  if (st.promise) { return st.promise; }
  if (!host || typeof host.fetch !== 'function') {
    return Promise.resolve('local');
  }
  var fn = typeof fetchUserHandleFn === 'function'
    ? fetchUserHandleFn
    : (typeof kamiUserHandle === 'function' ? kamiUserHandle : kamiDefaultFetchUserHandle);
  st.promise = (async function () {
    try {
      var fetcher = host.fetch.bind(host);
      var headers = {};
      if (typeof getHeadersFn === 'function') {
        try { headers = (await getHeadersFn(fetcher)) || {}; } catch (e) { headers = {}; }
      }
      var handle = await fn(fetcher, headers);
      var cleaned = (typeof handle === 'string' ? handle.trim() : '');
      if (cleaned && cleaned.length <= 255) {
        st.resolved = true;
        st.handle = cleaned;
        st.promise = null;
        kamiEmitScopeReady(host, cleaned);
        return cleaned;
      }
      st.resolved = true;
      st.handle = 'local';
      st.promise = null;
      return 'local';
    } catch (err) {
      var msg = err && err.message ? String(err.message) : '';
      var isPermanent = !!(err && err.transient === false) || /<!doctype|<html|非 JSON|HTTP 40[45]|HTTP 501/i.test(msg);
      if (isPermanent) {
        st.resolved = true;
        st.handle = 'local';
      }
      st.promise = null;
      return 'local';
    }
  })();
  return st.promise;
}

export function createKamiLocalStore(env) {
  env = env || {};
  var host = env.host || null;
  var namespace = String(env.namespace || 'default').trim() || 'default';
  var varKey = typeof env.varKey === 'string' ? env.varKey : '';
  var legacyKeyPrefix = typeof env.legacyKeyPrefix === 'string' ? env.legacyKeyPrefix : '';
  var readVars = typeof env.readVariables === 'function' ? env.readVariables : function () { return {}; };
  var writeVars = typeof env.writeVariables === 'function' ? env.writeVariables : null;
  var onScopeChange = typeof env.onScopeChange === 'function' ? env.onScopeChange : null;
  var getLs = typeof env.localStorage === 'function'
    ? env.localStorage
    : function () {
      try {
        var ls = host && host.localStorage;
        return (ls && typeof ls.getItem === 'function') ? ls : null;
      } catch (e) { return null; }
    };

  var shared = kamiSharedScopeState(host);
  var scope = (shared && shared.resolved && shared.handle) ? String(shared.handle) : 'local';
  var loadedTs = 0;
  var lastWriteTs = 0;
  var dirty = false;
  var disposed = false;

  function keyFor(sc) {
    return 'kami-store-v1:' + encodeURIComponent(sc || 'local') + ':' + encodeURIComponent(namespace);
  }
  function legacyKeyFor(sc) {
    return legacyKeyPrefix ? (legacyKeyPrefix + encodeURIComponent(sc || 'local')) : '';
  }
  function nextTs() {
    var ts = Math.max(Date.now(), lastWriteTs + 1, loadedTs + 1);
    lastWriteTs = ts;
    return ts;
  }
  function parseEnvelope(raw) {
    if (!raw || typeof raw !== 'string') { return null; }
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') { return null; }
      if (parsed.v === 1 && typeof parsed.ts === 'number' && Object.prototype.hasOwnProperty.call(parsed, 'data')) {
        return { v: 1, ts: parsed.ts > 0 ? Math.floor(parsed.ts) : 1, data: parsed.data };
      }
      /* 兼容旧版无信封纯对象 */
      return { v: 0, ts: 1, data: parsed };
    } catch (e) { return null; }
  }
  function readOneKey(ls, k) {
    if (!k) { return null; }
    try { return parseEnvelope(ls.getItem(k)); } catch (e) { return null; }
  }
  function readLocal(sc) {
    var ls = getLs();
    if (!ls) { return null; }
    var target = (typeof sc === 'string' && sc.trim()) ? sc.trim() : scope;
    var found = readOneKey(ls, keyFor(target));
    if (!found && legacyKeyPrefix) { found = readOneKey(ls, legacyKeyFor(target)); }
    if (!found && target !== 'local') {
      found = readOneKey(ls, keyFor('local'));
      if (!found && legacyKeyPrefix) { found = readOneKey(ls, legacyKeyFor('local')); }
    }
    return found;
  }
  function writeLocal(data, ts, sc) {
    var ls = getLs();
    if (!ls) { return false; }
    var target = (typeof sc === 'string' && sc.trim()) ? sc.trim() : scope;
    var stamp = (typeof ts === 'number' && ts > 0) ? Math.floor(ts) : nextTs();
    try {
      ls.setItem(keyFor(target), JSON.stringify({ v: 1, ts: stamp, data: data }));
      return true;
    } catch (e) {
      return false;
    }
  }
  function load(opts) {
    opts = opts || {};
    var all = {};
    try { all = readVars() || {}; } catch (e) { all = {}; }
    var fromVars = typeof opts.pickFromVars === 'function'
      ? opts.pickFromVars(all)
      : (varKey ? all[varKey] : null);
    var hasVars = fromVars !== undefined && fromVars !== null && (typeof fromVars !== 'object' || Object.keys(fromVars).length > 0);
    var varTs = Number(all && all._kami_ts && varKey ? all._kami_ts[varKey] : 0) || 0;
    var local = readLocal(scope);
    var hasLocal = !!(local && local.data !== undefined && local.data !== null);
    var localTs = hasLocal ? local.ts : 0;

    if (!hasVars && !hasLocal) {
      loadedTs = 0;
      return { data: null, source: 'none', ts: 0, varTs: 0, localTs: 0 };
    }
    if (hasVars && !hasLocal) {
      var seedTs = varTs > 0 ? Math.floor(varTs) : Date.now();
      loadedTs = seedTs;
      writeLocal(fromVars, seedTs, scope);
      return { data: fromVars, source: 'vars', ts: seedTs, varTs: varTs, localTs: 0 };
    }
    if (!hasVars && hasLocal) {
      loadedTs = localTs;
      return { data: local.data, source: 'local', ts: localTs, varTs: 0, localTs: localTs };
    }
    /* 两边都有：按时间戳最新优先（Last-Write-Wins） */
    if (varTs > localTs) {
      var winTs = Math.floor(varTs);
      loadedTs = winTs;
      writeLocal(fromVars, winTs, scope);
      return { data: fromVars, source: 'vars', ts: winTs, varTs: varTs, localTs: localTs };
    }
    loadedTs = localTs;
    return { data: local.data, source: 'local', ts: localTs, varTs: varTs, localTs: localTs };
  }
  function save(data, opts) {
    opts = opts || {};
    var ts = nextTs();
    loadedTs = ts;
    if (!opts.silentDirty) { dirty = true; }
    var localOk = writeLocal(data, ts, scope);
    var varsOk = false;
    if (!opts.localOnly && typeof writeVars === 'function' && varKey) {
      try {
        var all = readVars() || {};
        if (typeof opts.applyToVars === 'function') {
          opts.applyToVars(all, data);
        } else {
          all[varKey] = data;
        }
        var tsMap = (all._kami_ts && typeof all._kami_ts === 'object') ? Object.assign({}, all._kami_ts) : {};
        tsMap[varKey] = ts;
        all._kami_ts = tsMap;
        writeVars(all);
        varsOk = true;
      } catch (e) { }
    }
    return { ts: ts, localOk: localOk, varsOk: varsOk };
  }
  function setScope(nextScope) {
    var cleaned = (typeof nextScope === 'string' && nextScope.trim()) ? nextScope.trim() : 'local';
    if (cleaned === scope) { return scope; }
    var prev = scope;
    scope = cleaned;
    return prev;
  }
  function resolveScope(fetchUserHandleFn, getHeadersFn) {
    if (!getLs() || !host || typeof host.fetch !== 'function') {
      return Promise.resolve(scope);
    }
    return kamiResolveSharedScope(host, fetchUserHandleFn, getHeadersFn).then(function (resolved) {
      if (!disposed && resolved && resolved !== scope) {
        var prev = setScope(resolved);
        if (onScopeChange) { try { onScopeChange(scope, prev); } catch (e) { } }
      }
      return scope;
    });
  }

  var scopeHandler = function (ev) {
    if (disposed) { return; }
    var next = ev && ev.detail && typeof ev.detail.scope === 'string' ? ev.detail.scope.trim() : '';
    if (!next || next === scope) { return; }
    var prev = setScope(next);
    if (onScopeChange) { try { onScopeChange(scope, prev); } catch (e) { } }
  };
  try {
    if (host && typeof host.addEventListener === 'function') {
      host.addEventListener('kami-scope-ready', scopeHandler);
    }
  } catch (e) { }

  return {
    getScope: function () { return scope; },
    setScope: setScope,
    resolveScope: resolveScope,
    readLocal: readLocal,
    writeLocal: writeLocal,
    load: load,
    save: save,
    markDirty: function () { dirty = true; },
    isDirty: function () { return dirty; },
    getLoadedTs: function () { return loadedTs; },
    dispose: function () {
      disposed = true;
      try {
        if (host && typeof host.removeEventListener === 'function') {
          host.removeEventListener('kami-scope-ready', scopeHandler);
        }
      } catch (e) { }
    }
  };
}
