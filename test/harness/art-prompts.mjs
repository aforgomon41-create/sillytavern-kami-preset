#!/usr/bin/env node
/**
 * 配图选项纯逻辑单测（离线，不需要酒馆，不请求生图）
 * 用法：node test/harness/art-prompts.mjs
 *
 * 覆盖 src/scripts/_nai-pure.js 的 frameArchiveTags 与 composeArtSelection：
 * expression / pose / action / gaze 归角色，camera 归构图，background / lighting 独立，
 * 清理冲突的默认值，同时保留角色特征、服装、自然语言与权重。
 */
import { frameArchiveTags, composeArtSelection } from '../../src/scripts/_nai-pure.js';

let pass = 0, fail = 0;
const bad = [];
function eq(actual, expect, label) {
  const same = Object.is(actual, expect) || JSON.stringify(actual) === JSON.stringify(expect);
  if (same) { pass++; return; }
  fail++;
  bad.push(label + '\n    期望：' + JSON.stringify(expect) + '\n    实际：' + JSON.stringify(actual));
}
function ok(cond, label) { eq(!!cond, true, label); }
function has(text, re, label) { ok(re.test(String(text)), label + '（实际：' + JSON.stringify(text) + '）'); }
function hasNot(text, re, label) { ok(!re.test(String(text)), label + '（实际：' + JSON.stringify(text) + '）'); }

// 取自 src/scripts/_image-service.js 的 archiveFrames[*][2]。
const FRAME = {
  avatar: 'portrait, close-up, face focus, centered, looking at viewer, simple background',
  bust: 'upper body, three-quarter view, relaxed pose, soft lighting, simple background',
  full: '1.3::full body::, standing, feet in frame, neutral pose, simple background, character reference sheet',
  scene: 'cinematic composition, medium shot, detailed background, atmospheric lighting'
};
const STUDIO_BG = 'simple background, solid background, studio backdrop, seamless backdrop';
const NIGHT_BG = 'rainy night, city street, wet pavement, puddles, shopfronts, overhead wires';

/* ── ① 四段拆分契约：不改输入、不碰手写 look/detail ── */
{
  eq(composeArtSelection(FRAME.full, {}), { composition: FRAME.full, character: '', background: '', lighting: '' }, '无选项时构图原样返回、其余为空');
  eq(composeArtSelection(FRAME.full, null), { composition: FRAME.full, character: '', background: '', lighting: '' }, 'picks 为 null 也安全');
  eq(composeArtSelection(FRAME.full, undefined).composition, FRAME.full, 'picks 省略不改构图');
  eq(composeArtSelection(FRAME.full, { expression: '   ', pose: '' }).composition, FRAME.full, '空白选项视为未选择');

  const picks = {
    expression: 'soft smile, relaxed eyes, closed mouth',
    pose: 'standing, relaxed posture, arms at sides',
    action: 'holding book, reading',
    gaze: 'looking at viewer, direct eye contact',
    camera: 'from above',
    background: 'night street, rain',
    lighting: 'moonlight',
    look: 'hand written look',
    detail: 'hand written detail',
    shotUc: 'bad composition',
    outfit: 'chat:coat'
  };
  const snapshot = JSON.stringify(picks);
  const r = composeArtSelection(FRAME.bust, picks);
  eq(JSON.stringify(picks), snapshot, '不修改传入的选项对象');
  eq(Object.keys(r).sort(), ['background', 'character', 'composition', 'lighting'], '只返回四段');
  eq(r.character, 'soft smile, relaxed eyes, closed mouth, standing, relaxed posture, arms at sides, holding book, reading, looking at viewer, direct eye contact', '表情、姿势、动作、视线依次合入角色');
  eq(r.composition, 'upper body, from above', '坐姿与夜景清掉冲突默认值后再追加镜头');
  eq(r.background, 'night street, rain', '背景选项原样单独返回');
  eq(r.lighting, 'moonlight', '光照选项原样单独返回');
  hasNot(JSON.stringify(r), /hand written look|hand written detail|bad composition|chat:coat/, '手写 look/detail、取景负面词与服装不进入四段');

  const objs = composeArtSelection(FRAME.avatar, { expression: { tags: 'soft smile' }, pose: ['sitting, legs crossed'] });
  eq(objs.character, 'soft smile, sitting, legs crossed', '兼容预设对象 { tags } 与数组写法');
}

