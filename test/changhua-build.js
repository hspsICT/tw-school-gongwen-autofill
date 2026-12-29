// 彰化版：產生外掛後，用假資料重現彰化清單頁，確認只出現已開放的按鈕，且存檔讀的是正確的電子檔
// 用法：node test/changhua-build.js [外掛資料夾]（沒有指定就重新產生 dist/changhua；文號、機關、主旨都是虛構）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const { execFileSync } = require('child_process');
const fs = require('fs');
const res = [];
const check = (name, ok, info = '') => res.push(`${ok ? '通過' : '失敗'}：${name}${ok ? '' : `（${info}）`}`);
const PY = process.platform === 'win32' ? 'python' : 'python3';
if (!process.argv[2]) execFileSync(PY, ['tools/build_changhua.py'], { stdio: 'pipe' });
const EXT = process.argv[2] || 'dist/changhua';
const m = JSON.parse(fs.readFileSync(`${EXT}/manifest.json`, 'utf8'));
check('只在彰化公文系統與兩種新增公告頁執行', [...new Set(m.content_scripts.flatMap((c) => c.matches))].join() === 'https://gdms.chcg.gov.tw/USER/*,https://gdms.chcg.gov.tw/LIB/*,https://edms.chcg.gov.tw/DocEditorHome*,https://cloudschool.chc.edu.tw/open-news/open-news-news/*,https://*.chc.edu.tw/posts/create,https://newboe.chc.edu.tw/posts/*');
check('只要求預期的權限，Gmail 只有主機權限、沒有常駐程式', JSON.stringify([m.permissions, m.host_permissions]) === JSON.stringify([['storage', 'downloads', 'scripting', 'debugger'], ['https://mail.google.com/mail/*']]) && !JSON.stringify(m.content_scripts).includes('google'));

const EATT = '<select id="DL_EattList"><option value="P1">387000000X_1150009999_print.pdf</option><option value="P2">387000000X_1150009999_ATTACH1.pdf</option></select><input type="button" onclick="fEatt_Download(\'GOVX\')">';
const CONFIG = { uiButtons: { post: true, sign: true, archive: true }, classes: [{ cls: '019', name: '虛構業務', caseNo: '01' }], templates: [{ label: '擬存參', text: '擬存參', level: '第二層決行' }] };
function list(path, tab, noTabs, page, config = CONFIG, extra = {}) {
  const tabs = ['主辦', '受會', '決行', '會核', '未簽收'].map((n) => `<td class="UltraWebTab1_${n === tab ? 2 : 0}">${n}公文(1)</td>`).join('');
  const pop = "OpenPopMenuUser(event,'1','1150009999','','','','')";
  const html = `<table><tr>${noTabs ? '' : tabs}</tr></table><input type="submit" value="查  詢"><table>
<tr><td></td><td></td><td></td><td>公文文號</td><td>公文性質</td><td>來文機關</td><td>主旨</td><td>收創日期</td><td>限辦日期</td><td>結案方式</td></tr>
<tr><td><a onclick="js_clsGDOC.EDOCWinOpen('DOCPK','GOVFK')"><img></a></td><td><input type="image" onclick="EDMS_Open_File('x')"></td><td><input type="image" onclick="GDMS_Message('x')"></td>
<td onclick="${pop}"><a href="#">1150009999</a></td><td onclick="${pop}">一般案件</td><td onclick="${pop}">虛構市立測試國民中學</td><td onclick="${pop}">辦理虛構研習活動，請查照。</td><td>115/12/21</td><td>115/12/30</td><td>存查</td></tr></table>`;
  const dom = new JSDOM(page || html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://gdms.chcg.gov.tw/USER/' + path });
  const w = dom.window;
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } }); // jsdom 沒有 innerText
  const sent = [];
  const urls = [];
  const stored = {};
  w.chrome = {
    storage: { local: { get: (k, cb) => { const r = { gwConfig: config, ...extra }; if (cb) cb(r); return Promise.resolve(r); }, set: (o) => { Object.assign(stored, o); return Promise.resolve(); }, remove: () => Promise.resolve() }, onChanged: { addListener() {} } },
    runtime: { id: 'x', getManifest: () => m, sendMessage: (msg, cb) => { sent.push(msg); if (cb) cb({ ok: true, saved: (msg.files || []).length }); } },
  };
  w.fetch = async (u) => {
    urls.push(String(u));
    return { ok: true, status: 200, text: async () => EATT, arrayBuffer: async () => new w.Uint8Array([37, 80, 68, 70]).buffer };
  };
  for (const f of m.content_scripts[0].js) w.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
  return { w, sent, urls, stored };
}

// 公文製作視窗：檔號、決行層級、便簽編輯器的假頁面。傳送的部分在 changhua-send.js
async function editor(job, { text = '', year = '' } = {}) {
  const dom = new JSDOM(`<body><div class="RadMenu" id="menu"></div><div id="side"><div class="contentFormat" id="b-file">檔號</div><div class="contentFormat" id="b-level">決行層級</div></div>
<ol id="檔號"><li data-bullet="保存年限：">${year}</li></ol><div><select id="decisionSelector"><option>第二層決行</option></select><span class="ui-selectmenu-button">第二層決行</span></div>
<div id="paper"><div id="不分段有項次" prngroup="不分段有項次" contenteditable="true">${text || '&nbsp;'}</div></div></body>`, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://edms.chcg.gov.tw/DocEditorHome' });
  const w = dom.window;
  const d = w.document;
  w.Element.prototype.getClientRects = function () { return this.isConnected ? [{ width: 1, height: 1 }] : []; };
  const log = { menu: [], cls: '', caseNo: '' };
  w.$find = (id) => (id === 'menu' ? { findItemByText: (t) => ({ get_visible: () => true, get_enabled: () => true, click: () => log.menu.push(t) }) } : null);
  const paper = d.getElementById('paper');
  const wrap = (el) => el && { $: el, setHtml(h) { el.innerHTML = h; }, setText(t) { el.textContent = t; }, getText: () => el.textContent };
  w.CKEDITOR = { instances: { editor1: { editable: () => ({ $: paper, findOne: (s) => wrap(paper.querySelector(s)) }), focus() {}, fire() {}, focusManager: { blur() {} }, createRange: () => ({ moveToElementEditEnd() {}, select() {} }) } } };
  d.getElementById('b-file').addEventListener('click', () => {
    const f = d.createElement('iframe');
    d.body.append(f);
    const fd = f.contentWindow.document;
    f.contentWindow.Element.prototype.getClientRects = () => [{ width: 1, height: 1 }];
    fd.body.innerHTML = '<table><tr class="rgRow"><td>019</td><td>虛構業務</td></tr></table><input id="rtbcFILE_FK"><input id="rtbcCASE_NO"><button id="RadButtonOK">確定</button>';
    fd.querySelector('.rgRow').addEventListener('click', () => { fd.getElementById('rtbcFILE_FK').value = '019'; });
    fd.getElementById('RadButtonOK').addEventListener('click', () => {
      log.cls = fd.getElementById('rtbcFILE_FK').value;
      log.caseNo = fd.getElementById('rtbcCASE_NO').value;
      d.querySelector('ol li').textContent = '10';
      f.remove();
    });
  });
  // jsdom 的 postMessage 沒有 source，補上才像瀏覽器
  w.postMessage = (data) => setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, source: w })), 0);
  w.eval(fs.readFileSync(`${EXT}/edms-main.js`, 'utf8'));
  const once = (type) => new Promise((ok) => w.addEventListener('message', (e) => { if (e.data.type === type) ok(e.data); }));
  const signed = once('GW_SIGN_DONE');
  w.postMessage({ type: 'GW_SIGN_FILL', job });
  const done = await signed;
  await wait(300);
  return { done, log, paper: paper.textContent.trim() };
}

// 決行模式的假公文製作視窗：按「傳送歸檔」會開出「線上簽核傳送」。user 是傳送對象；press 是承辦人自己按的按鈕
async function archive(user, press) {
  const dom = new JSDOM('<body><div class="RadMenu" id="menu"></div></body>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://edms.chcg.gov.tw/DocEditorHome' });
  const w = dom.window;
  const d = w.document;
  const log = { menu: [], ok: 0, okBeforeUser: 0, ask: '', trusted: 0 };
  const seen = (win) => { win.Element.prototype.getClientRects = function () { return this.isConnected ? [{ width: 1, height: 1 }] : []; }; };
  seen(w);
  const open = (t) => {
    log.menu.push(t);
    const f = d.createElement('iframe');
    d.body.append(f);
    seen(f.contentWindow);
    f.contentWindow.$find = () => null;
    const fd = f.contentWindow.document;
    fd.body.innerHTML = `<input id="rcbcEVN_NAME_Input" value="存查歸檔"><input id="rcbcUSER_NAME_Input" value="${user}"><input id="rtbcPIN_CODE"><button id="RadButtonOK">確定</button><button id="RadButtonCancel">離開</button>`;
    fd.getElementById('RadButtonOK').addEventListener('click', () => { log.ok += 1; log.menu.push('送出'); f.remove(); });
    fd.getElementById('RadButtonCancel').addEventListener('click', () => f.remove());
  };
  w.$find = (id) => (id === 'menu' ? { findItemByText: (t) => (t === '傳送歸檔' && !log.ok ? { get_visible: () => true, get_enabled: () => true, click: () => open(t) } : null) } : null);
  w.postMessage = (data) => setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, source: w })), 0);
  w.eval(fs.readFileSync(`${EXT}/edms-main.js`, 'utf8'));
  w.addEventListener('message', (e) => {
    if (e.data.type === 'GW_TRUSTED_CLICK') log.trusted += 1;
    if (e.data.type !== 'GW_ARCHIVE_ASK') return;
    log.ask = e.data.msg;
    setTimeout(() => { log.okBeforeUser = log.ok; d.querySelector('iframe').contentWindow.document.getElementById(press).click(); }, 800);
  });
  const done = new Promise((ok) => w.addEventListener('message', (e) => { if (e.data.type === 'GW_ARCHIVE_DONE') ok(e.data); }));
  w.postMessage({ type: 'GW_ARCHIVE', docNo: '1150009999' });
  return { done: await done, log };
}

// 雲端學務系統「新增訊息」的假表單：確認填欄位、選檔案、代按「開始上傳」，但不按「儲存」。up：ok 正常、bad 伺服器退件、err 上傳出錯、own 已有自己選的檔案、none 沒有上傳按鈕
async function news({ up = 'ok', page = '虛構縣示範國民小學校務系統- 訊息管理- 訊息管理', content = '', permitted = true, atts = ['ATTACH1.docx', 'ATTACH2.exe'], title = '', gwConfig, grab, handoff } = {}) {
  const dom = new JSDOM(`<title>${page}</title><body>${permitted ? '<button type="button" data-title="add">新增訊息</button>' : ''}<div id="area"></div></body>`, { runScripts: 'outside-only', url: 'https://cloudschool.chc.edu.tw/open-news/open-news-news/index' });
  const w = dom.window;
  const d = w.document;
  const log = { content, files: [], clicks: [], taken: 0, uploads: 0, ids: 0 };
  d.addEventListener('submit', (e) => { e.preventDefault(); log.clicks.push('submit'); });
  if (permitted) d.querySelector('[data-title=add]').addEventListener('click', () => {
    d.getElementById('area').innerHTML = `<form id="newsForm"><input id="title">${[['open_new_kind_id', '0', '不分類'], ['open_new_kind_id', '1', '教務處'], ['is_inside', '0', '公開'], ['is_inside', '1', '內部']].map(([n, v, t]) => `<label><input type="radio" name="${n}" value="${v}">${t}</label>`).join('')}<input id="dateRange" value="2026-12-27 22:40 - 2027-01-03 22:40"><textarea id="contentData"></textarea>
      <input type="file" multiple>${up === 'none' ? '' : '<span class="btn" id="uploadfiles">開始上傳</span>'}<ul id="filelist">${up === 'own' ? '<li id="o_9">自己選的.pdf (1 kb) <b></b><span class="badge">移除</span></li>' : ''}</ul><pre id="console"></pre><p>檔案上傳格式(大小不超過10MB)：<span>jpg,pdf,docx</span></p><ul id="filelisted"></ul><button type="submit" id="save">儲存</button></form>`;
    d.getElementById('save').addEventListener('click', () => log.clicks.push('save'));
    if (up !== 'none') d.getElementById('uploadfiles').addEventListener('click', () => { // 照雲端學務系統：傳好的從待上傳移到已上傳，退件的只移除，出錯的留在原處
      log.uploads += 1;
      for (const e of [...d.querySelectorAll('#filelist > li')]) {
        setTimeout(() => {
          if (up === 'err') { d.getElementById('console').append('\nError #-200: HTTP Error.'); return; }
          e.remove();
          if (up === 'bad') return;
          const x = d.createElement('li');
          x.id = (log.ids += 1).toString(16).padStart(24, 'c');
          x.innerHTML = `<span class="badge">刪除</span><a href="/open-news/open-news-news/get-file/${x.id}">${e.textContent.split(' (')[0]}</a>`;
          d.getElementById('filelisted').append(x);
        }, 60);
      }
    });
    const input = d.querySelector('input[type=file]');
    Object.defineProperty(input, 'files', { set(v) { for (const f of v) { log.files.push(f.name); const e = d.createElement('li'); e.id = 'o_' + log.files.length; e.innerHTML = `${f.name} (1 kb) <b></b><span class="badge">移除</span>`; d.getElementById('filelist').append(e); } }, get() { return []; } });
  });
  const edBody = d.implementation.createHTMLDocument('').body;
  w.tinymce = { get: () => ({ initialized: true, getBody: () => edBody, getContent: () => log.content, setContent: (h) => { log.content = h; edBody.innerHTML = h; }, save() { log.saved = edBody.innerHTML; const t = d.getElementById('contentData'); if (t) t.value = log.saved; } }) };
  w.DataTransfer = class { constructor() { this.files = []; this.items = { add: (f) => this.files.push(f) }; } };
  w.File.prototype.arrayBuffer = async () => new w.ArrayBuffer(4);
  w.postMessage = (data) => setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, source: w })), 0);
  const store = { pendingHandoff: 1, gwConfig, gwPostGrab: grab };
  const file = (name) => ({ name, type: '', b64: 'JVBERg==' });
  w.chrome = {
    storage: { local: { get: (k, cb) => { if (cb) cb(store); return Promise.resolve(store); }, set: (o) => { Object.assign(store, o); return Promise.resolve(); } } },
    runtime: { sendMessage: async () => { log.taken += 1; return handoff || { ok: true, meta: { docNo: '1150009999', subject: '辦理虛構研習活動，請查照。', date: '115/12/21' }, files: ['print.pdf', ...atts].map((n) => file('387000000X_1150009999_' + n)) }; } },
  };
  for (const n of ['edition.js', 'parser.js']) w.eval(fs.readFileSync(`${EXT}/${n}`, 'utf8'));
  w.GongwenParser.readPdf = async () => ({ numPages: 1, pages: [] }); // 當成掃描檔，標題改用清單的主旨
  if (title) Object.assign(w.GongwenParser, { extractAttachmentTitle: () => title, labelLinks: () => [] });
  for (const f of ['news-main.js', 'post-common.js', 'news.js']) w.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
  await wait(900);
  const now = () => { const x = d.getElementById('gw-news-panel'); return x ? x.shadowRoot.querySelector('.body').textContent : ''; };
  for (let k = 0; k < 60 && now().includes('上傳中'); k++) await wait(100);
  const panel = d.getElementById('gw-news-panel');
  return { d, log, store, text: panel ? panel.shadowRoot.querySelector('.body').textContent : '' };
}
// 校網自帶公告「新增公告」的假表單
async function school({ login = true, origin = 'https://example.chc.edu.tw', site = 'school', url = 'https://example.chc.edu.tw', title = '', content = '', own = [], atts = ['ATTACH1.pdf', 'ATTACH2.docx'], subject = '辦理虛構研習活動，請查照。', parsed, press = [], kind = '', grab, handoff } = {}) {
  const form = `<form id="this_form"><select name="insite"><option value="0">一般公告</option><option value="4">教務處</option></select><input name="title" id="title" value="${title}">
    <div id="collapse5" class="collapse"><input type="date" name="live_date"><input type="date" id="die_date" name="die_date"></div><textarea name="content" id="content"></textarea>
    <input type="file" name="photos[]" multiple><div>8.附件( 不大於10MB，若為文字檔，請改為[ <a>ODF格式</a> ] [ 轉檔教學 ] ) <small>csv, txt, zip, jpeg, png, pdf, odt, ods, mp3 檔</small></div>
    <input type="file" name="files[]" multiple><button id="submit_button">儲存設定</button></form>`;
  const w = new JSDOM(`<body>${login ? form : '錯誤'}</body>`, { runScripts: 'outside-only', url: origin + '/posts/create' }).window;
  const d = w.document;
  const log = { content, saved: '', clicks: [], taken: 0, files: own.map((n) => new w.File(['x'], n)), photos: 0 };
  d.addEventListener('submit', (e) => { e.preventDefault(); log.clicks.push('submit'); });
  if (login) {
    d.getElementById('submit_button').addEventListener('click', () => log.clicks.push('save'));
    Object.defineProperty(d.querySelector('[name="files[]"]'), 'files', { set(v) { log.files = [...v]; }, get() { return log.files; } });
    Object.defineProperty(d.querySelector('[name="photos[]"]'), 'files', { set() { log.photos += 1; }, get() { return []; } });
    w.CKEDITOR = { instances: { content: { status: 'ready', getData: () => log.content, setData: (h, cb) => { log.content = h; setTimeout(cb, 5); }, updateElement() { log.saved = log.content; } } } };
  }
  w.DataTransfer = class { constructor() { this.files = []; this.items = { add: (f) => this.files.push(f) }; } };
  w.File.prototype.arrayBuffer = async () => new w.ArrayBuffer(4);
  w.postMessage = (data) => setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, source: w })), 0);
  const store = { pendingHandoff: 1, gwConfig: { postSite: site, schoolUrl: url, schoolKind: kind }, gwPostGrab: grab };
  w.chrome = {
    storage: { local: { get: (k, cb) => { if (cb) cb(store); return Promise.resolve(store); }, set: (o) => { Object.assign(store, o); return Promise.resolve(); } } },
    runtime: { sendMessage: async () => { log.taken += 1; return handoff || { ok: true, meta: { docNo: '1150009999', subject, date: '115/12/21' }, files: ['print.pdf', ...atts].map((n) => ({ name: '387000000X_1150009999_' + n, type: '', b64: 'JVBERg==' })) }; } },
  };
  for (const n of ['edition.js', 'parser.js']) w.eval(fs.readFileSync(`${EXT}/${n}`, 'utf8'));
  w.GongwenParser.readPdf = async () => ({ numPages: 1, pages: [] });
  if (parsed) Object.assign(w.GongwenParser, { parseGongwen: () => parsed, extractAttachmentTitle: () => '虛構計畫#1 達成50%', labelLinks: () => [] });
  for (const f of ['school-main.js', 'post-common.js', 'school.js']) w.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
  await wait(login ? 500 : 6500);
  const panel = () => d.getElementById('gw-news-panel');
  const buttons = () => (panel() ? [...panel().shadowRoot.querySelectorAll('.body button')] : []);
  for (const t of press) { buttons().find((b) => b.textContent.includes(t)).click(); await wait(80); }
  return { d, log, store, names: log.files.map((f) => f.name), buttons: buttons().map((b) => b.textContent), text: panel() ? panel().shadowRoot.querySelector('.body').textContent : '' };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// 教育處「公告簽收」的假清單與公告內容頁（編號、人名、標題都是虛構）
