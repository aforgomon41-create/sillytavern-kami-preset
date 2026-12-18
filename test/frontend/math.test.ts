import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Markdown } from '../../src/frontend/message/markdown';
import { looksLikeBracketTex, protectMath, splitMath, typesetTex } from '../../src/frontend/message/math';

const renderMd = (text: string): string => renderToStaticMarkup(React.createElement(Markdown, { text }));

interface RegexEntry {
  id: string;
  scriptName: string;
  findRegex: string;
  replaceString: string;
}

/** 与 SillyTavern public/scripts/utils.js 一致的 regexFromString 解析 */
function compileStRegex(input: string): RegExp {
  const m = input.match(/(\/?)(.+)\1([a-z]*)/i);
  assert.ok(m && m[2], 'regexFromString 解析失败: ' + input);
  return new RegExp(m[2], m[3] ?? '');
}

function loadMathRegexes(): { block: RegexEntry; inline: RegexEntry; blockRe: RegExp; inlineRe: RegExp } {
  const p = path.resolve(process.cwd(), 'src/regex/list.json');
  const list = JSON.parse(fs.readFileSync(p, 'utf8')) as RegexEntry[];
  const block = list.find((r) => r.id === 'b871219a-a31e-5a5a-bc50-5ba300fd2787');
  const inline = list.find((r) => r.id === '6a43ad8d-11b3-5665-bd4a-10d3ee63c492');
  assert.ok(block, '缺少独立公式正则');
  assert.ok(inline, '缺少行内公式正则');
  return {
    block,
    inline,
    blockRe: compileStRegex(block.findRegex),
    inlineRe: compileStRegex(inline.findRegex),
  };
}

test('looksLikeBracketTex：只把真正像数学公式的 \\(...\\) / \\[...\\] 判为真', () => {
  for (const text of ['旁白', 'Alice', '1', '小声/嘀咕', 'self-talk', '2026-12-17']) {
    assert.equal(looksLikeBracketTex(text, false, false), false, text);
    assert.equal(looksLikeBracketTex(text, true, false), false, text + ' (display)');
  }
  assert.equal(looksLikeBracketTex('A', false, true), false, '带冒号的 \\(A\\): 不当公式');
  assert.equal(looksLikeBracketTex('x', true, false), false, '独立块里的孤立 \\[x\\] 不当公式');

  for (const tex of ['\\frac{a*b}{c_1}', 'E=mc^2', 'x_1 + y_1', '速度 = 距离 / 时间', 'a/b', 'a - b', 'n-1', 'x-y']) {
    assert.equal(looksLikeBracketTex(tex, false, false), true, tex);
    assert.equal(looksLikeBracketTex(tex, true, false), true, tex + ' (display)');
  }
  assert.equal(looksLikeBracketTex('x', false, false), true);
  assert.equal(looksLikeBracketTex('f(x)', false, false), true);
});

test('splitMath & protectMath：第三方反斜杠转义与非公式括号原文保留，合法公式正常提取', () => {
  const unchangedCases = [
    '\\\\(旁白\\\\): 她叹了口气',
    '\\\\(Alice\\\\): hello',
    '\\\\(E=mc^2\\\\): quote',
    '\\\\[旁白\\\\]: 她叹了口气',
    '\\(旁白\\): 她叹了口气',
    '\\(Alice\\): hello',
    '\\(A\\): option A',
    '\\(1\\): first',
    '\\(小声/嘀咕\\)',
    '\\(self-talk\\)',
    '\\(2026-12-17\\)',
    '\\[旁白\\]: 后文',
    '\\(\\unknowncmd\\)',
    '$\\unknowncmd$',
    '价格是 $5 和 $10。',
  ];
  for (const input of unchangedCases) {
    assert.deepEqual(splitMath(input), [{ t: 'text', v: input }], 'splitMath 应原样保留: ' + input);
    assert.equal(protectMath(input), input, 'protectMath 应原样保留: ' + input);
  }

  assert.deepEqual(splitMath('\\\\(旁白\\\\): 速度是 \\(v = d/t\\)'), [
    { t: 'text', v: '\\\\(旁白\\\\): 速度是 ' },
    { t: 'math', v: 'v = d/t', display: false },
  ]);
  assert.deepEqual(splitMath('\\(旁白\\): 速度是 \\(v = d/t\\)'), [
    { t: 'text', v: '\\(旁白\\): 速度是 ' },
    { t: 'math', v: 'v = d/t', display: false },
  ]);
  assert.deepEqual(splitMath('\\(未闭合 加上 \\(x + 1\\)'), [
    { t: 'text', v: '\\(未闭合 加上 ' },
    { t: 'math', v: 'x + 1', display: false },
  ]);

  const protectedMix = protectMath('\\\\(旁白\\\\): 已知 \\(\\frac{a*b}{c_1}\\) 且 $x_1 + y_1$');
  assert.match(protectedMix, /^\\\\\(旁白\\\\\): 已知 <code data-kami-tex="i"/);
  assert.ok(protectedMix.includes('\\frac{a*b}{c_1}'));
  assert.ok(protectedMix.includes('x_1 + y_1'));
});

