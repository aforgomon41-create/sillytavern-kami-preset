import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act } from 'react';

function makeEnv(): { dom: JSDOM; win: Window & typeof globalThis; cleanup: () => void } {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="chat"></div></body></html>', { url: 'http://localhost/' });
  const win = dom.window as unknown as Window & typeof globalThis;
  const g = globalThis as unknown as Record<string, unknown>;
  const keys = ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'ShadowRoot', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'getComputedStyle', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT'];
  const descs: Record<string, PropertyDescriptor | undefined> = {};
  for (const k of keys) { descs[k] = Object.getOwnPropertyDescriptor(g, k); }
  const setProp = (k: string, v: unknown) => { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); };
  setProp('window', win); setProp('document', win.document); setProp('navigator', win.navigator);
  setProp('HTMLElement', win.HTMLElement); setProp('Element', win.Element); setProp('Node', win.Node);
  setProp('ShadowRoot', win.ShadowRoot); setProp('DocumentFragment', win.DocumentFragment);
  setProp('MutationObserver', win.MutationObserver); setProp('CustomEvent', win.CustomEvent); setProp('Event', win.Event);
  setProp('getComputedStyle', win.getComputedStyle.bind(win)); setProp('localStorage', win.localStorage);
  setProp('IS_REACT_ACT_ENVIRONMENT', true);
  if (!win.matchMedia) { (win as unknown as Record<string, unknown>).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }); }
  setProp('matchMedia', (win as unknown as Record<string, unknown>).matchMedia);
  if (!win.ResizeObserver) { (win as unknown as Record<string, unknown>).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }; }
  setProp('ResizeObserver', (win as unknown as Record<string, unknown>).ResizeObserver);
  win.Element.prototype.scrollIntoView = function () {};
  const proto = win.Element.prototype as unknown as Record<string, unknown>;
  proto.getAnimations = function () { return []; };
  try { (win.HTMLCanvasElement.prototype as unknown as Record<string, unknown>).getContext = () => null; } catch (e) { /* ignore */ }
  (win.ShadowRoot.prototype as unknown as Record<string, unknown>).getAnimations = function () { return []; };
  return { dom, win, cleanup: () => { for (const k of keys) { const d = descs[k]; if (d) { Object.defineProperty(g, k, d); } else { delete g[k]; } } } };
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 40));

function makeFallbackPre(comp: 'search' | 'options' | 'think'): string {
  return '<pre><code>&lt;!doctype html&gt;&lt;html&gt;&lt;body&gt;&lt;div class="kami-root" data-kami-comp="' + comp + '"&gt;&lt;/div&gt;&lt;/body&gt;&lt;/html&gt;</code></pre>';
}

function makeForeignHtmlPre(label: string): string {
  return '<pre><code>&lt;!doctype html&gt;&lt;html&gt;&lt;body&gt;&lt;div class="ruby-status"&gt;' + label + '&lt;/div&gt;&lt;/body&gt;&lt;/html&gt;</code></pre>';
}

function makePlainCodePre(code: string): string {
  return '<pre><code>' + code + '</code></pre>';
}

