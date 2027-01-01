/* Shared by the server (marking) and the browser (live preview).
   Turns what the teacher typed into numbered questions + a separate answer key. */
(function (root, f) {
  if (typeof module === 'object' && module.exports) module.exports = f();
  else root.Engine = f();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];

  const TYPES = {
    gap: 'Gap fill: notes, table, form, flow-chart, summary, sentences, short answers',
    mcq: 'Multiple choice: one answer',
    multi: 'Multiple choice: choose TWO or more',
    tfng: 'True / False / Not Given',
    ynng: 'Yes / No / Not Given',
    match: 'Matching: features, information, sentence endings, map or plan labels',
    headings: 'Matching headings (dragged into the passage)'
  };
  const DEFAULT_INSTRUCTIONS = {
    gap: 'Complete the notes below. Write <b>ONE WORD AND/OR A NUMBER</b> for each answer.',
    mcq: 'Choose the correct letter, <b>A</b>, <b>B</b> or <b>C</b>.',
    multi: 'Choose <b>TWO</b> letters, <b>A–E</b>.',
    tfng: 'Do the following statements agree with the information in the passage? Choose <b>TRUE</b> if the statement agrees with the information, <b>FALSE</b> if it contradicts the information, or <b>NOT GIVEN</b> if there is no information on this.',
    ynng: 'Do the following statements agree with the views of the writer? Choose <b>YES</b> if the statement agrees with the writer, <b>NO</b> if it contradicts the writer, or <b>NOT GIVEN</b> if it is impossible to say what the writer thinks.',
    match: 'Match each statement with the correct option.',
    headings: 'Choose the correct heading for each paragraph and drag it into the gap in the passage.'
  };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<i>$1</i>');
  const stripTags = s => String(s || '').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
  const lines = t => String(t || '').replace(/\r/g, '').split('\n').map(x => x.trim()).filter(Boolean);
  const stripNumber = s => s.replace(/^\(?\d{1,2}(?:[.)]|\t)\s*/, '');

  /* ---- text formats the teacher types ---- */

  function parseOptions(text, style) {
    const marks = style === 'i' ? ROMAN : LETTERS;
    const ls = lines(text);
    const loose = ls.length > 1 && ls.every((l, i) => l.toLowerCase().startsWith((marks[i] || '~').toLowerCase() + ' '));
    return ls.map((l, i) => {
      const k = marks[i] || String(i + 1);
      const m = l.match(/^([A-Za-z]{1,5})(\s*[.):]\s*|\t\s*|\s+)(.*)$/);
      if (m && m[1].toLowerCase() === k.toLowerCase() && (loose || /[.):\t]/.test(m[2]))) l = m[3];
      return { k, t: l.toLowerCase() === k.toLowerCase() ? '' : inline(l) };
    });
  }

  /* Question line(s), then options "A. text"; "*" before the right one, or an "Answer: B" line. */
  function parseChoices(text) {
    const out = [];
    let cur = null;
    const optRe = /^(\*(?!\*))?\s*([A-Ja-j])(?:[.):]|\t|\s{2,})\s*(.+)$/;
    for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
      const l = raw.trim();
      if (!l) continue;
      const ans = l.match(/^(?:answers?|ans|key)\s*[:=-]\s*(.+)$/i);
      if (ans && cur && cur.options.length) {
        (ans[1].toUpperCase().match(/[A-J]/g) || []).forEach(k => { if (!cur.answers.includes(k)) cur.answers.push(k); });
        continue;
      }
      const o = l.match(optRe);
      const expected = cur ? LETTERS[cur.options.length] : null;
      if (cur && o && o[2].toUpperCase() === expected) {
        cur.options.push({ k: expected, t: inline(o[3]) });
        if (o[1]) cur.answers.push(expected);
        continue;
      }
      if (!cur || cur.options.length) { cur = { stem: [], options: [], answers: [] }; out.push(cur); }
      cur.stem.push(inline(cur.stem.length ? l : stripNumber(l)));
    }
    return out.map(q => ({ text: q.stem.join('<br>'), options: q.options, answers: q.answers.sort() }));
  }

  /* "Statement | ANSWER" on each line */
  function parsePairs(text) {
    return lines(text).map(l => {
      const i = l.lastIndexOf('|');
      return i < 0 ? { text: inline(stripNumber(l)), ans: '' }
        : { text: inline(stripNumber(l.slice(0, i).trim())), ans: l.slice(i + 1).trim() };
    });
  }

  function verdict(a, yn) {
    const s = String(a || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (['NG', 'NOTGIVEN', 'N/G'].includes(s)) return 'NOT GIVEN';
    if (yn) return ['Y', 'YES'].includes(s) ? 'YES' : ['N', 'NO'].includes(s) ? 'NO' : '';
    return ['T', 'TRUE'].includes(s) ? 'TRUE' : ['F', 'FALSE'].includes(s) ? 'FALSE' : '';
  }

  /* [colour / color] or [colour | color] or [(the) library]. "12/05" stays one answer. */
  function acceptList(raw) {
    const s = stripTags(raw).replace(/\s+/g, ' ').trim();
    if (!s) return [];
    const parts = s.includes('|') ? s.split('|') : s.split(/\/(?!\d)|(?<!\d)\/(?=\d)/);
    const out = [];
    for (let p of parts) {
      p = p.trim();
      if (!p) continue;
      let forms = [p];
      for (let n = 0; n < 4 && forms.some(f => /\([^()]*\)/.test(f)); n++) {
        forms = forms.flatMap(f => /\([^()]*\)/.test(f)
          ? [f.replace(/\(([^()]*)\)/, '$1'), f.replace(/\([^()]*\)/, '')] : [f]);
      }
      forms.forEach(f => { f = f.replace(/\s+/g, ' ').trim(); if (f && !out.includes(f)) out.push(f); });
    }
    return out;
  }

  const norm = s => String(s == null ? '' : s).normalize('NFKC').toLowerCase()
    .replace(/[\u2018\u2019\u02bc`´]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, '-')
    .replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim()
    .replace(/[.,;:!?]+$/, '').trim();

  function optionKey(options, ans) {
    const a = norm(stripTags(ans));
    const o = options.find(o => o.k.toLowerCase() === a) || options.find(o => norm(stripTags(o.t)) === a);
    return o ? o.k : '';
  }

  /* ---- compile ---- */

  function compileSection(section, kind) {
    let n = 0;
    const key = {}, problems = [];
    const parts = ((section && section.parts) || []).map((p, pi) => {
      const first = n + 1;
      const where = () => `${kind === 'reading' ? 'Passage' : 'Part'} ${pi + 1}`;
      const groups = (p.groups || []).map((g, gi) => {
        const from = n + 1;
        const gid = `p${pi}g${gi}`;
        const out = { gid, type: g.type, title: g.title || '', titleCenter: !!g.titleCenter, instructions: g.instructions || '', image: g.image || '', items: [], options: [], reuse: !!g.reuse, display: g.display || 'drag' };
        const missing = q => problems.push(`${where()}, question ${q}: no valid answer set`);
        if (g.type === 'gap') {
          out.options = parseOptions(g.options, 'A');
          out.html = String(g.html || '').replace(/\[([^\[\]]*)\]/g, (_, a) => {
            const q = ++n;
            if (out.options.length) {
              const k = optionKey(out.options, a);
              key[q] = { t: 'choice', accept: k ? [k] : [] };
            } else key[q] = { t: 'text', accept: acceptList(a) };
            if (!key[q].accept.length) missing(q);
            out.items.push({ q });
            return `<span class="gap" data-q="${q}"></span>`;
          });
        } else if (g.type === 'mcq') {
          for (const b of parseChoices(g.text)) {
            const q = ++n;
            key[q] = { t: 'choice', accept: b.answers.slice(0) };
            if (!b.answers.length) missing(q);
            if (b.answers.length > 1) problems.push(`${where()}, question ${q}: more than one option is marked correct`);
            if (b.options.length < 2) problems.push(`${where()}, question ${q}: options not found. Start each option with "A.", "B." and so on`);
            out.items.push({ q, text: b.text, options: b.options });
          }
        } else if (g.type === 'multi') {
          for (const b of parseChoices(g.text)) {
            const pick = Math.max(2, b.answers.length);
            const q = n + 1;
            for (let i = 0; i < pick; i++) key[++n] = { t: 'multi', first: q, i, accept: b.answers.slice(0) };
            if (b.answers.length < 2) problems.push(`${where()}, question ${q}: mark at least two correct options`);
            out.items.push({ q, to: n, pick, text: b.text, options: b.options });
          }
        } else if (g.type === 'tfng' || g.type === 'ynng') {
          const yn = g.type === 'ynng';
          out.options = (yn ? ['YES', 'NO', 'NOT GIVEN'] : ['TRUE', 'FALSE', 'NOT GIVEN']).map(k => ({ k, t: k }));
          for (const r of parsePairs(g.text)) {
            const q = ++n, v = verdict(r.ans, yn);
            key[q] = { t: 'choice', accept: v ? [v] : [] };
            if (!v) missing(q);
            out.items.push({ q, text: r.text });
          }
        } else if (g.type === 'match' || g.type === 'headings') {
          out.options = parseOptions(g.options, g.type === 'headings' ? 'i' : 'A');
          for (const r of parsePairs(g.text)) {
            const q = ++n, k = optionKey(out.options, r.ans);
            key[q] = { t: 'choice', accept: k ? [k] : [] };
            if (!k) missing(q);
            const it = { q, text: r.text };
            if (g.type === 'headings') {
              const m = stripTags(r.text).match(/([A-Z])\s*$/);
              it.label = m ? m[1] : '';
              it.inText = !!it.label && new RegExp(`\\{${it.label}\\}`).test(String(p.html || ''));
              if (!it.inText) problems.push(`${where()}, question ${q}: put {${it.label || 'A'}} at the start of that paragraph in the passage so the heading gap appears there`);
            }
            out.items.push(it);
          }
          if (!out.options.length) problems.push(`${where()}, questions from ${from}: the list of options is empty`);
        }
        if (!out.items.length) problems.push(`${where()}, question group ${gi + 1}: no questions found yet`);
        out.from = from; out.to = n;
        return out;
      });
      return {
        title: p.title || '', titleCenter: !!p.titleCenter, intro: p.intro || '', groups, from: first, to: n,
        html: kind === 'reading' ? String(p.html || '').replace(/\{([A-Z])\}\s*/g, '<span class="plabel" data-label="$1"></span>') : ''
      };
    });
    return { parts, key, total: n, problems };
  }

  /* ---- marking ---- */

  function markSection(key, answers, overrides) {
    answers = answers || {}; overrides = overrides || {};
    const detail = {};
    let score = 0;
    const qs = Object.keys(key).map(Number).sort((a, b) => a - b);
    for (const q of qs) {
      const k = key[q];
      let ok = false, given = '';
      if (k.t === 'multi') {
        const picked = [].concat(answers[k.first] || []);
        const hits = picked.filter(x => k.accept.includes(x));
        const misses = picked.filter(x => !k.accept.includes(x));
        const row = hits.concat(misses);
        given = row[k.i] || '';
        ok = k.i < hits.length;
      } else {
        given = answers[q] == null ? '' : String(answers[q]);
        ok = given !== '' && (k.t === 'text' ? k.accept.some(a => norm(a) === norm(given)) : k.accept.includes(given));
      }
      const auto = ok;
      if (typeof overrides[q] === 'boolean') ok = overrides[q];
      if (ok) score++;
      detail[q] = { given, ok, auto, accept: k.accept };
    }
    return { score, total: qs.length, detail };
  }

  const BANDS = {
    listening: [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5], [16, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [2, 2], [1, 1]],
    academic: [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [27, 6.5], [23, 6], [19, 5.5], [15, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [2, 2], [1, 1]],
    general: [[40, 9], [39, 8.5], [37, 8], [36, 7.5], [34, 7], [32, 6.5], [30, 6], [27, 5.5], [23, 5], [19, 4.5], [15, 4], [12, 3.5], [9, 3], [6, 2.5], [3, 2], [1, 1]]
  };
  function band(kind, score, total, type) {
    if (!total) return null;
    const raw = total === 40 ? score : Math.round(score * 40 / total);
    const t = kind === 'listening' ? BANDS.listening : BANDS[type === 'general' ? 'general' : 'academic'];
    const r = t.find(x => raw >= x[0]);
    return r ? r[1] : 0;
  }
  const half = x => Math.floor(x * 2 + 0.5) / 2; // .25 rounds up to .5, .75 rounds up to the next band
  function writingBand(w, tasks) {
    if (!w) return null;
    const avg = t => {
      const v = t && ['ta', 'cc', 'lr', 'gra'].map(k => t[k]);
      return v && v.every(x => typeof x === 'number') ? v.reduce((a, b) => a + b, 0) / 4 : null;
    };
    const a = avg(w.t1), b = avg(w.t2);
    if (tasks === 1) return a == null ? null : half(a);
    return a == null || b == null ? null : half((a + 2 * b) / 3);
  }
  function overall(bands) {
    const v = bands.filter(x => typeof x === 'number');
    return v.length ? half(v.reduce((a, b) => a + b, 0) / v.length) : null;
  }
  const words = s => (String(s || '').match(/[^\s]+/g) || []).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

  return { TYPES, DEFAULT_INSTRUCTIONS, compileSection, markSection, band, writingBand, overall, half, words, esc, stripTags, norm, acceptList, parseChoices, parseOptions, parsePairs };
});
