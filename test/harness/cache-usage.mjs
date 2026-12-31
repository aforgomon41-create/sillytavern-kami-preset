import assert from 'node:assert/strict';
import { kamiCacheUsage as read, kamiCacheReader, kamiCacheSummary, kamiCacheCostSummary, kamiCacheRecord, kamiCacheSample, kamiCacheMerge, kamiCacheTotals, watchKamiCache } from '../../src/scripts/_cache-usage.js';
import { kamiResponsePipeline } from '../../src/scripts/_response-pipeline.js';

const openai = { usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 80 } } };
const deepseek = { usage: { prompt_cache_hit_tokens: 20, prompt_cache_miss_tokens: 180 } };
const anthropic = { message: { usage: { input_tokens: 10, cache_creation_input_tokens: 30, cache_read_input_tokens: 60 } } };
const gemini = { usageMetadata: { promptTokenCount: 60, cachedContentTokenCount: 0 } };
const sample = { input: 100, hit: 80 };
assert.deepEqual(read(openai), sample);
assert.deepEqual(read(deepseek), { input: 200, hit: 20 });
assert.deepEqual(read(anthropic), { input: 100, hit: 60 });
assert.deepEqual(read(gemini), { input: 60, hit: 0 });
assert.deepEqual(read({response:{usage:{input_tokens:120,input_tokens_details:{cached_tokens:12}}}}), {input:120,hit:12});
assert.deepEqual(read({prompt_tokens:5}), {input:5,hit:null});
assert.equal(read({output_tokens:3}), null);
for (const hit of [-1, Infinity, '2', 201, null]) assert.equal(read({prompt_tokens:200,cached_tokens:hit}).hit,null);
assert.deepEqual(kamiCacheSummary([read(openai),read(deepseek),null,read({prompt_tokens:800})]),{input:300,hit:100,samples:2});
const wire = 'data: '+JSON.stringify({ choices:[{delta:{content:'{} "中\\"'}}] })+'\r\n\r\ndata: '+JSON.stringify(openai)+'\n\ndata: [DONE]\n\n';
const bytes = new TextEncoder().encode(wire);
for (let cut=0;cut<=bytes.length;cut++) {
  const rows=[], consume=kamiCacheReader(x=>rows.push(x));
  consume(bytes.slice(0,cut)); consume(bytes.slice(cut));
  assert.deepEqual(rows,[sample]);
}
const host = {location:new URL('http://localhost:8000/'),fetch:async()=>new Response(wire,{headers:{'content-type':'text/event-stream'}})};
const original=host.fetch;
const ctx={chatId:'A',characterId:1,chat:[{is_user:true},{swipe_id:1,swipe_info:[{extra:{}},{extra:{}}]}]};
const events={},listen=(k,f)=>{events[k]=f};
const release=watchKamiCache(host,kamiResponsePipeline(host),()=>ctx,listen,()=>{});
const run=async(type='normal')=>{const r=await host.fetch('/api/backends/chat-completions/generate',{body:JSON.stringify({type,messages:[]})});assert.equal(await r.text(),wire)};
await run('quiet'); events.MESSAGE_RECEIVED(1);assert.equal(ctx.chat[1].extra,undefined);
host.__kamiBgRawActive=true;await run();host.__kamiBgRawActive=false;events.MESSAGE_RECEIVED(1);assert.equal(ctx.chat[1].extra,undefined);
await run();ctx.chatId='B';events.MESSAGE_RECEIVED(1);assert.equal(ctx.chat[1].extra,undefined);
await run(); events.GENERATION_STOPPED();events.MESSAGE_RECEIVED(1);assert.equal(ctx.chat[1].extra,undefined);
await run('swipe');events.GENERATION_ENDED();await new Promise(resolve=>setTimeout(resolve,5));events.MESSAGE_RECEIVED(1);
assert.deepEqual(ctx.chat[1].extra.kamiCacheUsage,sample);
assert.deepEqual(ctx.chat[1].swipe_info[1].extra.kamiCacheUsage,sample);
assert.equal(ctx.chat[1].swipe_info[0].extra.kamiCacheUsage,undefined);
release();assert.equal(host.fetch,original);
console.log('缓存命中率：用量格式、有效样本、流分片、后台排除、候选与切聊天检查通过');

