/* NovelAI 纯引擎：模型代际识别、尺寸吸附与 1MP 护栏、全局+画师串采样参数合并、
 * RBQ/TSP 互通画师串预设导入导出、.naiv4vibe 氛围转移解析/导出、
 * image###...### 包裹符号与 TSP 多角色语法解析、全代际 V3/V4/V4.5/V5 请求体构造、
 * 零依赖 ZIP/PNG/WebP/JPEG/JSON 响应解包。
 * 本模块零外部依赖，行首 export，供构建期内联与 Node 离线单测共用。 */

export var NAI_OFFICIAL_BASE = 'https://image.novelai.net';

export var NAI_MODELS = [
  { id: 'nai-diffusion-5-full', label: 'NAI V5 Full（最新旗舰）', family: 'v5' },
  { id: 'nai-diffusion-5-full-medium', label: 'NAI V5 Medium（消耗减半）', family: 'v5', medium: true },
  { id: 'nai-diffusion-5-curated', label: 'NAI V5 Curated（纯净）', family: 'v5' },
  { id: 'nai-diffusion-4-5-full', label: 'NAI V4.5 Full', family: 'v4.5' },
  { id: 'nai-diffusion-4-5-curated', label: 'NAI V4.5 Curated', family: 'v4.5' },
  { id: 'nai-diffusion-4-full', label: 'NAI V4 Full', family: 'v4' },
  { id: 'nai-diffusion-4-curated-preview', label: 'NAI V4 Curated', family: 'v4' },
  { id: 'nai-diffusion-3', label: 'NAI V3 Anime', family: 'v3' },
  { id: 'nai-diffusion-furry-3', label: 'NAI V3 Furry', family: 'v3' }
];

export var NAI_SAMPLERS = [
  { value: 'k_euler_ancestral', label: 'Euler Ancestral' },
  { value: 'k_euler', label: 'Euler' },
  { value: 'k_dpmpp_2s_ancestral', label: 'DPM++ 2S Ancestral' },
  { value: 'k_dpmpp_2m', label: 'DPM++ 2M' },
  { value: 'k_dpmpp_2m_sde', label: 'DPM++ 2M SDE' },
  { value: 'k_dpmpp_sde', label: 'DPM++ SDE' },
  { value: 'ddim_v3', label: 'DDIM v3' }
];

export var NAI_NOISE_SCHEDULES = [
  { value: 'karras', label: 'Karras' },
  { value: 'native', label: 'Native' },
  { value: 'exponential', label: 'Exponential' },
  { value: 'polyexponential', label: 'Polyexponential' }
];

export var NAI_SIZE_PRESETS = [
  { id: 'portrait', label: '竖图 832×1216', width: 832, height: 1216 },
  { id: 'landscape', label: '横图 1216×832', width: 1216, height: 832 },
  { id: 'square', label: '方图 1024×1024', width: 1024, height: 1024 },
  { id: 'tall', label: '长竖 768×1344', width: 768, height: 1344 },
  { id: 'wide', label: '宽屏 1344×768', width: 1344, height: 768 }
];

export var DEFAULT_GLOBAL_SAMPLING = {
  steps: 28,
  scale: 5.5,
  cfgRescale: 0,
  sampler: 'k_euler_ancestral',
  noiseSchedule: 'karras',
  varietyBoost: false,
  decrisper: false,
  smea: false,
  smeaDyn: false,
  ucPreset: 0,
  qualityToggle: false,
  transparent: false,
  seed: -1
};

export var BUILTIN_ARTIST_PRESETS = [
  {
    id: 'builtin-artist-default',
    name: '默认画师串',
    builtin: true,
    positive: '1.15::artist:shion (mirudakemann)::, 1.15::artist:rella::, 1.05::artist:ask (askzy)::, 1.05::artist:yoneyama mai::, 0.8::artist:mignon::, 0.8::artist:konya karasue::, 0.75::artist:sincos::, 0.75::artist:arisu syndrome::, 0.7::artist:atdan::, 0.7::artist:dino (dinoartforame)::, 0.7::artist:kushima yu::, 0.6::artist:loundraw::, 0.5::artist:piromizu::, 0.4::artist:ciloranko::, 0.35::artist:huang gua::, 0.35::artist:matsuura kento::, year 2026, masterpiece, very aesthetic, cinematic composition, rich chiaroscuro lighting, delicate painterly textures, rich material textures, transparent layered shadows, finely detailed eyes, atmospheric perspective, coherent color harmony, subtle fabric texture, well-defined hands, -2::artist collaboration::',
    positiveSuffix: 'natural light and shadow across face and skin, clean soft porcelain anime skin, delicate rosy skin undertones, idealized anime proportions, -1.25::oily skin, glossy skin, greasy highlights, plastic skin, visible ribs, bony, gaunt, skeletal, bony knees, protruding bones, fleshy folds, skin pores, realistic skin texture, dull brownish skin, flat face lighting::',
    negative: 'very displeasing, displeasing, artistic error, anatomical nonsense, bad feet, fused fingers, extra limbs, missing limb, long neck, mismatched pupils, unfinished, scan artifacts, film grain, chromatic aberration, dithering, halftone, screentone, multiple views, comic, flat color, simple illustration, white haze, waxy skin, oily skin, glossy skin, greasy skin, plastic skin, overexposed highlights, crushed blacks, muddy shadows, visible ribs, bony, gaunt, skeletal, skin folds, skin pores, realistic skin texture, flat face lighting, logo, username, censored, bar censor, mosaic censoring, artist:dairi, artist:kanon (kurogane knights), artist:kou hiyoyo, artist:tsuda nanafushi, artist:tukiwani, artist:mizuki hitoshi',
    vibes: [],
    params: {}
  },
  {
    id: 'builtin-artist-galgame',
    name: '星彩华美（八月社风格 / Galgame CG）',
    builtin: true,
    positive: 'masterpiece, year 2025, highres, 1.2::delicate thin colored lines, smooth digital coloring, polished visual novel event cg::, 1.16::artist:bekkankou::, 0.9::artist:natsuno io::, 0.75::artist:misaki kurehito::, 0.7::artist:izumi tsubasu::, 0.7::artist:hiten (hitenkei)::, 0.55::artist:kantoku::, 0.5::artist:anmi::, 0.5::artist:muririn::, 0.45::artist:kobuichi::, 0.4::artist:hashimoto takashi::, 0.4::artist:tatekawa mako::, 0.35::artist:suzuhira hiro::, 0.71::daitoshokan no hitsujikai::, 0.49::aiyoku no eustia::, 1.15::game cg::, softly curved facial contours, layered iris gradients, delicate upper lashes, clear catchlights, individual hair strands, naturally articulated fingers, precise fabric folds, smooth shadows, finely shaded skin, -1.7::old scan, coarse texture, heavy outlines, messy brush strokes::, -2::artist collaboration::',
    positiveSuffix: '',
    negative: 'very displeasing, displeasing, artistic error, anatomical nonsense, bad feet, fused fingers, extra limbs, unfinished, sketch, rough outlines, thick outlines, grainy, film grain, noise, dithering, halftone, color banding, canvas texture, scan artifacts, oversaturated colors, excessive bloom, multiple views, character sheet, cover page, dialogue box, game interface, logo, username',
    vibes: [],
    params: {}
  },
  {
    id: 'builtin-artist-theatrical-cel',
    name: '剧场赛璐璐（紫罗兰永恒花园）',
    builtin: true,
    positive: 'masterpiece, highres, year 2025, 1.35::anime illustration, ultra-detailed eyes, delicate fine lineart, detailed hair, intricate fabric folds::, 1.12::artist:takase akiko::, 0.6::artist:kadowaki miku::, 0.5::artist:maruki nobuaki::, 0.45::artist:ueno chiyoko::, 0.4::artist:myouken yuuko::, 0.4::artist:tsunoda yuki::, 0.35::artist:maruko tatsunari::, 0.35::artist:okamura kouhei::, 0.3::artist:ikeda shouko::, 0.25::artist:ikeda kazumi::, 0.68::violet evergarden (series)::, layered irises with tiny reflections, elegant eyelashes, soft facial shading, subtle expression, fine strands of hair, natural hands, well-defined fingers, precise seams, precise material highlights, layered cel shading, clear midtones, luminous reflected colors, hand-painted scenery, -1.9::anime screencap, production still, simplified shading::, -2::artist collaboration::',
    positiveSuffix: '',
    negative: 'very displeasing, displeasing, artistic error, anatomical nonsense, bad feet, fused fingers, extra limbs, low detail, rough sketch, thick outlines, flat color, heavy facial shadows, prominent nose, poorly drawn hands, muddy shadows, excessive bloom, waxy skin, 3d render, photorealistic, color banding, scanlines, vertical streaks, harsh contours, film grain, scan artifacts, screentone, multiple views, character sheet, subtitles, logo, username',
    vibes: [],
    params: {}
  },
  {
    id: 'builtin-artist-modern-romcom',
    name: '空气感新番（青春日常番）',
    builtin: true,
    positive: '1.45::artist:muchimaro::, 1.2::artist:imamura ryou::, 0.85::artist:imigimuru::, 0.75::artist:kawakami tetsuya::, 0.6::artist:kerorira::, 0.5::artist:horiguchi yukiko::, 0.45::artist:kay yu::, 0.4::artist:namgoreng::, 0.4::artist:hirayama kanna::, 0.35::artist:mery (yangmalgage)::, 0.3::artist:fly::, 0.3::artist:saitou atsushi::, 1.25::seitokai ni mo ana wa aru!::, 0.6::make heroine ga oosugiru!::, year 2026, masterpiece, modern anime screencap, anime coloring, lively facial expression, expressive eyes with distinct pupils and catchlights, curved upper eyelashes, soft cheeks, natural skin tones, springy hair strands, clean variable line weight, fluid character acting, clear two-tone cel shading, delicate color accents, -1.2::yellow tint, muddy shadows, vacant eyes::, -2::artist collaboration::',
    positiveSuffix: '',
    negative: 'very displeasing, displeasing, artistic error, anatomical nonsense, bad feet, fused fingers, extra limbs, overexposed, washed out, bleached, pink haze, heavy brushwork, impasto, oil painting, muddy colors, crushed blacks, thick black outlines, tangled fingers, realistic, photorealistic, 3d, retro artstyle, 1990s (style), film grain, scan artifacts, dithering, screentone, multiple views, logo, username, censored, bar censor, mosaic censoring',
    vibes: [],
    params: {}
  },
  {
    id: 'builtin-artist-3d-cel',
    name: '三渲二动画（MyGO / GBC）',
    builtin: true,
    positive: '1.65::3d, 3dcg, blender (medium)::, 1.35::cel shading, toon rendering, sanzigen style, girls band cry style::, 0.85::artist:teshima nari::, 0.65::artist:saito masatsugu::, 0.5::artist:redjuice::, 0.45::artist:lam::, 0.4::artist:kuroboshi kouhaku::, 0.4::artist:palow.::, 0.35::artist:loundraw::, Japanese 3DCG anime frame, 1.25::volumetric sculpted hair locks, sharp specular highlight bands on hair::, hard-edged two-step toon shadows, subtle ambient occlusion, smooth polygonal forms, fine silhouette outlines, matte skin, distinct material textures, year 2026, masterpiece, very aesthetic, -1.4::2d illustration, watercolor, oil painting, hand-drawn brushwork::, -1.5::photorealistic, live-action, skin pores::, -2::artist collaboration::',
    positiveSuffix: '',
    negative: 'very displeasing, displeasing, artistic error, anatomical nonsense, bad feet, fused fingers, extra limbs, photorealistic, realistic, live-action, skin pores, uncanny valley, 2d flat, sketch, hatching, screentone, film grain, scan artifacts, multiple views, logo, username, censored, bar censor, mosaic censoring',
    vibes: [],
    params: { scale: 6 }
  }
];

export var PREVIEW_ARTIST_TEMPLATES = [
  {
    id: 'portrait_light',
    label: '日系半身光影',
    size: 'portrait',
    prompt: '1girl, solo, upper body, long silver hair, amber eyes, white sundress, standing under dappled tree shade, soft smile, looking at viewer, breeze, floating petals, shallow depth of field'
  },
  {
    id: 'dynamic_full',
    label: '全身动态构图',
    size: 'portrait',
    prompt: '1girl, solo, full body, dynamic angle, dark ponytail, red eyes, black school blazer, pleated skirt, jumping across rooftop at sunset, glowing clouds, wind-blown coat, sparkling dust'
  },
  {
    id: 'night_mood',
    label: '暗调夜景氛围',
    size: 'landscape',
    prompt: '1girl, solo, cowboy shot, wet narrow alley at night, neon reflections, holding transparent umbrella, beige trench coat, rain drops, cinematic rim lighting, moody atmosphere'
  },
  {
    id: 'harbor_full_dusk',
    label: '海港暮色全身',
    size: 'portrait',
    prompt: '1girl, solo, 1.35::full body::, entire body visible from head to boots, standing naturally in a relaxed three-quarter contrapposto pose on wet cobblestone steps, looking slightly back over her shoulder with a gentle confident smile, long wavy dark navy blue hair with twin low side braids woven with thin crimson ribbons, wispy bangs, stray strands catching the evening breeze, sharp luminous golden-amber eyes, delicate collarbone, wearing an open tailored dark charcoal cropped blazer with small brass buttons over an ivory ruffled blouse and burgundy ribbon bow tie, high-waisted dark tartan pleated mini skirt, thin gold chain belt, dark sheer thigh-high socks with garter straps, polished black leather lace-up ankle boots, holding a vintage brown leather satchel bag by its strap in her left hand while her right hand rests lightly on an ornate black wrought-iron railing, narrow weathered hillside stone stairway descending beside red-brick cafe storefronts with warm glowing glass display windows and striped canvas awnings, an ornate black iron streetlamp glowing warm amber, potted rosemary and trailing ivy along mossy stone walls, distant tiled rooftops and calm twilight harbor sea under a deep cobalt-blue and apricot dusk sky with wispy clouds, cool blue twilight shadows contrasting with warm golden cafe light reflected on damp cobblestones, crisp architectural perspective, deep atmospheric depth'
  }
];

export var DEFAULT_PREVIEW_CONFIG = {
  artistPrompt: PREVIEW_ARTIST_TEMPLATES[0].prompt,
  artistNegative: '',
  artistSeed: 20261220,
  artistSize: 'portrait'
};

var NAI_COLUMN_MAP = { a: 0.1, b: 0.3, c: 0.5, d: 0.7, e: 0.9 };
var NAI_ROW_MAP = { '1': 0.1, '2': 0.3, '3': 0.5, '4': 0.7, '5': 0.9 };
var OPUS_MAX_PIXELS = 1024 * 1024;

function naiUid(prefix) {
  return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}
