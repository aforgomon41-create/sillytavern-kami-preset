/**
 * 「🧬 变量」统一面板（Schema v6 · 定义 kami-official-v1）。
 * 移植 SOLVE 官方状态栏布局与声明式交互，融合卡密预设剧情线与二次处理：
 *   - 8 大主视图页签：主角 / 社交 / 剧情线 / 地图 / 设定 / 势力 / 建筑 / 图鉴
 *   - 标题栏 ⚙ 设置切换 5 大设置页签：模块开关 / 二次处理 / 上限设置 / 显示与存档 / 历史与调试
 *   - 无悬浮概览条/圆点，无 BGM 音乐库，无外部生图接口
 */
import * as React from 'react';
import {
  Badge, Button, CollapseCard, Dialog, Empty, Field, ICONS, NavList, Panel, Segmented, Select,
  SettingRow, SettingSection, Switch, Tabs, TextArea, TextField, Toast, TooltipProvider,
  usePanelLayout, usePersistedTab,
} from '../ds';
import { CopyCtx, ModelConfig, mergeCopy } from './llm-config';
import { PostProcPanel } from './postproc-panel';
import { kamiSolveKit } from './solve-kit';
import { KitProvider } from './solve-statusbar/kit';
import type { CompiledDefinition, Json, LogicalState } from './solve-statusbar/helpers';
import { RefChip } from './solve-statusbar/fields';
import {
  CollapseList, InteractLayer, MapItem, ModelContext, NavigateContext, Overview, PendingNarration,
  RelationGraph, StatusModel, useInteract, type Focus, type Interact,
} from './solve-statusbar/views';
import { PlayerSheet, type SheetItem } from './solve-statusbar/sheet';
import { Codex, type CodexCategory } from './solve-statusbar/codex';
import { Spoiler, Timeline, part, solve, useWide } from './solve-statusbar/widgets';
import type { Live } from './toolbox-types';
import type {
  VarAttrSystemId, VarModuleId, VarModuleMode, VarScaleModeId, VarSliceId,
  VarThreadKind, VarsHubBridge, VarsThreadEntry,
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
const Grid2 = ({ children }: { children: React.JSX.Element | React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 8 }}>{children}</div>
);
const Note = ({ children, tone }: { children: React.ReactNode; tone?: 'danger' | 'warning' }): React.JSX.Element => (
  <p style={{ color: tone ? 'var(--k-' + tone + ')' : 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)', margin: 0, lineHeight: 1.5 }}>{children}</p>
);

function useLive(src: Live | null | undefined): number {
  const sub = React.useCallback((fn: () => void) => (src ? src.subscribe(fn) : () => undefined), [src]);
  return React.useSyncExternalStore(sub, () => (src ? src.version() : 0));
}

const MAIN_TABS = ['主角', '社交', '剧情线', '地图', '设定', '势力', '建筑', '图鉴'] as const;
const SETTINGS_TABS = ['modules', 'postproc', 'limits', 'display', 'debug'] as const;
const MAX_DELTA_LABELS: Record<string, string> = {
  'threads.*.progress': '剧情线单次推进上限',
  'characters.*.relations.*.affection': '角色好感单次变化上限',
  'factions.*.reputation.*.value': '势力声望单次变化上限',
};
function normalizeMainTab(t: string | undefined): string | undefined {
  if (!t) return undefined;
  if (t === '世界' || t === 'world') return '设定';
  return MAIN_TABS.includes(t as (typeof MAIN_TABS)[number]) ? t : undefined;
}

const MODULE_META: Array<{ id: VarModuleId; title: string; note: Record<VarModuleMode, string> }> = [
  {
    id: 'scene',
    title: '🕰️ 场景时钟',
    note: { off: '关闭时间、天气与场景时计', inline: '随主模型 <scene_state> 直出（可直接在场景时计前端点击编辑）', postproc: '并入统一二次处理请求，写回楼层场景' },
  },
  {
    id: 'characters',
    title: '👥 角色与社交',
    note: { off: '角色档案、驱动力、社交关系与子开关同步休眠', inline: '随主模型 <kami_vars> 直出（合并核心档案、目标规划与单向社交）', postproc: '并入统一二次处理请求，由副模型维护' },
  },
  {
    id: 'threads',
    title: '⏳ 剧情线',
    note: { off: '停用明线、暗线与平行线推进', inline: '随主模型 <kami_vars> 直出（明线 / 暗线 / 平行线）', postproc: '并入统一二次处理请求，由副模型推进' },
  },
  {
    id: 'map',
    title: '🗺️ 地图',
    note: { off: '停用地点连通边与探索状态维护', inline: '随主模型 <kami_vars> 直出（places 连通与 discovered）', postproc: '并入统一二次处理请求，由副模型维护' },
  },
  {
    id: 'world',
    title: '🌐 世界',
    note: { off: '设定 lore、势力 factions 与建筑 buildings 同步休眠', inline: '随主模型 <kami_vars> 直出（保护玩家设定）', postproc: '并入统一二次处理请求，由副模型沉淀' },
  },
  {
    id: 'illustration',
    title: '🎨 插图与衣柜',
    note: { off: '视觉衣柜与分镜缓存休眠', inline: '开启预设「🎨 文生图」直出标签', postproc: '并入统一二次处理请求，维护衣柜与插图' },
  },
];

const CHAR_SLICE_META: Array<{ id: VarSliceId; label: string; hint: string }> = [
  { id: 'drives', label: '🎯 目标与规划', hint: '远期目标、近期目标、想法与规划清单' },
  { id: 'social', label: '💞 社交关系', hint: '单向关系、好感度、印象、约定与关键事件' },
  { id: 'rp', label: '🎲 角色扮演 (RPG)', hint: '位阶、属性体系、量表、状态效果与能力等级' },
  { id: 'assets', label: '🎒 背包与资产', hint: '独立开关：根物品表、装备/消耗/货币/唯一物与建筑寄存' },
  { id: 'nsfw', label: '🌙 亲密域 (NSFW)', hint: '情欲、性癖、潜在倾向与部位开发状态' },
];
const WORLD_SLICE_META: Array<{ id: VarSliceId; label: string; hint: string }> = [
  { id: 'lore', label: '📜 设定', hint: '世界观、历史、规则、秘密与传闻' },
  { id: 'factions', label: '🏛️ 势力', hint: '组织、声望与势力外交关系' },
  { id: 'buildings', label: '🏠 建筑', hint: '住宅、商铺、仓库与可寄存据点' },
];

const ATTR_OPTIONS: Array<{ id: VarAttrSystemId; label: string }> = [
  { id: 'attr_none', label: '不使用' },
  { id: 'attr_dnd', label: 'DND' },
  { id: 'attr_wod', label: 'WOD' },
  { id: 'attr_fate', label: 'FATE' },
  { id: 'attr_fu', label: 'FU' },
  { id: 'attr_coc', label: 'COC' },
];

const SCALE_OPTIONS: Array<{ id: VarScaleModeId; label: string }> = [
  { id: 'scale_num', label: '数值进度条' },
  { id: 'scale_text', label: '文字描述' },
];

function threadKindLabel(v: VarThreadKind): string {
  if (v === 'known') return '明线';
  if (v === 'parallel') return '平行线';
  return '暗线';
}
function threadKindTone(v: VarThreadKind): 'success' | 'warning' | 'info' {
  if (v === 'known') return 'success';
  if (v === 'parallel') return 'info';
  return 'warning';
}
function worldKindIcon(kind: string): string {
  if (kind === '地点') return '📍';
  if (kind === '势力') return '🏛️';
  if (kind === '秘密') return '🔒';
  if (kind === '器物') return '🗡️';
  return '📜';
}

interface SolveListLimitItem {
  max?: number;
  warn?: number;
  label?: string;
  default?: { max?: number; warn?: number };
}
interface SolveSettingsShape {
  maxDelta?: Record<string, { value?: number; default?: number }>;
  lists?: Record<string, SolveListLimitItem>;
}

const FALLBACK_PLAYER_SHEET: SheetItem = {
  sheet: 'characters',
  id: '$user',
  subtitle: 'alias',
  badges: ['rank', 'role'],
  tags: 'tags',
  vitals: ['gauges', 'gaugesText'],
  status: 'condition',
  effects: 'effects',
  currency: 'items',
  currencyType: '货币',
  pages: [
    { label: '属性', paths: ['attributes_dnd', 'attributes_wod', 'attributes_fate', 'attributes_fu', 'attributes_coc', 'special'] },
    { label: '能力', paths: ['abilities'] },
    { label: '背包', paths: ['items'], as: 'inventory' },
    { label: '任务', paths: ['longGoal', 'shortGoal', 'thoughts', 'plan'], as: 'quests', groups: [{ label: '目标', paths: ['longGoal', 'shortGoal'] }] },
    { label: '档案', paths: ['age', 'intro', 'appearance'] },
    { label: '私密', paths: ['nsfw'] },
  ],
};

const FALLBACK_CODEX: CodexCategory[] = [
  {
    prefabs: 'character', into: 'characters', label: '角色', origin: 'origin', badges: ['role'],
    pages: [
      { label: '概况', paths: ['condition', 'age', 'tags', 'intro', 'appearance'] },
      { label: '能力', paths: ['rank', 'gauges', 'gaugesText', 'effects', 'attributes_dnd', 'attributes_wod', 'attributes_fate', 'attributes_fu', 'attributes_coc', 'special', 'abilities'] },
      { label: '物品', paths: ['items'], as: 'inventory' },
    ],
  },
  { collection: 'items', module: 'assets', label: '物品', group: 'type', holders: ['characters.*.items'] },
  { collection: 'abilities', module: 'rp', label: '能力', group: 'kind', holders: ['characters.*.abilities'] },
];

function normalizeThreadLog(log: ReadonlyArray<VarsThreadEntry['log'][number] | string> | undefined): Array<{ round: number; text: string }> {
  const out: Array<{ round: number; text: string }> = [];
  for (const item of log || []) {
    if (typeof item === 'string') {
      const txt = item.trim();
      if (txt) out.push({ round: 0, text: txt });
    } else if (item && typeof item === 'object') {
      const txt = String(item.text ?? item.event ?? item.note ?? '').trim();
      const rd = typeof item.round === 'number' ? item.round : (typeof item._round === 'number' ? item._round : 0);
      if (txt) out.push({ round: rd, text: txt });
    }
  }
  return out;
}

function ThreadEntityChip({ id, model, fallbackLabel }: { id: string; model: StatusModel | null; fallbackLabel: (x: string) => string }): React.JSX.Element {
  if (model) {
    return <RefChip id={id} />;
  }
  return <Badge>{fallbackLabel(id)}</Badge>;
}

/* ───────── 剧情线（对齐 SOLVE master-detail / CollapseCard 视觉语言） ───────── */
const THREAD_STATUS_ORDER: Array<'active' | 'paused' | 'resolved' | 'failed'> = ['active', 'paused', 'resolved', 'failed'];
function normalizeThreadStatus(s: VarsThreadEntry['status']): 'active' | 'paused' | 'resolved' | 'failed' {
  if (s === 'dormant' || s === 'paused') return 'paused';
  if (s === 'resolved' || s === 'failed') return s;
  return 'active';
}
function threadStatusMeta(s: VarsThreadEntry['status']): { text: string; tone: 'accent' | 'success' | 'danger' | 'neutral' } {
  const n = normalizeThreadStatus(s);
  if (n === 'active') return { text: '推进中', tone: 'accent' };
  if (n === 'resolved') return { text: '已结清', tone: 'success' };
  if (n === 'failed') return { text: '已失败', tone: 'danger' };
  return { text: '暂停', tone: 'neutral' };
}

function ThreadDetailContent({
  t, model, spoilerOn, fallbackLabel, ready, onStep, onResolve, onEdit, onDelete, showHeader = true,
}: {
  t: VarsThreadEntry; model: StatusModel | null; spoilerOn: boolean;
  fallbackLabel: (id: string) => string; ready: boolean;
  onStep: (delta: number) => void; onResolve: () => void; onEdit: () => void; onDelete: () => void;
  showHeader?: boolean;
}): React.JSX.Element {
  const normStatus = normalizeThreadStatus(t.status);
  const sb = threadStatusMeta(normStatus);
  const isFull = normStatus === 'active' && t.progress >= t.maxSteps;
  const masked = spoilerOn && t.visibility !== 'known';
  if (masked) {
    return <Spoiler key={t.id} label="揭示剧情线">
      <ThreadDetailContent {...{ t, model, fallbackLabel, ready, onStep, onResolve, onEdit, onDelete }} spoilerOn={false} />
    </Spoiler>;
  }
  const segments = Math.min(24, t.maxSteps);
  const logEntries = normalizeThreadLog(t.log);

  const infoBody = (
    <>
      {t.actor || t.stage ? (
        <div {...solve('fields')}>
          {t.actor ? (
            <div {...solve('field', { layout: 'inline' })}>
              <span {...part('label')}>推进方</span>
              <span {...part('value')}><span {...solve('text')}>{t.actor}</span></span>
            </div>
          ) : null}
          {t.stage ? (
            <div {...solve('field', { layout: 'inline' })}>
              <span {...part('label')}>当前阶段</span>
              <span {...part('value')}><span {...solve('text')}>{t.stage}</span></span>
            </div>
          ) : null}
        </div>
      ) : null}
      {t.trigger ? (
        <div className="kv-thread-trigger" data-full={isFull ? '' : undefined}>
          <small>满格触发</small>
          {t.trigger}
        </div>
      ) : null}
      {logEntries.length ? (
        <div className="kv-thread-subsec">
          <h5>推进记录<small>{logEntries.length}</small></h5>
          <Timeline entries={logEntries} />
        </div>
      ) : null}
    </>
  );

  return (
    <div className="kv-thread-detail">
      {showHeader ? (
        <header className="kv-thread-detail-head">
          <h3 className="kv-thread-detail-title">{t.title}</h3>
          <Badge tone={sb.tone}>{sb.text}</Badge>
          <Badge tone={threadKindTone(t.visibility)}>{threadKindLabel(t.visibility)}</Badge>
          <span className="kv-thread-detail-actions">
            <Button size="sm" variant="ghost" onClick={onEdit}>编辑</Button>
            <Button size="sm" variant="danger" onClick={onDelete}>删除</Button>
          </span>
        </header>
      ) : null}

      <div className="kv-thread-clock" data-full={isFull ? '' : undefined}>
        <div className="kv-thread-clock-head">
          <span className="kv-thread-clock-label">推进进度</span>
          <span className="kv-thread-clock-num">
            {t.progress}<small> / {t.maxSteps}</small>
          </span>
          {isFull ? <Badge tone="danger">⚡ 已满格 · 待兑现</Badge> : null}
          <span className="kv-thread-stepper">
            <Button size="sm" aria-label="进度减一" disabled={!ready || t.progress <= 0} onClick={() => onStep(-1)}>−</Button>
            <Button size="sm" aria-label="进度加一" disabled={!ready || t.progress >= t.maxSteps} onClick={() => onStep(1)}>+</Button>
            {isFull ? <Button size="sm" variant="primary" disabled={!ready} onClick={onResolve}>标记结清</Button> : null}
          </span>
        </div>
        <div className="kv-thread-track" role="progressbar" aria-valuenow={t.progress} aria-valuemin={0} aria-valuemax={t.maxSteps} aria-label={t.title + ' 进度'}>
          {Array.from({ length: segments }).map((_, i) => (
            <span
              key={i}
              className="kv-thread-step"
              data-on={(i + 1) * t.maxSteps <= t.progress * segments ? '' : undefined}
              data-kind={t.visibility}
              data-full={isFull ? '' : undefined}
            />
          ))}
        </div>
      </div>

      {!showHeader ? (
        <Row>
          <Button size="sm" variant="ghost" onClick={onEdit}>编辑</Button>
          <Button size="sm" variant="danger" onClick={onDelete}>删除</Button>
        </Row>
      ) : null}

      {t.links && t.links.length ? (
        <div className="kv-thread-subsec">
          <h5>关联实体<small>{t.links.length}</small></h5>
          <span {...solve('chips')}>
            {t.links.map((lid) => (
              <ThreadEntityChip key={lid} id={lid} model={model} fallbackLabel={fallbackLabel} />
            ))}
          </span>
        </div>
      ) : null}

      {t.actor || t.stage || t.trigger || logEntries.length ? (
        infoBody
      ) : null}
    </div>
  );
}

function ThreadsTab({ api, notify, spoilerOn, focus }: {
  api: VarsHubBridge; notify: (m: string) => void; spoilerOn: boolean; focus?: Focus;
}): React.JSX.Element {
  const model = React.useContext(ModelContext);
  const liveInteract = useInteract();
  const threads = api.threads.list();
  const worldEntries = api.world ? api.world.list() : [];
  const chars = api.characters.list();
  const st = api.status();
  const settings = api.getSettings() as SolveSettingsShape | null;
  const threadMax = settings?.lists?.['threads']?.max ?? 30;
  const [box, roomy] = useWide<HTMLElement>(860);
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'active' | 'ended'>('all');
  const [kindFilter, setKindFilter] = React.useState<'all' | VarThreadKind>('all');
  const [query, setQuery] = React.useState('');
  const [sel, setSel] = React.useState<string | undefined>();
  const [openSet, setOpenSet] = React.useState<Set<string>>(new Set());
  const [editThread, setEditThread] = React.useState<{ isNew: boolean; data: VarsThreadEntry } | null>(null);
  const [delThread, setDelThread] = React.useState<VarsThreadEntry | null>(null);

  React.useEffect(() => {
    if (!focus || focus.path[0] !== 'threads') return;
    const tid = focus.path[1];
    if (!tid) return;
    setStatusFilter('all');
    setKindFilter('all');
    setQuery('');
    setSel(tid);
    setOpenSet((prev) => new Set(prev).add(tid));
  }, [focus]);

  const fallbackLabel = React.useCallback((id: string): string => {
    if (model) {
      const nm = model.entityName(id);
      if (nm && nm !== id) return nm;
    }
    const ch = chars.find((x) => x.id === id);
    if (ch) return ch.name || ch.id;
    const w = worldEntries.find((x) => x.id === id);
    if (w) return w.name;
    return id;
  }, [model, chars, worldEntries]);

  const allLinkOptions = React.useMemo(() => {
    const out: Array<{ id: string; label: string }> = [];
    const seen = new Set<string>();
    const pushCol = (col: string, icon: string, nameKey: 'name' | 'title') => {
      if (!model) return;
      const map = (model.value([col]) as Record<string, Record<string, unknown>> | undefined) ?? {};
      for (const id of Object.keys(map)) {
        if (seen.has(id)) continue;
        seen.add(id);
        const nm = String(map[id]?.[nameKey] || map[id]?.['name'] || id);
        out.push({ id, label: icon + ' ' + nm });
      }
    };
    if (model) {
      pushCol('characters', '👤', 'name');
      pushCol('places', '📍', 'name');
      pushCol('factions', '🏛️', 'name');
      pushCol('lore', '📜', 'title');
      pushCol('buildings', '🏠', 'name');
    } else {
      for (const c of chars) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        out.push({ id: c.id, label: '👤 ' + (c.name || c.id) });
      }
      for (const w of worldEntries) {
        if (seen.has(w.id)) continue;
        seen.add(w.id);
        out.push({ id: w.id, label: worldKindIcon(w.kind) + ' ' + w.name });
      }
    }
    return out;
  }, [model, chars, worldEntries]);

  const activeCount = threads.filter((t) => normalizeThreadStatus(t.status) === 'active').length;
  const q = query.trim().toLowerCase();
  const filtered = threads.filter((t) => {
    const ns = normalizeThreadStatus(t.status);
    if (statusFilter === 'active' && ns !== 'active') return false;
    if (statusFilter === 'ended' && ns !== 'resolved' && ns !== 'failed') return false;
    if (kindFilter !== 'all' && t.visibility !== kindFilter) return false;
    if (!q) return true;
    const masked = spoilerOn && t.visibility !== 'known';
    if (masked) return false;
    const hay = [
      t.title,
      t.id,
      masked ? '' : t.actor,
      masked ? '' : t.stage,
      masked ? '' : t.trigger,
      ...(t.links || []).map((lid) => fallbackLabel(lid)),
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });

  const sections = THREAD_STATUS_ORDER
    .map((key) => ({
      key,
      label: threadStatusMeta(key).text,
      items: filtered.filter((t) => normalizeThreadStatus(t.status) === key),
    }))
    .filter((s) => s.items.length > 0);

  const openCreate = (): void => {
    setEditThread({
      isNew: true,
      data: { id: '', title: '', actor: '', status: 'active', progress: 0, maxSteps: 4, stage: '', trigger: '', visibility: 'hidden', links: [], log: [] },
    });
  };
  const openEdit = (t: VarsThreadEntry): void => {
    setEditThread({ isNew: false, data: { ...t, status: normalizeThreadStatus(t.status), links: [...(t.links || [])], log: [...(t.log || [])] } });
  };
  const handleStep = (t: VarsThreadEntry, delta: number): void => {
    const nextProg = Math.max(0, Math.min(t.maxSteps, t.progress + delta));
    const diff = nextProg - t.progress;
    if (diff === 0) return;
    if (liveInteract) {
      void liveInteract.perform({
        title: (diff > 0 ? '推进' : '回退') + '剧情线「' + t.title + '」',
        ops: [{ $inc: { ['@' + t.id + '.progress']: diff } }],
        narrate: '玩家将剧情线「' + t.title + '」的进度调整为 ' + nextProg + '/' + t.maxSteps,
      }).then((r) => {
        if (!r.ok) notify('调整失败：' + r.error);
      });
      return;
    }
    void api.threads.step(t.id, diff).catch((e: unknown) => notify(String(e)));
  };
  const handleResolve = (t: VarsThreadEntry): void => {
    if (liveInteract) {
      void liveInteract.perform({
        title: '结清剧情线「' + t.title + '」',
        ops: [{ $set: { ['@' + t.id + '.status']: 'resolved' } }],
        narrate: '玩家将剧情线「' + t.title + '」标记为已结清',
      }).then((r) => {
        if (!r.ok) notify('结清失败：' + r.error);
      });
      return;
    }
    void api.threads.upsert(t.id, { ...t, status: 'resolved' }).then(
      () => notify('已结清剧情线「' + t.title + '」'),
      (e: unknown) => notify('结清失败：' + String(e)),
    );
  };

  const renderRowSummary = (t: VarsThreadEntry): { name: React.ReactNode; meta: React.ReactNode } => {
    const ns = normalizeThreadStatus(t.status);
    const isFull = ns === 'active' && t.progress >= t.maxSteps;
    const pct = Math.max(0, Math.min(100, (t.progress / Math.max(1, t.maxSteps)) * 100));
    return {
      name: (
        <span className="kv-thread-row-main">
          <span className="kv-thread-dot" data-kind={t.visibility} aria-hidden="true" />
          <span className="kv-thread-row-title">{spoilerOn && t.visibility !== 'known' ? threadKindLabel(t.visibility) + ' #' + (threads.indexOf(t) + 1) : t.title}</span>
        </span>
      ),
      meta: (
        <span {...solve('entity-meta')}>
          <Badge tone={threadKindTone(t.visibility)}>{threadKindLabel(t.visibility)}</Badge>
          <span className="kv-thread-row-prog" data-full={isFull ? '' : undefined}>
            <span className="kv-thread-mini-bar" data-kind={t.visibility} data-full={isFull ? '' : undefined} aria-hidden="true">
              <i style={{ width: pct + '%' }} />
            </span>
            <span>{t.progress}/{t.maxSteps}</span>
          </span>
        </span>
      ),
    };
  };

  const toolbar = (
    <>
      <div {...solve('list-head')}>
        <h4 {...part('title')}>
          剧情线
          <small>未结案 {threads.filter((t) => ['active', 'paused'].includes(normalizeThreadStatus(t.status))).length} / {threadMax} · 共 {threads.length} 条</small>
        </h4>
        <div className="kv-thread-toolbar-actions">
          <Segmented
            size="sm"
            label="剧情线状态筛选"
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as 'all' | 'active' | 'ended')}
            options={[
              { value: 'all', label: '全部 ' + threads.length },
              { value: 'active', label: '推进中 ' + activeCount },
              { value: 'ended', label: '已完结 ' + threads.filter((x) => ['resolved', 'failed'].includes(normalizeThreadStatus(x.status))).length },
            ]}
          />
          <input
            type="search"
            {...solve('search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索剧情线"
            aria-label="搜索剧情线"
          />
          <Button size="sm" variant="primary" disabled={!st.ready} onClick={openCreate}>+ 新增剧情线</Button>
        </div>
      </div>
      <div {...solve('cats')} role="group" aria-label="剧情线类型">
        {(
          [
            { id: 'all', label: '全部', count: threads.length },
            { id: 'known', label: '明线', count: threads.filter((x) => x.visibility === 'known').length },
            { id: 'hidden', label: '暗线', count: threads.filter((x) => x.visibility === 'hidden').length },
            { id: 'parallel', label: '平行线', count: threads.filter((x) => x.visibility === 'parallel').length },
          ] as const
        ).map((it) => (
          <button key={it.id} type="button" {...solve('cat')} aria-pressed={kindFilter === it.id} onClick={() => setKindFilter(it.id)}>
            {it.label}
            <small>{it.count}</small>
          </button>
        ))}
      </div>
    </>
  );

  const current = filtered.find((t) => t.id === sel) || filtered[0] || null;

  return (
    <div data-solve="tab">
      <section ref={box} {...solve('group', roomy ? { layout: 'split' } : {})}>
        {toolbar}
        {!filtered.length ? (
          <Empty title={threads.length ? '没有匹配的剧情线' : '还没有剧情线'} description="可统一追踪明线、幕后暗线，以及叙事视角外随时间自然推进的平行线。" />
        ) : roomy ? (
          <div {...solve('master')}>
            <nav {...part('index')} aria-label="剧情线">
              {sections.map((sec) => (
                <React.Fragment key={sec.key}>
                  <h5 {...part('section')}>
                    {sec.label}
                    <small>{sec.items.length}</small>
                  </h5>
                  {sec.items.map((t) => {
                    const r = renderRowSummary(t);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        {...solve('index-row')}
                        aria-current={current?.id === t.id ? 'true' : undefined}
                        onClick={() => setSel(t.id)}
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
              {current ? (
                <ThreadDetailContent
                  key={current.id}
                  t={current}
                  model={model}
                  spoilerOn={spoilerOn}
                  fallbackLabel={fallbackLabel}
                  ready={st.ready}
                  onStep={(d) => handleStep(current, d)}
                  onResolve={() => handleResolve(current)}
                  onEdit={() => openEdit(current)}
                  onDelete={() => setDelThread(current)}
                />
              ) : (
                <div {...part('placeholder')}>请选择一条剧情线</div>
              )}
            </article>
          </div>
        ) : (
          sections.map((sec) => (
            <React.Fragment key={sec.key}>
              <h5 {...solve('list-section')}>
                {sec.label}
                <small>{sec.items.length}</small>
              </h5>
              <div {...solve('stack')}>
                {sec.items.map((t) => {
                  const r = renderRowSummary(t);
                  const isOpen = openSet.has(t.id);
                  return (
                    <div key={t.id} {...solve('entity-row')}>
                      <CollapseCard
                        open={isOpen}
                        onOpenChange={(o) => setOpenSet((prev) => {
                          const next = new Set(prev);
                          if (o) next.add(t.id);
                          else next.delete(t.id);
                          return next;
                        })}
                        title={r.name}
                        meta={r.meta}
                      >
                        {isOpen ? (
                          <ThreadDetailContent
                            key={t.id}
                            t={t}
                            model={model}
                            spoilerOn={spoilerOn}
                            fallbackLabel={fallbackLabel}
                            ready={st.ready}
                            showHeader={false}
                            onStep={(d) => handleStep(t, d)}
                            onResolve={() => handleResolve(t)}
                            onEdit={() => openEdit(t)}
                            onDelete={() => setDelThread(t)}
                          />
                        ) : null}
                      </CollapseCard>
                    </div>
                  );
                })}
              </div>
            </React.Fragment>
          ))
        )}
      </section>

      {editThread ? (
        <Dialog
          clean
          open
          onOpenChange={(o) => { if (!o) setEditThread(null); }}
          title={editThread.isNew ? '新增剧情线' : '编辑剧情线：' + editThread.data.title}
          size="md"
          footer={
            <>
              <Button size="sm" variant="ghost" onClick={() => setEditThread(null)}>取消</Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  const d = editThread.data;
                  const id = d.id.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
                  if (!id) { notify('请填写剧情线 ID'); return; }
                  if (!d.title.trim()) { notify('请填写剧情线标题'); return; }
                  if (!Number.isSafeInteger(d.maxSteps) || d.maxSteps < 1 || d.progress > d.maxSteps) {
                    notify('总步数必须是正整数，并且不能小于当前进度'); return;
                  }
                  const payload = {
                    title: d.title.trim(),
                    actor: d.actor.trim(),
                    status: normalizeThreadStatus(d.status),
                    progress: Math.max(0, Math.min(d.maxSteps, Math.round(d.progress))),
                    maxSteps: Math.max(1, Math.round(d.maxSteps)),
                    stage: d.stage.trim(),
                    trigger: d.trigger.trim(),
                    visibility: d.visibility,
                    links: d.links || [],
                    log: d.log || [],
                  };
                  const old = threads.find((t) => t.id === id);
                  if (editThread.isNew && old) { notify('这个剧情线 ID 已使用，请换一个'); return; }
                  if (!editThread.isNew && !old) { notify('剧情线已变化，请重新打开'); return; }
                  const patch = Object.fromEntries(Object.entries(payload).filter(([key, value]) =>
                    !old || JSON.stringify(value) !== JSON.stringify(old[key as keyof VarsThreadEntry])));
                  if (!Object.keys(patch).length) { setEditThread(null); return; }
                  if (liveInteract) {
                    const op = (editThread.isNew
                      ? { $createEntity: { ['threads.' + id]: payload } }
                      : { $set: { ['@' + id]: patch } }) as unknown as Json;
                    void liveInteract.perform({
                      title: (editThread.isNew ? '新增剧情线「' : '更新剧情线「') + payload.title + '」',
                      ops: [op],
                      narrate: (editThread.isNew ? '玩家新增剧情线「' : '玩家更新剧情线「') + payload.title + '」',
                    }).then((r) => {
                      if (r.ok) { setEditThread(null); setSel(id); }
                      else notify('保存失败：' + r.error);
                    });
                    return;
                  }
                  void api.threads.upsert(id, { ...d }).then(
                    () => { setEditThread(null); setSel(id); notify('已保存剧情线'); },
                    (e: unknown) => notify('保存失败：' + String(e)),
                  );
                }}
              >
                保存
              </Button>
            </>
          }
        >
          <div style={{ display: 'grid', gap: 8 }}>
            <Grid2>
              <Field label="剧情线 ID">
                <TextField size="sm" disabled={!editThread.isNew} placeholder="如 t_audit" value={editThread.data.id} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, id: e.target.value } })} />
              </Field>
              <Field label="标题">
                <TextField size="sm" value={editThread.data.title} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, title: e.target.value } })} />
              </Field>
            </Grid2>
            <Grid2>
              <Field label="推进方">
                <TextField size="sm" value={editThread.data.actor} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, actor: e.target.value } })} />
              </Field>
              <Field label="当前阶段">
                <TextField size="sm" value={editThread.data.stage} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, stage: e.target.value } })} />
              </Field>
            </Grid2>
            <Field label="满格触发">
              <TextField size="sm" value={editThread.data.trigger} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, trigger: e.target.value } })} />
            </Field>
            <Grid2>
              <Field label="状态">
                <Select
                  size="sm"
                  value={normalizeThreadStatus(editThread.data.status)}
                  onValueChange={(v) => setEditThread({ ...editThread, data: { ...editThread.data, status: v as VarsThreadEntry['status'] } })}
                  options={[
                    { value: 'active', label: '推进中' },
                    { value: 'paused', label: '暂停' },
                    { value: 'resolved', label: '已结清' },
                    { value: 'failed', label: '已失败' },
                  ]}
                />
              </Field>
              <Field label="类型">
                <Select
                  size="sm"
                  value={editThread.data.visibility}
                  onValueChange={(v) => setEditThread({ ...editThread, data: { ...editThread.data, visibility: v as VarThreadKind } })}
                  options={[
                    { value: 'known', label: '明线（主角已知）' },
                    { value: 'hidden', label: '暗线（幕后酝酿）' },
                    { value: 'parallel', label: '平行线（视角外随时间推进）' },
                  ]}
                />
              </Field>
              <Field label="进度">
                <TextField size="sm" type="number" min={0} max={editThread.data.maxSteps} value={String(editThread.data.progress)} onChange={(e) => setEditThread({ ...editThread, data: { ...editThread.data, progress: Math.max(0, Math.min(editThread.data.maxSteps, Math.round(Number(e.target.value) || 0))) } })} />
              </Field>
              <Field label="总步数（至少 1 步）">
                <TextField size="sm" type="number" min={1} value={String(editThread.data.maxSteps)} onChange={(e) => {
                  const mx = Math.max(1, Math.round(Number(e.target.value) || 1));
                  setEditThread({ ...editThread, data: { ...editThread.data, maxSteps: mx } });
                }} />
              </Field>
            </Grid2>
            {allLinkOptions.length ? (
              <Field label="关联实体">
                <Row>
                  {allLinkOptions.map((opt) => {
                    const cur = editThread.data.links || [];
                    const on = cur.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setEditThread({ ...editThread, data: { ...editThread.data, links: on ? cur.filter((x) => x !== opt.id) : [...cur, opt.id] } })}
                        style={{
                          padding: '2px 8px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
                          border: 'var(--k-border-w) solid ' + (on ? 'var(--k-accent)' : 'var(--k-divider)'),
                          background: on ? 'var(--k-selected)' : 'var(--k-surface-1)',
                          color: on ? 'var(--k-on-selected)' : 'var(--k-on-muted)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </Row>
              </Field>
            ) : null}
          </div>
        </Dialog>
      ) : null}

      {delThread ? (
        <Dialog
          clean
          open
          onOpenChange={(o) => { if (!o) setDelThread(null); }}
          title="确认删除剧情线"
          size="sm"
          footer={
            <>
              <Button size="sm" variant="ghost" onClick={() => setDelThread(null)}>取消</Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  const t = delThread;
                  setDelThread(null);
                  if (liveInteract) {
                    void liveInteract.perform({
                      title: '删除剧情线「' + t.title + '」',
                      ops: [{ $deleteEntity: ['@' + t.id] }],
                      narrate: '玩家删除了剧情线「' + t.title + '」',
                    }).then((r) => {
                      if (!r.ok) notify('删除失败：' + r.error);
                    });
                    return;
                  }
                  void api.threads.remove(t.id).then(
                    () => notify('已删除剧情线「' + t.title + '」'),
                    (e: unknown) => notify('删除失败：' + String(e)),
                  );
                }}
              >
                确认删除
              </Button>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)' }}>确定要删除剧情线「{delThread.title}」吗？</p>
        </Dialog>
      ) : null}
    </div>
  );
}

