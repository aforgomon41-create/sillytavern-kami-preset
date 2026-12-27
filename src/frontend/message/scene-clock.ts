/**
 * 场景时计（书眉编目行）：数据解析纯函数与天气分类词典。
 * - 数据源：每条 AI 回复原文中 <introduction>…</introduction> 内的 <scene_state>{12 字段 JSON}</scene_state>。
 * - 只读、不存库、不走 SOLVE、不做楼层指纹；12 个字段均允许字符串、数字、null 或缺失。
 * - 天气词表（SCENE_WEATHER_GROUPS）是提示词与前端词典的唯一真相：预设提示词引用本表生成，
 *   前端据此把词表内每一个标准词映射到对应视觉类型；词表外的现象由「其他」/「其他：<描述>」兜底。
 */

export const SCENE_CLOCK_PROMPT_ID = 'prompt_kami_scene_clock';
export const SCENE_CLOCK_FIELD_NAMES = ['历法', '年', '月', '日', '星期', '节日', '时', '分', '区域', '地点', '天气', '温度'] as const;

export type SceneFieldValue = string | number | null | undefined;
export type SceneClockData = Record<string, SceneFieldValue>;

/** 天气视觉类型（23 类 + other 兜底）：每类有自己的细线图标与天气色 */
export type SceneWeatherKind =
  | 'sun' | 'moon' | 'partly' | 'cloud'
  | 'drizzle' | 'rain' | 'downpour' | 'thunder' | 'sleet'
  | 'snow' | 'blizzard' | 'frost'
  | 'fog' | 'haze' | 'breeze' | 'gale'
  | 'cold' | 'heat' | 'celestial' | 'magic' | 'weird' | 'toxic' | 'indoor' | 'other';

interface WeatherGroup { kind: Exclude<SceneWeatherKind, 'other'>; label: string; words: readonly string[] }

/**
 * 标准天气可选范围（供提示词列举；任何组内的词都可直接填进「天气」字段）。
 * 覆盖现实气象、天体天象、冷暖体感、地下与室内环境、奇幻/魔幻/仙侠、科幻/末世/异能、诡异/克系等游玩场景。
 */
