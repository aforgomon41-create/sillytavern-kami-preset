import assert from 'node:assert/strict';
import * as naiPure from '../../src/scripts/_nai-pure.js';
import { createKamiImageDb } from '../../src/scripts/_image-db.js';
import { createKamiImageService } from '../../src/scripts/_image-service.js';
Object.assign(globalThis, naiPure);

/* 本文件专属的轻量 IndexedDB 替身：
 * - 支持版本升级事务、openCursor（含 update/continue）、索引（含 multiEntry）、getAll/get/put/delete。
 * - 记录每个请求读到的仓库名，便于断言列表/统计不会访问原图载荷表。 */
function createTestIdb() {
  const dbs = new Map();
  const log = [];
  const clone = (v) => (v === undefined ? undefined : structuredClone(v));
  const makeReq = () => ({ result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null });
  const valueAt = (obj, path) => String(path).split('.').reduce((cur, key) => (cur == null ? undefined : cur[key]), obj);

  function makeStore(tx, store, sn) {
    const api = {
      keyPath: store.keyPath,
      indexNames: { contains: (n) => store.indexes.has(n) },
      createIndex: (n, kp, o) => { store.indexes.set(n, { keyPath: kp, multiEntry: !!o?.multiEntry }); },
      put: (v) => tx._request(() => { log.push({ op: 'put', store: sn }); const key = valueAt(v, store.keyPath); store.records.set(key, clone(v)); return key; }),
      get: (k) => tx._request(() => { log.push({ op: 'get', store: sn }); const v = store.records.get(k); return v === undefined ? undefined : clone(v); }),
      getAll: () => tx._request(() => { log.push({ op: 'getAll', store: sn }); return Array.from(store.records.values()).map(clone); }),
      delete: (k) => tx._request(() => { log.push({ op: 'delete', store: sn }); store.records.delete(k); }),
      openCursor: () => {
        tx._pending++;
        const req = makeReq();
        const keys = Array.from(store.records.keys());
        let idx = 0;
        const release = () => { tx._pending--; tx._check(); };
        const emit = () => {
          if (tx._done) { return; }
          if (idx >= keys.length) {
            req.result = null;
            try { req.onsuccess && req.onsuccess({ target: req }); } finally { release(); }
            return;
          }
          const key = keys[idx++];
          let continued = false, finished = false;
          const finish = () => { if (!finished) { finished = true; release(); } };
          const cursor = {
            get value() { const v = store.records.get(key); return v === undefined ? undefined : clone(v); },
            update(v) { store.records.set(key, clone(v)); return { result: key }; },
            delete() { store.records.delete(key); return { result: undefined }; },
            continue() {
              if (continued) { return; }
              continued = true;
              queueMicrotask(() => { if (!tx._done) { emit(); } else { finish(); } });
            }
          };
          req.result = cursor;
          try { req.onsuccess && req.onsuccess({ target: req }); } catch (e) { tx._abort(e); finish(); return; }
          queueMicrotask(() => { if (!continued) { finish(); } });
        };
        queueMicrotask(emit);
        return req;
      }
    };
    api.index = (name) => {
      const def = store.indexes.get(name);
      if (!def) { throw new Error('missing index ' + name); }
      return {
        getAll: (query) => tx._request(() => {
          log.push({ op: 'indexGetAll', store: sn, index: name });
          const out = [];
          for (const rec of store.records.values()) {
            const v = valueAt(rec, def.keyPath);
            if (def.multiEntry && Array.isArray(v)) {
              if (v.some((x) => x === query)) { out.push(clone(rec)); }
            } else if (v === query) {
              out.push(clone(rec));
            }
          }
          return out;
        })
      };
    };
    return api;
  }

  function makeTx(state, storeNames, mode) {
    const tx = { oncomplete: null, onerror: null, onabort: null, error: null, _pending: 0, _done: false, _timer: null };
    tx._check = () => {
      if (tx._done || tx._pending > 0) { return; }
      if (tx._timer) { clearTimeout(tx._timer); }
      tx._timer = setTimeout(() => {
        if (!tx._done && tx._pending === 0) {
          tx._done = true;
          if (mode === 'versionchange') { tx._finishUpgrade && tx._finishUpgrade(); }
          tx.oncomplete && tx.oncomplete({ target: tx });
        }
      }, 0);
    };
    tx._abort = (err) => {
      if (tx._done) { return; }
      tx._done = true;
      tx.error = err || new Error('abort');
      tx.onabort && tx.onabort({ target: tx });
    };
    tx.abort = () => tx._abort(tx.error);
    tx._request = (fn) => {
      tx._pending++;
      const r = makeReq();
      queueMicrotask(() => {
        try {
          r.result = fn();
          if (r.onsuccess) { r.onsuccess({ target: r }); }
        } catch (e) {
          r.error = e;
          if (r.onerror) { r.onerror({ target: r }); }
        }
        tx._pending--;
        tx._check();
      });
      return r;
    };
    if (storeNames !== null) {
      const names = typeof storeNames === 'string' ? [storeNames] : Array.from(storeNames);
      for (const n of names) { if (!state.stores.has(n)) { throw new Error('missing store ' + n); } }
    }
    tx.objectStore = (sn) => {
      const store = state.stores.get(sn);
      if (!store) { throw new Error('missing store ' + sn); }
      return makeStore(tx, store, sn);
    };
    tx._check();
    return tx;
  }

  function createObjectStore(state, name, opts) {
    const store = { keyPath: (opts && opts.keyPath) || 'id', records: new Map(), indexes: new Map() };
    state.stores.set(name, store);
    return {
      keyPath: store.keyPath,
      indexNames: { contains: (n) => store.indexes.has(n) },
      createIndex: (n, kp, o) => { store.indexes.set(n, { keyPath: kp, multiEntry: !!(o && o.multiEntry) }); }
    };
  }

  function open(name, version) {
    const req = makeReq();
    queueMicrotask(async () => {
      let state = dbs.get(name);
      const oldVersion = state ? state.version : 0;
      const needUpgrade = !state || version > state.version;
      if (!state) { state = { version: 0, stores: new Map() }; dbs.set(name, state); }
      if (needUpgrade) {
        const tx = makeTx(state, null, 'versionchange');
        state.version = version;
        const dbHandle = {
          objectStoreNames: { contains: (n) => state.stores.has(n) },
          createObjectStore: (n, o) => createObjectStore(state, n, o),
          close() { },
          transaction: (names, mode) => makeTx(state, names, mode || 'readonly')
        };
        req.result = dbHandle;
        req.transaction = tx;
        if (req.onupgradeneeded) { req.onupgradeneeded({ target: req, oldVersion, newVersion: version }); }
        const done = new Promise((resolve, reject) => {
          tx._finishUpgrade = resolve;
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error || new Error('upgrade aborted'));
        });
        try { await done; } catch (e) { req.error = e; req.onerror && req.onerror({ target: req }); return; }
      }
      req.result = {
        objectStoreNames: { contains: (n) => state.stores.has(n) },
        close() { },
        transaction: (names, mode) => makeTx(state, names, mode || 'readonly')
      };
      req.onsuccess && req.onsuccess({ target: req });
    });
    return req;
  }

  function seed(name, version, defs) {
    const state = { version, stores: new Map() };
    for (const [sn, def] of Object.entries(defs)) {
      const store = { keyPath: def.keyPath || 'id', records: new Map(), indexes: new Map() };
      for (const [iname, idef] of Object.entries(def.indexes || {})) { store.indexes.set(iname, { keyPath: idef.keyPath, multiEntry: !!idef.multiEntry }); }
      for (const rec of def.records || []) { store.records.set(rec[store.keyPath], clone(rec)); }
      state.stores.set(sn, store);
    }
    dbs.set(name, state);
  }
  return { indexedDB: { open }, log, seed, dbs, resetLog() { log.length = 0; } };
}

