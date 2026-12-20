/**
 * 工具箱「生图」页签：四个子页（概览 / 画师 / 衣柜 / 画廊）。
 * - 概览顶部为「接口与并发」（支持自动拉取站点模型，配置与密钥存本机，导入新预设不丢失）
 * - 所有分区可折叠且跨刷新/重导记住展开状态；选项均配有简洁说明或注释弹窗
 * - 画师串导入改用原生 label+input 监听（规避跨 document 合成事件失效）并支持直接粘贴 JSON
 * - 画廊支持多选大热区、卡片直达收藏/相册按钮，以及保留点击大图预览
 */
import * as React from 'react';
import {
  Badge, Button, CollapseCard, Dialog, Empty, Field, IconButton, InfoPopover, Segmented, Select, SettingRow,
  Slider, Switch, Tabs, TextArea, TextField, ICONS, useHostWindow
} from '../ds';
import { FandomCharPickerDialog, TagCapsuleInput, TagChipList } from './tag-picker';
import type {
  ArtistPreset, CharTemplate, GalleryItem, ImageDbStats, ImageGenBridge, ImageMetaItem, NaiConnection, NaiSampling, NaiVibeItem,
  OutfitParts, OutfitRecord, VisualCharData, VisualTraits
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
    <label style={{
      position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
      minHeight: 'calc(var(--k-control-h) - 6px)', padding: '0 var(--k-space-3)', borderRadius: 'var(--k-r-md)',
      background: bg, color: fg, border: 'var(--k-border-w) solid ' + bd,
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
    api.setLinkedPostProc(next);
  };
  const confirmDisableText2Img = (): void => {
    api.disablePresetText2Img();
    api.setLinkedPostProc(true);
    setConflictOpen(false);
    notify('已关闭预设「文生图」并开启二次处理插图');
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
                      options={modelOptions.map((m) => ({ value: m.id, label: m.label }))}
                      value={modelOptions.some((m) => m.id === cur.model) ? cur.model : ''}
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
            <SettingRow label="允许并发请求" description="官方接口建议关闭（串行防 429）；支持并发的中转可开启"
              control={<Switch size="sm" checked={s.concurrencyEnabled} onCheckedChange={(v) => api.configure({ concurrencyEnabled: v })} />} />
            {s.concurrencyEnabled ? (
              <SettingRow label={'并发上限：' + s.maxConcurrency} control={<span style={{ width: 140 }}><Slider aria-label="并发上限" min={1} max={6} step={1} value={s.maxConcurrency} onValueChange={(v) => api.configure({ maxConcurrency: v })} /></span>} />
            ) : null}
            <SettingRow label="请求最小间隔（毫秒）" description="两次生图请求之间的最短等待时间"
              control={<span style={{ width: 96 }}><NumField value={s.minIntervalMs} label="请求最小间隔" min={0} max={10000} step={100} onCommit={(v) => { if (v !== undefined) { api.configure({ minIntervalMs: v }); } }} /></span>} />
            <SettingRow label="WebP 压缩存储" description="存入浏览器的图片自动转为 90% 质量 WebP 以节省空间"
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
          <SettingRow label="渲染生图组件" description="在聊天消息中渲染插图按钮与卡片，关闭后收起组件、不改动原文"
            control={<Switch size="sm" checked={s.enabled} onCheckedChange={(v) => api.configure({ enabled: v })} />} />
          <SettingRow label="识别包裹符号" description="默认 image###...###，发送主模型与复制正文时自动剥离"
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
          <SettingRow label="最新楼层自动生图" description="仅最新回复首次出现插图位且无历史图时自动排队"
            control={<Switch size="sm" checked={s.autoGenerateLatest} onCheckedChange={(v) => api.configure({ autoGenerateLatest: v })} />} />
          <SettingRow label="自动套用角色衣柜" description="生成时按角色名自动补全外貌与当前服装标签"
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
          <SettingRow label="允许模型自选尺寸" description="识别标签中的 size:宽x高 或 portrait / landscape / square"
            control={<Switch size="sm" checked={s.allowModelSize} onCheckedChange={(v) => api.configure({ allowModelSize: v })} />} />
          <SettingRow label="锁定 1MP 免费上限" description="自动 64 像素对齐并限制总像素 ≤ 1,048,576，防止误扣 Anlas"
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
          <Row nowrap>
            <span style={{ flex: 1, minWidth: 0 }}>
              <Select size="sm" aria-label="选择画师串预设"
                options={[{ value: '__none__', label: '（不使用画师串）' }, ...filtered.map((p) => ({ value: p.id, label: p.name + (p.vibes?.length ? ' · 氛围' + p.vibes.length : '') }))]}
                value={s.activeArtistPresetId || '__none__'}
                onValueChange={(v) => api.configure({ activeArtistPresetId: v === '__none__' ? '' : v })} />
            </span>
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
          </Row>
          {s.artistPresets.length > 6 ? (
            <TextField size="sm" placeholder="按名称筛选…" aria-label="筛选画师串" value={search} onChange={(e) => setSearch(e.target.value)} />
          ) : null}

          {cur ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <Row nowrap>
                <span style={{ flex: 1, minWidth: 0 }}><TextCommit value={cur.name} label="预设名称" onCommit={(v) => patchCur({ name: v || '未命名预设' })} /></span>
                <Button size="sm" variant="ghost" onClick={() => {
                  const copy = api.upsertArtistPreset({ ...cur, id: '', name: cur.name + ' 副本' });
                  if (copy) { api.configure({ activeArtistPresetId: copy.id }); notify('已复制预设'); }
                }}>复制</Button>
                <IconButton size="sm" label="删除预设" onClick={() => { api.deleteArtistPreset(cur.id); notify('已删除预设'); }}>
                  {Trash ? <Trash width={14} height={14} /> : '删'}
                </IconButton>
              </Row>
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
                  <SettingRow label="启用氛围转移" description="把参考图特征向量传给 NovelAI，迁移笔触、色调与光影"
                    control={<Switch size="sm" checked={s.vibesEnabled} onCheckedChange={(v) => api.configure({ vibesEnabled: v })} />} />
                  <SettingRow label="随画师串切换" description="切换画师串预设时自动套用其绑定的氛围图"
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
                  <SettingRow label={'编码信息提取度：' + vibeInfo.toFixed(2)} description="越高保留越接近原图的线条与细节，越低仅取氛围色调"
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
            <SettingRow label="Variety Boost" description="增强构图与表情多样性（V4 及以上支持）"
              control={<Switch size="sm" checked={gs.varietyBoost} onCheckedChange={(v) => api.configure({ globalSampling: { varietyBoost: v } })} />} />
          )}
          {fam === 'v5' ? (
            <SettingRow label="透明背景" description="仅 V5 模型支持"
              control={<Switch size="sm" checked={gs.transparent} onCheckedChange={(v) => api.configure({ globalSampling: { transparent: v } })} />} />
          ) : null}
          <SettingRow label="Decrisper" description="在高 CFG 下减少色彩过饱和与失真"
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
  { key: 'extra', label: '其他服装细节', category: 'clothAcc' }
];

function toTagArr(v: unknown): string[] {
  if (Array.isArray(v)) { return v.map((x) => String(x || '').trim()).filter(Boolean); }
  if (typeof v === 'string') { return v.split(/[,，\n]+/).map((x) => x.trim()).filter(Boolean); }
  return [];
}
function normTraits(raw?: VisualCharData | null): VisualTraits {
  const out: VisualTraits = {};
  const src = raw?.traits && typeof raw.traits === 'object' ? raw.traits : {};
  let hasAny = false;
  for (const f of TRAIT_FIELDS_FALLBACK) {
    out[f.key] = toTagArr(src[f.key]);
    if (out[f.key]!.length) { hasAny = true; }
  }
  if (!hasAny && raw?.base) { out['extra'] = toTagArr(raw.base); }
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

/* ───────── 子页 3：角色库（原创 / 同人 + 结构化视觉特征 + 绑定共享衣柜） ───────── */
function CharactersTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const s = api.get();
  const catalog = api.tagCatalog || null;
  const traitFields = catalog?.traitFields || TRAIT_FIELDS_FALLBACK;
  const [view, setView] = React.useState<'chat' | 'tpl'>('chat');
  const [fandomOpen, setFandomOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<{
    mode: 'chat' | 'tpl'; id: string; builtin: boolean;
    kind: 'oc' | 'fandom'; name: string; aliases: string; nameTag: string; copyright: string; useDefaultOutfit: boolean;
    traits: VisualTraits; activeOutfitId: string; addTags: string[]; removeTags: string[];
    defaultUc: string[]; role: string; appearanceText: string; personality: string;
  } | null>(null);

  const sv = s.solve;
  const globalOutfits = s.outfitTemplates || [];
  const chatOutfitsObj = s.solveOutfits || {};
  const allOutfitOptions: Array<{ value: string; label: string }> = [
    { value: '', label: '不指定衣服串' },
    ...Object.values(chatOutfitsObj).map((o) => ({ value: o.id, label: '[聊天] ' + o.name })),
    ...globalOutfits.filter((o) => !chatOutfitsObj[o.id]).map((o) => ({ value: o.id, label: (o.builtin ? '[内置] ' : '[全局] ') + o.name }))
  ];
  const outfitNameOf = (oid?: string): string => {
    if (!oid) { return '未指定'; }
    return chatOutfitsObj[oid]?.name || globalOutfits.find((o) => o.id === oid)?.name || oid;
  };
  const hasDismissedBuiltin = (s.dismissedBuiltins || []).some((id) => id.startsWith('builtin-faceless'));

  const openNew = (): void => {
    setEditing({
      mode: view, id: '', builtin: false, kind: 'oc', name: '', aliases: '', nameTag: '', copyright: '', useDefaultOutfit: false,
      traits: normTraits(null), activeOutfitId: '', addTags: [], removeTags: [], defaultUc: [], role: '', appearanceText: '', personality: ''
    });
  };
  const openEdit = (mode: 'chat' | 'tpl', id: string, v: VisualCharData, n?: Record<string, unknown> | null): void => {
    setEditing({
      mode, id, builtin: !!v.builtin, kind: v.kind === 'fandom' ? 'fandom' : 'oc',
      name: String((n && n.name) || v.name || id), aliases: (v.aliases || []).join(', '),
      nameTag: v.nameTag || '', copyright: v.copyright || '', useDefaultOutfit: !!v.useDefaultOutfit,
      traits: normTraits(v), activeOutfitId: v.activeOutfitId || '',
      addTags: toTagArr(v.outfitOverride?.add), removeTags: toTagArr(v.outfitOverride?.remove),
      defaultUc: toTagArr(v.defaultUc),
      role: String((n && n.role) || v.role || ''), appearanceText: String((n && n.appearanceText) || v.appearanceText || ''),
      personality: String((n && n.personality) || v.personality || '')
    });
  };

  return (
    <Stack>
      {/* 顶部单行靠边对齐：左切页，右新建 */}
      <div style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
        <Segmented size="sm" label="角色库视图" value={view}
          options={[{ value: 'chat', label: '当前聊天（' + s.solveCharacters.length + '）' }, { value: 'tpl', label: '全局模板（' + s.charTemplates.length + '）' }]}
          onValueChange={(v) => setView(v as 'chat' | 'tpl')} />
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {view === 'tpl' && hasDismissedBuiltin && api.restoreBuiltinTemplates ? (
            <Button size="sm" variant="ghost" onClick={() => { api.restoreBuiltinTemplates?.(); notify('已恢复内置角色与衣服串'); }}>恢复内置</Button>
          ) : null}
          {view === 'tpl' ? (
            <FilePickButton onFile={async (f) => {
              try { notify('已导入 ' + api.importTspCharacters(await readFileText(f)) + ' 位角色模板'); }
              catch (err) { notify('导入失败：' + (err instanceof Error ? err.message : String(err))); }
            }}>导入</FilePickButton>
          ) : null}
          <Button size="sm" variant="primary" onClick={openNew}>新建角色</Button>
        </div>
      </div>

      {view === 'chat' ? (
        s.solveCharacters.length ? s.solveCharacters.map((c) => {
          const nm = String((c.narrative && c.narrative.name) || (c.visual && c.visual.name) || c.id);
          const v = c.visual || {};
          const n = c.narrative || {};
          const traits = normTraits(v);
          const flat = flattenTraitsArr(traits);
          return (
            <CollapseCard key={c.id} persist={false} title={nm} meta={(v.kind === 'fandom' ? '同人' : '原创') + (v.useDefaultOutfit ? ' · 原作常服' : (' · ' + outfitNameOf(v.activeOutfitId)))}>
              <div style={{ display: 'grid', gap: 8 }}>
                <Row>
                  <Badge tone={v.kind === 'fandom' ? 'info' : 'neutral'}>{v.kind === 'fandom' ? '同人角色' : '原创角色'}</Badge>
                  {v.copyright ? <Badge>{v.copyright}</Badge> : null}
                  {v.nameTag ? <Badge tone="accent">{v.nameTag}</Badge> : null}
                </Row>
                {flat.length ? <TagChipList tags={flat} catalog={catalog} max={12} /> : <Note>暂无视觉特征标签</Note>}
                <Row nowrap>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>当前穿搭：</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label={nm + ' 当前穿搭'} options={allOutfitOptions} value={v.activeOutfitId || ''}
                      onValueChange={(oid) => {
                        const nextVis = { ...v, activeOutfitId: oid, useDefaultOutfit: false };
                        void api.solveUpsertChar(c.id, n, nextVis).then(() => notify('已为「' + nm + '」换装：' + outfitNameOf(oid)));
                      }} />
                  </span>
                </Row>
                {n.appearanceText || n.role ? <Note>叙事设定：{String(n.appearanceText || n.role)}</Note> : null}
                <Row>
                  <Button size="sm" onClick={() => openEdit('chat', c.id, v, n)}>编辑</Button>
                  <Button size="sm" variant="ghost" onClick={() => {
                    api.upsertCharTemplate({ ...v, name: nm, role: String(n.role || ''), appearanceText: String(n.appearanceText || ''), personality: String(n.personality || '') });
                    notify('已存为全局角色');
                  }}>存为全局</Button>
                  <Button size="sm" variant="danger" onClick={() => { void api.solveRemoveChar(c.id).then(() => notify('已删除角色')); }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title="当前聊天暂无角色" description="可点击右上角「新建角色」，或从「全局模板」带入预设角色（如无脸男）。" />
      ) : (
        s.charTemplates.length ? s.charTemplates.map((t: CharTemplate) => {
          const traits = normTraits(t);
          const flat = flattenTraitsArr(traits);
          return (
            <CollapseCard key={t.id} persist={false} title={t.name} meta={(t.builtin ? '内置 · ' : '') + (t.kind === 'fandom' ? '同人' : '原创') + ' · ' + outfitNameOf(t.activeOutfitId)}>
              <div style={{ display: 'grid', gap: 8 }}>
                <Row>
                  {t.builtin ? <Badge tone="accent">预设内置</Badge> : null}
                  <Badge tone={t.kind === 'fandom' ? 'info' : 'neutral'}>{t.kind === 'fandom' ? '同人角色' : '原创角色'}</Badge>
                  {t.copyright ? <Badge>{t.copyright}</Badge> : null}
                  {t.nameTag ? <Badge>{t.nameTag}</Badge> : null}
                </Row>
                {flat.length ? <TagChipList tags={flat} catalog={catalog} max={14} /> : <Note>暂无视觉特征标签</Note>}
                <Row nowrap>
                  <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0 }}>默认穿搭：</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <Select size="sm" aria-label={t.name + ' 默认穿搭'} options={allOutfitOptions} value={t.activeOutfitId || ''}
                      onValueChange={(oid) => { api.upsertCharTemplate({ ...t, activeOutfitId: oid, useDefaultOutfit: false }); notify('已切换默认穿搭：' + outfitNameOf(oid)); }} />
                  </span>
                </Row>
                {t.appearanceText ? <Note>{t.appearanceText}</Note> : null}
                <Row>
                  <Button size="sm" variant="primary" disabled={!sv.ready} onClick={() => {
                    void api.solveUpsertChar(t.id, { name: t.name, role: t.role || '', appearanceText: t.appearanceText || '', personality: t.personality || '' }, { ...t })
                      .then(() => notify('已带入当前聊天'));
                  }}>带入当前聊天</Button>
                  <Button size="sm" onClick={() => openEdit('tpl', t.id, t)}>编辑</Button>
                  <Button size="sm" variant="danger" onClick={() => { api.deleteCharTemplate(t.id); notify('已删除角色模板'); }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title="暂无全局角色模板" description="保存常驻角色（如无脸男）或点击「恢复内置」重新生成预设自带角色。" />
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
                builtin: editing.builtin, kind: editing.kind, name: nm, aliases,
                nameTag: editing.nameTag.trim(), copyright: editing.copyright.trim(),
                useDefaultOutfit: editing.useDefaultOutfit,
                traits: editing.traits, activeOutfitId: editing.activeOutfitId,
                outfitOverride: { add: editing.addTags, remove: editing.removeTags },
                defaultUc: editing.defaultUc, base: '', wardrobe: '', outfits: {}
              };
              const narr = { name: nm, role: editing.role.trim(), appearanceText: editing.appearanceText.trim(), personality: editing.personality.trim() };
              if (editing.mode === 'chat') {
                void api.solveUpsertChar(editing.id || nm, narr, vis as Record<string, unknown>).then(() => { setEditing(null); notify('已保存角色'); }).catch((e) => notify(String(e)));
              } else {
                api.upsertCharTemplate({ ...(editing.id ? { id: editing.id } : {}), ...vis, ...narr });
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
                <SettingRow label="默认穿原作常服" description="开启时不强行套用衣柜服装，由 NAI 按角色自身形象出图"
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
              <Field label="默认负面 Tags">
                <TagCapsuleInput value={editing.defaultUc} onChange={(next) => setEditing({ ...editing, defaultUc: next })} catalog={catalog} category="uc" notify={notify} />
              </Field>
              <Field label="叙事描述（给主模型，不含生图标签）">
                <AreaField rows={2} value={editing.appearanceText} label="叙事描述" onCommit={(v) => setEditing({ ...editing, appearanceText: v })} />
              </Field>
            </div>
          </div>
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
            appearanceText: editing.appearanceText || ch.notes || ''
          });
          notify('已填入同人角色「' + (ch.zh || ch.tag) + '」');
        }} />
    </Stack>
  );
}

/* ───────── 子页 4：衣柜（独立衣服串库，一套衣服可给多名角色同时穿戴） ───────── */
function WardrobeTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const s = api.get();
  const catalog = api.tagCatalog || null;
  const outfitFields = catalog?.outfitFields || OUTFIT_FIELDS_FALLBACK;
  const [view, setView] = React.useState<'tpl' | 'chat'>('tpl');
  const [editing, setEditing] = React.useState<{
    mode: 'tpl' | 'chat'; id: string; builtin: boolean; name: string; parts: OutfitParts; uc: string[];
  } | null>(null);

  const sv = s.solve;
  const chatOutfits = Object.values(s.solveOutfits || {});
  const globalOutfits = s.outfitTemplates || [];
  const hasDismissedBuiltin = (s.dismissedBuiltins || []).some((id) => id.startsWith('builtin-outfit-'));

  const wearersOf = (outfitId: string): string[] => {
    const names: string[] = [];
    for (const c of s.solveCharacters) {
      if (c.visual?.activeOutfitId === outfitId) { names.push(String((c.narrative && c.narrative.name) || c.visual?.name || c.id)); }
    }
    for (const t of s.charTemplates) {
      if (t.activeOutfitId === outfitId && !names.includes(t.name)) { names.push(t.name + '（全局）'); }
    }
    return names;
  };

  return (
    <Stack>
      {/* 顶部单行靠边对齐 */}
      <div style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
        <Segmented size="sm" label="衣柜视图" value={view}
          options={[{ value: 'tpl', label: '全局模板（' + globalOutfits.length + '）' }, { value: 'chat', label: '当前聊天（' + chatOutfits.length + '）' }]}
          onValueChange={(v) => setView(v as 'tpl' | 'chat')} />
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {view === 'tpl' && hasDismissedBuiltin && api.restoreBuiltinTemplates ? (
            <Button size="sm" variant="ghost" onClick={() => { api.restoreBuiltinTemplates?.(); notify('已恢复内置衣服串'); }}>恢复内置</Button>
          ) : null}
          <Button size="sm" variant="primary" onClick={() => setEditing({ mode: view, id: '', builtin: false, name: '', parts: normParts(null), uc: [] })}>新建衣服</Button>
        </div>
      </div>

      {view === 'tpl' ? (
        globalOutfits.length ? globalOutfits.map((o: OutfitRecord) => {
          const flat = flattenPartsArr(normParts(o));
          const wearers = wearersOf(o.id);
          return (
            <CollapseCard key={o.id} persist={false} title={o.name} meta={(o.builtin ? '内置 · ' : '') + flat.length + ' 词' + (wearers.length ? (' · ' + wearers.length + ' 人穿着') : '')}>
              <div style={{ display: 'grid', gap: 8 }}>
                {wearers.length ? (
                  <Row><span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>当前穿着：</span>{wearers.map((w) => <Badge key={w} tone="accent">{w}</Badge>)}</Row>
                ) : null}
                <TagChipList tags={flat} catalog={catalog} max={18} />
                {o.uc.length ? <Note>排除负面：{o.uc.join(', ')}</Note> : null}
                <Row>
                  <Button size="sm" variant="primary" disabled={!sv.ready || !api.solveUpsertOutfit} onClick={() => {
                    void api.solveUpsertOutfit?.(o.id, { ...o })?.then(() => notify('已复制到当前聊天衣柜'));
                  }}>复制到当前聊天</Button>
                  <Button size="sm" onClick={() => setEditing({ mode: 'tpl', id: o.id, builtin: !!o.builtin, name: o.name, parts: normParts(o), uc: toTagArr(o.uc) })}>编辑</Button>
                  <Button size="sm" variant="danger" onClick={() => { api.deleteOutfitTemplate?.(o.id); notify('已删除衣服串'); }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title="暂无全局衣服串" description="点击「恢复内置」可恢复全裸与常用服装，或点击「新建衣服」。" />
      ) : (
        chatOutfits.length ? chatOutfits.map((o: OutfitRecord) => {
          const flat = flattenPartsArr(normParts(o));
          const wearers = wearersOf(o.id);
          return (
            <CollapseCard key={o.id} persist={false} title={o.name} meta={flat.length + ' 词' + (wearers.length ? (' · ' + wearers.length + ' 人穿着') : '')}>
              <div style={{ display: 'grid', gap: 8 }}>
                {wearers.length ? (
                  <Row><span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>当前穿着：</span>{wearers.map((w) => <Badge key={w} tone="accent">{w}</Badge>)}</Row>
                ) : null}
                <TagChipList tags={flat} catalog={catalog} max={18} />
                {o.uc.length ? <Note>排除负面：{o.uc.join(', ')}</Note> : null}
                <Row>
                  <Button size="sm" onClick={() => setEditing({ mode: 'chat', id: o.id, builtin: false, name: o.name, parts: normParts(o), uc: toTagArr(o.uc) })}>编辑</Button>
                  <Button size="sm" variant="ghost" onClick={() => { api.upsertOutfitTemplate?.({ ...o, builtin: false }); notify('已存为全局衣服串'); }}>存为全局</Button>
                  <Button size="sm" variant="danger" onClick={() => { void api.solveRemoveOutfit?.(o.id)?.then(() => notify('已删除衣服串')); }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title="当前聊天暂无专属衣服串" description="全局衣服串可直接给当前聊天角色穿戴，也可新建仅用于本聊天的服装。" />
      )}

      {editing ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setEditing(null); } }} title={editing.id ? '编辑衣服串' : '新建衣服串'} size="lg"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>取消</Button>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = editing.name.trim();
              if (!nm) { notify('请填写衣服名称'); return; }
              const rec = { ...(editing.id ? { id: editing.id } : {}), builtin: editing.builtin, name: nm, parts: editing.parts, uc: editing.uc };
              if (editing.mode === 'chat') {
                void api.solveUpsertOutfit?.(editing.id || nm, rec)?.then(() => { setEditing(null); notify('已保存衣服串'); }).catch((e) => notify(String(e)));
              } else {
                api.upsertOutfitTemplate?.(rec);
                setEditing(null); notify('已保存全局衣服串');
              }
            }}>保存</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8, maxHeight: '64dvh', overflowY: 'auto', paddingRight: 2 }}>
            <Field label="衣服名称"><TextField size="sm" value={editing.name} placeholder="如 学院制服、居家睡衣" onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            {outfitFields.map((f) => (
              <Field key={f.key} label={f.label}>
                <TagCapsuleInput value={editing.parts[f.key] || []}
                  onChange={(next) => setEditing({ ...editing, parts: { ...editing.parts, [f.key]: next } })}
                  catalog={catalog} category={f.category} notify={notify} />
              </Field>
            ))}
            <Field label="服装专属负面 Tags" hint="例如「全裸」可在此排除 clothes / underwear / shoes 等。">
              <TagCapsuleInput value={editing.uc} onChange={(next) => setEditing({ ...editing, uc: next })} catalog={catalog} category="uc" notify={notify} />
            </Field>
          </div>
        </Dialog>
      ) : null}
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
  const [newAlbOpen, setNewAlbOpen] = React.useState(false);
  const [newAlbName, setNewAlbName] = React.useState('');
  const [previewIdx, setPreviewIdx] = React.useState<number>(-1);
  const [armedClear, setArmedClear] = React.useState(false);
  const [pickAlbumOpen, setPickAlbumOpen] = React.useState(false);
  const [pickIds, setPickIds] = React.useState<string[]>([]);

  const Refresh = ICONS['refresh']; const Plus = ICONS['plus'];
  const Left = ICONS['chevron-left']; const Right = ICONS['chevron-right'];
  const FolderPlus = ICONS['folder-plus']; const Download = ICONS['download']; const Star = ICONS['star'];
  const Check = ICONS['check-mark'];

  const reload = React.useCallback(async () => {
    if (!db) { return; }
    const [st, list, gals] = await Promise.all([
      db.stats(),
      db.listImages({ ...(onlyChat ? { chatId: api.currentChatId() } : {}), limit: 300 }),
      db.listGalleries()
    ]);
    setStats(st); setItems(list.items); setAlbums(gals);
  }, [db, onlyChat, api]);

  React.useEffect(() => { void reload(); }, [reload]);
  React.useEffect(() => { setPageLimit(24); }, [view, activeAlbumId, onlyChat]);
  React.useEffect(() => { if (!armedClear) { return; } const t = setTimeout(() => setArmedClear(false), 3500); return () => clearTimeout(t); }, [armedClear]);

  const activeAlbum = albums.find((g) => g.id === activeAlbumId) || null;
  const shownItems = view === 'albums'
    ? (activeAlbum ? activeAlbum.imageIds.map((id) => items.find((x) => x.id === id)).filter((x): x is ImageMetaItem => !!x) : [])
    : items;
  const visibleItems = shownItems.slice(0, pageLimit);
  const visibleIdsKey = visibleItems.map((it) => it.id).join('|');

  /* 按分页窗口、并发上限 6 懒加载图片 URL，已缓存项直接跳过 */
  React.useEffect(() => {
    if (!db || !visibleIdsKey) { return undefined; }
    const missing = visibleIdsKey.split('|').filter((id) => id && !urlsRef.current[id]);
    if (!missing.length) { return undefined; }
    let cancelled = false;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(6, missing.length) }, async () => {
      while (!cancelled && cursor < missing.length) {
        const id = missing[cursor++]!;
        const u = await db.ensureImageUrl(id);
        if (u && !cancelled) {
          urlsRef.current[id] = u;
          setUrls((prev) => (prev[id] === u ? prev : { ...prev, [id]: u }));
        }
      }
    });
    void Promise.all(workers);
    return () => { cancelled = true; };
  }, [db, visibleIdsKey]);

  if (!db) { return <Empty title="图片库未就绪" description="请确认浏览器支持 IndexedDB 并重启工具箱。" />; }
  const selIds = Object.keys(selected).filter((id) => selected[id]);
  const previewImg = previewIdx >= 0 && previewIdx < shownItems.length ? shownItems[previewIdx]! : null;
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
      <div style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, minWidth: 0 }}>
        <Segmented size="sm" label="画廊视图" value={view}
          options={[{ value: 'history', label: '全部历史' }, { value: 'albums', label: '画廊相册（' + albums.length + '）' }]}
          onValueChange={(v) => { setView(v as 'history' | 'albums'); setSelected({}); setSelectMode(false); setPreviewIdx(-1); }} />
        {stats ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', flexShrink: 0, whiteSpace: 'nowrap' }}>
            <span>{stats.totalCount} 张 · {fmtBytes(stats.totalBytes)}</span>
            <InfoPopover label="存储明细">
              <div style={{ display: 'grid', gap: 4 }}>
                <p style={{ margin: 0 }}>未收藏缓存（清理时删除）：{stats.cacheCount} 张 / {fmtBytes(stats.cacheBytes)}</p>
                <p style={{ margin: 0 }}>画廊相册（永久保护）：{stats.protectedCount} 张 / {fmtBytes(stats.protectedBytes)}</p>
              </div>
            </InfoPopover>
          </span>
        ) : null}
      </div>

      {/* 顶部第二行靠边对齐：左筛选/相册操作，右工具按钮 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {view === 'history' ? (
            <Button size="sm" variant={onlyChat ? 'primary' : 'default'} onClick={() => setOnlyChat(!onlyChat)}>仅当前聊天</Button>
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
          {albums.map((g) => (
            <Button key={g.id} size="sm" variant={activeAlbumId === g.id ? 'primary' : 'default'} onClick={() => { setActiveAlbumId(g.id); setSelected({}); setPreviewIdx(-1); }}>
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
          {visibleItems.map((it, idx) => {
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
                      setPreviewIdx(idx);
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
              void db.createGallery({ name: nm }).then((g) => { setNewAlbOpen(false); setActiveAlbumId(g.id); notify('已创建相册'); return reload(); });
            }}>创建</Button>
          </>}>
          <TextField size="sm" placeholder="输入相册名称" value={newAlbName} onChange={(e) => setNewAlbName(e.target.value)} />
        </Dialog>
      ) : null}

      {/* 加入相册 */}
      {pickAlbumOpen ? (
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
        <Dialog clean open onOpenChange={(o) => { if (!o) { setPreviewIdx(-1); } }}
          title={previewImg.width + '×' + previewImg.height + ' · ' + fmtBytes(previewImg.bytes)} size="lg"
          footer={<>
            {shownItems.length > 1 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
                <IconButton size="sm" variant="ghost" label="上一张" onClick={() => setPreviewIdx((previewIdx - 1 + shownItems.length) % shownItems.length)}>
                  {Left ? <Left width={14} height={14} /> : '<'}
                </IconButton>
                <span>{(previewIdx + 1) + '/' + shownItems.length}</span>
                <IconButton size="sm" variant="ghost" label="下一张" onClick={() => setPreviewIdx((previewIdx + 1) % shownItems.length)}>
                  {Right ? <Right width={14} height={14} /> : '>'}
                </IconButton>
              </span>
            ) : null}
            <Button size="sm" onClick={() => openPickFor([previewImg.id])}>{FolderPlus ? <FolderPlus width={14} height={14} aria-hidden="true" /> : null} 收藏</Button>
            <Button size="sm" onClick={() => void db.download(previewImg.id)}>{Download ? <Download width={14} height={14} aria-hidden="true" /> : null} 下载</Button>
            <Button size="sm" variant="danger" onClick={() => {
              void db.deleteImages([previewImg.id]).then((r) => {
                if (r.skippedProtectedCount) { notify('该图受画廊相册保护，请先移出相册'); } else { setPreviewIdx(-1); notify('已删除'); void reload(); }
              });
            }}>删除</Button>
            <Button size="sm" variant="ghost" onClick={() => setPreviewIdx(-1)}>关闭</Button>
          </>}>
          <div style={{ display: 'grid', gap: 8 }}>
            {urls[previewImg.id] ? <img src={urls[previewImg.id]} alt="" style={{ width: '100%', maxHeight: '64dvh', objectFit: 'contain', borderRadius: 'var(--k-r-md)' }} /> : null}
            {previewImg.promptSnapshot ? (
              <Note>{String(previewImg.promptSnapshot.model || '')} · Seed {String(previewImg.promptSnapshot.seed ?? '')} · Steps {String(previewImg.promptSnapshot.steps ?? '')} · CFG {String(previewImg.promptSnapshot.scale ?? '')}</Note>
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
