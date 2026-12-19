/* 脚本按钮条单排自适应纯逻辑（构建期内联进 10-脚本按钮.js，可离线单测）。
 * 目标：在任何屏幕宽度与酒馆 --fontScale 字号比例下，尽可能保持 5+ 枚脚本按钮共处一排。
 * 策略：三级渐进——① 自然宽松放得下则保留原字号与间距；② 略超则先压紧间距与内边距，保住原字号；
 *      ③ 仍超则按剩余宽度线性缩小字号（下限 minFs，默认 9px）。
 */

function clampNum(v, lo, hi, fallback) {
  var n = Number(v);
  if (!isFinite(n)) { return fallback; }
  if (n < lo) { return lo; }
  if (n > hi) { return hi; }
  return n;
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function floor1(v) {
  return Math.floor(v * 10) / 10;
}

function floorHalf(v) {
  return Math.floor(v * 2) / 2;
}

function rowOverhead(count, labelCount, borderSum, gap, padX, labelPad, slack) {
  var gaps = count > 1 ? (count - 1) * gap : 0;
  return borderSum + count * padX * 2 + labelCount * labelPad * 2 + gaps + slack;
}

export function computeHubRowFit(opts) {
  var o = opts || {};
  var count = Math.max(0, Math.floor(Number(o.count) || 0));
  var baseFs = clampNum(o.baseFs, 9, 36, 14);
  var gapMax = clampNum(o.gapMax, 0, 24, 5);
  var gapMin = clampNum(o.gapMin, 0, gapMax, 2);
  var padXMax = clampNum(o.padXMax, 0, 24, 5);
  var padXMin = clampNum(o.padXMin, 0, padXMax, 2);
  var labelPadMax = clampNum(o.labelPadMax, 0, 12, 2);
  var labelPadMin = clampNum(o.labelPadMin, 0, labelPadMax, 0);
  var minFs = clampNum(o.minFs, 6, baseFs, 9);
  var slack = clampNum(o.slack, 0, 24, 2);
  var labelCount = Math.max(0, Math.min(count, Math.floor(Number(o.labelCount) || 0)));
  var borderSum = Math.max(0, Number(o.borderSum) || 0);
  var textSum = Math.max(0, Number(o.textSum) || 0);
  var availW = Number(o.availW) || 0;

  if (!count || availW <= 0) {
    return { fs: round1(baseFs), gap: gapMax, padX: padXMax, labelPad: labelPadMax, scaled: false, tight: false };
  }

  /* 第 1 档：自然宽松放得下，完全保留酒馆字号与标准间距 */
  var maxNeed = textSum + rowOverhead(count, labelCount, borderSum, gapMax, padXMax, labelPadMax, slack);
  if (maxNeed <= availW) {
    return { fs: round1(baseFs), gap: gapMax, padX: padXMax, labelPad: labelPadMax, scaled: false, tight: false };
  }

  /* 第 2 档：先压紧 labelPad / gap / padX，尽可能保住原字号 */
  var sLabel = labelCount * (labelPadMax - labelPadMin) * 2;
  var sGap = (count > 1 ? count - 1 : 0) * (gapMax - gapMin);
  var sPad = count * (padXMax - padXMin) * 2;
  var maxSave = sLabel + sGap + sPad;
  var overflow = maxNeed - availW;

  if (overflow <= maxSave) {
    var t = maxSave > 0 ? Math.min(1, overflow / maxSave) : 1;
    var labelPad = Math.max(labelPadMin, floorHalf(labelPadMax - (labelPadMax - labelPadMin) * t));
    var gap = Math.max(gapMin, floorHalf(gapMax - (gapMax - gapMin) * t));
    var padX = Math.max(padXMin, floorHalf(padXMax - (padXMax - padXMin) * t));
    if (textSum + rowOverhead(count, labelCount, borderSum, gap, padX, labelPad, slack) > availW) {
      labelPad = labelPadMin;
      gap = gapMin;
      padX = padXMin;
    }
    return { fs: round1(baseFs), gap: gap, padX: padX, labelPad: labelPad, scaled: false, tight: true };
  }

  /* 第 3 档：间距压到紧凑档仍不够，按可用文字预算线性缩小字号 */
  var budget = availW - rowOverhead(count, labelCount, borderSum, gapMin, padXMin, labelPadMin, slack);
  if (textSum <= 0 || budget <= 0) {
    return { fs: round1(minFs), gap: gapMin, padX: padXMin, labelPad: labelPadMin, scaled: minFs < baseFs - 0.05, tight: true };
  }
  var rawFs = baseFs * (budget / textSum);
  var fs = Math.max(minFs, Math.min(baseFs, floor1(rawFs)));
  return { fs: round1(fs), gap: gapMin, padX: padXMin, labelPad: labelPadMin, scaled: fs < baseFs - 0.05, tight: true };
}

export function correctHubFontSize(opts) {
  var o = opts || {};
  var count = Math.max(0, Math.floor(Number(o.count) || 0));
  var curFs = clampNum(o.curFs, 6, 36, 14);
  var minFs = clampNum(o.minFs, 6, curFs, 9);
  var availW = Number(o.availW) || 0;
  var actualSum = Math.max(0, Number(o.actualSum) || 0);
  var gap = Math.max(0, Number(o.gap) || 0);
  var borderSum = Math.max(0, Number(o.borderSum) || 0);
  var padX = Math.max(0, Number(o.padX) || 0);
  var labelPad = Math.max(0, Number(o.labelPad) || 0);
  var labelCount = Math.max(0, Math.min(count, Math.floor(Number(o.labelCount) || 0)));
  var slack = clampNum(o.slack, 0, 24, 2);

  if (!count || availW <= 0) { return round1(curFs); }
  var gaps = count > 1 ? (count - 1) * gap : 0;
  if (actualSum + gaps + slack <= availW + 0.5) { return round1(curFs); }

  var fixedBox = borderSum + count * padX * 2 + labelCount * labelPad * 2;
  var fixedOverhead = fixedBox + gaps + slack;
  var actualText = Math.max(1, actualSum - fixedBox);
  var budget = Math.max(1, availW - fixedOverhead);
  var nextFs = floor1(curFs * (budget / actualText));
  if (nextFs > curFs) { nextFs = curFs; }
  if (nextFs < minFs) { nextFs = minFs; }
  return round1(nextFs);
}
