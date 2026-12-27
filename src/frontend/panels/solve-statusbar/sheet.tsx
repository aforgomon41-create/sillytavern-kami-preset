/** 主角角色卡（移植自 SOLVE src/ui/statusbar/sheet.tsx，剥离 ArtSlot）。 */
import * as React from 'react';
import { useKit } from './kit';
import { artOf, type Path } from './model';
import { Mixed, useModel } from './fields';
import { Pages, visible, type PageSpec } from './body';
import { CurrencyList } from './currency';
import { Art, Mono, part, solve } from './widgets';

export interface SheetItem {
  sheet: string;
  id: string;
  subtitle?: string;
  badges?: string[];
  tags?: string;
  vitals?: string | string[];
  status?: string;
  effects?: string;
  currency?: string;
  currencyType?: string;
  pages: PageSpec[];
}

const rel = (s: string): Path => s.split('.');

export function PlayerSheet({ item, page, onPage }: { item: SheetItem; page?: string; onPage?: (p: string) => void }) {
  const m = useModel();
  const K = useKit();
  const id = item.id === '$user' ? m.userId : item.id;
  const path = id ? [...rel(item.sheet), id] : undefined;
  if (!path || !m.value(path)) {
    return <K.Empty title="还没有玩家角色" description="角色定位为「用户角色」的角色会显示在这里。" />;
  }
  return (
    <div {...solve('sheet')}>
      <div {...part('layout')}>
        <Hero path={path} item={item} />
        <Pages base={path} pages={item.pages} label="角色页" {...(page !== undefined ? { page } : {})} {...(onPage ? { onPage } : {})} />
      </div>
    </div>
  );
}

function Hero({ path, item }: { path: Path; item: SheetItem }) {
  const m = useModel();
  const K = useKit();
  const v = (m.value(path) as Record<string, unknown> | undefined) ?? {};
  const at = (r?: string) => (r ? m.value([...path, ...rel(r)]) : undefined);
  const on = (r?: string) => !!r && visible(m, [...path, ...rel(r)]);
  const name = String(v['name'] ?? path[path.length - 1] ?? '');
  const vitalPath = (Array.isArray(item.vitals) ? item.vitals : item.vitals ? [item.vitals] : []).find(on);
  const vitals = vitalPath ? Object.entries((at(vitalPath) as Record<string, unknown>) ?? {}) : [];
  const effects = on(item.effects) ? Object.entries((at(item.effects) as Record<string, Record<string, unknown>>) ?? {}) : [];
  const money: Array<[string, unknown]> = !on(item.currency)
    ? []
    : !item.currencyType
      ? Object.entries((at(item.currency) as Record<string, unknown>) ?? {})
      : Object.entries((at(item.currency) as Record<string, Record<string, unknown>>) ?? {}).flatMap(([id, own]) => {
          const where = m.locate(id);
          const inst = (where ? m.value(where) : undefined) as Record<string, unknown> | undefined;
          if (!inst || inst['type'] !== item.currencyType) return [];
          const count = own?.['count'];
          if (typeof count === 'number' && count > 0) return [[String(inst['name'] ?? id), count] as [string, unknown]];
          if (own?.['note']) return [[String(inst['name'] ?? id), own['note']] as [string, unknown]];
          return [];
        });
  const art = artOf(v);
  return (
    <section {...solve('hero', { art: art ? '' : undefined })} data-k-level="surface-1">
      {art ? <Art src={art} alt={name} variant="hero" /> : null}
      <div {...part('top')}>
        {art ? null : (
          <div {...part('portrait')} aria-hidden="true">
            <span>
              <Mono name={name} src={v['thumb']} />
            </span>
          </div>
        )}
        <div {...part('ident')}>
          <h3 {...part('name')}>
            {name}
            {item.subtitle && at(item.subtitle) ? <small>「{String(at(item.subtitle))}」</small> : null}
          </h3>
          <div {...part('badges')}>
            {(item.badges ?? []).filter(on).map((b, i) => (
              <K.Badge key={b} tone={i === 0 ? 'accent' : 'neutral'}>
                {String(at(b))}
              </K.Badge>
            ))}
          </div>
          {on(item.tags) ? <div {...part('tags')}>{(at(item.tags) as string[]).join(' · ')}</div> : null}
        </div>
      </div>
      {vitals.length ? (
        <div {...part('vitals')}>
          <Mixed entries={vitals} />
        </div>
      ) : null}
      {on(item.status) ? (
        <div {...part('status')}>
          <span {...part('label')}>{m.label([...path, ...rel(item.status!)])}</span>
          <span>{String(at(item.status))}</span>
        </div>
      ) : null}
      {effects.length ? (
        <div {...part('effects')}>
          <span {...part('label')}>{m.label([...path, ...rel(item.effects!)])}</span>
          <ul>
            {effects.map(([k, e]) => (
              <li key={k}>
                <b>{k}</b>
                <span>
                  {String(e?.['desc'] ?? '')}
                  {e?.['until'] ? <small>（直到{String(e['until'])}）</small> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {money.length ? (
        <div {...part('money')}>
          <CurrencyList entries={money} label={item.currencyType ?? m.label([...path, ...rel(item.currency!)])} />
        </div>
      ) : null}
    </section>
  );
}
