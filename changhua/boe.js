/*
 * 彰化縣教育處新雲端（newboe.chc.edu.tw）「公告簽收」和它的搜尋、科室分類結果：在每一則的「編號」下方加上送校網、存檔、轉寄。
 * 只讀取公告內容頁與附件下載網址，不按「簽收」，也不改變簽收狀態。
 * 按鈕、轉寄視窗沿用 odis.js；這裡只負責把公告整理成和公文一樣的資料。
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  const P = globalThis.GongwenParser;
  const MAX_TOTAL = 40 * 1048576; // 傳給背景程式的上限是 64 MB，base64 會多三分之一
  const AGENCY = '彰化縣政府教育處';
  const BLOCK = /^(P|DIV|LI|OL|UL|TABLE|TR|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE)$/;
  // 附件裡的公文本文（函.pdf、來文.pdf…）有承辦人資料，比照公文清單預設不公開
  const MAIN_DOC = /_print\.pdf$|^(?:來文|來函|原函|函文|函|公文)(?:本文|影本)?\.pdf$/i;
  const web = (href, base) => { try { const u = new URL(href, base); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch (e) { return ''; } };

  // 內文 → 一行一段的文字；自動編號的清單要把號碼寫出來
  function toLines(el) {
    const walk = (n, depth) => {
      if (n.nodeType === 3) return n.data.replace(/\s+/g, ' ');
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(n.tagName)) return '';
      if (n.tagName === 'BR') return '\n';
      const inner = /^(OL|UL)$/.test(n.tagName) ? depth + 1 : depth;
      let s = [...n.childNodes].map((c) => walk(c, inner)).join('');
      if (n.tagName === 'LI') {
        const ol = n.parentElement && n.parentElement.tagName === 'OL' ? n.parentElement : null;
        const no = ol ? (Number(ol.getAttribute('start')) || 1) + [...ol.children].filter((x) => x.tagName === 'LI').indexOf(n) : 0;
        s = (ol ? (depth > 1 ? `(${no})` : `${no}. `) : '・') + s.trimStart();
      }
      if (/^T[DH]$/.test(n.tagName)) return s.trim() + '　';
      return BLOCK.test(n.tagName) ? `\n${s}\n` : s;
    };
    // 有些公告的「一、」打成注音的「ㄧ、」
    return walk(el, 0).split('\n').map((x) => x.trim().replace(/^ㄧ(?=[、，])/, '一').replace(/^([(（])ㄧ(?=[)）])/, '$1一')).filter(Boolean);
  }

  // 內文 → 乾淨的 HTML：只留段落、粗體、清單、表格、連結，去掉樣式、圖片和程式
  const KEEP = /^(P|DIV|BR|STRONG|B|EM|I|U|OL|UL|LI|TABLE|THEAD|TBODY|TR|TH|TD|A)$/;
  function cleanHtml(el, doc, base) {
    const copy = (from, to) => {
      for (const n of from.childNodes) {
        if (n.nodeType === 3) { to.append(doc.createTextNode(n.data)); continue; }
        if (n.nodeType !== 1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE)$/.test(n.tagName)) continue;
        const href = n.tagName === 'A' ? web(n.getAttribute('href') || '', base) : '';
        const tag = /^H[1-6]$/.test(n.tagName) ? 'P' : n.tagName;
        if (!KEEP.test(tag) || (tag === 'A' && !href)) { copy(n, to); continue; }
        const e = doc.createElement(tag);
        if (tag === 'A') { e.setAttribute('href', href); e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener'); e.setAttribute('title', '另開新視窗'); }
        if (tag === 'TABLE') e.setAttribute('border', '1');
        for (const k of ['start', 'colspan', 'rowspan']) if (/^\d+$/.test(n.getAttribute(k) || '')) e.setAttribute(k, n.getAttribute(k));
        copy(n, e);
        if (/^(P|DIV)$/.test(tag) && !e.textContent.trim()) continue;
        to.append(e);
      }
    };
    const box = doc.createElement('div');
    copy(el, box);
    return box;
  }

  // 公告內容頁 → { meta, urls }。欄位名稱在每一列的第一格
  function parse(page, base) {
    const table = [...page.querySelectorAll('table')].find((t) => [...t.rows].some((r) => r.cells.length > 1 && r.cells[0].textContent.trim() === '內容'));
    if (!table) throw new Error('讀不到公告內容，請重新整理或登入後再試');
    const cell = (re) => { const r = [...table.rows].find((x) => x.cells.length > 1 && re.test(x.cells[0].textContent.trim())); return r ? r.cells[1] : null; };
    const text = (re) => { const c = cell(re); return c ? c.textContent.replace(/\s+/g, ' ').trim() : ''; };
    const head = text(/標題$/);
    const [, before, docNo, subject] = head.match(/^(.*?)\[(\d{5,})\]\s*(.*)$/) || [null, '', '', head];
    const d = text(/^時間/).match(/(\d{4})-(\d{2})-(\d{2})/);
    const roc = d ? [Number(d[1]) - 1911, d[2], d[3]] : null;
    const body = cell(/^內容$/);

    const links = [];
    const addLink = (a) => {
      const url = web(a.getAttribute('href') || '', base);
      const label = a.textContent.replace(/\s+/g, ' ').trim();
      if (url && !links.some((l) => l.url === url)) links.push({ url, label: /^https?:\/\//i.test(label) ? '' : label });
    };
    body.querySelectorAll('a[href]').forEach(addLink);
    const inBody = links.length;
    const linkCell = cell(/^相關連結/);
    if (linkCell) linkCell.querySelectorAll('a[href]').forEach(addLink);

    const urls = [];
    for (const re of [/^附加檔案/, /^相關照片/]) {
      const c = cell(re);
      for (const a of c ? c.querySelectorAll('a[href]') : []) {
        const url = web(a.getAttribute('href'), base);
        if (!url || new URL(url).origin !== new URL(base).origin || urls.some((x) => x.url === url)) continue;
        let name = a.textContent.replace(/\s+/g, ' ').trim();
        if (!name) { const last = new URL(url).pathname.split('/').pop(); try { name = decodeURIComponent(last); } catch (e) { name = last; } }
        urls.push({ url, name: P.fitFileName(name), main: MAIN_DOC.test(name) });
      }
    }

    const lines = toLines(body);
    const g = {
      agency: AGENCY, date: roc ? `${roc[0]}年${Number(roc[1])}月${Number(roc[2])}日` : '', docNo: '', speed: (before.match(/最速件|速件/) || [''])[0], subject,
      sectionOrder: lines.length ? ['主旨', '說明'] : ['主旨'],
      paragraphs: lines.length ? { 說明: lines.map((t) => ({ level: P.markerLevel(t), text: t })) } : {},
      attachmentMap: [], links,
    };
    const box = cleanHtml(body, page, base);
    if (links.length > inBody) {
      const p = page.createElement('p');
      p.textContent = '相關連結：';
      const ul = page.createElement('ul');
      for (const l of links.slice(inBody)) {
        const li = page.createElement('li');
        const a = page.createElement('a');
        for (const [k, v] of [['href', l.url], ['target', '_blank'], ['rel', 'noopener'], ['title', '另開新視窗']]) a.setAttribute(k, v);
        a.textContent = l.label || l.url;
        li.append(a);
        ul.append(li);
      }
      box.append(p, ul);
    }
    const meta = { docNo, subject, agency: AGENCY, date: roc ? roc.join('/') : '', html: box.innerHTML, images: !!body.querySelector('img'), g };
    return { meta, urls };
  }
  globalThis.gwBoeParse = parse;

  async function get(url, what, signal) {
    const r = await fetch(url, { credentials: 'same-origin', signal }).catch((e) => { throw e.name === 'TimeoutError' ? new Error(`${what}太久沒有回應，請稍後再試`) : e; });
    if (!r.ok) throw new Error(`${what}讀取失敗（${r.status}），請重新整理或登入後再試`);
    return r;
  }
  async function toB64(blob) {
    return new Promise((ok, no) => {
      const f = new FileReader();
      f.onload = () => ok(String(f.result).split(',')[1] || '');
      f.onerror = () => no(f.error);
      f.readAsDataURL(blob);
    });
  }
  async function noticePdf(href, meta) {
    const id = new URL(href).pathname.split('/')[2];
    const print = await (await get(new URL('/posts_print/' + id, href).href, '列印公告頁', AbortSignal.timeout(20000))).text();
    if (!print.includes(meta.docNo)) throw new Error('列印公告頁讀取失敗，請重新整理或登入後再試');
    const pdf = await globalThis.gwNoticePdf(print, { title: meta.subject, links: meta.g.links });
    return { name: P.sanitizeFileName(P.buildTitle(meta.g) || meta.docNo) + '（公告內容）.pdf', type: 'application/pdf', size: pdf.size, b64: await toB64(pdf), body: true };
  }
  async function getJob(href, setMsg, action) {
    const page = new DOMParser().parseFromString(await (await get(href, '公告')).text(), 'text/html');
    const { meta, urls } = parse(page, href);
    const files = [];
    let total = 0;
    for (const [i, u] of urls.entries()) {
      setMsg(`下載附件 ${i + 1}/${urls.length}…`);
      const r = await get(u.url, `附件「${u.name}」`);
      const type = (r.headers.get('content-type') || '').split(';')[0];
      if (type === 'text/html' && !/\.html?$/i.test(u.name)) throw new Error(`附件「${u.name}」下載不到，請重新登入後再試`);
      const blob = await r.blob();
      total += blob.size;
      if (total > MAX_TOTAL) throw new Error('附件合計超過 40 MB，請打開公告自己下載');
      files.push({ name: u.name, type, size: blob.size, b64: await toB64(blob), main: u.main });
    }
    // 公告沒有本文檔，存檔時把網站的「列印公告」頁轉成 PDF；送校網和轉寄不會帶這個檔案
    let note = meta.images ? `；公告內容裡的圖片沒有${action === 'save' ? '存進 PDF' : '帶入'}` : '';
    const { gwConfig } = action === 'post' ? await chrome.storage.local.get('gwConfig') : {};
    if (action === 'save' || (action === 'post' && !(gwConfig && gwConfig.saveOnPost === false))) {
      setMsg('整理公告內容…');
      try {
        files.push(await noticePdf(href, meta));
      } catch (e) {
        if (action === 'save') throw e;
        note += '；「列印公告」頁讀不到，沒有存公告內容的 PDF'; // 送校網用不到這份 PDF，照樣往下做
      }
    }
    return { meta, files, note };
  }

  // 搜尋、科室分類的結果頁沒有 data-th，改看表頭哪一欄是「編號」
  function numberCell(tr) {
    const td = tr.querySelector('td[data-th="編號"]');
    if (td) return td;
    const i = [...tr.closest('table').rows[0].cells].findIndex((c) => c.textContent.trim() === '編號');
    const cell = tr.cells[i];
    return cell && /^\s*\d{5,}\s*$/.test(cell.textContent) ? cell : null;
  }
  function decorate() {
    for (const a of document.querySelectorAll('table.rwd-table td a[href*="/posts_show/"]')) {
      const tr = a.closest('tr');
      if (tr.querySelector('.gw-boe')) continue;
      const td = numberCell(tr);
      if (!td) continue;
      const wrap = globalThis.GW_ODIS.makeButtons(document, (setMsg, action) => getJob(a.href, setMsg, action));
      const tip = { post: '讀取公告與附件，打開新增公告的頁面並填好；儲存由您自己按', save: '把公告內容與附件存起來，預設在「下載／公文」；要換資料夾請到「我的設定」', email: '把公告與附件整理成 Email 草稿，方便轉寄同仁' };
      const name = { post: '送校網', save: '存檔', email: '轉寄' }; // 不放圖示，三個才排得進一行
      for (const k of Object.keys(tip)) Object.assign(wrap.querySelector('.gw-btn.' + k), { title: tip[k], textContent: name[k] });
      wrap.querySelector('.gw-btn.more').remove();
      const box = document.createElement('div');
      box.className = 'gw-boe';
      box.append(wrap);
      td.append(box);
    }
  }
  function start() {
    if (!globalThis.GW_ODIS || !document.querySelector('table.rwd-table a[href*="/posts_show/"]')) return;
    const st = document.createElement('style');
    st.textContent = `.gw-boe { margin-top: 4px; white-space: normal; }
      .gw-boe .gw-btns { display: grid; grid-template-columns: repeat(3, max-content); gap: 4px; margin: 0; }
      .gw-boe .gw-msg { grid-column: 1 / -1; width: 0; min-width: 100%; overflow-wrap: anywhere; }
      .gw-boe .gw-msg:empty { display: none; }
      /* 公文系統的「精簡」模式不影響這裡 */
      html.gw-compact:not(.gw-hide-save) .gw-boe .gw-btns .gw-btn.save,
      html.gw-compact:not(.gw-hide-email) .gw-boe .gw-btns .gw-btn.email { display: inline-block !important; }`;
    document.head.append(st);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const x = document.querySelector('#gw-email-modal .gw-modal-x');
      if (x) x.click();
    });
    decorate();
  }
  start();
})();
