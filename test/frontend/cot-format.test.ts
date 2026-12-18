import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
  'b4d90a34-14e3-41ed-b13a-69e573fcb60e', // 角色生成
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
  'b4d90a34-14e3-41ed-b13a-69e573fcb60e', // 角色生成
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
      label: '默认开关（含塔罗牌/角色生成/逻辑校验）',
      overrides: new Map(),
      expectedPlugins: ['命运解读', '角色生成', '逻辑校验', '终检与收敛'],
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
        '角色生成',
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
