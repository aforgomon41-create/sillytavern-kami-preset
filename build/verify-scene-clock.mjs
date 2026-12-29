#!/usr/bin/env node
/**
 * 「场景时计」产物接线守卫（只读产物与源码）：
 * ① 预设里「🕰️ 场景时钟」在 prompt_order 排在「🔝 [头部任务]」组内且默认开启，条目按仓库任务条目风格编写、含 12 字段、天气可选范围与兜底、精简在 500 token 预算内；
 * ② 「隐藏|场景时计数据」正则只藏显示（markdownOnly=true、promptOnly=false、placement=[2]），不吞发给模型的上下文；
 * ③ 「🧪 消息前端」脚本注入了 sceneClockEnabled 且监听了预设变更事件；
 * ④ 运行库与兜底样式里含有 msg-clock 与时计 CSS。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flattenScriptTrees } from './kami-doc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const p = process.argv[2];
if (!p || !fs.existsSync(p)) { console.error('找不到产物：' + p); process.exit(2); }
const preset = JSON.parse(fs.readFileSync(p, 'utf8'));
let bad = 0;
const ok = (cond, label, extra) => { if (!cond) bad++; console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra === undefined ? '' : '  ← ' + extra)); };

console.log('=== 场景时计接线验证（' + path.basename(p) + '） ===');

const pr = (preset.prompts || []).find((x) => x.identifier === 'prompt_kami_scene_clock');
ok(!!pr, '① 预设存在 prompt_kami_scene_clock');
if (pr) {
  ok(pr.name === '🕰️ 场景时钟' && pr.enabled === true, '① 条目名与默认开启正确', pr.name);
  for (const k of ['历法', '年', '月', '日', '星期', '节日', '时', '分', '区域', '地点', '环境', '天气']) {
    ok(String(pr.content).includes(k), '① 提示词包含字段 ' + k);
  }
  ok(String(pr.content).includes('<scene_clock_task note="在<introduction>中输出场景时计JSON">') && String(pr.content).includes('</scene_clock_task>'), '① 任务条目骨架沿用 <xxx_task note> 与闭合标签');
  ok(String(pr.content).includes('## 目标与格式') && String(pr.content).includes('## 天气范围') && String(pr.content).includes('## 硬性规则'), '① 小节标题与仓库任务条目一致');
  const example = JSON.parse(pr.content.match(/<scene_state>(.+?)<\/scene_state>/)[1]);
  ok(pr.content.includes('每轮写全') && Object.keys(example.天气).join(',') === '天空,降水,强度,风力,气温,能见度,特殊' && Array.isArray(example.天气.特殊), '① 要求每轮完整七键天气，特殊现象为数组');
  ok(String(pr.content).includes('保留哨兵') && String(pr.content).includes('未知留空不编造'), '① 提示词含保留哨兵与缺失留空规则');
  ok(String(pr.content).includes('公历') && String(pr.content).includes('农历') && String(pr.content).includes('禁写公元年') && String(pr.content).includes('奇幻用自定历法'), '① 历法规则随世界观');
  ok(String(pr.content).length < 690, '① 提示词精简（<690 字符）', 'chars=' + String(pr.content).length);
  ok(pr.content.includes('主动变天') && pr.content.includes('短时延续'), '① 提示词要求主动变天和短时延续');
}

const ord = ((preset.prompt_order || []).find((x) => x.character_id === 100001) || {}).order || [];
const iHead = ord.findIndex((x) => x.identifier === 'prompt_1789213927315_4s0dsfk');
const iBody = ord.findIndex((x) => x.identifier === '92d8d108-bff1-4f46-88d3-97875f765f76');
const iClock = ord.findIndex((x) => x.identifier === 'prompt_kami_scene_clock');
ok(iClock > iHead && (iBody < 0 || iClock < iBody), '① 条目排在 🔝 [头部任务] 分组内', 'idx=' + iClock + ' head=' + iHead + ' body=' + iBody);
ok(iClock >= 0 && ord[iClock].enabled === true, '① order 默认开启');

const regs = preset.extensions?.regex_scripts || [];
const hide = regs.filter((r) => r.scriptName === '隐藏|场景时计数据');
ok(hide.length === 1, '② 隐藏正则存在且唯一', '实际 ' + hide.length + ' 条');
if (hide[0]) {
  const h = hide[0];
  ok(h.disabled === false && h.markdownOnly === true && h.promptOnly === false && JSON.stringify(h.placement) === '[2]', '② 隐藏正则只作用于 AI 显示，不屏蔽上下文');
  const re = new RegExp(String(h.findRegex).replace(/^\//, '').replace(/\/g$/, ''), 'g');
  const sample = '<out_body><introduction><!-- 奈亚子做前锋了~ -->\n<scene_state>{"天气":"小雨","温度":14}</scene_state>\n</introduction><content>正文</content></out_body>';
  const out = sample.replace(re, '');
  ok(out.indexOf('scene_state') < 0 && out.indexOf('正文') >= 0 && out.indexOf('奈亚子做前锋了') >= 0, '② 隐藏后正文与哨兵保留', out.slice(0, 90));
}

const flat = flattenScriptTrees(preset.extensions?.tavern_helper?.scripts || []);
const msgScript = flat.find((s) => String(s.name).indexOf('消息前端') >= 0);
ok(!!msgScript, '③ 产物有消息前端脚本');
if (msgScript) {
  const c = String(msgScript.content || '');
  ok(c.includes('prompt_kami_scene_clock') && c.includes('sceneClockEnabled: sceneClockEntryEnabled'), '③ 消息前端脚本读取场景时钟条目开关');
  ok(c.includes('OAI_PRESET_CHANGED_AFTER'), '③ 消息前端脚本监听预设变更事件');
}

const rtScript = flat.find((s) => String(s.name).indexOf('运行库') >= 0 && String(s.name).indexOf('🧪') < 0);
ok(!!rtScript && String(rtScript.content).indexOf('msg-clock') >= 0, '④ 运行库包含 msg-clock 组件与样式');
ok(!!rtScript && String(rtScript.content).includes('sceneClockEnabled()'), '④ 运行库读取场景时钟开关回调');
const rtContent = rtScript ? String(rtScript.content) : '';
ok(rtContent.includes('"data-row":"time"') && rtContent.includes('"data-row":"meta"'), '④ 时计输出 time / meta 两行：时间类第一行、天气温度地点第二行');
const clockCssAt = rtContent.indexOf('[data-k="msg-clock"] {');
const clockCss = clockCssAt >= 0 ? rtContent.slice(clockCssAt, clockCssAt + 1400) : '';
ok(clockCss.includes('flex-direction: column') && clockCss.includes('text-align: center') && clockCss.includes('justify-content: center'), '④ 时计两行整体与每行均居中');
ok(rtContent.includes('[data-k="msg-clock"] [data-k-part="place-row"] {') && rtContent.includes('[data-k="msg-clock"] [data-k-part="place-row"] > [data-k-part="sep"]'), '④ 竖线放进地点组内部，随地点换行不孤悬');
ok(!rtContent.includes('[data-k="msg-clock"] [data-k-part="seg"] {'), '④ 不再使用旧 seg 包装');
ok(rtContent.includes('"date-group"') && rtContent.includes('[data-k="msg-clock"] [data-k-part="date-group"] {'), '④ 历法与年月日同组紧挨（date-group），时刻不再隔开二者');


console.log('');
if (bad) { console.log('★ 场景时计接线验证失败 ' + bad + ' 条'); process.exit(1); }
console.log('场景时计接线验证全部通过');