function naiTrim(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function naiNormFandomTag(raw) {
  return naiTrim(raw).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}
function naiNormUnderscoreTags(raw) {
  var s = String(raw === undefined || raw === null ? '' : raw);
  if (!s || s.indexOf('_') < 0) { return s; }
  /* 保留末尾 Text: ... 原文（如招牌/信纸字面内容）不改写 */
  var textTail = '';
  var textM = /(?:^|[,\s;])Text\s*:\s*[\s\S]*$/i.exec(s);
  if (textM) {
    var lead = textM[0].charAt(0);
    var splitAt = (lead === ',' || lead === ';' || /\s/.test(lead)) ? textM.index + 1 : textM.index;
    textTail = s.slice(splitAt);
    s = s.slice(0, splitAt);
  }
  function normAtom(atom) {
    if (!atom || atom.indexOf('_') < 0) { return atom; }
    var leadSp = atom.match(/^\s*/)[0];
    var trailSp = atom.match(/\s*$/)[0];
    var core = atom.slice(leadSp.length, atom.length - trailSp.length);
    var wOpen = '', wClose = '', body = core;
    var wm = /^([-+]?\d+(?:\.\d+)?::|::)([\s\S]*?)(::)$/.exec(core);
    if (wm) { wOpen = wm[1]; body = wm[2]; wClose = wm[3]; }
    var actPrefix = '';
    var am = /^((?:source|target|mutual)#)([\s\S]*)$/i.exec(body);
    if (am) { actPrefix = am[1]; body = am[2]; }
    var trimmedBody = body.trim();
    /* 保护颜文字（如 ^_^, o_o, t_t, >_<, 0_0, ;_;） */
    if (/^[a-z0-9^><;=:@~-]{1,2}_[a-z0-9^><;=:@~-]{1,2}$/i.test(trimmedBody)) {
      return atom;
    }
    var nextBody = body, prevBody;
    do {
      prevBody = nextBody;
      nextBody = nextBody.replace(/([a-z0-9):']+)_([a-z0-9(])/gi, '$1 $2');
    } while (nextBody !== prevBody);
    return leadSp + wOpen + actPrefix + nextBody + wClose + trailSp;
  }
  var out = '', cur = '', inNum = false, depth = 0;
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    if (ch === ':' && i + 1 < s.length && s.charAt(i + 1) === ':') {
      cur += '::'; i++;
      if (!inNum) { if (/[-+]?\d+(?:\.\d+)?::$/.test(cur)) { inNum = true; } }
      else { inNum = false; }
      continue;
    }
    if (!inNum && (ch === '{' || ch === '[')) { depth++; cur += ch; continue; }
    if (!inNum && (ch === '}' || ch === ']') && depth > 0) { depth--; cur += ch; continue; }
    if (!inNum && depth === 0 && (ch === ',' || ch === '，')) {
      out += normAtom(cur) + ch;
      cur = '';
      continue;
    }
    cur += ch;
  }
  out += normAtom(cur);
  return out + textTail;
}
function naiIsBlank(v) { return v === undefined || v === null || (typeof v === 'string' && !v.trim()); }
function naiNum(v) {
  if (naiIsBlank(v)) { return undefined; }
  var n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}
function naiBool(v) {
  if (v === true || v === false) { return v; }
  return undefined;
}
function naiCombine() {
  var parts = [];
  for (var i = 0; i < arguments.length; i++) {
    var s = naiTrim(arguments[i]).replace(/^,+|,+$/g, '').trim();
    if (s) { parts.push(s); }
  }
  return parts.join(', ');
}

export function inferNaiModelFamily(modelId) {
  var m = naiTrim(modelId).toLowerCase();
  if (/4[-_.]?5|v4\.?5/.test(m)) { return 'v4.5'; }
  if (/(?:^|[-_/.])(?:nai[-_]?)?v?5(?:$|[-_/.fmc]|full|medium|curated)|diffusion[-_]?5/.test(m)) { return 'v5'; }
  if (/(?:^|[-_/.])(?:nai[-_]?)?v?4(?:$|[-_/.fc]|full|curated)|diffusion[-_]?4/.test(m)) { return 'v4'; }
  return 'v3';
}

export function isV5MediumModel(modelId) {
  return /diffusion[-_]?5.*medium|(?:^|[-_/.])(?:nai[-_]?)?v?5[-_]?m(?:edium)?(?:$|[-_/.])/i.test(naiTrim(modelId));
}

/* 自动纠正 NovelAI 权重块以数字结尾紧贴 :: 导致的解析错误，如 0.6::artist:dishwasher1910:: -> 0.6::artist:dishwasher1910 :: */
export function sanitizeNaiWeightSyntax(prompt) {
  if (!prompt || typeof prompt !== 'string') { return ''; }
  return prompt.replace(/(^|[\s,;|(\[{<"'])([-+]?\d+(?:\.\d+)?::|::)((?:(?!::)[\s\S])+?)::/g, function (match, prefix, open, content) {
    if (/\d$/.test(content)) { return prefix + open + content + ' ::'; }
    return match;
  });
}

function snap64(n) {
  return Math.max(64, Math.min(4096, Math.round(n / 64) * 64));
}

function clampToOpus1Mp(w, h) {
  w = snap64(w);
  h = snap64(h);
  if (w * h <= OPUS_MAX_PIXELS) { return { width: w, height: h }; }
  var scale = Math.sqrt(OPUS_MAX_PIXELS / (w * h));
  var nw = Math.max(64, Math.floor((w * scale) / 64) * 64);
  var nh = Math.max(64, Math.floor((h * scale) / 64) * 64);
  while (nw * nh > OPUS_MAX_PIXELS && (nw > 64 || nh > 64)) {
    if (nw >= nh && nw > 64) { nw -= 64; }
    else if (nh > 64) { nh -= 64; }
    else { break; }
  }
  return { width: nw, height: nh };
}

export function parseSizeHint(hint) {
  if (!hint) { return null; }
  if (typeof hint === 'object') {
    var ow = naiNum(hint.width), oh = naiNum(hint.height);
    if (ow && oh && ow >= 64 && oh >= 64) { return { width: ow, height: oh }; }
    return null;
  }
  var s = naiTrim(hint).toLowerCase();
  for (var i = 0; i < NAI_SIZE_PRESETS.length; i++) {
    if (NAI_SIZE_PRESETS[i].id === s) { return { width: NAI_SIZE_PRESETS[i].width, height: NAI_SIZE_PRESETS[i].height }; }
  }
  var m = /(\d{2,4})\s*[xX×*]\s*(\d{2,4})/.exec(s);
  if (m) {
    var w = Number(m[1]), h = Number(m[2]);
    if (w >= 64 && h >= 64 && w <= 8192 && h <= 8192) { return { width: w, height: h }; }
  }
  return null;
}

export function resolveNaiDimensions(opts) {
  opts = opts || {};
  var baseW = naiNum(opts.presetWidth) || 832;
  var baseH = naiNum(opts.presetHeight) || 1216;
  var chosen = { width: baseW, height: baseH };
  var fromModel = false;
  if (opts.allowModelSize && opts.modelSize) {
    var parsed = parseSizeHint(opts.modelSize);
    if (parsed) { chosen = parsed; fromModel = true; }
  }
  var result = opts.lockOpus1Mp !== false ? clampToOpus1Mp(chosen.width, chosen.height) : { width: snap64(chosen.width), height: snap64(chosen.height) };
  return {
    width: result.width,
    height: result.height,
    fromModel: fromModel,
    clamped: result.width !== chosen.width || result.height !== chosen.height
  };
}

export function cleanSamplingOverride(raw) {
  if (!raw || typeof raw !== 'object') { return {}; }
  var out = {};
  var numKeys = ['steps', 'scale', 'cfgRescale', 'ucPreset', 'seed'];
  var strKeys = ['sampler', 'noiseSchedule'];
  var boolKeys = ['varietyBoost', 'decrisper', 'smea', 'smeaDyn', 'qualityToggle', 'transparent'];
  for (var i = 0; i < numKeys.length; i++) {
    var k = numKeys[i], v = naiNum(raw[k]);
    if (v !== undefined) { out[k] = v; }
  }
  for (var j = 0; j < strKeys.length; j++) {
    var sk = strKeys[j], sv = naiTrim(raw[sk]);
    if (sv) { out[sk] = sv; }
  }
  for (var b = 0; b < boolKeys.length; b++) {
    var bk = boolKeys[b], bv = naiBool(raw[bk]);
    if (bv !== undefined) { out[bk] = bv; }
  }
  return out;
}

export function mergeSamplingParams(globalParams, presetOverride, family) {
  var g = Object.assign({}, DEFAULT_GLOBAL_SAMPLING, cleanSamplingOverride(globalParams));
  var o = cleanSamplingOverride(presetOverride);
  var m = Object.assign({}, g, o);
  m.steps = Math.max(1, Math.min(50, Math.round(m.steps)));
  m.scale = Math.max(0, Math.min(20, Number(m.scale)));
  m.cfgRescale = Math.max(0, Math.min(1, Number(m.cfgRescale || 0)));
  if (family === 'v3') {
    m.varietyBoost = false;
    m.transparent = false;
  } else {
    m.smea = false;
    m.smeaDyn = false;
    if (family !== 'v5') { m.transparent = false; }
  }
  return m;
}

export function countSamplingOverrides(raw) {
  return Object.keys(cleanSamplingOverride(raw)).length;
}

export function compactVibeEntry(item) {
  if (!item || typeof item !== 'object') { return null; }
  var tensor = naiTrim(item.tensor);
  var b64 = naiTrim(item.b64);
  if (!tensor && !b64) { return null; }
  var info = naiNum(item.info);
  var strength = naiNum(item.strength);
  return {
    id: naiTrim(item.id) || naiUid('vb'),
    name: naiTrim(item.name) || '',
    tensor: tensor || null,
    tensorModel: naiTrim(item.tensorModel) || null,
    b64: b64,
    thumbnail: naiTrim(item.thumbnail) || '',
    info: info === undefined ? 1 : Math.max(0, Math.min(1, info)),
    strength: strength === undefined ? 0.6 : Math.max(0, Math.min(1, strength)),
    enabled: item.enabled !== false
  };
}

export function normalizeArtistPreset(raw, idx) {
  if (!raw || typeof raw !== 'object') { return null; }
  var positive = naiTrim(raw.positive !== undefined ? raw.positive : raw.positivePrompt);
  var positiveSuffix = naiTrim(raw.positiveSuffix !== undefined ? raw.positiveSuffix : raw.positiveSuffixPrompt);
  var negative = naiTrim(raw.negative !== undefined ? raw.negative : raw.negativePrompt);
  var name = naiTrim(raw.name) || ('未命名预设 ' + ((idx || 0) + 1));
  var vibes = Array.isArray(raw.vibes) ? raw.vibes.map(compactVibeEntry).filter(Boolean).slice(0, 6) : [];
  var params = cleanSamplingOverride(raw.params);
  return {
    id: naiTrim(raw.id) || naiUid('pp'),
    name: name,
    builtin: !!raw.builtin,
    userEdited: !!raw.userEdited,
    positive: positive,
    positiveSuffix: positiveSuffix,
    negative: negative,
    vibes: vibes,
    params: params
  };
}

/* 导入兼容三种格式：纯数组 / { presets|promptPresets|data|items: [...] } / 单个预设对象；兼容 RBQ/TSP 别名、UTF-8 BOM 与轻微尾逗号 */
export function parseArtistPresetsImport(jsonText) {
  var cleaned = typeof jsonText === 'string' ? jsonText.replace(/^\uFEFF/, '').trim() : jsonText;
  var parsed;
  if (typeof cleaned === 'string') {
    try {
      parsed = JSON.parse(cleaned);
    } catch (e1) {
      var repaired = cleaned
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2018\u2019]/g, "'");
      parsed = JSON.parse(repaired);
    }
  } else {
    parsed = cleaned;
  }
  var rawList;
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.presets)) {
    rawList = parsed.presets;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.promptPresets)) {
    rawList = parsed.promptPresets;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.data)) {
    rawList = parsed.data;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
    rawList = parsed.items;
  } else if (parsed && typeof parsed === 'object' && ['name', 'positive', 'positiveSuffix', 'negative', 'positivePrompt', 'positiveSuffixPrompt', 'negativePrompt', 'vibes'].some(function (k) { return Object.prototype.hasOwnProperty.call(parsed, k); })) {
    rawList = [parsed];
  } else {
    throw new Error('格式不支持：应为预设数组、{ "presets": [...] } 或单个预设对象');
  }
  var items = [];
  for (var i = 0; i < rawList.length; i++) {
    var row = rawList[i];
    if (!row || typeof row !== 'object') { continue; }
    var hasData = row.name || row.positive || row.positiveSuffix || row.negative || row.positivePrompt || row.positiveSuffixPrompt || row.negativePrompt || (Array.isArray(row.vibes) && row.vibes.length);
    if (!hasData) { continue; }
    var norm = normalizeArtistPreset(row, i);
    if (norm) { items.push(norm); }
  }
  if (!items.length) { throw new Error('文件中没有有效的画师串预设'); }
  return items;
}

/* 导出为 RBQ/TSP 兼容数组格式；仅当存在非空采样覆盖项时才附带可选 params */
export function exportArtistPresets(presets) {
  var out = [];
  for (var i = 0; i < (presets || []).length; i++) {
    var p = presets[i];
    if (!p) { continue; }
    var params = cleanSamplingOverride(p.params);
    var vibes = Array.isArray(p.vibes) ? p.vibes.map(function (v) {
      var c = compactVibeEntry(v);
      if (!c) { return null; }
      return { id: c.id, tensor: c.tensor, b64: c.b64 || '', info: c.info, strength: c.strength };
    }).filter(Boolean).slice(0, 6) : [];
    var row = {
      id: naiTrim(p.id) || naiUid('pp'),
      name: naiTrim(p.name) || '未命名预设',
      positivePrompt: naiTrim(p.positive),
      positiveSuffix: naiTrim(p.positiveSuffix),
      negativePrompt: naiTrim(p.negative),
      sequence: i,
      referenceImage: null,
      thumbnail: null,
      vibes: vibes
    };
    if (Object.keys(params).length) { row.params = params; }
    out.push(row);
  }
  return out;
}

export function parseNaiv4VibeFile(jsonText, targetModel) {
  var obj = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  if (!obj || typeof obj !== 'object') { throw new Error('无效的氛围文件'); }
  if (typeof obj.tensor === 'string' && obj.tensor.trim()) {
    return compactVibeEntry(obj);
  }
  var name = naiTrim(obj.name) || '导入氛围';
  var b64 = naiTrim(obj.image || obj.b64);
  var enc = obj.encodings;
  if (enc && typeof enc === 'object') {
    var keys = Object.keys(enc);
    var targetKey = naiTrim(targetModel).toLowerCase();
    var fam = inferNaiModelFamily(targetModel);
    var pickedKey = null;
    for (var i = 0; i < keys.length; i++) {
      var lk = keys[i].toLowerCase();
      if (targetKey && lk.indexOf(targetKey) >= 0) { pickedKey = keys[i]; break; }
    }
    if (!pickedKey) {
      for (var j = 0; j < keys.length; j++) {
        var lk2 = keys[j].toLowerCase();
        if (fam === 'v5' && lk2.indexOf('v5') >= 0) { pickedKey = keys[j]; break; }
        if (fam === 'v4.5' && (lk2.indexOf('4-5') >= 0 || lk2.indexOf('4_5') >= 0 || lk2.indexOf('4.5') >= 0)) { pickedKey = keys[j]; break; }
        if (fam === 'v4' && lk2.indexOf('v4') >= 0) { pickedKey = keys[j]; break; }
      }
    }
    if (!pickedKey && keys.length) { pickedKey = keys[0]; }
    if (pickedKey) {
      var inner = enc[pickedKey];
      var subKeys = inner && typeof inner === 'object' ? Object.keys(inner) : [];
      var entry = subKeys.length ? inner[subKeys[0]] : inner;
      if (entry && typeof entry.encoding === 'string' && entry.encoding.trim()) {
        var infoVal = naiNum(entry.params && entry.params.information_extracted);
        if (infoVal === undefined) { infoVal = naiNum(obj.importInfo && obj.importInfo.information_extracted); }
        var strVal = naiNum(obj.importInfo && obj.importInfo.strength);
        return compactVibeEntry({
          name: name,
          tensor: entry.encoding.trim(),
          tensorModel: pickedKey,
          b64: b64,
          info: infoVal === undefined ? 1 : infoVal,
          strength: strVal === undefined ? 0.6 : strVal
        });
      }
    }
  }
  if (b64) {
    return compactVibeEntry({ name: name, tensor: '', b64: b64, info: 1, strength: 0.6 });
  }
  throw new Error('氛围文件中未找到可用的 encoding / tensor 字段');
}

export function exportNaiv4VibeFile(vibe) {
  var c = compactVibeEntry(vibe);
  if (!c || !c.tensor) { throw new Error('该氛围尚未编码，无法导出 .naiv4vibe'); }
  var modelKey = c.tensorModel || 'v4-5full';
  var enc = {};
  enc[modelKey] = {
    default: {
      encoding: c.tensor,
      params: { information_extracted: c.info }
    }
  };
  return {
    identifier: 'novelai-vibe-transfer',
    version: 1,
    type: 'encoding',
    name: c.name || '氛围预设',
    image: c.b64 || '',
    importInfo: {
      information_extracted: c.info,
      strength: c.strength
    },
    encodings: enc
  };
}

export function resolveNaiEndpoints(baseUrl, useStProxy) {
  var raw = naiTrim(baseUrl).replace(/\/+$/, '') || NAI_OFFICIAL_BASE;
  var gen = '', alt = '', enc = '';
  try {
    var u = new URL(raw);
    var p = u.pathname.replace(/\/+$/, '');
    if (p.endsWith('/ai/generate-image')) {
      gen = raw;
      enc = raw.replace(/\/ai\/generate-image$/, '/ai/encode-vibe');
      alt = raw.replace(/\/ai\/generate-image$/, '');
    } else if (p) {
      gen = raw + '/ai/generate-image';
      enc = raw + '/ai/encode-vibe';
      alt = raw;
    } else {
      gen = raw + '/ai/generate-image';
      enc = raw + '/ai/encode-vibe';
      alt = raw;
    }
  } catch (e) {
    gen = raw + '/ai/generate-image';
    enc = raw + '/ai/encode-vibe';
    alt = raw;
  }
  var wrap = function (url) {
    if (!useStProxy) { return url; }
    return '/proxy/' + encodeURIComponent(url);
  };
  return {
    generate: wrap(gen),
    alternateGenerate: wrap(alt),
    encodeVibe: wrap(enc),
    rawGenerate: gen,
    rawEncodeVibe: enc
  };
}

export function buildEncodeVibePayload(opts) {
  return {
    image: naiTrim(opts.imageBase64),
    information_extracted: Math.max(0.01, Math.min(1, naiNum(opts.informationExtracted) === undefined ? 1 : Number(opts.informationExtracted))),
    model: naiTrim(opts.model) || 'nai-diffusion-4-5-full'
  };
}

/* 跳过区间：<image_task>...</image_task> 与围栏代码块 ```...``` 内的示例不算真实图片块 */
function collectSkippedRanges(text) {
  var ranges = [];
  var reTask = /<image_task>[\s\S]*?(?:<\/image_task>|$)/g, m;
  while ((m = reTask.exec(text))) { ranges.push([m.index, m.index + m[0].length]); }
  var reFence = /```[\s\S]*?(?:```|$)/g;
  while ((m = reFence.exec(text))) { ranges.push([m.index, m.index + m[0].length]); }
  ranges.sort(function (a, b) { return a[0] - b[0]; });
  return ranges;
}
function inRanges(pos, ranges) {
  for (var i = 0; i < ranges.length; i++) {
    if (pos >= ranges[i][0] && pos < ranges[i][1]) { return ranges[i][1]; }
  }
  return -1;
}

export function parseGridCoord(coord) {
  var s = naiTrim(coord).toLowerCase();
  if (!s || s === 'auto') { return { x: 0.5, y: 0.5 }; }
  var m = /^([a-e])([1-5])$/.exec(s);
  if (!m) { return { x: 0.5, y: 0.5 }; }
  return { x: NAI_COLUMN_MAP[m[1]] || 0.5, y: NAI_ROW_MAP[m[2]] || 0.5 };
}

export function parsePromptContent(inner) {
  var text = naiTrim(inner);
  var out = {
    scene: '',
    background: '',
    lighting: '',
    composition: '',
    negative: '',
    sizeHint: '',
    presetHint: '',
    characters: [],
    isMultiChar: false
  };
  if (!text) { return out; }

  var sizeM = /(?:^|[\s;,])size\s*:\s*(\d{2,4}\s*[xX×*]\s*\d{2,4}|portrait|landscape|square|tall|wide)/i.exec(text);
  if (sizeM) {
    out.sizeHint = naiTrim(sizeM[1]);
    text = text.replace(sizeM[0], sizeM[0].charAt(0) === ';' ? ';' : ' ');
  }
  var presetM = /(?:^|[\s;,])preset\s*:\s*([^;\n]+)/i.exec(text);
  if (presetM) {
    out.presetHint = naiTrim(presetM[1]);
    text = text.replace(presetM[0], presetM[0].charAt(0) === ';' ? ';' : ' ');
  }

  var hasMulti = /(?:Scene Composition|Background|Lighting|Composition|Character\s+\d+\s+(?:Prompt|UC))\s*:/i.test(text);
  if (!hasMulti) {
    var negSplit = /(?:^|\n|;)\s*Negative\s*prompt\s*:\s*([\s\S]*)$/i.exec(text);
    if (negSplit) {
      out.negative = naiTrim(negSplit[1]).replace(/;+$/, '').trim();
      out.scene = naiTrim(text.slice(0, negSplit.index)).replace(/;+$/, '').trim();
    } else {
      out.scene = naiTrim(text);
    }
    return out;
  }

  out.isMultiChar = /Character\s+\d+\s+(?:Prompt|UC)\s*:/i.test(text);
  var sceneM = /(?:^|[;\n])\s*Scene Composition\s*:\s*([^;]+)/i.exec(text);
  if (sceneM) { out.scene = naiTrim(sceneM[1]); }
  var bgM = /(?:^|[;\n])\s*Background\s*:\s*([^;]+)/i.exec(text);
  if (bgM) { out.background = naiTrim(bgM[1]); }
  var lightM = /(?:^|[;\n])\s*Lighting\s*:\s*([^;]+)/i.exec(text);
  if (lightM) { out.lighting = naiTrim(lightM[1]); }
  var compM = /(?:^|[;\n])\s*Composition\s*:\s*([^;]+)/i.exec(text);
  if (compM) { out.composition = naiTrim(compM[1]); }
  var negM = /(?:^|[;\n])\s*Negative\s*prompt\s*:\s*([^;]+)/i.exec(text);
  if (negM) { out.negative = naiTrim(negM[1]); }

  var charMap = {};
  var rePrompt = /Character\s+(\d+)\s+Prompt\s*:\s*([^;]+)/gi, pm;
  while ((pm = rePrompt.exec(text))) {
    var idx = Number(pm[1]);
    var body = naiTrim(pm[2]);
    var segs = body.split('|');
    var promptParts = [];
    var center = { x: 0.5, y: 0.5 };
    var ref = '', outfit = '', framing = '';
    var addTags = [], removeTags = [];
    for (var si = 0; si < segs.length; si++) {
      var seg = naiTrim(segs[si]);
      if (!seg) { continue; }
      var dm;
      if ((dm = /^centers\s*:\s*([a-e][1-5]|auto)$/i.exec(seg))) {
        center = parseGridCoord(dm[1]);
      } else if ((dm = /^ref\s*:\s*(.+)$/i.exec(seg))) {
        ref = naiTrim(dm[1]);
      } else if ((dm = /^outfit\s*:\s*(.+)$/i.exec(seg))) {
        outfit = naiTrim(dm[1]);
      } else if ((dm = /^(?:frame|framing|crop)\s*:\s*(.+)$/i.exec(seg))) {
        framing = normalizeCharFraming(dm[1]);
      } else if ((dm = /^(?:\+|add\s*:)\s*(.+)$/i.exec(seg))) {
        addTags = addTags.concat(naiSplitTags(dm[1]));
      } else if ((dm = /^(?:-|remove\s*:)\s*(.+)$/i.exec(seg))) {
        removeTags = removeTags.concat(naiSplitTags(dm[1]));
      } else {
        promptParts.push(seg);
      }
    }
    var item = charMap[idx] || (charMap[idx] = { id: 'char' + idx, prompt: '', uc: '', center: { x: 0.5, y: 0.5 }, outfit: '', add: [], remove: [] });
    item.prompt = promptParts.join(', ');
    item.center = center;
    if (ref) { item.ref = ref; }
    item.outfit = outfit || '';
    if (framing) { item.framing = framing; }
    item.add = addTags;
    item.remove = removeTags;
  }
  var reUc = /Character\s+(\d+)\s+UC\s*:\s*([^;]+)/gi, um;
  while ((um = reUc.exec(text))) {
    var uidx = Number(um[1]);
    var uitem = charMap[uidx] || (charMap[uidx] = { id: 'char' + uidx, prompt: '', uc: '', center: { x: 0.5, y: 0.5 } });
    uitem.uc = naiTrim(um[2]);
  }
  var nums = Object.keys(charMap).map(Number).sort(function (a, b) { return a - b; });
  for (var i = 0; i < nums.length; i++) { out.characters.push(charMap[nums[i]]); }
  return out;
}

