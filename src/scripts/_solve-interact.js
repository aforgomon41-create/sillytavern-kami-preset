/* SOLVE 声明式玩家交互纯逻辑（零外部依赖，行首 export，供构建期内联与 Node 单测共用）。
 * 支持占位符：{self} / {id} / {name} / {holder} / {holderId} / {user} / {userId}、条目字段与 ask 回答。
 * 整串为 "{x}" 或 "-{x}" 时保留原始类型；支持 { $if: cond, then: [...], else: [...] } 条件分支。 */

function siFail(code, message, pointer) {
  var err = new Error(message);
  err.code = code;
  if (pointer !== undefined) { err.pointer = pointer; }
  throw err;
}
var SI_COMPARE = { eq: 1, ne: 1, gt: 1, gte: 1, lt: 1, lte: 1, in: 1, exists: 1, empty: 1 };
function siIsObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function siPairOrStr(v) {
  return typeof v === 'string' || (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string');
}
function siHas(obj, key) { return !!obj && Object.prototype.hasOwnProperty.call(obj, key); }

export function checkCond(at, cond) {
  if (!siIsObj(cond)) { siFail('STRUCTURE_INVALID', at + '：条件必须是对象', at); }
  var keys = Object.keys(cond);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i], v = cond[k];
    if (!k) { siFail('STRUCTURE_INVALID', at + '：条件键不能为空', at); }
    if (siIsObj(v)) {
      var ck = Object.keys(v);
      for (var j = 0; j < ck.length; j++) {
        if (!SI_COMPARE[ck[j]]) {
          siFail('STRUCTURE_INVALID', at + '：条件 ' + k + ' 只能用 eq/ne/gt/gte/lt/lte/in/exists/empty', at);
        }
      }
    }
  }
}
function siCheckOps(at, ops) {
  if (!Array.isArray(ops)) { siFail('STRUCTURE_INVALID', at + '：ops 必须是数组', at); }
  for (var i = 0; i < ops.length; i++) {
    var op = ops[i];
    if (siIsObj(op) && siHas(op, '$if')) {
      checkCond(at, op.$if);
      var ks = Object.keys(op);
      for (var j = 0; j < ks.length; j++) {
        if (ks[j] !== '$if' && ks[j] !== 'then' && ks[j] !== 'else') {
          siFail('STRUCTURE_INVALID', at + '：$if 只能带 then / else', at);
        }
      }
      siCheckOps(at, op.then || []);
      siCheckOps(at, op.else || []);
    } else if (!siIsObj(op)) {
      siFail('STRUCTURE_INVALID', at + '：每条操作必须是对象', at);
    }
  }
}
export function checkEdit(at, edit, type) {
  if (edit === true) { return {}; }
  if (!siIsObj(edit)) { siFail('STRUCTURE_INVALID', at + '：edit 只能是 true 或 {owner, narrate, when}', at); }
  var ks = Object.keys(edit);
  for (var i = 0; i < ks.length; i++) {
    if (ks[i] !== 'owner' && ks[i] !== 'narrate' && ks[i] !== 'when') {
      siFail('STRUCTURE_INVALID', at + '：edit 未知属性 ' + ks[i], at);
    }
  }
  if (edit.when !== undefined) { checkCond(at, edit.when); }
  if (edit.owner !== undefined && edit.owner !== 'user') { siFail('STRUCTURE_INVALID', at + '：edit.owner 只能是 user', at); }
  if (edit.narrate !== undefined && !siPairOrStr(edit.narrate)) { siFail('STRUCTURE_INVALID', at + '：narrate 是字符串或 [开, 关] 两句', at); }
  if (Array.isArray(edit.narrate) && type !== 'bool') { siFail('STRUCTURE_INVALID', at + '：两句 narrate 只用于 bool', at); }
  return edit;
}
export function checkCreate(at, create, fields) {
  if (!siIsObj(create) || typeof create.label !== 'string' || !Array.isArray(create.fields) || !create.fields.length) {
    siFail('STRUCTURE_INVALID', at + '：create 需要 label 与 fields', at);
  }
  var ks = Object.keys(create);
  for (var i = 0; i < ks.length; i++) {
    if (ks[i] !== 'label' && ks[i] !== 'fields' && ks[i] !== 'set' && ks[i] !== 'narrate') {
      siFail('STRUCTURE_INVALID', at + '：create 未知属性 ' + ks[i], at);
    }
  }
  var allowed = { string: 1, enum: 1, bool: 1, int: 1, number: 1, ladder: 1 };
  for (var j = 0; j < create.fields.length; j++) {
    var f = create.fields[j];
    if (typeof f !== 'string' || !fields || !fields[f] || !allowed[fields[f].type]) {
      siFail('STRUCTURE_INVALID', at + '：create.fields 中的 ' + String(f) + ' 不存在或不是单个值', at);
    }
  }
  if (create.set !== undefined) {
    if (!siIsObj(create.set)) { siFail('STRUCTURE_INVALID', at + '：create.set 必须是对象', at); }
    var sk = Object.keys(create.set);
    for (var s = 0; s < sk.length; s++) {
      if (!fields || !fields[sk[s]]) { siFail('STRUCTURE_INVALID', at + '：create.set 只能写已有字段', at); }
    }
  }
  if (create.narrate !== undefined && typeof create.narrate !== 'string') { siFail('STRUCTURE_INVALID', at + '：narrate 是一句话', at); }
  return create;
}
export function checkActions(at, actions) {
  if (!siIsObj(actions)) { siFail('STRUCTURE_INVALID', at + '：actions 必须是对象', at); }
  var known = { label: 1, toggle: 1, ops: 1, when: 1, owner: 1, module: 1, ask: 1, confirm: 1, narrate: 1, tone: 1 };
  var names = Object.keys(actions);
  for (var i = 0; i < names.length; i++) {
    var name = names[i], a = actions[name], where = at + ' 动作 ' + name;
    if (!siIsObj(a)) { siFail('STRUCTURE_INVALID', where + '：必须是对象', at); }
    var ks = Object.keys(a);
    for (var j = 0; j < ks.length; j++) {
      if (!known[ks[j]]) { siFail('STRUCTURE_INVALID', where + '：未知属性 ' + ks[j], at); }
    }
    if (!siPairOrStr(a.label)) { siFail('STRUCTURE_INVALID', where + '：需要 label', at); }
    if ((a.toggle === undefined) === (a.ops === undefined)) { siFail('STRUCTURE_INVALID', where + '：toggle 与 ops 二选一', at); }
    if (a.toggle !== undefined && typeof a.toggle !== 'string') { siFail('STRUCTURE_INVALID', where + '：toggle 是字段名', at); }
    if (a.ops !== undefined) { siCheckOps(where, a.ops); }
    if (a.when !== undefined) { checkCond(where, a.when); }
    if (a.owner !== undefined && a.owner !== 'user') { siFail('STRUCTURE_INVALID', where + '：owner 只能是 user', at); }
    if (a.confirm !== undefined && typeof a.confirm !== 'string') { siFail('STRUCTURE_INVALID', where + '：confirm 是一句提示', at); }
    if (a.narrate !== undefined && !siPairOrStr(a.narrate)) { siFail('STRUCTURE_INVALID', where + '：narrate 是字符串或两句', at); }
    if (a.module !== undefined && typeof a.module !== 'string') { siFail('STRUCTURE_INVALID', where + '：module 是模块名', at); }
    if (a.tone !== undefined && a.tone !== 'danger') { siFail('STRUCTURE_INVALID', where + '：tone 只能是 danger', at); }
    if (a.ask !== undefined) {
      if (!siIsObj(a.ask)) { siFail('STRUCTURE_INVALID', where + '：ask 必须是对象', at); }
      var ak = Object.keys(a.ask);
      for (var q = 0; q < ak.length; q++) {
        var qk = ak[q], spec = a.ask[qk];
        if (!/^[A-Za-z_]\w*$/.test(qk)) { siFail('STRUCTURE_INVALID', where + '：ask 键 ' + qk + ' 只能是字母数字', at); }
        var cnt = (spec && spec.pick !== undefined ? 1 : 0) + (spec && spec.number !== undefined ? 1 : 0) + (spec && spec.text !== undefined ? 1 : 0);
        if (!siIsObj(spec) || typeof spec.label !== 'string' || cnt !== 1) {
          siFail('STRUCTURE_INVALID', where + '：ask.' + qk + ' 需要 label，并且 pick / number / text 三选一', at);
        }
        if (spec.when !== undefined) { checkCond(where, spec.when); }
        if (spec.filter !== undefined) {
          if (!Array.isArray(spec.filter) || !spec.pick) { siFail('STRUCTURE_INVALID', where + '：ask.' + qk + '.filter 是条件数组，只用于 pick', at); }
          for (var f = 0; f < spec.filter.length; f++) { checkCond(where, spec.filter[f]); }
        }
      }
    }
  }
  return actions;
}

