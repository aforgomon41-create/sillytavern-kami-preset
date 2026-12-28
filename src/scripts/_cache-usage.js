/* 只读取接口返回的计数，绝不根据相同前缀猜测命中量。 */
export function kamiCacheUsage(packet) {
  if (!packet || typeof packet !== 'object') return null;
  var u = packet.usage || packet.usageMetadata || packet.message?.usage ||
    packet.response?.usage || packet.response?.usageMetadata || packet;
  function count(v) { return Number.isSafeInteger(v) && v >= 0; }
  var hit = u.prompt_tokens_details?.cached_tokens ?? u.input_tokens_details?.cached_tokens ??
    u.prompt_cache_hit_tokens ?? u.cachedContentTokenCount ?? u.cache_read_input_tokens ?? u.cached_tokens;
  var input = u.prompt_tokens ?? u.promptTokenCount ?? u.input_tokens;
  // Anthropic 的 input_tokens 只含普通输入，新写入的缓存也属于本次未命中。
  if (count(u.cache_read_input_tokens) && count(u.input_tokens) && u.prompt_tokens == null) {
    var created = u.cache_creation_input_tokens ?? 0;
    if (!count(created)) return null;
    input = u.input_tokens + u.cache_read_input_tokens + created;
  }
  if (input == null && count(hit) && count(u.prompt_cache_miss_tokens)) input = hit + u.prompt_cache_miss_tokens;
  if (!count(input) || !input) return null;
  return { input: input, hit: count(hit) && hit <= input ? hit : null };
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

/* 从 JSON、分片 SSE 和 JSON 数组中逐个读取对象。原始字节照常交给下游，既不复制流也不等整条回复。 */
export function kamiCacheReader(report) {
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
          var usage = kamiCacheUsage(JSON.parse(raw));
          if (usage) report(usage);
        } catch (e) { /* 非标准数据帧不影响生成 */ }
        raw = '';
      }
    }
  };
}

export function kamiCacheMainRequest(host, args) {
  if (host.__kamiBgRawActive) return false;
  var input = args[0], body;
  try {
    var url = new URL(typeof input === 'string' ? input : input.url || input.href, host.location.href);
    if (url.origin !== host.location.origin || url.pathname !== '/api/backends/chat-completions/generate') return false;
    body = JSON.parse(args[1].body);
  } catch (e) { return false; }
  if (!body || body._kami_native_probe || body._kami_background_task || body.should_silence ||
      (body.type && !['normal','regenerate','swipe','continue','group_chat'].includes(body.type))) return false;
  if (!Array.isArray(body.messages) || body.messages.some(function (m) {
    return typeof m?.content === 'string' && m.content.indexOf('__kami_search_private_') >= 0;
  })) return false;
  return true;
}

export function watchKamiCache(host, pipeline, context, listen, redraw) {
  var current = null, expiry;
  function reset() { clearTimeout(expiry); current = null; }
  function chatKey(c) { return c && JSON.stringify([c.groupId, c.characterId, c.chatId]); }
  var release = pipeline.register('kami-cache-usage', 0, async function (next, self, args) {
    if (!kamiCacheMainRequest(host, args)) return next();
    var ticket = { chat: chatKey(context()), usage: { input: null, hit: null } };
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
        // 多帧重复上报的是累计值。末尾仅有输出量的帧不得覆盖有效样本。
        if (usage.hit !== null || ticket.usage.hit === null) ticket.usage = usage;
      });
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
  listen('MESSAGE_RECEIVED', function (id, type) {
    var c = context(), entry = c?.chat?.[id];
    if (!current || current.chat !== chatKey(c) || !entry || entry.is_user || entry.is_system || type === 'first_message') return;
    var record = current.usage;
    reset();
    // 在酒馆原生保存之前记录，只存数字。同步当前候选，换页重开仍能显示。
    if (!entry.extra) entry.extra = {};
    entry.extra.kamiCacheUsage = record;
    var swipe = entry.swipe_info?.[entry.swipe_id ?? 0];
    if (swipe) {
      if (!swipe.extra) swipe.extra = {};
      swipe.extra.kamiCacheUsage = record;
    }
    redraw();
  });
  ['CHAT_CHANGED', 'GENERATION_STOPPED'].forEach(function (name) { listen(name, reset); });
  // 酒馆流式回复先结束生成、再通知消息入库。给同一次回复留出事件处理时间。
  listen('GENERATION_ENDED', function () {
    if (!current) return;
    clearTimeout(expiry);
    expiry = setTimeout(reset, 3000);
  });
  return function () { reset(); release(); };
}
