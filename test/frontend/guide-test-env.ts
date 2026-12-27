import { JSDOM } from 'jsdom';

export function makeEnv(): { dom: JSDOM; win: Window & typeof globalThis; cleanup: () => void } {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="chat"></div></body></html>', { url: 'http://localhost/' });
  const win = dom.window as unknown as Window & typeof globalThis;
  win.requestAnimationFrame = cb => win.setTimeout(() => cb(0), 0);
  const g = globalThis as unknown as Record<string, unknown>;
  const keys = ['matchMedia', 'ResizeObserver', 'HTMLFormElement', 'HTMLSelectElement', 'HTMLInputElement', 'NodeFilter', 'window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'ShadowRoot', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'getComputedStyle', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT'];
  const descs: Record<string, PropertyDescriptor | undefined> = {};
  for (const k of keys) { descs[k] = Object.getOwnPropertyDescriptor(g, k); }
  const setProp = (k: string, v: unknown) => { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); };
  for (const k of ['HTMLFormElement', 'HTMLSelectElement', 'HTMLInputElement', 'NodeFilter'] as const) setProp(k, win[k]);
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
