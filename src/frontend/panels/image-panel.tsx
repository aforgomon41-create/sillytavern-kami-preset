import type { PreviewApi } from './world-types';
/**
 * 工具箱「生图」页签：四个子页（概览 / 画师 / 衣柜 / 画廊）。
 * - 概览顶部为「接口与并发」（支持自动拉取站点模型，配置与密钥存本机，导入新预设不丢失）
 * - 所有分区可折叠且跨刷新/重导记住展开状态；选项均配有简洁说明或注释弹窗
 * - 画师串导入改用原生 label+input 监听（规避跨 document 合成事件失效）并支持直接粘贴 JSON
 * - 画廊支持多选大热区、卡片直达收藏/相册按钮，以及保留点击大图预览
 */
import { switchIllustration } from './illustration-switch';
import * as React from 'react';
import {
  Badge, Button, CollapseCard, Dialog, Empty, Field, IconButton, InfoPopover, Segmented, Select, SettingRow,
  Slider, Spinner, Switch, Tabs, TextArea, TextField, ICONS, useHostWindow
} from '../ds';
import { FandomCharPickerDialog, TagCapsuleInput, TagChipList } from './tag-picker';
import { ProsePreviewList, ProseSegmentEditor, normProseList } from './prose-editor';
import type {
  ArtistPreset, CharTemplate, GalleryItem, ImageDbStats, ImageGenBridge, ImageMetaItem, NaiConnection, NaiSampling, NaiVibeItem,
  OutfitParts, OutfitRecord, PreviewSlotState, SolveCharEntry, VisualCharData, VisualProseSegment, VisualTraits
} from './toolbox-types';

const Row = ({ children, nowrap }: { children: React.ReactNode; nowrap?: boolean }): React.JSX.Element => (
  <div style={{ display: 'flex', flexWrap: nowrap ? 'nowrap' : 'wrap', gap: 6, alignItems: 'center', minWidth: 0 }}>{children}</div>
);
const Stack = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-group)' }}>{children}</div>
);
const Grid2 = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>{children}</div>
);
const Note = ({ children, tone }: { children: React.ReactNode; tone?: 'danger' | 'warning' }): React.JSX.Element => (
  <p style={{ color: tone ? 'var(--k-' + tone + ')' : 'var(--k-on-muted)', fontSize: 'var(--k-fs-xs)', margin: 0, lineHeight: 1.5 }}>{children}</p>
);
const info = (label: string, text: string): React.JSX.Element => (
  <InfoPopover label={'关于「' + label + '」'}><p style={{ margin: 0 }}>{text}</p></InfoPopover>
);

function fmtBytes(n: number): string {
  if (!n || n <= 0) { return '0 KB'; }
  if (n < 1024 * 1024) { return (n / 1024).toFixed(0) + ' KB'; }
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}
function dlJson(win: Window & typeof globalThis, name: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = win.URL.createObjectURL(blob);
  const a = win.document.createElement('a');
  a.href = url; a.download = name; win.document.body.appendChild(a); a.click(); a.remove();
  win.setTimeout(() => win.URL.revokeObjectURL(url), 2000);
}
async function copyJson(win: Window & typeof globalThis, data: unknown): Promise<boolean> {
  const text = JSON.stringify(data, null, 2);
  try {
    if (win.navigator?.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
      await win.navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 退回 execCommand */ }
  try {
    const doc = win.document;
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    doc.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = typeof doc.execCommand === 'function' ? doc.execCommand('copy') : false;
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') { return file.text(); }
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(fr.error || new Error('读取文件失败'));
    fr.readAsText(file, 'utf-8');
  });
}

/**
 * 原生文件选择按钮：直接用 <label> 包裹透明 <input type="file"> 并挂原生 DOM change 事件，
 * 避免跨 iframe document 下 React 合成 onChange 丢失或 focus 超时竞态。
 */
function FilePickButton({ accept, disabled, variant = 'default', onFile, children }: {
  accept?: string; disabled?: boolean; variant?: 'default' | 'primary' | 'ghost';
  onFile: (file: File) => void | Promise<void>; children: React.ReactNode;
}): React.JSX.Element {
  const inpRef = React.useRef<HTMLInputElement>(null);
  const cbRef = React.useRef(onFile);
  cbRef.current = onFile;
  React.useEffect(() => {
    const el = inpRef.current;
    if (!el) { return undefined; }
    const handler = (): void => {
      const f = el.files && el.files.length ? el.files[0]! : null;
      if (!f) { return; }
      Promise.resolve(cbRef.current(f)).finally(() => {
        try { el.value = ''; } catch (e) { /* 忽略 */ }
      });
    };
    el.addEventListener('change', handler);
    return () => el.removeEventListener('change', handler);
  }, []);
  const bg = variant === 'primary' ? 'var(--k-accent)' : variant === 'ghost' ? 'transparent' : 'var(--k-control)';
  const fg = variant === 'primary' ? 'var(--k-on-accent)' : variant === 'ghost' ? 'var(--k-on)' : 'var(--k-on-control)';
  const bd = variant === 'primary' || variant === 'ghost' ? 'transparent' : 'var(--k-border-control)';
  return (
    <label data-k-filepick="" style={{
      position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
      minHeight: 'calc(var(--k-control-h) - 6px)', padding: '0 var(--k-space-3)', borderRadius: 'var(--k-r-md)',
      background: bg, color: fg, border: 'var(--k-border-w) solid ' + bd, boxSizing: 'border-box',
      fontSize: 'var(--k-fs-sm)', fontWeight: 'var(--k-fw-strong)', whiteSpace: 'nowrap',
      overflow: 'hidden', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1
    }}>
      {children}
      <input ref={inpRef} type="file" disabled={disabled} {...(accept ? { accept } : {})}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: disabled ? 'not-allowed' : 'pointer', margin: 0 }} />
    </label>
  );
}

function NumField({ value, label, min, max, step, placeholder, allowEmpty, onCommit }: {
  value: number | undefined; label: string; min?: number; max?: number; step?: number; placeholder?: string; allowEmpty?: boolean;
  onCommit: (v: number | undefined) => void;
}): React.JSX.Element {
  const strVal = value === undefined || value === null || Number.isNaN(value) ? '' : String(value);
  const [draft, setDraft] = React.useState(strVal);
  React.useEffect(() => { setDraft(strVal); }, [strVal]);
  const commit = (): void => {
    const t = draft.trim();
    if (!t) { if (allowEmpty) { onCommit(undefined); } else { setDraft(strVal); } return; }
    const n = Number(t);
    if (!Number.isFinite(n)) { setDraft(strVal); return; }
    onCommit(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n)));
  };
  return (
    <TextField size="sm" type="number" aria-label={label} value={draft}
      {...(placeholder ? { placeholder } : {})}
      {...(min !== undefined ? { min } : {})} {...(max !== undefined ? { max } : {})} {...(step !== undefined ? { step } : {})}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); } }} />
  );
}
function AreaField({ value, label, rows = 3, placeholder, onCommit }: {
  value: string; label: string; rows?: number; placeholder?: string; onCommit: (v: string) => void;
}): React.JSX.Element {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => { setDraft(value); }, [value]);
  return (
    <TextArea rows={rows} aria-label={label} value={draft} {...(placeholder ? { placeholder } : {})}
      onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== value) { onCommit(draft); } }} />
  );
}
function TextCommit({ value, label, placeholder, type, onCommit }: {
  value: string; label: string; placeholder?: string; type?: string; onCommit: (v: string) => void;
}): React.JSX.Element {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => { setDraft(value); }, [value]);
  const commit = (): void => { if (draft !== value) { onCommit(draft); } };
  return (
    <TextField size="sm" aria-label={label} value={draft} {...(type ? { type } : {})} {...(placeholder ? { placeholder } : {})}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); } }} />
  );
}

/* ───────── 子页 1：概览（顶部接口与并发 + 渲染与触发 + 图片尺寸） ───────── */
function OverviewTab({ api, notify, onJumpPostProc, onSub }: {
  api: ImageGenBridge; notify: (m: string) => void; onJumpPostProc: () => void; onSub: (s: string) => void;
}): React.JSX.Element {
  const s = api.get();
  const External = ICONS['external-link'];
  const Eye = ICONS['eye']; const EyeOff = ICONS['eye-off'];
  const Refresh = ICONS['refresh'];
  const [showKey, setShowKey] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [testMsg, setTestMsg] = React.useState('');
  const [modelMsg, setModelMsg] = React.useState('');
  const [conflictOpen, setConflictOpen] = React.useState(false);
  const [customSizeMode, setCustomSizeMode] = React.useState(false);

  const cur: NaiConnection | undefined = s.connections.find((c) => c.id === s.activeConnectionId) || s.connections[0];
  const patchConn = (p: Partial<NaiConnection>): void => { if (cur) { api.upsertConnection({ ...cur, ...p }); } };
  const matchedPreset = api.sizePresets.find((p) => p.width === s.presetWidth && p.height === s.presetHeight);
  const sizeVal = customSizeMode || !matchedPreset ? 'custom' : matchedPreset.id;
  const hasKey = !!(cur && cur.apiKey && cur.apiKey.trim());
  const fetchingModels = !!(cur && s.fetchingModelsConn === cur.id);
  const modelOptions = (cur && s.fetchedModels && s.fetchedModels[cur.id] && s.fetchedModels[cur.id]!.length)
    ? s.fetchedModels[cur.id]!
    : api.models.map((m) => ({ id: m.id, label: m.label }));

  const handleTogglePostProc = (next: boolean): void => {
    if (next && api.isPresetText2ImgOn()) { setConflictOpen(true); return; }
    const result = api.setLinkedPostProc(next);
    if (result && !result.ok) { notify(result.msg || '设置失败'); }
  };
  const confirmDisableText2Img = (): void => {
    setConflictOpen(false);
    notify(switchIllustration('预设「文生图」', '二次处理插图',
      () => api.disablePresetText2Img(), () => api.setLinkedPostProc(true)));
  };

  return (
    <Stack>
      {/* 紧凑状态条 */}
      <Row>
        <Badge tone="accent">{s.summary.connName} · {s.summary.family.toUpperCase()}</Badge>
        <span style={{ cursor: 'pointer' }} onClick={() => onSub('artist')}><Badge>画师：{s.summary.artistName}</Badge></span>
        <Badge tone={s.queue.active > 0 ? 'accent' : 'neutral'}>
          {s.queue.active > 0 ? ('生成中 ' + s.queue.active + (s.queue.pending ? (' · 排队 ' + s.queue.pending) : '')) : '队列空闲'}
        </Badge>
      </Row>

      {/* 1. 接口与并发（置顶） */}
      <CollapseCard title="接口与并发" persistKey="img:overview:api" meta={hasKey ? s.summary.connName : '未填写密钥'} defaultOpen={!hasKey}>
        <div style={{ display: 'grid', gap: 10 }}>
          <Row nowrap>
            <span style={{ flex: 1, minWidth: 0 }}>
              <Select size="sm" aria-label="选择连接配置" options={s.connections.map((c) => ({ value: c.id, label: c.name }))}
                value={cur?.id || ''} onValueChange={(v) => api.configure({ activeConnectionId: v })} />
            </span>
            <Button size="sm" onClick={() => {
              const created = api.upsertConnection({ name: '中转 ' + (s.connections.length + 1), baseUrl: '', apiKey: '', model: 'nai-diffusion-4-5-full', useStProxy: false });
              api.configure({ activeConnectionId: created.id });
            }}>新增中转</Button>
            <Button size="sm" variant="danger" onClick={() => { if (cur) { api.deleteConnection(cur.id); } }}>删除</Button>
          </Row>
          {cur ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <Grid2>
                <Field label="配置名称"><TextCommit value={cur.name} label="配置名称" onCommit={(v) => patchConn({ name: v || '未命名连接' })} /></Field>
                <Field label="接口地址"><TextCommit type="url" value={cur.baseUrl} label="接口地址" placeholder="https://image.novelai.net" onCommit={(v) => patchConn({ baseUrl: v })} /></Field>
              </Grid2>
              <Field label="API Key / Access Token" hint="连接配置与密钥均保存在本机浏览器，导入新预设不会丢失，也不会随预设导出。">
                <Row nowrap>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <TextCommit type={showKey ? 'text' : 'password'} value={cur.apiKey} label="API Key" placeholder="pst-..." onCommit={(v) => patchConn({ apiKey: v })} />
                  </span>
                  <IconButton size="sm" label={showKey ? '隐藏密钥' : '显示密钥'} onClick={() => setShowKey(!showKey)}>
                    {showKey && EyeOff ? <EyeOff width={14} height={14} /> : Eye ? <Eye width={14} height={14} /> : null}
                  </IconButton>
                </Row>
              </Field>
              <Field label="选择模型" hint="可自动拉取中转站支持的模型列表，或在下方手动填写自定义模型 ID。">
                <Row nowrap>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label="选择模型"
                      options={cur.model && !modelOptions.some((m) => m.id === cur.model)
                        ? [...modelOptions.map((m) => ({ value: m.id, label: m.label })), { value: cur.model, label: cur.model + '（当前自定义）' }]
                        : modelOptions.map((m) => ({ value: m.id, label: m.label }))}
                      value={cur.model || ''}
                      placeholder="选择或自定义模型…"
                      onValueChange={(v) => patchConn({ model: v })} />
                  </span>
                  <Button size="sm" busy={fetchingModels} disabled={fetchingModels || !api.fetchConnectionModels} onClick={() => {
                    if (!api.fetchConnectionModels) { return; }
                    void api.fetchConnectionModels(cur.id).then((r) => { setModelMsg(r.message); notify(r.message); });
                  }}>{Refresh && !fetchingModels ? <Refresh width={13} height={13} aria-hidden="true" /> : null} 拉取模型</Button>
                </Row>
              </Field>
              {modelMsg ? <Note>{modelMsg}</Note> : null}
              <Field label="自定义模型 ID"><TextCommit value={cur.model} label="自定义模型 ID" placeholder="如 nai-diffusion-4-5-full" onCommit={(v) => patchConn({ model: v })} /></Field>
              <Row>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <SettingRow label="经酒馆 /proxy/ 透传" info={info('酒馆代理', '仅在浏览器直连被 CORS 或网络拦截时开启；需酒馆启动参数包含 --corsProxy。')}
                    control={<Switch size="sm" checked={cur.useStProxy} onCheckedChange={(v) => patchConn({ useStProxy: v })} />} />
                </div>
                <Button size="sm" busy={testing} onClick={() => {
                  setTesting(true);
                  void api.testConnection(cur.id).then((r) => { setTestMsg(r.message); notify(r.message); }).finally(() => setTesting(false));
                }}>测试连接</Button>
              </Row>
              {testMsg ? <Note>{testMsg}</Note> : null}
            </div>
          ) : null}
          <div style={{ borderTop: 'var(--k-border-w) solid var(--k-divider)', paddingTop: 8, display: 'grid', gap: 6 }}>
            <SettingRow label="允许并发请求" description="官方接口建议关闭" help="官方接口建议关闭（串行防 429）；支持并发的中转可开启"
              control={<Switch size="sm" checked={s.concurrencyEnabled} onCheckedChange={(v) => api.configure({ concurrencyEnabled: v })} />} />
            {s.concurrencyEnabled ? (
              <SettingRow label={'并发上限：' + s.maxConcurrency} control={<span style={{ width: 140 }}><Slider aria-label="并发上限" min={1} max={6} step={1} value={s.maxConcurrency} onValueChange={(v) => api.configure({ maxConcurrency: v })} /></span>} />
            ) : null}
            <SettingRow label="请求最小间隔（毫秒）" help="两次生图请求之间的最短等待时间"
              control={<span style={{ width: 96 }}><NumField value={s.minIntervalMs} label="请求最小间隔" min={0} max={10000} step={100} onCommit={(v) => { if (v !== undefined) { api.configure({ minIntervalMs: v }); } }} /></span>} />
            <SettingRow label="WebP 压缩存储" help="存入浏览器的图片自动转为 90% 质量 WebP 以节省空间"
              control={<Switch size="sm" checked={s.webpStorage} onCheckedChange={(v) => api.configure({ webpStorage: v })} />} />
            <Field label="SOLVE 微内核源地址" hint="一般留空使用内置源即可；若自建镜像可在此覆盖。">
              <TextCommit type="url" value={s.solveCustomSource} label="SOLVE 微内核源地址" placeholder="留空使用默认源" onCommit={(v) => api.configure({ solveCustomSource: v })} />
            </Field>
          </div>
        </div>
      </CollapseCard>

      {/* 2. 渲染与触发 */}
      <CollapseCard title="渲染与触发" persistKey="img:overview:trigger" meta={s.enabled ? '已开启' : '已关闭'} defaultOpen>
        <div style={{ display: 'grid', gap: 6 }}>
          <SettingRow label="渲染生图组件" help="在聊天消息中渲染插图按钮与卡片，关闭后收起组件、不改动原文"
            control={<Switch size="sm" checked={s.enabled} onCheckedChange={(v) => api.configure({ enabled: v })} />} />
          <SettingRow label="识别包裹符号" description="发送和复制时自动移除" help="默认 image###...###，发送主模型与复制正文时自动剥离"
            control={<Switch size="sm" checked={s.wrapperEnabled} onCheckedChange={(v) => api.configure({ wrapperEnabled: v })} />} />
          {s.wrapperEnabled ? (
            <Grid2>
              <Field label="起始符号"><TextCommit value={s.openDelim} label="起始符号" onCommit={(v) => { if (v.trim()) { api.configure({ openDelim: v }); } }} /></Field>
              <Field label="结束符号"><TextCommit value={s.closeDelim} label="结束符号" onCommit={(v) => { if (v.trim()) { api.configure({ closeDelim: v }); } }} /></Field>
            </Grid2>
          ) : null}
          <SettingRow label="二次处理插图"
            info={info('二次处理插图', '与「二次处理 → 插图」实时同步为同一个开关。开启时若预设「文生图」仍开着，会提醒你自动关闭以避免重复插图（已有标签块仍正常渲染）。')}
            control={
              <Row nowrap>
                <IconButton size="sm" variant="ghost" label="前往二次处理" onClick={onJumpPostProc}>
                  {External ? <External width={14} height={14} /> : '→'}
                </IconButton>
                <Switch size="sm" checked={s.linkedPostProc} onCheckedChange={handleTogglePostProc} />
              </Row>
            } />
          <SettingRow label="最新楼层自动生图" description="自动加入生图队列" help="仅最新回复首次出现插图位且无历史图时自动排队"
            control={<Switch size="sm" checked={s.autoGenerateLatest} onCheckedChange={(v) => api.configure({ autoGenerateLatest: v })} />} />
          <SettingRow label="自动套用角色衣柜" help="生成时按角色名自动补全外貌与当前服装标签"
            control={<Switch size="sm" checked={s.useWardrobe} onCheckedChange={(v) => api.configure({ useWardrobe: v })} />} />
        </div>
      </CollapseCard>

      {/* 3. 图片尺寸 */}
      <CollapseCard title="图片尺寸" persistKey="img:overview:size" meta={s.presetWidth + '×' + s.presetHeight} defaultOpen>
        <div style={{ display: 'grid', gap: 8 }}>
          <Field label="预设尺寸">
            <Select aria-label="预设尺寸"
              options={[...api.sizePresets.map((p) => ({ value: p.id, label: p.label })), { value: 'custom', label: '自定义' }]}
              value={sizeVal}
              onValueChange={(v) => {
                if (v === 'custom') { setCustomSizeMode(true); return; }
                setCustomSizeMode(false);
                const hit = api.sizePresets.find((p) => p.id === v);
                if (hit) { api.configure({ presetWidth: hit.width, presetHeight: hit.height }); }
              }} />
          </Field>
          <Grid2>
            <Field label="宽（64 倍数）"><NumField value={s.presetWidth} label="宽" min={64} max={4096} step={64} onCommit={(v) => { if (v) { api.configure({ presetWidth: v }); } }} /></Field>
            <Field label="高（64 倍数）"><NumField value={s.presetHeight} label="高" min={64} max={4096} step={64} onCommit={(v) => { if (v) { api.configure({ presetHeight: v }); } }} /></Field>
          </Grid2>
          <SettingRow label="允许模型自选尺寸" help="识别标签中的 size:宽x高 或 portrait / landscape / square"
            control={<Switch size="sm" checked={s.allowModelSize} onCheckedChange={(v) => api.configure({ allowModelSize: v })} />} />
          <SettingRow label="锁定 1MP 免费上限" description="超出上限可能消耗 Anlas" help="自动 64 像素对齐并限制总像素 ≤ 1,048,576，防止误扣 Anlas"
            control={<Switch size="sm" checked={s.lockOpus1Mp} onCheckedChange={(v) => api.configure({ lockOpus1Mp: v })} />} />
        </div>
      </CollapseCard>

      {conflictOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setConflictOpen(false); } }} title="与「文生图」互斥" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setConflictOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={confirmDisableText2Img}>关闭文生图并开启</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)', lineHeight: 1.6 }}>
            预设中的「🎨 文生图」当前已开启。开启「二次处理插图」将自动关闭它；正文里已有的标签块仍会正常渲染。
          </p>
        </Dialog>
      ) : null}
    </Stack>
  );
}

