// 彰化版：公文製作視窗（edms.js）要接得到清單送來的簽辦與歸檔；只有外掛自己啟動的工作才能代按「確定」（整段流程見 changhua-send.js）
// 用法：node test/changhua-edms-jobs.js [外掛資料夾，預設 dist/changhua]（先執行 tools/build_changhua.py；內容都是虛構）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const EXT = process.argv[2] || 'dist/changhua';
const m = JSON.parse(fs.readFileSync(`${EXT}/manifest.json`, 'utf8'));
const files = m.content_scripts.find((c) => c.js.includes('edms.js')).js;
const res = [];
const check = (name, ok, info = '') => res.push(`${ok ? '通過' : '失敗'}：${name}${ok ? '' : `（${info}）`}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const JOB = { docNo: '1150009999', label: '擬存參', text: '擬存參', level: '第二層決行', fileClass: '019', caseNo: '01', autoSend: true, sendOnly: true };

function page(store, body) {
  const w = new JSDOM(`<body><span>文號1150009999</span>${body}</body>`, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://edms.chcg.gov.tw/DocEditorHome?x=1' }).window;
  w.Element.prototype.getClientRects = function () { return this.isConnected ? [{ width: 1, height: 1 }] : []; };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const got = [];
  const sent = [];
  w.chrome = {
    storage: { onChanged: { addListener() {} }, local: {
      get: (k, cb) => { const r = { ...store }; if (cb) cb(r); return Promise.resolve(r); },
      set: (o) => { Object.assign(store, o); return Promise.resolve(); },
      remove: (k) => { for (const x of [].concat(k)) delete store[x]; return Promise.resolve(); },
    } },
    runtime: { id: 'x', getManifest: () => m, getURL: (x) => x, sendMessage: async (x) => { sent.push(x.type); return { ok: true }; } },
  };
  w.postMessage = (data) => { got.push(data); setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, source: w })), 0); };
  for (const f of files) w.eval(fs.readFileSync(`${EXT}/${f}`, 'utf8'));
  return { w, got, sent };
}

(async () => {
  const now = Date.now();
  const s1 = { pendingSign: { ...JOB, ts: now } };
  const s2 = { pendingSign: { ...JOB, docNo: '1150008888', ts: now } };
  const s3 = { pendingSign: { ...JOB, ts: now - 24 * 3600 * 1000 } };
  const s4 = { pendingArchive: { docNo: '1150009999', subject: '虛構主旨', ts: now } };
  const s5 = { pendingArchive: { docNo: '1150009999', subject: '虛構主旨', ts: now } };
  const menu = '<ul><li><a>傳送歸檔</a></li></ul>';
  const s6 = { pendingSign: { ...JOB, label: '敬悉', text: '敬悉。', review: true, fileClass: '', caseNo: '01', autoSend: false, ts: now } }; // 會辦，沒設定常用檔號
  const s7 = { gwConfig: { classes: [], templates: [], reviewTemplates: { on: true, co: [{ label: '配合辦理', text: '配合辦理。', level: '第二層決行' }], check: [] } } };
  const [a, b, c, d, e, f, g] = [page(s1, ''), page(s2, ''), page(s3, ''), page(s4, menu), page(s5, ''), page(s6, ''), page(s7, '')];
  await wait(2500); // edms.js 每秒看一次有沒有工作
  const of = (x, t) => x.got.filter((g) => g.type === t);
  const fill = of(a, 'GW_SIGN_FILL');
  check('簽辦：清單選好範本後，公文製作視窗會開始填便簽，只填一次', fill.length === 1 && fill[0].job.text === '擬存參' && !s1.pendingSign, JSON.stringify([a.got, s1]));
  check('簽辦：勾了自動傳送才會要求傳送', fill.length === 1 && fill[0].job.autoSend === true && of(f, 'GW_SIGN_FILL')[0].job.autoSend === false, JSON.stringify(fill));
  check('簽辦：文號不同的公文不會填', !of(b, 'GW_SIGN_FILL').length && !!s2.pendingSign, JSON.stringify(b.got));
  check('簽辦：太久以前的工作作廢', !of(c, 'GW_SIGN_FILL').length && !s3.pendingSign, JSON.stringify(c.got));
  a.w.postMessage({ type: 'GW_SIGN_DONE', ok: true, msg: '', steps: ['便簽', '檔號', '決行層級', '內容'] });
  await wait(50);
  check('簽辦：填好後把結果寫回清單，並提醒自己按儲存與傳送', !!s1.lastSign && s1.lastSign.ok && !s1.lastSign.sent && s1.lastSign.docNo === '1150009999' && /自己按「儲存」與「傳送」/.test(s1.lastSign.msg), JSON.stringify(s1.lastSign));
  const co = of(f, 'GW_SIGN_FILL');
  f.w.postMessage({ type: 'GW_SIGN_DONE', ok: true, msg: '', steps: ['便簽', '檔號未填', '決行層級', '內容'] });
  await wait(50);
  check('會辦：沒設定常用檔號也會開始填，填好後提醒自己選檔號', co.length === 1 && co[0].job.fileClass === '' && !!s6.lastSign && s6.lastSign.ok && /已填好便簽：決行層級、內容。⚠ 檔號還沒有填，請自己按「檔號」選好/.test(s6.lastSign.msg), JSON.stringify([f.got, s6.lastSign]));
  const root = [...g.w.document.querySelectorAll('*')].map((x) => x.shadowRoot).find((x) => x && x.querySelector('.panel-tabs'));
  const tab = root && root.querySelector('.ptab[data-tab=review]');
  if (tab) tab.click();
  const rv = root && root.querySelector('.tpl.rv');
  if (rv) rv.click();
  await wait(50);
  const own = of(g, 'GW_SIGN_FILL');
  check('會辦：公文製作視窗的面板沒設定檔號也能選意見，不會被帶去設定頁', own.length === 1 && own[0].job.review === true && own[0].job.text === '配合辦理。' && own[0].job.fileClass === '' && !g.sent.includes('GW_OPEN_OPTIONS'), JSON.stringify([!!root, !!tab, !!rv, g.got, g.sent]));
  const arc = of(d, 'GW_ARCHIVE');
  check('歸檔：有「傳送歸檔」時開始核對，只做一次', arc.length === 1 && arc[0].docNo === '1150009999' && !s4.pendingArchive, JSON.stringify([d.got, s4]));
  check('歸檔：沒有「傳送歸檔」的公文不會動作', !of(e, 'GW_ARCHIVE').length, JSON.stringify(e.got));
  d.w.postMessage({ type: 'GW_ARCHIVE_SUBMITTING' });
  d.w.postMessage({ type: 'GW_ARCHIVE_DONE', ok: true, msg: '' });
  await wait(50);
  check('歸檔：結束後把結果寫回清單', !!s4.lastArchive && s4.lastArchive.ok && s4.lastArchive.docNo === '1150009999', JSON.stringify(s4));
  e.w.postMessage({ type: 'GW_TRUSTED_CLICK', step: 'start' }); // 沒有工作時，網頁自己要求代按
  await wait(50);
  check('沒有進行中的工作時不會代按', ![a, b, c, d, e, f, g].some((x) => x.sent.some((t) => /CLICK/.test(t))), JSON.stringify([a.sent, d.sent]));
  console.log(res.join('\n'));
  process.exit(res.every((x) => x.startsWith('通過')) ? 0 : 1);
})();
