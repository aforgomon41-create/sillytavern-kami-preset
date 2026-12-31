#!/usr/bin/env node
import { migrateComponentSelectors } from './css-scope.mjs';
/**
 * 卡密预设构建脚本
 * ------------------------------------------------------------
 * 输入（src/ 是唯一真相来源）：
 *   src/preset.base.json          预设本体（prompts / settings），构建时只做“注入”，不改
 *   src/scripts/meta.json         脚本顺序与元数据（name/id/enabled/info/button/data/export_with）
 *   src/scripts/*.js              脚本代码（文件内容即 content 字段）
 *   src/regex/list.json           ST 原生正则列表（唯一真相来源）
 * 输出：
 *   dist/kami-v{版本}-<N>-<日期>.json   N 自增，永不覆盖历史产物（版本见根目录 version.json）
 *   dist/build-manifest.json             构建台账（含每个源的 sha256）
 *
 * 用法：node build/build.mjs [--dry]
 * 命名（正式分发格式）：kami-v{大版本号}.{两位小版本号}-{构建号}-{日期}.json，
 *       例如 kami-v0.91-132-20260924.json。**版本号只在根目录 version.json 里改一处**，
 *       这里与发版工具、镜像清单都从它派生；「两位小版本」= 小数部分写两位。
 *       N 会从历史产物里的最大构建号继续递增（新旧命名都认），编号不断档。
 */
import { groupScriptTrees, expandRuntimeNext, expandSkinsNext } from './kami-doc.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

/* 正式分发文件名里的版本号段 —— **唯一真相是根目录的 version.json**（2026-09-24 收敛）：
   升版本只改那一处，产物名 / 发版 tag / 镜像清单版本号全从它派生。
   脚本与面板不读它（它们跑在酒馆里，只从预设名解析版本），所以那边本来就不需要跟着改。 */
const VERSION_FILE = path.join(ROOT, 'version.json');
const VERSION_INFO = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
const VERSION_M = /^(\d+)\.(\d{2})$/.exec(String(VERSION_INFO.version || '').trim());
if (!VERSION_M) {
  console.error('  [中止] version.json 里的 version 必须是「大版本.两位小版本」写法（例如 0.91）：' + JSON.stringify(VERSION_INFO.version));
  process.exit(1);
}
const V_MAJOR = Number(VERSION_M[1]);
const V_MINOR_STR = VERSION_M[2];

const argv = process.argv.slice(2);
const dry = argv.includes('--dry');

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));
import { expandRegexList, expandDecor, expandBaseCssJs, expandPresetParse, expandPanelGestures, expandGuideCopy, expandGuideDefaults } from './kami-doc.mjs';
import { execFileSync } from 'node:child_process';
import { resolveBranch, parseArtifactName, artifactName, crlfWorkingFiles } from './branch-tag.mjs';

/* 支线标记（2026-10-27）：只有明确确认 main / master 才允许不带后缀的正式包名。
   无法确认分支时直接中止；KAMI_BRANCH 必须显式写 main / master 或支线名，空值不再当成 main。 */
const BRANCH = resolveBranch(ROOT);
if (BRANCH.state === 'unknown') {
  console.error('  [中止] 无法确认当前分支：' + BRANCH.reason + '。');
  console.error('  构建已停止，未生成任何正式包名。请在明确的分支上构建；正式包需要本地 Git 确认主分支，测试包可设置 KAMI_BRANCH=<支线名>。');
  process.exit(1);
}
const BRANCH_TAG = BRANCH.tag;
if (BRANCH_TAG) {
  console.log('  [支线] 当前在支线「' + BRANCH_TAG + '」上构建：产物名带 -' + BRANCH_TAG + ' 后缀、构建号单独计数；支线产物不得发版或分发给用户');
}

/* 换行符检查（2026-10-27）：仓库用 .gitattributes 钉死 LF；老检出（Windows + autocrlf）的工作区仍可能是 CRLF，
   那样打出来的产物与别的机器不一致。只提示、不中止。 */
{
  const crlf = crlfWorkingFiles(ROOT);
  if (crlf.length) {
    console.log('  [换行] 警告：工作区有 ' + crlf.length + ' 个文本文件是 CRLF（例如 ' + crlf.slice(0, 3).join('、') + '）。' +
      '提交干净后执行一次 `git rm -r --cached -q . && git reset --hard` 按 .gitattributes 重新检出为 LF。');
  }
}
import { packSkinAssets } from './skin-assets.mjs';
import { minifyScript, stripJsComments, trimScriptIndent } from './minify.mjs';