const EMPTY_PREVIEW_STATE: PreviewSlotState = { status: 'idle', queuePos: 0, error: '', history: [], activeImageId: '', activeUrl: '' };

export function usePreviewSlot(api: PreviewApi | null, slotKey: string): PreviewSlotState {
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!slotKey || !api?.subscribePreview) { return undefined; }
    return api.subscribePreview(slotKey, () => setTick((n) => n + 1));
  }, [api, slotKey]);
  return React.useMemo(() => {
    if (!slotKey || !api?.getPreviewState) { return EMPTY_PREVIEW_STATE; }
    return api.getPreviewState(slotKey);
  }, [api, slotKey, tick]);
}

export function PreviewStrip({ api, slotKey, label, onGenerate, beforeControls, notify, disabled, generateLabel }: {
  api: PreviewApi;
  disabled?: boolean;
  generateLabel?: string;
  slotKey: string;
  label: string;
  onGenerate: () => void | Promise<unknown>;
  beforeControls?: React.ReactNode;
  notify: (m: string) => void;
}): React.JSX.Element {
  const ps = usePreviewSlot(api, slotKey);
  const [lightOpen, setLightOpen] = React.useState(false);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const suppressRef = React.useRef(false);
  const busy = ps.status === 'queued' || ps.status === 'encoding' || ps.status === 'generating';
  const hasImg = !!ps.activeUrl && ps.history.length > 0;
  const activeIdx = ps.activeImageId ? ps.history.indexOf(ps.activeImageId) : -1;
  const Left = ICONS['chevron-left']; const Right = ICONS['chevron-right'];
  const Trash = ICONS['trash']; const Download = ICONS['download']; const Upload = ICONS['upload'];
  const btnText = ps.status === 'queued' ? ('排队#' + ps.queuePos)
    : ps.status === 'generating' ? '生成中…'
    : hasImg ? '重画'
    : generateLabel || '生成预览';
  const step = React.useCallback((dir: 1 | -1): void => {
    if (ps.history.length <= 1 || !api.selectPreviewReroll) { return; }
    const nextIdx = ((activeIdx >= 0 ? activeIdx : 0) + dir + ps.history.length) % ps.history.length;
    const target = ps.history[nextIdx];
    if (target) { void api.selectPreviewReroll(slotKey, target); }
  }, [ps.history, activeIdx, api, slotKey]);

  const stepRef = React.useRef(step);
  stepRef.current = step;
  React.useEffect(() => {
    const el = stageRef.current;
    if (!el || !hasImg || ps.history.length <= 1) { return undefined; }
    let sx = 0, sy = 0, dx = 0, horiz = false, tracking = false;
    const onStart = (e: TouchEvent): void => {
      e.stopPropagation();
      if (e.touches.length !== 1) { tracking = false; return; }
      const t = e.touches[0]!;
      sx = t.clientX; sy = t.clientY; dx = 0; horiz = false; tracking = true;
    };
    const onMove = (e: TouchEvent): void => {
      if (!tracking || e.touches.length !== 1) { return; }
      const t = e.touches[0]!;
      dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (!horiz && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) { horiz = true; }
      if (horiz) { e.stopPropagation(); if (e.cancelable) { e.preventDefault(); } }
    };
    const onEnd = (e: TouchEvent): void => {
      e.stopPropagation();
      if (!tracking) { return; }
      tracking = false;
      if (horiz && Math.abs(dx) >= 36) {
        suppressRef.current = true;
        window.setTimeout(() => { suppressRef.current = false; }, 280);
        stepRef.current(dx < 0 ? 1 : -1);
      }
    };
    const onCancel = (): void => { tracking = false; horiz = false; };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
    };
  }, [hasImg, ps.history.length]);

  return (
    <div style={{ display: 'grid', gap: 8, padding: 8, borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
      {hasImg ? (
        <div ref={stageRef} data-k-swipe="off"
          style={{ position: 'relative', width: '100%', borderRadius: 'var(--k-r-md)', overflow: 'hidden', background: 'var(--k-sunken)', border: 'var(--k-border-w) solid var(--k-divider)', touchAction: 'pan-y' }}>
          <img src={ps.activeUrl} alt={label} draggable={false} title="点击放大预览"
            onClick={() => { if (!suppressRef.current) { setLightOpen(true); } }}
            style={{ display: 'block', width: '100%', height: 'auto', maxHeight: 360, minHeight: 160, objectFit: 'contain', margin: '0 auto', cursor: 'zoom-in', userSelect: 'none', WebkitUserSelect: 'none' }} />
          {ps.history.length > 1 ? (
            <span style={{ position: 'absolute', right: 8, bottom: 8, padding: '2px 8px', borderRadius: 999, background: 'var(--k-surface-3)', color: 'var(--k-on)', fontSize: 'var(--k-fs-xs)', lineHeight: 1.35, fontVariantNumeric: 'tabular-nums', opacity: 0.88, pointerEvents: 'none' }}>
              {(activeIdx + 1) + '/' + ps.history.length}
            </span>
          ) : null}
        </div>
      ) : null}
      <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
        {beforeControls}
        <div data-k-compact-row="" style={{ display: 'flex', flexWrap: generateLabel ? 'wrap' : 'nowrap', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <Button size="sm" disabled={!!disabled && !busy} variant={hasImg ? 'default' : 'primary'} onClick={() => {
            if (busy) { api.cancelPreview?.(slotKey); }
            else { void Promise.resolve(onGenerate()).catch((err) => notify(err instanceof Error ? err.message : String(err))); }
          }}>
            {busy ? <Spinner size="sm" label={btnText} /> : null}
            <span>{busy ? ('取消(' + btnText + ')') : btnText}</span>
          </Button>
          <FilePickButton accept="image/*" onFile={async (f) => {
            if (!api.uploadPreviewImage) { notify('当前版本暂不支持上传封面'); return; }
            try { await api.uploadPreviewImage(slotKey, f); notify('已上传预览图'); }
            catch (err) { notify('上传失败：' + (err instanceof Error ? err.message : String(err))); }
          }}>{Upload ? <Upload width={12} height={12} aria-hidden="true" /> : null} 上传</FilePickButton>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 'auto', flexShrink: 0 }}>
            {hasImg && ps.history.length > 1 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', fontVariantNumeric: 'tabular-nums' }}>
                <IconButton size="sm" variant="ghost" label="上一张" onClick={() => step(-1)}>{Left ? <Left width={13} height={13} /> : '<'}</IconButton>
                <span>{(activeIdx + 1) + '/' + ps.history.length}</span>
                <IconButton size="sm" variant="ghost" label="下一张" onClick={() => step(1)}>{Right ? <Right width={13} height={13} /> : '>'}</IconButton>
              </span>
            ) : null}
            {hasImg ? (
              <IconButton size="sm" variant="ghost" label="删除当前预览" onClick={() => {
                void api.deletePreviewReroll?.(slotKey, ps.activeImageId)?.then(() => notify('已删除预览图'));
              }}>{Trash ? <Trash width={13} height={13} /> : '删'}</IconButton>
            ) : null}
          </span>
        </div>
        {ps.status === 'error' && ps.error ? <Note tone="danger">{ps.error}</Note> : null}
      </div>

      {lightOpen && hasImg ? (
        <Dialog clean open dismissOnOutsideClick onOpenChange={(o) => { if (!o) { setLightOpen(false); } }} title={label + ' · 预览图'} size="lg"
          footer={<>
            {ps.history.length > 1 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
                <IconButton size="sm" variant="ghost" label="上一张" onClick={() => step(-1)}>{Left ? <Left width={14} height={14} /> : '<'}</IconButton>
                <span>{(activeIdx + 1) + '/' + ps.history.length}</span>
                <IconButton size="sm" variant="ghost" label="下一张" onClick={() => step(1)}>{Right ? <Right width={14} height={14} /> : '>'}</IconButton>
              </span>
            ) : null}
            <Button size="sm" onClick={() => void api.db?.download(ps.activeImageId)}>{Download ? <Download width={13} height={13} aria-hidden="true" /> : null} 下载</Button>
            <Button size="sm" variant="ghost" onClick={() => setLightOpen(false)}>关闭</Button>
          </>}>
          <img src={ps.activeUrl} alt={label} style={{ width: '100%', maxHeight: '66dvh', objectFit: 'contain', borderRadius: 'var(--k-r-md)' }} />
        </Dialog>
      ) : null}
    </div>
  );
}

