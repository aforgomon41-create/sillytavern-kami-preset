/**
 * v0.95 叙事角色域单一真相源（纯函数、零外部依赖、行首 export，供构建期内联与 Node 单测共用）。
 * 严禁使用模块导入语句或 @@KAMI_*@@ 构建标记字面量。
 */

export const NARRATIVE_TIERS = ['玩家角色', '核心', '主要配角', '次要配角', '边缘', '龙套'];

export const NARRATIVE_AVAILABILITY = ['active', 'busy', 'incapacitated', 'away', 'exited', 'deceased'];

export const AVAILABILITY_LABELS = {
  active: '活跃',
  busy: '忙碌',
  incapacitated: '失能',
  away: '远离',
  exited: '退场',
  deceased: '已故'
};

export const ATTACHMENT_STYLES = ['安全型', '焦虑型', '回避型', '恐惧矛盾型'];

export const HEXACO_KEYS = ['H', 'E', 'X', 'A', 'C', 'O'];

export const HEXACO_META = {
  H: { key: 'H', name: '诚实-谦逊', short: '诚实', low: '精明算计/追逐特权', high: '坦诚公正/谦逊克制' },
  E: { key: 'E', name: '情绪性', short: '情绪', low: '冷静迟钝/抗压果决', high: '敏感共情/易生焦虑' },
  X: { key: 'X', name: '外向性', short: '外向', low: '内敛独处/低社交欲', high: '热情健谈/自信张扬' },
  A: { key: 'A', name: '宜人性', short: '宜人', low: '记仇强硬/直率挑剔', high: '宽容温和/善于妥协' },
  C: { key: 'C', name: '尽责性', short: '尽责', low: '随性散漫/即兴冲动', high: '自律周密/精益求精' },
  O: { key: 'O', name: '开放性', short: '开放', low: '务实保守/遵循常规', high: '好奇审辨/富于想象' }
};

export const PERSONALITY_TEXT_KEYS = ['surface', 'values', 'defense', 'speech'];

export const INTIMACY_KEYS = ['attitude', 'anatomy', 'style', 'kinks', 'boundaries', 'progression'];

export const KNOWLEDGE_TYPES = ['确认', '听闻', '推测', '误信'];

export const NARRATIVE_SCALAR_KEYS = [
  'name', 'tier', 'role', 'faction', 'gender', 'age', 'appearance', 'background', 'publicPersona',
  'location', 'attire', 'condition', 'mood', 'action', 'motivation', 'plan'
];

export const HERO_HARD_LOCKED_KEYS = ['tier', 'name', 'present'];

export const WORLD_INTIMACY_MODES = ['auto', 'always', 'off'];

export function nsTrim(v) {
  return String(v == null ? '' : v).trim();
}

export function nsStr(v) {
  return typeof v === 'string' ? v : (v == null ? '' : String(v));
}

export function nsStrArr(v) {
  if (!Array.isArray(v)) {
    if (typeof v === 'string' && v.trim()) {
      return v.split(/[,，、;\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    return [];
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < v.length; i++) {
    const s = nsTrim(v[i]);
    if (s && !seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}

export function clampHexaco(v) {
  if (v === null || v === undefined || v === '') { return null; }
  const n = Number(v);
  if (!Number.isFinite(n)) { return null; }
  return Math.max(1, Math.min(5, Math.round(n)));
}

export function normTier(v, fallback) {
  const s = nsTrim(v);
  if (NARRATIVE_TIERS.includes(s)) { return s; }
  return fallback !== undefined ? fallback : '次要配角';
}

export function normAvailability(v, fallback) {
  const s = nsTrim(v);
  if (NARRATIVE_AVAILABILITY.includes(s)) { return s; }
  return fallback !== undefined ? fallback : 'active';
}

export function normAttachment(v) {
  const s = nsTrim(v);
  return ATTACHMENT_STYLES.includes(s) ? s : '';
}

export function normKnowledgeType(v) {
  const s = nsTrim(v);
  return KNOWLEDGE_TYPES.includes(s) ? s : '确认';
}

export function emptyPersonality() {
  return {
    H: null, E: null, X: null, A: null, C: null, O: null,
    attachment: '',
    surface: '',
    values: '',
    defense: '',
    speech: ''
  };
}

export function emptyIntimacy() {
  return {
    attitude: '',
    anatomy: '',
    style: '',
    kinks: '',
    boundaries: '',
    progression: ''
  };
}

export function emptySys() {
  return { createdFloor: 0, lastSeenFloor: 0, updatedFloor: 0 };
}

export function normPersonality(raw) {
  const out = emptyPersonality();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return out; }
  for (let i = 0; i < HEXACO_KEYS.length; i++) {
    const k = HEXACO_KEYS[i];
    if (raw[k] !== undefined) { out[k] = clampHexaco(raw[k]); }
  }
  out.attachment = normAttachment(raw.attachment);
  for (let j = 0; j < PERSONALITY_TEXT_KEYS.length; j++) {
    const tk = PERSONALITY_TEXT_KEYS[j];
    out[tk] = nsStr(raw[tk]);
  }
  return out;
}

export function normIntimacy(raw) {
  const out = emptyIntimacy();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return out; }
  for (let i = 0; i < INTIMACY_KEYS.length; i++) {
    const k = INTIMACY_KEYS[i];
    out[k] = nsStr(raw[k]);
  }
  return out;
}

export function normRelationEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return null; }
  const role = nsStr(raw.role);
  const attitude = nsStr(raw.attitude);
  const bond = nsStr(raw.bond);
  const intimacy = nsStr(raw.intimacy);
  if (!role.trim() && !attitude.trim() && !bond.trim() && !intimacy.trim()) { return null; }
  return { role: role, attitude: attitude, bond: bond, intimacy: intimacy };
}

export function normKnowledgeEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return null; }
  const content = nsStr(raw.content);
  const source = nsStr(raw.source);
  const type = normKnowledgeType(raw.type);
  if (!content.trim() && !source.trim()) { return null; }
  return { content: content, source: source, type: type };
}

