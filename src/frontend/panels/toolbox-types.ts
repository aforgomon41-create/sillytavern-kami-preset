/**
 * 工具箱面板（新前端）与旧脚本之间的读写桥类型。
 * 每个桥都是「快照 + 动作 + 变化订阅」：面板渲染时读 get()，操作调动作，脚本那边有变化就通知订阅者。
 * 逻辑与状态全部留在旧脚本里（60 号压缩 / 搜索，40 号其他功能 / 继承，70 号远程更新），面板只是界面。
 */

/** 变化源：version() 每次有变化就变，subscribe 返回退订函数 */
export interface Live { version(): number; subscribe(fn: () => void): () => void }

export type Role = 'system' | 'user' | 'assistant';
export interface PromptEntry { role: Role; content: string }
export interface PromptSet { head: PromptEntry[]; taskRole: Role; task: string; tail: PromptEntry[] }

/** 模型配置 + 提示词模板（压缩、手动搜索各一份；60 号 _llm-settings.js 的 createKamiLlmBridge） */
export interface LlmState {
  shared?: boolean;
  mode: 'tavern' | 'custom';
  /** 跟随酒馆时选的连接配置名；'' = 当前连接 */
  pick: string;
  profiles: Array<{ name: string; model: string }>;
  configs: string[];
  current: { name: string; source: string; apiurl: string; key: string; model: string } | null;
  models: string[] | null;
  fetching: boolean;
  prompts: PromptSet;
  templates: string[];
  template: string;
}
export interface LlmApi {
  get(): LlmState;
  mode(m: 'tavern' | 'custom'): void;
  pick(name: string): void;
  selectConfig(name: string): void;
  input(field: 'source' | 'apiurl' | 'key' | 'model', value: string): void;
  saveConfig(name: string): void;
  deleteConfig(): void;
  fetchModels(): Promise<unknown>;
  prompt(list: 'head' | 'tail' | 'task', i: number, field: 'role' | 'content', value: string): void;
  addPrompt(list: 'head' | 'tail'): void;
  removePrompt(list: 'head' | 'tail', i: number): void;
  resetTask(): void;
  switchTemplate(name: string): void;
  saveTemplate(name: string): void;
  deleteTemplate(): void;
}

export interface CompressState {
  batchOn?: boolean; keepRounds?: number; batchRounds?: number;
  roll: { ok: true; enabled: boolean; depth: number } | { ok: false; error: string };
  grandOn: boolean; threshold: number; keep: number; chunk: number;
  pins: number[]; maxFloor: number;
  blocks: Array<{ from: number; to: number; depth: number | null; text: string; suspect: boolean }>;
  pending: Array<{ from: number; to: number }>;
  orphans: number; error: string | null; notice: string[]; lorebook: string;
  entry: { ok: true; enabled: boolean; name: string } | { ok: false; error: string };
  measured: number;
  pipeline: { running: boolean; done: number; total: number };
  lastError: string | null;
}
export interface CompressApi {
  get(): CompressState;
  setHistoryMode?(mode: 'batch' | 'roll' | 'off'): Promise<unknown>;
  setRoll(on: boolean): Promise<unknown>;
  setGrand(on: boolean): Promise<unknown>;
  setNumber(key: 'keepRounds' | 'batchRounds' | 'depth' | 'threshold' | 'keep' | 'chunk', value: number): Promise<unknown>;
  run(): Promise<unknown>;
  unhideAll(): Promise<unknown>;
  clearData(): Promise<unknown>;
  addPin(n: number | string): Promise<unknown>;
  removePin(n: number): Promise<unknown>;
  refresh(reason?: string): Promise<unknown>;
  repairOrphans(): Promise<unknown>;
  setEntry(on: boolean): Promise<unknown>;
}

