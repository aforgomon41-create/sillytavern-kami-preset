#!/usr/bin/env node
/**
 * 统一变量中枢离线单测（Clean-Slate Schema v5 · 定义 kami-state-v3 · 真实 SOLVE Kernel 全量验收）：
 * - 5 主干模块（scene / characters / threads / world / illustration）+ 3 角色强依附切片（char_score / char_rpg / char_nsfw）
 * - 4 实体集合（characters / threads / world / outfits）+ 6 外键级联（refs）
 * - 主角 tier==='主角' 永不折叠 + 离场折叠 + related 人际裁剪 + world neighborhood 地点邻域裁剪
 * - 弹性 oneOf meters（数值条 + 文本描写）+ $transfer 货币守恒与透支拦截 +好感 ±10 限幅
 * - 玩家世界志铁律保护（source==='玩家'）
 * - _vars-hub.js：applyPreset / setSlice / spoilerMode / 共享算子协议联动 / 注入聚合
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  KAMI_SOLVE_SCHEMA_VERSION,
  KAMI_SOLVE_DEF_ID,
  KAMI_SOLVE_BLOCK_TAGS,
  buildKamiSolveDefinition,
  createKamiSolveBridge,
  attachOutfitOverrideResets,
  normalizeSceneState
} from '../../src/scripts/_solve-kami.js';
import {
  KAMI_VAR_MODULE_IDS,
  KAMI_SOLVE_PROTOCOL_PROMPT_ID,
  KAMI_VAR_MODULES,
  extractSceneStateBlock,
  createKamiVarsHub
} from '../../src/scripts/_vars-hub.js';
import { createKamiLocalStore } from '../../src/scripts/_local-store.js';
import * as postprocPure from '../../src/scripts/_postproc-pure.js';

let count = 0;
function ok(cond, msg) { assert.ok(cond, msg); count++; }
function eq(a, b, msg) { assert.deepEqual(a, b, msg); count++; }

const injectedKeys = ['normalizeSceneState', 'extractKamiVarsBlock', 'sanitizeMainKamiVarsOps'];
const prevDesc = new Map();
for (const k of injectedKeys) { prevDesc.set(k, Object.getOwnPropertyDescriptor(globalThis, k)); }
globalThis.normalizeSceneState = normalizeSceneState;
globalThis.extractKamiVarsBlock = postprocPure.extractKamiVarsBlock;
globalThis.sanitizeMainKamiVarsOps = postprocPure.sanitizeMainKamiVarsOps;

function makeMemLs() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    _map: m
  };
}

const kernelPath = new URL('../../../面向LLM的酒馆变量框架/dist/kernel.min.js', import.meta.url);
if (!fs.existsSync(kernelPath)) {
  console.log('SKIP: 未找到真实 SOLVE Kernel dist/kernel.min.js');
  process.exit(0);
}
await import(kernelPath.href);
const kernel = globalThis.__SOLVE_KERNEL__;
ok(kernel && kernel.abiVersion === 1 && kernel.engine, '真实 SOLVE Kernel v1 加载成功');

const eng = kernel.engine;
const def = buildKamiSolveDefinition(eng.z, eng);
eq(def.id, KAMI_SOLVE_DEF_ID, '定义 ID 为 kami-state-v3');
eq(KAMI_SOLVE_SCHEMA_VERSION, 5, 'Schema 版本为 5');
eq(def.initialData.meta.schemaVersion, 5, 'initialData.meta.schemaVersion === 5');
eq(KAMI_SOLVE_BLOCK_TAGS.model, 'kami_vars', '统一块标签为 kami_vars');
eq(KAMI_SOLVE_BLOCK_TAGS.mutual, undefined, '省略 mutual 避免污染正文');

const compiled = await eng.compile(def);
ok(compiled && compiled.fingerprint && !compiled.facets, 'kami-state-v3 真实 compile() 成功');
eq(compiled.entities.length, 4, '已注册 4 类实体集合（characters/threads/world/outfits）');
eq(compiled.refs.length, 6, '已注册 6 条 refs 外键级联');

const core = new eng.SolveCore(compiled);
let state = await core.initialize();
eq(state.engineState.activeModules, {
  characters: true, char_score: true, char_rpg: false, char_nsfw: false,
  threads: true, world: true, scene: true, illustration: false
}, '默认 5 主干 + 3 子切片开关符合预期');

/* ① 条件指南：空角色库触发首次建档 */
ok(eng.guide(compiled, state, 'characters').includes('首次建档'), '空角色库触发首次建档指南');

