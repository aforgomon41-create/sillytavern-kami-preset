/* SOLVE 声明式结构编译器 + 卡密合并版官方数据结构（kami-official-v1 · Schema v6）。
 * 零外部依赖，行首 export，供构建期内联与 Node 离线单测共用。
 * 复用页面上 kernel.min.js 内置的 Zod v4 (kernel.engine.z) 与 EntityGraph，零额外依赖。
 * 6 大顶层模块（关闭/直出/二次处理）：scene / characters(+rp/assets/nsfw 子开关) / threads(卡密原生剧情线) / map / world / illustration。
 * 不含 BGM、不含外部 imagePrompt/配图模块、不含悬浮概览条依赖。 */

var SS_TYPES = { object: 1, record: 1, array: 1, string: 1, int: 1, number: 1, bool: 1, enum: 1, ladder: 1, ref: 1, refs: 1, oneOf: 1, any: 1 };
var SS_SPOILERS = { public: 1, spoiler: 1, hidden: 1 };
var SS_KNOWN = {
  type: 1, label: 1, desc: 1, hint: 1, fields: 1, of: 1, variants: 1, entity: 1, keys: 1, uniqueBy: 1,
  sections: 1, values: 1, to: 1, onDelete: 1, min: 1, max: 1, maxDelta: 1, required: 1, optional: 1,
  nullable: 1, default: 1, module: 1, list: 1, computed: 1, stamp: 1, spoiler: 1, as: 1,
  readonly: 1, internal: 1, edit: 1, actions: 1, reveal: 1, create: 1
};
var SS_FORBIDDEN_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };

function ssFail(code, message, pointer) {
  var err = new Error(message);
  err.code = code;
  if (pointer !== undefined) { err.pointer = pointer; }
  throw err;
}
function ssSafeKey(k) {
  if (typeof k !== 'string' || SS_FORBIDDEN_KEYS[k]) { ssFail('STRUCTURE_INVALID', '非法字段名：' + String(k)); }
}
function ssClone(v) {
  if (v === undefined || v === null || typeof v !== 'object') { return v; }
  return JSON.parse(JSON.stringify(v));
}
function ssProblem(path, msg) { ssFail('STRUCTURE_INVALID', (path || '(根)') + '：' + msg, path); }

function ssBuild(z, interactApi, node, path, out, modules) {
  var at = path.join('.');
  if (!node || typeof node !== 'object' || !SS_TYPES[node.type]) { ssProblem(at, '未知字段类型'); }
  var ks = Object.keys(node);
  for (var i = 0; i < ks.length; i++) {
    if (!SS_KNOWN[ks[i]]) { ssProblem(at, '未知属性：' + ks[i]); }
  }
  if (node.module !== undefined) {
    var mNames = Array.isArray(node.module) ? node.module : [node.module];
    if (!mNames.length) { ssProblem(at, 'module 不能为空数组'); }
    for (var mi = 0; mi < mNames.length; mi++) {
      var mn = mNames[mi];
      if (!modules[mn]) { ssProblem(at, '未声明的模块：' + mn); }
      if (!out.modulePaths[mn]) { out.modulePaths[mn] = []; }
      out.modulePaths[mn].push(at);
    }
    if (!path.length || path[path.length - 1] === '*') { ssProblem(at, '模块只能挂在具名字段上'); }
  }
  if (node.label !== undefined) { out.labels[at] = node.label; }
  if (node.spoiler !== undefined) {
    if (!SS_SPOILERS[node.spoiler]) { ssProblem(at, '剧透等级只能是 public/spoiler/hidden'); }
    out.spoiler[at] = node.spoiler;
  }
  if (node.as !== undefined) { out.as[at] = node.as; }
  if (node.readonly) { out.readonly.push(at); }
  if (node.internal) { out.internal.push(at); }

  var meta = { type: node.type };
  if (node.desc !== undefined) { meta.desc = node.desc; }
  if (node.hint !== undefined) { meta.hint = node.hint; }
  if (node.values) { meta.values = node.values.slice(); }
  if (node.min !== undefined) { meta.min = node.min; }
  if (node.max !== undefined) { meta.max = node.max; }
  if (node.to !== undefined) { meta.to = ssClone(node.to); }
  if (node.entity !== undefined) { meta.entity = node.entity; }
  if (node.keys !== undefined) { meta.keys = node.keys; }
  if (node.stamp) { meta.stamp = true; }
  if (node.required) { meta.required = true; }
  if (node.nullable) { meta.nullable = true; }
  if (node.sections !== undefined) {
    if (node.type !== 'object' || !Array.isArray(node.sections)) { ssProblem(at, 'sections 只能用于 object'); }
    meta.sections = ssClone(node.sections);
  }
  if (node.create !== undefined) {
    if (node.type !== 'record' || !node.of || node.of.type !== 'object') { ssProblem(at, 'create 只能用于值为对象的 record'); }
    meta.create = ssClone(interactApi.checkCreate(at, node.create, node.of.fields));
  }
  if (node.reveal !== undefined) {
    if (node.type !== 'record' || !node.spoiler) { ssProblem(at, 'reveal 只能用于带剧透等级的 record'); }
    interactApi.checkCond(at, node.reveal);
    meta.reveal = ssClone(node.reveal);
  }
  if (node.edit !== undefined) {
    if (node.type === 'object' || node.type === 'record' || node.type === 'oneOf') {
      ssProblem(at, 'edit 只能用于单个值');
    }
    meta.edit = ssClone(interactApi.checkEdit(at, node.edit, node.type));
  }
  if (node.actions !== undefined) {
    if (node.type !== 'object' && node.type !== 'record' && node.type !== 'array') {
      ssProblem(at, 'actions 只能用于 object / record / array');
    }
    meta.actions = ssClone(interactApi.checkActions(at, node.actions));
  }
  if (path.length) { out.fields[at] = meta; }

  var schema, hasDefault = false, fallback;
  switch (node.type) {
    case 'object': {
      if (!node.fields || typeof node.fields !== 'object') { ssProblem(at, 'object 需要 fields'); }
      var shape = {}, all = true, fks = Object.keys(node.fields);
      for (var fi = 0; fi < fks.length; fi++) {
        var fk = fks[fi];
        ssSafeKey(fk);
        if (!fk || fk.indexOf('.') >= 0 || fk.indexOf('@') >= 0 || fk === '*') { ssProblem(at, '字段名不合法：' + fk); }
        var built = ssBuild(z, interactApi, node.fields[fk], path.concat([fk]), out, modules);
        shape[fk] = built.schema;
        if (!built.hasDefault) { all = false; }
      }
      schema = z.object(shape);
      if (all) { fallback = {}; }
      break;
    }
    case 'record': {
      if (!node.of) { ssProblem(at, 'record 需要 of'); }
      if (node.entity !== undefined) { out.entities.push({ path: at, type: node.entity }); }
      if (node.keys !== undefined) {
        out.refs.push({ path: at, kind: 'record-key', onDelete: 'unset' });
        out.typedRefs.push({ path: at, kind: 'record-key', to: [node.keys] });
      }
      if (node.uniqueBy !== undefined) {
        if (node.keys === undefined) { ssProblem(at, 'uniqueBy 只能用于带 keys 的字典'); }
        ssSafeKey(node.uniqueBy);
        out.uniqueHolds.push({ path: at, flag: node.uniqueBy });
      }
      var recChild = ssBuild(z, interactApi, node.of, path.concat(['*']), out, modules);
      schema = z.record(z.string(), recChild.schema);
      fallback = {};
      break;
    }
    case 'array': {
      if (node.stamp) {
        if (node.of) { ssProblem(at, 'stamp 数组的元素固定为 {round, text}'); }
        out.stamps[at] = { field: 'round', text: 'text' };
        schema = z.array(z.object({ round: z.number().int().min(0), text: z.string() }));
      } else {
        if (!node.of) { ssProblem(at, 'array 需要 of'); }
        schema = z.array(ssBuild(z, interactApi, node.of, path.concat(['*']), out, modules).schema);
      }
      fallback = [];
      break;
    }
    case 'oneOf': {
      if (!Array.isArray(node.variants) || node.variants.length < 2) { ssProblem(at, 'oneOf 需要至少两个 variants'); }
      var seenKinds = {}, builtVars = [];
      for (var vi = 0; vi < node.variants.length; vi++) {
        var variant = node.variants[vi];
        if (!variant || variant.type === 'oneOf' || variant.type === 'ref' || variant.type === 'refs') {
          ssProblem(at, 'oneOf 不支持 ' + (variant && variant.type));
        }
        var kind = (variant.type === 'int' || variant.type === 'number') ? 'number'
          : (variant.type === 'enum' || variant.type === 'ladder') ? 'string'
          : (variant.type === 'record' ? 'object' : variant.type);
        if (seenKinds[kind]) { ssProblem(at, 'oneOf 的各种形式必须是不同的 JSON 类型'); }
        seenKinds[kind] = 1;
        var vCopy = Object.assign({}, variant, { label: variant.label !== undefined ? variant.label : node.label });
        builtVars.push(ssBuild(z, interactApi, vCopy, path, out, modules).schema);
      }
      schema = z.union(builtVars);
      meta.variants = node.variants.map(function (v) { return v.type; });
      if (path.length) { out.fields[at] = meta; }
      if (node.label !== undefined) { out.labels[at] = node.label; }
      fallback = undefined;
      break;
    }
    case 'any': schema = z.any(); fallback = undefined; break;
    case 'string': schema = z.string(); fallback = ''; break;
    case 'bool': schema = z.boolean(); fallback = false; break;
    case 'int':
    case 'number': {
      var n = z.number();
      if (node.type === 'int') { n = n.int(); }
      if (node.min !== undefined) { n = n.min(node.min); }
      if (node.max !== undefined) { n = n.max(node.max); }
      schema = n;
      var lo = node.min !== undefined ? node.min : -Infinity;
      var hi = node.max !== undefined ? node.max : Infinity;
      fallback = Math.min(hi, Math.max(lo, 0));
      if (node.maxDelta !== undefined) {
        if (!(node.maxDelta > 0)) { ssProblem(at, 'maxDelta 必须为正数'); }
        out.numeric[at] = { maxDelta: node.maxDelta };
      }
      if (Array.isArray(node.computed)) {
        for (var ci = 0; ci < node.computed.length; ci++) {
          var rule = node.computed[ci];
          if (out.computed[at]) { ssProblem(at, '同一字段只支持一个计算值'); }
          out.computed[at] = { label: rule.label, formula: rule.formula };
        }
      }
      break;
    }
    case 'enum':
    case 'ladder': {
      if (!Array.isArray(node.values) || !node.values.length) { ssProblem(at, node.type + ' 需要非空字符串 values'); }
      schema = z.enum(node.values.slice());
      fallback = node.values[0];
      break;
    }
    case 'ref':
    case 'refs': {
      var targets = node.to === undefined ? [] : (Array.isArray(node.to) ? node.to.slice() : [node.to]);
      if (!targets.length) { ssProblem(at, node.type + ' 需要 to（目标实体类型）'); }
      if (node.type === 'ref') {
        var onDel = node.onDelete || (node.nullable ? 'null' : (node.optional ? 'unset' : 'restrict'));
        out.refs.push({ path: at, kind: 'single', onDelete: onDel });
        out.typedRefs.push({ path: at, kind: 'single', to: targets });
        schema = z.string();
        fallback = undefined;
      } else {
        out.refs.push({ path: at, kind: 'array', onDelete: node.onDelete || 'remove' });
        out.typedRefs.push({ path: at, kind: 'array', to: targets });
        schema = z.array(z.string());
        fallback = [];
      }
      break;
    }
  }
  if (node.list) {
    out.lists[at] = { max: node.list.max, warn: node.list.warn };
    if (node.label) { out.lists[at].label = node.label; }
  }
  if (node.nullable) { schema = schema.nullable(); fallback = null; }
  function withDefault(val) {
    if (val !== null && typeof val === 'object') {
      return typeof schema.prefault === 'function' ? schema.prefault(ssClone(val)) : schema.default(ssClone(val));
    }
    return schema.default(ssClone(val));
  }
  if (node.default !== undefined) { return { schema: withDefault(node.default), hasDefault: true }; }
  if (node.optional) { return { schema: schema.optional(), hasDefault: true }; }
  if (node.required || fallback === undefined) { return { schema: schema, hasDefault: false }; }
  return { schema: withDefault(fallback), hasDefault: true };
}

