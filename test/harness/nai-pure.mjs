import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import * as naiPure from '../../src/scripts/_nai-pure.js';
import { createKamiImageService } from '../../src/scripts/_image-service.js';
import {
  inferNaiModelFamily, sanitizeNaiWeightSyntax, resolveNaiDimensions, mergeSamplingParams,
  parseArtistPresetsImport, exportArtistPresets, parseNaiv4VibeFile, exportNaiv4VibeFile,
  resolveNaiEndpoints, parseImageWrapperBlocks, stripImageWrapperBlocks, parsePromptContent,
  composeNaiPrompt, buildNaiGeneratePayload, extractImageBytesFromResponse, countSamplingOverrides
} from '../../src/scripts/_nai-pure.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };

/* 代际识别 */
eq(inferNaiModelFamily('nai-diffusion-3'), 'v3');
eq(inferNaiModelFamily('nai-diffusion-4-full'), 'v4');
eq(inferNaiModelFamily('nai-diffusion-4-5-full'), 'v4.5');
eq(inferNaiModelFamily('nai-diffusion-5-full-medium'), 'v5');
eq(inferNaiModelFamily('my-relay-v5-anime'), 'v5');
eq(inferNaiModelFamily('v5f'), 'v5', '识别简写 v5f');
eq(inferNaiModelFamily('v5m'), 'v5', '识别简写 v5m');
eq(inferNaiModelFamily('v5c'), 'v5', '识别简写 v5c');
eq(inferNaiModelFamily('nai-v5f'), 'v5', '识别 nai-v5f');
eq(inferNaiModelFamily('v4.5f'), 'v4.5', '识别简写 v4.5f');
eq(inferNaiModelFamily('v45'), 'v4.5', '识别简写 v45');
eq(naiPure.isV5MediumModel('v5m'), true, '识别简写 v5m 为 medium');
eq(naiPure.isV5MediumModel('nai-v5-medium'), true, '识别 nai-v5-medium');
eq(naiPure.isV5MediumModel('v5f'), false, 'v5f 不是 medium');

/* 权重词法修正 */
eq(sanitizeNaiWeightSyntax('0.6::artist:dishwasher1910::, 1girl'), '0.6::artist:dishwasher1910 ::, 1girl');
eq(sanitizeNaiWeightSyntax('0.8::artist:wlop::'), '0.8::artist:wlop::');

/* 尺寸吸附 + 1MP 免费上限 */
const d1 = resolveNaiDimensions({ presetWidth: 832, presetHeight: 1216, modelSize: 'landscape', allowModelSize: true, lockOpus1Mp: true });
eq([d1.width, d1.height, d1.fromModel], [1216, 832, true]);
const d2 = resolveNaiDimensions({ presetWidth: 832, presetHeight: 1216, modelSize: '1500x2000', allowModelSize: true, lockOpus1Mp: true });
ok(d2.width * d2.height <= 1024 * 1024, '锁定 1MP 上限');
eq([d2.width % 64, d2.height % 64], [0, 0], '宽高吸附为 64 倍数');
const d3 = resolveNaiDimensions({ presetWidth: 832, presetHeight: 1216, modelSize: '1216x832', allowModelSize: false, lockOpus1Mp: true });
eq([d3.width, d3.height, d3.fromModel], [832, 1216, false], '关闭自选大小时忽略模型 size');

/* 采样参数：全局 + 画师串覆盖（留空继承） */
const merged = mergeSamplingParams({ steps: 28, scale: 5.5, sampler: 'k_euler_ancestral' }, { steps: 20, scale: undefined, sampler: '' }, 'v4.5');
eq(merged.steps, 20, '预设非空覆盖全局');
eq(merged.scale, 5.5, '预设留空继承全局');
eq(merged.sampler, 'k_euler_ancestral', '空字符串继承全局');
eq(countSamplingOverrides({ steps: 20, scale: '', sampler: undefined }), 1);

/* RBQ / TSP 画师串导入导出互通 */
const rbqJson = JSON.stringify([
  { id: 'p1', name: '厚涂', positivePrompt: 'artist:a', positiveSuffix: 'lighting', negativePrompt: 'blur', sequence: 0, referenceImage: null, thumbnail: null, vibes: [{ id: 'v1', tensor: 'AAAA', info: 0.9, strength: 0.7 }] }
]);
const parsedPresets = parseArtistPresetsImport(rbqJson);
eq(parsedPresets.length, 1);
eq(parsedPresets[0].positive, 'artist:a');
eq(parsedPresets[0].vibes[0].tensor, 'AAAA');
const exportedNoParams = exportArtistPresets(parsedPresets);
eq('params' in exportedNoParams[0], false, '无覆盖时不写 params 保持与 RBQ 字节兼容');
parsedPresets[0].params = { steps: 22 };
const exportedWithParams = exportArtistPresets(parsedPresets);
eq(exportedWithParams[0].params, { steps: 22 }, '有覆盖时附带 params');
eq(parseArtistPresetsImport({ presets: [{ name: '单包', positive: 'p', negative: 'n' }] }).length, 1, '支持 { presets } 包装');
eq(parseArtistPresetsImport({ name: '单个', positivePrompt: 'p' }).length, 1, '支持单对象');

/* .naiv4vibe 解析与导出 */
const vibeFile = exportNaiv4VibeFile({ name: '暖光', tensor: 'TENSOR_XYZ', tensorModel: 'v4-5full', info: 0.85, strength: 0.55 });
const reParsed = parseNaiv4VibeFile(JSON.stringify(vibeFile), 'nai-diffusion-4-5-full');
eq([reParsed.name, reParsed.tensor, reParsed.info, reParsed.strength], ['暖光', 'TENSOR_XYZ', 0.85, 0.55]);

