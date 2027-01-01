import assert from 'node:assert/strict';
import {
  parsePostProcJson, buildSolveOpsFromPostProc, formatImagetagBlock, insertImagetagsIntoText,
  detectPostProcModelAdapter, sanitizeIllustrationSolveOps, cleanChatMessageForPostProc,
  numberParagraphsForPostProc, buildIllustrationPromptMessages,
  DEFAULT_POSTPROC_TASK, DEFAULT_POSTPROC_WARDROBE_PROMPT, POSTPROC_DEFAULT_PROMPT_REV,
  extractCharSettingBlock, sanitizeMainNarrativeSolveOps,
  extractWorldThreadsBlocks, sanitizeMainWorldThreadOps,
  freezeImagetagOutfits
} from '../../src/scripts/_postproc-pure.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };

eq(extractWorldThreadsBlocks('<thinking><world_threads>草稿</world_threads></thinking><World_Threads >A</World_Threads ><world_threads>B'),
  ['A'], '只读正文中闭合的暗线块，允许大小写和空格');
const thread = sanitizeMainWorldThreadOps([
  { $set: { 'narrative.threads.a.title': '追查', 'narrative.threads.a.progress': '3' } },
  { $set: { 'narrative.threads.a': { progress: '错误', stage: '跟踪', status: 'ACTIVE' } } },
  { $set: { 'narrative.threads.__proto__.title': '错', '/narrative/threads/constructor': { title: '错' }, 'visual.threads.bad.title': '错' } },
  { $unset: ['narrative.threads.a.title'] }
]);
eq(thread.ops[0], { $set: { 'narrative.threads.a': { title: '追查' } } }, '分字段起步兼容没有父对象补建能力的旧内核');
eq(thread.touchedIds, ['a'], '禁止危险键和跨域写入');
eq(thread.expected.a, { title: '追查', progress: 3, stage: '跟踪', status: 'active' }, '坏进度不清空原值，也不影响其他字段');
const ordered = sanitizeMainWorldThreadOps({
  $inc: { 'narrative.threads.a.progress': 1 },
  $set: { 'narrative.threads.a.progress': 6, 'narrative.threads.a.maxSteps': 8 }
});
eq(ordered.expected.a, { maxSteps: 8, progress: 7 }, '同一对象按新上限计算进度，建档后再递增');

/* 容错解析 ```json 围栏 + 尾逗号 + 中文引号（v0.95 ShotSpec 含 background/lighting/composition + 3 键槽位 + 扁平叙事） */
const raw = '好的，结果如下：\n```json\n{"imagetags":[{"id":"i1","title":"雨夜推门","anchor":{"p":2,"quote":"雨夜推开木门"},"scene":"rain, tavern, night","background":"wooden tavern interior, wet window","lighting":"warm lantern light, cold blue rim","composition":"medium shot, doorway framing","size":"landscape","characters":[{"ref":"alice","name":"Alice","center":"b3","outfit":"o_cloak","add":["wet coat"],"remove":["scarf"],"prompt":"smiling, waving",}],}],"characters":[{"id":"alice","narrative":{"name":"爱丽丝","role":"核心","personality":{"surface":"冷静","speech":"简短"},"intimacy":{"attitude":"克制"}},"visual":{"name":"Alice","traits":{"hairColor":["silver hair"]},"defaultUc":["hat"]}}],}\n```';
const parsed = parsePostProcJson(raw);
eq(parsed.imagetags.length, 1);
eq(parsed.imagetags[0].title, '雨夜推门', '提取二次处理插图简名');
eq(parsed.imagetags[0].anchor, { p: 2, quote: '雨夜推开木门' });
eq(parsed.imagetags[0].background, 'wooden tavern interior, wet window', '提取拆分后的 background');
eq(parsed.imagetags[0].lighting, 'warm lantern light, cold blue rim', '提取拆分后的 lighting');
eq(parsed.imagetags[0].composition, 'medium shot, doorway framing', '提取 composition');
eq(parsed.imagetags[0].characters[0].center, { x: 0.3, y: 0.5 });
eq(parsed.imagetags[0].characters[0].outfit, 'o_cloak');
eq(parsed.imagetags[0].characters[0].add, ['wet coat']);
eq(parsed.imagetags[0].characters[0].remove, ['scarf']);
eq(parsed.characterOps.length, 1);
eq(parsed.characterOps[0].narrative.name, '爱丽丝');
eq(parsed.characterOps[0].visual.defaultUc, ['hat']);

