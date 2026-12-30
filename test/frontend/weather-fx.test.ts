import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  WEATHER_FX_SPEC, WEATHER_LEVEL_SCALE, WEATHER_LEVELS, WEATHER_FX_KEY, WEATHER_FX_LEVEL_KEY, WEATHER_FX_EVENT, WEATHER_SIGNAL_EVENT,
  publishSceneWeather, currentSceneWeather, readWeatherFxEnabled, readWeatherFxLevel, WeatherFx, type SceneWeatherSignal
} from '../../src/frontend/fx/weather';
import type { SceneWeatherKind } from '../../src/frontend/message/scene-clock';

const KINDS: SceneWeatherKind[] = ['sun', 'moon', 'partly', 'cloud', 'drizzle', 'rain', 'downpour', 'thunder', 'sleet', 'snow', 'blizzard', 'frost', 'fog', 'haze', 'breeze', 'gale', 'cold', 'heat', 'celestial', 'magic', 'weird', 'toxic', 'indoor', 'other'];

function makeDom(): { dom: JSDOM; win: Window & typeof globalThis; doc: Document } {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
  const win = dom.window as unknown as Window & typeof globalThis;
  /* jsdom 没有 canvas 2d：WeatherFx 在无 ctx 时只维护状态与粒子表，不画；视觉由真机/预览验证 */
  try { win.HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof win.HTMLCanvasElement.prototype.getContext; } catch (e) { /* ignore */ }
  /* jsdom 默认把页面当作不可见；测试里标成可见，让天气按正常页面播放 */
  try { Object.defineProperty(win.document, 'hidden', { value: false, configurable: true }); Object.defineProperty(win.document, 'visibilityState', { value: 'visible', configurable: true }); } catch (e) { /* ignore */ }
  return { dom, win, doc: win.document };
}

function mount(win: Window & typeof globalThis): { host: HTMLElement; shadow: ShadowRoot; root: HTMLElement } {
  const doc = win.document;
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const root = doc.createElement('div');
  root.setAttribute('data-k-surface', 'layer');
  root.setAttribute('data-k-mode', 'dark');
  root.style.setProperty('--k-on', 'rgb(230, 232, 238)');
  root.style.setProperty('--k-accent', 'rgb(147, 168, 187)');
  shadow.appendChild(root);
  return { host, shadow, root };
}

const sig = (kind: SceneWeatherKind, label: string = kind): SceneWeatherSignal => ({ kind, label, tint: '#3f8cc9', flavor: 'modern' });

test('全屏天气规格：24 种天气词逐一有对应效果（17 个效果族，极光已移除），轻中强三档倍率递增', () => {
  for (const k of KINDS) {
    const s = WEATHER_FX_SPEC[k];
    assert.ok(s, '缺少天气效果 ' + k);
    assert.ok(!!s.family && s.intensity > 0, k + ' 的效果不完整');
  }
  assert.equal(Object.keys(WEATHER_FX_SPEC).length, KINDS.length, '规格表覆盖 24 种天气词');
  assert.deepEqual([...WEATHER_LEVELS], ['light', 'medium', 'strong']);
  assert.ok(WEATHER_LEVEL_SCALE.light < WEATHER_LEVEL_SCALE.medium && WEATHER_LEVEL_SCALE.medium < WEATHER_LEVEL_SCALE.strong, '轻 < 中 < 强');
  /* 主要效果族都有人用 */
  const families = new Set(Object.values(WEATHER_FX_SPEC).map((x) => x.family));
  for (const f of ['rain', 'sleet', 'snow', 'fog', 'haze', 'cloud', 'sun', 'moon', 'frost', 'cold', 'heat', 'leaves', 'magic', 'weird', 'toxic', 'indoor', 'other']) { assert.ok(families.has(f as never), '缺少效果族 ' + f); }
  assert.equal(families.size, 17, '极光移除后剩 17 个效果族');
  assert.equal(families.has('aurora' as never), false, '极光效果族已移除');
  assert.equal(WEATHER_FX_SPEC.celestial.family, 'other', '天象词（极光 / 流星 / 晚霞等）走中性微光兜底，不再有极光');
});

