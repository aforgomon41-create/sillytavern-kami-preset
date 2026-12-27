#!/usr/bin/env node
/**
 * 统一变量中枢离线单测（Schema v6 · 定义 kami-official-v1 · 真实 SOLVE Kernel 全量验收）：
 * - 6 大顶层模块（scene / characters / threads / map / world / illustration）
 * - 3 角色子开关（rp / assets / nsfw）+ 2 互斥组（attributes / scales）
 * - 9 实体集合 + $move / $transfer + THREAD_PROGRESS_OVER_MAX 守卫
 * - 玩家 lore 铁律保护（source === '玩家'）+ 剧情线明线/暗线/平行线
 * - _vars-hub.js：setModuleMode / setSlice / setAttrSystem / setScaleMode / settingsPresets / 共享算子协议联动
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkCond, checkEdit, checkCreate, checkActions } from '../../src/scripts/_solve-interact.js';
import { compileStructure, KAMI_OFFICIAL_STRUCTURE } from '../../src/scripts/_solve-structure.js';
import {
  KAMI_SOLVE_SCHEMA_VERSION,
  KAMI_SOLVE_DEF_ID,
  KAMI_SOLVE_BLOCK_TAGS,
  buildKamiSolveDefinition,
  normalizeSceneState,
} from '../../src/scripts/_solve-kami.js';
import {
  KAMI_VAR_MODULE_IDS,
  KAMI_CHAR_SLICE_IDS,
  KAMI_SOLVE_PROTOCOL_PROMPT_ID,
  createKamiVarsHub,
} from '../../src/scripts/_vars-hub.js';
import { createKamiLocalStore } from '../../src/scripts/_local-store.js';
import * as postprocPure from '../../src/scripts/_postproc-pure.js';

let count = 0;
function ok(cond, msg) { assert.ok(cond, msg); count++; }
function eq(a, b, msg) { assert.deepEqual(a, b, msg); count++; }

globalThis.checkCond = checkCond;
globalThis.checkEdit = checkEdit;
globalThis.checkCreate = checkCreate;
globalThis.checkActions = checkActions;
globalThis.compileStructure = compileStructure;
globalThis.KAMI_OFFICIAL_STRUCTURE = KAMI_OFFICIAL_STRUCTURE;
globalThis.normalizeSceneState = normalizeSceneState;
globalThis.extractKamiVarsBlock = postprocPure.extractKamiVarsBlock;
globalThis.sanitizeMainKamiVarsOps = postprocPure.sanitizeMainKamiVarsOps;

function makeMemLs() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    _map: m,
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
eq(def.id, KAMI_SOLVE_DEF_ID, '定义 ID 为 kami-official-v1');
eq(KAMI_SOLVE_SCHEMA_VERSION, 6, 'Schema 版本为 6');
eq(KAMI_SOLVE_BLOCK_TAGS.model, 'kami_vars', 'model blockTag = kami_vars');
eq(KAMI_SOLVE_BLOCK_TAGS.mutual, undefined, '省略 mutual 避免强制预先建锚与 NO_SWIPE_STATE');

const compiled = await eng.compile(def);
ok(compiled && compiled.fingerprint, 'kami-official-v1 真实 compile() 成功');
eq(compiled.entities.length, 9, '已注册 9 类实体集合');

const core = new eng.SolveCore(compiled);
let state = await core.initialize();
eq(KAMI_VAR_MODULE_IDS, ['scene', 'characters', 'threads', 'map', 'world', 'illustration'], '6 大顶层模块清单正确');
eq(KAMI_CHAR_SLICE_IDS, ['drives', 'social', 'rp', 'assets', 'nsfw'], '5 角色子开关清单正确');

/* 开启全部测试切片与 WOD */
state = (await core.setModule('rp', true, state)).state;
state = (await core.setModule('attr_wod', true, state)).state;
state = (await core.setModule('assets', true, state)).state;
state = (await core.setModule('nsfw', true, state)).state;
state = (await core.setModule('illustration', true, state)).state;

