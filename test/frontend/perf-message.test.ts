import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import { makeEnv } from './guide-test-env';

const tick = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));

function floorHtml(id: number, body: string): string {
  return '<div class="mes" mesid="' + id + '" is_user="false"><div class="mes_block"><div class="mes_text"><p>' + body + '</p></div></div></div>';
}

test('消息前端：皮肤属性变化不重扫，图标/文案变化只重渲染已有渲染面', async () => {
  const env = makeEnv();
  try {
    const { createRuntime } = await import('../../src/frontend/runtime/index');
    const { ChatFrontend } = await import('../../src/frontend/message/tavern');
    const doc = env.dom.window.document;
    const rt = createRuntime(env.win);
    const chat = doc.getElementById('chat')!;
    const raw = '<out_body><content>\u3000\u3000走廊尽头灯灭了。</content><appendix><options>[{"title":"推门进去","type":"行动","content":"推门"}]</options></appendix></out_body>';
    const msgs = [{ mes: raw, isUser: false, reasoning: '' }];
    chat.innerHTML = floorHtml(0, '走廊尽头灯灭了。');
    let attrs: Record<string, string> = { 'data-k-skin': 'old-skin', 'data-k-scheme': 'dark' };
    let icons: Record<string, string> = { 'flavor:options.title': '旧行动标题' };
    let reads = 0;
    const cf = new ChatFrontend({
      doc, hub: rt.hub(doc), attrs: () => attrs, icons: () => icons,
      chat: () => chat,
      getMessage: (id) => { reads++; return msgs[id] ? { ...msgs[id]! } : undefined; },
      count: () => msgs.length,
      generating: () => false,
      onPick: () => ({ ok: true, message: '' })
    });
    await act(async () => { cf.start(); await tick(); });
    const host = chat.querySelector('[data-kami-msg-host="options"]') as HTMLElement;
    assert.ok(host && host.shadowRoot, '行动选项应挂载');
    const surface = host.shadowRoot!.querySelector('[data-k-surface]')!;
    const title = (): string => host.shadowRoot!.querySelector('[data-k-part="title"]')!.textContent || '';
    assert.equal(surface.getAttribute('data-k-skin'), 'old-skin');
    assert.equal(title(), '旧行动标题', '初始文案来自图标/文案映射');

    /* 1) 只换皮肤属性：根属性同步，但不再整聊天重扫、不重画消息面 */
    const mounts = cf.mounts;
    const paints = cf.paints;
    reads = 0;
    attrs = { 'data-k-skin': 'new-skin', 'data-k-scheme': 'light' };
    await act(async () => { cf.refreshAttrs(); await tick(); });
    assert.equal(surface.getAttribute('data-k-skin'), 'new-skin', '渲染面根属性应更新');
    assert.equal(surface.getAttribute('data-k-scheme'), 'light');
    assert.equal(reads, 0, '仅属性变化不应扫描楼层（不读取聊天消息）');
    assert.equal(cf.paints, paints, '仅属性变化不应重画任何渲染面');
    assert.equal(cf.mounts, mounts);

    /* 2) 文案映射变化：必须可靠刷新已渲染的标题，仍不扫描楼层 */
    icons = { 'flavor:options.title': '新行动标题' };
    reads = 0;
    await act(async () => { cf.refreshAttrs(); await tick(); });
    assert.equal(title(), '新行动标题', '文案/图标映射变化后已挂载的渲染面应显示新文案');
    assert.equal(cf.paints, paints + cf.size, '只重渲染已有的渲染面各一次（正文外壳、行动选项、看板娘），不新建');
    assert.equal(reads, 0, '文案变化也不应扫描楼层');
    assert.equal(cf.mounts, mounts, '沿用同一个 React 根，不重新挂载');

    /* 3) 什么都没变：再调一次不产生任何重画 */
    const paintsAfter = cf.paints;
    await act(async () => { cf.refreshAttrs(); await tick(); });
    assert.equal(cf.paints, paintsAfter, '参数未变时 refreshAttrs 应为空操作（除样式键比对）');
    await act(async () => { cf.stop(); await tick(10); });
  } finally {
    env.cleanup();
  }
});

