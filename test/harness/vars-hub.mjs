#!/usr/bin/env node
/**
 * 统一变量中枢离线单测（Clean-Slate Schema v4 · 定义 kami-state-v2 · 真实 SOLVE Kernel 全量一/二梯队能力验收）：
 * - entities（全局实体图 + @ID 寻址 + $createEntity/$deleteEntity）
 * - refs（scene.current.present -> character 删除级联清理 + 名字解析防悬空）
 * - round + stamps（meta.round 确定性轮次 + log 自动打轮次戳）
 * - modules（原生休眠隔离 dormant）
 * - numeric + lists + validateState（maxDelta 截断生成 L2 feedback / 清单预警 / 硬拒 progress > maxSteps）
 * - guides（条件指南动态触发）+ templates（$from 模板派生）
 * - facets（beforeProjection 离场折叠 / 未引用衣柜折叠；onStateCommitted 换装自动清微调）
 * - views + toToon + schemaText + parseOperations + macroPrefix='kami' + blockTags='kami_vars'
 * - _vars-hub.js（自动联动共享协议条目 & 伴生思考条 / 注入 TOON+Schema+Guide+Feedback）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import {
  KAMI_SOLVE_SCHEMA_VERSION,
  KAMI_SOLVE_DEF_ID,
  KAMI_SOLVE_BLOCK_TAGS,
  buildKamiSolveDefinition,
  createKamiSolveBridge,
  attachOutfitOverrideResets,
  normalizeSceneState,
  formatKamiSceneContext,
  formatKamiNarrativeContext,
  formatKamiThreadsContext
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

// 内联纯函数注入
const injectedKeys = [
  'normalizeSceneState', 'extractKamiVarsBlock', 'sanitizeMainKamiVarsOps'
];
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

/* ① 加载真实 SOLVE Kernel v1 */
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
eq(def.id, KAMI_SOLVE_DEF_ID, '定义 ID 为 kami-state-v2');
eq(def.initialData.meta.schemaVersion, KAMI_SOLVE_SCHEMA_VERSION, 'Schema 版本为 4');
eq(KAMI_SOLVE_BLOCK_TAGS.model, 'kami_vars', '统一块标签为 kami_vars');
eq(KAMI_SOLVE_BLOCK_TAGS.mutual, undefined, '省略 mutual 避免污染正文与 NO_SWIPE_STATE');

const compiled = await eng.compile(def);
ok(compiled && compiled.fingerprint && !compiled.facets, 'kami-state-v2 真实 compile() 成功（直走 compilePrepared 保留 maxDelta 与 label）');
ok(compiled.entities.length === 3 && compiled.refs.length === 1, '已注册 3 类实体集合与 1 条 refs');

const core = new eng.SolveCore(compiled);
let state = await core.initialize();
eq(state.engineState.activeModules, { characters: true, threads: true, scene: true, illustration: false }, '默认模块开关符合预期');

/* ② 条件指南：空角色库触发 init_characters */
const gInit = eng.guide(compiled, state, 'characters');
ok(gInit.includes('首次建档'), '空角色库时触发首次建档条件指南');

/* ③ $createEntity + $from 模板 + $push 自动轮次戳 + @ID 寻址 */
let res = await core.execute([
  { $createEntity: { 'characters.lin_yue': { name: '林月', narrative: { role: '侦探', tier: '核心', status: '在场', motivation: '追查失踪案', personality: '冷静毒舌' } } } },
  { $createEntity: { 'characters.guard_a': { $from: '@tpl_npc_minor', name: '门卫老张', narrative: { role: '门卫', status: '在场', appearanceText: '灰布制服', motivation: '守夜' } } } },
  { $createEntity: { 'characters.lu_shen': { name: '陆沉', narrative: { role: '线人', tier: '配角', status: '暂离', motivation: '躲避追查', background: '昔日档案员' } } } },
  { $createEntity: { 'threads.t_audit': { $from: '@tpl_thread_clock', title: '风纪部审查', actor: '风纪部', progress: 1, maxSteps: 4, stage: '核对钥匙', trigger: '封锁活动室', visibility: 'hidden' } } },
  { $set: { 'scene.current.place': '旧校舍', 'scene.current.weather': '小雨', 'scene.current.present': ['lin_yue', 'guard_a'] } },
  { $push: { '@lin_yue.narrative.log': '雨夜接下旧校舍委托' } },
  { $push: { '@t_audit.log': '风纪部拿到登记簿' } }
], state, { source: 'model', authorInputs: { solveRound: 3 } });
ok(!res.feedback.some((f) => f.level === 'L3'), '建档/模板/在场/日志批量执行无 L3 错误：' + JSON.stringify(res.feedback));
state = res.state;
eq(state.data.meta.round, 3, 'meta.round 确定性推进至 3');
eq(state.data.characters.lin_yue.narrative.log, [{ round: 3, text: '雨夜接下旧校舍委托' }], '角色日志自动打轮次戳 round=3');
eq(state.data.threads.t_audit.log, [{ round: 3, text: '风纪部拿到登记簿' }], '暗线日志自动打轮次戳 round=3');
eq(state.data.characters.guard_a.narrative.tier, '龙套', '$from: @tpl_npc_minor 正确继承模板字段');