/* ── ② 构图默认值清理：坐姿不站、夜景不白棚、视线不重复 ── */
{
  const sit = composeArtSelection(FRAME.full, { pose: 'sitting on bench, legs crossed, relaxed posture' });
  eq(sit.composition, '1.3::full body::, feet in frame, simple background', '坐姿移除 standing/neutral pose/参考表，保留全身画幅与脚入画');
  eq(sit.character, 'sitting on bench, legs crossed, relaxed posture', '所选坐姿完整进入角色段');

  const run = composeArtSelection(FRAME.full, { action: 'running, dynamic pose, motion blur' });
  eq(run.composition, '1.3::full body::, feet in frame, simple background', '动作同样清理默认站姿、中性姿势与参考表');
  eq(run.character, 'running, dynamic pose, motion blur', '动作进入角色段');

  const away = composeArtSelection(FRAME.avatar, { gaze: 'looking away' });
  eq(away.composition, 'portrait, close-up, face focus, centered, simple background', '选视线时移除默认 looking at viewer');
  eq(away.character, 'looking away', '视线进入角色段');

  const atViewer = composeArtSelection(FRAME.avatar, { gaze: 'looking at viewer' });
  eq(atViewer.composition, 'portrait, close-up, face focus, centered, simple background', '所选直视替换构图默认直视');
  eq(atViewer.character, 'looking at viewer', '直视只在角色段出现一次');

  const shy = composeArtSelection(FRAME.avatar, { expression: 'blush, shy smile, looking away' });
  eq(shy.composition, 'portrait, close-up, face focus, centered, simple background', '表情自带看别处时移除构图默认直视');
  eq(shy.character, 'blush, shy smile, looking away', '未显式选视线时保留表情自带视线');

  const plain = composeArtSelection(FRAME.avatar, { expression: 'soft smile' });
  eq(plain.composition, FRAME.avatar, '普通表情与直视不冲突时不误删 looking at viewer');

  const night = composeArtSelection(FRAME.bust, { background: NIGHT_BG });
  eq(night.composition, 'upper body, three-quarter view, relaxed pose', '夜景背景移除 simple background 与默认 soft lighting');
  eq(night.background, NIGHT_BG, '夜景背景原样返回');
  eq(night.lighting, '', '未选光照时 lighting 为空');
  hasNot(night.composition, /simple background|soft lighting/, '夜景结果没有白棚默认值');

  const studio = composeArtSelection(FRAME.bust, { background: STUDIO_BG });
  eq(studio.composition, 'upper body, three-quarter view, relaxed pose, soft lighting', '纯色影棚替换默认 simple background，但保留兼容的柔光');
  eq(studio.background, STUDIO_BG, '影棚背景原样返回');

  const full = composeArtSelection(FRAME.bust, { pose: 'sitting on bench', background: NIGHT_BG, lighting: 'moonlight, cool blue shadows' });
  eq(full.composition, 'upper body', '坐姿+夜景+月光清掉冲突的构图默认值');
  eq(full.character, 'sitting on bench', '坐姿保留在角色段');
  eq(full.lighting, 'moonlight, cool blue shadows', '光照原样单独返回');

  const moon = composeArtSelection(FRAME.avatar, { lighting: 'moonlight, cool blue shadows' });
  eq(moon.composition, 'portrait, close-up, face focus, centered, looking at viewer', '月光移除 simple background 默认值，不动镜头与视线');
  const soft = composeArtSelection(FRAME.avatar, { lighting: 'soft lighting, diffused light, even illumination' });
  eq(soft.composition, FRAME.avatar, '棚拍柔光与 simple background 兼容时保留背景');
  const sun = composeArtSelection(FRAME.avatar, { lighting: 'afternoon sunlight, warm sunlight, sunbeams, soft shadows' });
  hasNot(sun.composition, /simple background/, '自然日光移除 simple background，避免白棚');
  eq(sun.lighting, 'afternoon sunlight, warm sunlight, sunbeams, soft shadows', '自然光原样返回');

  const sceneBg = composeArtSelection(FRAME.scene, { background: NIGHT_BG, lighting: 'moonlight' });
  eq(sceneBg.composition, 'cinematic composition, medium shot', '场景默认的 detailed background 与 atmospheric lighting 被替换');
  const sceneLight = composeArtSelection(FRAME.scene, { lighting: 'moonlight' });
  eq(sceneLight.composition, 'cinematic composition, medium shot, detailed background', '仅选光照时保留 detailed background，移除 atmospheric lighting');

  const weighted = composeArtSelection('1.2::standing, smile, silver hair::, 1.3::full body::, looking at viewer, simple background, character reference sheet', {
    expression: 'soft smile', pose: 'sitting', camera: 'from above, close-up', background: 'night street'
  });
  eq(weighted.composition, '1.2::silver hair::, from above, close-up', '权重组逐项清理并保留外层权重，close-up 取代 full body');

  const expressionTop = composeArtSelection('soft smile, standing, simple background', { expression: 'angry' });
  eq(expressionTop.composition, 'standing, simple background', '构图里的旧表情也会被显式表情替换');
}