function extractTitleBeforeBlock(src, blockStart, floorPos) {
  var winStart = Math.max(floorPos, blockStart - 160);
  var before = src.slice(winStart, blockStart);
  if (!before) { return ''; }
  var m = /<font\b[^>]*>([\s\S]*?)<\/font>(?:\s|<image\b[^>]*>)*$/i.exec(before);
  if (!m) { return ''; }
  return naiTrim(String(m[1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' '));
}

/* 线性扫描包裹符号块（默认 image###...###），不误匹配 Markdown 标题 ### */
export function parseImageWrapperBlocks(text, openDelim, closeDelim) {
  var src = String(text === undefined || text === null ? '' : text);
  var open = openDelim !== undefined && openDelim !== '' ? String(openDelim) : 'image###';
  var close = closeDelim !== undefined && closeDelim !== '' ? String(closeDelim) : '###';
  var blocks = [];
  var pending = null;
  var ranges = collectSkippedRanges(src);
  var cursor = 0, idx = 0, prevEnd = 0;
  while (cursor < src.length) {
    var pos = src.indexOf(open, cursor);
    if (pos < 0) { break; }
    var skipEnd = inRanges(pos, ranges);
    if (skipEnd >= 0) { cursor = skipEnd; continue; }
    var bodyStart = pos + open.length;
    var end = src.indexOf(close, bodyStart);
    if (end < 0) {
      pending = { index: idx, start: pos, raw: src.slice(pos), inner: src.slice(bodyStart) };
      break;
    }
    var inner = src.slice(bodyStart, end);
    blocks.push({
      index: idx++,
      start: pos,
      end: end + close.length,
      raw: src.slice(pos, end + close.length),
      inner: inner,
      title: extractTitleBeforeBlock(src, pos, prevEnd),
      parsed: parsePromptContent(inner)
    });
    prevEnd = end + close.length;
    cursor = prevEnd;
  }
  return { blocks: blocks, pending: pending };
}

export function stripImageWrapperBlocks(text, openDelim, closeDelim) {
  var src = String(text === undefined || text === null ? '' : text);
  var res = parseImageWrapperBlocks(src, openDelim, closeDelim);
  if (!res.blocks.length && !res.pending) { return src; }
  var out = '', cursor = 0;
  for (var i = 0; i < res.blocks.length; i++) {
    out += src.slice(cursor, res.blocks[i].start);
    cursor = res.blocks[i].end;
  }
  out += res.pending ? src.slice(cursor, res.pending.start) : src.slice(cursor);
  return out.replace(/\n{3,}/g, '\n\n');
}

function matchVisualChar(charEntry, visualChars) {
  if (!charEntry || !visualChars) { return null; }
  if (charEntry.ref && visualChars[charEntry.ref]) { return visualChars[charEntry.ref]; }
  var keys = Object.keys(visualChars);
  var hay = naiTrim(charEntry.name || charEntry.prompt || '').toLowerCase();
  if (!hay) { return null; }
  for (var i = 0; i < keys.length; i++) {
    var v = visualChars[keys[i]];
    if (!v) { continue; }
    var cands = [keys[i], v.name, v.nameTag].concat(Array.isArray(v.aliases) ? v.aliases : []);
    for (var j = 0; j < cands.length; j++) {
      var token = naiTrim(cands[j]).toLowerCase();
      if (token && token.length >= 2 && hay.indexOf(token) >= 0) { return v; }
    }
  }
  return null;
}

var NAI_TRAIT_ORDER = ['gender', 'age', 'body', 'hairColor', 'hairStyle', 'eyes', 'face', 'species', 'accessories', 'extra'];
var NAI_OUTFIT_ORDER = ['dress', 'top', 'bottom', 'outer', 'legwear', 'footwear', 'accessories', 'extra'];
var NAI_PROSE_ZONES = { all: 1, head: 1, neck: 1, upper: 1, lower: 1, back: 1 };

function naiNormProseSegment(raw, idx) {
  var obj = null, rawText = '', explicitWeight;
  if (typeof raw === 'string') {
    rawText = naiTrim(raw);
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw;
    rawText = naiTrim(raw.text !== undefined ? raw.text : (raw.content !== undefined ? raw.content : (raw.prompt !== undefined ? raw.prompt : '')));
    if (raw.weight !== undefined && raw.weight !== null && raw.weight !== '') {
      var wn = Number(raw.weight);
      if (Number.isFinite(wn)) { explicitWeight = wn; }
    }
  } else {
    return null;
  }
  if (!rawText) { return null; }
  rawText = rawText.replace(/\r?\n+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  var outerM = /^([-+]?\d+(?:\.\d+)?)::([\s\S]*?)\s*::\s*$/.exec(rawText);
  if (outerM) {
    var ow = Number(outerM[1]);
    if (explicitWeight === undefined && Number.isFinite(ow)) { explicitWeight = ow; }
    rawText = naiTrim(outerM[2]);
  }
  var text = rawText.replace(/"/g, '').replace(/::/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[,，\s]+|[,，\s]+$/g, '').trim();
  if (!text) { return null; }
  var w = explicitWeight !== undefined ? Math.max(-5, Math.min(5, Number(explicitWeight.toFixed(2)))) : 1;
  if (!Number.isFinite(w) || Math.abs(w - 1) < 0.001) { w = 1; }
  var rawZone = obj && typeof obj.zone === 'string' ? naiTrim(obj.zone).toLowerCase() : 'all';
  var zone = NAI_PROSE_ZONES[rawZone] ? rawZone : 'all';
  var label = obj && typeof obj.label === 'string' ? naiTrim(obj.label).replace(/\r?\n+/g, ' ') : '';
  var id = obj && typeof obj.id === 'string' && naiTrim(obj.id) ? naiTrim(obj.id) : ('prose-' + ((typeof idx === 'number' ? idx : 0) + 1));
  return {
    id: id,
    label: label,
    text: text,
    weight: w,
    zone: zone,
    enabled: obj ? obj.enabled !== false : true
  };
}

function naiNormProseList(raw) {
  var list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  var out = [], seenIdx = Object.create(null);
  for (var i = 0; i < list.length; i++) {
    var seg = naiNormProseSegment(list[i], out.length);
    if (!seg) { continue; }
    var key = seg.text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key) { continue; }
    if (seenIdx[key] !== undefined) {
      out[seenIdx[key]] = seg;
      continue;
    }
    seenIdx[key] = out.length;
    out.push(seg);
  }
  return out;
}

function naiFormatProseSegment(seg) {
  var norm = naiNormProseSegment(seg, 0);
  if (!norm || norm.enabled === false || !norm.text) { return ''; }
  if (Math.abs(norm.weight - 1) < 0.001) { return norm.text; }
  var w = Number(norm.weight.toFixed(2));
  return w + '::' + norm.text + (/\d$/.test(norm.text) ? ' ::' : '::');
}

function naiStripNegWeightedBlocks(text) {
  var s = String(text === undefined || text === null ? '' : text);
  if (!s) { return ''; }
  return s.replace(/-\d+(?:\.\d+)?::(?:(?!::)[\s\S])*?::/g, ' ');
}

function naiCollectNegWeightedKeys(text) {
  var s = String(text === undefined || text === null ? '' : text);
  var keys = Object.create(null);
  var re = /-\d+(?:\.\d+)?::((?:(?!::)[\s\S])*?)::/g, m;
  while ((m = re.exec(s))) {
    var parts = naiSplitTags(m[1]);
    for (var i = 0; i < parts.length; i++) {
      var k = naiNormTagKey(parts[i]);
      if (k) { keys[k] = 1; }
    }
  }
  return keys;
}

function naiEscapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function naiHasAnyPhrase(hay, phrases) {
  var lo = String(hay || '').toLowerCase().replace(/_/g, ' ');
  if (!lo) { return false; }
  for (var i = 0; i < phrases.length; i++) {
    var p = String(phrases[i] || '').toLowerCase();
    if (!p) { continue; }
    var re = new RegExp('(?:^|[^a-z0-9])' + naiEscapeRegex(p) + '(?:$|[^a-z0-9])');
    if (re.test(lo)) { return true; }
  }
  return false;
}

function naiJoinAtoms() {
  var out = [];
  for (var i = 0; i < arguments.length; i++) {
    var v = arguments[i];
    if (Array.isArray(v)) {
      for (var j = 0; j < v.length; j++) {
        var s = naiTrim(v[j]).replace(/^,+|,+$/g, '').trim();
        if (s) { out.push(s); }
      }
    } else if (typeof v === 'string') {
      var t = naiTrim(v).replace(/^,+|,+$/g, '').trim();
      if (t) { out.push(t); }
    }
  }
  return out.join(', ');
}

function naiFilterProseByRemove(proseList, override, extraRemove) {
  if (!Array.isArray(proseList) || !proseList.length) { return []; }
  var remArr = [];
  if (override && typeof override === 'object') { remArr = remArr.concat(naiTagsToArray(override.remove)); }
  if (extraRemove) { remArr = remArr.concat(naiTagsToArray(extraRemove)); }
  if (!remArr.length) { return proseList.slice(); }
  var remKeys = Object.create(null);
  for (var i = 0; i < remArr.length; i++) {
    var rk = naiNormTagKey(remArr[i]);
    if (rk) { remKeys[rk] = 1; }
  }
  return proseList.filter(function (seg) {
    if (!seg) { return false; }
    var idKey = naiNormTagKey(seg.id || '');
    var labelKey = naiNormTagKey(seg.label || '');
    var textKey = naiNormTagKey(seg.text || '');
    if (idKey && remKeys[idKey]) { return false; }
    if (labelKey && remKeys[labelKey]) { return false; }
    if (textKey && remKeys[textKey]) { return false; }
    return true;
  });
}

function naiFilterProseByViewport(proseList, vp) {
  if (!Array.isArray(proseList) || !proseList.length || !vp) { return proseList || []; }
  return proseList.filter(function (seg) {
    if (!seg || seg.enabled === false) { return false; }
    var z = seg.zone || 'all';
    if (z === 'all') { return true; }
    if (vp.crop === 'face_closeup') { return z === 'head'; }
    if (vp.crop === 'portrait_bust') { return z === 'head' || z === 'neck' || (vp.backOnly && z === 'back'); }
    if (vp.crop === 'upper_body') { return z === 'head' || z === 'neck' || z === 'upper' || z === 'back'; }
    if (vp.crop === 'lower_closeup') { return z === 'lower' || (vp.backOnly && z === 'back'); }
    if (vp.crop === 'hand_closeup') { return false; }
    return true;
  });
}

var NAI_FULL_VIEW_PHRASES = ['full body', 'wide shot', 'long shot', 'establishing shot', 'cowboy shot'];
var NAI_CROP_LOCAL_PHRASES = ['cropped head', 'cropped torso', 'head out of frame', 'partial body'];
var NAI_HAND_FOCUS_PHRASES = ['hand focus', 'hands focus', 'finger focus', 'pov hands'];
var NAI_LOWER_FOCUS_PHRASES = ['lower body', 'foot focus', 'feet focus', 'leg focus', 'legs focus', 'thigh focus', 'ass focus', 'pussy focus', 'crotch focus', 'cropped torso', 'cropped head', 'head out of frame'];
var NAI_FACE_CLOSEUP_PHRASES = ['extreme close-up', 'face focus', 'eye focus', 'eyes focus', 'mouth focus', 'lips focus', 'headshot', 'face', 'close-up'];
var NAI_BUST_PHRASES = ['portrait', 'bust', 'from shoulders up', 'head and shoulders', 'neck focus'];
var NAI_UPPER_PHRASES = ['upper body', 'waist up', 'chest up', 'medium close-up', 'torso'];
var NAI_BACK_PHRASES = ['from behind', 'back focus', 'dorsal'];
var NAI_FRONT_FACE_OVERRIDE = ['looking back', 'over-the-shoulder', 'over the shoulder', 'profile', 'facing viewer', 'front view', 'straight-on'];

export function resolveViewportProfile(scene, charPrompt, framing) {
  var posScene = naiStripNegWeightedBlocks(scene);
  var posChar = naiStripNegWeightedBlocks(charPrompt);
  var hay = (posScene + ' , ' + posChar).toLowerCase().replace(/_/g, ' ');
  var crop = 'full';
  var hasFull = naiHasAnyPhrase(hay, NAI_FULL_VIEW_PHRASES);
  var hasCropLocal = naiHasAnyPhrase(hay, NAI_CROP_LOCAL_PHRASES);
  var hasFaceOrUpper = naiHasAnyPhrase(hay, ['face', 'face focus', 'eye focus', 'upper body', 'portrait', 'bust', 'waist up', 'chest up']);
  var hasUpperOrBust = naiHasAnyPhrase(hay, ['upper body', 'bust', 'waist up', 'chest up', 'portrait', 'from shoulders up', 'head and shoulders']);

  if (!hasFull || hasCropLocal) {
    if (naiHasAnyPhrase(hay, NAI_HAND_FOCUS_PHRASES) && (hasCropLocal || naiHasAnyPhrase(hay, ['close-up', 'extreme close-up']))) {
      crop = 'hand_closeup';
    } else if (naiHasAnyPhrase(hay, NAI_LOWER_FOCUS_PHRASES) && !hasFaceOrUpper) {
      crop = 'lower_closeup';
    } else if (naiHasAnyPhrase(hay, NAI_FACE_CLOSEUP_PHRASES) && !hasUpperOrBust) {
      crop = 'face_closeup';
    } else if (naiHasAnyPhrase(hay, NAI_BUST_PHRASES) && !naiHasAnyPhrase(hay, ['upper body', 'waist up'])) {
      crop = 'portrait_bust';
    } else if (naiHasAnyPhrase(hay, NAI_UPPER_PHRASES)) {
      crop = 'upper_body';
    }
  }
  // 明确指定的取景优先，未指定时从正文场景和动态动作自动判断。
  if (framing === 'head') { crop = 'face_closeup'; }
  else if (framing === 'upper') { crop = 'upper_body'; }
  else if (framing === 'cowboy' || framing === 'full') { crop = 'full'; }
  var backOnly = naiHasAnyPhrase(hay, NAI_BACK_PHRASES) && !naiHasAnyPhrase(hay, NAI_FRONT_FACE_OVERRIDE);
  return {
    crop: crop,
    framing: framing || '',
    backOnly: backOnly,
    visible: {
      head: crop !== 'lower_closeup' && crop !== 'hand_closeup',
      upper: crop !== 'lower_closeup',
      midriff: crop === 'full' || crop === 'upper_body' || crop === 'lower_closeup',
      lower: crop === 'full' || crop === 'lower_closeup',
      feet: (crop === 'full' && framing !== 'cowboy') || crop === 'lower_closeup',
      faceFront: !backOnly && crop !== 'lower_closeup' && crop !== 'hand_closeup'
    }
  };
}

var NAI_UPPER_CLOTH_BLOCKERS = [
  'naked apron', 'naked shirt', 'naked coat', 'naked sweater', 'naked towel', 'naked ribbon',
  'bikini', 'swimsuit', 'one-piece swimsuit', 'school swimsuit', 'lingerie', 'bodysuit', 'leotard',
  'dress', 'shirt', 'blouse', 't-shirt', 'sweater', 'cardigan', 'jacket', 'coat', 'blazer', 'hoodie',
  'vest', 'camisole', 'tank top', 'bra', 'tube top', 'halterneck', 'sailor shirt', 'serafuku',
  'maid dress', 'nightgown', 'slip dress', 'babydoll', 'apron', 'kimono', 'yukata', 'uniform',
  'suit', 'armor', 'tunic', 'robe', 'bathrobe', 'towel'
];
var NAI_LOWER_CLOTH_BLOCKERS = [
  'pants', 'jeans', 'shorts', 'skirt', 'miniskirt', 'pencil skirt', 'pleated skirt',
  'panties', 'underwear', 'bikini bottom', 'swimsuit', 'bodysuit', 'leotard',
  'dress', 'nightgown', 'trousers', 'leggings'
];
var NAI_FEET_CLOTH_BLOCKERS = [
  'shoes', 'boots', 'sandals', 'slippers', 'heels', 'loafers', 'sneakers', 'pumps', 'mary janes'
];
var NAI_OFFSCREEN_LOWER_KEYS = {
  'bare legs': 1, 'barefoot': 1, 'bare feet': 1, 'no panties': 1, 'pussy': 1, 'ass': 1,
  'bare thighs': 1, 'thigh gap': 1, 'bottomless': 1, 'penis': 1,
  'clitoral piercing': 1, 'genital piercing': 1, 'pussy piercing': 1
};
var NAI_OFFSCREEN_FACE_CLOSEUP_KEYS = {
  'navel': 1, 'bare breasts': 1, 'breasts': 1, 'nipples': 1, 'areolae': 1, 'midriff': 1, 'bare midriff': 1, 'stomach': 1,
  'nipple piercing': 1, 'nipple piercings': 1, 'nipple ring': 1, 'nipple rings': 1, 'navel piercing': 1
};
var NAI_OFFSCREEN_BACK_KEYS = {
  'cleavage': 1, 'nipples': 1, 'areolae': 1, 'navel': 1, 'bare breasts': 1, 'breasts': 1,
  'nipple piercing': 1, 'nipple piercings': 1, 'nipple ring': 1, 'nipple rings': 1, 'navel piercing': 1
};
var NAI_FEMALE_ONLY_ANATOMY_KEYS = {
  'bare breasts': 1, 'breasts': 1, 'areolae': 1, 'cleavage': 1, 'sideboob': 1, 'underboob': 1,
  'no bra': 1, 'no panties': 1, 'pussy': 1, 'vagina': 1
};

var NAI_UPPER_SUPPRESS_LIST = [
  'clothes', 'clothing', 'shirt', 'top', 'blouse', 'collar', 'sailor collar', 'neckline',
  'straps', 'spaghetti straps', 'sleeves', 'dress', 'bra', 'underwear', 'sweater',
  'tank top', 'camisole', 'jacket', 'coat', 'clothed'
];
var NAI_LOWER_SUPPRESS_LIST = ['pants', 'shorts', 'skirt', 'panties', 'underwear', 'tights', 'pantyhose', 'clothes'];
var NAI_FEET_SUPPRESS_LIST = ['shoes', 'boots', 'sandals', 'slippers', 'heels', 'socks', 'stockings', 'thighhighs', 'pantyhose'];
var NAI_BACK_SUPPRESS_LIST = ['shirt', 'top', 'dress', 'jacket', 'coat', 'straps', 'bra', 'sleeves', 'clothes'];

var NAI_SUPPRESS_SYNONYMS = {
  'collar': ['choker', 'dog collar', 'leather collar', 'neck collar', 'bell collar'],
  'straps': ['garter straps', 'thigh strap', 'bag strap'],
  'clothes': ['blanket', 'bedsheet', 'towel'],
  'clothing': ['blanket', 'bedsheet', 'towel'],
  'clothed': ['blanket', 'bedsheet', 'towel']
};

function filterSuppressionAgainstPositive(candidates, positiveSources) {
  var posParts = [];
  for (var i = 0; i < positiveSources.length; i++) {
    var clean = naiPositiveTagsExcludeNegPhrases(positiveSources[i]);
    if (clean) { posParts.push(clean); }
  }
  var hay = posParts.join(' , ');
  var out = [], seen = Object.create(null);
  for (var j = 0; j < candidates.length; j++) {
    var item = naiTrim(candidates[j]);
    var k = naiNormTagKey(item);
    if (!k || seen[k]) { continue; }
    if (k === 'official outfit') {
      seen[k] = 1; out.push(item); continue;
    }
    var blocked = naiHasAnyPhrase(hay, [k]);
    if (!blocked && NAI_SUPPRESS_SYNONYMS[k]) {
      blocked = naiHasAnyPhrase(hay, NAI_SUPPRESS_SYNONYMS[k]);
    }
    if (!blocked) { seen[k] = 1; out.push(item); }
  }
  return out;
}

function naiPositiveTagsExcludeNegPhrases(rawPos) {
  /* 剥离负权重块及 "no X" / "without X" / "wearing no X, Y, or Z" 否定短语，避免 "no shirt" 误判成穿了 shirt */
  var s = naiStripNegWeightedBlocks(rawPos).toLowerCase().replace(/_/g, ' ');
  s = s.replace(/\bwearing no\s+(?:[a-z -]+,\s*)*(?:or\s+)?(?:clothes|clothing|garments?|undergarments?|underwear|shirt|top|blouse|collar|sailor collar|straps|bra|panties|pants|shorts|skirt|dress|jacket|coat|shoes|socks)(?:\s+of any kind)?/g, ' ');
  s = s.replace(/\b(?:no|without)\s+(?:clothes|clothing|garments?|undergarments?|underwear|shirt|top|blouse|collar|sailor collar|straps|bra|panties|pants|shorts|skirt|dress|jacket|coat|shoes|socks)\b/g, ' ');
  s = s.replace(/\b(?:topless|bottomless|shirtless|barefoot|unclothed|naked|nude)\b/g, ' ');
  return s;
}

function naiDetectIsMale(rawGenderHay) {
  var genderHay = naiStripNegWeightedBlocks(rawGenderHay || '').toLowerCase().replace(/_/g, ' ');
  return naiHasAnyPhrase(genderHay, ['1boy', 'boy', 'male', 'man', 'shota', 'otoko', 'young man', 'mature male']) &&
    !naiHasAnyPhrase(genderHay, ['1girl', 'girl', 'female', 'woman', 'loli', 'milf', 'onee-san']);
}

function detectCharExposureState(opts) {
  var outfitId = naiTrim(opts.effectiveOutfitId).toLowerCase();
  var rawClothPos = naiPositiveTagsExcludeNegPhrases(opts.fullClothingPos || '');
  var rawClothAll = naiStripNegWeightedBlocks(opts.fullClothingPos || '').toLowerCase().replace(/_/g, ' ');
  var isMale = naiDetectIsMale(opts.genderHay || '');
  var hasUpperBlocker = naiHasAnyPhrase(rawClothPos, NAI_UPPER_CLOTH_BLOCKERS);
  var hasLowerBlocker = naiHasAnyPhrase(rawClothPos, NAI_LOWER_CLOTH_BLOCKERS);
  var hasFeetBlocker = naiHasAnyPhrase(rawClothPos, NAI_FEET_CLOTH_BLOCKERS);

  var fullNude = (outfitId === 'builtin-outfit-nude' && !hasUpperBlocker && !hasLowerBlocker) ||
    (naiHasAnyPhrase(rawClothAll, ['completely nude', 'nude', 'naked', 'unclothed', 'no clothes']) && !hasUpperBlocker && !hasLowerBlocker);
  var upperBare = fullNude ||
    (outfitId === 'builtin-outfit-topless' && !hasUpperBlocker) ||
    (naiHasAnyPhrase(rawClothAll, ['topless', 'bare breasts', 'no top', 'shirtless']) && !hasUpperBlocker);
  var lowerBare = fullNude ||
    (naiHasAnyPhrase(rawClothAll, ['bottomless', 'no panties', 'naked skirt']) && !hasLowerBlocker);
  var feetBare = fullNude ||
    (naiHasAnyPhrase(rawClothAll, ['barefoot', 'bare feet']) && !hasFeetBlocker);
  var backBare = fullNude || upperBare || naiHasAnyPhrase(rawClothAll, ['bare back', 'backless', 'naked apron']);

  return { isMale: isMale, fullNude: fullNude, upperBare: upperBare, lowerBare: lowerBare, feetBare: feetBare, backBare: backBare };
}

function naiStripWeight(tag) {
  var s = naiTrim(tag);
  if (!s) { return ''; }
  var m = /^[-+]?\d+(?:\.\d+)?::([\s\S]*?)\s*::\s*$/.exec(s);
  if (m) { s = naiTrim(m[1]); }
  s = s.replace(/^[{[(]+/, '').replace(/[}\])]+$/, '');
  s = s.replace(/:\s*-?\d+(?:\.\d+)?\s*$/, '');
  return naiTrim(s);
}
function naiSplitTags(raw) {
  var s = String(raw === undefined || raw === null ? '' : raw);
  var out = [], cur = '', inNum = false, depth = 0;
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    if (ch === ':' && i + 1 < s.length && s.charAt(i + 1) === ':') {
      cur += '::'; i++;
      if (!inNum) { if (/[-+]?\d+(?:\.\d+)?::$/.test(cur)) { inNum = true; } }
      else { inNum = false; }
      continue;
    }
    if (!inNum && (ch === '{' || ch === '[')) { depth++; cur += ch; continue; }
    if (!inNum && (ch === '}' || ch === ']') && depth > 0) { depth--; cur += ch; continue; }
    if (!inNum && depth === 0 && (ch === ',' || ch === '，' || ch === '\n')) {
      var trimmed = cur.trim().replace(/^,+|,+$/g, '').trim();
      if (trimmed) { out.push(trimmed); }
      cur = ''; continue;
    }
    cur += ch;
  }
  var tail = cur.trim().replace(/^,+|,+$/g, '').trim();
  if (tail) { out.push(tail); }
  return out;
}
function naiTagsToArray(v) {
  if (Array.isArray(v)) {
    var res = [];
    for (var i = 0; i < v.length; i++) {
      var parts = naiSplitTags(v[i]);
      for (var j = 0; j < parts.length; j++) { res.push(parts[j]); }
    }
    return res;
  }
  if (typeof v === 'string') { return naiSplitTags(v); }
  return [];
}
function naiNormTagKey(t) {
  return naiStripWeight(t).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}
function naiDedupeJoin() {
  var out = [], seenIdx = Object.create(null);
  for (var i = 0; i < arguments.length; i++) {
    var arr = naiTagsToArray(arguments[i]);
    for (var j = 0; j < arr.length; j++) {
      var k = naiNormTagKey(arr[j]);
      if (!k) { continue; }
      if (seenIdx[k] !== undefined) { out[seenIdx[k]] = arr[j]; continue; }
      seenIdx[k] = out.length;
      out.push(arr[j]);
    }
  }
  return out.join(', ');
}
export function normalizeCharFraming(raw) {
  var s = naiTrim(raw).toLowerCase();
  if (!s) { return ''; }
  if (s === 'head' || s === 'face' || s === 'closeup' || s === 'close-up' || s === 'portrait' || s === '头像' || s === '面部') { return 'head'; }
  if (s === 'upper' || s === 'half' || s === 'bust' || s === 'waist' || s === 'upper_body' || s === 'upper body' || s === '半身') { return 'upper'; }
  if (s === 'cowboy' || s === 'thigh' || s === 'knee' || s === 'cowboy_shot' || s === 'cowboy shot' || s === '七分' || s === '膝上') { return 'cowboy'; }
  if (s === 'full' || s === 'body' || s === 'full_body' || s === 'full body' || s === '全身') { return 'full'; }
  return '';
}

var NAI_FOOTWEAR_RE = /\b(?:barefoot|bare\s*feet|feet|foot|toes?|shoes?|boots?|heels?|high\s*heels?|stiletto|pumps?|loafers?|sneakers?|sandals?|slippers?|mary\s*janes?|footwear|ankle\s*socks?|anklet|toe\s*ring|geta|zori)\b/i;
var NAI_LOWER_BODY_RE = /\b(?:barefoot|bare\s*feet|feet|foot|toes?|shoes?|boots?|heels?|high\s*heels?|stiletto|pumps?|loafers?|sneakers?|sandals?|slippers?|mary\s*janes?|footwear|ankle\s*socks?|anklet|toe\s*ring|geta|zori|skirt|miniskirt|pleated\s*skirt|pencil\s*skirt|pants|jeans|shorts|hotpants|trousers|leggings|tights|pantyhose|stockings?|thighhighs?|kneehighs?|socks?|garter|zettai\s*ryouiki|panties|underwear|no\s*panties|no\s*underwear|bottomless|briefs|boxers|thong|pussy|vulva|vagina|clitoris|ass|butt|buttocks|anus|penis|cock|testicles|crotch|groin|cameltoe|bare\s*legs?|legs?|thighs?|thigh\s*gap|wide\s*hips?|hips?|pelvis|knees?|calves|ankles?|denier|back\s*slit|high-waist|waist\s*bow|petticoat)\b/i;
var NAI_UPPER_PULLBACK_RE = /\b(?:completely\s*nude|full\s*body)\b/i;
var NAI_TORSO_PULLBACK_RE = /\b(?:breasts?|boobs?|sideboob|underboob|cleavage|nipples?|areolae?|chest|torso|navel|belly|midriff|stomach|waist|back|bare\s*back|sleeves?|cuffs?|hem|pockets?|apron|bra|no\s*bra|bikini|swimsuit|bodysuit|leotard|corset|vest|gloves?|wrist|wristwatch|belt|bag|lanyard|emblem|crest|buttons?|tucked[- ]?in|form[- ]?fitting|completely\s*nude|nude|naked|unclothed|topless|no\s*clothes|no\s*underwear|exposed\s*skin)\b/i;
var NAI_HEAD_SHOULDER_KEEP_RE = /\b(?:collar|collarbone|bare\s*shoulders?|off[- ]?shoulder|strapless|neckerchief|choker|necklace|scarf|tie|bow\s*tie|necktie|ribbon|headdress|headband|hairband|hairpin|hair\s*ornament|hairclip|hat|beret|cap|hood|veil|tiara|crown|glasses|eyewear|eyepatch|earrings?|headphones?|mask|piercing|turtleneck|halterneck|cravat|ascot|shawl|lapel|shoulder\s*straps?|strap\s*slip|exposed\s*collarbone)\b/i;
var NAI_HEAD_UC_DROP_RE = /\b(?:bra|lingerie|swimsuit|bikini|apron|towel|gloves?|belt)\b/i;

function filterTagsForFraming(tags, framing, kind) {
  var arr = naiTagsToArray(tags);
  if (!arr.length || !framing || framing === 'full') { return arr; }
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var clean = naiStripWeight(arr[i]);
    if (!clean) { continue; }
    if (framing === 'cowboy') {
      if (NAI_FOOTWEAR_RE.test(clean)) { continue; }
    } else if (framing === 'upper') {
      if (NAI_LOWER_BODY_RE.test(clean)) { continue; }
      if (kind !== 'uc' && NAI_UPPER_PULLBACK_RE.test(clean)) { continue; }
    } else if (framing === 'head') {
      if (NAI_LOWER_BODY_RE.test(clean)) { continue; }
      if (kind === 'uc') {
        if (NAI_HEAD_UC_DROP_RE.test(clean)) { continue; }
      } else if (kind === 'trait') {
        if (NAI_TORSO_PULLBACK_RE.test(clean)) { continue; }
      } else {
        if (NAI_TORSO_PULLBACK_RE.test(clean) || !NAI_HEAD_SHOULDER_KEEP_RE.test(clean)) { continue; }
      }
    }
    out.push(arr[i]);
  }
  return out;
}

