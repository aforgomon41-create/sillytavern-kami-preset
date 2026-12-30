/**
 * 角色库与衣柜共用的「自然语言描述段（prose）」编辑与预览组件。
 * - 每段独立存放，允许内部英文逗号与从句，绝不按逗号拆碎。
 * - 支持每段整体调权（w::text::）、适用身体区域（zone）、单段启用开关、上下排序与实时预览。
 */
import * as React from 'react';
import { Badge, Button, IconButton, Select, Switch, TextArea, TextField, ICONS } from '../ds';
import type { VisualProseSegment, VisualProseZone } from './toolbox-types';

const ZONE_OPTIONS: Array<{ value: VisualProseZone; label: string }> = [
  { value: 'all', label: '通用' },
  { value: 'head', label: '头部/面部' },
  { value: 'neck', label: '颈肩/领口' },
  { value: 'upper', label: '胸腰/上身' },
  { value: 'lower', label: '下身/胯腿' },
  { value: 'back', label: '背面' }
];
const ZONE_LABEL: Record<VisualProseZone, string> = {
  all: '通用',
  head: '头部',
  neck: '颈肩',
  upper: '胸腰',
  lower: '下身',
  back: '背面'
};
const PROSE_WEIGHT_PRESETS = [-1.5, -1, 0.7, 0.8, 1, 1.1, 1.2, 1.3, 1.5, 1.8];

