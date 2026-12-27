/** Small value widgets (ported from SOLVE src/ui/statusbar/widgets.tsx). */
import * as React from 'react';
import { createPortal } from 'react-dom';
import { usePortal } from '../../ds';
import { useKit } from './kit';
import { isSafeHttpOrMediaUrl } from './helpers';

export const solve = (name: string, extra: Record<string, string | undefined> = {}) => ({
  'data-solve': name,
  ...Object.fromEntries(
    Object.entries(extra)
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([k, v]) => ['data-' + k, v]),
  ),
});
export const part = (name: string) => ({ 'data-solve-part': name });

export function CloseButton({
  label = '关闭',
  tone,
  size = 'md',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label?: string; tone?: 'light'; size?: 'sm' | 'md' }) {
  return (
    <button type="button" {...rest} {...solve('close', { tone, size })} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" focusable="false">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export function Meter({
  label,
  value,
  max,
  min = 0,
  unit,
}: {
  label: React.ReactNode;
  value: number;
  max: number;
  min?: number;
  unit?: string;
}) {
  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  const tone = ratio <= 0.25 ? 'danger' : ratio <= 0.5 ? 'warning' : 'ok';
  return (
    <div
      {...solve('meter', { tone })}
      role="meter"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={typeof label === 'string' ? label : undefined}
    >
      <div {...part('head')}>
        <span {...part('label')}>{label}</span>
        <span {...part('value')}>
          {fmt(value)}
          <small>
            /{fmt(max)}
            {unit ?? ''}
          </small>
        </span>
      </div>
      <div {...part('track')}>
        <div {...part('fill')} style={{ '--solve-ratio': ratio } as React.CSSProperties} />
      </div>
    </div>
  );
}

export function CenterMeter({ label, value, min, max }: { label?: React.ReactNode; value: number; min: number; max: number }) {
  const mid = (min + max) / 2;
  const half = (max - min) / 2 || 1;
  const ratio = clamp((value - mid) / half, -1, 1);
  return (
    <div
      {...solve('center-meter', { sign: value > mid ? 'positive' : value < mid ? 'negative' : 'zero' })}
      role="meter"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      {label ? <span {...part('label')}>{label}</span> : null}
      <div {...part('track')}>
        <span {...part('axis')} />
        <div {...part('fill')} style={{ '--solve-ratio': Math.abs(ratio), '--solve-dir': ratio < 0 ? -1 : 1 } as React.CSSProperties} />
      </div>
      <span {...part('value')}>
        {value > mid ? '+' : ''}
        {fmt(value)}
      </span>
    </div>
  );
}

export function Stat({
  label,
  value,
  computed,
}: {
  label: string;
  value: number | null | undefined;
  computed: Array<{ label: string; value: number; formula: string }>;
}) {
  const empty = value === null || value === undefined;
  const transcend = computed.find((c) => c.formula === 'wodTranscend');
  const modifier = computed.find((c) => c.formula === 'dndModifier');
  const step = !empty && transcend && value >= 1 ? ((value - 1) % 5) + 1 : 0;
  return (
    <div {...solve('stat', { empty: empty ? '' : undefined })}>
      <span {...part('label')}>{label}</span>
      <span {...part('value')}>{empty ? '—' : fmt(value)}</span>
      {modifier && !empty ? (
        <span {...part('modifier')}>
          {modifier.value >= 0 ? '+' : ''}
          {modifier.value}
        </span>
      ) : null}
      {transcend && !empty ? (
        <>
          {transcend.value > 0 ? (
            <span {...part('transcend')} title={`${transcend.label} ${transcend.value}：每满 5 点属性获得 1 点`}>
              <i aria-hidden="true">✦</i>
              {transcend.label} {transcend.value}
            </span>
          ) : null}
          <span {...part('steps')} aria-label={`距下一点${transcend.label}还差 ${6 - step} 点`} title={`距下一点${transcend.label}还差 ${6 - step} 点`}>
            {[1, 2, 3, 4, 5].map((i) => (
              <i key={i} data-on={i <= step ? '' : undefined} />
            ))}
          </span>
        </>
      ) : null}
      {computed
        .filter((c) => c !== transcend && c !== modifier)
        .map((c) => (
          <span key={c.label} {...part('computed')}>
            {c.label} {c.value}
          </span>
        ))}
    </div>
  );
}

export function Ladder({
  label,
  values,
  value,
  hint,
}: {
  label: string;
  values: string[];
  value: string | null | undefined;
  hint?: (v: string) => string | undefined;
}) {
  const index = value ? values.indexOf(value) : -1;
  const short = values.length > 6;
  return (
    <div {...solve('ladder', { empty: index < 0 ? '' : undefined, compact: short ? '' : undefined })}>
      <span {...part('label')}>{label}</span>
      {short ? (
        <span {...part('value')}>
          {index < 0 ? '—' : value}
          <span {...part('track')} style={{ '--solve-ratio': index < 0 ? 0 : (index + 1) / values.length } as React.CSSProperties}>
            <i />
          </span>
        </span>
      ) : (
        <span {...part('steps')}>
          {values.map((v, i) => (
            <i key={v} data-on={i <= index ? '' : undefined} data-current={i === index ? '' : undefined} title={hint?.(v) ?? v}>
              {i === index ? v : ''}
            </i>
          ))}
          {index < 0 ? <em>—</em> : null}
        </span>
      )}
    </div>
  );
}

