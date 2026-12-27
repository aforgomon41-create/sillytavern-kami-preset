/**
 * 状态栏只读视图模型（严格 TS 版，移植自 SOLVE src/ui/statusbar/model.ts）。
 */
import { computedFor, dormant, isModuleEnabled, type CompiledDefinition, type Json, type LogicalState } from './helpers';
import { holds, type Cond } from './interact-pure';

export type Path = string[];
export interface FieldMeta {
  type: string;
  desc?: string;
  hint?: string;
  values?: string[];
  min?: number;
  max?: number;
  to?: string | string[];
  entity?: string;
  keys?: string;
  stamp?: boolean;
  sections?: Array<{ label: string; keys: string[] }>;
  reveal?: Cond;
  edit?: unknown;
  actions?: unknown;
  create?: unknown;
}
export type Spoiler = 'public' | 'spoiler' | 'hidden';
export interface Exempt { collection: string; field: string; equals: Json }

export class StatusModel {
  readonly fields: Record<string, FieldMeta>;
  readonly labels: Record<string, string>;
  readonly spoilers: Record<string, Spoiler>;
  readonly widgets: Record<string, string>;
  readonly exempt: Exempt | undefined;

  constructor(
    readonly def: CompiledDefinition,
    readonly state: LogicalState,
    readonly options: { revealSpoilers?: boolean } = {},
  ) {
    const display = (def.display ?? {}) as Record<string, unknown>;
    this.fields = (display['fields'] as Record<string, FieldMeta> | undefined) ?? {};
    this.labels = (display['labels'] as Record<string, string> | undefined) ?? {};
    this.spoilers = (display['spoiler'] as Record<string, Spoiler> | undefined) ?? {};
    this.widgets = (display['as'] as Record<string, string> | undefined) ?? {};
    this.exempt = display['spoilerExempt'] as Exempt | undefined;
  }

  get data(): Record<string, unknown> {
    return this.state.data;
  }

  get layout(): Array<Record<string, unknown>> {
    const display = (this.def.display ?? {}) as Record<string, unknown>;
    return Array.isArray(display['layout']) ? (display['layout'] as Array<Record<string, unknown>>) : [];
  }

  pattern(parts: Path): string {
    const out: string[] = [];
    for (const key of parts) {
      const parent = this.fields[out.join('.')];
      out.push(parent && ['record', 'array', 'refs'].includes(parent.type) ? '*' : key);
    }
    return out.join('.');
  }

  meta(parts: Path): FieldMeta | undefined {
    return this.fields[this.pattern(parts)];
  }

  label(parts: Path): string {
    return this.labels[this.pattern(parts)] ?? parts[parts.length - 1] ?? '';
  }

  widget(parts: Path): string | undefined {
    return this.widgets[this.pattern(parts)];
  }

  children(parts: Path): string[] {
    const prefix = this.pattern(parts);
    const depth = prefix ? prefix.split('.').length + 1 : 1;
    return Object.keys(this.fields)
      .filter((key) => key.split('.').length === depth && (!prefix || key.startsWith(prefix + '.')) && !key.endsWith('.*'))
      .map((key) => { const ps = key.split('.'); return ps[ps.length - 1] ?? ''; });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  value(parts: Path): any {
    let v: unknown = this.data;
    for (const key of parts) {
      if (v === null || v === undefined || typeof v !== 'object') return undefined;
      v = (v as Record<string, unknown>)[key];
    }
    return v;
  }

  dormant(parts: Path): boolean {
    return parts.length > 0 && dormant(this.def, this.state, parts);
  }

  computed(parts: Path, value: unknown): Array<{ label: string; value: number; formula: string }> {
    const pattern = this.pattern(parts);
    const rule = this.def.computed?.[pattern];
    const parent = this.value(parts.slice(0, -1));
    return computedFor(
      this.def,
      parts,
      value,
      parent && typeof parent === 'object' ? (parent as Record<string, unknown>) : undefined,
    ).map((c) => ({ ...c, formula: typeof rule?.formula === 'string' ? rule.formula : 'custom' }));
  }

  spoiler(parts: Path): Spoiler {
    let level: Spoiler = 'public';
    for (let i = 1; i <= parts.length; i++) {
      const pattern = this.pattern(parts.slice(0, i));
      const found = this.spoilers[pattern];
      if (found === 'hidden') return 'hidden';
      if (found) level = found;
      const reveal = this.fields[pattern]?.reveal;
      if (reveal && level === 'spoiler' && i < parts.length) {
        const entry = this.value(parts.slice(0, i + 1));
        if (entry && typeof entry === 'object' && holds(reveal, entry as Record<string, unknown>, {}, (p) => this.value(p))) {
          level = 'public';
        }
      }
    }
    if (level === 'spoiler' && (this.options.revealSpoilers || (this.exempt && this.isExempt(parts)))) return 'public';
    return level;
  }

  private isExempt(parts: Path): boolean {
    const ex = this.exempt;
    if (!ex) return false;
    const base = ex.collection.split('.');
    if (parts.length <= base.length || base.some((key, i) => parts[i] !== key)) return false;
    const entity = this.value(parts.slice(0, base.length + 1));
    return JSON.stringify((entity as Record<string, unknown> | undefined)?.[ex.field] ?? null) === JSON.stringify(ex.equals);
  }

  locate(id: string): Path | undefined {
    for (const spec of this.def.entities ?? []) {
      if (spec.singletonId) continue;
      const base = spec.path.split('.');
      const star = base.indexOf('*');
      if (star >= 0) {
        const owner = base.slice(0, star);
        const rest = base.slice(star + 1);
        const ownerObj = (this.value(owner) as Record<string, unknown> | undefined) ?? {};
        for (const key of Object.keys(ownerObj)) {
          const path = [...owner, key, ...rest];
          if (this.value([...path, id]) !== undefined) return [...path, id];
        }
      } else if (this.value([...base, id]) !== undefined) {
        return [...base, id];
      }
    }
    return undefined;
  }

  picture(id: string): string | undefined {
    const path = this.locate(id);
    return thumbOf(path ? this.value(path) : undefined);
  }

  art(id: string): string | undefined {
    const path = this.locate(id);
    return artOf(path ? this.value(path) : undefined);
  }

  entityName(id: string): string {
    const path = this.locate(id);
    const entity = (path ? this.value(path) : undefined) as Record<string, unknown> | undefined;
    if (typeof entity?.['name'] === 'string' && entity['name']) return entity['name'];
    if (typeof entity?.['title'] === 'string' && entity['title']) return entity['title'];
    return id;
  }

  get userId(): string | undefined {
    if (!this.exempt) return undefined;
    const collection = (this.value(this.exempt.collection.split('.')) as Record<string, Record<string, unknown>> | undefined) ?? {};
    return Object.keys(collection).find(
      (key) => JSON.stringify(collection[key]?.[this.exempt!.field] ?? null) === JSON.stringify(this.exempt!.equals),
    );
  }

  moduleOn(name?: string): boolean {
    if (!name) return true;
    return isModuleEnabled(this.def, this.state, name);
  }
}

export function isEmpty(value: unknown): boolean {
  return (
    value === undefined
    || value === ''
    || (Array.isArray(value) && !value.length)
    || (value !== null && typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length)
  );
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

export function thumbOf(v: unknown): string | undefined {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
  return str(o?.['thumb']) ?? str(o?.['image']);
}

export function artOf(v: unknown): string | undefined {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
  return str(o?.['image']) ?? str(o?.['thumb']);
}
