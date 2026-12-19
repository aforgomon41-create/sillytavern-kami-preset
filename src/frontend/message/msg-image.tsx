/**
 * 消息内联生图组件（msg-image，完全走 Shadow DOM 与 --k-* 令牌）：
 * - 生图脚本只管生图：无论是包裹符号（image###...###）还是二次处理 imagetags 均渲染同一组件。
 * - 状态直显在按钮上；出图后图片无边框铺满宽高度插入按钮下方；再次点击重 roll（保留全部历史）。
 * - 支持历史版本切换/删除、一键收入相册、长按 500ms 保存原图、点击放大查看参数、修改 Tags 与临时切换画师串。
 */
import * as React from 'react';
import { k, part } from '../ds/hooks';
import { Badge, Button, Dialog, Field, IconButton, Select, Spinner, TextArea, TextField, ICONS } from '../ds';
import type { GalleryItem } from '../panels/toolbox-types';

export interface ImageSlotContext {
  slotKey: string;
  mesId: number;
  swipeId: number;
  source: 'wrapper' | 'postproc';
  index: number;
  parsed: {
    scene: string;
    negative: string;
    sizeHint?: string;
    presetHint?: string;
    characters: Array<{ ref?: string; name?: string; prompt: string; uc?: string; center?: { x: number; y: number }; clothingMode?: string; clothing?: string; outfit?: string }>;
    isMultiChar?: boolean;
  };
}

export interface ImageSlotState {
  status: 'idle' | 'queued' | 'encoding' | 'generating' | 'done' | 'error';
  queuePos: number;
  error: string;
  history: string[];
  activeImageId: string;
  activeUrl: string;
  override: { parsed?: ImageSlotContext['parsed']; artistPresetId?: string; sizeHint?: string; seed?: string | number } | null;
}

export interface ImageSlotApi {
  enabled(): boolean;
  wrapperConfig(): { enabled: boolean; openDelim: string; closeDelim: string };
  stripText(text: string): string;
  getFloorSlots(mesId: number, mesText: string): { wrapperBlocks: ImageSlotContext[]; pending: { start: number; inner: string } | null; postprocItems: Array<ImageSlotContext & { anchor?: { p?: number; quote?: string } }> };
  maybeAutoTriggerFloor(mesId: number, slots: { wrapperBlocks: ImageSlotContext[]; postprocItems: ImageSlotContext[] }): void;
  getSlotState(slotKey: string): ImageSlotState;
  subscribeSlot(slotKey: string, fn: () => void): () => void;
  subscribeGlobal(fn: () => void): () => void;
  generate(slotCtx: ImageSlotContext): Promise<unknown>;
  cancel(slotKey: string): void;
  selectReroll(slotKey: string, imageId: string): Promise<unknown>;
  deleteReroll(slotKey: string, imageId: string): Promise<{ keptByGallery?: boolean } | null>;
  updateOverride(slotKey: string, ov: ImageSlotState['override']): Promise<unknown>;
  previewPrompt(slotCtx: ImageSlotContext): { model: string; family: string; width: number; height: number; baseCaption: string; negativeCaption: string; steps: number; scale: number; sampler: string; seed: number };
  getImageMeta(imageId: string): Promise<{ width?: number; height?: number; bytes?: number; promptSnapshot?: Record<string, unknown> | null } | null>;
  ensureImageUrl(imageId: string): Promise<string>;
  listArtistPresets(): Array<{ id: string; name: string }>;
  listGalleries(): Promise<GalleryItem[]>;
  createGallery(o: { name: string; imageIds?: string[] }): Promise<GalleryItem | null>;
  addImagesToGallery(galId: string, ids: string[]): Promise<{ added: number } | null>;
  saveImageDownload(imageId: string): Promise<boolean>;
}

function useSlotState(api: ImageSlotApi, slotKey: string): ImageSlotState {
  const sub = React.useCallback((fn: () => void) => api.subscribeSlot(slotKey, fn), [api, slotKey]);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => sub(() => setTick((n) => n + 1)), [sub]);
  return React.useMemo(() => api.getSlotState(slotKey), [api, slotKey, tick]);
}

