/* 预设条目开关本地持久化纯逻辑（供 40-预设设置.js 构建期内联与 Node 离线单测共用）：
 * - 解决本地手动导入新版卡密预设 JSON 后，脚本变量清空导致条目开关 / currentModel / dialogSaved 重置的问题。
 * - 只提取与恢复非锁定条目开关；新版新增条目自动保留默认，新版已删条目自动跳过。
 * - 零外部依赖，ES5 写法，行首 export。 */

export var PRESET_SWITCH_SCHEMA_VERSION = 1;

var KAMI_SWITCH_SENTINELS = {
  'prompt_kami_model_table': 1,
  'd1a10001-0000-4000-8000-000000000002': 1,
  'd1a10001-0000-4000-8000-000000000003': 1
};

export function isKamiSwitchTree(tree, orderList) {
  if (!tree || typeof tree !== 'object' || !Array.isArray(tree.tabs) || !tree.tabs.length) {
    return false;
  }
  if (tree.modelTab && typeof tree.modelTab === 'object') { return true; }
  var list = Array.isArray(orderList) ? orderList : [];
  for (var i = 0; i < list.length; i++) {
    var ent = list[i];
    if (ent && ent.identifier && KAMI_SWITCH_SENTINELS[String(ent.identifier)]) {
      return true;
    }
  }
  return false;
}

export function collectLockedSwitchIds(tree) {
  var map = Object.create(null);
  if (!tree || typeof tree !== 'object') { return map; }
  var i, j, k;
  if (Array.isArray(tree.locked)) {
    for (i = 0; i < tree.locked.length; i++) {
      var lk = tree.locked[i];
      if (lk && lk.identifier) { map[String(lk.identifier)] = true; }
    }
  }
  function markList(list) {
    if (!Array.isArray(list)) { return; }
    for (var m = 0; m < list.length; m++) {
      var it = list[m];
      if (!it) { continue; }
      var ent = it.entry && typeof it.entry === 'object' ? it.entry : it;
      if (ent.role2 === 'layer-locked' && (it.identifier || ent.identifier)) {
        map[String(it.identifier || ent.identifier)] = true;
      }
    }
  }
  if (Array.isArray(tree.tabs)) {
    for (i = 0; i < tree.tabs.length; i++) {
      var tab = tree.tabs[i];
      if (!tab) { continue; }
      markList(tab.standaloneItems);
      if (Array.isArray(tab.cards)) {
        for (j = 0; j < tab.cards.length; j++) {
          var card = tab.cards[j];
          if (card) { markList(card.items); }
        }
      }
      if (tab.region && Array.isArray(tab.region.cards)) {
        for (k = 0; k < tab.region.cards.length; k++) {
          var rc = tab.region.cards[k];
          if (rc && rc.head && rc.head.role2 === 'layer-locked' && rc.head.identifier) {
            map[String(rc.head.identifier)] = true;
          }
        }
      }
    }
  }
  return map;
}

function normDialogSaved(raw) {
  if (!raw || typeof raw !== 'object' || !raw.on || typeof raw.on !== 'object' || Array.isArray(raw.on)) {
    return null;
  }
  var on = {};
  var keys = Object.keys(raw.on);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (k && k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
      on[k] = !!raw.on[k];
    }
  }
  return { at: typeof raw.at === 'string' ? raw.at : String(raw.at || ''), on: on };
}

export function normalizePresetSwitchSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return null; }
  if (!raw.entries || typeof raw.entries !== 'object' || Array.isArray(raw.entries)) { return null; }
  var entries = {};
  var keys = Object.keys(raw.entries);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') { continue; }
    if (typeof raw.entries[k] !== 'boolean') { continue; }
    entries[k] = raw.entries[k];
  }
  var model = (typeof raw.currentModel === 'string' && raw.currentModel) ? raw.currentModel : null;
  return {
    v: PRESET_SWITCH_SCHEMA_VERSION,
    entries: entries,
    currentModel: model,
    dialogSaved: normDialogSaved(raw.dialogSaved)
  };
}

export function extractPresetSwitchSnapshot(tree, orderList, meta) {
  var lockedMap = collectLockedSwitchIds(tree);
  var list = Array.isArray(orderList) ? orderList : [];
  var entries = {};
  for (var i = 0; i < list.length; i++) {
    var ent = list[i];
    if (!ent || !ent.identifier) { continue; }
    var id = String(ent.identifier);
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') { continue; }
    if (lockedMap[id]) { continue; }
    entries[id] = ent.enabled !== false;
  }
  var m = meta && typeof meta === 'object' ? meta : {};
  return {
    v: PRESET_SWITCH_SCHEMA_VERSION,
    entries: entries,
    currentModel: (typeof m.currentModel === 'string' && m.currentModel) ? m.currentModel : null,
    dialogSaved: normDialogSaved(m.dialogSaved)
  };
}

export function diffPresetSwitchSnapshot(currentOrderList, savedEntries, lockedMap) {
  var pairs = [];
  if (!Array.isArray(currentOrderList) || !savedEntries || typeof savedEntries !== 'object') {
    return pairs;
  }
  var locked = lockedMap && typeof lockedMap === 'object' ? lockedMap : {};
  for (var i = 0; i < currentOrderList.length; i++) {
    var ent = currentOrderList[i];
    if (!ent || !ent.identifier) { continue; }
    var id = String(ent.identifier);
    if (locked[id]) { continue; }
    if (!Object.prototype.hasOwnProperty.call(savedEntries, id)) { continue; }
    var want = !!savedEntries[id];
    var cur = ent.enabled !== false;
    if (cur !== want) {
      pairs.push({ identifier: id, value: want });
    }
  }
  return pairs;
}

export function presetSwitchSnapshotsEqual(a, b) {
  var na = normalizePresetSwitchSnapshot(a);
  var nb = normalizePresetSwitchSnapshot(b);
  if (!na && !nb) { return true; }
  if (!na || !nb) { return false; }
  if (na.currentModel !== nb.currentModel) { return false; }
  var da = na.dialogSaved, db = nb.dialogSaved;
  if (!!da !== !!db) { return false; }
  if (da && db) {
    if (da.at !== db.at) { return false; }
    var dak = Object.keys(da.on), dbk = Object.keys(db.on);
    if (dak.length !== dbk.length) { return false; }
    for (var di = 0; di < dak.length; di++) {
      var dk = dak[di];
      if (!Object.prototype.hasOwnProperty.call(db.on, dk) || da.on[dk] !== db.on[dk]) { return false; }
    }
  }
  var ak = Object.keys(na.entries), bk = Object.keys(nb.entries);
  if (ak.length !== bk.length) { return false; }
  for (var i = 0; i < ak.length; i++) {
    var k = ak[i];
    if (!Object.prototype.hasOwnProperty.call(nb.entries, k) || na.entries[k] !== nb.entries[k]) { return false; }
  }
  return true;
}
