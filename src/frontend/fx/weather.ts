/**
 * 全屏天气投影（场景时计驱动，显示面板「外观表现」里开关 / 轻中强三档）。
 * ----------------------------------------------------------------------------
 * 数据：聊天前端从最新一条带时计的有效回复里取天气，publishSceneWeather() 写入本模块的按文档存储；
 * 显示：WeatherFx 挂在运行库 <kami-layer> 的 Shadow DOM 最前面，整屏铺一层 canvas（pointer-events:none，在面板/弹窗下面）。
 * 24 种天气类型全部有对应表现：
 *   rain 雨（细雨/雨/暴雨/雷雨，雷雨带极轻的远闪）· sleet 雨夹雪 · snow 雪/暴雪（斜吹）
 *   fog 雾 · haze 霾尘 · cloud 多云/少云 · sun 晴日光线与浮尘 · moon 月夜星点
 *   frost 霜晶（写实窗霜）· cold 冷息（窗霜 + 冷雾）· heat 热浪余烬 · leaves 微风落叶/大风卷叶
 *   magic 灵光 · weird 异象光环 · toxic 孢子毒雾 · indoor 室内微尘 · other 其他：中性微光
 * 只动 canvas 自己的像素，不改聊天 DOM；不看滚动位置（永远跟当前场景 = 最新有效时计）；
 * 关闭天气条目 / 消息前端停止 / 无天气 / 关闭开关 / 动效非「完整」/ 系统减少动态 / 页面隐藏 时自动停表清屏。
 */

import { WEATHER_TINT, type SceneWeatherKind } from '../message/scene-clock';
import type { WeatherData } from '../../scripts/_scene-weather.js';

export type WeatherLevel = 'light' | 'medium' | 'strong';
export type WeatherMotion = 'full' | 'calm' | 'off';

export const WEATHER_LEVELS: readonly WeatherLevel[] = ['light', 'medium', 'strong'];
export const WEATHER_FX_KEY = 'kami.weatherfx';
export const WEATHER_FX_LEVEL_KEY = 'kami.weatherfx.level';
export const WEATHER_FX_EVENT = 'kami:weatherfx-changed';
export const WEATHER_SIGNAL_EVENT = 'kami:scene-weather';

export interface SceneWeatherSignal {
  atmosphere?: WeatherData;
  environment?: string;
  night?: boolean;
  season?: string;
  kind: SceneWeatherKind;
  label: string;
  tint: string;
  flavor: 'modern' | 'classic' | 'arcane';
}

export type WeatherFamily =
  | 'rain' | 'sleet' | 'snow' | 'fog' | 'haze' | 'cloud' | 'sun' | 'moon'
  | 'frost' | 'cold' | 'heat' | 'leaves' | 'magic' | 'weird' | 'toxic' | 'indoor' | 'other';

export interface WeatherFxSpec { family: WeatherFamily; intensity: number }

/** 每种天气视觉类型 → 效果族与强度（intensity 只影响粒子数量与速度，和显示面板的轻/中/强三档相乘） */
export const WEATHER_FX_SPEC: Record<SceneWeatherKind, WeatherFxSpec> = {
  sun: { family: 'sun', intensity: 1 },
  moon: { family: 'moon', intensity: 1 },
  partly: { family: 'cloud', intensity: 0.55 },
  cloud: { family: 'cloud', intensity: 1.25 },
  drizzle: { family: 'rain', intensity: 0.5 },
  rain: { family: 'rain', intensity: 1 },
  downpour: { family: 'rain', intensity: 1.75 },
  thunder: { family: 'rain', intensity: 1.5 },
  sleet: { family: 'sleet', intensity: 1 },
  snow: { family: 'snow', intensity: 1 },
  blizzard: { family: 'snow', intensity: 1.8 },
  frost: { family: 'frost', intensity: 1 },
  fog: { family: 'fog', intensity: 1 },
  haze: { family: 'haze', intensity: 1 },
  breeze: { family: 'leaves', intensity: 0.55 },
  gale: { family: 'leaves', intensity: 1.7 },
  cold: { family: 'cold', intensity: 1 },
  heat: { family: 'heat', intensity: 1 },
  /* 极光已移除：天象类词（极光 / 流星 / 晚霞……）走「其他」的中性微光兜底，不再有极光光带 */
  celestial: { family: 'other', intensity: 1 },
  magic: { family: 'magic', intensity: 1 },
  weird: { family: 'weird', intensity: 1 },
  toxic: { family: 'toxic', intensity: 1 },
  indoor: { family: 'indoor', intensity: 1 },
  other: { family: 'other', intensity: 1 }
};

/** 三档强度倍率：轻档是默认档（约一半的粒子、低一点的速度），强档更满但仍有上限 */
export const WEATHER_LEVEL_SCALE: Record<WeatherLevel, number> = { light: 0.64, medium: 1, strong: 1.6 };

/* ───────────────────────── 当前天气（按文档共享） ───────────────────────── */

const latestByDoc = new WeakMap<Document, SceneWeatherSignal | null>();

function sameSignal(a: SceneWeatherSignal | null, b: SceneWeatherSignal | null): boolean {
  if (!a || !b) { return a === b; }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 聊天前端发布当前场景天气（null = 现在没有有效天气）。同值不重复广播。 */
export function publishSceneWeather(doc: Document, signal: SceneWeatherSignal | null): void {
  const prev = latestByDoc.get(doc) || null;
  if (sameSignal(prev, signal)) { return; }
  latestByDoc.set(doc, signal);
  try {
    const W = doc.defaultView;
    const Ctor: typeof CustomEvent = (W && W.CustomEvent) || CustomEvent;
    doc.dispatchEvent(new Ctor(WEATHER_SIGNAL_EVENT, { detail: signal }));
  } catch (e) { /* 无事件环境（测试桩） */ }
}

export function currentSceneWeather(doc: Document): SceneWeatherSignal | null {
  return latestByDoc.get(doc) || null;
}

export function readWeatherFxEnabled(doc: Document): boolean {
  try { return (doc.defaultView && doc.defaultView.localStorage.getItem(WEATHER_FX_KEY)) !== '0'; } catch (e) { return true; }
}

export function readWeatherFxLevel(doc: Document): WeatherLevel {
  try {
    const v = doc.defaultView && doc.defaultView.localStorage.getItem(WEATHER_FX_LEVEL_KEY);
    if (v === 'medium' || v === 'strong') { return v; }
  } catch (e) { /* 无存储 */ }
  return 'light';
}

/* ───────────────────────── 颜色 ───────────────────────── */

export interface Rgb { r: number; g: number; b: number }

const clamp255 = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
const mix = (a: Rgb, b: Rgb, t: number): Rgb => ({ r: clamp255(a.r + (b.r - a.r) * t), g: clamp255(a.g + (b.g - a.g) * t), b: clamp255(a.b + (b.b - a.b) * t) });
const rgba = (c: Rgb, a: number): string => 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';

function hexToRgb(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) { return null; }
  let h = m[1]!;
  if (h.length === 3) { h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!; }
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

function parseCssRgb(value: string): Rgb | null {
  const s = String(value || '').trim();
  const hex = hexToRgb(s);
  if (hex) { return hex; }
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
  if (m) { return { r: clamp255(Number(m[1])), g: clamp255(Number(m[2])), b: clamp255(Number(m[3])) }; }
  return null;
}

interface Palette { ink: Rgb; accent: Rgb; tint: Rgb; mode: 'light' | 'dark' }

function fallbackPalette(mode: 'light' | 'dark', tint: string): Palette {
  return {
    ink: mode === 'light' ? { r: 30, g: 32, b: 36 } : { r: 228, g: 232, b: 238 },
    accent: mode === 'light' ? { r: 86, g: 104, b: 124 } : { r: 147, g: 168, b: 187 },
    tint: hexToRgb(tint) || { r: 120, g: 130, b: 150 },
    mode
  };
}

/* ───────────────────────── 粒子模型 ───────────────────────── */

type Shape = 'drop' | 'pellet' | 'flake' | 'crystal' | 'mote' | 'spark' | 'orb' | 'blob' | 'leaf' | 'streak' | 'ring';

interface Particle {
  shape: Shape;
  x: number; y: number;
  vx: number; vy: number;
  size: number;
  len: number;
  alpha: number;
  rgb: Rgb;
  phase: number;
  freq: number;
  sway: number;
  rot: number;
  rotV: number;
  tw: number;
  age: number;
  life: number;
  wrapX: boolean;
  wrapY: boolean;
  impactY?: number;
}

interface SceneState {
  kind: SceneWeatherKind;
  family: WeatherFamily;
  level: WeatherLevel;
  w: number; h: number;
  palette: Palette;
  particles: Particle[];
  t: number;
  nextFlash: number;
  flash: number;
  gust: number;
  lightning?: boolean;
  windowRain?: boolean;
  sky?: HTMLCanvasElement | null;
  edgeBand?: { height: number; opacity: number };
  trail?: CanvasGradient;
  backdrop?: CanvasGradient;
  beam?: CanvasGradient;
  dead: boolean;
  /** frost / cold：屏幕边缘结霜贴图（按场景尺寸预渲染一次） */
  frostSheet?: HTMLCanvasElement | null;
}

const TAU = Math.PI * 2;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]!;

/** 每种天气的基础粒子数（桌面、中档、intensity=1 时），实际数字会再乘以强度/档位/面积/设备系数 */
const BASE_COUNTS: Partial<Record<WeatherFamily, number>> = {
  rain: 185, sleet: 90, snow: 148, fog: 10, haze: 10, cloud: 10, sun: 46, moon: 95,
  frost: 70, cold: 44, heat: 44, leaves: 28, magic: 80, weird: 36, toxic: 70, indoor: 18, other: 42
};

function density(kind: SceneWeatherKind, level: WeatherLevel, w: number, h: number, coarse: boolean): number {
  const spec = WEATHER_FX_SPEC[kind];
  const area = Math.max(0.62, Math.min(1.22, (w * h) / (1440 * 900)));
  const dev = coarse || w < 720 ? 0.72 : 1;
  return WEATHER_LEVEL_SCALE[level] * area * dev * spec.intensity;
}

/** 屏幕四角附近的随机点（越靠角越密）；给结霜的静态光点用 */
function nearCorner(w: number, h: number, reach = 0.26): [number, number] {
  const m = Math.min(w, h);
  const rx = m * reach, ry = m * reach * 0.82;
  const k = Math.floor(Math.random() * 4);
  const dx = Math.pow(Math.random(), 1.7) * rx;
  const dy = Math.pow(Math.random(), 1.7) * ry;
  return [(k === 0 || k === 2) ? dx : w - dx, (k === 0 || k === 1) ? dy : h - dy];
}

/* ───────────────────────── 场景搭建（全部 24 种） ───────────────────────── */