/* ── ③ 镜头：景别、朝向与构图各自替换冲突默认值 ── */
{
  eq(composeArtSelection(FRAME.bust, { camera: 'close-up' }).composition,
    'three-quarter view, relaxed pose, soft lighting, simple background, close-up',
    '镜头改景别时移除 upper body，保留不冲突的朝向');
  const full = composeArtSelection(FRAME.full, { camera: 'from above, full body' });
  eq(full.composition, 'standing, neutral pose, simple background, from above, full body', '镜头带 full body 时替换带权重的默认全身与 feet in frame');
  const above = composeArtSelection(FRAME.avatar, { camera: 'from above, high angle, downward camera angle' });
  eq(above.composition, 'portrait, close-up, face focus, centered, looking at viewer, simple background, from above, high angle, downward camera angle', '俯拍只追加角度，不误删特写机位与直视');
  const behind = composeArtSelection(FRAME.avatar, { camera: 'from behind, back view, rear view' });
  eq(behind.composition, 'portrait, close-up, face focus, centered, simple background, from behind, back view, rear view', '背面镜头替换默认 looking at viewer');
  const thirds = composeArtSelection(FRAME.avatar, { camera: 'rule of thirds, off-center composition, subject to one side, negative space' });
  eq(thirds.composition, 'portrait, close-up, face focus, looking at viewer, simple background, rule of thirds, off-center composition, subject to one side, negative space', '三分构图替换 centered');
  const eye = composeArtSelection(FRAME.bust, { camera: 'eye-level shot, straight-on angle, level camera' });
  eq(eye.composition, 'upper body, relaxed pose, soft lighting, simple background, eye-level shot, straight-on angle, level camera', '平视镜头替换 three-quarter view，保留 upper body');
  const dup = composeArtSelection('centered, looking at viewer', { camera: 'from above, centered' });
  eq(dup.composition, 'looking at viewer, from above, centered', '镜头与构图不产生重复居中');
}

/* ── ④ 姿势与动作互斥：奔跑不能同时坐下 ── */
{
  const run = composeArtSelection(FRAME.full, {
    pose: 'sitting on bench, legs crossed, relaxed posture',
    action: 'running, dynamic pose, motion blur'
  });
  eq(run.character, 'running, dynamic pose, motion blur', '奔跑动作移除冲突的坐姿、跷腿与放松姿态');
  hasNot(run.character, /sitting|legs crossed|relaxed posture/, '角色段不再同时要求坐下');

  const catalog = composeArtSelection(FRAME.full, {
    pose: 'sitting on bench, legs crossed, relaxed posture',
    action: 'running, mid-run, leaning forward, arms bent, legs in stride'
  });
  eq(catalog.character, 'running, mid-run, leaning forward, arms bent, legs in stride', '图鉴“坐在长椅上”与“奔跑”不叠加');

  const hug = composeArtSelection(FRAME.full, { pose: 'sitting, hugging own knees, knees up, arms around legs', action: 'running, mid-run' });
  eq(hug.character, 'running, mid-run', '抱膝坐的坐姿词随奔跑动作一起移除');

  const standing = composeArtSelection(FRAME.full, { pose: 'standing, relaxed posture, arms at sides', action: 'running' });
  eq(standing.character, 'running', '奔跑移除默认站姿与放松姿态');

  const reading = composeArtSelection(FRAME.full, { pose: 'sitting on bench, legs crossed, relaxed posture', action: 'holding book, reading' });
  eq(reading.character, 'sitting on bench, legs crossed, relaxed posture, holding book, reading', '坐姿与不冲突的阅读动作可以共存');

  const walking = composeArtSelection(FRAME.full, { pose: 'standing, arms at sides', action: 'walking, walking forward, mid-stride' });
  eq(walking.character, 'arms at sides, walking, walking forward, mid-stride', '走路动作移除站姿但保留不冲突的手臂自然下垂');

  const seated = composeArtSelection(FRAME.full, { pose: 'standing, arms at sides', action: 'seated on swing' });
  eq(seated.character, 'arms at sides, seated on swing', '坐下动作移除站姿，保留不冲突的手臂姿态');

  const arms = composeArtSelection(FRAME.full, { pose: 'crossed arms, arms folded', action: 'running' });
  eq(arms.character, 'crossed arms, arms folded, running', '不含核心姿势词的手臂姿态在奔跑时保留');

  const weighted = composeArtSelection(FRAME.full, { pose: '1.2::sitting on bench, holding book::, relaxed posture', action: 'running, dynamic pose' });
  eq(weighted.character, '1.2::holding book::, running, dynamic pose', '冲突姿势在权重组内逐项移除，保留权重与其余动作');

  const zh = composeArtSelection(FRAME.full, { pose: '坐姿, 放松姿势', action: '奔跑' });
  eq(zh.character, '奔跑', '中文坐姿/奔跑同样互斥');
}