export function formatVisualIndexBlock(index) {
  if (!index || typeof index !== 'object') { return ''; }
  var chars = Array.isArray(index.chars) ? index.chars : [];
  var outfits = Array.isArray(index.outfits) ? index.outfits : [];
  if (!chars.length && !outfits.length) { return ''; }
  var lines = ['<kami_visual_index note="仅供直出 <image> 通过 |ref:ID 与 |outfit:ID 引用，固定外貌与衣服串由生图程序自动拼装并按 |frame: 裁剪">'];
  if (chars.length) {
    var charParts = chars.map(function (c) {
      var nm = naiTrim(c.name) || c.id;
      var al = Array.isArray(c.aliases) ? c.aliases.map(naiTrim).filter(Boolean).slice(0, 2) : [];
      var label = al.length ? (nm + '/' + al.join('/')) : nm;
      var curO = naiTrim(c.activeOutfitId);
      if (!curO && c.kind === 'fandom' && c.useDefaultOutfit) { curO = '__fandom_default__'; }
      var tagHint = (c.kind === 'fandom' && naiTrim(c.nameTag)) ? (', 同人:' + naiNormFandomTag(c.nameTag)) : '';
      return c.id + '(' + label + tagHint + (curO ? (', 当前衣柜:' + curO) : '') + ')';
    });
    lines.push('可用视觉角色（|ref:ID）：' + charParts.join('; '));
  }
  if (outfits.length) {
    var outfitParts = outfits.map(function (o) {
      return o.id + '(' + (naiTrim(o.name) || o.id) + ')';
    });
    lines.push('可用衣柜（|outfit:ID）：' + outfitParts.join('; '));
  }
  lines.push('</kami_visual_index>');
  return lines.join('\n');
}

function flattenVisualTraitsStructured(matched) {
  var slots = {};
  if (!matched || !matched.traits || typeof matched.traits !== 'object') {
    slots.extra = naiTagsToArray(matched && matched.base || '');
    return { slots: slots, prose: naiNormProseList(matched && matched.prose) };
  }
  for (var i = 0; i < NAI_TRAIT_ORDER.length; i++) {
    var k = NAI_TRAIT_ORDER[i];
    slots[k] = naiTagsToArray(matched.traits[k]);
  }
  var hasAny = Object.keys(slots).some(function (sk) { return slots[sk].length > 0; });
  if (!hasAny && matched.base) { slots.extra = naiTagsToArray(matched.base); }
  return { slots: slots, prose: naiNormProseList(matched.prose) };
}
/* ── 配图选项冲突清理共用词表 ──────────────────────────────────────
 * expression / pose / action / gaze 归角色，camera 归构图，
 * background / lighting 各自独立。只按完整标签匹配做词级替换，
 * 手写自然语言长句、角色特征、服装与权重原样保留。 */
function naiArtRe(parts) { return new RegExp('^(?:' + parts.join('|') + ')$', 'i'); }

function naiArtPickText(v) {
  if (Array.isArray(v)) {
    var arr = [];
    for (var i = 0; i < v.length; i++) {
      var one = naiArtPickText(v[i]);
      if (one) { arr.push(one); }
    }
    return arr.join(', ');
  }
  if (v && typeof v === 'object') {
    if (typeof v.tags === 'string') { return naiTrim(v.tags); }
    if (typeof v.text === 'string') { return naiTrim(v.text); }
    return '';
  }
  if (typeof v === 'string') { return naiTrim(v); }
  return typeof v === 'number' ? String(v) : '';
}

function naiArtPickFields(picks) {
  var p = picks && typeof picks === 'object' ? picks : {};
  return {
    expression: naiArtPickText(p.expression),
    pose: naiArtPickText(p.pose),
    action: naiArtPickText(p.action),
    gaze: naiArtPickText(p.gaze),
    camera: naiArtPickText(p.camera),
    lighting: naiArtPickText(p.lighting),
    background: naiArtPickText(p.background)
  };
}