/* ④ beforeProjection 离场折叠 + TOON 压缩输出 */
const projNarr = eng.project(compiled, state, { view: 'main_narrative' });
ok(projNarr.characters['@lin_yue']?.narrative?.personality === '冷静毒舌', '在场/核心角色全展开');
ok(projNarr.characters['@lu_shen']?.narrative?.status === '暂离' && !projNarr.characters['@lu_shen']?.narrative?.background, '离场非核心角色自动折叠，隐藏 background');
ok(!projNarr.characters['@lin_yue']?.visual, 'main_narrative 严格零 visual 泄漏');
const toon = eng.toToon(compiled, state, { view: 'main_narrative' });
ok(toon.includes('@lin_yue') && toon.includes('@t_audit') && toon.includes('旧校舍'), 'TOON 投影正常且含 @ID');

/* ⑤ numeric 护栏（maxDelta: 2 截断生成 L2 feedback）+ validateState（progress > maxSteps 拦截）+ 条件指南满格提醒 */
res = await core.execute({ $inc: { '@t_audit.progress': 5 } }, state, { source: 'model', authorInputs: { solveRound: 4 } });
eq(res.state.data.threads.t_audit.progress, 3, 'maxDelta=2 自动把 +5 截断为 +2（1 -> 3）');
ok(res.feedback.some((f) => f.level === 'L2' && f.code === 'DELTA_CLAMPED'), '截断产生 L2 DELTA_CLAMPED 反馈');
state = res.state;

const overMaxRes = await core.execute({ $set: { '@t_audit.progress': 5 } }, state, { source: 'model', authorInputs: { solveRound: 5 } });
ok(overMaxRes.feedback.some((f) => f.level === 'L3' && f.code === 'THREAD_PROGRESS_OVER_MAX'), 'validateState 拦截 progress > maxSteps');

res = await core.execute({ $inc: { '@t_audit.progress': 1 } }, state, { source: 'model', authorInputs: { solveRound: 5 } });
state = res.state;
eq(state.data.threads.t_audit.progress, 4, '暗线到达满格 4/4');
const gFull = eng.guide(compiled, state, 'threads');
ok(gFull.includes('暗线满格'), '满格后条件指南自动提示兑现');

/* ⑥ lists 预警与硬上限（warn=4, max=8） */
for (let i = 1; i <= 3; i++) {
  const r = await core.execute({ $createEntity: { ['threads.t_extra_' + i]: { $from: '@tpl_thread_clock', title: '支线' + i } } }, state, { source: 'model', authorInputs: { solveRound: 6 } });
  state = r.state;
}
const warns = eng.listWarnings(compiled, state, () => false);
ok(warns.some((w) => w.includes('世界暗线') && w.includes('4/8')), '达到 4 条暗线触发 listWarnings 清单整理提醒');

for (let i = 4; i <= 8; i++) {
  const r = await core.execute({ $createEntity: { ['threads.t_extra_' + i]: { $from: '@tpl_thread_clock', title: '支线' + i } } }, state, { source: 'model', authorInputs: { solveRound: 6 } });
  if (i <= 7) {
    ok(!r.feedback.some((f) => f.code === 'LIST_FULL'), '第 ' + (i + 1) + ' 条允许创建');
    state = r.state;
  } else {
    ok(r.feedback.some((f) => f.code === 'LIST_FULL'), '超过 8 条硬拒 LIST_FULL');
  }
}

