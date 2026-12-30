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
eq(cleared.deletedIds, [s3.image.id], 'clearCache 返回 deletedIds 供前端失效缓存');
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

/* 预览图（source: 'preview'）：默认不进画廊历史流、清缓存跳过保护、deleteSlot 清理孤立图 */
const pv = await db.saveGeneratedImage({ slotKey: 'preview:artist:p1', blob: new Blob(['prev']), mime: 'image/png', width: 832, height: 1216, chatId: '', mesIndex: -1, source: 'preview' });
const stWithPrev = await db.stats();
eq([stWithPrev.totalCount, stWithPrev.protectedCount, stWithPrev.previewCount], [1, 1, 1], 'stats() 将 preview 单独统计，不虚增 totalCount / protectedCount');
assert.ok(stWithPrev.previewBytes >= 4, 'stats() 返回 previewBytes'); count++;
eq((await db.listImages({})).items.some(x => x.id === pv.image.id), false, 'listImages 默认排除预览图');
eq((await db.listImages({ includePreviews: true })).items.some(x => x.id === pv.image.id), true, 'includePreviews:true 时可读取预览图');
const pvClear = await db.clearCache();
assert.ok(pvClear.skippedProtectedCount >= 1 && !!(await db.getImage(pv.image.id)), '清缓存跳过保护预览图'); count++;
const pvDel = await db.deleteSlot('preview:artist:p1');
eq([pvDel.deletedSlot, pvDel.deletedImages.includes(pv.image.id)], [true, true], 'deleteSlot 删除槽位并清理孤立预览图');
eq(await db.getImage(pv.image.id), undefined);

/* deleteSlotsByPrefix：按楼层前缀批量清理，跳过相册保护图，不影响其他楼层或 wrapper 槽位 */
const pf1 = await db.saveGeneratedImage({ slotKey: 'chatA:f3_s0:p:img1', blob: new Blob(['f3-1']), mime: 'image/png', width: 512, height: 512, chatId: 'chatA', mesIndex: 3, source: 'postproc' });
const pf2 = await db.saveGeneratedImage({ slotKey: 'chatA:f3_s0:p:img2', blob: new Blob(['f3-2']), mime: 'image/png', width: 512, height: 512, chatId: 'chatA', mesIndex: 3, source: 'postproc' });
const pfOther = await db.saveGeneratedImage({ slotKey: 'chatA:f4_s0:p:img1', blob: new Blob(['f4-1']), mime: 'image/png', width: 512, height: 512, chatId: 'chatA', mesIndex: 4, source: 'postproc' });
const pfWrap = await db.saveGeneratedImage({ slotKey: 'chatA:f3_s0:w:0', blob: new Blob(['f3-w0']), mime: 'image/png', width: 512, height: 512, chatId: 'chatA', mesIndex: 3, source: 'wrapper' });
const pfGal = await db.createGallery({ name: '保护相册', imageIds: [pf2.image.id] });
const pfRes = await db.deleteSlotsByPrefix('chatA:f3_s0:p:');
eq(pfRes.deletedSlots.sort(), ['chatA:f3_s0:p:img1', 'chatA:f3_s0:p:img2'], 'deleteSlotsByPrefix 命中同前缀全部槽位');
eq(pfRes.deletedImages, [pf1.image.id], '未收藏旧图被物理删除，相册保护图保留');
eq(await db.getSlot('chatA:f3_s0:p:img1'), undefined);
eq(await db.getImage(pf1.image.id), undefined);
assert.ok(!!(await db.getImage(pf2.image.id)), '被相册收藏的旧图仍保留'); count++;
assert.ok(!!(await db.getSlot('chatA:f4_s0:p:img1')) && !!(await db.getImage(pfOther.image.id)), '其他楼层槽位不受影响'); count++;
assert.ok(!!(await db.getSlot('chatA:f3_s0:w:0')) && !!(await db.getImage(pfWrap.image.id)), '同楼层 wrapper 槽位不受影响'); count++;
await db.deleteGallery(pfGal.id, { deleteUnusedImages: true });

/* 解散 gal1 留图，再删 gal2 并清理孤儿图 */
await db.deleteGallery(gal1.id, { deleteUnusedImages: false });
assert.ok(await db.getImage(s2.image.id), '解散留图保留原图'); count++;
const dg2 = await db.deleteGallery(gal2.id, { deleteUnusedImages: true });
eq(dg2.deletedUnusedImages, 1, '删除最后相册并清理未引用图');
eq(dg2.deletedIds, [s2.image.id], 'deleteGallery 返回 deletedIds');
const delTmp = await db.saveGeneratedImage({ slotKey: 'tmp:del', blob: new Blob(['del']), mime: 'image/png', width: 64, height: 64, chatId: 'c1', mesIndex: 9, source: 'wrapper' });
const delRes = await db.deleteImages([delTmp.image.id]);
eq([delRes.deletedCount, delRes.deletedIds], [1, [delTmp.image.id]], 'deleteImages 返回 deletedIds');
eq(await db.getImage(s2.image.id), undefined);

/* IndexedDB v3：title / charRefs 与 listImages({ charRef }) 过滤 */
const cr1 = await db.saveGeneratedImage({ slotKey: 'cRef:f1:p:a', blob: new Blob(['r1']), mime: 'image/png', width: 512, height: 512, chatId: 'cRef', mesIndex: 1, source: 'postproc', title: '雨夜回眸', charRefs: ['lin_yue', 'su_yu'] });
const cr2 = await db.saveGeneratedImage({ slotKey: 'cRef:f2:p:b', blob: new Blob(['r2']), mime: 'image/png', width: 512, height: 512, chatId: 'cRef', mesIndex: 2, source: 'postproc', title: '港口背影', charRefs: ['su_yu'] });
eq([cr1.image.title, cr1.image.charRefs], ['雨夜回眸', ['lin_yue', 'su_yu']], 'v3 保存 title 与 charRefs');
eq((await db.listImages({ charRef: 'lin_yue' })).items.map(x => x.id), [cr1.image.id], 'listImages 支持按 charRef 过滤 lin_yue');
eq((await db.listImages({ charRef: 'su_yu' })).items.map(x => x.id).sort(), [cr1.image.id, cr2.image.id].sort(), 'listImages 支持按 charRef 过滤 su_yu');

console.log('✓ 图片数据库与多相册画廊：' + count + ' 项通过');
