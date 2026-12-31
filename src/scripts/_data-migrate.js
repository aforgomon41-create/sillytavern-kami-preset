/**
 * 卡密预设 · 可维护的数据迁移引擎（纯逻辑 + 受控执行器，零外部依赖、行首 export）。
 * 设计原则：
 *   - 声明式步骤表 MIGRATIONS：以后每次结构升级只需往数组末尾追加一步 { fromVersions, toVersion, label, description, transform }。
 *   - 业务代码不背历史包袱，所有老结构转换集中收口在本文件。
 *   - 迁移前先在内存中跑完整个步骤链；再快照 chatMetadata 与所有楼层的 kami 键，失败时完整回滚。
 *   - 迁移 SOLVE 时必须先 dispose 旧租约（防止 sessions.adoptRefused 缓存旧拒绝），清空全部 4 处存储，保存后开新租约写入。
 */

export const CURRENT_SOLVE_SCHEMA_VERSION = 3;
export const TARGET_DEF_ID = 'kami-state-v2';

function dmClone(v) {
  if (v === null || typeof v !== 'object') { return v; }
  try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
}

function dmStr(v) {
  return typeof v === 'string' ? v : (v == null ? '' : String(v));
}

function dmTrim(v) {
  return dmStr(v).trim();
}

function dmTagArr(v) {
  if (Array.isArray(v)) {
    const out = [];
    const seen = new Set();
    for (let i = 0; i < v.length; i++) {
      const s = dmTrim(v[i]);
      if (s && !seen.has(s)) { seen.add(s); out.push(s); }
    }
    return out;
  }
  if (typeof v === 'string' && v.trim()) {
    return dmTagArr(v.split(/[,，、\n]+/));
  }
  return [];
}

function dmParseAgeGender(raw) {
  const s = dmTrim(raw);
  if (!s) { return { age: '', gender: '' }; }
  const parts = s.split(/[\s/·・，,|｜]+/).map(function (p) { return p.trim(); }).filter(Boolean);
  let gender = '';
  const ageParts = [];
  const genderRe = /^(?:男|女|男性|女性|无性|双性|非二元|中性|双性恋|男孩子|女孩子|male|female|nb|other|unknown)$/i;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!gender && genderRe.test(p)) {
      gender = p;
    } else {
      ageParts.push(p);
    }
  }
  return { age: ageParts.join(' '), gender: gender };
}

function dmInferAvailability(statusText) {
  const s = dmTrim(statusText);
  if (!s) { return 'active'; }
  if (/死亡|已故|身亡|阵亡|去世|逝世/.test(s)) { return 'deceased'; }
  if (/永久退场|退场|离队|离开此界|销声匿迹/.test(s)) { return 'exited'; }
  if (/昏迷|重伤|失能|囚禁|晕倒|无法行动|被捕|瘫痪/.test(s)) { return 'incapacitated'; }
  if (/失联|远行|暂离|离开|外出|旅途中|失踪/.test(s)) { return 'away'; }
  if (/忙碌|闭关|执行任务|工作中|备战/.test(s)) { return 'busy'; }
  return 'active';
}

function dmNormTier(raw) {
  const s = dmTrim(raw);
  if (s === '配角' || !s) { return '次要配角'; }
  const allowed = ['玩家角色', '核心', '主要配角', '次要配角', '边缘', '龙套'];
  return allowed.includes(s) ? s : '次要配角';
}

function dmNormKnowledgeType(raw) {
  const s = dmTrim(raw);
  const allowed = ['确认', '听闻', '推测', '误信'];
  return allowed.includes(s) ? s : '确认';
}

function dmNormProse(raw) {
  if (!Array.isArray(raw)) { return []; }
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const seg = raw[i];
    if (!seg || typeof seg !== 'object') { continue; }
    const text = dmTrim(seg.text);
    if (!text) { continue; }
    const w = Number(seg.weight);
    out.push({
      id: dmTrim(seg.id) || ('p_' + (i + 1)),
      label: dmStr(seg.label),
      text: text,
      weight: Number.isFinite(w) && w > 0 ? w : 1,
      zone: dmTrim(seg.zone) || 'body',
      enabled: seg.enabled !== false
    });
  }
  return out;
}

function dmCountTraits(traits) {
  if (!traits || typeof traits !== 'object') { return 0; }
  let total = 0;
  const keys = Object.keys(traits);
  for (let i = 0; i < keys.length; i++) {
    if (Array.isArray(traits[keys[i]])) { total += traits[keys[i]].length; }
  }
  return total;
}

