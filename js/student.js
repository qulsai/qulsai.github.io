'use strict';
(async () => {
  const app = $('#app');
  let P;
  const brand = () => h('div.brand', P.logo && h('img', { src: '/media/' + P.logo, alt: '' }), P.academy);
  async function start() {
    try { P = await api('GET', '/api/public'); } catch (e) { fill(app, h('div.wrap', h('p', e.message), h('button.btn', { onclick: start }, 'Try again'))); return; }
    document.title = P.academy;
    P.student ? dash() : login();
  }
  function login() {
    const id = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, required: true }), pin = h('input.pin', { type: 'text', autocomplete: 'one-time-code', inputmode: 'numeric', spellcheck: false, required: true }) /* not a password box, so browsers do not fill in the teacher's saved password */, err = h('p.err', { role: 'alert' }), btn = h('button.btn.primary', { type: 'submit' }, 'Sign in');
    const form = h('form', { onsubmit: async e => { e.preventDefault(); btn.disabled = true; err.textContent = ''; try { await api('POST', '/api/login', { role: 'student', id: id.value, password: pin.value }); await dash(); } catch (x) { err.textContent = x.message; pin.value = ''; pin.focus(); } btn.disabled = false; } },
      h('h1', 'Sign in to your exam'), h('label.f', h('span', 'Candidate ID'), id), h('label.f', h('span', 'PIN'), pin), btn, err, h('p.hint', 'Your ID and PIN are on the slip from your teacher. ', h('a', { href: 'teacher.html' }, 'Teacher sign-in')));
    /* home, a dotted flight path, and an airplane */
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 560 210'); svg.setAttribute('aria-hidden', 'true');
    for (const a of [{ d: 'M96 140 C 170 60 330 180 452 62', fill: 'none', stroke: '#f2b134', 'stroke-width': 4, 'stroke-dasharray': '1 14', 'stroke-linecap': 'round' },
      { d: 'M22 158 L62 120 L102 158 M34 147 V194 H90 V147 M54 194 V170 H70 V194', fill: 'none', stroke: '#fff', 'stroke-width': 5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' },
      { transform: 'translate(492 46) rotate(48) scale(3.7) translate(-12 -12)', fill: '#f2b134', d: 'M12 1.5c-.9 0-1.6 1-1.6 2.3V9L2.5 14v2.2l7.9-2.4v5l-2.2 1.7v1.8L12 21.2l3.8 1.1v-1.8l-2.2-1.7v-5l7.900 2.400V14l-7.900-5V3.800C13.600 2.500 12.900 1.500 12 1.500z' }]) { const e = document.createElementNS(NS, 'path'); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); }
    fill(app, h('main.login', h('div.sky', P.logo ? h('img', { src: '/media/' + P.logo, alt: P.academy }) : h('div.name', P.academy), svg, h('p.motto', P.motto || P.academy)), h('div.signin', form)));
    id.focus();
  }
  async function dash() {
    let d; try { d = await api('GET', '/api/my'); } catch (e) { if (e.status === 401) return login(); toast(e.message, true); return; }
    const S = { listening: 'Listening', reading: 'Reading', writing: 'Writing' };
    const enter = async (e, btn) => { btn.disabled = true; try { const r = await api('POST', `/api/exam/${e.id}/enter`, {}); location.href = 'exam.html?id=' + encodeURIComponent(r.id); } catch (x) { toast(x.message, true); btn.disabled = false; dash(); } };
    const card = e => {
      let act;
      if (e.status === 'finished') act = e.released ? h('a.btn', { href: 'result.html?id=' + encodeURIComponent(e.attempt) }, 'See result') : h('span.tag', 'Finished. Result not released yet');
      else if (e.open || e.status === 'started') { const b = h('button.btn.primary', { onclick: () => enter(e, b) }, e.status === 'started' ? 'Continue exam' : 'Start exam'); act = b; } else act = h('span.tag', e.openAt ? `Opens ${new Date(e.openAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'Not open yet');
      return h('section.panel', h('div.exam', h('div', h('h2', e.title), h('div.hint', [dateText(e.date), e.sections.map(s => S[s]).join(', ')].filter(Boolean).join(' · '))), act),
        e.released && e.scores ? h('div.bands', { style: 'margin-top:1em' }, [...e.sections, 'speaking'].filter(s => e.scores[s]).map(s => h('div.bandbox', h('b', bandText(e.scores[s].band)), h('span', cap(s)))), h('div.bandbox.main', h('b', bandText(e.scores.overall)), h('span', overallLabel(e.scores)))) : null);
    };
    const begin = async (t, secs, btn) => {
      const again = t.open || secs.some(x => t.done[x]);
      if (again && !await confirmBox(t.open ? 'Start again?' : `Take ${t.title} again?`, 'Your last answers for this part will be replaced.', 'Start')) return;
      btn.disabled = true; try { const r = await api('POST', `/api/practice/${t.id}/start`, { sections: secs }); location.href = 'exam.html?id=' + encodeURIComponent(r.id); } catch (x) { toast(x.message, true); btn.disabled = false; }
    };
    const pcard = t => {
      const go = (label, secs, cls) => { const b = h('button.btn', { type: 'button', class: cls, onclick: () => begin(t, secs, b) }, label); return b; }, did = t.sections.filter(x => t.done[x]), unit = { listening: 'Listening questions', reading: 'Reading questions', writing: 'Writing tasks' };
      return h('section.panel', { 'data-practice': t.title }, h('h2', { style: 'margin:0' }, t.title), h('div.hint', [t.type === 'general' ? 'General Training' : null, ...t.sections.map(x => `${t.counts[x]} ${unit[x]}`)].filter(Boolean).join(' · ')),
        t.open ? h('div.row', { style: 'margin-top:.9em' }, h('a.btn.primary', { href: 'exam.html?id=' + encodeURIComponent('practice~' + t.id) }, 'Continue'), h('span.hint', `You started: ${t.cur.map(x => S[x]).join(', ')}`), go('Start again', t.cur, 'link'))
          : h('div.row', { style: 'margin-top:.9em' }, t.sections.length > 1 ? go('Full test', t.sections, 'primary') : null, t.sections.map(x => go(t.sections.length > 1 ? S[x] + ' only' : 'Start ' + S[x], [x], t.sections.length > 1 ? '' : 'primary'))),
        did.length ? h('div.row', { style: 'margin-top:.9em;border-top:1px solid var(--line);padding-top:.8em' }, h('span.hint', 'Last result'), did.map(x => h('span.tag', x === 'writing' ? `Writing: ${t.done[x].words} words` : `${S[x]}: ${t.done[x].score}/${t.done[x].total}, band ${bandText(t.done[x].band)}`)), t.open ? null : h('a', { href: 'result.html?id=' + encodeURIComponent('practice~' + t.id) }, 'See answers')) : null);
    };
    function practice(l) {
      const box = h('div'), draw = q => { const m = l.filter(t => t.title.toLowerCase().includes(q.trim().toLowerCase())); fill(box, m.length ? m.map(pcard) : h('p.empty', 'No practice test matches.')); };
      if (l && l.length) draw('');
      return h('section', { 'aria-label': 'Practice Section' }, h('h1', 'Practice Section'), !l ? h('p.empty', 'Practice tests are not ready yet. Ask your teacher.') : !l.length ? h('p.empty', 'There are no practice tests yet.') : [h('p.hint', { style: 'margin-top:-.4em' }, 'Take these tests at any time, as often as you like.'), l.length > 5 ? h('input', { type: 'search', placeholder: 'Find a practice test', 'aria-label': 'Find a practice test', style: 'margin-bottom:1em', oninput: e => draw(e.target.value) }) : null, box]);
    }
    const now = d.exams.filter(e => e.status !== 'finished'), past = d.exams.filter(e => e.status === 'finished');
    fill(app, h('header.bar', brand(), h('span.grow'), h('span', `${d.student.name} (${d.student.id})`), h('button.btn', { onclick: async () => { await api('POST', '/api/logout', { role: 'student' }).catch(() => {}); location.reload(); } }, 'Sign out')),
      h('main.wrap.cols', h('section', { 'aria-label': 'Your exams' }, h('h1', 'Your exams'), now.length ? now.map(card) : h('p.empty', 'No exam is open for you now. This page checks again by itself.'), past.length ? [h('h2', { style: 'margin-top:1.6em' }, 'Finished'), past.map(card)] : null), practice(d.practice)));
    clearTimeout(dash.t);
    let v = null; const due = Math.min(...d.exams.filter(e => !e.open && e.openAt).map(e => e.openAt));
    const look = async () => { try { if (!document.hidden) { const r = await api('GET', '/api/my-version'); if (v != null && r.v !== v || r.now > due) return dash(); v = r.v; } } catch (e) { if (e.status === 401) return login(); } dash.t = setTimeout(look, 20000); };
    look();
  }
  start();
})();