/* ── ⑤ 明确视线替换选项自带的其他视线并去重 ── */
{
  const r = composeArtSelection(FRAME.bust, {
    expression: 'blush, shy smile, looking away',
    pose: 'facing viewer, looking at viewer',
    gaze: 'looking at viewer'
  });
  eq(r.composition, 'upper body, soft lighting, simple background', '显式直视清掉构图默认直视与姿势相关的朝向默认值');
  eq(r.character, 'blush, shy smile, facing viewer, looking at viewer', '显式视线替换表情与姿势里的其他 looking，且不重复');
  hasNot(r.character, /looking away/, '表情里自带的 looking away 被显式视线替换');
  eq((r.character.match(/looking at viewer/g) || []).length, 1, 'looking at viewer 只出现一次');

  const closed = composeArtSelection(FRAME.avatar, { expression: 'laughing, happy, closed eyes, open mouth', gaze: 'looking at viewer' });
  eq(closed.character, 'laughing, happy, open mouth, looking at viewer', '显式睁眼视线替换闭眼表情');
  hasNot(closed.composition, /looking at viewer/, '闭眼表情触发移除构图默认直视');

  const eyesClosed = composeArtSelection(FRAME.avatar, { expression: 'laughing, happy, closed eyes, open mouth', gaze: 'closed eyes' });
  eq(eyesClosed.character, 'laughing, happy, open mouth, closed eyes', '显式闭眼视线去重后只保留一次');
  hasNot(eyesClosed.composition, /looking at viewer/, '显式闭眼移除构图默认直视');

  const read = composeArtSelection(FRAME.bust, { pose: 'holding book, reading, looking down', gaze: 'looking at viewer' });
  eq(read.character, 'holding book, reading, looking at viewer', '显式视线替换持书姿势自带的 looking down，保留其余动作');

  const weighted = composeArtSelection(FRAME.avatar, { expression: '1.2::shy smile, looking away::', gaze: 'looking at viewer' });
  eq(weighted.character, '1.2::shy smile::, looking at viewer', '视线替换后保留表情外层权重');

  const far = composeArtSelection(FRAME.avatar, { expression: 'soft smile', pose: 'over the shoulder, head turned back, torso twisted', gaze: 'looking out window, gazing outside, distant gaze' });
  eq(far.character, 'soft smile, over the shoulder, head turned back, torso twisted, looking out window, gazing outside, distant gaze', '图鉴“看向窗外”整组进入角色段');
  hasNot(far.composition, /looking at viewer/, '看向窗外替换构图默认直视');
}

