import assert from 'node:assert/strict';
import {
  analyzeTruncation,
  buildResumeInstruction,
  patchMessagesForResume,
  stitchResumedOutput,
  mergeResumedReasoning
} from '../../src/scripts/_resume-pure.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (cond, label) => { assert.ok(cond, label); count++; };

/* ① analyzeTruncation */
{
  const a1 = analyzeTruncation('<out_body><introduction><!-- ok --></introduction><content>她推开了门，看见窗边站着');
  eq(a1.truncated, true, '未闭合 out_body 识别为截断');
  eq(a1.reason, 'unclosed_out_body');
  eq(a1.missingTag, '</out_body>');
  eq(a1.openStack, ['out_body', 'content']);
  ok(a1.tailAnchor.endsWith('看见窗边站着'), '锚点保留末尾原文');

  const a2 = analyzeTruncation('<nyaruko_think>正在推演剧情步骤一');
  eq(a2.truncated, true, '未闭合 nyaruko_think 识别为截断');
  eq(a2.reason, 'unclosed_think');
  eq(a2.missingTag, '</nyaruko_think>');

  const a3 = analyzeTruncation('<content>只有正文开标签');
  eq(a3.truncated, true, '未闭合 content 识别为截断');
  eq(a3.reason, 'unclosed_content');
  eq(a3.missingTag, '</content>');

  const a4 = analyzeTruncation('<out_body><introduction><!-- ok --></introduction><content>完整正文。</content><appendix></appendix></out_body>');
  eq(a4.truncated, false, '完整闭合 out_body 不判截断');

  const a5 = analyzeTruncation('<introduction><search_results>范围：测试\n- 事实 [1]</search_results></introduction>');
  eq(a5.truncated, false, '手动搜索楼层不误判');

  const a6 = analyzeTruncation('<!-- <out_body><content> -->正常开场白文本');
  eq(a6.truncated, false, 'HTML 注释内的伪标签不误判');

  const a7 = analyzeTruncation('<out_body><content>写到这里被切</cont');
  eq(a7.truncated, true, '标签截断在半途仍判截断');
  ok(a7.tailAnchor.endsWith('</cont'), '锚点保留半截标签');

  const a8 = analyzeTruncation('你好，这是一段普通对话讨论模式回复。');
  eq(a8.truncated, false, '普通纯文本不误判');

  const userSample = [
    '<out_body>',
    '<introduction>',
    '<search_results>',
    '范围：弥留之国的爱丽丝（Netflix真人日剧版）｜日剧第一季第一集｜梅花3西侧中段密室',
    '- 梅花3：是生是死·错误房间的致命陷阱机制与触发条件 [1]',
    '</search_results>',
    '</introduction>',
    '<content>',
    '<!-- 步骤1/Token440 -->',
    '　　冷白的日光灯倾泻在光洁水泥地上。',
    '<medium>',
    '<div style="color:#ffeded;"><span>♣3 DEAD OR ALIVE</span><div>00:22</div></div>',
    '</medium>',
    '<medium_content>',
    '[游戏手机终末警报 · ♣3 DEAD OR ALIVE]',
    '</medium_content>',
    '　　「别发愣了，走北边绕过去！」',
    '<appendix>',
    '<summary>',
    '轮次：第5轮',
    '</summary>',
    '<options>',
    '[{"title":"趁乱借力将紫吹推向激光死室","type":"行动","content":"test"}]',
    '</options>',
    '</appendix>',
  ].join('\n');
  const a9 = analyzeTruncation(userSample);
  eq(a9.truncated, true, '用户实测缺少 </content> 与 </out_body> 识别为截断');
  eq(a9.reason, 'unclosed_out_body', '用户实测原因应为 unclosed_out_body');
  eq(a9.missingTag, '</out_body>', '用户实测缺失闭合标签为 </out_body>');
  eq(a9.openStack, ['out_body', 'content'], '用户实测未闭合栈为 [out_body, content]');
}

/* ② buildResumeInstruction */
{
  const prevMes = '<out_body><content>雨夜的灯火';
  const ins = buildResumeInstruction({ prevMes, prevReasoning: '步骤一：交代环境。\n步骤二：推进冲突。' });
  ok(ins.includes('<resume_continuation_task>'), '含任务标签');
  ok(ins.includes('<out_body> -> <content>'), '含当前未闭合栈');
  ok(ins.includes('雨夜的灯火'), '含断点锚点');
  ok(ins.includes('<prior_reasoning>') && ins.includes('步骤二：推进冲突。'), '附带本楼思维链');
  ok(ins.includes('不要从头思考'), '要求直接对着断点续写');

  const longR = 'HEAD-' + 'A'.repeat(4000) + 'MIDDLE-' + 'B'.repeat(9000) + '-TAIL';
  const insLong = buildResumeInstruction({ prevMes, prevReasoning: longR, maxReasoningChars: 6000 });
  ok(insLong.includes('HEAD-') && insLong.includes('-TAIL') && insLong.includes('[中段略]'), '超长思维链保头尾');
}