/* 端点与 /proxy/ 包装 */
const epsDirect = resolveNaiEndpoints('https://image.novelai.net', false);
eq(epsDirect.generate, 'https://image.novelai.net/ai/generate-image');
eq(epsDirect.encodeVibe, 'https://image.novelai.net/ai/encode-vibe');
const epsProxy = resolveNaiEndpoints('https://image.novelai.net', true);
ok(epsProxy.generate.startsWith('/proxy/'), 'proxy 模式走 ST 内置透传');

/* 包裹符号 image###...### 解析（不误伤 Markdown ### 标题与 <image_task> 示例） */
const md = [
  '### 这是 Markdown 标题',
  '<image_task>示例 image###ignored### 结束</image_task>',
  '```',
  'image###code_example###',
  '```',
  '正文第一段。',
  'image###size:landscape; Scene Composition: tavern, night; Character 1 Prompt: alice, smiling |centers:b3; Character 1 UC: hat; Negative prompt: lowres;###',
  '正文第二段。',
  'image###1girl, solo, rain'
].join('\n');
const wb = parseImageWrapperBlocks(md, 'image###', '###');
eq(wb.blocks.length, 1, '只提取真实闭合块，忽略标题/image_task/代码块');
ok(wb.pending !== null, '识别末尾流式未闭合块');
eq(wb.blocks[0].parsed.sizeHint, 'landscape');
eq(wb.blocks[0].parsed.isMultiChar, true);
eq(wb.blocks[0].parsed.characters[0].center, { x: 0.3, y: 0.5 }, 'b3 映射到 normalized coords');
const stripped = stripImageWrapperBlocks(md, 'image###', '###');
ok(stripped.includes('### 这是 Markdown 标题'), '剥离时保留 Markdown 标题');
ok(!stripped.includes('tavern, night'), '剥离时移除真实包裹块');
ok(stripped.includes('ignored'), '剥离时保留 <image_task> 示例');

/* 衣柜自动注入 + V3/V4.5/V5 请求体 */
const comp = composeNaiPrompt({
  parsed: wb.blocks[0].parsed,
  globalPrompts: { prefix: 'best quality', suffix: '', negative: 'bad' },
  artistPreset: { positive: '0.6::artist:test123::', positiveSuffix: '', negative: 'ugly' },
  visualChars: { alice: { name: 'alice', aliases: ['爱丽丝'], nameTag: 'alice_oc', base: 'silver hair', wardrobe: 'blue dress', defaultUc: 'red eyes' } },
  useWardrobe: true
});
ok(comp.baseCaption.includes('0.6::artist:test123 ::'), '画师串经过权重修正');
ok(comp.charCaptions[0].prompt.includes('silver hair, blue dress'), '角色自动补全固定外貌与衣柜');
const pV5 = buildNaiGeneratePayload({ model: 'nai-diffusion-5-full', composed: comp, globalSampling: { steps: 24, transparent: true }, width: 1216, height: 832, vibes: [{ tensor: 'V1', info: 1, strength: 0.6 }] });
eq(pV5.parameters.params_version, 4);
eq(pV5.parameters.transparent, true);
eq(pV5.parameters.reference_image_multiple, ['V1']);
const pV5m = buildNaiGeneratePayload({ model: 'nai-diffusion-5-full-medium', composed: comp, width: 832, height: 1216 });
eq(pV5m.parameters.characterPrompts[0].uc, '', 'V5 medium 清空角色独立 UC');
const pV3 = buildNaiGeneratePayload({ model: 'nai-diffusion-3', composed: comp, width: 832, height: 1216 });
ok(!('v4_prompt' in pV3.parameters) && pV3.input.includes('blue dress'), 'V3 合并提示词');

/* 零依赖响应解包：裸 PNG / JSON b64_json / Deflate ZIP */
const pngMagic = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0, 1, 2]);
const exPng = await extractImageBytesFromResponse(pngMagic, 'image/png');
eq(exPng.mime, 'image/png');
const exJson = await extractImageBytesFromResponse(new TextEncoder().encode(JSON.stringify({ b64_json: Buffer.from(pngMagic).toString('base64') })), 'application/json');
eq(exJson.mime, 'image/png');
/* 构造最小 Deflate ZIP（含 Central Directory） */
function makeZip(name, content) {
  const nb = Buffer.from(name, 'utf8');
  const compData = deflateRawSync(content);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(compData.length, 18); local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(nb.length, 26);
  const cdOff = local.length + nb.length + compData.length;
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(compData.length, 20); cd.writeUInt32LE(content.length, 24);
  cd.writeUInt16LE(nb.length, 28); cd.writeUInt32LE(0, 42);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length + nb.length, 12); eocd.writeUInt32LE(cdOff, 16);
  return Buffer.concat([local, nb, compData, cd, nb, eocd]);
}
const zipBuf = makeZip('image.png', Buffer.from(pngMagic));
const exZip = await extractImageBytesFromResponse(new Uint8Array(zipBuf), 'application/zip');
eq(exZip.mime, 'image/png');
eq(Array.from(exZip.bytes), Array.from(pngMagic), '零依赖 ZIP 解包字节完全一致');

