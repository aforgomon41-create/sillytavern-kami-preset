// 真机验证「🎛 脚本按钮」单排自适应（不同视口 × 不同 --fontScale × Combined 合并模式）：
//   node test/st/hub-row-fit.mjs
// 前提：测试酒馆在跑，且已通过 install-preset.mjs 导入最新测试包。
import { createRequire } from 'node:module';
const require = createRequire(process.env.KAMI_TOOLS || '/workspace/tools/package.json');
const { chromium } = require('playwright');
const ST = process.env.ST_URL || 'http://127.0.0.1:8000/';

let pass = 0, fail = 0;
const ok = (c, l, x) => {
  c ? pass++ : fail++;
  console.log((c ? 'PASS  ' : 'FAIL  ') + l + (!c && x !== undefined ? '  ← ' + (typeof x === 'string' ? x : JSON.stringify(x)) : ''));
};

const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error' && /kami|脚本按钮|hub/i.test(t)) { errors.push('console: ' + t.slice(0, 200)); }
});

await page.goto(ST);
await page.waitForFunction(() => window.SillyTavern?.getContext && window.TavernHelper && window.__hub, null, { timeout: 60000 });
await page.waitForFunction(() => document.querySelectorAll('[data-hub-btn]').length >= 5, null, { timeout: 30000 });
await page.waitForTimeout(1000);

const WANT_PREFIXES = ['🧭', '🎨', '🌟', '🛡', '🧰'];
const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 780 },
  { name: 'mini-320', width: 320, height: 660 },
];
const SCALES = [0.85, 1.0, 1.25, 1.5, 1.8];

async function measure(scale) {
  await page.evaluate((s) => {
    document.documentElement.style.setProperty('--fontScale', String(s));
    if (window.__hub && typeof window.__hub.paint === 'function') { window.__hub.paint(); }
  }, scale);
  await page.waitForTimeout(180);
  return page.evaluate((prefixes) => {
    const btns = [...document.querySelectorAll('[data-hub-btn]')].filter((el) => el.getClientRects().length);
    const bar = document.getElementById('qr--bar');
    const row = document.querySelector('[data-kami-hub-row]') || (btns[0] && btns[0].parentElement);
    const barRect = bar ? bar.getBoundingClientRect() : null;
    const rowRect = row ? row.getBoundingClientRect() : null;
    const items = btns.map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        text: (el.textContent || '').trim(),
        top: r.top,
        bottom: r.bottom,
        left: r.left,
        right: r.right,
        width: r.width,
        height: r.height,
        fs: parseFloat(cs.fontSize) || 0,
      };
    });
    const tops = items.map((x) => x.top);
    const maxTopDiff = tops.length ? Math.max(...tops) - Math.min(...tops) : 999;
    const minHeight = items.length ? Math.min(...items.map((x) => x.height)) : 0;
    const avgFs = items.length ? items.reduce((a, x) => a + x.fs, 0) / items.length : 0;
    const boundsRef = barRect || rowRect;
    const overflowItems = boundsRef ? items.filter((x) => x.left < boundsRef.left - 1 || x.right > boundsRef.right + 1) : [];
    const missing = prefixes.filter((p) => !items.some((x) => x.text.startsWith(p)));
    return {
      count: items.length,
      missing,
      maxTopDiff: Math.round(maxTopDiff * 10) / 10,
      minHeight: Math.round(minHeight * 10) / 10,
      avgFs: Math.round(avgFs * 10) / 10,
      rowScrollW: row ? row.scrollWidth : 0,
      rowClientW: row ? row.clientWidth : 0,
      barW: barRect ? Math.round(barRect.width) : 0,
      rowHasAttr: !!(row && row.hasAttribute('data-kami-hub-row')),
      overflowCount: overflowItems.length,
      overflowItems,
      items: items.map((x) => ({ t: x.text, w: Math.round(x.width), fs: Math.round(x.fs * 10) / 10 })),
      lastFit: window.__hub && window.__hub._lastFit,
    };
  }, WANT_PREFIXES);
}

