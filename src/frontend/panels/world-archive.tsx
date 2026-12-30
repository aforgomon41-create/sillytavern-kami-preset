import { Portrait, Thumb, type Picture } from './world-portrait';
import { ArtSelectors, resumeArt, stashArt, clearArt, type ArtDraft, type ArtOptions } from './world-art';
import { PreviewStrip, usePreviewSlot } from './image-panel';
import type { ArchiveArt, ArtFrame, ImageTarget } from './world-types';
import { WorldSummary } from './world-summary';
/**
 * 世界档案（新前端）：世界档案统一收纳我的角色、人物图鉴、环境事件、场外故事与推演设置。
 *
 * 约定：
 * - 组件只通过 WorldApi 读写，自己订阅变化后重读 snapshot，不在本地保存业务数据。
 * - 三种查看视角（settings.mode）：
 *   hero 主角视角：只展示主角本人档案与主角已知的事件，不渲染其他人物、未知事件、场外故事。
 *   mask 防剧透（默认遮蔽）：人物列表与事件存在可见；NPC 的秘密、动机、关系、认知与场外故事先遮蔽，点「揭示」才渲染正文。
 *   all 上帝视角：全部展开，无遮蔽。
 *   揭示/遮蔽只存在组件内存里，绝不写回 API；阅读不会改变角色认知。
 * - 宽屏使用侧栏及图文分栏，手机使用底部导航和可上滑的资料页。
 * - 所有编辑都先改本地草稿，点保存才提交；失败时保留草稿并显示原因，可直接重试；未保存就离开会先确认。
 * - 样式见 ds/css/world-archive.css（只使用皮肤令牌与 .kwa- 前缀类名）。
 */
import * as React from 'react';
import {
  Badge, Button, Card, NavList, MediaCover, useSwipeRegion, Checkbox, Dialog, Field, IconButton, Segmented, Select, Spinner, Switch, TextArea, TextField, Toast, ICONS
} from '../ds';
import type {
  AttachmentStyle, CharacterAvailability, CharacterIntimacy, CharacterKnowledgeEntry, CharacterMemoryEntry,
  CharacterPersonality, CharacterRelationEntry, CharacterSecretEntry,
  WorldApi, WorldCharacter, WorldData, WorldEvent, WorldSettings, WorldStory
} from './world-types';

/* ───────────────────────── 常量与类型 ───────────────────────── */

const TIERS = ['玩家角色', '核心', '主要配角', '次要配角', '边缘', '龙套'] as const;
const AVAILABILITIES: readonly CharacterAvailability[] = ['active', 'busy', 'incapacitated', 'away', 'exited', 'deceased'];
const AVAILABILITY_LABELS: Record<CharacterAvailability, string> = {
  active: '活跃', busy: '忙碌', incapacitated: '失能', away: '远离', exited: '退场', deceased: '已故'
};
const AVAILABILITY_TONES: Record<CharacterAvailability, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  active: 'success', busy: 'info', incapacitated: 'warning', away: 'neutral', exited: 'neutral', deceased: 'danger'
};
const ATTACHMENTS: readonly Exclude<AttachmentStyle, ''>[] = ['安全型', '焦虑型', '回避型', '恐惧矛盾型'];
const HEXACO_KEYS = ['H', 'E', 'X', 'A', 'C', 'O'] as const;
const HEXACO_LABELS: Record<(typeof HEXACO_KEYS)[number], string> = {
  H: '诚实', E: '情绪', X: '外向', A: '宜人', C: '尽责', O: '开放'
};
const HEXACO_FULL: Record<(typeof HEXACO_KEYS)[number], string> = {
  H: 'H 诚实-谦逊', E: 'E 情绪性', X: 'X 外向性', A: 'A 宜人性', C: 'C 尽责性', O: 'O 开放性'
};
const INTIMACY_LABELS: Array<[keyof CharacterIntimacy, string]> = [
  ['attitude', '态度与防线'], ['anatomy', '身体细节'], ['style', '情态风格'],
  ['kinks', '偏好倾向'], ['boundaries', '红线与软化'], ['progression', '进展与印记']
];
const KNOWLEDGE_TYPES = ['确认', '听闻', '推测', '误信'] as const;
const SCOPES = ['秘密', '小范围', '地区性', '广泛公开'] as const;
const EVENT_STATUSES = ['active', 'dormant', 'resolved'] as const;
const MODES = [
  { value: 'hero', label: '主角视角' },
  { value: 'mask', label: '防剧透' },
  { value: 'all', label: '上帝视角' }
] as const;

type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number];
type EventStatus = (typeof EVENT_STATUSES)[number];
type Mode = 'hero' | 'mask' | 'all';
type ToastTone = 'info' | 'success' | 'danger';
type EditableRecord = Omit<WorldCharacter, 'id' | 'avatar'>;

const MODE_HINTS: Record<Mode, string> = {
  hero: '主角视角 · 只显示主角本人档案和主角已知的事件，不展示其他信息。',
  mask: '防剧透模式 · 默认遮蔽场外故事、秘密与动机；需要时点「揭示」，阅读不会写入角色认知。',
  all: '上帝视角 · 展示全部人物、事件与场外故事，包含秘密与剧透内容。'
};

const STATUS_LABELS: Record<EventStatus, string> = { active: '进行中', dormant: '休眠', resolved: '已结案' };
const STATUS_TONES: Record<EventStatus, 'info' | 'warning' | 'success'> = { active: 'info', dormant: 'warning', resolved: 'success' };
const STATUS_RANK: Record<EventStatus, number> = { active: 0, dormant: 1, resolved: 2 };
const KNOWLEDGE_TONES: Record<KnowledgeType, 'success' | 'info' | 'warning' | 'danger'> = {
  确认: 'success', 听闻: 'info', 推测: 'warning', 误信: 'danger'
};

const DEFAULT_SETTINGS: WorldSettings = {
  mode: 'mask', display: 'closed', events: 1, actors: 1, length: 1, frequency: 1, affinity: 50, growth: 1, avoid: 0, cooldown: 0,
  weights: [], directions: [], intensity: [], debug: false,
  allowHeroModelWrite: false, intimacyInject: 'auto', recentActiveWindow: 10
};

const CSS_COUNT_LIMIT = 240;   /* 列表一次最多渲染的数量，避免异常存档拖慢手机（正常体量远小于此） */

/* ───────────────────────── 通用小工具 ───────────────────────── */

