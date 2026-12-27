/**
 * 统一变量中心接口桥类型（Schema v6 · 定义 kami-official-v1）。
 * 6 大顶层三态模块（scene / characters / threads / map / world / illustration）
 * + 3 角色子开关（rp / assets / nsfw）
 * + 2 互斥组（attributes: attr_none/attr_dnd/attr_wod/attr_fate/attr_fu/attr_coc；scales: scale_num/scale_text）
 * + 全局防剧透模式（spoilerMode）+ 命名设置存档（settingsPresets）。
 */
import type { Live, PostProcBridge } from './toolbox-types';
import type { CompiledDefinition, Json, LogicalState } from './solve-statusbar/helpers';

export type VarModuleId = 'scene' | 'characters' | 'threads' | 'map' | 'world' | 'illustration';
export type VarModuleMode = 'off' | 'inline' | 'postproc';
export type VarCharSliceId = 'drives' | 'social' | 'rp' | 'assets' | 'nsfw';
export type VarWorldSliceId = 'lore' | 'factions' | 'buildings';
export type VarSliceId = VarCharSliceId | VarWorldSliceId;
export type VarAttrSystemId = 'attr_none' | 'attr_dnd' | 'attr_wod' | 'attr_fate' | 'attr_fu' | 'attr_coc';
export type VarScaleModeId = 'scale_num' | 'scale_text';
export type VarThreadKind = 'known' | 'hidden' | 'parallel';
export type VarCharTier = '主角' | '核心' | '配角' | '龙套';
export type VarWorldKind = '地点' | '势力' | '设定' | '秘密' | '器物';

export interface VarsSolveStatus {
  phase: string;
  sessionPhase?: string;
  mode: string;
  version: string;
  schemaVersion?: number;
  defId?: string;
  round?: number;
  error: string;
  dirty?: boolean;
  chatId?: string;
  ready: boolean;
  characterCount: number;
  threadCount?: number;
  worldCount?: number;
  outfitCount?: number;
}

export interface VarsLogEntry {
  round?: number;
  text?: string;
  event?: string;
  note?: string;
  _round?: number;
  [k: string]: unknown;
}

export interface VarsCharEntry {
  id: string;
  name: string;
  aliases: string[];
  tier?: string;
  role?: string;
  status?: string;
  folder: string;
  profile?: Record<string, unknown> | null;
  relations?: Record<string, Record<string, unknown>> | null;
  nsfw?: Record<string, unknown> | null;
  rpg?: Record<string, unknown> | null;
  narrative?: Record<string, unknown> | null;
  visual: Record<string, unknown> | null;
}

export interface VarsThreadEntry {
  id: string;
  title: string;
  actor: string;
  status: 'active' | 'paused' | 'dormant' | 'resolved' | 'failed';
  progress: number;
  maxSteps: number;
  stage: string;
  trigger: string;
  visibility: VarThreadKind;
  links?: string[];
  log: VarsLogEntry[];
}

export interface VarsWorldEntry {
  id: string;
  name: string;
  kind: VarWorldKind | string;
  summary: string;
  secret: string;
  known: boolean;
  status: string;
  parent: string | null;
  links: string[];
  source: '剧情' | '玩家';
}

export interface VarsSceneState {
  calendar: string;
  year: string;
  month: string;
  day: string;
  weekday: string;
  festival: string;
  hour: string;
  minute: string;
  region: string;
  place: string;
  weather: string;
  temperature: string;
  present: string[];
  locationId?: string | null;
}

export interface VarsFeedbackItem {
  level?: string;
  code?: string;
  message?: string;
  path?: string;
}

export interface VarsCommitItem {
  id?: string;
  commitId?: string;
  parentId?: string | null;
  round?: number;
  source?: string;
  summary?: string;
  label?: string;
  floor?: number;
  timestamp?: number;
  createdAt?: number;
  [k: string]: unknown;
}

export interface VarsSettingsPresetItem {
  id: string;
  name: string;
  savedAt?: number;
  updatedAt?: number;
  modes?: Partial<Record<VarModuleId, VarModuleMode>>;
  slices?: Partial<Record<VarCharSliceId, boolean>>;
  attrSystem?: VarAttrSystemId;
  scaleMode?: VarScaleModeId;
  spoilerMode?: boolean;
  [k: string]: unknown;
}

export interface VarsSettingsPresetsApi {
  list(): VarsSettingsPresetItem[];
  save(name: string): { ok: boolean; id?: string; error?: string };
  overwrite?(id: string): { ok: boolean; error?: string };
  apply(id: string): Promise<{ ok: boolean; error?: string }>;
  remove(id: string): unknown;
}