export function normSecretEntry(raw) {
  if (typeof raw === 'string') {
    const c = raw.trim();
    return c ? { content: c, exposed: false, knownBy: [] } : null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return null; }
  const content = nsStr(raw.content);
  if (!content.trim()) { return null; }
  return { content: content, exposed: !!raw.exposed, knownBy: nsStrArr(raw.knownBy) };
}

export function normMemoryEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return null; }
  const summary = nsStr(raw.summary);
  if (!summary.trim()) { return null; }
  const floorNum = Number(raw.floor);
  return {
    summary: summary,
    impact: nsStr(raw.impact),
    floor: Number.isFinite(floorNum) && floorNum >= 0 ? Math.floor(floorNum) : 0
  };
}

export function normKeyedDict(raw, entryNorm) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return out; }
  const keys = Object.keys(raw);
  for (let i = 0; i < keys.length; i++) {
    const k = nsTrim(keys[i]);
    if (!k) { continue; }
    const val = entryNorm(raw[keys[i]]);
    if (val) { out[k] = val; }
  }
  return out;
}

export function normSys(raw) {
  const out = emptySys();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return out; }
  const cf = Number(raw.createdFloor);
  const lf = Number(raw.lastSeenFloor);
  const uf = Number(raw.updatedFloor);
  out.createdFloor = Number.isFinite(cf) && cf >= 0 ? Math.floor(cf) : 0;
  out.lastSeenFloor = Number.isFinite(lf) && lf >= 0 ? Math.floor(lf) : 0;
  out.updatedFloor = Number.isFinite(uf) && uf >= 0 ? Math.floor(uf) : 0;
  return out;
}

export function defaultNarrativeChar(overrides) {
  const base = {
    name: '',
    aliases: [],
    tier: '次要配角',
    role: '',
    faction: '',
    gender: '',
    age: '',
    appearance: '',
    background: '',
    publicPersona: '',
    present: false,
    availability: 'active',
    location: '',
    attire: '',
    condition: '',
    mood: '',
    action: '',
    motivation: '',
    plan: '',
    personality: emptyPersonality(),
    intimacy: emptyIntimacy(),
    relations: {},
    knowledge: {},
    secrets: {},
    memories: {},
    _sys: emptySys()
  };
  if (overrides && typeof overrides === 'object') {
    return normalizeNarrativeChar(Object.assign({}, base, overrides));
  }
  return base;
}

export function normalizeNarrativeChar(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    name: nsStr(src.name),
    aliases: nsStrArr(src.aliases),
    tier: normTier(src.tier, '次要配角'),
    role: nsStr(src.role),
    faction: nsStr(src.faction),
    gender: nsStr(src.gender),
    age: nsStr(src.age),
    appearance: nsStr(src.appearance),
    background: nsStr(src.background),
    publicPersona: nsStr(src.publicPersona),
    present: !!src.present,
    availability: normAvailability(src.availability, 'active'),
    location: nsStr(src.location),
    attire: nsStr(src.attire),
    condition: nsStr(src.condition),
    mood: nsStr(src.mood),
    action: nsStr(src.action),
    motivation: nsStr(src.motivation),
    plan: nsStr(src.plan),
    personality: normPersonality(src.personality),
    intimacy: normIntimacy(src.intimacy),
    relations: normKeyedDict(src.relations, normRelationEntry),
    knowledge: normKeyedDict(src.knowledge, normKnowledgeEntry),
    secrets: normKeyedDict(src.secrets, normSecretEntry),
    memories: normKeyedDict(src.memories, normMemoryEntry),
    _sys: normSys(src._sys)
  };
}

export function hasIntimacyContent(intimacy) {
  if (!intimacy || typeof intimacy !== 'object') { return false; }
  for (let i = 0; i < INTIMACY_KEYS.length; i++) {
    if (nsTrim(intimacy[INTIMACY_KEYS[i]])) { return true; }
  }
  return false;
}

export function hasPersonalityContent(p) {
  if (!p || typeof p !== 'object') { return false; }
  for (let i = 0; i < HEXACO_KEYS.length; i++) {
    if (clampHexaco(p[HEXACO_KEYS[i]]) !== null) { return true; }
  }
  if (normAttachment(p.attachment)) { return true; }
  for (let j = 0; j < PERSONALITY_TEXT_KEYS.length; j++) {
    if (nsTrim(p[PERSONALITY_TEXT_KEYS[j]])) { return true; }
  }
  return false;
}