export const SCENE_WEATHER_GROUPS: readonly WeatherGroup[] = [
  { kind: 'sun', label: '晴光', words: ['晴', '晴朗', '晴空万里', '艳阳', '烈日', '烈日当空', '晴暖', '阳光普照', '骄阳似火', '暴晒', '日丽风和'] },
  { kind: 'moon', label: '月夜星空', words: ['晴夜', '星夜', '皓月当空', '月光如水', '月明星稀', '月夜', '星空', '繁星满天', '月明风清', '星河璀璨', '月朗星稀'] },
  { kind: 'partly', label: '多云', words: ['少云', '多云', '多云间晴', '晴间多云', '多云转晴', '半晴半阴', '云隙透光', '疏云'] },
  { kind: 'cloud', label: '阴云', words: ['阴', '阴天', '多云转阴', '阴云密布', '乌云密布', '乌云压顶', '乌云翻滚', '云层低垂', '阴沉沉', '阴云低垂', '浓云蔽日'] },
  { kind: 'drizzle', label: '细雨', words: ['小雨', '细雨', '毛毛雨', '绵绵细雨', '牛毛细雨', '小雨淅沥', '烟雨蒙蒙', '烟雨', '微雨', '疏雨', '细雨霏霏'] },
  { kind: 'rain', label: '雨', words: ['雨', '降雨', '阵雨', '中雨', '雨势渐强', '连绵雨', '连阴雨', '霖雨', '秋雨绵绵', '春雨如油', '冷雨', '夜雨'] },
  { kind: 'downpour', label: '暴雨', words: ['大雨', '暴雨', '大暴雨', '特大暴雨', '倾盆大雨', '瓢泼大雨', '暴雨如注', '暴雨倾盆', '豪雨', '骤雨'] },
  { kind: 'thunder', label: '雷电', words: ['雷雨', '雷阵雨', '雷暴', '雷电', '闪电', '电闪雷鸣', '雷暴大风', '惊雷', '炸雷', '雷霆万钧'] },
  { kind: 'sleet', label: '雨夹雪与冰雹', words: ['雨夹雪', '冻雨', '冰雹', '冰粒', '冰霰', '霰', '雹子', '雷雨冰雹', '冰雨'] },
  { kind: 'snow', label: '雪', words: ['雪', '降雪', '小雪', '阵雪', '中雪', '零星小雪', '薄雪', '初雪', '飘雪', '雪粒子'] },
  { kind: 'blizzard', label: '暴雪风雪', words: ['大雪', '暴雪', '大暴雪', '特大暴雪', '雪暴', '暴风雪', '鹅毛大雪', '风雪交加', '风雪大作', '大雪纷飞', '狂风暴雪'] },
  { kind: 'frost', label: '霜冰', words: ['霜', '霜冻', '霜降', '结冰', '冰封', '冰封万里', '冰晶', '冰凌', '雾凇', '雪凇', '地面积冰'] },
  { kind: 'fog', label: '雾', words: ['雾', '薄雾', '轻雾', '晨雾', '大雾', '浓雾', '迷雾', '雾气弥漫', '海雾', '山谷雾', '烟雾朦胧', '雾锁'] },
  { kind: 'haze', label: '霾与沙尘', words: ['霾', '灰霾', '雾霾', '阴霾', '浮尘', '扬沙', '沙尘暴', '沙暴', '强沙尘暴', '尘暴', '飞沙走石', '黄沙漫天', '沙雾'] },
  { kind: 'breeze', label: '微风', words: ['微风', '轻风', '清风', '和风', '柔风', '小风', '微风拂面', '微风习习', '徐徐清风', '凉风习习', '穿堂风', '林间微风'] },
  { kind: 'gale', label: '大风狂暴风', words: ['大风', '强风', '狂风', '暴风', '风暴', '飓风', '台风', '狂风暴风', '狂风呼啸', '旋风', '龙卷', '龙卷风', '气旋', '烈风', '疾风', '劲风', '山风', '海风', '寒风凛冽', '刺骨寒风', '朔风呼啸'] },
  { kind: 'cold', label: '严寒低温', words: ['严寒', '极寒', '酷寒', '寒潮', '低温', '寒冷', '微寒', '干冷', '湿冷', '严寒刺骨', '天寒地冻', '滴水成冰', '春寒料峭', '倒春寒', '冷冽', '凛冬严寒'] },
  { kind: 'heat', label: '炎热高温', words: ['炎热', '高温', '酷暑', '酷热', '灼热', '闷热', '湿热', '燥热', '干热', '热浪', '热浪滚滚', '高温炙烤', '桑拿天', '暑气蒸腾', '秋老虎', '温室闷热', '热浪侵袭', '蒸汽高温'] },
  { kind: 'celestial', label: '天体与光学天象', words: ['极光', '极光风暴', '北极光', '彩虹', '双彩虹', '霓虹', '日晕', '月晕', '幻日', '日食', '月食', '日全食', '月全食', '血月', '蓝月', '超级月亮', '红月亮', '双月同辉', '流星', '流星雨', '彗星', '彗星过境', '陨石雨', '星陨', '星陨如雨', '霞光', '火烧云', '晚霞满天', '朝霞满天', '晨光熹微', '暮色降临'] },
  { kind: 'magic', label: '奇幻魔力天象', words: ['魔力风暴', '法力风暴', '奥术风暴', '奥术潮汐', '元素乱流', '元素风暴', '灵能风暴', '以太风暴', '魔力涌动', '灵气潮汐', '灵气复苏', '灵潮', '魔潮', '灵雾', '仙灵之气', '符文共鸣', '魔法潮汐', '魔力外溢', '星界涌动', '神力风暴', '神力涌动', '神力庇护', '圣光普照', '圣光', '神迹', '神迹异象', '佛光普照', '紫气东来', '祥瑞之光', '七色神光', '彩虹桥', '天火流萤', '灵火飘飞'] },
  { kind: 'weird', label: '诡异与时空异象', words: ['时空乱流', '时空风暴', '维度风暴', '维度裂隙', '空间裂隙', '虚空风暴', '虚空裂隙', '裂隙脉冲', '阴煞', '阴煞之气', '阴气森森', '阴气弥漫', '怨气', '怨气冲天', '尸气', '煞气', '煞气弥漫', '诡雾', '诅咒黑雾', '黑雾弥漫', '魔气', '魔气滔天', '妖风', '妖气', '妖气弥漫', '血月异象', '永夜', '极昼', '永昼', '永夜降临', '长夜无尽', '不明天象', '异象频生', '异象'] },
  { kind: 'toxic', label: '灾变污染环境', words: ['瘴气', '瘴气弥漫', '毒气', '毒雾', '毒瘴', '酸雨', '腐蚀雨', '腐蚀雾', '血雨', '黑雨', '红雨', '绿雨', '金雨', '银雨', '火雨', '灰烬雨', '灰烬', '灰雪', '黑雪', '火山灰', '火山灰云', '火山爆发', '火山喷发', '余烬飘落', '火星四溅', '浓烟', '硝烟', '战火硝烟', '烟尘蔽日', '辐射', '辐射尘', '辐射尘暴', '辐射雾', '电磁风暴', '太阳风暴', '太阳耀斑', '离子风暴', '磁暴', '纳米雾', '纳米风暴', '孢子风暴', '花粉风暴', '荧光孢子', '花粉弥漫', '机械酸雨', '数据风暴', '数据洪流', '量子风暴', '核冬天', '冰河期', '温室灾变'] },
  { kind: 'indoor', label: '室内地下环境', words: ['室内恒温', '室内温暖', '室内闷热', '室内阴冷', '地下阴冷', '地下潮湿', '洞穴阴冷', '洞穴潮湿', '潮湿', '闷热潮湿', '干燥', '干燥炎热', '阴凉', '清凉', '温暖', '温暖宜人', '温热', '宜人', '气温宜人', '春风和煦', '秋高气爽', '天朗气清', '惠风和畅', '温泉蒸汽', '蒸汽弥漫', '水汽氤氲', '氤氲水汽', '壁炉温暖', '炉火温暖', '密室凝滞', '空气凝滞', '密不透风', '无光之域'] }
];