test('消息前端：生成结束补偿只重查当前与原先最新的 AI 楼层，不重扫长聊天', async () => {
  const env = makeEnv();
  try {
    const { createRuntime } = await import('../../src/frontend/runtime/index');
    const { ChatFrontend } = await import('../../src/frontend/message/tavern');
    const doc = env.dom.window.document;
    const rt = createRuntime(env.win);
    const chat = doc.getElementById('chat')!;
    const makeMes = (i: number, options: boolean): string => '<out_body><content>\u3000\u3000第' + i + '楼正文。</content>' +
      (options ? '<appendix><options>[{"title":"继续","type":"行动","content":"继续"}]</options></appendix>' : '') + '</out_body>';
    const msgs: { mes: string; isUser: boolean; reasoning: string }[] = [];
    const html: string[] = [];
    for (let i = 0; i < 30; i++) { msgs.push({ mes: makeMes(i, i === 29), isUser: false, reasoning: '' }); html.push(floorHtml(i, '第' + i + '楼正文。')); }
    chat.innerHTML = html.join('');
    const seen: number[] = [];
    const cf = new ChatFrontend({
      doc, hub: rt.hub(doc),
      chat: () => chat,
      getMessage: (id) => { seen.push(id); return msgs[id] ? { ...msgs[id]! } : undefined; },
      count: () => msgs.length,
      generating: () => false,
      onPick: () => ({ ok: true, message: '' })
    });
    await act(async () => { cf.start(); await tick(100); });
    assert.ok(chat.querySelector('.mes[mesid="29"] [data-kami-msg-host="options"]'), '原最新楼有行动选项');

    /* 生成结束常连续触发多次补偿扫描：原文没变时只查最新一楼，且不重画 */
    seen.length = 0;
    const paints = cf.paints;
    await act(async () => {
      cf.rescanRecent(); cf.rescanRecent(); cf.rescanRecent();
      await tick(80);
    });
    assert.ok(seen.length > 0);
    assert.deepEqual([...new Set(seen)], [29], '补偿扫描只访问当前最新的第 29 楼');
    assert.equal(cf.paints, paints, '内容没变的重扫不应重画');

    /* 新回复到达：只重查原最新（收掉选项）与当前最新（补最终标记），中间 28 楼不碰 */
    msgs.push({ mes: makeMes(30, false), isUser: false, reasoning: '' });
    chat.insertAdjacentHTML('beforeend', floorHtml(30, '第30楼正文。'));
    seen.length = 0;
    await act(async () => { cf.rescanRecent(); await tick(100); });
    assert.ok(seen.length > 0);
    assert.ok(seen.every((id) => id === 29 || id === 30), '只应访问原最新 29 楼与新最新 30 楼，实际：' + seen.join(','));
    assert.equal(chat.querySelector('.mes[mesid="29"] [data-kami-msg-host="options"]'), null, '原最新楼的行动选项应收掉');
    assert.ok(chat.querySelector('.mes[mesid="30"] .mes_text')!.shadowRoot!.querySelector('[data-k="msg-body"]'), '新最新楼应挂载正文外壳');
    await act(async () => { cf.stop(); await tick(10); });
  } finally {
    env.cleanup();
  }
});