let count = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); count++; };
const ok = (v, label) => { assert.ok(v, label); count++; };
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/* ───────── 1. v4 新库：元数据与原图分表，统计/列表不读载荷 ───────── */
{
  const fake = createTestIdb();
  const db = createKamiImageDb({ indexedDB: fake.indexedDB, dbName: 'v4' });
  const rec = (n, extra = {}) => db.saveGeneratedImage({
    slotKey: extra.slotKey || ('slot:' + n), blob: new Blob(['full-' + n]), thumbBlob: new Blob(['t' + n]),
    mime: 'image/png', width: 64, height: 64, chatId: extra.chatId || 'chatA', mesIndex: n,
    source: extra.source || 'wrapper', title: extra.title || ('图' + n), charRefs: extra.charRefs || [], createdAt: n
  });
  const saved = [];
  for (let i = 1; i <= 30; i++) {
    const s = await rec(i, { chatId: i % 2 ? 'chatA' : 'chatB', charRefs: i % 3 === 0 ? ['lin'] : ['su'], source: i === 30 ? 'postproc' : 'wrapper' });
    saved.push(s.image);
  }
  const pv = await rec(99, { source: 'preview', chatId: 'chatA', slotKey: 'preview:artist:x' });
  const galA = await db.createGallery({ name: '甲', imageIds: [saved[0].id, saved[4].id, saved[1].id] });
  const galB = await db.createGallery({ name: '乙', imageIds: [saved[2].id] });

  const storedMeta = fake.dbs.get('v4').stores.get('images').records.get(saved[0].id);
  eq([has(storedMeta, 'blob'), has(storedMeta, 'thumbBlob')], [false, false], '图片元数据记录不带原图/缩略图字段');
  ok(fake.dbs.get('v4').stores.get('image_blobs').records.get(saved[0].id).blob instanceof Blob, '原图与缩略图保存在载荷表');
  eq(saved[0].bytes, 6 + 2, '保存时字节数包含原图与缩略图');
  eq(saved[0].thumbBytes, 2, '保存时记录缩略图大小');

  fake.resetLog();
  const st = await db.stats();
  ok(!fake.log.some((e) => e.store === 'image_blobs'), 'stats 只读元数据，不访问载荷表');
  eq([st.totalCount, st.cacheCount, st.protectedCount, st.previewCount, st.galleryCount], [30, 26, 4, 1, 2], 'stats 统计口径与旧版一致');

  fake.resetLog();
  const page1 = await db.listImages({ limit: 10, offset: 0 });
  const page2 = await db.listImages({ limit: 10, offset: 10 });
  const page3 = await db.listImages({ limit: 10, offset: 20 });
  ok(!fake.log.some((e) => e.store === 'image_blobs'), 'listImages 不访问原图载荷表');
  eq([page1.total, page1.items.length, page2.items.length, page3.items.length], [30, 10, 10, 10], '按 24/10 条分页取元数据，不丢总数');
  eq(new Set([...page1.items, ...page2.items, ...page3.items].map((x) => x.id)).size, 30, '分页拼接无重复无遗漏');
  ok(page1.items[0].createdAt >= page1.items[9].createdAt, '历史按创建时间倒序');
  eq(page1.items.filter((x) => x.source === 'preview').length, 0, '默认仍排除预览图');
  eq((await db.listImages({ includePreviews: true, limit: 100 })).items.some((x) => x.id === pv.image.id), true, 'includePreviews 仍可取回预览图');
  const chatB = await db.listImages({ chatId: 'chatB', limit: 100 });
  eq(chatB.items.every((x) => x.chatId === 'chatB') && chatB.total === 15, true, '聊天筛选与分页总数正确');
  const chars = await db.listImages({ charRef: 'lin', limit: 100 });
  eq(chars.total, 10, '角色索引筛选保留（含 30 号元素）');
  const ungrouped = await db.listImages({ ungroupedOnly: true, limit: 100 });
  eq(ungrouped.total, 26, 'ungroupedOnly 仍排除相册引用图');
  eq(ungrouped.items.some((x) => x.inGallery), false, 'ungroupedOnly 返回项 inGallery=false');

  fake.resetLog();
  const gPage1 = await db.listImages({ galleryId: galA.id, limit: 2, offset: 0 });
  const gPage2 = await db.listImages({ galleryId: galA.id, limit: 2, offset: 2 });
  eq(gPage1.total, 3, '相册定向分页返回相册内总数');
  eq([...gPage1.items, ...gPage2.items].map((x) => x.id), [saved[0].id, saved[4].id, saved[1].id], '相册内按收藏顺序分页，缺失引用跳过');
  eq(gPage1.items.every((x) => x.inGallery === true), true, '相册定向结果标记已收藏');
  eq((await db.listImages({ galleryId: 'missing', limit: 5 })).total, 0, '不存在的相册返回空列表');
  ok(!fake.log.some((e) => e.store === 'image_blobs'), '相册定向分页同样不读原图');

  fake.resetLog();
  const meta = await db.getImageMeta(saved[0].id);
  eq([has(meta, 'blob'), has(meta, 'thumbBlob'), meta.id === saved[0].id], [false, false, true], 'getImageMeta 只返回元数据');
  ok(!fake.log.some((e) => e.store === 'image_blobs'), 'getImageMeta 不访问载荷表');
  const merged = await db.getImage(saved[0].id);
  ok(merged.blob instanceof Blob && merged.thumbBlob instanceof Blob, 'getImage 仍按需合并返回原图与缩略图');
  const thumb = await db.getImagePayload(saved[0].id, { variant: 'thumb', fallbackFull: true });
  eq([thumb.kind, await thumb.blob.text()], ['thumb', 't1'], '缩略图载荷按需读取');
  const full = await db.getImagePayload(saved[0].id, { variant: 'full' });
  eq([full.kind, await full.blob.text()], ['full', 'full-1'], '原图载荷按需读取');
  eq(await db.getImagePayload(saved[0].id, { variant: 'thumb', fallbackFull: false }).then((r) => r.blob.text()), 't1', '关闭回退时只读缩略图');

  /* 批操作与安全回收仍保持旧规则，并同步删除载荷记录 */
  const del = await db.deleteImages([saved[29].id]);
  eq(del.deletedCount, 1, 'deleteImages 删除未收藏图');
  eq([fake.dbs.get('v4').stores.get('image_blobs').records.has(saved[29].id), fake.dbs.get('v4').stores.get('images').records.has(saved[29].id)], [false, false], 'deleteImages 同步删除原图与元数据');
  const cleared = await db.clearCache();
  eq(cleared.skippedProtectedCount, 5, 'clearCache 跳过相册保护图 4 张 + 预览图 1 张');
  eq(cleared.deletedCount, 25, 'clearCache 只删未收藏缓存（30 - 4 保护 - 1 已删；预览图单独跳过）');
  eq(fake.dbs.get('v4').stores.get('image_blobs').records.has(saved[0].id), true, '相册保护图原图仍在');
  eq(fake.dbs.get('v4').stores.get('image_blobs').records.has(saved[5].id), false, '缓存图原图已回收');
  const after = await db.stats();
  eq([after.cacheCount, after.protectedCount, after.previewCount], [0, 4, 1], '清理后统计仍准确');
  const dg = await db.deleteGallery(galB.id, { deleteUnusedImages: true });
  eq([dg.deletedGallery, dg.deletedUnusedImages, fake.dbs.get('v4').stores.get('image_blobs').records.has(saved[2].id)], [true, 1, false], '解散相册并清理孤儿图时同步清理原图');
}

