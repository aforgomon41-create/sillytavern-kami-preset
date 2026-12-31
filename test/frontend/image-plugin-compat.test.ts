import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { JSDOM } from 'jsdom';
import { StyleHub } from '../../src/frontend/skin-engine/sheets';
import { ChatFrontend, type MsgPartId, type TavernMessage } from '../../src/frontend/message/tavern';
import { EXTERNAL_IMG_SEL, bodyCss, markBody } from '../../src/frontend/message/body-style';
import type { ImageSlotApi, ImageSlotContext } from '../../src/frontend/message/msg-image';
import type { ResumeBarApi, ResumeBarSnapshot } from '../../src/frontend/message/msg-resume';
import type { WorldThreadsApi } from '../../src/frontend/message/msg-threads';

function withDomGlobals<T>(dom: JSDOM, fn: () => T | Promise<T>): Promise<T> {
  const win = dom.window as unknown as Record<string, unknown>;
  const keys = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Text', 'NodeFilter', 'MutationObserver', 'CustomEvent', 'navigator', 'getComputedStyle', 'CSSStyleSheet', 'requestAnimationFrame', 'cancelAnimationFrame'];
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const k of keys) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    if (k in win && win[k] !== undefined) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: win[k] });
    }
  }
  const prevAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });
  return Promise.resolve().then(fn).finally(() => {
    if (prevAct) { Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', prevAct); }
    else { delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT; }
    for (const [k, desc] of saved) {
      if (desc) { Object.defineProperty(globalThis, k, desc); }
      else { delete (globalThis as Record<string, unknown>)[k]; }
    }
    dom.window.close();
  });
}

function flushMicrotasks(n = 6): Promise<void> {
  let p = Promise.resolve();
  for (let i = 0; i < n; i++) { p = p.then(() => undefined); }
  return p;
}

function makeThRender(doc: Document, html: string, iframeId?: string): HTMLDivElement {
  const th = doc.createElement('div');
  th.className = 'TH-render';
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.textContent = html;
  pre.appendChild(code);
  const ifr = doc.createElement('iframe');
  if (iframeId) { ifr.id = iframeId; }
  th.append(pre, ifr);
  return th;
}

