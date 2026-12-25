/**
 * 「🧬 变量」统一面板（5 页签）：
 *   ① overview（总览）：SOLVE 状态、四大模块三态切换、共享协议联动、引擎高级设置
 *   ② postproc（二次处理）：统一副模型后处理中心（合并所有 postproc 模块）
 *   ③ characters（角色档案）：搜索筛选、在场徽章、叙事字段与带 _round 戳经历日志 CRUD
 *   ④ world（暗线与场景）：暗线时钟 CRUD 与推进 + 12 字段场景时钟 + 在场角色（refs）多选
 *   ⑤ debug（历史与调试）：L1/L2 反馈、上下文实时预览、算子预演沙盒、提交历史/差异/撤销/重建
 */
import * as React from 'react';
import {
  Badge, Button, CollapseCard, Dialog, Empty, Field, Panel, Segmented, Select, SettingRow, SettingSection,
  Switch, Tabs, TextArea, TextField, Toast, ICONS, usePanelLayout, usePersistedTab
} from '../ds';
import { CopyCtx, ModelConfig, mergeCopy } from './llm-config';
import { PostProcPanel } from './postproc-panel';
import type { Live } from './toolbox-types';
import type {
  VarModuleId, VarModuleMode, VarsCharEntry, VarsCommitItem, VarsHubBridge, VarsSceneState, VarsThreadEntry
} from './vars-types';

