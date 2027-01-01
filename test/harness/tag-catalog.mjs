import assert from 'node:assert/strict';
import * as tc from '../../src/scripts/_tag-catalog.js';
import * as naiPure from '../../src/scripts/_nai-pure.js';
import { composeNaiPrompt } from '../../src/scripts/_nai-pure.js';
import { buildSolveOpsFromPostProc } from '../../src/scripts/_postproc-pure.js';
import { createKamiImageService } from '../../src/scripts/_image-service.js';
import { buildKamiSolveDefinition, createKamiSolveBridge } from '../../src/scripts/_solve-kami.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };

/* ① 内置精选分类与常用模板完整性 */
ok(tc.BUILTIN_TAG_CATEGORIES.length >= 16, '内置分类货架至少 16 类');
const totalBuiltinTags = tc.BUILTIN_TAG_CATEGORIES.reduce((s, c) => s + c.tags.length, 0);
ok(totalBuiltinTags >= 400, '内置精选标签数充足（' + totalBuiltinTags + '）');
const faceless = tc.BUILTIN_GLOBAL_CHARS.find(c => c.id === 'builtin-faceless-male');
ok(faceless && faceless.name === '无脸男' && faceless.traits.face.some(t => t.includes('faceless')), '预设自带详细「无脸男」');
ok(faceless.defaultUc.includes('detailed face') && faceless.defaultUc.includes('visible eyes'), '无脸男含详细排除五官负面');
const nude = tc.BUILTIN_GLOBAL_OUTFITS.find(o => o.id === 'builtin-outfit-nude');
ok(nude && nude.name === '全裸' && nude.parts.dress.some(t => t.includes('completely nude')) && nude.uc.includes('clothes'), '预设自带详细「全裸」衣服串');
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

/* 验证更新 general 不清空 character 索引，且 clearDict 彻底清除残留索引 */
curEtag = 'W/"v3"';
curGenBody = 'tag,category,aliases,zh,count,notes\nberet_hat,0,,最新贝雷帽,92000,更新版\n';
await cat.syncRemoteDict('general');
eq(cat.lookupZh('custom hero (test series)')?.zh, '测试角色', '更新 general 后仍保留 character 词库反查');
await cat.clearDict('character');
eq(cat.lookupZh('custom hero (test series)'), null, 'clearDict(character) 清除已删角色反查');
await cat.clearDict('copyright');
eq(cat.searchCopyrights('test series').length, 0, 'clearDict(copyright) 清除已删作品索引');
const builtinCp = tc.BUILTIN_FANDOM_CHARS[0].copyright;
ok(cat.searchCopyrights(builtinCp).some(x => x.tag === builtinCp), 'clearDict(copyright) 保留内置作品索引');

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
  clean_bob: { name: '鲍勃', aliases: ['Bob'], nameTag: '', traits: { hairStyle: ['short hair'], eyes: ['red eyes'] }, defaultUc: ['lowres'] }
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
  parsed: { scene: 'cafe', negative: '', characters: [{ ref: 'fandom_miku', outfit: 'builtin-outfit-maid', prompt: 'serving tea' }] },
  visualChars: chars, visualOutfits: outfits, useWardrobe: true
});
ok(cFanSwap.charCaptions[0].prompt.includes('maid headdress'), '同人角色显式换装时套用共享衣柜');

const cClean = composeNaiPrompt({
  parsed: { scene: 'alley', negative: '', characters: [{ ref: 'clean_bob', prompt: 'standing' }] },
  visualChars: chars, visualOutfits: outfits, useWardrobe: true
});
ok(cClean.charCaptions[0].prompt.includes('short hair, red eyes'), 'v0.95 clean traits 结构正确拼装');
const normClean = tc.normalizeVisualChar({ id: 'b', name: '鲍勃', base: 'old', wardrobe: 'old', outfits: { x: 1 }, defaultUc: 'lowres, bad hands', prose: [{ label: '伤痕', text: 'a scar on cheek', weight: 1.2, zone: 'head' }] });
ok(!('base' in normClean) && !('wardrobe' in normClean) && !('outfits' in normClean), 'normalizeVisualChar 已丢弃旧 base/wardrobe/outfits');
eq(normClean.defaultUc, ['lowres', 'bad hands'], 'defaultUc 规整为 string[]');
eq(normClean.prose[0].label, '伤痕', 'prose 数组正式保留');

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

/* ⑥ 文件夹字段保留、内置默认文件夹、全局模板文件夹管理与持久化 */
eq(faceless.folder, '常用路人', '内置无脸男带有默认文件夹');
eq(nude.folder, '基础状态', '内置全裸带有默认文件夹');
ok(tc.BUILTIN_GLOBAL_OUTFITS.every(o => typeof o.folder === 'string' && o.folder.length > 0), '全部内置衣服串均分配默认文件夹');
eq(tc.normalizeVisualChar({ id: 'c1', name: '测试', folder: ' 主角组 ' }).folder, '主角组', 'normalizeVisualChar 规整并保留 folder');
eq(tc.normalizeOutfitRecord({ id: 'o1', name: '测试装', folder: ' 礼服 ' }).folder, '礼服', 'normalizeOutfitRecord 规整并保留 folder');