function ArtistWallTile({ api, preset, active, onSelect }: {
  api: ImageGenBridge; preset: ArtistPreset; active: boolean; onSelect: () => void;
}): React.JSX.Element {
  const key = api.previewKey ? api.previewKey('artist', preset.id) : '';
  const ps = usePreviewSlot(api, key);
  const busy = ps.status === 'queued' || ps.status === 'generating';
  return (
    <button type="button" onClick={onSelect} title={preset.name}
      style={{
        display: 'grid', gap: 4, width: 98, padding: 4, flexShrink: 0, cursor: 'pointer',
        borderRadius: 'var(--k-r-sm)',
        border: 'var(--k-border-w) solid ' + (active ? 'var(--k-accent)' : 'var(--k-divider)'),
        background: active ? 'var(--k-selected)' : 'var(--k-surface-1)',
        color: active ? 'var(--k-on-selected)' : 'var(--k-on)'
      }}>
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', aspectRatio: '3 / 4', borderRadius: 4, overflow: 'hidden', background: 'var(--k-surface-2)', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
        {ps.activeUrl ? <img src={ps.activeUrl} alt={preset.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : (busy ? <Spinner size="sm" label="生成中" /> : '待绘')}
      </span>
      <span style={{ fontSize: 'var(--k-fs-xs)', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'center' }}>{preset.name}</span>
    </button>
  );
}

/* ───────── 子页 2：画师串、氛围转移 & 全局采样参数（默认收起） ───────── */
function ArtistTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const win = useHostWindow();
  const s = api.get();
  const gs = s.globalSampling;
  const fam = s.summary.family;
  const [search, setSearch] = React.useState('');
  const [importOpen, setImportOpen] = React.useState(false);
  const [importText, setImportText] = React.useState('');
  const [importFileName, setImportFileName] = React.useState('');
  const [importError, setImportError] = React.useState('');
  const [importItems, setImportItems] = React.useState<ArtistPreset[] | null>(null);
  const [importPicked, setImportPicked] = React.useState<Record<string, boolean>>({});
  const [exportOpen, setExportOpen] = React.useState(false);
  const [exportPicked, setExportPicked] = React.useState<Record<string, boolean>>({});
  const [encoding, setEncoding] = React.useState(false);
  const [vibeInfo, setVibeInfo] = React.useState(1);
  const importTaRef = React.useRef<HTMLTextAreaElement>(null);

  const filtered = s.artistPresets.filter((p) => !search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase()));
  const cur = s.artistPresets.find((p) => p.id === s.activeArtistPresetId) || null;
  const ovCount = cur ? api.countOverrides(cur.params) : 0;
  const Trash = ICONS['trash']; const Plus = ICONS['plus']; const Download = ICONS['download']; const Upload = ICONS['upload'];
  const previewCfg = s.previewConfig || { artistPrompt: '', artistNegative: '', artistSeed: 20261220, artistSize: 'portrait' };
  const previewTpls = s.previewTemplates || [];
  const hasDismissedBuiltinArtist = (s.dismissedBuiltins || []).some((id) => id.startsWith('builtin-artist-'));

  const patchCur = (patch: Partial<ArtistPreset>): void => { if (cur) { api.upsertArtistPreset({ ...cur, ...patch }); } };
  const patchOv = (key: keyof NaiSampling, val: unknown): void => {
    if (!cur) { return; }
    const next = { ...(cur.params || {}) } as Record<string, unknown>;
    if (val === undefined || val === '') { delete next[key]; } else { next[key] = val; }
    patchCur({ params: next as Partial<NaiSampling> });
  };

  const loadImportText = (txt: string, fileName?: string): void => {
    setImportError('');
    if (fileName) { setImportFileName(fileName); }
    try {
      const items = api.parseArtistPresetsImport(txt);
      const init: Record<string, boolean> = {};
      items.forEach((p) => { init[p.id] = true; });
      setImportPicked(init);
      setImportItems(items);
    } catch (err) {
      const msg = '导入失败：' + (err instanceof Error ? err.message : String(err));
      setImportError(msg);
      notify(msg);
    }
  };

  return (
    <Stack>
      {/* 画师串预设 */}
      <CollapseCard title="画师串预设" persistKey="img:artist:presets" meta={s.artistPresets.length ? (s.artistPresets.length + ' 套') : '未添加'} defaultOpen>
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', minWidth: 0 }}>
            <span style={{ flex: '1 1 180px', minWidth: 0 }}>
              <Select size="sm" aria-label="选择画师串预设"
                options={[{ value: '__none__', label: '（不使用画师串）' }, ...filtered.map((p) => ({ value: p.id, label: p.name + (p.vibes?.length ? ' · 氛围' + p.vibes.length : '') }))]}
                value={s.activeArtistPresetId || '__none__'}
                onValueChange={(v) => api.configure({ activeArtistPresetId: v === '__none__' ? '' : v })} />
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto', flexShrink: 0 }}>
              <Button size="sm" onClick={() => { setImportText(''); setImportFileName(''); setImportError(''); setImportItems(null); setImportOpen(true); }}>
                {Upload ? <Upload width={13} height={13} aria-hidden="true" /> : null} 导入
              </Button>
              <Button size="sm" disabled={!s.artistPresets.length} onClick={() => {
                const init: Record<string, boolean> = {};
                s.artistPresets.forEach((p) => { init[p.id] = true; });
                setExportPicked(init); setExportOpen(true);
              }}>
                {Download ? <Download width={13} height={13} aria-hidden="true" /> : null} 导出
              </Button>
              <Button size="sm" variant="primary" onClick={() => {
                const created = api.upsertArtistPreset({ name: '画师串 ' + (s.artistPresets.length + 1), positive: '', positiveSuffix: '', negative: '', vibes: [], params: {} });
                if (created) { api.configure({ activeArtistPresetId: created.id }); }
              }}>{Plus ? <Plus width={13} height={13} aria-hidden="true" /> : null} 新建</Button>
              {hasDismissedBuiltinArtist && api.restoreBuiltinTemplates ? (
                <Button size="sm" variant="ghost" onClick={() => { api.restoreBuiltinTemplates?.(); notify('已恢复内置画师串'); }}>恢复内置</Button>
              ) : null}
            </div>
          </div>
          {s.artistPresets.length ? (
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>画风预览墙（点击秒切）</span>
                {api.generateMissingArtistPreviews ? (
                  <Button size="sm" variant="ghost" onClick={() => {
                    void api.generateMissingArtistPreviews?.().then((r) => notify(r.queued ? ('已加入队列：' + r.queued + ' 套') : '全部画师串均已有预览图'));
                  }}>批量补全预览</Button>
                ) : null}
              </div>
              <div data-k-swipe="off" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4, scrollbarWidth: 'thin', touchAction: 'pan-x', WebkitOverflowScrolling: 'touch' }}>
                {filtered.map((p) => (
                  <ArtistWallTile key={p.id} api={api} preset={p} active={p.id === s.activeArtistPresetId}
                    onSelect={() => api.configure({ activeArtistPresetId: p.id })} />
                ))}
              </div>
            </div>
          ) : null}
          {s.artistPresets.length > 6 ? (
            <TextField size="sm" placeholder="按名称筛选…" aria-label="筛选画师串" value={search} onChange={(e) => setSearch(e.target.value)} />
          ) : null}

          {cur ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <Row nowrap>
                <span style={{ flex: 1, minWidth: 0 }}><TextCommit value={cur.name} label="预设名称" onCommit={(v) => patchCur({ name: v || '未命名预设' })} /></span>
                <Button size="sm" variant="ghost" onClick={() => {
                  const copy = api.upsertArtistPreset({ ...cur, id: '', builtin: false, userEdited: false, name: cur.name + ' 副本' });
                  if (copy) { api.configure({ activeArtistPresetId: copy.id }); notify('已复制预设'); }
                }}>复制</Button>
                <IconButton size="sm" label="删除预设" onClick={() => { api.deleteArtistPreset(cur.id); notify('已删除预设'); }}>
                  {Trash ? <Trash width={14} height={14} /> : '删'}
                </IconButton>
              </Row>
              {api.previewKey ? (
                <PreviewStrip api={api} slotKey={api.previewKey('artist', cur.id)} label={cur.name} notify={notify}
                  onGenerate={() => api.generateArtistPreview ? api.generateArtistPreview(cur.id) : undefined} />
              ) : null}
              <Field label="前置提示词" hint="拼接在场景标签前，通常放画师串与质量词。"><AreaField rows={3} value={cur.positive} label="前置提示词" onCommit={(v) => patchCur({ positive: v })} /></Field>
              <Field label="后置提示词" hint="拼接在场景标签后，用于补充画风或光影修饰。"><AreaField rows={2} value={cur.positiveSuffix} label="后置提示词" onCommit={(v) => patchCur({ positiveSuffix: v })} /></Field>
              <Field label="预设负面提示词" hint="与全局负面词自动合并。"><AreaField rows={2} value={cur.negative} label="预设负面提示词" onCommit={(v) => patchCur({ negative: v })} /></Field>

              <CollapseCard title="本预设采样覆盖" persistKey="img:artist:override" meta={ovCount ? ('已覆盖 ' + ovCount + ' 项') : '继承全局'}>
                <div style={{ display: 'grid', gap: 8 }}>
                  <Note>仅填写需要覆盖的项；留空将自动继承下方「全局采样参数」。</Note>
                  <Grid2>
                    <Field label="步数 Steps"><NumField allowEmpty placeholder={String(gs.steps)} value={cur.params.steps} label="Steps" min={1} max={50} onCommit={(v) => patchOv('steps', v)} /></Field>
                    <Field label="引导 CFG"><NumField allowEmpty placeholder={String(gs.scale)} value={cur.params.scale} label="CFG" min={0} max={20} step={0.5} onCommit={(v) => patchOv('scale', v)} /></Field>
                    <Field label="CFG Rescale"><NumField allowEmpty placeholder={String(gs.cfgRescale)} value={cur.params.cfgRescale} label="Rescale" min={0} max={1} step={0.05} onCommit={(v) => patchOv('cfgRescale', v)} /></Field>
                    <Field label="采样器">
                      <Select size="sm" options={[{ value: '__inherit__', label: '继承全局' }, ...api.samplers]}
                        value={cur.params.sampler || '__inherit__'} onValueChange={(v) => patchOv('sampler', v === '__inherit__' ? undefined : v)} />
                    </Field>
                    <Field label="噪声调度">
                      <Select size="sm" options={[{ value: '__inherit__', label: '继承全局' }, ...api.schedules]}
                        value={cur.params.noiseSchedule || '__inherit__'} onValueChange={(v) => patchOv('noiseSchedule', v === '__inherit__' ? undefined : v)} />
                    </Field>
                    <Field label="Variety Boost">
                      <Select size="sm" options={[{ value: '__inherit__', label: '继承全局' }, { value: 'on', label: '强制开启' }, { value: 'off', label: '强制关闭' }]}
                        value={cur.params.varietyBoost === undefined ? '__inherit__' : cur.params.varietyBoost ? 'on' : 'off'}
                        onValueChange={(v) => patchOv('varietyBoost', v === '__inherit__' ? undefined : v === 'on')} />
                    </Field>
                  </Grid2>
                  {fam === 'v5' ? (
                    <Field label="透明背景（V5）">
                      <Select size="sm" options={[{ value: '__inherit__', label: '继承全局' }, { value: 'on', label: '开启' }, { value: 'off', label: '关闭' }]}
                        value={cur.params.transparent === undefined ? '__inherit__' : cur.params.transparent ? 'on' : 'off'}
                        onValueChange={(v) => patchOv('transparent', v === '__inherit__' ? undefined : v === 'on')} />
                    </Field>
                  ) : null}
                  <div><Button size="sm" variant="ghost" disabled={!ovCount} onClick={() => patchCur({ params: {} })}>清空覆盖（恢复继承全局）</Button></div>
                </div>
              </CollapseCard>

              <CollapseCard title="氛围转移" persistKey="img:artist:vibes" meta={(cur.vibes?.length || 0) + '/6'}>
                <div style={{ display: 'grid', gap: 8 }}>
                  <SettingRow label="启用氛围转移" description="向 NovelAI 发送参考图特征" help="把参考图特征向量传给 NovelAI，迁移笔触、色调与光影"
                    control={<Switch size="sm" checked={s.vibesEnabled} onCheckedChange={(v) => api.configure({ vibesEnabled: v })} />} />
                  <SettingRow label="随画师串切换" help="切换画师串预设时自动套用其绑定的氛围图"
                    control={<Switch size="sm" checked={s.followPresetVibes} onCheckedChange={(v) => api.configure({ followPresetVibes: v })} />} />
                  <Row>
                    <FilePickButton onFile={async (f) => {
                      try {
                        const vb = api.parseNaiv4VibeFile(await readFileText(f));
                        if (vb) { patchCur({ vibes: [...(cur.vibes || []), vb].slice(0, 6) }); notify('已导入氛围：' + (vb.name || '未命名')); }
                      } catch (err) { notify('导入失败：' + (err instanceof Error ? err.message : String(err))); }
                    }}>导入 .naiv4vibe</FilePickButton>
                    <FilePickButton variant="primary" accept="image/*" disabled={encoding || (cur.vibes?.length || 0) >= 6} onFile={async (f) => {
                      setEncoding(true);
                      try { await api.encodeVibeImage(cur.id, f, vibeInfo); notify('已编码并绑定氛围图'); }
                      catch (err) { notify(err instanceof Error ? err.message : String(err)); }
                      finally { setEncoding(false); }
                    }}>{encoding ? '编码中…' : '上传原图编码'}</FilePickButton>
                    {info('氛围编码', '调用 /ai/encode-vibe 编码参考图；NovelAI 官方接口约消耗 2 Anlas/张，编码后可导出为 .naiv4vibe 反复免费复用。')}
                  </Row>
                  <SettingRow label={'编码信息提取度：' + vibeInfo.toFixed(2)} help="越高保留越接近原图的线条与细节，越低仅取氛围色调"
                    control={<span style={{ width: 130 }}><Slider aria-label="提取度" min={0.05} max={1} step={0.05} value={vibeInfo} onValueChange={setVibeInfo} /></span>} />
                  {(cur.vibes || []).length ? (
                    <div style={{ display: 'grid', gap: 6 }}>
                      {(cur.vibes || []).map((vb: NaiVibeItem, vi: number) => (
                        <div key={vb.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 6, borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                          {vb.thumbnail ? <img src={vb.thumbnail} alt="" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 'var(--k-r-sm)', flex: 'none' }} /> : null}
                          <div style={{ flex: 1, minWidth: 0, display: 'grid', gap: 2 }}>
                            <Row nowrap>
                              <span style={{ fontSize: 'var(--k-fs-xs)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{vb.name || ('氛围 #' + (vi + 1))}</span>
                              <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>提取 {vb.info.toFixed(2)}</span>
                            </Row>
                            <Slider aria-label="氛围强度" min={0} max={1} step={0.05} value={vb.strength} onValueChange={(val) => {
                              const next = (cur.vibes || []).slice();
                              next[vi] = { ...vb, strength: val };
                              patchCur({ vibes: next });
                            }} />
                          </div>
                          <Switch size="sm" checked={vb.enabled !== false} onCheckedChange={(val) => {
                            const next = (cur.vibes || []).slice();
                            next[vi] = { ...vb, enabled: val };
                            patchCur({ vibes: next });
                          }} />
                          <IconButton size="sm" label="导出氛围" disabled={!vb.tensor} onClick={() => {
                            try { dlJson(win, (vb.name || 'vibe') + '.naiv4vibe', api.exportNaiv4VibeFile(vb)); }
                            catch (err) { notify(err instanceof Error ? err.message : String(err)); }
                          }}>{Download ? <Download width={13} height={13} /> : '出'}</IconButton>
                          <IconButton size="sm" label="删除氛围" onClick={() => patchCur({ vibes: (cur.vibes || []).filter((x) => x.id !== vb.id) })}>
                            {Trash ? <Trash width={13} height={13} /> : '删'}
                          </IconButton>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </CollapseCard>
            </div>
          ) : <Empty title="尚未添加画师串" description="点击「新建」或「导入」添加画师串预设。" />}
        </div>
      </CollapseCard>

      {/* 画师串预览基准（默认收起） */}
      <CollapseCard title="画师串预览基准" persistKey="img:artist:preview-cfg" meta={'Seed ' + (previewCfg.artistSeed >= 0 ? previewCfg.artistSeed : '随机')} defaultOpen={false}>
        <div style={{ display: 'grid', gap: 8 }}>
          <Note>所有画师串共享同一基准画面与固定 Seed，便于横评笔触与色调差异（留空 Seed 填 -1 为随机）。</Note>
          {previewTpls.length ? (
            <Row>
              {previewTpls.map((tpl) => (
                <Button key={tpl.id} size="sm" variant="ghost" onClick={() => {
                  api.configure({ previewConfig: { artistPrompt: tpl.prompt, artistSize: tpl.size } });
                  notify('已套用基准模板：' + tpl.label);
                }}>{tpl.label}</Button>
              ))}
            </Row>
          ) : null}
          <Field label="基准正面 Prompt"><AreaField rows={3} value={previewCfg.artistPrompt} label="基准正面 Prompt" onCommit={(v) => api.configure({ previewConfig: { artistPrompt: v } })} /></Field>
          <Field label="基准附加负面"><AreaField rows={2} value={previewCfg.artistNegative} label="基准附加负面" onCommit={(v) => api.configure({ previewConfig: { artistNegative: v } })} /></Field>
          <Grid2>
            <Field label="固定 Seed（-1 随机）"><NumField value={previewCfg.artistSeed} label="预览 Seed" min={-1} onCommit={(v) => { if (v !== undefined) { api.configure({ previewConfig: { artistSeed: v } }); } }} /></Field>
            <Field label="预览尺寸">
              <Select size="sm" aria-label="预览尺寸" options={api.sizePresets.map((p) => ({ value: p.id, label: p.label }))}
                value={previewCfg.artistSize || 'portrait'} onValueChange={(v) => api.configure({ previewConfig: { artistSize: v } })} />
            </Field>
          </Grid2>
        </div>
      </CollapseCard>

      {/* 全局采样参数（默认收起） */}
      <CollapseCard title="全局采样参数" persistKey="img:artist:global-sampling" meta={fam.toUpperCase() + ' · Steps ' + gs.steps + ' / CFG ' + gs.scale} defaultOpen={false}>
        <div style={{ display: 'grid', gap: 8 }}>
          <Note>当前画师串未单独覆盖时使用此处的默认采样参数。</Note>
          <Grid2>
            <Field label="采样器">
              <Select size="sm" options={api.samplers} value={gs.sampler} onValueChange={(v) => api.configure({ globalSampling: { sampler: v } })} />
            </Field>
            <Field label="噪声调度">
              <Select size="sm" options={api.schedules} value={gs.noiseSchedule} onValueChange={(v) => api.configure({ globalSampling: { noiseSchedule: v } })} />
            </Field>
            <Field label="步数 Steps"><NumField value={gs.steps} label="Steps" min={1} max={50} onCommit={(v) => { if (v !== undefined) { api.configure({ globalSampling: { steps: v } }); } }} /></Field>
            <Field label="引导 CFG"><NumField value={gs.scale} label="CFG" min={0} max={20} step={0.5} onCommit={(v) => { if (v !== undefined) { api.configure({ globalSampling: { scale: v } }); } }} /></Field>
            <Field label="CFG Rescale"><NumField value={gs.cfgRescale} label="Rescale" min={0} max={1} step={0.05} onCommit={(v) => { if (v !== undefined) { api.configure({ globalSampling: { cfgRescale: v } }); } }} /></Field>
            <Field label="固定 Seed（-1 随机）"><NumField value={gs.seed} label="Seed" min={-1} onCommit={(v) => { if (v !== undefined) { api.configure({ globalSampling: { seed: v } }); } }} /></Field>
          </Grid2>
          {fam === 'v3' ? (
            <Grid2>
              <SettingRow label="SMEA" control={<Switch size="sm" checked={gs.smea} onCheckedChange={(v) => api.configure({ globalSampling: { smea: v } })} />} />
              <SettingRow label="SMEA DYN" control={<Switch size="sm" checked={gs.smeaDyn} onCheckedChange={(v) => api.configure({ globalSampling: { smeaDyn: v } })} />} />
            </Grid2>
          ) : (
            <SettingRow label="Variety Boost" description="需 V4 或更高版本" help="增强构图与表情多样性（V4 及以上支持）"
              control={<Switch size="sm" checked={gs.varietyBoost} onCheckedChange={(v) => api.configure({ globalSampling: { varietyBoost: v } })} />} />
          )}
          {fam === 'v5' ? (
            <SettingRow label="透明背景" description="仅 V5 模型支持"
              control={<Switch size="sm" checked={gs.transparent} onCheckedChange={(v) => api.configure({ globalSampling: { transparent: v } })} />} />
          ) : null}
          <SettingRow label="Decrisper" help="在高 CFG 下减少色彩过饱和与失真"
            control={<Switch size="sm" checked={gs.decrisper} onCheckedChange={(v) => api.configure({ globalSampling: { decrisper: v } })} />} />
        </div>
      </CollapseCard>

      {/* 全局兜底提示词（默认收起） */}
      <CollapseCard title="全局兜底提示词" persistKey="img:artist:global-prompts" defaultOpen={false}>
        <div style={{ display: 'grid', gap: 8 }}>
          <Note>所有画师串预设共用的基础正负面词。</Note>
          <Field label="全局前置"><AreaField rows={2} value={s.globalPrompts.prefix} label="全局前置" onCommit={(v) => api.configure({ globalPrompts: { prefix: v } })} /></Field>
          <Field label="全局后置"><AreaField rows={2} value={s.globalPrompts.suffix} label="全局后置" onCommit={(v) => api.configure({ globalPrompts: { suffix: v } })} /></Field>
          <Field label="全局负面"><AreaField rows={3} value={s.globalPrompts.negative} label="全局负面" onCommit={(v) => api.configure({ globalPrompts: { negative: v } })} /></Field>
        </div>
      </CollapseCard>

      {/* 导入画师串弹窗（原生文件选择 + 直接粘贴 JSON） */}
      {importOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setImportOpen(false); } }}
          title={importItems ? ('选择要导入的预设（' + importItems.length + ' 条）') : '导入画师串预设'} size="md"
          footer={importItems ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => { setImportItems(null); setImportError(''); }}>返回</Button>
              <Button size="sm" variant="primary" onClick={() => {
                const chosen = importItems.filter((p) => importPicked[p.id]);
                if (!chosen.length) { setImportError('请至少选择一条预设'); return; }
                const n = api.importArtistPresets(chosen);
                setImportOpen(false); setImportItems(null); setImportError(''); notify('已导入 ' + n + ' 套画师串预设');
              }}>导入选中</Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="ghost" onClick={() => setImportOpen(false)}>取消</Button>
              <Button size="sm" variant="primary" onClick={() => {
                const raw = (importTaRef.current?.value ?? importText).trim();
                if (!raw) { setImportError('请先选择 JSON 文件或在下方粘贴 JSON 内容'); return; }
                loadImportText(raw);
              }}>解析内容</Button>
            </>
          )}>
          {importItems ? (
            <div style={{ display: 'grid', gap: 6, maxHeight: '50dvh', overflowY: 'auto' }}>
              {importFileName ? <Note>来源文件：{importFileName}</Note> : null}
              {importError ? <Note tone="danger">{importError}</Note> : null}
              {importItems.map((p) => (
                <SettingRow key={p.id} label={p.name} description={(p.positive || p.negative || '').slice(0, 56) || undefined}
                  control={<Switch size="sm" checked={!!importPicked[p.id]} onCheckedChange={(v) => setImportPicked({ ...importPicked, [p.id]: v })} />} />
              ))}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              <Row>
                <FilePickButton variant="primary" onFile={async (f) => {
                  try {
                    const txt = await readFileText(f);
                    setImportText(txt);
                    loadImportText(txt, f.name);
                  } catch (err) {
                    const msg = '读取文件失败：' + (err instanceof Error ? err.message : String(err));
                    setImportError(msg);
                    notify(msg);
                  }
                }}>{Upload ? <Upload width={13} height={13} aria-hidden="true" /> : null} 选择 JSON 文件</FilePickButton>
                <Note>支持直接粘贴 JSON 后点「解析内容」</Note>
              </Row>
              {importError ? <Note tone="danger">{importError}</Note> : null}
              <TextArea ref={importTaRef} rows={6} placeholder='[{"name":"...","positivePrompt":"...","negativePrompt":"..."}]' value={importText} onChange={(e) => { setImportText(e.target.value); if (importError) { setImportError(''); } }} />
            </div>
          )}
        </Dialog>
      ) : null}

      {/* 导出弹窗 */}
      {exportOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setExportOpen(false); } }} title="导出画师串预设" size="md"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setExportOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const chosen = s.artistPresets.filter((p) => exportPicked[p.id]);
              if (!chosen.length) { notify('未选择任何预设'); return; }
              dlJson(win, 'kami-artist-presets-' + new Date().toISOString().slice(0, 10) + '.json', api.exportArtistPresets(chosen));
              setExportOpen(false); notify('已导出 ' + chosen.length + ' 套画师串预设');
            }}>导出选中</Button>
          </>}>
          <div style={{ display: 'grid', gap: 6, maxHeight: '50dvh', overflowY: 'auto' }}>
            {s.artistPresets.map((p) => (
              <SettingRow key={p.id} label={p.name} description={(p.vibes?.length ? ('含 ' + p.vibes.length + ' 个氛围') : undefined)}
                control={<Switch size="sm" checked={!!exportPicked[p.id]} onCheckedChange={(v) => setExportPicked({ ...exportPicked, [p.id]: v })} />} />
            ))}
          </div>
        </Dialog>
      ) : null}
    </Stack>
  );
}