test('消息前端：思维链与搜索资料收起时不排版，第一次展开后才交给统一管线', async () => {
  const env = makeEnv();
  try {
    const { createRuntime } = await import('../../src/frontend/runtime/index');
    const { ChatFrontend } = await import('../../src/frontend/message/tavern');
    const doc = env.dom.window.document;
    const rt = createRuntime(env.win);
    const chat = doc.getElementById('chat')!;
    const raw = '<out_body><introduction><nyaruko_think>显式思考内容</nyaruko_think><search_results>\n范围：测试\n- 事实一 [1]\n[1] https://example.com/a 来源甲\n</search_results></introduction><content>\u3000\u3000正文一段。</content></out_body>';
    const msgs = [{ mes: raw, isUser: false, reasoning: '' }];
    chat.innerHTML = floorHtml(0, '正文一段。');
    const calls: { md: string; reasoning: boolean }[] = [];
    const cf = new ChatFrontend({
      doc, hub: rt.hub(doc),
      chat: () => chat,
      getMessage: (id) => msgs[id] ? { ...msgs[id]! } : undefined,
      count: () => msgs.length,
      generating: () => false,
      format: (md, o) => { calls.push({ md, reasoning: !!o.reasoning }); return '<p>' + md.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</p>'; },
      onPick: () => ({ ok: true, message: '' })
    });
    await act(async () => { cf.start(); await tick(80); });
    const thinkHost = chat.querySelector('[data-kami-msg-host="think"]') as HTMLElement;
    const searchHost = chat.querySelector('[data-kami-msg-host="search"]') as HTMLElement;
    assert.ok(thinkHost && thinkHost.shadowRoot && searchHost && searchHost.shadowRoot, '思维链与搜索宿主应挂载');
    assert.equal(calls.some((c) => c.reasoning), false, '收起时不应排版思维链');
    assert.equal(calls.some((c) => c.md.includes('事实一')), false, '收起时不应排版搜索资料');
    assert.equal(thinkHost.querySelector('[slot="content"]'), null, '收起时思维链内容容器为空');
    assert.equal(searchHost.querySelector('[slot="content"]')!.childNodes.length, 0, '收起时搜索资料内容容器为空');
    assert.equal(thinkHost.shadowRoot!.querySelector('[data-k="msg-think"]')!.getAttribute('data-state'), 'closed');
    assert.equal(searchHost.shadowRoot!.querySelector('[data-k="msg-search"]')!.getAttribute('data-state'), 'closed');
    assert.ok(!thinkHost.shadowRoot!.textContent?.includes('显式思考内容'), '收起时不生成思维链 Markdown');
    assert.ok(!searchHost.shadowRoot!.textContent?.includes('事实一'), '收起时不生成搜索事实列表');

    /* 展开思维链：补排 Markdown，slot 接上页面 DOM 里的内容 */
    const thinkBtn = thinkHost.shadowRoot!.querySelector('[data-k="msg-think"] [data-k-part="toggle"]') as HTMLElement;
    await act(async () => { thinkBtn.click(); await tick(80); });
    assert.equal(thinkHost.shadowRoot!.querySelector('[data-k="msg-think"]')!.getAttribute('data-state'), 'open');
    assert.ok(calls.some((c) => c.reasoning && c.md.includes('显式思考内容')), '展开后思维链应交给统一管线排版');
    const thinkBox = thinkHost.querySelector('[slot="content"]') as HTMLElement | null;
    assert.ok(thinkBox && thinkBox.innerHTML.includes('显式思考内容'), '展开后思维链内容容器应被填充');
    assert.ok(thinkHost.shadowRoot!.querySelector('slot[name="content"]'), '展开后显示 slot 内容');

    /* 展开搜索资料：补排事实与来源 */
    const searchBtn = searchHost.shadowRoot!.querySelector('[data-k="msg-search"] [data-k-part="toggle"]') as HTMLElement;
    await act(async () => { searchBtn.click(); await tick(80); });
    assert.equal(searchHost.shadowRoot!.querySelector('[data-k="msg-search"]')!.getAttribute('data-state'), 'open');
    assert.ok(calls.some((c) => c.md.includes('事实一')), '展开后搜索资料应交给统一管线排版');
    const searchBox = searchHost.querySelector('[slot="content"]') as HTMLElement | null;
    assert.ok(searchBox && searchBox.innerHTML.includes('事实一'), '展开后搜索资料内容容器应被填充');
    await act(async () => { cf.stop(); await tick(10); });
  } finally {
    env.cleanup();
  }
});

/* ───────── 流式解析：优化前后的结果必须逐字段一致 ───────── */
function referenceSplit(raw: string): unknown {
  const takeTag = (s: string, tag: string) => {
    const open = s.indexOf('<' + tag + '>');
    if (open < 0) { return null; }
    const from = open + tag.length + 2;
    const close = s.indexOf('</' + tag + '>', from);
    return close < 0 ? { text: s.slice(from), closed: false } : { text: s.slice(from, close), closed: true };
  };
  const dropPartialTag = (s: string): string => s.replace(/<\/?[A-Za-z_]*$/, '');
  const known = ['nyaruko_think', 'out_body', 'introduction', 'content', 'appendix', 'options', 'search_results', 'summary', 'char_setting', 'image', 'medium', 'medium_content', 'image_Tag', 'MakeImage', 'god', 'scene_state'];
  const pick = (o: Record<string, unknown>, keys: string[]): string => { for (const k of keys) { const v = o[k]; if (typeof v === 'string' && v.trim()) { return v.trim(); } } return ''; };
  const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const normalize = (it: unknown): { title: string; type: string; content: string } | null => {
    if (typeof it === 'string' && it.trim()) { return { title: clip(it.trim(), 12), type: '其他', content: it.trim() }; }
    if (!it || typeof it !== 'object') { return null; }
    const o = it as Record<string, unknown>;
    const title = pick(o, ['title', '标题', 'name', '名称']);
    const type = pick(o, ['type', '类型', 'kind', 'category']);
    const content = pick(o, ['content', '内容', 'text', '文本', 'desc', '描述', 'description']);
    if (!title && !content) { return null; }
    return { title: title || clip(content, 12), type: type || '其他', content: content || title };
  };
  const parseOptions = (s: string) => {
    let data: unknown = null;
    try { data = JSON.parse(s); } catch (e) {
      const a = s.indexOf('['), b = s.lastIndexOf(']');
      if (a >= 0 && b > a) { try { data = JSON.parse(s.slice(a, b + 1)); } catch (e2) { data = null; } }
    }
    if (data && !Array.isArray(data) && Array.isArray((data as { options?: unknown[] }).options)) { data = (data as { options: unknown[] }).options; }
    if (!Array.isArray(data)) { return null; }
    const out = [];
    for (const it of data) { const item = normalize(it); if (item) { out.push(item); } }
    return out.length ? out : null;
  };
  const parsePartial = (s: string) => {
    const start = s.indexOf('[');
    if (start < 0) { return []; }
    const out: { title: string; type: string; content: string }[] = [];
    let inStr = false, escaped = false, depth = 0, objStart = -1, strStart = -1;
    for (let i = start + 1; i < s.length; i++) {
      const c = s[i]!;
      if (inStr) {
        if (escaped) { escaped = false; continue; }
        if (c === '\\') { escaped = true; continue; }
        if (c === '"') {
          inStr = false;
          if (depth === 0 && strStart >= 0) { try { const item = normalize(JSON.parse(s.slice(strStart, i + 1))); if (item) { out.push(item); } } catch (e) { /* ignore */ } strStart = -1; }
        }
        continue;
      }
      if (c === '"') { inStr = true; if (depth === 0) { strStart = i; } }
      else if (c === '{') { if (depth === 0) { objStart = i; } depth++; }
      else if (c === '}') {
        if (depth > 0) { depth--; }
        if (depth === 0 && objStart >= 0) { try { const item = normalize(JSON.parse(s.slice(objStart, i + 1))); if (item) { out.push(item); } } catch (e) { /* ignore */ } objStart = -1; }
      } else if (c === ']' && depth === 0) { break; }
    }
    return out;
  };
  raw = raw.replace(/<(offstage|world_threads|char_setting)>[\s\S]*?(?:<\/\1>|$)/gi, '');
  const think = takeTag(raw, 'nyaruko_think');
  const body = takeTag(raw, 'content');
  const opt = takeTag(raw, 'options');
  const search: unknown[] = [];
  const re = /<search_results>\s*([\s\S]*?)\s*<\/search_results>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) { search.push(m[0]); }
  const searchOpen = (raw.match(/<search_results>/g) || []).length;
  const searchClosed = (raw.match(/<\/search_results>/g) || []).length;
  let main = body;
  if (!main) {
    let rest = raw;
    rest = rest.replace(/<\/?(?:out_body|introduction|appendix)>/g, '');
    for (const t of known) { rest = rest.replace(new RegExp('<' + t + '>[\\s\\S]*?(?:</' + t + '>|$)', 'g'), ''); }
    main = rest.trim() ? { text: rest, closed: true } : null;
  }
  return {
    think: think ? { text: dropPartialTag(think.text).trim(), closed: think.closed } : null,
    searchPending: searchOpen > searchClosed,
    body: main ? { text: dropPartialTag(main.text), closed: main.closed } : null,
    options: opt ? { items: opt.closed ? (parseOptions(opt.text) || []) : parsePartial(opt.text), closed: opt.closed } : null
  };
}

