"""產生彰化縣版外掛（建置方式與補丁改作自 jung915st 的臺中版）：extension/（桃園原版，不改）＋ changhua/（彰化的設定）→ dist/changhua/

用法：
  python tools/build_changhua.py          # 產生 dist/changhua/
  python tools/build_changhua.py --zip    # 另外打包 dist/gongwen-changhua-v版本.zip（GitHub 下載頁，解壓縮後手動安裝）
  python tools/build_changhua.py --store  # 另外打包 dist/store-changhua-v版本.zip（上傳 Chrome 商店用）

原版檔案保持不動，之後合併阿凱老師的更新才不會衝突。
彰化要改的字句都列在 PATCHES，並檢查出現次數；原版改寫後對不上就中止，不會默默做出半套的外掛。
"""
import argparse
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'extension'
CH = ROOT / 'changhua'
OUT = ROOT / 'dist' / 'changhua'
FILES = ['background.js', 'diag.js', 'edms-main.js', 'edms.js', 'odis.js', 'parser.js', 'sign-templates.js']
OWN = ['manifest.json', 'edition.js', 'send-click.js', 'icons.js', 'save-folder.js', 'save.html', 'save.js', 'ui.css', 'gmail-attach.js', 'calendar.js', 'post-common.js', 'news.js', 'news-main.js', 'school.js', 'school-main.js', 'boe-pdf.js', 'boe.js', 'options.html', 'options.js']  # 彰化自己的檔案，整份取代
DIRS = ['vendor']
ODIS = 'https://gdms.chcg.gov.tw/'
EDMS = 'https://edms.chcg.gov.tw/'  # 公文製作視窗
NEWS = 'https://cloudschool.chc.edu.tw/open-news/open-news-news/'  # 雲端學務系統「訊息管理」
SCHOOL = 'https://*.chc.edu.tw/posts/create'  # 校網自帶公告的「新增公告」，只有這一頁
BOE = 'https://newboe.chc.edu.tw/posts/'  # 教育處新雲端「公告簽收」
GMAIL = 'https://mail.google.com/'  # 只給 gmail-attach.js 對自己開的草稿分頁用，不可以放進 content_scripts

