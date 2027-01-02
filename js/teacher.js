'use strict';
(() => {
  const app = $('#app'), A = (m, p, b, t) => api(m, '/api/admin' + p, b, t);
  let P, O, leave = null, poll = null;
  const S3 = ['listening', 'reading', 'writing'];
  const go = h => { if (location.hash === h) route(); else location.hash = h; };
  async function start() {
    try { P = await api('GET', '/api/public'); } catch (e) { return fill(app, h('main.wrap', h('p', e.message), h('button.btn', { onclick: start }, 'Try again'))); }
    if (!P.admin) return signin(); route();
  }
  function gate(title, fields, btnText, go, foot) {
    const err = h('p.err', { role: 'alert' }), btn = h('button.btn.primary', { type: 'submit' }, btnText);
    fill(app, h('main', { style: 'min-height:100vh;display:grid' }, h('div.signin', h('form', { onsubmit: async e => { e.preventDefault(); err.textContent = ''; btn.disabled = true; try { await go(); P.admin = true; P.needsSetup = false; route(); } catch (x) { err.textContent = x.message; } btn.disabled = false; } }, h('p.hint', P.academy), h('h1', title), fields, btn, err, foot))));
    const f = $('input', app); if (f) f.focus();
  }
  function signin() { const em = h('input', { type: 'email', autocomplete: 'username' }), a = h('input', { type: 'password', autocomplete: 'current-password' }); gate('Teacher sign-in', [h('label.f', h('span', 'Email'), em), h('label.f', h('span', 'Password'), a)], 'Sign in', () => api('POST', '/api/login', { role: 'admin', id: em.value, password: a.value }), h('p.hint', h('a', { href: './' }, 'Student sign-in'))); }

  async function route() {
    clearInterval(poll); if (leave) { leave(); leave = null; }
    const [, page = 'exams', id] = location.hash.split('/');
    try {
      if (page === 'test') { leave = await openEditor(app, id, () => { leave = null; go('#/tests'); }); return; }
      O = await A('GET', '/overview');
      const f = { exams, exam, tests, students, progress, settings, mark }[page] || exams;
      const main = h('main.wrap');
      fill(app, h('header.bar', h('div.brand', O.settings.logo && h('img', { src: '/media/' + O.settings.logo, alt: '' }), O.settings.academy), h('nav.tabs', [['exams', 'Exams'], ['tests', 'Question papers'], ['students', 'Students'], ['progress', 'Progress'], ['settings', 'Settings']].map(([k, t]) => h('button', { type: 'button', 'aria-current': k === page || (k === 'exams' && ['exam', 'mark'].includes(page)) ? 'page' : null, onclick: () => go('#/' + k) }, t))), h('button.btn', { title: 'Load everything again, for example after using another computer', onclick: tryDo(() => A('POST', '/refresh')) }, 'Refresh'), h('button.btn', { onclick: async () => { await api('POST', '/api/logout', { role: 'admin' }); location.reload(); } }, 'Sign out')), main);
      await f(main, id && decodeURIComponent(id)); scrollTo(0, 0);
    } catch (e) { if (e.status === 401) return signin(); fill(app, h('main.wrap', h('p', e.message), h('button.btn', { onclick: () => go('#/exams') }, 'Back to exams'))); }
  }
  const tryDo = (f, after) => async e => { const b = e && e.currentTarget; if (b) b.disabled = true; try { const r = await f(); if (r !== false && after !== null) await (after || route)(r); } catch (x) { if (x.status === 401) return signin(); toast(x.message, true); } if (b) b.disabled = false; };
  const batches = () => [...new Set(O.students.map(s => s.batch))].sort();
  const batchName = b => b === '*' ? 'All students' : b;

  /* Find and Sort, shared by Exams and Question papers. The sort choice is remembered on this computer. */
  const SORTS = [['new', 'Date: newest first'], ['old', 'Date: oldest first'], ['az', 'Name: A to Z'], ['za', 'Name: Z to A'], ['status', 'Status']];
  const find = { exams: '', papers: '' }, sortBy = {};
  function finder(key, label, draw) {
    if (!sortBy[key]) { let v; try { v = localStorage.getItem('sort-' + key); } catch (_) {} sortBy[key] = SORTS.some(([k]) => k === v) ? v : 'new'; }
    return h('div.row', { style: 'margin-bottom:.8em' }, h('input', { type: 'search', placeholder: label, 'aria-label': label, value: find[key], oninput: e => { find[key] = e.target.value; draw(); } }),
      h('label.row', { style: 'gap:.4em' }, 'Sort by', h('select', { onchange: e => { sortBy[key] = e.target.value; try { localStorage.setItem('sort-' + key, e.target.value); } catch (_) {} draw(); } }, SORTS.map(([k, n]) => h('option', { value: k, selected: k === sortBy[key] }, n)))));
  }
  function arrange(key, list, { text, date, rank }) {
    const words = find[key].toLowerCase().split(/\s+/).filter(Boolean), name = (a, b) => a.title.localeCompare(b.title, 'en', { numeric: true, sensitivity: 'base' }), newest = (a, b) => date(a) < date(b) ? 1 : date(a) > date(b) ? -1 : 0;
    const by = { new: newest, old: (a, b) => newest(b, a), az: name, za: (a, b) => name(b, a), status: (a, b) => rank(a) - rank(b) || newest(a, b) }[sortBy[key]];
    return list.filter(x => { const t = text(x).toLowerCase(); return words.every(w => t.includes(w)); }).sort(by);
  }

  /* exams */
  function exams(main) {
    const on = O.addresses.filter(a => !a.virtual);
    put(main, h('section.panel', h('div.row', h('div.grow', h('div.hint', 'Students open this address in Chrome or Edge:'), on.length ? on.map(a => h('div.addr', a.url)) : h('p', 'This computer is not on a network yet. Connect it to the Wi-Fi or router that the students use.')))),
      h('div.row', { style: 'margin-bottom:1em' }, h('h1.grow', { style: 'margin:0' }, 'Exams'), h('button.btn.primary', { onclick: newExam }, 'New exam')));
    if (!O.exams.length) { put(main, h('p.empty', O.students.length ? 'No exams yet. Press New exam and choose a question paper and a batch.' : 'Start by adding your students in the Students tab. Then come back and press New exam.')); return; }
    const body = h('div');
    function draw() {
      const l = arrange('exams', O.exams, { text: e => [e.title, e.testTitle, batchName(e.batch), dateText(e.date), state(e).textContent].join(' '), date: e => (e.date || '0') + ' ' + String(e.createdAt).padStart(15, '0'), rank: e => e.open ? 0 : e.openAt ? 1 : e.released ? 3 : 2 });
      fill(body, l.length ? h('div.panel.scroll', h('table.t', h('thead', h('tr', ['Exam', 'Date', 'Batch', 'Status', 'Started', 'Finished', 'Writing to mark', ''].map(x => h('th', x)))), h('tbody', l.map(e => h('tr', h('td', h('b', e.title), h('div.hint', e.testTitle !== e.title && e.testTitle)), h('td', dateText(e.date)), h('td', batchName(e.batch)), h('td', state(e)), h('td.n', `${e.started}/${e.expected}`), h('td.n', String(e.finished)), h('td.n', e.toMark || '–'), h('td', h('div.row', { style: 'flex-wrap:nowrap;gap:.4em' }, h('button.btn.small', { onclick: () => go('#/exam/' + e.id) }, 'Open'), h('button.btn.small', { onclick: tryDo(() => deleteExam(e)) }, 'Delete')))))))) : h('p.empty', 'No exam matches.'));
    }
    put(main, finder('exams', 'Find an exam', draw), body); draw();
  }
  const state = e => e.open ? h('span.tag.live', 'Open now') : e.openAt ? h('span.tag', 'Opens ' + new Date(e.openAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : e.released ? h('span.tag.ok', 'Results released') : h('span.tag', 'Closed');
  async function deleteExam(e, n) {
    const work = n ? `The answers and marks of ${n} student${n === 1 ? '' : 's'} in this exam will be deleted.` : 'All student answers and marks in this exam will be deleted.';
    if (!await confirmBox(`Delete ${e.title}?`, `${e.open ? 'This exam is open now, and students may be using it. ' : ''}${work} The question paper and the student accounts are kept. You cannot undo this.`, 'Delete exam', true)) return false;
    return A('DELETE', '/exam/' + e.id);
  }
  async function newExam() {
    const papers = O.tests.filter(t => t.section === 'qicu'); // practice papers are open to students with their answers, so they are not used for exams
    if (!papers.length) return toast('Add a paper to QICU questions first. Exams use only those papers.', true);
    const d = new Date(), iso = new Date(d - d.getTimezoneOffset() * 6e4).toISOString();
    const test = h('select', papers.map(t => h('option', { value: t.id }, t.title))), batch = h('select', h('option', { value: '*' }, 'All students'), batches().map(b => h('option', { value: b }, b))), title = h('input', { type: 'text', placeholder: 'Leave empty to use the paper’s name' }), date = h('input', { type: 'date', value: iso.slice(0, 10) }), at = h('input', { type: 'datetime-local' });
    if (batches().length) batch.value = batches()[0];
    const secs = S3.map(s => h('input', { type: 'checkbox', value: s, checked: true })), early = h('input', { type: 'checkbox' });
    const ok = await dialog('New exam', [field('Question paper', test, 'Papers from QICU questions'), field('Batch', batch), field('Exam name', title), h('div.row', field('Date', date), field('Open by itself at (optional)', at)), h('p', secs.map((c, i) => h('label.c', c, cap(S3[i])))), h('label.c', early, 'Let students finish a section before the time ends')], [['Cancel', false], ['Create exam', true]]);
    if (!ok) return;
    try { const e = await A('POST', '/exam', { testId: test.value, batch: batch.value, title: title.value, date: date.value, openAt: at.value ? new Date(at.value).getTime() : null, sections: secs.filter(c => c.checked).map(c => c.value), earlySubmit: early.checked }); go('#/exam/' + e.id); } catch (e) { toast(e.message, true); }
  }
  async function exam(main, id) {
    let D; const head = h('div'), body = h('div.panel.scroll');
    const set = (b, msg) => tryDo(() => A('POST', '/exam', { id, ...b }), async () => { toast(msg); await refresh(); });
    async function refresh() { D = await A('GET', '/exam/' + id); draw(); }
    const act = (a, action, more) => A('POST', `/attempt/${encodeURIComponent(a)}/action`, { action, ...more });
    const running = () => D.rows.filter(r => r.active);
    async function minutes(title) { const i = h('input', { type: 'number', value: 5, min: 1, max: 180 }); return await dialog(title, field('Minutes', i), [['Cancel', false], ['Add time', true]]) ? +i.value : 0; }
    async function manage(r) {
      const late = S3.filter(s => r.sections[s] && r.sections[s].late), closed = S3.filter(s => r.sections[s] && r.sections[s].submitted);
      const c = await dialog(r.name, h('div', h('p', r.left ? `Left the exam window ${r.left} time${r.left > 1 ? 's' : ''}.` : 'Has not left the exam window.'), late.length ? h('p', `Some ${late.join(' and ')} answers arrived after closing time, because of a lost connection. You can accept them.`) : null, h('div', { style: 'display:grid;gap:.5em;justify-items:start' }, [
        r.active && ['addTime', 'Add time'], ...late.map(s => ['late:' + s, `Accept late ${s} answers`]), !r.active && closed.length && ['reopen:' + closed[closed.length - 1], `Reopen ${closed[closed.length - 1]}`], !r.finishedAt && ['finish', 'End the exam for this student'], ['reset', 'Delete this attempt so the student can start again']].filter(Boolean).map(([v, t]) => h('label.c', h('input', { type: 'radio', name: 'mg', value: v }), t)))), [['Close', false], ['Continue', () => { const x = $('input[name=mg]:checked'); return x ? x.value : undefined; }]]);
      if (!c) return;
      if (c === 'addTime') { const m = await minutes('Add time for ' + r.name); if (m) await act(r.attempt, 'addTime', { minutes: m }); }
      else if (c.startsWith('late:')) await act(r.attempt, 'acceptLate', { section: c.slice(5) });
      else if (c.startsWith('reopen:')) { const m = await minutes('Reopen for how long?'); if (m) await act(r.attempt, 'reopen', { section: c.slice(7), minutes: m }); }
      else if (c === 'finish') { if (await confirmBox(`End the exam for ${r.name}?`, 'All sections close now. Answers saved so far are kept.', 'End exam', true)) await act(r.attempt, 'finish'); }
      else if (c === 'reset' && await confirmBox(`Delete ${r.name}’s attempt?`, 'All answers and marks for this exam are deleted. You cannot undo this.', 'Delete attempt', true)) await act(r.attempt, 'reset');
    }
    function progress(r, s) {
      const x = r.sections && r.sections[s]; if (!x || !x.started) return h('span.hint', '–');
      const n = s === 'writing' ? `${x.answered} words` : `${x.answered}/${D.totals[s]}`;
      if (!x.submitted) return h('span.tag.live', n);
      const sc = r.scores && r.scores[s]; return h('span', s === 'writing' ? (sc && sc.band != null ? h('b', bandText(sc.band)) : h('span.tag.warn', 'To mark')) : [h('b', bandText(sc && sc.band)), h('span.hint', ` ${sc ? sc.score : 0}/${D.totals[s]}`)], x.late ? h('span.tag.bad', 'Late answers') : null);
    }
    function draw() {
      const e = D.exam, n = D.now;
      fill(head, h('p', h('a', { href: '#/exams' }, 'All exams')), h('div.row', h('h1.grow', { style: 'margin:0' }, e.title, ' ', state(e)),
        e.open ? h('button.btn', { onclick: set({ open: false }, 'Closed. Students who are in a section can finish it.') }, 'Close exam') : h('button.btn.primary', { onclick: set({ open: true }, 'Open. Students can start now.') }, 'Open exam'),
        h('button.btn', { onclick: set({ released: !e.released }, e.released ? 'Results hidden again.' : 'Students can see their results.') }, e.released ? 'Hide results' : 'Release results')),
      h('p.hint', [dateText(e.date), batchName(e.batch), 'Paper: ' + e.testTitle, e.sections.map(cap).join(', ')].filter(Boolean).join(' · ')),
      h('div.row', { style: 'margin-bottom:1em' }, running().length ? [h('button.btn.small', { onclick: tryDo(async () => { const m = await minutes(`Add time for ${running().length} students`); if (!m) return false; for (const r of running()) await act(r.attempt, 'addTime', { minutes: m }); }, refresh) }, 'Add time for everyone'), h('button.btn.small', { onclick: tryDo(async () => { const i = h('input', { type: 'text', style: 'width:100%' }); const ok = await dialog('Message on every screen', [field('Message', i, 'Leave empty to remove the last message.')], [['Cancel', false], ['Send', true]]); if (!ok) return false; for (const r of D.rows.filter(r => r.attempt && !r.finishedAt)) await act(r.attempt, 'message', { text: i.value.trim() }); toast('Sent.'); }, refresh) }, 'Send a message')] : null,
        h('label.c', h('input', { type: 'checkbox', checked: e.earlySubmit, onchange: set({ earlySubmit: !e.earlySubmit }, 'Saved.') }), 'Students can finish early'), h('button.btn.small', { onclick: tryDo(async () => { const c = await A('GET', `/exam/${id}/results.csv`); download(`${e.title} ${e.date}.csv`, c, 'text/csv'); }, null) }, 'Download results for Excel'),
        h('button.btn.link', { onclick: tryDo(() => deleteExam(D.exam, D.rows.filter(r => r.attempt).length), () => go('#/exams')) }, 'Delete exam')));
      fill(body, D.rows.length ? h('table.t', h('thead', h('tr', ['Student', 'Now', ...e.sections.map(cap), 'Overall', ''].map(x => h('th', x)))), h('tbody', D.rows.map(r => { const away = r.active && n - r.seen > 180000, left = r.deadline && Math.max(0, Math.ceil((r.deadline - n) / 60000));
        return h('tr', h('td', h('b', r.name), h('div.hint', r.phone)), h('td', !r.attempt ? h('span.hint', 'Not started') : r.active ? [`${cap(r.active)}${r.audioPlaying ? ', recording playing' : `, ${left} min left`}`, away ? [' ', h('span.tag.bad', 'Nothing saved for 3 min')] : null] : r.finishedAt ? 'Finished' : 'Between sections', r.left ? [' ', h('span.tag.warn', `Left window ${r.left}×`)] : null), e.sections.map(s => h('td', progress(r, s))), h('td', h('b', bandText(r.scores && r.scores.overall))),
          h('td', r.attempt ? h('div.row', { style: 'flex-wrap:nowrap;gap:.4em' }, h('button.btn.small', { onclick: () => go('#/mark/' + encodeURIComponent(r.attempt)) }, r.finishedAt && e.sections.includes('writing') && !r.marked ? 'Mark' : 'View'), h('button.btn.small', { onclick: tryDo(() => manage(r), refresh) }, 'Manage')) : null)); }))) : h('p.empty', 'No students in this batch yet.'));
    }
    await refresh(); put(main, head, body);
    poll = setInterval(() => { if (!document.hidden && !$('dialog')) refresh().catch(() => {}); }, 4000);
  }

  /* marking */
  async function mark(main, aid) {
    const enc = encodeURIComponent(aid); let r = await A('GET', '/attempt/' + enc), timer;
    const m = r.marking, W = { t1: { ...(m.writing || {}).t1 }, t2: { ...(m.writing || {}).t2 } };
    let speaking = m.speaking == null ? null : m.speaking, comment = m.comment || '';
    const top = h('div'), st = h('span.hint', { role: 'status' });
    const drawTop = () => { const s = r.scores; fill(top, h('div.bands', [...r.order, 'speaking'].map(k => { const x = s[k] || {}; return h('div.bandbox', h('b', bandText(x.band)), h('span', cap(k) + (x.total ? ` ${x.score}/${x.total}` : ''))); }), h('div.bandbox.main', h('b', bandText(s.overall)), h('span', overallLabel(s))))); };
    const send = async extra => { st.textContent = 'Saving…'; try { const x = await A('POST', `/attempt/${enc}/mark`, extra || { writing: W, speaking, comment }); r.scores = x.scores; drawTop(); st.textContent = 'Saved'; } catch (e) { st.textContent = ''; toast('Not saved: ' + e.message, true); } };
    const later = () => { clearTimeout(timer); st.textContent = 'Saving…'; timer = setTimeout(() => { timer = null; send(); }, 600); };
    leave = () => { if (timer) { clearTimeout(timer); send(); } };
    const bandSel = (v, on) => h('select', { onchange: e => { on(e.target.value === '' ? null : +e.target.value); later(); } }, h('option', { value: '' }, '–'), Array.from({ length: 19 }, (_, i) => 9 - i / 2).map(b => h('option', { value: b, selected: b === v }, b.toFixed(1))));
    const CR = i => [['ta', i ? 'Task response' : 'Task achievement'], ['cc', 'Coherence and cohesion'], ['lr', 'Lexical resource'], ['gra', 'Grammar range and accuracy']];
    drawTop();
    put(main, h('p', h('a', { href: '#/exams' }, 'All exams')), h('div.row', h('h1.grow', { style: 'margin:0' }, r.candidate.name), st), h('p.hint', `${r.exam} · ${dateText(r.date)}`), top, h('div', { style: 'height:1.2em' }),
      r.writing.map((w, i) => { const x = W['t' + (i + 1)]; return h('section.panel', h('h2', w.title || `Task ${i + 1}`), h('details', h('summary', 'Show the question'), h('div.wprompt', { html: w.html }), w.image ? h('img', { src: '/media/' + w.image, alt: 'Task picture', style: 'max-width:100%' }) : null),
        h('div.two', h('div', h('div.essay', { lang: 'en' }, w.answer || 'No answer'), h('p.hint', `${Engine.words(w.answer)} words${w.minWords && Engine.words(w.answer) < w.minWords ? `, under the ${w.minWords} minimum` : ''}`)), h('div', h('div.crit', CR(i).map(([k, t]) => [h('span', t), bandSel(x[k] == null ? null : x[k], v => { x[k] = v; })])), field('Feedback for the student', h('textarea', { rows: 7, value: x.comment || '', oninput: e => { x.comment = e.target.value; later(); } }))))); }),
      h('section.panel', h('h2', 'Speaking and comment'), field('Speaking band, from your speaking test', bandSel(speaking, v => { speaking = v; })), field('Comment for the student', h('textarea', { rows: 3, value: comment, oninput: e => { comment = e.target.value; later(); } }))),
      ['listening', 'reading'].filter(k => r.detail[k]).map(k => h('section.panel', h('h2', `${cap(k)} answers`), h('p.hint', 'Click a mark to change it. If the answer key itself is wrong, correct it in the question paper and everyone is marked again.'), h('div.scroll', h('table.t', h('thead', h('tr', ['Question', 'Student’s answer', 'Correct answer', 'Mark'].map(x => h('th', x)))), h('tbody', Object.entries(r.detail[k]).map(([q, d]) => { const b = h('button.btn.small', { onclick: async () => { d.ok = !d.ok; paint(); await send({ override: { section: k, q, ok: d.ok === d.auto ? null : d.ok } }); } }), c = h('td', b); const paint = () => { c.className = d.ok ? 'ok' : 'no'; b.textContent = (d.ok ? '✓ Correct' : '✗ Wrong') + (d.ok !== d.auto ? ' (changed)' : ''); }; paint(); return h('tr', h('td', q), h('td', d.given || h('span.hint', 'No answer')), h('td', d.accept.join(' or ') || '(no answer set)'), c); })))))),
      r.events.length ? h('details', h('summary', 'Activity during the exam'), h('ul', r.events.map(e => h('li', `${new Date(e.t).toLocaleTimeString('en-GB')} ${e.type}`)))) : null);
  }

  /* question papers */
  function tests(main) {
    const dayOf = t => t.updatedAt ? new Date(t.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';
    const addFile = (b, sec) => A('POST', '/test-import', { ...b, section: sec });
    const row = t => h('tr', h('td', { style: 'min-width:9em' }, h('b', t.title), h('div.hint', t.type === 'general' ? 'General Training · ' : 'Academic · ', t.used ? `Used in ${t.used} exam${t.used > 1 ? 's' : ''}` : 'Not used yet')), h('td', `${t.listening}${t.listening && !t.audio ? ', no audio' : ''}`), h('td', `${t.reading}`), h('td', `${t.writing}`), h('td', { style: 'white-space:nowrap' }, dayOf(t)), h('td', t.problems ? h('span.tag.warn', `${t.problems} to check`) : h('span.tag.ok', 'Ready')),
      h('td', h('select', { 'aria-label': `Section for ${t.title}`, onchange: async e => { const el = e.target; if (el.value === 'practice' && t.used && !await confirmBox(`Move ${t.title} to Practice?`, 'This paper is used in an exam. In the Practice section, every student can take it at any time and see the answers afterwards.', 'Move')) { el.value = t.section; return; } el.disabled = true; try { await A('POST', `/test/${t.id}/section`, { section: el.value }); toast(`Moved to ${PAPER_SECTIONS.find(([k]) => k === el.value)[1]}`); await route(); } catch (x) { el.value = t.section; el.disabled = false; toast(x.message, true); } } }, PAPER_SECTIONS.map(([k, n]) => h('option', { value: k, selected: k === t.section }, n)))),
      h('td', h('div.row', { style: 'flex-wrap:nowrap;gap:.4em' }, h('button.btn.small', { onclick: tryDo(async () => { if (O.exams.some(e => e.testId === t.id && e.open)) return confirmBox('An exam with this paper is open', 'Students are using it now. Adding or removing questions would change their question numbers.', 'Edit anyway', true); }, () => go('#/test/' + t.id)) }, 'Edit'), h('button.btn.small', { onclick: tryDo(async () => { const x = await A('GET', '/test/' + t.id); return A('POST', '/test', { ...x, id: undefined, title: x.title + ' (copy)' }, 60000); }) }, 'Copy'), h('button.btn.small', { onclick: tryDo(async () => { const b = await A('GET', `/test/${t.id}/export`); download(`${t.title}.qstest.json`, JSON.stringify(b), 'application/json'); }, null) }, 'Export'), h('button.btn.small', { onclick: tryDo(async () => { if (!await confirmBox(`Delete ${t.title}?`, 'You cannot undo this.', 'Delete', true)) return false; await A('DELETE', '/test/' + t.id); }) }, 'Delete'))));
    const note = h('p.hint', { style: 'margin-top:-.3em', role: 'status' }), say = () => { if (!note.isConnected && say.on) return removeEventListener('practice', say); say.on = true; note.textContent = window.practiceState || 'Every student can take these at any time, and sees the answers after finishing. Papers marked “to check” are hidden.'; };
    addEventListener('practice', say);
    const boxes = PAPER_SECTIONS.map(([k]) => [k, h('span.tag'), h('div')]);
    function draw() {
      for (const [k, count, box] of boxes) {
        const all = O.tests.filter(t => t.section === k), list = arrange('papers', all, { text: t => [t.title, t.type === 'general' ? 'General Training' : 'Academic', dayOf(t), t.problems ? 'to check' : 'Ready', t.used ? 'Used' : 'Not used yet'].join(' '), date: t => t.updatedAt || 0, rank: t => t.problems ? 0 : t.used ? 2 : 1 });
        count.textContent = list.length === all.length ? all.length : `${list.length} of ${all.length}`;
        fill(box, list.length ? h('div.panel.scroll', h('table.t', h('thead', h('tr', ['Name', 'Listening', 'Reading', 'Writing', 'Last changed', 'Status', 'Section', ''].map(x => h('th', x)))), h('tbody', list.map(row)))) : h('p.empty', { style: 'padding:.4em 0' }, all.length ? 'No question paper matches in this section.' : 'No question papers in this section yet.'));
      }
    }
    put(main, h('h1', 'Question papers'), O.tests.length ? finder('papers', 'Find a question paper', draw) : null, PAPER_SECTIONS.map(([k, name], i) => {
      return h('section', { 'data-section': k, style: 'margin-bottom:2em' }, h('div.row', { style: 'margin-bottom:.7em' }, h('h2.grow', { style: 'margin:0' }, name, ' ', boxes[i][1]),
        h('button.btn', { onclick: tryDo(async () => { const f = await pickFile('.json'); if (!f) return false; let b; try { b = JSON.parse(await f.text()); } catch (_) { throw new Error('This file is not a test file.'); } return addFile(b, k); }, r => { toast(`Added ${r.title}`); return route(); }) }, 'Import a test file'), h('button.btn.primary', { onclick: () => go('#/test/new/' + k) }, 'New question paper')),
        k === 'practice' ? note : h('p.hint', { style: 'margin-top:-.3em' }, 'Students see these only when you open an exam.'), boxes[i][2]); }),
      O.tests.length ? null : h('p', h('button.btn', { onclick: tryDo(async () => addFile(await (await fetch('demo/demo.qstest.json')).json(), 'practice')) }, 'Add the demo test')));
    say(); draw();
  }

  /* students */
  function students(main) {
    let q = '', b = '';
    const body = h('div'), rows = h('div'), blank = batch => ({ name: '', phone: '', location: '', batch });
    let F = students.draft || [blank(batches()[0] || 'QICU')]; // kept if the page is left, or if adding stops half-way
    const KEYS = ['name', 'phone', 'location', 'batch'], used = r => r.name.trim() || r.phone.trim() || r.location.trim();
    const drawRows = focus => {
      students.draft = F;
      fill(rows, F.map((r, i) => {
        const box = (k, label, more) => field(label, h('input', { type: 'text', value: r[k], autocomplete: 'off', 'data-k': k, oninput: e => { r[k] = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addRow(); } }, onpaste: e => paste(e, i, k), ...more }));
        return h('div.stu', box('name', 'Name'), box('phone', 'Phone number', { inputmode: 'tel' }), box('location', 'Location'), box('batch', 'Batch', { list: 'bl' }),
          h('button.btn', { type: 'button', 'aria-label': `Remove student ${i + 1}`, disabled: F.length === 1, onclick: () => { F.splice(i, 1); drawRows(); } }, 'Remove'));
      }));
      if (focus != null) $$('.stu', rows)[focus].querySelector('input').focus();
    };
    const addRow = () => { F.push(blank(F[F.length - 1].batch)); drawRows(F.length - 1); };
    /* Cells copied from Excel spread over the boxes, starting at the box where they are pasted. */
    const paste = (e, i, k) => {
      const t = e.clipboardData.getData('text').replace(/\r/g, '').replace(/\n+$/, ''); if (!/[\n\t]/.test(t)) return;
      e.preventDefault(); const from = KEYS.indexOf(k), batch = F[i].batch;
      t.split('\n').filter(l => l.trim()).forEach((l, n) => { const r = F[i + n] = F[i + n] || blank(batch); l.split('\t').slice(0, 4 - from).forEach((c, m) => { r[KEYS[from + m]] = c.trim(); }); });
      drawRows();
    };
    drawRows();
    const note = h('p.hint', { role: 'status' }), tellMe = () => { if (!note.isConnected && tellMe.on) return removeEventListener('logins', tellMe); tellMe.on = true; note.textContent = window.loginState || ''; note.hidden = !window.loginState; };
    addEventListener('logins', tellMe);
    put(main, h('h1', 'Students'), note, h('section.panel', h('h2', 'Add students'), h('datalist', { id: 'bl' }, batches().map(x => h('option', { value: x }))), rows,
      h('div.row', { style: 'margin-top:1em' }, h('button.btn', { type: 'button', onclick: addRow }, 'Add another student'), h('button.btn.primary', { onclick: tryDo(async () => {
        const l = F.filter(used); if (!l.length) throw new Error('Write the name of at least one student.');
        const bad = l.find(r => !r.name.trim() || !r.batch.trim()); if (bad) throw new Error(bad.name.trim() ? `Write a batch for ${bad.name}.` : 'One student has no name.');
        const np = l.find(r => !phoneKey(r.phone)); if (np) throw new Error(`Write a correct phone number for ${np.name}. It is the student’s password.`);
        if (l.length > 95) throw new Error('Add up to 95 students at a time.');
        const r = await A('POST', '/students', { students: l }, 60000); const left = l.slice(r.added.length); students.draft = left.length ? left : null; return r;
      }, async r => { if (r.error) toast(r.error, true); await slips(r.added); await route(); }) }, 'Save students')), h('p.hint', { style: 'margin-bottom:0' }, 'Students sign in with their name and phone number. Location is optional. You can also copy cells from Excel and paste them into the Name box.')),
      O.students.length ? h('div.row', { style: 'margin-bottom:.8em' }, h('input', { type: 'search', placeholder: 'Find a student', 'aria-label': 'Find a student', oninput: e => { q = e.target.value.toLowerCase(); draw(); } }), h('select', { 'aria-label': 'Batch', onchange: e => { b = e.target.value; draw(); } }, h('option', { value: '' }, 'All batches'), batches().map(x => h('option', { value: x }, x))), h('span.grow'), h('button.btn', { onclick: tryDo(async () => A('POST', '/pins', { ids: list().filter(s => !s.inactive).map(s => s.id) }), r => slips(r.added)) }, 'Show and print slips')) : null, body);
    const list = () => O.students.filter(s => (!b || s.batch === b) && (!q || (s.name + s.id + s.phone + s.location).toLowerCase().includes(q)));
    function draw() { const l = list(); fill(body, l.length ? h('div.panel.scroll', h('table.t', h('thead', h('tr', ['Name', 'Phone number', 'Location', 'Batch', ''].map(x => h('th', x)))), h('tbody', l.map(s => h('tr', h('td', h('b', s.name), s.inactive ? [' ', h('span.tag', 'Off')] : null), h('td', s.phone, s.noPhone ? [' ', h('span.tag.warn', 'Add a phone number')] : null), h('td', s.location), h('td', s.batch), h('td', h('div.row', { style: 'gap:.4em;flex-wrap:nowrap' }, h('button.btn.small', { onclick: tryDo(() => edit(s)) }, 'Edit')))))))) : h('p.empty', O.students.length ? 'No student matches.' : '')); }
    tellMe(); draw();
  }
  async function edit(s) {
    const n = h('input', { type: 'text', value: s.name }), b = h('input', { type: 'text', value: s.batch }), p = h('input', { type: 'text', value: s.phone }), loc = h('input', { type: 'text', value: s.location }), off = h('input', { type: 'checkbox', checked: s.inactive });
    const r = await dialog(s.name, [field('Name', n, 'The student signs in with this name.'), field('Phone number', p, 'This is the student’s password.'), field('Location', loc), field('Batch', b), h('label.c', off, 'Account off: cannot sign in, results are kept')], [['Delete student', 'del', ''], ['Cancel', false], ['Save', 'save', 'primary']]);
    if (!r) return false;
    if (r === 'del') { if (!await confirmBox(`Delete ${s.name}?`, 'You cannot undo this.', 'Delete', true)) return false; return A('DELETE', '/student/' + s.id); }
    return A('POST', '/student/' + s.id, { name: n.value, batch: b.value, phone: p.value, location: loc.value, inactive: off.checked });
  }
  async function slips(l) {
    const url = (O.addresses.find(a => !a.virtual) || {}).url || '';
    document.body.classList.add('slipmode');
    await dialog(`Sign-in slips (${l.length})`, [h('p.noprint', 'Give each student their own slip. The name and phone number are their sign-in details.'), h('div.slips', l.map(s => h('div.slip', h('div', s.batch), h('div', 'Candidate ID: ', h('b.p', s.name)), h('div', 'Password: ', h('b.p', s.pin)), h('div.hint', url))))], [['Copy all', () => { navigator.clipboard ? navigator.clipboard.writeText(l.map(s => `${s.name}\t${s.pin}`).join('\n')).then(() => toast('Copied.')) : toast('This browser cannot copy. Print instead.', true); }, 'noprint'], ['Print', () => { print(); }, 'noprint'], ['Close', true, 'noprint']]);
    document.body.classList.remove('slipmode');
  }

  /* progress over the month */
  async function progress(main) {
    let b = progress.b && batches().includes(progress.b) ? progress.b : batches()[0] || '*', k = 'overall'; const body = h('div.panel.scroll');
    put(main, h('h1', 'Progress'), h('div.row', { style: 'margin-bottom:1em' }, field('Batch', h('select', { onchange: e => { b = progress.b = e.target.value; load(); } }, batches().map(x => h('option', { value: x, selected: x === b }, x)), h('option', { value: '*' }, 'All students'))), field('Show', choose([['overall', 'Overall band'], ['listening', 'Listening'], ['reading', 'Reading'], ['writing', 'Writing'], ['speaking', 'Speaking']], k, v => { k = v; draw(); }))), body);
    let D; const load = async () => { D = await A('GET', '/progress?batch=' + encodeURIComponent(b)); draw(); };
    function draw() {
      if (!D.exams.length || !D.rows.length) return fill(body, h('p.empty', 'Results appear here after the first exam.'));
      fill(body, h('table.t', h('thead', h('tr', h('th', 'Student'), D.exams.map(e => h('th', { title: e.title }, e.title, h('br'), e.date ? new Date(e.date + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '')), h('th', 'Average'), h('th', 'First to last'))), h('tbody', D.rows.filter(r => !r.inactive || r.cells.some(Boolean)).map(r => { const v = r.cells.map(c => c && c.finished ? (k === 'overall' ? c.scores.overall : (c.scores[k] || {}).band) : null), g = v.filter(x => typeof x === 'number'), d = g.length > 1 ? g[g.length - 1] - g[0] : null;
        return h('tr', h('td', h('b', r.name)), r.cells.map((c, i) => h('td', !c ? h('span.hint', 'Absent') : v[i] != null ? h('a', { href: '#/mark/' + encodeURIComponent(c.attempt) }, bandText(v[i])) : h('span.hint', c.finished ? 'To mark' : 'Not finished'))), h('td', g.length ? (g.reduce((a, x) => a + x, 0) / g.length).toFixed(2) : '–'), h('td', d == null ? '–' : h('span.tag', { class: d > 0 ? 'ok' : d < 0 ? 'bad' : '' }, (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d).toFixed(1)))); }))));
    }
    await load();
  }

  /* settings */
  function settings(main) {
    const s = O.settings, name = h('input', { type: 'text', value: s.academy }), motto = h('input', { type: 'text', value: s.motto }), o = h('input', { type: 'password', autocomplete: 'current-password' }), n = h('input', { type: 'password', autocomplete: 'new-password' });
    const checks = h('div');
    put(main, h('h1', 'Settings'), h('section.panel', h('h2', 'Safety check'), h('p', 'Tries to open answer keys, PINs and other students’ work as a stranger and as a student. Run it after you change anything in Firebase.'), h('button.btn.primary', { onclick: tryDo(async () => { const r = await A('POST', '/security-check'); fill(checks, h('p', h('b', r.tests.every(x => x.ok) ? `All ${r.tests.length} checks passed.` : 'Something is not safe. Do not run exams yet.')), h('ul', r.tests.map(x => h('li', h('span.tag', { class: x.ok ? 'ok' : 'bad' }, x.ok ? 'Passed' : 'FAILED'), ' ', x.name)))); }, null) }, 'Run the safety check'), checks),
      h('section.panel', h('h2', 'Firebase security rules'), h('p', 'Copy the rules here when an update needs them. In Firebase, open Firestore Database, then Rules. Delete everything there, paste, and press Publish. Then run the safety check above.'), h('button.btn', { onclick: tryDo(async () => { const r = await A('GET', '/rules'); await navigator.clipboard.writeText(r.text); toast('Copied. Now paste it in Firebase.'); }, null) }, 'Copy the security rules')),
      h('section.panel', h('h2', 'Academy'), field('Name', name), field('Motto on the sign-in page', motto), h('div.row', s.logo ? h('img', { src: '/media/' + s.logo, alt: 'Logo', style: 'max-height:60px' }) : null, h('button.btn.small', { onclick: tryDo(async () => { const f = await pickFile('image/png,image/jpeg,image/webp'); if (!f) return false; const b = await createImageBitmap(f), k = Math.min(1, 800 / b.width, 600 / b.height), c = h('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) }); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); await A('POST', '/settings', { logo: c.toDataURL('image/webp', .92) }); }) }, s.logo ? 'Change logo' : 'Add your logo'), s.logo ? h('button.btn.small', { onclick: tryDo(() => A('POST', '/settings', { logo: '' })) }, 'Remove logo') : null)),
      h('p', h('button.btn.primary', { onclick: tryDo(() => A('POST', '/settings', { academy: name.value, motto: motto.value }), async () => { await route(); toast('Saved.'); }) }, 'Save settings')),
      h('section.panel', h('h2', 'Teacher password'), field('Current password', o), field('New password (at least 8 characters)', n), h('button.btn', { onclick: tryDo(() => { if (!n.value) throw new Error('Write a new password.'); return A('POST', '/settings', { oldPassword: o.value, password: n.value }); }, () => { o.value = n.value = ''; toast('Password changed.'); }) }, 'Change password')));
  }
  addEventListener('hashchange', () => { if (P && P.admin) route(); });
  start();
})();
