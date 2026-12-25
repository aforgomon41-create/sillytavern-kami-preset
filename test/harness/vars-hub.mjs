#!/usr/bin/env node
/**
 * 统一变量中枢离线单测（Schema v3 + v2→v3 真实内核零损耗迁移 + 模块三态注册表 + 主模型入库与注入）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  KAMI_SOLVE_SCHEMA_VERSION,
  buildKamiSolveDefinition,
  hasLegacyV2Data,
  buildV2ToV3MigrationOps,
  rewriteLegacySolveOps,
  normalizeSceneState,
  formatKamiSceneContext,
  formatKamiNarrativeContext,
  formatKamiThreadsContext,
  createKamiSolveBridge
} from '../../src/scripts/_solve-kami.js';
import {
  KAMI_VAR_MODULE_IDS,
  KAMI_VAR_MODES,
  KAMI_VAR_MODULES,
  extractSceneStateBlock,
  createKamiVarsHub
} from '../../src/scripts/_vars-hub.js';
import { createKamiLocalStore } from '../../src/scripts/_local-store.js';
import * as postprocPure from '../../src/scripts/_postproc-pure.js';

let count = 0;
function ok(cond, msg) { assert.ok(cond, msg); count++; }
function eq(a, b, msg) { assert.deepEqual(a, b, msg); count++; }

// 把 _vars-hub.js 依赖的内联纯函数挂到 globalThis，模拟构建期内联环境
const injectedKeys = [
  'normalizeSceneState', 'extractCharSettingBlock', 'sanitizeMainNarrativeSolveOps',
  'extractWorldThreadsBlocks', 'sanitizeMainWorldThreadBlocks'
];
const prevDesc = new Map();
for (const k of injectedKeys) { prevDesc.set(k, Object.getOwnPropertyDescriptor(globalThis, k)); }
globalThis.normalizeSceneState = normalizeSceneState;
globalThis.extractCharSettingBlock = postprocPure.extractCharSettingBlock;
globalThis.sanitizeMainNarrativeSolveOps = postprocPure.sanitizeMainNarrativeSolveOps;
globalThis.extractWorldThreadsBlocks = postprocPure.extractWorldThreadsBlocks;
globalThis.sanitizeMainWorldThreadBlocks = postprocPure.sanitizeMainWorldThreadBlocks;

function makeMemLs() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    _map: m
  };
}

function makeFakeZ() {
  return {
    object: (shape) => ({ _shape: shape, optional() { return this; }, default(v) { this._def = v; return this; }, passthrough() { return this; } }),
    string: () => ({ optional() { return this; }, default() { return this; } }),
    number: () => ({ optional() { return this; }, default() { return this; } }),
    boolean: () => ({ optional() { return this; }, default() { return this; } }),
    array: () => ({ optional() { return this; }, default() { return this; } }),
    record: () => ({ optional() { return this; }, default() { return this; } }),
    enum: () => ({ optional() { return this; }, default() { return this; } }),
    union: () => ({ optional() { return this; }, default() { return this; } }),
    any: () => ({ optional() { return this; }, default() { return this; } })
  };
}

function buildV2LegacyDefinition(z) {
  const narrativeChar = z.object({
    name: z.string().optional().default(''),
    role: z.string().optional().default(''),
    tier: z.string().optional().default('配角'),
    status: z.string().optional().default(''),
    appearanceText: z.string().optional().default('')
  }).passthrough();
  const narrativeThread = z.object({
    title: z.string().optional().default(''),
    actor: z.string().optional().default(''),
    status: z.enum(['active', 'dormant', 'resolved']).optional().default('active'),
    progress: z.number().optional().default(0),
    maxSteps: z.number().optional().default(4),
    stage: z.string().optional().default(''),
    trigger: z.string().optional().default(''),
    visibility: z.enum(['known', 'hidden']).optional().default('hidden')
  }).passthrough();
  const visualChar = z.object({
    name: z.string().optional().default(''),
    folder: z.string().optional().default(''),
    aliases: z.array(z.string()).optional().default([]),
    kind: z.enum(['oc', 'fandom']).optional().default('oc'),
    traits: z.record(z.string(), z.array(z.string())).optional().default({}),
    activeOutfitId: z.string().optional().default(''),
    defaultUc: z.union([z.string(), z.array(z.string())]).optional().default([])
  }).passthrough();
  const visualOutfit = z.object({
    id: z.string().optional().default(''),
    name: z.string().optional().default(''),
    folder: z.string().optional().default(''),
    parts: z.record(z.string(), z.array(z.string())).optional().default({}),
    uc: z.array(z.string()).optional().default([])
  }).passthrough();
  return {
    id: 'kami-state-v1',
    version: '1.0.0',
    schema: z.object({
      meta: z.object({ schemaVersion: z.number().default(2) }).passthrough().default({ schemaVersion: 2 }),
      narrative: z.object({
        characters: z.record(z.string(), narrativeChar).default({}),
        threads: z.record(z.string(), narrativeThread).default({})
      }).passthrough().default({ characters: {}, threads: {} }),
      visual: z.object({
        characters: z.record(z.string(), visualChar).default({}),
        outfits: z.record(z.string(), visualOutfit).default({}),
        folders: z.object({
          characters: z.array(z.string()).optional().default([]),
          outfits: z.array(z.string()).optional().default([])
        }).passthrough().default({ characters: [], outfits: [] })
      }).passthrough().default({ characters: {}, outfits: {}, folders: { characters: [], outfits: [] } }),
      imagetags: z.record(z.string(), z.object({ items: z.array(z.any()).optional().default([]) }).passthrough()).default({})
    }),
    internal: ['meta', 'visual', 'imagetags'],
    initialData: {
      meta: { schemaVersion: 2 },
      narrative: { characters: {}, threads: {} },
      visual: { characters: {}, outfits: {}, folders: { characters: [], outfits: [] } },
      imagetags: {}
    }
  };
}

function makeRealHost(chatId) {
  const listeners = new Map();
  let savedFile = null;
  const ctx = {
    chatId,
    characterId: '0',
    groupId: null,
    characters: { '0': { avatar: 'seraphina.png', name: 'Seraphina' } },
    chat: [
      { is_user: false, is_system: false, mes: '开场白。', swipe_id: 0, swipes: ['开场白。'], swipe_info: [{}], extra: {}, variables: [{}] },
      { is_user: true, is_system: false, mes: '你好', extra: {} },
      { is_user: false, is_system: false, mes: '回复一。', swipe_id: 0, swipes: ['回复一。'], swipe_info: [{}], extra: {}, variables: [{}] }
    ],
    chatMetadata: {},
    eventTypes: {
      CHAT_CHANGED: 'CHAT_CHANGED', MESSAGE_SWIPE_DELETED: 'MESSAGE_SWIPE_DELETED',
      MESSAGE_RECEIVED: 'MESSAGE_RECEIVED', MESSAGE_EDITED: 'MESSAGE_EDITED',
      MESSAGE_SWIPED: 'MESSAGE_SWIPED', MESSAGE_DELETED: 'MESSAGE_DELETED',
      GENERATION_STARTED: 'GENERATION_STARTED', GENERATION_STOPPED: 'GENERATION_STOPPED',
      GENERATION_ENDED: 'GENERATION_ENDED'
    },
    eventSource: {
      on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); },
      makeLast(ev, fn) { this.on(ev, fn); },
      removeListener(ev, fn) { listeners.get(ev)?.delete(fn); },
      emit(ev, ...args) { for (const fn of (listeners.get(ev) || [])) fn(...args); }
    },
    getRequestHeaders() { return { 'Content-Type': 'application/json' }; },
    saveChat: async () => {},
    saveMetadata: async () => {}
  };
  const host = {
    location: { origin: 'http://localhost:8000', href: 'http://localhost:8000/' },
    SillyTavern: { getContext: () => ctx },
    crypto: globalThis.crypto,
    structuredClone: globalThis.structuredClone,
    fetch: async (url, init) => {
      const u = String(typeof url === 'string' ? url : url.url);
      if (u.includes('/version')) return new Response(JSON.stringify({ pkgVersion: '1.19.0' }), { status: 200 });
      if (u.includes('/api/chats/get')) {
        if (!savedFile) return new Response(JSON.stringify([{ chat_metadata: ctx.chatMetadata }, ...ctx.chat]), { status: 200 });
        return new Response(JSON.stringify(savedFile), { status: 200 });
      }
      if (u.includes('/api/chats/save')) {
        const body = JSON.parse(init.body);
        savedFile = structuredClone(body.chat);
        if (savedFile[0]?.chat_metadata) ctx.chatMetadata = structuredClone(savedFile[0].chat_metadata);
        for (let i = 1; i < savedFile.length; i++) {
          if (ctx.chat[i - 1]) ctx.chat[i - 1] = structuredClone(savedFile[i]);
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }
  };
  return { host, ctx };
}

try {
  /* ① Schema v3 基础定义与脚本注册检查 */
  {
    eq(KAMI_SOLVE_SCHEMA_VERSION, 3, 'Schema 版本常量为 3');
    const def = buildKamiSolveDefinition(makeFakeZ());
    eq(def.initialData.meta.schemaVersion, 3, 'initialData.meta.schemaVersion === 3');
    ok(def.initialData.characters && def.initialData.threads && def.initialData.scene && def.initialData.outfits && def.initialData.folders && def.initialData.imagetags, 'initialData 包含全部 v3 顶层域');
    ok(!('narrative' in def.initialData) && !('visual' in def.initialData), '新聊天 initialData 不含旧 narrative / visual');
    ok(def.internal.includes('meta') && def.internal.includes('outfits') && def.internal.includes('folders') && def.internal.includes('imagetags') && def.internal.includes('visual'), 'internal 包含敏感域');
    ok(!def.internal.includes('characters') && !def.internal.includes('threads') && !def.internal.includes('scene'), '主模型可见域不进入 internal');

    const meta = JSON.parse(fs.readFileSync('src/scripts/meta.json', 'utf8'));
    const folders = JSON.parse(fs.readFileSync('src/scripts/folders.json', 'utf8'));
    const entry = meta.find((m) => m.file === '55-变量.js');
    ok(!!entry && entry.name.includes('变量') && entry.enabled === true, 'meta.json 注册了 55-变量.js');
    const fnFolder = folders.find((f) => f.name === '功能与设置');
    ok(!!fnFolder && fnFolder.files.includes('55-变量.js'), 'folders.json「功能与设置」包含 55-变量.js');
    ok(fnFolder.files.indexOf('40-预设设置.js') < fnFolder.files.indexOf('55-变量.js') && fnFolder.files.indexOf('55-变量.js') < fnFolder.files.indexOf('60-工具箱.js'), '55-变量.js 排在 40 与 60 之间');
  }

  /* ② 场景时钟 12 字段中英文键规范化、提取与格式化 */
  {
    const n1 = normalizeSceneState({ 历法: '公历', 年: 2026, 月: 12, 日: 25, 时: 12, 分: 30, 地点: '旧校舍', 天气: '小雨', 温度: 14 });
    eq([n1.calendar, n1.year, n1.month, n1.day, n1.hour, n1.minute, n1.place, n1.weather, n1.temperature], ['公历', '2026', '12', '25', '12', '30', '旧校舍', '小雨', '14'], '中文键自动转为规范英文键字符串');
    const n2 = normalizeSceneState({ calendar: '农历', place: '客栈', weather: '飞雪', temperature: -3 });
    eq([n2.calendar, n2.place, n2.weather, n2.temperature], ['农历', '客栈', '飞雪', '-3'], '英文键兼容');
    const fmt = formatKamiSceneContext(n1);
    ok(fmt.includes('<kami_scene_state>') && fmt.includes('旧校舍') && fmt.includes('小雨') && fmt.includes('</kami_scene_state>'), 'formatKamiSceneContext 输出标准标签块');
    eq(formatKamiSceneContext(normalizeSceneState({})), '', '全空场景不注入');

    const extracted = extractSceneStateBlock('<think><scene_state>{"地点":"草稿"}</scene_state></think><out_body><introduction><!-- ok -->\n<scene_state>{"历法":"公历","年":2026,"地点":"图书馆","天气":"晴"}</scene_state></introduction><content>正文</content></out_body>');
    eq(extracted?.place, '图书馆', 'extractSceneStateBlock 忽略思考块草稿并提取最新块');
    eq(extracted?.weather, '晴', 'extractSceneStateBlock 提取天气');
    eq(extractSceneStateBlock('<content>没有时计</content>'), null, '无时计时返回 null');
  }

  /* ③ formatKamiNarrativeContext 支持扁平与 v3 统一角色，且零视觉标签泄漏 */
  {
    const txt = formatKamiNarrativeContext({
      lin: { name: '林月', narrative: { role: '侦探', status: '在场' }, visual: { traits: { hairColor: ['1.4::silver hair::'] } } },
      visOnly: { name: '路人', visual: { traits: { body: ['muscular'] } } }
    });
    ok(txt.includes('林月') && txt.includes('侦探') && !txt.includes('silver hair') && !txt.includes('muscular'), 'v3 角色格式化绝不泄漏 visual 标签');
  }

  /* ④ rewriteLegacySolveOps 全量路径重写与 $unset 语义 */
  {
    const rw = rewriteLegacySolveOps([
      { $set: { 'narrative.characters.lin': { name: '林月', role: '女主' }, 'visual.characters.lin': { name: '林月', aliases: ['月姐'], folder: '主角团', activeOutfitId: 'sailor' } } },
      { $set: { 'narrative.threads.audit.progress': 2, 'visual.outfits.sailor': { id: 'sailor', name: '水手服' }, 'visual.folders.characters': ['主角团'] } },
      { $inc: { '/narrative/threads/audit/progress': 1 } },
      { $push: { 'visual.characters.lin.traits.accessories': 'glasses' } },
      { $unset: ['narrative.characters.only_n'] },
      { $unset: ['narrative.characters.both', 'visual.characters.both'] },
      { $set: { narrative: { threads: { plan: { title: '计划' } } }, visual: { outfits: { coat: { name: '大衣' } } } } }
    ]);
    eq(rw[0].$set['characters.lin.name'], '林月', '叙事角色 name 上浮到 characters.<id>.name');
    eq(rw[0].$set['characters.lin.narrative.role'], '女主', '叙事字段落入 characters.<id>.narrative.*');
    eq(rw[0].$set['characters.lin.aliases'], ['月姐'], 'aliases 上浮到顶层');
    eq(rw[0].$set['characters.lin.folder'], '主角团', 'folder 上浮到顶层');
    eq(rw[0].$set['characters.lin.visual.activeOutfitId'], 'sailor', '视觉字段落入 characters.<id>.visual.*');
    eq(rw[1].$set['threads.audit.progress'], 2, 'threads 路径重写');
    eq(rw[1].$set['outfits.sailor'].name, '水手服', 'outfits 路径重写');
    eq(rw[1].$set['folders.characters'], ['主角团'], 'folders 路径重写');
    eq(rw[2].$inc['threads.audit.progress'], 1, 'JSON Pointer 风格路径重写');
    eq(rw[3].$push['characters.lin.visual.traits.accessories'], 'glasses', '$push 视觉路径重写');
    eq(rw[4].$unset, ['characters.only_n.narrative'], '仅删叙事角色时保留视觉侧');
    eq(rw[5].$unset, ['characters.both'], '同时删叙事与视觉角色时合并删除整个角色');
    eq(rw[6].$set['threads.plan'].title, '计划', '嵌套 narrative.threads 展开重写');
    eq(rw[6].$set['outfits.coat'].name, '大衣', '嵌套 visual.outfits 展开重写');
  }

  /* ⑤ buildV2ToV3MigrationOps 纯逻辑：同名跨 ID 合并 */
  {
    const legacyData = {
      meta: { schemaVersion: 2 },
      narrative: {
        characters: { lin_narr: { name: '林月', role: '女主' } },
        threads: { t1: { title: '失窃案', progress: 1, maxSteps: 4 } }
      },
      visual: {
        characters: { lin_vis: { name: '林月', folder: '主角团', aliases: ['月姐'], kind: 'oc', activeOutfitId: 'sailor' } },
        outfits: { sailor: { id: 'sailor', name: '水手服' } },
        folders: { characters: ['主角团'], outfits: ['校服'] }
      }
    };
    ok(hasLegacyV2Data(legacyData), '识别出旧 v2 数据');
    const ops = buildV2ToV3MigrationOps(legacyData);
    eq(ops.length, 2, '迁移产出 $set + $unset 两步');
    eq(ops[0].$set['meta.schemaVersion'], 3, '迁移后 schemaVersion 置为 3');
    eq(ops[0].$set['characters.lin_narr'].narrative.role, '女主', '保留叙事域');
    eq(ops[0].$set['characters.lin_narr'].visual.activeOutfitId, 'sailor', '同名视觉角色自动并入同一 ID');
    eq(ops[0].$set['characters.lin_narr'].folder, '主角团', 'folder 合并至顶层');
    eq(ops[0].$set['threads.t1'].title, '失窃案', '暗线无损迁入');
    eq(ops[0].$set['outfits.sailor'].name, '水手服', '衣柜无损迁入');
    eq(ops[0].$set['folders.outfits'], ['校服'], '文件夹无损迁入');
    eq(ops[1].$unset, ['narrative', 'visual'], '原子删除旧顶层键');
  }

  /* ⑥ 真实 SOLVE Kernel：v2 → v3 零损耗平滑迁移、首次写入原子搬运与重开回读 */
  const kernelPath = process.env.SOLVE_KERNEL_PATH || '../面向LLM的酒馆变量框架/dist/kernel.min.js';
  if (fs.existsSync(kernelPath)) {
    const kernelCode = fs.readFileSync(kernelPath, 'utf8');
    const modUrl = 'data:text/javascript;base64,' + Buffer.from(kernelCode, 'utf8').toString('base64');
    const { installKernel } = await import(modUrl);

    const { host, ctx } = makeRealHost('v2-to-v3-mig');
    const k1 = installKernel({ scope: host });
    const l1 = k1.openNamespace('kami', {
      kind: 'external', scope: 'all-chats', macroPrefix: false, blockTags: false,
      waitBeforeRequest: false, toastWarnings: false, enableGate: false,
      enableStatusBar: false, enableLauncher: false, cache: false
    });
    await l1.sessions.register(buildV2LegacyDefinition(k1.engine.z), { attach: {} });
    await l1.sessions.settled();
    await l1.controller.submit({
      $set: {
        'narrative.characters.rin': { name: '白石凛', role: '女主', status: '在教室' },
        'narrative.threads.th1': { title: '失窃案', actor: '风纪部', progress: 2, maxSteps: 4 },
        'visual.characters.rin': { name: '白石凛', folder: '主角团', aliases: ['凛'], kind: 'oc', activeOutfitId: 'sailor', traits: { hairColor: ['black hair'] } },
        'visual.outfits.sailor': { id: 'sailor', name: '水手服', folder: '校服', parts: { top: ['serafuku'] } },
        'visual.folders.characters': ['主角团'],
        'visual.folders.outfits': ['校服'],
        'imagetags.f2_s0': { items: [{ id: 'img1', scene: 'classroom' }] }
      }
    });
    await l1.dispose();
    delete host.__SOLVE_KERNEL__;

    // 用 v3 bridge 重新打开旧 v2 聊天
    installKernel({ scope: host });
    const b2 = createKamiSolveBridge({ host });
    ok(await b2.connect() && b2.ready(), '真实内核 v2→v3 接管后 ready=true（error=' + b2.status().error + '）');
    eq(b2.hasLegacyData(), true, '写入前检测到残留 v2 旧顶层数据');
    eq(b2.getNarrativeCharacters().rin?.role, '女主', '迁移前透明读出叙事角色');
    eq(b2.getVisualCharacters().rin?.activeOutfitId, 'sailor', '迁移前透明读出视觉角色');
    eq(b2.getNarrativeThreads().th1?.progress, 2, '迁移前透明读出暗线');
    eq(b2.getVisualOutfits().sailor?.name, '水手服', '迁移前透明读出衣柜');
    eq(b2.getVisualFolders().characters, ['主角团'], '迁移前透明读出文件夹');
    eq(b2.getFloorImagetags('f2_s0').length, 1, '迁移前透明读出 imagetags');

    // 触发首次写入：自动执行原子 v2→v3 迁移并写入新场景时钟
    await b2.setFloorScene('f2_s0', { 历法: '公历', 年: 2026, 月: 12, 日: 25, 地点: '教室', 天气: '晴' });
    eq(b2.hasLegacyData(), false, '首次写入后旧顶层 narrative/visual 已被原子清空');
    eq(b2.status().schemaVersion, 3, '迁移后 meta.schemaVersion === 3');
    eq(b2.getUnifiedCharacters().rin?.narrative?.role, '女主', '统一角色保留 narrative');
    eq(b2.getUnifiedCharacters().rin?.visual?.activeOutfitId, 'sailor', '统一角色保留 visual');
    eq(b2.getUnifiedCharacters().rin?.folder, '主角团', '统一角色保留 folder');
    eq(b2.getNarrativeThreads().th1?.title, '失窃案', '暗线保留');
    eq(b2.getVisualOutfits().sailor?.name, '水手服', '衣柜保留');
    eq(b2.getVisualFolders().outfits, ['校服'], '衣柜文件夹保留');
    eq(b2.getFloorImagetags('f2_s0').length, 1, 'imagetags 保留');
    eq(b2.getFloorScene('f2_s0')?.place, '教室', '场景时钟写入成功');
    eq(b2.getSceneCurrent()?.weather, '晴', 'scene.current 同步更新');

    // 模拟再写入一次（验证统一角色 CRUD + 删衣联动清空 visual.activeOutfitId）
    await b2.upsertCharacter('mei', { name: '小梅', role: '同桌' }, { kind: 'oc', activeOutfitId: 'sailor' });
    await b2.removeOutfit('sailor');
    eq(b2.getUnifiedCharacters().mei?.visual?.activeOutfitId, '', '删除衣柜衣服同步清空统一角色 visual.activeOutfitId');
    eq(b2.getUnifiedCharacters().rin?.visual?.activeOutfitId, '', '删除衣柜衣服同步清空迁移角色 visual.activeOutfitId');
    await b2.dispose();
    delete host.__SOLVE_KERNEL__;

    // 全新内核实例重开聊天，验证持久化回读
    installKernel({ scope: host });
    const b3 = createKamiSolveBridge({ host });
    ok(await b3.connect() && b3.ready(), 'v3 重开聊天就绪');
    eq(b3.hasLegacyData(), false, '重开后无旧数据残留');
    eq(b3.status().schemaVersion, 3, '重开后 schemaVersion === 3');
    eq(b3.getUnifiedCharacters().rin?.narrative?.role, '女主', '重开保留 rin');
    eq(b3.getUnifiedCharacters().mei?.name, '小梅', '重开保留 mei');
    eq(b3.getSceneCurrent()?.place, '教室', '重开保留 scene.current');
    eq(b3.getThreads().th1?.progress, 2, '重开保留 threads.th1');
    eq(b3.getFloorImagetags('f2_s0').length, 1, '重开保留 imagetags');
    await b3.dispose();
    void ctx;
  }

  /* ⑦ createKamiVarsHub：三态模块注册表、预设双向联动、solveCustomSource 迁移与注入聚合 */
  {
    eq(KAMI_VAR_MODULE_IDS, ['characters', 'threads', 'scene', 'illustration'], '四大模块 ID 完整');
    eq(KAMI_VAR_MODES, ['off', 'inline', 'postproc'], '统一三态 off / inline / postproc');
    ok(!!KAMI_VAR_MODULES.scene && KAMI_VAR_MODULES.scene.primaryPromptId === 'prompt_kami_scene_clock', 'scene 模块绑定场景时钟条目');

    const ls = makeMemLs();
    ls.setItem('kami-nai-store-v1:local', JSON.stringify({ _ts: 1, solveCustomSource: 'https://custom.mirror/kernel-v1/' }));
    let vars = {};
    const promptState = {
      '3ef16a01-56ce-4c5a-ba6c-4310361bbdda': true,
      prompt_kami_world_threads_task: false,
      prompt_kami_scene_clock: true,
      prompt_1789310982400_v7fihu3: false
    };
    const illustEvents = [];
    const sceneStore = { current: normalizeSceneState({ 地点: '咖啡馆', 天气: '小雨' }), floors: {} };
    const narrStore = { lin: { name: '林月', role: '侦探' } };
    const threadStore = { audit: { title: '失窃案', status: 'active', progress: 1, maxSteps: 4, visibility: 'hidden' } };
    const fakeSolve = {
      ready: () => true,
      connect: async () => true,
      status: () => ({ phase: 'ready', ready: true, dirty: false, mode: 'mock', version: '1', schemaVersion: 3, hasLegacyData: false, error: '', characterCount: 1, threadCount: 1, outfitCount: 0 }),
      getNarrativeCharacters: () => narrStore,
      getVisualCharacters: () => ({}),
      getNarrativeThreads: () => threadStore,
      getAllCharacters: () => [{ id: 'lin', name: '林月', narrative: narrStore.lin, visual: null }],
      getVisualOutfits: () => ({}),
      getVisualFolders: () => ({ characters: [], outfits: [] }),
      getSceneCurrent: () => sceneStore.current,
      getFloorScene: (fk) => sceneStore.floors[fk] || null,
      setFloorScene: async (fk, patch) => {
        const n = normalizeSceneState(patch, sceneStore.current);
        sceneStore.floors[fk] = n;
        sceneStore.current = n;
        return n;
      },
      submitOps: async () => {},
      upsertThread: async (id, d) => { threadStore[id] = { ...(threadStore[id] || {}), ...d }; },
      stepThread: async (id, delta) => { threadStore[id].progress += delta; },
      removeThread: async (id) => { delete threadStore[id]; },
      formatNarrativeContext: () => formatKamiNarrativeContext(narrStore),
      formatThreadsContext: () => formatKamiThreadsContext(threadStore),
      formatSceneContext: () => formatKamiSceneContext(sceneStore.current),
      subscribe: () => () => {}
    };
    const presetSync = {
      isPromptEnabled: (id) => (id in promptState ? promptState[id] : null),
      setPromptEnabled: (id, on) => { promptState[id] = !!on; return true; }
    };
    const hub = createKamiVarsHub({
      host: { localStorage: ls, document: { dispatchEvent() {} } },
      localStorage: () => ls,
      solve: fakeSolve,
      presetSync,
      readVariables: () => ({ ...vars }),
      writeVariables: (next) => { vars = next; },
      createLocalStore: createKamiLocalStore,
      context: () => ({ chatId: 'h1', chat: [{ is_user: false, swipe_id: 0, mes: '<scene_state>{"地点":"天台","天气":"晴"}</scene_state>' }] }),
      onIllustrationModeChange: (m) => { illustEvents.push(m); }
    });

    eq(hub.getSolveCustomSource(), 'https://custom.mirror/kernel-v1/', '自动从旧 kami-nai-store-v1 继承 solveCustomSource');
    // scene 默认 inline 时不向主模型重复注入 <kami_scene_state>
    eq(hub.getPromptInjections().sceneBlock, '', 'scene=inline 时不重复注入 <kami_scene_state>');
    ok(hub.getPromptInjections().charBlock.includes('<kami_characters>'), 'characters=inline 时注入 <kami_characters>');

    // 切换 scene 为 postproc → 自动关闭直出条目，且注入 <kami_scene_state>
    hub.setModuleMode('scene', 'postproc');
    eq(promptState.prompt_kami_scene_clock, false, 'scene=postproc 自动关闭直出条目');
    ok(hub.getPromptInjections().sceneBlock.includes('<kami_scene_state>') && hub.getPromptInjections().sceneBlock.includes('咖啡馆'), 'scene=postproc 时注入 <kami_scene_state>');

    // syncFromPreset：scene 仍为 postproc（条目本就关），不被误打回 off
    hub.syncFromPreset();
    eq(hub.getModuleMode('scene'), 'postproc', 'syncFromPreset 不误改 postproc 状态');

    // 在预设里手动打开直出条目 → 自动切回 inline
    promptState.prompt_kami_scene_clock = true;
    hub.syncFromPreset();
    eq(hub.getModuleMode('scene'), 'inline', '预设手动开启直出条目时自动切回 inline');
    eq(hub.getPromptInjections().sceneBlock, '', '切回 inline 后停止注入 <kami_scene_state>');

    // illustration 切换触发回调
    hub.setModuleMode('illustration', 'postproc');
    eq(illustEvents, ['postproc'], 'illustration=postproc 触发联动回调');
    eq(hub.getPostProcEnabledModules(), ['illustration'], 'getPostProcEnabledModules 返回二次处理模块列表');

    // 显式提取并写入场景时钟
    const scRes = await hub.ingestMainSceneState(0, { force: true });
    eq(scRes.ok, true, 'force 写入场景时钟成功');
    eq(sceneStore.current.place, '天台', '场景时钟写回 scene.current');

    // threadsApi 兼容测试
    hub.setModuleMode('threads', 'inline');
    const tApi = hub.threadsApi();
    eq(tApi.enabled(), true, 'threadsApi.enabled() 与模块模式同步');
    eq(tApi.list()[0].title, '失窃案', 'threadsApi.list() 读出暗线');
    hub.shutdown();
  }

  console.log('✓ 统一变量中枢与 Schema v3 迁移：' + count + ' 项通过');
} finally {
  for (const [k, desc] of prevDesc) {
    if (desc) Object.defineProperty(globalThis, k, desc);
    else delete globalThis[k];
  }
}
