/*
 * 给通过自定义连接访问 OpenRouter 的主请求带上匿名会话编号。
 *
 * 原生 OpenRouter 连接不在这里处理：当前酒馆服务端会重建请求体，
 * 不会把 custom_include_body 交给 OpenRouter。只有 custom 分支会解析它。
 * 本模块不联网、不读密钥；编号只取决于匿名随机值，不包含聊天信息。
 */
export function createKamiCacheSession(host, context, enabled) {
  var ROOT = 'https://openrouter.ai/api/v1';
  var STORAGE_PREFIX = 'kami.cache-session.v1.';
  var ID_RE = /^kami-[0-9a-f]{32}$/;
  var RESERVED_RE = /(^|[^a-z0-9_-])(session_id|prompt_cache_key|x-session-id)(?=$|[^a-z0-9_-])/i;
  var MAIN_TYPES = ['normal', 'regenerate', 'swipe', 'continue', 'group_chat'];
  var NOTES = {
    background: '已跳过：后台请求',
    quiet: '已跳过：静默生成',
    'non-main': '已跳过：非主请求',
    route: '已跳过：当前连接不在支持范围',
    existing: '已跳过：已有会话标识，保留原值',
    excluded: '已跳过：排除规则涉及会话标识',
    'unsafe-yaml': '已跳过：自定义请求体无法安全合并',
    'no-chat': '已跳过：无法确定当前聊天',
    'no-random': '已跳过：浏览器缺少安全随机源'
  };
  var h = host || {};
  var ctxFn = typeof context === 'function' ? context : function () { return null; };
  var enabledFn = typeof enabled === 'function' ? enabled : function () { return false; };
  var memory = new Map();
  var last = null;
  var storageFailed = false;

  function own(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function safeContext() {
    try { return ctxFn(); } catch (e) { return null; }
  }

  function enabledState() {
    try { return { on: !!enabledFn(), error: false }; }
    catch (e) { return { on: false, error: true }; }
  }

  function getStorage() {
    try {
      var s = h.sessionStorage;
      if (s && typeof s.getItem === 'function' && typeof s.setItem === 'function') return s;
    } catch (e) { }
    return null;
  }

  function secureIdSupported() {
    try { return !!(h.crypto && typeof h.crypto.getRandomValues === 'function'); }
    catch (e) { return false; }
  }

  function secureId() {
    if (!secureIdSupported()) return '';
    try {
      var bytes = new Uint8Array(16);
      h.crypto.getRandomValues(bytes);
      var out = 'kami-';
      for (var i = 0; i < bytes.length; i++) {
        out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
      }
      return ID_RE.test(out) ? out : '';
    } catch (e) { return ''; }
  }

  function officialRoot(raw) {
    if (typeof raw !== 'string' || raw === '' || raw !== raw.trim()) return '';
    try {
      var url = new URL(raw);
      if (url.protocol !== 'https:' || url.hostname !== 'openrouter.ai' || url.port !== '') return '';
      if (url.username || url.password || url.search || url.hash) return '';
      if (url.pathname !== '/api/v1' || url.href !== ROOT) return '';
      return ROOT;
    } catch (e) { return ''; }
  }

  function connectionOf(model) {
    return JSON.stringify([ROOT, model == null ? '' : String(model)]);
  }

  function chatKey(ctx) {
    if (!ctx || typeof ctx !== 'object') return '';
    var chatId = ctx.chatId;
    if (chatId == null || chatId === '') {
      try {
        if (typeof ctx.getCurrentChatId === 'function') chatId = ctx.getCurrentChatId();
      } catch (e) { chatId = ''; }
    }
    chatId = chatId == null ? '' : String(chatId);
    if (chatId === '') return '';
    var groupId = ctx.groupId == null ? '' : String(ctx.groupId);
    if (groupId !== '') return JSON.stringify(['g', groupId, chatId]);
    var charId = ctx.characterId == null ? '' : String(ctx.characterId);
    if (charId === '') return '';
    return JSON.stringify(['c', charId, chatId]);
  }

  function hashKey(text) {
    var a = 0x811c9dc5, b = 0x9e3779b9;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      a = Math.imul(a ^ code, 0x01000193);
      b = Math.imul(b ^ code, 0x85ebca6b);
    }
    return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36) + '-' + text.length.toString(36);
  }

  function idFor(scope) {
    var key = STORAGE_PREFIX + hashKey(scope);
    var store = getStorage();
    var cached = memory.get(scope);
    if (typeof cached === 'string' && ID_RE.test(cached)) {
      var persisted = false;
      if (store) {
        try { persisted = store.getItem(key) === cached; }
        catch (e) { storageFailed = true; }
      }
      return { id: cached, persisted: persisted };
    }
    if (store) {
      try {
        var saved = store.getItem(key);
        if (typeof saved === 'string' && ID_RE.test(saved)) {
          memory.set(scope, saved);
          return { id: saved, persisted: true };
        }
      } catch (e) { storageFailed = true; }
    }
    var id = secureId();
    if (!id) return null;
    memory.set(scope, id);
    var stored = false;
    if (store) {
      try {
        store.setItem(key, id);
        stored = true;
      } catch (e) { storageFailed = true; }
    } else {
      storageFailed = true;
    }
    return { id: id, persisted: stored };
  }

  // 只在能确认整份 YAML 是顶层块映射时追加；数组、流式对象、多文档等一律不动。
  function mappingColon(line) {
    var quote = '', escaped = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (quote === '"') {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') quote = '';
        continue;
      }
      if (quote === "'") {
        if (ch === "'") {
          if (line.charAt(i + 1) === "'") i++;
          else quote = '';
        }
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '#' && (i === 0 || /\s/.test(line.charAt(i - 1)))) return false;
      if (ch === ':' && (i + 1 === line.length || /\s/.test(line.charAt(i + 1)))) return true;
    }
    return false;
  }

  function yamlMapCanAppend(text) {
    if (text.indexOf('\u0000') >= 0) return false;
    var lines = text.split(/\r\n|\n|\r/);
    var seen = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (i === 0 && line.charCodeAt(0) === 0xFEFF) line = line.slice(1);
      if (/^[ \t]*\t/.test(line)) return false;
      var trimmed = line.trim();
      if (trimmed === '' || trimmed.charAt(0) === '#') continue;
      var indent = /^ */.exec(line)[0].length;
      if (indent > 0) {
        if (!seen) return false;
        continue;
      }
      if (/^(?:---|\.\.\.)(?:[ \t]|$)/.test(line)) return false;
      if (line.charAt(0) === '%') return false;
      if (/^-(?:[ \t]|$)/.test(line)) return false;
      if (/^[\[\]{}?|>&*!@`]/.test(line)) return false;
      if (/^<<\s*:/.test(line)) return false;
      if (!mappingColon(line)) return false;
      seen = true;
    }
    return true;
  }

  function appendSessionId(text, id) {
    var eol = text.indexOf('\r\n') >= 0 ? '\r\n' : (text.indexOf('\r') >= 0 && text.indexOf('\n') < 0 ? '\r' : '\n');
    var tail = text.slice(-1);
    var prefix = text === '' || tail === '\n' || tail === '\r' ? '' : eol;
    return text + prefix + 'session_id: "' + id + '"';
  }

  function apply(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    if (!enabledState().on) return false;

    var ctx = safeContext();
    var chat = chatKey(ctx);
    var connection = connectionOf(body.model);
    function skip(reason) {
      last = { chat: chat, connection: connection, outcome: reason, persisted: false };
      return false;
    }

    var type = typeof body.type === 'string' ? body.type : '';
    if (type === 'quiet') return skip('quiet');
    if (MAIN_TYPES.indexOf(type) < 0) return skip('non-main');
    var bgFlag = false;
    try { bgFlag = !!h.__kamiBgRawActive; } catch (e) { bgFlag = false; }
    if (bgFlag || body._kami_background_task || body._kami_native_probe || body.should_silence) {
      return skip('background');
    }

    if (body.chat_completion_source !== 'custom' || !officialRoot(body.custom_url)) return skip('route');
    if (own(body, 'session_id') || own(body, 'prompt_cache_key') || own(body, 'x-session-id')) {
      return skip('existing');
    }

    var include = body.custom_include_body;
    var headers = body.custom_include_headers;
    var exclude = body.custom_exclude_body;
    if (include == null) include = '';
    if (headers == null) headers = '';
    if (exclude == null) exclude = '';
    if (typeof include !== 'string' || typeof headers !== 'string' || typeof exclude !== 'string') {
      return skip('unsafe-yaml');
    }
    if (RESERVED_RE.test(include) || RESERVED_RE.test(headers)) return skip('existing');
    if (RESERVED_RE.test(exclude)) return skip('excluded');
    if (!yamlMapCanAppend(include)) return skip('unsafe-yaml');
    if (chat === '') return skip('no-chat');

    var got = idFor(JSON.stringify([chat, connection]));
    if (!got) return skip('no-random');
    body.custom_include_body = appendSessionId(include, got.id);
    last = { chat: chat, connection: connection, outcome: 'applied', persisted: got.persisted };
    return true;
  }

  function status() {
    var es = enabledState();
    if (!es.on) {
      return {
        supported: false,
        route: 'disabled',
        note: es.error ? '读取开关失败，暂不启用' : '缓存会话保持已关闭'
      };
    }
    var ctx = safeContext();
    var settings = null;
    try {
      settings = ctx && ctx.chatCompletionSettings ? ctx.chatCompletionSettings : (h.oai_settings || null);
    } catch (e) { settings = null; }
    if (!settings || typeof settings !== 'object') {
      return { supported: false, route: 'unavailable', note: '读不到酒馆连接设置' };
    }
    var source = String(settings.chat_completion_source || '');
    if (source === 'openrouter') {
      return {
        supported: false,
        route: 'native-openrouter',
        note: '原生 OpenRouter 不透传会话编号；请改用自定义连接填写官方根地址'
      };
    }
    if (source !== 'custom') {
      return { supported: false, route: 'unsupported', note: '当前供应商未声明支持，不改动请求' };
    }
    if (!officialRoot(settings.custom_url)) {
      return { supported: false, route: 'custom-other', note: '仅支持官方 OpenRouter 根地址；未知中转不改动' };
    }
    if (!secureIdSupported()) {
      return { supported: false, route: 'custom-openrouter', note: '浏览器缺少安全随机源，暂不写入' };
    }

    var chat = chatKey(ctx);
    if (chat === '') {
      return { supported: true, route: 'custom-openrouter', note: '已就绪：进入聊天后生效' };
    }
    var model = settings.custom_model != null ? settings.custom_model : settings.model;
    var connection = connectionOf(model);
    var base = { supported: true, route: 'custom-openrouter' };
    if (last && last.chat === chat && last.connection === connection) {
      if (last.outcome === 'applied') {
        base.note = '已生效：主请求已写入匿名会话编号' + (last.persisted ? '' : '（仅当前页面有效）');
      } else {
        base.note = NOTES[last.outcome] || '已跳过：本次请求未写入';
      }
      return base;
    }
    var memoryOnly = storageFailed || !getStorage();
    base.note = '已就绪：下次主请求写入匿名会话编号' + (memoryOnly ? '（仅当前页面有效）' : '');
    return base;
  }

  return { status: status, apply: apply };
}