const WORD_TO_KIND = new Map<string, Exclude<SceneWeatherKind, 'other'>>();
for (const g of SCENE_WEATHER_GROUPS) {
  for (const w of g.words) { if (!WORD_TO_KIND.has(w)) { WORD_TO_KIND.set(w, g.kind); } }
}

/** 每个天气类型对应的代表强调色（会再与皮肤 --k-accent 调和，绝不直接拿来做文字色） */
export const WEATHER_TINT: Record<SceneWeatherKind, string> = {
  sun: '#e59a2f',
  moon: '#7685e8',
  partly: '#6e9ec8',
  cloud: '#8190a4',
  drizzle: '#5b9bd0',
  rain: '#3f8cc9',
  downpour: '#3476b8',
  thunder: '#805fe8',
  sleet: '#589ec7',
  snow: '#5caad6',
  blizzard: '#4f9cc9',
  frost: '#64b3cf',
  fog: '#8d9ba8',
  haze: '#b59b63',
  breeze: '#58a696',
  gale: '#399e86',
  cold: '#4d8fd6',
  heat: '#e26b45',
  celestial: '#d47ab8',
  magic: '#9b62e8',
  weird: '#b85d78',
  toxic: '#8da345',
  indoor: '#b08d64',
  other: '#8c8fa8'
};

const MAX_FIELD_LEN = 80;
const MAX_JSON_LEN = 4000;

export interface SceneWeatherInfo { kind: SceneWeatherKind; label: string }