function commitSourceBadge(c: Record<string, unknown>): { text: string; tone: 'accent' | 'info' | 'success' | 'neutral' } {
  const actions = Array.isArray(c['actions']) ? (c['actions'] as Array<Record<string, unknown>>) : [];
  for (const a of actions) {
    const ai = a && a['authorInputs'] && typeof a['authorInputs'] === 'object' ? (a['authorInputs'] as Record<string, unknown>) : null;
    const tag = String((ai && ai['sourceTag']) || '');
    if (tag === 'postproc') return { text: '二次处理', tone: 'accent' };
    if (tag === 'auto-init') return { text: '自动初始化', tone: 'success' };
    if (tag === 'user-ui') return { text: '玩家操作', tone: 'info' };
  }
  if (actions.some((a) => a && a['kind'] === 'module')) return { text: '模块开关', tone: 'neutral' };
  if (actions.some((a) => a && a['kind'] === 'settings')) return { text: '设置变更', tone: 'neutral' };
  if (actions.some((a) => a && a['source'] === 'model')) return { text: '主模型直出', tone: 'neutral' };
  if (actions.some((a) => a && a['source'] === 'user')) return { text: '玩家操作', tone: 'info' };
  const direct = String(c['source'] || '');
  if (direct === 'model' || direct === 'assistant') return { text: '主模型直出', tone: 'neutral' };
  if (direct === 'user') return { text: '玩家操作', tone: 'info' };
  return { text: direct || '提交', tone: 'neutral' };
}

