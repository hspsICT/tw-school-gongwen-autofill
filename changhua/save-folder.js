/*
 * 存到自己選的資料夾（設定頁「存檔位置」）。
 * chrome.downloads 只能寫進「下載」底下，所以改用瀏覽器的資料夾授權（File System Access），不用多加外掛權限。
 * 資料夾的授權記在 IndexedDB；背景程式不能跳出詢問，沒有授權時把檔案先放著，開 save.html 請使用者按「允許存檔」。
 */
(function (root) {
  'use strict';
  const JOB_AGE = 30 * 60 * 1000; // 沒有按允許的檔案只留 30 分鐘
  const open = () => new Promise((ok, no) => {
    const r = root.indexedDB.open('gw-save-folder', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('dir'); r.result.createObjectStore('jobs', { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  async function db(store, mode, fn) {
    const d = await open();
    try {
      return await new Promise((ok, no) => {
        const tx = d.transaction(store, mode);
        const q = fn(tx.objectStore(store));
        tx.oncomplete = () => ok(q.result);
        tx.onerror = tx.onabort = () => no(tx.error);
      });
    } finally { d.close(); }
  }
  const safe = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/[.\s]+$/, '') || '未命名';
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const has = (dir, name) => dir.getFileHandle(name).then(() => true, (e) => { if (e.name === 'NotFoundError') return false; throw e; });

  function explain(e, dirName) {
    if (e.name === 'NotFoundError') return `找不到「${dirName}」資料夾（可能改名、移走，或隨身碟沒接上），請到「我的設定」重新選`;
    if (e.name === 'NoModificationAllowedError') return '檔案正被其他程式開啟，請關掉後再存一次';
    if (e.name === 'QuotaExceededError') return `「${dirName}」所在的磁碟空間不夠`;
    if (e.name === 'NotAllowedError') return `沒有寫入「${dirName}」的權限，請到「我的設定」重新選`;
    return `存到「${dirName}」失敗：${e.message || e}`;
  }
  // 寫進資料夾，沒有的子資料夾自動建立。unique：同名時加「(2)」，不蓋掉舊檔
  async function write(dir, sub, files, unique) {
    const refused = [];
    let n = 0;
    try {
      let d = dir;
      for (const s of sub.split('/').filter(Boolean)) d = await d.getDirectoryHandle(safe(s), { create: true });
      for (const f of files) {
        let name = safe(f.name);
        const dot = name.lastIndexOf('.');
        for (let i = 2; unique && await has(d, name); i++) name = dot > 0 ? `${safe(f.name).slice(0, dot)}(${i})${safe(f.name).slice(dot)}` : `${safe(f.name)}(${i})`;
        let h;
        try { h = await d.getFileHandle(name, { create: true }); } catch (e) {
          if (e.name !== 'TypeError') throw e;
          refused.push(name); // 捷徑之類的檔案，Chrome 不讓網頁寫
          continue;
        }
        const w = await h.createWritable();
        try { await w.write(bytes(f.b64)); } catch (e) { await w.abort().catch(() => {}); throw e; }
        await w.close();
        n++;
      }
    } catch (e) { throw new Error(explain(e, dir.name)); }
    if (refused.length) throw new Error(`Chrome 不允許存這種檔案：${refused.join('、')}${n ? `，其他 ${n} 個已存好` : ''}`);
    return n;
  }

  const api = {
    get: () => db('dir', 'readonly', (s) => s.get('save')),
    set: (h) => db('dir', 'readwrite', (s) => (h ? s.put(h, 'save') : s.delete('save'))),
    granted: async (h) => await h.queryPermission({ mode: 'readwrite' }) === 'granted',
    jobs: async () => (await db('jobs', 'readonly', (s) => s.getAll())).filter((j) => Date.now() - j.ts < JOB_AGE),
    addJob: async (job) => {
      const live = new Set((await api.jobs()).map((j) => j.id));
      await db('jobs', 'readwrite', (s) => { s.getAllKeys().onsuccess = (e) => { for (const k of e.target.result) if (!live.has(k)) s.delete(k); }; return s.put(job); });
    },
    dropJob: (id) => db('jobs', 'readwrite', (s) => s.delete(id)),
    write,
    // 回傳 null 代表沒有自選資料夾，呼叫的地方照舊存到「下載」
    async store(path, files, unique = false) {
      const dir = await api.get();
      if (!dir) return null;
      const sub = path.replace(/^公文\//, ''); // 自己選的資料夾底下不再多一層「公文」
      if (await api.granted(dir)) return { saved: await write(dir, sub, files, unique), where: `${dir.name}／${sub.split('/')[0]}` };
      await api.addJob({ id: crypto.randomUUID(), ts: Date.now(), path, sub, files: files.map(({ name, type, b64 }) => ({ name, type, b64 })), unique });
      return { saved: 0, asking: true, where: dir.name };
    },
    async ask() {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
      await chrome.tabs.create({ url: `save.html${t ? `?back=${t.id}` : ''}` });
    },
  };
  root.GW_FOLDER = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
