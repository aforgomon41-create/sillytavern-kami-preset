/**
 * 统一二次处理设置面板（挂载于「🧬 变量 → 二次处理」页签）：
 * - 单次副模型请求合并所有处于「二次处理」状态的模块（角色档案 / 剧情线 / 世界志 / 场景时钟 / 插图与衣柜）。
 * - 「二次处理提示词」沿用旧版生图直观模式：模板栏 + 附加前置 + 随模块开关动态增减的任务提示词卡片 + 附加后置。
 * - Prompt 预览弹窗允许点击遮罩关闭（纯查看），其余弹窗默认不点遮罩关闭。
 */
import { switchIllustration } from './illustration-switch';
import * as React from 'react';
import {
  Badge, Button, CollapseCard, Dialog, InfoPopover, Segmented, Select, SettingRow, Switch, TextArea, TextField, ICONS
} from '../ds';
import type {
  LlmApi, PostProcBridge, PostProcEntryPos, PostProcEntryScope,
  PostProcPromptConfig, PostProcPromptEntry, PostProcPromptPreview
} from './toolbox-types';

const Row = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>
);
const Stack = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-group)' }}>{children}</div>
);
const Note = ({ children, tone }: { children: React.ReactNode; tone?: 'danger' | 'warning' }): React.JSX.Element => (
  <p style={{ color: tone ? 'var(--k-' + tone + ')' : 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)', margin: 0, lineHeight: 1.5 }}>{children}</p>
);

const MOD_LABELS: Record<string, string> = {
  characters: '角色与社交',
  threads: '剧情线',
  map: '地图',
  world: '世界',
  scene: '场景时钟',
  illustration: '插图与衣柜'
};

const DEFAULT_PROMPT_CFG: PostProcPromptConfig = {
  modelAdapter: 'auto',
  geminiBlockCot: true,
  claudePrefill: false,
  customAdapterHead: '',
  customAdapterTail: '',
  wardrobePrompt: '',
  historyEnabled: true,
  historyCount: 6,
  historyIncludeAi: true,
  historyIncludeUser: true,
  historyTrimMode: 'smart',
  historyPerFloorChars: 3000,
  historyTotalChars: 18000,
  includeCardRef: true,
  includePrevFloor: true,
  includeGlobalChars: true,
  includeGlobalOutfits: true,
  globalCharFolders: [],
  globalOutfitFolders: []
};

const ADAPTER_LABELS: Record<string, string> = {
  auto: '自动识别',
  gemini: 'Gemini 适配',
  ds_glm: 'DeepSeek / GLM 适配',
  claude: 'Claude 适配',
  none: '通用 / 不开'
};

const SECTION_LABELS: Record<string, string> = {
  adapter_head: '① 模型适配·顶',
  extra_head: '① 附加前置',
  task_protocol: '② 任务说明与协议',
  protocol_entry: '② 协议条目（自定义角色）',
  payload: '④⑤ 状态 / 角色库 / 聊天参考 / 目标正文',
  extra_tail: '⑥ 附加后置',
  adapter_tail: '⑥ 模型适配·底',
  adapter_cot: '⑥ Gemini 卡思维链',
  adapter_prefill: '⑥ Claude 预填'
};

const ROLE_OPTS: Array<{ value: PostProcPromptEntry['role']; label: string }> = [
  { value: 'system', label: 'system' },
  { value: 'user', label: 'user' },
  { value: 'assistant', label: 'assistant' }
];

function isScopeActive(scope: PostProcEntryScope, activeMods: string[], maintainWardrobe: boolean): boolean {
  const hasChar = activeMods.includes('characters');
  const hasThread = activeMods.includes('threads');
  const hasMap = activeMods.includes('map');
  const hasWorld = activeMods.includes('world');
  const hasScene = activeMods.includes('scene');
  const hasIllust = activeMods.includes('illustration');
  const needWardrobe = hasIllust && maintainWardrobe;
  const needSolveOps = hasChar || hasThread || hasMap || hasWorld || needWardrobe;
  switch (scope) {
    case 'always': return true;
    case 'vars_only': return !hasIllust;
    case 'solve_ops': return needSolveOps;
    case 'characters': return hasChar;
    case 'threads': return hasThread;
    case 'map': return hasMap;
    case 'world': return hasWorld;
    case 'scene': return hasScene;
    case 'illustration': return hasIllust;
    case 'wardrobe': return needWardrobe;
  }
}

function MiniNum({ value, label, min, max, width = 76, onCommit }: {
  value: number; label: string; min: number; max: number; width?: number; onCommit: (n: number) => void;
}): React.JSX.Element {
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => { setDraft(String(value)); }, [value]);
  const commit = (): void => {
    const n = Number(draft);
    if (Number.isFinite(n)) { onCommit(Math.max(min, Math.min(max, Math.round(n)))); }
    else { setDraft(String(value)); }
  };
  return (
    <span style={{ display: 'block', width }}>
      <TextField type="number" inputMode="numeric" size="sm" aria-label={label} value={draft} min={min} max={max}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); } }} />
    </span>
  );
}

