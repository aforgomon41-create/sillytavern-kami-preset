import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement } from 'react';
import { makeEnv } from './guide-test-env';

for (const mobile of [false, true]) {
  test('引导保护许可并能直接前往插图设置 ' + (mobile ? '手机' : '电脑'), async () => {
    const { win, cleanup } = makeEnv();
    const doc = win.document;
    Object.defineProperty(win, 'innerWidth', { value: mobile ? 390 : 1366 });
    win.matchMedia = ((query: string) => ({ matches: mobile && query.includes('max-width'), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof win.matchMedia;
    const { createRoot } = await import('react-dom/client');
    const { GuidePanel } = await import('../../src/frontend/panels/guide-panel');
    const root = createRoot(doc.getElementById('chat')!);
    const opened: string[] = [];
    const render = (accepted: boolean, initialStep: number) => {
      act(() => root.render(createElement(GuidePanel, {
        key: String(accepted), accepted, initialStep, disclaimer: '请阅读许可', onClose() {},
        open: { toolbox: (tab?: string) => opened.push(tab || '') }
      })));
    };
    const step = () => doc.querySelector('[data-guide-step]')?.getAttribute('data-guide-step');
    const click = (name: string) => {
      const btn = Array.from(doc.querySelectorAll('button')).find(el => el.textContent?.includes(name));
      assert.ok(btn, name + ' 入口存在');
      act(() => btn.click());
    };
    try {
      render(false, 1);
      assert.equal(step(), 'disclaimer');
      assert.equal(doc.querySelector('[aria-label="跳到引导步骤"]'), null);
      if (!mobile) { click('插图与生图'); assert.equal(step(), 'disclaimer'); }
      render(true, 1);
      assert.equal(step(), 'tour');
      if (mobile) {
        assert.ok(doc.querySelector('[aria-label="跳到引导步骤"]'));
        for (let i = 0; i < 10 && step() !== 'pictures'; i++) click('下一步');
      } else click('插图与生图');
      assert.equal(step(), 'pictures');
      const terms = doc.querySelector<HTMLElement>('[data-guide-step="pictures"] [data-guide-terms]');
      assert.ok(terms && terms.children.length > 1);
      assert.equal(terms.style.gridTemplateColumns, 'minmax(0, 1fr)', '每组说明独占整行，不把相邻说明挤到屏幕外');
      assert.equal(terms.querySelectorAll(':scope > div > dd').length, terms.children.length);
      click('打开二次处理');
      click('打开生图');
      assert.deepEqual(opened, ['postproc', 'image']);
    } finally {
      act(() => root.unmount());
      cleanup();
      win.close();
    }
  });
}