function msgOf(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string' && m.trim()) { return m.trim(); }
  }
  if (typeof err === 'string' && err.trim()) { return err.trim(); }
  try { return String(err); } catch (e) { return '未知错误'; }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string {
  if (typeof v === 'string') { return v; }
  if (typeof v === 'number' && Number.isFinite(v)) { return String(v); }
  return '';
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function makeId(prefix: string, taken: Iterable<string>): string {
  const set = new Set<string>();
  for (const id of taken) { set.add(id); }
  for (let i = 0; i < 20; i++) {
    const id = prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    if (!set.has(id)) { return id; }
  }
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

function displayName(ch: { id?: string; name?: string } | null | undefined): string {
  const n = (ch && typeof ch.name === 'string' ? ch.name : '').trim();
  return n || '未命名人物';
}

function initialOf(name: string): string {
  const chars = Array.from(name.trim());
  return chars.length ? chars[0]!.toUpperCase() : '?';
}

function tierText(ch: { tier?: string }): string {
  return (ch.tier || '').trim() || '未分级';
}

function isSafeImageSrc(src: string): boolean {
  const s = src.trim();
  if (!s) { return false; }
  if (/^data:image\//i.test(s) || /^blob:/i.test(s) || /^https?:\/\//i.test(s)) { return true; }
  return !/^[a-z][a-z0-9+.-]*:/i.test(s);   /* 无协议的相对地址 */
}

function normalizeMode(v: unknown): Mode {
  return v === 'hero' || v === 'all' || v === 'mask' ? v : 'mask';
}

function normalizeKnowledgeType(v: unknown): KnowledgeType {
  return v === '确认' || v === '听闻' || v === '推测' || v === '误信' ? v : '推测';
}

function normalizeStatus(v: unknown): EventStatus {
  return v === 'dormant' || v === 'resolved' || v === 'active' ? v : 'active';
}

function normalizeVisibility(v: unknown): 'known' | 'hidden' {
  return v === 'known' ? 'known' : 'hidden';
}

function tierRank(tier?: string): number {
  const t = (tier || '').trim();
  const idx = (TIERS as readonly string[]).indexOf(t);
  if (idx >= 0) { return idx; }
  if (t === '配角') { return 5; }   /* 旧版「配角」按次要配角展示，但仍保留原值 */
  return TIERS.length;
}

function sortCharacters(chars: WorldCharacter[]): WorldCharacter[] {
  return chars.slice().sort((a, b) => {
    const r = tierRank(a.tier) - tierRank(b.tier);
    if (r !== 0) { return r; }
    return displayName(a).localeCompare(displayName(b), 'zh-Hans-CN');
  });
}

/* ───────────────────────── 快照读取与规整 ───────────────────────── */

function normAvail(v: unknown): CharacterAvailability {
  const s = asString(v).trim();
  return (AVAILABILITIES as readonly string[]).includes(s) ? (s as CharacterAvailability) : 'active';
}

function normAttach(v: unknown): AttachmentStyle {
  const s = asString(v).trim();
  return (ATTACHMENTS as readonly string[]).includes(s) ? (s as AttachmentStyle) : '';
}

function clampHex(v: unknown): number | null {
  if (v === null || v === undefined || v === '') { return null; }
  const n = Number(v);
  if (!Number.isFinite(n)) { return null; }
  return Math.max(1, Math.min(5, Math.round(n)));
}

function normalizeCharacter(raw: unknown): WorldCharacter | null {
  if (!isRecord(raw)) { return null; }
  const id = asString(raw.id).trim();
  if (!id) { return null; }
  const out: WorldCharacter = { id, name: asString(raw.name) };
  const textKeys = [
    'tier', 'role', 'faction', 'gender', 'age', 'appearance', 'background', 'publicPersona',
    'location', 'attire', 'condition', 'mood', 'action', 'motivation', 'plan', 'avatar'
  ] as const;
  const target = out as unknown as Record<string, unknown>;
  for (const key of textKeys) {
    if (raw[key] !== undefined && raw[key] !== null) { target[key] = asString(raw[key]); }
  }
  out.aliases = Array.isArray(raw.aliases) ? raw.aliases.map(asString).map((s) => s.trim()).filter(Boolean) : [];
  out.availability = normAvail(raw.availability);
  if (typeof raw.present === 'boolean') { out.present = raw.present; }
  if (isRecord(raw.personality)) {
    const p = raw.personality;
    out.personality = {
      H: clampHex(p.H), E: clampHex(p.E), X: clampHex(p.X), A: clampHex(p.A), C: clampHex(p.C), O: clampHex(p.O),
      attachment: normAttach(p.attachment),
      surface: asString(p.surface), values: asString(p.values), defense: asString(p.defense), speech: asString(p.speech)
    };
  }
  if (isRecord(raw.intimacy)) {
    const im = raw.intimacy;
    out.intimacy = {
      attitude: asString(im.attitude), anatomy: asString(im.anatomy), style: asString(im.style),
      kinks: asString(im.kinks), boundaries: asString(im.boundaries), progression: asString(im.progression)
    };
  }
  if (isRecord(raw.relations)) {
    const rels: Record<string, CharacterRelationEntry> = {};
    for (const key of Object.keys(raw.relations)) {
      const k = key.trim();
      const item = raw.relations[key];
      if (!k || !isRecord(item)) { continue; }
      rels[k] = {
        role: asString(item.role), attitude: asString(item.attitude),
        bond: asString(item.bond), intimacy: asString(item.intimacy)
      };
    }
    out.relations = rels;
  }
  if (isRecord(raw.knowledge)) {
    const dict: Record<string, CharacterKnowledgeEntry> = {};
    for (const key of Object.keys(raw.knowledge)) {
      const k = key.trim();
      const item = raw.knowledge[key];
      if (!k || !isRecord(item)) { continue; }
      const content = asString(item.content).trim();
      if (!content) { continue; }
      dict[k] = { content, source: asString(item.source).trim(), type: normalizeKnowledgeType(item.type) };
    }
    out.knowledge = dict;
  }
  if (isRecord(raw.secrets)) {
    const dict: Record<string, CharacterSecretEntry> = {};
    for (const key of Object.keys(raw.secrets)) {
      const k = key.trim();
      const item = raw.secrets[key];
      if (!k || !isRecord(item)) { continue; }
      const content = asString(item.content).trim();
      if (!content) { continue; }
      dict[k] = {
        content, exposed: !!item.exposed,
        knownBy: Array.isArray(item.knownBy) ? item.knownBy.map(asString).map((s) => s.trim()).filter(Boolean) : []
      };
    }
    out.secrets = dict;
  }
  if (isRecord(raw.memories)) {
    const dict: Record<string, CharacterMemoryEntry> = {};
    for (const key of Object.keys(raw.memories)) {
      const k = key.trim();
      const item = raw.memories[key];
      if (!k || !isRecord(item)) { continue; }
      const summary = asString(item.summary).trim();
      if (!summary) { continue; }
      const f = Number(item.floor);
      dict[k] = { summary, impact: asString(item.impact), floor: Number.isFinite(f) && f >= 0 ? Math.floor(f) : 0 };
    }
    out.memories = dict;
  }
  if (isRecord(raw._sys)) {
    out._sys = {
      createdFloor: Math.max(0, Math.floor(Number(raw._sys.createdFloor) || 0)),
      lastSeenFloor: Math.max(0, Math.floor(Number(raw._sys.lastSeenFloor) || 0)),
      updatedFloor: Math.max(0, Math.floor(Number(raw._sys.updatedFloor) || 0))
    };
  }
  return out;
}

function normalizeEvent(raw: unknown): WorldEvent | null {
  if (!isRecord(raw)) { return null; }
  const id = asString(raw.id).trim();
  if (!id) { return null; }
  const maxRaw = Number(raw.maxSteps);
  const maxSteps = Number.isFinite(maxRaw) ? clamp(Math.round(maxRaw), 2, 8) : 4;
  const progRaw = Number(raw.progress);
  const progress = Number.isFinite(progRaw) ? clamp(Math.round(progRaw), 0, maxSteps) : 0;
  return {
    id,
    title: asString(raw.title),
    actor: asString(raw.actor),
    status: normalizeStatus(raw.status),
    progress,
    maxSteps,
    stage: asString(raw.stage),
    trigger: asString(raw.trigger),
    visibility: normalizeVisibility(raw.visibility),
    scope: asString(raw.scope),
    links: Array.isArray(raw.links) ? raw.links.map(asString).filter((x) => x.trim() !== '') : []
  };
}

function normalizeStory(raw: unknown): WorldStory | null {
  if (!isRecord(raw)) { return null; }
  const floorRaw = Number(raw.floor);
  if (!Number.isFinite(floorRaw) || floorRaw < 0) { return null; }
  return {
    floor: Math.round(floorRaw),
    ids: Array.isArray(raw.ids) ? raw.ids.map((x) => asString(x).trim()).filter(Boolean) : [],
    place: asString(raw.place),
    text: asString(raw.text)
  };
}

function normalizeSettings(raw: unknown): WorldSettings {
  const r = isRecord(raw) ? raw : {};
  return {
    ...DEFAULT_SETTINGS,
    ...(r as Partial<WorldSettings>),
    mode: normalizeMode(r.mode),
    display: r.display === 'open' || r.display === 'hidden' || r.display === 'closed' ? r.display : DEFAULT_SETTINGS.display,
    weights: Array.isArray(r.weights) ? r.weights.map(Number).filter(Number.isFinite) : DEFAULT_SETTINGS.weights,
    directions: Array.isArray(r.directions) ? r.directions.map(asString) : DEFAULT_SETTINGS.directions,
    intensity: Array.isArray(r.intensity) ? r.intensity.map((row) => (Array.isArray(row) ? row.map(Number).filter(Number.isFinite) : [])) : DEFAULT_SETTINGS.intensity,
    debug: r.debug === true
  };
}

function normalizeData(raw: unknown): WorldData {
  const r = isRecord(raw) ? raw : {};
  const characters: WorldCharacter[] = [];
  const seenC = new Set<string>();
  if (Array.isArray(r.characters)) {
    for (const item of r.characters) {
      const ch = normalizeCharacter(item);
      if (ch && !seenC.has(ch.id)) { seenC.add(ch.id); characters.push(ch); }
    }
  }
  const events: WorldEvent[] = [];
  const seenE = new Set<string>();
  if (Array.isArray(r.events)) {
    for (const item of r.events) {
      const ev = normalizeEvent(item);
      if (ev && !seenE.has(ev.id)) { seenE.add(ev.id); events.push(ev); }
    }
  }
  const stories: WorldStory[] = [];
  if (Array.isArray(r.stories)) {
    for (const item of r.stories) {
      const s = normalizeStory(item);
      if (s) { stories.push(s); }
    }
  }
  return {
    scene: asString(r.scene), chatId: asString(r.chatId),
    ready: r.ready === true,
    error: asString(r.error),
    archive: r.archive === true,
    world: r.world === true,
    characters,
    events,
    stories,
    settings: normalizeSettings(r.settings),
    debug: isRecord(r.debug) ? r.debug : {}
  };
}

function safeSnapshot(api: WorldApi): WorldData {
  try {
    return normalizeData(api.snapshot());
  } catch (err) {
    return normalizeData({ ready: false, error: '读取世界档案失败：' + msgOf(err) });
  }
}

/* ───────────────────────── 场外故事整理 ───────────────────────── */

interface PreparedStory extends WorldStory {
  /** 原始顺序，用于同一楼层内保持先后，也作为遮蔽状态的稳定键 */
  ord: number;
  key: string;
}

function prepareStories(stories: WorldStory[]): PreparedStory[] {
  const list = stories.map((s, i) => ({ ...s, ord: i, key: s.floor + ':' + i }));
  list.sort((a, b) => (b.floor - a.floor) || (a.ord - b.ord));
  return list;
}

function storyOpen(mode: Mode, shown: Record<string, boolean>, key: string): boolean {
  return mode === 'all' || shown['story:' + key] === true;
}

/* ───────────────────────── 人物草稿（v0.95 扁平结构） ───────────────────────── */

interface RelationDraft { key: string; target: string; role: string; attitude: string; bond: string; intimacy: string }
interface KnowledgeDraft { key: string; dictKey: string; content: string; source: string; type: KnowledgeType }
interface SecretDraft { key: string; dictKey: string; content: string; exposed: boolean; knownBy: string }
interface MemoryDraft { key: string; dictKey: string; summary: string; impact: string; floor: string }

interface CharacterDraft {
  name: string; aliases: string; tier: string; role: string; faction: string;
  gender: string; age: string; appearance: string; background: string; publicPersona: string;
  present?: boolean; availability: CharacterAvailability;
  location: string; attire: string; condition: string; mood: string; action: string; motivation: string; plan: string;
  personality: {
    H: number | null; E: number | null; X: number | null; A: number | null; C: number | null; O: number | null;
    attachment: AttachmentStyle; surface: string; values: string; defense: string; speech: string;
  };
  intimacy: {
    attitude: string; anatomy: string; style: string; kinks: string; boundaries: string; progression: string;
  };
  relations: RelationDraft[];
  knowledge: KnowledgeDraft[];
  secrets: SecretDraft[];
  memories: MemoryDraft[];
}

let ROW_SEQ = 0;
function rowKey(prefix: string): string {
  ROW_SEQ += 1;
  return prefix + '_' + ROW_SEQ.toString(36);
}

function emptyPersonalityDraft(): CharacterDraft['personality'] {
  return { H: null, E: null, X: null, A: null, C: null, O: null, attachment: '', surface: '', values: '', defense: '', speech: '' };
}

function emptyIntimacyDraft(): CharacterDraft['intimacy'] {
  return { attitude: '', anatomy: '', style: '', kinks: '', boundaries: '', progression: '' };
}

function draftFromCharacter(ch: WorldCharacter): CharacterDraft {
  const relations: RelationDraft[] = [];
  if (ch.relations) {
    for (const target of Object.keys(ch.relations)) {
      const t = target.trim();
      if (!t) { continue; }
      const rel = ch.relations[target];
      relations.push({
        key: rowKey('rel'), target: t,
        role: asString(rel?.role), attitude: asString(rel?.attitude),
        bond: asString(rel?.bond), intimacy: asString(rel?.intimacy)
      });
    }
  }
  const knowledge: KnowledgeDraft[] = [];
  if (ch.knowledge) {
    for (const dk of Object.keys(ch.knowledge)) {
      const k = ch.knowledge[dk];
      if (!k) { continue; }
      knowledge.push({ key: rowKey('kn'), dictKey: dk, content: asString(k.content), source: asString(k.source), type: normalizeKnowledgeType(k.type) });
    }
  }
  const secrets: SecretDraft[] = [];
  if (ch.secrets) {
    for (const dk of Object.keys(ch.secrets)) {
      const s = ch.secrets[dk];
      if (!s) { continue; }
      secrets.push({ key: rowKey('sec'), dictKey: dk, content: asString(s.content), exposed: !!s.exposed, knownBy: (s.knownBy || []).join(', ') });
    }
  }
  const memories: MemoryDraft[] = [];
  if (ch.memories) {
    for (const dk of Object.keys(ch.memories)) {
      const m = ch.memories[dk];
      if (!m) { continue; }
      memories.push({ key: rowKey('mem'), dictKey: dk, summary: asString(m.summary), impact: asString(m.impact), floor: String(m.floor || 0) });
    }
  }
  const p = ch.personality;
  const im = ch.intimacy;
  const draft: CharacterDraft = {
    name: asString(ch.name),
    aliases: (ch.aliases || []).join(', '),
    tier: asString(ch.tier).trim() || '次要配角',
    role: asString(ch.role),
    faction: asString(ch.faction),
    gender: asString(ch.gender),
    age: asString(ch.age),
    appearance: asString(ch.appearance),
    background: asString(ch.background),
    publicPersona: asString(ch.publicPersona),
    availability: normAvail(ch.availability),
    location: asString(ch.location),
    attire: asString(ch.attire),
    condition: asString(ch.condition),
    mood: asString(ch.mood),
    action: asString(ch.action),
    motivation: asString(ch.motivation),
    plan: asString(ch.plan),
    personality: p ? {
      H: clampHex(p.H), E: clampHex(p.E), X: clampHex(p.X), A: clampHex(p.A), C: clampHex(p.C), O: clampHex(p.O),
      attachment: normAttach(p.attachment),
      surface: asString(p.surface), values: asString(p.values), defense: asString(p.defense), speech: asString(p.speech)
    } : emptyPersonalityDraft(),
    intimacy: im ? {
      attitude: asString(im.attitude), anatomy: asString(im.anatomy), style: asString(im.style),
      kinks: asString(im.kinks), boundaries: asString(im.boundaries), progression: asString(im.progression)
    } : emptyIntimacyDraft(),
    relations, knowledge, secrets, memories
  };
  if (typeof ch.present === 'boolean') { draft.present = ch.present; }
  return draft;
}

function newCharacterDraft(tier: string, name = '', role = ''): CharacterDraft {
  return {
    name, aliases: '', role, tier, faction: '', gender: '', age: '', appearance: '', background: '', publicPersona: '',
    present: true, availability: 'active', location: '', attire: '', condition: '', mood: '', action: '', motivation: '', plan: '',
    personality: emptyPersonalityDraft(), intimacy: emptyIntimacyDraft(),
    relations: [], knowledge: [], secrets: [], memories: []
  };
}

function cloneDraft(d: CharacterDraft): CharacterDraft {
  return {
    ...d,
    personality: { ...d.personality },
    intimacy: { ...d.intimacy },
    relations: d.relations.map((r) => ({ ...r })),
    knowledge: d.knowledge.map((k) => ({ ...k })),
    secrets: d.secrets.map((s) => ({ ...s })),
    memories: d.memories.map((m) => ({ ...m }))
  };
}

interface BuiltDraft { record: EditableRecord; knowledgeError: string | null }

function buildRecord(draft: CharacterDraft): BuiltDraft {
  const relations: Record<string, CharacterRelationEntry> = {};
  for (const row of draft.relations) {
    const target = row.target.trim();
    if (!target) { continue; }
    const role = row.role.trim(), attitude = row.attitude.trim(), bond = row.bond.trim(), intimacy = row.intimacy.trim();
    if (!role && !attitude && !bond && !intimacy) { continue; }
    relations[target] = { role, attitude, bond, intimacy };
  }
  const knowledge: Record<string, CharacterKnowledgeEntry> = {};
  let knowledgeError: string | null = null;
  for (let i = 0; i < draft.knowledge.length; i++) {
    const row = draft.knowledge[i]!;
    const content = row.content.trim(), source = row.source.trim();
    if (!content) {
      if (source) { knowledgeError = '第 ' + (i + 1) + ' 条认知缺少内容，请补全或删除这条记录。'; break; }
      continue;
    }
    const dk = (row.dictKey || ('k' + (i + 1))).replace(/[^\w-]/g, '_') || ('k' + (i + 1));
    knowledge[dk] = { content, source, type: normalizeKnowledgeType(row.type) };
  }
  const secrets: Record<string, CharacterSecretEntry> = {};
  for (let i = 0; i < draft.secrets.length; i++) {
    const row = draft.secrets[i]!;
    const content = row.content.trim();
    if (!content) { continue; }
    const dk = (row.dictKey || ('s' + (i + 1))).replace(/[^\w-]/g, '_') || ('s' + (i + 1));
    secrets[dk] = {
      content, exposed: row.exposed,
      knownBy: row.knownBy.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean)
    };
  }
  const memories: Record<string, CharacterMemoryEntry> = {};
  for (let i = 0; i < draft.memories.length; i++) {
    const row = draft.memories[i]!;
    const summary = row.summary.trim();
    if (!summary) { continue; }
    const dk = (row.dictKey || ('m' + (i + 1))).replace(/[^\w-]/g, '_') || ('m' + (i + 1));
    const f = Number(row.floor);
    memories[dk] = { summary, impact: row.impact.trim(), floor: Number.isFinite(f) && f >= 0 ? Math.floor(f) : 0 };
  }
  const record: EditableRecord = {
    name: draft.name.trim(),
    aliases: draft.aliases.split(/[,，、]+/).map((s) => s.trim()).filter(Boolean),
    tier: draft.tier.trim() || '次要配角',
    role: draft.role,
    faction: draft.faction,
    gender: draft.gender,
    age: draft.age,
    appearance: draft.appearance,
    background: draft.background,
    publicPersona: draft.publicPersona,
    availability: draft.availability,
    location: draft.location,
    attire: draft.attire,
    condition: draft.condition,
    mood: draft.mood,
    action: draft.action,
    motivation: draft.motivation,
    plan: draft.plan,
    personality: { ...draft.personality },
    intimacy: { ...draft.intimacy },
    relations,
    knowledge,
    secrets,
    memories
  };
  if (draft.present !== undefined) { record.present = draft.present; }
  return { record, knowledgeError };
}

function draftDirty(draft: CharacterDraft, initial: CharacterDraft): boolean {
  return JSON.stringify(buildRecord(draft).record) !== JSON.stringify(buildRecord(initial).record);
}

function diffRecord(initial: EditableRecord, next: EditableRecord): Partial<WorldCharacter> {
  const out: Record<string, unknown> = {};
  const a = initial as unknown as Record<string, unknown>;
  const b = next as unknown as Record<string, unknown>;
  for (const key of Object.keys(b)) {
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) { out[key] = b[key]; }
  }
  return out as Partial<WorldCharacter>;
}

/* ───────────────────────── 小部件 ───────────────────────── */

function Icon({ name, size = 14 }: { name: string; size?: number }): React.JSX.Element | null {
  const C = ICONS[name];
  return C ? <C width={size} height={size} strokeWidth={1.9} aria-hidden="true" /> : null;
}

const ArtContext = React.createContext<{close?: (()=>void)|undefined;api:ArchiveArt|null;chatId:string;openImage:WorldApi['openImage']}>({api:null,chatId:'',openImage:undefined});
const ART_FRAMES: Record<ArtFrame,[string,string,string]> = {
  avatar:['头像','正方形特写 · 选中的图片会同步到图鉴头像。','soft smile, warm light'],
  bust:['半身','用于人物页头，未设置时显示头像。','arms crossed, side lighting'],
  full:['全身','在人物封面完整展示，与「生图」的角色立绘共用。','standing, windblown hair'],
  scene:['场景','用于人物经历封面，可补充动作和环境。','walking along a pier, sunset']
};

const FRAME_ICONS:Record<ArtFrame,string> = {avatar:'image',bust:'user-check',full:'accessibility',scene:'mountain'};
function ArtTile({api,slot,label,icon,selected,choose}:{api:ArchiveArt;icon:string;slot:string;label:string;selected:boolean;choose:()=>void}) {
  const ps = usePreviewSlot(api,slot);
  const busy = ['queued','generating','encoding'].includes(ps.status);
  return <button type="button" aria-pressed={selected} onClick={choose}>
    {ps.activeUrl ? <img src={ps.activeUrl} alt=""/> : <span aria-hidden="true"><Icon name={icon} size={19}/></span>}
    <span>{label}{busy ? '…' : ''}</span>
  </button>;
}

function PreviousExpressions({api,slot}:{api:ArchiveArt;slot:string}) {
  const ps=usePreviewSlot(api,slot);
  if(!ps.activeUrl || !ps.history.length)return null;
  const index=ps.history.indexOf(ps.activeImageId);
  const select=(n:number)=>{
    const key=ps.history[(index+n+ps.history.length)%ps.history.length];
    if(key)void api.selectPreviewReroll?.(slot,key);
  };
  return <details className="kwa-omitted">
    <summary>查看旧表情图（{ps.history.length}）</summary>
    <img src={ps.activeUrl} alt="旧表情图" style={{width:'100%',maxHeight:300,objectFit:'contain'}}/>
    <div className="kwa-line">
      {ps.history.length>1 && <>
        <Button size="sm" onClick={()=>select(-1)}>上一张</Button>
        <small>{index+1} / {ps.history.length}</small>
        <Button size="sm" onClick={()=>select(1)}>下一张</Button>
      </>}
      <Button size="sm" onClick={()=>void api.db?.download(ps.activeImageId)}>下载原图</Button>
    </div>
  </details>;
}

function CharacterArt({api,chatId,id,name,initialFrame}:{api:ArchiveArt;chatId:string;id:string;name:string;initialFrame:ArtFrame}) {
  const {openImage} = React.useContext(ArtContext);
  const [draft,setDraft]=React.useState<ArtDraft>(()=>resumeArt(api,chatId,id) || {chatId,id,frame:initialFrame,options:{}});
  React.useEffect(()=>{clearArt(api);},[api]);
  const {frame,options}=draft;
  const current=options[frame] || {};
  const change=(patch:ArtOptions)=>setDraft(prev=>({...prev,options:{...prev.options,[frame]:{...prev.options[frame],...patch}}}));
  const [notice,setNotice] = React.useState('');
  const outfit=current.outfit || 'current';
  const picks={expression:current.expression?.tags.trim() || '',pose:current.pose?.tags.trim() || '',background:current.background?.tags.trim() || ''};
  const selected = api.subject(chatId,id,outfit,frame,{...picks,look:current.looks?.[outfit],detail:current.detail});
  const subject = selected || api.subject(chatId,id,'current',frame);
  const look = current.looks?.[outfit];
  const prompt = look ?? subject?.prompt ?? '';
  const setLook=(text?:string)=>{
    const looks={...current.looks};
    if(text===undefined)delete looks[outfit];else looks[outfit]=text;
    change({looks});
  };
  const [label,hint,example] = ART_FRAMES[frame];
  const slot = api.key(chatId,id,frame);
  const problem = !slot || !subject ? '当前聊天的角色资料尚未就绪。' : !selected ? '所选服装已移除，请重新选择。' : api.problem();
  const jump=(target:ImageTarget)=>{if(openImage){stashArt(api,draft);openImage(target);}};
  const removed=subject?.removed || [];
  return <section className="kwa-art" aria-label="人物配图">
    <div className="kwa-art-picker">
      {(Object.keys(ART_FRAMES) as ArtFrame[]).map(k=><ArtTile key={k} api={api} slot={api.key(chatId,id,k)}
        label={ART_FRAMES[k][0]} icon={FRAME_ICONS[k]} selected={frame===k} choose={()=>{setDraft({...draft,frame:k});setNotice('');}}/>)}
    </div>
    <div className="kwa-line"><small>{hint}</small>
      {openImage && <div className="kwa-line">
        <button type="button" className="kwa-link" onClick={()=>jump('wardrobe')}>管理衣柜</button>
        <button type="button" className="kwa-link" onClick={()=>jump('overview')}>前往生图 <Icon name="chevron-right"/></button>
      </div>}
    </div>
    {slot && <PreviewStrip key={slot} api={api} slotKey={slot} label={name+' · '+label} notify={setNotice}
      disabled={!!problem || !prompt.trim()} generateLabel={'生成'+label}
      onGenerate={()=>{setNotice('');return api.generate({chatId,id,frame,look:prompt,detail:current.detail || '',outfit,
        ...picks,shotUc:current.ucOff ? '' : current.uc ?? null});}}
      beforeControls={<>
        <ArtSelectors api={api} frame={frame} options={current} outfits={subject?.outfits || []} change={change}/>
        <Field label="外貌与穿搭">
          <TextArea aria-label="外貌与穿搭" rows={3} value={prompt} placeholder="例如 silver hair, blue eyes, navy coat" onChange={e=>setLook(e.target.value)}/>
        </Field>
        <div className="kwa-line"><small>{outfit==='manual' ? '请在上方补充服装标签' : subject?.hasLook ? '取自生图角色与衣柜' : '缺少视觉标签，可补充英文外貌词'} · 不改原档案</small>
          {look!==undefined && <button type="button" className="kwa-link" onClick={()=>setLook()}>恢复推荐</button>}
        </div>
        {removed.length>0 && <details className="kwa-omitted">
          <summary>{look===undefined ? '已按取景略去' : '取景建议略去'} {removed.length} 项</summary>
          <p>{removed.join(', ')}</p>
          {look!==subject?.original && <button type="button" className="kwa-link" onClick={()=>setLook(subject?.original)}>使用完整档案词</button>}
        </details>}
        <Field label="画面补充">
          <TextArea rows={2} aria-label="画面补充" value={current.detail || ''} placeholder={example} onChange={e=>change({detail:e.target.value})}/>
        </Field>
        <details className="kwa-omitted">
          <summary>取景 UC（负面词） · {current.ucOff || current.uc==='' ? '已停用' : current.uc==null ? '推荐' : '自定义'}</summary>
          <TextArea rows={3} aria-label="取景负面词" disabled={!!current.ucOff}
            value={current.uc ?? subject?.shotUc ?? ''} onChange={e=>change({uc:e.target.value})}/>
          <div className="kwa-line">
            <Button size="sm" variant="ghost" onClick={()=>change({ucOff:!current.ucOff})}>{current.ucOff?'启用取景 UC':'停用取景 UC'}</Button>
            <Button size="sm" variant="ghost" onClick={()=>change({uc:null,ucOff:false})}>恢复推荐 UC</Button>
          </div>
          <p>只调整这类配图的取景负面词，全局、画师、角色和服装的负面词仍生效。</p>
          {subject?.uc && <p>角色与服装 UC · {subject.uc}</p>}
        </details>
        {problem && <p className="kwa-hint" role="status">{problem}</p>}
      </>}/>}
    {frame==='avatar' && <PreviousExpressions api={api} slot={api.key(chatId,id,'expression')}/>}
    {notice && <p className="kwa-hint" role="status">{notice}</p>}
    <p className="kwa-hint">沿用生图连接与画师设置，生成可能计费。图片保存在本机，不写入正文。</p>
  </section>;
}

function Avatar({ id, name, src: fallback, size = 'sm' }: { id:string; name: string; src?: string; size?: 'sm' | 'md' | 'lg' }): React.JSX.Element {
  const {api,chatId} = React.useContext(ArtContext);
  const image = usePreviewSlot(api,api?.key(chatId,id,'avatar') || '');
  const src = image.activeUrl || fallback;
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => { setFailed(false); }, [src]);
  const ok = !!src && !failed && isSafeImageSrc(src);
  return (
    <span className={'kwa-avatar kwa-avatar--' + size} aria-hidden="true">
      {ok ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <span>{initialOf(name)}</span>}
    </span>
  );
}

function TierBadge({ tier }: { tier?: string | undefined }): React.JSX.Element {
  const t = (tier || '').trim();
  const tone = t === '玩家角色' ? 'accent' : t === '核心' ? 'info' : 'neutral';
  return <Badge tone={tone}>{t || '未分级'}</Badge>;
}

function PresentBadge({ present }: { present?: boolean | undefined }): React.JSX.Element | null {
  if (present === true) { return <Badge tone="success">在场</Badge>; }
  if (present === false) { return <Badge>离场</Badge>; }
  return null;
}

function StatusBadge({ status }: { status: EventStatus }): React.JSX.Element {
  return <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}

function EmptyState({ icon, title, description, actions, locked }: {
  icon?: string; title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; locked?: boolean;
}): React.JSX.Element {
  return (
    <div className="kwa-empty" data-locked={locked ? '' : undefined}>
      {icon || locked ? <span className="kwa-empty-ico" aria-hidden="true"><Icon name={locked ? 'lock' : (icon || 'archive')} size={20} /></span> : null}
      <div className="kwa-empty-title">{title}</div>
      {description ? <p className="kwa-empty-desc">{description}</p> : null}
      {actions ? <div className="kwa-empty-actions">{actions}</div> : null}
    </div>
  );
}

function LockedNotice({ title, description, onModeChange }: { title: string; description: string; onModeChange: (mode: Mode) => void }): React.JSX.Element {
  return (
    <EmptyState locked title={title} description={description} actions={<>
      <Button size="sm" variant="primary" onClick={() => onModeChange('mask')}>切换到防剧透模式</Button>
      <Button size="sm" variant="ghost" onClick={() => onModeChange('all')}>切换到上帝视角</Button>
    </>} />
  );
}

function DiscardDialog({ open, onKeep, onDiscard }: { open: boolean; onKeep: () => void; onDiscard: () => void }): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { onKeep(); } }} title="放弃未保存的修改？" size="sm" clean
      footer={<>
        <Button size="sm" variant="ghost" onClick={onKeep}>继续编辑</Button>
        <Button size="sm" variant="danger" onClick={onDiscard}>放弃修改</Button>
      </>}>
      <p className="kwa-hint">当前编辑的内容还没有保存，离开后这些修改会丢失。</p>
    </Dialog>
  );
}

function useDirtyReporter(dirty: boolean, report: (d: boolean) => void): void {
  React.useEffect(() => { report(dirty); }, [dirty, report]);
  React.useEffect(() => () => { report(false); }, [report]);
}

function Pips({ value, max }: { value: number; max: number }): React.JSX.Element {
  const cap = clamp(Math.round(max || 4), 2, 8);
  const val = clamp(Math.round(value || 0), 0, cap);
  return (
    <span className="kwa-pips">
      <span className="kwa-pip-row" aria-hidden="true">
        {Array.from({ length: cap }, (_, i) => <span key={i} className="kwa-pip" data-on={i < val ? '' : undefined} />)}
      </span>
      <span className="kwa-ratio" aria-label={'进度 ' + val + ' / ' + cap}>{val}/{cap}</span>
    </span>
  );
}