export function MsgImageCard({ api, slot }: { api: ImageSlotApi; slot: ImageSlotContext }): React.JSX.Element {
  const st = useSlotState(api, slot.slotKey);
  const [editOpen, setEditOpen] = React.useState(false);
  const [albumOpen, setAlbumOpen] = React.useState(false);
  const [lightOpen, setLightOpen] = React.useState(false);
  const [albums, setAlbums] = React.useState<GalleryItem[]>([]);
  const [newAlb, setNewAlb] = React.useState('');
  const [savedTip, setSavedTip] = React.useState('');
  const [meta, setMeta] = React.useState<{ width?: number; height?: number; promptSnapshot?: Record<string, unknown> | null } | null>(null);
  const [draftScene, setDraftScene] = React.useState('');
  const [draftNeg, setDraftNeg] = React.useState('');
  const [draftPreset, setDraftPreset] = React.useState('');
  const [draftSize, setDraftSize] = React.useState('');
  const [draftSeed, setDraftSeed] = React.useState('');
  const pressRef = React.useRef<{ timer: number; x: number; y: number; fired: boolean } | null>(null);

  const activeIdx = st.activeImageId ? st.history.indexOf(st.activeImageId) : -1;
  const hasImg = !!st.activeUrl && st.history.length > 0;
  const busy = st.status === 'queued' || st.status === 'encoding' || st.status === 'generating';
  const Wand = ICONS['wand'];
  const Left = ICONS['chevron-left'];
  const Right = ICONS['chevron-right'];
  const Trash = ICONS['trash'];
  const FolderPlus = ICONS['folder-plus'];
  const Download = ICONS['download'];

  const btnText = st.status === 'queued' ? ('排队中 #' + st.queuePos)
    : st.status === 'encoding' ? '编码氛围中…'
    : st.status === 'generating' ? '生成中…'
    : hasImg ? '重画'
    : '生成插图';

  const summary = (st.override?.parsed?.scene || slot.parsed.scene || '').replace(/\s+/g, ' ').slice(0, 48);

  const openEditor = (): void => {
    const p = st.override?.parsed || slot.parsed;
    setDraftScene(p.scene || '');
    setDraftNeg(p.negative || '');
    setDraftPreset(st.override?.artistPresetId || '');
    setDraftSize(st.override?.sizeHint || p.sizeHint || '');
    setDraftSeed(st.override?.seed !== undefined ? String(st.override.seed) : '');
    setEditOpen(true);
  };
  const openAlbums = (): void => {
    void api.listGalleries().then((list) => { setAlbums(list); setAlbumOpen(true); });
  };
  const openLightbox = (): void => {
    setLightOpen(true);
    if (st.activeImageId) { void api.getImageMeta(st.activeImageId).then((m) => setMeta(m)); }
  };

  /* 长按 500ms 保存原图；移动 >10px 取消，不干扰手机端滚动 */
  const onPointerDown = (e: React.PointerEvent): void => {
    if (!st.activeImageId) { return; }
    if (pressRef.current) { window.clearTimeout(pressRef.current.timer); }
    const rec = {
      x: e.clientX, y: e.clientY, fired: false,
      timer: window.setTimeout(() => {
        rec.fired = true;
        void api.saveImageDownload(st.activeImageId).then(() => {
          setSavedTip('已保存原图');
          window.setTimeout(() => setSavedTip(''), 1800);
        });
      }, 500)
    };
    pressRef.current = rec;
  };
  const onPointerMove = (e: React.PointerEvent): void => {
    const rec = pressRef.current;
    if (!rec) { return; }
    if (Math.hypot(e.clientX - rec.x, e.clientY - rec.y) > 10) { window.clearTimeout(rec.timer); pressRef.current = null; }
  };
  const onPointerEnd = (): void => {
    const rec = pressRef.current;
    if (rec) { window.clearTimeout(rec.timer); if (!rec.fired) { pressRef.current = null; } }
  };

  return (
    <div {...k('msg-image', { source: slot.source, layout: hasImg ? 'filled' : 'empty' })} data-state={st.status} data-kami-nocopy="">
      <div {...part('bar')}>
        <button type="button" {...part('btn')} onClick={() => { if (busy) { api.cancel(slot.slotKey); } else { void api.generate(slot); } }}>
          {busy ? <Spinner size="sm" label={btnText} /> : (Wand ? <Wand width={14} height={14} aria-hidden="true" /> : null)}
          <span>{busy ? (btnText + '（点取消）') : btnText}</span>
        </button>
        {!hasImg ? <span {...part('status')}>{summary || '点击生成此分镜插图'}</span> : null}
        <span {...part('badge')}>{slot.source === 'postproc' ? '二次处理' : '标签块'}</span>
        <div {...part('tools')}>
          {hasImg && st.history.length > 1 ? (
            <span {...part('pager')}>
              <IconButton size="sm" variant="ghost" label="上一张" disabled={activeIdx <= 0}
                onClick={() => { const id = st.history[activeIdx - 1]; if (id) { void api.selectReroll(slot.slotKey, id); } }}>
                {Left ? <Left width={14} height={14} /> : '<'}
              </IconButton>
              <span>{(activeIdx + 1) + '/' + st.history.length}</span>
              <IconButton size="sm" variant="ghost" label="下一张" disabled={activeIdx >= st.history.length - 1}
                onClick={() => { const id = st.history[activeIdx + 1]; if (id) { void api.selectReroll(slot.slotKey, id); } }}>
                {Right ? <Right width={14} height={14} /> : '>'}
              </IconButton>
            </span>
          ) : null}
          <Button size="sm" variant="ghost" onClick={openEditor}>修改 Tags</Button>
          {hasImg ? (
            <>
              <IconButton size="sm" variant="ghost" label="收入相册" onClick={openAlbums}>
                {FolderPlus ? <FolderPlus width={14} height={14} /> : '+'}
              </IconButton>
              <IconButton size="sm" variant="ghost" label="删除此张重 roll" onClick={() => {
                void api.deleteReroll(slot.slotKey, st.activeImageId).then((r) => {
                  if (r && r.keptByGallery) { setSavedTip('已从本处移除（相册仍保留）'); window.setTimeout(() => setSavedTip(''), 2000); }
                });
              }}>
                {Trash ? <Trash width={14} height={14} /> : '删'}
              </IconButton>
            </>
          ) : null}
        </div>
      </div>

      {hasImg ? (
        <div {...part('stage')}>
          <img {...part('img')} src={st.activeUrl} alt={summary || '插图'} draggable={false}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
            onClick={() => { if (pressRef.current?.fired) { pressRef.current = null; return; } openLightbox(); }} />
          {savedTip ? <span {...part('hint')}>{savedTip}</span> : null}
        </div>
      ) : null}

      {st.status === 'error' && st.error ? <div {...part('error')}>{st.error}</div> : null}

      {/* 修改 Tags 与单图覆盖 */}
      {editOpen ? (
        <Dialog open onOpenChange={(o) => { if (!o) { setEditOpen(false); } }} title="修改此图 Tags 与参数" size="md"
          footer={<>
            <Button variant="ghost" onClick={() => setEditOpen(false)}>取消</Button>
            <Button onClick={() => {
              const ov = {
                parsed: { ...(st.override?.parsed || slot.parsed), scene: draftScene, negative: draftNeg, sizeHint: draftSize },
                ...(draftPreset ? { artistPresetId: draftPreset } : {}),
                ...(draftSize ? { sizeHint: draftSize } : {}),
                ...(draftSeed.trim() ? { seed: Number(draftSeed) } : {})
              };
              void api.updateOverride(slot.slotKey, ov).then(() => setEditOpen(false));
            }}>仅保存</Button>
            <Button variant="primary" onClick={() => {
              const ov = {
                parsed: { ...(st.override?.parsed || slot.parsed), scene: draftScene, negative: draftNeg, sizeHint: draftSize },
                ...(draftPreset ? { artistPresetId: draftPreset } : {}),
                ...(draftSize ? { sizeHint: draftSize } : {}),
                ...(draftSeed.trim() ? { seed: Number(draftSeed) } : {})
              };
              void api.updateOverride(slot.slotKey, ov).then(() => { setEditOpen(false); void api.generate(slot); });
            }}>保存并立即生成</Button>
          </>}>
          <div style={{ display: 'grid', gap: 'var(--k-gap-group)' }}>
            <Field label="场景 / 主体 Tags"><TextArea rows={4} value={draftScene} onChange={(e) => setDraftScene(e.target.value)} /></Field>
            <Field label="追加负面 Tags"><TextArea rows={2} value={draftNeg} onChange={(e) => setDraftNeg(e.target.value)} /></Field>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              <Field label="临时画师串">
                <Select options={[{ value: '', label: '跟随全局' }, { value: '__none__', label: '（不使用）' }, ...api.listArtistPresets().map((p) => ({ value: p.id, label: p.name }))]}
                  value={draftPreset} onValueChange={setDraftPreset} />
              </Field>
              <Field label="尺寸（如 832x1216）"><TextField size="sm" value={draftSize} placeholder="跟随全局" onChange={(e) => setDraftSize(e.target.value)} /></Field>
              <Field label="固定 Seed"><TextField size="sm" value={draftSeed} placeholder="随机" onChange={(e) => setDraftSeed(e.target.value)} /></Field>
            </div>
          </div>
        </Dialog>
      ) : null}

      {/* 收入相册弹层 */}
      {albumOpen ? (
        <Dialog open onOpenChange={(o) => { if (!o) { setAlbumOpen(false); } }} title="收入画廊相册" size="sm">
          <div style={{ display: 'grid', gap: 8 }}>
            {albums.map((g) => (
              <Button key={g.id} onClick={() => {
                void api.addImagesToGallery(g.id, [st.activeImageId]).then(() => {
                  setAlbumOpen(false); setSavedTip('已收入「' + g.name + '」'); window.setTimeout(() => setSavedTip(''), 1800);
                });
              }}>{g.name}（{g.imageIds.length}）</Button>
            ))}
            <div style={{ display: 'flex', gap: 6 }}>
              <TextField size="sm" placeholder="或新建相册…" value={newAlb} onChange={(e) => setNewAlb(e.target.value)} />
              <Button size="sm" variant="primary" onClick={() => {
                const nm = newAlb.trim(); if (!nm) { return; }
                void api.createGallery({ name: nm, imageIds: [st.activeImageId] }).then((g) => {
                  setNewAlb(''); setAlbumOpen(false); if (g) { setSavedTip('已加入新相册「' + g.name + '」'); window.setTimeout(() => setSavedTip(''), 1800); }
                });
              }}>新建并加入</Button>
            </div>
          </div>
        </Dialog>
      ) : null}

      {/* Lightbox 大图预览 */}
      {lightOpen ? (
        <Dialog open onOpenChange={(o) => { if (!o) { setLightOpen(false); } }} title={'插图预览' + (meta?.width ? (' · ' + meta.width + '×' + meta.height) : '')} size="lg"
          footer={<>
            <Button onClick={() => void api.saveImageDownload(st.activeImageId)}>{Download ? <Download width={14} height={14} aria-hidden="true" /> : null} 保存原图</Button>
            <Button variant="ghost" onClick={() => setLightOpen(false)}>关闭</Button>
          </>}>
          <div style={{ display: 'grid', gap: 10 }}>
            <img src={st.activeUrl} alt="" style={{ width: '100%', maxHeight: '62vh', objectFit: 'contain', borderRadius: 'var(--k-r-md)' }} />
            {meta?.promptSnapshot ? (
              <p style={{ margin: 0, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', overflowWrap: 'anywhere' }}>
                模型：{String(meta.promptSnapshot.model || '')} · Seed：{String(meta.promptSnapshot.seed ?? '')} · Steps：{String(meta.promptSnapshot.steps ?? '')} · CFG：{String(meta.promptSnapshot.scale ?? '')}
                {meta.promptSnapshot.artistPresetName ? (' · 画师：' + String(meta.promptSnapshot.artistPresetName)) : ''}
              </p>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
