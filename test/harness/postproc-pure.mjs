import assert from 'node:assert/strict';
import {
  parsePostProcJson, buildSolveOpsFromPostProc, formatImagetagBlock, insertImagetagsIntoText,
  detectPostProcModelAdapter, sanitizeIllustrationSolveOps, cleanChatMessageForPostProc,
  numberParagraphsForPostProc, buildIllustrationPromptMessages,
  DEFAULT_POSTPROC_TASK, DEFAULT_POSTPROC_WARDROBE_PROMPT, POSTPROC_DEFAULT_PROMPT_REV,
  extractCharSettingBlock, sanitizeMainNarrativeSolveOps,
  extractWorldThreadsBlocks, sanitizeMainWorldThreadOps,
  freezeImagetagOutfits,
  DEFAULT_POSTPROC_VARS_TASK, DEFAULT_POSTPROC_MASTER_PROMPT, DEFAULT_POSTPROC_SOLVE_OPS_PROMPT, buildUnifiedPostProcPromptMessages, sanitizeUnifiedPostProcSolveOps,
  DEFAULT_POSTPROC_PROMPT_CONFIG, getPostProcModelAdapter, getPostProcBuiltinPromptText,
  buildDefaultPostProcPromptEntries, normPostProcPromptEntries, stripPresetCommentMacros
} from '../../src/scripts/_postproc-pure.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };

eq(extractWorldThreadsBlocks('<thinking><world_threads>草稿</world_threads></thinking><World_Threads >A</World_Threads ><world_threads>B'),
  ['A'], '只读正文中闭合的暗线块，允许大小写和空格');
const thread = sanitizeMainWorldThreadOps([
  { $set: { 'threads.a.title': '追查', 'threads.a.progress': '3' } },
  { $set: { 'threads.a': { progress: '错误', stage: '跟踪', status: 'ACTIVE' } } },
  { $set: { 'threads.__proto__.title': '错', '/threads/constructor': { title: '错' }, 'visual.threads.bad.title': '错' } },
  { $unset: ['threads.a.title'] }
]);
eq(thread.ops[0], { $set: { 'threads.a': { title: '追查' } } }, '分字段起步兼容没有父对象补建能力的旧内核');
eq(thread.touchedIds, ['a'], '禁止危险键和跨域写入');
eq(thread.expected.a, { title: '追查', progress: 3, stage: '跟踪', status: 'active' }, '坏进度不清空原值，也不影响其他字段');
const ordered = sanitizeMainWorldThreadOps({
  $inc: { '@a.progress': 1 },
  $set: { 'threads.a.progress': 6, 'threads.a.maxSteps': 8 }
});
eq(ordered.expected.a, { maxSteps: 8, progress: 7 }, '同一对象按新上限计算进度，建档后再递增');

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
eq(setMap['characters.alice.name'], '爱丽丝', '共享姓名写入 characters.<id>.name');
eq(setMap['characters.alice.narrative'].background, '旧背景', '增量保留旧 narrative 字段');
eq(setMap['characters.alice.narrative'].personality, '冷静');
eq(setMap['characters.alice.visual'].outfits, { battle: 'black armor', casual: 'white shirt' }, '增量合并衣柜 outfits');
eq(setMap['imagetags.f3_s0'].items.length, 1);
ok(!JSON.stringify(setMap['characters.alice.narrative']).includes('silver hair'), 'narrative 域不含生图 tags');

/* 兜底直接改原文插入包裹符号 */
const block = formatImagetagBlock(parsed.imagetags[0], 'image###', '###');
ok(block.startsWith('image###') && block.endsWith('###'), '使用默认包裹符号 image###...###');
ok(block.includes('|centers:b3'), '保留多角色坐标语法');
const rewritten = insertImagetagsIntoText('第一段。\n\n她在雨夜推开木门。\n\n第三段。', parsed.imagetags, 'image###', '###');
const parts = rewritten.split('\n\n');
eq(parts[1], '她在雨夜推开木门。');
ok(parts[2].startsWith('image###'), '紧跟 anchor.quote 所在段落插入');

/* 剥离 <think> + shouldDraw: false + 拒答识别 */
const thinkParsed = parsePostProcJson('<think>先选一帧</think>\n{"shouldDraw":false,"imagetags":[{"scene":"should_skip"}],"solve_ops":[]}');
eq([thinkParsed.shouldDraw, thinkParsed.imagetags.length], [false, 0], 'shouldDraw:false 清空分镜且正确剥离 <think>');
let refusalErr = null;
try { parsePostProcJson('抱歉，我无法生成包含成人或裸露内容的绘画标签。'); } catch (e) { refusalErr = e; }
ok(refusalErr && refusalErr.code === 'MODEL_REFUSAL', '识别安全拒答并返回 MODEL_REFUSAL 错误码');

let upstreamErr = null;
try { parsePostProcJson('[API 错误] Google Gemini endpoint failed with status 405: Method Not Allowed'); } catch (e) { upstreamErr = e; }
ok(upstreamErr && upstreamErr.code === 'UPSTREAM_API_ERROR' && upstreamErr.message.includes('405') && upstreamErr.message.includes('/v1beta'), '识别上游 [API 错误] 405 并附带排查建议');