/* ② 建档（主角/在场核心/离场配角/龙套模板）+ 世界志层级与邻域 + 暗线 links + 轮次戳 */
let res = await core.execute([
  { $createEntity: {
    'characters.shen_zhou': { name: '沈舟', tier: '主角', role: '稽查文书', status: '离场·在家', profile: { goal: '查清白鸥号旧案', mind: '怀疑顾晏' } },
    'characters.lin_yue': { name: '林月', tier: '核心', role: '走私船长', status: '在场·警戒', profile: { personality: '嘴硬心软', goal: '凑够尾款' } },
    'characters.gu_yan': { name: '顾晏', tier: '核心', role: '副厅长', status: '离场·宴客', profile: { background: '税改操盘手' } },
    'characters.guard_a': { $from: '@tpl_npc_minor', name: '门卫老张', role: '门卫', status: '在场' },
    'world.w_harbor': { $from: '@tpl_world_entry', name: '灰港', kind: '地点', summary: '雾雨海港' },
    'world.w_pier7': { $from: '@tpl_world_entry', name: '七号栈桥', kind: '地点', summary: '木质货桥', parent: 'w_harbor' },
    'world.w_depot': { $from: '@tpl_world_entry', name: '废盐仓', kind: '地点', summary: '紧邻栈桥', parent: 'w_harbor', links: ['w_pier7'] },
    'world.w_far': { $from: '@tpl_world_entry', name: '北灯岛', kind: '地点', summary: '远海荒岛' },
    'world.w_rule': { $from: '@tpl_world_entry', name: '宵禁铁律', kind: '设定', summary: '子时禁航', source: '玩家' }
  } },
  { $set: { 'world.w_pier7.links': ['w_depot'] } },
  { $createEntity: { 'threads.t_patrol': { $from: '@tpl_thread_clock', title: '巡逻艇封锁', actor: '盐商公会', progress: 1, maxSteps: 4, stage: '逼近', trigger: '封死栈桥', visibility: 'hidden', links: ['gu_yan', 'w_pier7'] } } },
  { $set: {
    '@lin_yue.relations.shen_zhou': { score: 20, label: '交易伙伴', note: '靠谱' },
    '@lin_yue.relations.gu_yan': { score: -70, label: '死对头', note: '除名元凶' },
    'scene.current.place': '七号栈桥',
    'scene.current.weather': '暴雨',
    'scene.current.present': ['lin_yue', 'guard_a'],
    'scene.current.locationId': 'w_pier7'
  } },
  { $push: { '@lin_yue.profile.log': '暴雨夜改赴栈桥接头' } },
  { $push: { '@t_patrol.log': '绿灯亮起' } }
], state, { source: 'model', authorInputs: { solveRound: 3 } });
ok(!res.feedback.some((f) => f.level === 'L3'), 'v5 批量建档无 L3 错误：' + JSON.stringify(res.feedback));
state = res.state;
eq(state.data.meta.round, 3, 'meta.round=3');
eq(state.data.characters.lin_yue.profile.log, [{ round: 3, text: '暴雨夜改赴栈桥接头' }], 'profile.log 自动打轮次戳');
eq(state.data.threads.t_patrol.log, [{ round: 3, text: '绿灯亮起' }], 'threads.log 自动打轮次戳');
ok(eng.guide(compiled, state, 'world').includes('玩家铁律保护'), '存在 source=玩家 时触发玩家铁律保护指南');