function summarizeLatestCommit(c: Record<string, unknown> | undefined, model: StatusModel | null): string[] {
  if (!c) return [];
  const out: string[] = [];
  const actions = Array.isArray(c['actions']) ? (c['actions'] as Array<Record<string, unknown>>) : [];
  for (const a of actions) {
    const ai = a && a['authorInputs'] && typeof a['authorInputs'] === 'object' ? (a['authorInputs'] as Record<string, unknown>) : null;
    if (ai) {
      if (typeof ai['summary'] === 'string' && ai['summary'].trim()) out.push(ai['summary'].trim());
      if (typeof ai['narrate'] === 'string' && ai['narrate'].trim()) out.push(ai['narrate'].trim());
    }
    if (a && a['kind'] === 'module') {
      out.push('模块 ' + String(a['module'] || '') + (a['enabled'] ? ' 开启' : ' 关闭'));
    } else if (a && a['kind'] === 'settings') {
      out.push('引擎上限设置更新');
    }
  }
  const counts = new Map<string, number>();
  const bump = (label: string) => counts.set(label, (counts.get(label) || 0) + 1);
  const nameOf = (id: string) => {
    const nm = model?.entityName(id);
    return nm && nm !== id ? nm : id;
  };
  const dataPatch = Array.isArray(c['dataPatch']) ? (c['dataPatch'] as Array<Record<string, unknown>>) : [];
  for (const p of dataPatch) {
    const rawPath = String((p && p['path']) || '');
    const segs = rawPath.split('/').filter(Boolean);
    if (!segs.length) continue;
    const root = segs[0];
    if (root === 'characters' && segs[1]) {
      if (segs[2] === 'relations') bump(nameOf(segs[1]) + ' 关系变动');
      else bump(nameOf(segs[1]) + ' 档案更新');
    } else if (root === 'threads' && segs[1]) {
      if (segs[2] === 'progress') bump(nameOf(segs[1]) + ' 推进');
      else bump(nameOf(segs[1]) + ' 更新');
    } else if (root === 'places') bump('地图更新');
    else if (root === 'lore') bump('设定更新');
    else if (root === 'factions') bump('势力更新');
    else if (root === 'buildings') bump('建筑更新');
    else if (root === 'items' || root === 'abilities') bump('图鉴更新');
    else if (root === 'meta' && segs[1] && /^(time|weather|temperature|mood|place|location|region)$/.test(segs[1])) bump('场景推进');
  }
  counts.forEach((n, label) => out.push(n > 1 ? (label + ' ×' + n) : label));
  const seen = new Set<string>();
  return out.filter((s) => (seen.has(s) ? false : (seen.add(s), true))).slice(0, 8);
}

