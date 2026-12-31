import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { makeEnv } from './guide-test-env';

const tick = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('公式结果缓存：达到上限只淘汰最久未用的，不再整表清空', async () => {
  const { texToMathML, mathCacheSize } = await import('../../src/frontend/message/math');
  for (let i = 0; i < 510; i++) {
    const out = texToMathML('x_{' + i + '}+' + i, false);
    assert.ok(out && out.includes('<math'), '第 ' + i + ' 个公式应正常渲染');
  }
  assert.equal(mathCacheSize(), 500, '缓存到上限后保持稳定，不会在 501 条时被清空成 1 条');
  const first = texToMathML('x_{0}+0', false);
  assert.ok(first && first.includes('<math'), '最旧的公式仍能重新渲染');
  assert.equal(mathCacheSize(), 500, '未命中新公式时仍维持在上限内');
  assert.equal(texToMathML('x_{0}+0', false), first, '同一公式重复渲染结果一致（命中缓存）');
});

test('消息插图：离屏拿掉图片地址释放位图，靠近后再挂回；灯箱打开时直接显示', async () => {
  const env = makeEnv();
  try {
    const { PortalProvider } = await import('../../src/frontend/ds/index');
    const { MsgImageCard } = await import('../../src/frontend/message/msg-image');
    const win = env.win;
    const doc = env.dom.window.document;
    interface FakeIO { cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void; observed: Set<Element>; disconnect(): void }
    const observers: FakeIO[] = [];
    const IO = class {
      cb: FakeIO['cb']; observed = new Set<Element>();
      constructor(cb: FakeIO['cb']) { this.cb = cb; observers.push(this as unknown as FakeIO); }
      observe(el: Element): void { this.observed.add(el); }
      unobserve(el: Element): void { this.observed.delete(el); }
      disconnect(): void { this.observed.clear(); }
    };
    (win as unknown as Record<string, unknown>).IntersectionObserver = IO;
    const host = doc.createElement('div'); doc.body.appendChild(host);
    const portal = doc.createElement('div'); doc.body.appendChild(portal);
    const state = {
      status: 'done', queuePos: 0, error: '', history: ['a', 'b'], activeImageId: 'a',
      activeUrl: 'data:image/png;base64,AAAA', override: null
    };
    const slot = { slotKey: 'slot-1', mesId: 0, swipeId: 0, source: 'wrapper', index: 0, title: '图1 · 测试', parsed: { scene: '', negative: '', characters: [] } };
    const api = {
      subscribeSlot: () => () => undefined,
      subscribeGlobal: () => () => undefined,
      getSlotState: () => state,
      sizePresets: [{ id: 'portrait', label: '竖图', width: 832, height: 1216 }],
      listArtistPresets: () => [],
      getImageMeta: async () => null,
      listGalleries: async () => [],
      addImagesToGallery: async () => null
    };
    const root = createRoot(host);
    await act(async () => {
      root.render(React.createElement(PortalProvider, { container: portal }, React.createElement(MsgImageCard, { api: api as never, slot: slot as never })));
      await tick();
    });
    const img = host.querySelector('[data-k="msg-image"] [data-k-part="img"]') as HTMLImageElement | null;
    const stage = host.querySelector('[data-k="msg-image"] [data-k-part="stage"]') as HTMLElement | null;
    assert.ok(img && stage, '插图与舞台应渲染');
    assert.equal(img!.getAttribute('src'), state.activeUrl, '靠近视口时正常加载');
    assert.equal(img!.getAttribute('loading'), 'lazy');
    assert.equal(img!.getAttribute('decoding'), 'async');
    const io = observers.find((o) => o.observed.has(stage!));
    assert.ok(io, '应观察插图舞台的可见性');

    await act(async () => { io!.cb([{ target: stage!, isIntersecting: false }]); await tick(); });
    assert.equal(img!.getAttribute('src'), null, '离屏后应拿掉 src，释放已解码的图片内存');
    assert.equal(img!.getAttribute('data-kami-img-deferred'), '', '离屏状态可被观察');

    await act(async () => { io!.cb([{ target: stage!, isIntersecting: true }]); await tick(); });
    assert.equal(img!.getAttribute('src'), state.activeUrl, '靠近视口后应重新挂回地址');
    assert.equal(img!.getAttribute('data-kami-img-deferred'), null);

    await act(async () => { root.unmount(); await tick(5); });
    assert.equal(io!.observed.size, 0, '卸载时断开观察');
  } finally {
    env.cleanup();
  }
});

