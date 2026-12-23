/**
 * 「场景时计」：无卡片、融进背景的场景题记。
 * 数据来自每条 AI 回复 `<introduction>` 里的场景 JSON；12 个字段均允许字符串、数字、null、undefined 或空串。
 * 根据历法/时刻自动落到三种画面语言：现代（天光）、古风（墨笺）、奇幻（星盘）；配色、字族与纹理由皮肤令牌决定。
 */
import * as React from 'react';
import type { SceneData } from './samples';

type WeatherKind = 'sun' | 'moon' | 'cloud' | 'partly' | 'rain' | 'snow' | 'thunder' | 'fog' | 'wind' | 'temp' | 'spark';
type Daypart = 'dawn' | 'day' | 'dusk' | 'night' | 'unknown';
export type SceneFlavor = 'modern' | 'classic' | 'arcane';

export interface ClockTimeView {
  kind: 'clock' | 'text';
  hh?: string; mm?: string; hasMinute?: boolean;
  main?: string; minor?: string; raw: string;
}

export interface SceneClockView {
  calendar: string; year: string; month: string; day: string; weekday: string; festival: string;
  hour: string; minute: string; region: string; place: string; weather: string; temperature: string;
  dateMain: string; dateLine: string; time: ClockTimeView | null;
  weatherKind: WeatherKind | ''; tempText: string; hasWeather: boolean;
  variant: 'clock' | 'date' | 'meta'; flavor: SceneFlavor; daypart: Daypart;
  placeText: string; regionText: string; title: string; kicker: string;
}

function hasOwn(obj: object, key: string): boolean { return Object.prototype.hasOwnProperty.call(obj, key); }
function str(v: unknown): string {
  if (typeof v === 'number') { return Number.isFinite(v) ? String(v) : ''; }
  if (typeof v === 'string') { return v.trim(); }
  return '';
}
function readField(raw: SceneData | null | undefined, cn: string, en: string): string {
  if (!raw || typeof raw !== 'object') { return ''; }
  if (hasOwn(raw, cn)) { return str(raw[cn]); }
  if (hasOwn(raw, en)) { return str(raw[en]); }
  return '';
}

function fmtYear(v: string): string {
  if (!v) { return ''; }
  if (/年$/.test(v)) { return v; }
  return /^-?\d+$/.test(v) ? v + '年' : v;
}
function fmtMonth(v: string): string {
  if (!v) { return ''; }
  if (/月$/.test(v)) { return v; }
  return /^-?\d+(?:\.\d+)?$/.test(v) ? v + '月' : v;
}
function fmtDay(v: string): string {
  if (!v) { return ''; }
  if (/[日号]$/.test(v)) { return v; }
  return /^-?\d+(?:\.\d+)?$/.test(v) ? v + '日' : v;
}
function periodOf(hour: number): string {
  if (hour >= 5 && hour < 8) { return '清晨'; }
  if (hour >= 8 && hour < 11) { return '上午'; }
  if (hour >= 11 && hour < 13) { return '正午'; }
  if (hour >= 13 && hour < 17) { return '午后'; }
  if (hour >= 17 && hour < 19) { return '黄昏'; }
  if (hour >= 19 && hour < 23) { return '入夜'; }
  return '深夜';
}
function pad2(n: number): string { return String(Math.round(n)).padStart(2, '0'); }