/** 把任意字符串或数字的天气值映射到天气类型与显示词（「其他：<现象>」剥前缀显示具体现象，纯「其他」显示「其他」） */
export function classifySceneWeather(weatherRaw: string, temperatureRaw: string): SceneWeatherInfo {
  const w = weatherRaw.trim();
  const t = temperatureRaw.trim();
  if (w) {
    const direct = WORD_TO_KIND.get(w);
    if (direct) { return { kind: direct, label: w }; }
    const fb = w.match(/^其他(?:\s*[:：·—-]\s*(.*))?$/);
    if (fb) {
      const detail = fb[1] ? fb[1].trim() : '';
      const innerKind = detail ? WORD_TO_KIND.get(detail) : undefined;
      return { kind: innerKind || 'other', label: detail || '其他' };
    }
    // 词表外的自由写法容错归类
    if (/[雷電电]/.test(w)) { return { kind: 'thunder', label: w }; }
    if (/[冰雹霰]|冰粒|雨夹雪/.test(w)) { return { kind: 'sleet', label: w }; }
    if (/霜|结冰|冰封|雾凇/.test(w)) { return { kind: 'frost', label: w }; }
    if (/[雪]/.test(w)) { return { kind: /暴|狂风|漫天/.test(w) ? 'blizzard' : 'snow', label: w }; }
    if (/[雨]/.test(w)) { return { kind: /暴|倾盆|瓢泼|特大|豪雨/.test(w) ? 'downpour' : (/细|毛|微|小|丝丝|绵绵|烟雨/.test(w) ? 'drizzle' : 'rain'), label: w }; }
    if (/[雾霧]/.test(w) && !/毒|瘴|魔|诡|阴煞/.test(w)) { return { kind: 'fog', label: w }; }
    if (/霾|沙尘|扬沙|浮尘|沙暴/.test(w)) { return { kind: 'haze', label: w }; }
    if (/[风風]/.test(w)) { return { kind: /微|轻|清|和|柔|徐徐|小风/.test(w) ? 'breeze' : 'gale', label: w }; }
    if (/极光|彩虹|日晕|月晕|流星|彗星|日食|月食|血月|双月|火烧云|霞光/.test(w)) { return { kind: 'celestial', label: w }; }
    if (/魔|灵能|奥术|灵力|灵气|法力|以太|神力|仙灵|符文/.test(w)) { return { kind: 'magic', label: w }; }
    if (/时空|维度|裂隙|虚空|诡|阴煞|煞气|魔气|妖气|怨气|诅咒/.test(w)) { return { kind: 'weird', label: w }; }
    if (/毒|瘴|酸雨|辐射|火山|灰烬|污染|孢子/.test(w)) { return { kind: 'toxic', label: w }; }
    if (/热|酷|晒|燥/.test(w)) { return { kind: 'heat', label: w }; }
    if (/寒|冷|冻/.test(w)) { return { kind: 'cold', label: w }; }
    if (/阴|云/.test(w)) { return { kind: /晴|阳/.test(w) ? 'partly' : 'cloud', label: w }; }
    if (/晴|阳/.test(w)) { return { kind: 'sun', label: w }; }
    return { kind: 'other', label: w };
  }
  if (t) { return { kind: 'cold', label: '' }; }
  return { kind: 'other', label: '' };
}

function strField(v: unknown): string | null {
  if (v === undefined || v === null) { return ''; }
  if (typeof v === 'number') { return Number.isFinite(v) ? String(v) : null; }
  if (typeof v === 'string') {
    const s = v.trim();
    return s.length <= MAX_FIELD_LEN ? s : null;
  }
  return null;
}

const FIELD_MAP: ReadonlyArray<[string, string]> = [
  ['历法', 'calendar'], ['年', 'year'], ['月', 'month'], ['日', 'day'], ['星期', 'weekday'], ['节日', 'festival'],
  ['时', 'hour'], ['分', 'minute'], ['区域', 'region'], ['地点', 'place'], ['天气', 'weather'], ['温度', 'temperature']
];

export interface SceneClockFields {
  calendar: string; year: string; month: string; day: string; weekday: string; festival: string;
  hour: string; minute: string; region: string; place: string; weather: string; temperature: string;
}

/** 把解析出的 JSON 对象校验并规整为 12 字段；任一字段类型非法或超长返回 null（整块不显示）；全空也返回 null */
export function validateSceneClockObject(obj: unknown): SceneClockFields | null {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { return null; }
  const rec = obj as Record<string, unknown>;
  const out = {} as SceneClockFields;
  let any = false;
  for (const [cn, key] of FIELD_MAP) {
    let rawVal: unknown;
    if (Object.prototype.hasOwnProperty.call(rec, cn)) { rawVal = rec[cn]; }
    else if (Object.prototype.hasOwnProperty.call(rec, key)) { rawVal = rec[key]; }
    const v = strField(rawVal);
    if (v === null) { return null; }
    (out as unknown as Record<string, string>)[key] = v;
    if (v) { any = true; }
  }
  return any ? out : null;
}