/* ───────── 2. 旧图没有缩略图：按需回退原图 ───────── */
{
  const fake = createTestIdb();
  fake.seed('legacy-thumb', 4, {
    images: { keyPath: 'id', indexes: { chatId: { keyPath: 'chatId' }, createdAt: { keyPath: 'createdAt' }, charRefs: { keyPath: 'charRefs', multiEntry: true } }, records: [] },
    image_blobs: { keyPath: 'id', records: [{ id: 'old1', blob: new Blob(['old-full']), thumbBlob: null }] },
    slots: { keyPath: 'slotKey', records: [] }, galleries: { keyPath: 'id', records: [] },
    tag_dicts: { keyPath: 'id', records: [] }, tag_dict_entries: { keyPath: 'id', records: [] }
  });
  const db = createKamiImageDb({ indexedDB: fake.indexedDB, dbName: 'legacy-thumb' });
  const fallback = await db.getImagePayload('old1', { variant: 'thumb', fallbackFull: true });
  eq([fallback.kind, await fallback.blob.text()], ['full', 'old-full'], '缺缩略图的旧图在请求缩略图时回退原图');
  eq(await db.getImagePayload('old1', { variant: 'thumb', fallbackFull: false }), null, '不开启回退时不返回原图');
}

/* ───────── 3. v3 -> v4 迁移：老库原地拆分，数据不丢 ───────── */
{
  const fake = createTestIdb();
  fake.seed('legacy-v3', 3, {
    images: { keyPath: 'id', indexes: { chatId: { keyPath: 'chatId' }, createdAt: { keyPath: 'createdAt' }, charRefs: { keyPath: 'charRefs', multiEntry: true } }, records: [{
      id: 'oldA', blob: new Blob(['legacy-full-A']), thumbBlob: new Blob(['legacy-thumb-A']), mime: 'image/png', width: 100, height: 200, bytes: 999,
      chatId: 'chatOld', mesIndex: 2, swipeId: 0, source: 'postproc', title: '旧雨夜', charRefs: ['lin'], promptSnapshot: { seed: 7 }, createdAt: 123
    }, {
      id: 'oldB', blob: new Blob(['legacy-full-B']), thumbBlob: null, mime: 'image/png', width: 50, height: 60,
      chatId: 'chatOld', mesIndex: 3, swipeId: 0, source: 'wrapper', title: '', charRefs: [], promptSnapshot: null, createdAt: 456
    }] },
    slots: { keyPath: 'slotKey', records: [{ slotKey: 'chatOld:1:w:0', history: ['oldA', 'oldB'], activeImageId: 'oldA', override: null, updatedAt: 1 }] },
    galleries: { keyPath: 'id', records: [{ id: 'galOld', name: '旧相册', description: '', coverImageId: 'oldA', imageIds: ['oldA'], createdAt: 1, updatedAt: 2 }] },
    tag_dicts: { keyPath: 'id', records: [{ id: 'general', etag: 'old-etag', updatedAt: 10, source: 'remote', entries: [['long hair', '长发', '', 100, ''], ['blue eyes', '蓝眼', '', 90, '']] }] }
  });
  const db = createKamiImageDb({ indexedDB: fake.indexedDB, dbName: 'legacy-v3' });
  const st = await db.stats();
  eq([st.totalCount, st.protectedCount, st.galleryCount, st.totalBytes], [2, 1, 1, 1012], '迁移后旧相册保护与字节统计保留');
  const oldMeta = fake.dbs.get('legacy-v3').stores.get('images').records.get('oldA');
  eq([has(oldMeta, 'blob'), has(oldMeta, 'thumbBlob'), oldMeta.title, oldMeta.bytes], [false, false, '旧雨夜', 999], '迁移后旧记录只保留元数据且字节数不变');
  const oldBlobs = fake.dbs.get('legacy-v3').stores.get('image_blobs').records.get('oldA');
  eq([await oldBlobs.blob.text(), await oldBlobs.thumbBlob.text()], ['legacy-full-A', 'legacy-thumb-A'], '旧原图与缩略图完整迁移到载荷表');
  eq(has(fake.dbs.get('legacy-v3').stores.get('image_blobs').records.get('oldB'), 'thumbBlob') && fake.dbs.get('legacy-v3').stores.get('image_blobs').records.get('oldB').thumbBlob === null, true, '无缩略图的旧图迁移为 thumbBlob=null');
  eq(await db.getImagePayload('oldB', { variant: 'thumb', fallbackFull: true }).then((r) => r.kind), 'full', '迁移后缺缩略图的旧图仍可回退读取');
  const list = await db.listImages({ limit: 1, offset: 1 });
  eq([list.total, list.items[0].id, list.items[0].title, list.items[0].inGallery], [2, 'oldA', '旧雨夜', true], '迁移后列表/标题/相册标记保持');
  const oldTagMeta = fake.dbs.get('legacy-v3').stores.get('tag_dicts').records.get('general');
  eq([has(oldTagMeta, 'entries'), oldTagMeta.count, oldTagMeta.etag], [false, 2, 'old-etag'], '旧词库元数据与词条拆分，数量与版本保留');
  fake.resetLog();
  const metas = await db.listTagDictMeta();
  eq([metas.length, metas[0].id, metas[0].count, metas[0].etag], [1, 'general', 2, 'old-etag'], 'listTagDictMeta 仍返回完整元数据');
  ok(!fake.log.some((e) => e.store === 'tag_dict_entries'), '列举词库元数据不再读取几万条词条');
  const dict = await db.getTagDict('general');
  eq([dict.entries.length, dict.entries[0][0], dict.count], [2, 'long hair', 2], 'getTagDict 仍按需合并返回完整词条');
  await db.putTagDict({ id: 'character', etag: 'e2', updatedAt: 5, source: 'local-import', entries: [['furina', '芙宁娜', '', 10, '']] });
  fake.resetLog();
  eq((await db.listTagDictMeta()).length, 2, '新词库写入后元数据列表包含新条目');
  ok(!fake.log.some((e) => e.store === 'tag_dict_entries'), '新词库的元数据列表也不读词条表');
}