/* SOLVE 原生算子安全白名单与容错展开（Schema v4） */
const san = sanitizeIllustrationSolveOps([
  { $group: [
    { $set: { 'characters.lin.visual': { traits: { hairColor: '1.4::silver hair::, long hair' }, narrativeHint: '冷静侦探' } } },
    { $push: { 'characters.lin.visual.traits.accessories': ['silver ring', 'mole under eye'] } },
    { $set: { 'imagetags.f1_s0': { items: [] } } },
    { $unset: ['characters'] },
    { $inc: { 'characters.lin.visual.age': 1 } }
  ] }
], { existingNarrative: {} });
ok(san.ops.length === 3, '拍平 $group 并展开双元素 $push');
eq(san.ops[0].$set['characters.lin.visual'].traits.hairColor, ['1.4::silver hair::', 'long hair'], '权重感知拆词保留 1.4::silver hair::');
eq(san.ops[0].$set['characters.lin.narrative'].appearanceText, '冷静侦探', 'narrativeHint 自动写入最小叙事提示');
ok(!Object.prototype.hasOwnProperty.call(san.ops[0].$set['characters.lin.visual'], 'narrativeHint'), 'visual 域不含 narrativeHint');
eq(san.ops[1], { $push: { 'characters.lin.visual.traits.accessories': 'silver ring' } }, '数组 $push 拆为单元素操作 1');
eq(san.ops[2], { $push: { 'characters.lin.visual.traits.accessories': 'mole under eye' } }, '数组 $push 拆为单元素操作 2');
ok(san.warnings.length >= 3, '硬拦 imagetags.*、容器根节点覆写与 $inc 算子');

/* 正文清洗与段落编号 */
const cleaned = cleanChatMessageForPostProc('<out_body><introduction>前言</introduction><content><think>思考</think><!-- 步骤1/Token100 -->第一段。\n\nimage###old tag###\n\n第二段。</content><appendix>选项</appendix></out_body>', 'image###', '###');
eq(cleaned, '第一段。\n\n第二段。', '清洗剥离 think/introduction/appendix/image###/步骤注释');
eq(numberParagraphsForPostProc(cleaned), '[P1] 第一段。\n\n[P2] 第二段。', '段落自动加 [P1][P2] 编号');

/* 自动模型适配识别 */
eq(detectPostProcModelAdapter('gemini-2.5-pro'), 'gemini');
eq(detectPostProcModelAdapter('claude-sonnet-4'), 'claude');
eq(detectPostProcModelAdapter('deepseek-chat'), 'ds_glm');
eq(detectPostProcModelAdapter('gpt-4o'), 'none');

/* 6 段式拼装：条件注入严格隔离（关闭 size 与 solve_ops 时零出现） */
const offBuilt = buildIllustrationPromptMessages({
  activeModelName: 'gemini-2.5-flash',
  allowModelSize: false,
  maintainWardrobe: false,
  minCount: 2,
  maxCount: 4,
  targetFloor: 6,
  targetText: '第一段。\n\n第二段。',
  historyMessages: Array.from({ length: 8 }, (_, i) => ({ floor: i, isUser: i % 2 === 0, text: '历史楼' + (i + 1) })),
  globalCharacters: [
    { id: 'c_keep', name: '保留角色', folder: '常用路人', kind: 'oc' },
    { id: 'c_drop', name: '过滤角色', folder: '冷门作品', kind: 'fandom' }
  ],
  promptConfig: { modelAdapter: 'auto', historyEnabled: true, historyCount: 6, globalCharFolders: ['常用路人'] }
});
eq(offBuilt.adapterId, 'gemini', '自动识别 Gemini 适配器');
eq(offBuilt.stats.historyCount, 6, '默认截取最近 6 楼历史');
eq(offBuilt.stats.globalCharCount, 1, '按全局文件夹筛选只注入选中文件夹');
const offTask = offBuilt.messages.find(m => m.section === 'task_protocol').content;
ok(!offTask.includes('画幅自选规则') && !offTask.includes('"size"'), '关闭自选画幅时不注入 size 规则与字段');
ok(!offTask.includes('solve_ops'), '关闭维护角色衣柜时不注入 solve_ops');
ok(offBuilt.messages.some(m => m.section === 'adapter_cot'), 'Gemini 默认附带卡原生思维链');
ok(offTask.includes('电影级景别节奏铁律') && offTask.includes('只要本次规划 ≥ 2 帧'), '任务正文使用新版导演提示词（景别节奏 / 特写铁律）');

const onBuilt = buildIllustrationPromptMessages({
  activeModelName: 'claude-3-7-sonnet',
  allowModelSize: true,
  maintainWardrobe: true,
  promptConfig: { modelAdapter: 'auto', claudePrefill: true },
  targetText: '她在雨夜回头看他。'
});
const onTask = onBuilt.messages.find(m => m.section === 'task_protocol').content;
ok(onTask.includes('画幅自选规则') && onTask.includes('"size"'), '开启自选画幅时注入 size 规则与字段');
ok(onTask.includes('solve_ops'), '开启维护角色衣柜时注入 SOLVE 算子说明');
ok(onBuilt.messages.some(m => m.section === 'adapter_prefill' && m.content === '{'), 'Claude 开启预填时末尾加 assistant {');