/* 构造双域原子 $set 操作（保留旧字段，visual 无旧 base/wardrobe/outfits） */
const ops = buildSolveOpsFromPostProc({
  floorKey: 'f3_s0',
  imagetags: parsed.imagetags,
  characterOps: parsed.characterOps,
  includeImagetags: true,
  includeCharacters: true,
  existingNarrative: { alice: { name: '爱丽丝', background: '旧背景' } },
  existingVisual: { alice: { name: 'Alice', traits: { eyes: ['blue eyes'] }, defaultUc: ['lowres'] } }
});
eq(ops.length, 1);
const setMap = ops[0].$set;
eq(setMap['narrative.characters.alice'].background, '旧背景', '增量保留旧 narrative 字段');
eq(setMap['narrative.characters.alice'].personality.surface, '冷静');
eq(setMap['visual.characters.alice'].traits.hairColor, ['silver hair'], '增量合并 traits');
eq(setMap['visual.characters.alice'].defaultUc, ['hat'], 'defaultUc 保持字符串数组');
eq(setMap['imagetags.f3_s0'].items.length, 1);
ok(!JSON.stringify(setMap['narrative.characters.alice']).includes('silver hair'), 'narrative 域不含生图 tags');

/* 兜底直接改原文插入包裹符号（输出 Background:/Lighting:/Composition: 与 3 键管道） */
const block = formatImagetagBlock(parsed.imagetags[0], 'image###', '###');
ok(block.startsWith('image###') && block.endsWith('###'), '使用默认包裹符号 image###...###');
ok(block.includes('Background: wooden tavern interior, wet window'), '输出 Background:');
ok(block.includes('Lighting: warm lantern light, cold blue rim'), '输出 Lighting:');
ok(block.includes('Composition: medium shot, doorway framing'), '输出 Composition:');
ok(block.includes('|outfit:o_cloak') && block.includes('|+wet coat') && block.includes('|-scarf') && block.includes('|centers:b3'), '保留 3 键管道与多角色坐标语法');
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

