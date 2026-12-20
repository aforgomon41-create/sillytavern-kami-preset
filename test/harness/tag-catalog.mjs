import assert from 'node:assert/strict';
import * as tc from '../../src/scripts/_tag-catalog.js';
import { composeNaiPrompt } from '../../src/scripts/_nai-pure.js';
import { buildSolveOpsFromPostProc } from '../../src/scripts/_postproc-pure.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };

/* ① 内置精选分类与常用模板完整性 */
ok(tc.BUILTIN_TAG_CATEGORIES.length >= 16, '内置分类货架至少 16 类');
const totalBuiltinTags = tc.BUILTIN_TAG_CATEGORIES.reduce((s, c) => s + c.tags.length, 0);
ok(totalBuiltinTags >= 400, '内置精选标签数充足（' + totalBuiltinTags + '）');
const faceless = tc.BUILTIN_GLOBAL_CHARS.find(c => c.id === 'builtin-faceless-male');
ok(faceless && faceless.name === '无脸男' && faceless.traits.face.includes('faceless'), '预设自带详细「无脸男」');
ok(faceless.defaultUc.includes('detailed face') && faceless.defaultUc.includes('visible eyes'), '无脸男含详细排除五官负面');
const nude = tc.BUILTIN_GLOBAL_OUTFITS.find(o => o.id === 'builtin-outfit-nude');
ok(nude && nude.name === '全裸' && nude.parts.dress.includes('completely nude') && nude.uc.includes('clothes'), '预设自带详细「全裸」衣服串');
ok(tc.BUILTIN_GLOBAL_OUTFITS.length >= 8, '预设自带多套常用服装');

/* ② CSV 解析（BOM + 引号内逗号 + 过滤分类） */
const csvSample = '\uFEFFtag,category,aliases,zh,count,notes\nlong_hair,0,"長髪,长毛",长发,6134076,"从肩到腰,常规长发"\nhack_tag,4,,忽略,10,错类\nblack_pantyhose,0,黑丝|丝袜,黑色连裤袜,500000,黑丝袜';
const parsedCsv = tc.parseDanbooruCsv(csvSample, 0);
eq(parsedCsv.length, 2, 'CSV 按 category 过滤并处理 BOM 与引号逗号');
eq(parsedCsv[0][0], 'long hair', '下划线归一为空格');
eq(parsedCsv[1][1], '黑色连裤袜');

/* ③ 内存词库 + IndexedDB 替身：远程同步 / ETag 跳过 / 强制更新 / 双语反查 / 同人角色 */
const dictStore = new Map();
const fakeDb = {
  getTagDict: async id => dictStore.get(id) || null,
  putTagDict: async rec => { dictStore.set(rec.id, rec); return rec; },
  deleteTagDict: async id => { dictStore.delete(id); return true; },
  listTagDictMeta: async () => [...dictStore.values()].map(r => ({ id: r.id, etag: r.etag, updatedAt: r.updatedAt, source: r.source, count: r.count }))
};
let curEtag = 'W/"v1"';
let curGenBody = 'tag,category,aliases,zh,count,notes\nberet_hat,0,贝雷帽别名,贝雷帽,90000,测试词条\n';
let curCharBody = 'tag,category,aliases,zh,count,notes\nfurina_(genshin_impact),4,水神|芙芙,芙宁娜,120000,枫丹水神\ncustom_hero_(test_series),4,测试英雄,测试角色,5000,远程独有角色\n';
let curCopyBody = 'tag,category,aliases,zh,count,notes\ntest_series,3,,测试作品,5000,系列简介\n';
const fakeFetch = async (url, init) => {
  const u = String(url);
  const body = u.includes('character.csv') ? curCharBody : u.includes('copyright.csv') ? curCopyBody : curGenBody;
  if (init?.method === 'HEAD') {
    return { ok: true, status: 200, headers: { get: k => k.toLowerCase() === 'etag' ? curEtag : null } };
  }
  return { ok: true, status: 200, headers: { get: k => k.toLowerCase() === 'etag' ? curEtag : null }, text: async () => body };
};
const cat = tc.createKamiTagCatalogService({ db: fakeDb, fetcher: fakeFetch });

eq(cat.lookupZh('1.2::long_hair::').zh, '长发', 'lookupZh 自动剥离 NAI 权重并归一下划线');
eq(cat.lookupZh('unknown_xyz_tag'), null, '未知词返回 null');

const s1 = await cat.syncRemoteDict('general');
ok(s1.ok && s1.updated && s1.count === 1, '首次下载远程通用词库成功');
eq(cat.lookupZh('beret hat').zh, '贝雷帽', '下载后立即支持中文反查');
const s2 = await cat.syncRemoteDict('general');
ok(s2.ok && s2.upToDate, 'ETag 未变时跳过重复下载');
curEtag = 'W/"v2"';
curGenBody = 'tag,category,aliases,zh,count,notes\nberet_hat,0,,新贝雷帽,91000,更新版\n';
const s3 = await cat.syncRemoteDict('general');
ok(s3.ok && s3.updated, 'ETag 变化后自动更新词库');
eq(cat.lookupZh('beret hat').zh, '新贝雷帽');

