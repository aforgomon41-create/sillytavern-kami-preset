/* 新前端工具箱（05 号「🧪 工具箱」）的「其他功能」与「更新」两页用的读写桥。
   状态（标签处理档位、常驻指令、继承记录）与逻辑仍留在本脚本；桥只给数据快照、动作和变化通知。 */
  var toolsSubs = [], toolsVer = 0, toolsQueued = false;
  /* 分模块通知：「其他功能」与「更新」互不连累；不传参数仍是全局通知（预设面板也订阅它） */
  var toolsChannels = Object.create(null);
  function toolsChannel(name) {
    var ch = toolsChannels[name];
    if (!ch) { ch = toolsChannels[name] = { ver: 0, subs: [], queued: false }; }
    return ch;
  }
  function toolsFlush(list) {
    var copy = list.slice();
    for (var i = 0; i < copy.length; i++) { try { copy[i](); } catch (e) { } }
  }
  function toolsSchedule(ch) {
    if (ch.queued || !ch.subs.length) { return; }
    ch.queued = true;
    Promise.resolve().then(function () { ch.queued = false; toolsFlush(ch.subs); });
  }
export function toolsNotify(module) {
    if (module) {
      var only = toolsChannel(String(module));
      only.ver++;
      toolsSchedule(only);
      return;
    }
    toolsVer++;
    var names = Object.keys(toolsChannels);
    for (var n = 0; n < names.length; n++) {
      var ch = toolsChannels[names[n]];
      ch.ver++;
      toolsSchedule(ch);
    }
    if (toolsQueued || !toolsSubs.length) { return; }
    toolsQueued = true;
    Promise.resolve().then(function () { toolsQueued = false; toolsFlush(toolsSubs); });
  }
  function toolsLive(name) {
    var ch = toolsChannel(name);
    return {
      version: function () { return ch.ver; },
      subscribe: function (fn) {
        ch.subs.push(fn);
        return function () { ch.subs = ch.subs.filter(function (x) { return x !== fn; }); };
      }
    };
  }
  function toolsMemoGet(name, build) {
    var ch = toolsChannel(name), lastVer = -1, lastValue;
    return function () {
      if (lastVer === ch.ver) { return lastValue; }
      lastValue = build();
      lastVer = ch.ver;
      return lastValue;
    };
  }
  function tagFixStatText() {
    if (!tagFixStat.fixed) { return TAGFIX_COPY.statNone; }
    return '已处理 ' + tagFixStat.fixed + ' 楼（最近：第 ' + (tagFixStat.lastFloor + 1) + ' 楼 ' + tagFixStat.lastText + '）';
  }
  /* 「继承」结果的一句人话（与 InheritCardView 里那段同一口径） */
  function inheritSummaryText(r, w) {
    var rep = (r && r.report) || {};
    var kinds = { prompts: '条目内容', prompt_order: '条目开关与顺序', extensions: '脚本设置与正则开关' };
    var names = [];
    for (var i = 0; i < ((w && w.changed) || []).length; i++) { names.push(kinds[w.changed[i]] || w.changed[i]); }
    var s = INHERIT_COPY.done + '（从「' + r.oldName + '」搬来：' + (names.join('、') || '没有变化') + '；先备份成「' + r.backupName + '」）';
    s += rep.conflicts > 0
      ? (' ' + INHERIT_COPY.asked.replace('{n}', String(rep.conflicts)) + '（保留旧预设 ' + (rep.decidedMine || 0) + ' / 用现在这份 ' + (rep.decidedNext || 0) + '）')
      : (' ' + INHERIT_COPY.noAsk);
    if (w && w.sel && w.sel.checked && !w.sel.ok) { s += ' ' + INHERIT_COPY.selFailed; }
    else if (w && w.sel && w.sel.moved && w.sel.ok) { s += ' ' + INHERIT_COPY.selMoved; }
    return s;
  }
  var tagPlanSeq = 0, tagPlan = null, slopPlanSeq = 0, slopPlan = null;
  var otherGet = null, updateGet = null;
  function toolsBridge() {
    if (!otherGet) {
      otherGet = toolsMemoGet('other', function () {
        var g = readGodCmd();
        return {
          tag: { mode: tagFixMode, all: !!tagFixAll, custom: tagFixCustom.join(' '), stat: tagFixStatText(), api: !!tagFixApiReady() },
          god: { on: !!g.on, text: g.text },
          slop: { on: !!slopOn, rules: slopRules.map(function (r) { return { id: r.id, enabled: r.enabled, target: r.target, replacements: r.replacements.slice() }; }), stat: slopStatText(), api: !!tagFixApiReady() }
        };
      });
    }
    var live = toolsLive('other');
    return {
      version: live.version,
      subscribe: live.subscribe,
      copy: { tag: TAGFIX_COPY, god: GODCMD_COPY, exp: EXPORT_NOTICE, inherit: INHERIT_COPY, slop: SLOP_COPY, modes: TAGFIX_MODES.map(function (m) { return { id: m.id, label: m.label }; }) },
      get: otherGet,
      setTagMode: function (id) { setTagFixMode(id); toolsNotify('other'); },
      setTagAll: function (on) { setTagFixAll(on); toolsNotify('other'); },
      setTagCustom: function (text) { var l = setTagFixCustom(text); toolsNotify('other'); return l.join(' '); },
      /* 手动处理分两步：先扫（不写）→ 界面里列给用户确认 → 再写。扫描结果带一个序号，写之前核对楼层没变 */
      scanTag: function () {
        if (disposed) { return { ok: false, message: '脚本已关闭' }; }
        if (tagFixMode === 'off') { return { ok: false, message: TAGFIX_COPY.modeHint }; }
        if (!tagFixApiReady()) { return { ok: false, message: TAGFIX_COPY.needApi }; }
        var idx = currentFloorId();
        var m = idx < 0 ? null : chatMsgAt(idx);
        if (!m) { return { ok: false, message: TAGFIX_COPY.noFloor }; }
        var res = tagFixText(m.message);
        if (!res) {
          tagPlan = null;
          if (tagFixLastIncomplete) { return { ok: false, message: '思维链结束边界缺失，已保留原文（请先补全思维链闭合标签）' }; }
          return { ok: true, nothing: true, message: TAGFIX_COPY.nothing };
        }
        var rows = describeChanges(res, 8), groups = { close: [], remove: [], reference: [] };
        for (var i = 0; i < rows.length; i++) {
          if (typeof rows[i] === 'string') { groups.close.push({ text: rows[i], label: '' }); continue; }
          var k = rows[i].kind === 'close' ? 'close' : rows[i].kind === 'reference' ? 'reference' : 'remove';
          groups[k].push({ text: String(rows[i].text), label: String(rows[i].label || '') });
        }
        tagPlan = { seq: ++tagPlanSeq, idx: idx, before: m.message, res: res, stamp: tagFixChatStamp() };
        var out = [];
        if (groups.close.length) { out.push({ lead: TAGFIX_COPY.closeLead, rows: groups.close }); }
        if (groups.remove.length) { out.push({ lead: TAGFIX_COPY.removeLead, rows: groups.remove }); }
        if (groups.reference.length) { out.push({ lead: TAGFIX_COPY.referenceLead, rows: groups.reference }); }
        return { ok: true, token: tagPlan.seq, floor: idx + 1, groups: out, stray: (res.strayLeft && res.strayLeft.length) || 0 };
      },
      applyTag: async function (token) {
        var p = tagPlan;
        tagPlan = null;
        if (!p || p.seq !== token || disposed) { toast('warning', '这条消息已变化，请重新处理'); return false; }
        if (!tagFixSameChat(p.stamp, tagFixChatStamp())) { toast('warning', '聊天已切换，请重新处理'); return false; }
        try {
          var latest = chatMsgAt(p.idx);
          if (!latest || latest.message !== p.before) { toast('warning', '这条消息已变化，请重新处理'); return false; }
          await setChatMessages([{ message_id: p.idx, message: p.res.text }], { refresh: 'affected' });
          tagFixStat.fixed++;
          tagFixStat.lastFloor = p.idx;
          tagFixStat.lastText = describeFix(p.res);
          toast('success', TAGFIX_COPY.confirmDone);
          log('手动处理第 ' + p.idx + ' 楼：' + tagFixStat.lastText);
          return true;
        } catch (e) {
          toast('error', TAGFIX_COPY.confirmFail + ((e && e.message) || e));
          return false;
        } finally { toolsNotify('other'); }
      },
      setGod: function (on) { var r = toggleGodCmd(!!on); toolsNotify('other'); return r; },
      setGodText: function (text) { setGodCmdText(text); if (!String(text || '').replace(/\s/g, '') && readGodCmd().on) { godVarWrite(VAR_GODCMD_ON, '0'); } toolsNotify('other'); },
      setSlopOn: function (on) { setSlopOn(on); toolsNotify('other'); },
      setSlopRules: function (rules) { var out = setSlopRules(rules); toolsNotify('other'); return out; },
      slopExamples: function () { return SLOP_EXAMPLE_RULES.map(function (r) { return { id: r.id, enabled: r.enabled, target: r.target, replacements: r.replacements.slice() }; }); },
      scanSlop: function (scope) {
        if (disposed) { return { ok: false, message: '脚本已关闭' }; }
        var active = normalizeSlopRules(slopRules).filter(function (r) { return r.enabled; });
        if (!active.length) { return { ok: false, message: SLOP_COPY.needRules }; }
        if (!tagFixApiReady()) { return { ok: false, message: SLOP_COPY.needApi }; }
        var mode = scope === 'all' ? 'all' : 'current';
        var targets = [];
        if (mode === 'current') {
          var idx0 = currentFloorId();
          if (idx0 >= 0) {
            var m0 = chatMsgAt(idx0);
            if (m0 && !m0.is_user) { targets.push({ idx: idx0, message: m0.message }); }
          }
        } else {
          var n = chatLen(), i;
          for (i = 0; i < n; i++) {
            var mi = chatMsgAt(i);
            if (mi && !mi.is_user) { targets.push({ idx: i, message: mi.message }); }
          }
        }
        if (!targets.length) { return { ok: false, message: SLOP_COPY.noFloor }; }
        var floorPlans = [], hitMap = {}, totalHits = 0, ti;
        for (ti = 0; ti < targets.length; ti++) {
          var t = targets[ti];
          var res = cleanSlopText(t.message, active);
          if (!res.changed) { continue; }
          floorPlans.push({ idx: t.idx, before: t.message, after: res.text, total: res.total });
          totalHits += res.total;
          for (var hi = 0; hi < res.hits.length; hi++) {
            var h = res.hits[hi];
            hitMap[h.target] = (hitMap[h.target] || 0) + h.count;
          }
        }
        if (!floorPlans.length) {
          slopPlan = null;
          return { ok: true, nothing: true, message: SLOP_COPY.nothing };
        }
        var items = [];
        for (var k = 0; k < active.length; k++) {
          var tg = active[k].target;
          if (hitMap[tg]) { items.push({ target: tg, count: hitMap[tg] }); }
        }
        slopPlan = { seq: ++slopPlanSeq, scope: mode, stamp: tagFixChatStamp(), floors: floorPlans, totalHits: totalHits };
        return { ok: true, token: slopPlan.seq, scope: mode, floorCount: floorPlans.length, totalHits: totalHits, items: items };
      },
      applySlop: async function (token) {
        var p = slopPlan;
        slopPlan = null;
        if (!p || p.seq !== token || disposed) { toast('warning', '消息已变化，请重新扫描'); return false; }
        if (!tagFixSameChat(p.stamp, tagFixChatStamp())) { toast('warning', '聊天已切换，请重新扫描'); return false; }
        try {
          var payload = [], i;
          for (i = 0; i < p.floors.length; i++) {
            var fp = p.floors[i];
            var latest = chatMsgAt(fp.idx);
            if (!latest || latest.message !== fp.before) {
              toast('warning', '第 ' + (fp.idx + 1) + ' 楼消息已变化，请重新扫描');
              return false;
            }
            payload.push({ message_id: fp.idx, message: fp.after });
          }
          await setChatMessages(payload, { refresh: 'affected' });
          slopStat.fixed += p.floors.length;
          slopStat.hits += p.totalHits;
          slopStat.lastFloor = p.floors[p.floors.length - 1].idx;
          slopStat.lastText = '替换 ' + p.totalHits + ' 处';
          toast('success', SLOP_COPY.confirmDone + '（' + p.floors.length + ' 楼 / ' + p.totalHits + ' 处）');
          log('手动清八股：清洗 ' + p.floors.length + ' 楼，共替换 ' + p.totalHits + ' 处');
          return true;
        } catch (e) {
          toast('error', SLOP_COPY.confirmFail + ((e && e.message) || e));
          return false;
        } finally { toolsNotify('other'); }
      },
      /* 导出：分片清洗（每片约 60ms，片间让出主线程），onProgress(i, n) 报进度；结果是一句人话 */
      exportChat: function (from, to, aiOnly, onProgress) {
        return new Promise(function (resolve) {
          if (disposed) { resolve({ ok: false, text: '脚本已关闭' }); return; }
          var ctx = stCtx();
          if (!ctx) { resolve({ ok: false, text: exportErrorText('NO_CTX') }); return; }
          var chat = ctx.chat || [];
          var plan = planExport(chat, String(from == null ? '' : from), String(to == null ? '' : to), !!aiOnly);
          if (!plan.ok) { resolve({ ok: false, text: exportErrorText(plan.code, plan) }); return; }
          var picks = plan.picks, i = 0;
          function step() {
            if (disposed) { resolve({ ok: false, text: '脚本已关闭' }); return; }
            var t0 = Date.now();
            while (!disposed && i < picks.length && (Date.now() - t0) < 60) { picks[i].text = exportCleanOne(ctx, chat[picks[i].index], picks[i]); i++; }
            if (disposed) { resolve({ ok: false, text: '脚本已关闭' }); return; }
            try { if (onProgress) { onProgress(i, picks.length); } } catch (e) { }
            if (i < picks.length) { setTimeout(step, 0); return; }
            var text = buildExportText(picks, !aiOnly);
            if (!text) { resolve({ ok: false, text: exportErrorText('EMPTY_RESULT') }); return; }
            var name = exportFileName(plan.from, plan.to);
            var skipped = plan.skippedSystem ? ('，跳过 ' + plan.skippedSystem + ' 条隐藏消息') : '';
            if (plan.noContent) { skipped += '，其中 ' + plan.noContent + ' 条没有 content 块（按整条清洗）'; }
            try { downloadTextFile(name, text); } catch (e) { resolve({ ok: false, text: '下载失败：' + ((e && e.message) || e) }); return; }
            var sizeText = text.length >= 1024 ? (Math.round(text.length / 1024) + ' KB') : (text.length + ' 字');
            log('导出纯净正文：' + name + ' 楼层 ' + plan.from + '-' + plan.to + '/' + plan.total + ' 条数 ' + picks.length + ' 字符 ' + text.length);
            resolve({ ok: true, text: '已导出 ' + name + '（' + picks.length + ' 条' + skipped + '，' + sizeText + '）' });
          }
          step();
        });
      }
    };
  }
  function updateBridge() {
    if (!updateGet) {
      updateGet = toolsMemoGet('update', function () {
        var api = kamiUpdateApi(), snap = null;
        try { snap = api ? api.status() : null; } catch (e) { snap = null; }
        var pv = presetVersionOf(presetNameNow());
        var repo = '「🔄 远程更新」脚本没在运行';
        if (snap) { repo = (snap.repo && snap.repo.configured) ? (snap.repo.owner + '/' + snap.repo.repo) : '还没配置仓库'; }
        return {
          rows: [
            ['酒馆版本', tavernVersionText() || '读不到'],
            ['酒馆助手', callGlobal('getTavernHelperVersion') || '读不到'],
            ['预设版本', (pv ? (pv.date ? (pv.label + '（' + pv.date + '）') : pv.label) : '名称里认不出编号') + (BUILD_N ? (' · 构建 ' + BUILD_N) : '')]
          ],
          running: !!api, repo: repo, lastChecked: (snap && snap.lastCheckedAt) || '',
          busy: !!(snap && snap.busy),
          inheritFrom: inheritFromName || '', inheritAt: inheritAtText || ''
        };
      });
    }
    var live = toolsLive('update');
    return {
      version: live.version,
      subscribe: live.subscribe,
      copy: INHERIT_COPY,
      get: updateGet,
      check: function () {
        var api = kamiUpdateApi();
        if (!api) { return Promise.resolve('「🔄 远程更新」脚本没在运行，检查不了'); }
        log('手动检查更新（KamiUpdate.check(true)）');
        return Promise.resolve(api.check(true)).then(function (r) { toolsNotify('update'); return updateResultText(r); },
          function (e) { toolsNotify('update'); return '检查失败：' + ((e && e.message) || e); });
      },
      presets: function () { var api = kamiUpdateApi(); try { return (api && api.otherPresetNames()) || { names: [], current: '' }; } catch (e) { return { names: [], current: '' }; } },
      isKami: function (name) { var api = kamiUpdateApi(); try { return !api || api.isKamiName(name) === true; } catch (e) { return true; } },
      inherit: function (name) {
        var api = kamiUpdateApi();
        if (!api) { return Promise.resolve({ ok: false, text: INHERIT_COPY.degrade }); }
        var p;
        try { p = api.inheritFrom(name); } catch (e) { p = Promise.reject(e); }
        return Promise.resolve(p).then(function (r) {
          if (!r || !r.ok) {
            if (r && r.cancelled) { return { ok: false, text: '你在裁决页里没有完成，这次什么都不会写。' }; }
            return { ok: false, text: INHERIT_COPY.failHead + ((r && r.msg) || '没拿到结果') };
          }
          var w = applyInheritedToLive(r.merged, r.targetName);
          if (!w.ok) { return { ok: false, text: INHERIT_COPY.failHead + w.msg }; }
          finishInherit(r.oldName);
          return { ok: true, text: inheritSummaryText(r, w) };
        }, function (e) { return { ok: false, text: INHERIT_COPY.failHead + ((e && e.message) || e) }; })
          .then(function (out) { toolsNotify(); return out; });
      }
    };
  }