/* ⑦ refs 级联删除：删除角色自动移出 scene.current.present */
res = await core.execute({ $deleteEntity: ['@guard_a'] }, state, { source: 'model', authorInputs: { solveRound: 7 } });
state = res.state;
ok(!state.data.characters.guard_a, '角色已通过 $deleteEntity 删除');
eq(state.data.scene.current.present, ['lin_yue'], 'scene.current.present 自动级联移除已删角色');

/* ⑧ modules 原生休眠隔离（dormant） */
const offRes = await core.setModule('threads', false, state);
state = offRes.state;
const dormantWrite = await core.execute({ $createEntity: { 'threads.t_blocked': { $from: '@tpl_thread_clock', title: '不应写入' } } }, state, { source: 'model', authorInputs: { solveRound: 8 } });
ok(dormantWrite.feedback.some((f) => f.code === 'MODULE_DORMANT'), '休眠模块拒绝写入');
const projDormant = eng.project(compiled, state, { view: 'main_narrative' });
ok(!projDormant.threads, '休眠模块在 main_narrative 投影中自动隐藏');
state = (await core.setModule('threads', true, state)).state;

/* ⑨ schemaText 按开启模块动态派生 + postproc_visual 含视觉域 */
const schemaNarrOnly = eng.schemaText(compiled, { ...state, engineState: { ...state.engineState, activeModules: { characters: true, threads: false, scene: false, illustration: false } } });
ok(schemaNarrOnly.includes('characters') && schemaNarrOnly.includes('key'.length ? '关键经历日志' : '') && !schemaNarrOnly.includes('世界暗线时钟'), 'schemaText 按活跃模块精准裁剪');
const schemaWithVis = eng.schemaText({ ...compiled, internal: ['meta', 'scene.floors', 'imagetags'] }, { ...state, engineState: { ...state.engineState, activeModules: { characters: true, threads: true, scene: true, illustration: true } } });
ok(schemaWithVis.includes('visual') && schemaWithVis.includes('outfits'), 'includeInternal 时 schemaText 生成完整视觉/衣柜字段树');

/* ⑩ illustration 模块启用 + 换装自动清微调（同批原子附加）+ 未引用衣柜折叠 */
state = (await core.setModule('illustration', true, state)).state;
res = await core.execute([
  { $createEntity: { 'outfits.o_coat': { $from: '@tpl_outfit_casual', name: '米色风衣', parts: { outer: ['beige trench coat'] } } } },
  { $createEntity: { 'outfits.o_dress': { $from: '@tpl_outfit_casual', name: '晚礼服', parts: { dress: ['black evening dress'] } } } },
  { $set: { '@lin_yue.visual.activeOutfitId': 'o_coat', '@lin_yue.visual.outfitOverride': { add: ['scarf'], remove: ['hat'] } } }
], state, { source: 'user' });
state = res.state;
const projVis = eng.project(compiled, state, { view: 'postproc_visual' });
ok(projVis.outfits['@o_coat']?.parts?.outer?.[0] === 'beige trench coat', '引用中的衣柜在 postproc_visual 全展开');
ok(projVis.outfits['@o_dress']?.name === '晚礼服' && !projVis.outfits['@o_dress']?.parts, '未引用衣柜在 postproc_visual 自动折叠');

const withReset = attachOutfitOverrideResets({ $set: { '@lin_yue.visual.activeOutfitId': 'builtin-outfit-nude' } }, state.data);
const changeRes = await core.execute(withReset, state, { source: 'user' });
eq(changeRes.state.data.characters.lin_yue.visual.outfitOverride, { add: [], remove: [] }, '换装未改 outfitOverride 时同批原子清空旧微调');