var NAI_ART_EXPR_RE = naiArtRe([
  '(?:(?:slight|soft|gentle|wide|nervous|shy|playful|confident|forced|bright|warm|faint|small|happy|sad|angry|cheerful|smug|sleepy|awkward|innocent|evil|cold|calm|relaxed|determined|serious|sweet|bitter|dazed|blank|surprised|scared|worried|sultry|seductive|wicked|polite|serene|tired|crooked|lopsided|toothy|cheeky) )?(?:smile|smiling|smile with closed mouth|closed-mouth smile|open-mouth smile|smile with closed eyes|smile with shut eyes|closed-eye smile|grin|grinning|smirk|smirking|laugh|laughing|giggle|giggling|chuckle|chuckling|snicker|snickering)',
  '(?:[a-z-]+ ){0,2}(?:smile|smiling|grin|grinning|smirk|smirking|laugh|laughing|giggle|giggling|chuckle|chuckling|snicker|snickering|frown|frowning|pout|pouting|scowl|scowling|glare|glaring|sneer|blush|blushing)',
  '(?:[a-z-]+ ){0,2}expression',
  '(?:frown|frowning|pout|pouting|blush|blushing|flushed|flustered|embarrassed)',
  '(?:cry|crying|sobbing|tears|teary|teary eyes|watery eyes|tears in eyes|tearful)',
  '(?:angry|annoyed|mad|scowl|scowling|glare|glaring|grumpy|irritated|frustrated|enraged|rage)',
  '(?:happy|cheerful|joyful|delighted|excited|sad|depressed|melancholy|gloomy|unhappy|sorrowful|miserable)',
  '(?:surprised|shocked|astonished|stunned|amazed|speechless|scared|frightened|afraid|terrified|fearful|panicked)',
  '(?:worried|anxious|nervous|uneasy|apprehensive|troubled|confused|puzzled|bewildered|doubtful|skeptical|bored|bored expression|tired|sleepy|drowsy|yawning|yawn|exhausted)',
  '(?:wink|winking|one eye closed|one eye shut|expressionless|blank expression|neutral expression|deadpan|emotionless|stoic)',
  '(?:closed eyes|eyes closed|closed-eye|eyes shut|half-closed eyes|half closed eyes|half-lidded eyes|heavy eyelids|narrowed eyes|wide eyes|relaxed eyes|droopy eyes|squinting|squint|squinting eyes|sparkling eyes|glistening eyes|teary eyes|watery eyes|bright eyes|soft eyes|steady eyes|sharp eyes|focused eyes|sad eyes|melancholic eyes|worried eyes|empty eyes|vacant eyes)',
  '(?:raised eyebrows|raised eyebrow|eyebrows raised|eyebrow raised|furrowed brow|furrowed brows|furrowed eyebrows|slightly furrowed brows|deeply furrowed brows|knitted brows|knitted eyebrows|lowered eyebrows|drooping eyebrows|relaxed eyebrows|slightly lowered eyebrows|slightly raised eyebrows)',
  '(?:clenched teeth|gritted teeth|bared teeth|biting lip|biting lower lip|lip bite|parted lips|slightly parted lips|pouted lips|pouting lips|pursed lips|tight lips|trembling lips|quivering lips|lips parted|trembling chin|wavy mouth|small open mouth|slightly open mouth|open mouth|closed mouth|neutral mouth|relaxed mouth|downturned mouth|upturned mouth|upturned mouth corner|downturned mouth corner|firm closed mouth)',
  '(?:thoughtful|pensive|contemplative|reflective|playful|confident|confident expression|smug|proud|arrogant|determined|serious|stern|calm|relaxed|peaceful|serene|content|satisfied|amused|mischievous|teasing|flirty|seductive|alluring|dazed|entranced|dreamy|longing|yearning|jealous|disgusted|contempt|disdainful)',
  '(?:sweat drop|sweatdrop|sweatdrops|sweating|nervous sweat|heavy blush|flushed cheeks|puffed cheeks|flushed face|tense jaw|wrinkled nose|grimace|glistening tears|streaming tears|tears welling up|tsundere|yandere|tipsy|furious|shouting|sulking|manic|sneer|poker face|questioning expression)',
  '微笑|浅笑|苦笑|闭眼|大笑|生气|开心|难过|惊讶|害羞|羞涩|脸红|皱眉|眨眼|面无表情|哭泣|坏笑|冷笑|嘟嘴|瞪眼|开怀|沉思|不悦|愤怒|冷淡|俏皮|自信|困倦'
]);

var NAI_ART_GAZE_RE = naiArtRe([
  '(?:(?:slightly|softly|shyly|nervously|gently|directly|intently|quietly|calmly) )?looking (?:at|toward|towards) (?:the )?(?:viewer|camera|user|another|someone|each other|something|her|him|them|it|you)',
  '(?:(?:slightly|softly|shyly|nervously|gently|directly|intently|quietly|calmly) )?looking (?:up|down) at (?:the )?(?:viewer|camera|user)',
  '(?:(?:slightly|softly|shyly|nervously|gently|directly|intently|quietly|calmly) )?looking back at (?:the )?(?:viewer|camera)',
  '(?:(?:slightly|softly|shyly|nervously|gently|directly|intently|quietly|calmly) )?looking (?:away|aside|sideways|down|up|downward|upward|forward|ahead|afar|back|backward|behind|over (?:her |his |their |the )?shoulder|over-shoulder|to the side|to her side|to his side|into the distance|into the camera|into space|off-screen|off screen|out (?:of )?(?:the )?(?:window|frame))',
  'looking down and to the side', 'looking around', 'looking about',
  '(?:(?:slightly|softly|shyly|nervously|gently|directly|intently|quietly|calmly) )?looking back over (?:her |his |their |the )?shoulder',
  '(?:(?:slightly|softly|shyly|nervously|gently|directly|intently|quietly|calmly) )?looking at (?:her|his|their) (?:book|phone|hands|feet|food|drink|cup|letter|paper)',
  'looking at (?:the )?(?:viewer|camera) (?:over|from over) (?:her|his|their|the) shoulder',
  'look (?:at|toward|towards) (?:the )?(?:viewer|camera|user)',
  'look (?:away|aside|down|up|back|ahead|forward|afar)',
  '(?:(?:direct|side|sideways|quick|brief|shy|nervous|downward|upward|lowered|raised|fixed|distant|empty|furtive|sidelong|sneaking|covert|blank|unfocused|vacant|unwavering|restless|darting|fierce|piercing|lowered sideways|downward sidelong) )?(?:gaze|gazing|glance|glancing|stare|staring)',
  '(?:(?:side|sideways|quick|brief|shy|nervous|downward|upward|furtive|sidelong|sneaking|covert|lowered|downward sidelong) )?glance(?: (?:at|toward|towards) (?:the )?(?:viewer|camera))?',
  'glancing (?:at|toward|towards) (?:the )?(?:viewer|camera)',
  'glancing (?:back|away|aside|sideways|down|up|about|around|over (?:her |his |their |the )?shoulder)',
  'gazing (?:at|toward|towards) (?:the )?(?:viewer|camera|distance|sky|horizon)',
  'gazing (?:into (?:the )?distance|into space|upward|downward|away|back|far away|ahead|outside|afar)',
  'gazing (?:up|down) at (?:the )?(?:viewer|camera)',
  'gaze (?:at|toward|towards) (?:the )?(?:viewer|camera|distance|horizon)',
  'gaze (?:fixed|cast|lowered|raised|upward|downward|away|aside|ahead)',
  'staring (?:at (?:the )?(?:viewer|camera|distance|sky|horizon|her|him|them)|into (?:the )?distance|into space|away|down|up|back|blankly)',
  'stare (?:at (?:the )?(?:viewer|camera)|into (?:the )?distance|into space|away|down|up|back)',
  'glaring (?:at (?:the )?(?:viewer|camera))',
  'eye contact(?: with (?:the )?viewer)?', 'direct eye contact', 'making eye contact', 'avoiding eye contact',
  'eyes on (?:the )?viewer', 'eyes fixed on (?:the )?viewer', 'gaze fixed on (?:the )?viewer',
  'eyes looking (?:up|down|away|at viewer|at the viewer)',
  'averted (?:eyes|gaze)', 'averting (?:eyes|gaze)', 'downcast (?:eyes|gaze|look)',
  'lowered gaze', 'upturned gaze', 'raised gaze', 'direct gaze', 'fixed gaze', 'distant gaze', 'empty gaze',
  'lowered sideways gaze', 'faraway look', 'covert look', 'piercing gaze', 'unwavering gaze', 'unfocused gaze', 'restless gaze', 'vacant eyes', 'locked eyes', 'darting eyes',
  'sideways glance', 'side glance', 'glance sideways', 'downward sidelong glance',
  '看向镜头', '看着镜头', '直视镜头', '盯着镜头', '看向观众', '目视前方', '看向前方', '看向别处', '别开视线', '移开视线', '转移视线', '回避视线',
  '回眸', '回头望', '回头', '侧目', '斜视', '垂眸', '低眸', '凝视', '盯着', '眼神交流', '视线交汇', '目光交汇', '眼神交汇', '目光低垂'
]);

var NAI_ART_CLOSED_EYES_RE = naiArtRe(['closed eyes', 'eyes closed', 'eyes shut', 'eye closed', 'closed-eye', 'closed-eye smile']);
var NAI_ART_WINK_RE = naiArtRe(['wink', 'winking', 'one eye closed', 'one eye shut', 'one eye winking']);
var NAI_ART_FACING_RE = naiArtRe([
  'facing viewer', 'facing forward', 'facing away', 'facing sideways', 'profile', 'side profile', 'face profile',
  'front view', 'back view', 'side view', 'three-quarter view', 'three quarter view', 'straight-on',
  'from behind', 'from the back', 'from side', 'from the side', 'seen from behind', 'rear view', 'turned away', 'back focus', 'dorsal',
  'straight-on angle', 'side angle shot', 'head turned sideways', 'body turned sideways', 'turning sideways', 'turned sideways'
]);
var NAI_ART_REF_SHEET_RE = naiArtRe(['character reference sheet', 'reference sheet', 'character sheet', 'model sheet']);

var NAI_ART_POSTURE_RULES = [
  ['standing', /^(?:standing|upright|erect|contrapposto)(?: [a-z0-9-]+)*$/i],
  ['standing', /^(?:站立|站姿|站着)$/],
  ['sitting', /^(?:sitting|seated|sit|crossed legs|legs crossed|cross-legged|cross legged|legs crossed at knee|legs crossed at the knees?|wariza|formal sitting|hugging own knees|knees up|arms around legs|legs folded outward|legs stretched out|legs dangling|feet off ground|hands on lap|hands in lap|sitting on heels|legs folded under)(?: [a-z0-9-]+)*$/i],
  ['sitting', /^(?:坐姿|坐着|坐下|端坐)$/],
  ['lying', /^(?:lying|reclining|prone|supine|curled up|knees drawn up|propped on elbows|elbow on ground|legs bent up|feet crossed in air)(?: [a-z0-9-]+)*$/i],
  ['lying', /^(?:躺姿|躺着|躺下|平躺|侧躺)$/],
  ['kneeling', /^(?:kneeling|kneel|seiza|legs folded under|sitting on heels|knees on ground|knee on ground)(?: [a-z0-9-]+)*$|^on (?:one|her|his|their) knees?$/i],
  ['kneeling', /^(?:跪姿|跪着|跪下)$/],
  ['crouching', /^(?:crouching|squatting|crouched|squat|on all fours|knees bent|low posture)(?: [a-z0-9-]+)*$/i],
  ['crouching', /^(?:蹲姿|蹲着)$/],
  ['walking', /^(?:walking|strolling|striding|mid-stride|mid stride)(?: [a-z0-9-]+)*$/i],
  ['walking', /^(?:行走|走路|散步)$/],
  ['running', /^(?:running|sprinting|jogging|dashing|mid-run|mid run)(?: [a-z0-9-]+)*$/i],
  ['running', /^(?:奔跑|跑步|冲刺)$/],
  ['jumping', /^(?:jumping|leaping|hopping|mid-jump|mid jump|mid-air|midair)(?: [a-z0-9-]+)*$/i],
  ['jumping', /^(?:跳跃|跳起|腾空)$/],
  ['spinning', /^(?:spinning|twirling|turning around)(?: [a-z0-9-]+)*$/i],
  ['spinning', /^(?:旋身|转身|旋转)$/],
  ['leaning', /^leaning(?: [a-z0-9-]+)*$/i],
  ['leaning', /^(?:倚墙|靠着墙|靠着|斜靠)$/],
  ['swimming', /^swimming(?: [a-z0-9-]+)*$/i],
  ['flying', /^(?:flying|hovering|floating|soaring)(?: [a-z0-9-]+)*$/i],
  ['falling', /^falling(?: [a-z0-9-]+)*$/i],
  ['dancing', /^dancing(?: [a-z0-9-]+)*$/i],
  ['fighting', /^(?:fighting|combat stance|battle stance|ready stance)(?: [a-z0-9-]+)*$/i],
  ['neutral', /^(?:neutral pose|neutral posture|relaxed pose|relaxed posture|upright posture|upright torso|straight posture|arms at sides|arms by sides|arms by her side|arms by his side|arms by their side|arms rest at sides|arms relaxed|arms resting|hands at sides|shoulders back|standing relaxed|good posture)$/i],
  ['neutral', /^(?:自然站立|放松姿势|放松站姿)$/]
];

var NAI_ART_POSE_EXTRA_RE = naiArtRe([
  '(?:crossed arms|arms crossed|arms crossed over chest|arms crossed under chest|arms crossed in front of chest|arms behind back|arms behind her back|arms behind his back|arms behind their back|arms behind head|arms up|arms raised|arms raised above head|one arm raised|arm raised|outstretched arms|spread arms|open arms|hand on hip|hands on hips|hand on cheek|hand on chin|chin rest|chin resting on hand|hand in hair|adjusting hair|hand behind head|hand on chest|hands together|hands clasped|prayer hands|clenched fist|clenched hand|peace sign|v sign|salute|saluting|bowing|curtsy|waving|waving hand|open hand|reaching out|reaching for|pointing|pointing at|holding hands|hugging|embracing|selfie|taking a photo|taking photo|dynamic pose|motion blur|action pose|posed|posing|head tilt|tilted head|head down|head up|head turned|head turned to the side|head turned away|over shoulder|over the shoulder)',
  '(?:holding|carrying|wielding|gripping|grabbing|touching|stroking|patting|pulling|pushing|picking up|lifting|opening|closing|throwing|catching|drawing|sheathing) .+',
  '(?:reading|writing|eating|drinking|sleeping|dancing|singing|fighting|swimming|flying|falling|driving|riding|playing|cooking|cleaning|washing|working|studying|typing|texting|talking|speaking|smoking|painting|drawing|sketching|exercising|stretching|yoga|meditating|praying|thinking|daydreaming)(?: [a-z-]+)*',
  '站立|站姿|坐姿|坐着|跪姿|蹲姿|躺姿|躺着|俯卧|仰卧|行走|奔跑|跳跃|转身|旋身|抱臂|双臂交叉|叉腰|托腮|挥手|倚墙|靠着墙|伸懒腰|读书|看书|写字|吃东西|喝水|睡觉|跳舞|唱歌|战斗|游泳|飞行|持伞|撑伞|拿书|双手捧书|比耶|敬礼|回眸'
]);

var NAI_ART_CAMERA_FRAMING_RE = naiArtRe([
  'portrait', 'close-up', 'closeup', 'close up', 'extreme close-up', 'extreme closeup', 'face focus', 'eye focus',
  'upper body', 'upper-body', 'full body', 'full-body', 'fullshot', 'cowboy shot', 'medium shot', 'medium close-up',
  'wide shot', 'long shot', 'establishing shot', 'headshot', 'head shot', 'bust shot', 'full shot', 'feet in frame',
  'legs focus', 'feet focus', 'leg focus', 'close shot', 'tight shot', 'distant shot',
  '特写', '近景', '中景', '远景', '全景', '半身', '全身', '半身照', '全身照', '面部特写', '七分身'
]);
var NAI_ART_CAMERA_ANGLE_RE = naiArtRe([
  'from above', 'from below', 'high angle', 'low angle', 'high-angle shot', 'low-angle shot', 'dutch angle', 'dutch tilt',
  'tilted angle', 'tilted frame', 'overhead', "bird's eye view", 'birds eye view', "worm's eye view", 'worms eye view',
  'over the shoulder', 'over-the-shoulder', 'over-the-shoulder view', 'over the shoulder view', 'pov', 'point of view', 'eye level', 'eye-level shot', 'eye level shot', 'level camera',
  'downward camera angle', 'upward camera angle', 'slanted framing', 'foreshortening', 'fisheye', 'fisheye lens',
  '俯拍', '仰拍', '俯视', '仰视', '倾斜构图', '过肩镜头', '第一人称', '鱼眼', '鸟瞰'
]);
var NAI_ART_CAMERA_PLACEMENT_RE = naiArtRe([
  'centered', 'center', 'off-center', 'off center', 'rule of thirds', 'symmetrical composition', 'symmetry',
  'asymmetrical composition', 'negative space', 'centered composition', 'off-center composition', 'subject in center', 'subject to one side',
  '居中', '居中构图', '三分法构图', '对称构图', '留白'
]);
var NAI_ART_CAMERA_LENS_RE = naiArtRe([
  'depth of field', 'shallow depth of field', 'deep depth of field', 'shallow focus', 'deep focus', 'bokeh',
  'blurry background', 'blurred background', 'heavily blurred background', 'background blur', 'foreground blur',
  'wide angle', 'wide-angle lens', 'wide angle lens', 'ultra wide angle', 'extreme wide angle', 'telephoto', 'telephoto lens',
  'macro', 'tilt-shift', 'fisheye', 'fisheye lens', 'lens distortion', 'curved perspective', 'compressed perspective', 'exaggerated perspective',
  'wide field of view', 'sharp focus', 'soft focus', 'sharp subject', 'depth layering',
  '景深', '浅景深', '虚化', '广角', '长焦', '微距', '移轴'
]);
var NAI_ART_CAMERA_BACK_RE = naiArtRe([
  'from behind', 'from the back', 'back view', 'rear view', 'seen from behind', 'back focus', 'turned away', 'facing away'
]);

