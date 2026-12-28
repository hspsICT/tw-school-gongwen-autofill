/*
 * 轉寄：把勾選的附件放進「外掛剛打開的那一封」Gmail 草稿。
 * 只對自己開的分頁執行一次程式，其他 Gmail 分頁完全不碰；不讀信件，也不按「傳送」。
 */
'use strict';

const GW_GMAIL_COMPOSE = 'https://mail.google.com/mail/?view=cm&fs=1&';
const GW_GMAIL_MAX = 24 * 1024 * 1024; // Gmail 附件上限 25 MB，超過會改傳雲端硬碟，所以不放

// 在草稿頁裡執行（會整段送進頁面，不能用外面的變數）
async function gwPutFilesInDraft(subject, files) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const q = new URL(location.href).searchParams;
  // 必須是帶著這封主旨打開的寫信頁
  if (location.hostname !== 'mail.google.com' || q.get('fs') !== '1' || norm(q.get('su')) !== norm(subject)) return { ok: false, error: '不是外掛開的草稿' };
  let input = null;
  for (let i = 0; i < 40 && !input; i++) {
    const boxes = document.querySelectorAll('input[name="subjectbox"]');
    const inputs = document.querySelectorAll('input[type="file"][name="Filedata"]');
    if (boxes.length === 1 && inputs.length === 1 && norm(boxes[0].value) === norm(subject)) input = inputs[0];
    else await wait(500);
  }
  if (!input) return { ok: false, error: '找不到 Gmail 的附件欄' };
  await wait(1000); // 等 Gmail 把附件欄準備好
  if (!input.isConnected) input = document.querySelector('input[type="file"][name="Filedata"]');
  if (!input) return { ok: false, error: '找不到 Gmail 的附件欄' };
  const dt = new DataTransfer();
  for (const f of files) {
    const bin = atob(f.b64);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    dt.items.add(new File([buf], f.name, { type: f.type || 'application/octet-stream' }));
  }
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  // Gmail 收下後會換掉附件欄，並列出檔名
  const listed = () => {
    const texts = new Set([...document.querySelectorAll('a div, a span')].map((e) => norm(e.textContent)));
    return files.filter((f) => texts.has(norm(f.name))).length;
  };
  for (let i = 0; i < 20 && listed() < files.length; i++) await wait(500);
  const n = listed();
  if (!n && input.isConnected && input.files.length) {
    input.value = '';
    return { ok: false, error: 'Gmail 沒有收下附件' };
  }
  return { ok: true, listed: n };
}

async function gwGmailAttach(msg, sender) {
  const { url = '', subject = '', files = [] } = msg || {};
  if (!/^https:\/\/(?:gdms\.chcg\.gov|newboe\.chc\.edu)\.tw\//.test((sender && sender.url) || '')) return { ok: false, error: '來源不是公文系統' };
  if (!url.startsWith(GW_GMAIL_COMPOSE)) return { ok: false, error: '不是 Gmail 寫信網址' };
  const tab = await chrome.tabs.create({ url });
  if (!files.length) return { ok: true, opened: true, listed: 0 };
  if (files.reduce((n, f) => n + f.b64.length * 0.75, 0) > GW_GMAIL_MAX) return { ok: false, opened: true, error: '附件超過 Gmail 的 25 MB 上限' };
  const alive = setInterval(() => { chrome.tabs.get(tab.id).catch(() => {}); }, 10000); // 等待時不讓背景程式休眠
  try {
    for (let i = 0; i < 60; i++) {
      const t = await chrome.tabs.get(tab.id); // 分頁被關掉會丟錯，走下面的 catch
      if (t.status === 'complete' && /^https:\/\/mail\.google\.com\/mail\//.test(t.url || '')) {
        const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: gwPutFilesInDraft, args: [subject, files.map(({ name, type, b64 }) => ({ name, type: type || '', b64 }))] });
        return { ...((r && r.result) || { ok: false, error: 'Gmail 沒有回應' }), opened: true };
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return { ok: false, opened: true, error: 'Gmail 沒有打開（可能還沒登入）' };
  } catch (e) {
    return { ok: false, opened: true, error: String((e && e.message) || e) };
  } finally {
    clearInterval(alive);
  }
}
