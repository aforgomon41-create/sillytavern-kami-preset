#!/usr/bin/env node
/**
 * 内置皮肤打包：src/skins-next/<id>/{skin.json, skin.css?, header.svg?, assets/*} → .cache/frontend/skins.json
 * 前端契约 5.5 第 6 条、6.3、14：清单校验、CSS 检查、**每个配色方案都不允许出现自动校正**，任何一项不过就构建失败。
 * 素材打成 data: URL（以后可改为 blob: 共享池），并检查单张与总量预算。
 */
import fs from 'node:fs';
import { prepareBuiltin } from './builtin-manifest.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = path.join(ROOT, 'src', 'skins-next');
const OUT = path.join(ROOT, '.cache', 'frontend', 'skins.json');
const ONE_MAX = 300 * 1024, TOTAL_MAX = 1700 * 1024;

/* 引擎是 TypeScript：现场打一份给 node 用 */
const tmp = path.join(ROOT, '.cache', 'frontend', 'engine-node.mjs');
fs.mkdirSync(path.dirname(tmp), { recursive: true });
await esbuild.build({ stdin: { contents: "export { validateManifest } from './src/frontend/skin-engine/package';\nexport { composeSkin } from './src/frontend/skin-engine/compose';\nexport { lintSkinCss } from './src/frontend/skin-engine/lint-css';\nexport { contrast } from './src/frontend/skin-engine/color';", resolveDir: ROOT, loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', outfile: tmp, packages: 'external', loader: { '.css': 'text' }, logLevel: 'silent' });
/* 跨平台：绝对路径在 Windows 上是 D:\…，ESM 只认 file:// URL；pathToFileURL 在 Windows / WSL / Linux 上都给出正确形式 */
const { validateManifest, composeSkin, lintSkinCss, contrast } = await import(pathToFileURL(tmp).href + '?t=' + Date.now());

const problems = [];
const skins = [];
const aiChanCss = fs.readFileSync(path.join(DIR, 'ai-chan.css'), 'utf8');
let total = 0;
const dirs = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((d) => fs.statSync(path.join(DIR, d)).isDirectory()).sort() : [];
/* 顺序与系列：src/skins-next/series.json（default 排第一 = 没选过皮肤的用户落到的那一套；之后按系列顺序） */
const SERIES = JSON.parse(fs.readFileSync(path.join(DIR, 'series.json'), 'utf8'));
const seriesOf = new Map();
const ids = [SERIES.default];
for (const sr of SERIES.series || []) { for (const sid of sr.skins) { if (ids.includes(sid)) { problems.push('series.json：' + sid + ' 登记了两次'); } ids.push(sid); seriesOf.set(sid, { id: sr.id, name: sr.name }); } }
for (const d of dirs) { if (!ids.includes(d)) { problems.push(d + '：目录在 src/skins-next/ 里，但 series.json 没登记（不知道排在哪、属于哪个系列）'); } }
for (const sid of ids) { if (!dirs.includes(sid)) { problems.push('series.json 登记了 ' + sid + '，但没有这个目录'); } }
for (const id of ids) {
  const d = path.join(DIR, id);
  if (!fs.existsSync(d)) { continue; }
  const fail = (m) => problems.push(id + '：' + m);
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(d, 'skin.json'), 'utf8')); } catch (e) { fail('skin.json 读不了：' + e.message); continue; }
  if (manifest.id !== id) { fail('清单 id（' + manifest.id + '）与目录名不一致'); }
  if (manifest.series) { fail('series 由构建按 series.json 写入，清单里不要手写'); }
  if (seriesOf.has(id)) { manifest.series = seriesOf.get(id); }
  /* 外链字体的分片表（build/frontend/fetch-fonts.mjs 生成，提交进仓库）：并进 fonts */
  const genFonts = path.join(d, 'fonts.gen.json');
  if (fs.existsSync(genFonts)) { manifest.fonts = [...(manifest.fonts || []), ...JSON.parse(fs.readFileSync(genFonts, 'utf8'))]; }
  prepareBuiltin(manifest);
  for (const e of validateManifest(manifest)) { fail(e); }
  const cssPath = path.join(d, 'skin.css');
  let css = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : '';
  // 系列通用的角色布局在打包时合并，外部皮肤及运行时仍只接收一份完整的 CSS。
  if (manifest.series?.id === 'ai-chan') { css += '\n' + aiChanCss; }
  // 仅内置皮肤使用的题图。SVG 作为静态图片随包分发，沿用原有素材预算和 CSS 检查。
  const artPath = path.join(d, 'header.svg');
  if (fs.existsSync(artPath)) {
    const art = fs.readFileSync(artPath);
    total += art.length;
    if (art.length > ONE_MAX) { fail('header.svg 超过单张预算'); }
    css += '\n[data-k-ornament="panel-art"] { --k-panel-art: url("data:image/svg+xml;base64,' + art.toString('base64') + '"); }';
  }
  for (const i of css ? lintSkinCss(css) : []) { fail('skin.css 第 ' + i.line + ' 行：' + i.message); }
  const assetUrls = {};
  for (const [name, a] of Object.entries(manifest.assets || {})) {
    const f = path.join(d, a.file);
    if (!fs.existsSync(f)) { fail('素材不存在：' + a.file); continue; }
    const buf = fs.readFileSync(f); total += buf.length;
    if (buf.length > ONE_MAX) { fail('素材 ' + a.file + ' 超过单张预算（' + Math.round(buf.length / 1024) + 'KB > 300KB）'); }
    assetUrls[name] = 'data:image/' + (a.file.toLowerCase().endsWith('.png') ? 'png' : 'webp') + ';base64,' + buf.toString('base64');
  }
  /* 内置皮肤：每个配色方案、每档对比度设置都不允许出现自动校正 */
  for (const mode of Object.keys(manifest.schemes || {})) {
    try {
      const c = composeSkin(manifest, { scheme: mode, density: 'cozy', motion: 'full', fontScale: 1 }, { skinCss: css });
      for (const x of c.corrections) { fail(mode + ' 方案需要自动校正：' + x.token + ' 对 ' + x.against + ' 只有 ' + x.before + '（要 ' + x.required + '），' + x.from + ' → 建议 ' + x.to); }
      /* 消息内容的对白 / 心理描写颜色（契约 6.8）：每个配色都要写，对消息底色（bg）≥ 4.5 : 1。不经令牌引擎，所以在这里查 */
      const msg = {};
      const re = /\[data-k-scheme=["']?([\w-]+)["']?\][^{]*\{([^}]*)\}/g;
      let mm;
      while ((mm = re.exec(css))) {
        if (mm[1] !== mode) { continue; }
        for (const k of ['dialogue', 'thought']) { const v = new RegExp('--k-msg-' + k + '\\s*:\\s*(#[0-9a-fA-F]{3,6})').exec(mm[2]); if (v) { msg[k] = v[1]; } }
      }
      for (const k of ['dialogue', 'thought']) {
        if (!msg[k]) { fail(mode + ' 方案没写 --k-msg-' + k + '（每个配色都要在 [data-k-surface][data-k-scheme="' + mode + '"] 上给一个十六进制颜色）'); continue; }
        const r = contrast(msg[k], c.tokens.bg);
        if (r < 4.5) { fail(mode + ' 方案的 --k-msg-' + k + ' ' + msg[k] + ' 对消息底色 ' + c.tokens.bg + ' 只有 ' + r.toFixed(2) + '（要 4.5）'); }
      }
    } catch (e) { fail(mode + ' 方案合成失败：' + e.message); }
  }
  /* 提示（不拦）：预设条目名里的 emoji 还有哪些没映射到图标 */
  const emojiList = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/frontend/ds/icons/preset-emojis.json'), 'utf8')).map((x) => x.emoji);
  const norm = (e) => e.replace(/\uFE0F/g, '');
  const mapped = new Set(Object.keys(manifest.icons || {}).map(norm));
  const missing = emojiList.filter((e) => !mapped.has(norm(e)));
  if (missing.length) { console.log('[内置皮肤] 提示：' + id + ' 还有 ' + missing.length + ' 个预设 emoji 没映射图标（照常显示 emoji）：' + missing.join(' ')); }
  skins.push({ manifest, css, assetUrls });
}
if (total > TOTAL_MAX) { problems.push('全部内置皮肤素材超过总预算（' + Math.round(total / 1024) + 'KB > ' + Math.round(TOTAL_MAX / 1024) + 'KB）'); }
if (problems.length) { console.error('[内置皮肤] 不通过：\n  ' + problems.join('\n  ')); process.exit(1); }
fs.writeFileSync(OUT, JSON.stringify(skins));
console.log('[内置皮肤] ' + skins.length + ' 套通过（' + (skins.map((s) => s.manifest.id).join('、') || '暂无') + '），素材共 ' + Math.round(total / 1024) + 'KB → ' + path.relative(ROOT, OUT));