# 檔案 → [(原文, 換成, 應出現次數)]
PATCHES = {
    # 兩個開關（設定頁）：沒有設過＝開；設定讀不到時當成關，不會誤送
    'parser.js': [
        # 標題截掉「，請踴躍登記…」後，前面的「，貴校如有需求」只剩半句，也一起去掉
        ("    s = s.replace(/[，,；;]\\s*(?:詳如|詳見|詳|請|敬請|惠請|煩請|務請|歡迎|惠予|並請|如說明|檢附|希|諒請|即請|敬邀|鼓勵|俾|以利|期|特此).*$/, '');\n", '''    s = s.replace(/\\s{2,}/g, ' ');
    s = s.replace(/[，,；;]\\s*(?:詳如|詳見|詳|請|復請|敬請|惠請|煩請|務請|歡迎|惠予|並請|如說明|檢附|希|諒請|即請|敬邀|鼓勵|俾|以利|期|特此).*$/, '');
    for (let i = 0; i < 2; i++) s = s.replace(/[，,；;]\\s?(?:(?:貴校|各校|貴園|貴單位|學校|教師)?(?:(?:如|倘|若)(?:有|需|欲)?\\s?(?:相關)?(?:需求|需要|意願|興趣|意參加|參加)|有(?:意願|興趣|意參加))[^，,；;「」]{0,8}|並?依說明(?:事項|段)?辦理)$/, '');
''', 1),
        # 「本府訂於…」「請各校…」的開頭也是內容；「為…」後面還有句子時留著才通順
        ("      s = s.replace(/^(?:檢送|檢陳|檢附|轉知|轉發|轉送|函轉|函送|有關|關於|為|茲|謹|敬邀|惠請|請|本府|本局|本部|本署|本處)\\s*/, '');\n", '''      s = s.replace(/^(?:檢送|檢陳|檢附|轉知|轉發|轉送|函轉|函送|有關|關於|茲|謹)\\s*/, '');
      if (!/[，,；;]/.test(s)) s = s.replace(/^為\\s*/, '');
''', 1),
        # 標題變長後，本文檔名結尾的「（公文）」不可以被截掉
        ("    let base = (buildTitle(g) || '公文') + '（公文）';\n", "    let base = buildTitle(g) || '公文';\n", 1),
        ("applyFormatTag(sanitizeFileName(base) + '.pdf', !!opts.appendFileType)", "applyFormatTag(sanitizeFileName(base).slice(0, 86) + '（公文）.pdf', !!opts.appendFileType)", 1),
        # 彰化縣府的寫法：「概算表（共2個電子檔） (檔1、檔2)」，一個名稱對多個檔案，依序加 _1、_2
        ('  function parseAttachmentMap(text) {\n    const out = [];\n', "  function parseAttachmentMap(raw) {\n    const text = String(raw || '').replace(/[(（]\\s*共\\s*[0-9０-９一二三四五六七八九十]+\\s*[個份件][^()（）]{0,6}[)）](?=\\s*[(（])/g, '').replace(/(\\.[A-Za-z0-9]{2,5})\\s*([、，,；;])\\s+/g, '$1$2');\n    const out = [];\n", 1),
        ('      out.push({ name, file: m[2].trim() });\n', '      const files = m[2].split(/[、，,；;]/).map((x) => x.trim());\n      if (files.length > 1 && files.every((x) => /\\.[A-Za-z0-9]{2,5}$/.test(x))) files.forEach((file, i) => out.push({ name: name && `${name}_${i + 1}`, file }));\n      else out.push({ name, file: m[2].trim() });\n', 1),
        # 讀不出附件名稱時寫「附件1」，不依檔案類型猜「報名表」「實施計畫」
        ('const label = inferAttachmentLabel(ext, opts.usedNames, topic);', "const label = `附件${hitIdx || ''}`;", 1),
        # 只收網頁連結：公文裡的信箱、電話連結不可以變成校網公告的「相關連結」
        ('for (const lk of pg.links) res.links.push(', "for (const lk of pg.links) if (/^https?:\\/\\//i.test(String(lk.url || '').trim())) res.links.push(", 1),
        # 紙張右邊騎縫章的數字，不可以併進同一行的內文（「112年」變成「112 3年」）
        ('.filter((it) => !(it.x < pg.width * 0.09 ||', '.filter((it) => !(it.x < pg.width * 0.09 || (it.x > pg.width * 0.9 && /^\\d{1,3}$/.test(it.str.trim())) ||', 1),
        # 換行後的「(五)前」是星期五、「第」後面的「一、二項」是條文、「字」後面的「第…號」是文號，都接回上一行，不當成新的項目
        ('      const lvl = markerLevel(l.text);\n', '''      const before = prev ? prev.text.trim() : '';
      const cont = !!prev && !l.first && (/第$/.test(before) || (/字$/.test(before) && /^第\\s*[0-9０-９]/.test(l.text)) ||
        (/日$/.test(before) && prev.right > Math.max(maxRight - l.h * 4, l.pageW * 0.78) && /^[(（][一二三四五六日][)）](?:[前止至起、，。；及與和上下中晚]|$)/.test(l.text)) ||
        /^[（(](?:https?:|www\\.)/.test(l.text));
      const lvl = cont ? 0 : markerLevel(l.text);
''', 1),
        ('if (urlCont) {', 'if (urlCont || cont) {', 1),
        # 「17:00前請至google表單https://…」：時間和「前請至」留在連結外面
        ('noun[1].match(/^(?:請)?(?:至', 'noun[1].match(/^(?:[0-9]{0,2}(?:前|止|起))?(?:請)?(?:至', 1),
        # 內文換行後，單獨一行的研習代碼、開頭是日期的行，不可以當成頁碼或收文章刪掉：在左半邊、字級和前面的內文相同就保留
        ('    return lines.filter((l) => !isJunkLine(l));\n', '''    const recent = [];
    return lines.filter((l) => {
      const inBody = l.x > l.pageW * 0.09 && l.x < l.pageW * 0.45 && l.y > 60 && l.y < l.pageH - 60;
      if (isJunkLine(l, inBody && recent.some((h) => Math.abs(h - l.h) <= 1))) return false;
      if (inBody && recent.push(l.h) > 5) recent.shift();
      return true;
    });
''', 1),
        ('function isJunkLine(l) {', 'function isJunkLine(l, wrapped) {', 1),
        ('if (/^\\d+$/.test(t)) return true; // 頁碼', 'if (!wrapped && /^\\d+$/.test(t)) return true; // 頁碼', 1),
        ('if (/^\\d{2,3}\\/\\d{1,2}\\/\\d{1,2}/.test(t)) return true; // 收文章時間', 'if (!wrapped && /^\\d{2,3}\\/\\d{1,2}\\/\\d{1,2}/.test(t)) return true; // 收文章時間', 1),
        # 檔名：看不見的字元（從 Word 貼上常有）Chrome 不讓存；太長時縮短主檔名，副檔名和格式標示要完整
        ("  function sanitizeFileName(s) {\n    return String(s).replace(/[\\\\/:*?\"<>|\\r\\n\\t]+/g, '_').replace(/\\s+/g, ' ').trim().slice(0, 90);\n  }\n",
         "  const legalName = (s) => String(s).replace(/[\\\\/:*?\"<>|\\r\\n\\t]+/g, '_').replace(/[\\p{Cc}\\p{Cf}]+/gu, '').replace(/\\s+/g, ' ').trim();\n  function sanitizeFileName(s) {\n    return legalName(s).slice(0, 90);\n  }\n  function fitFileName(s, n = 90) {\n    const t = legalName(s);\n    const ext = (t.match(/\\.[A-Za-z0-9]{1,8}$/) || [''])[0];\n    return t.length <= n ? t : t.slice(0, n - ext.length).trim() + ext;\n  }\n", 1),
        ('    return sanitizeFileName(stem.trim() + tag) + ext;\n', '    return sanitizeFileName(stem) + tag + ext;\n', 1),
        ('renameAttachment, sanitizeFileName, isMainDocName,', 'renameAttachment, sanitizeFileName, fitFileName, isMainDocName,', 1),
        ("      .replace(/[\\\\/:*?\"<>|\\r\\n\\t]+/g, '_')\n      .replace(/\\s+/g, '')\n", "      .replace(/[\\\\/:*?\"<>|\\r\\n\\t]+/g, '_')\n      .replace(/[\\p{Cc}\\p{Cf}]+/gu, '')\n      .replace(/\\s+/g, '')\n", 1),
    ],
    'sign-templates.js': [
        # 檔號或範本刪光後，開著的頁面也不能繼續用舊的
        ('    if (!ok) return;\n', '    if (!ok) {\n      if (cfg && Array.isArray(cfg.classes) && !cfg.classes.length) classes.length = 0;\n      if (cfg && [cfg.classes, cfg.templates].some((x) => Array.isArray(x) && !x.length)) root.GW_CONFIGURED = false;\n      return;\n    }\n', 1),
        ('  root.GW_ALLOW_DECISION_SEND = !!D.allowDecisionSend;\n', '  root.GW_ALLOW_DECISION_SEND = !!D.allowDecisionSend;\n  root.GW_AUTO_SEND = false;\n  root.GW_ONE_CLICK_ARCHIVE = false;\n', 1),
        ('  function apply(cfg) {\n', '  function apply(cfg) {\n    root.GW_AUTO_SEND = !(cfg && cfg.autoSend === false);\n    root.GW_ONE_CLICK_ARCHIVE = !(cfg && cfg.oneClickArchive === false);\n', 1),
    ],
    'background.js': [
        # 教育處公告可能沒有附件，「列印公告」頁又讀不到：送校網照樣帶標題和內容過去，沒有檔案就不存檔
        ("  if (!files.length) throw new Error('沒有收到檔案');", "  if (!files.length && !(action === 'post' && meta.g)) throw new Error('沒有收到檔案');", 1),
        ("(action === 'post' && cfg.saveCopy !== false)", "(action === 'post' && files.length && !(cfg.gwConfig && cfg.gwConfig.saveOnPost === false))", 1),
        ('  const draft = P.buildEmailDraft(g, meta, renamed.map((x) => x.name), skipped);', '  const draft = gwWithEvents(P.buildEmailDraft(g, meta, renamed.filter((x) => !x.isMain).map((x) => x.name), skipped), g, meta);', 1),
        ('draft: P.buildEmailDraft(g, meta, kept, skipped) }', 'draft: gwWithEvents(P.buildEmailDraft(g, meta, kept, skipped), g, meta) }', 1),
        ("['unit', 'parent', 'cls'].includes(fix.field)", "['unit', 'parent', 'cls', 'groups'].includes(fix.field)", 1),
        ("const ODIS_URL = 'https://odis.tycg.gov.tw/';", f"const ODIS_URL = '{ODIS}';", 1),
        # 送校網：雲端學務系統各校同一個網址；校網自帶公告的學校用設定頁填的校網網址
        # 教育處公告：boe.js 已經整理好內容（meta.g），不從附件裡找本文；公告內容的 PDF 只給存檔用
        ("  const parsed = await chineseNames(files, { ...nameOpts, fallbackDate: meta && meta.date });", "  const parsed = meta && meta.g ? { names: files.map((f) => f.name), g: meta.g } : await chineseNames(files, { ...nameOpts, fallbackDate: meta && meta.date });", 1),
        ("  const kept = [];\n  const skipped = [];\n  let main = null;\n  let g = null;\n  for (const f of files) {\n", "  const kept = [];\n  const skipped = [];\n  let main = null;\n  let g = meta.g || null;\n  for (const f of files) {\n    if (f.body) continue;\n", 1),
        ("    if (!main && P.isMainDocName(f.name)) main = f;\n", "    if (!main && !meta.g && P.isMainDocName(f.name)) main = f;\n", 1),
        ("  if (!main && kept.length) main = kept.find(", "  if (!main && !meta.g && kept.length) main = kept.find(", 1),
        ("type: f.type || 'application/octet-stream', isMain: f === main });", "type: f.type || 'application/octet-stream', isMain: f === main || !!f.main });", 1),
        # 轉寄：把附件放進外掛自己開的 Gmail 草稿
        ("try { importScripts('parser.js'); }", "importScripts('gmail-attach.js', 'calendar.js');\ntry { importScripts('parser.js'); }", 1),
        ("    : msg && msg.type === 'GW_TAKE' ? handleTake()\n", "    : msg && msg.type === 'GW_TAKE' ? handleTake()\n    : msg && msg.type === 'GW_GMAIL_ATTACH' ? gwGmailAttach(msg, sender)\n", 1),
        # 轉寄附件：存完後打開資料夾，方便拖進信裡
        ("async function saveEmailFiles(msg) {\n", "async function revealDownload(id) {\n  for (let i = 0; i < 25; i++) {\n    const [d] = await chrome.downloads.search({ id });\n    if (!d || d.state === 'interrupted') return false;\n    if (d.state === 'complete') { chrome.downloads.show(id); return true; }\n    await new Promise((r) => setTimeout(r, 200));\n  }\n  return false;\n}\nasync function saveEmailFiles(msg) {\n  if (msg && msg.revealId) return { ok: true, shown: await revealDownload(msg.revealId).catch(() => false) };\n  let lastId = 0;\n", 1),
        ("    await chrome.downloads.download({\n      url: `data:${f.type || 'application/octet-stream'};base64,${f.b64}`,\n      filename: `${folder}/${names[i]}`,\n      conflictAction: 'uniquify',", "    lastId = await chrome.downloads.download({\n      url: `data:${f.type || 'application/octet-stream'};base64,${f.b64}`,\n      filename: `${folder}/${names[i]}`,\n      conflictAction: 'uniquify',", 1),
        ("  return { ok: true, saved: n, folder };\n}\n\nasync function emailFromText", "  const shown = !!(msg.reveal && lastId) && await revealDownload(lastId).catch(() => false);\n  return { ok: true, saved: n, folder, lastId, shown };\n}\n\nasync function emailFromText", 1),
        ("    await forgetWrongOffice(cfg, cfg.gwConfig && cfg.gwConfig.office);\n    targetUrl = resolveCreateUrl(cfg, DEFAULT_CREATE_URL);\n", "    const school = !!cfg.gwConfig && cfg.gwConfig.postSite === 'school';\n    targetUrl = school ? gwSchoolOrigin(cfg.gwConfig.schoolUrl) : EDITION.newsUrl;\n    if (!targetUrl) throw new Error('請先到「我的設定」填好校網網址');\n    if (school) targetUrl += '/posts/create';\n", 1),
        ("    targetUrl = await ensureFullNewsCreateUrl(targetUrl, cfg.gwConfig && cfg.gwConfig.office);\n", '', 1),
        (r'edms\.tycg\.gov\.tw', r'edms\.chcg\.gov\.tw', 3),
        # 存到自己選的資料夾（save-folder.js）；沒有選就照舊存到「下載」
        ("importScripts('gmail-attach.js', 'calendar.js');", "importScripts('gmail-attach.js', 'calendar.js', 'save-folder.js', 'send-click.js');", 1),
        ("msg.type === 'GW_CLOSE_EDITOR' ? closeEditor(sender)\n", "msg.type === 'GW_CLOSE_EDITOR' ? closeEditor(sender)\n            : msg && msg.type === 'GW_TRUSTED_CLICK' ? gwTrustedClick(msg, sender)\n", 1),
        ("  let n = 0;\n  for (const [i, f] of files.entries()) {\n", "  const own = await GW_FOLDER.store(folder, files.map((f, i) => ({ ...f, name: names[i] })));\n  if (own) return { ...own, folder };\n  let n = 0;\n  for (const [i, f] of files.entries()) {\n", 1),
        ("    ({ saved, folder } = await saveCopies(meta, files, nameOpts));\n", "    // 送校網時存檔失敗不擋公告，另外說明\n    try { own = await saveCopies(meta, files, nameOpts); ({ saved, folder } = own); } catch (e) { if (action !== 'post') throw e; own = { saveError: e.message }; }\n", 1),
        ("  let saved = 0;\n  let folder = '';\n", "  let saved = 0;\n  let folder = '';\n  let own = {};\n", 1),
        ("  return { ok: true, saved, folder };\n}\n", "  if (own.asking) await GW_FOLDER.ask();\n  return { ok: true, saved, folder, where: own.where || '', asking: !!own.asking, saveError: own.saveError || '' };\n}\n", 1),
        ("  let n = 0;\n  for (let i = 0; i < files.length; i++) {\n    const f = files[i];\n    if (!f || !f.b64) continue;\n    lastId", "  const own = await GW_FOLDER.store(folder, files.map((f, i) => ({ ...f, name: names[i] })).filter((f) => f.b64), true);\n  if (own && own.asking) await GW_FOLDER.ask();\n  if (own) return { ok: true, folder, ...own };\n  let n = 0;\n  for (let i = 0; i < files.length; i++) {\n    const f = files[i];\n    if (!f || !f.b64) continue;\n    lastId", 1),
        # 檔名太長時縮短主檔名，副檔名要留著
        ("function shortTitle(meta) {\n", "const cleanName = (s) => (self.GongwenParser ? self.GongwenParser.fitFileName(clean(s, 999), 120) : clean(s, 120));\n\nfunction shortTitle(meta) {\n", 1),
        ('parsed.names.map((n) => clean(n, 120))', 'parsed.names.map(cleanName)', 1),
        ('renamed.map((x) => clean(x.name, 120))', 'renamed.map((x) => cleanName(x.name))', 1),
        ('files.map((f) => clean(f.name, 120))', 'files.map((f) => cleanName(f.name))', 1),
        # 資料夾名稱沒有文號時，同一天、同主旨的兩份公文會放在一起：同名的檔案加編號，不蓋掉另一份的
        ("  const own = await GW_FOLDER.store(folder, files.map((f, i) => ({ ...f, name: names[i] })));\n", "  const shared = /^date_(title|subject)$/.test(nameOpts.saveFolderFormat);\n  const own = await GW_FOLDER.store(folder, files.map((f, i) => ({ ...f, name: names[i] })), shared);\n", 1),
        ("      conflictAction: 'overwrite',\n", "      conflictAction: shared ? 'uniquify' : 'overwrite',\n", 1),
        # 轉寄：附件同名時不能用檔名找原檔，改記第幾個
        ('renamed.push({ origName: f.name,', 'renamed.push({ from: files.indexOf(f),', 2),
        # 公文製作視窗讀到的是本校收文文號，不可以寫成「發文字號」
        ("    docNo: meta.docNo || '',\n    speed:", "    docNo: '',\n    speed:", 1),
        # 連續送好幾份時，每個分頁只拿自己的那一份：編號寫在網址後面
        ("s.clear(); return s.put({ id,", "s.delete(IDBKeyRange.upperBound(id - MAX_AGE_MS)); return s.put({ id,", 1),
        ("targetUrl + '#gongwen-handoff' });\n", "`${targetUrl}#gongwen-handoff-${id}` });\n    own.id = id;\n", 1),
        ("asking: !!own.asking, saveError: own.saveError || '' };", "asking: !!own.asking, saveError: own.saveError || '', id: own.id };", 1),
        ("async function handleTake() {\n", "async function handleTake(msg) {\n", 1),
        ("  if (!pendingHandoff) return { ok: true, files: [] };\n", "  const id = Number(msg.id) || pendingHandoff;\n  if (!id) return { ok: true, files: [] };\n", 1),
        ("s.get(pendingHandoff)", "s.get(id)", 1),
        ("s.delete(pendingHandoff)", "s.delete(id)", 1),
        ("  await chrome.storage.local.remove('pendingHandoff');\n  if (!rec ||", "  if (id === pendingHandoff) await chrome.storage.local.remove('pendingHandoff');\n  if (!rec ||", 1),
        ("msg.type === 'GW_TAKE' ? handleTake()", "msg.type === 'GW_TAKE' ? handleTake(msg)", 1),
    ],
    'edms-main.js': [
        # 這一段畫在檔號小視窗（iframe）裡，icons.js 進不去，直接不放圖示
        ("txt.textContent = '📥 點好下方", "txt.textContent = '點好下方", 1),
        ("txt.textContent = '⚠ 請先點選", "txt.textContent = '請先點選", 1),
        ("txt.textContent = `⏳ 正在儲存", "txt.textContent = `正在儲存", 1),
        ("ev.data.ok ? `✓ ${ev.data.msg}` : `⚠ ${ev.data.msg}`", "ev.data.ok ? ev.data.msg : `沒有存成功：${ev.data.msg}`", 1),
        ('edms.tycg.gov.tw/DocEditorHome', 'edms.chcg.gov.tw/DocEditorHome', 1),
        ('const job = ev.data.job || {};', 'const job = { ...ev.data.job, sendOnly: false };', 1),
        # 不留意見，直接傳送：不碰便簽、檔號、決行層級，也不另外按「儲存」
        ('      preflightGuard();\n      await waitFor(() => window.CKEDITOR &&', "      if (job.direct) {\n        steps.push('不留意見');\n        await waitFor(() => document.readyState === 'complete' && !inPostBack(window), 20000);\n        preflightGuard();\n        if (!(await waitFor(() => hasTopMenuReady('傳送'), 15000))) throw new Error('這份公文的上方選單沒有「傳送」，便簽和檔號都沒有更動，請自己處理');\n        const to = await sendNext('傳送', (evn, user) => checkSendSignTarget(evn, user, job, readCurrentLevel()), '');\n        steps.push('傳送');\n        reply(true, to);\n        return;\n      }\n      preflightGuard();\n      await waitFor(() => window.CKEDITOR &&", 1),
        # 檔號是便簽上原本的：公文系統說檔號有問題時停手，不換成自己的常用檔號
        ("const to = await sendSign(job); steps.push('傳送');", "const to = await sendSign(keepFileNo ? { ...job, fileNoKept: true } : job); steps.push('傳送');", 1),
        ("    const steps = [];\n    const reply = (ok, msg, fix, cancelled) => window.postMessage({ type: 'GW_SIGN_DONE'", "    const steps = [];\n    let keepFileNo = false;\n    const reply = (ok, msg, fix, cancelled) => window.postMessage({ type: 'GW_SIGN_DONE'", 1),
        ('      if (isUnfiled) {\n        const alt', "      if (job && job.fileNoKept && (isUnfiled || !(err.fatal || err.alertText))) {\n        throw new Error(where + '時公文系統說「' + text + '」：這是便簽上原本的檔號，外掛沒有更動，請先跟承辦人確認');\n      }\n      if (isUnfiled) {\n        const alt", 1),
        # 「傳送」原本就在畫面上：公文系統還在存檔就等它存完，存檔失敗就停手
        ('  function saveDocNow() {\n', '''  function watchSave() {
    const st = { sent: 0, done: 0, failed: false, at: 0, stop() {} };
    const $j = window.jQuery;
    if (!$j || !$j.fn || !$j.fn.on) return st;
    const mine = (o) => /saveDoc/i.test(String((o && o.url) || ''));
    const doc = $j(document).off('.gwSave');
    doc.on('ajaxSend.gwSave', (e, x, o) => { if (mine(o)) st.sent += 1; });
    doc.on('ajaxComplete.gwSave', (e, x, o) => {
      if (!mine(o)) return;
      st.done += 1;
      st.at = Date.now();
      if (!(x && x.status >= 200 && x.status < 400)) st.failed = true;
    });
    st.stop = () => doc.off('.gwSave');
    return st;
  }
  // 存檔，並回報結果：result() 是 ok、bad，或空白（還沒存完，或看不出來）。空白時不可以傳送
  function startSave() {
    const fm = window.docFileManage;
    const $j = window.jQuery;
    if (fm && fm.Edit_Mode === 'ReadOnly' && fm.Open_Mode !== 'ReSend') throw new Error('這份公文目前是唯讀，不能存檔，所以沒有傳送');
    const seen = watchSave();
    const canTell = !!(fm && typeof fm.saveDoc === 'function' && $j && typeof $j.Deferred === 'function');
    let told = '';
    if (canTell) {
      try { $j.when($j.Deferred((x) => fm.saveDoc(1, x))).then(() => { told = 'ok'; }, () => { told = 'bad'; }); } catch (e) { told = 'bad'; }
    } else clickTopMenu('儲存');
    const result = () => {
      if (told || !seen.sent || seen.sent !== seen.done) return told;
      if (seen.failed) return 'bad';
      return !canTell || Date.now() - seen.at > 3000 ? 'ok' : ''; // 存檔請求已經成功，系統卻沒有回報：多等 3 秒
    };
    return { result, stop: seen.stop };
  }
  function saveDocNow() {
''', 1),
        ('      await saveDocNow();\n', '      const saving = startSave();\n', 1),
        ('      await sleep(1000);\n      const postErr =', '      const saved = await waitFor(() => saving.result(), 30000);\n      saving.stop();\n      await sleep(1000);\n      const postErr =', 1),
        ("      try {\n        return await sendNext('傳送', check, '傳送：');", "      if (saved !== 'ok') throw new Error((saved ? '存檔沒有成功' : '看不出有沒有存好') + '，所以沒有傳送。請自己按「儲存」，確認後再按「傳送」');\n      try {\n        return await sendNext('傳送', check, '傳送：');", 1),
        # 第二、三層決行由主任決定，系統預設的對象卻可能是校長：停下來讓使用者確認
        ("    return !user ? '傳送對象是空的，請自己選好後傳送' : '';\n", '''    const lv = String(pageLevel || (job && !job.fileNoKept && job.level) || '').trim();
    if (/^(陳核|核稿)/.test(evn) && /校長/.test(user) && /^第[二三]層決行$/.test(lv)) {
      return `便簽是「${lv}」，但傳送對象是校長，還沒有送出。主任要自己決行，請把「傳送方式」改成「決行」再按「確定」；確實要給校長看，直接按「確定」`;
    }
    return !user ? '傳送對象是空的，請自己選好後傳送' : '';
''', 1),
        # 便簽沒有檔號時只填不傳送，讓使用者先選檔號
        ("      if (job.autoSend) {\n        await sleep(800);", "      if (job.autoSend && !steps.includes('檔號未填')) {\n        await sleep(800);", 1),
        # 會辦意見：這份便簽已經有檔號（或沒有檔號欄位）就不動檔號和決行層級；已經有內容就停手，不換掉
        ("        if (!job.fileClass) throw needFix(",
         "        if (job.review) await waitFor(() => keepYear(), 1500); // 原本的檔號可能晚一點才載入\n        const keepNo = !!job.review && (!!keepYear() || !sideBtn(/^檔\\s*號$/));\n        if (!job.review && !job.fileClass) throw needFix(", 1),
        ("        await setFileNo(job.fileClass, job.caseNo || '01'); steps.push('檔號');\n        await setLevel(job.level || '第二層決行'); steps.push('決行層級');\n",
         "        if (keepNo) { keepFileNo = true; steps.push('檔號未更動', '決行層級未更動'); }\n        else {\n          if (job.fileClass) { await setFileNo(job.fileClass, job.caseNo || '01'); steps.push('檔號'); } else steps.push('檔號未填');\n          await setLevel(job.level || '第二層決行'); steps.push('決行層級');\n        }\n", 1),
        ("    const yes = window.confirm('這份公文的便簽已經寫了內容：",
         "    if (job.review) throw Object.assign(new Error('這份便簽已經有內容，會辦意見沒有填入，原本的內容沒有改動。請自己加上意見'), { gwCancelled: true });\n    const yes = window.confirm('這份公文的便簽已經寫了內容：", 1),
        ('（請確認這份是否為主辦公文，受會／決行／唯讀公文沒有新增便簽按鈕）', '（決行、已送出或唯讀的公文沒有這個按鈕）', 1),
        ("btn.style.cssText = 'border:0;", "btn.style.cssText = 'height:auto;opacity:1;filter:none;border:0;", 1),
        # 自動傳送與一鍵歸檔。彰化按「確定」後視窗不會自己關，會顯示「傳送成功!!」（依決行公文歸檔的操作紀錄），看到它才算送出
        ("  // 偵測公文系統彈出的其他警告視窗", """  const SENT_RE = /(?:傳送|歸檔|送件)成功/;
  const SAVED_RE = /^(?:公文)?(?:儲存|存檔)(?:成功|完成)[!！。]*$/; // 只是告知存好了，不當成錯誤
  function sentOk() {
    const docs = [];
    const add = (win) => {
      try { docs.push(win.document); for (let i = 0; i < win.frames.length; i++) add(win.frames[i]); } catch (e) { /* 跨網域略過 */ }
    };
    add(window);
    return docs.some((d) => d.body && SENT_RE.test(d.body.textContent) && [...d.body.querySelectorAll('*')].some((el) => {
      if (/^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(el.tagName)) return false;
      const t = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join('').trim();
      return t.length <= 30 && SENT_RE.test(t) && !/[未不]|失敗/.test(t) && visible(el);
    }));
  }
  let sendConfirmed = false; // 這次有沒有看到公文系統說傳送成功
  // 偵測公文系統彈出的其他警告視窗""", 1),
        ("        .find((e) => visible(e) && (e.textContent || '').trim());\n      if (el) return", "        .find((e) => visible(e) && (e.textContent || '').trim() && !SAVED_RE.test(e.textContent.trim()));\n      if (el) return", 1),
        ("        if (txt) return { alertText: txt, close", "        if (txt && !SAVED_RE.test(txt)) return { alertText: txt, close", 1),
        ('（請改點左下角藍色「🗄 一鍵歸檔」）', '（請改點左下角藍色「🗄 歸檔」）', 1),
        ("  async function sendNext(menuText, check, note) {\n", "  async function sendNext(menuText, check, note) {\n    sendConfirmed = false;\n", 1),
        ("    let pressedOk = false;\n", "    let pressedOk = false;\n    let everPressed = false;\n", 1),
        ("      pressedOk = true;\n", "      pressedOk = true;\n      everPressed = true;\n", 1),
        ("    const hadMenuBefore = hasTopMenu(menuText);\n", "    const hadMenuBefore = hasTopMenu(menuText);\n    const sentBefore = sentOk();\n", 1),
        ("      const auto = await trustedClickOk(f);\n      if (auto.ok) markSubmitting();\n", "      const auto = pinReady ? await trustedClickOk(f, () => everPressed) : { ok: false, error: '憑證 PIN 碼要您自己輸入（可勾「記住pin碼」）' };\n", 1),
        ('`已核對：${what}、PIN 已記住。自動按確定沒成功（${auto.error}），請按紅框的「確定」完成簽章送出。`',
         '`已核對：${what}。還沒有送出：${auto.error}。要送出請自己按紅框的「確定」，不要就按「離開」。`', 1),
        ("        const al = anySystemAlert();\n        if (al && al.alertText && al.alertText !== prevAlertText) return { alert: al.alertText };\n",
         "        if (everPressed && !sentBefore && sentOk()) { sendConfirmed = true; return { done: true }; }\n        const al = anySystemAlert();\n        if (al && al.alertText && al.alertText !== prevAlertText) return { alert: al.alertText };\n", 1),
        ("    if (!pressedOk) throw new Error('已離開", "    if (!sendConfirmed && !pressedOk && everPressed) throw new Error('按過「確定」又按了「離開」，不確定有沒有送出，請回清單確認');\n    if (!sendConfirmed && !pressedOk) throw new Error('已離開", 1),
        ('（處室主任若常做第二層決行，可在「我的設定」勾選「允許第二層自動決行」）', '', 1),
        ("steps, fix, cancelled: !!cancelled }, '*');", "steps, fix, cancelled: !!cancelled, confirmed: sendConfirmed }, '*');", 1),
        ("{ type: 'GW_ARCHIVE_DONE', ok: true, msg: '' }", "{ type: 'GW_ARCHIVE_DONE', ok: true, msg: '', confirmed: sendConfirmed }", 1),
    ],
    'edms.js': [
        ("  const shadow = host.attachShadow({ mode: 'open' });\n", "  const shadow = host.attachShadow({ mode: 'open' });\n  if (globalThis.GW_ICONS) globalThis.GW_ICONS.watch(shadow, true);\n", 1),
        # 寫信網址長度同 odis.js
        ("      const body = draft.plainBody.length > 1500 ? draft.plainBody.slice(0, 1480) + '\\n…（完整內容請按「複製內文」貼上）' : draft.plainBody;\n      return {\n        gmail: `https://mail.google.com/mail/?view=cm&fs=1${to ? '&to=' + encodeURIComponent(to) : ''}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,\n        mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,\n      };\n",
         '      return globalThis.gwMailUrls(to, su, draft.plainBody, copied);\n', 1),
        ('    const buildUrls = () => {\n', '    const buildUrls = (copied) => {\n', 1),
        ("      await copyIt();\n      markEmailUsed();\n      window.open(buildUrls().gmail, '_blank', 'noopener');\n      st.textContent = '✓ 已開啟 Gmail 並預填主旨／內文（完整排版內文已複製）';\n",
         "      const u = buildUrls(await copyIt());\n      markEmailUsed();\n      window.open(u.gmail, '_blank', 'noopener');\n      st.textContent = u.gmailLong ? '✓ 已開啟 Gmail，主旨已填好。內文較長，請在信裡按 Ctrl+V 貼上' : '✓ 已開啟 Gmail 並預填主旨／內文（完整排版內文已複製）';\n", 1),
        # 預設信箱：見 odis.js 的備註
        ('        <button type="button" class="em-btn em-mailto">預設信箱開啟</button>\n', '', 1),
        ("    back.querySelector('.em-mailto').addEventListener('click', async () => {\n      await copyIt();\n      markEmailUsed();\n      location.href = buildUrls().mailto;\n    });\n", '', 1),
        ('        ${draft.calendar && draft.calendar.url ? `<button type="button" class="em-btn em-cal" title="加入 Google 日曆（${esc(draft.calendar.dateLabel || \'\')}）">📅 加入日曆</button>` : \'\'}',
         '        ${(draft.events || []).length ? `<button type="button" class="em-btn em-cal" title="把公文裡的日期加入 Google 日曆">📅 加入日曆${draft.events.length > 1 ? `（${draft.events.length}）` : \'\'}</button>` : \'\'}', 1),
        ("    if (calBtn && draft.calendar && draft.calendar.url) {\n      calBtn.addEventListener('click', () => {\n        window.open(draft.calendar.url, '_blank', 'noopener');\n        st.textContent = `✓ 已開啟 Google 日曆草稿（${draft.calendar.dateLabel}），確認後按「儲存」即可！`;\n      });\n    }\n",
         "    if (calBtn) globalThis.gwCalendarPicker(document, calBtn, st, draft.events);\n", 1),
        ('若需夾帶完整附件 PDF，也可回公文清單點「✉ 轉寄」', '這裡只有文字，不含附件；要附件請回公文清單點「✉ 轉寄」', 1),
        ('edms.tycg.gov.tw/DocEditorHome', 'edms.chcg.gov.tw/DocEditorHome', 1),
        # 自動傳送：勾不勾照設定頁的開關（會辦每次都不勾），選單裡改的只管這一份；開關關掉就不顯示
        ('  let savedSignAutoSend = true;\n', '', 1),
        ("    if (cb) cb.checked = panelTab === 'review' ? false : savedSignAutoSend;\n", "    if (cb) { cb.checked = panelTab !== 'review' && !!globalThis.GW_AUTO_SEND; cb.closest('label').style.display = globalThis.GW_AUTO_SEND ? '' : 'none'; }\n", 1),
        ('    // 「自動傳送」的記憶只給擬辦範本用；會辦／核稿意見預設不勾，不改動主辦設定\n    if (!isRv) {\n      savedSignAutoSend = autoSend;\n      try { chrome.storage.local.set({ signAutoSend: autoSend }); } catch (err) { /* ignore */ }\n    }\n', '', 1),
        ("  // 「自動傳送」預設打勾（使用者 2026-11-06 要求一次到位），記住上次的選擇\n  try {\n    chrome.storage.local.get('signAutoSend').then((r) => {\n      savedSignAutoSend = r.signAutoSend !== false;\n      syncAutoCheckbox();\n    });\n  } catch (e) { savedSignAutoSend = true; syncAutoCheckbox(); }\n", "  globalThis.GW_CONFIG_READY.then(syncAutoCheckbox);\n  globalThis.addEventListener('gw-config-changed', syncAutoCheckbox);\n", 1),
        ('      const { pendingSign: job, pendingSendOnly: so } = await', '      await globalThis.GW_CONFIG_READY;\n      const { pendingSign: job, pendingSendOnly: so } = await', 1),
        ('      const { pendingArchive: job } = await', '      await globalThis.GW_CONFIG_READY;\n      const { pendingArchive: job } = await', 1),
        ('    if (running) return;\n    running = true;\n', '    if (running) return;\n    running = true;\n    if (!globalThis.GW_AUTO_SEND) job = { ...job, autoSend: false };\n', 1),
        ('say(job.sendOnly ?', "toast.classList.toggle('low', signSending); // 不擋住傳送視窗\n    say(job.sendOnly ?", 1),
        ("? `✓ 已填好便簽並送出（${ev.data.msg}）。`", "? (ev.data.confirmed ? `✓ 已${direct ? '不留意見' : '填好便簽並'}送出（${ev.data.msg}）。` : `✓ 傳送視窗已關閉（${ev.data.msg}），沒有看到「傳送成功」，請回公文清單確認。`)", 1),
        ('    if (sent) closeEditorSoon();', '    if (sent && ev.data.confirmed) closeEditorSoon();', 1),
        # 會辦不要求先設定常用檔號
        ('    if (!C.length) {\n', '    if (!C.length && !isRv) {\n', 1),
        ("|| {}).value || C[0].cls;\n    const c = C.find((x) => x.cls === cls) || C[0];", "|| {}).value || (C[0] || {}).cls || '';\n    const c = C.find((x) => x.cls === cls) || C[0] || { cls: '', caseNo: '' };", 1),
        ('（檔號 ${job.fileClass}/${job.caseNo}、${job.level}）', "${job.fileClass ? `（檔號 ${job.fileClass}/${job.caseNo}、${job.level}）` : ''}", 1),
        ("reviewKind: isRv ? (t.kind || '') : '',", "review: isRv, reviewKind: isRv ? (t.kind || '') : '',", 1),
        ("'✓ 已填好便簽：檔號、決行層級、內容。請檢查後自己按「儲存」與「傳送」。'", "`✓ 已填好便簽：${ev.data.steps.slice(1).filter((s) => s !== '檔號未填').join('、')}。${ev.data.steps.includes('檔號未填') ? '⚠ 檔號還沒有填，請自己按「檔號」選好。' : ''}請檢查後自己按「儲存」與「傳送」。`", 1),
        ('確認這份在「主辦公文」分頁（受會／決行公文不走簽辦）', '確認這份在「主辦公文」或「受會公文」分頁（會核、決行公文不走簽辦）', 1),
        # 「存進我的設定」只加檔號：其他設定（自動傳送、一鍵歸檔、送校網…）原樣留著
        ("      const nextCfg = {\n        version: 1,\n", "      const nextCfg = {\n        ...(prev || {}),\n        version: 1,\n", 1),
        # 便簽上原本的檔號有問題時，不叫使用者改自己的設定
        ("    const m = String(rawMsg || '');\n", "    const m = String(rawMsg || '');\n    if (/便簽上原本的檔號/.test(m)) return '';\n", 1),
        # 不留意見，直接傳送
        ('    signSending = !!job.autoSend;\n', '    signSending = !!(job.autoSend || job.direct);\n', 1),
        ("    window.postMessage({ type: 'GW_SIGN_FILL', job }, '*');", "    if (job.direct) say('不留意見，直接傳送中…', false, 0);\n    window.postMessage({ type: 'GW_SIGN_FILL', job }, '*');", 1),
        ('    const stoppedAt = ', "    const direct = ev.data.steps[0] === '不留意見';\n    const stoppedAt = direct ? '傳送' : ", 1),
        ('      : `✗ 自動${ev', '      : direct ? `✗ 沒有傳送：${ev.data.msg}` : `✗ 自動${ev', 1),
        ("    const help = ev.data.ok ? '' :", "    const help = ev.data.ok || direct ? '' :", 1),
        ('    const actions = ev.data.ok ? null : [', "    const actions = ev.data.ok ? null : direct ? diagActions({ place: 'sign', msg: ev.data.msg, step: stoppedAt, done: ev.data.steps }) : [", 1),
        # 歸檔：從清單送來的工作，要讀得到文號而且相同才代按；「一鍵歸檔」開關關掉時停在「確定」；看到「傳送成功」才關視窗
        ("archiveText.textContent = '一鍵歸檔';", "archiveText.textContent = '歸檔';", 1),
        ('<span class="fab-text">一鍵歸檔</span>', '<span class="fab-text">歸檔</span>', 1),
        ('aria-label="一鍵歸檔功能引導"', 'aria-label="歸檔功能引導"', 1),
        ('🗄 決行公文可直接一鍵歸檔', '🗄 決行公文可以從這裡歸檔', 1),
        ('點下方按鈕就能自動「傳送歸檔 → 檔管人員」。', '點下方按鈕會走「傳送歸檔 → 檔管人員」。', 1),
        ('立即一鍵歸檔 →', '開始歸檔 →', 1),
        ('title="存查歸檔：自動執行「傳送歸檔 → 檔管人員」並完成確定"', 'title="存查歸檔：傳送歸檔 → 檔管人員"', 1),
        ("    clickAllowed = true;\n    window.postMessage({ type: 'GW_ARCHIVE', docNo }", "    clickAllowed = !docNoOverride || pageDocNo() === docNoOverride;\n    window.postMessage({ type: 'GW_ARCHIVE', docNo }", 1),
        ("if (ev.data.ok) { bumpStat('archive'); closeEditorSoon('archive'); }", "if (ev.data.ok) bumpStat('archive');\n    if (ev.data.ok && ev.data.confirmed) closeEditorSoon();", 1),
        # 傳送視窗開著時，訊息放右下角，不擋住「確定」
        ('      .toast.err {', '      .toast.low { left: auto; right: 18px; top: auto; bottom: 18px; transform: none; width: min(380px, calc(100vw - 32px)); }\n      .toast.err {', 1),
        ("if (ev.data.type === 'GW_ARCHIVE_ASK') say(ev.data.msg, false, 0);", "if (ev.data.type === 'GW_ARCHIVE_ASK') { say(ev.data.msg, false, 0); toast.classList.add('low'); }", 1),
        ('    say(`歸檔中${docNo', "    toast.classList.add('low');\n    say(`歸檔中${docNo", 1),
        ("? '✓ 已送出存查歸檔（檔管人員）。公文系統清單重新整理後，這份會從決行公文消失。'", "? (ev.data.confirmed ? '✓ 已送出存查歸檔（檔管人員）。公文系統清單重新整理後，這份會從決行公文消失。' : '✓ 傳送歸檔視窗已關閉，沒有看到「傳送成功」。請回決行公文清單確認這份已經不在，再關掉這個視窗。')", 1),
        # 彰化版的問題不要送到原作者的許願頁
        ("  const WISH_ACTION = { label: '💬 回報／許願', onClick: () => window.open('https://cagoooo.github.io/Akai/wish/', '_blank', 'noopener,noreferrer') };\n", '', 1),
        ('      WISH_ACTION,\n', '', 1),
        (', WISH_ACTION]', ']', 1),
        ('a@school.tyc.edu.tw, b@school.tyc.edu.tw', 'a@chc.edu.tw, b@chc.edu.tw', 1),
    ],
    'odis.js': [
        # 沒有電子檔可下載時：讀不到清單多半是登出；下載到登入頁不可以當成附件；太大時背景程式收不下（上限 64 MB，base64 多三分之一）
        ("throw new Error('這份公文沒有電子檔（可能是紙本公文）');", "throw new Error('讀不到這份公文的電子檔，可能已經登出，請重新整理清單再試（紙本公文沒有電子檔）');", 1),
        ("    const files = [];\n    for (let i = 0; i < items.length; i++) {\n", "    const files = [];\n    let total = 0;\n    for (let i = 0; i < items.length; i++) {\n", 1),
        ("      if (!buf.byteLength) throw new Error(`「${it.name}」是空檔案`);\n", "      if (!buf.byteLength) throw new Error(`「${it.name}」是空檔案`);\n      if (/\\.(pdf|od[tspg]|docx|xlsx|pptx|zip|7z|rar|jpe?g|png|gif|mp[34])$/i.test(it.name) && /^\\W*<(!doctype|html|head|script)/i.test(new TextDecoder().decode(buf.slice(0, 200)))) throw new Error(`「${it.name}」下載到的是網頁，不是檔案，可能已經登出，請重新整理清單再試`);\n      total += buf.byteLength;\n      if (total > 46 * 1048576) throw new Error('附件合計超過 46 MB，請到公文系統自己下載');\n", 1),
        ("        setMsg('✗ ' + (err && err.message ? err.message : err));\n", "        setMsg('✗ ' + (/failed to fetch/i.test(err && err.message) ? '連不上網站，可能已經登出或網路中斷，請重新整理再試' : err && err.message ? err.message : err));\n", 1),
        # 簽辦或歸檔送出後清單會重新整理：轉寄視窗、簽辦選單開著，或別份公文還在下載時先等
        ("  function refreshCommitList() {\n", "  function working(w) {\n    try {\n      if (w.document.querySelector('#gw-email-modal, .gw-signmenu, .gw-btn.post:disabled')) return true;\n      for (let i = 0; i < w.frames.length; i++) if (working(w.frames[i])) return true;\n    } catch (e) { /* 別的網站的框架 */ }\n    return false;\n  }\n  function whenIdle(fn) { if (working(window)) setTimeout(() => whenIdle(fn), 1000); else fn(); }\n  function refreshCommitList() {\n", 1),
        ('setTimeout(() => refreshCommitList(), 2500);', 'setTimeout(() => whenIdle(refreshCommitList), 2500);', 1),
        ('setTimeout(() => location.reload(), 3500);', 'setTimeout(() => whenIdle(() => location.reload()), 3500);', 1),
        ('placeholder="🔍 篩選', 'placeholder="篩選', 1),  # 輸入框提示放不了 SVG
        # 按鈕上的 emoji 會被 icons.js 換成圖示，不能再拿 textContent 比對，否則會一直重畫
        ("if (btn.textContent !== nextText) btn.textContent = nextText;", "if (btn.dataset.text !== nextText) { btn.dataset.text = nextText; btn.textContent = nextText; }", 1),
        # 教育處公告簽收頁只借用按鈕與轉寄視窗，不執行公文清單的功能
        ("        const { meta, gov, items } = await getJob(setMsg);\n        const files = await downloadFiles(gov, items, setMsg);\n", "        const { meta, gov, items, files: ready, note = '' } = await getJob(setMsg, action);\n        const files = ready || await downloadFiles(gov, items, setMsg);\n", 1),
        ("  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);\n", "  if (location.hostname === 'newboe.chc.edu.tw') { injectStyle(document); globalThis.GW_ODIS = { makeButtons }; }\n  else if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);\n", 1),
        # 收件人群組：沒有群組時顯示設定入口，存好後不用重開視窗
        ("    const groups = Array.isArray(globalThis.GW_EMAIL_GROUPS) ? globalThis.GW_EMAIL_GROUPS : [];\n", '', 1),
        ('        ${groups.length ? `<div class="gw-grp-chips">${groups.map((g, gi) => `<button type="button" class="gw-grp-chip" data-gi="${gi}">＋ ${esc(g.name)}</button>`).join(\'\')}</div>` : \'\'}', '        <div class="gw-grp-chips"></div>', 1),
        ("    back.querySelectorAll('.gw-grp-chip').forEach((chip) => {\n      chip.addEventListener('click', () => {\n        const g = groups[Number(chip.dataset.gi)];\n        if (!g) return;\n        const cur = toInput.value.trim();\n        toInput.value = cur ? `${cur}, ${g.to}` : g.to;\n        status.textContent = `✓ 已加入群組「${g.name}」`;\n      });\n    });\n",
         "    // 群組：在設定頁存好後，開著的視窗會馬上更新；還沒有群組時直接給設定入口\n    const chipBox = back.querySelector('.gw-grp-chips');\n    const renderGroups = () => {\n      const groups = Array.isArray(globalThis.GW_EMAIL_GROUPS) ? globalThis.GW_EMAIL_GROUPS : [];\n      const chip = (text, onClick) => {\n        const b = doc.createElement('button');\n        b.type = 'button'; b.className = 'gw-grp-chip'; b.textContent = text;\n        b.addEventListener('click', onClick);\n        return b;\n      };\n      chipBox.replaceChildren(...groups.map((g) => chip(`＋ ${g.name}`, () => {\n        const cur = toInput.value.trim();\n        toInput.value = cur ? `${cur}, ${g.to}` : g.to;\n        status.textContent = `✓ 已加入群組「${g.name}」`;\n      })), ...(groups.length ? [] : [chip('⚙ 還沒有常用群組，按這裡設定', () => {\n        try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS', fix: { field: 'groups', msg: '填好群組名稱和信箱後，按右下角「儲存」' } }); } catch (e) { status.textContent = '⚠ 外掛剛更新，請重新整理頁面'; }\n      })]));\n    };\n    renderGroups();\n    globalThis.addEventListener('gw-config-changed', function onCfg() {\n      if (back.isConnected) renderGroups();\n      else globalThis.removeEventListener('gw-config-changed', onCfg);\n    });\n", 1),
        # 寫信網址太長會被 Google 拒絕（400），長度由 edition.js 的 gwMailUrls 控制
        ("      const body = draft.plainBody.length > 1500 ? draft.plainBody.slice(0, 1480) + '\\n…（完整內容請點「複製內文」貼上）' : draft.plainBody;\n      return {\n        gmail: `https://mail.google.com/mail/?view=cm&fs=1${to ? '&to=' + encodeURIComponent(to) : ''}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,\n        mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,\n      };\n",
         '      return globalThis.gwMailUrls(to, su, draft.plainBody, copied);\n', 1),
        ('    const buildUrls = () => {\n', '    const buildUrls = (copied) => {\n', 1),
        ('（odis.tycg.gov.tw）', '（gdms.chcg.gov.tw）', 1),
        # 以下三項依 2026-12-28 登入後的實際清單調整
        # 沒有電子檔的公文沒有「存檔」等按鈕，但限辦提醒和複製清單不能漏掉它
        ("  function markDueDates(doc) {\n", "  function listRows(doc) {\n    return [...doc.querySelectorAll('tr')].filter((tr) => !tr.querySelector('table') && (tr.querySelector('.gw-btns') || tr.querySelector(SEL_EDMS_OPEN)));\n  }\n  function markDueDates(doc) {\n", 1),
        ("    for (const w of doc.querySelectorAll('.gw-btns')) {\n      const tr = w.closest('tr');\n      if (!tr || tr.querySelector('table')) continue;\n", "    for (const tr of listRows(doc)) {\n", 1),
        ("    for (const w of doc.querySelectorAll('.gw-btns')) {\n      const tr = w.closest('tr');\n      if (!tr) continue;\n      const mt = rowMeta(tr);\n", "    for (const tr of listRows(doc)) {\n      const mt = rowMeta(tr);\n", 1),
        # 彰化的 GDMS_STYLE.css 把所有 button 設成高 22px、透明度 0.6，選單會壓扁變淡；只還原外掛自己的按鈕
        ("    st.textContent = `\n      .gw-btns {", "    st.textContent = `\n      button[class*=\"gw-\"], :is(.gw-reload-bar, .gw-odis-updated, .gw-odis-done, .gw-more-menu) button { height: auto; opacity: 1; filter: none; }\n      .gw-mbtn:disabled { opacity: .5; }\n      .gw-modal-h > span { color: inherit; font: inherit; }\n      .gw-btns {", 1),
        # 「預設信箱開啟」2026-12-28 依使用者意見移除：mailto 網址上限短（約 150 字）、帶不了附件，預設信箱是 Gmail 時還不如直接開 Gmail。
        # 以後要恢復：一定要用 window.open 開新分頁（清單在框架裡），網址不超過 2,000 字元。
        ('        <button type="button" class="gw-mbtn" id="gw-em-mailto">預設信箱開啟</button>\n', '', 1),
        # 加入日曆：多天、多個日期、截止日、地點，見 changhua/calendar.js
        ('        ${draft.calendar && draft.calendar.url ? `<button type="button" class="gw-mbtn" id="gw-em-cal" title="加入 Google 日曆（${esc(draft.calendar.dateLabel || \'\')}）">📅 加入日曆</button>` : \'\'}',
         '        ${(draft.events || []).length ? `<button type="button" class="gw-mbtn" id="gw-em-cal" title="把公文裡的日期加入 Google 日曆">📅 加入日曆${draft.events.length > 1 ? `（${draft.events.length}）` : \'\'}</button>` : \'\'}', 1),
        ("    if (calBtn && draft.calendar && draft.calendar.url) {\n      calBtn.addEventListener('click', () => {\n        window.open(draft.calendar.url, '_blank', 'noopener');\n        status.textContent = `✓ 已開啟 Google 日曆草稿（${draft.calendar.dateLabel}），確認後按「儲存」即可！`;\n      });\n    }\n",
         "    if (calBtn) globalThis.gwCalendarPicker(document, calBtn, status, draft.events);\n", 1),
        # 轉寄：Gmail 草稿自動放附件（gmail-attach.js）；放不進去時，存好附件並打開資料夾
        ("    back.querySelector('#gw-em-save').addEventListener('click', async () => {\n      const picked = selected.filter((x) => x.include).map((x) => {\n        const orig = rawFiles.find((r) => r.name === x.origName);\n        return orig ? { name: x.name, type: x.type, b64: orig.b64 } : null;\n      }).filter(Boolean);\n      if (!picked.length) { status.textContent = '請先勾選至少 1 個附件'; return; }\n      status.textContent = '存檔中…';\n      chrome.runtime.sendMessage({ type: 'GW_SAVE_EMAIL_FILES', subject: subjInput.value, files: picked }, (r) => {\n        if (chrome.runtime.lastError || !r || !r.ok) {\n          status.textContent = '✗ 存檔失敗：' + ((r && r.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || '');\n          return;\n        }\n        status.textContent = `✓ 已存 ${r.saved} 份附件到「下載／${r.folder}」，可直接拖進寫信視窗！`;\n      });\n    });\n    back.querySelector('#gw-em-gmail').addEventListener('click', async () => {\n      await copyRichEmail(draft);\n      markEmailUsed();\n      window.open(buildUrls().gmail, '_blank', 'noopener');\n      status.textContent = '✓ 已開啟 Gmail 並預填主旨／內文（完整排版內文也已先複製好！）';\n    });\n    back.querySelector('#gw-em-mailto').addEventListener('click', async () => {\n      await copyRichEmail(draft);\n      markEmailUsed();\n      location.href = buildUrls().mailto;\n    });\n",
         "    const send = (m) => new Promise((resolve) => {\n      chrome.runtime.sendMessage(m, (x) => {\n        const err = chrome.runtime.lastError;\n        resolve(err ? { ok: false, error: err.message } : x || { ok: false, error: '擴充功能沒有回應' });\n      });\n    });\n    const pickedFiles = () => selected.filter((x) => x.include).map((x) => {\n      const orig = rawFiles[x.from];\n      return orig ? { name: x.name, type: x.type, b64: orig.b64 } : null;\n    }).filter(Boolean);\n    // Gmail 放不進去時：把勾選的附件存好並打開資料夾，由使用者拖進信裡\n    let savedKey = '';\n    let savedInfo = null;\n    const saveAtts = async () => {\n      const picks = selected.filter((x) => x.include);\n      const files = pickedFiles();\n      if (!files.length) return { ok: true, saved: 0 };\n      const key = picks.map((x) => x.idx).join();\n      const again = key === savedKey; // 同一組附件存過就不重複存，只再打開資料夾\n      const r = await send(again ? { type: 'GW_SAVE_EMAIL_FILES', revealId: savedInfo.lastId } : { type: 'GW_SAVE_EMAIL_FILES', subject: subjInput.value, files, reveal: true });\n      if (!r.ok) return r;\n      if (!again) { savedKey = key; savedInfo = r; }\n      return { ...savedInfo, shown: r.shown };\n    };\n    const attText = (r) => (!r.ok ? `⚠ 附件沒有存成功：${r.error || ''}`\n      : !r.saved ? '沒有勾選附件，這封信不會有附件'\n        : `📎 ${r.saved} 個附件在「下載／${r.folder}」${r.shown ? '，資料夾已打開' : ''}。請全選後拖進信裡`);\n    back.querySelector('#gw-em-save').addEventListener('click', async () => {\n      if (!selected.some((x) => x.include)) { status.textContent = '請先勾選至少 1 個附件'; return; }\n      status.textContent = '存檔中…';\n      status.textContent = attText(await saveAtts());\n    });\n    const filled = (long) => (long ? '主旨已填好；內文較長，請在信裡按 Ctrl+V 貼上。' : '主旨和內文已填好。');\n    // Gmail：由背景程式開草稿並放附件；放不進去才改成存檔、打開資料夾\n    let gmailBusy = false;\n    back.querySelector('#gw-em-gmail').addEventListener('click', async () => {\n      if (gmailBusy) return;\n      gmailBusy = true;\n      try {\n        const u = buildUrls(await copyRichEmail(draft));\n        markEmailUsed();\n        const files = pickedFiles();\n        status.textContent = files.length ? '正在打開 Gmail 並放入附件…' : '正在打開 Gmail…';\n        const url = u.gmail;\n        const g = await send({ type: 'GW_GMAIL_ATTACH', url, subject: subjInput.value.trim() || draft.subject, files });\n        if (!g.opened) window.open(url, '_blank', 'noopener');\n        const head = `✓ 已開啟 Gmail，${filled(u.gmailLong)}`;\n        if (!files.length) status.textContent = `${head}沒有勾選附件，這封信不會有附件`;\n        else if (g.ok && g.listed === files.length) status.textContent = `${head}📎 ${g.listed} 個附件已放進信裡，等上傳完再自己按「傳送」`;\n        else if (g.ok) status.textContent = `${head}附件已交給 Gmail，但只看到 ${g.listed} / ${files.length} 個，請在信裡核對`;\n        else status.textContent = `${head}附件沒有自動放進去（${g.error || '原因不明'}）。${attText(await saveAtts())}`;\n      } finally { gmailBusy = false; }\n    });\n", 1),
        ('附件已於記憶體整理完成，不會自動塞滿下載資料夾（要夾檔時點下方「⬇ 存所選附件」）。', '按「開啟 Gmail 寫信」會把下方勾選的附件放進草稿，收件人和「傳送」由您自己確認。', 1),
        ('隨信附件（勾選後可一鍵存檔拖進信箱）', '隨信附件（公文本文有承辦人資料，預設不勾）', 1),
        # 「主辦單位」「目前單位」是校內處室，不是來文機關
        ('/來文機關|發文機關|目前單位|主辦單位/', '/來文機關|發文機關/', 1),
        # 受會、決行、會核是主辦清單裡的內嵌頁，導覽條只放在外層
        ("    if (odisGuideDismissed || !doc.body", "    if (/USER_LIST_WORK_/i.test(location.pathname) || odisGuideDismissed || !doc.body", 1),
        # 有些縣市的主辦清單第 2 格是「公文性質」，不是機關；優先看「來文機關」欄，沒有這欄的分頁照原版往下找
        ("    const agencyText = popCells[1] ? cleanCellText(popCells[1]) : '';\n",
         "    const srcCol = colIndex(tr, /^來文機關$/);\n    const agencyText = srcCol >= 0 && tr.cells[srcCol] ? cleanCellText(tr.cells[srcCol]) : '';\n", 1),
        # 會辦只給受會公文：彰化的「會核公文」是自己送出、正在別人手上的公文（2026-12-28 使用者確認）
        # 有意見可選就能會辦，不要求先設定常用檔號（原作者 Issue #5 建議，臺中版 v0.4.2 同一做法）
        ('const ready = isReview ? (C.length > 0 || !!(globalThis.GW_CONFIGURED)) :', 'const ready = isReview ? T.length > 0 :', 1),
        ('const isReviewTab = (doc) => isActiveTab(doc, /^受會/) || isActiveTab(doc, /^會核/);', 'const isReviewTab = () => /USER_LIST_WORK_Support\\.aspx/i.test(location.pathname);', 1),
        ("reviewKind: t.kind || '',", "review: isReview, reviewKind: t.kind || '',", 1),
        # 會辦選單最上面：不留意見，直接傳送（使用者 2026-12-29 要求；便簽和檔號都不動）
        ("    const first = m.querySelector('.gw-sm-tpl');", "    const first = m.querySelector('.gw-sm-tpl:not([data-direct])'); // 游標不停在會直接送出的選項", 1),
        ('      ${T.map((t, i) => `${groupHead(i)}', '      ${isReview ? \'<button type="button" class="gw-sm-tpl" data-direct="1">不留意見，直接傳送<small>便簽和檔號都不動</small></button>\' : \'\'}\n      ${T.map((t, i) => `${groupHead(i)}', 1),
        ('      const t = T[Number(b.dataset.i)];\n', "      const t = b.dataset.direct ? { label: '不留意見，直接傳送', text: '', level: '', direct: true } : T[Number(b.dataset.i)];\n", 1),
        ('autoSend, allowDecisionSend: !!globalThis.GW_ALLOW_DECISION_SEND } });', 'autoSend, direct: !!t.direct, allowDecisionSend: !!globalThis.GW_ALLOW_DECISION_SEND } });', 1),
        ('if (msg) msg.textContent = `✍ 開啟公文製作，填入', "if (msg) msg.textContent = t.direct ? '✍ 開啟公文製作，不留意見，直接傳送…' : `✍ 開啟公文製作，填入", 1),
        # 不提供批次歸檔；「一鍵歸檔」開關關掉時，確認窗也由承辦人自己按
        ("    let job = null;\n    try { job = (await chrome.storage.local.get('pendingArchive'))", "    let job = null;\n    await globalThis.GW_CONFIG_READY;\n    try { job = (await chrome.storage.local.get('pendingArchive'))", 1),
        # 彰化的確認窗是圖片按鈕，id 和桃園不同（2026-12-29 對照實際頁面）
        ("    const ok = document.getElementById('btnOK');", "    const ok = document.getElementById('imgConfirm');", 1),
        ('    if (ok) ok.click();\n', "    if (ok && globalThis.GW_ONE_CLICK_ARCHIVE) ok.click();\n    else if (ok) { ok.style.outline = '4px solid #c0392b'; ok.focus(); }\n", 1),
        ('存查歸檔：自動走「傳送至下一關 → 傳送歸檔 → 檔管人員」並用已記住的憑證 PIN 確定', '存查歸檔：傳送至下一關 → 傳送歸檔 → 檔管人員', 1),
        ('    if (!cands.length || (globalThis.GW_UI_BUTTONS', '    if (!GW_EDITION.batchArchive || !cands.length || (globalThis.GW_UI_BUTTONS', 1),
        ('🗄 ${docNo} 存查歸檔中…（公文製作視窗會自動處理；若「確定」出現紅框請自己按）', "🗄 ${docNo} ${globalThis.GW_ONE_CLICK_ARCHIVE ? '存查歸檔中。' : '準備歸檔，「確定」由您自己按。'}「確定」有紅框時請自己按；公文製作沒有自動開始時，按左下角「🗄 歸檔」", 1),
        ('      send.click(); // 跟手動按「傳送至下一關」一樣\n', "      send.click(); // 跟手動按「傳送至下一關」一樣\n      setTimeout(() => { b.disabled = false; b.textContent = '🗄 歸檔'; }, 30000); // 中途離開也能再按一次\n", 1),
        ('<span class="gw-og-chip">📤 送校網（免下載發公告）</span>', '<span class="gw-og-chip">📤 送校網（填好校網公告）</span>', 1),
        ('取得本文與附件，打開校網新增公告並自動帶入', '讀取本文與附件，打開新增公告的頁面並填好；儲存由您自己按', 1),
        ("'開啟校網…'", "'開啟公告頁…'", 1),
        ("`✓ 已送出 ${files.length} 個檔案${res.saved ? '，並存檔' : ''}`", "`✓ 已帶到公告頁（還沒有發布）${res.saved ? '，並存檔' : ''}`", 1),
        # 桃園、臺中的主辦清單頁裡有分頁標籤；標籤不在同一頁時改看網址，只認主辦清單自己的檔名
        ("const isMainTab = (doc) => isActiveTab(doc, /^主辦/);",
         "const hasTabs = (doc) => [...doc.querySelectorAll('td')].some((td) => /^(主辦|受會|決行|會核)公文\\(\\d+\\)$/.test(td.textContent.trim()));\n  const isMainTab = (doc) => (hasTabs(doc) ? isActiveTab(doc, /^主辦/) : /\\/USER_LIST_WORK\\.aspx$/i.test(location.pathname));", 1),
        # 自動傳送：勾不勾照設定頁的開關（會辦每次都不勾），選單裡改的只管這一份；開關關掉就不顯示
        ('      <label class="gw-sm-auto"><input type="checkbox" name="gw-auto" ${isReview ? \'\' : \'checked\'}> 填好後自動傳送（陳核／會辦／核稿${globalThis.GW_ALLOW_DECISION_SEND ? \'／決行\' : \'\'}）</label>\n', '      ${globalThis.GW_AUTO_SEND ? `<label class="gw-sm-auto"><input type="checkbox" name="gw-auto" ${isReview ? \'\' : \'checked\'}> 填好後自動傳送（陳核／會辦／核稿）</label>` : \'\'}\n', 1),
        ('await chrome.storage.local.set({ ...(isReview ? {} : { signAutoSend: autoSend }), pendingSign:', 'await chrome.storage.local.set({ pendingSign:', 1),
        ("    // 主辦公文「自動傳送」預設打勾（使用者 2026-11-06 要求一次到位），會辦／會核預設不勾讓主任先看過\n    if (!isReview) {\n      try { chrome.storage.local.get('signAutoSend').then((r) => { const cb = m.querySelector('input[name=gw-auto]'); if (cb) cb.checked = r.signAutoSend !== false; }); } catch (e) { /* ignore */ }\n    }\n", '', 1),
        ('（檔號、決行層級、內容）；儲存與傳送由您自己按', '（檔號、決行層級、內容）', 1),
        ('        <span class="gw-og-chip">✍ 簽辦（一鍵填便簽）</span>\n        <span class="gw-og-chip">🗄 歸檔（決行存查一鍵送出）</span>\n',
         '        <span class="gw-og-chip">✍ 簽辦（填便簽，可自動傳送）</span>\n        <span class="gw-og-chip">🗄 歸檔（決行存查一鍵送出）</span>\n        <span class="gw-og-chip">✉ 轉寄（Email 草稿、日曆、無障礙 HTML）</span>\n', 1),
        ("hidden ? '📤 顯示送校網' : '🙈 隱藏'", "hidden ? '👁 顯示按鈕' : '🙈 隱藏'", 1),
        ('「送校網／存檔」', '「送校網／存檔／轉寄／簽辦／歸檔」', 2),
        ('，非 XOOPS 學校也能貼去公告"', '，可以貼到校網公告"', 1),
        ('<a class="gw-og-btn" href="https://cagoooo.github.io/Akai/wish/" target="_blank" rel="noopener noreferrer" style="text-decoration:none">💬 回饋／許願</a>\n        ', '', 1),
        ('a@school.tyc.edu.tw, b@school.tyc.edu.tw', 'a@chc.edu.tw, b@chc.edu.tw', 1),
        # 存到自己選的資料夾
        ("${res.saved ? '，並存檔' : ''}", "${res.saveError ? `，但沒有存檔：${res.saveError}` : res.asking ? '；要存檔請在剛打開的分頁按「允許存檔」' : res.saved ? '，並存檔' : ''}${note}", 1),
        (": `✓ 已存 ${res.saved} 個檔案到下載／公文`);", ": res.asking ? '⚠ 還沒有存：請在剛打開的分頁按「允許存檔」' : `✓ 已存 ${res.saved} 個檔案到${res.where ? `「${res.where}」` : '下載／公文'}`);", 1),
        ("save.title = '把本文與附件存到「下載／公文」資料夾（可在「我的設定」自選發文日期或文號在前）';", "save.title = '把本文與附件存起來，預設在「下載／公文」；要換資料夾請到「我的設定」';", 1),
        ("      if (!r.ok) return r;\n      if (!again) {", "      if (!r.ok || r.asking) return r;\n      if (!again) {", 1),
        ("      : !r.saved ? '沒有勾選附件，這封信不會有附件'\n", "      : r.asking ? '附件還沒有存：請在剛打開的分頁按「允許存檔」'\n      : !r.saved ? '沒有勾選附件，這封信不會有附件'\n", 1),
        ("個附件在「下載／${r.folder}」", "個附件在「${r.where || `下載／${r.folder}`}」", 1),
        # 教育處公告內容有圖片時說明沒有帶入；校網要先登入時，說明登入後怎麼接著填
        ("          setMsg(`✓ 已備妥轉寄（${res.files.length} 份檔案）`);\n", "          setMsg(`✓ 已備妥轉寄（${res.files.length} 份檔案）${note}`);\n", 1),
        ("到${res.where ? `「${res.where}」` : '下載／公文'}`);\n", "到${res.where ? `「${res.where}」` : '下載／公文'}${note}`);\n        if (action === 'post') setTimeout(async () => {\n          const { pendingHandoff } = await chrome.storage.local.get('pendingHandoff');\n          if (turn === now && pendingHandoff === res.id) setMsg('公告頁還沒有接到公文。如果要先登入，登入後再打開新增公告的頁面（雲端學務系統是「訊息管理」），就會自動填好');\n        }, 20000);\n", 1),
        ("    const run = async (e, action) => {\n", "    let turn = 0;\n    const run = async (e, action) => {\n      const now = turn += 1;\n", 1),
    ],
}


