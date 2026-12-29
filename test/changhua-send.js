// 彰化版：自動傳送與一鍵歸檔，從收到工作到送出整段跑一次（背景程式、外掛、頁面三邊的真程式，公文系統和 Chrome 是假的）
// 用法：node test/changhua-send.js [外掛資料夾，預設 dist/changhua]（先執行 tools/build_changhua.py；內容都是虛構）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const vm = require('vm');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const EXT = (isMainThread ? process.argv[2] : workerData) || 'dist/changhua';
const m = JSON.parse(fs.readFileSync(`${EXT}/manifest.json`, 'utf8'));
const files = [...m.content_scripts.find((c) => c.js.includes('edms.js')).js, 'edms-main.js'];
const res = [];
const check = (name, ok, info = '') => res.push(`${ok ? '通過' : '失敗'}：${name}${ok ? '' : `（${info}）`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const URL_ = 'https://edms.chcg.gov.tw/DocEditorHome?x=1';

// o：no 畫面上的文號、evn 傳送方式、user 對象、pin、after 按「確定」後的反應、shift 提示列把畫面推移多少、block 接不上、user2 使用者後來自己按的鈕
async function runCase(store, o = {}) {
  const { no = '1150009999', evn = '存查歸檔', user = '檔管人員', pin = 'x', after = 'ok', shift = 24, block = false, cover = false, press = [], menus = ['傳送歸檔'], limit = 9000, noFile = false, body = '', lateNo = 0, saveMs = 300, saveStatus = 200, saveMsg = '', saveBy = 'api', saveLate = 0, readonly = false, lv = '第二層決行' } = o;
  const w = new JSDOM(`<body><span>${no ? `文號${no}` : ''}</span><div class="RadMenu" id="menu"><ul><li><a>${menus[0]}</a></li></ul></div>
<div class="contentFormat">檔號</div><div class="contentFormat">決行層級</div><ol id="檔號"><li data-bullet="保存年限：">${noFile ? '' : 5}</li></ol>
<div><select id="decisionSelector"><option>${lv}</option></select><span class="ui-selectmenu-button">${lv}</span></div>
<div id="paper"><div id="不分段有項次" prngroup="不分段有項次" contenteditable="true">${body || '&nbsp;'}</div></div></body>`, { runScripts: 'outside-only', pretendToBeVisual: true, url: URL_ }).window;
  const d = w.document;
  const log = { menu: [], ok: 0, okBy: [], missed: 0, attach: 0, detach: 0, closed: 0, ask: [] };
  let attached = false;
  let y = 400;
  const seen = (win) => { win.Element.prototype.getClientRects = function () { return this.isConnected && this.style.display !== 'none' ? [{ width: 1, height: 1 }] : []; }; };
  seen(w);
  const rect = (l, t, wd, h) => ({ left: l, top: t, width: wd, height: h, right: l + wd, bottom: t + h });
  let frame = null;
  const open = () => {
    frame = d.createElement('iframe');
    d.body.append(frame);
    const f = frame.contentWindow;
    seen(f);
    f.$find = () => null;
    const fd = f.document;
    fd.body.innerHTML = `<input id="rcbcEVN_NAME_Input" value="${evn}"><input id="rcbcUSER_NAME_Input" value="${user}"><input id="rtbcPIN_CODE" value="${pin}"><button id="RadButtonOK">確定</button><button id="RadButtonCancel">離開</button><script type="x">'傳送成功!!'</script>`;
    const ok = fd.getElementById('RadButtonOK');
    frame.getBoundingClientRect = () => rect(100, y - 300, 500, 400); // 視窗跟著畫面高度重新置中
    ok.getBoundingClientRect = () => rect(200, 290, 60, 20);
    d.elementFromPoint = (px, py) => (cover ? d.body : px >= 100 && px <= 600 && py >= y - 300 && py <= y + 100 ? frame : d.body);
    fd.elementFromPoint = (px, py) => (px >= 200 && px <= 260 && py >= 290 && py <= 310 ? ok : fd.body);
    ok.addEventListener('click', () => {
      log.ok += 1;
      log.okBy.push(attached ? '外掛' : '使用者');
      setTimeout(() => {
        if (after === 'close') { frame.remove(); return; } // 桃園的樣子：視窗自己關掉
        const p = fd.createElement('div');
        p.className = 'rwDialogText';
        p.textContent = after === 'ok' ? '傳送成功!!' : after === 'fail' ? '傳送失敗' : '';
        if (p.textContent) fd.body.append(p);
      }, 300);
    });
    fd.getElementById('RadButtonCancel').addEventListener('click', () => frame.remove());
  };
  w.$find = (id) => (id === 'menu' ? { findItemByText: (t) => (menus.includes(t) && !(after === 'close' && log.ok) ? { get_visible: () => true, get_enabled: () => true, click: () => { log.menu.push(t); if (/^傳送/.test(t)) open(); if (t === '儲存') save(); } } : null) } : null);
  const no5 = d.querySelector('#檔號 li');
  if (lateNo) setTimeout(() => { no5.textContent = '5'; }, lateNo);
  // 公文系統的背景存檔：saveMs 毫秒後才完成
  const jq = {};
  {
    const api = { on(n, fn) { jq[n.split('.')[0]] = fn; return api; }, off() { for (const k of Object.keys(jq)) delete jq[k]; return api; }, triggerHandler() {} };
    w.jQuery = Object.assign(() => api, { fn: api });
    if (saveBy === 'api') {
      w.jQuery.Deferred = (fn) => { const x = {}; x.p = new Promise((ok, no) => { x.resolve = ok; x.reject = no; }); fn(x); return x; };
      w.jQuery.when = (x) => x.p;
      w.docFileManage = { Edit_Mode: readonly ? 'ReadOnly' : 'Edit', saveDoc: (mode, x) => { log.menu.push('儲存'); save(x); } };
    }
  }
  const save = (x) => setTimeout(() => {
    const req = { url: saveBy === 'blind' ? '/api/other' : '/api/DocService/saveDoc' };
    if (saveMsg) { const p = d.createElement('p'); p.textContent = saveMsg; d.body.append(p); }
    if (jq.ajaxSend) jq.ajaxSend({}, {}, req);
    setTimeout(() => { log.menu.push('存完'); if (jq.ajaxComplete) jq.ajaxComplete({}, { status: saveStatus }, req); if (x) (saveStatus === 200 && !saveMsg ? x.resolve : x.reject)(); }, saveMs);
  }, saveLate);
  const paper = d.getElementById('paper');
  const el0 = paper.firstElementChild;
  const wrapEl = (el) => el && { $: el, setHtml(h) { el.innerHTML = h; }, setText(t) { el.textContent = t; }, getText: () => el.textContent };
  w.CKEDITOR = { instances: { editor1: { editable: () => ({ $: paper, findOne: (s) => wrapEl(paper.querySelector(s)) }), focus() {}, fire() {}, focusManager: { blur() {} }, createRange: () => ({ moveToElementEditEnd() {}, select() {} }) } } };

  // 背景程式：只跑代按那一支，加上關閉公文製作視窗
  const bg = { setTimeout, clearTimeout, chrome: { debugger: {
    attach: async () => { if (block) throw new Error('Another debugger is already attached'); attached = true; log.attach += 1; setTimeout(() => { y -= shift; }, 150); },
    detach: async () => { attached = false; log.detach += 1; y += shift; },
    sendCommand: async (t, cmd, e) => {
      if (e.type !== 'mouseReleased') return;
      const hit = d.elementFromPoint(e.x, e.y) === frame ? frame.contentDocument.elementFromPoint(e.x - 100, e.y - (y - 300)) : null;
      if (hit && hit.id === 'RadButtonOK') hit.click(); else log.missed += 1;
    },
  } } };
  vm.runInNewContext(fs.readFileSync(`${EXT}/send-click.js`, 'utf8'), bg);
  w.chrome = {
    storage: { onChanged: { addListener() {} }, local: {
      get: (k, cb) => { const r = { ...store }; if (cb) cb(r); return Promise.resolve(r); },
      set: (v) => { Object.assign(store, v); return Promise.resolve(); },
      remove: (k) => { for (const x of [].concat(k)) delete store[x]; return Promise.resolve(); },
    } },
    runtime: { id: 'x', getManifest: () => m, getURL: (x) => x, sendMessage: async (x) => {
      if (x.type === 'GW_CLOSE_EDITOR') { log.closed += 1; return { ok: true }; }
      return x.type === 'GW_TRUSTED_CLICK' ? bg.gwTrustedClick(x, { tab: { id: 7 }, url: URL_ }) : { ok: true };
    } },
  };
  w.name = 'EDMS_Frame';
  let done = null;
  w.addEventListener('message', (e) => {
    if (e.data.type === 'GW_ARCHIVE_ASK') {
      log.ask.push(e.data.msg);
      press.forEach((id, i) => setTimeout(() => { const b = frame.contentDocument && frame.contentDocument.getElementById(id); if (b) b.click(); }, 800 + i * 150));
    }
    if (/^GW_(?:ARCHIVE|SIGN)_DONE$/.test(e.data.type)) done = e.data;
  });
  w.postMessage = (data) => setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, source: w })), 0);
  for (const f of files) w.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
  for (let t = 0; t < limit && !done; t += 100) await wait(100);
  await wait(3000); // 送出後約 2.2 秒關視窗
  const shown = (store.lastArchive || store.lastSign || {}).msg || '';
  return { done: done || {}, log, shown, store, text: el0.textContent.trim() };
}

// 情境分給 4 個執行緒同時跑（擠在一起會慢到影響計時）
const workers = [];
const waiting = new Map();
let seq = 0;
function run(store, o) {
  if (workers.length < 4) {
    const k = new Worker(__filename, { workerData: EXT });
    k.on('message', ({ id, r, err }) => (err ? waiting.get(id)[1](new Error(err)) : waiting.get(id)[0](r)));
    k.on('error', (e) => { throw e; });
    workers.push(k);
  }
  const id = seq++;
  return new Promise((ok, no) => { waiting.set(id, [ok, no]); workers[id % 4].postMessage({ id, store, o }); });
}

if (!isMainThread) {
  parentPort.on('message', async ({ id, store, o }) => {
    try { parentPort.postMessage({ id, r: JSON.parse(JSON.stringify(await runCase(store, o))) }); } catch (e) { parentPort.postMessage({ id, err: String((e && e.stack) || e) }); }
  });
} else (async () => {
  const arc = (x = {}) => ({ pendingArchive: { docNo: '1150009999', subject: '虛構主旨', ts: Date.now(), ...x } });
  const JOB = { docNo: '1150009999', label: '擬存參', text: '擬存參', level: '第二層決行', fileClass: '019', caseNo: '01', review: true, reviewKind: 'co' };
  const sign = (x = {}) => ({ pendingSign: { ...JOB, autoSend: true, ts: Date.now(), ...x } });
  const S = { menus: ['傳送', '儲存'], evn: '陳核', user: '虛構主任', limit: 14000 };
  const OFF = (k) => ({ gwConfig: { [k]: false } });
  const D = { label: '不留意見，直接傳送', text: '', level: '', fileClass: '', autoSend: false, direct: true };
  const P = { user: '校長王小明' };
  const [menuOk, menuBad, blind, tardy, locked, p2, p3, p2direct, p1, chief, slow, bad, kept, late, d1, d2, d3, d4, d5, d6, offA, offS, crossA, crossS, a, old, pin, evn, who, cover, block, fail, noNo, leave, both, s, s0, ret, dec, empty, noCls, long] = await Promise.all([
    run(sign(), { ...S, saveBy: 'menu', saveMs: 5000, limit: 25000 }),
    run(sign(), { ...S, saveBy: 'menu', saveMs: 3000, saveStatus: 500, limit: 25000 }),
    run(sign(), { ...S, saveBy: 'blind', limit: 45000 }),
    run(sign(), { ...S, saveLate: 5000, saveMs: 2000, limit: 25000 }),
    run(sign(), { ...S, readonly: true }),
    run(sign({ reviewKind: '' }), { ...S, ...P }),
    run(sign({ reviewKind: '', level: '第三層決行' }), { ...S, ...P, lv: '第三層決行' }),
    run(sign(D), { ...S, ...P }),
    run(sign({ reviewKind: '', level: '第一層決行' }), { ...S, ...P, lv: '第一層決行' }),
    run(sign({ reviewKind: '' }), { ...S, user: '教務主任王小明' }),
    run(sign(), { ...S, saveMs: 7000, limit: 25000 }),
    run(sign(), { ...S, saveMs: 5000, saveStatus: 500, limit: 25000 }),
    run(sign(), { ...S, saveMsg: '儲存失敗! 狀態碼：306 分類號未立案', limit: 20000 }),
    run(sign({ autoSend: false }), { ...S, noFile: true, lateNo: 1000, limit: 20000 }),
    run(sign(D), { ...S, body: '別人寫的意見', noFile: true }),
    run({ ...sign(D), ...OFF('autoSend') }, { ...S, press: ['RadButtonOK'] }),
    run(sign(D), { ...S, menus: ['儲存'], limit: 20000 }),
    run(sign(D), { ...S, evn: '退回' }),
    run(sign(D), { ...S, pin: '', press: ['RadButtonOK'] }),
    run(sign(D), { ...S, no: '1150008888', limit: 4000 }),
    run({ ...arc(), ...OFF('oneClickArchive') }, { press: ['RadButtonOK'] }),
    run({ ...sign(), ...OFF('autoSend') }, S),
    run({ ...arc(), ...OFF('autoSend') }),
    run({ ...sign(), ...OFF('oneClickArchive') }, S),
    run(arc()),
    run(arc(), { after: 'close' }),
    run(arc(), { pin: '', press: ['RadButtonOK'] }),
    run(arc(), { evn: '發文' }),
    run(arc(), { user: '虛構人員' }),
    run(arc(), { cover: true, press: ['RadButtonCancel'] }),
    run(arc(), { block: true, press: ['RadButtonOK'] }),
    run(arc(), { after: 'fail' }),
    run(arc(), { no: '', press: ['RadButtonOK'] }),
    run(arc(), { pin: '', press: ['RadButtonCancel'] }),
    run(arc(), { pin: '', after: 'none', press: ['RadButtonOK', 'RadButtonCancel'] }),
    run(sign(), S),
    run(sign({ autoSend: false }), S),
    run(sign(), { ...S, evn: '退回' }),
    run(sign({ reviewKind: '' }), { ...S, evn: '決行' }),
    run(sign(), { ...S, user: '' }),
    run(sign({ fileClass: '' }), { ...S, noFile: true }),
    run(arc(), { shift: 60 }),
  ]);
  const j = (x) => JSON.stringify([x.done, x.log, x.shown]);
  const by = (x) => x.log.okBy.join();
  const clean = (x) => x.log.attach === x.log.detach;
  check('一鍵歸檔：核對後代按一次「確定」，看到「傳送成功」才算完成並關視窗', a.done.ok && a.done.confirmed && by(a) === '外掛' && a.log.missed === 0 && a.log.closed === 1 && /已送出存查歸檔/.test(a.shown), j(a));
  check('一鍵歸檔：Chrome 的提示列推動畫面時也不會點偏', by(long) === '外掛' && long.log.missed === 0 && by(a) === '外掛', j(long));
  check('一鍵歸檔：視窗自己關掉、沒看到「傳送成功」時，請使用者回清單確認，不自動關視窗', old.done.ok && !old.done.confirmed && old.log.closed === 0 && /請回決行公文清單確認/.test(old.shown), j(old));
  check('一鍵歸檔：PIN 是空的就不代按，請使用者輸入並自己按', by(pin) === '使用者' && pin.log.attach === 0 && /PIN 碼要您自己輸入/.test(pin.log.ask[0]) && pin.done.ok && pin.done.confirmed, j(pin));
  check('一鍵歸檔：傳送方式或對象不對就停手', [evn, who].every((x) => x.done.ok === false && x.log.ok === 0 && x.log.attach === 0), j(evn) + j(who));
  check('一鍵歸檔：「確定」被擋住時不亂點，並解除接上的狀態', cover.log.ok === 0 && cover.log.missed === 0 && cover.log.attach === 1 && /被擋住/.test(cover.log.ask[0]) && cover.done.ok === false, j(cover));
  check('一鍵歸檔：瀏覽器不讓代按時改請使用者按', by(block) === '使用者' && /不讓外掛代按/.test(block.log.ask[0]) && block.done.ok, j(block));
  check('一鍵歸檔：公文系統說失敗就回報失敗，不重按、不關視窗', fail.done.ok === false && fail.log.ok === 1 && fail.log.closed === 0 && /傳送失敗/.test(fail.shown), j(fail));
  check('一鍵歸檔：畫面上讀不到文號時不代按，請使用者確認', by(noNo) === '使用者' && noNo.log.attach === 0 && /沒有核對到文號/.test(noNo.log.ask[0]), j(noNo));
  check('一鍵歸檔：沒按「確定」就離開，回報沒有送出', leave.done.ok === false && leave.log.ok === 0 && /沒有送出/.test(leave.shown), j(leave));
  check('一鍵歸檔：按了「確定」又離開，不說沒有送出', both.done.ok === false && both.log.ok === 1 && /不確定有沒有送出/.test(both.shown), j(both));
  check('自動傳送：勾選後先存檔，核對對象，代按一次「確定」並關視窗', s.text === '擬存參' && s.log.menu.join() === '儲存,存完,傳送' && by(s) === '外掛' && s.done.confirmed && s.log.closed === 1 && s.store.lastSign.sent && /已填好便簽並送出/.test(s.shown), j(s));
  check('自動傳送：沒有勾選就只填便簽', s0.text === '擬存參' && s0.done.ok && !s0.log.menu.length && s0.log.attach === 0 && s0.log.closed === 0, j(s0));
  check('自動傳送：退回、決行、沒有對象時都不代按', [ret, dec, empty].every((x) => x.done.ok === false && x.log.ok === 0 && x.log.attach === 0), j(ret) + j(dec) + j(empty));
  check('自動傳送：公文系統還在存檔時，等存完才按「傳送」', slow.log.menu.join() === '儲存,存完,傳送' && slow.done.confirmed, j(slow));
  check('自動傳送：存檔失敗就停手，不按「傳送」', bad.done.ok === false && !bad.log.menu.includes('傳送') && /存檔沒有成功/.test(bad.shown), j(bad));
  check('自動傳送：系統不回報時改看存檔請求，存完才傳送，失敗就停手', menuOk.log.menu.join() === '儲存,存完,傳送' && menuOk.done.confirmed && menuBad.done.ok === false && !menuBad.log.menu.includes('傳送'), j(menuOk) + j(menuBad));
  check('自動傳送：看不出有沒有存好就停手，不按「傳送」', blind.done.ok === false && !blind.log.menu.includes('傳送') && /看不出有沒有存好/.test(blind.shown), j(blind));
  check('自動傳送：晚幾秒才開始存檔，也會等到存完', tardy.log.menu.join() === '儲存,存完,傳送' && tardy.done.confirmed, j(tardy));
  check('自動傳送：唯讀的公文不存檔也不傳送', locked.done.ok === false && !locked.log.menu.length && /唯讀/.test(locked.shown), j(locked));
  check('自動傳送：第二、三層決行，對象是校長時停下來，不按「確定」', [p2, p3, p2direct].every((x) => x.done.ok === false && x.log.ok === 0 && x.log.attach === 0 && /傳送對象是校長/.test(x.shown)), j(p2) + j(p3) + j(p2direct));
  check('自動傳送：第一層給校長、第二層給主任，照常送出', [p1, chief].every((x) => x.done.confirmed && by(x) === '外掛'), j(p1) + j(chief));
  check('會辦：便簽上原本的檔號有問題時停手，不叫使用者改自己的設定', kept.done.ok === false && !kept.log.menu.includes('傳送') && /便簽上原本的檔號/.test(kept.shown) && !kept.done.fix && !/我的設定/.test(kept.shown), j(kept));
  check('會辦：原本的檔號晚一點才載入，也不會被換掉', late.done.ok && late.done.steps.includes('檔號未更動'), j(late));
  check('不留意見直接傳送：只按「傳送」，便簽和檔號都不動，代按一次「確定」並關視窗', d1.log.menu.join() === '傳送' && d1.text === '別人寫的意見' && by(d1) === '外掛' && d1.done.confirmed && d1.log.closed === 1 && d1.store.lastSign.sent && /^✓ 已不留意見送出/.test(d1.shown), j(d1) + d1.text);
  check('不留意見直接傳送：設定關掉「自動傳送」時停在「確定」', by(d2) === '使用者' && d2.log.attach === 0 && /「自動傳送」已關閉/.test(d2.log.ask[0]), j(d2));
  check('不留意見直接傳送：沒有「傳送」時停手並說明', d3.done.ok === false && !d3.log.menu.length && /沒有「傳送」/.test(d3.shown), j(d3));
  check('不留意見直接傳送：退回不代按，PIN 是空的請使用者自己來', d4.done.ok === false && d4.log.ok === 0 && by(d5) === '使用者' && d5.log.attach === 0, j(d4) + j(d5));
  check('不留意見直接傳送：文號不同的公文不會動', !d6.log.menu.length && d6.log.ok === 0 && !!d6.store.pendingSign, j(d6));
  check('設定關掉「一鍵歸檔」：核對後停在「確定」，由使用者自己按', by(offA) === '使用者' && offA.log.attach === 0 && /「一鍵歸檔」已關閉/.test(offA.log.ask[0]) && offA.done.ok, j(offA));
  check('設定關掉「自動傳送」：清單送來的工作要求傳送也只填便簽', offS.text === '擬存參' && offS.done.ok && !offS.log.menu.length && offS.log.attach === 0, j(offS));
  check('兩個開關互不影響', by(crossA) === '外掛' && by(crossS) === '外掛', j(crossA) + j(crossS));
  check('自動傳送：點完一定解除，不會一直接著', [a, old, cover, fail, s, long, block].every(clean), JSON.stringify([a, old, cover, fail, s, long].map((x) => [x.log.attach, x.log.detach])));
  check('自動傳送：會辦便簽沒有檔號時只填意見，不存檔也不傳送', noCls.text === '擬存參' && noCls.done.ok && !noCls.log.menu.length && noCls.log.attach === 0 && /檔號還沒有填/.test(noCls.shown), j(noCls));
  console.log(res.join('\n'));
  process.exit(res.every((x) => x.startsWith('通過')) ? 0 : 1);
})();
