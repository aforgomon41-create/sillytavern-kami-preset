/**
 * 统一变量中心接口桥类型（Schema v5 · 定义 kami-state-v3）。
 * 5 主干三态（characters / threads / world / scene / illustration）
 * + 3 角色强依附切片（char_score / char_rpg / char_nsfw）
 * + 全局防剧透模式（spoilerMode）与一键风格预设。
 */
import type { Live, PostProcBridge } from './toolbox-types';

export type VarModuleId = 'characters' | 'threads' | 'world' | 'scene' | 'illustration';
export type VarModuleMode = 'off' | 'inline' | 'postproc';
export type VarCharSliceId = 'char_score' | 'char_rpg' | 'char_nsfw';
export type VarPresetId = 'light' | 'living' | 'adventure';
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

export interface VarsCharProfile {
  ageGender?: string;
  appearance?: string;
  personality?: string;
  speech?: string;
  background?: string;
  goal?: string;
  mind?: string;
  log?: VarsLogEntry[];
  [k: string]: unknown;
}

export interface VarsCharRelation {
  score?: number;
  label?: string;
  note?: string;
  [k: string]: unknown;
}

export interface VarsCharNsfw {
  style?: string;
  prefs?: string[];
  hiddenPrefs?: string[];
  state?: string;
  [k: string]: unknown;
}

export type VarsMeterValue = string | { cur: number; max?: number; [k: string]: unknown };

export interface VarsBagItem {
  name?: string;
  count?: number;
  equipped?: boolean;
  note?: string;
  [k: string]: unknown;
}

export interface VarsCharRpg {
  rank?: string;
  meters?: Record<string, VarsMeterValue>;
  stats?: Record<string, number | string>;
  skills?: Record<string, string>;
  effects?: Record<string, string>;
  wallet?: Record<string, number>;
  bag?: Record<string, VarsBagItem>;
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
  profile?: VarsCharProfile | null;
  relations?: Record<string, VarsCharRelation> | null;
  nsfw?: VarsCharNsfw | null;
  rpg?: VarsCharRpg | null;
  narrative?: Record<string, unknown> | null;
  visual: Record<string, unknown> | null;
}

export interface VarsThreadEntry {
  id: string;
  title: string;
  actor: string;
  status: 'active' | 'dormant' | 'resolved';
  progress: number;
  maxSteps: number;
  stage: string;
  trigger: string;
  visibility: 'known' | 'hidden';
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

export interface VarsHubBridge extends Live {
  status(): VarsSolveStatus;
  getModes(): Record<VarModuleId, VarModuleMode>;
  setModuleMode(id: VarModuleId, mode: VarModuleMode): { ok: boolean; msg?: string };
  getSlices?(): Record<VarCharSliceId, boolean>;
  setSlice?(id: VarCharSliceId, enabled: boolean): { ok: boolean; msg?: string };
  applyPreset?(id: VarPresetId): { ok: boolean; msg?: string };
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