export interface SearchProvider { id: string; label: string; note: string; url: string; keyUrl: string; secret: string; localKey: boolean; endpoint: boolean; endpointKey: string }
export type SearchLimits = Record<string, number>;
export interface ProbeState { phase: string; state: string; running: boolean; message: string; queries: number; sources: Array<{ url: string; title: string }>; testedAt?: string | null }
export interface SearchState {
  enabled: boolean; mode: 'native' | 'service'; provider: string; providers: SearchProvider[];
  endpoints: { searxng: string; koboldcpp: string }; wikiLanguage: string;
  limits: SearchLimits; manualLimits: SearchLimits;
  hasSecret: boolean; message: string; running: boolean; manualRunning: boolean;
  system: string; defaultSystem: string; shortcut: boolean; probe: ProbeState | null;
}
export interface SearchApi {
  get(): SearchState;
  configure(patch: Partial<{ enabled: boolean; mode: string; provider: string; endpoints: Record<string, string>; wikiLanguage: string; system: string }>): void;
  limits(manual: boolean, patch: SearchLimits): SearchLimits;
  saveKey(value: string): Promise<boolean>;
  clearKey(): Promise<boolean>;
  refreshSecrets(): Promise<unknown>;
  probe(): Promise<unknown>;
  cancelProbe(): void;
}
export interface SearchProgress { phase: string; message: string; current: number; total: number; running: boolean }
export interface ManualApi {
  llm: LlmApi;
  lastTopic(v?: string): string;
  setShortcut(v: boolean): void;
  search(topic: string): Promise<unknown>;
  cancel(reason?: string): void;
  subscribeProgress(fn: (p: SearchProgress) => void): () => void;
  status(): { enabled: boolean; mode: string; running: boolean; manualRunning: boolean };
}
/** 60 号 KamiToolbox.bridge() */
export interface SolveStatusView {
  phase: string; sessionPhase?: string; mode: string; version: string; error: string; dirty?: boolean; chatId?: string; ready: boolean; characterCount: number;
}
export interface PostProcPromptConfig {
  modelAdapter: 'auto' | 'gemini' | 'ds_glm' | 'claude' | 'none';
  geminiBlockCot: boolean;
  claudePrefill: boolean;
  customAdapterHead: string;
  customAdapterTail: string;
  wardrobePrompt?: string;
  historyEnabled: boolean;
  historyCount: number;
  historyIncludeAi: boolean;
  historyIncludeUser: boolean;
  historyTrimMode: 'smart' | 'full';
  historyPerFloorChars: number;
  historyTotalChars: number;
  includeCardRef: boolean;
  includePersonaRef: boolean;
  includeWorldRef: boolean;
  worldBook: string;
  referenceChars: number;
  includePrevFloor: boolean;
  includeGlobalChars: boolean;
  includeGlobalOutfits: boolean;
  globalCharFolders: string[];
  globalOutfitFolders: string[];
}
export interface PostProcPromptPreview {
  messages: Array<{ role: string; content: string; section?: string }>;
  adapterId: string;
  activeModelName?: string;
  stats: {
    totalChars: number;
    approxTokens: number;
    historyCount: number;
    charCount: number;
    globalCharCount: number;
    outfitCount: number;
    fandomHintCount?: number;
    hasCardRef: boolean;
    references?: Array<{ title: string; chars: number; truncated: boolean }>;
    hasPrevShots: boolean;
  };
}
export interface PostProcState {
  illustration: {
    enabled: boolean;
    autoRun: boolean;
    stream: boolean;
    minChars: number;
    minCount: number;
    maxCount: number;
    presetLinked: boolean;
    allowModelSize: boolean;
    writeMode: 'solve' | 'rewrite';
    maintainWardrobe: boolean;
    injectNarrativeToMain: boolean;
    promptConfig?: PostProcPromptConfig;
    defaultWardrobePrompt?: string;
    activeModelName?: string;
    detectedAdapter?: string;
    availableWorldBooks?: string[];
    availableGlobalCharFolders?: string[];
    availableGlobalOutfitFolders?: string[];
  };
  runtime: { running: boolean; status: string; lastAt: number; lastMs: number; lastError: string; lastSummary: string; floor: number };
  solve: SolveStatusView;
}
export interface PostProcBridge {
  get(): PostProcState;
  llm: LlmApi;
  illustrationLlm?: LlmApi;
  configure(patch: Record<string, unknown>): void;
  previewPrompt?(mesIndex?: number): Promise<PostProcPromptPreview>;
  resetPromptConfig?(): void;
  setIllustrationLink(on: boolean): void;
  isPresetText2ImgOn(): boolean;
  disablePresetText2Img(): { ok?: boolean; msg?: string; alreadyOff?: boolean };
  runLatest(): Promise<unknown>;
  runFloor(idx: number): Promise<unknown>;
  cancel(): void;
}
export interface NaiConnection { id: string; name: string; baseUrl: string; apiKey: string; model: string; useStProxy: boolean }
export interface NaiVibeItem { id: string; name?: string; tensor: string | null; tensorModel?: string | null; b64?: string; thumbnail?: string; info: number; strength: number; enabled?: boolean }
export interface NaiSampling {
  steps: number; scale: number; cfgRescale: number; sampler: string; noiseSchedule: string;
  varietyBoost: boolean; decrisper: boolean; smea: boolean; smeaDyn: boolean;
  ucPreset: number; qualityToggle: boolean; transparent: boolean; seed: number;
}
export interface ArtistPreset {
  id: string; name: string; builtin?: boolean; userEdited?: boolean;
  positive: string; positiveSuffix: string; negative: string;
  vibes: NaiVibeItem[]; params: Partial<NaiSampling>;
}
export interface PreviewConfig {
  artistPrompt: string;
  artistNegative: string;
  artistSeed: number;
  artistSize: string;
}
export interface PreviewArtistTemplate {
  id: string;
  label: string;
  size: string;
  prompt: string;
}
export interface PreviewSlotState {
  status: 'idle' | 'queued' | 'encoding' | 'generating' | 'done' | 'error';
  queuePos: number;
  error: string;
  history: string[];
  activeImageId: string;
  activeUrl: string;
}
export type VisualProseZone = 'all' | 'head' | 'neck' | 'upper' | 'lower' | 'back';
export interface VisualProseSegment {
  id?: string;
  label?: string;
  text: string;
  weight?: number;
  zone?: VisualProseZone;
  enabled?: boolean;
}
export type VisualTraits = Record<string, string[]>;
export type OutfitParts = Record<string, string[]>;
export interface OutfitRecord {
  id: string;
  name: string;
  folder?: string;
  builtin?: boolean;
  parts: OutfitParts;
  prose?: VisualProseSegment[];
  uc: string[];
}
export interface VisualCharData {
  id?: string;
  builtin?: boolean;
  kind?: 'oc' | 'fandom';
  name?: string;
  folder?: string;
  aliases?: string[];
  nameTag?: string;
  copyright?: string;
  useDefaultOutfit?: boolean;
  traits?: VisualTraits;
  prose?: VisualProseSegment[];
  activeOutfitId?: string;
  outfitOverride?: { add: string[]; remove: string[] };
  defaultUc?: string[];
  role?: string;
  tier?: string;
  availability?: string;
  faction?: string;
  gender?: string;
  age?: string;
  appearance?: string;
  background?: string;
  publicPersona?: string;
  attire?: string;
  condition?: string;
  mood?: string;
  action?: string;
  motivation?: string;
  plan?: string;
  narrativeExtra?: Record<string, unknown>;
}
export interface CharTemplate extends VisualCharData {
  id: string; name: string; aliases: string[]; nameTag: string;
}
export interface SolveCharEntry {
  id: string;
  narrative: Record<string, unknown> | null;
  visual: VisualCharData | null;
}
export interface TagDictMeta { id: string; etag: string; updatedAt: number; source: string; count: number; syncing?: boolean }
export interface TagSearchResult { tag: string; zh: string; aliases?: string; category: string; notes?: string; count?: number; source?: string }
export interface FandomCharResult { tag: string; zh: string; aliases: string[]; copyright: string; copyrightZh: string; notes?: string; count?: number; source?: string }
export interface TagCatalogBridge {
  lookupZh(tag: string): { zh: string; notes?: string; count?: number } | null;
  searchTags(query: string, opts?: { category?: string; limit?: number }): TagSearchResult[];
  searchFandomCharacters(query: string, opts?: { limit?: number }): FandomCharResult[];
  searchCopyrights(query: string, opts?: { limit?: number }): Array<{ tag: string; zh: string }>;
  syncRemoteDict(kind: 'general' | 'character' | 'copyright', opts?: { force?: boolean; customUrl?: string }): Promise<{ ok: boolean; upToDate?: boolean; updated?: boolean; count?: number; etag?: string; message: string }>;
  loadCustomDict(kind: 'general' | 'character' | 'copyright', text: string): Promise<{ ok: boolean; count?: number; message: string }>;
  clearDict(kind: 'general' | 'character' | 'copyright'): Promise<boolean>;
  status(): { builtinCount: number; builtinFandomCount: number; dicts: { general: TagDictMeta; character: TagDictMeta; copyright: TagDictMeta } };
  categories(): Array<{ id: string; label: string; count: number }>;
  traitFields: Array<{ key: string; label: string; category: string }>;
  outfitFields: Array<{ key: string; label: string; category: string }>;
}
export interface GalleryItem { id: string; name: string; description: string; coverImageId: string; imageIds: string[]; createdAt: number; updatedAt: number }
export interface ImageMetaItem {
  id: string; mime: string; width: number; height: number; bytes: number; thumbBytes: number;
  chatId: string; mesIndex: number; swipeId: number; source: string; inGallery?: boolean;
  title?: string; charRefs?: string[];
  promptSnapshot: Record<string, unknown> | null; createdAt: number;
}
export interface ImageDbStats {
  totalCount: number; totalBytes: number; cacheCount: number; cacheBytes: number;
  protectedCount: number; protectedBytes: number; previewCount?: number; previewBytes?: number; galleryCount: number;
}
export interface ImageGenState {
  enabled: boolean; wrapperEnabled: boolean; openDelim: string; closeDelim: string;
  autoGenerateLatest: boolean; webpStorage: boolean;
  vibesEnabled: boolean; followPresetVibes: boolean; useWardrobe: boolean;
  solveCustomSource: string;
  concurrencyEnabled: boolean; maxConcurrency: number; minIntervalMs: number;
  presetWidth: number; presetHeight: number; allowModelSize: boolean; lockOpus1Mp: boolean;
  globalSampling: NaiSampling;
  globalPrompts: { prefix: string; suffix: string; negative: string };
  activeConnectionId: string; connections: NaiConnection[];
  fetchedModels?: Record<string, Array<{ id: string; label: string }>>;
  fetchingModelsConn?: string;
  activeArtistPresetId: string; artistPresets: ArtistPreset[];
  previewConfig?: PreviewConfig;
  previewTemplates?: PreviewArtistTemplate[];
  charTemplates: CharTemplate[];
  outfitTemplates?: OutfitRecord[];
  charFolders?: string[];
  outfitFolders?: string[];
  dismissedBuiltins?: string[];
  queue: { active: number; pending: number; limit: number };
  linkedPostProc: boolean;
  solve: SolveStatusView;
  solveCharacters: SolveCharEntry[];
  solveOutfits?: Record<string, OutfitRecord>;
  solveFolders?: { characters: string[]; outfits: string[] };
  summary: { connName: string; model: string; family: string; artistName: string };
}
export interface ImageDbBridge {
  stats(): Promise<ImageDbStats>;
  requestPersist(): Promise<boolean>;
  listImages(opts?: { chatId?: string; charRef?: string; ungroupedOnly?: boolean; includePreviews?: boolean; galleryId?: string; limit?: number; offset?: number }): Promise<{ total: number; items: ImageMetaItem[] }>;
  getImage(id: string): Promise<Record<string, unknown> | null>;
  getImageMeta?(id: string): Promise<ImageMetaItem | null>;
  ensureImageUrl(id: string, opts?: { variant?: 'thumb' | 'full'; thumb?: boolean }): Promise<string>;
  ensureImageThumbUrl?(id: string): Promise<string>;
  retainImageUrl?(id: string, opts?: { variant?: 'thumb' | 'full'; thumb?: boolean }): Promise<string>;
  releaseImageUrl?(url: string): void;
  deleteImages(ids: string[], opts?: { forceProtected?: boolean }): Promise<{ deletedCount: number; skippedProtectedCount: number }>;
  clearCache(opts?: { chatId?: string }): Promise<{ deletedCount: number; freedBytes: number; skippedProtectedCount: number }>;
  listGalleries(): Promise<GalleryItem[]>;
  createGallery(opts: { name: string; description?: string; imageIds?: string[] }): Promise<GalleryItem>;
  updateGallery(id: string, patch: { name?: string; description?: string; coverImageId?: string }): Promise<GalleryItem | null>;
  addImagesToGallery(gid: string, ids: string[]): Promise<{ gallery: GalleryItem; added: number } | null>;
  removeImagesFromGallery(gid: string, ids: string[]): Promise<GalleryItem | null>;
  removeImageFromAllGalleries?(id: string): Promise<{ removedFrom: number }>;
  deleteGallery(gid: string, opts?: { deleteUnusedImages?: boolean }): Promise<{ deletedGallery: boolean; deletedUnusedImages: number }>;
  download(id: string): Promise<boolean>;
}
export interface ImageGenBridge {
  get(section?: 'overview' | 'artist' | 'characters' | 'wardrobe' | 'gallery'): ImageGenState;
  configure(patch: Record<string, unknown>): void;
  setLinkedPostProc(on: boolean): void | { ok: boolean; msg?: string };
  isPresetText2ImgOn(): boolean;
  disablePresetText2Img(): { ok?: boolean; msg?: string; alreadyOff?: boolean };
  upsertConnection(conn: Partial<NaiConnection>): NaiConnection;
  deleteConnection(id: string): boolean;
  testConnection(id: string): Promise<{ ok: boolean; status?: number; encodeVibe?: boolean; message: string }>;
  fetchConnectionModels?(id: string): Promise<{ ok: boolean; count?: number; official?: boolean; message: string }>;
  upsertArtistPreset(p: Partial<ArtistPreset>): ArtistPreset | null;
  deleteArtistPreset(id: string): void;
  parseArtistPresetsImport(txt: string): ArtistPreset[];
  importArtistPresets(items: ArtistPreset[]): number;
  exportArtistPresets(presets: ArtistPreset[]): unknown[];
  parseNaiv4VibeFile(txt: string): NaiVibeItem | null;
  exportNaiv4VibeFile(vibe: NaiVibeItem): unknown;
  encodeVibeImage(presetId: string, file: Blob, info?: number): Promise<NaiVibeItem>;
  upsertCharTemplate(tpl: Partial<CharTemplate>): CharTemplate | null;
  deleteCharTemplate(id: string): void;
  upsertOutfitTemplate?(outfit: Partial<OutfitRecord>): OutfitRecord | null;
  deleteOutfitTemplate?(id: string): void;
  restoreBuiltinTemplates?(): { chars: number; outfits: number };
  importTspCharacters(txt: string): number;
  parseCharactersImport?(txt: string): CharTemplate[];
  importCharacters?(items: CharTemplate[], scope: 'tpl' | 'chat'): Promise<number>;
  exportCharactersData?(items: Array<CharTemplate | SolveCharEntry>): unknown;
  parseOutfitsImport?(txt: string): OutfitRecord[];
  importOutfits?(items: OutfitRecord[], scope: 'tpl' | 'chat'): Promise<number>;
  exportOutfitsData?(items: OutfitRecord[]): unknown;
  solveConnect(): Promise<boolean>;
  solveUpsertChar(id: string, narrative: Record<string, unknown> | null, visual: Record<string, unknown> | null): Promise<string>;
  solveRemoveChar(id: string): Promise<void>;
  solveUpsertOutfit?(id: string, outfit: Record<string, unknown>): Promise<string>;
  solveRemoveOutfit?(id: string): Promise<void>;
  previewKey?(kind: 'artist' | 'char' | 'outfit', id: string, scope?: 'global' | 'chat'): string;
  artFor?(scope:'global'|'chat'):import('./world-types').ArchiveArt;
  getPreviewState?(slotKey: string): PreviewSlotState;
  loadPreviewSlot?(slotKey: string): Promise<unknown>;
  subscribePreview?(slotKey: string, fn: () => void): () => void;
  cancelPreview?(slotKey: string): void;
  selectPreviewReroll?(slotKey: string, imageId: string): Promise<unknown>;
  deletePreviewReroll?(slotKey: string, imageId: string): Promise<{ keptByGallery?: boolean } | null>;
  uploadPreviewImage?(slotKey: string, file: Blob): Promise<unknown>;
  generateArtistPreview?(presetId: string): Promise<unknown>;
  generateMissingArtistPreviews?(): Promise<{ queued: number }>;
  generateCharPreview?(opts: { scope: 'global' | 'chat'; id?: string; char: VisualCharData; withOutfit?: boolean }): Promise<unknown>;
  generateOutfitPreview?(opts: { scope: 'global' | 'chat'; id?: string; outfit: OutfitRecord; modelChar?: VisualCharData | null }): Promise<unknown>;
  manageFolder?(scope: 'tpl' | 'chat', kind: 'characters' | 'outfits', action: 'create' | 'rename' | 'delete', name: string, nextName?: string): Promise<unknown> | unknown;
  tagCatalog?: TagCatalogBridge | null;
  cancelAll(): void;
  db: ImageDbBridge | null;
  models: Array<{ id: string; label: string; family: string; medium?: boolean }>;
  samplers: Array<{ value: string; label: string }>;
  schedules: Array<{ value: string; label: string }>;
  sizePresets: Array<{ id: string; label: string; width: number; height: number }>;
  inferFamily(modelId: string): string;
  countOverrides(raw: unknown): number;
  currentChatId(): string;
}
export interface ToolboxBridge extends Live {
  compress: CompressApi;
  cache?: {
    world?(): { enabled: boolean; supported: boolean; report: {
      total: number; candidates: number; moved: number; enabled: boolean; changes: number | null;
      details: Array<{ name: string; state: string; change: string }>;
    } | null };
    setWorld?(on: boolean): void;
    enabled(): boolean;
    setEnabled(on: boolean): void;
    status(): { supported: boolean; route: string; note: string };
    stats(): {
      input: number; hit: number; samples: number; rows: number;
      costUsd: number | null; costSamples: number;
      last: { input: number | null; hit: number | null; provider?: string; model?: string; costUsd?: number } | null;
    } | null;
    subscribe(fn: () => void): () => void;
  };
  llm: LlmApi;
  llmPool?: { list(): Array<{ name: string; source: string; apiurl: string; hasKey: boolean; model: string }>; get(name: string): unknown };
  search: SearchApi | null;
  manual: ManualApi | null;
  world?: import("./world-types").WorldApi | null;
  postproc?: PostProcBridge | null;
  imageGen?: ImageGenBridge | null;
  copy?: CompressCopy;
}

