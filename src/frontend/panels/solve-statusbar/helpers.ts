/**
 * 精简类型与纯工具函数（移植自 SOLVE src/features.ts 与 src/schema.ts）。
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Data = Record<string, Json>;

export interface ModuleSpec {
  paths: string[];
  enabled?: boolean;
  parent?: string;
  guide?: string;
  label?: string;
  exclusive?: string;
}

export interface ComputedRule {
  label: string;
  formula: string | ((value: number, parent?: Record<string, unknown>) => number);
}

export interface CompiledDefinition {
  id: string;
  version: string;
  label?: string;
  round?: string;
  entities?: Array<{ path: string; type: string; singletonId?: string }>;
  modules?: Record<string, ModuleSpec>;
  computed?: Record<string, ComputedRule>;
  prefabs?: Record<string, { type: string; data: unknown }>;
  templates?: Record<string, { type: string; data: unknown }>;
  display?: Record<string, unknown>;
  lists?: Record<string, { max: number; warn: number; label?: string }>;
  numeric?: Record<string, { maxDelta?: number }>;
  groups?: Record<string, { label?: string; migrate?: boolean }>;
}

export interface LogicalState {
  data: Record<string, unknown>;
  engineState: {
    activeModules: Record<string, boolean>;
    prefabLifecycle?: Record<string, string>;
    migration?: { group: string; from: string | null; to: string; data: Record<string, unknown> };
    settings?: {
      lists?: Record<string, { max: number; warn: number }>;
      maxDelta?: Record<string, number>;
    };
  };
}

function matchesPattern(pattern: string, parts: string[]): boolean {
  const pat = pattern.split('.');
  return pat.length === parts.length && pat.every((seg, i) => seg === '*' || seg === parts[i]);
}

function coveredPattern(pattern: string, parts: string[]): boolean {
  const pat = pattern.split('.');
  return pat.length <= parts.length && pat.every((seg, i) => seg === '*' || seg === parts[i]);
}

export function isModuleEnabled(def: CompiledDefinition, state: LogicalState, name: string): boolean {
  const mod = def.modules?.[name];
  if (!mod) return true;
  if (mod.parent && !isModuleEnabled(def, state, mod.parent)) return false;
  const active = state.engineState?.activeModules?.[name];
  return active === undefined ? mod.enabled !== false : active !== false;
}

export function dormant(def: CompiledDefinition, state: LogicalState, parts: string[]): boolean {
  const mods = def.modules ?? {};
  return Object.entries(mods).some(
    ([name, m]) => !isModuleEnabled(def, state, name) && m.paths.some((p) => coveredPattern(p, parts)),
  );
}

type Siblings = Record<string, unknown> | undefined;
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const cocMax = (key: string, base: (p: Record<string, unknown>) => number | undefined) =>
  (_value: number, p: Siblings): number => {
    if (!p) return NaN;
    const b = base(p);
    return b === undefined ? NaN : b + (num(p[key + 'Mod']) ?? 0);
  };

const FORMULAS: Record<string, (value: number, parent?: Siblings) => number> = {
  wodTranscend: (value) => (value >= 1 ? Math.floor((value - 1) / 5) : 0),
  dndModifier: (value) => Math.floor((value - 10) / 2),
  cocHpMax: cocMax('hp', (p) => {
    const con = num(p['con']);
    const siz = num(p['siz']);
    return con === undefined || siz === undefined ? undefined : Math.floor((con + siz) / 10);
  }),
  cocMpMax: cocMax('mp', (p) => {
    const pow = num(p['pow']);
    return pow === undefined ? undefined : Math.floor(pow / 5);
  }),
  cocSanMax: cocMax('san', () => 99),
};

export function computedFor(
  def: CompiledDefinition,
  parts: string[],
  value: unknown,
  parent?: Siblings,
): Array<{ label: string; value: number }> {
  if (typeof value !== 'number' || !def.computed) return [];
  const out: Array<{ label: string; value: number }> = [];
  for (const [pattern, rule] of Object.entries(def.computed)) {
    if (!matchesPattern(pattern, parts)) continue;
    const fn = typeof rule.formula === 'function' ? rule.formula : FORMULAS[rule.formula];
    if (!fn) continue;
    const result = fn(value, parent);
    if (typeof result === 'number' && Number.isFinite(result)) {
      out.push({ label: rule.label, value: result });
    }
  }
  return out;
}

export function isSafeMediaUrl(value: unknown, kind: 'image' | 'audio'): value is string {
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (!url || /[\u0000-\u001f\u007f]/u.test(url)) return false;
  if (url.startsWith('/')) {
    if (url.startsWith('//')) return false;
    const clean = url.split(/[?#]/u)[0] ?? '';
    if (clean.split('/').includes('..')) return false;
    return !/^\/api(?:\/|$)/iu.test(clean);
  }
  if (/^blob:/iu.test(url)) return true;
  if (kind === 'image') {
    return /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/iu.test(url);
  }
  if (/^data:audio\/[a-z0-9.+-]+(?:;[^,]*)?,/iu.test(url)) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeHttpOrMediaUrl(value: unknown, kind: 'image' | 'audio'): value is string {
  if (isSafeMediaUrl(value, kind)) return true;
  if (kind === 'image' && typeof value === 'string') {
    const url = value.trim();
    if (!url || /[\u0000-\u001f\u007f]/u.test(url)) return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }
  return false;
}
