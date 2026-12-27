import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pathToFileURL } from 'node:url';
import { Markdown } from '../../src/frontend/message/markdown';

interface PromptEntry {
  identifier: string;
  name: string;
  content?: string;
}

interface OrderItem {
  identifier: string;
  enabled?: boolean;
}

interface PresetBase {
  prompts: PromptEntry[];
  prompt_order: Array<{ character_id: number; order: OrderItem[] }>;
}

const MODE_IDS = [
  'prompt_1789199973145_mdjojp9', // DeepSeek强强
  'a26b37fc-66f3-4212-8f8e-c6441ae3cf45', // GLM偷偷
  '18d441df-d6b6-4072-bdff-165d7eea0bda', // Gemini糖糖
  'prompt_kami_gemini_native_cot', // Gemini原生深思
  'prompt_kami_claude_cot', // Claude结构推演
] as const;

const COT_RELATED_IDS = [
  'prompt_1788364022825_s7ebevr', // 清空变量
  'prompt_kami_cot_core', // 思考内核
  '5792a718-2557-4368-8c2a-cfb6699aaf4e', // [推理工具] 任选
  '6266b09d-6d60-42af-9b73-f250087ce282', // 翻阅世界书
  'be196908-b8cd-4fc7-ae3a-7ffce64125bb', // 塔罗牌
  '51fef4ae-d44c-4064-b8cf-9532074b086f', // 易经八卦
  'b4d90a34-14e3-41ed-b13a-69e573fcb60e', // 角色数据维护
  'prompt_kami_world_threads_think', // 暗线推演
  'prompt_1789213990774_30y407j', // 全新剧情
  '3e198da8-e877-40f8-a47c-556568907534', // NPC战斗决策
  'e8c21a7c-108d-4ef1-acde-9c23bef96957', // 战斗推演
  'prompt_1789215251350_l1dts86', // 逻辑校验
  'prompt_1789310982400_v7fihu3', // 文生图
  '2984cedb-785a-40c8-9812-f97c8049de65', // 腹稿优化
  ...MODE_IDS,
] as const;

const PLUGIN_IDS = [
  'prompt_1789310982400_v7fihu3', // 文生图
  'prompt_1789213990774_30y407j', // 全新剧情
  'b4d90a34-14e3-41ed-b13a-69e573fcb60e', // 角色数据维护
  'prompt_kami_world_threads_think', // 暗线推演
  'prompt_1789215251350_l1dts86', // 逻辑校验
  '3e198da8-e877-40f8-a47c-556568907534', // NPC战斗决策
  'e8c21a7c-108d-4ef1-acde-9c23bef96957', // 战斗推演
  '6266b09d-6d60-42af-9b73-f250087ce282', // 翻阅世界书
  '2984cedb-785a-40c8-9812-f97c8049de65', // 腹稿优化
  'be196908-b8cd-4fc7-ae3a-7ffce64125bb', // 塔罗牌
] as const;

function loadBase(): { preset: PresetBase; byId: Map<string, PromptEntry>; order: OrderItem[] } {
  const p = path.resolve(process.cwd(), 'src/preset.base.json');
  const preset = JSON.parse(fs.readFileSync(p, 'utf8')) as PresetBase;
  const byId = new Map(preset.prompts.map((entry) => [entry.identifier, entry]));
  const slot = preset.prompt_order.find((o) => o.character_id === 100001) ?? preset.prompt_order[0];
  assert.ok(slot, '缺少 prompt_order');
  return { preset, byId, order: slot.order };
}

/** 模拟 SillyTavern 1.18 宏展开：trim setvar 值首尾空白后存入表，并展开 getvar */
function evalPresetVars(
  order: OrderItem[],
  byId: Map<string, PromptEntry>,
  overrides: Map<string, boolean>,
): Map<string, string> {
  const vars = new Map<string, string>();
  const setvarRe = /\{\{setvar::([^:{}]+)::([\s\S]*?)\}\}/g;
  for (const item of order) {
    const on = overrides.has(item.identifier) ? overrides.get(item.identifier)! : Boolean(item.enabled);
    if (!on) { continue; }
    const content = byId.get(item.identifier)?.content || '';
    setvarRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = setvarRe.exec(content))) {
      const name = (m[1] || '').trim();
      const val = (m[2] || '').trim();
      vars.set(name, val);
    }
  }
  return vars;
}

