/* 只读取接口返回的计数，绝不根据相同前缀猜测命中量。 */
function cacheCount(v) { return Number.isSafeInteger(v) && v >= 0; }
function cacheCostValue(v) { return typeof v === 'number' && Number.isFinite(v) && v >= 0; }
function cacheText(v) { return typeof v === 'string' && v.trim() ? v.trim() : ''; }
function cachePresent(v) {
  if (v === false || v == null || v === 0 || v === '') return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object') return Object.keys(v).length > 0;
  return true;
}
function cacheRound(v) { return v === 0 ? 0 : Number(v.toPrecision(12)); }

function cacheObject(packet) {
  if (!packet || typeof packet !== 'object') return null;
  return packet.usage || packet.usageMetadata || packet.message?.usage ||
    packet.response?.usage || packet.response?.usageMetadata || packet;
}

function cacheFields(packet) {
  if (!packet || typeof packet !== 'object') return null;
  var u = cacheObject(packet);
  if (!u || typeof u !== 'object') return null;
  var hit = u.prompt_tokens_details?.cached_tokens ?? u.input_tokens_details?.cached_tokens ??
    u.prompt_cache_hit_tokens ?? u.cachedContentTokenCount ?? u.cache_read_input_tokens ?? u.cached_tokens;
  var input = u.prompt_tokens ?? u.promptTokenCount ?? u.input_tokens;
  // Anthropic 的 input_tokens 只含普通输入，新写入的缓存也属于本次未命中。
  if (cacheCount(u.cache_read_input_tokens) && cacheCount(u.input_tokens) && u.prompt_tokens == null) {
    var created = u.cache_creation_input_tokens ?? 0;
    if (!cacheCount(created)) return null;
    input = u.input_tokens + u.cache_read_input_tokens + created;
  }
  if (input == null && cacheCount(hit) && cacheCount(u.prompt_cache_miss_tokens)) input = hit + u.prompt_cache_miss_tokens;
  if (!cacheCount(input) || !input) return null;
  return { input: input, hit: cacheCount(hit) && hit <= input ? hit : null, usage: u };
}

export function kamiCacheUsage(packet) {
  var fields = cacheFields(packet);
  return fields ? { input: fields.input, hit: fields.hit } : null;
}

function cacheHasByok(obj) {
  if (!obj || typeof obj !== 'object') return false;
  var keys = Object.keys(obj);
  for (var i = 0; i < keys.length; i++) {
    if (/byok/i.test(keys[i]) && cachePresent(obj[keys[i]])) return true;
  }
  var provider = obj.provider;
  if (provider && typeof provider === 'object' && !Array.isArray(provider)) {
    var nested = Object.keys(provider);
    for (var j = 0; j < nested.length; j++) {
      if (/byok/i.test(nested[j]) && cachePresent(provider[nested[j]])) return true;
    }
  }
  return false;
}

/* 从请求体识别来源、模型和金额是否可信。只有不带代理、额外自定义参数或 BYOK 标记的 OpenRouter 直连才记录金额。 */
export function kamiCacheRequestMeta(body) {
  var b = body && typeof body === 'object' ? body : {};
  var provider = cacheText(b.chat_completion_source);
  var model = cacheText(b.model);
  var custom = provider === 'custom' && b.custom_url === 'https://openrouter.ai/api/v1';
  var native = provider === 'openrouter' && !cachePresent(b.custom_url);
  var sessionOnly = custom && typeof b.custom_include_body === 'string' &&
    /^\s*session_id: "kami-[a-f0-9]{32}"\s*$/.test(b.custom_include_body);
  if (custom) provider = 'openrouter';
  var direct = (native || custom) && !cachePresent(b.reverse_proxy) && !cachePresent(b.proxy_password) &&
    (!cachePresent(b.custom_include_body) || sessionOnly) && !cachePresent(b.custom_exclude_body) &&
    !cachePresent(b.custom_include_headers) && !cacheHasByok(b);
  return {
    provider: provider ? provider.slice(0, 64) : '',
    model: model ? model.slice(0, 200) : '',
    costTrusted: direct
  };
}

