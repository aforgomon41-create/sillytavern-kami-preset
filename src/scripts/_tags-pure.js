/* ============================================================================
 * 卡密预设 · 标签处理（纯逻辑，构建期内联进 40-预设设置.js）
 * ----------------------------------------------------------------------------
 * 干什么：AI 回复里的成对标签（`<content>…</content>` 这种）**没闭合**时，把结尾补上，
 *   或者把配不上对的标签本身删掉。检测与改写全在这里，一行 DOM / 一行酒馆 API 都没有 ——
 *   于是可以离线单测（test/harness/tags-pure.mjs），也不用为了改一句话去开浏览器。
 *
 * 为什么要管（谁在消费这些标签，见 docs/皮肤契约.md §5 与 src/regex/list.json）：
 *   标签名单的**唯一真相**是预设条目「🧩 标签格式」（src/preset.base.json，用
 *   `{{setvar::content_start::<content>}}` 的形式把全部标签列了一遍）。逐个对应：
 *
 *   <out_body>        总标签：包住正文与前后处理块    → 隐藏|XML结构间换行 A/B
 *   <introduction>    前处理块                        → 同上
 *   <content>         正文块                          → 前端|正文 v0.1（缺闭合 ⇒ 整块外壳不出现）
 *   <appendix>        后处理块                        → 隐藏|XML结构间换行 A/B
 *   <think>           原生思维链（DeepSeek/GLM）      → 酒馆本体 reasoning.js 解析
 *   <nyaruko_think>   显式思维链（Gemini 等）         → 前端|显式思维链 v0.1
 *   <image>           文生图                          → 屏蔽|图片与<god>(仅保留一楼)
 *   <image_Tag>       图片标签                        → 同上
 *   <MakeImage>       生图指令                        → 同上
 *   <god>             ROOT 权限指令                   → 同上
 *   <medium>          正文里的 HTML 美化部件          → 屏蔽|HTML美化代码
 *   <medium_content>  HTML 美化的留档文字             → 隐藏|HTML美化留档文字
 *   <summary>         摘要                            → 隐藏|摘要/设定、压缩|摘要/设定
 *   <char_setting>    角色设定                        → 同上两条
 *   <world_threads>   世界推演                        → 隐藏|摘要/设定、压缩|摘要/设定
 *   <offstage>        场外故事                        → 隐藏|摘要/设定（只隐藏楼层显示，原文保留）
 *   <options>         行动选项                        → 前端|行动选项 v0.2
 *
 *   `<summary>` 未闭合是**双重伤害**：摘要原文会露在楼层里，而且「压缩|摘要/设定」那条正则
 *   要求至少一组完整闭合对 —— 零匹配时 String.replace 原样返回，整层全文照发，压缩静默失效。
 *
 * 三个档位（面板上的三档开关）：
 *   off   什么都不做
 *   close 补全：给没闭合的开始标签补上闭合标签
 *   del   删除：把配不上对的标签本身删掉（内容原样保留）
 *
 * 覆盖模式（面板上那颗开关，2026-10-01 用户点名「无论是什么标签都会处理」）：
 *   打开后不再只看登记表 —— 正文里任何像标签的东西（`<foo>` / `</foo>`）都按当前档位处理，
 *   于是以后预设加新标签、或者别的角色卡带自己的标签，都不用再来登记。
 *   唯一豁免是**浏览器自带的 HTML 标签**（见 HTML_TAGS：br / div / span / a / img 这类）：
 *   它们要么根本没有闭合写法（空元素），要么是 AI 拿来写卡片的骨架 ——
 *   补结尾只会在正文里塞乱码（`<br>` → `<br></br>`），删除档更会把卡片拆散。
 *   覆盖进来的标签与自定义标签同一待遇：sibling 一律 false（不当作别人的分界，补位一律消息末尾）。
 *   标签名允许中文：首字是字母或汉字，其余是字母数字下划线或汉字（`<状态栏>` / `<心声>` 都认）。
 *   范围是汉字基本区与扩展 A（\u4e00-\u9fff / \u3400-\u4dbf）；日文假名、韩文不在内。
 *   注意：没开覆盖模式、又没把它填进自定义标签时，正文里的中文尖括号照旧不算标签。
 *
 * 补位沿用2026-10-11用户裁定：缺少的结束标签紧贴开始标签自身插入。
 * 这不能隔离思维链中的引用：空标签同样会触发角色卡正则。因此40号在调用本模块之前，
 * 先复用 _reasoning-references.js 将完整思维块中的引用全角化；响应通道也在酒馆正则前做同样处理。
 * 思维链边界缺失时40号不会调用本模块，避免把真实外层补成空壳。
 *
 * ⚠️ 不改的东西：正文一个字都不动，只增删标签本身。
 *   三段区间里的尖括号一律不当标签看：``` / ~~~ 围起来的代码块、`<medium>` / `<medium_content>`
 *   （AI 在那里写 HTML 前端部件）、`<details>`（预设明确允许 AI 在卡片里写 `<details><summary>` ——
 *   不排除的话那个 `summary` 会被当成没闭合的摘要块，把 `</summary>` 补到卡片外面去）。
 * ========================================================================== */

