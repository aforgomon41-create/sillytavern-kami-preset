/**
 * SOLVE 状态栏视图集合（移植自 SOLVE src/ui/statusbar/views.tsx）。
 * 按需求剥离：Launcher（悬浮概览条/圆点）、BGM 音乐库、ArtSlot/imagegen、gate/update/debug/builder。
 */
import * as React from 'react';
import { useKit } from './kit';
import { artOf, isEmpty, StatusModel, thumbOf, type Path } from './model';
import { ModelContext, NavigateContext, RefChip, Section, useModel } from './fields';
import { EntityBody, PageBody, Pages, resolveUser, visible, type PageSpec } from './body';
import { GraphView, type GraphEdge, type GraphGroup, type GraphNode, type Tone } from './graph';
import { PlayerSheet, type SheetItem } from './sheet';
import { Codex, type CodexCategory } from './codex';
import { Art, Mono, Spoiler, part, solve, useWide } from './widgets';
import { ActionBar, CreateForm, InteractLayer, PendingNarration, editFor, useInteract, type Interact } from './interact';

const rel = (s: string): Path => s.split('.');
export type Focus = { path: Path; at: number } | undefined;

interface BarItem { path: string; as?: string; limit?: number; label?: string }

function resolvePath(m: StatusModel, s: string): Path | undefined {
  const out = rel(s).map((k) => (k === '$user' ? m.userId ?? '' : k));
  return out.includes('') ? undefined : out;
}

export function barItems(m: StatusModel): BarItem[] {
  const raw = (((m.def.display as Record<string, unknown> | undefined)?.['bar']) ?? []) as Array<string | BarItem>;
  const locPath = resolvePath(m, 'meta.location');
  const locVal = locPath ? m.value(locPath) : undefined;
  const hasResolvedLoc = typeof locVal === 'string' && locVal.trim().length > 0 && !!m.locate(locVal);
  return raw
    .map((i) => (typeof i === 'string' ? { path: i } : i))
    .filter((i) => {
      if (i.path === 'meta.place' && hasResolvedLoc) return false;
      const p = resolvePath(m, i.path);
      return p && m.meta(p) && !m.dormant(p) && !isEmpty(m.value(p));
    });
}

export function Overview({ model: m, where = 'title' }: { model: StatusModel; where?: 'bar' | 'title' }) {
  const round = m.def.round ? m.value(rel(m.def.round)) : undefined;
  const roundTag = typeof round === 'number' ? <span key="$round" {...part('round')}>第 {round} 轮</span> : null;
  const items = barItems(m);
  return (
    <span {...solve('overview', { where })}>
      {items.map((item) => {
        const p = resolvePath(m, item.path);
        return p ? <BarPiece key={item.path} item={item} path={p} where={where} /> : null;
      })}
      {roundTag}
    </span>
  );
}

function BarPiece({ item, path, where }: { item: BarItem; path: Path; where: 'bar' | 'title' }) {
  const m = useModel();
  const value = m.value(path);
  const meta = m.meta(path);
  if (meta?.type === 'ref') {
    const chain: string[] = [];
    for (let c: unknown = value, n = 0; typeof c === 'string' && n < 8; n++) {
      chain.unshift(m.entityName(c));
      const p = m.locate(c);
      c = p ? (m.value(p) as Record<string, unknown> | undefined)?.['parent'] : undefined;
    }
    return <span {...part('place')}>{chain.slice(-2).join(' › ')}</span>;
  }
  if (m.widget(path) === 'datetime' || item.as === 'datetime') {
    return <span {...part('time')}>{formatTime(value, where === 'title')}</span>;
  }
  if (
    meta?.type === 'record'
    && value
    && typeof value === 'object'
    && Object.values(value as Record<string, Record<string, unknown>>).every((g) => typeof g?.['value'] === 'number' && typeof g?.['max'] === 'number')
  ) {
    return (
      <span {...part('vitals')}>
        {Object.entries(value as Record<string, { value: number; max: number }>)
          .slice(0, item.limit ?? 3)
          .map(([k, g], i) => (
            <span key={k} {...part('vital')} data-slot={i % 4} title={`${k} ${g.value}/${g.max}`}>
              <span {...part('label')}>{k}</span>
              <span {...part('track')}>
                <i style={{ width: `${Math.max(0, Math.min(1, g.value / (g.max || 1))) * 100}%` }} />
              </span>
              <span {...part('value')}>{g.value}</span>
            </span>
          ))}
      </span>
    );
  }
  if (meta?.type === 'refs') return <People ids={value as string[]} label={m.label(path)} where={where} />;
  if (item.path === 'meta.temperature') {
    const raw = String(value).trim();
    const text = !raw ? '' : (/°c|℃/i.test(raw) ? raw : `${raw}°C`);
    return <span {...part('chip')} title={m.label(path)}>{text}</span>;
  }
  return <span {...part('chip')} title={m.label(path)}>{String(value)}</span>;
}

