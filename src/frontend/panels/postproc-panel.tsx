/**
 * 二次处理中心（工具箱页签）：
 * - 无总控开关，每个用途自带独立子页签、开关、副模型选择（共用同一 API/密钥池）与专属模块化提示词。
 * - 「插图」用途使用 6 段式纯 NAI V5 模块化提示词：
 *   ① 模型适配（自动识别 / Gemini / DS·GLM / Claude / 通用）
 *   ② 任务与导演说明（自适应导演 + 取消镜头禁忌 + 条件注入画幅与 SOLVE 原生算子）
 *   ③ 聊天参考（默认最近 6 楼智能精简 + 角色卡参考 + 上楼分镜防重）
 *   ④ 角色库与共享衣柜注入（联动全局文件夹筛选）
 * - 支持一键「预览 Prompt」查看实际拼装消息与预估 Token。
 */
import { switchIllustration } from './illustration-switch';
import * as React from 'react';
import {
  Badge, Button, CollapseCard, Dialog, InfoPopover, Segmented, Select, SettingRow, Switch, Tabs, TextArea, TextField, ICONS
} from '../ds';
import type { LlmApi, PostProcBridge, PostProcPromptConfig, PostProcPromptPreview } from './toolbox-types';

const Row = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>
);
const Stack = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-group)' }}>{children}</div>
);
const Note = ({ children, tone }: { children: React.ReactNode; tone?: 'danger' | 'warning' }): React.JSX.Element => (
  <p style={{ color: tone ? 'var(--k-' + tone + ')' : 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)', margin: 0, lineHeight: 1.5 }}>{children}</p>
);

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
  historyPerFloorChars: 1200,
  historyTotalChars: 6000,
  includeCardRef: true,
  includePersonaRef: true,
  includeWorldRef: false,
  worldBook: '',
  referenceChars: 6000,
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
  payload: '④⑤ 角色库 / 聊天参考 / 目标正文',
  extra_tail: '⑥ 附加后置',
  adapter_tail: '⑥ 模型适配·底',
  adapter_cot: '⑥ Gemini 卡思维链',
  adapter_prefill: '⑥ Claude 预填'
};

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
}

