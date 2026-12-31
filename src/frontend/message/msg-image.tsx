/**
 * 消息内联生图组件（msg-image，完全走 Shadow DOM 与 --k-* 令牌）：
 * - 头部含极简标题行（程序计数「图N」+ 图片名，高度随字体自然撑开）与单行紧凑控制条（按钮 + 翻页 + 图标化「编辑/收藏/删除」）。
 * - 图片区支持左右滑动切换重 roll 结果（阻止冒泡以免触发酒馆 swipe）；长按 500ms 保存原图；点击放大预览。
 * - 弹窗渲染到顶层浮层 <kami-layer> 的 portal，避免被 AI 娘装饰层、预设按钮区或输入框遮挡。
 */
import * as React from 'react';
import { k, part, PortalProvider, usePortal } from '../ds/index';
import { Button, CollapseCard, Dialog, Field, IconButton, Segmented, Select, Spinner, TextArea, TextField, ICONS } from '../ds';
import type { GalleryItem } from '../panels/toolbox-types';

export interface ImageSlotCharacter {
  ref?: string;
  name?: string;
  framing?: 'head' | 'upper' | 'cowboy' | 'full' | '';
  prompt: string;
  uc?: string;
  center?: { x: number; y: number };
  outfit?: string;
  add?: string[];
  remove?: string[];
  _frozenOverride?: { add?: string[]; remove?: string[] };
}

export interface RawPromptOverride {
  baseCaption: string;
  negativeCaption: string;
  charCaptions: Array<{ prompt: string; uc: string; center: { x: number; y: number } }>;
}