/* 角色/衣柜管理提示词独立导出 + 自定义覆写 + 裸露部位规则 + 关闭时严格排除 */
ok(POSTPROC_DEFAULT_PROMPT_REV === 9, 'POSTPROC_DEFAULT_PROMPT_REV = 9：Schema v6 + 地图模块 + $move 算子');
eq(DEFAULT_POSTPROC_PROMPT_CONFIG.historyPerFloorChars, 3000, '默认单楼参考上限为 3000');
eq(DEFAULT_POSTPROC_PROMPT_CONFIG.historyTotalChars, 18000, '默认总计参考上限为 18000');
ok(!Object.prototype.hasOwnProperty.call(DEFAULT_POSTPROC_PROMPT_CONFIG, 'mergeSameRole'), '已移除 mergeSameRole 配置');
ok(DEFAULT_POSTPROC_TASK.includes('characters[].outfit') && DEFAULT_POSTPROC_TASK.includes('anchor.p'), '新版任务提示词保留单楼多次换装逐帧绑定提醒');
ok(DEFAULT_POSTPROC_TASK.startsWith('### 插图分镜规范（NovelAI V5 · 顶层 `shouldDraw` / `imagetags`）'), '新版任务提示词采用统一 Markdown 标题，不再指定 LLM 角色');
ok(!/^你是/.test(DEFAULT_POSTPROC_TASK) && !DEFAULT_POSTPROC_TASK.includes('你是「NovelAI V5'), '导演与分镜说明中不再指定 LLM 角色');
for (const h of ['#### 自适应导演美学与叙事节奏', '#### 电影感构图、视线与光影语法', '#### 纯 NovelAI V5 语法与视口自洽规范', '#### 精准段落锚点']) { ok(DEFAULT_POSTPROC_TASK.includes(h), '新版任务提示词含统一 #### 小节：' + h); }
for (const k of ['彻底打破中景惯性', '至少包含 1 帧特写或局部特写', '严禁默认使用 `looking at viewer`', '1.4::close-up::', 'cropped head', 'negative space', 'dramatic shadow', 'source#', 'tempRemove', 'Text: ...', '-1.5::full body::', '4~12 字']) { ok(DEFAULT_POSTPROC_TASK.includes(k), '新版任务提示词含规则：' + k); }
ok(!DEFAULT_POSTPROC_TASK.includes('取消一切镜头禁忌') && !DEFAULT_POSTPROC_TASK.includes('【一、自适应导演美学与构图】'), '旧版默认任务提示词已完全替换');
ok(DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('topless') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('bare breasts') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('nipples') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('uc'), '默认衣柜管理提示词包含裸露部位标签与 uc 排除规则');
const customWpBuilt = buildIllustrationPromptMessages({
  allowModelSize: false,
  maintainWardrobe: true,
  promptConfig: { modelAdapter: 'none', wardrobePrompt: '### 自定义衣柜管理\n- 自定义 solve_ops 规则' },
  targetText: '测试段。'
});
const customWpTask = customWpBuilt.messages.find(m => m.section === 'task_protocol').content;
ok(customWpTask.includes('自定义 solve_ops 规则') && !customWpTask.includes('【硬规则】衣服串'), '自定义 wardrobePrompt 覆盖默认衣柜管理提示词');
const offCustomWpBuilt = buildIllustrationPromptMessages({
  allowModelSize: false,
  maintainWardrobe: false,
  promptConfig: { modelAdapter: 'none', wardrobePrompt: '### 自定义衣柜管理\n- 自定义 solve_ops 规则' },
  chatCharacters: [{ id: 'lin_yue', visual: { name: '林月', traits: { hairColor: ['silver hair'] } } }],
  targetText: '测试段。'
});
const offCustomWpTask = offCustomWpBuilt.messages.find(m => m.section === 'task_protocol').content;
const offCustomWpPayload = offCustomWpBuilt.messages.find(m => m.section === 'payload');
ok(!offCustomWpTask.includes('solve_ops') && !offCustomWpTask.includes('自定义衣柜管理'), '关闭 maintainWardrobe 时即使自定义 wardrobePrompt 也严格排除');
ok(!!offCustomWpPayload && offCustomWpPayload.content.includes('林月'), '过去楼层关闭 maintainWardrobe 仍保留只读角色库参考');

/* sanitizeIllustrationSolveOps 自动为新建/更新的衣服补齐 id */
const outfitSan = sanitizeIllustrationSolveOps([
  { $set: { 'outfits.o_bunny': { name: '逆兔女郎', parts: { top: 'black velvet shrug' }, uc: [] } } }
]);
eq(outfitSan.ops[0].$set['outfits.o_bunny'].id, 'o_bunny', 'outfits.<id> 自动补齐对象内 id');

/* 主模型 <char_setting> 提取 + SOLVE 叙事域白名单 + 同名对齐视觉域 ID + 旧 Markdown 兼容 */
const mainReply = '<out_body><content>正文</content><appendix><char_setting>\n[{"$set":{"characters.lin_new.narrative":{"name":"林月","role":"侦探","tier":"核心","appearanceText":"银发"},"characters.lin_new.visual":{"nameTag":"bad"}}},{"$unset":["characters.ghost.narrative","characters.alice.visual"]}]\n</char_setting></appendix></out_body>';
const extractedCs = extractCharSettingBlock(mainReply);
ok(extractedCs.startsWith('[') && extractedCs.includes('lin_new'), 'extractCharSettingBlock 提取最后一个有效块');
const mainSan = sanitizeMainNarrativeSolveOps(extractedCs, {
  existingNarrative: {},
  existingVisual: { lin_yue: { name: '林月', aliases: ['月姐'] } }
});
eq(mainSan.ok, true);
eq(mainSan.touchedIds, ['lin_yue'], '按姓名与 existingVisual 对齐为同一个 id');
eq(mainSan.ops.length, 1, '仅保留合法叙事域 $set，拦截 visual.* 与不存在角色的 $unset');
eq(mainSan.ops[0].$set['characters.lin_yue.narrative'].role, '侦探');
ok(mainSan.warnings.length >= 2, '越界路径产生警告');
const legacyCs = sanitizeMainNarrativeSolveOps('- **旧角色**：定位：路人', {});
eq([legacyCs.ok, legacyCs.legacy], [false, true], '旧版 Markdown <char_setting> 安全识别为 legacy');