/* 验证 SOLVE schema 包含 visual.folders */
const fakeNode = (extra) => Object.assign({
  optional: function () { return this; },
  nullable: function () { return this; },
  int: function () { return this; },
  min: function () { return this; },
  max: function () { return this; },
  default: function (v) { this._def = v; return this; },
  passthrough: function () { return this; }
}, extra || {});
const fakeZ = {
  object: (shape) => fakeNode({ _shape: shape }),
  string: () => fakeNode(),
  number: () => fakeNode(),
  boolean: () => fakeNode(),
  array: () => fakeNode(),
  record: () => fakeNode(),
  enum: () => fakeNode(),
  union: () => fakeNode(),
  any: () => fakeNode()
};
const svDef = buildKamiSolveDefinition(fakeZ);
ok(svDef.initialData.visual && svDef.initialData.visual.folders && Array.isArray(svDef.initialData.visual.folders.characters) && Array.isArray(svDef.initialData.visual.folders.outfits), 'SOLVE 初始结构含 visual.folders');

/* 验证 _image-service 全局模板文件夹 create / rename / delete + 重载持久化 */
Object.assign(globalThis, naiPure, tc);
const memVars = {};
const lsMap = new Map();
const fakeLs = () => ({
  getItem: k => lsMap.has(k) ? lsMap.get(k) : null,
  setItem: (k, v) => { lsMap.set(k, String(v)); },
  removeItem: k => { lsMap.delete(k); }
});
const makeSvc = () => createKamiImageService({
  host: { setTimeout, clearTimeout, AbortController, CustomEvent: class {} },
  readVariables: () => memVars,
  writeVariables: v => { Object.assign(memVars, v); },
  localStorage: fakeLs,
  tagCatalog: cat
});
const svc1 = makeSvc();
const br1 = svc1.bridge();
br1.manageFolder('tpl', 'characters', 'create', '原创建档');
const createdChar = br1.upsertCharTemplate({ id: 'tmp-c1', name: '林月', folder: '原创建档' });
eq(createdChar.folder, '原创建档', '角色模板保存所属文件夹');
ok(br1.get().charFolders.includes('原创建档'), 'charFolders 包含新建文件夹');
br1.manageFolder('tpl', 'characters', 'rename', '原创建档', '主角团');
eq(br1.get().charTemplates.find(x => x.id === 'tmp-c1').folder, '主角团', '重命名文件夹同步更新下属角色');
ok(br1.get().charFolders.includes('主角团') && !br1.get().charFolders.includes('原创建档'), 'charFolders 更新完成');
br1.manageFolder('tpl', 'characters', 'delete', '主角团');
const afterDel = br1.get().charTemplates.find(x => x.id === 'tmp-c1');
ok(afterDel && afterDel.folder === '', '删除文件夹不删角色，仅移回未分组');
br1.manageFolder('tpl', 'outfits', 'create', '私服收藏');
br1.upsertOutfitTemplate({ id: 'tmp-o1', name: '风衣', folder: '私服收藏', parts: { outer: ['trench coat'] }, uc: [] });
svc1.shutdown();
const svc2 = makeSvc();
const br2 = svc2.bridge();
ok(br2.get().outfitFolders.includes('私服收藏'), '重载后 outfitFolders 完整持久化');
eq(br2.get().outfitTemplates.find(x => x.id === 'tmp-o1').folder, '私服收藏', '重载后衣服 folder 完整持久化');
svc2.shutdown();

/* 验证 createKamiSolveBridge 文件夹 create / rename / delete 原子更新 */
let solveData = {
  narrative: { characters: {} },
  visual: {
    characters: { c1: { name: '艾莉', folder: '旧组' } },
    outfits: { o1: { id: 'o1', name: '制服', folder: '旧衣', parts: {}, uc: [] } },
    folders: { characters: ['旧组'], outfits: ['旧衣'] }
  },
  imagetags: {}
};
const fakeCtrl = {
  getState: () => ({ data: solveData }),
  subscribe: () => () => {},
  submit: async (op) => {
    const sets = op.$set || {};
    for (const [path, val] of Object.entries(sets)) {
      const segs = path.split('.');
      let cur = solveData;
      for (let i = 0; i < segs.length - 1; i++) { cur = cur[segs[i]] || (cur[segs[i]] = {}); }
      cur[segs[segs.length - 1]] = val;
    }
    const unsets = Array.isArray(op.$unset) ? op.$unset : [];
    for (const path of unsets) {
      const segs = path.split('.');
      let cur = solveData;
      for (let i = 0; i < segs.length - 1; i++) {
        if (!cur || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, segs[i])) {
          throw new Error('PATH_NOT_FOUND: ' + path);
        }
        cur = cur[segs[i]];
      }
      const leaf = segs[segs.length - 1];
      if (!cur || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, leaf)) {
        throw new Error('PATH_NOT_FOUND: ' + path);
      }
      delete cur[leaf];
    }
  }
};
const fakeKernel = {
  abiVersion: 1,
  version: '1.0.0-test',
  isNative: true,
  engine: { z: fakeZ },
  openNamespace: () => ({
    controller: fakeCtrl,
    sessions: {
      register: async () => {},
      settled: async () => {},
      subscribe: () => () => {},
      getStatus: () => ({ phase: 'ready', chatId: 'test-chat' })
    },
    dispose: async () => {}
  })
};
const svBridge = createKamiSolveBridge({
  host: { __SOLVE_KERNEL__: fakeKernel, SillyTavern: { getContext: () => ({ chat: [{}] }) } }
});
ok(await svBridge.connect(), '假内核连接就绪');
await svBridge.createVisualFolder('characters', '新组');
ok(svBridge.getVisualFolders().characters.includes('新组'), 'SOLVE 创建角色文件夹');
await svBridge.renameVisualFolder('characters', '旧组', '主角组');
eq(svBridge.getVisualCharacters().c1.folder, '主角组', 'SOLVE 重命名文件夹同步更新角色');
await svBridge.deleteVisualFolder('outfits', '旧衣');
eq(svBridge.getVisualOutfits().o1.folder, '', 'SOLVE 删除文件夹仅清空衣服 folder 不删条目');