function tryParseJsonBlock(inner: string): SceneClockFields | null {
  const trimmed = inner.trim();
  if (!trimmed || trimmed.length > MAX_JSON_LEN) { return null; }
  const fence = String.fromCharCode(96, 96, 96);
  const unfenced = trimmed.replace(new RegExp('^' + fence + '(?:json)?\\s*', 'i'), '').replace(new RegExp('\\s*' + fence + '$'), '').trim();
  try { return validateSceneClockObject(JSON.parse(unfenced)); } catch (e) { return null; }
}

/** 提取文本里 <tag>…</tag> 已闭合片段（不取未闭合的，避免流式中途展示半个数据） */
function closedBlocks(raw: string, tag: string): string[] {
  const openTag = '<' + tag + '>';
  const closeTag = '</' + tag + '>';
  const out: string[] = [];
  let pos = 0;
  for (;;) {
    const start = raw.indexOf(openTag, pos);
    if (start < 0) { break; }
    const end = raw.indexOf(closeTag, start + openTag.length);
    if (end < 0) { break; }
    out.push(raw.slice(start + openTag.length, end));
    pos = end + closeTag.length;
  }
  return out;
}

/**
 * 从一条 AI 消息原文解析场景时计：
 * - 只读取 <introduction>…</introduction> 内的内容（流式未闭合时只认到 <content> 之前）；
 * - 若有多个 <scene_state>，取最后一个合法解析的；坏块不抛错；全空返回 null。
 */
export function parseSceneClockFromRaw(raw: string): SceneClockFields | null {
  if (!raw || typeof raw !== 'string' || raw.indexOf('scene_state') < 0) { return null; }
  const intros = closedBlocks(raw, 'introduction');
  for (let i = intros.length - 1; i >= 0; i--) {
    const r = parseFromIntroInner(intros[i]!);
    if (r) { return r; }
  }
  // 流式：introduction 尚未闭合时，只认 <introduction> 到 <content> 之间的部分
  const openIdx = raw.indexOf('<introduction>');
  if (openIdx >= 0 && raw.indexOf('</introduction>', openIdx) < 0) {
    const contentIdx = raw.indexOf('<content>', openIdx);
    const slice = contentIdx > openIdx ? raw.slice(openIdx, contentIdx) : raw.slice(openIdx);
    return parseFromIntroInner(slice);
  }
  return null;
}

function parseFromIntroInner(inner: string): SceneClockFields | null {
  if (inner.indexOf('<scene_state>') < 0) { return null; }
  const blocks = closedBlocks(inner, 'scene_state');
  for (let i = blocks.length - 1; i >= 0; i--) {
    const r = tryParseJsonBlock(blocks[i]!);
    if (r) { return r; }
  }
  return null;
}

/* ───────── 视图整理（供组件渲染） ───────── */

export type TimeView =
  | { kind: 'clock'; hh: string; mm: string; hasMinute: boolean; text: string }
  | { kind: 'text'; main: string; minor: string; text: string };

export interface SceneClockViewModel extends SceneClockFields {
  weatherKind: SceneWeatherKind;
  weatherLabel: string;
  tint: string;
  tempText: string;
  tempIsNumeric: boolean;
  hasWeather: boolean;
  time: TimeView | null;
  dateMain: string;
  dateCompact: string;
  regionText: string;
  placeText: string;
  placeFull: string;
  flavor: 'modern' | 'classic' | 'arcane';
  kicker: string;
  title: string;
}

function fmtYear(v: string): string { return !v || /年$/.test(v) ? v : (/^-?\d+$/.test(v) ? v + '年' : v); }
function fmtMonth(v: string): string { return !v || /月$/.test(v) ? v : (/^-?\d+$/.test(v) ? v + '月' : v); }
function fmtDay(v: string): string { return !v || /[日号]$/.test(v) ? v : (/^-?\d+$/.test(v) ? v + '日' : v); }
function pad2(n: number): string { return String(Math.round(n)).padStart(2, '0'); }

