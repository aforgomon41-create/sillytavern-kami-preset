import assert from 'node:assert/strict';
import {
  parsePostProcJson, buildSolveOpsFromPostProc, formatImagetagBlock, insertImagetagsIntoText
} from '../../src/scripts/_postproc-pure.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };

/* 容错解析 ```json 围栏 + 尾逗号 + 中文引号 */
const raw = '好的，结果如下：\n```json\n{"imagetags":[{"id":"i1","title":"雨夜推门","anchor":{"p":2,"quote":"雨夜推开木门"},"scene":"rain, tavern, night","size":"landscape","characters":[{"ref":"alice","name":"Alice","center":"b3","clothingMode":"wardrobe","prompt":"smiling, waving",}],}],"characters":[{"id":"alice","narrative":{"name":"爱丽丝","role":"核心","personality":"冷静"},"visual":{"name":"Alice","base":"silver hair","wardrobe":"blue cloak","outfits":{"casual":"white shirt"}}}],}\n```';
const parsed = parsePostProcJson(raw);
eq(parsed.imagetags.length, 1);
eq(parsed.imagetags[0].title, '雨夜推门', '提取二次处理插图简名');
eq(parsed.imagetags[0].anchor, { p: 2, quote: '雨夜推开木门' });
eq(parsed.imagetags[0].characters[0].center, { x: 0.3, y: 0.5 });
eq(parsed.characterOps.length, 1);
eq(parsed.characterOps[0].narrative.name, '爱丽丝');
eq(parsed.characterOps[0].visual.outfits.casual, 'white shirt');

/* 构造双域原子 $set 操作（保留旧字段并增量合并 outfits） */
const ops = buildSolveOpsFromPostProc({
  floorKey: 'f3_s0',
  imagetags: parsed.imagetags,
  characterOps: parsed.characterOps,
  includeImagetags: true,
  includeCharacters: true,
  existingNarrative: { alice: { name: '爱丽丝', background: '旧背景' } },
  existingVisual: { alice: { name: 'Alice', outfits: { battle: 'black armor' }, defaultUc: 'hat' } }
});
eq(ops.length, 1);
const setMap = ops[0].$set;
eq(setMap['narrative.characters.alice'].background, '旧背景', '增量保留旧 narrative 字段');
eq(setMap['narrative.characters.alice'].personality, '冷静');
eq(setMap['visual.characters.alice'].outfits, { battle: 'black armor', casual: 'white shirt' }, '增量合并衣柜 outfits');
eq(setMap['imagetags.f3_s0'].items.length, 1);
ok(!JSON.stringify(setMap['narrative.characters.alice']).includes('silver hair'), 'narrative 域不含生图 tags');

/* 兜底直接改原文插入包裹符号 */
const block = formatImagetagBlock(parsed.imagetags[0], 'image###', '###');
ok(block.startsWith('image###') && block.endsWith('###'), '使用默认包裹符号 image###...###');
ok(block.includes('|centers:b3'), '保留多角色坐标语法');
const rewritten = insertImagetagsIntoText('第一段。\n\n她在雨夜推开木门。\n\n第三段。', parsed.imagetags, 'image###', '###');
const parts = rewritten.split('\n\n');
eq(parts[1], '她在雨夜推开木门。');
ok(parts[2].startsWith('image###'), '紧跟 anchor.quote 所在段落插入');

console.log('✓ 二次处理纯逻辑：' + count + ' 项通过');
