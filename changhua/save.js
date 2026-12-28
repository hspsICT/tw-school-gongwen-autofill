// 請使用者允許寫入自選的資料夾，接著把等著的檔案存進去，存完自動回到原本的分頁
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const F = globalThis.GW_FOLDER;
  const back = Number(new URLSearchParams(location.search).get('back')) || 0;
  let busy = false;
  const say = (t, kind = '') => { $('msg').textContent = t; $('msg').className = kind; };

  async function leave(text) {
    $('actions').hidden = $('tip').hidden = $('lead').hidden = true;
    say(text);
    await new Promise((r) => setTimeout(r, 1200));
    if (back) await chrome.tabs.update(back, { active: true }).catch(() => {});
    const me = await chrome.tabs.getCurrent();
    if (me) await chrome.tabs.remove(me.id);
  }
  // 一份存好就清掉一份；中途失敗時，剩下的還可以改存到「下載」
  async function run(put, where) {
    if (busy) return;
    busy = true;
    $('allow').disabled = $('fallback').disabled = true;
    try {
      say('存檔中…');
      let n = 0;
      for (const j of await F.jobs()) { await put(j); n += j.files.length; await F.dropJob(j.id); }
      await leave(`✓ 已存 ${n} 個檔案到「${where}」`);
    } catch (e) {
      say('✗ ' + (e && e.message ? e.message : e), 'err');
    } finally {
      busy = false;
      $('allow').disabled = $('fallback').disabled = false;
    }
  }
  async function toDownloads(j) {
    for (const f of j.files) {
      await chrome.downloads.download({ url: `data:${f.type || 'application/octet-stream'};base64,${f.b64}`, filename: `${j.path}/${f.name}`, conflictAction: j.unique ? 'uniquify' : 'overwrite', saveAs: false });
    }
  }

  (async () => {
    const dir = await F.get();
    const jobs = await F.jobs();
    if (!dir || !jobs.length) { $('name').textContent = dir ? dir.name : '下載'; $('actions').hidden = $('tip').hidden = $('lead').hidden = true; say('沒有等著存的檔案，可以關掉這個分頁'); return; }
    const save = () => run((j) => F.write(dir, j.sub, j.files, j.unique), dir.name);
    $('name').textContent = dir.name;
    $('list').replaceChildren(...jobs.map((j) => { const li = document.createElement('li'); li.textContent = `${j.sub.split('/').pop()}（${j.files.length} 個檔案）`; return li; }));
    $('allow').addEventListener('click', async () => {
      const r = await dir.requestPermission({ mode: 'readwrite' }).catch((e) => e.message);
      if (r === 'granted') await save();
      else say('Chrome 沒有允許寫入，可以再按一次，或這次先改存到「下載」', 'err');
    });
    $('fallback').addEventListener('click', () => run(toDownloads, '下載'));
    // 其他分頁剛允許過，就不用再按
    const auto = async () => { if (!busy && document.visibilityState === 'visible' && await F.granted(dir)) await save(); };
    document.addEventListener('visibilitychange', auto);
    await auto();
  })().catch((e) => say('✗ ' + (e.message || e), 'err'));
})();
