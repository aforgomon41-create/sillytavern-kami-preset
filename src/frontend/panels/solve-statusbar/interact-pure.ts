/**
 * 声明式交互纯函数（严格 TS 版，移植自 SOLVE src/interact.ts）。
 */
import type { Json } from './helpers';

export type Scalar = string | number | boolean | null;
export type Vars = Record<string, Json>;
export type Compare = {
  eq?: Scalar;
  ne?: Scalar;
  gt?: number | string;
  gte?: number | string;
  lt?: number | string;
  lte?: number | string;
  empty?: boolean;
};
export type Cond = Record<string, Scalar | Compare>;

export interface EditSpec {
  owner?: 'user';
  narrate?: string | [string, string];
  when?: Cond;
}

export interface AskSpec {
  label: string;
  pick?: string;
  within?: string;
  not?: string;
  filter?: Cond[];
  number?: { min?: number | string; max?: number | string; default?: number | string };
  text?: { placeholder?: string; optional?: boolean };
  when?: Cond;
}

export interface ActionSpec {
  label: string | [string, string];
  toggle?: string;
  ops?: Json[];
  when?: Cond;
  owner?: 'user';
  module?: string;
  ask?: Record<string, AskSpec>;
  confirm?: string;
  narrate?: string | [string, string];
  tone?: 'danger';
}

export interface CreateSpec {
  label: string;
  fields: string[];
  set?: Record<string, Json>;
  narrate?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isEmpty = (v: unknown): boolean =>
  v === undefined || v === null || v === ''
  || (Array.isArray(v) && !v.length)
  || (isObj(v) && !Object.keys(v).length);

const TOKEN = /^\{([\w.$@]+)\}$/u;

export function fill(value: Json | undefined, vars: Vars): Json {
  if (typeof value === 'string') {
    const whole = TOKEN.exec(value);
    if (whole && Object.prototype.hasOwnProperty.call(vars, whole[1]!)) return vars[whole[1]!]!;
    return value.replace(/\{([\w.$@]+)\}/gu, (raw, k: string) =>
      Object.prototype.hasOwnProperty.call(vars, k) && vars[k] !== null && vars[k] !== undefined
        ? String(vars[k])
        : raw,
    );
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, vars));
  if (isObj(value)) {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value)) {
      out[String(fill(k, vars))] = fill(v as Json, vars);
    }
    return out;
  }
  return value ?? null;
}

function cmp(actual: unknown, want: Scalar | Compare, vars: Vars): boolean {
  if (want === null || typeof want !== 'object') {
    const w = typeof want === 'string' ? fill(want, vars) : want;
    return (actual ?? null) === w || (w === false && actual === undefined);
  }
  const num = (v: unknown) => {
    const r = typeof v === 'string' ? Number(fill(v, vars)) : Number(v);
    return Number.isFinite(r) ? r : NaN;
  };
  if (want.empty !== undefined && isEmpty(actual) !== want.empty) return false;
  if (want.eq !== undefined && (actual ?? null) !== fill(want.eq, vars)) return false;
  if (want.ne !== undefined && (actual ?? null) === fill(want.ne, vars)) return false;
  if (want.gt !== undefined && !(typeof actual === 'number' && actual > num(want.gt))) return false;
  if (want.gte !== undefined && !(typeof actual === 'number' && actual >= num(want.gte))) return false;
  if (want.lt !== undefined && !(typeof actual === 'number' && actual < num(want.lt))) return false;
  if (want.lte !== undefined && !(typeof actual === 'number' && actual <= num(want.lte))) return false;
  return true;
}

export function holds(
  cond: Cond | undefined,
  view: Record<string, unknown>,
  vars: Vars,
  read: (path: string[]) => Json | undefined,
): boolean {
  if (!cond) return true;
  for (const [key, want] of Object.entries(cond)) {
    const path = String(fill(key, vars));
    const actual = path.startsWith('@') ? read(path.slice(1).split('.')) : view[path];
    if (!cmp(actual, want, vars)) return false;
  }
  return true;
}

export function expand(
  ops: Json[],
  view: Record<string, unknown>,
  vars: Vars,
  read: (path: string[]) => Json | undefined,
): Json[] {
  const out: Json[] = [];
  for (const op of ops) {
    if (isObj(op) && '$if' in op) {
      const ok = holds(op['$if'] as Cond, view, vars, read);
      const branch = ok ? op['then'] : op['else'];
      if (Array.isArray(branch)) out.push(...expand(branch as Json[], view, vars, read));
      continue;
    }
    out.push(fill(op, vars));
  }
  return out;
}

export function pick(value: string | [string, string] | undefined, on: boolean): string | undefined {
  return Array.isArray(value) ? (on ? value[0] : value[1]) : value;
}
