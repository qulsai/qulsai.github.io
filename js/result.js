'use strict';

const CRIT = i => [['ta', i === 0 ? 'Task achievement' : 'Task response'], ['cc', 'Coherence and cohesion'], ['lr', 'Lexical resource'], ['gra', 'Grammatical range and accuracy']];
const shown = a => a.length ? a.join('  or  ') : '(no answer set)';
(async () => {
  const app = $('#app'), id = new URLSearchParams(location.search).get('id') || '';
  let r; try { r = await api('GET', `/api/attempt/${encodeURIComponent(id)}/result`); } catch (e) { fill(app, h('main.wrap.narrow', h('h1', 'Result'), h('p', e.message), h('a.btn', { href: './' }, 'Back'))); return; }
  document.title = `${r.candidate.name} – ${r.exam}`;
  const s = r.scores, m = r.marking || {};
  fill(app, h('header.bar', h('div.brand', r.academy), h('span.grow'), h('button.btn', { onclick: () => print() }, 'Print or save as PDF'), id.startsWith('preview') ? h('a.btn', { href: 'teacher.html#/tests' }, 'Back to tests') : h('a.btn', { href: './' }, 'My exams')),
    h('main.wrap.narrow',
      h('h1', `${r.academy}: practice test result`), h('p', h('b', r.candidate.name), ` (${r.candidate.id})`, h('br'), [r.exam, dateText(r.date), r.type === 'general' ? 'General Training' : 'Academic'].filter(Boolean).join(' · ')),
      h('div.bands', [...r.order, 'speaking'].filter(k => s[k] && !(r.practice && k === 'writing')).map(k => h('div.bandbox', h('b', bandText(s[k].band)), h('span', cap(k) + (s[k].total ? ` ${s[k].score}/${s[k].total}` : '')))), r.practice ? null : h('div.bandbox.main', h('b', bandText(s.overall)), h('span', overallLabel(s)))),
      h('p.hint', 'Bands are estimates for practice. This is not an official IELTS result.' + (r.practice && r.writing.length ? ' Writing is not marked automatically. Show your answer to your teacher.' : '')),
      m.comment ? h('section.panel', h('h2', 'Teacher’s comment'), h('div', { style: 'white-space:pre-wrap' }, m.comment)) : null,
      ['listening', 'reading'].filter(k => r.detail[k]).map(k => h('section.panel', h('h2', `${cap(k)} answers`), h('div.scroll', h('table.t', h('thead', h('tr', h('th', 'Question'), h('th', 'Your answer'), h('th', 'Correct answer'), h('th', 'Mark'))), h('tbody', Object.entries(r.detail[k]).map(([q, d]) => h('tr', h('td', q), h('td', d.given || h('span.hint', 'No answer')), h('td', shown(d.accept)), h('td', { class: d.ok ? 'ok' : 'no' }, d.ok ? '✓ 1' : '✗ 0')))))))),
      r.writing.map((w, i) => { const x = ((m.writing || {})['t' + (i + 1)]) || {}; return h('section.panel', h('h2', w.title || `Writing Task ${i + 1}`), h('p.hint', `${Engine.words(w.answer)} words`), h('div.essay', w.answer || 'No answer'),
        CRIT(i).some(([k]) => x[k] != null) ? h('table.t', { style: 'margin-top:1em' }, h('tbody', CRIT(i).map(([k, t]) => h('tr', h('td', t), h('td.n', bandText(x[k])))))) : null, x.comment ? [h('h3', 'Feedback'), h('div', { style: 'white-space:pre-wrap' }, x.comment)] : null); })));
})();