function useWide(ref: React.RefObject<HTMLElement | null>, minWidth: number): boolean {
  const [wide, setWide] = React.useState(true);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) { return undefined; }
    const win = el.ownerDocument.defaultView;
    const read = (): void => {
      const w = el.getBoundingClientRect().width;
      const next = w >= minWidth;
      setWide((prev) => (prev === next ? prev : next));
    };
    read();
    const RO = win && win.ResizeObserver;
    if (!RO) { return undefined; }
    const ro = new RO(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, minWidth]);
  return wide;
}

/* 滚动容器（手机上进详情 / 返回列表时保留列表位置） */
interface ScrollTarget { el: HTMLElement | null; win: Window | null }

function findScroller(node: HTMLElement | null): ScrollTarget {
  let p: HTMLElement | null = node ? node.parentElement : null;
  while (p) {
    const win = p.ownerDocument ? p.ownerDocument.defaultView : null;
    if (win) {
      let oy = '';
      try { oy = win.getComputedStyle(p).overflowY; } catch (e) { oy = ''; }
      if (/(auto|scroll|overlay)/.test(oy)) { return { el: p, win: null }; }
    }
    p = p.parentElement;
  }
  const win = node && node.ownerDocument ? node.ownerDocument.defaultView : null;
  return { el: null, win };
}

function getScroll(t: ScrollTarget): number {
  if (t.el) { return t.el.scrollTop; }
  return t.win ? t.win.scrollY || 0 : 0;
}

function setScroll(t: ScrollTarget, top: number): void {
  if (t.el) { t.el.scrollTop = top; return; }
  if (!t.win) { return; }
  try { t.win.scrollTo(0, top); } catch (e) { /* 某些内嵌窗口不支持 */ }
}

/* ───────────────────────── 人物详情（只读） ───────────────────────── */

type DisplayFrame = Exclude<ArtFrame,'avatar'>;
function useSheetImage(api:ArchiveArt|null,chatId:string,id:string,frame:ArtFrame,show:boolean,fallback?:string):Picture|null {
  const slot=usePreviewSlot(api,show && api ? api.key(chatId,id,frame) : '');
  const [broken,setBroken]=React.useState('');
  const src=slot.activeUrl||fallback;
  if (!show||!src || broken===src || !isSafeImageSrc(src)) return null;
  return {frame,src,id:slot.activeImageId||'',failed:()=>setBroken(src)};
}
function CoverThumb({ch,face=false}:{ch:WorldCharacter;face?:boolean}){
  const {api,chatId}=React.useContext(ArtContext);
  const avatar=useSheetImage(api,chatId,ch.id,'avatar',true,ch.avatar);
  const bust=useSheetImage(api,chatId,ch.id,'bust',!face||!avatar);
  const full=useSheetImage(api,chatId,ch.id,'full',!bust&&(!face||!avatar));
  const pic=(face&&avatar)||bust||full||avatar;
  return pic?<Thumb pic={pic} chat={chatId} id={ch.id} face={face}/>:<MediaCover variant={face?'avatar':'card'} initial={initialOf(displayName(ch))}/>;
}
function SheetImage({image,frame,name,manage}:{
  image:NonNullable<ReturnType<typeof useSheetImage>>;frame:DisplayFrame;name:string;manage:(frame:DisplayFrame)=>void;
}) {
  const [expanded,setExpanded]=React.useState(false);
  const label={bust:'半身像',full:'全身立绘',scene:'场景图'}[frame];
  return <>
    <button type="button" className={'kwa-illustration kwa-illustration--'+frame}
      aria-label={'放大'+label} onClick={()=>setExpanded(true)}>
      <img alt={name+'的'+label} src={image.src} decoding="async" onError={image.failed}/>
      <span aria-hidden="true"><Icon name="maximize" size={13}/></span>
    </button>
    {expanded && <Dialog clean open dismissOnOutsideClick onOpenChange={setExpanded} size="lg" title={name+' · '+label}
      footer={<>
        <Button size="sm" variant="ghost" onClick={()=>setExpanded(false)}>关闭</Button>
        <Button size="sm" icon={<Icon name="images"/>} onClick={()=>{setExpanded(false);manage(frame);}}>管理{label}</Button>
      </>}>
      <img alt={name+'的'+label+'原图'} src={image.src} style={{display:'block',width:'100%',maxHeight:'70dvh',objectFit:'contain'}}/>
    </Dialog>}
  </>;
}

interface SheetProps {
  ch: WorldCharacter;
  characters: WorldCharacter[];
  mode: Mode;
  /** hero：我的角色页看自己；codex：图鉴里看任意人物 */
  context: 'hero' | 'codex';
  stories: PreparedStory[];
  chatId: string;
  onJump: (floor: number) => void;
  onEdit?: () => void;
  onBack:()=>void;
  editLabel?: string;
  sequence?: WorldCharacter[];
  onPerson?: (id:string)=>void;
}

