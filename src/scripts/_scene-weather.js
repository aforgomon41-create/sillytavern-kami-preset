/* 发送脚本和时钟共享同一份气象词表。只在读入时容忍缺省值，写出固定七键。 */
export const weatherChoices = {
  天空: ['晴','少云','多云','阴'],
  降水: ['无','雨','雪','雨夹雪','冰雹','冻雨'],
  强度: ['无','微','小','中','大','暴'],
  能见度: ['正常','薄雾','雾','浓雾','霾','浮尘','扬沙','沙尘暴','烟'],
  环境: ['室外','半室外','室内','地下','水下','太空']
};

export function readWeatherObject(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!['天空','降水','气温','风力','特殊','能见度'].some(k => Object.prototype.hasOwnProperty.call(raw,k))) return null;
  const choose = (k, fallback) => weatherChoices[k].includes(raw[k]) ? raw[k] : fallback;
  const num = (x, fallback) => {
    if (typeof x === 'number' && Number.isFinite(x)) return x;
    const m = typeof x === 'string' && /^([+-]?\d+(?:\.\d+)?)\s*(?:°C?|℃|度|级)?$/i.exec(x.trim());
    return m && Number.isFinite(Number(m[1])) ? Number(m[1]) : fallback;
  };
  const rain = choose('降水','无');
  const tags = Array.isArray(raw.特殊) ? raw.特殊 : typeof raw.特殊 === 'string' ? raw.特殊.split(/[,，、]/) : [];
  const special = tags.filter(x=>typeof x==='string').map(x=>x.trim()).filter(x=>x && x!=='无' && x.length<=24 && !/[<>\r\n]/.test(x));
  return {
    天空: choose('天空',rain==='无'?'晴':'阴'), 降水: rain,
    强度: rain==='无'?'无':raw.强度==='无'?'中':choose('强度','中'),
    风力: Math.max(0,Math.min(17,Math.round(num(raw.风力,0)))),
    气温: num(raw.气温,''), 能见度: choose('能见度','正常'), 特殊: Array.from(new Set(special)).slice(0,16)
  };
}

function weatherClockFromText(text) {
  if (!text || !text.includes('<scene_state>')) return null;
  const intros = Array.from(text.matchAll(/<introduction\b[^>]*>([\s\S]*?)<\/introduction>/gi)).reverse();
  for (const intro of intros) {
    const blocks = Array.from(intro[1].matchAll(/<scene_state>([\s\S]{1,4000}?)<\/scene_state>/gi)).reverse();
    for (const block of blocks) {
      try {
        const clock = JSON.parse(block[1].trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''));
        const wx = readWeatherObject(clock.天气);
        if (wx) {
          const wet = wx.降水 !== '无';
          const label = wet ? wx.降水 : wx.能见度!=='正常' ? wx.能见度 : wx.特殊[0] || wx.天空;
          return { ...clock, 天气: label, 温度: wx.气温, wx };
        }
        if (typeof clock.天气==='string' && clock.天气.trim() && clock.天气.length<=80) return { ...clock, wx:null };
      } catch (e) { /* 跳过残缺块 */ }
    }
  }
  return null;
}