/* 回归：旧存档中 id:'' 的衣服自动回填 map 键、removeOutfit 真实删除并解绑角色、removeCharacter 仅删除存在路径 */
solveData.visual.outfits.o_legacy_empty = { id: '', name: '逆兔测试', folder: '', parts: {}, uc: [] };
solveData.visual.characters.c_wearer = { name: '白石凛', activeOutfitId: 'o_legacy_empty' };
solveData.visual.characters.c_visual_only = { name: '无叙事角色', activeOutfitId: '' };
eq(svBridge.getVisualOutfits().o_legacy_empty.id, 'o_legacy_empty', 'getVisualOutfits 自动回填缺失的 id 为 map 键');
await svBridge.removeOutfit('o_legacy_empty');
eq(svBridge.getVisualOutfits().o_legacy_empty, undefined, 'removeOutfit 真实删除目标衣服');
eq(svBridge.getVisualCharacters().c_wearer.activeOutfitId, '', 'removeOutfit 同步清空引用该衣服的角色 activeOutfitId');
await svBridge.removeCharacter('c_visual_only');
eq(svBridge.getVisualCharacters().c_visual_only, undefined, 'removeCharacter 仅 $unset 存在路径不报 PATH_NOT_FOUND');

await svBridge.dispose();

/* ⑦ NAI V5 全链路权重解析 / 格式化 / 拆词 / 后者覆盖 / 内置模板权重 */
eq(tc.splitWeightedTags('1.3::long hair, silver hair::, -2::glasses::, {blush}'), ['1.3::long hair, silver hair::', '-2::glasses::', '{blush}'], 'splitWeightedTags 不拆断多词权重块与括号');
eq(tc.parseWeightedTag('1.4::silver hair::'), { weight: 1.4, tag: 'silver hair', kind: 'num' }, 'parseWeightedTag 解析正数权重');
eq(tc.parseWeightedTag('-2::glasses::'), { weight: -2, tag: 'glasses', kind: 'num' }, 'parseWeightedTag 解析负权重');
eq(tc.parseWeightedTag('{{blush}}'), { weight: 1.1, tag: 'blush', kind: 'brace' }, 'parseWeightedTag 解析花括号权重');
eq(tc.formatWeightedTag('20 denier', 1.3), '1.3::20 denier::', 'formatWeightedTag 常规格式化');
eq(tc.formatWeightedTag('artist1910', 0.8), '0.8::artist1910 ::', 'formatWeightedTag 数字结尾自动补空格防 :: 碰撞');
eq(tc.formatWeightedTag('silver hair', 1), 'silver hair', '权重为 1 时输出原词');
eq(tc.normalizeTagList(['silver hair', 'blue eyes', '1.4::silver hair::']), ['1.4::silver hair::', 'blue eyes'], 'normalizeTagList 同词新权重覆盖旧词');
ok(faceless.traits.face.includes('1.5::faceless::') && faceless.traits.gender.includes('1.5::faceless male::'), '内置无脸男关键特征已启用 V5 权重');
ok(nude.parts.dress.includes('1.5::completely nude::'), '内置全裸核心标签已启用 V5 权重');

/* ⑧ 裸露分类 + 新增半裸/裸体围裙/裸穿衬衫内置衣服串 + 内置模板升级刷新 + 双模式 slotApi */
ok(tc.BUILTIN_TAG_CATEGORIES.some(c => c.id === 'exposure' && c.tags.length >= 30), '新增「裸露与状态」分类且标签充足');
const extraField = tc.OUTFIT_PART_FIELDS.find(f => f.key === 'extra');
eq([extraField.label, extraField.category], ['裸露状态与细节', 'exposure'], 'extra 字段已更名并指向 exposure 分类');
const topless = tc.BUILTIN_GLOBAL_OUTFITS.find(o => o.id === 'builtin-outfit-topless');
const nakedApron = tc.BUILTIN_GLOBAL_OUTFITS.find(o => o.id === 'builtin-outfit-naked-apron');
const nakedShirt = tc.BUILTIN_GLOBAL_OUTFITS.find(o => o.id === 'builtin-outfit-naked-shirt');
ok(topless && topless.parts.extra.some(t => t.includes('topless')) && topless.parts.extra.some(t => t.includes('nipples')) && topless.uc.includes('bra'), '内置「半裸·无上衣」含裸露标签与排除词');
ok(nakedApron && nakedApron.parts.extra.some(t => t.includes('sideboob')) && nakedApron.parts.extra.some(t => t.includes('nipples')), '内置「裸体围裙」含裸露部位标签');
ok(nakedShirt && nakedShirt.parts.extra.some(t => t.includes('bottomless')) && nakedShirt.parts.extra.some(t => t.includes('no panties')), '内置「裸穿宽大衬衫」含下身真空标签');