function dmMigrateCharV1V2ToV3(old, meta) {
  const curFloor = Math.max(0, Math.floor(Number(meta && meta.currentFloor) || 0));
  const statusRaw = dmTrim(old.status);
  const availability = dmInferAvailability(statusRaw);
  const present = typeof old.present === 'boolean'
    ? old.present
    : !/离场|暂离|失联|不在|退场|已故|死亡/.test(statusRaw);
  const ag = dmParseAgeGender(old.ageGender);
  const bareStatus = /^(?:在场|在场中|离场|活跃|正常)$/.test(statusRaw);
  const condition = bareStatus ? '' : statusRaw;

  const relations = {};
  if (old.relations && typeof old.relations === 'object' && !Array.isArray(old.relations)) {
    const rKeys = Object.keys(old.relations);
    for (let i = 0; i < rKeys.length; i++) {
      const tid = dmTrim(rKeys[i]);
      const entry = old.relations[rKeys[i]];
      if (!tid || !entry || typeof entry !== 'object') { continue; }
      const role = dmStr(entry.role != null ? entry.role : entry.relation);
      const attitude = dmStr(entry.attitude);
      const bond = dmStr(entry.bond);
      const intimacy = dmStr(entry.intimacy);
      if (role.trim() || attitude.trim() || bond.trim() || intimacy.trim()) {
        relations[tid] = { role: role, attitude: attitude, bond: bond, intimacy: intimacy };
      }
    }
  }

  let background = dmStr(old.background);
  const legacyRelText = dmTrim(old.relationships);
  if (legacyRelText && Object.keys(relations).length === 0) {
    background = (background ? background + '\n' : '') + '【旧版人际关系】' + legacyRelText;
  }

  const knowledge = {};
  if (Array.isArray(old.knowledge)) {
    let ki = 0;
    for (let j = 0; j < old.knowledge.length; j++) {
      const item = old.knowledge[j];
      if (!item || typeof item !== 'object') { continue; }
      const content = dmStr(item.content);
      const source = dmStr(item.source);
      if (!content.trim() && !source.trim()) { continue; }
      ki += 1;
      knowledge['k' + ki] = { content: content, source: source, type: dmNormKnowledgeType(item.type) };
    }
  } else if (old.knowledge && typeof old.knowledge === 'object') {
    const kKeys = Object.keys(old.knowledge);
    for (let j = 0; j < kKeys.length; j++) {
      const k = dmTrim(kKeys[j]);
      const item = old.knowledge[kKeys[j]];
      if (!k || !item || typeof item !== 'object') { continue; }
      if (!dmTrim(item.content) && !dmTrim(item.source)) { continue; }
      knowledge[k] = { content: dmStr(item.content), source: dmStr(item.source), type: dmNormKnowledgeType(item.type) };
    }
  }

  const secrets = {};
  if (Array.isArray(old.secrets)) {
    let si = 0;
    for (let m = 0; m < old.secrets.length; m++) {
      const rawSec = old.secrets[m];
      if (typeof rawSec === 'string' && rawSec.trim()) {
        si += 1;
        secrets['s' + si] = { content: rawSec.trim(), exposed: false, knownBy: [] };
      } else if (rawSec && typeof rawSec === 'object' && dmTrim(rawSec.content)) {
        si += 1;
        secrets['s' + si] = { content: dmStr(rawSec.content), exposed: !!rawSec.exposed, knownBy: dmTagArr(rawSec.knownBy) };
      }
    }
  } else if (old.secrets && typeof old.secrets === 'object') {
    const sKeys = Object.keys(old.secrets);
    for (let m = 0; m < sKeys.length; m++) {
      const sk = dmTrim(sKeys[m]);
      const item = old.secrets[sKeys[m]];
      if (!sk) { continue; }
      if (typeof item === 'string' && item.trim()) {
        secrets[sk] = { content: item.trim(), exposed: false, knownBy: [] };
      } else if (item && typeof item === 'object' && dmTrim(item.content)) {
        secrets[sk] = { content: dmStr(item.content), exposed: !!item.exposed, knownBy: dmTagArr(item.knownBy) };
      }
    }
  }

  const personalityRaw = old.personality;
  const personality = (personalityRaw && typeof personalityRaw === 'object' && !Array.isArray(personalityRaw))
    ? {
      H: personalityRaw.H != null && Number.isFinite(Number(personalityRaw.H)) ? Math.max(1, Math.min(5, Math.round(Number(personalityRaw.H)))) : null,
      E: personalityRaw.E != null && Number.isFinite(Number(personalityRaw.E)) ? Math.max(1, Math.min(5, Math.round(Number(personalityRaw.E)))) : null,
      X: personalityRaw.X != null && Number.isFinite(Number(personalityRaw.X)) ? Math.max(1, Math.min(5, Math.round(Number(personalityRaw.X)))) : null,
      A: personalityRaw.A != null && Number.isFinite(Number(personalityRaw.A)) ? Math.max(1, Math.min(5, Math.round(Number(personalityRaw.A)))) : null,
      C: personalityRaw.C != null && Number.isFinite(Number(personalityRaw.C)) ? Math.max(1, Math.min(5, Math.round(Number(personalityRaw.C)))) : null,
      O: personalityRaw.O != null && Number.isFinite(Number(personalityRaw.O)) ? Math.max(1, Math.min(5, Math.round(Number(personalityRaw.O)))) : null,
      attachment: ['安全型', '焦虑型', '回避型', '恐惧矛盾型'].includes(dmTrim(personalityRaw.attachment)) ? dmTrim(personalityRaw.attachment) : '',
      surface: dmStr(personalityRaw.surface),
      values: dmStr(personalityRaw.values),
      defense: dmStr(personalityRaw.defense),
      speech: dmStr(personalityRaw.speech || old.speech)
    }
    : {
      H: null, E: null, X: null, A: null, C: null, O: null,
      attachment: '',
      surface: typeof personalityRaw === 'string' ? personalityRaw : '',
      values: '',
      defense: '',
      speech: dmStr(old.speech)
    };

  const intimacyRaw = old.intimacy;
  const intimacy = (intimacyRaw && typeof intimacyRaw === 'object' && !Array.isArray(intimacyRaw))
    ? {
      attitude: dmStr(intimacyRaw.attitude),
      anatomy: dmStr(intimacyRaw.anatomy || old.nsfwModel),
      style: dmStr(intimacyRaw.style),
      kinks: dmStr(intimacyRaw.kinks || old.nsfwTraits),
      boundaries: dmStr(intimacyRaw.boundaries),
      progression: dmStr(intimacyRaw.progression)
    }
    : {
      attitude: '',
      anatomy: dmStr(old.nsfwModel),
      style: '',
      kinks: dmStr(old.nsfwTraits),
      boundaries: '',
      progression: ''
    };

  const memories = (old.memories && typeof old.memories === 'object' && !Array.isArray(old.memories))
    ? dmClone(old.memories)
    : {};

  return {
    name: dmStr(old.name),
    aliases: dmTagArr(old.aliases),
    tier: dmNormTier(old.tier),
    role: dmStr(old.role),
    faction: dmStr(old.faction),
    gender: dmStr(old.gender || ag.gender),
    age: dmStr(old.age || ag.age),
    appearance: dmStr(old.appearance != null ? old.appearance : old.appearanceText),
    background: background,
    publicPersona: dmStr(old.publicPersona),
    present: present,
    availability: availability,
    location: dmStr(old.location),
    attire: dmStr(old.attire),
    condition: dmStr(old.condition != null ? old.condition : condition),
    mood: dmStr(old.mood),
    action: dmStr(old.action),
    motivation: dmStr(old.motivation),
    plan: dmStr(old.plan),
    personality: personality,
    intimacy: intimacy,
    relations: relations,
    knowledge: knowledge,
    secrets: secrets,
    memories: memories,
    _sys: {
      createdFloor: 0,
      lastSeenFloor: present ? curFloor : 0,
      updatedFloor: curFloor
    }
  };
}

