/* 二次处理纯逻辑：副模型结构化 JSON 输出契约、容错提取、
 * 双域角色档案/衣柜 SOLVE 原子操作构造、兜底直接改原文包裹符号插入。
 * 零外部依赖，行首 export，供构建期内联与 Node 离线单测共用。 */

export var DEFAULT_POSTPROC_SYSTEM = [
  '你是小说与角色扮演的「二次处理助手」，负责在不改写剧情的前提下，根据最新回复正文输出严格合法的 JSON。',
  '只输出一个 JSON 对象（不要附带解释、不要输出多余文字）。',
  '输出字段说明：',
  '- imagetags（数组，可为空）：需要插入的插图分镜。每项包含：',
  '  - id: 简短唯一字符串（如 "img1"）',
  '  - title: 可选画面简名（4~12字中文）',
  '  - anchor: { p: 段落序号(从1开始), quote: 锚点原文短句(10~25字) }',
  '  - scene: 英文 Danbooru 标签（环境、光线、景别、镜头、氛围；不含画师串）',
  '  - negative: 英文负面标签（可空）',
  '  - size: 可选画幅（portrait / landscape / square / tall / wide 或 WxH）',
  '  - characters: 角色数组，每项含：',
  '    - ref: 角色库 ID（匹配已有角色时填写）',
  '    - name: 角色名',
  '    - center: 可选网格坐标（如 "b3" / "c3" / "d3"，或 {x,y}）',
  '    - clothingMode: "wardrobe"(沿用衣柜) | "modified"(在衣柜基础上微调) | "new"(临时新服装)',
  '    - outfit: 当 clothingMode="wardrobe" 时指定衣柜套装名（可空，默认当前衣柜）',
  '    - clothing: 当 clothingMode 为 modified 或 new 时的英文服饰标签',
  '    - prompt: 该角色本画面中的动作、表情、姿态英文标签（不要重复抄写固定外貌）',
  '    - uc: 该角色单独负面标签（可空）',
  '- characters（数组，可为空）：本轮新登场或状态/服装发生明显变化的角色增量更新。每项包含：',
  '  - id: 稳定角色 ID（小写字母/数字/下划线或中文短名）',
  '  - narrative: （可选，仅增量填写）{ name, role, tier, ageGender, appearanceText, personality, background, relationships, speech, motivation, nsfwModel, nsfwTraits }',
  '  - visual: （可选，仅增量填写，仅给生图使用）{ kind("oc"|"fandom"), name, aliases, nameTag, copyright, useDefaultOutfit, traits:{gender,age,body,hairColor,hairStyle,eyes,face,species,accessories,extra}, activeOutfitId, outfitOverride:{add,remove}, defaultUc }'
].join('\n');

export var DEFAULT_POSTPROC_TASK = [
  '请分析下方「当前回复正文」，结合「已有角色库」，按启用任务输出 JSON：',
  '{"imagetags":[...],"characters":[...]}',
  '严禁输出 Markdown 以外的闲聊；没有需要更新的字段返回空数组。'
].join('\n');

function ppTrim(v) { return String(v === undefined || v === null ? '' : v).trim(); }

function ppRepairJson(text) {
  return text
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");
}

function ppExtractJsonCandidate(raw) {
  var s = ppTrim(raw);
  var fenceM = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fenceM) { s = ppTrim(fenceM[1]); }
  var a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { return s.slice(a, b + 1); }
  return s;
}

function ppNormCoord(c) {
  var col = { a: 0.1, b: 0.3, c: 0.5, d: 0.7, e: 0.9 };
  var row = { '1': 0.1, '2': 0.3, '3': 0.5, '4': 0.7, '5': 0.9 };
  if (c && typeof c === 'object' && typeof c.x === 'number' && typeof c.y === 'number') {
    return { x: Math.max(0, Math.min(1, c.x)), y: Math.max(0, Math.min(1, c.y)) };
  }
  var s = ppTrim(c).toLowerCase();
  var m = /^([a-e])([1-5])$/.exec(s);
  if (m) { return { x: col[m[1]] || 0.5, y: row[m[2]] || 0.5 }; }
  return { x: 0.5, y: 0.5 };
}