function buildScene(kind: SceneWeatherKind, level: WeatherLevel, w: number, h: number, palette: Palette, coarse: boolean, visibility = ''): SceneState {
  const spec = WEATHER_FX_SPEC[kind];
  const family = spec.family;
  const m = density(kind, level, w, h, coarse);
  const s: SceneState = { kind, family, level, w, h, palette, particles: [], t: 0, nextFlash: rnd(3.6, 8), flash: 0, gust: 0, dead: false };
  const list = s.particles;
  const base = BASE_COUNTS[family] || 20;
  const n = (k = 1, min = 1): number => Math.max(min, Math.round(base * k * m));

  const ink = palette.ink;
  const tint = palette.tint;
  const accent = palette.accent;
  const hue = mix(tint, accent, 0.3);
  const inkHue = mix(ink, hue, 0.5);
  const softInk = mix(ink, tint, 0.35);
  const snowRgb = mix({ r: 255, g: 255, b: 255 }, tint, 0.1);

  const P = (shape: Shape, x: number, y: number, vx: number, vy: number, size: number, o: Partial<Particle> = {}): Particle => {
    const p: Particle = {
      shape, x, y, vx, vy, size, len: 0, alpha: 0.5, rgb: inkHue, phase: Math.random() * TAU, freq: 0, sway: 0,
      rot: Math.random() * TAU, rotV: 0, tw: 0, age: 0, life: 1e9, wrapX: false, wrapY: false, ...o
    };
    list.push(p);
    return p;
  };

  if (family === 'rain') {
    /* 远处雨丝细而缓，近处雨丝长而亮，抵达下沿时原地溅起。 */
    const count = n();
    const heavy = kind === 'downpour' || kind === 'thunder';
    const fine = kind === 'drizzle';
    const water = mix(palette.mode === 'dark' ? { r: 185, g: 222, b: 255 } : { r: 38, g: 85, b: 133 }, tint, 0.18);
    for (let i = 0; i < count; i++) {
      const z = (i + Math.random()) / count;
      const vy = (490 + 870 * z) * rnd(0.9, 1.1) * (fine ? 0.68 : heavy ? 1.21 : 1);
      const vx = vy * ((heavy ? 0.23 : fine ? 0.06 : 0.12) + rnd(-0.018, 0.018));
      P('drop', rnd(0, w), rnd(0, h), vx, vy, (0.65 + z * z * 1.15) * (fine ? 0.78 : 1), {
        len: vy * rnd(0.019, 0.032) * (heavy ? 1.23 : 1),
        alpha: 0.29 + z * 0.46, rgb: water, wrapY: true,
        impactY: z > 0.64 ? h - rnd(3, Math.min(105, h * 0.13)) : Infinity, life: rnd(0.18, 0.32)
      });
    }
  } else if (family === 'sleet') {
    const drops = n(0.82);
    for (let i = 0; i < drops; i++) {
      const z = Math.random();
      const vy = rnd(760, 1220) * (0.86 + z * 0.3);
      P('drop', rnd(0, w), rnd(0, h), vy * rnd(0.08, 0.12), vy, rnd(0.8, 1.3), {
        len: rnd(12, 24) * (0.85 + z * 0.4), alpha: rnd(0.2, 0.4), rgb: mix(ink, tint, rnd(0.3, 0.5)), wrapY: true
      });
    }
    const pellets = n(0.46);
    for (let i = 0; i < pellets; i++) {
      const vy = rnd(600, 980);
      P('pellet', rnd(-w * 0.08, w * 1.08), rnd(-h, h), vy * 0.1, vy, rnd(1.2, 2.4), {
        len: rnd(4, 8), alpha: rnd(0.3, 0.58), rgb: snowRgb, tw: 0.35, freq: rnd(1, 2.4), wrapY: true
      });
    }
  } else if (family === 'snow') {
    const blizzard = kind === 'blizzard';
    const count = n();
    for (let i = 0; i < count; i++) {
      const z = Math.random();
      const vy = (21 + z * 64) * rnd(0.72, 1.16) * (blizzard ? 1.65 : 1);
      const vx = blizzard ? vy * rnd(1.15, 2.05) : rnd(-8, 16);
      P('flake', rnd(0, w), rnd(0, h), vx, vy, 0.8 + z * z * 3.7, {
        alpha: rnd(0.58, 0.9) * (0.74 + z * 0.36), rgb: snowRgb,
        sway: rnd(8, 26) * (blizzard ? 0.45 : 1), freq: rnd(0.5, 1.35), rot: rnd(0, TAU), rotV: rnd(-1.1, 1.1), tw: rnd(0.05, 0.22), wrapY: true, wrapX: true
      });
    }
    if (blizzard) {
      for (let i = 0; i < Math.max(3, Math.round(12 * m)); i++) {
        const vx = rnd(260, 430);
        P('streak', rnd(-w * 0.1, w), rnd(h * 0.12, h * 0.95), vx, rnd(20, 55), rnd(0.9, 1.6), {
          len: rnd(70, 150), alpha: rnd(0.12, 0.24), rgb: mix(ink, tint, 0.3), wrapX: true
        });
      }
    }
  } else if (family === 'fog') {
    s.edgeBand = /薄雾|轻雾|晨雾/.test(visibility) ? { height: 0.08, opacity: 0.14 }
      : /浓雾|大雾/.test(visibility) ? { height: 0.25, opacity: 1 / 3 }
      : { height: 0.16, opacity: 0.24 };
    const count = Math.max(4, n());
    for (let i = 0; i < count; i++) {
      P('blob', rnd(0, w), rnd(0, h), rnd(-11, 11), 0, rnd(0.26, 0.41) * w, {
        alpha: rnd(0.045, 0.085), rgb: mix(ink, tint, 0.3), sway: rnd(8, 24), freq: rnd(0.12, 0.3), wrapX: true
      });
    }
  } else if (family === 'haze') {
    for (let i = 0; i < Math.max(3, n(0.55)); i++) {
      P('blob', rnd(-w * 0.15, w * 1.05), rnd(h * 0.25, h * 0.95), rnd(-16, 14), rnd(-2, 2), rnd(0.28, 0.44) * w, {
        alpha: rnd(0.05, 0.09), rgb: mix(tint, ink, 0.35), sway: rnd(6, 18), freq: rnd(0.15, 0.35), wrapX: true
      });
    }
    for (let i = 0; i < Math.max(8, Math.round(38 * m)); i++) {
      P('mote', rnd(0, w), rnd(0, h), rnd(-18, 24), rnd(-7, 6), rnd(1.1, 2.5), {
        alpha: rnd(0.3, 0.6), rgb: mix(tint, ink, 0.35), tw: rnd(0.15, 0.45), freq: rnd(1, 2.2), wrapX: true, sway: rnd(4, 12)
      });
    }
  } else if (family === 'cloud') {
    s.edgeBand = { height: 0.13, opacity: 1 / 3 };
    const count = Math.max(3, n());
    for (let i = 0; i < count; i++) {
      P('blob', rnd(0, w), rnd(0, h), rnd(5, 17), 0, rnd(0.15, 0.28) * w, {
        alpha: rnd(0.075, 0.14) * (palette.mode === 'light' ? 0.85 : 1), rgb: mix(ink, tint, 0.22), sway: rnd(6, 16), freq: rnd(0.1, 0.24), wrapX: true
      });
    }
    if (kind === 'partly') {
      for (let i = 0; i < Math.max(2, Math.round(10 * m)); i++) {
        P('mote', rnd(0, w), rnd(h * 0.15, h * 0.9), rnd(-7, 9), rnd(-9, -2), rnd(1.1, 2.6), {
          alpha: rnd(0.26, 0.5) / 3, rgb: mix(ink, palette.tint, 0.45), tw: rnd(0.2, 0.5), freq: rnd(0.6, 1.4), sway: rnd(8, 16), wrapY: true
        });
      }
    }
  } else if (family === 'sun') {
    /* 晴：以右上角柔光为主，浮尘少而淡，不铺满正文 */
    const count = n(0.14, 1);
    for (let i = 0; i < count; i++) {
      P('mote', rnd(0, w), rnd(h * 0.05, h * 0.95), rnd(-7, 7), rnd(-12, -4), rnd(0.9, 2.3), {
        alpha: rnd(0.16, 0.36) / 3, rgb: mix(ink, tint, rnd(0.4, 0.6)), tw: rnd(0.25, 0.5), freq: rnd(0.4, 1.1), sway: rnd(8, 22), wrapY: true
      });
    }
  } else if (family === 'moon') {
    /* 月夜：星点少而淡，多数落在两侧与上沿，避开中间正文 */
    const stars = n(0.4, 4);
    for (let i = 0; i < stars; i++) {
      const big = Math.random() < 0.1;
      let x: number, y: number;
      const zone = Math.random();
      if (zone < 0.62) { x = Math.random() < 0.5 ? rnd(0, w * 0.24) : rnd(w * 0.76, w); y = rnd(h * 0.02, h * 0.94); }
      else if (zone < 0.84) { x = rnd(0, w); y = rnd(0, h * 0.12); }
      else { x = rnd(0, w); y = rnd(h * 0.88, h); }
      P(big ? 'spark' : 'mote', x, y, 0, 0, big ? rnd(1.8, 3.0) : rnd(0.7, 1.7), {
        alpha: big ? rnd(0.36, 0.58) : rnd(0.16, 0.42), rgb: mix(ink, palette.tint, rnd(0.2, 0.45)),
        tw: rnd(0.45, 0.82), freq: rnd(0.6, 1.8), rot: Math.random() * TAU
      });
    }
    if (family === 'moon') {
      for (let i = 0; i < Math.max(2, Math.round(3 * m)); i++) {
        P('blob', rnd(-w * 0.1, w * 1.05), rnd(h * 0.2, h * 0.58), rnd(3, 9), rnd(-1, 1), rnd(0.13, 0.22) * w, {
          alpha: rnd(0.026, 0.052), rgb: mix(ink, palette.tint, 0.35), sway: rnd(5, 12), freq: rnd(0.1, 0.22), wrapX: true
        });
      }
    }
  } else if (family === 'frost') {
    /* 霜晶：屏幕边缘结霜（霜花 + 冰晶细针），不飘雪花；只留少量贴着边角闪烁的冰晶光点 */
    const glints = n(0.3, 4);
    for (let i = 0; i < glints; i++) {
      const [x, y] = nearCorner(w, h, 0.26);
      P(Math.random() < 0.55 ? 'crystal' : 'spark', x, y, 0, 0, rnd(1.3, 2.7), {
        alpha: rnd(0.3, 0.62), rgb: mix(ink, mix(tint, { r: 255, g: 255, b: 255 }, 0.4), rnd(0.3, 0.5)),
        tw: rnd(0.6, 0.92), freq: rnd(0.6, 1.7), rot: rnd(0, TAU)
      });
    }
  } else if (family === 'cold') {
    /* 冷息：贴地冷雾 + 屏幕边缘结霜（不再做下落冰晶 / 飘雪） */
    for (let i = 0; i < Math.max(3, n(0.28, 3)); i++) {
      P('blob', rnd(-w * 0.18, w * 1.05), rnd(h * 0.66, h * 1.02), rnd(-8, 8), rnd(-2, 1.5), rnd(0.26, 0.4) * w, {
        alpha: rnd(0.032, 0.058), rgb: mix(tint, ink, 0.35), sway: rnd(8, 20), freq: rnd(0.1, 0.24), wrapX: true
      });
    }
    for (let i = 0; i < n(0.3, 4); i++) {
      const [x, y] = nearCorner(w, h, 0.24);
      P(Math.random() < 0.5 ? 'crystal' : 'spark', x, y, 0, 0, rnd(1.1, 2.3), {
        alpha: rnd(0.24, 0.52), rgb: mix(ink, tint, rnd(0.35, 0.55)),
        tw: rnd(0.55, 0.9), freq: rnd(0.5, 1.5), rot: rnd(0, TAU)
      });
    }
  } else if (family === 'heat') {
    for (let i = 0; i < n(); i++) {
      const z = Math.random();
      P('orb', rnd(0, w), rnd(0, h), rnd(-9, 9), rnd(-42, -16) * (0.8 + z * 0.4), rnd(1.9, 4.4) * (0.8 + z * 0.4), {
        alpha: rnd(0.3, 0.62), rgb: mix(tint, { r: 255, g: 196, b: 112 }, rnd(0.3, 0.58)), tw: rnd(0.4, 0.8), freq: rnd(1, 2.4), sway: rnd(6, 18), wrapY: true
      });
    }
  } else if (family === 'leaves') {
    const gale = kind === 'gale';
    for (let i = 0; i < n(); i++) {
      const z = Math.random();
      P('leaf', rnd(-w * 0.08, w * 1.05), rnd(h * 0.05, h * 0.95), (gale ? rnd(120, 250) : rnd(38, 78)) * (0.8 + z * 0.5), gale ? rnd(-25, 40) : rnd(-12, 16), rnd(5.2, 10.5) * (0.8 + z * 0.4), {
        alpha: rnd(0.38, 0.72), rgb: mix(tint, accent, rnd(0.2, 0.5)), tw: rnd(0.1, 0.35), freq: rnd(0.5, 1.2),
        sway: rnd(14, 38) * (gale ? 1.4 : 1), rot: rnd(0, TAU), rotV: rnd(-2.4, 2.4), wrapX: true
      });
    }
    if (gale) {
      for (let i = 0; i < Math.max(4, Math.round(14 * m)); i++) {
        P('streak', rnd(-w * 0.15, w * 0.9), rnd(h * 0.08, h * 0.92), rnd(380, 640), rnd(-18, 22), rnd(0.9, 1.7), {
          len: rnd(90, 190), alpha: rnd(0.13, 0.27), rgb: mix(ink, tint, 0.35), wrapX: true
        });
      }
    }
  } else if (family === 'magic') {
    const warm = mix(tint, accent, 0.25);
    for (let i = 0; i < n(); i++) {
      const z = Math.random();
      const glow = z > 0.62;
      P(glow ? 'orb' : 'mote', rnd(0, w), rnd(0, h), rnd(-16, 16), rnd(-46, -14) * (0.8 + z * 0.4), glow ? rnd(2.8, 5.6) : rnd(1.2, 2.8), {
        alpha: glow ? rnd(0.32, 0.58) : rnd(0.38, 0.78), rgb: mix(warm, ink, rnd(0.05, 0.25)), tw: rnd(0.45, 0.9), freq: rnd(0.8, 2.4),
        sway: rnd(8, 26), wrapY: true
      });
    }
    for (let i = 0; i < Math.max(6, Math.round(34 * m)); i++) {
      P('spark', rnd(0, w), rnd(0, h), rnd(-10, 10), rnd(-28, -8), rnd(2.4, 4.6), {
        alpha: rnd(0.45, 0.85), rgb: mix(warm, { r: 255, g: 255, b: 255 }, 0.35), tw: rnd(0.6, 0.95), freq: rnd(1.2, 2.8), sway: rnd(6, 18), wrapY: true
      });
    }
  } else if (family === 'weird') {
    const eerie = mix(tint, accent, 0.25);
    for (let i = 0; i < n(); i++) {
      P('orb', rnd(0, w), rnd(h * 0.05, h * 0.95), rnd(-20, 20), rnd(-18, -4), rnd(3.0, 7.4), {
        alpha: rnd(0.22, 0.5), rgb: mix(eerie, ink, rnd(0.1, 0.3)), tw: rnd(0.5, 0.9), freq: rnd(0.5, 1.6), sway: rnd(14, 34), wrapY: true
      });
    }
    for (let i = 0; i < Math.max(2, Math.round(6 * m)); i++) {
      P('ring', rnd(0, w), rnd(h * 0.15, h * 0.9), 0, 0, rnd(12, 28), {
        alpha: rnd(0.18, 0.34), rgb: mix(eerie, accent, 0.3), len: rnd(22, 50), life: rnd(2.8, 5.2), age: rnd(0, 2)
      });
    }
  } else if (family === 'toxic') {
    for (let i = 0; i < Math.max(2, Math.round(6 * m)); i++) {
      P('blob', rnd(-w * 0.15, w * 1.02), rnd(h * 0.5, h * 0.98), rnd(-10, 12), rnd(-3, 1), rnd(0.24, 0.38) * w, {
        alpha: rnd(0.05, 0.085), rgb: mix(tint, ink, 0.35), sway: rnd(8, 20), freq: rnd(0.15, 0.35), wrapX: true
      });
    }
    for (let i = 0; i < n(); i++) {
      const z = Math.random();
      const glow = z > 0.68;
      P(glow ? 'orb' : 'mote', rnd(0, w), rnd(0, h), rnd(-12, 12), rnd(-25, -7), glow ? rnd(2.4, 4.8) : rnd(1.0, 2.4), {
        alpha: glow ? rnd(0.28, 0.52) : rnd(0.32, 0.68), rgb: mix(tint, accent, rnd(0.08, 0.3)), tw: rnd(0.4, 0.9), freq: rnd(0.7, 2.2),
        sway: rnd(8, 22), wrapY: true
      });
    }
  } else if (family === 'indoor') {
    for (let i = 0; i < n(); i++) {
      P('mote', rnd(0, w), rnd(0, h), rnd(-7, 9), rnd(-8, 4), rnd(1.0, 2.4), {
        alpha: rnd(0.2, 0.42), rgb: mix(ink, tint, 0.42), tw: rnd(0.15, 0.45), freq: rnd(0.3, 0.9), sway: rnd(12, 30), wrapY: true, wrapX: true
      });
    }
  } else {
    /* other：词表外现象的中性微光——慢慢上浮的小光点与几颗十字星 */
    const glow = mix(tint, accent, 0.35);
    for (let i = 0; i < n(); i++) {
      const star = Math.random() < 0.22;
      P(star ? 'spark' : 'mote', rnd(0, w), rnd(0, h), rnd(-10, 10), rnd(-20, -5), star ? rnd(1.9, 3.6) : rnd(1.1, 2.6), {
        alpha: rnd(0.32, 0.68), rgb: mix(glow, ink, rnd(0.1, 0.35)), tw: rnd(0.4, 0.85), freq: rnd(0.6, 2), sway: rnd(8, 22), wrapY: true
      });
    }
  }

  return s;
}