/* SOLVE 原生算子安全白名单与容错展开 */
const san = sanitizeIllustrationSolveOps([
  { $group: [
    { $set: { 'visual.characters.lin': { name: '林月', traits: { hairColor: '1.4::silver hair::, long hair' }, narrativeHint: '冷静侦探' } } },
    { $push: { 'visual.characters.lin.traits.accessories': ['silver ring', 'mole under eye'] } },
    { $set: { 'imagetags.f1_s0': { items: [] } } },
    { $unset: ['visual.characters'] },
    { $inc: { 'visual.characters.lin.age': 1 } }
  ] }
], { existingNarrative: {} });
ok(san.ops.length === 3, '拍平 $group 并展开双元素 $push（1 条 $set + 2 条 $push）');
eq(san.ops[0].$set['visual.characters.lin'].traits.hairColor, ['1.4::silver hair::', 'long hair'], '权重感知拆词保留 1.4::silver hair::');
eq(san.ops[0].$set['narrative.characters.lin'].appearance, '冷静侦探', 'narrativeHint 自动写入最小叙事提示');
ok(!Object.prototype.hasOwnProperty.call(san.ops[0].$set['visual.characters.lin'], 'narrativeHint'), 'visual 域不含 narrativeHint');
eq(san.ops[1], { $push: { 'visual.characters.lin.traits.accessories': 'silver ring' } }, '数组 $push 拆为单元素操作 1');
eq(san.ops[2], { $push: { 'visual.characters.lin.traits.accessories': 'mole under eye' } }, '数组 $push 拆为单元素操作 2');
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
ok(offTask.includes('轻小说插图定位与 NSFW 配额法则') && offTask.includes('只要本轮规划 ≥ 2 帧'), '任务正文使用新版轻小说插图分镜提示词（配额法则 / 四档取景框）');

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
ok(POSTPROC_DEFAULT_PROMPT_REV === 7, 'POSTPROC_DEFAULT_PROMPT_REV = 7：同人优先、多形态分卡与词库查表升级');
ok(DEFAULT_POSTPROC_TASK.includes('characters[].outfit') && DEFAULT_POSTPROC_TASK.includes('anchor.p'), '新版任务提示词保留单楼多次换装逐帧绑定提醒');
ok(DEFAULT_POSTPROC_TASK.startsWith('### 插图分镜规范（NovelAI V5 · 顶层 `shouldDraw` / `imagetags`）'), '新版任务提示词首句正确');
for (const h of ['#### 轻小说插图定位与 NSFW 配额法则', '#### 构图节奏与轻小说画集色气语法', '#### 纯 NovelAI V5 语法与视口自洽规范', '#### 精准段落锚点']) { ok(DEFAULT_POSTPROC_TASK.includes(h), '新版任务提示词含章节：' + h); }
for (const k of ['人物即绝对视觉中心', '保留 1~2 张前期氛围', '允许插入至多 1 张场景氛围图', '尽量每张都保留角色脸部与鲜活表情', '`framing`', '`head`', '`upper`', '`cowboy`', '`full`', '`background`', '`lighting`', '`composition`', '美少女画集', '绝不滥用', 'ahegao', 'source#', 'remove', 'Text: ...', '-1.5::full body::', '4~12 字']) { ok(DEFAULT_POSTPROC_TASK.includes(k), '新版任务提示词含规则：' + k); }
ok(!DEFAULT_POSTPROC_TASK.includes('你是「NovelAI V5 电影感视觉分镜导演」') && !DEFAULT_POSTPROC_TASK.includes('严禁默认使用 `looking at viewer`'), '旧版默认任务提示词已完全替换');
ok(DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('topless') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('bare breasts') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('nipples') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('uc') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('保留反差配饰'), '默认衣柜管理提示词包含裸露部位标签、uc 排除与反差配饰保留规则');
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
  { $set: { 'visual.outfits.o_bunny': { name: '逆兔女郎', parts: { top: 'black velvet shrug' }, uc: [] } } }
]);
eq(outfitSan.ops[0].$set['visual.outfits.o_bunny'].id, 'o_bunny', 'visual.outfits.<id> 自动补齐对象内 id');

/* 主模型 <char_setting> 提取 + SOLVE 叙事域白名单 + 同名对齐视觉域 ID + 旧 Markdown 兼容 */
const mainReply = '<out_body><content>正文</content><appendix><char_setting>\n[{"$set":{"narrative.characters.lin_new":{"name":"林月","role":"侦探","tier":"核心","appearanceText":"银发"},"visual.characters.lin_new":{"nameTag":"bad"}}},{"$unset":["narrative.characters.ghost","visual.characters.alice"]}]\n</char_setting></appendix></out_body>';
const extractedCs = extractCharSettingBlock(mainReply);
ok(extractedCs.startsWith('[') && extractedCs.includes('lin_new'), 'extractCharSettingBlock 提取最后一个有效块');
const mainSan = sanitizeMainNarrativeSolveOps(extractedCs, {
  existingNarrative: {},
  existingVisual: { lin_yue: { name: '林月', aliases: ['月姐'] } }
});
eq(mainSan.ok, true);
eq(mainSan.touchedIds, ['lin_yue'], '按姓名与 existingVisual 对齐为同一个 id');
eq(mainSan.ops.length, 1, '仅保留合法叙事域 $set，拦截 visual.* 与不存在角色的 $unset');
eq(mainSan.ops[0].$set['narrative.characters.lin_yue'].role, '侦探');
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
  const frameParsed = parsePostProcJson(JSON.stringify({
    imagetags: [
      { id: 'f1', title: '头像', anchor: { p: 1, quote: '第一段' }, scene: '1girl', characters: [{ ref: 'a', framing: 'portrait', prompt: 'blushing' }] },
      { id: 'f2', title: '半身', anchor: { p: 2, quote: '第二段' }, scene: '1girl', characters: [{ ref: 'a', frame: '半身', prompt: 'smiling' }] },
      { id: 'f3', title: '非法', anchor: { p: 3, quote: '第三段' }, scene: '1girl', characters: [{ ref: 'a', framing: 'weird', prompt: 'standing' }] }
    ]
  }));
  eq(frameParsed.imagetags[0].characters[0].framing, 'head', 'framing 别名 portrait 规范化为 head');
  eq(frameParsed.imagetags[1].characters[0].framing, 'upper', 'frame 别名 半身 规范化为 upper');
  eq(frameParsed.imagetags[2].characters[0].framing, '', '非法 framing 归一化为空串');
  const piped = formatImagetagBlock({
    size: 'portrait',
    scene: '1girl, bedroom',
    background: 'dim bedroom, wooden floor',
    lighting: 'warm bedside lamp',
    characters: [{ ref: 'a', outfit: 'o_maid', framing: 'upper', add: ['wet'], remove: ['apron'], prompt: 'blushing', center: { x: 0.3, y: 0.5 } }]
  });
  ok(piped.includes('|ref:a') && piped.includes('|outfit:o_maid') && piped.includes('|frame:upper') && piped.includes('|+wet') && piped.includes('|-apron') && piped.includes('|centers:b3'), 'formatImagetagBlock 输出完整管道指令');
  ok(piped.includes('Background: dim bedroom, wooden floor') && piped.includes('Lighting: warm bedside lamp'), 'formatImagetagBlock 输出 Background/Lighting');
  eq(aliasParsed.imagetags[1].characters[0].outfit, 'o_swimsuit', 'outfit_id 规范化为 outfit');
}