function ppNormImagetag(it, idx) {
  if (!it || typeof it !== 'object') { return null; }
  var scene = ppTrim(it.scene || it.positive || it.tags || '');
  var rawChars = Array.isArray(it.characters) ? it.characters : [];
  var chars = [];
  for (var i = 0; i < rawChars.length; i++) {
    var c = rawChars[i];
    if (!c || typeof c !== 'object') { continue; }
    var cm = c.clothingMode === 'modified' || c.clothingMode === 'new' ? c.clothingMode : 'wardrobe';
    chars.push({
      ref: ppTrim(c.ref || c.id || ''),
      name: ppTrim(c.name || ''),
      center: ppNormCoord(c.center || c.centers || c.coord),
      clothingMode: cm,
      outfit: ppTrim(c.outfit || ''),
      clothing: ppTrim(c.clothing || ''),
      prompt: ppTrim(c.prompt || c.pose || c.tags || ''),
      uc: ppTrim(c.uc || c.negative || '')
    });
  }
  if (!scene && !chars.length) { return null; }
  var anch = it.anchor && typeof it.anchor === 'object' ? it.anchor : {};
  var pNum = Number(anch.p);
  return {
    id: ppTrim(it.id) || ('img' + (idx + 1)),
    title: ppTrim(it.title || it.caption || it.name || ''),
    anchor: {
      p: Number.isFinite(pNum) && pNum >= 1 ? Math.floor(pNum) : (idx + 1),
      quote: ppTrim(anch.quote || anch.text || '')
    },
    scene: scene,
    negative: ppTrim(it.negative || it.uc || ''),
    size: ppTrim(it.size || it.aspect || ''),
    preset: ppTrim(it.preset || ''),
    characters: chars
  };
}

function ppPickFields(src, allowed) {
  if (!src || typeof src !== 'object') { return null; }
  var out = {}, has = false;
  for (var i = 0; i < allowed.length; i++) {
    var k = allowed[i];
    if (!Object.prototype.hasOwnProperty.call(src, k)) { continue; }
    var v = src[k];
    if (v === undefined || v === null) { continue; }
    out[k] = v;
    has = true;
  }
  return has ? out : null;
}

var PP_NARRATIVE_FIELDS = ['name', 'role', 'tier', 'ageGender', 'appearanceText', 'personality', 'background', 'relationships', 'speech', 'motivation', 'nsfwModel', 'nsfwTraits'];
var PP_VISUAL_FIELDS = ['kind', 'name', 'aliases', 'nameTag', 'copyright', 'useDefaultOutfit', 'traits', 'activeOutfitId', 'outfitOverride', 'base', 'wardrobe', 'outfits', 'defaultUc'];

export function parsePostProcJson(rawText) {
  var cand = ppExtractJsonCandidate(rawText);
  var data;
  try { data = JSON.parse(cand); }
  catch (e1) {
    try { data = JSON.parse(ppRepairJson(cand)); }
    catch (e2) { throw new Error('二次处理返回不是合法 JSON：' + (e2 && e2.message ? e2.message : String(e2))); }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('二次处理返回必须是 JSON 对象');
  }
  var rawImgs = Array.isArray(data.imagetags) ? data.imagetags : (Array.isArray(data.images) ? data.images : []);
  var imagetags = [];
  for (var i = 0; i < rawImgs.length; i++) {
    var norm = ppNormImagetag(rawImgs[i], i);
    if (norm) { imagetags.push(norm); }
  }
  var rawChars = Array.isArray(data.characters) ? data.characters : [];
  var characterOps = [];
  for (var j = 0; j < rawChars.length; j++) {
    var ch = rawChars[j];
    if (!ch || typeof ch !== 'object') { continue; }
    var id = ppTrim(ch.id || ch.ref || ch.name).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '_');
    if (!id) { continue; }
    var narr = ppPickFields(ch.narrative, PP_NARRATIVE_FIELDS);
    var vis = ppPickFields(ch.visual, PP_VISUAL_FIELDS);
    if (!narr && !vis) { continue; }
    characterOps.push({ id: id, narrative: narr, visual: vis });
  }
  return { imagetags: imagetags, characterOps: characterOps };
}