const TRAIT_FIELDS_FALLBACK = [
  { key: 'gender', label: '性别与人数', category: 'gender' },
  { key: 'age', label: '年龄气质', category: 'age' },
  { key: 'body', label: '体型与肤色', category: 'body' },
  { key: 'hairColor', label: '发色', category: 'hairColor' },
  { key: 'hairStyle', label: '发型与刘海', category: 'hairStyle' },
  { key: 'eyes', label: '瞳色与眼型', category: 'eyes' },
  { key: 'face', label: '面部特征', category: 'face' },
  { key: 'species', label: '种族与耳尾', category: 'species' },
  { key: 'accessories', label: '固定配饰', category: 'accessories' },
  { key: 'extra', label: '其他外貌', category: 'body' }
];
const OUTFIT_FIELDS_FALLBACK = [
  { key: 'top', label: '上衣', category: 'top' },
  { key: 'bottom', label: '下装与裙装', category: 'bottom' },
  { key: 'dress', label: '连衣裙与套装', category: 'dress' },
  { key: 'outer', label: '外套', category: 'outer' },
  { key: 'legwear', label: '袜类', category: 'legwear' },
  { key: 'footwear', label: '鞋履', category: 'footwear' },
  { key: 'accessories', label: '服饰配饰', category: 'clothAcc' },
  { key: 'extra', label: '裸露状态与细节', category: 'exposure' }
];

function toTagArr(v: unknown): string[] {
  if (Array.isArray(v)) { return v.map((x) => String(x || '').trim()).filter(Boolean); }
  if (typeof v === 'string') { return v.split(/[,，\n]+/).map((x) => x.trim()).filter(Boolean); }
  return [];
}
function normTraits(raw?: VisualCharData | null): VisualTraits {
  const out: VisualTraits = {};
  const src = raw?.traits && typeof raw.traits === 'object' ? raw.traits : {};
  for (const f of TRAIT_FIELDS_FALLBACK) {
    out[f.key] = toTagArr(src[f.key]);
  }
  return out;
}
function flattenTraitsArr(traits: VisualTraits): string[] {
  const out: string[] = [];
  for (const f of TRAIT_FIELDS_FALLBACK) {
    for (const t of traits[f.key] || []) { out.push(t); }
  }
  return out;
}
function normParts(raw?: OutfitRecord | null): OutfitParts {
  const out: OutfitParts = {};
  const src = raw?.parts && typeof raw.parts === 'object' ? raw.parts : {};
  for (const f of OUTFIT_FIELDS_FALLBACK) {
    out[f.key] = toTagArr(src[f.key]);
  }
  return out;
}
function flattenPartsArr(parts: OutfitParts): string[] {
  const out: string[] = [];
  for (const f of OUTFIT_FIELDS_FALLBACK) {
    for (const t of parts[f.key] || []) { out.push(t); }
  }
  return out;
}

const FOLDER_ALL = '__all__';
const FOLDER_NONE = '__none__';

function mergeFolderNames(explicit: string[], itemFolders: Array<string | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...explicit, ...itemFolders]) {
    const nm = String(raw || '').trim();
    if (!nm || seen.has(nm)) { continue; }
    seen.add(nm);
    out.push(nm);
  }
  return out;
}

function FolderBar({ label, folders, itemFolders, active, disabled, onSelect, onCreate, onRename, onDelete, extraActions }: {
  label: string;
  folders: string[];
  itemFolders: Array<string | undefined>;
  active: string;
  disabled?: boolean;
  onSelect: (f: string) => void;
  onCreate: (name: string) => void | Promise<unknown>;
  onRename: (oldName: string, newName: string) => void | Promise<unknown>;
  onDelete: (name: string) => void | Promise<unknown>;
  extraActions?: React.ReactNode;
}): React.JSX.Element {
  const FolderIcon = ICONS['folder'];
  const FolderPlus = ICONS['folder-plus'];
  const Pen = ICONS['pen'];
  const Trash = ICONS['trash'];
  const [newOpen, setNewOpen] = React.useState(false);
  const [newName, setNewName] = React.useState('');
  const [renOpen, setRenOpen] = React.useState(false);
  const [renName, setRenName] = React.useState('');
  const [delOpen, setDelOpen] = React.useState(false);

  const counts = new Map<string, number>();
  let ungrouped = 0;
  for (const rf of itemFolders) {
    const nm = String(rf || '').trim();
    if (!nm) { ungrouped++; continue; }
    counts.set(nm, (counts.get(nm) || 0) + 1);
  }
  const isSpecific = active !== FOLDER_ALL && active !== FOLDER_NONE && folders.includes(active);
  const chipStyle = (on: boolean): React.CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0,
    minHeight: 30, height: 30, padding: '0 10px', borderRadius: 999, boxSizing: 'border-box',
    border: 'var(--k-border-w) solid ' + (on ? 'var(--k-accent)' : 'var(--k-divider)'),
    background: on ? 'var(--k-selected)' : 'var(--k-surface-1)',
    color: on ? 'var(--k-on-selected)' : 'var(--k-on-muted)',
    fontSize: 'var(--k-fs-xs)', fontWeight: on ? 600 : 400, whiteSpace: 'nowrap', cursor: 'pointer'
  });

  return (
    <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
      <div data-k-compact-row="xs" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <div role="tablist" data-k-swipe="off" aria-label={label + '筛选'} style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: 5, flex: '1 1 160px', minWidth: 0, overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none', touchAction: 'pan-x', WebkitOverflowScrolling: 'touch' }}>
          <button type="button" role="tab" aria-selected={active === FOLDER_ALL} style={chipStyle(active === FOLDER_ALL)} onClick={() => onSelect(FOLDER_ALL)}>
            全部({itemFolders.length})
          </button>
          {folders.map((fn) => (
            <button key={fn} type="button" role="tab" aria-selected={active === fn} style={chipStyle(active === fn)} onClick={() => onSelect(fn)}>
              {FolderIcon ? <FolderIcon width={12} height={12} aria-hidden="true" /> : null}
              <span>{fn}({counts.get(fn) || 0})</span>
            </button>
          ))}
          {ungrouped > 0 || active === FOLDER_NONE ? (
            <button type="button" role="tab" aria-selected={active === FOLDER_NONE} style={chipStyle(active === FOLDER_NONE)} onClick={() => onSelect(FOLDER_NONE)}>
              未分组({ungrouped})
            </button>
          ) : null}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0, marginLeft: 'auto' }}>
          {isSpecific ? (
            <>
              <IconButton size="sm" variant="ghost" disabled={disabled} label="重命名当前文件夹" onClick={() => { setRenName(active); setRenOpen(true); }}>
                {Pen ? <Pen width={13} height={13} /> : '改'}
              </IconButton>
              <IconButton size="sm" variant="ghost" disabled={disabled} label="删除当前文件夹" onClick={() => setDelOpen(true)}>
                {Trash ? <Trash width={13} height={13} /> : '删'}
              </IconButton>
            </>
          ) : null}
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => { setNewName(''); setNewOpen(true); }}>
            {FolderPlus ? <FolderPlus width={13} height={13} aria-hidden="true" /> : '+'} 文件夹
          </Button>
          {extraActions}
        </div>
      </div>

      {newOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setNewOpen(false); } }} title={'新建' + label} size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setNewOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = newName.trim();
              if (!nm) { return; }
              void Promise.resolve(onCreate(nm)).then(() => { setNewOpen(false); onSelect(nm); });
            }}>创建</Button>
          </>}>
          <TextField size="sm" aria-label={label + '名称'} placeholder="输入文件夹名称…" value={newName} onChange={(e) => setNewName(e.target.value)} />
        </Dialog>
      ) : null}

      {renOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setRenOpen(false); } }} title="重命名文件夹" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setRenOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = renName.trim();
              if (!nm || nm === active) { setRenOpen(false); return; }
              void Promise.resolve(onRename(active, nm)).then(() => { setRenOpen(false); onSelect(nm); });
            }}>保存</Button>
          </>}>
          <TextField size="sm" aria-label="新文件夹名称" placeholder="输入新的文件夹名称…" value={renName} onChange={(e) => setRenName(e.target.value)} />
        </Dialog>
      ) : null}

      {delOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setDelOpen(false); } }} title={'删除文件夹「' + active + '」'} size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setDelOpen(false)}>取消</Button>
            <Button size="sm" variant="danger" onClick={() => {
              void Promise.resolve(onDelete(active)).then(() => { setDelOpen(false); onSelect(FOLDER_ALL); });
            }}>删除文件夹</Button>
          </>}>
          <p style={{ margin: 0, fontSize: 'var(--k-fs-sm)', lineHeight: 1.6 }}>
            不会删除里面的角色或衣服，它们会被移回「未分组」。
          </p>
        </Dialog>
      ) : null}
    </div>
  );
}

/* 通用 JSON 导入弹窗（文件选择 + 直接粘贴 + 勾选预览，支持异步写入） */
function DataImportDialog<T extends { id: string; name: string }>({
  open, onClose, title, placeholder, unit, parse, describe, onConfirm, notify
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  placeholder: string;
  unit: string;
  parse: (txt: string) => T[];
  describe: (item: T) => string;
  onConfirm: (items: T[]) => Promise<number>;
  notify: (m: string) => void;
}): React.JSX.Element | null {
  const Upload = ICONS['upload'];
  const [text, setText] = React.useState('');
  const [fileName, setFileName] = React.useState('');
  const [error, setError] = React.useState('');
  const [items, setItems] = React.useState<T[] | null>(null);
  const [picked, setPicked] = React.useState<Record<string, boolean>>({});
  const [busy, setBusy] = React.useState(false);
  const taRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    if (open) { setText(''); setFileName(''); setError(''); setItems(null); setPicked({}); setBusy(false); }
  }, [open]);

  if (!open) { return null; }

  const loadText = (raw: string, fn?: string): void => {
    setError('');
    if (fn) { setFileName(fn); }
    try {
      const list = parse(raw);
      const init: Record<string, boolean> = {};
      list.forEach((it) => { init[it.id] = true; });
      setPicked(init);
      setItems(list);
    } catch (err) {
      const msg = '导入失败：' + (err instanceof Error ? err.message : String(err));
      setError(msg);
      notify(msg);
    }
  };

  const setAll = (val: boolean): void => {
    if (!items) { return; }
    const next: Record<string, boolean> = {};
    items.forEach((it) => { next[it.id] = val; });
    setPicked(next);
  };

  const selectedCount = items ? items.filter((it) => picked[it.id]).length : 0;

  return (
    <Dialog clean open onOpenChange={(o) => { if (!o && !busy) { onClose(); } }}
      title={items ? ('选择要导入的' + unit + '（' + items.length + ' 项）') : title} size="md"
      footer={items ? (
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setItems(null); setError(''); }}>返回</Button>
          <Button size="sm" variant="primary" disabled={busy || !selectedCount} onClick={() => {
            const chosen = items.filter((it) => picked[it.id]);
            if (!chosen.length) { setError('请至少选择一项'); return; }
            setBusy(true); setError('');
            void onConfirm(chosen)
              .then((n) => { onClose(); notify('已导入 ' + n + ' ' + unit); })
              .catch((err) => {
                const msg = '导入失败：' + (err instanceof Error ? err.message : String(err));
                setError(msg);
                notify(msg);
              })
              .finally(() => setBusy(false));
          }}>{busy ? '导入中…' : ('导入选中（' + selectedCount + '）')}</Button>
        </>
      ) : (
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>取消</Button>
          <Button size="sm" variant="primary" onClick={() => {
            const raw = (taRef.current?.value ?? text).trim();
            if (!raw) { setError('请先选择 JSON 文件或在下方粘贴 JSON 内容'); return; }
            loadText(raw);
          }}>解析内容</Button>
        </>
      )}>
      {items ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {fileName ? <Note>来源文件：{fileName}</Note> : null}
          <Row>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAll(true)}>全选</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAll(false)}>全不选</Button>
            <Note>已选 {selectedCount} / {items.length}</Note>
          </Row>
          {error ? <Note tone="danger">{error}</Note> : null}
          <div style={{ display: 'grid', gap: 6, maxHeight: '48dvh', overflowY: 'auto' }}>
            {items.map((it) => (
              <SettingRow key={it.id} label={it.name} description={describe(it) || undefined}
                control={<Switch size="sm" disabled={busy} checked={!!picked[it.id]} onCheckedChange={(v) => setPicked((prev) => ({ ...prev, [it.id]: v }))} />} />
            ))}
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          <Row>
            <FilePickButton variant="primary" onFile={async (f) => {
              try {
                const txt = await readFileText(f);
                setText(txt);
                loadText(txt, f.name);
              } catch (err) {
                const msg = '读取文件失败：' + (err instanceof Error ? err.message : String(err));
                setError(msg);
                notify(msg);
              }
            }}>{Upload ? <Upload width={13} height={13} aria-hidden="true" /> : null} 选择 JSON 文件</FilePickButton>
            <Note>支持直接粘贴 JSON 后点「解析内容」</Note>
          </Row>
          {error ? <Note tone="danger">{error}</Note> : null}
          <TextArea ref={taRef} rows={6} placeholder={placeholder} value={text} onChange={(e) => { setText(e.target.value); if (error) { setError(''); } }} />
        </div>
      )}
    </Dialog>
  );
}

/* 通用 JSON 导出弹窗（勾选 + 全选/全不选/仅当前筛选 + 复制/下载） */
function DataExportDialog<T extends { id: string; name: string }>({
  open, onClose, title, unit, filePrefix, items, filteredIds, describe, buildData, notify
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  unit: string;
  filePrefix: string;
  items: T[];
  filteredIds?: string[];
  describe: (item: T) => string;
  buildData: (chosen: T[]) => unknown;
  notify: (m: string) => void;
}): React.JSX.Element | null {
  const win = useHostWindow();
  const [picked, setPicked] = React.useState<Record<string, boolean>>({});
  const hasFilter = !!filteredIds && filteredIds.length < items.length;

  React.useEffect(() => {
    if (!open) { return; }
    const init: Record<string, boolean> = {};
    const seedIds = filteredIds && filteredIds.length ? new Set(filteredIds) : null;
    items.forEach((it) => { init[it.id] = seedIds ? seedIds.has(it.id) : true; });
    setPicked(init);
  }, [open, items, filteredIds]);

  if (!open) { return null; }

  const setAll = (val: boolean): void => {
    const next: Record<string, boolean> = {};
    items.forEach((it) => { next[it.id] = val; });
    setPicked(next);
  };
  const pickFiltered = (): void => {
    const fSet = new Set(filteredIds || []);
    const next: Record<string, boolean> = {};
    items.forEach((it) => { next[it.id] = fSet.has(it.id); });
    setPicked(next);
  };
  const chosen = items.filter((it) => picked[it.id]);

  return (
    <Dialog clean open onOpenChange={(o) => { if (!o) { onClose(); } }} title={title} size="md"
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>取消</Button>
          <Button size="sm" disabled={!chosen.length} onClick={() => {
            void copyJson(win, buildData(chosen)).then((ok) => {
              if (ok) { onClose(); notify('已复制 ' + chosen.length + ' ' + unit + ' JSON'); }
              else { notify('复制失败，请改用「下载 JSON」'); }
            });
          }}>复制 JSON</Button>
          <Button size="sm" variant="primary" disabled={!chosen.length} onClick={() => {
            dlJson(win, filePrefix + '-' + new Date().toISOString().slice(0, 10) + '.json', buildData(chosen));
            onClose();
            notify('已导出 ' + chosen.length + ' ' + unit);
          }}>下载 JSON</Button>
        </>
      }>
      <div style={{ display: 'grid', gap: 8 }}>
        <Row>
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>全选</Button>
          <Button size="sm" variant="ghost" onClick={() => setAll(false)}>全不选</Button>
          {hasFilter ? <Button size="sm" variant="ghost" onClick={pickFiltered}>仅当前筛选</Button> : null}
          <Note>已选 {chosen.length} / {items.length}</Note>
        </Row>
        <div style={{ display: 'grid', gap: 6, maxHeight: '48dvh', overflowY: 'auto' }}>
          {items.map((it) => (
            <SettingRow key={it.id} label={it.name} description={describe(it) || undefined}
              control={<Switch size="sm" checked={!!picked[it.id]} onCheckedChange={(v) => setPicked((prev) => ({ ...prev, [it.id]: v }))} />} />
          ))}
        </div>
      </div>
    </Dialog>
  );
}