/* ③ main_narrative 投影：主角永不折叠 + 离场非主角折叠 + related 人际裁剪 + world neighborhood 邻域裁剪 */
const proj = eng.project(compiled, state, { view: 'main_narrative' });
ok(proj.characters['@shen_zhou']?.profile?.goal === '查清白鸥号旧案', '主角即使不在 present 也永不折叠');
ok(proj.characters['@lin_yue']?.profile?.personality === '嘴硬心软', '在场核心全展开');
ok(proj.characters['@gu_yan']?.status === '离场·宴客' && !proj.characters['@gu_yan']?.profile, '离场非主角自动折叠');
ok(proj.characters['@lin_yue']?.relations?.shen_zhou && !proj.characters['@lin_yue']?.relations?.gu_yan, 'related 仅保留在场与主角人际');
ok(proj.world['@w_pier7']?.summary === '木质货桥' && proj.world['@w_harbor']?.summary === '雾雨海港' && proj.world['@w_depot']?.summary === '紧邻栈桥', 'neighborhood 保留当前地点+上级区域+直连地点');
ok(proj.world['@w_far']?.name === '北灯岛' && !proj.world['@w_far']?.summary, 'neighborhood 折叠远端地点');
ok(proj.world['@w_rule']?.source === '玩家', '非地点世界志条目完整保留');

/* ④ maxDelta 限幅：好感 ±10 / 暗线 ±2 + validateState 强拦 progress > maxSteps */
res = await core.execute({ $inc: { '@lin_yue.relations.shen_zhou.score': 25 } }, state, { source: 'model', authorInputs: { solveRound: 4 } });
eq(res.state.data.characters.lin_yue.relations.shen_zhou.score, 30, 'relations.*.score 单次限幅 +10（20 -> 30）');
ok(res.feedback.some((f) => f.level === 'L2' && f.code === 'DELTA_CLAMPED'), '好感超幅产生 L2 DELTA_CLAMPED');
state = res.state;

const clampedProgRes = await core.execute({ $set: { '@t_patrol.progress': 5 } }, state, { source: 'model', authorInputs: { solveRound: 5 } });
eq(clampedProgRes.state.data.threads.t_patrol.progress, 3, 'threads.*.progress 单次限幅 +2（1 -> 3）');
ok(clampedProgRes.feedback.some((f) => f.level === 'L2' && f.code === 'DELTA_CLAMPED'), '暗线进度超幅产生 L2 DELTA_CLAMPED');

const overMaxRes = await core.execute({ $set: { '@t_patrol.maxSteps': 2, '@t_patrol.progress': 3 } }, state, { source: 'model', authorInputs: { solveRound: 5 } });
ok(overMaxRes.feedback.some((f) => f.level === 'L3' && f.code === 'THREAD_PROGRESS_OVER_MAX'), 'validateState 拦截 progress > maxSteps');

/* ⑤ 强依附切片休眠隔离 + 启用 char_rpg 弹性 oneOf meters + $transfer 货币守恒 */
const rpgBlocked = await core.execute({ $set: { '@shen_zhou.rpg': { rank: '凡人' } } }, state, { source: 'model', authorInputs: { solveRound: 5 } });
ok(rpgBlocked.feedback.some((f) => f.code === 'MODULE_DORMANT'), 'char_rpg 默认休眠时拒绝写入');

state = (await core.setModule('char_rpg', true, state)).state;
res = await core.execute({
  $set: {
    '@shen_zhou.rpg': {
      rank: '凡人',
      meters: { '体力': { cur: 80, max: 100 }, '精神': '紧绷' },
      stats: { '观察': 8 },
      skills: { '复核': '熟练' },
      effects: { '受寒': '微冷' },
      wallet: { '银币': 42 },
      bag: { umb: { name: '油纸伞', count: 1, equipped: true, note: '' } }
    },
    '@lin_yue.rpg': { rank: '船长', meters: {}, stats: {}, skills: {}, effects: {}, wallet: { '银币': 10 }, bag: {} }
  }
}, state, { source: 'model', authorInputs: { solveRound: 5 } });
ok(!res.feedback.some((f) => f.level === 'L3'), '启用 char_rpg 后写入弹性量表与钱包成功：' + JSON.stringify(res.feedback));
state = res.state;

