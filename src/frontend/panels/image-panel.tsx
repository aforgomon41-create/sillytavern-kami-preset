/**
 * 工具箱「生图」页签（NovelAI 官渠/中转 + 全功能 Vibe Transfer + RBQ/TSP 画师串 + SOLVE 角色库/衣柜 + 全重roll历史与多相册画廊）。
 * 五个清爽子页避免长表单墙：概览 / 画师 / 衣柜 / 画廊 / 接口。
 */
import * as React from 'react';
import {
  Badge, Button, CollapseCard, Dialog, Empty, Field, IconButton, InfoPopover, Segmented, Select, SettingRow, SettingSection,
  Slider, Switch, Tabs, TextArea, TextField, ICONS
} from '../ds';
import type {
  ArtistPreset, CharTemplate, GalleryItem, ImageDbStats, ImageGenBridge, ImageMetaItem, NaiConnection, NaiSampling, NaiVibeItem
} from './toolbox-types';

const Row = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>
);
const Stack = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--k-gap-section)' }}>{children}</div>
);
const Grid2 = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 'var(--k-gap-group)' }}>{children}</div>
);
const Note = ({ children, tone }: { children: React.ReactNode; tone?: 'danger' | 'warning' }): React.JSX.Element => (
  <p style={{ color: tone ? 'var(--k-' + tone + ')' : 'var(--k-on-muted)', fontSize: 'var(--k-fs-sm)', margin: 0 }}>{children}</p>
);
const info = (label: string, text: string): React.JSX.Element => <InfoPopover label={'关于「' + label + '」'}><p>{text}</p></InfoPopover>;

function fmtBytes(n: number): string {
  if (!n || n <= 0) { return '0 KB'; }
  if (n < 1024 * 1024) { return (n / 1024).toFixed(0) + ' KB'; }
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}
function dlJson(name: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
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
    const c = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n));
    onCommit(c);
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

/* ───────── 子页 1：概览 ───────── */
function OverviewTab({ api, onJumpPostProc, onSub }: { api: ImageGenBridge; onJumpPostProc: () => void; onSub: (s: string) => void }): React.JSX.Element {
  const s = api.get();
  const fam = s.summary.family;
  const External = ICONS['external-link'];
  const gs = s.globalSampling;
  const activeSizeId = api.sizePresets.find((p) => p.width === s.presetWidth && p.height === s.presetHeight)?.id || 'custom';
  return (
    <Stack>
      {/* 紧凑状态仪表盘 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 8 }}>
        <div style={{ padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
          <Note>当前渠道</Note><strong style={{ fontSize: 'var(--k-fs-sm)' }}>{s.summary.connName}</strong>
          <div><Badge tone="accent">{fam.toUpperCase()}</Badge></div>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)', cursor: 'pointer' }} onClick={() => onSub('artist')}>
          <Note>当前画师串</Note><strong style={{ fontSize: 'var(--k-fs-sm)' }}>{s.summary.artistName}</strong>
          <div><Badge>{s.artistPresets.length} 套预设</Badge></div>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
          <Note>生图队列</Note><strong style={{ fontSize: 'var(--k-fs-sm)' }}>{s.queue.active > 0 ? ('生成中 ' + s.queue.active) : '空闲'}{s.queue.pending > 0 ? (' · 排队 ' + s.queue.pending) : ''}</strong>
          <div><Badge>{s.concurrencyEnabled ? ('并发上限 ' + s.queue.limit) : '串行防限流'}</Badge></div>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)', cursor: 'pointer' }} onClick={() => onSub('wardrobe')}>
          <Note>SOLVE 衣柜</Note><strong style={{ fontSize: 'var(--k-fs-sm)' }}>{s.solve.ready ? (s.solve.characterCount + ' 位角色') : '未连接'}</strong>
          <div><Badge tone={s.solve.ready ? 'success' : 'warning'}>{s.solve.ready ? '已就绪' : '可离线降级'}</Badge></div>
        </div>
      </div>

      {/* 核心开关与触发来源（双来源共存） */}
      <SettingSection title="渲染与触发来源" aside={info('触发来源', '生图脚本只管识别与生图。包裹符号与二次处理插图可以同时开启、互不互斥。')}>
        <SettingRow label="启用消息内生图组件" description="关闭后聊天中的插图组件全部收起，不改动消息原文"
          control={<Switch checked={s.enabled} onCheckedChange={(v) => api.configure({ enabled: v })} />} />
        <SettingRow label="识别包裹符号" description="默认 image###...###（发送主模型与复制正文时自动剥离）"
          control={<Switch checked={s.wrapperEnabled} onCheckedChange={(v) => api.configure({ wrapperEnabled: v })} />} />
        {s.wrapperEnabled ? (
          <Grid2>
            <Field label="起始符号"><TextCommit value={s.openDelim} label="起始符号" onCommit={(v) => { if (v.trim()) { api.configure({ openDelim: v }); } }} /></Field>
            <Field label="结束符号"><TextCommit value={s.closeDelim} label="结束符号" onCommit={(v) => { if (v.trim()) { api.configure({ closeDelim: v }); } }} /></Field>
          </Grid2>
        ) : null}
        <SettingRow label="联动二次处理插图" description="与「二次处理 → 智能插图」实时同步为同一个开关"
          control={<Row><Button size="sm" variant="ghost" onClick={onJumpPostProc}>前往二次处理 {External ? <External width={13} height={13} aria-hidden="true" /> : null}</Button><Switch checked={s.linkedPostProc} onCheckedChange={(v) => api.setLinkedPostProc(v)} /></Row>} />
        <SettingRow label="最新楼层自动生图" description="仅在最新回复首次出现插图位且无历史图时自动排队，刷新聊天绝不重画"
          control={<Switch checked={s.autoGenerateLatest} onCheckedChange={(v) => api.configure({ autoGenerateLatest: v })} />} />
        <SettingRow label="自动挂载角色衣柜" description="生成时自动按角色名匹配 SOLVE 视觉档案与当前衣柜"
          control={<Switch checked={s.useWardrobe} onCheckedChange={(v) => api.configure({ useWardrobe: v })} />} />
      </SettingSection>

      {/* 图片尺寸 */}
      <SettingSection title="图片尺寸与免费额度护栏">
        <Row>
          {api.sizePresets.map((p) => (
            <Button key={p.id} size="sm" variant={activeSizeId === p.id ? 'primary' : 'default'}
              onClick={() => api.configure({ presetWidth: p.width, presetHeight: p.height })}>{p.label}</Button>
          ))}
        </Row>
        <Grid2>
          <Field label="预设宽度（64 倍数）"><NumField value={s.presetWidth} label="预设宽度" min={64} max={4096} step={64} onCommit={(v) => { if (v) { api.configure({ presetWidth: v }); } }} /></Field>
          <Field label="预设高度（64 倍数）"><NumField value={s.presetHeight} label="预设高度" min={64} max={4096} step={64} onCommit={(v) => { if (v) { api.configure({ presetHeight: v }); } }} /></Field>
        </Grid2>
        <SettingRow label="允许模型自选大小" description="识别 tags 中的 size:832x1216 或 portrait/landscape/square"
          control={<Switch checked={s.allowModelSize} onCheckedChange={(v) => api.configure({ allowModelSize: v })} />} />
        <SettingRow label="锁定 1MP 免费上限" description="自动将宽高吸附到 64 倍数且总像素 ≤ 1,048,576，防止误扣 Anlas"
          control={<Switch checked={s.lockOpus1Mp} onCheckedChange={(v) => api.configure({ lockOpus1Mp: v })} />} />
      </SettingSection>

      {/* 全局采样参数 */}
      <CollapseCard title="全局采样参数（画师串未覆盖时生效）" meta={fam.toUpperCase()} defaultOpen>
        <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
          <Grid2>
            <Field label="采样器 (Sampler)">
              <Select options={api.samplers} value={gs.sampler} onValueChange={(v) => api.configure({ globalSampling: { sampler: v } })} />
            </Field>
            <Field label="噪声调度 (Schedule)">
              <Select options={api.schedules} value={gs.noiseSchedule} onValueChange={(v) => api.configure({ globalSampling: { noiseSchedule: v } })} />
            </Field>
            <Field label="步数 (Steps)"><NumField value={gs.steps} label="全局步数" min={1} max={50} onCommit={(v) => { if (v !== undefined) { api.configure({ globalSampling: { steps: v } }); } }} /></Field>
            <Field label="引导强度 (CFG Scale)"><NumField value={gs.scale} label="全局 CFG" min={0} max={20} step={0.5} onCommit={(v) => { if (v !== undefined) { api.configure({ globalSampling: { scale: v } }); } }} /></Field>
            <Field label="CFG Rescale"><NumField value={gs.cfgRescale} label="CFG Rescale" min={0} max={1} step={0.05} onCommit={(v) => { if (v !== undefined) { api.configure({ globalSampling: { cfgRescale: v } }); } }} /></Field>
            <Field label="固定 Seed（-1 随机）"><NumField value={gs.seed} label="全局 Seed" min={-1} onCommit={(v) => { if (v !== undefined) { api.configure({ globalSampling: { seed: v } }); } }} /></Field>
          </Grid2>
          {fam === 'v3' ? (
            <Row>
              <SettingRow label="SMEA" control={<Switch size="sm" checked={gs.smea} onCheckedChange={(v) => api.configure({ globalSampling: { smea: v } })} />} />
              <SettingRow label="SMEA DYN" control={<Switch size="sm" checked={gs.smeaDyn} onCheckedChange={(v) => api.configure({ globalSampling: { smeaDyn: v } })} />} />
            </Row>
          ) : (
            <SettingRow label="Variety Boost（多样性增强）" control={<Switch size="sm" checked={gs.varietyBoost} onCheckedChange={(v) => api.configure({ globalSampling: { varietyBoost: v } })} />} />
          )}
          {fam === 'v5' ? (
            <SettingRow label="透明背景（仅 V5）" control={<Switch size="sm" checked={gs.transparent} onCheckedChange={(v) => api.configure({ globalSampling: { transparent: v } })} />} />
          ) : null}
          <SettingRow label="Decrisper" control={<Switch size="sm" checked={gs.decrisper} onCheckedChange={(v) => api.configure({ globalSampling: { decrisper: v } })} />} />
        </div>
      </CollapseCard>
    </Stack>
  );
}

