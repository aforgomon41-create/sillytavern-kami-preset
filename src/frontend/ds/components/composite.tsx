/**
 * 组合组件：页签、下拉、卡片（容器 / 选择 / 折叠）、对话框、提示。
 * 由多块组成、且有部分会 portal 出去的组件（下拉、对话框、提示），每一块根上同时带 data-k 与 data-k-part，
 * 这样 portal 出去的那块也能被 [data-k="select"][data-k-part="content"] 选中（前端契约第 4 节）。
 */
import * as React from 'react';
import * as RTabs from '@radix-ui/react-tabs';
import * as RSelect from '@radix-ui/react-select';
import * as RDialog from '@radix-ui/react-dialog';
import * as RTooltip from '@radix-ui/react-tooltip';
import * as RCollapsible from '@radix-ui/react-collapsible';
import { k, ornament, part } from '../hooks';
import { IconCheck, IconChevronDown, IconChevronRight, IconClose } from '../icons';
import { bindPanelGestures } from '../gestures';
import { LevelProvider, nextLevel, useHostWindow, useLevel, usePortal, useSwipeHost, type SwipeStep } from './context';
import { IconButton } from './controls';

/* ───────── 页签 ───────── */

export interface TabItem { value: string; label: React.ReactNode; content: React.ReactNode; disabled?: boolean }