export function PostProcPanel({ api, notify, onJump, renderModel }: PostProcPanelProps): React.JSX.Element {
  const s = api.get();
  const il = s.illustration;
  const rt = s.runtime;
  const illLlm = api.illustrationLlm || api.llm;
  const llmSnap = illLlm.get();
  const pc: PostProcPromptConfig = { ...DEFAULT_PROMPT_CFG, ...(il.promptConfig || {}) };
  const [purpose, setPurpose] = React.useState('illustration');
  const [conflictOpen, setConflictOpen] = React.useState(false);
  const [tplName, setTplName] = React.useState('');
  const [preview, setPreview] = React.useState<PostProcPromptPreview | null>(null);

  const External = ICONS['external-link'];
  const Stop = ICONS['square'];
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

  const openPreview = async (): Promise<void> => {
    if (!api.previewPrompt) { notify('当前版本暂不支持预览 Prompt'); return; }
    try { setPreview(await api.previewPrompt()); }
    catch (e) { notify(e instanceof Error ? e.message : '无法加载参考资料'); }
  };

  const roleOpts = [
    { value: 'system', label: 'system' },
    { value: 'user', label: 'user' },
    { value: 'assistant', label: 'assistant' }
  ];

  const illustrationTab = (
    <Stack>
      {/* 用途独立控制条 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
        <Switch size="sm" aria-label="启用插图二次处理" checked={il.enabled} onCheckedChange={toggleIllustration} />
        <strong style={{ fontSize: 'var(--k-fs-sm)' }}>插图二次处理</strong>
        <Badge tone={rt.running ? 'accent' : il.enabled ? 'success' : 'neutral'}>{rt.running ? '运行中' : il.enabled ? '已开启' : '已关闭'}</Badge>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
          {rt.running ? (
            <Button size="sm" variant="danger" onClick={() => api.cancel()}>{Stop ? <Stop width={13} height={13} aria-hidden="true" /> : null} 中断处理</Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => onJump('image', 'overview')}>生图设置 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button>
        </div>
      </div>
      <div style={{ padding: '7px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', borderLeft: '3px solid var(--k-accent)', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', lineHeight: 1.55 }}>
        <strong style={{ color: 'var(--k-on)' }}>「🖼 插图」按钮</strong>：开启「插图二次处理」后，酒馆底部预设按钮栏最右侧会出现<strong>「🖼 插图」</strong>按钮；点击即可对<strong>最新一条 AI 回复</strong>手动执行一次插图二次处理（生成分镜并按需更新角色/衣柜），运行中再次点击可随时中断。
      </div>
      {rt.status !== '就绪' || rt.lastError ? (
        <Note {...(rt.lastError ? { tone: 'danger' as const } : {})}>
          {rt.status}{rt.lastMs > 0 && !rt.running ? ('（耗时 ' + (rt.lastMs / 1000).toFixed(1) + 's）') : ''}
        </Note>
      ) : null}

      {/* 本用途独立选择的副模型 */}
      <CollapseCard title="插图副模型" persistKey="postproc:illustration:model" meta={modelMeta} defaultOpen={false}>
        {renderModel(illLlm, '插图副模型', '每个用途可独立选用不同模型；所有自定义接口与本机密钥仍与压缩、手动搜索共用同一配置池。')}
      </CollapseCard>

      {/* 插图基础设置 */}
      <CollapseCard title="插图设置" persistKey="postproc:illustration:settings" meta={il.writeMode === 'solve' ? '外挂变量' : '修改原文'} defaultOpen>
        <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
          <SettingRow
            label="回复完成后自动运行"
            description="会自动调用副模型" help="默认关闭；随时可点击预设按钮栏最右侧的「🖼 插图」手动处理最新回复"
            control={<Switch size="sm" checked={il.autoRun} onCheckedChange={(v) => api.configure({ illustration: { autoRun: v } })} />}
          />
          <SettingRow
            label="流式接收"
            description={il.stream ? '分段接收，完整返回后再写入' : '非流式，等待副模型一次返回完整结果'}
            help="默认开启。仅影响下一次二次处理，手动和自动运行共用。接口明确拒绝流式时，本次改用非流式重试一次。"
            control={<Switch size="sm" aria-label="流式接收" checked={il.stream} onCheckedChange={(v) => api.configure({ illustration: { stream: v } })} />}
          />
          <SettingRow
            label="触发最短字数"
            help="回复正文字数低于此值时自动跳过，避免浪费副模型调用"
            control={<MiniNum value={il.minChars} label="触发最短字数" min={0} max={2000} onCommit={(n) => api.configure({ illustration: { minChars: n } })} />}
          />
          <SettingRow
            label="插图数量范围"
            description="与预设变量联动，修改会同步写回预设"
            info={<InfoPopover label="插图数量范围说明"><p style={{ margin: 0 }}>此范围与预设变量 <code>image_count_min</code> / <code>image_count_max</code> 实时同步，用于告诉插图副模型每轮建议生成的插图数量。</p></InfoPopover>}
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
            help="与「生图 → 概览」同一开关；开启后才会向提示词注入画幅自选规则与 size 字段"
            control={<Switch size="sm" checked={il.allowModelSize} onCheckedChange={(v) => api.configure({ illustration: { allowModelSize: v } })} />}
          />
          <SettingRow
            label="插图方式"
            description={il.writeMode === 'solve' ? '不改动消息原文，挂载于 SOLVE 变量中' : '直接将包裹符号块写入消息原文'}
            info={
              <InfoPopover label="插图方式说明">
                <div style={{ display: 'grid', gap: 6 }}>
                  <p style={{ margin: 0 }}><strong>外挂变量（推荐）</strong>：插图信息保存在 SOLVE 楼层变量里，不污染聊天原文与提示词上下文；内核离线时会自动回退到修改原文。</p>
                  <p style={{ margin: 0 }}><strong>修改原文</strong>：直接把包裹符号块插回消息正文，方便与其他生图插件通用。</p>
                </div>
              </InfoPopover>
            }
            control={
              <Segmented size="sm" label="插图方式" value={il.writeMode}
                options={[{ value: 'solve', label: '外挂变量' }, { value: 'rewrite', label: '修改原文' }]}
                onValueChange={(v) => api.configure({ illustration: { writeMode: v as 'solve' | 'rewrite' } })} />
            }
          />
          <SettingRow
            label="维护角色视觉档案与衣柜"
            description="自动更新角色档案" help="开启后向副模型开放 SOLVE 原生算子（$set / $push / $pull / $unset），自动维护角色外貌与衣服串"
            control={
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap' }}>
                <Button size="sm" variant="ghost" onClick={() => onJump('image', 'wardrobe')}>前往衣柜 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button>
                <Switch size="sm" checked={il.maintainWardrobe} onCheckedChange={(v) => api.configure({ illustration: { maintainWardrobe: v } })} />
              </div>
            }
          />
          {il.maintainWardrobe ? (
            <SettingRow
              label="强制注入叙事档案"
              help="预设开启「👥 角色存档」时已自动在对话历史后注入 <kami_characters>（仅叙事域，零生图标签）；此处可在关闭角色存档时强制注入"
              control={<Switch size="sm" checked={il.injectNarrativeToMain} onCheckedChange={(v) => api.configure({ illustration: { injectNarrativeToMain: v } })} />}
            />
          ) : null}
        </div>
      </CollapseCard>

      {/* 专属 6 段式模块化插图提示词 */}
      <CollapseCard title="插图提示词（NAI V5）" persistKey="postproc:illustration:prompts" meta={adapterMeta} defaultOpen>
        <div style={{ display: 'grid', gap: 10 }}>
          {/* 顶部工具栏：模板 + 预览 Prompt */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <span style={{ flex: '1 1 140px', minWidth: 0 }}>
              <Select size="sm" aria-label="提示词模板" options={llmSnap.templates.map((t) => ({ value: t, label: t }))}
                value={llmSnap.template} onValueChange={(v) => illLlm.switchTemplate(v)} />
            </span>
            <Button size="sm" variant="primary" onClick={openPreview}>
              {Eye ? <Eye width={13} height={13} aria-hidden="true" /> : null} 预览 Prompt
            </Button>
          </div>
          <Row>
            <span style={{ flex: '1 1 140px', minWidth: 0 }}>
              <TextField size="sm" placeholder="输入模板名" aria-label="模板名称" value={tplName} onChange={(e) => setTplName(e.target.value)} />
            </span>
            <Button size="sm" onClick={() => { illLlm.saveTemplate(tplName); if (tplName.trim()) { setTplName(''); } }}>存为模板</Button>
            <Button size="sm" variant="ghost" onClick={() => illLlm.deleteTemplate()}>删除模板</Button>
            {api.resetPromptConfig ? (
              <Button size="sm" variant="ghost" onClick={() => { api.resetPromptConfig?.(); notify('已恢复插图提示词默认配置'); }}>恢复默认</Button>
            ) : null}
          </Row>

          {/* 模块 ①：模型适配 */}
          <CollapseCard title="① 模型适配（头尾成对）" persistKey="postproc:illustration:m-adapter" meta={adapterMeta} defaultOpen={false}>
            <div style={{ display: 'grid', gap: 8 }}>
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
            </div>
          </CollapseCard>

          {/* 模块 ②：任务与导演说明 */}
          <CollapseCard title="② 任务与导演说明" persistKey="postproc:illustration:m-task" meta="自适应 · 纯 NAI V5" defaultOpen={false}>
            <div style={{ display: 'grid', gap: 8 }}>
              <Row>
                <Badge tone="accent">自适应导演</Badge>
                <Badge tone="info">纯 NAI V5 混写</Badge>
                <Badge tone={il.allowModelSize ? 'success' : 'neutral'}>自选画幅：{il.allowModelSize ? '已注入' : '未注入'}</Badge>
                <Badge tone={il.maintainWardrobe ? 'success' : 'neutral'}>SOLVE 算子：{il.maintainWardrobe ? '已注入' : '未注入'}</Badge>
              </Row>
              <Note>画幅规则随上方开关动态注入/剥离；SOLVE 角色与衣柜管理提示词请在下方「③ 角色库与衣服串管理」中查看与编排。此处编辑核心导演与分镜规则：</Note>
              <CommitArea rows={8} label="插图任务与导演说明" value={llmSnap.prompts.task}
                onCommit={(v) => illLlm.prompt('task', 0, 'content', v)} />
              <Row>
                <Button size="sm" variant="ghost" onClick={() => illLlm.resetTask()}>重置任务正文</Button>
              </Row>

              <CollapseCard title="附加自定义前置 / 后置条目" persistKey="postproc:illustration:m-extra" meta={(llmSnap.prompts.head.length + llmSnap.prompts.tail.length) + ' 条'} defaultOpen={false}>
                <div style={{ display: 'grid', gap: 8 }}>
                  {(['head', 'tail'] as const).map((listKey) => (
                    <div key={listKey} style={{ display: 'grid', gap: 6 }}>
                      <Row>
                        <strong style={{ fontSize: 'var(--k-fs-xs)' }}>{listKey === 'head' ? '附加前置' : '附加后置'}</strong>
                        <Badge>{llmSnap.prompts[listKey].length} 条</Badge>
                        <Button size="sm" variant="ghost" onClick={() => illLlm.addPrompt(listKey)}>添加</Button>
                      </Row>
                      {llmSnap.prompts[listKey].map((entry, idx) => (
                        <div key={idx} style={{ display: 'grid', gap: 4 }}>
                          <Row>
                            <span style={{ width: 108 }}>
                              <Select size="sm" aria-label="条目角色" options={roleOpts} value={entry.role}
                                onValueChange={(v) => illLlm.prompt(listKey, idx, 'role', v)} />
                            </span>
                            <Button size="sm" variant="ghost" onClick={() => illLlm.removePrompt(listKey, idx)}>删除</Button>
                          </Row>
                          <CommitArea rows={2} label="条目内容" value={entry.content} onCommit={(v) => illLlm.prompt(listKey, idx, 'content', v)} />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </CollapseCard>
            </div>
          </CollapseCard>

          {/* 模块 ③：角色库与衣服串管理（SOLVE 算子） */}
          <CollapseCard
            title="③ 角色库与衣服串管理（SOLVE 算子）"
            persistKey="postproc:illustration:m-wardrobe"
            meta={il.maintainWardrobe ? ((pc.wardrobePrompt && pc.wardrobePrompt.trim()) ? '已自定义' : '默认 · 已注入') : '未开启'}
            defaultOpen={false}>
            <div style={{ display: 'grid', gap: 8 }}>
              <Row>
                <Badge tone={il.maintainWardrobe ? 'success' : 'neutral'}>
                  {il.maintainWardrobe ? '已随开关注入' : '上方「维护角色视觉档案与衣柜」已关闭，暂不注入'}
                </Badge>
                <Button size="sm" variant="ghost" onClick={() => onJump('image', 'wardrobe')}>前往衣柜 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button>
              </Row>
              <Note>
                控制副模型如何通过 SOLVE 算子建档、换装、用自然语言段（<code>prose</code>）表达复杂结构与复合装饰，以及在衣服串中补全裸露状态与暴露部位标签。留空或恢复默认将随新版预设自动更新。
              </Note>
              <CommitArea
                rows={9}
                label="角色库与衣服串管理提示词"
                value={(pc.wardrobePrompt && pc.wardrobePrompt.trim()) ? pc.wardrobePrompt : (il.defaultWardrobePrompt || '')}
                onCommit={(v) => {
                  const trimmed = v.trim();
                  const defTxt = (il.defaultWardrobePrompt || '').trim();
                  patchPc({ wardrobePrompt: (!trimmed || trimmed === defTxt) ? '' : v });
                }}
              />
              <Row>
                <Button size="sm" variant="ghost" onClick={() => {
                  patchPc({ wardrobePrompt: '' });
                  notify('已恢复角色库与衣服串默认管理提示词');
                }}>重置管理提示词</Button>
              </Row>
            </div>
          </CollapseCard>

          {/* 模块 ④：聊天参考 */}
          <CollapseCard title="④ 上下文参考" persistKey="postproc:illustration:m-history" meta={pc.historyEnabled ? ('历史 ' + pc.historyCount + ' 楼') : '历史关闭'} defaultOpen={false}>
            <div style={{ display: 'grid', gap: 8 }}>
              <SettingRow label="注入聊天历史参考" description="仅作参考，不为历史楼层出图" help="仅帮助副模型理解指代、场景连续性与换装脉络，严禁为历史楼层出图"
                control={<Switch size="sm" checked={pc.historyEnabled} onCheckedChange={(v) => patchPc({ historyEnabled: v })} />} />
              {pc.historyEnabled ? (
                <>
                  <SettingRow label="参考楼层数" description="默认 6 楼（0~20）"
                    control={<MiniNum width={68} value={pc.historyCount} label="参考楼层数" min={0} max={20} onCommit={(n) => patchPc({ historyCount: n })} />} />
                  <SettingRow label="包含 AI 正文" control={<Switch size="sm" checked={pc.historyIncludeAi} onCheckedChange={(v) => patchPc({ historyIncludeAi: v })} />} />
                  <SettingRow label="包含用户回复" help="换装、转场、动作指令常出现在用户楼层"
                    control={<Switch size="sm" checked={pc.historyIncludeUser} onCheckedChange={(v) => patchPc({ historyIncludeUser: v })} />} />
                  <SettingRow label="历史裁剪模式" description={pc.historyTrimMode === 'smart' ? '最近 2 楼全正文，更早优先摘要或截断' : '全部参考楼层保留清洗后完整正文'}
                    control={
                      <Segmented size="sm" label="历史裁剪模式" value={pc.historyTrimMode}
                        options={[{ value: 'smart', label: '智能精简' }, { value: 'full', label: '完整正文' }]}
                        onValueChange={(v) => patchPc({ historyTrimMode: v as 'smart' | 'full' })} />
                    } />
                  <SettingRow label="字数上限（单楼 / 总计）"
                    control={
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <MiniNum width={72} value={pc.historyPerFloorChars} label="单楼字数上限" min={150} max={8000} onCommit={(n) => patchPc({ historyPerFloorChars: n })} />
                        <span style={{ color: 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)' }}>/</span>
                        <MiniNum width={76} value={pc.historyTotalChars} label="总字数上限" min={300} max={24000} onCommit={(n) => patchPc({ historyTotalChars: n })} />
                      </div>
                    } />
                </>
              ) : null}
              <Note>以下资料会发送给插图副模型，独立于聊天历史。可在提示词预览中检查实际内容。</Note>
              <SettingRow label="用户角色卡" description="当前用户的人设与外貌"
                control={<Switch size="sm" checked={pc.includePersonaRef} onCheckedChange={(v) => patchPc({ includePersonaRef: v })} />} />
              <SettingRow label="AI 角色卡" description="角色描述、性格和场景设定"
                control={<Switch size="sm" checked={pc.includeCardRef} onCheckedChange={(v) => patchPc({ includeCardRef: v })} />} />
              <SettingRow label="世界书" description="默认只参考该楼生成时触发的条目"
                control={<Switch size="sm" checked={pc.includeWorldRef} onCheckedChange={(v) => patchPc({ includeWorldRef: v })} />} />
              {pc.includeWorldRef ? <>
                <Select size="sm" aria-label="选择世界书来源" value={pc.worldBook ? 'book:' + pc.worldBook : 'active'}
                  options={[{ value: 'active', label: '本楼触发的条目' },
                    ...(pc.worldBook && !il.availableWorldBooks?.includes(pc.worldBook) ? [{ value: 'book:' + pc.worldBook, label: '不可用 · ' + pc.worldBook }] : []),
                    ...(il.availableWorldBooks || []).map(name => ({ value: 'book:' + name, label: '指定 · ' + name }))]}
                  onValueChange={v => patchPc({ worldBook: v === 'active' ? '' : v.slice(5) })} />
                <Note>{pc.worldBook ? '指定书仅绑定当前聊天。将按顺序读取启用条目，包含未触发的设定和秘密。' : '仅记录开启后在当前聊天生成的条目。重载或切换聊天后，旧楼可改用指定世界书。'}</Note>
              </> : null}
              {pc.includeWorldRef || pc.includePersonaRef || pc.includeCardRef ?
                <SettingRow label="每份资料字数上限" description="分别裁剪，不占聊天历史配额"
                  control={<MiniNum width={80} value={pc.referenceChars} label="每份资料字数上限" min={500} max={24000} onCommit={n => patchPc({ referenceChars: n })} />} /> : null}
              <SettingRow label="附带上一楼分镜简表" help="帮助副模型主动错开相邻楼层的景别与构图"
                control={<Switch size="sm" checked={pc.includePrevFloor} onCheckedChange={(v) => patchPc({ includePrevFloor: v })} />} />
            </div>
          </CollapseCard>

          {/* 模块 ⑤：角色库与共享衣柜注入 */}
          <CollapseCard title="⑤ 角色库与共享衣柜注入" persistKey="postproc:illustration:m-library" meta={((pc.includeGlobalChars ? 1 : 0) + (pc.includeGlobalOutfits ? 1 : 0)) + '/2 全局索引'} defaultOpen={false}>
            <div style={{ display: 'grid', gap: 8 }}>
              <Note>当前聊天角色与当前聊天衣柜始终自动注入。下方控制只读全局模板索引是否注入及参与的文件夹：</Note>
              <SettingRow label="注入全局角色索引" help="如内置「无脸男」，让副模型直接填 ref 复用"
                control={<Switch size="sm" checked={pc.includeGlobalChars} onCheckedChange={(v) => patchPc({ includeGlobalChars: v })} />} />
              {pc.includeGlobalChars ? (
                <FolderToggleChips folders={il.availableGlobalCharFolders || []} selected={pc.globalCharFolders}
                  onChange={(next) => patchPc({ globalCharFolders: next })} />
              ) : null}
              <SettingRow label="注入全局衣柜索引" help="如内置「全裸」「水手服」，供直接填 activeOutfitId 复用"
                control={<Switch size="sm" checked={pc.includeGlobalOutfits} onCheckedChange={(v) => patchPc({ includeGlobalOutfits: v })} />} />
              {pc.includeGlobalOutfits ? (
                <FolderToggleChips folders={il.availableGlobalOutfitFolders || []} selected={pc.globalOutfitFolders}
                  onChange={(next) => patchPc({ globalOutfitFolders: next })} />
              ) : null}
            </div>
          </CollapseCard>
        </div>
      </CollapseCard>
    </Stack>
  );

  return (
    <Stack>
      <Tabs label="二次处理用途" mode="scroll" value={purpose} onValueChange={setPurpose} items={[
        { value: 'illustration', label: '插图', content: illustrationTab }
      ]} />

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
          title={'Prompt 预览（约 ' + preview.stats.approxTokens + ' tokens · ' + preview.stats.totalChars + ' 字）'} size="lg"
          footer={<>
            <span style={{ marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
              适配器：{ADAPTER_LABELS[preview.adapterId] || preview.adapterId}
              {' · '}历史 {preview.stats.historyCount} 楼 · 聊天角色 {preview.stats.charCount} · 全局角色 {preview.stats.globalCharCount} · 衣柜 {preview.stats.outfitCount}
              {(preview.stats.fandomHintCount || 0) > 0 ? (' · 同人候选 ' + preview.stats.fandomHintCount) : ''}
            </span>
            <Button size="sm" variant="primary" onClick={() => setPreview(null)}>关闭</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8, maxHeight: '62dvh', overflowY: 'auto', paddingRight: 2 }}>
            {preview.stats.references?.length ? <Note>{preview.stats.references.map(r =>
              r.title + ' · ' + (r.chars ? r.chars + ' 字' + (r.truncated ? '（已裁剪）' : '') : '无可用内容')).join('　')}</Note> : null}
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
