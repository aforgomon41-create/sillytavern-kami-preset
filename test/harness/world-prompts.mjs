/* ============================================================
 * 🌍 世界推演 / 角色维护 / 场外故事 / 知情留存 · 静态契约离线自测
 * ------------------------------------------------------------
 * 用法：node test/harness/world-prompts.mjs
 * 只读 src/preset.base.json 与 src/scripts 下已落盘的源码，不联网、不启动酒馆。
 * 覆盖：
 *   A. 原 identifier 复用；主条目关闭后没有孤立推演指令（用顺序宏渲染模拟发送）
 *   B. 角色存档新字段、单向关系、知情来源、秘密、玩家角色不代写、评级动态升降
 *   C. 世界推演按 <world_dispatch> 派发；环境事件范围/关联/visibility；冲突回流；
 *      <offstage> 简述格式与篇幅；无聊值单独 $inc
 *   D. 推进速度 kami_pace；小总结/大总结额外 40–80 token 知情与传闻；大总结不丢后处理块
 *   E. 标签（_tags-pure）、断点续写（_resume-pure）、清八股（_slop-clean）、
 *      楼层隐藏/旧楼层压缩正则（markdownOnly / promptOnly，原文不动）
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAG_SPECS, repairTags, tokenize } from '../../src/scripts/_tags-pure.js';
import { analyzeTruncation, stitchResumedOutput, buildResumeInstruction } from '../../src/scripts/_resume-pure.js';
import { cleanSlopText } from '../../src/scripts/_slop-clean.js';
import { parseSummaryResponse, assembleBlockText, SUMMARY_SCHEMA, clipFloorForSummary } from '../../src/scripts/_summarize-pure.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRESET = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'preset.base.json'), 'utf8'));
const TOOLBOX = fs.readFileSync(path.join(ROOT, 'src', 'scripts', '60-工具箱.js'), 'utf8');
const ORDER = PRESET.prompt_order.find(o => o.character_id === 100001) || PRESET.prompt_order[0];
const PROMPT = {};
for (const p of PRESET.prompts) { PROMPT[p.identifier] = p; }
const REGEX = {};
for (const r of PRESET.extensions.regex_scripts) { REGEX[r.id] = r; }

const CHAR_ID = '3ef16a01-56ce-4c5a-ba6c-4310361bbdda';
const CHAR_MAINT_ID = 'b4d90a34-14e3-41ed-b13a-69e573fcb60e';
const WORLD_ID = 'prompt_kami_world_threads_task';
const WORLD_THINK_ID = 'prompt_kami_world_threads_think';
const SUMMARY_ID = '3fd5251a-b51b-4fc2-a4a8-fbb955faa527';
const PACE_FAST = 'prompt_1788958152723_dnu95j3';
const PACE_NORMAL = 'prompt_1788957850425_qlibl5z';
const PACE_SLOW = 'prompt_1788958211748_jr6lsvp';
const HIDE_REGEX_ID = 'f5147dee-4011-411a-86ae-dbf05b7269ba';
const ROLL_REGEX_ID = '0c74198f-1acc-43e3-8d88-d776d7242b89';

let pass = 0, bad = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  [通过] ' + name); }
  else { bad++; console.log('  [失败] ' + name + (detail === undefined ? '' : '  →  ' + detail)); }
}
function eq(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  ok(name, a === e, '实际 ' + a + ' / 期望 ' + e);
}

/* ───────── 顺序宏渲染：只认姜饼会用到的 trim / setvar / getvar / 注释 ───────── */
/* setvar 值里若嵌了 }} 会提前截断——这和酒馆宏拼接的风险一致，所以测试也这样走真路径。 */
const TOKEN_RE = /\{\{(?:trim|setvar::([^:}\r\n]+)::([\s\S]*?)|getvar::([^}\r\n]+))\}\}/g;
function stripComments(text) {
  return String(text || '').replace(/\{\{\/\/[\s\S]*?\}\}/g, '');
}
function expandText(text, vars) {
  const src = stripComments(text);
  let out = '', last = 0, m;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(src)) !== null) {
    out += src.slice(last, m.index);
    last = TOKEN_RE.lastIndex;
    if (m[1] !== undefined) { vars[m[1].trim()] = m[2]; }
    else if (m[3] !== undefined) {
      const name = m[3].trim();
      out += (vars[name] === undefined ? '' : vars[name]);
    }
  }
  out += src.slice(last);
  return out;
}
function renderPreset(overrides) {
  const vars = {};
  const parts = [];
  for (const item of ORDER.order) {
    let on = !!item.enabled;
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, item.identifier)) { on = !!overrides[item.identifier]; }
    if (!on) { continue; }
    const entry = PROMPT[item.identifier];
    if (!entry) { continue; }
    const text = expandText(entry.content || '', vars);
    if (text.trim()) { parts.push(text); }
  }
  return { text: parts.join('\n'), vars };
}
function singleRender(id) {
  const vars = {};
  const text = expandText(PROMPT[id].content || '', vars);
  return { text, vars };
}