# 註解和錯誤說明裡的桃園校名、桃園校網系統名稱：換成一般說法
PATCHES.setdefault('parser.js', []).extend([
    ('（石門國小校網公告自動填入）', '', 1),
    ('桃園市立大成國民中學 函', '某某市立虛構國民中學 函', 1),
    ('→「桃園市辦理…」', '→「某某市辦理…」', 1),
    ('「本校桃園市大成自造教育及科技中心辦理…」', '「本校某某市虛構科技中心辦理…」', 1),
    ('，貼入 XOOPS CKEditor）', '）', 1),
    ('NVDA 報讀、XOOPS CKEditor）', 'NVDA 報讀）', 1),
    ('「八德區　永豐高中　https://…」', '「某某區　虛構高中　https://…」', 1),
    ('「1中壢區中壢家商105」', '「1某某區虛構家商105」', 1),
    ('「中壢區 中壢家商 http://…」', '「某某區 虛構家商 http://…」', 1),
    ('（非 XOOPS 學校也能複製去貼 Google Sites／公告板）', '', 1),
])
PATCHES.setdefault('diag.js', []).extend([
    ("    ['T08', /傳送方式/", "    ['T13', /但傳送對象是校長/, '便簽是第二層或第三層決行，傳送對象卻是校長，已停下'],\n    ['T12', /存檔沒有成功|看不出有沒有存好|目前是唯讀/, '存檔沒有成功或無法確認，沒有傳送'],\n    ['T08', /傳送方式/", 1),
    ("    ['D09', /NSS 校網，只貼首頁/, 'NSS 校網只給了首頁，還沒貼公告頁'],\n", '', 1),
    ("    ['P08', /填入 NSS 表單失敗/, '校網表單填入失敗'],\n", '', 1),
])