export function compileStructure(description, deps) {
  if (!description || typeof description !== 'object') { ssFail('STRUCTURE_INVALID', '结构描述必须是对象'); }
  if (!description.id || !description.version) { ssFail('STRUCTURE_INVALID', '结构描述需要 id 与 version'); }
  var z = deps && deps.z;
  var EntityGraph = deps && deps.EntityGraph;
  if (!z) { ssFail('STRUCTURE_INVALID', 'compileStructure 缺少 Zod 实例'); }
  var interactApi = (deps && deps.interact) || {
    checkCond: typeof checkCond === 'function' ? checkCond : function () { },
    checkEdit: typeof checkEdit === 'function' ? checkEdit : function (a, e) { return e === true ? {} : e; },
    checkCreate: typeof checkCreate === 'function' ? checkCreate : function (a, c) { return c; },
    checkActions: typeof checkActions === 'function' ? checkActions : function (a, ac) { return ac; }
  };
  var modMap = {};
  var declared = description.modules || {};
  var dKeys = Object.keys(declared);
  for (var di = 0; di < dKeys.length; di++) { modMap[dKeys[di]] = 1; }
  var out = {
    entities: [], refs: [], typedRefs: [], uniqueHolds: [], modulePaths: {},
    numeric: {}, lists: {}, computed: {}, stamps: {}, readonly: [], internal: [],
    labels: {}, spoiler: {}, as: {}, fields: {}
  };
  var root = ssBuild(z, interactApi, { type: 'object', fields: description.fields }, [], out, modMap);
  var moduleSpecs = {};
  for (var m = 0; m < dKeys.length; m++) {
    var name = dKeys[m], spec = declared[name];
    ssSafeKey(name);
    var ms = { paths: out.modulePaths[name] || [] };
    if (spec.enabled !== undefined) { ms.enabled = spec.enabled; }
    if (spec.parent) { ms.parent = spec.parent; }
    if (spec.guide) { ms.guide = spec.guide; }
    if (spec.label) { ms.label = spec.label; }
    if (spec.exclusive) { ms.exclusive = spec.exclusive; }
    moduleSpecs[name] = ms;
  }
  var groups = {};
  for (var gm = 0; gm < dKeys.length; gm++) {
    var gName = dKeys[gm];
    if (moduleSpecs[gName].exclusive) {
      var ex = moduleSpecs[gName].exclusive;
      if (!groups[ex]) { groups[ex] = []; }
      groups[ex].push(gName);
    }
  }
  var exKeys = Object.keys(groups);
  for (var ei = 0; ei < exKeys.length; ei++) {
    var mems = groups[exKeys[ei]];
    var onCount = 0;
    for (var mj = 0; mj < mems.length; mj++) {
      if (moduleSpecs[mems[mj]].enabled !== false) { onCount++; }
    }
    if (onCount > 1) { ssFail('STRUCTURE_INVALID', '互斥组 ' + exKeys[ei] + ' 初始只能开启一个成员'); }
  }
  var typedRefs = out.typedRefs;
  var display = Object.assign({}, ssClone(description.display || {}), {
    labels: out.labels,
    spoiler: out.spoiler,
    as: out.as,
    fields: out.fields
  });
  if (description.label) { display.title = description.label; }
  var def = {
    id: description.id,
    version: description.version,
    schema: root.schema,
    initialData: ssClone(description.initialData || {}),
    display: display,
    runtimeBindings: {
      build: 'structure:' + description.id + '@' + description.version,
      dependencies: Object.assign({ typedRefs: typedRefs.length ? 'v1' : 'none' }, typedRefs.length ? { refTargets: typedRefs } : {})
    }
  };
  if (description.label) { def.label = description.label; }
  if (out.entities.length) { def.entities = out.entities; }
  if (out.refs.length) { def.refs = out.refs; }
  if (Object.keys(moduleSpecs).length) { def.modules = moduleSpecs; }
  if (Object.keys(out.numeric).length) { def.numeric = out.numeric; }
  if (out.readonly.length) { def.readonly = out.readonly; }
  if (out.internal.length) { def.internal = out.internal; }
  if (description.guide) { def.guide = description.guide; }
  if (Array.isArray(description.guides) && description.guides.length) { def.guides = ssClone(description.guides); }
  if (description.round) { def.round = description.round; }
  if (Object.keys(out.stamps).length) { def.stamps = out.stamps; }
  if (Object.keys(out.lists).length) { def.lists = out.lists; }
  if (Object.keys(out.computed).length) { def.computed = out.computed; }
  if (Array.isArray(description.projection) && description.projection.length) { def.projection = ssClone(description.projection); }
  if (description.groups) { def.groups = ssClone(description.groups); }
  if (out.uniqueHolds.length) { def.uniqueHolds = out.uniqueHolds; }
  if (description.prefabs && Object.keys(description.prefabs).length) { def.prefabs = ssClone(description.prefabs); }
  if (description.templates && Object.keys(description.templates).length) { def.templates = ssClone(description.templates); }
  if (typedRefs.length && typeof EntityGraph === 'function') {
    def.validateState = function (state) {
      var graph = new EntityGraph(def, state);
      graph.refs.forEach(function (ref) {
        var rule = null;
        for (var ri = 0; ri < typedRefs.length; ri++) {
          if (typedRefs[ri].kind === ref.spec.kind && typedRefs[ri].path === ref.spec.path) { rule = typedRefs[ri]; break; }
        }
        if (!rule) { return; }
        var ent = graph.entities.get(ref.target);
        if (ent && rule.to.indexOf(ent.type) < 0) {
          ssFail('REF_TARGET_TYPE', '引用 ' + ref.target + ' 的类型是 ' + ent.type + '，此处需要 ' + rule.to.join('/'), ref.pointer);
        }
      });
    };
  }
  return def;
}