/* 重载时自动刷新未编辑的 builtin-*，保留 userEdited:true 的自定义修改 */
const upgVars = {
  'kami-image-gen': {
    outfitTemplates: [
      { id: 'builtin-outfit-nude', name: '全裸', folder: '自定义文件夹', builtin: true, userEdited: false, parts: { dress: ['old nude'] }, uc: ['old'] },
      { id: 'builtin-outfit-bikini', name: '我的比基尼', folder: '日常与休闲', builtin: true, userEdited: true, parts: { dress: ['custom bikini'] }, uc: [] }
    ],
    charTemplates: []
  }
};
const upgLs = new Map();
const upgSvc = createKamiImageService({
  host: { setTimeout, clearTimeout, AbortController, CustomEvent: class {} },
  readVariables: () => upgVars,
  writeVariables: v => { Object.assign(upgVars, v); },
  localStorage: () => ({ getItem: k => upgLs.has(k) ? upgLs.get(k) : null, setItem: (k, v) => upgLs.set(k, String(v)), removeItem: k => upgLs.delete(k) }),
  tagCatalog: cat
});
const refreshedNude = upgSvc.bridge().get().outfitTemplates.find(o => o.id === 'builtin-outfit-nude');
const keptBikini = upgSvc.bridge().get().outfitTemplates.find(o => o.id === 'builtin-outfit-bikini');
ok(refreshedNude.parts.dress.includes('1.5::completely nude::') && refreshedNude.folder === '自定义文件夹', '未编辑内置模板自动刷新标签并保留用户文件夹');
ok(keptBikini.name === '我的比基尼' && keptBikini.parts.dress.includes('custom bikini'), 'userEdited:true 的内置模板不被升级覆盖');

/* 验证 slotApi 新增 listCharacters / listOutfits / compileSlot 及 editMode:'raw' 直改覆盖 */
const sa = upgSvc.slotApi();
ok(sa.listCharacters().some(c => c.id === 'builtin-faceless-male'), 'slotApi.listCharacters 返回内置角色');
ok(sa.listOutfits().some(o => o.id === 'builtin-outfit-topless'), 'slotApi.listOutfits 返回新增内置衣服串');
const testSlot = {
  slotKey: 's-test-raw', mesId: 0, swipeId: 0, source: 'postproc', index: 0,
  parsed: { scene: 'bedroom', negative: '', characters: [{ ref: 'builtin-faceless-male', outfit: 'builtin-outfit-topless', add: ['1.2::sweat::'], remove: [], prompt: 'standing' }] }
};
const compiled = sa.compileSlot(testSlot);
ok(compiled.baseCaption.includes('bedroom') && compiled.charCaptions[0].prompt.includes('topless') && compiled.charCaptions[0].prompt.includes('sweat'), 'compileSlot 按结构与 add 拼装完整提示词');
const rawPrev = sa.previewPrompt({
  ...testSlot,
  override: {
    editMode: 'raw',
    rawPrompt: { baseCaption: 'raw scene only', negativeCaption: 'raw neg', charCaptions: [{ prompt: '1.3::raw char::', uc: 'bad', center: { x: 0.3, y: 0.5 } }] }
  }
});
eq([rawPrev.baseCaption, rawPrev.negativeCaption, rawPrev.charCaptions[0].prompt, rawPrev.charCaptions[0].center], ['raw scene only', 'raw neg', '1.3::raw char::', { x: 0.3, y: 0.5 }], 'editMode:raw 直改原样发送不二次拼接');
upgSvc.shutdown();

/* ⑨ 自然语言描述段（prose）规范化 + 内置全裸增强 */
eq(tc.normalizeProseSegment('1.35::an ornate cloak, fastened with gold chains::', 0), {
  id: 'prose-1', label: '', text: 'an ornate cloak, fastened with gold chains', weight: 1.35, zone: 'all', enabled: true
}, '字符串简写自动抽离整段权重并保留段内逗号');
eq(tc.normalizeProseSegment({ id: 'p2', label: '引号清洗', text: '1.2::wearing "royal" badge 2::', zone: 'UPPER', enabled: true }, 1), {
  id: 'p2', label: '引号清洗', text: 'wearing royal badge 2', weight: 1.2, zone: 'upper', enabled: true
}, '对象规范化自动剥离英文双引号、嵌套权重与小写化 zone');
eq(tc.PROSE_ZONE_OPTIONS.map(o => o.value), ['all', 'head', 'neck', 'upper', 'lower', 'back'], 'PROSE_ZONE_OPTIONS 含 6 档适用区域');
eq(tc.normalizeProseSegment({ text: 'silver choker', zone: 'NECK' }, 0).zone, 'neck', 'normalizeProseSegment 支持 neck 区域并小写化');
eq(tc.formatProseSegment({ text: 'silver rune number 3', weight: 1.25, enabled: true }), '1.25::silver rune number 3 ::', 'formatProseSegment 数字结尾补空格防 :: 碰撞');
eq(tc.formatProseSegment({ text: 'disabled prose', weight: 1.4, enabled: false }), '', '停用 prose 段不输出');
const normCharProse = tc.normalizeVisualChar({
  id: 'c_p', name: '测试', prose: [{ label: '机械翼', text: 'articulated brass wings, layered glowing feathers', weight: 1.3, zone: 'back' }]
}, 'c_p');
eq(normCharProse.prose.length, 1, 'normalizeVisualChar 保留 prose');
eq(normCharProse.prose[0].zone, 'back', '保留 prose zone');
ok(nude.uc.includes('collar') && nude.uc.includes('sailor collar') && nude.uc.includes('straps') && nude.uc.includes('clothed'), '内置全裸 uc 已补全领口肩带与穿衣词');
ok(Array.isArray(nude.prose) && nude.prose.length === 1 && nude.prose[0].weight === 1.25, '内置全裸自带一条自然语言锁定段');