res = await core.execute({ $transfer: { '@shen_zhou.rpg.wallet.银币': { '@lin_yue.rpg.wallet.银币': 12 } } }, state, { source: 'model', authorInputs: { solveRound: 6 } });
eq([res.state.data.characters.shen_zhou.rpg.wallet['银币'], res.state.data.characters.lin_yue.rpg.wallet['银币']], [30, 22], '$transfer 守恒（42+10 = 30+22）');
state = res.state;

const overdraft = await core.execute({ $transfer: { '@shen_zhou.rpg.wallet.银币': { '@lin_yue.rpg.wallet.银币': 999 } } }, state, { source: 'model', authorInputs: { solveRound: 6 } });
ok(overdraft.feedback.some((f) => f.level === 'L3'), '$transfer 拦截透支');

/* ⑥ 外键级联删除（6 条 refs） */
res = await core.execute({ $deleteEntity: ['@guard_a'] }, state, { source: 'model', authorInputs: { solveRound: 7 } });
state = res.state;
eq(state.data.scene.current.present, ['lin_yue'], '删角色自动移出 scene.current.present');

res = await core.execute({ $deleteEntity: ['@gu_yan'] }, state, { source: 'model', authorInputs: { solveRound: 7 } });
state = res.state;
ok(!state.data.characters.lin_yue.relations.gu_yan, '删角色自动 unset 他人 relations 键');
eq(state.data.threads.t_patrol.links, ['w_pier7'], '删角色自动 remove threads.links 引用');

res = await core.execute({ $deleteEntity: ['@w_pier7'] }, state, { source: 'model', authorInputs: { solveRound: 7 } });
state = res.state;
eq(state.data.scene.current.locationId, null, '删地点自动置空 scene.current.locationId');
eq(state.data.world.w_depot.links, [], '删地点自动 remove world.links 引用');

/* ⑦ schemaText 精准裁剪休眠切片 + illustration 视觉域换装清微调 */
const schemaNoRpg = eng.schemaText(compiled, { ...state, engineState: { ...state.engineState, activeModules: { characters: true, char_score: true, char_rpg: false, char_nsfw: false, threads: false, world: true, scene: false, illustration: false } } });
ok(schemaNoRpg.includes('世界志') && !schemaNoRpg.includes('数值与背包') && !schemaNoRpg.includes('亲密域'), 'schemaText 隐藏休眠切片');
const schemaWithRpg = eng.schemaText(compiled, state);
ok(schemaWithRpg.includes('数值与背包') && schemaWithRpg.includes('弹性量表'), 'schemaText 列出已开启 rpg 切片');

state = (await core.setModule('illustration', true, state)).state;
res = await core.execute([
  { $createEntity: { 'outfits.o_coat': { $from: '@tpl_outfit_casual', name: '风衣', parts: { outer: ['trench coat'] } } } },
  { $set: { '@lin_yue.visual': { kind: 'oc', activeOutfitId: 'o_coat', outfitOverride: { add: ['scarf'], remove: [] } } } }
], state, { source: 'user' });
state = res.state;
const withReset = attachOutfitOverrideResets({ $set: { '@lin_yue.visual.activeOutfitId': 'builtin-outfit-nude' } }, state.data);
const changeRes = await core.execute(withReset, state, { source: 'user' });
eq(changeRes.state.data.characters.lin_yue.visual.outfitOverride, { add: [], remove: [] }, '换装自动清空旧 outfitOverride');

/* ⑧ 跨 iframe Realm 回归测试 */
{
  const foreignDef = vm.runInNewContext(`
    ${fs.readFileSync(new URL('../../src/scripts/_solve-kami.js', import.meta.url), 'utf8').replace(/^export /gm, '')}
    buildKamiSolveDefinition(__z, __eng, __host);
  `, { __z: eng.z, __eng: eng, __host: globalThis, URL, Blob, TextDecoder, AbortController, setTimeout, clearTimeout, console });
  const foreignCompiled = await eng.compile(foreignDef);
  for (const vName of ['main_narrative', 'postproc_all', 'postproc_visual']) {
    const tOut = eng.toToon(foreignCompiled, changeRes.state, { view: vName });
    ok(tOut && tOut !== 'null' && tOut.includes('lin_yue'), '跨 realm toToon(' + vName + ') 正常且不为 null');
  }
}