# 轉寄會把內容放進 Gmail 草稿，不寫「純本機」，和隱私權政策一致
PATCHES.setdefault('odis.js', []).extend([('aria-label="純本機一鍵轉寄 Email"', 'aria-label="轉寄公文 Email 草稿"', 1), ('草稿（純本機・零 AI）', '草稿', 1)])
PATCHES.setdefault('edms.js', []).extend([('草稿（純本機・零 AI）', '草稿', 1), ('（純本機・Alt+Shift+E）', '（Alt+Shift+E）', 2)])

# 整段拿掉彰化用不到的程式：檔案 → [(從這裡開始, 到這裡之前, 換成)]。在 PATCHES 之後執行，兩個標記都要剛好找得到
# 桃園校網網址推算、桃園版的代按（彰化用 send-click.js）、本機轉檔（nativeMessaging）、商店更新檢查，彰化版都沒有用到，也沒有這些權限
CUTS = {
    'background.js': [
        ('const DEFAULT_CREATE_URL = EDITION', "const DB_NAME = 'gongwen-handoff';", ''),
        ('function normalizeCreateUrl(u) {', 'function openDb() {', ''),
        ("    if (school) targetUrl += '/posts/create';\n    if (!targetUrl) {", '  }\n  let saved = 0;', "    if (school) targetUrl += '/posts/create';\n"),
        ('// 決行公文「🗄 歸檔」最後的「確定」：', '// 自動送出成功後關掉公文製作視窗', ''),
        ('// ---------- 我的設定：第一次安裝自動打開', 'chrome.runtime.onInstalled.addListener(', "// ---------- 我的設定：第一次安裝自動打開 ----------\nasync function handleInstalled(d) {\n  if (d && d.reason === 'install' && EDITION.openOptionsOnInstall) chrome.runtime.openOptionsPage();\n}\n"),
        ('// Chrome 背景抓好新版時記下版本號', '// 打開「我的設定」；有帶 fix', ''),
        ('function probeConvertHost() {', 'chrome.runtime.onMessage.addListener(', ''),
        ("            : msg && msg.type === 'GW_PROBE_CONVERT'", "          : msg && msg.type === 'GW_CLOSE_EDITOR'", ''),
        ("            : msg && msg.type === 'GW_ARCHIVE_SUBMITTING'", '                  : null;', ''),
        ("['createUrl', 'saveCopy'", ');', "'gwConfig'"),
    ],
    'edms.js': [
        # 批次歸檔的送出追蹤；代按「確定」改成分兩步（見 send-click.js）
        ("    else if (ev.data.type === 'GW_ARCHIVE_SUBMITTING') {", "  window.addEventListener('message', (ev) => {\n    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_ARCHIVE_DONE') return;", """  });
  // 頁面要求代按「確定」：只在外掛自己啟動的歸檔或自動傳送中，而且每次工作只准一次
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_TRUSTED_CLICK') return;
    const { step, x, y } = ev.data;
    const stop = step === 'cancel' ? ''
      : !(archiving || signSending) ? '不是外掛啟動的工作，不代按'
        : !(archiving ? globalThis.GW_ONE_CLICK_ARCHIVE : globalThis.GW_AUTO_SEND) ? `設定頁的「${archiving ? '一鍵歸檔' : '自動傳送'}」已關閉`
          : !clickAllowed ? '沒有核對到文號，請您確認是這份公文' : '';
    let res = { ok: false, error: stop };
    if (!stop) {
      if (step === 'click') clickAllowed = false;
      try { res = await chrome.runtime.sendMessage({ type: 'GW_TRUSTED_CLICK', step, x, y }); }
      catch (e) { res = { ok: false, error: '外掛剛更新，請重新整理' }; }
    }
    window.postMessage({ type: 'GW_TRUSTED_CLICK_RESULT', step, ok: !!(res && res.ok), error: (res && res.error) || '' }, '*');
  });
"""),
        ("    try { chrome.runtime.sendMessage({ type: 'GW_ARCHIVE_CLEAR_SUBMITTED' }); }", '    try { chrome.storage.local.set({ lastArchive:', ''),
    ],
    'edms-main.js': [
        ('    // PIN 只檢查有沒有被公文系統記住', '    // 記下使用者按的是「確定」還是「離開」', '    // 只看 PIN 欄位是不是空的，不保存也不填寫；空的就請使用者自己輸入並按「確定」\n    const pinReady = !!d.getElementById("rtbcPIN_CODE").value;\n'),
        ('  // 「確定」在最上層視窗中的位置', "  let busy = false;\n  window.addEventListener('message', async (ev) => {\n    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_ARCHIVE'", """  // 「確定」在最上層視窗中的位置（含內嵌頁的位移）；被別的東西蓋住就不點
  function okPoint(f) {
    const btn = f.document.getElementById('RadButtonOK');
    const fe = f.frameElement;
    if (!btn || !fe || !visible(btn)) return null;
    const b = btn.getBoundingClientRect();
    const r = fe.getBoundingClientRect();
    const x = r.left + fe.clientLeft + b.left + b.width / 2;
    const y = r.top + fe.clientTop + b.top + b.height / 2;
    if (document.elementFromPoint(x, y) !== fe) return null;
    const hit = f.document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return hit && (hit === btn || btn.contains(hit)) ? { x, y } : null;
  }
  // 位置連續 4 次（約 0.6 秒）沒有變才算穩定
  async function steadyPoint(f) {
    let last = null;
    let same = 0;
    return waitFor(() => {
      const p = okPoint(f);
      same = p && last && Math.abs(p.x - last.x) < 1 && Math.abs(p.y - last.y) < 1 ? same + 1 : 0;
      last = p;
      return same >= 3 ? p : null;
    }, 3500, 200);
  }
  function askClick(step, p) {
    return new Promise((resolve) => {
      const end = (r) => { window.removeEventListener('message', on); clearTimeout(t); resolve(r); };
      const on = (ev) => {
        if (ev.source === window && ev.data && ev.data.type === 'GW_TRUSTED_CLICK_RESULT' && ev.data.step === step) end({ ok: ev.data.ok, error: ev.data.error });
      };
      const t = setTimeout(() => end({ ok: false, error: '外掛沒有回應' }), 10000);
      window.addEventListener('message', on);
      window.postMessage({ type: 'GW_TRUSTED_CLICK', step, ...p }, '*');
    });
  }
  // 代按「確定」：先接上，等畫面停下來再量位置；pressed() 確認按鈕真的收到點擊，沒收到就請使用者自己按，不重試
  async function trustedClickOk(f, pressed) {
    const start = await askClick('start');
    if (!start.ok) return start;
    await sleep(500);
    const p = await steadyPoint(f);
    if (!p) {
      await askClick('cancel');
      return { ok: false, error: '「確定」被擋住或看不到' };
    }
    const r = await askClick('click', p);
    if (await waitFor(pressed, r.ok ? 1000 : 0, 50)) return { ok: true };
    return { ok: false, error: r.error || '沒有點到「確定」' };
  }
"""),
    ],
    'odis.js': [
        ('  // ---------- 更新完成後從設定頁自動進來', '  // ---------- 歸檔／自動傳送重整後', ''),
    ],
}