/* sanitizeIllustrationSolveOps 切换 activeOutfitId 时自动清空旧 outfitOverride */
{
  const existingVis = {
    lin: { id: 'lin', activeOutfitId: 'o_uniform', outfitOverride: { add: ['sweat'], remove: ['ribbon'] } },
    keep: { id: 'keep', activeOutfitId: 'o_uniform', outfitOverride: { add: ['wet'], remove: [] } }
  };
  const swAuto = sanitizeIllustrationSolveOps([
    { $set: { 'visual.characters.lin.activeOutfitId': 'builtin-outfit-nude' } },
    { $set: { 'visual.characters.keep.activeOutfitId': 'o_uniform' } }
  ], { existingVisual: existingVis });
  ok(swAuto.ops.some(op => op.$set && op.$set['visual.characters.lin.outfitOverride'] && op.$set['visual.characters.lin.outfitOverride'].add.length === 0 && op.$set['visual.characters.lin.outfitOverride'].remove.length === 0), '切换 activeOutfitId 且未指定覆盖时自动清空旧 outfitOverride');
  ok(!swAuto.ops.some(op => op.$set && op.$set['visual.characters.keep.outfitOverride']), '未更换 activeOutfitId 时保留原 outfitOverride');

  const swExplicit = sanitizeIllustrationSolveOps([
    { $set: { 'visual.characters.lin': { activeOutfitId: 'o_swimsuit', outfitOverride: { add: ['goggles'], remove: [] } } } }
  ], { existingVisual: existingVis });
  ok(!swExplicit.ops.some(op => op.$set && op.$set['visual.characters.lin.outfitOverride']), '显式指定新 outfitOverride 时不追加清空算子');
  eq(swExplicit.ops[0].$set['visual.characters.lin'].outfitOverride.add, ['goggles'], '保留显式传入的新 outfitOverride');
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
    { id: 'f1', characters: [{ ref: 'lin', outfit: '水手服', prompt: 'p1' }] },
    { id: 'f2', characters: [{ ref: 'lin', outfit: 'o_swimsuit', prompt: 'p2' }] },
    { id: 'f3', characters: [{ ref: 'lin', outfit: '', prompt: 'p3' }] },
    { id: 'f4', characters: [{ ref: 'lin', outfit: '', remove: ['navy pleated skirt'], add: ['skirt lift'], prompt: 'p4' }] },
    { id: 'f5', characters: [{ ref: 'furina', outfit: '', prompt: 'p5' }] }
  ], { preVisualChars, postVisualChars, visualOutfits });

  eq(frozen[0].characters[0].outfit, 'o_uniform', '中文衣服名归一为 ID');
  eq(frozen[0].characters[0]._frozenOverride, { add: ['red ribbon'], remove: [] }, '前套衣服冻结 preChar.outfitOverride 到 _frozenOverride');
  eq(frozen[1].characters[0].outfit, 'o_swimsuit', '保留中途衣服 ID');
  eq(frozen[1].characters[0]._frozenOverride, { add: [], remove: [] }, '中途衣服隔离掉 pre/post 的 override');
  eq(frozen[2].characters[0].outfit, 'builtin-outfit-nude', '未填 outfit 的结尾帧冻结为 postActiveId');
  eq(frozen[2].characters[0]._frozenOverride, { add: ['sweat'], remove: [] }, '结尾帧冻结 postChar.outfitOverride');
  eq(frozen[3].characters[0].outfit, 'o_uniform', 'remove 命中旧衣服时将漏填 outfit 的帧救援回 preActiveId');
  eq(frozen[3].characters[0]._frozenOverride, { add: ['red ribbon'], remove: [] }, '救援帧携带 preChar.outfitOverride');
  eq(frozen[4].characters[0].outfit, '__fandom_default__', '同人默认常服冻结为 __fandom_default__');
  eq(frozen[4].characters[0]._frozenOverride, { add: [], remove: [] }, '同人默认常服冻结空 _frozenOverride');
}