export interface VarsHubBridge extends Live {
  status(): VarsSolveStatus;
  getModes(): Record<VarModuleId, VarModuleMode>;
  setModuleMode(id: VarModuleId, mode: VarModuleMode): { ok: boolean; msg?: string };
  getSlices?(): Partial<Record<VarSliceId | 'char_rpg' | 'char_nsfw', boolean>>;
  setSlice?(id: VarSliceId, enabled: boolean): { ok: boolean; msg?: string };
  saveSlicesAsGlobalDefault?(): { ok: boolean };
  getHideDormantTabs?(): boolean;
  setHideDormantTabs?(val: boolean): boolean;
  ensureUserCharacter?(opts?: { name?: string; intro?: string }): Promise<{ ok: boolean; created?: boolean; existed?: boolean; id?: string; name?: string; error?: string }>;
  mergeEntities?(collection: 'characters' | 'places', keepId: string, dropId: string): Promise<{ ok: boolean; error?: string }>;
  getAttrSystem?(): VarAttrSystemId;
  setAttrSystem?(id: VarAttrSystemId): { ok: boolean; msg?: string };
  getScaleMode?(): VarScaleModeId;
  setScaleMode?(id: VarScaleModeId): { ok: boolean; msg?: string };
  settingsPresets?: VarsSettingsPresetsApi | null;
  getDefinition?(): CompiledDefinition | null;
  getLogicalState?(): LogicalState | null;
  getComputed?(): Record<string, Array<{ label: string; value: number }>>;
  getDisplay?(): Record<string, unknown> | null;
  getMigration?(): { group: string; from: string | null; to: string; data: Record<string, unknown> } | undefined;
  getPendingNarrations?(): string[];
  runUserAction?(req: { ops: Json[]; narrate?: string }): Promise<{ ok: true } | { ok: false; error: string }>;
  getFilteredContext?(opts?: { activeModules?: string[]; includeListWarnings?: boolean }): {
    schema: string;
    guide: string;
    migration: string;
    warnings: string[];
  };
  getSpoilerMode?(): boolean;
  setSpoilerMode?(val: boolean): boolean;
  getPostProcEnabledModules(): VarModuleId[];
  getInlineSolveModules(): VarModuleId[];
  getSolveCustomSource(): string;
  setSolveCustomSource(url: string): string;
  getForceInjectNarrative(): boolean;
  setForceInjectNarrative(v: boolean): boolean;
  getSettings(): Record<string, unknown> | null;
  setSettings(patch: Record<string, unknown>): Promise<unknown>;
  getModules(): Array<{ name: string; enabled: boolean; label?: string }>;
  getRound(): number;
  reconnect(): Promise<boolean>;
  postproc?: PostProcBridge | null;
  characters: {
    list(): VarsCharEntry[];
    upsert(id: string, data: Record<string, unknown> | null, visual: Record<string, unknown> | null, meta?: Record<string, unknown>): Promise<unknown>;
    remove(id: string): Promise<unknown>;
  };
  threads: {
    list(): VarsThreadEntry[];
    upsert(id: string, data: Record<string, unknown>): Promise<unknown>;
    step(id: string, delta: number): Promise<unknown>;
    remove(id: string): Promise<unknown>;
  };
  world?: {
    list(): VarsWorldEntry[];
    upsert(id: string, data: Record<string, unknown>): Promise<unknown>;
    remove(id: string): Promise<unknown>;
  };
  transferWallet?(fromId: string, toId: string, currency: string, amount: number): Promise<unknown>;
  scene: {
    getCurrent(): VarsSceneState | null;
    updateCurrent(patch: Partial<VarsSceneState>): Promise<unknown>;
  };
  getPromptInjections(): {
    stateBlock: string;
    schemaBlock: string;
    guideBlock: string;
    feedbackBlock: string;
  };
  getLastFeedback(): VarsFeedbackItem[];
  getContextPreview(opts?: { view?: string }): Record<string, unknown> | string | null;
  previewOps(ops: unknown): Promise<unknown>;
  submitOps(ops: unknown): Promise<unknown>;
  getHistory(): VarsCommitItem[];
  inspectCommit(id: string): Promise<unknown>;
  compareCommits(a: string, b: string): Promise<unknown>;
  undoUser(): Promise<unknown>;
  reprocessLatest(): Promise<unknown>;
  rebuild(): Promise<unknown>;
  openImagePanel?(subTab?: string): void;
  copy?: unknown;
}