/* 登记表：只认这些标签。加新标签就来这里加一行（名字 / 中文用途 / 是不是「平级兄弟块」）。 */
export var TAG_SPECS = [
  { tag: 'out_body', label: '总标签', sibling: false },
  { tag: 'introduction', label: '前处理', sibling: true },
  { tag: 'search_results', label: '搜索资料', sibling: false },
  { tag: 'content', label: '正文块', sibling: true },
  { tag: 'appendix', label: '后处理', sibling: true },
  { tag: 'think', label: '原生思维链', sibling: true },
  { tag: 'nyaruko_think', label: '显式思维链', sibling: true },
  { tag: 'medium', label: 'HTML 美化', sibling: false },
  { tag: 'medium_content', label: 'HTML 留档', sibling: false },
  { tag: 'summary', label: '摘要', sibling: true },
  { tag: 'char_setting', label: '角色设定', sibling: true },
  { tag: 'world_threads', label: '世界推演', sibling: true },
  { tag: 'offstage', label: '场外故事', sibling: true },
  { tag: 'options', label: '行动选项', sibling: true },
  { tag: 'image', label: '文生图', sibling: true },
  { tag: 'image_Tag', label: '图片标签', sibling: true },
  { tag: 'MakeImage', label: '生图指令', sibling: true },
  { tag: 'god', label: '指令（god）', sibling: true }
];

/* 档位清单（off / close / del）。**目前只有单测与文档引用它**：面板那边的三档表叫 `TAGFIX_MODES`、
   带中文按钮文字（在 40 号里），两边靠「档位 id 同名」对上，没有代码级依赖。 */
export var FIX_MODES = ['off', 'close', 'del'];

/* ── 覆盖模式（2026-10-01 用户点名「无论是什么标签都会处理」） ──
   打开后不看登记表：任何 `<名字>` / `</名字>` 都按当前档位处理。
   唯一豁免是**浏览器自带的 HTML 标签**，名单按 HTML 标准列：
     · 空元素（br / img / hr / input…）压根没有闭合写法，补一个 </br> 就是往正文里塞乱码；
     · 常见排版与结构标签（div / span / a / table…）是 AI 写卡片的骨架，补结尾会把后面正文圈进去，
       删除档更会把卡片拆散。
   小写比对，所以 <DIV> 也认。**登记表里的标签优先** —— <summary> 是预设的摘要块，不在豁免之列
   （它本来就在 <details> 区间里被跳过）。 */
export var HTML_TAGS = ('area base br col embed hr img input link meta param source track wbr ' +
  'a abbr address article aside audio b bdi bdo big blockquote body button canvas caption cite ' +
  'code colgroup data dd del dfn details dialog div dl dt em fieldset figcaption figure font footer form ' +
  'h1 h2 h3 h4 h5 h6 head header hgroup html i iframe ins kbd label legend li main map mark menu ' +
  'meter nav noscript object ol optgroup option output p picture pre progress q rp rt ruby s samp ' +
  'script section select slot small span strike strong style sub sup table tbody td template ' +
  'textarea tfoot th thead time title tr tt u ul var video svg path circle rect line polygon ' +
  'polyline ellipse defs use symbol g text tspan').split(' ');

export function isHtmlTag(name) {
  return HTML_TAGS.indexOf(String(name == null ? '' : name).toLowerCase()) >= 0;
}

/* 覆盖进来的标签临时造一条 spec：没有中文用途（label 统一「其他标签」），
   sibling 一律 false —— 与自定义标签同理，拿不准的新标签不该有「给别人当分界」的权力。 */
