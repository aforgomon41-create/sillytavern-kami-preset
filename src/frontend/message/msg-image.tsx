/**
 * 消息内联生图组件（msg-image，完全走 Shadow DOM 与 --k-* 令牌）：
 * - 单行紧凑控制条：按钮 + 二次处理图片名（若有）+ 翻页 + 图标化「编辑/收藏/删除」。
 * - 图片区支持左右滑动切换重 roll 结果（阻止冒泡以免触发酒馆 swipe）；长按 500ms 保存原图；点击放大预览。
 * - 弹窗渲染到顶层浮层 <kami-layer> 的 portal，避免被 AI 娘装饰层、预设按钮区或输入框遮挡。
 */
import * as React from 'react';
import { k, part, PortalProvider, usePortal } from '../ds/index';
import { Button, Dialog, Field, IconButton, Select, Spinner, TextArea, TextField, ICONS } from '../ds';
import type { GalleryItem } from '../panels/toolbox-types';

export interface ImageSlotContext {
  slotKey: string;
  mesId: number;
  swipeId: number;
  source: 'wrapper' | 'postproc';
  index: number;
  title?: string;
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
  sizePresets?: Array<{ id: string; label: string; width: number; height: number }>;
}

const DEFAULT_SIZE_PRESETS = [
  { id: 'portrait', label: '竖图 832×1216', width: 832, height: 1216 },
  { id: 'landscape', label: '横图 1216×832', width: 1216, height: 832 },
  { id: 'square', label: '方图 1024×1024', width: 1024, height: 1024 },
  { id: 'tall', label: '长竖图 768×1344', width: 768, height: 1344 },
  { id: 'wide', label: '宽横图 1344×768', width: 1344, height: 768 }
];

function useSlotState(api: ImageSlotApi, slotKey: string): ImageSlotState {
  const sub = React.useCallback((fn: () => void) => api.subscribeSlot(slotKey, fn), [api, slotKey]);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => sub(() => setTick((n) => n + 1)), [sub]);
  return React.useMemo(() => api.getSlotState(slotKey), [api, slotKey, tick]);
}

function parseWxH(raw: string): { w: string; h: string } {
  const m = /(\d{2,4})\s*[xX×*]\s*(\d{2,4})/.exec(raw || '');
  return m ? { w: m[1]!, h: m[2]! } : { w: '832', h: '1216' };
}

/** 图片区左右滑动切图 + 长按保存（阻止冒泡，不触发酒馆 swipe） */
function useSwipeStage(
  ref: React.RefObject<HTMLDivElement | null>,
  opts: { onSwipe: (dir: 1 | -1) => void; onLongPress: () => void; suppressClickRef: React.MutableRefObject<boolean>; active: boolean }
): void {
  const cb = React.useRef(opts);
  cb.current = opts;
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !cb.current.active) { return undefined; }
    let sx = 0, sy = 0, dx = 0, horiz = false, lpTimer = 0, lpFired = false, tracking = false;
    const clearLp = (): void => { if (lpTimer) { window.clearTimeout(lpTimer); lpTimer = 0; } };
    const onStart = (e: TouchEvent): void => {
      e.stopPropagation();
      if (e.touches.length !== 1) { tracking = false; clearLp(); return; }
      const t = e.touches[0]!;
      sx = t.clientX; sy = t.clientY; dx = 0; horiz = false; lpFired = false; tracking = true;
      clearLp();
      lpTimer = window.setTimeout(() => {
        lpTimer = 0; lpFired = true; cb.current.suppressClickRef.current = true;
        cb.current.onLongPress();
        window.setTimeout(() => { cb.current.suppressClickRef.current = false; }, 350);
      }, 500);
    };
    const onMove = (e: TouchEvent): void => {
      if (!tracking || e.touches.length !== 1) { return; }
      const t = e.touches[0]!;
      dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (Math.hypot(dx, dy) > 10) { clearLp(); }
      if (!horiz && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) { horiz = true; }
      if (horiz) {
        e.stopPropagation();
        if (e.cancelable) { e.preventDefault(); }
      }
    };
    const onEnd = (e: TouchEvent): void => {
      e.stopPropagation();
      clearLp();
      if (!tracking) { return; }
      tracking = false;
      if (lpFired) { lpFired = false; return; }
      if (horiz) {
        cb.current.suppressClickRef.current = true;
        window.setTimeout(() => { cb.current.suppressClickRef.current = false; }, 300);
        if (Math.abs(dx) >= 36) { cb.current.onSwipe(dx < 0 ? 1 : -1); }
      }
    };
    const onCancel = (e: TouchEvent): void => {
      e.stopPropagation(); clearLp(); tracking = false; horiz = false; lpFired = false;
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      clearLp();
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
    };
  }, [ref, opts.active]);
}

