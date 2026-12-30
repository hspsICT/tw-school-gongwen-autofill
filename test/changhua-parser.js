// 彰化版：公文 PDF 的解析（送校網、轉寄的內文、連結、附件檔名）。資料皆為虛構，版面位置照真公文
// 用法：node test/changhua-parser.js [要測的資料夾，預設 dist/changhua]
const path = require('path');
const EXT = process.argv[2] || path.join(__dirname, '..', 'dist', 'changhua');
const res = [];
const check = (name, ok, got) => res.push(`${ok ? '通過' : '失敗'}：${name}${ok ? '' : `（${got}）`}`);

const P = require(path.resolve(EXT, 'parser.js'));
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
{
  const it = (str, x, y, h = 16) => ({ str, x, y, h, w: [...str].reduce((n, ch) => n + (ch.charCodeAt(0) < 256 ? h / 2 : h), 0) });
  const wrap = [
    [it('虛構縣政府　函', 234, 749, 20), it('受文者：虛構國民小學', 72, 640), it('主旨：虛構研習，請踴躍參加。', 72, 480), it('說明：', 72, 420), it('一、請於下列日期前報名：', 84, 390), it('116/1/20前完成。', 116, 361), it('二、研習代碼如下：', 84, 332), it('(一)基礎組：研習代碼', 100, 87),
      it('1150009999', 391, 20, 11), it('115/12/22', 430, 34, 11), it('115/12/23', 80, 200, 11), it('6', 290, 30, 16), it('0', 565, 300, 15)],
    [it('1234567', 132, 760), it('(二)進階組：研習代碼', 100, 732), it('7654321', 132, 703), it('三、請查照。', 84, 675), it('7', 100, 640, 11), it('正本：虛構', 72, 600, 12), it('87', 30, 400, 14)],
  ].map((list, i) => ({ page: i + 1, items: list, links: [], width: 595, height: 842 }));
  const text = P.buildHtml(P.parseGongwen({ numPages: 2, pages: wrap }), { links: [] }).replace(/<[^>]+>/g, '').replace(/\s+/g, '');
  check('內文換行：單獨一行的研習代碼、日期會保留，頁碼和收文章照樣拿掉', text === '一、請於下列日期前報名：116/1/20前完成。二、研習代碼如下：(一)基礎組：研習代碼1234567(二)進階組：研習代碼7654321三、請查照。', text);
}
{
  const it = (str, x, y, h = 16) => ({ str, x, y, h, w: [...str].reduce((n, ch) => n + (ch.charCodeAt(0) < 256 ? h / 2 : h), 0) });
  const head = [it('虛構縣政府　函', 234, 749, 20), it('受文者：虛構國民小學', 72, 640), it('說明：', 72, 420)];
  const post = (list) => P.buildHtml(P.parseGongwen({ numPages: 1, pages: [{ page: 1, items: [...head, ...list], links: [], width: 595, height: 842 }] }), { links: [] });
  const flat = (html) => html.replace(/<br>|<li\b[^>]*>/g, '｜').replace(/<[^>]+>/g, '').replace(/\s+/g, '');
  const full = '一、請貴校依據虛構經費核定表儘速辦理相關事宜，並請於112'; // 寫滿一行，右邊 530 左右
  const g = P.parseGongwen({ numPages: 1, pages: [{ page: 1, items: [it('主旨：', 72, 480), it('本縣虛構研習補助申請案，請貴校承辦人於113年2月29日', 120, 480), it('4', 565, 480, 14), it('前完成申請，請查照。', 120, 452), it('說明：', 72, 420), it(full, 84, 390), it('3', 565, 390, 14), it('年11月17日前送達。', 116, 361)], links: [], width: 595, height: 842 }] });
  const seam = [g.subject, flat(P.buildHtml(g, { links: [] }))];
  check('內文：騎縫章的數字不會混進主旨和內文', seam[0] === '本縣虛構研習補助申請案，請貴校承辦人於113年2月29日前完成申請，請查照。' && seam[1] === '｜' + full + '年11月17日前送達。', JSON.stringify(seam));
  const row = '二、為儘速辦理虛構補助款撥付作業，請於111年6月10日';
  const week = flat(post([it('一、依據虛構採購契約第十條第三項及同契約第十一條第', 84, 390), it('一、二項規定辦理。', 116, 361), it(row, 84, 332), it('(五)前檢附領據。', 116, 303), it('(一)領據一份。', 100, 274), it('(二)另依虛構縣政府115年1月2日虛構教育字', 100, 245), it('第1150009999號函辦理。', 132, 216)]));
  check('內文換行：「(五)前」「一、二項」「第…號」接回上一行，真正的 (一)(二) 照舊分項', week === '｜一、依據虛構採購契約第十條第三項及同契約第十一條第一、二項規定辦理。｜' + row + '(五)前檢附領據。｜(一)領據一份。｜(二)另依虛構縣政府115年1月2日虛構教育字第1150009999號函辦理。', week);
  const real = post([it('一、虛構營隊時間為116年1月31日', 84, 390), it('(一)上午報到。', 100, 361), it('(二)下午結束。', 100, 332)]);
  check('內文換行：上一行沒寫滿時，(一)(二) 仍然是項目', (real.match(/<li>\([一二]\)/g) || []).length === 2, real);
  const link = post([it('一、報名至3月5日17:00前請至google表單https://example.com/f 完成。', 84, 390, 14)]);
  check('內文連結：時間和「前請至」留在連結外面', /17:00前請至<a [^>]*>google表單<\/a>/.test(link), link);
}