/* ⑩-b macroPrefix='kami' 真实注册全部 7 个宏并验证返回 */
const macros = new Map();
const unregisterMacros = eng.registerMacros(
  {
    registerMacro: (nm, opt) => { macros.set(nm, opt); return true; },
    unregisterMacro: (nm) => { macros.delete(nm); }
  },
  () => ({ definition: compiled, state: changeRes.state, feedback: [{ level: 'L2', code: 'DELTA_CLAMPED', message: 'test' }] }),
  () => false,
  { prefix: 'kami', blockTags: KAMI_SOLVE_BLOCK_TAGS }
);
eq([...macros.keys()].sort(), ['kami_SOP', 'kami_feedback', 'kami_guide', 'kami_json', 'kami_schema', 'kami_toon', 'kami_val'], 'registerMacros 注册全部 7 个 kami_* 宏');
ok(macros.get('kami_SOP').handler({ unnamedArgs: [] }).includes('<kami_vars>'), 'kami_SOP 使用自定义 <kami_vars> 标签');
ok(macros.get('kami_toon').handler({ unnamedArgs: ['main_narrative'] }).includes('@lin_yue'), 'kami_toon::main_narrative 返回 TOON 投影');
ok(macros.get('kami_schema').handler({ unnamedArgs: [] }).includes('characters'), 'kami_schema 返回字段树');
ok(macros.get('kami_val').handler({ unnamedArgs: ['@lin_yue.name'] }) === '林月', 'kami_val 支持 @ID 寻址读取');
ok(macros.get('kami_feedback').handler({ unnamedArgs: [] }).includes('DELTA_CLAMPED'), 'kami_feedback 返回上轮反馈');
unregisterMacros();
eq(macros.size, 0, 'unregisterMacros 零残留');

/* ⑪ parseOperations / hideBlocks / promptText 支持 kami_vars 自定义标签（不含 mutual） */
const rawReplyNoMutual = '正文开始\n<kami_vars>[{"$set":{"@lin_yue.narrative.status":"重伤"}}]</kami_vars>';
ok(!eng.hideBlocks(rawReplyNoMutual, KAMI_SOLVE_BLOCK_TAGS).includes('kami_vars'), 'hideBlocks 隐藏 <kami_vars>');
const pTextNoMutual = eng.promptText(rawReplyNoMutual, KAMI_SOLVE_BLOCK_TAGS);
ok(!pTextNoMutual.includes('<kami_vars>') && pTextNoMutual.includes('正文开始'), 'promptText 剥离模型块并保留正文');
const rawReplyWithMutual = '正文开始\n<kami_vars>[{"$set":{"@lin_yue.narrative.status":"重伤"}}]</kami_vars>\n<kami_vars_mutual>[{"authorInputs":{"narrate":"玩家打开了衣柜"}}]</kami_vars_mutual>';
const mutualTags = { model: 'kami_vars', mutual: 'kami_vars_mutual' };
ok(!eng.hideBlocks(rawReplyWithMutual, mutualTags).includes('kami_vars'), 'hideBlocks 兼容隐藏 <kami_vars_mutual>');
const pText = eng.promptText(rawReplyWithMutual, mutualTags);
ok(!pText.includes('<kami_vars>') && pText.includes('玩家打开了衣柜'), 'promptText 兼容转译玩家互操作块');
ok(Array.isArray(eng.parseOperations('[{"$set":{"@lin_yue.name":"林月",}}]')), 'parseOperations 内置 jsonrepair 容错尾逗号');

/* ⑫ sanitizeMainKamiVarsOps 白名单保护视觉资产 + 禁止写 internal */
const sanRes = postprocPure.sanitizeMainKamiVarsOps([
  { $set: { '@lin_yue.visual.activeOutfitId': 'hacked', '@lin_yue.narrative.status': '活跃', 'meta.round': 999 } },
  { $deleteEntity: ['@lin_yue'] }
], {
  existingCharacters: { lin_yue: { name: '林月', visual: { traits: { hair: ['silver'] } } } },
  existingThreads: { t_audit: { title: '审查' } },
  allowCharacters: true,
  allowThreads: true,
  parseOperations: eng.parseOperations
});
ok(sanRes.ok && sanRes.warnings.length >= 3, '主模型越界写入/删除产生拦截警告');
eq(sanRes.ops[0], { $set: { '@lin_yue.narrative.status': '活跃' } }, '保留合法叙事修改，剥离 visual 与 meta.round');
eq(sanRes.ops[1], { $unset: ['characters.lin_yue.narrative'] }, '有视觉资产的角色删除降级为仅删 narrative，保护视觉库');