/** 40 号 KamiPreset.toolsBridge()：标签处理 / 常驻附加指令 / 导出纯净正文 / 清八股 */
export interface SlopRule {
  id: string;
  enabled: boolean;
  target: string;
  replacements: string[];
}
export type SlopScan =
  | { ok: false; message: string }
  | { ok: true; nothing: true; message: string }
  | { ok: true; nothing?: undefined; token: number; scope: 'current' | 'all'; floorCount: number; totalHits: number; items: Array<{ target: string; count: number }> };
export interface OtherState {
  tag: { mode: string; all: boolean; custom: string; stat: string; api: boolean };
  god: { on: boolean; text: string };
  slop?: { on: boolean; rules: SlopRule[]; stat: string; api: boolean };
}
export type TagScan =
  | { ok: false; message: string }
  | { ok: true; nothing: true; message: string }
  | { ok: true; nothing?: undefined; token: number; floor: number; groups: Array<{ lead: string; rows: Array<{ text: string; label: string }> }>; stray: number };
export interface OtherApi extends Live {
  copy: { tag: Record<string, string>; god: Record<string, string>; exp: Record<string, string>; inherit: Record<string, string>; slop?: Record<string, string>; modes: Array<{ id: string; label: string }> };
  get(): OtherState;
  setTagMode(id: string): void;
  setTagAll(on: boolean): void;
  setTagCustom(text: string): string;
  scanTag(): TagScan;
  applyTag(token: number): Promise<boolean>;
  setGod(on: boolean): boolean;
  setGodText(text: string): void;
  setSlopOn?(on: boolean): void;
  setSlopRules?(rules: SlopRule[]): SlopRule[];
  slopExamples?(): SlopRule[];
  scanSlop?(scope: 'current' | 'all'): SlopScan;
  applySlop?(token: number): Promise<boolean>;
  exportChat(from: string, to: string, aiOnly: boolean, onProgress?: (i: number, n: number) => void): Promise<{ ok: boolean; text: string }>;
}