function buildTimeView(hourRaw: string, minuteRaw: string): TimeView | null {
  if (!hourRaw && !minuteRaw) { return null; }
  const hm = hourRaw.match(/^(\d{1,2})(?:[时点])?$/);
  const mm = minuteRaw.match(/^(\d{1,2})(?:分)?$/);
  if (hm && (!minuteRaw || mm)) {
    const hv = Number(hm[1]);
    const mv = minuteRaw ? Number(mm![1]) : null;
    if (hv >= 0 && hv <= 24 && (mv === null || (mv >= 0 && mv <= 59))) {
      const hh = hv === 24 ? '24' : pad2(hv);
      const text = hh + ':' + (mv === null ? '00' : pad2(mv));
      return { kind: 'clock', hh, mm: mv === null ? '' : pad2(mv), hasMinute: mv !== null, text };
    }
  }
  if (!hourRaw) {
    const main = /^\d+$/.test(minuteRaw) ? minuteRaw + '分' : minuteRaw;
    return { kind: 'text', main, minor: '', text: main };
  }
  if (hm && minuteRaw && !mm && Number(hm[1]) >= 0 && Number(hm[1]) <= 24) {
    const hourText = /[时点]$/.test(hourRaw) ? hourRaw : hourRaw + '时';
    return { kind: 'text', main: hourText, minor: minuteRaw, text: hourText + minuteRaw };
  }
  return { kind: 'text', main: hourRaw, minor: minuteRaw, text: hourRaw + minuteRaw };
}

function buildFlavor(calendar: string, weekday: string, month: string, day: string, hour: string, time: TimeView | null): SceneClockViewModel['flavor'] {
  const tradTime = /[子丑寅卯辰巳午未申酉戌亥]时|[初正]?[一二三四五]刻|[一二三四五]更/.test(hour);
  const tradDate = /(正月|冬月|腊月|初一|初二|初三|初四|初五|初六|初七|初八|初九|初十|廿|卅)/.test(month + day);
  if (/农历|陰曆|阴历|旧历|旧曆|夏历|夏曆|皇历|黄历|干支/.test(calendar)) { return 'classic'; }
  if (/公历|公曆|公元|西历|西曆|格里高利|gregorian/i.test(calendar)) { return (tradTime || tradDate) ? 'classic' : 'modern'; }
  if (tradTime || /休沐|旬休|浣日/.test(weekday)) { return 'classic'; }
  if (calendar) { return 'arcane'; }
  if (tradDate) { return 'classic'; }
  if (time && time.kind === 'clock') { return 'modern'; }
  return time ? 'arcane' : 'modern';
}

export function buildSceneClockView(f: SceneClockFields): SceneClockViewModel | null {
  if (![f.calendar, f.year, f.month, f.day, f.weekday, f.festival, f.hour, f.minute, f.region, f.place, f.weather, f.temperature].some(Boolean)) { return null; }
  const w = classifySceneWeather(f.weather, f.temperature);
  const tempText = f.temperature ? (/^-?\d+(?:\.\d+)?$/.test(f.temperature) ? f.temperature + '°' : f.temperature) : '';
  const tempIsNumeric = /^[+-]?\d+(?:\.\d+)?°$/.test(tempText);
  const time = buildTimeView(f.hour, f.minute);
  const dateMain = [fmtYear(f.year), fmtMonth(f.month), fmtDay(f.day)].filter(Boolean).join('');
  const ym = f.month.replace(/月$/, ''), yd = f.day.replace(/[日号]$/, '');
  const dateCompact = (ym && yd && /^\d{1,2}$/.test(ym) && /^\d{1,2}$/.test(yd))
    ? (f.year && /^-?\d+$/.test(f.year) ? f.year + '.' : '') + pad2(Number(ym)) + '.' + pad2(Number(yd))
    : '';
  const flavor = buildFlavor(f.calendar, f.weekday, f.month, f.day, f.hour, time);
  const regionText = f.region && f.place && f.region === f.place ? '' : f.region;
  const placeText = f.place || f.region;
  const placeFull = [regionText, placeText].filter(Boolean).join(' · ');
  const hasWeather = !!(w.label || tempText);
  const kicker = time && time.kind === 'clock' && time.hasMinute
    ? (Number(time.hh) >= 5 && Number(time.hh) < 8 ? '清晨' : Number(time.hh) < 11 ? '上午' : Number(time.hh) < 13 ? '正午' : Number(time.hh) < 17 ? '午后' : Number(time.hh) < 19 ? '黄昏' : Number(time.hh) < 23 ? '入夜' : '深夜')
    : '此刻';
  const title = [f.calendar, [dateMain, f.weekday].filter(Boolean).join(' · '), f.festival, time ? time.text : '', w.label, tempText, placeFull].filter(Boolean).join(' · ');
  return {
    ...f,
    weatherKind: w.kind, weatherLabel: w.label, tint: WEATHER_TINT[w.kind], tempText, tempIsNumeric, hasWeather,
    time, dateMain, dateCompact, regionText, placeText, placeFull, flavor, kicker, title
  };
}