/* ⑩ 角色与衣服导入导出：v0.95 扁平叙事字段保留 + BOM/尾逗号/弯引号/TSP/SOLVE 互通 + 双作用域冲突重分配与持久化 */
{
  const fullNarr = {
    role: '女主角', tier: '核心', availability: 'active', faction: '侦探社',
    gender: '女', age: '21岁', appearance: '银发琥珀瞳', background: '港城侦探',
    publicPersona: '冷静克制', attire: '风衣', condition: '健康', mood: '警觉',
    action: '查案', motivation: '查清真相', plan: '夜探码头'
  };
  const norm12 = tc.normalizeVisualChar({
    id: 'c-12', name: '白露', folder: '主角组', builtin: true,
    traits: { gender: ['1girl'], hairColor: ['silver hair'] },
    prose: [{ text: 'wearing a silver compass pendant', weight: 1.2, zone: 'upper', enabled: true }],
    activeOutfitId: 'o-coat',
    ...fullNarr
  }, 'c-12');
  for (const [k, v] of Object.entries(fullNarr)) {
    eq(norm12[k], v, 'normalizeVisualChar 保留 v0.95 叙事字段 ' + k);
  }

  /* 导出→解析往返（全局模板 + SOLVE 聊天包装含 narrativeExtra） */
  const exportedChars = tc.exportCharactersData([
    norm12,
    {
      id: 'solve-ch-1',
      narrative: {
        name: '林月', ...fullNarr, location: '港口码头',
        secrets: { s1: { content: '藏着钥匙', exposed: false, knownBy: [] } },
        knowledge: { k1: { content: '船已封港', source: '守卫', type: '听闻' } }
      },
      visual: { name: '林月', folder: '港城组', builtin: true, kind: 'oc', traits: { eyes: ['amber eyes'] }, activeOutfitId: 'o-coat' }
    }
  ]);
  eq(exportedChars.format, 'kami-characters-v1', '角色导出格式标识正确');
  eq(exportedChars.characters.length, 2, '角色导出条数正确');
  ok(exportedChars.characters.every(c => c.builtin === false && !('userEdited' in c)), '角色导出剥离 builtin 与 userEdited');
  const reparsedChars = tc.parseCharactersImport(JSON.stringify(exportedChars));
  eq(reparsedChars[0].publicPersona, '冷静克制', '往返保留 publicPersona');
  eq(reparsedChars[0].appearance, '银发琥珀瞳', '往返保留 appearance');
  eq(reparsedChars[0].activeOutfitId, 'o-coat', '往返保留 activeOutfitId');
  eq(reparsedChars[1].narrativeExtra.location, '港口码头', 'SOLVE 角色往返保留 location');
  eq(reparsedChars[1].narrativeExtra.secrets.s1.content, '藏着钥匙', 'SOLVE 角色往返保留 secrets');
  eq(reparsedChars[1].narrativeExtra.knowledge.k1.content, '船已封港', 'SOLVE 角色往返保留 knowledge');

  /* 容错：BOM、尾逗号、中文弯引号、单对象、旧 TSP、拒绝衣服文件 */
  const looseChars = tc.parseCharactersImport('\uFEFF[{\u201cname\u201d:\u201c弯引号角色\u201d,\u201ctraits\u201d:{\u201chairColor\u201d:[\u201cblue hair\u201d],},},]');
  eq(looseChars[0].name, '弯引号角色', '角色导入兼容 BOM/弯引号/尾逗号');
  eq(tc.parseCharactersImport({ name: '单对象', traits: { gender: ['1girl'] } }).length, 1, '角色导入支持单对象');
  const tspParsed = tc.parseCharactersImport({ characters: [{ nameTrigger: 'tsp_alice', fandom: 'oc_world', hair: 'long hair', clothes: 'white shirt' }] });
  eq([tspParsed[0].name, tspParsed[0].nameTag, tspParsed[0].traits.extra], ['tsp_alice', 'tsp_alice', ['oc_world', 'long hair']], '角色导入兼容旧 TSP 字段并迁入 traits.extra');
  assert.throws(() => tc.parseCharactersImport({ format: 'kami-outfits-v1', outfits: [{ name: '裙子', parts: { bottom: ['skirt'] } }] }), /格式不支持/, '角色导入拒绝衣服 JSON');

  /* 衣服导出→解析往返（数组 + solveOutfits 字典） + 拒绝角色文件 */
  const expOutfits = tc.exportOutfitsData({
    'o-coat': { id: 'o-coat', name: '海风风衣', folder: '外套', builtin: true, parts: { outer: ['trench coat'] }, prose: [{ text: 'double-breasted wool coat', weight: 1.15, zone: 'upper' }], uc: ['shorts'] }
  });
  eq(expOutfits.format, 'kami-outfits-v1', '衣服导出格式标识正确');
  eq(expOutfits.outfits[0].builtin, false, '衣服导出剥离 builtin');
  const reparsedOutfits = tc.parseOutfitsImport(JSON.stringify(expOutfits));
  eq([reparsedOutfits[0].id, reparsedOutfits[0].folder, reparsedOutfits[0].parts.outer, reparsedOutfits[0].uc], ['o-coat', '外套', ['trench coat'], ['shorts']], '衣服导出解析往返完整');
  eq(tc.parseOutfitsImport({ 'o-map-1': { name: '礼服', parts: { dress: ['evening gown'] }, uc: [] } })[0].id, 'o-map-1', '衣服导入兼容 solveOutfits 字典格式');
  assert.throws(() => tc.parseOutfitsImport(exportedChars), /格式不支持/, '衣服导入拒绝角色 JSON');

  /* createKamiImageService 双作用域 importCharacters / importOutfits（tpl 持久化 + 冲突重命名 + activeOutfitId 保留 + chat 写入） */
  const ieVars = {};
  const ieLs = new Map();
  let ieSolveData = {
    narrative: { characters: { 'c-12': { name: '已有角色' } } },
    visual: {
      characters: { 'c-12': { id: 'c-12', name: '已有角色' } },
      outfits: { 'o-coat': { id: 'o-coat', name: '已有风衣', parts: {}, uc: [] } },
      folders: { characters: [], outfits: [] }
    },
    imagetags: {}
  };
  const ieCtrl = {
    getState: () => ({ data: ieSolveData }),
    subscribe: () => () => {},
    submit: async (op) => {
      for (const [p, v] of Object.entries(op.$set || {})) {
        const segs = p.split('.');
        let cur = ieSolveData;
        for (let i = 0; i < segs.length - 1; i++) { cur = cur[segs[i]] || (cur[segs[i]] = {}); }
        cur[segs[segs.length - 1]] = v;
      }
    }
  };
  const ieKernel = {
    abiVersion: 1, version: '1.0.0-test', isNative: true, engine: { z: fakeZ },
    openNamespace: () => ({
      controller: ieCtrl,
      sessions: { register: async () => {}, settled: async () => {}, subscribe: () => () => {}, getStatus: () => ({ phase: 'ready', chatId: 'ie-chat' }) },
      dispose: async () => {}
    })
  };
  const ieSolve = createKamiSolveBridge({ host: { __SOLVE_KERNEL__: ieKernel, SillyTavern: { getContext: () => ({ chat: [{}] }) } } });
  await ieSolve.connect();
  const makeIeSvc = () => createKamiImageService({
    host: { setTimeout, clearTimeout, AbortController, CustomEvent: class {} },
    readVariables: () => ieVars,
    writeVariables: v => { Object.assign(ieVars, v); },
    localStorage: () => ({ getItem: k => ieLs.has(k) ? ieLs.get(k) : null, setItem: (k, v) => ieLs.set(k, String(v)), removeItem: k => ieLs.delete(k) }),
    solve: ieSolve,
    tagCatalog: cat
  });

  const ieSvc1 = makeIeSvc();
  const ieBr1 = ieSvc1.bridge();
  eq(await ieBr1.importOutfits(reparsedOutfits, 'tpl'), 1, '导入 1 套全局衣服');
  eq(await ieBr1.importCharacters([reparsedChars[0], { ...reparsedChars[0], id: 'builtin-faceless-male', name: '碰撞内置ID' }], 'tpl'), 2, '导入 2 位全局角色');
  const tplCharHit = ieBr1.get().charTemplates.find(c => c.id === 'c-12');
  ok(tplCharHit && tplCharHit.activeOutfitId === 'o-coat' && tplCharHit.publicPersona === '冷静克制', '全局导入保留不冲突 ID、activeOutfitId 联动与 v0.95 叙事');
  ok(ieBr1.get().charFolders.includes('主角组') && ieBr1.get().outfitFolders.includes('外套'), '全局导入自动建文件夹');
  const builtinRenamed = ieBr1.get().charTemplates.find(c => c.name === '碰撞内置ID');
  ok(builtinRenamed && !builtinRenamed.id.startsWith('builtin-'), 'builtin-* 前缀自动重分配新 ID');
  ieSvc1.shutdown();

  const ieSvc2 = makeIeSvc();
  ok(ieSvc2.bridge().get().charTemplates.some(c => c.id === 'c-12' && c.appearance === '银发琥珀瞳'), '重载后导入角色与 v0.95 叙事完整持久化');
  ok(ieSvc2.bridge().get().outfitTemplates.some(o => o.id === 'o-coat' && o.folder === '外套'), '重载后导入衣服与文件夹完整持久化');

  /* 导入到当前聊天（验证冲突改名 + 不冲突保留 + narrativeExtra 写入 + 文件夹创建） */
  eq(await ieSvc2.bridge().importOutfits([{ ...reparsedOutfits[0], name: '冲突风衣' }, { id: 'o-new-dress', name: '新礼服', folder: '礼服组', parts: { dress: ['dress'] }, uc: [] }], 'chat'), 2, '导入 2 套聊天衣服');
  eq(ieSolve.getVisualOutfits()['o-coat'].name, '已有风衣', '聊天导入不覆盖同名 ID 现有衣服');
  ok(ieSolve.getVisualOutfits()['o-new-dress'] && ieSolve.getVisualFolders().outfits.includes('礼服组'), '聊天衣服保留不冲突 ID 并自动创建文件夹');
  eq(await ieSvc2.bridge().importCharacters([reparsedChars[0], reparsedChars[1]], 'chat'), 2, '导入 2 位聊天角色');
  eq(ieSolve.getNarrativeCharacters()['c-12'].name, '已有角色', '聊天导入不覆盖已有角色 ID');
  ok(ieSolve.getAllCharacters().some(c => c.narrative?.name === '白露' && c.id !== 'c-12'), '冲突角色自动分配新 ID 保留双方');
  eq(ieSolve.getNarrativeCharacters()['solve-ch-1'].location, '港口码头', '聊天角色完整写入 narrativeExtra');
  eq(ieSolve.getNarrativeCharacters()['solve-ch-1'].secrets.s1.content, '藏着钥匙', '聊天角色完整写入 secrets');
  ok(ieSolve.getVisualFolders().characters.includes('港城组'), '聊天导入角色自动创建文件夹');

  ieSvc2.shutdown();
  await ieSolve.dispose();
}