class BuildError(Exception):
    pass


def patch(name: str, text: str) -> str:
    for old, new, count in PATCHES.get(name, []):
        found = text.count(old)
        if found != count:
            raise BuildError(f'{name}：預期 {count} 處、實際 {found} 處 → {old[:60]!r}\n原版可能改寫過，請更新 PATCHES')
        text = text.replace(old, new)
    gone = ''
    for start, end, new in CUTS.get(name, []):
        a = text.find(start)
        b = text.find(end, a + 1)
        if text.count(start) != 1 or b < 0:  # 開頭不只一處時會切錯地方
            raise BuildError(f'{name}：要拿掉的段落找不到，或開頭不只一處 → {start[:40]!r} 到 {end[:40]!r}\n原版可能改寫過，請更新 CUTS')
        gone += text[a:b]
        text = text[:a] + new + text[b:]
    # 拿掉的函式和變數，剩下的程式不能還在用
    code = re.sub(r'^\s*//.*$|\s//\s.*$', '', text, flags=re.M)
    top = '' if name == 'background.js' else '  '  # 其他檔案整份包在函式裡，最外層多縮兩格
    for n in sorted(set(re.findall(rf'^{top}(?:async )?(?:function|const|let) (\w+)', gone, re.M))):
        if re.search(rf'(?<![\w.$]){n}(?![\w$])(?!\s*:)', code) and not re.search(rf'(?:function|const|let) {n}\b', code):
            raise BuildError(f'{name}：拿掉了「{n}」，但其他地方還在用，請檢查 CUTS 的範圍')
    return text


