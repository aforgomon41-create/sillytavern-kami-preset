/**
 * 面板（非模态）：宽屏浮动窗（标题栏拖动、右下角缩放、方向键缩放、视口变化自动收回），窄屏贴底抽屉。
 * 抽屉的触屏手势（标题栏下拉 / 内容滚到顶再下拉收回、内容区左右滑翻页签）见 ../gestures.ts。
 * Esc 关闭；几何由使用方保存（onGeometryChange），组件只负责计算与夹取。
 * ⚠️ 不用 setPointerCapture（交接 §五第 20 条：它会吃掉后续 click 的目标）；拖动在窗口上监听，移动超过 4px 才算开始。
 */
import * as React from 'react';
import { k, ornament, part } from '../hooks';
import { IconClose } from '../icons';
import { centered, clampRect, isSheet, sheetShouldClose, type Rect, type Size } from '../geometry';
import { bindPanelGestures } from '../gestures';
import { LevelProvider, SwipeHostContext, useMedia, usePortal, type SwipeStep } from './context';
import { IconButton } from './controls';

export interface PanelProps {
  title: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  /** 标题栏右侧的额外操作（关闭按钮之前） */
  actions?: React.ReactNode;
  onClose: () => void;
  /** 上次保存的几何（浮动窗） */
  geometry?: Rect;
  onGeometryChange?: (r: Rect) => void;
  defaultSize?: Size;
  onNarrowChange?: (narrow: boolean) => void;
  minSize?: Size;
  closeLabel?: string;
  /** false：不显示关闭按钮（Esc / 下拉关闭仍会调 onClose，由调用方决定要不要关）。引导在确认免责声明前用 */
  closable?: boolean;
}

const DRAG_START = 4;
const NARROW = 740;

/** 设备查询保留宿主页面偏好，浮窗只在跨过分界时更新内容布局。 */
export function usePanelLayout(query: string, initialWidth: number): [boolean, (v: boolean) => void] {
  const [narrow, setNarrow] = React.useState(initialWidth < NARROW);
  return [useMedia(query) || narrow, setNarrow];
}

function useViewport(win: Window | null): Size {
  const read = (): Size => ({ w: win ? win.innerWidth : 1280, h: win ? win.innerHeight : 800 });
  const [vp, setVp] = React.useState<Size>(read);
  React.useEffect(() => {
    if (!win) { return undefined; }
    const on = (): void => setVp(read());
    win.addEventListener('resize', on);
    return () => win.removeEventListener('resize', on);
  }, [win]);
  return vp;
}