const Row = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>
);
const Stack = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-section)' }}>{children}</div>
);
const CardStack = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-group)' }}>{children}</div>
);
const Grid2 = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 8 }}>{children}</div>
);
const Note = ({ children, tone }: { children: React.ReactNode; tone?: 'danger' | 'warning' }): React.JSX.Element => (
  <p style={{ color: tone ? 'var(--k-' + tone + ')' : 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)', margin: 0, lineHeight: 1.5 }}>{children}</p>
);

function useLive(src: Live | null | undefined): number {
  const sub = React.useCallback((fn: () => void) => (src ? src.subscribe(fn) : () => undefined), [src]);
  return React.useSyncExternalStore(sub, () => (src ? src.version() : 0));
}

function tabLabel(icon: string, text: string): React.ReactNode {
  const I = ICONS[icon];
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{I ? <I width="1.05em" height="1.05em" strokeWidth={1.75} aria-hidden="true" /> : null}{text}</span>;
}

const MODULE_META: Array<{ id: VarModuleId; title: string; desc: string; note: Record<VarModuleMode, string> }> = [
  {
    id: 'characters',
    title: '👥 角色档案',
    desc: '维护叙事角色卡（身份/性格/关系/经历日志）与在场关联',
    note: { off: 'SOLVE 原生模块休眠，停用预设直出与二次处理', inline: '随主模型 <kami_vars> 直出（自动启用共享算子协议与伴生思考）', postproc: '并入统一二次处理请求，由副模型维护' }
  },
  {
    id: 'threads',
    title: '⏳ 暗线时钟',
    desc: '维护世界暗线、推进格数（maxDelta 限幅）与触发后果',
    note: { off: 'SOLVE 原生模块休眠，停用预设直出与二次处理', inline: '随主模型 <kami_vars> 直出（自动启用共享算子协议与伴生思考）', postproc: '并入统一二次处理请求，由副模型推进' }
  },
  {
    id: 'scene',
    title: '🕰️ 场景时钟',
    desc: '维护时间/地点/天气/温度与在场角色列表（联动 refs 级联清理）',
    note: { off: 'SOLVE 原生模块休眠，关闭时计与全屏天气', inline: '随主模型 <scene_state> 直出（可含「在场」第 13 键）', postproc: '并入统一二次处理请求，写回楼层场景并驱动时计与天气' }
  },
  {
    id: 'illustration',
    title: '🎨 插图与衣柜',
    desc: '维护角色视觉外貌、共享衣柜与楼层插图分镜',
    note: { off: 'SOLVE 视觉模块休眠，停用直出与二次插图', inline: '开启预设「🎨 文生图」直出标签', postproc: '并入统一二次处理请求，由副模型维护衣柜与插图' }
  }
];

const NARR_FIELDS: Array<{ key: string; label: string; multi?: boolean }> = [
  { key: 'role', label: '定位/身份' },
  { key: 'tier', label: '阶层/重要度' },
  { key: 'status', label: '当前状态' },
  { key: 'ageGender', label: '年龄/性别' },
  { key: 'appearanceText', label: '外貌文字简述', multi: true },
  { key: 'personality', label: '性格特质', multi: true },
  { key: 'background', label: '背景经历', multi: true },
  { key: 'relationships', label: '关系网', multi: true },
  { key: 'speech', label: '语言风格' },
  { key: 'motivation', label: '动机目标' },
  { key: 'nsfwModel', label: '亲密倾向/定位' },
  { key: 'nsfwTraits', label: '亲密特征', multi: true }
];

const SCENE_FIELDS: Array<{ key: keyof Omit<VarsSceneState, 'present'>; label: string }> = [
  { key: 'calendar', label: '历法' }, { key: 'year', label: '年' }, { key: 'month', label: '月' },
  { key: 'day', label: '日' }, { key: 'weekday', label: '星期' }, { key: 'festival', label: '节日' },
  { key: 'hour', label: '时' }, { key: 'minute', label: '分' }, { key: 'region', label: '区域' },
  { key: 'place', label: '地点' }, { key: 'weather', label: '天气' }, { key: 'temperature', label: '温度' }
];

/* ───────── Tab 1：总览 ───────── */
function OverviewTab({ api, notify, onJumpPostProc }: { api: VarsHubBridge; notify: (m: string) => void; onJumpPostProc: () => void }): React.JSX.Element {
  const st = api.status();
  const modes = api.getModes();
  const inlineMods = api.getInlineSolveModules();
  const postMods = api.getPostProcEnabledModules();
  const settings = api.getSettings() as { maxDelta?: Record<string, { value?: number; default?: number }>; lists?: Record<string, { max?: number; warn?: number; label?: string }> } | null;
  const maxDeltaEntry = settings?.maxDelta?.['threads.*.progress'];
  const [deltaDraft, setDeltaDraft] = React.useState(String(maxDeltaEntry?.value ?? maxDeltaEntry?.default ?? 2));
  const [sourceDraft, setSourceDraft] = React.useState(api.getSolveCustomSource());
  const [rebuildOpen, setRebuildOpen] = React.useState(false);

  React.useEffect(() => { setDeltaDraft(String(maxDeltaEntry?.value ?? maxDeltaEntry?.default ?? 2)); }, [maxDeltaEntry?.value, maxDeltaEntry?.default]);
  React.useEffect(() => { setSourceDraft(api.getSolveCustomSource()); }, [api]);

  const statusTone = st.dirty ? 'danger' : st.ready ? 'success' : 'warning';
  const statusText = st.dirty ? '历史分叉' : st.ready ? '已就绪' : (st.phase === 'loading' ? '连接中…' : '离线');
  const External = ICONS['external-link'];

  return (
    <Stack>
      <SettingSection
        title="SOLVE 状态引擎"
        badge={<Badge tone={statusTone}>{statusText}</Badge>}
        aside={
          <Row>
            <Button size="sm" onClick={() => { void api.reconnect().then((ok) => notify(ok ? 'SOLVE 已连接' : 'SOLVE 连接失败')); }}>重连</Button>
            <Button size="sm" variant="ghost" disabled={!st.ready} onClick={() => setRebuildOpen(true)}>重建历史</Button>
          </Row>
        }>
        <Row>
          <Badge>{(st.defId || 'kami-state-v2') + ' · Schema v' + (st.schemaVersion ?? 4)}</Badge>
          <Badge tone="info">{'Round #' + (st.round ?? api.getRound())}</Badge>
          <Badge>{'角色 ' + (st.characterCount ?? 0)}</Badge>
          <Badge>{'暗线 ' + (st.threadCount ?? 0)}</Badge>
          <Badge>{'衣柜 ' + (st.outfitCount ?? 0)}</Badge>
        </Row>
        {st.error ? <Note tone={st.dirty ? 'danger' : 'warning'}>{st.error}</Note> : null}
      </SettingSection>

      <SettingSection
        title="四大模块三态开关"
        badge={<Badge tone="accent">{'直出算子 ' + inlineMods.length + ' · 二次处理 ' + postMods.length}</Badge>}>
        <CardStack>
          <div style={{ padding: '7px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', borderLeft: '3px solid var(--k-accent)', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', lineHeight: 1.55 }}>
            共享条目 <strong>🧬 SOLVE算子说明</strong>：{inlineMods.length > 0 ? <Badge tone="success">已自动开启</Badge> : <Badge>已自动关闭（零 Token）</Badge>}
            {'　'}处于「二次处理」的模块将合并为 1 次副模型请求
            {postMods.length > 0 ? <>{' '}<Button size="sm" variant="ghost" onClick={onJumpPostProc}>去二次处理</Button></> : null}
          </div>
          {MODULE_META.map((mod) => {
            const curMode = modes[mod.id] || 'off';
            return (
              <div key={mod.id} style={{ display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                <Row>
                  <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{mod.title}</strong>
                  {mod.id === 'illustration' && api.openImagePanel ? (
                    <Button size="sm" variant="ghost" onClick={() => api.openImagePanel?.('overview')}>
                      生图设置 {External ? <External width={12} height={12} aria-hidden="true" /> : null}
                    </Button>
                  ) : null}
                  <span style={{ marginLeft: 'auto' }}>
                    <Segmented
                      size="sm"
                      label={mod.title + ' 运行模式'}
                      value={curMode}
                      options={[
                        { value: 'off', label: '关闭' },
                        { value: 'inline', label: '直出' },
                        { value: 'postproc', label: '二次处理' }
                      ]}
                      onValueChange={(v) => {
                        const res = api.setModuleMode(mod.id, v as VarModuleMode);
                        if (!res.ok) { notify(res.msg || '切换失败'); }
                        else { notify(mod.title + ' 已切换为「' + (v === 'off' ? '关闭' : v === 'inline' ? '随正文直出' : '二次处理') + '」'); }
                      }}
                    />
                  </span>
                </Row>
                <Note>{mod.note[curMode]}</Note>
              </div>
            );
          })}
        </CardStack>
      </SettingSection>

      <CollapseCard title="SOLVE 引擎高级设置" persistKey="vars:overview:advanced" meta="maxDelta / 源地址" defaultOpen={false}>
        <CardStack>
          <SettingRow
            label="暗线单次推进上限（maxDelta）"
            description="限制 threads.*.progress 单回合最大变化幅度（L2 自动截断）"
            control={
              <Row>
                <span style={{ width: 72 }}>
                  <TextField size="sm" type="number" min={1} max={8} aria-label="暗线单次推进上限" value={deltaDraft} onChange={(e) => setDeltaDraft(e.target.value)} />
                </span>
                <Button size="sm" disabled={!st.ready} onClick={() => {
                  const n = Math.max(1, Math.min(8, Math.round(Number(deltaDraft) || 2)));
                  void api.setSettings({ maxDelta: { 'threads.*.progress': n } }).then(() => notify('已更新 maxDelta = ' + n), (e: unknown) => notify('保存失败：' + String(e)));
                }}>应用</Button>
              </Row>
            }
          />
          {settings?.lists ? (
            <div style={{ display: 'grid', gap: 4 }}>
              <Note>原生列表上限（只读）：</Note>
              <Row>
                {Object.entries(settings.lists).map(([k, v]) => (
                  <Badge key={k}>{(v.label || k) + '：' + (v.warn !== undefined ? '警' + v.warn + '/' : '') + '限' + (v.max ?? '-')}</Badge>
                ))}
              </Row>
            </div>
          ) : null}
          <SettingRow
            label="强制注入叙事状态"
            help="即使所有叙事模块关闭，也继续向主模型注入已有 <kami_state format=toon>"
            control={<Switch size="sm" checked={api.getForceInjectNarrative()} onCheckedChange={(v) => { api.setForceInjectNarrative(v); notify(v ? '已开启强制注入' : '已关闭强制注入'); }} />}
          />
          <Field label="SOLVE 微内核自定义源地址" hint="留空使用内置 jsDelivr / GitHub Pages 源（刷新页面生效）。">
            <Row>
              <span style={{ flex: 1, minWidth: 180 }}>
                <TextField size="sm" type="url" placeholder="留空使用默认源" value={sourceDraft} onChange={(e) => setSourceDraft(e.target.value)} />
              </span>
              <Button size="sm" onClick={() => { api.setSolveCustomSource(sourceDraft); notify('已保存微内核源地址'); }}>保存</Button>
            </Row>
          </Field>
        </CardStack>
      </CollapseCard>

      {rebuildOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setRebuildOpen(false); } }} title="重建 SOLVE 归档" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setRebuildOpen(false)}>取消</Button>
            <Button size="sm" variant="danger" onClick={() => {
              setRebuildOpen(false);
              void api.rebuild().then(() => notify('已触发重建历史归档'), (e: unknown) => notify('重建失败：' + String(e)));
            }}>确认重建</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)', lineHeight: 1.6 }}>
            将按当前聊天记录重新构建 SOLVE 提交历史与状态快照。仅在发生历史分叉或归档异常时使用。
          </p>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── Tab 3：角色档案 ───────── */
function CharactersTab({ api, notify }: { api: VarsHubBridge; notify: (m: string) => void }): React.JSX.Element {
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState<'all' | 'narr' | 'vis'>('all');
  const [editing, setEditing] = React.useState<{ isNew: boolean; id: string; name: string; narrative: Record<string, unknown>; visual: Record<string, unknown> | null; log: Array<{ round?: number; text: string }> } | null>(null);
  const [delTarget, setDelTarget] = React.useState<VarsCharEntry | null>(null);
  const [newLogText, setNewLogText] = React.useState('');

  const chars = api.characters.list();
  const presentSet = new Set(api.scene.getCurrent()?.present || []);
  const q = query.trim().toLowerCase();
  const filtered = chars.filter((c) => {
    if (filter === 'narr' && !c.narrative) { return false; }
    if (filter === 'vis' && !c.visual) { return false; }
    if (!q) { return true; }
    return c.id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || String(c.narrative?.role || '').toLowerCase().includes(q);
  });

  const openEdit = (c?: VarsCharEntry): void => {
    if (!c) {
      setEditing({ isNew: true, id: '', name: '', narrative: { tier: '配角' }, visual: null, log: [] });
    } else {
      const n = c.narrative ? { ...c.narrative } : {};
      const rawLog = Array.isArray(n.log) ? n.log : [];
      const log = rawLog.map((x) => {
        if (x && typeof x === 'object') {
          const obj = x as Record<string, unknown>;
          const round = typeof obj.round === 'number' ? obj.round : (typeof obj._round === 'number' ? obj._round : undefined);
          const text = typeof obj.text === 'string' && obj.text.trim()
            ? obj.text.trim()
            : [String(obj.event || '').trim(), String(obj.note || '').trim()].filter(Boolean).join(' — ');
          return { text, ...(round !== undefined ? { round } : {}) };
        }
        return { text: String(x || '').trim() };
      }).filter((it) => it.text);
      setEditing({ isNew: false, id: c.id, name: c.name || c.id, narrative: n, visual: c.visual, log });
    }
    setNewLogText('');
  };

  const saveEdit = (): void => {
    if (!editing) { return; }
    const id = editing.id.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { notify('请填写有效的角色 ID'); return; }
    const curRound = api.getRound();
    const narr: Record<string, unknown> = {
      ...editing.narrative,
      log: editing.log.filter((l) => l.text.trim()).map((l) => ({ round: l.round ?? curRound, text: l.text.trim() }))
    };
    void api.characters.upsert(id, narr, editing.visual, { name: editing.name.trim() || id })
      .then(() => { setEditing(null); notify('已保存角色「' + (editing.name.trim() || id) + '」'); }, (e: unknown) => notify('保存失败：' + String(e)));
  };

  const External = ICONS['external-link'];
  return (
    <Stack>
      <SettingSection
        title={'角色档案（' + filtered.length + '/' + chars.length + '）'}
        aside={
          <Row>
            {api.openImagePanel ? (
              <Button size="sm" variant="ghost" onClick={() => api.openImagePanel?.('characters')}>
                视觉/衣柜编辑 {External ? <External width={12} height={12} aria-hidden="true" /> : null}
              </Button>
            ) : null}
            <Button size="sm" variant="primary" disabled={!api.status().ready} onClick={() => openEdit()}>新增角色</Button>
          </Row>
        }>
        <Row>
          <span style={{ flex: '1 1 180px', minWidth: 0 }}>
            <TextField size="sm" placeholder="搜索 ID / 名称 / 定位…" aria-label="搜索角色" value={query} onChange={(e) => setQuery(e.target.value)} />
          </span>
          <Segmented size="sm" label="角色域筛选" value={filter} onValueChange={(v) => setFilter(v as 'all' | 'narr' | 'vis')} options={[
            { value: 'all', label: '全部' }, { value: 'narr', label: '含叙事' }, { value: 'vis', label: '含视觉' }
          ]} />
        </Row>
        {!filtered.length ? (
          <Empty title="暂无匹配角色" description="可通过直出、二次处理或上方「新增角色」建档。" />
        ) : (
          <CardStack>
            {filtered.map((c) => {
              const outfitId = c.visual ? String(c.visual.activeOutfitId || '') : '';
              return (
                <div key={c.id} style={{ display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                  <Row>
                    <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{c.name || c.id}</strong>
                    <Badge>{'@' + c.id}</Badge>
                    {presentSet.has(c.id) ? <Badge tone="success">在场</Badge> : null}
                    {c.narrative?.tier ? <Badge>{String(c.narrative.tier)}</Badge> : null}
                    {outfitId ? <Badge tone="info">{'衣柜：' + outfitId}</Badge> : null}
                    <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
                      <Button size="sm" onClick={() => openEdit(c)}>编辑</Button>
                      <Button size="sm" variant="danger" onClick={() => setDelTarget(c)}>删除</Button>
                    </span>
                  </Row>
                  {c.narrative?.role || c.narrative?.status ? (
                    <Note>{[c.narrative?.role ? ('定位：' + c.narrative.role) : '', c.narrative?.status ? ('状态：' + c.narrative.status) : ''].filter(Boolean).join(' · ')}</Note>
                  ) : null}
                </div>
              );
            })}
          </CardStack>
        )}
      </SettingSection>

      {editing ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setEditing(null); } }} title={editing.isNew ? '新增角色' : ('编辑角色：' + editing.name)} size="lg"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>取消</Button>
            <Button size="sm" variant="primary" onClick={saveEdit}>保存</Button>
          </>}>
          <div style={{ display: 'grid', gap: 10, maxHeight: '64dvh', overflowY: 'auto', paddingRight: 2 }}>
            <Grid2>
              <Field label="角色 ID"><TextField size="sm" disabled={!editing.isNew} placeholder="如 lin_yue" value={editing.id} onChange={(e) => setEditing({ ...editing, id: e.target.value })} /></Field>
              <Field label="名称"><TextField size="sm" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            </Grid2>
            <Grid2>
              {NARR_FIELDS.filter((f) => !f.multi).map((f) => (
                <Field key={f.key} label={f.label}>
                  <TextField size="sm" value={String(editing.narrative[f.key] ?? '')} onChange={(e) => setEditing({ ...editing, narrative: { ...editing.narrative, [f.key]: e.target.value } })} />
                </Field>
              ))}
            </Grid2>
            {NARR_FIELDS.filter((f) => f.multi).map((f) => (
              <Field key={f.key} label={f.label}>
                <TextArea rows={2} value={String(editing.narrative[f.key] ?? '')} onChange={(e) => setEditing({ ...editing, narrative: { ...editing.narrative, [f.key]: e.target.value } })} />
              </Field>
            ))}
            <CollapseCard title={'关键经历日志（' + editing.log.length + '）'} defaultOpen>
              <div style={{ display: 'grid', gap: 6 }}>
                {editing.log.map((item, idx) => (
                  <Row key={idx}>
                    {item.round !== undefined ? <Badge tone="info">{'R' + item.round}</Badge> : null}
                    <span style={{ flex: 1, fontSize: 'var(--k-fs-xs)' }}>{item.text}</span>
                    <Button size="sm" variant="ghost" onClick={() => setEditing({ ...editing, log: editing.log.filter((_, i) => i !== idx) })}>删</Button>
                  </Row>
                ))}
                <Row>
                  <span style={{ flex: '1 1 200px' }}><TextField size="sm" placeholder="关键经历短句（自动附带轮次）" value={newLogText} onChange={(e) => setNewLogText(e.target.value)} /></span>
                  <Button size="sm" onClick={() => {
                    if (!newLogText.trim()) { return; }
                    setEditing({ ...editing, log: [...editing.log, { round: api.getRound(), text: newLogText.trim() }] });
                    setNewLogText('');
                  }}>添加</Button>
                </Row>
              </div>
            </CollapseCard>
          </div>
        </Dialog>
      ) : null}

      {delTarget ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setDelTarget(null); } }} title="确认删除角色" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setDelTarget(null)}>取消</Button>
            <Button size="sm" variant="danger" onClick={() => {
              const t = delTarget; setDelTarget(null);
              void api.characters.remove(t.id).then(() => notify('已删除角色「' + (t.name || t.id) + '」'), (e: unknown) => notify('删除失败：' + String(e)));
            }}>确认删除</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)' }}>确定要删除角色「{delTarget.name || delTarget.id}」（@{delTarget.id}）吗？在场引用将自动级联清理。</p>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── Tab 4：暗线与场景 ───────── */
