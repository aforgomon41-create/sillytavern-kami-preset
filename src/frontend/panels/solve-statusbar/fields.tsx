/** 通用字段渲染（移植自 SOLVE src/ui/statusbar/fields.tsx）。 */
import * as React from 'react';
import { useKit } from './kit';
import { isEmpty, type Path, type StatusModel } from './model';
import { CenterMeter, Checklist, Chips, Facts, Ladder, Meter, Spoiler, Stat, Timeline, part, solve } from './widgets';
import { CurrencyList } from './currency';
import { Abilities, Inventory } from './inventory';
import { EditButton, Editor, useEditing, useInteract } from './interact';

export const ModelContext = React.createContext<StatusModel | null>(null);
export const useModel = (): StatusModel => {
  const m = React.useContext(ModelContext);
  if (!m) throw new Error('缺少状态模型');
  return m;
};
export const NavigateContext = React.createContext<(path: Path) => void>(() => undefined);

const FU_DICE: Record<string, string> = { 弱: 'd6', 普通: 'd8', 优秀: 'd10', 卓越: 'd12' };
export const isGauge = (v: unknown): v is { value: number; max: number } =>
  !!v && typeof v === 'object' && !Array.isArray(v)
  && typeof (v as Record<string, unknown>)['value'] === 'number'
  && typeof (v as Record<string, unknown>)['max'] === 'number';

export function RefChip({ id }: { id: string }) {
  const m = useModel();
  const go = React.useContext(NavigateContext);
  const path = m.locate(id);
  return (
    <button type="button" {...solve('ref')} onClick={() => path && go(path)} disabled={!path}>
      {m.entityName(id)}
    </button>
  );
}