/* ---------- 新前端（frontend-rewrite）：先打包运行库与内置皮肤，脚本内联要用 ---------- */
execFileSync(process.execPath, [path.join(ROOT, 'build/frontend-build.mjs')], { stdio: 'inherit' });

/* ---------- 读取源 ---------- */
const preset = readJson(path.join(SRC, 'preset.base.json'));
const meta = readJson(path.join(SRC, 'scripts', 'meta.json'));
const regexList = expandRegexList(ROOT, readJson(path.join(SRC, 'regex', 'list.json')));

if (!preset.extensions) preset.extensions = {};
if (!preset.extensions.tavern_helper) preset.extensions.tavern_helper = {};

/* ---------- 皮肤包收集（src/skins/<id>/skin.json + skin.css） ---------- */
function collectSkins() {
  const dir = path.join(SRC, 'skins');
  const out = [];
  const assetBudget = {bytes: 0};
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir).sort()) {
      const d = path.join(dir, name);
      if (!fs.statSync(d).isDirectory()) { continue; }
      const metaPath = path.join(d, 'skin.json');
      const cssPath = path.join(d, 'skin.css');
      if (!fs.existsSync(metaPath) || !fs.existsSync(cssPath)) { continue; }
      const m = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      out.push({ ...packSkinAssets(ROOT, name, m, assetBudget), css: migrateComponentSelectors(fs.readFileSync(cssPath, 'utf8')) });
    }
  }
  if (!out.length) {
    /* 设计师还没交付时：把兜底皮肤重新作用域成一套“开发占位皮肤”，让链路可跑通 */
    const base = fs.readFileSync(path.join(SRC, 'skin', 'base.css'), 'utf8');
    out.push({
      id: 'trpg',
      name: '奈亚子的TRPG（开发占位）',
      button: 'TRPG',
      scheme: 'dark',
      dev: true,
      tagline: '占位皮肤：等待设计师交付后替换',
      effects: [{ id: 'scanline', label: '扫描线（占位）', desc: '仅用于验证特效通道', default: false }],
      params: [{ id: 'glow', label: '辉光半径', group: '氛围', token: '--kami-glow-size', unit: 'px', min: 0, max: 24, step: 1, value: 0 }],
      css: base.split('html:not([data-kami-skin])').join('html[data-kami-skin="trpg"]'),
    });
    const alt = base.split('html:not([data-kami-skin])').join('html[data-kami-skin="dev-alt"]') +
      '\nhtml[data-kami-skin="dev-alt"] .kami-root{--kami-accent:#39d0c8;--kami-r-lg:4px;--kami-r-md:3px;--kami-blur:0px;--kami-title-transform:uppercase;}' +
      '\nhtml[data-kami-skin="dev-alt"] .kami-shell{border-left:3px solid var(--kami-accent);}';
    out.push({
      id: 'dev-alt',
      name: '开发占位·备选（Dev Alt）',
      button: 'ALT',
      scheme: 'dark',
      dev: true,
      tagline: '占位皮肤：用于验证切换链路',
      effects: [],
      params: [],
      css: alt,
    });
    console.log('  [皮肤] 警告：src/skins/ 为空，已注入 2 套开发占位皮肤（不可用于发布）');
  }
  return out;
}
const SKINS = collectSkins();
const skinsJson = JSON.stringify(SKINS);