function dmMigrateVisualCharV1V2ToV3(old, id) {
  const traits = (old.traits && typeof old.traits === 'object' && !Array.isArray(old.traits))
    ? dmClone(old.traits)
    : {};
  const baseTags = dmTagArr(old.base);
  if (dmCountTraits(traits) === 0 && baseTags.length > 0) {
    traits.extra = dmTagArr([].concat(traits.extra || [], baseTags));
  }
  const ov = old.outfitOverride && typeof old.outfitOverride === 'object' ? old.outfitOverride : {};
  let addTags = dmTagArr(ov.add);
  const removeTags = dmTagArr(ov.remove);
  const activeOutfitId = dmTrim(old.activeOutfitId);
  const wardrobeTags = dmTagArr(old.wardrobe);
  if (!activeOutfitId && wardrobeTags.length > 0) {
    addTags = dmTagArr([].concat(addTags, wardrobeTags));
  }
  return {
    kind: old.kind === 'fandom' ? 'fandom' : 'oc',
    name: dmStr(old.name || id),
    folder: dmTrim(old.folder),
    aliases: dmTagArr(old.aliases),
    nameTag: dmTrim(old.nameTag),
    copyright: dmTrim(old.copyright),
    useDefaultOutfit: !!old.useDefaultOutfit,
    traits: traits,
    prose: dmNormProse(old.prose),
    activeOutfitId: activeOutfitId,
    outfitOverride: { add: addTags, remove: removeTags },
    defaultUc: dmTagArr(old.defaultUc)
  };
}

function dmMigrateOutfitV1V2ToV3(old, id) {
  const parts = (old.parts && typeof old.parts === 'object' && !Array.isArray(old.parts))
    ? dmClone(old.parts)
    : {};
  return {
    id: dmTrim(old.id || id),
    name: dmStr(old.name || id),
    folder: dmTrim(old.folder),
    parts: parts,
    prose: dmNormProse(old.prose),
    uc: dmTagArr(old.uc)
  };
}

function dmMigrateImagetagItemV1V2ToV3(item) {
  const chars = Array.isArray(item.characters) ? item.characters.map(function (c) {
    if (!c || typeof c !== 'object') { return null; }
    const ov = c.outfitOverride && typeof c.outfitOverride === 'object' ? c.outfitOverride : {};
    const modeNew = c.clothingMode === 'new' || (!dmTrim(c.outfit) && dmTrim(c.clothing));
    const out = {
      ref: dmStr(c.ref),
      name: dmStr(c.name),
      framing: ['head', 'upper', 'cowboy', 'full'].includes(dmTrim(c.framing)) ? dmTrim(c.framing) : '',
      center: (c.center && typeof c.center === 'object' && Number.isFinite(Number(c.center.x)) && Number.isFinite(Number(c.center.y)))
        ? { x: Number(c.center.x), y: Number(c.center.y) }
        : { x: 0.5, y: 0.5 },
      outfit: modeNew ? '' : dmTrim(c.outfit),
      add: modeNew ? dmTagArr(c.clothing || c.add || ov.add) : dmTagArr(c.add != null ? c.add : ov.add),
      remove: modeNew ? [] : dmTagArr(c.remove != null ? c.remove : ov.remove),
      prompt: dmStr(c.prompt),
      uc: dmStr(c.uc)
    };
    if (c._frozenOverride && typeof c._frozenOverride === 'object') {
      out._frozenOverride = {
        add: dmTagArr(c._frozenOverride.add),
        remove: dmTagArr(c._frozenOverride.remove)
      };
    }
    return out;
  }).filter(Boolean) : [];
  const anchor = item.anchor && typeof item.anchor === 'object'
    ? { p: Math.max(0, Math.floor(Number(item.anchor.p) || 0)), quote: dmStr(item.anchor.quote) }
    : { p: 0, quote: '' };
  return {
    id: dmStr(item.id),
    title: dmStr(item.title),
    size: dmStr(item.size),
    preset: dmStr(item.preset),
    anchor: anchor,
    scene: dmStr(item.scene),
    background: dmStr(item.background),
    lighting: dmStr(item.lighting),
    composition: dmStr(item.composition),
    negative: dmStr(item.negative),
    characters: chars
  };
}