def check(out: Path):
    """確認沒有缺檔，也沒有留下其他縣市的公文系統網域或多餘權限。"""
    m = json.loads((out / 'manifest.json').read_text(encoding='utf-8'))
    need = [m['background']['service_worker'], m['options_ui']['page']]
    for cs in m['content_scripts']:
        need += cs['js']
    for args in re.findall(r'importScripts\(([^)]*)\)', (out / 'background.js').read_text(encoding='utf-8')):
        need += re.findall(r"'([^']+)'", args)
    for page in ('options.html', 'save.html'):
        need += re.findall(r'(?:<script src|<link rel="stylesheet" href|<img src)="([^"]+)"', (out / page).read_text(encoding='utf-8'))
    missing = sorted({f for f in need if not (out / f).exists()})
    if missing:
        raise BuildError('缺檔：' + '、'.join(missing))
    if m['permissions'] != ['storage', 'downloads', 'scripting', 'debugger'] or m['host_permissions'] != [GMAIL + 'mail/*']:
        raise BuildError('權限和預期不同，請確認後再更新這個檢查')
    sites = {u for cs in m['content_scripts'] for u in cs['matches']}
    if any(u != SCHOOL and not u.startswith((ODIS, EDMS, NEWS, BOE)) for u in sites):
        raise BuildError('content_scripts 有公文系統、教育處公告簽收與新增公告頁以外的網站')
    for f in ('manifest.json', 'edition.js', 'background.js', 'edms.js', 'edms-main.js', 'odis.js', 'options.js', 'options.html'):
        t = (out / f).read_text(encoding='utf-8')
        if re.search(r"(?:odis|edms)\\?\.tycg\\?\.gov", t):
            raise BuildError(f'{f} 還有桃園公文系統網址')
    # 用不到的功能要整段拿掉：商店審查會對照程式和權限
    for p in [*out.glob('*.js'), *out.glob('*.html')]:
        t = p.read_text(encoding='utf-8')
        if re.search(r'tyc\.edu\.tw|connectNative|requestUpdateCheck|XOOPS|\bNSS\b|石門國小', t):
            raise BuildError(f'{p.name} 還有彰化版用不到的程式')
        extra = set(re.findall(r'\bchrome\.([a-z]\w*)', t)) - {'runtime', 'storage', 'downloads', 'scripting', 'tabs', 'action'} - ({'debugger'} if p.name == 'send-click.js' else set())
        if extra:
            raise BuildError(f'{p.name} 用到沒有要求權限的功能：' + '、'.join(sorted(extra)))
    return m['version']


