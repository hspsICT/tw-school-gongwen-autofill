/*
 * 教育處公告沒有本文檔，存檔時把網站自己的「列印公告」頁轉成 PDF，版面和按「列印公告」另存 PDF 相同。
 * 做法：列印頁放進看不見的框架讓瀏覽器排版（不執行裡面的程式，不會跳出列印），再照排好的位置把字畫成圖片。
 * 每一頁是一張灰階圖片（文字不能搜尋或複製），網址可以點；全部在自己的電腦上產生，不需要額外權限。
 */
(function () {
  'use strict';
  // A4，四邊留白和 Chrome 列印的預設值一樣（約 1 公分）。W、H、PT 換算 PDF 的點，其餘是網頁的像素
  const W = 595;
  const H = 842;
  const PW = 794;
  const PH = 1123;
  const EDGE = 38;
  const PT = W / PW;
  const DPI = 200;
  const URL_RE = /https?:\/\/[\x21-\x7e]+/g;

  // 讓瀏覽器排版，回傳框架
  async function open(html) {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-same-origin'); // 不准執行程式
    f.setAttribute('aria-hidden', 'true');
    f.setAttribute('scrolling', 'no'); // 捲軸會佔寬度，換行位置就跟列印不一樣
    f.tabIndex = -1;
    f.style.cssText = `position:fixed;left:-10000px;top:0;width:${PW - EDGE * 2}px;height:${PH - EDGE * 2}px;border:0;visibility:hidden`;
    const loaded = new Promise((r) => f.addEventListener('load', r, { once: true }));
    f.srcdoc = html;
    document.body.append(f);
    const late = (ms) => new Promise((r) => setTimeout(r, ms));
    await Promise.race([loaded, late(10000)]);
    const d = f.contentDocument;
    if (d.fonts) await Promise.race([d.fonts.ready, late(5000)]);
    return f;
  }

  // 排好的頁面 → 每一段字的位置（同一行連在一起的字算一段）、表格線、連結
  function read(d, links) {
    const view = d.defaultView;
    const seg = new Intl.Segmenter('zh-TW', { granularity: 'grapheme' });
    const texts = [];
    const lines = [];
    const urls = [];
    const rectsOf = (node, from, to) => { const r = d.createRange(); r.setStart(node, from); r.setEnd(node, to); return [...r.getClientRects()].filter((x) => x.width > 0); };
    const walk = d.createTreeWalker(d.body, 4);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (/^(SCRIPT|STYLE|NOSCRIPT)$/.test(node.parentElement.tagName) || !node.data.trim()) continue;
      const cs = view.getComputedStyle(node.parentElement);
      const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      let run = null;
      for (const { segment, index } of seg.segment(node.data)) {
        const [r] = rectsOf(node, index, index + segment.length);
        if (!r) continue;
        if (run && Math.abs(run.y - r.top) < 1 && Math.abs(run.x + run.w - r.left) < 1) { run.s += segment.replace(/\s/g, ' '); run.w = r.right - run.x; continue; }
        run = { s: segment.replace(/\s/g, ' '), x: r.left, y: r.top, w: r.width, h: r.height, font };
        texts.push(run);
      }
      const link = (url, from, to) => rectsOf(node, from, to).forEach((r) => urls.push({ url, x: r.left, y: r.top, w: r.width, h: r.height }));
      for (const m of node.data.matchAll(URL_RE)) { const url = m[0].replace(/[),.;'"<>]+$/, ''); link(url, m.index, m.index + url.length); }
      // 列印頁會把「報名網頁」這類連結變成純文字：補回可以點的網址
      for (const l of links) { const at = l.label ? node.data.indexOf(l.label) : -1; if (at >= 0) link(l.url, at, at + l.label.length); }
    }
    // 清單的號碼、圓點不是文字節點
    for (const li of d.querySelectorAll('li')) {
      if (view.getComputedStyle(li).listStyleType === 'none') continue;
      const box = li.getBoundingClientRect();
      const first = texts.find((t) => t.y >= box.top - 2 && t.y < box.bottom && t.x >= box.left - 1);
      if (!first) continue;
      const ol = li.parentElement.tagName === 'OL';
      const no = ol ? (li.parentElement.start || 1) + [...li.parentElement.children].filter((x) => x.tagName === 'LI').indexOf(li) : 0;
      texts.push({ ...first, s: ol ? `${no}.` : '•', x: box.left - 6, right: true });
    }
    for (const c of d.querySelectorAll('table, tr, td, th')) {
      const cs = view.getComputedStyle(c);
      const r = c.getBoundingClientRect();
      for (const [side, x1, y1, x2, y2] of [['top', r.left, r.top, r.right, r.top], ['bottom', r.left, r.bottom, r.right, r.bottom], ['left', r.left, r.top, r.left, r.bottom], ['right', r.right, r.top, r.right, r.bottom]]) {
        if (parseFloat(cs.getPropertyValue(`border-${side}-width`)) > 0) lines.push({ x1, y1, x2, y2 });
      }
    }
    return { texts, lines, urls };
  }

  // 分頁：每一頁的起點都落在兩行字中間，不把一行切成兩半
  function breaks(texts, room) {
    const rows = [];
    for (const t of [...texts].sort((a, b) => a.y - b.y)) {
      const last = rows[rows.length - 1];
      if (last && t.y < last.to - 2) last.to = Math.max(last.to, t.y + t.h);
      else rows.push({ from: t.y, to: t.y + t.h });
    }
    const out = [0];
    for (const r of rows) if (r.to - out[out.length - 1] > room && r.from > out[out.length - 1]) out.push(r.from);
    return out;
  }

  const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
  async function deflate(data) {
    const cs = new CompressionStream('deflate');
    const w = cs.writable.getWriter();
    w.write(data);
    w.close();
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }

  // 圖片 → PDF 檔，物件依序編號
  function build(title, pages) {
    const parts = [];
    const offs = [];
    let len = 0;
    const put = (d) => { const b = typeof d === 'string' ? bytes(d) : d; parts.push(b); len += b.length; };
    const obj = (n, head, stream) => {
      offs[n] = len;
      put(`${n} 0 obj\n${head}`);
      if (stream) { put('\nstream\n'); put(stream); put('\nendstream'); }
      put('\nendobj\n');
    };
    const hex = 'FEFF' + [...Array(title.length).keys()].map((i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase();
    const esc = (s) => s.replace(/[\\()]/g, '\\$&');
    const n = (v) => String(Math.round(v * 100) / 100);
    put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
    obj(3, `<< /Title <${hex}> >>`);
    pages.forEach((p, i) => {
      const k = 4 + i * 3;
      const annots = p.links.map((l) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${n(l.x)} ${n(H - l.y - l.h)} ${n(l.x + l.w)} ${n(H - l.y)}] /A << /S /URI /URI (${esc(l.url)}) >> >>`).join(' ');
      const draw = bytes(`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`);
      obj(k, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${k + 2} 0 R >> >> /Contents ${k + 1} 0 R${annots ? ` /Annots [${annots}]` : ''} >>`);
      obj(k + 1, `<< /Length ${draw.length} >>`, draw);
      obj(k + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${p.data.length} >>`, p.data);
    });
    const at = len;
    put(`xref\n0 ${offs.length}\n0000000000 65535 f \n` + offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
    put(`trailer\n<< /Size ${offs.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${at}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  // html：網站「列印公告」頁的原始碼；links：公告裡的連結 [{ url, label }]
  globalThis.gwNoticePdf = async (html, { title = '', links = [] } = {}) => {
    const f = await open(html);
    try {
      const d = f.contentDocument;
      const { texts, lines, urls } = read(d, links);
      if (!texts.length) throw new Error('列印公告頁沒有內容');
      const room = PH - EDGE * 2;
      const tops = breaks(texts, room);
      const canvas = d.createElement('canvas'); // 用列印頁自己的字型
      canvas.width = Math.round((W * DPI) / 72);
      canvas.height = Math.round((H * DPI) / 72);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const k = canvas.width / PW;
      const done = [];
      for (const [i, top] of tops.entries()) {
        const end = i + 1 < tops.length ? tops[i + 1] : Infinity;
        const here = (o) => o.y >= top - 0.5 && o.y < end - 0.5;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(k, 0, 0, k, EDGE * k, (EDGE - top) * k);
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.textBaseline = 'alphabetic';
        for (const t of texts.filter(here)) {
          ctx.font = t.font;
          ctx.textAlign = t.right ? 'right' : 'left';
          ctx.fillText(t.s, t.x, t.y + ctx.measureText(t.s).fontBoundingBoxAscent);
        }
        for (const l of lines) { // 跨頁的格子只畫這一頁的部分
          const y1 = Math.max(l.y1, top);
          const y2 = Math.min(l.y2, end, top + room);
          if (y2 < y1) continue;
          ctx.beginPath();
          ctx.moveTo(l.x1, y1);
          ctx.lineTo(l.x2, y2);
          ctx.stroke();
        }
        const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const gray = new Uint8Array(canvas.width * canvas.height);
        for (let a = 0, b = 0; a < gray.length; a++, b += 4) gray[a] = (px[b] * 77 + px[b + 1] * 151 + px[b + 2] * 28) >> 8;
        done.push({ w: canvas.width, h: canvas.height, data: await deflate(gray), links: urls.filter(here).map((u) => ({ url: u.url, x: (u.x + EDGE) * PT, y: (u.y - top + EDGE) * PT, w: u.w * PT, h: u.h * PT })) });
      }
      return build(title, done);
    } finally {
      f.remove();
    }
  };
})();