function buildTime(hourRaw: string, minuteRaw: string): ClockTimeView | null {
  if (!hourRaw && !minuteRaw) { return null; }
  const hm = hourRaw.match(/^(\d{1,2})(?:[时点])?$/);
  const mm = minuteRaw.match(/^(\d{1,2})(?:分)?$/);
  if (hm && (!minuteRaw || mm)) {
    const hv = Number(hm[1]);
    const mv = minuteRaw ? Number(mm![1]) : null;
    if (hv >= 0 && hv <= 24 && (mv === null || (mv >= 0 && mv <= 59))) {
      const raw = hourRaw + (minuteRaw ? (hourRaw.endsWith('时') ? '' : '时') + minuteRaw : '');
      return { kind: 'clock', hh: hv === 24 ? '24' : pad2(hv), mm: mv === null ? '' : pad2(mv), hasMinute: mv !== null, raw };
    }
  }
  if (!hourRaw) {
    return { kind: 'text', main: /^\d+$/.test(minuteRaw) ? minuteRaw + '分' : minuteRaw, minor: '', raw: minuteRaw };
  }
  if (hm && minuteRaw && !mm && Number(hm[1]) >= 0 && Number(hm[1]) <= 24) {
    const hourText = /[时点]$/.test(hourRaw) ? hourRaw : hourRaw + '时';
    return { kind: 'text', main: hourText, minor: minuteRaw, raw: hourText + minuteRaw };
  }
  return { kind: 'text', main: hourRaw, minor: minuteRaw, raw: hourRaw + minuteRaw };
}
function fmtTemp(v: string): string {
  if (!v) { return ''; }
  return /^-?\d+(?:\.\d+)?$/.test(v) ? v + '°' : v;
}
function pickWeatherKind(weather: string, temp: string): WeatherKind | '' {
  if (weather) {
    if (/[雷電电闪閃霹雳霹靂]/.test(weather)) { return 'thunder'; }
    if (/[雪霜冰雹霰]/.test(weather)) { return 'snow'; }
    if (/[雨霡霂霏霖]/.test(weather)) { return 'rain'; }
    if (/[雾霧霾烟煙]/.test(weather)) { return 'fog'; }
    if (/[风風]/.test(weather)) { return 'wind'; }
    if (/[夜月星]/.test(weather)) { return 'moon'; }
    if (/[晴日阳陽骄驕烈]/.test(weather)) { return 'sun'; }
    if (/[云雲阴陰霭靄]/.test(weather)) { return 'cloud'; }
    return 'spark';
  }
  return temp ? 'temp' : '';
}
function pickDaypart(time: ClockTimeView | null, hourRaw: string, weather: string): Daypart {
  if (time && time.kind === 'clock' && time.hh) {
    const h = Number(time.hh);
    if (h >= 5 && h < 8) { return 'dawn'; }
    if (h >= 8 && h < 17) { return 'day'; }
    if (h >= 17 && h < 20) { return 'dusk'; }
    return 'night';
  }
  const src = hourRaw + ' ' + weather;
  if (/清晨|黎明|拂晓|破晓|晨|东方泛白/.test(src)) { return 'dawn'; }
  if (/黄昏|傍晚|日落|暮色|夕阳|残阳/.test(src)) { return 'dusk'; }
  if (/夜|三更|子时|子夜|深夜|月|星/.test(src)) { return 'night'; }
  if (/午|日中|白昼|正午|晴|日/.test(src)) { return 'day'; }
  return 'unknown';
}
function detectFlavor(calendar: string, weekday: string, month: string, day: string, hour: string, time: ClockTimeView | null): SceneFlavor {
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

export function normalizeScene(raw: SceneData | null | undefined): SceneClockView | null {
  const calendar = readField(raw, '历法', 'calendar');
  const year = readField(raw, '年', 'year');
  const month = readField(raw, '月', 'month');
  const day = readField(raw, '日', 'day');
  const weekday = readField(raw, '星期', 'weekday');
  const festival = readField(raw, '节日', 'festival');
  const hour = readField(raw, '时', 'hour');
  const minute = readField(raw, '分', 'minute');
  const region = readField(raw, '区域', 'region');
  const place = readField(raw, '地点', 'place');
  const weather = readField(raw, '天气', 'weather');
  const temperature = readField(raw, '温度', 'temperature');
  const any = [calendar, year, month, day, weekday, festival, hour, minute, region, place, weather, temperature].some(Boolean);
  if (!any) { return null; }
  const dateMain = [fmtYear(year), fmtMonth(month), fmtDay(day)].filter(Boolean).join('');
  const dateLine = [dateMain, weekday].filter(Boolean).join(' · ');
  const time = buildTime(hour, minute);
  const tempText = fmtTemp(temperature);
  const hasWeather = !!(weather || tempText);
  const weatherKind = pickWeatherKind(weather, tempText);
  const variant: SceneClockView['variant'] = time ? 'clock' : (dateMain || weekday) ? 'date' : 'meta';
  const flavor = detectFlavor(calendar, weekday, month, day, hour, time);
  const daypart = pickDaypart(time, hour, weather);
  const kicker = time && time.kind === 'clock' ? periodOf(Number(time.hh)) : '此刻';
  const regionText = region && place && region === place ? '' : region;
  const placeText = place || region;
  const timeText = time ? (time.kind === 'clock' ? (time.hh + (time.hasMinute ? ':' + time.mm : '时')) : (time.main || '') + (time.minor ? (time.main && /[时点更刻]$/.test(time.main) ? '' : ' ') + time.minor : '')) : '';
  const title = [calendar, dateLine, festival, timeText, weather, tempText, regionText, placeText].filter(Boolean).join(' · ');
  return {
    calendar, year, month, day, weekday, festival, hour, minute, region, place, weather, temperature,
    dateMain, dateLine, time, weatherKind, tempText, hasWeather, variant, flavor, daypart,
    placeText, regionText, title, kicker
  };
}

/* ───────── 天气与星象小图形 ───────── */
function SunRays() {
  const rays: React.ReactNode[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r1 = i % 2 === 0 ? 12.8 : 13.2;
    const r2 = i % 2 === 0 ? 17.2 : 16.0;
    rays.push(<line key={i} x1={(24 + Math.cos(a) * r1).toFixed(2)} y1={(24 + Math.sin(a) * r1).toFixed(2)} x2={(24 + Math.cos(a) * r2).toFixed(2)} y2={(24 + Math.sin(a) * r2).toFixed(2)} />);
  }
  return <g className="sc-spin">{rays}</g>;
}
function CloudShape({ lift = false }: { lift?: boolean }) {
  return (
    <g className={lift ? 'sc-cloud sc-cloud--lift' : 'sc-cloud'}>
      <path d="M15.2 33.2h17.6a6.6 6.6 0 0 0 1.5-13.03 9.8 9.8 0 0 0-18.9 2.23 6.8 6.8 0 0 0-.2 10.8Z" />
    </g>
  );
}
function WeatherIcon({ kind }: { kind: WeatherKind }) {
  const common = {
    viewBox: '0 0 48 48', className: 'sc-glyph sc-glyph--' + kind, 'aria-hidden': true as const, focusable: 'false' as const,
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const
  };
  switch (kind) {
    case 'sun':
      return <svg {...common}><circle className="sc-sun-halo" cx="24" cy="24" r="11.6" /><circle className="sc-sun-core" cx="24" cy="24" r="6.6" /><SunRays /></svg>;
    case 'moon':
      return <svg {...common}><path className="sc-moon-body" d="M30.6 11.4a13 13 0 1 0 7.2 21.4 11.1 11.1 0 0 1-7.2-21.4Z" /><path className="sc-star sc-star--a" d="M35.4 11.1l1.1 2.7 2.7 1.1-2.7 1.1-1.1 2.7-1.1-2.7-2.7-1.1 2.7-1.1Z" /><circle className="sc-star sc-star--b" cx="14.6" cy="17.2" r="1.05" /></svg>;
    case 'cloud':
      return <svg {...common}><CloudShape /></svg>;
    case 'partly':
      return <svg {...common}><g className="sc-partly-sun"><circle className="sc-sun-core" cx="16" cy="16" r="4.4" /><line x1="16" y1="7.6" x2="16" y2="9.6" /><line x1="16" y1="22.4" x2="16" y2="24.4" /><line x1="7.6" y1="16" x2="9.6" y2="16" /><line x1="22.4" y1="16" x2="24.4" y2="16" /></g><g transform="translate(4.8 5.2) scale(.9)"><CloudShape /></g></svg>;
    case 'rain':
      return <svg {...common}><CloudShape lift /><line className="sc-drop sc-drop--a" x1="18.5" y1="34.5" x2="16.8" y2="39.2" /><line className="sc-drop sc-drop--b" x1="25.5" y1="34.5" x2="23.8" y2="39.2" /><line className="sc-drop sc-drop--c" x1="32" y1="34.5" x2="30.3" y2="39.2" /></svg>;
    case 'snow':
      return <svg {...common}><CloudShape lift /><circle className="sc-flake sc-flake--a" cx="18" cy="37" r="1.3" fill="currentColor" stroke="none" /><circle className="sc-flake sc-flake--b" cx="25" cy="40" r="1.15" fill="currentColor" stroke="none" /><circle className="sc-flake sc-flake--c" cx="32" cy="36.5" r="1.3" fill="currentColor" stroke="none" /><path className="sc-flake sc-flake--d" d="M22 35.2l1.4 1.4m0-1.4L22 36.6" /></svg>;
    case 'thunder':
      return <svg {...common}><CloudShape lift /><path className="sc-bolt" d="M26 30.3l-5.4 7.5h4.3l-1.5 6.1 7.2-8.9h-4.4l2-4.7Z" /></svg>;
    case 'fog':
      return <svg {...common}><path className="sc-fogline sc-fogline--a" d="M11 17.5h21" /><path className="sc-fogline sc-fogline--b" d="M16.5 24h20.5" /><path className="sc-fogline sc-fogline--c" d="M12 30.5h23" /><path className="sc-fogline sc-fogline--d" d="M18.5 36h12" /></svg>;
    case 'wind':
      return <svg {...common}><path className="sc-windline sc-windline--a" d="M9.5 20.5h18.2c3.8 0 4.4-5.4.8-5.4-1.9 0-2.9 1.1-2.9 2.5" /><path className="sc-windline sc-windline--b" d="M9.5 27.5h23.2c4.1 0 4.9 5.9 1.1 5.9-2.1 0-3.1-1.3-3.1-2.7" /><path className="sc-windline sc-windline--c" d="M13.5 34.5h12.2" /></svg>;
    case 'temp':
      return <svg {...common}><path d="M21.2 30.2V13.8a3.1 3.1 0 0 1 6.2 0v16.4a5.4 5.4 0 1 1-6.2 0Z" /><path d="M24.3 22v10.4" /><circle cx="24.3" cy="34.2" r="2.05" fill="currentColor" stroke="none" /><circle cx="33.8" cy="14.6" r="2.1" /><path d="M15.8 17.5h2M15.8 22.5h2M15.8 27.5h2" opacity=".55" /></svg>;
    default:
      return <svg {...common}><path className="sc-spark-main" d="M24 10.5l2.9 10.6L37.5 24l-10.6 2.9L24 37.5l-2.9-10.6L10.5 24l10.6-2.9Z" /><circle cx="36.5" cy="12.5" r="1.3" fill="currentColor" stroke="none" /><circle cx="12.5" cy="36" r="1" fill="currentColor" stroke="none" /></svg>;
  }
}

function WeatherParticles({ kind }: { kind: WeatherKind | '' }): React.ReactNode {
  if (kind === 'rain' || kind === 'thunder') {
    const lines: Array<[number, number, number]> = [[520, 42, 2], [556, 86, 4], [598, 28, 1], [642, 114, 3], [684, 54, 5], [730, 140, 2], [774, 34, 4], [816, 96, 1], [858, 144, 3], [888, 58, 2], [566, 168, 3], [712, 188, 1]];
    return <g className="sc-particles sc-particles--rain">{lines.map(([x, y, o], i) => <line key={i} className="sc-rainline" x1={x} y1={y} x2={x - 9} y2={y + 26} style={{ animationDelay: (i * 0.23) + 's', opacity: 0.18 + o * 0.035 }} />)}</g>;
  }
  if (kind === 'snow') {
    const dots: Array<[number, number, number]> = [[520, 36, 2.2], [565, 78, 1.6], [606, 28, 2], [648, 104, 1.4], [690, 48, 2.4], [738, 124, 1.8], [780, 36, 1.5], [826, 88, 2.2], [864, 136, 1.6], [548, 146, 1.5], [636, 174, 2], [746, 184, 1.6], [878, 40, 1.8]];
    return <g className="sc-particles sc-particles--snow">{dots.map(([x, y, r], i) => <circle key={i} className="sc-snowdot" cx={x} cy={y} r={r} style={{ animationDelay: (i * 0.31) + 's' }} />)}</g>;
  }
  if (kind === 'fog') {
    return <g className="sc-particles sc-particles--fog"><ellipse className="sc-fogband" cx="700" cy="66" rx="180" ry="13" /><ellipse className="sc-fogband" cx="760" cy="112" rx="200" ry="18" style={{ animationDelay: '1.4s' }} /><ellipse className="sc-fogband" cx="640" cy="158" rx="160" ry="12" style={{ animationDelay: '2.6s' }} /></g>;
  }
  if (kind === 'wind') {
    return <g className="sc-particles sc-particles--wind"><path className="sc-windstroke" d="M520 70 C 610 44, 700 74, 880 54" /><path className="sc-windstroke" d="M570 120 C 670 96, 760 132, 892 106" style={{ animationDelay: '1.1s' }} /><path className="sc-windstroke" d="M600 178 C 690 158, 760 184, 860 168" style={{ animationDelay: '2.1s' }} /></g>;
  }
  if (kind === 'sun' || kind === 'partly' || kind === 'moon' || kind === 'cloud') {
    const dots: Array<[number, number, number]> = [[548, 56, 1.3], [604, 96, 1.0], [660, 38, 1.4], [838, 44, 1.2], [874, 86, 1.0], [590, 150, 1.0]];
    return <g className="sc-particles sc-particles--motes">{dots.map(([x, y, r], i) => <circle key={i} className="sc-mote" cx={x} cy={y} r={r} style={{ animationDelay: (i * 0.6) + 's' }} />)}</g>;
  }
  return null;
}

/* ───────── 三种画面语言 ───────── */
function ModernArt({ kind }: { kind: WeatherKind | '' }) {
  return (
    <svg className="sc-svg sc-svg--modern" viewBox="0 0 900 260" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <g className="sc-modern-field">
        <circle className="sc-modern-orb" cx="802" cy="108" r="70" />
        <circle className="sc-modern-ring sc-modern-ring--a" cx="802" cy="108" r="94" pathLength="120" />
        <circle className="sc-modern-ring sc-modern-ring--b sc-rot-slow" cx="802" cy="108" r="130" pathLength="180" />
        <path className="sc-modern-horizon" d="M-20 224 C 140 188, 290 232, 460 212 S 760 176, 920 202" />
        <path className="sc-modern-horizon sc-modern-horizon--soft" d="M-20 244 C 160 222, 330 248, 510 232 S 780 208, 920 220" />
        <path className="sc-modern-horizon sc-modern-horizon--accent" d="M360 244 C 500 214, 704 212, 920 230" />
      </g>
      <g className="sc-modern-stars"><circle cx="486" cy="58" r="1.5" /><circle cx="544" cy="92" r="1.1" /><circle cx="588" cy="42" r="1.2" /><circle cx="634" cy="130" r="1" /><circle cx="742" cy="40" r="1.2" /><circle cx="864" cy="62" r="1.4" /></g>
      <WeatherParticles kind={kind} />
    </svg>
  );
}

function ClassicArt({ kind }: { kind: WeatherKind | '' }) {
  return (
    <svg className="sc-svg sc-svg--classic" viewBox="0 0 900 260" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <circle className="sc-classic-moon-ring" cx="758" cy="96" r="58" />
      <circle className="sc-classic-moon" cx="758" cy="96" r="45" />
      <g className="sc-ink sc-ink--far"><path d="M238 260 C 302 220, 366 212, 426 226 C 474 190, 540 182, 594 206 C 654 158, 716 154, 770 180 C 816 152, 862 148, 920 166 L920 260 Z" /></g>
      <g className="sc-ink sc-ink--mid"><path d="M424 260 C 486 228, 546 222, 598 238 C 650 210, 712 204, 760 218 C 810 190, 862 188, 920 206 L920 260 Z" /></g>
      <g className="sc-ink sc-ink--near"><path d="M-20 246 C 100 232, 190 240, 272 252 C 336 242, 392 242, 452 254 L452 260 L-20 260 Z" /></g>
      <g className="sc-cloud-wisps"><path className="sc-wisp sc-wisp--a" d="M78 196 C 122 184, 168 188, 202 194 C 226 186, 252 188, 274 196" /><path className="sc-wisp sc-wisp--b" d="M510 66 C 544 56, 574 58, 598 66" /><path className="sc-wisp sc-wisp--c" d="M596 128 C 644 118, 690 120, 726 130" /></g>
      <g className="sc-reeds"><path d="M94 254 C 96 226, 90 206, 82 188" /><path d="M112 254 C 116 232, 122 216, 130 202" /><path d="M128 254 C 128 236, 126 220, 122 208" /><path d="M82 254 C 76 234, 68 222, 56 214" /></g>
      <WeatherParticles kind={kind} />
    </svg>
  );
}

function ArcaneArt({ kind }: { kind: WeatherKind | '' }) {
  const ticks: React.ReactNode[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI * 2) / 24;
    const major = i % 6 === 0;
    const r1 = major ? 101 : 105;
    const r2 = major ? 117 : 113;
    ticks.push(<line key={i} className={major ? 'sc-astro-tick sc-astro-tick--major' : 'sc-astro-tick'} x1={(Math.cos(a) * r1).toFixed(2)} y1={(Math.sin(a) * r1).toFixed(2)} x2={(Math.cos(a) * r2).toFixed(2)} y2={(Math.sin(a) * r2).toFixed(2)} />);
  }
  return (
    <svg className="sc-svg sc-svg--arcane" viewBox="0 0 900 260" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <g className="sc-astro" transform="translate(802 108)">
        <circle className="sc-astro-orb" r="43" />
        <circle className="sc-astro-ring sc-astro-ring--accent" r="64" pathLength="120" />
        <circle className="sc-astro-ring sc-astro-ring--dash sc-rot-slow" r="94" pathLength="180" />
        <circle className="sc-astro-ring sc-astro-ring--outer sc-rot-rev" r="126" pathLength="240" />
        <g className="sc-astro-ticks">{ticks}</g>
      </g>
      <g className="sc-constellation">
        <path d="M398 62 L452 86 L512 62 L570 94 L622 74" /><path d="M486 184 L540 160 L598 176 L646 150" /><path d="M58 84 L94 102 L124 78 L162 98" />
        <circle cx="398" cy="62" r="2" /><circle cx="452" cy="86" r="1.5" /><circle cx="512" cy="62" r="2.2" /><circle cx="570" cy="94" r="1.4" /><circle cx="622" cy="74" r="1.8" />
        <circle cx="486" cy="184" r="1.8" /><circle cx="540" cy="160" r="1.4" /><circle cx="598" cy="176" r="2" /><circle cx="646" cy="150" r="1.4" />
        <circle cx="58" cy="84" r="1.6" /><circle cx="94" cy="102" r="2" /><circle cx="124" cy="78" r="1.4" /><circle cx="162" cy="98" r="1.8" />
      </g>
      <WeatherParticles kind={kind} />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg className="sc-pin" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M8 1.5a4.5 4.5 0 0 0-4.5 4.5c0 3.3 3.7 7.2 4.2 7.7a.4.4 0 0 0 .6 0c.5-.5 4.2-4.4 4.2-7.7A4.5 4.5 0 0 0 8 1.5Zm0 6.2a1.6 1.6 0 1 1 0-3.2 1.6 1.6 0 0 1 0 3.2Z" />
    </svg>
  );
}

