/**
 * 消息前端（前端重构-消息前端方案 第六节，用户 2026-10-28 拍板）：
 *   A 正文由我们渲染；B 对白 / 心理描写 / 专有名词按方案建议；C 电脑、手机都两字缩进；
 *   D 行动选项留在消息末尾，只有最新一条回复渲染；E 生成期间就用我们的排版逐步渲染；F 思维链默认折叠、显示字数。
 * 四个前端共用一条对齐轴（--k-read-measure）与间距节奏；三种存在感：正文（主体）、思维链 / 搜索资料（边注，默认收起）、行动选项（操作）。
 * 这里只管结构与状态，外观全部由皮肤通过钩子决定（data-k="msg-*"）。
 */
import * as React from 'react';
import { k, part } from '../ds/hooks';
import { IconCheck, IconChevronDown, IconCode, IconCopy, IconFill, IconPencil, IconSend, IconTrash, IconUndo } from '../ds/icons';
import { ICONS } from '../ds/icons/registry';
import { Badge, Button, IconButton, LevelProvider, Segmented, Spinner, TextField, ornament, useFlavor } from '../ds';
import { InlineMarkdown, Markdown } from './markdown';
import { countChars, parseBody, siteOf, splitReply, type Inline, type OptionItem, type SearchRecord } from './parse';

