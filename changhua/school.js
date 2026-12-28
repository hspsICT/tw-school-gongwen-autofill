/*
 * 校網自帶的公告（例如 https://學校代碼.chc.edu.tw/posts）「新增公告」：接手公文清單「📤 送校網」的公文，
 * 填好標題、內文，並把附件放進「附件」欄。附件要等承辦人按「儲存設定」才會一起上傳，公告頁會自動列出下載連結。
 * 公告類別只照設定頁的預設值選，沒設就由承辦人選；「儲存設定」一律由承辦人按，這支程式不會按。
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  const { waitFor, show, fire, setContent, countPost, take, sortFiles, rememberKinds, askedForKinds, giveKinds, fail } = globalThis.GwPost;
  const getForm = () => { const t = document.querySelector('form input[name="title"]'); return t && t.form.querySelector('[name="content"]') ? t.form : null; };

  // 允許的格式與大小以頁面上寫的為準
  function limit(form) {
    const m = (form.textContent || '').match(/附件\(\s*不大於\s*(\d+)\s*MB[^)]*\)\s*([a-z0-9]+(?:\s*,\s*[a-z0-9]+)*)\s*檔/i);
    const exts = m ? m[2].toLowerCase().split(/\s*,\s*/) : ['csv', 'txt', 'zip', 'jpeg', 'png', 'pdf', 'odt', 'ods', 'mp3'];
    return { mb: m ? Number(m[1]) : 10, exts: exts.includes('jpeg') ? [...exts, 'jpg'] : exts };
  }
  // 下載連結直接用檔名當網址，# 和 % 會讓連結失效，換成全形
  const safeName = (f) => (/[#%]/.test(f.name) ? new File([f], f.name.replace(/#/g, '＃').replace(/%/g, '％'), { type: f.type }) : f);
  function addFiles(form, files, replace) {
    const { good, bad } = sortFiles(files.map(safeName), limit(form));
    const input = form.querySelector('input[type=file][name="files[]"]');
    if (!input) return { good: [], bad: [...bad, ...good.map((f) => `${f.name}（找不到「附件」欄）`)] };
    const dt = new DataTransfer();
    const names = new Set(good.map((f) => f.name));
    for (const f of replace ? [] : input.files) if (!names.has(f.name)) dt.items.add(f); // 保留承辦人自己選的
    for (const f of good) dt.items.add(f);
    input.files = dt.files;
    fire(input, 'change');
    return { good, bad };
  }
  function setDieDate(form, day) {
    const el = form.querySelector('[name="die_date"]');
    if (!el) return false;
    el.value = day;
    fire(el, 'input', 'change');
    const fold = el.closest('.collapse');
    if (fold) fold.classList.add('show'); // 這一欄平常收起來，打開讓承辦人看得到
    return el.value === day;
  }

  const kindNames = (form) => [...(form.querySelector('select[name="insite"]') || { options: [] }).options].map((o) => o.text.trim());
  // 公告類別：照名稱選。承辦人已經改過就不動；回傳 true 表示已選好
  function chooseKind(form, want, force) {
    const el = form.querySelector('select[name="insite"]');
    if (!el) return false;
    rememberKinds(kindNames(form)).catch(() => {});
    const hit = want && [...el.options].find((o) => o.text.trim() === want);
    if (!hit || (el.selectedIndex > 0 && !force)) return false;
    el.value = hit.value;
    fire(el, 'input', 'change');
    return true;
  }

  async function fill(doc, cfg, force = false) {
    const form = getForm();
    if (!form) throw new Error('「新增公告」表單沒有開出來');
    const title = form.querySelector('[name="title"]');
    const askFirst = () => show(['表單裡已經有內容，還沒有改動。要換成這份公文嗎？'], { actions: [{ label: '換成這份公文', onClick: () => fill(doc, cfg, true).catch(fail) }] });
    if (!force && title.value.trim()) return askFirst();
    const r = await setContent(doc.html, force);
    if (r.notEmpty) return askFirst();
    if (!r.ok) throw new Error(r.error);
    title.value = doc.title;
    fire(title, 'input', 'change');
    const kindOk = chooseKind(form, cfg.schoolKind, force);
    const { good, bad } = addFiles(form, doc.attachments, force);
    countPost();

    const lines = ['已填好標題和內文，還沒有儲存。'];
    if (doc.scanned) lines.push('這份公文是掃描檔，讀不到內文，只帶入主旨，請自己補上說明。');
    if (doc.end.warning) lines.push(doc.end.warning);
    if (good.length) lines.push(`附件已放好 ${good.length} 個：${good.map((f) => f.name).join('、')}。按「儲存設定」時會一起上傳，公告頁會自動列出。`);
    if (bad.length) lines.push('沒有帶入：' + bad.join('、'));
    const el = form.querySelector('select[name="insite"]');
    const now = el && el.selectedOptions[0] ? el.selectedOptions[0].text.trim() : '';
    if (cfg.schoolKind && !kindOk && now !== cfg.schoolKind && ![...(el ? el.options : [])].some((o) => o.text.trim() === cfg.schoolKind)) lines.push(`這裡找不到預設的類別「${cfg.schoolKind}」。`);
    lines.push(`公告類別現在是「${now}」，${kindOk ? '請' : '請確認要不要改，'}檢查後自己按「儲存設定」。`);
    const actions = [];
    const step = (label, run) => {
      const a = { label, onClick: () => { lines.push(run()); actions.splice(actions.indexOf(a), 1); show(lines, { actions }); } };
      actions.push(a);
    };
    const day = doc.end.value.slice(0, 10);
    // 公文裡有日期才建議下架日；這套系統不填就是不下架
    if (/^公文中/.test(doc.end.reason || '')) step(`設定下架日 ${day}`, () => (setDieDate(form, day) ? `已設定 ${day} 下架。` : '下架日沒有設定成功，請自己填「上架起迄日期」。'));
    if (doc.main) step('附件也加上公文本文', () => {
      const m = addFiles(form, [doc.main], false);
      return m.good.length ? '已加入公文本文。本文有承辦人姓名和電話，公開前請確認。' : '沒有帶入：' + m.bad.join('、');
    });
    show(lines, { actions });
  }

  const login = { label: '前往登入', onClick: () => { location.href = location.origin + '/logins'; } };
  async function start() {
    if (await askedForKinds()) {
      if (!(await waitFor(getForm, 6000))) {
        return show(['要抓公告類別，但這一頁沒有「新增公告」表單，通常是還沒有登入校網。', '請先登入，再到公告系統按「新增公告」，就會自動抓好（10 分鐘內有效）。'], { error: true, actions: [login] });
      }
      return giveKinds(kindNames(getForm()));
    }
    const { pendingHandoff, gwConfig } = await chrome.storage.local.get(['pendingHandoff', 'gwConfig']);
    // 平常新增公告時完全不介入；也只在設定的那一所學校填表
    if (!pendingHandoff || !gwConfig || gwConfig.postSite !== 'school' || globalThis.gwSchoolOrigin(gwConfig.schoolUrl) !== location.origin) return;
    if (!(await waitFor(getForm, 6000))) {
      return show(['有一份公文等著送校網，但這一頁沒有「新增公告」表單，通常是還沒有登入校網。', '請先登入，再到公告系統按「新增公告」，就會自動填好（30 分鐘內有效）。'],
        { error: true, actions: [login] });
    }
    const doc = await take(gwConfig);
    if (doc) await fill(doc, gwConfig);
  }
  start().catch(fail);
})();