/* ── ⑥ frameArchiveTags：保留特征、服装、自然语言与权重 ── */
const PERSON = {
  traits: {
    hairColor: ['1.4::silver hair::'],
    eyes: ['amber eyes', 'sharp eyes'],
    face: ['freckles']
  }
};
const same = (text) => ({ prompt: text });
const LOOK = '1boy, 1.4::silver hair::, amber eyes, sharp eyes, freckles, dark skin, standing, neutral pose, crossed arms, holding book, frown, gentle neutral expression, looking at viewer, looking away, closed eyes, from above, close-up, soft studio lighting, simple background, white background, character reference sheet, blue coat, black boots, a hand-stitched collar with tiny silver buttons, she is standing by the window, looking at viewer with a soft smile, 1.2::flowing scarf::';
const ALL_PICKS = {
  expression: 'soft smile, relaxed eyes, closed mouth',
  pose: 'sitting on bench, legs crossed, relaxed posture',
  action: 'reading a book',
  gaze: 'looking down',
  camera: 'from above',
  lighting: 'moonlight',
  background: 'night street'
};
{
  eq(frameArchiveTags('x', 'expression', PERSON, same('x'), same('x'), ALL_PICKS), { prompt: 'x', removed: [] }, '不支持的取景类型原样返回');
  const sameRef = same('orig');
  eq(frameArchiveTags('standing, wolf ears, blue coat', 'full', PERSON, sameRef, sameRef), { prompt: 'standing, wolf ears, blue coat', removed: [] }, '没选配图选项时全身外貌原样返回');
  eq(frameArchiveTags('standing, wolf ears, blue coat', 'full', PERSON, sameRef, sameRef, { look: '手写外貌', detail: '手写补充' }), { prompt: 'standing, wolf ears, blue coat', removed: [] }, '只有手写 look/detail 时等同无选项');

  const keep = same('orig');
  const mega = frameArchiveTags(LOOK, 'full', PERSON, keep, keep, ALL_PICKS);
  eq(mega.prompt, '1boy, 1.4::silver hair::, amber eyes, sharp eyes, freckles, dark skin, blue coat, black boots, a hand-stitched collar with tiny silver buttons, she is standing by the window, looking at viewer with a soft smile, 1.2::flowing scarf::', '七组选项移除默认词，保留角色特征、服装、自然语言与权重');
  eq(mega.removed, ['standing', 'neutral pose', 'crossed arms', 'holding book', 'frown', 'gentle neutral expression', 'looking at viewer', 'looking away', 'closed eyes', 'from above', 'close-up', 'soft studio lighting', 'simple background', 'white background', 'character reference sheet'], '被移除的词逐项列出，顺序稳定');
  ok(LOOK.includes('she is standing by the window') && mega.prompt.includes('she is standing by the window'), '自然语言长句不因包含 standing/looking 而被裁掉');

  // 旧版三类选项保持原行为。
  const legacy = frameArchiveTags('standing, frown, looking at viewer, simple background, blue coat, silver hair', 'full', PERSON, same('o'), same('o'), {
    expression: 'smile, wink', pose: 'sitting, crossed legs', background: 'night street'
  });
  eq(legacy.prompt, 'blue coat, silver hair', '旧版表情/姿势/背景选项继续移除旧默认值');

  // 旧的头像裁剪行为（无选项）不受影响。
  const avatar = frameArchiveTags('silver hair, standing, tall, black boots, blue coat, blue eyes', 'avatar', PERSON, same('o'), same('o'));
  eq(avatar.prompt, 'silver hair, blue coat, blue eyes', '头像无选项时仍裁掉站姿、身高、鞋靴并保留发色/服装/眼睛');
  eq(avatar.removed, ['standing', 'tall', 'black boots'], '头像裁剪记录被移除的词');

  // 表情选项：旧表情清理，不误删常驻眼型，也不因普通表情改动视线。
  const exprPlain = frameArchiveTags('frown, looking at viewer, blue coat', 'full', PERSON, same('o'), same('o'), { expression: 'soft smile' });
  eq(exprPlain.prompt, 'looking at viewer, blue coat', '普通表情只移除旧表情，保留默认视线');
  const exprGaze = frameArchiveTags('frown, looking at viewer, blue coat', 'full', PERSON, same('o'), same('o'), { expression: 'blush, shy smile, looking away' });
  eq(exprGaze.prompt, 'blue coat', '表情自带 looking away 时同时移除旧表情与默认直视');
  const sharp = frameArchiveTags('sharp eyes, frown, gentle neutral expression, blue coat', 'full', { traits: { eyes: ['sharp eyes'] } }, same('o'), same('o'), { expression: 'soft smile' });
  eq(sharp.prompt, 'sharp eyes, blue coat', 'eyes 特征 sharp eyes 与服装保留，extra 里的默认表情被移除');
  const eyeTrait = frameArchiveTags('closed eyes, standing, smile, blue coat', 'full', { traits: { eyes: ['closed eyes'] } }, same('o'), same('o'), { expression: 'laughing', pose: 'sitting' });
  eq(eyeTrait.prompt, 'closed eyes, blue coat', 'eyes 里的常驻闭眼特征不被表情/姿势清理误删');

  // 姿势/动作：移除站坐姿、手臂姿势与旧视线，但只选姿势时保留闭眼表情。
  const poseOnly = frameArchiveTags('closed eyes, standing, looking at viewer, blue coat, sharp eyes', 'full', PERSON, same('o'), same('o'), { pose: 'sitting' });
  eq(poseOnly.prompt, 'closed eyes, blue coat, sharp eyes', '只选姿势移除站姿与直视，保留闭眼与常驻特征');

  // 视线：显式视线替换闭眼与默认视线，但不改朝向/镜头/服装。
  const gaze = frameArchiveTags('closed eyes, looking at viewer, facing viewer, profile, from above, blue coat, sharp eyes', 'full', PERSON, same('o'), same('o'), { gaze: 'looking away' });
  eq(gaze.prompt, 'facing viewer, profile, from above, blue coat, sharp eyes', '视线选项移除闭眼与旧视线，保留朝向、镜头、服装和特征');

  // 镜头：选了镜头就移除旧镜头词；背面镜头额外移除旧直视。
  const camAbove = frameArchiveTags('from above, high angle, looking at viewer, facing viewer, close-up, blue coat', 'full', PERSON, same('o'), same('o'), { camera: 'from above' });
  eq(camAbove.prompt, 'looking at viewer, blue coat', '俯拍镜头移除旧镜头词，不删除直视视线');
  const camBehind = frameArchiveTags('from above, looking at viewer, facing viewer, close-up, blue coat', 'full', PERSON, same('o'), same('o'), { camera: 'from behind' });
  eq(camBehind.prompt, 'blue coat', '背面镜头额外移除旧直视与正面朝向');

  // 光照与背景：夜景去白棚，棚拍背景保留兼容的旧光照。
  const moon = frameArchiveTags('simple background, white background, soft studio lighting, blue coat', 'full', PERSON, same('o'), same('o'), { lighting: 'moonlight' });
  eq(moon.prompt, 'blue coat', '月光移除白棚背景与棚拍光');
  const soft = frameArchiveTags('simple background, white background, soft studio lighting, blue coat', 'full', PERSON, same('o'), same('o'), { lighting: 'soft lighting, diffused light' });
  eq(soft.prompt, 'simple background, white background, blue coat', '棚拍柔光保留 compatible 的纯色背景');
  const bgStudio = frameArchiveTags('simple background, white background, soft studio lighting, blue coat', 'full', PERSON, same('o'), same('o'), { background: STUDIO_BG });
  eq(bgStudio.prompt, 'soft studio lighting, blue coat', '纯色影棚替换旧背景但保留兼容的旧棚光');
  const bgNight = frameArchiveTags('simple background, white background, soft studio lighting, blue coat', 'full', PERSON, same('o'), same('o'), { background: 'rainy night, city street' });
  eq(bgNight.prompt, 'blue coat', '夜景背景移除旧背景与旧棚光');

  // 权重与嵌套权重：冲突项逐项去掉，外层权重和其余标签保留。
  const weighted = frameArchiveTags('1.2::smile, silver hair::, {looking at viewer, blue coat}, 1.3::smile::', 'full', PERSON, same('o'), same('o'), { expression: 'soft smile', gaze: 'looking away' });
  eq(weighted.prompt, '1.2::silver hair::, {blue coat}', '权重与花括号包裹的其余标签保留');
  eq(weighted.removed, ['smile', 'looking at viewer', '1.3::smile::'], '权重内被移除的词也记录');

  // 整词标签照常替换，包含相同单词的自然语言长句保留。
  const prose = frameArchiveTags('A quiet morning, looking at viewer, looking at viewer with a soft smile, silver hair', 'full', PERSON, same('o'), same('o'), { expression: 'soft smile', gaze: 'looking away' });
  eq(prose.prompt, 'A quiet morning, looking at viewer with a soft smile, silver hair', '整词标签与自然语言长句区别对待，长句保留');
}

if (fail) {
  console.error('✗ 配图提示词纯逻辑：' + pass + ' 项通过，' + fail + ' 项失败');
  for (const item of bad) { console.error('  - ' + item); }
  process.exitCode = 1;
} else {
  console.log('✓ 配图提示词纯逻辑：' + pass + ' 项通过');
}
