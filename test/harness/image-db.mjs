import assert from 'node:assert/strict';
import { createKamiImageDb } from '../../src/scripts/_image-db.js';

/* 轻量内存 IndexedDB 替身（只为离线测试事务、索引与引用保护逻辑） */
function createFakeIdb() {
  const dbs = new Map();
  const makeReq = (fn) => {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => {
      try { req.result = fn(req); req.onsuccess && req.onsuccess({ target: req }); }
      catch (e) { req.error = e; req.onerror && req.onerror({ target: req }); }
    });
    return req;
  };
  return {
    open(name) {
      const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      queueMicrotask(() => {
        let stores = dbs.get(name);
        const isNew = !stores;
        if (!stores) { stores = new Map(); dbs.set(name, stores); }
        const db = {
          objectStoreNames: { contains: n => stores.has(n) },
          createObjectStore: (n, opts) => { const s = { keyPath: opts?.keyPath || 'id', map: new Map(), createIndex: () => {} }; stores.set(n, s); return s; },
          close() {},
          transaction(names) {
            const tx = { oncomplete: null, onerror: null, onabort: null, abort() { tx.onabort && tx.onabort(); } };
            let pending = 0, ended = false, scheduleTimer = null;
            const checkDone = () => {
              if (ended || pending > 0) { return; }
              if (scheduleTimer) { clearTimeout(scheduleTimer); }
              scheduleTimer = setTimeout(() => {
                if (!ended && pending === 0) { ended = true; tx.oncomplete && tx.oncomplete(); }
              }, 0);
            };
            tx.objectStore = (sn) => {
              const st = stores.get(sn);
              const wrap = (fn) => {
                pending++;
                const req2 = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  try { req2.result = fn(); req2.onsuccess && req2.onsuccess({ target: req2 }); }
                  catch (e) { req2.error = e; req2.onerror && req2.onerror({ target: req2 }); }
                  finally { pending--; checkDone(); }
                });
                return req2;
              };
              return {
                put: v => wrap(() => { st.map.set(v[st.keyPath], structuredClone(v)); return v[st.keyPath]; }),
                get: k => wrap(() => structuredClone(st.map.get(k))),
                getAll: () => wrap(() => Array.from(st.map.values()).map(v => structuredClone(v))),
                delete: k => wrap(() => { st.map.delete(k); })
              };
            };
            checkDone();
            return tx;
          }
        };
        req.result = db;
        if (isNew && req.onupgradeneeded) { req.onupgradeneeded({ target: req }); }
        req.onsuccess && req.onsuccess({ target: req });
      });
      return req;
    }
  };
}

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const db = createKamiImageDb({ indexedDB: createFakeIdb(), dbName: 'test-img-db' });

const s1 = await db.saveGeneratedImage({ slotKey: 'c1:f1:w:0', blob: new Blob(['aaa']), mime: 'image/png', width: 832, height: 1216, chatId: 'c1', mesIndex: 1 });
const s2 = await db.saveGeneratedImage({ slotKey: 'c1:f1:w:0', blob: new Blob(['bbbb']), mime: 'image/png', width: 832, height: 1216, chatId: 'c1', mesIndex: 1 });
const s3 = await db.saveGeneratedImage({ slotKey: 'c1:f1:w:0', blob: new Blob(['ccccc']), mime: 'image/png', width: 832, height: 1216, chatId: 'c1', mesIndex: 1 });
eq(s3.slot.history.length, 3, '保存全部重 roll 历史');
eq(s3.slot.activeImageId, s3.image.id);

/* 建多个相册并收藏 s2 */
const gal1 = await db.createGallery({ name: '精选', imageIds: [s2.image.id] });
const gal2 = await db.createGallery({ name: '备用' });
await db.addImagesToGallery(gal2.id, [s2.image.id]);
eq((await db.listGalleries()).length, 2, '支持多个相册');

/* 删槽位里的 s2：因为相册引用了它，原图实体必须保留！ */
const rm2 = await db.deleteSlotReroll('c1:f1:w:0', s2.image.id);
eq([rm2.removedFromSlot, rm2.deletedImage, rm2.keptByGallery], [true, false, true], '相册引用保护原图不被槽位删除');
assert.ok(await db.getImage(s2.image.id), 's2 原图仍在'); count++;

/* 删槽位里的 s1：未入相册，原图应物理删除 */
const rm1 = await db.deleteSlotReroll('c1:f1:w:0', s1.image.id);
eq([rm1.removedFromSlot, rm1.deletedImage, rm1.keptByGallery], [true, true, false]);
eq(await db.getImage(s1.image.id), undefined, '未收藏图同步物理删除');

/* 清理缓存：严格跳过相册图片 s2，删除未收藏的 s3 */
const stBefore = await db.stats();
eq([stBefore.cacheCount, stBefore.protectedCount], [1, 1]);
const cleared = await db.clearCache();
eq([cleared.deletedCount, cleared.skippedProtectedCount], [1, 1], '清缓存跳过相册保护图片');
assert.ok(await db.getImage(s2.image.id), '清缓存后相册图片 s2 仍在'); count++;
eq(await db.getImage(s3.image.id), undefined, '清缓存后临时图片 s3 已删');

/* 从全部相册移出（彻底取消收藏） */
const gal3 = await db.createGallery({ name: '临时3', imageIds: [s2.image.id] });
const rmAll = await db.removeImageFromAllGalleries(s2.image.id);
eq(rmAll.removedFrom, 3, 'removeImageFromAllGalleries 从全部相册移除');
await db.addImagesToGallery(gal1.id, [s2.image.id]);
await db.addImagesToGallery(gal2.id, [s2.image.id]);
await db.deleteGallery(gal3.id, { deleteUnusedImages: false });

/* 词库缓存读写 */
await db.putTagDict({ id: 'general', etag: 'W/"abc"', updatedAt: 1000, source: 'test', count: 2, entries: [['long hair', '长发', '', 100, '']] });
const dm = await db.listTagDictMeta();
eq([dm.length, dm[0].id, dm[0].etag, dm[0].count], [1, 'general', 'W/"abc"', 2], 'listTagDictMeta 只返元数据');
eq((await db.getTagDict('general')).entries.length, 1);
await db.deleteTagDict('general');
eq(await db.getTagDict('general'), null);

/* 解散 gal1 留图，再删 gal2 并清理孤儿图 */
await db.deleteGallery(gal1.id, { deleteUnusedImages: false });
assert.ok(await db.getImage(s2.image.id), '解散留图保留原图'); count++;
const dg2 = await db.deleteGallery(gal2.id, { deleteUnusedImages: true });
eq(dg2.deletedUnusedImages, 1, '删除最后相册并清理未引用图');
eq(await db.getImage(s2.image.id), undefined);

console.log('✓ 图片数据库与多相册画廊：' + count + ' 项通过');
