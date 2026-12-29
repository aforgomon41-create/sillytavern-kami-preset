import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { upsertSceneStateInRaw, parseSceneClockFromRaw, buildSceneClockView, classifySceneWeather, SCENE_WEATHER_GROUPS, SCENE_CLOCK_PROMPT_ID, type SceneClockFields } from '../../src/frontend/message/scene-clock';

const wrap = (json: string): string => '<out_body><introduction>\n<!-- 奈亚子做前锋了~ -->\n<scene_state>' + json + '</scene_state>\n</introduction><content>\u3000\u3000正文内容。</content></out_body>';

test('完整天气七项往返保留零度、空数组，改天气不动正文和扩展字段', () => {
  const wx = { 天空:'阴', 降水:'雪', 强度:'大', 风力:7, 气温:0, 能见度:'薄雾', 特殊:['雷电'] };
  const raw = wrap(JSON.stringify({ 时:22, 天气:wx, 环境:'半室外', 扩展:1 }));
  const f = parseSceneClockFromRaw(raw)!;
  assert.deepEqual(f.atmosphere, wx);
  assert.equal(buildSceneClockView(f)!.weatherLabel, '暴风雪伴雷电');
  assert.equal(buildSceneClockView(f)!.tempText, '0°');
  const next = upsertSceneStateInRaw(raw, { ...f, atmosphere:{ ...wx, 降水:'无', 特殊:[] } });
  assert.deepEqual(parseSceneClockFromRaw(next)!.atmosphere, { ...wx, 降水:'无', 强度:'无', 特殊:[] });
  assert.ok(next.includes('"扩展":1') && next.includes('正文内容') && !next.includes('"温度"'));
});

test('场景时计解析：正常 JSON 与数字/字符串混合字段', () => {
  const f = parseSceneClockFromRaw(wrap('{"历法":"公历","年":2026,"月":12,"日":24,"星期":"周四","节日":"平安夜","时":22,"分":47,"区域":"老城区","地点":"旧校舍","天气":"小雨","温度":14}'));
  assert.ok(f);
  assert.equal(f.calendar, '公历');
  assert.equal(f.year, '2026');
  assert.equal(f.hour, '22');
  assert.equal(f.temperature, '14');
  const v = buildSceneClockView(f!);
  assert.equal(v!.weatherKind, 'drizzle');
  assert.equal(v!.tempText, '14°');
  assert.equal(v!.dateCompact, '2026.12.24');
  assert.equal(v!.time && v!.time.kind === 'clock' && v!.time.text, '22:47');
});

test('场景时计解析：字符串温度、农历时辰刻数、null 与缺省字段', () => {
  const f = parseSceneClockFromRaw(wrap('{"历法":"农历","年":"景和三年","月":"冬月","日":"廿三","时":"戌时","分":"三刻","温度":"零下八度","天气":"风雪大作","区域":null}'));
  assert.ok(f);
  assert.equal(f.region, '');
  assert.equal(f.temperature, '零下八度');
  const v = buildSceneClockView(f!);
  assert.equal(v!.weatherKind, 'blizzard');
  assert.equal(v!.time?.kind, 'text');
  assert.equal(v!.time?.text, '戌时三刻');
  assert.equal(v!.flavor, 'classic');
});

test('场景时计解析：空值与缺失都允许，全空/全 null 不显示', () => {
  const empty = parseSceneClockFromRaw(wrap('{"历法":"","年":null,"月":"","日":null,"星期":"","节日":null,"时":"","分":null,"区域":"","地点":null,"天气":"","温度":null}'));
  assert.equal(empty, null);
  assert.equal(parseSceneClockFromRaw(wrap('{}')), null);
  const partial = parseSceneClockFromRaw(wrap('{"天气":"极光","地点":"北境"}'));
  assert.ok(partial);
  assert.equal(partial.weather, '极光');
});