export function coverSpec(name) {
  return { tag: name, label: '其他标签', sibling: false, cover: true };
}

export function tagSpecOf(name, specs) {
  var list = specs || TAG_SPECS;
  for (var i = 0; i < list.length; i++) { if (list[i].tag === name) { return list[i]; } }
  return null;
}

/* ── 自定义标签（面板上那个输入框，2026-09-30 用户点名） ──
   用户填进来的标签并进登记表一起管。规则：
     · 一行里可以写多个，逗号 / 顿号 / 空格 / 换行都算分隔符（用户不该被分隔符难住）；
     · 标签名只认字母开头的字母数字下划线（与 XML 标签名同规则），带尖括号也行（写了就替用户去掉）；
     · 已经在内置登记表里的忽略掉（内置的本来就管），重复的也去重；
     · 自定义标签的 sibling 一律 false：它**不当作别人的分界**。
       理由：分界规则会让别的标签提前闭合，拿不准的新标签不该有这个权力（宁可补在末尾）。 */
export function parseCustomTags(text) {
  var raw = String(text == null ? '' : text);
  var parts = raw.split(/[\s,，、;；|]+/);
  var out = [], seen = {}, i, name;
  for (i = 0; i < parts.length; i++) {
    name = parts[i].replace(/[<>\/]/g, '');
    if (!name) { continue; }
    if (!/^[A-Za-z\u4e00-\u9fff\u3400-\u4dbf][A-Za-z0-9_\u4e00-\u9fff\u3400-\u4dbf]{0,31}$/.test(name)) { continue; }
    if (tagSpecOf(name, TAG_SPECS)) { continue; }
    if (seen[name]) { continue; }
    seen[name] = 1;
    out.push(name);
  }
  return out;
}

/* 内置登记表 + 用户自定义 = 这一次实际要管的标签。
   自定义的排在后面，`sibling:false`（见上），label 统一叫「自定义」。 */
export function specsWithCustom(custom) {
  var out = TAG_SPECS.slice(), i;
  var list = (custom && custom.length) ? custom : [];
  for (i = 0; i < list.length; i++) {
    var name = (typeof list[i] === 'string') ? list[i] : (list[i] && list[i].tag);
    if (!name || tagSpecOf(name, TAG_SPECS)) { continue; }
    out.push({ tag: name, label: '自定义', sibling: false, custom: true });
  }
  return out;
}

