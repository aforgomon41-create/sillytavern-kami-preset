/* 2026-12-31 本轮性能改动的专属回归：模块通知 / 快照缓存 / 迁移分批结果一致 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  transformV1V2ToV3, transformV1V2ToV3Batched, runMigrationChain, runMigrationChainAsync,
  detectLegacySolveChat, readLegacySolveData
} from '../../src/scripts/_data-migrate.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/* ── 1. 工具箱桥：按模块通知与快照缓存 ── */
let rollCalls = 0, searchGetCalls = 0, statusCalls = 0;
globalThis.rollInfo = () => { rollCalls++; return { ok: true, enabled: true, minDepth: 2 }; };
globalThis.summaryInfo = () => ({ ok: true, enabled: true, name: 'entry' });
globalThis.chatLen = () => 8;
globalThis.cfg = { grandOn: false, threshold: 100, keep: 2, chunk: 3 };
globalThis.st = { pins: [], blocks: [], suspect: [], pending: [], orphan: [], error: null, notice: [], lbName: '' };
globalThis.measure = { last: { total: 0 } };
globalThis.pipeline = { running: false, done: 0, total: 0 };
globalThis.lastError = null;
globalThis.COPY = { toasts: { toggleFail: '{err}' } };
globalThis.LLM_POOL = { snapshot: () => [], get: () => null };
globalThis.createKamiLlmBridge = () => ({ get: () => ({ mode: 'tavern' }) });
globalThis.cachedModelList = () => null;
globalThis.fetchModelList = () => undefined;
globalThis.fetchState = 'idle';
globalThis.tavernCCProfiles = () => [];
globalThis.compressLlmEditor = {};
globalThis.SEARCH = {
  bridge: () => ({ get: () => { searchGetCalls++; return { enabled: true }; } }),
  status: () => { statusCalls++; return { enabled: true, mode: 'service', running: false, manualRunning: false }; },
  subscribeProgress: () => () => {}
};
globalThis.MANUAL_SEARCH_UI = { llm: () => ({ get: () => ({ mode: 'tavern' }) }), lastTopic: () => '', setShortcut: () => {} };
globalThis.POSTPROC = null;
globalThis.IMAGE_GEN = null;
globalThis.toast = () => {};

function loadFragment(rel, names) {
  const src = fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/^export /gm, '');
  return new Function(src + '\nreturn { ' + names.join(', ') + ' };')();
}
const tb = loadFragment('../../src/scripts/_toolbox-bridge.js', ['toolboxBridge', 'bridgeNotify']);
const bridge = tb.toolboxBridge();
let compressHits = 0, searchHits = 0, manualHits = 0, globalHits = 0;
bridge.subscribe(() => { globalHits++; });
bridge.scope('compress').subscribe(() => { compressHits++; });
bridge.scope('search').subscribe(() => { searchHits++; });
bridge.scope('manual').subscribe(() => { manualHits++; });

tb.bridgeNotify('search');
await tick();
assert.equal(searchHits, 1, '搜索变化只叫搜索订阅者');
assert.equal(compressHits, 0, '搜索变化不连带压缩页');
assert.equal(manualHits, 0);
assert.equal(globalHits, 0, '模块通知不惊动全局（按钮）订阅');

tb.bridgeNotify();
await tick();
assert.equal(compressHits, 1, '全局通知兼容旧调用');
assert.equal(searchHits, 2);
assert.equal(manualHits, 1);
assert.equal(globalHits, 1);

rollCalls = 0;
bridge.compress.get();
bridge.compress.get();
bridge.compress.get();
assert.equal(rollCalls, 1, '同一版本内压缩快照只算一次');
tb.bridgeNotify('compress');
bridge.compress.get();
assert.equal(rollCalls, 2, '压缩通知后才重新计算');

searchGetCalls = 0;
bridge.search.get();
bridge.search.get();
assert.equal(searchGetCalls, 1, '搜索快照缓存命中');
tb.bridgeNotify('search');
bridge.search.get();
assert.equal(searchGetCalls, 2);
statusCalls = 0;
bridge.manual.status();
bridge.manual.status();
assert.equal(statusCalls, 1, '手动搜索状态缓存命中');
tb.bridgeNotify('manual');
bridge.manual.status();
assert.equal(statusCalls, 2);

/* ── 2. 其他功能 / 更新：互不连累 + 缓存 ── */
let tagCalls = 0, updateCalls = 0;
globalThis.readGodCmd = () => ({ on: false, text: '' });
globalThis.tagFixMode = 'off';
globalThis.tagFixAll = false;
globalThis.tagFixCustom = [];
globalThis.slopOn = false;
globalThis.slopRules = [];
globalThis.tagFixStat = { fixed: 0 };
globalThis.tagFixApiReady = () => true;
globalThis.TAGFIX_COPY = { statNone: '' };
globalThis.SLOP_COPY = {};
globalThis.GODCMD_COPY = {};
globalThis.EXPORT_NOTICE = {};
globalThis.INHERIT_COPY = {};
globalThis.TAGFIX_MODES = [];
globalThis.setTagFixMode = (id) => { globalThis.tagFixMode = id; };
globalThis.slopStatText = () => 'none';
globalThis.kamiUpdateApi = () => ({ status: () => { updateCalls++; return { repo: { configured: true, owner: 'a', repo: 'b' }, busy: false, lastCheckedAt: '' }; } });
globalThis.presetVersionOf = () => null;
globalThis.presetNameNow = () => 'x';
globalThis.tavernVersionText = () => '1';
globalThis.callGlobal = () => '';
globalThis.BUILD_N = '';
globalThis.inheritFromName = '';
globalThis.inheritAtText = '';