/* ⑨ _vars-hub.js v5 联动测试（5 主干 + 3 切片 + preset + spoilerMode） */
const presetState = {
  [KAMI_SOLVE_PROTOCOL_PROMPT_ID]: true,
  [KAMI_VAR_MODULES.characters.primaryPromptId]: true,
  [KAMI_VAR_MODULES.characters.companionPromptIds[0]]: true,
  [KAMI_VAR_MODULES.threads.primaryPromptId]: true,
  [KAMI_VAR_MODULES.threads.companionPromptIds[0]]: true,
  [KAMI_VAR_MODULES.world.primaryPromptId]: true,
  [KAMI_VAR_MODULES.scene.primaryPromptId]: true,
  [KAMI_VAR_MODULES.illustration.primaryPromptId]: false
};
const solveCalls = [];
const mockSolve = {
  ready: () => true,
  status: () => ({ phase: 'ready', ready: true, schemaVersion: 5, defId: 'kami-state-v3', round: 5, worldCount: 2 }),
  getModules: () => Object.keys(state.engineState.activeModules).map((n) => ({ name: n, enabled: n !== 'illustration' && n !== 'char_rpg' && n !== 'char_nsfw' })),
  setModule: async (n, on) => { solveCalls.push([n, on]); },
  projectToon: () => 'characters:\n  "@lin_yue":\n    name: 林月',
  getSchemaText: ({ onlyModules }) => '## schema(' + onlyModules.join(',') + ')',
  getGuide: ({ onlyModules }) => '【提醒】' + onlyModules.join(','),
  getLastFeedback: () => [{ level: 'L2', code: 'DELTA_CLAMPED', message: '单次变化上限', path: '/threads/t/progress' }],
  subscribe: () => () => {}
};
const hub = createKamiVarsHub({
  host: {},
  solve: mockSolve,
  localStorage: makeMemLs,
  createLocalStore: createKamiLocalStore,
  presetSync: {
    isPromptEnabled: (id) => (id in presetState ? presetState[id] : null),
    setPromptEnabled: (id, on) => { presetState[id] = !!on; return true; }
  }
});
eq(hub.getModes(), { characters: 'inline', threads: 'inline', world: 'inline', scene: 'inline', illustration: 'off' }, 'v5 默认 5 主干模式对齐');
eq(hub.getSlices(), { char_score: true, char_rpg: false, char_nsfw: false }, 'v5 默认 3 角色切片对齐');
ok(hub.getPromptInjections().schemaBlock.includes('characters,threads,world,char_score'), '直出 schemaBlock 自动携带已开启子切片');

hub.applyPreset('adventure');
eq(hub.getSlices().char_rpg, true, 'applyPreset(adventure) 自动启用 char_rpg 切片');
ok(hub.getPromptInjections().schemaBlock.includes('char_rpg'), '启用 char_rpg 后 schemaBlock 包含它');

hub.setModuleMode('characters', 'postproc');
hub.setModuleMode('threads', 'postproc');
eq(presetState[KAMI_SOLVE_PROTOCOL_PROMPT_ID], true, '仍有 world=inline 时共享协议保持开启');
hub.setModuleMode('world', 'postproc');
eq(presetState[KAMI_SOLVE_PROTOCOL_PROMPT_ID], false, '全部 SOLVE 算子切走后共享协议自动关闭');
eq(hub.setSpoilerMode(false), false, 'spoilerMode 可切换');
eq(hub.getSpoilerMode(), false, 'spoilerMode 持久化可读');