/* 自然语言段（prose）：提示词规范、上下文透出、solve_ops 专属归一化/$push/$pull/$set */
{
  ok(DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('visual.characters.<id>.prose') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('visual.outfits.<id>.prose'), '衣柜提示词明确支持角色与衣服自然语言段 prose');
  ok(DEFAULT_POSTPROC_TASK.includes('视口外不省略 `outfit` 绑定'), '任务提示词包含泛化视口外不省略 outfit 绑定规则');

  const proseBuilt = buildIllustrationPromptMessages({
    allowModelSize: false,
    maintainWardrobe: true,
    chatCharacters: [{
      id: 'lin_yue',
      visual: {
        name: '林月',
        activeOutfitId: 'o_cloak',
        traits: { hairColor: ['silver hair'] },
        prose: [{ id: 'cp1', label: '机械翼', text: 'articulated brass wings, glowing at joints', weight: 1.3, zone: 'back' }]
      }
    }],
    chatOutfits: {
      o_cloak: {
        id: 'o_cloak',
        name: '红披风',
        parts: { outer: ['crimson cloak'] },
        prose: [{ id: 'op1', label: '肩扣', text: 'fastened with twin lion clasps, trailing gold chains', weight: 1.2, zone: 'upper' }]
      }
    },
    globalOutfits: [{
      id: 'builtin-outfit-nude',
      name: '全裸',
      parts: { dress: ['nude'] },
      prose: [{ label: '全裸无衣锁定', text: 'completely naked body', weight: 1.25 }]
    }],
    targetText: '林月转身。'
  });
  const payloadStr = proseBuilt.messages.find(m => m.section === 'payload').content;
  const protoStr = proseBuilt.messages.find(m => m.section === 'task_protocol').content;
  ok(payloadStr.includes('articulated brass wings') && payloadStr.includes('twin lion clasps') && payloadStr.includes('proseLabels'), 'reference_library 透出角色 prose、聊天衣服 prose 与全局衣服 proseLabels');
  ok(protoStr.includes('"prose"'), 'JSON schema 示例展示 prose 字段');

  const proseOps = sanitizeIllustrationSolveOps([
    {
      $set: {
        'visual.outfits.o_new': {
          name: '复合装甲',
          parts: { top: ['dark plate'] },
          prose: [{ label: '胸口徽章', text: '1.35::wearing "imperial" crest, woven with silver threads::', zone: 'upper' }]
        }
      }
    },
    {
      $push: {
        'visual.characters.legacy_c.prose': '1.2::a long scar across her left shoulder, faded near the collarbone::'
      }
    },
    {
      $push: {
        'visual.outfits.o_cloak.prose': { label: '链饰', text: 'thin silver chains draping from shoulder to waist', weight: 1.15, zone: 'upper' }
      }
    },
    {
      $pull: {
        'visual.characters.lin_yue.prose': '机械翼'
      }
    }
  ], {
    existingVisual: {
      legacy_c: { id: 'legacy_c', name: '旧角色' },
      lin_yue: { id: 'lin_yue', prose: [{ id: 'cp1', label: '机械翼', text: 'articulated brass wings, glowing at joints', weight: 1.3, zone: 'back' }] }
    },
    existingOutfits: {
      o_cloak: { id: 'o_cloak', prose: [{ id: 'op1', label: '肩扣', text: 'fastened with twin lion clasps', weight: 1.2, zone: 'upper' }] }
    }
  });
  eq(proseOps.ops[0].$set['visual.outfits.o_new'].prose[0].text, 'wearing imperial crest, woven with silver threads', '$set 规范化 prose 保留内部逗号并去除双引号');
  eq(proseOps.ops[0].$set['visual.outfits.o_new'].prose[0].weight, 1.35, '$set 自动从字符串抽离整段权重');
  eq(proseOps.ops[1].$set['visual.characters.legacy_c.prose'].length, 1, '旧角色无 prose 时 $push 自动转为确定性 $set');
  eq(proseOps.ops[1].$set['visual.characters.legacy_c.prose'][0].text, 'a long scar across her left shoulder, faded near the collarbone', '$push 绝不按逗号拆碎 prose');
  eq(proseOps.ops[2].$set['visual.outfits.o_cloak.prose'].length, 2, '已有 prose 的衣服 $push 合并为 2 段并转为 $set');
  eq(proseOps.ops[3].$set['visual.characters.lin_yue.prose'].length, 0, '$pull 支持按 label 精确移除 prose 段');
  ok(protoStr.includes('all|head|neck|upper|lower|back'), 'SOLVE 协议说明包含 6 档 prose zone');
  const neckOps = sanitizeIllustrationSolveOps([
    {
      $set: {
        'visual.outfits.o_choker': {
          name: '银项圈',
          parts: { accessories: ['silver choker'] },
          prose: [{ label: '颈链', text: 'a slender silver choker with a small sapphire drop', zone: 'NECK' }]
        }
      }
    }
  ], {});
  eq(neckOps.ops[0].$set['visual.outfits.o_choker'].prose[0].zone, 'neck', 'sanitizeIllustrationSolveOps 保留并小写化 neck 区域');
}