/* 只认接口 usage.cost 的明确数字。BYOK 只报告平台费，上游成本字段也不算用户总费用。 */
function cacheReportedCost(usage) {
  if (!usage || typeof usage !== 'object') return null;
  if (usage.is_byok === true || usage.byok === true) return null;
  if (usage.is_byok != null && usage.is_byok !== false) return null;
  var cost = usage.cost;
  if (!cacheCostValue(cost)) return null;
  var details = usage.cost_details;
  if (details && typeof details === 'object') {
    if (details.is_byok === true) return null;
    var upstream = details.upstream_inference_cost;
    if (upstream != null) {
      if (!cacheCostValue(upstream)) return null;
      if (upstream > cost) return null;
    }
  }
  return cost;
}

function cacheIsError(packet) {
  if (!packet || typeof packet !== 'object') return false;
  if (packet.error || packet.type === 'error') return true;
  return Array.isArray(packet.choices) && packet.choices.some(function (c) {
    return c && (c.finish_reason === 'error' || c.error);
  });
}

/* 扩展样本保留旧计数，并只在来源可靠、接口明确报告时附带金额。错误帧不产生样本。 */
export function kamiCacheSample(packet, meta) {
  if (!packet || typeof packet !== 'object') return null;
  if (cacheIsError(packet)) return null;
  var fields = cacheFields(packet);
  var usage = cacheObject(packet);
  var costUsd = meta && meta.costTrusted === true ? cacheReportedCost(usage) : null;
  if (!fields && costUsd == null) return null;
  var out = {};
  if (fields) { out.input = fields.input; out.hit = fields.hit; }
  if (costUsd != null) out.costUsd = costUsd;
  if (meta) {
    if (meta.provider) out.provider = meta.provider;
    if (meta.model) out.model = meta.model;
  }
  return out;
}

/* 流式多帧是同一请求的累计值：输入取最大累计量，命中保留最后一个有效值，金额取最后一个明确报告值，缺项不补零。 */
export function kamiCacheMerge(prev, next) {
  var out = { input: null, hit: null };
  function apply(src) {
    if (!src || typeof src !== 'object') return;
    if (cacheCount(src.input) && src.input > 0 && (out.input == null || src.input > out.input)) out.input = src.input;
    if (cacheCount(src.hit) && cacheCount(src.input) && src.hit <= src.input &&
        (out.input == null || src.hit <= out.input)) out.hit = src.hit;
    if (cacheCostValue(src.costUsd)) out.costUsd = src.costUsd;
    var provider = cacheText(src.provider);
    if (provider) out.provider = provider;
    var model = cacheText(src.model);
    if (model) out.model = model;
  }
  apply(prev);
  apply(next);
  return out;
}

/* 当前候选优先。多候选时只看选中的那一份，避免旧候选或顶层副本串进统计。 */
export function kamiCacheRecord(message) {
  if (!message || message.is_user || message.is_system) return null;
  var list = Array.isArray(message.swipe_info) ? message.swipe_info : [];
  var index = Number.isSafeInteger(message.swipe_id) && message.swipe_id >= 0 ? message.swipe_id : 0;
  function fromExtra(extra) {
    if (!extra || typeof extra !== 'object') return null;
    if (extra.kamiCacheUsage != null) return extra.kamiCacheUsage;
    return kamiCacheUsage(extra.usage) || kamiCacheUsage(extra.usageMetadata);
  }
  if (list.length > 1) {
    var selected = list[index];
    return selected ? fromExtra(selected.extra) : null;
  }
  var single = list[index];
  return (single ? fromExtra(single.extra) : null) || fromExtra(message.extra);
}

export function kamiCacheSummary(records) {
  var sum = { input: 0, hit: 0, samples: 0 };
  for (var record of records) {
    if (!record || !Number.isSafeInteger(record.hit) || !Number.isSafeInteger(record.input) ||
        record.input <= 0 || record.hit < 0 || record.hit > record.input) continue;
    sum.input += record.input;
    sum.hit += record.hit;
    sum.samples++;
  }
  return sum;
}