function People({ ids, label, where }: { ids: string[]; label: string; where: 'bar' | 'title' }) {
  const m = useModel();
  const go = React.useContext(NavigateContext);
  const names = ids.map((id) => m.entityName(id));
  const shown = ids.slice(0, where === 'title' ? 6 : 4);
  return (
    <span {...part('people')} title={`${label}：${names.join('、')}`} aria-label={`${label}：${names.join('、')}`}>
      {shown.map((id) =>
        where === 'title' ? (
          <button
            key={id}
            type="button"
            onClick={() => {
              const p = m.locate(id);
              if (p) go(p);
            }}
            aria-label={`查看${m.entityName(id)}`}
            title={m.entityName(id)}
          >
            <Mono name={m.entityName(id)} src={m.picture(id)} />
          </button>
        ) : (
          <i key={id}>
            <Mono name={m.entityName(id)} src={m.picture(id)} />
          </i>
        ),
      )}
      {ids.length > shown.length ? <small>+{ids.length - shown.length}</small> : null}
    </span>
  );
}

function formatTime(t: unknown, short = false): string {
  if (!t || typeof t !== 'object') return '';
  const tm = t as Record<string, unknown>;
  const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
  const nz = (v: unknown) => {
    const s = str(v);
    return (!s || s === '0') ? '' : s;
  };
  const cal = str(tm['calendar'] ?? tm['era']);
  const yr = nz(tm['year']);
  const mo = nz(tm['month']);
  const dy = nz(tm['day']);
  const wd = str(tm['weekday']);
  const fes = str(tm['festival']);
  const date = [
    !short && yr ? (/[年号纪]$/.test(yr) ? yr : `${yr}年`) : '',
    mo ? (/[月]$/.test(mo) ? mo : `${mo}月`) : '',
    dy ? (/[日号]$/.test(dy) ? dy : `${dy}日`) : '',
  ].join('');
  let clock = str(tm['clock']);
  if (!clock) {
    const hh = str(tm['hour']);
    const mm = str(tm['minute']);
    if (hh || mm) {
      const hNum = /^\d+$/.test(hh) ? hh.padStart(2, '0') : hh;
      const mNum = /^\d+$/.test(mm) ? mm.padStart(2, '0') : (mm || '00');
      clock = /^\d+$/.test(hh) ? `${hNum}:${mNum}` : `${hh}${mm}`;
    }
  }
  return [
    short ? '' : cal,
    date,
    !short ? wd : '',
    !short ? fes : '',
    clock,
  ].filter(Boolean).join(' ');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function LayoutItem({ item, focus }: { item: any; focus: Focus }) {
  if (typeof item === 'string') return <Section path={rel(item)} />;
  if (item.sheet) return <PlayerSheet item={item as SheetItem} />;
  if (item.codex) return <Codex categories={item.codex as CodexCategory[]} {...(focus ? { focus } : {})} />;
  if (item.map) return <MapItem item={item} focus={focus} />;
  if (item.graph) return <RelationGraph item={item} />;
  if (item.list) return <CollapseList item={item} focus={focus} />;
  if (item.path) return <Section path={rel(item.path)} />;
  return null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function CollapseList({ item, focus }: { item: any; focus: Focus }) {
  const m = useModel();
  const K = useKit();
  const path = rel(item.list);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const value: Record<string, any> = (m.value(path) as Record<string, any> | undefined) ?? {};
  const [box, roomy] = useWide<HTMLElement>(860);
  const split = roomy && item.wide !== 'stack';
  const present = new Set<string>(item.present ? (m.value(rel(item.present)) ?? []) : []);
  const orderMeta = item.order ? m.meta([...path, '*', item.order]) : undefined;
  const rank = (id: string) => (orderMeta?.values ? orderMeta.values.indexOf(value[id]?.[item.order]) : 0);
  const all = Object.keys(value)
    .filter((id) => !(item.exclude === '$user' && id === m.userId))
    .sort((a, b) => Number(present.has(b)) - Number(present.has(a)) || rank(a) - rank(b));
  const here = all.filter((id) => present.has(id));
  const [only, setOnly] = React.useState<'all' | 'present'>('all');
  const [query, setQuery] = React.useState('');
  const groupMeta = item.group ? m.meta([...path, '*', item.group]) : undefined;
  const groupOf = (id: string): string => String(value[id]?.[item.group] ?? '其他');
  const groups = item.group ? [...(groupMeta?.values ?? []), '其他'].filter((g) => all.some((id) => groupOf(id) === g)) : [];
  const [cat, setCat] = React.useState<string>('');
  const words = (id: string) =>
    [
      value[id]?.name,
      value[id]?.title,
      value[id]?.content,
      value[id]?.alias,
      ...(Array.isArray(value[id]?.tags) ? value[id].tags : []),
      ...(item.badges ?? []).map((b: string) => value[id]?.[b]),
    ]
      .filter((x) => typeof x === 'string')
      .join(' ')
      .toLowerCase();
  const q = query.trim().toLowerCase();
  const ids = (only === 'present' ? here : all)
    .filter((id) => !cat || groupOf(id) === cat)
    .filter((id) => !q || (m.spoiler([...path, id]) !== 'spoiler' && (words(id).includes(q) || id.toLowerCase().includes(q))));
  const [open, setOpen] = React.useState<Set<string>>(new Set());
  const [sel, setSel] = React.useState<string | undefined>();
  const refs = React.useRef(new Map<string, HTMLElement>());
  React.useEffect(() => {
    if (!focus || focus.path.slice(0, path.length).join('.') !== path.join('.')) return;
    const id = focus.path[path.length];
    if (!id || !value[id]) return;
    setOnly('all');
    setCat('');
    setQuery('');
    setOpen((s) => new Set(s).add(id));
    setSel(id);
    requestAnimationFrame(() => refs.current.get(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  const title = item.title ?? m.label(path);
  if (!all.length) {
    return (
      <div ref={box as React.RefObject<HTMLDivElement>}>
        <CreateForm path={path} />
        <K.Empty title={`还没有${title}`} />
      </div>
    );
  }

  const head = (id: string, inRow = false) => {
    const veiled = m.spoiler([...path, id]) === 'spoiler';
    const v = veiled ? { ...(value[id] ?? {}), name: '？？？', title: undefined, alias: undefined, thumb: undefined, image: undefined } : (value[id] ?? {});
    const score = item.score ? resolvePath(m, item.score) : undefined;
    const s = score ? m.value([...path, id, ...score]) : undefined;
    const sMeta = score ? m.meta([...path, id, ...score]) : undefined;
    const showScore = typeof s === 'number' && !veiled && (!score || m.spoiler([...path, id, ...score]) === 'public');
    return {
      name: (
        <span {...solve('entity-head')}>
          <span {...part('avatar')} aria-hidden="true">
            <Mono name={String(v.name ?? v.title ?? id)} src={thumbOf(v)} />
          </span>
          <span {...part('name')}>
            {String(v.name ?? v.title ?? id)}
            {v.alias ? <small>「{String(v.alias)}」</small> : null}
          </span>
        </span>
      ),
      meta: (
        <span {...solve('entity-meta')}>
          {present.has(id) ? <K.Badge tone="success">在场</K.Badge> : null}
          {(item.badges ?? [])
            .filter((b: string) => !(inRow && groups.length && b === item.group) && m.spoiler([...path, id, b]) === 'public')
            .map((b: string) => (v[b] ? <K.Badge key={b} tone="neutral">{String(v[b])}</K.Badge> : null))}
          {showScore ? (
            <span {...part('score')} data-sign={s > 0 ? 'positive' : s < 0 ? 'negative' : 'zero'} title={`${item.scoreLabel ?? sMeta?.desc ?? ''}`}>
              {item.scoreLabel ?? ''} {s > 0 ? '+' : ''}
              {s}
            </span>
          ) : null}
        </span>
      ),
    };
  };

  const sections: Array<{ label?: string; ids: string[] }> =
    groups.length && !cat ? groups.map((g) => ({ label: g, ids: ids.filter((id) => groupOf(id) === g) })).filter((x) => x.ids.length) : [{ ids }];
  const toolbar = (
    <>
      <div {...solve('list-head')}>
        <h4 {...part('title')}>
          {title}
          <small>{all.length}</small>
        </h4>
        {here.length && here.length < all.length && K.Segmented ? (
          <K.Segmented
            size="sm"
            label="筛选"
            value={only}
            onValueChange={(v) => setOnly(v as 'all' | 'present')}
            options={[
              { value: 'all', label: `全部 ${all.length}` },
              { value: 'present', label: `在场 ${here.length}` },
            ]}
          />
        ) : null}
        {item.search ? (
          <input type="search" {...solve('search')} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`搜索${title}`} aria-label={`搜索${title}`} />
        ) : null}
      </div>
      {groups.length > 1 ? (
        <div {...solve('cats')} role="group" aria-label={`${title}分类`}>
          {['', ...groups].map((g) => (
            <button key={g || '*'} type="button" {...solve('cat')} aria-pressed={cat === g} onClick={() => setCat(g)}>
              {g || '全部'}
              <small>{g ? all.filter((id) => groupOf(id) === g).length : all.length}</small>
            </button>
          ))}
        </div>
      ) : null}
      <CreateForm path={path} />
      {q && !ids.length ? <span {...solve('none')}>没有找到「{query.trim()}」</span> : null}
    </>
  );

  if (split) {
    const current = ids.includes(sel ?? '') ? sel! : ids[0];
    const h = current ? head(current) : undefined;
    return (
      <section ref={box} {...solve('group', { layout: 'split' })}>
        {toolbar}
        <div {...solve('master')}>
          <nav {...part('index')} aria-label={title}>
            {sections.map((sec) => (
              <React.Fragment key={sec.label ?? '*'}>
                {sec.label ? (
                  <h5 {...part('section')}>
                    {sec.label}
                    <small>{sec.ids.length}</small>
                  </h5>
                ) : null}
                {sec.ids.map((id) => {
                  const r = head(id, true);
                  return (
                    <button
                      key={id}
                      ref={(el) => {
                        if (el) refs.current.set(id, el);
                        else refs.current.delete(id);
                      }}
                      type="button"
                      {...solve('index-row', { present: present.has(id) ? '' : undefined })}
                      aria-current={id === current ? 'true' : undefined}
                      onClick={() => setSel(id)}
                    >
                      {r.name}
                      {r.meta}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </nav>
          <article {...part('detail')} aria-live="polite">
            {current && h ? (
              <>
                <header {...part('head')}>
                  {h.name}
                  {h.meta}
                </header>
                <CardBody key={current} item={item} path={[...path, current]} v={value[current] ?? {}} />
              </>
            ) : (
              <div {...part('placeholder')}>没有符合条件的{title}</div>
            )}
          </article>
        </div>
      </section>
    );
  }
  return (
    <section ref={box} {...solve('group')}>
      {toolbar}
      {sections.map((sec) => (
        <React.Fragment key={sec.label ?? '*'}>
          {sec.label ? (
            <h5 {...solve('list-section')}>
              {sec.label}
              <small>{sec.ids.length}</small>
            </h5>
          ) : null}
          <div {...solve('stack')}>
            {sec.ids.map((id) => {
              const r = head(id, true);
              return (
                <div
                  key={id}
                  ref={(el) => {
                    if (el) refs.current.set(id, el);
                    else refs.current.delete(id);
                  }}
                  {...solve('entity-row', { present: present.has(id) ? '' : undefined })}
                >
                  <K.CollapseCard
                    open={open.has(id)}
                    onOpenChange={(o) =>
                      setOpen((prev) => {
                        const n = new Set(prev);
                        if (o) n.add(id);
                        else n.delete(id);
                        return n;
                      })
                    }
                    title={r.name}
                    meta={r.meta}
                  >
                    {open.has(id) ? <CardBody item={item} path={[...path, id]} v={value[id] ?? {}} /> : null}
                  </K.CollapseCard>
                </div>
              );
            })}
          </div>
        </React.Fragment>
      ))}
    </section>
  );
}

function StoredHere({ id, spec }: { id: string; spec: { holders: string; field: string } }) {
  const m = useModel();
  const [owners, , ...rest] = spec.holders.split('.');
  const rows: Array<{ who: string; item: string; n: number }> = [];
  const ownerMap = (m.value([owners!]) as Record<string, unknown> | undefined) ?? {};
  for (const who of Object.keys(ownerMap)) {
    const held = (m.value([owners!, who, ...rest]) as Record<string, Record<string, Record<string, unknown>>> | undefined) ?? {};
    for (const [item, own] of Object.entries(held)) {
      const n = own?.[spec.field]?.[id];
      if (typeof n === 'number' && n > 0) rows.push({ who, item, n });
    }
  }
  const firstWho = Object.keys(ownerMap)[0] ?? '';
  if (!rows.length || (firstWho && m.dormant([owners!, firstWho, ...rest]))) return null;
  return (
    <section {...solve('stored-here')}>
      <h5 {...part('title')}>
        存放的物品
        <small>{rows.length}</small>
      </h5>
      <ul>
        {rows.map((r) => (
          <li key={r.who + r.item}>
            <RefChip id={r.who} />
            <span {...part('item')}>
              <span {...part('glyph')} aria-hidden="true">
                <Mono name={m.entityName(r.item)} src={m.picture(r.item)} />
              </span>
              {m.entityName(r.item)}
            </span>
            <b>×{r.n.toLocaleString('zh-CN')}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function CardBody({ item, path, v }: { item: any; path: Path; v: any }) {
  const m = useModel();
  const [ref, wide] = useWide(560);
  const id = path[path.length - 1] ?? '';
  const name = String(v.name ?? v.title ?? id);
  const aside: { label: string; paths: string[] } | undefined = item.aside;
  const asideShown = !!aside && aside.paths.some((r) => visible(m, resolveUser(m, path, r)));
  const pages: PageSpec[] | undefined = item.pages
    ? aside && !wide
      ? [{ label: aside.label, paths: aside.paths }, ...item.pages]
      : item.pages
    : undefined;
  const art = artOf(v);
  const side = wide && (!!art || asideShown);
  const veiled = m.spoiler(path) === 'spoiler';
  const live = useInteract();
  const skip = [...(item.badges ?? []), ...(item.hide ?? []), ...['name', 'title'].filter((k) => !veiled && !(live && editFor(m, [...path, k])))];
  const body = (
    <div ref={ref} {...solve('card-body', { art: art ? '' : undefined, aside: wide && asideShown ? '' : undefined })}>
      <div {...part('layout')}>
        {side ? (
          <div {...part('side')}>
            {art ? <Art src={art} alt={name} variant="side" /> : null}
            {aside && asideShown ? (
              <div {...part('overview')}>
                <PageBody base={path} paths={aside.paths} />
              </div>
            ) : null}
          </div>
        ) : art ? (
          <Art src={art} alt={name} variant="side" />
        ) : null}
        <div {...part('main')}>
          {pages ? <Pages key={wide ? 'wide' : 'narrow'} base={path} pages={pages} label={`${name}的资料`} compact /> : <EntityBody path={path} skip={skip} />}
          {item.stored ? <StoredHere id={id} spec={item.stored} /> : null}
          {item.backrefs ? <Backrefs id={id} specs={item.backrefs} /> : null}
          <ActionBar path={path} />
        </div>
      </div>
    </div>
  );
  return veiled ? <Spoiler label="尚不知晓">{body}</Spoiler> : body;
}

export function Backrefs({ id, specs }: { id: string; specs: Array<{ collection: string; field: string; label: string }> }) {
  const m = useModel();
  return (
    <>
      {specs.map((spec) => {
        const coll = rel(spec.collection);
        const all = (m.value(coll) as Record<string, Record<string, unknown>> | undefined) ?? {};
        if (m.dormant(coll)) return null;
        const hits = Object.keys(all).filter((k) => k !== id && Array.isArray(all[k]?.[spec.field]) && (all[k]?.[spec.field] as string[]).includes(id));
        const open = hits.filter((k) => m.spoiler([...coll, k]) === 'public');
        const folded = hits.length - open.length;
        if (!hits.length) return null;
        return (
          <section key={spec.collection} {...solve('backrefs')}>
            <h5 {...part('title')}>
              {spec.label}
              <small>{hits.length}</small>
            </h5>
            <div {...part('chips')}>
              {open.map((k) => (
                <RefChip key={k} id={k} />
              ))}
              {folded ? <span {...part('folded')}>另有 {folded} 条尚不知晓</span> : null}
            </div>
          </section>
        );
      })}
    </>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function RelationGraph({ item }: { item: any }) {
  const m = useModel();
  const K = useKit();
  const go = React.useContext(NavigateContext);
  const path = rel(item.graph);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const value: Record<string, any> = (m.value(path) as Record<string, any> | undefined) ?? {};
  const [sel, setSel] = React.useState<string | undefined>();
  const present = new Set<string>(item.present ? (m.value(rel(item.present)) ?? []) : []);
  const sizeMeta = item.size ? m.meta([...path, '*', item.size]) : undefined;
  const visibleIds = Object.keys(value).filter((id) => !m.dormant([...path, id]) && m.spoiler([...path, id]) !== 'hidden');
  const nodes: GraphNode[] = visibleIds.map((id) => {
    const veiled = m.spoiler([...path, id]) === 'spoiler';
    const tier = !veiled && sizeMeta?.values ? sizeMeta.values.indexOf(value[id]?.[item.size]) : -1;
    const r = id === m.userId ? 24 : tier >= 0 ? Math.round(22 - tier * 2.5) : 18;
    const label = veiled ? '？？？' : String(value[id]?.name ?? id);
    const img = veiled ? undefined : thumbOf(value[id]);
    return {
      id,
      label,
      r,
      mark: veiled ? '？' : ([...label][0] ?? '?'),
      ...(img ? { image: img } : {}),
      kind: id === m.userId ? 'user' : present.has(id) ? 'present' : 'entity',
    };
  });
  const pairs = new Map<string, { a: string; b: string; weights: number[]; labels: string[]; tones: string[] }>();
  const shownSet = new Set(visibleIds);
  for (const a of visibleIds) {
    for (const [b, r] of Object.entries((value[a]?.[item.edges] ?? {}) as Record<string, Record<string, unknown>>)) {
      if (!shownSet.has(b) || m.spoiler([...path, a, item.edges, b]) === 'hidden') continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      const p = pairs.get(key) ?? { a, b, weights: [], labels: [], tones: [] };
      if (item.weight && typeof r?.[item.weight] === 'number' && m.spoiler([...path, a, item.edges, b, item.weight]) === 'public') {
        p.weights.push(r[item.weight] as number);
      }
      const lab = item.label && m.spoiler([...path, a, item.edges, b, item.label]) === 'public' ? r?.[item.label] : undefined;
      const text = Array.isArray(lab) ? lab[0] : lab;
      if (typeof text === 'string' && text && !p.labels.includes(text)) p.labels.push(text);
      if (item.tone && typeof r?.[item.tone] === 'string' && m.spoiler([...path, a, item.edges, b, item.tone]) === 'public') {
        p.tones.push(r[item.tone] as string);
      }
      pairs.set(key, p);
    }
  }
  const edges: GraphEdge[] = [...pairs.values()].map((p) => {
    const avg = p.weights.length ? p.weights.reduce((s, w) => s + w, 0) / p.weights.length : 0;
    const intensity = p.weights.length ? Math.min(1, p.weights.reduce((s, w) => s + Math.abs(w), 0) / p.weights.length / 100) : 0.3;
    const mapped = p.tones.map((t) => item.tones?.[t] as Tone | undefined).find(Boolean);
    const tone: Tone = mapped ?? (avg > 15 ? 'positive' : avg < -15 ? 'negative' : 'neutral');
    const lbl = p.labels.slice(0, 2).join(' / ') || p.tones[0];
    return {
      a: p.a,
      b: p.b,
      kind: 'relation',
      tone,
      ...(lbl ? { label: lbl } : {}),
      width: 1 + intensity * 5,
      opacity: 0.4 + intensity * 0.6,
      length: 220 - intensity * 90,
      strength: 0.25 + intensity * 0.7,
    };
  });
  const s = sel && shownSet.has(sel) ? value[sel] : undefined;
  const sVeiled = sel ? m.spoiler([...path, sel]) === 'spoiler' : false;
  return (
    <K.CollapseCard title={item.title ?? '关系图'} meta={`${nodes.length} · ${edges.length}`} defaultOpen={!!item.open}>
      {nodes.length < 2 ? (
        <span {...solve('none')}>暂无可显示的关系</span>
      ) : (
        <div {...solve('relation-graph')}>
          <GraphView
            nodes={nodes}
            edges={edges}
            {...(sel !== undefined ? { selected: sel } : {})}
            onSelect={setSel}
            label={item.title ?? '关系图'}
            {...(m.userId && value[m.userId] ? { start: m.userId } : {})}
            height="sm"
          />
          <div {...part('legend')}>
            {item.legend
              ? Object.entries(item.legend as Record<string, string>).map(([tone, text]) => (
                  <span key={tone} data-tone={tone}>
                    <i />
                    {text}
                  </span>
                ))
              : null}
            <span {...part('hint')}>点节点高亮关系，拖动节点可调整位置</span>
          </div>
          {s ? (
            <div {...part('selected')}>
              <b>{sVeiled ? '？？？' : String(s.name ?? sel)}</b>
              {(item.badges ?? [])
                .filter((b: string) => m.spoiler([...path, sel!, b]) === 'public')
                .map((b: string) => (s[b] ? <K.Badge key={b} tone="neutral">{String(s[b])}</K.Badge> : null))}
              <K.Button size="sm" variant="ghost" onClick={() => go([...path, sel!])}>
                {sel === m.userId ? '查看角色' : '查看卡片'}
              </K.Button>
            </div>
          ) : null}
        </div>
      )}
    </K.CollapseCard>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function MapItem({ item, focus }: { item: any; focus: Focus }) {
  const m = useModel();
  const K = useKit();
  const path = rel(item.map);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const places: Record<string, any> = (m.value(path) as Record<string, any> | undefined) ?? {};
  const here: string | undefined = item.current ? (m.value(rel(item.current)) ?? undefined) : undefined;
  const parent = item.parent ?? 'parent';
  const links = item.links ?? 'links';
  const hidden = item.discovered ?? 'discovered';
  const [picked, setPicked] = React.useState<string | undefined>();
  const [world, setWorld] = React.useState<string | undefined>();
  React.useEffect(() => {
    if (focus && focus.path.slice(0, path.length).join('.') === path.join('.') && focus.path[path.length]) {
      setPicked(focus.path[path.length]);
      setWorld(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  if (!Object.keys(places).length) {
    return <K.Empty title="还没有地点数据" description="进入新场景或开启地图模块后，这里会自动绘制地点层级与连通关系。" />;
  }
  const known = (id: string) => places[id]?.[hidden] !== false;
  const nameOf = (id: string) => (known(id) ? String(places[id]?.name ?? id) : '？？？');
  const parentOf = (id: string): string | undefined => {
    const p = places[id]?.[parent];
    return typeof p === 'string' && places[p] && p !== id ? p : undefined;
  };
  const childrenOf = (id: string) => Object.keys(places).filter((k) => parentOf(k) === id);
  const ancestors = (id: string) => {
    const out: string[] = [];
    for (let p = parentOf(id); p && !out.includes(p) && out.length < 32; p = parentOf(p)) out.push(p);
    return out;
  };
  const root = new Map<string, string>(Object.keys(places).map((id) => [id, id]));
  const find = (id: string): string => {
    let r = id;
    while (root.get(r) !== r) r = root.get(r)!;
    root.set(id, r);
    return r;
  };
  const join = (a: string, b: string) => {
    const x = find(a);
    const y = find(b);
    if (x !== y) root.set(x < y ? y : x, x < y ? x : y);
  };
  for (const id of Object.keys(places)) {
    const p = parentOf(id);
    if (p) join(id, p);
    for (const l of (places[id]?.[links] ?? []) as string[]) if (places[l]) join(id, l);
  }
  const sets = new Map<string, string[]>();
  for (const id of Object.keys(places)) {
    const r = find(id);
    const list = sets.get(r) ?? [];
    list.push(id);
    sets.set(r, list);
  }
  const loose = [...sets.values()].filter((ids) => ids.length === 1).flat();
  const tops = (ids: string[]) => ids.filter((id) => !parentOf(id) && childrenOf(id).length > 0);
  const title = (ids: string[]) => {
    const t = tops(ids).map(nameOf);
    return t.length ? t.slice(0, 2).join('、') + (t.length > 2 ? ' 等' : '') : nameOf(ids[0]!);
  };
  const worlds = [
    ...[...sets.values()].filter((ids) => ids.length > 1).map((ids) => ({ key: find(ids[0]!), label: title(ids), ids })),
    ...(loose.length ? [{ key: '~loose', label: loose.length === 1 ? nameOf(loose[0]!) : '零散地点', ids: loose }] : []),
  ];
  const worldOf = (id: string | undefined) => (id ? worlds.find((w) => w.ids.includes(id))?.key : undefined);
  worlds.sort((a, b) => Number(b.key === worldOf(here)) - Number(a.key === worldOf(here)) || b.ids.length - a.ids.length || (a.key < b.key ? -1 : 1));
  const hereWorld = worldOf(here);
  const lastWorld = React.useRef(hereWorld);
  React.useEffect(() => {
    if (lastWorld.current === hereWorld) return;
    lastWorld.current = hereWorld;
    setWorld(undefined);
    setPicked(undefined);
  }, [hereWorld]);
  const followed = worldOf(picked) ?? worldOf(here) ?? worlds[0]?.key;
  const shown = world === '*' || worlds.some((w) => w.key === world) ? world! : followed;
  const inView = new Set(shown === '*' ? Object.keys(places) : (worlds.find((w) => w.key === shown)?.ids ?? []));
  const sel = picked && inView.has(picked) ? picked : here && inView.has(here) ? here : undefined;
  const regions = [...inView].filter((id) => childrenOf(id).length > 0);
  const leaves = [...inView].filter((id) => !regions.includes(id));
  const levelOf = (id: string): number => Math.max(0, ...childrenOf(id).filter((c) => regions.includes(c)).map((c) => levelOf(c) + 1));
  const groups: GraphGroup[] = regions
    .map((id) => ({
      id,
      label: nameOf(id),
      level: levelOf(id),
      members: leaves.filter((l) => ancestors(l).includes(id)),
      current: !!here && (here === id || ancestors(here).includes(id)),
    }))
    .filter((g) => g.members.length);
  const nodes: GraphNode[] = [...inView].map((id) => {
    const area = groups.some((g) => g.id === id);
    const pic = !area && known(id) ? thumbOf(places[id]) : undefined;
    const pId = parentOf(id);
    return {
      id,
      label: area ? '' : nameOf(id),
      r: area ? 4 : pic ? 17 : 14,
      kind: regions.includes(id) ? 'region' : 'place',
      current: id === here,
      muted: !known(id),
      ...(pic ? { image: pic } : {}),
      ...(area ? { hidden: true } : {}),
      ...(pId ? { group: pId } : {}),
    };
  });
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  for (const id of inView) {
    const p = parentOf(id);
    if (p) edges.push({ a: id, b: p, kind: 'hierarchy', length: 70, strength: 0.9, hidden: true });
    for (const l of (places[id]?.[links] ?? []) as string[]) {
      const key = id < l ? `${id}|${l}` : `${l}|${id}`;
      if (!places[l] || seen.has(key) || ancestors(id).includes(l) || ancestors(l).includes(id)) continue;
      seen.add(key);
      edges.push({ a: id, b: l, kind: 'link', ...(regions.includes(id) || regions.includes(l) ? { length: 110, strength: 1.2 } : { length: 150 }) });
    }
  }
  const pickedRegion = sel && groups.find((g) => g.id === sel);
  const s = sel ? places[sel] : undefined;
  const sArt = s && sel && known(sel) ? artOf(s) : undefined;
  const [box, wide] = useWide(640);
  const graphSel = picked && inView.has(picked) ? picked : undefined;
  return (
    <div ref={box} {...solve('map', { layout: wide ? 'split' : undefined })}>
      <div {...part('view')}>
        {worlds.length > 1 ? (
          <div {...solve('cats')} {...part('worlds')} role="group" aria-label="选择地图">
            {worlds.map((w) => (
              <button
                key={w.key}
                type="button"
                {...solve('cat')}
                aria-pressed={shown === w.key}
                data-current={w.key === worldOf(here) ? '' : undefined}
                onClick={() => {
                  setWorld(w.key);
                  if (picked && !w.ids.includes(picked)) setPicked(undefined);
                }}
              >
                {w.key === worldOf(here) ? <i aria-hidden="true">◎</i> : null}
                {w.label}
                <small>{w.ids.filter((id) => !tops(w.ids).includes(id)).length || w.ids.length}</small>
              </button>
            ))}
            <button type="button" {...solve('cat')} aria-pressed={shown === '*'} onClick={() => setWorld('*')}>
              全部
              <small>{Object.keys(places).length}</small>
            </button>
          </div>
        ) : null}
        <GraphView
          key={shown}
          nodes={nodes}
          edges={edges}
          groups={groups}
          {...(graphSel !== undefined ? { selected: graphSel } : {})}
          onSelect={setPicked}
          label={`${m.label(path)}地图`}
          {...(here && inView.has(here) ? { start: here } : {})}
        />
        <div {...part('legend')}>
          <span data-kind="link">
            <i />
            相连
          </span>
          {groups.length ? (
            <span data-kind="region">
              <i />
              区域
            </span>
          ) : null}
          <span {...part('hint')}>{groups.length ? '点区域名选中整个区域，拖动区域名可整体移动' : '点地点查看详情，拖动可调整位置'}</span>
        </div>
      </div>
      {!s && worlds.length > 1 && shown !== followed ? (
        <p {...solve('paragraph')} {...part('elsewhere')}>
          这里和当前位置之间没有相连的路。点地点查看详情。
        </p>
      ) : null}
      {s ? (
        <K.Card
          title={known(sel!) ? String(s.name ?? sel) : '未发现的地点'}
          meta={
            <>
              {s.kind ? <K.Badge tone="neutral">{String(s.kind)}</K.Badge> : null}
              {sel === here ? <K.Badge tone="accent">当前位置</K.Badge> : null}
            </>
          }
        >
          {sArt ? <Art key={sel} src={sArt} alt={String(s.name ?? sel)} variant="banner" /> : null}
          <ActionBar path={[...path, sel!]} />
          {known(sel!) ? <EntityBody path={[...path, sel!]} skip={['name', 'kind', hidden]} /> : <p {...solve('paragraph')}>这里还没有被探索。</p>}
          {known(sel!) && item.backrefs ? <Backrefs id={sel!} specs={item.backrefs} /> : null}
          {pickedRegion ? (
            <div {...part('members')}>
              <span {...part('label')}>区域内</span>
              {childrenOf(sel!).map((c) => (
                <button key={c} type="button" {...part('member')} data-current={c === here ? '' : undefined} onClick={() => setPicked(c)}>
                  {nameOf(c)}
                </button>
              ))}
            </div>
          ) : null}
        </K.Card>
      ) : null}
    </div>
  );
}

export { StatusModel, RefChip, ModelContext, NavigateContext, InteractLayer, PendingNarration, useInteract };
export type { Interact };
