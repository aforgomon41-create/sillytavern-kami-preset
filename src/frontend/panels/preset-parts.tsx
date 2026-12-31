/**
 * 预设相关界面的共用页面组件：预设设置面板与引导共用（旧界面盘点第四节建议，用户 2026-10-28 认可）。
 * 数据结构是解析预设本体得来的（build/frontend/preview-preset-data.mjs），组件只按「类型」渲染，不认任何分类名。
 */
import * as React from 'react';
import { Badge, Button, ChoiceCard, ChoiceGrid, Dialog, EmojiIcon, EntryLabel, Field, InfoPopover, Select, SettingSection, TextArea, TextField, stripEmoji } from '../ds';

/** locked：模型专属条目、当前模型不是它的模型时不能开关（旧面板的「模型闸门」） */
export interface Item { id: string; name: string; on: boolean; note: string; locked?: boolean }
export interface Group { name: string; mode: 'one' | 'any'; note: string; items: Item[] }
export interface VarField { kind: 'single' | 'range'; keys: string[]; values: number[] }
export interface VarCard { name: string; note: string; fields: VarField[] }
export interface Model { name: string; label: string; emoji: string; items: Item[] }
export interface Tab { id: string; kind: 'model' | 'layer'; name: string; note?: string; models?: Model[]; vars?: VarCard[]; standalone?: Item[]; groups?: Group[] }

export const plain = (name: string): string => stripEmoji(name).replace(/[[\]]/g, '').trim();
export const groupLabel = (name: string): string => name.replace(/[[\]]/g, '');

/** 状态：条目 id → 开关；变量 key → 数值；当前模型 */
export interface State { on: Record<string, boolean>; vars: Record<string, number>; model: string }
export function initial(TABS: Tab[]): State {
  const on: Record<string, boolean> = {}, vars: Record<string, number> = {};
  let model = '';
  for (const t of TABS) {
    for (const g of t.groups || []) { for (const i of g.items) { on[i.id] = i.on; } }
    for (const i of t.standalone || []) { on[i.id] = i.on; }
    for (const v of t.vars || []) { for (const f of v.fields) { f.keys.forEach((k, n) => { vars[k] = f.values[n] as number; }); } }
    if (t.models) {
      for (const m of t.models) { for (const i of m.items) { on[i.id] = i.on; } }
      /* 当前模型：开着的专属条目最多的那个 */
      const best = [...t.models].sort((a, b) => b.items.filter((i) => i.on).length - a.items.filter((i) => i.on).length)[0];
      model = best ? best.name : '';
    }
  }
  return { on, vars, model };
}

export const info = (label: string, note: string | undefined): React.ReactNode =>
  note ? <InfoPopover label={'关于「' + label + '」'}><p style={{ whiteSpace: 'pre-wrap' }}>{note}</p></InfoPopover> : undefined;

type WriteResult = { ok: boolean; msg?: string };
export type Act = { toggle: (g: Group | null, item: Item) => void; setVar: (k: string, v: number) => WriteResult; setModel: (m: Model) => void };

/* 开关卡片很密：切一条时只重画内容真变了的那一组，其余组直接复用上一次的结果 */
function sameItem(a: Item, b: Item): boolean {
  return a === b || (a.id === b.id && a.name === b.name && a.on === b.on && a.note === b.note && a.locked === b.locked);
}
function sameItems(a: Item[] | undefined, b: Item[] | undefined): boolean {
  if (a === b) { return true; }
  if (!a || !b || a.length !== b.length) { return false; }
  for (let i = 0; i < a.length; i++) { if (!sameItem(a[i]!, b[i]!)) { return false; } }
  return true;
}
function sameGroup(a: Group, b: Group): boolean {
  return a === b || (a.name === b.name && a.mode === b.mode && a.note === b.note && sameItems(a.items, b.items));
}
function sameVarCard(a: VarCard, b: VarCard): boolean {
  if (a === b) { return true; }
  if (a.name !== b.name || a.note !== b.note || a.fields.length !== b.fields.length) { return false; }
  for (let i = 0; i < a.fields.length; i++) {
    const x = a.fields[i]!, y = b.fields[i]!;
    if (x.kind !== y.kind || x.keys.length !== y.keys.length) { return false; }
    for (let k = 0; k < x.keys.length; k++) { if (x.keys[k] !== y.keys[k] || x.values[k] !== y.values[k]) { return false; } }
  }
  return true;
}
function sameModels(a: Model[] | undefined, b: Model[] | undefined): boolean {
  if (a === b) { return true; }
  if (!a || !b || a.length !== b.length) { return false; }
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    if (x.name !== y.name || x.label !== y.label || x.emoji !== y.emoji || !sameItems(x.items, y.items)) { return false; }
  }
  return true;
}