/* 零依赖 ZIP 解包与用户实测 RBQ 导入回归 */
const userRbqSample = JSON.stringify([
  {
    id: 'pp-mxq1lbxgp63d',
    name: '测试3',
    positivePrompt: '<artist> 1.2::artist:shion(mirudakemann)::, 1.1::artist:matsuura kento:: </artist>, <style> year 2026, top aesthetic </style>,',
    positiveSuffix: '',
    negativePrompt: 'lowres, bad hands, 3::anatomical nonsense::,',
    sequence: 0,
    referenceImage: null,
    thumbnail: null,
    vibes: []
  }
]);
const rbqNormal = parseArtistPresetsImport(userRbqSample);
eq(rbqNormal.length, 1, '解析用户 RBQ 画师串样本');
eq(rbqNormal[0].name, '测试3');
ok(rbqNormal[0].positive.includes('<artist>'), '保留 <artist> 标签块');
const rbqBom = parseArtistPresetsImport('\uFEFF' + userRbqSample);
eq(rbqBom.length, 1, '兼容带 UTF-8 BOM 的 RBQ 导出文件');
eq(rbqBom[0].negative, 'lowres, bad hands, 3::anatomical nonsense::,');
const rbqNegOnly = parseArtistPresetsImport(JSON.stringify([{ negativePrompt: 'lowres' }]));
eq(rbqNegOnly.length, 1, '仅含 negativePrompt 的条目也视为有效');

/* 包裹键 promptPresets 与尾逗号 / 中文弯引号容错修复 */
const rbqWrapped = parseArtistPresetsImport('{ "promptPresets": [ { "name": "包装测试", "positivePrompt": "artist:x", }, ], }');
eq(rbqWrapped.length, 1, '支持 { promptPresets } 包装与尾逗号修复');
eq(rbqWrapped[0].name, '包装测试');
const rbqCurly = parseArtistPresetsImport('[{\u201cname\u201d: \u201c弯引号\u201d, \u201cpositivePrompt\u201d: \u201c1girl\u201d,}]');
eq(rbqCurly.length, 1, '支持中文弯引号容错修复');
eq(rbqCurly[0].positive, '1girl');

/* createKamiImageService：默认全关（避免初次导入打扰用户或误触发包裹剥离） */
Object.assign(globalThis, naiPure);
{
  const defMem = new Map();
  const defLs = {
    getItem: k => defMem.has(k) ? defMem.get(k) : null,
    setItem: (k, v) => defMem.set(k, String(v)),
    removeItem: k => defMem.delete(k)
  };
  const defSvc = createKamiImageService({
    host: { localStorage: defLs, setTimeout, clearTimeout },
    localStorage: () => defLs,
    readVariables: () => ({}),
    writeVariables: () => {}
  });
  const defSnap = defSvc.bridge().get();
  const defSlot = defSvc.slotApi();
  eq(defSnap.enabled, false, '默认关闭渲染生图组件');
  eq(defSnap.wrapperEnabled, false, '默认关闭识别包裹符号');
  eq(defSnap.autoGenerateLatest, false, '默认关闭最新楼层自动生图');
  eq(defSlot.enabled(), false, 'slotApi.enabled() 默认 false');
  eq(defSlot.wrapperConfig().enabled, false, 'slotApi.wrapperConfig().enabled 默认 false');
  eq(defSlot.stripText('正文 image###1girl### 尾巴'), '正文 image###1girl### 尾巴', '默认关闭时不剥离正文包裹块');
  defSvc.shutdown();
}

/* createKamiImageService：本机持久化恢复 + 模型拉取 */
const memLs = new Map();
const fakeLs = {
  getItem: k => memLs.has(k) ? memLs.get(k) : null,
  setItem: (k, v) => memLs.set(k, String(v)),
  removeItem: k => memLs.delete(k)
};
let scriptVars = {};
const fakeFetch = async (url) => {
  if (String(url).includes('/v1/models')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ id: 'relay-nai-v5' }, { id: 'relay-anime-xl' }, { id: 'nai-diffusion-4-5-full' }] })
    };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};
const svc1 = createKamiImageService({
  host: { localStorage: fakeLs, setTimeout, clearTimeout, fetch: fakeFetch },
  localStorage: () => fakeLs,
  readVariables: () => ({ ...scriptVars }),
  writeVariables: next => { scriptVars = next; },
  fetcher: fakeFetch
});
const br1 = svc1.bridge();
const relay = br1.upsertConnection({ id: 'relay-1', name: '测试中转', baseUrl: 'https://relay.example.com', apiKey: 'sk-relay-secret', model: 'relay-nai-v5', useStProxy: false });
br1.configure({ activeConnectionId: 'relay-1' });
/* 复用同一 br1 单例时 summary 必须实时反映新中转与 v5f 代际 */
eq(svc1.bridge(), br1, 'bridge() 返回缓存单例');
eq(svc1.slotApi(), svc1.slotApi(), 'slotApi() 返回缓存单例');
eq(br1.get().summary.connName, '测试中转', '复用同一 bridge 实例时 summary.connName 实时更新为第三方中转');
br1.upsertConnection({ ...relay, model: 'v5f' });
eq(br1.get().summary.family, 'v5', '选中 v5f 后 summary.family 实时更新为 v5');
br1.importArtistPresets([{ name: '持久画师', positive: 'artist:keep' }]);
ok(!JSON.stringify(scriptVars).includes('sk-relay-secret'), '脚本变量不含明文 API Key');
const storedMeta = fakeLs.getItem('kami-nai-store-v1:local') || '';
ok(storedMeta && !storedMeta.includes('sk-relay-secret'), 'localStorage 元数据镜像不含明文 Key');

/* 模拟导入新预设（readVariables 返回空对象）后重建服务实例 */
const svc2 = createKamiImageService({
  host: { localStorage: fakeLs, setTimeout, clearTimeout, fetch: fakeFetch },
  localStorage: () => fakeLs,
  readVariables: () => ({}),
  writeVariables: () => {},
  fetcher: fakeFetch
});
const br2 = svc2.bridge();
const st2 = br2.get();
ok(st2.connections.some(c => c.id === relay.id && c.apiKey === 'sk-relay-secret'), '空脚本变量下恢复中转 API 与 Key');
eq(st2.activeConnectionId, 'relay-1', '恢复当前激活连接');
ok(st2.artistPresets.some(p => p.name === '持久画师'), '恢复画师串预设');