var SI_TOKEN = /\{([\w.@]+)\}/g;
export function fill(template, vars) {
  if (typeof template === 'string') {
    var whole = /^(-?)\{([\w.@]+)\}$/.exec(template);
    if (whole && siHas(vars, whole[2])) {
      var v = vars[whole[2]];
      if (whole[1]) { return typeof v === 'number' ? -v : '-' + String(v === undefined || v === null ? '' : v); }
      return v === undefined ? null : v;
    }
    return template.replace(SI_TOKEN, function (all, key) {
      return siHas(vars, key) ? String(vars[key] === undefined || vars[key] === null ? '' : vars[key]) : all;
    });
  }
  if (Array.isArray(template)) {
    return template.map(function (t) { return fill(t, vars); });
  }
  if (siIsObj(template)) {
    var out = {}, ks = Object.keys(template);
    for (var i = 0; i < ks.length; i++) {
      out[String(fill(ks[i], vars))] = fill(template[ks[i]], vars);
    }
    return out;
  }
  return template;
}
function siIsEmptyValue(v) {
  return v === undefined || v === null || v === '' || v === 0 || (Array.isArray(v) && !v.length) || (siIsObj(v) && !Object.keys(v).length);
}
function siNum(v) { return typeof v === 'number' ? v : NaN; }
function siSame(a, b) {
  return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
}
function siCompare(value, c) {
  if (!siIsObj(c)) { return siSame(value, c); }
  if (siHas(c, 'exists') && (value !== undefined && value !== null) !== c.exists) { return false; }
  if (siHas(c, 'empty') && siIsEmptyValue(value) !== c.empty) { return false; }
  if (siHas(c, 'eq') && !siSame(value, c.eq)) { return false; }
  if (siHas(c, 'ne') && siSame(value, c.ne)) { return false; }
  if (siHas(c, 'gt') && !(siNum(value) > siNum(c.gt))) { return false; }
  if (siHas(c, 'gte') && !(siNum(value) >= siNum(c.gte))) { return false; }
  if (siHas(c, 'lt') && !(siNum(value) < siNum(c.lt))) { return false; }
  if (siHas(c, 'lte') && !(siNum(value) <= siNum(c.lte))) { return false; }
  if (siHas(c, 'in')) {
    var list = Array.isArray(c.in) ? c.in : [];
    var hit = false;
    for (var i = 0; i < list.length; i++) { if (siSame(value, list[i])) { hit = true; break; } }
    if (!hit) { return false; }
  }
  return true;
}
export function holds(cond, view, vars, read) {
  if (!cond) { return true; }
  var ks = Object.keys(cond);
  for (var i = 0; i < ks.length; i++) {
    var key = ks[i];
    var c = fill(cond[key], vars);
    var value = key.charAt(0) === '@' ? read(String(fill(key.slice(1), vars)).split('.')) : (siHas(view, key) ? view[key] : undefined);
    if (!siCompare(value, c)) { return false; }
  }
  return true;
}
export function expand(ops, view, vars, read) {
  var out = [];
  for (var i = 0; i < ops.length; i++) {
    var op = ops[i];
    if (siIsObj(op) && siHas(op, '$if')) {
      var branch = holds(op.$if, view, vars, read) ? op.then : op.else;
      var inner = expand(Array.isArray(branch) ? branch : [], view, vars, read);
      for (var j = 0; j < inner.length; j++) { out.push(inner[j]); }
    } else {
      out.push(fill(op, vars));
    }
  }
  return out;
}
export function pick(v, on) { return Array.isArray(v) ? v[on ? 0 : 1] : v; }
