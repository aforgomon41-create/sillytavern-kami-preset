import assert from 'node:assert/strict';
import { createKamiLlmPool } from '../../src/scripts/_llm-pool.js';
import { createKamiLlmSettingsController, createKamiLlmBridge } from '../../src/scripts/_llm-settings.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const mem = new Map();
const ls = {
  getItem: k => mem.has(k) ? mem.get(k) : null,
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k)
};
let saves = 0;
const pool = createKamiLlmPool({ localStorage: () => ls, onSave: () => { saves++; }, scope: 'alice' });
const copy = {
  model: { nameMissing: '缺少名', saveDone: '保存{name}', delLast: '至少留一个', delDone: '删{name}' },
  prompts: { tplNameMissing: '缺', tplSaved: '存', tplDelLast: '留', tplDeleted: '删' },
  toasts: { tooMany: '{n}' }
};
const stateA = { sumModel: { mode: 'custom', current: '', tavernPick: '' }, sumConfigs: [], prompts: { head: [], taskRole: 'system', task: 'A', tail: [] }, promptTpls: [], promptTplCurrent: '' };
const stateB = { sumModel: { mode: 'custom', current: '', tavernPick: '' }, sumConfigs: [], prompts: { head: [], taskRole: 'system', task: 'B', tail: [] }, promptTpls: [], promptTplCurrent: '' };
const edA = createKamiLlmSettingsController({ state: stateA, pool, copy, defaultTask: 'A', save() {}, render() {}, toast() {} });
const edB = createKamiLlmSettingsController({ state: stateB, pool, copy, defaultTask: 'B', save() {}, render() {}, toast() {} });

/* 旧配置迁移：相同端点合并，同名不同端点自动改名保留 */
pool.load([{ name: '主中转', source: 'openai', apiurl: 'https://a.example/v1', key: 'sk-a', model: 'gpt-4o-mini' }]);
const mig1 = pool.migrateLegacy([{ name: '主中转', source: 'openai', apiurl: 'https://a.example/v1', key: '', model: 'gpt-4o-mini' }], 'compress');
eq(pool.list().length, 1, '相同端点合并');
eq(mig1.mapped['主中转'], '主中转');
const mig2 = pool.migrateLegacy([{ name: '主中转', source: 'deepseek', apiurl: 'https://ds.example/v1', key: 'sk-ds', model: 'deepseek-chat' }], 'manual');
eq(pool.list().length, 2, '同名不同端点自动改名');
eq(mig2.mapped['主中转'], '主中转(manual)');

/* 在 A 处新增配置，B 处即时可见可选 */
edA.saveConfig('二次专用');
edA.modelInput('apiurl', 'https://b.example/v1');
edA.modelInput('key', 'sk-secret-b');
edA.modelInput('model', 'claude-sonnet');
const brB = createKamiLlmBridge({ state: stateB, pool, editor: edB, models: () => null, fetch: () => Promise.resolve(), busy: () => false, profiles: () => [] });
eq(brB.get().shared, true, '桥标识共享副模型池');
assert.ok(brB.get().configs.includes('二次专用'), 'B 处立即可选 A 保存的配置'); count++;
edB.modelInput('__config', '二次专用');
eq(edB.currentConfig().key, 'sk-secret-b', 'B 处可读共享池密钥');
eq(edB.currentConfig().model, 'claude-sonnet', 'B 处可读共享池模型');

/* 序列化到脚本变量时强制清空密钥 */
const serialized = pool.serializeForVars();
for (const row of serialized) { eq(row.key, '', 'serializeForVars 不得带明文密钥'); }
assert.ok(saves > 0); count++;

/* 提示词模板彼此独立 */
eq(stateA.prompts.task, 'A', '提示词仍按调用方隔离');
eq(stateB.prompts.task, 'B');

/* 切换 scope 同步并隔离密钥 */
pool.setScope('bob');
eq(pool.get('二次专用').key, 'sk-secret-b', '本地回退读出密钥并迁移');
console.log('✓ 集中化副模型池：' + count + ' 项通过');