export function Guarded({ path, children }: { path: Path; children: React.ReactNode }) {
  const level = useModel().spoiler(path);
  if (level === 'hidden') return null;
  return level === 'spoiler' ? <Spoiler>{children}</Spoiler> : <>{children}</>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function Value({ path, value }: { path: Path; value: any }) {
  const m = useModel();
  const K = useKit();
  const meta = m.meta(path);
  const as = m.widget(path);
  if (value === undefined || m.dormant(path)) return null;
  if (meta?.type === 'ref') return value === null ? <span {...solve('none')}>—</span> : <RefChip id={String(value)} />;
  if (meta?.type === 'refs') {
    return (
      <span {...solve('chips')}>
        {(value as string[]).map((id) => (
          <RefChip key={id} id={id} />
        ))}
      </span>
    );
  }
  if (meta?.type === 'enum') return <K.Badge tone="neutral">{String(value)}</K.Badge>;
  if (meta?.type === 'bool') {
    return <span {...solve('bool', { on: value ? '' : undefined })}>{value ? '是' : '否'}</span>;
  }
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return <Chips items={value} />;
  if (value === null) return <span {...solve('none')}>—</span>;
  if (typeof value === 'string') return as === 'paragraph' ? <p {...solve('paragraph')}>{value}</p> : <span {...solve('text')}>{value}</span>;
  if (typeof value === 'number') return <span {...solve('number')}>{value}</span>;
  return <span {...solve('text')}>{JSON.stringify(value)}</span>;
}

export function Field({ path, compact = false }: { path: Path; compact?: boolean }) {
  const m = useModel();
  const editable = useEditing(path);
  const live = useInteract();
  const value = m.value(path);
  const meta = m.meta(path);
  const as = m.widget(path);
  const label = m.label(path);
  const editing = meta?.type === 'array' || meta?.type === 'refs' ? { ...editable, edit: undefined } : editable;
  if (m.dormant(path) || m.spoiler(path) === 'hidden') return null;
  if (value === undefined && !editing.edit) return null;
  if (compact && isEmpty(value) && !editing.edit) return null;
  if (editing.edit) {
    const inline = ['enum', 'string', 'ref', 'bool', 'int', 'number', 'ladder'].includes(meta?.type ?? '') && as !== 'paragraph';
    return (
      <div {...solve('field', { layout: inline && !editing.editing ? 'inline' : 'stack', editable: '' })}>
        <span {...part('label')}>
          {label}
          {editing.editing ? null : (
            <EditButton
              label={label}
              onClick={editing.start}
              disabled={!!live?.locked}
              {...(live?.locked ? { title: live.locked } : {})}
            />
          )}
        </span>
        <div {...part('value')}>
          {editing.editing ? (
            <Editor path={path} onSave={editing.save} onCancel={editing.stop} />
          ) : isEmpty(value) ? (
            <span {...solve('none')}>未填写</span>
          ) : (
            <Guarded path={path}>
              <Value path={path} value={value} />
            </Guarded>
          )}
        </div>
      </div>
    );
  }
  if (value === undefined) return null;
  if (as === 'image' || as === 'bgm' || as === 'imagePrompt') return null;
  let body: React.ReactNode;
  if (typeof value === 'number' || (value === null && (meta?.type === 'int' || meta?.type === 'number'))) {
    const computed = m.computed(path, value);
    if (as === 'stat' || computed.length) return <Stat label={label} value={value} computed={computed} />;
    if (as === 'meter-center' && meta?.min !== undefined && meta.max !== undefined) {
      return <CenterMeter label={label} value={value ?? 0} min={meta.min} max={meta.max} />;
    }
    if (meta?.min !== undefined && meta.max !== undefined && value !== null) {
      return <Meter label={label} value={value} min={meta.min} max={meta.max} />;
    }
    return <Stat label={label} value={value} computed={[]} />;
  }
  if (meta?.type === 'ladder') {
    return <Ladder label={label} values={meta.values ?? []} value={value} hint={(v) => (FU_DICE[v] ? `${v}（${FU_DICE[v]}）` : undefined)} />;
  }
  if (isGauge(value)) return <Meter label={label} value={value.value} max={value.max} />;
  if (meta?.type === 'array' && meta.stamp) body = isEmpty(value) ? <span {...solve('none')}>暂无</span> : <Timeline entries={value} />;
  else if (meta?.type === 'array' && Array.isArray(value) && value.some((v) => v && typeof v === 'object' && 'text' in v)) {
    body = <Checklist items={value} />;
  } else if (meta?.type === 'record' || meta?.type === 'object') return <Section path={path} />;
  else body = <Value path={path} value={value} />;
  if (body === null) return null;
  const inline = ['enum', 'string', 'ref', 'bool', 'int', 'number'].includes(meta?.type ?? '') && as !== 'paragraph';
  return (
    <div {...solve('field', { layout: inline ? 'inline' : 'stack' })}>
      <span {...part('label')}>{label}</span>
      <div {...part('value')}>
        <Guarded path={path}>{body}</Guarded>
      </div>
    </div>
  );
}

export function Section({ path, title }: { path: Path; title?: React.ReactNode }) {
  const m = useModel();
  const value = m.value(path);
  const meta = m.meta(path);
  const as = m.widget(path);
  const label = title ?? m.label(path);
  if (value === undefined || value === null || m.dormant(path) || m.spoiler(path) === 'hidden') return null;
  if (meta?.type === 'record') {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec);
    const element = m.fields[m.pattern([...path, '*'])];
    let content: React.ReactNode;
    if (!keys.length) content = <span {...solve('none')}>暂无</span>;
    else if (meta.entity) content = <EntityGrid path={path} grid={as === 'grid'} />;
    else if (meta.keys && as === 'inventory') content = <Inventory path={path} />;
    else if (meta.keys && as === 'abilities') content = <Abilities path={path} />;
    else if (meta.keys) {
      return (
        <Block title={label} meta={String(keys.length)} path={path} guard={false}>
          <div {...solve('relations')}>
            {keys.map((key) => (
              <RelationRow key={key} path={[...path, key]} collapsible />
            ))}
          </div>
        </Block>
      );
    } else if (as === 'currency') content = <CurrencyList entries={keys.map((key) => [key, rec[key]])} label={String(label)} />;
    else if (as === 'meters' || element?.type === 'oneOf' || keys.every((key) => isGauge(rec[key]))) {
      content = <Mixed entries={keys.map((key) => [key, rec[key]])} />;
    } else if (as === 'chips') {
      return (
        <Block title={label} meta={String(keys.length)} path={path}>
          <ChipRow keys={keys} rec={rec} />
        </Block>
      );
    } else if (element?.type === 'object') {
      content = (
        <div {...solve('entries')}>
          {keys.map((key) => (
            <Entry key={key} path={[...path, key]} />
          ))}
        </div>
      );
    } else {
      content = <Facts items={keys.map((key) => ({ label: key, value: <Value path={[...path, key]} value={rec[key]} /> }))} />;
    }
    return (
      <Block title={label} {...(keys.length ? { meta: String(keys.length) } : {})} path={path}>
        {content}
      </Block>
    );
  }
  const children = m.children(path).filter((key) => !m.dormant([...path, key]));
  const scalar = (p: Path) => ['int', 'number', 'ladder'].includes(m.meta(p)?.type ?? '');
  const stats = children.filter((key) => m.meta([...path, key])?.type === 'object' && m.children([...path, key]).every((k) => scalar([...path, key, k])));
  if (children.length && stats.length === children.length) {
    return (
      <>
        {stats.map((key) => (
          <Block key={key} title={`${label} · ${m.label([...path, key])}`} path={[...path, key]}>
            <StatGroups path={[...path, key]} />
          </Block>
        ))}
      </>
    );
  }
  if (children.length && children.every((key) => scalar([...path, key]))) {
    return (
      <Block title={label} path={path}>
        <StatGroups path={path} />
      </Block>
    );
  }
  return (
    <Block title={label} path={path}>
      <div {...solve('fields')}>
        {children.map((key) => (
          <Field key={key} path={[...path, key]} compact />
        ))}
      </div>
    </Block>
  );
}