var NAI_ART_BACKGROUND_RE = naiArtRe([
  '(?:simple|solid|white|black|grey|gray|plain|detailed|complex|abstract|blurry|blurred|scenic|studio|dark|bright|colored|coloured) background',
  'bokeh', 'indoors', 'outdoors', 'interior', 'exterior', 'scenery', 'landscape background', 'studio', 'white studio',
  'photo studio', 'studio backdrop', 'simple backdrop', 'plain backdrop', 'character reference sheet', 'reference sheet',
  '白色背景', '纯色背景', '简单背景', '复杂背景', '室内', '室外', '影棚', '影棚背景', '风景背景', '虚化背景', '纯黑背景', '纯白背景'
]);
var NAI_ART_STUDIO_BG_RE = naiArtRe([
  '(?:simple|solid|white|grey|gray|plain|studio|colored|coloured) background',
  'white studio', 'studio', 'photo studio', 'studio backdrop', 'simple backdrop', 'plain backdrop',
  '白色背景', '纯色背景', '简单背景', '影棚', '影棚背景', '纯白背景'
]);
var NAI_ART_LIGHTING_RE = naiArtRe([
  '(?:soft|soft studio|studio|white studio|white|natural|warm|cool|cold|dim|bright|flat|dramatic|cinematic|moody|atmospheric|ambient|hard|harsh|diffused|dappled|volumetric|neon|golden|sunset|sunrise|morning|afternoon|evening|night|window|candle|candlelight|firelight|fire|moon|moonlight|sunlight|daylight|starlight|rim|back|side|top|under|overhead|indoor|outdoor|balanced|even|gentle|subtle|glow|glowing|colored|coloured|low-key|low key|high-key|high key|fluorescent|street|streetlight|lamp|lantern) (?:lighting|light|lights|glow|glowing|shadows?|illumination|backlight|backlighting|rim ?light|rim ?lighting|sunlight|moonlight|rays?)',
  '(?:soft|dramatic|cinematic|moody|atmospheric|volumetric|warm|cool|natural|studio|neon|rim|back|side|top|dim|bright|flat|hard|ambient) lighting',
  'lighting', 'backlighting', 'backlight', 'rim ?light(?:ing)?', 'chiaroscuro', 'volumetric lighting', 'volumetric light',
  'god rays', 'sunbeams?', 'overcast', 'moonlight', 'sunlight', 'daylight', 'starlight', 'candlelight', 'neon lights',
  'neon lighting', 'studio light', 'studio lights', 'soft light', 'soft lighting', 'atmospheric lighting', 'natural light',
  'natural lighting', 'warm light', 'cool light', 'dramatic light', 'moody lighting', 'cinematic lighting', 'film lighting',
  'key light', 'fill light', 'edge light', 'ambient light', 'window light', 'dappled sunlight', 'dappled light',
  'soft studio lighting', 'white studio lighting', 'studio lighting', 'rim lighting', 'dramatic lighting', 'cinematic lighting',
  'soft sunlight', 'soft shadows', 'harsh shadows', 'warm sunlight', 'cool light',
  '柔光', '棚拍光', '自然光', '暖光', '冷光', '暗光', '逆光', '侧光', '顶光', '月光', '灯光', '光照', '光影', '氛围光', '影棚光', '侧逆光', '柔光箱'
]);

var NAI_ART_POSTURE_CONFLICTS = {
  standing: ['sitting', 'lying', 'kneeling', 'crouching', 'walking', 'running', 'jumping', 'swimming', 'flying', 'falling'],
  sitting: ['standing', 'lying', 'kneeling', 'crouching', 'walking', 'running', 'jumping', 'spinning', 'swimming', 'flying', 'falling', 'dancing'],
  lying: ['standing', 'sitting', 'kneeling', 'crouching', 'walking', 'running', 'jumping', 'spinning', 'swimming', 'flying', 'falling', 'dancing', 'fighting'],
  kneeling: ['standing', 'sitting', 'lying', 'crouching', 'walking', 'running', 'jumping', 'spinning', 'swimming', 'flying', 'falling', 'dancing'],
  crouching: ['standing', 'sitting', 'lying', 'kneeling', 'walking', 'running', 'jumping', 'spinning', 'swimming', 'flying', 'falling', 'dancing'],
  walking: ['standing', 'sitting', 'lying', 'kneeling', 'crouching', 'running', 'jumping', 'spinning', 'leaning', 'swimming', 'flying', 'falling'],
  running: ['standing', 'sitting', 'lying', 'kneeling', 'crouching', 'walking', 'spinning', 'leaning', 'swimming', 'falling'],
  jumping: ['standing', 'sitting', 'lying', 'kneeling', 'crouching', 'walking', 'running', 'spinning', 'leaning', 'swimming'],
  spinning: ['sitting', 'lying', 'kneeling', 'crouching', 'walking', 'running', 'jumping', 'leaning', 'swimming'],
  leaning: ['walking', 'running', 'jumping', 'spinning', 'swimming', 'flying', 'falling'],
  swimming: ['standing', 'sitting', 'lying', 'kneeling', 'crouching', 'walking', 'running', 'jumping', 'spinning', 'leaning', 'flying', 'falling', 'dancing', 'fighting'],
  flying: ['standing', 'sitting', 'lying', 'kneeling', 'crouching', 'walking', 'running', 'jumping', 'leaning', 'spinning', 'swimming', 'dancing', 'fighting'],
  falling: ['standing', 'sitting', 'lying', 'kneeling', 'crouching', 'walking', 'running', 'jumping', 'leaning', 'spinning', 'swimming', 'dancing', 'fighting'],
  dancing: ['sitting', 'lying', 'kneeling', 'crouching', 'walking', 'running', 'leaning', 'spinning', 'swimming', 'flying', 'falling', 'fighting'],
  fighting: ['sitting', 'lying', 'swimming', 'flying', 'falling', 'dancing'],
  neutral: ['running', 'jumping', 'spinning', 'dancing', 'fighting', 'swimming', 'flying', 'falling']
};

function naiArtLeafTags(s, depth) {
  depth = depth || 0;
  var tags = naiTagsToArray(s), out = [];
  for (var i = 0; i < tags.length; i++) {
    var tag = tags[i];
    var m = tag.match(/^([+-]?(?:\d+\.?\d*|\.\d+)::)([\s\S]+)(::)$/) || tag.match(/^([{[])([\s\S]+)([}\]])$/);
    if (m && depth < 8 && /[,，]/.test(m[2])) {
      var inner = naiArtLeafTags(m[2], depth + 1);
      for (var j = 0; j < inner.length; j++) { out.push(inner[j]); }
    } else {
      out.push(tag);
    }
  }
  return out;
}
// 权重包住多项时逐项筛，保留外层权重及其余标签。
function naiArtFilterString(s, shouldDrop, removed, depth) {
  depth = depth || 0;
  var tags = naiTagsToArray(s), out = [];
  for (var i = 0; i < tags.length; i++) {
    var tag = tags[i];
    var m = tag.match(/^([+-]?(?:\d+\.?\d*|\.\d+)::)([\s\S]+)(::)$/) || tag.match(/^([{[])([\s\S]+)([}\]])$/);
    if (m && depth < 8 && /[,，]/.test(m[2])) {
      var inner = naiArtFilterString(m[2], shouldDrop, removed, depth + 1);
      if (inner) { out.push(m[1] + inner + m[3]); }
      continue;
    }
    if (shouldDrop(tag)) { if (removed) { removed.push(tag); } continue; }
    out.push(tag);
  }
  return out.join(', ');
}
function naiArtHasTag(text, re) {
  var tags = naiArtLeafTags(text);
  for (var i = 0; i < tags.length; i++) {
    var k = naiNormTagKey(tags[i]);
    if (k && re.test(k)) { return true; }
  }
  return false;
}
function naiArtHasGazeTerm(text) { return naiArtHasTag(text, NAI_ART_GAZE_RE) || naiArtHasTag(text, NAI_ART_CLOSED_EYES_RE); }
function naiArtPostureCats(k) {
  if (!k) { return []; }
  var candidates = [k];
  if (/ pose$/.test(k)) { candidates.push(k.replace(/ pose$/, '')); }
  var out = [];
  for (var i = 0; i < NAI_ART_POSTURE_RULES.length; i++) {
    var cat = NAI_ART_POSTURE_RULES[i][0], re = NAI_ART_POSTURE_RULES[i][1];
    for (var j = 0; j < candidates.length; j++) {
      if (re.test(candidates[j])) {
        if (out.indexOf(cat) < 0) { out.push(cat); }
        break;
      }
    }
  }
  return out;
}
function naiArtPostureCatsFromText(text) {
  var tags = naiArtLeafTags(text), out = [];
  for (var i = 0; i < tags.length; i++) {
    var cats = naiArtPostureCats(naiNormTagKey(tags[i]));
    for (var j = 0; j < cats.length; j++) {
      if (out.indexOf(cats[j]) < 0) { out.push(cats[j]); }
    }
  }
  return out;
}
function naiArtPostureConflicts(actionCats, poseCats) {
  for (var i = 0; i < actionCats.length; i++) {
    for (var j = 0; j < poseCats.length; j++) {
      var a = actionCats[i], p = poseCats[j];
      if (a === p) { continue; }
      var al = NAI_ART_POSTURE_CONFLICTS[a], pl = NAI_ART_POSTURE_CONFLICTS[p];
      if ((al && al.indexOf(p) >= 0) || (pl && pl.indexOf(a) >= 0)) { return true; }
    }
  }
  return false;
}
function naiArtIsNonStudioLight(text) {
  var s = String(text || '').toLowerCase();
  if (!s) { return false; }
  return /(?:^|[^a-z])(?:night|midnight|moon|moonlight|starlight|stars?|neon|sunset|sunrise|dusk|dawn|twilight|golden hour|afternoon|morning|sunlight|sunbeams?|daylight|candle|candlelight|firelight|street ?lights?|streetlight|lamps?|lanterns?|window light|outdoors?|overcast|storm|stormy|rain|rainy|snow|snowy|fog|foggy|mist|cloudy|dark|dim|low[- ]key|moody|backlight|backlit|rim ?lights?|rim ?lighting|volumetric|silhouette|eclipse|chiaroscuro|spotlight|stage lighting|caustic)(?:$|[^a-z])/.test(s);
}
function naiArtIsStudioBackground(text) {
  var s = String(text || '').toLowerCase();
  if (!s) { return false; }
  return /(?:^|[^a-z])(?:simple background|solid background|plain background|white background|studio backdrop|seamless backdrop|simple backdrop|plain backdrop|photo studio|white studio|studio|白色背景|纯色背景|简单背景|影棚)(?:$|[^a-z])/.test(s);
}
function naiArtCameraKinds(text) {
  var kinds = { framing: false, facing: false, angle: false, placement: false, lens: false, back: false };
  var tags = naiArtLeafTags(text);
  for (var i = 0; i < tags.length; i++) {
    var k = naiNormTagKey(tags[i]);
    if (!k) { continue; }
    if (NAI_ART_CAMERA_FRAMING_RE.test(k)) { kinds.framing = true; }
    if (NAI_ART_FACING_RE.test(k)) { kinds.facing = true; }
    if (NAI_ART_CAMERA_ANGLE_RE.test(k)) { kinds.angle = true; }
    if (NAI_ART_CAMERA_PLACEMENT_RE.test(k)) { kinds.placement = true; }
    if (NAI_ART_CAMERA_LENS_RE.test(k)) { kinds.lens = true; }
    if (NAI_ART_CAMERA_BACK_RE.test(k)) { kinds.back = true; }
  }
  return kinds;
}

// 图鉴复用正文取景结果，保留完整词串以便列出略去的标签或恢复手动编辑。
export function frameArchiveTags(raw, frame, person, original, cropped, picks) {
  var close = frame === 'avatar';
  var bust = frame === 'bust';
  if (!close && !bust && frame !== 'full' && frame !== 'scene') return {prompt:raw,removed:[]};
  var removed = [], hide = new Set(), keep = new Set();
  var traits = person && person.traits || {};
  var framing = close ? 'head' : bust ? 'upper' : 'full';
  function mark(set, tags) { naiTagsToArray(tags).forEach(function (t) { set.add(naiNormTagKey(t)); }); }
  ['gender','age','hairColor','hairStyle','eyes','face'].forEach(function (k) { mark(keep,traits[k]); });
  if (person) { mark(keep,person.nameTag); mark(keep,person.copyright); }
  if (cropped !== original) {
    mark(hide,original.prompt);
    naiTagsToArray(cropped.prompt).forEach(function (tag) { hide.delete(naiNormTagKey(tag)); });
  }
  var f = naiArtPickFields(picks);
  var hasExpr = !!f.expression, hasPose = !!f.pose, hasAction = !!f.action, hasGaze = !!f.gaze;
  var hasCamera = !!f.camera, hasLighting = !!f.lighting, hasBackground = !!f.background;
  var bodyPicked = hasPose || hasAction;
  var cameraKinds = hasCamera ? naiArtCameraKinds(f.camera) : null;
  var backCamera = !!(cameraKinds && cameraKinds.back);
  var pickHay = [f.expression, f.pose, f.action].join(', ');
  // 旧版选表情不接管视线；姿势/动作、显式视线、镜头背向或选项自带视线时才替换旧视线。
  var gazeReplaced = hasGaze || bodyPicked || backCamera || naiArtHasGazeTerm(pickHay);
  var facingReplaced = bodyPicked || backCamera;
  var nonStudioLight = hasLighting && naiArtIsNonStudioLight(f.lighting);
  var studioBg = hasBackground && naiArtIsStudioBackground(f.background);
  var refSheetClear = bodyPicked || hasBackground || hasCamera || (hasLighting && nonStudioLight);
  function skip(tag) {
    var k = naiNormTagKey(tag);
    if (!k) { return false; }
    // 发色、眼型、脸部特征等常驻设定永远优先保留，只替换额外的默认词。
    if (keep.has(k)) return false;
    // 仅替换旧的神态、姿势、视线、镜头与背景光照，保留眼型、发色等常驻设定。
    if (hasExpr && NAI_ART_EXPR_RE.test(k)) return true;
    if (bodyPicked) {
      if (naiArtPostureCats(k).length || NAI_ART_POSE_EXTRA_RE.test(k)) return true;
      if (facingReplaced && NAI_ART_FACING_RE.test(k)) return true;
    } else if (facingReplaced && NAI_ART_FACING_RE.test(k)) return true;
    if (gazeReplaced && NAI_ART_GAZE_RE.test(k)) return true;
    if (hasGaze && NAI_ART_CLOSED_EYES_RE.test(k)) return true;
    if (hasGaze && NAI_ART_CLOSED_EYES_RE.test(f.gaze) && NAI_ART_WINK_RE.test(k)) return true;
    if (hasCamera && (NAI_ART_CAMERA_FRAMING_RE.test(k) || NAI_ART_FACING_RE.test(k) || NAI_ART_CAMERA_ANGLE_RE.test(k) || NAI_ART_CAMERA_PLACEMENT_RE.test(k) || NAI_ART_CAMERA_LENS_RE.test(k))) return true;
    if (hasLighting || (hasBackground && !studioBg)) {
      if (NAI_ART_LIGHTING_RE.test(k)) return true;
    }
    if (hasBackground && NAI_ART_BACKGROUND_RE.test(k)) return true;
    if (nonStudioLight && NAI_ART_STUDIO_BG_RE.test(k)) return true;
    if (refSheetClear && NAI_ART_REF_SHEET_RE.test(k)) return true;
    if (/\b(?:full body|upper body|cowboy shot|portrait|close[ -]?up|wide shot|legs? focus|feet focus|face focus)\b|全身照|半身照|面部特写/.test(k)) return true;
    if (!close && !bust) return false;
    if (/\b(?:skin|complexion|freckles|tan|hair|eyes?|glasses|eyepatch|ears?|earrings?|piercings?|horns?|collar|choker|necklace|scarf|hat|hood|headwear|headband|mask|veil|makeup)\b|肤色|皮肤|眼镜|发饰|耳饰|项链|围巾|衣领/.test(k)) return false;
    if (hide.has(k) || !filterTagsForFraming([k],framing,'trait').length) return true;
    if (/鞋|袜|长裤|短裤|牛仔裤|短裙|百褶裙|赤脚/.test(k)) return true;
    if (!close) return false;
    if (/\b(?:standing|kneeling|sitting|walking|running|squatting|jumping|lying|pose|tail|wings?|height|tall|short stature|slim|petite|muscular|curvy|waist|hips?|breasts?|chest|abs|navel|midriff|belt|gloves?|bracelets?|wristwatch|handbag|backpack|sword|hands?|arms?|sleeves?|dress|gown)\b|站立|坐姿|跪姿|身高|身材|长裙|连衣裙|手套|腰带|翅膀|尾巴/.test(k)) return true;
    return false;
  }
  return {prompt:naiArtFilterString(raw, skip, removed), removed:removed};
}

// 把配图选项拆回生图请求的构图、角色、背景与光影四段；不改手写 look/detail，也不动正文提示词。
export function composeArtSelection(composition, picks) {
  var f = naiArtPickFields(picks);
  var hasExpr = !!f.expression, hasPose = !!f.pose, hasAction = !!f.action, hasGaze = !!f.gaze;
  var hasCamera = !!f.camera, hasLighting = !!f.lighting, hasBackground = !!f.background;
  var bodyPicked = hasPose || hasAction;
  var cameraKinds = hasCamera ? naiArtCameraKinds(f.camera) : { framing: false, facing: false, angle: false, placement: false, lens: false, back: false };
  var pickHay = [f.expression, f.pose, f.action].join(', ');
  var gazeReplaced = hasGaze || bodyPicked || cameraKinds.back || naiArtHasGazeTerm(pickHay);
  var nonStudioLight = hasLighting && naiArtIsNonStudioLight(f.lighting);
  var studioBg = hasBackground && naiArtIsStudioBackground(f.background);
  var compRaw = typeof composition === 'string' ? composition : naiArtPickText(composition);
  var dropped = [];
  var anyCompRule = hasExpr || bodyPicked || gazeReplaced || hasCamera || hasBackground || hasLighting;
  function dropCompTag(tag) {
    var k = naiNormTagKey(tag);
    if (!k) { return false; }
    if (hasExpr && NAI_ART_EXPR_RE.test(k)) return true;
    if (bodyPicked && (naiArtPostureCats(k).length > 0 || NAI_ART_FACING_RE.test(k))) return true;
    if (bodyPicked && NAI_ART_REF_SHEET_RE.test(k)) return true;
    if (gazeReplaced && NAI_ART_GAZE_RE.test(k)) return true;
    if (hasGaze && NAI_ART_CLOSED_EYES_RE.test(k)) return true;
    if (hasCamera) {
      if (cameraKinds.framing && NAI_ART_CAMERA_FRAMING_RE.test(k)) return true;
      if (cameraKinds.facing && NAI_ART_FACING_RE.test(k)) return true;
      if (cameraKinds.angle && NAI_ART_CAMERA_ANGLE_RE.test(k)) return true;
      if (cameraKinds.placement && NAI_ART_CAMERA_PLACEMENT_RE.test(k)) return true;
      if (cameraKinds.lens && NAI_ART_CAMERA_LENS_RE.test(k)) return true;
      if (cameraKinds.back && (NAI_ART_GAZE_RE.test(k) || /^(?:facing viewer|facing forward|front view)$/.test(k))) return true;
      if (NAI_ART_REF_SHEET_RE.test(k)) return true;
    }
    if (hasBackground) {
      if (NAI_ART_BACKGROUND_RE.test(k)) return true;
      if (NAI_ART_REF_SHEET_RE.test(k)) return true;
    }
    if (hasLighting || (hasBackground && !studioBg)) {
      if (NAI_ART_LIGHTING_RE.test(k)) return true;
    }
    if (hasLighting) {
      if (nonStudioLight && NAI_ART_STUDIO_BG_RE.test(k)) return true;
      if (nonStudioLight && NAI_ART_REF_SHEET_RE.test(k)) return true;
    }
    return false;
  }
  var cleanedComp = anyCompRule ? naiArtFilterString(compRaw, dropCompTag, dropped) : compRaw;
  var compositionOut = hasCamera ? naiDedupeJoin(cleanedComp, f.camera) : (dropped.length ? cleanedComp : compRaw);
  var exprOut = f.expression, poseOut = f.pose, actionOut = f.action, gazeOut = f.gaze;
  if (hasGaze) {
    var dropGaze = function (tag) {
      var key = naiNormTagKey(tag);
      return NAI_ART_GAZE_RE.test(key) || NAI_ART_CLOSED_EYES_RE.test(key);
    };
    exprOut = naiArtFilterString(exprOut, dropGaze);
    poseOut = naiArtFilterString(poseOut, dropGaze);
    actionOut = naiArtFilterString(actionOut, dropGaze);
    if (naiArtHasTag(f.gaze, NAI_ART_CLOSED_EYES_RE)) {
      exprOut = naiArtFilterString(exprOut, function (tag) { return NAI_ART_WINK_RE.test(naiNormTagKey(tag)); });
    }
  }
  if (hasAction) {
    var actionCats = naiArtPostureCatsFromText(actionOut);
    if (actionCats.length) {
      poseOut = naiArtFilterString(poseOut, function (tag) {
        var poseCats = naiArtPostureCats(naiNormTagKey(tag));
        return poseCats.length ? naiArtPostureConflicts(actionCats, poseCats) : false;
      });
    }
  }
  return {
    composition: compositionOut,
    character: naiDedupeJoin(exprOut, poseOut, actionOut, gazeOut),
    background: f.background,
    lighting: f.lighting
  };
}