test('全屏天气偏好：默认开启、默认轻档，键值可读写', () => {
  const { win, doc } = makeDom();
  assert.equal(readWeatherFxEnabled(doc), true, '没有设置时默认开启');
  assert.equal(readWeatherFxLevel(doc), 'light', '没有设置时默认轻档');
  win.localStorage.setItem(WEATHER_FX_KEY, '0');
  assert.equal(readWeatherFxEnabled(doc), false);
  win.localStorage.setItem(WEATHER_FX_KEY, '1');
  assert.equal(readWeatherFxEnabled(doc), true);
  win.localStorage.setItem(WEATHER_FX_LEVEL_KEY, 'medium');
  assert.equal(readWeatherFxLevel(doc), 'medium');
  win.localStorage.setItem(WEATHER_FX_LEVEL_KEY, 'strong');
  assert.equal(readWeatherFxLevel(doc), 'strong');
  win.localStorage.setItem(WEATHER_FX_LEVEL_KEY, '乱写的值');
  assert.equal(readWeatherFxLevel(doc), 'light');
});

test('全屏天气生命周期：挂层位置、开/关、轻中强、动效档、减少动态、换天气、无天气与销毁', () => {
  const { win, doc } = makeDom();
  const { shadow, root } = mount(win);
  let motion: 'full' | 'calm' | 'off' = 'full';
  let reduce = false;
  const wx = new WeatherFx(shadow, { motion: () => motion, reducedMotion: () => reduce });

  assert.ok(wx.box.parentNode === shadow, '天气层挂进 Shadow DOM');
  assert.ok(wx.box.compareDocumentPosition(root) & 4, '天气层排在渲染面之前（在面板与弹窗下面）');
  assert.equal(wx.box.getAttribute('data-k-fx-layer'), 'weather');
  assert.equal(wx.box.getAttribute('aria-hidden'), 'true');
  assert.equal(wx.box.style.display, 'none');
  assert.equal(wx.getState(), 'idle');
  assert.equal(wx.box.getAttribute('data-kami-weather-state'), 'idle');

  publishSceneWeather(doc, sig('rain', '小雨'));
  assert.equal(wx.getState(), 'playing');
  assert.equal(wx.box.getAttribute('data-kami-weather'), 'rain');
  assert.equal(wx.box.getAttribute('data-kami-weather-level'), 'light', '默认轻档');
  assert.equal(wx.box.style.display, 'block');
  const cnt = (): number => Number(wx.box.getAttribute('data-kami-weather-particles'));
  const light = cnt();
  assert.ok(light > 0, '轻档也有粒子');

  win.localStorage.setItem(WEATHER_FX_LEVEL_KEY, 'medium');
  doc.dispatchEvent(new win.Event(WEATHER_FX_EVENT));
  const medium = cnt();
  assert.ok(medium > light, '中档粒子比轻档多');
  win.localStorage.setItem(WEATHER_FX_LEVEL_KEY, 'strong');
  doc.dispatchEvent(new win.Event(WEATHER_FX_EVENT));
  const strong = cnt();
  assert.ok(strong > medium, '强档粒子比中档多');
  assert.equal(wx.box.getAttribute('data-kami-weather-level'), 'strong');

  win.localStorage.setItem(WEATHER_FX_KEY, '0');
  doc.dispatchEvent(new win.Event(WEATHER_FX_EVENT));
  assert.equal(wx.getState(), 'disabled');
  assert.equal(wx.box.style.display, 'none');
  assert.equal(wx.box.getAttribute('data-kami-weather-particles'), '0');
  win.localStorage.setItem(WEATHER_FX_KEY, '1');
  doc.dispatchEvent(new win.Event(WEATHER_FX_EVENT));
  assert.equal(wx.getState(), 'playing');

  motion = 'calm'; wx.refresh();
  assert.equal(wx.getState(), 'paused', '动效平静档不播全屏天气');
  assert.equal(wx.box.style.display, 'none');
  motion = 'off'; wx.refresh();
  assert.equal(wx.getState(), 'paused');
  motion = 'full'; wx.refresh();
  assert.equal(wx.getState(), 'playing');

  reduce = true; wx.refresh();
  assert.equal(wx.getState(), 'paused', '系统要求减少动态时暂停');
  reduce = false; wx.refresh();
  assert.equal(wx.getState(), 'playing');

  publishSceneWeather(doc, sig('blizzard', '风雪大作'));
  assert.equal(wx.box.getAttribute('data-kami-weather'), 'blizzard');
  assert.equal(wx.getState(), 'playing');

  publishSceneWeather(doc, null);
  assert.equal(wx.getState(), 'idle');
  assert.equal(wx.box.getAttribute('data-kami-weather'), null);
  assert.equal(wx.box.style.display, 'none');

  publishSceneWeather(doc, sig('snow', '雪'));
  assert.equal(wx.getState(), 'playing');
  wx.dispose();
  assert.equal(wx.box.isConnected, false, '销毁后移除天气层');
  publishSceneWeather(doc, sig('rain', '雨'));
  assert.equal(wx.box.isConnected, false, '销毁后再来天气不会再挂回去');
});

