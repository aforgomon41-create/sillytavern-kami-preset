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

/* 衣柜自动注入 + V3/V4.5/V5 请求体（v0.95 traits + 3 键 outfit/add/remove） */
const comp = composeNaiPrompt({
  parsed: wb.blocks[0].parsed,
  globalPrompts: { prefix: 'best quality', suffix: '', negative: 'bad' },
  artistPreset: { positive: '0.6::artist:test123::', positiveSuffix: '', negative: 'ugly' },
  visualChars: { alice: { name: 'alice', aliases: ['爱丽丝'], nameTag: 'alice_oc', traits: { hairColor: ['silver hair'] }, activeOutfitId: 'o_blue', defaultUc: ['red eyes'] } },
  visualOutfits: { o_blue: { id: 'o_blue', name: '蓝裙', parts: { dress: ['blue dress'] }, uc: [] } },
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

/* NAI V5 权重感知 add / remove + 自然语言短句 + 负权重透传 + Background/Lighting/Composition */
const weightedComp = naiPure.composeNaiPrompt({
  parsed: {
    scene: '1girl, 1.3::medium shot::, rainy alley, -2::text::',
    background: 'neon signs, wet cobblestone',
    lighting: 'cold blue rim light, warm window glow',
    composition: 'a silver-haired woman turns back under neon lights',
    negative: '',
    characters: [{
      ref: 'heroine',
      outfit: 'ol',
      add: ['1.6::black pantyhose::', '1.3::wet clothes::'],
      remove: ['glasses'],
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
ok(weightedComp.baseCaption.includes('neon signs, wet cobblestone') && weightedComp.baseCaption.includes('cold blue rim light') && weightedComp.baseCaption.includes('a silver-haired woman turns back under neon lights') && weightedComp.baseCaption.includes('-2::text::'), 'baseCaption 拼装 background / lighting / composition / 负权重');
ok(weightedComp.charCaptions[0].prompt.includes('1.6::black pantyhose::') && !weightedComp.charCaptions[0].prompt.includes('1.3::black pantyhose::'), 'add 新权重覆盖旧衣柜权重');
ok(!weightedComp.charCaptions[0].prompt.includes('glasses'), 'remove 权重无关剔除带权标签');

/* parsePromptContent 解析 Background:/Lighting:/Composition: */
const bgParsed = parsePromptContent('Scene Composition: 1girl, medium shot; Background: quiet library, wooden shelves; Lighting: warm sunset rays; Composition: viewed from slightly behind the desk; Character 1 Prompt: smiling |ref:heroine |outfit:ol |+wet coat |-glasses;');
eq(bgParsed.background, 'quiet library, wooden shelves', '解析 Background');
eq(bgParsed.lighting, 'warm sunset rays', '解析 Lighting');
eq(bgParsed.composition, 'viewed from slightly behind the desk', '解析 Composition');
eq(bgParsed.characters[0].add, ['wet coat'], '解析 +add');
eq(bgParsed.characters[0].remove, ['glasses'], '解析 -remove');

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
ok(!/\bnude\b|\bpanties\b|\bshiny_skin\b|\bdark areolae\b/i.test(naiPure.BUILTIN_ARTIST_PRESETS[0].negative), '默认画师串负面词不含 NSFW 冲突词');
{
  const def = naiPure.BUILTIN_ARTIST_PRESETS[0];
  ok(
    def.positiveSuffix.includes('natural light and shadow across face and skin') &&
    def.positiveSuffix.includes('oily skin') &&
    def.positiveSuffix.includes('visible ribs'),
    '默认画师串后缀包含面部光影与去油去骨锚定'
  );
  ok(
    !/sunbeams|light filtering through leaves|warm sunlight glow/i.test(def.positive + ' ' + def.positiveSuffix),
    '默认画师串不劫持场景光源'
  );
  const sceneMarker = 'quiet sunlit kitchen prose scene';
  const defComp = composeNaiPrompt({
    artistPreset: def,
    parsed: { scene: sceneMarker, negative: '', characters: [] }
  });
  ok(
    defComp.baseCaption.indexOf(sceneMarker) >= 0 &&
    defComp.baseCaption.indexOf(def.positiveSuffix) > defComp.baseCaption.indexOf(sceneMarker),
    '默认画师串后缀拼接在剧情描述之后'
  );
}
/* 星彩华美只负责画风，人物、服装、场景与采样继续使用本轮输入。 */
{
  const gal = naiPure.BUILTIN_ARTIST_PRESETS.find(p => p.id === 'builtin-artist-galgame');
  const scene = 'rainy night, train platform, hard shadows';
  const composed = composeNaiPrompt({
    artistPreset: gal, parsed: { ...wb.blocks[0].parsed, scene },
    visualChars: { alice: { name: 'alice', aliases: ['爱丽丝'], traits: { hairColor: ['silver hair'] }, activeOutfitId: 'raincoat' } },
    visualOutfits: { raincoat: { id: 'raincoat', name: '雨衣', parts: { outer: ['navy raincoat'] }, uc: [] } }
  });
  const payload = buildNaiGeneratePayload({ model: 'nai-diffusion-5-full', composed, presetSampling: gal.params, globalSampling: { scale: 5.5 } });
  ok(payload.input.includes('artist:bekkankou::') && payload.input.includes('artist:natsuno io::') && payload.input.includes('game cg::'), '星彩华美的两位主画师与 CG 权重传入 V5 Full');
  ok(payload.input.includes(scene) && !/light novel illustration|bishoujo|crystalline lighting|sunbeams/.test(payload.input), '星彩华美保留场景，不预设人物性别或固定光源');
  ok(payload.parameters.characterPrompts[0].prompt.includes('navy raincoat'), '星彩华美保留衣柜');
  const uc = payload.parameters.negative_prompt.split(',').map(t => t.trim());
  ok(uc.includes('dialogue box') && !['dark moody','harsh shadows','monochrome','lineart','navy raincoat'].some(t => uc.includes(t)), '抑制游戏对话框，保留暗景、硬影、线稿和衣柜');
  eq(payload.parameters.scale, 5.5, '星彩华美继承全局采样');
}
const titledSample = '<image>\n<font color="steelblue">图1：雨巷执伞对峙</font>\nimage###size:landscape; Scene Composition: rain, alley;###\n</image>';
const twb = parseImageWrapperBlocks(titledSample, 'image###', '###');
eq(twb.blocks.length, 1);
eq(twb.blocks[0].title, '图1：雨巷执伞对峙', '提取前置 <font> 标题');
ok(twb.blocks[0].raw.startsWith('image###') && twb.blocks[0].raw.endsWith('###'), '标题提取不改变 start/end 与 raw');

const pvMap = new Map();
const pvSlots = new Map();
const fakePvDb = {
  listGalleries: async ()=>[{id:'fav',name:'收藏',imageIds:['gallery-src']}],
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
let artChat='east';
const artSolve={
  status:()=>({ready:true}),getAllCharacters:()=>[],
  ready:()=>true,
  getWorldState:()=>({characters:{a:{gender:'男',appearance:'黑色短发',secrets:{s1:{content:'不能发送',exposed:false,knownBy:[]}},knowledge:{k1:{content:'听闻内容',source:'',type:'听闻'}},location:'场外地点'},b:{appearance:'round glasses'}}}),
  getVisualCharacters:()=>({a:{traits:{hairColor:['silver hair']},activeOutfitId:'coat'},other:{traits:{extra:['other character']}}}),
  getVisualOutfits:()=>({coat:{parts:{extra:['blue coat']}}})
};
const pvSvc = createKamiImageService({
  host: { localStorage: { getItem: k => pvLs.get(k) || null, setItem: (k, v) => pvLs.set(k, v), removeItem: k => pvLs.delete(k) }, setTimeout, clearTimeout, AbortController, URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} } },
  localStorage: () => ({ getItem: k => pvLs.get(k) || null, setItem: (k, v) => pvLs.set(k, v), removeItem: k => pvLs.delete(k) }),
  readVariables: () => ({}), writeVariables: () => {},
  db: fakePvDb, fetcher: pvFetch, solve: artSolve, context:()=>({chatId:artChat})
});
const pvBr = pvSvc.bridge();
ok(pvBr.get().artistPresets.some(p => p.id === 'builtin-artist-default'), '新服务自动预置默认画师串');
eq(pvBr.get().artistPresets.map(p => p.id), EXPECTED_BUILTIN_ARTIST_IDS, '新服务按声明顺序注入全部 5 套内置画师串');
eq(pvBr.get().activeArtistPresetId, 'builtin-artist-default', '默认自动激活内置画师串');
ok(!/\bcropped\b/i.test(pvBr.get().globalPrompts.negative), '默认全局负面词移除 cropped 避免干扰特写半身构图');
pvBr.upsertConnection({ id: 'official-nai', name: 'NAI', baseUrl: 'https://image.novelai.net', apiKey: 'sk-test', model: 'nai-diffusion-5-full', useStProxy: false });
await pvBr.generateArtistPreview('builtin-artist-default');
eq(sentPayloads.length, 1, '生成画师串预览图发起 1 次请求');
ok(sentPayloads[0].input.includes('artist:shion (mirudakemann)'), '画师串预览携带该预设画师串');
eq(pvMap.get('pv-1').source, 'preview', '画师串预览图标记 source=preview');
await pvBr.generateArtistPreview('builtin-artist-3d-cel');
eq(sentPayloads[1].parameters.scale, 6, '三渲二预设 params.scale 正确覆盖全局默认 5.5');
const inlineChar={ name:'测试女',traits:{gender:['girl'],hairColor:['silver hair']} };
await assert.rejects(pvBr.generateCharPreview({scope:'global',id:'c1',char:inlineChar}),/生图已关闭/);
pvBr.configure({enabled:true,minIntervalMs:0});
await pvBr.generateCharPreview({scope:'global',id:'c1',char:inlineChar,withOutfit:false});
pvBr.configure({enabled:false});
ok(sentPayloads[2].parameters.characterPrompts[0].prompt.includes('silver hair'), '角色预览携带角色特征');
await pvBr.generateOutfitPreview({ scope: 'global', id: 'o1', outfit: { id: 'o1', name: '无上衣测试', parts: { extra: ['topless', 'nipples'] }, uc: ['bra'] }, modelChar: null });
ok(sentPayloads[3].parameters.characterPrompts[0].prompt.includes('topless'), '衣服预览携带裸露部位标签');
await pvBr.uploadPreviewImage(pvBr.previewKey('artist', 'builtin-artist-default'), new Blob([pngMagic], { type: 'image/png' }));
eq(pvSlots.get('preview:artist:builtin-artist-default').history.length, 2, '本地上传封面追加到同一预览槽位');
const art = pvSvc.archiveArt();
const templateArt=pvBr.artFor('global');
eq(pvBr.artFor('chat')===art,true,'两个入口复用聊天配图服务');
pvBr.upsertCharTemplate({id:'a',name:'模板',traits:{hairColor:['orange hair']}});
for(const kind of ['avatar','bust','full','scene']){
  ok(templateArt.key('','a',kind)!==art.key('east','a',kind),'全局模板独立存图 '+kind);
  eq(art.key('east','a',kind),pvBr.artFor('chat').key('east','a',kind),'两个入口同一历史 '+kind);
}
eq(templateArt.key('','a','full'),pvBr.previewKey('char','a','global'),'旧模板预览沿用原图');
ok(templateArt.subject('','a').prompt.includes('orange hair')&&!templateArt.subject('','a').prompt.includes('blue coat'),'模板不串聊天衣柜');
const gallerySource={id:'gallery-src',blob:new Blob([pngMagic],{type:'image/png'}),mime:'image/png',width:600,height:400,
  thumbBlob:new Blob(['thumb']),chatId:'private',promptSnapshot:{scene:'private'},source:'wrapper'};
pvMap.set(gallerySource.id,gallerySource);
const favKey=art.key('east','b','avatar');
await assert.rejects(art.favorites.use('east','b','avatar','not-fav'),/移出收藏/);
await assert.rejects(art.favorites.use('west','b','avatar',gallerySource.id),/变更/);
eq(await (await art.favorites.read(gallerySource.id,true)).text(),'thumb','优先读取缩略图');
await art.uploadPreviewImage(favKey,gallerySource.blob);
const previousPreview=art.getPreviewState(favKey).activeImageId;
const fromFavorite=await pvBr.artFor('chat').favorites.use('east','b','avatar',gallerySource.id);
const localCopy=pvMap.get(fromFavorite.image.id);
eq(art.getPreviewState(favKey).history,[previousPreview,localCopy.id],'关闭生图也能从收藏加入配图并保留旧图');
eq(art.getPreviewState(favKey).activeImageId,localCopy.id,'档案显示从生图收藏选择的图片');
eq([localCopy.source,localCopy.width,localCopy.height,localCopy.chatId,localCopy.promptSnapshot],['preview',600,400,'',{fromGallery:true}],'保留原尺寸，不复制其他聊天资料');
ok(localCopy.id!==gallerySource.id&&pvMap.get(gallerySource.id)===gallerySource,'收藏图独立于新配图');
pvMap.delete(gallerySource.id);
eq(new Uint8Array(await localCopy.blob.arrayBuffer()),pngMagic,'移除收藏原图不丢失配图');
await assert.rejects(art.favorites.use('east','b','avatar',gallerySource.id),/没有找到原图/);
eq(sentPayloads.length,4,'选择收藏和上传均未发出生图请求');
const artOpts={chatId:artChat,id:'a',frame:'avatar',look:art.subject(artChat,'a').prompt,detail:'dawn'};
ok(artOpts.look.includes('silver hair')&&artOpts.look.includes('blue coat')&&artOpts.look.includes('1boy'),'图鉴取角色视觉标签与衣柜');
eq(art.subject('east','b').prompt,'round glasses','缺标签时回退外貌');
eq(art.subject('west','a'),null,'不读取其他聊天');
await assert.rejects(art.generate(artOpts),/生图已关闭/);
pvBr.configure({enabled:true,minIntervalMs:0});
eq(art.key('east','a','full'),pvBr.previewKey('char','a','chat'),'全身立绘复用已有预览');
for (const [frame,w,h,keyword] of [['avatar',1024,1024,'portrait'],['bust',832,1216,'upper body'],['full',832,1216,'full body'],['scene',1216,832,'cinematic']]) {
  const saved=await art.generate({...artOpts,frame});
  const sent=sentPayloads.at(-1);
  eq([sent.parameters.width,sent.parameters.height],[w,h],frame+' 比例');
  ok(sent.input.includes(keyword)&&sent.input.includes('dawn')&&sent.input.includes('artist:'),frame+' 构图、补充和画师');
  ok(sent.parameters.characterPrompts[0].prompt.includes('silver hair')&&!/不能发送|场外地点|听闻内容|other character/.test(JSON.stringify(sent)),'不携带秘密、认知、场外内容或他人资料');
  eq(saved.slot.slotKey,art.key('east','a',frame),'独立保存');
}
await art.generate({...artOpts,look:'green hair'});
eq(art.getPreviewState(art.key('east','a','avatar')).history.length,2,'重画保留历史');
ok(sentPayloads.at(-1).parameters.characterPrompts[0].prompt.includes('green hair'),'采用编辑后的外貌');
// 图鉴和正文共用取景，图鉴还需要保留恢复前的词串、独立 UC 与临时选项。
const currentLook={traits:{hairColor:['silver hair'],eyes:['blue eyes'],body:['dark skin','tall'],extra:['standing','frown']},defaultUc:['wrong eyes'],activeOutfitId:'coat'};
artSolve.getVisualCharacters=()=>({a:currentLook});
artSolve.getVisualOutfits=()=>({coat:{name:'常服',parts:{top:['blue blouse','white collar'],bottom:['brown skirt'],footwear:['black boots']},uc:['unwanted sleeves','pants']},
  silk:{name:'丝绸',parts:{top:['silk blouse','gold necklace'],legwear:['striped socks']},uc:['wrong color']}});
const artHead=art.subject('east','a','current','avatar');
ok(/dark skin/.test(artHead.prompt)&&/white collar/.test(artHead.prompt)&&/blue eyes/.test(artHead.prompt),'头部保留肤色、领口与眼睛');
ok(!/boots|skirt|blue blouse|standing|tall/.test(artHead.prompt)&&artHead.removed.includes('black boots')&&artHead.original.includes('blue blouse'),'复用正文裁剪并保留被裁掉的来源');
ok(artHead.shotUc.includes('tiny face')&&!artHead.shotUc.includes('blue blouse')&&!artHead.uc.includes('pants'),'头像 UC 独立于裁掉的正向词');
ok(!art.subject('east','a','manual','full').prompt.includes('blue blouse'),'手填穿搭不混入当前衣柜');
eq(art.subject('east','a','chat:deleted','full'),null,'已消失的衣服不可沿用');
const b=art.subject('east','a','chat:silk','bust');
ok(b.prompt.includes('silk blouse')&&!b.prompt.includes('striped socks')&&!b.prompt.includes('blue blouse'),'选定衣服替换原服装并按半身取景');
const custom=art.savePreset('expression','打招呼','smiling, wink');
eq(art.presets().find(x=>x.id===custom.id),custom,'保存常用表情');
assert.throws(()=>art.savePreset('expression','打招呼','smile'),/同名/);
const updated=art.savePreset('expression','打招呼','smile, wink',custom.id);
const swing=art.savePreset('action','挥手致意','waving');
const comboId=art.saveCombo('打招呼','bust',{expression:updated,action:swing,look:'不应保存',outfit:'chat:coat'});
assert.throws(()=>art.saveCombo('打招呼','bust',{action:swing}),/同名/);
art.deletePreset(swing.id);
const restored=createKamiImageService({localStorage:()=>({getItem:k=>pvLs.get(k) || null})});
eq(restored.archiveArt().presets(),[updated],'保存的组合可跨会话恢复');
eq(restored.bridge().artFor('global').combos(),[{id:comboId,name:'打招呼',frame:'bust',picks:{expression:updated,action:swing}}],'组合独立保存，跨入口恢复且不存角色资料');
templateArt.deleteCombo(comboId);
eq(art.combos(),[],'两处同步删除收藏组合');
restored.shutdown();
const opts={chatId:'east',id:'a',frame:'full',outfit:'chat:silk',expression:updated.tags,pose:'sitting, crossed legs',background:'night street'};
await art.generate(opts);
const last=sentPayloads.at(-1), cp=last.parameters.characterPrompts[0];
ok(cp.prompt.includes('sitting')&&cp.prompt.includes('wink')&&!/frown|standing|blue blouse/.test(cp.prompt),'表情、姿势、穿搭移除冲突的默认词');
ok(last.input.includes('night street')&&!/standing|simple background|neutral pose/.test(last.input),'选背景与动作后移除冲突默认值');
ok(last.parameters.negative_prompt.includes('cropped legs')&&cp.uc.includes('wrong color')&&cp.uc.includes('wrong eyes'),'画幅、角色、服装 UC 共存');
await art.generate({...opts,shotUc:'bad composition'});
ok(sentPayloads.at(-1).parameters.negative_prompt.includes('bad composition')&&!sentPayloads.at(-1).parameters.negative_prompt.includes('cropped legs'),'单独编辑画幅 UC');
await art.generate({...opts,shotUc:''});
ok(!sentPayloads.at(-1).parameters.negative_prompt.includes('cropped legs')&&sentPayloads.at(-1).parameters.negative_prompt.includes('lowres'),'关闭取景 UC 保留全局负面词');
eq(currentLook.activeOutfitId,'coat','临时选衣不写回剧情');
pvBr.upsertConnection({id:'official-nai',name:'NAI',baseUrl:'https://image.novelai.net',apiKey:'sk-test',model:'nai-diffusion-5-full-medium',useStProxy:false});
await pvBr.artFor('chat').generate({...opts,action:'reading book',gaze:'looking away',camera:'from above',lighting:'moonlight'});
const medArt=sentPayloads.at(-1), medChar=medArt.parameters.characterPrompts[0];
ok(medChar.prompt.includes('reading book')&&medChar.prompt.includes('looking away')&&medArt.input.includes('from above')&&medArt.input.includes('moonlight'),'动作、视线、镜头、光照传到模型');
ok(medChar.uc===''&&medChar.prompt.includes('wrong eyes')&&!medArt.parameters.negative_prompt.includes('wrong eyes'),'V5 Medium 角色负面词仅转换一次');
await assert.rejects(art.generate({...opts,frame:'expression'}),/不支持/);
ok(art.key('east','a','expression').includes('archive-expression'),'旧表情图仍可读');
art.deletePreset(custom.id);
eq(art.presets(),[],'删除常用组合');
artChat='west';
await assert.rejects(art.generate(artOpts),/聊天或人物/);
eq(art.getPreviewState(art.key('west','a','avatar')).history.length,0,'聊天头像隔离');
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
  ok(upPresets[0].positiveSuffix.includes('clean soft porcelain anime skin'), '未编辑旧版默认串升级后同步刷新 positiveSuffix');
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
      characters: [{ ref: 'lin', outfit: 'o_uniform', add: ['wet'], prompt: 'standing' }]
    },
    visualChars: liveChars,
    visualOutfits,
    useWardrobe: true
  });
  ok(earlyComp.charCaptions[0].prompt.includes('white sailor shirt') && earlyComp.charCaptions[0].prompt.includes('ribbon') && earlyComp.charCaptions[0].prompt.includes('wet'), '显式旧衣服保留自身部件与 add');
  ok(!earlyComp.charCaptions[0].prompt.includes('nude') && !earlyComp.charCaptions[0].prompt.includes('sweat'), '显式旧衣服不串入楼尾 nude 与 outfitOverride');

  /* 2) 同套装后来被修改了 outfitOverride，带冻结空 _frozenOverride 的历史帧仍保持完整裙子 */
  const laterSameOutfit = {
    lin: { name: '林月', traits: { gender: ['girl'] }, activeOutfitId: 'o_uniform', outfitOverride: { add: ['torn clothes'], remove: ['pleated skirt'] } }
  };
  const frozenComp = composeNaiPrompt({
    parsed: {
      scene: '1girl',
      negative: '',
      characters: [{ ref: 'lin', outfit: 'o_uniform', _frozenOverride: { add: [], remove: [] }, prompt: 'walking' }]
    },
    visualChars: laterSameOutfit,
    visualOutfits,
    useWardrobe: true
  });
  ok(frozenComp.charCaptions[0].prompt.includes('pleated skirt') && !frozenComp.charCaptions[0].prompt.includes('torn clothes'), '冻结空 _frozenOverride 隔离后续同套装改衣');

  /* 3) stripOverriddenUc：add 显式加回 shirt 时，从 outfit uc 中剔除 shirt，保留 bra */
  const ucComp = composeNaiPrompt({
    parsed: {
      scene: '1girl',
      negative: '',
      characters: [{ ref: 'lin', outfit: 'builtin-outfit-topless', add: ['shirt'], prompt: 'holding collar' }]
    },
    visualChars: liveChars,
    visualOutfits,
    useWardrobe: true
  });
  ok(!/\bshirt\b/.test(ucComp.charCaptions[0].uc) && ucComp.charCaptions[0].uc.includes('bra'), 'add 显式添加的衣物从 uc 中移除，未添加的仍排除');

  /* 4) 同人角色 __fandom_default__ 哨兵在后期换装后仍不拉取新泳装 */
  const fanComp = composeNaiPrompt({
    parsed: {
      scene: '1girl',
      negative: '',
      characters: [{ ref: 'f1', outfit: '__fandom_default__', prompt: 'smiling' }]
    },
    visualChars: liveChars,
    visualOutfits,
    useWardrobe: true
  });
  ok(fanComp.charCaptions[0].prompt.includes('furina (genshin impact)') && !fanComp.charCaptions[0].prompt.includes('navy school swimsuit'), '__fandom_default__ 隔离后期泳装切换');
}

/* 四档取景框自动裁剪（head / upper / cowboy / full）+ 管道指令解析 + 视觉索引 */
{
  const frameChars = {
    lin: {
      name: '林月',
      traits: {
        gender: ['girl'],
        body: ['large breasts', 'wide hips', 'slender legs'],
        hairColor: ['1.4::silver hair::'],
        eyes: ['1.3::amber eyes::'],
        accessories: ['silver hairpin', 'gold necklace']
      },
      activeOutfitId: 'o_maid'
    }
  };
  const frameOutfits = {
    o_maid: {
      id: 'o_maid',
      name: '女仆装',
      parts: {
        top: ['white blouse', 'black choker', 'ribbon collar'],
        bottom: ['pleated miniskirt'],
        legwear: ['black thighhighs'],
        footwear: ['black heels'],
        extra: ['white apron']
      },
      uc: ['bra', 'pants']
    }
  };
  eq([
    naiPure.normalizeCharFraming('portrait'),
    naiPure.normalizeCharFraming('半身'),
    naiPure.normalizeCharFraming('thigh'),
    naiPure.normalizeCharFraming('全身'),
    naiPure.normalizeCharFraming('invalid')
  ], ['head', 'upper', 'cowboy', 'full', ''], '取景框别名归一化');

  const headComp = composeNaiPrompt({
    parsed: {
      scene: '1girl, close-up',
      negative: '',
      characters: [{ ref: 'lin', outfit: 'o_maid', framing: 'head', add: ['tears', 'panties aside'], prompt: 'blushing, bare breasts' }]
    },
    visualChars: frameChars, visualOutfits: frameOutfits, useWardrobe: true
  });
  ok(headComp.charCaptions[0].prompt.includes('silver hair') && !headComp.charCaptions[0].prompt.includes('pleated miniskirt'), 'head 裁剪下装');
  ok(!headComp.charCaptions[0].prompt.includes('wide hips') && !headComp.charCaptions[0].prompt.includes('white apron') && !headComp.charCaptions[0].prompt.includes('black heels'), 'head 自动裁剪体态/围裙/鞋袜');
  ok(headComp.charCaptions[0].prompt.includes('bare breasts') && headComp.charCaptions[0].prompt.includes('tears'), 'head 不裁剪本帧手写 prompt / add');
  ok(!/\bbra\b/.test(headComp.charCaptions[0].uc) && !/\bpants\b/.test(headComp.charCaptions[0].uc), 'head 清理 bra 与下装类 UC');

  const upperComp = composeNaiPrompt({
    parsed: { scene: '1girl', negative: '', characters: [{ ref: 'lin', framing: 'upper', prompt: 'smiling' }] },
    visualChars: frameChars, visualOutfits: frameOutfits, useWardrobe: true
  });
  ok(upperComp.charCaptions[0].prompt.includes('white blouse') && upperComp.charCaptions[0].prompt.includes('large breasts'), 'upper 保留上装与胸肩特征');
  ok(!upperComp.charCaptions[0].prompt.includes('pleated miniskirt') && !upperComp.charCaptions[0].prompt.includes('black thighhighs') && !upperComp.charCaptions[0].prompt.includes('black heels'), 'upper 裁剪下装/袜类/鞋履');

  const cowboyComp = composeNaiPrompt({
    parsed: { scene: '1girl', negative: '', characters: [{ ref: 'lin', framing: 'cowboy', prompt: 'standing' }] },
    visualChars: frameChars, visualOutfits: frameOutfits, useWardrobe: true
  });
  ok(cowboyComp.charCaptions[0].prompt.includes('pleated miniskirt') && cowboyComp.charCaptions[0].prompt.includes('black thighhighs') && !cowboyComp.charCaptions[0].prompt.includes('black heels'), 'cowboy 仅裁剪鞋履');

  const fullComp = composeNaiPrompt({
    parsed: { scene: '1girl', negative: '', characters: [{ ref: 'lin', framing: 'full', prompt: 'standing' }] },
    visualChars: frameChars, visualOutfits: frameOutfits, useWardrobe: true
  });
  ok(fullComp.charCaptions[0].prompt.includes('black heels') && fullComp.charCaptions[0].prompt.includes('pleated miniskirt'), 'full 完整保留全身特征与鞋袜');

  const pipeParsed = parsePromptContent('size:portrait; Scene Composition: 1girl, room; Character 1 Prompt: blushing, smiling |ref:lin |outfit:o_maid |frame:upper |+wet clothes, sweat |-white apron |centers:b3;');
  eq(pipeParsed.characters[0].ref, 'lin', '管道指令解析 ref');
  eq(pipeParsed.characters[0].outfit, 'o_maid', '管道指令解析 outfit');
  eq(pipeParsed.characters[0].framing, 'upper', '管道指令解析 frame');
  eq(pipeParsed.characters[0].add, ['wet clothes', 'sweat'], '管道指令解析 add');
  eq(pipeParsed.characters[0].remove, ['white apron'], '管道指令解析 remove');
  eq(pipeParsed.characters[0].center, { x: 0.3, y: 0.5 }, '管道指令解析 centers');
  const pipeComp = composeNaiPrompt({ parsed: pipeParsed, visualChars: frameChars, visualOutfits: frameOutfits, useWardrobe: true });
  ok(pipeComp.charCaptions[0].prompt.includes('silver hair') && pipeComp.charCaptions[0].prompt.includes('wet clothes') && !pipeComp.charCaptions[0].prompt.includes('white apron') && !pipeComp.charCaptions[0].prompt.includes('black heels'), '管道指令组合生效并叠加取景框裁剪');

  const archCap = naiPure.archiveCharacterCaption({ ref: 'lin', outfit: '', add: [], remove: [], prompt: 'neutral pose' }, frameChars.lin, frameOutfits);
  ok(archCap.prompt.includes('black heels') && archCap.prompt.includes('pleated miniskirt'), 'archiveCharacterCaption 无 framing 时保持完整兼容');

  eq(naiPure.formatVisualIndexBlock({ chars: [], outfits: [] }), '', '空视觉库不输出索引块');
  const idxBlock = naiPure.formatVisualIndexBlock({
    chars: [{ id: 'lin', name: '林月', aliases: ['月姐'], kind: 'oc', activeOutfitId: 'o_maid' }],
    outfits: [{ id: 'o_maid', name: '女仆装' }]
  });
  ok(idxBlock.startsWith('<kami_visual_index ') && idxBlock.includes('lin(林月/月姐, 当前衣柜:o_maid)') && idxBlock.includes('o_maid(女仆装)') && idxBlock.endsWith('</kami_visual_index>'), 'formatVisualIndexBlock 输出紧凑索引');

  const idxLs = new Map();
  const idxSvc = createKamiImageService({
    host: { localStorage: { getItem: k => idxLs.get(k) || null, setItem: (k, v) => idxLs.set(k, v), removeItem: k => idxLs.delete(k) }, setTimeout, clearTimeout },
    localStorage: () => ({ getItem: k => idxLs.get(k) || null, setItem: (k, v) => idxLs.set(k, v), removeItem: k => idxLs.delete(k) }),
    readVariables: () => ({}), writeVariables: () => {},
    solve: {
      ready: () => true,
      getAllCharacters: () => [
        { id: 'c_vis', narrative: { name: '林月' }, visual: { name: '林月', aliases: ['月姐'], traits: { hairColor: ['silver hair'] }, activeOutfitId: 'o1' } },
        { id: 'c_prose', visual: { prose: [{ text: 'short silver hair' }] } },
        { id: 'c_hidden', visual: { prose: [{ text: 'red hair', enabled: false }] } },
        { id: 'c_narr_only', narrative: { name: '路人' }, visual: {} }
      ],
      getVisualOutfits: () => ({ o1: { id: 'o1', name: '制服' } })
    }
  });
  const gotIdx = idxSvc.getVisualIndex();
  ok(gotIdx.chars.some(c => c.id === 'c_prose') && !gotIdx.chars.some(c => c.id === 'c_hidden'), '仅有启用的自然语言外貌段时也能被视觉索引引用');
  const proseCap = naiPure.archiveCharacterCaption({ref:'lin', framing:'head'}, {
    ...frameChars.lin, prose:[{text:'silver bangs', zone:'head'}, {text:'yellow shoes', zone:'lower'}]
  }, frameOutfits);
  ok(proseCap.prompt.includes('silver bangs') && !proseCap.prompt.includes('yellow shoes'), '图鉴头像同步裁剪自然语言段');
  eq(naiPure.resolveViewportProfile('wide shot', '', 'upper').crop, 'upper_body', '指定半身优先于场景推测');
  eq(naiPure.resolveViewportProfile('', '', 'cowboy').visible.feet, false, '膝上取景不显示鞋履');
  ok(gotIdx.chars.some(c => c.id === 'c_vis') && !gotIdx.chars.some(c => c.id === 'c_narr_only'), 'getVisualIndex 过滤纯叙事无视觉标签角色');
  ok(idxSvc.getVisualIndexBlock().includes('c_vis(林月/月姐, 当前衣柜:o1)') && idxSvc.getVisualIndexBlock().includes('o1(制服)'), 'getVisualIndexBlock 输出合并后的视觉索引');
  idxSvc.bridge().configure({ useWardrobe: false });
  eq(idxSvc.getVisualIndexBlock(), '', '关闭 useWardrobe 时不注入视觉索引');
  idxSvc.shutdown();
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
        { id: 'p_neck', label: '肩甲链扣', text: 'an asymmetrical crimson cloak, fastened at the right shoulder with a brass chain and gold embroidery', weight: 1.3, zone: 'neck', enabled: true },
        { id: 'p_up', label: '胸腰束饰', text: 'a laced velvet corset bodice with twin silver brooches at the waist', weight: 1.25, zone: 'upper', enabled: true },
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

  /* 1) 自然语言段原子保留、整段权重、停用跳过、remove 按 label 剔除、outfit:"" + add 纯自定义模式跳过衣柜 prose */
  const fullArmored = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, full body, cathedral', negative: '', characters: [{ ref: 'lin', outfit: 'o_armored', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(fullArmored.charCaptions[0].prompt.includes('1.3::an asymmetrical crimson cloak, fastened at the right shoulder with a brass chain and gold embroidery::'), '衣柜 prose 完整保留内部逗号与整段权重');
  ok(fullArmored.charCaptions[0].prompt.includes('1.15::a silver crescent earring dangling beside her jaw, catching soft moonlight::'), '角色 prose 完整保留');
  ok(!fullArmored.charCaptions[0].prompt.includes('should never appear'), '停用的 prose 段不输出');

  const removedProse = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, full body', negative: '', characters: [{ ref: 'lin', outfit: 'o_armored', remove: ['肩甲链扣'], prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(!removedProse.charCaptions[0].prompt.includes('asymmetrical crimson cloak'), 'remove 支持按 label 剔除衣柜 prose 段');
  ok(removedProse.charCaptions[0].prompt.includes('double-layered skirt hem'), '未被移除的衣柜 prose 段仍保留');

  const newModeProse = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, full body', negative: '', characters: [{ ref: 'lin', outfit: '', add: ['simple white robe'], remove: [], prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(!newModeProse.charCaptions[0].prompt.includes('asymmetrical crimson cloak'), 'outfit:"" + add 纯自定义模式跳过衣柜 prose');
  ok(newModeProse.charCaptions[0].prompt.includes('simple white robe'), 'outfit:"" + add 输出自定义服装');

  /* 2) 近景裁剪对穿衣角色同样生效（胸肩头像保留 neck，裁除 upper/lower prose 与下身槽位） */
  const bustArmored = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, portrait, soft lighting', negative: '', characters: [{ ref: 'lin', outfit: 'o_armored', prompt: 'smiling' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(bustArmored.charCaptions[0].prompt.includes('white blouse') && bustArmored.charCaptions[0].prompt.includes('asymmetrical crimson cloak'), '胸肩头像保留上衣与 neck prose');
  ok(!bustArmored.charCaptions[0].prompt.includes('velvet corset bodice'), '胸肩头像自动裁掉胸腰 upper prose');
  ok(!bustArmored.charCaptions[0].prompt.includes('crimson pleated skirt') && !bustArmored.charCaptions[0].prompt.includes('black thighhighs') && !bustArmored.charCaptions[0].prompt.includes('double-layered skirt hem'), '胸肩头像自动裁掉视口外裙子/袜子/靴子与 lower prose');

  /* 2b) 6 档 zone 边界 + 穿刺词近景/背影裁切回归 */
  const piercedOutfits = {
    o_pierced: {
      id: 'o_pierced',
      name: '穿刺裸饰',
      parts: {
        top: ['1.15::nipple piercing::'],
        bottom: ['1.15::clitoral piercing::', 'genital piercing'],
        dress: ['1.35::completely nude::', '1.25::no clothes::'],
        extra: ['navel piercing', 'bare breasts', 'nipples']
      },
      prose: [
        { id: 'zp_all', label: '总览', text: 'warm natural bare skin texture', weight: 1.0, zone: 'all', enabled: true },
        { id: 'zp_head', label: '耳饰', text: 'a tiny pearl stud on her ear', weight: 1.1, zone: 'head', enabled: true },
        { id: 'zp_neck', label: '颈链', text: 'a slender rose gold choker necklace', weight: 1.1, zone: 'neck', enabled: true },
        { id: 'zp_up', label: '乳环', text: 'twin rose gold nipple barbell chains', weight: 1.1, zone: 'upper', enabled: true },
        { id: 'zp_low', label: '阴蒂环', text: 'a heart pink diamond clitoral hoop', weight: 1.1, zone: 'lower', enabled: true },
        { id: 'zp_back', label: '背纹', text: 'a delicate crescent mark on her upper back', weight: 1.1, zone: 'back', enabled: true }
      ],
      uc: ['clothes']
    }
  };
  const piercedFace = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, close-up, face focus, -1.5::full body::', negative: '', characters: [{ ref: 'lin', outfit: 'o_pierced', prompt: 'blushing' }] },
    visualChars: complexChars,
    visualOutfits: piercedOutfits,
    useWardrobe: true
  });
  ok(piercedFace.charCaptions[0].prompt.includes('warm natural bare skin texture') && piercedFace.charCaptions[0].prompt.includes('tiny pearl stud'), '面部特写保留 all 与 head prose');
  ok(!piercedFace.charCaptions[0].prompt.includes('slender rose gold choker') && !piercedFace.charCaptions[0].prompt.includes('twin rose gold nipple barbell chains') && !piercedFace.charCaptions[0].prompt.includes('heart pink diamond clitoral hoop'), '面部特写裁除 neck / upper / lower prose');
  ok(!piercedFace.charCaptions[0].prompt.includes('nipple piercing') && !piercedFace.charCaptions[0].prompt.includes('clitoral piercing') && !piercedFace.charCaptions[0].prompt.includes('navel piercing'), '面部特写裁除乳环/阴蒂环/脐环标签');

  const piercedBust = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, portrait, soft lighting', negative: '', characters: [{ ref: 'lin', outfit: 'o_pierced', prompt: 'smiling' }] },
    visualChars: complexChars,
    visualOutfits: piercedOutfits,
    useWardrobe: true
  });
  ok(piercedBust.charCaptions[0].prompt.includes('warm natural bare skin texture') && piercedBust.charCaptions[0].prompt.includes('tiny pearl stud') && piercedBust.charCaptions[0].prompt.includes('slender rose gold choker'), '肩上胸像保留 all / head / neck prose');
  ok(!piercedBust.charCaptions[0].prompt.includes('twin rose gold nipple barbell chains') && !piercedBust.charCaptions[0].prompt.includes('heart pink diamond clitoral hoop'), '肩上胸像裁除 upper / lower prose');
  ok(!piercedBust.charCaptions[0].prompt.includes('nipple piercing') && !piercedBust.charCaptions[0].prompt.includes('clitoral piercing') && !piercedBust.charCaptions[0].prompt.includes('navel piercing'), '肩上胸像裁除乳环/阴蒂环/脐环标签');

  const piercedUpper = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, upper body, indoor', negative: '', characters: [{ ref: 'lin', outfit: 'o_pierced', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: piercedOutfits,
    useWardrobe: true
  });
  ok(piercedUpper.charCaptions[0].prompt.includes('tiny pearl stud') && piercedUpper.charCaptions[0].prompt.includes('slender rose gold choker') && piercedUpper.charCaptions[0].prompt.includes('twin rose gold nipple barbell chains') && piercedUpper.charCaptions[0].prompt.includes('nipple piercing'), '半身视口保留 head / neck / upper prose 与乳环标签');
  ok(!piercedUpper.charCaptions[0].prompt.includes('heart pink diamond clitoral hoop') && !piercedUpper.charCaptions[0].prompt.includes('clitoral piercing'), '半身视口裁除 lower prose 与阴蒂环标签');

  const piercedHand = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, extreme close-up, hand focus, head out of frame', negative: '', characters: [{ ref: 'lin', outfit: 'o_pierced', prompt: 'holding cup' }] },
    visualChars: complexChars,
    visualOutfits: piercedOutfits,
    useWardrobe: true
  });
  ok(piercedHand.charCaptions[0].prompt.includes('warm natural bare skin texture'), '手部特写保留 all prose');
  ok(!piercedHand.charCaptions[0].prompt.includes('tiny pearl stud') && !piercedHand.charCaptions[0].prompt.includes('slender rose gold choker') && !piercedHand.charCaptions[0].prompt.includes('twin rose gold nipple barbell chains') && !piercedHand.charCaptions[0].prompt.includes('heart pink diamond clitoral hoop') && !piercedHand.charCaptions[0].prompt.includes('crescent mark'), '手部特写裁除 head / neck / upper / lower / back prose');
  ok(!piercedHand.charCaptions[0].prompt.includes('nipple piercing') && !piercedHand.charCaptions[0].prompt.includes('clitoral piercing') && !piercedHand.charCaptions[0].prompt.includes('navel piercing'), '手部特写裁除穿刺标签');

  const piercedBack = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, upper body, from behind', negative: '', characters: [{ ref: 'lin', outfit: 'o_pierced', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: piercedOutfits,
    useWardrobe: true
  });
  ok(piercedBack.charCaptions[0].prompt.includes('crescent mark') && !piercedBack.charCaptions[0].prompt.includes('nipple piercing') && !piercedBack.charCaptions[0].prompt.includes('navel piercing'), '纯背影保留 back prose 并裁除正面乳环/脐环标签');

  /* 3) 下身特写裁掉头脸发色上装与 head prose */
  const lowerArmored = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, close-up, thigh focus, cropped head', negative: '', characters: [{ ref: 'lin', outfit: 'o_armored', prompt: 'walking' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(lowerArmored.charCaptions[0].prompt.includes('crimson pleated skirt') && lowerArmored.charCaptions[0].prompt.includes('double-layered skirt hem'), '下身特写保留裙装与 lower prose');
  ok(!lowerArmored.charCaptions[0].prompt.includes('amber eyes') && !lowerArmored.charCaptions[0].prompt.includes('silver crescent earring') && !lowerArmored.charCaptions[0].prompt.includes('white blouse'), '下身特写裁掉头脸与上衣');

  /* 4) 纯背影裁掉眼睛/脸部与正面胸词，回头看时保留 */
  const backView = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, upper body, from behind', negative: '', characters: [{ ref: 'lin', outfit: 'builtin-outfit-nude', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(!backView.charCaptions[0].prompt.includes('amber eyes') && backView.charCaptions[0].prompt.includes('bare back') && backView.charCaptions[0].prompt.includes('articulated brass wings'), '纯背影裁掉瞳色并保留 bare back 与 back prose');

  /* 5) 头像/半身全裸：裁下身词 + 补可见区裸肩锁骨锚 + 自然语言锁定 + 负权重去衣 + 全局联动 */
  const faceNude = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, close-up, face focus, -1.5::full body::', negative: '', characters: [{ ref: 'lin', outfit: 'builtin-outfit-nude', prompt: 'blushing' }] },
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
    parsed: { scene: '1girl, portrait', negative: '', characters: [{ ref: 'fan', outfit: 'builtin-outfit-nude', prompt: 'looking away' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(fanBustNude.charCaptions[0].prompt.includes('-2.0::') && fanBustNude.charCaptions[0].prompt.includes('official outfit'), '同人角色非原作常服全裸强化负权至 -2.0 并排除 official outfit');

  const boyUpperNude = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1boy, upper body', negative: '', characters: [{ ref: 'boy', outfit: 'builtin-outfit-nude', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  ok(boyUpperNude.charCaptions[0].prompt.includes('bare chest') && !boyUpperNude.charCaptions[0].prompt.includes('bare breasts'), '男性全裸半身使用 bare chest，不误加 bare breasts');

  /* 6) 正向白名单保护：全裸戴 choker、盖 blanket、穿裸体围裙不误杀 */
  const chokerNude = naiPure.composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, portrait', negative: '', characters: [{ ref: 'lin', outfit: 'builtin-outfit-nude', add: ['black choker', 'blanket'], prompt: 'smiling' }] },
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
    parsed: { scene: '1girl, upper body', negative: '', characters: [{ ref: 'lin', outfit: 'o_apron', prompt: 'cooking' }] },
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
        { ref: 'lin', outfit: 'builtin-outfit-nude', prompt: 'hugging' },
        { ref: 'boy', outfit: 'o_suit', prompt: 'standing' }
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
    parsed: { scene: '1girl, full body', negative: '', characters: [{ ref: 'boy', outfit: 'o_suit', prompt: 'standing' }] },
    visualChars: complexChars,
    visualOutfits: complexOutfits,
    useWardrobe: true
  });
  const v5mPayload = buildNaiGeneratePayload({ model: 'nai-diffusion-5-full-medium', composed: v5mComp, width: 832, height: 1216 });
  eq(v5mPayload.parameters.characterPrompts[0].uc, '', 'V5 Medium 维持 API 角色级 uc 为空串');
  ok(v5mPayload.parameters.characterPrompts[0].prompt.includes('-1.5::skirt::'), 'V5 Medium 自动将角色/衣柜 uc 折叠进末尾负权重生效');
}