/* ───────── 4. 服务层：缩略图优先、请求合并、有上限回收、按页取状态 ───────── */
{
  const fake = createTestIdb();
  const db = createKamiImageDb({ indexedDB: fake.indexedDB, dbName: 'svc' });
  for (let i = 1; i <= 25; i++) {
    await db.saveGeneratedImage({ id: 'img' + i, slotKey: 's' + i, blob: new Blob(['full' + i]), thumbBlob: new Blob(['th' + i]), mime: 'image/png', width: 10, height: 10, chatId: 'c' });
  }
  await db.saveGeneratedImage({ id: 'legacy', slotKey: 'sLegacy', blob: new Blob(['legacyFull']), mime: 'image/png', width: 10, height: 10, chatId: 'c' });

  let payloadCalls = [];
  const calls = { status: 0, chars: 0, outfits: 0, folders: 0 };
  const listeners = [];
  const dbStub = {
    getImagePayload: async (id, opts) => { payloadCalls.push(id + ':' + opts.variant); return db.getImagePayload(id, opts); },
    getImage: (id) => db.getImage(id),
    getImageMeta: (id) => db.getImageMeta(id),
    listImages: db.listImages, listGalleries: db.listGalleries, stats: db.stats
  };
  let changes=0;
  const solveStub = {
    subscribe: (fn) => { listeners.push(fn); return () => { listeners.splice(listeners.indexOf(fn),1); }; },
    ready: () => true,
    status: () => { calls.status++; return { phase: 'ready', ready: true, mode: 'none', version: '1', error: '', characterCount: 2 }; },
    getAllCharacters: () => { calls.chars++; return [{ id: 'c1', visual: { name: '甲' }, narrative: { name: '甲' } }, { id: 'c2', visual: { name: '乙' }, narrative: {} }]; },
    getVisualOutfits: () => { calls.outfits++; return { o1: { id: 'o1', name: '衣' } }; },
    getVisualFolders: () => { calls.folders++; return { characters: [], outfits: [] }; }
  };
  const origCreate = URL.createObjectURL, origRevoke = URL.revokeObjectURL;
  let created = 0; const revoked = [];
  URL.createObjectURL = () => 'blob:worker-' + (++created);
  URL.revokeObjectURL = (u) => { revoked.push(u); };
  try {
    const svc = createKamiImageService({
      host: { setTimeout, clearTimeout }, localStorage: () => null, deferScope: true, readVariables: () => ({}), writeVariables() { },
      db: dbStub, solve: solveStub, onChanged:()=>{changes++;}
    });
    const api = svc.bridge();

    /* 概览/画师不读取角色与衣柜；画廊与角色页按需读取并缓存到 SOLVE 变化 */
    api.get('overview'); api.get('artist');
    eq([calls.status, calls.chars, calls.outfits, calls.folders], [0, 0, 0, 0], '概览与画师快照不触碰 SOLVE 列表');
    const g1 = api.get('gallery');
    eq(g1.solveCharacters.length, 2, '画廊快照按需带回角色筛选列表');
    eq([calls.status, calls.chars, calls.outfits, calls.folders], [1, 1, 0, 0], '画廊只需角色列表，不构造衣柜与文件夹');
    api.get('gallery');
    eq([calls.status, calls.chars, calls.outfits, calls.folders], [1, 1, 0, 0], '画廊重复渲染复用 SOLVE 列表缓存');
    const c1 = api.get('characters');
    eq([c1.solveCharacters.length, c1.outfitTemplates.length !== undefined, calls.outfits, calls.folders], [2, true, 1, 1], '角色页补齐衣柜与文件夹读取');
    api.get('characters'); api.get('wardrobe');
    eq([calls.status, calls.chars, calls.outfits, calls.folders], [1, 1, 1, 1], '角色与衣柜共用同一份缓存，不重复构造列表');
    const beforeChanges=changes;
    listeners.forEach((fn) => fn());
    eq(changes,beforeChanges+1,'角色变化同步通知工具箱刷新快照');
    api.get('characters');
    eq([calls.status, calls.chars, calls.outfits, calls.folders], [2, 2, 2, 2], 'SOLVE 通知变化后缓存失效并重新读取');
    const full = api.get();
    eq([Array.isArray(full.solveCharacters), full.activeConnectionId !== undefined, Array.isArray(full.artistPresets)], [true, true, true], '无参数 get() 仍返回完整快照（兼容旧调用）');

    /* 缩略图优先 + 并发合并 */
    payloadCalls = [];
    const [t1, t2] = await Promise.all([
      api.db.ensureImageUrl('img1', { variant: 'thumb' }),
      api.db.ensureImageUrl('img1', { variant: 'thumb' })
    ]);
    eq(t1 === t2 && t1.startsWith('blob:worker-'), true, '同一张图的并发缩略图请求合并为同一个地址');
    eq(payloadCalls, ['img1:thumb'], '并发请求只读取一次缩略图载荷');
    const f1 = await api.db.ensureImageUrl('img1', { variant: 'full' });
    eq(f1 !== t1 && payloadCalls, ['img1:thumb', 'img1:full'], '大图单独按需读取原图，地址与缩略图不同');
    eq(await api.db.ensureImageUrl('img1', { variant: 'full' }), f1, '再次打开同一张大图复用原图地址');

    /* 旧图没有缩略图：缩略图请求回退原图，随后原图请求复用同一地址 */
    payloadCalls = [];
    const legacyThumb = await api.db.ensureImageUrl('legacy', { variant: 'thumb' });
    const legacyFull = await api.db.ensureImageUrl('legacy', { variant: 'full' });
    eq([legacyThumb === legacyFull, payloadCalls.length], [true, 1], '旧图缩略图请求回退原图并与原图请求共用地址、不重复读取');

    /* 有上限回收：已展示的完整原图地址超限后被撤销，但显式持有的地址安全保留 */
    const present = await api.db.retainImageUrl('img2', { variant: 'full' });
    await api.db.retainImageUrl('img3', { variant: 'thumb' });
    const oldest = await api.db.ensureImageUrl('img4', { variant: 'full' });
    for (let i = 5; i <= 25; i++) { await api.db.ensureImageUrl('img' + i, { variant: 'full' }); }
    ok(revoked.length > 0, '超过上限的原图地址会被回收撤销');
    ok(!revoked.includes(present), '仍被画廊持有的原图地址不会被回收');
    api.db.releaseImageUrl(present);
    api.db.releaseImageUrl(await api.db.ensureImageUrl('img3', { variant: 'thumb' }));
    const held=[];
    for (let i=1;i<=20;i++) held.push(await api.db.retainImageUrl('img'+i));
    ok(held.every(url=>url && !revoked.includes(url)),'全部地址仍在使用时，新打开的大图不被提前撤销');
    for (const url of held) api.db.releaseImageUrl(url);
    ok(oldest.startsWith('blob:worker-'), '被回收地址曾正常创建');
    svc.shutdown();
    eq(listeners.length,0,'关闭时解除角色订阅');
    ok(revoked.includes(present), '关闭服务后释放剩余地址');
  } finally {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  }
}