function flattenOutfitRecord(rec, framing) {
  if (!rec) { return { pos: '', uc: '', slots: {}, prose: [] }; }
  if (typeof rec === 'string') { return { pos: naiTrim(rec), uc: '', slots: { extra: naiTagsToArray(rec) }, prose: [] }; }
  var collected = [], slots = {};
  var parts = rec.parts && typeof rec.parts === 'object' ? rec.parts : null;
  if (parts) {
    for (var i = 0; i < NAI_OUTFIT_ORDER.length; i++) {
      var k = NAI_OUTFIT_ORDER[i];
      var arr = naiTagsToArray(parts[k]);
      slots[k] = arr;
      for (var j = 0; j < arr.length; j++) { collected.push(arr[j]); }
    }
  } else if (rec.tags) {
    collected = naiTagsToArray(rec.tags);
    slots.extra = collected.slice();
  }
  return { pos: naiDedupeJoin(collected), uc: naiDedupeJoin(filterTagsForFraming(rec.uc || [], framing, 'uc')), slots: slots, prose: naiNormProseList(rec.prose) };
}
function resolveSharedOutfit(outfitIdOrName, visualOutfits, matched, framing) {
  if (!outfitIdOrName) { return null; }
  if (visualOutfits && visualOutfits[outfitIdOrName]) {
    var hit = flattenOutfitRecord(visualOutfits[outfitIdOrName], framing);
    hit.resolvedId = outfitIdOrName;
    return hit;
  }
  if (visualOutfits) {
    var keys = Object.keys(visualOutfits);
    var target = naiTrim(outfitIdOrName).toLowerCase();
    for (var i = 0; i < keys.length; i++) {
      var o = visualOutfits[keys[i]];
      if (o && typeof o === 'object' && naiTrim(o.name).toLowerCase() === target) {
        var named = flattenOutfitRecord(o, framing);
        named.resolvedId = keys[i];
        return named;
      }
    }
  }
  if (matched && matched.outfits && matched.outfits[outfitIdOrName]) {
    var own = flattenOutfitRecord(matched.outfits[outfitIdOrName], framing);
    own.resolvedId = outfitIdOrName;
    return own;
  }
  return null;
}
function applyOutfitOverride(outfitPos, override, extraRemove, extraAdd) {
  var base = naiTagsToArray(outfitPos);
  var remArr = [];
  if (override && typeof override === 'object') { remArr = remArr.concat(naiTagsToArray(override.remove)); }
  if (extraRemove) { remArr = remArr.concat(naiTagsToArray(extraRemove)); }
  var removeSet = Object.create(null);
  for (var i = 0; i < remArr.length; i++) {
    var rk = naiNormTagKey(remArr[i]);
    if (rk) { removeSet[rk] = 1; }
  }
  var filtered = [];
  for (var j = 0; j < base.length; j++) {
    if (!removeSet[naiNormTagKey(base[j])]) { filtered.push(base[j]); }
  }
  var addOv = override && typeof override === 'object' ? override.add : [];
  return naiDedupeJoin(filtered, addOv || [], extraAdd || []);
}

function stripOverriddenUc(ucStr, addedSources) {
  var ucArr = naiTagsToArray(ucStr);
  if (!ucArr.length) { return ''; }
  var addedKeys = Object.create(null);
  if (Array.isArray(addedSources)) {
    for (var i = 0; i < addedSources.length; i++) {
      var arr = naiTagsToArray(addedSources[i]);
      for (var j = 0; j < arr.length; j++) {
        var nk = naiNormTagKey(arr[j]);
        if (nk) { addedKeys[nk] = 1; }
      }
    }
  }
  var kept = [];
  for (var k = 0; k < ucArr.length; k++) {
    if (!addedKeys[naiNormTagKey(ucArr[k])]) { kept.push(ucArr[k]); }
  }
  return kept.join(', ');
}

function resolveEffectiveOverride(entry, matched, explicitOutfit) {
  if (entry && entry._frozenOverride && typeof entry._frozenOverride === 'object') {
    return entry._frozenOverride;
  }
  if (explicitOutfit) {
    if (explicitOutfit === '__fandom_default__' || explicitOutfit === '__none__') { return null; }
    if (explicitOutfit !== naiTrim(matched && matched.activeOutfitId)) { return null; }
  }
  return (matched && matched.outfitOverride) || null;
}

function pruneTraitsForViewport(slots, vp) {
  var out = [];
  for (var i = 0; i < NAI_TRAIT_ORDER.length; i++) {
    var k = NAI_TRAIT_ORDER[i];
    if (vp && vp.framing === 'head' && k === 'body') { continue; }
    if (vp && vp.crop === 'lower_closeup' && (k === 'hairColor' || k === 'hairStyle' || k === 'eyes' || k === 'face')) { continue; }
    if (vp && vp.crop === 'hand_closeup' && (k === 'hairColor' || k === 'hairStyle' || k === 'eyes' || k === 'face')) { continue; }
    if (vp && vp.backOnly && (k === 'eyes' || k === 'face')) { continue; }
    var arr = slots[k] || [];
    for (var j = 0; j < arr.length; j++) { out.push(arr[j]); }
  }
  return naiDedupeJoin(filterTagsForFraming(out, vp && vp.framing, 'trait'));
}

function pruneOutfitSlotsForViewport(slots, vp, isMale) {
  if (!slots || typeof slots !== 'object') { return ''; }
  var out = [];
  for (var i = 0; i < NAI_OUTFIT_ORDER.length; i++) {
    var k = NAI_OUTFIT_ORDER[i];
    if (vp && vp.framing === 'cowboy' && k === 'footwear') { continue; }
    if (vp && vp.framing === 'upper' && k === 'bottom') { continue; }
    if (vp && vp.framing === 'head' && k === 'dress') { continue; }
    if (vp && (vp.crop === 'face_closeup' || vp.crop === 'portrait_bust') && (k === 'bottom' || k === 'legwear' || k === 'footwear')) { continue; }
    if (vp && vp.crop === 'upper_body' && (k === 'legwear' || k === 'footwear')) { continue; }
    if (vp && vp.crop === 'lower_closeup' && (k === 'top' || k === 'outer')) { continue; }
    if (vp && vp.crop === 'hand_closeup' && (k === 'bottom' || k === 'legwear' || k === 'footwear')) { continue; }
    var arr = slots[k] || [];
    for (var j = 0; j < arr.length; j++) {
      var tk = naiNormTagKey(arr[j]);
      if (isMale && NAI_FEMALE_ONLY_ANATOMY_KEYS[tk]) { continue; }
      if (vp && (vp.crop === 'face_closeup' || vp.crop === 'portrait_bust' || vp.crop === 'upper_body' || vp.crop === 'hand_closeup') && NAI_OFFSCREEN_LOWER_KEYS[tk]) { continue; }
      if (vp && (vp.crop === 'face_closeup' || vp.crop === 'portrait_bust' || vp.crop === 'hand_closeup') && NAI_OFFSCREEN_FACE_CLOSEUP_KEYS[tk]) { continue; }
      if (vp && vp.backOnly && NAI_OFFSCREEN_BACK_KEYS[tk]) { continue; }
      out.push(arr[j]);
    }
  }
  return naiDedupeJoin(filterTagsForFraming(out, vp && vp.framing, 'outfit'));
}

function buildCharPromptWithWardrobe(entry, visualChars, visualOutfits, useWardrobe, sceneText, family) {
  var dynPrompt = naiTrim(entry.prompt || entry.pose || '');
  var dynUc = naiTrim(entry.uc || entry.negative || '');
  var addTags = Array.isArray(entry.add) ? entry.add : naiTagsToArray(entry.add);
  var removeTags = Array.isArray(entry.remove) ? entry.remove : naiTagsToArray(entry.remove);
  var framing = normalizeCharFraming(entry.framing || entry.frame || entry.crop);
  var vp = resolveViewportProfile(sceneText || '', dynPrompt, framing);
  var allowNegWeights = family !== 'v3';
  var matched = useWardrobe ? matchVisualChar(entry, visualChars) : null;
  if (!matched) {
    dynPrompt = naiNormUnderscoreTags(dynPrompt);
    var soloExp = detectCharExposureState({
      effectiveOutfitId: entry.outfit || '',
      fullClothingPos: [naiTagsToArray(addTags).join(', '), dynPrompt].join(', '),
      genderHay: (sceneText || '') + ' ' + dynPrompt
    });
    var soloPosParts = [dynPrompt];
    var soloUcParts = [dynUc];
    var soloSuppress = [];
    if (vp.crop === 'face_closeup' || vp.crop === 'portrait_bust') {
      if (soloExp.upperBare) {
        soloPosParts.push(soloExp.fullNude ? '1.5::completely nude::, 1.4::no clothes::' : '1.45::topless::, 1.35::no top::');
        soloPosParts.push('1.45::bare shoulders::, 1.35::bare neck::, 1.35::collarbone::, 1.3::bare upper chest::, 1.2::bare skin::' + (soloExp.isMale ? ', bare chest' : ''));
        if (!/naked from the shoulders up/i.test(dynPrompt)) {
          soloPosParts.push(soloExp.fullNude
            ? '1.35::completely naked from the shoulders up with bare neck, bare shoulders, collarbone, and bare upper chest, wearing no collar, straps, or clothes::'
            : '1.3::topless with bare neck, bare shoulders, collarbone, and bare upper chest, wearing no top, collar, or straps::');
        }
        soloSuppress = filterSuppressionAgainstPositive(NAI_UPPER_SUPPRESS_LIST, [dynPrompt, naiTagsToArray(addTags).join(', '), sceneText || '']);
      }
    } else if (vp.crop === 'upper_body' && soloExp.upperBare) {
      soloPosParts.push(soloExp.fullNude ? '1.5::completely nude::, 1.4::no clothes::' : '1.45::topless::');
      soloPosParts.push('1.4::bare shoulders::, 1.35::collarbone::, ' + (soloExp.isMale ? '1.35::bare chest::' : '1.35::bare breasts::, 1.3::nipples::'));
      soloPosParts.push(soloExp.fullNude
        ? '1.3::completely naked upper body with bare shoulders, collarbone, and unobstructed bare skin, wearing no clothes, shirt, collar, or straps::'
        : '1.3::topless upper body with bare shoulders, collarbone, and unobstructed bare skin, wearing no top, shirt, collar, or straps::');
      soloSuppress = filterSuppressionAgainstPositive(NAI_UPPER_SUPPRESS_LIST, [dynPrompt, naiTagsToArray(addTags).join(', '), sceneText || '']);
    }
    if (soloSuppress.length) {
      soloUcParts.push(soloSuppress.join(', '));
      if (allowNegWeights) { soloPosParts.push('-1.8::' + soloSuppress.slice(0, 12).join(', ') + '::'); }
    }
    return {
      prompt: sanitizeNaiWeightSyntax(naiJoinAtoms(soloPosParts)),
      uc: sanitizeNaiWeightSyntax(naiDedupeJoin(soloUcParts)),
      center: entry.center && typeof entry.center.x === 'number' ? entry.center : { x: 0.5, y: 0.5 },
      _meta: { vp: vp, exp: soloExp, suppress: soloSuppress, positiveText: [dynPrompt, naiTagsToArray(addTags).join(', ')].join(', ') }
    };
  }
  var outfitPos = '';
  var outfitUc = '';
  var outfitProse = [];
  var fullClothingPosForExp = '';
  var effectiveOutfitId = '';
  var rawNameTag = naiTrim(matched.nameTag || '');
  var rawCopyright = naiTrim(matched.copyright || '');
  var isFandom = matched.kind === 'fandom' || !!rawCopyright || (!!rawNameTag && /\([^)]+\)/.test(rawNameTag));
  var explicitOutfit = naiTrim(entry.outfit);
  var effOv = resolveEffectiveOverride(entry, matched, explicitOutfit);
  if (effOv && framing && framing !== 'full') {
    effOv = {
      add: filterTagsForFraming(effOv.add, framing, 'outfit'),
      remove: Array.isArray(effOv.remove) ? effOv.remove.slice() : []
    };
  }
  var traitStruct = flattenVisualTraitsStructured(matched);
  var traitStr = pruneTraitsForViewport(traitStruct.slots, vp);
  var headTag = isFandom ? naiDedupeJoin(naiNormFandomTag(rawNameTag), naiNormFandomTag(rawCopyright)) : rawNameTag;
  var defaultUcStr = Array.isArray(matched.defaultUc) ? naiDedupeJoin(matched.defaultUc) : naiTrim(matched.defaultUc || '');
  var genderHay = [naiTagsToArray(traitStruct.slots.gender).join(', '), headTag, dynPrompt, sceneText || ''].join(', ');
  var isMaleChar = naiDetectIsMale(genderHay);

  if (explicitOutfit === '__fandom_default__') {
    outfitPos = applyOutfitOverride('', null, removeTags, addTags);
    fullClothingPosForExp = outfitPos;
    outfitUc = '';
    effectiveOutfitId = '__fandom_default__';
  } else if (explicitOutfit === '__none__' || (explicitOutfit === '' && addTags.length > 0)) {
    /* 3 键简化约定：explicitOutfit === '__none__' 或 (outfit === '' 且给出了 add) 表示不继承衣柜，纯用 add 临时服装 */
    outfitPos = applyOutfitOverride('', null, removeTags, addTags);
    fullClothingPosForExp = outfitPos;
    outfitUc = '';
  } else {
    var targetOutfitId = explicitOutfit || (!(isFandom && matched.useDefaultOutfit) ? matched.activeOutfitId : '');
    var resolved = targetOutfitId ? resolveSharedOutfit(targetOutfitId, visualOutfits, matched, framing) : null;
    if (resolved) {
      effectiveOutfitId = resolved.resolvedId || targetOutfitId;
      fullClothingPosForExp = applyOutfitOverride(resolved.pos, effOv, removeTags, addTags);
      var prunedPos = pruneOutfitSlotsForViewport(resolved.slots, vp, isMaleChar);
      outfitPos = applyOutfitOverride(prunedPos, effOv, removeTags, addTags);
      outfitProse = naiFilterProseByRemove(resolved.prose, effOv, removeTags);
      outfitUc = stripOverriddenUc(resolved.uc, [addTags, effOv && effOv.add]);
    } else if (explicitOutfit && /[,\s]/.test(explicitOutfit) && explicitOutfit.indexOf('builtin-') !== 0) {
      outfitPos = applyOutfitOverride(filterTagsForFraming(explicitOutfit, framing, 'outfit'), null, removeTags, addTags);
      fullClothingPosForExp = outfitPos;
    } else if (addTags.length > 0) {
      outfitPos = applyOutfitOverride('', null, removeTags, addTags);
      fullClothingPosForExp = outfitPos;
    }
  }

  var charProseArr = naiFilterProseByViewport(traitStruct.prose, vp).map(naiFormatProseSegment).filter(Boolean);
  var outfitProseArr = naiFilterProseByViewport(outfitProse, vp).map(naiFormatProseSegment).filter(Boolean);

  /* Stage 2: 视口 × 裸露状态自洽护栏（含同人非原作常服防穿衣先验） */
  var expState = detectCharExposureState({
    effectiveOutfitId: effectiveOutfitId,
    fullClothingPos: [fullClothingPosForExp, outfitProse.map(function (p) { return p.enabled !== false ? p.text : ''; }).join(', '), dynPrompt].join(', '),
    genderHay: genderHay
  });
  var guardTags = [];
  var guardProse = [];
  var suppressRaw = [];
  var hasUserProseLock = outfitProseArr.concat(charProseArr).some(function (s) {
    return /naked from the shoulders up|wearing no (?:garments|clothes|collar|top)/i.test(s);
  });

  if (vp.crop === 'face_closeup' || vp.crop === 'portrait_bust') {
    if (expState.upperBare) {
      guardTags.push(expState.fullNude ? '1.5::completely nude::' : '1.45::topless::');
      guardTags.push(expState.fullNude ? '1.4::no clothes::' : '1.35::no top::');
      guardTags.push('1.45::bare shoulders::', '1.35::bare neck::', '1.35::collarbone::', '1.3::bare upper chest::', '1.2::bare skin::');
      if (expState.isMale) { guardTags.push('bare chest'); }
      if (!hasUserProseLock) {
        guardProse.push(expState.fullNude
          ? '1.35::completely naked from the shoulders up with bare neck, bare shoulders, collarbone, and bare upper chest, wearing no collar, straps, or clothes::'
          : '1.3::topless with bare neck, bare shoulders, collarbone, and bare upper chest, wearing no top, collar, or straps::');
      }
      if (isFandom && effectiveOutfitId !== '__fandom_default__') { suppressRaw.push('official outfit'); }
      suppressRaw = suppressRaw.concat(NAI_UPPER_SUPPRESS_LIST);
    }
  } else if (vp.crop === 'upper_body') {
    if (expState.upperBare) {
      guardTags.push(expState.fullNude ? '1.5::completely nude::' : '1.45::topless::');
      if (expState.fullNude) { guardTags.push('1.4::no clothes::'); }
      guardTags.push('1.4::bare shoulders::', '1.35::collarbone::');
      if (expState.isMale) { guardTags.push('1.35::bare chest::'); }
      else { guardTags.push('1.35::bare breasts::', '1.3::nipples::'); }
      if (!hasUserProseLock) {
        guardProse.push(expState.fullNude
          ? '1.3::completely naked upper body with bare shoulders, collarbone, and unobstructed bare skin, wearing no clothes, shirt, collar, or straps::'
          : '1.3::topless upper body with bare shoulders, collarbone, and unobstructed bare skin, wearing no top, shirt, collar, or straps::');
      }
      if (isFandom && effectiveOutfitId !== '__fandom_default__') { suppressRaw.push('official outfit'); }
      suppressRaw = suppressRaw.concat(NAI_UPPER_SUPPRESS_LIST);
    }
  } else if (vp.crop === 'lower_closeup') {
    if (expState.lowerBare) {
      guardTags.push('1.45::bottomless::', '1.4::no panties::', '1.3::bare legs::');
      guardProse.push('1.3::completely bare lower body wearing no skirt, pants, shorts, or panties::');
      suppressRaw = suppressRaw.concat(NAI_LOWER_SUPPRESS_LIST);
    }
    if (expState.feetBare) {
      guardTags.push('1.4::barefoot::', '1.3::bare feet::');
      suppressRaw = suppressRaw.concat(NAI_FEET_SUPPRESS_LIST);
    }
  }
  if (vp.backOnly && expState.backBare && vp.crop !== 'lower_closeup' && vp.crop !== 'hand_closeup') {
    guardTags.push('1.45::bare back::', '1.35::bare shoulders::');
    if (expState.fullNude) {
      guardProse.push('1.3::completely bare back and bare shoulders with no fabric, straps, or clothing covering the back::');
      suppressRaw = suppressRaw.concat(NAI_BACK_SUPPRESS_LIST);
    }
  }

  var posSources = [headTag, traitStr, charProseArr.join(', '), outfitPos, outfitProseArr.join(', '), dynPrompt, sceneText || ''];
  if (outfitUc) {
    outfitUc = filterSuppressionAgainstPositive(naiTagsToArray(outfitUc), posSources).join(', ');
  }
  var fandomOutfitUc = '';
  if (isFandom && effectiveOutfitId !== '__fandom_default__' && !expState.upperBare && !!naiTrim(outfitPos)) {
    var posCanonHay = posSources.map(naiPositiveTagsExcludeNegPhrases).join(' , ');
    if (!naiHasAnyPhrase(posCanonHay, ['official outfit', 'default outfit', 'canon outfit'])) {
      fandomOutfitUc = 'official outfit';
    }
  }
  var suppressClean = suppressRaw.length ? filterSuppressionAgainstPositive(suppressRaw, posSources) : [];
  var negWeightTail = '';
  if (suppressClean.length && allowNegWeights) {
    var nwVal = (isFandom && effectiveOutfitId !== '__fandom_default__') ? '-2.0' : '-1.8';
    negWeightTail = nwVal + '::' + suppressClean.slice(0, 12).join(', ') + '::';
  }
  var baseTagsCombined = naiDedupeJoin(headTag, traitStr);
  var clothTagsCombined = naiDedupeJoin(outfitPos, guardTags);
  var finalPrompt = naiJoinAtoms(
    baseTagsCombined,
    charProseArr,
    clothTagsCombined,
    outfitProseArr,
    guardProse,
    dynPrompt,
    negWeightTail
  );
  var finalUc = naiDedupeJoin(defaultUcStr, outfitUc, fandomOutfitUc, suppressClean, dynUc);
  return {
    prompt: sanitizeNaiWeightSyntax(finalPrompt),
    uc: sanitizeNaiWeightSyntax(finalUc),
    center: entry.center && typeof entry.center.x === 'number' ? entry.center : { x: 0.5, y: 0.5 },
    _meta: { vp: vp, exp: expState, suppress: suppressClean, positiveText: [headTag, traitStr, charProseArr.join(', '), outfitPos, outfitProseArr.join(', '), dynPrompt].join(', ') }
  };
}