function makeEnv(opts?: {
  parts?: () => Partial<Record<MsgPartId, boolean>>;
  imageSlots?: () => ImageSlotApi | null;
  worldThreads?: () => WorldThreadsApi | null;
  resumeBar?: () => ResumeBarApi | null;
  attrs?: () => Record<string, string>;
  mesHtml?: string;
  rawMes?: string;
  withMedium?: boolean;
}) {
  const dom = new JSDOM(
    '<!doctype html><html><head></head><body><div id="chat"><div class="mes" mesid="0" is_user="false"><div class="mes_block"><div class="mes_reasoning_details"><div class="mes_reasoning">原生思考</div></div><div class="mes_text"></div></div></div></div></body></html>',
    { url: 'http://localhost/' }
  );
  const doc = dom.window.document;
  const mesEl = doc.querySelector('.mes') as HTMLElement;
  const mesBlock = doc.querySelector('.mes_block') as HTMLElement;
  const mesText = doc.querySelector('.mes_text') as HTMLElement;

  const thinkHtml = '<!doctype html><html><body>/* 把 content 标签包起来 */\n<div class="kami-root" data-kami-comp="think">think</div></body></html>';
  const optHtml = '<!doctype html><html><body>/* 旧版把 <content> 标签内的正文包进 */\n<div class="kami-root" data-kami-comp="options">options</div></body></html>';
  const mediumHtml = '<!doctype html><html><body><div class="my-custom-card">介质卡片</div></body></html>';

  mesText.appendChild(makeThRender(doc, thinkHtml, 'think-ifr'));
  if (opts?.mesHtml) {
    const tmp = doc.createElement('div');
    tmp.innerHTML = opts.mesHtml;
    while (tmp.firstChild) { mesText.appendChild(tmp.firstChild); }
  } else {
    const p1 = doc.createElement('p');
    p1.textContent = '　　午后的雨点敲打在教室玻璃窗上，白石凛目光落在窗外被淋湿的樱花树梢。';
    const p2 = doc.createElement('p');
    p2.textContent = '　　走廊尽头忽然传来急促的脚步声，【学生会】的副会长站在门口。';
    mesText.append(p1, p2);
  }
  if (opts?.withMedium) {
    mesText.appendChild(makeThRender(doc, mediumHtml, 'medium-ifr'));
  }
  mesText.appendChild(makeThRender(doc, optHtml, 'opt-ifr'));

  const msg: TavernMessage = {
    mes: opts?.rawMes ?? '<out_body><introduction><nyaruko_think>白石凛目光落在窗外被淋湿的樱花树梢。</nyaruko_think><search_results>\n范围：测试\n- 事实一 [1]\n[1] https://example.com/a 来源\n</search_results></introduction><content>　　午后的雨点敲打在教室玻璃窗上，白石凛目光落在窗外被淋湿的樱花树梢。\n\n　　走廊尽头忽然传来急促的脚步声，【学生会】的副会长站在门口。</content><appendix><options>[{"title":"撑伞","type":"行动","content":"递过去一把伞"}]</options></appendix></out_body>',
    isUser: false,
    reasoning: '推演：白石凛目光落在窗外被淋湿的樱花树梢。'
  };

  const hub = new StyleHub(doc, { forceFallback: true });
  hub.setDesignSystem('[data-k-content="body"] > [data-k-part="para"] { text-indent: 2em; } [data-k-content] [data-k-part="thought"] { font-style: italic; }');

  const cf = new ChatFrontend({
    doc,
    hub,
    chat: () => doc.getElementById('chat'),
    getMessage: (id) => (id === 0 ? msg : undefined),
    count: () => 1,
    generating: () => false,
    format: (md) => '<p>' + md.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>',
    onPick: () => true,
    ...(opts?.parts ? { parts: opts.parts } : {}),
    ...(opts?.imageSlots ? { imageSlots: opts.imageSlots } : {}),
    ...(opts?.worldThreads ? { worldThreads: opts.worldThreads } : {}),
    ...(opts?.resumeBar ? { resumeBar: opts.resumeBar } : {}),
    ...(opts?.attrs ? { attrs: opts.attrs } : {})
  });

  return { dom, doc, mesEl, mesBlock, mesText, cf, msg };
}

function makeThreadsApi(): WorldThreadsApi {
  return {
    enabled: () => true,
    solveStatus: () => ({ phase: 'ready', ready: true, error: '' }),
    list: () => [{ id: 't1', title: '雨势', actor: '白石凛', status: 'active', progress: 1, maxSteps: 4, stage: '酝酿', trigger: '', visibility: 'known' }],
    upsert: async () => ({ ok: true }),
    step: async () => ({ ok: true }),
    remove: async () => ({ ok: true }),
    subscribe: () => () => {}
  };
}