test('ChatFrontend hides and restores bare fallback <pre> blocks when .TH-render is wiped', async () => {
  const env = makeEnv();
  try {
    const { createRuntime } = await import('../../src/frontend/runtime/index');
    const doc = env.dom.window.document;
    const rt = createRuntime(env.win);
    const chat = doc.getElementById('chat')!;
    const rawMes = [
      '<nyaruko_think>思考</nyaruko_think>',
      '<out_body>',
      '<introduction><search_results>范围：测试\n- 事实 [1]\n[1] https://example.com 资料</search_results></introduction>',
      '<content>正文一段。</content>',
      '<appendix><options>[{"title":"甲","type":"行动","content":"走"}]</options></appendix>',
      '</out_body>'
    ].join('\n');

    const initialHtml =
      '<p>正文一段。</p>' +
      makeFallbackPre('search') +
      makeForeignHtmlPre('RUBY状态栏') +
      makePlainCodePre('const x = 1;') +
      makeFallbackPre('options');

    chat.innerHTML = '<div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">' + initialHtml + '</div></div></div>';
    const parts: Record<string, boolean> = { body: true, think: true, search: true, options: true };

    const cf = rt.chatFrontend({
      chat: () => chat,
      getMessage: (id) => id === 0 ? { mes: rawMes, isUser: false, reasoning: '' } : undefined,
      count: () => 1,
      generating: () => false,
      parts: () => parts,
      onPick: () => ({ ok: true, message: '' })
    });

    act(() => { cf.start(); });
    await tick();

    const text = chat.querySelector('.mes_text')!;
    const pres = Array.from(text.querySelectorAll('pre'));
    assert.equal(pres.length, 4, '4 bare <pre> blocks present');

    assert.equal(pres[0]!.getAttribute('data-kami-msg-hidden'), 'search', 'bare search fallback <pre> hidden');
    assert.equal(pres[0]!.childNodes.length, 0, 'bare search fallback <pre> children stashed');

    assert.equal(pres[1]!.getAttribute('data-kami-msg-hidden'), null, 'non-Kami HTML <pre> untouched');
    assert.equal(pres[1]!.childNodes.length, 1, 'non-Kami HTML <pre> children intact');
    assert.ok(pres[1]!.textContent?.includes('RUBY状态栏'));

    assert.equal(pres[2]!.getAttribute('data-kami-msg-hidden'), null, 'plain code <pre> untouched');
    assert.equal(pres[2]!.textContent, 'const x = 1;');

    assert.equal(pres[3]!.getAttribute('data-kami-msg-hidden'), 'options', 'bare options fallback <pre> hidden');
    assert.equal(pres[3]!.childNodes.length, 0, 'bare options fallback <pre> children stashed');

    // Turning off options part restores bare options <pre> losslessly
    parts.options = false;
    act(() => { cf.refresh(); });
    await tick();
    assert.equal(pres[3]!.getAttribute('data-kami-msg-hidden'), null, 'options bare <pre> unhidden when part disabled');
    assert.equal(pres[3]!.childNodes.length, 1, 'options bare <pre> code child restored');
    assert.ok(pres[3]!.textContent?.includes('data-kami-comp="options"'));
    assert.equal(pres[0]!.getAttribute('data-kami-msg-hidden'), 'search', 'search bare <pre> remains hidden');

    // Simulate updateMessageBlock overwriting .mes_text with brand-new bare <pre> nodes
    parts.options = true;
    act(() => {
      text.innerHTML = '<p>新正文。</p>' + makeFallbackPre('search') + makeFallbackPre('options') + makeForeignHtmlPre('RUBY状态栏2');
    });
    await tick();
    const pres2 = Array.from(text.querySelectorAll('pre'));
    assert.equal(pres2.length, 3);
    assert.equal(pres2[0]!.getAttribute('data-kami-msg-hidden'), 'search', 'replaced bare search <pre> auto-hidden via MutationObserver');
    assert.equal(pres2[0]!.childNodes.length, 0);
    assert.equal(pres2[1]!.getAttribute('data-kami-msg-hidden'), 'options', 'replaced bare options <pre> auto-hidden via MutationObserver');
    assert.equal(pres2[1]!.childNodes.length, 0);
    assert.equal(pres2[2]!.getAttribute('data-kami-msg-hidden'), null, 'replaced non-Kami HTML <pre> remains untouched');

    // stop() restores all hidden bare <pre> nodes losslessly
    act(() => { cf.stop(); });
    assert.equal(pres2[0]!.getAttribute('data-kami-msg-hidden'), null, 'stop() restores search bare <pre>');
    assert.equal(pres2[0]!.childNodes.length, 1);
    assert.equal(pres2[1]!.getAttribute('data-kami-msg-hidden'), null, 'stop() restores options bare <pre>');
    assert.equal(pres2[1]!.childNodes.length, 1);
  } finally {
    env.cleanup();
  }
});