await cat.syncRemoteDict('copyright');
await cat.syncRemoteDict('character');
const hits = cat.searchFandomCharacters('测试英雄');
eq(hits.length, 1, '远程同人角色按中文别名检索命中');
eq([hits[0].tag, hits[0].copyright, hits[0].copyrightZh], ['custom hero (test series)', 'test series', '测试作品'], '自动关联作品库中文名');

/* ④ 结构化视觉域 + 共享衣柜 + 同人常服 + 旧格式回退合成 */
const outfits = Object.fromEntries(tc.BUILTIN_GLOBAL_OUTFITS.map(o => [o.id, o]));
const chars = {
  faceless: faceless,
  oc_alice: tc.normalizeVisualChar({
    id: 'oc_alice', kind: 'oc', name: '爱丽丝',
    traits: { gender: ['1girl'], hairColor: ['silver hair'], eyes: ['blue eyes'] },
    activeOutfitId: 'builtin-outfit-sailor',
    outfitOverride: { add: ['glasses'], remove: ['brown loafers'] },
    defaultUc: ['hat']
  }),
  fandom_miku: tc.normalizeVisualChar({
    id: 'fandom_miku', kind: 'fandom', name: '初音未来', nameTag: 'hatsune miku', copyright: 'vocaloid',
    useDefaultOutfit: true, activeOutfitId: 'builtin-outfit-maid', traits: {}
  }),
  legacy_bob: { name: '鲍勃', aliases: ['Bob'], nameTag: '', base: 'short hair, red eyes', wardrobe: 'black suit', outfits: {}, defaultUc: 'lowres' }
};
const cOc = composeNaiPrompt({
  parsed: { scene: 'classroom', negative: '', characters: [{ ref: 'oc_alice', prompt: 'smiling' }] },
  visualChars: chars, visualOutfits: outfits, useWardrobe: true
});
ok(cOc.charCaptions[0].prompt.includes('silver hair') && cOc.charCaptions[0].prompt.includes('sailor shirt'), '原创角色拼装结构化特征与共享衣柜');
ok(cOc.charCaptions[0].prompt.includes('glasses') && !cOc.charCaptions[0].prompt.includes('brown loafers'), '应用穿搭微调 add / remove');
ok(cOc.charCaptions[0].uc.includes('hat') && cOc.charCaptions[0].uc.includes('blazer'), '合并角色与衣柜负面');

const cFanDefault = composeNaiPrompt({
  parsed: { scene: 'stage', negative: '', characters: [{ ref: 'fandom_miku', prompt: 'singing' }] },
  visualChars: chars, visualOutfits: outfits, useWardrobe: true
});
ok(cFanDefault.charCaptions[0].prompt.includes('hatsune miku, vocaloid') && !cFanDefault.charCaptions[0].prompt.includes('maid'), '同人角色开启原作常服时不强塞衣柜');

const cFanSwap = composeNaiPrompt({
  parsed: { scene: 'cafe', negative: '', characters: [{ ref: 'fandom_miku', clothingMode: 'wardrobe', outfit: 'builtin-outfit-maid', prompt: 'serving tea' }] },
  visualChars: chars, visualOutfits: outfits, useWardrobe: true
});
ok(cFanSwap.charCaptions[0].prompt.includes('maid headdress'), '同人角色显式换装时套用共享衣柜');

const cLegacy = composeNaiPrompt({
  parsed: { scene: 'alley', negative: '', characters: [{ ref: 'legacy_bob', prompt: 'standing' }] },
  visualChars: chars, visualOutfits: outfits, useWardrobe: true
});
ok(cLegacy.charCaptions[0].prompt.includes('short hair, red eyes, black suit'), '100% 兼容旧版平铺 base/wardrobe');

/* ⑤ 二次处理增量合并 traits（改发型不丢发色/瞳色） */
const ops = buildSolveOpsFromPostProc({
  includeCharacters: true,
  existingVisual: { oc_alice: chars.oc_alice },
  characterOps: [{ id: 'oc_alice', narrative: null, visual: { traits: { hairStyle: ['ponytail'] } } }],
  outfitOps: { test_dress: { name: '测试裙', parts: { dress: ['red dress'] }, uc: [] } }
});
eq(ops[0].$set['visual.characters.oc_alice'].traits.hairColor, ['silver hair'], '增量合并保留未改动发色字段');
eq(ops[0].$set['visual.characters.oc_alice'].traits.hairStyle, ['ponytail'], '更新目标发型字段');
eq(ops[0].$set['visual.outfits.test_dress'].name, '测试裙', '支持增量写入共享衣柜');

console.log('✓ 标签超市与结构化角色/衣柜：' + count + ' 项通过');