/* 离线执行异步时序与状态回归；不访问服务、不写聊天或预设。 */
try {
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/skin-assets.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/audit-regressions.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/reasoning-references.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/guard-shape.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/resume-pure.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/cot-stream.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/cot-response.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/branch-tag.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/update-flow.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/update-progress.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/name-wrap.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/script-tree.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/script-upgrade.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/search-task.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/llm-settings.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/search-service.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/native-search.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/search-providers.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/search-results.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/toolbox-ui.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/slop-clean.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/hub-fit.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/llm-pool.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/data-migrate.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/local-store.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/preset-switches.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/tag-catalog.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/nai-pure.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/art-prompts.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/image-db.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/postproc-chat.mjs')], { stdio: 'inherit' });
  for (const check of ['world-schema', 'world-engine', 'world-prompts', 'image-perf', 'tag-perf', 'panel-perf', 'cache-history', 'cache-session', 'cache-world']) {
    execFileSync(process.execPath, [path.join(ROOT, 'test/harness', check + '.mjs')], { stdio: 'inherit' });
  }
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/cache-usage.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/pending-image.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/postproc-pure.mjs')], { stdio: 'inherit' });
  /* 正则前端自带建元素小工具、不依赖任何运行库（2026-11-04 旧运行库删掉后；原 2026-10-27「沿父窗口链取运行库」） */
  execFileSync(process.execPath, [path.join(ROOT, 'test/harness/frontend-runtime-reach.mjs')], { stdio: 'inherit' });
  /* 新前端（frontend-rewrite）：TypeScript 类型检查 + 单测（令牌引擎等） */
  const TSC = path.join(ROOT, 'node_modules/typescript/bin/tsc');
  execFileSync(process.execPath, [TSC, '-p', path.join(ROOT, 'tsconfig.json')], { stdio: 'inherit' });
  execFileSync(process.execPath, [TSC, '-p', path.join(ROOT, 'test/frontend/tsconfig.json')], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'build/run-ts-tests.mjs')], { stdio: 'inherit' });
} catch (e) {
  console.error('  [中止] 脚本回归检查失败，先修复再构建。');
  process.exit(1);
}

try {
  execFileSync(process.execPath, [path.join(ROOT,'build/lint-skins.mjs')], {stdio:'inherit'});
  execFileSync(process.execPath, [path.join(ROOT,'test/harness/skin-contract.mjs')], {stdio:'inherit'});
} catch (e) { console.error('组件库或皮肤校验失败'); process.exit(1); }

/* ---------- 文案校验（design/copy/copy-table.json 与四套 skin.json 必须一致） ---------- */
try {
  execFileSync(process.execPath, [path.join(__dirname, 'lint-copy.mjs')], { stdio: 'inherit' });
} catch (e) {
  console.error('  [中止] 文案表与皮肤包不一致，先修 design/copy/copy-table.json 或对应 skin.json。');
  process.exit(1);
}


/* ---------- 脚本编译护栏（src/scripts/*.js 必须全部能编译，编译不过就中止） ----------
 * 为什么需要：文案校验管 skin.json、lint-skins 管皮肤 CSS、verify-frontends 管两个前端，
 * **没有任何一步会看 src/scripts/*.js**——脚本里漏一个花括号，构建照样全绿，
 * 只有把预设导进酒馆才会发现（脚本直接不启动）。这里在写盘之前先机械编译一遍：
 *   · 普通脚本（IIFE / 函数体）→ new Function(源码)：编译，不执行；
 *   · ES 模块脚本（行首有 import / export）→ 函数体编译必然失败，
 *     交给 node 自己的模块语法检查（源码走 stdin，--input-type=module --check -）。
 * 判定「是不是模块脚本」只看**行首**有没有 import / export 声明。
 * 只编译、不执行：不进网络、不碰酒馆，构建依旧离线可跑。 */
const SCRIPT_NL = String.fromCharCode(10);
function looksLikeModuleScript(code) {
  return /^[ \t]*(import|export)\b/m.test(code);
}
{
  const dir = path.join(SRC, 'scripts');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort();
  const rows = [];
  const bad = [];
  for (const f of files) {
    const code = fs.readFileSync(path.join(dir, f), 'utf8');
    const isModule = looksLikeModuleScript(code);
    let err = null;
    if (isModule) {
      try {
        execFileSync(process.execPath, ['--input-type=module', '--check', '-'],
          { input: code, stdio: ['pipe', 'pipe', 'pipe'] });
      } catch (e) {
        const detail = (e.stderr && e.stderr.toString()) || e.message || String(e);
        err = detail.trim().split(SCRIPT_NL).filter(l => l.trim()).slice(-1)[0] || '模块语法检查失败';
      }
    } else {
      try { new Function(code); } catch (e) { err = (e && e.message) || String(e); }
    }
    rows.push({ file: f, mode: isModule ? '模块' : '函数体', err: err });
    if (err) { bad.push(f); }
  }
  console.log('=== 脚本编译检查 ===');
  for (const r of rows) {
    console.log(`  [编译] ${r.err ? '失败' : '通过'}  ${r.file}  (${r.mode})` +
      (r.err ? SCRIPT_NL + '        x ' + r.err : ''));
  }
  if (bad.length) {
    console.error('  [中止] ' + bad.length + ' 个脚本编译不通过：' + bad.join('、') + '，先修脚本语法再构建。');
    process.exit(1);
  }
}