/* ── 卡密合并版官方数据结构（kami-official-v1 · Schema v6） ── */
function ssText(label, extra) { return Object.assign({ type: 'string', label: label }, extra || {}); }
function ssAttr(label, extra) { return Object.assign({ type: 'int', label: label, nullable: true }, extra || {}); }
function ssLadder(label, values) { return { type: 'ladder', label: label, values: values, nullable: true }; }
var SS_FATE = ['F', 'F+', 'E', 'E+', 'D', 'D+', 'C', 'C+', 'B', 'B+', 'A', 'A+', 'S', 'S+', 'EX'];
var SS_FU = ['弱', '普通', '优秀', '卓越'];
function ssWod(label) { return ssAttr(label, { min: 0, computed: [{ label: '超凡', formula: 'wodTranscend' }] }); }
function ssDnd(label) { return ssAttr(label, { min: 0, max: 30, computed: [{ label: '调整', formula: 'dndModifier' }] }); }
function ssFate(label) { return ssLadder(label, SS_FATE); }
function ssFu(label) { return ssLadder(label, SS_FU); }
function ssCoc(label) { return ssAttr(label, { min: 0 }); }
function ssCocPool(label, formula, hint) {
  return { type: 'int', label: label, nullable: true, min: 0, hint: hint, computed: [{ label: '上限', formula: formula }] };
}
function ssCocMod(label, hint) { return { type: 'int', label: label, optional: true, as: 'modifier', hint: hint }; }
function ssMedia(label) { return { type: 'string', label: label, optional: true, as: 'image', readonly: true, internal: true }; }
function ssGauge() { return { type: 'object', fields: { value: { type: 'number', label: '当前' }, max: { type: 'number', label: '上限', min: 0, default: 100 } } }; }

export var KAMI_OFFICIAL_LISTS = {
  tags: { max: 16, warn: 12 },
  labels: { max: 10, warn: 8 },
  promises: { max: 12, warn: 9 },
  plan: { max: 12, warn: 9 },
  events: { max: 20, warn: 16 },
  threads: { max: 30, warn: 20 },
  threadLog: { max: 30, warn: 24 },
  lore: { max: 80, warn: 64 }
};

var SS_MINE = { owner: 'user' };
var SS_PLAYER_LORE = { when: { source: '玩家' }, narrate: '玩家修改了设定「{title}」的{label}：{value}' };

var SS_ITEM_ACTIONS = {
  equip: { label: ['装备', '卸下'], toggle: 'equipped', owner: 'user', when: { type: '装备', count: { gt: 0 } }, narrate: ['{holder}装备了{name}', '{holder}卸下了{name}'] },
  use: {
    label: '使用', owner: 'user', when: { type: '消耗', count: { gt: 0 } }, narrate: '{holder}使用了{name}',
    ops: [{ $if: { count: { gt: 1 } }, then: [{ $inc: { '{self}.count': -1 } }], else: [
      { $if: { stored: { empty: true } }, then: [{ $unset: '{self}' }], else: [{ $set: { '{self}.count': 0 } }] }
    ] }]
  },
  give: {
    label: '交给…', owner: 'user', when: { count: { gt: 0 } }, narrate: '{holder}把{name}×{n}交给了{to.name}',
    ask: {
      to: { label: '交给谁', pick: 'characters', within: 'meta.present', not: '{holderId}' },
      n: { label: '数量', number: { min: 1, max: '{count}', default: 1 }, when: { count: { gt: 1 }, unique: { ne: true } } }
    },
    ops: [{
      $if: { unique: true }, then: [{ $move: { '{self}': 'characters.{to}.items.{id}' } }], else: [
        { $transfer: { '{self}.count': { 'characters.{to}.items.{id}.count': '{n}' } } },
        { $if: { count: { lte: '{n}' }, stored: { empty: true } }, then: [{ $unset: '{self}' }] }
      ]
    }]
  },
  deposit: {
    label: '存入…', owner: 'user', module: 'buildings', when: { count: { gt: 0 } }, narrate: '{holder}把{name}×{n}存进了{at.name}',
    ask: {
      at: { label: '存到哪里', pick: 'buildings', filter: [{ owner: '{holderId}' }, { vault: true }] },
      n: { label: '数量', number: { min: 1, max: '{count}', default: '{count}' }, when: { count: { gt: 1 } } }
    },
    ops: [
      { $transfer: { '{self}.count': { '{self}.stored.{at}': '{n}' } } },
      { $if: { count: { lte: '{n}' }, equipped: true }, then: [{ $set: { '{self}.equipped': false } }] }
    ]
  },
  withdraw: {
    label: '取出…', owner: 'user', module: 'buildings', when: { stored: { empty: false } }, narrate: '{holder}从{from.name}取出了{name}×{n}',
    ask: {
      from: { label: '从哪里取', pick: '{self}.stored' },
      n: { label: '数量', number: { min: 1, max: '{from.value}', default: '{from.value}' } }
    },
    ops: [
      { $transfer: { '{self}.stored.{from}': { '{self}.count': '{n}' } } },
      { $if: { '@{self}.stored.{from}': { lte: '{n}' } }, then: [{ $unset: '{self}.stored.{from}' }] }
    ]
  },
  drop: {
    label: '丢弃', owner: 'user', tone: 'danger', when: { count: { gt: 0 } }, confirm: '丢弃身上的{name}？', narrate: '{holder}丢弃了{name}',
    ops: [{ $if: { stored: { empty: true } }, then: [{ $unset: '{self}' }], else: [{ $set: { '{self}.count': 0, '{self}.equipped': false } }] }]
  }
};

