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

// 新旧天气统一比较。气温、风力、雨势、雾的浓淡和进出房间都不重置计时。
function weatherKind(c) {
  if (c.wx) {
    const { 天空, 降水, 能见度 } = c.wx;
    return [天空, 降水, 能见度.includes('雾') ? '雾' : 能见度];
  }
  const word = c.天气.trim();
  const rain = /雨夹雪|冻雨|冰雹|雪|雨/.exec(word);
  if (rain) return ['阴', rain[0], '正常'];
  if (/^(薄|轻|晨|浓|大)?雾$/.test(word)) return ['阴', '无', '雾'];
  const sky = /^(晴|少云|多云|阴)/.exec(word);
  return [sky ? sky[0] : word, '无', '正常'];
}

function weatherCalendar(c) {
  const name = String(c.历法 || '').trim();
  return /^(公历|公曆|公元|阳历|西历|格里高利历|gregorian)$/i.test(name) ? '公历'
    : /^(农历|阴历|旧历|夏历|農曆|陰曆)$/.test(name) ? '农历' : name;
}

function clockNumber(value) {
  const text = String(value ?? '').trim().replace(/^[初]/,'').replace(/[年月日时分刻]$/,'')
    .replace(/^廿/,'二十').replace(/^卅/,'三十').replace(/^正$/,'一').replace(/^冬$/,'十一').replace(/^腊$/,'十二');
  if (/^\d+$/.test(text)) return Number(text);
  const digits = '零一二三四五六七八九';
  const match = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(text);
  if (match) return (digits.indexOf(match[1]) || 1)*10 + digits.indexOf(match[2]);
  return text.length === 1 && digits.includes(text) ? digits.indexOf(text) : NaN;
}

function weatherMinutes(c) {
  const hour = clockNumber(c.时), minute = clockNumber(c.分 || 0) * (/刻$/.test(c.分) ? 15 : 1);
  if (hour < 24 && minute < 60) return hour * 60 + minute;
  const traditional = /^([子丑寅卯辰巳午未申酉戌亥])时?([初正]?)$/.exec(String(c.时));
  if (!traditional) return NaN;
  const h = '子丑寅卯辰巳午未申酉戌亥'.indexOf(traditional[1]) * 2;
  return ((h + (traditional[2] === '初' ? 23 : 0)) % 24) * 60 + (minute < 60 ? minute : 0);
}

// 只需要区分同日、次日、倒流和跨多日。自定历法不套公历月长。
function weatherDayGap(a, b) {
  const [y, m, d, yy, mm, dd] = [a.年,a.月,a.日,b.年,b.月,b.日].map(clockNumber);
  const sameYear = y === yy || a.年 === b.年;
  if (sameYear && (m === mm || a.月 === b.月)) return a.日 === b.日 ? 0 : dd - d;
  const calendar = weatherCalendar(b) || weatherCalendar(a);
  if ((!calendar || calendar === '公历') && [y,m,d,yy,mm,dd].every(Number.isFinite)) {
    return (Date.UTC(yy,mm-1,dd) - Date.UTC(y,m-1,d)) / 86400000;
  }
  if (yy < y || (sameYear && mm < m)) return -1;
  if (yy > y + 1 || (sameYear && mm > m + 1)) return 2;
  if (yy === y+1 || (sameYear && mm === m+1)) {
    if (yy === y+1 && mm > 1) return 2;
    if (dd === 1) return 1;
    if (dd > 1) return 2;
  }
  return NaN;
}

function weatherStep(a, b) {
  const before = weatherCalendar(a), after = weatherCalendar(b);
  if (before && after && before !== after) return '历法改变';
  if (a.区域 && b.区域 && String(a.区域).trim() !== String(b.区域).trim()) return '区域改变';
  const days = weatherDayGap(a,b);
  if (days > 1) return '跨越多日';
  const delta = days * 1440 + weatherMinutes(b) - weatherMinutes(a);
  if (days < 0 || delta < 0) return '时间倒流';
  return delta;
}

// 从最新楼层逆序读，找到本轮起点即停。仅时间缺失的间隔按四轮一小时估算。
function weatherRun(clocks) {
  let last, first, kind, reason = '', minutes = 0, latestStep = 0;
  for (const c of clocks) {
    if (!last) {
      first = last = c;
      kind = weatherKind(c);
      continue;
    }
    const step = weatherStep(c, first);
    const same = weatherKind(c).every((value,i) => value === kind[i]);
    if (typeof step === 'string') {
      // 转场那一楼已经换过天气时，不再紧接着要求第二次变化。
      if (first === last && same) reason = step;
      break;
    }
    if (!same) break;
    const dt = Number.isFinite(step) ? step : 15;
    if (first === last) latestStep = dt;
    minutes += dt;
    first = c;
    // 上一楼也已达到上限时，不要因截断起点在同一小时内重复派发。
    if (minutes - latestStep >= 1440) break;
  }
  return { last, first, kind, reason, hours: Math.floor(minutes/60), previous: Math.floor((minutes-latestStep)/60) };
}