/* 拉取模型：官渠内置目录 + 中转站点 /v1/models 自动合并 */
const offModels = await br2.fetchConnectionModels('official-nai', true);
ok(offModels.ok && offModels.official && offModels.count === naiPure.NAI_MODELS.length, '官渠返回内置模型列表');
const relayModels = await br2.fetchConnectionModels('relay-1', true);
ok(relayModels.ok && relayModels.count === 3, '中转站点解析 /v1/models 去重计数');
ok(relayModels.models.some(m => m.id === 'relay-anime-xl' && m.label.includes('站点')), '中转站点模型带站点标识');
ok(relayModels.models.some(m => m.id === 'nai-diffusion-4-5-full'), '保留合并内置模型');

svc1.shutdown();
svc2.shutdown();

/* NAI V5 权重感知 tempAdd / tempRemove + 自然语言短句 + 负权重透传 */
const weightedComp = naiPure.composeNaiPrompt({
  parsed: {
    scene: '1girl, 1.3::medium shot::, rainy alley, a silver-haired woman turns back under neon lights, -2::text::',
    negative: '',
    characters: [{
      ref: 'heroine',
      clothingMode: 'modified',
      tempAdd: ['1.6::black pantyhose::', '1.3::wet clothes::'],
      tempRemove: ['glasses'],
      prompt: '1.4::looking back::, slight smile'
    }]
  },
  visualChars: {
    heroine: {
      name: 'ヒロイン',
      traits: { gender: ['girl'], hairColor: ['1.4::silver hair::'] },
      activeOutfitId: 'ol'
    }
  },
  visualOutfits: {
    ol: {
      id: 'ol',
      name: 'OL',
      parts: { legwear: ['1.3::black pantyhose::'], accessories: ['1.2::glasses::'], top: ['white shirt'] },
      uc: []
    }
  },
  useWardrobe: true
});
ok(weightedComp.baseCaption.includes('a silver-haired woman turns back under neon lights') && weightedComp.baseCaption.includes('-2::text::'), 'scene 保留 V5 自然语言短句与负权重');
ok(weightedComp.charCaptions[0].prompt.includes('1.6::black pantyhose::') && !weightedComp.charCaptions[0].prompt.includes('1.3::black pantyhose::'), 'tempAdd 新权重覆盖旧衣柜权重');
ok(!weightedComp.charCaptions[0].prompt.includes('glasses'), 'tempRemove 权重无关剔除带权标签');

/* 内置默认画师串 + 前置 <font> 标题提取 + 三类预览图生成与本地上传 */
const EXPECTED_BUILTIN_ARTIST_IDS = [
  'builtin-artist-default',
  'builtin-artist-galgame',
  'builtin-artist-theatrical-cel',
  'builtin-artist-modern-romcom',
  'builtin-artist-3d-cel'
];
ok(Array.isArray(naiPure.BUILTIN_ARTIST_PRESETS) && naiPure.BUILTIN_ARTIST_PRESETS.length === 5, '内置 5 套画师串');
eq(naiPure.BUILTIN_ARTIST_PRESETS.map(p => p.id), EXPECTED_BUILTIN_ARTIST_IDS, '内置画师串声明顺序正确');
ok(naiPure.BUILTIN_ARTIST_PRESETS[0].positive.includes('artist:shion (mirudakemann)'), '内置默认画师串包含用户指定画师');
const titledSample = '<image>\n<font color="steelblue">图1：雨巷执伞对峙</font>\nimage###size:landscape; Scene Composition: rain, alley;###\n</image>';
const twb = parseImageWrapperBlocks(titledSample, 'image###', '###');
eq(twb.blocks.length, 1);
eq(twb.blocks[0].title, '图1：雨巷执伞对峙', '提取前置 <font> 标题');
ok(twb.blocks[0].raw.startsWith('image###') && twb.blocks[0].raw.endsWith('###'), '标题提取不改变 start/end 与 raw');