/* ───────────────────────── 更新与绘制 ───────────────────────── */

/** 每个要素单独生成图层，在同一画布上合成。旧版只生成原效果。 */
function composeAtmosphere(sig: SceneWeatherSignal, level: WeatherLevel, w: number, h: number, palette: Palette, coarse: boolean): SceneState[] {
  const wx=sig.atmosphere;
  if (!wx) return [buildScene(sig.kind,level,w,h,palette,coarse,sig.label)];
  const layers: SceneState[]=[];
  const flags=wx.特殊;
  const wind=wx.风力+(flags.includes('阵风')?2:0);
  const inside=sig.environment==='室内';
  const weatherScale=inside?0.45:sig.environment==='半室外'?0.75:1;
  const intensity=['微','小','中','大','暴'].indexOf(wx.强度);
  const add=(kind:SceneWeatherKind, scale=1, color?:string):SceneState=>{
    const tint=hexToRgb(color || WEATHER_TINT[kind]) || palette.tint;
    const scene=buildScene(kind,level,w,h,{...palette,tint},coarse,wx.能见度);
    const particles=scene.particles;
    const count=particles.length ? Math.max(1,Math.round(particles.length*scale)) : 0;
    scene.particles=Array.from({length:count},(_,i)=>{
      const p={...particles[Math.floor(i*particles.length/count)]!};
      if (count>particles.length){p.x=rnd(0,w);p.y=rnd(0,h);}
      if (p.shape==='drop'||p.shape==='pellet'){
        p.vx=p.vy*(wind*0.043+rnd(-0.009,0.009));
        p.len*=0.7+intensity*0.16;
      }
      if (p.shape==='flake') p.vx=p.vy*wind*0.19;
      if (p.shape==='leaf'||p.shape==='blob') p.vx*=0.38+wind*0.16;
      if (color) p.rgb=tint;
      if (inside) p.alpha*=0.63;
      return p;
    });
    layers.push(scene);
    return scene;
  };
  if (['地下','太空','水下'].includes(sig.environment || '')) {
    add(sig.environment==='太空'?'moon':sig.environment==='水下'?'magic':'indoor',0.7);
  } else {
    const sky=add(wx.天空==='晴'?(sig.night?'moon':'sun'):wx.天空==='少云'?'partly':'cloud',
      weatherScale*(wx.天空==='多云'?0.58:1), flags.includes('血月')?'#e55549':undefined);
    if (sig.night && sky.kind==='partly') sky.kind='cloud';
    sky.lightning=flags.some(t=>/雷|闪电/.test(t));
    if (wx.能见度!=='正常') {
      add(wx.能见度.includes('雾')?'fog':'haze',weatherScale*(wx.能见度==='薄雾'?0.45:/浓|暴/.test(wx.能见度)?1.6:1));
    }
    if (wx.降水!=='无') {
      const kind=wx.降水==='雨'?(intensity<2?'drizzle':intensity>2?'downpour':'rain'):
        wx.降水==='雪'?(intensity===4&&wind>=6?'blizzard':'snow'):'sleet';
      const amount=([0.23,0.52,1,1.43,1.9][intensity] || 1)/WEATHER_FX_SPEC[kind].intensity;
      const color=flags.includes('血雨')?'#ff6668':flags.includes('酸雨')?'#aeed6a':flags.includes('黑雪')?'#384455':undefined;
      const wet=add(kind,amount*weatherScale*(wx.降水==='冰雹'?2:1),color);
      wet.sky=null;
      wet.windowRain=inside && wx.降水!=='雪' && wx.降水!=='冰雹';
      if (wx.降水==='冰雹'||wx.降水==='冻雨') {
        wet.particles=wet.particles.filter(p=>p.shape===(wx.降水==='冰雹'?'pellet':'drop'));
      }
    } else if (wind>=2 && !inside && sig.season!=='冬' && !/沙|尘/.test(wx.能见度)) {
      add(wind>=6?'gale':'breeze',0.8,sig.season==='春'?'#ffc6d6':sig.season==='秋'?'#e8a354':'#77b990');
    }
    if (flags.includes('霜冻')||wx.降水==='冻雨') add('frost');
    else if (wx.气温!=='' && wx.气温<=-7) add('cold',0.6);
    else if (wx.气温!=='' && wx.气温>=35 && !inside) add('heat',0.45);
  }
  if (flags.some(t=>/灵|魔|圣光/.test(t))) add('magic',0.8);
  if (flags.some(t=>/毒|孢子|辐射/.test(t))) add('toxic',0.7);
  if (flags.some(t=>/裂隙|诡|阴煞/.test(t))) add('weird',0.65);
  return layers;
}

function wrapResetX(s: SceneState): number { return Math.random() * s.w * 1.16 - s.w * 0.08; }
function wrapResetY(s: SceneState): number { return Math.random() * s.h * 1.1 - s.h * 0.05; }

function updateScene(s: SceneState, dt: number): void {
  s.t += dt;
  s.gust = 0.68 * Math.sin(0.84 * s.t) + 0.32 * Math.sin(1.93 * s.t);
  if (s.kind === 'thunder' || s.lightning) {
    if (s.t >= s.nextFlash) { s.flash = 1; s.nextFlash = s.t + rnd(4.5, 10); }
    if (s.flash > 0) { s.flash = Math.max(0, s.flash - dt * 2.8); }
  }
  const list = s.particles;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i]!;
    if (p.shape === 'drop') {
      if (p.age > 0) {
        p.age += dt;
        if (p.age < p.life) { continue; }
        p.age = 0;
        p.y = -p.len;
        p.x = rnd(0, s.w);
        p.impactY = s.h - rnd(3, Math.min(105, s.h * 0.13));
      }
      const vx = p.vx * (1 + 0.36 * s.gust);
      const dy = p.vy * dt;
      const floor = p.impactY ?? Infinity;
      const hit = p.y + dy >= floor;
      p.x += vx * (hit ? Math.max(0, (floor - p.y) / p.vy) : dt);
      if (p.x > s.w + p.len * 0.4) { p.x -= s.w + p.len * 0.4; }
      p.y += dy;
      if (hit) { p.y = floor; p.age = 0.001; }
      else if (p.y > s.h + p.len) { p.y -= s.h + p.len; p.x = rnd(0, s.w); }
      continue;
    }
    if (p.shape === 'flake') {
      p.phase += p.freq * dt;
      p.rot += p.rotV * dt;
      p.x += (p.vx + s.gust * p.vy * (s.kind === 'blizzard' ? 0.85 : 0.52)) * dt;
      p.y += p.vy * (1 + 0.15 * Math.cos(p.phase)) * dt;
      const pad = p.sway + 3 * p.size;
      if (p.x > s.w + pad) { p.x -= s.w + 2 * pad; }
      if (p.x < -pad) { p.x += s.w + 2 * pad; }
      if (p.y > s.h + 14) { p.y = -14; p.x = rnd(0, s.w); }
      continue;
    }
    if (p.shape === 'ring') {
      p.age += dt;
      if (p.age >= p.life) { p.age = 0; p.x = rnd(0, s.w); p.y = rnd(0.12 * s.h, 0.9 * s.h); p.size = rnd(9, 24); p.len = rnd(18, 42); p.life = rnd(2.8, 5.2); }
      continue;
    }
    p.phase += p.freq * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.rotV) { p.rot += p.rotV * dt; }
    if (p.wrapY) {
      if (p.vy >= 0 && p.y - p.len > s.h + 70) { p.y = -70 - p.len; p.x = wrapResetX(s); }
      else if (p.vy < 0 && p.y + p.size * 3 < -70) { p.y = s.h + 70; p.x = wrapResetX(s); }
    }
    if (p.wrapX && p.shape !== 'blob') {
      const ext = p.len + p.size * 4 + 40;
      if (p.vx >= 0 && p.x - ext > s.w) { p.x = -ext; p.y = wrapResetY(s); }
      else if (p.vx < 0 && p.x + ext < 0) { p.x = s.w + ext; p.y = wrapResetY(s); }
    }
    if (p.shape === 'blob') {
      if (p.x > s.w + p.size * 1.6) { p.x = -p.size * 1.6; }
      if (p.x < -p.size * 1.8) { p.x = s.w + p.size * 1.6; }
    }
  }
}