/* ───────── 子页 3：角色库（原创 / 同人 + 结构化视觉特征 + 绑定共享衣柜 + 文件夹） ───────── */
function CharactersTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const s = api.get();
  const catalog = api.tagCatalog || null;
  const traitFields = catalog?.traitFields || TRAIT_FIELDS_FALLBACK;
  const Plus = ICONS['plus'];
  const Upload = ICONS['upload'];
  const Download = ICONS['download'];
  const [view, setView] = React.useState<'chat' | 'tpl'>('chat');
  const [chatFolder, setChatFolder] = React.useState<string>(FOLDER_ALL);
  const [tplFolder, setTplFolder] = React.useState<string>(FOLDER_ALL);
  const [quickFolderOpen, setQuickFolderOpen] = React.useState(false);
  const [quickFolderName, setQuickFolderName] = React.useState('');
  const [fandomOpen, setFandomOpen] = React.useState(false);
  const [importOpen, setImportOpen] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [charWithOutfit, setCharWithOutfit] = React.useState<Record<string, boolean>>({});
  const [editing, setEditing] = React.useState<{
    mode: 'chat' | 'tpl'; id: string; builtin: boolean;
    kind: 'oc' | 'fandom'; name: string; folder: string; aliases: string; nameTag: string; copyright: string; useDefaultOutfit: boolean;
    traits: VisualTraits; prose: VisualProseSegment[]; activeOutfitId: string; addTags: string[]; removeTags: string[];
    defaultUc: string[]; role: string; tier: string; availability: string; faction: string; gender: string; age: string;
    appearance: string; background: string; publicPersona: string; attire: string; condition: string; mood: string;
    action: string; motivation: string; plan: string;
    preserveNarr: Record<string, unknown> | null;
  } | null>(null);

  const sv = s.solve;
  const globalOutfits = s.outfitTemplates || [];
  const chatOutfitsObj = s.solveOutfits || {};
  const chatOutfitsList = Object.entries(chatOutfitsObj)
    .filter(([, o]) => !!o && typeof o === 'object')
    .map(([k, o]) => ({ ...o, id: String(k).trim() }))
    .filter((o) => !!o.id);
  const chatFolders = mergeFolderNames(s.solveFolders?.characters || [], s.solveCharacters.map((c) => c.visual?.folder));
  const tplFolders = mergeFolderNames(s.charFolders || [], s.charTemplates.map((t) => t.folder));
  const activeFolder = view === 'chat' ? chatFolder : tplFolder;
  const setActiveFolder = view === 'chat' ? setChatFolder : setTplFolder;
  const activeFolders = view === 'chat' ? chatFolders : tplFolders;

  React.useEffect(() => {
    if (chatFolder !== FOLDER_ALL && chatFolder !== FOLDER_NONE && !chatFolders.includes(chatFolder)) { setChatFolder(FOLDER_ALL); }
  }, [chatFolder, chatFolders]);
  React.useEffect(() => {
    if (tplFolder !== FOLDER_ALL && tplFolder !== FOLDER_NONE && !tplFolders.includes(tplFolder)) { setTplFolder(FOLDER_ALL); }
  }, [tplFolder, tplFolders]);

  const matchFolder = (f: string | undefined, sel: string): boolean => {
    if (sel === FOLDER_ALL) { return true; }
    const nm = String(f || '').trim();
    return sel === FOLDER_NONE ? !nm : nm === sel;
  };
  const visibleChatChars = s.solveCharacters.filter((c) => matchFolder(c.visual?.folder, chatFolder));
  const visibleTplChars = s.charTemplates.filter((t) => matchFolder(t.folder, tplFolder));

  const outfitLabel = (o: OutfitRecord, prefix: string): string => prefix + (o.folder ? ('[' + o.folder + '] ') : '') + o.name;
  const chatOutfitIds = new Set(chatOutfitsList.map((o) => o.id));
  const allOutfitOptions: Array<{ value: string; label: string }> = [
    { value: '', label: '不指定衣服串' },
    ...chatOutfitsList.map((o) => ({ value: o.id, label: outfitLabel(o, '[聊天] ') })),
    ...globalOutfits.filter((o) => o && o.id && !chatOutfitIds.has(o.id)).map((o) => ({ value: o.id, label: outfitLabel(o, o.builtin ? '[内置] ' : '[全局] ') }))
  ];
  const outfitNameOf = (oid?: string): string => {
    const k = String(oid || '').trim();
    if (!k) { return '未指定'; }
    return chatOutfitsObj[k]?.name || globalOutfits.find((o) => o.id === k)?.name || k;
  };
  const hasDismissedBuiltin = (s.dismissedBuiltins || []).some((id) => id.startsWith('builtin-faceless'));
  const folderOptionsFor = (list: string[]): Array<{ value: string; label: string }> => [
    { value: FOLDER_NONE, label: '（未分组）' },
    ...list.map((fn) => ({ value: fn, label: fn }))
  ];

  const openNew = (): void => {
    const presetFolder = activeFolder !== FOLDER_ALL && activeFolder !== FOLDER_NONE ? activeFolder : '';
    setEditing({
      mode: view, id: '', builtin: false, kind: 'oc', name: '', folder: presetFolder, aliases: '', nameTag: '', copyright: '', useDefaultOutfit: false,
      traits: normTraits(null), prose: [], activeOutfitId: '', addTags: [], removeTags: [], defaultUc: [],
      role: '', tier: '次要配角', availability: 'active', faction: '', gender: '', age: '',
      appearance: '', background: '', publicPersona: '', attire: '', condition: '', mood: '',
      action: '', motivation: '', plan: '', preserveNarr: null
    });
  };
  const openEdit = (mode: 'chat' | 'tpl', id: string, v: VisualCharData, n?: Record<string, unknown> | null): void => {
    setEditing({
      mode, id, builtin: !!v.builtin, kind: v.kind === 'fandom' ? 'fandom' : 'oc',
      name: String((n && n.name) || v.name || id), folder: String(v.folder || ''), aliases: (v.aliases || []).join(', '),
      nameTag: v.nameTag || '', copyright: v.copyright || '', useDefaultOutfit: !!v.useDefaultOutfit,
      traits: normTraits(v), prose: normProseList(v.prose), activeOutfitId: v.activeOutfitId || '',
      addTags: toTagArr(v.outfitOverride?.add), removeTags: toTagArr(v.outfitOverride?.remove),
      defaultUc: toTagArr(v.defaultUc),
      role: String((n && n.role) || v.role || ''),
      tier: String((n && n.tier) || v.tier || '次要配角'),
      availability: String((n && n.availability) || v.availability || 'active'),
      faction: String((n && n.faction) || v.faction || ''),
      gender: String((n && n.gender) || v.gender || ''),
      age: String((n && n.age) || v.age || ''),
      appearance: String((n && n.appearance) || v.appearance || ''),
      background: String((n && n.background) || v.background || ''),
      publicPersona: String((n && n.publicPersona) || v.publicPersona || ''),
      attire: String((n && n.attire) || v.attire || ''),
      condition: String((n && n.condition) || v.condition || ''),
      mood: String((n && n.mood) || v.mood || ''),
      action: String((n && n.action) || v.action || ''),
      motivation: String((n && n.motivation) || v.motivation || ''),
      plan: String((n && n.plan) || v.plan || ''),
      preserveNarr: n ? { ...n } : null
    });
  };
  const runFolderOp = (scope: 'chat' | 'tpl', action: 'create' | 'rename' | 'delete', name: string, nextName?: string): Promise<unknown> => {
    if (!api.manageFolder) { notify('当前版本暂不支持文件夹管理'); return Promise.resolve(); }
    return Promise.resolve(api.manageFolder(scope, 'characters', action, name, nextName))
      .then((res) => {
        if (action === 'create') { notify('已创建文件夹「' + name + '」'); }
        else if (action === 'rename') { notify('已重命名为「' + (nextName || '') + '」'); }
        else if (action === 'delete') { notify('已删除文件夹（角色已移回未分组）'); }
        return res;
      })
      .catch((err) => notify('操作失败：' + (err instanceof Error ? err.message : String(err))));
  };

  return (
    <Stack>
      {/* 顶部第一行靠边对齐：左切页，右新建（保证窄屏永远单行且等高） */}
      <div data-k-compact-row="" style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
        <Segmented size="sm" label="角色库视图" value={view}
          options={[{ value: 'chat', label: '当前聊天(' + s.solveCharacters.length + ')' }, { value: 'tpl', label: '全局模板(' + s.charTemplates.length + ')' }]}
          onValueChange={(v) => setView(v as 'chat' | 'tpl')} />
        <Button size="sm" variant="primary" style={{ flexShrink: 0 }} onClick={openNew}>新建角色</Button>
      </div>

      {/* 第二行：文件夹筛选条 + 全局模板辅助操作 */}
      <FolderBar
        label="角色文件夹"
        folders={activeFolders}
        itemFolders={view === 'chat' ? s.solveCharacters.map((c) => c.visual?.folder) : s.charTemplates.map((t) => t.folder)}
        active={activeFolder}
        disabled={view === 'chat' && !sv.ready}
        onSelect={setActiveFolder}
        onCreate={(nm) => runFolderOp(view, 'create', nm)}
        onRename={(from, to) => runFolderOp(view, 'rename', from, to)}
        onDelete={(nm) => runFolderOp(view, 'delete', nm)}
        extraActions={
          <>
            {view === 'tpl' && hasDismissedBuiltin && api.restoreBuiltinTemplates ? (
              <Button size="sm" variant="ghost" onClick={() => { api.restoreBuiltinTemplates?.(); notify('已恢复内置角色与衣服串'); }}>恢复内置</Button>
            ) : null}
            <Button size="sm" disabled={view === 'chat' && !sv.ready} onClick={() => setImportOpen(true)}>
              {Upload ? <Upload width={13} height={13} aria-hidden="true" /> : null} 导入
            </Button>
            <Button size="sm" disabled={(view === 'chat' ? s.solveCharacters.length : s.charTemplates.length) === 0} onClick={() => setExportOpen(true)}>
              {Download ? <Download width={13} height={13} aria-hidden="true" /> : null} 导出
            </Button>
          </>
        }
      />

      {view === 'chat' && !sv.ready ? (
        <Note>{sv.error || '当前聊天 SOLVE 变量尚未就绪，暂无法保存聊天级数据（可先使用全局模板）'}</Note>
      ) : null}

      {view === 'chat' ? (
        visibleChatChars.length ? visibleChatChars.map((c) => {
          const nm = String((c.narrative && c.narrative.name) || (c.visual && c.visual.name) || c.id);
          const v = c.visual || {};
          const n = c.narrative || {};
          const traits = normTraits(v);
          const flat = flattenTraitsArr(traits);
          const proseList = normProseList(v.prose);
          const fName = String(v.folder || '').trim();
          return (
            <CollapseCard key={c.id} persist={false} title={nm} meta={(fName ? (fName + ' · ') : '') + (v.kind === 'fandom' ? '同人' : '原创') + (v.useDefaultOutfit ? ' · 原作常服' : (' · ' + outfitNameOf(v.activeOutfitId))) + (proseList.length ? (' · ' + proseList.length + ' 段自然语言') : '')}>
              <div style={{ display: 'grid', gap: 8 }}>
                <Row>
                  <Badge tone={v.kind === 'fandom' ? 'info' : 'neutral'}>{v.kind === 'fandom' ? '同人角色' : '原创角色'}</Badge>
                  {n.availability ? <Badge tone="neutral">{String(n.availability)}</Badge> : null}
                  {v.copyright ? <Badge>{v.copyright}</Badge> : null}
                  {v.nameTag ? <Badge tone="accent">{v.nameTag}</Badge> : null}
                </Row>
                {api.previewKey ? (
                  <PreviewStrip api={api} slotKey={api.previewKey('char', c.id, 'chat')} label={nm} notify={notify}
                    beforeControls={
                      <Segmented size="sm" label="立绘穿搭模式" value={charWithOutfit['chat:' + c.id] === false ? 'bare' : 'outfit'}
                        options={[{ value: 'outfit', label: '含穿搭' }, { value: 'bare', label: '纯外貌' }]}
                        onValueChange={(m) => setCharWithOutfit((prev) => ({ ...prev, ['chat:' + c.id]: m !== 'bare' }))} />
                    }
                    onGenerate={() => api.generateCharPreview ? api.generateCharPreview({ scope: 'chat', id: c.id, char: v, withOutfit: charWithOutfit['chat:' + c.id] !== false }) : undefined} />
                ) : null}
                {flat.length ? <TagChipList tags={flat} catalog={catalog} max={12} /> : (!proseList.length ? <Note>暂无视觉特征标签</Note> : null)}
                <ProsePreviewList segments={proseList} />
                <Row nowrap>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>当前穿搭：</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label={nm + ' 当前穿搭'} options={allOutfitOptions} value={v.activeOutfitId || ''}
                      onValueChange={(oid) => {
                        const nextVis = { ...v, activeOutfitId: oid, useDefaultOutfit: false };
                        void api.solveUpsertChar(c.id, n, nextVis)
                          .then(() => notify('已为「' + nm + '」换装：' + outfitNameOf(oid)))
                          .catch((err) => notify('保存失败：' + (err instanceof Error ? err.message : String(err))));
                      }} />
                  </span>
                </Row>
                <Row nowrap>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>文件夹：</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label={nm + ' 文件夹'} options={folderOptionsFor(chatFolders)} value={fName || FOLDER_NONE}
                      onValueChange={(fv) => {
                        const nextF = fv === FOLDER_NONE ? '' : fv;
                        void api.solveUpsertChar(c.id, n, { ...v, folder: nextF })
                          .then(() => notify('已移至「' + (nextF || '未分组') + '」'))
                          .catch((err) => notify('保存失败：' + (err instanceof Error ? err.message : String(err))));
                      }} />
                  </span>
                </Row>
                {n.appearance || n.role ? <Note>叙事设定：{String(n.appearance || n.role)}</Note> : null}
                <Row>
                  <Button size="sm" onClick={() => openEdit('chat', c.id, v, n)}>编辑</Button>
                  <Button size="sm" variant="ghost" onClick={() => {
                    api.upsertCharTemplate({
                      ...v, name: nm,
                      role: String(n.role || ''), tier: String(n.tier || ''), availability: String(n.availability || 'active'),
                      faction: String(n.faction || ''), gender: String(n.gender || ''), age: String(n.age || ''),
                      appearance: String(n.appearance || ''), background: String(n.background || ''),
                      publicPersona: String(n.publicPersona || ''), attire: String(n.attire || ''),
                      condition: String(n.condition || ''), mood: String(n.mood || ''),
                      action: String(n.action || ''), motivation: String(n.motivation || ''), plan: String(n.plan || '')
                    });
                    notify('已存为全局角色');
                  }}>存为全局</Button>
                  <Button size="sm" variant="danger" onClick={() => {
                    void api.solveRemoveChar(c.id)
                      .then(() => notify('已删除角色'))
                      .catch((err) => notify('删除失败：' + (err instanceof Error ? err.message : String(err))));
                  }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title={s.solveCharacters.length ? '该文件夹暂无角色' : '当前聊天暂无角色'} description={s.solveCharacters.length ? '可切换其他文件夹，或点击右上角「新建角色」。' : '可点击右上角「新建角色」，或从「全局模板」带入预设角色（如无脸男）。'} />
      ) : (
        visibleTplChars.length ? visibleTplChars.map((t: CharTemplate) => {
          const traits = normTraits(t);
          const flat = flattenTraitsArr(traits);
          const proseList = normProseList(t.prose);
          const fName = String(t.folder || '').trim();
          return (
            <CollapseCard key={t.id} persist={false} title={t.name} meta={(fName ? (fName + ' · ') : '') + (t.builtin ? '内置 · ' : '') + (t.kind === 'fandom' ? '同人' : '原创') + ' · ' + outfitNameOf(t.activeOutfitId) + (proseList.length ? (' · ' + proseList.length + ' 段自然语言') : '')}>
              <div style={{ display: 'grid', gap: 8 }}>
                <Row>
                  {t.builtin ? <Badge tone="accent">预设内置</Badge> : null}
                  <Badge tone={t.kind === 'fandom' ? 'info' : 'neutral'}>{t.kind === 'fandom' ? '同人角色' : '原创角色'}</Badge>
                  {t.copyright ? <Badge>{t.copyright}</Badge> : null}
                  {t.nameTag ? <Badge>{t.nameTag}</Badge> : null}
                </Row>
                {api.previewKey ? (
                  <PreviewStrip api={api} slotKey={api.previewKey('char', t.id, 'global')} label={t.name} notify={notify}
                    beforeControls={
                      <Segmented size="sm" label="立绘穿搭模式" value={charWithOutfit['tpl:' + t.id] === false ? 'bare' : 'outfit'}
                        options={[{ value: 'outfit', label: '含穿搭' }, { value: 'bare', label: '纯外貌' }]}
                        onValueChange={(m) => setCharWithOutfit((prev) => ({ ...prev, ['tpl:' + t.id]: m !== 'bare' }))} />
                    }
                    onGenerate={() => api.generateCharPreview ? api.generateCharPreview({ scope: 'global', id: t.id, char: t, withOutfit: charWithOutfit['tpl:' + t.id] !== false }) : undefined} />
                ) : null}
                {flat.length ? <TagChipList tags={flat} catalog={catalog} max={14} /> : (!proseList.length ? <Note>暂无视觉特征标签</Note> : null)}
                <ProsePreviewList segments={proseList} />
                <Row nowrap>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>默认穿搭：</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label={t.name + ' 默认穿搭'} options={allOutfitOptions} value={t.activeOutfitId || ''}
                      onValueChange={(oid) => { api.upsertCharTemplate({ ...t, activeOutfitId: oid, useDefaultOutfit: false }); notify('已切换默认穿搭：' + outfitNameOf(oid)); }} />
                  </span>
                </Row>
                <Row nowrap>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>文件夹：</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label={t.name + ' 文件夹'} options={folderOptionsFor(tplFolders)} value={fName || FOLDER_NONE}
                      onValueChange={(fv) => {
                        const nextF = fv === FOLDER_NONE ? '' : fv;
                        api.upsertCharTemplate({ ...t, folder: nextF });
                        notify('已移至「' + (nextF || '未分组') + '」');
                      }} />
                  </span>
                </Row>
                {t.appearance ? <Note>{t.appearance}</Note> : null}
                <Row>
                  <Button size="sm" variant="primary" disabled={!sv.ready} onClick={() => {
                    void api.solveUpsertChar(t.id, {
                      name: t.name, aliases: t.aliases || [], role: t.role || '', tier: t.tier || '次要配角',
                      availability: t.availability || 'active', faction: t.faction || '', gender: t.gender || '', age: t.age || '',
                      appearance: t.appearance || '', background: t.background || '', publicPersona: t.publicPersona || '',
                      attire: t.attire || '', condition: t.condition || '', mood: t.mood || '',
                      action: t.action || '', motivation: t.motivation || '', plan: t.plan || ''
                    }, { ...t })
                      .then(() => notify('已带入当前聊天'))
                      .catch((err) => notify('保存失败：' + (err instanceof Error ? err.message : String(err))));
                  }}>带入当前聊天</Button>
                  <Button size="sm" onClick={() => openEdit('tpl', t.id, t)}>编辑</Button>
                  <Button size="sm" variant="danger" onClick={() => { api.deleteCharTemplate(t.id); notify('已删除角色模板'); }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title={s.charTemplates.length ? '该文件夹暂无角色' : '暂无全局角色模板'} description={s.charTemplates.length ? '可切换其他文件夹，或点击右上角「新建角色」。' : '保存常驻角色（如无脸男）或点击「恢复内置」重新生成预设自带角色。'} />
      )}

      {editing ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setEditing(null); } }} title={editing.id ? '编辑角色' : '新建角色'} size="lg"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = editing.name.trim();
              if (!nm) { notify('请填写角色名'); return; }
              const aliases = editing.aliases.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
              const vis: VisualCharData = {
                builtin: editing.builtin, kind: editing.kind, name: nm, folder: editing.folder.trim(), aliases,
                nameTag: editing.nameTag.trim(), copyright: editing.copyright.trim(),
                useDefaultOutfit: editing.useDefaultOutfit,
                traits: editing.traits, prose: normProseList(editing.prose), activeOutfitId: editing.activeOutfitId,
                outfitOverride: { add: editing.addTags, remove: editing.removeTags },
                defaultUc: editing.defaultUc
              };
              const narr: Record<string, unknown> = {
                ...(editing.preserveNarr || {}),
                name: nm,
                aliases,
                role: editing.role.trim(),
                tier: editing.tier.trim() || '次要配角',
                availability: editing.availability || 'active',
                faction: editing.faction.trim(),
                gender: editing.gender.trim(),
                age: editing.age.trim(),
                appearance: editing.appearance.trim(),
                background: editing.background.trim(),
                publicPersona: editing.publicPersona.trim(),
                attire: editing.attire.trim(),
                condition: editing.condition.trim(),
                mood: editing.mood.trim(),
                action: editing.action.trim(),
                motivation: editing.motivation.trim(),
                plan: editing.plan.trim()
              };
              if (editing.mode === 'chat') {
                void api.solveUpsertChar(editing.id || nm, narr, vis as Record<string, unknown>).then(() => { setEditing(null); notify('已保存角色'); }).catch((e) => notify(String(e)));
              } else {
                api.upsertCharTemplate({ ...(editing.id ? { id: editing.id } : {}), ...vis, ...(narr as Partial<VisualCharData>) });
                setEditing(null); notify('已保存全局角色');
              }
            }}>保存</Button>
          </>}>
          <div style={{ display: 'grid', gap: 10, maxHeight: '64dvh', overflowY: 'auto', paddingRight: 2 }}>
            <Row>
              <Segmented size="sm" label="角色类型" value={editing.kind}
                options={[{ value: 'oc', label: '原创角色' }, { value: 'fandom', label: '同人角色' }]}
                onValueChange={(v) => setEditing({ ...editing, kind: v as 'oc' | 'fandom' })} />
              {editing.kind === 'fandom' && catalog ? (
                <Button size="sm" variant="primary" onClick={() => setFandomOpen(true)}>从同人角色库检索</Button>
              ) : null}
            </Row>

            <Grid2>
              <Field label="角色名"><TextField size="sm" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
              <Field label="别名（逗号分隔）"><TextField size="sm" value={editing.aliases} onChange={(e) => setEditing({ ...editing, aliases: e.target.value })} /></Field>
              <Field label="所属文件夹">
                <Row nowrap>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label="所属文件夹"
                      options={folderOptionsFor(mergeFolderNames(editing.mode === 'chat' ? chatFolders : tplFolders, [editing.folder]))}
                      value={editing.folder || FOLDER_NONE}
                      onValueChange={(fv) => setEditing({ ...editing, folder: fv === FOLDER_NONE ? '' : fv })} />
                  </span>
                  <IconButton size="sm" label="新建文件夹" onClick={() => { setQuickFolderName(''); setQuickFolderOpen(true); }}>
                    {Plus ? <Plus width={14} height={14} /> : '+'}
                  </IconButton>
                </Row>
              </Field>
              <Field label={editing.kind === 'fandom' ? 'Danbooru 角色 Tag' : '角色触发 Tag（可选）'}>
                <TextField size="sm" value={editing.nameTag} placeholder={editing.kind === 'fandom' ? '如 furina (genshin impact)' : '留空即可'}
                  onChange={(e) => setEditing({ ...editing, nameTag: e.target.value })} />
              </Field>
              {editing.kind === 'fandom' ? (
                <Field label="作品 / 系列 Tag"><TextField size="sm" value={editing.copyright} placeholder="如 genshin impact" onChange={(e) => setEditing({ ...editing, copyright: e.target.value })} /></Field>
              ) : (
                <Field label="剧情定位"><TextField size="sm" value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} /></Field>
              )}
            </Grid2>

            {/* 穿搭绑定 */}
            <div style={{ display: 'grid', gap: 6, padding: '8px 10px', borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
              {editing.kind === 'fandom' ? (
                <SettingRow label="默认穿原作常服" help="开启时不强行套用衣柜服装，由 NAI 按角色自身形象出图"
                  control={<Switch size="sm" checked={editing.useDefaultOutfit} onCheckedChange={(v) => setEditing({ ...editing, useDefaultOutfit: v })} />} />
              ) : null}
              <Field label="绑定衣柜衣服串" hint="修改「衣柜」页签的衣服串后，所有穿这套衣服的角色会同步生效。">
                <Select size="sm" aria-label="绑定衣柜衣服串" options={allOutfitOptions} value={editing.activeOutfitId}
                  onValueChange={(v) => setEditing({ ...editing, activeOutfitId: v })} />
              </Field>
              <Grid2>
                <Field label="穿搭微调·追加"><TagCapsuleInput value={editing.addTags} onChange={(next) => setEditing({ ...editing, addTags: next })} catalog={catalog} category="clothAcc" placeholder="临时追加配件/状态" notify={notify} /></Field>
                <Field label="穿搭微调·剔除"><TagCapsuleInput value={editing.removeTags} onChange={(next) => setEditing({ ...editing, removeTags: next })} catalog={catalog} category="uc" placeholder="要去掉的衣柜标签" notify={notify} /></Field>
              </Grid2>
            </div>

            {/* 结构化视觉特征 */}
            <div style={{ display: 'grid', gap: 8 }}>
              <Note>结构化视觉特征（每项均可多选 Tag，点击右侧 + 可打开 Danbooru 标签超市）：</Note>
              {traitFields.map((f) => (
                <Field key={f.key} label={f.label}>
                  <TagCapsuleInput value={editing.traits[f.key] || []}
                    onChange={(next) => setEditing({ ...editing, traits: { ...editing.traits, [f.key]: next } })}
                    catalog={catalog} category={f.category} notify={notify} />
                </Field>
              ))}
              <ProseSegmentEditor value={editing.prose} onChange={(next) => setEditing({ ...editing, prose: next })}
                title="角色自然语言描述段" hint="适合复杂体态、义肢/机械翼、异形角纹或特定部位饰品连接关系。段内英文逗号不会拆词，每段可整体调权（勿写英文双引号）。" />
              <Field label="默认负面 Tags">
                <TagCapsuleInput value={editing.defaultUc} onChange={(next) => setEditing({ ...editing, defaultUc: next })} catalog={catalog} category="uc" notify={notify} />
              </Field>
            </div>

            {/* 叙事档案（主模型可见 · v0.95 扁平中文人设） */}
            <CollapseCard persist={false} defaultOpen={false} title="叙事档案（主模型可见 · 完整性格与字典请在「世界」面板编辑）" meta={(editing.tier || '次要配角') + (editing.availability ? (' · ' + editing.availability) : '')}>
              <div style={{ display: 'grid', gap: 8 }}>
                <Note>此区内容以 &lt;kami_characters&gt; 注入主模型（零英文生图标签）；保存时保留原有性格雷达、亲密域与关系/认知/秘密/记忆字典。</Note>
                <Grid2>
                  <Field label="评级">
                    <Select size="sm" aria-label="角色评级" value={editing.tier || '次要配角'}
                      disabled={editing.tier === '玩家角色'} options={['玩家角色','核心','主要配角','次要配角','边缘','龙套'].filter(t => t !== '玩家角色' || t === editing.tier).map(value=>({value,label:value}))}
                      onValueChange={(v) => setEditing({ ...editing, tier: v })} />
                  </Field>
                  <Field label="可用状态">
                    <Select size="sm" aria-label="可用状态" value={editing.availability || 'active'}
                      options={[
                        { value: 'active', label: '活跃 (active)' },
                        { value: 'busy', label: '忙碌 (busy)' },
                        { value: 'incapacitated', label: '失能 (incapacitated)' },
                        { value: 'away', label: '远离 (away)' },
                        { value: 'exited', label: '退场 (exited)' },
                        { value: 'deceased', label: '已故 (deceased)' }
                      ]} onValueChange={(v) => setEditing({ ...editing, availability: v })} />
                  </Field>
                  <Field label="阵营"><TextField size="sm" value={editing.faction} onChange={(e) => setEditing({ ...editing, faction: e.target.value })} /></Field>
                  <Field label="剧情定位"><TextField size="sm" value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} /></Field>
                  <Field label="性别"><TextField size="sm" value={editing.gender} placeholder="如 女" onChange={(e) => setEditing({ ...editing, gender: e.target.value })} /></Field>
                  <Field label="年龄"><TextField size="sm" value={editing.age} placeholder="如 22岁" onChange={(e) => setEditing({ ...editing, age: e.target.value })} /></Field>
                </Grid2>
                <Field label="中文外貌概述"><AreaField rows={2} value={editing.appearance} label="中文外貌概述" onCommit={(v) => setEditing({ ...editing, appearance: v })} /></Field>
                <Field label="公开人设（防全知）"><AreaField rows={2} value={editing.publicPersona} label="公开人设" onCommit={(v) => setEditing({ ...editing, publicPersona: v })} /></Field>
                <Field label="当前着装"><AreaField rows={2} value={editing.attire} label="当前着装" onCommit={(v) => setEditing({ ...editing, attire: v })} /></Field>
                <Grid2>
                  <Field label="体况 / 伤势"><TextField size="sm" value={editing.condition} onChange={(e) => setEditing({ ...editing, condition: e.target.value })} /></Field>
                  <Field label="当前情绪"><TextField size="sm" value={editing.mood} onChange={(e) => setEditing({ ...editing, mood: e.target.value })} /></Field>
                </Grid2>
                <Field label="当前动机与目标"><AreaField rows={2} value={editing.motivation} label="当前动机与目标" onCommit={(v) => setEditing({ ...editing, motivation: v })} /></Field>
                <Field label="背景故事"><AreaField rows={2} value={editing.background} label="背景故事" onCommit={(v) => setEditing({ ...editing, background: v })} /></Field>
              </div>
            </CollapseCard>
          </div>
        </Dialog>
      ) : null}

      {quickFolderOpen && editing ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setQuickFolderOpen(false); } }} title="新建角色文件夹" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setQuickFolderOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = quickFolderName.trim();
              if (!nm) { return; }
              void runFolderOp(editing.mode, 'create', nm).then(() => {
                setEditing((prev) => (prev ? { ...prev, folder: nm } : prev));
                setQuickFolderOpen(false);
              });
            }}>创建并选中</Button>
          </>}>
          <TextField size="sm" aria-label="文件夹名称" placeholder="输入文件夹名称…" value={quickFolderName} onChange={(e) => setQuickFolderName(e.target.value)} />
        </Dialog>
      ) : null}

      <FandomCharPickerDialog open={fandomOpen} onClose={() => setFandomOpen(false)} catalog={catalog} notify={notify}
        onPick={(ch) => {
          if (!editing) { return; }
          setEditing({
            ...editing,
            kind: 'fandom',
            name: ch.zh || editing.name || ch.tag,
            aliases: ch.aliases.length ? ch.aliases.join(', ') : editing.aliases,
            nameTag: ch.tag,
            copyright: ch.copyright || editing.copyright,
            appearance: editing.appearance || ch.notes || ''
          });
          notify('已填入同人角色「' + (ch.zh || ch.tag) + '」');
        }} />

      <DataImportDialog<CharTemplate>
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={view === 'chat' ? '导入角色到当前聊天' : '导入角色到全局模板'}
        placeholder='{"format":"kami-characters-v1","characters":[{"name":"...","traits":{}}]}'
        unit="位角色"
        parse={(txt) => api.parseCharactersImport ? api.parseCharactersImport(txt) : (() => { throw new Error('当前版本暂不支持角色导入解析'); })()}
        describe={(ch) => {
          const flat = flattenTraitsArr(normTraits(ch));
          return [ch.folder, ch.kind === 'fandom' ? '同人' : '原创', flat.length ? (flat.length + ' 词') : '', ch.prose?.length ? (ch.prose.length + ' 段自然语言') : '', ch.activeOutfitId ? ('穿搭:' + outfitNameOf(ch.activeOutfitId)) : ''].filter(Boolean).join(' · ');
        }}
        onConfirm={(chosen) => api.importCharacters ? api.importCharacters(chosen, view) : Promise.reject(new Error('当前版本暂不支持角色导入'))}
        notify={notify}
      />

      <DataExportDialog<{ id: string; name: string; raw: CharTemplate | SolveCharEntry; desc: string }>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title={view === 'chat' ? '导出当前聊天角色' : '导出全局角色模板'}
        unit="位角色"
        filePrefix={'kami-characters-' + view}
        items={view === 'chat'
          ? s.solveCharacters.map((c) => {
            const v = c.visual || {};
            const nm = String((c.narrative && c.narrative.name) || v.name || c.id);
            const flat = flattenTraitsArr(normTraits(v));
            return {
              id: c.id,
              name: nm,
              raw: c,
              desc: [v.folder, v.kind === 'fandom' ? '同人' : '原创', flat.length ? (flat.length + ' 词') : '', v.prose?.length ? (v.prose.length + ' 段自然语言') : ''].filter(Boolean).join(' · ')
            };
          })
          : s.charTemplates.map((t) => {
            const flat = flattenTraitsArr(normTraits(t));
            return {
              id: t.id,
              name: t.name,
              raw: t,
              desc: [t.folder, t.kind === 'fandom' ? '同人' : '原创', flat.length ? (flat.length + ' 词') : '', t.prose?.length ? (t.prose.length + ' 段自然语言') : ''].filter(Boolean).join(' · ')
            };
          })}
        filteredIds={view === 'chat' ? visibleChatChars.map((c) => c.id) : visibleTplChars.map((t) => t.id)}
        describe={(it) => it.desc}
        buildData={(chosen) => api.exportCharactersData ? api.exportCharactersData(chosen.map((c) => c.raw)) : { format: 'kami-characters-v1', characters: chosen.map((c) => c.raw) }}
        notify={notify}
      />
    </Stack>
  );
}