function HexacoRadar({ personality }: { personality?: CharacterPersonality | undefined }): React.JSX.Element {
  const cx = 120, cy = 105, maxR = 72;
  const pt = (idx: number, ratio: number): [number, number] => {
    const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 6;
    return [cx + Math.cos(ang) * maxR * ratio, cy + Math.sin(ang) * maxR * ratio];
  };
  const ringPoints = (level: number): string =>
    HEXACO_KEYS.map((_, i) => pt(i, level / 5).map((n) => n.toFixed(1)).join(',')).join(' ');
  const values = HEXACO_KEYS.map((k) => clampHex(personality?.[k]));
  const hasAny = values.some((v) => v !== null);
  const dataPoints = HEXACO_KEYS.map((_, i) => pt(i, (values[i] ?? 0) / 5));
  return (
    <svg viewBox="0 0 240 210" className="kwa-hexaco-svg" role="img" aria-label="HEXACO 六维性格雷达图">
      {[1, 2, 3, 4, 5].map((lv) => <polygon key={lv} className="kwa-hexaco-grid" points={ringPoints(lv)} />)}
      {HEXACO_KEYS.map((k, i) => {
        const [ox, oy] = pt(i, 1);
        const [lx, ly] = pt(i, 1.24);
        const v = values[i];
        return (
          <g key={k}>
            <line className="kwa-hexaco-axis" x1={cx} y1={cy} x2={ox.toFixed(1)} y2={oy.toFixed(1)} />
            <text className="kwa-hexaco-label" x={lx.toFixed(1)} y={ly.toFixed(1)}>{k + ' ' + HEXACO_LABELS[k]}</text>
            {typeof v === 'number' ? (
              <text className="kwa-hexaco-val" x={pt(i, Math.min(1, v / 5 + 0.14))[0].toFixed(1)} y={pt(i, Math.min(1, v / 5 + 0.14))[1].toFixed(1)}>{v}</text>
            ) : null}
          </g>
        );
      })}
      {hasAny ? (
        <>
          <polygon className="kwa-hexaco-poly" points={dataPoints.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ')} />
          {dataPoints.map(([x, y], i) => (values[i] !== null ? <circle key={i} className="kwa-hexaco-dot" cx={x.toFixed(1)} cy={y.toFixed(1)} r="3.5" /> : null))}
        </>
      ) : null}
    </svg>
  );
}

function CharacterSheet({ onBack, ch, characters, mode, context, stories, chatId, onJump, onEdit, editLabel, sequence = [], onPerson }: SheetProps): React.JSX.Element {
  const [shown, setShown] = React.useState<Record<string, boolean>>({});
  const resetKey = [chatId, ch.id, mode, context].join('\u0001');
  React.useEffect(() => { setShown({}); }, [resetKey]);

  const gated = context === 'codex' && mode === 'mask';
  const ownOpen = (key: string): boolean => !gated || shown[key] === true;
  const storyRevealed = (key: string): boolean => storyOpen(mode, shown, key);
  const reveal = (key: string): void => { setShown((prev) => ({ ...prev, [key]: true })); };
  const hide = (key: string): void => { setShown((prev) => { const n = { ...prev }; delete n[key]; return n; }); };
  const maskRow = (key: string, text: string, label: string): React.JSX.Element => (
    <div className="kwa-mask">
      <span className="kwa-mask-ico"><Icon name="lock" size={13} /></span>
      <span className="kwa-mask-text">{text}</span>
      <Button size="sm" variant="ghost" icon={<Icon name="eye" />} aria-label={label} onClick={() => reveal(key)}>揭示</Button>
    </div>
  );
  const remaskBtn = (key: string, label: string): React.ReactNode => (
    <Button size="sm" variant="ghost" icon={<Icon name="eye-off" />} aria-label={label} onClick={() => hide(key)}>重新遮蔽</Button>
  );

  const showRelations = !(context === 'hero' && mode === 'hero');
  const showReverse = mode === 'all' || context === 'codex';
  const showStories = !(context === 'hero' && mode === 'hero');

  const avail = normAvail(ch.availability);
  const availLabel = AVAILABILITY_LABELS[avail];
  const aliasesText = (ch.aliases || []).filter(Boolean).join(' / ');
  const p = ch.personality;
  const pSurface = asString(p?.surface).trim();
  const pValues = asString(p?.values).trim();
  const pDefense = asString(p?.defense).trim();
  const pSpeech = asString(p?.speech).trim();
  const pAttach = normAttach(p?.attachment);
  const hasHexaco = HEXACO_KEYS.some((k) => clampHex(p?.[k]) !== null);
  const hasPersonality = hasHexaco || !!(pAttach || pSurface || pValues || pDefense || pSpeech);

  const im = ch.intimacy;
  const intimacyRows = INTIMACY_LABELS.map(([k, label]) => ({ key: k, label, val: asString(im?.[k]).trim() })).filter((r) => !!r.val);
  const hasIntimacy = intimacyRows.length > 0;

  const basicFields: Array<{ label: string; value: string; wide?: boolean }> = [
    { label: '别名', value: aliasesText },
    { label: '阵营', value: asString(ch.faction).trim() },
    { label: '性别', value: asString(ch.gender).trim() },
    { label: '年龄', value: asString(ch.age).trim() },
    { label: '公开人设（防全知）', value: asString(ch.publicPersona).trim(), wide: true },
    { label: '永久外貌', value: asString(ch.appearance).trim(), wide: true },
    { label: '背景经历', value: asString(ch.background).trim(), wide: true }
  ].filter((f) => f.value !== '');
  const motivation = asString(ch.motivation).trim();
  const location = asString(ch.location).trim();
  const attire = asString(ch.attire).trim();
  const condition = asString(ch.condition).trim();
  const mood = asString(ch.mood).trim();
  const action = asString(ch.action).trim();
  const plan = asString(ch.plan).trim();
  const hasBasic = basicFields.length > 0 || !!motivation;
  const hasDynamic = !!(location || attire || condition || mood || action || plan);

  const relRows = ch.relations ? Object.keys(ch.relations).map((tid) => {
    const r = ch.relations![tid];
    const role = asString(r?.role).trim(), attitude = asString(r?.attitude).trim();
    const bond = asString(r?.bond).trim(), intimacy = asString(r?.intimacy).trim();
    return { target: tid, role, attitude, bond, intimacy };
  }).filter((r) => r.role || r.attitude || r.bond || r.intimacy) : [];

  const knEntries = ch.knowledge ? Object.entries(ch.knowledge) : [];
  const secEntries = ch.secrets ? Object.entries(ch.secrets) : [];
  const memEntries = ch.memories ? Object.entries(ch.memories).sort((a, b) => (b[1].floor || 0) - (a[1].floor || 0)) : [];

  const nameOf = (id: string): string => {
    const c = characters.find((x) => x.id === id);
    return c ? displayName(c) : id + '（未建档）';
  };
  const linkedStories = showStories ? stories.filter((s) => s.ids.includes(ch.id)) : [];

  const { api: art, close } = React.useContext(ArtContext);
  const [section, setSection] = React.useState(() => (resumeArt(art, chatId, ch.id) ? 'art' : 'now'));
  const sections = [
    ['now', '近况'],
    ['personality', '性格'],
    ...(showRelations ? [['relations', '关系']] : []),
    ['mind', '认知与记忆'],
    ...(showStories ? [['stories', '经历']] : []),
    ...(art ? [['art', '配图']] : [])
  ] as string[][];
  const current = sections.some((s) => s[0] === section) ? section : 'now';
  const [initialFrame, setInitialFrame] = React.useState<ArtFrame>('avatar');
  const bust = useSheetImage(art, chatId, ch.id, 'bust', true);
  const full = useSheetImage(art, chatId, ch.id, 'full', true);
  const avatar = useSheetImage(art, chatId, ch.id, 'avatar', !bust && !full, ch.avatar);
  const scene = useSheetImage(art, chatId, ch.id, 'scene', showStories && mode !== 'hero');
  const [revealedScene, setRevealedScene] = React.useState<string | null>(null);
  const sceneOpen = mode === 'all' || (!!scene && revealedScene === scene.id);
  const navRef = React.useRef<HTMLElement>(null);
  const changeSection = (next: string) => {
    if (next !== current) { setRevealedScene(null); }
    setSection(next);
    const nav = navRef.current;
    if (!nav) { return; }
    const article = nav.closest('article');
    if (article && article.clientWidth < 720) { article.scrollTo({ top: Math.max(0, (article.querySelector('header')?.offsetHeight || 0) - 55) }); }
    else if (nav.parentElement) { nav.parentElement.scrollTop = 0; }
  };
  React.useLayoutEffect(() => {
    if (current === 'art') { changeSection('art'); }
  }, []);
  const manage = (frame: ArtFrame) => { setInitialFrame(frame); changeSection('art'); };
  const detailsRef = React.useRef<HTMLDivElement>(null);
  useSwipeRegion(detailsRef, context === 'codex' ? (dir) => {
    const next = sections[sections.findIndex((s) => s[0] === current) + dir]?.[0];
    if (next) { changeSection(next); }
    else if (dir === -1) { onBack(); }
  } : null);
  const idx = sequence.findIndex((c) => c.id === ch.id);
  const step = (amount: number): void => {
    const c = sequence[(idx + amount + sequence.length) % sequence.length];
    if (c) { onPerson?.(c.id); }
  };

  return (
    <article className="kwa-sheet" aria-label={displayName(ch) + ' 的档案'} onScroll={(e) => e.currentTarget.style.setProperty('--kwa-fade', String(Math.min(1, e.currentTarget.scrollTop / 180)))}>
      <Portrait pics={[bust, full, avatar, sceneOpen ? scene : null].filter((p): p is Picture => !!p)} chat={chatId} id={ch.id}
        name={displayName(ch)} manage={art ? manage : null}
        tools={<>
          <IconButton size="sm" variant="ghost" label={context === 'hero' ? '返回总览' : '返回人物列表'} onClick={onBack}><Icon name={context === 'hero' ? 'chevron-left' : 'users'} size={18} /></IconButton>
          {idx >= 0 && sequence.length > 1 && onPerson && <>
            <IconButton size="sm" variant="ghost" label="上一位人物" onClick={() => step(-1)}><Icon name="chevron-left" size={18} /></IconButton>
            <IconButton size="sm" variant="ghost" label="下一位人物" onClick={() => step(1)}><Icon name="chevron-right" size={18} /></IconButton>
          </>}
          <span style={{ flex: 1 }} />
          {onEdit && <IconButton size="sm" variant="ghost" label={editLabel || '编辑档案'} onClick={onEdit}><Icon name="pen" size={16} /></IconButton>}
          {close && <IconButton size="sm" variant="ghost" className="kwa-exit" label="关闭世界" onClick={close}><Icon name="x" size={18} /></IconButton>}
        </>}
        caption={<>
          <small>{[tierText(ch), ch.present === true ? '在场' : ch.present === false ? '离场' : '', availLabel, asString(ch.faction).trim()].filter(Boolean).join(' · ')}</small>
          <h3>{displayName(ch)}</h3>
          {ch.role && <strong>{ch.role}</strong>}
          {pSurface && <p>{pSurface}</p>}
        </>} />
      <div className="kwa-details" ref={detailsRef}>
        <nav ref={navRef} className="kwa-bio-nav" aria-label="人物资料分类">
          <Segmented label="资料栏目" size="sm" options={sections.map(([key, label]) => ({ value: key!, label }))} value={current}
            onValueChange={(key) => { if (key === 'art') { setInitialFrame('avatar'); } changeSection(key); }} />
        </nav>

        {current === 'art' && art && <CharacterArt initialFrame={initialFrame} api={art} chatId={chatId} id={ch.id} name={displayName(ch)} />}

        {current === 'now' && <>
          <section className="kwa-sec" aria-label="当前动态">
            <div className="kwa-sec-head">
              <h4 className="kwa-sec-title">当前动态</h4>
              <Badge tone={AVAILABILITY_TONES[avail]}>{availLabel}</Badge>
              {gated && ch.present !== true && shown.away && remaskBtn('away', '遮蔽场外动态')}
            </div>
            {gated && ch.present !== true && hasDynamic && !ownOpen('away')
              ? maskRow('away', '场外地点与行动', '揭示场外动态')
              : hasDynamic ? (
                <div className="kwa-kv-grid">
                  {location ? <div className="kwa-kv"><div className="kwa-kv-label">所在位置</div><div className="kwa-kv-value">{location}</div></div> : null}
                  {mood ? <div className="kwa-kv"><div className="kwa-kv-label">当前情绪</div><div className="kwa-kv-value">{mood}</div></div> : null}
                  {condition ? <div className="kwa-kv"><div className="kwa-kv-label">体况与伤势</div><div className="kwa-kv-value">{condition}</div></div> : null}
                  {attire ? <div className="kwa-kv kwa-kv-wide"><div className="kwa-kv-label">当前着装</div><div className="kwa-kv-value">{attire}</div></div> : null}
                  {action ? <div className="kwa-kv kwa-kv-wide"><div className="kwa-kv-label">当前行动</div><div className="kwa-kv-value">{action}</div></div> : null}
                  {plan ? (
                    <div className="kwa-kv kwa-kv-wide">
                      <div className="kwa-kv-label">下一步打算</div>
                      {ownOpen('plan')
                        ? <div className="kwa-kv-value">{plan}{gated ? <span className="kwa-inline-tool"><Button size="sm" variant="ghost" onClick={() => hide('plan')}>遮蔽</Button></span> : null}</div>
                        : maskRow('plan', '后续计划可能涉及剧透', '揭示下一步打算')}
                    </div>
                  ) : null}
                </div>
              ) : <p className="kwa-none">暂无动态记录。</p>}
          </section>
          {hasBasic && (
            <section className="kwa-sec" aria-label="基本资料">
              <div className="kwa-sec-head"><h4 className="kwa-sec-title">基本资料</h4></div>
              <div className="kwa-profile">
                <div className="kwa-kv-grid">
                  {basicFields.map((f) => (
                    <div key={f.label} className={'kwa-kv' + (f.wide ? ' kwa-kv-wide' : '')}>
                      <div className="kwa-kv-label">{f.label}</div>
                      <div className="kwa-kv-value">{f.value}</div>
                    </div>
                  ))}
                  {motivation ? (
                    <div className="kwa-kv kwa-kv-wide kwa-motivation">
                      <div className="kwa-kv-label">核心动机</div>
                      {ownOpen('motivation')
                        ? <div className="kwa-kv-value">{motivation}{gated ? <span className="kwa-inline-tool"><Button size="sm" variant="ghost" onClick={() => hide('motivation')}>遮蔽</Button></span> : null}</div>
                        : maskRow('motivation', '角色动机可能涉及剧透', '揭示核心动机')}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          )}
        </>}

        {current === 'personality' && <>
          <section className="kwa-sec" aria-label="性格域">
            <div className="kwa-sec-head">
              <h4 className="kwa-sec-title">HEXACO 性格与行为锚点</h4>
              {pAttach ? <Badge tone="accent">{'依恋 · ' + pAttach}</Badge> : null}
            </div>
            {!hasPersonality ? <p className="kwa-none">暂无性格域记录。</p> : (
              <div className="kwa-hexaco-wrap">
                <HexacoRadar personality={p} />
                <div className="kwa-hexaco-meta">
                  {pSurface ? <div className="kwa-kv"><div className="kwa-kv-label">外在气质 (surface)</div><div className="kwa-kv-value">{pSurface}</div></div> : null}
                  {pValues ? <div className="kwa-kv"><div className="kwa-kv-label">价值观与底线 (values)</div><div className="kwa-kv-value">{pValues}</div></div> : null}
                  {pDefense ? <div className="kwa-kv"><div className="kwa-kv-label">应激防御 (defense)</div><div className="kwa-kv-value">{pDefense}</div></div> : null}
                  {pSpeech ? <div className="kwa-kv"><div className="kwa-kv-label">说话风格 (speech)</div><div className="kwa-kv-value">{pSpeech}</div></div> : null}
                </div>
              </div>
            )}
          </section>
          {hasIntimacy && (
            <section className="kwa-sec" aria-label="亲密域">
              <div className="kwa-sec-head">
                <h4 className="kwa-sec-title">亲密域设定</h4>
                <span className="kwa-spacer" />
                {gated && ownOpen('intimacy') ? remaskBtn('intimacy', '重新遮蔽亲密域') : null}
              </div>
              {ownOpen('intimacy') ? (
                <div className="kwa-kv-grid">
                  {intimacyRows.map((r) => (
                    <div key={r.key} className="kwa-kv kwa-kv-wide">
                      <div className="kwa-kv-label">{r.label}</div>
                      <div className="kwa-kv-value">{r.val}</div>
                    </div>
                  ))}
                </div>
              ) : maskRow('intimacy', '已遮蔽 · 包含角色的亲密与 NSFW 设定。', '揭示亲密域设定')}
            </section>
          )}
        </>}

        {current === 'mind' && <>
          <section className="kwa-sec" aria-label="认知来源">
            <div className="kwa-sec-head">
              <h4 className="kwa-sec-title">认知来源</h4>
              {knEntries.length > 0 && ownOpen('knowledge') ? <span className="kwa-count">{knEntries.length} 条</span> : null}
              <span className="kwa-spacer" />
              {gated && knEntries.length > 0 && ownOpen('knowledge') ? remaskBtn('knowledge', '重新遮蔽认知来源') : null}
            </div>
            {knEntries.length === 0 ? <p className="kwa-none">暂无认知记录。</p>
              : ownOpen('knowledge') ? (
                <ul className="kwa-list">
                  {knEntries.map(([dk, k]) => (
                    <li key={dk} className="kwa-kn">
                      <Badge tone={KNOWLEDGE_TONES[k.type]}>{k.type}</Badge>
                      <span className="kwa-kn-content">{k.content}</span>
                      <span className="kwa-kn-source">{dk + ' · 来源：' + ((k.source || '').trim() || '未记录')}</span>
                    </li>
                  ))}
                </ul>
              ) : maskRow('knowledge', '已遮蔽 · 包含角色所知、所信与信息来源，可能涉及剧透。', '揭示认知来源')}
          </section>

          <section className="kwa-sec" aria-label="独立秘密">
            <div className="kwa-sec-head">
              <h4 className="kwa-sec-title">独立秘密</h4>
              {secEntries.length > 0 && ownOpen('secrets') ? <span className="kwa-count">{secEntries.length} 条</span> : null}
              <span className="kwa-spacer" />
              {gated && secEntries.length > 0 && ownOpen('secrets') ? remaskBtn('secrets', '重新遮蔽独立秘密') : null}
            </div>
            {secEntries.length === 0 ? <p className="kwa-none">暂无秘密记录。</p>
              : ownOpen('secrets') ? (
                <ul className="kwa-list">
                  {secEntries.map(([dk, s]) => (
                    <li key={dk} className="kwa-secret">
                      <Badge tone={s.exposed ? 'danger' : 'warning'}>{s.exposed ? '已暴露' : '保密'}</Badge>
                      <span>{s.content}</span>
                      <span className="kwa-mini">{dk + (s.knownBy.length ? (' · 知情：' + s.knownBy.join(' / ')) : '')}</span>
                    </li>
                  ))}
                </ul>
              ) : maskRow('secrets', '已遮蔽 · 包含角色不愿公开的秘密，可能涉及剧透。', '揭示独立秘密')}
          </section>

          <section className="kwa-sec" aria-label="个人记忆">
            <div className="kwa-sec-head">
              <h4 className="kwa-sec-title">关键记忆</h4>
              {memEntries.length > 0 && ownOpen('memories') ? <span className="kwa-count">{memEntries.length} 条</span> : null}
              <span className="kwa-spacer" />
              {gated && memEntries.length > 0 && ownOpen('memories') ? remaskBtn('memories', '重新遮蔽关键记忆') : null}
            </div>
            {memEntries.length === 0 ? <p className="kwa-none">暂无关键记忆记录。</p>
              : ownOpen('memories') ? (
                <ul className="kwa-list">
                  {memEntries.map(([dk, m]) => (
                    <li key={dk} className="kwa-kn">
                      <Button size="sm" variant="ghost" onClick={() => onJump(m.floor)}>{'F' + m.floor}</Button>
                      <span className="kwa-kn-content">{m.summary}</span>
                      {m.impact ? <span className="kwa-kn-source">{dk + ' · 影响：' + m.impact}</span> : <span className="kwa-kn-source">{dk}</span>}
                    </li>
                  ))}
                </ul>
              ) : maskRow('memories', '已遮蔽 · 包含角色的关键经历记忆，可能涉及剧透。', '揭示关键记忆')}
          </section>
        </>}

        {current === 'relations' && showRelations ? (
          <section className="kwa-sec" aria-label="人际关系">
            <div className="kwa-sec-head">
              <h4 className="kwa-sec-title">人际关系</h4>
              {relRows.length > 0 && ownOpen('relations') ? <span className="kwa-count">{relRows.length} 人</span> : null}
              <span className="kwa-spacer" />
              {gated && relRows.length > 0 && ownOpen('relations') ? remaskBtn('relations', '重新遮蔽人际关系') : null}
            </div>
            {relRows.length === 0 ? <p className="kwa-none">暂无单向关系记录。</p>
              : ownOpen('relations') ? (
                <div className="kwa-seq">
                  {relRows.map((r) => {
                    const targetCh = characters.find((c) => c.id === r.target);
                    const rev = targetCh && targetCh.relations ? targetCh.relations[ch.id] : undefined;
                    const revText = rev ? [asString(rev.role).trim(), asString(rev.attitude).trim(), asString(rev.bond).trim()].filter(Boolean).join(' · ') : '';
                    return (
                      <div key={r.target} className="kwa-rel">
                        <div className="kwa-rel-head">
                          {targetCh && onPerson ? <button type="button" className="kwa-link" onClick={() => onPerson(targetCh.id)}>{displayName(ch)} → {displayName(targetCh)} <Icon name="chevron-right" /></button> : <span>{'对 ' + r.target}</span>}
                          {!targetCh ? <span className="kwa-mini">未建档</span> : null}
                        </div>
                        <dl className="kwa-rel-dl">
                          <div><dt>本角色 → 对方</dt><dd>{[r.role || '关系未记录', r.attitude, r.bond ? ('羁绊：' + r.bond) : ''].filter(Boolean).join(' · ')}</dd></div>
                          {r.intimacy && ownOpen('intimacy') ? <div><dt>亲密进展</dt><dd>{r.intimacy}</dd></div> : null}
                          {showReverse ? (
                            <div>
                              <dt>对方 → 本角色</dt>
                              <dd>{revText || '未记录（仅展示对方档案里的单向记录）'}</dd>
                            </div>
                          ) : null}
                        </dl>
                      </div>
                    );
                  })}
                </div>
              ) : maskRow('relations', '已遮蔽 · 包含单向关系、羁绊与态度，可能涉及剧透。', '揭示人际关系')}
          </section>
        ) : null}

        {current === 'stories' && showStories ? (
          <section className="kwa-sec" aria-label="关联经历">
            <div className="kwa-sec-head">
              <h4 className="kwa-sec-title">关联经历</h4>
              {linkedStories.length > 0 && mode === 'all' ? <span className="kwa-count">{linkedStories.length} 则</span> : null}
            </div>
            {scene && (sceneOpen ? <>
              <SheetImage frame="scene" image={scene} name={displayName(ch)} manage={manage} />
              {mode === 'mask' && <div className="kwa-line"><small>人物场景图</small>
                <Button size="sm" variant="ghost" onClick={() => setRevealedScene(null)}>遮蔽场景图</Button>
              </div>}
            </> : <div className="kwa-mask">
              <Icon name="lock" size={13} /><span className="kwa-mask-text">场景图可能包含剧透</span>
              <Button size="sm" variant="ghost" onClick={() => setRevealedScene(scene.id)}>揭示场景图</Button>
            </div>)}
            {linkedStories.length === 0 ? <p className="kwa-none">暂无关联的场外经历。</p> : (
              <div className="kwa-seq">
                {linkedStories.slice(0, CSS_COUNT_LIMIT).map((s) => {
                  const open = storyRevealed(s.key);
                  if (!open) {
                    return (
                      <div key={s.key} className="kwa-exp" data-masked="">
                        <div className="kwa-exp-head">
                          <span className="kwa-floor">{'第 ' + s.floor + ' 楼'}</span>
                          <span className="kwa-muted">场外经历 · 已遮蔽</span>
                          <span className="kwa-spacer" />
                          <Button size="sm" variant="ghost" icon={<Icon name="eye" />} aria-label={'揭示第 ' + s.floor + ' 楼的关联经历'} onClick={() => reveal('story:' + s.key)}>揭示</Button>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={s.key} className="kwa-exp" data-open="">
                      <div className="kwa-exp-head">
                        <span className="kwa-floor">{'第 ' + s.floor + ' 楼'}</span>
                        <span className="kwa-exp-place">{s.place || '地点未记录'}</span>
                        <span className="kwa-spacer" />
                        {mode === 'mask' ? <Button size="sm" variant="ghost" aria-label={'遮蔽第 ' + s.floor + ' 楼的关联经历'} onClick={() => hide('story:' + s.key)}>遮蔽</Button> : null}
                        <Button size="sm" variant="ghost" icon={<Icon name="pin" />} aria-label={'跳转到第 ' + s.floor + ' 楼'} onClick={() => onJump(s.floor)}>跳转</Button>
                      </div>
                      <div className="kwa-chips">
                        {s.ids.length ? s.ids.map((id) => {
                          const c = characters.find((ch2) => ch2.id === id);
                          return c && onPerson && c.id !== ch.id ? <button type="button" key={id} className="kwa-chip" onClick={() => onPerson(id)}>{nameOf(id)} <Icon name="chevron-right" /></button> : <span key={id} className="kwa-chip">{nameOf(id)}</span>;
                        }) : <span className="kwa-muted">未记录参与人物</span>}
                      </div>
                      <p className="kwa-story-text">{s.text || '（本则没有留下文字简述）'}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}
      </div>
    </article>
  );
}

/* ───────────────────────── 人物编辑表单（v0.95） ───────────────────────── */

interface EditorProps {
  draft: CharacterDraft;
  isNew: boolean;
  selfId: string;
  characters: WorldCharacter[];
  mode: Mode;
  context: 'hero' | 'codex';
  saving: boolean;
  error: string;
  onChange: (next: CharacterDraft) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

function CharacterEditor({ draft, isNew, selfId, characters, mode, context, saving, error, onChange, onSubmit, onCancel }: EditorProps): React.JSX.Element {
  const set = <K extends keyof CharacterDraft>(key: K, value: CharacterDraft[K]): void => {
    onChange({ ...draft, [key]: value } as CharacterDraft);
  };
  const setP = (patch: Partial<CharacterDraft['personality']>): void => {
    set('personality', { ...draft.personality, ...patch });
  };
  const setIm = (patch: Partial<CharacterDraft['intimacy']>): void => {
    set('intimacy', { ...draft.intimacy, ...patch });
  };
  const nameMissing = error !== '' && draft.name.trim() === '';
  const showStructuredRelations = !(context === 'hero' && mode === 'hero');
  const showReverse = mode === 'all' || context === 'codex';
  const others = characters.filter((c) => c.id !== selfId);

  const tierOptions: Array<{ value: string; label: string }> = TIERS.map((t) => ({ value: t, label: t }));
  const availOptions = AVAILABILITIES.map((a) => ({ value: a, label: AVAILABILITY_LABELS[a] + ' (' + a + ')' }));
  const attachOptions = [{ value: '', label: '未设定' }, ...ATTACHMENTS.map((a) => ({ value: a, label: a }))];
  const hexOptions = [{ value: '', label: '未评' }, { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }, { value: '4', label: '4' }, { value: '5', label: '5' }];

  const usedTargets = new Set(draft.relations.map((r) => r.target));
  const canAddRelation = others.some((c) => !usedTargets.has(c.id));
  const relationOptions = (row: RelationDraft, idx: number): Array<{ value: string; label: string }> => {
    const usedByOthers = new Set(draft.relations.filter((_, i) => i !== idx).map((r) => r.target));
    const opts = others.filter((c) => !usedByOthers.has(c.id)).map((c) => ({
      value: c.id, label: displayName(c) + ((c.tier || '').trim() ? ' · ' + tierText(c) : '')
    }));
    if (row.target && !opts.some((o) => o.value === row.target)) {
      const known = characters.find((c) => c.id === row.target);
      opts.push({ value: row.target, label: known ? displayName(known) : row.target + '（未建档）' });
    }
    return opts;
  };
  const updateRelation = (idx: number, patch: Partial<RelationDraft>): void => {
    set('relations', draft.relations.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };
  const addRelation = (): void => {
    const next = others.find((c) => !usedTargets.has(c.id));
    if (!next) { return; }
    set('relations', [...draft.relations, { key: rowKey('rel'), target: next.id, role: '', attitude: '', bond: '', intimacy: '' }]);
  };
  const updateKnowledge = (idx: number, patch: Partial<KnowledgeDraft>): void => {
    set('knowledge', draft.knowledge.map((k, i) => (i === idx ? { ...k, ...patch } : k)));
  };
  const addKnowledge = (): void => {
    set('knowledge', [...draft.knowledge, { key: rowKey('kn'), dictKey: 'k' + (draft.knowledge.length + 1), content: '', source: '', type: '确认' }]);
  };
  const updateSecret = (idx: number, patch: Partial<SecretDraft>): void => {
    set('secrets', draft.secrets.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };
  const addSecret = (): void => {
    set('secrets', [...draft.secrets, { key: rowKey('sec'), dictKey: 's' + (draft.secrets.length + 1), content: '', exposed: false, knownBy: '' }]);
  };
  const updateMemory = (idx: number, patch: Partial<MemoryDraft>): void => {
    set('memories', draft.memories.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  };
  const addMemory = (): void => {
    set('memories', [...draft.memories, { key: rowKey('mem'), dictKey: 'm' + (draft.memories.length + 1), summary: '', impact: '', floor: '0' }]);
  };

  return (
    <form className="kwa-form" noValidate onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <div className="kwa-editor-head">
        <h3 className="kwa-subtitle">{isNew ? '新建人物' : '编辑档案'}</h3>
        <span className="kwa-mini">{isNew ? '编号将自动生成' : '编号：' + selfId}</span>
      </div>
      {error ? <p className="kwa-error" role="alert">{error}</p> : null}

      <fieldset className="kwa-fieldset">
        <legend>静态与身份</legend>
        <div className="kwa-form-grid">
          <Field label="姓名（必填）"><TextField size="sm" value={draft.name} placeholder="人物姓名" autoComplete="off" {...(nameMissing ? { invalid: true } : {})} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="别名（逗号分隔）"><TextField size="sm" value={draft.aliases} placeholder="外号 / 化名" onChange={(e) => set('aliases', e.target.value)} /></Field>
          <Field label="分级"><Select size="sm" aria-label="人物分级" value={draft.tier} options={tierOptions} onValueChange={(v) => set('tier', v)} /></Field>
          <Field label="定位 / 身份"><TextField size="sm" value={draft.role} placeholder="如 侦探 / 学生会长" onChange={(e) => set('role', e.target.value)} /></Field>
          <Field label="阵营 / 势力"><TextField size="sm" value={draft.faction} placeholder="如 夜巡局" onChange={(e) => set('faction', e.target.value)} /></Field>
          <Field label="性别"><TextField size="sm" value={draft.gender} placeholder="如 女" onChange={(e) => set('gender', e.target.value)} /></Field>
          <Field label="年龄"><TextField size="sm" value={draft.age} placeholder="如 22 岁" onChange={(e) => set('age', e.target.value)} /></Field>
          <div className="kwa-form-wide"><Field label="公开人设（他人可见伪装）"><TextArea rows={2} value={draft.publicPersona} onChange={(e) => set('publicPersona', e.target.value)} /></Field></div>
          <div className="kwa-form-wide"><Field label="永久外貌（不含当前穿着）"><TextArea rows={2} value={draft.appearance} onChange={(e) => set('appearance', e.target.value)} /></Field></div>
          <div className="kwa-form-wide"><Field label="背景经历"><TextArea rows={3} value={draft.background} onChange={(e) => set('background', e.target.value)} /></Field></div>
        </div>
      </fieldset>

      <fieldset className="kwa-fieldset">
        <legend>当前动态</legend>
        <div className="kwa-form-grid">
          <Field label="可用状态"><Select size="sm" aria-label="可用状态" value={draft.availability} options={availOptions} onValueChange={(v) => set('availability', v as CharacterAvailability)} /></Field>
          <Field label="当前在场">
            <div className="kwa-inline-ctl">
              <Switch checked={draft.present === true} aria-label="当前在场" onCheckedChange={(v) => set('present', v)} />
              <span>{draft.present === true ? '在场' : '离场'}</span>
            </div>
          </Field>
          <Field label="所在位置"><TextField size="sm" value={draft.location} onChange={(e) => set('location', e.target.value)} /></Field>
          <Field label="当前情绪"><TextField size="sm" value={draft.mood} onChange={(e) => set('mood', e.target.value)} /></Field>
          <div className="kwa-form-wide"><Field label="当前着装"><TextArea rows={2} value={draft.attire} onChange={(e) => set('attire', e.target.value)} /></Field></div>
          <div className="kwa-form-wide"><Field label="体况 / 伤势"><TextField size="sm" value={draft.condition} onChange={(e) => set('condition', e.target.value)} /></Field></div>
          <div className="kwa-form-wide"><Field label="核心动机"><TextArea rows={2} value={draft.motivation} onChange={(e) => set('motivation', e.target.value)} /></Field></div>
          <div className="kwa-form-wide"><Field label="当前行动"><TextArea rows={2} value={draft.action} onChange={(e) => set('action', e.target.value)} /></Field></div>
          <div className="kwa-form-wide"><Field label="下一步打算"><TextArea rows={2} value={draft.plan} onChange={(e) => set('plan', e.target.value)} /></Field></div>
        </div>
      </fieldset>

      <fieldset className="kwa-fieldset">
        <legend>性格域（HEXACO + 依恋类型）</legend>
        <div className="kwa-hexaco-edit">
          {HEXACO_KEYS.map((hk) => (
            <Field key={hk} label={HEXACO_FULL[hk]}>
              <Select size="sm" aria-label={HEXACO_FULL[hk]} value={draft.personality[hk] === null ? '' : String(draft.personality[hk])}
                options={hexOptions} onValueChange={(v) => setP({ [hk]: v === '' ? null : Number(v) })} />
            </Field>
          ))}
          <Field label="依恋类型">
            <Select size="sm" aria-label="依恋类型" value={draft.personality.attachment} options={attachOptions} onValueChange={(v) => setP({ attachment: v as AttachmentStyle })} />
          </Field>
        </div>
        <div className="kwa-form-grid">
          <div className="kwa-form-wide"><Field label="外在气质 (surface)"><TextArea rows={2} value={draft.personality.surface} onChange={(e) => setP({ surface: e.target.value })} /></Field></div>
          <div className="kwa-form-wide"><Field label="价值观与底线 (values)"><TextArea rows={2} value={draft.personality.values} onChange={(e) => setP({ values: e.target.value })} /></Field></div>
          <div className="kwa-form-wide"><Field label="应激防御机制 (defense)"><TextArea rows={2} value={draft.personality.defense} onChange={(e) => setP({ defense: e.target.value })} /></Field></div>
          <div className="kwa-form-wide"><Field label="说话风格与口癖 (speech)"><TextArea rows={2} value={draft.personality.speech} onChange={(e) => setP({ speech: e.target.value })} /></Field></div>
        </div>
      </fieldset>

      <fieldset className="kwa-fieldset">
        <legend>亲密域（按需填写，纯中文）</legend>
        <div className="kwa-form-grid">
          {INTIMACY_LABELS.map(([ik, label]) => (
            <div key={ik} className="kwa-form-wide">
              <Field label={label}><TextArea rows={2} value={draft.intimacy[ik]} onChange={(e) => setIm({ [ik]: e.target.value })} /></Field>
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset className="kwa-fieldset">
        <legend>认知、秘密与关键记忆</legend>
        <div className="kwa-subblock">
          <div className="kwa-subhead">
            <span className="kwa-subtitle">认知来源</span><span className="kwa-count">{draft.knowledge.length} 条</span><span className="kwa-spacer" />
            <Button size="sm" variant="ghost" icon={<Icon name="plus" />} disabled={saving} onClick={addKnowledge}>添加认知</Button>
          </div>
          {draft.knowledge.map((k, i) => (
            <div key={k.key} className="kwa-repeat">
              <div className="kwa-repeat-head"><span className="kwa-repeat-title">{'认知 ' + (i + 1)}</span><span className="kwa-spacer" />
                <IconButton size="sm" variant="ghost" label={'删除认知 ' + (i + 1)} disabled={saving} onClick={() => set('knowledge', draft.knowledge.filter((_, j) => j !== i))}><Icon name="trash" /></IconButton>
              </div>
              <div className="kwa-repeat-grid">
                <Field label="键名"><TextField size="sm" value={k.dictKey} onChange={(e) => updateKnowledge(i, { dictKey: e.target.value })} /></Field>
                <Field label="可信度"><Select size="sm" value={k.type} options={KNOWLEDGE_TYPES.map((t) => ({ value: t, label: t }))} onValueChange={(v) => updateKnowledge(i, { type: normalizeKnowledgeType(v) })} /></Field>
                <Field label="来源"><TextField size="sm" value={k.source} onChange={(e) => updateKnowledge(i, { source: e.target.value })} /></Field>
              </div>
              <Field label="内容"><TextArea rows={2} value={k.content} onChange={(e) => updateKnowledge(i, { content: e.target.value })} /></Field>
            </div>
          ))}
        </div>
        <div className="kwa-subblock">
          <div className="kwa-subhead">
            <span className="kwa-subtitle">独立秘密</span><span className="kwa-count">{draft.secrets.length} 条</span><span className="kwa-spacer" />
            <Button size="sm" variant="ghost" icon={<Icon name="plus" />} disabled={saving} onClick={addSecret}>添加秘密</Button>
          </div>
          {draft.secrets.map((s, i) => (
            <div key={s.key} className="kwa-repeat">
              <div className="kwa-repeat-head"><span className="kwa-repeat-title">{'秘密 ' + (i + 1)}</span><span className="kwa-spacer" />
                <IconButton size="sm" variant="ghost" label={'删除秘密 ' + (i + 1)} disabled={saving} onClick={() => set('secrets', draft.secrets.filter((_, j) => j !== i))}><Icon name="trash" /></IconButton>
              </div>
              <div className="kwa-repeat-grid">
                <Field label="键名"><TextField size="sm" value={s.dictKey} onChange={(e) => updateSecret(i, { dictKey: e.target.value })} /></Field>
                <Field label="已暴露"><Switch checked={s.exposed} onCheckedChange={(v) => updateSecret(i, { exposed: v })} /></Field>
                <Field label="知情者 ID（逗号分隔）"><TextField size="sm" value={s.knownBy} onChange={(e) => updateSecret(i, { knownBy: e.target.value })} /></Field>
              </div>
              <Field label="秘密内容"><TextArea rows={2} value={s.content} onChange={(e) => updateSecret(i, { content: e.target.value })} /></Field>
            </div>
          ))}
        </div>
        <div className="kwa-subblock">
          <div className="kwa-subhead">
            <span className="kwa-subtitle">关键记忆</span><span className="kwa-count">{draft.memories.length} 条</span><span className="kwa-spacer" />
            <Button size="sm" variant="ghost" icon={<Icon name="plus" />} disabled={saving} onClick={addMemory}>添加记忆</Button>
          </div>
          {draft.memories.map((m, i) => (
            <div key={m.key} className="kwa-repeat">
              <div className="kwa-repeat-head"><span className="kwa-repeat-title">{'记忆 ' + (i + 1)}</span><span className="kwa-spacer" />
                <IconButton size="sm" variant="ghost" label={'删除记忆 ' + (i + 1)} disabled={saving} onClick={() => set('memories', draft.memories.filter((_, j) => j !== i))}><Icon name="trash" /></IconButton>
              </div>
              <div className="kwa-repeat-grid">
                <Field label="键名"><TextField size="sm" value={m.dictKey} onChange={(e) => updateMemory(i, { dictKey: e.target.value })} /></Field>
                <Field label="楼层"><TextField size="sm" type="number" value={m.floor} onChange={(e) => updateMemory(i, { floor: e.target.value })} /></Field>
                <Field label="影响"><TextField size="sm" value={m.impact} onChange={(e) => updateMemory(i, { impact: e.target.value })} /></Field>
              </div>
              <Field label="记忆摘要"><TextArea rows={2} value={m.summary} onChange={(e) => updateMemory(i, { summary: e.target.value })} /></Field>
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset className="kwa-fieldset">
        <legend>人际关系</legend>
        {showStructuredRelations ? (
          <div className="kwa-subblock">
            <div className="kwa-subhead">
              <span className="kwa-subtitle">单向关系</span><span className="kwa-count">{draft.relations.length} 条</span><span className="kwa-spacer" />
              <Button size="sm" variant="ghost" icon={<Icon name="plus" />} disabled={saving || !canAddRelation} onClick={addRelation}>添加关系</Button>
            </div>
            {draft.relations.map((r, i) => {
              const targetCh = characters.find((c) => c.id === r.target);
              const rev = targetCh && targetCh.relations ? targetCh.relations[selfId] : undefined;
              const revText = rev ? [asString(rev.role).trim(), asString(rev.attitude).trim()].filter(Boolean).join(' · ') : '';
              return (
                <div key={r.key} className="kwa-repeat">
                  <div className="kwa-repeat-head"><span className="kwa-repeat-title">{'关系 ' + (i + 1)}</span><span className="kwa-spacer" />
                    <IconButton size="sm" variant="ghost" label={'删除第 ' + (i + 1) + ' 条关系'} disabled={saving} onClick={() => set('relations', draft.relations.filter((_, j) => j !== i))}><Icon name="trash" /></IconButton>
                  </div>
                  <div className="kwa-repeat-grid">
                    <Field label="对象"><Select size="sm" value={r.target} options={relationOptions(r, i)} onValueChange={(v) => updateRelation(i, { target: v })} /></Field>
                    <Field label="关系"><TextField size="sm" value={r.role} placeholder="如 青梅竹马" onChange={(e) => updateRelation(i, { role: e.target.value })} /></Field>
                    <Field label="态度"><TextField size="sm" value={r.attitude} placeholder="如 表面亲近暗中提防" onChange={(e) => updateRelation(i, { attitude: e.target.value })} /></Field>
                    <Field label="羁绊"><TextField size="sm" value={r.bond} placeholder="如 曾共患难" onChange={(e) => updateRelation(i, { bond: e.target.value })} /></Field>
                    <Field label="亲密进展"><TextField size="sm" value={r.intimacy} placeholder="如 仅止于牵手" onChange={(e) => updateRelation(i, { intimacy: e.target.value })} /></Field>
                  </div>
                  {showReverse ? <p className="kwa-hint">{'对方视角（只读）：' + (targetCh ? (revText || '未记录') : '未建档')}</p> : null}
                </div>
              );
            })}
          </div>
        ) : <p className="kwa-hint">主角视角下不展示或编辑涉及其他人物编号的单向关系。</p>}
      </fieldset>

      <div className="kwa-actions">
        <Button size="sm" variant="ghost" disabled={saving} onClick={onCancel}>取消</Button>
        <Button size="sm" variant="primary" type="submit" busy={saving} disabled={saving}>{isNew ? '创建人物' : '保存修改'}</Button>
      </div>
    </form>
  );
}

/* ───────────────────────── 页面共用属性 ───────────────────────── */

interface PageProps {
  api: WorldApi;
  data: WorldData;
  characters: WorldCharacter[];
  mode: Mode;
  wide: boolean;
  onSavedCharacter: (ch: WorldCharacter) => void;
  notify: (message: string, tone?: ToastTone) => void;
  onJump: (floor: number) => void;
  onModeChange: (mode: Mode) => void;
  go: (tab: string, openId?: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}

/* ───────────────────────── 我的角色 ───────────────────────── */

function HeroPage({ api, data, characters, mode, onSavedCharacter, notify, onJump, onModeChange, go, onDirtyChange }: PageProps): React.JSX.Element {
  const hero = React.useMemo(
    () => characters.find((c) => (c.tier || '').trim() === '玩家角色') ?? null,
    [characters]
  );
  const [editing, setEditing] = React.useState<{ original: WorldCharacter; draft: CharacterDraft; initial: CharacterDraft } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const [bindId, setBindId] = React.useState('');
  const [pendingSetup, setPendingSetup] = React.useState<'bind' | 'create' | null>(null);
  const [setupError, setSetupError] = React.useState('');
  const [newName, setNewName] = React.useState('');
  const [newRole, setNewRole] = React.useState('');

  const dirty = !!editing && draftDirty(editing.draft, editing.initial);
  useDirtyReporter(dirty, onDirtyChange);

  /* 切换聊天或主角换了人：丢掉草稿（同一主角的快照更新不会打断编辑） */
  const viewKey = data.chatId + '|' + (hero ? hero.id : '');
  const lastKey = React.useRef(viewKey);
  React.useEffect(() => {
    if (lastKey.current === viewKey) { return; }
    lastKey.current = viewKey;
    setEditing(null);
    setError('');
    setConfirmDiscard(false);
  }, [viewKey]);

  const sorted = React.useMemo(() => sortCharacters(characters), [characters]);
  const bindValue = sorted.some((c) => c.id === bindId) ? bindId : (sorted[0]?.id ?? '');

  const startEdit = (): void => {
    if (!hero) { return; }
    const draft = draftFromCharacter(hero);
    setError('');
    setEditing({ original: hero, draft, initial: cloneDraft(draft) });
  };

  const cancelEdit = (): void => {
    if (saving) { return; }
    if (dirty) { setConfirmDiscard(true); return; }
    setEditing(null);
    setError('');
  };

  const onDraftChange = (next: CharacterDraft): void => {
    setEditing((e) => (e ? { ...e, draft: next } : e));
    if (error) { setError(''); }
  };

  const save = async (): Promise<void> => {
    if (!editing || !hero || saving) { return; }
    const built = buildRecord(editing.draft);
    if (!built.record.name) { setError('请填写人物姓名。'); return; }
    if (built.knowledgeError) { setError(built.knowledgeError); return; }
    const initialRecord = buildRecord(editing.initial).record;
    const nextRecord = built.record;
    const patch = diffRecord(initialRecord, nextRecord);
    if (Object.keys(patch).length === 0) { setEditing(null); setError(''); return; }
    setSaving(true);
    setError('');
    try {
      await api.saveCharacter(hero.id, patch);
      const saved: WorldCharacter = { ...editing.original, ...nextRecord, id: hero.id };
      onSavedCharacter(saved);
      setEditing(null);
      notify('已保存「' + displayName(saved) + '」', 'success');
    } catch (err) {
      setError('保存失败：' + msgOf(err) + '。修改还在，可以直接重试。');
    } finally {
      setSaving(false);
    }
  };

  const bindHero = async (): Promise<void> => {
    if (pendingSetup || !bindValue) { return; }
    const target = sorted.find((c) => c.id === bindValue);
    if (!target) { setSetupError('请选择一位已有人物。'); return; }
    setPendingSetup('bind');
    setSetupError('');
    try {
      await api.saveCharacter(target.id, { tier: '玩家角色' });
      const saved: WorldCharacter = { ...target, tier: '玩家角色' };
      onSavedCharacter(saved);
      notify('已绑定「' + displayName(saved) + '」为主角', 'success');
    } catch (err) {
      setSetupError('绑定失败：' + msgOf(err) + '。请稍后重试。');
    } finally {
      setPendingSetup(null);
    }
  };

  const createHero = async (): Promise<void> => {
    if (pendingSetup) { return; }
    const name = newName.trim();
    if (!name) { setSetupError('请填写主角姓名。'); return; }
    setPendingSetup('create');
    setSetupError('');
    const id = makeId('hero', characters.map((c) => c.id));
    const draft = newCharacterDraft('玩家角色', name, newRole);
    const built = buildRecord(draft);
    try {
      await api.saveCharacter(id, { ...built.record });
      const saved: WorldCharacter = { ...built.record, id, name };
      onSavedCharacter(saved);
      setNewName('');
      setNewRole('');
      notify('已新建主角「' + name + '」', 'success');
    } catch (err) {
      setSetupError('新建失败：' + msgOf(err) + '。填写的内容还在，可以直接重试。');
    } finally {
      setPendingSetup(null);
    }
  };

  /* ── 还没有主角：绑定现有或新建 ── */
  if (!hero) {
    const busy = pendingSetup !== null;
    return (
      <div className="kwa-page">
        <div className="kwa-setup">
          <div className="kwa-setup-head">
            <h3 className="kwa-setup-title">还没有主角档案</h3>
            <p className="kwa-setup-desc">
              主角固定在「我的角色」，与图鉴共用同一份人物记录，也参加人物图鉴的搜索与编辑。
              {mode === 'hero'
                ? '主角视角下不展示其他人物：可以直接新建主角，或切换到防剧透 / 上帝视角后再绑定已有人物。'
                : '绑定一位已有人物，或者直接新建主角。'}
            </p>
          </div>
          <div className="kwa-setup-grid" data-single={mode === 'hero' ? '' : undefined}>
            {mode !== 'hero' ? (
              <section className="kwa-card" aria-label="绑定已有人物">
                <h4 className="kwa-card-title">绑定已有人物</h4>
                <p className="kwa-hint">绑定后会把该人物的分级改为「玩家角色」，其余档案保持不变。</p>
                {sorted.length > 0 ? (
                  <form className="kwa-setup-form" onSubmit={(e) => { e.preventDefault(); void bindHero(); }}>
                    <Field label="选择人物">
                      <Select size="sm" aria-label="选择要绑定为主角的人物" value={bindValue}
                        options={sorted.map((c) => ({ value: c.id, label: displayName(c) + ' · ' + tierText(c) }))}
                        onValueChange={(v) => { setBindId(v); if (setupError) { setSetupError(''); } }} />
                    </Field>
                    <div className="kwa-actions">
                      <Button size="sm" type="submit" busy={pendingSetup === 'bind'} disabled={busy}>{pendingSetup === 'bind' ? '绑定中' : '绑定为主角'}</Button>
                    </div>
                  </form>
                ) : <p className="kwa-none">还没有可绑定的人物，请先新建主角，或在人物图鉴里新建人物。</p>}
              </section>
            ) : null}
            <section className="kwa-card" aria-label="新建主角">
              <h4 className="kwa-card-title">新建主角</h4>
              <p className="kwa-hint">创建后会以「玩家角色」分级建档，其余资料可以随时补充和修改。</p>
              <form className="kwa-setup-form" onSubmit={(e) => { e.preventDefault(); void createHero(); }}>
                <Field label="姓名（必填）">
                  <TextField size="sm" value={newName} placeholder="如 林越" autoComplete="off" disabled={busy}
                    onChange={(e) => { setNewName(e.target.value); if (setupError) { setSetupError(''); } }} />
                </Field>
                <Field label="定位 / 身份（选填）">
                  <TextField size="sm" value={newRole} placeholder="如 侦探 / 学生会长" autoComplete="off" disabled={busy}
                    onChange={(e) => { setNewRole(e.target.value); if (setupError) { setSetupError(''); } }} />
                </Field>
                <div className="kwa-actions">
                  <Button size="sm" variant="primary" type="submit" busy={pendingSetup === 'create'} disabled={busy}>{pendingSetup === 'create' ? '创建中' : '新建主角'}</Button>
                </div>
              </form>
            </section>
          </div>
          {setupError ? <p className="kwa-error" role="alert">{setupError}</p> : null}
        </div>
      </div>
    );
  }

  const stories = data.world?prepareStories(data.stories):[];

  return (
    <div className="kwa-page">
      {editing ? (
        <CharacterEditor
          draft={editing.draft} isNew={false} selfId={hero.id} characters={characters} mode={mode} context="hero"
          saving={saving} error={error} onChange={onDraftChange} onSubmit={() => { void save(); }} onCancel={cancelEdit}
        />
      ) : (
        <CharacterSheet
          onBack={()=>go('home')} key={data.chatId+mode+hero.id} ch={hero} characters={characters} mode={mode} context="hero" onPerson={id=>go('codex',id)} stories={stories} chatId={data.chatId}
          onJump={onJump} onEdit={startEdit} editLabel="编辑档案"
        />
      )}
      <DiscardDialog
        open={confirmDiscard}
        onKeep={() => setConfirmDiscard(false)}
        onDiscard={() => { setConfirmDiscard(false); setEditing(null); setError(''); }}
      />
    </div>
  );
}

/* ───────────────────────── 人物图鉴 ───────────────────────── */

interface CodexSeed { id: string; seq: number }
interface EditState { id: string | null; newId: string | null; original: WorldCharacter | null; draft: CharacterDraft; initial: CharacterDraft }

interface CodexProps extends PageProps {
  backRef:React.MutableRefObject<(()=>void)|null>;
  seed: CodexSeed | null;
  onSeedConsumed: (seq: number) => void;
}

function CodexPage({ backRef,go,api, data, characters, mode, wide, seed, onSeedConsumed, onSavedCharacter, notify, onModeChange, onJump, onDirtyChange }: CodexProps): React.JSX.Element {
  const usableSeed = seed && mode !== 'hero' && characters.some((c) => c.id === seed.id) ? seed : null;
  const [cards,setCards]=React.useState(true);
  const count=characters.filter(c=>c.tier!=='玩家角色').length;
  const [selId, setSelId] = React.useState<string | null>(usableSeed ? usableSeed.id : null);
  const [editing, setEditing] = React.useState<EditState | null>(null);
  const [editingError, setEditingError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [tierFilter, setTierFilter] = React.useState('all');
  const [presentFilter, setPresentFilter] = React.useState('all');
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const pendingRef = React.useRef<(() => void) | null>(null);
  const consumedSeq = React.useRef(usableSeed ? usableSeed.seq : 0);

  const listPaneRef = React.useRef<HTMLDivElement>(null);
  const detailPaneRef = React.useRef<HTMLDivElement>(null);
  const savedScrollRef = React.useRef<{ target: ScrollTarget; top: number; focusId: string | null } | null>(null);

  const dirty = !!editing && draftDirty(editing.draft, editing.initial);
  const dirtyEffective = dirty && mode !== 'hero';
  useDirtyReporter(dirtyEffective, onDirtyChange);

  /* 切换聊天：清空选择、筛选与草稿 */
  const lastChat = React.useRef(data.chatId);
  React.useEffect(() => {
    if (lastChat.current === data.chatId) { return; }
    lastChat.current = data.chatId;
    setSelId(null);
    setEditing(null);
    setEditingError('');
    setQuery('');
    setTierFilter('all');
    setPresentFilter('all');
    setConfirmDiscard(false);
    pendingRef.current = null;
    savedScrollRef.current = null;
  }, [data.chatId]);

  /* 切到主角视角：图鉴被锁住，清掉正在编辑的草稿，避免隐藏的未保存状态卡住页签切换 */
  React.useEffect(() => {
    if (mode !== 'hero') { return; }
    setEditing(null);
    setEditingError('');
    setConfirmDiscard(false);
    pendingRef.current = null;
  }, [mode]);

  /* 外部要求打开某个人物（首屏 initialId 或从「我的角色」跳来） */
  React.useEffect(() => {
    if (!seed || seed.seq === consumedSeq.current) { return; }
    consumedSeq.current = seed.seq;
    onSeedConsumed(seed.seq);
    if (mode === 'hero') { return; }
    if (!characters.some((c) => c.id === seed.id)) { return; }
    setEditing(null);
    setEditingError('');
    setSelId(seed.id);
  }, [seed, mode, characters, onSeedConsumed]);

  React.useEffect(() => {
    if (usableSeed) { onSeedConsumed(usableSeed.seq); }
    /* 只处理挂载时带来的那一次 */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = sortCharacters(characters).filter((c) => {
      const tier = (c.tier || '').trim();
      if (tier==='玩家角色')return false;
      if (tierFilter !== 'all' && tier !== tierFilter) { return false; }
      if (presentFilter === 'present' && c.present !== true) { return false; }
      if (presentFilter === 'away' && c.present !== false) { return false; }
      if (presentFilter === 'unknown' && c.present !== undefined) { return false; }
      if (!q) { return true; }
      const fields = [
        c.name, c.id, ...(c.aliases || []), c.role, c.faction, tier, c.gender, c.age,
        c.appearance, c.publicPersona, c.personality?.surface, c.personality?.speech
      ];
      if (mode === 'all' || c.present) { fields.push(AVAILABILITY_LABELS[normAvail(c.availability)], c.condition, c.mood, c.attire, c.location, c.action); }
      if (mode === 'all') { fields.push(c.background, c.motivation, c.plan); }
      return fields.some((f) => (f || '').toLowerCase().includes(q));
    });
    return list;
  }, [characters, query, tierFilter, presentFilter, mode]);

    const tiersInUse = React.useMemo(() => {
    const set = new Set<string>();
    for (const c of characters) {
      const t = (c.tier || '').trim();
      if (t && t!=='玩家角色') { set.add(t); }
    }
    const ordered = TIERS.filter((t) => set.has(t)) as string[];
    for (const t of Array.from(set)) {
      if (!ordered.includes(t)) { ordered.push(t); }
    }
    return ordered;
  }, [characters]);

  const filtersActive = query.trim() !== '' || tierFilter !== 'all' || presentFilter !== 'all';
  const clearFilters = (): void => { setQuery(''); setTierFilter('all'); setPresentFilter('all'); };

  const selChar = selId ? (characters.find((c) => c.id === selId) ?? null) : null;
  const creating = editing !== null && editing.id === null;
  const showDetail = editing !== null || selId !== null;
  const view = showDetail ? 'detail' : 'list';

  /* 手机：进详情把外层滚动归零；返回列表恢复原来的列表位置与焦点 */
  const prevViewRef = React.useRef(view);
  React.useLayoutEffect(() => {
    const prev = prevViewRef.current;
    prevViewRef.current = view;
    const anchor = view === 'detail' ? detailPaneRef.current : listPaneRef.current;
    const target = findScroller(anchor);
    if (prev === 'list' && view === 'detail') {
      savedScrollRef.current = { target, top: getScroll(target), focusId: selId };
      setScroll(target, 0);
    } else if (prev === 'detail' && view === 'list' && savedScrollRef.current) {
      const saved = savedScrollRef.current;
      savedScrollRef.current = null;
      if (saved.target.el === target.el && saved.target.win === target.win) {
        setScroll(target, saved.top);
      }
      const id = saved.focusId;
      if (id && listPaneRef.current) {
        const nodes = listPaneRef.current.querySelectorAll<HTMLElement>('[data-person-id]');
        for (const node of Array.from(nodes)) {
          if (node.getAttribute('data-person-id') === id) { node.focus({ preventScroll: true }); break; }
        }
      }
    }
  }, [view, wide, selId]);

  const attempt = (fn: () => void): void => {
    if (dirtyEffective) {
      pendingRef.current = fn;
      setConfirmDiscard(true);
      return;
    }
    fn();
  };

  const onNew = (): void => {
    attempt(() => {
      const fresh = newCharacterDraft('次要配角');
      setEditingError('');
      setEditing({ id: null, newId: makeId('c', characters.map((c) => c.id)), original: null, draft: fresh, initial: cloneDraft(fresh) });
    });
  };

  const onEdit = (id: string): void => {
    const ch = characters.find((c) => c.id === id);
    if (!ch) { return; }
    attempt(() => {
      const draft = draftFromCharacter(ch);
      setEditingError('');
      setEditing({ id: ch.id, newId: null, original: ch, draft, initial: cloneDraft(draft) });
    });
  };

  const onSelect = (id: string): void => {
    if(characters.some(c=>c.id===id&&c.tier==='玩家角色')){go('hero');return;}
    if (id === selId && (editing === null || editing.id === id)) { return; }
    attempt(() => {
      setEditing(null);
      setEditingError('');
      setSelId(id);
    });
  };

  const onBack = (): void => {
    if (editing === null && selId === null) { return; }
    attempt(() => {
      setEditing(null);
      setEditingError('');
      setSelId(null);
    });
  };

  React.useLayoutEffect(()=>{
    backRef.current=showDetail?onBack:null;
    return ()=>{backRef.current=null;};
  });

  const onCancelEdit = (): void => {
    if (saving) { return; }
    attempt(() => {
      setEditing(null);
      setEditingError('');
    });
  };

  const onDraftChange = (next: CharacterDraft): void => {
    setEditing((e) => (e ? { ...e, draft: next } : e));
    if (editingError) { setEditingError(''); }
  };

  const saveEditing = async (): Promise<void> => {
    if (!editing || saving) { return; }
    const built = buildRecord(editing.draft);
    if (!built.record.name) { setEditingError('请填写人物姓名。'); return; }
    if (built.knowledgeError) { setEditingError(built.knowledgeError); return; }
    const initialRecord = buildRecord(editing.initial).record;
    const nextRecord = built.record;

    if (editing.id === null) {
      const id = editing.newId || makeId('c', characters.map((c) => c.id));
      const payload: Partial<WorldCharacter> = { ...nextRecord };
      setSaving(true);
      setEditingError('');
      try {
        await api.saveCharacter(id, payload);
        const saved: WorldCharacter = { ...payload, id, name: nextRecord.name };
        onSavedCharacter(saved);
        setEditing(null);
        setSelId(id);
        notify('已新建人物「' + nextRecord.name + '」', 'success');
      } catch (err) {
        setEditingError('保存失败：' + msgOf(err) + '。修改还在，可以直接重试。');
      } finally {
        setSaving(false);
      }
      return;
    }

    const original = editing.original;
    if (!original) { return; }
    const patch = diffRecord(initialRecord, nextRecord);
    if (Object.keys(patch).length === 0) {
      setEditing(null);
      setEditingError('');
      return;
    }
    setSaving(true);
    setEditingError('');
    try {
      await api.saveCharacter(original.id, patch);
      const saved: WorldCharacter = { ...original, ...nextRecord, id: original.id };
      onSavedCharacter(saved);
      setEditing(null);
      notify('已保存「' + displayName(saved) + '」', 'success');
    } catch (err) {
      setEditingError('保存失败：' + msgOf(err) + '。修改还在，可以直接重试。');
    } finally {
      setSaving(false);
    }
  };

  /* ── 主角视角：不渲染人物列表、搜索词与任何统计 ── */
  if (mode === 'hero') {
    return (
      <div className="kwa-page">
        <LockedNotice
          title="主角视角下不展示人物图鉴"
          description="当前只保留主角自己的档案，以及主角已知的环境事件。切换到防剧透模式或上帝视角后，才能查看其他人物。"
          onModeChange={onModeChange}
        />
      </div>
    );
  }

  const tierOptions: Array<{ value: string; label: string }> = [
    { value: 'all', label: '全部分级' },
    ...tiersInUse.map((t) => ({ value: t, label: t }))
  ];
  const presentOptions = [
    { value: 'all', label: '全部状态' },
    { value: 'present', label: '在场' },
    { value: 'away', label: '离场' },
    { value: 'unknown', label: '未记录' }
  ];

  let detailNode: React.ReactNode;
  if (editing) {
    detailNode = (
      <CharacterEditor
        draft={editing.draft} isNew={creating} selfId={editing.id ?? editing.newId ?? ''} characters={characters}
        mode={mode} context="codex" saving={saving} error={editingError} onChange={onDraftChange}
        onSubmit={() => { void saveEditing(); }} onCancel={onCancelEdit}
      />
    );
  } else if (selId && !selChar) {
    detailNode = (
      <EmptyState icon="archive" title="找不到这位人物" description="档案可能刚被删除或移出了当前聊天。返回列表重新选择即可。"
        actions={<Button size="sm" onClick={onBack}>返回列表</Button>} />
    );
  } else if (selChar) {
    detailNode = (
      <CharacterSheet
        onBack={onBack} key={data.chatId+mode+selChar.id} sequence={filtered} onPerson={onSelect} ch={selChar} characters={characters} mode={mode} context="codex" stories={data.world?prepareStories(data.stories):[]} chatId={data.chatId}
        onJump={onJump} onEdit={() => onEdit(selChar.id)} editLabel="编辑档案"
      />
    );
  } else {
    detailNode = (
      <div className="kwa-detail-empty">
        <span className="kwa-empty-ico" aria-hidden="true"><Icon name="library" size={20} /></span>
        <p className="kwa-empty-title">选择一位人物查看档案</p>
        <p className="kwa-empty-desc">从左侧列表点选人物，即可查看资料、秘密、关系与关联经历，也可以直接编辑。</p>
        <Button size="sm" variant="ghost" icon={<Icon name="plus" />} onClick={onNew}>新建人物</Button>
      </div>
    );
  }

  return (
    <div className="kwa-page">
      <div className="kwa-codex-grid" data-view={view}>
        <div className="kwa-codex-pane kwa-codex-pane--list" ref={listPaneRef} aria-label="人物列表区">
          <div className="kwa-listbar">
            <button className="kwa-link" type="button" onClick={()=>setCards(!cards)} aria-label={cards?'切换列表':'切换卡片'}><Icon name={cards?'list':'layers'} size={18}/></button>
            <TextField size="sm" type="search" value={query} placeholder="搜索姓名、定位、外貌、位置…" aria-label="搜索人物" autoComplete="off"
              onChange={(e) => setQuery(e.target.value)} />
            <Button size="sm" icon={<Icon name="plus" />} onClick={onNew}>新建人物</Button>
          </div>
          <div className="kwa-filterbar">
            <span className="kwa-select-w">
              <Select size="sm" aria-label="按分级筛选" value={tierFilter} options={tierOptions} onValueChange={setTierFilter} />
            </span>
            <span className="kwa-select-w">
              <Select size="sm" aria-label="按在场状态筛选" value={presentFilter} options={presentOptions} onValueChange={setPresentFilter} />
            </span>
            {filtersActive ? <Button size="sm" variant="ghost" onClick={clearFilters}>清除筛选</Button> : null}
            <span className="kwa-count">{filtersActive ? filtered.length + ' / ' + count + ' 人' : '共 ' + count + ' 人'}</span>
          </div>
          {count === 0 ? (
            <EmptyState icon="users" title="还没有人物档案" description="推演中登场的人物会自动收录；也可以现在手动新建一位。"
              actions={<Button size="sm" variant="primary" icon={<Icon name="plus" />} onClick={onNew}>新建人物</Button>} />
          ) : filtered.length === 0 ? (
            <EmptyState icon="search" title="没有符合条件的人物" description="换个关键词，或者放宽分级与在场状态筛选。"
              actions={<Button size="sm" variant="ghost" onClick={clearFilters}>清除筛选</Button>} />
          ) : (
            <div className="kwa-people" data-cards={cards} role="listbox" aria-label="人物列表">
              {filtered.slice(0, CSS_COUNT_LIMIT).map((c) => {
                const active = !editing && selId === c.id;
                const role = (c.role || '').trim();
                const loc = mode==='all'||c.present ? (c.location || '').trim() : '';
                const sub = [role || tierText(c), loc].filter(Boolean).join(' · ');
                return (
                  <button key={c.id} type="button" role="option" aria-selected={active} className="kwa-person"
                    data-person-id={c.id} onClick={() => onSelect(c.id)}>
                    {cards?<CoverThumb ch={c}/>:<Avatar id={c.id} name={displayName(c)} {...(c.avatar ? { src: c.avatar } : {})} />}
                    <span className="kwa-person-main">
                      <span className="kwa-person-top">
                        <span className="kwa-person-name">{displayName(c)}</span>
                        {!cards&&<TierBadge tier={c.tier} />}
                      </span>
                      <span className="kwa-person-sub">{sub}</span>
                    </span>
                    {c.present !== undefined ? <span className="kwa-presence" data-present={c.present ? 'true' : 'false'}>{c.present ? '在场' : '离场'}</span> : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="kwa-codex-pane kwa-codex-pane--detail" ref={detailPaneRef} aria-label="人物详情区">
          <div className="kwa-backbar">
            <Button size="sm" variant="ghost" icon={<Icon name="chevron-left" />} onClick={onBack}>返回人物列表</Button>
          </div>
          {detailNode}
        </div>
      </div>
      <DiscardDialog
        open={confirmDiscard}
        onKeep={() => { setConfirmDiscard(false); pendingRef.current = null; }}
        onDiscard={() => {
          const fn = pendingRef.current;
          pendingRef.current = null;
          setConfirmDiscard(false);
          if (fn) { fn(); }
        }}
      />
    </div>
  );
}

/* ───────────────────────── 环境事件（含世界概览） ───────────────────────── */

interface EventDraft {
  id: string; title: string; actor: string; status: EventStatus; progress: string; maxSteps: string;
  stage: string; trigger: string; visibility: 'known' | 'hidden'; scope: string; links: string[];
}

function eventDraftFrom(e: WorldEvent): EventDraft {
  return {
    id: e.id, title: e.title, actor: e.actor, status: e.status, progress: String(e.progress), maxSteps: String(e.maxSteps),
    stage: e.stage, trigger: e.trigger, visibility: e.visibility, scope: e.scope || '小范围', links: e.links.slice()
  };
}

function EventsPage({ api, data, characters, mode, onJump: _unusedJump, notify }: PageProps): React.JSX.Element {
  const [statusFilter, setStatusFilter] = React.useState<'all' | EventStatus>('all');
  const [revealed, setRevealed] = React.useState<Record<string, boolean>>({});
  const [pending, setPending] = React.useState<string | null>(null);
  const [dialog, setDialog] = React.useState<EventDraft | null>(null);
  const [formError, setFormError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<WorldEvent | null>(null);
  const [deleteError, setDeleteError] = React.useState('');
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => { setRevealed({}); }, [mode, data.chatId]);
  React.useEffect(() => {
    setStatusFilter('all');
    setDialog(null);
    setFormError('');
    setDeleteTarget(null);
    setDeleteError('');
    setPending(null);
  }, [data.chatId]);

  const canEdit = mode !== 'hero';
  const events = data.events;
  const base = canEdit ? events : events.filter((e) => e.visibility === 'known');
  const isMaskedHidden = (e: WorldEvent): boolean => mode === 'mask' && e.visibility === 'hidden' && revealed[e.id] !== true;

  const openEvents = base.filter((e) => !isMaskedHidden(e) && (statusFilter === 'all' || e.status === statusFilter));
  openEvents.sort((a, b) => {
    const r = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (r !== 0) { return r; }
    const ra = a.maxSteps > 0 ? a.progress / a.maxSteps : 0;
    const rb = b.maxSteps > 0 ? b.progress / b.maxSteps : 0;
    if (rb !== ra) { return rb - ra; }
    return a.title.localeCompare(b.title, 'zh-Hans-CN');
  });
  const maskedEvents = base.filter((e) => isMaskedHidden(e));
  const ordered = [...openEvents, ...maskedEvents];

  /* 概览：防剧透模式下，尚未揭示的暗线不计入状态分布，只计「待揭示」数量；主角视角不显示概览。 */
  const revealedOrKnown = events.filter((e) => e.visibility === 'known' || (mode === 'all') || revealed[e.id] === true);
  const byStatus: Record<EventStatus, number> = { active: 0, dormant: 0, resolved: 0 };
  for (const e of revealedOrKnown) { byStatus[e.status] += 1; }
  const maskedCount = mode === 'mask' ? events.filter((e) => e.visibility === 'hidden' && revealed[e.id] !== true).length : 0;

  const nameOf = (id: string): string => {
    const c = characters.find((x) => x.id === id);
    return c ? displayName(c) : id + '（未建档）';
  };

  const runAction = (e: WorldEvent, action: string, fn: () => Promise<unknown>): void => {
    if (pending) { return; }
    const key = e.id + ':' + action;
    setPending(key);
    void Promise.resolve().then(fn).catch((err) => {
      notify('操作失败：' + msgOf(err), 'danger');
    }).finally(() => {
      setPending((p) => (p === key ? null : p));
    });
  };

  const changeStatus = (e: WorldEvent, next: EventStatus): void => {
    const label = next === 'dormant' ? '已暂停' : next === 'resolved' ? '已结案' : e.status === 'resolved' ? '已重新开启' : '已继续';
    runAction(e, next, () => api.upsert(e.id, { status: next }).then(() => {
      notify(label + '「' + (e.title || '未命名事件') + '」', 'success');
    }));
  };

  const openNewEvent = (): void => {
    setFormError('');
    setDialog({
      id: '', title: '', actor: '', status: 'active', progress: '0', maxSteps: '4', stage: '', trigger: '',
      visibility: 'hidden', scope: '小范围', links: []
    });
  };

  const openEditEvent = (e: WorldEvent): void => {
    setFormError('');
    setDialog(eventDraftFrom(e));
  };

  const saveEvent = async (): Promise<void> => {
    if (!dialog || saving) { return; }
    const title = dialog.title.trim();
    if (!title) { setFormError('请填写事件标题。'); return; }
    const maxRaw = Number(dialog.maxSteps);
    const maxSteps = Number.isFinite(maxRaw) ? clamp(Math.round(maxRaw), 2, 8) : 4;
    const progRaw = Number(dialog.progress);
    const progress = Number.isFinite(progRaw) ? clamp(Math.round(progRaw), 0, maxSteps) : 0;
    const id = dialog.id || makeId('ev', events.map((e) => e.id));
    const patch: Partial<WorldEvent> = {
      title, actor: dialog.actor.trim(), status: dialog.status, progress, maxSteps,
      stage: dialog.stage.trim(), trigger: dialog.trigger.trim(), visibility: dialog.visibility,
      scope: dialog.scope.trim() || '小范围',
      links: dialog.links.filter((lid, i, arr) => arr.indexOf(lid) === i && characters.some((c) => c.id === lid))
    };
    const wasEdit = !!dialog.id;
    setSaving(true);
    setFormError('');
    try {
      await api.upsert(id, patch);
      setRevealed((prev) => ({ ...prev, [id]: true }));   /* 刚新建 / 刚编辑的事件立刻对自己可见，避免刚建完就被自己遮住 */
      setDialog(null);
      notify((wasEdit ? '已更新事件「' : '已新建事件「') + title + '」', 'success');
    } catch (err) {
      setFormError('保存失败：' + msgOf(err) + '。修改还在，可以直接重试。');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget || deleting) { return; }
    setDeleting(true);
    setDeleteError('');
    try {
      await api.remove(deleteTarget.id);
      notify('已删除事件「' + (deleteTarget.title || '未命名事件') + '」', 'success');
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError('删除失败：' + msgOf(err) + '。事件没有被删除，可以重试。');
    } finally {
      setDeleting(false);
    }
  };

  const toggleLink = (id: string, on: boolean): void => {
    setDialog((d) => {
      if (!d) { return d; }
      const links = on ? (d.links.includes(id) ? d.links : [...d.links, id]) : d.links.filter((x) => x !== id);
      return { ...d, links };
    });
  };

  const scopeOptions: Array<{ value: string; label: string }> = SCOPES.map((s) => ({ value: s, label: s }));
  if (dialog && dialog.scope && !(SCOPES as readonly string[]).includes(dialog.scope)) {
    scopeOptions.push({ value: dialog.scope, label: dialog.scope + '（旧版）' });
  }

  return (
    <div className="kwa-page">
      {canEdit ? (
        <small className="kwa-muted">进行中 {byStatus.active} · 休眠 {byStatus.dormant} · 已结案 {byStatus.resolved}{maskedCount>0?' · 待揭示 '+maskedCount:''}</small>
      ) : (
        <p className="kwa-lead">主角视角下只展示主角已知的事件；其他事件不会出现在这里。</p>
      )}

      <div className="kwa-events-tools">
        <div className="kwa-filterbar">
          {base.length > 0 || (mode === 'mask' && maskedCount > 0) ? (
            <Segmented size="sm" label="按事件状态筛选" value={statusFilter}
              options={[{ value: 'all', label: '全部' }, ...EVENT_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))]}
              onValueChange={(v) => setStatusFilter(v === 'all' || v === 'active' || v === 'dormant' || v === 'resolved' ? v : 'all')} />
          ) : null}
          <span className="kwa-spacer" />
          {canEdit ? <Button size="sm" icon={<Icon name="plus" />} onClick={openNewEvent}>新建事件</Button> : null}
        </div>
      </div>

      {ordered.length === 0 ? (
        base.length === 0 ? (
          <EmptyState icon="hourglass"
            title={canEdit ? '还没有环境事件' : '还没有主角已知的环境事件'}
            description={canEdit ? '登记正在酝酿的约定、隐患或倒计时，用进度条跟上它的发酵。主角是否知情可以单独标记。' : '当推演中出现主角已经知晓的明线或倒计时，会显示在这里。'}
            actions={canEdit ? <Button size="sm" variant="primary" icon={<Icon name="plus" />} onClick={openNewEvent}>新建事件</Button> : undefined} />
        ) : (
          <EmptyState icon="hourglass" title="这个状态还没有事件" description="换个状态筛选看看，或者新建一条环境事件。"
            actions={<Button size="sm" variant="ghost" onClick={() => setStatusFilter('all')}>查看全部状态</Button>} />
        )
      ) : (
        <ul className="kwa-events">
          {ordered.slice(0, CSS_COUNT_LIMIT).map((e) => {
            const masked = isMaskedHidden(e);
            if (masked) {
              return (
                <li key={e.id} className="kwa-event" data-masked="">
                  <div className="kwa-event-head">
                    <h4 className="kwa-event-title kwa-muted">未公开的环境事件</h4>
                    <span className="kwa-spacer" />
                    <Button size="sm" variant="ghost" icon={<Icon name="eye" />} aria-label="揭示这条环境事件"
                      onClick={() => setRevealed((prev) => ({ ...prev, [e.id]: true }))}>揭示</Button>
                  </div>
                  <p className="kwa-none">防剧透模式下，主角尚不知情的事件会先遮蔽标题、进度与内容。</p>
                </li>
              );
            }
            if (mode==='hero') return <li key={e.id} className="kwa-event"><h4 className="kwa-event-title">{e.title}</h4><Badge tone="info">主角知情</Badge></li>;
            const busyHere = pending !== null && pending.startsWith(e.id + ':');
            const canRemask = mode === 'mask' && e.visibility === 'hidden';
            const isFull = e.status === 'active' && e.progress >= e.maxSteps;
            const linked = e.links.map((lid) => ({ id: lid, name: nameOf(lid) }));
            return (
              <li key={e.id} className="kwa-event" data-status={e.status}>
                <div className="kwa-event-head">
                  <h4 className="kwa-event-title">{e.title || '未命名事件'}</h4>
                  <Badge tone={e.visibility === 'known' ? 'info' : 'neutral'}>{e.visibility === 'known' ? '主角知情' : '主角不知情'}</Badge>
                  <StatusBadge status={e.status} />
                  {isFull ? <Badge tone="warning">已满格</Badge> : null}
                  <span className="kwa-spacer" />
                  {canRemask ? (
                    <Button size="sm" variant="ghost" icon={<Icon name="eye-off" />} aria-label={'重新遮蔽事件「' + (e.title || '未命名事件') + '」'}
                      onClick={() => setRevealed((prev) => { const n = { ...prev }; delete n[e.id]; return n; })}>遮蔽</Button>
                  ) : null}
                </div>
                <div className="kwa-event-meta">
                  <span>主导方：<b>{e.actor || '未记录'}</b></span>
                  <span>传播范围：<b>{e.scope || '未记录'}</b></span>
                </div>
                <div className="kwa-event-progress">
                  <Pips value={e.progress} max={e.maxSteps} />
                  {canEdit && e.status === 'active' ? (
                    <span className="kwa-stepper">
                      <Button size="sm" variant="ghost" aria-label={'回退「' + (e.title || '未命名事件') + '」的进度'} title="回退一格"
                        disabled={busyHere || e.progress <= 0}
                        onClick={() => runAction(e, 'step-', () => api.step(e.id, -1))}>-1</Button>
                      <Button size="sm" variant="ghost" aria-label={'推进「' + (e.title || '未命名事件') + '」的进度'} title="推进一格"
                        disabled={busyHere || e.progress >= e.maxSteps}
                        onClick={() => runAction(e, 'step+', () => api.step(e.id, 1))}>+1</Button>
                    </span>
                  ) : null}
                </div>
                {e.stage ? <div className="kwa-event-line"><span className="kwa-kv-label">当前阶段</span><span className="kwa-kv-value">{e.stage}</span></div> : null}
                {e.trigger ? <div className="kwa-event-line"><span className="kwa-kv-label">满格触发</span><span className="kwa-kv-value">{e.trigger}</span></div> : null}
                {canEdit && e.links.length > 0 ? (
                  <div className="kwa-event-links">
                    <span className="kwa-kv-label">关联人物</span>
                    <div className="kwa-chips">{linked.map((l) => <span key={l.id} className="kwa-chip">{l.name}</span>)}</div>
                  </div>
                ) : null}
                {canEdit ? (
                  <div className="kwa-event-actions">
                    <Button size="sm" variant="ghost" icon={<Icon name="pen" />} disabled={busyHere} onClick={() => openEditEvent(e)}>编辑</Button>
                    {e.status === 'active' ? (
                      <Button size="sm" variant="ghost" disabled={busyHere} onClick={() => changeStatus(e, 'dormant')}>暂停</Button>
                    ) : null}
                    {e.status === 'dormant' ? (
                      <Button size="sm" variant="ghost" disabled={busyHere} onClick={() => changeStatus(e, 'active')}>继续</Button>
                    ) : null}
                    {e.status !== 'resolved' ? (
                      <Button size="sm" variant="ghost" icon={<Icon name="check-mark" />} disabled={busyHere} onClick={() => changeStatus(e, 'resolved')}>结案</Button>
                    ) : (
                      <Button size="sm" variant="ghost" icon={<Icon name="refresh" />} disabled={busyHere} onClick={() => changeStatus(e, 'active')}>重新开启</Button>
                    )}
                    <span className="kwa-spacer" />
                    <Button size="sm" variant="ghost" disabled={busyHere} className="kwa-danger-text"
                      onClick={() => { setDeleteTarget(e); setDeleteError(''); }}>删除</Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={dialog !== null} onOpenChange={(o) => { if (!o && !saving) { setDialog(null); setFormError(''); } }}
        title={dialog && dialog.id ? '编辑环境事件' : '新建环境事件'} size="md" clean
        footer={<>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => { setDialog(null); setFormError(''); }}>取消</Button>
          <Button size="sm" variant="primary" busy={saving} disabled={saving} onClick={() => { void saveEvent(); }}>{saving ? '保存中' : '保存事件'}</Button>
        </>}>
        {dialog ? (
          <div className="kwa-form">
            {formError ? <p className="kwa-error" role="alert">{formError}</p> : null}
            <Field label="标题（必填）">
              <TextField size="sm" value={dialog.title} placeholder="如 旧校舍失窃案追查" autoComplete="off"
                onChange={(e) => { setDialog({ ...dialog, title: e.target.value }); if (formError) { setFormError(''); } }} />
            </Field>
            <Field label="主导方">
              <TextField size="sm" value={dialog.actor} placeholder="如 学生会风纪部 / 某位 NPC" autoComplete="off"
                onChange={(e) => setDialog({ ...dialog, actor: e.target.value })} />
            </Field>
            <Field label="状态">
              <Segmented size="sm" label="事件状态" value={dialog.status} options={EVENT_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
                onValueChange={(v) => setDialog({ ...dialog, status: normalizeStatus(v) })} />
            </Field>
            <div className="kwa-form-grid">
              <Field label="当前进度">
                <TextField size="sm" type="number" inputMode="numeric" min={0} max={8} value={dialog.progress}
                  onChange={(e) => setDialog({ ...dialog, progress: e.target.value })} />
              </Field>
              <Field label="满格格数（2–8）" hint="进度达到满格时标记「已满格」。">
                <TextField size="sm" type="number" inputMode="numeric" min={2} max={8} value={dialog.maxSteps}
                  onChange={(e) => setDialog({ ...dialog, maxSteps: e.target.value })} />
              </Field>
            </div>
            <Field label="当前阶段">
              <TextField size="sm" value={dialog.stage} placeholder="如 逼近：已锁定当晚名单" autoComplete="off"
                onChange={(e) => setDialog({ ...dialog, stage: e.target.value })} />
            </Field>
            <Field label="满格触发">
              <TextArea rows={2} value={dialog.trigger} placeholder="时钟满格后会自然发生什么" onChange={(e) => setDialog({ ...dialog, trigger: e.target.value })} />
            </Field>
            <div className="kwa-form-grid">
              <Field label="主角是否知情" hint="只决定主角视角能否看到这条事件。">
                <Segmented size="sm" label="主角是否知情" value={dialog.visibility}
                  options={[{ value: 'known', label: '主角知情' }, { value: 'hidden', label: '主角不知情' }]}
                  onValueChange={(v) => setDialog({ ...dialog, visibility: v === 'known' ? 'known' : 'hidden' })} />
              </Field>
              <Field label="传播范围" hint="描述事件在故事世界里的影响面。">
                <Select size="sm" aria-label="传播范围" value={dialog.scope} options={scopeOptions} onValueChange={(v) => setDialog({ ...dialog, scope: v })} />
              </Field>
            </div>
            <Field label="关联人物" hint={characters.length === 0 ? '还没有人物档案，暂无可关联的人物。' : '选择会受到这条事件影响或推动它的人物。'}>
              {characters.length > 0 ? (
                <div className="kwa-check-grid" role="group" aria-label="关联人物">
                  {sortCharacters(characters).map((c) => (
                    <label key={c.id} className="kwa-check">
                      <Checkbox checked={dialog.links.includes(c.id)} aria-label={'关联人物：' + displayName(c)}
                        onCheckedChange={(v) => toggleLink(c.id, v === true)} />
                      <span>{displayName(c)}</span>
                    </label>
                  ))}
                </div>
              ) : <span className="kwa-hint">暂无人物。</span>}
            </Field>
          </div>
        ) : null}
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => { if (!o && !deleting) { setDeleteTarget(null); setDeleteError(''); } }}
        title="删除这条环境事件？" size="sm" clean
        footer={<>
          <Button size="sm" variant="ghost" disabled={deleting} onClick={() => { setDeleteTarget(null); setDeleteError(''); }}>保留</Button>
          <Button size="sm" variant="danger" busy={deleting} disabled={deleting || !deleteTarget} onClick={() => { void confirmDelete(); }}>确认删除</Button>
        </>}>
        <div className="kwa-form">
          <p className="kwa-hint">将删除事件「{(deleteTarget && deleteTarget.title) || '未命名事件'}」。人物档案、场外故事和其他事件不会受影响，删除后无法从本页恢复。</p>
          {deleteError ? <p className="kwa-error" role="alert">{deleteError}</p> : null}
        </div>
      </Dialog>
    </div>
  );
}

/* ───────────────────────── 场外故事 ───────────────────────── */

function StoriesPage({ go,api: _api, data, characters, mode, onJump, onModeChange }: PageProps): React.JSX.Element {
  const [query, setQuery] = React.useState('');
  const [charFilter, setCharFilter] = React.useState('all');
  const [floorQuery, setFloorQuery] = React.useState('');
  const [shown, setShown] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => { setShown({}); }, [mode, data.chatId]);
  React.useEffect(() => { setQuery(''); setCharFilter('all'); setFloorQuery(''); }, [data.chatId]);

  const prepared = React.useMemo(() => prepareStories(data.stories), [data.stories]);
  const validChar = charFilter !== 'all' && characters.some((c) => c.id === charFilter) ? charFilter : 'all';
  const nameOf = (id: string): string => {
    const c = characters.find((x) => x.id === id);
    return c ? displayName(c) : id + '（未建档）';
  };
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const floorNumRaw = floorQuery.trim() === '' ? null : Number(floorQuery);
  const floorNum = floorNumRaw !== null && Number.isFinite(floorNumRaw) ? Math.round(floorNumRaw) : null;
  const filtered = prepared.filter((s) => {
    if (validChar !== 'all' && !s.ids.includes(validChar)) { return false; }
    if (floorNum !== null && s.floor !== floorNum) { return false; }
    if (tokens.length === 0) { return true; }
    const hay = [String(s.floor), '第' + s.floor + '楼', s.place, s.text, ...s.ids, ...s.ids.map(nameOf)].join('\n').toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
  const filtersActive = query.trim() !== '' || validChar !== 'all' || floorQuery.trim() !== '';
  const clearFilters = (): void => { setQuery(''); setCharFilter('all'); setFloorQuery(''); };
  const allRevealed = prepared.length > 0 && prepared.every((s) => shown['story:' + s.key] === true);
  const toggleAll = (): void => {
    if (allRevealed) { setShown({}); return; }
    const next: Record<string, boolean> = {};
    for (const s of prepared) { next['story:' + s.key] = true; }
    setShown(next);
  };
  const hideStory = (key: string): void => { setShown((prev) => { const n = { ...prev }; delete n['story:' + key]; return n; }); };
  const revealStory = (key: string): void => { setShown((prev) => ({ ...prev, ['story:' + key]: true })); };

  if (mode === 'hero') {
    return (
      <div className="kwa-page">
        <LockedNotice
          title="主角视角下不展示场外故事"
          description="场外故事属于主角看不到的幕后内容，主角视角不会渲染它们的名字、地点、数量与正文。需要阅读时，请主动切换到防剧透模式或上帝视角。"
          onModeChange={onModeChange}
        />
      </div>
    );
  }

  const charOptions: Array<{ value: string; label: string }> = [
    { value: 'all', label: '全部人物' },
    ...sortCharacters(characters).map((c) => ({ value: c.id, label: displayName(c) + (c.tier ? ' · ' + tierText(c) : '') }))
  ];

  return (
    <div className="kwa-page">
      {prepared.length === 0 ? (
        <EmptyState icon="scroll" title="还没有场外故事"
          description="推演中发生的幕后故事会按楼层收录在这里。如果一直没有出现，可以到推演设置里确认场外故事功能是否开启。" />
      ) : (
        <>
          <div className="kwa-stories-tools">
            <span className="kwa-search">
              <TextField size="sm" type="search" value={query} placeholder="搜索角色、地点或故事内容" aria-label="搜索场外故事" autoComplete="off"
                onChange={(e) => setQuery(e.target.value)} />
            </span>
            <span className="kwa-select-w">
              <Select size="sm" aria-label="按角色筛选场外故事" value={validChar} options={charOptions} onValueChange={setCharFilter} />
            </span>
            <span className="kwa-floor-input">
              <TextField size="sm" type="number" inputMode="numeric" min={0} value={floorQuery} placeholder="楼层" aria-label="按楼层筛选场外故事"
                onChange={(e) => setFloorQuery(e.target.value)} />
            </span>
            {filtersActive ? <Button size="sm" variant="ghost" onClick={clearFilters}>清除筛选</Button> : null}
          </div>
          <div className="kwa-list-summary">
            <span className="kwa-count">
              {filtersActive ? '找到 ' + filtered.length + ' 则（共 ' + prepared.length + ' 则）' : '共 ' + prepared.length + ' 则'}
              {mode === 'mask' ? ' · 已遮蔽的内容不会出现在页面里' : ''}
            </span>
            <span className="kwa-spacer" />
            <Button size="sm" variant="ghost" icon={<Icon name={allRevealed ? 'eye-off' : 'eye'} />} onClick={toggleAll}>
              {allRevealed ? '重新遮蔽全部' : '揭示全部'}
            </Button>
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon="search" title="没有符合条件的场外故事" description="换个关键词或人物，或者清除筛选后再看。"
              actions={<Button size="sm" variant="ghost" onClick={clearFilters}>清除筛选</Button>} />
          ) : (
            <ul className="kwa-stories">
              {filtered.slice(0, CSS_COUNT_LIMIT).map((s) => {
                const key = 'story:' + s.key;
                if (mode !== 'all' && shown[key] !== true) {
                  return (
                    <li key={s.key} className="kwa-story" data-masked="">
                      <div className="kwa-story-head">
                        <span className="kwa-floor">{'第 ' + s.floor + ' 楼'}</span>
                        <span className="kwa-muted">场外故事 · 已遮蔽</span>
                        <span className="kwa-spacer" />
                        <Button size="sm" variant="ghost" icon={<Icon name="eye" />} aria-label={'揭示第 ' + s.floor + ' 楼的场外故事'}
                          onClick={() => revealStory(s.key)}>揭示</Button>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={s.key} className="kwa-story" data-open="">
                    <div className="kwa-story-head">
                      <span className="kwa-floor">{'第 ' + s.floor + ' 楼'}</span>
                      <span className="kwa-story-place"><Icon name="map" size={13} />{s.place || '地点未记录'}</span>
                      <span className="kwa-spacer" />
                      {mode === 'mask' ? (
                        <Button size="sm" variant="ghost" onClick={() => hideStory(s.key)} aria-label={'重新遮蔽第 ' + s.floor + ' 楼的场外故事'}>遮蔽</Button>
                      ) : null}
                      <Button size="sm" variant="primary" icon={<Icon name="pin" />} aria-label={'跳转到第 ' + s.floor + ' 楼'}
                        onClick={() => onJump(s.floor)}>跳到本楼</Button>
                    </div>
                    <div className="kwa-chips">
                      {s.ids.length > 0
                        ? s.ids.map(id=>{
                          const c=characters.find(ch=>ch.id===id);
                          return c?<button type="button" key={id} className="kwa-chip" onClick={()=>c.tier==='玩家角色'?go('hero'):go('codex',id)}>{nameOf(id)} <Icon name="chevron-right"/></button>:<span key={id} className="kwa-chip">{nameOf(id)}</span>;
                        })
                        : <span className="kwa-muted">未记录参与人物</span>}
                    </div>
                    <p className="kwa-story-text">{s.text || '（本则没有留下文字简述）'}</p>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="kwa-footnote">阅读场外故事只改变你的了解，不会写入角色认知，也不会改动任何人的档案。需要让角色知情时，请到对应人物的「认知来源」里补充。</p>
        </>
      )}
    </div>
  );
}

/* ───────────────────────── 推演设置 ───────────────────────── */

function SettingsPage({ data, settingsView }: { data: WorldData; settingsView: React.ReactNode }): React.JSX.Element {
  const hasView = settingsView !== null && settingsView !== undefined && settingsView !== false;
  return (
    <div className="kwa-page">
      {hasView ? <div className="kwa-settings">{settingsView}</div> : (
        <EmptyState icon="settings" title="推演设置暂未接入"
          description="调用方没有传入设置页内容。世界档案、人物图鉴、环境事件与场外故事仍可照常使用。" />
      )}

    </div>
  );
}

/* ───────────────────────── 顶层组件 ───────────────────────── */

/* 总览只展示当前状态；编辑、翻页和完整历史沿用档案各页。 */
function Overview({ data, characters, mode, go }: PageProps): React.JSX.Element {

  const [revealed, setRevealed] = React.useState<Set<string>>(() => new Set());
  const player = characters.find(c => c.tier === '玩家角色');
  const cast = data.archive && mode !== 'hero';
  const people = sortCharacters(characters).filter(c=>c.tier!=='玩家角色'&&c.present);
  const active = data.events.filter(e => e.status === 'active' && (mode !== 'hero' || e.visibility === 'known'));
  const last = prepareStories(data.stories)[0];
  const stories = mode !== 'hero' && data.archive && data.world && !!last;
  const storyKey = last ? JSON.stringify(last) : '';
  const toggle = (key:string):void => setRevealed(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const visible = (key:string):boolean => mode === 'all' || revealed.has(key);
  const storyBlock = stories && <div className="kwa-latest"><Card>
    <div className="kwa-line">
      <button type="button" className="kwa-link" onClick={() => go('stories')}>场外故事 <Icon name="chevron-right" /></button>
      {last && <small>第 {last.floor} 楼</small>}
      {last && mode === 'mask' && <Button size="sm" variant="ghost" onClick={() => toggle(storyKey)}>{visible(storyKey) ? '遮住' : '揭示'}</Button>}
    </div>
    {!last ? <p>还没有记录。</p> : !visible(storyKey) ? <p>人物与经过已隐藏</p> : <>
      <div className="kwa-chips">{last.place && <strong>{last.place}</strong>}
        {last.ids.map(id => {
          const c = characters.find(x => x.id === id);
          return c && cast ? <button type="button" key={id} className="kwa-link" onClick={() => go('codex',id)}>{displayName(c)}</button> : null;
        })}
      </div>
      <p>{last.text}</p>
    </>}
  </Card></div>;
  return <div className="kwa-overview">
    <WorldSummary raw={data.scene||''} location={data.archive?player?.location||'':''}/>
    <div className="kwa-columns" data-split={String(data.world && data.archive)}>
      {(data.world || stories) && <div className="kwa-column">
        {data.world && <><div className="kwa-line"><h3>环境事件</h3><Button size="sm" variant="ghost" onClick={()=>go('events')}>管理 <Icon name="chevron-right"/></Button></div>
        {active.length === 0 && <p className="kwa-hint">{mode==='hero'?'暂无已知事件。':'暂无进行中的事件。'}</p>}
        {active.slice(0,2).map(e => {
          const key = JSON.stringify(e), masked = e.visibility === 'hidden' && mode === 'mask';
          return <div className="kwa-brief" key={e.id}><Card>
            <div className="kwa-line">
              <strong>{masked && !visible(key) ? '主角未知的事件' : e.title}</strong>
              {masked ? <Button size="sm" variant="ghost" onClick={() => toggle(key)}>{visible(key) ? '遮住' : '揭示'}</Button>
                : mode !== 'hero' && <small>{e.visibility==='known'?'已知':'未知'} · {e.scope}</small>}
            </div>
            {mode !== 'hero' && (!masked || visible(key)) && <>
              {e.stage && <p>{e.stage}</p>}
              <Pips value={e.progress} max={e.maxSteps}/>
            </>}
          </Card></div>;
        })}</>}
      </div>}
      {data.archive && <div className="kwa-column kwa-overview-people">
        <div className="kwa-line"><h3>{cast?'在场人物':'我的角色'}</h3>{cast&&<Button size="sm" variant="ghost" onClick={()=>go('codex')}>全部人物 <Icon name="chevron-right"/></Button>}</div>
        <div className="kwa-shortlist" data-k-swipe="off">
          <button className="kwa-owner" type="button" aria-label="我的角色" onClick={()=>go('hero')}>
            {player?<CoverThumb ch={player} face/>:<MediaCover variant="avatar" initial="+"/>}
            <strong>{player?displayName(player):'创建主角'}</strong>
          </button>
          {cast&&people.slice(0,CSS_COUNT_LIMIT).map(c=>
            <button key={c.id} type="button" onClick={()=>go('codex',c.id)}>
              <CoverThumb ch={c} face/><strong>{displayName(c)}</strong>
            </button>)}
        </div>
        {storyBlock}
      </div>}
    </div>
  </div>;
}

export interface WorldArchiveProps {
  onClose?: (()=>void)|undefined;
  closeRequest?: React.MutableRefObject<(()=>void)|null>|undefined;
  initialPage?: string;
  api: WorldApi;
  /** 打开时预先选中的人物编号（会进入人物图鉴并打开详情）；主角视角下忽略。 */
  initialId?: string;
  /** 推演设置页的内容，由调用方传入。 */
  settingsView: React.ReactNode;
}

export function WorldArchive({ api, initialId: requestedId, initialPage, settingsView, onClose, closeRequest }: WorldArchiveProps): React.JSX.Element {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [tick, setTick] = React.useState(0);
  const [tab, setTab] = React.useState(initialPage || 'home');
  const [dirty, setDirty] = React.useState(false);
  const dirtyRef = React.useRef(false);
  const [pendingNav, setPendingNav] = React.useState<{ tab: string; openId?: string } | null>(null);
  const [seed, setSeed] = React.useState<CodexSeed | null>(null);
  const seedSeqRef = React.useRef(0);
  const [ghost, setGhost] = React.useState<WorldCharacter | null>(null);
  const [toast, setToast] = React.useState<{ message: string; tone: ToastTone; n: number } | null>(null);
  const wide = useWide(containerRef, 720);

  /* 订阅 API：变化就重读 snapshot */
  React.useEffect(() => {
    let alive = true;
    let off: (() => void) | undefined;
    try {
      off = api.subscribe(() => { if (alive) { setTick((t) => t + 1); } });
    } catch (e) { /* 订阅失败时仍可用顶部「重试」重新读取 */ }
    return () => {
      alive = false;
      try { if (typeof off === 'function') { off(); } } catch (e) { /* ignore */ }
    };
  }, [api]);

  const data = React.useMemo(() => safeSnapshot(api), [api, tick]);
  const mode = data.settings.mode;
  const hasSettings = settingsView !== null && settingsView !== undefined && settingsView !== false;

  /* 保存后、快照尚未同步前先用本地副本顶上，快照一到就以快照为准 */
  const characters = React.useMemo(() => {
    if (ghost && !data.characters.some((c) => c.id === ghost.id)) { return [...data.characters, ghost]; }
    return data.characters;
  }, [data.characters, ghost]);

  React.useEffect(() => {
    if (ghost && data.characters.some((c) => c.id === ghost.id)) { setGhost(null); }
  }, [data.characters, ghost]);

  React.useEffect(() => { setGhost(null); }, [data.chatId]);

  const tabs = React.useMemo(() => {
    const list: Array<{ key: string; label: string }> = [];
    if (data.archive || data.world) list.push({key:'home',label:'世界总览'});
    if (data.archive) {
      list.push({ key: 'hero', label: '我的角色' });
      if(mode!=='hero') list.push({ key: 'codex', label: '人物图鉴' });
    }
    if (data.world) list.push({ key: 'events', label: '环境事件' });
    if (mode!=='hero' && data.archive && data.world && (data.settings.actors>0 || data.stories.length)) {
      list.push({ key: 'stories', label: '场外故事' });
    }
    if (hasSettings && (data.archive || data.world)) { list.push({ key: 'settings', label: '推演设置' }); }
    return list;
  }, [data.archive, data.world, data.settings.actors, data.stories.length, hasSettings, mode]);

  const activeTab = tabs.some((t) => t.key === tab) ? tab : (tabs[0]?.key ?? '');

  React.useLayoutEffect(()=>{
    const node=containerRef.current;
    if(!node)return;
    const body=node.querySelector<HTMLElement>('.kwa-body');
    if(!body)return;
    const stories=body.querySelector<HTMLElement>('.kwa-history');
    body.scrollTop=activeTab==='stories'&&stories?stories.getBoundingClientRect().top-body.getBoundingClientRect().top:0;
  },[activeTab,data.chatId]);

  /* 页签失效（例如模块被关掉）时把状态同步到第一个可用页签 */
  React.useEffect(() => {
    if (data.ready && tabs.length > 0 && !tabs.some((t) => t.key === tab)) {
      setTab(tabs[0]!.key);
    }
  }, [data.ready, tabs, tab]);

  /* initialId：首屏或它变化后，按编号选中对应人物 */
  const [returning] = React.useState(()=>resumeArt(api.art,data.chatId));
  const initialId = requestedId || (!initialPage&&returning?.chatId===data.chatId ? returning.id : undefined);
  const initRef = React.useRef<{ key: string; done: boolean }>({ key: '', done: false });
  const initKey = (initialId ?? '') + '|' + (data.ready ? '1' : '0') + '|' + data.chatId;
  if (initRef.current.key !== initKey) { initRef.current = { key: initKey, done: false }; }
  React.useEffect(() => {
    if (!data.ready || initRef.current.done) { return; }
    initRef.current.done = true;
    if (!initialId) { return; }
    if (!data.archive) return;
    if (data.characters.some(c=>c.id===initialId && c.tier==='玩家角色')) { setTab('hero'); return; }
    if (mode === 'hero') return;
    if (!data.characters.some((c) => c.id === initialId)) { return; }
    seedSeqRef.current += 1;
    setSeed({ id: initialId, seq: seedSeqRef.current });
    setTab('codex');
  }, [data.ready, data.archive, data.characters, data.chatId, mode, initialId]);

  const notify = React.useCallback((message: string, tone: ToastTone = 'info'): void => {
    setToast((t) => ({ message, tone, n: (t?.n ?? 0) + 1 }));
  }, []);

  React.useEffect(() => {
    if (!toast) { return undefined; }
    const win = containerRef.current?.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    if (!win) { return undefined; }
    const timer = win.setTimeout(() => { setToast((cur) => (cur && cur.n === toast.n ? null : cur)); }, 4800);
    return () => { win.clearTimeout(timer); };
  }, [toast]);

  const handleDirtyChange = React.useCallback((next: boolean): void => {
    dirtyRef.current = next;
    setDirty(next);
  }, []);

  const applyNav = React.useCallback((nextTab: string, openId?: string): void => {
    if (nextTab==='close') {onClose?.();return;}
    if (openId) {
      seedSeqRef.current += 1;
      setSeed({ id: openId, seq: seedSeqRef.current });
    }
    dirtyRef.current = false;
    setDirty(false);
    setTab(nextTab);
  }, [onClose]);

  const requestGo = React.useCallback((nextTab: string, openId?: string): void => {
    if (dirtyRef.current) {
      setPendingNav(openId ? { tab: nextTab, openId } : { tab: nextTab });
      return;
    }
    applyNav(nextTab, openId);
  }, [applyNav]);

  const go = React.useCallback((nextTab: string, openId?: string): void => {
    requestGo(nextTab, openId);
  }, [requestGo]);

  React.useLayoutEffect(()=>{
    if(!closeRequest)return;
    closeRequest.current=()=>requestGo('close');
    return ()=>{closeRequest.current=null;};
  },[closeRequest,requestGo]);
  const onModeChange = React.useCallback((next: Mode): void => {
    if (next === mode) { return; }
    try {
      api.configure({ mode: next });
      setTick((t) => t + 1);
    } catch (err) {
      notify('切换视角失败：' + msgOf(err), 'danger');
    }
  }, [api, mode, notify]);

  const onJump = React.useCallback((floor: number): void => {
    try {
      api.jump(floor);
    } catch (err) {
      notify('跳转到第 ' + floor + ' 楼失败：' + msgOf(err), 'danger');
    }
  }, [api, notify]);

  const onSavedCharacter = React.useCallback((ch: WorldCharacter): void => {
    setGhost(ch);
  }, []);

  const onSeedConsumed = React.useCallback((seq: number): void => {
    setSeed((cur) => (cur && cur.seq === seq ? null : cur));
  }, []);

  const retry = (): void => { setTick((t) => t + 1); };

  const backRef=React.useRef<(()=>void)|null>(null);
  const mainTab=activeTab==='stories'?'events':activeTab;
  const primary=tabs.filter(t=>t.key!=='stories'&&t.key!=='settings');
  const navigate=(id:string)=>{
    if(id==='codex'&&mainTab===id&&backRef.current){backRef.current();return;}
    if(id==='events'&&activeTab===id){containerRef.current?.querySelector('.kwa-body')?.scrollTo(0,0);return;}
    if(id!==activeTab)go(id);
  };
  useSwipeRegion(containerRef,data.ready?dir=>{
    if(mainTab==='settings'){if(dir===-1)go('home');return;}
    const next=primary[primary.findIndex(t=>t.key===mainTab)+dir];
    if(next)navigate(next.key);
  }:null);

  const common: PageProps = {
    api, data, characters, mode, wide, onSavedCharacter, notify, onJump, onModeChange, go, onDirtyChange: handleDirtyChange
  };

  const tabItems = tabs.map((t) => {
    let content: React.ReactNode = null;
    switch (t.key) {
      case 'home':
        content = <Overview key={data.chatId+':'+mode} {...common}/>;
        break;
      case 'hero':
        content = <HeroPage {...common} />;
        break;
      case 'codex':
        content = <CodexPage {...common} backRef={backRef} seed={seed} onSeedConsumed={onSeedConsumed} />;
        break;
      case 'events':
        content = <EventsPage {...common} />;
        break;
      case 'stories':
        content = <StoriesPage {...common} />;
        break;
      case 'settings':
        content = <SettingsPage data={data} settingsView={settingsView} />;
        break;
      default:
        content = null;
    }
    return { value: t.key, label: t.label, content };
  });

  let inner: React.ReactNode;
  const migrateApi = typeof window !== 'undefined' ? (window as unknown as { KamiMigrate?: { detect?: () => { needed?: boolean }; open?: () => boolean } }).KamiMigrate : undefined;
  const needsMigrate = !!(migrateApi?.detect?.()?.needed);
  if (!data.ready) {
    inner = data.error ? (
      <div className="kwa-state" role="alert">
        <span className="kwa-empty-ico" aria-hidden="true"><Icon name="alert" size={20} /></span>
        <p className="kwa-state-title">世界档案暂时读取失败</p>
        <p className="kwa-state-desc">{data.error}</p>
        <div className="kwa-actions">
          {needsMigrate ? <Button size="sm" variant="primary" onClick={() => migrateApi?.open?.()}>迁移旧版存档</Button> : null}
          <Button size="sm" icon={<Icon name="refresh" />} onClick={retry}>重试读取</Button>
        </div>
      </div>
    ) : (
      <div className="kwa-state" aria-busy="true">
        <Spinner label="正在读取世界档案" />
        <p className="kwa-state-desc">正在读取世界档案…</p>
        <Button size="sm" variant="ghost" onClick={retry}>重新检查</Button>
      </div>
    );
  } else if (tabs.length === 0) {
    inner = (
      <EmptyState icon="archive" title="角色存档与世界推演都还没有开启"
        description="请先在预设设置中打开角色存档或世界推演。关闭模块不会删除已有的存档，重新开启后即可继续查看。" />
    );
  } else {
    inner = (
      <>
        <div className="kwa-nav">
          {wide&&<strong><Icon name="globe" size={23}/>世界</strong>}
          <NavList label="世界分区" layout={wide?'sidebar':'bottom'} current={mainTab} onSelect={navigate}
            items={primary.map(t=>{
              const [icon,label]=({home:['compass','总览'],hero:['star','我的'],codex:['users','图鉴'],events:['waves','推演']} as const)[t.key as 'home'|'hero'|'codex'|'events'];
              const full=t.key==='events'?'世界推演':t.label;
              return {id:t.key,icon,label:wide&&t.key!=='home'?full:label,accessibleLabel:full};
            })}/>
          {wide&&hasSettings&&<Button variant="ghost" icon={<Icon name="settings" size={18}/>} className="kwa-side-settings" aria-pressed={activeTab==='settings'} onClick={()=>go('settings')}>设置</Button>}
        </div>
        <div className="kwa-main">
        <div className="kwa-toolbar">
          <h2>{['events','stories'].includes(activeTab)?'世界推演':tabs.find(t=>t.key===activeTab)?.label}</h2>
          <span className="kwa-spacer"/>
          <span title={MODE_HINTS[mode]} className="kwa-page-select">
            <Select size="sm" aria-label="查看视角" value={mode} disabled={dirty}
              options={MODES.map(m=>({value:m.value,label:m.label}))}
              onValueChange={v=>onModeChange(normalizeMode(v))}/>
          </span>
          {!wide&&hasSettings&&activeTab!=='settings'&&<IconButton label="推演设置" variant="ghost" onClick={()=>go('settings')}><Icon name="settings" size={18}/></IconButton>}
          {onClose&&<IconButton label="关闭世界" variant="ghost" onClick={()=>requestGo('close')}><Icon name="x" size={19}/></IconButton>}
        </div>
        {['events','stories'].includes(activeTab)&&tabs.some(t=>t.key==='stories')&&<div className="kwa-bio-nav kwa-sim-nav">
          <Segmented size="sm" label="推演内容" options={[{value:'events',label:'环境事件'},{value:'stories',label:'场外故事'}]} value={activeTab} onValueChange={navigate}/>
        </div>}
        {data.error ? (
          <div className="kwa-banner" role="alert">
            <Icon name="alert" size={15} />
            <span className="kwa-banner-text">{data.error}</span>
            <Button size="sm" variant="ghost" onClick={retry}>重试</Button>
          </div>
        ) : null}
        <div className="kwa-body" key={data.chatId+(['events','stories'].includes(activeTab)?'simulation':activeTab)}>
          {['events','stories'].includes(activeTab)?<>
            {tabItems.find(t=>t.value==='events')?.content}
            {tabs.some(t=>t.key==='stories')&&<section className="kwa-history"><h3>场外故事</h3>{tabItems.find(t=>t.value==='stories')?.content}</section>}
          </>:tabItems.find(t=>t.value===activeTab)?.content}
        </div>
        </div>
      </>
    );
  }

  return (
    <div className="kwa" data-kwa-mode={mode} data-kwa-tab={activeTab} data-kwa-wide={wide ? 'true' : 'false'} data-kwa-dirty={dirty ? 'true' : 'false'}>
      <div className="kwa-toast-dock">
        {toast ? <Toast key={toast.n} message={toast.message} tone={toast.tone} onClose={() => setToast(null)} /> : null}
      </div>
      <div className="kwa-container" ref={containerRef}>
        {onClose&&(!data.ready||!tabs.length)&&<Button size="sm" variant="ghost" onClick={onClose}>关闭世界</Button>}
        <ArtContext.Provider value={{api:api.art || null,chatId:data.chatId,openImage:api.openImage,close:onClose?()=>requestGo('close'):undefined}}>{inner}</ArtContext.Provider>
      </div>
      <Dialog open={pendingNav !== null} onOpenChange={(o) => { if (!o) { setPendingNav(null); } }} title="放弃未保存的修改？" size="sm" clean
        footer={<>
          <Button size="sm" variant="ghost" onClick={() => setPendingNav(null)}>继续编辑</Button>
          <Button size="sm" variant="danger" onClick={() => {
            const nav = pendingNav;
            setPendingNav(null);
            if (nav) { applyNav(nav.tab, nav.openId); }
          }}>放弃并切换</Button>
        </>}>
        <p className="kwa-hint">当前页面有还没有保存的修改，切换页面后这些修改会丢失。</p>
      </Dialog>
    </div>
  );
}