function glowSprite(doc: Document, cache: Map<string, HTMLCanvasElement>, rgb: Rgb): HTMLCanvasElement | null {
  const key = rgb.r + ',' + rgb.g + ',' + rgb.b;
  const got = cache.get(key);
  if (got) { return got; }
  const size = 96;
  const cvs = doc.createElement('canvas');
  cvs.width = size; cvs.height = size;
  const g = cvs.getContext('2d');
  if (!g) { return null; }
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, rgba(rgb, 1));
  grad.addColorStop(0.32, rgba(rgb, 0.55));
  grad.addColorStop(0.66, rgba(rgb, 0.14));
  grad.addColorStop(1, rgba(rgb, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  cache.set(key, cvs);
  return cvs;
}

/* ───────────────────────── 写实窗霜（霜晶 / 冷息） ───────────────────────── */

/** 固定种子伪随机：缩放 / 重建时霜花纹理保持一致 */
function frostRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
}

/* 2D value noise：给边缘霜凇颗粒与细碎霜雾用（全程程序生成，不依赖外部贴图） */
function frostHash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967295;
}
function frostNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = frostHash(xi, yi, seed), b = frostHash(xi + 1, yi, seed), c = frostHash(xi, yi + 1, seed), d = frostHash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function frostFbm(x: number, y: number, seed: number, octaves = 2): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) { sum += amp * frostNoise(x * freq, y * freq, seed + i * 37); norm += amp; freq *= 2.03; amp *= 0.5; }
  return sum / norm;
}

/** 枝晶生长的占位格：各枝尖竞争空间、先到先得，不再像画出来的对称羽毛 */
interface FrostGrid { cols: number; rows: number; cell: number; bits: Uint8Array; }

function frostClaim(grid: FrostGrid, x1: number, y1: number, x2: number, y2: number): boolean {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(dist / (grid.cell * 0.8)));
  const idxs: number[] = [];
  for (let i = 1; i <= steps; i++) {
    const x = x1 + ((x2 - x1) * i) / steps, y = y1 + ((y2 - y1) * i) / steps;
    const ix = Math.floor(x / grid.cell), iy = Math.floor(y / grid.cell);
    if (ix < 0 || iy < 0 || ix >= grid.cols || iy >= grid.rows) { return false; }
    const k = iy * grid.cols + ix;
    if (grid.bits[k]) { return false; }
    idxs.push(k);
  }
  for (const k of idxs) { grid.bits[k] = 1; }
  return true;
}

/** 一根霜晶毛发：亮芯 + 很淡的冷光晕，越靠梢越细越淡 */
function frostHair(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, col: Rgb, alpha: number, width: number, dark: boolean): void {
  g.lineCap = 'round';
  g.strokeStyle = rgba(col, Math.min(1, alpha * (dark ? 0.22 : 0.16)));
  g.lineWidth = Math.max(1.1, width * 3);
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  g.strokeStyle = rgba(col, alpha);
  g.lineWidth = Math.max(0.38, width);
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
}

/** 冰晶亮尖：枝梢的一颗微光，像冰晶小面在反光 */
function frostTip(g: CanvasRenderingContext2D, x: number, y: number, col: Rgb, r: number, alpha: number, dark: boolean): void {
  if (r <= 0 || alpha <= 0) { return; }
  const glow = g.createRadialGradient(x, y, 0, x, y, r * 4.2);
  glow.addColorStop(0, rgba(mix(col, { r: 255, g: 255, b: 255 }, 0.6), Math.min(1, alpha * (dark ? 0.55 : 0.38))));
  glow.addColorStop(0.35, rgba(col, Math.min(1, alpha * 0.18)));
  glow.addColorStop(1, rgba(col, 0));
  g.fillStyle = glow;
  g.beginPath(); g.arc(x, y, r * 4.2, 0, TAU); g.fill();
  g.fillStyle = rgba(mix(col, { r: 255, g: 255, b: 255 }, 0.75), Math.min(1, alpha * (dark ? 0.95 : 0.7)));
  g.beginPath(); g.arc(x, y, Math.max(0.5, r), 0, TAU); g.fill();
}

/* ───── 随机生长（空间竞争枝晶）───── */

interface FrostTip {
  x: number; y: number; a: number;
  /** 回正方向与回正强度；枝尖整体朝该方向慢慢偏回，模拟朝水汽 / 自由空间生长 */
  lean: number; leanK: number;
  bend: number; wobble: number;
  width: number; alpha: number;
  total: number; remain: number;
  step: number;
  level: number;
  sinceBranch: number;
  freeSteps: number;
  vigor: number;
}

/**
 * 按冰晶生长规则做一次随机模拟（每次调用换随机种子，所以每次结霜纹路都不同）：
 *  · 随机形核：角部与四边随机落种，数量 / 间距 / 方向 / 是否双主枝都有随机；另有少量六出冰花；
 *  · 六方枝：主枝朝自由空间（屏幕内）伸展，侧枝以约 60° 从枝尖侧向长出，并慢慢向前回弯；
 *  · 随机分叉：枝尖在随机间隔后按概率分叉，两边都可能长（概率不同），不是固定步数一根；
 *  · 竞争与耗竭：先到先得的占位格，撞到已有冰晶时尝试向侧边偏转绕行，两侧都被占才停；越往枝梢越短越细；
 *  · 阅读优先：超过结霜带深度（或顶边中间段）即停止，正文区留给文字；
 *  · 冰晶亮尖：主枝梢头带一点微光，较粗的侧枝偶尔闪一颗碎晶。
 */