const NOTICE = `<table><tr><th>[類別] 標題</th><td>[最速件] [99999] 檢送「虛構研習」實施計畫1份，請查照。</td></tr>
<tr><th>單位 / 發佈人</th><td>測試科 / 王小明 04-0000000</td></tr><tr><th>時間 / 點閱</th><td>2026-12-25 10:20 / 217</td></tr>
<tr><th>內容</th><td><p style="color:red" onclick="bad()">ㄧ、活動日期：<span style="x">116年1月</span>6日。<img src="x.png"><script>bad()</script></p><p>二、報名至<strong>115年12月30日</strong>止：</p><ol><li>網路報名</li><li>現場報名<ol><li>帶身分證</li></ol></li></ol><p><a href="javascript:bad()">壞連結</a><a href="https://example.com/a?x=1&amp;y=2">報名網頁</a></p></td></tr>
<tr><th>附加檔案</th><td><a href="/download/a/99999">實施計畫.pdf</a><br><a href="/download/b/99999">來文.pdf</a><br><a href="https://example.com/evil.pdf">外站.pdf</a></td></tr>
<tr><th>相關照片</th><td><a href="/storage/post_photos/99999/%E6%B5%B7%E5%A0%B1.png"><img src="/img/x"></a></td></tr>
<tr><th>相關連結</th><td><a href="https://forms.gle/abc">https://forms.gle/abc</a></td></tr></table>`;
// 網站的「列印公告」頁：公文式版面，載入後會自己呼叫列印
const PRINT = `<html><head><style>body { font-family: 'cwTeXKai', serif; }</style></head><body><h1>彰化縣政府教育處 行政公告</h1><small>承辦人：測試科 / 王小明 TEL 04-0000000</small><div>受文者： 彰化虛構國小</div><div>公告編號：99999</div>
<div>主旨：</div><div>檢送「虛構研習」實施計畫1份，請查照。</div><div>說明：<br>一、活動日期：116年1月6日。<br><ol><li>網路報名</li><li>現場報名</li></ol>報名網頁<br>相關連結：https://forms.gle/abc</div><script>window.onload = () => window.print();</script></body></html>`;
async function boe(press, { print = PRINT, notice = NOTICE, html = false, big = 0, ui, reply, compact = false, saveOnPost } = {}) {
  const row = (id, sign) => `<tr><td data-th="編號">${id}</td><td>虛構</td><td class="td-title"><a class="venobox" href="/posts_show/${id}/5">主旨</a></td><td>科</td><td>日</td><td nowrap data-th="簽收">${sign}</td><td><a href="/posts/${id}/showSigned_print">列印</a></td></tr>`;
  const w = new JSDOM(`<body><table class="table rwd-table"><tr><th>編號</th></tr><tr><td><input type="checkbox">打勾者批次簽收</td></tr>${row(1, '<form id="f" action="/posts/5/signed" method="POST"><button id="sign">簽收</button></form>')}${row(2, '王小明')}</table></body>`, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://newboe.chc.edu.tw/posts/showSigned' }).window;
  const log = { sent: [], urls: [], signed: 0, drawn: [], pages: 0, lines: 0 };
  // jsdom 不會排版也沒有畫布：每行 40 字、行高 24，記下畫了哪些字、畫在哪裡
  w.document.addEventListener('load', (e) => {
    if (!e.target || e.target.tagName !== 'IFRAME') return;
    const f = e.target.contentWindow;
    f.document.documentElement.innerHTML = e.target.srcdoc.replace(/<\/?html>/g, ''); // jsdom 不支援 srcdoc
    log.frame = [e.target.getAttribute('sandbox'), e.target.style.visibility, e.target.style.width].join('|');
    const tops = new Map();
    let line = 0;
    const tw = f.document.createTreeWalker(f.document.body, 4);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (!n.data.trim() || n.parentElement.tagName === 'SCRIPT') continue; tops.set(n, line); line += Math.ceil(n.data.length / 40); }
    f.Range.prototype.getClientRects = function () {
      const out = [];
      for (let k = this.startOffset; k < this.endOffset;) {
        const row = Math.floor(k / 40);
        const to = Math.min(this.endOffset, (row + 1) * 40);
        const left = 12 + (k % 40) * 17;
        const top = (tops.get(this.startContainer) + row) * 24;
        out.push({ left, top, right: left + (to - k) * 17, bottom: top + 24, width: (to - k) * 17, height: 24 });
        k = to;
      }
      return out;
    };
    f.HTMLLIElement.prototype.getBoundingClientRect = function () { const y = tops.get(this.firstChild) * 24; return { left: 12, right: 700, top: y, bottom: y + 24 }; };
    f.HTMLCanvasElement.prototype.getContext = () => ({
      setTransform(a, b, c, d, x, y) { this.y0 = y / a; }, fillRect() { log.pages += 1; }, beginPath() {}, moveTo() {}, lineTo() { log.lines += 1; }, stroke() {},
      measureText: () => ({ fontBoundingBoxAscent: 18 }),
      fillText(t, x, y) { log.drawn.push({ t, x, y: y + this.y0, page: log.pages, font: this.font }); },
      getImageData: (x, y, cw, ch) => ({ data: new Uint8Array(cw * ch * 4).fill(255) }),
    });
  }, true);
  w.CompressionStream = CompressionStream;
  w.Response = Response;
  w.document.addEventListener('submit', (e) => { e.preventDefault(); log.signed += 1; });
  w.document.getElementById('sign').addEventListener('click', () => { log.signed += 1; });
  w.chrome = {
    storage: { local: { get: (k, cb) => { const r = { gwConfig: { uiButtons: ui, ...(saveOnPost === undefined ? {} : { saveOnPost }) }, ...(compact ? { odisCompact: true } : {}) }; if (cb) cb(r); return Promise.resolve(r); }, set: () => Promise.resolve() }, onChanged: { addListener() {} } },
    runtime: { id: 'x', getManifest: () => m, sendMessage: (msg, cb) => { log.sent.push(msg); if (cb) Promise.resolve(reply ? reply(msg) : { ok: true, saved: (msg.files || []).length }).then(cb); } },
  };
  w.fetch = async (u, o) => {
    log.urls.push([String(u), (o && o.method) || 'GET'].join(' '));
    const page = /\/posts_(show|print)\//.test(String(u));
    const blob = new w.Blob(['%PDF-']);
    if (big) Object.defineProperty(blob, 'size', { value: big });
    return { ok: true, status: 200, headers: { get: () => (page || html ? 'text/html; charset=UTF-8' : 'application/pdf') }, text: async () => (String(u).includes('/posts_print/') ? print : notice), blob: async () => blob };
  };
  const files = m.content_scripts.find((c) => c.js.includes('boe.js')).js;
  for (const f of files) w.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
  await wait(30);
  const cells = [...w.document.querySelectorAll('td[data-th="編號"]')];
  if (press) { cells[0].querySelector('.gw-btn.' + press).click(); await wait(300); }
  return { w, d: w.document, log, cells, msg: cells[0].querySelector('.gw-msg').textContent };
}

