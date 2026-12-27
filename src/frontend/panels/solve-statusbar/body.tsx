/** 实体主体与分页（移植自 SOLVE src/ui/statusbar/body.tsx）。 */
import * as React from 'react';
import { useKit } from './kit';
import { isEmpty, type Path, type StatusModel } from './model';
import { Field, RelationRow, Section, useModel } from './fields';
import { Abilities, Inventory } from './inventory';
import { part, solve } from './widgets';
import { EditableText, TickList, editFor, useInteract } from './interact';

export interface PageSpec {
  label: string;
  paths: string[];
  as?: string;
  groups?: Array<{ label: string; paths: string[] }>;
}

const rel = (s: string): Path => s.split('.');

export function resolveUser(m: StatusModel, base: Path, r: string): Path | undefined {
  const out = [...base, ...rel(r).map((k) => (k === '$user' ? m.userId ?? '' : k))];
  return out.includes('') ? undefined : out;
}

export function visible(m: StatusModel, path: Path | undefined): path is Path {
  return (
    !!path
    && m.meta(path) !== undefined
    && !m.dormant(path)
    && m.spoiler(path) !== 'hidden'
    && !isEmpty(m.value(path))
    && m.value(path) !== null
  );
}

export function Pages({
  base,
  pages,
  label,
  compact = false,
  page: controlled,
  onPage,
}: {
  base: Path;
  pages: PageSpec[];
  label: string;
  compact?: boolean;
  page?: string;
  onPage?: (p: string) => void;
}) {
  const m = useModel();
  const K = useKit();
  const live = useInteract();
  const hasRow = (p: Path | undefined): p is Path =>
    !!p
    && m.meta(p) !== undefined
    && !m.dormant(p)
    && m.spoiler(p) !== 'hidden'
    && ((!isEmpty(m.value(p)) && m.value(p) !== null) || (!!live && !!editFor(m, p)));
  const shown = pages.filter((p) => p.paths.some((r) => visible(m, resolveUser(m, base, r)) || (p.as === 'quests' && hasRow(resolveUser(m, base, r)))));
  const [inner, setInner] = React.useState(shown[0]?.label ?? '');
  const page = controlled ?? inner;
  const setPage = (v: string) => {
    setInner(v);
    onPage?.(v);
  };
  const current = shown.find((p) => p.label === page) ?? shown[0];
  if (!current) return <span {...solve('none')}>暂无内容</span>;
  return (
    <div {...solve('pages', { compact: compact ? '' : undefined })}>
      {shown.length > 1 ? (
        <div {...part('switch')}>
          {K.Segmented ? (
            <K.Segmented
              size={compact ? 'sm' : 'md'}
              label={label}
              value={current.label}
              onValueChange={setPage}
              options={shown.map((p) => ({ value: p.label, label: p.label }))}
            />
          ) : (
            <div role="tablist">
              {shown.map((p) => (
                <button key={p.label} type="button" role="tab" aria-selected={p === current} onClick={() => setPage(p.label)}>
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
      <div {...part('page')} data-page={current.as ?? 'default'}>
        {current.as === 'quests' ? (
          <QuestLog
            paths={current.paths.map((r) => resolveUser(m, base, r)).filter(hasRow)}
            groups={(current.groups ?? []).map((g) => ({
              label: g.label,
              paths: g.paths.map((r) => resolveUser(m, base, r)).filter(hasRow),
            }))}
          />
        ) : (
          <PageBody base={base} paths={current.paths} {...(current.as !== undefined ? { as: current.as } : {})} />
        )}
      </div>
    </div>
  );
}

export function PageBody({ base, paths, as }: { base: Path; paths: string[]; as?: string }) {
  const m = useModel();
  const items = paths
    .map((r) => ({ r, path: resolveUser(m, base, r) }))
    .filter((x): x is { r: string; path: Path } => visible(m, x.path));
  const scalar = (p: Path) =>
    (['string', 'enum', 'int', 'number', 'bool', 'ref', 'refs', 'ladder'].includes(m.meta(p)?.type ?? '') && m.widget(p) !== 'paragraph')
    || (m.meta(p)?.type === 'array' && Array.isArray(m.value(p)) && (m.value(p) as unknown[]).every((x) => typeof x === 'string'));
  const facts = items.filter((x) => scalar(x.path));
  const rest = items.filter((x) => !scalar(x.path));
  const parent = (p: Path) => m.meta(p.slice(0, -1));
  return (
    <>
      {rest.filter((x) => parent(x.path)?.keys).map((x) => (
        <AboutYou key={x.r} path={x.path} />
      ))}
      {facts.length ? (
        <div {...solve('fields')}>
          {facts.map((x) => (
            <Field key={x.r} path={x.path} compact />
          ))}
        </div>
      ) : null}
      {rest
        .filter((x) => !parent(x.path)?.keys)
        .map((x) => (
          <Part key={x.r} path={x.path} {...(as !== undefined ? { as } : {})} />
        ))}
    </>
  );
}

function AboutYou({ path }: { path: Path }) {
  const m = useModel();
  const label = m.label(path.slice(0, -1));
  return (
    <section {...solve('about-you')}>
      <RelationRow path={path} title={<span {...part('who')}>{label === '声望' ? '你的声望' : '对你'}</span>} />
    </section>
  );
}

function Part({ path, as }: { path: Path; as?: string }) {
  const m = useModel();
  const meta = m.meta(path);
  const widget = as ?? m.widget(path);
  if (meta?.type === 'record' && (meta.entity || meta.keys) && widget === 'inventory') return <Inventory path={path} />;
  if (meta?.type === 'record' && meta.keys && widget === 'abilities') return <Abilities path={path} />;
  if (meta?.type === 'object') {
    const kids = m.children(path).filter((k) => !m.dormant([...path, k]));
    const number = (p: Path) => ['int', 'number', 'ladder'].includes(m.meta(p)?.type ?? '');
    const stat = (p: Path) => m.meta(p)?.type === 'object' && m.children(p).every((k) => number([...p, k]));
    if (kids.length && (kids.every((k) => stat([...path, k])) || kids.every((k) => number([...path, k])))) return <Section path={path} />;
    return <EntityBody path={path} />;
  }
  if (meta?.type === 'record') return <Section path={path} />;
  return <Field path={path} />;
}

function QuestLog({ paths, groups = [] }: { paths: Path[]; groups?: Array<{ label: string; paths: Path[] }> }) {
  const m = useModel();
  const live = useInteract();
  const open = (p: Path, v: unknown) =>
    m.meta(p) !== undefined && !m.dormant(p) && m.spoiler(p) !== 'hidden' && (!isEmpty(v) || (!!live && !!editFor(m, p)));
  const rows: React.ReactNode[] = [];
  const walk = (p: Path) => {
    const meta = m.meta(p);
    const v = m.value(p);
    if (!visible(m, p)) return;
    if (meta?.type === 'object') {
      const kids = m.children(p);
      if (kids.every((k) => m.meta([...p, k])?.type === 'string')) {
        const rec = (v as Record<string, unknown> | undefined) ?? {};
        rows.push(
          <section key={p.join('.')} {...solve('quests')}>
            <h5 {...part('title')}>{m.label(p)}</h5>
            <Guard path={p}>
              <ul>
                {kids
                  .filter((k) => open([...p, k], rec[k]))
                  .map((k, i) => (
                    <li key={k} data-tier={i}>
                      <span {...part('tier')}>{m.label([...p, k])}</span>
                      <span {...part('text')}>
                        <EditableText path={[...p, k]}>
                          {isEmpty(rec[k]) ? <span {...solve('none')}>未填写</span> : String(rec[k])}
                        </EditableText>
                      </span>
                    </li>
                  ))}
              </ul>
            </Guard>
          </section>,
        );
      } else {
        kids.forEach((k) => walk([...p, k]));
      }
    } else if (meta?.type === 'array' && Array.isArray(v) && m.children([...p, '0']).includes('text')) {
      const done = v.filter((x: Record<string, unknown>) => x?.['done']).length;
      if (!v.length && !open(p, v)) return;
      rows.push(
        <section key={p.join('.')} {...solve('quests')}>
          <h5 {...part('title')}>
            {m.label(p)}
            <small>
              {done}/{v.length}
            </small>
          </h5>
          <Guard path={p}>
            <TickList path={p} items={v as Array<{ text: string; done?: boolean }>} />
          </Guard>
        </section>,
      );
    } else if (typeof v === 'string' || (v === undefined && open(p, v))) {
      if (!open(p, v)) return;
      rows.push(
        <figure key={p.join('.')} {...solve('inner-voice')}>
          <figcaption>{m.label(p)}</figcaption>
          <Guard path={p}>
            <EditableText path={p}>{isEmpty(v) ? <span {...solve('none')}>未填写</span> : <blockquote>{v}</blockquote>}</EditableText>
          </Guard>
        </figure>,
      );
    } else {
      rows.push(<Field key={p.join('.')} path={p} />);
    }
  };
  const key = (p: Path) => p.join('.');
  const grouped = new Map<string, { label: string; paths: Path[] }>();
  for (const g of groups) for (const p of g.paths) grouped.set(key(p), g);
  const done = new Set<object>();
  for (const p of paths) {
    const g = grouped.get(key(p));
    if (!g) {
      walk(p);
      continue;
    }
    if (done.has(g)) continue;
    done.add(g);
    const shown = g.paths.filter((q) => open(q, m.value(q)));
    if (!shown.length) continue;
    const tier = (l: string) => (l.endsWith(g.label) && l.length > g.label.length ? l.slice(0, -g.label.length) : l);
    const guard = shown.find((q) => m.spoiler(q) === 'spoiler') ?? shown[0]!;
    rows.push(
      <section key={'group:' + g.label} {...solve('quests')}>
        <h5 {...part('title')}>{g.label}</h5>
        <Guard path={guard}>
          <ul>
            {shown.map((q, i) => (
              <li key={key(q)} data-tier={i}>
                <span {...part('tier')}>{tier(m.label(q))}</span>
                <span {...part('text')}>
                  <EditableText path={q}>{isEmpty(m.value(q)) ? <span {...solve('none')}>未填写</span> : String(m.value(q))}</EditableText>
                </span>
              </li>
            ))}
          </ul>
        </Guard>
      </section>,
    );
  }
  return <div {...solve('quest-log')}>{rows}</div>;
}

function Guard({ path, children }: { path: Path; children: React.ReactNode }) {
  const level = useModel().spoiler(path);
  return level === 'spoiler' ? <SpoilerBlock>{children}</SpoilerBlock> : <>{children}</>;
}

function SpoilerBlock({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = React.useState(false);
  return shown ? (
    <>{children}</>
  ) : (
    <button type="button" {...solve('spoiler', { state: 'hidden' })} onClick={() => setShown(true)}>
      <i aria-hidden="true" />
      剧透 · 点击查看
    </button>
  );
}

export function EntityBody({ path, skip = [] }: { path: Path; skip?: string[] }) {
  const m = useModel();
  const v = (m.value(path) as Record<string, unknown> | undefined) ?? {};
  const keys = m
    .children(path)
    .filter(
      (k) =>
        !skip.includes(k)
        && !['image', 'bgm', 'imagePrompt'].includes(m.widget([...path, k]) ?? '')
        && !m.dormant([...path, k])
        && m.spoiler([...path, k]) !== 'hidden'
        && !isEmpty(v[k])
        && v[k] !== null,
    );
  const type = (k: string) => m.meta([...path, k])?.type ?? '';
  const isStringList = (k: string) =>
    type(k) === 'array' && !m.meta([...path, k])?.stamp && Array.isArray(v[k]) && (v[k] as unknown[]).every((x) => typeof x === 'string');
  const scalar = keys.filter((k) => ['string', 'enum', 'int', 'number', 'bool', 'ref', 'refs', 'ladder'].includes(type(k)) || isStringList(k));
  const composite = keys.filter((k) => !scalar.includes(k));
  const paragraphs = scalar.filter((k) => m.widget([...path, k]) === 'paragraph');
  const facts = scalar.filter((k) => !paragraphs.includes(k) && k !== 'name' && k !== 'alias');
  const flatten = (k: string) =>
    type(k) === 'object'
    && m.children([...path, k]).some(
      (c) => (['object', 'record'].includes(m.meta([...path, k, c])?.type ?? '') && m.children([...path, k, c]).length > 1) || m.meta([...path, k, c])?.type === 'record',
    );
  return (
    <div {...solve('entity')}>
      {facts.length ? (
        <div {...solve('fields')}>
          {facts.map((k) => (
            <Field key={k} path={[...path, k]} compact />
          ))}
        </div>
      ) : null}
      {paragraphs.map((k) => (
        <Field key={k} path={[...path, k]} compact />
      ))}
      {composite.map((k) =>
        flatten(k) ? (
          <Group key={k} path={[...path, k]} />
        ) : ['object', 'record'].includes(type(k)) ? (
          <Section key={k} path={[...path, k]} />
        ) : (
          <Field key={k} path={[...path, k]} />
        ),
      )}
    </div>
  );
}

function Group({ path }: { path: Path }) {
  const m = useModel();
  const keys = m.children(path).filter((k) => !m.dormant([...path, k]) && !isEmpty(m.value([...path, k])) && m.value([...path, k]) !== null);
  const scalar = keys.filter((k) => ['string', 'enum', 'int', 'number', 'ladder'].includes(m.meta([...path, k])?.type ?? ''));
  return (
    <section {...solve('group')}>
      <h4 {...part('title')}>{m.label(path)}</h4>
      {scalar.length ? (
        <div {...solve('fields')}>
          {scalar.map((k) => (
            <Field key={k} path={[...path, k]} compact />
          ))}
        </div>
      ) : null}
      {keys
        .filter((k) => !scalar.includes(k))
        .map((k) => (['object', 'record'].includes(m.meta([...path, k])?.type ?? '') ? <Section key={k} path={[...path, k]} /> : <Field key={k} path={[...path, k]} />))}
    </section>
  );
}