function growFrost(g: CanvasRenderingContext2D, grid: FrostGrid, rng: () => number, w: number, h: number, dark: boolean, heavy: boolean, line: Rgb): void {
  const m = Math.min(w, h);
  const tips: FrostTip[] = [];
  const ends: { x: number; y: number; level: number; width: number; alpha: number }[] = [];
  /* 结霜带：角 / 边向内到该深度为止；手机更浅，避免枝条压住正文 */
  const maxDepth = m * (heavy ? 0.36 : 0.24) * (w < 720 ? 0.64 : 1);
  const baseStep = Math.max(3.4, Math.min(5.6, m / 170));
  const maxTips = 720;

  const addTip = (x: number, y: number, a: number, remain: number, level: number, width: number, alpha: number, step: number, lean: number, leanK: number, wobble: number, freeSteps: number, vigor: number): void => {
    tips.push({ x, y, a, lean, leanK, bend: (rng() - 0.5) * 0.036, wobble, width, alpha, total: Math.max(1, remain), remain, step, level, sinceBranch: 0, freeSteps, vigor });
  };

  /* ── 1. 随机形核 ───────────────────────────────────────────── */
  /* 角部：沿两条相邻窗框边各撒几粒种子，间距越靠角越密 */
  for (let ci = 0; ci < 4; ci++) {
    const left = ci === 0 || ci === 2;
    const top = ci === 0 || ci === 1;
    const n = heavy ? 4 : 2;
    for (let j = 0; j < n; j++) {
      const horizontal = j % 2 === 0;
      const d = 2 + Math.pow(rng(), 1.35) * m * (heavy ? 0.2 : 0.12);
      let x: number, y: number;
      if (horizontal) { x = left ? d : w - d; y = top ? 1.5 : h - 1.5; }
      else { x = left ? 1.5 : w - 1.5; y = top ? d : h - d; }
      const toCenter = Math.atan2(h * 0.5 - y, w * 0.5 - x);
      const nTips = rng() < 0.42 ? 2 : 1;
      for (let k = 0; k < nTips; k++) {
        const a = toCenter + (k === 0 ? 0 : (rng() < 0.5 ? -1 : 1) * (0.32 + rng() * 0.34)) + (rng() - 0.5) * 0.26;
        const remain = m * (heavy ? 0.19 + rng() * 0.17 : 0.11 + rng() * 0.09) * (k === 0 ? 1 : 0.72);
        addTip(x, y, a, remain, 0, (dark ? 1.42 : 1.22) * (0.82 + rng() * 0.34), (dark ? 0.62 : 0.46) * (0.84 + rng() * 0.26), baseStep * (0.88 + rng() * 0.24), toCenter, 0.014 + rng() * 0.02, 0.2 + rng() * 0.1, 3, 0.78 + rng() * 0.42);
      }
    }
  }
  /* 四边中段：随机撒种；顶边只落在两侧，避开标题 / 正文上部 */
  const edgeSeeds = heavy ? 16 : 7;
  for (let i = 0; i < edgeSeeds; i++) {
    const side = i % 4;
    let x: number, y: number, inward: number;
    if (side === 0) { const leftSide = rng() < 0.5; x = leftSide ? 0.06 * w + rng() * 0.18 * w : 0.76 * w + rng() * 0.18 * w; y = 1.5; inward = Math.PI / 2; }
    else if (side === 1) { x = (0.08 + rng() * 0.84) * w; y = h - 1.5; inward = -Math.PI / 2; }
    else if (side === 2) { x = 1.5; y = (0.1 + rng() * 0.8) * h; inward = 0; }
    else { x = w - 1.5; y = (0.1 + rng() * 0.8) * h; inward = Math.PI; }
    const a = inward + (rng() - 0.5) * 0.65;
    const remain = m * (heavy ? 0.085 + rng() * 0.12 : 0.05 + rng() * 0.065);
    addTip(x, y, a, remain, 0, (dark ? 1.28 : 1.1) * (0.85 + rng() * 0.3), (dark ? 0.54 : 0.4) * (0.85 + rng() * 0.25), baseStep * (0.88 + rng() * 0.22), inward, 0.018 + rng() * 0.022, 0.2 + rng() * 0.1, 3, 0.74 + rng() * 0.4);
  }
  /* 少量六出冰花：位置 / 旋转角随机，半藏在上下边或右缘；六条主枝走同一套生长规则 */
  const flowerSeeds: [number, number, number][] = heavy
    ? [[w * 0.28 + rng() * w * 0.06, -m * 0.01, rng() * TAU], [w * 0.68 + rng() * w * 0.06, h + m * 0.012, rng() * TAU], [w * 0.985, h * (0.36 + rng() * 0.12), rng() * TAU]]
    : [[w * (0.68 + rng() * 0.08), h + m * 0.012, rng() * TAU]];
  for (const [fx, fy, rot] of flowerSeeds) {
    const radius = m * (heavy ? 0.04 + rng() * 0.014 : 0.032 + rng() * 0.008);
    for (let i = 0; i < 6; i++) {
      const ang = rot + (i * Math.PI) / 3 + (rng() - 0.5) * 0.1;
      addTip(fx + Math.cos(ang) * 2.5, fy + Math.sin(ang) * 2.5, ang, radius * (0.8 + rng() * 0.28), 0, (dark ? 1.2 : 1.05) * (heavy ? 0.92 : 0.8), (dark ? 0.58 : 0.42) * (heavy ? 0.92 : 0.78), baseStep * 0.78, ang, 0.035 + rng() * 0.025, 0.16 + rng() * 0.08, 2, 0.72 + rng() * 0.34);
    }
    ends.push({ x: fx, y: fy, level: 0, width: 1.6, alpha: dark ? 0.85 : 0.6 });
  }

  /* ── 2. 随机挑选枝尖生长：六方枝、随机分叉、占位竞争 ──────── */
  const budget = heavy ? 9800 : 3900;
  let used = 0;
  while (tips.length > 0 && used < budget) {
    used += 1;
    /* 偶尔做一次二选一，偏爱余量更长的枝尖（主枝更可能伸远），其余纯随机 */
    let idx = Math.floor(rng() * tips.length);
    if (tips.length > 2 && rng() < 0.42) { const j = Math.floor(rng() * tips.length); if (tips[j]!.remain > tips[idx]!.remain) { idx = j; } }
    const t = tips[idx]!;

    const stepLen = t.step * (0.86 + rng() * 0.28);
    const turn = (rng() - 0.5) * t.wobble + t.bend + (t.lean - t.a) * t.leanK;
    let a = t.a + turn;
    let nx = t.x + Math.cos(a) * stepLen;
    let ny = t.y + Math.sin(a) * stepLen;
    let ok = false;
    if (t.freeSteps > 0) { t.freeSteps -= 1; ok = true; }
    else if (t.level >= 2) { ok = true; }   /* 末级细毛不占格、不抢空间，自由生长（仍受结霜带限制） */
    else if (frostClaim(grid, t.x, t.y, nx, ny)) { ok = true; }
    else {
      /* 枝尖碰到已有冰晶：试着左右各偏转两个角度绕行；四个方向都被占满才停止 */
      for (let k = 0; k < 4 && !ok; k++) {
        const aa = t.a + (k % 2 === 0 ? -1 : 1) * (0.32 + Math.floor(k / 2) * 0.4 + rng() * 0.16);
        const ax = t.x + Math.cos(aa) * stepLen, ay = t.y + Math.sin(aa) * stepLen;
        if (frostClaim(grid, t.x, t.y, ax, ay)) { a = aa; nx = ax; ny = ay; ok = true; }
      }
    }
    /* 越过结霜带（太深入屏幕内部）就停止生长，把阅读区留给正文 */
    const depth = Math.min(nx, w - nx, ny, h - ny);
    if (!ok || depth > maxDepth) {
      tips[idx] = tips[tips.length - 1]!;
      tips.pop();
      continue;
    }
    t.a = a;
    const k = 1 - Math.max(0, t.remain / t.total);
    const wa = t.alpha * (1 - 0.28 * k);
    const ww = t.width * (1 - 0.46 * k);
    frostHair(g, t.x, t.y, nx, ny, line, wa, ww, dark);
    t.x = nx; t.y = ny;
    t.remain -= stepLen;
    t.sinceBranch += 1;

    /* 随机分叉：随机间隔 + 概率；侧枝约 60° 长出，并向前回弯（lean 朝母枝方向） */
    if (t.level < 3 && t.sinceBranch >= 2 && t.remain > 5 && tips.length < maxTips) {
      const p = t.level === 0 ? 0.64 : t.level === 1 ? 0.56 : 0.42;
      if (rng() < p * t.vigor) {
        const sides: number[] = [rng() < 0.5 ? -1 : 1];
        if (rng() < (t.level === 0 ? 0.26 : t.level === 1 ? 0.1 : 0.05)) { sides.push(-sides[0]!); }
        for (const side of sides) {
          const spread = (Math.PI / 3) * (0.9 + rng() * 0.22);
          const cap = m * (t.level === 0 ? 0.22 : t.level === 1 ? 0.13 : 0.06);
          const childRemain = Math.max(4, Math.min(t.remain * (0.3 + rng() * 0.26), cap)) * (side === sides[0] ? 1 : 0.82);
          addTip(nx, ny, a + side * spread, childRemain, t.level + 1, ww * (t.level === 0 ? 0.64 : 0.68), wa * 0.9, Math.max(2.1, t.step * 0.8), a, 0.035 + rng() * 0.035, 0.16 + rng() * 0.09, 3, t.vigor * (0.84 + rng() * 0.3));
        }
        t.sinceBranch = 0;
      }
    }

    if (t.remain <= 0) {
      ends.push({ x: t.x, y: t.y, level: t.level, width: ww, alpha: wa });
      tips[idx] = tips[tips.length - 1]!;
      tips.pop();
    }
  }

  /* 冰晶亮尖：主枝梢头带一点微光，较粗的侧枝偶尔闪一颗碎晶 */
  for (const e of ends) {
    if (e.level === 0) {
      frostTip(g, e.x, e.y, line, Math.max(0.65, e.width * 0.85), e.alpha * 0.95, dark);
    } else if (e.level === 1 && rng() < 0.48) {
      g.fillStyle = rgba(mix(line, { r: 255, g: 255, b: 255 }, 0.55), (dark ? 0.75 : 0.5) * e.alpha);
      g.beginPath(); g.arc(e.x, e.y, Math.max(0.45, e.width * 0.55), 0, TAU); g.fill();
    }
  }
}

/** 边缘霜凇：细碎冰针 + 微小冰粒，给霜花补上毛茸茸的颗粒感 */
function paintFrostRime(g: CanvasRenderingContext2D, col: Rgb, dark: boolean, w: number, h: number, rng: () => number, heavy: boolean): void {
  const m = Math.min(w, h);
  const clusters: [number, number, number, number][] = [];
  const corners: [number, number, number][] = [[0, 0, Math.PI / 4], [w, 0, (3 * Math.PI) / 4], [0, h, -Math.PI / 4], [w, h, (-3 * Math.PI) / 4]];
  const cornerCount = heavy ? 28 : 16;
  for (let i = 0; i < cornerCount; i++) {
    const [cx, cy, base] = corners[i % 4]!;
    const r = Math.pow(rng(), 1.5) * m * (heavy ? 0.27 : 0.19);
    const ang = rng() * TAU;
    clusters.push([Math.min(w, Math.max(0, cx + Math.cos(ang) * r * 1.12)), Math.min(h, Math.max(0, cy + Math.sin(ang) * r)), base + (rng() - 0.5) * 0.7, 0.55 + 0.5 * rng()]);
  }
  const edgeCount = heavy ? 36 : 22;
  for (let i = 0; i < edgeCount; i++) {
    const side = i % 4;
    const along = rng() * (side % 2 === 0 ? w : h);
    if (side === 0) { clusters.push([along, 0, Math.PI / 2, 0.5 + 0.5 * rng()]); }
    else if (side === 1) { clusters.push([along, h, -Math.PI / 2, 0.5 + 0.5 * rng()]); }
    else if (side === 2) { clusters.push([0, along, 0, 0.5 + 0.5 * rng()]); }
    else { clusters.push([w, along, Math.PI, 0.5 + 0.5 * rng()]); }
  }
  for (const [x, y, base, weight] of clusters) {
    const n = 1 + Math.floor(rng() * (heavy ? 3 : 2));
    for (let j = 0; j < n; j++) {
      const ang = base + (rng() - 0.5) * 1.6;
      const len = (5 + Math.pow(rng(), 1.7) * (heavy ? 30 : 20)) * (0.7 + 0.55 * weight);
      const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
      frostHair(g, x, y, ex, ey, col, (dark ? 0.34 : 0.24) * (0.55 + 0.65 * weight), dark ? 0.8 : 0.7, dark);
      if (rng() < 0.5) {
        const mid = 0.45 + rng() * 0.25;
        const ba = ang + (rng() < 0.5 ? -1 : 1) * (0.7 + rng() * 0.35);
        const bx = x + Math.cos(ang) * len * mid, by = y + Math.sin(ang) * len * mid;
        frostHair(g, bx, by, bx + Math.cos(ba) * len * 0.28, by + Math.sin(ba) * len * 0.28, col, (dark ? 0.24 : 0.16) * weight, 0.62, dark);
      }
    }
  }
  /* 微颗粒：几百颗 0.35–1.4px 的小冰粒，聚在边缘与角区；亮暗随机，制造窗霜的颗粒感 */
  const dots = heavy ? 560 : 300;
  for (let i = 0; i < dots; i++) {
    let x = 0, y = 0;
    if (rng() < 0.58) {
      const ed = Math.pow(rng(), 2.2) * m * (heavy ? 0.24 : 0.16);
      const side = Math.floor(rng() * 4);
      if (side === 0) { x = rng() * w; y = ed; }
      else if (side === 1) { x = rng() * w; y = h - ed; }
      else if (side === 2) { x = ed; y = rng() * h; }
      else { x = w - ed; y = rng() * h; }
    } else {
      const k = Math.floor(rng() * 4);
      const rx = m * (heavy ? 0.26 : 0.17);
      x = (k === 0 || k === 2) ? Math.pow(rng(), 1.7) * rx : w - Math.pow(rng(), 1.7) * rx;
      y = (k === 0 || k === 1) ? Math.pow(rng(), 1.7) * rx * 0.85 : h - Math.pow(rng(), 1.7) * rx * 0.85;
    }
    const r = 0.35 + Math.pow(rng(), 2) * 1.05;
    g.fillStyle = rgba(mix(col, { r: 255, g: 255, b: 255 }, 0.35), (dark ? 0.36 : 0.22) * (0.35 + rng() * 0.65));
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
}

/** 预渲染写实窗霜：噪声霜凇颗粒 + 六出冰花 + 竞争生长的羽状枝晶 + 边缘冰针 */
function renderFrostSheet(doc: Document, s: SceneState): HTMLCanvasElement | null {
  const { w, h, palette } = s;
  const q = Math.min(1, 900 / Math.max(w, h));
  const cvs = doc.createElement('canvas');
  cvs.width = Math.max(1, Math.round(w * q)); cvs.height = Math.max(1, Math.round(h * q));
  const g = cvs.getContext('2d');
  if (!g) { return null; }
  g.scale(q, q);
  const dark = palette.mode === 'dark';
  const heavy = s.kind === 'frost';
  const m = Math.min(w, h);
  /* 每次结霜都换随机种子：形核位置、分叉时机、方向与竞争结果都不同 */
  const seed = ((Math.random() * 0x7fffffff) | 0) || 1;
  const frostC = mix(palette.tint, { r: 226, g: 242, b: 255 }, dark ? 0.58 : 0.25);
  const haze = dark ? mix(frostC, { r: 255, g: 255, b: 255 }, 0.3) : mix(palette.ink, palette.tint, 0.38);
  const line = dark ? mix(frostC, { r: 255, g: 255, b: 255 }, 0.58) : mix(palette.ink, palette.tint, 0.46);
  const rng = frostRng(seed);
  const cols = Math.ceil(w / 3.2), rows = Math.ceil(h / 3.2);
  const grid: FrostGrid = { cols, rows, cell: 3.2, bits: new Uint8Array(cols * rows) };

  /* 0. 冷雾底：很淡的边缘冷色，把阅读区让出来 */
  const hr = Math.min(m * 0.66, Math.max(w, h) * 0.36);
  for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]] as [number, number][]) {
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, hr);
    grad.addColorStop(0, rgba(haze, dark ? 0.085 : 0.045));
    grad.addColorStop(0.42, rgba(haze, dark ? 0.028 : 0.018));
    grad.addColorStop(1, rgba(haze, 0));
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
  }

  /* 1. 霜凇颗粒层：2D 值噪声生成「边缘霜雾 + 细颗粒」，低分辨率算完再平滑放大，保留颗粒质感 */
  const noiseCanvas = doc.createElement('canvas');
  const nq = Math.min(1, 420 / Math.max(w, h));
  const nw = Math.max(48, Math.round(w * nq)), nh = Math.max(48, Math.round(h * nq));
  noiseCanvas.width = nw; noiseCanvas.height = nh;
  const ng = noiseCanvas.getContext('2d');
  if (ng) {
    const img = ng.createImageData(nw, nh);
    const data = img.data;
    const cShade = dark ? { r: 198, g: 222, b: 242 } : { r: 88, g: 110, b: 130 };
    const cBright = dark ? { r: 250, g: 253, b: 255 } : { r: 242, g: 248, b: 252 };
    const baseA = dark ? (heavy ? 0.2 : 0.13) : (heavy ? 0.105 : 0.07);
    for (let y = 0; y < nh; y++) {
      const py = ((y + 0.5) / nh) * h;
      const uy = py / m;
      const ey = Math.min(py, h - py);
      for (let x = 0; x < nw; x++) {
        const px = ((x + 0.5) / nw) * w;
        const ux = px / m;
        const ed = Math.min(px, w - px, ey);
        /* 靠近角部时霜层更深；越往中间越薄，边界被噪声打碎成不规则的指状伸展 */
        const cxw = 1 - Math.min(px, w - px) / (w * 0.5);
        const cyw = 1 - Math.min(py, h - py) / (h * 0.5);
        const cornerW = Math.pow(Math.max(0, Math.min(cxw, cyw)), 1.35);
        const n1 = frostNoise(ux * 2.6 + 3.7, uy * 2.6 + 8.1, seed);
        const n2 = frostNoise(ux * 5.6 - 1.3, uy * 5.6 + 4.4, seed + 97);
        const n3 = frostNoise(ux * 40 + 7, uy * 40 + 2, seed + 211);
        const n4 = frostNoise(ux * 104 + 5, uy * 104 + 9, seed + 307);
        const reach = m * ((heavy ? 0.03 : 0.022) + (heavy ? 0.038 : 0.03) * n1 + cornerW * (heavy ? 0.08 : 0.054) * (0.55 + 0.9 * n2));
        const ragged = (n2 - 0.5) * m * 0.055 + (n1 - 0.5) * m * 0.03;
        let t = 1 - (ed + ragged) / Math.max(6, reach);
        if (t <= 0) { continue; }
        t = Math.min(1, t);
        const cover = t * t * (3 - 2 * t);
        const grain = 0.35 + 0.65 * (n3 * 0.72 + n4 * 0.28);
        let a = cover * baseA * (0.5 + 0.82 * grain);
        const fl = Math.max(0, (n4 - 0.82) / 0.18);
        a += cover * fl * fl * (dark ? 0.46 : 0.26);
        if (a <= 0.002) { continue; }
        const k = Math.min(1, n3 * 1.1 + fl * 0.5);
        const idx = (y * nw + x) * 4;
        data[idx] = Math.round(cShade.r + (cBright.r - cShade.r) * k);
        data[idx + 1] = Math.round(cShade.g + (cBright.g - cShade.g) * k);
        data[idx + 2] = Math.round(cShade.b + (cBright.b - cShade.b) * k);
        data[idx + 3] = Math.round(Math.min(1, a) * 255);
      }
    }
    ng.putImageData(img, 0, 0);
    g.save();
    g.imageSmoothingEnabled = true;
    g.globalAlpha = heavy ? 1 : 0.82;
    g.drawImage(noiseCanvas, 0, 0, w, h);
    g.restore();
    noiseCanvas.width = 0;
    noiseCanvas.height = 0;
  }

  /* 2–4. 随机形核 + 竞争生长的羽状枝晶（六出冰花由其中的 flower 种子长成） */
  growFrost(g, grid, rng, w, h, dark, heavy, line);

  /* 5. 边缘霜凇细针 + 微颗粒，最后叠上去，给霜花补上毛茸茸的颗粒与碎晶 */
  paintFrostRime(g, line, dark, w, h, rng, heavy);

  return cvs;
}