function extractChecklist(content: string, vars: Map<string, string>): string {
  const m = /<checklist>([\s\S]*?)<\/checklist>/.exec(content);
  assert.ok(m && m[1], '缺少 <checklist>');
  return m[1].replace(/\{\{getvar::([^}]+)\}\}/g, (_, k: string) => vars.get(k.trim()) ?? '').trim();
}

test('思维链相关条目无坏标题语法，且整份 preset.base.json 无 setvar 嵌套宏', () => {
  const { preset, byId } = loadBase();
  for (const id of COT_RELATED_IDS) {
    const entry = byId.get(id);
    assert.ok(entry, '缺少条目: ' + id);
    const content = entry.content || '';
    assert.ok(!/#{2,3}\*\*/.test(content), `${entry.name} 不应含无空格的 ##** / ###**`);
  }

  for (const entry of preset.prompts) {
    const content = entry.content || '';
    let i = 0;
    while ((i = content.indexOf('{{setvar::', i)) >= 0) {
      const close = content.indexOf('}}', i + 10);
      assert.ok(close > i, `${entry.name} 中存在未闭合 setvar`);
      const nextOpen = content.indexOf('{{', i + 10);
      assert.ok(
        nextOpen < 0 || nextOpen > close,
        `${entry.name} 中 setvar 内嵌套了其他宏: ${content.slice(i, close + 2)}`,
      );
      i = close + 2;
    }
  }
});

test('🧩 清空变量完备且已移除旧变量', () => {
  const { byId } = loadBase();
  const clearContent = byId.get('prompt_1788364022825_s7ebevr')?.content || '';
  for (const name of [
    'cot_core_s1',
    'cot_core_s2',
    'cot_core_s3',
    'cot_core_s4_head',
    'cot_core_s4_tail',
    'medium_content_start',
    'medium_content_end',
  ]) {
    assert.ok(clearContent.includes(`{{setvar::${name}::}}`), `清空变量缺少 ${name}`);
  }
  assert.ok(!clearContent.includes('cot_core_head'), '不应再残留废弃变量 cot_core_head');
  assert.ok(!clearContent.includes('cot_core_tail'), '不应再残留废弃变量 cot_core_tail');
});

test('五套 [推理格式] 协议外壳、清单插槽、语言与视角完全统一', () => {
  const { byId } = loadBase();
  let baselineSlots: string[] | null = null;

  for (const id of MODE_IDS) {
    const entry = byId.get(id);
    assert.ok(entry, '缺少推理格式条目: ' + id);
    const content = entry.content || '';

    assert.match(
      content,
      /<thinking_protocol mode="(native|explicit|adaptive)" model="(DeepSeek|GLM|Gemini|Claude)">[\s\S]*<\/thinking_protocol>/,
      `${entry.name} 必须包裹在统一 <thinking_protocol> 内`,
    );
    assert.ok(content.includes('{{getvar::language}}'), `${entry.name} 应引用 {{getvar::language}}`);
    assert.ok(!content.includes('简体中文'), `${entry.name} 不应硬编码 简体中文`);
    assert.ok(content.includes('<n>奈亚子</n>'), `${entry.name} 应包含 <n>奈亚子</n> 视角`);
    assert.ok(!content.includes('```'), `${entry.name} 不应外包三反引号代码块`);

    const checklistMatch = /<checklist>([\s\S]*?)<\/checklist>/.exec(content);
    assert.ok(checklistMatch && checklistMatch[1], `${entry.name} 缺少 <checklist>`);
    const slots = [...checklistMatch[1].matchAll(/\{\{getvar::([^}]+)\}\}/g)].map((m) => m[1] || '');
    if (!baselineSlots) {
      baselineSlots = slots;
    } else {
      assert.deepEqual(slots, baselineSlots, `${entry.name} 的 <checklist> 变量序列应与其他模式完全一致`);
    }
  }
});

