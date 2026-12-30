"""彰化版自我審查：每次把新版交出去之前跑一次，約一分鐘。

用法：python tools/self_review.py            重新建置、打包並審查
      python tools/self_review.py --publish  公開前使用：多查改動是否都提交、版本號是否已在 GitHub 發布過

只讀檔案和跑測試，不碰公文系統，也不提交、不上傳（--publish 會連 GitHub 看標籤，只讀）。
最後會列出「機器查不到、要人看」的項目，見 changhua/自我審查.md。
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / 'dist' / 'changhua'
WORDS = ROOT / 'private' / '審查字詞.txt'  # 真實校名、帳號等，只留在自己電腦
STORE_DOC = ROOT / '商店送審' / '後台填寫對照表.md'
README = ROOT / 'changhua' / 'README.md'
CHECKLIST = ROOT / 'changhua' / '自我審查.md'

# 核准過的範圍。要增加時先得到使用者同意，再改這裡
PERMISSIONS = {'storage', 'downloads', 'scripting', 'debugger'}
HOST_PERMISSIONS = {'https://mail.google.com/mail/*'}
MATCHES = {
    'https://gdms.chcg.gov.tw/USER/*', 'https://gdms.chcg.gov.tw/LIB/*', 'https://edms.chcg.gov.tw/DocEditorHome*',
    'https://cloudschool.chc.edu.tw/open-news/open-news-news/*', 'https://*.chc.edu.tw/posts/create', 'https://newboe.chc.edu.tw/posts/*',
}
HOSTS = {
    'gdms.chcg.gov.tw', 'edms.chcg.gov.tw', 'cloudschool.chc.edu.tw', 'newboe.chc.edu.tw', '*.chc.edu.tw',
    'mail.google.com', 'calendar.google.com',
    'github.com', 'tabler.io', 'www.w3.org', 'youtu.be', 'meet.go',  # 說明連結、圖示出處、辨識視訊網址用的字
}
FAKE_DOC_NO = {'1150009999', '1150009998', '1150009997', '1150008888', '1150000457', '1150000001'}  # 確認過是虛構的才能加
FAKE_MAIL = re.compile(r'^(?:[ab]|teacher|test)@(?:chc\.edu\.tw|school\.tyc\.edu\.tw|example\.com)$')
FAKE_SITE = {'cloudschool', 'newboe', 'example', 'example2'}

UPSTREAM_TESTS = [
    'node test/edition-defaults.js', 'node test/pdfjs-vendor.js', 'node test/unit.js', 'node test/nss-unit.js',
    'node test/school-news-fab.js extension', 'node test/peer-features.js', 'node test/odis-signmenu-close.js extension/odis.js',
    'node test/odis-sign-late.js extension/odis.js', 'node test/odis-note-approval.js extension/odis.js',
    'node test/odis-batch-archive.js extension/odis.js', 'node test/odis-batch-pagination.js extension/odis.js',
    'node test/odis-toggle.js extension/odis.js', 'node test/edms-fileno.js extension/edms-main.js',
    'node test/edms-send.js extension/edms-main.js', 'node test/incoming-time.js extension/edms-main.js',
    'node test/setup-fix.js extension', 'node test/review-templates.js extension', 'node test/diag-copy.js extension',
    'node test/seo-geo.js', 'python test/county-pack.py', 'python test/chat-notify.py', 'python tools/county_pack.py check',
]
OWN_TESTS = ['changhua-build.js', 'changhua-parser.js', 'changhua-send.js', 'changhua-edms-jobs.js', 'changhua-scenarios.js']

# 故意弄壞：(說明, 檔案, 原文, 換成, 測試, 應該失敗的那一項開頭)。測試抓不到就表示測試本身失效
BROKEN = [
    ('信箱變成公告連結', 'parser.js', "if (/^https?:\\/\\//i.test(String(lk.url || '').trim())) res.links.push(", 'res.links.push(', 'changhua-parser.js', '送校網：相關連結只放網頁'),
    ('歸檔不核對文號', 'odis.js', "!text.includes('(' + job.docNo + ')') || ", '', 'changhua-build.js', '一鍵歸檔：送下一關的確認窗'),
    ('歸檔開關關不掉', 'odis.js', 'if (ok && globalThis.GW_ONE_CLICK_ARCHIVE) ok.click();', 'if (ok) ok.click();', 'changhua-build.js', '一鍵歸檔：送下一關的確認窗'),
    ('讀不出附件名稱就亂猜', 'parser.js', "const label = `附件${hitIdx || ''}`;", 'const label = inferAttachmentLabel(ext, opts.usedNames, topic);', 'changhua-parser.js', '附件檔名：讀不出名稱時寫'),
    ('換行的研習代碼被刪掉', 'parser.js', 'if (!wrapped && /^\\d+$/.test(t))', 'if (/^\\d+$/.test(t))', 'changhua-parser.js', '內文換行：單獨一行的研習代碼'),
    ('騎縫章數字混進內文', 'parser.js', "(it.x > pg.width * 0.9 && /^\\d{1,3}$/.test(it.str.trim())) ||", '', 'changhua-parser.js', '內文：騎縫章的數字'),
    ('星期五被當成項目', 'parser.js', '(/日$/.test(before) &&', '(false &&', 'changhua-parser.js', '內文換行：「(五)前」'),
    ('時間被切進連結', 'parser.js', '(?:[0-9]{0,2}(?:前|止|起))?', '', 'changhua-parser.js', '內文連結：時間'),
    ('退回也代按', 'edms-main.js', "    if (/^退回/.test(evn)) return '傳送方式是「退回」，為安全起見請自己確認後再按確定';\n    if (/^決行/", "    if (/^退回/.test(evn)) return '';\n    if (/^決行/", 'changhua-send.js', '不留意見直接傳送：退回不代按'),
    ('存檔失敗照樣傳送', 'edms-main.js', "if (saved !== 'ok') throw", 'if (!saved) throw', 'changhua-send.js', '自動傳送：存檔失敗就停手'),
    ('看不出有沒有存好也照樣傳送', 'edms-main.js', "if (saved !== 'ok') throw", "if (saved === 'bad') throw", 'changhua-send.js', '自動傳送：看不出有沒有存好'),
    ('第二層決行直接送給校長', 'edms-main.js', '/校長/.test(user) &&', 'false &&', 'changhua-send.js', '自動傳送：第二、三層決行'),
    ('標題剩下半句', 'parser.js', 'for (let i = 0; i < 2; i++) s = s.replace(', 'for (let i = 0; i < 0; i++) s = s.replace(', 'changhua-parser.js', '標題：截掉「請踴躍登記」後'),
    ('搜尋結果頁沒有按鈕', 'boe.js', "return cell && ", 'return false && ', 'changhua-build.js', '公告簽收：搜尋和科室分類'),
    ('存檔號洗掉其他設定', 'edms.js', '        ...(prev || {}),\n', '', 'changhua-scenarios.js', '存進我的設定：已經關掉的自動傳送'),
    ('同名附件放錯內容', 'odis.js', 'rawFiles[x.from]', 'rawFiles.find((r) => r.name === rawFiles[x.from].name)', 'changhua-scenarios.js', '轉寄：兩個附件同名時'),
    ('長檔名少了副檔名', 'parser.js', 't.slice(0, n - ext.length).trim() + ext', 't.slice(0, n)', 'changhua-scenarios.js', '存檔：原檔名超過長度上限'),
    ('登入頁當成附件', 'odis.js', "/^\\W*<(!doctype|html|head|script)/i.test(", 'false && (', 'changhua-scenarios.js', '公文清單：下載到的是登入頁'),
    ('連續送校網互相蓋掉', 'background.js', 's.delete(IDBKeyRange.upperBound(id - MAX_AGE_MS));', 's.clear();', 'changhua-scenarios.js', '送校網：連續按兩份公文'),
    ('重新整理打斷轉寄', 'odis.js', "#gw-email-modal, .gw-signmenu, .gw-btn.post:disabled", '.gw-none', 'changhua-scenarios.js', '公文清單：轉寄視窗開著時'),
    ('同名檔案蓋掉另一份公文', 'background.js', "conflictAction: shared ? 'uniquify' : 'overwrite'", "conflictAction: 'overwrite'", 'changhua-scenarios.js', '存檔：資料夾名稱沒有文號時'),
]


def scan_private(text, words):
    """找出不可以公開的內容，回傳看到的字"""
    bad = [w for w in words if w.lower() in text.lower()]
    bad += [x for x in re.findall(r'(?<!\d)1[01]\d(?:0\d{6}|\d{7})(?!\d)', text) if x not in FAKE_DOC_NO]
    bad += [x for x in re.findall(r'[\w.+-]+@[\w-]+(?:\.[A-Za-z]{2,})+', text, re.A) if not FAKE_MAIL.match(x)]
    bad += [x + '.chc.edu.tw' for x in re.findall(r'([a-z0-9-]+)\.chc\.edu\.tw', text) if x not in FAKE_SITE]
    return sorted(set(bad))


def scan_scope(manifest, code):
    """找出超過核准範圍的權限、網站和外部程式"""
    bad = [f'權限 {x}' for x in set(manifest.get('permissions', [])) ^ PERMISSIONS]
    bad += [f'主機權限 {x}' for x in set(manifest.get('host_permissions', [])) ^ HOST_PERMISSIONS]
    bad += [f'選用權限 {x}' for k in ('optional_permissions', 'optional_host_permissions') for x in manifest.get(k, [])]
    bad += [f'執行網站 {x}' for x in {m for c in manifest.get('content_scripts', []) for m in c['matches']} ^ MATCHES]
    bad += [f'連到 {x}' for x in set(re.findall(r'https?://([A-Za-z0-9*-]+(?:\.[A-Za-z0-9*-]+)+)', code)) - HOSTS]
    bad += [f'可執行外部程式 {x}' for x in re.findall(r'\beval\(|new Function\(|<script[^>]+src=["\']https?:', code)]
    return sorted(bad)


def run(cmd):
    """回傳 (成功, 輸出)"""
    if cmd[0] == 'python':
        cmd = [sys.executable, *cmd[1:]]
    try:
        r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=240, env={**os.environ, 'PYTHONUTF8': '1'})
    except subprocess.TimeoutExpired:
        return False, '超過 4 分鐘沒有跑完'
    return r.returncode == 0, r.stdout + ('' if r.returncode == 0 else r.stderr)


def git(*a):
    return subprocess.run(['git', *a], cwd=ROOT, capture_output=True, text=True, encoding='utf-8', errors='replace').stdout


def version_used(ver):
    """上次提交的就是這個版本號，內容卻又改了：要升版號"""
    try:
        last = json.loads(git('show', 'HEAD:changhua/manifest.json'))['version']
    except ValueError:
        return ['讀不到上次提交的版本號']
    changed = git('status', '--short', '--', 'changhua', 'tools/build_changhua.py', ':!changhua/*.md').strip()
    return [f'v{ver} 已經提交過，內容又有改，要升版號'] if last == ver and changed else []


def published(ver):
    """GitHub 上已經有這個版本的下載頁標籤"""
    tags = git('ls-remote', '--tags', 'hspsict')
    if 'refs/tags/' not in tags:
        return ['查不到 GitHub 上的版本，請確認網路後重跑']
    return [f'v{ver} 在 GitHub 已經發布過，要升版號'] if re.search(rf'refs/tags/changhua-v{re.escape(ver)}$', tags, re.M) else []


def public_texts():
    """會公開的文字檔：外掛成品、彰化原始檔、彰化測試與工具"""
    files = [p for d in (DIST, ROOT / 'changhua') for p in d.rglob('*') if p.is_file() and 'vendor' not in p.parts]
    files += [*(ROOT / 'test').glob('changhua-*.js'), ROOT / 'tools' / 'build_changhua.py', ROOT / 'tools' / 'make_icons.py', Path(__file__)]
    return {p: p.read_text(encoding='utf-8') for p in files if p.suffix in {'.js', '.html', '.css', '.json', '.md', '.py'}}


def main():
    ap = argparse.ArgumentParser(description='彰化版自我審查')
    ap.add_argument('--publish', action='store_true', help='公開前使用：多查改動是否都提交、版本號是否已發布過')
    args = ap.parse_args()
    t0 = time.time()
    results = []

    def report(name, bad):
        results.append(not bad)
        print(f'{"✗" if bad else "✓"} {name}' + ''.join(f'\n    {str(x)[:300]}' for x in (bad or [])[:8]), flush=True)

    ok, out = run(['python', 'tools/build_changhua.py', '--zip', '--store'])
    if not ok:
        print('✗ 建置失敗，後面都不用查了\n' + out)
        sys.exit(1)
    manifest = json.loads((DIST / 'manifest.json').read_text(encoding='utf-8'))
    ver = manifest['version']
    print(f'審查彰化版 v{ver}\n\n一、檔案')

    # 1. 桃園原版不可以改
    report('桃園原版（extension/）沒有被改到', git('status', '--short', '--', 'extension').splitlines())

    # 2. 版本一致、ZIP 就是測的這一版
    bad = []
    if f'（v{ver}）' not in README.read_text(encoding='utf-8'):
        bad.append(f'README 的「目前狀態」不是 v{ver}')
    if STORE_DOC.exists():
        doc = STORE_DOC.read_text(encoding='utf-8')
        bad += [f'送審對照表沒有 {x}' for x in (f'（v{ver} 草稿）', f'store-changhua-v{ver}.zip') if x not in doc]
    bad += version_used(ver)
    report('版本號一致', bad)
    want = {p.relative_to(DIST).as_posix(): p.read_bytes() for p in DIST.rglob('*') if p.is_file()}
    bad = []
    for name, top in ((f'gongwen-changhua-v{ver}.zip', 'gongwen-changhua/'), (f'store-changhua-v{ver}.zip', '')):
        with zipfile.ZipFile(DIST.parent / name) as z:
            if {n: z.read(n) for n in z.namelist()} != {top + k: v for k, v in want.items()}:
                bad.append(f'{name} 和測試的內容不同')
    report('ZIP 內容和測試的版本相同', bad)

    # 3. 個資與範圍
    print('\n二、隱私和權限')
    words = []
    if WORDS.exists():
        words = [x.strip() for x in WORDS.read_text(encoding='utf-8').splitlines() if x.strip() and not x.startswith('#')]
    texts = public_texts()
    bad = [f'{p.relative_to(ROOT).as_posix()}：{"、".join(x)}' for p, t in texts.items() if p != Path(__file__) and (x := scan_private(t, words))]
    own = scan_private(texts[Path(__file__)], words)
    if own:
        bad.append(f'tools/self_review.py：{"、".join(own)}')
    if not words:
        bad.append('找不到 private/審查字詞.txt，沒有查到真實校名')
    report('公開的檔案沒有真實校名、文號、信箱、校網網址', bad)
    code = '\n'.join(t for p, t in texts.items() if DIST in p.parents)
    report('權限、執行網站、連線對象都在核准範圍內', scan_scope(manifest, code))
    # 這兩項檢查自己也要測：給它壞的內容，一定要抓到
    fake_no, fake_mail, fake_site = '115' + '0001234', 'someone' + '@gmail.com', 'abcd' + '.chc.edu.tw'
    bad = [f'抓不到 {x}' for x in (fake_no, fake_mail, fake_site) if not scan_private(f'「{x}」', [])]
    bad += [f'抓不到字詞 {w}' for w in words if not scan_private(f'測試{w}測試', words)]
    if not scan_scope({**manifest, 'permissions': [*manifest['permissions'], 'tabs']}, code):
        bad.append('抓不到多出來的權限')
    if not scan_scope(manifest, code + " fetch('https:" + "//collect.example.com/x')"):
        bad.append('抓不到多出來的連線對象')
    report('以上兩項檢查遇到壞內容真的會報錯', bad)

    # 4. 測試，與故意弄壞的版本
    print('\n三、測試（約兩分鐘）', flush=True)
    with tempfile.TemporaryDirectory(prefix='gw-review-') as tmp:
        jobs = {}
        broken = []
        with ThreadPoolExecutor(max_workers=max(2, min(8, (os.cpu_count() or 4) // 2))) as pool:
            for t in OWN_TESTS:
                jobs[t] = pool.submit(run, ['node', f'test/{t}', 'dist/changhua'])
            for i, (name, file, old, new, test, expect) in enumerate(BROKEN):
                d = Path(tmp) / str(i)
                shutil.copytree(DIST, d)
                src = (d / file).read_text(encoding='utf-8')
                if src.count(old) != 1:
                    broken.append((name, expect, None))
                    continue
                (d / file).write_text(src.replace(old, new), encoding='utf-8', newline='')
                broken.append((name, expect, pool.submit(run, ['node', f'test/{test}', d.as_posix()])))
            for p in sorted(DIST.rglob('*.js')):
                if 'vendor' not in p.parts:
                    jobs[f'語法 {p.name}'] = pool.submit(run, ['node', '--check', str(p)])
            for c in UPSTREAM_TESTS:
                jobs[c] = pool.submit(run, c.split())

        for t in OWN_TESTS:
            ok, out = jobs[t].result()
            n = len(re.findall(r'^通過', out, re.M))
            fails = re.findall(r'^失敗.*', out, re.M)
            report(f'{t}：{n} 項通過', fails or ([] if ok and n else [out[-300:] or '沒有輸出']))
        report('程式語法', [f'{k}：{f.result()[1][-200:]}' for k, f in jobs.items() if k.startswith('語法') and not f.result()[0]])
        report(f'桃園原版測試：{len(UPSTREAM_TESTS)} 項', [f'{c}：{jobs[c].result()[1][-200:]}' for c in UPSTREAM_TESTS if not jobs[c].result()[0]])
        bad = []
        for name, expect, f in broken:
            if f is None:
                bad.append(f'「{name}」要弄壞的那段程式找不到了，請更新 BROKEN')
            elif not re.search('^失敗：' + re.escape(expect), f.result()[1], re.M):
                bad.append(f'「{name}」弄壞了，測試卻沒有發現')
        report(f'故意弄壞 {len(BROKEN)} 種，測試都抓得到', bad)

    if args.publish:
        print('\n四、公開前')
        report('改動都已經提交', git('status', '--short').splitlines())
        report('這個版本號還沒有發布過', published(ver))

    # 5. 人要看的
    print('\n要人確認的（機器查不到）')
    section = re.search(r'## 還沒有用真公文測過\n(.*?)(?=\n## |\Z)', CHECKLIST.read_text(encoding='utf-8'), re.S) if CHECKLIST.exists() else None
    todo = re.findall(r'^- .*', section.group(1), re.M) if section else []
    print('  還沒有用真公文測過：' + ('' if todo else '清單是空的，請確認真的都測過'))
    for x in todo:
        print('  ' + x)
    print('  其他項目請照 changhua/自我審查.md 逐項回答。')

    bad = results.count(False)
    print(f'\n{"✗ 有 " + str(bad) + " 項沒過，先不要交出去" if bad else "✓ 自動審查全部通過"}（{len(results)} 項，{time.time() - t0:.0f} 秒）')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