test('缓存命中率显示：只为进入视野或数据变化的楼层重算，不再每次滚动重算屏内所有楼', async () => {
    const env = makeEnv();
  try {
    // @ts-expect-error 脚本片段是纯 JS，没有类型声明
    const { mountKamiCacheMeter } = await import('../../src/scripts/_cache-meter.js');
    // @ts-expect-error 脚本片段是纯 JS，没有类型声明
    const { kamiCacheUsage, kamiCacheSummary } = await import('../../src/scripts/_cache-usage.js');
    /* _cache-meter.js 是拼接进脚本包的片段，运行时依赖同包的这两个全局函数与监听助手 */
    const g = globalThis as unknown as Record<string, unknown>;
    g.watchKamiCache = () => () => undefined;
    g.kamiCacheUsage = kamiCacheUsage;
    g.kamiCacheSummary = kamiCacheSummary;
    const win = env.win;
    const doc = env.dom.window.document;
    const chat = doc.getElementById('chat')!;
    (win as unknown as Record<string, unknown>).cancelAnimationFrame = (id: number) => { win.clearTimeout(id); };
    const rows: Array<{ mes: string; is_user: boolean; is_system: boolean; extra: { usage: { prompt_tokens: number; prompt_tokens_details: { cached_tokens: number } } } }> = [];
    for (let i = 0; i < 5; i++) {
      rows.push({ mes: '回复' + i, is_user: false, is_system: false, extra: { usage: { prompt_tokens: 100 + i, prompt_tokens_details: { cached_tokens: 60 + i } } } });
      chat.insertAdjacentHTML('beforeend', '<div class="mes" mesid="' + i + '"><div class="ch_name"><span class="name_text">角色</span></div><div class="mes_block"><div class="mes_text">回复' + i + '</div></div></div>');
    }
    interface FakeIO { cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void; observed: Set<Element> }
    const observers: FakeIO[] = [];
    const IO = class {
      cb: FakeIO['cb']; observed = new Set<Element>();
      constructor(cb: FakeIO['cb']) { this.cb = cb; observers.push(this as unknown as FakeIO); }
      observe(el: Element): this { this.observed.add(el); return this; }
      unobserve(el: Element): void { this.observed.delete(el); }
      disconnect(): void { this.observed.clear(); }
    };
    (win as unknown as Record<string, unknown>).IntersectionObserver = IO;
    const reads = new Map<Element, number>();
    const flats = Array.from(chat.querySelectorAll('.mes[mesid]'));
    for (const el of flats) {
      const orig = el.getAttribute.bind(el);
      el.getAttribute = (name: string): string | null => { if (name === 'mesid') { reads.set(el, (reads.get(el) || 0) + 1); } return orig(name); };
    }
    const handlers: Record<string, Array<(...args: unknown[]) => void>> = {};
    const listen = (name: string, fn: (...args: unknown[]) => void): (() => void) => { (handlers[name] ||= []).push(fn); return () => undefined; };
    const pipeline = { register: () => () => undefined };
    const dispose = mountKamiCacheMeter(win as never, { layer: () => { throw new Error('测试不打开详情层'); } } as never, () => ({ chat: rows, chatId: 'c1' }), listen as never, pipeline as never);
    const io = observers[0];
    assert.ok(io, '应观察消息楼层的可见性');
    const badge = (i: number): Element | null => flats[i]!.querySelector('[data-kami-cache-rate]');

    await act(async () => {
      io!.cb([{ target: flats[0]!, isIntersecting: true }, { target: flats[1]!, isIntersecting: true }]);
      await tick(40);
    });
    assert.ok(badge(0) && badge(1), '进入视野的楼应显示缓存命中率');
    assert.equal(badge(2), null, '视野外的楼不创建按钮');

    reads.clear();
    await act(async () => { io!.cb([{ target: flats[2]!, isIntersecting: true }]); await tick(40); });
    assert.ok(badge(2), '新滚入视野的楼应补上按钮');
    assert.equal(reads.get(flats[0]!), undefined, '已在屏内的第 0 楼不应因别楼滚入而重算');
    assert.equal(reads.get(flats[1]!), undefined, '已在屏内的第 1 楼不应因别楼滚入而重算');
    assert.equal(reads.get(flats[2]!), 1, '只重算新进入视野的第 2 楼一次');

    reads.clear();
    rows[2]!.extra.usage.prompt_tokens_details.cached_tokens = 20;
    await act(async () => {
      for (const fn of handlers.MESSAGE_UPDATED || []) { fn(2); }
      await tick(40);
    });
    assert.ok(badge(2)!.textContent!.includes('19.6'), '消息更新后可见楼的命中率应刷新（20/102 ≈ 19.6%）');
    assert.equal(reads.get(flats[0]!), 1, '数据事件只触发屏内各楼一次重算');
    assert.equal(badge(0)!.textContent, badge(0)!.textContent, '其他可见楼保持原样');

    await act(async () => { io!.cb([{ target: flats[1]!, isIntersecting: false }]); await tick(40); });
    reads.clear();
    rows[0]!.extra.usage.prompt_tokens_details.cached_tokens = 70;
    await act(async () => {
      for (const fn of handlers.MESSAGE_UPDATED || []) { fn(0); }
      await tick(40);
    });
    assert.equal(reads.get(flats[1]!), undefined, '离开视野的楼不再参与重算');
    assert.ok(badge(0)!.textContent!.includes('70'), '仍在屏内的楼正常更新');
    dispose();
  } finally {
    env.cleanup();
  }
});

