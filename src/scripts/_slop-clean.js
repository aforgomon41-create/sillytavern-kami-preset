/* ============================================================================
 * 卡密预设 · 清八股（纯逻辑，构建期内联进 40-预设设置.js）
 * ----------------------------------------------------------------------------
 * 干什么：按用户自定义的「纯文本禁词 → 替换词列表」直接清洗原始正文。
 *   命中时从对应替换词列表随机挑一项（列表 ≥ 2 项时尽量不连重），单遍扫描不二次误伤，
 *   并严格跳过思维链、行动选项、摘要、HTML/XML 标签与美化卡片，避免破坏结构。
 * ========================================================================== */

export var SLOP_EXAMPLE_RULES = [
  { id: 'ex-1', enabled: true, target: '受惊的小兽', replacements: ['受了惊', '缩了缩肩', '往后退了半步'] },
  { id: 'ex-2', enabled: true, target: '像手术刀般精准', replacements: ['直截了当', '一眼看穿', '分毫不差'] },
  { id: 'ex-3', enabled: true, target: '指节因用力而泛白', replacements: ['手指攥紧', '用力握紧', '手背绷紧'] }
];

export function parseSlopReplacements(raw) {
  var list = Array.isArray(raw)
    ? raw
    : String(raw == null ? '' : raw).split(/[\r\n,，、/|｜]+/);
  var out = [], seen = {}, i;
  for (i = 0; i < list.length; i++) {
    var s = String(list[i] == null ? '' : list[i]).trim();
    if (!s || seen[s]) { continue; }
    seen[s] = true;
    out.push(s);
  }
  return out;
}

export function formatSlopReplacements(list) {
  if (!Array.isArray(list)) { return ''; }
  var out = [], i;
  for (i = 0; i < list.length; i++) {
    var s = String(list[i] == null ? '' : list[i]).trim();
    if (s) { out.push(s); }
  }
  return out.join(' / ');
}

export function normalizeSlopRules(raw) {
  if (!Array.isArray(raw)) { return []; }
  var out = [], i, seq = 1;
  for (i = 0; i < raw.length; i++) {
    var r = raw[i];
    if (!r || typeof r !== 'object') { continue; }
    var target = String(r.target == null ? '' : r.target).trim();
    if (!target) { continue; }
    var id = String(r.id == null ? '' : r.id).trim() || ('slop-' + (seq++));
    var reps = parseSlopReplacements(r.replacements);
    out.push({ id: id, enabled: r.enabled !== false, target: target, replacements: reps });
  }
  return out;
}

function isIdentChar(ch) {
  var c = ch ? ch.charCodeAt(0) : 0;
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 45;
}

function findTagClose(text, from) {
  var quote = '';
  for (var i = from + 1; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quote) {
      if (ch === quote) { quote = ''; }
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '>') { return i; }
  }
  return -1;
}

function findCloseTag(text, lower, tag, from) {
  var needle = '</' + tag;
  var pos = from;
  for (;;) {
    var at = lower.indexOf(needle, pos);
    if (at < 0) { return -1; }
    var after = at + needle.length;
    var next = after < lower.length ? lower.charAt(after) : '';
    if (next === '>' || next === ' ' || next === '\t' || next === '\n' || next === '\r') {
      var gt = lower.indexOf('>', after);
      if (gt >= 0) { return gt + 1; }
    }
    pos = at + 2;
  }
}

function findContentSpans(text, lower) {
  var spans = [], pos = 0;
  var skipOuter = {
    think: 1, thought: 1, thinking: 1, nyaruko_think: 1,
    options: 1, summary: 1, kami_vars: 1, kami_vars_mutual: 1, char_setting: 1, character_archive: 1,
    medium: 1, medium_content: 1, details: 1, style: 1, script: 1
  };
  while (pos < text.length) {
    if (lower.slice(pos, pos + 4) === '<!--') {
      var ce = lower.indexOf('-->', pos + 4);
      pos = ce < 0 ? text.length : ce + 3;
      continue;
    }
    var lt = text.indexOf('<', pos);
    if (lt < 0) { break; }
    if (lower.slice(lt, lt + 4) === '<!--') {
      var ce2 = lower.indexOf('-->', lt + 4);
      pos = ce2 < 0 ? text.length : ce2 + 3;
      continue;
    }
    var gt = findTagClose(text, lt);
    if (gt < 0) { break; }
    var rawInner = lower.slice(lt + 1, gt).trim();
    var closing = rawInner.charAt(0) === '/';
    var body = closing ? rawInner.slice(1).trim() : rawInner;
    var endName = 0;
    while (endName < body.length && isIdentChar(body.charAt(endName))) { endName++; }
    var tagName = body.slice(0, endName);
    var selfClose = !closing && rawInner.charAt(rawInner.length - 1) === '/';
    if (!closing && !selfClose && tagName === 'content') {
      var closeAt = findCloseTag(text, lower, 'content', gt + 1);
      if (closeAt > gt) {
        var endTagOpen = lower.lastIndexOf('</', closeAt - 1);
        spans.push([gt + 1, endTagOpen >= gt + 1 ? endTagOpen : closeAt]);
        pos = closeAt;
        continue;
      }
    }
    if (!closing && !selfClose && skipOuter[tagName]) {
      var skipEnd = findCloseTag(text, lower, tagName, gt + 1);
      if (skipEnd > gt) { pos = skipEnd; continue; }
    }
    pos = gt + 1;
  }
  return spans;
}