/** defaults：出厂开关（条目 id → 开 / 关），给了就在出厂开着的卡片上标「默认」（引导用） */
interface GroupCardsProps { g: Group; st: State; act: Act; defaults?: Record<string, boolean> | null; defaultLabel?: string }
function sameGroupCards(a: GroupCardsProps, b: GroupCardsProps): boolean {
  if (a.act !== b.act || a.defaults !== b.defaults || a.defaultLabel !== b.defaultLabel || !sameGroup(a.g, b.g)) { return false; }
  for (const i of a.g.items) { if ((a.st.on[i.id] ?? i.on) !== (b.st.on[i.id] ?? i.on)) { return false; } }
  return true;
}
function GroupCardsView({ g, st, act, defaults, defaultLabel = '默认' }: GroupCardsProps): React.JSX.Element {
  return (
    <SettingSection title={<EntryLabel name={groupLabel(g.name)} />} badge={<Badge>{g.mode === 'one' ? '单选' : '多选'}</Badge>}
      aside={<span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
        <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)' }}>{g.items.length} 项</span>
        {info(plain(g.name), g.note)}
      </span>}>
      <ChoiceGrid>
        {g.items.map((i) => <ChoiceCard key={i.id} multi={g.mode === 'any'} title={<EntryLabel name={i.name} />} selected={!!st.on[i.id]} disabled={!!i.locked}
          {...(defaults && defaults[i.id] ? { meta: defaultLabel } : {})}
          onSelect={() => act.toggle(g, i)} info={info(plain(i.name), i.note)} />)}
      </ChoiceGrid>
    </SettingSection>
  );
}
export const GroupCards = React.memo(GroupCardsView, sameGroupCards);

/** 中英文名称用两级排版。单语名称沿用普通条目规则。 */
function ModelLabel({ model }: { model: Model }): React.JSX.Element {
  const split = model.label.indexOf('/');
  if (split < 1 || split === model.label.length - 1) { return <EntryLabel name={model.name} />; }
  return (
    <span data-k-model="" title={model.label}>
      {model.emoji ? <EmojiIcon emoji={model.emoji} size="1.25em" /> : null}
      <span>{model.label.slice(0, split)}<small>{model.label.slice(split + 1)}</small></span>
    </span>
  );
}

interface ModelPickerProps { t: Tab; st: State; act: Act; withItems: boolean }
function sameModelPicker(a: ModelPickerProps, b: ModelPickerProps): boolean {
  if (a.act !== b.act || a.withItems !== b.withItems || a.st.model !== b.st.model) { return false; }
  if (a.t !== b.t && (a.t.name !== b.t.name || a.t.note !== b.t.note || !sameModels(a.t.models, b.t.models))) { return false; }
  const cur = (a.t.models || []).find((m) => m.name === a.st.model);
  if (a.withItems && cur) {
    for (const i of cur.items) { if (!!a.st.on[i.id] !== !!b.st.on[i.id]) { return false; } }
  }
  return true;
}
function ModelPickerView({ t, st, act, withItems }: ModelPickerProps): React.JSX.Element {
  const cur = (t.models || []).find((m) => m.name === st.model);
  return (
    <>
      <SettingSection title={<EntryLabel name={t.name} />} badge={<Badge>单选</Badge>} aside={info('模型切换', t.note)}>
        <ChoiceGrid>
          {(t.models || []).map((m) => <ChoiceCard key={m.name} title={<ModelLabel model={m} />} selected={m.name === st.model} onSelect={() => act.setModel(m)} />)}
        </ChoiceGrid>
      </SettingSection>
      {withItems && cur ? (
        <SettingSection title={<EntryLabel name={cur.emoji + ' ' + cur.label + ' 专属条目'} />} badge={<Badge>多选</Badge>}>
          <ChoiceGrid>
            {cur.items.map((i) => <ChoiceCard key={i.id} multi title={<EntryLabel name={i.name} />} selected={!!st.on[i.id]} disabled={!!i.locked} onSelect={() => act.toggle(null, i)} info={info(plain(i.name), i.note)} />)}
          </ChoiceGrid>
        </SettingSection>
      ) : null}
    </>
  );
}
export const ModelPicker = React.memo(ModelPickerView, sameModelPicker);