test('七项气象共用一个画布，主天气不变时也响应能见度、强度、环境切换', () => {
  const { win, doc } = makeDom();
  const { shadow } = mount(win);
  const fx = new WeatherFx(shadow, { motion: () => 'full', reducedMotion: () => false });
  const atmosphere = { 天空:'阴', 降水:'雨', 强度:'小', 风力:4, 气温:18, 能见度:'正常', 特殊:['雷电'] };
  const signal = { ...sig('thunder', '雷雨'), atmosphere };
  const layers = () => fx.box.getAttribute('data-kami-weather-layers');
  const count = () => Number(fx.box.getAttribute('data-kami-weather-particles'));
  publishSceneWeather(doc, signal);
  assert.equal(layers(), 'cloud drizzle');
  const light = count();
  publishSceneWeather(doc, { ...signal, atmosphere:{ ...atmosphere, 强度:'暴', 能见度:'薄雾' } });
  assert.equal(layers(), 'cloud fog downpour');
  assert.ok(count() > light);
  assert.equal(fx.box.querySelectorAll('canvas').length, 1);
  publishSceneWeather(doc, { ...signal, environment:'地下' });
  assert.equal(layers(), 'indoor');
  publishSceneWeather(doc, null);
  assert.equal(layers(), null);
  fx.dispose();
});

test('电脑和手机的云雾底纹、飘动雾团不越界，日光按面积和亮度减弱', () => {
  for (const [width,height] of [[1440,900],[390,844]] as const) {
    const { win, doc } = makeDom();
    const { shadow, host } = mount(win);
    Object.defineProperties(host,{clientWidth:{value:width},clientHeight:{value:height}});
    let tick: FrameRequestCallback;
    win.requestAnimationFrame = cb => { tick=cb; return 1; };
    win.cancelAnimationFrame = () => {};
    const draws: {tile:boolean;y:number;h:number;alpha:number}[] = [];
    const lights: {radius:number;color:string}[] = [];
    const noop = () => {};
    win.HTMLCanvasElement.prototype.getContext = function () {
      return {
        globalAlpha:1, save:noop, restore:noop, clearRect:noop, fillRect:noop, setTransform:noop,
        scale:noop, translate:noop, rotate:noop, arc:noop, fill:noop, beginPath:noop,
        createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)}), putImageData:noop,
        createRadialGradient:(_x:number,_y:number,_r:number,_a:number,_b:number,radius:number)=>({
          addColorStop:(offset:number,color:string)=>{ if (!offset) lights.push({radius,color}); }
        }),
        drawImage(this:{globalAlpha:number},img:HTMLCanvasElement,_x:number,y:number,_w:number,h:number) {
          draws.push({tile:img.height===88,y,h,alpha:this.globalAlpha});
        }
      };
    } as unknown as typeof win.HTMLCanvasElement.prototype.getContext;
    const fx = new WeatherFx(shadow,{motion:()=>'full',reducedMotion:()=>false,level:()=>'medium'});
    let opacity = 0;
    for (const [label,limit] of [['薄雾',0.08],['雾',0.16],['浓雾',0.25],['阴',0.13]] as const) {
      const fog = label !== '阴';
      publishSceneWeather(doc,sig(fog?'fog':'cloud',label));
      for (let i=1;i<=18;i++) {
        draws.length=0;
        tick!(i*50);
      }
      const tiles = draws.filter(d=>d.tile), blobs=draws.filter(d=>!d.tile);
      assert.equal(tiles[0]!.h,height*limit);
      assert.ok(blobs.length>0);
      assert.ok(blobs.every(d=>fog ? d.y>=height*(1-limit)-0.001 : d.y+d.h<=height*limit+0.001));
      if (fog) { assert.ok(tiles[0]!.alpha>opacity); opacity=tiles[0]!.alpha; }
    }
    lights.length=0;
    publishSceneWeather(doc,sig('sun','晴'));
    tick!(20);
    assert.ok(lights[0]!.radius<=Math.max(width,height)*0.66/Math.sqrt(3)+0.001);
    assert.ok(lights[0]!.color.endsWith(',0.103)'));
    fx.dispose();
  }
});