/* ---------- 组装脚本 ---------- */
const scripts = meta.map(m => {
  let code = fs.readFileSync(path.join(SRC, 'scripts', m.file), 'utf8');
  if (code.includes('@@KAMI_SKINS@@')) {
    code = code.replace('/* @@KAMI_SKINS@@ */', 'var SKINS = ' + skinsJson + ';');
  }
  /* 装饰模块（src/decor/*.js）在构建期内联成字符串常量，运行时由脚本注入（契约 §8） */
  code = expandDecor(ROOT, code);
  /* 兜底皮肤（src/skin/base.css）与前端内联的是同一份：脚本里做成一个字符串常量 */
  code = expandBaseCssJs(ROOT, code);
  /* 预设结构解析器（test/harness/preset-parse.mjs）内联进脚本，规则只有一份 */
  code = expandPresetParse(ROOT, code);
  /* 运行库（React + Radix）只内联进「00-运行库.js」一份 */
  code = expandRuntimeNext(ROOT, code);
  code = expandSkinsNext(ROOT, code);
  /* 共享模块（_tools-bridge / _search-* / _custom-style-ui 等）统一从这里内联 */
  code = expandPanelGestures(ROOT, code);
  /* 引导文案（design/copy/guide-copy.json）内联进引导脚本，文案只有一份真相 */
  code = expandGuideCopy(ROOT, code);
  code = expandGuideDefaults(ROOT, code);
  /* ⚠️ 酒馆助手把脚本放进 iframe 的 <script type="module"> 里（srcdoc）。HTML 解析器在脚本正文里
     见到「<!--」之后又见到「<script」，就进入双重转义状态，真正的「</script>」不再结束元素 ——
     整条脚本一行都不执行，而且不报错（2026-10-30 两个运行库合成一条后撞上：新运行库里有 <!-- 正则、
     旧运行库里有 "<script>" 字符串，分开时各自都没事）。这些写法只出现在字符串 / 正则字面量里，
     统一改写成 \x3C，语义不变。 */
  code = code.replace(/<!--/g, '\\x3C!--').replace(/<(\/?)script/gi, '\\x3C$1script');
  if (/<!--|<\/?script/i.test(code)) { throw new Error(m.file + '：脚本正文里还有 <!-- 或 <script，会让酒馆助手的 iframe 不执行它'); }
  return {
    type: 'script',
    enabled: m.enabled !== false,
    name: m.name,
    id: m.id,
    content: code,
    info: m.info ?? '',
    button: m.button ?? { enabled: true, buttons: [] },
    data: m.data ?? {},
    export_with: m.export_with ?? { data: true, button: true },
  };
});
const folderDefinitions = JSON.parse(fs.readFileSync(path.join(SRC, 'scripts', 'folders.json'), 'utf8')).map(folder => ({
  ...folder,
  script_ids: folder.files.map(file => {
    const entry = meta.find(item => item.file === file);
    if (!entry) { throw new Error('文件夹引用未知脚本：' + file); }
    return entry.id;
  }),
}));
preset.extensions.tavern_helper.scripts = groupScriptTrees(scripts, folderDefinitions);
if (!preset.extensions.tavern_helper.variables) preset.extensions.tavern_helper.variables = {};