/** 用低分辨率、左右相接的噪声做云底。只在换天气或尺寸时生成，逐帧平移两层。 */
function skyTexture(doc: Document, s: SceneState): HTMLCanvasElement | null {
  const tile = doc.createElement('canvas');
  const width = s.w < 720 ? 160 : 320;
  tile.width = 2 * width;
  tile.height = 88;
  const g = tile.getContext('2d');
  if (!g) { return null; }
  const height = tile.height;
  const pixels = g.createImageData(width, height);
  const dark = s.palette.mode === 'dark';
  const bright = dark ? { r: 192, g: 216, b: 237 } : { r: 225, g: 237, b: 249 };
  const dim = dark ? { r: 49, g: 78, b: 109 } : { r: 45, g: 72, b: 106 };
  const fog = s.family === 'fog';
  const span = width / 54;
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const a = frostFbm(u * span, v * 3, 187, 5);
      const b = frostFbm((u - 1) * span, v * 3, 187, 5);
      const n = a + (b - a) * u * u * (3 - 2 * u);
      const depth = Math.max(0, Math.min(1, (n - 0.29) * 2.4));
      const col = mix(dim, bright, dark ? depth : 1 - depth);
      const edge = Math.max(0, Math.min(1, (1 - v) * (0.6 + depth) + n - 0.52));
      const offset = 4 * (y * width + x);
      pixels.data[offset] = col.r;
      pixels.data[offset + 1] = col.g;
      pixels.data[offset + 2] = col.b;
      pixels.data[offset + 3] = 255 * edge * (1 - v) * (fog ? 0.86 : 1);
    }
  }
  g.putImageData(pixels, 0, 0);
  g.putImageData(pixels, width, 0);
  return tile;
}

function drawSky(ctx: CanvasRenderingContext2D, s: SceneState, doc: Document): void {
  if (!['cloud', 'fog', 'rain', 'snow', 'sleet'].includes(s.family)) { return; }
  if (s.sky === undefined) { s.sky = skyTexture(doc, s); }
  if (!s.sky) { return; }
  const { w, h, t, kind } = s;
  const fog = kind === 'fog';
  const storm = kind === 'downpour' || kind === 'thunder' || kind === 'blizzard';
  const strength = (storm ? 0.43 : kind === 'cloud' || fog ? 0.34 : 0.2) * Math.sqrt(WEATHER_LEVEL_SCALE[s.level]) * (s.edgeBand?.opacity ?? 1);
  ctx.save();
  if (fog) { ctx.translate(0, h); ctx.scale(1, -1); }
  for (let i = 0; i < 2; i++) {
    const width = w * (i ? 1.33 : 1);
    const height = h * (s.edgeBand?.height ?? (storm ? 0.54 : 0.4)) * (i ? 0.66 : 1);
    const x = ((i ? width * 0.57 : 0) + t * (i ? 13 : 5) * (storm ? 2.1 : 1)) % width;
    ctx.globalAlpha = strength * (i ? 0.7 : 1) * Math.min(1, t / 0.8);
    ctx.drawImage(s.sky, x - width, 0, width * 2, height);
  }
  ctx.restore();
}

function drawBackdrop(ctx: CanvasRenderingContext2D, s: SceneState): void {
  const { w, h, palette, t } = s;
  if (s.family === 'sun' || (s.family === 'cloud' && s.kind === 'partly')) {
    /* 晴日 / 少云：柔和的右上角暖光晕；把最亮的部分留在角落，阅读区只留一点暖调 */
    const c = mix({ r: 255, g: 180, b: 67 }, { r: 255, g: 244, b: 214 }, palette.mode === 'dark' ? 0.6 : 0.12);
    const sun = s.family === 'sun';
    // 面积缩至约三分之一，超宽屏或长手机再按短边限制半径。
    const gx = w * 0.92, gy = -h * 0.02;
    const rad = Math.min(Math.max(w, h) / Math.sqrt(3), Math.min(w, h)) * (sun ? 0.66 : 0.48);
    const topA = (sun ? 0.31 : 0.18) * Math.sqrt(WEATHER_LEVEL_SCALE[s.level]) / 3;
    if (!s.backdrop) {
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
      grad.addColorStop(0, rgba(c, topA));
      grad.addColorStop(0.3, rgba(c, topA * 0.36));
      grad.addColorStop(0.62, rgba(c, topA * 0.08));
      grad.addColorStop(1, rgba(c, 0));
      s.backdrop = grad;
    }
    ctx.fillStyle = s.backdrop;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(gx, gy);
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.rotate(0.19 + i * 0.24 + 0.028 * Math.sin(t * 0.23 + i));
      const len = rad * (i % 2 ? 0.53 : 0.76);
      const spread = len * (i % 2 ? 0.15 : 0.067);
      ctx.scale(spread, len);
      if (!s.beam) {
        s.beam = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        s.beam.addColorStop(0, rgba(c, topA * 0.54));
        s.beam.addColorStop(1, rgba(c, 0));
      }
      ctx.fillStyle = s.beam;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    ctx.restore();
  } else if (s.family === 'moon') {
    /* 月夜：小一圈的右上角月晕 + 小月盘；不再铺出一大片亮雾 */
    const gx = w * 0.86, gy = h * 0.11, rad = Math.max(w, h) * 0.42;
    if (!s.backdrop) {
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
      grad.addColorStop(0, rgba(mix(palette.tint, { r: 255, g: 255, b: 255 }, 0.35), 0.15));
      grad.addColorStop(0.32, rgba(palette.tint, 0.045));
      grad.addColorStop(1, rgba(palette.tint, 0));
      s.backdrop = grad;
    }
    ctx.fillStyle = s.backdrop; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = rgba(mix(palette.tint, { r: 255, g: 255, b: 255 }, 0.65), 0.16);
    ctx.beginPath(); ctx.arc(gx, gy, Math.min(w, h) * 0.026, 0, TAU); ctx.fill();
  } else if (s.family === 'heat') {
    const gx = w * 0.5, gy = h * 1.02, rad = Math.max(w, h) * 0.8;
    if (!s.backdrop) {
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
      grad.addColorStop(0, rgba(palette.tint, 0.16));
      grad.addColorStop(0.5, rgba(palette.tint, 0.06));
      grad.addColorStop(1, rgba(palette.tint, 0));
      s.backdrop = grad;
    }
    ctx.fillStyle = s.backdrop; ctx.fillRect(0, 0, w, h);
  }
}