/* ───────── 子页 4：衣柜（独立衣服串库，一套衣服可给多名角色同时穿戴 + 文件夹） ───────── */
function WardrobeTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const s = api.get();
  const catalog = api.tagCatalog || null;
  const outfitFields = catalog?.outfitFields || OUTFIT_FIELDS_FALLBACK;
  const Plus = ICONS['plus'];
  const Upload = ICONS['upload'];
  const Download = ICONS['download'];
  const [view, setView] = React.useState<'tpl' | 'chat'>('tpl');
  const [tplFolder, setTplFolder] = React.useState<string>(FOLDER_ALL);
  const [chatFolder, setChatFolder] = React.useState<string>(FOLDER_ALL);
  const [quickFolderOpen, setQuickFolderOpen] = React.useState(false);
  const [quickFolderName, setQuickFolderName] = React.useState('');
  const [importOpen, setImportOpen] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [tryOnModel, setTryOnModel] = React.useState<string>('__std__');
  const [editing, setEditing] = React.useState<{
    mode: 'tpl' | 'chat'; id: string; builtin: boolean; name: string; folder: string; parts: OutfitParts; prose: VisualProseSegment[]; uc: string[];
  } | null>(null);
  const allTryOnChars: Array<{ key: string; label: string; data: VisualCharData }> = [
    ...s.solveCharacters.map((c) => ({
      key: 'chat:' + c.id,
      label: '[聊天] ' + String((c.narrative && c.narrative.name) || c.visual?.name || c.id),
      data: { ...(c.visual || {}), id: c.id }
    })),
    ...s.charTemplates.map((t) => ({
      key: 'tpl:' + t.id,
      label: '[全局] ' + t.name,
      data: t
    }))
  ];
  const tryOnOptions = [
    { value: '__std__', label: '通用标准模特' },
    ...allTryOnChars.map((c) => ({ value: c.key, label: c.label }))
  ];
  const pickedModelChar = tryOnModel === '__std__' ? null : (allTryOnChars.find((c) => c.key === tryOnModel)?.data || null);

  const sv = s.solve;
  const chatOutfits = Object.entries(s.solveOutfits || {})
    .filter(([, o]) => !!o && typeof o === 'object')
    .map(([k, o]) => ({ ...o, id: String(k).trim() }))
    .filter((o) => !!o.id);
  const globalOutfits = s.outfitTemplates || [];
  const tplFolders = mergeFolderNames(s.outfitFolders || [], globalOutfits.map((o) => o.folder));
  const chatFolders = mergeFolderNames(s.solveFolders?.outfits || [], chatOutfits.map((o) => o.folder));
  const activeFolder = view === 'tpl' ? tplFolder : chatFolder;
  const setActiveFolder = view === 'tpl' ? setTplFolder : setChatFolder;
  const activeFolders = view === 'tpl' ? tplFolders : chatFolders;
  const hasDismissedBuiltin = (s.dismissedBuiltins || []).some((id) => id.startsWith('builtin-outfit-'));

  React.useEffect(() => {
    if (tplFolder !== FOLDER_ALL && tplFolder !== FOLDER_NONE && !tplFolders.includes(tplFolder)) { setTplFolder(FOLDER_ALL); }
  }, [tplFolder, tplFolders]);
  React.useEffect(() => {
    if (chatFolder !== FOLDER_ALL && chatFolder !== FOLDER_NONE && !chatFolders.includes(chatFolder)) { setChatFolder(FOLDER_ALL); }
  }, [chatFolder, chatFolders]);

  const matchFolder = (f: string | undefined, sel: string): boolean => {
    if (sel === FOLDER_ALL) { return true; }
    const nm = String(f || '').trim();
    return sel === FOLDER_NONE ? !nm : nm === sel;
  };
  const visibleGlobalOutfits = globalOutfits.filter((o) => matchFolder(o.folder, tplFolder));
  const visibleChatOutfits = chatOutfits.filter((o) => matchFolder(o.folder, chatFolder));
  const folderOptionsFor = (list: string[]): Array<{ value: string; label: string }> => [
    { value: FOLDER_NONE, label: '（未分组）' },
    ...list.map((fn) => ({ value: fn, label: fn }))
  ];

  const wearersOf = (outfitId: string): string[] => {
    const oid = String(outfitId || '').trim();
    if (!oid) { return []; }
    const names: string[] = [];
    for (const c of s.solveCharacters) {
      if (String(c.visual?.activeOutfitId || '').trim() === oid) { names.push(String((c.narrative && c.narrative.name) || c.visual?.name || c.id)); }
    }
    for (const t of s.charTemplates) {
      if (String(t.activeOutfitId || '').trim() === oid && !names.includes(t.name)) { names.push(t.name + '（全局）'); }
    }
    return names;
  };
  const runFolderOp = (scope: 'tpl' | 'chat', action: 'create' | 'rename' | 'delete', name: string, nextName?: string): Promise<unknown> => {
    if (!api.manageFolder) { notify('当前版本暂不支持文件夹管理'); return Promise.resolve(); }
    return Promise.resolve(api.manageFolder(scope, 'outfits', action, name, nextName))
      .then((res) => {
        if (action === 'create') { notify('已创建文件夹「' + name + '」'); }
        else if (action === 'rename') { notify('已重命名为「' + (nextName || '') + '」'); }
        else if (action === 'delete') { notify('已删除文件夹（衣服已移回未分组）'); }
        return res;
      })
      .catch((err) => notify('操作失败：' + (err instanceof Error ? err.message : String(err))));
  };

  return (
    <Stack>
      {/* 顶部单行靠边对齐（保证窄屏永远单行且等高） */}
      <div data-k-compact-row="" style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
        <Segmented size="sm" label="衣柜视图" value={view}
          options={[{ value: 'tpl', label: '全局模板(' + globalOutfits.length + ')' }, { value: 'chat', label: '当前聊天(' + chatOutfits.length + ')' }]}
          onValueChange={(v) => setView(v as 'tpl' | 'chat')} />
        <Button size="sm" variant="primary" style={{ flexShrink: 0 }} onClick={() => {
          const presetFolder = activeFolder !== FOLDER_ALL && activeFolder !== FOLDER_NONE ? activeFolder : '';
          setEditing({ mode: view, id: '', builtin: false, name: '', folder: presetFolder, parts: normParts(null), prose: [], uc: [] });
        }}>新建衣服</Button>
      </div>

      {/* 第二行：文件夹筛选条 + 恢复内置 */}
      <FolderBar
        label="衣柜文件夹"
        folders={activeFolders}
        itemFolders={view === 'tpl' ? globalOutfits.map((o) => o.folder) : chatOutfits.map((o) => o.folder)}
        active={activeFolder}
        disabled={view === 'chat' && !sv.ready}
        onSelect={setActiveFolder}
        onCreate={(nm) => runFolderOp(view, 'create', nm)}
        onRename={(from, to) => runFolderOp(view, 'rename', from, to)}
        onDelete={(nm) => runFolderOp(view, 'delete', nm)}
        extraActions={
          <>
            {view === 'tpl' && hasDismissedBuiltin && api.restoreBuiltinTemplates ? (
              <Button size="sm" variant="ghost" onClick={() => { api.restoreBuiltinTemplates?.(); notify('已恢复内置衣服串'); }}>恢复内置</Button>
            ) : null}
            <Button size="sm" disabled={view === 'chat' && !sv.ready} onClick={() => setImportOpen(true)}>
              {Upload ? <Upload width={13} height={13} aria-hidden="true" /> : null} 导入
            </Button>
            <Button size="sm" disabled={(view === 'tpl' ? globalOutfits.length : chatOutfits.length) === 0} onClick={() => setExportOpen(true)}>
              {Download ? <Download width={13} height={13} aria-hidden="true" /> : null} 导出
            </Button>
          </>
        }
      />

      {view === 'chat' && !sv.ready ? (
        <Note>{sv.error || '当前聊天 SOLVE 变量尚未就绪，暂无法保存聊天级数据（可先使用全局模板）'}</Note>
      ) : null}

      {view === 'tpl' ? (
        visibleGlobalOutfits.length ? visibleGlobalOutfits.map((o: OutfitRecord) => {
          const flat = flattenPartsArr(normParts(o));
          const proseList = normProseList(o.prose);
          const wearers = wearersOf(o.id);
          const fName = String(o.folder || '').trim();
          return (
            <CollapseCard key={o.id} persist={false} title={o.name} meta={(fName ? (fName + ' · ') : '') + (o.builtin ? '内置 · ' : '') + flat.length + ' 词' + (proseList.length ? (' · ' + proseList.length + ' 段自然语言') : '') + (wearers.length ? (' · ' + wearers.length + ' 人穿着') : '')}>
              <div style={{ display: 'grid', gap: 8 }}>
                {wearers.length ? (
                  <Row><span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>当前穿着：</span>{wearers.map((w) => <Badge key={w} tone="accent">{w}</Badge>)}</Row>
                ) : null}
                {api.previewKey ? (
                  <PreviewStrip api={api} slotKey={api.previewKey('outfit', o.id, 'global')} label={o.name} notify={notify}
                    beforeControls={
                      <Row nowrap>
                        <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>试穿模特：</span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <Select size="sm" aria-label={o.name + ' 试穿模特'} options={tryOnOptions} value={tryOnModel} onValueChange={setTryOnModel} />
                        </span>
                      </Row>
                    }
                    onGenerate={() => api.generateOutfitPreview ? api.generateOutfitPreview({ scope: 'global', id: o.id, outfit: o, modelChar: pickedModelChar }) : undefined} />
                ) : null}
                <TagChipList tags={flat} catalog={catalog} max={18} />
                <ProsePreviewList segments={proseList} />
                {o.uc.length ? <Note>排除负面：{o.uc.join(', ')}</Note> : null}
                <Row nowrap>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>文件夹：</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label={o.name + ' 文件夹'} options={folderOptionsFor(tplFolders)} value={fName || FOLDER_NONE}
                      onValueChange={(fv) => {
                        const nextF = fv === FOLDER_NONE ? '' : fv;
                        api.upsertOutfitTemplate?.({ ...o, folder: nextF });
                        notify('已移至「' + (nextF || '未分组') + '」');
                      }} />
                  </span>
                </Row>
                <Row>
                  <Button size="sm" variant="primary" disabled={!sv.ready || !api.solveUpsertOutfit} onClick={() => {
                    void api.solveUpsertOutfit?.(o.id, { ...o })
                      ?.then(() => notify('已复制到当前聊天衣柜'))
                      .catch((err) => notify('保存失败：' + (err instanceof Error ? err.message : String(err))));
                  }}>复制到当前聊天</Button>
                  <Button size="sm" onClick={() => setEditing({ mode: 'tpl', id: o.id, builtin: !!o.builtin, name: o.name, folder: fName, parts: normParts(o), prose: normProseList(o.prose), uc: toTagArr(o.uc) })}>编辑</Button>
                  <Button size="sm" variant="danger" onClick={() => { api.deleteOutfitTemplate?.(o.id); notify('已删除衣服串'); }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title={globalOutfits.length ? '该文件夹暂无衣服串' : '暂无全局衣服串'} description={globalOutfits.length ? '可切换其他文件夹，或点击右上角「新建衣服」。' : '点击「恢复内置」可恢复全裸与常用服装，或点击「新建衣服」。'} />
      ) : (
        visibleChatOutfits.length ? visibleChatOutfits.map((o: OutfitRecord) => {
          const flat = flattenPartsArr(normParts(o));
          const proseList = normProseList(o.prose);
          const wearers = wearersOf(o.id);
          const fName = String(o.folder || '').trim();
          return (
            <CollapseCard key={o.id} persist={false} title={o.name} meta={(fName ? (fName + ' · ') : '') + flat.length + ' 词' + (proseList.length ? (' · ' + proseList.length + ' 段自然语言') : '') + (wearers.length ? (' · ' + wearers.length + ' 人穿着') : '')}>
              <div style={{ display: 'grid', gap: 8 }}>
                {wearers.length ? (
                  <Row><span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>当前穿着：</span>{wearers.map((w) => <Badge key={w} tone="accent">{w}</Badge>)}</Row>
                ) : null}
                {api.previewKey ? (
                  <PreviewStrip api={api} slotKey={api.previewKey('outfit', o.id, 'chat')} label={o.name} notify={notify}
                    beforeControls={
                      <Row nowrap>
                        <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>试穿模特：</span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <Select size="sm" aria-label={o.name + ' 试穿模特'} options={tryOnOptions} value={tryOnModel} onValueChange={setTryOnModel} />
                        </span>
                      </Row>
                    }
                    onGenerate={() => api.generateOutfitPreview ? api.generateOutfitPreview({ scope: 'chat', id: o.id, outfit: o, modelChar: pickedModelChar }) : undefined} />
                ) : null}
                <TagChipList tags={flat} catalog={catalog} max={18} />
                <ProsePreviewList segments={proseList} />
                {o.uc.length ? <Note>排除负面：{o.uc.join(', ')}</Note> : null}
                <Row nowrap>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>文件夹：</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label={o.name + ' 文件夹'} options={folderOptionsFor(chatFolders)} value={fName || FOLDER_NONE}
                      onValueChange={(fv) => {
                        const nextF = fv === FOLDER_NONE ? '' : fv;
                        void api.solveUpsertOutfit?.(o.id, { ...o, folder: nextF })
                          ?.then(() => notify('已移至「' + (nextF || '未分组') + '」'))
                          .catch((err) => notify('保存失败：' + (err instanceof Error ? err.message : String(err))));
                      }} />
                  </span>
                </Row>
                <Row>
                  <Button size="sm" onClick={() => setEditing({ mode: 'chat', id: o.id, builtin: false, name: o.name, folder: fName, parts: normParts(o), prose: normProseList(o.prose), uc: toTagArr(o.uc) })}>编辑</Button>
                  <Button size="sm" variant="ghost" onClick={() => { api.upsertOutfitTemplate?.({ ...o, builtin: false }); notify('已存为全局衣服串'); }}>存为全局</Button>
                  <Button size="sm" variant="danger" onClick={() => {
                    const rm = api.solveRemoveOutfit?.(o.id);
                    if (!rm) { notify('当前版本暂不支持删除聊天衣服串'); return; }
                    void rm
                      .then(() => notify('已删除衣服串'))
                      .catch((err) => notify('删除失败：' + (err instanceof Error ? err.message : String(err))));
                  }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title={chatOutfits.length ? '该文件夹暂无衣服串' : '当前聊天暂无专属衣服串'} description={chatOutfits.length ? '可切换其他文件夹，或点击右上角「新建衣服」。' : '全局衣服串可直接给当前聊天角色穿戴，也可新建仅用于本聊天的服装。'} />
      )}

      {editing ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setEditing(null); } }} title={editing.id ? '编辑衣服串' : '新建衣服串'} size="lg"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = editing.name.trim();
              if (!nm) { notify('请填写衣服名称'); return; }
              const rec = { ...(editing.id ? { id: editing.id } : {}), builtin: editing.builtin, name: nm, folder: editing.folder.trim(), parts: editing.parts, prose: normProseList(editing.prose), uc: editing.uc };
              if (editing.mode === 'chat') {
                void api.solveUpsertOutfit?.(editing.id || nm, rec)?.then(() => { setEditing(null); notify('已保存衣服串'); }).catch((e) => notify(String(e)));
              } else {
                api.upsertOutfitTemplate?.(rec);
                setEditing(null); notify('已保存全局衣服串');
              }
            }}>保存</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8, maxHeight: '64dvh', overflowY: 'auto', paddingRight: 2 }}>
            <Grid2>
              <Field label="衣服名称"><TextField size="sm" value={editing.name} placeholder="如 学院制服、居家睡衣" onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
              <Field label="所属文件夹">
                <Row nowrap>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label="所属文件夹"
                      options={folderOptionsFor(mergeFolderNames(editing.mode === 'tpl' ? tplFolders : chatFolders, [editing.folder]))}
                      value={editing.folder || FOLDER_NONE}
                      onValueChange={(fv) => setEditing({ ...editing, folder: fv === FOLDER_NONE ? '' : fv })} />
                  </span>
                  <IconButton size="sm" label="新建文件夹" onClick={() => { setQuickFolderName(''); setQuickFolderOpen(true); }}>
                    {Plus ? <Plus width={14} height={14} /> : '+'}
                  </IconButton>
                </Row>
              </Field>
            </Grid2>
            <Note>
              衣服串不只包含衣物本身：若存在无上衣、下身真空、透视或局部裸露，请在「裸露状态与细节」中补全对应暴露部位标签（如 <code>topless</code>、<code>bare breasts</code>、<code>nipples</code>、<code>no panties</code>），并在负面栏排除未穿衣物。
            </Note>
            {outfitFields.map((f) => (
              <Field key={f.key} label={f.label}>
                <TagCapsuleInput value={editing.parts[f.key] || []}
                  onChange={(next) => setEditing({ ...editing, parts: { ...editing.parts, [f.key]: next } })}
                  catalog={catalog} category={f.category} notify={notify} />
              </Field>
            ))}
            <ProseSegmentEditor value={editing.prose} onChange={(next) => setEditing({ ...editing, prose: next })}
              title="服装自然语言描述段" hint="适合多层叠穿裁剪、不对称披肩与链扣、复合刺绣纹样等复杂服饰结构。段内英文逗号不会拆词，每段可整体调权（勿写英文双引号）。" />
            <Field label="服装专属负面 Tags" hint="例如「全裸」可在此排除 clothes / underwear / shoes 等。">
              <TagCapsuleInput value={editing.uc} onChange={(next) => setEditing({ ...editing, uc: next })} catalog={catalog} category="uc" notify={notify} />
            </Field>
          </div>
        </Dialog>
      ) : null}

      {quickFolderOpen && editing ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setQuickFolderOpen(false); } }} title="新建衣柜文件夹" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setQuickFolderOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = quickFolderName.trim();
              if (!nm) { return; }
              void runFolderOp(editing.mode, 'create', nm).then(() => {
                setEditing((prev) => (prev ? { ...prev, folder: nm } : prev));
                setQuickFolderOpen(false);
              });
            }}>创建并选中</Button>
          </>}>
          <TextField size="sm" aria-label="文件夹名称" placeholder="输入文件夹名称…" value={quickFolderName} onChange={(e) => setQuickFolderName(e.target.value)} />
        </Dialog>
      ) : null}

      <DataImportDialog<OutfitRecord>
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={view === 'chat' ? '导入衣服到当前聊天' : '导入衣服到全局模板'}
        placeholder='{"format":"kami-outfits-v1","outfits":[{"name":"...","parts":{},"uc":[]}]}'
        unit="套衣服"
        parse={(txt) => api.parseOutfitsImport ? api.parseOutfitsImport(txt) : (() => { throw new Error('当前版本暂不支持衣服导入解析'); })()}
        describe={(o) => {
          const flat = flattenPartsArr(normParts(o));
          return [o.folder, flat.length + ' 词', o.prose?.length ? (o.prose.length + ' 段自然语言') : '', o.uc?.length ? ('排除 ' + o.uc.length + ' 词') : ''].filter(Boolean).join(' · ');
        }}
        onConfirm={(chosen) => api.importOutfits ? api.importOutfits(chosen, view) : Promise.reject(new Error('当前版本暂不支持衣服导入'))}
        notify={notify}
      />

      <DataExportDialog<OutfitRecord>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title={view === 'chat' ? '导出当前聊天衣服' : '导出全局衣服模板'}
        unit="套衣服"
        filePrefix={'kami-outfits-' + view}
        items={view === 'tpl' ? globalOutfits : chatOutfits}
        filteredIds={(view === 'tpl' ? visibleGlobalOutfits : visibleChatOutfits).map((o) => o.id)}
        describe={(o) => {
          const flat = flattenPartsArr(normParts(o));
          return [o.folder, flat.length + ' 词', o.prose?.length ? (o.prose.length + ' 段自然语言') : '', o.uc?.length ? ('排除 ' + o.uc.length + ' 词') : ''].filter(Boolean).join(' · ');
        }}
        buildData={(chosen) => api.exportOutfitsData ? api.exportOutfitsData(chosen) : { format: 'kami-outfits-v1', outfits: chosen }}
        notify={notify}
      />
    </Stack>
  );
}