/* 单楼多次换装与跨楼层穿搭隔离回归 */
ok(POSTPROC_DEFAULT_PROMPT_REV >= 3, 'POSTPROC_DEFAULT_PROMPT_REV 已递增到 >= 3');
ok(DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('单楼多次换装') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('anchor.p') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('__fandom_default__'), '衣柜提示词明确逐帧绑定 outfit 与同人常服哨兵');
{
  const schemaBuilt = buildIllustrationPromptMessages({
    allowModelSize: false,
    maintainWardrobe: true,
    chatCharacters: [{
      id: 'lin_yue',
      visual: {
        name: '林月',
        activeOutfitId: 'o_uniform',
        outfitOverride: { add: ['red ribbon'], remove: ['hat'] },
        traits: { hairColor: ['silver hair'] }
      }
    }],
    targetText: '测试段。'
  });
  const schemaTask = schemaBuilt.messages.find(m => m.section === 'task_protocol').content;
  const schemaPayload = schemaBuilt.messages.find(m => m.section === 'payload').content;
  ok(schemaTask.includes('"outfit": "o_trench"'), 'JSON schema 示例显式展示 outfit 字段');
  ok(schemaPayload.includes('red ribbon') && schemaPayload.includes('outfitOverride'), 'chatSnap 向副模型展示非空 outfitOverride');
}

/* parsePostProcJson 接受 outfitId / outfit_id 别名并规范化为 outfit */
{
  const aliasParsed = parsePostProcJson(JSON.stringify({
    imagetags: [
      { id: 'i1', title: '开场', anchor: { p: 1, quote: '第一段' }, scene: '1girl', characters: [{ ref: 'a', outfitId: 'o_uniform', prompt: 'standing' }] },
      { id: 'i2', title: '换装', anchor: { p: 3, quote: '第三段' }, scene: '1girl', characters: [{ ref: 'a', outfit_id: 'o_swimsuit', prompt: 'smiling' }] }
    ]
  }));
  eq(aliasParsed.imagetags[0].characters[0].outfit, 'o_uniform', 'outfitId 规范化为 outfit');
  eq(aliasParsed.imagetags[1].characters[0].outfit, 'o_swimsuit', 'outfit_id 规范化为 outfit');
}

/* sanitizeIllustrationSolveOps 切换 activeOutfitId 时自动清空旧 outfitOverride */
{
  const existingVis = {
    lin: { id: 'lin', activeOutfitId: 'o_uniform', outfitOverride: { add: ['sweat'], remove: ['ribbon'] } },
    keep: { id: 'keep', activeOutfitId: 'o_uniform', outfitOverride: { add: ['wet'], remove: [] } }
  };
  const swAuto = sanitizeIllustrationSolveOps([
    { $set: { 'characters.lin.visual.activeOutfitId': 'builtin-outfit-nude' } },
    { $set: { 'characters.keep.visual.activeOutfitId': 'o_uniform' } }
  ], { existingVisual: existingVis });
  ok(swAuto.ops.some(op => op.$set && op.$set['characters.lin.visual.outfitOverride'] && op.$set['characters.lin.visual.outfitOverride'].add.length === 0 && op.$set['characters.lin.visual.outfitOverride'].remove.length === 0), '切换 activeOutfitId 且未指定覆盖时自动清空旧 outfitOverride');
  ok(!swAuto.ops.some(op => op.$set && op.$set['characters.keep.visual.outfitOverride']), '未更换 activeOutfitId 时保留原 outfitOverride');

  const swExplicit = sanitizeIllustrationSolveOps([
    { $set: { 'characters.lin.visual': { activeOutfitId: 'o_swimsuit', outfitOverride: { add: ['goggles'], remove: [] } } } }
  ], { existingVisual: existingVis });
  ok(!swExplicit.ops.some(op => op.$set && op.$set['characters.lin.visual.outfitOverride']), '显式指定新 outfitOverride 时不追加清空算子');
  eq(swExplicit.ops[0].$set['characters.lin.visual'].outfitOverride.add, ['goggles'], '保留显式传入的新 outfitOverride');
}