/* ---------- 组装正则（regex_scripts 为准，SPreset 镜像同步） ----------
 * ⚠️ 下面这段镜像同步**不能删**（2026-09-24 SPreset 冲突调查的结论；一度删过又装回来）：
 *   第三方 SPreset 脚本里有个处理器是 `if (SPresetSettings.RegexBinding.regexes) syncToST()`，
 *   而**空数组在 JS 里是真值** —— 一旦不写这块（RegexBinding.regexes 变成 []），它会走
 *   syncToST()，把 chatCompletionSettings.extensions.regex_scripts 覆盖成它在**加载时**算好的
 *   presetRegexes（那一刻 RegexBinding 是空的 → 空表），于是本预设的 11 条正则（含两个前端载荷）
 *   会被整表清空。块里保持与 regex_scripts 逐条一致时，那次写入是等值覆盖，等于空操作 —— 安全态。
 *   详见 .audit/SPreset冲突调查.md 与 docs/交接.md §五。 */
preset.extensions.regex_scripts = regexList;
if (preset.extensions.SPreset && preset.extensions.SPreset.RegexBinding) {
  preset.extensions.SPreset.RegexBinding.regexes = regexList;
}

/* ---------- 版本号自增 ---------- */
fs.mkdirSync(DIST, { recursive: true });

/* 同时扫描 dist/、预设JSON/（基线产物也在里面）与 mirror/（防止跨工作树构建时
   构建号回退到已发镜像版本之前），保证“每次构建都不覆盖历史产物，
   只在最后一个小版本号上 +1”，方便回档。
   ⚠️ **构建号按当前版本各自计数**（2026-09-25 用户裁定：升了版本号，构建号要重置）：
   只数「版本号段 == version.json 当前版本」的产物，所以 0.91 的第一个产物就是 -1，
   不会被 0.90 的 -141 顶到 -142。旧命名（卡密预设0.9-…）只在当前版本仍是 0.90/0.9 时参与计数。 */
const VER_PREFIX = 'v' + V_MAJOR + '.' + V_MINOR_STR;
const scanDirs = [DIST, path.join(ROOT, '预设JSON'), path.join(ROOT, 'mirror')];
let N = 0;
for (const dir of scanDirs) {
  if (!fs.existsSync(dir)) { continue; }
  for (const f of fs.readdirSync(dir)) {
    /* · 现行  kami-v<版本>-<构建号>-<日期>.json（2026-09-23 起：前缀由「卡密预设」改为 kami-，
            因为 GitHub Releases 会把非 ASCII 附件名直接削掉）—— 只认**当前版本**的
       · 旧命名 卡密预设0.9-52.json / 卡密预设0.9-260917-51.json（当前版本是 0.90/0.9 时才算） */
    /* 支线产物（…-<日期>-<支线>.json）只和同一支线的产物一起计数（2026-10-27） */
    const art = parseArtifactName(f);
    if (art) {
      if (('v' + art.major + '.' + art.minorDigits) === VER_PREFIX && art.branch === BRANCH_TAG) { N = Math.max(N, art.build); }
      continue;
    }
    let m = /^卡密预设v(\d+\.\d+)-(\d{1,4})-\d{8}\.json$/i.exec(f);
    if (m) {
      if (('v' + m[1]) === VER_PREFIX && !BRANCH_TAG) { N = Math.max(N, Number(m[2])); }
      continue;
    }
    m = /^(?:kami-|卡密预设)0\.9-(?:\d{6}-)?(\d{1,4})\.json$/i.exec(f);
    if (m && !BRANCH_TAG && (VER_PREFIX === 'v0.90' || VER_PREFIX === 'v0.9')) { N = Math.max(N, Number(m[1])); }
  }
}
N += 1;
const _d = new Date();
const dateTag = '' + _d.getFullYear() + String(_d.getMonth() + 1).padStart(2, '0') + String(_d.getDate()).padStart(2, '0');
const outName = artifactName(V_MAJOR, V_MINOR_STR, N, dateTag, BRANCH_TAG);
const outPath = path.join(DIST, outName);

preset.name = outName.replace(/\.json$/, '');

/* ---------- 产物号 / 产物名注入 ----------
 * 产物号：引导脚本用它判「这个产物看过没有」。
 * 产物名：给「本机当前是哪个版本」用的**权威来源**（2026-09-26 用户点名）——
 *   以前 40 号（关于页）与 70 号（更新检查）都是**从当前预设名解析版本**，
 *   而用户随时可能把预设改名（改成「我的卡密预设」之类），一改就解析不出来：
 *   40 号关于页显示不出版本，70 号更糟 —— `localVer === null` 时它按「本机版本未知」处理，
 *   于是每 6 小时就把同一个版本再推一次。
 *   现在改成**打包时把产物名写进脚本**：版本号不再依赖任何运行时状态，也不依赖别的脚本是否在运行
 *   （40 号里那条「不共用是为了不依赖 70 号是否在跑」的注释仍然成立：这里是构建期常量，不是跨脚本读取）。
 *   两条注入都保留：脚本里没有占位符就原样跳过（幂等）。 */