/* 金额独立于命中样本汇总：没有命中字段但有接口金额的记录也计入。 */
export function kamiCacheCostSummary(records) {
  var total = 0, samples = 0;
  for (var record of records || []) {
    if (!record || typeof record !== 'object' || !cacheCostValue(record.costUsd)) continue;
    total += record.costUsd;
    samples++;
  }
  return { costUsd: samples ? cacheRound(total) : null, samples: samples };
}

/* 给工具箱的当前聊天快照：只取每楼当前候选；命中量与金额各自汇总，缺数保持空。 */
export function kamiCacheTotals(context) {
  var chat = null;
  try { chat = context && context()?.chat; } catch (e) { chat = null; }
  var entries = Array.isArray(chat) ? chat.filter(function (m) {
    return m && !m.is_user && !m.is_system;
  }) : [];
  var records = entries.map(kamiCacheRecord);
  var sum = kamiCacheSummary(records);
  var costs = kamiCacheCostSummary(records);
  var last = null;
  // 最近一楼没有记录时不能借用上一楼的金额。
  var record = records[records.length - 1];
  if (record && typeof record === 'object') {
    var input = Number.isSafeInteger(record.input) && record.input > 0 ? record.input : null;
    var hit = input != null && Number.isSafeInteger(record.hit) && record.hit >= 0 && record.hit <= input ? record.hit : null;
    var item = { input: input, hit: hit };
    var provider = cacheText(record.provider);
    if (provider) item.provider = provider;
    var model = cacheText(record.model);
    if (model) item.model = model;
    if (cacheCostValue(record.costUsd)) item.costUsd = record.costUsd;
    last = item;
  }
  return {
    input: sum.input, hit: sum.hit, samples: sum.samples, rows: entries.length,
    costUsd: costs.costUsd, costSamples: costs.samples, last: last
  };
}

/* 从 JSON、分片 SSE 和 JSON 数组中逐个读取对象。原始字节照常交给下游，既不复制流也不等整条回复。 */
export function kamiCacheReader(report, meta, onError) {
  var depth = 0, quoted = false, escape = false, raw = '', decoder = new TextDecoder();
  return function (bytes) {
    var text = decoder.decode(bytes, { stream: true });
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (!depth && ch !== '{') continue;
      if (raw.length <= 4194304) raw += ch;
      if (quoted) {
        if (escape) escape = false;
        else if (ch === '\\') escape = true;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          var packet = JSON.parse(raw);
          var usage = meta ? kamiCacheSample(packet, meta) : kamiCacheUsage(packet);
          if (usage) report(usage, packet);
          else if (onError && cacheIsError(packet)) onError(packet);
        } catch (e) { /* 非标准数据帧不影响生成 */ }
        raw = '';
      }
    }
  };
}

function cacheMainBody(host, args) {
  if (host.__kamiBgRawActive) return null;
  var input = args[0], body;
  try {
    var url = new URL(typeof input === 'string' ? input : input.url || input.href, host.location.href);
    if (url.origin !== host.location.origin || url.pathname !== '/api/backends/chat-completions/generate') return null;
    body = JSON.parse(args[1].body);
  } catch (e) { return null; }
  if (!body || typeof body !== 'object' || body._kami_native_probe || body._kami_background_task || body.should_silence ||
      (body.type && !['normal','regenerate','swipe','continue','group_chat'].includes(body.type))) return null;
  if (!Array.isArray(body.messages) || body.messages.some(function (m) {
    return typeof m?.content === 'string' && m.content.indexOf('__kami_search_private_') >= 0;
  })) return null;
  return body;
}

export function kamiCacheMainRequest(host, args) {
  return !!cacheMainBody(host, args);
}