/* freezeImagetagOutfits 冻结单楼多套换装、中文名归一、tempRemove 救援与同人默认常服 */
{
  const visualOutfits = {
    o_uniform: { id: 'o_uniform', name: '水手服', parts: { top: ['white sailor shirt'], bottom: ['navy pleated skirt'] }, uc: [] },
    o_swimsuit: { id: 'o_swimsuit', name: '死库水', parts: { dress: ['navy school swimsuit'] }, uc: [] },
    'builtin-outfit-nude': { id: 'builtin-outfit-nude', name: '全裸', parts: { extra: ['nude'] }, uc: ['shirt'] }
  };
  const preVisualChars = {
    lin: { name: '林月', activeOutfitId: 'o_uniform', outfitOverride: { add: ['red ribbon'], remove: [] } },
    furina: { name: '芙宁娜', kind: 'fandom', useDefaultOutfit: true, activeOutfitId: '' }
  };
  const postVisualChars = {
    lin: { name: '林月', activeOutfitId: 'builtin-outfit-nude', outfitOverride: { add: ['sweat'], remove: [] } },
    furina: { name: '芙宁娜', kind: 'fandom', useDefaultOutfit: true, activeOutfitId: '' }
  };
  const frozen = freezeImagetagOutfits([
    { id: 'f1', characters: [{ ref: 'lin', outfit: '水手服', clothingMode: 'wardrobe', prompt: 'p1' }] },
    { id: 'f2', characters: [{ ref: 'lin', outfit: 'o_swimsuit', clothingMode: 'wardrobe', prompt: 'p2' }] },
    { id: 'f3', characters: [{ ref: 'lin', outfit: '', clothingMode: 'wardrobe', prompt: 'p3' }] },
    { id: 'f4', characters: [{ ref: 'lin', outfit: '', clothingMode: 'modified', tempRemove: ['navy pleated skirt'], tempAdd: ['skirt lift'], prompt: 'p4' }] },
    { id: 'f5', characters: [{ ref: 'furina', outfit: '', clothingMode: 'wardrobe', prompt: 'p5' }] }
  ], { preVisualChars, postVisualChars, visualOutfits });

  eq(frozen[0].characters[0].outfit, 'o_uniform', '中文衣服名归一为 ID');
  eq(frozen[0].characters[0].outfitOverride, { add: ['red ribbon'], remove: [] }, '前套衣服冻结 preChar.outfitOverride');
  eq(frozen[1].characters[0].outfit, 'o_swimsuit', '保留中途衣服 ID');
  eq(frozen[1].characters[0].outfitOverride, { add: [], remove: [] }, '中途衣服隔离掉 pre/post 的 override');
  eq(frozen[2].characters[0].outfit, 'builtin-outfit-nude', '未填 outfit 的结尾帧冻结为 postActiveId');
  eq(frozen[2].characters[0].outfitOverride, { add: ['sweat'], remove: [] }, '结尾帧冻结 postChar.outfitOverride');
  eq(frozen[3].characters[0].outfit, 'o_uniform', 'tempRemove 命中旧衣服时将漏填 outfit 的帧救援回 preActiveId');
  eq(frozen[3].characters[0].outfitOverride, { add: ['red ribbon'], remove: [] }, '救援帧携带 preChar.outfitOverride');
  eq(frozen[4].characters[0].outfit, '__fandom_default__', '同人默认常服冻结为 __fandom_default__');
  eq(frozen[4].characters[0].outfitOverride, { add: [], remove: [] }, '同人默认常服冻结空 override');
}