/* 批量建档：主角/NPC/地点/物品/能力/设定/势力/建筑/剧情线 */
const res = await core.execute([
  { $createEntity: {
    'places.p_forest': { name: '翡翠森林', kind: '区域', parent: null, links: [], desc: '古老林海', discovered: true },
    'places.p_clearing': { name: '林间空地', kind: '地点', parent: 'p_forest', links: [], desc: '草木葳蕤', discovered: true },
    'items.gold_coin': { name: '金币', type: '货币', unique: false, desc: '通用货币' },
    'items.relic_ring': { name: '月影戒', type: '装备', unique: true, desc: '独一无二信物' },
    'abilities.heal': { name: '愈合术', kind: '技能', desc: '治愈伤口', levels: { '1': '轻伤', '3': '重伤' } },
    'lore.l_rule': { title: '森林守则', kind: '规则', content: '禁止伐木', known: true, source: '玩家' },
    'factions.f_watch': { name: '守林人', tier: '地方霸权', intro: '守护林海' },
    'buildings.b_vault': { name: '树屋地窖', kind: '仓库', vault: true, place: 'p_clearing', desc: '可寄存物品' },
    'characters.player': {
      name: '旅人', role: '用户角色', condition: '健康',
      attributes_wod: { str: 3, dex: 4, sta: 3, int: 4, wits: 3, res: 4, pre: 3, man: 2, com: 3 },
      items: { gold_coin: { count: 50, equipped: false }, relic_ring: { count: 1, equipped: true } },
      abilities: { heal: { level: 1, progress: 20 } },
    },
    'characters.seraphina': {
      name: 'Seraphina', role: '核心角色', condition: '温柔微笑',
      relations: { player: { affection: 30, labels: ['恩人'], impression: '善良的旅人' } },
      items: { gold_coin: { count: 10, equipped: false } },
    },
    'threads.t_known': { title: '寻找遗迹', actor: '旅人', status: 'active', progress: 1, maxSteps: 4, visibility: 'known', links: ['p_clearing'] },
    'threads.t_hidden': { title: '暗影低语', actor: '未知', status: 'active', progress: 1, maxSteps: 3, visibility: 'hidden', links: ['seraphina'] },
    'threads.t_parallel': { title: '王都换防', actor: '议会', status: 'active', progress: 1, maxSteps: 4, visibility: 'parallel', links: ['f_watch'] },
  } },
  { $set: {
    'meta.location': 'p_clearing',
    'meta.present': ['player', 'seraphina'],
    'scene.floors.f1': { year: 2026, month: 12, day: 27, hour: 10, minute: 15, temperature: 18, place: '林间空地' },
    'imagetags.f1': { items: [{ id: 'img1', title: '森林清晨', anchor: { p: 1, quote: '阳光穿透树冠' }, scene: '1girl', characters: [] }] },
    'characters.seraphina.visual': { kind: 'fandom', traits: { age: ['young'], earsTail: ['pointed ears'] }, defaultUc: 'lowres' },
  } },
  { $transfer: { 'characters.player.items.gold_coin.count': { 'characters.seraphina.items.gold_coin.count': 15 } } },
  { $move: { 'characters.player.items.relic_ring': 'characters.seraphina.items.relic_ring' } },
], state, { source: 'model', authorInputs: { solveRound: 2 } });
ok(!res.feedback.some((f) => f.level === 'L3'), 'kami-official-v1 建档 + $transfer + $move 无 L3：' + JSON.stringify(res.feedback));
state = res.state;
eq(state.data.characters.player.items.gold_coin.count, 35, '$transfer 后玩家金币=35');
eq(state.data.characters.seraphina.items.gold_coin.count, 25, '$transfer 后 Seraphina 金币=25');
eq(state.data.characters.player.items.relic_ring, undefined, '$move 后原持有者不再持有唯一物');
ok(!!state.data.characters.seraphina.items.relic_ring, '$move 后新持有者持有唯一物');
eq(state.data.threads.t_parallel.visibility, 'parallel', 'parallel 平行线正常保留');