/** 数字框：打字时只改草稿，失焦或回车才写回（真实预设每次写回都要存盘） */
function VarInput({ value, onCommit, label }: { value: number | undefined; onCommit: (v: number) => WriteResult; label: string }): React.JSX.Element {
  const [draft, setDraft] = React.useState(String(value ?? ''));
  const editing = React.useRef(false);
  React.useEffect(() => { if (!editing.current) { setDraft(String(value ?? '')); } }, [value]);
  const [result, setResult] = React.useState<WriteResult | null>(null);
  React.useEffect(() => {
    if (!result?.ok) { return; }
    const timer = window.setTimeout(() => setResult(null), 2200);
    return () => window.clearTimeout(timer);
  }, [result]);
  const commit = (): void => {
    editing.current = false;
    const n = Number(draft);
    if (!draft.trim() || !Number.isSafeInteger(n) || n < 0) {
      setResult({ ok: false, msg: '请输入非负整数' }); return;
    }
    if (n === value) { setDraft(String(value)); setResult(null); return; }
    const saved = onCommit(n);
    setResult(saved);
    if (saved.ok) { setDraft(String(n)); }
  };
  return <>
    <TextField type="number" min={0} inputMode="numeric" invalid={!!result && !result.ok} value={draft} aria-label={label}
      onFocus={() => { editing.current = true; }} onBlur={commit}
      onChange={(e) => { setResult(null); setDraft(e.target.value); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur(); } }} />
    {result ? <span role="status" style={{ display: 'block', overflowWrap: 'anywhere', fontSize: 'var(--k-fs-xs)', color: result.ok ? 'var(--k-on-muted)' : 'var(--k-danger)' }}>
      {result.ok ? '已保存' : result.msg || '保存失败，请重试'}
    </span> : null}
  </>;
}