test('天气广播：同值不重复发；每个天气类型都能建出粒子，且轻 ≤ 中 ≤ 强、强 > 轻', () => {
  const { win, doc } = makeDom();
  const { shadow } = mount(win);
  const wx = new WeatherFx(shadow, { motion: () => 'full', reducedMotion: () => false });
  let events = 0;
  doc.addEventListener(WEATHER_SIGNAL_EVENT, () => { events++; });
  publishSceneWeather(doc, sig('rain', '雨'));
  publishSceneWeather(doc, sig('rain', '雨'));
  assert.equal(events, 1, '相同天气只广播一次');
  assert.deepEqual(currentSceneWeather(doc), sig('rain', '雨'));
  publishSceneWeather(doc, null);
  publishSceneWeather(doc, null);
  assert.equal(events, 2, '相同 null 也只广播一次');

  for (const kind of KINDS) {
    publishSceneWeather(doc, sig(kind, kind));
    assert.equal(wx.getState(), 'playing', kind + ' 应能播放');
    assert.equal(wx.box.getAttribute('data-kami-weather'), kind);
    const counts: number[] = [];
    for (const lv of ['light', 'medium', 'strong'] as const) {
      win.localStorage.setItem(WEATHER_FX_LEVEL_KEY, lv);
      doc.dispatchEvent(new win.Event(WEATHER_FX_EVENT));
      assert.equal(wx.box.getAttribute('data-kami-weather-level'), lv);
      counts.push(Number(wx.box.getAttribute('data-kami-weather-particles')));
    }
    assert.ok(counts[0]! > 0, kind + ' 轻档应有粒子');
    assert.ok(counts[0]! <= counts[1]! && counts[1]! <= counts[2]!, kind + ' 粒子数应随档位递增：' + counts.join('/'));
    assert.ok(counts[2]! > counts[0]!, kind + ' 强档应多于轻档：' + counts.join('/'));
  }
  wx.dispose();
});

test('磨砂玻璃层：只有霜晶 / 冷息播放时显示，切到雨或关闭后隐藏', () => {
  const { win, doc } = makeDom();
  const { shadow } = mount(win);
  const wx = new WeatherFx(shadow, { motion: () => 'full', reducedMotion: () => false });
  const glass = wx.box.querySelector('[data-kami-frost-glass]') as HTMLElement;
  assert.ok(glass, '天气层带磨砂玻璃子层');
  assert.equal(glass.style.display, 'none', '没有天气时隐藏');
  publishSceneWeather(doc, sig('frost', '霜'));
  assert.equal(glass.style.display, 'block', '霜晶播放时显示磨砂玻璃');
  assert.ok(String(glass.style.getPropertyValue('backdrop-filter')).includes('blur('), '带轻微背景模糊');
  publishSceneWeather(doc, sig('cold', '冷息'));
  assert.equal(glass.style.display, 'block', '冷息也显示磨砂玻璃');
  publishSceneWeather(doc, sig('rain', '雨'));
  assert.equal(glass.style.display, 'none', '切到雨隐藏');
  publishSceneWeather(doc, sig('frost', '霜'));
  wx.dispose();
  assert.equal(glass.style.display, 'none', '销毁后隐藏');
});

test('视口变化：按新尺寸重建 canvas（像素尺寸匹配宿主，不靠 CSS 拉伸），粒子数随面积变化', () => {
  const { win, doc } = makeDom();
  const { shadow } = mount(win);
  const wx = new WeatherFx(shadow, { motion: () => 'full', reducedMotion: () => false });
  publishSceneWeather(doc, sig('rain', '雨'));
  assert.equal(wx.getState(), 'playing');
  const cv = wx.canvas;
  const w0 = win.innerWidth, h0 = win.innerHeight;
  assert.equal(cv.width, Math.round(w0 * 1), '初始画布宽度 = 视口宽度 × dpr');
  assert.equal(cv.height, Math.round(h0 * 1), '初始画布高度 = 视口高度 × dpr');
  const c0 = Number(wx.box.getAttribute('data-kami-weather-particles'));
  Object.defineProperty(win, 'innerWidth', { value: 1440, configurable: true });
  Object.defineProperty(win, 'innerHeight', { value: 1000, configurable: true });
  win.dispatchEvent(new win.Event('resize'));
  assert.equal(cv.width, 1440, '窗口变宽后画布内部宽度重算为 1440');
  assert.equal(cv.height, 1000, '窗口变高后画布内部高度重算为 1000（不是把旧画布拉高）');
  const c1 = Number(wx.box.getAttribute('data-kami-weather-particles'));
  assert.ok(c1 > c0, '面积变大后粒子数随之增加：' + c0 + ' → ' + c1);
  wx.dispose();
});