export function Panel({ title, children, footer, actions, onClose, geometry, onGeometryChange, onNarrowChange, defaultSize = { w: 720, h: 640 }, minSize = { w: 320, h: 240 }, closeLabel = '关闭', closable = true }: PanelProps): React.JSX.Element {
  const ref = React.useRef<HTMLDivElement>(null);
  /* 第一次渲染就要知道所在窗口（算居中用）：从渲染面的弹层容器取，元素还没挂上时 ref 拿不到 */
  const portal = usePortal();
  const win = portal ? portal.ownerDocument.defaultView : (typeof window !== 'undefined' ? window : null);
  const vp = useViewport(win);
  const sheet = isSheet(vp.w);
  const titleId = React.useId();
  const [rect, setRect] = React.useState<Rect>(() => {
    if (geometry) { return clampRect(geometry, vp, minSize); }
    // 首次开窗为右侧立绘留出约 23%。换肤、拖动和已有位置都不重新调整窗口。
    const stage = !sheet && defaultSize.w >= NARROW &&
      portal?.closest('[data-k-surface][data-k-effects~="stage"][data-k-effects~="portrait"]');
    const w = stage ? defaultSize.w + Math.min(316, Math.round(defaultSize.w * .3)) : defaultSize.w;
    return centered({ ...defaultSize, w }, vp, minSize);
  });
  React.useLayoutEffect(() => { onNarrowChange?.(rect.w < NARROW); }, [rect.w, onNarrowChange]);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const headRef = React.useRef<HTMLDivElement>(null);
  const swipeStep = React.useRef<SwipeStep | null>(null);
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;
  const sheetRef = React.useRef(sheet);
  sheetRef.current = sheet;
  /* 下拉位移直接写样式（每次 touchmove 都走 React 状态会让整块面板重渲染） */
  const setSheetDrag = React.useCallback((dy: number): void => {
    const el = ref.current;
    if (!el) { return; }
    el.style.setProperty('--k-sheet-drag', dy + 'px');
    if (dy > 0) { el.setAttribute('data-dragging', ''); } else { el.removeAttribute('data-dragging'); }
  }, []);

  /* 触屏手势：整套挂在面板根上，卸载时解绑 */
  React.useEffect(() => {
    const el = ref.current;
    if (!el) { return undefined; }
    return bindPanelGestures({
      root: el, handle: () => headRef.current, pane: () => bodyRef.current, isSheet: () => sheetRef.current,
      onClose: () => closeRef.current(), onDrag: setSheetDrag, step: () => swipeStep.current
    });
  }, [setSheetDrag]);

  /* 视口变化：收回可见范围 */
  React.useEffect(() => { setRect((r) => clampRect(r, vp, minSize)); }, [vp.w, vp.h]);
  /* 打开时把焦点放进面板（非模态，不锁焦点） */
  React.useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);

  const commit = (r: Rect): void => { const c = clampRect(r, vp, minSize); setRect(c); if (onGeometryChange) { onGeometryChange(c); } };

  /* 拖动/缩放期间通过 rAF 直接写 CSS 变量，松手时再提交 React 状态，避免 120Hz 全面板重渲染 */
  const dragRaf = React.useRef(0);
  const pendingRect = React.useRef<Rect | null>(null);
  React.useEffect(() => () => { if (dragRaf.current && win) { win.cancelAnimationFrame(dragRaf.current); dragRaf.current = 0; } }, [win]);
  const applyLiveRect = (next: Rect): void => {
    const c = clampRect(next, vp, minSize);
    pendingRect.current = c;
    if (dragRaf.current || !win) { return; }
    dragRaf.current = win.requestAnimationFrame(() => {
      dragRaf.current = 0;
      const el = ref.current;
      const cur = pendingRect.current;
      if (!el || !cur) { return; }
      el.style.setProperty('--k-panel-x', cur.x + 'px');
      el.style.setProperty('--k-panel-y', cur.y + 'px');
      el.style.setProperty('--k-panel-w', cur.w + 'px');
      el.style.setProperty('--k-panel-h', cur.h + 'px');
      onNarrowChange?.(cur.w < NARROW);
      el.setAttribute('data-k-width', cur.w >= 900 ? 'wide' : 'narrow');
    });
  };
  const flushLiveRect = (next: Rect): void => {
    if (dragRaf.current && win) { win.cancelAnimationFrame(dragRaf.current); dragRaf.current = 0; }
    pendingRect.current = null;
    commit(next);
  };

  const stopTrack = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => stopTrack.current?.(), [win]);
  /** 通用拖动：按下记起点，窗口上跟踪移动，超过阈值才开始 */
  const track = (e: React.PointerEvent, onMove: (dx: number, dy: number, dt: number) => void, onEnd: (dx: number, dy: number, v: number) => void): void => {
    if (e.button !== 0 || !win || stopTrack.current) { return; }
    const pointer = e.pointerId;
    const sx = e.clientX, sy = e.clientY, t0 = performance.now();
    let started = false, lastY = sy, lastT = t0, vel = 0;
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointer) { return; }
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!started && Math.hypot(dx, dy) < DRAG_START) { return; }
      started = true;
      const now = performance.now(); vel = (ev.clientY - lastY) / Math.max(1, now - lastT); lastY = ev.clientY; lastT = now;
      ev.preventDefault();
      onMove(dx, dy, now - t0);
    };
    const stop = (): void => {
      stopTrack.current = null;
      win.removeEventListener('pointermove', move); win.removeEventListener('pointerup', up); win.removeEventListener('pointercancel', up);
    };
    stopTrack.current = stop;
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointer) { return; }
      stop();
      if (ev.type === 'pointercancel') {
        if (sheet) { setSheetDrag(0); }
        else if (pendingRect.current) { flushLiveRect(pendingRect.current); }
        return;
      }
      if (started) { onEnd(ev.clientX - sx, ev.clientY - sy, vel); }
    };
    win.addEventListener('pointermove', move); win.addEventListener('pointerup', up); win.addEventListener('pointercancel', up);
  };

  const onHeadDown = (e: React.PointerEvent): void => {
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea, [role="tab"]')) { return; }
    if (sheet) {
      if (e.pointerType === 'touch') { return; }   /* 触屏下拉交给 bindPanelGestures */
      track(e, (_dx, dy) => setSheetDrag(Math.max(0, dy)), (_dx, dy, v) => {
        const h = ref.current?.getBoundingClientRect().height ?? vp.h;
        setSheetDrag(0);
        if (sheetShouldClose(dy, h, v)) { onClose(); }
      });
      return;
    }
    const start = rect;
    track(e, (dx, dy) => applyLiveRect({ ...start, x: start.x + dx, y: start.y + dy }), (dx, dy) => flushLiveRect({ ...start, x: start.x + dx, y: start.y + dy }));
  };

  const onResizeDown = (e: React.PointerEvent): void => {
    const start = rect;
    track(e, (dx, dy) => applyLiveRect({ ...start, w: start.w + dx, h: start.h + dy }), (dx, dy) => flushLiveRect({ ...start, w: start.w + dx, h: start.h + dy }));
  };
  const onResizeKey = (e: React.KeyboardEvent): void => {
    const step = e.shiftKey ? 48 : 16;
    const d: Record<string, [number, number]> = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] };
    const v = d[e.key];
    if (!v) { return; }
    e.preventDefault();
    commit({ ...rect, w: rect.w + v[0], h: rect.h + v[1] });
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); onClose(); }
  };

  const style = (sheet
    ? {}
    : { '--k-panel-x': rect.x + 'px', '--k-panel-y': rect.y + 'px', '--k-panel-w': rect.w + 'px', '--k-panel-h': rect.h + 'px' }) as unknown as React.CSSProperties;

  return (
    <div ref={ref} {...k('panel')} data-layout={sheet ? 'sheet' : 'floating'} data-k-width={!sheet && rect.w >= 900 ? 'wide' : 'narrow'} data-k-level="surface-1" role="dialog" aria-modal="false"
      aria-labelledby={titleId} tabIndex={-1} style={style} onKeyDown={onKeyDown}>
      <LevelProvider level="surface-1">
        <span {...ornament('panel-scene')} />
        <span {...ornament('surface-backdrop')} />
        <div ref={headRef} {...part('head')} onPointerDown={onHeadDown}>
          {sheet ? <span {...part('grip')} aria-hidden="true" /> : null}
          <span {...ornament('panel-head-start')} />
          <h2 {...part('title')} id={titleId}>{title}</h2>
          <span {...ornament('panel-art')} />
          {actions ? <div {...part('actions')}>{actions}</div> : null}
          <span {...ornament('panel-head-end')} />
          {closable ? <IconButton label={closeLabel} variant="ghost" onClick={onClose} {...part('close')}><IconClose /></IconButton> : null}
        </div>
        <div ref={bodyRef} {...part('body')}><SwipeHostContext.Provider value={swipeStep}>{children}</SwipeHostContext.Provider></div>
        {footer ? <div {...part('foot')}>{footer}</div> : null}
        {sheet ? null : <div {...part('resize')} role="separator" aria-orientation="vertical" aria-label="调整大小（方向键）" tabIndex={0} onPointerDown={onResizeDown} onKeyDown={onResizeKey} />}
      </LevelProvider>
    </div>
  );
}