/* ③ patchMessagesForResume */
{
  const chat = [
    { role: 'system', content: '基础预设 <CHAT_HISTORY>历史</CHAT_HISTORY>\n\n<kami_characters>角色</kami_characters>' },
    { role: 'user', content: '开始' },
    { role: 'assistant', content: '<out_body><content>前半段' },
    { role: 'system', content: '<thinking_protocol mode="native" model="Gemini"><checklist>从头思考</checklist></thinking_protocol>' },
    { role: 'user', content: '[Continue your last message without repeating its original content.]' },
    { role: 'user', content: '卡思维链指令' },
    { role: 'system', content: '<god>必须保留的常驻指令</god>\n奈亚子做前锋了~' }
  ];
  const res = patchMessagesForResume(chat, { prevMes: '<out_body><content>前半段', prevReasoning: '已推演完毕' });
  eq(res.applied, true, '原地注入成功');
  ok(res.strippedTailCount >= 3, '清理了尾部重启条目');
  eq(chat[0].content.includes('<kami_characters>角色</kami_characters>'), true, 'KV-Cache 前缀与角色注入完整保留');
  eq(chat[chat.length - 1].role, 'user', '末尾消息为 user（兼容全模型禁 prefill）');
  ok(chat[chat.length - 1].content.includes('<resume_continuation_task>'), '末尾为断点续写指令');
  ok(chat.some(m => typeof m.content === 'string' && m.content.includes('<god>必须保留的常驻指令</god>')), '保留无关的常驻指令');
  ok(!chat.some(m => typeof m.content === 'string' && m.content.includes('<thinking_protocol')), '已移除尾部 thinking_protocol');
}

/* ④ stitchResumedOutput */
{
  const s1 = stitchResumedOutput('<out_body><content>她转过身', '<out_body><content>她转过身 轻声说道。</content></out_body>');
  eq(s1.text, '<out_body><content>她转过身轻声说道。</content></out_body>', '移除中文断句间的单空格 continue_postfix');

  const s2 = stitchResumedOutput('<out_body><content>Hello', '<out_body><content>Hello world</content></out_body>');
  eq(s2.text, '<out_body><content>Hello world</content></out_body>', '保留英文词间正常空格');

  const s3 = stitchResumedOutput(
    '<out_body><introduction><!-- ok --></introduction><content>前半句。',
    '<out_body><introduction><!-- ok --></introduction><content>前半句。<out_body><introduction><!-- 奈亚子做前锋了~ --></introduction><content>后半句。</content></out_body>'
  );
  eq(s3.text, '<out_body><introduction><!-- ok --></introduction><content>前半句。后半句。</content></out_body>', '去掉模型误重复的已开外层标签与占位 introduction');

  const s4 = stitchResumedOutput('<out_body><content>林默推开厚重的木门', '<out_body><content>林默推开厚重的木门厚重的木门，屋里一片漆黑。</content></out_body>');
  eq(s4.text, '<out_body><content>林默推开厚重的木门，屋里一片漆黑。</content></out_body>', '首尾精确重叠子串去重');

  const s5 = stitchResumedOutput('<out_body><content>正文结束</cont', '<out_body><content>正文结束</cont ent></out_body>');
  eq(s5.text, '<out_body><content>正文结束</content></out_body>', '残缺标签中间的单空格也去掉');

  const s6 = stitchResumedOutput('<out_body><content>正文。</content>', '<out_body><content>正文。</content><appendix><options>[]</options></appendix></out_body>');
  eq(s6.text, '<out_body><content>正文。</content><appendix><options>[]</options></appendix></out_body>', '合法的后续 appendix/options 原样保留');

  const s7 = analyzeTruncation('<out_body><introduction><!-- 奈亚子做前锋了~ --><scene_state>{"天气":"小雨"}</scene_state></introduction><content>她推开窗');
  eq([s7.truncated, s7.reason, s7.missingTag], [true, 'unclosed_out_body', '</out_body>'], '含 scene_state 但未闭合 out_body 时正常判定截断');

  const s8 = stitchResumedOutput(
    '<out_body><introduction><!-- ok --><scene_state>{"天气":"小雨"}</scene_state></introduction><content>前半句。',
    '<out_body><introduction><!-- ok --><scene_state>{"天气":"小雨"}</scene_state></introduction><content>前半句。<out_body><introduction><!-- 奈亚子做前锋了~ --><scene_state>{"天气":"小雨"}</scene_state></introduction><content>后半句。</content></out_body>'
  );
  eq(s8.text, '<out_body><introduction><!-- ok --><scene_state>{"天气":"小雨"}</scene_state></introduction><content>前半句。后半句。</content></out_body>', '续写时自动剥离模型重复输出的含 scene_state 的 introduction');
}

/* ⑤ mergeResumedReasoning */
{
  eq(mergeResumedReasoning('原思考', ''), '原思考', '续写无思考时保留原思考');
  eq(mergeResumedReasoning('', '新思考'), '新思考', '原无思考时取新思考');
  eq(mergeResumedReasoning('原思考', '原思考\n追加'), '原思考\n追加', '包含关系不重复拼接');
  eq(mergeResumedReasoning('前半思考', '后半补写'), '前半思考\n\n---\n【断点续写】\n后半补写', '独立两段思考合并保留');
}

console.log('✓ 断点续写纯逻辑：' + count + ' 项通过');