export function MsgImageCard({ api, slot, dialogPortal }: { api: ImageSlotApi; slot: ImageSlotContext; dialogPortal?: HTMLElement | null }): React.JSX.Element {
  const st = useSlotState(api, slot.slotKey);
  const localPortal = usePortal();
  const topPortal = dialogPortal || localPortal;
  const presets = api.sizePresets && api.sizePresets.length ? api.sizePresets : DEFAULT_SIZE_PRESETS;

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
  const [draftSizeMode, setDraftSizeMode] = React.useState('');
  const [draftW, setDraftW] = React.useState('832');
  const [draftH, setDraftH] = React.useState('1216');
  const [draftSeed, setDraftSeed] = React.useState('');

  const stageRef = React.useRef<HTMLDivElement>(null);
  const lbStageRef = React.useRef<HTMLDivElement>(null);
  const suppressClickRef = React.useRef(false);
  const mousePressRef = React.useRef<{ timer: number; x: number; y: number } | null>(null);
  const tipTimerRef = React.useRef(0);

  const flashTip = React.useCallback((txt: string, ms = 1600): void => {
    setSavedTip(txt);
    if (tipTimerRef.current) { window.clearTimeout(tipTimerRef.current); }
    tipTimerRef.current = window.setTimeout(() => setSavedTip(''), ms);
  }, []);
  React.useEffect(() => () => { if (tipTimerRef.current) { window.clearTimeout(tipTimerRef.current); } }, []);

  const activeIdx = st.activeImageId ? st.history.indexOf(st.activeImageId) : -1;
  const hasImg = !!st.activeUrl && st.history.length > 0;
  const busy = st.status === 'queued' || st.status === 'encoding' || st.status === 'generating';
  const Wand = ICONS['wand'];
  const Left = ICONS['chevron-left'];
  const Right = ICONS['chevron-right'];
  const Pen = ICONS['pen'];
  const Trash = ICONS['trash'];
  const FolderPlus = ICONS['folder-plus'];
  const Download = ICONS['download'];

  const btnText = st.status === 'queued' ? ('排队#' + st.queuePos)
    : st.status === 'encoding' ? '编码…'
    : st.status === 'generating' ? '生图中…'
    : hasImg ? '重画'
    : '生图';

  const imgTitle = (slot.title || '').trim();

  const stepReroll = React.useCallback((dir: 1 | -1): void => {
    if (st.history.length <= 1) { return; }
    const len = st.history.length;
    const cur = activeIdx >= 0 ? activeIdx : 0;
    const nextIdx = (cur + dir + len) % len;
    const targetId = st.history[nextIdx];
    if (!targetId) { return; }
    void api.selectReroll(slot.slotKey, targetId);
    flashTip((nextIdx + 1) + '/' + len, 1000);
  }, [st.history, activeIdx, api, slot.slotKey, flashTip]);

  const handleLongPress = React.useCallback((): void => {
    if (!st.activeImageId) { return; }
    void api.saveImageDownload(st.activeImageId).then(() => flashTip('已保存原图', 1800));
  }, [st.activeImageId, api, flashTip]);

  useSwipeStage(stageRef, { onSwipe: stepReroll, onLongPress: handleLongPress, suppressClickRef, active: hasImg });
  useSwipeStage(lbStageRef, { onSwipe: stepReroll, onLongPress: handleLongPress, suppressClickRef, active: lightOpen && hasImg });

  React.useEffect(() => {
    if (lightOpen && st.activeImageId) { void api.getImageMeta(st.activeImageId).then((m) => setMeta(m)); }
  }, [lightOpen, st.activeImageId, api]);

  const openEditor = (): void => {
    const p = st.override?.parsed || slot.parsed;
    setDraftScene(p.scene || '');
    setDraftNeg(p.negative || '');
    setDraftPreset(st.override?.artistPresetId || '');
    const sh = (st.override?.sizeHint || p.sizeHint || '').trim();
    if (!sh) {
      setDraftSizeMode('');
      setDraftW('832'); setDraftH('1216');
    } else {
      const hit = presets.find((x) => x.id === sh.toLowerCase() || (x.width + 'x' + x.height) === sh.toLowerCase());
      if (hit) {
        setDraftSizeMode(hit.id);
        setDraftW(String(hit.width)); setDraftH(String(hit.height));
      } else {
        setDraftSizeMode('custom');
        const wh = parseWxH(sh);
        setDraftW(wh.w); setDraftH(wh.h);
      }
    }
    setDraftSeed(st.override?.seed !== undefined ? String(st.override.seed) : '');
    setEditOpen(true);
  };
  const openAlbums = (): void => {
    void api.listGalleries().then((list) => { setAlbums(list); setAlbumOpen(true); });
  };

  const buildOverride = (): ImageSlotState['override'] => {
    const wNum = Math.max(64, Math.min(4096, Math.round(Number(draftW) || 832)));
    const hNum = Math.max(64, Math.min(4096, Math.round(Number(draftH) || 1216)));
    const sizeHint = draftSizeMode === 'custom' ? (wNum + 'x' + hNum) : draftSizeMode;
    return {
      parsed: { ...(st.override?.parsed || slot.parsed), scene: draftScene, negative: draftNeg, sizeHint },
      ...(draftPreset ? { artistPresetId: draftPreset } : {}),
      ...(sizeHint ? { sizeHint } : {}),
      ...(draftSeed.trim() ? { seed: Number(draftSeed) } : {})
    };
  };

  /* 桌面鼠标长按保存（触屏由 useSwipeStage 统一接管） */
  const onMouseDown = (e: React.PointerEvent): void => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !st.activeImageId) { return; }
    if (mousePressRef.current) { window.clearTimeout(mousePressRef.current.timer); }
    mousePressRef.current = {
      x: e.clientX, y: e.clientY,
      timer: window.setTimeout(() => {
        mousePressRef.current = null;
        suppressClickRef.current = true;
        handleLongPress();
        window.setTimeout(() => { suppressClickRef.current = false; }, 350);
      }, 500)
    };
  };
  const onMouseMove = (e: React.PointerEvent): void => {
    const r = mousePressRef.current;
    if (!r) { return; }
    if (Math.hypot(e.clientX - r.x, e.clientY - r.y) > 10) { window.clearTimeout(r.timer); mousePressRef.current = null; }
  };
  const onMouseUp = (): void => {
    if (mousePressRef.current) { window.clearTimeout(mousePressRef.current.timer); mousePressRef.current = null; }
  };

  const sizeOptions = [
    { value: '__global__', label: '跟随全局' },
    ...presets.map((p) => ({ value: p.id, label: p.label })),
    { value: 'custom', label: '自定义' }
  ];

  const dialogs = (editOpen || albumOpen || lightOpen) ? (
    <PortalProvider container={topPortal}>
      {editOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setEditOpen(false); } }} title="编辑标签" size="md"
          footer={<>
            <Button size="sm" variant="ghost" onClick={() => setEditOpen(false)}>取消</Button>
            <Button size="sm" onClick={() => { void api.updateOverride(slot.slotKey, buildOverride()).then(() => setEditOpen(false)); }}>保存</Button>
            <Button size="sm" variant="primary" onClick={() => { void api.updateOverride(slot.slotKey, buildOverride()).then(() => { setEditOpen(false); void api.generate(slot); }); }}>重绘</Button>
          </>}>
          <div style={{ display: 'grid', gap: 10 }}>
            <Field label="正面 Tags"><TextArea rows={3} value={draftScene} onChange={(e) => setDraftScene(e.target.value)} /></Field>
            <Field label="负面 Tags"><TextArea rows={2} value={draftNeg} onChange={(e) => setDraftNeg(e.target.value)} /></Field>
            <Field label="尺寸">
              <Select options={sizeOptions} value={draftSizeMode || '__global__'} onValueChange={(v) => {
                const next = v === '__global__' ? '' : v;
                setDraftSizeMode(next);
                const hit = presets.find((x) => x.id === next);
                if (hit) { setDraftW(String(hit.width)); setDraftH(String(hit.height)); }
              }} />
            </Field>
            {draftSizeMode === 'custom' ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <Field label="宽"><TextField size="sm" type="number" inputMode="numeric" value={draftW} min={64} max={4096} step={64} onChange={(e) => setDraftW(e.target.value)} /></Field>
                <Field label="高"><TextField size="sm" type="number" inputMode="numeric" value={draftH} min={64} max={4096} step={64} onChange={(e) => setDraftH(e.target.value)} /></Field>
              </div>
            ) : null}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <Field label="画师串">
                <Select options={[{ value: '__global__', label: '跟随全局' }, { value: '__none__', label: '无' }, ...api.listArtistPresets().map((p) => ({ value: p.id, label: p.name }))]}
                  value={draftPreset || '__global__'} onValueChange={(v) => setDraftPreset(v === '__global__' ? '' : v)} />
              </Field>
              <Field label="Seed"><TextField size="sm" value={draftSeed} placeholder="随机" onChange={(e) => setDraftSeed(e.target.value)} /></Field>
            </div>
          </div>
        </Dialog>
      ) : null}

      {albumOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setAlbumOpen(false); } }} title="收入相册" size="sm">
          <div style={{ display: 'grid', gap: 8 }}>
            {albums.map((g) => (
              <Button key={g.id} size="sm" onClick={() => {
                void api.addImagesToGallery(g.id, [st.activeImageId]).then(() => {
                  setAlbumOpen(false); flashTip('已入「' + g.name + '」', 1600);
                });
              }}>{g.name}（{g.imageIds.length}）</Button>
            ))}
            <div style={{ display: 'flex', gap: 6 }}>
              <span style={{ flex: 1, minWidth: 0 }}><TextField size="sm" placeholder="新相册名" value={newAlb} onChange={(e) => setNewAlb(e.target.value)} /></span>
              <Button size="sm" variant="primary" onClick={() => {
                const nm = newAlb.trim(); if (!nm) { return; }
                void api.createGallery({ name: nm, imageIds: [st.activeImageId] }).then((g) => {
                  setNewAlb(''); setAlbumOpen(false); if (g) { flashTip('已入「' + g.name + '」', 1600); }
                });
              }}>新建</Button>
            </div>
          </div>
        </Dialog>
      ) : null}

      {lightOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setLightOpen(false); } }}
          title={(imgTitle || '预览') + (meta?.width ? (' · ' + meta.width + '×' + meta.height) : '')} size="lg"
          footer={<>
            {st.history.length > 1 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginRight: 'auto', fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)' }}>
                <IconButton size="sm" variant="ghost" label="上一张" onClick={() => stepReroll(-1)}>
                  {Left ? <Left width={14} height={14} /> : '<'}
                </IconButton>
                <span>{(activeIdx + 1) + '/' + st.history.length}</span>
                <IconButton size="sm" variant="ghost" label="下一张" onClick={() => stepReroll(1)}>
                  {Right ? <Right width={14} height={14} /> : '>'}
                </IconButton>
              </span>
            ) : null}
            <Button size="sm" onClick={openAlbums}>{FolderPlus ? <FolderPlus width={14} height={14} aria-hidden="true" /> : null} 收藏</Button>
            <Button size="sm" onClick={() => void api.saveImageDownload(st.activeImageId)}>{Download ? <Download width={14} height={14} aria-hidden="true" /> : null} 下载</Button>
            <Button size="sm" variant="ghost" onClick={() => setLightOpen(false)}>关闭</Button>
          </>}>
          <div ref={lbStageRef} style={{ display: 'grid', gap: 8, touchAction: 'pan-y' }}>
            <img src={st.activeUrl} alt="" draggable={false}
              style={{ width: '100%', maxHeight: '64dvh', objectFit: 'contain', borderRadius: 'var(--k-r-md)' }} />
            {meta?.promptSnapshot ? (
              <p style={{ margin: 0, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', overflowWrap: 'anywhere' }}>
                {String(meta.promptSnapshot.model || '')} · Seed {String(meta.promptSnapshot.seed ?? '')} · Steps {String(meta.promptSnapshot.steps ?? '')} · CFG {String(meta.promptSnapshot.scale ?? '')}
                {meta.promptSnapshot.artistPresetName ? (' · ' + String(meta.promptSnapshot.artistPresetName)) : ''}
              </p>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </PortalProvider>
  ) : null;

  return (
    <div {...k('msg-image', { source: slot.source, layout: hasImg ? 'filled' : 'empty' })} data-state={st.status} data-kami-nocopy="">
      <div {...part('bar')}>
        <button type="button" {...part('btn')} onClick={() => { if (busy) { api.cancel(slot.slotKey); } else { void api.generate(slot); } }}>
          {busy ? <Spinner size="sm" label={btnText} /> : (Wand ? <Wand width={13} height={13} aria-hidden="true" /> : null)}
          <span>{btnText}</span>
        </button>
        {imgTitle ? <span {...part('status')} title={imgTitle}>{imgTitle}</span> : null}
        <div {...part('tools')}>
          {hasImg && st.history.length > 1 ? (
            <span {...part('pager')}>
              <IconButton size="sm" variant="ghost" label="上一张" onClick={() => stepReroll(-1)}>
                {Left ? <Left width={14} height={14} /> : '<'}
              </IconButton>
              <span>{(activeIdx + 1) + '/' + st.history.length}</span>
              <IconButton size="sm" variant="ghost" label="下一张" onClick={() => stepReroll(1)}>
                {Right ? <Right width={14} height={14} /> : '>'}
              </IconButton>
            </span>
          ) : null}
          <IconButton size="sm" variant="ghost" label="编辑标签" onClick={openEditor}>
            {Pen ? <Pen width={14} height={14} /> : '✎'}
          </IconButton>
          {hasImg ? (
            <>
              <IconButton size="sm" variant="ghost" label="收入相册" onClick={openAlbums}>
                {FolderPlus ? <FolderPlus width={14} height={14} /> : '+'}
              </IconButton>
              <IconButton size="sm" variant="ghost" label="删除当前图" onClick={() => {
                void api.deleteReroll(slot.slotKey, st.activeImageId).then((r) => {
                  if (r && r.keptByGallery) { flashTip('已移除（相册保留）', 1800); }
                });
              }}>
                {Trash ? <Trash width={14} height={14} /> : '删'}
              </IconButton>
            </>
          ) : null}
        </div>
      </div>

      {hasImg ? (
        <div ref={stageRef} {...part('stage')}>
          <img {...part('img')} src={st.activeUrl} alt={imgTitle || '插图'} draggable={false}
            onPointerDown={onMouseDown} onPointerMove={onMouseMove} onPointerUp={onMouseUp} onPointerCancel={onMouseUp}
            onClick={() => { if (suppressClickRef.current) { return; } setLightOpen(true); }} />
          {savedTip ? <span {...part('hint')}>{savedTip}</span> : null}
        </div>
      ) : null}

      {st.status === 'error' && st.error ? <div {...part('error')}>{st.error}</div> : null}
      {dialogs}
    </div>
  );
}