async function setCombinedMode(on) {
  await page.evaluate((enable) => {
    const bar = document.getElementById('qr--bar');
    const row = document.querySelector('[data-kami-hub-row]');
    if (!bar || !row) { return; }
    const existingWrap = document.getElementById('kami-test-combined-wrap');
    if (enable && !existingWrap) {
      const wrap = document.createElement('div');
      wrap.id = 'kami-test-combined-wrap';
      wrap.className = 'qr--buttons';
      row.parentElement.insertBefore(wrap, row);
      wrap.appendChild(row);
    } else if (!enable && existingWrap) {
      existingWrap.parentElement.insertBefore(row, existingWrap);
      existingWrap.remove();
    }
    if (window.__hub && typeof window.__hub.paint === 'function') { window.__hub.paint(); }
  }, on);
  await page.waitForTimeout(200);
}

const matrix = [];
for (const combined of [false, true]) {
  await setCombinedMode(combined);
  const tag = combined ? 'combined' : 'normal';
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(160);
    for (const sc of SCALES) {
      const r = await measure(sc);
      matrix.push({ tag, vp: vp.name, sc, fs: r.avgFs, diff: r.maxTopDiff, h: r.minHeight, barW: r.barW, ov: r.overflowCount });
      const label = `[${tag}] ${vp.name} fontScale=${sc}`;
      ok(r.missing.length === 0, `${label} 五枚按钮齐全`, r.missing);
      ok(r.rowHasAttr && r.maxTopDiff <= 2, `${label} 严格单排 (topDiff=${r.maxTopDiff}px, fs=${r.avgFs}px)`, r);
      ok(r.overflowCount === 0 && r.rowScrollW <= r.rowClientW + 1, `${label} 无横向溢出 (${r.rowScrollW}/${r.rowClientW})`, r);
      ok(r.minHeight >= 26, `${label} 触控高度≥26px (${r.minHeight}px)`, r);
      if (vp.name === 'desktop-1440' && sc === 1.25) {
        ok(r.avgFs >= 17.5, `${label} 宽屏保留大字号未误缩 (${r.avgFs}px)`, r);
      }
      if (vp.name === 'mobile-390' && sc === 1.5) {
        ok(r.avgFs < 18, `${label} 窄屏大字号自动缩小以保持单排 (${r.avgFs}px)`, r);
      }
    }
  }
}
await setCombinedMode(false);
await page.setViewportSize({ width: 1440, height: 900 });
await page.evaluate(() => document.documentElement.style.removeProperty('--fontScale'));

console.log('\n--- 自适应矩阵摘要（字号 / 行差 / 高度）---');
for (const row of matrix.filter((m) => m.tag === 'normal')) {
  console.log(`${row.vp.padEnd(13)} scale=${String(row.sc).padEnd(4)} fs=${String(row.fs).padEnd(4)}px topDiff=${row.diff}px minH=${row.h}px barW=${row.barW}px ov=${row.ov}`);
}

/* teardown 清理校验 */
await page.evaluate(() => { window.__hub && window.__hub.teardown && window.__hub.teardown('hub-row-fit-test'); });
await page.waitForTimeout(300);
const afterTeardown = await page.evaluate(() => ({
  css: !!document.getElementById('kami-hub-css'),
  rowAttrs: document.querySelectorAll('[data-kami-hub-row]').length,
  btnAttrs: document.querySelectorAll('[data-hub-btn]').length,
  varsLeft: [...document.querySelectorAll('[style*="--kami-hub-"]')].length,
  hubGlobal: !!window.__hub,
}));
ok(
  !afterTeardown.css && afterTeardown.rowAttrs === 0 && afterTeardown.btnAttrs === 0 && afterTeardown.varsLeft === 0 && !afterTeardown.hubGlobal,
  'teardown 彻底清理样式表、行标记、按钮标记、CSS 变量与全局对象',
  afterTeardown,
);
ok(errors.length === 0, '没有页面错误', errors.slice(0, 3));

await b.close();
console.log(`\n结果：${pass} / ${pass + fail}`);
process.exit(fail ? 1 : 0);