for (const s of scripts) {
  if (s.content.includes('@@KAMI_BUILD_N@@')) {
    s.content = s.content.split('@@KAMI_BUILD_N@@').join(String(N));
    console.log(`  [注入] 产物号 ${N} → ${s.name}`);
  }
  if (s.content.includes('@@KAMI_PRESET_NAME@@')) {
    s.content = s.content.split('@@KAMI_PRESET_NAME@@').join(outName.replace(/\.json$/, ''));
    console.log(`  [注入] 产物名 ${outName.replace(/\.json$/, '')} → ${s.name}`);
  }
}

/* ---------- 体积优化：脚本只去注释（+ 两个脚本语法压缩） ----------
 * 为什么不像通常那样全量改短变量名 / 去掉所有空格：
 *   构建的 14 个产物守卫里有 8 个按「带空格 / 单引号的源码措辞」检查接线（例如 var SELF_NAME = '…'、if (x) { y }），
 *   改名或重排空格会让它们误报，进而只能弱化守卫。这里选更稳的办法：
 *     · 全部脚本用 TypeScript 语法树精确去掉注释（保留引号、缩进、变量名与全部代码文本）；
 *       并用 esbuild 压缩前后做等价校验，结果不一致就回退原文（stripJsComments 内部完成）。
 *     · 只对 10-脚本按钮、20-防护 两个守卫不逐行检查的脚本做语法压缩（仍不改标识符名）。
 *   运行库 / 显示 / 消息前端三份已打包过的产物同样只去注释。
 * 放在占位注入之后执行，保证 @@KAMI_BUILD_N@@ 等也完成替换。 */
{
  const SYNTAX_ONLY = new Set(['10-脚本按钮.js', '20-防护.js']);
  let before = 0, after = 0;
  for (const s of scripts) {
    const m = meta.find(x => x.id === s.id);
    before += Buffer.byteLength(s.content);
    try {
      s.content = m && SYNTAX_ONLY.has(m.file) ? minifyScript(s.content) : stripJsComments(s.content);
      s.content = trimScriptIndent(s.content);
    } catch (e) { console.warn('  [体积] 压缩失败，保留原文：' + s.name + ' — ' + e.message); }
    after += Buffer.byteLength(s.content);
  }
  console.log('  [体积] 脚本去注释 / 缩进 / 语法压缩：' + (before / 1024).toFixed(1) + 'KB → ' + (after / 1024).toFixed(1) + 'KB（省 ' + ((before - after) / 1024).toFixed(1) + 'KB）');
}

/* ---------- 构建台账 ---------- */
const manifestPath = path.join(DIST, 'build-manifest.json');
const manifest = fs.existsSync(manifestPath) ? readJson(manifestPath) : { builds: [] };
const entry = {
  file: outName,
  builtAt: new Date().toISOString(),
  presetName: preset.name,
  scripts: scripts.map(s => ({ name: s.name, enabled: s.enabled, id: s.id, source: meta.find(m => m.id === s.id)?.file, sha256: sha(s.content), bytes: Buffer.byteLength(s.content) })),
  regex: regexList.map(r => ({ scriptName: r.scriptName, disabled: !!r.disabled, replacementBytes: Buffer.byteLength(r.replaceString || '') })),
  base: 'src/preset.base.json',
  baseSha256: sha(fs.readFileSync(path.join(SRC, 'preset.base.json'))),
};

console.log('=== 卡密预设构建 ===');
for (const s of entry.scripts) {
  console.log(`  [脚本] ${s.enabled ? '启用' : '停用'}  ${s.name}  (${s.bytes}B, sha ${s.sha256})  <= ${s.source}`);
}
for (const r of entry.regex) {
  console.log(`  [正则] ${r.disabled ? '停用' : '启用'}  ${r.scriptName}  (${r.replacementBytes}B)`);
}
console.log(`  [皮肤] ${SKINS.map(k => k.id + (k.dev ? '(占位)' : '')).join(', ')} 共 ${SKINS.length} 套`);
console.log(`  [输出] ${outName}`);
console.log(`  [版本] ${V_MAJOR}.${V_MINOR_STR}（来自 version.json）`);

