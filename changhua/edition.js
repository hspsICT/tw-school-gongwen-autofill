/*
 * 版本設定（彰化縣學校版）。
 * 開放：存檔、轉寄、日曆、複製無障礙 HTML、限辦提醒、複製清單、簽辦、會辦意見、歸檔、送校網。
 * 簽辦預設自動傳送、會辦預設只填便簽，每一份都能在選單改，設定頁可以整個關掉；核對傳送方式與對象後代按「確定」（退回、決行、發文不代按）。
 * 歸檔預設按一下就送到檔管人員，設定頁可以關掉；核對文號、傳送方式與對象後代按「確定」；不填 PIN 碼，不提供批次歸檔。
 * 送校網：填好雲端學務系統「新增訊息」或校網自帶的「新增公告」（在設定頁選），儲存由承辦人自己按。
 */
(function (root) {
  'use strict';
  const TEMPLATES = [
    { label: '擬存參', text: '擬存參', level: '第二層決行' },
    { label: '網路公告周知', text: '網路公告周知', level: '第二層決行' },
    { label: '依說明辦理', text: '依說明辦理', level: '第二層決行' },
  ];
  // 寫信網址：中文每個字編碼後要 9 個字元，太長 Gmail 會回 400（2026-12-28 實測上限約 8,200）。
  // 放不下就不放半截內文，改請使用者貼上已複製的完整內文。
  root.gwMailUrls = (to, subject, body, copied) => {
    const e = encodeURIComponent;
    const tip = copied ? '（內文較長，已經複製好了：請刪掉這一行，按 Ctrl+V 貼上）' : '（內文較長：請回公文系統按「複製內文」，再貼到這裡）';
    const fit = (head, text, max) => {
      const full = head + e(text);
      return full.length <= max ? { url: full, long: false } : { url: head + e(tip), long: true };
    };
    const g = fit(`https://mail.google.com/mail/?view=cm&fs=1${to ? '&to=' + e(to) : ''}&su=${e(subject)}&body=`, body, 7000);
    return { gmail: g.url, gmailLong: g.long };
  };
  // 校網自帶公告的網址：只收 https://學校.chc.edu.tw，貼哪一頁都可以；不對就回傳空字串
  root.gwSchoolOrigin = (v) => {
    try {
      const h = new URL(/^https?:\/\//i.test(String(v).trim()) ? String(v).trim() : 'https://' + String(v).trim()).hostname;
      return /^[a-z0-9-]+\.chc\.edu\.tw$/.test(h) && !/^(cloudschool|newboe|www)\./.test(h) ? 'https://' + h : '';
    } catch (e) { return ''; }
  };
  root.GW_EDITION = {
    id: 'changhua',
    label: '彰化縣學校版',
    odisUrl: 'https://gdms.chcg.gov.tw/',
    newsUrl: 'https://cloudschool.chc.edu.tw/open-news/open-news-news/index', // 雲端學務系統「訊息管理」，各校同一個網址
    batchArchive: false,
    convertHost: 'tw.edu.chc.gw_convert',
    defaultCreateUrl: '',
    openOptionsOnInstall: true,
    suggested: TEMPLATES,
    defaults: {
      configured: false,
      office: '',
      title: '',
      createUrl: '',
      postPrefix: '', // 公告標題開頭，預設不加，可在設定頁改
      classes: [],
      templates: TEMPLATES,
      uiButtons: { post: true, save: true, email: true, sign: true, archive: true },
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
