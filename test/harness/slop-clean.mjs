#!/usr/bin/env node
/**
 * 「清八股」纯逻辑单测（离线，不需要酒馆）
 * 用法：node test/harness/slop-clean.mjs
 */
import {
  SLOP_EXAMPLE_RULES,
  parseSlopReplacements,
  formatSlopReplacements,
  normalizeSlopRules,
  cleanSlopText,
} from '../../src/scripts/_slop-clean.js';

let pass = 0, fail = 0;
const bad = [];
function eq(actual, expect, label) {
  if (actual === expect) { pass++; return; }
  fail++;
  bad.push(label + '\n    期望：' + JSON.stringify(expect) + '\n    实际：' + JSON.stringify(actual));
}
function ok(cond, label) { eq(!!cond, true, label); }

/* ① 分隔符解析与规则规范化 */
{
  eq(JSON.stringify(parseSlopReplacements('A / B、C, D，E\nF | G｜B')), JSON.stringify(['A', 'B', 'C', 'D', 'E', 'F', 'G']), '① 支持多分隔符并自动去重');
  eq(formatSlopReplacements([' 甲 ', '', '乙']), '甲 / 乙', '① 格式化回斜杠分隔文本');
  const norm = normalizeSlopRules([
    { id: '', enabled: true, target: ' 禁词 ', replacements: '甲/乙' },
    { id: 'x', enabled: false, target: '  ', replacements: ['a'] },
    { target: '删除词', replacements: '' },
  ]);
  eq(norm.length, 2, '① 空禁词自动过滤');
  eq(norm[0].target, '禁词', '① 禁词 trim');
  eq(JSON.stringify(norm[0].replacements), JSON.stringify(['甲', '乙']), '① 替换词数组规范化');
  eq(norm[1].replacements.length, 0, '① 空替换词允许作为删除规则');
  ok(SLOP_EXAMPLE_RULES.length >= 3, '① 提供示例规则');
}

/* ② 纯文本字面匹配（含正则特殊字符也不报错/误匹配） */
{
  const rules = [{ id: 'r1', enabled: true, target: 'a.*(b)?[c]', replacements: ['正常'] }];
  const res = cleanSlopText('<content>这里写了a.*(b)?[c]，但aXXXc不该动。</content>', rules);
  eq(res.text, '<content>这里写了正常，但aXXXc不该动。</content>', '② 正则特殊字符按纯文本字面匹配');
  eq(res.total, 1, '② 命中计数为 1');
}

/* ③ 一对多随机挑选，且列表 ≥ 2 时同规则连续命中尽量不连重 */
{
  const rules = [{ id: 'r1', enabled: true, target: '小兽', replacements: ['猫', '狗', '狐'] }];
  // 固定 rand 返回 0：如果没避重，每次都会选 index 0（'猫'）；避重后应在列表里轮换
  const res = cleanSlopText('<content>像小兽一样，又像小兽一般，简直是个小兽。</content>', rules, { rand: () => 0 });
  ok(res.changed && res.total === 3, '③ 三处小兽全部命中替换');
  ok(res.text.indexOf('小兽') < 0, '③ 原禁词已清空');
  eq(res.text, '<content>像猫一样，又像狗一般，简直是个猫。</content>', '③ rand=0 时连续命中不连重抽同一项');
}

/* ④ 长词优先 + 单遍扫描防二次替换 */
{
  const rules = [
    { id: 'short', enabled: true, target: '小兽', replacements: ['兔子'] },
    { id: 'long', enabled: true, target: '受惊的小兽', replacements: ['受了惊的兔子'] },
    { id: 'chain', enabled: true, target: '兔子', replacements: ['猫'] },
  ];
  const res = cleanSlopText('<content>他像受惊的小兽缩进角落。</content>', rules);
  eq(res.text, '<content>他像受了惊的兔子缩进角落。</content>', '④ 长词优先于短词，且替换结果不会被后续规则二次误伤');
}

/* ⑤ 严格保护思考块、行动选项、摘要、标签属性与美化卡片 */
{
  const rules = [{ id: 'r1', enabled: true, target: '小兽', replacements: ['幼犬'] }];
  const src = '<out_body><nyaruko_think>小兽</nyaruko_think><content><n>小兽</n>像小兽一样。<medium><div data-tag="小兽">小兽</div></medium><details><summary>小兽</summary><p>小兽</p></details>\n```\n小兽\n```\n</content><options>[{"label":"小兽","text":"小兽"}]</options><summary>小兽</summary></out_body>';
  const res = cleanSlopText(src, rules);
  const want = '<out_body><nyaruko_think>小兽</nyaruko_think><content><n>幼犬</n>像幼犬一样。<medium><div data-tag="小兽">小兽</div></medium><details><summary>小兽</summary><p>小兽</p></details>\n```\n小兽\n```\n</content><options>[{"label":"小兽","text":"小兽"}]</options><summary>小兽</summary></out_body>';
  eq(res.text, want, '⑤ 仅改 <content> 内普通文本，保护 think / medium / details / 代码块 / options / summary');
  eq(res.total, 2, '⑤ 仅计数被替换的 2 处正文');
}

/* ⑥ 无 <content> 包裹时同样保护思维链与选项块、跳过 HTML 标签名/属性 */
{
  const rules = [
    { id: 'r1', enabled: true, target: '肉刃', replacements: [] },
    { id: 'r2', enabled: true, target: 'span', replacements: ['SPAN'] },
  ];
  const src = '<think>肉刃</think><span class="span">这里是肉刃</span><options>["肉刃"]</options>';
  const res = cleanSlopText(src, rules);
  eq(res.text, '<think>肉刃</think><span class="span">这里是</span><options>["肉刃"]</options>', '⑥ 裸文本支持空替换删除，且不改标签本身、不碰 think/options');
}

/* ⑦ 禁用规则跳过 */
{
  const rules = [{ id: 'off1', enabled: false, target: '小兽', replacements: ['猫'] }];
  const res = cleanSlopText('<content>小兽</content>', rules);
  eq(res.changed, false, '⑦ 关闭的规则不触发');
  eq(res.text, '<content>小兽</content>', '⑦ 关闭的规则保留原文');
}

console.log('\n' + (fail ? '✗' : '✓') + ' 清八股纯逻辑：' + (pass + fail) + ' 项，' + fail + ' 项失败');
if (bad.length) { console.log('\n' + bad.join('\n')); }
process.exit(fail ? 1 : 0);
