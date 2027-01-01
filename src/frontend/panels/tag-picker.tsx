/**
 * 中英双语 Tag 胶囊输入 + Danbooru 标签超市 + 远程同人角色检索器。
 * - 任意胶囊命中中文时同时展示「中文 + 英文原文」，未命中仅展示英文。
 * - 内置精选分类货架开箱即用；远程词库（general / character / copyright）按需拉取并缓存于 IndexedDB，支持检查更新与本地导入。
 */
import * as React from 'react';
import { Badge, Button, Dialog, IconButton, TextField, ICONS } from '../ds';
import type { FandomCharResult, TagCatalogBridge } from './toolbox-types';

function stripWeight(t: string): string {
  let s = String(t || '').trim();
  const m = /^[-+]?\d+(?:\.\d+)?::([\s\S]*?)\s*::\s*$/.exec(s);
  if (m) { s = m[1]!.trim(); }
  s = s.replace(/^[{[(]+/, '').replace(/[}\])]+$/, '').replace(/:\s*-?\d+(?:\.\d+)?\s*$/, '');
  return s.trim();
}

function parseWeightTag(raw: string): { weight: number | null; tag: string } {
  const s = String(raw || '').trim();
  if (!s) { return { weight: null, tag: '' }; }
  const m = /^([-+]?\d+(?:\.\d+)?)::([\s\S]*?)\s*::\s*$/.exec(s);
  if (m) {
    const n = Number(m[1]);
    return { weight: Number.isFinite(n) ? n : null, tag: m[2]!.trim() };
  }
  let up = 0; let t = s;
  while (t.length >= 2 && t[0] === '{' && t[t.length - 1] === '}') { t = t.slice(1, -1); up++; }
  if (up > 0) { return { weight: Number(Math.pow(1.05, up).toFixed(2)), tag: t.trim() }; }
  let dn = 0; t = s;
  while (t.length >= 2 && t[0] === '[' && t[t.length - 1] === ']') { t = t.slice(1, -1); dn++; }
  if (dn > 0) { return { weight: Number(Math.pow(1.05, -dn).toFixed(2)), tag: t.trim() }; }
  return { weight: null, tag: s };
}

function formatWeightTag(baseTag: string, weight: number | null): string {
  const tag = stripWeight(baseTag);
  if (!tag) { return ''; }
  if (weight === null || !Number.isFinite(weight) || Math.abs(weight - 1) < 0.001) { return tag; }
  const w = Number(weight.toFixed(2));
  return w + '::' + tag + (/\d$/.test(tag) ? ' ::' : '::');
}

function normKey(t: string): string {
  return stripWeight(t).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

function splitTags(raw: string): string[] {
  const s = String(raw || '');
  const out: string[] = [];
  let cur = '', inNum = false, depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === ':' && s[i + 1] === ':') {
      cur += '::'; i++;
      if (!inNum) { if (/[-+]?\d+(?:\.\d+)?::$/.test(cur)) { inNum = true; } }
      else { inNum = false; }
      continue;
    }
    if (!inNum && (ch === '{' || ch === '[')) { depth++; cur += ch; continue; }
    if (!inNum && (ch === '}' || ch === ']') && depth > 0) { depth--; cur += ch; continue; }
    if (!inNum && depth === 0 && (ch === ',' || ch === '，' || ch === '\n')) {
      const tr = cur.trim().replace(/^,+|,+$/g, '').trim();
      if (tr) { out.push(tr); }
      cur = ''; continue;
    }
    cur += ch;
  }
  const tail = cur.trim().replace(/^,+|,+$/g, '').trim();
  if (tail) { out.push(tail); }
  return out;
}

const WEIGHT_PRESETS = [-2, -1, 0.7, 0.8, 1, 1.2, 1.4, 1.6, 1.8];