/* ───────── 子页 4：画廊（大图预览 + 好点多选 + 卡片直达收藏） ───────── */
function GalleryTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const db = api.db;
  const [view, setView] = React.useState<'history' | 'albums'>('history');
  const [stats, setStats] = React.useState<ImageDbStats | null>(null);
  const [items, setItems] = React.useState<ImageMetaItem[]>([]);
  const [urls, setUrls] = React.useState<Record<string, string>>({});
  const urlsRef = React.useRef<Record<string, string>>({});
  const [pageLimit, setPageLimit] = React.useState(24);
  const [albums, setAlbums] = React.useState<GalleryItem[]>([]);
  const [activeAlbumId, setActiveAlbumId] = React.useState('');
  const [selectMode, setSelectMode] = React.useState(false);
  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [onlyChat, setOnlyChat] = React.useState(false);
  const [charFilter, setCharFilter] = React.useState('');
  const [newAlbOpen, setNewAlbOpen] = React.useState(false);
  const [newAlbName, setNewAlbName] = React.useState('');
  const [previewId, setPreviewId] = React.useState('');
  const [failedId, setFailedId] = React.useState('');
  const [retry, setRetry] = React.useState(0);
  const request = React.useRef(0);
  const scope = React.useMemo(() => ({ active: false }), [db, onlyChat, charFilter, view, api]);
  const [armedClear, setArmedClear] = React.useState(false);
  const [pickAlbumOpen, setPickAlbumOpen] = React.useState(false);
  const [pendingIds, setPickIds] = React.useState<string[]>([]);

  const Refresh = ICONS['refresh']; const Plus = ICONS['plus'];
  const Left = ICONS['chevron-left']; const Right = ICONS['chevron-right'];
  const FolderPlus = ICONS['folder-plus']; const Download = ICONS['download']; const Star = ICONS['star'];
  const Check = ICONS['check-mark'];

  const reload = React.useCallback(async () => {
    if (!db || !scope.active) { return; }
    const seq = ++request.current;
    const result = await Promise.all([
      db.stats(),
      view === 'albums'
        ? db.listImages({ limit: 0 })
        : db.listImages({ ...(onlyChat ? { chatId: api.currentChatId() } : {}), ...(charFilter ? { charRef: charFilter } : {}), limit: 300 }),
      db.listGalleries()
    ]).catch(() => null);
    if (!scope.active || request.current !== seq) { return; }
    if (!result) { notify('无法读取画廊，请刷新重试'); return; }
    const [st, list, gals] = result;
    const liveIds = new Set(list.items.map((x) => x.id));
    let pruned = false;
    for (const k of Object.keys(urlsRef.current)) {
      if (!liveIds.has(k)) { delete urlsRef.current[k]; pruned = true; }
    }
    if (pruned) { setUrls({ ...urlsRef.current }); }
    setSelected((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => liveIds.has(id))));
    setStats(st); setItems(list.items); setAlbums(gals);
  }, [db, onlyChat, charFilter, view, api, scope]);

  React.useEffect(() => {
    scope.active = true;
    void reload();
    return () => { scope.active = false; };
  }, [reload, scope]);
  React.useEffect(() => { setPageLimit(24); }, [view, activeAlbumId, onlyChat, charFilter]);
  React.useEffect(() => { if (!armedClear) { return; } const t = setTimeout(() => setArmedClear(false), 3500); return () => clearTimeout(t); }, [armedClear]);

  const activeAlbum = albums.find((g) => g.id === activeAlbumId) || null;
  const shownItems = React.useMemo(() => {
    if (view !== 'albums') { return items; }
    if (!activeAlbum) { return []; }
    const byId = new Map(items.map((it) => [it.id, it]));
    return activeAlbum.imageIds.map((id) => byId.get(id)).filter((it): it is ImageMetaItem => !!it);
  }, [items, view, activeAlbum]);
  const shownIds = React.useMemo(() => new Set(shownItems.map((it) => it.id)), [shownItems]);
  const selIds = Object.keys(selected).filter((id) => selected[id] && shownIds.has(id));
  const pickIds = pendingIds.filter((id) => shownIds.has(id));
  const previewIdx = previewId ? shownItems.findIndex((it) => it.id === previewId) : -1;
  const previewImg = shownItems[previewIdx];
  const visibleItems = shownItems.slice(0, pageLimit);
  // 大图可翻到尚未展开的页，只额外取当前这一张。
  const requestedIds = React.useMemo(() => {
    const ids = shownItems.slice(0, pageLimit).map((it) => it.id);
    if (previewImg) { ids.unshift(previewImg.id); }
    return Array.from(new Set(ids));
  }, [shownItems, pageLimit, previewImg]);

  /* 按分页窗口、并发上限 6 懒加载图片 URL，已缓存项直接跳过 */
  React.useEffect(() => {
    if (!db || !requestedIds.length) { return undefined; }
    const missing = requestedIds.filter((id) => id && !urlsRef.current[id]);
    if (!missing.length) { return undefined; }
    let cancelled = false;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(6, missing.length) }, async () => {
      while (!cancelled && cursor < missing.length) {
        const id = missing[cursor++]!;
        const u = await db.ensureImageUrl(id).catch(() => null);
        if (!u && !cancelled && id === previewId) { setFailedId(id); }
        if (u && !cancelled) {
          urlsRef.current[id] = u;
          setUrls((prev) => (prev[id] === u ? prev : { ...prev, [id]: u }));
        }
      }
    });
    void Promise.all(workers);
    return () => { cancelled = true; };
  }, [db, requestedIds, previewId, retry]);

  if (!db) { return <Empty title="图片库未就绪" description="请确认浏览器支持 IndexedDB 并重启工具箱。" />; }
  const showBatchBar = selectMode || selIds.length > 0;

  const toggleSelect = (id: string): void => {
    setSelected((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      if (!next[id]) { delete next[id]; }
      return next;
    });
  };
  const openPickFor = (ids: string[]): void => { setPickIds(ids); setPickAlbumOpen(true); };

  return (
    <Stack>
      {/* 顶部第一行靠边对齐：视图切换 + 张数与大小 */}
      <div data-k-compact-row="" style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
        <Segmented size="sm" label="画廊视图" value={view}
          options={[{ value: 'history', label: '全部历史' }, { value: 'albums', label: '画廊相册(' + albums.length + ')' }]}
          onValueChange={(v) => { if (v === view) { return; } setView(v as 'history' | 'albums'); setArmedClear(false); setItems([]); setSelected({}); setSelectMode(false); setPreviewId(''); }} />
        {stats ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0, whiteSpace: 'nowrap' }}>
            <span>{stats.totalCount} 张 · {fmtBytes(stats.totalBytes)}</span>
            <InfoPopover label="存储明细">
              <div style={{ display: 'grid', gap: 4 }}>
                <p style={{ margin: 0 }}>未收藏缓存（清理时删除）：{stats.cacheCount} 张 / {fmtBytes(stats.cacheBytes)}</p>
                <p style={{ margin: 0 }}>画廊相册（永久保护）：{stats.protectedCount} 张 / {fmtBytes(stats.protectedBytes)}</p>
                {(stats.previewCount ?? 0) > 0 ? (
                  <p style={{ margin: 0 }}>预览图（自动保护）：{stats.previewCount} 张 / {fmtBytes(stats.previewBytes || 0)}</p>
                ) : null}
              </div>
            </InfoPopover>
          </span>
        ) : null}
      </div>

      {/* 顶部第二行靠边对齐：左筛选/相册操作，右工具按钮 */}
      <div data-k-compact-row="" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {view === 'history' ? (
            <>
              <Button size="sm" variant={onlyChat ? 'primary' : 'default'} onClick={() => { setOnlyChat(!onlyChat); setItems([]); setSelected({}); setPreviewId(''); setArmedClear(false); }}>仅当前聊天</Button>
              <span style={{ minWidth: 120 }}>
                <Select size="sm" aria-label="按角色筛选" value={charFilter || '__all__'}
                  options={[
                    { value: '__all__', label: '全部角色' },
                    ...api.get().solveCharacters.map((c) => ({ value: c.id, label: String((c.narrative && c.narrative.name) || (c.visual && c.visual.name) || c.id) }))
                  ]}
                  onValueChange={(v) => { setCharFilter(v === '__all__' ? '' : v); setItems([]); setSelected({}); setPreviewId(''); }} />
              </span>
            </>
          ) : (
            <>
              <Button size="sm" variant="ghost" onClick={() => { setNewAlbName(''); setNewAlbOpen(true); }}>
                {Plus ? <Plus width={13} height={13} aria-hidden="true" /> : '+'} 新建相册
              </Button>
              {activeAlbum ? (
                <Button size="sm" variant="danger" onClick={() => {
                  void db.deleteGallery(activeAlbum.id, { deleteUnusedImages: false }).then(() => { setActiveAlbumId(''); notify('已解散相册（原图保留）'); return reload(); });
                }}>解散相册</Button>
              ) : null}
            </>
          )}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 'auto' }}>
          <Button size="sm" variant={selectMode ? 'primary' : 'default'} onClick={() => {
            if (selectMode) { setSelectMode(false); setSelected({}); } else { setSelectMode(true); }
          }}>{selectMode ? '退出多选' : '多选'}</Button>
          <Button size="sm" variant={armedClear ? 'danger' : 'ghost'} onClick={() => {
            if (!armedClear) { setArmedClear(true); return; }
            setArmedClear(false);
            void db.clearCache().then((r) => { notify('已清理 ' + r.deletedCount + ' 张未收藏缓存，跳过保护 ' + r.skippedProtectedCount + ' 张'); return reload(); });
          }}>{armedClear ? '再点确认' : '清理缓存'}</Button>
          <IconButton size="sm" variant="ghost" label="刷新图片列表" onClick={() => void reload()}>
            {Refresh ? <Refresh width={14} height={14} /> : '刷'}
          </IconButton>
        </div>
      </div>

      {/* 相册胶囊条 */}
      {view === 'albums' && albums.length ? (
        <div data-k-swipe="off" data-k-compact-row="xs" style={{ display: 'flex', alignItems: 'center', gap: 6, overflowX: 'auto', paddingBottom: 2, scrollbarWidth: 'none', touchAction: 'pan-x', WebkitOverflowScrolling: 'touch' }}>
          {albums.map((g) => (
            <Button key={g.id} size="sm" variant={activeAlbumId === g.id ? 'primary' : 'default'} onClick={() => { setActiveAlbumId(g.id); setSelected({}); setPreviewId(''); }}>
              {g.name}（{g.imageIds.length}）
            </Button>
          ))}
        </div>
      ) : null}

      {/* 多选操作条 */}
      {showBatchBar ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, padding: '6px 8px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
          <Badge tone="accent">已选 {selIds.length} 张</Badge>
          <Button size="sm" variant="ghost" onClick={() => {
            if (selIds.length === shownItems.length) { setSelected({}); }
            else {
              const all: Record<string, boolean> = {};
              shownItems.forEach((it) => { all[it.id] = true; });
              setSelected(all);
            }
          }}>{selIds.length === shownItems.length && shownItems.length > 0 ? '清空选择' : '全选'}</Button>
          <Button size="sm" variant="primary" disabled={!selIds.length} onClick={() => openPickFor(selIds)}>
            {FolderPlus ? <FolderPlus width={13} height={13} aria-hidden="true" /> : null} 收入相册
          </Button>
          {view === 'albums' && activeAlbum ? (
            <Button size="sm" disabled={!selIds.length} onClick={() => { void db.removeImagesFromGallery(activeAlbum.id, selIds).then(() => { setSelected({}); notify('已从相册移出'); return reload(); }); }}>移出相册</Button>
          ) : (
            <Button size="sm" variant="danger" disabled={!selIds.length} onClick={() => { void db.deleteImages(selIds).then((r) => { setSelected({}); notify('已删除 ' + r.deletedCount + ' 张（保护跳过 ' + r.skippedProtectedCount + ' 张）'); return reload(); }); }}>删除所选</Button>
          )}
          <Button size="sm" variant="ghost" style={{ marginLeft: 'auto' }} onClick={() => { setSelectMode(false); setSelected({}); }}>完成</Button>
        </div>
      ) : null}

      {/* 图片网格（点击图片放大预览；底部独立操作条放大勾选与收藏热区） */}
      {shownItems.length ? (
        <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(108px, 1fr))', gap: 6 }}>
          {visibleItems.map((it) => {
            const isSel = !!selected[it.id];
            const src = urls[it.id];
            return (
              <div key={it.id} style={{
                position: 'relative', borderRadius: 'var(--k-r-md)', overflow: 'hidden', background: 'var(--k-sunken)',
                aspectRatio: '3 / 4', outline: isSel ? '3px solid var(--k-accent)' : '1px solid var(--k-divider)', outlineOffset: -2,
                cursor: selectMode ? 'pointer' : 'default', contain: 'layout style paint'
              }} onClick={() => { if (selectMode) { toggleSelect(it.id); } }}>
                {src ? (
                  <img src={src} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', cursor: selectMode ? 'pointer' : 'zoom-in' }}
                    onClick={(e) => {
                      if (selectMode) { return; }
                      e.stopPropagation();
                      setFailedId(''); setPreviewId(it.id);
                    }} />
                ) : null}

                {selectMode ? (
                  <span style={{
                    position: 'absolute', left: 6, top: 6, width: 28, height: 28, borderRadius: '50%',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
                    border: '2px solid #fff', background: isSel ? 'var(--k-accent)' : 'rgba(0,0,0,0.45)', color: '#fff'
                  }}>
                    {isSel && Check ? <Check width={16} height={16} /> : null}
                  </span>
                ) : (
                  <div style={{
                    position: 'absolute', left: 0, right: 0, bottom: 0, height: 34, padding: '0 4px',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    background: 'linear-gradient(transparent, rgba(0,0,0,0.62))'
                  }} onClick={(e) => e.stopPropagation()}>
                    <button type="button" aria-label={isSel ? '取消选择' : '选择图片'}
                      onClick={() => { setSelectMode(true); toggleSelect(it.id); }}
                      style={{
                        width: 28, height: 28, borderRadius: 6, border: '1.5px solid rgba(255,255,255,0.75)',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer',
                        background: isSel ? 'var(--k-accent)' : 'rgba(0,0,0,0.35)', color: '#fff'
                      }}>
                      {isSel && Check ? <Check width={14} height={14} /> : null}
                    </button>
                    <button type="button" aria-label={it.inGallery ? (view === 'albums' ? '移出当前相册' : '取消收藏') : '收藏到相册'}
                      onClick={() => {
                        if (!it.inGallery) { openPickFor([it.id]); return; }
                        if (view === 'albums' && activeAlbum) {
                          void db.removeImagesFromGallery(activeAlbum.id, [it.id]).then(() => { notify('已从「' + activeAlbum.name + '」移出'); return reload(); });
                        } else if (db.removeImageFromAllGalleries) {
                          void db.removeImageFromAllGalleries(it.id).then(() => { notify('已取消收藏'); return reload(); });
                        } else {
                          openPickFor([it.id]);
                        }
                      }}
                      style={{
                        width: 28, height: 28, borderRadius: 6, border: 0,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer',
                        background: 'rgba(0,0,0,0.35)', color: it.inGallery ? '#fbbf24' : '#fff'
                      }}>
                      {Star ? <Star width={15} height={15} fill={it.inGallery ? 'currentColor' : 'none'} /> : '★'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {shownItems.length > visibleItems.length ? (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 4 }}>
            <Button size="sm" onClick={() => setPageLimit((n) => n + 24)}>
              加载更多（{visibleItems.length}/{shownItems.length}）
            </Button>
          </div>
        ) : null}
        </>
      ) : <Empty title={view === 'albums' && !activeAlbum ? (albums.length ? '请选择一个相册' : '暂无画廊相册') : '暂无图片记录'} description="生成后的图片与重 roll 历史都会显示在这里。" />}

      {/* 新建相册 */}
      {newAlbOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setNewAlbOpen(false); } }} title="新建画廊相册" size="sm"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setNewAlbOpen(false)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = newAlbName.trim(); if (!nm) { return; }
              void db.createGallery({ name: nm }).then((g) => { setNewAlbOpen(false); setActiveAlbumId(g.id); setSelected({}); notify('已创建相册'); return reload(); });
            }}>创建</Button>
          </>}>
          <TextField size="sm" placeholder="输入相册名称" value={newAlbName} onChange={(e) => setNewAlbName(e.target.value)} />
        </Dialog>
      ) : null}

      {/* 加入相册 */}
      {pickAlbumOpen && pickIds.length > 0 ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setPickAlbumOpen(false); } }} title={'将 ' + pickIds.length + ' 张图片收入相册'} size="sm">
          <div style={{ display: 'grid', gap: 6 }}>
            {albums.map((g) => (
              <Button key={g.id} size="sm" onClick={() => {
                void db.addImagesToGallery(g.id, pickIds).then((r) => {
                  setPickAlbumOpen(false); setSelected({}); setSelectMode(false); notify('已加入「' + g.name + '」（新增 ' + (r?.added || 0) + ' 张）'); return reload();
                });
              }}>{g.name}（{g.imageIds.length}）</Button>
            ))}
            <Row nowrap>
              <span style={{ flex: 1, minWidth: 0 }}><TextField size="sm" placeholder="或输入新相册名…" value={newAlbName} onChange={(e) => setNewAlbName(e.target.value)} /></span>
              <Button size="sm" variant="primary" onClick={() => {
                const nm = newAlbName.trim(); if (!nm) { return; }
                void db.createGallery({ name: nm, imageIds: pickIds }).then((g) => { setNewAlbName(''); setPickAlbumOpen(false); setSelected({}); setSelectMode(false); notify('已新建「' + g.name + '」并收入'); return reload(); });
              }}>新建并收入</Button>
            </Row>
          </div>
        </Dialog>
      ) : null}

      {/* 大图预览 */}
      {previewImg ? (
        <Dialog clean open dismissOnOutsideClick onOpenChange={(o) => { if (!o) { setPreviewId(''); } }}
          title={previewImg.width + '×' + previewImg.height + ' · ' + fmtBytes(previewImg.bytes)} size="lg"
          footer={<>
            {shownItems.length > 1 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
                <IconButton size="sm" variant="ghost" label="上一张" onClick={() => { setFailedId(''); setPreviewId(shownItems[(previewIdx - 1 + shownItems.length) % shownItems.length]!.id); }}>
                  {Left ? <Left width={14} height={14} /> : '<'}
                </IconButton>
                <span>{(previewIdx + 1) + '/' + shownItems.length}</span>
                <IconButton size="sm" variant="ghost" label="下一张" onClick={() => { setFailedId(''); setPreviewId(shownItems[(previewIdx + 1) % shownItems.length]!.id); }}>
                  {Right ? <Right width={14} height={14} /> : '>'}
                </IconButton>
              </span>
            ) : null}
            <Button size="sm" onClick={() => openPickFor([previewImg.id])}>{FolderPlus ? <FolderPlus width={14} height={14} aria-hidden="true" /> : null} 收藏</Button>
            <Button size="sm" onClick={() => void db.download(previewImg.id)}>{Download ? <Download width={14} height={14} aria-hidden="true" /> : null} 下载</Button>
            <Button size="sm" variant="danger" disabled={!urls[previewImg.id] || failedId === previewImg.id} onClick={() => {
              void db.deleteImages([previewImg.id]).then((r) => {
                if (r.skippedProtectedCount) { notify('该图受画廊相册保护，请先移出相册'); } else { setPreviewId(''); notify('已删除'); void reload(); }
              });
            }}>删除</Button>
            <Button size="sm" variant="ghost" onClick={() => setPreviewId('')}>关闭</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8 }}>
            {failedId === previewImg.id ? <Button onClick={() => {
              delete urlsRef.current[previewImg.id]; setUrls({ ...urlsRef.current }); setFailedId(''); setRetry((x) => x + 1);
            }}>图片加载失败，点击重试</Button> : urls[previewImg.id] ? <img key={previewImg.id} src={urls[previewImg.id]} onError={() => setFailedId(previewImg.id)} alt={'预览第 ' + (previewIdx + 1) + ' 张'} style={{ width: '100%', maxHeight: '64dvh', objectFit: 'contain', borderRadius: 'var(--k-r-md)' }} /> : <span role="status">正在加载图片…</span>}
            {previewImg.promptSnapshot ? (
              <Note>
                {[
                  previewImg.title ? ('「' + previewImg.title + '」') : '',
                  String(previewImg.promptSnapshot.model || ''),
                  'Seed ' + String(previewImg.promptSnapshot.seed ?? ''),
                  'Steps ' + String(previewImg.promptSnapshot.steps ?? ''),
                  'CFG ' + String(previewImg.promptSnapshot.scale ?? ''),
                  previewImg.promptSnapshot.cfgRescale !== undefined ? ('Rescale ' + String(previewImg.promptSnapshot.cfgRescale)) : '',
                  previewImg.promptSnapshot.noiseSchedule ? String(previewImg.promptSnapshot.noiseSchedule) : '',
                  previewImg.promptSnapshot.varietyBoost ? 'Variety+' : '',
                  Number(previewImg.promptSnapshot.vibeCount) > 0 ? ('Vibe×' + String(previewImg.promptSnapshot.vibeCount)) : ''
                ].filter(Boolean).join(' · ')}
              </Note>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </Stack>
  );
}

