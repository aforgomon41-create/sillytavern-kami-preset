/**
 * 工具箱与变量中心共用的模型配置与提示词编辑组件。
 */
import * as React from 'react';
import CC from '../../../design/copy/compress-copy.polished.json';
import {
  Badge, Button, CollapseCard, Field, InfoPopover, Segmented, Select, SettingSection, TextArea, TextField
} from '../ds';
import type { LlmApi } from './toolbox-types';

const EXTRA = {
  model: {
    pickModelLabel: '选择模型', pickLabel: '连接配置', pickCurrent: '当前连接', pickNone: '酒馆中没有已保存的对话补全连接配置',
    pickHint: '可直接选用酒馆已保存的连接配置，无需重复填写接口参数。',
    pickProxyNote: '使用酒馆代理的配置可能无法读取其内置密钥。若总结失败，请切换至自定义接口手动填写密钥。'
  },
  prompts: { roleLabel: '角色', tplLabel: '提示词模板', tplNamePh: '模板名称', tplSaveAs: '存为新模板', tplDel: '删除当前模板', tplHint: '切换模板会替换提示词内容与结构，保存后可随时切换不同总结风格。' },
  blocks: {
    blockTag: '块', lbNone: '（当前聊天未绑定世界书）', errHint: '压缩数据读取异常：{err}',
    errFix: '可点击顶部「清除压缩数据」重置当前聊天的压缩记录。已被隐藏的楼层不会受影响。',
    pendingTag: '待重新生成', orphanBtn: '重新纳入大总结', suspectTag: '疑似失败内容', refresh: '刷新', refreshTip: '重新读取世界书，同步手动修改的内容'
  }
};

export type Copy = typeof CC & { model: typeof CC.model & typeof EXTRA.model; prompts: typeof CC.prompts & typeof EXTRA.prompts; blocks: typeof CC.blocks & typeof EXTRA.blocks };

export function mergeCopy(live: unknown): Copy {
  const out: Record<string, unknown> = {};
  const a = CC as unknown as Record<string, unknown>, b = EXTRA as unknown as Record<string, unknown>, c = (live && typeof live === 'object' ? live : {}) as Record<string, unknown>;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(c)])) {
    const parts = [a[k], b[k], c[k]];
    if (parts.some((p) => p && typeof p === 'object' && !Array.isArray(p))) { out[k] = Object.assign({}, ...parts.filter((p) => p && typeof p === 'object')); }
    else { out[k] = c[k] ?? b[k] ?? a[k]; }
  }
  return out as Copy;
}

export const CopyCtx = React.createContext<Copy>(mergeCopy(null));

const info = (label: string, text: string): React.ReactNode => <InfoPopover label={'关于「' + label + '」'}><p>{text}</p></InfoPopover>;
const Note = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <p style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)' }}>{children}</p>
);
const Row = ({ children }: { children: React.ReactNode }): React.JSX.Element => <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>;
const Grid2 = ({ children }: { children: React.ReactNode }): React.JSX.Element => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 'var(--k-gap-group)' }}>{children}</div>;
function swallow(p: unknown): void { Promise.resolve(p).catch(() => undefined); }

export function CommitText({ value, onCommit, label, type, placeholder, multiline, rows, width, readOnly, inputMode }: {
  value: string; onCommit: (v: string) => void; label: string; type?: string; placeholder?: string; multiline?: boolean; rows?: number; width?: number | string; readOnly?: boolean; inputMode?: 'numeric' | 'text';
}): React.JSX.Element {
  const [draft, setDraft] = React.useState(value);
  const editing = React.useRef(false);
  React.useEffect(() => { if (!editing.current) { setDraft(value); } }, [value]);
  const commit = (): void => { editing.current = false; if (draft !== value) { onCommit(draft); } };
  const common = {
    'aria-label': label, value: draft, ...(placeholder ? { placeholder } : {}), ...(readOnly ? { readOnly } : {}),
    onFocus: () => { editing.current = true; },
    onBlur: commit
  };
  const el = multiline
    ? <TextArea {...common} rows={rows || 4} onChange={(e) => setDraft(e.target.value)} />
    : <TextField {...common} {...(type ? { type } : {})} {...(inputMode ? { inputMode } : {})} autoComplete="off"
      onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); } }} />;
  return width !== undefined ? <span style={{ display: 'block', width, maxWidth: '100%' }}>{el}</span> : el;
}