function renderTime(tv: ClockTimeView) {
  if (tv.kind === 'clock') {
    return (
      <div className="sc-time sc-time--digits" data-k-part="time">
        <span className="sc-hh">{tv.hh}</span>
        {tv.hasMinute ? (<><span className="sc-colon" data-k-part="colon" aria-hidden="true">:</span><span className="sc-mm">{tv.mm}</span></>) : (<span className="sc-unit" data-k-part="unit">时</span>)}
      </div>
    );
  }
  return (
    <div className="sc-time sc-time--text" data-k-part="time">
      <span className={'sc-text-main' + ((tv.main || '').length > 5 ? ' sc-text-main--long' : '')} data-k-part="main">{tv.main}</span>
      {tv.minor ? <span className="sc-text-minor" data-k-part="minor">{tv.minor}</span> : null}
    </div>
  );
}

function renderWeather(v: SceneClockView, hero = false) {
  if (!v.hasWeather) { return null; }
  const notemp = !v.tempText;
  const tempNumeric = /^[+\-−]?\d+(?:\.\d+)?\s*(?:°|℃|°C|C|F)?$/i.test(v.tempText);
  const tempCls = 'sc-temp' + (!tempNumeric && Array.from(v.tempText).length > 4 ? ' sc-temp--long' : '');
  return (
    <div className={'sc-weather' + (hero ? ' sc-weather--hero' : '') + (notemp ? ' sc-weather--notemp' : '')} data-k-part="weather">
      <div className="sc-glyph-wrap" data-k-part="glyph"><WeatherIcon kind={v.weatherKind || 'spark'} /></div>
      <div className="sc-weather-text">
        {v.tempText ? <span className={tempCls} data-k-part="temp" title={v.temperature}>{v.tempText}</span> : null}
        {v.weather ? <span className="sc-cond" data-k-part="condition" title={v.weather}>{v.weather}</span> : null}
      </div>
    </div>
  );
}