test('流式解析：快速路径与旧逻辑在结构化、旧消息、半截标签与选项上结果一致', async () => {
  const { splitReply } = await import('../../src/frontend/message/parse');
  const samples = [
    '',
    '普通的一句话，没有标签。末尾半截<cont',
    '<content>正文一段</content>',
    '<out_body><introduction><nyaruko_think>思考</nyaruko_think><search_results>\n范围：测试\n- 事实 [1]\n[1] https://example.com/a 来源\n</search_results></introduction><content>　　正文。【专名】</content><appendix><options>[{"title":"甲","type":"行动","content":"走"}]</options></appendix></out_body>',
    '<out_body><introduction><search_results>\n范围：x',
    '<out_body><content>正文写到一半<app',
    '<nyaruko_think>想到一半',
    '<out_body><content>正文</content><appendix><options>[{"title":"甲","content":"第一"},{"title":"乙","content":"第二"}]</options></appendix></out_body>',
    '<out_body><content>正文</content><appendix><options>[{"title":"甲","content":"第一"}',
    '<out_body><content>正文</content><appendix><options>[{"title":"甲","content":"第一"},',
    '前文<offstage>暗线剧情</offstage>后文<content>正文</content>',
    '<char_setting>隐藏设定没有闭合<content>正文</content>',
    '<out_body><introduction>介绍</introduction><content>正文</content><appendix><options>[1, "字符串选项", {"标题":"中文键","内容":"中文值"}, {"name":"名"}]</options></appendix></out_body>',
    '<search_results>只有开头没有闭合',
    '<out_body><introduction>只有介绍</introduction></out_body>',
    '<image>图</image><content>正文</content>',
    '<out_body><content>正文</content><options>not json</options></out_body>'
  ];
  for (const raw of samples) {
    const got = splitReply(raw) as unknown as Record<string, unknown>;
    const ref = referenceSplit(raw) as Record<string, unknown>;
    /* search 内容来自专有解析器，不在参考实现里伪造；结构字段逐项对比 */
    assert.deepEqual(got.think, ref.think, 'think 不一致：' + raw);
    assert.deepEqual(got.body, ref.body, 'body 不一致：' + raw);
    assert.equal(got.searchPending, ref.searchPending, 'searchPending 不一致：' + raw);
    assert.deepEqual(got.options, ref.options, 'options 不一致：' + raw);
  }
});

test('流式追加复用已解析的搜索，半个标签、隐藏块、结束和回改与完整拆分一致', async () => {
  const {appendReply, splitReply} = await import('../../src/frontend/message/parse');
  let raw = '<nyaruko_think>结束</nyaruko_think><content>夜色';
  let reply = splitReply(raw);
  for (const tail of ['渐深', '。<offsta', 'ge>秘密', '</offstage>', '灯亮', '</cont', 'ent>', '<options>["回家"]</options>']) {
    const next = appendReply({raw, reply}, raw + tail);
    if (tail === '渐深') assert.equal(next.search, reply.search);
    raw += tail;
    assert.deepEqual(next, splitReply(raw));
    reply = next;
  }
  const edited = '<content>另一条';
  assert.deepEqual(appendReply({raw, reply}, edited), splitReply(edited));
});
