import assert from 'node:assert/strict';
import { computeHubRowFit, correctHubFontSize } from '../../src/scripts/_hub-fit.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
}

function predWidth(fit, count, labelCount, borderSum, baseFs, textSum, slack = 2) {
  const scaledText = textSum * (fit.fs / baseFs);
  const gaps = count > 1 ? (count - 1) * fit.gap : 0;
  return scaledText + borderSum + count * fit.padX * 2 + labelCount * fit.labelPad * 2 + gaps + slack;
}

check('desktop wide keeps full font size and default spacing', () => {
  for (const baseFs of [12.75, 15, 19.5]) {
    const textSum = baseFs * 20;
    const fit = computeHubRowFit({ availW: 800, baseFs, count: 5, textSum, borderSum: 10, labelCount: 0 });
    assert.equal(fit.fs, Math.round(baseFs * 10) / 10);
    assert.equal(fit.gap, 5);
    assert.equal(fit.padX, 5);
    assert.equal(fit.scaled, false);
    assert.equal(fit.tight, false);
  }
});

check('mobile 390px across fontScale 0.85..2.0 always fits in single row', () => {
  const scales = [0.85, 1.0, 1.25, 1.5, 2.0];
  for (const scale of scales) {
    const baseFs = scale * 15;
    const textSum = 22.5 * baseFs; // ~5 Chinese buttons + emoji
    const fit = computeHubRowFit({ availW: 366, baseFs, count: 5, textSum, borderSum: 10, labelCount: 0 });
    const w = predWidth(fit, 5, 0, 10, baseFs, textSum);
    assert.ok(w <= 366.5, `scale=${scale} predicted width ${w} > 366`);
    assert.ok(fit.fs >= 9 && fit.fs <= baseFs + 0.05);
  }
});

check('stage 2 tightens spacing before shrinking font size', () => {
  // baseFs=14, count=5, labelCount=5, borderSum=10, textSum=270
  // max overhead = 10 + 5*10 + 5*4 + 4*5 + 2 = 102 -> maxNeed = 372
  // min overhead = 10 + 5*4 + 0 + 4*2 + 2 = 40 -> minNeed = 310
  // availW = 340 fits strictly inside stage 2
  const fit = computeHubRowFit({ availW: 340, baseFs: 14, count: 5, textSum: 270, borderSum: 10, labelCount: 5 });
  assert.equal(fit.scaled, false);
  assert.equal(fit.tight, true);
  assert.equal(fit.fs, 14);
  assert.ok(fit.gap < 5 || fit.padX < 5 || fit.labelPad < 2);
  assert.ok(predWidth(fit, 5, 5, 10, 14, 270) <= 340);
});

check('stage 2 handles edge rounding cleanly to stay within availW', () => {
  // availW just at minNeed boundary
  const fit = computeHubRowFit({ availW: 310, baseFs: 14, count: 5, textSum: 270, borderSum: 10, labelCount: 5 });
  assert.equal(fit.scaled, false);
  assert.equal(fit.tight, true);
  assert.equal(fit.gap, 2);
  assert.equal(fit.padX, 2);
  assert.equal(fit.labelPad, 0);
});

check('narrow phone 360px and 320px with 5/6 buttons and long status label', () => {
  const cases = [
    { availW: 336, count: 5, baseFs: 15, textSum: 340 },
    { availW: 296, count: 5, baseFs: 18.75, textSum: 420 },
    { availW: 336, count: 6, baseFs: 15, textSum: 400 },
    { availW: 296, count: 6, baseFs: 15, textSum: 480 }, // e.g. long status text
  ];
  for (const c of cases) {
    const fit = computeHubRowFit({ availW: c.availW, baseFs: c.baseFs, count: c.count, textSum: c.textSum, borderSum: c.count * 2, labelCount: 0 });
    assert.ok(fit.scaled, `expected scaled for ${JSON.stringify(c)}`);
    assert.ok(fit.fs >= 9, `fs dropped below 9: ${fit.fs}`);
    if (fit.fs > 9) {
      assert.ok(predWidth(fit, c.count, 0, c.count * 2, c.baseFs, c.textSum) <= c.availW + 0.5);
    }
  }
});

check('correctHubFontSize is a no-op when actual DOM width already fits', () => {
  const next = correctHubFontSize({ availW: 366, curFs: 12.5, actualSum: 350, count: 5, gap: 2, borderSum: 10, padX: 2, labelPad: 0, labelCount: 0 });
  assert.equal(next, 12.5);
});

check('correctHubFontSize reduces font size when emoji/hinting overflows', () => {
  const next = correctHubFontSize({ availW: 366, curFs: 12.5, actualSum: 370, count: 5, gap: 2, borderSum: 10, padX: 2, labelPad: 0, labelCount: 0 });
  assert.ok(next < 12.5 && next >= 9, `expected reduced fs, got ${next}`);
  // Check projected corrected width fits
  const fixedBox = 10 + 5 * 4;
  const actualText = 370 - fixedBox;
  const est = fixedBox + actualText * (next / 12.5) + 4 * 2 + 2;
  assert.ok(est <= 366.5, `corrected width ${est} > 366`);
});

check('correctHubFontSize respects minFs floor', () => {
  const next = correctHubFontSize({ availW: 120, curFs: 10, actualSum: 360, count: 5, gap: 2, borderSum: 10, padX: 2, labelPad: 0, labelCount: 0, minFs: 9 });
  assert.equal(next, 9);
});

check('handles zero count, zero width, and labelCount variants', () => {
  const z1 = computeHubRowFit({ availW: 366, baseFs: 15, count: 0, textSum: 0, borderSum: 0, labelCount: 0 });
  assert.equal(z1.fs, 15);
  assert.equal(z1.scaled, false);

  const z2 = computeHubRowFit({ availW: 0, baseFs: 15, count: 5, textSum: 300, borderSum: 10, labelCount: 0 });
  assert.equal(z2.fs, 15);
  assert.equal(z2.tight, false);

  const noLabel = computeHubRowFit({ availW: 340, baseFs: 15, count: 5, textSum: 300, borderSum: 10, labelCount: 0 });
  const withLabel = computeHubRowFit({ availW: 340, baseFs: 15, count: 5, textSum: 300, borderSum: 10, labelCount: 5 });
  assert.ok(withLabel.fs <= noLabel.fs, 'buttons with extra label padding should fit at <= fs');
});

console.log(`✓ 脚本按钮条单排自适应纯逻辑：${passed} 项，0 项失败`);