test('移动端黑屏回归防护：禁用 desynchronized、惰性挂载并释放画布、移动端禁用遮罩磨砂并限 DPR=1', () => {
  const { win, doc } = makeDom();
  const calls: Array<{ type: string; opts: unknown }> = [];
  win.HTMLCanvasElement.prototype.getContext = function (type: string, opts?: unknown) {
    calls.push({ type, opts });
    return null;
  } as unknown as typeof win.HTMLCanvasElement.prototype.getContext;

  const { shadow } = mount(win);
  const wx = new WeatherFx(shadow, { motion: () => 'full', reducedMotion: () => false });
  assert.equal(wx.box.style.contain, '', '容器不再设置 contain:strict');
  assert.equal(calls.length, 0, 'idle 构造阶段不提前创建 2D 上下文');
  assert.equal(wx.canvas.isConnected, false, 'idle 阶段 canvas 不挂入 DOM');
  assert.equal(wx.canvas.width, 0);
  assert.equal(wx.canvas.height, 0);

  // 桌面播放：懒创建 ctx 且绝不传入 desynchronized:true
  publishSceneWeather(doc, sig('rain', '雨'));
  assert.equal(wx.getState(), 'playing');
  assert.equal(wx.canvas.isConnected, true, 'playing 阶段挂载 canvas');
  assert.ok(calls.length > 0, 'playing 阶段才请求 2D 上下文');
  for (const c of calls) {
    const o = (c.opts || {}) as Record<string, unknown>;
    assert.notEqual(o.desynchronized, true, '绝不使用 desynchronized:true');
  }

  // 关闭天气：卸载 canvas 并把 backing-store 清零
  win.localStorage.setItem(WEATHER_FX_KEY, '0');
  doc.dispatchEvent(new win.Event(WEATHER_FX_EVENT));
  assert.equal(wx.getState(), 'disabled');
  assert.equal(wx.canvas.isConnected, false, 'disabled 阶段卸载 canvas');
  assert.equal(wx.canvas.width, 0);
  assert.equal(wx.canvas.height, 0);
  assert.equal(wx.box.style.display, 'none');

  // 重新开启 + 切到手机视口（390×844, dpr=3）+ 霜晶/冷息：禁用磨砂玻璃并锁 DPR=1
  Object.defineProperty(win, 'innerWidth', { value: 390, configurable: true });
  Object.defineProperty(win, 'innerHeight', { value: 844, configurable: true });
  Object.defineProperty(win, 'devicePixelRatio', { value: 3, configurable: true });
  win.localStorage.setItem(WEATHER_FX_KEY, '1');
  publishSceneWeather(doc, sig('frost', '霜'));
  doc.dispatchEvent(new win.Event(WEATHER_FX_EVENT));
  assert.equal(wx.getState(), 'playing');
  assert.equal(wx.canvas.isConnected, true, '重新开启后重新挂载 canvas');
  assert.equal(wx.canvas.width, 390, '移动端 DPR 锁定为 1');
  assert.equal(wx.canvas.height, 844, '移动端画布高度按逻辑像素计算');
  const glass = wx.box.querySelector('[data-kami-frost-glass]') as HTMLElement;
  assert.equal(glass.style.display, 'none', '移动端霜晶禁用全屏遮罩磨砂玻璃');
  assert.equal(glass.style.getPropertyValue('backdrop-filter'), '', '移动端不设置 backdrop-filter');

  publishSceneWeather(doc, sig('cold', '冷息'));
  assert.equal(glass.style.display, 'none', '移动端冷息同样禁用全屏遮罩磨砂玻璃');

  wx.dispose();
  assert.equal(wx.canvas.isConnected, false, 'dispose 后卸载 canvas');
  assert.equal(wx.canvas.width, 0);
  assert.equal(wx.canvas.height, 0);
});
