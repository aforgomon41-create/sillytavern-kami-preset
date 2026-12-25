#!/usr/bin/env node
/**
 * 「全屏天气」产物接线守卫（只读产物）：
 * ① 运行库打包进了 WeatherFx 天气引擎与显示面板「外观表现」里的开关 / 强度控件（「全屏天气」「天气强度」，中文在压缩产物里是 \uXXXX 转义）；
 * ② 「🎨 显示」脚本写入 kami.weatherfx / kami.weatherfx.level 并广播 kami:weatherfx-changed；
 * ③ 消息前端把当前场景天气发布给天气层（kami:scene-weather / onSceneWeather），运行库的聊天前端有接线。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flattenScriptTrees } from './kami-doc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const p = process.argv[2];
if (!p || !fs.existsSync(p)) { console.error('找不到产物：' + p); process.exit(2); }
const preset = JSON.parse(fs.readFileSync(p, 'utf8'));
let bad = 0;
const ok = (cond, label, extra) => { if (!cond) bad++; console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra === undefined ? '' : '  ← ' + extra)); };

const esc = (text) => Array.from(text).map((ch) => ch.charCodeAt(0) > 127 ? String.fromCharCode(92) + 'u' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') : ch).join('');
const hasText = (content, text) => content.includes(text) || content.includes(esc(text));

console.log('=== 全屏天气接线验证（' + path.basename(p) + '） ===');

const flat = flattenScriptTrees(preset.extensions?.tavern_helper?.scripts || []);
const rtScript = flat.find((s) => String(s.name).indexOf('运行库') >= 0 && String(s.name).indexOf('🧪') < 0);
const rt = rtScript ? String(rtScript.content || '') : '';
ok(!!rtScript, '① 产物有运行库脚本');
ok(rt.includes('data-k-fx-layer') && rt.includes('data-kami-weather-canvas'), '① 运行库打包了全屏天气层（WeatherFx + canvas）');
ok(rt.includes('data-kami-weather-state') && rt.includes('data-kami-weather-level') && rt.includes('data-kami-weather-particles'), '① 天气层有状态 / 档位 / 粒子数属性');
ok(rt.includes('kami:scene-weather') && rt.includes('kami:weatherfx-changed') && rt.includes('kami.weatherfx.level') && rt.includes('kami.weatherfx'), '① 天气层监听场景天气与设置变更事件');
ok(rt.includes('data-kami-weather') && rt.includes('"downpour"') && rt.includes('"blizzard"') && rt.includes('"celestial"') && rt.includes('"toxic"') && rt.includes('"indoor"'), '① 天气效果规格覆盖主要天气类型（雨/雪/天象/毒雾/室内等）');
ok(hasText(rt, '全屏天气') && hasText(rt, '天气强度'), '① 显示面板有「全屏天气」开关与「天气强度」调节');
ok(hasText(rt, '全屏天气') && rt.includes('light') && rt.includes('medium') && rt.includes('strong'), '① 强度三档（light / medium / strong）已进产物');
ok(hasText(rt, '外观表现'), '① 控件位于显示面板「外观表现」分组内');
ok(rt.includes('onSceneWeather'), '① 运行库聊天前端接入了 onSceneWeather');

const dispScript = flat.find((s) => /显示/.test(String(s.name)) && String(s.name).indexOf('v') >= 0 && /显示 v/.test(String(s.name))) || flat.find((s) => /^🎨 显示/.test(String(s.name)));
const dc = dispScript ? String(dispScript.content || '') : '';
ok(!!dispScript, '② 产物有「🎨 显示」脚本');
ok(dc.includes('p.weatherFx = {') && dc.includes('setEnabled: function') && dc.includes('setLevel: function'), '② 显示脚本把天气开关 / 档位接进面板偏好');
ok(dc.includes("'kami.weatherfx'") && dc.includes("'kami.weatherfx.level'"), '② 显示脚本读写 kami.weatherfx / kami.weatherfx.level');
ok(dc.includes("'kami:weatherfx-changed'") && dc.includes('dispatchEvent(ev)'), '② 显示脚本改动后广播 kami:weatherfx-changed，天气层即时重读');
ok(dc.includes("s.getItem('kami.weatherfx') !== '0'") && dc.includes("return { enabled: true, level: 'light' };"), '② 默认开启、默认轻档（无值 / 读失败时）');

const msgScript = flat.find((s) => String(s.name).indexOf('消息前端') >= 0);
ok(!!msgScript, '③ 产物有消息前端脚本');
ok(rt.includes('onSceneWeather') && rt.includes('kami:scene-weather') && rt.includes('function publishSceneWeather') === false, '③ 运行库聊天前端带 onSceneWeather 回传，当前天气经 kami:scene-weather 广播');
ok(msgScript && String(msgScript.content || '').includes('sceneClockEnabled'), '③ 消息前端脚本仍向聊天前端提供时计开关（天气只在时计开启时有数据）');

console.log('');
if (bad) { console.log('★ 全屏天气接线验证失败 ' + bad + ' 条'); process.exit(1); }
console.log('全屏天气接线验证全部通过');
