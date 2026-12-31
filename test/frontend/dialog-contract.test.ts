/** 对话框契约：所有弹窗共用带标题栏「关闭」按钮的 Dialog；默认点遮罩不关闭，只有纯预览类显式放开。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const ROOT = fileURLToPath(new URL('../../src/frontend/', import.meta.url));
const files: string[] = [];
(function walk(dir: string): void { for (const name of readdirSync(dir)) { const full = join(dir, name); if (statSync(full).isDirectory()) { walk(full); } else if (/\.(tsx|ts)$/.test(name)) { files.push(full); } } })(ROOT);
const rel = (f: string): string => relative(ROOT, f).replace(/\\/g, '/');
const shared = 'ds/components/composite.tsx';
const usages: string[] = [];
for (const f of files) {
  if (rel(f) === shared) { continue; }
  const src = readFileSync(f, 'utf8');
  assert.ok(!/@radix-ui\/react-dialog|\bRDialog\b/.test(src), rel(f) + '：不要绕过共用 Dialog 直接用 Radix 对话框');
  if (/<Dialog\b/.test(src)) { usages.push(f); }
}
const sharedSrc = readFileSync(join(ROOT, shared), 'utf8');
assert.match(sharedSrc, /dismissOnOutsideClick = false/, 'Dialog 默认不点遮罩关闭');
assert.match(sharedSrc, /<RDialog\.Close asChild>[\s\S]*?<IconButton label=\{closeLabel\}[\s\S]*?<IconClose \/>/, 'Dialog 标题栏始终渲染带无障碍名称的关闭按钮');
assert.match(sharedSrc, /onInteractOutside=\{\(event\) => \{ if \(!dismissOnOutsideClick\) \{ event\.preventDefault\(\); \} \}\}/, '默认拦截 Radix 的外部交互关闭');
assert.match(sharedSrc, /if \(dismissOnOutsideClick && onOpenChange\) \{ onOpenChange\(false\); \}/, '跨 document 的遮罩点击也遵守同一开关');

test('对话框：全部共用 Dialog，自带关闭按钮；点遮罩默认不关闭，只有纯预览类显式放开', () => {
  const total = usages.reduce((n, f) => n + (readFileSync(f, 'utf8').match(/<Dialog\b/g) || []).length, 0);
  assert.ok(usages.length >= 10 && total >= 20, '应能找到分布在面板与消息里的对话框用法（' + usages.length + ' 个文件、' + total + ' 处）');
  const optIns: string[] = [];
  for (const f of files) {
    if (rel(f) === shared) { continue; }
    const n = (readFileSync(f, 'utf8').match(/\bdismissOnOutsideClick\b/g) || []).length;
    if (n) { optIns.push(rel(f) + ':' + n); }
  }
  assert.deepEqual(optIns.sort(), ['message/msg-image.tsx:1', 'panels/character-art.tsx:1', 'panels/display-panel.tsx:1', 'panels/image-panel.tsx:1', 'panels/postproc-panel.tsx:1', 'panels/world-archive.tsx:1', 'panels/world-portrait.tsx:1'].sort(), '只有皮肤试看、图片预览、Prompt 预览 / 大图这些纯查看弹窗允许点遮罩关闭');
});