function CommitArea({ value, label, rows = 4, placeholder, onCommit }: {
  value: string; label: string; rows?: number; placeholder?: string; onCommit: (v: string) => void;
}): React.JSX.Element {
  const [draft, setDraft] = React.useState(value);
  const editing = React.useRef(false);
  React.useEffect(() => { if (!editing.current) { setDraft(value); } }, [value]);
  return (
    <TextArea rows={rows} aria-label={label} value={draft} {...(placeholder ? { placeholder } : {})}
      onFocus={() => { editing.current = true; }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { editing.current = false; if (draft !== value) { onCommit(draft); } }} />
  );
}

function FolderToggleChips({ folders, selected, onChange }: {
  folders: string[]; selected: string[]; onChange: (next: string[]) => void;
}): React.JSX.Element {
  const toggle = (name: string): void => {
    if (selected.includes(name)) { onChange(selected.filter((x) => x !== name)); }
    else { onChange([...selected, name]); }
  };
  if (!folders.length) { return <Note>暂无全局文件夹（默认全部参与注入）。</Note>; }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
      <button type="button" onClick={() => onChange([])} style={{
        padding: '2px 8px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
        border: 'var(--k-border-w) solid ' + (!selected.length ? 'var(--k-accent)' : 'var(--k-divider)'),
        background: !selected.length ? 'var(--k-selected)' : 'var(--k-surface-1)',
        color: !selected.length ? 'var(--k-on-selected)' : 'var(--k-on-muted)'
      }}>全部</button>
      {folders.map((fn) => {
        const on = selected.includes(fn);
        return (
          <button key={fn} type="button" onClick={() => toggle(fn)} style={{
            padding: '2px 8px', borderRadius: 999, fontSize: 'var(--k-fs-xs)', cursor: 'pointer',
            border: 'var(--k-border-w) solid ' + (on ? 'var(--k-accent)' : 'var(--k-divider)'),
            background: on ? 'var(--k-selected)' : 'var(--k-surface-1)',
            color: on ? 'var(--k-on-selected)' : 'var(--k-on-muted)'
          }}>{fn}</button>
        );
      })}
    </div>
  );
}

export interface PostProcPanelProps {
  api: PostProcBridge;
  notify: (msg: string) => void;
  onJump: (tab: string, subTab?: string) => void;
  renderModel: (api: LlmApi, title: string, note: string) => React.ReactNode;
  activeModules?: string[];
  onJumpOverview?: () => void;
  onJumpImage?: (subTab?: string) => void;
}