// 原文仅作本地判断。只有历史里已缺失当前天气时，才补回气象值，不回填整条消息。
export function sceneWeatherHint(chat, chatId, source, swipe, compressed) {
  var clocks = [];
  var enabled = false;
  var ended = false;
  var inHistory = false;
  for (var i = chat.length - 1; i >= 0; i--) {
    var msg = chat[i];
    if (!msg || (msg.role !== 'system' && msg.role !== 'assistant')) { continue; }
    var text = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content)
      ? msg.content.filter(function (p) { return p && p.type === 'text'; }).map(function (p) { return p.text; }).join('\n') : '';
    if (msg.role === 'system') {
      if (text.includes('<kami_weather>')) { return ''; }
      if (/(?:^|\n)[ \t]*<\/CHAT_HISTORY>[ \t]*(?=\n|$)/.test(text)) { ended = inHistory = true; }
      if (/(?:^|\n)[ \t]*<CHAT_HISTORY>[ \t]*(?=\n|$)/.test(text)) { inHistory = false; }
      if (text.includes('<scene_clock_task ') && text.includes('</scene_clock_task>')) { enabled = true; }
      continue;
    }
    if (!inHistory || clocks.length >= 4) { continue; }
    var clock = weatherClockFromText(text);
    if (clock) clocks.push(clock);
  }
  if (!enabled || !ended) { return ''; }

  var visible = clocks[0];
  if (Array.isArray(source) && source.length) {
    var original = [];
    for (var pos = source.length - (swipe ? 2 : 1); pos >= 0 && original.length < 4; pos--) {
      var row = source[pos];
      if (!row || row.is_user || typeof row.mes !== 'string') continue;
      if ((row.is_system || row.is_hidden) && !(compressed && compressed(pos))) continue;
      var old = weatherClockFromText(row.mes);
      if (old) original.push(old);
    }
    if (original.length) clocks = original;
  }
  var last = clocks[0] || {};
  var state = '';
  if (clocks.length && JSON.stringify(visible)!==JSON.stringify(last)) {
    const safe = v => typeof v==='string' && /^[\p{L}\p{N}·零下°℃.+-]{1,16}$/u.test(v);
    const serialized = last.wx ? JSON.stringify({...last.wx,特殊:last.wx.特殊.filter(safe)}) :
      (safe(last.天气) ? last.天气 : '') + (Number.isFinite(last.温度) ? ' '+last.温度+'℃' : '');
    if (serialized) state = '上一场天气：' + serialized + '。';
  }
  var weather = (last.天气 || '').trim();
  var plain = /^(?:晴|晴朗|晴天|晴夜|晴空万里|多云|少云|阴|阴天|阴沉|阴云密布|多云转阴|晴间多云|多云转晴|多云间晴|阴转多云|晴转多云)$/;
  var wet = /^(?:小雨|细雨|阵雨|中雨|雨|大雨|暴雨|雷雨|雷阵雨|雷暴|雨夹雪|雪|小雪|中雪|大雪|暴雪|阵雪|初雪|飘雪|冰雹|冻雨)$/;
  var repeats = 0;
  for (var c of clocks) {
    if (c.区域 !== last.区域 || !(plain.test(weather) ? plain.test(c.天气.trim()) : wet.test(c.天气.trim()))) { break; }
    repeats++;
  }
  // 同一地点每四个剧情小时一个稳定倾向，重复派发、试算均不重新抽签。
  var hour = parseInt(last.时, 10);
  var seed = [chatId, last.年, last.月, last.日, last.区域, isFinite(hour) ? Math.floor(hour / 4) : last.时].join('|');
  var hash = 2166136261;
  for (var j = 0; j < seed.length; j++) { hash = Math.imul(hash ^ seed.charCodeAt(j), 16777619); }
  var roll = (hash >>> 0) % 100;
  var temp = /^([+-]?\d+(?:\.\d+)?)\s*(?:°C?|℃|度)?$/i.exec(String(last.温度).trim());
  var t = temp ? Number(temp[1]) : NaN;
  var precip = !temp ? '小雨，严寒地区改飘雪' : t <= 0 ? (roll < 16 ? '中雪' : '小雪')
    : t <= 2 ? '雨夹雪' : t >= 22 && roll < 14 ? '雷阵雨' : roll < 28 ? '阵雨' : '小雨';
  var trend;
  if (wet.test(weather)) {
    const first = clocks[repeats - 1];
    const elapsed = first && first.日 === last.日 && first.月 === last.月 && first.年 === last.年 && first.时 !== '' && last.时 !== ''
      ? (Number(last.时)-Number(first.时))*60 + Number(last.分||0)-Number(first.分||0) : NaN;
    trend = elapsed >= 120 || (!Number.isFinite(elapsed) && repeats >= 4) ? '降水渐弱，适时停歇' : '延续当前降水，雨雪强弱可变';
  } else if (weather && !plain.test(weather)) {
    trend = '顺延当前现象，转场或数小时后可渐散';
  } else if (roll < (repeats >= 3 ? 65 : 38)) {
    trend = (weather.includes('晴') ? '先起风聚云，再转' : '') + precip;
  } else if (roll < (repeats >= 3 ? 85 : 60)) {
    trend = hour >= 4 && hour < 9 && !(t < 0) ? '晨雾' : t <= 0 ? '霜冻' : '起风';
  } else {
    trend = repeats >= 3 ? '云散转晴，入夜可见月光' : '晴间多云或微风';
  }
  return '<kami_weather>' + state + '天气趋势：' + trend + '。短时延续，转场再评估，服从用户与剧情。每轮重写完整七键天气对象。</kami_weather>';
}
