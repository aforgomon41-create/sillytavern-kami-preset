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
eq(pool.get('二次专用'), null, '切换到 bob 后不携带 alice 的连接和密钥');
pool.setScope('alice');
eq(pool.get('二次专用').key, 'sk-secret-b', '回到 alice 后恢复自己的密钥');

/* 模拟导入新预设：脚本变量为空时仍能从本机 localStorage 恢复配置与密钥 */
const rawLocalMeta = ls.getItem('kami-llm-pool-v1:alice');
assert.ok(rawLocalMeta && !rawLocalMeta.includes('sk-secret-b'), 'localStorage 元数据镜像不含明文密钥'); count++;
pool.load([]);
assert.ok(pool.list().some(c => c.name === '二次专用'), '新预设空变量下从本机恢复配置列表'); count++;
eq(pool.get('二次专用').key, 'sk-secret-b', '新预设空变量下恢复对应密钥');
eq(pool.get('二次专用').model, 'claude-sonnet', '新预设空变量下恢复对应模型');

/* 回归（Bug 2）：空白默认旧条目不得污染副模型池，重复迁移同端点不得衍生 -2/-3 */
{
  const mem2 = new Map();
  const ls2 = {
    getItem: k => mem2.has(k) ? mem2.get(k) : null,
    setItem: (k, v) => mem2.set(k, String(v)),
    removeItem: k => mem2.delete(k)
  };
  let saves2 = 0;
  const p2 = createKamiLlmPool({ localStorage: () => ls2, onSave: () => { saves2++; }, scope: 'local' });
  p2.load([{ name: '默认', source: 'openai', apiurl: 'https://api.example/v1', key: 'sk-def', model: 'gpt-4o-mini' }]);
  const migBlank = p2.migrateLegacy([{ name: '默认', source: 'custom', apiurl: '', key: '', model: '' }], 'manual');
  eq(migBlank.changed, false, '空白默认旧条目不触发写入');
  eq(migBlank.mapped['默认'], '默认', '空白默认映射到已有默认');
  eq(p2.names(), ['默认'], '绝不生成 默认(manual) 幽灵条目且不窃取 shared 密钥');

  /* 同名不同端点重复迁移应复用已改名条目，不生成 -2/-3 */
  const migDiff1 = p2.migrateLegacy([{ name: '默认', source: 'deepseek', apiurl: 'https://api.deepseek.com/v1', key: 'sk-ds', model: 'deepseek-chat' }], 'manual');
  const migDiff2 = p2.migrateLegacy([{ name: '默认', source: 'deepseek', apiurl: 'https://api.deepseek.com/v1', key: '', model: 'deepseek-chat' }], 'manual');
  eq(migDiff1.mapped['默认'], '默认(manual)', '首次同名不同端点改名为 默认(manual)');
  eq(migDiff2.mapped['默认'], '默认(manual)', '重复迁移同端点直接复用，不衍生 -2');
  eq(p2.names(), ['默认', '默认(manual)'], '列表中无多余重复项');

  /* 自动清理旧版 v0.94-1 残留的空白 默认(manual)(-N) 幽灵条目，同时保留用户真填过内容的条目 */
  const savesBeforePrune = saves2;
  p2.load([
    { name: '默认', source: 'openai', apiurl: 'https://api.example/v1', key: '', model: 'gpt-4o-mini' },
    { name: '默认(manual)', source: 'custom', apiurl: '', key: '', model: '' },
    { name: '默认(manual)-2', source: 'custom', apiurl: '', key: '', model: '' },
    { name: '默认(manual)-3', source: 'deepseek', apiurl: 'https://ds.custom/v1', key: '', model: 'deepseek-reasoner' },
    { name: '默认(compress)-2', source: 'custom', apiurl: '', key: '', model: '' }
  ]);
  eq(p2.names(), ['默认', '默认(manual)', '默认(manual)-3'], '仅清空白幽灵项，保留已填内容的 默认(manual) 与 默认(manual)-3');
  assert.ok(saves2 > savesBeforePrune, '清理幽灵项后触发一次 onSave 同步脚本变量'); count++;

  /* scope 切换时同样自动清理该账号残留空白幽灵项 */
  ls2.setItem('kami-llm-pool-v1:alice', JSON.stringify({
    configs: [
      { name: '默认', source: 'openai', apiurl: 'https://api.example/v1', key: '', model: 'gpt-4o-mini' },
      { name: '默认(manual)-4', source: 'custom', apiurl: '', key: '', model: '' }
    ]
  }));
  p2.setScope('alice');
  assert.ok(!p2.names().includes('默认(manual)-4'), '切换 scope 后自动清理该账号的空白幽灵项'); count++;

  /* 回归（v0.94-3 用户实报）：v0.94-1 已把 shared:默认 密钥抄进 默认(manual)(-N)（source:'custom', apiurl:'', model:''），
     syncKeys 会先填满 key，必须按形状清理并删除幽灵密钥，绝不误伤 默认 本身与它的密钥 */
  const mem3 = new Map();
  const ls3 = {
    getItem: k => mem3.has(k) ? mem3.get(k) : null,
    setItem: (k, v) => mem3.set(k, String(v)),
    removeItem: k => mem3.delete(k)
  };
  const sharedKey = (sc, n) => 'kami-llm-keys-v1:' + encodeURIComponent(sc) + ':shared:' + encodeURIComponent(n);
  ls3.setItem(sharedKey('local', '默认'), 'sk-real-default');
  ls3.setItem(sharedKey('local', '默认(manual)'), 'sk-real-default');
  ls3.setItem(sharedKey('local', '默认(manual)-2'), 'sk-real-default');
  ls3.setItem(sharedKey('local', '默认(manual)-3'), 'sk-real-default');
  ls3.setItem('kami-llm-pool-v1:local', JSON.stringify({
    configs: [
      { name: '默认', source: 'openai', apiurl: 'https://real.relay/v1', key: '', model: 'gpt-4.1' },
      { name: '默认(manual)', source: 'custom', apiurl: '', key: '', model: '' },
      { name: '默认(manual)-2', source: 'custom', apiurl: '', key: '', model: '' },
      { name: '默认(manual)-3', source: 'custom', apiurl: '', key: '', model: '' },
      { name: '临时配置', source: 'openai', apiurl: 'https://tmp.relay/v1', key: '', model: 'tmp-model' }
    ]
  }));
  const p3 = createKamiLlmPool({ localStorage: () => ls3, onSave: () => {}, scope: 'local' });
  p3.load([]);
  eq(p3.names(), ['默认', '临时配置'], '含窃取密钥但无地址无模型的 默认(manual)(-N) 全部自动清理');
  eq(ls3.getItem(sharedKey('local', '默认')), 'sk-real-default', '清理幽灵后 默认 的密钥完好保留');
  eq(p3.get('默认').key, 'sk-real-default', '内存中 默认 的密钥完好保留');
  assert.equal(ls3.getItem(sharedKey('local', '默认(manual)')), null, '已删幽灵 默认(manual) 的密钥同步清除'); count++;
  assert.equal(ls3.getItem(sharedKey('local', '默认(manual)-2')), null, '已删幽灵 默认(manual)-2 的密钥同步清除'); count++;
  assert.equal(ls3.getItem(sharedKey('local', '默认(manual)-3')), null, '已删幽灵 默认(manual)-3 的密钥同步清除'); count++;

  /* 空白旧条目若自带窃取密钥（source:'custom', apiurl:'', model:''），migrateLegacy 也绝不生成 默认(manual) */
  const migStolen = p3.migrateLegacy([{ name: '默认', source: 'custom', apiurl: '', key: 'sk-real-default', model: '' }], 'manual');
  eq(migStolen.changed, false, '含窃取密钥但无地址无模型的旧 默认 不触发写入');
  eq(migStolen.mapped['默认'], '默认', '含窃取密钥的旧 默认 映射到已有 默认');
  eq(p3.names(), ['默认', '临时配置'], 'migrateLegacy 不再衍生 默认(manual)');

  /* 清理当前账号的重复配置，保留其他存储。 */
  ls3.setItem(sharedKey('alice', '默认'), 'sk-alice-def');
  ls3.setItem(sharedKey('alice', '默认(manual)'), 'sk-alice-def');
  ls3.setItem(sharedKey('alice', '默认(manual)-2'), 'sk-alice-def');
  ls3.setItem(sharedKey('alice', '默认(manual)-3'), 'sk-alice-uniq');
  ls3.setItem('kami-llm-pool-v1:local', JSON.stringify({
    configs: [
      { name: '默认', source: 'openai', apiurl: 'https://real.relay/v1', key: '', model: 'gpt-4.1' },
      { name: '默认(manual)', source: 'custom', apiurl: '', key: '', model: '' },
      { name: '默认(manual)-2', source: 'openai', apiurl: 'https://real.relay/v1', key: '', model: 'gpt-4.1' },
      { name: '默认(manual)-3', source: 'deepseek', apiurl: 'https://uniq.ds/v1', key: '', model: 'deepseek-chat' },
      { name: '临时配置', source: 'openai', apiurl: 'https://tmp.relay/v1', key: '', model: 'tmp-model' }
    ]
  }));
  ls3.setItem('kami-llm-pool-v1:alice', JSON.stringify({
    configs: [
      { name: '默认', source: 'openai', apiurl: 'https://real.relay/v1', key: '', model: 'gpt-4.1' },
      { name: '默认(manual)', source: 'custom', apiurl: '', key: '', model: '' },
      { name: '默认(manual)-2', source: 'openai', apiurl: 'https://real.relay/v1', key: '', model: 'gpt-4.1' },
      { name: '默认(manual)-3', source: 'deepseek', apiurl: 'https://uniq.ds/v1', key: '', model: 'deepseek-chat' },
      { name: '临时配置', source: 'openai', apiurl: 'https://tmp.relay/v1', key: '', model: 'tmp-model' }
    ]
  }));
  p3.load([]);
  p3.setScope('alice');
  eq(p3.names(), ['默认', '默认(manual)-3', '临时配置'], 'alice scope 下清理窃取密钥幽灵与同端点重复项，保留唯一已填 默认(manual)-3');
  const localAfterPrune = JSON.parse(ls3.getItem('kami-llm-pool-v1:local')).configs.map(c => c.name);
  eq(localAfterPrune, ['默认', '默认(manual)-3', '临时配置'], 'alice scope 清理的幽灵同步从 local 键剥离');

  /* 删除 alice 配置不影响单机配置。 */
  eq(p3.remove('临时配置'), true, 'alice scope 删除临时配置成功');
  eq(JSON.parse(ls3.getItem('kami-llm-pool-v1:local')).configs.map(c => c.name), localAfterPrune, '账号不得修改公共配置');
  const varsAfterDel = p3.serializeForVars();
  const pReload = createKamiLlmPool({ localStorage: () => ls3, onSave: () => {}, scope: 'local' });
  pReload.load(varsAfterDel);
  pReload.setScope('alice');
  eq(pReload.names(), ['默认', '默认(manual)-3'], '刷新重载后已删除的临时配置不再从 local 复活');
}
console.log('✓ 集中化副模型池：' + count + ' 项通过');