/* ⑦ matchFandomHints 词库自动查表（纯原创零污染 + SAO 多形态与同名消歧 + 远程词库命中 + normalizeVisualChar 纠偏） */
{
  const normMisFandom = tc.normalizeVisualChar({ id: 'a1', kind: 'oc', name: '亚丝娜', nameTag: 'Asuna_(Sword_Art_Online)', copyright: 'Sword_Art_Online' });
  eq([normMisFandom.kind, normMisFandom.nameTag, normMisFandom.copyright], ['fandom', 'asuna (sword art online)', 'sword art online'], 'normalizeVisualChar 自动纠偏同人 kind 并规范下划线');
  const normPureOc = tc.normalizeVisualChar({ id: 'o1', kind: 'oc', name: '原创', nameTag: 'alice_oc', copyright: '' });
  eq([normPureOc.kind, normPureOc.nameTag], ['oc', 'alice_oc'], 'normalizeVisualChar 保留纯 OC 自定义 nameTag');

  const hCat = tc.createKamiTagCatalogService({ db: fakeDb, fetcher: fakeFetch });
  await hCat.syncRemoteDict('copyright');
  await hCat.syncRemoteDict('character');
  eq(hCat.matchFandomHints({ entityNames: ['林月'], contextText: '原创都市雨巷故事' }), [], '纯原创上下文返回空候选，零污染');

  const saoHints = hCat.matchFandomHints({ entityNames: ['朝田诗乃', '明日奈'], contextText: '这里是刀剑神域世界线，大家刚从 GGO 回到现实咖啡馆。', limit: 8 });
  ok(saoHints.some(h => h.nameTag === 'asada shino' && h.copyright === 'sword art online'), 'SAO 上下文命中现实朝田诗乃');
  ok(saoHints.some(h => h.nameTag === 'sinon' && h.copyright === 'sword art online'), 'SAO 上下文同时列出 GGO 诗乃形态供副模型区分');
  ok(saoHints.some(h => h.nameTag === 'asuna (sao)'), 'SAO 上下文下「明日奈」命中 sword art online 版本');
  ok(!saoHints.some(h => h.nameTag === 'asuna (blue archive)'), 'SAO 上下文下排除 blue archive 同名明日奈');

  const remoteHints = hCat.matchFandomHints({ entityNames: ['测试英雄'], contextText: '测试作品剧情' });
  ok(remoteHints.some(h => h.nameTag === 'custom hero (test series)' && h.copyright === 'test series'), '远程同步词库也可命中 matchFandomHints');
}