function ChipRow({ keys, rec }: { keys: string[]; rec: Record<string, unknown> }) {
  const K = useKit();
  return (
    <span {...solve('chips')}>
      {keys.map((key) => (
        <K.Tooltip key={key} content={<EffectTip value={rec[key]} />}>
          <span {...solve('chip')} tabIndex={0}>
            {key}
          </span>
        </K.Tooltip>
      ))}
    </span>
  );
}

function Block({
  title,
  meta,
  path,
  children,
  guard = true,
}: {
  title: React.ReactNode;
  meta?: string;
  path: Path;
  children: React.ReactNode;
  guard?: boolean;
}) {
  const K = useKit();
  return (
    <K.Card title={title} {...(meta !== undefined ? { meta } : {})}>
      {guard ? <Guarded path={path}>{children}</Guarded> : children}
    </K.Card>
  );
}

function EffectTip({ value }: { value: unknown }) {
  if (!value || typeof value !== 'object') return <>{String(value)}</>;
  const v = value as Record<string, unknown>;
  return (
    <span {...solve('tip')}>
      {String(v['desc'] ?? '')}
      {v['source'] ? (
        <>
          <br />
          来源：{String(v['source'])}
        </>
      ) : null}
      {v['until'] ? (
        <>
          <br />
          持续到：{String(v['until'])}
        </>
      ) : null}
    </span>
  );
}

function Entry({ path }: { path: Path }) {
  const m = useModel();
  const K = useKit();
  const value = (m.value(path) as Record<string, unknown> | undefined) ?? {};
  const keys = m.children(path).filter((k) => !isEmpty(value[k]));
  const badgeKey = keys.find((k) => typeof value[k] === 'number');
  return (
    <div {...solve('entry')}>
      <div {...part('head')}>
        <span {...part('title')}>{path[path.length - 1]}</span>
        {badgeKey ? (
          <K.Badge tone="accent">
            {m.label([...path, badgeKey])} {String(value[badgeKey])}
          </K.Badge>
        ) : null}
      </div>
      {keys
        .filter((k) => k !== badgeKey)
        .map((k) => (
          <div key={k} {...part('line')}>
            <Guarded path={[...path, k]}>
              <Value path={[...path, k]} value={value[k]} />
            </Guarded>
          </div>
        ))}
    </div>
  );
}