const pvMap = new Map();
const pvSlots = new Map();
const fakePvDb = {
  saveGeneratedImage: async (entry) => {
    const id = 'pv-' + (pvMap.size + 1);
    const rec = { ...entry, id };
    pvMap.set(id, rec);
    const sl = pvSlots.get(entry.slotKey) || { slotKey: entry.slotKey, history: [], activeImageId: '' };
    sl.history.push(id); sl.activeImageId = id;
    pvSlots.set(entry.slotKey, sl);
    return { image: { id, source: entry.source }, slot: { ...sl } };
  },
  getImage: async id => pvMap.get(id) || null,
  getSlot: async k => pvSlots.get(k) || null,
  setSlotActive: async (k, id) => { const s = pvSlots.get(k); if (!s) return null; s.activeImageId = id; return { ...s }; },
  deleteSlotReroll: async () => ({ slot: null, deletedImage: false }),
  deleteSlot: async k => { pvSlots.delete(k); return { deletedSlot: true, deletedImages: [] }; }
};
const sentPayloads = [];
const pvFetch = async (_u, init) => {
  sentPayloads.push(JSON.parse(init.body));
  return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => pngMagic.buffer };
};
const pvLs = new Map();
const pvSvc = createKamiImageService({
  host: { localStorage: { getItem: k => pvLs.get(k) || null, setItem: (k, v) => pvLs.set(k, v), removeItem: k => pvLs.delete(k) }, setTimeout, clearTimeout, AbortController, URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} } },
  localStorage: () => ({ getItem: k => pvLs.get(k) || null, setItem: (k, v) => pvLs.set(k, v), removeItem: k => pvLs.delete(k) }),
  readVariables: () => ({}), writeVariables: () => {},
  db: fakePvDb, fetcher: pvFetch
});
const pvBr = pvSvc.bridge();
ok(pvBr.get().artistPresets.some(p => p.id === 'builtin-artist-default'), '新服务自动预置默认画师串');
eq(pvBr.get().artistPresets.map(p => p.id), EXPECTED_BUILTIN_ARTIST_IDS, '新服务按声明顺序注入全部 5 套内置画师串');
eq(pvBr.get().activeArtistPresetId, 'builtin-artist-default', '默认自动激活内置画师串');
pvBr.upsertConnection({ id: 'official-nai', name: 'NAI', baseUrl: 'https://image.novelai.net', apiKey: 'sk-test', model: 'nai-diffusion-5-full', useStProxy: false });
await pvBr.generateArtistPreview('builtin-artist-default');
eq(sentPayloads.length, 1, '生成画师串预览图发起 1 次请求');
ok(sentPayloads[0].input.includes('artist:shion (mirudakemann)'), '画师串预览携带该预设画师串');
eq(pvMap.get('pv-1').source, 'preview', '画师串预览图标记 source=preview');
await pvBr.generateArtistPreview('builtin-artist-3d-cel');
eq(sentPayloads[1].parameters.scale, 6, '三渲二预设 params.scale 正确覆盖全局默认 5.5');
await pvBr.generateCharPreview({ scope: 'global', id: 'c1', char: { name: '测试女', traits: { gender: ['girl'], hairColor: ['silver hair'] } }, withOutfit: false });
ok(sentPayloads[2].parameters.characterPrompts[0].prompt.includes('silver hair'), '角色预览携带角色特征');
await pvBr.generateOutfitPreview({ scope: 'global', id: 'o1', outfit: { id: 'o1', name: '无上衣测试', parts: { extra: ['topless', 'nipples'] }, uc: ['bra'] }, modelChar: null });
ok(sentPayloads[3].parameters.characterPrompts[0].prompt.includes('topless'), '衣服预览携带裸露部位标签');
await pvBr.uploadPreviewImage(pvBr.previewKey('artist', 'builtin-artist-default'), new Blob([pngMagic], { type: 'image/png' }));
eq(pvSlots.get('preview:artist:builtin-artist-default').history.length, 2, '本地上传封面追加到同一预览槽位');
pvBr.deleteArtistPreset('builtin-artist-theatrical-cel');
ok(pvBr.get().dismissedBuiltins.includes('builtin-artist-theatrical-cel'), '删除中间内置画师串记入 dismissedBuiltins');
ok(!pvBr.get().artistPresets.some(p => p.id === 'builtin-artist-theatrical-cel'), '删除后列表中不再包含该内置画师串');
pvBr.restoreBuiltinTemplates();
eq(pvBr.get().artistPresets.map(p => p.id), EXPECTED_BUILTIN_ARTIST_IDS, 'restoreBuiltinTemplates 按原声明顺序恢复全部内置画师串');
pvSvc.shutdown();

/* 老用户升级：仅存未编辑旧版默认串 + 1 套自定义串 → 刷新默认串并在自定义串前按序补齐 4 套新增内置串 */
{
  const upLs = new Map();
  upLs.set('kami-nai-store-v1:local', JSON.stringify({
    _ts: 1000,
    schemaVersion: 2,
    artistPresets: [
      { id: 'builtin-artist-default', name: '默认画师串', builtin: true, userEdited: false, positive: 'old-default' },
      { id: 'custom-user-1', name: '我的自用串', builtin: false, positive: 'artist:custom' }
    ]
  }));
  const upSvc = createKamiImageService({
    host: { localStorage: { getItem: k => upLs.get(k) || null, setItem: (k, v) => upLs.set(k, v), removeItem: k => upLs.delete(k) }, setTimeout, clearTimeout },
    localStorage: () => ({ getItem: k => upLs.get(k) || null, setItem: (k, v) => upLs.set(k, v), removeItem: k => upLs.delete(k) }),
    readVariables: () => ({}), writeVariables: () => {}
  });
  const upPresets = upSvc.bridge().get().artistPresets;
  eq(upPresets.map(p => p.id), [...EXPECTED_BUILTIN_ARTIST_IDS, 'custom-user-1'], '老用户升级后内置串按序置前且保留自定义串');
  ok(upPresets[0].positive.includes('artist:shion (mirudakemann)'), '未编辑旧版默认串自动刷新为新版');
  upSvc.shutdown();
}