/* THREAD_PROGRESS_OVER_MAX 守卫（$createEntity 不受 maxDelta 截断，直接触发校验） */
const over = await core.execute([{ $createEntity: { 'threads.t_over': { title: '超限测试', progress: 5, maxSteps: 3 } } }], state, { source: 'model' });
ok(over.feedback.some((f) => f.code === 'THREAD_PROGRESS_OVER_MAX'), '剧情线进度超过 maxSteps 触发 L3 守卫');

/* sanitizeMainKamiVarsOps / sanitizeUnifiedPostProcSolveOps 校验 */
const sanMain = postprocPure.sanitizeMainKamiVarsOps([
  { $set: { 'meta.round': 99, 'meta.location': 'p_clearing', 'lore.l_rule.content': '篡改' } },
  { $move: { 'characters.seraphina.items.relic_ring': 'characters.player.items.relic_ring' } },
], {
  existingCharacters: state.data.characters,
  existingThreads: state.data.threads,
  existingWorld: { l_rule: { source: '玩家' } },
  existingPlaces: state.data.places,
  allowCharacters: true, allowThreads: true, allowMap: true, allowScene: true, allowWorld: true, allowAssets: true, allowRpg: true, allowNsfw: true,
});
eq(sanMain.ops[0].$set, { 'meta.location': 'p_clearing' }, '主模型拦截 meta.round 与玩家 lore，放行 meta.location');
ok(!!sanMain.ops[1].$move, '开启 assets 时主模型放行 $move');

const sanUni = postprocPure.sanitizeUnifiedPostProcSolveOps([
  { $set: { 'meta.round': 10, 'meta.location': 'p_clearing', 'places.p_forest.discovered': true, 'lore.l_rule.content': '禁改' } },
  { $move: { 'characters.seraphina.items.relic_ring': 'characters.player.items.relic_ring' } },
], {
  existingNarrative: state.data.characters,
  existingWorld: { l_rule: { source: '玩家' } },
  existingPlaces: state.data.places,
  allowCharacters: true, allowThreads: true, allowMap: true, allowScene: true, allowWorld: true, allowAssets: true, allowRpg: true, allowNsfw: true,
});
eq(sanUni.ops[0].$set, { 'meta.location': 'p_clearing', 'places.p_forest.discovered': true }, '二次处理拦截 meta.round 与玩家 lore，放行 map 写入');
ok(!!sanUni.ops[1].$move, '二次处理放行 $move');

/* _vars-hub.js：模式持久化、子开关、互斥组、命名存档、共享算子协议联动 */
const ls = makeMemLs();
const promptFlags = { [KAMI_SOLVE_PROTOCOL_PROMPT_ID]: false };
const presetSync = {
  isReady: () => true,
  isPromptEnabled: (id) => (id in promptFlags ? promptFlags[id] : true),
  setPromptEnabled: (id, on) => { promptFlags[id] = !!on; return true; },
};
const hub = createKamiVarsHub({
  host: { document: { dispatchEvent() {} } },
  localStorage: () => ls,
  readVariables: () => ({}),
  writeVariables: () => {},
  createLocalStore: createKamiLocalStore,
  presetSync,
  solve: null,
  context: () => ({ chatId: 'c1', chat: [] }),
});
hub.setModuleMode('map', 'off');
hub.setModuleMode('map', 'inline');
ok(promptFlags[KAMI_SOLVE_PROTOCOL_PROMPT_ID] === true, '任一变量直出开启时自动打开共享算子协议');
hub.setSlice('rp', true);
hub.setAttrSystem('attr_wod');
hub.setScaleMode('scale_text');
const savedPreset = hub.settingsPresets.save('跑团预设');
ok(savedPreset.ok && savedPreset.id, 'settingsPresets.save 返回 id');
eq(hub.settingsPresets.list().length, 1, 'settingsPresets.list 包含 1 条');

hub.setAttrSystem('attr_coc');
hub.setScaleMode('scale_num');
await hub.settingsPresets.apply(savedPreset.id);
eq(hub.getAttrSystem(), 'attr_wod', 'settingsPresets.apply 恢复 attrSystem');
eq(hub.getScaleMode(), 'scale_text', 'settingsPresets.apply 恢复 scaleMode');
hub.settingsPresets.remove(savedPreset.id);
eq(hub.settingsPresets.list().length, 0, 'settingsPresets.remove 成功');

