// 雲端學務系統「新增訊息」（頁面世界）：TinyMCE 編輯器只能在這裡操作。只寫入內容、附件連結與預設的分類，不按任何按鈕。改作自 jung915st 臺中版。
(function () {
  'use strict';
  const reply = (data) => window.postMessage({ type: 'GW_NEWS_CONTENT_DONE', ...data }, location.origin);
  async function readyEditor() {
    for (let i = 0; i < 75; i++) {
      const e = window.tinymce && window.tinymce.get('contentData');
      if (e && e.initialized) return e;
      await new Promise((r) => setTimeout(r, 200));
    }
    return null;
  }
  // 附件連結：網址與格式同編輯器內建的「插入檔案列表」，公開頁會由系統換成免登入的網址
  function link(e, id, name) {
    const body = e.getBody();
    const d = body.ownerDocument;
    const href = '/application/news-home/show-file/' + id;
    if (body.querySelector(`a[href$="${id}"]`)) return;
    const last = [...body.querySelectorAll('ul.list-group')].filter((u) => u.querySelector('a[href*="/show-file/"]')).pop();
    const ul = last || d.createElement('ul');
    if (!last) {
      ul.className = 'list-group';
      const div = d.createElement('div');
      div.append(ul);
      body.append(div);
    }
    const li = d.createElement('li');
    li.className = 'list-group-item';
    li.setAttribute('style', 'padding: 5px 8px;');
    const a = d.createElement('a');
    a.setAttribute('href', href);
    a.setAttribute('data-mce-href', href); // 編輯器存檔時認這個屬性
    a.target = '_blank';
    a.textContent = name;
    li.append(a);
    ul.append(li);
  }
  function unlink(e, id) {
    for (const a of e.getBody().querySelectorAll(`a[href$="/show-file/${id}"]`)) {
      const ul = a.closest('ul.list-group');
      (a.closest('li') || a).remove();
      if (ul && !ul.children.length) ul.remove();
    }
  }
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data) return;
    if (ev.data.type === 'GW_NEWS_LINK' || ev.data.type === 'GW_NEWS_UNLINK') {
      const id = String(ev.data.id);
      const ed = await readyEditor();
      if (!ed || !/^[0-9a-f]{24}$/.test(id)) return;
      if (ev.data.type === 'GW_NEWS_LINK') link(ed, id, String(ev.data.name)); else unlink(ed, id);
      ed.save();
      return;
    }
    if (ev.data.type === 'GW_NEWS_CHECK' && ['open_new_kind_id', 'is_inside'].includes(ev.data.name)) {
      const i = [...document.querySelectorAll(`#newsForm input[type=radio][name="${ev.data.name}"]`)].find((r) => r.value === ev.data.value);
      if (!i) return;
      const $ = window.jQuery;
      if ($ && $.fn && $.fn.iCheck) $(i).iCheck('check');
      else { i.checked = true; i.dispatchEvent(new Event('change', { bubbles: true })); }
      return;
    }
    if (ev.data.type !== 'GW_NEWS_CONTENT') return;
    const e = await readyEditor();
    if (!e) return reply({ ok: false, error: '內容編輯器沒有開出來' });
    if (!ev.data.force && e.getContent({ format: 'text' }).trim()) return reply({ ok: false, notEmpty: true });
    e.setContent(String(ev.data.html || ''));
    e.save(); // 同步回表單欄位，不會送出
    reply({ ok: true });
  });
})();