/** 40 号 KamiPreset.updateBridge()：版本信息 / 检查更新 / 继承旧预设 */
export interface UpdateState {
  rows: Array<[string, string]>;
  running: boolean; repo: string; lastChecked: string; busy: boolean;
  inheritFrom: string; inheritAt: string;
}
export interface UpdateApi extends Live {
  copy: Record<string, string>;
  get(): UpdateState;
  check(): Promise<string>;
  presets(): { names: string[]; current: string };
  isKami(name: string): boolean;
  inherit(name: string): Promise<{ ok: boolean; text: string }>;
}

/** 70 号进度状态机的 viewOf() 结果（_update-progress.js） */
export interface UpdateView {
  status: string; stage: string; title: string; percent: number | null;
  bytesText: string; detail: string; retryText: string; canClose: boolean; canRetry: boolean;
}
/** 70 号合并计划里要裁决的一项 */
export interface MergeConflict { key: string; id?: string; name?: string; kind?: string; fields?: string[]; choice?: 'mine' | 'next' }
export interface MergePlan { conflicts: MergeConflict[]; degraded?: boolean; inherit?: boolean }

/** 压缩页文案（60 号 COPY；结构同 design/copy/compress-copy.polished.json） */
export type CompressCopy = typeof import('../../../design/copy/compress-copy.polished.json');