export interface ImagePanelProps {
  api: ImageGenBridge;
  notify: (msg: string) => void;
  subTab?: string;
  onSubTabChange?: (s: string) => void;
  onJumpPostProc: () => void;
}

export function ImagePanel({ api, notify, subTab: sub0, onSubTabChange, onJumpPostProc }: ImagePanelProps): React.JSX.Element {
  const norm = (v?: string): string => (!v || v === 'api') ? 'overview' : v;
  const [sub, setSubState] = React.useState(norm(sub0));
  React.useEffect(() => { if (sub0) { setSubState(norm(sub0)); } }, [sub0]);
  const setSub = (v: string): void => { setSubState(v); if (onSubTabChange) { onSubTabChange(v); } };
  return (
    <Tabs label="生图" mode="scroll" value={sub} onValueChange={setSub} items={[
      { value: 'overview', label: '概览', content: <OverviewTab api={api} notify={notify} onJumpPostProc={onJumpPostProc} onSub={setSub} /> },
      { value: 'artist', label: '画师', content: <ArtistTab api={api} notify={notify} /> },
      { value: 'characters', label: '角色', content: <CharactersTab api={api} notify={notify} /> },
      { value: 'wardrobe', label: '衣柜', content: <WardrobeTab api={api} notify={notify} /> },
      { value: 'gallery', label: '画廊', content: <GalleryTab api={api} notify={notify} /> }
    ]} />
  );
}