function WorldTab({ api, notify }: { api: VarsHubBridge; notify: (m: string) => void }): React.JSX.Element {
  const threads = api.threads.list();
  const chars = api.characters.list();
  const curScene = api.scene.getCurrent();
  const [sceneDraft, setSceneDraft] = React.useState<VarsSceneState>(() => ({
    calendar: '', year: '', month: '', day: '', weekday: '', festival: '',
    hour: '', minute: '', region: '', place: '', weather: '', temperature: '', present: [],
    ...(curScene || {})
  }));
  const [editThread, setEditThread] = React.useState<{ isNew: boolean; data: VarsThreadEntry } | null>(null);
  const [delThread, setDelThread] = React.useState<VarsThreadEntry | null>(null);

  const sceneSig = JSON.stringify(curScene || null);
  React.useEffect(() => {
    setSceneDraft({
      calendar: '', year: '', month: '', day: '', weekday: '', festival: '',
      hour: '', minute: '', region: '', place: '', weather: '', temperature: '', present: [],
      ...(curScene || {})
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneSig]);

  const togglePresent = (cid: string): void => {
    setSceneDraft((prev) => ({
      ...prev,
      present: prev.present.includes(cid) ? prev.present.filter((x) => x !== cid) : [...prev.present, cid]
    }));
  };

  return (
    <Stack>
      <SettingSection
        title={'⏳ 暗线时钟（' + threads.length + '/8）'}
        aside={<Button size="sm" variant="primary" disabled={!api.status().ready} onClick={() => setEditThread({
          isNew: true,
          data: { id: '', title: '', actor: '', status: 'active', progress: 0, maxSteps: 4, stage: '', trigger: '', visibility: 'hidden', log: [] }
        })}>新增暗线</Button>}>
        {!threads.length ? (
          <Empty title="暂无暗线时钟" description="主模型直出或二次处理创建后将在此显示。" />
        ) : (
          <CardStack>
            {threads.map((t) => (
              <div key={t.id} style={{ display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                <Row>
                  <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{t.title}</strong>
                  <Badge tone={t.status === 'active' ? 'accent' : t.status === 'resolved' ? 'success' : 'neutral'}>{t.status === 'active' ? '推进中' : t.status === 'resolved' ? '已结清' : '休眠'}</Badge>
                  <Badge>{t.visibility === 'known' ? '明线' : '暗线'}</Badge>
                  <Badge tone="info">{t.progress + '/' + t.maxSteps}</Badge>
                  <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
                    <Button size="sm" disabled={t.progress <= 0} onClick={() => { void api.threads.step(t.id, -1).catch((e: unknown) => notify(String(e))); }}>-1</Button>
                    <Button size="sm" disabled={t.progress >= t.maxSteps} onClick={() => { void api.threads.step(t.id, 1).catch((e: unknown) => notify(String(e))); }}>+1</Button>
                    <Button size="sm" onClick={() => setEditThread({ isNew: false, data: { ...t, log: [...(t.log || [])] } })}>编辑</Button>
                    <Button size="sm" variant="danger" onClick={() => setDelThread(t)}>删</Button>
                  </span>
                </Row>
                <div style={{ display: 'flex', gap: 4 }}>
                  {Array.from({ length: t.maxSteps }).map((_, i) => (
                    <span key={i} style={{ width: 16, height: 6, borderRadius: 3, background: i < t.progress ? 'var(--k-accent)' : 'var(--k-divider)' }} />
                  ))}
                </div>
                {t.actor || t.stage || t.trigger ? (
                  <Note>{[t.actor ? ('主体：' + t.actor) : '', t.stage ? ('阶段：' + t.stage) : '', t.trigger ? ('触发：' + t.trigger) : ''].filter(Boolean).join(' · ')}</Note>
                ) : null}
              </div>
            ))}
          </CardStack>
        )}
      </SettingSection>

      <SettingSection
        title="🕰️ 当前场景时钟"
        aside={<Button size="sm" variant="primary" disabled={!api.status().ready} onClick={() => {
          void api.scene.updateCurrent(sceneDraft).then(() => notify('已保存场景时钟'), (e: unknown) => notify('保存失败：' + String(e)));
        }}>保存场景</Button>}>
        <Grid2>
          {SCENE_FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <TextField size="sm" value={sceneDraft[f.key] || ''} onChange={(e) => setSceneDraft({ ...sceneDraft, [f.key]: e.target.value })} />
            </Field>
          ))}
        </Grid2>
        <div style={{ display: 'grid', gap: 6, marginTop: 4 }}>
          <Note>在场角色（联动 SOLVE `refs`，删除角色时自动移出）：</Note>
          {chars.length ? (
            <Row>
              {chars.map((c) => {
                const on = sceneDraft.present.includes(c.id);
                return (
                  <button key={c.id} type="button" onClick={() => togglePresent(c.id)} style={{
                    padding: '3px 10px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                    border: 'var(--k-border-w) solid ' + (on ? 'var(--k-accent)' : 'var(--k-divider)'),
                    background: on ? 'var(--k-selected)' : 'var(--k-surface-1)',
                    color: on ? 'var(--k-on-selected)' : 'var(--k-on-muted)'
                  }}>{c.name || c.id}</button>
                );
              })}
            </Row>
          ) : <Note>暂无已建档角色。</Note>}
        </div>
      </SettingSection>

      {editThread ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setEditThread(null); } }} title={editThread.isNew ? '新增暗线' : ('编辑暗线：' + editThread.data.title)} size="md"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setEditThread(null)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const d = editThread.data;
              const id = d.id.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
              if (!id) { notify('请填写暗线 ID'); return; }
              void api.threads.upsert(id, { ...d }).then(() => { setEditThread(null); notify('已保存暗线'); }, (e: unknown) => notify('保存失败：' + String(e)));
            }}>保存</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8 }}>
            <Grid2>
              <Field label="暗线 ID"><TextField size="sm" disabled={!editThread.isNew} placeholder="如 t_audit" value={editThread.data.id} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, id: e.target.value } })} /></Field>
              <Field label="标题"><TextField size="sm" value={editThread.data.title} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, title: e.target.value } })} /></Field>
            </Grid2>
            <Grid2>
              <Field label="主体"><TextField size="sm" value={editThread.data.actor} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, actor: e.target.value } })} /></Field>
              <Field label="当前阶段"><TextField size="sm" value={editThread.data.stage} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, stage: e.target.value } })} /></Field>
            </Grid2>
            <Field label="触发后果"><TextField size="sm" value={editThread.data.trigger} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, trigger: e.target.value } })} /></Field>
            <Grid2>
              <Field label="状态">
                <Select size="sm" value={editThread.data.status} onValueChange={(v) => setEditThread({ ...editThread, data: { ...editThread.data, status: v as VarsThreadEntry['status'] } })} options={[
                  { value: 'active', label: '推进中' }, { value: 'dormant', label: '休眠' }, { value: 'resolved', label: '已结清' }
                ]} />
              </Field>
              <Field label="可见性">
                <Select size="sm" value={editThread.data.visibility} onValueChange={(v) => setEditThread({ ...editThread, data: { ...editThread.data, visibility: v as VarsThreadEntry['visibility'] } })} options={[
                  { value: 'hidden', label: '暗线（未知）' }, { value: 'known', label: '明线（已知）' }
                ]} />
              </Field>
            </Grid2>
            <Grid2>
              <Field label="进度"><TextField size="sm" type="number" min={0} max={8} value={String(editThread.data.progress)} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, progress: Math.max(0, Math.min(8, Math.round(Number(e.target.value) || 0))) } })} /></Field>
              <Field label="总格数（2~8）"><TextField size="sm" type="number" min={2} max={8} value={String(editThread.data.maxSteps)} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, maxSteps: Math.max(2, Math.min(8, Math.round(Number(e.target.value) || 4))) } })} /></Field>
            </Grid2>
          </div>
        </Dialog>
      ) : null}

      {delThread ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setDelThread(null); } }} title="确认删除暗线" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setDelThread(null)}>取消</Button>
            <Button size="sm" variant="danger" onClick={() => {
              const t = delThread; setDelThread(null);
              void api.threads.remove(t.id).then(() => notify('已删除暗线「' + t.title + '」'), (e: unknown) => notify('删除失败：' + String(e)));
            }}>确认删除</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)' }}>确定要删除暗线「{delThread.title}」吗？</p>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── Tab 5：历史与调试 ───────── */
