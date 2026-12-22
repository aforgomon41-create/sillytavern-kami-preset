/** 转生皮肤的蜂窝底纹：瓦片里的六边形必须两列错开半格、边贴边密堆，不能排成有缝的方阵。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/skins-next/reborn/skin.css', import.meta.url), 'utf8');
const uriMatch = /--k-reborn-hex:\s*url\("([^"]+)"\)/.exec(css);
assert.ok(uriMatch, '转生皮肤应有 --k-reborn-hex 底纹变量');
const svg = decodeURIComponent(uriMatch[1]!.replace(/^data:image\/svg\+xml,/, ''));
const vb = /viewBox='([^']+)'/.exec(svg);
assert.ok(vb, '底纹 SVG 应有 viewBox');
const box = vb[1]!.trim().split(/\s+/);
const W = Number(box[2]), H = Number(box[3]);
const pathD = /<path[^>]*\bd='([^']+)'/.exec(svg);
assert.ok(pathD, '底纹 SVG 应有轮廓路径');

/** 路径里每条子路径是一个六边形；取顶点、中心和边长。 */
const hexes = pathD[1]!.split('Z').filter((s) => s.trim()).map((sub) => {
  const nums = (sub.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  assert.equal(nums.length, 12, '每个六边形子路径应有 6 个顶点');
  const pts = Array.from({ length: 6 }, (_, i) => ({ x: nums[i * 2]!, y: nums[i * 2 + 1]! }));
  const center = { x: pts.reduce((a, p) => a + p.x, 0) / 6, y: pts.reduce((a, p) => a + p.y, 0) / 6 };
  const sides = pts.map((p, i) => Math.hypot(pts[(i + 1) % 6]!.x - p.x, pts[(i + 1) % 6]!.y - p.y));
  return { pts, center, sides };
});
assert.ok(hexes.length >= 2, '瓦片里至少要能看出两列六边形');

const near = (a: number, b: number, eps = 0.01) => Math.abs(a - b) <= eps;
const side = hexes[0]!.sides[0]!;
for (const h of hexes) {
  for (const d of h.sides) { assert.ok(near(d, side, 0.02), '六边形应为正六边形：边长一致'); }
  const xs = h.pts.map((p) => p.x), ys = h.pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  assert.ok(near(x1 - x0, side * 2, 0.02), '平顶六边形的宽应为 2 倍边长');
  assert.ok(near(y1 - y0, side * Math.sqrt(3), 0.02), '平顶六边形的高应为 √3 倍边长');
  assert.equal(h.pts.filter((p) => near(p.y, y0)).length, 2, '顶部应是一条平边');
  assert.equal(h.pts.filter((p) => near(p.y, y1)).length, 2, '底部应是一条平边');
  assert.equal(h.pts.filter((p) => near(p.x, x0)).length, 1, '左侧应是尖角');
  assert.equal(h.pts.filter((p) => near(p.x, x1)).length, 1, '右侧应是尖角');
}

/* 瓦片宽 = 3 倍边长、高 = √3 倍边长；一个瓦片里两个中心 —— 正好是蜂窝的周期单元。 */
assert.ok(near(W, side * 3, 0.02), '瓦片宽应为 3 倍边长');
assert.ok(near(H, side * Math.sqrt(3), 0.02), '瓦片高应为 √3 倍边长');
const mod = (v: number, m: number) => ((v % m) + m) % m;
/* 路径坐标保留三位小数，模到瓦片边界时可能差 0.0002；靠近边界的都归到 0，避免把同一中心算成两个。 */
const norm = (v: number, m: number) => { const x = mod(v, m); return x < 0.02 || m - x < 0.02 ? 0 : x; };
const key = (x: number, y: number) => norm(x, W).toFixed(3) + ',' + norm(y, H).toFixed(3);
const base = new Map<string, { x: number; y: number }>();
for (const h of hexes) { base.set(key(h.center.x, h.center.y), { x: norm(h.center.x, W), y: norm(h.center.y, H) }); }
assert.equal(base.size, 2, '一个瓦片里应正好有两个六边形中心（两列）');

/* 把瓦片向四周铺开：密堆时每个六边形正中心都应有 6 个等距邻居，距离 = √3 × 边长（六边形的高）。 */
const lattice: Array<{ x: number; y: number }> = [];
for (let i = -2; i <= 2; i++) { for (let j = -2; j <= 2; j++) { for (const c of base.values()) { lattice.push({ x: c.x + i * W, y: c.y + j * H }); } } }
const spacing = side * Math.sqrt(3);
for (const c of base.values()) {
  const ds = lattice.map((p) => Math.hypot(p.x - c.x, p.y - c.y)).filter((d) => d > 0.01).sort((a, b) => a - b);
  assert.equal(ds.filter((d) => near(d, spacing, 0.03)).length, 6, '每个六边形应有 6 个距离为高的最近邻（三向各两个）');
  assert.ok(ds[5]! < spacing + 0.03 && ds[6]! > spacing * 1.5, '最近邻只能有这 6 个，不能有更近或错位的邻居');
}
/* 六边形面积之和 = 瓦片面积（没有缝）。 */
const cellArea = (3 * Math.sqrt(3) / 2) * side * side;
assert.ok(near(W * H, cellArea * 2, 1), '瓦片面积应正好等于两个正六边形面积（密堆无缝）');

/* 面板与消息前端两处都引用同一个变量，并且铺贴尺寸与 viewBox 一致。 */
const tiles = [...css.matchAll(/var\(--k-reborn-hex\)\s+0\s+0\s*\/\s*([\d.]+)px\s+([\d.]+)px\s+repeat/g)].map((m) => [Number(m[1]), Number(m[2])] as [number, number]);
assert.equal(tiles.length, 4, '面板和消息前端的 -webkit-mask / mask 都应使用 --k-reborn-hex 平铺');
assert.equal(new Set(tiles.map((t) => t.join('x'))).size, 1, '所有使用处的平铺尺寸应一致');
for (const [tw, th] of tiles) { assert.ok(near(tw, W, 0.01) && near(th, H, 0.01), 'CSS 铺贴尺寸应与 SVG viewBox 一致，否则六边形会被拉伸'); }

test('转生皮肤的蜂窝底纹：正六边形两列错位、三向各六个等距邻、瓦片无缝', () => {
  assert.ok(near(side, 20.785, 0.01));
});