/* 回归：getFloorSlots 从 SOLVE imagetags 透传 background / lighting / composition 到 parsed、previewPrompt 与 compileSlot */
{
  const ppLs = new Map();
  const fakeStorage = {
    getItem: k => ppLs.has(k) ? ppLs.get(k) : null,
    setItem: (k, v) => ppLs.set(k, String(v)),
    removeItem: k => ppLs.delete(k)
  };
  const svc = createKamiImageService({
    host: { localStorage: fakeStorage, setTimeout, clearTimeout },
    localStorage: () => fakeStorage,
    readVariables: () => ({}),
    writeVariables: () => {},
    context: () => ({ chatId: 'c_pp', chat: [{ mes: '雨巷正文', swipe_id: 0 }] }),
    solve: {
      ready: () => true,
      getFloorImagetags: (fk) => fk === 'f0_s0' ? [{
        id: 'img1',
        title: '雨巷',
        anchor: { p: 1, quote: '雨巷正文' },
        scene: '1girl, medium shot',
        background: 'wet narrow alley, bokeh',
        lighting: 'warm neon rim light, cool blue shadows',
        composition: 'a girl glances back in the rain',
        negative: 'blurry',
        size: 'landscape',
        characters: []
      }] : [],
      getVisualCharacters: () => ({}),
      getVisualOutfits: () => ({}),
      getAllCharacters: () => []
    }
  });
  svc.bridge().configure({ enabled: true });
  const slots = svc.slotApi().getFloorSlots(0, '雨巷正文');
  eq(slots.postprocItems.length, 1, 'getFloorSlots 返回 SOLVE imagetags 槽位');
  eq(slots.postprocItems[0].parsed.background, 'wet narrow alley, bokeh', 'getFloorSlots 透传 background');
  eq(slots.postprocItems[0].parsed.lighting, 'warm neon rim light, cool blue shadows', 'getFloorSlots 透传 lighting');
  eq(slots.postprocItems[0].parsed.composition, 'a girl glances back in the rain', 'getFloorSlots 透传 composition');
  const prevOut = svc.slotApi().previewPrompt(slots.postprocItems[0]);
  const compOut = svc.slotApi().compileSlot(slots.postprocItems[0]);
  for (const [label, res] of [['previewPrompt', prevOut], ['compileSlot', compOut]]) {
    ok(res.baseCaption.includes('wet narrow alley, bokeh'), label + ' 包含 background');
    ok(res.baseCaption.includes('warm neon rim light, cool blue shadows'), label + ' 包含 lighting');
    ok(res.baseCaption.includes('a girl glances back in the rain'), label + ' 包含 composition');
  }
  svc.shutdown();
}