// 模拟刚切换预设，内存还没有图。只统计入队次数，禁止发起真实请求。
{
  const ctx={chatId:'chat',chat:[{swipe_id:0}]};
  let jobs=0, reads=0;
  const apiHost={setTimeout,clearTimeout,AbortController:class extends AbortController {
    constructor(){super();jobs++;}
  }};
  const svc=createKamiImageService({host:apiHost,context:()=>ctx,db:{
    async getSlot(k){reads++;if(k==='error')throw Error('数据库正忙');return k==='old'?{history:['img']}:null;}
  },localStorage:()=>null,deferScope:true,fetcher:async()=>{throw Error('离线测试不可联网');}});
  svc.bridge().configure({enabled:true,autoGenerateLatest:true});
  const api=svc.slotApi();
  const send=k=>api.maybeAutoTriggerFloor(0,{wrapperBlocks:[{slotKey:k,parsed:{}}]});
  await Promise.all([send('old'),send('old'),send('error')]);
  eq([jobs,reads],[0,2],'热切换后先查原图，旧槽位、读取失败都不自动重绘，重复请求只查一次');
  const changing=send('stale');ctx.chat[0].swipe_id++;
  await changing;
  eq(jobs,0,'等待图片库时切候选不触发生图');
  await Promise.all([send('new'),send('new')]);
  eq(jobs,1,'确认无历史的新槽位只自动生成一次');
  svc.shutdown();
}

console.log('✓ 生图性能（元数据分页 / 旧库迁移 / 缩略图与缓存 / 按页快照）：' + count + ' 项通过');
