/**
 * 中英双语 Tag 胶囊输入 + Danbooru 标签超市 + 远程同人角色检索器。
 * - 任意胶囊命中中文时同时展示「中文 + 英文原文」，未命中仅展示英文。
 * - 内置精选分类货架开箱即用；远程词库（general / character / copyright）按需拉取并缓存于 IndexedDB，支持检查更新与本地导入。
 */
import * as React from 'react';
import { Badge, Button, Dialog, IconButton, TextField, ICONS } from '../ds';
import type { FandomCharResult, TagCatalogBridge } from './toolbox-types';

function normKey(t: string): string {
  return String(t || '').trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
}

function splitTags(raw: string): string[] {
  return raw.split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean);
}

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

/** 单个中英双语 Tag 胶囊 */
export function TagChip({ tag, catalog, onRemove }: {
  tag: string; catalog?: TagCatalogBridge | null | undefined; onRemove?: () => void;
}): React.JSX.Element {
  const zhInfo = React.useMemo(() => catalog?.lookupZh(tag) || null, [catalog, tag]);
  const Close = ICONS['x'];
  return (
    <span title={zhInfo?.notes || (zhInfo ? zhInfo.zh + ' / ' + tag : tag)} style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%',
      padding: '2px 6px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', lineHeight: 1.35,
      background: 'var(--k-surface-2)', border: 'var(--k-border-w) solid var(--k-divider)', color: 'var(--k-on)'
    }}>
      {zhInfo?.zh ? <span style={{ fontWeight: 600, color: 'var(--k-on)' }}>{zhInfo.zh}</span> : null}
      <span style={{ color: zhInfo?.zh ? 'var(--k-on-muted)' : 'var(--k-on)', wordBreak: 'break-word' }}>{tag}</span>
      {onRemove ? (
        <button type="button" aria-label={'移除 ' + tag} onClick={onRemove} style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, marginLeft: 1,
          width: 14, height: 14, border: 0, background: 'transparent', color: 'var(--k-on-muted)', cursor: 'pointer', flexShrink: 0
        }}>
          {Close ? <Close width={11} height={11} /> : '×'}
        </button>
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
  const [, bump] = React.useReducer((x: number) => x + 1, 0);

  React.useEffect(() => {
    if (open) { setCat(defaultCategory || 'all'); setQuery(''); setStatusMsg(''); }
  }, [open, defaultCategory]);

  if (!open || !catalog) { return null; }
  const cats = catalog.categories();
  const st = catalog.status();
  const genMeta = st.dicts.general;
  const selSet = new Set(selected.map(normKey));
  const results = catalog.searchTags(query, { category: cat, limit: 80 });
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
  const [, bump] = React.useReducer((x: number) => x + 1, 0);

  React.useEffect(() => { if (open) { setQuery(''); setStatusMsg(''); } }, [open]);
  if (!open || !catalog) { return null; }

  const st = catalog.status();
  const charMeta = st.dicts.character;
  const copyMeta = st.dicts.copyright;
  const hits = catalog.searchFandomCharacters(query, { limit: 48 });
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{ch.zh || ch.tag}</strong>
                {ch.copyrightZh || ch.copyright ? <Badge>{ch.copyrightZh || ch.copyright}</Badge> : null}
              </div>
              <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>{ch.tag}</span>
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
    const seen = new Set(value.map(normKey));
    const next = value.slice();
    for (const t of incoming) {
      const k = normKey(t);
      if (k && !seen.has(k)) { seen.add(k); next.push(t); }
    }
    if (next.length !== value.length) { onChange(next); }
  };

  const removeOne = (tag: string): void => {
    const k = normKey(tag);
    onChange(value.filter((t) => normKey(t) !== k));
  };

  const toggleTag = (tag: string, add: boolean): void => {
    if (add) { addMany(tag); } else { removeOne(tag); }
  };

  const suggestions = React.useMemo(() => {
    if (!catalog || !focused || !draft.trim()) { return []; }
    return catalog.searchTags(draft.trim(), { ...(category ? { category } : {}), limit: 8 });
  }, [catalog, focused, draft, category]);

  return (
    <div style={{ display: 'grid', gap: 4, position: 'relative' }}>
      {value.length ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {value.map((t) => <TagChip key={t} tag={t} catalog={catalog} onRemove={() => removeOne(t)} />)}
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <TextField size="sm" value={draft}
            placeholder={placeholder || '输入中/英文 tag，回车或逗号添加'}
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