test('① .TH-render 接管净化与无损还原（保留非 Kami 介质卡片）', async () => {
  let parts: Partial<Record<MsgPartId, boolean>> = { body: true, think: true, search: true, options: true };
  const env = makeEnv({ parts: () => parts, withMedium: true });
  await withDomGlobals(env.dom, async () => {
    await act(async () => {
      env.cf.start();
      await flushMicrotasks();
    });
    const ths = Array.from(env.mesText.querySelectorAll('.TH-render'));
    assert.equal(ths.length, 3);
    const thinkTh = ths[0]!;
    const mediumTh = ths[1]!;
    const optTh = ths[2]!;

    assert.equal(thinkTh.getAttribute('data-kami-msg-hidden'), 'think');
    assert.equal(thinkTh.childNodes.length, 0);
    assert.equal(thinkTh.querySelector('iframe'), null);
    assert.equal(optTh.getAttribute('data-kami-msg-hidden'), 'options');
    assert.equal(optTh.childNodes.length, 0);
    assert.equal(optTh.querySelector('iframe'), null);
    assert.equal(mediumTh.hasAttribute('data-kami-msg-hidden'), false);
    assert.ok(mediumTh.querySelector('#medium-ifr'));

    // 关闭 options 分块后无损还原 <pre> 和 <iframe>
    parts = { body: true, think: true, search: true, options: false };
    await act(async () => {
      env.cf.refresh();
      await flushMicrotasks();
    });
    assert.equal(optTh.hasAttribute('data-kami-msg-hidden'), false);
    assert.ok(optTh.querySelector('pre code'));
    assert.ok(optTh.querySelector('#opt-ifr'));

    // 重新打开后再次净化；stop() 后全部还原
    parts = { body: true, think: true, search: true, options: true };
    await act(async () => {
      env.cf.refresh();
      await flushMicrotasks();
    });
    assert.equal(optTh.getAttribute('data-kami-msg-hidden'), 'options');
    assert.equal(optTh.childNodes.length, 0);

    await act(async () => {
      env.cf.stop();
      await flushMicrotasks();
    });
    assert.equal(thinkTh.hasAttribute('data-kami-msg-hidden'), false);
    assert.ok(thinkTh.querySelector('#think-ifr'));
    assert.equal(optTh.hasAttribute('data-kami-msg-hidden'), false);
    assert.ok(optTh.querySelector('#opt-ifr'));
  });
});

test('② 智绘姬：base.css 不含 <content> 字面量且 .mes_text 正文完整匹配', async () => {
  const baseCss = fs.readFileSync(path.join(process.cwd(), 'src/skin/base.css'), 'utf8');
  assert.equal(baseCss.includes('<content>'), false, 'src/skin/base.css 不应含字面量 <content>');

  const env = makeEnv();
  await withDomGlobals(env.dom, async () => {
    await act(async () => {
      env.cf.start();
      await flushMicrotasks();
    });
    const doc = env.doc;
    let logicalText = '';
    const walker = doc.createTreeWalker(env.mesText, doc.defaultView!.NodeFilter.SHOW_TEXT | doc.defaultView!.NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        const parentTag = node.parentElement?.tagName;
        if (node.nodeType === 1 && (node as Element).tagName !== 'BR') { return 3; }
        if (parentTag === 'SCRIPT' || parentTag === 'STYLE' || parentTag === 'BUTTON') { return 2; }
        return 1;
      }
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      logicalText += n.nodeType === 3 ? (n.textContent || '') : '\n';
    }
    const afterRemove = logicalText.replace(/^[\s\S]*?<content>\s*/i, '');
    assert.ok(afterRemove.includes('白石凛目光落在窗外被淋湿的樱花树梢。'));
    assert.ok(afterRemove.includes('副会长站在门口。'));
    assert.equal(afterRemove.includes('kami-root'), false);
    await act(async () => { env.cf.stop(); await flushMicrotasks(); });
  });
});

