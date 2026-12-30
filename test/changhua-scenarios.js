// 彰化版：較少見但會發生的使用情境（同名附件、超長檔名、連續送校網、登出、損壞的 PDF、清單重新整理、從公文製作存檔號）
// 用法：node test/changhua-scenarios.js [外掛資料夾，預設 dist/changhua]（先執行 tools/build_changhua.py；內容都是虛構）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const EXT = process.argv[2] || 'dist/changhua';
const src = (f) => fs.readFileSync(`${EXT}/${f}`, 'utf8');
const m = JSON.parse(src('manifest.json'));
const jsOf = (name) => m.content_scripts.find((c) => c.js.includes(name)).js.filter((f) => !f.startsWith('vendor/'));
const res = [];
const check = (name, ok, info = '') => res.push(`${ok ? '通過' : '失敗'}：${name}${ok ? '' : `（${info}）`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const text = (s) => Buffer.from(s, 'base64').toString('utf8');
const J = JSON.stringify;

// 假的外掛儲存區，改動會通知每一個開著的頁面
function storage(db) {
  const on = [];
  return { on, api: { onChanged: { addListener: (f) => on.push(f) }, local: {
    get: (k, cb) => { const r = { ...db }; if (cb) cb(r); return Promise.resolve(r); },
    set: (o) => { const ch = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { oldValue: db[k], newValue: v }])); Object.assign(db, o); for (const f of on) f(ch, 'local'); return Promise.resolve(); },
    remove: (k) => { for (const x of [].concat(k)) delete db[x]; return Promise.resolve(); },
  } } };
}
const talk = (w) => { w.postMessage = (data) => setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, source: w })), 0); };

// 真的背景程式；IndexedDB 換成 Map，下載只記檔名
function background(db = {}) {
  const w = new JSDOM('', { runScripts: 'outside-only' }).window;
  const ev = { addListener() {} };
  const log = { files: [], tabs: [] };
  const box = new Map();
  w.importScripts = () => {};
  w.IDBKeyRange = { upperBound: (upper) => ({ upper }) };
  w.chrome = { storage: storage(db).api, downloads: { download: async (o) => { log.files.push([o.filename, text(o.url.split(',')[1]), o.conflictAction]); return log.files.length; }, search: async () => [{ state: 'complete' }], show() {} }, tabs: { create: async (o) => { log.tabs.push(o.url); return { id: 9 }; }, query: async () => [] }, runtime: { onInstalled: ev, onMessage: { addListener: (f) => { w.onMsg = f; } } }, action: { onClicked: ev } };
  for (const f of ['edition.js', 'calendar.js', 'parser.js', 'save-folder.js']) w.eval(src(f));
  w.eval('GW_FOLDER.get = async () => null;');
  w.box = { clear: () => box.clear(), put: (r) => box.set(r.id, r), get: (k) => ({ result: box.get(k) }), delete: (k) => { for (const x of k.upper ? [...box.keys()].filter((y) => y <= k.upper) : [k]) box.delete(x); }, getAllKeys: () => ({ result: [...box.keys()] }), getAll: () => ({ result: [...box.values()] }) };
  w.eval(src('background.js') + "\n;dbDo = async (mode, fn) => { const o = fn(box); return o && 'result' in o ? o.result : undefined; };");
  return { w, db, log, box, ask: (msg) => new Promise((ok) => { w.onMsg(msg, { tab: { id: 1 }, url: 'https://gdms.chcg.gov.tw/' }, ok); }) };
}

// 公文清單
const EATT = (names) => `<select id="DL_EattList">${names.map((n, i) => `<option value="P${i}">${n}</option>`).join('')}</select><input type="button" onclick="fEatt_Download('GOVX')">`;
const LOGIN = '<!DOCTYPE html><html><head><title>登入</title></head><body><form>請登入</form></body></html>';
function list({ names = ['387000000X_1150009999_print.pdf'], page, body = '%PDF-', size = 0, slow = 0, db = {}, reply } = {}) {
  const pop = "OpenPopMenuUser(event,'1','1150009999','','','','')";
  const w = new JSDOM(`<table><tr><td class="UltraWebTab1_2">主辦公文(1)</td><td class="UltraWebTab1_0">受會公文(1)</td></tr></table><table><tr><td></td><td>公文文號</td><td>來文機關</td><td>主旨</td></tr>
<tr><td><a onclick="js_clsGDOC.EDOCWinOpen('DOCPK','GOVFK')"><img></a></td><td onclick="${pop}"><a href="#">1150009999</a></td><td onclick="${pop}">虛構縣立測試國民中學</td><td onclick="${pop}">辦理虛構研習活動，請查照。</td></tr></table>`, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://gdms.chcg.gov.tw/USER/USER_LIST_WORK.aspx' }).window;
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const st = storage(db);
  const sent = [];
  w.chrome = { storage: st.api, runtime: { id: 'x', getManifest: () => m, sendMessage: (msg, cb) => { sent.push(msg); if (cb) Promise.resolve(reply ? reply(msg) : { ok: true, saved: (msg.files || []).length }).then(cb); } } };
  w.fetch = async (u) => {
    if (slow) await wait(slow);
    const n = Number((String(u).match(/cGDOC_PK=P(\d+)/) || [])[1]);
    const buf = Buffer.from(typeof body === 'function' ? body(n) : body);
    const bytes = new w.Uint8Array(size || buf.length);
    bytes.set(buf);
    return { ok: true, status: 200, headers: { get: () => 'text/html' }, text: async () => page || EATT(names), arrayBuffer: async () => bytes.buffer };
  };
  w.eval(jsOf('odis.js').map(src).join('\n;').replaceAll('location.reload()', 'window.__reload()').replaceAll('location.assign(u)', 'window.__reload()').replace('}, 20000);', '}, 400);'));
  const log = { reload: 0 };
  w.__reload = () => { log.reload += 1; };
  const press = async (k, ms = 150) => { w.document.querySelector('.gw-btns .gw-btn.' + k).click(); await wait(ms); };
  return { w, d: w.document, st, sent, log, press, msg: () => w.document.querySelector('.gw-btns .gw-msg').textContent };
}

// 教育處公告：直接跑整理公告的程式
function notice(html, base = 'https://newboe.chc.edu.tw/posts_show/1/2') {
  const w = new JSDOM('', { runScripts: 'outside-only', url: 'https://newboe.chc.edu.tw/posts/none' }).window;
  w.chrome = { storage: storage({}).api, runtime: { getManifest: () => m, sendMessage() {} } };
  for (const f of ['edition.js', 'parser.js', 'boe.js']) w.eval(src(f));
  const page = new w.DOMParser().parseFromString(`<table><tr><th>標題</th><td>[99999] 檢送「虛構研習」計畫，請查照。</td></tr><tr><th>時間 / 點閱</th><td>2026-12-25 10:20</td></tr><tr><th>內容</th><td>${html.body || '<p>一、虛構說明。</p>'}</td></tr><tr><th>附加檔案</th><td>${(html.files || []).map((n, i) => `<a href="/download/${i}/99999">${n}</a>`).join('<br>')}</td></tr></table>`, 'text/html');
  return w.gwBoeParse(page, base);
}

// 校網自帶公告「新增公告」
async function school({ hash = '', take, pending = 1, readPdf } = {}) {
  const w = new JSDOM('<body><form><select name="insite"><option>一般公告</option></select><input name="title"><textarea name="content"></textarea><div>附件( 不大於10MB ) pdf, odt 檔</div><input type="file" name="files[]" multiple></form></body>', { runScripts: 'outside-only', url: 'https://example.chc.edu.tw/posts/create' + hash }).window;
  const log = { content: '', files: [], asked: [] };
  Object.defineProperty(w.document.querySelector('[name="files[]"]'), 'files', { set(v) { log.files = [...v]; }, get() { return log.files; } });
  w.CKEDITOR = { instances: { content: { status: 'ready', getData: () => log.content, setData: (h, cb) => { log.content = h; setTimeout(cb, 5); }, updateElement() {} } } };
  w.DataTransfer = class { constructor() { this.files = []; this.items = { add: (f) => this.files.push(f) }; } };
  w.File.prototype.arrayBuffer = async () => new w.ArrayBuffer(4);
  talk(w);
  const db = { pendingHandoff: pending, gwConfig: { postSite: 'school', schoolUrl: 'https://example.chc.edu.tw' } };
  w.chrome = { storage: storage(db).api, runtime: { sendMessage: async (x) => { log.asked.push(x); return take(x); } } };
  for (const f of ['edition.js', 'parser.js']) w.eval(src(f));
  w.GongwenParser.readPdf = readPdf || (async () => ({ numPages: 1, pages: [] }));
  for (const f of ['school-main.js', 'post-common.js', 'school.js']) w.eval(src(f));
  await wait(400);
  const panel = w.document.getElementById('gw-news-panel');
  return { title: w.document.querySelector('[name=title]').value, hash: w.location.hash, log, text: panel ? panel.shadowRoot.querySelector('.body').textContent : '' };
}

(async () => {
  // ---------- 公文製作：把檔號「存進我的設定」 ----------
  {
    const mine = { version: 1, autoSend: false, oneClickArchive: false, postSite: 'school', schoolUrl: 'https://example.chc.edu.tw', schoolKind: '教務處', postKind: '活動訊息', postInside: '內部', postPrefix: '轉知-', saveOnPost: false, saveFolderFormat: 'date_title', emailGroups: [{ name: '虛構群', to: 'a@example.com' }], uiButtons: { post: true, save: false, email: true, sign: true, archive: true }, classes: [{ cls: '019', name: '虛構業務', caseNo: '01' }], templates: [{ label: '擬存參', text: '擬存參', level: '第二層決行' }] };
    const db = { gwConfig: JSON.parse(J(mine)) };
    const w = new JSDOM('<body><span>文號1150009999</span></body>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://edms.chcg.gov.tw/DocEditorHome' }).window;
    w.chrome = { storage: storage(db).api, runtime: { id: 'x', getManifest: () => m, sendMessage: async () => ({ ok: true }) } };
    talk(w);
    for (const f of jsOf('edms.js')) w.eval(src(f));
    await wait(100);
    const was = [w.GW_AUTO_SEND, w.GW_ONE_CLICK_ARCHIVE];
    w.postMessage({ type: 'GW_GRAB_CLASS', cls: '020', name: '虛構檔號', caseNo: '1' });
    await wait(100);
    const now = db.gwConfig;
    const lost = Object.keys(mine).filter((k) => k !== 'classes' && k !== 'templates' && J(now[k]) !== J(mine[k]));
    check('存進我的設定：只多一組檔號，其他設定都不變', now.classes.length === 2 && now.classes[1].cls === '020' && !lost.length, '不見的設定：' + lost.join());
    check('存進我的設定：已經關掉的自動傳送和一鍵歸檔不會又打開', was.join() === 'false,false' && w.GW_AUTO_SEND === false && w.GW_ONE_CLICK_ARCHIVE === false, J([was, w.GW_AUTO_SEND, w.GW_ONE_CLICK_ARCHIVE]));
  }
  const settings = async (db) => {
    const o = new JSDOM(src('options.html').replace(/<script.*?<\/script>/g, ''), { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://options.test/' }).window;
    const st = storage(db);
    o.chrome = { runtime: { getManifest: () => m }, tabs: {}, storage: st.api };
    for (const f of ['edition.js', 'sign-templates.js', 'parser.js', 'save-folder.js']) o.eval(src(f));
    Object.assign(o.GW_FOLDER, { get: async () => null, granted: async () => true });
    o.eval(src('options.js'));
    await wait(50);
    return { o, st };
  };
  // 設定頁開著時，從公文製作更新同一個分類號的案次號
  {
    const db = { gwConfig: { classes: [{ cls: '019', name: '虛構業務', caseNo: '01' }, { cls: '020', name: '虛構二', caseNo: '01' }], templates: [{ label: '擬存參', text: '擬存參', level: '第二層決行' }] } };
    const { o, st } = await settings(db);
    const rows = () => [...o.document.querySelectorAll('#classes .cls-row')].map((r) => [...r.querySelectorAll('input')].map((i) => i.value).join('/'));
    const second = o.document.querySelectorAll('#classes .cls-row')[1].querySelectorAll('input')[1];
    second.value = '正在改的名稱';
    second.dispatchEvent(new o.Event('input', { bubbles: true }));
    await st.api.local.set({ gwConfig: { ...db.gwConfig, classes: [{ cls: '019', name: '虛構業務', caseNo: '1' }, { cls: '020', name: '虛構新名', caseNo: '1' }] } });
    await wait(20);
    const seen = rows();
    o.document.getElementById('save').click();
    await wait(50);
    check('設定頁開著時，從公文製作改的案次號會跟著更新，正在編輯的那一列不動', seen.join() === '019/虛構業務/1,020/正在改的名稱/01' && db.gwConfig.classes[0].caseNo === '1', J([seen, db.gwConfig.classes]));
    const [none, fresh] = [await settings({ gwConfig: { classes: [], templates: [] } }), await settings({})].map((x) => x.o.document.querySelectorAll('#templates .tpl-row').length);
    check('設定頁：擬辦範本全部刪掉存好後，再打開不會又冒出建議範本；第一次使用才有', none === 0 && fresh === 3, J([none, fresh]));
  }

  // ---------- 附件 ----------
  {
    const bg = background();
    const p = notice({ files: ['附件.pdf', '附件.pdf', '名冊.ods'] });
    const files = p.urls.map((u, i) => ({ name: u.name, type: 'application/pdf', size: 5, b64: b64(`內容${i + 1}`), main: u.main }));
    const l = list({ reply: (msg) => bg.ask(msg) });
    await wait(100);
    const made = [];
    const btn = l.w.eval('(0, eval)("0")'); // 只是確認頁面還活著
    // 用真的轉寄視窗：兩個同名附件要各自帶自己的內容
    const r = await bg.ask({ type: 'GW_PREPARE_EMAIL', meta: p.meta, files });
    l.w.__ready = { meta: p.meta, files };
    const w2 = new JSDOM('<body></body>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://newboe.chc.edu.tw/posts/showSigned' }).window;
    w2.chrome = { storage: storage({}).api, runtime: { id: 'x', getManifest: () => m, sendMessage: (msg, cb) => { made.push(msg); if (cb) Promise.resolve(msg.type === 'GW_PREPARE_EMAIL' ? bg.ask(msg) : { ok: true, opened: true, listed: (msg.files || []).length }).then(cb); } } };
    for (const f of ['edition.js', 'icons.js', 'diag.js', 'sign-templates.js', 'calendar.js', 'odis.js']) w2.eval(src(f));
    const box = w2.GW_ODIS.makeButtons(w2.document, async () => ({ meta: p.meta, files }));
    w2.document.body.append(box);
    box.querySelector('.email').click();
    await wait(150);
    w2.document.getElementById('gw-em-gmail').click();
    await wait(100);
    const g = made.find((x) => x.type === 'GW_GMAIL_ATTACH');
    check('轉寄：兩個附件同名時，各自放進自己的內容', btn === 0 && r.ok && !!g && g.files.length === 3 && g.files.map((f) => text(f.b64)).join() === '內容1,內容2,內容3' && new Set(g.files.map((f) => f.name)).size === 3, J(g && g.files.map((f) => [f.name, text(f.b64)])));

    const long = '虛構縣一百一十五學年度國民中小學推動閱讀教育暨圖書館利用教育增能研習' .repeat(3) + '實施計畫.pdf';
    const q = notice({ files: [long] });
    const one = [{ name: q.urls[0].name, type: 'application/pdf', size: 5, b64: b64('x'), main: false }];
    await bg.ask({ type: 'GW_HANDOFF', action: 'save', meta: q.meta, files: one });
    check('教育處公告：附件名稱很長時，縮短後副檔名還在', /\.pdf$/.test(q.urls[0].name) && q.urls[0].name.length <= 100 && /\.pdf$/.test(bg.log.files.at(-1)[0]), J([q.urls[0].name.slice(-12), bg.log.files.at(-1)[0].slice(-12)]));
    await bg.ask({ type: 'GW_HANDOFF', action: 'save', meta: { docNo: '1150009999', subject: '虛構主旨' }, files: [{ name: long + long.replace('.pdf', '.docx'), type: '', b64: b64('x') }] });
    check('存檔：原檔名超過長度上限時，縮短後副檔名還在', /\.docx$/.test(bg.log.files.at(-1)[0]), bg.log.files.at(-1)[0].slice(-20));
    const P = bg.w.GongwenParser;
    const g2 = { subject: '檢送' + '虛構縣推動閱讀教育暨圖書館利用教育'.repeat(6) + '計畫，請查照。', attachmentMap: [{ file: '1150009999_ATTACH1.pdf', name: '虛構縣推動閱讀教育暨圖書館利用教育'.repeat(6) }] };
    const n1 = P.mainDocFileName(g2, { appendFileType: true });
    const n2 = P.renameAttachment('1150009999_ATTACH1.pdf', g2, { total: 1, order: 1, appendFileType: true });
    check('檔名：標題很長又要標示格式時，「（公文）」和「(PDF)」都完整', /（公文）\(PDF\)\.pdf$/.test(n1) && /\(PDF\)\.pdf$/.test(n2) && n1.length <= 100, J([n1.slice(-14), n2.slice(-14)]));
  }

  // ---------- 存檔 ----------
  {
    const bg = background({ gwConfig: { saveFolderFormat: 'date_title' } });
    const save = (docNo, body, subject = '辦理虛構研習，請查照。') => bg.ask({ type: 'GW_HANDOFF', action: 'save', meta: { docNo, subject, date: '115/12/21' }, files: [{ name: '實施計畫.pdf', type: 'application/pdf', b64: b64(body) }] });
    await save('1150000001', '第一份');
    await save('1150009998', '第二份');
    const [x, y] = bg.log.files.slice(-2);
    check('存檔：資料夾名稱沒有文號時，同一天同主旨的第二份不會蓋掉第一份', x[0] === y[0] && y[2] === 'uniquify', J([x, y]));
    bg.db.gwConfig = {};
    await save('1150000001', '第一份');
    check('存檔：資料夾有文號時，同一份再存一次照樣蓋掉，不會變兩份', bg.log.files.at(-1)[2] === 'overwrite', J(bg.log.files.at(-1)));
    const odd = '\u200b辦理\u202a虛構\u00ad研習\u2060，請查照。';
    await bg.ask({ type: 'GW_HANDOFF', action: 'save', meta: { docNo: '1150009997', subject: odd, date: '115/12/21' }, files: [{ name: '\u200b實施\ufeff計畫.pdf', type: '', b64: b64('x') }] });
    const n = bg.log.files.at(-1)[0];
    check('存檔：主旨或檔名有看不見的字元時先去掉，Chrome 才肯存', /虛構研習/.test(n) && /實施計畫\.pdf$/.test(n) && !/[\p{Cc}\p{Cf}]/u.test(n), J(n));
    const mail = await bg.ask({ type: 'GW_EMAIL_FROM_TEXT', meta: { docNo: '1150009999', subject: '虛構主旨' }, bodyText: '一、虛構說明。' });
    check('公文製作的轉寄：學校的收文文號不會寫成「發文字號」', mail.ok && !/發文字號/.test(mail.draft.plainBody + mail.draft.htmlBody), mail.draft && mail.draft.plainBody);
  }

  // ---------- 公文清單 ----------
  {
    const out = list({ page: LOGIN });
    await wait(100);
    await out.press('save');
    check('公文清單：登出後按按鈕，會說可能已經登出，不說是紙本公文而已', /登出/.test(out.msg()) && !out.sent.some((x) => x.type === 'GW_HANDOFF'), out.msg());
    const half = list({ names: ['387000000X_1150009999_print.pdf', '387000000X_1150009999_ATTACH1.pdf'], body: (n) => (n === 1 ? LOGIN : '%PDF-') });
    await wait(100);
    await half.press('save');
    check('公文清單：下載到的是登入頁時停下來，不當成附件存檔', !half.sent.some((x) => x.type === 'GW_HANDOFF') && /ATTACH1/.test(half.msg()), half.msg());
    const htm = list({ names: ['387000000X_1150009999_print.pdf', '虛構網頁.html'], body: (n) => (n === 1 ? LOGIN : '%PDF-') });
    await wait(100);
    await htm.press('save');
    check('公文清單：附件本來就是網頁檔時照樣存', htm.sent.some((x) => x.type === 'GW_HANDOFF' && x.files.length === 2), htm.msg());
    const xls = list({ names: ['387000000X_1150009999_print.pdf', '虛構名冊.xls'], body: (n) => (n === 1 ? '<html xmlns:x="excel"><table></table></html>' : '%PDF-') });
    await wait(100);
    await xls.press('save');
    check('公文清單：系統匯出的 .xls 內容是網頁格式，照樣存', xls.sent.some((x) => x.type === 'GW_HANDOFF' && x.files.length === 2), xls.msg());
    const cut = list();
    await wait(100);
    cut.w.fetch = async () => { throw new cut.w.TypeError('Failed to fetch'); };
    await cut.press('save');
    check('公文清單：連不上網站時用中文說明', /登出或網路中斷/.test(cut.msg()) && !/fetch/.test(cut.msg()), cut.msg());
    const big = list({ names: ['387000000X_1150009999_print.pdf', '387000000X_1150009999_ATTACH1.zip', '387000000X_1150009999_ATTACH2.zip'], size: 21 * 1048576 });
    await wait(100);
    await big.press('save', 4000);
    check('公文清單：附件合計太大時用中文說明，不送出超過上限的資料', !big.sent.some((x) => x.type === 'GW_HANDOFF') && /MB/.test(big.msg()) && /附件/.test(big.msg()), big.msg());

    // 簽辦自動傳送完，清單會重新整理；別的按鈕還在忙或轉寄視窗開著時不可以打斷
    const done = { docNo: '1150008888', ok: true, sent: true, msg: '✓', ts: Date.now() };
    const bg = background();
    const [idle, mail, busy] = [list(), list({ reply: (msg) => bg.ask(msg) }), list({ slow: 2500 })];
    await wait(100);
    await mail.press('email', 200);
    await busy.press('save', 10);
    for (const x of [idle, mail, busy]) x.st.api.local.set({ lastSign: { ...done } });
    await wait(4000);
    check('公文清單：簽辦送出後清單會重新整理', idle.log.reload === 1, String(idle.log.reload));
    check('公文清單：轉寄視窗開著時不重新整理，寫到一半的收件人不會不見', !!mail.d.getElementById('gw-email-modal') && mail.log.reload === 0, String(mail.log.reload));
    check('公文清單：別的公文還在下載時不重新整理', busy.log.reload === 0, String(busy.log.reload));
    mail.d.querySelector('#gw-email-modal .gw-modal-x').click();
    await wait(1500);
    check('公文清單：關掉轉寄視窗後，清單才重新整理', mail.log.reload === 1, String(mail.log.reload));
  }

  // ---------- 送校網 ----------
  {
    const bg = background({ gwConfig: { saveOnPost: false, postSite: 'school', schoolUrl: 'https://example.chc.edu.tw' } });
    const file = (n) => [{ name: `387000000X_115000000${n}_print.pdf`, type: 'application/pdf', b64: b64('公文' + n) }];
    for (const n of [1, 2]) { await bg.ask({ type: 'GW_HANDOFF', action: 'post', meta: { docNo: '115000000' + n, subject: `辦理虛構活動${n}號，請查照。` }, files: file(n) }); await wait(5); }
    const hash = bg.log.tabs.map((u) => new URL(u).hash);
    const open = (h) => school({ hash: h, pending: bg.db.pendingHandoff || 0, take: (x) => bg.ask(x) });
    const [a, b] = [await open(hash[0]), await open(hash[1])];
    check('送校網：連續按兩份公文，兩個分頁各填自己的那一份', /虛構活動1號/.test(a.title) && /虛構活動2號/.test(b.title), J([hash, a.title, b.title, a.text, b.text]));
    const again = await open(a.hash);
    const copy = await open(hash[0]);
    check('送校網：填好的分頁重新整理，不會說過期，也不會填到別份', a.hash === '' && again.title === '' && again.text === '' && copy.title === '' && /別的分頁填過/.test(copy.text), J([a.hash, again.title, again.text, copy.text]));
    // 還沒登入：網址上的編號會不見，登入後自己打開新增公告，要填最近按的那一份，而且只填一次
    for (const n of [3, 4]) { await bg.ask({ type: 'GW_HANDOFF', action: 'post', meta: { docNo: '115000000' + n, subject: `辦理虛構活動${n}號，請查照。` }, files: file(n) }); await wait(5); }
    const [c, d] = [await open(''), await open('')];
    check('送校網：登入後才打開新增公告，填最近按的那一份，之後不再自動填', /虛構活動4號/.test(c.title) && d.title === '' && d.text === '', J([c.title, d.title, d.text]));
    const old = Date.now() - 31 * 60000;
    bg.box.clear();
    bg.box.set(old, { id: old, ts: old, meta: {}, files: file(5) });
    bg.db.pendingHandoff = old;
    const e = await open('#gongwen-handoff-' + old);
    check('送校網：超過 30 分鐘的公文不填，並說明原因', e.title === '' && /30 分鐘/.test(e.text) && bg.box.size === 0, J([e.title, e.text]));
    bg.box.set(old, { id: old, ts: old, meta: {}, files: file(5) });
    await bg.ask({ type: 'GW_HANDOFF', action: 'post', meta: { docNo: '1150008888', subject: '虛構' }, files: file(6) });
    check('送校網：過期沒取走的公文，下次送校網時清掉', !bg.box.has(old) && bg.box.size === 1, String(bg.box.size));

    const broken = await school({ take: () => ({ ok: true, meta: { docNo: '1150009999', subject: '辦理虛構研習活動，請查照。' }, files: [{ name: '387000000X_1150009999_print.pdf', type: '', b64: b64('壞檔') }, { name: '387000000X_1150009999_ATTACH1.pdf', type: '', b64: b64('附件') }] }), readPdf: async () => { throw new Error('Invalid PDF structure.'); } });
    check('送校網：本文 PDF 打不開時，改用清單的主旨，附件照帶，並請承辦人補說明', /虛構研習活動/.test(broken.title) && broken.log.files.length === 1 && /請自己補上說明/.test(broken.text) && !/Invalid/.test(broken.text), J([broken.title, broken.log.files.length, broken.text]));

    const none = await school({ take: () => ({ ok: true, meta: { docNo: '1150009999', subject: '' }, files: [{ name: '387000000X_1150009999_print.pdf', type: '', b64: b64('掃描') }] }) });
    check('送校網：掃描檔又沒有主旨時，不說已帶入主旨', !/只帶入主旨/.test(none.text) && /請自己填標題和內容/.test(none.text), none.text);
    const wait20 = async (taken) => { const l = list({ db: { pendingHandoff: 7 }, reply: () => ({ ok: true, saved: 0, id: 7 }) }); await wait(100); if (taken) l.st.api.local.remove('pendingHandoff'); await l.press('post', 800); return l.msg(); };
    const [left, took] = [await wait20(false), await wait20(true)];
    check('送校網：公告頁一直沒有接手時，提醒先登入；已經接手就不提', /登入後再打開/.test(left) && !/登入/.test(took) && /已帶到公告頁/.test(took), J([left, took]));

    const pic = notice({ body: '<p><img src="/a.png"></p>' });
    const mix = notice({ body: '<p>一、虛構說明。</p><p><img src="/a.png"></p>' });
    const [x, y, z] = await Promise.all([pic, mix, notice({})].map((n) => school({ take: () => ({ ok: true, meta: n.meta, files: [] }) })));
    check('教育處公告：內容裡有圖片時說明圖片沒有帶入，沒有圖片就不提', [x, y].every((r) => /圖片/.test(r.text) && /虛構研習/.test(r.title)) && !/圖片/.test(z.text), J([x.text, y.text, z.text]));
  }
  console.log(res.join('\n'));
  process.exit(res.every((r) => r.startsWith('通過')) ? 0 : 1);
})().catch((e) => { console.log(res.join('\n')); console.error(e); process.exit(1); });