/* ───────── 历史与调试（保留卡密原生 DebugTab + 本轮摘要/来源徽章/实体合并） ───────── */
function DebugTab({ api, notify }: { api: VarsHubBridge; notify: (m: string) => void }): React.JSX.Element {
  const model = React.useContext(ModelContext);
  const [viewMode, setViewMode] = React.useState<'state' | 'schema' | 'guide' | 'feedback' | 'visual'>('state');
  const [sandboxInput, setSandboxInput] = React.useState('[\n  { "$createEntity": { "lore.l_demo": { "title": "沙盒测试设定", "kind": "规则", "content": "测试 Schema v6" } } }\n]');
  const [sandboxOut, setSandboxOut] = React.useState('');
  const [commitOut, setCommitOut] = React.useState('');
  const [rebuildOpen, setRebuildOpen] = React.useState(false);
  const [mergeColl, setMergeColl] = React.useState<'characters' | 'places'>('characters');
  const [mergeKeep, setMergeKeep] = React.useState('');
  const [mergeDrop, setMergeDrop] = React.useState('');
  const [mergeConfirmOpen, setMergeConfirmOpen] = React.useState(false);

  const feedback = api.getLastFeedback();
  const inj = api.getPromptInjections();
  const history = api.getHistory();
  const displayHistory = React.useMemo(() => history.slice().reverse(), [history]);
  const currentCommit = React.useMemo(
    () => (history.find((x) => (x as Record<string, unknown>)['current']) || history[history.length - 1]) as Record<string, unknown> | undefined,
    [history],
  );
  const latestChips = React.useMemo(() => summarizeLatestCommit(currentCommit, model), [currentCommit, model]);
  const mergeOptions = React.useMemo(() => {
    if (!model) return [] as Array<{ value: string; label: string }>;
    const map = (model.value([mergeColl]) as Record<string, Record<string, unknown>> | undefined) ?? {};
    return Object.keys(map).map((id) => ({
      value: id,
      label: String(map[id]?.['name'] || id) + ' (' + id + ')',
    }));
  }, [model, mergeColl]);

  let previewText = '';
  if (viewMode === 'state') previewText = inj.stateBlock || '（空）';
  else if (viewMode === 'schema') previewText = inj.schemaBlock || '（空）';
  else if (viewMode === 'guide') previewText = inj.guideBlock || '（空）';
  else if (viewMode === 'feedback') previewText = inj.feedbackBlock || '（空）';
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
      (res) => {
        setSandboxOut((commit ? '【已提交】\n' : '【预演结果（未落盘）】\n') + JSON.stringify(res ?? { ok: true }, null, 2));
        if (commit) notify('沙盒算子已提交');
      },
      (err: unknown) => setSandboxOut('执行失败：' + String(err)),
    );
  };

  return (
    <Stack>
      <SettingSection title="本轮变动摘要" badge={<Badge tone={latestChips.length ? 'accent' : 'neutral'}>{history.length ? ('Round #' + (api.status().round ?? api.getRound())) : '暂无提交'}</Badge>}>
        {latestChips.length ? (
          <div className="kv-summary-chips">
            {latestChips.map((ch, idx) => <Badge key={idx} tone="info">{ch}</Badge>)}
          </div>
        ) : (
          <Note>最近一次提交暂无可展示的结构化变动摘要。</Note>
        )}
      </SettingSection>

      <SettingSection title="合并重复实体" badge={<Badge>原子事务 · 可撤销</Badge>}>
        <div className="kv-merge-tool">
          <Segmented
            size="sm"
            label="合并集合"
            value={mergeColl}
            onValueChange={(v) => { setMergeColl(v as 'characters' | 'places'); setMergeKeep(''); setMergeDrop(''); }}
            options={[
              { value: 'characters', label: '角色' },
              { value: 'places', label: '地点' },
            ]}
          />
          {mergeOptions.length >= 2 ? (
            <Grid2>
              <Field label="保留（主实体）">
                <Select size="sm" value={mergeKeep || mergeOptions[0]?.value || ''} onValueChange={setMergeKeep} options={mergeOptions} />
              </Field>
              <Field label="合入并删除（重复实体）">
                <Select size="sm" value={mergeDrop || mergeOptions[1]?.value || ''} onValueChange={setMergeDrop} options={mergeOptions} />
              </Field>
            </Grid2>
          ) : (
            <Note>当前集合少于 2 个实体，无需合并。</Note>
          )}
          <Row>
            <Button
              size="sm"
              variant="primary"
              disabled={!api.status().ready || !api.mergeEntities || mergeOptions.length < 2 || (mergeKeep || mergeOptions[0]?.value) === (mergeDrop || mergeOptions[1]?.value)}
              onClick={() => setMergeConfirmOpen(true)}
            >
              核对并合并
            </Button>
          </Row>
        </div>
      </SettingSection>

      <SettingSection title="上轮引擎反馈（L1 / L2）" badge={<Badge tone={feedback.length ? 'warning' : 'neutral'}>{feedback.length + ' 条'}</Badge>}>
        {feedback.length ? (
          <div style={{ display: 'grid', gap: 4 }}>
            {feedback.map((f, i) => (
              <div key={i} style={{ fontSize: 'var(--k-fs-xs)', padding: '5px 8px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                <Badge tone="warning">{f.level || 'L2'}</Badge>{' '}
                {f.code ? <code>[{f.code}]</code> : null}{' '}
                <span>{f.message || ''}</span>
                {f.path ? <span style={{ color: 'var(--k-on-muted)' }}> ({f.path})</span> : null}
              </div>
            ))}
          </div>
        ) : (
          <Note>暂无警告或截断反馈。</Note>
        )}
      </SettingSection>

      <SettingSection
        title="注入上下文实时预览"
        badge={<Badge>{previewText.length + ' 字 · ~' + Math.ceil(previewText.length / 1.8) + ' tok'}</Badge>}
        aside={
          <Button
            size="sm"
            onClick={() => {
              try {
                void navigator.clipboard.writeText(previewText);
                notify('已复制预览内容');
              } catch {
                notify('无法访问剪贴板');
              }
            }}
          >
            复制
          </Button>
        }
      >
        <Segmented
          size="sm"
          label="上下文视图"
          value={viewMode}
          onValueChange={(v) => setViewMode(v as typeof viewMode)}
          options={[
            { value: 'state', label: 'State' },
            { value: 'schema', label: 'Schema' },
            { value: 'guide', label: 'Guide' },
            { value: 'feedback', label: 'Feedback' },
            { value: 'visual', label: 'Visual' },
          ]}
        />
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
        }
      >
        {displayHistory.length ? (
          <div style={{ display: 'grid', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
            {displayHistory.slice(0, 30).map((c, idx) => {
              const cid = String(c.id || c.commitId || '');
              const prev = displayHistory[idx + 1];
              const pid = typeof c.parentId === 'string' && c.parentId ? c.parentId : (prev ? String(prev.id || prev.commitId || '') : '');
              const srcBadge = commitSourceBadge(c as Record<string, unknown>);
              const rowSummary = summarizeLatestCommit(c as Record<string, unknown>, model).slice(0, 2).join(' · ') || c.summary || c.label || (c.round !== undefined ? 'Round ' + c.round : '');
              return (
                <Row key={cid || idx}>
                  <Badge>{cid ? cid.slice(0, 8) : '#' + idx}</Badge>
                  <Badge tone={srcBadge.tone}>{srcBadge.text}</Badge>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>{rowSummary}</span>
                  <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
                    {cid ? <Button size="sm" variant="ghost" onClick={() => { void api.inspectCommit(cid).then((r) => setCommitOut(JSON.stringify(r, null, 2)), (e: unknown) => setCommitOut(String(e))); }}>详情</Button> : null}
                    {cid && pid ? <Button size="sm" variant="ghost" onClick={() => { void api.compareCommits(pid, cid).then((r) => setCommitOut(JSON.stringify(r, null, 2)), (e: unknown) => setCommitOut(String(e))); }}>差异</Button> : null}
                  </span>
                </Row>
              );
            })}
          </div>
        ) : (
          <Note>暂无提交记录。</Note>
        )}
        {commitOut ? (
          <pre style={{ margin: 0, maxHeight: 200, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 'var(--k-fs-xs)', padding: 8, borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>{commitOut}</pre>
        ) : null}
      </SettingSection>

      {mergeConfirmOpen ? (
        <Dialog
          clean
          open
          onOpenChange={(o) => { if (!o) setMergeConfirmOpen(false); }}
          title="确认合并重复实体"
          size="sm"
          footer={
            <>
              <Button size="sm" variant="ghost" onClick={() => setMergeConfirmOpen(false)}>取消</Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  const keepId = mergeKeep || mergeOptions[0]?.value || '';
                  const dropId = mergeDrop || mergeOptions[1]?.value || '';
                  setMergeConfirmOpen(false);
                  if (!api.mergeEntities || !keepId || !dropId || keepId === dropId) return;
                  void api.mergeEntities(mergeColl, keepId, dropId).then(
                    (r) => {
                      if (r && r.ok) { setMergeKeep(''); setMergeDrop(''); notify('已合并「' + dropId + '」→「' + keepId + '」'); }
                      else notify('合并失败：' + (r?.error || '未知错误'));
                    },
                    (e: unknown) => notify('合并失败：' + String(e)),
                  );
                }}
              >
                确认合并
              </Button>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)', lineHeight: 1.6 }}>
            保留「<strong>{mergeKeep || mergeOptions[0]?.value}</strong>」的名称，迁入「<strong>{mergeDrop || mergeOptions[1]?.value}</strong>」的资料、关系、计划和物品，并更新引用。可叠加物品数量相加。遇到冲突会停止，成功后才删除重复记录。
          </p>
        </Dialog>
      ) : null}

      {rebuildOpen ? (
        <Dialog
          clean
          open
          onOpenChange={(o) => { if (!o) setRebuildOpen(false); }}
          title="确认重建归档"
          size="sm"
          footer={
            <>
              <Button size="sm" variant="ghost" onClick={() => setRebuildOpen(false)}>取消</Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setRebuildOpen(false);
                  void api.rebuild().then(() => notify('已重建归档'), (e: unknown) => notify('重建失败：' + String(e)));
                }}
              >
                确认重建
              </Button>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)' }}>将根据当前聊天重新构建归档，确认继续？</p>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── ⚙ 设置视图（5 子页签） ───────── */
function SettingsModulesTab({ api, notify, onJumpPostProc }: { api: VarsHubBridge; notify: (m: string) => void; onJumpPostProc: () => void }): React.JSX.Element {
  const st = api.status();
  const modes = api.getModes();
  const slices = api.getSlices ? api.getSlices() : { drives: true, social: true, rp: false, assets: false, nsfw: false, lore: true, factions: true, buildings: true };
  const attrSystem = api.getAttrSystem ? api.getAttrSystem() : 'attr_dnd';
  const scaleMode = api.getScaleMode ? api.getScaleMode() : 'scale_num';
  const inlineMods = api.getInlineSolveModules();
  const postMods = api.getPostProcEnabledModules();
  const migration = api.getMigration ? api.getMigration() : undefined;
  const rpOn = !!(slices.rp || slices.char_rpg);
  const statusTone = st.dirty ? 'danger' : st.ready ? 'success' : 'warning';
  const statusText = st.dirty ? '历史分叉' : st.ready ? '已就绪' : st.phase === 'loading' ? '连接中…' : '离线';
  const External = ICONS['external-link'];

  const renderSliceCheckbox = (sl: { id: VarSliceId; label: string; hint: string }, checked: boolean, disabled: boolean) => (
    <label
      key={sl.id}
      title={sl.hint}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 9px', borderRadius: 8,
        cursor: disabled ? 'not-allowed' : 'pointer', fontSize: 'var(--k-fs-xs)',
        border: 'var(--k-border-w) solid ' + (checked && !disabled ? 'var(--k-accent)' : 'var(--k-divider)'),
        background: checked && !disabled ? 'var(--k-selected)' : 'var(--k-surface-0)',
        color: checked && !disabled ? 'var(--k-on-selected)' : 'var(--k-on)',
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          if (api.setSlice) {
            api.setSlice(sl.id, e.target.checked);
            notify(sl.label + (e.target.checked ? ' 已开启' : ' 已关闭'));
          }
        }}
      />
      <span>{sl.label}</span>
    </label>
  );

  return (
    <Stack>
      <SettingSection
        title="SOLVE 状态引擎"
        badge={<Badge tone={statusTone}>{statusText}</Badge>}
        aside={
          <Button size="sm" onClick={() => { void api.reconnect().then((ok) => notify(ok ? 'SOLVE 已连接' : 'SOLVE 连接失败')); }}>
            重连
          </Button>
        }
      >
        <Row>
          <Badge>{(st.defId || 'kami-official-v1') + ' · Schema v' + (st.schemaVersion ?? 6)}</Badge>
          <Badge tone="info">{'Round #' + (st.round ?? api.getRound())}</Badge>
          <Badge>{'角色 ' + (st.characterCount ?? 0)}</Badge>
          <Badge>{'剧情线 ' + (st.threadCount ?? 0)}</Badge>
          <Badge>{'世界 ' + (st.worldCount ?? 0)}</Badge>
        </Row>
        {st.error ? <Note tone={st.dirty ? 'danger' : 'warning'}>{st.error}</Note> : null}
        {migration ? (
          <div style={{ padding: '7px 10px', borderRadius: 'var(--k-r-sm)', border: '1px solid var(--k-warning)', background: 'var(--k-surface-1)', fontSize: 'var(--k-fs-xs)' }}>
            待迁移：<strong>{migration.group}</strong> 将在下一轮由「{migration.from || '无'}」切换为「{migration.to}」
          </div>
        ) : null}
      </SettingSection>

      <SettingSection title="模块开关" badge={<Badge tone="accent">{'直出 ' + inlineMods.length + ' · 二次 ' + postMods.length}</Badge>}>
        <CardStack>
          <div className="kv-scope-banner">
            <span>三态模式：<strong>全局随预设</strong> · 子开关与体系：<strong>当前聊天</strong></span>
            {api.saveSlicesAsGlobalDefault ? (
              <Button size="sm" variant="ghost" onClick={() => { api.saveSlicesAsGlobalDefault?.(); notify('已将当前子开关与体系设为新聊天默认'); }}>
                设为新聊天默认
              </Button>
            ) : null}
          </div>
          <div style={{ padding: '7px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', borderLeft: '3px solid var(--k-accent)', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', lineHeight: 1.55 }}>
            共享算子协议：{inlineMods.length > 0 ? <Badge tone="success">已自动开启</Badge> : <Badge>已关闭</Badge>}
            {'　'}二次处理合并请求，默认仅手动。自动运行请在二次处理中开启
            {postMods.length > 0 ? <> <Button size="sm" variant="ghost" onClick={onJumpPostProc}>去二次处理</Button></> : null}
          </div>
          {MODULE_META.map((mod) => {
            const curMode = modes[mod.id] || 'off';
            return (
              <div key={mod.id} className="kv-module-group">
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
                        { value: 'postproc', label: '二次处理' },
                      ]}
                      onValueChange={(v) => {
                        const res = api.setModuleMode(mod.id, v as VarModuleMode);
                        if (!res.ok) notify(res.msg || '切换失败');
                        else notify(mod.title + ' 已切换为「' + (v === 'off' ? '关闭' : v === 'inline' ? '随正文直出' : '二次处理') + '」');
                      }}
                    />
                  </span>
                </Row>
                <Note>{mod.note[curMode]}</Note>
                {mod.id === 'characters' ? (
                  <div className="kv-module-sub" style={{ opacity: curMode === 'off' ? 0.5 : 1 }}>
                    <Row>
                      {CHAR_SLICE_META.map((sl) => {
                        const checked = sl.id === 'drives' ? slices.drives !== false
                          : sl.id === 'social' ? slices.social !== false
                          : sl.id === 'rp' ? rpOn
                          : sl.id === 'assets' ? !!slices.assets
                          : !!(slices.nsfw || slices.char_nsfw);
                        return renderSliceCheckbox(sl, checked, curMode === 'off');
                      })}
                    </Row>
                    {rpOn && curMode !== 'off' ? (
                      <div style={{ display: 'grid', gap: 6, paddingTop: 4 }}>
                        <div className="kv-radio-row">
                          <Note>属性体系：</Note>
                          <Segmented
                            size="sm"
                            label="属性体系"
                            value={attrSystem}
                            options={ATTR_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
                            onValueChange={(v) => {
                              api.setAttrSystem?.(v as VarAttrSystemId);
                              notify('属性体系已切换为 ' + (ATTR_OPTIONS.find((x) => x.id === v)?.label ?? v));
                            }}
                          />
                        </div>
                        <div className="kv-radio-row">
                          <Note>量表与熟练度：</Note>
                          <Segmented
                            size="sm"
                            label="量表与熟练度"
                            value={scaleMode}
                            options={SCALE_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
                            onValueChange={(v) => {
                              api.setScaleMode?.(v as VarScaleModeId);
                              notify('量表模式已切换为 ' + (SCALE_OPTIONS.find((x) => x.id === v)?.label ?? v));
                            }}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {mod.id === 'world' ? (
                  <div className="kv-module-sub" style={{ opacity: curMode === 'off' ? 0.5 : 1 }}>
                    <Row>
                      {WORLD_SLICE_META.map((sl) => {
                        const checked = sl.id === 'lore' ? slices.lore !== false
                          : sl.id === 'factions' ? slices.factions !== false
                          : slices.buildings !== false;
                        return renderSliceCheckbox(sl, checked, curMode === 'off');
                      })}
                    </Row>
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardStack>
      </SettingSection>
    </Stack>
  );
}

function SettingsLimitsTab({ api, notify }: { api: VarsHubBridge; notify: (m: string) => void }): React.JSX.Element {
  const settings = api.getSettings() as SolveSettingsShape | null;
  const [listDrafts, setListDrafts] = React.useState<Record<string, { warn: string; max: string }>>({});
  const [deltaDrafts, setDeltaDrafts] = React.useState<Record<string, string>>({});

  const listsSig = JSON.stringify(settings?.lists || null);
  const deltaSig = JSON.stringify(settings?.maxDelta || null);
  React.useEffect(() => {
    const next: Record<string, { warn: string; max: string }> = {};
    if (settings?.lists) {
      for (const [k, v] of Object.entries(settings.lists)) {
        next[k] = { warn: String(v.warn ?? v.default?.warn ?? 0), max: String(v.max ?? v.default?.max ?? 30) };
      }
    }
    setListDrafts(next);
    const nextD: Record<string, string> = {};
    if (settings?.maxDelta) {
      for (const [k, v] of Object.entries(settings.maxDelta)) {
        nextD[k] = String(v.value ?? v.default ?? 0);
      }
    }
    setDeltaDrafts(nextD);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listsSig, deltaSig]);

  return (
    <Stack>
      <SettingSection title="列表上限与预警线">
        {settings?.lists && Object.keys(settings.lists).length ? (
          <CardStack>
            {Object.entries(settings.lists).map(([k, v]) => {
              const draft = listDrafts[k] || { warn: String(v.warn ?? 0), max: String(v.max ?? 30) };
              const isCustom = v.default && (v.max !== v.default.max || v.warn !== v.default.warn);
              return (
                <div key={k} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '7px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                  <span style={{ fontSize: 'var(--k-fs-xs)', fontWeight: 600, minWidth: 110 }}>{v.label || k}</span>
                  <Row>
                    <Note>预警</Note>
                    <span style={{ width: 68 }}>
                      <TextField size="sm" type="number" min={0} max={9999} aria-label={(v.label || k) + '预警线'} value={draft.warn} onChange={(e) => setListDrafts((p) => ({ ...p, [k]: { ...draft, warn: e.target.value } }))} />
                    </span>
                    <Note>上限</Note>
                    <span style={{ width: 68 }}>
                      <TextField size="sm" type="number" min={1} max={9999} aria-label={(v.label || k) + '上限'} value={draft.max} onChange={(e) => setListDrafts((p) => ({ ...p, [k]: { ...draft, max: e.target.value } }))} />
                    </span>
                    <Button
                      size="sm"
                      onClick={() => {
                        const maxN = Math.max(1, Math.min(9999, Math.round(Number(draft.max) || (v.default?.max ?? 30))));
                        const warnN = Math.max(0, Math.min(maxN, Math.round(Number(draft.warn) || 0)));
                        void api.setSettings({ lists: { [k]: { max: maxN, warn: warnN } } }).then(
                          () => notify('已保存「' + (v.label || k) + '」上限 ' + maxN),
                          (e: unknown) => notify('保存失败：' + String(e)),
                        );
                      }}
                    >
                      应用
                    </Button>
                    {isCustom ? (
                      <Button size="sm" variant="ghost" onClick={() => {
                        void api.setSettings({ lists: { [k]: null } }).then(
                          () => notify('已恢复默认'),
                          (e: unknown) => notify('恢复失败：' + String(e)),
                        );
                      }}>恢复默认</Button>
                    ) : null}
                  </Row>
                </div>
              );
            })}
          </CardStack>
        ) : (
          <Note>暂无可配置的列表上限（离线或引擎未提供设置项）。</Note>
        )}
      </SettingSection>

      <SettingSection title="单次数值变化上限 (maxDelta)">
        {settings?.maxDelta && Object.keys(settings.maxDelta).length ? (
          <CardStack>
            {Object.entries(settings.maxDelta).map(([k, v]) => {
              const val = deltaDrafts[k] ?? String(v.value ?? v.default ?? 0);
              return (
                <SettingRow
                  key={k}
                  label={MAX_DELTA_LABELS[k] || k}
                  description="0 表示不限制；超出上限会被引擎截断并产生 L2 提示"
                  control={
                    <Row>
                      <span style={{ width: 72 }}>
                        <TextField size="sm" type="number" min={0} max={999} aria-label={k + '单次上限'} value={val} onChange={(e) => setDeltaDrafts((p) => ({ ...p, [k]: e.target.value }))} />
                      </span>
                      <Button
                        size="sm"
                        onClick={() => {
                          const n = Math.max(0, Math.min(999, Math.round(Number(val) || 0)));
                          void api.setSettings({ maxDelta: { [k]: n } }).then(
                            () => notify('已保存 ' + k + ' 单次上限 = ' + n),
                            (e: unknown) => notify('保存失败：' + String(e)),
                          );
                        }}
                      >
                        应用
                      </Button>
                    </Row>
                  }
                />
              );
            })}
          </CardStack>
        ) : (
          <Note>暂无单次变化上限设置。</Note>
        )}
      </SettingSection>
    </Stack>
  );
}

function SettingsDisplayTab({ api, notify }: { api: VarsHubBridge; notify: (m: string) => void }): React.JSX.Element {
  const [sourceDraft, setSourceDraft] = React.useState(api.getSolveCustomSource());
  const [presetName, setPresetName] = React.useState('');
  const spoilerOn = api.getSpoilerMode ? api.getSpoilerMode() : true;
  const hideDormant = api.getHideDormantTabs ? api.getHideDormantTabs() : true;
  const presets = api.settingsPresets ? api.settingsPresets.list() : [];

  return (
    <Stack>
      <SettingSection title="显示与注入">
        <SettingRow
          label="自动隐藏已关闭模块页签"
          description="开启后，对应模块或子开关关闭时隐藏顶栏/侧栏页签，减少无关干扰"
          control={
            <Switch
              size="sm"
              checked={hideDormant}
              onCheckedChange={(v) => {
                api.setHideDormantTabs?.(v);
                notify(v ? '已开启自动隐藏关闭页签' : '已显示全部页签');
              }}
            />
          }
        />
        <SettingRow
          label="默认防剧透"
          description="开启后隐藏非主角的目标、未发现秘密与暗线详情（点击可单独揭示）"
          control={
            <Switch
              size="sm"
              checked={spoilerOn}
              onCheckedChange={(v) => {
                api.setSpoilerMode?.(v);
                notify(v ? '已开启防剧透' : '已切换为上帝视角');
              }}
            />
          }
        />
        <SettingRow
          label="强制注入叙事状态"
          help="即使所有叙事模块关闭，也继续向主模型注入已有 <kami_state format=toon>"
          control={
            <Switch
              size="sm"
              checked={api.getForceInjectNarrative()}
              onCheckedChange={(v) => {
                api.setForceInjectNarrative(v);
                notify(v ? '已开启强制注入' : '已关闭强制注入');
              }}
            />
          }
        />
        <Field label="SOLVE 微内核自定义源地址" hint="留空使用内置 jsDelivr / GitHub Pages 源（刷新页面生效）。">
          <Row>
            <span style={{ flex: 1, minWidth: 180 }}>
              <TextField size="sm" type="url" placeholder="留空使用默认源" value={sourceDraft} onChange={(e) => setSourceDraft(e.target.value)} />
            </span>
            <Button size="sm" onClick={() => { api.setSolveCustomSource(sourceDraft); notify('已保存微内核源地址'); }}>保存</Button>
          </Row>
        </Field>
      </SettingSection>

      <SettingSection title="命名设置存档">
        <div className="kv-presets-row">
          <span style={{ flex: '1 1 180px', minWidth: 0 }}>
            <TextField size="sm" placeholder="输入存档名称，例如：奇幻跑团" value={presetName} onChange={(e) => setPresetName(e.target.value)} />
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={!presetName.trim() || !api.settingsPresets}
            onClick={() => {
              const nm = presetName.trim();
              if (!nm || !api.settingsPresets) return;
              api.settingsPresets.save(nm);
              setPresetName('');
              notify('已保存设置存档「' + nm + '」');
            }}
          >
            保存当前设置
          </Button>
        </div>
        {presets.length ? (
          <CardStack>
            {presets.map((p) => (
              <div key={p.id} className="kv-preset-item">
                <div>
                  <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{p.name}</strong>
                  {p.savedAt || p.updatedAt ? <Note>{new Date(p.savedAt || p.updatedAt || 0).toLocaleString('zh-CN')}</Note> : null}
                </div>
                <Row>
                  <Button
                    size="sm"
                    onClick={() => {
                      void api.settingsPresets?.apply(p.id).then(
                        (r) => notify(r && r.ok === false ? (r.error || '应用失败') : ('已应用存档「' + p.name + '」')),
                        (e: unknown) => notify('应用失败：' + String(e)),
                      );
                    }}
                  >
                    应用
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      api.settingsPresets?.remove(p.id);
                      notify('已删除存档「' + p.name + '」');
                    }}
                  >
                    删除
                  </Button>
                </Row>
              </div>
            ))}
          </CardStack>
        ) : (
          <Note>还没有保存的设置存档。</Note>
        )}
      </SettingSection>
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

export function VarsPanel({
  api, onClose, tab: tab0, onTabChange, compactQuery = '(max-width: 900px)', defaultSize = { w: 1180, h: 900 },
}: VarsPanelProps): React.JSX.Element {
  useLive(api);
  const [compact, setNarrow] = usePanelLayout(compactQuery, defaultSize.w);
  const [navRef, wideNav] = useWide(900);
  const initialTab = normalizeMainTab(tab0);
  const [tab, setTab] = usePersistedTab('vars-v7', '主角', [...MAIN_TABS], initialTab);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [settingsTab, setSettingsTab] = usePersistedTab('vars-settings-v6', 'modules', [...SETTINGS_TABS]);
  const [focus, setFocus] = React.useState<Focus>(undefined);

  React.useEffect(() => {
    const next = normalizeMainTab(tab0);
    if (next) {
      setTab(next);
      setSettingsOpen(false);
    }
  }, [tab0, setTab]);

  const handleTab = React.useCallback((t: string): void => {
    setTab(t);
    setSettingsOpen(false);
    onTabChange?.(t);
  }, [setTab, onTabChange]);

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
  const spoilerOn = api.getSpoilerMode ? api.getSpoilerMode() : true;
  const modes = api.getModes();
  const slices = api.getSlices ? api.getSlices() : {};
  const hideDormant = api.getHideDormantTabs ? api.getHideDormantTabs() : true;

  const visibleTabs = React.useMemo(() => {
    if (!hideDormant) return [...MAIN_TABS];
    const charsOn = modes.characters !== 'off';
    const worldOn = modes.world !== 'off';
    const list = MAIN_TABS.filter((t) => {
      if (t === '主角') return charsOn;
      if (t === '社交') return charsOn;
      if (t === '剧情线') return modes.threads !== 'off';
      if (t === '地图') return modes.map !== 'off';
      if (t === '设定') return worldOn && slices.lore !== false;
      if (t === '势力') return worldOn && slices.factions !== false;
      if (t === '建筑') return worldOn && slices.buildings !== false;
      return true;
    });
    return list.length ? list : ['图鉴'];
  }, [hideDormant, modes, slices]);

  React.useEffect(() => {
    if (!visibleTabs.includes(tab as (typeof MAIN_TABS)[number])) {
      setTab(visibleTabs[0] || '图鉴');
    }
  }, [visibleTabs, tab, setTab]);

  const def = api.getDefinition ? api.getDefinition() : null;
  const logical = api.getLogicalState ? api.getLogicalState() : null;
  const model = React.useMemo(() => {
    if (!def || !logical) return null;
    try {
      return new StatusModel(def as CompiledDefinition, logical as LogicalState, { revealSpoilers: !spoilerOn });
    } catch {
      return null;
    }
  }, [def, logical, spoilerOn]);

  const pending = api.getPendingNarrations ? api.getPendingNarrations() : [];
  const locked = !st.ready ? (st.error || 'SOLVE 状态尚未就绪') : undefined;
  const interact = React.useMemo<Interact | undefined>(() => {
    if (!api.runUserAction) return undefined;
    return {
      run: (req) => api.runUserAction!({ ops: req.ops, ...(req.narrate !== undefined ? { narrate: req.narrate } : {}) }),
      undo: async () => {
        try {
          await api.undoUser();
          return true;
        } catch {
          return false;
        }
      },
      ...(locked ? { locked } : {}),
      pending,
    };
  }, [api, locked, pending]);

  const navigate = React.useCallback((path: string[]) => {
    const root = path[0];
    if (root === 'characters') {
      const id = path[1];
      if (model && id && id === model.userId) handleTab('主角');
      else handleTab('社交');
      setFocus({ path, at: Date.now() });
    } else if (root === 'threads') {
      handleTab('剧情线');
      setFocus({ path, at: Date.now() });
    } else if (root === 'places') {
      handleTab('地图');
      setFocus({ path, at: Date.now() });
    } else if (root === 'lore') {
      handleTab('设定');
      setFocus({ path, at: Date.now() });
    } else if (root === 'factions') {
      handleTab('势力');
      setFocus({ path, at: Date.now() });
    } else if (root === 'buildings') {
      handleTab('建筑');
      setFocus({ path, at: Date.now() });
    } else if (root === 'items' || root === 'abilities') {
      handleTab('图鉴');
      setFocus({ path, at: Date.now() });
    }
  }, [handleTab, model]);

  const renderMainContent = (activeTab: string): React.JSX.Element => {
    if (activeTab === '剧情线') {
      return <ThreadsTab api={api} notify={notify} spoilerOn={spoilerOn} focus={focus} />;
    }
    if (!model) {
      return (
        <Empty
          title={st.phase === 'loading' ? 'SOLVE 正在连接…' : 'SOLVE 状态尚未就绪'}
          description={st.error || '请点击右上角 ⚙ 设置检查连接或重连 SOLVE。'}
          actions={
            <Button size="sm" variant="primary" onClick={() => { void api.reconnect().then((ok) => notify(ok ? 'SOLVE 已连接' : '连接失败')); }}>
              重连
            </Button>
          }
        />
      );
    }
    if (activeTab === '主角') {
      if (!model.userId) {
        return (
          <Empty
            title="还没有主角档案"
            description="点击下方按钮可根据当前酒馆人设快速创建最小主角档案，开始记录属性、关系与物品。"
            actions={
              api.ensureUserCharacter ? (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!st.ready}
                  onClick={() => {
                    void api.ensureUserCharacter!().then((r) => {
                      if (r && r.ok) notify(r.created ? ('已创建主角档案「' + (r.name || r.id) + '」') : '主角档案已存在');
                      else notify('无法创建：' + (r?.error || '请先发送至少一条 AI 回复'));
                    });
                  }}
                >
                  快速创建主角档案
                </Button>
              ) : undefined
            }
          />
        );
      }
      return <PlayerSheet item={FALLBACK_PLAYER_SHEET} />;
    }
    if (activeTab === '社交') {
      return (
        <div data-solve="tab">
          <RelationGraph
            item={{
              graph: 'characters', title: '关系图', edges: 'relations', weight: 'affection', label: 'labels',
              present: 'meta.present', size: 'role', badges: ['role'],
              legend: { positive: '友好', neutral: '一般', negative: '敌意' },
            }}
          />
          <CollapseList
            item={{
              list: 'characters', title: '人物', exclude: '$user', present: 'meta.present', order: 'role', badges: ['role'],
              score: 'relations.$user.affection', scoreLabel: '♥', search: true,
              backrefs: [{ collection: 'lore', field: 'related', label: '相关设定' }, { collection: 'threads', field: 'links', label: '相关剧情线' }],
              aside: { label: '概况', paths: ['relations.$user.affection', 'condition', 'age', 'tags', 'intro', 'appearance'] },
              pages: [
                { label: '动机', paths: ['longGoal', 'shortGoal', 'thoughts', 'plan'], as: 'quests', groups: [{ label: '目标', paths: ['longGoal', 'shortGoal'] }] },
                { label: '关系', paths: ['relations'] },
                { label: '能力', paths: ['rank', 'gauges', 'gaugesText', 'effects', 'attributes_dnd', 'attributes_wod', 'attributes_fate', 'attributes_fu', 'attributes_coc', 'special', 'abilities'] },
                { label: '物品', paths: ['items'], as: 'inventory' },
                { label: '私密', paths: ['nsfw'] },
              ],
            }}
            focus={focus}
          />
        </div>
      );
    }
    if (activeTab === '地图') {
      return <MapItem item={{ map: 'places', current: 'meta.location', backrefs: [{ collection: 'lore', field: 'related', label: '相关设定' }, { collection: 'threads', field: 'links', label: '相关剧情线' }] }} focus={focus} />;
    }
    if (activeTab === '设定') {
      return (
        <div data-solve="tab">
          <CollapseList
            item={{ list: 'lore', title: '设定', group: 'kind', badges: ['kind', 'source'], hide: ['known'], search: true, backrefs: [{ collection: 'threads', field: 'links', label: '相关剧情线' }] }}
            focus={focus}
          />
        </div>
      );
    }
    if (activeTab === '势力') {
      return (
        <div data-solve="tab">
          <RelationGraph
            item={{
              graph: 'factions', title: '势力关系图', edges: 'diplomacy', tone: 'stance', label: 'stance', size: 'tier', badges: ['tier'],
              tones: { 盟友: 'positive', 敌对: 'negative', 冷淡中立: 'neutral', 臣服依附: 'info' },
              legend: { positive: '盟友', negative: '敌对', neutral: '中立', info: '依附' },
            }}
          />
          <CollapseList
            item={{
              list: 'factions', title: '势力', order: 'tier', badges: ['tier'],
              score: 'reputation.$user.value', scoreLabel: '声望', search: true,
              backrefs: [{ collection: 'lore', field: 'related', label: '相关设定' }, { collection: 'threads', field: 'links', label: '相关剧情线' }],
              aside: { label: '概况', paths: ['reputation.$user.value', 'reputation.$user.title', 'leader', 'base', 'territory', 'intro'] },
              pages: [
                { label: '目标', paths: ['longGoal', 'shortGoal', 'plan'], as: 'quests', groups: [{ label: '目标', paths: ['longGoal', 'shortGoal'] }] },
                { label: '声望', paths: ['reputation'] },
                { label: '外交', paths: ['diplomacy'] },
              ],
            }}
            focus={focus}
          />
        </div>
      );
    }
    if (activeTab === '建筑') {
      return (
        <div data-solve="tab">
          <CollapseList
            item={{ list: 'buildings', title: '建筑', group: 'kind', badges: ['kind'], stored: { holders: 'characters.*.items', field: 'stored' } }}
            focus={focus}
          />
        </div>
      );
    }
    return <Codex categories={FALLBACK_CODEX} {...(focus ? { focus } : {})} />;
  };

  const SettingsIcon = ICONS['settings'];
  const activePostMods = api.getPostProcEnabledModules();

  const headerTitle = model ? (
    <div className="kv-overview-bar">
      <Overview model={model} where="title" />
    </div>
  ) : (
    '变量中心'
  );

  const headerActions = (
    <Row>
      <Button
        size="sm"
        variant={spoilerOn ? 'ghost' : 'default'}
        onClick={() => {
          if (api.setSpoilerMode) {
            const next = api.setSpoilerMode(!spoilerOn);
            notify(next ? '已开启防剧透（主角豁免）' : '已切换至上帝视角');
          }
        }}
      >
        {spoilerOn ? '🙈 防剧透' : '👁 上帝视角'}
      </Button>
      <Button
        size="sm"
        variant={settingsOpen ? 'primary' : 'ghost'}
        aria-pressed={settingsOpen}
        aria-label={settingsOpen ? '返回状态栏' : '设置'}
        onClick={() => setSettingsOpen((v) => !v)}
      >
        {SettingsIcon ? <SettingsIcon width="1em" height="1em" strokeWidth={1.8} aria-hidden="true" /> : '⚙'} 设置
      </Button>
    </Row>
  );

  const settingsContent = (
    <Tabs
      label="变量设置"
      swipe={compact}
      sticky
      sidebar={compact ? undefined : 'tabs'}
      value={settingsTab}
      onValueChange={setSettingsTab}
      items={[
        { value: 'modules', label: '模块开关', content: <SettingsModulesTab api={api} notify={notify} onJumpPostProc={() => setSettingsTab('postproc')} /> },
        {
          value: 'postproc',
          label: '二次处理',
          content: api.postproc ? (
            <PostProcPanel
              api={api.postproc}
              activeModules={activePostMods}
              notify={notify}
              onJump={(t, sub) => { if (t === 'image') api.openImagePanel?.(sub); else if (t === 'overview') setSettingsTab('modules'); else handleTab(t); }}
              onJumpOverview={() => setSettingsTab('modules')}
              onJumpImage={(sub) => api.openImagePanel?.(sub)}
              renderModel={(mApi, title, note) => <ModelConfig api={mApi} title={title} note={note} />}
            />
          ) : (
            <SettingSection title="脚本未运行">
              <Note>「🧰 工具箱」脚本未运行，暂无法调用统一二次处理副模型引擎。</Note>
            </SettingSection>
          ),
        },
        { value: 'limits', label: '上限设置', content: <SettingsLimitsTab api={api} notify={notify} /> },
        { value: 'display', label: '显示与存档', content: <SettingsDisplayTab api={api} notify={notify} /> },
        { value: 'debug', label: '历史与调试', content: <DebugTab api={api} notify={notify} /> },
      ]}
    />
  );

  const body = settingsOpen ? (
    settingsContent
  ) : (
    <div ref={navRef} data-solve="panel-body" data-layout={wideNav ? 'sidebar' : 'tabs'}>
      {wideNav ? (
        <>
          <div data-solve-part="nav">
            <NavList
              layout="sidebar"
              label="变量中心"
              current={tab}
              onSelect={handleTab}
              items={visibleTabs.map((t) => ({ id: t, label: t }))}
            />
          </div>
          <div data-solve-part="main" role="region" aria-label={tab}>
            <React.Fragment key={tab}>{renderMainContent(tab)}</React.Fragment>
          </div>
        </>
      ) : (
        <Tabs
          label="变量中心"
          mode="scroll"
          sticky
          swipe
          value={tab}
          onValueChange={handleTab}
          items={visibleTabs.map((t) => ({ value: t, label: t, content: renderMainContent(t) }))}
        />
      )}
    </div>
  );

  const panelEl = (
    <Panel
      onNarrowChange={setNarrow}
      title={headerTitle}
      actions={headerActions}
      onClose={onClose}
      defaultSize={defaultSize}
      minSize={{ w: 360, h: 420 }}
      {...(pending.length && interact ? { footer: <PendingNarration host={interact} /> } : {})}
    >
      {body}
      {toast ? <Toast key={toast.n} message={toast.msg} onClose={() => setToast(null)} /> : null}
    </Panel>
  );

  return (
    <CopyCtx.Provider value={copy}>
      <KitProvider value={kamiSolveKit}>
        <TooltipProvider>
          <NavigateContext.Provider value={navigate}>
            <InteractLayer {...(interact ? { host: interact } : {})}>
              {model ? <ModelContext.Provider value={model}>{panelEl}</ModelContext.Provider> : panelEl}
            </InteractLayer>
          </NavigateContext.Provider>
        </TooltipProvider>
      </KitProvider>
    </CopyCtx.Provider>
  );
}