var SS_ABILITY_ACTIONS = {
  use: {
    label: '使用', owner: 'user', when: { kind: '技能' }, ops: [], narrate: '{holder}使用{name}：{how}',
    ask: { how: { label: '怎么用、对谁用', text: { placeholder: '例如：对门口的狂信徒使用', optional: true } } }
  },
  train: {
    label: '锻炼', owner: 'user', ops: [], narrate: '{holder}花时间锻炼{name}：{how}',
    ask: { how: { label: '怎么锻炼', text: { placeholder: '例如：在后院对着木桩练习一下午', optional: true } } }
  },
  develop: {
    label: '开发', owner: 'user', ops: [], narrate: '{holder}尝试开发{name}的新用法：{idea}',
    ask: { idea: { label: '想开发什么', text: { placeholder: '例如：把盾击和冲锋结合起来' } } }
  }
};

var SS_LORE_ACTIONS = {
  retract: {
    label: '撤回', when: { source: '玩家' }, tone: 'danger', confirm: '撤回设定「{title}」？',
    narrate: '玩家撤回了设定「{title}」，此后不再成立',
    ops: [{ $deleteEntity: ['@{id}'] }]
  }
};

var SS_PLACE_ACTIONS = {
  go: {
    label: '前往这里', module: 'map',
    when: { '@meta.location': { ne: '{id}' }, discovered: { ne: false } },
    narrate: '{user}前往{name}',
    ops: [{ $set: { 'meta.location': '{id}', 'meta.place': '{name}' } }]
  }
};

var SS_ATTR_KEYS = ['attributes_dnd', 'attributes_wod', 'attributes_fate', 'attributes_fu', 'attributes_coc'];
var SS_DRIVE_KEYS = ['longGoal', 'shortGoal', 'thoughts', 'plan'];
var SS_GOAL_GROUPS = [{ label: '目标', paths: ['longGoal', 'shortGoal'] }];

var SS_STR_LIST = { type: 'array', of: { type: 'string' } };
function ssFlex(label, extra) {
  return Object.assign({ type: 'oneOf', label: label, variants: [{ type: 'string' }, { type: 'number' }], default: '' }, extra || {});
}
var SS_SCENE_FLOOR_SCHEMA = {
  type: 'object',
  fields: {
    calendar: ssText('历法', { default: '' }),
    year: ssFlex('年'),
    month: ssFlex('月'),
    day: ssFlex('日'),
    weekday: ssText('星期', { default: '' }),
    festival: ssText('节日', { default: '' }),
    hour: ssFlex('时'),
    minute: ssFlex('分'),
    region: ssText('区域', { default: '' }),
    place: ssText('地点', { default: '' }),
    weather: ssText('天气', { default: '' }),
    temperature: ssFlex('温度'),
    mood: ssText('情绪', { default: '' }),
    locationId: { type: 'string', nullable: true, default: null }
  }
};