// 模拟平板进卡。缓存标记仅在楼层靠近屏幕时挂载，切卡后迟到的回调不能补写旧楼层。
{
  const { JSDOM } = await import('jsdom');
  const { readFileSync } = await import('node:fs');
  const { runInNewContext } = await import('node:vm');
  const source = readFileSync(new URL('../../src/scripts/_cache-meter.js', import.meta.url), 'utf8');
  const mount = runInNewContext(source.replace('export function', 'function')+'\nmountKamiCacheMeter',
    { watchKamiCache, kamiCacheUsage: read, kamiCacheSummary, kamiCacheCostSummary, kamiCacheRecord });
  const win = new JSDOM('<div id="chat"></div>', { url: host.location.href }).window;
  const root = win.document.getElementById('chat'), watched = new Set(), frames = new Set();
  let notify;
  win.fetch = original;
  win.IntersectionObserver = class {
    constructor(fn) { notify = fn; }
    observe(el) { watched.add(el); }
    unobserve(el) { watched.delete(el); }
    disconnect() { watched.clear(); }
  };
  win.requestAnimationFrame = f => { frames.add(f); return f; };
  win.cancelAnimationFrame = f => frames.delete(f);
  const flush = () => { for (const f of frames) f(); frames.clear(); };
  const rows = Array.from({length:240}, (_,i)=>({is_user:i%2===0}));
  root.innerHTML = rows.map((_,i)=>'<div class="mes" mesid="'+i+'"><div class="ch_name"></div></div>').join('');
  const stop = mount(win, {}, ()=>({chat:rows}), listen, kamiResponsePipeline(win));
  const show = (...els) => {
    notify(els.map(target=>({target,isIntersecting:true})));
    flush();
  };
  const badges = () => root.querySelectorAll('[data-kami-cache-rate]');
  const last = root.lastElementChild;
  assert.equal(watched.size,240);
  assert.equal(badges().length,0);
  show(last, last.previousElementSibling);
  assert.equal(badges().length,1);
  rows[239].extra = {kamiCacheUsage:sample};
  events.MESSAGE_SWIPED(239); flush();
  assert.equal(badges()[0].textContent,'缓存 80%');
  show(root.children[1],last);
  assert.equal(badges().length,2);
  root.replaceChildren();
  await Promise.resolve();
  assert.equal(watched.size,0);
  last.querySelector('button').remove();
  show(last);
  assert.equal(last.querySelector('button'),null);
  root.append(last);
  await Promise.resolve();
  show(last);
  assert.equal(badges().length,1);
  stop();
  assert.equal(watched.size,0);
  assert.equal(badges().length,0);
  win.close();
  console.log('平板长聊天：按需挂载、切候选、切聊天和卸载检查通过');
}

