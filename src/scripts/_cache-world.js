/* 只处理本预设的两个普通世界书入口。酒馆已经完成触发、递归和预算裁剪。
 * 使用实际激活列表复原酒馆的排序，逐段核对本次系统消息，不在聊天正文中查找或替换。
 */
export function createKamiWorldCache(context, enabled, notify) {
  let pending = null, previous = null, report = null;
  function chatKey() {
    const ctx = context();
    const id = ctx?.chatId || ctx?.getCurrentChatId?.();
    return id ? JSON.stringify([ctx.groupId, ctx.characterId, id]) : '';
  }
  function reset() {
    pending = previous = report = null;
    notify();
  }
  function begin(type, dry) {
    if (dry) return;
    pending = null;
    if (!['normal','regenerate','swipe','continue','group_chat'].includes(type || 'normal')) return;
    const key = chatKey();
    if (previous && previous.key !== key) reset();
    if (key) pending = { key, entries: null };
  }
  function activate(entries) {
    if (!pending || pending.key !== chatKey()) return;
    // 多次扫描无法判明哪份属于最终请求，宁可跳过。
    if (pending.entries || !Array.isArray(entries)) { pending = null; return; }
    pending.entries = entries.map((entry, index) => {
      const e = entry || {};
      const content = typeof e.content === 'string' ? e.content : '';
      const book = String(e.world || '').slice(0, 60);
      const title = String(e.comment || '').trim().slice(0, 80) || '条目 #' + (e.uid ?? index);
      let reason = '';
      if (e.position !== 0 && e.position !== 1) reason = '指定插入位置';
      else if (e.constant || e.sticky) reason = '常驻或持续生效';
      else if (e.constant !== false || !Array.isArray(e.key) || !e.key.some(k => String(k).trim()) ||
        e.vectorized || e.disable || e.automationId || e.outletName || (e.role != null && e.role !== 0)) reason = '特殊触发或角色';
      else if (e.order !== 100 || e.group || e.groupOverride || e.delayUntilRecursion) reason = '指定顺序或分组';
      else if (!content.trim() || e.uid == null || !book || /{{|}}|@@|<[/]?(?:INFORMATION|CHAT_HISTORY|interactive_input)\b/i.test(content)) reason = '内容需要原始位置';
      return { id:JSON.stringify([e.world,e.uid]), name:(book ? book + ' · ' : '') + title,
        content, order:e.order, pos:e.position, reason };
    });
  }
  function system(m) {
    return m && m.role === 'system' && typeof m.content === 'string' && !m.name && !m.tool_calls && !m.signature;
  }
  function anchors(chat) {
    const found = new Map();
    for (let i=0; i<chat.length; i++) {
      if (!system(chat[i])) continue;
      const re = /^[ \t]*(<\/?(?:INFORMATION|CHAT_HISTORY)>)[ \t]*\r?$/gm;
      let m;
      while ((m = re.exec(chat[i].content))) {
        if (found.has(m[1])) return null;
        found.set(m[1], { i, start:m.index, end:re.lastIndex });
      }
    }
    const list = ['<INFORMATION>','</INFORMATION>','<CHAT_HISTORY>','</CHAT_HISTORY>'].map(t => found.get(t));
    if (list.some((x,i) => !x || (i && (x.i < list[i-1].i ||
      (x.i === list[i-1].i && x.start < list[i-1].end))))) return null;
    return list;
  }
  // 成对结构跨条目时，移动中间一项也会改变所属段落。
  function structural(text) {
    const stack = [];
    for (const tag of text.matchAll(/<(\/?)([A-Za-z_\u3400-\u9fff][\w:.\-\u3400-\u9fff]*)(?:\s[^<>]*)?(\/?)>/g)) {
      if (tag[3]) continue;
      if (tag[1]) { if (stack.pop() !== tag[2]) return true; }
      else stack.push(tag[2]);
    }
    return stack.length > 0 || /^\s*(?:\[[^\]]+\]|[{}]|<[^>]+>|[「【]|[」】])\s*$/.test(text);
  }
  function locate(chat, anchor, before, raw) {
    let i = anchor.i;
    const original = chat[i].content;
    const separate = before ? anchor.end === original.length : anchor.start === 0;
    if (separate) i += before ? 1 : -1;
    if (!system(chat[i])) return null;
    const text = chat[i].content;
    const start = separate ? 0 : before ? anchor.end + 1 : anchor.start - raw.length - 1;
    const end = start + raw.length;
    if (start < 0 || text.slice(start,end) !== raw) return null;
    if (separate && text !== raw) return null;
    if ((start && text[start-1] !== '\n') || (end < text.length && text[end] !== '\n')) return null;
    return { i, start, end, separate, before };
  }
  function plan(chat, entries) {
    if (!entries.some(e => !e.reason)) return null;
    const points = anchors(chat), edits = [], tail = [];
    const format = context()?.chatCompletionSettings?.wi_format;
    const unsafe = typeof format === 'string' && format.trim() && format !== '{0}';
    const ids = new Set();
    for (const e of entries) ids.add(e.id);
    const duplicate = ids.size !== entries.length;
    // 酒馆按 order 降序稳定排序，再 unshift 到对应位置，包含同序条目的反转。
    const ordered = entries.slice().sort((a,b) => b.order-a.order).reverse();
    for (const pos of [0,1]) {
      const group = ordered.filter(e => e.pos === pos);
      if (!group.some(e => !e.reason)) continue;
      const raw = group.map(e => e.content).join('\n');
      const range = points && !unsafe && locate(chat, points[pos], pos === 0, raw);
      let reason = '';
      if (!points) reason = '缺少唯一的历史或资料标记';
      else if (unsafe) reason = '自定义世界书格式';
      else if (!range || duplicate || group.some(e => !e.content || !Number.isFinite(e.order))) reason = '发送原文或顺序无法核对';
      else if (group.some(e => structural(e.content))) reason = '跨条目结构保护';
      if (reason) {
        for (const e of group) if (!e.reason) e.reason = reason;
        continue;
      }
      const kept = group.filter(e => e.reason).map(e => e.content).join('\n');
      if (!kept && !range.separate) {
        if (range.before) range.start--; else range.end++;
      }
      edits.push({...range, kept});
      for (const e of group) if (!e.reason) tail.push(e.content);
    }
    if (!tail.length) return null;
    if (edits.length === 2 && (edits[0].i > edits[1].i ||
      (edits[0].i === edits[1].i && edits[0].end > edits[1].start))) {
      for (const e of entries) if (!e.reason) e.reason = '条目范围重叠';
      return null;
    }
    // 先在副本完成所有编辑，再整体替换本次请求。倒序处理兼容合并的 system 消息。
    return function apply() {
      const copy = chat.slice(), end = points[3];
      const m = copy[end.i];
      copy[end.i] = {...m, content:m.content.slice(0,end.end) + '\n' + tail.join('\n') + m.content.slice(end.end)};
      for (const edit of edits.reverse()) {
        const source = copy[edit.i];
        const content = source.content.slice(0,edit.start) + edit.kept + source.content.slice(edit.end);
        if (!content) copy.splice(edit.i,1);
        else copy[edit.i] = {...source,content};
      }
      chat.splice(0,chat.length,...copy);
    };
  }
  function prepare(data) {
    if (!pending || data?.dryRun || !Array.isArray(data?.chat)) return;
    const request = pending;
    pending = null;
    if (request.key !== chatKey()) { reset(); return; }
    const entries = request.entries || [];
    const apply = plan(data.chat,entries);
    const on = enabled();
    const now = new Map(), details = [];
    const prior = previous?.key === request.key ? previous.rows : null;
    let candidates = 0, changes = 0;
    for (const e of entries) {
      const old = prior?.get(e.id);
      const change = !prior ? '' : !old ? '新触发' : old.content !== e.content ? '内容变化' :
        old.order !== e.order || old.pos !== e.pos ? '位置变化' : '';
      if (change) changes++;
      if (!e.reason) candidates++;
      now.set(e.id,e);
      details.push({name:e.name, change, state:e.reason || (on ? '已后移' : '可后移')});
    }
    if (prior) for (const [id,e] of prior) {
      if (now.has(id)) continue;
      changes++;
      details.push({name:e.name,change:'不再触发',state:'本次未插入'});
    }
    if (on && apply) apply();
    previous = {key:request.key,rows:now};
    details.sort((a,b) => Number(!!b.change)-Number(!!a.change));
    report = {total:entries.length,candidates,moved:on ? candidates : 0,enabled:on,changes:prior ? changes : null,details};
    notify();
  }
  return {begin,activate,prepare,reset,end:()=>{pending=null;},
    get:()=>previous && previous.key === chatKey() ? report : null};
}
