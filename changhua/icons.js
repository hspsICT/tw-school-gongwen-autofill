/*
 * 介面圖示：把外掛自己畫面上的 emoji 換成 Tabler Icons（https://tabler.io/icons，v3.62.0，outline）。
 * 程式裡的文字照舊寫「📤 送校網」，畫到畫面上時才換成 SVG：顏色跟著文字，大小跟著字級。
 * 只處理外掛自己的元素（class 或 id 有 gw-，或外掛自己的 shadow root）；公文系統的畫面、信件預覽、輸入框都不碰。
 *
 * MIT License
 *
 * Copyright (c) 2020-2026 Paweł Kuna
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
(function () {
  'use strict';
  if (globalThis.GW_ICONS) return;
  const ICONS = {
    '📤': ['world-upload', 'M21 12a9 9 0 1 0 -9 9 M3.6 9h16.8 M3.6 15h8.4 M11.578 3a17 17 0 0 0 0 18 M12.5 3c1.719 2.755 2.5 5.876 2.5 9 M18 21v-7m3 3l-3 -3l-3 3'], // 送校網
    '📥': ['download', 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2 M7 11l5 5l5 -5 M12 4l0 12'], // 存檔
    '⬇': ['download', 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2 M7 11l5 5l5 -5 M12 4l0 12'],
    '✍': ['pencil', 'M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4 M13.5 6.5l4 4'], // 簽辦、會辦
    '✏': ['pencil', 'M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4 M13.5 6.5l4 4'],
    '✉': ['mail', 'M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10 M3 7l9 6l9 -6'], // 轉寄
    '🗄': ['archive', 'M3 6a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2 M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-10 M10 12l4 0'], // 歸檔
    '📋': ['copy', 'M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667l0 -8.666 M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1'], // 複製
    '📅': ['calendar-plus', 'M12.5 21h-6.5a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v5 M16 3v4 M8 3v4 M4 11h16 M16 19h6 M19 16v6'], // 日曆
    '⏰': ['alarm', 'M5 13a7 7 0 1 0 14 0a7 7 0 1 0 -14 0 M12 10l0 3l2 0 M7 4l-2.75 2 M17 4l2.75 2'], // 截止
    '📍': ['map-pin', 'M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0 M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0'], // 地點
    '📎': ['paperclip', 'M15 7l-6.5 6.5a1.5 1.5 0 0 0 3 3l6.5 -6.5a3 3 0 0 0 -6 -6l-6.5 6.5a4.5 4.5 0 0 0 9 9l6.5 -6.5'], // 附件
    '📄': ['file-text', 'M14 3v4a1 1 0 0 0 1 1h4 M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2 M9 9l1 0 M9 13l6 0 M9 17l6 0'],
    '🔍': ['search', 'M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0 M21 21l-6 -6'],
    '📁': ['folder', 'M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2'], // 資料夾
    '🗑': ['trash', 'M4 7l16 0 M10 11l0 6 M14 11l0 6 M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12 M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3'], // 刪除
    '🌐': ['external-link', 'M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6 M11 13l9 -9 M15 4h5v5'], // 開新分頁
    '👥': ['users', 'M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0 M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2 M16 3.13a4 4 0 0 1 0 7.75 M21 21v-2a4 4 0 0 0 -3 -3.85'], // 轉寄群組
    '💾': ['device-floppy', 'M6 4h10l4 4v10a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2 M10 14a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M14 4l0 4l-6 0l0 -4'], // 儲存
    '⚙': ['settings', 'M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065 M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0'], // 設定
    '🙈': ['eye-off', 'M10.585 10.587a2 2 0 0 0 2.829 2.828 M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87 M3 3l18 18'], // 隱藏按鈕
    '👁': ['eye', 'M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0 M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6'], // 顯示按鈕
    '▤': ['layout-list', 'M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -2 M4 16a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -2'], // 精簡
    '▦': ['layout-grid', 'M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4 M14 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4 M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4 M14 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4'], // 展開
    '🔄': ['refresh', 'M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4 M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4'], // 重新整理
    '🔁': ['repeat', 'M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3 M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3'], // 重試
    '▶': ['player-play', 'M7 4v16l13 -8l-13 -8'],
    '⏸': ['player-pause', 'M6 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -12 M14 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -12'],
    '⏳': ['hourglass', 'M6.5 7h11 M6.5 17h11 M6 20v-2a6 6 0 1 1 12 0v2a1 1 0 0 1 -1 1h-10a1 1 0 0 1 -1 -1 M6 4v2a6 6 0 1 0 12 0v-2a1 1 0 0 0 -1 -1h-10a1 1 0 0 0 -1 1'], // 處理中
    '⚡': ['bolt', 'M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11'],
    '▲': ['chevron-up', 'M6 15l6 -6l6 6'],
    '✨': ['sparkles', 'M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6'], // 推薦
    '🎉': ['confetti', 'M4 5h2 M5 4v2 M11.5 4l-.5 2 M18 5h2 M19 4v2 M15 9l-1 1 M18 13l2 -.5 M18 19h2 M19 18v2 M14 16.518l-6.518 -6.518l-4.39 9.58a1 1 0 0 0 1.329 1.329l9.579 -4.39'],
    '👋': ['info-circle', 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0 M12 9h.01 M11 12h1v4h1'], // 使用提示
    '🟣': ['messages', 'M21 14l-3 -3h-7a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1h9a1 1 0 0 1 1 1v10 M14 15v2a1 1 0 0 1 -1 1h-7l-3 3v-10a1 1 0 0 1 1 -1h2'], // 會辦意見
    '👉': ['bulb', 'M3 12h1m8 -9v1m8 8h1m-15.4 -6.4l.7 .7m12.1 -.7l-.7 .7 M9 16a5 5 0 1 1 6 0a3.5 3.5 0 0 0 -1 3a2 2 0 0 1 -4 0a3.5 3.5 0 0 0 -1 -3 M9.7 17l4.6 0'], // 怎麼解決
    '↩': ['arrow-back-up', 'M9 14l-4 -4l4 -4 M5 10h11a4 4 0 1 1 0 8h-1'],
    '✓': ['check', 'M5 12l5 5l10 -10'], // 完成
    '✕': ['x', 'M18 6l-12 12 M6 6l12 12'], // 關閉
    '✗': ['circle-x', 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M10 10l4 4m0 -4l-4 4'], // 失敗
    '⚠': ['alert-triangle', 'M12 9v4 M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0 M12 16h.01'], // 注意
  };
  const RE = new RegExp(`(${Object.keys(ICONS).join('|')})\\uFE0F?( ?)`, 'u');
  const SVG = 'http://www.w3.org/2000/svg';
  const OWN = '[class*="gw-"], [id^="gw-"]';
  const SKIP = 'style, script, textarea, select, svg, .gw-email-preview, .email-prev'; // 信件預覽是公文內容，保留原字

  function draw(doc, key, gap) {
    const [name, d] = ICONS[key];
    const svg = doc.createElementNS(SVG, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '1.15em', height: '1.15em', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', 'data-icon': name })) svg.setAttribute(k, v);
    svg.style.cssText = `display:inline-block;width:1.15em;height:1.15em;vertical-align:-.2em;flex:none;pointer-events:none;margin:0${gap ? ' .3em 0 0' : ''}`;
    const path = doc.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }

  function swap(text) {
    const parts = text.data.split(RE); // [文字, emoji, 空白, 文字, …]
    if (parts.length < 4) return;
    const doc = text.ownerDocument;
    const out = [];
    for (let i = 0; i < parts.length; i += 3) {
      if (parts[i]) out.push(doc.createTextNode(parts[i]));
      if (parts[i + 1]) out.push(draw(doc, parts[i + 1], !!parts[i + 2]));
    }
    text.replaceWith(...out);
  }

  function scan(node, all) {
    if (node.nodeType === 3) {
      const p = node.parentElement;
      if (RE.test(node.data) && !(p && p.closest(SKIP)) && (all || (p && p.closest(OWN)))) swap(node);
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (!all && !(node.closest && node.closest(OWN))) { for (const e of node.querySelectorAll(OWN)) scan(e, false); return; }
    if (!RE.test(node.textContent)) return;
    const w = node.ownerDocument.createTreeWalker(node, 4);
    const list = [];
    while (w.nextNode()) list.push(w.currentNode);
    for (const t of list) scan(t, all);
  }

  // all：root 裡面全部都是外掛的畫面（shadow root、設定頁）
  function watch(root, all) {
    scan(root, all);
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === 'characterData') { if (m.target.isConnected) scan(m.target, all); } else for (const n of m.addedNodes) if (n.isConnected) scan(n, all);
      }
    }).observe(root, { childList: true, characterData: true, subtree: true });
  }

  globalThis.GW_ICONS = { watch, names: Object.fromEntries(Object.entries(ICONS).map(([k, v]) => [k, v[0]])) };
  if (typeof document !== 'undefined' && document.documentElement) watch(document.documentElement, location.protocol === 'chrome-extension:');
})();
