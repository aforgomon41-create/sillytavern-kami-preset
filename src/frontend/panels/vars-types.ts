/**
 * 统一二次处理接口桥类型（供 VarsPanel 的 5 个页签共用）。
 */
import type { Live, PostProcBridge } from './toolbox-types';

export type VarModuleId = 'characters' | 'threads' | 'scene' | 'illustration';
export type VarModuleMode = 'off' | 'inline' | 'postproc';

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
  outfitCount?: number;
}

export interface VarsCharLogEntry {
  event?: string;
  note?: string;
  _round?: number;
  [k: string]: unknown;
}

export interface VarsCharEntry {
  id: string;
  name: string;
  aliases: string[];
  folder: string;
  narrative: Record<string, unknown> | null;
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
  log: VarsCharLogEntry[];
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
    upsert(id: string, narrative: Record<string, unknown> | null, visual: Record<string, unknown> | null, meta?: Record<string, unknown>): Promise<unknown>;
    remove(id: string): Promise<unknown>;
  };
  threads: {
    list(): VarsThreadEntry[];
    upsert(id: string, data: Record<string, unknown>): Promise<unknown>;
    step(id: string, delta: number): Promise<unknown>;
    remove(id: string): Promise<unknown>;
  };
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