/**
 * 原地替换消息原文中最后一个 <scene_state>...</scene_state> JSON 块（优先匹配 <introduction> 内）。
 * - 保留 12 个标准中文键；若原块包含 `在场` / `地点ID` 且 extra 未显式覆盖，则无损保留。
 * - 原文中不存在闭合 <scene_state> 块时原样返回。
 */
export function upsertSceneStateInRaw(
  raw: string,
  fields: SceneClockFields,
  extra?: { present?: string[]; locationId?: string | null }
): string {
  if (!raw || typeof raw !== 'string') { return raw; }
  const openTag = '<scene_state>';
  const closeTag = '</scene_state>';
  const findLastSpan = (src: string, offset: number): { start: number; end: number; inner: string } | null => {
    let pos = 0;
    let found: { start: number; end: number; inner: string } | null = null;
    for (;;) {
      const s = src.indexOf(openTag, pos);
      if (s < 0) { break; }
      const e = src.indexOf(closeTag, s + openTag.length);
      if (e < 0) { break; }
      found = { start: offset + s, end: offset + e + closeTag.length, inner: src.slice(s + openTag.length, e) };
      pos = e + closeTag.length;
    }
    return found;
  };
  let span: { start: number; end: number; inner: string } | null = null;
  const introOpen = raw.indexOf('<introduction>');
  if (introOpen >= 0) {
    const introClose = raw.indexOf('</introduction>', introOpen);
    const introEnd = introClose >= 0 ? introClose : raw.length;
    span = findLastSpan(raw.slice(introOpen, introEnd), introOpen);
  }
  if (!span) { span = findLastSpan(raw, 0); }
  if (!span) { return raw; }
  let prevObj: Record<string, unknown> = {};
  try {
    const fence = String.fromCharCode(96, 96, 96);
    const clean = span.inner.trim().replace(new RegExp('^' + fence + '(?:json)?\\s*', 'i'), '').replace(new RegExp('\\s*' + fence + '$'), '').trim();
    const parsed: unknown = JSON.parse(clean);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) { prevObj = parsed as Record<string, unknown>; }
  } catch (e) { prevObj = {}; }
  const out: Record<string, unknown> = {};
  for (const [cn, key] of FIELD_MAP) {
    out[cn] = String((fields as unknown as Record<string, string>)[key] ?? '').trim();
  }
  if (extra && extra.present !== undefined) {
    if (extra.present.length) { out['在场'] = extra.present.slice(); }
  } else if (Array.isArray(prevObj['在场'])) {
    out['在场'] = prevObj['在场'];
  }
  if (extra && extra.locationId !== undefined) {
    if (extra.locationId) { out['地点ID'] = extra.locationId; }
  } else if (prevObj['地点ID'] !== undefined && prevObj['地点ID'] !== null && String(prevObj['地点ID']).trim()) {
    out['地点ID'] = prevObj['地点ID'];
  }
  return raw.slice(0, span.start) + openTag + JSON.stringify(out) + closeTag + raw.slice(span.end);
}
