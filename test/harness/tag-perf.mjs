import assert from 'node:assert/strict';
import { createKamiTagCatalogService } from '../../src/scripts/_tag-catalog.js';

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };
const tick = () => new Promise((r) => setTimeout(r, 5));

/* 构造 3 万条通用词 + 3.5 千条角色词 + 作品词，验证索引后的检索结果、缓存与加载顺序。 */
const general = [];
for (let i = 0; i < 30000; i++) {
  general.push(['artist style ' + i, '画师风格' + i, 'alias' + i + '|pen' + i, 30000 - i, 'note ' + i]);
}
const characters = [];
for (let i = 0; i < 3500; i++) {
  characters.push(['hero_' + i + ' (series ' + (i % 20) + ')', '英雄' + i, 'hero' + i, 3500 - i, '']);
}
const copyrights = [];
for (let i = 0; i < 300; i++) { copyrights.push(['series ' + i, '系列' + i]); }

const records = {
  general: { id: 'general', etag: 'eg', updatedAt: 100, source: 'remote', count: general.length, entries: general },
  character: { id: 'character', etag: 'ec', updatedAt: 100, source: 'remote', count: characters.length, entries: characters },
  copyright: { id: 'copyright', etag: 'ep', updatedAt: 100, source: 'remote', count: copyrights.length, entries: copyrights }
};
let metaCalls = 0;
const getCalls = [];
const db = {
  listTagDictMeta: async () => { metaCalls++; return Object.values(records).map(({ entries, ...meta }) => meta); },
  getTagDict: async (id) => { getCalls.push(id); return { ...records[id] }; },
  putTagDict: async (rec) => { records[rec.id] = rec; return rec; },
  deleteTagDict: async (id) => { delete records[id]; return true; }
};

const catalog = createKamiTagCatalogService({ db, host: {}, onChanged() { } });
await tick();
eq(metaCalls, 1, '启动时只列举一次词库元数据');
eq(getCalls.slice().sort(), ['character', 'copyright', 'general'], '三份词库各按需读取一次（并行）');
eq(catalog.status().dicts.general.count, 30000, 'hydrate 后词库数量正确');

/* 中英文、别名检索与限量 */
const hit = catalog.searchTags('画师风格29999', { limit: 8 });
eq([hit[0].tag, hit[0].zh, hit.length <= 8], ['artist style 29999', '画师风格29999', true], '中文精确命中仍排在首位');
const aliasHit = catalog.searchTags('alias29999', { limit: 8 });
eq(aliasHit[0].tag, 'artist style 29999', '别名检索仍可用');
const prefix = catalog.searchTags('artist style 2999', { limit: 8 });
ok(prefix.length === 8 && prefix.every((x) => x.tag.startsWith('artist style 2999')), '前缀检索按数量限量返回');
const sameRef = catalog.searchTags('画师风格29999', { limit: 8 }) === hit;
ok(sameRef, '相同检索条件复用限量结果缓存，不重复扫描大词库');
const allTop = catalog.searchTags('', { category: 'all', limit: 80 });
eq(allTop.length, 80, '无搜索词时仍返回指定限量');
eq(allTop[0].tag, 'artist style 0', '无搜索词时按热度取前若干条');
eq(catalog.searchTags('', { category: 'hairColor', limit: 200 }).every((x) => x.category === 'hairColor'), true, '分类货架筛选保持');
eq(catalog.lookupZh('artist style 29999').zh, '画师风格29999', '中文释义索引在 hydrate 后可用');

const chinese = catalog.searchFandomCharacters('英雄2999', { limit: 8 });
eq([chinese[0].tag, chinese[0].zh], ['hero_2999 (series 19)', '英雄2999'], '同人角色中文检索命中');
const aliasChar = catalog.searchFandomCharacters('hero2999', { limit: 8 });
eq(aliasChar[0].tag, 'hero_2999 (series 19)', '同人角色别名检索命中');
const manyChars = catalog.searchFandomCharacters('', { limit: 40 });
ok(manyChars.length === 40 && catalog.searchFandomCharacters('', { limit: 40 }) === manyChars, '同人角色无词时按热度限量并复用缓存');
eq(catalog.searchFandomCharacters('', { limit: 40 })[0].tag, 'hatsune miku', '同人角色无词时内置高热角色优先，其余按热度补齐');
const works = catalog.searchCopyrights('系列299', { limit: 30 });
eq(works[0], { tag: 'series 299', zh: '系列299' }, '作品检索仍可用并复用索引');
ok(catalog.searchCopyrights('系列299', { limit: 30 }) === works, '作品检索结果缓存');

/* 词库导入后立即可检索，且覆盖同一 kind 的旧数据 */
const imported = JSON.stringify([{ tag: 'custom import 1', zh: '导入自定 1' }, { tag: 'custom import 2', zh: '导入自定 2' }]);
const r = await catalog.loadCustomDict('general', imported);
eq([r.ok, catalog.status().dicts.general.count], [true, 2], '导入词库后状态更新为新词条数量');
eq(catalog.searchTags('artist style 0', { limit: 5 }).some((x) => x.tag === 'artist style 0'), false, '旧通用词库在导入后被替换（旧词条查不到）');
const importedHit = catalog.searchTags('custom import 1', { limit: 5 });
eq([importedHit[0].tag, importedHit[0].zh], ['custom import 1', '导入自定 1'], '导入完成后新词条立即可检索');

/* 迟到的启动读取不能覆盖已导入的新词库 */
{
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const oldRecords = {
    general: { id: 'general', etag: 'old', updatedAt: 1, source: 'old', count: 1, entries: [['old style', '旧词', '', 1, '']] }
  };
  const slowDb = {
    listTagDictMeta: async () => [{ id: 'general', etag: 'old', updatedAt: 1, source: 'old', count: 1 }],
    getTagDict: async (id) => { await gate; return { ...oldRecords[id] }; },
    putTagDict: async () => { }, deleteTagDict: async () => true
  };
  const slow = createKamiTagCatalogService({ db: slowDb, host: {}, onChanged() { } });
  const load = await slow.loadCustomDict('general', JSON.stringify([{ tag: 'fresh style', zh: '新词' }, { tag: 'fresh style 2', zh: '新词2' }]));
  eq(load.ok, true, '启动读取未完成时允许先导入词库');
  release();
  await tick();
  eq(slow.status().dicts.general.count, 2, '迟到的旧读取不覆盖导入后的词库状态');
  eq(slow.searchTags('old style', { limit: 5 }).some((x) => x.tag === 'old style'), false, '迟到的旧读取不覆盖新导入词库');
  eq(slow.searchTags('fresh style', { limit: 5 })[0].zh, '新词', '新导入词条在迟到读取之后仍可检索');
}
console.log('✓ 标签词库性能（索引检索 / 限量缓存 / 并行加载 / 导入覆盖安全）：' + count + ' 项通过');