function DebugTab({ api, notify }: { api: VarsHubBridge; notify: (m: string) => void }): React.JSX.Element {
  const [viewMode, setViewMode] = React.useState<'state' | 'schema' | 'guide' | 'feedback' | 'visual'>('state');
  const [sandboxInput, setSandboxInput] = React.useState('[\n  { "$set": { "threads.t_demo.title": "沙盒测试" } }\n]');
  const [sandboxOut, setSandboxOut] = React.useState('');
  const [commitOut, setCommitOut] = React.useState('');
  const [rebuildOpen, setRebuildOpen] = React.useState(false);

  const feedback = api.getLastFeedback();
  const inj = api.getPromptInjections();
  const history = api.getHistory();

  let previewText = '';
  if (viewMode === 'state') { previewText = inj.stateBlock || '（空）'; }
  else if (viewMode === 'schema') { previewText = inj.schemaBlock || '（空）'; }
  else if (viewMode === 'guide') { previewText = inj.guideBlock || '（空）'; }
  else if (viewMode === 'feedback') { previewText = inj.feedbackBlock || '（空）'; }
  else {
    const pv = api.getContextPreview({ view: 'postproc_visual' });
    const pvObj = pv && typeof pv === 'object' ? (pv as { toon?: string; json?: string }) : null;
    previewText = pvObj ? (pvObj.toon || pvObj.json || '（空）') : (typeof pv === 'string' && pv ? pv : '（空或未就绪）');
  }

  const runSandbox = (commit: boolean): void => {
    let parsed: unknown;
    try { parsed = JSON.parse(sandboxInput); } catch (e) { setSandboxOut('JSON 解析失败：' + String(e)); return; }
    const task = commit ? api.submitOps(parsed) : api.previewOps(parsed);
    void task.then(
      (res) => { setSandboxOut((commit ? '【已提交】\n' : '【预演结果（未落盘）】\n') + JSON.stringify(res ?? { ok: true }, null, 2)); if (commit) { notify('沙盒算子已提交'); } },
      (err: unknown) => setSandboxOut('执行失败：' + String(err))
    );
  };

  return (
    <Stack>
      <SettingSection title="上轮引擎反馈（L1 / L2）" badge={<Badge tone={feedback.length ? 'warning' : 'neutral'}>{feedback.length + ' 条'}</Badge>}>
        {feedback.length ? (
          <div style={{ display: 'grid', gap: 4 }}>
            {feedback.map((f, i) => (
              <div key={i} style={{ fontSize: 'var(--k-fs-xs)', padding: '5px 8px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                <Badge tone="warning">{f.level || 'L2'}</Badge>{' '}
                {f.code ? <code>[{f.code}]</code> : null}{' '}
                <span>{f.message || ''}</span>{f.path ? <span style={{ color: 'var(--k-on-muted)' }}> ({f.path})</span> : null}
              </div>
            ))}
          </div>
        ) : <Note>暂无警告或截断反馈。</Note>}
      </SettingSection>

      <SettingSection
        title="注入上下文实时预览"
        badge={<Badge>{previewText.length + ' 字 · ~' + Math.ceil(previewText.length / 1.8) + ' tok'}</Badge>}
        aside={<Button size="sm" onClick={() => {
          try { void navigator.clipboard.writeText(previewText); notify('已复制预览内容'); } catch { notify('无法访问剪贴板'); }
        }}>复制</Button>}>
        <Segmented size="sm" label="上下文视图" value={viewMode} onValueChange={(v) => setViewMode(v as typeof viewMode)} options={[
          { value: 'state', label: 'State' }, { value: 'schema', label: 'Schema' }, { value: 'guide', label: 'Guide' },
          { value: 'feedback', label: 'Feedback' }, { value: 'visual', label: 'Visual' }
        ]} />
        <pre style={{ margin: 0, maxHeight: 220, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 'var(--k-fs-xs)', padding: 8, borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>{previewText}</pre>
      </SettingSection>

      <SettingSection title="SOLVE 算子预演沙盒">
        <TextArea rows={5} aria-label="SOLVE 算子 JSON" value={sandboxInput} onChange={(e) => setSandboxInput(e.target.value)} />
        <Row>
          <Button size="sm" variant="primary" disabled={!api.status().ready} onClick={() => runSandbox(false)}>预演（不落盘）</Button>
          <Button size="sm" disabled={!api.status().ready} onClick={() => runSandbox(true)}>提交执行</Button>
        </Row>
        {sandboxOut ? (
          <pre style={{ margin: 0, maxHeight: 200, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 'var(--k-fs-xs)', padding: 8, borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>{sandboxOut}</pre>
        ) : null}
      </SettingSection>

      <SettingSection
        title={'提交历史（' + history.length + '）'}
        aside={
          <Row>
            <Button size="sm" disabled={!api.status().ready} onClick={() => { void api.undoUser().then(() => notify('已撤销最近手动操作'), (e: unknown) => notify('撤销失败：' + String(e))); }}>撤销最近操作</Button>
            <Button size="sm" disabled={!api.status().ready} onClick={() => { void api.reprocessLatest().then(() => notify('已重处理最新楼'), (e: unknown) => notify('重处理失败：' + String(e))); }}>重处理最新楼</Button>
            <Button size="sm" variant="danger" disabled={!api.status().ready} onClick={() => setRebuildOpen(true)}>重建归档</Button>
          </Row>
        }>
        {history.length ? (
          <div style={{ display: 'grid', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
            {history.slice(0, 30).map((c, idx) => {
              const cid = String(c.id || c.commitId || '');
              const prev = history[idx + 1];
              const pid = prev ? String(prev.id || prev.commitId || '') : '';
              return (
                <Row key={cid || idx}>
                  <Badge>{cid ? cid.slice(0, 8) : ('#' + idx)}</Badge>
                  <Badge tone="info">{c.source || 'commit'}</Badge>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>{c.summary || c.label || (c.round !== undefined ? ('Round ' + c.round) : '')}</span>
                  <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
                    {cid ? <Button size="sm" variant="ghost" onClick={() => { void api.inspectCommit(cid).then((r) => setCommitOut(JSON.stringify(r, null, 2)), (e: unknown) => setCommitOut(String(e))); }}>详情</Button> : null}
                    {cid && pid ? <Button size="sm" variant="ghost" onClick={() => { void api.compareCommits(pid, cid).then((r) => setCommitOut(JSON.stringify(r, null, 2)), (e: unknown) => setCommitOut(String(e))); }}>差异</Button> : null}
                  </span>
                </Row>
              );
            })}
          </div>
        ) : <Note>暂无提交记录。</Note>}
        {commitOut ? (
          <pre style={{ margin: 0, maxHeight: 200, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 'var(--k-fs-xs)', padding: 8, borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>{commitOut}</pre>
        ) : null}
      </SettingSection>

      {rebuildOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setRebuildOpen(false); } }} title="确认重建归档" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setRebuildOpen(false)}>取消</Button>
            <Button size="sm" variant="danger" onClick={() => {
              setRebuildOpen(false);
              void api.rebuild().then(() => notify('已重建归档'), (e: unknown) => notify('重建失败：' + String(e)));
            }}>确认重建</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)' }}>将根据当前聊天重新构建归档，确认继续？</p>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── 主面板 ───────── */
export interface VarsPanelProps {
  api: VarsHubBridge;
  onClose: () => void;
  tab?: string;
  onTabChange?: (tab: string) => void;
  compactQuery?: string;
  defaultSize?: { w: number; h: number };
}

export function VarsPanel({ api, onClose, tab: tab0, onTabChange, compactQuery = '(max-width: 1000px)', defaultSize = { w: 900, h: 780 } }: VarsPanelProps): React.JSX.Element {
  useLive(api);
  const [compact, setNarrow] = usePanelLayout(compactQuery, defaultSize.w);
  const [tab, setTab] = usePersistedTab('vars', 'overview', ['overview', 'postproc', 'characters', 'world', 'debug'], tab0);
  React.useEffect(() => { if (tab0) { setTab(tab0); } }, [tab0, setTab]);
  const handleTab = React.useCallback((t: string): void => { setTab(t); onTabChange?.(t); }, [setTab, onTabChange]);
  const [toast, setToast] = React.useState<{ msg: string; n: number } | null>(null);
  const timer = React.useRef(0);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  const notify = React.useCallback((msg: string): void => {
    setToast((t) => ({ msg, n: (t?.n || 0) + 1 }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 5000);
  }, []);
  const copy = React.useMemo(() => mergeCopy(api.copy), [api.copy]);
  const st = api.status();
  const activePostMods = api.getPostProcEnabledModules();

  const headerBadge = (
    <Badge tone={st.dirty ? 'danger' : st.ready ? 'success' : 'warning'}>
      {st.dirty ? '分叉' : st.ready ? ('R' + (st.round ?? api.getRound())) : '离线'}
    </Badge>
  );

  return (
    <CopyCtx.Provider value={copy}>
      <Panel onNarrowChange={setNarrow} title="变量中心" actions={headerBadge} onClose={onClose} defaultSize={defaultSize}>
        <Tabs
          label="变量中心"
          swipe={compact}
          sticky
          sidebar={compact ? undefined : 'tabs'}
          value={tab}
          onValueChange={handleTab}
          items={[
            { value: 'overview', label: tabLabel('sliders', '总览'), content: <OverviewTab api={api} notify={notify} onJumpPostProc={() => handleTab('postproc')} /> },
            {
              value: 'postproc',
              label: tabLabel('wand', '二次处理'),
              content: api.postproc ? (
                <PostProcPanel
                  api={api.postproc}
                  activeModules={activePostMods}
                  notify={notify}
                  onJump={(t, sub) => { if (t === 'image') { api.openImagePanel?.(sub); } else { handleTab(t); } }}
                  onJumpOverview={() => handleTab('overview')}
                  onJumpImage={(sub) => api.openImagePanel?.(sub)}
                  renderModel={(mApi, title, note) => <ModelConfig api={mApi} title={title} note={note} />}
                />
              ) : (
                <SettingSection title="脚本未运行">
                  <Note>「🧰 工具箱」脚本未运行，暂无法调用统一二次处理副模型引擎。请先在脚本列表中启用它。</Note>
                </SettingSection>
              )
            },
            { value: 'characters', label: tabLabel('users', '角色档案'), content: <CharactersTab api={api} notify={notify} /> },
            { value: 'world', label: tabLabel('clock', '暗线与场景'), content: <WorldTab api={api} notify={notify} /> },
            { value: 'debug', label: tabLabel('terminal', '历史与调试'), content: <DebugTab api={api} notify={notify} /> }
          ]}
        />
        {toast ? <Toast key={toast.n} message={toast.msg} onClose={() => setToast(null)} /> : null}
      </Panel>
    </CopyCtx.Provider>
  );
}
