import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act } from 'react';

function makeEnv(): { dom: JSDOM; win: Window & typeof globalThis; cleanup: () => void } {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="chat"></div></body></html>', { url: 'http://localhost/' });
  const win = dom.window as unknown as Window & typeof globalThis;
  const g = globalThis as unknown as Record<string, unknown>;
  const keys = ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'NodeFilter', 'ShadowRoot', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'getComputedStyle', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT'];
  const descs: Record<string, PropertyDescriptor | undefined> = {};
  for (const k of keys) { descs[k] = Object.getOwnPropertyDescriptor(g, k); }
  const setProp = (k: string, v: unknown) => { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); };
  setProp('window', win); setProp('document', win.document); setProp('navigator', win.navigator);
  setProp('HTMLElement', win.HTMLElement); setProp('Element', win.Element); setProp('Node', win.Node); setProp('NodeFilter', win.NodeFilter);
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

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

async function runSuite(): Promise<void> {
  const env = makeEnv();
  try {
    const { createRuntime } = await import('../../src/frontend/runtime/index');
    const { cleanCopyText } = await import('../../src/scripts/_copy-clean.js');
    const { currentSceneWeather } = await import('../../src/frontend/fx/weather');
    const doc = env.dom.window.document;
    const rt = createRuntime(env.win);
    const chat = env.dom.window.document.getElementById('chat')!;
    interface Msg { mes: string; isUser: boolean; reasoning: string }
    const msgs: Msg[] = [
      { mes: '<out_body><introduction><scene_state>{"历法":"公历","年":2026,"月":12,"日":24,"时":22,"分":47,"地点":"旧校舍","天气":"小雨","温度":14}</scene_state></introduction><content>\u3000\u3000走廊尽头灯灭了。</content></out_body>', isUser: false, reasoning: '' },
      { mes: '<out_body><introduction><scene_state>{"历法":"农历","年":"景和三年","月":"冬月","日":"廿三","时":"戌时","分":"三刻","区域":"朔州","地点":"悦来客栈","天气":"风雪大作","温度":"零下八度"}</scene_state></introduction><content>\u3000\u3000门轴响了一声。</content></out_body>', isUser: false, reasoning: '' },
      { mes: '<out_body><introduction><!-- 奈亚子做前锋了~ --></introduction><content>\u3000\u3000没有时计的一楼。</content></out_body>', isUser: false, reasoning: '' }
    ];
    chat.innerHTML = msgs.map((m, i) => '<div class="mes" mesid="' + i + '"><div class="mes_block"><div class="mes_text">' + m.mes.replace('<content>', '').replace('</content>', '').split('</introduction>')[1] + '</div></div></div>').join('');

    let bodyPart = true, clockOn = true;
    const cf = rt.chatFrontend({
      chat: () => chat,
      getMessage: (id) => msgs[id] ? { mes: msgs[id].mes, isUser: false, reasoning: '' } : undefined,
      count: () => msgs.length,
      generating: () => false,
      parts: () => ({ body: bodyPart }),
      sceneClockEnabled: () => clockOn,
      onPick: () => ({ ok: true, message: '' })
    });
    act(() => { cf.start(); });
    await tick();

    /* 全屏天气信号：取最新一条带时计的有效回复（第 2 楼「风雪大作」→ blizzard），自动跳过没有时计的第 3 楼 */
    assert.equal(currentSceneWeather(doc)?.kind, 'blizzard', '当前天气取最新一条有效时计');
    assert.equal(currentSceneWeather(doc)?.label, '风雪大作');

    const shadowClocks = (mesText: Element) => Array.from(mesText.shadowRoot?.querySelectorAll('[data-k="msg-clock"]') || []);
    const fallbackHosts = () => Array.from(chat.querySelectorAll('[data-kami-msg-host="clock"]'));
    const mesTexts = () => Array.from(chat.querySelectorAll('.mes_text')) as HTMLElement[];
    const allShadowRoots = (): ShadowRoot[] => {
      const out: ShadowRoot[] = [];
      const walk = (root: Document | ShadowRoot): void => { for (const el of Array.from(root.querySelectorAll('*'))) { if (el.shadowRoot) { out.push(el.shadowRoot); walk(el.shadowRoot); } } };
      walk(doc);
      return out;
    };
    const weatherLayerCount = (): number => allShadowRoots().reduce((n, sr) => n + sr.querySelectorAll('[data-k-fx-layer="weather"]').length, 0);
    /* 全屏天气只允许挂在唯一的 <kami-layer> 里：消息楼层（.mes_text 影子树）与其余渲染面里不能再生成天气层 */
    const layerHost = doc.querySelector('kami-layer') as HTMLElement | null;
    assert.ok(layerHost && layerHost.shadowRoot, '天气触发后创建唯一的整面浮层');
    assert.equal(layerHost!.shadowRoot!.querySelectorAll('[data-k-fx-layer="weather"]').length, 1, '整面浮层里有且只有 1 个全屏天气层');
    assert.equal(mesTexts()[0]!.shadowRoot!.querySelectorAll('[data-k-fx-layer="weather"]').length, 0, '第 1 楼楼层内没有天气层');
    assert.equal(mesTexts()[1]!.shadowRoot!.querySelectorAll('[data-k-fx-layer="weather"]').length, 0, '第 2 楼楼层内没有天气层');
    assert.equal(weatherLayerCount(), 1, '整页只有一个全屏天气层（楼层内不重复）');

    // 1. 正文开启：时计嵌在正文外壳内、没有兜底
    assert.equal(mesTexts()[0]!.shadowRoot?.querySelectorAll('[data-k="msg-body"]').length, 1, '正文外壳已挂载');
    assert.equal(shadowClocks(mesTexts()[0]!).length, 1, '第 1 楼内嵌时计 1 个');
    assert.equal(shadowClocks(mesTexts()[1]!).length, 1, '第 2 楼内嵌时计 1 个');
    assert.equal(shadowClocks(mesTexts()[2]!).length, 0, '无 scene_state 的楼不渲染');
    assert.equal(fallbackHosts().length, 0, '正文开启时不存在兜底宿主');
    assert.ok(shadowClocks(mesTexts()[0]!).length > 0);
    const c1 = shadowClocks(mesTexts()[0]!)[0] as HTMLElement;
    assert.ok(c1.textContent?.includes('小雨'));
    assert.ok(c1.textContent?.includes('14°'));
    assert.ok(c1.textContent && (c1.textContent.includes('22:47') || (c1.textContent.includes('22') && c1.textContent.includes('47'))));
    // 1b. 版式：时间类独占第一行；天气、温度、地点在第二行；不再有旧的三段拼一行的 seg 结构
    const cRows = Array.from(c1.children).filter((el) => el.getAttribute('data-k-part') === 'row') as HTMLElement[];
    assert.equal(cRows.length, 2, '时计固定两行结构');
    const timeRow = cRows[0]!;
    const metaRow = cRows[1]!;
    assert.equal(timeRow.getAttribute('data-row'), 'time', '第一行为时间类');
    assert.equal(metaRow.getAttribute('data-row'), 'meta', '第二行为天气/地点');
    assert.ok(timeRow.textContent?.includes('公历') && timeRow.textContent?.includes('22:47') && timeRow.textContent?.includes('2026.12.24'), '第一行含历法、时刻与日期');
    const t1Text = timeRow.textContent || '';
    assert.ok(t1Text.indexOf('22:47') < t1Text.indexOf('公历') && t1Text.indexOf('公历') < t1Text.indexOf('2026.12.24'), '第一行顺序：时刻在前，历法紧挨年月日');
    const c1DateGroup = timeRow.querySelector('[data-k-part="date-group"]');
    assert.ok(c1DateGroup && c1DateGroup.querySelector('[data-k-part="calendar"]')?.textContent === '公历' && c1DateGroup.querySelector('[data-k-part="date"]')?.textContent?.startsWith('2026.12.24'), '历法与年月日在同一 date-group 内紧挨');
    assert.equal(timeRow.querySelector('[data-k-part="calendar"]')?.parentElement?.getAttribute('data-k-part'), 'date-group');
    assert.equal(timeRow.querySelector('[data-k-part="date"]')?.parentElement?.getAttribute('data-k-part'), 'date-group');
    assert.equal(timeRow.querySelector('[data-k-part="time"] [data-k-part="calendar"]'), null, '历法不再放在时刻里或时刻之前被隔开');
    assert.ok(!timeRow.textContent?.includes('小雨') && !timeRow.textContent?.includes('14°') && !timeRow.textContent?.includes('旧校舍'), '第一行不含天气温度地点');
    assert.ok(metaRow.textContent?.includes('小雨') && metaRow.textContent?.includes('14°') && metaRow.textContent?.includes('旧校舍'), '第二行含天气、温度与地点');
    assert.ok(!metaRow.textContent?.includes('公历') && !metaRow.textContent?.includes('22:47'), '第二行不含时间类');
    assert.ok(metaRow.querySelector('[data-k-part="weather"]'), '第二行包含天气组');
    const c1PlaceRow = metaRow.querySelector('[data-k-part="place-row"]');
    assert.ok(c1PlaceRow && c1PlaceRow.querySelector('[data-k-part="sep"]') && c1PlaceRow.querySelector('[data-k-part="place"]'), '竖线放在地点组内部，随地点第一行文字一起换行');
    assert.equal(timeRow.querySelector('[data-k-part="sep"]'), null, '时间类行没有竖线');
    assert.equal(c1.querySelector('[data-k-part="seg"]'), null, '不再使用旧 seg 包装');
    // 第二楼古风：时间类（农历/景和三年/冬月/廿三/戌时三刻）在第一行，风雪、温度、朔州、悦来客栈在第二行
    const c2 = shadowClocks(mesTexts()[1]!)[0] as HTMLElement;
    const c2Rows = Array.from(c2.children).filter((el) => el.getAttribute('data-k-part') === 'row') as HTMLElement[];
    assert.equal(c2Rows.length, 2, '古风时计同样两行');
    assert.ok(c2Rows[0]!.textContent?.includes('农历') && c2Rows[0]!.textContent?.includes('戌时') && c2Rows[0]!.textContent?.includes('景和三年') && !c2Rows[0]!.textContent?.includes('风雪大作'), '古风第一行只放时间类');
    const t2Text = c2Rows[0]!.textContent || '';
    assert.ok(t2Text.indexOf('戌时') < t2Text.indexOf('农历') && t2Text.indexOf('农历') < t2Text.indexOf('景和三年'), '古风第一行：戌时三刻在前，农历紧挨景和三年冬月廿三');
    const c2DateGroup = c2Rows[0]!.querySelector('[data-k-part="date-group"]');
    assert.ok(c2DateGroup && c2DateGroup.querySelector('[data-k-part="calendar"]')?.textContent === '农历' && c2DateGroup.querySelector('[data-k-part="date"]')?.textContent?.startsWith('景和三年'), '古风历法也与年月日同组紧挨');
    assert.ok(c2Rows[1]!.textContent?.includes('风雪大作') && c2Rows[1]!.textContent?.includes('零下八度') && c2Rows[1]!.textContent?.includes('朔州') && c2Rows[1]!.textContent?.includes('悦来客栈'), '古风第二行放天气温度与区域地点');

    // 2. 复制正文不含时计、不含 <scene_state>
    const copied = cleanCopyText(mesTexts()[0]!) as string;
    assert.ok(copied.includes('走廊尽头灯灭了'), '复制保留正文');
    assert.ok(!copied.includes('小雨') && !copied.includes('scene_state'), '复制不含时计与 JSON');

    // 3. 点「看原文」：时计隐藏，原文里也没有 scene_state
    const rawBtn = mesTexts()[0]!.shadowRoot!.querySelector('button[aria-label="看原文"]') as HTMLButtonElement;
    await act(async () => { rawBtn.click(); await tick(); });
    assert.equal(shadowClocks(mesTexts()[0]!).length, 0, '看原文时时计隐藏');
    await act(async () => { rawBtn.click(); await tick(); });
    assert.equal(shadowClocks(mesTexts()[0]!).length, 1, '返回看排版时时计恢复');

    // 4. 中途关闭「正文」分块：全部改为兜底显示，且位置在 .mes_text 之前
    bodyPart = false; await act(async () => { cf.refresh(); await tick(); });
    assert.equal(fallbackHosts().length, 2, '正文关闭后 2 个有效时计都走兜底');
    for (const f of fallbackHosts()) {
      assert.ok(f.shadowRoot?.querySelector('[data-k="msg-clock"]'), '兜底 Shadow DOM 内有相同样式时计');
      const mesBlock = f.parentElement!;
      const txt = mesBlock.querySelector('.mes_text')!;
      assert.ok(f.compareDocumentPosition(txt) & 4, '兜底宿主位于 .mes_text 上方');
    }

    // 5. 条目开关关闭：兜底与内嵌一起消失；再打开恢复
    clockOn = false; await act(async () => { cf.refresh(); await tick(); });
    assert.equal(fallbackHosts().length, 0, '条目关闭时兜底全部移除');
    assert.equal(shadowClocks(mesTexts()[0]!).length, 0);
    assert.equal(currentSceneWeather(doc), null, '关闭时计条目后全屏天气信号清空');
    clockOn = true; await act(async () => { cf.refresh(); await tick(); });
    assert.equal(fallbackHosts().length, 2, '条目重新开启后旧楼层时计立即恢复');
    assert.equal(currentSceneWeather(doc)?.kind, 'blizzard', '重新开启条目后天气信号恢复');

    // 6. 切回正文开启：实时交接、不重复
    bodyPart = true; await act(async () => { cf.refresh(); await tick(); });
    assert.equal(fallbackHosts().length, 0, '正文开启后兜底移除');
    assert.equal(shadowClocks(mesTexts()[0]!).length, 1, '正文开启后内嵌恢复且只有 1 个');
    assert.equal(weatherLayerCount(), 1, '多次刷新 / 切换正文后仍只有一个全屏天气层');
    assert.equal(mesTexts()[0]!.shadowRoot!.querySelectorAll('[data-k-fx-layer="weather"]').length, 0, '切换后楼层内依然没有天气层');

    // 7. 关闭整个消息前端：一切清理
    act(() => { cf.stop(); });
    assert.equal(fallbackHosts().length, 0, '消息前端停止后兜底宿主清空');
    assert.equal(shadowClocks(mesTexts()[0]!).length, 0, '消息前端停止后内嵌清空');
    assert.equal(currentSceneWeather(doc), null, '消息前端停止后全屏天气信号清空');
    rt.dispose();
  } finally {
    env.cleanup();
  }
}