/* ⑬ _vars-hub.js 联动测试：共享算子协议 + 伴生思考条 + TOON/Schema/Guide/Feedback 注入 */
const presetState = {
  [KAMI_SOLVE_PROTOCOL_PROMPT_ID]: true,
  [KAMI_VAR_MODULES.characters.primaryPromptId]: true,
  [KAMI_VAR_MODULES.characters.companionPromptIds[0]]: true,
  [KAMI_VAR_MODULES.threads.primaryPromptId]: true,
  [KAMI_VAR_MODULES.threads.companionPromptIds[0]]: true,
  [KAMI_VAR_MODULES.scene.primaryPromptId]: true,
  [KAMI_VAR_MODULES.illustration.primaryPromptId]: false
};
const solveCalls = [];
const mockSolve = {
  ready: () => true,
  status: () => ({ phase: 'ready', ready: true, schemaVersion: 4, defId: 'kami-state-v2', round: 5 }),
  getModules: () => KAMI_VAR_MODULE_IDS.map((n) => ({ name: n, enabled: n !== 'illustration' })),
  setModule: async (n, on) => { solveCalls.push([n, on]); },
  projectToon: () => 'characters:\n  "@lin_yue":\n    name: 林月',
  getSchemaText: ({ onlyModules }) => '## schema(' + onlyModules.join(',') + ')',
  getGuide: ({ onlyModules }) => '【提醒】' + onlyModules.join(','),
  getLastFeedback: () => [{ level: 'L2', code: 'DELTA_CLAMPED', message: '单次变化上限 ±2', path: '/threads/t_audit/progress' }],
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

// 初始默认 modes 应含 threads='inline'
eq(hub.getModes(), { characters: 'inline', threads: 'inline', scene: 'inline', illustration: 'off' }, '默认三态配置对齐 preset.base.json');

const inj1 = hub.getPromptInjections();
ok(inj1.stateBlock.includes('<kami_state format="toon">') && inj1.schemaBlock.includes('characters,threads') && inj1.guideBlock.includes('characters,threads') && inj1.feedbackBlock.includes('DELTA_CLAMPED'), 'getPromptInjections 聚合 TOON/Schema/Guide/Feedback');

// 切换 characters -> postproc：伴生思考条关，共享协议仍开（因为 threads 还是 inline）
hub.setModuleMode('characters', 'postproc');
eq(presetState[KAMI_VAR_MODULES.characters.primaryPromptId], false, 'characters=postproc 关直出主条');
eq(presetState[KAMI_VAR_MODULES.characters.companionPromptIds[0]], false, 'characters=postproc 自动关伴生思考条');
eq(presetState[KAMI_SOLVE_PROTOCOL_PROMPT_ID], true, '仍有 threads=inline 时共享协议保持开启');

// 再切换 threads -> postproc：共享协议自动关闭实现零 token 浪费！
hub.setModuleMode('threads', 'postproc');
eq(presetState[KAMI_VAR_MODULES.threads.companionPromptIds[0]], false, 'threads=postproc 自动关伴生思考条');
eq(presetState[KAMI_SOLVE_PROTOCOL_PROMPT_ID], false, '无 SOLVE 算子直出项时共享协议自动关闭');
const inj2 = hub.getPromptInjections();
eq([inj2.schemaBlock, inj2.guideBlock, inj2.feedbackBlock], ['', '', ''], '无直出算子模块时不注入 schema/guide/feedback');

// 切回 characters -> inline：共享协议与伴生思考条自动恢复
hub.setModuleMode('characters', 'inline');
eq(presetState[KAMI_SOLVE_PROTOCOL_PROMPT_ID], true, '恢复 inline 时共享协议自动开启');
eq(presetState[KAMI_VAR_MODULES.characters.companionPromptIds[0]], true, '恢复 inline 时伴生思考条自动开启');

// scene -> postproc 仍纳入 getPostProcEnabledModules，sceneApi.mode() 返回 'postproc'
hub.setModuleMode('scene', 'postproc');
ok(hub.getPostProcEnabledModules().includes('scene') && hub.sceneApi().mode() === 'postproc' && hub.sceneApi().enabled(), 'scene=postproc 进入统一二次处理并保持开启');

// scene -> off 触发 SOLVE 原生 setModule('scene', false)
hub.setModuleMode('scene', 'off');
await new Promise((r) => setTimeout(r, 0));
ok(solveCalls.some(([n, on]) => n === 'scene' && on === false), '模块切 off 同步调用 SOLVE setModule(false)');

// extractSceneStateBlock 支持可选第 13 键「在场」
const scExtracted = extractSceneStateBlock('<introduction><scene_state>{"历法":"公历","地点":"天台","天气":"晴","在场":["lin_yue","@lu_shen"]}</scene_state></introduction>');
eq(scExtracted.present, ['lin_yue', 'lu_shen'], 'extractSceneStateBlock 解析「在场」数组并去 @');

// 跨 iframe Realm 回归测试：视图对象必须用 host.JSON.parse 分配，避免 @toon-format/toon isPlainObject 误判为 null
{
  const foreignDef = vm.runInNewContext(`
    ${fs.readFileSync(new URL('../../src/scripts/_solve-kami.js', import.meta.url), 'utf8').replace(/^export /gm, '')}
    buildKamiSolveDefinition(__z, __eng, __host);
  `, { __z: eng.z, __eng: eng, __host: globalThis, URL, Blob, TextDecoder, AbortController, setTimeout, clearTimeout, console });
  const foreignCompiled = await eng.compile(foreignDef);
  const sampleSt = {
    data: {
      meta: { schemaVersion: 4, round: 1 },
      characters: {
        lin_yue: {
          name: '林月', aliases: [], folder: '',
          narrative: { role: '主角', tier: '核心', status: '在场', log: [{ round: 1, text: '踏入雨巷' }] },
          visual: { kind: 'oc', traits: { hairColor: ['silver hair'] }, activeOutfitId: 'o_rain', outfitOverride: { add: [], remove: [] }, defaultUc: [] }
        }
      },
      threads: {
        t_rain: { title: '雨夜伏笔', actor: '神秘人', status: 'active', progress: 1, maxSteps: 4, stage: '起步', trigger: '', visibility: 'hidden', log: [] }
      },
      outfits: { o_rain: { id: 'o_rain', name: '雨衣', folder: '', parts: { outer: ['raincoat'] }, uc: [] } },
      scene: { current: { calendar: '公历', year: '2026', month: '', day: '', weekday: '', festival: '', hour: '', minute: '', region: '', place: '雨巷', weather: '小雨', temperature: '16', present: ['lin_yue'] }, floors: {} },
      folders: { characters: [], outfits: [] },
      imagetags: {}
    },
    engineState: { activeModules: { characters: true, threads: true, scene: true, illustration: true }, prefabLifecycle: {} }
  };
  for (const vName of ['main_narrative', 'postproc_all', 'postproc_visual']) {
    const tOut = eng.toToon(foreignCompiled, sampleSt, { view: vName });
    ok(tOut && tOut !== 'null' && tOut.includes('lin_yue'), '跨 realm toToon(' + vName + ') 输出正常且不为 null');
  }
  const emptySt = {
    data: foreignCompiled.initialData,
    engineState: { activeModules: { characters: true, threads: true, scene: true, illustration: true }, prefabLifecycle: {} }
  };
  eq(eng.toToon(foreignCompiled, emptySt, { view: 'postproc_all' }), '', 'postproc_all 空聊天不输出 12 个空场景字段');
}

// status().schemaVersion 始终报告当前运行时 Schema v4，同时保留 archiveSchemaVersion
{
  const fakeCtrl = {
    getStatus: () => ({ ready: true, reason: '' }),
    getState: () => ({ data: { meta: { schemaVersion: 2, round: 3 }, characters: {}, threads: {}, outfits: {}, scene: { current: { present: [] }, floors: {} }, folders: { characters: [], outfits: [] }, imagetags: {} }, engineState: { activeModules: {} } }),
    subscribe: () => () => {}
  };
  const fakeSess = {
    register: async () => {},
    settled: async () => {},
    subscribe: () => () => {},
    getStatus: () => ({ chatId: 'legacy-chat', phase: 'ready', reason: '' })
  };
  const fakeHost = {
    __SOLVE_KERNEL__: {
      abiVersion: 1,
      version: '0.9.0-test',
      isNative: true,
      engine: eng,
      openNamespace: () => ({ controller: fakeCtrl, sessions: fakeSess, dispose: async () => {} })
    }
  };
  const br = createKamiSolveBridge({ host: fakeHost });
  await br.connect();
  const s = br.status();
  eq(s.schemaVersion, 4, 'status().schemaVersion 报告活跃运行时 Schema v4');
  eq(s.archiveSchemaVersion, 2, 'status().archiveSchemaVersion 保留旧档案 meta.schemaVersion');
  await br.dispose();
}

// 清理全局注入
for (const k of injectedKeys) {
  const d = prevDesc.get(k);
  if (d) Object.defineProperty(globalThis, k, d);
  else delete globalThis[k];
}
hub.shutdown();

console.log('vars-hub 全部通过（' + count + ' 项断言）');
