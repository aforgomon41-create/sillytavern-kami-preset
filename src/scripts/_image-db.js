/* IndexedDB 生图仓库：四表引用结构（v4 起元数据与原图分表）
 * - images:      只存元数据（尺寸 / 来源 / 标题 / 角色引用 / 生成快照 / 字节数），列表、统计与分页只读这一张表。
 * - image_blobs: 原图 Blob + 缩略图 Blob，仅在显示某张图、预览或下载时按 id 读取。
 * - slots:       每个插图槽位保存【全部重 roll 历史列表】+ 当前选中项（支持删除任意单张）。
 * - galleries:   多个自定义相册（名称 / 简介 / 封面 / imageIds），清理缓存严格跳过所有相册图片！
 * - tag_dicts:   词库元数据；tag_dict_entries 存词条数组，避免列表元数据时把几万条词条整表读回。
 * 旧版 v3 数据在升级时原地拆分迁移；缺缩略图的旧图由服务层按需回退读取原图。
 * 零外部依赖，行首 export；支持传入自定义 indexedDB 工厂以便 Node 离线单测。 */
var IMAGE_DB_NAME = 'kami-image-db-v1';
var IMAGE_DB_VER = 4;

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
function hasEmbeddedBlob(rec) {
  return !!(rec && (Object.prototype.hasOwnProperty.call(rec, 'blob') || Object.prototype.hasOwnProperty.call(rec, 'thumbBlob')));
}
function tagMetaOnly(rec) {
  return {
    id: rec.id,
    etag: rec.etag || '',
    updatedAt: rec.updatedAt || 0,
    source: rec.source || '',
    count: typeof rec.count === 'number' ? rec.count : (Array.isArray(rec.entries) ? rec.entries.length : 0)
  };
}
function indexUsable(store, name) {
  return !!(store && typeof store.index === 'function' && (!store.indexNames || !store.indexNames.contains || store.indexNames.contains(name)));
}

