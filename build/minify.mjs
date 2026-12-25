/**
 * 构建期体积优化工具（不改变功能）：
 *  - minifyScript：完整压缩（改局部变量名、去注释/空白、语法压缩）—— 用于手写业务脚本；
 *  - minifyCssWhitespace：只去注释 / 空白 / 末尾分号，不改选择器、属性名与自定义属性值 —— 用于皮肤 CSS；
 *  - minifyHtmlPayload：三份 iframe 正则前端 HTML 的 CSS / JS 只做去注释空白；跳过 text/plain 的原文载荷脚本。
 * 用仓库已装的 esbuild（与运行库同一版本），不新增依赖。
 */
import * as esbuild from 'esbuild';
import ts from 'typescript';

const COMMON = { charset: 'utf8', legalComments: 'none' };

export function minifyScript(code) {
  /* 不改标识符名：守卫 / 调试按变量名（如 SELF_NAME）做接线检查，保留名字更稳；仍去注释、空白并做语法压缩 */
  return esbuild.transformSync(code, { ...COMMON, loader: 'js', minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, target: 'es2020' }).code;
}

export function minifyCssWhitespace(css) {
  if (!css || !css.trim()) { return css; }
  return esbuild.transformSync(css, { ...COMMON, loader: 'css', minifyWhitespace: true, minifySyntax: false, minifyIdentifiers: false }).code;
}

function minifyJsWhitespace(code) {
  if (!code || !code.trim()) { return code; }
  return esbuild.transformSync(code, { ...COMMON, loader: 'js', minifyWhitespace: true, minifySyntax: false, minifyIdentifiers: false, target: 'es2020' }).code;
}

/** 判断 <script ...> 是否是可执行脚本（text/plain 等数据块保持原样，里面的 $1 捕获引用不能动） */
function isExecutableScript(attrs) {
  const m = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs);
  if (!m) { return true; }
  return /^(?:text\/javascript|application\/javascript|module)$/i.test(m[1]);
}

export function minifyHtmlPayload(doc) {
  const out = [];
  const re = /<(style|script)([^>]*)>([\s\S]*?)<\/\1>/gi;
  let last = 0, m;
  const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
  while ((m = re.exec(doc))) {
    out.push(stripComments(doc.slice(last, m.index)));
    const tag = m[1].toLowerCase();
    const attrs = m[2] || '';
    const body = m[3];
    const openEnd = m[0].indexOf('>') + 1;
    const open = m[0].slice(0, openEnd);
    const close = '</' + m[1] + '>';
    let code = body;
    try {
      if (tag === 'style') { code = minifyCssWhitespace(body); }
      else if (isExecutableScript(attrs)) { code = minifyJsWhitespace(body); code = code.replace(/<\/script/gi, '<\\/script'); }
    } catch (e) {
      /* 任何一块解析失败都宁可保留原样，不让体积优化影响功能 */
      code = body;
    }
    out.push(open + code + close);
    last = re.lastIndex;
  }
  out.push(stripComments(doc.slice(last)));
  return out.join('');
}

/**
 * 只移除 JS 注释，保留其余源码逐字不变（缩进、引号、局部变量名都不动）。
 * 用 TypeScript 语法树取注释范围，字符串 / 模板 / 正则里的 // 与 /* 不会被误删。
 * 安全闸：去注释前后各用 esbuild 全量压缩一次，两边输出必须逐字相同；不同就回退原文（不冒险）。
 */
export function stripJsComments(code) {
  let stripped;
  try {
    const sf = ts.createSourceFile('kami.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const map = new Map();
    const add = (res) => { if (res) { for (const r of res) { map.set(r.pos, r); } } };
    const walk = (node) => {
      add(ts.getLeadingCommentRanges(code, node.pos));
      add(ts.getTrailingCommentRanges(code, node.end));
      const kids = node.getChildren(sf);
      for (const k of kids) { walk(k); }
    };
    walk(sf);
    add(ts.getLeadingCommentRanges(code, sf.endOfFileToken.pos));
    const ranges = [...map.values()]
      .filter((r) => r.kind === ts.SyntaxKind.SingleLineCommentTrivia || r.kind === ts.SyntaxKind.MultiLineCommentTrivia)
      .sort((a, b) => a.pos - b.pos);
    let out = '', last = 0;
    for (const r of ranges) {
      if (r.pos < last) { continue; }
      out += code.slice(last, r.pos);
      const txt = code.slice(r.pos, r.end);
      if (r.kind === ts.SyntaxKind.MultiLineCommentTrivia) { out += (txt.includes('\n') || txt.includes('\r')) ? '\n' : ' '; }
      last = r.end;
    }
    out += code.slice(last);
    if (out === code) { return code; }
    const check = (src) => esbuild.transformSync(src, { charset: 'utf8', legalComments: 'none', loader: 'js', minify: true, target: 'es2020' }).code;
    if (check(code) === check(out)) { stripped = out; }
  } catch (e) { /* 回退 */ }
  return stripped === undefined ? code : stripped;
}

/**
 * 去掉字符串 / 模板 / 正则之外的「行首缩进、行尾空白、多余空行」，其余代码逐字不变。
 * 同样用 esbuild 压缩前后等价来兜底：任何一处等价校验不通过就回退原文。
 */
export function trimScriptIndent(code) {
  try {
    const sf = ts.createSourceFile('kami.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const prot = [];
    const walk = (n) => {
      const k = n.kind;
      if (k === ts.SyntaxKind.StringLiteral || k === ts.SyntaxKind.NoSubstitutionTemplateLiteral || k === ts.SyntaxKind.TemplateHead || k === ts.SyntaxKind.TemplateMiddle || k === ts.SyntaxKind.TemplateTail || k === ts.SyntaxKind.RegularExpressionLiteral) {
        prot.push([n.getStart(sf), n.end]);
      }
      ts.forEachChild(n, walk);
    };
    walk(sf);
    prot.sort((a, b) => a[0] - b[0]);
    let pi = 0;
    const inside = (pos) => {
      while (pi < prot.length && prot[pi][1] <= pos) { pi++; }
      return pi < prot.length && prot[pi][0] <= pos && pos < prot[pi][1];
    };
    const lines = code.split('\n');
    let off = 0;
    const out = [];
    for (const line of lines) {
      const startIn = inside(off);
      const endIn = line.length > 0 ? inside(off + line.length - 1) : startIn;
      let nl = line;
      if (!startIn && !endIn) {
        const t = line.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
        nl = t;
      } else if (!startIn) {
        nl = line.replace(/[ \t]+$/, '');
      }
      out.push(nl);
      off += line.length + 1;
    }
    const trimmed = out.join('\n').replace(/\n{3,}/g, '\n\n');
    if (trimmed === code) { return code; }
    const check = (src) => esbuild.transformSync(src, { charset: 'utf8', legalComments: 'none', loader: 'js', minify: true, target: 'es2020' }).code;
    if (check(code) === check(trimmed)) { return trimmed; }
  } catch (e) { /* 回退 */ }
  return code;
}