export function transformV1V2ToV3(rawData, meta) {
  const src = rawData && typeof rawData === 'object' ? rawData : {};
  const warnings = [];
  const oldNarrChars = (src.narrative && src.narrative.characters && typeof src.narrative.characters === 'object')
    ? src.narrative.characters
    : {};
  const nextNarrChars = {};
  const nIds = Object.keys(oldNarrChars);
  for (let i = 0; i < nIds.length; i++) {
    const id = dmTrim(nIds[i]);
    const ch = oldNarrChars[nIds[i]];
    if (!id || !ch || typeof ch !== 'object') { continue; }
    if (dmTrim(ch.tier) === '配角') {
      warnings.push('角色「' + (ch.name || id) + '」分级「配角」已映射为「次要配角」');
    }
    if (dmTrim(ch.relationships) && !(ch.relations && Object.keys(ch.relations).length)) {
      warnings.push('角色「' + (ch.name || id) + '」的旧版人际关系文字已附加到背景末尾');
    }
    nextNarrChars[id] = dmMigrateCharV1V2ToV3(ch, meta);
  }

  const oldVis = src.visual && typeof src.visual === 'object' ? src.visual : {};
  const oldVisChars = oldVis.characters && typeof oldVis.characters === 'object' ? oldVis.characters : {};
  const nextVisChars = {};
  for (const id of Object.keys(oldVisChars)) {
    const cleanId = dmTrim(id);
    if (!cleanId || !oldVisChars[id] || typeof oldVisChars[id] !== 'object') { continue; }
    nextVisChars[cleanId] = dmMigrateVisualCharV1V2ToV3(oldVisChars[id], cleanId);
  }

  const oldOutfits = oldVis.outfits && typeof oldVis.outfits === 'object' ? oldVis.outfits : {};
  const nextOutfits = {};
  for (const oid of Object.keys(oldOutfits)) {
    const cleanOid = dmTrim(oid);
    if (!cleanOid || !oldOutfits[oid] || typeof oldOutfits[oid] !== 'object') { continue; }
    nextOutfits[cleanOid] = dmMigrateOutfitV1V2ToV3(oldOutfits[oid], cleanOid);
  }

  const oldFolders = oldVis.folders && typeof oldVis.folders === 'object' ? oldVis.folders : {};
  const nextFolders = {
    characters: dmTagArr(oldFolders.characters),
    outfits: dmTagArr(oldFolders.outfits)
  };

  const oldTags = src.imagetags && typeof src.imagetags === 'object' ? src.imagetags : {};
  const nextTags = {};
  for (const fk of Object.keys(oldTags)) {
    const slot = oldTags[fk];
    if (!slot || typeof slot !== 'object') { continue; }
    nextTags[fk] = {
      floor: Number.isFinite(Number(slot.floor)) ? Math.floor(Number(slot.floor)) : 0,
      swipeId: Number.isFinite(Number(slot.swipeId)) ? Math.floor(Number(slot.swipeId)) : 0,
      updatedAt: Number.isFinite(Number(slot.updatedAt)) ? Number(slot.updatedAt) : 0,
      items: Array.isArray(slot.items) ? slot.items.map(dmMigrateImagetagItemV1V2ToV3) : []
    };
  }

  const oldNarr = src.narrative && typeof src.narrative === 'object' ? src.narrative : {};
  const oldThreads = (oldNarr.threads && typeof oldNarr.threads === 'object')
    ? dmClone(oldNarr.threads)
    : ((src.world && src.world.threads && typeof src.world.threads === 'object') ? dmClone(src.world.threads) : {});
  const oldOffstage = (oldNarr.offstage && typeof oldNarr.offstage === 'object')
    ? dmClone(oldNarr.offstage)
    : ((src.world && src.world.offstage && typeof src.world.offstage === 'object') ? dmClone(src.world.offstage) : {});
  const oldBoredom = Number.isFinite(Number(oldNarr.boredom)) ? Number(oldNarr.boredom) : 0;
  const oldWorldMemory = (oldNarr.worldMemory && typeof oldNarr.worldMemory === 'object')
    ? dmClone(oldNarr.worldMemory)
    : ((src.world && src.world.worldMemory && typeof src.world.worldMemory === 'object') ? dmClone(src.world.worldMemory) : {});

  return {
    data: {
      meta: { schemaVersion: 3, updatedAt: Date.now() },
      narrative: {
        characters: nextNarrChars,
        threads: oldThreads,
        offstage: oldOffstage,
        boredom: oldBoredom,
        worldMemory: oldWorldMemory
      },
      visual: { characters: nextVisChars, outfits: nextOutfits, folders: nextFolders },
      imagetags: nextTags
    },
    warnings: warnings
  };
}

function dmYield() {
  return new Promise(function (resolve) {
    if (typeof setTimeout === 'function') { setTimeout(resolve, 0); } else { resolve(); }
  });
}

/**
 * 与 transformV1V2ToV3 输出一致的分批版本：角色 / 服装 / 插图槽按块让出主线程，
 * 大存档迁移时界面仍能刷新进度，不会一口气卡到写完。
 */
