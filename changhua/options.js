// 彰化版設定頁：只放這一版用得到的設定，存進原版共用的 gwConfig
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const MAX_GROUPS = 10;
  const FORMATS = ['docno_title', 'date_title', 'date_subject', 'date_docno_title'];
  const LEVELS = ['第一層決行', '第二層決行', '第三層決行'];
  let cfg = {};
  let dirty = false;

  function say(text, kind = '') { $('msg').textContent = text; $('msg').className = kind; }
  // 存不了時把原因標紅，並直接跳到要改的那一格
  function fail(text, el) {
    say('還沒有儲存：' + text, 'err');
    if (el) { el.classList.add('bad'); el.focus(); }
  }
  function touch() { dirty = true; say('有修改，還沒有儲存', 'warn'); }

  function input(value, label, placeholder = label) {
    const i = document.createElement('input');
    i.type = 'text'; i.value = value || ''; i.placeholder = placeholder; i.setAttribute('aria-label', label);
    return i;
  }
  function delButton(row, label) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'del'; b.textContent = '🗑'; b.title = label; b.setAttribute('aria-label', label);
    b.addEventListener('click', () => { row.remove(); touch(); });
    return b;
  }
  function addClass(c = {}) {
    const row = document.createElement('div');
    row.className = 'cls-row';
    row.append(input(c.cls, '分類號'), input(c.name, '名稱', '名稱，例如 綜合業務'), input(c.caseNo || '01', '案次號'), delButton(row, '刪除這個檔號'));
    $('classes').append(row);
  }
  function addTemplate(t = {}) {
    const row = document.createElement('div');
    row.className = 'tpl-row';
    row.original = t; // 這一頁沒顯示的欄位（例如匯入的會辦單位）原樣留著
    const level = document.createElement('select');
    level.setAttribute('aria-label', '決行層級');
    for (const v of LEVELS) level.add(new Option(v, v));
    level.value = LEVELS.includes(t.level) ? t.level : LEVELS[1];
    const text = document.createElement('textarea');
    text.rows = 2; text.value = t.text || ''; text.placeholder = '擬辦內容'; text.setAttribute('aria-label', '擬辦內容');
    row.append(input(t.label, '按鈕名稱'), level, delButton(row, '刪除這個範本'), text);
    $('templates').append(row);
  }
  function addReview(t = {}) {
    const row = document.createElement('div');
    row.className = 'rv-row';
    row.original = t;
    row.append(input(t.label, '按鈕名稱'), input(t.text, '會辦意見'), delButton(row, '刪除這個意見'));
    $('reviews').append(row);
  }
  // 從公文製作視窗帶過來的「要改哪一格」
  function showFix(fix) {
    if (!fix || Date.now() - fix.ts > 60000) return;
    chrome.storage.local.remove('gwFix');
    say(fix.msg || '', 'warn');
    if (fix.field === 'groups') {
      if (!$('groups').children.length) addGroup();
      $('groups').querySelector('input').focus();
      return;
    }
    if (fix.field !== 'cls') return;
    if (!$('classes').children.length) addClass();
    const i = $('classes').querySelector('input');
    i.classList.add('bad'); i.focus();
  }

  function addGroup(g = { name: '', to: '' }) {
    if ($('groups').children.length >= MAX_GROUPS) { say(`最多 ${MAX_GROUPS} 組`, 'err'); return; }
    const row = document.createElement('div');
    row.className = 'grp';
    const name = document.createElement('input');
    name.type = 'text'; name.value = g.name; name.placeholder = '群組名稱'; name.setAttribute('aria-label', '群組名稱');
    const to = document.createElement('input');
    to.type = 'text'; to.value = g.to; to.placeholder = 'a@chc.edu.tw, b@chc.edu.tw'; to.setAttribute('aria-label', '信箱');
    row.append(name, to, delButton(row, '刪除這個群組'));
    $('groups').append(row);
  }

  // 類別選單：每個人能用的類別不同，由「抓我的類別」或送校網時從新增公告的頁面讀回來
  const CLOUD = new URL(globalThis.GW_EDITION.newsUrl).origin;
  const schoolOrigin = () => globalThis.gwSchoolOrigin($('school-url').value);
  let kinds = {};
  // 上次讀類別或送校網時，頁面上寫的學校
  const showCloudSchool = (all) => { $('cloud-school').textContent = (all && all[CLOUD]) || '您登入的學校'; };
  function putKinds(id, names = [], value = $(id).value) {
    const gone = value && !names.includes(value); // 已經存的先留著，讓人看得到
    $(id).replaceChildren(new Option('不預設，每次自己選', ''), ...names.map((n) => new Option(n, n)),
      ...(gone ? [new Option(names.length ? `${value}（校網上沒有）` : value, value)] : []));
    $(id).value = value;
  }
  function listKinds(cloud, school) {
    putKinds('post-kind', kinds[CLOUD], cloud);
    putKinds('school-kind', kinds[schoolOrigin()], school);
  }
  let grabTab = null; // 只關自己打開的分頁
  async function grab(url, origin) {
    await chrome.storage.local.set({ gwPostGrab: { origin, ts: Date.now() } });
    say('正在抓類別，讀完會自動回來。如果停在選學校或登入頁，請先選好並登入，再回來按一次', 'warn');
    grabTab = { origin, id: (await chrome.tabs.create({ url }) || {}).id };
  }
  function grabbed(g) {
    if (!grabTab || !g || !g.done || g.origin !== grabTab.origin) return;
    const { id } = grabTab;
    grabTab = null;
    const box = $(g.origin === CLOUD ? 'post-kind' : 'school-kind');
    say(`✓ 抓到 ${(kinds[g.origin] || []).length} 個類別，請挑預設的，再按「儲存」`, 'warn');
    box.focus();
    chrome.tabs.getCurrent().then((me) => me && chrome.tabs.update(me.id, { active: true })).then(() => chrome.tabs.remove(id)).catch(() => {});
  }
  function showSchool() {
    const school = $('post-site').value === 'school';
    $('school-row').hidden = !school;
    $('cloud-row').hidden = school;
  }

  // 存檔位置：選好先記著，按「儲存」才生效
  const F = globalThis.GW_FOLDER;
  let dir = null;
  let dirChanged = false;
  // 存檔名稱範例：用真正存檔的命名程式算，選項一改就跟著變
  function sample() {
    const P = globalThis.GongwenParser;
    const file = '1150000457_ATTACH1.pdf';
    const g = { docNo: '1150000457', date: '115/12/15', docType: '函', subject: '檢送「虛構閱讀推廣研習」實施計畫一份，請查照。', attachmentMap: [{ file, name: '虛構閱讀推廣研習實施計畫' }] };
    const opts = { saveFolderFormat: $('save-folder-format').value, includeDocNoInMain: $('include-docno-main').checked, appendFileType: $('append-file-type').checked };
    const [, ...rest] = P.buildSaveFolder(g, g, opts).path.split('/');
    $('folder-sample').textContent = [$('folder-name').textContent, ...rest].join('／');
    $('main-sample').textContent = P.mainDocFileName(g, opts);
    $('att-sample').textContent = P.renameAttachment(file, g, { total: 1, order: 1, appendFileType: opts.appendFileType });
  }
  async function showFolder() {
    const now = dir;
    const ok = !now || await F.granted(now).catch(() => false);
    if (now !== dir) return;
    $('folder-name').textContent = now ? now.name : '下載／公文';
    sample();
    $('folder-reset').hidden = !now;
    $('folder-allow').hidden = ok;
    $('folder-note').className = ok ? 'note' : 'note warn';
    $('folder-note').textContent = !now ? '想存到別的地方，例如 D 槽或桌面上的資料夾，按「選擇資料夾」。'
      : ok ? '之後 Chrome 會再問一次能不能寫入，請選「每次造訪時允許」，就不會一直問。'
        : 'Chrome 還沒有允許寫入這個資料夾。按「允許寫入」，選「每次造訪時允許」。';
  }
  async function pickFolder() {
    if (!window.showDirectoryPicker) return say('這個瀏覽器不能自選資料夾，請改用新版的 Chrome 或 Edge', 'err');
    try {
      dir = await window.showDirectoryPicker({ id: 'gongwen', mode: 'readwrite' });
    } catch (e) {
      if (e.name !== 'AbortError') say('沒有選到資料夾：' + e.message, 'err'); // AbortError 是使用者自己取消
      return;
    }
    dirChanged = true; touch(); await showFolder();
  }
  async function allowFolder() {
    const r = await dir.requestPermission({ mode: 'readwrite' }).catch((e) => e.message);
    await showFolder();
    if (r === 'granted') say('✓ 可以寫入這個資料夾了', dirty ? 'warn' : '');
    else say('Chrome 沒有允許寫入，可以再按一次，或重新選資料夾', 'err');
  }

  function render() {
    const ui = globalThis.GW_UI_BUTTONS || {};
    $('save-folder-format').value = FORMATS.includes(cfg.saveFolderFormat) ? cfg.saveFolderFormat : FORMATS[0];
    $('include-docno-main').checked = !!cfg.includeDocNoInMain;
    $('append-file-type').checked = !!cfg.appendFileType;
    $('post-site').value = cfg.postSite === 'school' ? 'school' : 'cloudschool';
    $('school-url').value = cfg.schoolUrl || '';
    $('post-inside').value = ['公開', '內部'].includes(cfg.postInside) ? cfg.postInside : '';
    listKinds(cfg.postKind || '', cfg.schoolKind || '');
    showSchool();
    $('post-prefix').value = typeof cfg.postPrefix === 'string' ? cfg.postPrefix : globalThis.GW_EDITION.defaults.postPrefix;
    $('save-on-post').checked = cfg.saveOnPost !== false;
    $('auto-send').checked = cfg.autoSend !== false;
    $('one-click-archive').checked = cfg.oneClickArchive !== false;
    for (const k of ['post', 'save', 'sign', 'archive', 'email']) {
      const v = cfg.uiButtons && cfg.uiButtons[k];
      $('btn-show-' + k).checked = typeof v === 'boolean' ? v : ui[k] !== false;
    }
    sample();
    $('groups').replaceChildren();
    for (const g of cfg.emailGroups || []) addGroup(g);
    $('classes').replaceChildren();
    for (const c of cfg.classes || []) addClass(c);
    $('templates').replaceChildren();
    for (const t of (cfg.templates || globalThis.GW_SUGGESTED_TEMPLATES)) addTemplate(t);
    const rv = cfg.reviewTemplates;
    $('reviews').replaceChildren();
    for (const t of (rv && rv.on && rv.co && rv.co.length ? rv.co : globalThis.GW_DEFAULT_REVIEW_TEMPLATES)) addReview(t);
  }

  // 只填了一半的那一列裡，空白的那一格
  function blank(box) {
    for (const r of $(box).children) {
      const cells = [...r.querySelectorAll('input, textarea')];
      if (cells.some((c) => c.value.trim()) && cells.some((c) => !c.value.trim())) return cells.find((c) => !c.value.trim());
    }
    return null;
  }

  async function save() {
    document.querySelectorAll('.bad').forEach((e) => e.classList.remove('bad'));
    const rows = [...$('groups').children].map((r) => {
      const [name, to] = r.querySelectorAll('input');
      return { name: name.value.trim(), to: to.value.trim() };
    });
    const cell = (box, i, sel) => $(box).children[i].querySelectorAll(sel);
    const half = rows.findIndex((g) => !g.name !== !g.to);
    if (half >= 0) return fail('群組名稱和信箱都要填', cell('groups', half, 'input')[rows[half].name ? 1 : 0]);
    const noAt = rows.findIndex((g) => globalThis.GW_NORM_EMAIL_LIST(g.to).split(', ').some((m) => m && !/^\S+@\S+\.\S+$/.test(m)));
    if (noAt >= 0) return fail(`「${rows[noAt].name}」的信箱格式不對，多個信箱要用逗號分開`, cell('groups', noAt, 'input')[1]);
    const tooLong = rows.findIndex((g) => globalThis.GW_NORM_EMAIL_LIST(g.to).length > 500 || g.name.length > 30);
    if (tooLong >= 0) return fail(`「${rows[tooLong].name.slice(0, 30)}」太長（名稱 30 字、信箱合計 500 字以內），請分成兩組`, cell('groups', tooLong, 'input')[1]);
    const classes = [...$('classes').children].map((r) => {
      const [cls, name, caseNo] = [...r.querySelectorAll('input')].map((i) => i.value.trim());
      return { cls, name, caseNo: caseNo || '01' };
    }).filter((c) => c.cls || c.name);
    if (classes.some((c) => !/^\d{1,6}$/.test(c.cls))) return fail('常用檔號的分類號要填 1 到 6 位數字', [...$('classes').querySelectorAll('.cls-row')].filter((r) => [...r.querySelectorAll('input')].slice(0, 2).some((i) => i.value.trim())).map((r) => r.querySelector('input')).find((i) => !/^\d{1,6}$/.test(i.value.trim())));
    const templates = [...$('templates').children].map((r) => ({
      ...r.original,
      label: r.querySelector('input').value.trim(),
      text: r.querySelector('textarea').value.trimEnd(),
      level: r.querySelector('select').value,
    })).filter((t) => t.label || t.text);
    if (templates.some((t) => !t.label || !t.text)) return fail('擬辦範本的按鈕名稱和內容都要填', blank('templates'));
    const reviews = [...$('reviews').children].map((r) => {
      const [label, text] = [...r.querySelectorAll('input')].map((i) => i.value.trim());
      return { level: LEVELS[1], ...r.original, label, text };
    }).filter((t) => t.label || t.text);
    if (reviews.some((t) => !t.label || !t.text)) return fail('會辦意見的按鈕名稱和內容都要填', blank('reviews'));
    const school = globalThis.gwSchoolOrigin($('school-url').value);
    if ($('post-site').value === 'school' && !school) return fail('校網網址要像 https://學校代碼.chc.edu.tw', $('school-url'));
    cfg = {
      ...cfg,
      postSite: $('post-site').value,
      schoolUrl: school,
      postKind: $('post-kind').value,
      postInside: $('post-inside').value,
      schoolKind: $('school-kind').value,
      saveFolderFormat: $('save-folder-format').value,
      includeDocNoInMain: $('include-docno-main').checked,
      appendFileType: $('append-file-type').checked,
      postPrefix: $('post-prefix').value.trim(),
      saveOnPost: $('save-on-post').checked,
      autoSend: $('auto-send').checked,
      oneClickArchive: $('one-click-archive').checked,
      uiButtons: { ...cfg.uiButtons, post: $('btn-show-post').checked, save: $('btn-show-save').checked, sign: $('btn-show-sign').checked, archive: $('btn-show-archive').checked, email: $('btn-show-email').checked },
      emailGroups: globalThis.GW_NORM_EMAIL_GROUPS(rows),
      classes,
      templates,
      reviewTemplates: { check: [], ...cfg.reviewTemplates, on: reviews.length > 0, co: reviews },
    };
    try {
      if (dirChanged) await F.set(dir);
      dirChanged = false;
      await chrome.storage.local.set({ gwConfig: cfg });
      dirty = false;
      $('school-url').value = school;
      say(`✓ 已儲存（檔號 ${classes.length} 個、轉寄群組 ${cfg.emailGroups.length} 組），公文清單會立即套用`);
    } catch (e) {
      fail(e && e.message ? e.message : String(e));
    }
  }

  // 匯出、匯入：只收這一頁看得到的設定，格式不對的欄位不收；匯入後先顯示在畫面上，按「儲存」才生效
  const KIND = 'gongwen-changhua-settings';
  const FIELDS = { postSite: 'string', schoolUrl: 'string', postKind: 'string', postInside: 'string', schoolKind: 'string', saveFolderFormat: 'string', includeDocNoInMain: 'boolean', appendFileType: 'boolean', postPrefix: 'string', saveOnPost: 'boolean', autoSend: 'boolean', oneClickArchive: 'boolean' };
  const LISTS = { emailGroups: ['name', 'to'], classes: ['cls', 'name', 'caseNo'], templates: ['label', 'text', 'level'] };
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  function pick(raw) {
    const from = obj(raw);
    const out = {};
    const rows = (list, keys) => list.slice(0, 200).map((r) => Object.fromEntries(keys.map((k) => [k, typeof obj(r)[k] === 'string' ? r[k].slice(0, 2000) : ''])));
    for (const [k, type] of Object.entries(FIELDS)) if (typeof from[k] === type) out[k] = type === 'string' ? from[k].slice(0, 200) : from[k];
    for (const [k, keys] of Object.entries(LISTS)) if (Array.isArray(from[k])) out[k] = rows(from[k], keys);
    if (Array.isArray(obj(from.reviewTemplates).co)) out.reviewTemplates = { on: from.reviewTemplates.on === true, co: rows(from.reviewTemplates.co, LISTS.templates) };
    const ui = Object.entries(obj(from.uiButtons)).filter(([k, v]) => ['post', 'save', 'sign', 'archive', 'email'].includes(k) && typeof v === 'boolean');
    if (ui.length) out.uiButtons = Object.fromEntries(ui);
    return out;
  }
  function exportSettings() {
    if (dirty) return say('有修改還沒有儲存，請先按「儲存」再匯出', 'err');
    const t = new Date();
    const day = [t.getFullYear(), t.getMonth() + 1, t.getDate()].map((n) => String(n).padStart(2, '0')).join('');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ kind: KIND, version: chrome.runtime.getManifest().version, settings: pick(cfg) }, null, 2)], { type: 'application/json' }));
    a.download = `公文小幫手設定_${day}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    say(`✓ 已匯出到「下載」：${a.download}`);
  }
  async function importSettings(file) {
    if (!file) return;
    let got = {};
    try { if (file.size < 1024 * 1024) got = obj(JSON.parse(await file.text())); } catch (e) { /* 不是設定檔，下面說明 */ }
    const next = got.kind === KIND ? pick(got.settings) : {};
    if (!Object.keys(next).length) return say('這不是「匯出設定」存下來的檔案，設定沒有改變', 'err');
    const old = cfg.uiButtons;
    cfg = { ...cfg, ...next };
    if (next.uiButtons) cfg.uiButtons = { ...old, ...next.uiButtons };
    render();
    touch();
    say('已讀入設定檔，看過沒問題再按「儲存」', 'warn');
  }

  $('ver').textContent = 'v' + chrome.runtime.getManifest().version;
  $('add-group').addEventListener('click', () => addGroup());
  $('add-class').addEventListener('click', () => addClass());
  $('add-template').addEventListener('click', () => addTemplate());
  $('add-review').addEventListener('click', () => addReview());
  $('save').addEventListener('click', save);
  $('export').addEventListener('click', exportSettings);
  $('import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async (e) => { const f = e.target.files[0]; await importSettings(f); e.target.value = ''; });
  $('post-site').addEventListener('change', showSchool);
  $('school-url').addEventListener('change', () => listKinds());
  $('post-kind-grab').addEventListener('click', () => grab(globalThis.GW_EDITION.newsUrl, CLOUD));
  $('school-kind-grab').addEventListener('click', () => {
    const o = schoolOrigin();
    if (!o) return fail('請先填校網網址，要像 https://學校代碼.chc.edu.tw', $('school-url'));
    $('school-url').classList.remove('bad');
    return grab(o + '/posts/create', o);
  });
  $('cloud-pick').addEventListener('click', () => chrome.tabs.create({ url: CLOUD + '/list-school' }));
  chrome.storage.local.get('gwPostSchool').then((r) => showCloudSchool(r && r.gwPostSchool));
  chrome.storage.local.get('gwPostKinds').then((r) => { kinds = (r && r.gwPostKinds) || {}; listKinds(); });
  document.querySelector('main').addEventListener('input', (e) => { if (e.target.type !== 'file') touch(); });
  window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); }); // 還沒存就關頁面時提醒
  for (const id of ['save-folder-format', 'include-docno-main', 'append-file-type']) $(id).addEventListener('change', sample);
  $('folder-pick').addEventListener('click', pickFolder);
  $('folder-allow').addEventListener('click', allowFolder);
  $('folder-reset').addEventListener('click', () => { dir = null; dirChanged = true; touch(); showFolder(); });
  F.get().then((h) => { if (!dirChanged) dir = h || null; }, () => {}).then(showFolder);
  // 左邊選單標出目前看到哪一區
  const links = [...document.querySelectorAll('nav a')];
  const spy = () => {
    const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    const seen = links.filter((a) => document.querySelector(a.hash).getBoundingClientRect().top < 140);
    const cur = end ? links.at(-1) : seen.at(-1) || links[0];
    for (const a of links) { if (a === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); };
  };
  addEventListener('scroll', spy, { passive: true });
  spy();
  $('open-odis').addEventListener('click', () => chrome.tabs.create({ url: globalThis.GW_EDITION.odisUrl }));
  chrome.storage.local.get('gwConfig').then((r) => { cfg = (r && r.gwConfig) || {}; render(); return chrome.storage.local.get('gwFix'); }).then((r) => showFix(r && r.gwFix));
  // 設定頁已經開著時，從公文製作視窗存進檔號或要求修改，也要跟著更新
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.gwPostKinds) { kinds = ch.gwPostKinds.newValue || {}; listKinds(); }
    if (ch.gwPostSchool) showCloudSchool(ch.gwPostSchool.newValue);
    if (ch.gwPostGrab) grabbed(ch.gwPostGrab.newValue);
    if (ch.gwConfig && ch.gwConfig.newValue && JSON.stringify(ch.gwConfig.newValue) !== JSON.stringify(cfg)) {
      const before = cfg.classes || [];
      cfg = { ...cfg, ...ch.gwConfig.newValue };
      const rows = [...$('classes').children].map((r) => [...r.querySelectorAll('input')]);
      for (const c of cfg.classes || []) {
        const row = rows.find(([cls]) => cls.value.trim() === c.cls);
        const old = before.find((x) => x.cls === c.cls);
        if (!row) addClass(c);
        else if (old && row[1].value.trim() === old.name && row[2].value.trim() === old.caseNo) [row[1].value, row[2].value] = [c.name, c.caseNo]; // 正在編輯的那一列不動
      }
    }
    if (ch.gwFix && ch.gwFix.newValue) showFix(ch.gwFix.newValue);
  });
})();