export function CommitNum({ value, onCommit, label, width = 120 }: { value: number; onCommit: (v: number) => void; label: string; width?: number }): React.JSX.Element {
  return <CommitText label={label} type="number" inputMode="numeric" width={width} value={Number.isFinite(value) ? String(value) : ''}
    onCommit={(v) => { if (v.trim() !== '') { onCommit(Number(v)); } }} />;
}

const CURRENT = '__current';
export function ModelConfig({ api, title, note, hint }: { api: LlmApi; title?: string; note?: string; hint?: string }): React.JSX.Element {
  const C = React.useContext(CopyCtx);
  const s = api.get();
  const [name, setName] = React.useState('');
  const c = s.current;
  const t = title || C.model.section;
  return (
    <SettingSection title={t} aside={info(t, note || C.model.note)} {...(s.shared ? { badge: <Badge tone="info">共享副模型池</Badge> } : {})}>
      <Segmented label={t} options={[{ value: 'tavern', label: C.model.tavern }, { value: 'custom', label: C.model.custom }]} value={s.mode} onValueChange={(v) => api.mode(v as 'tavern' | 'custom')} />
      {s.mode === 'tavern' ? (
        <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
          <Field label={C.model.pickLabel} hint={C.model.pickHint}>
            <Select options={[{ value: CURRENT, label: C.model.pickCurrent }, ...s.profiles.map((p) => ({ value: p.name, label: p.name + (p.model ? '（' + p.model + '）' : '') }))]}
              value={s.pick || CURRENT} onValueChange={(v) => api.pick(v === CURRENT ? '' : v)} />
          </Field>
          {!s.profiles.length ? <Note>{C.model.pickNone}</Note> : null}
          <Note>{C.model.pickProxyNote}</Note>
        </div>
      ) : c ? (
        <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
          <Grid2>
            <Field label={C.model.cfgLabel}>
              <Select options={s.configs.map((x) => ({ value: x, label: x || C.model.noCfgName }))} value={c.name} onValueChange={(v) => api.selectConfig(v)} />
            </Field>
            <Field label={C.model.sourceLabel} hint={C.model.sourceHint}>
              <Select options={C.model.sources.map((x) => ({ value: x.v, label: x.n }))} value={c.source} onValueChange={(v) => api.input('source', v)} />
            </Field>
          </Grid2>
          <Field label={C.model.apiUrlLabel} hint={C.model.apiUrlHint}><CommitText label={C.model.apiUrlLabel} type="url" placeholder="https://…/v1" value={c.apiurl} onCommit={(v) => api.input('apiurl', v)} /></Field>
          <Field label={C.model.keyLabel} hint={C.model.keyHint}><CommitText label={C.model.keyLabel} type="password" value={c.key} onCommit={(v) => api.input('key', v)} /></Field>
          <Field label={C.model.modelLabel} hint={C.model.modelHint}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ flex: '1 1 160px', minWidth: 0 }}><CommitText label={C.model.modelLabel} value={c.model} onCommit={(v) => api.input('model', v)} /></span>
              <Button busy={s.fetching} disabled={s.fetching} onClick={() => swallow(api.fetchModels())}>{s.fetching ? C.model.fetching : C.model.fetchModels}</Button>
            </div>
          </Field>
          {s.models ? (
            <Field label={C.model.pickModelLabel}>
              <Select options={s.models.map((m) => ({ value: m, label: m }))} value={s.models.includes(c.model) ? c.model : ''} placeholder={C.model.fetchPick} onValueChange={(v) => api.input('model', v)} />
            </Field>
          ) : null}
          <Row>
            <span style={{ width: 160 }}><TextField size="sm" placeholder={C.model.namePh} aria-label={C.model.namePh} value={name} onChange={(e) => setName(e.target.value)} /></span>
            <Button size="sm" onClick={() => { api.saveConfig(name); if (name.trim()) { setName(''); } }}>{C.model.saveAs}</Button>
            <Button size="sm" variant="ghost" onClick={() => api.deleteConfig()}>{C.model.delBtn}</Button>
          </Row>
          <Note>{hint || C.model.customHint}</Note>
        </div>
      ) : null}
    </SettingSection>
  );
}