/* ── 费用与工具箱统计：只认可信 OpenRouter 直连明确报告的 usage.cost ── */
{
  const sse = frames => frames.map(frame => 'data: ' + JSON.stringify(frame) + '\n\n').join('');
  const openRouter = { chat_completion_source: 'openrouter', model: 'openai/gpt-x' };
  const makeSession = (chat, respond) => {
    const listeners = {};
    const host = {
      location: new URL('http://localhost:8000/'),
      fetch: async (input, init) => respond(JSON.parse(init.body))
    };
    const original = host.fetch;
    const ctx = { chatId: 'cost-chat', characterId: 7, chat };
    const listen = (name, fn) => { (listeners[name] || (listeners[name] = [])).push(fn); };
    const release = watchKamiCache(host, kamiResponsePipeline(host), () => ctx, listen, () => {});
    const run = async body => {
      const response = await host.fetch('/api/backends/chat-completions/generate', {
        body: JSON.stringify({ type: 'normal', messages: [], ...body })
      });
      await response.text();
    };
    const emit = (name, ...args) => { (listeners[name] || []).forEach(fn => fn(...args)); };
    return { host, ctx, run, emit, release, original };
  };

  // 旧函数返回形状不变，即使响应多带了金额字段。
  assert.deepEqual(read({ usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 80 }, cost: 0.12 } }), sample);

  const chat = [{ is_user: true }, { swipe_id: 1, swipe_info: [{ extra: {} }, { extra: {} }] }];
  let reply = sse([
    { usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 20 }, cost: 0.001 } },
    { usage: { prompt_tokens: 200, prompt_tokens_details: { cached_tokens: 80 }, cost: 0.003 } },
    { usage: { completion_tokens: 10 } },
    { usage: { prompt_tokens: 200, completion_tokens: 12, cost: 0.003 } }
  ]);
  const main = makeSession(chat, () => new Response(reply, { headers: { 'content-type': 'text/event-stream' } }));
  assert.equal(typeof main.host.KamiCacheStats.get, 'function');
  assert.equal(typeof main.host.KamiCacheStats.subscribe, 'function');
  assert.deepEqual(main.host.KamiCacheStats.get(), {
    input: 0, hit: 0, samples: 0, rows: 1, costUsd: null, costSamples: 0, last: null
  });
  await main.run(openRouter);
  main.emit('MESSAGE_RECEIVED', 1);
  assert.deepEqual(chat[1].extra.kamiCacheUsage, {
    input: 200, hit: 80, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.003
  });
  assert.deepEqual(chat[1].swipe_info[1].extra.kamiCacheUsage, chat[1].extra.kamiCacheUsage);
  assert.equal(chat[1].swipe_info[0].extra.kamiCacheUsage, undefined);
  assert.deepEqual(main.host.KamiCacheStats.get(), {
    input: 200, hit: 80, samples: 1, rows: 1, costUsd: 0.003, costSamples: 1,
    last: { input: 200, hit: 80, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.003 }
  });

  // 没有命中字段也要保存费用；累计只计有效命中样本，金额独立累计。
  chat.push({});
  reply = sse([{ usage: { prompt_tokens: 50, completion_tokens: 10, cost: 0.0025 } }]);
  await main.run(openRouter);
  main.emit('MESSAGE_RECEIVED', 2);
  assert.deepEqual(chat[2].extra.kamiCacheUsage, {
    input: 50, hit: null, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.0025
  });
  assert.deepEqual(main.host.KamiCacheStats.get(), {
    input: 200, hit: 80, samples: 1, rows: 2, costUsd: 0.0055, costSamples: 2,
    last: { input: 50, hit: null, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.0025 }
  });

  // 后续只有金额、没有输入计数的帧不能抹掉已收到的命中量。
  chat.push({});
  reply = sse([
    { usage: { prompt_tokens: 30, prompt_tokens_details: { cached_tokens: 10 } } },
    { usage: { cost: 0.004 } }
  ]);
  await main.run(openRouter);
  main.emit('MESSAGE_RECEIVED', 3);
  assert.deepEqual(chat[3].extra.kamiCacheUsage, {
    input: 30, hit: 10, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.004
  });
  assert.deepEqual(main.host.KamiCacheStats.get(), {
    input: 230, hit: 90, samples: 2, rows: 3, costUsd: 0.0095, costSamples: 3,
    last: { input: 30, hit: 10, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.004 }
  });

  // 切换候选只取选中那份；选中候选没有记录时，不能借顶层副本充数。
  let notified = 0;
  const off = main.host.KamiCacheStats.subscribe(() => { notified++; });
  chat[1].swipe_info[0].extra.kamiCacheUsage = {
    input: 100, hit: 20, provider: 'openrouter', model: 'other/model', costUsd: 0.001
  };
  chat[1].swipe_id = 0;
  main.emit('MESSAGE_SWIPED', 1);
  assert.ok(notified > 0);
  assert.deepEqual(main.host.KamiCacheStats.get(), {
    input: 130, hit: 30, samples: 2, rows: 3, costUsd: 0.0075, costSamples: 3,
    last: { input: 30, hit: 10, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.004 }
  });
  chat[1].swipe_info.push({ extra: {} });
  chat[1].swipe_id = 2;
  main.emit('MESSAGE_SWIPED', 1);
  assert.deepEqual(main.host.KamiCacheStats.get(), {
    input: 30, hit: 10, samples: 1, rows: 3, costUsd: 0.0065, costSamples: 2,
    last: { input: 30, hit: 10, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.004 }
  });
  chat[1].swipe_id = 1;
  main.emit('MESSAGE_SWIPED', 1);
  assert.equal(main.host.KamiCacheStats.get().input, 230);
  off();
  const afterOff = notified;
  main.emit('MESSAGE_SWIPED', 1);
  assert.equal(notified, afterOff);

  // 切聊天后按新聊天的当前候选重算。
  main.ctx.chat = [{ is_user: true }, { extra: { kamiCacheUsage: { input: 10, hit: 5, provider: 'openai', model: 'm' } } }, { is_user: false, extra: { kamiCacheUsage: { input: 20, hit: null } } }];
  main.emit('CHAT_CHANGED');
  assert.deepEqual(main.host.KamiCacheStats.get(), {
    input: 10, hit: 5, samples: 1, rows: 2, costUsd: null, costSamples: 0,
    last: { input: 20, hit: null }
  });
  main.release();
  assert.equal(main.host.KamiCacheStats, undefined);
  assert.equal(main.host.fetch, main.original);
  off();
  main.release();

  // 请求来源不可信、被代理/BYOK 改动或响应自报 BYOK、上游成本更大时，一律不记录金额。
  async function recordFor(body, usage) {
    const rows = [{ is_user: true }, {}];
    const session = makeSession(rows, () => new Response(sse([{ usage }]), { headers: { 'content-type': 'text/event-stream' } }));
    await session.run(body);
    session.emit('MESSAGE_RECEIVED', 1);
    const record = rows[1].extra?.kamiCacheUsage;
    const snapshot = session.host.KamiCacheStats.get();
    session.release();
    return { record, snapshot };
  }
  const counted = { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 80 }, cost: 0.01 };
  const official = {chat_completion_source:'custom', custom_url:'https://openrouter.ai/api/v1',
    model:'google/test',custom_include_body:'session_id: "kami-' + 'a'.repeat(32) + '"'};
  const direct = await recordFor(official,counted);
  assert.equal(direct.record.provider,'openrouter');
  assert.equal(direct.snapshot.costUsd,0.01);
  const noCost = [
    [{...official, custom_url:'https://other.example/api/v1'},counted],
    [{...official, custom_include_body:'byok: true'},counted],
    [{ chat_completion_source: 'openai', model: 'gpt' }, counted],
    [{ ...openRouter, reverse_proxy: 'https://proxy.example/v1' }, counted],
    [{ ...openRouter, proxy_password: 'secret' }, counted],
    [{ ...openRouter, custom_url: 'https://custom.example/v1' }, counted],
    [{ ...openRouter, custom_include_body: '{"provider":{"byok":true}}' }, counted],
    [{ ...openRouter, custom_include_headers: '{"x-test":"1"}' }, counted],
    [{ ...openRouter, use_byok: true }, counted],
    [{ ...openRouter, byok: { openai: 'key' } }, counted],
    [{ ...openRouter, provider: { byok: true } }, counted],
    [openRouter, { ...counted, is_byok: true }],
    [openRouter, { ...counted, cost_details: { upstream_inference_cost: 0.02 } }],
    [openRouter, { prompt_tokens: 100, cost_details: { upstream_inference_cost: 0.02 } }],
    [openRouter, { ...counted, cost: '0.01' }],
    [openRouter, { ...counted, cost: -0.01 }],
    [openRouter, { prompt_tokens: 100 }]
  ];
  for (const [body, usage] of noCost) {
    const { record, snapshot } = await recordFor(body, usage);
    assert.equal(record.costUsd, undefined, JSON.stringify(body));
    assert.equal(snapshot.costUsd, null);
    assert.equal(snapshot.costSamples, 0);
  }
  const nonOr = await recordFor({ chat_completion_source: 'openai', model: 'gpt' }, counted);
  assert.equal(nonOr.record.provider, 'openai');
  assert.equal(nonOr.record.model, 'gpt');
  assert.equal(nonOr.snapshot.input, 100);
  assert.equal(nonOr.snapshot.hit, 80);

  const zero = await recordFor(openRouter, { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 80 }, cost: 0 });
  assert.equal(zero.record.costUsd, 0);
  assert.equal(zero.snapshot.costUsd, 0);
  assert.equal(zero.snapshot.costSamples, 1);
  const withUpstream = await recordFor(openRouter, {
    prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 80 }, cost: 0.02,
    is_byok: false, cost_details: { upstream_inference_cost: 0.01 }
  });
  assert.equal(withUpstream.record.costUsd, 0.02);
  const tiny = await recordFor(openRouter, { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 80 }, cost: 0.000123 });
  assert.equal(tiny.record.costUsd, 0.000123);
  assert.equal(tiny.snapshot.costUsd, 0.000123);

  for (const bad of [NaN, Infinity, -Infinity, -1, '0.01', null]) {
    const sample = kamiCacheSample({ usage: { prompt_tokens: 100, cost: bad } }, { costTrusted: true, provider: 'openrouter', model: 'm' });
    assert.equal(sample.costUsd, undefined);
  }
  assert.equal(kamiCacheSample({ usage: { prompt_tokens: 100, cost: 0.01, is_byok: true } }, { costTrusted: true }).costUsd, undefined);
  assert.equal(kamiCacheSample({ usage: { prompt_tokens: 100, cost: 0.01 } }, { costTrusted: false }).costUsd, undefined);
  assert.equal(kamiCacheSample({ usage: { prompt_tokens: 100, cost: 0.01 } }, { costTrusted: true, provider: 'openrouter', model: 'm' }).costUsd, 0.01);
  assert.deepEqual(kamiCacheMerge({ input: 100, hit: 80, costUsd: 0.01 }, { costUsd: 0.005 }), { input: 100, hit: 80, costUsd: 0.005 });
  assert.deepEqual(kamiCacheMerge({ input: 100, hit: 80, costUsd: 0.01 }, { input: 200 }), { input: 200, hit: 80, costUsd: 0.01 });

  // 金额汇总可与命中样本独立：命中缺失不充零，金额仍计入；浮点尾数归一。
  const totals = kamiCacheTotals(() => ({ chat: [
    { is_user: true },
    { extra: { kamiCacheUsage: { input: 100, hit: null, costUsd: 0.1, provider: 'openrouter', model: 'm' } } },
    { extra: { kamiCacheUsage: { input: null, hit: null, costUsd: 0.2 } } },
    { extra: { kamiCacheUsage: { input: 50, hit: 20 } } }
  ] }));
  assert.deepEqual(totals, {
    input: 50, hit: 20, samples: 1, rows: 3, costUsd: 0.3, costSamples: 2,
    last: { input: 50, hit: 20 }
  });

  const missing = kamiCacheTotals(() => ({chat:[{extra:{kamiCacheUsage:{input:5,hit:2,costUsd:1}}},{}]}));
  assert.equal(missing.last,null);
  assert.equal(missing.costUsd,1);
  // HTTP 失败、抛错、流中错误帧（包括先到用量后报错）都不写成样本。
  for (const mode of ['http', 'throw', 'frame', 'late-frame']) {
    const rows = [{ is_user: true }, {}];
    const session = makeSession(rows, () => {
      if (mode === 'throw') throw new Error('network');
      if (mode === 'http') return new Response(sse([{ usage: { prompt_tokens: 100, cost: 0.5 } }]), { status: 500 });
      const frames = mode === 'frame'
        ? [{ error: { message: 'bad' }, usage: { prompt_tokens: 100, cost: 0.5 } }]
        : [{ usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 20 }, cost: 0.5 } }, { error: { message: 'bad' } }];
      return new Response(sse(frames), { headers: { 'content-type': 'text/event-stream' } });
    });
    if (mode === 'throw') await assert.rejects(session.run(openRouter));
    else await session.run(openRouter);
    session.emit('MESSAGE_RECEIVED', 1);
    assert.equal(rows[1].extra, undefined, mode);
    assert.equal(session.host.KamiCacheStats.get().costUsd, null, mode);
    session.release();
  }

  // 正常结束但没有用量：保留请求来源，计数与金额保持空，绝不写 0。
  const emptySession = makeSession([{ is_user: true }, {}], () => new Response(sse([{ choices: [{ delta: { content: 'ok' } }] }])));
  await emptySession.run(openRouter);
  emptySession.emit('MESSAGE_RECEIVED', 1);
  assert.deepEqual(emptySession.ctx.chat[1].extra.kamiCacheUsage, { input: null, hit: null, provider: 'openrouter', model: 'openai/gpt-x' });
  assert.deepEqual(emptySession.host.KamiCacheStats.get(), {
    input: 0, hit: 0, samples: 0, rows: 1, costUsd: null, costSamples: 0,
    last: { input: null, hit: null, provider: 'openrouter', model: 'openai/gpt-x' }
  });
  emptySession.release();

  console.log('缓存费用：累计合并、缺数不补零、来源与金额可信性、候选/聊天隔离、统计 API 与卸载检查通过');
}