function drawAfter(ctx: CanvasRenderingContext2D, s: SceneState): void {
  if (s.windowRain) {
    for (let i=1;i<64;i++) {
      const x=(i*0.61803%1)*s.w;
      if (x>s.w*0.23 && x<s.w*0.77) continue;
      const r=1.2+2.6*Math.abs(Math.cos(i*31));
      const y=((i*0.317%1)*s.h+s.t*r*(i%4===1?6:0.65))%(s.h+12)-6;
      ctx.beginPath();ctx.ellipse(x,y,r,r*1.42,0,0,TAU);ctx.fillStyle='#08243438';ctx.fill();
      ctx.strokeStyle='#c9eaff9a';ctx.lineWidth=0.85;ctx.beginPath();ctx.arc(x,y,r,0.2,2.25);ctx.stroke();
    }
  }
  if ((!s.lightning && s.kind !== 'thunder') || s.flash <= 0) { return; }
  const a = Math.pow(s.flash, 2.2) * 0.13;
  const glow = ctx.createRadialGradient(s.w * 0.26, 0, 0, s.w * 0.26, 0, Math.max(s.w, s.h) * 0.76);
  glow.addColorStop(0, rgba({ r: 219, g: 233, b: 255 }, a * 1.7));
  glow.addColorStop(1, rgba(s.palette.tint, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, s.w, s.h);
}

function drawScene(ctx: CanvasRenderingContext2D, s: SceneState, doc: Document, sprites: Map<string, HTMLCanvasElement>, clear=true): void {
  const { w, h } = s;
  if (clear) ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  if ((s.family === 'frost' || s.family === 'cold') && s.frostSheet === undefined) {
    s.frostSheet = renderFrostSheet(doc, s);
  }
  drawBackdrop(ctx, s);
  drawSky(ctx, s, doc);
  if ((s.family === 'frost' || s.family === 'cold') && s.frostSheet) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, s.t / 1.1) * (0.9 + 0.06 * Math.sin(s.t * 0.42));
    ctx.drawImage(s.frostSheet, 0, 0, w, h);
    ctx.restore();
  }
  const fade = Math.min(1, s.t / 0.8);
  for (const p of s.particles) {
    if (p.shape === 'ring') {
      const k = p.age / p.life;
      const radius = p.size + p.age * p.len;
      ctx.globalAlpha = Math.max(0, p.alpha * fade * (1 - k) * Math.min(1, k * 6));
      ctx.strokeStyle = rgba(p.rgb, 1);
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, radius * 1.25, radius, 0, 0, TAU); ctx.stroke();
      continue;
    }
    const tw = 1 - p.tw * (0.5 - 0.5 * Math.sin(p.phase));
    const precipitation = p.shape === 'drop' || p.shape === 'flake' || p.shape === 'pellet';
    const edge = precipitation ? Math.min(1, Math.abs(2 * p.x / w - 1) * 1.18 + Math.pow(p.y / h, 8)) : 1;
    const a = Math.max(0, Math.min(1, p.alpha * fade * tw * (0.52 + 0.48 * edge)));
    if (a <= 0.004) { continue; }
    const x = p.x + Math.sin(p.phase) * p.sway;
    const y = p.y;
    if (p.shape === 'blob') {
      const sp = glowSprite(doc, sprites, p.rgb);
      if (!sp) { continue; }
      // 云雾团与底纹共用边界。粒子的 y 只是带内位置，宽屏也不会拉高雾团。
      const band = s.edgeBand;
      const half = band ? Math.min(p.size * 0.82, h * band.height * 0.55) : p.size * 0.82;
      const inset = band ? (y / h) * (h * band.height - half) : y;
      const center = s.family === 'fog' ? h - inset : inset;
      ctx.globalAlpha = a * (band?.opacity ?? 1);
      ctx.drawImage(sp, x - p.size * 1.45, center - half, p.size * 2.9, half * 2);
      continue;
    }
    if (p.shape === 'orb') {
      const sp = glowSprite(doc, sprites, p.rgb);
      if (sp) {
        const rr = p.size * 2.5;
        ctx.globalAlpha = a;
        ctx.drawImage(sp, x - rr, y - rr, rr * 2, rr * 2);
      }
      ctx.globalAlpha = Math.min(1, a * 1.5);
      ctx.fillStyle = rgba(mix(p.rgb, { r: 255, g: 255, b: 255 }, 0.45), 1);
      ctx.beginPath(); ctx.arc(x, y, Math.max(0.5, p.size * 0.36), 0, TAU); ctx.fill();
      continue;
    }
    ctx.globalAlpha = a;
    if (p.shape === 'drop') {
      if (p.age > 0) {
        // 落点涟漪与两侧飞沫同步，飞沫高度按抛物线衰减。
        const k = p.age / p.life;
        const r = p.size * (1 + 9 * Math.sqrt(k));
        ctx.globalAlpha = a * (1 - k);
        ctx.strokeStyle = rgba(p.rgb, 0.78);
        ctx.lineWidth = 0.85;
        ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.19, 0, 0, TAU); ctx.stroke();
        ctx.fillStyle = rgba(p.rgb, 1);
        for (let j = -1; j <= 1; j++) {
          const flight = k * (j ? 1.18 : 1.55);
          if (flight >= 1) { continue; }
          const dx = (j * 8 + 2) * flight * p.size;
          const dy = (j ? 17 : 24) * p.size * flight * (1 - flight);
          ctx.beginPath(); ctx.arc(x + dx, y - dy, p.size * 0.66, 0, TAU); ctx.fill();
        }
        continue;
      }
      const dx = p.len * p.vx / p.vy * (1 + 0.36 * s.gust);
      // 共用单位长度渐变，避免强档每帧构造数百个渐变。
      if (!s.trail) {
        s.trail = ctx.createLinearGradient(0, -1, 0, 0);
        s.trail.addColorStop(0, rgba(p.rgb, 0));
        s.trail.addColorStop(0.8, rgba(p.rgb, 0.66));
        s.trail.addColorStop(1, rgba(p.rgb, 1));
      }
      ctx.save();
      ctx.transform(p.size, 0, dx, p.len, x, y);
      ctx.fillStyle = s.trail;
      ctx.fillRect(-0.5, -1, 1, 1);
      ctx.restore();
    } else if (p.shape === 'pellet') {
      ctx.strokeStyle = rgba(p.rgb, 1);
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, p.size);
      ctx.beginPath(); ctx.moveTo(x - p.len * 0.4, y - p.len); ctx.lineTo(x, y); ctx.stroke();
    } else if (p.shape === 'flake') {
      // 近景虚焦，中景是不规则翻转的雪团，远景只留细小亮点。
      const r = p.size;
      if (s.palette.mode === 'light') {
        const shadow = glowSprite(doc, sprites, { r: 49, g: 102, b: 152 });
        const radius = r * 2.6 + 1.5;
        ctx.globalAlpha = a * 0.72;
        if (shadow) { ctx.drawImage(shadow, x - radius, y - radius + 0.8, radius * 2, radius * 2); }
        ctx.globalAlpha = Math.min(1, a * 1.66);
      }
      if (r > 3.55) {
        const sprite = glowSprite(doc, sprites, p.rgb);
        const radius = r * 2.4;
        if (sprite) { ctx.drawImage(sprite, x - radius, y - radius, 2 * radius, 2 * radius); }
      } else {
        ctx.fillStyle = rgba(p.rgb, 1);
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * (0.68 + Math.sin(p.phase) * 0.22), p.rot, 0, TAU);
        if (r > 1.65) {
          const dx = Math.cos(p.rot + 1.3) * r * 0.48, dy = Math.sin(p.rot + 1.3) * r * 0.48;
          ctx.moveTo(x + dx + r * 0.56, y + dy);
          ctx.arc(x + dx, y + dy, r * 0.56, 0, TAU);
        }
        ctx.fill();
      }
    } else if (p.shape === 'crystal') {
      const r = p.size * 2.1;
      const spC = glowSprite(doc, sprites, p.rgb);
      if (spC) { const gr = p.size * 6; ctx.globalAlpha = a * 0.32; ctx.drawImage(spC, x - gr, y - gr, gr * 2, gr * 2); ctx.globalAlpha = a; }
      ctx.strokeStyle = rgba(p.rgb, 1);
      ctx.lineWidth = Math.max(0.65, p.size * 0.22);
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const ang = p.rot + (i * Math.PI) / 3;
        const dx = Math.cos(ang) * r, dy = Math.sin(ang) * r;
        ctx.beginPath(); ctx.moveTo(x - dx, y - dy); ctx.lineTo(x + dx, y + dy); ctx.stroke();
      }
      ctx.fillStyle = rgba(mix(p.rgb, { r: 255, g: 255, b: 255 }, 0.55), 1);
      ctx.beginPath(); ctx.arc(x, y, Math.max(0.65, p.size * 0.36), 0, TAU); ctx.fill();
    } else if (p.shape === 'mote') {
      ctx.fillStyle = rgba(p.rgb, 1);
      ctx.beginPath(); ctx.arc(x, y, p.size, 0, TAU); ctx.fill();
      if (p.size > 1.5) {
        const sp = glowSprite(doc, sprites, p.rgb);
        if (sp) { const rr = p.size * 3.2; ctx.globalAlpha = a * 0.35; ctx.drawImage(sp, x - rr, y - rr, rr * 2, rr * 2); }
      }
    } else if (p.shape === 'spark') {
      const r = p.size * 2.1;
      const c = Math.cos(p.rot), sn = Math.sin(p.rot);
      ctx.strokeStyle = rgba(p.rgb, 1);
      ctx.lineWidth = Math.max(0.75, p.size * 0.28);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - c * r, y - sn * r); ctx.lineTo(x + c * r, y + sn * r);
      ctx.moveTo(x - (-sn) * r, y - c * r); ctx.lineTo(x + (-sn) * r, y + c * r);
      ctx.stroke();
      ctx.fillStyle = rgba(mix(p.rgb, { r: 255, g: 255, b: 255 }, 0.55), 1);
      ctx.beginPath(); ctx.arc(x, y, Math.max(0.7, p.size * 0.34), 0, TAU); ctx.fill();
    } else if (p.shape === 'leaf') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.rot);
      const rx = p.size * 1.5, ry = p.size * 0.62;
      ctx.fillStyle = rgba(p.rgb, 1);
      ctx.beginPath();
      ctx.moveTo(-rx, 0);
      ctx.quadraticCurveTo(0, -ry * 1.5, rx, 0);
      ctx.quadraticCurveTo(0, ry * 1.5, -rx, 0);
      ctx.fill();
      ctx.strokeStyle = rgba(mix(p.rgb, p.rgb, 0), 0.35);
      ctx.globalAlpha = a * 0.5;
      ctx.lineWidth = Math.max(0.6, p.size * 0.12);
      ctx.beginPath(); ctx.moveTo(-rx * 0.8, 0); ctx.lineTo(rx * 0.85, 0); ctx.stroke();
      ctx.restore();
    } else if (p.shape === 'streak') {
      const m = Math.hypot(p.vx, p.vy) || 1;
      const ux = p.vx / m, uy = p.vy / m;
      const tx = x - ux * p.len, ty = y - uy * p.len;
      const grad = ctx.createLinearGradient(tx, ty, x, y);
      grad.addColorStop(0, rgba(p.rgb, 0));
      grad.addColorStop(0.55, rgba(p.rgb, 0.6));
      grad.addColorStop(1, rgba(p.rgb, 0));
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(0.7, p.size);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  drawAfter(ctx, s);
  ctx.restore();
}

/* ───────────────────────── WeatherFx：全屏天气层 ───────────────────────── */

export interface WeatherFxOptions {
  motion: () => WeatherMotion;
  generating?: () => boolean;
  /** 下面三个一般不用传：默认从 localStorage / 系统媒体查询读（测试与预览可覆盖） */
  enabled?: () => boolean;
  level?: () => WeatherLevel;
  reducedMotion?: () => boolean;
}

export type WeatherFxState = 'idle' | 'disabled' | 'paused' | 'hidden' | 'playing';

export class WeatherFx {
  readonly box: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  /** 霜晶 / 冷息：外缘「磨砂玻璃」模糊层（中心透明，保持正文清晰） */
  private readonly frostGlass: HTMLDivElement;
  private readonly doc: Document;
  private readonly win: Window & typeof globalThis;
  private readonly shadow: ShadowRoot;
  private ctx: CanvasRenderingContext2D | null = null;
  private readonly sprites = new Map<string, HTMLCanvasElement>();
  private scenes: SceneState[] = [];
  private key = '';
  private raf = 0;
  private lastTs = 0;
  private mobile = false;
  private slow = false;
  private disposed = false;
  private state: WeatherFxState = 'idle';
  private w = 0;
  private h = 0;

  private readonly onSignal = (): void => { this.sync(); };
  private readonly onPrefs = (): void => { this.sync(); };
  private readonly onVisibility = (): void => { this.sync(); };
  private readonly onResize = (): void => { this.sync(); };
  private readonly mqlReduce: MediaQueryList | null;
  private readonly onReduce = (): void => { this.sync(); };
  private ro: ResizeObserver | null = null;
  private roTimer = 0;

