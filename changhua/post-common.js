/*
 * 送校網共用：讀公文、整理標題內容附件、右下角的說明視窗。改作自 jung915st 臺中版的 news.js。
 * 給 news.js（雲端學務系統）與 school.js（校網自帶公告）使用；這裡不碰網頁的表單。
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  const P = globalThis.GongwenParser;
  const lib = globalThis.pdfjsLib;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, ms = 10000) {
    for (const end = Date.now() + ms; ;) {
      const v = fn();
      if (v || Date.now() > end) return v;
      await sleep(200);
    }
  }

  // ---------- 右下角的說明視窗 ----------
  let box = null;
  function show(lines, { error = false, actions = [] } = {}) {
    if (!box) {
      const host = document.createElement('div');
      host.id = 'gw-news-panel';
      document.body.append(host);
      const root = host.attachShadow({ mode: 'open' });
      if (globalThis.GW_ICONS) globalThis.GW_ICONS.watch(root, true);
      root.innerHTML = `<style>
        section { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; width: 360px; max-width: calc(100vw - 32px); max-height: 60vh; overflow: auto;
          background: #fff; color: #1c2a21; border: 2px solid #2f6f3e; border-radius: 10px; padding: 14px 16px; box-shadow: 0 8px 24px rgba(0,0,0,.2);
          font: 15px/1.6 "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif; }
        section.err { border-color: #b42318; }
        h2 { font-size: 16px; margin: 0 32px 6px 0; }
        p { margin: 0 0 6px; overflow-wrap: anywhere; }
        .x { position: absolute; top: 8px; right: 8px; }
        button { font: inherit; font-size: 14px; padding: 4px 10px; margin: 4px 6px 0 0; border: 1px solid #2f6f3e; border-radius: 6px; background: #fff; color: #2f6f3e; cursor: pointer; }
        :focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; }
      </style><section role="status"><h2>公文小幫手</h2><button class="x" type="button" aria-label="關閉">✕</button><div class="body"></div></section>`;
      root.querySelector('.x').addEventListener('click', () => { host.remove(); box = null; });
      box = root.querySelector('section');
    }
    box.classList.toggle('err', error);
    const body = box.querySelector('.body');
    body.replaceChildren(...lines.map((t) => { const p = document.createElement('p'); p.textContent = t; return p; }));
    for (const a of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = a.label;
      b.addEventListener('click', () => { b.disabled = true; a.onClick(); });
      body.append(b);
    }
  }

  // ---------- 讀公文 ----------
  const toFile = (f) => new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type || 'application/octet-stream' });
  const readPdf = async (file, maxPages) => P.readPdf(lib, new Uint8Array(await file.arrayBuffer()), { maxPages });
  // 內文已有「一、二、」，編輯器又會自動編號；直接寫在標籤上，編輯器和公告頁都不會重複
  const plainLists = (html) => html.replace(/<(ol|ul) class="list-unstyled/g, '<$1 style="list-style-type: none" class="list-unstyled');
  // 兩個附件抓到同一個標題時加「(2)」，和存檔的檔名規則一樣
  function uniqueName(name, taken) {
    const dot = name.lastIndexOf('.');
    let out = name;
    for (let i = 2; taken.has(out.toLowerCase()); i++) out = dot > 0 ? `${name.slice(0, dot)}(${i})${name.slice(dot)}` : `${name}(${i})`;
    taken.add(out.toLowerCase());
    return out;
  }
  const withPrefix = (cfg, title) => (typeof cfg.postPrefix === 'string' ? cfg.postPrefix : globalThis.GW_EDITION.defaults.postPrefix) + title;
  // 要請承辦人注意的事，兩種校網的說明視窗都會列出來
  const notes = (title, end, { scanned = false, images = false } = {}) => [
    scanned && `這份公文讀不到內文（可能是掃描檔），${title ? '只帶入主旨，請自己補上說明' : '請自己填標題和內容'}。`,
    images && '公告內容裡的圖片沒有帶入，需要時請自己加上。',
    end.warning,
  ].filter(Boolean);
  // 教育處公告（boe.js 已經整理好，沒有本文 PDF）。附件裡的公文本文先不放，由承辦人決定
  function prepareNotice(raw, meta, cfg) {
    const { g } = meta;
    const taken = new Set();
    const usedNames = new Set();
    const list = raw.filter((f) => !f.body);
    const named = list.map((f, i) => new File([toFile(f)], uniqueName(P.renameAttachment(f.name, g, { total: list.length, order: i + 1, usedNames, appendFileType: !!cfg.appendFileType }), taken), { type: f.type }));
    const end = P.guessDisableTime(g, new Date());
    return {
      title: withPrefix(cfg, P.buildTitle(g)), html: meta.html, end, notes: notes(g.subject, end, { images: meta.images }),
      attachments: named.filter((f, i) => !list[i].main), main: named.find((f, i) => list[i].main) || null,
    };
  }
  async function prepare(files, meta, cfg) {
    const main = files.find((f) => P.isMainDocName(f.name)) || files.find((f) => /\.pdf$/i.test(f.name));
    if (!main) throw new Error('找不到公文本文 PDF');
    // 打不開的 PDF（損壞、加密）當成讀不到內文，標題和附件照樣帶
    const g = P.parseGongwen(await readPdf(main, 30).catch(() => ({ numPages: 0, pages: [] })));
    const scanned = !g.subject;
    if (scanned) Object.assign(g, { subject: meta.subject || '', agency: g.agency || meta.agency || '', date: g.date || meta.date || '' });
    const links = g.links.map((l) => ({ url: l.url, label: l.label || '' }));
    const others = files.filter((f) => f !== main);
    const usedNames = new Set(); // renameAttachment 用來編流水號
    const taken = new Set(); // 最後的檔名，含本文
    const mainName = uniqueName(P.mainDocFileName(g, { includeDocNoInMain: cfg.includeDocNoInMain, appendFileType: cfg.appendFileType, fallbackDate: meta.date }), taken);
    const attachments = [];
    for (const [i, f] of others.entries()) {
      const info = {};
      let name = P.renameAttachment(f.name, g, { total: others.length, order: i + 1, usedNames, meta: info });
      let pdfLinks = [];
      if (/\.pdf$/i.test(f.name)) {
        try {
          const pdf = await readPdf(f, 10);
          const title = info.inferred && P.extractAttachmentTitle(pdf, { maxPages: 2 });
          if (title) name = P.sanitizeFileName(title) + '.pdf';
          pdfLinks = P.labelLinks(pdf);
        } catch (e) { /* 附件讀不到文字：照樣帶入檔案 */ }
      }
      name = uniqueName(P.applyFormatTag(name, cfg.appendFileType), taken);
      for (const l of pdfLinks) if (!links.some((x) => x.url === l.url)) links.push({ url: l.url, label: l.label, from: name });
      attachments.push(new File([f], name, { type: f.type }));
    }
    const end = P.guessDisableTime(g, new Date());
    return {
      title: withPrefix(cfg, P.buildTitle(g)), html: plainLists(P.buildHtml(g, { includeSubject: scanned, links })), end, notes: notes(g.subject, end, { scanned }), attachments,
      main: new File([main], mainName, { type: main.type }),
    };
  }

  // ---------- 填表單用的小工具 ----------
  const fire = (el, ...types) => { for (const t of types) el.dispatchEvent(new Event(t, { bubbles: true })); };
  function setContent(html, force) {
    return new Promise((resolve) => {
      const on = (ev) => {
        if (ev.source !== window || !ev.data || ev.data.type !== 'GW_NEWS_CONTENT_DONE') return;
        window.removeEventListener('message', on);
        clearTimeout(timer);
        resolve(ev.data);
      };
      const timer = setTimeout(() => { window.removeEventListener('message', on); resolve({ ok: false, error: '內容編輯器沒有回應' }); }, 20000);
      window.addEventListener('message', on);
      window.postMessage({ type: 'GW_NEWS_CONTENT', html, force }, location.origin);
    });
  }
  function countPost() {
    const d = new Date();
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    chrome.storage.local.get('gwStats', (r) => {
      const s = r && r.gwStats && r.gwStats.month === month ? { ...r.gwStats } : { month, sign: 0, archive: 0, post: 0, save: 0, email: 0 };
      s.post = (Number(s.post) || 0) + 1;
      chrome.storage.local.set({ gwStats: s });
    });
  }
  // 這個分頁要填哪一份：編號寫在網址後面。先登入才打開時網址沒有編號，就填最近按的那一份
  const TAG = /^#gongwen-handoff-(\d+)$/;
  async function waiting() {
    const [, id] = location.hash.match(TAG) || [];
    return Number(id) || (await chrome.storage.local.get('pendingHandoff')).pendingHandoff || 0;
  }
  // 向背景程式拿公文並整理好；沒有公文可用時顯示原因，回傳 null
  async function take(cfg, id) {
    show(['正在讀取公文…']);
    const res = await chrome.runtime.sendMessage({ type: 'GW_TAKE', id });
    if (TAG.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search); // 重新整理時不再找這一份
    if (!res || !res.ok) throw new Error((res && res.error) || '擴充功能沒有回應');
    const notice = !!(res.meta && res.meta.g); // 教育處公告可以沒有附件
    if (!notice && !(res.files && res.files.length)) { show(['這份公文已經超過 30 分鐘，或在別的分頁填過了。請回公文系統再按一次「📤 送校網」。'], { error: true }); return null; }
    if (notice) return prepareNotice(res.files || [], res.meta, cfg || {});
    return prepare(res.files.map(toFile), res.meta || {}, cfg || {});
  }
  // 依網站的規定分成能放和不能放的檔案
  function sortFiles(files, { mb, exts }) {
    const why = (f) => (!exts.includes((f.name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase()) ? '系統不收這種格式，可以先另存成 PDF 或 ODT' : f.size > mb * 1048576 ? `超過 ${mb}MB` : '');
    return { good: files.filter((f) => !why(f)), bad: files.filter(why).map((f) => `${f.name}（${why(f)}）`) };
  }
  // 記住這個網站有哪些類別，設定頁可以直接挑
  async function rememberKinds(names, school = '') {
    const { gwPostKinds, gwPostSchool } = await chrome.storage.local.get(['gwPostKinds', 'gwPostSchool']);
    await chrome.storage.local.set({ gwPostSchool: { ...gwPostSchool, [location.origin]: school }, gwPostKinds: { ...gwPostKinds, [location.origin]: names.filter(Boolean).slice(0, 60) } });
  }
  // 設定頁按了「抓我的類別」：10 分鐘內、而且是同一個網站才算
  async function askedForKinds() {
    const { gwPostGrab: g } = await chrome.storage.local.get('gwPostGrab');
    return !!g && !g.done && g.origin === location.origin && Date.now() - g.ts < 600000;
  }
  // 只把類別名稱交回設定頁；這個分頁由設定頁關掉
  async function giveKinds(names, school) {
    if (!names.filter(Boolean).length) return show(['這一頁讀不到類別，設定沒有改動。請確認你的帳號可以新增公告，再回「我的設定」按一次。'], { error: true });
    await rememberKinds(names, school);
    await chrome.storage.local.set({ gwPostGrab: { origin: location.origin, done: Date.now() } });
    show([`已抓到 ${names.filter(Boolean).length} 個類別，可以關掉這一頁，回「我的設定」挑選。`]);
  }
  const fail = (e) => show(['沒有完成：' + (e && e.message ? e.message : e), '表單不會自動儲存。可以回公文系統再按一次「📤 送校網」。'], { error: true });

  globalThis.GwPost = { sleep, waitFor, show, fire, setContent, countPost, waiting, take, sortFiles, rememberKinds, askedForKinds, giveKinds, fail };
})();