export async function transformV1V2ToV3Batched(rawData, meta, yieldFn) {
  const tick = typeof yieldFn === 'function' ? yieldFn : dmYield;
  const src = rawData && typeof rawData === 'object' ? rawData : {};
  const warnings = [];
  const oldNarrChars = (src.narrative && src.narrative.characters && typeof src.narrative.characters === 'object')
    ? src.narrative.characters
    : {};
  const nextNarrChars = {};
  const nIds = Object.keys(oldNarrChars);
  await tick();
  for (let i = 0; i < nIds.length; i++) {
    const id = dmTrim(nIds[i]);
    const ch = oldNarrChars[nIds[i]];
    if (id && ch && typeof ch === 'object') {
      if (dmTrim(ch.tier) === '配角') {
        warnings.push('角色「' + (ch.name || id) + '」分级「配角」已映射为「次要配角」');
      }
      if (dmTrim(ch.relationships) && !(ch.relations && Object.keys(ch.relations).length)) {
        warnings.push('角色「' + (ch.name || id) + '」的旧版人际关系文字已附加到背景末尾');
      }
      nextNarrChars[id] = dmMigrateCharV1V2ToV3(ch, meta);
    }
    if ((i + 1) % 24 === 0) { await tick(); }
  }

  const oldVis = src.visual && typeof src.visual === 'object' ? src.visual : {};
  const oldVisChars = oldVis.characters && typeof oldVis.characters === 'object' ? oldVis.characters : {};
  const nextVisChars = {};
  const visIds = Object.keys(oldVisChars);
  for (let i = 0; i < visIds.length; i++) {
    const id = visIds[i], cleanId = dmTrim(id);
    if (cleanId && oldVisChars[id] && typeof oldVisChars[id] === 'object') {
      nextVisChars[cleanId] = dmMigrateVisualCharV1V2ToV3(oldVisChars[id], cleanId);
    }
    if ((i + 1) % 48 === 0) { await tick(); }
  }

  const oldOutfits = oldVis.outfits && typeof oldVis.outfits === 'object' ? oldVis.outfits : {};
  const nextOutfits = {};
  const outfitIds = Object.keys(oldOutfits);
  for (let i = 0; i < outfitIds.length; i++) {
    const oid = outfitIds[i], cleanOid = dmTrim(oid);
    if (cleanOid && oldOutfits[oid] && typeof oldOutfits[oid] === 'object') {
      nextOutfits[cleanOid] = dmMigrateOutfitV1V2ToV3(oldOutfits[oid], cleanOid);
    }
    if ((i + 1) % 48 === 0) { await tick(); }
  }

  const oldFolders = oldVis.folders && typeof oldVis.folders === 'object' ? oldVis.folders : {};
  const nextFolders = {
    characters: dmTagArr(oldFolders.characters),
    outfits: dmTagArr(oldFolders.outfits)
  };

  const oldTags = src.imagetags && typeof src.imagetags === 'object' ? src.imagetags : {};
  const nextTags = {};
  const floorKeys = Object.keys(oldTags);
  await tick();
  for (let i = 0; i < floorKeys.length; i++) {
    const fk = floorKeys[i], slot = oldTags[fk];
    if (slot && typeof slot === 'object') {
      nextTags[fk] = {
        floor: Number.isFinite(Number(slot.floor)) ? Math.floor(Number(slot.floor)) : 0,
        swipeId: Number.isFinite(Number(slot.swipeId)) ? Math.floor(Number(slot.swipeId)) : 0,
        updatedAt: Number.isFinite(Number(slot.updatedAt)) ? Number(slot.updatedAt) : 0,
        items: Array.isArray(slot.items) ? slot.items.map(dmMigrateImagetagItemV1V2ToV3) : []
      };
    }
    if ((i + 1) % 80 === 0) { await tick(); }
  }

  const oldNarr = src.narrative && typeof src.narrative === 'object' ? src.narrative : {};
  await tick();
  const oldThreads = (oldNarr.threads && typeof oldNarr.threads === 'object')
    ? dmClone(oldNarr.threads)
    : ((src.world && src.world.threads && typeof src.world.threads === 'object') ? dmClone(src.world.threads) : {});
  const oldOffstage = (oldNarr.offstage && typeof oldNarr.offstage === 'object')
    ? dmClone(oldNarr.offstage)
    : ((src.world && src.world.offstage && typeof src.world.offstage === 'object') ? dmClone(src.world.offstage) : {});
  const oldBoredom = Number.isFinite(Number(oldNarr.boredom)) ? Number(oldNarr.boredom) : 0;
  await tick();
  const oldWorldMemory = (oldNarr.worldMemory && typeof oldNarr.worldMemory === 'object')
    ? dmClone(oldNarr.worldMemory)
    : ((src.world && src.world.worldMemory && typeof src.world.worldMemory === 'object') ? dmClone(src.world.worldMemory) : {});

  return {
    data: {
      meta: { schemaVersion: 3, updatedAt: Date.now() },
      narrative: {
        characters: nextNarrChars,
        threads: oldThreads,
        offstage: oldOffstage,
        boredom: oldBoredom,
        worldMemory: oldWorldMemory
      },
      visual: { characters: nextVisChars, outfits: nextOutfits, folders: nextFolders },
      imagetags: nextTags
    },
    warnings: warnings
  };
}

/**
 * 声明式迁移步骤表：以后新增结构升级（如 v3 → v4）只需在此追加一项。
 */
export const MIGRATIONS = [
  {
    fromVersions: [0, 1, 2],
    toVersion: 3,
    label: 'v0.94 (kami-state-v1) → v0.95 (kami-state-v2)',
    description: '扁平化叙事角色、拆分性别/年龄/外观/着装/状态、建立 HEXACO+依恋性格域与 6 维亲密域、数组转按键字典、清理旧视觉字段、简化插图服装 6→3 键并补齐 background/lighting/composition 槽位。',
    transform: transformV1V2ToV3,
    transformAsync: transformV1V2ToV3Batched
  }
];

function dmLatestGenesis(archive) {
  if (!archive || typeof archive !== 'object') { return null; }
  const geneses = archive.geneses;
  if (Array.isArray(geneses) && geneses.length) {
    return geneses[geneses.length - 1];
  }
  if (geneses && typeof geneses === 'object') {
    const keys = Object.keys(geneses);
    if (keys.length) { return geneses[keys[keys.length - 1]]; }
  }
  return null;
}