export interface ImageSlotContext {
  slotKey: string;
  mesId: number;
  swipeId: number;
  source: 'wrapper' | 'postproc';
  index: number;
  title?: string;
  parsed: {
    scene: string;
    background?: string;
    lighting?: string;
    composition?: string;
    negative: string;
    sizeHint?: string;
    presetHint?: string;
    characters: ImageSlotCharacter[];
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
  override: {
    editMode?: 'structured' | 'raw';
    parsed?: ImageSlotContext['parsed'];
    rawPrompt?: RawPromptOverride;
    artistPresetId?: string;
    sizeHint?: string;
    seed?: string | number;
  } | null;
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
  previewPrompt(slotCtx: ImageSlotContext): { model: string; family: string; width: number; height: number; baseCaption: string; negativeCaption: string; charCaptions?: Array<{ prompt: string; uc: string; center: { x: number; y: number } }>; steps: number; scale: number; sampler: string; seed: number };
  compileSlot?(slotCtx: ImageSlotContext, draftOverride?: ImageSlotState['override']): { model: string; family: string; width: number; height: number; baseCaption: string; negativeCaption: string; charCaptions: Array<{ prompt: string; uc: string; center: { x: number; y: number } }> };
  listCharacters?(): Array<{ id: string; name: string; scope: 'chat' | 'global'; kind: 'oc' | 'fandom'; activeOutfitId?: string }>;
  listOutfits?(): Array<{ id: string; name: string; scope: 'chat' | 'global' }>;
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

/** 消息插图离屏不加载：离消息区 600px 以外时拿掉 src（释放已解码的位图；data: 原图尤其占内存），靠近再挂回。
 *  没有 IntersectionObserver 的环境（旧浏览器、单测）始终按原样加载。 */
function useNearViewport(ref: React.RefObject<Element | null>, enabled: boolean, rootMargin = '600px 0px'): boolean {
  const [near, setNear] = React.useState(true);
  React.useEffect(() => {
    const el = ref.current;
    const win = el ? el.ownerDocument.defaultView as (Window & typeof globalThis) | null : null;
    const IO = win ? (win as unknown as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver : undefined;
    if (!el || !enabled || typeof IO !== 'function') { setNear(true); return; }
    const io = new IO((entries) => {
      for (const entry of entries) { setNear(!!entry.isIntersecting); }
    }, { rootMargin, threshold: 0 });
    io.observe(el);
    return () => { io.disconnect(); };
  }, [ref, enabled, rootMargin]);
  return near;
}

function parseWxH(raw: string): { w: string; h: string } {
  const m = /(\d{2,4})\s*[xX×*]\s*(\d{2,4})/.exec(raw || '');
  return m ? { w: m[1]!, h: m[2]! } : { w: '832', h: '1216' };
}

const GRID_COLS: Array<[string, number]> = [['a', 0.1], ['b', 0.3], ['c', 0.5], ['d', 0.7], ['e', 0.9]];
const GRID_ROWS: Array<[string, number]> = [['1', 0.1], ['2', 0.3], ['3', 0.5], ['4', 0.7], ['5', 0.9]];
const GRID_LABEL_MAP: Record<string, string> = {
  b3: 'b3 · 左中', d3: 'd3 · 右中', c3: 'c3 · 正中', a3: 'a3 · 极左', e3: 'e3 · 极右', c2: 'c2 · 中上', c4: 'c4 · 中下'
};
const GRID_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'auto', label: 'AI 自选' },
  { value: 'b3', label: 'b3 · 左中' },
  { value: 'd3', label: 'd3 · 右中' },
  { value: 'c3', label: 'c3 · 正中' },
  { value: 'a3', label: 'a3 · 极左' },
  { value: 'e3', label: 'e3 · 极右' },
  { value: 'c2', label: 'c2 · 中上' },
  { value: 'c4', label: 'c4 · 中下' },
  ...GRID_COLS.flatMap(([c]) => GRID_ROWS.map(([r]) => c + r)).filter((k) => !GRID_LABEL_MAP[k]).map((k) => ({ value: k, label: k }))
];

function centerToGrid(c?: { x: number; y: number }): string {
  if (!c || typeof c.x !== 'number' || typeof c.y !== 'number') { return 'auto'; }
  if (Math.abs(c.x - 0.5) < 0.02 && Math.abs(c.y - 0.5) < 0.02) { return 'auto'; }
  let bestCol = 'c', bestDx = 9;
  for (const [k, v] of GRID_COLS) { const d = Math.abs(c.x - v); if (d < bestDx) { bestDx = d; bestCol = k; } }
  let bestRow = '3', bestDy = 9;
  for (const [k, v] of GRID_ROWS) { const d = Math.abs(c.y - v); if (d < bestDy) { bestDy = d; bestRow = k; } }
  return bestCol + bestRow;
}
function gridToCenter(code: string): { x: number; y: number } {
  const s = String(code || '').trim().toLowerCase();
  if (!s || s === 'auto') { return { x: 0.5, y: 0.5 }; }
  const col = GRID_COLS.find(([k]) => k === s[0])?.[1] ?? 0.5;
  const row = GRID_ROWS.find(([k]) => k === s[1])?.[1] ?? 0.5;
  return { x: col, y: row };
}
function splitWeightedList(raw: string): string[] {
  const s = String(raw || '');
  const out: string[] = [];
  let cur = '', inNum = false, depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === ':' && s[i + 1] === ':') {
      cur += '::'; i++;
      if (!inNum) { if (/[-+]?\d+(?:\.\d+)?::$/.test(cur)) { inNum = true; } }
      else { inNum = false; }
      continue;
    }
    if (!inNum && (ch === '{' || ch === '[')) { depth++; cur += ch; continue; }
    if (!inNum && (ch === '}' || ch === ']') && depth > 0) { depth--; cur += ch; continue; }
    if (!inNum && depth === 0 && (ch === ',' || ch === '，' || ch === '\n')) {
      const tr = cur.trim().replace(/^,+|,+$/g, '').trim();
      if (tr) { out.push(tr); }
      cur = ''; continue;
    }
    cur += ch;
  }
  const tail = cur.trim().replace(/^,+|,+$/g, '').trim();
  if (tail) { out.push(tail); }
  return out;
}