export function createKamiImageDb(env) {
  env = env || {};
  var dbFactory = env.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null);
  var dbName = env.dbName || IMAGE_DB_NAME;
  var nav = env.navigator || (typeof navigator !== 'undefined' ? navigator : null);
  var dbPromise = null, connection = null, disposed = false, waitTimer = null;
  var marker = dbName + ':defer-v4';
  // 旧预设的 iframe 已被销毁时，父页持有的 v2/v3 连接可能再也收不到关闭回调。
  // 首次遇到旧库时沿用原格式读写，本页反复切换也不申请升级。刷新后再原子迁移。
  async function openVersion() {
    if (!env.host || typeof dbFactory.databases !== 'function') return IMAGE_DB_VER;
    var old;
    try { old = (await dbFactory.databases()).find(function (d) { return d.name === dbName; }); }
    catch (e) { return IMAGE_DB_VER; }
    if (!old || (old.version !== 2 && old.version !== 3)) return IMAGE_DB_VER;
    try {
      var page = String(env.host.performance.timeOrigin);
      var storage = env.host.sessionStorage;
      var prior = storage.getItem(marker);
      if (prior && prior !== page) return IMAGE_DB_VER;
      storage.setItem(marker, page);
    } catch (e) { /* 禁用会话存储时保持旧格式可用 */ }
    return old.version;
  }
  function clearWait() {
    if (waitTimer != null) { clearTimeout(waitTimer); waitTimer = null; }
  }
  function dispose() {
    disposed = true;
    clearWait();
    if (connection) connection.close();
    connection = null;
    dbPromise = null;
  }
  function legacy(db) { return db && (db.version === 2 || db.version === 3); }

  function openDb() {
    if (!dbFactory) { return Promise.reject(new Error('当前环境不支持 IndexedDB')); }
    if (disposed) return Promise.reject(new Error("图片库连接已关闭"));
    if (dbPromise) { return dbPromise; }
    var warned = false;
    function blocked() {
      if (disposed || warned || !env.onBlocked) return;
      warned = true;
      env.onBlocked();
    }
    if (env.onBlocked) waitTimer = setTimeout(blocked, 8000);
    dbPromise = openVersion().then(function (version) {
      if (disposed) throw new Error('图片库连接已关闭');
      return connect(version, blocked);
    }).catch(function (e) { clearWait(); dbPromise = null; throw e; });
    return dbPromise;
  }

  function connect(version, blocked) {
    return new Promise(function (resolve, reject) {
      var req = dbFactory.open(dbName, version);
      req.onblocked = blocked;
      req.onupgradeneeded = function (ev) {
        clearWait();
        if (disposed) { req.transaction.abort(); return; }
        var db = req.result;
        var tx = req.transaction || null;
        var oldVersion = (ev && typeof ev.oldVersion === 'number') ? ev.oldVersion : 0;
        var imgs;
        if (!db.objectStoreNames.contains('images')) {
          imgs = db.createObjectStore('images', { keyPath: 'id' });
          if (typeof imgs.createIndex === 'function') {
            try { imgs.createIndex('chatId', 'chatId', { unique: false }); } catch (e) { }
            try { imgs.createIndex('createdAt', 'createdAt', { unique: false }); } catch (e) { }
          }
        } else if (tx) {
          imgs = tx.objectStore('images');
        }
        if (imgs && typeof imgs.createIndex === 'function' && (!imgs.indexNames || !imgs.indexNames.contains || !imgs.indexNames.contains('charRefs'))) {
          try { imgs.createIndex('charRefs', 'charRefs', { unique: false, multiEntry: true }); } catch (e) { }
        }
        if (imgs && imgs.indexNames && typeof imgs.indexNames.contains === 'function') {
          if (!imgs.indexNames.contains('chatId')) imgs.createIndex('chatId','chatId');
          if (!imgs.indexNames.contains('source')) imgs.createIndex('source','source');
          if (!imgs.indexNames.contains('createdAt')) imgs.createIndex('createdAt','createdAt');
        }
        if (!db.objectStoreNames.contains('image_blobs')) {
          db.createObjectStore('image_blobs', { keyPath: 'id' });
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
        if (!db.objectStoreNames.contains('tag_dict_entries')) {
          db.createObjectStore('tag_dict_entries', { keyPath: 'id' });
        }
        /* v3 -> v4：把旧记录里的原图/缩略图移入 image_blobs，图片表只留元数据。
         * 迁移用游标链（在 onsuccess 内继续发请求），保持升级事务存活；
         * 不支持游标的极简替身或全新库没有旧记录时直接跳过，读取路径仍兼容带内嵌 Blob 的旧记录。 */
        if (tx && oldVersion > 0 && oldVersion < 4) {
          var blobs = null, tagEntries = null;
          try { blobs = tx.objectStore('image_blobs'); } catch (e) { }
          if (imgs && blobs && typeof imgs.openCursor === 'function') {
            var imgCur = imgs.openCursor();
            imgCur.onsuccess = function () {
              var cur = imgCur.result;
              if (!cur) { return; }
              var rec = cur.value;
              if (hasEmbeddedBlob(rec)) {
                blobs.put({ id: rec.id, blob: rec.blob || null, thumbBlob: rec.thumbBlob || null });
                cur.update(metaOnly(rec, true));
              }
              cur.continue();
            };
          }
          try { tagEntries = tx.objectStore('tag_dict_entries'); } catch (e) { }
          var tds = null;
          try { tds = tx.objectStore('tag_dicts'); } catch (e) { }
          if (tds && tagEntries && typeof tds.openCursor === 'function') {
            var tagCur = tds.openCursor();
            tagCur.onsuccess = function () {
              var cur = tagCur.result;
              if (!cur) { return; }
              var rec = cur.value;
              if (rec && Array.isArray(rec.entries)) {
                tagEntries.put({ id: rec.id, entries: rec.entries });
                cur.update(tagMetaOnly(rec));
              }
              cur.continue();
            };
          }
        }
      };
      req.onsuccess = function () {
        var db = req.result;
        clearWait();
        if (disposed) { db.close(); reject(new Error('图片库连接已关闭')); return; }
        connection = db;
        if (env.host && db.version === IMAGE_DB_VER) {
          try { env.host.sessionStorage.removeItem(marker); } catch (e) { }
        }
        db.onversionchange = function () {
          db.close();
          if (connection === db) { connection = null; dbPromise = null; }
        };
        resolve(db);
      };
      req.onerror = function () { reject(req.error || new Error('打开图片数据库失败')); };
    });
  }

  function withTx(stores, mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        if (disposed) { reject(new Error('图片库连接已关闭')); return; }
        if (legacy(db)) stores = stores.filter(function (s) { return s !== 'image_blobs' && s !== 'tag_dict_entries'; });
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

  function metaOnly(rec, keepBytes) {
    if (!rec) { return null; }
    var total = keepBytes && typeof rec.bytes === 'number' && rec.bytes > 0
      ? rec.bytes
      : (rec.bytes && !hasEmbeddedBlob(rec) ? rec.bytes : (blobBytes(rec.blob) + blobBytes(rec.thumbBlob)));
    return {
      id: rec.id,
      mime: rec.mime,
      width: rec.width,
      height: rec.height,
      bytes: total,
      thumbBytes: typeof rec.thumbBytes === 'number' ? rec.thumbBytes : blobBytes(rec.thumbBlob),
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

  function deleteImageRec(tx, id) {
    var reqs = [idbWrap(tx.objectStore('images').delete(id))];
    if (!legacy(tx.db)) reqs.push(idbWrap(tx.objectStore('image_blobs').delete(id)));
    return reqs;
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
    var meta = metaOnly(rec, true);
    return withTx(['images', 'image_blobs', 'slots'], 'readwrite', async function (tx) {
      await idbWrap(tx.objectStore('images').put(legacy(tx.db) ? rec : meta));
      if (!legacy(tx.db)) await idbWrap(tx.objectStore('image_blobs').put({ id: imageId, blob: entry.blob || null, thumbBlob: entry.thumbBlob || null }));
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
      return { image: meta, slot: slot };
    });
  }

  /* 合并返回元数据与原图，仅供下载 / 复制 / 旧调用方按需读取单张。 */
  function getImage(id) {
    return withTx(['images', 'image_blobs'], 'readonly', async function (tx) {
      var pair = await Promise.all([
        idbWrap(tx.objectStore('images').get(id)),
        legacy(tx.db) ? null : idbWrap(tx.objectStore('image_blobs').get(id))
      ]);
      var meta = pair[0], blobs = pair[1];
      if (!meta && !blobs) { return undefined; }
      var out = Object.assign({}, meta || { id: id });
      if (blobs) {
        out.blob = blobs.blob || null;
        out.thumbBlob = blobs.thumbBlob || null;
      } else if (meta) {
        out.blob = meta.blob || null;
        out.thumbBlob = meta.thumbBlob || null;
      }
      return out;
    });
  }

  /* 只读元数据，不触碰原图。 */
  function getImageMeta(id) {
    return withTx(['images'], 'readonly', async function (tx) {
      var rec = await idbWrap(tx.objectStore('images').get(id));
      return rec ? metaOnly(rec, true) : null;
    });
  }

  /* 按需读取单张载荷：variant='thumb' 优先缩略图；opts.fallbackFull 允许缺缩略图的旧图回退读原图。
   * 返回 { blob, kind }，kind 为实际读到的版本（'thumb' / 'full'），由服务层决定缓存与回收。 */
  function getImagePayload(id, opts) {
    opts = opts || {};
    var want = opts.variant === 'full' ? 'full' : 'thumb';
    return withTx(['images', 'image_blobs'], 'readonly', async function (tx) {
      var blobs = null;
      if (!legacy(tx.db)) blobs = await idbWrap(tx.objectStore('image_blobs').get(id));
      if (!blobs) {
        /* 旧库尚未拆分时兼容内嵌 Blob 的记录 */
        var rec = await idbWrap(tx.objectStore('images').get(id));
        if (rec && (rec.blob || rec.thumbBlob)) { blobs = { blob: rec.blob || null, thumbBlob: rec.thumbBlob || null }; }
      }
      if (!blobs) { return null; }
      if (want === 'thumb') {
        if (blobs.thumbBlob) { return { blob: blobs.thumbBlob, kind: 'thumb' }; }
        if (opts.fallbackFull && blobs.blob) { return { blob: blobs.blob, kind: 'full' }; }
        return null;
      }
      if (blobs.blob) { return { blob: blobs.blob, kind: 'full' }; }
      return null;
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
    return withTx(['images', 'image_blobs', 'slots', 'galleries'], 'readwrite', async function (tx) {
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
          await Promise.all(deleteImageRec(tx, imageId));
          deletedImage = true;
        }
      }
      return { removedFromSlot: true, deletedImage: deletedImage, keptByGallery: keptByGallery, slot: slot };
    });
  }

  function matchesListFilter(r, opts, wantChar, prot) {
    if (!r) { return false; }
    if (opts.includePreviews !== true && r.source === 'preview') { return false; }
    if (opts.chatId && r.chatId !== opts.chatId) { return false; }
    if (wantChar && (!Array.isArray(r.charRefs) || r.charRefs.indexOf(wantChar) < 0)) { return false; }
    if (opts.ungroupedOnly && prot.has(r.id)) { return false; }
    return true;
  }

  /* 列表只读元数据表，不再把原图 Blob 读进内存。
   * opts: { chatId, charRef, ungroupedOnly, includePreviews, galleryId, offset, limit }
   * 指定 galleryId 时按相册内的收藏顺序返回（与旧版前端按 imageIds 映射的顺序一致）。 */
  function listImages(opts) {
    opts = opts || {};
    var wantChar = opts.charRef ? String(opts.charRef).trim() : '';
    var wantChat = opts.chatId ? String(opts.chatId) : '';
    return withTx(['images', 'galleries'], 'readonly', async function (tx) {
      var imgStore = tx.objectStore('images');
      var galleries = await idbWrap(tx.objectStore('galleries').getAll());
      var prot = collectProtected(galleries);
      var offset = Math.max(0, Math.floor(Number(opts.offset) || 0));
      var limit = Number(opts.limit) > 0 ? Math.floor(Number(opts.limit)) : 0;

      var gal = null;
      if (opts.galleryId) {
        for (var gi = 0; gi < galleries.length; gi++) {
          if (galleries[gi] && galleries[gi].id === opts.galleryId) { gal = galleries[gi]; break; }
        }
        if (!gal || !Array.isArray(gal.imageIds) || !gal.imageIds.length) {
          return { total: 0, items: [] };
        }
      }
      // 先用索引取编号、筛选和排序，只读本页的提示词快照。
      if (limit && imgStore.indexNames && typeof imgStore.indexNames.contains === 'function' &&
          ['source','createdAt','charRefs','chatId'].every(function(name) {
            return imgStore.indexNames.contains(name) && typeof imgStore.index(name).getAllKeys === 'function';
          })) {
        var keys = function (name, match) { return idbWrap(imgStore.index(name).getAllKeys(match)); };
        var sets = await Promise.all([
          keys('createdAt'), opts.includePreviews === true ? [] : keys('source','preview'),
          wantChat ? keys('chatId',wantChat) : null, wantChar ? keys('charRefs',wantChar) : null
        ]);
        var previews = new Set(sets[1]), chats = sets[2] && new Set(sets[2]), chars = sets[3] && new Set(sets[3]);
        var orderedIds = sets[0].reverse();
        if (gal) {
          var existing = new Set(orderedIds);
          orderedIds = Array.from(new Set(gal.imageIds)).filter(function(id) { return existing.has(id); });
        }
        var ids = orderedIds.filter(function(id) {
          return !previews.has(id) && (!chats || chats.has(id)) && (!chars || chars.has(id)) &&
            (!opts.ungroupedOnly || !prot.has(id));
        });
        var selected = await Promise.all(ids.slice(offset,offset+limit).map(function(id) { return idbWrap(imgStore.get(id)); }));
        return {total:ids.length,items:selected.map(function(rec) {
          var meta = metaOnly(rec,true);
          meta.inGallery = prot.has(rec.id);
          return meta;
        })};
      }
      if (gal) {
        var rows = await Promise.all(Array.from(new Set(gal.imageIds)).filter(Boolean).map(function(id) {
          return idbWrap(imgStore.get(id));
        }));
        var byId = new Map();
        for (var ri = 0; ri < rows.length; ri++) {
          if (rows[ri]) { byId.set(rows[ri].id, rows[ri]); }
        }
        var ordered = [];
        var seenIds = new Set();
        for (var ii = 0; ii < gal.imageIds.length; ii++) {
          var gid = gal.imageIds[ii];
          if (!gid || seenIds.has(gid)) { continue; }
          seenIds.add(gid);
          var row = byId.get(gid);
          if (!row || !matchesListFilter(row, opts, wantChar, prot)) { continue; }
          ordered.push(row);
        }
        var slice = limit > 0 ? ordered.slice(offset, offset + limit) : ordered.slice(offset);
        return {
          total: ordered.length,
          items: slice.map(function (r) {
            var m = metaOnly(r, true);
            m.inGallery = true;
            return m;
          })
        };
      }

      var candidate;
      if (wantChar && indexUsable(imgStore, 'charRefs')) {
        candidate = await idbWrap(imgStore.index('charRefs').getAll(wantChar));
      } else if (wantChat && indexUsable(imgStore, 'chatId')) {
        candidate = await idbWrap(imgStore.index('chatId').getAll(wantChat));
      } else {
        candidate = await idbWrap(imgStore.getAll());
      }
      var filtered = [];
      for (var i = 0; i < candidate.length; i++) {
        var r = candidate[i];
        if (!matchesListFilter(r, opts, wantChar, prot)) { continue; }
        filtered.push(r);
      }
      filtered.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      var page = limit > 0 ? filtered.slice(offset, offset + limit) : filtered.slice(offset);
      return {
        total: filtered.length,
        items: page.map(function (r) {
          var m = metaOnly(r, true);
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
    return withTx(['images', 'image_blobs', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var gs = tx.objectStore('galleries');
      var ss = tx.objectStore('slots');
      var pair = await Promise.all([idbWrap(gs.getAll()), idbWrap(ss.getAll())]);
      var galleries = pair[0];
      var slots = pair[1];
      var prot = opts.forceProtected ? new Set() : collectProtected(galleries);
      var deleted = new Set(), skipped = 0;
      var reqs = [];
      for (var id of targetSet) {
        if (prot.has(id)) { skipped++; continue; }
        reqs.push(...deleteImageRec(tx, id));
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
    return withTx(['images', 'image_blobs', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var gs = tx.objectStore('galleries');
      var ss = tx.objectStore('slots');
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
          reqs.push(...deleteImageRec(tx, id));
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

  /* 清理缓存：严格跳过所有相册（galleries）引用的图片与预览图（source === 'preview'）！
   * 只遍历元数据表计算释放空间，并同步删掉原图载荷记录，不把整图读入内存。 */
  function clearCache(opts) {
    opts = opts || {};
    return withTx(['images', 'image_blobs', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var ss = tx.objectStore('slots');
      var gs = tx.objectStore('galleries');
      var triple = await Promise.all([idbWrap(tx.objectStore('images').getAll()), idbWrap(gs.getAll()), idbWrap(ss.getAll())]);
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
        reqs.push(...deleteImageRec(tx, r.id));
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
    return withTx(['tag_dicts', 'tag_dict_entries'], 'readonly', async function (tx) {
      var pair = await Promise.all([
        idbWrap(tx.objectStore('tag_dicts').get(id)),
        legacy(tx.db) ? null : idbWrap(tx.objectStore('tag_dict_entries').get(id))
      ]);
      var meta = pair[0], entries = pair[1];
      if (!meta && !entries) { return null; }
      var out = Object.assign({}, meta || { id: id });
      if (entries && Array.isArray(entries.entries)) { out.entries = entries.entries; }
      else if (!Array.isArray(out.entries)) { out.entries = []; }
      out.count = typeof out.count === 'number' ? out.count : out.entries.length;
      return out;
    }).then(function (r) { return r || null; });
  }
  function putTagDict(rec) {
    if (!rec || !rec.id) { return Promise.resolve(null); }
    var meta = tagMetaOnly(rec);
    return withTx(['tag_dicts', 'tag_dict_entries'], 'readwrite', async function (tx) {
      if (legacy(tx.db)) return idbWrap(tx.objectStore('tag_dicts').put(rec));
      await idbWrap(tx.objectStore('tag_dicts').put(meta));
      if (Array.isArray(rec.entries)) {
        await idbWrap(tx.objectStore('tag_dict_entries').put({ id: rec.id, entries: rec.entries }));
      } else {
        await idbWrap(tx.objectStore('tag_dict_entries').delete(rec.id));
      }
    }).then(function () { return rec; });
  }
  function deleteTagDict(id) {
    if (!id) { return Promise.resolve(false); }
    return withTx(['tag_dicts', 'tag_dict_entries'], 'readwrite', async function (tx) {
      await Promise.all([
        idbWrap(tx.objectStore('tag_dicts').delete(id)),
        legacy(tx.db) ? null : idbWrap(tx.objectStore('tag_dict_entries').delete(id))
      ]);
    }).then(function () { return true; });
  }
  function listTagDictMeta() {
    return withTx(['tag_dicts'], 'readonly', function (tx) {
      return idbWrap(tx.objectStore('tag_dicts').getAll());
    }).then(function (rows) {
      return (rows || []).map(tagMetaOnly);
    });
  }

  /* 删除整个槽位并物理清理其下未被相册或其他槽位引用的孤立图片 */
  function deleteSlot(slotKey) {
    var key = String(slotKey || '');
    if (!key) { return Promise.resolve({ deletedSlot: false, deletedImages: [] }); }
    return withTx(['images', 'image_blobs', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var ss = tx.objectStore('slots');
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
          reqs.push(...deleteImageRec(tx, imgId));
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
    return withTx(['images', 'image_blobs', 'slots', 'galleries'], 'readwrite', async function (tx) {
      var ss = tx.objectStore('slots');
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
          reqs.push(...deleteImageRec(tx, imgId));
          deletedImages.push(imgId);
        }
      }
      await Promise.all(reqs);
      return { deletedSlots: deletedSlots, deletedImages: deletedImages };
    });
  }

  return {
    dispose: dispose,
    saveGeneratedImage: saveGeneratedImage,
    getImage: getImage,
    getImageMeta: getImageMeta,
    getImagePayload: getImagePayload,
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