function compileRegex(script) {
  const raw = String(script.findRegex || '');
  if (raw.charAt(0) !== '/') { return new RegExp(raw); }
  const end = raw.lastIndexOf('/');
  return new RegExp(raw.slice(1, end), raw.slice(end + 1));
}


const char=PROMPT[CHAR_ID].content, world=PROMPT[WORLD_ID].content;
ok('世界推演复用原入口',PROMPT[WORLD_ID].name==='⏳ 世界推演' && PROMPT[WORLD_THINK_ID].name==='⏳ 世界推演核对');
ok('玩家唯一与独立状态', ['present','location','action','plan','玩家角色唯一','升降','availability','personality','intimacy','memories'].every(v=>char.includes(v)));
ok('独立认知与秘密不等于共同知情',['relations','attitude','knowledge','source','听闻','推测','误信','secrets','不自动互写'].every(v=>char.includes(v)));
ok('环境事件的传播和主角知情单独标记',['scope','visibility','links','广泛公开','环境事件','world_dispatch','offstage'].every(v=>world.includes(v)));
ok('关闭推理核对不影响任务',!renderPreset({[CHAR_MAINT_ID]:false,[WORLD_THINK_ID]:false}).vars.genesis_char && !renderPreset({[WORLD_THINK_ID]:false}).vars.world_threads_think);
ok('关闭主条目后不再要求存档',!renderPreset({[CHAR_ID]:false,[WORLD_ID]:false}).text.includes('<char_maintenance_task>') && !renderPreset({[WORLD_ID]:false}).text.includes('<world_threads_task>'));
ok('示例均为能解析的 JSON 数组',[char,world].every(t=>Array.isArray(JSON.parse(t.match(/<(?:char_setting|world_threads)>(.+?)<\//)[1]))));
/* ═════════════════════ D. 推进速度与大小总结的知情留存 ═════════════════════ */
console.log('\n=== D. 推进速度与大小总结 ===');
{
  ok('D1 快速推进内置 {{setvar::kami_pace::1.5}}', PROMPT[PACE_FAST].content.includes('{{setvar::kami_pace::1.5}}'));
  ok('D2 详略得当内置 {{setvar::kami_pace::1}}', PROMPT[PACE_NORMAL].content.includes('{{setvar::kami_pace::1}}'));
  ok('D3 慢速推进内置 {{setvar::kami_pace::0.5}}', PROMPT[PACE_SLOW].content.includes('{{setvar::kami_pace::0.5}}'));
  ok('D4 清空变量同步清空 kami_pace / genesis_char / world_threads_think', ['kami_pace', 'genesis_char', 'world_threads_think'].every(k => PROMPT['prompt_1788364022825_s7ebevr'].content.includes('{{setvar::' + k + '::}}')));
  for (const [id, want] of [[PACE_FAST, '1.5'], [PACE_NORMAL, '1'], [PACE_SLOW, '0.5']]) {
    const m = /setvar::kami_pace::([.\d]+)/.exec(PROMPT[id].content);
    eq('D4b 推进速度可被 worldPace 正则提取为 ' + want, m && m[1], want);
  }
  eq('D5 默认仅详略得当开启时渲染变量 kami_pace = 1', renderPreset().vars.kami_pace, '1');
  eq('D6 仅快速推进开启时渲染变量 kami_pace = 1.5', renderPreset({ [PACE_FAST]: true, [PACE_NORMAL]: false }).vars.kami_pace, '1.5');
  eq('D7 仅慢速推进开启时渲染变量 kami_pace = 0.5', renderPreset({ [PACE_SLOW]: true, [PACE_NORMAL]: false }).vars.kami_pace, '0.5');
  eq('D8 三条速度全关时 kami_pace 被清空', renderPreset({ [PACE_NORMAL]: false }).vars.kami_pace, '');

  const small = PROMPT[SUMMARY_ID].content;
  ok('D9 小总结保留原 120–160 token 主体', small.includes('120–160 token'));
  ok('小总结仅有场外故事时追加篇幅，保留信息差',['无则省略','40–80 token','来源','谎言','误信'].every(v=>small.includes(v)));
  ok('D13 小总结不把场外/未公开幕后信息写成主角已知', small.includes('场外故事和未公开的幕后信息只能按其角色来源记录，不得写成主角已知'));
  ok('D14 小总结仍复用 <summary> 起止宏，不新加必须标签', small.includes('{{getvar::summary_start}}') && small.includes('{{getvar::summary_end}}'));

  ok('D15 大总结默认任务要求 changes 追加「知情与传闻：」条目', TOOLBOX.includes('再**另加** 1 到 3 条以「知情与传闻：」开头的条目'));
  ok('D16 大总结明确额外 40 到 80 token 与来源/认知状态', TOOLBOX.includes('合计约 40 到 80 token') && TOOLBOX.includes('来源与获知途径、认知状态（确认/听闻/推测/误信）'));
  ok('D17 大总结不把 <offstage> 当格式残留丢弃，但不算主角已见已知', TOOLBOX.includes('但 <summary> 里的「知情与传闻」与 <offstage> 里的场外经过都属于摘要材料，不能当格式残留丢弃') && TOOLBOX.includes('场外经过是世界背景，不等于主角或所有在场者的已见已知'));
  ok('D18 大总结 OUTPUT_CONTRACT 对老自定义模板也要求知情与传闻', TOOLBOX.includes('末尾另加 1 到 3 条以「知情与传闻：」开头的条目') && TOOLBOX.includes('秘密、谎言和未经证实的传闻保留原状态，不得写成事实'));
  ok('D19 大总结保留默认任务旧前缀（老用户自动升级内置模板）', TOOLBOX.includes("'<compress_task>',") && TOOLBOX.includes("'# 任务：撰写剧情压缩块',") && TOOLBOX.includes("s.indexOf('<compress_task>\\n# 任务：撰写剧情压缩块') === 0"));
  ok('D20 摘要 schema 仍兼容旧三字段（required 未变）', JSON.stringify(SUMMARY_SCHEMA.required) === JSON.stringify(['timeline', 'plot', 'changes']) && Object.keys(SUMMARY_SCHEMA.properties).join(',') === 'timeline,plot,changes');
  ok('D21 schema 的 changes 描述已补充知情与传闻（不新增必填字段）', SUMMARY_SCHEMA.properties.changes.description.includes('知情与传闻：') && SUMMARY_SCHEMA.properties.changes.description.includes('40 到 80 token'));

  const oldOk = parseSummaryResponse(JSON.stringify({ timeline: '傍晚', plot: '主角走进酒馆，和老板聊起三年前的旧案，气氛逐渐紧张起来。', changes: ['拿到卷宗'] }));
  ok('D22 旧三字段摘要响应仍能解析（兼容旧模板）', oldOk.ok);
  const epi = '知情与传闻：林月只从门卫周叔的转述听说钥匙失窃（听闻，未证实）；沈砚误信档案馆已经上锁（误信，不得写成事实）；周叔隐瞒了自己把钥匙借给过外人（秘密）。';
  const newOk = parseSummaryResponse(JSON.stringify({ timeline: '傍晚', plot: '主角走进酒馆，和老板聊起三年前的旧案，气氛逐渐紧张起来。', changes: ['拿到卷宗', epi] }));
  ok('D23 含「知情与传闻」条目的响应通过且原文落盘', newOk.ok && assembleBlockText(newOk.fields).includes(epi));
  ok('D24 落盘正文仍不带 JSON 花括号', assembleBlockText(newOk.fields).indexOf('{') < 0);

  const tail = '<summary>\n知情与传闻：林月只从周叔处听闻（听闻，未证实）\n</summary>\n'
    + '<char_setting>[{"$set":{"narrative.characters.lin_yue":{"knowledge":[{"content":"值班表缺页","source":"亲眼看到","type":"确认"}]}}}]</char_setting>\n'
    + '<world_threads>[{"$inc":{"narrative.boredom":10}}]</world_threads>\n'
    + '<offstage>[lin_yue,su_yu] 旧城区档案馆\n林月与苏雨核对登记，确认缺页后决定背着馆长先查。</offstage>';
  const huge = '甲'.repeat(20000) + '\n' + tail;
  const clipped = clipFloorForSummary(huge, 4000);
  ok('D25 超长楼层材料截取后不超过上限', clipped.length <= 4000, 'len=' + clipped.length);
  ok('D26 截取后四类后处理块仍完整保留', ['<summary>', '</summary>', '<char_setting>', '</char_setting>', '<world_threads>', '</world_threads>', '<offstage>', '</offstage>'].every(t => clipped.includes(t)));
  ok('D27 截取保留知情来源/秘密/场外简述原句', clipped.includes('林月只从周叔处听闻（听闻，未证实）') && clipped.includes('林月与苏雨核对登记，确认缺页后决定背着馆长先查。'));
  ok('D28 截取只截中段并标注', clipped.includes('本楼过长') && clipped.includes('已截断') && clipped.startsWith('甲'));
  eq('D29 无后处理块的超长文本退回原硬截断', clipFloorForSummary('乙'.repeat(5000), 1000), '乙'.repeat(1000) + '……（本楼过长，已截断）');
  eq('D30 未超长时原样返回', clipFloorForSummary('短文本', 100), '短文本');
  ok('D31 大总结的楼层与例外楼层材料都改用 clipFloorForSummary', TOOLBOX.includes("clipFloorForSummary(pm ? pm.message : '', MAX_PIN_CHARS)") && TOOLBOX.includes("clipFloorForSummary(m ? m.message : '', MAX_FLOOR_CHARS)"));
}

/* ═════════════════════ E. 标签、续写、清八股、正则与天气回归 ═════════════════════ */
console.log('\n=== E. 标签、续写、清八股、正则与天气回归 ===');
{
  const spec = TAG_SPECS.find(s => s.tag === 'offstage');
  ok('E1 TAG_SPECS 登记 offstage（平级块）', !!spec && spec.sibling === true && spec.label === '场外故事');
  ok('E2 world_threads 标签改称世界推演', TAG_SPECS.find(s => s.tag === 'world_threads').label === '世界推演');
  eq('E3 未闭合 <offstage> 使用既有规则：紧贴自身补空闭合标签', repairTags('<out_body><appendix><offstage>[lin_yue] 码头\n甲</appendix></out_body>', 'close').text, '<out_body><appendix><offstage></offstage>[lin_yue] 码头\n甲</appendix></out_body>');
  ok('E4 完整 <offstage> 块原样不动', repairTags('<appendix><offstage>[lin_yue] 码头\n甲</offstage></appendix>', 'close').changed === false);
  eq('E5 自闭合 <offstage/> 不补闭合', repairTags('<offstage/>甲', 'close').text, '<offstage/>甲');
  ok('E6 分词器识别 <offstage> 记号', tokenize('<offstage>甲</offstage>', TAG_SPECS, false).length === 2);

  const cut = '<out_body><content>正文</content><appendix><offstage>[lin_yue] 码头\n她';
  const resumed = stitchResumedOutput(cut, cut + '<offstage>推门进去。</offstage></out_body>');
  ok('E7 断点扫描把未闭合 offstage 记入 openStack', analyzeTruncation(cut).openStack.includes('offstage'));
  eq('E8 续写重开 <offstage> 会被剥掉，不重复开始标签', resumed.text, cut + '推门进去。</offstage></out_body>');
  ok('E9 断点续写引导列出世界推演/场外故事块', buildResumeInstruction({ prevMes: cut, analysis: analyzeTruncation(cut) }).includes('世界推演或场外故事块'));

  const slopInput = '<out_body><content>小兽追上来。<offstage>小兽躲在门后。</offstage>小兽回头。</content><appendix><offstage>[su_yu] 码头\n小兽在岸边等人。</offstage></appendix></out_body>';
  const cleaned = cleanSlopText(slopInput, [{ target: '小兽', replacements: ['幼犬'] }]);
  ok('E10 清八股改正文普通文本', cleaned.text.includes('<content>幼犬追上来。') && cleaned.text.includes('幼犬回头。'));
  ok('E11 清八股不碰 <offstage> 内的文字（含误放在 content 内的offstage块）', cleaned.text.includes('<offstage>小兽躲在门后。</offstage>') && cleaned.text.includes('<offstage>[su_yu] 码头\n小兽在岸边等人。</offstage>'));

  const hide = REGEX[HIDE_REGEX_ID];
  const roll = REGEX[ROLL_REGEX_ID];
  ok('E12 隐藏正则带 offstage 且仍是 markdownOnly（只影响显示）', hide && hide.markdownOnly === true && hide.promptOnly === false && hide.findRegex.includes('<offstage>'));
  const unclosedShown = '<out_body><content>正文</content><appendix><offstage>[lin_yue] 旧城区\n幕后未收尾'.replace(compileRegex(hide), '');
  ok('E12b 隐藏正则也隐藏未闭合的 offstage（截断/流式不外露）', !unclosedShown.includes('<offstage>') && !unclosedShown.includes('幕后未收尾'));
  ok('E13 旧楼层压缩正则仍是 promptOnly 且不保留 offstage（发送时只发摘要/存档/推演）', roll && roll.promptOnly === true && roll.markdownOnly === false && roll.minDepth === 20 && !roll.findRegex.includes('offstage'));
  ok('E14 预设内嵌 regex_scripts 与 SPreset 镜像同步', JSON.stringify(PRESET.extensions.regex_scripts) === JSON.stringify(PRESET.extensions.SPreset.RegexBinding.regexes));
  try {
    const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'regex', 'list.json'), 'utf8'));
    const sorted = o => JSON.stringify(Object.keys(o).sort().reduce((acc, k) => { acc[k] = o[k]; return acc; }, {}));
    ok('E14b 预设内嵌正则与 src/regex/list.json 逐条一致（build 覆盖不会回退 offstage）', Array.isArray(list) && list.length === PRESET.extensions.regex_scripts.length && list.every(r => { const e = PRESET.extensions.regex_scripts.find(x => x.id === r.id); return !!e && sorted(e) === sorted(r); }));
  } catch (e) { ok('E14b 预设内嵌正则与 src/regex/list.json 逐条一致（build 覆盖不会回退 offstage）', false, String(e)); }

  const floor = '<out_body><introduction><!-- 奈亚子做前锋了~ --></introduction><content>正文小兽</content><appendix>'
    + '<summary>\n知情与传闻：林月只从周叔处听闻（听闻，未证实）\n</summary>'
    + '<char_setting>[{"$set":{"narrative.characters.lin_yue":{"name":"林月"}}}]</char_setting>'
    + '<world_threads>[{"$set":{"narrative.threads.lock":{"title":"封锁","scope":"地区性","links":["lin_yue"]}}}]</world_threads>'
    + '<offstage>[lin_yue] 旧城区\n幕后小兽经过。</offstage>'
    + '</appendix></out_body>';
  const shown = floor.replace(compileRegex(hide), '');
  ok('E15 隐藏正则会隐藏 offstage（含旧摘要/角色/推演），完整原文不受影响', shown.includes('<content>正文小兽</content>') && !shown.includes('<offstage>') && !shown.includes('幕后小兽经过') && floor.includes('<offstage>[lin_yue] 旧城区\n幕后小兽经过。</offstage>'));
  const sent = floor.replace(compileRegex(roll), '$1');
  ok('E16 旧楼层发送视图保留摘要/角色/推演块，但丢弃 offstage 与正文', sent.includes('<summary>') && sent.includes('<char_setting>') && sent.includes('<world_threads>') && !sent.includes('<offstage>') && !sent.includes('幕后小兽经过') && !sent.includes('正文小兽'));
  ok('E17 旧楼层发送视图中摘要仍完整保留知情与传闻', sent.includes('林月只从周叔处听闻（听闻，未证实）'));

  const scene = PROMPT.prompt_kami_scene_clock.content;
  ok('E18 天气场景时计改动精确保留（含七键天气与室内外环境说明）', scene.includes('天气七键每轮写全') && scene.includes('"环境":"室外"') && scene.includes('<scene_state>'));
  ok('E19 工具箱里既有天气/压缩接线（loadedChatStamp 与 isCompressedFloor）仍在', TOOLBOX.includes('loadedChatStamp = stamp') && TOOLBOX.includes('isCompressedFloor: function (id)') && TOOLBOX.includes('return st.hiddenByUs.indexOf(id) >= 0 && sameChat(loadedChatStamp);'));

}

console.log('\n=== 结果：' + pass + ' 通过 / ' + bad + ' 失败 ===');
process.exit(bad ? 1 : 0);