interface VarFieldsProps { v: VarCard; st: State; act: Act }
function sameVarFields(a: VarFieldsProps, b: VarFieldsProps): boolean {
  if (a.act !== b.act || !sameVarCard(a.v, b.v)) { return false; }
  for (const f of a.v.fields) { for (const k of f.keys) { if (a.st.vars[k] !== b.st.vars[k]) { return false; } } }
  return true;
}
function VarFieldsView({ v, st, act }: VarFieldsProps): React.JSX.Element {
  return (
    <SettingSection title={<EntryLabel name={v.name} />} aside={info(plain(v.name), v.note)}>
      {v.fields.map((f) => (
        <div key={f.keys.join()} data-k-single-number={v.fields.length === 1 && f.keys.length === 1 ? '' : undefined} style={{ display: 'flex', alignItems: 'start', gap: 10, flexWrap: 'wrap', maxWidth: '100%' }}>
          {f.keys.map((k, n) => (
            <label key={k} style={{ flex: f.kind === 'range' ? '1 1 120px' : 'none', maxWidth: 154, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {f.kind === 'range' ? <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)' }}>{n === 0 ? '最少' : '最多'}</span> : null}
              <span style={{ width: 112, minWidth: 0 }}><VarInput value={st.vars[k]} onCommit={(x) => act.setVar(k, x)} label={plain(v.name) + (f.kind === 'range' ? (n === 0 ? ' 最少' : ' 最多') : '')} /></span>
            </label>
          ))}
        </div>
      ))}
    </SettingSection>
  );
}
export const VarFields = React.memo(VarFieldsView, sameVarFields);

/* ───────── 自定义文风（预设设置「写作指导」页与引导共用；旧版 _custom-style-ui.js 的功能与文案） ─────────
 * 规矩照旧：改动先攒着（待保存 / 待删除），点「保存」才一次写进预设；保存前可以撤销单条。
 * 分组只能选「写作指导」里已有的组；组是单选时提示「同组只能开启一条」。 */
export interface CustomStyle { id: string; name: string; group: string; content: string; status: 'saved' | 'pending' | 'doomed' }

export function CustomStyles({ groups, initial: init, copy: C, onSave }: {
  groups: Group[]; initial: CustomStyle[]; copy: Record<string, string>;
  /** 保存：可以返回写入结果（Promise 也行）；ok 为 false 时保留未保存的改动并显示 msg */
  onSave: (list: CustomStyle[]) => void | { ok: boolean; msg?: string } | Promise<{ ok: boolean; msg?: string }>;
}): React.JSX.Element {
  const [list, setList] = React.useState<CustomStyle[]>(init);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [edit, setEdit] = React.useState<CustomStyle | null>(null);
  const dirty = list.some((s) => s.status !== 'saved');
  const g = (name: string): Group | undefined => groups.find((x) => x.name === name);
  const modeTag = (name: string): string => (g(name)?.mode === 'one' ? C['modeSingle']! : C['modeAny']!);
  return (
    <SettingSection title={C['sectionTitle']} badge={dirty ? <Badge tone="warning">{C['unsaved']}</Badge> : <Badge>{list.filter((s) => s.status !== 'doomed').length} 条</Badge>}
      aside={<span style={{ display: 'inline-flex', gap: 8 }}>
        <Button size="sm" onClick={() => setEdit({ id: 'n' + Date.now(), name: '', group: groups[0]?.name || '', content: '', status: 'pending' })}>{C['addBtn']}</Button>
        <Button size="sm" variant="primary" disabled={!dirty || busy} busy={busy} onClick={() => {
          const next = list.filter((s) => s.status !== 'doomed').map((s) => ({ ...s, status: 'saved' as const }));
          const r = onSave(next);
          if (!r) { setList(next); return; }
          setBusy(true); setErr('');
          Promise.resolve(r).then((x) => { setBusy(false); if (x.ok) { setList(next); } else { setErr(x.msg || C['errGeneric'] || ''); } }, (e: unknown) => { setBusy(false); setErr(String(e)); });
        }}>{C['saveBtn']}</Button>
      </span>}>
      <p style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)' }}>{C['intro']}</p>
      {err ? <p role="alert" style={{ color: 'var(--k-danger)', fontSize: 'var(--k-fs-sm)' }}>{err}</p> : null}
      {list.length ? (
        <div style={{ display: 'grid', gap: 'var(--k-space-2)' }}>
          {list.map((s) => (
            <div key={s.id} data-k-level="surface-2" style={{ display: 'grid', gap: 4, padding: 'var(--k-space-3)', borderRadius: 'var(--k-r-md)', opacity: s.status === 'doomed' ? 0.75 : 1 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <strong style={{ textDecoration: s.status === 'doomed' ? 'line-through' : 'none' }}>{s.name}</strong>
                <Badge>{groupLabel(s.group)} · {modeTag(s.group)}</Badge>
                {s.status === 'pending' ? <Badge tone="info">{C['pendingTag']}</Badge> : s.status === 'doomed' ? <Badge tone="danger">{C['doomedTag']}</Badge> : null}
                {!g(s.group) ? <Badge tone="warning">{C['orphanTag']}</Badge> : null}
                <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
                  {s.status === 'doomed'
                    ? <Button size="sm" variant="ghost" onClick={() => setList(list.map((x) => (x.id === s.id ? { ...x, status: 'saved' } : x)))}>{C['undoBtn']}</Button>
                    : <>
                      <Button size="sm" variant="ghost" onClick={() => setEdit(s)}>{C['editBtn']}</Button>
                      <Button size="sm" variant="ghost" onClick={() => setList(s.status === 'pending' && !init.some((x) => x.id === s.id) ? list.filter((x) => x.id !== s.id) : list.map((x) => (x.id === s.id ? { ...x, status: 'doomed' } : x)))}>{C['delBtn']}</Button>
                    </>}
                </span>
              </div>
              <p style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)', overflowWrap: 'anywhere' }}>{s.content}</p>
            </div>
          ))}
        </div>
      ) : <p style={{ color: 'var(--k-on-muted)' }}>{C['empty']}</p>}
      <Dialog open={!!edit} onOpenChange={(o) => { if (!o) { setEdit(null); } }} title={edit && list.some((x) => x.id === edit.id) ? (C["editBtn"] || "") + "：" + edit.name : (C["addBtn"] || "") + (C["sectionTitle"] || "")} size="md"
        footer={<><Button variant="ghost" onClick={() => setEdit(null)}>{C['cancelBtn']}</Button>
          <Button variant="primary" disabled={!edit || !edit.name.trim()} onClick={() => {
            const e = edit!; const item = { ...e, name: e.name.trim(), status: 'pending' as const };
            setList(list.some((x) => x.id === e.id) ? list.map((x) => (x.id === e.id ? item : x)) : [...list, item]); setEdit(null);
          }}>{C['okBtn']}</Button></>}>
        {edit ? (
          <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
            <Field label={C['nameLabel']}><TextField placeholder={C['namePlaceholder']} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label={C['groupLabel']} hint={g(edit.group)?.mode === 'one' ? C['modeNoteSingle'] : C['modeNoteAny']}>
              <Select options={groups.map((x) => ({ value: x.name, label: groupLabel(x.name) + ' · ' + (x.mode === 'one' ? C['modeSingle'] : C['modeAny']) }))} value={edit.group} onValueChange={(v) => setEdit({ ...edit, group: v })} />
            </Field>
            <Field label={C['contentLabel']}><TextArea rows={6} placeholder={C['contentPlaceholder']} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} /></Field>
          </div>
        ) : null}
      </Dialog>
    </SettingSection>
  );
}