test('场景时计解析：非法类型 / 超长字段 / 坏 JSON / 未闭合标签 / 非 introduction 位置 一律不显示', () => {
  assert.equal(parseSceneClockFromRaw(wrap('{"天气":true}')), null);
  assert.equal(parseSceneClockFromRaw(wrap('{"天气":[\"雨\"]}')), null);
  assert.equal(parseSceneClockFromRaw(wrap('{"天气":{"晴":1}}')), null);
  assert.equal(parseSceneClockFromRaw(wrap('{"地点":"' + '长'.repeat(81) + '"}')), null);
  assert.equal(parseSceneClockFromRaw(wrap('{broken json')), null);
  assert.equal(parseSceneClockFromRaw('<out_body><introduction><scene_state>{"天气":"雨"}</introduction><content>正文</content></out_body>'), null);
  assert.equal(parseSceneClockFromRaw('<content><scene_state>{"天气":"雨"}</scene_state>正文</content>'), null);
  assert.equal(parseSceneClockFromRaw('<appendix><scene_state>{"天气":"雨"}</scene_state></appendix>'), null);
  assert.equal(parseSceneClockFromRaw('<scene_state>{"天气":"雨"}</scene_state>'), null);
});

test('场景时计解析：多段取最后一块合法的（中间坏块不挡合法块）', () => {
  const raw = '<introduction><scene_state>{"天气":"晴"}</scene_state><scene_state>{bad</scene_state><scene_state>{"天气":"浓雾"}</scene_state></introduction><content>x</content>';
  const f = parseSceneClockFromRaw(raw);
  assert.equal(f && f.weather, '浓雾');
  const raw2 = '<introduction><scene_state>{"天气":"晴"}</scene_state><scene_state>{bad</scene_state></introduction><content>x</content>';
  const f2 = parseSceneClockFromRaw(raw2);
  assert.equal(f2 && f2.weather, '晴');
});

test('场景时计解析：流式中 introduction 未闭合时只认 <content> 之前，截断 </scene_state 不提前显示', () => {
  const halfTag = '<introduction><scene_state>{"天气":"暴雨"}</scene_state';
  assert.equal(parseSceneClockFromRaw(halfTag), null);
  const halfIntro = '<introduction><scene_state>{"天气":"暴雨"}</scene_state>';
  assert.equal(parseSceneClockFromRaw(halfIntro)?.weather, '暴雨');
  const leakGuard = '<introduction>思考中<scene_state>{"天气":"冰雹"}</scene_state><content>正文里的字 <scene_state>{"天气":"晴"}</scene_state>';
  assert.equal(parseSceneClockFromRaw(leakGuard)?.weather, '冰雹');
  const fenced = wrap('```json\n{"天气":"雾"}\n```');
  assert.equal(parseSceneClockFromRaw(fenced)?.weather, '雾');
});

test('纯文本安全：HTML 标签字符原样保留为字符串，不解析成标签', () => {
  const payload = '<img src=x onerror=alert(1)>';
  const f = parseSceneClockFromRaw(wrap(JSON.stringify({ 地点: payload, 天气: '晴' })));
  assert.equal(f && f.place, payload);
});

test('天气词典全量识别，提示词按仓库任务条目风格精简同步（<500 token）', () => {
  assert.ok(SCENE_WEATHER_GROUPS.length >= 23);
  let total = 0;
  for (const g of SCENE_WEATHER_GROUPS) {
    for (const w of g.words) {
      total++;
      const info = classifySceneWeather(w, '');
      assert.equal(info.kind, g.kind, '词「' + w + '」应归入 ' + g.kind + ' 而不是 ' + info.kind);
      assert.equal(info.label, w);
    }
  }
  assert.ok(total > 350, '前端天气标准词总数 ' + total + '（提示词只列代表词，词典保留全量识别）');
  const preset = JSON.parse(fs.readFileSync('src/preset.base.json', 'utf8'));
  const p = preset.prompts.find((x: { identifier: string }) => x.identifier === SCENE_CLOCK_PROMPT_ID);
  assert.ok(p, '预设里存在 ' + SCENE_CLOCK_PROMPT_ID);
  assert.ok(p.name.includes('场景时钟'));
  // 与仓库其他任务条目一致的骨架：{{//开关说明}} + <xxx_task note=…> + 小节标题 + 收尾标签
  assert.ok(p.content.startsWith('{{//开启后') && p.content.includes('；不开则不显示。}}'), '注释沿用「开启后…；不开…」写法');
  assert.ok(p.content.includes('<scene_clock_task note="在<introduction>中输出场景时计JSON">') && p.content.trimEnd().endsWith('</scene_clock_task>'));
  for (const h of ['## 目标与格式', '## 天气范围', '## 硬性规则']) { assert.ok(p.content.includes(h), '缺少小节 ' + h); }
  // 按字符数约束篇幅，完整天气词表仅保留在前端词典。
  assert.ok(p.content.length < 690, '提示词字符数需 <690（实测 ' + p.content.length + ' 字符）');
  assert.ok(!p.content.includes('\u0060\u0060\u0060'), '提示词内不写代码围栏');
  const sample = JSON.parse(p.content.match(/<scene_state>(.+?)<\/scene_state>/)[1]);
  assert.deepEqual(Object.keys(sample.天气), ['天空','降水','强度','风力','气温','能见度','特殊']);
  assert.deepEqual(sample.天气.特殊, []);
  assert.ok(p.content.includes('每轮写全') && p.content.includes('即使不变也不省略'));
  for (const word of ['冻雨','冰雹','雨夹雪','沙尘暴','雷电','阵风','可自定异象']) assert.ok(p.content.includes(word));
  assert.ok(p.content.includes('保留哨兵') && p.content.includes('禁止') === false && p.content.includes('严禁块内包代码围栏或注释'));
  assert.ok(p.content.includes('未知留空不编造'), '缺失字段留空不编造');
  for (const k of ['历法', '年', '月', '日', '星期', '节日', '时', '分', '区域', '地点', '环境', '天气']) { assert.ok(p.content.includes(k), '提示词缺少字段 ' + k); }
  assert.ok(p.content.includes('公历') && p.content.includes('农历') && p.content.includes('年号') && p.content.includes('禁写公元年') && p.content.includes('奇幻用自定历法'), '历法规则随世界观');
});