test('③ RBQ-Draw + SDT：宿主具备语义排除属性，锚点只命中正文 <p> 不落入折叠思维链', async () => {
  const threadsApi = makeThreadsApi();
  const env = makeEnv({ worldThreads: () => threadsApi });
  await withDomGlobals(env.dom, async () => {
    await act(async () => {
      env.cf.start();
      await flushMicrotasks();
    });
    const thinkHost = env.mesBlock.querySelector('[data-kami-msg-host="think"]')!;
    const searchHost = env.mesBlock.querySelector('[data-kami-msg-host="search"]')!;
    const threadsHost = env.mesBlock.querySelector('[data-kami-msg-host="threads"]')!;
    const optionsHost = env.mesBlock.querySelector('[data-kami-msg-host="options"]')!;
    const signHost = env.mesBlock.querySelector('[data-kami-msg-host="sign"]')!;

    assert.equal(thinkHost.getAttribute('data-role'), 'message-reasoning');
    assert.equal(thinkHost.classList.contains('thinking-block'), true);
    assert.equal(searchHost.getAttribute('data-role'), 'message-metadata');
    assert.equal(threadsHost.getAttribute('data-role'), 'message-metadata');
    assert.equal(optionsHost.getAttribute('data-role'), 'message-actions');
    assert.equal(signHost.getAttribute('data-role'), 'message-metadata');

    const ignored = [
      '.rbq-sdt-card', '.st-scene-trigger-inline-wrap', 'script', 'style',
      '.mes_timer', '.mes_reasoning', '.mes_reasoning_header', '.mes_reasoning_details',
      '.mes_reasoning_summary', 'summary', 'details', '[data-role="message-reasoning"]',
      '.thinking-block', '.thought', '.mes_buttons', '.mes_edit_buttons',
      '.mes_img_controls', '[data-role="message-actions"]', '[data-role="message-metadata"]'
    ].join(', ');
    const nodes: Text[] = [];
    const w = env.doc.createTreeWalker(env.mesBlock, 4, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!node.nodeValue || !p || p.closest(ignored)) { return 2; }
        return 1;
      }
    });
    for (let n = w.nextNode(); n; n = w.nextNode()) { nodes.push(n as Text); }
    const hit = nodes.find((n) => (n.nodeValue || '').includes('白石凛目光落在窗外被淋湿的樱花树梢。'));
    assert.ok(hit, 'SDT 可见文本节点应命中正文');
    assert.equal(hit!.parentElement!.closest('[data-kami-msg-host]'), null, '不得命中折叠的 think 宿主');
    assert.ok(hit!.parentElement!.closest('.mes_text p'), '应命中 .mes_text 内正文 <p>');
    await act(async () => { env.cf.stop(); await flushMicrotasks(); });
  });
});

test('④ 绒布球：无残留 iframe、.rbq-cards 顺序不被 threads 顶走、.rbq-inline 不触发重标互撕', async () => {
  const threadsApi = makeThreadsApi();
  const env = makeEnv({ worldThreads: () => threadsApi });
  await withDomGlobals(env.dom, async () => {
    const rbqCards = env.doc.createElement('div');
    rbqCards.className = 'rbq-cards rbq-root';
    env.mesText.after(rbqCards);

    await act(async () => {
      env.cf.start();
      await flushMicrotasks();
    });
    assert.equal(env.mesBlock.querySelector('iframe'), null, '无 medium 卡片时 .mes_block 内不应残留隐藏 iframe');
    assert.equal(env.mesText.nextElementSibling, rbqCards, '.rbq-cards 应紧跟在 .mes_text 后面不被 threads 顶走');
    const threadsHost = env.mesBlock.querySelector('[data-kami-msg-host="threads"]')!;
    assert.equal(rbqCards.nextElementSibling, threadsHost, 'threads 应排在 .rbq-cards 后面');

    const paintsBefore = env.cf.paints;
    await act(async () => {
      const inlineWrap = env.doc.createElement('div');
      inlineWrap.className = 'rbq-cards rbq-root rbq-inline';
      inlineWrap.innerHTML = '<em>提示词</em><span>【状态】</span>';
      env.mesText.querySelector('p')!.after(inlineWrap);
      await flushMicrotasks(10);
    });
    const inlineWrap = env.mesText.querySelector('.rbq-inline')!;

    assert.equal(env.cf.paints, paintsBefore, '插入 .rbq-inline 不应触发 ChatFrontend 重画');
    assert.equal(inlineWrap.querySelector('[data-k-part]'), null, 'markBody 不得污染 .rbq-inline 内部');
    await act(async () => { env.cf.stop(); await flushMicrotasks(); });
  });
});

