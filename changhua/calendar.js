/*
 * 加入日曆：從公文找出活動日期和截止日，做成 Google 日曆的新增連結。
 * 原版只抓第一個日期、只記一天；這裡支援多天活動、多個日期、報名截止與地點，由使用者挑要加哪一個。
 * 只開 Google 日曆的新增畫面，「儲存」由使用者自己按。
 */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const WD = '日一二三四五六';
  const p2 = (n) => String(n).padStart(2, '0');
  const WEEK = '(?:[（(](?:星期|週|周|禮拜)?([一二三四五六日天])[）)])?';
  const RE_DATE = new RegExp(`(?<!\\d)(?:(?:中華民國|民國|西元)?(\\d{2,4})年)?(\\d{1,2})月(\\d{1,2})日${WEEK}|(?<![\\d/.])(\\d{3,4})[/.](\\d{1,2})[/.](\\d{1,2})(?!\\d)${WEEK}|(?<![\\d/.])(\\d{1,2})/(\\d{1,2})[（(](?:星期|週|周)?([一二三四五六日天])[）)]`, 'y');
  const RE_DAY = new RegExp(`(\\d{1,2})日${WEEK}`, 'y');
  const RE_CLOCK = /[，,]?(?:當日|當天|於|自)?(上午|早上|下午|晚上|晚間|中午)?(\d{1,2})(?:[時點]|[:：](?=\d{2}))(\d{1,2}|半)?分?整?/y;
  const RE_TO = /起?(?:至|到|迄|～|~|-|－|–|—)/y;
  const RE_AND = /(?:、|及|和|與|暨)/y;
  const at = (re, s, i) => { re.lastIndex = i; return re.exec(s); };
  const DUE_WORD = '報名|收件|繳交|繳件|填報|申請|送件|投稿|徵件|推薦|回復|回覆|薦派';

  const mk = (y, m, d) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() : NaN;
  };
  const west = (y) => (y < 1911 ? y + 1911 : y);
  const show = (t) => { const x = new Date(t); return `${x.getUTCFullYear() - 1911}/${p2(x.getUTCMonth() + 1)}/${p2(x.getUTCDate())}（${WD[x.getUTCDay()]}）`; };
  const ymd = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
  const hm = (c) => `${p2(c.h)}:${p2(c.m)}`;

  function clock(s, i, from) {
    const m = at(RE_CLOCK, s, i);
    if (!m) return null;
    let h = Number(m[2]);
    const min = m[3] === '半' ? 30 : Number(m[3] || 0);
    if (/下午|晚/.test(m[1] || '') && h < 12) h += 12;
    // 「下午2時至4時」「上午9時至1時」：後面沒寫上下午，又比開始早，就是下午
    if (!m[1] && from && h < 12 && h * 60 + min <= from.h * 60 + from.m) h += 12;
    if (h > 23 || min > 59) return null;
    return { h, m: min, end: i + m[0].length };
  }

  // 找出一段文字裡的日期（含連續幾天、起訖時間）
  function scan(s, docTime) {
    const out = [];
    let year = 0;
    const readDate = (i) => {
      const m = at(RE_DATE, s, i);
      if (!m) return null;
      const y0 = Number(m[1] || m[5] || 0);
      const mo = Number(m[2] || m[6] || m[9]);
      const d = Number(m[3] || m[7] || m[10]);
      if (y0) year = west(y0);
      let y = year;
      if (!y) { // 沒寫年份：以發文日期推算，早於發文日兩個月以上就是隔年
        y = new Date(docTime).getUTCFullYear();
        if (mk(y, mo, d) < docTime - 60 * DAY) y += 1;
      }
      const t = mk(y, mo, d);
      return Number.isNaN(t) ? null : { t, wd: m[4] || m[8] || m[11] || '', end: i + m[0].length };
    };
    const readNext = (i, prev) => {
      const full = readDate(i);
      if (full) return full;
      const m = at(RE_DAY, s, i);
      if (!m) return null;
      const p = new Date(prev);
      const t = mk(p.getUTCFullYear(), p.getUTCMonth() + 1, Number(m[1]));
      return Number.isNaN(t) ? null : { t, wd: m[2] || '', end: i + m[0].length };
    };
    for (let i = 0; i < s.length;) {
      const first = readDate(i);
      if (!first) { i++; continue; }
      const g = { from: i, start: first.t, last: first.t, wds: [first], c1: null, c2: null };
      let pos = first.end;
      const readClock = () => {
        const a = clock(s, pos);
        if (!a) return;
        pos = a.end;
        if (g.last !== g.start) { if (g.c1 && !g.c2) g.c2 = a; } else g.c1 = a;
        const to = at(RE_TO, s, pos);
        const b = to && clock(s, pos + to[0].length, a);
        if (b && g.last === g.start) { g.c2 = b; pos = b.end; }
      };
      readClock();
      for (;;) {
        const to = at(RE_TO, s, pos);
        const and = !to && at(RE_AND, s, pos);
        const join = to || and;
        const next = join && readNext(pos + join[0].length, g.last);
        if (!next || next.t <= g.last || next.t - g.start > 366 * DAY) break;
        if (and && next.t !== g.last + DAY) break; // 不連續的日期各自一筆
        g.last = next.t; g.wds.push(next); pos = next.end;
        readClock();
      }
      g.to = pos;
      out.push(g);
      i = pos;
    }
    return out;
  }

  function events(g, meta = {}) {
    const P = root.GongwenParser;
    const obj = g || {};
    const flat = (t) => P.cleanText(String(t || '')).replace(/[０-９：／（）]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/https?:\/\/[\x21-\x7e]+/g, '，').replace(/\s+/g, '');
    const docM = flat(obj.date || meta.date).match(/(\d{2,4})[年/.](\d{1,2})[月/.](\d{1,2})/);
    const now = new Date();
    let doc = docM ? mk(west(Number(docM[1])), Number(docM[2]), Number(docM[3])) : NaN;
    if (Number.isNaN(doc)) doc = mk(now.getFullYear(), now.getMonth() + 1, now.getDate());

    const lines = [];
    for (const [sec, ps] of Object.entries(obj.paragraphs || {})) {
      if (/附件|正本|副本|主旨/.test(sec)) continue;
      for (const p of ps || []) if (p && p.text) lines.push(p.text);
    }
    const subject = obj.subject || meta.subject || '';
    if (subject) lines.push(subject);

    let place = '';
    for (const l of lines) {
      const m = flat(l).match(/(?:開會|活動|研習|辦理|比賽|競賽|上課|集合)?(?:地點|場地)[:]([^。；]{2,60})/);
      if (m) { place = m[1]; break; }
    }
    const base = (obj.subject ? P.buildTitle(obj) : '') || subject || '公文行程';
    const found = [];
    for (const raw of lines) {
      const s = flat(raw);
      let prevEnd = 0;
      for (const d of scan(s, doc)) {
        const clause = Math.max(s.lastIndexOf('。', d.from), s.lastIndexOf('；', d.from)) + 1;
        const before = s.slice(Math.max(clause, prevEnd), d.from);
        const after = s.slice(d.to, d.to + 60);
        prevEnd = d.to;
        if (d.last < doc) continue; // 比發文日早的是引用前函的日期
        if (/^[^，。；、]{0,30}(?:字第|號函|號書函|號令)/.test(after)) continue;
        const due = (d.last === d.start ? /^[(]?含?[)]?(?:以前|之前|前(?!往)|截止|為止|止)/ : /^[(]?含?[)]?(?:以前|之前|前(?!往)|截止)/).test(after) || /即日起至?$/.test(before)
          || new RegExp(`(?:${DUE_WORD}|截止)[^，。；]{0,15}$`).test(before);
        let name = '';
        let where = '';
        if (due) {
          const w = `${before}${after.split(/[。；]/)[0]}`.match(new RegExp(DUE_WORD));
          name = `${w ? w[0] : ''}截止`;
        } else {
          const m = after.match(/^[，,]?(?:假|於|在)([^，。；]{2,30}?)(?:辦理|舉行|舉辦|召開|進行)/);
          where = m ? m[1] : place;
          if (/^[^，。；]{0,6}(?:公布|公告|放榜)/.test(after)) { name = '公布'; where = ''; }
          else {
            // 日期前面就是場次名稱，例如「(2)再啟程親子工作坊116年2月21日」
            const n = s.slice(0, d.from).replace(/^(?:[(]?[一二三四五六七八九十\d]+[)、.．]+)+/, '').replace(/(?:訂於|定於|將於|擇於|於|自|為|:)+$/, '').replace(/(?:開會|活動|研習|比賽|競賽|辦理|舉辦|上課)?(?:日期|時間)$/, '');
            if (n.length >= 2 && n.length <= 20 && !/[，。；、「」]|^(?:旨|本|有關|茲|爰|辦理|活動$)/.test(n)) name = n;
          }
        }
        const bad = d.wds.find((x) => x.wd && x.wd.replace('天', '日') !== WD[new Date(x.t).getUTCDay()]);
        found.push({ due, name, where, start: due ? d.last : d.start, last: d.last, c1: d.c1, c2: d.c2, line: raw.trim(), warn: bad ? `公文寫星期${bad.wd}，但 ${show(bad.t)}，請核對` : '' });
      }
    }
    const uniq = found.filter((e, i) => !found.some((o, j) => j !== i && o.due === e.due && o.start <= e.start && o.last >= e.last
      && ((o.last - o.start) > (e.last - e.start) || j < i)));
    return uniq.sort((a, b) => a.start - b.start).slice(0, 12).map((e) => {
      let dates;
      let label;
      const span = e.last !== e.start;
      if (!e.due && e.c1 && (!span || e.c2)) {
        const a = Date.UTC(1970, 0, 1, e.c1.h, e.c1.m) + e.start;
        const b = e.c2 ? Date.UTC(1970, 0, 1, e.c2.h, e.c2.m) + e.last : a + 3600000;
        const f = (t) => `${ymd(t)}T${new Date(t).toISOString().slice(11, 16).replace(':', '')}00`;
        dates = `${f(a)}/${f(b)}`;
        label = span ? `${show(e.start)} ${hm(e.c1)} – ${show(e.last)} ${hm(e.c2)}` : `${show(e.start)} ${hm(e.c1)}${e.c2 ? `–${hm(e.c2)}` : ' 開始'}`;
      } else {
        dates = `${ymd(e.start)}/${ymd(e.last + DAY)}`;
        const c = e.due && (e.c2 || e.c1);
        if (c) e.name = `${e.name} ${hm(c)}`;
        label = span ? `${show(e.start)} – ${show(e.last)}` : show(e.start);
      }
      const text = e.due ? `【${e.name}】${base}` : (e.name && !base.includes(e.name) ? `${e.name}－${base}` : base);
      const details = [
        obj.docNo || meta.docNo ? `文號：${obj.docNo || meta.docNo}` : '',
        obj.agency ? `發文機關：${obj.agency}` : '',
        subject ? `主旨：${subject.slice(0, 160)}` : '',
        e.line !== subject.trim() ? `公文原文：${e.line.slice(0, 160)}` : '',
      ].filter(Boolean).join('\n');
      const enc = encodeURIComponent;
      const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${enc(text.slice(0, 100))}&dates=${enc(dates)}&ctz=Asia%2FTaipei&details=${enc(details)}${e.where ? `&location=${enc(e.where.slice(0, 80))}` : ''}`;
      return { due: e.due, name: e.name, dateLabel: label, location: e.where, warn: e.warn, text, dates, url };
    });
  }
  root.gwCalendarEvents = events;
  // 日期讀不出來也不能影響轉寄
  root.gwWithEvents = (draft, g, meta) => {
    try { draft.events = events(g, meta); } catch (e) { draft.events = []; }
    return draft;
  };

  // 畫面：只有一個日期就直接開；有好幾個就列出來讓使用者挑
  root.gwCalendarPicker = (doc, btn, status, list) => {
    let box = null;
    const open = (e) => {
      window.open(e.url, '_blank', 'noopener');
      status.textContent = `✓ 已開啟 Google 日曆（${e.dateLabel}），核對後按「儲存」${e.warn ? `。⚠ ${e.warn}` : ''}`;
    };
    btn.addEventListener('click', () => {
      if (list.length === 1 && !list[0].warn) { open(list[0]); return; }
      if (box) { box.remove(); box = null; btn.setAttribute('aria-expanded', 'false'); return; }
      box = doc.createElement('div');
      box.className = 'gw-cal-list';
      box.style.cssText = 'margin:8px 0;padding:8px;border:1px solid #cbd5e1;border-radius:8px;background:#fff';
      const head = doc.createElement('div');
      head.style.cssText = 'font-size:13px;font-weight:700;color:#1c2a21;margin-bottom:6px';
      head.textContent = '要加入哪一個？（可以一個一個加）';
      box.append(head);
      for (const e of list) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'gw-cal-item';
        b.style.cssText = 'display:block;width:100%;height:auto;opacity:1;margin:0 0 6px;padding:7px 10px;border:1px solid #94a3b8;border-radius:6px;background:#f8fafc;color:#1c2a21;font:14px/1.5 "Microsoft JhengHei",sans-serif;text-align:left;cursor:pointer';
        b.textContent = `${e.due ? '⏰' : '📅'} ${e.dateLabel}　${e.name || '活動'}${e.location ? `　📍${e.location.slice(0, 24)}` : ''}${e.warn ? `　⚠ ${e.warn}` : ''}`;
        b.addEventListener('click', () => { open(e); b.style.background = '#dcfce7'; });
        box.append(b);
      }
      status.after(box);
      btn.setAttribute('aria-expanded', 'true');
      if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
      box.querySelector('button').focus();
    });
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