function splitEditableSegments(slice, lowerSlice, offset) {
  var skipBlocks = {
    think: 1, thought: 1, thinking: 1, nyaruko_think: 1,
    options: 1, summary: 1, kami_vars: 1, kami_vars_mutual: 1, char_setting: 1, character_archive: 1,
    medium: 1, medium_content: 1, details: 1, style: 1, script: 1,
    pre: 1, code: 1
  };
  var out = [];
  var pos = 0, textStart = 0;
  function flush(end) {
    if (end > textStart) { out.push([offset + textStart, offset + end]); }
  }
  while (pos < slice.length) {
    var lt = slice.indexOf('<', pos);
    var tick = slice.indexOf('```', pos);
    var hasTick = tick >= 0 && (lt < 0 || tick < lt);
    if (hasTick) {
      var tickEnd = slice.indexOf('```', tick + 3);
      if (tickEnd >= 0) {
        flush(tick);
        pos = tickEnd + 3;
        textStart = pos;
        continue;
      }
    }
    if (lt < 0) { break; }
    if (lowerSlice.slice(lt, lt + 4) === '<!--') {
      var ce = lowerSlice.indexOf('-->', lt + 4);
      flush(lt);
      pos = ce < 0 ? slice.length : ce + 3;
      textStart = pos;
      continue;
    }
    var gt = findTagClose(slice, lt);
    if (gt < 0) { pos = lt + 1; continue; }
    var rawInner = lowerSlice.slice(lt + 1, gt).trim();
    var closing = rawInner.charAt(0) === '/';
    var body = closing ? rawInner.slice(1).trim() : rawInner;
    var endName = 0;
    while (endName < body.length && isIdentChar(body.charAt(endName))) { endName++; }
    var tagName = body.slice(0, endName);
    var selfClose = !closing && rawInner.charAt(rawInner.length - 1) === '/';
    if (!tagName) { pos = lt + 1; continue; }
    flush(lt);
    if (!closing && !selfClose && skipBlocks[tagName]) {
      var blockEnd = findCloseTag(slice, lowerSlice, tagName, gt + 1);
      pos = blockEnd > gt ? blockEnd : (gt + 1);
    } else {
      pos = gt + 1;
    }
    textStart = pos;
  }
  flush(slice.length);
  return out;
}

export function cleanSlopText(text, rules, opts) {
  var src = String(text == null ? '' : text);
  var norm = normalizeSlopRules(rules).filter(function (r) { return r.enabled; });
  if (!src || !norm.length) {
    return { changed: false, text: src, total: 0, hits: [] };
  }
  // 长词优先；等长保持规则表原顺序
  var active = norm.map(function (r, idx) {
    return { idx: idx, target: r.target, replacements: r.replacements, lastPick: -1, count: 0 };
  });
  active.sort(function (a, b) {
    return (b.target.length - a.target.length) || (a.idx - b.idx);
  });

  var rand = (opts && typeof opts.rand === 'function') ? opts.rand : Math.random;
  function pickReplacement(rule) {
    var list = rule.replacements;
    if (!list || !list.length) { return ''; }
    if (list.length === 1) { return list[0]; }
    var cands = [], i;
    for (i = 0; i < list.length; i++) {
      if (i !== rule.lastPick) { cands.push(i); }
    }
    if (!cands.length) { cands.push(0); }
    var v = Number(rand());
    if (!isFinite(v) || v < 0) { v = 0; }
    if (v >= 1) { v = 0.999999; }
    var pick = cands[Math.floor(v * cands.length)];
    rule.lastPick = pick;
    return list[pick];
  }

  var lower = src.toLowerCase();
  var contentSpans = findContentSpans(src, lower);
  var outerSpans = contentSpans.length ? contentSpans : [[0, src.length]];
  var editable = [], si;
  for (si = 0; si < outerSpans.length; si++) {
    var sp = outerSpans[si];
    var sub = src.slice(sp[0], sp[1]);
    var subLow = lower.slice(sp[0], sp[1]);
    var segs = splitEditableSegments(sub, subLow, sp[0]);
    for (var gi = 0; gi < segs.length; gi++) { editable.push(segs[gi]); }
  }

  var chunks = [], cursor = 0, total = 0;
  for (var ei = 0; ei < editable.length; ei++) {
    var seg = editable[ei];
    var a = seg[0], b = seg[1];
    if (a > cursor) { chunks.push(src.slice(cursor, a)); }
    var pos = a;
    while (pos < b) {
      var bestPos = -1, bestRule = null, ri;
      for (ri = 0; ri < active.length; ri++) {
        var r = active[ri];
        var at = src.indexOf(r.target, pos);
        if (at < 0 || at + r.target.length > b) { continue; }
        if (bestPos < 0 || at < bestPos || (at === bestPos && r.target.length > bestRule.target.length)) {
          bestPos = at;
          bestRule = r;
        }
      }
      if (!bestRule) { break; }
      if (bestPos > pos) { chunks.push(src.slice(pos, bestPos)); }
      chunks.push(pickReplacement(bestRule));
      bestRule.count++;
      total++;
      pos = bestPos + bestRule.target.length;
    }
    if (pos < b) { chunks.push(src.slice(pos, b)); }
    cursor = b;
  }
  if (cursor < src.length) { chunks.push(src.slice(cursor)); }

  var out = total > 0 ? chunks.join('') : src;
  var hits = [];
  for (var hi = 0; hi < norm.length; hi++) {
    var matched = active.find(function (x) { return x.idx === hi; });
    if (matched && matched.count > 0) { hits.push({ target: matched.target, count: matched.count }); }
  }
  return { changed: out !== src, text: out, total: total, hits: hits };
}
