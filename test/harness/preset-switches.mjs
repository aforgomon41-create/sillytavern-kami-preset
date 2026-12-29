import assert from 'node:assert/strict';
import {
  PRESET_SWITCH_SCHEMA_VERSION,
  isKamiSwitchTree,
  collectLockedSwitchIds,
  extractPresetSwitchSnapshot,
  normalizePresetSwitchSnapshot,
  diffPresetSwitchSnapshot,
  presetSwitchSnapshotsEqual
} from '../../src/scripts/_preset-switches.js';
import { createKamiLocalStore } from '../../src/scripts/_local-store.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };

function makeMemLs() {
  const m = new Map();
  return {
    getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k)
  };
}
function makeHost(ls, fetchImpl) {
  const listeners = new Map();
  return {
    localStorage: ls,
    fetch: fetchImpl,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener: (t, fn) => { listeners.get(t)?.delete(fn); },
    dispatchEvent: (ev) => { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); }
  };
}

const kamiTree = {
  modelTab: { cards: [{ emoji: '🐱', items: [] }] },
  locked: [{ identifier: 'lock_1' }],
  tabs: [
    {
      name: '基础',
      cards: [{ items: [{ identifier: 'a', enabled: true }, { identifier: 'lock_2', role2: 'layer-locked', enabled: true }] }],
      standaloneItems: [{ identifier: 'b', enabled: false }],
      region: { cards: [{ head: { identifier: 'lock_head', role2: 'layer-locked' } }] }
    }
  ]
};
const orderV1 = [
  { identifier: 'prompt_kami_model_table', enabled: true },
  { identifier: 'lock_1', enabled: true },
  { identifier: 'lock_2', enabled: true },
  { identifier: 'lock_head', enabled: true },
  { identifier: 'a', enabled: false },
  { identifier: 'b', enabled: true },
  { identifier: 'old_removed', enabled: true }
];

/* ① 识别卡密预设与锁定条目收集 */
ok(isKamiSwitchTree(kamiTree, orderV1), '识别卡密预设树');
ok(!isKamiSwitchTree({ tabs: [] }, []), '拒绝空树');
ok(!isKamiSwitchTree({ tabs: [{}] }, [{ identifier: 'unrelated', enabled: true }]), '非卡密预设不触发开关覆盖');
const locked = collectLockedSwitchIds(kamiTree);
ok(locked.lock_1 && locked.lock_2 && locked.lock_head && !locked.a && !locked.b, '准确收集全部锁定条目 ID');

/* ② 提取快照自动剔除锁定条目，保留 currentModel / dialogSaved */
const snap = extractPresetSwitchSnapshot(kamiTree, orderV1, {
  currentModel: '🐱',
  dialogSaved: { at: '12:00:00', on: { a: true, b: false } }
});
eq(snap.v, PRESET_SWITCH_SCHEMA_VERSION, '携带 schema 版本');
eq(snap.entries, { prompt_kami_model_table: true, a: false, b: true, old_removed: true }, '仅保存非锁定条目');
eq(snap.currentModel, '🐱', '保留 currentModel');
eq(snap.dialogSaved, { at: '12:00:00', on: { a: true, b: false } }, '保留 dialogSaved');

/* ③ 导入新版预设：保留已保存开关、跳过锁定与已删条目、保留新版新增条目默认 */
const orderV2 = [
  { identifier: 'prompt_kami_model_table', enabled: true },
  { identifier: 'lock_1', enabled: false },
  { identifier: 'lock_2', enabled: false },
  { identifier: 'lock_head', enabled: false },
  { identifier: 'a', enabled: true },
  { identifier: 'b', enabled: false },
  { identifier: 'new_feature', enabled: true }
];
const pairs = diffPresetSwitchSnapshot(orderV2, snap.entries, locked);
eq(pairs, [
  { identifier: 'a', value: false },
  { identifier: 'b', value: true }
], 'diff 仅输出变化的非锁定已存条目，新版新增条目保持默认、锁定条目不动');

/* ④ 快照相等判断与归一化防脏键 */
const norm = normalizePresetSwitchSnapshot({
  entries: { a: true, bad: 'yes', __proto__: true },
  currentModel: '🐋',
  dialogSaved: null
});
eq(Object.keys(norm.entries), ['a'], '仅保留 boolean 合法键');
ok(presetSwitchSnapshotsEqual(snap, JSON.parse(JSON.stringify(snap))), '相同快照判定相等');
ok(!presetSwitchSnapshotsEqual(snap, { ...snap, currentModel: '🐋' }), '模型变化判定不等');
ok(!presetSwitchSnapshotsEqual(snap, { ...snap, entries: { ...snap.entries, a: true } }), '条目变化判定不等');

/* ⑤ 结合 createKamiLocalStore 模拟本地导入新预设（空变量 + 本机镜像存在） */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  let vars = {};
  const s1 = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'preset-switches', varKey: 'kami-preset-switches', readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; } });
  s1.save(snap);
  ok(vars['kami-preset-switches'].entries.a === false, '双写至脚本变量');
  s1.dispose();

  /* 模拟本地导入新版预设 JSON：脚本变量清空 */
  vars = {};
  const s2 = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'preset-switches', varKey: 'kami-preset-switches', readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; } });
  const loaded = s2.load();
  eq(loaded.source, 'local', '空脚本变量时从本机恢复开关快照');
  const restored = normalizePresetSwitchSnapshot(loaded.data);
  const diff2 = diffPresetSwitchSnapshot(orderV2, restored.entries, locked);
  eq(diff2, [{ identifier: 'a', value: false }, { identifier: 'b', value: true }], '准确算出恢复操作列表');
  s2.dispose();
}

/* ⑥ 云端脚本变量时间戳更新（LWW）优先于本机旧快照 */
{
  const ls = makeMemLs();
  const host = makeHost(ls);
  const cloudSnap = { v: 1, entries: { a: true, b: true }, currentModel: '🐋', dialogSaved: null };
  let vars = { 'kami-preset-switches': cloudSnap, _kami_ts: { 'kami-preset-switches': 99999 } };
  const s = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'preset-switches', varKey: 'kami-preset-switches', readVariables: () => ({ ...vars }), writeVariables: n => { vars = n; } });
  s.writeLocal(snap, 1000);
  const loaded = s.load();
  eq(loaded.source, 'vars', 'varTs > localTs 时云端快照生效');
  eq(loaded.data.currentModel, '🐋', '加载云端最新模型');
  s.dispose();
}

/* ⑦ 多账号隔离：等待账号解析时 pendingScope 不写脏公共存储 */
{
  const ls = makeMemLs();
  const host = makeHost(ls, async () => Response.json({ handle: 'alice' }));
  const s = createKamiLocalStore({ host, localStorage: () => ls, namespace: 'preset-switches', varKey: 'kami-preset-switches' });
  eq(s.getScope(), null, '解析前 scope 为 null');
  const r = s.save(snap, { localOnly: true });
  eq(r.localOk, false, '解析前不写入 localStorage');
  await s.resolveScope();
  eq(s.getScope(), 'alice', '解析后进入账号作用域');
  ok(!!ls.getItem('kami-store-v1:alice:preset-switches'), '解析后写入账号专属槽位');
  ok(!ls.getItem('kami-store-v1:local:preset-switches'), '未污染 local 公共槽位');
  s.dispose();
}

console.log('✓ 预设条目开关本地持久化：' + count + ' 项通过');