export function Chips({ items, tone }: { items: React.ReactNode[]; tone?: 'neutral' | 'accent' }) {
  const K = useKit();
  return (
    <span {...solve('chips')}>
      {items.map((item, i) => (
        <K.Badge key={i} tone={tone ?? 'neutral'}>
          {item}
        </K.Badge>
      ))}
    </span>
  );
}

export const UnveiledContext = React.createContext(false);

export function Spoiler({ children, label = '剧透' }: { children: React.ReactNode; label?: string }) {
  const [shown, setShown] = React.useState(false);
  if (React.useContext(UnveiledContext)) return <>{children}</>;
  if (shown) {
    return (
      <span {...solve('spoiler', { state: 'shown' })}>
        <UnveiledContext.Provider value={true}>{children}</UnveiledContext.Provider>
      </span>
    );
  }
  return (
    <button type="button" {...solve('spoiler', { state: 'hidden' })} onClick={() => setShown(true)} aria-label={`${label}内容，点击查看`}>
      <i aria-hidden="true" />
      {label} · 点击查看
    </button>
  );
}

export function Timeline({ entries }: { entries: Array<{ round: number; text: string }> }) {
  return (
    <ol {...solve('timeline')}>
      {entries.map((e, i) => (
        <li key={i}>
          <span {...part('round')}>#{e.round}</span>
          <span {...part('text')}>{e.text}</span>
        </li>
      ))}
    </ol>
  );
}

export function Checklist({ items }: { items: Array<{ text: string; done?: boolean }> }) {
  return (
    <ul {...solve('checklist')}>
      {items.map((item, i) => (
        <li key={i} data-done={item.done ? '' : undefined}>
          <span {...part('mark')} aria-label={item.done ? '已完成' : '未完成'} />
          {item.text}
        </li>
      ))}
    </ul>
  );
}

export function Facts({ items }: { items: Array<{ label: React.ReactNode; value: React.ReactNode }> }) {
  return (
    <dl {...solve('facts')}>
      {items.map((item, i) => (
        <div key={i}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function parseCrop(src: string): { url: string; x: number; y: number; w: number; h: number } | undefined {
  const m = /#xywh=percent:([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/u.exec(src);
  if (!m) return undefined;
  const x = Number(m[1]);
  const y = Number(m[2]);
  const w = Number(m[3]);
  const h = Number(m[4]);
  return w > 0 && h > 0 ? { url: src.slice(0, m.index), x, y, w, h } : undefined;
}

export const uncropped = (src: string): string => parseCrop(src)?.url ?? src;

export function Mono({ name, src }: { name: string; src?: unknown }) {
  const [bad, setBad] = React.useState(false);
  React.useEffect(() => setBad(false), [src]);
  if (typeof src !== 'string' || !src || bad) return <>{[...name][0] ?? '?'}</>;
  const crop = parseCrop(src);
  const url = crop?.url ?? src;
  if (!isSafeHttpOrMediaUrl(url, 'image')) return <>{[...name][0] ?? '?'}</>;
  const img = (
    <img
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setBad(true)}
      style={
        crop
          ? {
              position: 'absolute',
              maxWidth: 'none',
              objectFit: 'fill',
              width: `${10000 / crop.w}%`,
              height: `${10000 / crop.h}%`,
              left: `${(-crop.x * 100) / crop.w}%`,
              top: `${(-crop.y * 100) / crop.h}%`,
            }
          : undefined
      }
    />
  );
  return crop ? <span {...solve('crop')}>{img}</span> : img;
}

export function Art({ src, alt, variant }: { src: string; alt: string; variant: 'hero' | 'side' | 'banner' | 'item' }) {
  const [state, setState] = React.useState<'loading' | 'ok' | 'bad'>('loading');
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => setState('loading'), [src]);
  const url = uncropped(src);
  if (state === 'bad' || !isSafeHttpOrMediaUrl(url, 'image')) return null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        {...solve('art', { variant, state })}
        onClick={() => setOpen(true)}
        aria-label={`查看${alt}的大图`}
        title="点击查看大图"
      >
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => setState('ok')}
          onError={() => setState('bad')}
        />
      </button>
      {open ? <Lightbox src={url} alt={alt} anchor={ref} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Lightbox({
  src,
  alt,
  anchor,
  onClose,
}: {
  src: string;
  alt: string;
  anchor: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const portal = usePortal();
  const root = anchor.current?.getRootNode();
  const host = portal ?? (root instanceof ShadowRoot ? root : document.body);
  React.useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  if (!isSafeHttpOrMediaUrl(src, 'image')) return null;
  return createPortal(
    <div
      {...solve('lightbox')}
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerDownCapture={(e) => e.nativeEvent.stopImmediatePropagation?.()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <img src={src} alt={alt} referrerPolicy="no-referrer" onClick={(e) => e.stopPropagation()} />
      <div {...part('bar')}>
        <span>{alt}</span>
        <CloseButton tone="light" onClick={onClose} />
      </div>
    </div>,
    host as unknown as Element,
  );
}

export function useWide<T extends HTMLElement = HTMLDivElement>(min = 620): [React.RefObject<T>, boolean] {
  const ref = React.useRef<T>(null);
  const [wide, setWide] = React.useState(true);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setWide(el.clientWidth >= min));
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return [ref, wide];
}