export function SceneClock({ data, className = '' }: { data: SceneData | null | undefined; className?: string }) {
  const v = React.useMemo(() => normalizeScene(data), [data]);
  if (!v) { return null; }
  const showCalendar = !!v.calendar;
  const showTopDate = v.variant === 'clock' && !!v.dateLine;
  const showTop = showCalendar || showTopDate || !!v.festival;
  const showPlace = !!(v.regionText || v.placeText);
  const placeTitle = [v.regionText, v.placeText].filter(Boolean).join(' · ');
  const seal = v.flavor === 'classic' && v.festival && Array.from(v.festival).length <= 4;
  return (
    <div className={'sc-host ' + className}>
      <section
        className="sc"
        data-k="msg-clock"
        data-k-part="shell"
        data-variant={v.variant}
        data-flavor={v.flavor}
        data-daypart={v.daypart}
        data-weather-kind={v.weatherKind || 'none'}
        data-has-weather={v.hasWeather ? '1' : '0'}
        aria-label={'场景时计：' + v.title}
        title={v.title}
      >
        <span className="sc-wash" aria-hidden="true" />
        <div className="sc-art" aria-hidden="true">
          {v.flavor === 'classic' ? <ClassicArt kind={v.weatherKind} /> : v.flavor === 'arcane' ? <ArcaneArt kind={v.weatherKind} /> : <ModernArt kind={v.weatherKind} />}
        </div>
        <div className="sc-content">
          {showTop ? (
            <div className="sc-top" data-k-part="head">
              <div className="sc-top-left">
                {showCalendar ? <span className="sc-cal" data-k-part="calendar">{v.calendar}</span> : null}
                {showTopDate ? <span className="sc-date" data-k-part="date">{v.dateLine}</span> : null}
              </div>
              {v.festival ? (
                seal ? <span className="sc-seal" data-k-part="festival" title={v.festival}><span>{v.festival}</span></span>
                  : <span className="sc-festival" data-k-part="festival" title={v.festival}><span className="sc-fest-mark" aria-hidden="true">✦</span>{v.festival}</span>
              ) : null}
            </div>
          ) : null}

          {v.variant === 'clock' ? (
            <div className="sc-hero" data-k-part="main">
              <div className="sc-clock" data-k-part="clock">
                <div className="sc-kicker" data-k-part="kicker"><span className="sc-kicker-line" aria-hidden="true" />{v.kicker}</div>
                {renderTime(v.time!)}
              </div>
              {renderWeather(v)}
            </div>
          ) : null}

          {v.variant === 'date' ? (
            <div className="sc-hero sc-hero--date" data-k-part="main">
              <div className="sc-clock sc-clock--date" data-k-part="clock">
                <div className="sc-kicker" data-k-part="kicker"><span className="sc-kicker-line" aria-hidden="true" />此刻</div>
                <div className="sc-datehero" data-k-part="datehero">{v.dateLine}</div>
              </div>
              {renderWeather(v)}
            </div>
          ) : null}

          {v.variant === 'meta' ? (
            <div className="sc-hero sc-hero--meta" data-k-part="main">
              {v.hasWeather ? (
                <div className="sc-clock sc-clock--meta" data-k-part="clock">
                  <div className="sc-kicker" data-k-part="kicker"><span className="sc-kicker-line" aria-hidden="true" />此刻</div>
                  {renderWeather(v, true)}
                </div>
              ) : null}
            </div>
          ) : null}

          {showPlace ? (
            <div className="sc-foot" data-k-part="place-row">
              <span className="sc-rule" aria-hidden="true" />
              <div className="sc-place-line">
                <PinIcon />
                <span className="sc-loc" title={placeTitle}>
                  {v.regionText ? <span className="sc-region" data-k-part="region">{v.regionText}</span> : null}
                  {v.regionText && v.placeText ? <span className="sc-loc-sep" aria-hidden="true">·</span> : null}
                  {v.placeText ? <span className="sc-place" data-k-part="place">{v.placeText}</span> : null}
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