const ROLE_KEYS = ['system', 'user', 'assistant'] as const;
function PromptList({ api, list, title }: { api: LlmApi; list: 'head' | 'tail'; title: string }): React.JSX.Element {
  const C = React.useContext(CopyCtx);
  const roles = [{ value: 'system', label: C.prompts.roleSystem }, { value: 'user', label: C.prompts.roleUser }, { value: 'assistant', label: C.prompts.roleChar }];
  const items = api.get().prompts[list];
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <Row><strong>{title}</strong><Badge>{items.length} 条</Badge></Row>
      {items.map((e, i) => (
        <div key={i} style={{ display: 'grid', gap: 6 }}>
          <Row>
            <span style={{ width: 120 }}><Select aria-label={title + ' 第 ' + (i + 1) + ' 条' + C.prompts.roleLabel} size="sm" options={roles} value={e.role} onValueChange={(v) => api.prompt(list, i, 'role', v)} /></span>
            <Button size="sm" variant="ghost" onClick={() => api.removePrompt(list, i)}>{C.prompts.removeEntry}</Button>
          </Row>
          <CommitText multiline rows={3} label={title + ' 第 ' + (i + 1) + ' 条内容'} value={e.content} onCommit={(v) => api.prompt(list, i, 'content', v)} />
        </div>
      ))}
      <div><Button size="sm" onClick={() => api.addPrompt(list)}>{C.prompts.addEntry}</Button></div>
    </div>
  );
}

export function PromptEditor({ api, title, hint, taskLabel, persistKey }: { api: LlmApi; title?: string; hint?: string; taskLabel?: string; persistKey?: string }): React.JSX.Element {
  const C = React.useContext(CopyCtx);
  const s = api.get();
  const [name, setName] = React.useState('');
  const roles = [{ value: 'system', label: C.prompts.roleSystem }, { value: 'user', label: C.prompts.roleUser }, { value: 'assistant', label: C.prompts.roleChar }];
  const task = taskLabel || C.prompts.task;
  return (
    <CollapseCard title={title || C.prompts.section} meta="高级" {...(persistKey ? { persistKey } : {})}>
      <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
        <Note>{hint || C.prompts.hint}</Note>
        <Field label={C.prompts.tplLabel} hint={C.prompts.tplHint}>
          <Select options={s.templates.map((x) => ({ value: x, label: x }))} value={s.template} onValueChange={(v) => api.switchTemplate(v)} />
        </Field>
        <Row>
          <span style={{ width: 160 }}><TextField size="sm" placeholder={C.prompts.tplNamePh} aria-label={C.prompts.tplNamePh} value={name} onChange={(e) => setName(e.target.value)} /></span>
          <Button size="sm" onClick={() => { api.saveTemplate(name); if (name.trim()) { setName(''); } }}>{C.prompts.tplSaveAs}</Button>
          <Button size="sm" variant="ghost" onClick={() => api.deleteTemplate()}>{C.prompts.tplDel}</Button>
        </Row>
        <PromptList api={api} list="head" title={C.prompts.head} />
        <div style={{ display: 'grid', gap: 6 }}>
          <Row>
            <strong>{task}</strong>
            <span style={{ width: 120 }}><Select aria-label={task + C.prompts.roleLabel} size="sm" options={roles} value={ROLE_KEYS.includes(s.prompts.taskRole) ? s.prompts.taskRole : 'system'} onValueChange={(v) => api.prompt('task', 0, 'role', v)} /></span>
            <Button size="sm" variant="ghost" onClick={() => api.resetTask()}>{C.prompts.reset}</Button>
          </Row>
          <CommitText multiline rows={5} label={task} value={s.prompts.task} onCommit={(v) => api.prompt('task', 0, 'content', v)} />
        </div>
        <PromptList api={api} list="tail" title={C.prompts.tail} />
      </div>
    </CollapseCard>
  );
}