test('typesetTex：合法公式转为 MathML，失败时无损还原文本且不留 data-kami-tex-error', () => {
  const dom = new JSDOM(
    '<!doctype html><body>'
    + '<p><code data-kami-tex="i">x^2 + 1</code> 与 <code data-kami-tex="i" data-kami-raw="\\(bad\\cmd\\)">bad\\cmd</code> 与 <code data-kami-tex="i">\\unknowncmd</code></p>'
    + '<code data-kami-tex="b">\\int_0^1 x\\,dx = \\frac{1}{2}</code>'
    + '</body>',
  );
  const { document } = dom.window;
  const count = typesetTex(document.body);
  assert.equal(count, 2);
  assert.equal(document.querySelectorAll('code[data-kami-tex]').length, 0);
  assert.equal(document.querySelectorAll('[data-kami-tex-error]').length, 0);
  assert.equal(document.querySelectorAll('[data-kami-math="inline"] math').length, 1);
  assert.equal(document.querySelectorAll('[data-kami-math="block"] math').length, 1);
  const pText = document.querySelector('p')?.textContent || '';
  assert.ok(pText.includes('\\(bad\\cmd\\)'), '带 data-kami-raw 的失败项应还原原文: ' + pText);
  assert.ok(pText.includes('\\unknowncmd'), '无 data-kami-raw 的失败项应退回文本内容: ' + pText);
});

test('Markdown：\\[旁白\\]: 后文 与 $$x^2$$ 后文 不吞字，独立块级公式正常渲染', () => {
  const prose = renderMd('\\[旁白\\]: 后文内容');
  assert.ok(!prose.includes('<math'), '非公式 \\[旁白\\]: 不应渲染成 MathML');
  assert.ok(prose.includes('后文内容'), '不应吞掉同行后续文字');
  assert.match(prose, /<p>\\\[旁白\\\]: 后文内容<\/p>/);

  const inlineAfterBlockDelim = renderMd('$$x^2$$ 后文');
  assert.ok(inlineAfterBlockDelim.includes('<math'), '同行 $$x^2$$ 仍应渲染');
  assert.ok(inlineAfterBlockDelim.includes('后文'), '同行后续文字不能丢失');

  const blockBracket = renderMd('\\[\nE = mc^2\n\\]');
  assert.match(blockBracket, /<div data-kami-math="block".*<math/);

  const blockDollar = renderMd('$$\n\\int_0^1 x\\,dx = \\frac{1}{2}\n$$');
  assert.match(blockDollar, /<div data-kami-math="block".*<math/);
});