/* 回归：同人角色下划线转空格（保护颜文字与 Text:）、自动纠偏 kind、换装排除 official outfit 与索引展示 */
{
  const rawFandom = composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: {
      scene: '1girl, upper body',
      negative: '',
      characters: [{ prompt: '1.3::asuna_(sword_art_online)::, sword_art_online, light_blue_hair, source#hand_hold, ^_^, o_o, Text: foo_bar' }]
    },
    useWardrobe: false
  });
  const rawP = rawFandom.charCaptions[0].prompt;
  ok(rawP.includes('1.3::asuna (sword art online)::') && rawP.includes('sword art online') && rawP.includes('light blue hair') && rawP.includes('source#hand hold'), '未入库同人直出下划线自动转为空格');
  ok(rawP.includes('^_^') && rawP.includes('o_o') && rawP.includes('Text: foo_bar'), '保留颜文字与 Text: 字面内容不被改写');

  const fanChars = {
    mis_asuna: { name: '亚丝娜', kind: 'oc', nameTag: 'Asuna_(Sword_Art_Online)', copyright: 'Sword_Art_Online', traits: { gender: ['girl'], hairColor: ['orange hair'] }, activeOutfitId: 'o_casual', defaultUc: [] },
    def_miku: { name: '初音', kind: 'fandom', nameTag: 'hatsune_miku', copyright: 'vocaloid', useDefaultOutfit: true, traits: { gender: ['girl'] }, defaultUc: [] },
    pure_oc: { name: '爱丽丝', kind: 'oc', nameTag: 'alice_oc', traits: { gender: ['girl'] }, activeOutfitId: 'o_casual', defaultUc: [] }
  };
  const fanOutfits = {
    o_casual: { id: 'o_casual', name: '便服', parts: { top: ['white knit sweater'] }, uc: [] }
  };
  const compMis = composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, upper body', negative: '', characters: [{ ref: 'mis_asuna', outfit: 'o_casual', prompt: 'smiling' }] },
    visualChars: fanChars, visualOutfits: fanOutfits, useWardrobe: true
  });
  ok(compMis.charCaptions[0].prompt.includes('asuna (sword art online), sword art online'), '误标 oc 但含 copyright/括号的角色自动补齐 copyright 并转小写空格');
  ok(compMis.charCaptions[0].uc.includes('official outfit'), '同人角色换穿新衣自动加入 official outfit 至 UC');

  const compDef = composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, upper body', negative: '', characters: [{ ref: 'def_miku', prompt: 'singing' }] },
    visualChars: fanChars, visualOutfits: fanOutfits, useWardrobe: true
  });
  ok(!compDef.charCaptions[0].uc.includes('official outfit'), '同人角色穿原作常服时不压制 official outfit');

  const compOc = composeNaiPrompt({
    model: 'nai-diffusion-5-full',
    parsed: { scene: '1girl, upper body', negative: '', characters: [{ ref: 'pure_oc', outfit: 'o_casual', prompt: 'smiling' }] },
    visualChars: fanChars, visualOutfits: fanOutfits, useWardrobe: true
  });
  ok(compOc.charCaptions[0].prompt.includes('alice_oc') && !compOc.charCaptions[0].uc.includes('official outfit'), '纯 OC 保留 alice_oc 且不注入 official outfit');

  const fanIdxBlock = naiPure.formatVisualIndexBlock({
    chars: [
      { id: 'sinon_ggo', name: '诗乃', aliases: ['GGO'], kind: 'fandom', nameTag: 'Sinon', activeOutfitId: 'o_casual' },
      { id: 'pure_oc', name: '林月', aliases: [], kind: 'oc', nameTag: 'lin_yue', activeOutfitId: 'o_casual' }
    ],
    outfits: [{ id: 'o_casual', name: '便服' }]
  });
  ok(fanIdxBlock.includes('sinon_ggo(诗乃/GGO, 同人:sinon, 当前衣柜:o_casual)'), 'formatVisualIndexBlock 为同人角色输出标准同人标签摘要');
  ok(fanIdxBlock.includes('pure_oc(林月, 当前衣柜:o_casual)'), 'formatVisualIndexBlock 保持 OC 原格式');
}

console.log('✓ NAI 纯引擎与解析器：' + count + ' 项通过');