export function watchKamiCache(host, pipeline, context, listen, redraw) {
  var current = null, expiry, stopped = false, subscribers = new Set();
  function reset() { clearTimeout(expiry); current = null; }
  function chatKey(c) { return c && JSON.stringify([c.groupId, c.characterId, c.chatId]); }
  function notify() {
    if (stopped) return;
    subscribers.forEach(function (fn) { try { fn(); } catch (e) { /* 订阅方的界面故障不影响统计 */ } });
  }
  var stats = {
    get: function () { return kamiCacheTotals(context); },
    subscribe: function (fn) {
      if (stopped || typeof fn !== 'function') return function () {};
      subscribers.add(fn);
      return function () { subscribers.delete(fn); };
    }
  };
  var release = pipeline.register('kami-cache-usage', 0, async function (next, self, args) {
    if (stopped) return next();
    var body = cacheMainBody(host, args);
    if (!body) return next();
    var meta = kamiCacheRequestMeta(body);
    var ticket = { chat: chatKey(context()), usage: { input: null, hit: null }, meta: meta, error: false };
    reset();
    current = ticket;
    var response;
    try { response = await next(); }
    catch (error) { if (current === ticket) reset(); throw error; }
    if (!response.ok || !response.body || current !== ticket) {
      if (current === ticket) reset();
      return response;
    }
    try {
      var read = kamiCacheReader(function (usage) {
        if (current !== ticket) return;
        // 多帧重复上报的是累计值。末尾仅有输出量或仅有金额的帧不得覆盖、清零已有有效样本。
        ticket.usage = kamiCacheMerge(ticket.usage, usage);
      }, meta, function () { ticket.error = true; });
      var tap = new TransformStream({
        transform: function (chunk, controller) {
          try { if (current === ticket) read(chunk); } catch (e) { /* 统计故障不能阻断回复 */ }
          controller.enqueue(chunk);
        }
      });
      return new Response(response.body.pipeThrough(tap), {
        status: response.status, statusText: response.statusText, headers: response.headers
      });
    } catch (e) { return response; }
  });
  try { host.KamiCacheStats = stats; } catch (e) { /* 宿主不允许挂载时只失去工具箱入口 */ }
  listen('MESSAGE_RECEIVED', function (id, type) {
    if (stopped) return;
    var c = context(), entry = c?.chat?.[id];
    if (current && current.chat === chatKey(c) && entry && !entry.is_user && !entry.is_system && type !== 'first_message') {
      var ticket = current;
      reset();
      if (!ticket.error) {
        var record = { input: ticket.usage.input ?? null, hit: ticket.usage.hit ?? null };
        if (ticket.meta.provider) record.provider = ticket.meta.provider;
        if (ticket.meta.model) record.model = ticket.meta.model;
        if (ticket.usage.costUsd != null) record.costUsd = ticket.usage.costUsd;
        // 在酒馆原生保存之前记录，只存计数、金额、来源和模型。同步当前候选，换页重开仍能显示。
        if (!entry.extra) entry.extra = {};
        entry.extra.kamiCacheUsage = record;
        var swipe = entry.swipe_info?.[entry.swipe_id ?? 0];
        if (swipe) {
          if (!swipe.extra) swipe.extra = {};
          swipe.extra.kamiCacheUsage = record;
        }
        redraw();
      }
    }
    notify();
  });
  ['CHAT_CHANGED', 'GENERATION_STOPPED'].forEach(function (name) {
    listen(name, function () { reset(); notify(); });
  });
  ['MESSAGE_SWIPED', 'MESSAGE_DELETED', 'MESSAGE_UPDATED', 'MORE_MESSAGES_LOADED'].forEach(function (name) {
    listen(name, notify);
  });
  // 酒馆流式回复先结束生成、再通知消息入库。给同一次回复留出事件处理时间。
  listen('GENERATION_ENDED', function () {
    if (current) {
      clearTimeout(expiry);
      expiry = setTimeout(reset, 3000);
    }
    notify();
  });
  return function () {
    if (stopped) return;
    stopped = true;
    reset();
    subscribers.clear();
    try { if (host.KamiCacheStats === stats) delete host.KamiCacheStats; } catch (e) { }
    release();
  };
}