/* 只读指针：检测与备份只需要读取，不必为了几个计数把整份大存档深拷贝一遍 */
export function readLegacySolveData(ctx) {
  if (!ctx || typeof ctx !== 'object') { return null; }
  const cm = ctx.chatMetadata;
  if (!cm || typeof cm !== 'object') { return null; }
  const live = cm.variables && cm.variables.kami && cm.variables.kami.data;
  if (live && typeof live === 'object') { return live; }
  const genesis = dmLatestGenesis(cm.kami);
  if (genesis && genesis.state && genesis.state.data && typeof genesis.state.data === 'object') {
    return genesis.state.data;
  }
  if (cm.kami && cm.kami.data && typeof cm.kami.data === 'object') {
    return cm.kami.data;
  }
  return null;
}
export function extractLegacySolveData(ctx) {
  const raw = readLegacySolveData(ctx);
  return raw ? dmClone(raw) : null;
}

function dmCountFloor(ctx) {
  if (!ctx || !Array.isArray(ctx.chat)) { return 0; }
  return ctx.chat.length;
}

export function detectLegacySolveChat(ctx) {
  const empty = {
    needed: false,
    fromVersion: CURRENT_SOLVE_SCHEMA_VERSION,
    toVersion: CURRENT_SOLVE_SCHEMA_VERSION,
    defId: '',
    chatId: dmStr(ctx && ctx.chatId),
    summary: { characters: 0, visualChars: 0, outfits: 0, imageFloors: 0, threads: 0, offstage: 0, worldMemory: 0 },
    warnings: []
  };
  if (!ctx || typeof ctx !== 'object' || !ctx.chatMetadata || typeof ctx.chatMetadata !== 'object') {
    return empty;
  }
  const cm = ctx.chatMetadata;
  const archive = cm.kami;
  const live = cm.variables && cm.variables.kami;
  if (!archive && !live) { return empty; }

  const genesis = dmLatestGenesis(archive);
  const defId = dmTrim((genesis && genesis.definition && genesis.definition.id) || (archive && archive.definitionId) || (live && live.definitionId) || '');
  const raw = readLegacySolveData(ctx);
  const schemaVerRaw = raw && raw.meta && raw.meta.schemaVersion != null ? Number(raw.meta.schemaVersion) : NaN;
  const hasLegacyDef = defId === 'kami-state-v1';
  if ((defId && !hasLegacyDef && defId !== TARGET_DEF_ID) || schemaVerRaw > CURRENT_SOLVE_SCHEMA_VERSION) {
    return empty;
  }
  const fromVersion = Number.isFinite(schemaVerRaw)
    ? Math.floor(schemaVerRaw)
    : (hasLegacyDef ? 1 : 0);

  const isLegacy = hasLegacyDef || (fromVersion < CURRENT_SOLVE_SCHEMA_VERSION);
  if (!isLegacy || !raw) { return empty; }

  const narrChars = raw.narrative && raw.narrative.characters && typeof raw.narrative.characters === 'object' ? Object.keys(raw.narrative.characters).length : 0;
  const visChars = raw.visual && raw.visual.characters && typeof raw.visual.characters === 'object' ? Object.keys(raw.visual.characters).length : 0;
  const outfits = raw.visual && raw.visual.outfits && typeof raw.visual.outfits === 'object' ? Object.keys(raw.visual.outfits).length : 0;
  const imgFloors = raw.imagetags && typeof raw.imagetags === 'object' ? Object.keys(raw.imagetags).length : 0;
  const narr = raw.narrative && typeof raw.narrative === 'object' ? raw.narrative : {};
  const world = raw.world && typeof raw.world === 'object' ? raw.world : {};
  const threadsObj = narr.threads || world.threads;
  const offstageObj = narr.offstage || world.offstage;
  const memObj = narr.worldMemory || world.worldMemory;
  const threads = threadsObj && typeof threadsObj === 'object' ? Object.keys(threadsObj).length : 0;
  const offstage = offstageObj && typeof offstageObj === 'object' ? Object.keys(offstageObj).length : 0;
  const worldMemory = memObj && typeof memObj === 'object' ? Object.keys(memObj).length : 0;

  return {
    needed: true,
    fromVersion: fromVersion,
    toVersion: CURRENT_SOLVE_SCHEMA_VERSION,
    defId: defId || 'kami-state-v1',
    chatId: dmStr(ctx.chatId),
    summary: {
      characters: narrChars,
      visualChars: visChars,
      outfits: outfits,
      imageFloors: imgFloors,
      threads: threads,
      offstage: offstage,
      worldMemory: worldMemory
    },
    warnings: []
  };
}

export function runMigrationChain(rawData, fromVersion, meta, reuseData) {
  let curVer = Number.isFinite(Number(fromVersion)) ? Math.floor(Number(fromVersion)) : 0;
  /* 调用方已经拿到一份独立副本时（迁移执行前刚深拷贝过）不必再克隆一遍 */
  let curData = reuseData ? (rawData || {}) : dmClone(rawData || {});
  const stepsApplied = [];
  const warnings = [];
  let guard = 0;

  while (curVer < CURRENT_SOLVE_SCHEMA_VERSION && guard < 20) {
    guard += 1;
    let step = null;
    for (let i = 0; i < MIGRATIONS.length; i++) {
      if (MIGRATIONS[i].fromVersions.includes(curVer)) { step = MIGRATIONS[i]; break; }
    }
    if (!step) {
      return { ok: false, error: '找不到从 schemaVersion ' + curVer + ' 出发的迁移步骤', data: null, stepsApplied: stepsApplied, warnings: warnings };
    }
    const res = step.transform(curData, meta || {});
    curData = res && res.data ? res.data : res;
    if (res && Array.isArray(res.warnings)) {
      for (let j = 0; j < res.warnings.length; j++) { warnings.push(res.warnings[j]); }
    }
    stepsApplied.push({ from: curVer, to: step.toVersion, label: step.label, description: step.description });
    curVer = step.toVersion;
  }

  if (curVer !== CURRENT_SOLVE_SCHEMA_VERSION) {
    return { ok: false, error: '迁移链未到达目标版本 ' + CURRENT_SOLVE_SCHEMA_VERSION + '（停在 ' + curVer + '）', data: null, stepsApplied: stepsApplied, warnings: warnings };
  }
  return { ok: true, data: curData, stepsApplied: stepsApplied, warnings: warnings };
}