/** 复制到剪贴板（消息在宿主页面里，clipboard API 不可用时退回 execCommand） */
export async function copyText(doc: Document, text: string): Promise<boolean> {
  try { await doc.defaultView!.navigator.clipboard.writeText(text); return true; } catch (e) { /* 退回旧办法 */ }
  try {
    const ta = doc.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    doc.body.appendChild(ta); ta.select();
    const ok = doc.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

function CopyButton({ text, label }: { text: string; label: string }): React.JSX.Element {
  const [done, setDone] = React.useState(false);
  const ref = React.useRef<HTMLButtonElement>(null);
  return (
    <IconButton ref={ref} size="sm" variant="ghost" label={done ? '已复制' : label}
      onClick={() => { void copyText(ref.current!.ownerDocument, text).then((ok) => { setDone(ok); window.setTimeout(() => setDone(false), 1500); }); }}>
      <IconCopy width={16} height={16} />
    </IconButton>
  );
}

/* ───────── 正文 ───────── */

function renderInline(xs: Inline[], key: string): React.ReactNode[] {
  return xs.map((x, i) => {
    const kk = key + i;
    switch (x.t) {
      case 'text': return <React.Fragment key={kk}>{x.v}</React.Fragment>;
      case 'name': return <span key={kk} {...part('name')}>{x.v}</span>;
      case 'term': return <span key={kk} {...part('term')}>【{x.v}】</span>;
      case 'keyword': return <strong key={kk} {...part('keyword')}>{renderInline(x.kids, kk)}</strong>;
      case 'thought': return <em key={kk} {...part('thought')}>{renderInline(x.kids, kk)}</em>;
      case 'dialogue': return (
        <span key={kk} {...part('dialogue')}>
          <span {...part('quote')}>{x.open}</span>{renderInline(x.kids, kk)}{x.close ? <span {...part('quote')}>{x.close}</span> : null}
        </span>
      );
    }
  });
}

export function MsgBody({ text, streaming }: { text: string; streaming: boolean }): React.JSX.Element {
  const [raw, setRaw] = React.useState(false);
  const blocks = React.useMemo(() => parseBody(text), [text]);
  const last = blocks.length - 1;
  return (
    <section {...k('msg-body', { view: raw ? 'raw' : 'rendered' })} data-streaming={streaming ? '' : undefined} aria-busy={streaming || undefined}>
      {/* 头部：字数 + 工具（用户 2026-10-28：相关按钮放在前端头部，不放尾部）。生成中只显示字数 */}
      <div {...part('head')}>
        <span {...part('count')}>{countChars(text)} 字</span>
        {streaming ? null : (
          <span {...part('tools')}>
            <IconButton size="sm" variant="ghost" label={raw ? '看排版' : '看原文'} aria-pressed={raw} onClick={() => setRaw(!raw)}><IconCode width={16} height={16} /></IconButton>
            <CopyButton text={text.trim()} label="复制正文" />
          </span>
        )}
      </div>
      {raw ? <pre {...part('raw')}>{text.trim()}</pre> : (
        <div {...part('text')} data-k-content="body">
          {blocks.map((b, i) => (b.t === 'scene'
            ? <hr key={i} {...part('scene-break')} />
            : <p key={i} {...part('para')}>{renderInline(b.kids, 'p' + i)}{streaming && i === last ? <span {...part('caret')} aria-hidden="true" /> : null}</p>))}
          {streaming && (last < 0 || blocks[last]!.t === 'scene') ? <p {...part('para')}><span {...part('caret')} aria-hidden="true" /></p> : null}
        </div>
      )}
    </section>
  );
}

/**
 * 折叠外壳：内容一直在 DOM 里，收起 / 展开靠 CSS 的行高过渡（0fr ↔ 1fr），收起也有动画；
 * 收起时 inert（不可聚焦、读屏跳过）。碎光的「沿线铺开 / 收拢」由 fx/fracture.ts 监听 data-state 来画。
 */
function Fold({ open, id, children }: { open: boolean; id: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div {...part('fold')} data-state={open ? 'open' : 'closed'} {...(open ? {} : { inert: '' as unknown as boolean, 'aria-hidden': true })}>
      <div {...part('body')} id={id}>{children}</div>
    </div>
  );
}

/* ───────── 思维链 ───────── */

/** 思维链头部的原生操作：思维链存在酒馆原生思维链块里时，编辑 / 删除交给酒馆自己的按钮（用户：原生入口要保留） */
export interface ThinkActions { edit?: () => void; remove?: () => void }

export function MsgThink({ text, streaming, thinker = '奈亚子', actions, slotted }: {
  text: string; streaming: boolean; thinker?: string; actions?: ThinkActions;
  /** 内容由宿主的页面 DOM 经 slot 提供（酒馆里：酒馆渲染、统一管线）；否则用内置的 Markdown 渲染（预览） */
  slotted?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const [raw, setRaw] = React.useState(false);
  const id = React.useId();
  const thinkLive = useFlavor('think.live', '{name}思考中', { name: thinker });
  const thinkDone = useFlavor('think.done', '{name}思考了', { name: thinker });
  const n = Array.from(text.replace(/\s/g, '')).length;
  const Brain = ICONS['brain']!;
  return (
    <section {...k('msg-think', { view: raw ? 'raw' : 'rendered' })} data-state={open ? 'open' : 'closed'} data-streaming={streaming ? '' : undefined}>
      {/* 头部：左边是展开 / 收起（「奈亚子思考了 N 字」），展开后右边是排版 / 原文与复制（按钮里不能嵌按钮，所以分开） */}
      <div {...part('head')}>
        <button type="button" {...part('toggle')} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <span {...ornament('state-face')} data-k-face={streaming ? 'think' : 'done'} />
          <span {...part('icon')} aria-hidden="true">{streaming ? <Spinner size="sm" label="思考中" /> : <Brain width="100%" height="100%" strokeWidth={1.75} />}</span>
          <span {...part('title')}>{streaming ? thinkLive : thinkDone}</span>
          <span {...part('count')}>{n} 字</span>
          <span {...part('chevron')} aria-hidden="true"><IconChevronDown width={16} height={16} /></span>
        </button>
        {open ? (
          <span {...part('tools')}>
            <Segmented size="sm" label="显示方式" value={raw ? 'raw' : 'md'} onValueChange={(v) => setRaw(v === 'raw')} options={[{ value: 'md', label: '排版' }, { value: 'raw', label: '原文' }]} />
            <CopyButton text={text} label="复制思维链" />
            {actions && actions.edit ? <IconButton size="sm" variant="ghost" label="编辑思维链" onClick={actions.edit}><IconPencil width={16} height={16} /></IconButton> : null}
            {actions && actions.remove ? <IconButton size="sm" variant="ghost" label="删除思维链" onClick={actions.remove}><IconTrash width={16} height={16} /></IconButton> : null}
          </span>
        ) : null}
      </div>
      <Fold open={open} id={id}>
        {raw ? <pre {...part('raw')}>{text}</pre> : slotted ? <slot name="content" /> : <div {...part('markdown')} data-k-content="think"><Markdown text={text} /></div>}
      </Fold>
    </section>
  );
}

/* ───────── 搜索资料 ───────── */

export function MsgSearch({ records, pending, slotted }: { records: SearchRecord[]; pending: boolean; slotted?: boolean }): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  const sources = records.flatMap((r) => r.sources);
  const searchDone = useFlavor('search.done', '参考了 {n} 个来源', { n: sources.length });
  const sites = [...new Set(sources.map((s) => siteOf(s.url)))];
  const Search = ICONS['search']!;
  /* 每条记录都没找到资料：状态头像换成「出错」（data-k-face="oops"） */
  const miss = searchMissed(records);
  return (
    <section {...k('msg-search')} data-state={open ? 'open' : 'closed'} data-streaming={pending ? '' : undefined}>
      <div {...part('head')}>
      <button type="button" {...part('toggle')} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} disabled={!records.length}>
        <span {...ornament('state-face')} data-k-face={miss ? 'oops' : 'search'} />
        <span {...part('icon')} aria-hidden="true">{pending ? <Spinner size="sm" label="整理资料中" /> : <Search width="100%" height="100%" strokeWidth={1.75} />}</span>
        <span {...part('title')}>{miss ? '没找到可用资料' : records.length ? searchDone : '正在整理资料'}</span>
        {sites.length ? <span {...part('sites')}>{sites.slice(0, 3).join(' · ')}{sites.length > 3 ? ' 等' : ''}</span> : null}
        {records.length ? <span {...part('chevron')} aria-hidden="true"><IconChevronDown width={16} height={16} /></span> : null}
      </button>
      </div>
      <Fold open={open} id={id}>
          {slotted ? <slot name="content" /> : records.map((r, ri) => {
            const num = new Map(r.sources.map((s, i) => [s.id, i + 1]));
            return (
              <div key={ri} data-k-content="search">
                {r.world ? <p {...part('scope')}>范围{r.origin === 'native' ? '（模型自带搜索）' : ''}：{r.world}</p> : null}
                {r.facts.length ? (
                  <ol {...part('facts')}>
                    {r.facts.map((f, i) => <li key={i} {...part('fact')}><InlineMarkdown text={f.text} />{f.source_ids.map((sid) => <sup key={sid} {...part('ref')}>[{num.get(sid)}]</sup>)}</li>)}
                  </ol>
                ) : <p {...part('status')}>{r.status === 'not_found' ? '本次没有找到可用资料。' : r.status === 'budget_exceeded' ? '资料超过本轮长度预算，未加入新事实。' : '本次没有需要补充的新事实。'}</p>}
                {r.sources.length ? (
                  <ol {...part('sources')}>
                    {r.sources.map((s, i) => <li key={s.id} {...part('source')} value={i + 1}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || siteOf(s.url)}</a> <span>{siteOf(s.url)}</span></li>)}
                  </ol>
                ) : null}
              </div>
            );
          })}
      </Fold>
    </section>
  );
}