const tools = loadFragment('../../src/scripts/_tools-bridge.js', ['toolsBridge', 'updateBridge', 'toolsNotify']);
const other = tools.toolsBridge();
const upd = tools.updateBridge();
let otherHits = 0, updateHits = 0;
other.subscribe(() => { otherHits++; });
upd.subscribe(() => { updateHits++; });

tools.toolsNotify('other');
await tick();
assert.equal(otherHits, 1, '其他功能变化只叫其他页');
assert.equal(updateHits, 0, '更新页不跟着重画');
tools.toolsNotify('update');
await tick();
assert.equal(updateHits, 1);
assert.equal(otherHits, 1);
tools.toolsNotify();
await tick();
assert.equal(otherHits, 2, '全局通知两者都叫，预设面板仍能刷新');
assert.equal(updateHits, 2);

other.get(); other.get();
assert.equal(otherHits, 2);
updateCalls = 0;
upd.get(); upd.get();
assert.equal(updateCalls, 1, '更新页快照缓存命中');
other.setTagMode('smart');
assert.equal(other.get().tag.mode, 'smart', '写入后旧缓存作废，重新读状态');

/* ── 3. 迁移：分批转换与同步版本结果一致，并确实分多次让出 ── */
function makeRaw() {
  const chars = {}, visChars = {}, outfits = {}, tags = {};
  for (let i = 0; i < 60; i++) {
    chars[' c' + i + ' '] = {
      name: '角色' + i, tier: i % 3 === 0 ? '配角' : '主要角色', gender: '女', age: '20',
      personality: { openness: 50 }, attachment: { secure: 40 }, intimacy: { trust: 30 },
      relationships: i % 4 === 0 ? '旧关系文字' : '', relations: { a: 1 }, knowledge: { k: 1 }, secrets: { s: 1 },
      appearance: { x: 1 }, outfit: { y: 2 }, status: { z: 3 }, background: '背景'
    };
    visChars['v' + i] = { name: '视觉' + i, gender: '女', age: '20', appearance: { hair: '黑' }, outfits: ['o' + i] };
    outfits['o' + i] = { name: '服装' + i, description: '描述', items: ['a', 'b'] };
    tags['floor' + i] = { floor: i, swipeId: 0, updatedAt: 1, items: [{ characterId: 'v' + i, outfitId: 'o' + i, pose: '站', expression: '笑' }] };
  }
  return {
    meta: { schemaVersion: 1 },
    narrative: { characters: chars, threads: { t1: { title: '暗线' } }, offstage: {}, boredom: 2, worldMemory: { m: 1 } },
    visual: { characters: visChars, outfits, folders: { characters: ['a'], outfits: ['b'] } },
    imagetags: tags
  };
}
const raw = makeRaw();
const meta = { currentFloor: 5 };
const sync = transformV1V2ToV3(raw, meta);
let yields = 0;
const asyncRes = await transformV1V2ToV3Batched(raw, meta, async () => { yields++; await tick(); });
assert.ok(yields >= 4, '大数据转换分多次让出主线程（实际 ' + yields + ' 次）');
delete sync.data.meta.updatedAt; delete asyncRes.data.meta.updatedAt;
assert.deepEqual(asyncRes.data, sync.data, '分批转换与同步转换结果一致');
assert.deepEqual(asyncRes.warnings, sync.warnings, '提示一致');

const syncChain = runMigrationChain(raw, 1, meta);
const asyncChain = await runMigrationChainAsync(raw, 1, meta, async () => { await tick(); }, true);
delete syncChain.data.meta.updatedAt; delete asyncChain.data.meta.updatedAt;
assert.deepEqual(asyncChain.data, syncChain.data, '异步迁移链结果一致');
assert.equal(asyncChain.ok, true);

/* 检测只读不克隆：拿到的是原对象引用，计数期间不产生副本 */
const ctx = { chatId: 'c1', chatMetadata: { variables: { kami: { data: raw } } } };
assert.equal(readLegacySolveData(ctx), raw, '检测读取不复制大存档');
const det = detectLegacySolveChat(ctx);
assert.equal(det.needed, true);
assert.equal(det.summary.characters, 60);
assert.equal(det.summary.visualChars, 60);
assert.equal(det.summary.outfits, 60);
assert.equal(det.summary.imageFloors, 60);

console.log('✓ 本轮性能专属测试通过（模块通知 / 快照缓存 / 迁移分批）');
