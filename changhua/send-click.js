/*
 * 代按「線上簽核傳送」的「確定」：只給一鍵歸檔與自動傳送用（背景程式載入）。
 * 公文系統按「確定」後要做憑證簽章，程式的 .click() 沒有真人點擊的身分，所以用 chrome.debugger 送一次滑鼠點擊。
 * 分兩步：start 先接上（這時 Chrome 上方會多一條提示列，畫面會往下移），頁面重新量好按鈕位置後再 click，點完立刻解除。
 */
(function (root) {
  'use strict';
  const EDITOR = /^https:\/\/edms\.chcg\.gov\.tw\/DocEditorHome/i;
  const LIMIT = 8000; // 頁面沒有接著點，最多接上這麼久
  const live = new Map(); // tabId → 計時器
  async function stop(tabId) {
    if (!live.has(tabId)) return;
    clearTimeout(live.get(tabId));
    live.delete(tabId);
    try { await chrome.debugger.detach({ tabId }); } catch (e) { /* 視窗已關或已解除 */ }
  }
  root.gwTrustedClick = async (msg, sender) => {
    const tabId = sender && sender.tab && sender.tab.id;
    if (!tabId || !EDITOR.test(sender.url || '')) return { ok: false, error: '只能在公文製作視窗使用' };
    if (msg.step === 'cancel') { await stop(tabId); return { ok: true }; }
    if (msg.step === 'start') {
      await stop(tabId);
      try { await chrome.debugger.attach({ tabId }, '1.3'); } catch (e) { return { ok: false, error: '瀏覽器不讓外掛代按' }; }
      live.set(tabId, setTimeout(() => stop(tabId), LIMIT));
      return { ok: true };
    }
    if (msg.step !== 'click' || !live.has(tabId)) return { ok: false, error: '已經解除，沒有點擊' };
    const x = Number(msg.x);
    const y = Number(msg.y);
    try {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: '按鈕位置不明' };
      const send = (type, extra) => chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
      await send('mouseMoved', { button: 'none', clickCount: 0 });
      await send('mousePressed');
      await new Promise((r) => setTimeout(r, 60));
      await send('mouseReleased');
      await new Promise((r) => setTimeout(r, 400));
      return { ok: true };
    } finally { await stop(tabId); }
  };
})(globalThis);