export function Tabs({ items, value, defaultValue, onValueChange, mode = 'scroll', label, sidebar, swipe = false, sticky = false }: {
  items: TabItem[]; value?: string; defaultValue?: string; onValueChange?: (v: string) => void; mode?: 'scroll' | 'fit'; label: string;
  /** 手机上在内容区左右滑动切换页签（手势由所在面板统一处理；不在面板里时自己绑定） */
  swipe?: boolean;
  /** 竖排时可沿用原导航或页签皮肤钩子。切换方向不重建表单。 */
  sidebar?: 'nav' | 'tabs' | undefined;
  /** 页签条吸顶（放在可滚动的面板里时用） */
  sticky?: boolean;
}): React.JSX.Element {
  const [inner, setInner] = React.useState(defaultValue ?? items[0]?.value ?? '');
  const cur = value ?? inner;
  const change = (v: string): void => { if (value === undefined) { setInner(v); } if (onValueChange) { onValueChange(v); } };
  const listRef = React.useRef<HTMLDivElement>(null);
  const panelsRef = React.useRef<HTMLDivElement>(null);
  const host = useSwipeHost();
  const previous = React.useRef(cur);
  React.useLayoutEffect(() => {
    if (previous.current === cur) { return; }
    previous.current = cur;
    const pane = listRef.current?.closest<HTMLElement>('[data-k="panel"] > [data-k-part="body"]');
    if (pane && sticky) { pane.scrollTop = 0; }
  }, [cur, sticky]);

  /* 翻一页：按画出来的顺序，到头就停（不循环，免得滑一下跳回开头） */
  const stepRef = React.useRef<SwipeStep>(() => undefined);
  stepRef.current = (dir) => {
    const enabled = items.filter((i) => !i.disabled);
    const next = enabled[enabled.findIndex((it) => it.value === cur) + dir];
    if (next) { change(next.value); }
  };
  React.useEffect(() => {
    if (!swipe) { return undefined; }
    const step: SwipeStep = (dir) => stepRef.current(dir);
    if (host) { host.current = step; return () => { if (host.current === step) { host.current = null; } }; }
    const el = panelsRef.current;
    if (!el) { return undefined; }
    return bindPanelGestures({ root: el, handle: () => null, pane: () => el, isSheet: () => false, onClose: () => undefined, onDrag: () => undefined, step: () => step });
  }, [swipe, host]);

  /* 当前页签放不下时滚进视野（滑动翻页之后页签条跟着走）；只在真的看不见时才动，
     否则用户自己滚出来的位置会被一把拉回去（旧版 scrollTabIntoView 的教训） */
  React.useLayoutEffect(() => {
    const bar = listRef.current;
    if (!bar) { return; }
    const updateEdges = (): void => {
      const horizontal = sticky && !sidebar;
      bar.toggleAttribute('data-more-left', horizontal && bar.scrollLeft > 1);
      bar.toggleAttribute('data-more-right', horizontal && bar.scrollWidth - bar.clientWidth - bar.scrollLeft > 1);
    };
    const reveal = (): void => {
      const active = bar.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
      if (!active) { return; }
      const box = bar.getBoundingClientRect(), item = active.getBoundingClientRect();
      if (sidebar) {
        if (item.top < box.top) { bar.scrollTop += item.top - box.top; }
        else if (item.bottom > box.bottom) { bar.scrollTop += item.bottom - box.bottom; }
      } else if (bar.scrollWidth > bar.clientWidth + 1) {
        const pad = Math.min(24, Math.max(0, (bar.clientWidth - item.width) / 2));
        if (item.left < box.left + pad / 2) { bar.scrollLeft += item.left - box.left - pad; }
        else if (item.right > box.right - pad / 2) { bar.scrollLeft += item.right - box.right + pad; }
      }
      updateEdges();
    };
    reveal();
    if (sticky && !sidebar) { bar.addEventListener('scroll', updateEdges, { passive: true }); }
    const Observer = bar.ownerDocument.defaultView?.ResizeObserver;
    const observer = Observer && new Observer(reveal);
    observer?.observe(bar);
    // 字号和皮肤变化也会改变每个页签的宽度，外框尺寸可能保持不变。
    if (observer && !sidebar) { for (const tab of bar.children) { observer.observe(tab); } }
    return () => {
      bar.removeEventListener('scroll', updateEdges);
      observer?.disconnect();
    };
  }, [cur, sidebar, sticky]);

  /* 电脑：纵向滚轮在页签条上转成横向滚动；滚不动时把滚轮还给页面 */
  React.useEffect(() => {
    const bar = listRef.current;
    if (!bar) { return undefined; }
    const on = (ev: WheelEvent): void => {
      if (bar.scrollWidth - bar.clientWidth <= 1) { return; }
      const d = ev.deltaX !== 0 && Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
      const before = bar.scrollLeft;
      bar.scrollLeft = before + d;
      if (bar.scrollLeft !== before && ev.cancelable) { ev.preventDefault(); }
    };
    bar.addEventListener('wheel', on, { passive: false });
    return () => bar.removeEventListener('wheel', on);
  }, []);

  return (
    <RTabs.Root {...k('tabs', { mode })} data-sidebar={sidebar} orientation={sidebar ? 'vertical' : 'horizontal'} data-sticky={sticky ? '' : undefined} value={cur} onValueChange={change}>
      <RTabs.List ref={listRef} {...part('list')} {...(sidebar === 'nav' ? k('nav', { layout: 'sidebar' }) : {})} aria-label={label}>
        {items.map((it) => <RTabs.Trigger key={it.value} value={it.value} disabled={!!it.disabled} {...part(sidebar === 'nav' ? 'item' : 'tab')} aria-current={sidebar && it.value === cur ? 'page' : undefined}>{it.label}</RTabs.Trigger>)}
      </RTabs.List>
      <div ref={panelsRef} {...part('panels')} data-swipe={swipe ? '' : undefined}>
        {items.map((it) => <RTabs.Content key={it.value} value={it.value} {...part('panel')}>{it.content}</RTabs.Content>)}
      </div>
    </RTabs.Root>
  );
}

/* ───────── 下拉 ───────── */

export interface SelectOption { value: string; label: React.ReactNode; disabled?: boolean }