/** 异步迁移链：优先走分步让出主线程的 transformAsync，未提供的步骤仍同步执行 */
export async function runMigrationChainAsync(rawData, fromVersion, meta, yieldFn, reuseData) {
  let curVer = Number.isFinite(Number(fromVersion)) ? Math.floor(Number(fromVersion)) : 0;
  let curData = reuseData ? (rawData || {}) : dmClone(rawData || {});
  const stepsApplied = [];
  const warnings = [];
  let guard = 0;
  while (curVer < CURRENT_SOLVE_SCHEMA_VERSION && guard < 20) {
    guard += 1;
    let step = null;
    for (let i = 0; i < MIGRATIONS.length; i++) {
      if (MIGRATIONS[i].fromVersions.includes(curVer)) { step = MIGRATIONS[i]; break; }
    }
    if (!step) {
      return { ok: false, error: '找不到从 schemaVersion ' + curVer + ' 出发的迁移步骤', data: null, stepsApplied: stepsApplied, warnings: warnings };
    }
    const res = typeof step.transformAsync === 'function'
      ? await step.transformAsync(curData, meta || {}, yieldFn)
      : step.transform(curData, meta || {});
    curData = res && res.data ? res.data : res;
    if (res && Array.isArray(res.warnings)) {
      for (let j = 0; j < res.warnings.length; j++) { warnings.push(res.warnings[j]); }
    }
    stepsApplied.push({ from: curVer, to: step.toVersion, label: step.label, description: step.description });
    curVer = step.toVersion;
  }
  if (curVer !== CURRENT_SOLVE_SCHEMA_VERSION) {
    return { ok: false, error: '迁移链未到达目标版本 ' + CURRENT_SOLVE_SCHEMA_VERSION + '（停在 ' + curVer + '）', data: null, stepsApplied: stepsApplied, warnings: warnings };
  }
  return { ok: true, data: curData, stepsApplied: stepsApplied, warnings: warnings };
}

export function buildMigrationBackupJson(rawData, info) {
  /* 备份是同程序读的 JSON：去掉缩进可少生成三成以上文本，大存档导出快很多 */
  return JSON.stringify({
    format: 'kami-solve-backup',
    exportedAt: new Date().toISOString(),
    chatId: info && info.chatId || '',
    fromVersion: info && info.fromVersion,
    fromDefId: info && info.defId || '',
    toVersion: CURRENT_SOLVE_SCHEMA_VERSION,
    data: rawData
  });
}

function dmSnapshotAllKami(ctx) {
  const cm = ctx.chatMetadata || {};
  const msgSnaps = [];
  if (Array.isArray(ctx.chat)) {
    for (let i = 0; i < ctx.chat.length; i++) {
      const m = ctx.chat[i];
      if (!m || typeof m !== 'object') { continue; }
      const snap = { idx: i, hadExtraKami: false, extraKami: undefined, vars: [], swipes: [] };
      if (m.extra && Object.prototype.hasOwnProperty.call(m.extra, 'kami')) {
        snap.hadExtraKami = true;
        snap.extraKami = dmClone(m.extra.kami);
      }
      if (Array.isArray(m.variables)) {
        for (let s = 0; s < m.variables.length; s++) {
          const mv = m.variables[s];
          if (mv && typeof mv === 'object' && Object.prototype.hasOwnProperty.call(mv, 'kami')) {
            snap.vars.push({ s: s, val: dmClone(mv.kami) });
          }
        }
      }
      if (Array.isArray(m.swipe_info)) {
        for (let s = 0; s < m.swipe_info.length; s++) {
          const si = m.swipe_info[s];
          if (si && si.extra && typeof si.extra === 'object' && Object.prototype.hasOwnProperty.call(si.extra, 'kami')) {
            snap.swipes.push({ s: s, val: dmClone(si.extra.kami) });
          }
        }
      }
      if (snap.hadExtraKami || snap.vars.length || snap.swipes.length) {
        msgSnaps.push(snap);
      }
    }
  }
  return {
    hadMetaKami: Object.prototype.hasOwnProperty.call(cm, 'kami'),
    metaKami: dmClone(cm.kami),
    hadVarKami: !!(cm.variables && Object.prototype.hasOwnProperty.call(cm.variables, 'kami')),
    varKami: cm.variables ? dmClone(cm.variables.kami) : undefined,
    msgSnaps: msgSnaps
  };
}

function dmWipeAllKami(ctx) {
  const cm = ctx.chatMetadata;
  if (cm && typeof cm === 'object') {
    delete cm.kami;
    if (cm.variables && typeof cm.variables === 'object') { delete cm.variables.kami; }
  }
  if (Array.isArray(ctx.chat)) {
    for (let i = 0; i < ctx.chat.length; i++) {
      const m = ctx.chat[i];
      if (!m || typeof m !== 'object') { continue; }
      if (m.extra && typeof m.extra === 'object') { delete m.extra.kami; }
      if (Array.isArray(m.variables)) {
        for (let s = 0; s < m.variables.length; s++) {
          if (m.variables[s] && typeof m.variables[s] === 'object') { delete m.variables[s].kami; }
        }
      }
      if (Array.isArray(m.swipe_info)) {
        for (let s = 0; s < m.swipe_info.length; s++) {
          if (m.swipe_info[s] && m.swipe_info[s].extra && typeof m.swipe_info[s].extra === 'object') {
            delete m.swipe_info[s].extra.kami;
          }
        }
      }
    }
  }
}

