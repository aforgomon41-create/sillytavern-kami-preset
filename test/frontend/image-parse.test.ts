import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseImageWrapperBlocks, stripImageWrapperBlocks } from '../../src/scripts/_nai-pure.js';

test('包裹符号识别忽略 Markdown 标题与 <image_task>', () => {
  const md = [
    '### 章节标题',
    '<image_task>image###demo###</image_task>',
    '第一段正文。',
    'image###1girl, twilight, sky###',
    '第二段正文。'
  ].join('\n');
  const res = parseImageWrapperBlocks(md, 'image###', '###');
  assert.equal(res.blocks.length, 1);
  assert.equal(res.pending, null);
  assert.equal(res.blocks[0]!.parsed.scene, '1girl, twilight, sky');
  const stripped = stripImageWrapperBlocks(md, 'image###', '###');
  assert.ok(stripped.includes('### 章节标题'));
  assert.ok(!stripped.includes('twilight, sky'));
});

test('流式未闭合包裹块不吞正文且进入 pending', () => {
  const md = '正文内容在这里。\nimage###1girl, night sky';
  const res = parseImageWrapperBlocks(md, 'image###', '###');
  assert.equal(res.blocks.length, 0);
  assert.ok(res.pending);
  assert.equal(res.pending!.inner, '1girl, night sky');
  const stripped = stripImageWrapperBlocks(md, 'image###', '###');
  assert.equal(stripped.trim(), '正文内容在这里。');
});
