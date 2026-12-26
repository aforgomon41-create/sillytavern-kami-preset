/**
 * 「🧬 变量」统一面板（Schema v5 · 5 页签）：
 *   ① overview（总览）：一键风格预设、5 主干三态、3 角色强依附切片、4 条软联动实时状态、引擎高级设置
 *   ② postproc（二次处理）：统一副模型后处理中心（合并所有 postproc 模块）
 *   ③ characters（角色档案）：筛选/在场切换、叙事芯、反向聚合暗线、单向人际、可选 rpg/nsfw 切片、防剧透遮罩
 *   ④ world（世界与场景）：分段切换「剧情暗线 / 世界志 / 场景时钟」（支持 5 类世界志、玩家铁律、邻域地点、暗线反查）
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
  VarCharSliceId, VarModuleId, VarModuleMode, VarPresetId, VarWorldKind,
  VarsCharEntry, VarsCharRpg, VarsHubBridge, VarsMeterValue, VarsSceneState, VarsThreadEntry, VarsWorldEntry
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
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 8 }}>{children}</div>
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

const PRESET_LIST: Array<{ id: VarPresetId; title: string; desc: string; modes: Partial<Record<VarModuleId, VarModuleMode>>; slices: Record<VarCharSliceId, boolean> }> = [
  { id: 'light', title: '📖 轻叙事', desc: '场景 + 角色 + 世界志（关暗线/数值）', modes: { scene: 'inline', characters: 'inline', threads: 'off', world: 'inline' }, slices: { char_score: true, char_rpg: false, char_nsfw: false } },
  { id: 'living', title: '🌍 活世界·推荐', desc: '场景 + 角色 + 暗线 + 世界志', modes: { scene: 'inline', characters: 'inline', threads: 'inline', world: 'inline' }, slices: { char_score: true, char_rpg: false, char_nsfw: false } },
  { id: 'adventure', title: '⚔️ 冒险数值', desc: '在活世界基础上开启「数值与背包」', modes: { scene: 'inline', characters: 'inline', threads: 'inline', world: 'inline' }, slices: { char_score: true, char_rpg: true, char_nsfw: false } }
];

const MODULE_META: Array<{ id: VarModuleId; title: string; note: Record<VarModuleMode, string> }> = [
  {
    id: 'scene',
    title: '🕰️ 场景时钟',
    note: { off: 'SOLVE 原生模块休眠，关闭时计与全屏天气', inline: '随主模型 <scene_state> 直出（可选「在场」与「地点ID」）', postproc: '并入统一二次处理请求，写回楼层场景并驱动时计与天气' }
  },
  {
    id: 'characters',
    title: '👥 角色档案',
    note: { off: 'SOLVE 角色叙事域与强依附切片同步休眠', inline: '随主模型 <kami_vars> 直出（自动启用共享算子协议与伴生思考）', postproc: '并入统一二次处理请求，由副模型维护' }
  },
  {
    id: 'threads',
    title: '⏳ 剧情暗线',
    note: { off: 'SOLVE 原生模块休眠，停用暗线直出与二次处理', inline: '随主模型 <kami_vars> 直出（离场跨回合计划统一收归此处）', postproc: '并入统一二次处理请求，由副模型推进' }
  },
  {
    id: 'world',
    title: '🌐 世界志',
    note: { off: 'SOLVE 世界志休眠（地点/势力/设定/秘密/器物 0 Token）', inline: '随主模型 <kami_vars> 直出（一表通吃 5 类，保护玩家铁律）', postproc: '并入统一二次处理请求，由副模型沉淀世界记忆' }
  },
  {
    id: 'illustration',
    title: '🎨 插图与衣柜',
    note: { off: 'SOLVE 视觉模块休眠，停用直出与二次插图', inline: '开启预设「🎨 文生图」直出标签（与背包装备解耦）', postproc: '并入统一二次处理请求，由副模型维护衣柜与插图' }
  }
];

const SLICE_META: Array<{ id: VarCharSliceId; label: string; hint: string }> = [
  { id: 'char_score', label: '好感数值', hint: 'relations.*.score（-100..100，±10 限幅）' },
  { id: 'char_rpg', label: '数值与背包 rpg', hint: '通用语义容器：rank/弹性量表/开放属性/技能/状态/货币($transfer)/背包' },
  { id: 'char_nsfw', label: '亲密域 nsfw', hint: '轻叙事 4 字段：style / prefs / hiddenPrefs / state' }
];

const PROFILE_FIELDS: Array<{ key: string; label: string; multi?: boolean; spoiler?: boolean }> = [
  { key: 'ageGender', label: '年龄/性别' },
  { key: 'speech', label: '说话方式' },
  { key: 'appearance', label: '外貌与着装', multi: true },
  { key: 'personality', label: '性格特质', multi: true },
  { key: 'background', label: '背景来历', multi: true },
  { key: 'goal', label: '长期执念 (goal)', multi: true, spoiler: true },
  { key: 'mind', label: '此刻心事 (mind)', multi: true, spoiler: true }
];

const WORLD_KINDS: VarWorldKind[] = ['地点', '势力', '设定', '秘密', '器物'];
function worldKindIcon(kind: string): string {
  if (kind === '地点') { return '📍'; }
  if (kind === '势力') { return '🏛️'; }
  if (kind === '秘密') { return '🔒'; }
  if (kind === '器物') { return '🗡️'; }
  return '📜';
}

const SCENE_FIELDS: Array<{ key: keyof Omit<VarsSceneState, 'present' | 'locationId'>; label: string }> = [
  { key: 'calendar', label: '历法' }, { key: 'year', label: '年' }, { key: 'month', label: '月' },
  { key: 'day', label: '日' }, { key: 'weekday', label: '星期' }, { key: 'festival', label: '节日' },
  { key: 'hour', label: '时' }, { key: 'minute', label: '分' }, { key: 'region', label: '区域' },
  { key: 'place', label: '地点' }, { key: 'weather', label: '天气' }, { key: 'temperature', label: '温度' }
];

function SpoilerText({ text, hidden = false, spoilerOn, exempt, revealKey, revealed, onReveal, label }: {
  text: string;
  hidden?: boolean;
  spoilerOn: boolean;
  exempt?: boolean;
  revealKey: string;
  revealed: Record<string, boolean>;
  onReveal: (key: string) => void;
  label?: string;
}): React.JSX.Element {
  if (!text) { return <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)' }}>（空）</span>; }
  if (!spoilerOn || exempt || revealed[revealKey]) {
    return <span>{text}</span>;
  }
  return (
    <button
      type="button"
      onClick={() => onReveal(revealKey)}
      style={{
        padding: '2px 8px', borderRadius: 6, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
        border: '1px dashed ' + (hidden ? 'var(--k-danger)' : 'var(--k-accent)'),
        background: 'var(--k-surface-1)',
        color: hidden ? 'var(--k-danger)' : 'var(--k-accent)'
      }}>
      {'🙈 ' + (label || (hidden ? '隐藏真相 · 点击揭示' : '剧透内容 · 点击揭示'))}
    </button>
  );
}

/* ───────── Tab 1：总览 ───────── */
function OverviewTab({ api, notify, onJumpPostProc }: { api: VarsHubBridge; notify: (m: string) => void; onJumpPostProc: () => void }): React.JSX.Element {
  const st = api.status();
  const modes = api.getModes();
  const slices = api.getSlices ? api.getSlices() : { char_score: true, char_rpg: false, char_nsfw: false };
  const inlineMods = api.getInlineSolveModules();
  const postMods = api.getPostProcEnabledModules();
  const settings = api.getSettings() as { maxDelta?: Record<string, { value?: number; default?: number }>; lists?: Record<string, { max?: number; warn?: number; label?: string }> } | null;
  const maxDeltaEntry = settings?.maxDelta?.['threads.*.progress'];
  const [deltaDraft, setDeltaDraft] = React.useState(String(maxDeltaEntry?.value ?? maxDeltaEntry?.default ?? 2));
  const [sourceDraft, setSourceDraft] = React.useState(api.getSolveCustomSource());
  const [rebuildOpen, setRebuildOpen] = React.useState(false);

  React.useEffect(() => { setDeltaDraft(String(maxDeltaEntry?.value ?? maxDeltaEntry?.default ?? 2)); }, [maxDeltaEntry?.value, maxDeltaEntry?.default]);
  React.useEffect(() => { setSourceDraft(api.getSolveCustomSource()); }, [api]);

  const activePreset = PRESET_LIST.find((p) =>
    Object.entries(p.modes).every(([k, v]) => modes[k as VarModuleId] === v)
    && (['char_score', 'char_rpg', 'char_nsfw'] as VarCharSliceId[]).every((sk) => !!slices[sk] === !!p.slices[sk])
  )?.id;

  const statusTone = st.dirty ? 'danger' : st.ready ? 'success' : 'warning';
  const statusText = st.dirty ? '历史分叉' : st.ready ? '已就绪' : (st.phase === 'loading' ? '连接中…' : '离线');
  const External = ICONS['external-link'];

  const sceneOn = modes.scene !== 'off';
  const charOn = modes.characters !== 'off';
  const threadOn = modes.threads !== 'off';
  const worldOn = modes.world !== 'off';
  const softLinks = [
    { name: 'scene ↔ characters', on: sceneOn && charOn, text: sceneOn && charOn ? '在场折叠与 refs 级联已联动' : '单开时按 status 降级' },
    { name: 'scene ↔ world', on: sceneOn && worldOn, text: sceneOn && worldOn ? 'locationId 邻域裁剪已联动' : '单开时用原生 12 字段' },
    { name: 'threads ↔ 角色/世界', on: threadOn && (charOn || worldOn), text: threadOn && (charOn || worldOn) ? '暗线 links 双向反查已联动' : '单开时靠 actor 文本运行' },
    { name: 'rpg ↔ world', on: charOn && !!slices.char_rpg && worldOn, text: charOn && slices.char_rpg && worldOn ? '钱物入 bag，神器入世界志' : '互不依赖，按需启用' }
  ];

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
          <Badge>{(st.defId || 'kami-state-v3') + ' · Schema v' + (st.schemaVersion ?? 5)}</Badge>
          <Badge tone="info">{'Round #' + (st.round ?? api.getRound())}</Badge>
          <Badge>{'角色 ' + (st.characterCount ?? 0)}</Badge>
          <Badge>{'暗线 ' + (st.threadCount ?? 0)}</Badge>
          <Badge>{'世界志 ' + (st.worldCount ?? 0)}</Badge>
          <Badge>{'衣柜 ' + (st.outfitCount ?? 0)}</Badge>
        </Row>
        {st.error ? <Note tone={st.dirty ? 'danger' : 'warning'}>{st.error}</Note> : null}
      </SettingSection>

      <SettingSection title="一键风格预设" badge={<Badge>随时可单独微调</Badge>}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 8 }}>
          {PRESET_LIST.map((p) => (
            <button key={p.id} type="button" onClick={() => {
              if (api.applyPreset) {
                const r = api.applyPreset(p.id);
                notify(r.ok ? ('已应用预设「' + p.title + '」') : (r.msg || '应用失败'));
              }
            }} style={{
              textAlign: 'left', padding: '9px 11px', borderRadius: 'var(--k-r-md)', cursor: 'pointer',
              border: 'var(--k-border-w) solid ' + (activePreset === p.id ? 'var(--k-accent)' : 'var(--k-divider)'),
              background: activePreset === p.id ? 'var(--k-selected)' : 'var(--k-surface-1)',
              color: activePreset === p.id ? 'var(--k-on-selected)' : 'var(--k-on)'
            }}>
              <div style={{ fontWeight: 700, fontSize: 'var(--k-fs-sm)', marginBottom: 2 }}>{p.title}</div>
              <div style={{ fontSize: 'var(--k-fs-xs)', opacity: 0.8 }}>{p.desc}</div>
            </button>
          ))}
        </div>
      </SettingSection>

      <SettingSection
        title="五大主干三态开关"
        badge={<Badge tone="accent">{'直出算子 ' + inlineMods.length + ' · 二次处理 ' + postMods.length}</Badge>}>
        <CardStack>
          <div style={{ padding: '7px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', borderLeft: '3px solid var(--k-accent)', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', lineHeight: 1.55 }}>
            共享条目 <strong>🧬 SOLVE算子说明</strong>：{inlineMods.length > 0 ? <Badge tone="success">已自动开启</Badge> : <Badge>已自动关闭（零 Token）</Badge>}
            {'　'}设为「二次处理」的模块将合并为 1 次副模型请求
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
                {mod.id === 'characters' ? (
                  <div style={{ marginLeft: 8, paddingLeft: 10, borderLeft: '2px solid var(--k-accent)', display: 'grid', gap: 6, opacity: curMode === 'off' ? 0.5 : 1 }}>
                    <Note>↳ 强依附切片（继承角色档案执行模式，无独立三态）：</Note>
                    <Row>
                      {SLICE_META.map((sl) => {
                        const checked = !!slices[sl.id];
                        return (
                          <label key={sl.id} title={sl.hint} style={{
                            display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 9px', borderRadius: 8,
                            cursor: curMode === 'off' ? 'not-allowed' : 'pointer', fontSize: 'var(--k-fs-xs)',
                            border: 'var(--k-border-w) solid ' + (checked && curMode !== 'off' ? 'var(--k-accent)' : 'var(--k-divider)'),
                            background: checked && curMode !== 'off' ? 'var(--k-selected)' : 'var(--k-surface-0)',
                            color: checked && curMode !== 'off' ? 'var(--k-on-selected)' : 'var(--k-on)'
                          }}>
                            <input type="checkbox" checked={checked} disabled={curMode === 'off'} onChange={(e) => {
                              if (api.setSlice) { api.setSlice(sl.id, e.target.checked); notify(sl.label + (e.target.checked ? ' 已启用' : ' 已休眠')); }
                            }} />
                            <span>{sl.label}</span>
                          </label>
                        );
                      })}
                    </Row>
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardStack>
      </SettingSection>

      <SettingSection title="软联动状态">
        <Grid2>
          {softLinks.map((lk) => (
            <div key={lk.name} style={{ padding: '7px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)', display: 'grid', gap: 3 }}>
              <Row>
                <code style={{ fontSize: 'var(--k-fs-xs)' }}>{lk.name}</code>
                <Badge tone={lk.on ? 'success' : 'neutral'}>{lk.on ? '已联动' : '降级'}</Badge>
              </Row>
              <Note>{lk.text}</Note>
            </div>
          ))}
        </Grid2>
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
function CharactersTab({ api, notify, spoilerOn, revealed, onReveal, onJumpThread }: {
  api: VarsHubBridge;
  notify: (m: string) => void;
  spoilerOn: boolean;
  revealed: Record<string, boolean>;
  onReveal: (k: string) => void;
  onJumpThread: () => void;
}): React.JSX.Element {
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState<'all' | 'present' | 'narr' | 'vis'>('all');
  const [editing, setEditing] = React.useState<{
    isNew: boolean; id: string; name: string; tier: string; role: string; status: string;
    profile: Record<string, unknown>; visual: Record<string, unknown> | null;
    log: Array<{ round?: number; text: string }>;
  } | null>(null);
  const [delTarget, setDelTarget] = React.useState<VarsCharEntry | null>(null);
  const [newLogText, setNewLogText] = React.useState('');
  const [transferDlg, setTransferDlg] = React.useState<{ fromId: string; toId: string; currency: string; amount: string } | null>(null);

  const chars = api.characters.list();
  const threads = api.threads.list();
  const modes = api.getModes();
  const slices = api.getSlices ? api.getSlices() : { char_score: true, char_rpg: false, char_nsfw: false };
  const curScene = api.scene.getCurrent();
  const presentSet = new Set(curScene?.present || []);
  const q = query.trim().toLowerCase();
  const filtered = chars.filter((c) => {
    if (filter === 'present' && !presentSet.has(c.id)) { return false; }
    if (filter === 'narr' && !c.profile && !c.tier && !c.role && !c.status && !c.narrative) { return false; }
    if (filter === 'vis' && !c.visual) { return false; }
    if (!q) { return true; }
    return c.id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || String(c.role || c.narrative?.role || '').toLowerCase().includes(q);
  });

  const openEdit = (c?: VarsCharEntry): void => {
    if (!c) {
      setEditing({ isNew: true, id: '', name: '', tier: '配角', role: '', status: '在场', profile: {}, visual: null, log: [] });
    } else {
      const p = c.profile ? { ...c.profile } : {};
      const rawLog = Array.isArray(p.log) ? p.log : (Array.isArray(c.narrative?.log) ? (c.narrative!.log as unknown[]) : []);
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
      setEditing({
        isNew: false, id: c.id, name: c.name || c.id,
        tier: c.tier || String(c.narrative?.tier || '配角'),
        role: c.role || String(c.narrative?.role || ''),
        status: c.status || String(c.narrative?.status || ''),
        profile: p, visual: c.visual, log
      });
    }
    setNewLogText('');
  };

  const saveEdit = (): void => {
    if (!editing) { return; }
    const id = editing.id.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { notify('请填写有效的角色 ID'); return; }
    const curRound = api.getRound();
    const profile: Record<string, unknown> = {
      ...editing.profile,
      log: editing.log.filter((l) => l.text.trim()).map((l) => ({ round: l.round ?? curRound, text: l.text.trim() }))
    };
    const patch: Record<string, unknown> = {
      tier: editing.tier || '配角',
      role: editing.role,
      status: editing.status,
      profile
    };
    void api.characters.upsert(id, patch, editing.visual, { name: editing.name.trim() || id })
      .then(() => { setEditing(null); notify('已保存角色「' + (editing.name.trim() || id) + '」'); }, (e: unknown) => notify('保存失败：' + String(e)));
  };

  const togglePresent = (cid: string): void => {
    if (!curScene) { return; }
    const next = presentSet.has(cid) ? curScene.present.filter((x) => x !== cid) : [...curScene.present, cid];
    void api.scene.updateCurrent({ present: next })
      .then(() => notify(presentSet.has(cid) ? '已设为离场（投影自动折叠）' : '已设为在场'), (e: unknown) => notify(String(e)));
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
          <Segmented size="sm" label="角色域筛选" value={filter} onValueChange={(v) => setFilter(v as typeof filter)} options={[
            { value: 'all', label: '全部' }, { value: 'present', label: '在场' }, { value: 'narr', label: '含叙事' }, { value: 'vis', label: '含视觉' }
          ]} />
        </Row>
        {!filtered.length ? (
          <Empty title="暂无匹配角色" description="可通过直出、二次处理或上方「新增角色」建档。" />
        ) : (
          <CardStack>
            {filtered.map((c) => {
              const exempt = c.tier === '主角';
              const inScene = presentSet.has(c.id);
              const outfitId = c.visual ? String(c.visual.activeOutfitId || '') : '';
              const relEntries = c.relations ? Object.entries(c.relations) : [];
              const linkedThreads = modes.threads !== 'off' ? threads.filter((t) => (t.links || []).includes(c.id)) : [];
              const rpg = (modes.characters !== 'off' && slices.char_rpg && c.rpg) ? (c.rpg as VarsCharRpg) : null;
              const nsfw = (modes.characters !== 'off' && slices.char_nsfw && c.nsfw) ? c.nsfw : null;
              return (
                <div key={c.id} style={{ display: 'grid', gap: 7, padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                  <Row>
                    <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{c.name || c.id}</strong>
                    <Badge>{'@' + c.id}</Badge>
                    {c.tier ? <Badge tone={exempt ? 'accent' : 'neutral'}>{c.tier}</Badge> : null}
                    {inScene ? <Badge tone="success">在场</Badge> : null}
                    {outfitId ? <Badge tone="info">{'衣柜：' + outfitId}</Badge> : null}
                    <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 5, flexWrap: 'wrap' }}>
                      {modes.scene !== 'off' ? (
                        <Button size="sm" variant={inScene ? 'primary' : 'ghost'} onClick={() => togglePresent(c.id)}>{inScene ? '设为离场' : '设为在场'}</Button>
                      ) : null}
                      <Button size="sm" onClick={() => openEdit(c)}>编辑</Button>
                      <Button size="sm" variant="danger" onClick={() => setDelTarget(c)}>删除</Button>
                    </span>
                  </Row>
                  {(c.role || c.status) ? (
                    <Note>{[c.role ? ('身份：' + c.role) : '', c.status ? ('状态：' + c.status) : ''].filter(Boolean).join(' · ')}</Note>
                  ) : null}
                  {c.profile?.goal || c.profile?.mind ? (
                    <Grid2>
                      {c.profile.goal ? (
                        <Note><strong>执念：</strong><SpoilerText text={String(c.profile.goal)} spoilerOn={spoilerOn} exempt={exempt} revealKey={'goal:' + c.id} revealed={revealed} onReveal={onReveal} label="执念 · 揭示" /></Note>
                      ) : null}
                      {c.profile.mind ? (
                        <Note><strong>心事：</strong><SpoilerText text={String(c.profile.mind)} spoilerOn={spoilerOn} exempt={exempt} revealKey={'mind:' + c.id} revealed={revealed} onReveal={onReveal} label="心事 · 揭示" /></Note>
                      ) : null}
                    </Grid2>
                  ) : null}
                  {linkedThreads.length ? (
                    <Row>
                      <Note>🔗 关联暗线：</Note>
                      {linkedThreads.map((t) => (
                        <button key={t.id} type="button" onClick={onJumpThread} style={{
                          padding: '2px 8px', borderRadius: 6, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                          border: 'var(--k-border-w) solid var(--k-accent)', background: 'var(--k-surface-0)', color: 'var(--k-accent)'
                        }}>{'⏳ ' + (spoilerOn && !exempt && t.visibility === 'hidden' && !revealed['thr:' + t.id] ? '隐藏暗线' : t.title) + ' (' + t.progress + '/' + t.maxSteps + ')'}</button>
                      ))}
                    </Row>
                  ) : null}
                  {relEntries.length ? (
                    <div style={{ display: 'grid', gap: 4 }}>
                      <Note>💬 单向人际（{relEntries.length}）：</Note>
                      <Row>
                        {relEntries.map(([rid, rel]) => (
                          <div key={rid} style={{ padding: '4px 8px', borderRadius: 6, background: 'var(--k-surface-0)', border: 'var(--k-border-w) solid var(--k-divider)', fontSize: 'var(--k-fs-xs)' }}>
                            <strong>{chars.find((x) => x.id === rid)?.name || rid}</strong>
                            {rel.label ? (' · ' + rel.label) : ''}
                            {slices.char_score && typeof rel.score === 'number' ? <Badge tone={rel.score >= 0 ? 'success' : 'danger'}>{(rel.score > 0 ? '+' : '') + rel.score}</Badge> : null}
                            {rel.note ? <> — <SpoilerText text={String(rel.note)} spoilerOn={spoilerOn} exempt={exempt} revealKey={'rel:' + c.id + ':' + rid} revealed={revealed} onReveal={onReveal} label="看法" /></> : null}
                          </div>
                        ))}
                      </Row>
                    </div>
                  ) : null}
                  {rpg ? (
                    <CollapseCard title={'🎲 数值与背包' + (rpg.rank ? (' · ' + rpg.rank) : '')} defaultOpen={false}>
                      <CardStack>
                        {rpg.meters && Object.keys(rpg.meters).length ? (
                          <Grid2>
                            {Object.entries(rpg.meters).map(([mk, mv]) => {
                              const isNum = mv && typeof mv === 'object' && typeof (mv as { cur?: number }).cur === 'number';
                              if (isNum) {
                                const obj = mv as { cur: number; max?: number };
                                const max = typeof obj.max === 'number' && obj.max > 0 ? obj.max : 100;
                                return (
                                  <div key={mk} style={{ display: 'grid', gap: 4, padding: '6px 8px', borderRadius: 6, background: 'var(--k-surface-0)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                                    <Row>
                                      <strong style={{ fontSize: 'var(--k-fs-xs)' }}>{mk}</strong>
                                      <Badge>{obj.cur + '/' + max}</Badge>
                                      <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
                                        <Button size="sm" variant="ghost" onClick={() => {
                                          void api.submitOps({ $inc: { ['@' + c.id + '.rpg.meters.' + mk + '.cur']: -5 } }).catch((e: unknown) => notify(String(e)));
                                        }}>-5</Button>
                                        <Button size="sm" variant="ghost" onClick={() => {
                                          void api.submitOps({ $inc: { ['@' + c.id + '.rpg.meters.' + mk + '.cur']: 5 } }).catch((e: unknown) => notify(String(e)));
                                        }}>+5</Button>
                                      </span>
                                    </Row>
                                    <div style={{ height: 6, borderRadius: 99, background: 'var(--k-divider)', overflow: 'hidden' }}>
                                      <div style={{ width: Math.max(0, Math.min(100, (obj.cur / max) * 100)) + '%', height: '100%', background: 'var(--k-accent)' }} />
                                    </div>
                                  </div>
                                );
                              }
                              return <Note key={mk}><strong>{mk}：</strong>{String(mv)}</Note>;
                            })}
                          </Grid2>
                        ) : null}
                        {rpg.stats && Object.keys(rpg.stats).length ? (
                          <Row>{Object.entries(rpg.stats).map(([sk, sv]) => <Badge key={sk}>{sk + ' ' + sv}</Badge>)}</Row>
                        ) : null}
                        {rpg.effects && Object.keys(rpg.effects).length ? (
                          <Row>
                            {Object.entries(rpg.effects).map(([ek, ev]) => (
                              <span key={ek} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 6, background: 'var(--k-surface-0)', border: 'var(--k-border-w) solid var(--k-divider)', fontSize: 'var(--k-fs-xs)' }}>
                                {ek + '：' + ev}
                                <Button size="sm" variant="ghost" onClick={() => {
                                  void api.submitOps({ $unset: ['@' + c.id + '.rpg.effects.' + ek] }).catch((e: unknown) => notify(String(e)));
                                }}>×</Button>
                              </span>
                            ))}
                          </Row>
                        ) : null}
                        {rpg.wallet && Object.keys(rpg.wallet).length ? (
                          <Row>
                            {Object.entries(rpg.wallet).map(([wk, wv]) => <Badge key={wk} tone="info">{wk + ' ' + wv}</Badge>)}
                            {chars.length > 1 && api.transferWallet ? (
                              <Button size="sm" onClick={() => {
                                const firstCur = Object.keys(rpg.wallet || {})[0] || '';
                                const target = chars.find((x) => x.id !== c.id);
                                if (firstCur && target) { setTransferDlg({ fromId: c.id, toId: target.id, currency: firstCur, amount: '10' }); }
                              }}>$transfer 转账</Button>
                            ) : null}
                          </Row>
                        ) : null}
                        {rpg.bag && Object.keys(rpg.bag).length ? (
                          <Row>
                            {Object.entries(rpg.bag).map(([bid, item]) => (
                              <button key={bid} type="button" onClick={() => {
                                void api.submitOps({ $set: { ['@' + c.id + '.rpg.bag.' + bid + '.equipped']: !item.equipped } }).catch((e: unknown) => notify(String(e)));
                              }} style={{
                                padding: '3px 8px', borderRadius: 6, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                                border: 'var(--k-border-w) solid ' + (item.equipped ? 'var(--k-accent)' : 'var(--k-divider)'),
                                background: item.equipped ? 'var(--k-selected)' : 'var(--k-surface-0)',
                                color: item.equipped ? 'var(--k-on-selected)' : 'var(--k-on)'
                              }}>
                                {(item.equipped ? '✓ ' : '') + (item.name || bid) + ' ×' + (item.count ?? 1)}
                              </button>
                            ))}
                          </Row>
                        ) : null}
                      </CardStack>
                    </CollapseCard>
                  ) : null}
                  {nsfw ? (
                    <CollapseCard title="🌙 亲密域 (nsfw)" defaultOpen={false}>
                      <Grid2>
                        <Note><strong>定位：</strong><SpoilerText text={String(nsfw.style || '')} spoilerOn={spoilerOn} exempt={exempt} revealKey={'ns:' + c.id + ':style'} revealed={revealed} onReveal={onReveal} /></Note>
                        <Note><strong>状态：</strong><SpoilerText text={String(nsfw.state || '')} spoilerOn={spoilerOn} exempt={exempt} revealKey={'ns:' + c.id + ':state'} revealed={revealed} onReveal={onReveal} /></Note>
                        <Note><strong>偏好：</strong><SpoilerText text={(nsfw.prefs || []).join('、')} spoilerOn={spoilerOn} exempt={exempt} revealKey={'ns:' + c.id + ':prefs'} revealed={revealed} onReveal={onReveal} /></Note>
                        <Note><strong>潜在：</strong><SpoilerText text={(nsfw.hiddenPrefs || []).join('、')} hidden spoilerOn={spoilerOn} revealKey={'ns:' + c.id + ':hp'} revealed={revealed} onReveal={onReveal} label="隐藏倾向 · 点击揭示" /></Note>
                      </Grid2>
                    </CollapseCard>
                  ) : null}
                </div>
              );
            })}
          </CardStack>
        )}
      </SettingSection>

      {transferDlg ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setTransferDlg(null); } }} title="货币守恒转账 ($transfer)" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setTransferDlg(null)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const d = transferDlg;
              const amt = Number(d.amount);
              if (!Number.isFinite(amt) || amt <= 0) { notify('请输入正数金额'); return; }
              void api.transferWallet?.(d.fromId, d.toId, d.currency, amt)
                .then(() => { setTransferDlg(null); notify('转账成功（总数守恒）'); }, (e: unknown) => notify('转账失败：' + String(e)));
            }}>确认转账</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8 }}>
            <Field label="接收角色">
              <Select size="sm" value={transferDlg.toId} onValueChange={(v) => setTransferDlg({ ...transferDlg, toId: v })} options={
                chars.filter((x) => x.id !== transferDlg.fromId).map((x) => ({ value: x.id, label: x.name || x.id }))
              } />
            </Field>
            <Field label={'金额（' + transferDlg.currency + '）'}>
              <TextField size="sm" type="number" min={1} value={transferDlg.amount} onChange={(e) => setTransferDlg({ ...transferDlg, amount: e.target.value })} />
            </Field>
          </div>
        </Dialog>
      ) : null}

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
              <Field label="阶层 (tier)">
                <Select size="sm" value={editing.tier} onValueChange={(v) => setEditing({ ...editing, tier: v })} options={[
                  { value: '主角', label: '主角（免折叠/免剧透）' }, { value: '核心', label: '核心' }, { value: '配角', label: '配角' }, { value: '龙套', label: '龙套' }
                ]} />
              </Field>
              <Field label="身份定位 (role)"><TextField size="sm" value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} /></Field>
            </Grid2>
            <Field label="此刻状态 (status)"><TextField size="sm" placeholder="如 在场·警戒 / 暂离·去往北城" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })} /></Field>
            <Grid2>
              {PROFILE_FIELDS.filter((f) => !f.multi).map((f) => (
                <Field key={f.key} label={f.label}>
                  <TextField size="sm" value={String(editing.profile[f.key] ?? '')} onChange={(e) => setEditing({ ...editing, profile: { ...editing.profile, [f.key]: e.target.value } })} />
                </Field>
              ))}
            </Grid2>
            {PROFILE_FIELDS.filter((f) => f.multi).map((f) => (
              <Field key={f.key} label={f.label}>
                <TextArea rows={2} value={String(editing.profile[f.key] ?? '')} onChange={(e) => setEditing({ ...editing, profile: { ...editing.profile, [f.key]: e.target.value } })} />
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
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)' }}>确定要删除角色「{delTarget.name || delTarget.id}」（@{delTarget.id}）吗？在场、人际、暗线与世界志引用将自动级联清理。</p>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── Tab 4：世界与场景（剧情暗线 / 世界志 / 场景时钟） ───────── */
function WorldTab({ api, notify, spoilerOn, revealed, onReveal, subTab, setSubTab }: {
  api: VarsHubBridge;
  notify: (m: string) => void;
  spoilerOn: boolean;
  revealed: Record<string, boolean>;
  onReveal: (k: string) => void;
  subTab: 'threads' | 'world' | 'scene';
  setSubTab: (s: 'threads' | 'world' | 'scene') => void;
}): React.JSX.Element {
  const threads = api.threads.list();
  const worldEntries = api.world ? api.world.list() : [];
  const chars = api.characters.list();
  const modes = api.getModes();
  const curScene = api.scene.getCurrent();
  const [sceneDraft, setSceneDraft] = React.useState<VarsSceneState>(() => ({
    calendar: '', year: '', month: '', day: '', weekday: '', festival: '',
    hour: '', minute: '', region: '', place: '', weather: '', temperature: '', present: [], locationId: null,
    ...(curScene || {})
  }));
  const [editThread, setEditThread] = React.useState<{ isNew: boolean; data: VarsThreadEntry } | null>(null);
  const [delThread, setDelThread] = React.useState<VarsThreadEntry | null>(null);
  const [worldFilter, setWorldFilter] = React.useState<'all' | VarWorldKind>('all');
  const [worldQuery, setWorldQuery] = React.useState('');
  const [editWorld, setEditWorld] = React.useState<{ isNew: boolean; data: VarsWorldEntry } | null>(null);
  const [delWorld, setDelWorld] = React.useState<VarsWorldEntry | null>(null);

  const sceneSig = JSON.stringify(curScene || null);
  React.useEffect(() => {
    setSceneDraft({
      calendar: '', year: '', month: '', day: '', weekday: '', festival: '',
      hour: '', minute: '', region: '', place: '', weather: '', temperature: '', present: [], locationId: null,
      ...(curScene || {})
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneSig]);

  const entityLabel = (id: string): string => {
    const ch = chars.find((x) => x.id === id);
    if (ch) { return '👤 ' + (ch.name || ch.id); }
    const w = worldEntries.find((x) => x.id === id);
    if (w) { return worldKindIcon(w.kind) + ' ' + w.name; }
    return id;
  };
  const allLinkOptions = [
    ...chars.map((c) => ({ id: c.id, label: '👤 ' + (c.name || c.id) })),
    ...worldEntries.map((w) => ({ id: w.id, label: worldKindIcon(w.kind) + ' ' + w.name }))
  ];
  const togglePresent = (cid: string): void => {
    setSceneDraft((prev) => ({
      ...prev,
      present: prev.present.includes(cid) ? prev.present.filter((x) => x !== cid) : [...prev.present, cid]
    }));
  };

  const wq = worldQuery.trim().toLowerCase();
  const filteredWorld = worldEntries.filter((w) => {
    if (worldFilter !== 'all' && w.kind !== worldFilter) { return false; }
    if (!wq) { return true; }
    return w.id.toLowerCase().includes(wq) || w.name.toLowerCase().includes(wq) || w.summary.toLowerCase().includes(wq);
  });

  const placeEntries = worldEntries.filter((w) => w.kind === '地点');

  return (
    <Stack>
      <Segmented size="sm" label="世界与场景子页" value={subTab} onValueChange={(v) => setSubTab(v as typeof subTab)} options={[
        { value: 'threads', label: '⏳ 剧情暗线 (' + threads.length + ')' },
        { value: 'world', label: '🌐 世界志 (' + worldEntries.length + ')' },
        { value: 'scene', label: '🕰️ 场景时钟' }
      ]} />

      {subTab === 'threads' ? (
        <SettingSection
          title={'⏳ 剧情暗线（' + threads.length + '/8）'}
          aside={<Button size="sm" variant="primary" disabled={!api.status().ready} onClick={() => setEditThread({
            isNew: true,
            data: { id: '', title: '', actor: '', status: 'active', progress: 0, maxSteps: 4, stage: '', trigger: '', visibility: 'hidden', links: [], log: [] }
          })}>新增暗线</Button>}>
          {!threads.length ? (
            <Empty title="暂无剧情暗线" description="离场角色或势力的跨回合推进可统一收归此处并关联 links。" />
          ) : (
            <CardStack>
              {threads.map((t) => {
                const isHidden = spoilerOn && t.visibility === 'hidden' && !revealed['thr-w:' + t.id];
                return (
                  <div key={t.id} style={{ display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                    <Row>
                      <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{t.title}</strong>
                      <Badge tone={t.status === 'active' ? 'accent' : t.status === 'resolved' ? 'success' : 'neutral'}>{t.status === 'active' ? '推进中' : t.status === 'resolved' ? '已结清' : '休眠'}</Badge>
                      <Badge tone={t.visibility === 'hidden' ? 'warning' : 'success'}>{t.visibility === 'known' ? '明线' : '暗线'}</Badge>
                      <Badge tone={t.progress >= t.maxSteps ? 'danger' : 'info'}>{t.progress + '/' + t.maxSteps}</Badge>
                      <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
                        <Button size="sm" disabled={t.progress <= 0} onClick={() => { void api.threads.step(t.id, -1).catch((e: unknown) => notify(String(e))); }}>-1</Button>
                        <Button size="sm" disabled={t.progress >= t.maxSteps} onClick={() => { void api.threads.step(t.id, 1).catch((e: unknown) => notify(String(e))); }}>+1</Button>
                        <Button size="sm" onClick={() => setEditThread({ isNew: false, data: { ...t, links: [...(t.links || [])], log: [...(t.log || [])] } })}>编辑</Button>
                        <Button size="sm" variant="danger" onClick={() => setDelThread(t)}>删</Button>
                      </span>
                    </Row>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {Array.from({ length: t.maxSteps }).map((_, i) => (
                        <span key={i} style={{ width: 16, height: 6, borderRadius: 3, background: i < t.progress ? (t.progress >= t.maxSteps ? 'var(--k-danger)' : 'var(--k-accent)') : 'var(--k-divider)' }} />
                      ))}
                    </div>
                    {isHidden ? (
                      <Note><SpoilerText text={t.stage || t.trigger || '暗线详情'} hidden spoilerOn revealKey={'thr-w:' + t.id} revealed={revealed} onReveal={onReveal} label="隐藏暗线详情 · 点击揭示" /></Note>
                    ) : (
                      (t.actor || t.stage || t.trigger) ? (
                        <Note>{[t.actor ? ('主体：' + t.actor) : '', t.stage ? ('阶段：' + t.stage) : '', t.trigger ? ('触发：' + t.trigger) : ''].filter(Boolean).join(' · ')}</Note>
                      ) : null
                    )}
                    {t.links && t.links.length ? (
                      <Row>{t.links.map((lid) => <Badge key={lid}>{entityLabel(lid)}</Badge>)}</Row>
                    ) : null}
                  </div>
                );
              })}
            </CardStack>
          )}
        </SettingSection>
      ) : null}

      {subTab === 'world' ? (
        <SettingSection
          title={'🌐 世界志（' + filteredWorld.length + '/' + worldEntries.length + ' · 上限 40）'}
          aside={<Button size="sm" variant="primary" disabled={!api.status().ready || !api.world} onClick={() => setEditWorld({
            isNew: true,
            data: { id: '', name: '', kind: '设定', summary: '', secret: '', known: true, status: '', parent: null, links: [], source: '玩家' }
          })}>+ 玩家铁律</Button>}>
          <Row>
            <span style={{ flex: '1 1 160px' }}><TextField size="sm" placeholder="搜索世界志…" value={worldQuery} onChange={(e) => setWorldQuery(e.target.value)} /></span>
            <Row>
              {(['all', ...WORLD_KINDS] as const).map((k) => (
                <button key={k} type="button" onClick={() => setWorldFilter(k)} style={{
                  padding: '3px 9px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                  border: 'var(--k-border-w) solid ' + (worldFilter === k ? 'var(--k-accent)' : 'var(--k-divider)'),
                  background: worldFilter === k ? 'var(--k-selected)' : 'var(--k-surface-1)',
                  color: worldFilter === k ? 'var(--k-on-selected)' : 'var(--k-on-muted)'
                }}>{k === 'all' ? '全部' : (worldKindIcon(k) + ' ' + k)}</button>
              ))}
            </Row>
          </Row>
          {!filteredWorld.length ? (
            <Empty title="暂无匹配世界志条目" description="可记录地点、势力、设定规则、秘密伏笔与关键神器；手动新增默认标记为「玩家铁律」。" />
          ) : (
            <CardStack>
              {filteredWorld.map((w) => {
                const isCurLoc = modes.scene !== 'off' && curScene?.locationId === w.id;
                const maskedCard = spoilerOn && !w.known && !revealed['wcard:' + w.id];
                const factionThreads = w.kind === '势力' ? threads.filter((t) => (t.links || []).includes(w.id)) : [];
                return (
                  <div key={w.id} style={{ display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid ' + (isCurLoc ? 'var(--k-accent)' : 'var(--k-divider)') }}>
                    <Row>
                      <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{worldKindIcon(w.kind) + ' ' + w.name}</strong>
                      <Badge>{w.kind}</Badge>
                      {w.source === '玩家' ? <Badge tone="accent">玩家铁律</Badge> : null}
                      {isCurLoc ? <Badge tone="success">当前地点</Badge> : null}
                      <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
                        {w.kind === '地点' && modes.scene !== 'off' && !isCurLoc ? (
                          <Button size="sm" variant="ghost" onClick={() => {
                            void api.scene.updateCurrent({ locationId: w.id, place: w.name }).then(() => notify('已设为当前地点（启用邻域裁剪）'), (e: unknown) => notify(String(e)));
                          }}>设为当前</Button>
                        ) : null}
                        <Button size="sm" onClick={() => setEditWorld({ isNew: false, data: { ...w, links: [...(w.links || [])] } })}>编辑</Button>
                        <Button size="sm" variant="danger" onClick={() => setDelWorld(w)}>删</Button>
                      </span>
                    </Row>
                    {maskedCard ? (
                      <Note><SpoilerText text={w.summary} spoilerOn revealKey={'wcard:' + w.id} revealed={revealed} onReveal={onReveal} label="主角尚未知晓 · 点击揭示" /></Note>
                    ) : (
                      <>
                        {w.summary ? <Note>{w.summary}</Note> : null}
                        {w.secret ? <Note><strong>真相：</strong><SpoilerText text={w.secret} hidden spoilerOn revealKey={'wsec:' + w.id} revealed={revealed} onReveal={onReveal} /></Note> : null}
                        <Row>
                          {w.status ? <Badge tone="warning">{w.status}</Badge> : null}
                          {w.parent ? <Badge>{'上级：' + entityLabel(w.parent)}</Badge> : null}
                          {w.links.map((lid) => <Badge key={lid}>{entityLabel(lid)}</Badge>)}
                        </Row>
                        {factionThreads.length ? (
                          <Row>
                            <Note>🔗 关联暗线：</Note>
                            {factionThreads.map((t) => (
                              <button key={t.id} type="button" onClick={() => setSubTab('threads')} style={{
                                padding: '2px 8px', borderRadius: 6, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                                border: 'var(--k-border-w) solid var(--k-accent)', background: 'var(--k-surface-0)', color: 'var(--k-accent)'
                              }}>{'⏳ ' + t.title + ' (' + t.progress + '/' + t.maxSteps + ')'}</button>
                            ))}
                          </Row>
                        ) : null}
                      </>
                    )}
                  </div>
                );
              })}
            </CardStack>
          )}
        </SettingSection>
      ) : null}

      {subTab === 'scene' ? (
        <SettingSection
          title="🕰️ 当前场景时钟"
          aside={<Button size="sm" variant="primary" disabled={!api.status().ready} onClick={() => {
            void api.scene.updateCurrent(sceneDraft).then(() => notify('已保存场景时钟'), (e: unknown) => notify('保存失败：' + String(e)));
          }}>保存场景</Button>}>
          <Grid2>
            {SCENE_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <TextField size="sm" value={String(sceneDraft[f.key] || '')} onChange={(e) => setSceneDraft({ ...sceneDraft, [f.key]: e.target.value })} />
              </Field>
            ))}
          </Grid2>
          {modes.world !== 'off' ? (
            <Field label="关联世界志地点 (locationId · 驱动邻域裁剪)">
              <Select size="sm" value={sceneDraft.locationId || '__none__'} onValueChange={(v) => setSceneDraft({ ...sceneDraft, locationId: v === '__none__' ? null : v })} options={[
                { value: '__none__', label: '（未关联地点）' },
                ...placeEntries.map((p) => ({ value: p.id, label: '📍 ' + p.name }))
              ]} />
            </Field>
          ) : null}
          <div style={{ display: 'grid', gap: 6, marginTop: 4 }}>
            <Note>在场角色（联动 SOLVE `refs`，删角色自动移出）：</Note>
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
      ) : null}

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
              <Field label="进度"><TextField size="sm" type="number" min={0} max={8} value={String(editThread.data.progress)} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, progress: Math.max(0, Math.min(8, Math.round(Number(e.target.value) || 0))) } })} /></Field>
              <Field label="总格数（2~8）"><TextField size="sm" type="number" min={2} max={8} value={String(editThread.data.maxSteps)} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, maxSteps: Math.max(2, Math.min(8, Math.round(Number(e.target.value) || 4))) } })} /></Field>
            </Grid2>
            {allLinkOptions.length ? (
              <Field label="关联实体 (links · 用于角色卡与势力卡反向聚合)">
                <Row>
                  {allLinkOptions.map((opt) => {
                    const cur = editThread.data.links || [];
                    const on = cur.includes(opt.id);
                    return (
                      <button key={opt.id} type="button" onClick={() => setEditThread({
                        ...editThread, data: { ...editThread.data, links: on ? cur.filter((x) => x !== opt.id) : [...cur, opt.id] }
                      })} style={{
                        padding: '2px 8px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                        border: 'var(--k-border-w) solid ' + (on ? 'var(--k-accent)' : 'var(--k-divider)'),
                        background: on ? 'var(--k-selected)' : 'var(--k-surface-1)',
                        color: on ? 'var(--k-on-selected)' : 'var(--k-on-muted)'
                      }}>{opt.label}</button>
                    );
                  })}
                </Row>
              </Field>
            ) : null}
          </div>
        </Dialog>
      ) : null}

      {editWorld ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setEditWorld(null); } }} title={editWorld.isNew ? '新增世界志条目' : ('编辑世界志：' + editWorld.data.name)} size="md"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setEditWorld(null)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const d = editWorld.data;
              const id = d.id.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
              if (!id || !d.name.trim()) { notify('请填写 ID 与名称'); return; }
              void api.world?.upsert(id, { ...d }).then(() => { setEditWorld(null); notify('已保存世界志条目'); }, (e: unknown) => notify('保存失败：' + String(e)));
            }}>保存</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8 }}>
            <Grid2>
              <Field label="条目 ID"><TextField size="sm" disabled={!editWorld.isNew} placeholder="如 w_rule_curfew" value={editWorld.data.id} onChange={(e) => setEditWorld({ ...editWorld, data: { ...editWorld.data, id: e.target.value } })} /></Field>
              <Field label="名称"><TextField size="sm" value={editWorld.data.name} onChange={(e) => setEditWorld({ ...editWorld, data: { ...editWorld.data, name: e.target.value } })} /></Field>
              <Field label="分类 (kind)">
                <Select size="sm" value={String(editWorld.data.kind)} onValueChange={(v) => setEditWorld({ ...editWorld, data: { ...editWorld.data, kind: v } })} options={WORLD_KINDS.map((k) => ({ value: k, label: worldKindIcon(k) + ' ' + k }))} />
              </Field>
              <Field label="来源 (source)">
                <Select size="sm" value={editWorld.data.source} onValueChange={(v) => setEditWorld({ ...editWorld, data: { ...editWorld.data, source: v === '玩家' ? '玩家' : '剧情' } })} options={[
                  { value: '玩家', label: '玩家铁律（AI 禁改删）' }, { value: '剧情', label: '剧情沉淀' }
                ]} />
              </Field>
            </Grid2>
            <Field label="表层内容 (summary)"><TextArea rows={2} value={editWorld.data.summary} onChange={(e) => setEditWorld({ ...editWorld, data: { ...editWorld.data, summary: e.target.value } })} /></Field>
            <Field label="幕后真相 (secret · 防全知)"><TextArea rows={2} value={editWorld.data.secret} onChange={(e) => setEditWorld({ ...editWorld, data: { ...editWorld.data, secret: e.target.value } })} /></Field>
            <Grid2>
              <Field label="状态 (status)"><TextField size="sm" value={editWorld.data.status} onChange={(e) => setEditWorld({ ...editWorld, data: { ...editWorld.data, status: e.target.value } })} /></Field>
              <Field label="上级归属 (parent)">
                <Select size="sm" value={editWorld.data.parent || '__none__'} onValueChange={(v) => setEditWorld({ ...editWorld, data: { ...editWorld.data, parent: v === '__none__' ? null : v } })} options={[
                  { value: '__none__', label: '（无上级）' },
                  ...worldEntries.filter((x) => x.id !== editWorld.data.id).map((x) => ({ value: x.id, label: worldKindIcon(x.kind) + ' ' + x.name }))
                ]} />
              </Field>
            </Grid2>
            <SettingRow label="主角已知 (known)" description="关闭时，防剧透模式下整卡折叠" control={<Switch size="sm" checked={editWorld.data.known} onCheckedChange={(v) => setEditWorld({ ...editWorld, data: { ...editWorld.data, known: v } })} />} />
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

      {delWorld ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setDelWorld(null); } }} title="确认删除世界志条目" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setDelWorld(null)}>取消</Button>
            <Button size="sm" variant="danger" onClick={() => {
              const w = delWorld; setDelWorld(null);
              void api.world?.remove(w.id).then(() => notify('已删除「' + w.name + '」'), (e: unknown) => notify('删除失败：' + String(e)));
            }}>确认删除</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)' }}>确定要删除「{delWorld.name}」（@{delWorld.id}）吗？关联的地点/引用将自动清理。</p>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── Tab 5：历史与调试 ───────── */