  constructor(shadow: ShadowRoot, private readonly o: WeatherFxOptions) {
    this.shadow = shadow;
    this.doc = shadow.ownerDocument;
    this.win = this.doc.defaultView as Window & typeof globalThis;
    this.box = this.doc.createElement('div');
    this.box.setAttribute('data-k-fx-layer', 'weather');
    this.box.setAttribute('aria-hidden', 'true');
    /* 移除 contain:strict 避免部分移动浏览器全屏合成层异常 */
    this.box.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:hidden;pointer-events:none;z-index:0;display:none;';
    /* 磨砂玻璃层：仅桌面端霜晶 / 冷息时显示，移动端关闭以避免全屏遮罩 backdrop-filter 触发合成层黑屏 */
    this.frostGlass = this.doc.createElement('div');
    this.frostGlass.setAttribute('data-kami-frost-glass', '');
    this.frostGlass.setAttribute('aria-hidden', 'true');
    const glassMask = 'radial-gradient(ellipse 86% 82% at 50% 50%, transparent 46%, rgba(0,0,0,.5) 76%, #000 100%)';
    this.frostGlass.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none;background:transparent;-webkit-mask-image:' + glassMask + ';mask-image:' + glassMask + ';';
    /* 惰性创建与挂载 2D 上下文（且禁用 desynchronized:true，避免安卓 Chromium/WebView 透明覆盖层合成黑屏） */
    this.canvas = this.doc.createElement('canvas');
    this.canvas.setAttribute('data-kami-weather-canvas', '');
    this.canvas.width = 0;
    this.canvas.height = 0;
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    this.box.appendChild(this.frostGlass);
    if (shadow.firstChild) { shadow.insertBefore(this.box, shadow.firstChild); } else { shadow.appendChild(this.box); }
    try { this.mqlReduce = this.win.matchMedia ? this.win.matchMedia('(prefers-reduced-motion: reduce)') : null; } catch (e) { this.mqlReduce = null; }
    this.doc.addEventListener(WEATHER_SIGNAL_EVENT, this.onSignal);
    this.doc.addEventListener(WEATHER_FX_EVENT, this.onPrefs);
    this.doc.addEventListener('visibilitychange', this.onVisibility);
    this.win.addEventListener('resize', this.onResize);
    try { this.mqlReduce?.addEventListener('change', this.onReduce); } catch (e) { /* 旧 Safari 用 addListener */ try { (this.mqlReduce as unknown as { addListener?: (f: () => void) => void })?.addListener?.(this.onReduce); } catch (e2) { /* 无 */ } }
    /* 视口 / 宿主高度变化防抖（避免手机地址栏/原生下拉伸缩逐帧重建全屏画布） */
    try {
      const RO = (this.win as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
      if (typeof RO === 'function') {
        this.ro = new RO(() => {
          if (this.roTimer) { try { this.win.clearTimeout(this.roTimer); } catch (e) { /* ignore */ } }
          this.roTimer = this.win.setTimeout(() => { this.roTimer = 0; this.sync(); }, 180);
        });
        this.ro.observe(this.shadow.host as Element);
      }
    } catch (e) { this.ro = null; }
    this.sync();
  }

  private isMobile(w: number, coarse: boolean): boolean {
    if (coarse || w < 720) { return true; }
    try {
      const ua = this.win.navigator && this.win.navigator.userAgent ? this.win.navigator.userAgent : '';
      return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua);
    } catch (e) { return false; }
  }

  private releaseScene(): void {
    for (const scene of this.scenes) {
      for (const sheet of [scene.sky,scene.frostSheet]) {
        if (sheet) sheet.width=sheet.height=0;
      }
    }
    this.scenes = [];
    this.box.removeAttribute('data-kami-weather-layers');
  }

  private clearSprites(): void {
    for (const sp of this.sprites.values()) {
      sp.width = 0;
      sp.height = 0;
    }
    this.sprites.clear();
  }

  private clearFrostGlass(): void {
    this.frostGlass.style.display = 'none';
    this.frostGlass.style.removeProperty('backdrop-filter');
    this.frostGlass.style.removeProperty('-webkit-backdrop-filter');
  }

  private detachCanvas(): void {
    if (this.ctx && this.canvas.width > 0 && this.canvas.height > 0) {
      try { this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); } catch (e) { /* 忽略 */ }
    }
    this.canvas.width = 0;
    this.canvas.height = 0;
    if (this.canvas.parentNode) { this.canvas.remove(); }
  }

  /** 当前状态（排障 / 测试用） */
  getState(): WeatherFxState { return this.state; }

  private reduced(): boolean {
    if (this.o.reducedMotion) { return this.o.reducedMotion(); }
    return !!(this.mqlReduce && this.mqlReduce.matches);
  }

  /** 皮肤、动效档或设置变了：重读颜色与开关，必要时重建场景 */
  refresh(): void { this.sync(); }

  private layerRoot(): HTMLElement | null {
    return this.shadow.querySelector('[data-k-surface="layer"]') as HTMLElement | null;
  }

  private readPalette(sig: SceneWeatherSignal): Palette {
    const root = this.layerRoot();
    const mode: 'light' | 'dark' = root && root.getAttribute('data-k-mode') === 'light' ? 'light' : 'dark';
    const fb = fallbackPalette(mode, sig.tint);
    if (!root) { return fb; }
    let ink: Rgb | null = null;
    let accent: Rgb | null = null;
    try {
      const cs = this.win.getComputedStyle(root);
      const probe = this.doc.createElement('span');
      probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;';
      root.appendChild(probe);
      probe.style.color = 'var(--k-on)';
      ink = parseCssRgb(this.win.getComputedStyle(probe).color);
      probe.style.color = 'var(--k-accent)';
      accent = parseCssRgb(this.win.getComputedStyle(probe).color);
      probe.remove();
      void cs;
    } catch (e) { ink = null; accent = null; }
    return { ink: ink || fb.ink, accent: accent || fb.accent, tint: hexToRgb(sig.tint) || fb.tint, mode };
  }

  private sync(): void {
    if (this.disposed) { return; }
    const sig = currentSceneWeather(this.doc);
    const enabled = this.o.enabled ? this.o.enabled() : readWeatherFxEnabled(this.doc);
    const level = this.o.level ? this.o.level() : readWeatherFxLevel(this.doc);
    const motion = this.o.motion();
    let state: WeatherFxState;
    if (!sig) { state = 'idle'; }
    else if (!enabled) { state = 'disabled'; }
    else if (this.doc.hidden) { state = 'hidden'; }
    else if (motion !== 'full' || this.reduced()) { state = 'paused'; }
    else { state = 'playing'; }
    this.state = state;
    this.box.setAttribute('data-kami-weather-state', state);
    this.box.setAttribute('data-kami-weather-level', level);
    if (sig) { this.box.setAttribute('data-kami-weather', sig.kind); } else { this.box.removeAttribute('data-kami-weather'); }
    if (state !== 'playing' || !sig) {
      this.stopLoop();
      this.releaseScene();
      this.clearSprites();
      this.detachCanvas();
      this.clearFrostGlass();
      this.key = '';
      this.box.style.display = 'none';
      this.box.setAttribute('data-kami-weather-particles', '0');
      return;
    }
    const host = this.shadow.host as HTMLElement;
    const w = Math.min(4096, Math.max(1, host.clientWidth || this.win.innerWidth || 1));
    const h = Math.min(4096, Math.max(1, host.clientHeight || this.win.innerHeight || 1));
    const coarse = !!(this.win.matchMedia && this.win.matchMedia('(pointer: coarse)').matches);
    const mobile = this.isMobile(w, coarse);
    this.mobile = mobile;
    const frosty = !mobile && !['地下','太空','水下'].includes(sig.environment || '') && (sig.kind === 'frost' || sig.kind === 'cold');
    if (frosty) {
      const blur = sig.kind === 'frost' ? 3.2 : 1.8;
      const bf = 'blur(' + blur + 'px) saturate(.94)';
      this.frostGlass.style.setProperty('backdrop-filter', bf);
      this.frostGlass.style.setProperty('-webkit-backdrop-filter', bf);
      this.frostGlass.style.display = 'block';
    } else {
      this.clearFrostGlass();
    }
    if (this.canvas.parentNode !== this.box) { this.box.appendChild(this.canvas); }
    if (!this.ctx) {
      try { this.ctx = this.canvas.getContext('2d', { alpha: true }); } catch (e) { this.ctx = null; }
    }
    this.box.style.display = 'block';
    const palette = this.readPalette(sig);
    const dpr = mobile ? 1 : Math.min(1.5, Math.max(1, this.win.devicePixelRatio || 1));
    const key = JSON.stringify([sig.kind,sig.label,sig.atmosphere,sig.environment,sig.night,sig.season,level,w,h,dpr,palette]);
    if (key !== this.key) {
      this.stopLoop(); // Draw the new scene immediately, independent of the old frame budget.
      this.releaseScene();
      this.clearSprites();
      this.key = key;
      this.w = w; this.h = h;
      this.canvas.width = Math.max(1, Math.round(w * dpr));
      this.canvas.height = Math.max(1, Math.round(h * dpr));
      if (this.ctx) {
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.ctx.clearRect(0, 0, w, h);
      }
      this.scenes = composeAtmosphere(sig,level,w,h,palette,coarse);
      this.slow = this.scenes.every(s => ['fog','haze','cloud','sun','moon','cold','frost','heat'].includes(s.family)
        && !s.lightning && !s.windowRain);
      this.box.setAttribute('data-kami-weather-layers',this.scenes.map(s=>s.kind).join(' '));
      this.box.setAttribute('data-kami-weather-particles', String(this.scenes.reduce((sum,s)=>sum+s.particles.length,0)));
    }
    if (!this.ctx || !this.scenes.length) { return; }
    if (!this.raf) { this.startLoop(); }
  }

  private startLoop(): void {
    if (this.raf || this.disposed) { return; }
    this.lastTs = 0;
    // Preserve simulated speed on 60/90/120 Hz displays, even when drawing every other frame.
    let next = 0, sample = 0, cost = 0, busy = false, underLoad = false;
    const tick = (ts: number): void => {
      this.raf = 0;
      if (this.disposed || this.state !== 'playing' || !this.scenes.length || !this.ctx) { return; }
      if (ts + 0.8 < next) { this.raf = this.win.requestAnimationFrame(tick); return; }
      if (ts >= sample) {
        sample = ts + 500;
        busy = !!this.o.generating?.();
        if (cost > 11) underLoad = true;
        else if (cost < 6) underLoad = false;
      }
      const fps = underLoad ? (this.mobile ? 24 : 30) : this.mobile || this.slow || busy ? 30 : 60;
      const interval = 1000 / fps;
      next = (next && ts - next < interval ? next : ts) + interval;
      const start = this.win.performance.now();
      const dt = this.lastTs ? Math.min(0.05, Math.max(0, (ts - this.lastTs) / 1000)) : 0.016;
      this.lastTs = ts;
      for (const scene of this.scenes) {
        updateScene(scene,dt);
        drawScene(this.ctx,scene,this.doc,this.sprites,scene===this.scenes[0]);
      }
      cost = 0.85 * cost + 0.15 * (this.win.performance.now() - start);
      this.raf = this.win.requestAnimationFrame(tick);
    };
    this.raf = this.win.requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.raf) { try { this.win.cancelAnimationFrame(this.raf); } catch (e) { /* 忽略 */ } this.raf = 0; }
    this.lastTs = 0;
  }

  dispose(): void {
    if (this.disposed) { return; }
    this.disposed = true;
    this.stopLoop();
    if (this.roTimer) { try { this.win.clearTimeout(this.roTimer); } catch (e) { /* ignore */ } this.roTimer = 0; }
    try { this.ro?.disconnect(); } catch (e) { /* 已释放 */ }
    this.ro = null;
    this.doc.removeEventListener(WEATHER_SIGNAL_EVENT, this.onSignal);
    this.doc.removeEventListener(WEATHER_FX_EVENT, this.onPrefs);
    this.doc.removeEventListener('visibilitychange', this.onVisibility);
    this.win.removeEventListener('resize', this.onResize);
    try { this.mqlReduce?.removeEventListener('change', this.onReduce); } catch (e) { /* 旧浏览器 */ }
    try { (this.mqlReduce as unknown as { removeListener?: (f: () => void) => void })?.removeListener?.(this.onReduce); } catch (e) { /* 无 */ }
    this.releaseScene();
    this.clearSprites();
    this.detachCanvas();
    this.clearFrostGlass();
    this.box.remove();
  }
}
