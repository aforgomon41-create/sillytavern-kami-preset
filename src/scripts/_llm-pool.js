/* 集中化副模型配置池：压缩 / 手动搜索 / 二次处理共用同一套自定义接口与本机密钥池。
 * 密钥仅存本机 localStorage（按用户 scope 隔离），serializeForVars() 输出时强制把 key 置空。
 * 本模块零外部依赖，行首 export，供 build/kami-doc.mjs 内联与 Node 离线单测共用。 */
var LLM_POOL_SOURCES = ['custom', 'openai', 'claude', 'makersuite', 'deepseek', 'xai', 'openrouter', 'azure_openai'];
var LLM_POOL_GHOST_RE = /^默认\((?:manual|compress)\)(?:-\d+)?$/;

function poolNormSource(v) {
  return LLM_POOL_SOURCES.indexOf(v) >= 0 ? v : 'custom';
}
function poolTrim(v) {
  return String(v === undefined || v === null ? '' : v).trim();
}
function poolIsBlankRow(row) {
  return !row || (!poolTrim(row.apiurl) && !poolTrim(row.model) && !poolTrim(row.key));
}
function poolIsGhostShape(row) {
  return !row || (!poolTrim(row.apiurl) && !poolTrim(row.model) && (poolIsBlankRow(row) || poolNormSource(row.source) === 'custom'));
}
function poolCloneRow(row) {
  return {
    name: poolTrim(row && row.name),
    source: poolNormSource(row && row.source),
    apiurl: poolTrim(row && row.apiurl),
    key: poolTrim(row && row.key),
    model: poolTrim(row && row.model)
  };
}
function poolSameEndpoint(a, b) {
  if (!a || !b) { return false; }
  return poolNormSource(a.source) === poolNormSource(b.source)
    && poolTrim(a.apiurl) === poolTrim(b.apiurl)
    && poolTrim(a.model) === poolTrim(b.model)
    && (!poolTrim(a.key) || !poolTrim(b.key) || poolTrim(a.key) === poolTrim(b.key));
}