function dmRestoreAllKami(ctx, snap) {
  if (!ctx.chatMetadata || typeof ctx.chatMetadata !== 'object') { ctx.chatMetadata = {}; }
  const cm = ctx.chatMetadata;
  if (snap.hadMetaKami) { cm.kami = dmClone(snap.metaKami); } else { delete cm.kami; }
  if (snap.hadVarKami) {
    if (!cm.variables || typeof cm.variables !== 'object') { cm.variables = {}; }
    cm.variables.kami = dmClone(snap.varKami);
  } else if (cm.variables && typeof cm.variables === 'object') {
    delete cm.variables.kami;
  }
  if (Array.isArray(ctx.chat)) {
    for (let i = 0; i < snap.msgSnaps.length; i++) {
      const ms = snap.msgSnaps[i];
      const m = ctx.chat[ms.idx];
      if (!m || typeof m !== 'object') { continue; }
      if (ms.hadExtraKami) {
        if (!m.extra || typeof m.extra !== 'object') { m.extra = {}; }
        m.extra.kami = dmClone(ms.extraKami);
      }
      for (let j = 0; j < ms.vars.length; j++) {
        const v = ms.vars[j];
        if (!m.variables[v.s] || typeof m.variables[v.s] !== 'object') { m.variables[v.s] = {}; }
        m.variables[v.s].kami = dmClone(v.val);
      }
      for (let j = 0; j < ms.swipes.length; j++) {
        const sw = ms.swipes[j];
        if (!m.swipe_info[sw.s] || typeof m.swipe_info[sw.s] !== 'object') { m.swipe_info[sw.s] = {}; }
        if (!m.swipe_info[sw.s].extra || typeof m.swipe_info[sw.s].extra !== 'object') { m.swipe_info[sw.s].extra = {}; }
        m.swipe_info[sw.s].extra.kami = dmClone(sw.val);
      }
    }
  }
}

/**
 * 执行完整聊天迁移（带内存预演、旧租约释放、4 处清理、新租约重连与异常回滚）。
 * env: { getCtx(), disposeBridge(), reconnectBridge(), saveChat(), saveMetadata?, emitChanged? }
 */
export async function executeChatMigration(env) {
  const ctx = env.getCtx();
  if (!ctx) { throw new Error('未能获取酒馆上下文'); }
  const info = detectLegacySolveChat(ctx);
  if (!info.needed) {
    return { ok: true, skipped: true, info: info, warnings: [] };
  }
  const raw = extractLegacySolveData(ctx);
  if (!raw) {
    throw new Error('未能读取旧版 SOLVE 存档数据');
  }
  /* raw 已是独立副本：分批转换并让出主线程，转换链里不再重复深拷贝 */
  const chain = await runMigrationChainAsync(raw, info.fromVersion, { currentFloor: dmCountFloor(ctx) }, dmYield, true);
  if (!chain.ok || !chain.data) {
    throw new Error(chain.error || '迁移转换失败');
  }

  const snap = dmSnapshotAllKami(ctx);
  const chat = ctx.chat;
  const id = ctx.chatId;
  const actor = ctx.characterId, group = ctx.groupId;
  function sameChat() {
    const current = env.getCtx();
    // 内核重载会替换 chatMetadata，同一聊天不能只比较对象引用。
    return !!current && current.chatId === id && current.characterId === actor && current.groupId === group &&
      (!!id || current.chat === chat);
  }
  function assertCurrent() {
    if (!sameChat()) throw new Error('迁移期间聊天已切换，已停止写入。');
  }
  let touched = false;
  try {
    if (typeof env.disposeBridge === 'function') { await env.disposeBridge(); }
    assertCurrent();
    touched = true;
    dmWipeAllKami(ctx);

    // 内核重连会从聊天文件恢复旧定义，必须先保存清理结果。
    if (typeof env.saveChat === 'function') { await env.saveChat(); }
    assertCurrent();
    if (typeof env.saveMetadata === 'function') { await env.saveMetadata(); }
    assertCurrent();
    const bridge = await env.reconnectBridge();
    assertCurrent();
    if (!bridge || !(bridge.status && bridge.status().ready)) {
      throw new Error('重连 SOLVE v2 命名空间失败（未就绪）');
    }
    const d = chain.data;
    const ops = {
      $set: {
        meta: d.meta,
        narrative: d.narrative,
        visual: d.visual,
        imagetags: d.imagetags
      }
    };
    const commitRes = await bridge.submit(ops, { reason: 'kami-migrate-v' + info.fromVersion + '-to-v' + CURRENT_SOLVE_SCHEMA_VERSION });
    if (commitRes && commitRes.ok === false) {
      throw new Error(commitRes.error || '写入迁移后数据失败');
    }
    assertCurrent();
    if (typeof env.emitChanged === 'function') { env.emitChanged(); }
    return { ok: true, skipped: false, info: info, stepsApplied: chain.stepsApplied, warnings: chain.warnings };
  } catch (err) {
    if (touched && sameChat()) {
      const current = env.getCtx();
      dmWipeAllKami(current);
      dmRestoreAllKami(current, snap);
      try { if (typeof env.saveChat === 'function') { await env.saveChat(); } } catch (e1) { }
      try { if (sameChat() && typeof env.saveMetadata === 'function') { await env.saveMetadata(); } } catch (e2) { }
    }
    try { if (typeof env.reconnectBridge === 'function') { await env.reconnectBridge(); } } catch (e3) { }
    throw err;
  }
}
