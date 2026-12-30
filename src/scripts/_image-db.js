/* IndexedDB 生图仓库：三表引用结构
 * - images:    原图 Blob + 缩略图 Blob + 完整生成快照（Prompt / Seed / 参数 / 画师串 / 尺寸）
 * - slots:     每个插图槽位保存【全部重 roll 历史列表】+ 当前选中项（支持删除任意单张）
 * - galleries: 多个自定义相册（名称 / 简介 / 封面 / imageIds），清理缓存严格跳过所有相册图片！
 * 零外部依赖，行首 export；支持传入自定义 indexedDB 工厂以便 Node 离线单测。 */
var IMAGE_DB_NAME = 'kami-image-db-v1';
var IMAGE_DB_VER = 3;

function imgDbUid(prefix) {
  return (prefix || 'img') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}
function idbWrap(req) {
  return new Promise(function (resolve, reject) {
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('IndexedDB 请求失败')); };
  });
}
function blobBytes(b) {
  if (!b) { return 0; }
  if (typeof b.size === 'number') { return b.size; }
  if (typeof b.byteLength === 'number') { return b.byteLength; }
  return 0;
}

export function createKamiImageDb(env) {
  env = env || {};
  var dbFactory = env.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null);
  var dbName = env.dbName || IMAGE_DB_NAME;
  var nav = env.navigator || (typeof navigator !== 'undefined' ? navigator : null);
  var dbPromise = null;

  function openDb() {
    if (!dbFactory) { return Promise.reject(new Error('当前环境不支持 IndexedDB')); }
    if (dbPromise) { return dbPromise; }
    dbPromise = new Promise(function (resolve, reject) {
      var req = dbFactory.open(dbName, IMAGE_DB_VER);
      req.onupgradeneeded = function () {
        var db = req.result;
        var tx = req.transaction;
        var imgs;
        if (!db.objectStoreNames.contains('images')) {
          imgs = db.createObjectStore('images', { keyPath: 'id' });
          imgs.createIndex('chatId', 'chatId', { unique: false });
          imgs.createIndex('createdAt', 'createdAt', { unique: false });
        } else {
          imgs = tx.objectStore('images');
        }
        if (imgs && typeof imgs.createIndex === 'function' && (!imgs.indexNames || !imgs.indexNames.contains('charRefs'))) {
          imgs.createIndex('charRefs', 'charRefs', { unique: false, multiEntry: true });
        }
        if (!db.objectStoreNames.contains('slots')) {
          db.createObjectStore('slots', { keyPath: 'slotKey' });
        }
        if (!db.objectStoreNames.contains('galleries')) {
          db.createObjectStore('galleries', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('tag_dicts')) {
          db.createObjectStore('tag_dicts', { keyPath: 'id' });
        }
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { try { db.close(); } catch (e) { } dbPromise = null; };
        resolve(db);
      };
      req.onerror = function () { dbPromise = null; reject(req.error || new Error('打开图片数据库失败')); };
    });
    return dbPromise;
  }

  function withTx(stores, mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(stores, mode);
        var settled = false, result;
        tx.oncomplete = function () { if (!settled) { settled = true; resolve(result); } };
        tx.onerror = function () { if (!settled) { settled = true; reject(tx.error || new Error('数据库事务失败')); } };
        tx.onabort = function () { if (!settled) { settled = true; reject(tx.error || new Error('数据库事务已中止')); } };
        try {
          Promise.resolve(fn(tx)).then(function (r) { result = r; }, function (err) {
            if (!settled) { settled = true; reject(err); }
            try { tx.abort(); } catch (e) { }
          });
        } catch (err) {
          if (!settled) { settled = true; reject(err); }
          try { tx.abort(); } catch (e) { }
        }
      });
    });
  }

  function collectProtected(galleries) {
    var set = new Set();
    for (var i = 0; i < (galleries || []).length; i++) {
      var g = galleries[i];
      if (!g || !Array.isArray(g.imageIds)) { continue; }
      for (var j = 0; j < g.imageIds.length; j++) {
        if (g.imageIds[j]) { set.add(g.imageIds[j]); }
      }
      if (g.coverImageId) { set.add(g.coverImageId); }
    }
    return set;
  }

  function metaOnly(rec) {
    if (!rec) { return null; }
    return {
      id: rec.id,
      mime: rec.mime,
      width: rec.width,
      height: rec.height,
      bytes: rec.bytes || blobBytes(rec.blob),
      thumbBytes: blobBytes(rec.thumbBlob),
      chatId: rec.chatId || '',
      mesIndex: typeof rec.mesIndex === 'number' ? rec.mesIndex : -1,
      swipeId: typeof rec.swipeId === 'number' ? rec.swipeId : 0,
      source: rec.source || 'wrapper',
      title: rec.title || '',
      charRefs: Array.isArray(rec.charRefs) ? rec.charRefs.slice() : [],
      promptSnapshot: rec.promptSnapshot || null,
      createdAt: rec.createdAt || 0
    };
  }

  function saveGeneratedImage(entry) {
    var imageId = entry.id || imgDbUid('img');
    var slotKey = String(entry.slotKey || '');
    var now = Date.now();
    var refs = Array.isArray(entry.charRefs)
      ? Array.from(new Set(entry.charRefs.map(function (r) { return String(r || '').trim(); }).filter(Boolean)))
      : [];
    var rec = {
      id: imageId,
      blob: entry.blob,
      thumbBlob: entry.thumbBlob || null,
      mime: entry.mime || 'image/png',
      width: Number(entry.width) || 0,
      height: Number(entry.height) || 0,
      bytes: blobBytes(entry.blob) + blobBytes(entry.thumbBlob),
      chatId: String(entry.chatId || ''),
      mesIndex: typeof entry.mesIndex === 'number' ? entry.mesIndex : -1,
      swipeId: typeof entry.swipeId === 'number' ? entry.swipeId : 0,
      source: entry.source || 'wrapper',
      title: String(entry.title || ''),
      charRefs: refs,
      promptSnapshot: entry.promptSnapshot || null,
      createdAt: now
    };
    return withTx(['images', 'slots'], 'readwrite', async function (tx) {
      await idbWrap(tx.objectStore('images').put(rec));
      var slot = null;
      if (slotKey) {
        var ss = tx.objectStore('slots');
        slot = await idbWrap(ss.get(slotKey));
        if (!slot) {
          slot = { slotKey: slotKey, history: [], activeImageId: '', override: null, updatedAt: now };
        }
        if (!Array.isArray(slot.history)) { slot.history = []; }
        if (slot.history.indexOf(imageId) < 0) { slot.history.push(imageId); }
        slot.activeImageId = imageId;
        slot.updatedAt = now;
        await idbWrap(ss.put(slot));
      }
      return { image: metaOnly(rec), slot: slot };
    });
  }

  function getImage(id) {
    return withTx(['images'], 'readonly', function (tx) {
      return idbWrap(tx.objectStore('images').get(id));
    });
  }

  function getSlot(slotKey) {
    return withTx(['slots'], 'readonly', function (tx) {
      return idbWrap(tx.objectStore('slots').get(String(slotKey)));
    });
  }

  function setSlotActive(slotKey, imageId) {
    return withTx(['slots'], 'readwrite', async function (tx) {
      var ss = tx.objectStore('slots');
      var slot = await idbWrap(ss.get(String(slotKey)));
      if (!slot || !Array.isArray(slot.history) || slot.history.indexOf(imageId) < 0) { return null; }
      slot.activeImageId = imageId;
      slot.updatedAt = Date.now();
      await idbWrap(ss.put(slot));
      return slot;
    });
  }

  function updateSlotMeta(slotKey, patch) {
    return withTx(['slots'], 'readwrite', async function (tx) {
      var ss = tx.objectStore('slots');
      var key = String(slotKey);
      var slot = await idbWrap(ss.get(key));
      if (!slot) { slot = { slotKey: key, history: [], activeImageId: '', override: null, updatedAt: Date.now() }; }
      if (patch && Object.prototype.hasOwnProperty.call(patch, 'override')) { slot.override = patch.override; }
      slot.updatedAt = Date.now();
      await idbWrap(ss.put(slot));
      return slot;
    });
  }

  /* 删除某槽位中的一张重 roll：若被任意相册引用，只解除槽位引用，不删原图 */
  function deleteSlotReroll(slotKey, imageId) {
    return withTx(['images', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var ss = tx.objectStore('slots');
      var slot = await idbWrap(ss.get(String(slotKey)));
      if (!slot || !Array.isArray(slot.history)) { return { removedFromSlot: false, deletedImage: false, keptByGallery: false, slot: null }; }
      var idx = slot.history.indexOf(imageId);
      if (idx < 0) { return { removedFromSlot: false, deletedImage: false, keptByGallery: false, slot: slot }; }
      slot.history.splice(idx, 1);
      if (slot.activeImageId === imageId) {
        var nextIdx = Math.min(idx, slot.history.length - 1);
        slot.activeImageId = nextIdx >= 0 ? slot.history[nextIdx] : '';
      }
      slot.updatedAt = Date.now();
      await idbWrap(ss.put(slot));

      var galleries = await idbWrap(tx.objectStore('galleries').getAll());
      var prot = collectProtected(galleries);
      var deletedImage = false, keptByGallery = false;
      if (prot.has(imageId)) {
        keptByGallery = true;
      } else {
        var allSlots = await idbWrap(ss.getAll());
        var stillInOtherSlot = false;
        for (var i = 0; i < allSlots.length; i++) {
          if (Array.isArray(allSlots[i].history) && allSlots[i].history.indexOf(imageId) >= 0) { stillInOtherSlot = true; break; }
        }
        if (!stillInOtherSlot) {
          await idbWrap(tx.objectStore('images').delete(imageId));
          deletedImage = true;
        }
      }
      return { removedFromSlot: true, deletedImage: deletedImage, keptByGallery: keptByGallery, slot: slot };
    });
  }

  function listImages(opts) {
    opts = opts || {};
    var wantChar = opts.charRef ? String(opts.charRef).trim() : '';
    return withTx(['images', 'galleries'], 'readonly', async function (tx) {
      var imgStore = tx.objectStore('images');
      var rows;
      if (wantChar && imgStore.indexNames && imgStore.indexNames.contains('charRefs') && typeof imgStore.index === 'function') {
        rows = await idbWrap(imgStore.index('charRefs').getAll(wantChar));
      } else {
        rows = await idbWrap(imgStore.getAll());
      }
      var galleries = await idbWrap(tx.objectStore('galleries').getAll());
      var prot = collectProtected(galleries);
      var filtered = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r) { continue; }
        if (opts.includePreviews !== true && r.source === 'preview') { continue; }
        if (opts.chatId && r.chatId !== opts.chatId) { continue; }
        if (wantChar && (!Array.isArray(r.charRefs) || r.charRefs.indexOf(wantChar) < 0)) { continue; }
        if (opts.ungroupedOnly && prot.has(r.id)) { continue; }
        filtered.push(r);
      }
      filtered.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      var offset = Math.max(0, Number(opts.offset) || 0);
      var limit = Number(opts.limit) > 0 ? Number(opts.limit) : filtered.length;
      return {
        total: filtered.length,
        items: filtered.slice(offset, offset + limit).map(function (r) {
          var m = metaOnly(r);
          m.inGallery = prot.has(r.id);
          return m;
        })
      };
    });
  }

  function deleteImages(ids, opts) {
    opts = opts || {};
    var targetSet = new Set(Array.isArray(ids) ? ids : []);
    if (!targetSet.size) { return Promise.resolve({ deletedCount: 0, skippedProtectedCount: 0, deletedIds: [] }); }
    return withTx(['images', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var gs = tx.objectStore('galleries');
      var ss = tx.objectStore('slots');
      var imgs = tx.objectStore('images');
      var pair = await Promise.all([idbWrap(gs.getAll()), idbWrap(ss.getAll())]);
      var galleries = pair[0];
      var slots = pair[1];
      var prot = opts.forceProtected ? new Set() : collectProtected(galleries);
      var deleted = new Set(), skipped = 0;
      var reqs = [];
      for (var id of targetSet) {
        if (prot.has(id)) { skipped++; continue; }
        reqs.push(idbWrap(imgs.delete(id)));
        deleted.add(id);
      }
      if (deleted.size) {
        for (var i = 0; i < slots.length; i++) {
          var sl = slots[i];
          if (!sl || !Array.isArray(sl.history)) { continue; }
          var nextHist = sl.history.filter(function (x) { return !deleted.has(x); });
          if (nextHist.length !== sl.history.length) {
            sl.history = nextHist;
            if (deleted.has(sl.activeImageId)) { sl.activeImageId = nextHist.length ? nextHist[nextHist.length - 1] : ''; }
            reqs.push(idbWrap(ss.put(sl)));
          }
        }
        if (opts.forceProtected) {
          for (var g = 0; g < galleries.length; g++) {
            var gal = galleries[g];
            if (!gal || !Array.isArray(gal.imageIds)) { continue; }
            var ng = gal.imageIds.filter(function (x) { return !deleted.has(x); });
            if (ng.length !== gal.imageIds.length || deleted.has(gal.coverImageId)) {
              gal.imageIds = ng;
              if (deleted.has(gal.coverImageId)) { gal.coverImageId = ng[0] || ''; }
              reqs.push(idbWrap(gs.put(gal)));
            }
          }
        }
      }
      if (reqs.length) { await Promise.all(reqs); }
      return { deletedCount: deleted.size, skippedProtectedCount: skipped, deletedIds: Array.from(deleted) };
    });
  }

  function listGalleries() {
    return withTx(['galleries'], 'readonly', async function (tx) {
      var list = await idbWrap(tx.objectStore('galleries').getAll());
      list.sort(function (a, b) { return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0); });
      return list;
    });
  }

  function createGallery(opts) {
    opts = opts || {};
    var now = Date.now();
    var rec = {
      id: imgDbUid('gal'),
      name: String(opts.name || '新建相册').trim() || '新建相册',
      description: String(opts.description || '').trim(),
      coverImageId: '',
      imageIds: Array.isArray(opts.imageIds) ? Array.from(new Set(opts.imageIds.filter(Boolean))) : [],
      createdAt: now,
      updatedAt: now
    };
    rec.coverImageId = rec.imageIds[0] || '';
    return withTx(['galleries'], 'readwrite', async function (tx) {
      await idbWrap(tx.objectStore('galleries').put(rec));
      return rec;
    });
  }

  function updateGallery(id, patch) {
    return withTx(['galleries'], 'readwrite', async function (tx) {
      var gs = tx.objectStore('galleries');
      var gal = await idbWrap(gs.get(id));
      if (!gal) { return null; }
      if (patch && typeof patch.name === 'string' && patch.name.trim()) { gal.name = patch.name.trim(); }
      if (patch && typeof patch.description === 'string') { gal.description = patch.description.trim(); }
      if (patch && typeof patch.coverImageId === 'string') { gal.coverImageId = patch.coverImageId; }
      gal.updatedAt = Date.now();
      await idbWrap(gs.put(gal));
      return gal;
    });
  }

  function addImagesToGallery(galleryId, imageIds) {
    return withTx(['galleries'], 'readwrite', async function (tx) {
      var gs = tx.objectStore('galleries');
      var gal = await idbWrap(gs.get(galleryId));
      if (!gal) { return null; }
      if (!Array.isArray(gal.imageIds)) { gal.imageIds = []; }
      var added = 0;
      for (var i = 0; i < (imageIds || []).length; i++) {
        var imgId = imageIds[i];
        if (imgId && gal.imageIds.indexOf(imgId) < 0) { gal.imageIds.push(imgId); added++; }
      }
      if (!gal.coverImageId && gal.imageIds.length) { gal.coverImageId = gal.imageIds[0]; }
      gal.updatedAt = Date.now();
      await idbWrap(gs.put(gal));
      return { gallery: gal, added: added };
    });
  }

  function removeImagesFromGallery(galleryId, imageIds) {
    var rm = new Set(Array.isArray(imageIds) ? imageIds : []);
    return withTx(['galleries'], 'readwrite', async function (tx) {
      var gs = tx.objectStore('galleries');
      var gal = await idbWrap(gs.get(galleryId));
      if (!gal) { return null; }
      gal.imageIds = (gal.imageIds || []).filter(function (x) { return !rm.has(x); });
      if (rm.has(gal.coverImageId)) { gal.coverImageId = gal.imageIds[0] || ''; }
      gal.updatedAt = Date.now();
      await idbWrap(gs.put(gal));
      return gal;
    });
  }

  function deleteGallery(galleryId, opts) {
    opts = opts || {};
    return withTx(['images', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var gs = tx.objectStore('galleries');
      var ss = tx.objectStore('slots');
      var imgs = tx.objectStore('images');
      var readPair = await Promise.all([idbWrap(gs.getAll()), idbWrap(ss.getAll())]);
      var allGalleries = readPair[0];
      var slots = readPair[1];
      var gal = null;
      var remaining = [];
      for (var gi = 0; gi < allGalleries.length; gi++) {
        if (allGalleries[gi] && allGalleries[gi].id === galleryId) { gal = allGalleries[gi]; }
        else if (allGalleries[gi]) { remaining.push(allGalleries[gi]); }
      }
      if (!gal) { return { deletedGallery: false, deletedUnusedImages: 0, deletedIds: [] }; }
      var candidates = Array.isArray(gal.imageIds) ? gal.imageIds.slice() : [];
      var reqs = [idbWrap(gs.delete(galleryId))];
      var removedSet = new Set();
      if (opts.deleteUnusedImages && candidates.length) {
        var stillProtected = collectProtected(remaining);
        for (var i = 0; i < candidates.length; i++) {
          var id = candidates[i];
          if (!id || stillProtected.has(id) || removedSet.has(id)) { continue; }
          reqs.push(idbWrap(imgs.delete(id)));
          removedSet.add(id);
        }
        if (removedSet.size) {
          for (var j = 0; j < slots.length; j++) {
            var sl = slots[j];
            if (!sl || !Array.isArray(sl.history)) { continue; }
            var nh = sl.history.filter(function (x) { return !removedSet.has(x); });
            if (nh.length !== sl.history.length) {
              sl.history = nh;
              if (removedSet.has(sl.activeImageId)) { sl.activeImageId = nh[nh.length - 1] || ''; }
              reqs.push(idbWrap(ss.put(sl)));
            }
          }
        }
      }
      await Promise.all(reqs);
      return { deletedGallery: true, deletedUnusedImages: removedSet.size, deletedIds: Array.from(removedSet) };
    });
  }

  function protectedImageIds() {
    return withTx(['galleries'], 'readonly', async function (tx) {
      var galleries = await idbWrap(tx.objectStore('galleries').getAll());
      return collectProtected(galleries);
    });
  }

  /* 清理缓存：严格跳过所有相册（galleries）引用的图片与预览图（source === 'preview'）！ */
  function clearCache(opts) {
    opts = opts || {};
    return withTx(['images', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var imgs = tx.objectStore('images');
      var ss = tx.objectStore('slots');
      var gs = tx.objectStore('galleries');
      var triple = await Promise.all([idbWrap(imgs.getAll()), idbWrap(gs.getAll()), idbWrap(ss.getAll())]);
      var rows = triple[0];
      var galleries = triple[1];
      var slots = triple[2];
      var prot = collectProtected(galleries);
      var deleted = new Set(), freedBytes = 0, skippedProtectedCount = 0;
      var reqs = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r) { continue; }
        if (opts.chatId && r.chatId !== opts.chatId) { continue; }
        if (r.source === 'preview' || prot.has(r.id)) { skippedProtectedCount++; continue; }
        reqs.push(idbWrap(imgs.delete(r.id)));
        deleted.add(r.id);
        freedBytes += (r.bytes || blobBytes(r.blob));
      }
      if (deleted.size) {
        for (var j = 0; j < slots.length; j++) {
          var sl = slots[j];
          if (!sl || !Array.isArray(sl.history)) { continue; }
          var nextHist = sl.history.filter(function (x) { return !deleted.has(x); });
          if (nextHist.length !== sl.history.length) {
            sl.history = nextHist;
            if (deleted.has(sl.activeImageId)) { sl.activeImageId = nextHist.length ? nextHist[nextHist.length - 1] : ''; }
            reqs.push(idbWrap(ss.put(sl)));
          }
        }
      }
      if (reqs.length) { await Promise.all(reqs); }
      return { deletedCount: deleted.size, freedBytes: freedBytes, skippedProtectedCount: skippedProtectedCount, deletedIds: Array.from(deleted) };
    });
  }

  function stats() {
    return withTx(['images', 'galleries'], 'readonly', async function (tx) {
      var pair = await Promise.all([idbWrap(tx.objectStore('images').getAll()), idbWrap(tx.objectStore('galleries').getAll())]);
      var rows = pair[0];
      var galleries = pair[1];
      var prot = collectProtected(galleries);
      var cacheCount = 0, cacheBytes = 0, galleryImgCount = 0, galleryImgBytes = 0, previewCount = 0, previewBytes = 0;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r) { continue; }
        var sz = r.bytes || blobBytes(r.blob);
        if (r.source === 'preview') { previewCount++; previewBytes += sz; }
        else if (prot.has(r.id)) { galleryImgCount++; galleryImgBytes += sz; }
        else { cacheCount++; cacheBytes += sz; }
      }
      return {
        totalCount: cacheCount + galleryImgCount,
        totalBytes: cacheBytes + galleryImgBytes,
        cacheCount: cacheCount,
        cacheBytes: cacheBytes,
        protectedCount: galleryImgCount,
        protectedBytes: galleryImgBytes,
        previewCount: previewCount,
        previewBytes: previewBytes,
        galleryCount: galleries.length
      };
    });
  }

  async function requestPersist() {
    try {
      if (nav && nav.storage && typeof nav.storage.persist === 'function') {
        return await nav.storage.persist();
      }
    } catch (e) { }
    return false;
  }

  function removeImageFromAllGalleries(imageId) {
    if (!imageId) { return Promise.resolve({ removedFrom: 0 }); }
    return withTx(['galleries'], 'readwrite', async function (tx) {
      var gs = tx.objectStore('galleries');
      var rows = await idbWrap(gs.getAll());
      var removedFrom = 0;
      var now = Date.now();
      for (var i = 0; i < rows.length; i++) {
        var g = rows[i];
        if (!g || !Array.isArray(g.imageIds)) { continue; }
        var before = g.imageIds.length;
        var nextIds = g.imageIds.filter(function (x) { return x !== imageId; });
        var changed = nextIds.length !== before;
        if (g.coverImageId === imageId) { g.coverImageId = nextIds[0] || ''; changed = true; }
        if (changed) {
          g.imageIds = nextIds;
          g.updatedAt = now;
          await idbWrap(gs.put(g));
          removedFrom++;
        }
      }
      return { removedFrom: removedFrom };
    });
  }

  function getTagDict(id) {
    if (!id) { return Promise.resolve(null); }
    return withTx(['tag_dicts'], 'readonly', function (tx) {
      return idbWrap(tx.objectStore('tag_dicts').get(id));
    }).then(function (r) { return r || null; });
  }
  function putTagDict(rec) {
    if (!rec || !rec.id) { return Promise.resolve(null); }
    return withTx(['tag_dicts'], 'readwrite', function (tx) {
      return idbWrap(tx.objectStore('tag_dicts').put(rec));
    }).then(function () { return rec; });
  }
  function deleteTagDict(id) {
    if (!id) { return Promise.resolve(false); }
    return withTx(['tag_dicts'], 'readwrite', function (tx) {
      return idbWrap(tx.objectStore('tag_dicts').delete(id));
    }).then(function () { return true; });
  }
  function listTagDictMeta() {
    return withTx(['tag_dicts'], 'readonly', function (tx) {
      return idbWrap(tx.objectStore('tag_dicts').getAll());
    }).then(function (rows) {
      return (rows || []).map(function (r) {
        return {
          id: r.id,
          etag: r.etag || '',
          updatedAt: r.updatedAt || 0,
          source: r.source || '',
          count: typeof r.count === 'number' ? r.count : (Array.isArray(r.entries) ? r.entries.length : 0)
        };
      });
    });
  }

  /* 删除整个槽位并物理清理其下未被相册或其他槽位引用的孤立图片 */
  function deleteSlot(slotKey) {
    var key = String(slotKey || '');
    if (!key) { return Promise.resolve({ deletedSlot: false, deletedImages: [] }); }
    return withTx(['images', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var ss = tx.objectStore('slots');
      var imgs = tx.objectStore('images');
      var triple = await Promise.all([idbWrap(ss.getAll()), idbWrap(tx.objectStore('galleries').getAll())]);
      var allSlots = triple[0];
      var galleries = triple[1];
      var slot = null;
      var otherSlots = [];
      for (var s = 0; s < allSlots.length; s++) {
        if (allSlots[s] && String(allSlots[s].slotKey) === key) { slot = allSlots[s]; }
        else if (allSlots[s]) { otherSlots.push(allSlots[s]); }
      }
      if (!slot) { return { deletedSlot: false, deletedImages: [] }; }
      var candidates = Array.isArray(slot.history) ? slot.history.slice() : [];
      var reqs = [idbWrap(ss.delete(key))];
      var deletedImages = [];
      if (candidates.length) {
        var prot = collectProtected(galleries);
        var usedElsewhere = new Set();
        for (var j = 0; j < otherSlots.length; j++) {
          var oHist = otherSlots[j] && otherSlots[j].history;
          if (Array.isArray(oHist)) {
            for (var oh = 0; oh < oHist.length; oh++) {
              if (oHist[oh]) { usedElsewhere.add(oHist[oh]); }
            }
          }
        }
        var seenDel = new Set();
        for (var i = 0; i < candidates.length; i++) {
          var imgId = candidates[i];
          if (!imgId || prot.has(imgId) || usedElsewhere.has(imgId) || seenDel.has(imgId)) { continue; }
          seenDel.add(imgId);
          reqs.push(idbWrap(imgs.delete(imgId)));
          deletedImages.push(imgId);
        }
      }
      await Promise.all(reqs);
      return { deletedSlot: true, deletedImages: deletedImages };
    });
  }

  /* 按前缀批量删除槽位（如重新生成某楼层二次插图时清理旧槽位），保留相册或其他槽位引用的图片 */
  function deleteSlotsByPrefix(prefix) {
    var p = String(prefix || '');
    if (!p) { return Promise.resolve({ deletedSlots: [], deletedImages: [] }); }
    return withTx(['images', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var ss = tx.objectStore('slots');
      var imgs = tx.objectStore('images');
      var pair = await Promise.all([idbWrap(ss.getAll()), idbWrap(tx.objectStore('galleries').getAll())]);
      var allSlots = pair[0];
      var galleries = pair[1];
      var matched = [];
      var remaining = [];
      for (var i = 0; i < allSlots.length; i++) {
        var sl = allSlots[i];
        var sk = sl && sl.slotKey ? String(sl.slotKey) : '';
        if (sk && sk.indexOf(p) === 0) { matched.push(sl); }
        else { remaining.push(sl); }
      }
      if (!matched.length) { return { deletedSlots: [], deletedImages: [] }; }
      var deletedSlots = [];
      var candidateSet = new Set();
      var reqs = [];
      for (var m = 0; m < matched.length; m++) {
        var mKey = String(matched[m].slotKey);
        deletedSlots.push(mKey);
        reqs.push(idbWrap(ss.delete(mKey)));
        var hist = matched[m].history;
        if (Array.isArray(hist)) {
          for (var h = 0; h < hist.length; h++) {
            if (hist[h]) { candidateSet.add(hist[h]); }
          }
        }
      }
      var deletedImages = [];
      if (candidateSet.size) {
        var prot = collectProtected(galleries);
        var usedElsewhere = new Set();
        for (var r = 0; r < remaining.length; r++) {
          var rHist = remaining[r] && remaining[r].history;
          if (Array.isArray(rHist)) {
            for (var rh = 0; rh < rHist.length; rh++) {
              if (rHist[rh]) { usedElsewhere.add(rHist[rh]); }
            }
          }
        }
        var candidates = Array.from(candidateSet);
        for (var c = 0; c < candidates.length; c++) {
          var imgId = candidates[c];
          if (!imgId || prot.has(imgId) || usedElsewhere.has(imgId)) { continue; }
          reqs.push(idbWrap(imgs.delete(imgId)));
          deletedImages.push(imgId);
        }
      }
      await Promise.all(reqs);
      return { deletedSlots: deletedSlots, deletedImages: deletedImages };
    });
  }

  return {
    saveGeneratedImage: saveGeneratedImage,
    getImage: getImage,
    getSlot: getSlot,
    deleteSlot: deleteSlot,
    deleteSlotsByPrefix: deleteSlotsByPrefix,
    setSlotActive: setSlotActive,
    updateSlotMeta: updateSlotMeta,
    deleteSlotReroll: deleteSlotReroll,
    listImages: listImages,
    deleteImages: deleteImages,
    listGalleries: listGalleries,
    createGallery: createGallery,
    updateGallery: updateGallery,
    addImagesToGallery: addImagesToGallery,
    removeImagesFromGallery: removeImagesFromGallery,
    removeImageFromAllGalleries: removeImageFromAllGalleries,
    deleteGallery: deleteGallery,
    protectedImageIds: protectedImageIds,
    clearCache: clearCache,
    stats: stats,
    requestPersist: requestPersist,
    getTagDict: getTagDict,
    putTagDict: putTagDict,
    deleteTagDict: deleteTagDict,
    listTagDictMeta: listTagDictMeta
  };
}