test('端到端宏展开与 Markdown 渲染：主阶段为 h5，已开启插件为 h6，无残留井号', () => {
  const { byId, order } = loadBase();
  const combos: Array<{
    label: string;
    overrides: Map<string, boolean>;
    expectedPlugins: string[];
  }> = [
    {
      label: '默认开关（含塔罗牌/角色数据维护/剧情线推演/逻辑校验）',
      overrides: new Map(),
      expectedPlugins: ['命运解读', '角色数据维护', '剧情线推演', '逻辑校验', '终检与收敛'],
    },
    {
      label: '全部推理工具开启（含易经八卦）',
      overrides: new Map([
        ...PLUGIN_IDS.map((id): [string, boolean] => [id, true]),
        ['be196908-b8cd-4fc7-ae3a-7ffce64125bb', false],
        ['51fef4ae-d44c-4064-b8cf-9532074b086f', true],
      ]),
      expectedPlugins: [
        '设定集检索',
        '命运解读',
        '角色数据维护',
        '剧情线推演',
        '全新发展',
        'NPC战斗决策',
        '战斗推演',
        '逻辑校验',
        '插图规划',
        '腹稿优化',
        '终检与收敛',
      ],
    },
    {
      label: '全部推理工具关闭',
      overrides: new Map([
        ...PLUGIN_IDS.map((id): [string, boolean] => [id, false]),
        ['51fef4ae-d44c-4064-b8cf-9532074b086f', false],
      ]),
      expectedPlugins: ['终检与收敛'],
    },
  ];

  for (const combo of combos) {
    const vars = evalPresetVars(order, byId, combo.overrides);
    for (const modeId of MODE_IDS) {
      const modeEntry = byId.get(modeId)!;
      const md = extractChecklist(modeEntry.content || '', vars);
      assert.ok(!/^[^\n#]+#{2,3} /m.test(md), `${combo.label} / ${modeEntry.name} 展开后标题未顶格换行`);
      const html = renderToStaticMarkup(React.createElement(Markdown, { text: md }));

      for (const stage of [
        '1. 现状与输入分析',
        '2. 推演与要素构思',
        '3. 路线定案与结构规划',
        '4. 输出前校验与打磨',
      ]) {
        assert.ok(html.includes(`<h5>${stage}</h5>`), `${combo.label} / ${modeEntry.name} 应将「${stage}」渲染为 h5`);
      }

      const expectedH6 = modeId === 'a26b37fc-66f3-4212-8f8e-c6441ae3cf45'
        ? [...combo.expectedPlugins, '文笔与情感专项校验']
        : combo.expectedPlugins;
      for (const sub of expectedH6) {
        assert.ok(html.includes(`<h6>${sub}</h6>`), `${combo.label} / ${modeEntry.name} 应将「${sub}」渲染为 h6`);
      }
      assert.ok(!html.includes('##'), `${combo.label} / ${modeEntry.name} 渲染结果不应残留 ##`);
    }
  }
});

test('核心使命「真实渲染」与「📌 创作准则」位置、开关及双向底线结构正确', () => {
  const { byId, order } = loadBase();
  const taskId = 'prompt_1788364268110_uiz8qyi';
  const cpId = 'prompt_kami_creative_principles';
  const authId = 'prompt_1788364241843_29k9zpo';

  assert.equal(byId.get('prompt_kami_session_zero'), undefined, '不应再保留旧标识 prompt_kami_session_zero');

  const taskEntry = byId.get(taskId);
  const cpEntry = byId.get(cpId);
  assert.ok(taskEntry, '缺少 📌 模型任务');
  assert.ok(cpEntry, '缺少 📌 创作准则');
  assert.equal(cpEntry.name, '📌 创作准则');

  const taskContent = taskEntry.content || '';
  assert.ok(!taskContent.includes('核心使命'), '📌 模型任务 不应再保留核心使命');
  assert.ok(!taskContent.includes('铁律守恒'), '📌 模型任务 不应再保留铁律守恒');

  const taskIdx = order.findIndex((o) => o.identifier === taskId);
  const cpIdx = order.findIndex((o) => o.identifier === cpId);
  const authIdx = order.findIndex((o) => o.identifier === authId);
  assert.ok(taskIdx >= 0 && cpIdx === taskIdx + 1 && authIdx === cpIdx + 1, '📌 创作准则 必须紧跟在 📌 模型任务 之后、📌 身份权限 之前');
  assert.equal(order[cpIdx]?.enabled, true, '📌 创作准则 必须默认开启');

  const cpContent = cpEntry.content || '';
  assert.ok(!cpContent.includes('第零回'), '📌 创作准则 不应出现「第零回」字样');
  assert.match(cpContent, /<creative_principles\b[^>]*>[\s\S]*<\/creative_principles>/, '📌 创作准则 必须包裹在 <creative_principles> 标签内');
  for (const kw of ['真实渲染', '绝不可做', '必须做到', '绝不回避黑暗与极端剧情', '用户偏好', '用户雷点']) {
    assert.ok(cpContent.includes(kw), `📌 创作准则 应包含「${kw}」`);
  }
});

test('🪓 神秘咒语新增模型语感适配组且不出多余页签', async () => {
  const { parsePreset } = await import(
    pathToFileURL(path.resolve(process.cwd(), 'test/harness/preset-parse.mjs')).href
  );
  const { preset, byId, order } = loadBase();
  const orderMap = new Map(order.map((o) => [o.identifier, Boolean(o.enabled)]));
  const adaptHead = byId.get('prompt_kami_model_adapt_head');
  assert.ok(adaptHead && adaptHead.name === '🎙️ [模型适配] 选一', '缺少 🎙️ [模型适配] 选一 卡片头');

  const expectedAdapts = [
    ['prompt_kami_adapt_gemini', '🐱 Gemini语感适配', true],
    ['prompt_kami_adapt_claude', '🟠 Claude语感适配', false],
    ['prompt_kami_adapt_deepseek', '🐋 DeepSeek语感适配', false],
    ['prompt_kami_adapt_glm', '💤 GLM语感适配', false],
  ] as const;

  for (const [id, name, defOn] of expectedAdapts) {
    const e = byId.get(id);
    assert.ok(e && e.name === name, `缺少模型适配条目 ${name}`);
    assert.equal(orderMap.get(id), defOn, `${name} 默认开关应为 ${defOn}`);
  }

  const parsed = parsePreset(preset);
  const tabNames = parsed.tabs.map((t: { name: string }) => t.name);
  assert.ok(!tabNames.some((n: string) => n.includes('神秘咒语')), '🪓 神秘咒语 不应出独立页签');
  const modelTab = parsed.tabs.find((t: { kind: string }) => t.kind === 'model');
  assert.ok(modelTab, '应存在模型页签');
  const allModelItemIds = new Set(
    modelTab.cards.flatMap((c: { items: Array<{ identifier: string }> }) => c.items.map((it) => it.identifier)),
  );
  for (const [id, name] of expectedAdapts) {
    assert.ok(allModelItemIds.has(id), `${name} 应进入 🤖 模型 页签对应卡片`);
  }
});

test('文风全量清洗与去自产八股守卫', () => {
  const { byId, order } = loadBase();
  const orderMap = new Map(order.map((o) => [o.identifier, Boolean(o.enabled)]));
  const startIdx = order.findIndex((o) => o.identifier === 'prompt_1789202230919_g831g9s');
  const endIdx = order.findIndex((o) => o.identifier === 'prompt_1789210991528_foithxs');
  assert.ok(startIdx >= 0 && endIdx > startIdx, '找不到 🖊️ [写作文风] 区间');

  const styleIds = order.slice(startIdx + 1, endIdx).map((o) => o.identifier);
  assert.equal(styleIds.length, 23, '应有 23 套写作文风');
  for (const id of styleIds) {
    const e = byId.get(id);
    assert.ok(e, `缺少文风 ${id}`);
    const c = e.content || '';
    assert.ok(!c.includes('优先调用词汇'), `${e.name} 不应保留「优先调用词汇」`);
    assert.ok(!c.includes('严格禁用词汇'), `${e.name} 不应保留「严格禁用词汇」`);
  }

  const vulgar = byId.get('prompt_1789212166772_pp243yy')?.content || '';
  assert.ok(!vulgar.includes('肉刃'), '🔞 粗俗直白 不应出现「肉刃」');

  const rhythm = byId.get('7db02e6b-8594-48c7-bb7b-9f0df018e677')?.content || '';
  assert.ok(!rhythm.includes('陆沉') && !rhythm.includes('喉结剧烈滚动') && !rhythm.includes('❌错误写法'), '🔄 写作节奏优化 不应保留反例或 AI 样板');

  const antiDeadId = '7b65a2e1-fbc9-4f36-8e48-f43aade44048';
  assert.equal(orderMap.get(antiDeadId), false, '💀 反死人文风 必须保持默认关闭');
  const antiDead = byId.get(antiDeadId)?.content || '';
  assert.ok(!antiDead.includes('不佳：') && !antiDead.includes('指节因用力而泛白'), '💀 反死人文风 不应包含反例或泛白样板');
});

test('活世界推进、暗线时钟、陈述式收尾与占卜升级结构完整', async () => {
  const { parsePreset } = await import(
    pathToFileURL(path.resolve(process.cwd(), 'test/harness/preset-parse.mjs')).href
  );
  const { preset, byId, order } = loadBase();
  const orderMap = new Map(order.map((o) => [o.identifier, Boolean(o.enabled)]));

  /* 清空变量包含 world_threads_think */
  const clear = byId.get('prompt_1788364022825_s7ebevr')?.content || '';
  assert.ok(clear.includes('{{setvar::world_threads_think::}}'), '清空变量应包含 world_threads_think');

  /* 剧情主动性单选组 */
  assert.equal(orderMap.get('prompt_kami_proactivity_head'), true, '🎬 [剧情主动性] 选一 卡片头应开启');
  assert.equal(orderMap.get('prompt_kami_proactivity_living'), true, '🎯 活世界推进 应默认开启');
  assert.equal(orderMap.get('prompt_kami_proactivity_reactive'), false, '🌊 顺势回应 应默认关闭');
  assert.equal(orderMap.get('prompt_kami_proactivity_director'), false, '⚡ 强导演驱动 应默认关闭');
  const parsed = parsePreset(preset);
  const reqTab = parsed.tabs.find((t: { name: string }) => t.name.includes('创作要求'));
  assert.ok(reqTab, '应存在 📖 创作要求 页签');
  assert.ok(reqTab.cards.some((c: { name: string }) => c.name.includes('剧情主动性')), '剧情主动性卡片应解析进创作要求');

  /* 暗线时钟与推演默认开启 */
  assert.equal(orderMap.get('prompt_kami_world_threads_task'), true, '⏳ 暗线时钟 应默认开启');
  assert.equal(orderMap.get('prompt_kami_world_threads_think'), true, '⏳ 暗线推演 应默认开启');

  /* 尾部防出戏改为陈述式动态节点 */
  const tail = byId.get('5d4fcd99-d6bc-4a8d-9959-981186207535')?.content || '';
  assert.ok(tail.includes('陈述式进行时节点') && tail.includes('动作先行') && tail.includes('陈述表态'), '尾部防出戏应明确陈述式动态落点');
  assert.ok(tail.includes('杜绝问句收尾'), '尾部防出戏应杜绝问句收尾');

  /* 塔罗牌与易经八卦去掉抽象评分，八卦全题材通用 */
  const tarot = byId.get('be196908-b8cd-4fc7-ae3a-7ffce64125bb')?.content || '';
  assert.ok(!tarot.includes('-10 到 10') && tarot.includes('变数落点'), '塔罗牌应改为变数落点');
  const bagua = byId.get('51fef4ae-d44c-4064-b8cf-9532074b086f')?.content || '';
  assert.ok(!bagua.includes('-10 到 10') && bagua.includes('势态与动爻落地'), '易经八卦应改为势态与动爻落地');
  assert.ok(!bagua.includes('招式碰撞') && !bagua.includes('大招正面压制'), '易经八卦不应局限于纯战斗术语');

  /* 🎭 角色数据维护与 👥 角色存档：全生命周期管理且无前向引用失效 */
  const charMaint = byId.get('b4d90a34-14e3-41ed-b13a-69e573fcb60e');
  assert.equal(charMaint?.name, '🎭 角色数据维护', '原「🎭 角色生成」应改名为「🎭 角色数据维护」');
  const cmContent = charMaint?.content || '';
  assert.ok(cmContent.includes('### 角色数据维护'), '角色数据维护思考标题应同步更新');
  for (const kw of ['初次收编', '增量演进', '升格', '暂离', '退场清理']) {
    assert.ok(cmContent.includes(kw), `角色数据维护应覆盖生命周期阶段「${kw}」`);
  }
  assert.ok(!cmContent.includes('genesis_char_task'), '角色数据维护不应再定义 genesis_char_task');

  const charArchive = byId.get('3ef16a01-56ce-4c5a-ba6c-4310361bbdda')?.content || '';
  assert.ok(!charArchive.includes('{{getvar::genesis_char_task}}'), '角色存档不应保留失效的前向宏引用');
  assert.ok(charArchive.includes('<char_maintenance_task>') && charArchive.includes('condition') && !/\b(?:status|tier)\b/.test(charArchive), '角色存档应自包含 <char_maintenance_task>，仅使用当前角色状态字段 condition');
  assert.ok(!clear.includes('genesis_char_task'), '清空变量不应残留废弃的 genesis_char_task');

  /* 🧬 [变量直出] 统一分组与共享 <solve_ops_protocol> */
  const extraTab = parsed.tabs.find((t: { name: string }) => t.name.includes('额外任务'));
  assert.ok(extraTab, '应存在 🧪 额外任务 页签');
  const varsCard = extraTab.cards.find((c: { name: string }) => c.name.includes('变量直出'));
  assert.ok(varsCard, '🧪 额外任务 应包含 🧬 [变量直出] 卡片');
  const varIds = varsCard.items.map((it: { identifier: string }) => it.identifier);
  for (const expectedId of [
    'prompt_kami_solve_ops_protocol',
    '3ef16a01-56ce-4c5a-ba6c-4310361bbdda',
    'prompt_kami_world_threads_task',
    'prompt_kami_world_codex_task',
    'prompt_kami_scene_clock',
    'prompt_1789310982400_v7fihu3',
  ]) {
    assert.ok(varIds.includes(expectedId), `🧬 [变量直出] 缺少条目 ${expectedId}`);
  }
  const proto = byId.get('prompt_kami_solve_ops_protocol')?.content || '';
  assert.ok(proto.includes('<solve_ops_protocol') && proto.includes('<kami_vars>'), '共享算子协议应包含 <solve_ops_protocol> 与 <kami_vars>');
  assert.ok(!cmContent.includes('<kami_vars>'), '🎭 角色数据维护 思考条严禁写出 <kami_vars> 尖括号字面量');
  const wtThinkContent = byId.get('prompt_kami_world_threads_think')?.content || '';
  assert.ok(!wtThinkContent.includes('<kami_vars>'), '⏳ 暗线推演 思考条严禁写出 <kami_vars> 尖括号字面量');
  assert.ok(!charArchive.includes('<kami_vars>'), '👥 角色存档 不应直接写出 <kami_vars> 尖括号字面量（统一由协议声明）');
  const wtTaskContent = byId.get('prompt_kami_world_threads_task')?.content || '';
  assert.ok(!wtTaskContent.includes('<kami_vars>'), '⏳ 暗线时钟 不应直接写出 <kami_vars> 尖括号字面量（统一由协议声明）');
  const wcTaskContent = byId.get('prompt_kami_world_codex_task')?.content || '';
  assert.ok(wcTaskContent.includes('<world_codex_task>') && !wcTaskContent.includes('<kami_vars>'), '🌐 世界志 应包含 <world_codex_task> 且不写 <kami_vars> 尖括号字面量');
});