function DebugTab({ api, notify }: { api: VarsHubBridge; notify: (m: string) => void }): React.JSX.Element {
  const [viewMode, setViewMode] = React.useState<'state' | 'schema' | 'guide' | 'feedback' | 'visual'>('state');
  const [sandboxInput, setSandboxInput] = React.useState('[\n  { "$createEntity": { "world.w_demo": { "$from": "@tpl_world_entry", "name": "沙盒测试设定", "kind": "设定", "summary": "测试 Schema v5" } } }\n]');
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

export function VarsPanel({ api, onClose, tab: tab0, onTabChange, compactQuery = '(max-width: 1000px)', defaultSize = { w: 920, h: 780 } }: VarsPanelProps): React.JSX.Element {
  useLive(api);
  const [compact, setNarrow] = usePanelLayout(compactQuery, defaultSize.w);
  const [tab, setTab] = usePersistedTab('vars', 'overview', ['overview', 'postproc', 'characters', 'world', 'debug'], tab0);
  const [worldSub, setWorldSub] = React.useState<'threads' | 'world' | 'scene'>('threads');
  const [revealed, setRevealed] = React.useState<Record<string, boolean>>({});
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
  const spoilerOn = api.getSpoilerMode ? api.getSpoilerMode() : true;
  const onReveal = React.useCallback((k: string) => setRevealed((prev) => ({ ...prev, [k]: true })), []);

  const headerBadge = (
    <Row>
      <Button size="sm" variant={spoilerOn ? 'ghost' : 'default'} onClick={() => {
        if (api.setSpoilerMode) {
          const next = api.setSpoilerMode(!spoilerOn);
          if (next) { setRevealed({}); }
          notify(next ? '已开启防剧透（主角豁免）' : '已切换至上帝视角');
        }
      }}>{spoilerOn ? '🙈 防剧透' : '👁 上帝视角'}</Button>
      <Badge tone={st.dirty ? 'danger' : st.ready ? 'success' : 'warning'}>
        {st.dirty ? '分叉' : st.ready ? ('R' + (st.round ?? api.getRound())) : '离线'}
      </Badge>
    </Row>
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
            {
              value: 'characters',
              label: tabLabel('users', '角色档案'),
              content: <CharactersTab api={api} notify={notify} spoilerOn={spoilerOn} revealed={revealed} onReveal={onReveal} onJumpThread={() => { setWorldSub('threads'); handleTab('world'); }} />
            },
            {
              value: 'world',
              label: tabLabel('clock', '世界与场景'),
              content: <WorldTab api={api} notify={notify} spoilerOn={spoilerOn} revealed={revealed} onReveal={onReveal} subTab={worldSub} setSubTab={setWorldSub} />
            },
            { value: 'debug', label: tabLabel('terminal', '历史与调试'), content: <DebugTab api={api} notify={notify} /> }
          ]}
        />
        {toast ? <Toast key={toast.n} message={toast.msg} onClose={() => setToast(null)} /> : null}
      </Panel>
    </CopyCtx.Provider>
  );
}