export function PostProcPanel({ api, notify, onJump, renderModel, activeModules: activeModsProp, onJumpOverview, onJumpImage }: PostProcPanelProps): React.JSX.Element {
  const s = api.get();
  const il = s.illustration;
  const rt = s.runtime;
  const illLlm = api.illustrationLlm || api.llm;
  const llmSnap = illLlm.get();
  const pc: PostProcPromptConfig = { ...DEFAULT_PROMPT_CFG, ...(il.promptConfig || {}) };
  const activeMods = activeModsProp || s.activeModules || (il.enabled ? ['illustration'] : []);
  const hasIllust = activeMods.includes('illustration');
  const presetState = s.preset;
  const entries: PostProcPromptEntry[] = presetState?.entries || [];
  const defaultsMap: Record<string, string> = presetState?.defaults || {};

  const [conflictOpen, setConflictOpen] = React.useState(false);
  const [tplName, setTplName] = React.useState('');
  const [preview, setPreview] = React.useState<PostProcPromptPreview | null>(null);

  const External = ICONS['external-link'];
  const Stop = ICONS['square'];
  const Play = ICONS['play'];
  const Eye = ICONS['eye'];

  const modelMeta = llmSnap.mode === 'custom'
    ? (llmSnap.current?.model || llmSnap.current?.name || '自定义接口')
    : (llmSnap.pick || '当前酒馆连接');
  const resolvedAdapter = pc.modelAdapter === 'auto' ? (il.detectedAdapter || 'none') : pc.modelAdapter;
  const adapterMeta = pc.modelAdapter === 'auto'
    ? ('自动 → ' + (ADAPTER_LABELS[resolvedAdapter] || resolvedAdapter))
    : (ADAPTER_LABELS[pc.modelAdapter] || pc.modelAdapter);

  const patchPc = (patch: Partial<PostProcPromptConfig>): void => {
    api.configure({ illustration: { promptConfig: patch } });
  };
  const jumpImg = (sub?: string): void => {
    if (onJumpImage) { onJumpImage(sub); } else { onJump('image', sub || 'overview'); }
  };

  const toggleIllustration = (next: boolean): void => {
    if (next && api.isPresetText2ImgOn()) {
      setConflictOpen(true);
      return;
    }
    api.setIllustrationLink(next);
  };

  const confirmDisableText2Img = (): void => {
    setConflictOpen(false);
    notify(switchIllustration('预设「文生图」', '二次处理插图',
      () => api.disablePresetText2Img(), () => api.setIllustrationLink(true)));
  };

  const openPreview = (): void => {
    if (!api.previewPrompt) { notify('当前版本暂不支持预览 Prompt'); return; }
    setPreview(api.previewPrompt());
  };

  const updateEntries = (next: PostProcPromptEntry[]): void => {
    if (api.setPresetEntries) { api.setPresetEntries(next); }
  };

  const patchEntry = (id: string, patch: Partial<PostProcPromptEntry>): void => {
    updateEntries(entries.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  };

  const moveWithinGroup = (pos: PostProcEntryPos, id: string, dir: -1 | 1): void => {
    const groupIndices: number[] = [];
    entries.forEach((e, i) => { if (e.position === pos) { groupIndices.push(i); } });
    const gIdx = groupIndices.findIndex((i) => entries[i]?.id === id);
    const gTo = gIdx + dir;
    if (gIdx < 0 || gTo < 0 || gTo >= groupIndices.length) { return; }
    const copy = entries.slice();
    const a = groupIndices[gIdx]!;
    const b = groupIndices[gTo]!;
    const tmp = copy[a]!;
    copy[a] = copy[b]!;
    copy[b] = tmp;
    updateEntries(copy);
  };

  const addExtraEntry = (pos: 'head' | 'tail'): void => {
    const prefix = pos === 'head' ? 'extra_head_' : 'extra_tail_';
    const item: PostProcPromptEntry = {
      id: prefix + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
      name: (pos === 'head' ? '前置' : '后置') + '条目',
      role: 'system',
      position: pos,
      scope: 'always',
      enabled: true,
      source: 'custom',
      content: '',
      builtin: false
    };
    updateEntries([...entries, item]);
  };

  const removeEntry = (id: string): void => {
    updateEntries(entries.filter((x) => x.id !== id));
  };

  const headEntries = entries.filter((e) => e.position === 'head');
  const tailEntries = entries.filter((e) => e.position === 'tail');
  const protocolEntries = entries.filter((e) => e.position === 'protocol');
  const activeTaskEntries = activeMods.length
    ? protocolEntries.filter((e) => isScopeActive(e.scope, activeMods, il.maintainWardrobe))
    : [];
  const inactiveTaskEntries = activeMods.length
    ? protocolEntries.filter((e) => !isScopeActive(e.scope, activeMods, il.maintainWardrobe))
    : protocolEntries;

  const renderExtraSection = (pos: 'head' | 'tail', list: PostProcPromptEntry[]): React.JSX.Element => {
    const label = pos === 'head' ? '附加前置条目' : '附加后置条目';
    return (
      <CollapseCard title={label} persistKey={'postproc:common:extra-' + pos} meta={list.length + ' 条'} defaultOpen={false}>
        <div style={{ display: 'grid', gap: 8 }}>
          {list.map((entry, idx) => (
            <div key={entry.id} data-pp-extra={pos} style={{ display: 'grid', gap: 6, padding: 8, borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
              <Row>
                <Switch size="sm" aria-label={'启用 ' + label + ' #' + (idx + 1)} checked={entry.enabled}
                  onCheckedChange={(v) => patchEntry(entry.id, { enabled: v })} />
                <span style={{ width: 108 }}>
                  <Select size="sm" aria-label={label + ' #' + (idx + 1) + ' 角色'} options={ROLE_OPTS} value={entry.role}
                    onValueChange={(v) => patchEntry(entry.id, { role: v as PostProcPromptEntry['role'] })} />
                </span>
                <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
                  <Button size="sm" variant="ghost" aria-label={'上移 ' + label + ' #' + (idx + 1)} disabled={idx <= 0}
                    onClick={() => moveWithinGroup(pos, entry.id, -1)}>↑</Button>
                  <Button size="sm" variant="ghost" aria-label={'下移 ' + label + ' #' + (idx + 1)} disabled={idx >= list.length - 1}
                    onClick={() => moveWithinGroup(pos, entry.id, 1)}>↓</Button>
                  <Button size="sm" variant="ghost" onClick={() => removeEntry(entry.id)}>删除</Button>
                </span>
              </Row>
              <CommitArea rows={3} label={label + ' #' + (idx + 1) + ' 内容'} placeholder="输入要附加发送给副模型的提示词…"
                value={entry.content} onCommit={(v) => patchEntry(entry.id, { content: v })} />
            </div>
          ))}
          <Row>
            <Button size="sm" onClick={() => addExtraEntry(pos)}>+ 添加{pos === 'head' ? '前置' : '后置'}条目</Button>
          </Row>
        </div>
      </CollapseCard>
    );
  };

  const renderTaskCard = (ent: PostProcPromptEntry, idx: number, total: number, isActiveScope: boolean): React.JSX.Element => {
    const defText = defaultsMap[ent.id] || '';
    const isCustom = ent.source === 'custom' && !!ent.content.trim();
    const displayVal = isCustom ? ent.content : defText;
    const metaText = !ent.enabled
      ? '已停用'
      : isCustom
        ? (isActiveScope ? '已自定义 · 已注入' : '已自定义')
        : (isActiveScope ? '默认 · 已注入' : '未启用模块');
    return (
      <div key={ent.id} data-pp-task={ent.id} data-pp-active={isActiveScope ? '1' : '0'}>
        <CollapseCard
          title={ent.name}
          persistKey={'postproc:task:' + ent.id}
          meta={metaText}
          defaultOpen={false}>
          <div style={{ display: 'grid', gap: 8 }}>
            <Row>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--k-fs-xs)', cursor: 'pointer' }}>
                <Switch size="sm" aria-label={'启用 ' + ent.name} checked={ent.enabled}
                  onCheckedChange={(v) => patchEntry(ent.id, { enabled: v })} />
                <span>{ent.enabled ? '启用' : '停用'}</span>
              </label>
              <span style={{ width: 108 }}>
                <Select size="sm" aria-label={ent.name + ' 角色'} options={ROLE_OPTS} value={ent.role}
                  onValueChange={(v) => patchEntry(ent.id, { role: v as PostProcPromptEntry['role'] })} />
              </span>
              <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
                <Button size="sm" variant="ghost" aria-label={'上移 ' + ent.name} disabled={idx <= 0}
                  onClick={() => moveWithinGroup('protocol', ent.id, -1)}>↑</Button>
                <Button size="sm" variant="ghost" aria-label={'下移 ' + ent.name} disabled={idx >= total - 1}
                  onClick={() => moveWithinGroup('protocol', ent.id, 1)}>↓</Button>
                {ent.builtin && api.resetPresetEntry ? (
                  <Button size="sm" variant="ghost" onClick={() => {
                    api.resetPresetEntry?.(ent.id);
                    notify('已恢复「' + ent.name + '」默认提示词');
                  }}>重置默认</Button>
                ) : null}
              </span>
            </Row>
            <CommitArea
              rows={ent.id === 'pp_illust_task' || ent.id === 'pp_wardrobe' ? 8 : 6}
              label={ent.name}
              value={displayVal}
              onCommit={(v) => {
                const trimmed = v.trim();
                if (ent.builtin && (!trimmed || trimmed === defText.trim())) {
                  patchEntry(ent.id, { source: 'builtin', content: '' });
                } else {
                  patchEntry(ent.id, { source: 'custom', content: v });
                }
              }}
            />
          </div>
        </CollapseCard>
      </div>
    );
  };

  const historyList = Array.isArray(rt.history) ? rt.history : [];

  return (
    <Stack>
      {/* 统一二次处理控制条 */}
      <div style={{ display: 'grid', gap: 8, padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
        <Row>
          <strong style={{ fontSize: 'var(--k-fs-sm)' }}>统一二次处理</strong>
          <Badge tone={rt.running ? 'accent' : activeMods.length ? 'success' : 'neutral'}>
            {rt.running ? '运行中' : activeMods.length ? ('已合并 ' + activeMods.length + ' 项') : '未开启任何模块'}
          </Badge>
          {activeMods.map((m) => <Badge key={m} tone="info">{MOD_LABELS[m] || m}</Badge>)}
        </Row>
        {!activeMods.length ? (
          <Row>
            <Note>当前没有模块设为「二次处理」。请先前往总览开启至少一项，所有启用项将合并为单次副模型请求。</Note>
            {onJumpOverview ? <Button size="sm" onClick={onJumpOverview}>前往总览</Button> : null}
          </Row>
        ) : (
          <Note>每次运行仅发起 1 次副模型请求，自动合并上述启用模块并按 Schema v6 白名单写回 SOLVE。</Note>
        )}
        <Row>
          {rt.running ? (
            <Button size="sm" variant="danger" onClick={() => api.cancel()}>
              {Stop ? <Stop width={13} height={13} aria-hidden="true" /> : null} 中断处理
            </Button>
          ) : (
            <Button size="sm" variant="primary" disabled={!activeMods.length} onClick={() => { void api.runLatest(); }}>
              {Play ? <Play width={13} height={13} aria-hidden="true" /> : null} 立即运行最新楼
            </Button>
          )}
          <Button size="sm" onClick={openPreview}>
            {Eye ? <Eye width={13} height={13} aria-hidden="true" /> : null} 预览合并 Prompt
          </Button>
          {onJumpOverview ? (
            <Button size="sm" variant="ghost" onClick={onJumpOverview}>调整模块三态</Button>
          ) : null}
        </Row>
        {rt.status !== '就绪' || rt.lastError ? (
          <Note {...(rt.lastError ? { tone: 'danger' as const } : {})}>
            {rt.status}{rt.lastMs > 0 && !rt.running ? ('（耗时 ' + (rt.lastMs / 1000).toFixed(1) + 's）') : ''}
          </Note>
        ) : null}
      </div>

      {/* 副模型配置 */}
      <CollapseCard title="副模型" persistKey="postproc:illustration:model" meta={modelMeta} defaultOpen={false}>
        {renderModel(illLlm, '副模型', '所有处于「二次处理」状态的模块共用此副模型；自定义接口与本机密钥与压缩、手动搜索共用同一配置池。')}
      </CollapseCard>

      {/* 自动触发与运行记录 */}
      <CollapseCard title="自动触发与运行记录" persistKey="postproc:common:trigger" meta={il.autoRun ? '自动开启' : '仅手动'} defaultOpen>
        <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
          <SettingRow
            label="回复完成后自动运行"
            description="会自动调用副模型" help="默认关闭；随时可点击预设按钮栏最右侧的快捷按钮（⚡ 二次处理）或上方按钮手动处理最新回复"
            control={<Switch size="sm" checked={il.autoRun} onCheckedChange={(v) => api.configure({ illustration: { autoRun: v } })} />}
          />
          <SettingRow
            label="触发最短字数"
            help="回复正文字数低于此值时自动跳过，避免浪费副模型调用"
            control={<MiniNum value={il.minChars} label="触发最短字数" min={0} max={2000} onCommit={(n) => api.configure({ illustration: { minChars: n } })} />}
          />
          {historyList.length ? (
            <CollapseCard title={'最近运行记录（' + historyList.length + '）'} persistKey="postproc:common:history" meta="最新 10 次" defaultOpen={false}>
              <div style={{ display: 'grid', gap: 6 }}>
                {historyList.map((h, i) => (
                  <div key={h.at + '-' + i} style={{ padding: '6px 8px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)', fontSize: 'var(--k-fs-xs)', display: 'grid', gap: 2 }}>
                    <Row>
                      <Badge tone={h.error ? 'danger' : 'success'}>#{h.floor}</Badge>
                      <span>{h.modules.map((m) => MOD_LABELS[m] || m).join(' + ')}</span>
                      <span style={{ marginLeft: 'auto', color: 'var(--k-on-muted)' }}>{(h.ms / 1000).toFixed(1)}s</span>
                    </Row>
                    <Note {...(h.error ? { tone: 'danger' as const } : {})}>{h.error || h.summary}</Note>
                    {h.warnings && h.warnings.length ? <Note tone="warning">拦截/提示：{h.warnings.join('；')}</Note> : null}
                  </div>
                ))}
              </div>
            </CollapseCard>
          ) : null}
        </div>
      </CollapseCard>

      {/* 模型适配与聊天参考（共用） */}
      <CollapseCard title="模型适配与聊天参考（共用）" persistKey="postproc:common:context" meta={adapterMeta + (pc.historyEnabled ? (' · 近 ' + pc.historyCount + ' 楼 · ' + pc.historyPerFloorChars + '/' + pc.historyTotalChars) : ' · 未注入历史')} defaultOpen={false}>
        <div style={{ display: 'grid', gap: 10 }}>
          <SettingRow
            label="适配预设"
            description={il.activeModelName ? ('当前识别模型：' + il.activeModelName) : '自动按所选副模型名称匹配'}
            control={
              <span style={{ width: 170 }}>
                <Select size="sm" aria-label="模型适配预设"
                  options={[
                    { value: 'auto', label: '自动识别' },
                    { value: 'gemini', label: 'Gemini 适配' },
                    { value: 'ds_glm', label: 'DeepSeek / GLM 适配' },
                    { value: 'claude', label: 'Claude 适配' },
                    { value: 'none', label: '通用 / 不开' }
                  ]}
                  value={pc.modelAdapter}
                  onValueChange={(v) => patchPc({ modelAdapter: v as PostProcPromptConfig['modelAdapter'] })} />
              </span>
            }
          />
          {resolvedAdapter === 'gemini' ? (
            <SettingRow label="Gemini 卡原生思维链" help="在末尾附带禁用冗长思考标记，显著提速防超时"
              control={<Switch size="sm" checked={pc.geminiBlockCot} onCheckedChange={(v) => patchPc({ geminiBlockCot: v })} />} />
          ) : null}
          {resolvedAdapter === 'claude' ? (
            <SettingRow label="Claude 预填 {" help="末尾加 assistant 预填左花括号提升 JSON 稳定率（不兼容中转请关闭）"
              control={<Switch size="sm" checked={pc.claudePrefill} onCheckedChange={(v) => patchPc({ claudePrefill: v })} />} />
          ) : null}
          <div style={{ display: 'grid', gap: 4 }}>
            <Note>自定义覆盖顶部适配（留空使用内置预设）：</Note>
            <CommitArea rows={2} label="自定义顶部适配" placeholder="留空则使用所选内置预设顶部声明"
              value={pc.customAdapterHead} onCommit={(v) => patchPc({ customAdapterHead: v })} />
          </div>
          <div style={{ display: 'grid', gap: 4 }}>
            <Note>自定义覆盖底部复核锚（留空使用内置预设）：</Note>
            <CommitArea rows={2} label="自定义底部适配" placeholder="留空则使用所选内置预设底部复核锚"
              value={pc.customAdapterTail} onCommit={(v) => patchPc({ customAdapterTail: v })} />
          </div>
          <SettingRow label="注入聊天历史参考" description="仅作参考，不重复处理历史楼层" help="帮助副模型理解指代、场景连续性与换装脉络"
            control={<Switch size="sm" checked={pc.historyEnabled} onCheckedChange={(v) => patchPc({ historyEnabled: v })} />} />
          {pc.historyEnabled ? (
            <>
              <SettingRow label="参考楼层数" description="默认 6 楼（0~20）"
                control={<MiniNum width={68} value={pc.historyCount} label="参考楼层数" min={0} max={20} onCommit={(n) => patchPc({ historyCount: n })} />} />
              <SettingRow label="包含 AI 正文" control={<Switch size="sm" checked={pc.historyIncludeAi} onCheckedChange={(v) => patchPc({ historyIncludeAi: v })} />} />
              <SettingRow label="包含用户回复" control={<Switch size="sm" checked={pc.historyIncludeUser} onCheckedChange={(v) => patchPc({ historyIncludeUser: v })} />} />
              <SettingRow label="历史裁剪模式" description={pc.historyTrimMode === 'smart' ? '最近 2 楼全正文，更早优先摘要或截断' : '全部参考楼层保留清洗后完整正文'}
                control={
                  <Segmented size="sm" label="历史裁剪模式" value={pc.historyTrimMode}
                    options={[{ value: 'smart', label: '智能精简' }, { value: 'full', label: '完整正文' }]}
                    onValueChange={(v) => patchPc({ historyTrimMode: v as 'smart' | 'full' })} />
                } />
              <SettingRow label="字数上限（单楼 / 总计）"
                control={
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <MiniNum width={76} value={pc.historyPerFloorChars} label="单楼字数上限" min={150} max={20000} onCommit={(n) => patchPc({ historyPerFloorChars: n })} />
                    <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)' }}>/</span>
                    <MiniNum width={82} value={pc.historyTotalChars} label="总字数上限" min={300} max={100000} onCommit={(n) => patchPc({ historyTotalChars: n })} />
                  </div>
                } />
            </>
          ) : null}
          <SettingRow label="附带角色卡/用户人设参考" help="解决开局前 1~2 楼正文无外貌/背景导致无法建档的问题"
            control={<Switch size="sm" checked={pc.includeCardRef} onCheckedChange={(v) => patchPc({ includeCardRef: v })} />} />
        </div>
      </CollapseCard>

      {/* 二次处理提示词（沿用生图直观模式：模板栏 + 附加前置 + 随模块开关变化的任务提示词 + 附加后置） */}
      <CollapseCard
        title="二次处理提示词"
        persistKey="postproc:common:prompts"
        meta={(presetState?.currentTemplate || '默认') + ' · 当前生效 ' + activeTaskEntries.length + ' 条'}
        defaultOpen={activeMods.length > 0}>
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <span style={{ flex: '1 1 140px', minWidth: 0 }}>
              <Select size="sm" aria-label="提示词模板"
                options={(presetState?.templates || ['默认']).map((t) => ({ value: t, label: t }))}
                value={presetState?.currentTemplate || '默认'}
                onValueChange={(v) => { api.switchPresetTemplate?.(v); }} />
            </span>
            <span style={{ width: 132 }}>
              <TextField size="sm" placeholder="新模板名" aria-label="模板名称" value={tplName} onChange={(e) => setTplName(e.target.value)} />
            </span>
            <Button size="sm" onClick={() => { if (api.savePresetTemplate?.(tplName)) { setTplName(''); } }}>存为模板</Button>
            <Button size="sm" variant="ghost" onClick={() => { api.deletePresetTemplate?.(); }}>删除</Button>
            {api.resetPromptConfig ? (
              <Button size="sm" variant="ghost" onClick={() => { api.resetPromptConfig?.(); notify('已恢复二次处理默认提示词'); }}>恢复默认</Button>
            ) : null}
          </div>

          {renderExtraSection('head', headEntries)}

          <div style={{ display: 'grid', gap: 6 }}>
            <Row>
              <strong style={{ fontSize: 'var(--k-fs-xs)' }}>任务提示词</strong>
              <Badge tone={activeTaskEntries.length ? 'accent' : 'neutral'}>当前生效 {activeTaskEntries.length} 条</Badge>
            </Row>
            {!activeMods.length ? (
              <Note>当前没有模块设为「二次处理」。开启模块后，此处会自动显示对应任务提示词。</Note>
            ) : (
              activeTaskEntries.map((ent, idx) => renderTaskCard(ent, idx, activeTaskEntries.length, true))
            )}
          </div>

          {inactiveTaskEntries.length ? (
            <CollapseCard
              title={'查看未启用模块条目 (' + inactiveTaskEntries.length + ')'}
              persistKey="postproc:common:inactive-tasks"
              meta="当前不注入"
              defaultOpen={false}>
              <div style={{ display: 'grid', gap: 6 }}>
                {inactiveTaskEntries.map((ent, idx) => renderTaskCard(ent, idx, inactiveTaskEntries.length, false))}
              </div>
            </CollapseCard>
          ) : null}

          {renderExtraSection('tail', tailEntries)}
        </div>
      </CollapseCard>

      {/* 插图专项设置（仅参数与索引筛选，提示词统一在上方管理） */}
      <CollapseCard
        title="插图专项设置"
        persistKey="postproc:illustration:params"
        meta={hasIllust ? '已启用' : '未启用'}
        defaultOpen={false}>
        <div style={{ display: 'grid', gap: 10 }}>
          <SettingRow
            label="启用插图二次处理"
            description="开启后将在统一二次处理请求中生成插图分镜"
            control={
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Button size="sm" variant="ghost" onClick={() => jumpImg('overview')}>
                  前往生图设置 {External ? <External width={13} height={13} aria-hidden="true" /> : null}
                </Button>
                <Switch size="sm" aria-label="启用插图二次处理" checked={il.enabled} onCheckedChange={toggleIllustration} />
              </div>
            }
          />
          <SettingRow
            label="插图数量范围"
            description="与预设变量联动，修改会同步写回预设"
            info={<InfoPopover label="插图数量范围说明"><p style={{ margin: 0 }}>此范围与预设变量 <code>image_count_min</code> / <code>image_count_max</code> 实时同步。</p></InfoPopover>}
            control={
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <MiniNum width={64} value={il.minCount} label="最少插图数" min={0} max={20} onCommit={(n) => api.configure({ illustration: { minCount: n } })} />
                <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)' }}>~</span>
                <MiniNum width={64} value={il.maxCount} label="最多插图数" min={0} max={30} onCommit={(n) => api.configure({ illustration: { maxCount: n } })} />
              </div>
            }
          />
          <SettingRow
            label="允许模型自选画幅"
            help="与「工具箱 → 生图 → 概览」同一开关"
            control={<Switch size="sm" checked={il.allowModelSize} onCheckedChange={(v) => api.configure({ illustration: { allowModelSize: v } })} />}
          />
          <SettingRow
            label="插图方式"
            description={il.writeMode === 'solve' ? '不改动消息原文，挂载于 SOLVE 变量中' : '直接将包裹符号块写入消息原文'}
            control={
              <Segmented size="sm" label="插图方式" value={il.writeMode}
                options={[{ value: 'solve', label: '外挂变量' }, { value: 'rewrite', label: '修改原文' }]}
                onValueChange={(v) => api.configure({ illustration: { writeMode: v as 'solve' | 'rewrite' } })} />
            }
          />
          <SettingRow
            label="维护角色视觉档案与衣柜"
            description="自动更新角色外貌与衣柜"
            control={
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Button size="sm" variant="ghost" onClick={() => jumpImg('wardrobe')}>前往衣柜 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button>
                <Switch size="sm" checked={il.maintainWardrobe} onCheckedChange={(v) => api.configure({ illustration: { maintainWardrobe: v } })} />
              </div>
            }
          />
          <SettingRow label="附带上一楼分镜简表" help="帮助副模型主动错开相邻楼层的景别与构图"
            control={<Switch size="sm" checked={pc.includePrevFloor} onCheckedChange={(v) => patchPc({ includePrevFloor: v })} />} />

          <CollapseCard title="全局角色库与衣柜索引筛选" persistKey="postproc:illustration:m-library" meta={((pc.includeGlobalChars ? 1 : 0) + (pc.includeGlobalOutfits ? 1 : 0)) + '/2 全局索引'} defaultOpen={false}>
            <div style={{ display: 'grid', gap: 8 }}>
              <SettingRow label="注入全局角色索引" control={<Switch size="sm" checked={pc.includeGlobalChars} onCheckedChange={(v) => patchPc({ includeGlobalChars: v })} />} />
              {pc.includeGlobalChars ? (
                <FolderToggleChips folders={il.availableGlobalCharFolders || []} selected={pc.globalCharFolders}
                  onChange={(next) => patchPc({ globalCharFolders: next })} />
              ) : null}
              <SettingRow label="注入全局衣柜索引" control={<Switch size="sm" checked={pc.includeGlobalOutfits} onCheckedChange={(v) => patchPc({ includeGlobalOutfits: v })} />} />
              {pc.includeGlobalOutfits ? (
                <FolderToggleChips folders={il.availableGlobalOutfitFolders || []} selected={pc.globalOutfitFolders}
                  onChange={(next) => patchPc({ globalOutfitFolders: next })} />
              ) : null}
            </div>
          </CollapseCard>
        </div>
      </CollapseCard>

      {conflictOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setConflictOpen(false); } }} title="与「文生图」互斥" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setConflictOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={confirmDisableText2Img}>关闭文生图并开启</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)', lineHeight: 1.6 }}>
            预设中的「🎨 文生图」目前处于开启状态。开启「二次处理插图」将自动关闭它（避免重复插图）；正文里已有的标签块仍会正常渲染。
          </p>
        </Dialog>
      ) : null}

      {preview ? (
        <Dialog clean open dismissOnOutsideClick onOpenChange={(o) => { if (!o) { setPreview(null); } }}
          title={'合并 Prompt 预览（约 ' + preview.stats.approxTokens + ' tokens · ' + preview.stats.totalChars + ' 字）'} size="lg"
          footer={<>
            <span style={{ marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
              适配器：{ADAPTER_LABELS[preview.adapterId] || preview.adapterId}
              {preview.stats.activeEntryCount !== undefined ? (' · 条目 ' + preview.stats.activeEntryCount) : ''}
              {' · '}历史 {preview.stats.historyCount} 楼 · 聊天角色 {preview.stats.charCount} · 全局角色 {preview.stats.globalCharCount} · 衣柜 {preview.stats.outfitCount}
            </span>
            <Button size="sm" variant="primary" onClick={() => setPreview(null)}>关闭</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8, maxHeight: '62dvh', overflowY: 'auto', paddingRight: 2 }}>
            {preview.messages.map((m, idx) => (
              <div key={idx} style={{ display: 'grid', gap: 4, padding: 8, borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                <Row>
                  <Badge tone="accent">{m.role}</Badge>
                  <Badge>{SECTION_LABELS[m.section || ''] || m.section || ('消息 #' + (idx + 1))}</Badge>
                  <span style={{ marginLeft: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>{m.content.length} 字</span>
                </Row>
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 'var(--k-fs-xs)', lineHeight: 1.5, fontFamily: 'var(--k-font-mono, monospace)', color: 'var(--k-on)' }}>{m.content}</pre>
              </div>
            ))}
          </div>
        </Dialog>
      ) : null}
    </Stack>
  );
}