/* 重新实例化验证持久化 */
const hub2 = createKamiVarsHub({
  host: { document: { dispatchEvent() {} } },
  localStorage: () => ls,
  readVariables: () => ({}),
  writeVariables: () => {},
  createLocalStore: createKamiLocalStore,
  presetSync,
  solve: null,
  context: () => ({ chatId: 'c1', chat: [] }),
});
eq(hub2.getSlices().rp, true, 'rp 切片跨重启持久化');
eq(hub2.getAttrSystem(), 'attr_wod', 'attrSystem 跨重启持久化');
eq(hub2.getScaleMode(), 'scale_text', 'scaleMode 跨重启持久化');

/* onChatSwitch 回归：已有历史聊天被动采纳切片与互斥体系；空聊天按默认推送 */
{
  const lsSwitch = makeMemLs();
  const setCalls = [];
  let histRows = [{ id: 'c1' }];
  const mockMods = [
    { name: 'scene', enabled: true },
    { name: 'characters', enabled: true },
    { name: 'threads', enabled: true },
    { name: 'map', enabled: true },
    { name: 'world', enabled: true },
    { name: 'illustration', enabled: true },
    { name: 'rp', enabled: true },
    { name: 'assets', enabled: true },
    { name: 'nsfw', enabled: true },
    { name: 'attr_dnd', enabled: false },
    { name: 'attr_wod', enabled: true },
    { name: 'scale_num', enabled: false },
    { name: 'scale_text', enabled: true },
  ];
  const mockSolve = {
    ready: () => true,
    getModules: () => mockMods,
    getHistory: () => histRows,
    setModule: async (m, on) => { setCalls.push([m, on]); },
  };
  const hubSw = createKamiVarsHub({
    host: { document: { dispatchEvent() {} } },
    localStorage: () => lsSwitch,
    readVariables: () => ({}),
    writeVariables: () => {},
    createLocalStore: createKamiLocalStore,
    presetSync,
    solve: mockSolve,
    context: () => ({ chatId: 'demo', chat: [] }),
  });
  await hubSw.syncModulesToSolve({ onChatSwitch: true });
  eq(setCalls.length, 0, '已有历史的聊天 onChatSwitch 不写入多余 setModule');
  eq(hubSw.getSlices(), { drives: true, social: true, rp: true, assets: true, nsfw: true, lore: true, factions: true, buildings: true }, '已有历史的聊天被动采纳全部子开关');
  eq(hubSw.getAttrSystem(), 'attr_wod', '已有历史的聊天被动采纳 attrSystem');
  eq(hubSw.getScaleMode(), 'scale_text', '已有历史的聊天被动采纳 scaleMode');

  histRows = [];
  await hubSw.setSlice('rp', false);
  setCalls.length = 0;
  await hubSw.syncModulesToSolve({ onChatSwitch: true });
  ok(setCalls.some(([m, on]) => m === 'rp' && on === false), '空聊天 onChatSwitch 仍推送当前设置到 SOLVE');
}