test('⑤ TSP：跳过 .TH-render 与隐藏 iframe，bodyCss 重置 text-indent 且排除 FontAwesome <i>', async () => {
  const env = makeEnv();
  await withDomGlobals(env.dom, async () => {
    await act(async () => {
      env.cf.start();
      await flushMicrotasks();
    });
    assert.equal(env.mesEl.querySelectorAll('iframe').length, 0);

    const tspWrap = env.doc.createElement('span');
    tspWrap.className = 'tsp-inline-image-wrapper';
    tspWrap.innerHTML = '<i class="fa-solid fa-eye"></i><em>生成中</em><span>【场景】</span>';
    env.mesText.querySelector('p')!.appendChild(tspWrap);
    markBody(env.mesText);
    assert.equal(tspWrap.querySelector('[data-k-part]'), null, 'markBody 不得污染 TSP 容器');

    const css = bodyCss(env.doc.defaultView as unknown as Window & typeof globalThis, [
      '[data-k-content="body"] > [data-k-part="para"] { text-indent: 2em; } [data-k-content] [data-k-part="thought"] { font-style: italic; }'
    ]);
    assert.ok(css.includes('i:not([class*="fa-"]):not([data-k-part])'), 'thought 兜底选择器应排除 FontAwesome 图标');
    assert.ok(css.includes(':is(' + EXTERNAL_IMG_SEL + ') { text-indent: 0; }'), '应为第三方生图容器重置 text-indent: 0');
    await act(async () => { env.cf.stop(); await flushMicrotasks(); });
  });
});

test('⑥ ChatFrontend.images() 与第三方 image### 插件共存时不往末尾堆叠兜底卡', async () => {
  const fakeSlot: ImageSlotContext = {
    slotKey: 'wrap:0:0',
    mesId: 0,
    swipeId: 0,
    source: 'wrapper',
    index: 0,
    title: '黄昏教室',
    parsed: { scene: '1girl, sunset', negative: '', characters: [] }
  };

  const makeSlotApi = (): ImageSlotApi => ({
    enabled: () => true,
    wrapperConfig: () => ({ enabled: true, openDelim: 'image###', closeDelim: '###' }),
    stripText: (s: string) => s,
    getFloorSlots: () => ({ wrapperBlocks: [fakeSlot], pending: null, postprocItems: [] }),
    maybeAutoTriggerFloor: () => {},
    getSlotState: () => ({ status: 'idle', queuePos: 0, error: '', history: [], activeImageId: '', activeUrl: '', override: null }),
    subscribeSlot: () => () => {},
    subscribeGlobal: () => () => {},
    generate: async () => null,
    cancel: () => {},
    selectReroll: async () => null,
    deleteReroll: async () => null,
    updateOverride: async () => null,
    previewPrompt: () => ({ model: 'v4.5', family: 'v4.5', width: 832, height: 1216, baseCaption: '', negativeCaption: '', steps: 23, scale: 5, sampler: 'k_euler_ancestral', seed: 1 }),
    getImageMeta: async () => null,
    ensureImageUrl: async () => '',
    listArtistPresets: () => [],
    listGalleries: async () => [],
    createGallery: async () => null,
    addImagesToGallery: async () => null,
    saveImageDownload: async () => false
  });

  // 场景 A：智绘姬已将 image### 替换为按钮 → 不得追加末尾兜底 [data-kami-img-host]
  const envExt = makeEnv({
    mesHtml: '<p>正文内容。<button class="image-tag-button st-chatu8-image-button">生成图片</button></p>',
    rawMes: '<content>正文内容。image###1girl, sunset###</content>',
    imageSlots: makeSlotApi
  });
  await withDomGlobals(envExt.dom, async () => {
    await act(async () => {
      envExt.cf.start();
      await flushMicrotasks();
    });
    assert.equal(envExt.mesBlock.querySelectorAll('[data-kami-img-host]').length, 0, '检测到第三方生图按钮时不得末尾堆叠兜底卡');
    await act(async () => { envExt.cf.stop(); await flushMicrotasks(); });
  });

  // 场景 B：无第三方生图插件，原文合并导致段落未命中 → 仍正常挂载兜底卡
  let owner = makeSlotApi(), starts = 0, stops = 0;
  owner.subscribeSlot = () => { starts++; return () => { stops++; }; };
  const envSolo = makeEnv({
    mesHtml: '<p>正文内容。</p>',
    rawMes: '<content>正文内容。image###1girl, sunset###</content>',
    imageSlots: () => owner
  });
  await withDomGlobals(envSolo.dom, async () => {
    await act(async () => {
      envSolo.cf.start();
      await flushMicrotasks();
    });
    assert.equal(envSolo.mesBlock.querySelectorAll('[data-kami-img-host]').length, 1, '无第三方生图插件时兜底卡仍正常挂载');
    assert.equal(starts, 1);
    await act(async () => { envSolo.cf.rescan(); await flushMicrotasks(); });
    assert.equal(starts, 1, '相同图片服务不重复订阅');
    owner = {...owner};
    await act(async () => { envSolo.cf.rescan(); await flushMicrotasks(); });
    assert.equal(stops, 1, '切换预设时释放旧服务');
    assert.equal(starts, 2, '槽位和原文相同也重新订阅新服务');
    await act(async () => { envSolo.cf.stop(); await flushMicrotasks(); });
    assert.equal(stops, 2);
  });
});