if (dry) {
  console.log('  (--dry：未写盘)');
} else {
  fs.writeFileSync(outPath, JSON.stringify(preset), 'utf8');
  manifest.builds.push(entry);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`  [完成] ${outPath}  (${fs.statSync(outPath).size} bytes)`);
  /* 真实语义验证：按酒馆 engine.js 的替换语义重放并编译前端脚本，不通过就退出。
     ⚠️ 必须把**刚写出的那个文件**传进去：让验证脚本自己「按文件猜最新」在
     「构建号按版本重置」之后会挑错版本（2026-09-26 实测：新产物 0.91-30 已写出，
     验证却仍在跑 0.90-131，于是新加的前端正则被误报成「找不到该正则」）。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-frontends.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 前端真实语义验证未通过，产物已写出但请不要使用，先修前端。');
    process.exit(1);
  }
  /* 正文外壳链路（2026-09-26 起「前端|正文 v0.1」不再发 iframe 载荷：两个空标记夹正文 +
     45-正文外壳.js 在父文档里套壳）。它有自己的守卫，理由见那个文件头。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-body-shell.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 正文外壳链路验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 版本身份（产物名注入）：用户会改预设名，所以「本机是哪个版本」不许再依赖它。
     这条链路坏了是功能级的（更新脚本每 6 小时重推同一版、引导在 ASCII 产物名下永不自动弹），装个守卫。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-version-identity.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 版本身份验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 「非必要不开」条目（破限 / 抗审）：默认关，且选模型时不许跟着开。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-model-switch.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 「非必要不开」验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 角色名包裹：标记配平、文生图条目干净、三档齐全、两处入口都在。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-name-wrap.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 角色名包裹验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 常驻附加指令：纯逻辑内联进 35 号、注入原地改 content、面板那一对钩子都在。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-godcmd-pure.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 常驻附加指令验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 继承旧预设设置：复用同一台合并引擎、读对 API、先备份再覆盖。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-inherit.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 继承旧预设设置验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 压缩纯逻辑内联：解析器与对账器来自构建期内联，漏了只有真机点开面板才会炸。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-summarize-pure.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 压缩纯逻辑内联验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 自动标签处理：纯逻辑内联 + 新页位置 + MESSAGE_RECEIVED 接线（漏了只有真机才看得出来）。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-tags-pure.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 自动标签处理接线验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 思维链：切流模块内联 + 管线 order 15 + 原生块美化接线（漏了只有真机才看得出来）。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-cot-stream.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 思维链接线验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 面板交互接线：点击委托的每个分支都必须在（少一条就有一整类控件点不动）。
     ⚠️ 2026-10-15 加：清理临时探针时误删了「条目卡」那一条分支，
     构建与全部单测都没报错，一路发到线上，用户报「所有开关都失效」。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-panel-click.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 面板交互接线验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-scene-clock.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 场景时计接线验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 全屏天气：引擎、显示面板开关/强度、显示脚本读写广播、消息前端发布都要在产物里。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-weather-fx.mjs'), outPath], { stdio: 'inherit' });
    execFileSync(process.execPath, [path.join(ROOT, 'test/harness/scene-weather.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 全屏天气接线验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
  /* 🧩 运行库接线（2026-10-26 技术栈迁移）：它是所有面板的地基 ——
     脚本被关掉 / 排错位 / 占位没展开，都会让面板整片打不开。
     面板脚本里如果又出现内联的组件核心，也在这里拦下（否则体积优化白做）。 */
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'verify-runtime.mjs'), outPath], { stdio: 'inherit' });
    execFileSync(process.execPath, [path.join(ROOT, 'test/harness/migrate-dialog.mjs'), outPath], { stdio: 'inherit' });
  } catch (e) {
    console.error('  [中止] 运行库接线验证未通过，产物已写出但请不要使用，先修。');
    process.exit(1);
  }
}