export function Select({ options, value, defaultValue, onValueChange, placeholder, size, disabled, 'aria-label': ariaLabel }: {
  options: SelectOption[]; value?: string; defaultValue?: string; onValueChange?: (v: string) => void; placeholder?: string;
  size?: 'sm' | 'md'; disabled?: boolean; 'aria-label'?: string;
}): React.JSX.Element {
  const portal = usePortal();
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);

  /* 酒馆里 React 跑在脚本 iframe、DOM 在主页面 Shadow DOM：Radix DismissableLayer 的 target instanceof Node
     跨文档恒为 false，导致点外部或再点触发器都无法收回。自己在宿主文档上用 composedPath() 处理收回。 */
  React.useEffect(() => {
    if (!open) { return undefined; }
    const doc = (portal && portal.ownerDocument) || (typeof document !== 'undefined' ? document : null);
    if (!doc) { return undefined; }
    const onDown = (ev: Event): void => {
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      if (contentRef.current && path.includes(contentRef.current)) { return; }
      if (triggerRef.current && path.includes(triggerRef.current)) {
        ev.preventDefault();
        ev.stopPropagation();
        setOpen(false);
        return;
      }
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') { setOpen(false); }
    };
    doc.addEventListener('pointerdown', onDown, true);
    doc.addEventListener('keydown', onKey, true);
    return () => {
      doc.removeEventListener('pointerdown', onDown, true);
      doc.removeEventListener('keydown', onKey, true);
    };
  }, [open, portal]);

  const ctl = { ...(value !== undefined ? { value } : {}), ...(defaultValue !== undefined ? { defaultValue } : {}), ...(onValueChange ? { onValueChange } : {}) };
  return (
    <RSelect.Root {...ctl} open={open} onOpenChange={setOpen} disabled={!!disabled}>
      <RSelect.Trigger ref={triggerRef} {...k('select', { size })} {...part('trigger')} {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}>
        <span {...part('value')}><RSelect.Value placeholder={placeholder} /></span>
        <RSelect.Icon {...part('icon')}><IconChevronDown /></RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal container={portal}>
        <RSelect.Content ref={contentRef} {...k('select')} {...part('content')} data-k-level="surface-1" position="popper" sideOffset={4} collisionPadding={8}
          onPointerDownOutside={() => setOpen(false)} onEscapeKeyDown={() => setOpen(false)}>
          <LevelProvider level="surface-1">
            <RSelect.Viewport {...part('viewport')}>
              {options.map((o) => (
                <RSelect.Item key={o.value} value={o.value} disabled={!!o.disabled} {...part('item')}>
                  <RSelect.ItemIndicator {...part('item-indicator')}><IconCheck width={14} height={14} /></RSelect.ItemIndicator>
                  <RSelect.ItemText>{o.label}</RSelect.ItemText>
                </RSelect.Item>
              ))}
            </RSelect.Viewport>
          </LevelProvider>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

/* ───────── 卡片 ───────── */

interface CardBase { title?: React.ReactNode; meta?: React.ReactNode; footer?: React.ReactNode; children?: React.ReactNode }

/** 容器卡：只是一块表面 */
export function Card({ title, meta, footer, children }: CardBase): React.JSX.Element {
  const lv = nextLevel(useLevel());
  return (
    <section {...k('card', { role: 'container' })} data-k-level={lv}>
      <LevelProvider level={lv}>
        {title || meta ? <header {...part('head')}>{title ? <h3 {...part('title')}>{title}</h3> : null}{meta ? <span {...part('meta')}>{meta}</span> : null}</header> : null}
        {children !== undefined ? <div {...part('body')}>{children}</div> : null}
        {footer ? <footer {...part('foot')}>{footer}</footer> : null}
        <span {...ornament('card-corner')} />
      </LevelProvider>
    </section>
  );
}

/**
 * 选择卡：单选与多选同一种样式（用户 2026-10-28 要求统一）。
 * 结构：卡片根是容器，里面是覆盖整张卡的「选择」按钮，右上角是独立的说明按钮（按钮里不能嵌按钮）。
 * 选中时整对换成「选中」配对，并加粗强调色边线（不只靠颜色）。不画勾选框 / 勾：选中高亮已经够清楚，
 * 勾选框在手机窄卡片里还会挤占标题宽度（用户 2026-10-28 要求去掉）。多选时语义是 checkbox，单选时是 radio。
 */
export function ChoiceCard({ title, meta, children, selected, onSelect, disabled, multi, info }: CardBase & {
  selected: boolean; onSelect: () => void; disabled?: boolean; multi?: boolean; info?: React.ReactNode;
}): React.JSX.Element {
  const lv = nextLevel(useLevel());
  return (
    <div {...k('card', { role: 'choice' })} data-k-level={lv} data-state={selected ? 'selected' : undefined} data-multi={multi ? '' : undefined} data-has-info={info ? '' : undefined}>
      <LevelProvider level={lv}>
        <button type="button" {...part('select')} role={multi ? 'checkbox' : 'radio'} aria-checked={selected} disabled={!!disabled} onClick={onSelect}>
          <span {...part('head')}>
            {title ? <span {...part('title')}>{title}</span> : null}
            {meta ? <span {...part('meta')}>{meta}</span> : null}
          </span>
          {children !== undefined ? <span {...part('body')}>{children}</span> : null}
        </button>
        {info ? <span {...part('info')}>{info}</span> : null}
        <span {...ornament('card-corner')} />
      </LevelProvider>
    </div>
  );
}

/** 折叠卡：头部是开关按钮，正文可收起；默认记住展开/折叠状态到 localStorage */
export function CollapseCard({ title, meta, children, open, defaultOpen, onOpenChange, persistKey, persist = true }: CardBase & {
  open?: boolean; defaultOpen?: boolean; onOpenChange?: (v: boolean) => void;
  /** 折叠记忆键（默认按纯文本标题派生；动态列表项可传 persist={false} 关闭记忆） */
  persistKey?: string;
  persist?: boolean;
}): React.JSX.Element {
  const lv = nextLevel(useLevel());
  const win = useHostWindow();
  const storageKey = React.useMemo(() => {
    if (!persist || open !== undefined) { return ''; }
    const raw = persistKey || (typeof title === 'string' && title.trim() ? 'title:' + title.trim() : '');
    return raw ? 'kami.fold.v1:' + raw : '';
  }, [persist, open, persistKey, title]);

  const [innerOpen, setInnerOpen] = React.useState<boolean>(() => {
    if (storageKey) {
      try {
        const v = win.localStorage.getItem(storageKey);
        if (v === '1') { return true; }
        if (v === '0') { return false; }
      } catch (e) { /* 忽略隐私模式读取异常 */ }
    }
    return !!defaultOpen;
  });

  const handleOpenChange = (next: boolean): void => {
    setInnerOpen(next);
    if (storageKey) {
      try { win.localStorage.setItem(storageKey, next ? '1' : '0'); } catch (e) { /* 忽略 */ }
    }
    if (onOpenChange) { onOpenChange(next); }
  };

  const ctl = open !== undefined
    ? { open, ...(onOpenChange ? { onOpenChange } : {}) }
    : { open: innerOpen, onOpenChange: handleOpenChange };

  return (
    <RCollapsible.Root {...k('card', { role: 'collapse' })} data-k-level={lv} {...ctl}>
      <LevelProvider level={lv}>
        <RCollapsible.Trigger {...part('head')}>
          <span {...part('indicator')}><IconChevronRight /></span>
          {title ? <span {...part('title')}>{title}</span> : null}
          {meta ? <span {...part('meta')}>{meta}</span> : null}
        </RCollapsible.Trigger>
        <RCollapsible.Content {...part('body')}>{children}</RCollapsible.Content>
      </LevelProvider>
    </RCollapsible.Root>
  );
}

/* ───────── 对话框 ───────── */

export function Dialog({ open, onOpenChange, title, description, children, footer, size, trigger, closeLabel = '关闭', clean = false, dismissOnOutsideClick = false }: {
  open?: boolean; onOpenChange?: (v: boolean) => void; title: React.ReactNode; description?: React.ReactNode;
  children?: React.ReactNode; footer?: React.ReactNode; size?: 'sm' | 'md' | 'lg'; trigger?: React.ReactNode; closeLabel?: string;
  /** 干净弹窗：不画皮肤背景装饰图、不给底部留立绘空位（用于大图预览、编辑标签等紧凑弹窗） */
  clean?: boolean;
  /** 点遮罩是否关闭。默认 false：只能点弹窗里的关闭 / 取消按钮或按 Esc 关，免得点外面误关表单、误中断正在进行的操作。
   *  只有纯查看、没有未保存内容的预览 / 大图弹窗才显式打开。 */
  dismissOnOutsideClick?: boolean;
}): React.JSX.Element {
  const portal = usePortal();
  const ctl = { ...(open !== undefined ? { open } : {}), ...(onOpenChange ? { onOpenChange } : {}) };
  /* 在酒馆里，运行库跑在酒馆助手的 iframe 里，窗口却画在酒馆页面（另一个 document）上。
     Radix 的模态焦点陷阱只认 iframe 自己的 document：那边 activeElement 永远是 body，
     于是窗口里任何节点被替换（受控 textarea 每打一个字就换一次文本节点）都会把焦点抢回窗口外框——
     手动搜索、编辑条目的输入框只能打进一个字（2026-11-25 用户反馈，酒馆与 TauriTavern 都有）。
     跨 document 时改用非模态，遮罩自己画；同一个 document（设计预览）仍是模态。
     焦点陷阱跨 document 本来就不生效（它的 focusin 监听挂在 iframe 上），所以这里没有丢掉什么。 */
  const cross = !!portal && portal.ownerDocument !== (typeof document !== 'undefined' ? document : null);
  React.useEffect(() => {
    if (!cross || !open || !portal) { return undefined; }
    const doc = portal.ownerDocument;
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape' && !ev.defaultPrevented && onOpenChange) { onOpenChange(false); }
    };
    doc.addEventListener('keydown', onKey);
    return () => doc.removeEventListener('keydown', onKey);
  }, [cross, open, portal, onOpenChange]);
  return (
    <RDialog.Root {...ctl} modal={!cross}>
      {trigger ? <RDialog.Trigger asChild>{trigger}</RDialog.Trigger> : null}
      <RDialog.Portal container={portal}>
        {cross
          ? <div {...k('dialog')} {...part('overlay')} data-state="open" aria-hidden="true" onClick={() => { if (dismissOnOutsideClick && onOpenChange) { onOpenChange(false); } }} />
          : <RDialog.Overlay {...k('dialog')} {...part('overlay')} />}
        <RDialog.Content {...k('dialog', { size })} {...part('content')} data-k-level="surface-1" data-clean={clean ? '' : undefined} {...(description ? {} : { 'aria-describedby': undefined })}
          onInteractOutside={(event) => { if (!dismissOnOutsideClick) { event.preventDefault(); } }}>
          <LevelProvider level="surface-1">
            {clean ? null : <span {...ornament('surface-backdrop')} />}
            <div {...part('head')}>
              <RDialog.Title {...part('title')}>{title}</RDialog.Title>
              <RDialog.Close asChild><IconButton label={closeLabel} variant="ghost" {...part('close')}><IconClose /></IconButton></RDialog.Close>
            </div>
            {description ? <RDialog.Description {...part('description')}>{description}</RDialog.Description> : null}
            <div {...part('body')}>{children}</div>
            {footer ? <div {...part('foot')}>{footer}</div> : null}
          </LevelProvider>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

/* ───────── 提示 ───────── */

export function TooltipProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <RTooltip.Provider delayDuration={300}>{children}</RTooltip.Provider>;
}

/* ───────── 页签记忆 Hook（localStorage 键 kami.tab.v1:<key>） ───────── */

const TAB_PREFIX = 'kami.tab.v1:';
function readSavedTab(host: Window | undefined, key: string): string | null {
  try {
    const ls = host?.localStorage;
    if (!ls || typeof ls.getItem !== 'function') { return null; }
    return ls.getItem(TAB_PREFIX + key);
  } catch { return null; }
}
function writeSavedTab(host: Window | undefined, key: string, value: string): void {
  try {
    const ls = host?.localStorage;
    if (!ls || typeof ls.setItem !== 'function') { return; }
    ls.setItem(TAB_PREFIX + key, value);
  } catch { /* 存储不可用时静默忽略 */ }
}

export function usePersistedTab(
  key: string,
  fallback: string,
  valid?: readonly string[],
  override?: string,
  skipSave?: readonly string[],
): [string, (next: string) => void] {
  const host = useHostWindow();
  const [val, setVal] = React.useState<string>(() => {
    if (override) { return override; }
    const saved = readSavedTab(host, key);
    if (saved && (!valid || valid.includes(saved))) { return saved; }
    return fallback;
  });
  React.useEffect(() => {
    if (override) { setVal(override); }
  }, [override]);
  const set = React.useCallback((next: string): void => {
    setVal(next);
    if (!skipSave || !skipSave.includes(next)) {
      writeSavedTab(host, key, next);
    }
  }, [host, key, skipSave]);
  return [val, set];
}

export function Tooltip({ content, children }: { content: React.ReactNode; children: React.ReactElement }): React.JSX.Element {
  const portal = usePortal();
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal container={portal}>
        <RTooltip.Content {...k('tooltip')} {...part('content')} data-k-level="inverse" sideOffset={6} collisionPadding={8}>{content}</RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