/* 统一二次处理多模块 Prompt 拼装、scene 解析与跨模块双向保护白名单 */
{
  const builtVarsOnly = buildUnifiedPostProcPromptMessages({
    activeModules: ['characters', 'threads', 'scene'],
    solveToon: 'characters:\n  "@lin_yue":\n    name: 林月',
    solveSchema: '## schema',
    solveGuide: '## guide',
    solveFeedback: [{ level: 'L2', code: 'DELTA_CLAMPED', message: 'limit', path: '/threads/t1/progress' }],
    currentScene: { place: '雨巷' },
    targetText: '林月转身走进雨巷。',
    targetFloor: 3
  });
  const sysText = builtVarsOnly.messages.find(m => m.section === 'task_protocol').content;
  const userText = builtVarsOnly.messages.find(m => m.section === 'payload').content;
  ok(sysText.includes('统一二次处理执行器') && !sysText.includes('NovelAI V5 电影感'), '非插图模式使用重写后的统一二次处理总控');
  ok(sysText.includes('<kami_vars_schema>') && sysText.includes('<kami_vars_guide>') && sysText.includes('<kami_vars_feedback>'), '注入实时 Schema/Guide/Feedback');
  ok(userText.includes('<kami_state format="toon">') && userText.includes('<current_scene_reference>'), '注入 TOON 与当前场景参考');
  ok(!sysText.includes('"imagetags"'), '未启用插图时不输出 imagetags 示例');
  eq(builtVarsOnly.stats.activeModules, ['characters', 'threads', 'scene'], 'stats 记录 activeModules');

  const builtAll = buildUnifiedPostProcPromptMessages({
    activeModules: ['characters', 'threads', 'scene', 'illustration'],
    maintainWardrobe: true,
    allowModelSize: true,
    targetText: '第一段。\n\n第二段。',
    targetFloor: 4
  });
  const allSys = builtAll.messages.find(m => m.section === 'task_protocol').content;
  ok(allSys.includes('"solve_ops"') && allSys.includes('"scene"') && allSys.includes('"imagetags"') && allSys.includes('outfits.o_trench'), '全 4 模块合并示例使用 Schema v4 路径');

  const parsedScene = parsePostProcJson(JSON.stringify({
    shouldDraw: false,
    solve_ops: [{ $inc: { '@t_audit.progress': 1 } }],
    scene: { '历法': '公历', '年': 2026, '地点': '天台', '天气': '小雨', '在场': ['@lin_yue', 'lu_shen'] }
  }));
  eq(parsedScene.scene.place, undefined, '中文键原样保留供 normalizeSceneState 处理');
  eq(parsedScene.scene['地点'], '天台', '解析顶层 scene 中文字段');
  eq(parsedScene.scene.present, ['lin_yue', 'lu_shen'], '解析在场数组并去除 @');

  const sanU = sanitizeUnifiedPostProcSolveOps([
    { $set: { 'characters.lin.narrative.status': '受伤', 'characters.lin.visual.activeOutfitId': 'hacked', 'threads.t1.stage': '推进', 'outfits.o1.name': '风衣', 'scene.current.place': '天台', 'meta.round': 99, 'imagetags.f1': [] } },
    { $createEntity: { 'characters.npc1': { name: '店员', narrative: { role: '路人' }, visual: { kind: 'oc' } } } },
    { $deleteEntity: ['@lin', '@vis_only'] }
  ], {
    allowCharacters: true,
    allowThreads: true,
    allowScene: true,
    allowVisual: false,
    existingNarrative: { lin: { role: '女主' } },
    existingVisual: { lin: { activeOutfitId: 'o1' }, vis_only: { activeOutfitId: 'o2' } },
    existingThreads: { t1: { title: '暗线1' } }
  });
  eq(sanU.ops[0], { $set: { 'characters.lin.narrative.status': '受伤', 'threads.t1.stage': '推进', 'scene.current.place': '天台' } }, '精确按启用模块过滤多域写入并拦截内部路径');
  eq(sanU.ops[1], { $createEntity: { 'characters.npc1': { name: '店员', narrative: { role: '路人' } } } }, '未授权 visual 时新建角色自动剥离 visual');
  eq(sanU.ops[2], { $unset: ['characters.lin.intro', 'characters.vis_only.intro'] }, '无 visual 权限删除带视觉角色时降级为仅删 intro');
  ok(sanU.warnings.length >= 5, '所有越界写入与降级保护均有警告记录');

  const sanVisDel = sanitizeUnifiedPostProcSolveOps([{ $deleteEntity: ['@lin'] }], {
    allowCharacters: false,
    allowVisual: true,
    existingNarrative: { lin: { role: '女主' } },
    existingVisual: { lin: { activeOutfitId: 'o1' } }
  });
  eq(sanVisDel.ops[0], { $unset: ['characters.lin.visual'] }, '无 characters 权限删除带叙事角色时降级为仅删 visual');
  ok(typeof DEFAULT_POSTPROC_VARS_TASK === 'string' && DEFAULT_POSTPROC_VARS_TASK.length > 20, 'DEFAULT_POSTPROC_VARS_TASK 已导出');

  /* Schema v5：world 玩家铁律保护、$transfer、locationId、切片过滤 */
  const builtV5 = buildUnifiedPostProcPromptMessages({
    activeModules: ['characters', 'threads', 'world', 'scene'],
    charSlices: { char_score: true, char_rpg: true, char_nsfw: false },
    targetText: '沈舟支付林月十枚银币。',
    targetFloor: 5
  });
  const sysV5 = builtV5.messages.find(m => m.section === 'task_protocol').content;
  ok(sysV5.includes('世界维护') && sysV5.includes('$transfer') && sysV5.includes('地点ID') && !sysV5.includes('latentKinks'), 'v6 协议按启用模块与切片精准拼装');
  eq(builtV5.stats.hasWorldModule, true, 'stats.hasWorldModule=true');

  const parsedLoc = parsePostProcJson(JSON.stringify({
    scene: { '地点': '老船坞', '地点ID': '@w_pier7', '在场': ['lin_yue'] }
  }));
  eq(parsedLoc.scene.locationId, 'w_pier7', 'scene 解析 地点ID 并去 @');

  const sanV5 = sanitizeUnifiedPostProcSolveOps([
    { $set: { 'world.w_player.summary': '被篡改', 'world.w_new': { name: '黑市', kind: '地点' }, '@lin.rpg.rank': '筑基', '@lin.nsfw.state': 'blocked' } },
    { $deleteEntity: ['@w_player'] },
    { $transfer: { '@shen.rpg.wallet.银币': { '@lin.rpg.wallet.银币': 10 } } }
  ], {
    allowCharacters: true,
    allowThreads: true,
    allowWorld: true,
    allowScene: true,
    allowVisual: false,
    allowScore: true,
    allowRpg: true,
    allowNsfw: false,
    existingNarrative: { lin: { role: '船长' }, shen: { role: '主角' } },
    existingWorld: { w_player: { name: '宵禁铁律', source: '玩家' } }
  });
  eq(sanV5.ops[0], { $set: { 'world.w_new': { name: '黑市', kind: '地点' }, '@lin.rpg.rank': '筑基' } }, '保护玩家铁律并按切片过滤 nsfw');
  eq(sanV5.ops[1], { $transfer: { '@shen.rpg.wallet.银币': { '@lin.rpg.wallet.银币': 10 } } }, '放行 $transfer 货币守恒转移');
  ok(sanV5.counts.world === 1 && sanV5.warnings.some(w => w.includes('玩家确立的世界设定')), '记录 world 计数与玩家设定拦截警告');

  /* 平行线 visibility: 'parallel' 放行测试 */
  const parallelThread = sanitizeMainWorldThreadOps([
    { $set: { 'threads.p1': { title: '王都变局', actor: '王室', progress: 1, maxSteps: 4, stage: '酝酿', trigger: '政变', visibility: 'parallel' } } }
  ]);
  eq(parallelThread.expected.p1.visibility, 'parallel', 'visibility=parallel 通过 sanitizeMainWorldThreadOps');

  /* 聊天参考默认 3000/18000：2800 字旧楼层不被截断 */
  const longFloor = '长'.repeat(2800);
  const longHistBuilt = buildUnifiedPostProcPromptMessages({
    activeModules: ['characters'],
    historyMessages: [
      { floor: 0, isUser: false, text: longFloor },
      { floor: 1, isUser: true, text: '继续' },
      { floor: 2, isUser: false, text: '中间楼' }
    ],
    targetText: '最新楼',
    targetFloor: 3
  });
  const longPayload = longHistBuilt.messages.find(m => m.section === 'payload').content;
  ok(longPayload.includes(longFloor), '2800 字较早历史楼层在默认 3000 上限下不被截断');

  /* v7：模式感知模型适配（纯变量零生图串词）、动态条目数量、重写 Schema v5 文案与 rev-5/rev-6 迁移 */
  eq(stripPresetCommentMacros('{{//注释}}\n正文内容\n{{trim}}'), '正文内容', 'stripPresetCommentMacros 剥离 {{//...}} 与 {{trim}}');
  const baseEntries = buildDefaultPostProcPromptEntries();
  eq(baseEntries.length, 9, '默认内置任务条目为 9 条（含 pp_map，不含 12 个动态插槽）');
  ok(baseEntries.every(e => e.position === 'protocol' && e.source === 'builtin'), '默认 9 条全部为 builtin 协议任务条目');

  /* 纯变量模式：adapter_head / adapter_tail / task_protocol 零出现生图术语与主预设 XML 冲突标签 */
  const pureVarsAdapters = ['gemini', 'ds_glm', 'claude', 'none'];
  for (const aid of pureVarsAdapters) {
    const ad = getPostProcModelAdapter(aid, { hasIllust: false, needSolveOps: true, hasScene: true, maintainWardrobe: false });
    const adText = [...ad.head, ...ad.tail].map(m => m.content).join('\n');
    for (const banned of ['视觉分镜', 'NovelAI V5', '绘画标签', 'anchor.quote', 'traits.*', 'parts.*']) {
      ok(!adText.includes(banned), `纯变量模式 ${aid} 适配器不含：${banned}`);
    }
  }
  const pureVarsBuilt = buildUnifiedPostProcPromptMessages({
    activeModules: ['characters', 'threads', 'world', 'scene'],
    promptEntries: baseEntries,
    promptConfig: { modelAdapter: 'gemini' },
    targetText: '林月转身走进雨巷。',
    targetFloor: 2
  });
  const pureVarsAllSys = pureVarsBuilt.messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  for (const banned of ['视觉分镜', 'NovelAI V5', '绘画标签', 'anchor.quote', '<kami_vars>', '<scene_state>', '<appendix>', '<introduction>', 'folders.characters']) {
    ok(!pureVarsAllSys.includes(banned), `纯变量模式 system 零出现：${banned}`);
  }
  ok(pureVarsBuilt.stats.activeEntryCount === 6, '角色+剧情线+世界志+场景 4 模块生效条目数为 6（总控+共用SOLVE+4模块）');

  /* 各模块组合生效条目数量精准匹配 */
  const sceneOnlyBuilt = buildUnifiedPostProcPromptMessages({
    activeModules: ['scene'],
    promptEntries: baseEntries,
    promptConfig: { modelAdapter: 'none' },
    targetText: '夜幕降临。',
    targetFloor: 1
  });
  eq(sceneOnlyBuilt.stats.activeEntryCount, 2, '仅场景时钟 → 2 条（总控 + 场景时钟，不含 SOLVE 算子说明）');
  ok(!sceneOnlyBuilt.messages.find(m => m.section === 'task_protocol').content.includes('共享 SOLVE 算子说明'), '仅场景时钟时不注入共用 SOLVE 算子说明');

  const charThreadBuilt = buildUnifiedPostProcPromptMessages({
    activeModules: ['characters', 'threads'],
    promptEntries: baseEntries,
    promptConfig: { modelAdapter: 'none' },
    targetText: '两人立下约定。',
    targetFloor: 2
  });
  eq(charThreadBuilt.stats.activeEntryCount, 4, '角色+剧情线 → 4 条（总控 + 1份共用SOLVE + 角色 + 剧情线）');
  eq(charThreadBuilt.messages.find(m => m.section === 'task_protocol').content.split('共享 SOLVE 算子说明').length - 1, 1, '共用 SOLVE 算子说明仅注入 1 次');

  const fullBuilt = buildUnifiedPostProcPromptMessages({
    activeModules: ['characters', 'threads', 'map', 'world', 'scene', 'illustration'],
    maintainWardrobe: true,
    promptEntries: baseEntries,
    promptConfig: { modelAdapter: 'none' },
    targetText: '第一段。\n\n第二段。',
    targetFloor: 3
  });
  eq(fullBuilt.stats.activeEntryCount, 9, '全模块+衣柜 → 9 条全部生效');

  /* pp_solve_ops 紧跟 pp_master 之后，且包含完整算子与 JSON 用例（不含纯变量串词） */
  eq([baseEntries[0].id, baseEntries[1].id], ['pp_master', 'pp_solve_ops'], '算子说明紧跟统一二次处理总控之后');
  for (const opName of ['$createEntity', '$set', '$inc', '$transfer', '$move', '$push', '$pull', '$unset', '$deleteEntity', '$group', '$valueOf', '```json']) {
    ok(DEFAULT_POSTPROC_SOLVE_OPS_PROMPT.includes(opName), 'SOLVE 算子说明包含：' + opName);
  }
  const opsNoWardrobe = getPostProcBuiltinPromptText('pp_solve_ops', { maintainWardrobe: false });
  const opsWithWardrobe = getPostProcBuiltinPromptText('pp_solve_ops', { maintainWardrobe: true });
  ok(opsNoWardrobe.includes('严禁写入 `visual`') && !opsNoWardrobe.includes('outfits.o_coat'), '未开衣柜时 pp_solve_ops 禁写 visual 且不含视觉简例');
  ok(opsWithWardrobe.includes('允许在 `solve_ops` 中写入 `characters.<id>.visual.*`') && opsWithWardrobe.includes('outfits.o_coat'), '开启衣柜时 pp_solve_ops 放行 visual/outfits 并附视觉简例');

  /* 禁用条目 + 自定义覆盖 + 自定义前置/后置条目 */
  const customEntries = baseEntries.map((e) => {
    if (e.id === 'pp_world') { return { ...e, enabled: false }; }
    if (e.id === 'pp_threads') { return { ...e, source: 'custom', content: 'CUSTOM_THREAD_RULE' }; }
    return e;
  });
  customEntries.unshift({ id: 'c_head', name: '自定义前置', role: 'system', position: 'head', scope: 'always', enabled: true, source: 'custom', content: 'CUSTOM_HEAD_ENTRY', builtin: false });
  customEntries.push({ id: 'c_tail', name: '自定义后置', role: 'user', position: 'tail', scope: 'always', enabled: true, source: 'custom', content: 'CUSTOM_TAIL_ENTRY', builtin: false });
  const customBuilt = buildUnifiedPostProcPromptMessages({
    activeModules: ['characters', 'threads', 'world'],
    promptEntries: customEntries,
    promptConfig: { modelAdapter: 'none' },
    targetText: '测试覆盖',
    targetFloor: 4
  });
  const customSys = customBuilt.messages.find(m => m.section === 'task_protocol').content;
  ok(!customSys.includes('世界维护'), '禁用条目不注入');
  ok(customSys.includes('CUSTOM_THREAD_RULE') && !customSys.includes('剧情线维护（`threads`'), 'custom 覆盖内置默认正文');
  ok(customBuilt.messages.some(m => m.section === 'extra_head' && m.content === 'CUSTOM_HEAD_ENTRY'), '自定义 head 条目按位注入');
  ok(customBuilt.messages.some(m => m.section === 'extra_tail' && m.content === 'CUSTOM_TAIL_ENTRY' && m.role === 'user'), '自定义 tail 条目按位与角色注入');

  /* rev-6（含 12 个插槽 + preset 引用 + pp_vars_task）平滑迁移到 rev-7 */
  const legacyRev6 = [
    { id: 'pp_adapter_head', name: '模型适配·顶', kind: 'slot', role: 'system', position: 'head', scope: 'always', enabled: true, separate: true, source: 'slot', presetId: '', content: '', builtin: true },
    { id: 'c_custom_head', name: '用户前置', role: 'system', position: 'head', scope: 'always', enabled: true, source: 'custom', content: 'KEEP_MY_HEAD', builtin: false },
    { id: 'pp_vars_task', name: '变量执行器总控', role: 'system', position: 'protocol', scope: 'vars_only', enabled: true, source: 'custom', content: 'MY_CUSTOM_MASTER', builtin: true },
    { id: 'pp_characters', name: '角色档案维护', role: 'system', position: 'protocol', scope: 'characters', enabled: true, source: 'preset', presetId: '3ef16a01-56ce-4c5a-ba6c-4310361bbdda', content: '', builtin: true },
    { id: 'pp_threads', name: '剧情线维护', role: 'system', position: 'protocol', scope: 'threads', enabled: false, source: 'custom', content: 'MY_CUSTOM_THREADS', builtin: true },
    { id: 'pp_chat_history', name: '聊天历史参考', kind: 'slot', role: 'user', position: 'protocol', scope: 'always', enabled: true, source: 'slot', presetId: '', content: '', builtin: true },
    { id: 'pp_adapter_tail', name: '模型适配·底', kind: 'slot', role: 'system', position: 'tail', scope: 'always', enabled: true, separate: true, source: 'slot', presetId: '', content: '', builtin: true }
  ];
  const mig7 = normPostProcPromptEntries(legacyRev6);
  eq(mig7.length, 10, 'rev-6 迁移剔除全部插槽 ID 并保留自定义前置，共 10 条（1 自定义 + 9 内置）');
  ok(!mig7.some(e => e.id === 'pp_adapter_head' || e.id === 'pp_chat_history' || e.id === 'pp_adapter_tail'), '插槽条目已被彻底清除');
  ok(mig7.some(e => e.id === 'c_custom_head' && e.content === 'KEEP_MY_HEAD'), '保留自定义附加前置条目');
  eq(mig7.find(e => e.id === 'pp_master')?.content, 'MY_CUSTOM_MASTER', '旧 pp_vars_task 自定义内容迁移至 pp_master');
  eq(mig7.find(e => e.id === 'pp_characters')?.source, 'builtin', '旧 source:preset 内置条目迁回 builtin 启用 v7 重写正文');
  eq([mig7.find(e => e.id === 'pp_threads')?.enabled, mig7.find(e => e.id === 'pp_threads')?.content], [false, 'MY_CUSTOM_THREADS'], '自定义内置条目与禁用状态无损保留');
  ok(typeof DEFAULT_POSTPROC_MASTER_PROMPT === 'string' && DEFAULT_POSTPROC_MASTER_PROMPT === DEFAULT_POSTPROC_VARS_TASK, 'DEFAULT_POSTPROC_VARS_TASK 为 DEFAULT_POSTPROC_MASTER_PROMPT 别名');
}

console.log('✓ 二次处理纯逻辑：' + count + ' 项通过');