(async () => {
  const p = list('USER_LIST_WORK.aspx', '主辦');
  await wait(150);
  const d = p.w.document;
  const has = (c) => d.querySelectorAll('.gw-btns .gw-btn.' + c).length;
  check('主辦清單有存檔、轉寄', has('save') === 1 && has('email') === 1, `${has('save')}/${has('email')}`);
  check('主辦清單有簽辦、送校網，沒有歸檔', has('sign') === 1 && has('archive') === 0 && has('post') === 1 && !d.documentElement.classList.contains('gw-hide-post') && d.querySelector('.gw-btn.post').textContent.includes('送校網'));
  check('按鈕放在公文文號那一格', !!d.querySelector('.gw-btns') && /^\s*1150009999/.test(d.querySelector('.gw-btns').closest('td').textContent));
  d.querySelector('.gw-btn.save').click();
  await wait(150);
  const h = p.sent.find((x) => x.type === 'GW_HANDOFF');
  check('存檔讀到本文與附件共 2 個檔案', !!h && h.action === 'save' && h.files.length === 2, JSON.stringify(p.sent.map((x) => x.type)));
  check('文號、主旨、來文機關正確', !!h && h.meta.docNo === '1150009999' && h.meta.subject === '辦理虛構研習活動，請查照。' && h.meta.agency === '虛構市立測試國民中學', h && JSON.stringify(h.meta));
  check('只呼叫公文系統的檢視與下載網址', p.urls.length === 3 && p.urls.every((u) => /^\/USER\/(USER_SHOW_EATTFILE\.aspx|USER_LIST_EATT_DownLoad\.ashx)\?/.test(u)), p.urls.join(' '));

  const pencil = d.querySelector('input[onclick*="EDMS_Open_File"]');
  let opened = 0;
  pencil.onclick = () => { opened += 1; };
  d.querySelector('.gw-btn.sign').click();
  const menu = d.querySelector('.gw-signmenu');
  const auto = menu && menu.querySelector('input[name=gw-auto]');
  check('簽辦選單有「填好後自動傳送」，預設打勾', !!auto && auto.checked && menu.textContent.includes('填好後自動傳送') && !menu.querySelector('[data-direct]'), menu && menu.textContent);
  menu.querySelector('.gw-sm-tpl[data-i="0"]').click();
  await wait(50);
  const job = p.stored.pendingSign;
  check('選範本後打開公文製作，預設會傳送，決行不自動', opened === 1 && !!job && job.docNo === '1150009999' && job.fileClass === '019' && job.autoSend === true && job.allowDecisionSend === false, JSON.stringify(job));

  // 選單裡取消勾選只管這一份；設定頁關掉「自動傳送」就沒有這個勾選框
  const signWith = async (config, untick) => {
    const q = list('USER_LIST_WORK.aspx', '主辦', false, undefined, config);
    await wait(150);
    const qd = q.w.document;
    qd.querySelector('input[onclick*="EDMS_Open_File"]').onclick = () => {};
    qd.querySelector('.gw-btn.sign').click();
    const cb = qd.querySelector('input[name=gw-auto]');
    if (cb && untick) cb.click();
    qd.querySelector('.gw-sm-tpl[data-i="0"]').click();
    await wait(50);
    return { box: !!cb, send: q.stored.pendingSign.autoSend, keys: Object.keys(q.stored).join() };
  };
  const [once, off] = await Promise.all([signWith(CONFIG, true), signWith({ ...CONFIG, autoSend: false })]);
  check('自動傳送：選單取消勾選就不傳送，也不會改掉下一份的預設', once.box && once.send === false && once.keys === 'pendingSign', JSON.stringify(once));
  check('自動傳送：設定頁關掉後，選單沒有勾選框，也不傳送', !off.box && off.send === false, JSON.stringify(off));
  // 「送下一關（存查歸檔）」確認窗：只有外掛剛送來的同一份才代按
  const gate = async (no, text, ts = Date.now(), config = CONFIG) => {
    const g = list('../LIB/GDMS_Message.aspx', '', true, `<form onsubmit="return false"><span>${text}</span><input type="image" id="imgConfirm" name="imgConfirm" src="../image/btn_confirm.gif"><input type="image" id="imgCancel" name="imgCancel" src="../image/btn_cancel.gif"></form>`, config, no ? { pendingArchive: { docNo: no, ts } } : {});
    let n = 0;
    const [ok, no2] = ['imgConfirm', 'imgCancel'].map((id) => g.w.document.getElementById(id)); // 2026-12-29 照彰化實際的確認窗
    ok.onclick = () => { n += 1; return false; };
    no2.onclick = () => { n += 100; return false; };
    await wait(150);
    return n + (ok.style.outline ? '框' : '');
  };
  const NEXT = '請設定公文(1150009999)複閱/傳閱後，將公文送下一關(存查歸檔)並清稿處理!!';
  const gates = await Promise.all([gate('1150009999', NEXT), gate('1150008888', NEXT), gate('', NEXT), gate('1150009999', NEXT.replace('存查歸檔', '發文')), gate('1150009999', NEXT, Date.now() - 10 * 60000), gate('1150009999', NEXT, Date.now(), { ...CONFIG, oneClickArchive: false })]);
  check('一鍵歸檔：送下一關的確認窗，只有同一份、存查歸檔、剛按的、開關打開才代按', gates.join() === '1,0,0,0,0,0框', gates.join());

  const fill = { text: '擬存參', label: '擬存參', level: '第二層決行', fileClass: '019', caseNo: '01' };
  const [e, so] = await Promise.all([editor(fill), editor({ ...fill, sendOnly: true })]);
  check('公文製作：檔號、案次號、內容都填好', e.done.ok && e.log.cls === '019' && e.log.caseNo === '01' && e.paper === '擬存參', JSON.stringify(e));
  check('公文製作：沒有要求自動傳送就不儲存、不傳送', e.log.menu.length === 0 && !e.done.steps.includes('傳送'), JSON.stringify(e.log));
  check('公文製作：「只傳送」的要求也不會傳送', so.log.menu.length === 0 && !so.done.steps.includes('傳送'), JSON.stringify(so.log));
  const co = { text: '敬悉。', label: '敬悉', level: '第二層決行', fileClass: '019', caseNo: '01', review: true };
  const [r1, r2, r3, r4, s4] = await Promise.all([editor(co, { year: '5' }), editor(co), editor(co, { text: '別人寫的意見', year: '5' }), editor({ ...co, fileClass: '' }), editor({ ...fill, fileClass: '' })]);
  check('會辦：沒設定常用檔號也能填意見，不動檔號並回報檔號未填', r4.done.ok && r4.log.cls === '' && r4.paper === '敬悉。' && r4.done.steps.includes('檔號未填') && !r4.done.steps.includes('檔號') && r4.log.menu.length === 0, JSON.stringify(r4));
  check('簽辦：沒設定檔號仍然先請使用者填設定，便簽不動', !s4.done.ok && s4.done.fix && s4.done.fix.field === 'cls' && s4.paper !== '擬存參', JSON.stringify(s4));
  check('會辦：已有檔號就不動檔號與決行層級，只填意見', r1.done.ok && r1.log.cls === '' && r1.paper === '敬悉。' && r1.done.steps.includes('檔號未更動') && r1.log.menu.length === 0, JSON.stringify(r1));
  check('會辦：沒有檔號時照設定填', r2.done.ok && r2.log.cls === '019' && r2.paper === '敬悉。' && r2.log.menu.length === 0, JSON.stringify(r2));
  check('會辦：便簽已有內容就停手，不換掉', !r3.done.ok && r3.done.cancelled && r3.paper === '別人寫的意見' && r3.log.cls === '', JSON.stringify(r3));

  const [a1, a2, a3] = await Promise.all([archive('檔管人員', 'RadButtonOK'), archive('虛構人員', 'RadButtonOK'), archive('檔管人員', 'RadButtonCancel')]);
  check('歸檔：PIN 是空的就停在「確定」，承辦人按了才算完成', a1.done.ok && a1.log.okBeforeUser === 0 && a1.log.ok === 1 && a1.log.trusted === 0 && a1.log.ask.includes('還沒有送出'), JSON.stringify(a1));
  check('歸檔：對象不是檔管人員就停手', !a2.done.ok && /檔管人員/.test(a2.done.msg) && a2.log.ok === 0 && !a2.log.ask, JSON.stringify(a2));
  check('歸檔：按「離開」不會送出', !a3.done.ok && a3.log.ok === 0 && /沒有送出/.test(a3.done.msg), JSON.stringify(a3));

  d.querySelector('.gw-btn.post').click();
  await wait(150);
  check('送校網把本文與附件交給背景程式', p.sent.some((x) => x.type === 'GW_HANDOFF' && x.action === 'post' && x.files.length === 2));
  const n = await news();
  const val = (id) => n.d.getElementById(id).value;
  check('雲端學務系統：標題、內容、公告期間都填好', val('title').includes('虛構研習活動') && n.log.content.includes('虛構研習活動') && /^2026-12-27 22:40 - \d{4}-\d{2}-\d{2} 23:50$/.test(val('dateRange')) && !val('dateRange').endsWith('2027-01-03 22:40'), `${val('title')}|${n.log.content}|${val('dateRange')}`);
  check('雲端學務系統：只選允許的附件，不自動放本文', n.log.files.length === 1 && n.log.files[0].endsWith('.docx') && n.text.includes('不收這種格式'), JSON.stringify([n.log.files, n.text]));
  check('雲端學務系統：代按「開始上傳」一次，連結放進內容；不按「儲存」，公開或內部也不代選', n.log.uploads === 1 && n.text.includes('附件已上傳 1 個') && n.text.includes('連結已放到內容最後面') && n.log.saved.includes('/show-file/') && n.log.clicks.length === 0 && !n.d.querySelector('[name=is_inside]:checked'), JSON.stringify([n.log, n.text]));
  {
    const [bad, err, own, none] = await Promise.all(['bad', 'err', 'own', 'none'].map((up) => news({ up })));
    const plain = await news({ atts: ['ATTACH2.exe'] });
    check('雲端學務系統：附件被退件或上傳出錯時照實說明，不說已上傳', [bad, err].every((x) => x.log.uploads === 1 && x.text.includes('沒有上傳成功：') && !x.text.includes('附件已上傳') && !x.log.saved.includes('show-file')), bad.text + '|' + err.text);
    check('雲端學務系統：已有自己選的檔案或找不到上傳按鈕時不代按，改請使用者按', own.log.uploads === 0 && [own, none].every((x) => x.text.includes('請自己按「開始上傳」')), own.text + '|' + none.text);
    check('雲端學務系統：沒有可用的附件就不按「開始上傳」', plain.log.uploads === 0 && !plain.text.includes('上傳成功') && plain.text.includes('不收這種格式'), plain.text);
    check('雲端學務系統：任何情況都不按「儲存」', [bad, err, own, none, plain].every((x) => x.log.clicks.length === 0));
  }
  const same = await news({ atts: ['ATTACH1.pdf', 'ATTACH2.pdf', 'ATTACH3.pdf'], title: '虛構研習實施計畫', gwConfig: { appendFileType: true } });
  check('雲端學務系統：附件抓到同一個標題時檔名不重複', same.log.files.length === 3 && new Set(same.log.files).size === 3 && same.log.files.every((f) => f.startsWith('虛構研習實施計畫') && f.endsWith('.pdf')), JSON.stringify(same.log.files));
  [...same.d.getElementById('gw-news-panel').shadowRoot.querySelectorAll('.body button')].find((b) => b.textContent.includes('公文本文')).click();
  await wait(1000);
  check('雲端學務系統：補上本文時附件還在，一起上傳，檔名格式和附件一致', same.log.uploads === 2 && same.log.files.every((f) => same.log.saved.includes(`>${f}</a>`)) && (same.log.saved.match(/ href="[^"]*\/show-file\//g) || []).length === 4 && same.d.getElementById('gw-news-panel').shadowRoot.querySelector('.body').textContent.includes('姓名和電話') && same.log.files.length === 4 && /（公文）.*\(PDF\)\.pdf$/.test(same.log.files[3]), JSON.stringify([same.log, same.d.getElementById('gw-news-panel').shadowRoot.querySelector('.body').textContent]));
  const picked = (x) => [...x.d.querySelectorAll('input[type=radio]:checked')].map((i) => i.closest('label').textContent).join();
  const [k1, k2, k3] = await Promise.all([news({ gwConfig: { postKind: '教務處', postInside: '內部' } }), news({ gwConfig: { postKind: '虛構處', postInside: '公開' } }), news({ gwConfig: { postKind: '教務處' } })]);
  check('雲端學務系統：照設定選好分類、公開或內部，並說明選了什麼', picked(k1) === '教務處,內部' && k1.text.includes('分類「教務處」、「內部」') && !k1.text.includes('接著請選') && k1.log.clicks.length === 0, picked(k1) + k1.text);
  check('雲端學務系統：分類對不上或只設一項時，說明還要選什麼', picked(k2) === '公開' && k2.text.includes('找不到預設的分類「虛構處」') && k2.text.includes('請選訊息分類，') && picked(k3) === '教務處' && k3.text.includes('請選公開或內部，') && picked(n) === '', [picked(k2), k2.text, picked(k3), k3.text].join('|'));
  check('雲端學務系統：記住有哪些分類給設定頁挑', JSON.stringify(k1.store.gwPostKinds) === '{"https://cloudschool.chc.edu.tw":["不分類","教務處"]}', JSON.stringify(k1.store.gwPostKinds));
  const cs = { origin: 'https://cloudschool.chc.edu.tw', ts: Date.now() };
  const [gk1, gk2, gk3, gk4] = await Promise.all([news({ grab: cs }), news({ grab: { ...cs, ts: Date.now() - 700000 } }), news({ grab: { ...cs, done: 1 } }), news({ grab: { ...cs, origin: 'https://example.chc.edu.tw' } })]);
  check('抓類別（雲端學務系統）：只讀類別，不填表、不取公文', gk1.store.gwPostGrab.done > 0 && gk1.store.gwPostKinds[cs.origin].join() === '不分類,教務處' && gk1.log.taken === 0 && gk1.d.getElementById('title').value === '' && gk1.log.content === '' && gk1.log.clicks.length === 0 && gk1.log.files.length === 0, gk1.text);
  check('抓類別：過期、做完或別的網站的要求不理會', [gk2, gk3, gk4].every((x) => x.log.taken === 1));
  const n2 = await news({ content: '自己寫的內容' });
  const second = await news({ page: '虛構縣第二國民小學校務系統- 訊息管理- 訊息管理' });
  const noName = await news({ page: '訊息管理' });
  check('雲端學務系統：說明視窗寫出目前登入的學校，換一校就跟著變', n.text.startsWith('發布學校：虛構縣示範國民小學已填好') && n2.text.startsWith('發布學校：虛構縣示範國民小學表單裡') && second.text.startsWith('發布學校：虛構縣第二國民小學') && !noName.text.includes('發布學校'), JSON.stringify([n.text.slice(0, 40), n2.text.slice(0, 40), second.text.slice(0, 40)]));
  check('雲端學務系統：記下類別是哪一校的', (second.store.gwPostSchool || {})['https://cloudschool.chc.edu.tw'] === '虛構縣第二國民小學', JSON.stringify(second.store.gwPostSchool));
  {
    const all = fs.readdirSync(EXT).filter((f) => /\.(js|html|json)$/.test(f)).map((f) => fs.readFileSync(`${EXT}/${f}`, 'utf8')).join('\n');
    const urls = [...new Set(all.match(/https:\/\/cloudschool\.chc\.edu\.tw[^\s'"`,）]*/g))];
    check('雲端學務系統：網址沒有指定任何學校，成品也沒有學校代碼', !urls.some((u) => /\/\d/.test(u)) && !/\b074\d{3}\b/.test(all), urls.join());
  }
  check('雲端學務系統：表單已有內容時先問，不直接蓋掉', n2.log.content === '自己寫的內容' && n2.d.getElementById('title').value === '' && n2.text.includes('已經有內容'), n2.text);

  check('雲端學務系統：標題開頭預設不加字，設定頁填了才加', val('title').startsWith('辦理虛構研習') && (await news({ gwConfig: { postPrefix: '轉知-' } })).d.getElementById('title').value === '轉知-' + val('title'), val('title'));
  // 使用者之後自己再傳的檔案：同名的（重傳）放連結，別的檔案不動
  for (const e of [...n.d.querySelectorAll('#filelisted > li')]) e.remove();
  await wait(60);
  const id1 = 'a'.repeat(24);
  const li = (id, name) => { const e = n.d.createElement('li'); e.id = id; e.innerHTML = `<span class="badge">刪除</span><a href="/open-news/open-news-news/get-file/${id}">${name}</a>`; n.d.getElementById('filelisted').append(e); return e; };
  const before = n.log.saved;
  const again = li(id1, n.log.files[0]);
  li('b'.repeat(24), '自己選的檔案.pdf');
  li('o_1kat50g6j1vebcf5kcp1a', n.log.files[0]); // 還在等待上傳的那一列
  await wait(60);
  check('雲端學務系統：上傳完把自己帶入的附件連結放進內容，別的檔案不動', !before.includes('show-file') && (n.log.saved.match(/show-file/g) || []).length === 2 && n.log.saved.includes(`href="/application/news-home/show-file/${id1}"`) && n.log.saved.includes(n.log.files[0]) && !n.log.saved.includes('自己選的檔案') && n.log.saved.includes('虛構研習活動'), n.log.saved);
  again.remove();
  await wait(60);
  check('雲端學務系統：從列表刪除附件時，內容裡的連結也拿掉', !n.log.saved.includes('show-file') && n.log.saved.includes('虛構研習活動') && n.log.clicks.length === 0, n.log.saved);

  {
  const g = { subject: '檢送「虛構競賽實施計畫」1份，請查照。', agency: '彰化縣政府', date: '中華民國115年12月21日', docNo: '府教學字第1150009999號', sectionOrder: ['主旨', '說明'], paragraphs: { 說明: [{ level: 1, text: '一、於198年3月5日前完成報名。' }] }, links: [] };
  const [s1, s2, s3, s4, s5, s6, s7] = await Promise.all([
    school({ parsed: g, own: ['自己選的.pdf'], press: ['設定下架日', '公文本文'] }), school({ content: '<p>自己寫的</p>' }), school({ login: false }),
    school({ origin: 'https://example2.chc.edu.tw' }), school({ site: 'cloudschool' }), school({}), school({ content: '<p>自己寫的</p>', own: ['舊的.pdf'], press: ['換成這份公文'] })]);
  const v = (x, n) => x.d.querySelector(`[name="${n}"]`).value;
  const hb = { origin: 'https://example.chc.edu.tw', ts: Date.now() };
  const [w1, w2] = await Promise.all([school({ site: 'cloudschool', grab: hb }), school({ login: false, grab: hb })]);
  check('抓類別（校網自帶公告）：設定還沒存也能抓，只讀類別', w1.store.gwPostGrab.done > 0 && w1.store.gwPostKinds[hb.origin].join() === '一般公告,教務處' && w1.log.taken === 0 && v(w1, 'title') === '' && w1.log.clicks.length === 0, w1.text);
  check('抓類別：沒登入時請使用者登入，要求先留著', !w2.store.gwPostGrab.done && w2.buttons.join() === '前往登入' && w2.text.includes('自動抓好'), w2.text);
  const [q1, q2] = await Promise.all([school({ kind: '教務處' }), school({ kind: '虛構處' })]);
  check('校網自帶公告：照設定選好類別，對不上時不亂選並說明', v(q1, 'insite') === '4' && q1.text.includes('現在是「教務處」') && v(q2, 'insite') === '0' && q2.text.includes('找不到預設的類別「虛構處」') && q1.log.clicks.length === 0 && q1.store.gwPostKinds['https://example.chc.edu.tw'].join() === '一般公告,教務處', [q1.text, q2.text].join('|'));
  check('校網自帶公告：標題、內文填好並同步到表單', v(s1, 'title') === '「虛構競賽實施計畫」' && s1.log.saved.includes('一、於198年3月5日前完成報名'), JSON.stringify([v(s1, 'title'), s1.log.saved]));
  check('校網自帶公告：附件放好、保留自己選的，檔名的 # 和 % 換掉，不收的格式說明原因', s1.names[0] === '自己選的.pdf' && s1.names[1] === '虛構計畫＃1 達成50％.pdf' && !s1.names.some((n) => /docx/.test(n)) && /docx（系統不收這種格式/.test(s1.text) && s1.log.photos === 0, JSON.stringify([s1.names, s1.text]));
  check('校網自帶公告：按了才設下架日、加公文本文', v(s1, 'die_date') === '2109-03-05' && s1.d.getElementById('collapse5').classList.contains('show') && s1.names.length === 3 && s1.buttons.length === 0 && v(s6, 'die_date') === '' && s6.names.length === 1, JSON.stringify([v(s1, 'die_date'), s1.names, s1.buttons, s6.names]));
  check('校網自帶公告：公文沒有日期時不建議下架日', !s6.buttons.some((b) => b.includes('下架')) && s6.buttons.length === 1, s6.buttons.join());
  check('校網自帶公告：不按「儲存設定」，不代選類別', [s1, s2, s6, s7].every((x) => x.log.clicks.length === 0 && v(x, 'insite') === '0'));
  check('校網自帶公告：已有內容時先問，同意才換', s2.log.content === '<p>自己寫的</p>' && v(s2, 'title') === '' && s2.text.includes('已經有內容') && s7.log.content.includes('虛構研習活動') && !s7.names.includes('舊的.pdf'), JSON.stringify([s2.text, s7.names]));
  check('校網自帶公告：沒登入時請使用者登入，公文先不取出', s3.log.taken === 0 && s3.text.includes('還沒有登入') && s3.buttons.join() === '前往登入', s3.text);
  check('校網自帶公告：別校的網站、或設定用雲端學務系統時不填', [s4, s5].every((x) => x.log.taken === 0 && !x.text && v(x, 'title') === ''));
  }

  const c = list('USER_LIST_WORK_Commit.aspx', '');
  await wait(150);
  const cd = c.w.document;
  check('決行清單有歸檔，沒有批次歸檔', !!cd.querySelector('.gw-btn.archive') && !cd.querySelector('.gw-btn.batch-archive'));
  const noClass = { ...CONFIG, classes: [] }; // 只改過會辦意見、沒填常用檔號的老師
  for (const [path, name, config] of [['USER_LIST_WORK_Support.aspx', '受會'], ['USER_LIST_WORK_Support.aspx', '沒設定檔號的受會', noClass], ['USER_LIST_WORK_Support.aspx', '剛安裝還沒設定的受會', {}]]) {
    const r = list(path, '', false, undefined, config); // 真實頁面的分頁標籤在外層，這一頁裡沒有
    await wait(150);
    const rd = r.w.document;
    rd.querySelector('input[onclick*="EDMS_Open_File"]').onclick = () => {};
    const btn = rd.querySelector('.gw-btn.sign.review');
    if (btn) btn.click();
    const top = rd.querySelector('.gw-signmenu .gw-sm-tpl');
    const safe = !!top && top.dataset.direct === '1' && rd.activeElement !== top;
    if (top) top.click();
    await wait(50);
    const dj = r.stored.pendingSign || {};
    check(`${name}清單的會辦選單最上面是「不留意見，直接傳送」，游標不會停在上面`, safe && dj.direct === true && dj.review === true && dj.text === '' && dj.docNo === '1150009999', JSON.stringify([safe, dj]));
    if (btn) btn.click();
    const item = rd.querySelector('.gw-signmenu .gw-sm-tpl[data-i="0"]');
    if (item) item.click();
    await wait(50);
    const j = r.stored.pendingSign;
    check(`${name}清單有會辦，自動傳送預設不勾`, !!j && j.review === true && j.autoSend === false && !j.direct && j.text === '敬悉。' && !rd.querySelector('.gw-btn.archive'), JSON.stringify(j));
  }
  for (const [path, want] of [['USER_LIST_WORK.aspx', 1], ['USER_LIST_WORK_Sign.aspx', 0]]) {
    const r = list(path, '', true);
    await wait(150);
    check(`頁面沒有分頁標籤時看網址：${path} ${want ? '有' : '沒有'}簽辦`, r.w.document.querySelectorAll('.gw-btn.sign:not(.review)').length === want);
  }
  const other = list('USER_LIST_WORK.aspx', '受會');
  await wait(150);
  check('主辦清單頁選在別的分頁時不出現簽辦', !other.w.document.querySelector('.gw-btn.sign:not(.review)'));
  // 彰化的實際清單結構（2026-12-28 登入後查看；內容為虛構）：沒有來文機關欄、彈出選單是 OpenPopMenuUNIT、有的公文沒有電子檔
  const pop = "OpenPopMenuUNIT(event,'1150009998','x','y','z')";
  const edit = '<input type="image" onclick="EDMS_Open_File(this);WebForm_DoPostBackWithOptions(1)">';
  const row = (no, edoc, subj, due) => `<tr><td></td><td></td><td>${edoc ? `<a onclick="js_clsGDOC.EDOCWinOpen('${no}','GOVFK')"><img></a>` : ''}</td><td></td><td><a onclick="js_clsGDOC.GdocDetailWinOpen('${no}','GOVFK')"><img></a></td><td>${edit}</td><td onclick="${pop}"><a href="#">${no}</a></td><td onclick="${pop}">${subj}</td><td>115/12/09</td><td>${due}</td><td>承辦處理中</td><td></td></tr>`;
  const main = `<table><tr><td class="T_20">主辦公文(2)</td><td class="T_0">受會公文(0)</td><td class="T_0">決行公文(0)</td><td class="T_0">會核公文(1)</td></tr></table><input type="submit" value="查 詢"><table><tr>${'<td></td>'.repeat(6)}<td>公文文號</td><td>主旨</td><td>收創日期</td><td>限辦日期</td><td>處理狀態</td><td></td></tr>${row('1150009998', false, '虛構創稿', '100/01/01')}${row('1150009999', true, '辦理虛構研習活動，請查照。', '199/01/01')}</table>`;
  const flow = `<div>目前資料共1筆</div><table><tr>${'<td></td>'.repeat(6)}<td>公文文號</td><td>限辦日期</td><td>來源別</td><td>主旨</td><td>目前單位</td><td>目前人員</td></tr><tr><td></td><td></td><td><a onclick="js_clsGDOC.EDOCWinOpen('1150009997','GOVFK')"><img></a></td><td></td><td></td><td>${edit}</td><td><a onclick="js_clsGDOC.GdocDetailWinOpen('1150009997','G')">1150009997</a></td><td>199/01/01</td><td>總收文</td><td>函轉虛構調查，請查照。</td><td>教務處</td><td>虛構人員</td></tr></table>`;
  const [cm, cf] = [list('USER_LIST_WORK.aspx', '', false, main), list('USER_LIST_WORK_Flow.aspx', '', false, flow)];
  await wait(200);
  const cmd = cm.w.document;
  check('彰化主辦清單：有電子檔的才有存檔、簽辦', cmd.querySelectorAll('.gw-btn.save').length === 1 && cmd.querySelectorAll('.gw-btn.sign').length === 1);
  check('彰化主辦清單：沒有電子檔的公文也標示逾期', cmd.querySelectorAll('.gw-due-pill.over').length === 1);
  // 彰化公文系統自己的按鈕樣式（GDMS_STYLE.css）不可以壓到外掛，外掛也不可以改到系統的按鈕
  const site = cmd.createElement('style');
  site.textContent = 'button { height: 22px; opacity: 0.6; }';
  cmd.head.prepend(site);
  const own = cmd.createElement('button');
  cmd.body.append(own);
  cmd.querySelector('.gw-btn.sign').click();
  const look = (el) => { const s = cm.w.getComputedStyle(el); return `${s.height}/${s.opacity}`; };
  const looks = [...cmd.querySelectorAll('.gw-sm-tpl, .gw-sm-x, .gw-btn.sign, .gw-btn.save, .gw-opt-btn, .gw-toggle, .gw-og-btn')].map(look);
  check('彰化的按鈕樣式不會壓扁或弄淡外掛的選單和按鈕', looks.length >= 7 && looks.every((x) => x === 'auto/1'), looks.join(' '));
  cmd.documentElement.classList.add('gw-compact');
  check('公文系統自己的按鈕樣式沒有被改到', look(own) === '22px/0.6', look(own));
  cmd.documentElement.classList.remove('gw-compact');
  let copied = '';
  Object.defineProperty(cm.w.navigator, 'clipboard', { value: { writeText: async (s) => { copied = s; } } });
  cmd.querySelector('.gw-copy-list-btn').click();
  await wait(50);
  check('彰化主辦清單：複製清單包含沒有電子檔的公文', copied.includes('共 2 件') && copied.includes('1150009998（限辦 100/01/01） 虛構創稿') && copied.includes('辦理虛構研習活動'), copied);
  cf.w.document.querySelector('.gw-btn.save').click();
  await wait(150);
  const fm = (cf.sent.find((x) => x.type === 'GW_HANDOFF') || {}).meta || {};
  check('彰化會核清單：主旨正確，校內單位不當成來文機關', fm.docNo === '1150009997' && fm.subject === '函轉虛構調查，請查照。' && fm.agency === '', JSON.stringify(fm));
  check('會核清單沒有會辦、簽辦，保留存檔與轉寄', !cf.w.document.querySelector('.gw-btn.sign') && !!cf.w.document.querySelector('.gw-btn.email'));
  // 轉寄：Gmail 草稿自動放附件（本文預設不勾）；放不進去才存檔並打開資料夾，同一組不重複存
  let gmailReply = { ok: true, opened: true, listed: 1 };
  const send0 = cm.w.chrome.runtime.sendMessage;
  cm.w.chrome.runtime.sendMessage = (msg, cb) => {
    if (msg.type === 'GW_PREPARE_EMAIL') return cb({ ok: true, draft: { subject: '虛構研習', plainBody: '內文', htmlBody: '內文', events: [{ dateLabel: 'x', url: 'x' }, { dateLabel: 'y', url: 'y' }] }, files: msg.files.map((f, i) => ({ origName: f.name, name: i ? '虛構附件.pdf' : '本文.pdf', type: f.type, size: 4, isMain: !i })) });
    if (msg.type === 'GW_GMAIL_ATTACH') { cm.sent.push(msg); return cb(gmailReply); }
    if (msg.type === 'GW_SAVE_EMAIL_FILES') { cm.sent.push(msg); return cb(msg.revealId ? { ok: true, shown: true } : { ok: true, saved: msg.files.length, folder: '公文轉寄/虛構研習', lastId: 7, shown: true }); }
    return send0(msg, cb);
  };
  cmd.querySelector('.gw-btn.email').click();
  await wait(200);
  check('轉寄：加入日曆按鈕標出有幾個日期', /加入日曆（2）/.test((cmd.querySelector('#gw-em-cal') || {}).textContent || ''));
  const gmail = async () => { cmd.querySelector('#gw-em-gmail').click(); await wait(100); return cmd.querySelector('#gw-em-status').textContent; };
  const saves = () => cm.sent.filter((x) => x.type === 'GW_SAVE_EMAIL_FILES');
  const tip1 = await gmail();
  const ga = cm.sent.find((x) => x.type === 'GW_GMAIL_ATTACH') || { files: [] };
  check('轉寄：Gmail 草稿只帶勾選的附件，成功時不另外存檔', ga.subject === '虛構研習' && ga.url.startsWith('https://mail.google.com/mail/?view=cm&fs=1&') && ga.files.length === 1 && ga.files[0].name === '虛構附件.pdf' && !saves().length && /1 個附件已放進信裡.*自己按「傳送」/.test(tip1), tip1);
  gmailReply = { ok: true, opened: true, listed: 0 };
  const tip2 = await gmail();
  check('轉寄：看不到附件時請使用者核對，不說已放好', /請在信裡核對/.test(tip2) && !saves().length, tip2);
  gmailReply = { ok: false, opened: true, error: '找不到 Gmail 的附件欄' };
  const tip3 = await gmail();
  await gmail();
  check('轉寄：放不進去時改成存檔並打開資料夾', saves().length === 2 && saves()[0].reveal && saves()[0].files[0].name === '虛構附件.pdf' && /沒有自動放進去.*資料夾已打開.*拖進信裡/.test(tip3), tip3);
  check('轉寄：同一組附件不重複存', saves()[1] && saves()[1].revealId === 7 && !saves()[1].files);

  {
    check('轉寄：沒有「預設信箱開啟」', !cmd.querySelector('#gw-em-mailto') && !/mailto/.test(fs.readFileSync(`${EXT}/odis.js`, 'utf8') + fs.readFileSync(`${EXT}/edms.js`, 'utf8')));
    const f = cm.w.gwMailUrls;
    const short = f('a@chc.edu.tw', '虛構研習', '第一行\n第二行', true);
    check('寫信網址：短內文完整帶入', !short.gmailLong && short.gmail.endsWith(encodeURIComponent('第一行\n第二行')));
    const lens = [700, 1000, 5000].map((n) => f('', '虛構研習'.repeat(10), '虛'.repeat(n), true));
    check('寫信網址：內文再長也不超過上限，改放貼上提示', lens.every((x) => x.gmail.length <= 7000) && !lens[0].gmailLong && lens[1].gmailLong && decodeURIComponent(lens[2].gmail).includes('Ctrl+V'));
    check('寫信網址：沒有複製成功時不叫人直接貼上', !decodeURIComponent(f('', 'x', '虛'.repeat(5000), false).gmail).includes('Ctrl+V'));
  }
  // 加入日曆：句型取自 2026-12-28 看過的公文寫法，內容虛構
  {
    const bgc = new JSDOM('', { runScripts: 'outside-only' }).window;
    for (const f of ['parser.js', 'calendar.js']) bgc.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
    const cal = (date, subject, ...ls) => bgc.gwCalendarEvents({ date: `中華民國${date}`, subject, paragraphs: { 說明: ls.map((text) => ({ text })) } });
    const brief = (list) => list.map((e) => `${e.due ? '截止' : '活動'} ${e.dates} ${e.name} ${e.location}`.trim());
    const same = (name, list, want) => check(`日曆：${name}`, JSON.stringify(brief(list)) === JSON.stringify(want), JSON.stringify(brief(list)));
    const camp = cal('115年12月21日', '辦理虛構營隊，請查照。', '一、有關本校115年12月18日虛構（防）字第1150000001號函已諒達之活動資訊。', '(1)營隊116年1月29日(五)至116年1月31日', '(2)親子工作坊116年2月21日(日)。', '2、 活動地點：虛構大學(地址：虛構市虛構路1號)。', '2、 1月30日(六)晚上7點的晚會活動。', '三、請至報名網站（https://example.com/a1/2）進行報名，即日起至116年1月22日(五)下午5時止。');
    same('多天活動、多個場次、報名截止、地點，前函日期與活動期間內的晚會不列', camp, ['截止 20270122/20270123 報名截止 17:00', '活動 20270129/20270201 營隊 虛構大學(地址:虛構市虛構路1號)', '活動 20270221/20270222 親子工作坊 虛構大學(地址:虛構市虛構路1號)']);
    same('「3月20日及3月21日」是兩天，地點在「假…辦理」', cal('115年12月21日', '檢送虛構計畫。', '二、旨案競賽於116年3月20日（星期六）及116年3月21日（星期日）假虛構國小大禮堂辦理。', '五、於即日起至116年3月5日17:00前請至google表單https://example.com/x 完成報名。'), ['截止 20270305/20270306 報名截止 17:00', '活動 20270320/20270322  虛構國小大禮堂']);
    same('連續三天用頓號分開', cal('115年12月21日', '檢送虛構計畫。', '二、本研習於116年1月25日（星期一）、1月26日（星期二）及1月27日（星期三）於虛構國小辦理。'), ['活動 20270125/20270128  虛構國小']);
    same('主旨裡的西元日期與時間', cal('115年12月23日', '虛構競賽將於2027年02月21日 上午9點30分至10點30分舉行'), ['活動 20270221T093000/20270221T103000 虛構競賽']);
    same('沒寫年份跨到隔年、時間跨中午', cal('115年12月25日', '召開虛構會議', '開會時間：1\u2F4915\u2F47(星期五)上午9時至1時', '開會地點：虛構會議室'), ['活動 20270115T090000/20270115T130000  虛構會議室']);
    same('跨日營隊的「止」不是截止日', cal('115年12月1日', '虛構營隊', '營隊自116年1月25日上午9時至1月26日下午4時止於虛構山莊舉辦'), ['活動 20270125T090000/20270126T160000 營隊']);
    same('不連續的日期各自一筆', cal('115年12月1日', '虛構研習', '研習於116年1月5日、1月12日辦理'), ['活動 20270105/20270106 研習', '活動 20270112/20270113']);
    same('沒有日期就沒有按鈕', cal('115年12月1日', '虛構公文', '1/2 的學生、24/7、116年度計畫、116年2月30日'), []);
    check('日曆：標題不重複場次名稱', cal('115年12月23日', '虛構競賽將於2027年02月21日舉行')[0].text.split('虛構競賽').length === 2 && camp[2].text.startsWith('親子工作坊－'));
    const wrong = cal('115年12月1日', '虛構典禮', '頒獎典禮訂於116年4月1日(五)上午10時舉行。');
    check('日曆：星期和日期不符時提醒', wrong.length === 1 && /公文寫星期五，但 116\/04\/01（四）/.test(wrong[0].warn), JSON.stringify(wrong));
    const big = cal('115年12月1日', '虛'.repeat(400), `116年3月1日於${'構'.repeat(28)}辦理${'文'.repeat(400)}`);
    check('日曆：公文很長時網址也不超過上限', big.length === 1 && big[0].url.length < 7000, String(big[0] && big[0].url.length));
    // 畫面
    const opened = [];
    cm.w.open = (u) => { opened.push(u); };
    const st = cmd.createElement('div');
    cmd.body.append(st);
    const btn = (list) => { const b = cmd.createElement('button'); cmd.body.append(b); cm.w.gwCalendarPicker(cmd, b, st, list); return b; };
    btn([camp[1]]).click();
    check('日曆：只有一個日期時直接開', opened.length === 1 && opened[0].includes('20270129%2F20270201') && !cmd.querySelector('.gw-cal-list'));
    btn(camp).click();
    const items = [...cmd.querySelectorAll('.gw-cal-item')];
    check('日曆：好幾個日期時列出來挑，不先開', items.length === 3 && opened.length === 1 && /⏰ 116\/01\/22（五）.*報名截止/.test(items[0].textContent), items.map((x) => x.textContent).join('|'));
    items[2].click();
    check('日曆：挑哪個開哪個', opened.length === 2 && opened[1].includes('20270221%2F20270222'));
    cmd.querySelector('.gw-cal-list').remove(); st.remove();
  }
  // 收件人群組：設定頁填好 → 儲存 → 開著的轉寄視窗出現按鈕 → 帶入收件人
  {
    let db = {};
    let tabs = [];
    const folder = { now: null, set: 0, pick: null };
    const listeners = [];
    const page = async () => {
      const o = new JSDOM(fs.readFileSync(`${EXT}/options.html`, 'utf8').replace(/<script.*?<\/script>/g, ''), { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://options.test/' }).window;
      o.chrome = { runtime: { getManifest: () => m }, tabs: { create: async (x) => { tabs.push('開 ' + x.url); return { id: 77 }; }, getCurrent: async () => ({ id: 5 }), update: async (id) => tabs.push('回 ' + id), remove: async (id) => tabs.push('關 ' + id) }, storage: { local: { get: async (key) => ({ [key]: db[key] }), set: async (x) => { db = { ...db, ...JSON.parse(JSON.stringify(x)) }; for (const f of listeners) f(Object.fromEntries(Object.keys(x).map((k) => [k, { newValue: db[k] }])), 'local'); }, remove: async (key) => { delete db[key]; } }, onChanged: { addListener: (f) => listeners.push(f) } } };
      for (const f of ['edition.js', 'sign-templates.js', 'parser.js', 'save-folder.js']) o.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
      Object.assign(o.GW_FOLDER, { get: async () => folder.now, set: async (h) => { folder.now = h; folder.set++; }, granted: async (h) => h.ok });
      o.showDirectoryPicker = async () => { if (!folder.pick) throw new o.DOMException('取消', 'AbortError'); return folder.pick; };
      for (const f of ['options.js']) o.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
      await wait(30);
      return o.document;
    };
    const type = (el, v) => { el.value = v; el.dispatchEvent(new (el.ownerDocument.defaultView.Event)('input', { bubbles: true })); };
    const press = async (d, id) => { d.getElementById(id).click(); await wait(30); };
    const msg = (d) => [d.getElementById('msg').textContent, d.getElementById('msg').className];
    const chips = () => [...cmd.querySelectorAll('.gw-grp-chip')];
    check('轉寄：沒有群組時顯示設定入口', chips().length === 1 && /還沒有常用群組/.test(chips()[0].textContent));
    cm.w.chrome.runtime.sendMessage = (x) => { cm.sent.push(x); };
    chips()[0].click();
    check('轉寄：設定入口帶到群組那一區', (cm.sent.at(-1).fix || {}).field === 'groups');
    db.gwFix = { field: 'groups', msg: '填好', ts: Date.now() };
    const d = await page();
    const cells = [...d.querySelectorAll('#groups input')];
    check('設定頁：從轉寄過來時，直接準備好一列群組', cells.length === 2 && d.activeElement === cells[0]);
    type(cells[0], '虛構導師群');
    check('設定頁：改過還沒存會提醒', msg(d).join() === '有修改，還沒有儲存,warn', msg(d).join());
    await press(d, 'save');
    check('設定頁：只填一半時不存，並指出是哪一格', !db.gwConfig && msg(d)[1] === 'err' && d.activeElement === cells[1] && cells[1].classList.contains('bad'), msg(d).join());
    type(cells[1], 'a@chc.edu.tw b');
    await press(d, 'save');
    check('設定頁：信箱格式不對時不存', !db.gwConfig && /信箱格式不對/.test(msg(d)[0]), msg(d).join());
    type(cells[1], Array(40).fill('teacher@chc.edu.tw').join(','));
    await press(d, 'save');
    check('設定頁：信箱太多時不存，不會默默截斷', !db.gwConfig && /分成兩組/.test(msg(d)[0]), msg(d).join());
    type(cells[1], 'a@chc.edu.tw；b@chc.edu.tw');
    await press(d, 'add-class');
    type(d.querySelector('#classes input'), '十四');
    await press(d, 'save');
    check('設定頁：檔號沒填好時不存，跳到那一格', !db.gwConfig && d.activeElement === d.querySelector('#classes input') && /分類號/.test(msg(d)[0]), msg(d).join());
    type(d.querySelector('#classes input'), '1499');
    await press(d, 'save');
    const saved = db.gwConfig || {};
    check('設定頁：預設發在雲端學務系統，不用填校網網址', saved.postSite === 'cloudschool' && d.getElementById('school-row').hidden, JSON.stringify(saved.postSite));
    check('設定頁：存好群組並說明存了幾組', JSON.stringify(saved.emailGroups) === '[{"name":"虛構導師群","to":"a@chc.edu.tw, b@chc.edu.tw"}]' && /轉寄群組 1 組/.test(msg(d)[0]), msg(d).join());
    const so = d.getElementById('save-on-post');
    const first = so.checked && saved.saveOnPost === true;
    so.click();
    await press(d, 'save');
    const offCfg = db.gwConfig.saveOnPost;
    const again = (await page()).getElementById('save-on-post').checked;
    check('設定頁：「同時存一份到電腦」預設打開，關掉後記得住', first && offCfg === false && again === false, JSON.stringify([first, offCfg, again]));
    const sw = ['auto-send', 'one-click-archive'];
    const on = sw.map((id) => d.getElementById(id).checked).join() + [saved.autoSend, saved.oneClickArchive].join();
    const kept = [];
    for (const id of sw) { // 一次關一個，確認沒有接錯
      d.getElementById(id).click();
      await press(d, 'save');
      const d4 = await page();
      kept.push([db.gwConfig.autoSend, db.gwConfig.oneClickArchive, ...sw.map((x) => d4.getElementById(x).checked)].join());
      d.getElementById(id).click();
      await press(d, 'save');
    }
    check('設定頁：「自動傳送」「一鍵歸檔」預設打開，各自關掉後記得住', on === 'true,truetrue,true' && kept.join('|') === 'false,true,false,true|true,false,true,false', JSON.stringify([on, kept]));
    const d3 = await page();
    const site = d3.getElementById('post-site');
    site.value = 'school';
    site.dispatchEvent(new d3.defaultView.Event('change', { bubbles: true }));
    const urlBox = d3.getElementById('school-url');
    await press(d3, 'save');
    const blocked = db.gwConfig.postSite === 'cloudschool' && !d3.getElementById('school-row').hidden && d3.activeElement === urlBox;
    await press(d3, 'school-kind-grab');
    const noUrl = tabs.length === 0 && d3.activeElement === urlBox;
    type(urlBox, 'https://example.chc.edu.tw/posts');
    const store3 = d3.defaultView.chrome.storage.local;
    const opts = (id) => [...d3.getElementById(id).options].map((x) => x.value).join();
    await press(d3, 'school-kind-grab');
    const asked = { ...db.gwPostGrab };
    await store3.set({ gwPostKinds: { [asked.origin]: ['一般公告', '教務處'] } });
    await store3.set({ gwPostGrab: { origin: asked.origin, done: Date.now() } });
    await wait(30);
    check('設定頁：抓類別打開該校的新增公告，抓完回到設定頁並關掉那個分頁', noUrl && asked.origin === 'https://example.chc.edu.tw' && tabs.join() === '開 https://example.chc.edu.tw/posts/create,回 5,關 77' && opts('school-kind') === ',一般公告,教務處' && /抓到 2 個類別/.test(msg(d3)[0]) && d3.activeElement === d3.getElementById('school-kind'), JSON.stringify([noUrl, asked, tabs, opts('school-kind'), msg(d3)]));
    tabs = [];
    await press(d3, 'cloud-pick');
    const before = d3.getElementById('cloud-school').textContent;
    await store3.set({ gwPostSchool: { 'https://cloudschool.chc.edu.tw': '虛構縣示範國民小學' } });
    check('設定頁：可以打開雲端學務系統選學校，並顯示登入的是哪一校', tabs.join() === '開 https://cloudschool.chc.edu.tw/list-school' && before === '您登入的學校' && d3.getElementById('cloud-school').textContent === '虛構縣示範國民小學', JSON.stringify([tabs, before]));
    tabs = [];
    await press(d3, 'post-kind-grab');
    await store3.set({ gwPostGrab: { origin: 'https://example.chc.edu.tw', done: Date.now() } });
    const other = tabs.join();
    await store3.set({ gwPostKinds: { ...db.gwPostKinds, 'https://cloudschool.chc.edu.tw': ['不分類', '活動訊息'] }, gwPostGrab: { origin: 'https://cloudschool.chc.edu.tw', done: Date.now() } });
    await wait(30);
    check('設定頁：雲端學務系統的類別分開抓，不影響另一邊', other === '開 https://cloudschool.chc.edu.tw/open-news/open-news-news/index' && tabs.length === 3 && opts('post-kind') === ',不分類,活動訊息' && opts('school-kind') === ',一般公告,教務處', JSON.stringify([other, tabs]));
    type(d3.getElementById('school-kind'), '教務處');
    type(d3.getElementById('post-kind'), '活動訊息');
    d3.getElementById('post-inside').value = '內部';
    await press(d3, 'save');
    check('設定頁：選校網自帶公告時要填對網址才存', blocked && db.gwConfig.postSite === 'school' && db.gwConfig.schoolUrl === 'https://example.chc.edu.tw' && urlBox.value === 'https://example.chc.edu.tw', JSON.stringify([blocked, db.gwConfig.schoolUrl, msg(d3)]));
    check('設定頁：兩種校網的預設類別分開存', db.gwConfig.schoolKind === '教務處' && db.gwConfig.postKind === '活動訊息' && db.gwConfig.postInside === '內部' && d3.getElementById('cloud-row').hidden, JSON.stringify(db.gwConfig));
    {
      const f = await page();
      const name = () => f.getElementById('folder-name').textContent;
      const start = name();
      await press(f, 'folder-pick');
      const cancelled = name() === '下載／公文' && msg(f)[0] === '';
      folder.pick = { name: '虛構公文', ok: true, requestPermission: async () => 'granted' };
      await press(f, 'folder-pick');
      const waiting = folder.set === 0 && name() === '虛構公文' && msg(f)[1] === 'warn';
      await press(f, 'save');
      check('設定頁：選了資料夾，按儲存才生效；取消不會改', start === '下載／公文' && cancelled && waiting && folder.now === folder.pick && folder.set === 1, JSON.stringify([start, cancelled, waiting, folder.set]));
      folder.pick.ok = false;
      const f2 = await page();
      const need = !f2.getElementById('folder-allow').hidden && /每次造訪時允許/.test(f2.getElementById('folder-note').textContent);
      folder.pick.requestPermission = async () => { folder.pick.ok = true; return 'granted'; };
      await press(f2, 'folder-allow');
      check('設定頁：資料夾還沒授權時提醒，按「允許寫入」後消失', need && f2.getElementById('folder-allow').hidden);
      await press(f2, 'folder-reset');
      await press(f2, 'save');
      check('設定頁：可以改回「下載」', folder.now === null && f2.getElementById('folder-name').textContent === '下載／公文' && f2.getElementById('folder-reset').hidden);
      const fmt = f2.getElementById('save-folder-format');
      const was = f2.getElementById('folder-sample').textContent;
      fmt.value = 'date_title';
      fmt.dispatchEvent(new f2.defaultView.Event('change', { bubbles: true }));
      check('設定頁：資料夾名稱的範例跟著選項變', /115年12月／1150000457_/.test(was) && /115年12月／1151215_/.test(f2.getElementById('folder-sample').textContent), was);
      const eg = () => ['folder-sample', 'main-sample', 'att-sample'].map((id) => f2.getElementById(id).textContent);
      const flip = (id) => { const x = f2.getElementById(id); x.checked = !x.checked; x.dispatchEvent(new f2.defaultView.Event('change', { bubbles: true })); return eg(); };
      const [e0, e1, e2] = [eg(), flip('include-docno-main'), flip('append-file-type')];
      check('設定頁：存檔名稱範例即時跟著每個選項變', e0[0].startsWith('下載／公文／115年12月／') && !/^1151215/.test(e0[1]) && /^1151215函-.*（公文）\.pdf$/.test(e1[1]) && e1[2] === '虛構閱讀推廣研習實施計畫.pdf' && /\(PDF\)\.pdf$/.test(e2[1]) && e2[2] === '虛構閱讀推廣研習實施計畫(PDF).pdf', JSON.stringify([e0, e1, e2]));
      check('設定頁：不再出現已刪掉的說明', !/校網只是顯示|每個人能用的類別/.test(f2.body.textContent));
      const hidden = [...f2.querySelectorAll('input, select, textarea')].filter((x) => !x.getAttribute('aria-label') && !x.closest('label') && !f2.querySelector(`label[for="${x.id}"]`));
      check('設定頁：每個欄位和圖示按鈕都有名稱', !hidden.length && [...f2.querySelectorAll('button.del')].every((x) => x.getAttribute('aria-label')), hidden.map((x) => x.id).join());
      check('設定頁：左邊選單都對得到區塊', [...f2.querySelectorAll('nav a')].every((a) => f2.querySelector(a.getAttribute('href'))));
    }
    {
      const x = await page();
      const w = x.defaultView;
      const out = {};
      w.URL.createObjectURL = (b) => { out.blob = b; return 'blob:x'; };
      w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = function () { out.name = this.download; };
      const load = async (text) => { // jsdom 的檔案沒有 text()
        Object.defineProperty(x.getElementById('import-file'), 'files', { configurable: true, value: [{ size: text.length, text: async () => text }] });
        Object.defineProperty(x.getElementById('import-file'), 'value', { configurable: true, writable: true, value: '' });
        x.getElementById('import-file').dispatchEvent(new w.Event('change', { bubbles: true }));
        await wait(30);
      };
      const read = (b) => new Promise((ok) => { const r = new w.FileReader(); r.onload = () => ok(r.result); r.readAsText(b); });
      const before = JSON.parse(JSON.stringify(db.gwConfig));
      type(x.getElementById('post-prefix'), '轉知-');
      await press(x, 'export');
      const held = !out.blob && msg(x)[1] === 'err';
      type(x.getElementById('post-prefix'), '');
      await press(x, 'save');
      await press(x, 'export');
      const text = await read(out.blob);
      check('設定頁：匯出設定，有修改沒存時先提醒', held && /^公文小幫手設定_\d{8}\.json$/.test(out.name) && /虛構導師群/.test(text) && /1499/.test(text) && !/gwPost|archive[A-Z]|docNo/.test(text), text.slice(0, 200));
      const empty = db.gwConfig;
      const same = JSON.stringify(db.gwConfig);
      for (const bad of ['不是 JSON', '{"kind":"別的檔案","settings":{"postPrefix":"壞"}}', 'null']) {
        await load(bad);
        check('設定頁：不是設定檔時不改設定 ' + bad.slice(0, 8), msg(x)[1] === 'err' && x.getElementById('post-prefix').value === '' && JSON.stringify(db.gwConfig) === same, msg(x).join());
      }
      // 換一台電腦：空的設定頁匯入後按儲存，要和原本一樣
      db = {};
      const y = await page();
      const yw = y.defaultView;
      const loadY = async (t) => {
        Object.defineProperty(y.getElementById('import-file'), 'files', { configurable: true, value: [{ size: t.length, text: async () => t }] });
        Object.defineProperty(y.getElementById('import-file'), 'value', { configurable: true, writable: true, value: '' });
        y.getElementById('import-file').dispatchEvent(new yw.Event('change', { bubbles: true }));
        await wait(30);
      };
      await loadY(text);
      const wait4save = !db.gwConfig && msg(y)[1] === 'warn';
      await press(y, 'save');
      const norm = (c) => JSON.stringify(Object.keys(JSON.parse(text).settings).sort().map((k) => [k, k === 'reviewTemplates' ? c[k].co : c[k]]));
      check('設定頁：匯入後按儲存才生效，內容和匯出時相同', wait4save && !!db.gwConfig && norm(db.gwConfig) === norm(empty), `${JSON.stringify(db.gwConfig)}\n${JSON.stringify(empty)}`);
      const evil = JSON.stringify({ kind: 'gongwen-changhua-settings', settings: { postPrefix: 5, evil: 1, uiButtons: { post: 'x', batch: true }, classes: [null, { cls: '12', name: '<img src=x onerror=alert(1)>', caseNo: '01' }], templates: '壞', signAutoSend: true } });
      await loadY(evil);
      await press(y, 'save');
      const c = db.gwConfig;
      check('設定頁：匯入時不收不認得或格式不對的欄位', c.evil === undefined && c.signAutoSend === undefined && c.uiButtons.batch === undefined && c.uiButtons.post === true && c.postPrefix === '' && c.classes.length === 1 && !y.querySelector('#classes img'), JSON.stringify(c));
      db = { ...db, gwConfig: before, gwPostKinds: { 'https://example.chc.edu.tw': ['一般公告', '教務處'], 'https://cloudschool.chc.edu.tw': ['不分類', '活動訊息'] } };
    }
    const d2 = await page();
    check('設定頁：重新打開時預設類別還在', d2.getElementById('school-kind').value === '教務處' && d2.getElementById('post-kind').value === '活動訊息' && d2.getElementById('post-inside').value === '內部');
    await d2.defaultView.chrome.storage.local.set({ gwPostKinds: { 'https://example.chc.edu.tw': ['一般公告'] } });
    check('設定頁：校網上已經沒有的類別會標示，不會默默改掉', d2.getElementById('school-kind').value === '教務處' && /校網上沒有/.test(d2.getElementById('school-kind').selectedOptions[0].text));
    check('設定頁：重新打開時群組還在', [...d2.querySelectorAll('#groups input')].map((i) => i.value).join('|') === '虛構導師群|a@chc.edu.tw, b@chc.edu.tw');
    cm.w.GW_APPLY_CONFIG(saved);
    cm.w.dispatchEvent(new cm.w.Event('gw-config-changed'));
    check('轉寄：存好後開著的視窗馬上出現群組', chips().map((c) => c.textContent).join() === '＋ 虛構導師群');
    chips()[0].click();
    check('轉寄：按群組帶入收件人', cmd.querySelector('#gw-em-to').value === 'a@chc.edu.tw, b@chc.edu.tw');
  }
  {
  // Gmail 草稿頁（結構是 2026-12-28 實際查看，內容虛構）
  const gsrc = fs.readFileSync(`${EXT}/gmail-attach.js`, 'utf8');
  const fast = '\n;globalThis.__put = gwPutFilesInDraft; globalThis.__attach = gwGmailAttach;';
  const draftPage = (su, box, takes = true) => {
    const g = new JSDOM(`<input name="subjectbox" value="${box}"><div role="button" id="send">傳送</div><input type="file" name="Filedata" multiple>`, { runScripts: 'outside-only', url: `https://mail.google.com/mail/u/0/?fs=1&su=${encodeURIComponent(su)}&tf=cm` }).window;
    const st = { got: [], sent: 0 };
    g.setTimeout = (f) => setTimeout(f, 0); // 不用真的等
    g.DataTransfer = class { constructor() { this.files = []; this.items = { add: (f) => this.files.push(f) }; } };
    const inp = g.document.querySelector('[name=Filedata]');
    let val = [];
    Object.defineProperty(inp, 'files', { get: () => val, set: (v) => { val = v; } });
    Object.defineProperty(inp, 'value', { get: () => '', set: () => { val = []; } });
    inp.addEventListener('change', () => {
      if (!takes) return;
      st.got = val.map((f) => [f.name, f.size]);
      inp.replaceWith(inp.cloneNode());
      for (const f of val) g.document.body.insertAdjacentHTML('beforeend', `<a><div>${f.name}</div></a>`);
    });
    g.document.getElementById('send').addEventListener('click', () => { st.sent++; });
    g.eval(gsrc + fast);
    return { g, st };
  };
  const two = [{ name: '虛構 計畫.pdf', type: 'application/pdf', b64: 'JVBERg==' }, { name: '虛構名冊.xlsx', type: '', b64: 'JVBERg==' }];
  const good = draftPage('虛構研習', '虛構研習');
  const pr1 = await good.g.__put('虛構研習', two);
  check('Gmail：附件放進草稿，不按傳送', pr1.ok && pr1.listed === 2 && JSON.stringify(good.st.got) === '[["虛構 計畫.pdf",4],["虛構名冊.xlsx",4]]' && good.st.sent === 0, JSON.stringify([pr1, good.st]));
  const other = draftPage('別的信', '別的信');
  const pr2 = await other.g.__put('虛構研習', two);
  const changed = draftPage('虛構研習', '別的信');
  const pr3 = await changed.g.__put('虛構研習', two);
  check('Gmail：主旨不符的草稿不會放附件', !pr2.ok && !pr3.ok && !other.st.got.length && !changed.st.got.length, JSON.stringify([pr2, pr3]));
  const deaf = await draftPage('虛構研習', '虛構研習', false).g.__put('虛構研習', two);
  check('Gmail：沒有收下附件時回報失敗', !deaf.ok, JSON.stringify(deaf));

  // 背景程式：只對自己開的分頁執行
  const bgw = new JSDOM('', { runScripts: 'outside-only' }).window;
  const log = { opened: [], ran: [] };
  let state = ['loading', 'complete'];
  let where = 'https://mail.google.com/mail/u/0/?fs=1&tf=cm';
  bgw.setTimeout = (f) => setTimeout(f, 0);
  bgw.chrome = {
    tabs: { create: async (o) => { log.opened.push(o.url); return { id: 42 }; }, get: async () => ({ status: state.length > 1 ? state.shift() : state[0], url: where }) },
    scripting: { executeScript: async (o) => { log.ran.push([o.target.tabId, o.args[1].length]); return [{ result: { ok: true, listed: o.args[1].length } }]; } },
  };
  bgw.eval(gsrc + fast);
  const from = { url: 'https://gdms.chcg.gov.tw/USER/USER_LIST_WORK.aspx' };
  const req = { url: 'https://mail.google.com/mail/?view=cm&fs=1&su=x', subject: 'x', files: two };
  const a1 = await bgw.__attach(req, from);
  check('背景程式：等草稿載入後，只在自己開的分頁放附件', a1.ok && a1.opened && JSON.stringify(log.ran) === '[[42,2]]', JSON.stringify([a1, log]));
  const a2 = await bgw.__attach(req, { url: 'https://example.com/' });
  const a3 = await bgw.__attach({ ...req, url: 'https://example.com/?view=cm' }, from);
  check('背景程式：來源或網址不對就不開分頁', !a2.ok && !a3.ok && log.opened.length === 1);
  where = 'https://accounts.google.com/';
  const a4 = await bgw.__attach(req, from);
  const a5 = await bgw.__attach({ ...req, files: [{ name: 'big.pdf', b64: 'A'.repeat(34 * 1024 * 1024) }] }, from);
  check('背景程式：沒登入或附件太大時不執行程式，回報原因', !a4.ok && a4.opened && /登入/.test(a4.error) && !a5.ok && /25 MB/.test(a5.error) && log.ran.length === 1, JSON.stringify([a4, a5]));
  }
  // 背景程式：存完才打開資料夾
  const bg = new JSDOM('', { runScripts: 'outside-only' }).window;
  const dl = { got: [], shown: [], asked: 0 };
  const ev = { addListener() {} };
  bg.importScripts = () => {};
  bg.chrome = { downloads: { download: async (o) => dl.got.push(o.filename), search: async ({ id }) => [{ id, state: (dl.asked += 1) > 1 ? 'complete' : 'in_progress' }], show: (id) => dl.shown.push([id, dl.asked]) }, runtime: { onInstalled: ev, onMessage: ev }, action: { onClicked: ev }, storage: { local: {} } };
  bg.eval(fs.readFileSync(`${EXT}/save-folder.js`, 'utf8') + ';GW_FOLDER.get = async () => null;');
  bg.eval(fs.readFileSync(`${EXT}/background.js`, 'utf8') + '\n;globalThis.__save = saveEmailFiles;');
  const sv = await bg.__save({ subject: '虛構研習', reveal: true, files: [{ name: 'a.pdf', b64: 'JVBERg==' }, { name: 'b.pdf', b64: 'JVBERg==' }] });
  check('背景程式：附件存完才打開資料夾', sv.ok && sv.saved === 2 && sv.shown && dl.got.length === 2 && JSON.stringify(dl.shown) === '[[2,2]]', JSON.stringify([sv, dl]));
  bg.eval(fs.readFileSync(`${EXT}/edition.js`, 'utf8'));
  const go = { set: {}, tabs: [] };
  bg.chrome.storage.local = { get: async () => ({ gwConfig: { saveOnPost: false } }), set: async (o) => Object.assign(go.set, o) };
  bg.chrome.tabs = { create: async (o) => go.tabs.push(o.url) };
  bg.eval(fs.readFileSync(`${EXT}/background.js`, 'utf8') + '\n;dbDo = async () => {};globalThis.__hand = handleHandoff;');
  const hd = await bg.__hand({ action: 'post', meta: {}, files: [{ name: 'a.pdf', b64: 'JVBERg==' }] });
  check('背景程式：送校網只打開雲端學務系統的訊息管理', hd.ok && !!go.set.pendingHandoff && go.tabs.join() === 'https://cloudschool.chc.edu.tw/open-news/open-news-news/index#gongwen-handoff', JSON.stringify([hd, go]));
  const to = async (schoolUrl) => { go.tabs = []; bg.chrome.storage.local.get = async () => ({ gwConfig: { saveOnPost: false, postSite: 'school', schoolUrl } }); try { await bg.__hand({ action: 'post', meta: {}, files: [{ name: 'a.pdf', b64: 'JVBERg==' }] }); } catch (e) { return e.message; } return go.tabs.join(); };
  check('背景程式：校網自帶公告打開該校的新增公告，沒填網址就不開', await to('https://example.chc.edu.tw/posts') === 'https://example.chc.edu.tw/posts/create#gongwen-handoff' && /我的設定/.test(await to('')) && go.tabs.length === 0, await to(''));
  check('校網網址只收彰化的學校網站', ['example.chc.edu.tw', 'http://example.chc.edu.tw/posts/1', ' https://EXAMPLE.chc.edu.tw/ '].every((u) => bg.gwSchoolOrigin(u) === 'https://example.chc.edu.tw') && ['', undefined, 'https://example.com', 'https://example.chc.edu.tw.example.com', 'https://cloudschool.chc.edu.tw', 'https://example.com/example.chc.edu.tw'].every((u) => bg.gwSchoolOrigin(u) === ''));
  check('導覽條只出現在外層清單', !!cmd.getElementById('gw-odis-guide') && !cf.w.document.getElementById('gw-odis-guide'));
  const un = list('USER_LIST_WORK_Sign.aspx', '');
  await wait(150);
  check('未簽收清單沒有簽辦、會辦、歸檔', !un.w.document.querySelector('.gw-btn.sign, .gw-btn.archive'));
  // 使用者 2026-12-28 要求：顯示名稱一律「送校網」
  const OLD = '送' + '公告';
  const left = fs.readdirSync(EXT).filter((f) => /\.(js|html|json)$/.test(f) && fs.readFileSync(`${EXT}/${f}`, 'utf8').includes(OLD));
  check('整個外掛沒有殘留舊名稱，一律顯示「送校網」', left.length === 0, left.join());
  // 範例一律用虛構學校：公開的檔案裡只能出現兩個全縣共用的系統
  const shared = ['cloudschool', 'newboe'];
  const real = [EXT, 'changhua'].flatMap((dir) => fs.readdirSync(dir).filter((f) => /\.(js|html|json|md)$/.test(f)).flatMap((f) => [...fs.readFileSync(`${dir}/${f}`, 'utf8').matchAll(/([a-z0-9-]+)\.chc\.edu\.tw/gi)].filter((x) => !shared.includes(x[1].toLowerCase())).map((x) => `${f}:${x[0]}`)));
  check('說明與程式裡沒有真實學校的網址', real.length === 0, real.join());
  // 教育處公告簽收：編號下方的三個按鈕
  {
    const p0 = await boe();
    const labels = p0.cells.map((c) => [...c.querySelectorAll('.gw-btn:not(.more)')].map((b) => b.textContent).join());
    check('公告簽收：每一則的編號下方都有三個按鈕，已簽收的也有，簽收欄不變', labels.join('|') === Array(2).fill('送校網,存檔,轉寄').join('|') && !p0.d.querySelector('td[data-th="簽收"] .gw-boe, .gw-btn.more') && p0.cells[0].lastElementChild.className === 'gw-boe' && p0.d.querySelectorAll('.gw-boe').length === 2, labels.join('|'));
    check('公告簽收：沒有出現公文清單的工具列，也還沒讀取任何公告', !p0.d.querySelector('.gw-toggle, .gw-stat-pill, .gw-batch-bar') && p0.log.urls.length === 0 && p0.log.sent.every((x) => x.type !== 'GW_HANDOFF'), JSON.stringify(p0.log));

    const p1 = await boe('post');
    const h = p1.log.sent.find((x) => x.type === 'GW_HANDOFF');
    check('公告簽收：送校網只用 GET 讀公告與本站附件，不按簽收', !!h && h.action === 'post' && p1.log.signed === 0 && p1.log.urls.length === 5 && p1.log.urls.every((u) => /^https:\/\/newboe\.chc\.edu\.tw\/(posts_show|posts_print|download|storage)\/\S+ GET$/.test(u)), JSON.stringify([p1.log.urls, p1.msg]));
    const g = h.meta.g;
    check('公告簽收：編號、主旨、日期、速別讀對', h.meta.docNo === '99999' && g.subject === '檢送「虛構研習」實施計畫1份，請查照。' && g.date === '115年12月25日' && g.speed === '最速件' && h.meta.date === '115/12/25', JSON.stringify(h.meta));
    check('公告簽收：內文逐段整理，注音ㄧ改成一，清單補上號碼', JSON.stringify(g.paragraphs.說明.map((x) => x.text)) === JSON.stringify(['一、活動日期：116年1月6日。', '二、報名至115年12月30日止：', '1. 網路報名', '2. 現場報名', '(1)帶身分證', '壞連結報名網頁']), JSON.stringify(g.paragraphs));
    check('公告簽收：公告內容去掉樣式、圖片、程式與危險連結，保留清單與相關連結', !/style|onclick|script|<img|bad\(/i.test(h.meta.html) && /<ol><li>網路報名/.test(h.meta.html) && /example\.com\/a\?x=1&amp;y=2/.test(h.meta.html) && /相關連結：<\/p><ul><li><a href="https:\/\/forms\.gle\/abc"/.test(h.meta.html), h.meta.html);
    check('公告簽收：公告內容不帶發佈人姓名電話', !/王小明|04-0000000/.test(h.meta.html + JSON.stringify(g)));
    check('公告簽收：附件、照片檔名正確，另附公告內容 PDF', h.files.map((f) => f.name).join() === '實施計畫.pdf,來文.pdf,海報.png,虛構研習（公告內容）.pdf' || (h.files.length === 4 && h.files.slice(0, 3).map((f) => f.name).join() === '實施計畫.pdf,來文.pdf,海報.png' && /（公告內容）\.pdf$/.test(h.files[3].name)), h.files.map((f) => f.name).join());
    const pdf = Buffer.from(h.files[3].b64, 'base64').toString('latin1');
    const drawn = p1.log.drawn.map((x) => x.t).join('');
    check('公告簽收：存檔的 PDF 用網站「列印公告」頁的內容與字型，清單號碼不漏', p1.log.urls.some((u) => u.includes('/posts_print/1 ')) && ['彰化縣政府教育處 行政公告', '承辦人：測試科 / 王小明', '受文者： 彰化虛構國小', '主旨：', '一、活動日期：116年1月6日。', '網路報名', '1.', '2.'].every((x) => drawn.includes(x)) && !/window/.test(drawn) && /cwTeXKai/.test(p1.log.drawn[0].font), drawn);
    check('公告簽收：列印頁放在看不見的框架，不執行程式、不跳出列印，用完移除', p1.log.frame === 'allow-same-origin|hidden|718px' && !p1.d.querySelector('iframe'), p1.log.frame);
    const xref = Number(pdf.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
    const offs = pdf.slice(xref).match(/\d{10} 00000 n /g).map(Number.parseFloat);
    check('公告簽收：PDF 結構正確，網址可以點', h.files[3].type === 'application/pdf' && pdf.startsWith('%PDF-1.4') && pdf.slice(xref, xref + 4) === 'xref' && offs.length === 6 && offs.every((o, k) => pdf.startsWith(`${k + 1} 0 obj`, o)) && pdf.includes('/URI (https://forms.gle/abc)') && pdf.includes('/URI (https://example.com/a?x=1&y=2)'), JSON.stringify([xref, offs]));
    const many = Array.from({ length: 100 }, (_, k) => `第${k + 1}段虛構說明`);
    const pl = await boe('save', { print: PRINT.replace('一、活動日期', many.join('<br>') + `<table><tr><td style="border:1px solid #000">格子</td></tr></table>一、活動日期`) });
    const dr = pl.log.drawn;
    const ys = dr.filter((x) => /^第\d+段/.test(x.t));
    check('公告簽收：長公告會換頁，不超出頁面、不重複、不漏段落，表格有框線', pl.log.pages === 3 && dr.every((x) => x.y > 38 && x.y < 1123 - 38) && ys.map((x) => x.t).join() === many.join() && ys[99].page === 3 && pl.log.lines >= 4, JSON.stringify([pl.log.pages, pl.log.lines, pl.msg, ys.length, dr.filter((x) => x.y <= 38 || x.y >= 1085).slice(0, 3)]));

    const handoff = { ok: true, meta: h.meta, files: h.files };
    const s1 = await school({ handoff });
    check('公告簽收→校網自帶公告：標題、內容、附件填好，來文和公告內容 PDF 不放', /^(?!轉知).*虛構研習/.test(s1.d.getElementById('title').value) && s1.log.content.includes('網路報名') && s1.names.some((x) => /實施計畫/.test(x)) && !s1.names.some((x) => /來文|公告內容/.test(x)) && s1.buttons.some((x) => /公文本文/.test(x)) && s1.log.clicks.length === 0, JSON.stringify([s1.d.getElementById('title').value, s1.names, s1.buttons, s1.log.content, s1.text]));
    const plain = { ok: true, meta: h.meta, files: h.files.filter((f) => !f.main) };
    const s2 = await school({ handoff: plain });
    check('公告簽收→校網自帶公告：沒有來文就沒有「加上公文本文」按鈕', s2.names.length > 0 && !s2.buttons.some((x) => /公文本文/.test(x)), s2.buttons.join());
    const only = { ok: true, meta: h.meta, files: h.files.filter((f) => f.body) };
    const s3 = await school({ handoff: only });
    check('公告簽收→校網自帶公告：沒有附件的公告也能填', s3.log.content.includes('網路報名') && s3.names.length === 0 && !/undefined|null|✗/.test(s3.text), s3.text);

    const n9 = await news({ handoff });
    check('公告簽收→雲端學務系統：標題、內容、附件填好，不收的格式與來文不放，沒有按儲存', /^(?!轉知).*虛構研習/.test(n9.d.getElementById('title').value) && n9.log.content.includes('網路報名') && n9.log.files.some((x) => /實施計畫/.test(x)) && !n9.log.files.some((x) => /來文|公告內容/.test(x)) && n9.log.clicks.length === 0, JSON.stringify([n9.log, n9.text]));
    // 真的背景程式：存檔、轉寄
    const b = new JSDOM('', { runScripts: 'outside-only' }).window;
    const got = [];
    const e0 = { addListener() {} };
    b.importScripts = () => {};
    b.chrome = { downloads: { download: async (o) => got.push(o.filename) }, storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: e0 }, runtime: { onInstalled: e0, onMessage: e0, onStartup: e0 }, action: { onClicked: e0 }, tabs: { onUpdated: e0, onRemoved: e0 } };
    b.eval(fs.readFileSync(`${EXT}/save-folder.js`, 'utf8') + ';GW_FOLDER.get = async () => null;');
    for (const f of ['edition.js', 'calendar.js', 'parser.js']) b.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
    b.eval(fs.readFileSync(`${EXT}/background.js`, 'utf8') + '\n;dbDo = async () => {}; globalThis.__hand2 = handleHandoff; globalThis.__mail2 = prepareEmail;');
    const sv2 = await b.__hand2({ action: 'save', meta: h.meta, files: h.files });
    check('公告簽收→存檔：附件用原檔名，連同公告內容存到編號與標題的資料夾', sv2.saved === 4 && got.every((x) => x.startsWith('公文/115年12月/99999_')) && got.some((x) => x.endsWith('/實施計畫.pdf')) && got.some((x) => x.endsWith('（公告內容）.pdf')), got.join());
    // 自己選的資料夾：假的資料夾，介面和瀏覽器的一樣
    {
      const err = (name) => Object.assign(new Error(name), { name });
      const mk = (name) => ({ name, dirs: {}, files: {},
        async getDirectoryHandle(n) { if (this.gone) throw err('NotFoundError'); return (this.dirs[n] ||= mk(n)); },
        async getFileHandle(n, o) { if (/\.lnk$/.test(n)) throw err('TypeError'); if (!(n in this.files) && !(o && o.create)) throw err('NotFoundError'); this.files[n] ??= 0; return { createWritable: async () => ({ write: async (x) => { this.files[n] = x.length; }, close: async () => {}, abort: async () => {} }) }; } });
      const tree = (d, p = '') => [...Object.keys(d.files).map((n) => p + n), ...Object.entries(d.dirs).flatMap(([n, x]) => tree(x, `${p}${n}/`))];
      let ok = true;
      const jobs = [];
      const opened = [];
      let root = mk('虛構公文');
      Object.assign(b.GW_FOLDER, { get: async () => root, granted: async () => ok, addJob: async (j) => jobs.push(j) });
      b.crypto.randomUUID ||= () => 'j1';
      b.chrome.tabs.query = async () => [{ id: 9 }];
      b.chrome.tabs.create = async (o) => opened.push(o.url);
      const save = (action, files = h.files) => b.__hand2({ action, meta: h.meta, files });
      got.length = 0;
      const a = await save('save');
      const t = tree(root);
      check('自選資料夾：檔案寫進選的資料夾，不多一層「公文」，也不再存到下載', a.saved === 4 && a.where === '虛構公文／115年12月' && !got.length && t.length === 4 && t.every((x) => x.startsWith('115年12月/99999_')), JSON.stringify([a, t, got]));
      await save('save');
      check('自選資料夾：同一件再存一次會蓋掉，不會變兩份', tree(root).length === 4);
      const m1 = await b.GW_FOLDER.store('公文轉寄/虛構', [{ name: 'a.pdf', b64: 'JVBERg==' }, { name: 'a.pdf', b64: 'JVBERg==' }], true);
      check('自選資料夾：轉寄附件同名時加編號', m1.saved === 2 && tree(root).filter((x) => x.startsWith('公文轉寄/')).join() === '公文轉寄/虛構/a.pdf,公文轉寄/虛構/a(2).pdf', tree(root).join());
      const bad = await save('save', [...h.files.slice(0, 1), { name: '捷徑.lnk', b64: 'JVBERg==' }]).catch((e) => e.message);
      check('自選資料夾：Chrome 不讓存的檔案說清楚是哪一個，其他照存', /捷徑/.test(bad) && /其他 1 個已存好/.test(bad), JSON.stringify(bad));
      ok = false;
      const w = await save('save');
      check('自選資料夾：還沒授權時不寫檔，先留著並打開「允許存檔」', w.asking && w.saved === 0 && jobs.length === 1 && jobs[0].files.length === 4 && jobs[0].sub.startsWith('115年12月/') && opened.join() === 'save.html?back=9', JSON.stringify([w, opened]));
      ok = true;
      root = Object.assign(mk('虛構隨身碟'), { gone: true });
      const gone = await save('save').catch((e) => e.message);
      opened.length = 0;
      const post = await save('post').catch((e) => ({ error: e.message }));
      check('自選資料夾：資料夾不見時說明原因；送校網照樣打開公告頁', /找不到「虛構隨身碟」/.test(gone) && post.ok && /找不到/.test(post.saveError) && opened.some((u) => u.includes('#gongwen-handoff')), JSON.stringify([gone, post, opened]));
      b.GW_FOLDER.get = async () => null;
    }
    const p2 = await boe('email', { reply: (msg) => (msg.type === 'GW_PREPARE_EMAIL' ? b.__mail2(msg) : { ok: true }) });
    const modal = p2.d.getElementById('gw-email-modal');
    const atts = modal ? [...modal.querySelectorAll('.gw-email-att')].map((x) => `${x.querySelector('input').checked ? 1 : 0}${x.children[1].textContent}`) : [];
    check('公告簽收→轉寄：開出轉寄視窗，附件預設勾選，來文不勾，不列公告內容 PDF', atts.length === 3 && atts[0] === '1實施計畫.pdf' && /^0來文\.pdf/.test(atts[1]) && atts[2] === '1海報.png', JSON.stringify([atts, p2.msg]));
    const body = modal ? modal.querySelector('.gw-email-preview').textContent : '';
    check('公告簽收→轉寄：信件有主旨、內文與連結，附件清單不列沒勾的來文，並抓到日期可加入日曆', body.includes('虛構研習') && body.includes('(1)帶身分證') && body.includes('https://forms.gle/abc') && body.includes('隨信附件（共 2 份）') && !body.includes('來文.pdf') && !!modal.querySelector('#gw-em-cal'), body);
    p2.d.dispatchEvent(new p2.w.KeyboardEvent('keydown', { key: 'Escape' }));
    check('公告簽收→轉寄：不需要 PDF，就不去讀列印頁', !p2.log.urls.some((u) => u.includes('posts_print')));
    check('公告簽收→轉寄：按 Esc 關閉視窗', !p2.d.getElementById('gw-email-modal'));

    const bad1 = await boe('save', { html: true });
    const bad2 = await boe('save', { big: 41 * 1048576 });
    const bad3 = await boe('save', { notice: '<p>請登入</p>' });
    const bad4 = await boe('save', { print: '<p>請登入</p>' });
    const po = await boe('post', { print: '<p>請登入</p>' });
    const poH = po.log.sent.find((y) => y.type === 'GW_HANDOFF');
    check('公告簽收：列印公告頁讀不到時，送校網照樣帶標題、內容和附件過去，並說明少存了什麼', !!poH && poH.files.map((f) => f.name).join() === '實施計畫.pdf,來文.pdf,海報.png' && !!poH.meta.html && /已帶到公告頁.*沒有存公告內容的 PDF/.test(po.msg) && !/沒有存公告內容/.test(p1.msg), JSON.stringify([po.msg, p1.msg]));
    {
      const opened = [];
      b.chrome.tabs.create = async (o) => opened.push(o.url);
      // 設定頁關掉「同時存一份到電腦」：附件照樣交給公告頁，電腦上不留檔案
      const both = [];
      for (const saveOnPost of [false, true, undefined]) {
        const x = await boe('post', { saveOnPost });
        const hh = x.log.sent.find((y) => y.type === 'GW_HANDOFF');
        got.length = 0;
        b.chrome.storage.local.get = async () => ({ gwConfig: saveOnPost === undefined ? {} : { saveOnPost } });
        const r = await b.__hand2({ action: 'post', meta: hh.meta, files: hh.files });
        const pub = await b.__hand2({ action: 'save', meta: hh.meta, files: hh.files.slice(0, 1) });
        both.push({ names: hh.files.map((f) => f.name), print: x.log.urls.some((u) => u.includes('posts_print')), saved: r.saved, ok: r.ok, files: got.length, one: pub.saved, msg: x.msg, take: hh });
      }
      b.chrome.storage.local.get = async () => ({});
      const [no, yes, unset] = both;
      const page = await school({ handoff: { ok: true, meta: no.take.meta, files: no.take.files } });
      check('送校網：關掉「同時存一份」就不下載、不讀列印公告頁，附件照樣帶到公告頁', no.ok && no.saved === 0 && !no.print && no.names.join() === '實施計畫.pdf,來文.pdf,海報.png' && page.names.some((n) => /實施計畫/.test(n)) && !/沒有存/.test(no.msg), JSON.stringify([no, page.names]));
      check('送校網：預設和打開時都會存一份；關掉也不影響「存檔」按鈕', [yes, unset].every((x) => x.saved === 4 && x.print && x.files === 5) && no.files === 1 && no.one === 1, JSON.stringify([yes, unset].map((x) => [x.saved, x.print, x.files])));
      opened.length = 0;
      got.length = 0;
      const none = await b.__hand2({ action: 'post', meta: h.meta, files: [] }).catch((e) => ({ error: e.message }));
      const wrong = await Promise.all([b.__hand2({ action: 'save', meta: h.meta, files: [] }), b.__hand2({ action: 'post', meta: {}, files: [] })].map((x) => x.then(() => '沒有擋', (e) => e.message)));
      const empty = { ok: true, meta: h.meta, files: [] };
      const [es, en, ex] = await Promise.all([school({ handoff: empty }), news({ handoff: empty }), school({ handoff: { ok: true, files: [], expired: true } })]);
      check('公告簽收：沒有附件、列印公告頁又讀不到時，兩種校網都照樣填好', none.ok && none.saved === 0 && !got.length && opened.length === 1 && [es, en].every((x) => x.log.content.includes('網路報名') && x.log.clicks.length === 0 && !/30 分鐘|沒有完成/.test(x.text)), JSON.stringify([none, opened, es.text, en.text]));
      check('公告簽收：存檔或一般公文沒有檔案時仍然擋下，過期的公文也不填', wrong.every((x) => x === '沒有收到檔案') && /30 分鐘/.test(ex.text) && ex.log.content === '', JSON.stringify([wrong, ex.text]));
    }
    check('公告簽收：登入逾時、附件太大、讀不到內容都說明原因，不送出', /重新登入/.test(bad1.msg) && /40 MB/.test(bad2.msg) && /登入/.test(bad3.msg) && /列印公告頁.*登入/.test(bad4.msg) && [bad1, bad2, bad3, bad4].every((x) => !x.log.sent.some((y) => y.type === 'GW_HANDOFF')), [bad1.msg, bad2.msg, bad3.msg, bad4.msg].join('|'));
    const shown = (x) => ['post', 'save', 'email'].filter((k) => x.w.getComputedStyle(x.cells[0].querySelector('.gw-btn.' + k)).display !== 'none').join();
    const cp = await boe(null, { compact: true });
    const cp2 = await boe(null, { compact: true, ui: { save: false } });
    check('公告簽收：公文系統開精簡模式時，三個按鈕照樣顯示；設定頁關掉的仍隱藏', cp.d.documentElement.classList.contains('gw-compact') && shown(cp) === 'post,save,email' && shown(cp2) === 'post,email', [shown(cp), shown(cp2), cp.d.documentElement.className].join('|'));
    const off = await boe(null, { ui: { save: false } });
    check('公告簽收：設定頁關掉的按鈕也會隱藏', off.d.documentElement.classList.contains('gw-hide-save') && !off.d.documentElement.classList.contains('gw-hide-post'));
  }

  // ---------- 圖示：外掛畫面上的 emoji 全部換成 Tabler Icons ----------
  {
    const EMOJI = /[\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF\u{1F000}-\u{1FAFF}]/gu;
    const src = fs.readFileSync(`${EXT}/icons.js`, 'utf8');
    const icons = (w) => [...w.querySelectorAll('svg[data-icon]')].map((x) => x.dataset.icon);
    const lost = [];
    const attr = [];
    for (const f of fs.readdirSync(EXT).filter((x) => /\.(js|html)$/.test(x) && x !== 'icons.js')) {
      fs.readFileSync(`${EXT}/${f}`, 'utf8').split('\n').forEach((l, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(l) || (f === 'parser.js' && l.includes('■'))) return;
        for (const e of l.match(EMOJI) || []) if (!src.includes(`    '${e}': [`)) lost.push(`${f}:${i + 1}${e}`);
        for (const a of l.match(/(?:title|placeholder|aria-label)\s*=\s*[`'"][^`'"]*/g) || []) if (EMOJI.test(a)) attr.push(`${f}:${i + 1}`);
        EMOJI.lastIndex = 0;
      });
    }
    check('圖示：成品用到的每個 emoji 都有對應的 Tabler 圖示', !lost.length, lost.join());
    check('圖示：提示文字和輸入框沒有 emoji（放不了圖示）', !attr.length, attr.join());
    check('圖示：每一組會畫畫面的程式都載入 icons.js，設定頁也有', m.content_scripts.every((c) => c.world === 'MAIN' || c.js[c.js.indexOf('edition.js') + 1] === 'icons.js') && fs.readFileSync(`${EXT}/options.html`, 'utf8').includes('<script src="icons.js">'));
    check('圖示：附上 Tabler Icons 的 MIT 授權全文', /MIT License/.test(src) && /Paweł Kuna/.test(src) && /WITHOUT WARRANTY/.test(src));

    const p = list('USER_LIST_WORK.aspx', '主辦');
    const d = p.w.document;
    const host = d.createElement('p');
    host.textContent = '📎 公文系統自己的字';
    d.body.append(host);
    await new Promise((r) => setTimeout(r, 50));
    const own = [...d.querySelectorAll('[class*="gw-"]:not(style), [id^="gw-"]:not(style)')];
    const left = own.filter((e) => EMOJI.test(e.textContent) | (EMOJI.lastIndex = 0));
    check('圖示：公文清單的按鈕換成圖示，畫面上沒有 emoji', !left.length && icons(d.querySelector('.gw-btns')).join() === 'world-upload,download,mail,pencil', `${left.length} ${icons(d.querySelector('.gw-btns'))}`);
    check('圖示：公文系統自己的字不動', host.textContent === '📎 公文系統自己的字' && !host.querySelector('svg'));
    const t = d.querySelector('.gw-toggle');
    const was = icons(t).join();
    t.click();
    await new Promise((r) => setTimeout(r, 20));
    check('圖示：按「隱藏」後跟著換成「顯示按鈕」的圖示', was === 'eye-off' && icons(t).join() === 'eye' && t.textContent === '顯示按鈕', `${was}→${icons(t)} ${t.textContent}`);
    const box = d.createElement('div');
    box.className = 'gw-modal';
    box.innerHTML = '<b>✉ 轉寄</b><div class="gw-email-preview">✓ 內文 📅</div><textarea>📅</textarea>';
    d.body.append(box);
    await new Promise((r) => setTimeout(r, 20));
    check('圖示：信件預覽與輸入框的內容保留原字', box.querySelector('.gw-email-preview').textContent === '✓ 內文 📅' && box.querySelector('textarea').value === '📅' && icons(box).join() === 'mail');
  }

  {
    const P = require(require('path').resolve(EXT, 'parser.js'));
    const items = ['虛構縣政府　函', '受文者：虛構國民小學', '發文字號：虛構字第1150009999號', '主旨：虛構研習，請踴躍參加。', '說明：', '一、請洽承辦人。'].map((str, i) => ({ str, x: 60, y: 780 - i * 24, w: str.length * 12, h: 12 }));
    const links = ['https://example.com/a', 'mailto:test@example.com', 'tel:0400000000'].map((url, i) => ({ url, rect: [60, 500 - i * 30, 200, 512 - i * 30] }));
    const g = P.parseGongwen({ numPages: 1, pages: [{ items, links, width: 595, height: 842 }] });
    const html = P.buildHtml(g, { links: g.links });
    check('送校網：相關連結只放網頁，不放信箱和電話', html.includes('https://example.com/a') && !/mailto:|tel:/.test(html), html);
    const F = ['387000000X_1150009999_ATTACH1.odt', '387000000X_1150009999_ATTACH2.odt'];
    const named = (t, u) => F.map((f, i) => P.renameAttachment(f, { subject: '本縣虛構補助案，請查照。', agency: '虛構縣政府', paragraphs: {}, attachmentMap: P.parseAttachmentMap(t) }, { total: 2, order: i + 1, usedNames: u })).join();
    const two = [`虛構概算表（共2個電子檔） (${F.join('、')})`, `附件：虛構概算表(共 2 份)（${F.join('、 ')}）`, `虛構概算表 (${F.join('、')})`].map((t) => named(t));
    check('附件檔名：一個名稱對多個檔案時，依序加 _1、_2', two.every((x) => x === '虛構概算表_1.odt,虛構概算表_2.odt'), JSON.stringify(two));
    const each = named(`虛構計畫（草案） (${F[0]})、虛構表 (${F[1]})`);
    check('附件檔名：各自有名稱的照舊', each.endsWith('虛構表.odt') && !/_[12]\.odt/.test(each) && named(`虛構計畫 (${F[0]})、虛構表 (${F[1]})`) === '虛構計畫.odt,虛構表.odt', each);
    const t0 = Date.now();
    for (const tail of ['', ')', ' 沒有結尾', '）、']) P.parseAttachmentMap('虛構表 (' + 'a.pdf、'.repeat(26) + tail);
    check('附件檔名：附件很多、括號不完整時也不會卡住', Date.now() - t0 < 1000, `${Date.now() - t0}ms`);
    const none = [named(''), named('', new Set()), named(`（共2個電子檔） (${F.join('、')})`)];
    check('附件檔名：讀不出名稱時寫「附件1」「附件2」，不亂猜', none.every((x) => /^[^,]+_附件1\.odt,[^,]+_附件2\.odt$/.test(x)), JSON.stringify(none));
    const c = { classes: [{ cls: '019', name: '虛構', caseNo: '01' }], templates: [{ label: '擬存參', text: '擬存參', level: '第二層決行' }] };
    const w = new JSDOM('', { runScripts: 'outside-only' }).window;
    for (const f of ['edition.js', 'sign-templates.js']) w.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
    w.GW_APPLY_CONFIG(c);
    const before = w.GW_FILE_CLASSES.length === 1 && w.GW_CONFIGURED === true;
    w.GW_APPLY_CONFIG({ ...c, classes: [] });
    check('設定頁刪光檔號後，開著的頁面不再用舊檔號', before && w.GW_FILE_CLASSES.length === 0 && w.GW_CONFIGURED === false, JSON.stringify([before, w.GW_FILE_CLASSES, w.GW_CONFIGURED]));
  }

  console.log(res.join('\n'));
  process.exit(res.every((x) => x.startsWith('通過')) ? 0 : 1);
})();