/* ── 楼层详情：显示来源和本次接口报告金额，没有金额时显示未提供 ── */
{
  const { JSDOM } = await import('jsdom');
  const { readFileSync } = await import('node:fs');
  const { runInNewContext } = await import('node:vm');
  const source = readFileSync(new URL('../../src/scripts/_cache-meter.js', import.meta.url), 'utf8');
  const mount = runInNewContext(source.replace('export function', 'function') + '\nmountKamiCacheMeter',
    { watchKamiCache, kamiCacheUsage: read, kamiCacheSummary, kamiCacheCostSummary, kamiCacheRecord });
  const win = new JSDOM('<div id="chat"></div>', { url: 'http://localhost:8000/' }).window;
  const root = win.document.getElementById('chat'), frames = new Set();
  let opened = null, notify = null;
  const rt = {
    React: { createElement: function (type, props) { return { type, props: props || {}, children: Array.prototype.slice.call(arguments, 2) }; } },
    layer: () => ({ open: (id, node) => { opened = { id, node }; }, close: () => {} }),
    ds: { Dialog: 'Dialog', Button: 'Button' }
  };
  win.fetch = async () => new Response('', { status: 200 });
  win.IntersectionObserver = class { constructor(fn) { notify = fn; } observe() {} unobserve() {} disconnect() {} };
  win.requestAnimationFrame = f => { frames.add(f); return f; };
  win.cancelAnimationFrame = f => frames.delete(f);
  const rows = [
    { is_user: true },
    { extra: { kamiCacheUsage: { input: 100, hit: 80, provider: 'openrouter', model: 'openai/gpt-x', costUsd: 0.0123 } } },
    { extra: { kamiCacheUsage: { input: 50, hit: null, provider: 'openai', model: 'gpt-4o-mini' } } },
    {}
  ];
  root.innerHTML = rows.map((_, i) => '<div class="mes" mesid="' + i + '"><div class="ch_name"></div></div>').join('');
  const stop = mount(win, rt, () => ({ chat: rows }), () => {}, kamiResponsePipeline(win));
  assert.equal(typeof win.KamiCacheStats.get, 'function');
  notify(Array.from(root.children).map(target => ({ target, isIntersecting: true })));
  for (const f of frames) f();
  frames.clear();
  const text = node => {
    if (node == null || node === false) return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(text).join(' ');
    return Array.isArray(node.children) ? node.children.map(text).join(' ') : '';
  };
  const openRow = i => {
    const badge = root.querySelector('.mes[mesid="' + i + '"] [data-kami-cache-rate]');
    assert.ok(badge, 'row ' + i + ' badge');
    badge.click();
    assert.equal(opened.id, 'kami-cache-details');
    return text(opened.node);
  };
  const first = openRow(1);
  assert.ok(first.includes('来源：OpenRouter · openai/gpt-x'));
  assert.ok(first.includes('本次接口报告金额：US$0.0123'));
  assert.ok(first.includes('当前聊天接口报告金额：US$0.0123（1 条）'));
  const second = openRow(2);
  assert.ok(second.includes('来源：OpenAI · gpt-4o-mini'));
  assert.ok(second.includes('本次接口报告金额：未提供'));
  const missing = openRow(3);
  assert.ok(missing.includes('来源：未提供'));
  assert.ok(missing.includes('本次接口报告金额：未提供'));
  assert.ok(missing.includes('当前聊天接口报告金额：US$0.0123（1 条）'));
  stop();
  assert.equal(win.KamiCacheStats, undefined);
  assert.equal(root.querySelectorAll('[data-kami-cache-rate]').length, 0);
  win.close();
  console.log('楼层详情：来源、本次接口报告金额、无金额显示未提供与卸载检查通过');
}