export function createKamiLlmPool(env) {
  env = env || {};
  var getLs = env.localStorage || function () { return null; };
  var onSave = env.onSave || function () { };
  var scope = poolTrim(env.scope) || 'local';
  var configs = [];
  var subs = [];

  function keyPrefix(sc, area) {
    return 'kami-llm-keys-v1:' + encodeURIComponent(sc || 'local') + ':' + area + ':';
  }
  function readKeyFrom(area, name) {
    var ls = getLs();
    if (!ls || !name) { return ''; }
    try {
      var v = ls.getItem(keyPrefix(scope, area) + encodeURIComponent(name));
      if (!v && scope !== 'local') { v = ls.getItem(keyPrefix('local', area) + encodeURIComponent(name)); }
      return typeof v === 'string' ? v.trim() : '';
    } catch (e) { return ''; }
  }
  function writeKey(name, val) {
    var ls = getLs();
    if (!ls || !name) { return; }
    try {
      var k = keyPrefix(scope, 'shared') + encodeURIComponent(name);
      var cleaned = poolTrim(val);
      if (cleaned) { ls.setItem(k, cleaned); }
      else { ls.removeItem(k); }
    } catch (e) { }
  }
  function removeKey(name) {
    var ls = getLs();
    if (!ls || !name) { return; }
    try {
      ls.removeItem(keyPrefix(scope, 'shared') + encodeURIComponent(name));
      if (scope !== 'local') { ls.removeItem(keyPrefix('local', 'shared') + encodeURIComponent(name)); }
    } catch (e) { }
  }
  function notify() {
    var list = subs.slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i](); } catch (e) { }
    }
  }
  function findIndex(name) {
    for (var i = 0; i < configs.length; i++) {
      if (configs[i].name === name) { return i; }
    }
    return -1;
  }
  function uniqueName(baseName) {
    var base = poolTrim(baseName) || '配置';
    if (findIndex(base) < 0) { return base; }
    var n = 2;
    while (findIndex(base + '-' + n) >= 0) { n++; }
    return base + '-' + n;
  }
  function ensureNonEmpty() {
    if (!configs.length) {
      configs.push({ name: '默认', source: 'custom', apiurl: '', key: '', model: '' });
    }
  }
  function poolStoreKey(sc) {
    return 'kami-llm-pool-v1:' + encodeURIComponent(sc || 'local');
  }
  function readLocalList(sc) {
    var ls = getLs();
    if (!ls) { return []; }
    try {
      var raw = ls.getItem(poolStoreKey(sc));
      if (!raw && sc !== 'local') { raw = ls.getItem(poolStoreKey('local')); }
      if (!raw) { return []; }
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed && parsed.configs) ? parsed.configs : (Array.isArray(parsed) ? parsed : []);
    } catch (e) { return []; }
  }
  function saveLocalList() {
    var ls = getLs();
    if (!ls) { return; }
    try {
      var meta = [];
      for (var i = 0; i < configs.length; i++) {
        var c = configs[i];
        if (!c || !c.name) { continue; }
        meta.push({ name: c.name, source: poolNormSource(c.source), apiurl: poolTrim(c.apiurl), key: '', model: poolTrim(c.model) });
      }
      ls.setItem(poolStoreKey(scope), JSON.stringify({ configs: meta }));
    } catch (e) { }
  }
  function stripNamesFromLocalPool(namesToRemove) {
    if (scope === 'local' || !Array.isArray(namesToRemove) || !namesToRemove.length) { return; }
    var ls = getLs();
    if (!ls) { return; }
    try {
      var raw = ls.getItem(poolStoreKey('local'));
      if (!raw) { return; }
      var parsed = JSON.parse(raw);
      var arr = Array.isArray(parsed && parsed.configs) ? parsed.configs : (Array.isArray(parsed) ? parsed : null);
      if (!arr) { return; }
      var drop = Object.create(null);
      for (var i = 0; i < namesToRemove.length; i++) {
        if (namesToRemove[i]) { drop[namesToRemove[i]] = 1; }
      }
      var kept = [], changed = false;
      for (var j = 0; j < arr.length; j++) {
        var item = arr[j];
        if (item && item.name && drop[item.name]) { changed = true; continue; }
        kept.push(item);
      }
      if (!changed) { return; }
      if (kept.length) { ls.setItem(poolStoreKey('local'), JSON.stringify({ configs: kept })); }
      else { ls.removeItem(poolStoreKey('local')); }
    } catch (e) { }
  }
  function mergeIntoConfigs(rawList, preferIncoming) {
    if (!Array.isArray(rawList)) { return false; }
    var changed = false;
    for (var i = 0; i < rawList.length; i++) {
      var r = rawList[i];
      if (!r || typeof r !== 'object' || !poolTrim(r.name)) { continue; }
      var row = poolCloneRow(r);
      var idx = findIndex(row.name);
      if (idx >= 0) {
        var cur = configs[idx];
        var curEmpty = !cur.apiurl && !cur.model && !cur.key;
        var rowHas = !!(row.apiurl || row.model || row.key);
        if (preferIncoming || (curEmpty && rowHas)) {
          configs[idx] = {
            name: row.name,
            source: row.source || cur.source,
            apiurl: row.apiurl || cur.apiurl,
            key: row.key || cur.key,
            model: row.model || cur.model
          };
          changed = true;
        }
        continue;
      }
      configs.push(row);
      changed = true;
    }
    return changed;
  }
  function pruneGhostEmptyDuplicates() {
    if (configs.length <= 1) { return false; }
    var removed = false;
    var removedNames = [];
    for (var i = configs.length - 1; i >= 0 && configs.length > 1; i--) {
      var row = configs[i];
      if (!row || !LLM_POOL_GHOST_RE.test(row.name)) { continue; }
      var shouldDrop = poolIsGhostShape(row);
      if (!shouldDrop) {
        for (var j = 0; j < configs.length; j++) {
          if (j === i) { continue; }
          if (poolSameEndpoint(configs[j], row) && (!LLM_POOL_GHOST_RE.test(configs[j].name) || j < i)) {
            if (!configs[j].key && row.key) { configs[j].key = row.key; writeKey(configs[j].name, row.key); }
            shouldDrop = true;
            break;
          }
        }
      }
      if (shouldDrop) {
        configs.splice(i, 1);
        removeKey(row.name);
        removedNames.push(row.name);
        removed = true;
      }
    }
    if (removedNames.length) { stripNamesFromLocalPool(removedNames); }
    return removed;
  }
  function load(rawList) {
    configs.length = 0;
    mergeIntoConfigs(rawList, true);
    var localList = readLocalList(scope);
    if (localList.length) {
      mergeIntoConfigs(localList, false);
    }
    syncKeys(false);
    var pruned = pruneGhostEmptyDuplicates();
    if (configs.length) { saveLocalList(); }
    if (pruned) { onSave(); }
    return configs.slice();
  }
  function migrateLegacy(entries, legacyArea) {
    var changed = false;
    var mapped = {};
    if (!Array.isArray(entries)) { return { changed: false, mapped: mapped }; }
    for (var i = 0; i < entries.length; i++) {
      var raw = entries[i];
      if (!raw || typeof raw !== 'object' || !poolTrim(raw.name)) { continue; }
      var row = poolCloneRow(raw);
      if (!row.key && legacyArea) { row.key = readKeyFrom(legacyArea, row.name); }
      var existingIdx = findIndex(row.name);
      if (poolIsGhostShape(row) && (existingIdx >= 0 || (row.name === '默认' && configs.length > 0))) {
        mapped[row.name] = existingIdx >= 0 ? configs[existingIdx].name : configs[0].name;
        continue;
      }
      if (!row.key && existingIdx < 0) { row.key = readKeyFrom('shared', row.name); }
      if (existingIdx >= 0) {
        var ex = configs[existingIdx];
        if (poolSameEndpoint(ex, row)) {
          if (!ex.key && row.key) { ex.key = row.key; writeKey(ex.name, ex.key); changed = true; }
          mapped[row.name] = ex.name;
          continue;
        }
        var dupIdx = -1;
        for (var j = 0; j < configs.length; j++) {
          if (j !== existingIdx && poolSameEndpoint(configs[j], row)) { dupIdx = j; break; }
        }
        if (dupIdx >= 0) {
          var dup = configs[dupIdx];
          if (!dup.key && row.key) { dup.key = row.key; writeKey(dup.name, dup.key); changed = true; }
          mapped[row.name] = dup.name;
          continue;
        }
        var targetName = uniqueName(row.name + (legacyArea ? '(' + legacyArea + ')' : ''));
        var oldName = row.name;
        row.name = targetName;
        configs.push(row);
        if (row.key) { writeKey(row.name, row.key); }
        mapped[oldName] = row.name;
        changed = true;
      } else {
        configs.push(row);
        if (row.key) { writeKey(row.name, row.key); }
        mapped[row.name] = row.name;
        changed = true;
      }
    }
    if (changed) { saveLocalList(); notify(); }
    return { changed: changed, mapped: mapped };
  }
  function syncKeys(migrateLocal) {
    var hadLegacy = false;
    for (var i = 0; i < configs.length; i++) {
      var row = configs[i];
      if (!row || !row.name) { continue; }
      var stored = readKeyFrom('shared', row.name);
      if (row.key) {
        hadLegacy = true;
        if (!stored) { writeKey(row.name, row.key); }
        else { row.key = stored; }
      } else if (stored) {
        row.key = stored;
        if (migrateLocal) { writeKey(row.name, stored); }
      }
    }
    return hadLegacy;
  }
  function setScope(nextScope) {
    var cleaned = poolTrim(nextScope) || 'local';
    if (cleaned === scope) { return scope; }
    scope = cleaned;
    var localList = readLocalList(cleaned);
    if (localList.length) { mergeIntoConfigs(localList, false); }
    syncKeys(true);
    var pruned = pruneGhostEmptyDuplicates();
    if (configs.length) { saveLocalList(); }
    if (pruned) { onSave(); }
    notify();
    return scope;
  }
  function get(name) {
    var idx = findIndex(name);
    return idx >= 0 ? configs[idx] : null;
  }
  function list() {
    return configs.slice();
  }
  function names() {
    return configs.map(function (c) { return c.name; });
  }
  function upsert(raw, silent) {
    var row = poolCloneRow(raw);
    if (!row.name) { return null; }
    var idx = findIndex(row.name);
    if (idx >= 0) {
      configs[idx].source = row.source;
      configs[idx].apiurl = row.apiurl;
      configs[idx].key = row.key;
      configs[idx].model = row.model;
      row = configs[idx];
    } else {
      configs.push(row);
    }
    writeKey(row.name, row.key);
    saveLocalList();
    if (!silent) { onSave(); notify(); }
    return row;
  }
  function updateField(name, field, value) {
    var row = get(name);
    if (!row) { return null; }
    if (field === 'source') {
      row.source = poolNormSource(value);
    } else if (field === 'apiurl' || field === 'key' || field === 'model') {
      row[field] = poolTrim(value);
      if (field === 'key') { writeKey(row.name, row.key); }
    } else {
      return null;
    }
    saveLocalList();
    onSave();
    notify();
    return row;
  }
  function saveAs(name, sourceCfg) {
    var clean = poolTrim(name);
    if (!clean) { return null; }
    var src = sourceCfg ? poolCloneRow(sourceCfg) : { source: 'custom', apiurl: '', key: '', model: '' };
    src.name = clean;
    return upsert(src, false);
  }
  function remove(name) {
    if (configs.length <= 1) { return false; }
    var idx = findIndex(name);
    if (idx < 0) { return false; }
    configs.splice(idx, 1);
    removeKey(name);
    stripNamesFromLocalPool([name]);
    saveLocalList();
    onSave();
    notify();
    return true;
  }
  function serializeForVars() {
    var out = [];
    for (var i = 0; i < configs.length; i++) {
      var c = configs[i];
      if (!c || !c.name) { continue; }
      writeKey(c.name, c.key);
      out.push({ name: c.name, source: poolNormSource(c.source), apiurl: poolTrim(c.apiurl), key: '', model: poolTrim(c.model) });
    }
    return out;
  }
  function subscribe(fn) {
    if (typeof fn !== 'function') { return function () { }; }
    subs.push(fn);
    return function () { subs = subs.filter(function (x) { return x !== fn; }); };
  }

  return {
    raw: configs,
    load: load,
    migrateLegacy: migrateLegacy,
    syncKeys: syncKeys,
    setScope: setScope,
    getScope: function () { return scope; },
    ensureNonEmpty: ensureNonEmpty,
    list: list,
    names: names,
    get: get,
    upsert: upsert,
    updateField: updateField,
    saveAs: saveAs,
    remove: remove,
    serializeForVars: serializeForVars,
    subscribe: subscribe,
    snapshot: function () {
      return configs.map(function (c) {
        return { name: c.name, source: c.source, apiurl: c.apiurl, hasKey: !!c.key, model: c.model };
      });
    }
  };
}