{
  const t = (subject) => P.buildTitle({ subject, agency: '虛構縣政府' });
  const run = (list) => list.map(([a, b]) => [t(a), b]).filter(([x, b]) => x !== b).map(([x]) => x).join('｜');
  const half = run([
    ['檢送「虛構縣115學年度辦理教職員工CPR+AED研習計畫」，貴校如有需求，請踴躍登記，並依說明事項辦理，請查照。', '「虛構縣115學年度辦理教職員工CPR+AED研習計畫」'],
    ['有關虛構水域安全宣導活動，貴校如有需求，請於1月8日前填報，請查照。', '虛構水域安全宣導活動'],
    ['虛構遊具移置一案，貴校倘有意願接收，請與承辦人聯繫，請查照。', '虛構遊具移置'],
    ['虛構競賽，有興趣之教師，歡迎報名，請查照。', '虛構競賽'],
    ['虛構計畫，並依說明事項辦理，請查照。', '虛構計畫'],
  ]);
  check('標題：截掉「請踴躍登記」後，不會剩下「貴校如有需求」這種半句', !half, half);
  const cut = run(['，請查照。', '，請 查照。', '，詳如說明，請查照。', '，復請查照。', '，請各校踴躍報名參加，請查照。', '，歡迎參加，並惠予公假，請查照轉知。'].map((x) => ['虛構活動' + x, '虛構活動']));
  check('標題：「請查照」「請踴躍報名」等照樣去掉', !cut, cut);
  const keep = run([
    ['有關本府補助貴校虛構經費，如有賸餘款擬調整用於充實設備，請查照。', '本府補助貴校虛構經費，如有賸餘款擬調整用於充實設備'],
    ['虛構需求調查，報名日期展延至115年11月9日，請查照。', '虛構需求調查，報名日期展延至115年11月9日'],
    ['「虛構計畫」修正規定，並自116年1月1日生效，請查照。', '「虛構計畫」修正規定，並自116年1月1日生效'],
    ['虛構教師參加意願調查，請查照。', '虛構教師參加意願調查'],
    ['虛構競賽，參加人員名單，請查照。', '虛構競賽，參加人員名單'],
    ['虛構工程，有需要移植樹木，請查照。', '虛構工程，有需要移植樹木'],
  ]);
  check('標題：後面是真正的內容時留著', !keep, keep);
  const heads = [t('本府訂於116年1月6日召開虛構會議，請查照。'), t('請各校完成虛構填報，請查照。'), t('有關本府召開虛構會議，請查照。'), t('檢送「虛構研習」實施計畫1份，請查照。'), t('為辦理「虛構計畫」一案，請查照。')].join('｜');
  check('標題：開頭的「本府」「請」留著，「有關」「檢送」去掉', heads === '本府訂於116年1月6日召開虛構會議｜請各校完成虛構填報｜本府召開虛構會議｜「虛構研習」｜辦理「虛構計畫」', heads);
  const name = P.mainDocFileName({ subject: '虛'.repeat(120), date: '115年12月1日' }, { includeDocNoInMain: true });
  check('存檔：標題很長時，本文檔名結尾仍是「（公文）」，不超過 94 字', name.endsWith('虛（公文）.pdf') && name.length <= 94, name);
  const t1 = Date.now();
  for (const x of ['虛，請'.repeat(20000), '，請' + ' '.repeat(50000) + 'x', '，請查照'.repeat(5000)]) t(x);
  check('標題：很長、重複很多次也不會卡住', Date.now() - t1 < 1000, `${Date.now() - t1}ms`);
}

console.log(res.join('\n'));
process.exit(res.every((x) => x.startsWith('通過')) ? 0 : 1);