/* 代码块（``` 或 ~~~ 围起来的段落）的区间：这些地方里的尖括号不当标签看 */
export function codeRanges(text) {
  var out = [], re = /^[ \t]*(```|~~~)/gm, m, start = -1;
  while ((m = re.exec(text))) {
    if (start < 0) { start = m.index; }
    else { out.push([start, m.index + m[0].length]); start = -1; }
  }
  if (start >= 0) { out.push([start, text.length]); }   /* 没关上的代码块：一直到末尾 */
  return out;
}

/* 某个 HTML 标签**里面**的区间（`<medium>…</medium>` 之间的那一段）。
   返回的是夹在两个标签中间的部分，**不含标签自己** —— 含进去的话，`<medium>` 自己没写闭合时
   连它这个开始标签都会被跳过，于是「补一个 `</medium>`」这件事根本不会发生（踩过）。
   没写闭合标签就一路算到消息末尾。 */
export function htmlRegions(text, name, code) {
  var out = [], low = text.toLowerCase(), lname = name.toLowerCase(), close = '</' + lname + '>';
  var codes = code || codeRanges(text);
  var re = new RegExp('<' + name + '\\b((?:"[^"]*"|\x27[^\x27]*\x27|/(?!>)|[^<>"\x27/])*)(/?)>', 'gi'), m;
  var outerCloses = ['content', 'out_body', 'appendix', 'introduction'];
  if (lname === 'details') { outerCloses.push('medium', 'medium_content'); }
  while ((m = re.exec(text))) {
    if (inRanges(codes, m.index)) { continue; }
    if (m[2] === '/') { continue; }
    var inner = m.index + m[0].length;
    var end = -1, pos = inner;
    while (pos <= low.length) {
      var found = low.indexOf(close, pos);
      if (found < 0) { break; }
      if (!inRanges(codes, found)) { end = found; break; }
      pos = found + close.length;
    }
    if (end < 0) {
      var cap = text.length;
      for (var i = 0; i < outerCloses.length; i++) {
        var oc = '</' + outerCloses[i] + '>', oPos = inner;
        while (oPos < cap) {
          var oFound = low.indexOf(oc, oPos);
          if (oFound < 0 || oFound >= cap) { break; }
          if (!inRanges(codes, oFound)) { cap = oFound; break; }
          oPos = oFound + oc.length;
        }
      }
      out.push([inner, cap]);
      if (cap >= text.length) { break; }
      re.lastIndex = cap;
      continue;
    }
    out.push([inner, end]);
    re.lastIndex = end + close.length;       /* 从闭合标签后面接着找下一个 */
  }
  return out;
}

/* 一律不当标签看的区间：代码块 + HTML 卡片区（`<medium>` / `<medium_content>` / `<details>`）。
   `<details>` 那一条是**防误伤**：预设允许 AI 在卡片里写 `<details><summary>标题</summary>…</details>`，
   不排除的话那个 `summary` 会被当成本预设的摘要块，凭空补一个 `</summary>` 到卡片外面去。 */
export function skipRanges(text) {
  var codes = codeRanges(text);
  var out = codes.slice();
  ['medium', 'medium_content', 'details'].forEach(function (n) {
    var r = htmlRegions(text, n, codes);
    for (var i = 0; i < r.length; i++) { out.push(r[i]); }
  });
  return out;
}

function inRanges(ranges, at) {
  for (var i = 0; i < ranges.length; i++) { if (at >= ranges[i][0] && at < ranges[i][1]) { return true; } }
  return false;
}

/* 把文本切成标签记号流。默认只有登记表里的标签才算记号，其余尖括号（`<div>`、`<br>` 之类）一律忽略；
   coverage 为真时改成「全认」，但仍豁免 HTML_TAGS 里那些浏览器自带标签。
   属性段排掉 `<`（挡掉嵌套尖括号，也避免 `<a<a<a…` 把正则拖进回溯），并且**不许吃掉结尾那个 `/`** ——
   写成 `/(?!>)` + `[^<>"'/]` 才认得出 `<MakeImage prompt="a>b"/>` 是自闭合（用贪婪的 `[^<>"']` 时
   那段会把 `/` 吞进属性里，于是自闭合被当成开始标签，平白补出一个 `</MakeImage>`，实测踩过）。 */
export function tokenize(text, specs, coverage) {
  var out = [], re = /<(\/?)([A-Za-z\u4e00-\u9fff\u3400-\u4dbf][A-Za-z0-9_\u4e00-\u9fff\u3400-\u4dbf]*)((?:"[^"]*"|'[^']*'|\/(?!>)|[^<>"'\/])*)(\/?)>/g, m;
  var skip = skipRanges(text);
  while ((m = re.exec(text))) {
    if (inRanges(skip, m.index)) { continue; }
    var spec = tagSpecOf(m[2], specs);
    if (!spec) {
      /* 覆盖模式：登记表里没有的也认，HTML 自带标签除外（见 HTML_TAGS） */
      if (!coverage || isHtmlTag(m[2])) { continue; }
      spec = coverSpec(m[2]);
    }
    if (m[4] === '/') { continue; }                 /* 自闭合：不参与配对 */
    out.push({
      tag: m[2], label: spec.label, sibling: !!spec.sibling,
      close: m[1] === '/',
      start: m.index, end: m.index + m[0].length
    });
  }
  return out;
}

/* 续写完整回复时，模型可能又输出一套完整 out_body。
   仅在原回复完整、且追加后仍是多段完整外壳时，移除中间的外壳边界。
   不动正文、内部区块或搜索记录；复用标签分词以避开代码与 HTML 卡片。 */
export function mergeContinuedOutBody(text, before) {
  if (typeof text !== 'string' || typeof before !== 'string' || !before || text.length <= before.length) { return text; }
  function outer(value) {
    var comments = [], re = /<!--[\s\S]*?(?:-->|$)/g, match;
    while ((match = re.exec(value))) { comments.push([match.index, re.lastIndex]); }
    return tokenize(value, [{ tag: 'out_body' }], false).filter(function (token) { return !inRanges(comments, token.start); });
  }
  /* 其他收到消息的处理器可能已重排搜索标签的空白，不能要求原文逐字前缀相同。 */
  var tokens = outer(text), prior = outer(before);
  if (prior.length !== 2 || prior[0].close || !prior[1].close || before.slice(0, prior[0].start).trim() || before.slice(prior[1].end).trim()) { return text; }
  if (tokens.length < 4 || tokens.length % 2 || text.slice(tokens[tokens.length - 1].end).trim()) { return text; }
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i].close !== (i % 2 === 1)) { return text; }
    if (i > 1 && i % 2 === 0 && text.slice(tokens[i - 1].end, tokens[i].start).trim()) { return text; }
  }
  var result = text;
  for (var j = tokens.length - 2; j >= 1; j--) { result = result.slice(0, tokens[j].start) + result.slice(tokens[j].end); }
  return result;
}

/* 扫一遍：谁没闭合、谁是孤立的闭合标签。
   交错写法（`<甲><乙></甲></乙>`）里被夹住的那个，补位点记在**救它的那个闭合标签前面**
   （`item.at`）—— 那正是用户说的「补到紧挨着标签的前面」。 */
export function scanTags(text, specs, coverage) {
  var toks = tokenize(text, specs, coverage);
  var stack = [], unclosed = [], stray = [], pairs = [], i, k;
  for (i = 0; i < toks.length; i++) {
    var t = toks[i];
    if (!t.close) { stack.push(t); continue; }
    k = -1;
    for (var j = stack.length - 1; j >= 0; j--) { if (stack[j].tag === t.tag) { k = j; break; } }
    if (k < 0) { stray.push(t); continue; }
    /* k 之上那些开始标签等不到自己的闭合了（交错写法）：记成没闭合，补位点就是眼前这个闭合标签 */
    for (var q = stack.length - 1; q > k; q--) {
      var los = stack[q];
      los.at = t.start;
      unclosed.push(los);
    }
    pairs.push({ tag: stack[k].tag, openStart: stack[k].start, closeStart: t.start });
    stack.length = k;
  }
  for (i = 0; i < stack.length; i++) { unclosed.push(stack[i]); }
  return { tokens: toks.length, unclosed: unclosed, stray: stray, pairs: pairs, ok: !unclosed.length && !stray.length };
}

/* ⚠️ **2026-10-11 起，补全档不再调用这个函数**（保留导出只是为了不动对外契约，
   构建守卫 verify-tags-pure.mjs 与单测都还列着它）。
   它实现的是**旧**规则：补到"后面那个写完整的兄弟块"前面、或消息末尾。
   新规则（用户裁定）是"闭合标签紧贴开始标签自身"，位置 = 开始标签的 end，
   直接算得出来，不需要绕这一圈 —— 见 repairTags 里 close 分支的注释。

   旧规则为什么要退场：闭合标签插在**别处**，会把开始与闭合之间的跨度撑大，
   于是前端那条 /<content>([\s\S]*?)<\/content>/ 抓到的
   不再是正文本身（正文被吞、被截断，或整条不匹配 → 前端不出现）。
   紧贴自身补出来的是**一对空标签**，不可能改变任何真标签之间的从属关系。

   ——以下为旧规则原文，留作参考——
   ① 被别的闭合标签救下来的（`item.at`）→ 补在那个标签前面；
   ② 后面紧跟着一个「写完整的兄弟块」→ 补在那个块前面；
   ③ 否则补在消息末尾（`<out_body>` 与 `<medium>` 系列永远走这一条）。 */
export function closeAt(text, item, scan, specs) {
  var at = (typeof item.at === 'number') ? item.at : text.length, i;
  if (typeof item.at === 'number') { return at; }
  var self = tagSpecOf(item.tag, specs);
  if (!self || !self.sibling) { return at; }        /* 总标签 / 嵌在正文里的：永远补末尾 */
  for (i = 0; i < scan.pairs.length; i++) {
    var p = scan.pairs[i];
    if (p.openStart <= item.end) { continue; }
    var spec = tagSpecOf(p.tag, specs);
    if (!spec || !spec.sibling) { continue; }
    /* 只有「这个兄弟块之后全都写完整了」才算分界 —— 后面还有没闭合的标签时，
       说明那个块本身就在这个没闭合的块里面，分界不成立（硬切会把半个块切开）。 */
    var tailOk = true;
    for (var u = 0; u < scan.unclosed.length; u++) {
      if (scan.unclosed[u].start > p.openStart) { tailOk = false; break; }
    }
    if (!tailOk) { continue; }
    if (p.openStart < at) { at = p.openStart; }
  }
  return at;
}

/* 主函数：按档位改写文本。
   返回 { text, mode, closed:[标签名], removed:[标签名], strayLeft:[标签名], changes:[…], changed }
   `changes` 是**这一次实际会动的东西**（用户 2026-09-30 要求确认窗报这个，而不是「我管哪些标签」）：
     { kind:'close'|'remove', tag, label, from:<原文片段>, n:<合并后的条数> }
   —— close 的 from 就是将要插进去的那个闭合标签（`</content>`）；
      remove 的 from 是被删掉的那一段原文（`<options>` 或 `</options>`，一眼能看出删的是头还是尾）。 */
export function repairTags(text, mode, specs, coverage) {
  var src = String(text == null ? '' : text);
  var res = { text: src, mode: mode, closed: [], removed: [], strayLeft: [], changes: [], changed: false };
  if (mode !== 'close' && mode !== 'del') { return res; }
  var scan = scanTags(src, specs, coverage);
  var i, spec;
  if (mode === 'close') {
    /* ── 补位规则（2026-10-11 用户裁定，改掉了原来的"补到块后面"）──
       没闭合的开始标签，闭合标签**紧贴着它自己补**：
           <a>内容   →   <a></a>内容
       不再去找"后面那个写完整的兄弟块"、也不再补到消息末尾。
       原来的规则（补在兄弟块前面）有个要命的问题：闭合标签插在**别处**，
       于是闭合与开始之间的跨度被撑大，前端那条 /<content>([\s\S]*?)<\/content>/ 抓到的
       就不再是正文本身 —— 正文被吞、被截断，或者整条不匹配（前端不出现）。
       紧贴自身补出来的是一对**空标签**。它仍可能被正则命中，不能用来保护标签引用；
       思维链引用已经由40号的前置保护阶段隔离，此处仅处理剩余真实结构。

       ⚠️ 由此带来的语义变化（用户已知悉并要求这么改）：
       标签**不再"包住"它的内容**了 —— 内容是留在标签对**外面**的。
       因此凡是"从标签里取内容"的消费者都会拿到空内容。
       受影响的清单见本次提交的报告（nyaruko_think / summary / options 等）。 */
    var todo = [];
    for (i = 0; i < scan.unclosed.length; i++) {
      var it = scan.unclosed[i];
      /* 插入点 = 这个开始标签的**结束位置**（原文索引）。 */
      todo.push({ at: (typeof it.end === 'number') ? it.end : src.length, insert: '</' + it.tag + '>', tag: it.tag, label: it.label });
    }
    /* 位置从大到小插入，插入不会互相挪位；位置全按**原文**算好，绝不边插边算 */
    todo.sort(function (a, b) { return b.at - a.at; });
    var out = src;
    for (i = 0; i < todo.length; i++) {
      out = out.slice(0, todo[i].at) + todo[i].insert + out.slice(todo[i].at);
      res.closed.push(todo[i].tag);
    }
    res.text = out;
    /* 补全模式不动孤立的闭合标签，只把它们报出来（面板上提醒用户可以切档位） */
    for (i = 0; i < scan.stray.length; i++) { res.strayLeft.push(scan.stray[i].tag); }
    res.changed = !!res.closed.length;
    /* changes 按**它在最终文本里的先后**排（人读的顺序）：位置小的在前；
       同一个位置的，后插进去的反而更靠前（内层先补）。插入本身是倒着做的，所以这里要重排。 */
    var ordered = todo.map(function (t, idx) { return { at: t.at, seq: idx, insert: t.insert, tag: t.tag, label: t.label }; });
    ordered.sort(function (a, b) { return (a.at !== b.at) ? (a.at - b.at) : (b.seq - a.seq); });
    for (i = 0; i < ordered.length; i++) {
      spec = tagSpecOf(ordered[i].tag, specs);
      res.changes.push({ kind: 'close', tag: ordered[i].tag, label: ordered[i].label || (spec && spec.label) || '', from: ordered[i].insert, n: 1 });
    }
  } else {
    /* 删除模式：配不上对的开始标签与孤立的闭合标签，删掉标签本身，内容原样留着 */
    var cuts = [], c;
    for (c = 0; c < scan.unclosed.length; c++) { cuts.push([scan.unclosed[c].start, scan.unclosed[c].end, scan.unclosed[c].tag, scan.unclosed[c].label]); }
    for (c = 0; c < scan.stray.length; c++) { cuts.push([scan.stray[c].start, scan.stray[c].end, scan.stray[c].tag, scan.stray[c].label]); }
    /* 先按**文档先后**留一份给 changes（人读的顺序），再倒着删（倒着删才不会挪动前面的位置） */
    var inDoc = cuts.slice().sort(function (a, b) { return a[0] - b[0]; });
    for (c = 0; c < inDoc.length; c++) {
      spec = tagSpecOf(inDoc[c][2], specs);
      res.changes.push({ kind: 'remove', tag: inDoc[c][2], label: inDoc[c][3] || (spec && spec.label) || '', from: src.slice(inDoc[c][0], inDoc[c][1]), n: 1 });
    }
    cuts.sort(function (a, b) { return b[0] - a[0]; });
    var out2 = src;
    for (c = 0; c < cuts.length; c++) {
      out2 = out2.slice(0, cuts[c][0]) + out2.slice(cuts[c][1]);
      res.removed.push(cuts[c][2]);
    }
    res.text = out2;
    res.changed = !!res.removed.length;
  }
  /* 同一档位里同一种改动合并计数（两处都补 </content> 就写成一条 ×2），确认窗才看得清 */
  var merged = [], seen = {};
  for (i = 0; i < res.changes.length; i++) {
    var ch = res.changes[i], key = ch.kind + '|' + ch.tag + '|' + ch.from;
    if (seen[key] === undefined) { seen[key] = merged.length; merged.push({ kind: ch.kind, tag: ch.tag, label: ch.label, from: ch.from, n: 1 }); }
    else { merged[seen[key]].n++; }
  }
  res.changes = merged;
  return res;
}

/* 把 changes 说成人话（一行一条），面板的确认窗直接列出来。
   limit 是保险丝：真出现离谱的一堆改动时只列前几条，其余并成一句「还有 N 处」。 */
export function describeChanges(res, limit) {
  var max = limit || 8, out = [], i;
  if (!res || !res.changes || !res.changes.length) { return out; }
  for (i = 0; i < res.changes.length; i++) {
    var ch = res.changes[i];
    if (i >= max) { out.push('还有 ' + (res.changes.length - max) + ' 处'); break; }
    out.push({ kind: ch.kind, text: ch.from + (ch.n > 1 ? (' ×' + ch.n) : ''), label: ch.label });
  }
  return out;
}

/* 给面板用的一句话描述：把结果说成人话 */
export function describeFix(res) {
  if (!res || !res.changed) { return '没发现要处理的标签'; }
  var parts = [];
  if (res.references) { parts.push('保护 ' + res.references + ' 处思维链标签引用'); }
  if (res.recovered) { parts.push('恢复 ' + res.recovered + ' 处正文边界'); }
  if (res.closed.length) { parts.push('补全 ' + res.closed.length + ' 处（' + uniq(res.closed).join('、') + '）'); }
  if (res.removed.length) { parts.push('删掉 ' + res.removed.length + ' 处孤立标签（' + uniq(res.removed).join('、') + '）'); }
  if (res.strayLeft && res.strayLeft.length) { parts.push('另有 ' + res.strayLeft.length + ' 处孤立闭合标签没管（切到「删除」才清）'); }
  return parts.join('；');
}

function uniq(arr) {
  var seen = {}, out = [];
  for (var i = 0; i < arr.length; i++) { if (!seen[arr[i]]) { seen[arr[i]] = 1; out.push(arr[i]); } }
  return out;
}

/* 把登记表说成人话（`<content>（正文块）、…`）。
   ⚠️ **生产代码目前没有调用方**：面板上的说明是静态文案（ⓘ 里那段），确认窗报的是**实际改动**
   （`describeChanges`）而不是这张表（用户 2026-09-30 的第三条意见）。留着它是给单测比对标表用，
   以及将来要做「查看我管哪些标签」入口时可以直接捡。别因为它没被调用就当成死代码删掉。 */
export function tagListText(specs) {
  var list = specs || TAG_SPECS;
  return list.map(function (s) { return '<' + s.tag + '>（' + s.label + '）'; }).join('、');
}
