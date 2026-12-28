"""產生彰化縣版外掛（建置方式與補丁改作自 jung915st 的臺中版）：extension/（桃園原版，不改）＋ changhua/（彰化的設定）→ dist/changhua/

用法：
  python tools/build_changhua.py          # 產生 dist/changhua/
  python tools/build_changhua.py --zip    # 另外打包 dist/gongwen-changhua-v版本.zip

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
OWN = ['manifest.json', 'edition.js', 'icons.js', 'save-folder.js', 'save.html', 'save.js', 'ui.css', 'gmail-attach.js', 'calendar.js', 'post-common.js', 'news.js', 'news-main.js', 'school.js', 'school-main.js', 'boe-pdf.js', 'boe.js', 'options.html', 'options.js']  # 彰化自己的檔案，整份取代
DIRS = ['icons', 'vendor']
ODIS = 'https://gdms.chcg.gov.tw/'
EDMS = 'https://edms.chcg.gov.tw/'  # 公文製作視窗
NEWS = 'https://cloudschool.chc.edu.tw/open-news/open-news-news/'  # 雲端學務系統「訊息管理」
SCHOOL = 'https://*.chc.edu.tw/posts/create'  # 校網自帶公告的「新增公告」，只有這一頁
BOE = 'https://newboe.chc.edu.tw/posts/'  # 教育處新雲端「公告簽收」
GMAIL = 'https://mail.google.com/'  # 只給 gmail-attach.js 對自己開的草稿分頁用，不可以放進 content_scripts

# 檔案 → [(原文, 換成, 應出現次數)]
PATCHES = {
    'background.js': [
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
        ("importScripts('gmail-attach.js', 'calendar.js');", "importScripts('gmail-attach.js', 'calendar.js', 'save-folder.js');", 1),
        ("  let n = 0;\n  for (const [i, f] of files.entries()) {\n", "  const own = await GW_FOLDER.store(folder, files.map((f, i) => ({ ...f, name: names[i] })));\n  if (own) return { ...own, folder };\n  let n = 0;\n  for (const [i, f] of files.entries()) {\n", 1),
        ("    ({ saved, folder } = await saveCopies(meta, files, nameOpts));\n", "    // 送校網時存檔失敗不擋公告，另外說明\n    try { own = await saveCopies(meta, files, nameOpts); ({ saved, folder } = own); } catch (e) { if (action !== 'post') throw e; own = { saveError: e.message }; }\n", 1),
        ("  let saved = 0;\n  let folder = '';\n", "  let saved = 0;\n  let folder = '';\n  let own = {};\n", 1),
        ("  return { ok: true, saved, folder };\n}\n", "  if (own.asking) await GW_FOLDER.ask();\n  return { ok: true, saved, folder, where: own.where || '', asking: !!own.asking, saveError: own.saveError || '' };\n}\n", 1),
        ("  let n = 0;\n  for (let i = 0; i < files.length; i++) {\n    const f = files[i];\n    if (!f || !f.b64) continue;\n    lastId", "  const own = await GW_FOLDER.store(folder, files.map((f, i) => ({ ...f, name: names[i] })).filter((f) => f.b64), true);\n  if (own && own.asking) await GW_FOLDER.ask();\n  if (own) return { ok: true, folder, ...own };\n  let n = 0;\n  for (let i = 0; i < files.length; i++) {\n    const f = files[i];\n    if (!f || !f.b64) continue;\n    lastId", 1),
    ],
    # 簽辦只填便簽、歸檔只開到「線上簽核傳送」：頁面世界這一層也擋掉自動傳送與代按「確定」
    'edms-main.js': [
        # 這一段畫在檔號小視窗（iframe）裡，icons.js 進不去，直接不放圖示
        ("txt.textContent = '📥 點好下方", "txt.textContent = '點好下方", 1),
        ("txt.textContent = '⚠ 請先點選", "txt.textContent = '請先點選", 1),
        ("txt.textContent = `⏳ 正在儲存", "txt.textContent = `正在儲存", 1),
        ("ev.data.ok ? `✓ ${ev.data.msg}` : `⚠ ${ev.data.msg}`", "ev.data.ok ? ev.data.msg : `沒有存成功：${ev.data.msg}`", 1),
        ('edms.tycg.gov.tw/DocEditorHome', 'edms.chcg.gov.tw/DocEditorHome', 1),
        ('const job = ev.data.job || {};', 'const job = { ...ev.data.job, autoSend: false, sendOnly: false };', 1),
        # 會辦意見：這份便簽已經有檔號（或沒有檔號欄位）就不動檔號和決行層級；已經有內容就停手，不換掉
        ("        if (!job.fileClass) throw needFix(",
         "        const keepNo = !!job.review && (!!keepYear() || !sideBtn(/^檔\\s*號$/));\n        if (!keepNo && !job.fileClass) throw needFix(", 1),
        ("        await setFileNo(job.fileClass, job.caseNo || '01'); steps.push('檔號');\n        await setLevel(job.level || '第二層決行'); steps.push('決行層級');\n",
         "        if (keepNo) steps.push('檔號未更動', '決行層級未更動');\n        else {\n          await setFileNo(job.fileClass, job.caseNo || '01'); steps.push('檔號');\n          await setLevel(job.level || '第二層決行'); steps.push('決行層級');\n        }\n", 1),
        ("    const yes = window.confirm('這份公文的便簽已經寫了內容：",
         "    if (job.review) throw Object.assign(new Error('這份便簽已經有內容，會辦意見沒有填入，原本的內容沒有改動。請自己加上意見'), { gwCancelled: true });\n    const yes = window.confirm('這份公文的便簽已經寫了內容：", 1),
        ('（請確認這份是否為主辦公文，受會／決行／唯讀公文沒有新增便簽按鈕）', '（決行、已送出或唯讀的公文沒有這個按鈕）', 1),
        ("btn.style.cssText = 'border:0;", "btn.style.cssText = 'height:auto;opacity:1;filter:none;border:0;", 1),
        ('（請改點左下角藍色「🗄 一鍵歸檔」）', '（請改點左下角藍色「🗄 歸檔」）', 1),
        # 歸檔：核對後停在「確定」，由承辦人自己按；不需要 debugger 權限，也不看 PIN 有沒有填
        ("    if (!d.getElementById('rtbcPIN_CODE').value) throw new Error('憑證 PIN 碼沒有記住，請在視窗裡自己輸入後按確定');\n", '', 1),
        ('      const auto = await trustedClickOk(f);\n', "      const auto = { ok: false, error: '' }; // 彰化版不代按「確定」\n", 1),
        ('`已核對：${what}、PIN 已記住。自動按確定沒成功（${auto.error}），請按紅框的「確定」完成簽章送出。`',
         '`已核對：${what}。還沒有送出：要歸檔請自己按紅框的「確定」（PIN 碼自己輸入），不要就按「離開」。`', 1),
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
        ('          <label class="note"><input type="checkbox" class="auto"> <span class="auto-label">填好後自動傳送（陳核／會辦／核稿，系統會先儲存）</span></label>\n',
         '          <p class="note">只填便簽，不會儲存或傳送。檢查後請自己按「儲存」「傳送」。</p>\n', 1),
        ("const autoSend = $('.auto').checked;", 'const autoSend = false;', 1),
        ('    if (running) return;\n    running = true;\n',
         '    if (running) return;\n    running = true;\n    job = { ...job, autoSend: false, sendOnly: false };\n', 1),
        ("reviewKind: isRv ? (t.kind || '') : '',", "review: isRv, reviewKind: isRv ? (t.kind || '') : '',", 1),
        ("'✓ 已填好便簽：檔號、決行層級、內容。請檢查後自己按「儲存」與「傳送」。'", "`✓ 已填好便簽：${ev.data.steps.slice(1).join('、')}。請檢查後自己按「儲存」與「傳送」。`", 1),
        ('確認這份在「主辦公文」分頁（受會／決行公文不走簽辦）', '確認這份在「主辦公文」或「受會公文」分頁（會核、決行公文不走簽辦）', 1),
        # 歸檔：只開到「線上簽核傳送」並核對，「確定」由承辦人自己按；送出後也不自動關視窗，避免簽章中途被關掉
        ("    clickAllowed = true;\n    window.postMessage({ type: 'GW_ARCHIVE', docNo }", "    window.postMessage({ type: 'GW_ARCHIVE', docNo }", 1),
        ("if (ev.data.ok) { bumpStat('archive'); closeEditorSoon('archive'); }", "if (ev.data.ok) bumpStat('archive');", 1),
        # 等承辦人按「確定」時，訊息移到右下角，不擋住傳送視窗
        ('      .toast.err {', '      .toast.low { left: auto; right: 18px; top: auto; bottom: 18px; transform: none; width: min(380px, calc(100vw - 32px)); }\n      .toast.err {', 1),
        ("if (ev.data.type === 'GW_ARCHIVE_ASK') say(ev.data.msg, false, 0);", "if (ev.data.type === 'GW_ARCHIVE_ASK') { say(ev.data.msg, false, 0); toast.classList.add('low'); }", 1),
        ('say(`歸檔中${docNo', 'say(`準備歸檔${docNo', 1),
        ("archiveText.textContent = '歸檔中…';", "archiveText.textContent = '等您按「確定」…';", 1),
        ("archiveText.textContent = '一鍵歸檔';", "archiveText.textContent = '歸檔';", 1),
        ('<span class="fab-text">一鍵歸檔</span>', '<span class="fab-text">歸檔</span>', 1),
        ('aria-label="一鍵歸檔功能引導"', 'aria-label="歸檔功能引導"', 1),
        ('🗄 決行公文可直接一鍵歸檔', '🗄 決行公文可以從這裡歸檔', 1),
        ('點下方按鈕就能自動「傳送歸檔 → 檔管人員」。', '點下方按鈕會打開「傳送歸檔」並核對對象，最後的「確定」由您自己按。', 1),
        ('立即一鍵歸檔 →', '開始歸檔 →', 1),
        ('title="存查歸檔：自動執行「傳送歸檔 → 檔管人員」並完成確定"', 'title="存查歸檔：打開「傳送歸檔」並核對對象，「確定」由您自己按"', 1),
        ('✓ 已送出存查歸檔（檔管人員）。公文系統清單重新整理後，這份會從決行公文消失。', '✓ 傳送歸檔視窗已關閉。請回決行公文清單確認這份已經不在，再關掉這個視窗。', 1),
        # 彰化版的問題不要送到原作者的許願頁
        ("  const WISH_ACTION = { label: '💬 回報／許願', onClick: () => window.open('https://cagoooo.github.io/Akai/wish/', '_blank', 'noopener,noreferrer') };\n", '', 1),
        ('      WISH_ACTION,\n', '', 1),
        (', WISH_ACTION]', ']', 1),
        ('a@school.tyc.edu.tw, b@school.tyc.edu.tw', 'a@chc.edu.tw, b@chc.edu.tw', 1),
    ],
    'odis.js': [
        ('placeholder="🔍 篩選', 'placeholder="篩選', 1),  # 輸入框提示放不了 SVG
        # 按鈕上的 emoji 會被 icons.js 換成圖示，不能再拿 textContent 比對，否則會一直重畫
        ("if (btn.textContent !== nextText) btn.textContent = nextText;", "if (btn.dataset.text !== nextText) { btn.dataset.text = nextText; btn.textContent = nextText; }", 1),
        # 教育處公告簽收頁只借用按鈕與轉寄視窗，不執行公文清單的功能
        ("        const { meta, gov, items } = await getJob(setMsg);\n        const files = await downloadFiles(gov, items, setMsg);\n", "        const { meta, gov, items, files: ready } = await getJob(setMsg, action);\n        const files = ready || await downloadFiles(gov, items, setMsg);\n", 1),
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
         "    const send = (m) => new Promise((resolve) => {\n      chrome.runtime.sendMessage(m, (x) => {\n        const err = chrome.runtime.lastError;\n        resolve(err ? { ok: false, error: err.message } : x || { ok: false, error: '擴充功能沒有回應' });\n      });\n    });\n    const pickedFiles = () => selected.filter((x) => x.include).map((x) => {\n      const orig = rawFiles.find((r) => r.name === x.origName);\n      return orig ? { name: x.name, type: x.type, b64: orig.b64 } : null;\n    }).filter(Boolean);\n    // Gmail 放不進去時：把勾選的附件存好並打開資料夾，由使用者拖進信裡\n    let savedKey = '';\n    let savedInfo = null;\n    const saveAtts = async () => {\n      const picks = selected.filter((x) => x.include);\n      const files = pickedFiles();\n      if (!files.length) return { ok: true, saved: 0 };\n      const key = picks.map((x) => x.idx).join();\n      const again = key === savedKey; // 同一組附件存過就不重複存，只再打開資料夾\n      const r = await send(again ? { type: 'GW_SAVE_EMAIL_FILES', revealId: savedInfo.lastId } : { type: 'GW_SAVE_EMAIL_FILES', subject: subjInput.value, files, reveal: true });\n      if (!r.ok) return r;\n      if (!again) { savedKey = key; savedInfo = r; }\n      return { ...savedInfo, shown: r.shown };\n    };\n    const attText = (r) => (!r.ok ? `⚠ 附件沒有存成功：${r.error || ''}`\n      : !r.saved ? '沒有勾選附件，這封信不會有附件'\n        : `📎 ${r.saved} 個附件在「下載／${r.folder}」${r.shown ? '，資料夾已打開' : ''}。請全選後拖進信裡`);\n    back.querySelector('#gw-em-save').addEventListener('click', async () => {\n      if (!selected.some((x) => x.include)) { status.textContent = '請先勾選至少 1 個附件'; return; }\n      status.textContent = '存檔中…';\n      status.textContent = attText(await saveAtts());\n    });\n    const filled = (long) => (long ? '主旨已填好；內文較長，請在信裡按 Ctrl+V 貼上。' : '主旨和內文已填好。');\n    // Gmail：由背景程式開草稿並放附件；放不進去才改成存檔、打開資料夾\n    let gmailBusy = false;\n    back.querySelector('#gw-em-gmail').addEventListener('click', async () => {\n      if (gmailBusy) return;\n      gmailBusy = true;\n      try {\n        const u = buildUrls(await copyRichEmail(draft));\n        markEmailUsed();\n        const files = pickedFiles();\n        status.textContent = files.length ? '正在打開 Gmail 並放入附件…' : '正在打開 Gmail…';\n        const url = u.gmail;\n        const g = await send({ type: 'GW_GMAIL_ATTACH', url, subject: subjInput.value.trim() || draft.subject, files });\n        if (!g.opened) window.open(url, '_blank', 'noopener');\n        const head = `✓ 已開啟 Gmail，${filled(u.gmailLong)}`;\n        if (!files.length) status.textContent = `${head}沒有勾選附件，這封信不會有附件`;\n        else if (g.ok && g.listed === files.length) status.textContent = `${head}📎 ${g.listed} 個附件已放進信裡，等上傳完再自己按「傳送」`;\n        else if (g.ok) status.textContent = `${head}附件已交給 Gmail，但只看到 ${g.listed} / ${files.length} 個，請在信裡核對`;\n        else status.textContent = `${head}附件沒有自動放進去（${g.error || '原因不明'}）。${attText(await saveAtts())}`;\n      } finally { gmailBusy = false; }\n    });\n", 1),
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
        ('const isReviewTab = (doc) => isActiveTab(doc, /^受會/) || isActiveTab(doc, /^會核/);', 'const isReviewTab = () => /USER_LIST_WORK_Support\\.aspx/i.test(location.pathname);', 1),
        ("reviewKind: t.kind || '',", "review: isReview, reviewKind: t.kind || '',", 1),
        # 歸檔：送下一關的確認窗與最後的「確定」都由承辦人自己按；不提供批次歸檔
        ('    if (ok) ok.click();\n', "    if (ok) { ok.style.outline = '4px solid #c0392b'; ok.focus(); }\n", 1),
        ('    if (!cands.length || (globalThis.GW_UI_BUTTONS', '    if (!GW_EDITION.batchArchive || !cands.length || (globalThis.GW_UI_BUTTONS', 1),
        ('存查歸檔：自動走「傳送至下一關 → 傳送歸檔 → 檔管人員」並用已記住的憑證 PIN 確定', '存查歸檔：打開「傳送歸檔」並核對傳送對象是檔管人員，「確定」由您自己按', 1),
        ('`🗄 ${docNo} 存查歸檔中…（公文製作視窗會自動處理；若「確定」出現紅框請自己按）`', '`🗄 ${docNo} 準備歸檔：請按紅框的「確定」。公文製作沒有自動打開「傳送歸檔」時，按左下角「🗄 歸檔」`', 1),
        ('      send.click(); // 跟手動按「傳送至下一關」一樣\n', "      send.click(); // 跟手動按「傳送至下一關」一樣\n      setTimeout(() => { b.disabled = false; b.textContent = '🗄 歸檔'; }, 5000); // 中途離開也能再按一次\n", 1),
        ('<span class="gw-og-chip">📤 送校網（免下載發公告）</span>', '<span class="gw-og-chip">📤 送校網（填好校網公告）</span>', 1),
        ('取得本文與附件，打開校網新增公告並自動帶入', '讀取本文與附件，打開新增公告的頁面並填好；儲存由您自己按', 1),
        ("'開啟校網…'", "'開啟公告頁…'", 1),
        ("`✓ 已送出 ${files.length} 個檔案${res.saved ? '，並存檔' : ''}`", "`✓ 已帶到公告頁（還沒有發布）${res.saved ? '，並存檔' : ''}`", 1),
        # 桃園、臺中的主辦清單頁裡有分頁標籤；標籤不在同一頁時改看網址，只認主辦清單自己的檔名
        ("const isMainTab = (doc) => isActiveTab(doc, /^主辦/);",
         "const hasTabs = (doc) => [...doc.querySelectorAll('td')].some((td) => /^(主辦|受會|決行|會核)公文\\(\\d+\\)$/.test(td.textContent.trim()));\n  const isMainTab = (doc) => (hasTabs(doc) ? isActiveTab(doc, /^主辦/) : /\\/USER_LIST_WORK\\.aspx$/i.test(location.pathname));", 1),
        # 簽辦選單拿掉「自動傳送」勾選；沒有這個勾選框，交給公文製作視窗的一定是不傳送
        ("      <label class=\"gw-sm-auto\"><input type=\"checkbox\" name=\"gw-auto\" ${isReview ? '' : 'checked'}> 填好後自動傳送（陳核／會辦／核稿${globalThis.GW_ALLOW_DECISION_SEND ? '／決行' : ''}）</label>\n",
         '      <p class="gw-sm-auto">只填便簽，不會自動傳送</p>\n', 1),
        ("await chrome.storage.local.set({ ...(isReview ? {} : { signAutoSend: autoSend }), pendingSign:", 'await chrome.storage.local.set({ pendingSign:', 1),
        ('        <span class="gw-og-chip">✍ 簽辦（一鍵填便簽）</span>\n        <span class="gw-og-chip">🗄 歸檔（決行存查一鍵送出）</span>\n',
         '        <span class="gw-og-chip">✍ 簽辦（填便簽，不自動傳送）</span>\n        <span class="gw-og-chip">✉ 轉寄（Email 草稿、日曆、無障礙 HTML）</span>\n', 1),
        ("hidden ? '📤 顯示送校網' : '🙈 隱藏'", "hidden ? '👁 顯示按鈕' : '🙈 隱藏'", 1),
        ('「送校網／存檔」', '「送校網／存檔／轉寄／簽辦／歸檔」', 2),
        ('近期亮點：決行「🗄 批次歸檔」支援一鍵展開最大筆數與續批提示（並修正憑證簽章中提前關窗）、存檔資料夾自選日期在前、窄螢幕「▤ 精簡模式」、純本機「✉ 轉寄 Email」。',
         '彰化版目前提供送校網（填好校網公告，不自動儲存）、存檔、簽辦與會辦意見（填便簽，不自動傳送）、歸檔（「確定」自己按）、轉寄、日曆、無障礙 HTML 與限辦提醒。', 1),
        ('<a class="gw-og-btn" href="https://cagoooo.github.io/Akai/wish/" target="_blank" rel="noopener noreferrer" style="text-decoration:none">💬 回饋／許願</a>\n        ', '', 1),
        ('a@school.tyc.edu.tw, b@school.tyc.edu.tw', 'a@chc.edu.tw, b@chc.edu.tw', 1),
        # 存到自己選的資料夾
        ("${res.saved ? '，並存檔' : ''}", "${res.saveError ? `，但沒有存檔：${res.saveError}` : res.asking ? '；要存檔請在剛打開的分頁按「允許存檔」' : res.saved ? '，並存檔' : ''}", 1),
        (": `✓ 已存 ${res.saved} 個檔案到下載／公文`);", ": res.asking ? '⚠ 還沒有存：請在剛打開的分頁按「允許存檔」' : `✓ 已存 ${res.saved} 個檔案到${res.where ? `「${res.where}」` : '下載／公文'}`);", 1),
        ("save.title = '把本文與附件存到「下載／公文」資料夾（可在「我的設定」自選發文日期或文號在前）';", "save.title = '把本文與附件存起來，預設在「下載／公文」；要換資料夾請到「我的設定」';", 1),
        ("      if (!r.ok) return r;\n      if (!again) {", "      if (!r.ok || r.asking) return r;\n      if (!again) {", 1),
        ("      : !r.saved ? '沒有勾選附件，這封信不會有附件'\n", "      : r.asking ? '附件還沒有存：請在剛打開的分頁按「允許存檔」'\n      : !r.saved ? '沒有勾選附件，這封信不會有附件'\n", 1),
        ("個附件在「下載／${r.folder}」", "個附件在「${r.where || `下載／${r.folder}`}」", 1),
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
    if m['permissions'] != ['storage', 'downloads', 'scripting'] or m['host_permissions'] != [ODIS + '*', GMAIL + 'mail/*']:
        raise BuildError('權限和預期不同，請確認後再更新這個檢查')
    sites = {u for cs in m['content_scripts'] for u in cs['matches']}
    if any(u != SCHOOL and not u.startswith((ODIS, EDMS, NEWS, BOE)) for u in sites):
        raise BuildError('content_scripts 有公文系統、教育處公告簽收與新增公告頁以外的網站')
    for f in ('manifest.json', 'edition.js', 'background.js', 'edms.js', 'edms-main.js', 'odis.js', 'options.js', 'options.html'):
        t = (out / f).read_text(encoding='utf-8')
        if re.search(r"(?:odis|edms)\\?\.tycg\\?\.gov", t):
            raise BuildError(f'{f} 還有桃園公文系統網址')
    return m['version']


def build(out: Path = OUT) -> str:
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for name in FILES:
        text = (SRC / name).read_bytes().decode('utf-8').replace('\r\n', '\n')
        (out / name).write_bytes(patch(name, text).encode('utf-8'))
    for d in DIRS:
        shutil.copytree(SRC / d, out / d)
    for name in OWN:
        shutil.copy(CH / name, out / name)
    shutil.copy(ROOT / 'LICENSE', out / 'LICENSE')
    return check(out)


def main():
    ap = argparse.ArgumentParser(description='產生彰化縣版外掛')
    ap.add_argument('--zip', action='store_true')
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


if __name__ == '__main__':
    main()