function weatherRoll(seed) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function weatherDirection(run, roll) {
  const { last, kind: [sky, rain, air], hours } = run;
  const temp = /^([+-]?\d+(?:\.\d+)?)\s*(?:°C?|℃|度)?$/i.exec(String(last.温度).trim());
  const t = temp ? Number(temp[1]) : NaN;
  const morning = weatherMinutes(last) >= 240 && weatherMinutes(last) < 540;
  if (rain !== '无') {
    if (hours >= 24 || roll < 0.55) return '降水渐弱并停歇，云层渐散';
    const heavy = /大|暴/.test(last.wx?.强度 || last.天气);
    return heavy || roll < 0.75 ? '降水减弱，已是微量则停歇' : '降水逐渐增强一级';
  }
  if (air === '雾') {
    return hours < 24 && roll < 0.3 && !/浓雾|大雾/.test(last.wx?.能见度 || last.天气)
      ? '雾气渐浓一级' : '雾气消散，能见度恢复正常';
  }
  if (air !== '正常') return '空气逐渐澄清，能见度恢复正常';
  if (sky === '晴') return roll < 0.65 ? '微风起，晴转少云' : '起风聚云，逐渐转多云';
  if (sky === '少云') return roll < 0.45 ? '云散转晴' : '云层增厚，转多云';
  if (morning && t > 0 && roll < 0.12 && ['多云','阴'].includes(sky)) return '清晨浮起薄雾';
  if (sky === '多云' && roll < 0.75) return roll < 0.35 ? '云散转晴' : '云层增厚，转阴';
  if (sky === '阴' && roll < 0.35) return '云层变薄，转多云';
  if (sky !== '阴' && sky !== '多云') return '当前现象逐渐消退，按当地气候转为新天气';
  const wet = !temp ? '按当地气温开始少量降水' : t <= 0 ? '小雪' : t <= 2 ? '雨夹雪'
    : t >= 22 && roll > 0.92 ? '雷阵雨' : roll > 0.8 ? '阵雨' : '小雨';
  return '云层聚拢，转为' + wet;
}

function weatherTrend(run, chatId, frequency) {
  const { first, last, reason, kind, hours, previous } = run;
  if (!last || reason) return (reason || '开场') + '，按新场景的季节、气候和世界观重新生成天气，不沿用旧场景天气';
  const seed = [chatId,weatherCalendar(first),first.年,first.月,first.日,first.时,first.分,first.区域,...kind].join('|');
  if (hours >= 24) {
    return previous < 24 ? '已持续满24小时，本轮变天：' + weatherDirection(run, weatherRoll(seed+'|方向|24'))
      : '延续上轮变天趋势，完成天气过渡';
  }
  const rate = Number.isFinite(frequency) ? Math.min(2,Math.max(0,frequency)) : 1;
  // 只判定本次新跨过的整小时。重试、试算、切换候选均复用同一抽签结果。
  for (let h = Math.min(hours,23); h > previous && h >= 2; h--) {
    const odds = h < 4 ? 3 : h < 8 ? 5 : h < 12 ? 10 : h < 16 ? 15 : h < 20 ? 25 : 40;
    if (weatherRoll(seed+'|'+h)*100 < odds*rate) {
      return '已持续' + hours + '小时，本轮变天：' + weatherDirection(run, weatherRoll(seed+'|方向|'+h));
    }
  }
  return kind[1] !== '无' ? '延续当前降水' : '顺延当前现象';
}

function* originalWeatherClocks(source, swipe, compressed) {
  for (let pos = source.length - (swipe ? 2 : 1); pos >= 0; pos--) {
    const row = source[pos];
    if (!row || row.is_user || typeof row.mes !== 'string') continue;
    if ((row.is_system || row.is_hidden) && !(compressed && compressed(pos))) continue;
    const clock = weatherClockFromText(row.mes);
    if (clock) yield clock;
  }
}

// 原文仅作本地判断。只有历史里已缺失当前天气时，才补回气象值，不回填整条消息。
export function sceneWeatherHint(chat, chatId, source, swipe, compressed, frequency) {
  var history = [];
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
    if (inHistory && text.includes('<scene_state>')) history.push(text);
  }
  if (!enabled || !ended) { return ''; }

  function* visibleClocks() {
    for (const text of history) {
      const clock = weatherClockFromText(text);
      if (clock) yield clock;
    }
  }
  const original = Array.isArray(source) && source.length ? weatherRun(originalWeatherClocks(source, swipe, compressed)) : null;
  const run = original?.last ? original : weatherRun(visibleClocks());
  const visible = original?.last ? visibleClocks().next().value : run.last;
  const last = run.last;
  var state = '';
  if (last && !run.reason && JSON.stringify(visible)!==JSON.stringify(last)) {
    const safe = v => typeof v==='string' && /^[\p{L}\p{N}·零下°℃.+-]{1,16}$/u.test(v);
    const serialized = last.wx ? JSON.stringify({...last.wx,特殊:last.wx.特殊.filter(safe)}) :
      (safe(last.天气) ? last.天气 : '') + (Number.isFinite(last.温度) ? ' '+last.温度+'℃' : '');
    if (serialized) state = '上一场天气：' + serialized + '。';
  }
  const trend = weatherTrend(run, chatId, frequency);
  return '<kami_weather>' + state + '天气趋势：' + trend + '。服从用户、世界设定和剧情，正文与七键天气同步。</kami_weather>';
}