test('天气兜底：纯「其他」显示「其他」，「其他：现象」剥前缀并保留具体词', () => {
  assert.deepEqual(classifySceneWeather('其他', ''), { kind: 'other', label: '其他' });
  assert.deepEqual(classifySceneWeather('其他：荧光孢子暴', ''), { kind: 'other', label: '荧光孢子暴' });
  assert.deepEqual(classifySceneWeather('其他：孢子风暴', ''), { kind: 'toxic', label: '孢子风暴' });
  assert.deepEqual(classifySceneWeather('其他:重力潮汐', ''), { kind: 'other', label: '重力潮汐' });
  assert.equal(classifySceneWeather('没见过的词XYZ', '').kind, 'other');
  assert.equal(classifySceneWeather('', '18').kind, 'cold');
  assert.equal(classifySceneWeather('', '').kind, 'other');
});

test('排版视图：缺分钟不编数字分钟、只有小时、日期主显、地点去重、HTML 注入不执行', () => {
  const f = (over: Partial<SceneClockFields>): SceneClockFields => Object.assign({ calendar: '', year: '', month: '', day: '', weekday: '', festival: '', hour: '', minute: '', region: '', place: '', weather: '', temperature: '' }, over);
  const v1 = buildSceneClockView(f({ hour: '22', weather: '晴' }));
  assert.ok(v1 && v1.time && v1.time.kind === 'clock' && !v1.time.hasMinute);
  assert.equal(v1.time && v1.time.kind === 'clock' ? v1.time.hh : '', '22');
  const v2 = buildSceneClockView(f({ year: '2026', month: '12', day: '23', region: '旧城', place: '旧城' }));
  assert.ok(v2);
  assert.equal(v2!.time, null);
  assert.equal(v2!.regionText, '');
  assert.equal(v2!.placeText, '旧城');
  const v3 = buildSceneClockView(f({ place: 'A'.repeat(80) }));
  assert.ok(v3 && v3.placeText.length === 80);
  assert.equal(buildSceneClockView(f({})), null);
});