def build(out: Path = OUT) -> str:
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for name in FILES:
        text = (SRC / name).read_bytes().decode('utf-8').replace('\r\n', '\n')
        text = re.sub(r'(?<!\d)115000(?!0457|9999)\d{4}(?!\d)', '1150009999', patch(name, text))  # 原版註解裡的文號換成虛構的
        (out / name).write_bytes(text.encode('utf-8'))
    for d in DIRS:
        shutil.copytree(SRC / d, out / d)
    shutil.copytree(CH / 'icons', out / 'icons')  # 彰化自己的圖示，由 tools/make_icons.py 產生
    for name in OWN:
        shutil.copy(CH / name, out / name)
    shutil.copy(ROOT / 'LICENSE', out / 'LICENSE')
    return check(out)


def main():
    ap = argparse.ArgumentParser(description='產生彰化縣版外掛')
    ap.add_argument('--zip', action='store_true')
    ap.add_argument('--store', action='store_true')
    a = ap.parse_args()
    try:
        ver = build()
    except BuildError as e:
        print(f'✗ {e}')
        sys.exit(1)
    print(f'✓ 彰化版 v{ver} → {OUT.relative_to(ROOT).as_posix()}')
    if a.zip:
        z = OUT.parent / f'gongwen-changhua-v{ver}.zip'
        with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as f:
            for p in sorted(OUT.rglob('*')):
                if p.is_file():
                    f.write(p, Path('gongwen-changhua') / p.relative_to(OUT))
        print(f'✓ {z.relative_to(ROOT).as_posix()}')
    if a.store:  # Chrome 商店規定 manifest.json 要在壓縮檔最外層
        z = OUT.parent / f'store-changhua-v{ver}.zip'
        with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as f:
            for p in sorted(OUT.rglob('*')):
                if p.is_file():
                    f.write(p, p.relative_to(OUT))
        print(f'✓ {z.relative_to(ROOT).as_posix()}（上傳 Chrome 商店用）')


if __name__ == '__main__':
    main()