test('场景时计消息前端集成（正文开/关/切换、条目开关、复制排除、看原文隐藏）', async (t) => {
  await t.test('jsdom suite', async () => { await runSuite(); });
});

test('场景时计内联编辑按钮打开弹窗、保存后实时更新 DOM 与天气信号', async () => {
  const env = makeEnv();
  try {
    const { createRuntime } = await import('../../src/frontend/runtime/index');
    const { upsertSceneStateInRaw } = await import('../../src/frontend/message/scene-clock');
    const { currentSceneWeather } = await import('../../src/frontend/fx/weather');
    const doc = env.dom.window.document;
    const rt = createRuntime(env.win);
    const chat = doc.getElementById('chat')!;
    const msgs = [
      { mes: '<out_body><introduction><scene_state>{"历法":"公历","年":2026,"月":12,"日":24,"时":22,"分":47,"地点":"三楼走廊","天气":"小雨","温度":14}</scene_state></introduction><content>雨声渐大。</content></out_body>', isUser: false, reasoning: '' }
    ];
    chat.innerHTML = '<div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">雨声渐大。</div></div></div>';
    let savedArgs: { mesId: number; place: string; weather: string } | null = null;
    const cf = rt.chatFrontend({
      chat: () => chat,
      getMessage: (id) => msgs[id] ? { mes: msgs[id].mes, isUser: false, reasoning: '' } : undefined,
      count: () => msgs.length,
      generating: () => false,
      parts: () => ({ body: true }),
      sceneClockEnabled: () => true,
      sceneClockEditor: () => ({
        getMeta: () => ({ isLatest: true, present: [], locationId: null, characters: [], places: [] }),
        save: async (mesId, fields) => {
          savedArgs = { mesId, place: fields.place, weather: fields.weather };
          msgs[mesId]!.mes = upsertSceneStateInRaw(msgs[mesId]!.mes, fields);
          cf.touch(mesId);
        }
      }),
      onPick: () => ({ ok: true, message: '' })
    });
    act(() => { cf.start(); });
    await tick();
    const mesText = chat.querySelector('.mes_text') as HTMLElement;
    const editBtn = mesText.shadowRoot?.querySelector('[data-k="msg-clock"] [data-k-part="edit"]') as HTMLButtonElement | null;
    assert.ok(editBtn, '场景时计内渲染编辑按钮');
    await act(async () => { editBtn!.click(); await tick(); });

    const portal = rt.layer(doc).portal;
    const dlg = portal.querySelector('[role="dialog"]');
    assert.ok(dlg, '点击编辑按钮弹出编辑场景时钟 Dialog');
    assert.ok(dlg!.textContent?.includes('编辑场景时钟'), '弹窗标题正确');

    const setField = (labelText: string, val: string): HTMLInputElement => {
      const fields = Array.from(dlg!.querySelectorAll('[data-k="field"]'));
      const target = fields.find((f) => f.querySelector('label')?.textContent?.trim() === labelText);
      assert.ok(target, '存在字段 ' + labelText);
      const input = target!.querySelector('input') as HTMLInputElement;
      assert.ok(input, '字段有输入框 ' + labelText);
      // esbuild hoists `import 'react-dom'` before makeEnv() installs JSDOM globals,
      // so react-dom's module-init canUseDOM/isInputEventSupported are false in jsdom.
      // Invoke React's bound __reactProps$*.onChange directly after updating input.value.
      const setter = Object.getOwnPropertyDescriptor(env.win.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, val);
      const propsKey = Object.keys(input).find((k) => k.startsWith('__reactProps$'));
      const props = propsKey ? (input as unknown as Record<string, { onChange?: (e: { target: HTMLInputElement; currentTarget: HTMLInputElement }) => void }>)[propsKey] : undefined;
      assert.ok(props && typeof props.onChange === 'function', '输入框绑定了 React onChange: ' + labelText);
      props!.onChange!({ target: input, currentTarget: input });
      return input;
    };

    let placeInput!: HTMLInputElement;
    let weatherInput!: HTMLInputElement;
    await act(async () => {
      placeInput = setField('地点', '天台');
      weatherInput = setField('天气', '暴雨');
      await tick();
    });
    assert.equal(placeInput.value, '天台', '受控输入框 地点 已更新为 天台');
    assert.equal(weatherInput.value, '暴雨', '受控输入框 天气 已更新为 暴雨');
    const saveBtn = Array.from(dlg!.querySelectorAll('button')).find((b) => b.textContent?.trim() === '保存') as HTMLButtonElement | undefined;
    assert.ok(saveBtn, '弹窗含保存按钮');
    await act(async () => { saveBtn!.click(); await tick(); await tick(); });

    assert.deepEqual(savedArgs, { mesId: 0, place: '天台', weather: '暴雨' }, 'save 回调收到编辑后的地点和天气');
    const clockAfter = mesText.shadowRoot?.querySelector('[data-k="msg-clock"]');
    assert.ok(clockAfter?.textContent?.includes('天台') && clockAfter?.textContent?.includes('暴雨'), 'SceneClock DOM 实时更新');
    assert.equal(currentSceneWeather(doc)?.kind, 'downpour', '全屏天气信号同步更新为 downpour');
    act(() => { cf.stop(); });
    rt.dispose();
  } finally {
    env.cleanup();
  }
});