/* ───────── 行动选项 ───────── */

export type OptionMode = 'fill' | 'send' | 'pick';
export interface OptionPickMeta { replace?: boolean; focus?: boolean; items?: OptionItem[] }
export interface OptionPickResult {
  ok: boolean;
  message?: string;
  undo?: () => boolean;
  focusInput?: () => void;
}
export type OptionPickHandler = (item: OptionItem, mode: 'fill' | 'send', meta?: OptionPickMeta) => OptionPickResult | boolean | void;

const TONE: Record<string, 'accent' | 'info' | 'success' | 'warning' | 'danger' | 'neutral'> = {
  行动: 'accent', 性格: 'info', 推进: 'success', 信息: 'info', 搞笑: 'warning', nsfw: 'danger', NSFW: 'danger'
};

/** 选项类型的稳定 id（皮肤按类型配色用 [data-k-type="…"]） */
const TYPE_ID: Record<string, string> = { 行动: 'action', 性格: 'persona', 推进: 'plot', 信息: 'info', 搞笑: 'fun', nsfw: 'nsfw', NSFW: 'nsfw', 其他: 'other' };

function normalizePickResult(res: OptionPickResult | boolean | void, fallbackOk: string, fallbackFail: string): OptionPickResult {
  if (res && typeof res === 'object') { return res; }
  if (res === false) { return { ok: false, message: fallbackFail }; }
  return { ok: true, message: fallbackOk };
}