/* ⑧ 方案 A：远程同人库作品多级反查 / 别名归一化 / 形态词防误撞 / 基础角色继承 / searchCopyrights 别名搜索 */
{
  const planADict = new Map();
  const planADb = {
    getTagDict: async id => planADict.get(id) || null,
    putTagDict: async rec => { planADict.set(rec.id, rec); return rec; },
    deleteTagDict: async id => { planADict.delete(id); return true; },
    listTagDictMeta: async () => [...planADict.values()].map(r => ({ id: r.id, etag: r.etag, updatedAt: r.updatedAt, source: r.source, count: r.count }))
  };
  const copyCsvA = [
    'tag,category,aliases,zh,count,notes',
    'touhou,3,Touhou Project|东方,东方Project,1088705,弹幕射击',
    'ghost_of_(series),3,ghost,幽灵系列,50,干扰冷门作品别名',
    'sword_art_online,3,SAO,刀剑神域,19166,虚拟现实轻小说',
    'kantai_collection,3,kancolle|舰娘,舰队Collection,500000,舰娘',
    'fate_(series),3,Fate,Fate系列,400000,Fate',
    'fate/grand_order,3,FGO|Fate/Grand Order,命运-冠位指定,300000,FGO',
    'mahou_shoujo_madoka_magica,3,madoka_magica|魔圆,魔法少女小圆,120000,魔法少女',
    'hololive,3,Hololive|ホロライブ,hololive,250000,VTuber',
    'example_remote_work,3,示例别名,示例远程作品,8000,测试'
  ].join('\n');
  const charCsvA = [
    'tag,category,aliases,zh,count,notes',
    'remote_book_char,4,,书名号测试角色,3000,《魔法少女小圆》中的远程测试角色',
    'remote_zh_paren_char,4,,括号测试角色（示例远程作品）,2500,无书名号简介',
    'remote_alias_cp_char,4,alias_role_(example_remote_work)|别名,别名测试角色,2200,无书名号简介',
    'remote_holo_vtuber,4,,远程虚拟主播,5000,hololive EN 的虚拟YouTuber',
    'asuna_(sao),4,yuuki_asuna|结城明日奈,亚丝娜（刀剑神域）,6078,《刀剑神域》的女主角',
    'admiral_(kancolle),4,teitoku,提督（舰队Collection）,38988,《舰队Collection》的玩家角色',
    'artoria_pendragon_(fate),4,saber,阿尔托莉雅·潘德拉贡（Fate系列）,46018,《Fate》系列骑士王',
    'konpaku_youmu_(ghost),4,半灵,魂魄妖梦（半灵）,22784,《东方Project》中魂魄妖梦的幽灵半身',
    'fujimaru_ritsuka_(female),4,咕哒子,藤丸立香（女）,15000,《Fate/Grand Order》的女主人公',
    'kaname_madoka,4,小圆,鹿目圆,29627,《魔法少女小圆》的主角',
    'kaname_madoka_(magical_girl),4,,鹿目圆（魔法少女形态）,9000,鹿目圆变身魔法少女后的姿态'
  ].join('\n');
  const planAFetch = async (url) => {
    const u = String(url);
    const body = u.includes('copyright.csv') ? copyCsvA : charCsvA;
    return { ok: true, status: 200, headers: { get: () => 'W/"a1"' }, text: async () => body };
  };
  const aCat = tc.createKamiTagCatalogService({ db: planADb, fetcher: planAFetch });
  await aCat.syncRemoteDict('copyright');
  await aCat.syncRemoteDict('character');

  const findChar = (tag) => aCat.searchFandomCharacters(tag, { limit: 12 }).find(x => x.tag === tag);
  eq([findChar('remote book char')?.copyright, findChar('remote book char')?.copyrightZh], ['mahou shoujo madoka magica', '魔法少女小圆'], '无括号远程角色通过 notes 《...》 反查作品');
  eq([findChar('remote zh paren char')?.copyright, findChar('remote zh paren char')?.copyrightZh], ['example remote work', '示例远程作品'], '无括号远程角色通过中文名末尾（...）反查作品');
  eq([findChar('remote alias cp char')?.copyright, findChar('remote alias cp char')?.copyrightZh], ['example remote work', '示例远程作品'], '无括号远程角色通过 aliases (...) 反查作品');
  eq([findChar('remote holo vtuber')?.copyright, findChar('remote holo vtuber')?.copyrightZh], ['hololive', 'hololive'], '无括号远程角色通过无书名号关键词识别 hololive');

  eq([findChar('asuna (sao)')?.copyright, findChar('asuna (sao)')?.copyrightZh], ['sword art online', '刀剑神域'], 'asuna (sao) 归一化为 sword art online');
  eq([findChar('admiral (kancolle)')?.copyright, findChar('admiral (kancolle)')?.copyrightZh], ['kantai collection', '舰队Collection'], 'admiral (kancolle) 归一化为 kantai collection');
  eq([findChar('artoria pendragon (fate)')?.copyright, findChar('artoria pendragon (fate)')?.copyrightZh], ['fate (series)', 'Fate系列'], 'artoria pendragon (fate) 归一化为 fate (series)');

  eq([findChar('konpaku youmu (ghost)')?.copyright, findChar('konpaku youmu (ghost)')?.copyrightZh], ['touhou', '东方Project'], 'konpaku youmu (ghost) 不会被冷门 ghost 别名误撞，正确识别为 touhou');
  eq([findChar('fujimaru ritsuka (female)')?.copyright, findChar('fujimaru ritsuka (female)')?.copyrightZh], ['fate/grand order', '命运-冠位指定'], 'fujimaru ritsuka (female) 识别为 fate/grand order');

  eq([findChar('kaname madoka (magical girl)')?.copyright, findChar('kaname madoka (magical girl)')?.copyrightZh], ['mahou shoujo madoka magica', '魔法少女小圆'], 'kaname madoka (magical girl) 继承基础角色作品');

  ok(aCat.searchCopyrights('SAO').some(x => x.tag === 'sword art online'), 'searchCopyrights 支持英文缩写别名 SAO');
  ok(aCat.searchCopyrights('舰娘').some(x => x.tag === 'kantai collection'), 'searchCopyrights 支持中文别名 舰娘');

  const aHints = aCat.matchFandomHints({ entityNames: ['书名号测试角色', '鹿目圆'], contextText: '在魔法少女小圆的世界里战斗', limit: 8 });
  ok(aHints.some(h => h.nameTag === 'remote book char' && h.copyright === 'mahou shoujo madoka magica'), 'matchFandomHints 利用反查后的远程作品 Tag 命中');
  ok(aHints.some(h => h.nameTag === 'kaname madoka' && h.copyright === 'mahou shoujo madoka magica'), 'matchFandomHints 正确归属基础角色作品');
}

console.log('✓ 标签超市与结构化角色/衣柜：' + count + ' 项通过');