export var KAMI_OFFICIAL_STRUCTURE = {
  id: 'kami-official-v1',
  version: '1.0.0',
  label: '卡密预设 · 变量系统',
  round: 'meta.round',
  fields: {
    meta: {
      type: 'object', label: '当前状态', fields: {
        round: { type: 'int', label: '轮次', min: 0 },
        time: {
          type: 'object', label: '时间', module: 'scene', as: 'datetime',
          hint: '与场景时计字段一致：calendar 历法 / year 年 / month 月 / day 日 / weekday 星期 / festival 节日 / hour 时 / minute 分；推进时间时用 $set 整体写入或按子字段更新',
          fields: {
            calendar: ssText('历法', { default: '' }),
            year: ssFlex('年'),
            month: ssFlex('月'),
            day: ssFlex('日'),
            weekday: ssText('星期', { default: '' }),
            festival: ssText('节日', { default: '' }),
            hour: ssFlex('时'),
            minute: ssFlex('分')
          }
        },
        location: { type: 'ref', label: '地点', to: 'place', nullable: true, hint: '主角所在的地点实体 ID' },
        region: ssText('区域', { module: 'scene', default: '', hint: '当前所在大区名（与场景时计一致）' }),
        place: ssText('地点名', { module: 'scene', default: '', hint: '当前地点名称（与场景时计一致；若已关联 meta.location 会自动优先显示实体名）' }),
        weather: ssText('天气', { module: 'scene', default: '晴', hint: '常用：晴/多云/阴/雾/灵雾/霾/沙尘/小雨/中雨/暴雨/雷雨/小雪/大雪/暴雪/冰雹/霜晶/冷息/大风/强风/台风/热浪/极光/流星/血月；特殊写「其他：现象名」' }),
        temperature: ssFlex('温度', { module: 'scene', hint: '整数摄氏度数字或留空' }),
        present: { type: 'refs', label: '在场角色', to: 'character', hint: '当前场景里的角色（含用户角色），登场离场时更新' },
        mood: { type: 'enum', label: '场景情绪', module: 'scene', values: ['日常', '紧张', '战斗', '悲伤', '浪漫', '神秘', '欢快', '恐怖'], hint: '当前场景的氛围' }
      }
    },
    scene: {
      type: 'object', label: '场景快照', internal: true, readonly: true, fields: {
        floors: { type: 'record', label: '楼层快照', internal: true, readonly: true, of: SS_SCENE_FLOOR_SCHEMA }
      }
    },
    characters: {
      type: 'record', label: '角色', entity: 'character', module: 'characters',
      hint: '有名有姓、会再出场的角色，包括用户角色',
      of: {
        type: 'object', fields: {
          name: ssText('姓名', { required: true }),
          alias: ssText('别称', { optional: true }),
          thumb: ssMedia('缩略图'),
          image: ssMedia('立绘'),
          role: {
            type: 'enum', label: '定位',
            values: ['用户角色', '核心角色', '主要配角', '次要配角', '一次性敌人'],
            default: '次要配角',
            hint: '玩家扮演的角色是「用户角色」；只出场一次的敌人用「一次性敌人」，事件结束后删除；路人与龙套不建'
          },
          origin: ssText('原型', { optional: true, hint: '以模板或预制实体为底新建时，写来源 ID' }),
          age: ssText('年龄'),
          intro: ssText('简介', { as: 'paragraph', edit: SS_MINE, hint: '一两句：身份、来历、性格' }),
          tags: { type: 'array', label: '身份', of: { type: 'string' }, list: KAMI_OFFICIAL_LISTS.tags, as: 'tags', hint: '职业、头衔、种族等短标签' },
          appearance: ssText('外貌', { as: 'paragraph', edit: SS_MINE, hint: '外貌与穿着' }),
          condition: ssText('当前状态', { hint: '此刻的身体与精神状况，一句话' }),
          /* 目标与规划（drives 子开关，默认开启） */
          longGoal: ssText('远期目标', { module: 'drives', spoiler: 'spoiler', edit: SS_MINE, hint: '长远想达成的事' }),
          shortGoal: ssText('近期目标', { module: 'drives', spoiler: 'spoiler', edit: SS_MINE, hint: '眼下要办成的事' }),
          thoughts: ssText('想法', { module: 'drives', spoiler: 'spoiler', edit: SS_MINE, hint: '此刻在想什么' }),
          plan: {
            type: 'array', label: '规划', module: 'drives', spoiler: 'spoiler', list: KAMI_OFFICIAL_LISTS.plan, as: 'checklist', edit: SS_MINE,
            hint: '接下来打算做的事；完成后 done 设为 true 或移除',
            of: {
              type: 'object', fields: {
                text: ssText('内容', { required: true }),
                done: { type: 'bool', label: '完成', edit: { owner: 'user', narrate: ['{holder}完成了规划：{text}', '{holder}的规划「{text}」重新标为未完成'] } }
              }
            }
          },
          /* 社交关系（social 子开关，默认开启） */
          relations: {
            type: 'record', label: '社交', module: 'social', keys: 'character', spoiler: 'spoiler', hint: '本角色对对方的单向看法，键是对方的角色 ID',
            of: {
              type: 'object', fields: {
                affection: { type: 'int', label: '好感度', min: -100, max: 100, maxDelta: 10, as: 'meter-center', spoiler: 'public' },
                labels: { type: 'array', label: '关系', of: { type: 'string' }, list: KAMI_OFFICIAL_LISTS.labels, as: 'tags', hint: '如 青梅竹马、雇主、宿敌' },
                impression: ssText('印象', { hint: '对对方的看法，一句话' }),
                promises: { type: 'array', label: '约定', of: { type: 'string' }, list: KAMI_OFFICIAL_LISTS.promises, hint: '双方之间未了结的约定' },
                keyEvents: { type: 'array', label: '关键事件', stamp: true, list: KAMI_OFFICIAL_LISTS.events, as: 'timeline' }
              }
            }
          },
          /* 角色扮演 (RPG) 子开关 */
          rank: ssText('位阶', { module: 'rp', hint: '依世界观推断的实力层级，如 见习骑士、筑基期' }),
          attributes_dnd: {
            type: 'object', label: 'DND 属性', module: ['rp', 'attr_dnd'],
            sections: [{ label: '身体', keys: ['str', 'dex', 'con'] }, { label: '心智', keys: ['int', 'wis', 'cha'] }],
            fields: { str: ssDnd('力量'), dex: ssDnd('敏捷'), con: ssDnd('体质'), int: ssDnd('智力'), wis: ssDnd('感知'), cha: ssDnd('魅力') }
          },
          attributes_wod: {
            type: 'object', label: 'WOD 属性', module: ['rp', 'attr_wod'],
            sections: [{ label: '身体', keys: ['str', 'dex', 'sta'] }, { label: '心智', keys: ['int', 'wits', 'res'] }, { label: '社交', keys: ['pre', 'man', 'com'] }],
            fields: { str: ssWod('力量'), dex: ssWod('敏捷'), sta: ssWod('耐力'), int: ssWod('智力'), wits: ssWod('感知'), res: ssWod('决心'), pre: ssWod('风度'), man: ssWod('操控'), com: ssWod('沉着') }
          },
          attributes_fate: {
            type: 'object', label: 'FATE 属性', module: ['rp', 'attr_fate'],
            sections: [
              { label: '身体', keys: ['physique', 'athletics', 'melee', 'shoot'] },
              { label: '心智', keys: ['notice', 'investigate', 'lore', 'will'] },
              { label: '社交', keys: ['empathy', 'rapport', 'deceive', 'provoke'] },
              { label: '技艺', keys: ['stealth', 'burglary', 'crafts', 'medicine'] }
            ],
            fields: {
              physique: ssFate('体格'), athletics: ssFate('运动'), melee: ssFate('近战'), shoot: ssFate('射击'),
              notice: ssFate('察觉'), investigate: ssFate('调查'), lore: ssFate('学识'), will: ssFate('意志'),
              empathy: ssFate('共情'), rapport: ssFate('交际'), deceive: ssFate('欺诈'), provoke: ssFate('挑衅'),
              stealth: ssFate('潜行'), burglary: ssFate('盗窃'), crafts: ssFate('工艺'), medicine: ssFate('医术')
            }
          },
          attributes_coc: {
            type: 'object', label: 'COC 属性', module: ['rp', 'attr_coc'],
            sections: [
              { label: '状态', keys: ['hp', 'mp', 'san'] },
              { label: '身体', keys: ['str', 'con', 'siz', 'dex', 'app'] },
              { label: '心智', keys: ['int', 'pow', 'edu', 'luck'] }
            ],
            fields: {
              str: ssCoc('力量'), con: ssCoc('体质'), siz: ssCoc('体型'), dex: ssCoc('敏捷'), app: ssCoc('外貌'),
              int: ssCoc('智力'), pow: ssCoc('意志'), edu: ssCoc('教育'), luck: ssCoc('幸运'),
              hp: ssCocPool('生命', 'cocHpMax', '当前生命；上限由引擎计算'),
              mp: ssCocPool('魔法', 'cocMpMax', '当前魔法；上限由引擎计算'),
              san: ssCocPool('理智', 'cocSanMax', '当前理智；上限由引擎计算'),
              hpMod: ssCocMod('生命上限修正', '剧情改变生命上限时写，平时不写'),
              mpMod: ssCocMod('魔法上限修正', '剧情改变魔法上限时写，平时不写'),
              sanMod: ssCocMod('理智上限修正', '理智上限 = 99 - 克苏鲁神话')
            }
          },
          attributes_fu: {
            type: 'object', label: 'FU 属性', module: ['rp', 'attr_fu'],
            fields: { might: ssFu('力量'), dex: ssFu('敏捷'), insight: ssFu('洞察'), will: ssFu('意志') }
          },
          special: {
            type: 'record', label: '特殊属性', module: 'rp',
            hint: '世界观特有的属性（如 魔力、灵根），键是属性名',
            of: { type: 'oneOf', variants: [{ type: 'string' }, { type: 'number' }, ssGauge()] }
          },
          abilities: {
            type: 'record', label: '能力', module: 'rp', keys: 'ability', as: 'abilities', actions: SS_ABILITY_ACTIONS, spoiler: 'spoiler',
            of: {
              type: 'object', fields: {
                level: { type: 'int', label: '等级', min: 0, optional: true, hint: '生效该能力 levels 中不超过此等级的最高一级' },
                progress: { type: 'int', label: '熟练度', min: 0, max: 100, optional: true, module: 'scale_num', hint: '满 100 等级加一并归零' },
                progressText: ssText('熟练度', { optional: true, module: 'scale_text', hint: '一句熟练度描述' })
              }
            }
          },
          gauges: { type: 'record', label: '量表', module: ['rp', 'scale_num'], as: 'meters', of: ssGauge(), hint: '如 生命、体力、理智' },
          gaugesText: { type: 'record', label: '量表', module: ['rp', 'scale_text'], as: 'meters', of: { type: 'string' }, hint: '一句描述，如 生命：「轻伤渗血」' },
          effects: {
            type: 'record', label: '效果', module: 'rp', as: 'chips', hint: '增益、减益、伤病，结束后移除',
            of: { type: 'object', fields: { desc: ssText('描述'), source: ssText('来源', { optional: true }), until: ssText('持续到', { optional: true }) } }
          },
          /* 背包与资产（独立子开关） */
          items: {
            type: 'record', label: '物品', module: 'assets', keys: 'item', uniqueBy: 'unique', as: 'inventory',
            actions: SS_ITEM_ACTIONS, hint: '键是根节点 items 里的物品 ID，只写本人的数量与状态',
            spoiler: 'spoiler', reveal: { equipped: true },
            of: {
              type: 'object', fields: {
                count: { type: 'int', label: '数量', min: 0, default: 1, hint: '随身携带的数量' },
                equipped: { type: 'bool', label: '已装备' },
                stored: { type: 'record', label: '存放', module: ['assets', 'buildings'], keys: 'building', optional: true, of: { type: 'int', min: 0 }, hint: '存在建筑里的数量，键是建筑 ID' },
                note: ssText('备注', { optional: true })
              }
            }
          },
          /* 亲密域 NSFW（独立子开关） */
          nsfw: {
            type: 'object', label: 'NSFW', module: 'nsfw', fields: {
              libido: ssText('性欲'), experience: ssText('性经验'),
              kinks: { type: 'array', label: '性癖', of: { type: 'string' }, list: KAMI_OFFICIAL_LISTS.tags, as: 'tags' },
              latentKinks: { type: 'array', label: '潜在性癖', of: { type: 'string' }, list: KAMI_OFFICIAL_LISTS.tags, spoiler: 'hidden', as: 'tags' },
              arousal: { type: 'int', label: '当前情欲', min: 0, max: 200 },
              parts: {
                type: 'record', label: '部位', of: {
                  type: 'object', fields: {
                    development: { type: 'int', label: '开发度', min: 0, max: 100, as: 'stage' },
                    sensitivity: { type: 'enum', label: '敏感度', values: ['迟钝', '普通', '敏感', '弱点'], default: '普通' },
                    state: ssText('状态')
                  }
                }
              }
            }
          },
          /* NovelAI 视觉衣柜层（internal，不污染状态栏与非插图提示词） */
          folder: { type: 'string', label: '文件夹', module: 'illustration', internal: true, optional: true },
          visual: {
            type: 'object', label: '视觉标签', module: 'illustration', internal: true, optional: true,
            fields: {
              kind: { type: 'enum', values: ['oc', 'fandom'], default: 'oc' },
              name: ssText('名称', { optional: true }),
              aliases: Object.assign({ optional: true }, SS_STR_LIST),
              nameTag: ssText('角色Tag', { optional: true }),
              copyright: ssText('作品Tag', { optional: true }),
              useDefaultOutfit: { type: 'bool', optional: true },
              base: ssText('基础Tag', { optional: true }),
              wardrobe: ssText('服装Tag', { optional: true }),
              traits: { type: 'record', optional: true, of: SS_STR_LIST },
              activeOutfitId: { type: 'string', nullable: true, optional: true },
              outfitOverride: {
                type: 'object', optional: true, fields: {
                  add: Object.assign({ optional: true }, SS_STR_LIST),
                  remove: Object.assign({ optional: true }, SS_STR_LIST)
                }
              },
              outfits: { type: 'record', optional: true, of: { type: 'string' } },
              defaultUc: { type: 'oneOf', optional: true, variants: [{ type: 'string' }, SS_STR_LIST] }
            }
          }
        }
      }
    },
    /* 卡密原生剧情线（明线 / 暗线 / 平行线） */
    threads: {
      type: 'record', label: '剧情线', entity: 'thread', module: 'threads', list: KAMI_OFFICIAL_LISTS.threads,
      spoiler: 'spoiler', reveal: { visibility: 'known' },
      hint: '跨回合推进的明线/暗线/平行线；建议 t_ 前缀 ID',
      of: {
        type: 'object', fields: {
          title: ssText('标题', { required: true }),
          actor: ssText('推进方', { default: '' }),
          status: { type: 'enum', label: '状态', values: ['active', 'paused', 'resolved', 'failed'], default: 'active' },
          progress: { type: 'int', label: '当前进度', min: 0, maxDelta: 2, default: 0 },
          maxSteps: { type: 'int', label: '总步数', min: 1, default: 4 },
          stage: ssText('当前阶段', { default: '' }),
          trigger: ssText('触发条件', { default: '' }),
          visibility: { type: 'enum', label: '线型', values: ['known', 'hidden', 'parallel'], default: 'known', hint: 'known=明线，hidden=暗线，parallel=视角外平行线' },
          links: { type: 'refs', label: '关联实体', to: ['character', 'place', 'faction', 'lore', 'building'], default: [] },
          log: { type: 'array', label: '剧情线推进日志', stamp: true, list: KAMI_OFFICIAL_LISTS.threadLog, as: 'timeline' }
        }
      }
    },
    /* 地点（核心，meta.location 始终可引用；连通与探索状态归独立 map 模块） */
    places: {
      type: 'record', label: '地点', entity: 'place', actions: SS_PLACE_ACTIONS, hint: '去过或听说过的地点与区域',
      of: {
        type: 'object', fields: {
          name: ssText('地点名', { required: true }),
          kind: { type: 'enum', label: '类别', values: ['区域', '地点'], default: '地点' },
          parent: { type: 'ref', label: '所属区域', to: 'place', nullable: true, hint: '上一级区域，最顶层留 null' },
          links: { type: 'refs', label: '相连', to: 'place', module: 'map', hint: '能直接走到的地点' },
          desc: ssText('描述'),
          truth: ssText('真实描述', { optional: true, spoiler: 'hidden', hint: '表面之下的真相，玩家看不到' }),
          discovered: { type: 'bool', label: '已发现', default: true, module: 'map' },
          thumb: ssMedia('缩略图'),
          image: ssMedia('背景图')
        }
      }
    },
    items: {
      type: 'record', label: '物品', entity: 'item', module: 'assets', hint: '物品本体，每种只建一次；持有记在角色 items 下',
      of: {
        type: 'object', fields: {
          name: ssText('物品名', { required: true }),
          type: { type: 'enum', label: '类型', values: ['装备', '道具', '消耗', '货币', '关键', '杂物', '座驾'], default: '杂物', hint: '钱也是物品，类型为「货币」' },
          unique: { type: 'bool', label: '独一无二', hint: '世上只有一件的东西设 true' },
          thumb: ssMedia('缩略图'),
          image: ssMedia('图片'),
          desc: ssText('描述'),
          truth: ssText('真实描述', { optional: true, spoiler: 'hidden' }),
          condition: ssText('状态', { optional: true })
        }
      }
    },
    abilities: {
      type: 'record', label: '能力', entity: 'ability', module: 'rp', hint: '能力本体，每种只建一次；持有记在角色 abilities 下',
      of: {
        type: 'object', fields: {
          name: ssText('能力名', { required: true }),
          kind: { type: 'enum', label: '类别', values: ['特质', '技能'], default: '技能' },
          desc: ssText('描述'),
          levels: { type: 'record', label: '等级效果', of: { type: 'string' }, as: 'levels', hint: '键是等级数字（"1"、"3"），值是该级效果' },
          truth: ssText('真实描述', { optional: true, spoiler: 'hidden' })
        }
      }
    },
    lore: {
      type: 'record', label: '设定', entity: 'lore', module: 'lore', list: KAMI_OFFICIAL_LISTS.lore,
      hint: '剧情中确立的世界观、历史、规则、秘密与传闻（跨回合进展放 threads 剧情线）',
      spoiler: 'spoiler', reveal: { known: true }, actions: SS_LORE_ACTIONS,
      create: {
        label: '写一条设定', fields: ['title', 'kind', 'content'], set: { source: '玩家', known: true },
        narrate: '玩家确立了设定「{title}」（{kind}）：{content}'
      },
      of: {
        type: 'object', fields: {
          title: ssText('标题', { required: true, edit: SS_PLAYER_LORE }),
          kind: { type: 'enum', label: '类别', values: ['世界观', '历史', '规则', '秘密', '传闻'], default: '世界观', edit: SS_PLAYER_LORE },
          content: ssText('内容', { as: 'paragraph', edit: SS_PLAYER_LORE, hint: '一两句' }),
          truth: ssText('真相', { optional: true, spoiler: 'hidden' }),
          known: { type: 'bool', label: '主角已知', default: true },
          related: { type: 'refs', label: '相关', to: ['character', 'place', 'faction', 'item', 'building', 'thread'], default: [] },
          source: { type: 'enum', label: '来源', values: ['剧情', '玩家'], default: '剧情', hint: '「玩家」条目必须遵守，严禁改写或删除' }
        }
      }
    },
    buildings: {
      type: 'record', label: '建筑', entity: 'building', module: 'buildings', hint: '住宅、商铺、银行、仓库等',
      of: {
        type: 'object', fields: {
          name: ssText('名称', { required: true }),
          kind: { type: 'enum', label: '类别', values: ['住宅', '商铺', '银行', '仓库', '据点', '其他'], default: '住宅' },
          owner: { type: 'ref', label: '产权人', to: ['character', 'faction'], nullable: true },
          place: { type: 'ref', label: '位置', to: 'place', nullable: true },
          vault: { type: 'bool', label: '可寄存', optional: true, hint: '任何人都能寄存（银行、出租仓库）时为 true' },
          thumb: ssMedia('缩略图'),
          image: ssMedia('图片'),
          desc: ssText('描述'),
          truth: ssText('真实描述', { optional: true, spoiler: 'hidden' }),
          developments: { type: 'record', label: '建设', of: { type: 'string' } }
        }
      }
    },
    factions: {
      type: 'record', label: '势力', entity: 'faction', module: 'factions', hint: '只为有分量的组织建实体',
      of: {
        type: 'object', fields: {
          name: ssText('势力名', { required: true }),
          alias: ssText('别称', { optional: true }),
          thumb: ssMedia('徽记'),
          image: ssMedia('图片'),
          tier: { type: 'enum', label: '定位', values: ['霸主统治', '核心大派', '地方霸权', '隐秘结社', '小型流派'], default: '小型流派' },
          leader: { type: 'ref', label: '领袖', to: 'character', nullable: true },
          intro: ssText('概括', { as: 'paragraph' }),
          base: { type: 'ref', label: '根据地', to: 'place', nullable: true },
          territory: { type: 'refs', label: '势力范围', to: 'place', default: [] },
          longGoal: ssText('远期目标', { spoiler: 'spoiler' }),
          shortGoal: ssText('近期目标', { spoiler: 'spoiler' }),
          plan: { type: 'array', label: '规划', of: { type: 'string' }, list: KAMI_OFFICIAL_LISTS.plan, spoiler: 'spoiler' },
          reputation: {
            type: 'record', label: '声望', keys: 'character', spoiler: 'spoiler',
            of: {
              type: 'object', fields: {
                value: { type: 'int', label: '声望值', min: -100, max: 100, maxDelta: 10, as: 'meter-center', spoiler: 'public' },
                title: ssText('称号', { spoiler: 'public' }),
                keyEvents: { type: 'array', label: '关键事件', stamp: true, list: KAMI_OFFICIAL_LISTS.events, as: 'timeline' }
              }
            }
          },
          diplomacy: {
            type: 'record', label: '外交', keys: 'faction', spoiler: 'spoiler',
            of: {
              type: 'object', fields: {
                stance: { type: 'enum', label: '关系', values: ['盟友', '敌对', '冷淡中立', '臣服依附'], default: '冷淡中立', spoiler: 'public' },
                moves: ssText('动向', { spoiler: 'spoiler' })
              }
            }
          }
        }
      }
    },
    /* NovelAI 衣柜与分镜缓存（internal，不污染状态栏与主模型） */
    outfits: {
      type: 'record', label: '衣柜', entity: 'outfit', module: 'illustration', internal: true,
      of: {
        type: 'object', fields: {
          id: ssText('ID', { optional: true }),
          name: ssText('名称', { default: '' }),
          folder: ssText('文件夹', { default: '' }),
          parts: { type: 'record', optional: true, of: SS_STR_LIST },
          uc: Object.assign({ optional: true }, SS_STR_LIST)
        }
      }
    },
    imagetags: {
      type: 'record', label: '插图分镜', internal: true, readonly: true,
      of: {
        type: 'object', fields: {
          items: { type: 'array', default: [], of: { type: 'any' } }
        }
      }
    },
    folders: {
      type: 'object', label: '文件夹', internal: true, readonly: true, fields: {
        characters: Object.assign({ default: [] }, SS_STR_LIST),
        outfits: Object.assign({ default: [] }, SS_STR_LIST)
      }
    }
  },
  modules: {
    scene: { label: '场景时钟', enabled: true, guide: '场景时钟：使用指定场景块记录日期、时间、地点和天气，勿重复写入变量操作。' },
    characters: { label: '角色与社交', enabled: true, guide: '角色与社交：新建角色时写全 name/role/age/intro/tags/appearance/condition。' },
    drives: { label: '目标与规划', parent: 'characters', enabled: true, guide: '目标与规划：维护角色 longGoal/shortGoal/thoughts/plan。' },
    social: { label: '社交关系', parent: 'characters', enabled: true, guide: '社交关系：维护在场人物的 relations，affection 按本轮限幅。用 promises 记录未了约定，keyEvents 追加影响深远的互动。' },
    rp: { label: '角色扮演 (RPG)', parent: 'characters', enabled: false, guide: '角色扮演：新建角色时写上位阶 rank、主要量表与能力（新能力先在 abilities 建实体）。' },
    attr_none: { label: '不使用', parent: 'rp', exclusive: 'attributes', enabled: false },
    attr_dnd: { label: 'DND', parent: 'rp', exclusive: 'attributes', enabled: true },
    attr_wod: { label: 'WOD', parent: 'rp', exclusive: 'attributes', enabled: false, guide: 'WOD：每满 5 点获得 1 点超凡（引擎计算，不要写入）。' },
    attr_fate: { label: 'FATE', parent: 'rp', exclusive: 'attributes', enabled: false },
    attr_fu: { label: 'FU', parent: 'rp', exclusive: 'attributes', enabled: false },
    attr_coc: { label: 'COC', parent: 'rp', exclusive: 'attributes', enabled: false, guide: 'COC：生命/魔法/理智写在 attributes_coc 的 hp/mp/san，上限由引擎计算，不要写入。' },
    scale_num: { label: '数值进度条', parent: 'rp', exclusive: 'scales', enabled: true },
    scale_text: { label: '文字描述', parent: 'rp', exclusive: 'scales', enabled: false, guide: '量表与熟练度用一句描述，不写数字。' },
    assets: { label: '背包与资产', parent: 'characters', enabled: false, guide: '背包与资产：新物品先在 items 建实体，再加到持有者 items 下；货币用 $transfer 转移，独一无二物品用 $move 或直接赋给新持有者。' },
    nsfw: { label: '亲密域 (NSFW)', parent: 'characters', enabled: false },
    threads: { label: '剧情线', enabled: true, guide: '剧情线：维护明线（known）、暗线（hidden）与视角外平行线（parallel），单回合进度变化不超过上限。' },
    map: { label: '地图', enabled: true, guide: '地图：新发现地点设 discovered: true 并建立 links；跨世界建独立顶层区域。' },
    world: { label: '世界', enabled: true, guide: '世界总控：控制设定（lore）、势力（factions）与建筑（buildings）三大子模块。' },
    lore: { label: '设定', parent: 'world', enabled: true, guide: '设定：维护 lore（严禁改删 source="玩家" 的条目）。' },
    factions: { label: '势力', parent: 'world', enabled: true, guide: '势力：维护重要组织 factions 及声望/外交。' },
    buildings: { label: '建筑', parent: 'world', enabled: true, guide: '建筑：维护住宅、商铺、仓库等建筑 buildings。' },
    illustration: { label: '插图与衣柜', enabled: false }
  },
  groups: {
    attributes: { label: '属性体系', migrate: true },
    scales: { label: '量表与熟练度', migrate: true }
  },
  templates: {
    tpl_npc: {
      type: 'character',
      data: {
        name: '', role: '次要配角', age: '', intro: '', tags: [], appearance: '', condition: '正常'
      }
    },
    tpl_item: {
      type: 'item',
      data: {
        name: '', type: '道具', unique: false, desc: ''
      }
    },
    tpl_faction: {
      type: 'faction',
      data: {
        name: '', tier: '小型流派', intro: '', territory: []
      }
    }
  },
  guide: [
    '实体 ID 用简短英文或拼音，全局唯一（角色、物品、能力、地点、建筑、势力、设定、剧情线之间不得重名）。',
    '开局或进入新场景时，先建出登场的角色（含用户角色）和所在地点，再按可写清单更新 meta.location 与 meta.present。',
    '新建实体时一次写全关键字段；有预制或模板时优先用 $from 继承。',
    '收到清单预警时先整理重复或过时信息，保留承诺与关键事件；暗线、平行线与 truth/secret 在揭晓前不可让角色凭空察觉。',
    'lore 中 source 为「玩家」的设定必须严格遵守，严禁改写或删除。',
    '剧情线触发后在 stage 写明后果，完成设 resolved，失败设 failed。结案保留记录，仅 active 和 paused 占名额。'
  ].join('\n'),
  guides: [{ id: 'opening_time', when: 'meta.time.year == "" && meta.time.hour == ""', text: '开局时间未定，按场景任务指定格式写入，未知字段留空。' }],
  projection: [
    { kind: 'present', collection: 'characters', list: 'meta.present', keep: ['name', 'alias', 'role', 'intro', 'tags', 'condition'], always: { field: 'role', equals: '用户角色' } },
    { kind: 'related', path: 'characters.*.relations', collection: 'characters', list: 'meta.present', always: { field: 'role', equals: '用户角色' } },
    { kind: 'related', path: 'factions.*.reputation', collection: 'characters', list: 'meta.present', always: { field: 'role', equals: '用户角色' } },
    { kind: 'referenced', collection: 'items', from: ['characters.*.items'], keep: ['name', 'type'] },
    { kind: 'referenced', collection: 'abilities', from: ['characters.*.abilities'], keep: ['name', 'kind'] },
    { kind: 'neighborhood', collection: 'places', current: 'meta.location', parent: 'parent', links: 'links', keep: ['name', 'kind', 'parent'] }
  ],
  display: {
    spoilerExempt: { collection: 'characters', field: 'role', equals: '用户角色' },
    bar: ['meta.location', 'meta.place', 'meta.time', 'meta.weather', 'meta.temperature', 'meta.mood', 'meta.present'],
    layout: [
      {
        tab: '主角', items: [{
          sheet: 'characters', id: '$user', subtitle: 'alias', badges: ['rank', 'role'], tags: 'tags',
          vitals: ['gauges', 'gaugesText'], status: 'condition', effects: 'effects', currency: 'items', currencyType: '货币',
          pages: [
            { label: '属性', paths: SS_ATTR_KEYS.concat(['special']) },
            { label: '能力', paths: ['abilities'] },
            { label: '背包', paths: ['items'], as: 'inventory' },
            { label: '任务', paths: SS_DRIVE_KEYS, as: 'quests', groups: SS_GOAL_GROUPS },
            { label: '档案', paths: ['age', 'intro', 'appearance'] },
            { label: '私密', paths: ['nsfw'] }
          ]
        }]
      },
      {
        tab: '社交', items: [
          {
            graph: 'characters', title: '关系图', edges: 'relations', weight: 'affection', label: 'labels',
            present: 'meta.present', size: 'role', badges: ['role'],
            legend: { positive: '友好', neutral: '一般', negative: '敌意' }
          },
          {
            list: 'characters', title: '人物', exclude: '$user', present: 'meta.present', order: 'role', badges: ['role'],
            score: 'relations.$user.affection', scoreLabel: '♥', search: true,
            backrefs: [{ collection: 'lore', field: 'related', label: '相关设定' }, { collection: 'threads', field: 'links', label: '相关剧情线' }],
            aside: { label: '概况', paths: ['relations.$user.affection', 'condition', 'age', 'tags', 'intro', 'appearance'] },
            pages: [
              { label: '动机', paths: SS_DRIVE_KEYS, as: 'quests', groups: SS_GOAL_GROUPS },
              { label: '关系', paths: ['relations'] },
              { label: '能力', paths: ['rank', 'gauges', 'gaugesText', 'effects'].concat(SS_ATTR_KEYS, ['special', 'abilities']) },
              { label: '物品', paths: ['items'], as: 'inventory' },
              { label: '私密', paths: ['nsfw'] }
            ]
          }
        ]
      },
      { tab: '剧情线', module: 'threads', items: [{ threads: 'threads' }] },
      { tab: '地图', module: 'map', items: [{ map: 'places', current: 'meta.location', backrefs: [{ collection: 'lore', field: 'related', label: '相关设定' }, { collection: 'threads', field: 'links', label: '相关剧情线' }] }] },
      {
        tab: '设定', module: 'lore', items: [
          { list: 'lore', title: '设定', group: 'kind', badges: ['kind', 'source'], hide: ['known'], search: true, backrefs: [{ collection: 'threads', field: 'links', label: '相关剧情线' }] }
        ]
      },
      {
        tab: '势力', module: 'factions', items: [
          {
            graph: 'factions', title: '势力关系图', edges: 'diplomacy', tone: 'stance', label: 'stance', size: 'tier', badges: ['tier'],
            tones: { 盟友: 'positive', 敌对: 'negative', 冷淡中立: 'neutral', 臣服依附: 'info' }, legend: { positive: '盟友', negative: '敌对', neutral: '中立', info: '依附' }
          },
          {
            list: 'factions', title: '势力', order: 'tier', badges: ['tier'],
            score: 'reputation.$user.value', scoreLabel: '声望', search: true,
            backrefs: [{ collection: 'lore', field: 'related', label: '相关设定' }, { collection: 'threads', field: 'links', label: '相关剧情线' }],
            aside: { label: '概况', paths: ['reputation.$user.value', 'reputation.$user.title', 'leader', 'base', 'territory', 'intro'] },
            pages: [
              { label: '目标', paths: ['longGoal', 'shortGoal', 'plan'], as: 'quests', groups: [{ label: '目标', paths: ['longGoal', 'shortGoal'] }] },
              { label: '声望', paths: ['reputation'] },
              { label: '外交', paths: ['diplomacy'] }
            ]
          }
        ]
      },
      {
        tab: '建筑', module: 'buildings', items: [
          { list: 'buildings', title: '建筑', group: 'kind', badges: ['kind'], stored: { holders: 'characters.*.items', field: 'stored' } }
        ]
      },
      {
        tab: '图鉴', items: [{
          codex: [
            {
              prefabs: 'character', into: 'characters', label: '角色', origin: 'origin', badges: ['role'],
              pages: [
                { label: '概况', paths: ['condition', 'age', 'tags', 'intro', 'appearance'] },
                { label: '能力', paths: ['rank', 'gauges', 'gaugesText', 'effects'].concat(SS_ATTR_KEYS, ['special', 'abilities']) },
                { label: '物品', paths: ['items'], as: 'inventory' }
              ]
            },
            { collection: 'items', module: 'assets', label: '物品', group: 'type', holders: ['characters.*.items'] },
            { collection: 'abilities', module: 'rp', label: '能力', group: 'kind', holders: ['characters.*.abilities'] }
          ]
        }]
      }
    ]
  },
  initialData: {}
};