export function archiveShotUc(frame, positive) {
  var frames = {
    avatar:'full body, cowboy shot, wide shot, distant view, tiny face, cropped head, face out of frame, faceless, back view, feet',
    bust:'full body, extreme close-up, wide shot, distant view, cropped head, face out of frame, feet',
    full:'portrait, close-up, upper body, cowboy shot, cropped, cropped head, cropped legs, feet out of frame, out of frame',
    scene:'extreme close-up, character sheet, reference sheet, isolated character, empty scene, no humans'
  };
  if (!Object.hasOwn(frames,frame)) return '';
  return stripOverriddenUc('crowd, multiple views, text, watermark, '+frames[frame],positive);
}

export function archiveCharacterCaption(entry, character, outfits) {
  return buildCharPromptWithWardrobe(entry,{[entry.ref]:character},outfits,true);
}

export function composeNaiPrompt(opts) {
  opts = opts || {};
  var parsed = opts.parsed || { scene: '', negative: '', characters: [] };
  var gp = opts.globalPrompts || {};
  var ap = opts.artistPreset || {};
  var useWardrobe = opts.useWardrobe !== false;
  var visualChars = opts.visualChars || null;
  var visualOutfits = opts.visualOutfits || null;
  var family = opts.model ? inferNaiModelFamily(opts.model) : 'v5';

  var charMetas = [];
  var charCaptions = [];
  var rawChars = Array.isArray(parsed.characters) ? parsed.characters : [];
  for (var i = 0; i < rawChars.length; i++) {
    var built = buildCharPromptWithWardrobe(rawChars[i], visualChars, visualOutfits, useWardrobe, parsed.scene || '', family);
    if (built.prompt) {
      charMetas.push(built._meta);
      charCaptions.push({ prompt: built.prompt, uc: built.uc, center: built.center });
    }
  }

  /* 全员均处于受限近景且同一裸露状态时，同步增强全局 base/negative（防多人穿衣场景误污染） */
  var sceneWithAnchor = parsed.scene || '';
  var extraGlobalNeg = '';
  if (charMetas.length > 0) {
    var allRestrictedUpperBare = charMetas.every(function (m) {
      return m && (m.vp.crop === 'face_closeup' || m.vp.crop === 'portrait_bust' || m.vp.crop === 'upper_body') && m.exp.upperBare;
    });
    var allFullNude = charMetas.every(function (m) { return m && m.exp.fullNude; });
    var allLowerBare = charMetas.every(function (m) { return m && m.vp.crop === 'lower_closeup' && m.exp.lowerBare; });
    var allPosSources = [parsed.scene || ''].concat(charMetas.map(function (m) { return (m && m.positiveText) || ''; }));
    if (allRestrictedUpperBare) {
      var posSc = naiStripNegWeightedBlocks(sceneWithAnchor).toLowerCase();
      var anchors = [];
      if (allFullNude && !naiHasAnyPhrase(posSc, ['nude', 'naked', 'completely nude', 'no clothes'])) {
        anchors.push('nude', 'no clothes');
      }
      if (!naiHasAnyPhrase(posSc, ['bare shoulders'])) { anchors.push('bare shoulders'); }
      if (anchors.length) { sceneWithAnchor = naiCombine(sceneWithAnchor, anchors.join(', ')); }
      var globalUpperSup = filterSuppressionAgainstPositive(NAI_UPPER_SUPPRESS_LIST, allPosSources);
      if (globalUpperSup.length) { extraGlobalNeg = globalUpperSup.join(', '); }
    } else if (allLowerBare) {
      var globalLowerSup = filterSuppressionAgainstPositive(NAI_LOWER_SUPPRESS_LIST, allPosSources);
      if (globalLowerSup.length) { extraGlobalNeg = globalLowerSup.join(', '); }
    }
  }

  var baseCaption = sanitizeNaiWeightSyntax(naiJoinAtoms(
    gp.prefix || '',
    ap.positive || '',
    sceneWithAnchor,
    parsed.background || '',
    parsed.lighting || '',
    parsed.composition || '',
    ap.positiveSuffix || '',
    gp.suffix || ''
  ));
  var negativeCaption = sanitizeNaiWeightSyntax(naiDedupeJoin(
    gp.negative || '',
    ap.negative || '',
    parsed.negative || '',
    extraGlobalNeg
  ));
  var useCoords = charCaptions.some(function (c) { return c.center.x !== 0.5 || c.center.y !== 0.5; });
  return {
    baseCaption: baseCaption,
    negativeCaption: negativeCaption,
    charCaptions: charCaptions,
    useCoords: useCoords,
    sizeHint: parsed.sizeHint || '',
    presetHint: parsed.presetHint || ''
  };
}

function calculateSkipCfgAboveSigma(w, h, modelId) {
  var fam = inferNaiModelFamily(modelId);
  var base = fam === 'v4.5' ? 58 : 19;
  var ratio = Math.sqrt((w * h) / (832 * 1216));
  return Number((base * ratio).toFixed(4));
}

export function buildNaiGeneratePayload(opts) {
  var model = naiTrim(opts.model) || 'nai-diffusion-4-5-full';
  var family = inferNaiModelFamily(model);
  var medium = isV5MediumModel(model);
  var composed = opts.composed || { baseCaption: '', negativeCaption: '', charCaptions: [], useCoords: false };
  var sp = mergeSamplingParams(opts.globalSampling, opts.presetSampling, family);
  var w = opts.width || 832;
  var h = opts.height || 1216;
  var seed = (typeof sp.seed === 'number' && sp.seed >= 0) ? Math.floor(sp.seed) : Math.floor(Math.random() * 4294967295);

  var vibes = [];
  if (opts.vibesEnabled !== false && Array.isArray(opts.vibes)) {
    for (var i = 0; i < opts.vibes.length; i++) {
      var vb = opts.vibes[i];
      if (vb && vb.enabled !== false && naiTrim(vb.tensor)) { vibes.push(vb); }
      if (vibes.length >= 6) { break; }
    }
  }

  if (family === 'v3') {
    var mergedPos = naiCombine(composed.baseCaption, (composed.charCaptions || []).map(function (c) { return c.prompt; }).join(', '));
    var mergedNeg = naiCombine(composed.negativeCaption, (composed.charCaptions || []).map(function (c) { return c.uc; }).join(', '));
    var v3Params = {
      params_version: 3,
      width: w,
      height: h,
      scale: sp.scale,
      sampler: sp.sampler,
      steps: sp.steps,
      n_samples: 1,
      ucPreset: sp.ucPreset || 0,
      qualityToggle: !!sp.qualityToggle,
      sm: !!sp.smea,
      sm_dyn: !!sp.smeaDyn,
      dynamic_thresholding: !!sp.decrisper,
      cfg_rescale: sp.cfgRescale,
      noise_schedule: sp.noiseSchedule,
      seed: seed,
      negative_prompt: mergedNeg
    };
    if (vibes.length) {
      v3Params.reference_image_multiple = vibes.map(function (v) { return v.tensor; });
      v3Params.reference_information_extracted_multiple = vibes.map(function (v) { return v.info; });
      v3Params.reference_strength_multiple = vibes.map(function (v) { return v.strength; });
    }
    return { input: mergedPos, model: model, action: 'generate', parameters: v3Params };
  }

  var charPrompts = (composed.charCaptions || []).map(function (c) {
    var pTxt = c.prompt || '';
    var ucTxt = c.uc || '';
    /* NAI V5 Medium 协议不接受角色级 uc，自动把尚未在 prompt 负权重中出现的角色 uc 折算为末尾负权重，通用保活全部衣柜 uc */
    if (family === 'v5' && medium && ucTxt) {
      var existingNeg = naiCollectNegWeightedKeys(pTxt);
      var ucArr = naiTagsToArray(ucTxt);
      var folded = [];
      for (var ui = 0; ui < ucArr.length && folded.length < 16; ui++) {
        var uk = naiNormTagKey(ucArr[ui]);
        if (!uk || existingNeg[uk]) { continue; }
        existingNeg[uk] = 1;
        folded.push(naiStripWeight(ucArr[ui]));
      }
      if (folded.length) {
        pTxt = sanitizeNaiWeightSyntax(naiJoinAtoms(pTxt, '-1.5::' + folded.join(', ') + '::'));
      }
    }
    return {
      prompt: pTxt,
      uc: (family === 'v5' && medium) ? '' : ucTxt,
      center: c.center || { x: 0.5, y: 0.5 },
      enabled: true
    };
  });
  var v4CharPos = charPrompts.map(function (c) { return { char_caption: c.prompt, centers: [c.center] }; });
  var v4CharNeg = charPrompts.map(function (c) { return { char_caption: c.uc, centers: [c.center] }; });
  var params = {
    params_version: family === 'v5' ? 4 : 3,
    width: w,
    height: h,
    scale: sp.scale,
    sampler: sp.sampler,
    steps: sp.steps,
    n_samples: 1,
    ucPreset: sp.ucPreset || 0,
    qualityToggle: !!sp.qualityToggle,
    prefer_brownian: true,
    cfg_rescale: sp.cfgRescale,
    noise_schedule: sp.noiseSchedule,
    dynamic_thresholding: !!sp.decrisper,
    skip_cfg_above_sigma: sp.varietyBoost ? calculateSkipCfgAboveSigma(w, h, model) : null,
    seed: seed,
    negative_prompt: composed.negativeCaption,
    use_coords: !!composed.useCoords,
    characterPrompts: charPrompts,
    v4_prompt: {
      caption: { base_caption: composed.baseCaption, char_captions: v4CharPos },
      use_coords: !!composed.useCoords,
      use_order: true
    },
    v4_negative_prompt: {
      caption: { base_caption: composed.negativeCaption, char_captions: v4CharNeg },
      legacy_uc: false
    }
  };
  if (family === 'v5' && sp.transparent) {
    params.alpha_background = true;
    params.transparent = true;
  }
  if (vibes.length) {
    params.reference_image_multiple = vibes.map(function (v) { return v.tensor; });
    params.reference_information_extracted_multiple = vibes.map(function (v) { return v.info; });
    params.reference_strength_multiple = vibes.map(function (v) { return v.strength; });
  }
  return { input: composed.baseCaption, model: model, action: 'generate', parameters: params };
}

function sniffImageMime(bytes) {
  if (!bytes || bytes.length < 12) { return ''; }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) { return 'image/png'; }
  if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) { return 'image/jpeg'; }
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) { return 'image/webp'; }
  return '';
}

function base64ToUint8(b64) {
  var clean = naiTrim(b64).replace(/^data:[^;]+;base64,/, '');
  var bin = atob(clean);
  var out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) { out[i] = bin.charCodeAt(i); }
  return out;
}

function readU16(view, off) { return view.getUint16(off, true); }
function readU32(view, off) { return view.getUint32(off, true); }

async function inflateRawBytes(comp) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('当前浏览器不支持 DecompressionStream，请更新浏览器');
  }
  var ds = new DecompressionStream('deflate-raw');
  var writer = ds.writable.getWriter();
  writer.write(comp);
  writer.close();
  var res = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(res);
}

/* 零依赖 ZIP 解包：优先读 Central Directory（兼容流式 Data Descriptor 写法），回退 Local Header */
async function extractFirstImageFromZip(bytes) {
  var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  var decoder = new TextDecoder();
  var entries = [];

  var eocd = -1;
  var minEocd = Math.max(0, bytes.length - 65557);
  for (var p = bytes.length - 22; p >= minEocd; p--) {
    if (readU32(view, p) === 0x06054b50) { eocd = p; break; }
  }
  if (eocd >= 0) {
    var cdOffset = readU32(view, eocd + 16);
    var count = readU16(view, eocd + 10);
    var cur = cdOffset;
    for (var i = 0; i < count && cur + 46 <= bytes.length; i++) {
      if (readU32(view, cur) !== 0x02014b50) { break; }
      var method = readU16(view, cur + 10);
      var compSize = readU32(view, cur + 20);
      var nameLen = readU16(view, cur + 28);
      var extraLen = readU16(view, cur + 30);
      var commentLen = readU16(view, cur + 32);
      var localOff = readU32(view, cur + 42);
      var name = decoder.decode(bytes.subarray(cur + 46, cur + 46 + nameLen));
      entries.push({ name: name, method: method, compSize: compSize, localOff: localOff });
      cur += 46 + nameLen + extraLen + commentLen;
    }
  }
  if (!entries.length && bytes.length >= 30 && readU32(view, 0) === 0x04034b50) {
    entries.push({
      name: decoder.decode(bytes.subarray(30, 30 + readU16(view, 26))),
      method: readU16(view, 8),
      compSize: readU32(view, 18),
      localOff: 0
    });
  }
  if (!entries.length) { throw new Error('ZIP 中未找到文件记录'); }
  entries.sort(function (a, b) {
    var ai = /\.(png|webp|jpe?g)$/i.test(a.name) ? 0 : 1;
    var bi = /\.(png|webp|jpe?g)$/i.test(b.name) ? 0 : 1;
    return ai - bi;
  });
  var target = entries[0];
  var off = target.localOff;
  if (off + 30 > bytes.length || readU32(view, off) !== 0x04034b50) {
    throw new Error('ZIP 局部文件头无效');
  }
  var dataStart = off + 30 + readU16(view, off + 26) + readU16(view, off + 28);
  var comp = bytes.subarray(dataStart, dataStart + target.compSize);
  var plain;
  if (target.method === 0) { plain = comp.slice(); }
  else if (target.method === 8) { plain = await inflateRawBytes(comp); }
  else { throw new Error('不支持的 ZIP 压缩方式：' + target.method); }
  return { bytes: plain, mime: sniffImageMime(plain) || 'image/png', name: target.name };
}

export async function extractImageBytesFromResponse(arrayBuffer, contentType) {
  var bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  if (!bytes.length) { throw new Error('生图接口返回了空响应'); }
  var sniff = sniffImageMime(bytes);
  if (sniff) { return { bytes: bytes, mime: sniff }; }
  if (bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return extractFirstImageFromZip(bytes);
  }
  var ct = String(contentType || '').toLowerCase();
  if (ct.indexOf('json') >= 0 || bytes[0] === 0x7B || bytes[0] === 0x5B) {
    var text = new TextDecoder().decode(bytes);
    var json = JSON.parse(text);
    var b64 = '';
    if (json && typeof json.b64_json === 'string') { b64 = json.b64_json; }
    else if (json && typeof json.image === 'string') { b64 = json.image; }
    else if (json && Array.isArray(json.data) && json.data[0] && typeof json.data[0].b64_json === 'string') { b64 = json.data[0].b64_json; }
    else if (json && Array.isArray(json.images) && typeof json.images[0] === 'string') { b64 = json.images[0]; }
    if (!b64) { throw new Error('JSON 响应中未找到图片数据'); }
    var raw = base64ToUint8(b64);
    return { bytes: raw, mime: sniffImageMime(raw) || 'image/png' };
  }
  throw new Error('无法识别生图接口返回的数据格式');
}