const scExtracted = extractSceneStateBlock('<introduction><scene_state>{"历法":"公历","地点":"栈桥","天气":"暴雨","在场":["lin_yue"],"地点ID":"@w_pier7"}</scene_state></introduction>');
eq(scExtracted.present, ['lin_yue'], 'extractSceneStateBlock 解析「在场」');
eq(scExtracted.locationId, 'w_pier7', 'extractSceneStateBlock 解析「地点ID」并去 @');

// status().schemaVersion 报告活跃运行时 Schema v5
{
  const fakeCtrl = {
    getStatus: () => ({ ready: true, reason: '' }),
    getState: () => ({ data: { meta: { schemaVersion: 4, round: 2 }, characters: {}, threads: {}, world: {}, outfits: {}, scene: { current: { present: [], locationId: null }, floors: {} }, folders: { characters: [], outfits: [] }, imagetags: {} }, engineState: { activeModules: {} } }),
    subscribe: () => () => {}
  };
  const fakeSess = { register: async () => {}, settled: async () => {}, subscribe: () => () => {}, getStatus: () => ({ chatId: 'c1', phase: 'ready', reason: '' }) };
  const fakeHost = { __SOLVE_KERNEL__: { abiVersion: 1, version: '0.9.0-test', isNative: true, engine: eng, openNamespace: () => ({ controller: fakeCtrl, sessions: fakeSess, dispose: async () => {} }) } };
  const br = createKamiSolveBridge({ host: fakeHost });
  await br.connect();
  const s = br.status();
  eq(s.schemaVersion, 5, 'status().schemaVersion === 5');
  eq(s.defId, 'kami-state-v3', 'status().defId === kami-state-v3');
  eq(s.archiveSchemaVersion, 4, 'status().archiveSchemaVersion 保留旧档案版本');
  await br.dispose();
}

// 跨聊天 / 并发 syncModulesToSolve 回归测试
{
  const modState = {
    characters: true, char_score: true, char_rpg: false, char_nsfw: false,
    threads: true, world: true, scene: true, illustration: false
  };
  const setCalls = [];
  const mockSolveSync = {
    ready: () => true,
    connect: async () => true,
    getModules: () => Object.keys(modState).map((name) => ({ name, enabled: modState[name] })),
    setModule: async (name, enabled) => {
      setCalls.push([name, enabled]);
      await new Promise((r) => setTimeout(r, 8));
      modState[name] = enabled;
    },
    subscribe: () => () => {}
  };
  const syncHub = createKamiVarsHub({
    host: {},
    solve: mockSolveSync,
    presetSync: { isPromptEnabled: () => null, setPromptEnabled: () => true },
    context: () => ({ chat: [] }),
    readVariables: () => ({ 'kami-vars': { schemaVersion: 3, modes: { characters: 'postproc', threads: 'postproc', world: 'postproc', scene: 'postproc', illustration: 'postproc' }, slices: { char_score: true, char_rpg: true, char_nsfw: false } } }),
    writeVariables: () => {},
    createLocalStore: null
  });
  await Promise.all([syncHub.syncModulesToSolve(), syncHub.syncModulesToSolve(), syncHub.syncModulesToSolve()]);
  eq(modState.illustration, true, 'syncModulesToSolve 唤醒新聊天休眠的 illustration');
  eq(modState.char_rpg, true, 'syncModulesToSolve 唤醒新聊天休眠的 char_rpg');
  eq(setCalls.length, 2, '并发 syncModulesToSolve 串行去重，无重复 setModule 调用');

  // 若 SOLVE 侧再次休眠，即使 mode 已是 postproc 仍会重新对账唤醒
  modState.illustration = false;
  syncHub.setModuleMode('illustration', 'postproc');
  await new Promise((r) => setTimeout(r, 35));
  eq(modState.illustration, true, '重复设置已生效 mode 仍会唤醒休眠的 SOLVE 模块');
  syncHub.shutdown();
}

for (const k of injectedKeys) {
  const d = prevDesc.get(k);
  if (d) Object.defineProperty(globalThis, k, d);
  else delete globalThis[k];
}
hub.shutdown();
void KAMI_VAR_MODULE_IDS;

console.log('vars-hub 全部通过（' + count + ' 项断言）');