export function MsgOptions({ items, pending, mode, onMode, onPick, defaultOpen = true, slotted, confirmSend = false, busy = false }: {
  items: OptionItem[]; pending: boolean; mode: OptionMode; onMode: (m: OptionMode) => void; onPick: OptionPickHandler;
  /** 标题与内容由宿主的页面 DOM 经 slot 提供（o{序号}-label / o{序号}-text） */
  slotted?: boolean;
  /** 默认展开还是收起（显示面板「行动选项默认」；用户 2026-10-29 要求放进显示面板）。改了设置，已渲染的选项跟着变 */
  defaultOpen?: boolean;
  /** 发送前二次确认（防手机误触） */
  confirmSend?: boolean;
  /** 外部正在生成：阻止发送操作 */
  busy?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(defaultOpen);
  React.useEffect(() => { setOpen(defaultOpen); }, [defaultOpen]);
  const [selected, setSelected] = React.useState<number[]>([]);
  const [note, setNote] = React.useState('');
  const [armed, setArmed] = React.useState<number | null>(null);
  const [doneIdx, setDoneIdx] = React.useState<{ idx: number; kind: 'fill' | 'send' } | null>(null);
  const [copiedIdx, setCopiedIdx] = React.useState<number | null>(null);
  const [sending, setSending] = React.useState(false);
  const [status, setStatus] = React.useState<{ text: string; undo?: () => boolean; focusInput?: () => void } | null>(null);
  const timers = React.useRef<{ armed: number; done: number; copy: number; send: number; status: number }>({ armed: 0, done: 0, copy: 0, send: 0, status: 0 });

  React.useEffect(() => () => {
    const t = timers.current;
    window.clearTimeout(t.armed); window.clearTimeout(t.done); window.clearTimeout(t.copy); window.clearTimeout(t.send); window.clearTimeout(t.status);
  }, []);

  /* 选项列表变化时：如果是流式追加保留已有前缀选中，否则清空选中与确认态 */
  const prevItemsRef = React.useRef<string[]>([]);
  const itemKeys = React.useMemo(() => items.map((x) => x.type + '\0' + x.title + '\0' + x.content), [items]);
  const itemsSig = itemKeys.join('\n');
  React.useEffect(() => {
    const prev = prevItemsRef.current;
    const isPrefix = prev.length > 0 && itemKeys.length >= prev.length && prev.every((k0, i) => itemKeys[i] === k0);
    prevItemsRef.current = itemKeys;
    setArmed((cur) => (cur !== null && isPrefix && cur < itemKeys.length ? cur : null));
    if (!isPrefix) {
      setSelected([]);
      setDoneIdx(null);
      setCopiedIdx(null);
    } else {
      setSelected((xs) => xs.filter((idx) => idx < itemKeys.length));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsSig]);

  React.useEffect(() => {
    if (mode !== 'send') { setArmed(null); }
    if (mode !== 'pick') { setSelected([]); }
  }, [mode]);

  const id = React.useId();
  const optTitle = useFlavor('options.title', '行动选项');

  const showStatus = React.useCallback((next: { text: string; undo?: () => boolean; focusInput?: () => void }, ms = 3200): void => {
    window.clearTimeout(timers.current.status);
    setStatus(next);
    timers.current.status = window.setTimeout(() => setStatus(null), ms);
  }, []);

  const flashDone = (idx: number, kind: 'fill' | 'send'): void => {
    window.clearTimeout(timers.current.done);
    setDoneIdx({ idx, kind });
    timers.current.done = window.setTimeout(() => setDoneIdx(null), 1200);
  };

  const armIndex = (idx: number): void => {
    window.clearTimeout(timers.current.armed);
    setArmed(idx);
    timers.current.armed = window.setTimeout(() => setArmed(null), 3000);
  };

  const runAction = (it: OptionItem, how: 'fill' | 'send', meta?: OptionPickMeta, idx?: number): void => {
    if (how === 'send') {
      if (busy || sending) { showStatus({ text: '正在生成中，请稍候' }); return; }
      const okMsg = meta?.items ? '已发送组合（' + meta.items.length + ' 项）' : '已发送「' + it.title + '」';
      const res = normalizePickResult(onPick(it, 'send', meta), okMsg, '发送失败，请稍后重试');
      if (res.ok) {
        window.clearTimeout(timers.current.send);
        setSending(true);
        timers.current.send = window.setTimeout(() => setSending(false), 1200);
        setArmed(null);
        if (idx !== undefined) { flashDone(idx, 'send'); }
        showStatus({ text: res.message || okMsg });
      } else {
        showStatus({ text: res.message || '发送失败' });
      }
      return;
    }
    const okMsg = meta?.items
      ? (meta.replace ? '已替换填入组合（' + meta.items.length + ' 项）' : '已填入组合（' + meta.items.length + ' 项）')
      : '已填入「' + it.title + '」';
    const res = normalizePickResult(onPick(it, 'fill', meta), okMsg, '未找到酒馆输入框');
    if (res.ok) {
      if (idx !== undefined) { flashDone(idx, 'fill'); }
      showStatus({
        text: res.message || okMsg,
        ...(res.undo ? { undo: res.undo } : {}),
        ...(res.focusInput ? { focusInput: res.focusInput } : {})
      }, res.undo ? 6000 : 3200);
    } else {
      showStatus({ text: res.message || '填入失败' });
    }
  };

  const activateItem = (it: OptionItem, idx: number, shiftKey = false): void => {
    if (shiftKey) {
      runAction(it, mode === 'send' ? 'fill' : 'send', undefined, idx);
      return;
    }
    if (mode === 'pick') {
      setSelected((xs) => (xs.includes(idx) ? xs.filter((x) => x !== idx) : [...xs, idx]));
      return;
    }
    if (mode === 'fill') {
      runAction(it, 'fill', undefined, idx);
      return;
    }
    if (busy || sending) { showStatus({ text: '正在生成中，请稍候' }); return; }
    if (confirmSend && armed !== idx) {
      armIndex(idx);
      return;
    }
    runAction(it, 'send', undefined, idx);
  };

  const selectedItems = selected.map((idx) => items[idx]).filter((x): x is OptionItem => !!x);
  const submitComposed = (how: 'fill' | 'send', replace = false): void => {
    if (!selectedItems.length) { return; }
    if (how === 'send' && (busy || sending)) { showStatus({ text: '正在生成中，请稍候' }); return; }
    const trimmedNote = note.trim();
    const parts = selectedItems.map((x) => x.content);
    if (trimmedNote) { parts.push(trimmedNote); }
    const combined: OptionItem = {
      title: selectedItems.map((x) => x.title).join(' + '),
      type: selectedItems[0]!.type,
      content: parts.join('\n')
    };
    const meta: OptionPickMeta = { items: selectedItems, ...(replace ? { replace: true } : {}) };
    const res = normalizePickResult(
      onPick(combined, how, meta),
      how === 'send'
        ? '已发送组合（' + selectedItems.length + ' 项）'
        : (replace ? '已替换填入组合（' + selectedItems.length + ' 项）' : '已填入组合（' + selectedItems.length + ' 项）'),
      how === 'send' ? '发送失败，请稍后重试' : '未找到酒馆输入框'
    );
    if (res.ok) {
      setSelected([]);
      setNote('');
      if (how === 'send') {
        window.clearTimeout(timers.current.send);
        setSending(true);
        timers.current.send = window.setTimeout(() => setSending(false), 1200);
        showStatus({ text: res.message || '已发送组合' });
      } else {
        showStatus({
          text: res.message || '已填入组合',
          ...(res.undo ? { undo: res.undo } : {}),
          ...(res.focusInput ? { focusInput: res.focusInput } : {})
        }, res.undo ? 6000 : 3200);
      }
    } else {
      showStatus({ text: res.message || '操作失败' });
    }
  };

  const onSectionKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) { return; }
    if (e.key === 'Escape') {
      if (armed !== null) { e.stopPropagation(); setArmed(null); }
      else if (selected.length) { e.stopPropagation(); setSelected([]); }
      return;
    }
    if (!open || !items.length || e.ctrlKey || e.metaKey || e.altKey) { return; }
    if (/^[1-9]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      const it = items[idx];
      if (!it) { return; }
      e.preventDefault();
      activateItem(it, idx, e.shiftKey);
    }
  };

  return (
    <section {...k('msg-options', { mode })} data-state={open ? 'open' : 'closed'} data-streaming={pending ? '' : undefined}
      data-single={items.length <= 1 ? '' : undefined} data-busy={busy ? '' : undefined} aria-label="行动选项" onKeyDown={onSectionKeyDown}>
      <div {...part('head')}>
        <button type="button" {...part('toggle')} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <span {...ornament('state-face')} data-k-face="options" />
          <span {...part('title')}>{optTitle}</span>
          {pending && !items.length ? null : <span {...part('count')}>{items.length} 个</span>}
          <span {...part('chevron')} aria-hidden="true"><IconChevronDown width={16} height={16} /></span>
        </button>
        <span {...part('mode')}>
          <Segmented size="sm" label="点选项时" value={mode} onValueChange={(v) => onMode(v as OptionMode)}
            options={[{ value: 'fill', label: '填入' }, { value: 'send', label: '发送' }, { value: 'pick', label: '组合' }]} />
        </span>
      </div>
      {pending && !items.length ? <p {...part('pending')}><Spinner size="sm" label="生成选项中" /> 正在生成选项……</p> : (
        <>
          <div {...part('fold')} id={id} data-state={open ? 'open' : 'closed'} {...(open ? {} : { inert: '' as unknown as boolean, 'aria-hidden': true })}>
            <ul {...part('list')}>
              {items.map((it, i) => {
                const orderPos = selected.indexOf(i);
                const isSelected = orderPos >= 0;
                const isArmed = armed === i;
                const isDone = doneIdx?.idx === i;
                const itemState = isArmed ? 'armed' : isSelected ? 'selected' : isDone ? 'done' : undefined;
                const stateLabel = isArmed ? '再点发送' : isDone ? (doneIdx!.kind === 'send' ? '已发送' : '已填入') : '';
                const actionPrefix = mode === 'pick' ? '选择：' : mode === 'send' ? (confirmSend && !isArmed ? '确认发送：' : '发送：') : '填入：';
                return (
                  <li key={i}>
                    <div role="button" tabIndex={0} {...part('item')} data-k-type={TYPE_ID[it.type] || 'other'} data-state={itemState}
                      aria-pressed={mode === 'pick' ? isSelected : undefined} title={it.content}
                      onClick={(e) => activateItem(it, i, e.shiftKey)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) { return; }
                        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateItem(it, i, e.shiftKey); }
                      }}
                      aria-label={actionPrefix + it.title + '。' + it.content}>
                      {/* 类型标签 + 标题 + 快捷动作一起作为头部，内容在下面占满整个宽度 */}
                      <span {...part('item-head')}>
                        {mode === 'pick' || isSelected ? <span {...part('order')} aria-hidden="true">{isSelected ? orderPos + 1 : ''}</span> : null}
                        <span {...part('type')}><Badge tone={TONE[it.type] || 'neutral'}>{it.type === 'nsfw' ? 'NSFW' : it.type}</Badge></span>
                        <span {...part('label')}>{slotted ? <slot name={'o' + i + '-label'} /> : <span data-k-content="option"><InlineMarkdown text={it.title} /></span>}</span>
                        <span {...part('item-actions')} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                          {stateLabel ? <span {...part('badge-state')} data-tone={isArmed ? 'warning' : 'success'}>{stateLabel}</span> : null}
                          {mode !== 'fill' ? (
                            <IconButton size="sm" variant="ghost" label={'填入：' + it.title} onClick={() => runAction(it, 'fill', undefined, i)}>
                              <IconFill width={14} height={14} />
                            </IconButton>
                          ) : null}
                          {mode !== 'send' ? (
                            <IconButton size="sm" variant="ghost" label={'发送：' + it.title} disabled={busy || sending} onClick={() => runAction(it, 'send', undefined, i)}>
                              <IconSend width={14} height={14} />
                            </IconButton>
                          ) : null}
                          <IconButton size="sm" variant="ghost" label={copiedIdx === i ? '已复制' : '复制内容'}
                            onClick={(e) => {
                              void copyText(e.currentTarget.ownerDocument, it.content).then((ok) => {
                                if (!ok) { return; }
                                window.clearTimeout(timers.current.copy);
                                setCopiedIdx(i);
                                timers.current.copy = window.setTimeout(() => setCopiedIdx(null), 1500);
                                showStatus({ text: '已复制「' + it.title + '」' }, 2000);
                              });
                            }}>
                            {copiedIdx === i ? <IconCheck width={14} height={14} /> : <IconCopy width={14} height={14} />}
                          </IconButton>
                        </span>
                      </span>
                      <span {...part('text')}>{slotted ? <slot name={'o' + i + '-text'} /> : <span data-k-content="option"><InlineMarkdown text={it.content} /></span>}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          {open && pending ? <p {...part('pending')}><Spinner size="sm" label="继续生成选项中" /> 正在生成更多选项……</p> : null}
          {open && mode === 'pick' && selectedItems.length > 0 ? (
            <div {...part('composer')} data-k-level="surface-1">
              <LevelProvider level="surface-1">
                <div {...part('composer-head')}>
                  <span>已选 {selectedItems.length} 项（按序拼接）</span>
                  <Button variant="ghost" size="sm" onClick={() => { setSelected([]); setNote(''); }}>清空</Button>
                </div>
                <div {...part('composer-note')}>
                  <TextField size="sm" aria-label="附言一句" placeholder="附言一句（可选，回车发送）" value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        submitComposed('send');
                      }
                    }} />
                </div>
                <div {...part('composer-actions')}>
                  <Button variant="primary" size="sm" disabled={busy || sending} onClick={() => submitComposed('send')}>发送</Button>
                  <Button size="sm" onClick={() => submitComposed('fill', false)}>填入</Button>
                  <Button variant="ghost" size="sm" onClick={() => submitComposed('fill', true)}>替换填入</Button>
                </div>
              </LevelProvider>
            </div>
          ) : null}
          {open && status ? (
            <div {...part('status')} data-k-level="surface-1" role="status" aria-live="polite">
              <LevelProvider level="surface-1">
                <span {...part('status-text')}>{status.text}</span>
                {status.undo || status.focusInput ? (
                  <span {...part('status-actions')}>
                    {status.undo ? (
                      <Button variant="ghost" size="sm" icon={<IconUndo width={14} height={14} />}
                        onClick={() => {
                          const ok = status.undo!();
                          showStatus({ text: ok ? '已撤销填入' : '输入框已改动，无法撤销' }, 2200);
                        }}>
                        撤销
                      </Button>
                    ) : null}
                    {status.focusInput ? (
                      <Button variant="ghost" size="sm" onClick={() => status.focusInput!()}>去编辑</Button>
                    ) : null}
                  </span>
                ) : null}
              </LevelProvider>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

/* ───────── 酒馆里的正文外壳（内容留在酒馆的 DOM 里） ───────── */

/**
 * 正文外壳：正文由**酒馆自己渲染**（markdown、正则、HTML 美化、其他插件插进去的按钮都照常），
 * 外壳只加一个头部（字数 / 看原文 / 复制）。正文节点留在页面的 DOM 里，通过 <slot> 显示在这里，
 * 所以字体、颜色（对白、心理描写）都跟酒馆的设置走（用户 2026-10-29：直接用酒馆的字体颜色设置）。
 */
export function MsgBodyShell({ raw, copy, streaming }: {
  /** 正文原文（<content> 里的那段，字数与「看原文」用） */
  raw: string;
  /** 生成中：头部只显示字数 */
  streaming?: boolean;
  /** 复制：取渲染后的干净正文（由调用方从页面 DOM 里取） */
  copy: () => string;
}): React.JSX.Element {
  const [showRaw, setShowRaw] = React.useState(false);
  const ref = React.useRef<HTMLButtonElement>(null);
  const [done, setDone] = React.useState(false);
  return (
    <section {...k('msg-body', { view: showRaw ? 'raw' : 'rendered' })} data-k-source="tavern">
      <div {...part('head')}>
        <span {...part('count')}>{countChars(raw)} 字</span>
        {streaming ? null : <span {...part('tools')}>
          <IconButton size="sm" variant="ghost" label={showRaw ? '看排版' : '看原文'} aria-pressed={showRaw} onClick={() => setShowRaw(!showRaw)}><IconCode width={16} height={16} /></IconButton>
          <IconButton ref={ref} size="sm" variant="ghost" label={done ? '已复制' : '复制正文'}
            onClick={() => { void copyText(ref.current!.ownerDocument, copy()).then((ok) => { setDone(ok); window.setTimeout(() => setDone(false), 1500); }); }}>
            <IconCopy width={16} height={16} />
          </IconButton>
        </span>}
      </div>
      {showRaw ? <pre {...part('raw')}>{raw.trim()}</pre> : null}
      <div {...part('slot')} hidden={showRaw}><slot /></div>
    </section>
  );
}

/** 思维链 / 搜索资料 / 行动选项各自一块：自己铺底色（酒馆主题可能是深色、皮肤是浅色，不铺底就保证不了对比度） */
export function MsgPart({ kind, editing, children }: { kind: string; editing?: boolean; children: React.ReactNode }): React.JSX.Element {
  return <div {...k('msg-view')} data-k-level="bg" data-k-kind={kind} data-editing={editing ? '' : undefined}><span {...ornament('surface-backdrop')} />{children}</div>;
}

/* ───────── 看板娘行（最新一条回复末尾） ───────── */

export type SignFace = 'think' | 'done' | 'oops';
/** 每条记录都没找到资料 */
export const searchMissed = (records: SearchRecord[]): boolean => records.length > 0 && records.every((r) => r.status === 'not_found' && !r.facts.length);

/**
 * 装饰槽 msg-sign：皮肤放角色小人 + 一句台词（风格文案 sign.live / sign.done / sign.oops）。
 * 整行是装饰（aria-hidden、不可交互），默认不显示；没有台词的皮肤也可以只放小人。
 */
export function MsgSign({ face }: { face: SignFace }): React.JSX.Element {
  const line = useFlavor('sign.' + (face === 'think' ? 'live' : face), '');
  return (
    <div {...ornament('msg-sign')} data-k-face={face}>
      <span data-k-part="face" />
      {line ? <span data-k-part="line">{line}</span> : null}
    </div>
  );
}

/* ───────── 一整条回复 ───────── */

export function MessageView({ raw, streaming, latest, mode, onMode, onPick, thinker, optionsOpen = true, confirmSend = false }: {
  /** 聊天原始数据里的这条回复（流式时是写到一半的文本） */
  raw: string; streaming: boolean;
  /** 是不是最新一条回复：只有它渲染行动选项（拍板 D） */
  latest: boolean;
  mode: OptionMode; onMode: (m: OptionMode) => void; onPick: OptionPickHandler;
  /** 思维链标题里的名字（默认奈亚子） */
  thinker?: string;
  /** 行动选项默认展开（显示面板设置） */
  optionsOpen?: boolean;
  /** 发送前二次确认 */
  confirmSend?: boolean;
}): React.JSX.Element {
  const r = React.useMemo(() => splitReply(raw), [raw]);
  const thinking = streaming && !!r.think && !r.think.closed;
  const bodyStreaming = streaming && !!r.body && !r.body.closed;
  return (
    /* 自己铺底色（画布层 bg）：酒馆主题可能是深色、皮肤是浅色，不铺底就保证不了对比度。皮肤可以把它做得很淡，但不能透明 */
    <div {...k('msg-view')} data-k-level="bg" data-streaming={streaming ? '' : undefined}>
      <span {...ornament('surface-backdrop')} />
      {r.think && r.think.text ? <MsgThink text={r.think.text} streaming={thinking} {...(thinker ? { thinker } : {})} /> : null}
      {r.search.length || (streaming && r.searchPending) ? <MsgSearch records={r.search} pending={streaming && r.searchPending} /> : null}
      {r.body ? <MsgBody text={r.body.text} streaming={bodyStreaming} />
        /* 刚开始生成、还没写到任何内容：先放一个只有光标的正文，免得是一张空纸 */
        : streaming && !r.think && !r.search.length ? <MsgBody text="" streaming /> : null}
      {latest && r.options && (r.options.items.length || (streaming && !r.options.closed))
        ? <MsgOptions items={r.options.items} pending={!r.options.closed} mode={mode} onMode={onMode} onPick={onPick} defaultOpen={optionsOpen} confirmSend={confirmSend} busy={streaming} /> : null}
      {latest ? <MsgSign face={streaming ? 'think' : searchMissed(r.search) ? 'oops' : 'done'} /> : null}
    </div>
  );
}

export { countChars };
export type { OptionItem };