/* 回归：ds_glm 适配器尾部硬约束与默认衣柜提示词清理旧字段名残留并覆盖 background/lighting/composition */
{
  const dsBuilt = buildIllustrationPromptMessages({ activeModelName: 'deepseek-chat', targetText: '测试段。' });
  const dsTail = dsBuilt.messages.find(m => m.section === 'adapter_tail')?.content || '';
  for (const k of ['background', 'lighting', 'composition', 'add', 'remove']) {
    ok(dsTail.includes(k), 'ds_glm adapter_tail 包含字段：' + k);
  }
  ok(!dsTail.includes('tempAdd') && !dsTail.includes('tempRemove'), 'ds_glm adapter_tail 不含旧字段名 tempAdd/tempRemove');
  ok(!DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('tempAdd') && !DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('tempRemove'), 'DEFAULT_POSTPROC_WARDROBE_PROMPT 不含旧字段名 tempAdd/tempRemove');
}

/* 回归：同人优先判定、多形态分卡、双范例 JSON、solve_ops 自动纠偏 kind/下划线与 fandomTagHints 注入 */
{
  ok(DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('同人角色（优先判定') && DEFAULT_POSTPROC_WARDROBE_PROMPT.includes('多形态独立分卡'), '衣柜提示词包含同人优先与多形态独立分卡规则');
  ok(DEFAULT_POSTPROC_TASK.includes('未入库同人角色兜底与多形态防缝合'), '主任务提示词包含未入库同人兜底规则');
  const dualBuilt = buildIllustrationPromptMessages({
    allowModelSize: false,
    maintainWardrobe: true,
    fandomTagHints: [
      { nameTag: 'asada_shino', copyright: 'sword_art_online', zh: '朝田诗乃', notes: 'SAO现实形态：黑短发黑瞳半框眼镜' },
      { nameTag: 'sinon', copyright: 'sword art online', zh: '诗乃', notes: 'GGO虚拟形态：水蓝短发青瞳无眼镜' }
    ],
    targetText: '测试段。'
  });
  const dualTask = dualBuilt.messages.find(m => m.section === 'task_protocol').content;
  const dualPayload = dualBuilt.messages.find(m => m.section === 'payload').content;
  ok(dualTask.includes('"visual.characters.asuna_sao"') && dualTask.includes('"kind": "fandom"') && dualTask.includes('"kind": "oc"'), 'JSON 示例同时包含同人与原创两种建档范例');
  ok(dualPayload.includes('Danbooru 同人角色标准 Tag 词库候选') && dualPayload.includes('"nameTag":"asada shino"') && dualPayload.includes('"copyright":"sword art online"'), 'payload 注入规范化后的同人候选表');
  eq(dualBuilt.stats.fandomHintCount, 2, 'stats.fandomHintCount 统计候选条数');

  const noHintBuilt = buildIllustrationPromptMessages({ fandomTagHints: [], targetText: '纯原创段落。' });
  ok(!noHintBuilt.messages.find(m => m.section === 'payload').content.includes('Danbooru 同人角色标准 Tag 词库候选'), '无候选时不注入同人提示块');
  eq(noHintBuilt.stats.fandomHintCount, 0, '无候选时 fandomHintCount 为 0');

  const fandomSan = sanitizeIllustrationSolveOps([
    {
      $set: {
        'visual.characters.mis_asuna': {
          name: '亚丝娜',
          kind: 'oc',
          nameTag: 'Asuna_(Sword_Art_Online)',
          copyright: 'Sword_Art_Online',
          traits: { gender: ['girl'] }
        },
        'visual.characters.pure_oc': {
          name: '原创甲',
          kind: 'oc',
          nameTag: 'alice_oc',
          copyright: '',
          traits: { gender: ['girl'] }
        },
        'visual.characters.leaf_char.nameTag': 'Kafka_(Honkai:_Star_Rail)',
        'visual.characters.leaf_cp.copyright': 'Honkai:_Star_Rail'
      }
    }
  ], { existingVisual: { leaf_char: { kind: 'oc' }, leaf_cp: { kind: 'oc' } } });
  const asunaObj = fandomSan.ops.find(o => o.$set && o.$set['visual.characters.mis_asuna']).$set['visual.characters.mis_asuna'];
  eq([asunaObj.kind, asunaObj.nameTag, asunaObj.copyright], ['fandom', 'asuna (sword art online)', 'sword art online'], '误标 oc 且含 copyright/括号的角色自动纠偏为 fandom 并规范空格小写');
  const ocObj = fandomSan.ops.find(o => o.$set && o.$set['visual.characters.pure_oc']).$set['visual.characters.pure_oc'];
  eq([ocObj.kind, ocObj.nameTag], ['oc', 'alice_oc'], '纯原创无括号无 copyright 的自定义 nameTag 保持原样');
  const leafNameOp = fandomSan.ops.find(o => o.$set && o.$set['visual.characters.leaf_char.nameTag']).$set;
  eq([leafNameOp['visual.characters.leaf_char.nameTag'], leafNameOp['visual.characters.leaf_char.kind']], ['kafka (honkai: star rail)', 'fandom'], '叶子更新括号 nameTag 自动纠偏 kind 并规范化');
  const leafCpOp = fandomSan.ops.find(o => o.$set && o.$set['visual.characters.leaf_cp.copyright']).$set;
  eq([leafCpOp['visual.characters.leaf_cp.copyright'], leafCpOp['visual.characters.leaf_cp.kind']], ['honkai: star rail', 'fandom'], '叶子更新 copyright 自动纠偏 kind 并规范化');
}

console.log('✓ 二次处理纯逻辑：' + count + ' 项通过');