/* 单楼多次换装 / 冻结快照 / UC 冲突剔除 / 同人默认常服隔离 */
{
  const visualOutfits = {
    o_uniform: { id: 'o_uniform', name: '水手服', parts: { top: ['white sailor shirt'], bottom: ['pleated skirt'], accessories: ['ribbon'] }, uc: [] },
    o_swimsuit: { id: 'o_swimsuit', name: '死库水', parts: { dress: ['navy school swimsuit'] }, uc: [] },
    'builtin-outfit-nude': { id: 'builtin-outfit-nude', name: '全裸', parts: { extra: ['nude', 'bare breasts'] }, uc: ['shirt'] },
    'builtin-outfit-topless': { id: 'builtin-outfit-topless', name: '无上衣', parts: { extra: ['topless', 'nipples'] }, uc: ['shirt', 'bra'] }
  };
  const liveChars = {
    lin: { name: '林月', traits: { gender: ['girl'], hairColor: ['silver hair'] }, activeOutfitId: 'builtin-outfit-nude', outfitOverride: { add: ['sweat'], remove: ['ribbon'] } },
    f1: { name: '芙宁娜', kind: 'fandom', nameTag: 'furina (genshin impact)', copyright: 'genshin impact', useDefaultOutfit: false, activeOutfitId: 'o_swimsuit' }
  };

  /* 1) modified 显式指定旧衣服时，不得混入当前 activeOutfitId 的 outfitOverride */
  const earlyComp = composeNaiPrompt({
    parsed: {
      scene: '1girl, classroom',
      negative: '',
      characters: [{ ref: 'lin', clothingMode: 'modified', outfit: 'o_uniform', tempAdd: ['wet'], prompt: 'standing' }]
    },
    visualChars: liveChars,
    visualOutfits,
    useWardrobe: true
  });
  ok(earlyComp.charCaptions[0].prompt.includes('white sailor shirt') && earlyComp.charCaptions[0].prompt.includes('ribbon') && earlyComp.charCaptions[0].prompt.includes('wet'), '显式旧衣服保留自身部件与 tempAdd');
  ok(!earlyComp.charCaptions[0].prompt.includes('nude') && !earlyComp.charCaptions[0].prompt.includes('sweat'), '显式旧衣服不串入楼尾 nude 与 outfitOverride');

  /* 2) 同套装后来被修改了 outfitOverride，带冻结空 outfitOverride 的历史帧仍保持完整裙子 */
  const laterSameOutfit = {
    lin: { name: '林月', traits: { gender: ['girl'] }, activeOutfitId: 'o_uniform', outfitOverride: { add: ['torn clothes'], remove: ['pleated skirt'] } }
  };
  const frozenComp = composeNaiPrompt({
    parsed: {
      scene: '1girl',
      negative: '',
      characters: [{ ref: 'lin', clothingMode: 'wardrobe', outfit: 'o_uniform', outfitOverride: { add: [], remove: [] }, prompt: 'walking' }]
    },
    visualChars: laterSameOutfit,
    visualOutfits,
    useWardrobe: true
  });
  ok(frozenComp.charCaptions[0].prompt.includes('pleated skirt') && !frozenComp.charCaptions[0].prompt.includes('torn clothes'), '冻结空 outfitOverride 隔离后续同套装改衣');

  /* 3) stripOverriddenUc：tempAdd 显式加回 shirt 时，从 outfit uc 中剔除 shirt，保留 bra */
  const ucComp = composeNaiPrompt({
    parsed: {
      scene: '1girl',
      negative: '',
      characters: [{ ref: 'lin', clothingMode: 'modified', outfit: 'builtin-outfit-topless', tempAdd: ['shirt'], prompt: 'holding collar' }]
    },
    visualChars: liveChars,
    visualOutfits,
    useWardrobe: true
  });
  ok(!/\bshirt\b/.test(ucComp.charCaptions[0].uc) && ucComp.charCaptions[0].uc.includes('bra'), 'tempAdd 显式添加的衣物从 uc 中移除，未添加的仍排除');

  /* 4) 同人角色 __fandom_default__ 哨兵在后期换装后仍不拉取新泳装 */
  const fanComp = composeNaiPrompt({
    parsed: {
      scene: '1girl',
      negative: '',
      characters: [{ ref: 'f1', clothingMode: 'wardrobe', outfit: '__fandom_default__', prompt: 'smiling' }]
    },
    visualChars: liveChars,
    visualOutfits,
    useWardrobe: true
  });
  ok(fanComp.charCaptions[0].prompt.includes('furina (genshin impact)') && !fanComp.charCaptions[0].prompt.includes('navy school swimsuit'), '__fandom_default__ 隔离后期泳装切换');
}