/** 原生 label 包裹 file input：跨 iframe 避免 React 合成 change 丢失 */
function DictFilePick({ label, onText }: { label: string; onText: (text: string, name: string) => void }): React.JSX.Element {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const cbRef = React.useRef(onText);
  cbRef.current = onText;
  React.useEffect(() => {
    const el = inputRef.current;
    if (!el) { return undefined; }
    const handle = (): void => {
      const f = el.files && el.files[0];
      el.value = '';
      if (!f) { return; }
      const r = new FileReader();
      r.onload = () => cbRef.current(String(r.result || ''), f.name);
      r.readAsText(f);
    };
    el.addEventListener('change', handle);
    return () => el.removeEventListener('change', handle);
  }, []);
  return (
    <label style={{
      position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px',
      borderRadius: 'var(--k-r-sm)', border: 'var(--k-border-w) solid var(--k-divider)',
      background: 'var(--k-surface-2)', fontSize: 'var(--k-fs-xs)', cursor: 'pointer', whiteSpace: 'nowrap'
    }}>
      <span>{label}</span>
      <input ref={inputRef} type="file" style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }} />
    </label>
  );
}

/** 单个中英双语 Tag 胶囊（支持 NAI V5 权重角标与点击快捷调权） */
export function TagChip({ tag, catalog, onRemove, onWeightChange }: {
  tag: string;
  catalog?: TagCatalogBridge | null | undefined;
  onRemove?: () => void;
  onWeightChange?: (nextTag: string) => void;
}): React.JSX.Element {
  const parsed = React.useMemo(() => parseWeightTag(tag), [tag]);
  const zhInfo = React.useMemo(() => catalog?.lookupZh(parsed.tag) || null, [catalog, parsed.tag]);
  const [editingW, setEditingW] = React.useState(false);
  const [wDraft, setWDraft] = React.useState('');
  const Close = ICONS['x'];
  const wVal = parsed.weight;
  const hasWeight = wVal !== null && Math.abs(wVal - 1) >= 0.001;
  const wLabel = hasWeight ? (wVal! < 0 ? String(wVal) : ('×' + wVal)) : '';
  const wColor = !hasWeight ? undefined : (wVal! < 0 ? 'var(--k-danger)' : wVal! > 1 ? 'var(--k-accent)' : 'var(--k-on-muted)');

  const applyWeight = (next: number | null): void => {
    if (!onWeightChange) { return; }
    const formatted = formatWeightTag(parsed.tag, next);
    if (formatted) { onWeightChange(formatted); }
  };
  const openEditor = (): void => {
    if (!onWeightChange) { return; }
    setWDraft(hasWeight ? String(wVal) : '1');
    setEditingW((v) => !v);
  };

  return (
    <span style={{ display: 'inline-grid', gap: 4, maxWidth: '100%' }}>
      <span title={zhInfo?.notes || (zhInfo ? zhInfo.zh + ' / ' + parsed.tag : tag)} style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%',
        padding: '2px 6px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', lineHeight: 1.35,
        background: 'var(--k-surface-2)',
        border: 'var(--k-border-w) solid ' + (hasWeight && wVal! < 0 ? 'var(--k-danger)' : hasWeight && wVal! > 1 ? 'var(--k-accent)' : 'var(--k-divider)'),
        color: 'var(--k-on)',
        cursor: onWeightChange ? 'pointer' : 'default'
      }} onClick={onWeightChange ? openEditor : undefined}>
        {hasWeight ? (
          <span style={{ fontWeight: 700, color: wColor, fontVariantNumeric: 'tabular-nums' }}>{wLabel}</span>
        ) : null}
        {zhInfo?.zh ? <span style={{ fontWeight: 600, color: 'var(--k-on)' }}>{zhInfo.zh}</span> : null}
        <span style={{ color: zhInfo?.zh ? 'var(--k-on-muted)' : 'var(--k-on)', wordBreak: 'break-word' }}>{parsed.tag}</span>
        {onRemove ? (
          <button type="button" aria-label={'移除 ' + tag} onClick={(e) => { e.stopPropagation(); onRemove(); }} style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, marginLeft: 1,
            width: 14, height: 14, border: 0, background: 'transparent', color: 'var(--k-on-muted)', cursor: 'pointer', flexShrink: 0
          }}>
            {Close ? <Close width={11} height={11} /> : '×'}
          </button>
        ) : null}
      </span>
      {editingW && onWeightChange ? (
        <span style={{
          display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 3,
          padding: '4px 6px', borderRadius: 'var(--k-r-sm)',
          background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)'
        }} onClick={(e) => e.stopPropagation()}>
          {WEIGHT_PRESETS.map((pv) => {
            const on = pv === 1 ? !hasWeight : (hasWeight && Math.abs(wVal! - pv) < 0.005);
            return (
              <button key={pv} type="button" onClick={() => { applyWeight(pv === 1 ? null : pv); setWDraft(String(pv)); }} style={{
                padding: '1px 5px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                border: 'var(--k-border-w) solid ' + (on ? 'var(--k-accent)' : 'var(--k-divider)'),
                background: on ? 'var(--k-selected)' : 'var(--k-surface-2)',
                color: on ? 'var(--k-on-selected)' : 'var(--k-on)', fontVariantNumeric: 'tabular-nums'
              }}>{pv === 1 ? '原词' : pv}</button>
            );
          })}
          <button type="button" aria-label="权重减0.1" onClick={() => {
            const next = Number(((hasWeight ? wVal! : 1) - 0.1).toFixed(2));
            applyWeight(Math.abs(next - 1) < 0.001 ? null : next); setWDraft(String(next));
          }} style={{ padding: '1px 6px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', cursor: 'pointer', border: 'var(--k-border-w) solid var(--k-divider)', background: 'var(--k-surface-2)', color: 'var(--k-on)' }}>-0.1</button>
          <button type="button" aria-label="权重加0.1" onClick={() => {
            const next = Number(((hasWeight ? wVal! : 1) + 0.1).toFixed(2));
            applyWeight(Math.abs(next - 1) < 0.001 ? null : next); setWDraft(String(next));
          }} style={{ padding: '1px 6px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', cursor: 'pointer', border: 'var(--k-border-w) solid var(--k-divider)', background: 'var(--k-surface-2)', color: 'var(--k-on)' }}>+0.1</button>
          <input type="number" step="0.1" value={wDraft} aria-label="自定义权重" onChange={(e) => setWDraft(e.target.value)}
            onBlur={() => { const n = Number(wDraft); if (Number.isFinite(n)) { applyWeight(Math.abs(n - 1) < 0.001 ? null : n); } }}
            onKeyDown={(e) => { if (e.key === 'Enter') { const n = Number(wDraft); if (Number.isFinite(n)) { applyWeight(Math.abs(n - 1) < 0.001 ? null : n); } setEditingW(false); } }}
            style={{ width: 52, padding: '1px 4px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', border: 'var(--k-border-w) solid var(--k-divider)', background: 'var(--k-sunken)', color: 'var(--k-on)' }} />
          <button type="button" onClick={() => setEditingW(false)} style={{ padding: '1px 6px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', cursor: 'pointer', border: 0, background: 'var(--k-accent)', color: 'var(--k-on-accent)' }}>完成</button>
        </span>
      ) : null}
    </span>
  );
}