test('src/regex/list.json：兼容第三方 [摸鱼]同人加反斜杠、隔绝 <content> 边界且无回溯卡顿', () => {
  const { block, inline, blockRe, inlineRe } = loadMathRegexes();
  const applyPresetMath = (text: string): string => text
    .replace(blockRe, block.replaceString)
    .replace(inlineRe, inline.replaceString);

  /* 模拟第三方全局正则先跑（先双反斜杠版，再单反斜杠版） */
  const rawStory = [
    '<introduction>价格 $$100 与费用 $50 和 \\(x^2 + 1\\)</introduction>',
    '<content>',
    '(旁白): 她停下脚步。',
    '(Alice): 已知 $\\frac{a*b}{c_1}$、\\(\\frac{a*b}{c_1}\\) 和 $x_1 + y_1$。',
    '(A): 第一条，速度是 \\(v = d/t\\)，价格 $5 和 $10。',
    '(1): 第二条，设 \\(x\\) 与 \\(f(x)\\)，共有 \\(n-1\\) 个。',
    '\\[旁白\\]: 这里也不能被劫持。',
    '$$',
    '\\int_0^1 x\\,dx = \\frac{1}{2}',
    '$$',
    '\\[',
    'E = mc^2',
    '\\]',
    '\\(未闭合 加上 \\(a + b\\)',
    '</content>',
  ].join('\n');

  const afterMoyuDouble = applyPresetMath(rawStory.replace(/^\(([^()]*)\):/gm, '\\\\($1\\\\):'));
  assert.ok(afterMoyuDouble.includes('\\\\(旁白\\\\): 她停下脚步。'));
  assert.ok(afterMoyuDouble.includes('\\\\(Alice\\\\): 已知'));
  assert.ok(afterMoyuDouble.includes('\\\\(A\\\\): 第一条'));
  assert.ok(afterMoyuDouble.includes('\\\\(1\\\\): 第二条'));
  assert.ok(afterMoyuDouble.includes('\\[旁白\\]: 这里也不能被劫持。'));
  assert.ok(afterMoyuDouble.includes('<introduction>价格 $$100 与费用 $50 和 \\(x^2 + 1\\)</introduction>'));
  assert.ok(afterMoyuDouble.includes('<code data-kami-tex="i">\\frac{a*b}{c_1}</code>'));
  assert.ok(afterMoyuDouble.includes('<code data-kami-tex="i">x_1 + y_1</code>'));
  assert.ok(afterMoyuDouble.includes('<code data-kami-tex="i">v = d/t</code>'));
  assert.ok(afterMoyuDouble.includes('价格 $5 和 $10。'));
  assert.ok(afterMoyuDouble.includes('<code data-kami-tex="i">x</code>'));
  assert.ok(afterMoyuDouble.includes('<code data-kami-tex="i">f(x)</code>'));
  assert.ok(afterMoyuDouble.includes('<code data-kami-tex="i">n-1</code>'));
  assert.ok(afterMoyuDouble.includes('<code data-kami-tex="b">\n\\int_0^1 x\\,dx = \\frac{1}{2}\n</code>'));
  assert.ok(afterMoyuDouble.includes('<code data-kami-tex="b">\nE = mc^2\n</code>'));
  assert.ok(afterMoyuDouble.includes('\\(未闭合 加上 <code data-kami-tex="i">a + b</code>'));

  const afterMoyuSingle = applyPresetMath(rawStory.replace(/^\(([^()]*)\):/gm, '\\($1\\):'));
  assert.ok(afterMoyuSingle.includes('\\(旁白\\): 她停下脚步。'));
  assert.ok(afterMoyuSingle.includes('\\(Alice\\): 已知'));
  assert.ok(afterMoyuSingle.includes('\\(A\\): 第一条'));
  assert.ok(afterMoyuSingle.includes('\\(1\\): 第二条'));
  assert.ok(afterMoyuSingle.includes('<code data-kami-tex="i">v = d/t</code>'));

  /* 性能：20KB（400 行转义标签）两条正则合计应远低于 100ms */
  const big = '<content>' + '\\\\(旁白\\\\): 这是一段普通的同人小说剧情描写，包含各种中文标点。\n'.repeat(400) + '</content>';
  const t0 = performance.now();
  const bigOut = applyPresetMath(big);
  const elapsed = performance.now() - t0;
  assert.equal(bigOut, big);
  assert.ok(elapsed < 100, `20KB 文本匹配耗时过长: ${elapsed.toFixed(1)}ms`);
});