/* 自然语言段（prose）整段保留/调权/剔除 + 泛化视口/裸露自洽编译器 + V5 Medium 折叠角色 UC */
{
  const vpFace = naiPure.resolveViewportProfile('1girl, close-up, face focus, -1.5::full body::', 'looking at viewer');
  eq(vpFace.crop, 'face_closeup', '负权重 -1.5::full body:: 不干扰面部特写识别');
  eq(vpFace.backOnly, false, '正面特写 backOnly 为 false');
  eq(naiPure.resolveViewportProfile('1girl, portrait, soft lighting', 'smiling').crop, 'portrait_bust', 'portrait 识别为胸肩头像');
  eq(naiPure.resolveViewportProfile('1girl, upper body, indoor', 'standing').crop, 'upper_body', 'upper body 识别为半身');
  eq(naiPure.resolveViewportProfile('1girl, close-up, thigh focus, cropped torso', 'bare legs').crop, 'lower_closeup', '腿部特写识别为下身局部');
  eq(naiPure.resolveViewportProfile('1girl, extreme close-up, hand focus, head out of frame', 'holding cup').crop, 'hand_closeup', '手部特写识别为手部局部');
  eq(naiPure.resolveViewportProfile('1girl, from behind, standing in rain', '').backOnly, true, '纯背影 backOnly 为 true');
  eq(naiPure.resolveViewportProfile('1girl, from behind, looking back', '').backOnly, false, '回头看 backOnly 为 false');

  const complexOutfits = {
    'builtin-outfit-nude': {
      id: 'builtin-outfit-nude',
      name: '全裸',
      parts: {
        dress: ['1.5::completely nude::', '1.3::no clothes::'],
        legwear: ['bare legs'],
        footwear: ['barefoot'],
        extra: ['no panties', 'bare shoulders', 'collarbone', '1.3::bare breasts::', '1.3::nipples::', 'navel']
      },
      prose: [{ id: 'n1', label: '全裸无衣', text: 'completely naked body with unobstructed bare skin, bare shoulders and collarbone, wearing no garments or undergarments', weight: 1.25, zone: 'all', enabled: true }],
      uc: ['clothes', 'shirt', 'collar', 'sailor collar', 'straps', 'dress', 'bra', 'panties']
    },
    'builtin-outfit-topless': {
      id: 'builtin-outfit-topless',
      name: '半裸·无上衣',
      parts: { extra: ['1.5::topless::', '1.4::bare breasts::', '1.4::nipples::', 'bare shoulders'] },
      uc: ['shirt', 'top', 'bra', 'collar']
    },
    'o_armored': {
      id: 'o_armored',
      name: '复合礼装',
      parts: { top: ['white blouse'], bottom: ['crimson pleated skirt'], legwear: ['black thighhighs'], footwear: ['leather boots'] },
      prose: [
        { id: 'p_up', label: '肩甲链扣', text: 'an asymmetrical crimson cloak, fastened at the right shoulder with a brass chain and gold embroidery', weight: 1.3, zone: 'upper', enabled: true },
        { id: 'p_low', label: '裙摆纹章', text: 'a double-layered skirt hem stitched with golden compass motifs, tiny bells along the border', weight: 1.2, zone: 'lower', enabled: true },
        { id: 'p_off', label: '停用段', text: 'should never appear when disabled', weight: 1.5, zone: 'all', enabled: false }
      ],
      uc: ['uniform']
    },
    'o_suit': {
      id: 'o_suit',
      name: '西装',
      parts: { top: ['black suit jacket', 'white shirt'], bottom: ['black pants'] },
      uc: ['skirt']
    },
    'o_apron': {
      id: 'o_apron',
      name: '裸体围裙',
      parts: { dress: ['1.4::naked apron::', 'white frilled apron'], extra: ['no bra', 'no panties', 'bare back'] },
      uc: ['shirt']
    }
  };
  const complexChars = {
    lin: {
      name: '林月',
      kind: 'oc',
      traits: { gender: ['girl'], hairColor: ['1.4::silver hair::'], eyes: ['amber eyes'], face: ['mole under eye'] },
      prose: [
        { id: 'cp_head', label: '星纹耳饰', text: 'a silver crescent earring dangling beside her jaw, catching soft moonlight', weight: 1.15, zone: 'head', enabled: true },
        { id: 'cp_back', label: '机械翼', text: 'two articulated brass wings mounted behind her shoulders, glowing softly at every joint', weight: 1.35, zone: 'back', enabled: true }
      ],
      activeOutfitId: 'o_armored',
      defaultUc: []
    },
    fan: {
      name: '芙宁娜',
      kind: 'fandom',
      nameTag: 'furina (genshin impact)',
      copyright: 'genshin impact',
      traits: { gender: ['girl'] },
      activeOutfitId: 'builtin-outfit-nude',
      defaultUc: []
    },
    boy: {
      name: '少年',
      kind: 'oc',
      traits: { gender: ['boy'], hairColor: ['black hair'] },
      activeOutfitId: 'builtin-outfit-nude',
      defaultUc: []
    }
  };

  /* 1) 自然语言段原子保留、整段权重、停用跳过、tempRemove 按 label 剔除、new 模式跳过衣柜 prose */
  const fullArmored = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, full body, cathedral', negative: '', characters: [{ ref: 'lin', clothingMode: 'wardrobe', outfit: 'o_armored', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(fullArmored.charCaptions[0].prompt.includes('1.3::an asymmetrical crimson cloak, fastened at the right shoulder with a brass chain and gold embroidery::'), '衣柜 prose 完整保留内部逗号与整段权重');
  ok(fullArmored.charCaptions[0].prompt.includes('1.15::a silver crescent earring dangling beside her jaw, catching soft moonlight::'), '角色 prose 完整保留');
  ok(!fullArmored.charCaptions[0].prompt.includes('should never appear'), '停用的 prose 段不输出');

  const removedProse = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, full body', negative: '', characters: [{ ref: 'lin', clothingMode: 'modified', outfit: 'o_armored', tempRemove: ['肩甲链扣'], prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(!removedProse.charCaptions[0].prompt.includes('asymmetrical crimson cloak'), 'tempRemove 支持按 label 剔除衣柜 prose 段');
  ok(removedProse.charCaptions[0].prompt.includes('double-layered skirt hem'), '未被移除的衣柜 prose 段仍保留');

  const newModeProse = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, full body', negative: '', characters: [{ ref: 'lin', clothingMode: 'new', clothing: 'simple white robe', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(!newModeProse.charCaptions[0].prompt.includes('asymmetrical crimson cloak'), 'clothingMode:new 时跳过衣柜 prose');

  /* 2) 近景裁剪对穿衣角色同样生效（下身槽位与 lower prose 自动裁除） */
  const bustArmored = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, portrait, soft lighting', negative: '', characters: [{ ref: 'lin', clothingMode: 'wardrobe', outfit: 'o_armored', prompt: 'smiling' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(bustArmored.charCaptions[0].prompt.includes('white blouse') && bustArmored.charCaptions[0].prompt.includes('asymmetrical crimson cloak'), '胸肩头像保留上衣与 upper prose');
  ok(!bustArmored.charCaptions[0].prompt.includes('crimson pleated skirt') && !bustArmored.charCaptions[0].prompt.includes('black thighhighs') && !bustArmored.charCaptions[0].prompt.includes('double-layered skirt hem'), '胸肩头像自动裁掉视口外裙子/袜子/靴子与 lower prose');

  /* 3) 下身特写裁掉头脸发色上装与 head prose */
  const lowerArmored = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, close-up, thigh focus, cropped head', negative: '', characters: [{ ref: 'lin', clothingMode: 'wardrobe', outfit: 'o_armored', prompt: 'walking' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(lowerArmored.charCaptions[0].prompt.includes('crimson pleated skirt') && lowerArmored.charCaptions[0].prompt.includes('double-layered skirt hem'), '下身特写保留裙装与 lower prose');
  ok(!lowerArmored.charCaptions[0].prompt.includes('amber eyes') && !lowerArmored.charCaptions[0].prompt.includes('silver crescent earring') && !lowerArmored.charCaptions[0].prompt.includes('white blouse'), '下身特写裁掉头脸与上衣');

  /* 4) 纯背影裁掉眼睛/脸部与正面胸词，回头看时保留 */
  const backView = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, upper body, from behind', negative: '', characters: [{ ref: 'lin', clothingMode: 'wardrobe', outfit: 'builtin-outfit-nude', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(!backView.charCaptions[0].prompt.includes('amber eyes') && backView.charCaptions[0].prompt.includes('bare back') && backView.charCaptions[0].prompt.includes('articulated brass wings'), '纯背影裁掉瞳色并保留 bare back 与 back prose');

  /* 5) 头像/半身全裸：裁下身词 + 补可见区裸肩锁骨锚 + 自然语言锁定 + 负权重去衣 + 全局联动 */
  const faceNude = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, close-up, face focus, -1.5::full body::', negative: '', characters: [{ ref: 'lin', clothingMode: 'wardrobe', outfit: 'builtin-outfit-nude', prompt: 'blushing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(faceNude.charCaptions[0].prompt.includes('1.45::bare shoulders::') && faceNude.charCaptions[0].prompt.includes('1.35::collarbone::'), '头像全裸注入可见区裸肩锁骨锚点');
  ok(!faceNude.charCaptions[0].prompt.includes('bare legs') && !faceNude.charCaptions[0].prompt.includes('no panties') && !faceNude.charCaptions[0].prompt.includes('navel'), '头像全裸裁除视口外下身与脐部词');
  ok(faceNude.charCaptions[0].prompt.includes('-1.8::') && faceNude.charCaptions[0].prompt.includes('sailor collar'), '头像全裸角色侧追加负权重去衣');
  ok(faceNude.baseCaption.includes('bare shoulders') && faceNude.negativeCaption.includes('clothes'), '全员全裸头像时全局 base/negative 联动补强');

  const fanBustNude = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, portrait', negative: '', characters: [{ ref: 'fan', clothingMode: 'wardrobe', outfit: 'builtin-outfit-nude', prompt: 'looking away' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(fanBustNude.charCaptions[0].prompt.includes('-2.0::') && fanBustNude.charCaptions[0].prompt.includes('official outfit'), '同人角色非原作常服全裸强化负权至 -2.0 并排除 official outfit');

  const boyUpperNude = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1boy, upper body', negative: '', characters: [{ ref: 'boy', clothingMode: 'wardrobe', outfit: 'builtin-outfit-nude', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(boyUpperNude.charCaptions[0].prompt.includes('bare chest') && !boyUpperNude.charCaptions[0].prompt.includes('bare breasts'), '男性全裸半身使用 bare chest，不误加 bare breasts');

  /* 6) 正向白名单保护：全裸戴 choker、盖 blanket、穿裸体围裙不误杀 */
  const chokerNude = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, portrait', negative: '', characters: [{ ref: 'lin', clothingMode: 'modified', outfit: 'builtin-outfit-nude', tempAdd: ['black choker', 'blanket'], prompt: 'smiling' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  const chokerUcTags = chokerNude.charCaptions[0].uc.split(',').map(s => s.trim().toLowerCase());
  const chokerNegMatch = /-1\.8::([^:]+)::/.exec(chokerNude.charCaptions[0].prompt);
  const chokerNegTags = chokerNegMatch ? chokerNegMatch[1].split(',').map(s => s.trim().toLowerCase()) : [];
  ok(!chokerUcTags.includes('collar') && !chokerUcTags.includes('clothes') && !chokerNegTags.includes('collar') && !chokerNegTags.includes('clothes'), '正向含 choker / blanket 时自动从负压中剔除 collar / clothes 避免误杀');

  const apronBust = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, upper body', negative: '', characters: [{ ref: 'lin', clothingMode: 'wardrobe', outfit: 'o_apron', prompt: 'cooking' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(!apronBust.charCaptions[0].prompt.includes('naked from the shoulders up') && !apronBust.negativeCaption.includes('clothes'), '裸体围裙不被误判为全裸，不注射全裸去衣负压');

  /* 7) 多人混合穿衣（一裸一穿西装）不污染全局 negativeCaption */
  const mixedPair = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: {
      scene: '1girl, 1boy, upper body',
      negative: '',
      characters: [
        { ref: 'lin', clothingMode: 'wardrobe', outfit: 'builtin-outfit-nude', prompt: 'hugging' },
        { ref: 'boy', clothingMode: 'wardrobe', outfit: 'o_suit', prompt: 'standing' }
      ]
    },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(!mixedPair.negativeCaption.includes('clothes') && !mixedPair.negativeCaption.includes('shirt'), '多人中存在穿衣角色时绝不污染全局 negativeCaption');

  /* 8) NAI V5 Medium：API 保持 charPrompts[].uc === ''，并将衣柜 uc 折叠为末尾负权重 */
  const v5mComp = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full-medium',
    parsed: { scene: '1girl, full body', negative: '', characters: [{ ref: 'boy', clothingMode: 'wardrobe', outfit: 'o_suit', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  const v5mPayload = buildNaiGeneratePayload({ model: 'nai-diffusion-5-full-medium', composed: v5mComp, width: 832, height: 1216 });
  eq(v5mPayload.parameters.characterPrompts[0].uc, '', 'V5 Medium 维持 API 角色级 uc 为空串');
  ok(v5mPayload.parameters.characterPrompts[0].prompt.includes('-1.5::skirt::'), 'V5 Medium 自动将角色/衣柜 uc 折叠进末尾负权重生效');
}

console.log('✓ NAI 纯引擎与解析器：' + count + ' 项通过');