export function buildSolveOpsFromPostProc(opts) {
  opts = opts || {};
  var setMap = {};
  var existingNarr = opts.existingNarrative || {};
  var existingVis = opts.existingVisual || {};
  if (opts.includeCharacters && Array.isArray(opts.characterOps)) {
    for (var i = 0; i < opts.characterOps.length; i++) {
      var op = opts.characterOps[i];
      if (!op || !op.id) { continue; }
      if (op.narrative) {
        var curN = existingNarr[op.id] || {};
        setMap['narrative.characters.' + op.id] = Object.assign({
          name: op.id, role: '', tier: '配角', ageGender: '', appearanceText: '',
          personality: '', background: '', relationships: '', speech: '', motivation: '', nsfwModel: '', nsfwTraits: ''
        }, curN, op.narrative);
      }
      if (op.visual) {
        var curV = existingVis[op.id] || {};
        var mergedOutfits = Object.assign({}, curV.outfits || {}, op.visual.outfits || {});
        var mergedTraits = Object.assign({}, curV.traits || {});
        if (op.visual.traits && typeof op.visual.traits === 'object') {
          var tKeys = Object.keys(op.visual.traits);
          for (var tk = 0; tk < tKeys.length; tk++) {
            var kName = tKeys[tk];
            if (Array.isArray(op.visual.traits[kName])) { mergedTraits[kName] = op.visual.traits[kName]; }
          }
        }
        var merged = Object.assign({
          name: op.id, aliases: [], kind: 'oc', nameTag: '', copyright: '', useDefaultOutfit: false,
          traits: {}, activeOutfitId: '', outfitOverride: { add: [], remove: [] },
          base: '', wardrobe: '', outfits: {}, defaultUc: []
        }, curV, op.visual);
        merged.outfits = mergedOutfits;
        if (Object.keys(mergedTraits).length) { merged.traits = mergedTraits; }
        setMap['visual.characters.' + op.id] = merged;
      }
    }
  }
  if (opts.includeCharacters && opts.outfitOps && typeof opts.outfitOps === 'object') {
    var oIds = Object.keys(opts.outfitOps);
    for (var oi = 0; oi < oIds.length; oi++) {
      var oid = oIds[oi];
      if (oid && opts.outfitOps[oid] && typeof opts.outfitOps[oid] === 'object') {
        setMap['visual.outfits.' + oid] = Object.assign({ id: oid }, opts.outfitOps[oid]);
      }
    }
  }
  if (opts.includeImagetags && opts.floorKey && Array.isArray(opts.imagetags)) {
    setMap['imagetags.' + opts.floorKey] = { items: opts.imagetags };
  }
  return Object.keys(setMap).length ? [{ $set: setMap }] : [];
}

function ppCoordToGrid(c) {
  if (!c || typeof c.x !== 'number' || typeof c.y !== 'number') { return ''; }
  var cols = ['a', 'b', 'c', 'd', 'e'];
  var rows = ['1', '2', '3', '4', '5'];
  var ci = Math.max(0, Math.min(4, Math.round((c.x - 0.1) / 0.2)));
  var ri = Math.max(0, Math.min(4, Math.round((c.y - 0.1) / 0.2)));
  if (ci === 2 && ri === 2) { return ''; }
  return cols[ci] + rows[ri];
}

export function formatImagetagBlock(item, openDelim, closeDelim) {
  var open = openDelim || 'image###';
  var close = closeDelim || '###';
  var parts = [];
  if (item.size) { parts.push('size: ' + item.size); }
  if (item.preset) { parts.push('preset: ' + item.preset); }
  if (Array.isArray(item.characters) && item.characters.length) {
    var sceneLine = 'Scene Composition: ' + (item.scene || '');
    parts.push(sceneLine);
    for (var i = 0; i < item.characters.length; i++) {
      var ch = item.characters[i];
      var grid = ppCoordToGrid(ch.center);
      var cParts = [ch.name || '', ch.clothing || '', ch.prompt || ''].filter(Boolean).join(', ');
      parts.push('Character ' + (i + 1) + ' Prompt: ' + cParts + (grid ? ' |centers:' + grid : ''));
      if (ch.uc) { parts.push('Character ' + (i + 1) + ' UC: ' + ch.uc); }
    }
    if (item.negative) { parts.push('Negative prompt: ' + item.negative); }
    return open + parts.join('; ') + ';' + close;
  }
  var single = [item.size ? 'size: ' + item.size : '', item.scene || ''].filter(Boolean).join(', ');
  if (item.negative) { single += '\nNegative prompt: ' + item.negative; }
  return open + single + close;
}

/* 兜底模式：把 imagetags 按 anchor.quote / anchor.p 直接插回消息原文 */
export function insertImagetagsIntoText(text, items, openDelim, closeDelim) {
  var src = String(text || '');
  if (!Array.isArray(items) || !items.length) { return src; }
  var paras = src.split(/\n{2,}/);
  var inserts = {};
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var block = formatImagetagBlock(it, openDelim, closeDelim);
    var target = -1;
    if (it.anchor && it.anchor.quote) {
      for (var j = 0; j < paras.length; j++) {
        if (paras[j].indexOf(it.anchor.quote) >= 0) { target = j; break; }
      }
    }
    if (target < 0 && it.anchor && it.anchor.p >= 1) {
      target = Math.min(paras.length - 1, it.anchor.p - 1);
    }
    if (target < 0) { target = paras.length - 1; }
    if (!inserts[target]) { inserts[target] = []; }
    inserts[target].push(block);
  }
  var out = [];
  for (var k = 0; k < paras.length; k++) {
    out.push(paras[k]);
    if (inserts[k]) {
      for (var m = 0; m < inserts[k].length; m++) { out.push(inserts[k][m]); }
    }
  }
  return out.join('\n\n');
}