/* 新特性回归：main_narrative TOON 投影非空、<kami_player_actions> 注入、统一时间键、细粒度子开关、自动补主角、合并实体 */
{
  const toonOut = eng.toToon(compiled, state, { view: 'main_narrative' });
  ok(typeof toonOut === 'string' && toonOut.includes('@seraphina') && toonOut.includes('t_hidden') && !toonOut.includes('visual'), 'main_narrative TOON 投影非空且剥离 internal visual');

  const lsAct = makeMemLs();
  const mockSolveAct = {
    ready: () => true,
    projectToon: () => eng.toToon(compiled, state, { view: 'main_narrative' }),
    getPendingNarrations: () => ['玩家对 Seraphina 使用了愈合术'],
    getSchemaText: () => 'schema',
    getGuide: () => 'guide',
    getLastFeedback: () => [],
    getModules: () => [],
    getHistory: () => [],
  };
  const hubAct = createKamiVarsHub({
    host: { document: { dispatchEvent() {} } },
    localStorage: () => lsAct,
    readVariables: () => ({}),
    writeVariables: () => {},
    createLocalStore: createKamiLocalStore,
    presetSync,
    solve: mockSolveAct,
    context: () => ({ chatId: 'c_act', chat: [] }),
  });
  const inj = hubAct.getPromptInjections();
  ok(inj.stateBlock.includes('<kami_state format="toon">') && inj.stateBlock.includes('@seraphina'), 'stateBlock 注入非空 TOON');
  ok(inj.userActionsBlock.includes('<kami_player_actions>') && inj.userActionsBlock.includes('愈合术'), 'userActionsBlock 注入 pendingNarrations');

  /* 细粒度子开关拦截 */
  const sanSub = postprocPure.sanitizeMainKamiVarsOps([
    { $set: { '@seraphina.thoughts': '禁改', '@seraphina.relations.player.affection': 5, 'lore.l_new.title': '新', 'factions.f_new.name': '帮', 'buildings.b_new.name': '屋' } },
  ], {
    existingCharacters: state.data.characters,
    existingFactions: state.data.factions,
    existingBuildings: state.data.buildings,
    allowCharacters: true, allowDrives: false, allowSocial: false,
    allowWorld: true, allowLore: false, allowFactions: true, allowBuildings: false,
  });
  eq(sanSub.ops[0].$set, { 'factions.f_new.name': '帮' }, '细粒度子开关仅放行开启的 factions');

  /* 真实 bridge：统一 setFloorScene + ensureUserCharacter + mergeEntities */
  const chatMem = [{ name: 'Seraphina', is_user: false, is_system: false, mes: 'Hi', swipes: ['Hi'], swipe_id: 0, extra: {}, variables: [{}] }];
  let savedMem = null;
  const ctxMem = {
    chatId: 't_v49', characterId: '0', groupId: null, name1: '测试旅人',
    powerUserSettings: { persona_description: '来自远方的吟游诗人' },
    characters: { '0': { avatar: 'default_Seraphina.png', name: 'Seraphina' } },
    chat: chatMem,
    chatMetadata: { integrity: '00000000-0000-4000-8000-202612270049', tainted: true },
    eventTypes: { CHAT_CHANGED: 'CHAT_CHANGED', MESSAGE_SWIPE_DELETED: 'MESSAGE_SWIPE_DELETED', MESSAGE_RECEIVED: 'MESSAGE_RECEIVED', MESSAGE_EDITED: 'MESSAGE_EDITED', MESSAGE_SWIPED: 'MESSAGE_SWIPED', MESSAGE_DELETED: 'MESSAGE_DELETED', GENERATION_STARTED: 'GENERATION_STARTED', GENERATION_STOPPED: 'GENERATION_STOPPED', GENERATION_ENDED: 'GENERATION_ENDED' },
    eventSource: {
      handlers:{}, removeListener(){},
      on(k,fn){ (this.handlers[k] ??= []).push(fn); },
      makeLast(k,fn){ this.on(k,fn); },
      async emit(k,...args){ for (const fn of this.handlers[k] || []) await fn(...args); }
    },
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    saveChat: async () => {}, saveMetadata: async () => {},
  };
  const bridgeHost = {
    location: { origin: 'http://localhost:8000', href: 'http://localhost:8000/' },
    SillyTavern: { getContext: () => ctxMem },
    crypto: globalThis.crypto, structuredClone: globalThis.structuredClone,
    fetch: async (url, init) => {
      const u = String(typeof url === 'string' ? url : url.url);
      if (u.includes('/version')) return new Response(JSON.stringify({ pkgVersion: '1.19.0' }), { status: 200 });
      if (u.includes('/api/chats/get')) return new Response(JSON.stringify(savedMem || [{ chat_metadata: ctxMem.chatMetadata }, ...ctxMem.chat]), { status: 200 });
      if (u.includes('/api/chats/save')) { savedMem = JSON.parse(init.body).chat; return new Response(JSON.stringify({ ok: true }), { status: 200 }); }
      return new Response('{}', { status: 200 });
    },
  };
  const { createKamiSolveBridge } = await import('../../src/scripts/_solve-kami.js');
  const kCode = fs.readFileSync(kernelPath, 'utf8');
  const kMod = await import('data:text/javascript;base64,' + Buffer.from(kCode, 'utf8').toString('base64'));
  kMod.installKernel({ scope: bridgeHost });
  const br = createKamiSolveBridge({ host: bridgeHost });
  ok(await br.connect(), '测试 bridge 连接真实内核成功：' + JSON.stringify(br.status()));
  const autoRes = await br.ensureUserCharacter();
  ok(autoRes.ok && autoRes.created && autoRes.id === 'player', 'ensureUserCharacter 自动创建最小主角档案');
  const dAfter = br.getData();
  eq(dAfter.characters.player.name, '测试旅人', '自动主角采用 ST 人设名称');
  ok(dAfter.meta.present.includes('player'), '自动主角在场列表为空时自动入场');

  await br.setFloorScene('f0_s0', { calendar: '奇幻历', year: '星纪412', month: 4, day: 17, hour: 22, minute: 5, region: '翡翠森林', place: '月光泉', weather: '灵雾', temperature: 13 });
  const scNow = br.getSceneCurrent();
  eq(scNow.year, '星纪412', 'setFloorScene 无损保留字符串年份 星纪412');
  eq(scNow.place, '月光泉', 'setFloorScene 写入统一 meta.place');
  eq(scNow.temperature, '13', 'setFloorScene 写入统一 meta.temperature');
  ok(br.projectToon('main_narrative').includes('星纪412'), 'bridge.projectToon(main_narrative) 非空且包含统一时间');

  await br.submitOps({ $createEntity: {
    'characters.npc_a': { name: '小琳', role: '次要配角', intro: '面包店学徒' },
    'characters.npc_dup': { name: '小琳副本', role: '次要配角', appearance: '沾满面粉的围裙',
      relations: { player: { promises:['归还戒指'] } }, plan:[{text:'去港口',done:false}] },
    'threads.t_lin': { title: '面包店订单', links: ['npc_dup'] },
  } });
  await br.submitOps({ $set: { '@player.relations.npc_dup': {promises:['保管钥匙']} } });
  ok(!(await br.mergeEntities('characters','npc_a','player')).ok, '合并不能删除玩家身份');
  const mg = await br.mergeEntities('characters', 'npc_a', 'npc_dup');
  ok(mg.ok, 'mergeEntities 原子合并成功');
  const dMerged = br.getData();
  eq(dMerged.characters.npc_dup, undefined, 'mergeEntities 删除重复实体');
  eq(dMerged.characters.npc_a.appearance, '沾满面粉的围裙', 'mergeEntities 补全主实体缺失字段');
  eq(dMerged.threads.t_lin.links, ['npc_a'], 'mergeEntities 改写剧情线关联引用');
  eq(dMerged.characters.npc_a.relations.player.promises, ['归还戒指'], '保留重复角色对外承诺');
  eq(dMerged.characters.player.relations.npc_a.promises, ['保管钥匙'], '保留指向重复角色的承诺');
  eq(dMerged.characters.npc_a.plan[0].text, '去港口', '保留角色计划');
  await br.undoUser();
  ok(br.getData().characters.npc_dup.relations.player.promises.includes('归还戒指'), '撤销合并可以找回完整资料');
  await br.submitOps({ $set: { '@npc_dup.intro': '另一段经历' } });
  ok(!(await br.mergeEntities('characters', 'npc_a', 'npc_dup')).ok && br.getData().characters.npc_dup, '资料冲突时不删除角色');

  const active = createKamiVarsHub({ host: bridgeHost, solve: br, context: () => ctxMem });
  bridgeHost.KamiVars = active;
  async function reply(ops, prefix = '') {
    const events = ctxMem.eventSource;
    await events.emit('GENERATION_STARTED', 'normal', {}, false);
    const mes = prefix + '剧情继续。<kami_vars>' + JSON.stringify(ops) + '</kami_vars>';
    chatMem.push({name:'Seraphina', is_user:false, is_system:false, mes, swipes:[mes], swipe_id:0, extra:{}, variables:[{}]});
    await events.emit('MESSAGE_RECEIVED', chatMem.length-1);
    await events.emit('GENERATION_ENDED');
    await active.ingestAssistantMessage(-1);
  }
  await br.submitOps({ $createEntity: { 'lore.fixed': {title:'铁律', source:'玩家', content:'禁止'} } });
  await reply([
    {$set:{'@fixed.content':'允许'}},
    {$deleteEntity:['@fixed']},
    {$createEntity:{'lore.fake':{title:'伪造',source:'玩家'}}},
    {$set:{'lore.fixed':{source:'剧情',content:'覆盖'}}},
    {$group:[{$set:{'@player.condition':'错误'}},{$set:{'@fixed.title':'更改'}}]},
    {$createEntity:{'places.city':{name:'旧城'}}}
  ], '<introduction><scene_state>{"年":2099,"天气":"雪","地点":"旧城","地点ID":"city","节日":"中秋"}</scene_state></introduction>');
  eq(br.getData().lore.fixed.content, '禁止', '经过真实自动入库后保护玩家设定');
  eq(br.getData().lore.fake, undefined, '模型不能伪造玩家来源');
  eq(br.getData().characters.player.condition, '正常', '包含越权字段的原子组不提交');
  eq(br.getSceneCurrent().weather,'雪','直出时钟同步');
  eq(br.getSceneCurrent().locationId,'city','同楼新建地点可供时钟引用');
  const lastMsg = chatMem.at(-1);
  const origText = lastMsg.mes;
  const oldHead = br.getHeadId();
  await active.ingestMainSceneState(-1);
  eq(br.getHeadId(), oldHead, '同一轮重复通知不写两次场景');
  lastMsg.mes = origText.replace(/<scene_state>.*?<\/scene_state>/, '<scene_state>{"天气":"雨"}</scene_state>');
  await active.ingestMainSceneState(-1);
  eq([br.getSceneCurrent().weather, String(br.getSceneCurrent().year), br.getSceneCurrent().festival], ['雨','2099','中秋'], '只报天气保留年月和节日');
  lastMsg.mes = origText;
  await active.ingestMainSceneState(-1);
  eq(br.getSceneCurrent().weather, '雪', '同一楼层从雪改成雨再改成雪，恢复原场景');
  await br.setFloorScene('f1_s0',{place:'新城',locationId:null,festival:''});
  eq([br.getSceneCurrent().place,br.getSceneCurrent().festival],['新城',''],'显式清空地点引用与节日');
  active.setModuleMode('world','postproc');
  await active.syncModulesToSolve();
  await reply([{$createEntity:{'lore.unwanted':{title:'越权'}}}]);
  eq(br.getData().lore.unwanted,undefined,'主模型不得写副模型负责的模块');
  eq(br.getHistory().at(-1).actions[0].authorInputs.kamiModes.world,'postproc','存档保留本轮分工');
  active.setModuleMode('world','inline');
  await active.syncModulesToSolve();
  await br.reprocessLatest();
  eq(br.getData().lore.unwanted,undefined,'切换分工后重放仍按原楼权限');
  const archive = {};
  for (let i=0; i<30; i++) archive['threads.done_'+i]={title:'旧事'+i, status:i%2?'failed':'resolved'};
  await reply([{$createEntity:archive}]);
  eq(Object.keys(br.getData().threads).length,31,'30 条结案和失败与原有剧情共存');
  await reply([{$createEntity:{'threads.long_arc':{title:'远行',progress:9,maxSteps:12}}}]);
  const arc = active.threadsApi().list().find(x=>x.id==='long_arc');
  eq([arc.progress,arc.maxSteps],[9,12],'面板不再截断进度');
  await br.upsertThread('long_arc',{title:'远行改名'});
  eq(br.getData().threads.long_arc.maxSteps,12,'只改标题不改变总步数');
  await br.setSettings({lists:{threads:{max:2,warn:1}}});
  await reply([{$createEntity:{'threads.extra':{title:'超过自定义容量',status:'paused'}}}]);
  ok(!br.getData().threads.extra && br.getLastFeedback().some(f=>f.code==='LIST_FULL'),'暂停剧情占名额，遵守自定义容量');
  await br.submitOps({$set:{'@long_arc.status':'resolved'}});
  await br.upsertThread('single',{title:'一步',maxSteps:1});
  eq(active.threadsApi().list().find(x=>x.id==='single').maxSteps,1,'已结案释放名额，允许一步剧情');
  const filtered = postprocPure.sanitizeUnifiedPostProcSolveOps([{$group:[
    {$set:{'@player.condition':'不能部分落地'}}, {$deleteEntity:['@fixed']}
  ]}],{existingNarrative:br.getData().characters,existingWorld:br.getData().lore,allowWorld:true,allowCharacters:true});
  eq(filtered.ops,[],'过滤阶段整组拒绝');
  const preset = JSON.parse(fs.readFileSync(new URL('../../src/preset.base.json',import.meta.url),'utf8'));
  const text = id=>preset.prompts.find(p=>p.identifier===id).content;
  ok(!text('prompt_kami_world_threads_task').includes('tpl_thread_clock'),'剧情线任务不再依赖不存在的模板');
  const timeOnly = br.getSchemaText({onlyModules:['scene']});
  ok(timeOnly.includes('weather') && !timeOnly.includes('location（地点）') && !timeOnly.includes('present（在场角色）'), '仅写场景时不提供角色和地点引用的写法');
  const example = JSON.parse(text('prompt_kami_solve_ops_protocol').split('```json')[1].split('```')[0]);
  ok(!(await br.previewOps(example)).feedback.some(f=>f.level==='L3'),'共享协议示例无需预置 ID 就能预演');

  Object.assign(globalThis, postprocPure);
  const {createKamiPostProcService} = await import('../../src/scripts/_postproc-service.js');
  active.setModuleMode('characters','postproc');
  await active.syncModulesToSolve();
  const post = async (callback,path='@player.condition') => {
    const service = createKamiPostProcService({host:bridgeHost, context:()=>ctxMem, solve:br, raw:async()=>{
      await callback();
      return JSON.stringify({solve_ops:[{$set:{[path]:'旧结果'}}]});
    }});
    return service.runForFloor(-1,'manual');
  };
  ok(!(await post(()=>reply([]))).ok && br.getData().characters.player.condition==='正常','新楼已生成时拒收旧楼结果');
  const originalChatId = ctxMem.chatId;
  ok(!(await post(()=>{ctxMem.chatId='another-chat';})).ok,'等待时切换聊天，即使楼层正文一样也拒收');
  ctxMem.chatId = originalChatId;
  const last = chatMem.at(-1);
  ok(!(await post(()=>{last.swipe_id=1;})).ok,'同楼换候选时拒收');
  last.swipe_id=0;
  const original = last.mes;
  ok(!(await post(()=>{last.mes+='编辑';})).ok,'正文变动时拒收');
  last.mes=original;
  ok(!(await post(()=>br.submitOps({$set:{'@player.condition':'玩家更正'}}))).ok,'等待期间手动修正优先');
  ok(!(await post(()=>{},'@player.status')).ok,'非法字段不会误报成功');
  ok((await post(()=>{})).ok && br.getData().characters.player.condition==='旧结果','上次失败不影响下一次正确提交');
  await br.setModule('characters',false);
  await active.syncModulesToSolve({onChatSwitch:true});
  eq(active.getModes().characters,'off','旧档关闭的模块与界面一致');
  ok(!active.getPromptInjections().schemaBlock.includes('characters（角色）'),'已关闭模块不进入可写清单');
  await br.dispose();
}

console.log('✓ 变量中枢（kami-official-v1 · Schema v6）：' + count + ' 项通过');
