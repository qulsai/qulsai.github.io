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
    const id = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, required: true }), pin = h('input', { type: 'password', autocomplete: 'off', inputmode: 'numeric', required: true }), err = h('p.err', { role: 'alert' }), btn = h('button.btn.primary', { type: 'submit' }, 'Sign in');
    const form = h('form', { onsubmit: async e => { e.preventDefault(); btn.disabled = true; err.textContent = ''; try { await api('POST', '/api/login', { role: 'student', id: id.value, password: pin.value }); await dash(); } catch (x) { err.textContent = x.message; pin.value = ''; pin.focus(); } btn.disabled = false; } },
      h('h1', 'Sign in to your exam'), h('label.f', h('span', 'Candidate ID'), id), h('label.f', h('span', 'PIN'), pin), btn, err, h('p.hint', 'Your ID and PIN are on the slip from your teacher. ', h('a', { href: 'teacher.html' }, 'Teacher sign-in')));
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 600 800'); svg.setAttribute('preserveAspectRatio', 'xMidYMin slice'); svg.setAttribute('aria-hidden', 'true');
    for (const [t, a] of [['path', { d: 'M74 420 C 210 420 190 290 330 270 S 470 200 520 120', fill: 'none', stroke: '#f2b134', 'stroke-width': 3, 'stroke-dasharray': '2 13', 'stroke-linecap': 'round' }], ['path', { d: 'M38 470 L70 440 L102 470 M48 462 V492 H92 V462', fill: 'none', stroke: '#fff', 'stroke-width': 4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }], ['path', { d: 'M498 128 L556 82 L540 158 L526 136 Z', fill: '#f2b134' }]]) { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); }
    fill(app, h('main.login', h('div.sky', svg, h('div.name', P.logo ? h('img', { src: '/media/' + P.logo, alt: P.academy }) : P.academy), h('p.motto', P.motto || P.academy)), h('div.signin', form)));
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
    const now = d.exams.filter(e => e.status !== 'finished'), past = d.exams.filter(e => e.status === 'finished');
    fill(app, h('header.bar', brand(), h('span.grow'), h('span', `${d.student.name} (${d.student.id})`), h('button.btn', { onclick: async () => { await api('POST', '/api/logout', { role: 'student' }).catch(() => {}); location.reload(); } }, 'Sign out')),
      h('main.wrap.narrow', h('h1', 'Your exams'), now.length ? now.map(card) : h('p.empty', 'No exam is open for you now. This page checks again by itself.'), past.length ? [h('h2', { style: 'margin-top:1.6em' }, 'Finished'), past.map(card)] : null));
    clearTimeout(dash.t);
    let v = null; const due = Math.min(...d.exams.filter(e => !e.open && e.openAt).map(e => e.openAt));
    const look = async () => { try { if (!document.hidden) { const r = await api('GET', '/api/my-version'); if (v != null && r.v !== v || r.now > due) return dash(); v = r.v; } } catch (e) { if (e.status === 401) return login(); } dash.t = setTimeout(look, 20000); };
    look();
  }
  start();
})();