function extractOuterWeight(rawText: string): { text: string; weight: number | undefined } {
  const s = String(rawText || '').replace(/\r?\n+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const m = /^([-+]?\d+(?:\.\d+)?)::([\s\S]*?)\s*::\s*$/.exec(s);
  if (m) {
    const w = Number(m[1]);
    return {
      text: String(m[2] || '').replace(/::/g, ' ').replace(/\s{2,}/g, ' ').trim(),
      weight: Number.isFinite(w) ? Math.max(-5, Math.min(5, Number(w.toFixed(2)))) : undefined
    };
  }
  return { text: s, weight: undefined };
}

function normZone(z: unknown): VisualProseZone {
  const s = String(z || '').trim().toLowerCase();
  if (s === 'head' || s === 'neck' || s === 'upper' || s === 'lower' || s === 'back') { return s; }
  return 'all';
}

export function normProseList(raw: unknown): VisualProseSegment[] {
  const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  const out: VisualProseSegment[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (typeof item === 'string') {
      const ex = extractOuterWeight(item);
      const clean = ex.text.replace(/"/g, '').trim();
      if (!clean) { continue; }
      const w = ex.weight !== undefined && Math.abs(ex.weight - 1) >= 0.001 ? ex.weight : 1;
      out.push({ id: 'prose-' + (i + 1), label: '', text: clean, weight: w, zone: 'all', enabled: true });
      continue;
    }
    if (!item || typeof item !== 'object') { continue; }
    const rec = item as Record<string, unknown>;
    const rawText = String(rec['text'] ?? rec['content'] ?? rec['prompt'] ?? '');
    const ex = extractOuterWeight(rawText);
    const clean = ex.text.replace(/"/g, '').trim();
    if (!clean) { continue; }
    const explicitW = rec['weight'] !== undefined && rec['weight'] !== null && rec['weight'] !== ''
      ? Number(rec['weight'])
      : NaN;
    const rawW = Number.isFinite(explicitW) ? explicitW : (ex.weight !== undefined ? ex.weight : 1);
    const w = Math.abs(rawW - 1) < 0.001 ? 1 : Math.max(-5, Math.min(5, Number(rawW.toFixed(2))));
    const id = typeof rec['id'] === 'string' && rec['id'].trim() ? rec['id'].trim() : ('prose-' + (i + 1));
    const label = typeof rec['label'] === 'string' ? rec['label'].replace(/\r?\n+/g, ' ').trim() : '';
    out.push({ id, label, text: clean, weight: w, zone: normZone(rec['zone']), enabled: rec['enabled'] !== false });
  }
  return out;
}

export function formatProsePreview(seg: VisualProseSegment): string {
  const clean = String(seg.text || '').replace(/\r?\n+/g, ' ').replace(/"/g, '').replace(/::/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[,，\s]+|[,，\s]+$/g, '').trim();
  if (!clean || seg.enabled === false) { return ''; }
  const w = typeof seg.weight === 'number' && Number.isFinite(seg.weight) ? seg.weight : 1;
  if (Math.abs(w - 1) < 0.001) { return clean; }
  const nw = Number(Math.max(-5, Math.min(5, w)).toFixed(2));
  return nw + '::' + clean + (/\d$/.test(clean) ? ' ::' : '::');
}

function makeProseId(): string {
  return 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
}

export function ProseSegmentEditor({ value, onChange, title = '自然语言描述段', hint }: {
  value: VisualProseSegment[];
  onChange: (next: VisualProseSegment[]) => void;
  title?: string;
  hint?: string;
}): React.JSX.Element {
  const [openWeightIdx, setOpenWeightIdx] = React.useState<number | null>(null);
  const [wDraft, setWDraft] = React.useState('1');
  const Trash = ICONS['trash'];
  const Plus = ICONS['plus'];

  const updateAt = (idx: number, patch: Partial<VisualProseSegment>): void => {
    onChange(value.map((seg, i) => (i === idx ? { ...seg, ...patch } : seg)));
  };
  const move = (idx: number, dir: -1 | 1): void => {
    const target = idx + dir;
    if (target < 0 || target >= value.length) { return; }
    const next = value.slice();
    const cur = next[idx]!;
    next[idx] = next[target]!;
    next[target] = cur;
    onChange(next);
    setOpenWeightIdx(target);
  };
  const removeAt = (idx: number): void => {
    onChange(value.filter((_, i) => i !== idx));
    setOpenWeightIdx(null);
  };
  const addOne = (): void => {
    onChange([...value, { id: makeProseId(), label: '', text: '', weight: 1, zone: 'all', enabled: true }]);
  };

  return (
    <div style={{ display: 'grid', gap: 6, padding: '8px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <strong style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on)' }}>{title}（{value.length}）</strong>
        <Button size="sm" variant="default" onClick={addOne}>
          {Plus ? <Plus width={13} height={13} aria-hidden="true" /> : '+'} 添加段落
        </Button>
      </div>
      <p style={{ margin: 0, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', lineHeight: 1.5 }}>
        {hint || '用于表达复杂结构、复合装饰或部位连接关系。段内英文逗号不会拆词，每段可整体调权（勿写英文双引号 ""）。'}
      </p>

      {value.map((seg, idx) => {
        const w = typeof seg.weight === 'number' && Number.isFinite(seg.weight) ? seg.weight : 1;
        const hasWeight = Math.abs(w - 1) >= 0.001;
        const wLabel = hasWeight ? (w < 0 ? String(Number(w.toFixed(2))) : ('×' + Number(w.toFixed(2)))) : '原句';
        const wColor = !hasWeight ? 'var(--k-on-muted)' : (w < 0 ? 'var(--k-danger)' : w > 1 ? 'var(--k-accent)' : 'var(--k-on-muted)');
        const isEditingW = openWeightIdx === idx;
        const hasQuotes = seg.text.includes('"');
        const preview = formatProsePreview(seg);
        return (
          <div key={seg.id || idx} style={{
            display: 'grid', gap: 6, padding: 8, borderRadius: 'var(--k-r-sm)',
            background: 'var(--k-surface-2)',
            border: 'var(--k-border-w) solid ' + (hasWeight && w < 0 ? 'var(--k-danger)' : hasWeight && w > 1 ? 'var(--k-accent)' : 'var(--k-divider)'),
            opacity: seg.enabled === false ? 0.65 : 1
          }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <Switch size="sm" aria-label={'启用段落 ' + (idx + 1)} checked={seg.enabled !== false}
                onCheckedChange={(on) => updateAt(idx, { enabled: on })} />
              <span style={{ flex: '1 1 120px', minWidth: 96 }}>
                <TextField size="sm" aria-label={'段落 ' + (idx + 1) + ' 中文备注'} value={seg.label || ''}
                  placeholder="中文备注（可选，如背后机械翼）"
                  onChange={(e) => updateAt(idx, { label: e.target.value })} />
              </span>
              <span style={{ width: 98, flexShrink: 0 }}>
                <Select size="sm" aria-label={'段落 ' + (idx + 1) + ' 适用区域'} options={ZONE_OPTIONS} value={normZone(seg.zone)}
                  onValueChange={(v) => updateAt(idx, { zone: normZone(v) })} />
              </span>
              <button type="button" aria-label={'调整段落 ' + (idx + 1) + ' 整段权重'}
                onClick={() => { setWDraft(String(Number(w.toFixed(2)))); setOpenWeightIdx(isEditingW ? null : idx); }}
                style={{
                  padding: '3px 8px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', fontWeight: hasWeight ? 700 : 500,
                  cursor: 'pointer', fontVariantNumeric: 'tabular-nums', flexShrink: 0,
                  background: 'var(--k-surface-1)',
                  border: 'var(--k-border-w) solid ' + (hasWeight && w < 0 ? 'var(--k-danger)' : hasWeight && w > 1 ? 'var(--k-accent)' : 'var(--k-divider)'),
                  color: wColor
                }}>
                权重：{wLabel}
              </button>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 'auto' }}>
                <Button size="sm" variant="ghost" disabled={idx === 0} aria-label="上移" onClick={() => move(idx, -1)}>↑</Button>
                <Button size="sm" variant="ghost" disabled={idx === value.length - 1} aria-label="下移" onClick={() => move(idx, 1)}>↓</Button>
                <IconButton size="sm" variant="ghost" label="删除段落" onClick={() => removeAt(idx)}>
                  {Trash ? <Trash width={13} height={13} /> : '删'}
                </IconButton>
              </div>
            </div>

            {isEditingW ? (
              <div style={{
                display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4,
                padding: '5px 6px', borderRadius: 'var(--k-r-sm)',
                background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)'
              }}>
                {PROSE_WEIGHT_PRESETS.map((pv) => {
                  const on = pv === 1 ? !hasWeight : Math.abs(w - pv) < 0.005;
                  return (
                    <button key={pv} type="button" onClick={() => { updateAt(idx, { weight: pv }); setWDraft(String(pv)); }} style={{
                      padding: '2px 6px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                      border: 'var(--k-border-w) solid ' + (on ? 'var(--k-accent)' : 'var(--k-divider)'),
                      background: on ? 'var(--k-selected)' : 'var(--k-surface-2)',
                      color: on ? 'var(--k-on-selected)' : 'var(--k-on)', fontVariantNumeric: 'tabular-nums'
                    }}>{pv === 1 ? '原句' : pv}</button>
                  );
                })}
                <button type="button" aria-label="权重减0.1" onClick={() => {
                  const next = Math.max(-5, Math.min(5, Number((w - 0.1).toFixed(2))));
                  const cleanW = Math.abs(next - 1) < 0.001 ? 1 : next;
                  updateAt(idx, { weight: cleanW }); setWDraft(String(cleanW));
                }} style={{ padding: '2px 6px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', cursor: 'pointer', border: 'var(--k-border-w) solid var(--k-divider)', background: 'var(--k-surface-2)', color: 'var(--k-on)' }}>-0.1</button>
                <button type="button" aria-label="权重加0.1" onClick={() => {
                  const next = Math.max(-5, Math.min(5, Number((w + 0.1).toFixed(2))));
                  const cleanW = Math.abs(next - 1) < 0.001 ? 1 : next;
                  updateAt(idx, { weight: cleanW }); setWDraft(String(cleanW));
                }} style={{ padding: '2px 6px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', cursor: 'pointer', border: 'var(--k-border-w) solid var(--k-divider)', background: 'var(--k-surface-2)', color: 'var(--k-on)' }}>+0.1</button>
                <input type="number" step="0.1" min="-5" max="5" value={wDraft} aria-label="自定义整段权重"
                  onChange={(e) => setWDraft(e.target.value)}
                  onBlur={() => {
                    const n = Number(wDraft);
                    if (Number.isFinite(n)) {
                      const next = Math.max(-5, Math.min(5, Number(n.toFixed(2))));
                      updateAt(idx, { weight: Math.abs(next - 1) < 0.001 ? 1 : next });
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const n = Number(wDraft);
                      if (Number.isFinite(n)) {
                        const next = Math.max(-5, Math.min(5, Number(n.toFixed(2))));
                        updateAt(idx, { weight: Math.abs(next - 1) < 0.001 ? 1 : next });
                      }
                      setOpenWeightIdx(null);
                    }
                  }}
                  style={{ width: 56, padding: '2px 4px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', border: 'var(--k-border-w) solid var(--k-divider)', background: 'var(--k-sunken)', color: 'var(--k-on)' }} />
                <button type="button" onClick={() => setOpenWeightIdx(null)} style={{ padding: '2px 8px', borderRadius: 4, fontSize: 'var(--k-fs-xs)', cursor: 'pointer', border: 0, background: 'var(--k-accent)', color: 'var(--k-on-accent)' }}>完成</button>
              </div>
            ) : null}

            <TextArea rows={2} aria-label={'段落 ' + (idx + 1) + ' 英文内容'} value={seg.text}
              placeholder="英文自然语言描述，如 an asymmetrical crimson cloak fastened at the right shoulder with a brass chain and gold embroidery"
              onChange={(e) => updateAt(idx, { text: e.target.value })}
              onBlur={() => {
                const ex = extractOuterWeight(seg.text);
                if (ex.weight !== undefined) {
                  updateAt(idx, { text: ex.text, weight: Math.abs(ex.weight - 1) < 0.001 ? 1 : ex.weight });
                } else if (ex.text !== seg.text) {
                  updateAt(idx, { text: ex.text });
                }
              }} />

            {hasQuotes ? (
              <p style={{ margin: 0, fontSize: 'var(--k-fs-xs)', color: 'var(--k-warning)' }}>
                检测到英文双引号 &quot;，NAI V5 可能会把引号内文字画到图中；保存时会自动移除。
              </p>
            ) : null}
            {preview ? (
              <p style={{ margin: 0, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', overflowWrap: 'anywhere', lineHeight: 1.4 }}>
                输出：<code>{preview}</code>
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function ProsePreviewList({ segments }: { segments?: VisualProseSegment[] | undefined }): React.JSX.Element | null {
  const list = React.useMemo(() => normProseList(segments), [segments]);
  if (!list.length) { return null; }
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {list.map((seg, idx) => {
        const w = typeof seg.weight === 'number' && Number.isFinite(seg.weight) ? seg.weight : 1;
        const hasWeight = Math.abs(w - 1) >= 0.001;
        const z = normZone(seg.zone);
        return (
          <div key={seg.id || idx} style={{
            display: 'grid', gap: 2, padding: '5px 8px', borderRadius: 'var(--k-r-sm)',
            background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)',
            fontSize: 'var(--k-fs-xs)', lineHeight: 1.45, opacity: seg.enabled === false ? 0.6 : 1
          }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
              <Badge tone={hasWeight ? (w < 0 ? 'danger' : 'accent') : 'neutral'}>
                {hasWeight ? (w < 0 ? String(Number(w.toFixed(2))) : ('×' + Number(w.toFixed(2)))) : '自然语言'}
              </Badge>
              {z !== 'all' ? <Badge>{ZONE_LABEL[z]}</Badge> : null}
              {seg.label ? <strong style={{ color: 'var(--k-on)' }}>{seg.label}</strong> : null}
              {seg.enabled === false ? <Badge tone="neutral">已停用</Badge> : null}
            </div>
            <span style={{ color: 'var(--k-on-muted)', overflowWrap: 'anywhere' }}>{seg.text}</span>
          </div>
        );
      })}
    </div>
  );
}