/** 只读中英双语 Tag 预览列表 */
export function TagChipList({ tags, catalog, max = 14 }: {
  tags: string[]; catalog?: TagCatalogBridge | null | undefined; max?: number;
}): React.JSX.Element | null {
  if (!tags.length) { return null; }
  const shown = tags.slice(0, max);
  const more = tags.length - shown.length;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
      {shown.map((t) => <TagChip key={t} tag={t} catalog={catalog} />)}
      {more > 0 ? <Badge>+{more}</Badge> : null}
    </div>
  );
}

/** Danbooru 标签超市弹窗（内置分类货架 + 远程 3 万+ 词库下载与更新） */
export function TagSupermarketDialog({ open, onClose, catalog, defaultCategory, selected, onToggle, notify }: {
  open: boolean;
  onClose: () => void;
  catalog: TagCatalogBridge | null | undefined;
  defaultCategory?: string;
  selected: string[];
  onToggle: (tag: string, add: boolean) => void;
  notify: (msg: string) => void;
}): React.JSX.Element | null {
  const [cat, setCat] = React.useState(defaultCategory || 'all');
  const [query, setQuery] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState('');
  const [revision, bump] = React.useReducer((x: number) => x + 1, 0);

  React.useEffect(() => {
    if (open) { setCat(defaultCategory || 'all'); setQuery(''); setStatusMsg(''); }
  }, [open, defaultCategory]);

  /* 输入框保持即时响应；大词库检索在后台以较低优先级跟进，避免每个按键都阻塞输入。 */
  const deferredQuery = React.useDeferredValue(query);
  const results = React.useMemo(() => open && catalog ? catalog.searchTags(deferredQuery, { category: cat, limit: 80 }) : [], [open, catalog, deferredQuery, cat, revision]);
  if (!open || !catalog) { return null; }
  const cats = catalog.categories();
  const st = catalog.status();
  const genMeta = st.dicts.general;
  const selSet = new Set(selected.map(normKey));
  const Refresh = ICONS['refresh'];
  const Download = ICONS['download'];

  const handleSync = (force: boolean): void => {
    setBusy(true); setStatusMsg(force ? '正在重新下载通用词库…' : '正在检查通用词库更新…');
    void catalog.syncRemoteDict('general', { force }).then((r) => {
      setStatusMsg(r.message); notify(r.message); bump();
    }).finally(() => setBusy(false));
  };

  return (
    <Dialog clean open onOpenChange={(o) => { if (!o) { onClose(); } }} title="Danbooru 标签超市" size="lg"
      footer={<>
        <span style={{ marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
          内置 {st.builtinCount} 词{genMeta.count ? (' · 远程 ' + genMeta.count.toLocaleString() + ' 词') : ' · 远程未下载'}
        </span>
        <Button size="sm" variant="primary" onClick={onClose}>完成</Button>
      </>}>
      <div style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 180px', minWidth: 0 }}>
            <TextField size="sm" aria-label="搜索标签" placeholder="搜中文 / 英文 / 别名（如 黑丝、双马尾、silver hair）" value={query} onChange={(e) => setQuery(e.target.value)} />
          </span>
          <Button size="sm" busy={busy} disabled={busy} onClick={() => handleSync(false)}>
            {genMeta.count
              ? <>{Refresh && !busy ? <Refresh width={13} height={13} aria-hidden="true" /> : null} 检查更新</>
              : <>{Download && !busy ? <Download width={13} height={13} aria-hidden="true" /> : null} 下载完整词库</>}
          </Button>
          <DictFilePick label="导入词库" onText={(txt) => {
            void catalog.loadCustomDict('general', txt).then((r) => { setStatusMsg(r.message); notify(r.message); bump(); });
          }} />
        </div>
        {statusMsg ? <p style={{ margin: 0, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>{statusMsg}</p> : null}

        <div style={{ display: 'flex', gap: 4, overflowX: 'auto', paddingBottom: 2 }}>
          <Button size="sm" variant={cat === 'all' ? 'primary' : 'default'} onClick={() => setCat('all')}>全部</Button>
          {cats.map((c) => (
            <Button key={c.id} size="sm" variant={cat === c.id ? 'primary' : 'default'} onClick={() => setCat(c.id)}>{c.label}</Button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: '44dvh', overflowY: 'auto', padding: 2 }}>
          {results.length ? results.map((it) => {
            const on = selSet.has(normKey(it.tag));
            return (
              <button key={it.tag + ':' + it.category} type="button"
                title={it.notes || (it.count ? ('Danbooru 热度：' + it.count.toLocaleString()) : '')}
                onClick={() => onToggle(it.tag, !on)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 999, cursor: 'pointer',
                  fontSize: 'var(--k-fs-xs)', lineHeight: 1.3,
                  border: on ? '1.5px solid var(--k-accent)' : 'var(--k-border-w) solid var(--k-divider)',
                  background: on ? 'var(--k-accent-soft, rgba(120,130,255,0.16))' : 'var(--k-surface-2)',
                  color: 'var(--k-on)'
                }}>
                {it.zh ? <span style={{ fontWeight: 600 }}>{it.zh}</span> : null}
                <span style={{ color: it.zh ? 'var(--k-on-muted)' : 'var(--k-on)' }}>{it.tag}</span>
              </button>
            );
          }) : <p style={{ margin: '12px 0', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>没有匹配标签{!genMeta.count ? '，可点击上方「下载完整词库」解锁 3 万+ 中英标签' : ''}</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** 同人角色远程搜索弹窗（内置热门 + 远程 3.5 万 Danbooru 同人角色与作品库） */
export function FandomCharPickerDialog({ open, onClose, catalog, onPick, notify }: {
  open: boolean;
  onClose: () => void;
  catalog: TagCatalogBridge | null | undefined;
  onPick: (ch: FandomCharResult) => void;
  notify: (msg: string) => void;
}): React.JSX.Element | null {
  const [query, setQuery] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState('');
  const [revision, bump] = React.useReducer((x: number) => x + 1, 0);

  React.useEffect(() => { if (open) { setQuery(''); setStatusMsg(''); } }, [open]);
  const deferredQuery = React.useDeferredValue(query);
  const hits = React.useMemo(() => open && catalog ? catalog.searchFandomCharacters(deferredQuery, { limit: 48 }) : [], [open, catalog, deferredQuery, revision]);
  if (!open || !catalog) { return null; }

  const st = catalog.status();
  const charMeta = st.dicts.character;
  const copyMeta = st.dicts.copyright;
  const Download = ICONS['download'];
  const Refresh = ICONS['refresh'];

  const syncBoth = async (): Promise<void> => {
    setBusy(true); setStatusMsg('正在同步同人角色库与作品库…');
    try {
      const [rc, rp] = await Promise.all([
        catalog.syncRemoteDict('character', { force: false }),
        catalog.syncRemoteDict('copyright', { force: false })
      ]);
      const msg = '角色库：' + rc.message + '；作品库：' + rp.message;
      setStatusMsg(msg); notify(msg); bump();
    } finally { setBusy(false); }
  };

  return (
    <Dialog clean open onOpenChange={(o) => { if (!o) { onClose(); } }} title="同人角色库检索" size="lg"
      footer={<>
        <span style={{ marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
          内置 {st.builtinFandomCount} 位 · 远程角色 {charMeta.count ? charMeta.count.toLocaleString() : '未下载'} · 作品 {copyMeta.count ? copyMeta.count.toLocaleString() : '未下载'}
        </span>
        <Button size="sm" variant="ghost" onClick={onClose}>关闭</Button>
      </>}>
      <div style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 200px', minWidth: 0 }}>
            <TextField size="sm" aria-label="搜索同人角色" placeholder="搜角色中文名 / 外号 / 作品 / 英文 Tag（如 芙宁娜、miku、东方）" value={query} onChange={(e) => setQuery(e.target.value)} />
          </span>
          <Button size="sm" busy={busy} disabled={busy} onClick={() => void syncBoth()}>
            {charMeta.count
              ? <>{Refresh && !busy ? <Refresh width={13} height={13} aria-hidden="true" /> : null} 检查更新</>
              : <>{Download && !busy ? <Download width={13} height={13} aria-hidden="true" /> : null} 下载 3.5万角色库</>}
          </Button>
        </div>
        {statusMsg ? <p style={{ margin: 0, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>{statusMsg}</p> : null}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 6, maxHeight: '48dvh', overflowY: 'auto', padding: 2 }}>
          {hits.length ? hits.map((ch) => (
            <button key={ch.tag} type="button" onClick={() => { onPick(ch); onClose(); }} style={{
              textAlign: 'left', display: 'grid', gap: 2, padding: '7px 9px', borderRadius: 'var(--k-r-sm)', cursor: 'pointer',
              border: 'var(--k-border-w) solid var(--k-divider)', background: 'var(--k-surface-2)', color: 'var(--k-on)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{ch.zh || ch.tag}</strong>
                {ch.copyrightZh || ch.copyright ? <Badge>{ch.copyrightZh || ch.copyright}</Badge> : null}
              </div>
              <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>{ch.tag}{ch.copyright ? (' · ' + ch.copyright) : ''}</span>
              {ch.notes ? <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ch.notes}</span> : null}
            </button>
          )) : <p style={{ margin: '12px 0', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>未找到匹配角色{!charMeta.count ? '，请点击上方「下载 3.5万角色库」获取完整列表' : ''}</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** 中英双语 Tag 胶囊输入组件（联想补全 + 粘贴拆词 + 打开标签超市） */
export function TagCapsuleInput({ value, onChange, catalog, category, placeholder, notify }: {
  value: string[];
  onChange: (next: string[]) => void;
  catalog?: TagCatalogBridge | null | undefined;
  category?: string;
  placeholder?: string;
  notify: (msg: string) => void;
}): React.JSX.Element {
  const [draft, setDraft] = React.useState('');
  const [focused, setFocused] = React.useState(false);
  const [shopOpen, setShopOpen] = React.useState(false);
  const Plus = ICONS['plus'];

  const addMany = (raw: string): void => {
    const incoming = splitTags(raw);
    if (!incoming.length) { return; }
    const seenIdx = new Map<string, number>();
    const next = value.slice();
    next.forEach((item, idx) => { const k = normKey(item); if (k) { seenIdx.set(k, idx); } });
    let changed = false;
    for (const t of incoming) {
      const k = normKey(t);
      if (!k) { continue; }
      const existingAt = seenIdx.get(k);
      if (existingAt !== undefined) {
        if (next[existingAt] !== t) { next[existingAt] = t; changed = true; }
      } else {
        seenIdx.set(k, next.length);
        next.push(t);
        changed = true;
      }
    }
    if (changed) { onChange(next); }
  };

  const replaceAt = (idx: number, nextTag: string): void => {
    if (idx < 0 || idx >= value.length || value[idx] === nextTag) { return; }
    const next = value.slice();
    next[idx] = nextTag;
    onChange(next);
  };

  const removeOne = (tag: string): void => {
    const k = normKey(tag);
    onChange(value.filter((t) => normKey(t) !== k));
  };

  const toggleTag = (tag: string, add: boolean): void => {
    if (add) { addMany(tag); } else { removeOne(tag); }
  };

  const deferredDraft = React.useDeferredValue(draft);
  const suggestions = React.useMemo(() => {
    const q = deferredDraft.trim();
    if (!catalog || !focused || !q) { return []; }
    return catalog.searchTags(q, { ...(category ? { category } : {}), limit: 8 });
  }, [catalog, focused, deferredDraft, category]);

  return (
    <div style={{ display: 'grid', gap: 4, position: 'relative' }}>
      {value.length ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {value.map((t, idx) => (
            <TagChip key={normKey(t) + ':' + idx} tag={t} catalog={catalog}
              onRemove={() => removeOne(t)}
              onWeightChange={(nextTag) => replaceAt(idx, nextTag)} />
          ))}
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <TextField size="sm" value={draft}
            placeholder={placeholder || '支持 1.4::tag:: 权重，点胶囊可调权'}
            onFocus={() => setFocused(true)}
            onBlur={() => { window.setTimeout(() => setFocused(false), 160); if (draft.trim()) { addMany(draft); setDraft(''); } }}
            onChange={(e) => {
              const v = e.target.value;
              if (/[,，\n]/.test(v)) {
                const parts = v.split(/[,，\n]/);
                const tail = parts.pop() || '';
                addMany(parts.join(','));
                setDraft(tail);
              } else {
                setDraft(v);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (draft.trim()) { addMany(draft); setDraft(''); }
              } else if (e.key === 'Backspace' && !draft && value.length) {
                removeOne(value[value.length - 1]!);
              }
            }} />
        </span>
        {catalog ? (
          <IconButton size="sm" label="从标签超市选择" onClick={() => setShopOpen(true)}>
            {Plus ? <Plus width={14} height={14} /> : '+'}
          </IconButton>
        ) : null}
      </div>
      {suggestions.length ? (
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: 4, padding: 6, borderRadius: 'var(--k-r-sm)',
          background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)'
        }}>
          {suggestions.map((sg) => (
            <button key={sg.tag} type="button" onMouseDown={(e) => { e.preventDefault(); addMany(sg.tag); setDraft(''); }} style={{
              display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 999,
              fontSize: 'var(--k-fs-xs)', cursor: 'pointer', border: 'var(--k-border-w) solid var(--k-divider)',
              background: 'var(--k-surface-2)', color: 'var(--k-on)'
            }}>
              {sg.zh ? <span style={{ fontWeight: 600 }}>{sg.zh}</span> : null}
              <span style={{ color: sg.zh ? 'var(--k-on-muted)' : 'var(--k-on)' }}>{sg.tag}</span>
            </button>
          ))}
        </div>
      ) : null}
      {catalog ? (
        <TagSupermarketDialog open={shopOpen} onClose={() => setShopOpen(false)} catalog={catalog}
          {...(category ? { defaultCategory: category } : {})} selected={value} onToggle={toggleTag} notify={notify} />
      ) : null}
    </div>
  );
}

/** 作品 / 系列 Tag 联想输入（支持搜中文作品名或英文缩写点选标准 Danbooru 作品 Tag） */
export function CopyrightTagInput({ value, onChange, catalog, placeholder }: {
  value: string;
  onChange: (next: string) => void;
  catalog?: TagCatalogBridge | null | undefined;
  placeholder?: string;
}): React.JSX.Element {
  const [focused, setFocused] = React.useState(false);
  const deferredVal = React.useDeferredValue(value);
  const suggestions = React.useMemo(() => {
    const q = deferredVal.trim();
    if (!catalog || !focused || !q) { return []; }
    const list = catalog.searchCopyrights(q, { limit: 8 });
    if (list.length === 1 && list[0]!.tag.toLowerCase() === q.toLowerCase()) { return []; }
    return list;
  }, [catalog, focused, deferredVal]);

  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <TextField size="sm" value={value}
        placeholder={placeholder || '如 genshin impact、sword art online'}
        onFocus={() => setFocused(true)}
        onBlur={() => { window.setTimeout(() => setFocused(false), 160); }}
        onChange={(e) => onChange(e.target.value)} />
      {suggestions.length ? (
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: 4, padding: 6, borderRadius: 'var(--k-r-sm)',
          background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)'
        }}>
          {suggestions.map((sg) => (
            <button key={sg.tag} type="button" onMouseDown={(e) => { e.preventDefault(); onChange(sg.tag); setFocused(false); }} style={{
              display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 999,
              fontSize: 'var(--k-fs-xs)', cursor: 'pointer', border: 'var(--k-border-w) solid var(--k-divider)',
              background: 'var(--k-surface-2)', color: 'var(--k-on)'
            }}>
              {sg.zh ? <span style={{ fontWeight: 600 }}>{sg.zh}</span> : null}
              <span style={{ color: sg.zh ? 'var(--k-on-muted)' : 'var(--k-on)' }}>{sg.tag}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