test('版式：时间类独占第一行、天气温度地点在第二行、整体居中（书眉编目 · 双行）', () => {
  const css = fs.readFileSync('src/frontend/ds/css/components.css', 'utf8');
  const blockOf = (marker: string) => { const i = css.indexOf(marker); assert.ok(i >= 0, '缺少样式选择器 ' + marker); return css.slice(i, css.indexOf('}', i) + 1); };
  const rootBlock = blockOf('[data-k="msg-clock"] {');
  assert.ok(rootBlock.includes('display: flex') && rootBlock.includes('flex-direction: column'), '时计根节点纵向排列两行');
  assert.ok(rootBlock.includes('align-items: center') && rootBlock.includes('text-align: center'), '两行整体水平居中');
  assert.ok(rootBlock.includes('border-top:') && rootBlock.includes('border-bottom:'), '根节点保留上下两道细线');
  const rowBlock = blockOf('[data-k="msg-clock"] > [data-k-part="row"] {');
  assert.ok(rowBlock.includes('justify-content: center'), '每行内容居中');
  const dtBlock = blockOf('[data-k="msg-clock"] [data-k-part="datetime"] {');
  assert.ok(dtBlock.includes('justify-content: center') && dtBlock.includes('flex-wrap: wrap'), '时间类过长时换行并保持居中');
  const placeBlock = blockOf('[data-k="msg-clock"] [data-k-part="place-row"] {');
  assert.ok(placeBlock.includes('justify-content: center') && placeBlock.includes('flex-wrap: wrap'), '地点过长时换行并保持居中');
  assert.ok(css.includes('[data-k="msg-clock"] > [data-k-part="row"][data-row="time"]'), '第一行为时间类样式');
  assert.ok(css.includes('[data-k="msg-clock"][data-fallback="1"] {') && css.includes('--SmartThemeBodyColor'), '兜底仍跟随酒馆正文色');

  const dgBlock = blockOf('[data-k="msg-clock"] [data-k-part="date-group"] {');
  assert.ok(dgBlock.includes('display: inline-flex') && dgBlock.includes('column-gap: 4px') && dgBlock.includes('justify-content: center'), '历法与年月日同组紧挨（4px 小间距、整组居中）');
  assert.ok(css.includes('[data-k="msg-clock"] [data-k-part="date-group"]'), 'date-group 有独立样式');

  const src = fs.readFileSync('src/frontend/message/SceneClock.tsx', 'utf8');
  assert.ok(src.includes('data-row="time"') && src.includes('data-row="meta"'), '组件输出 time / meta 两行');
  const timeAt = src.indexOf("part('time')");
  const calAt = src.indexOf("part('calendar')");
  const dateGroupAt = src.indexOf("part('date-group')");
  const dateAt = src.indexOf("part('date')");
  assert.ok(timeAt > 0 && timeAt < calAt && calAt < dateAt, '第一行顺序：时刻 → 历法 → 年月日，历法不再被时刻隔开');
  assert.ok(dateGroupAt > 0 && dateGroupAt < calAt && dateAt > dateGroupAt, '历法与年月日装在同一个 date-group 内紧挨');
  assert.ok(src.indexOf("part('festival')") > dateAt, '节日在日期组之后');
  assert.ok(!src.includes("part('seg')"), '不再使用 seg 包装，竖线放在地点组内部');
  const placeAt2 = src.indexOf("part('place-row')");
  const sepAt2 = src.indexOf("part('sep')");
  assert.ok(placeAt2 > 0 && sepAt2 > placeAt2, '竖线位于地点组内部、紧跟 place-row 起始');
  assert.ok(src.indexOf("data-row=\"time\"") > 0 && src.indexOf("data-row=\"meta\"") > 0);
  const parts = fs.readFileSync('src/frontend/ds/parts.ts', 'utf8');
  const pAt = parts.indexOf("'msg-clock': {");
  const pBlock = parts.slice(pAt, parts.indexOf('},', pAt) + 2);
  assert.ok(!pBlock.includes("'seg'"), 'parts 清单不再含 seg');
  assert.ok(pBlock.includes("'row'") && pBlock.includes("'sep'"), 'parts 清单保留 row 与 sep');
  assert.ok(pBlock.includes("'date-group'"), 'parts 清单含 date-group');
});

test('时钟编辑仅改最后一个有效前言时钟，保留额外资料、正文和坏块', () => {
  const raw = wrap('{"年":2026,"天气":"晴","额外":[1,2]}').replace('</introduction>', '<scene_state>{bad}</scene_state></introduction>');
  const fields = parseSceneClockFromRaw(raw)!;
  const out = upsertSceneStateInRaw(raw, { ...fields, weather: '小雪' });
  assert.equal(out, raw.replace('晴','小雪'));
  assert.equal(parseSceneClockFromRaw(out)?.weather,'小雪');
  assert.equal(upsertSceneStateInRaw('普通正文',fields),'普通正文');
  assert.throws(() => upsertSceneStateInRaw(raw,{...fields, weather:'雨'.repeat(81)}));
});

test('概况能区分未填写、零值和只提供环境的场景',()=>{
  const parse=(scene:object)=>parseSceneClockFromRaw('<introduction><scene_state>'+JSON.stringify(scene)+'</scene_state></introduction>');
  const partial=parse({天气:{风力:0,气温:0}});
  assert.deepEqual(partial?.reportedWeather,['风力','气温']);
  assert.equal(partial?.temperature,'0');
  assert.equal(parse({环境:'室内'})?.environment,'室内');
  assert.equal(parse({季节:'冬'})?.season,'冬');
});
