import assert from 'node:assert/strict';
import { recoverKamiPending } from '../../src/scripts/_solve-kami.js';

import * as postprocPure from '../../src/scripts/_postproc-pure.js';
import { createKamiPostProcService } from '../../src/scripts/_postproc-service.js';
import { createKamiLlmBridge, createKamiLlmSettingsController } from '../../src/scripts/_llm-settings.js';

Object.assign(globalThis, postprocPure, { createKamiLlmBridge, createKamiLlmSettingsController });
let checks = 0;
const equal = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };
const rejects = async (fn, pattern, message) => { await assert.rejects(fn, pattern, message); checks++; };

const floorKey = 'f1_s0';
const items = [{ id: 'i1', scene: 'rain' }];
const imageKey = `imagetags.${floorKey}`;

function makeDraft({ floor = floorKey, binding = { chatId: 'chat-1' }, expectedHead = 'h0', extraSet = {}, extraActions = [] } = {}) {
  return {
    binding: structuredClone(binding),
    expectedHead,
    commit: {
      id: 'h1',
      actions: [
        {
          kind: 'operations',
          source: 'user',
          actionId: 'a',
          operations: { $set: { [`imagetags.${floor}`]: { items: structuredClone(items) }, ...structuredClone(extraSet) } }
        },
        ...structuredClone(extraActions)
      ]
    }
  };
}

function makeCtrl(setup = () => {}) {
  const ctrl = {
    calls: [],
    status: { pendingCount: 1, pendingImportError: '', headId: 'h0', chatId: 'chat-1', boundChatId: 'chat-1', ready: true },
    drafts: [makeDraft()],
    getStatus() { return { ...ctrl.status }; },
    getPending() { return structuredClone(ctrl.drafts); },
    async retryPending() {
      ctrl.calls.push(['retryPending']);
      ctrl.drafts = [];
      ctrl.status.pendingCount = 0;
      ctrl.status.headId = 'h1';
      return { id: 'h1' };
    },
    async discardPending() {
      ctrl.calls.push(['discardPending']);
      ctrl.drafts = [];
      ctrl.status.pendingCount = 0;
    },
    async submit(operations, options) {
      ctrl.calls.push(['submit', structuredClone(operations), options && { ...options }]);
      ctrl.drafts = [];
      ctrl.status.pendingCount = 0;
      ctrl.status.headId = 'h2';
      return { id: 'h2' };
    }
  };
  setup(ctrl);
  return ctrl;
}

const names = ctrl => ctrl.calls.map(call => call[0]);
const failRetry = ctrl => {
  ctrl.retryPending = async () => { ctrl.calls.push(['retryPending']); throw new Error('保存失败'); };
};
const pass = () => {};
const recover = ctrl => recoverKamiPending(ctrl, floorKey, pass);

/* ① 无草稿：直接返回 null，不调用恢复方法 */
{
  const ctrl = makeCtrl(c => { c.status.pendingCount = 0; c.drafts = []; });
  equal(await recover(ctrl), null, '没有待保存草稿时返回 null');
  equal(names(ctrl), [], '无草稿时不调用重试、撤回或覆盖');
}

/* ② 重试成功：复用原提交，不丢弃也不覆盖 */
{
  const ctrl = makeCtrl();
  equal(await recover(ctrl), { commit: { id: 'h1' }, items, overwritten: false }, '重试成功返回原提交与插图');
  equal(names(ctrl), ['retryPending'], '重试成功只调用 retryPending');
  equal(ctrl.status.pendingCount, 0, '重试成功后待保存计数清零');
}

/* ③ 重试失败后覆盖：唯一纯插图操作、同楼且版本未变 */
{
  const ctrl = makeCtrl(c => { failRetry(c); });
  equal(await recover(ctrl), { commit: { id: 'h2' }, items, overwritten: true }, '重试失败后用原插图覆盖并返回新提交');
  equal(names(ctrl), ['retryPending', 'discardPending', 'submit'], '覆盖路径先重试、再撤回、最后提交');
  const submit = ctrl.calls.find(call => call[0] === 'submit');
  equal(submit[1], { $set: { [imageKey]: { items } } }, '重新提交原本的整组 $set 插图');
  equal(submit[2].expectedHead, 'h0', '重新提交仍以原版本为基线');
}