interface DraftCharCard {
  ref: string;
  name: string;
  framing: '' | 'head' | 'upper' | 'cowboy' | 'full';
  outfit: string;
  origOutfit: string;
  _frozenOverride?: { add?: string[]; remove?: string[] };
  add: string;
  remove: string;
  grid: string;
  prompt: string;
  uc: string;
}
const FRAMING_OPTIONS: Array<{ value: 'full' | 'cowboy' | 'upper' | 'head'; label: string }> = [
  { value: 'full', label: '全身（默认）' },
  { value: 'cowboy', label: '七分 · 膝上（去鞋）' },
  { value: 'upper', label: '半身 · 腰上（去下装鞋袜）' },
  { value: 'head', label: '头像 · 特写（仅头颈领口）' }
];
const FRAMING_META_MAP: Record<string, string> = {
  head: '头像', upper: '半身', cowboy: '七分', full: '全身'
};
interface DraftRawChar {
  grid: string;
  prompt: string;
  uc: string;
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

export function MsgImageCard({ api, slot, seq, total: _total, dialogPortal }: { api: ImageSlotApi; slot: ImageSlotContext; seq?: number; total?: number; dialogPortal?: HTMLElement | null }): React.JSX.Element {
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
  const [draftBg, setDraftBg] = React.useState('');
  const [draftLighting, setDraftLighting] = React.useState('');
  const [draftComposition, setDraftComposition] = React.useState('');
  const [draftNeg, setDraftNeg] = React.useState('');
  const [draftChars, setDraftChars] = React.useState<DraftCharCard[]>([]);
  const [draftMode, setDraftMode] = React.useState<'structured' | 'raw'>('structured');
  const [rawDirty, setRawDirty] = React.useState(false);
  const [rawBase, setRawBase] = React.useState('');
  const [rawNeg, setRawNeg] = React.useState('');
  const [rawChars, setRawChars] = React.useState<DraftRawChar[]>([]);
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
  const stageNear = useNearViewport(stageRef, hasImg);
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

  const order = typeof seq === 'number' && seq >= 1 ? Math.floor(seq) : ((slot.index || 0) + 1);
  const orderLabel = '图' + order;
  const rawTitle = (slot.title || '').trim();
  const cleanTitle = rawTitle.replace(/^图\s*\d+\s*(?:[:：\-—·.、]|\s)+/, '').replace(/^图\s*\d+$/, '').trim();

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
  React.useEffect(() => { if (!hasImg && lightOpen) { setLightOpen(false); } }, [hasImg, lightOpen]);
  React.useEffect(() => { if (!st.activeImageId && albumOpen) { setAlbumOpen(false); } }, [st.activeImageId, albumOpen]);

  const toDraftChar = (c: ImageSlotCharacter): DraftCharCard => ({
    ref: c.ref || '',
    name: c.name || '',
    framing: (c.framing === 'head' || c.framing === 'upper' || c.framing === 'cowboy' || c.framing === 'full') ? c.framing : '',
    outfit: c.outfit || '',
    origOutfit: c.outfit || '',
    ...(c._frozenOverride ? { _frozenOverride: { add: [...(c._frozenOverride.add || [])], remove: [...(c._frozenOverride.remove || [])] } } : {}),
    add: Array.isArray(c.add) ? c.add.join(', ') : '',
    remove: Array.isArray(c.remove) ? c.remove.join(', ') : '',
    grid: centerToGrid(c.center),
    prompt: c.prompt || '',
    uc: c.uc || ''
  });

  const buildStructuredChars = (cards: DraftCharCard[]): ImageSlotCharacter[] => cards.map((c) => {
    const addTags = splitWeightedList(c.add);
    const remTags = splitWeightedList(c.remove);
    const nextOutfit = c.outfit.trim();
    const keepOv = nextOutfit === c.origOutfit && c._frozenOverride;
    return {
      ref: c.ref.trim(),
      ...(c.name.trim() ? { name: c.name.trim() } : {}),
      ...(c.framing ? { framing: c.framing } : {}),
      center: gridToCenter(c.grid),
      outfit: nextOutfit,
      ...(keepOv ? { _frozenOverride: { add: [...(c._frozenOverride!.add || [])], remove: [...(c._frozenOverride!.remove || [])] } } : {}),
      add: addTags,
      remove: remTags,
      prompt: c.prompt.trim(),
      uc: c.uc.trim()
    };
  });

  const currentSizeHint = (): string => {
    const wNum = Math.max(64, Math.min(4096, Math.round(Number(draftW) || 832)));
    const hNum = Math.max(64, Math.min(4096, Math.round(Number(draftH) || 1216)));
    return draftSizeMode === 'custom' ? (wNum + 'x' + hNum) : draftSizeMode;
  };

  const buildStructuredOverride = (): NonNullable<ImageSlotState['override']> => {
    const sizeHint = currentSizeHint();
    const chars = buildStructuredChars(draftChars);
    return {
      editMode: 'structured',
      parsed: {
        ...(st.override?.parsed || slot.parsed),
        scene: draftScene,
        background: draftBg,
        lighting: draftLighting,
        composition: draftComposition,
        negative: draftNeg,
        sizeHint,
        characters: chars,
        isMultiChar: chars.length > 0
      },
      ...(draftPreset ? { artistPresetId: draftPreset } : {}),
      ...(sizeHint ? { sizeHint } : {}),
      ...(draftSeed.trim() ? { seed: Number(draftSeed) } : {})
    };
  };

  const compileRawFromStructured = (ovArg?: ImageSlotState['override']): void => {
    const compiled = api.compileSlot
      ? api.compileSlot(slot, ovArg || buildStructuredOverride())
      : api.previewPrompt(slot);
    setRawBase(compiled.baseCaption || '');
    setRawNeg(compiled.negativeCaption || '');
    setRawChars((compiled.charCaptions || []).map((c) => ({
      grid: centerToGrid(c.center),
      prompt: c.prompt || '',
      uc: c.uc || ''
    })));
    setRawDirty(false);
  };

  const openEditor = (): void => {
    const p = st.override?.parsed || slot.parsed;
    setDraftScene(p.scene || '');
    setDraftBg(p.background || '');
    setDraftLighting(p.lighting || '');
    setDraftComposition(p.composition || '');
    setDraftNeg(p.negative || '');
    setDraftChars((Array.isArray(p.characters) ? p.characters : []).map(toDraftChar));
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
    if (st.override?.editMode === 'raw' && st.override.rawPrompt) {
      setDraftMode('raw');
      setRawBase(st.override.rawPrompt.baseCaption || '');
      setRawNeg(st.override.rawPrompt.negativeCaption || '');
      setRawChars((st.override.rawPrompt.charCaptions || []).map((c) => ({
        grid: centerToGrid(c.center),
        prompt: c.prompt || '',
        uc: c.uc || ''
      })));
      setRawDirty(true);
    } else {
      setDraftMode('structured');
      setRawBase('');
      setRawNeg('');
      setRawChars([]);
      setRawDirty(false);
    }
    setEditOpen(true);
  };
  const openAlbums = (): void => {
    void api.listGalleries().then((list) => { setAlbums(list); setAlbumOpen(true); });
  };

  const buildOverride = (): ImageSlotState['override'] => {
    if (draftMode === 'raw') {
      const sizeHint = currentSizeHint();
      const sp = buildStructuredOverride().parsed;
      return {
        editMode: 'raw',
        ...(sp ? { parsed: sp } : {}),
        rawPrompt: {
          baseCaption: rawBase,
          negativeCaption: rawNeg,
          charCaptions: rawChars
            .map((c) => ({ prompt: c.prompt.trim(), uc: c.uc.trim(), center: gridToCenter(c.grid) }))
            .filter((c) => !!c.prompt)
        },
        ...(draftPreset ? { artistPresetId: draftPreset } : {}),
        ...(sizeHint ? { sizeHint } : {}),
        ...(draftSeed.trim() ? { seed: Number(draftSeed) } : {})
      };
    }
    return buildStructuredOverride();
  };

  const switchEditMode = (next: 'structured' | 'raw'): void => {
    if (next === draftMode) { return; }
    if (next === 'raw' && !rawDirty) {
      compileRawFromStructured();
    }
    setDraftMode(next);
  };

  const updateCharCard = (idx: number, patch: Partial<DraftCharCard>): void => {
    setDraftChars((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    setRawDirty(false);
  };
  const updateRawChar = (idx: number, patch: Partial<DraftRawChar>): void => {
    setRawChars((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    setRawDirty(true);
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

  const libChars = editOpen && api.listCharacters ? api.listCharacters() : [];
  const libOutfits = editOpen && api.listOutfits ? api.listOutfits() : [];
  const outfitSelectOptions = [
    { value: '__default__', label: '跟随角色当前穿搭' },
    ...libOutfits.map((o) => ({ value: o.id, label: (o.scope === 'chat' ? '[聊天] ' : '[全局] ') + o.name }))
  ];
  const commonParamsBlock = (
    <>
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
        <Field label={draftMode === 'raw' ? '画师串（采样/氛围）' : '画师串'}>
          <Select options={[{ value: '__global__', label: '跟随全局' }, { value: '__none__', label: '无' }, ...api.listArtistPresets().map((p) => ({ value: p.id, label: p.name }))]}
            value={draftPreset || '__global__'} onValueChange={(v) => { setDraftPreset(v === '__global__' ? '' : v); if (draftMode === 'structured') { setRawDirty(false); } }} />
        </Field>
        <Field label="Seed"><TextField size="sm" value={draftSeed} placeholder="随机" onChange={(e) => setDraftSeed(e.target.value)} /></Field>
      </div>
    </>
  );

  const dialogs = (editOpen || albumOpen || lightOpen) ? (
    <PortalProvider container={topPortal}>
      {editOpen ? (
        <Dialog clean open onOpenChange={(o) => { if (!o) { setEditOpen(false); } }}
          title={cleanTitle ? ('编辑标签 · ' + orderLabel + ' ' + cleanTitle) : ('编辑标签 · ' + orderLabel)} size="lg"
          footer={<>
            {st.override ? (
              <Button size="sm" variant="ghost" style={{ marginRight: 'auto' }} onClick={() => {
                void api.updateOverride(slot.slotKey, null).then(() => setEditOpen(false));
              }}>恢复原始</Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => setEditOpen(false)}>取消</Button>
            <Button size="sm" onClick={() => { void api.updateOverride(slot.slotKey, buildOverride()).then(() => setEditOpen(false)); }}>保存</Button>
            <Button size="sm" variant="primary" onClick={() => { void api.updateOverride(slot.slotKey, buildOverride()).then(() => { setEditOpen(false); void api.generate(slot); }); }}>重绘</Button>
          </>}>
          <div style={{ display: 'grid', gap: 10, maxHeight: '64dvh', overflowY: 'auto', paddingRight: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <Segmented size="sm" label="编辑模式" value={draftMode}
                options={[{ value: 'structured', label: '结构化编辑' }, { value: 'raw', label: '整体提示词' }]}
                onValueChange={(v) => switchEditMode(v as 'structured' | 'raw')} />
              {draftMode === 'raw' ? (
                <Button size="sm" variant="ghost" onClick={() => compileRawFromStructured()}>从结构重算</Button>
              ) : null}
            </div>

            {draftMode === 'structured' ? (
              <>
                <Field label="主体与镜头 (scene)"><TextArea rows={2} value={draftScene} onChange={(e) => { setDraftScene(e.target.value); setRawDirty(false); }} /></Field>
                <Field label="背景与景深 (background)"><TextArea rows={2} value={draftBg} placeholder="地点、道具、环境粒子、虚化景深" onChange={(e) => { setDraftBg(e.target.value); setRawDirty(false); }} /></Field>
                <Field label="光影与色调 (lighting)"><TextArea rows={2} value={draftLighting} placeholder="主光源方向/色温、阴影反差、高光" onChange={(e) => { setDraftLighting(e.target.value); setRawDirty(false); }} /></Field>
                <Field label="空间构图句 (composition · 选填)"><TextArea rows={2} value={draftComposition} placeholder="1 句简洁英文自然语言钉死多人空间方位与接触关系" onChange={(e) => { setDraftComposition(e.target.value); setRawDirty(false); }} /></Field>
                <Field label="全局负面 (negative)"><TextArea rows={2} value={draftNeg} onChange={(e) => { setDraftNeg(e.target.value); setRawDirty(false); }} /></Field>

                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <strong style={{ fontSize: 'var(--k-fs-xs)' }}>角色分栏（{draftChars.length}）</strong>
                    <Button size="sm" variant="ghost" onClick={() => {
                      setDraftChars((prev) => [...prev, { ref: '', name: '', framing: '', outfit: '', origOutfit: '', add: '', remove: '', grid: 'auto', prompt: '', uc: '' }]);
                      setRawDirty(false);
                    }}>+ 添加角色</Button>
                  </div>
                  {draftChars.map((ch, idx) => {
                    const matchedChar = libChars.find((x) => x.id === ch.ref);
                    const charLabel = matchedChar ? matchedChar.name : (ch.name || ch.ref || ('角色 #' + (idx + 1)));
                    const charOptions = [
                      { value: '__none__', label: '不使用角色库 / 手写' },
                      ...libChars.map((x) => ({ value: x.id, label: (x.scope === 'chat' ? '[聊天] ' : '[全局] ') + x.name })),
                      ...(ch.ref && !matchedChar ? [{ value: ch.ref, label: ch.ref + '（当前）' }] : [])
                    ];
                    const showFandomDefault = matchedChar?.kind === 'fandom' || ch.outfit === '__fandom_default__';
                    const baseOutfitOpts = showFandomDefault
                      ? [outfitSelectOptions[0]!, { value: '__fandom_default__', label: '同人原作默认常服' }, ...outfitSelectOptions.slice(1)]
                      : outfitSelectOptions;
                    const outfitOpts = ch.outfit && ch.outfit !== '__fandom_default__' && !libOutfits.some((o) => o.id === ch.outfit)
                      ? [...baseOutfitOpts, { value: ch.outfit, label: ch.outfit + '（当前）' }]
                      : baseOutfitOpts;
                    return (
                      <CollapseCard key={idx} persist={false} defaultOpen={draftChars.length <= 2 || idx === 0}
                        title={charLabel} meta={(ch.framing && ch.framing !== 'full' ? (FRAMING_META_MAP[ch.framing] + ' · ') : '') + (ch.outfit ? '指定衣柜' : (ch.add.trim() ? '自定义服装' : '跟随角色默认'))}>
                        <div style={{ display: 'grid', gap: 8 }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                            <Field label="角色引用">
                              <Select size="sm" options={charOptions} value={ch.ref || '__none__'}
                                onValueChange={(v) => updateCharCard(idx, { ref: v === '__none__' ? '' : v })} />
                            </Field>
                            <Field label="站位">
                              <Select size="sm" options={GRID_OPTIONS} value={ch.grid || 'auto'}
                                onValueChange={(v) => updateCharCard(idx, { grid: v })} />
                            </Field>
                          </div>
                          <Field label="取景框（自动裁剪角色库与衣柜多余部位）">
                            <Select size="sm" options={FRAMING_OPTIONS} value={ch.framing || 'full'}
                              onValueChange={(v) => updateCharCard(idx, { framing: v === 'full' ? '' : (v as DraftCharCard['framing']) })} />
                          </Field>
                          <Field label="指定衣服串（留空则无衣柜，以「增补/服装」为准）">
                            <Select size="sm" options={outfitOpts} value={ch.outfit || '__default__'}
                              onValueChange={(v) => updateCharCard(idx, { outfit: v === '__default__' ? '' : v })} />
                          </Field>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                            <Field label={ch.outfit ? '临时增补 / 暴露 (add)' : '自定义服装 / 暴露 (add)'}><TextField size="sm" value={ch.add} placeholder="逗号分隔" onChange={(e) => updateCharCard(idx, { add: e.target.value })} /></Field>
                            <Field label="临时移除遮挡 (remove)"><TextField size="sm" value={ch.remove} placeholder="逗号分隔" onChange={(e) => updateCharCard(idx, { remove: e.target.value })} /></Field>
                          </div>
                          <Field label="角色动作与表情 (prompt)"><TextArea rows={2} value={ch.prompt} onChange={(e) => updateCharCard(idx, { prompt: e.target.value })} /></Field>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                            <span style={{ flex: 1, minWidth: 0 }}>
                              <Field label="角色负面 (uc)"><TextField size="sm" value={ch.uc} onChange={(e) => updateCharCard(idx, { uc: e.target.value })} /></Field>
                            </span>
                            <Button size="sm" variant="danger" onClick={() => { setDraftChars((prev) => prev.filter((_, i) => i !== idx)); setRawDirty(false); }}>删除</Button>
                          </div>
                        </div>
                      </CollapseCard>
                    );
                  })}
                </div>
                {commonParamsBlock}
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: 'var(--k-fs-xs)', color: 'var(--k-on-muted)', lineHeight: 1.5 }}>
                  直改最终发送给 NovelAI 的完整提示词；保存后将按此处内容原样发送，不再重复拼接画师串与衣柜。
                </p>
                <Field label="整体正向提示词 (baseCaption)"><TextArea rows={4} value={rawBase} onChange={(e) => { setRawBase(e.target.value); setRawDirty(true); }} /></Field>
                <Field label="整体负面提示词 (negativeCaption)"><TextArea rows={2} value={rawNeg} onChange={(e) => { setRawNeg(e.target.value); setRawDirty(true); }} /></Field>
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <strong style={{ fontSize: 'var(--k-fs-xs)' }}>分角色完整提示词（{rawChars.length}）</strong>
                    <Button size="sm" variant="ghost" onClick={() => { setRawChars((prev) => [...prev, { grid: 'auto', prompt: '', uc: '' }]); setRawDirty(true); }}>+ 添加分栏</Button>
                  </div>
                  {rawChars.map((rc, idx) => (
                    <div key={idx} style={{ display: 'grid', gap: 6, padding: 8, borderRadius: 'var(--k-r-sm)', background: 'var(--k-surface-1)', border: 'var(--k-border-w) solid var(--k-divider)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 'var(--k-fs-xs)', flexShrink: 0 }}>角色 #{idx + 1}</strong>
                        <span style={{ width: 132 }}>
                          <Select size="sm" aria-label={'角色 #' + (idx + 1) + ' 站位'} options={GRID_OPTIONS} value={rc.grid || 'auto'}
                            onValueChange={(v) => updateRawChar(idx, { grid: v })} />
                        </span>
                        <Button size="sm" variant="danger" style={{ marginLeft: 'auto' }} onClick={() => { setRawChars((prev) => prev.filter((_, i) => i !== idx)); setRawDirty(true); }}>删除</Button>
                      </div>
                      <Field label="完整正向词"><TextArea rows={3} value={rc.prompt} onChange={(e) => updateRawChar(idx, { prompt: e.target.value })} /></Field>
                      <Field label="角色负面 (uc)"><TextField size="sm" value={rc.uc} onChange={(e) => updateRawChar(idx, { uc: e.target.value })} /></Field>
                    </div>
                  ))}
                </div>
                {commonParamsBlock}
              </>
            )}
          </div>
        </Dialog>
      ) : null}

      {albumOpen && !!st.activeImageId ? (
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

      {lightOpen && hasImg ? (
        <Dialog clean open dismissOnOutsideClick onOpenChange={(o) => { if (!o) { setLightOpen(false); } }}
          title={(cleanTitle ? (orderLabel + ' · ' + cleanTitle) : orderLabel) + (meta?.width ? (' · ' + meta.width + '×' + meta.height) : '')} size="lg"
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
            <img src={st.activeUrl} alt="" draggable={false} decoding="async"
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
      <div {...part('head')}>
        <div {...part('caption')}>
          <span {...part('index')}>{orderLabel}</span>
          {cleanTitle ? <span {...part('title')} title={cleanTitle}>{cleanTitle}</span> : null}
        </div>
        <div {...part('bar')}>
          <button type="button" {...part('btn')} onClick={() => { if (busy) { api.cancel(slot.slotKey); } else { void api.generate(slot); } }}>
            {busy ? <Spinner size="sm" label={btnText} /> : (Wand ? <Wand width={13} height={13} aria-hidden="true" /> : null)}
            <span>{btnText}</span>
          </button>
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
      </div>

      {hasImg ? (
        <div ref={stageRef} {...part('stage')}>
          <img {...part('img')} {...(stageNear ? { src: st.activeUrl } : {})} data-kami-img-deferred={stageNear ? undefined : ''} loading="lazy" decoding="async"
            alt={cleanTitle || orderLabel} draggable={false}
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
