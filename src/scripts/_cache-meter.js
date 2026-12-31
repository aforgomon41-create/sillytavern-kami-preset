/* 主模型用量显示独立于正文排版，关闭消息美化也能看见。 */
export function mountKamiCacheMeter(host, rt, context, listen, pipeline) {
  var doc = host.document, layerId = 'kami-cache-details', selector = '[data-kami-cache-rate]';
  var disposed = false, frame = 0, opened = false;
  function assistant(m) { return m && !m.is_user && !m.is_system; }
  function record(m) {
    if (!assistant(m)) return null;
    if (typeof kamiCacheRecord === 'function') return kamiCacheRecord(m);
    return m.swipe_info?.[m.swipe_id ?? 0]?.extra?.kamiCacheUsage ?? m.extra?.kamiCacheUsage ??
      kamiCacheUsage(m.extra?.usage) ?? kamiCacheUsage(m.extra?.usageMetadata);
  }
  function format(n) { return Number.isSafeInteger(n) ? n.toLocaleString('zh-CN') : '—'; }
  var providerNames = {
    openrouter: 'OpenRouter', openai: 'OpenAI', claude: 'Claude', makersuite: 'Gemini',
    vertexai: 'Vertex AI', deepseek: 'DeepSeek', xai: 'xAI', azure_openai: 'Azure OpenAI', custom: '自定义接口'
  };
  function source(u) {
    if (!u) return '未提供';
    var provider = typeof u.provider === 'string' && u.provider.trim() ? u.provider.trim() : '';
    var model = typeof u.model === 'string' && u.model.trim() ? u.model.trim() : '';
    var label = provider ? (providerNames[provider] || provider) : '';
    if (label && model) return label + ' · ' + model;
    return label || model || '未提供';
  }
  function usd(v) {
    if (typeof v !== 'number' || !isFinite(v) || v < 0) return '未提供';
    return 'US$' + String(v === 0 ? 0 : Number(v.toPrecision(12)));
  }
  function costSummary(records) {
    if (typeof kamiCacheCostSummary === 'function') return kamiCacheCostSummary(records);
    var total = 0, samples = 0;
    records.forEach(function (r) {
      if (!r || typeof r.costUsd !== 'number' || !isFinite(r.costUsd) || r.costUsd < 0) return;
      total += r.costUsd;
      samples++;
    });
    return { costUsd: samples ? Number(total.toPrecision(12)) : null, samples: samples };
  }
  function rate(u) {
    if (!u) return '暂无记录';
    if (!u.input || !Number.isSafeInteger(u.hit)) return '未提供';
    var pct = u.hit / u.input * 100;
    return pct > 0 && pct < 0.1 ? '<0.1%' : pct < 100 && pct > 99.9 ? '>99.9%' : Number(pct.toFixed(1)) + '%';
  }
  function close() {
    if (opened) { opened = false; rt.layer().close(layerId); }
  }
  function details(id) {
    var chat = context()?.chat || [], row = chat[id];
    if (!assistant(row)) return;
    var u = record(row), entries = chat.filter(assistant), records = entries.map(record);
    var sum = kamiCacheSummary(records), costs = costSummary(records);
    var h = rt.React.createElement;
    function section(title, data, caption) {
      var known = data && Number.isSafeInteger(data.hit) && data.input > 0;
      var values = [['命中', known ? data.hit : null], ['未命中', known ? data.input - data.hit : null], ['总输入', data?.input || null]];
      return h('section', { style: { display: 'grid', gap: '10px', minWidth: 0 } },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
          h('strong', null, title), h('strong', { style: { fontSize: '1.25em', fontVariantNumeric: 'tabular-nums' } }, rate(data))),
        known && h('div', { style: { height: '6px', overflow: 'hidden', borderRadius: '6px', background: 'var(--k-soft)' } },
          h('div', { style: { width: (data.hit / data.input * 100) + '%', height: '100%', borderRadius: 'inherit', background: 'var(--k-accent)' } })),
        h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
          values.map(function (pair) { return h('div', { key: pair[0], style: { flex: '1 0 5em' } },
            h('div', { style: { color: 'var(--k-on-muted)', fontSize: '0.9em' } }, pair[0]),
            h('strong', { style: { fontVariantNumeric: 'tabular-nums' } }, format(pair[1]))); })),
        caption && h('div', { style: { fontSize: '0.9em', color: 'var(--k-on-muted)' } }, caption));
    }
    close();
    opened = true;
    rt.layer().open(layerId, h(rt.ds.Dialog, {
      clean: true, open: true, size: 'sm', title: '缓存命中率',
      onOpenChange: function (v) { if (!v) close(); },
      footer: h(rt.ds.Button, { variant: 'primary', size: 'sm', onClick: close }, '关闭')
    }, h('div', { 'data-kami-cache-details': '', style: { display: 'grid', gap: '16px', lineHeight: 1.55 } },
      section('本次回复', u, !u ? '这条回复没有用量记录，历史数据无法补算。' :
        u.hit == null ? '未收到完整缓存用量。是否返回统计取决于接口和酒馆的转发方式，部分接口可尝试切换流式输出。' : ''),
      h('div', { 'data-kami-cache-meta': '', style: { display: 'grid', gap: '4px', marginTop: '-8px', fontSize: '0.9em', color: 'var(--k-on-muted)' } },
        h('div', null, '来源：' + source(u)),
        h('div', null, '本次接口报告金额：' + usd(u?.costUsd))),
      h('div', { style: { borderTop: '1px solid var(--k-border)' } }),
      section('当前聊天累计', sum.samples ? sum : null, '可统计 ' + sum.samples + ' / ' + entries.length + ' 条 AI 回复，只计当前选中的候选。'),
      h('div', { style: { fontSize: '0.9em', color: 'var(--k-on-muted)' } },
        '当前聊天接口报告金额：' + (costs.samples ? usd(costs.costUsd) + '（' + costs.samples + ' 条）' : '未提供')),
      h('div', { style: { fontSize: '0.9em', color: 'var(--k-on-muted)' } }, '命中量单位为 Token。命中率按命中总量除以输入总量计算，缺少数据的回复不参与累计。金额只取接口明确报告的数字，未提供时不估算，也不按模型价格推算。')
    )));
  }
  function click(event) {
    var el = event.target?.closest?.(selector);
    if (!el) return;
    event.preventDefault();
    event.stopPropagation();
    details(Number(el.closest('.mes')?.getAttribute('mesid')));
  }
  // 进卡时聊天可能一次挂入数百楼。只给靠近视口的楼层加按钮，避免逐楼改动触发正文重扫。
  /* 可见集合 + 待刷新集合：滚动进出只重算发生变化的那几楼，不再是每次滚动把屏内所有楼重算一遍 */
  var root = doc.getElementById('chat'), visible = new Set(), dirty = new Set(), viewport = null;
  function render() {
    frame = 0;
    if (disposed || !dirty.size) return;
    var chat = context()?.chat;
    if (!chat) { dirty.clear(); return; }
    var todo = Array.from(dirty);
    dirty.clear();
    for (var el of todo) {
      if (!visible.has(el)) continue;
      if (!root.contains(el)) { visible.delete(el); continue; }
      var m = chat[Number(el.getAttribute('mesid'))], badge = el.querySelector(selector);
      if (!assistant(m)) { if (badge) badge.remove(); continue; }
      var label = '缓存 ' + rate(record(m));
      if (badge) {
        if (badge.textContent !== label) badge.textContent = label;
        continue;
      }
      var title = el.querySelector('.ch_name .name_text')?.parentElement || el.querySelector('.ch_name');
      var block = !title && el.querySelector('.mes_block');
      if (!title && !block) continue;
      badge = doc.createElement('button');
      badge.textContent = label;
      badge.type = 'button';
      badge.setAttribute('data-kami-cache-rate', '');
      badge.title = '查看本次和当前聊天的缓存命中率';
      badge.style.cssText = 'display:inline-flex;align-items:center;gap:.3em;flex:0 0 auto;align-self:center;width:auto;min-height:24px;padding:2px 8px;margin:2px 4px;border:1px solid color-mix(in srgb,currentColor 24%,transparent);border-radius:999px;background:color-mix(in srgb,currentColor 7%,transparent);color:inherit;font:inherit;font-size:max(12px,.8em);font-weight:500;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer;line-height:1.4';
      if (title) title.appendChild(badge); else block.prepend(badge);
    }
  }
  function schedule(el) {
    if (disposed) return;
    if (el) dirty.add(el);
    if (dirty.size && !frame) frame = host.requestAnimationFrame(render);
  }
  function scheduleVisible() {
    if (disposed || !visible.size) return;
    visible.forEach(function (el) { dirty.add(el); });
    schedule();
  }
  var stop = watchKamiCache(host, pipeline, context, listen, scheduleVisible);
  if (root && typeof host.IntersectionObserver === 'function') {
    viewport = new host.IntersectionObserver(function (entries) {
      if (disposed) return;
      for (var entry of entries) {
        if (entry.isIntersecting && root.contains(entry.target)) { visible.add(entry.target); dirty.add(entry.target); }
        else { visible.delete(entry.target); dirty.delete(entry.target); }
      }
      schedule();
    }, { root: root, rootMargin: '480px 0px' });
  }
  function track(el) {
    if (el.nodeType !== 1 || !el.matches('.mes[mesid]')) return;
    if (viewport) viewport.observe(el);
    else { visible.add(el); dirty.add(el); }
  }
  var observer = new host.MutationObserver(function (changes) {
    if (disposed) return;
    for (var change of changes) {
      for (var el of change.removedNodes) {
        if (el.nodeType !== 1) continue;
        if (viewport) viewport.unobserve(el);
        visible.delete(el);
        dirty.delete(el);
      }
      change.addedNodes.forEach(track);
    }
    schedule();
  });
  if (root) {
    observer.observe(root, { childList: true });
    Array.from(root.children).forEach(track);
  }
  ['CHAT_CHANGED','MESSAGE_SWIPED','MESSAGE_DELETED','MESSAGE_UPDATED','CHARACTER_MESSAGE_RENDERED','GENERATION_ENDED','MORE_MESSAGES_LOADED'].forEach(function (event) {
    listen(event, function () { if (event !== 'CHARACTER_MESSAGE_RENDERED') close(); scheduleVisible(); });
  });
  doc.addEventListener('click', click, true);
  schedule();
  return function () {
    disposed = true;
    stop();
    close();
    observer.disconnect();
    if (viewport) viewport.disconnect();
    visible.clear();
    dirty.clear();
    host.cancelAnimationFrame(frame);
    doc.removeEventListener('click', click, true);
    doc.querySelectorAll('#chat ' + selector).forEach(function (el) { el.remove(); });
  };
}