/* ④ 已落盘：撤回检查发现 headId 已是草稿提交，不再覆盖 */
{
  const ctrl = makeCtrl(c => {
    failRetry(c);
    c.discardPending = async () => {
      c.calls.push(['discardPending']);
      c.drafts = [];
      c.status.pendingCount = 0;
      c.status.headId = 'h1';
    };
  });
  const result = await recover(ctrl);
  equal(result.commit.id, 'h1', '已落盘时返回原草稿提交');
  equal(result.items, items, '已落盘时仍返回该楼插图');
  equal(result.overwritten, false, '已落盘不需要再次覆盖');
  equal(names(ctrl), ['retryPending', 'discardPending'], '已落盘时不得再 submit');
}

/* ⑤ 不同楼、不同候选版本或不同聊天：只重试，失败后绝不丢弃或覆盖 */
async function assertRetryOnly(ctrl, message) {
  await rejects(() => recover(ctrl), /保存失败/, message + '：保留原错误');
  equal(names(ctrl), ['retryPending'], message + '：不得调用撤回或提交');
  ok(ctrl.status.pendingCount === 1 && ctrl.drafts.length === 1, message + '：草稿必须保留');
}
await assertRetryOnly(makeCtrl(c => { c.drafts = [makeDraft({ floor: 'f2_s0' })]; failRetry(c); }), '不同楼层');
await assertRetryOnly(makeCtrl(c => { c.drafts = [makeDraft({ floor: 'f1_s1' })]; failRetry(c); }), '同楼不同候选');
await assertRetryOnly(makeCtrl(c => { c.drafts = [makeDraft({ expectedHead: 'h-old' })]; failRetry(c); }), '候选版本已变化');
for (const [label, setup] of [
  ['草稿属于别的聊天', c => { c.drafts = [makeDraft({ binding: { chatId: 'chat-2' } })]; }],
  ['内核已绑定别的聊天', c => { c.status.boundChatId = 'chat-2'; }]
]) {
  const ctrl = makeCtrl(c => { setup(c); failRetry(c); });
  await rejects(() => recover(ctrl), /聊天不一致/, label + '：直接拒绝');
  equal(names(ctrl), [], label + '：不得重试、撤回或覆盖');
  ok(ctrl.status.pendingCount === 1 && ctrl.drafts.length === 1, label + '：草稿必须保留');
}

/* ⑥ 混合角色数据：不是纯插图草稿，只重试不覆盖 */
{
  const mixedSet = makeCtrl(c => {
    c.drafts = [makeDraft({ extraSet: { 'visual.characters.alice': { name: 'Alice' } } })];
    failRetry(c);
  });
  await assertRetryOnly(mixedSet, '插图与角色同组写入');
  const mixedActions = makeCtrl(c => {
    c.drafts = [makeDraft({ extraActions: [{ kind: 'operations', source: 'user', actionId: 'b', operations: { $set: { 'narrative.characters.bob': { name: 'Bob' } } } }] })];
    failRetry(c);
  });
  await assertRetryOnly(mixedActions, '插图与角色分成多个操作');
}

/* ⑦ 取消：同步 guard 抛错后不得继续写入或撤回 */
{
  const ctrl = makeCtrl();
  await rejects(() => recoverKamiPending(ctrl, floorKey, () => { throw new Error('任务已取消'); }), /任务已取消/, '开始前取消直接中止');
  equal(names(ctrl), [], '开始前取消不调用内核');
}
{
  let cancelled = false;
  const ctrl = makeCtrl(c => {
    failRetry(c);
    c.retryPending = async () => { c.calls.push(['retryPending']); cancelled = true; throw new Error('保存失败'); };
  });
  await rejects(() => recoverKamiPending(ctrl, floorKey, () => { if (cancelled) throw new Error('任务已取消'); }), /任务已取消/, '重试失败后取消');
  equal(names(ctrl), ['retryPending'], '重试失败后取消不得撤回或覆盖');
}
{
  let cancelled = false;
  const ctrl = makeCtrl(c => {
    failRetry(c);
    c.discardPending = async () => {
      c.calls.push(['discardPending']);
      cancelled = true;
      c.drafts = [];
      c.status.pendingCount = 0;
    };
  });
  await rejects(() => recoverKamiPending(ctrl, floorKey, () => { if (cancelled) throw new Error('任务已取消'); }), /任务已取消/, '撤回后取消');
  equal(names(ctrl), ['retryPending', 'discardPending'], '撤回后取消不得重新提交覆盖');
}

