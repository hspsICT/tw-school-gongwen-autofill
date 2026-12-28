/*
 * 雲端學務系統（cloudschool.chc.edu.tw）「訊息管理 → 新增訊息」：接手公文清單「📤 送校網」的公文，
 * 填好標題、內容、公告期間，並把附件放進「選取檔案」。改作自 jung915st 臺中版的 news.js（同一套系統）。
 * 分類、公開或內部只照設定頁的預設值選，沒設就由承辦人選。
 * 附件會代按「開始上傳」（只是傳到這份還沒儲存的表單），再把連結放到內容最後面（格式同編輯器的「插入檔案列表」）。
 * 「儲存」才會發出公告，一律由承辦人按，這支程式不會按。
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  const { sleep, waitFor, show, fire, setContent, countPost, take, sortFiles, rememberKinds, askedForKinds, giveKinds, fail } = globalThis.GwPost;
  const DEFAULT_LIMIT = { mb: 10, exts: ['jpg', 'png', 'odt', 'ods', 'odp', 'odg', 'pdf', 'mp3', 'mp4', 'ogv', 'zip', '7z'] };
  // 各校網址相同，進哪一校由登入決定；頁面標題是「○○國民小學校務系統- 訊息管理」，拿來告訴承辦人現在是哪一校
  const school = () => (document.title.match(/^\s*(.+?)(?:校務|學務)系統/) || [])[1] || '';
  // ---------- 填表單 ----------
  function setPeriod(form, end) {
    const el = form.querySelector('#dateRange');
    const start = el && (el.value.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/) || [])[0]; // 開始時間沿用雲端學務系統帶出的現在時間
    if (!start) return '';
    // 到當天 23:50（和系統自己帶出的一樣）：日期選擇器以 10 分鐘為單位，23:59 會進位到隔天
    el.value = `${start} - ${end.value.slice(0, 10)} 23:50`;
    fire(el, 'input', 'keyup', 'change'); // 日期選擇器聽 keyup 更新內部的起迄
    // 以欄位最後的值告訴使用者
    return (el.value.match(/ - (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/) || [])[1] || '';
  }
  // 每校可以自己設定允許的格式與大小，以頁面上寫的為準
  function uploadLimit(form) {
    const m = (form.textContent || '').match(/檔案上傳格式[^0-9]{0,12}(\d+)\s*MB[^:：]{0,4}[:：]\s*([a-z0-9]+(?:\s*,\s*[a-z0-9]+)*)/i);
    return m ? { mb: Number(m[1]), exts: m[2].toLowerCase().split(/\s*,\s*/) } : DEFAULT_LIMIT;
  }
  async function pickFiles(form, files) {
    const { good, bad } = sortFiles(files, uploadLimit(form));
    if (!good.length) return { good, bad };
    const input = await waitFor(() => form.querySelector('input[type=file]'));
    if (!input) return { good: [], bad: [...bad, ...good.map((f) => `${f.name}（找不到「選取檔案」）`)] };
    const put = (list) => {
      const target = form.querySelector('input[type=file]');
      const dt = new DataTransfer();
      for (const f of list) { dt.items.add(f); mine.add(f.name); }
      target.files = dt.files;
      fire(target, 'change');
    };
    if (input.multiple) put(good);
    else for (const f of good) { put([f]); await sleep(200); }
    return { good, bad };
  }
  // 上傳完成的檔案會出現在「已上傳檔案列表」，編號是 24 碼。只處理這支程式放進去的檔案；從列表刪除時，連結也一起拿掉
  const mine = new Set();
  function watchUploads(form) {
    const list = form.querySelector('#filelisted');
    if (!list || list.gwWatched) return !!list;
    list.gwWatched = true;
    const nameOf = (li) => { const a = li.querySelector(':scope > a'); return a ? a.textContent.trim() : ''; };
    const isFile = (n) => n.nodeType === 1 && /^[0-9a-f]{24}$/.test(n.id) && mine.has(nameOf(n));
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) if (isFile(n)) window.postMessage({ type: 'GW_NEWS_LINK', id: n.id, name: nameOf(n) }, location.origin);
        for (const n of r.removedNodes) if (isFile(n)) window.postMessage({ type: 'GW_NEWS_UNLINK', id: n.id }, location.origin);
      }
    }).observe(list, { childList: true });
    return true;
  }
  // 代按「開始上傳」並等結果。待上傳的列在 #filelist，傳好的移到 #filelisted（編號 24 碼），出錯的寫在 #console。
  // 回傳 { done, failed, linked }；按鈕不在、或待上傳裡有承辦人自己選的檔案時回傳 null，留給承辦人按
  async function upload(form, files) {
    const wait = document.getElementById('filelist');
    const list = document.getElementById('filelisted');
    const button = document.getElementById('uploadfiles');
    if (!files.length || !wait || !list || !button || button.type === 'submit') return null;
    const rows = () => [...wait.children];
    const has = (li, name) => li.textContent.trim().startsWith(name + ' (');
    const row = (name) => rows().find((li) => has(li, name));
    const errors = () => ((document.getElementById('console') || {}).textContent || '').split('Error #').length;
    const old = new Set([...list.children].map((li) => li.id));
    const names = files.map((f) => f.name);
    const oldErrors = errors();
    await waitFor(() => names.every(row), 5000);
    const queued = names.filter(row);
    if (rows().some((li) => ![...mine].some((n) => has(li, n)))) return null;
    if (queued.length) button.click();
    for (let was = '', at = Date.now(); form.isConnected;) {
      const left = queued.filter(row);
      if (!left.length || errors() - oldErrors >= left.length) break; // 都有結果了
      const now = wait.textContent + list.children.length;
      if (now !== was) { was = now; at = Date.now(); }
      if (Date.now() - at > 90000) break; // 一分半都沒有進度
      await sleep(200);
    }
    const added = [...list.children].filter((li) => /^[0-9a-f]{24}$/.test(li.id) && !old.has(li.id));
    const nameOf = (li) => { const a = li.querySelector(':scope > a'); return a ? a.textContent.trim() : ''; };
    const hits = added.filter((li) => names.includes(nameOf(li)));
    const done = hits.map(nameOf);
    const text = () => (document.getElementById('contentData') || {}).value || '';
    const linked = await waitFor(() => hits.every((li) => text().includes('/show-file/' + li.id)), 5000);
    return { done, failed: names.filter((n) => !done.includes(n)), linked };
  }
  // 單選鈕：照名稱選。已經選過的不動；回傳目前選的名稱，對不上時回傳空字串
  const radios = (form, name) => [...form.querySelectorAll(`input[type=radio][name="${name}"]`)];
  const labelOf = (i) => { const l = i.closest('label') || (i.id && document.querySelector(`label[for="${i.id}"]`)); return l ? l.textContent.trim() : ''; };
  async function choose(form, name, want, force) {
    const all = radios(form, name);
    const now = all.find((i) => i.checked);
    if (now && !force) return labelOf(now);
    const hit = want && all.find((i) => labelOf(i) === want);
    if (!hit) return '';
    window.postMessage({ type: 'GW_NEWS_CHECK', name, value: hit.value }, location.origin); // 按鈕外觀由頁面的程式畫，要在頁面世界選
    return (await waitFor(() => hit.checked, 2000)) ? want : '';
  }
  async function fill(doc, cfg, force = false) {
    const form = document.getElementById('newsForm');
    const title = form && form.querySelector('#title');
    if (!title) throw new Error('「新增訊息」表單沒有開出來');
    const where = school() ? [`發布學校：${school()}`] : [];
    const askFirst = () => show([...where, '表單裡已經有內容，還沒有改動。要換成這份公文嗎？'], { actions: [{ label: '換成這份公文', onClick: () => fill(doc, cfg, true).catch(fail) }] });
    if (!force && title.value.trim()) return askFirst();
    const r = await setContent(doc.html, force);
    if (r.notEmpty) return askFirst();
    if (!r.ok) throw new Error(r.error);
    title.value = doc.title;
    fire(title, 'input', 'change');
    const period = setPeriod(form, doc.end);
    rememberKinds(radios(form, 'open_new_kind_id').map(labelOf), school()).catch(() => {});
    const kind = await choose(form, 'open_new_kind_id', cfg.postKind, force);
    const inside = await choose(form, 'is_inside', cfg.postInside, force);
    const linked = watchUploads(form);
    const { good, bad } = await pickFiles(form, doc.attachments);
    countPost();
    const lines = [...where, '已填好標題和內容' + (period ? `，公告期間到 ${period}。` : '。公告期間請自己設定。')];
    if (doc.scanned) lines.push('這份公文是掃描檔，讀不到內文，只帶入主旨，請自己補上說明。');
    if (doc.end.warning) lines.push(doc.end.warning);
    if (bad.length) lines.push('沒有帶入：' + bad.join('、'));
    if (kind || inside) lines.push(`已選好：${[kind && `分類「${kind}」`, inside && `「${inside}」`].filter(Boolean).join('、')}。`);
    if (cfg.postKind && !kind) lines.push(`這裡找不到預設的分類「${cfg.postKind}」。`);
    const todo = [!kind && '訊息分類', !inside && '公開或內部'].filter(Boolean).join('、');
    const last = `${todo ? `接著請選${todo}，` : '請'}檢查後自己按「儲存」。`;
    const send = async (files) => {
      if (!files.length) return [];
      const names = (all) => all.join('、');
      show([...lines, `附件上傳中：${names(files.map((f) => f.name))}`, '請等上傳完成再按「儲存」。']);
      const r = await upload(form, files);
      if (!r) return [`附件已選好 ${files.length} 個：${names(files.map((f) => f.name))}。請自己按「開始上傳」，${linked ? '傳完會自動把連結放到內容最後面。' : '再把附件連結插入內容。'}`];
      return [
        r.done.length && `附件已上傳 ${r.done.length} 個：${names(r.done)}。${r.linked ? '連結已放到內容最後面。' : '連結沒有放進內容，請用編輯器的「插入檔案列表」加上。'}`,
        r.failed.length && `沒有上傳成功：${names(r.failed)}。請從待上傳的列表移除，再用「選取檔案」重選一次。`,
      ].filter(Boolean);
    };
    const sent = await send(good);
    if (!form.isConnected) return; // 上傳途中表單被關掉
    show([...lines, ...sent, last], {
      actions: !doc.main ? [] : [{
        label: '附件也加上公文本文',
        onClick: () => (async () => {
          const m = await pickFiles(form, [doc.main]);
          const more = m.good.length ? [...await send(m.good), '公文本文有承辦人姓名和電話，公開前請確認。'] : ['沒有帶入：' + m.bad.join('、')];
          if (form.isConnected) show([...lines, ...sent, ...more, last]);
        })().catch(fail),
      }],
    });
  }
  async function start() {
    const addButton = () => document.querySelector('button[data-title="add"]');
    const openForm = () => { if (!document.querySelector('#newsForm #title')) addButton().click(); return waitFor(() => document.querySelector('#newsForm #title'), 15000); };
    if (await askedForKinds()) {
      if (!(await waitFor(addButton, 8000))) return giveKinds([]);
      await openForm();
      const form = document.getElementById('newsForm');
      return giveKinds(form ? radios(form, 'open_new_kind_id').map(labelOf) : [], school());
    }
    const { pendingHandoff, gwConfig } = await chrome.storage.local.get(['pendingHandoff', 'gwConfig']);
    if (!pendingHandoff || (gwConfig && gwConfig.postSite === 'school')) return; // 平常打開訊息管理時完全不介入
    if (!(await waitFor(addButton, 8000))) {
      return show(['有一份公文等著送校網，但這一頁沒有「新增訊息」按鈕。', '請確認已經登入，而且你的帳號可以發布訊息，再重新整理這一頁。'], { error: true });
    }
    const doc = await take(gwConfig);
    if (!doc) return;
    await openForm();
    await fill(doc, gwConfig || {});
  }
  start().catch(fail);
})();