export function RelationRow({ path, title, collapsible = false }: { path: Path; title?: React.ReactNode; collapsible?: boolean }) {
  const m = useModel();
  const K = useKit();
  const value = (m.value(path) as Record<string, unknown> | undefined) ?? {};
  const [open, setOpen] = React.useState(false);
  const keys = m.children(path);
  const meterKey = keys.find((k) => typeof value[k] === 'number');
  const meterMeta = meterKey ? m.meta([...path, meterKey]) : undefined;
  const badgeKey = meterKey
    ? undefined
    : keys.find((k) => m.meta([...path, k])?.type === 'enum' && typeof value[k] === 'string' && m.spoiler([...path, k]) === 'public');
  const rest = keys.filter((k) => k !== meterKey && k !== badgeKey && !isEmpty(value[k]) && m.spoiler([...path, k]) !== 'hidden');
  const meter =
    meterKey && meterMeta?.min !== undefined && meterMeta.max !== undefined && m.spoiler([...path, meterKey]) !== 'hidden' ? (
      <Guarded path={[...path, meterKey]}>
        <CenterMeter label={m.label([...path, meterKey])} value={Number(value[meterKey])} min={meterMeta.min} max={meterMeta.max} />
      </Guarded>
    ) : null;
  const fold = collapsible && rest.length > 0;
  const bodyId = React.useId();
  return (
    <div {...solve('relation', { open: fold ? (open ? 'true' : 'false') : undefined })}>
      <div {...part('head')}>
        {fold ? (
          <button
            type="button"
            {...part('toggle')}
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={open ? '收起' : '展开'}
            onClick={() => setOpen((o) => !o)}
          >
            <i aria-hidden="true" />
          </button>
        ) : null}
        {title ?? <RefChip id={path[path.length - 1] ?? ''} />}
        {meter}
        {badgeKey ? (
          <span {...part('badge')}>
            <K.Badge tone="neutral">{String(value[badgeKey])}</K.Badge>
          </span>
        ) : null}
      </div>
      {!fold || open ? (
        <div {...part('body')} id={bodyId}>
          {rest.map((k) => (
            <Field key={k} path={[...path, k]} compact />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function EntityGrid({ path, grid }: { path: Path; grid?: boolean }) {
  const m = useModel();
  const value = (m.value(path) as Record<string, unknown> | undefined) ?? {};
  return (
    <div {...solve(grid ? 'tiles' : 'cards')}>
      {Object.keys(value).map((id) => (grid ? <ItemTile key={id} path={[...path, id]} /> : <EntityCard key={id} path={[...path, id]} />))}
    </div>
  );
}

function ItemTile({ path }: { path: Path }) {
  const m = useModel();
  const K = useKit();
  const v = (m.value(path) as Record<string, unknown> | undefined) ?? {};
  const tip = (
    <span {...solve('tip')}>
      {String(v['desc'] ?? '')}
      {v['condition'] ? (
        <>
          <br />
          状态：{String(v['condition'])}
        </>
      ) : null}
    </span>
  );
  return (
    <K.Tooltip content={tip}>
      <div {...solve('tile', { kind: typeof v['type'] === 'string' ? v['type'] : undefined, equipped: v['equipped'] ? '' : undefined })} tabIndex={0}>
        <span {...part('kind')}>{String(v['type'] ?? '')}</span>
        <span {...part('name')}>{String(v['name'] ?? path[path.length - 1] ?? '')}</span>
        {typeof v['count'] === 'number' && v['count'] !== 1 ? <span {...part('count')}>×{v['count']}</span> : null}
        {v['equipped'] ? <span {...part('equipped')}>已装备</span> : null}
      </div>
    </K.Tooltip>
  );
}

export function EntityCard({ path, summary, onOpen }: { path: Path; summary?: string[]; onOpen?: () => void }) {
  const m = useModel();
  const K = useKit();
  const v = (m.value(path) as Record<string, unknown> | undefined) ?? {};
  if (m.dormant(path) || m.spoiler(path) === 'hidden') return null;
  const veiled = m.spoiler(path) === 'spoiler';
  const user = m.userId;
  const resolve = (rel: string): Path => rel.split('.').map((k) => (k === '$user' ? user ?? '$user' : k));
  const fields =
    summary ?? m.children(path).filter((k) => ['enum', 'string'].includes(m.meta([...path, k])?.type ?? '') && k !== 'name').slice(0, 3);
  const badges = fields.filter((f) => m.meta([...path, ...resolve(f)])?.type === 'enum' && m.spoiler([...path, ...resolve(f)]) === 'public');
  const others = fields.filter((f) => !badges.includes(f));
  return (
    <div {...solve('entity-card')}>
      <K.Card
        title={
          <button type="button" {...solve('entity-title')} onClick={onOpen} disabled={!onOpen}>
            {veiled ? (
              '？？？'
            ) : (
              <>
                {String(v['name'] ?? path[path.length - 1] ?? '')}
                {v['alias'] ? <small>「{String(v['alias'])}」</small> : null}
              </>
            )}
          </button>
        }
        meta={badges.map((b) => (
          <K.Badge key={b} tone="accent">
            {String(m.value([...path, ...resolve(b)]))}
          </K.Badge>
        ))}
      >
        <div {...solve('summary')}>
          {others.map((rel) => {
            const full = [...path, ...resolve(rel)];
            const value = m.value(full);
            if (value === undefined || isEmpty(value) || m.dormant(full) || m.spoiler(full) === 'hidden') return null;
            const meta = m.meta(full);
            if (meta?.type === 'record' && (m.widget(full) === 'meters' || Object.values(value as Record<string, unknown>).every(isGauge))) {
              return (
                <Guarded key={rel} path={full}>
                  <Mixed entries={Object.entries(value as Record<string, unknown>).slice(0, 2)} />
                </Guarded>
              );
            }
            if (typeof value === 'number' && meta?.min !== undefined && meta.max !== undefined && rel.includes('$user')) {
              return (
                <Guarded key={rel} path={full}>
                  <CenterMeter label={`对${m.entityName(user ?? '')}${m.label(full)}`} value={value} min={meta.min} max={meta.max} />
                </Guarded>
              );
            }
            return <Field key={rel} path={full} compact />;
          })}
        </div>
      </K.Card>
    </div>
  );
}

export function Mixed({ entries }: { entries: Array<[string, unknown]> }) {
  return (
    <div {...solve('meters')}>
      {entries.map(([key, v], i) =>
        isGauge(v) ? (
          <div key={key} data-slot={i % 4}>
            <Meter label={key} value={v.value} max={v.max} />
          </div>
        ) : (
          <div key={key} {...solve('note', { kind: typeof v === 'number' ? 'number' : 'text' })}>
            <span {...part('label')}>{key}</span>
            <span {...part('value')}>{typeof v === 'string' || typeof v === 'number' ? v : JSON.stringify(v)}</span>
          </div>
        ),
      )}
    </div>
  );
}

function StatGroups({ path }: { path: Path }) {
  const m = useModel();
  const keys = m.children(path).filter((k) => m.widget([...path, k]) !== 'modifier');
  const sections = (m.meta(path)?.sections ?? [])
    .map((s) => ({ ...s, keys: s.keys.filter((k) => keys.includes(k)) }))
    .filter((s) => s.keys.length);
  const rest = keys.filter((k) => !sections.some((s) => s.keys.includes(k)));
  const formulas = new Set(keys.flatMap((k) => m.computed([...path, k], m.value([...path, k])).map((c) => c.formula)));
  const pool = (k: string) => {
    const p = [...path, k];
    const v = m.value(p);
    const max = typeof v === 'number' ? m.computed(p, v).find((c) => c.label === '上限')?.value : undefined;
    return max === undefined ? undefined : { v: v as number, max };
  };
  const grid = (ks: string[]) => (
    <div {...solve('stats', { kind: ks.some((k) => pool(k)) ? 'pools' : undefined })}>
      {ks.map((k) => {
        const g = pool(k);
        return g ? (
          <div key={k} {...solve('pool')}>
            <Meter label={m.label([...path, k])} value={g.v} max={g.max} />
          </div>
        ) : (
          <Field key={k} path={[...path, k]} />
        );
      })}
    </div>
  );
  return (
    <div {...solve('stat-groups', { sections: sections.length ? String(sections.length) : undefined })}>
      {sections.length ? (
        <div {...part('columns')}>
          {sections.map((s) => (
            <section key={s.label} {...part('group')}>
              <h5 {...part('title')}>{s.label}</h5>
              {grid(s.keys)}
            </section>
          ))}
          {rest.length ? <section {...part('group')}>{grid(rest)}</section> : null}
        </div>
      ) : (
        grid(keys)
      )}
      {formulas.has('wodTranscend') ? (
        <p {...part('note')}>
          <b>✦ 超凡</b>：属性每满 5 点获得 1 点超凡（由引擎计算）；圆点是距离下一点超凡的进度。
        </p>
      ) : null}
      {formulas.has('dndModifier') ? (
        <p {...part('note')}>
          <b>调整值</b>：（属性 − 10）÷ 2 向下取整，用于检定加减。
        </p>
      ) : null}
    </div>
  );
}