/* ⑧ 导入失败：待保存错误未解决，不尝试写入 */
{
  const ctrl = makeCtrl(c => {
    c.status.pendingCount = 1;
    c.status.pendingImportError = '本地草稿无法导入：格式无效';
    c.drafts = [];
  });
  await rejects(() => recover(ctrl), /本地草稿无法导入/, '导入失败必须报错');
  equal(names(ctrl), [], '导入失败不得重试、撤回或覆盖');
}

/* ⑨ 撤回失败：保留原草稿，不继续覆盖 */
{
  const ctrl = makeCtrl(c => {
    failRetry(c);
    c.discardPending = async () => { c.calls.push(['discardPending']); throw new Error('撤回草稿失败'); };
  });
  await rejects(() => recover(ctrl), /撤回草稿失败/, '撤回失败必须报错');
  equal(names(ctrl), ['retryPending', 'discardPending'], '撤回失败不得继续 submit');
  ok(ctrl.status.pendingCount === 1 && ctrl.drafts.length === 1, '撤回失败保留草稿');
}

// 实际服务收到之前未存的结果时，不重复调用模型，只有确认新标签后才清理旧图。
for (const outcome of ['retry', 'overwrite', 'offline', 'wrong-id', 'save-conflict']) {
  let requests = 0;
  const old = [{ id: 'old' }], cleared = [], shown = [];
  const ctrl = makeCtrl();
  if (outcome !== 'retry') failRetry(ctrl);
  if (outcome === 'offline') ctrl.submit = async () => { throw new Error('仍未联网'); };
  const solve = {
    ready: () => true, status: () => ctrl.getStatus(), getHeadId: () => ctrl.status.headId,
    recoverPending: (fk, guard) => recoverKamiPending(ctrl, fk, guard),
    settleImageSave: async guard => {
      guard();
      equal(cleared.length, 0, '酒馆的旧快照仍可能落盘，不能提前清理');
      if (outcome === 'save-conflict') throw new Error('保存期间聊天已变化');
    },
    getFloorImagetags: () => ctrl.status.pendingCount || outcome === 'wrong-id' ? old : items,
  };
  const ctx = { chatId: 'chat-1', chat: [{ is_user: true, mes: '问' }, { mes: '答', swipe_id: 0 }] };
  const pp = createKamiPostProcService({
    host: { KamiVars: { getPostProcEnabledModules: () => ['illustration'] } },
    context: () => ctx, solve, readVariables: () => ({}), writeVariables: () => {},
    raw: async () => { requests++; throw new Error('不应调用模型'); },
    clearFloorSlots: async (...args) => cleared.push(args),
    onFloorImagetags: (...args) => shown.push(args), toast: () => {},
  });
  pp.bridge().configure({ illustration: { enabled: true, writeMode: 'solve', maintainWardrobe: false } });
  const result = await pp.runForFloor(1, 'manual');
  const saved = outcome === 'retry' || outcome === 'overwrite';
  equal(result.ok, saved, outcome + '：恢复结果 ' + (result.error || ''));
  equal(requests, 0, '恢复时不调用副模型');
  equal(cleared, saved ? [[1, floorKey, 'postproc', old]] : [], '只在新标签正确落盘后清理本楼旧图');
  equal(shown.length, saved ? 1 : 0, '只通知成功恢复的新插图');
  equal(pp.bridge().get().runtime.running, false, '恢复后释放任务');
  pp.shutdown();
}

console.log(`✓ 待保存插图恢复：${checks} 项通过`);