test('⑦ 断点续写提示栏挂载/移除不触发 ChatFrontend 重画且不污染正文', async () => {
  const env = makeEnv();
  await withDomGlobals(env.dom, async () => {
    await act(async () => {
      env.cf.start();
      await flushMicrotasks();
    });
    const paintsBefore = env.cf.paints;
    await act(async () => {
      const bar = env.doc.createElement('div');
      bar.className = 'kami-resume-bar';
      bar.setAttribute('data-kami-resume-bar', '1');
      bar.textContent = '检测到输出截断 断点续写';
      env.mesBlock.appendChild(bar);
      await flushMicrotasks(10);
    });
    const bar = env.mesBlock.querySelector('.kami-resume-bar')!;
    assert.equal(env.cf.paints, paintsBefore, '挂载断点续写提示栏不应触发 ChatFrontend 重画');
    assert.equal(bar.querySelector('[data-k-part]'), null, 'markBody 不得污染断点续写提示栏');
    await act(async () => {
      bar.remove();
      await flushMicrotasks(10);
    });
    assert.equal(env.cf.paints, paintsBefore, '移除断点续写提示栏不应触发 ChatFrontend 重画');
    await act(async () => { env.cf.stop(); await flushMicrotasks(); });
  });
});

test('⑧ ChatFrontend 挂载的 MsgResume 走 Shadow DOM 与设计系统，随皮肤属性实时同步', async () => {
  let skinAttrs: Record<string, string> = { 'data-k-skin': 'suiguang', 'data-k-scheme': 'dark' };
  let snap: ResumeBarSnapshot = { mode: 'truncated', sig: 'trunc:1', missingTag: '</out_body>', canUndo: false };
  const subs = new Set<() => void>();
  let triggerCalls = 0;
  let undoCalls = 0;
  const emit = () => { for (const fn of subs) { fn(); } };

  const resumeApi: ResumeBarApi = {
    snapshot: (mesId) => (mesId === 0 ? snap : { mode: 'hidden', sig: 'hidden', missingTag: '', canUndo: false }),
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
    trigger: async () => { triggerCalls++; return true; },
    undo: async () => { undoCalls++; return true; },
    dismiss: () => { snap = { mode: 'hidden', sig: 'hidden', missingTag: '', canUndo: false }; emit(); },
    clearUndo: () => { snap = { mode: 'hidden', sig: 'hidden', missingTag: '', canUndo: false }; emit(); }
  };

  const env = makeEnv({
    resumeBar: () => resumeApi,
    attrs: () => skinAttrs
  });

  await withDomGlobals(env.dom, async () => {
    await act(async () => {
      env.cf.start();
      await flushMicrotasks();
    });

    const host = env.mesBlock.querySelector('[data-kami-msg-host="resume"]') as HTMLElement | null;
    assert.ok(host, '应挂载 [data-kami-msg-host="resume"]');
    assert.ok(host.shadowRoot, '断点续写宿主应使用 Shadow DOM');
    assert.equal(host.getAttribute('data-kami-nocopy'), '', '复制正文时应跳过断点续写条');

    const surface = host.shadowRoot!.querySelector('[data-k-surface="message"]');
    assert.ok(surface, 'Shadow DOM 内应存在 [data-k-surface="message"]');
    assert.equal(surface!.getAttribute('data-k-skin'), 'suiguang');
    assert.equal(surface!.getAttribute('data-k-scheme'), 'dark');

    const msgView = host.shadowRoot!.querySelector('[data-k="msg-view"][data-k-kind="resume"]');
    assert.ok(msgView, '应包在 MsgPart kind="resume" 内');
    const sec = host.shadowRoot!.querySelector('[data-k="msg-resume"]') as HTMLElement | null;
    assert.ok(sec, '应渲染 [data-k="msg-resume"]');
    assert.equal(sec!.getAttribute('data-state'), 'truncated');

    const badge = sec!.querySelector('[data-k="badge"][data-tone="warning"]');
    assert.equal(badge?.textContent, '</out_body>', '缺失标签徽章应使用 DS Badge');

    const primaryBtn = sec!.querySelector('button[data-k="button"][data-variant="primary"]') as HTMLButtonElement | null;
    assert.ok(primaryBtn?.textContent?.includes('断点续写'), '主按钮应使用 DS Button');

    /* 皮肤切换同步 */
    skinAttrs = { 'data-k-skin': 'ai-deepseek', 'data-k-scheme': 'light' };
    await act(async () => {
      env.cf.refreshAttrs();
      await flushMicrotasks();
    });
    assert.equal(surface!.getAttribute('data-k-skin'), 'ai-deepseek', '切换皮肤后 Shadow DOM 根属性应同步');
    assert.equal(surface!.getAttribute('data-k-scheme'), 'light', '切换明暗方案后 Shadow DOM 根属性应同步');

    /* 点击触发续写 */
    await act(async () => {
      primaryBtn!.click();
      await flushMicrotasks();
    });
    assert.equal(triggerCalls, 1, '点击主按钮应调用 resumeApi.trigger()');

    /* 状态切换：running -> undo -> hidden */
    await act(async () => {
      snap = { mode: 'running', sig: 'running:0', missingTag: '</out_body>', canUndo: false };
      emit();
      await flushMicrotasks();
    });
    assert.equal(host.shadowRoot!.querySelector('[data-k="msg-resume"]')?.getAttribute('data-state'), 'running');

    await act(async () => {
      snap = { mode: 'undo', sig: 'undo:0', missingTag: '', canUndo: true };
      emit();
      await flushMicrotasks();
    });
    assert.equal(host.shadowRoot!.querySelector('[data-k="msg-resume"]')?.getAttribute('data-state'), 'undo');
    const undoBtn = host.shadowRoot!.querySelector('button[data-k="button"]') as HTMLButtonElement | null;
    assert.ok(undoBtn?.textContent?.includes('撤销续写'));
    await act(async () => {
      undoBtn!.click();
      await flushMicrotasks();
    });
    assert.equal(undoCalls, 1, '点击撤销应调用 resumeApi.undo()');

    await act(async () => {
      snap = { mode: 'hidden', sig: 'hidden', missingTag: '', canUndo: false };
      emit();
      env.cf.rescan();
      await flushMicrotasks();
    });
    assert.equal(env.mesBlock.querySelector('[data-kami-msg-host="resume"]'), null, 'hidden 状态应卸载宿主');

    await act(async () => { env.cf.stop(); await flushMicrotasks(); });
  });
});