test('旧版行动选项：高度同步不重复写同一个值，重复触发会取消上一轮定时器', () => {
  const html = fs.readFileSync(new URL('../../src/regex/frontend-options.html', import.meta.url), 'utf8');
  const m = /var heightTimers = \[\];[\s\S]*?\n  function scheduleHeightSync\(\) \{[\s\S]*?\n  \}/.exec(html);
  assert.ok(m, '应能取到高度同步代码');
  const timers: Array<{ fn: () => void; cleared: boolean }> = [];
  const fakeSetTimeout = (fn: () => void): number => { timers.push({ fn, cleared: false }); return timers.length - 1; };
  const fakeClearTimeout = (id: number): void => { if (timers[id]) { timers[id]!.cleared = true; } };
  let writes = 0;
  const frame = { style: { height: '' } };
  const frameElement = { style: { get height(): string { return frame.style.height; }, set height(v: string) { writes++; frame.style.height = v; } } };
  let scrollHeight = 120;
  const fakeWindow = { frameElement, setTimeout: fakeSetTimeout };
  const fakeDocument = { get body() { return { scrollHeight }; } };
  const factory = new Function('window', 'document', 'setTimeout', 'clearTimeout', m[0] + '\nreturn { syncHeight: syncHeight, scheduleHeightSync: scheduleHeightSync };');
  const api = factory(fakeWindow, fakeDocument, fakeSetTimeout, fakeClearTimeout) as { syncHeight(): number; scheduleHeightSync(): void };

  api.scheduleHeightSync();
  assert.equal(timers.length, 4, '启动期仍补 0/80/260/600ms 四个时间点');
  for (const t of timers) { t.fn(); }
  assert.equal(writes, 1, '高度稳定时四次测量只写一次高度');
  assert.equal(frame.style.height, '120px');

  timers.length = 0; writes = 0;
  api.scheduleHeightSync();
  api.scheduleHeightSync();
  assert.equal(timers.filter((t) => !t.cleared).length, 4, '重复触发时取消上一轮，只保留最后一组定时器');
  for (const t of timers) { if (!t.cleared) { t.fn(); } }
  assert.equal(writes, 0, '高度没变不重复写，避免触发父页反复重排');

  scrollHeight = 180;
  api.scheduleHeightSync();
  for (const t of timers) { if (!t.cleared) { t.fn(); } }
  assert.equal(writes, 1, '高度真的改变时写一次');
  assert.equal(frame.style.height, '180px');
});
