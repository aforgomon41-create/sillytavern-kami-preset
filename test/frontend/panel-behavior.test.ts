import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { switchIllustration } from '../../src/frontend/panels/illustration-switch';
import { bindPanelGestures } from '../../src/frontend/ds/gestures';
import { Fracture } from '../../src/frontend/fx/fracture';

test('互斥切换只有在原模式已关闭时才开启新模式', () => {
  let starts = 0;
  const enable = (): void => { starts++; };
  for (const off of [() => undefined, () => ({ ok: false, msg: '未就绪' }), () => { throw Error(); }]) {
    assert.doesNotMatch(switchIllustration('甲', '乙', off, enable), /并开启/);
  }
  assert.equal(starts, 0);
  assert.equal(switchIllustration('甲', '乙', () => ({ ok: true }), enable), '已关闭甲并开启乙');
  assert.equal(starts, 1);
  assert.match(switchIllustration('甲', '乙', () => ({ ok: true }), () => ({ ok: false, msg: '写入失败' })), /甲已关闭.*乙开启失败.*写入失败/);
});

test('输入区、内部滚动和多指中断不收起抽屉，普通下拉和滑页仍然有效', () => {
  const { window: win } = new JSDOM('<main><header></header><section><textarea></textarea><div><p></p></div></section></main>');
  const root = win.document.querySelector('main')!;
  const pane = root.querySelector('section')!;
  const paragraph = pane.querySelector('p')!;
  let offset = 0, closed = 0, page = 0;
  const unbind = bindPanelGestures({
    root, handle: () => root.querySelector('header'), pane: () => pane, isSheet: () => true,
    onDrag: (v) => { offset = v; }, onClose: () => { closed++; }, step: () => (dir) => { page += dir; }
  });
  function touch(target: Element, event: string, x = 0, y = 0, count = 1): void {
    const e = new win.Event('touch' + event, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', { value: Array(count).fill({ clientX: x, clientY: y }) });
    target.dispatchEvent(e);
  }
  const pull = (target: Element): void => { touch(target, 'start'); touch(target, 'move', 0, 170); };
  const text = pane.querySelector('textarea')!;
  text.scrollTop = 120;
  pull(text); touch(text, 'end');
  paragraph.parentElement!.scrollTop = 50;
  pull(paragraph); touch(paragraph, 'end');
  paragraph.parentElement!.scrollTop = 0;
  pull(paragraph); assert.equal(offset, 170);
  touch(paragraph, 'start', 0, 170, 2); touch(paragraph, 'end');
  assert.equal(offset, 0); assert.equal(closed, 0);
  touch(paragraph, 'start'); touch(paragraph, 'move', -80); touch(paragraph, 'end');
  assert.equal(page, 1);
  pull(paragraph); touch(paragraph, 'end'); assert.equal(closed, 1);
  unbind(); win.close();
});

test('碎光静止时不为每条消息预建粒子，关闭时释放图层', () => {
  const { window: win } = new JSDOM('<main></main>');
  const root = win.document.querySelector('main')!.attachShadow({ mode: 'open' });
  const fx = new Fracture(root, { enabled: () => true, motion: () => 'full' });
  assert.equal(root.querySelector('[data-k-fx-layer]')?.childElementCount, 0);
  // jsdom 没有 Web Animations API。
  win.Element.prototype.getAnimations = () => [];
  fx.dispose();
  assert.equal(root.querySelector('[data-k-fx-layer]'), null);
  win.close();
});