/* ───────── 子页 2：画师串 & 氛围转移 ───────── */
function ArtistTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const s = api.get();
  const [search, setSearch] = React.useState('');
  const [importItems, setImportItems] = React.useState<ArtistPreset[] | null>(null);
  const [importPicked, setImportPicked] = React.useState<Record<string, boolean>>({});
  const [exportOpen, setExportOpen] = React.useState(false);
  const [exportPicked, setExportPicked] = React.useState<Record<string, boolean>>({});
  const [encoding, setEncoding] = React.useState(false);
  const [vibeInfo, setVibeInfo] = React.useState(1);
  const importRef = React.useRef<HTMLInputElement>(null);
  const vibeFileRef = React.useRef<HTMLInputElement>(null);
  const vibeImgRef = React.useRef<HTMLInputElement>(null);

  const filtered = s.artistPresets.filter((p) => !search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase()));
  const cur = s.artistPresets.find((p) => p.id === s.activeArtistPresetId) || null;
  const ovCount = cur ? api.countOverrides(cur.params) : 0;
  const fam = s.summary.family;
  const Trash = ICONS['trash']; const Plus = ICONS['plus']; const Download = ICONS['download']; const Upload = ICONS['upload'];

  const patchCur = (patch: Partial<ArtistPreset>): void => {
    if (!cur) { return; }
    api.upsertArtistPreset({ ...cur, ...patch });
  };
  const patchOv = (key: keyof NaiSampling, val: unknown): void => {
    if (!cur) { return; }
    const next = { ...(cur.params || {}) } as Record<string, unknown>;
    if (val === undefined || val === '') { delete next[key]; } else { next[key] = val; }
    patchCur({ params: next as Partial<NaiSampling> });
  };

  return (
    <Stack>
      <CollapseCard title="全局兜底正负面词" meta="所有预设共用">
        <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
          <Field label="全局前置（质量词等）"><AreaField rows={2} value={s.globalPrompts.prefix} label="全局前置" onCommit={(v) => api.configure({ globalPrompts: { prefix: v } })} /></Field>
          <Field label="全局后置"><AreaField rows={2} value={s.globalPrompts.suffix} label="全局后置" onCommit={(v) => api.configure({ globalPrompts: { suffix: v } })} /></Field>
          <Field label="全局负面"><AreaField rows={3} value={s.globalPrompts.negative} label="全局负面" onCommit={(v) => api.configure({ globalPrompts: { negative: v } })} /></Field>
        </div>
      </CollapseCard>

      <SettingSection title="画师串预设（RBQ / TSP 互通）"
        aside={<Row>
          <Button size="sm" onClick={() => importRef.current?.click()}>{Upload ? <Upload width={13} height={13} aria-hidden="true" /> : null} 导入</Button>
          <Button size="sm" disabled={!s.artistPresets.length} onClick={() => {
            const init: Record<string, boolean> = {};
            s.artistPresets.forEach((p) => { init[p.id] = true; });
            setExportPicked(init); setExportOpen(true);
          }}>{Download ? <Download width={13} height={13} aria-hidden="true" /> : null} 导出</Button>
          <Button size="sm" variant="primary" onClick={() => {
            const created = api.upsertArtistPreset({ name: '画师串 ' + (s.artistPresets.length + 1), positive: '', positiveSuffix: '', negative: '', vibes: [], params: {} });
            if (created) { api.configure({ activeArtistPresetId: created.id }); }
          }}>{Plus ? <Plus width={13} height={13} aria-hidden="true" /> : null} 新建</Button>
        </Row>}>
        <input ref={importRef} type="file" accept=".json,application/json,text/plain" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = ''; if (!f) { return; }
          try {
            const items = api.parseArtistPresetsImport(await f.text());
            const init: Record<string, boolean> = {};
            items.forEach((p) => { init[p.id] = true; });
            setImportPicked(init); setImportItems(items);
          } catch (err) { notify('导入失败：' + (err instanceof Error ? err.message : String(err))); }
        }} />
        <Row>
          <span style={{ flex: '1 1 160px', minWidth: 0 }}>
            <TextField size="sm" placeholder="搜索预设名…" aria-label="搜索画师串预设" value={search} onChange={(e) => setSearch(e.target.value)} />
          </span>
          <span style={{ flex: '2 1 200px', minWidth: 0 }}>
            <Select options={[{ value: '__none__', label: '（不使用画师串）' }, ...filtered.map((p) => ({ value: p.id, label: p.name + (p.vibes?.length ? ' · 氛围' + p.vibes.length : '') }))]}
              value={s.activeArtistPresetId || '__none__'} onValueChange={(v) => api.configure({ activeArtistPresetId: v === '__none__' ? '' : v })} />
          </span>
        </Row>

        {cur ? (
          <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
            <Row>
              <span style={{ flex: '1 1 180px', minWidth: 0 }}><TextCommit value={cur.name} label="预设名称" onCommit={(v) => patchCur({ name: v || '未命名预设' })} /></span>
              <Button size="sm" variant="ghost" onClick={() => {
                const copy = api.upsertArtistPreset({ ...cur, id: '', name: cur.name + ' 副本' });
                if (copy) { api.configure({ activeArtistPresetId: copy.id }); notify('已复制预设'); }
              }}>复制</Button>
              <Button size="sm" variant="danger" onClick={() => { api.deleteArtistPreset(cur.id); notify('已删除预设'); }}>{Trash ? <Trash width={13} height={13} aria-hidden="true" /> : null} 删除</Button>
            </Row>
            <Field label="前置正面 / 画师串"><AreaField rows={3} value={cur.positive} label="前置画师串" placeholder="例如：0.8::artist:xxx ::, 0.5::artist:yyy ::" onCommit={(v) => patchCur({ positive: v })} /></Field>
            <Field label="后置正面补丁"><AreaField rows={2} value={cur.positiveSuffix} label="后置正面" onCommit={(v) => patchCur({ positiveSuffix: v })} /></Field>
            <Field label="预设负面提示词"><AreaField rows={2} value={cur.negative} label="预设负面" onCommit={(v) => patchCur({ negative: v })} /></Field>

            {/* 预设覆盖采样参数（留空继承全局） */}
            <CollapseCard title="本预设覆盖采样参数（优先级高于全局，留空继承）" meta={ovCount ? ('已覆盖 ' + ovCount + ' 项') : '全部继承全局'}>
              <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
                <Grid2>
                  <Field label="步数 Steps"><NumField allowEmpty placeholder={String(s.globalSampling.steps)} value={cur.params.steps} label="覆盖步数" min={1} max={50} onCommit={(v) => patchOv('steps', v)} /></Field>
                  <Field label="引导 CFG Scale"><NumField allowEmpty placeholder={String(s.globalSampling.scale)} value={cur.params.scale} label="覆盖 CFG" min={0} max={20} step={0.5} onCommit={(v) => patchOv('scale', v)} /></Field>
                  <Field label="CFG Rescale"><NumField allowEmpty placeholder={String(s.globalSampling.cfgRescale)} value={cur.params.cfgRescale} label="覆盖 Rescale" min={0} max={1} step={0.05} onCommit={(v) => patchOv('cfgRescale', v)} /></Field>
                  <Field label="采样器">
                    <Select options={[{ value: '__inherit__', label: '继承全局（' + s.globalSampling.sampler + '）' }, ...api.samplers]}
                      value={cur.params.sampler || '__inherit__'} onValueChange={(v) => patchOv('sampler', v === '__inherit__' ? undefined : v)} />
                  </Field>
                  <Field label="噪声调度">
                    <Select options={[{ value: '__inherit__', label: '继承全局（' + s.globalSampling.noiseSchedule + '）' }, ...api.schedules]}
                      value={cur.params.noiseSchedule || '__inherit__'} onValueChange={(v) => patchOv('noiseSchedule', v === '__inherit__' ? undefined : v)} />
                  </Field>
                  <Field label="Variety Boost">
                    <Select options={[{ value: '__inherit__', label: '继承全局' }, { value: 'on', label: '强制开启' }, { value: 'off', label: '强制关闭' }]}
                      value={cur.params.varietyBoost === undefined ? '__inherit__' : cur.params.varietyBoost ? 'on' : 'off'}
                      onValueChange={(v) => patchOv('varietyBoost', v === '__inherit__' ? undefined : v === 'on')} />
                  </Field>
                </Grid2>
                {fam === 'v5' ? (
                  <Field label="透明背景（V5）">
                    <Select options={[{ value: '__inherit__', label: '继承全局' }, { value: 'on', label: '开启' }, { value: 'off', label: '关闭' }]}
                      value={cur.params.transparent === undefined ? '__inherit__' : cur.params.transparent ? 'on' : 'off'}
                      onValueChange={(v) => patchOv('transparent', v === '__inherit__' ? undefined : v === 'on')} />
                  </Field>
                ) : null}
                <div><Button size="sm" variant="ghost" disabled={!ovCount} onClick={() => patchCur({ params: {} })}>清空全部覆盖（恢复继承全局）</Button></div>
              </div>
            </CollapseCard>

            {/* 全功能氛围转移 Vibe Transfer */}
            <CollapseCard title={'氛围转移 Vibe Transfer（' + (cur.vibes?.length || 0) + '/6）'} meta={s.vibesEnabled ? '已启用' : '已关闭'}
              defaultOpen={(cur.vibes?.length || 0) > 0}>
              <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
                <SettingRow label="启用氛围转移" description="把参考图特征向量传给 NAI，迁移笔触、色调与光影氛围"
                  control={<Switch size="sm" checked={s.vibesEnabled} onCheckedChange={(v) => api.configure({ vibesEnabled: v })} />} />
                <SettingRow label="随画师串自动切换" control={<Switch size="sm" checked={s.followPresetVibes} onCheckedChange={(v) => api.configure({ followPresetVibes: v })} />} />
                <Row>
                  <Button size="sm" onClick={() => vibeFileRef.current?.click()}>导入 .naiv4vibe</Button>
                  <Button size="sm" variant="primary" busy={encoding} disabled={encoding || (cur.vibes?.length || 0) >= 6} onClick={() => vibeImgRef.current?.click()}>
                    上传原图编码（官渠 2 Anlas/张）
                  </Button>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
                    信息提取度 <span style={{ width: 90 }}><Slider aria-label="信息提取度" min={0.05} max={1} step={0.05} value={vibeInfo} onValueChange={setVibeInfo} /></span> {vibeInfo.toFixed(2)}
                  </span>
                </Row>
                <input ref={vibeFileRef} type="file" accept=".naiv4vibe,.json,application/json" hidden onChange={async (e) => {
                  const f = e.target.files?.[0]; e.target.value = ''; if (!f || !cur) { return; }
                  try {
                    const vb = api.parseNaiv4VibeFile(await f.text());
                    if (vb) { patchCur({ vibes: [...(cur.vibes || []), vb].slice(0, 6) }); notify('已导入氛围：' + (vb.name || '未命名')); }
                  } catch (err) { notify('氛围导入失败：' + (err instanceof Error ? err.message : String(err))); }
                }} />
                <input ref={vibeImgRef} type="file" accept="image/*" hidden onChange={async (e) => {
                  const f = e.target.files?.[0]; e.target.value = ''; if (!f || !cur) { return; }
                  setEncoding(true);
                  try {
                    await api.encodeVibeImage(cur.id, f, vibeInfo);
                    notify('已编码并绑定氛围图');
                  } catch (err) { notify(err instanceof Error ? err.message : String(err)); }
                  finally { setEncoding(false); }
                }} />
                {(cur.vibes || []).length ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {(cur.vibes || []).map((vb: NaiVibeItem, vi: number) => (
                      <div key={vb.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 8, borderRadius: 'var(--k-r-md)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                        {vb.thumbnail ? <img src={vb.thumbnail} alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 'var(--k-r-sm)' }} /> : null}
                        <div style={{ flex: '1 1 160px', minWidth: 0, display: 'grid', gap: 4 }}>
                          <Row>
                            <strong style={{ fontSize: 'var(--k-fs-sm)' }}>{vb.name || ('氛围 #' + (vi + 1))}</strong>
                            <Badge>{vb.tensor ? '已编码' : '无特征'}</Badge>
                            <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>提取 {vb.info.toFixed(2)}</span>
                          </Row>
                          <Row>
                            <span style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>强度 {vb.strength.toFixed(2)}</span>
                            <span style={{ flex: '1 1 110px', minWidth: 80 }}>
                              <Slider aria-label="氛围强度" min={0} max={1} step={0.05} value={vb.strength} onValueChange={(val) => {
                                const next = (cur.vibes || []).slice();
                                next[vi] = { ...vb, strength: val };
                                patchCur({ vibes: next });
                              }} />
                            </span>
                          </Row>
                        </div>
                        <Row>
                          <Switch size="sm" checked={vb.enabled !== false} onCheckedChange={(val) => {
                            const next = (cur.vibes || []).slice();
                            next[vi] = { ...vb, enabled: val };
                            patchCur({ vibes: next });
                          }} />
                          <Button size="sm" variant="ghost" disabled={!vb.tensor} onClick={() => {
                            try { dlJson((vb.name || 'vibe') + '.naiv4vibe', api.exportNaiv4VibeFile(vb)); }
                            catch (err) { notify(err instanceof Error ? err.message : String(err)); }
                          }}>导出</Button>
                          <Button size="sm" variant="danger" onClick={() => {
                            patchCur({ vibes: (cur.vibes || []).filter((x) => x.id !== vb.id) });
                          }}>删</Button>
                        </Row>
                      </div>
                    ))}
                  </div>
                ) : <Note>尚未绑定氛围图。可导入社区 .naiv4vibe 文件，或上传原图在线编码。</Note>}
              </div>
            </CollapseCard>
          </div>
        ) : <Empty title="尚未选择画师串" description="点右上角「新建」或「导入」RBQ / TSP 预设 JSON 即可使用。" />}
      </SettingSection>

      {/* 选择性导入弹窗 */}
      {importItems ? (
        <Dialog open onOpenChange={(o) => { if (!o) { setImportItems(null); } }} title={'选择要导入的画师串（' + importItems.length + ' 条）'} size="md"
          footer={<>
            <Button variant="ghost" onClick={() => setImportItems(null)}>取消</Button>
            <Button variant="primary" onClick={() => {
              const chosen = importItems.filter((p) => importPicked[p.id]);
              if (!chosen.length) { notify('未选择任何预设'); return; }
              const n = api.importArtistPresets(chosen);
              setImportItems(null); notify('已导入 ' + n + ' 套画师串预设');
            }}>导入选中项</Button>
          </>}>
          <div style={{ display: 'grid', gap: 6, maxHeight: '50vh', overflowY: 'auto' }}>
            {importItems.map((p) => (
              <SettingRow key={p.id} label={p.name} description={(p.positive || '').slice(0, 60) || '（无前置词）'}
                control={<Switch size="sm" checked={!!importPicked[p.id]} onCheckedChange={(v) => setImportPicked({ ...importPicked, [p.id]: v })} />} />
            ))}
          </div>
        </Dialog>
      ) : null}

      {/* 选择性导出弹窗 */}
      {exportOpen ? (
        <Dialog open onOpenChange={(o) => { if (!o) { setExportOpen(false); } }} title="选择要导出的画师串（RBQ/TSP 兼容）" size="md"
          footer={<>
            <Button variant="ghost" onClick={() => setExportOpen(false)}>取消</Button>
            <Button variant="primary" onClick={() => {
              const chosen = s.artistPresets.filter((p) => exportPicked[p.id]);
              if (!chosen.length) { notify('未选择任何预设'); return; }
              dlJson('kami-artist-presets-' + new Date().toISOString().slice(0, 10) + '.json', api.exportArtistPresets(chosen));
              setExportOpen(false); notify('已导出 ' + chosen.length + ' 套画师串预设');
            }}>导出选中项</Button>
          </>}>
          <div style={{ display: 'grid', gap: 6, maxHeight: '50vh', overflowY: 'auto' }}>
            {s.artistPresets.map((p) => (
              <SettingRow key={p.id} label={p.name} description={(p.vibes?.length ? ('含 ' + p.vibes.length + ' 个氛围 · ') : '') + (api.countOverrides(p.params) ? '含采样覆盖' : '无采样覆盖')}
                control={<Switch size="sm" checked={!!exportPicked[p.id]} onCheckedChange={(v) => setExportPicked({ ...exportPicked, [p.id]: v })} />} />
            ))}
          </div>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── 子页 3：角色库与衣柜（SOLVE 双域实时 + 全局模板） ───────── */
function WardrobeTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const s = api.get();
  const [view, setView] = React.useState<'chat' | 'tpl'>('chat');
  const [editing, setEditing] = React.useState<{ mode: 'chat' | 'tpl'; id: string; name: string; nameTag: string; base: string; wardrobe: string; defaultUc: string; aliases: string; role: string; appearanceText: string; personality: string } | null>(null);
  const tspRef = React.useRef<HTMLInputElement>(null);
  const sv = s.solve;

  return (
    <Stack>
      <SettingSection title="SOLVE 微内核状态" badge={<Badge tone={sv.ready ? 'success' : 'warning'}>{sv.ready ? '已连接' : sv.phase}</Badge>}
        aside={<Button size="sm" onClick={() => { void api.solveConnect().then((ok) => notify(ok ? 'SOLVE 已连接' : '连接失败，可先用全局模板')); }}>重连内核</Button>}>
        <Note>
          {sv.ready
            ? ('命名空间 kami 已就绪（' + sv.mode + ' · ' + (sv.version || 'v1') + '）。角色数据按双域隔离：叙事域给主模型，视觉与衣柜域仅给生图和二次处理。')
            : ('SOLVE 暂不可用（' + (sv.error || '离线') + '）。包裹符号生图与全局角色模板仍可正常使用。')}
        </Note>
      </SettingSection>

      <Row>
        <Segmented label="角色库视图" value={view} options={[{ value: 'chat', label: '当前聊天（' + s.solveCharacters.length + '）' }, { value: 'tpl', label: '全局模板（' + s.charTemplates.length + '）' }]}
          onValueChange={(v) => setView(v as 'chat' | 'tpl')} />
        <Button size="sm" variant="primary" onClick={() => setEditing({ mode: view, id: '', name: '', nameTag: '', base: '', wardrobe: '', defaultUc: '', aliases: '', role: '', appearanceText: '', personality: '' })}>新建角色</Button>
        {view === 'tpl' ? <Button size="sm" onClick={() => tspRef.current?.click()}>导入 TSP 角色</Button> : null}
        <input ref={tspRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = ''; if (!f) { return; }
          try { notify('已导入 ' + api.importTspCharacters(await f.text()) + ' 位角色模板'); }
          catch (err) { notify('导入失败：' + (err instanceof Error ? err.message : String(err))); }
        }} />
      </Row>

      {view === 'chat' ? (
        s.solveCharacters.length ? s.solveCharacters.map((c) => {
          const nm = String((c.narrative && c.narrative.name) || (c.visual && c.visual.name) || c.id);
          const v = c.visual || {};
          const n = c.narrative || {};
          return (
            <CollapseCard key={c.id} title={nm} meta={c.id}>
              <div style={{ display: 'grid', gap: 8 }}>
                <div><Badge tone="info">叙事域（主模型可见）</Badge> <Note>{String(n.appearanceText || n.role || '（空）')}</Note></div>
                <div><Badge tone="accent">视觉/衣柜域（仅生图）</Badge> <Note>外貌：{v.base || '（空）'} ｜ 当前衣柜：{v.wardrobe || '（空）'}</Note></div>
                <Row>
                  <Button size="sm" onClick={() => setEditing({
                    mode: 'chat', id: c.id, name: nm, nameTag: v.nameTag || '', base: v.base || '', wardrobe: v.wardrobe || '',
                    defaultUc: v.defaultUc || '', aliases: (v.aliases || []).join(', '),
                    role: String(n.role || ''), appearanceText: String(n.appearanceText || ''), personality: String(n.personality || '')
                  })}>编辑 / 换装</Button>
                  <Button size="sm" variant="ghost" onClick={() => {
                    api.upsertCharTemplate({ name: nm, nameTag: v.nameTag || '', base: v.base || '', wardrobe: v.wardrobe || '', defaultUc: v.defaultUc || '', aliases: v.aliases || [], outfits: v.outfits || {} });
                    notify('已另存为全局模板');
                  }}>存为全局模板</Button>
                  <Button size="sm" variant="danger" onClick={() => { void api.solveRemoveChar(c.id).then(() => notify('已删除角色')); }}>删除</Button>
                </Row>
              </div>
            </CollapseCard>
          );
        }) : <Empty title="当前聊天暂无角色档案" description="可点击「新建角色」，或开启「二次处理 → 角色档案与衣柜维护」自动生成。" />
      ) : (
        s.charTemplates.length ? s.charTemplates.map((t: CharTemplate) => (
          <CollapseCard key={t.id} title={t.name} meta={t.nameTag || '模板'}>
            <div style={{ display: 'grid', gap: 8 }}>
              <Note>外貌：{t.base || '（空）'} ｜ 衣柜：{t.wardrobe || '（空）'}</Note>
              <Row>
                <Button size="sm" variant="primary" disabled={!sv.ready} onClick={() => {
                  void api.solveUpsertChar(t.name, { name: t.name, role: t.role || '', appearanceText: t.appearanceText || '', personality: t.personality || '' }, { name: t.name, aliases: t.aliases || [], nameTag: t.nameTag || '', base: t.base || '', wardrobe: t.wardrobe || '', outfits: t.outfits || {}, defaultUc: t.defaultUc || '' })
                    .then(() => notify('已导入当前聊天衣柜'));
                }}>导入当前聊天</Button>
                <Button size="sm" onClick={() => setEditing({
                  mode: 'tpl', id: t.id, name: t.name, nameTag: t.nameTag || '', base: t.base || '', wardrobe: t.wardrobe || '',
                  defaultUc: t.defaultUc || '', aliases: (t.aliases || []).join(', '),
                  role: t.role || '', appearanceText: t.appearanceText || '', personality: t.personality || ''
                })}>编辑</Button>
                <Button size="sm" variant="danger" onClick={() => { api.deleteCharTemplate(t.id); notify('已删除模板'); }}>删除</Button>
              </Row>
            </div>
          </CollapseCard>
        )) : <Empty title="暂无全局角色模板" description="保存常驻 OC 或导入 TSP 角色库 JSON，随时一键带入任意新聊天。" />
      )}

      {editing ? (
        <Dialog open onOpenChange={(o) => { if (!o) { setEditing(null); } }} title={editing.id ? '编辑角色 / 衣柜' : '新建角色'} size="lg"
          footer={<>
            <Button variant="ghost" onClick={() => setEditing(null)}>取消</Button>
            <Button variant="primary" onClick={() => {
              const nm = editing.name.trim();
              if (!nm) { notify('请填写角色名'); return; }
              const aliases = editing.aliases.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
              const vis = { name: nm, aliases, nameTag: editing.nameTag.trim(), base: editing.base.trim(), wardrobe: editing.wardrobe.trim(), outfits: {}, defaultUc: editing.defaultUc.trim() };
              const narr = { name: nm, role: editing.role.trim(), appearanceText: editing.appearanceText.trim(), personality: editing.personality.trim() };
              if (editing.mode === 'chat') {
                void api.solveUpsertChar(editing.id || nm, narr, vis).then(() => { setEditing(null); notify('已保存至 SOLVE'); }).catch((e) => notify(String(e)));
              } else {
                api.upsertCharTemplate({ ...(editing.id ? { id: editing.id } : {}), ...vis, ...narr });
                setEditing(null); notify('已保存全局模板');
              }
            }}>保存</Button>
          </>}>
          <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
            <Grid2>
              <Field label="角色名"><TextField value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
              <Field label="别名（逗号分隔，用于自动匹配）"><TextField value={editing.aliases} onChange={(e) => setEditing({ ...editing, aliases: e.target.value })} /></Field>
              <Field label="角色特征 Tag（同人名等）"><TextField value={editing.nameTag} onChange={(e) => setEditing({ ...editing, nameTag: e.target.value })} /></Field>
              <Field label="定位（叙事域）"><TextField value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} /></Field>
            </Grid2>
            <Field label="外貌与性格描述（叙事域，给主模型）"><AreaField rows={2} value={editing.appearanceText} label="叙事外貌" onCommit={(v) => setEditing({ ...editing, appearanceText: v })} /></Field>
            <Field label="固定外貌 Tags（视觉域，仅生图）"><AreaField rows={2} value={editing.base} label="视觉外貌" onCommit={(v) => setEditing({ ...editing, base: v })} /></Field>
            <Field label="当前衣柜 Tags（视觉域，换装改这里）"><AreaField rows={2} value={editing.wardrobe} label="当前衣柜" onCommit={(v) => setEditing({ ...editing, wardrobe: v })} /></Field>
            <Field label="默认负面 Tags"><AreaField rows={2} value={editing.defaultUc} label="角色默认负面" onCommit={(v) => setEditing({ ...editing, defaultUc: v })} /></Field>
          </div>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── 子页 4：历史生图 & 多相册画廊 ───────── */
function GalleryTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const db = api.db;
  const [view, setView] = React.useState<'history' | 'albums'>('history');
  const [stats, setStats] = React.useState<ImageDbStats | null>(null);
  const [items, setItems] = React.useState<ImageMetaItem[]>([]);
  const [urls, setUrls] = React.useState<Record<string, string>>({});
  const [albums, setAlbums] = React.useState<GalleryItem[]>([]);
  const [activeAlbumId, setActiveAlbumId] = React.useState('');
  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [onlyChat, setOnlyChat] = React.useState(false);
  const [newAlbumName, setNewAlbumName] = React.useState('');
  const [previewImg, setPreviewImg] = React.useState<ImageMetaItem | null>(null);
  const [armedClear, setArmedClear] = React.useState(false);
  const [pickAlbumOpen, setPickAlbumOpen] = React.useState(false);

  const reload = React.useCallback(async () => {
    if (!db) { return; }
    const [st, list, gals] = await Promise.all([
      db.stats(),
      db.listImages({ ...(onlyChat ? { chatId: api.currentChatId() } : {}), limit: 120 }),
      db.listGalleries()
    ]);
    setStats(st); setItems(list.items); setAlbums(gals);
    const map: Record<string, string> = {};
    for (const it of list.items.slice(0, 60)) {
      const u = await db.ensureImageUrl(it.id);
      if (u) { map[it.id] = u; }
    }
    setUrls((prev) => ({ ...prev, ...map }));
  }, [db, onlyChat, api]);

  React.useEffect(() => { void reload(); }, [reload]);
  React.useEffect(() => { if (!armedClear) { return; } const t = setTimeout(() => setArmedClear(false), 4000); return () => clearTimeout(t); }, [armedClear]);

  if (!db) { return <Empty title="图片数据库未就绪" description="请确认当前浏览器支持 IndexedDB 并已重启工具箱。" />; }
  const selIds = Object.keys(selected).filter((id) => selected[id]);
  const activeAlbum = albums.find((g) => g.id === activeAlbumId) || null;
  const shownItems = view === 'albums' && activeAlbum
    ? activeAlbum.imageIds.map((id) => items.find((x) => x.id === id)).filter((x): x is ImageMetaItem => !!x)
    : items;

  return (
    <Stack>
      {/* 存储保护看板 */}
      <SettingSection title="存储占用与缓存保护" badge={stats ? <Badge>{stats.totalCount} 张 · {fmtBytes(stats.totalBytes)}</Badge> : undefined}>
        <Row>
          <Badge tone="neutral">临时缓存（可清理）：{stats ? (stats.cacheCount + ' 张 / ' + fmtBytes(stats.cacheBytes)) : '…'}</Badge>
          <Badge tone="success">画廊相册（受保护）：{stats ? (stats.protectedCount + ' 张 / ' + fmtBytes(stats.protectedBytes)) : '…'}</Badge>
        </Row>
        <Row>
          <Button size="sm" variant={armedClear ? 'danger' : 'default'} onClick={() => {
            if (!armedClear) { setArmedClear(true); return; }
            setArmedClear(false);
            void db.clearCache().then((r) => { notify('已清理 ' + r.deletedCount + ' 张缓存，跳过相册保护 ' + r.skippedProtectedCount + ' 张'); return reload(); });
          }}>{armedClear ? '再点确认清理缓存（跳过相册）' : '清理未收藏缓存'}</Button>
          <Button size="sm" variant="ghost" onClick={() => { void db.requestPersist().then((ok) => notify(ok ? '已申请浏览器持久化存储' : '浏览器未授权持久化存储')); }}>申请防回收保护</Button>
          <Button size="sm" variant="ghost" onClick={() => void reload()}>刷新</Button>
        </Row>
      </SettingSection>

      <Row>
        <Segmented label="画廊视图" value={view} options={[{ value: 'history', label: '全部历史' }, { value: 'albums', label: '画廊相册（' + albums.length + '）' }]}
          onValueChange={(v) => { setView(v as 'history' | 'albums'); setSelected({}); }} />
        {view === 'history' ? <SettingRow label="仅当前聊天" control={<Switch size="sm" checked={onlyChat} onCheckedChange={setOnlyChat} />} /> : null}
        {selIds.length ? (
          <Row>
            <Badge tone="accent">已选 {selIds.length} 张</Badge>
            <Button size="sm" variant="primary" onClick={() => setPickAlbumOpen(true)}>加入相册</Button>
            {view === 'albums' && activeAlbum ? (
              <Button size="sm" onClick={() => { void db.removeImagesFromGallery(activeAlbum.id, selIds).then(() => { setSelected({}); notify('已从相册移出'); return reload(); }); }}>移出相册</Button>
            ) : (
              <Button size="sm" variant="danger" onClick={() => { void db.deleteImages(selIds).then((r) => { setSelected({}); notify('已删除 ' + r.deletedCount + ' 张（保护跳过 ' + r.skippedProtectedCount + ' 张）'); return reload(); }); }}>删未收藏图</Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setSelected({})}>取消选择</Button>
          </Row>
        ) : null}
      </Row>

      {view === 'albums' ? (
        <SettingSection title="管理相册">
          <Row>
            <span style={{ width: 180 }}><TextField size="sm" placeholder="新相册名称…" value={newAlbumName} onChange={(e) => setNewAlbumName(e.target.value)} /></span>
            <Button size="sm" variant="primary" onClick={() => {
              const nm = newAlbumName.trim(); if (!nm) { return; }
              void db.createGallery({ name: nm }).then((g) => { setNewAlbumName(''); setActiveAlbumId(g.id); notify('已创建相册「' + g.name + '」'); return reload(); });
            }}>新建相册</Button>
          </Row>
          {albums.length ? (
            <Row>
              {albums.map((g) => (
                <Button key={g.id} size="sm" variant={activeAlbumId === g.id ? 'primary' : 'default'} onClick={() => { setActiveAlbumId(g.id); setSelected({}); }}>
                  {g.name}（{g.imageIds.length}）
                </Button>
              ))}
            </Row>
          ) : <Note>还没有相册，创建一个来永久收藏满意的作品吧。</Note>}
          {activeAlbum ? (
            <Row>
              <Badge>{activeAlbum.name}</Badge>
              <Button size="sm" variant="danger" onClick={() => {
                void db.deleteGallery(activeAlbum.id, { deleteUnusedImages: false }).then(() => { setActiveAlbumId(''); notify('已解散相册（原图保留在历史）'); return reload(); });
              }}>解散相册（留图）</Button>
            </Row>
          ) : null}
        </SettingSection>
      ) : null}

      {shownItems.length ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
          {shownItems.map((it) => {
            const isSel = !!selected[it.id];
            const src = urls[it.id];
            return (
              <div key={it.id} style={{ position: 'relative', borderRadius: 'var(--k-r-md)', overflow: 'hidden', background: 'var(--k-sunken)', outline: isSel ? '2px solid var(--k-accent)' : '1px solid var(--k-divider)' }}>
                {src ? (
                  <img src={src} alt="" style={{ width: '100%', aspectRatio: '3 / 4', objectFit: 'cover', display: 'block', cursor: 'pointer' }}
                    onClick={() => setPreviewImg(it)} />
                ) : <div style={{ width: '100%', aspectRatio: '3 / 4' }} />}
                <div style={{ position: 'absolute', left: 4, top: 4, display: 'flex', gap: 4 }}>
                  <button type="button" onClick={() => setSelected({ ...selected, [it.id]: !isSel })}
                    style={{ width: 22, height: 22, borderRadius: 6, border: 0, cursor: 'pointer', background: isSel ? 'var(--k-accent)' : 'var(--k-surface-3)', color: isSel ? 'var(--k-on-accent)' : 'var(--k-on)', fontSize: 12 }}>
                    {isSel ? '✓' : '+'}
                  </button>
                </div>
                {it.inGallery ? <span style={{ position: 'absolute', right: 4, top: 4 }}><Badge tone="success">已收藏</Badge></span> : null}
              </div>
            );
          })}
        </div>
      ) : <Empty title={view === 'albums' && !activeAlbum ? '请选择一个相册' : '暂无图片记录'} description="生成后的图片与所有重 roll 历史都会自动出现在这里。" />}

      {pickAlbumOpen ? (
        <Dialog open onOpenChange={(o) => { if (!o) { setPickAlbumOpen(false); } }} title={'将 ' + selIds.length + ' 张图片加入相册'} size="sm">
          <div style={{ display: 'grid', gap: 8 }}>
            {albums.map((g) => (
              <Button key={g.id} onClick={() => { void db.addImagesToGallery(g.id, selIds).then((r) => { setPickAlbumOpen(false); setSelected({}); notify('已加入「' + g.name + '」（新增 ' + (r?.added || 0) + ' 张）'); return reload(); }); }}>
                {g.name}（{g.imageIds.length}）
              </Button>
            ))}
            {!albums.length ? <Note>请先到「画廊相册」中新建一个相册。</Note> : null}
          </div>
        </Dialog>
      ) : null}

      {previewImg ? (
        <Dialog open onOpenChange={(o) => { if (!o) { setPreviewImg(null); } }} title={previewImg.width + '×' + previewImg.height + ' · ' + fmtBytes(previewImg.bytes)} size="lg"
          footer={<>
            <Button onClick={() => void db.download(previewImg.id)}>保存原图</Button>
            <Button variant="ghost" onClick={() => setPreviewImg(null)}>关闭</Button>
          </>}>
          <div style={{ display: 'grid', gap: 10 }}>
            {urls[previewImg.id] ? <img src={urls[previewImg.id]} alt="" style={{ width: '100%', maxHeight: '60vh', objectFit: 'contain', borderRadius: 'var(--k-r-md)' }} /> : null}
            {previewImg.promptSnapshot ? (
              <Note>模型：{String(previewImg.promptSnapshot.model || '')} · Seed：{String(previewImg.promptSnapshot.seed ?? '')} · Steps：{String(previewImg.promptSnapshot.steps ?? '')} · CFG：{String(previewImg.promptSnapshot.scale ?? '')}</Note>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </Stack>
  );
}

/* ───────── 子页 5：接口与并发 ───────── */
function ApiTab({ api, notify }: { api: ImageGenBridge; notify: (m: string) => void }): React.JSX.Element {
  const s = api.get();
  const [showKey, setShowKey] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [testMsg, setTestMsg] = React.useState('');
  const cur: NaiConnection | undefined = s.connections.find((c) => c.id === s.activeConnectionId) || s.connections[0];
  const Eye = ICONS['eye']; const EyeOff = ICONS['eye-off'];
  const patch = (p: Partial<NaiConnection>): void => { if (cur) { api.upsertConnection({ ...cur, ...p }); } };

  return (
    <Stack>
      <SettingSection title="NovelAI 连接配置（官渠直连 / 第三方中转）" aside={info('官渠直连', 'NovelAI 官方接口已支持浏览器 CORS 直连，可享受完整 V3/V4/V4.5/V5 多角色坐标与氛围转移功能。密钥仅存本机浏览器，不随预设导出。')}>
        <Row>
          <span style={{ flex: '1 1 200px', minWidth: 0 }}>
            <Select options={s.connections.map((c) => ({ value: c.id, label: c.name }))} value={cur?.id || ''} onValueChange={(v) => api.configure({ activeConnectionId: v })} />
          </span>
          <Button size="sm" onClick={() => { const created = api.upsertConnection({ name: '中转 ' + (s.connections.length + 1), baseUrl: '', apiKey: '', model: 'nai-diffusion-4-5-full', useStProxy: false }); api.configure({ activeConnectionId: created.id }); }}>新增中转</Button>
          <Button size="sm" variant="danger" onClick={() => { if (cur) { api.deleteConnection(cur.id); } }}>删除</Button>
        </Row>
        {cur ? (
          <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
            <Grid2>
              <Field label="配置名称"><TextCommit value={cur.name} label="连接名" onCommit={(v) => patch({ name: v || '未命名连接' })} /></Field>
              <Field label="接口地址 (Base URL)"><TextCommit type="url" value={cur.baseUrl} label="接口地址" placeholder="https://image.novelai.net" onCommit={(v) => patch({ baseUrl: v })} /></Field>
            </Grid2>
            <Field label="API Key / Access Token" hint="仅存当前浏览器 localStorage，绝不进入预设导出或聊天记录。">
              <Row>
                <span style={{ flex: '1 1 200px', minWidth: 0 }}>
                  <TextCommit type={showKey ? 'text' : 'password'} value={cur.apiKey} label="NAI API Key" placeholder="pst-..." onCommit={(v) => patch({ apiKey: v })} />
                </span>
                <IconButton size="sm" label={showKey ? '隐藏密钥' : '显示密钥'} onClick={() => setShowKey(!showKey)}>
                  {showKey && EyeOff ? <EyeOff width={15} height={15} /> : Eye ? <Eye width={15} height={15} /> : null}
                </IconButton>
              </Row>
            </Field>
            <Grid2>
              <Field label="选择模型">
                <Select options={api.models.map((m) => ({ value: m.id, label: m.label }))} value={api.models.some((m) => m.id === cur.model) ? cur.model : ''} placeholder="自定义模型 ID…" onValueChange={(v) => patch({ model: v })} />
              </Field>
              <Field label="自定义模型 ID（可手填）"><TextCommit value={cur.model} label="自定义模型" onCommit={(v) => patch({ model: v })} /></Field>
            </Grid2>
            <SettingRow label="经酒馆 /proxy/ 透传" description="仅在直连受网络/CORS 拦截时开启（需酒馆启用 --corsProxy）"
              control={<Switch size="sm" checked={cur.useStProxy} onCheckedChange={(v) => patch({ useStProxy: v })} />} />
            <Row>
              <Button size="sm" busy={testing} onClick={() => {
                setTesting(true);
                void api.testConnection(cur.id).then((r) => { setTestMsg(r.message); notify(r.message); }).finally(() => setTesting(false));
              }}>检测连接与 Vibe 编码能力</Button>
              {testMsg ? <Note>{testMsg}</Note> : null}
            </Row>
          </div>
        ) : null}
      </SettingSection>

      <SettingSection title="并发与存储策略">
        <SettingRow label="允许并发请求" description="官方账号建议关闭（串行防 429）；部分中转站支持并发"
          control={<Switch checked={s.concurrencyEnabled} onCheckedChange={(v) => api.configure({ concurrencyEnabled: v })} />} />
        {s.concurrencyEnabled ? (
          <SettingRow label={'并发上限：' + s.maxConcurrency} control={<span style={{ width: 160 }}><Slider aria-label="并发上限" min={1} max={6} step={1} value={s.maxConcurrency} onValueChange={(v) => api.configure({ maxConcurrency: v })} /></span>} />
        ) : null}
        <SettingRow label="请求最小间隔 (ms)" control={<span style={{ width: 110 }}><NumField value={s.minIntervalMs} label="请求最小间隔" min={0} max={10000} step={100} onCommit={(v) => { if (v !== undefined) { api.configure({ minIntervalMs: v }); } }} /></span>} />
        <SettingRow label="WebP 压缩存储" description="保存至 IndexedDB 时自动转为 90% 质量 WebP，节省 60%–75% 空间"
          control={<Switch checked={s.webpStorage} onCheckedChange={(v) => api.configure({ webpStorage: v })} />} />
      </SettingSection>

      <CollapseCard title="SOLVE 微内核源地址（高级）" meta={s.solve.ready ? '已就绪' : '可选覆盖'}>
        <Field label="自定义 Kernel 源目录 URL" hint="留空默认使用内置 jsDelivr / GitHub Pages 源。">
          <TextCommit type="url" value={s.solveCustomSource} label="SOLVE 内核自定义源" placeholder="https://.../kernel-v1/" onCommit={(v) => api.configure({ solveCustomSource: v })} />
        </Field>
      </CollapseCard>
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
  const [sub, setSubState] = React.useState(sub0 || 'overview');
  React.useEffect(() => { if (sub0) { setSubState(sub0); } }, [sub0]);
  const setSub = (v: string): void => { setSubState(v); if (onSubTabChange) { onSubTabChange(v); } };
  return (
    <Tabs label="生图子页" mode="scroll" value={sub} onValueChange={setSub} items={[
      { value: 'overview', label: '概览', content: <OverviewTab api={api} onJumpPostProc={onJumpPostProc} onSub={setSub} /> },
      { value: 'artist', label: '画师', content: <ArtistTab api={api} notify={notify} /> },
      { value: 'wardrobe', label: '衣柜', content: <WardrobeTab api={api} notify={notify} /> },
      { value: 'gallery', label: '画廊', content: <GalleryTab api={api} notify={notify} /> },
      { value: 'api', label: '接口', content: <ApiTab api={api} notify={notify} /> }
    ]} />
  );
}
