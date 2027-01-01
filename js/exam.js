'use strict';
(() => {
  const id = new URLSearchParams(location.search).get('id') || '';
  const app = $('#app'), base = '/api/attempt/' + encodeURIComponent(id);
  let A = null;            // what the server told us about this exam
  let S = null;            // the running section
  let offset = 0;          // server clock minus this computer's clock
  let online = true, events = [], seenMessage = null, wasSignedOut = false;
  const clock = () => Date.now() + offset;
  const LS = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }, del: k => { try { localStorage.removeItem(k); } catch (_) {} } };
  const prefs = Object.assign({ size: 0, contrast: 'bw', volume: .8 }, LS.get('qs-prefs'));
  const localKey = sec => `qs-${id}-${sec}-${began}`; // 'began' makes sure a restarted exam never picks up old answers
  let began = 0;
  const SEC = { listening: 'Listening', reading: 'Reading', writing: 'Writing' };

  function applyPrefs() { document.body.className = `c-${prefs.contrast}`; $$('.main').forEach(m => { m.classList.toggle('fs1', prefs.size === 1); m.classList.toggle('fs2', prefs.size === 2); }); LS.set('qs-prefs', prefs); }
  function sync(p, t0) { offset = p.now + (Date.now() - t0) / 2 - Date.now(); }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function call(method, path, body, timeout) { const t0 = Date.now(), r = await api(method, base + path, body, timeout); if (r && r.now) sync(r, t0); return r; }

  /* ---------- opening ---------- */
  async function load() {
    try { A = await call('GET', ''); } catch (e) {
      if (e.status === 401) return location.replace('./');
      if (!e.status) { fill(app, h('p.boot', 'Trying to reach the exam site…')); await wait(2000); return load(); }
      return fill(app, h('div.screen', h('div.card', h('h1', 'This exam cannot be opened'), h('p', e.message), h('a.btn', { href: './' }, 'Back to my exams'))));
    }
    document.title = A.title;
    await sendLeftovers();
    route(true);
  }
  /* A section closed while this computer was offline, and the page was reloaded: hand its answers to the teacher as late answers. */
  async function sendLeftovers() {
    for (const sec of A.order) for (const k of Object.keys(localStorage).filter(k => k.startsWith(`qs-${id}-${sec}-`))) {
      if (sec === A.active) continue;
      const m = LS.get(k); if (A.status[sec].submitted && m) try { A = await call('POST', '/submit', { section: sec, rev: m.rev, answers: m.answers, ui: m.ui }); } catch (_) { continue; }
      LS.del(k);
    }
  }
  function route(first) {
    if (S && S.stop) S.stop();
    S = null;
    if (A.finished) return finished();
    if (A.active) { // restarted in the middle of a section
      if (first) return screen('Welcome back', [h('p', `You are in the middle of ${SEC[A.active]}. Your answers are saved${A.active === 'listening' ? ' and the recording will continue from where it stopped' : ''}. The clock has kept running.`)], 'Continue', () => { fullscreen(); run(); });
      return run();
    }
    if (first && A.next === A.order[0] && !A.status[A.order[0]].started) return confirmDetails();
    instructions();
  }
  function steps() { return h('ol.steps', A.order.map(s => h('li', { class: A.status[s].submitted ? 'ok' : s === (A.active || A.next) ? 'on' : '' }, SEC[s]))); }
  function screen(title, body, btn, go, extra) {
    const b = btn && h('button.btn.primary', { type: 'button', onclick: async () => { b.disabled = true; try { await go(); } catch (e) { toast(e.message, true); } b.disabled = false; } }, btn);
    fill(app, h('div.screen', h('main.card', steps(), h('h1', title), body, h('div.row', extra || h('span'), b))));
    if (b) b.focus();
    return b;
  }
  function confirmDetails() {
    screen('Confirm your details', [h('dl', h('dt', 'Name'), h('dd', A.candidate.name), h('dt', 'Candidate ID'), h('dd', A.candidate.id), h('dt', 'Exam'), h('dd', A.title)), h('p', 'If anything is wrong, tell your teacher before you start.')],
      'My details are correct', () => { fullscreen(); A.order[0] === 'listening' && A.info.listening.audio.length ? soundCheck() : instructions(); });
  }
  let ctx = null;
  function soundCheck() {
    let osc = null, gain;
    const stop = () => { if (osc) { try { osc.stop(); } catch (_) {} osc = null; } };
    const btn = h('button.btn', { type: 'button', onclick: () => {
      if (osc) { stop(); btn.textContent = 'Play test sound'; return; }
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume();
      osc = ctx.createOscillator(); gain = ctx.createGain(); osc.frequency.value = 440;
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.type = 'square'; lfo.frequency.value = 1.2; lg.gain.value = 60; lfo.connect(lg); lg.connect(osc.frequency); lfo.start();
      gain.gain.value = prefs.volume * .4; osc.connect(gain); gain.connect(ctx.destination); osc.start(); btn.textContent = 'Stop sound';
    } }, 'Play test sound');
    screen('Test sound', [h('p', 'Put on your headphones and play the sound. Move the slider until it is comfortable. You can also change the volume during the test.'),
      h('p', btn), h('label.vol', 'Volume ', h('input', { type: 'range', min: 0, max: 1, step: .05, value: prefs.volume, style: 'width:240px', oninput: e => { prefs.volume = +e.target.value; if (gain) gain.gain.value = prefs.volume * .4; LS.set('qs-prefs', prefs); } }))],
      'I can hear the sound', () => { stop(); instructions(); });
  }
  function instructions() {
    const s = A.next, i = A.info[s], rules = {
      listening: () => [`Time: about ${i.minutes} minutes${i.audio.length ? ', plus 2 minutes to check your answers at the end' : ''}.`, `There are ${i.parts} parts and ${i.questions} questions.`, 'You will hear each recording once only.', 'You can move between questions at any time, and change your answers until the time runs out.', 'Each question carries one mark.'],
      reading: () => [`Time: ${i.minutes} minutes.`, `There are ${i.parts} passages and ${i.questions} questions. Each question carries one mark.`, 'Select text with the mouse to highlight it or attach a note.', 'You can move between passages and change your answers until the time runs out.', 'The clock warns you when 10 minutes and 5 minutes remain.'],
      writing: () => [`Time: ${i.minutes} minutes.`, i.parts === 2 ? 'There are two tasks. Task 2 contributes twice as much as Task 1 to the Writing score.' : `There ${i.parts === 1 ? 'is 1 task' : `are ${i.parts} tasks`}.`, 'Your words are counted as you type. There is no spell check.', 'The clock warns you when 10 minutes and 5 minutes remain.']
    }[s]();
    const note = h('p');
    const go = async () => {
      if (s === 'listening' && i.audio.length && !audioReady) { note.textContent = 'Loading the recording…'; try { await loadAudio(p => { note.textContent = `Loading the recording… ${Math.round(p * 100)}%`; }); } catch (e) { note.textContent = ''; throw new Error('The recording could not be loaded. Check your internet and press Start test again.'); } }
      A = await call('POST', '/start', { section: s });
      if (A.active) run(); else route();
    };
    screen(SEC[s], [h('h2', 'Instructions to candidates'), h('ul', rules.map(r => h('li', r))), h('p', 'Your answers are saved automatically. Do not start until your teacher tells you.'), note], 'Start test', go);
  }
  function finished() {
    fill(app, h('div.screen', h('main.card', steps(), h('h1', 'This is the end of the test'), h('p', A.practice ? 'All your answers have been saved. Listening and Reading are marked now. Show your Writing to your teacher.' : 'All your answers have been saved. You will see your results here after your teacher releases them.'), h('div.row', h('span'), h('a.btn.primary', { href: A.preview || A.practice ? `result.html?id=${encodeURIComponent(id)}` : './' }, A.preview ? 'See preview result' : A.practice ? 'See my result' : 'Finish')))));
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  function fullscreen() { const d = document.documentElement; if (!A.preview && d.requestFullscreen && !document.fullscreenElement) d.requestFullscreen().catch(() => {}); }

  /* ---------- recording: downloaded fully before the start, so Wi-Fi problems cannot interrupt it ---------- */
  let audioReady = null;
  async function loadAudio(onp) {
    const list = A.info.listening.audio, urls = [];
    for (let i = 0; i < list.length; i++) urls.push(await mediaUrl(list[i].media, p => onp && onp((i + p) / list.length)));
    audioReady = urls;
  }

  /* ---------- a running section ---------- */
  function run() {
    const sec = A.active, C = A.content, s = A.section; began = s.startedAt;
    const mine = LS.get(localKey(sec));
    let answers = s.answers || {}, ui = s.ui || {}, rev = s.rev || 0, dirty = false;
    if (mine && mine.rev > rev) { answers = mine.answers; ui = mine.ui; rev = mine.rev; dirty = true; } // this computer has newer work than the server
    ui.flags = ui.flags || {}; ui.hl = ui.hl || []; ui.notes = ui.notes || ''; ui.audio = ui.audio || { i: 0, t: 0 };
    const writing = sec === 'writing';
    let part = Math.min(ui.part || 0, C.parts.length - 1), cur = null, deadline = s.deadline, locked = false, saving = false, saveTimer = null, savedOnce = false, lastPush = 0;
    let audioEnded = s.audioEnded, extraSec = s.extraSec || 0, warned = {}, stopped = false, showSec = false;
    const timers = [];
    S = { stop() { stopped = true; timers.forEach(clearInterval); clearTimeout(saveTimer); if (player) player.pause(); document.removeEventListener('keydown', keys, true); document.removeEventListener('selectionchange', onSel); closePop(); } };

    /* saving: on this computer at once, and online every A.saveEvery seconds (Firebase's free plan limits the number of saves) */
    function changed(quiet) { rev++; dirty = true; LS.set(localKey(sec), { rev, answers, ui }); if (!quiet) netText(); if (!saveTimer) saveTimer = setTimeout(push, A.saveEvery * 1000); }
    async function push() {
      clearTimeout(saveTimer); saveTimer = null; lastPush = Date.now();
      if (saving || locked || stopped) return;
      saving = true; const sent = rev, ev = events; events = [];
      try {
        const p = await call('POST', '/save', { section: sec, rev: sent, answers, ui, events: ev });
        good(p); savedOnce = true; if (rev === sent) dirty = false;
        if (!p.saved && !stopped) { saving = false; return finish(true); }
      } catch (e) { events = ev.concat(events); bad(e); }
      saving = false; netText();
      if (dirty && !stopped && !locked) { clearTimeout(saveTimer); saveTimer = setTimeout(push, online ? A.saveEvery * 1000 : 6000); }
    }
    function good(p) { online = true; wasSignedOut = false; pulse(p); }
    function bad(e) { if (e.status === 401) wasSignedOut = true; online = false; netText(); }
    function pulse(p) {
      if (p.deadline) { if (p.extraSec > extraSec) toast(`Your teacher added ${Math.round((p.extraSec - extraSec) / 60)} minutes.`); extraSec = p.extraSec; deadline = p.deadline; }
      if (p.message && p.message.id !== seenMessage) { fill(info, p.message.text, h('button', { onclick: () => { seenMessage = p.message.id; info.hidden = true; } }, 'OK')); info.hidden = false; } else if (!p.message) info.hidden = true;
      if (!locked && p.active !== sec) finish(true);
    }
    function netText() {
      net.className = 'net' + (online ? '' : ' bad'); net.textContent = !online ? 'Not connected' : saving ? 'Saving online…' : dirty ? 'Saved on this computer' : savedOnce || rev ? 'All answers saved online' : '';
      banner.hidden = online;
      if (!online) fill(banner, wasSignedOut ? 'You were signed out. Your answers are kept here. ' : 'Connection lost. Keep working: your answers are safe on this computer and will be sent when the connection returns.', wasSignedOut ? h('button', { onclick: relogin }, 'Sign in again') : '');
    }
    async function relogin() {
      const pin = h('input', { type: 'password', 'aria-label': 'PIN', style: 'font:inherit;padding:.4em' });
      if (await dialog('Sign in again', h('p', `PIN for ${A.candidate.id}: `, pin), [['Cancel', false], ['Sign in', true]])) try { await api('POST', '/api/login', { id: A.candidate.id, password: pin.value, role: 'student' }); online = true; wasSignedOut = false; push(); } catch (e) { toast(e.message, true); }
    }

    /* header */
    const net = h('span.net', { role: 'status' }), banner = h('div.banner', { hidden: true, role: 'alert' }), info = h('div.banner.info', { hidden: true, role: 'status' });
    const timer = h('button.timer', { type: 'button', title: 'Show or hide seconds', onclick: () => { showSec = !showSec; tickTimer(); } });
    const vol = sec === 'listening' && A.info.listening.audio.length ? h('label.vol', 'Volume', h('input', { type: 'range', min: 0, max: 1, step: .05, value: prefs.volume, 'aria-label': 'Volume', oninput: e => { prefs.volume = +e.target.value; if (player) player.volume = prefs.volume; LS.set('qs-prefs', prefs); } })) : null;
    const notesBtn = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => toggleNotes() }, 'Notes');
    const endBtn = A.earlySubmit ? h('button.btn', { type: 'button', onclick: endEarly }, 'Finish section') : null;
    const top = h('header.top', h('div.who', h('b', A.candidate.name), h('span', `${A.candidate.id} · ${A.academy}`)), timer,
      h('div.tools', net, vol, h('button', { type: 'button', onclick: help }, 'Help'), h('button', { type: 'button', onclick: settings }, 'Settings'), notesBtn, h('button', { type: 'button', onclick: hide }, 'Hide'), endBtn));

    /* content: every part is drawn once and kept, so scrolling and highlights stay as they were */
    const partBar = h('div.partbar'), stage = h('div.stage'), main = h('div.main', stage), notesPane = h('aside.notes', { hidden: true, 'aria-label': 'Notes' });
    main.append(notesPane);
    const ctxQ = { get: q => answers[q], set: (q, v) => { if (locked) return; if (v === '' || v == null || (Array.isArray(v) && !v.length)) delete answers[q]; else answers[q] = v; changed(); paintNav(); }, focus: q => { if (cur !== q) { cur = q; paintNav(); } } };
    const view = writing ? null : QuestionView(C, ctxQ);
    const panes = C.parts.map((p, i) => {
      const wrap = h('div', { style: 'display:contents' });
      const mk = (cls, el, k) => { const x = h('div.pane', { class: cls, tabindex: -1 }, el); if (k) x.dataset.hl = `${i}${k}`; return x; };
      if (writing) {
        const count = h('div', { role: 'status' }), ta = h('textarea', { spellcheck: false, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', 'data-gramm': 'false', 'data-gramm_editor': 'false', 'data-enable-grammarly': 'false', 'data-lt-active': 'false', 'aria-label': `Your answer for ${p.title || 'Task ' + (i + 1)}`, value: answers[i + 1] || '',
          oninput: () => { ctxQ.set(i + 1, ta.value); words(); }, onfocus: () => ctxQ.focus(i + 1),
          oncopy: () => { clip = String(getSelection()) || ta.value.slice(ta.selectionStart, ta.selectionEnd); }, oncut: () => { clip = ta.value.slice(ta.selectionStart, ta.selectionEnd); },
          onpaste: e => { const t = (e.clipboardData || {}).getData('text') || ''; if (!A.preview && t.replace(/\r/g, '').trim() !== clip.replace(/\r/g, '').trim()) { e.preventDefault(); toast('You can only paste text that you copied inside this test.', true); log('blocked paste'); } },
          ondrop: e => e.preventDefault() });
        const words = () => { count.textContent = `Words: ${Engine.words(ta.value)}`; };
        words();
        const pr = h('div.wprompt', p.title && h('h2.ptitle', p.title), p.time ? h('p', `You should spend about ${p.time} minutes on this task.`) : null, h('div', { html: p.html }), p.image && h('img', { src: '/media/' + p.image, alt: 'Task picture' }), p.minWords ? h('p', `Write at least ${p.minWords} words.`) : null);
        wrap.append(mk('l', pr, 'p'), divider(), h('div.pane.r.wpane', ta, count));
      } else {
        const qs = view.questions(p);
        if (sec === 'reading') wrap.append(mk('l', view.passage(p), 'p'), divider(), mk('r', qs, 'q')); else wrap.append(mk('', qs, 'q'));
      }
      stage.append(wrap); return wrap;
    });
    if (view) view.ready();
    let clip = '';
    main.classList.add(sec === 'listening' ? 'single' : 'split');
    function divider() {
      const d = h('button.divider', { type: 'button', 'aria-label': 'Resize the two sides. Use the left and right arrow keys.', onkeydown: e => { if (/Arrow(Left|Right)/.test(e.key)) { e.preventDefault(); e.stopPropagation(); setSplit((ui.split || 50) + (e.key === 'ArrowLeft' ? -4 : 4)); } },
        onpointerdown: e => { d.setPointerCapture(e.pointerId); const mv = ev => { const r = stage.getBoundingClientRect(); setSplit((ev.clientX - r.left) / r.width * 100); }; d.onpointermove = mv; d.onpointerup = () => { d.onpointermove = d.onpointerup = null; }; } });
      return d;
    }
    function setSplit(x) { ui.split = Math.max(20, Math.min(80, x)); stage.style.setProperty('--split', ui.split + '%'); changed(true); }
    if (ui.split) stage.style.setProperty('--split', ui.split + '%');

    /* bottom navigation */
    const list = [];  // one entry per question number: { q, part, a: answer key }
    C.parts.forEach((p, i) => { if (writing) list.push({ q: i + 1, part: i, a: i + 1 }); else p.groups.forEach(g => g.items.forEach(it => { for (let q = it.q; q <= (it.to || it.q); q++) list.push({ q, part: i, a: it.q, i: q - it.q, multi: !!it.to }); })); });
    const nqs = new Map(), nps = C.parts.map((p, i) => h('div.np', h('button.pl', { type: 'button', onclick: () => go(list.find(x => x.part === i) || { part: i }) }, writing ? p.title || `Task ${i + 1}` : `Part ${i + 1}`),
      writing ? null : list.filter(x => x.part === i).map(x => { const b = h('button.nq', { type: 'button', onclick: () => go(x) }, x.q); nqs.set(x.q, b); return b; })));
    const rev_ = h('input', { type: 'checkbox', onchange: () => { if (cur == null) return; if (rev_.checked) ui.flags[cur] = 1; else delete ui.flags[cur]; changed(true); paintNav(); } });
    const prev = h('button', { type: 'button', 'aria-label': 'Previous question', onclick: () => step(-1) }, '←'), next = h('button', { type: 'button', 'aria-label': 'Next question', onclick: () => step(1) }, '→');
    const nav = h('nav.nav', { 'aria-label': 'Questions' }, writing ? null : h('label.rev', rev_, 'Review'), h('div.parts', nps), h('div.arrows', prev, next));
    const isDone = x => x.multi ? (answers[x.a] || []).length > x.i : !!answers[x.a];
    function paintNav() {
      nps.forEach((n, i) => n.classList.toggle('on', i === part));
      for (const x of list) { const b = nqs.get(x.q); if (!b) continue; const d = isDone(x), f = !!ui.flags[x.a]; b.className = 'nq' + (d ? ' done' : '') + (f ? ' flag' : '') + (x.a === cur ? ' cur' : ''); b.setAttribute('aria-label', `Question ${x.q}, ${d ? 'answered' : 'not answered'}${f ? ', marked for review' : ''}`); }
      rev_.checked = !!ui.flags[cur];
      const k = list.findIndex(x => x.a === cur); prev.disabled = k <= 0; next.disabled = k >= list.length - 1 || !list.slice(k + 1).some(x => x.a !== cur);
      $$('.current', stage).forEach(e => e.classList.remove('current')); const box = !writing && cur != null && $(`[data-qbox="${cur}"]`, stage); if (box) box.classList.add('current');
    }
    function showPart(i) {
      part = i; ui.part = i; closePop();
      panes.forEach((p, k) => { p.style.display = k === i ? 'contents' : 'none'; });
      const p = C.parts[i];
      fill(partBar, h('b', writing ? p.title || `Task ${i + 1}` : `Part ${i + 1}`), writing ? 'Read the task and write your answer on the right.' : sec === 'reading' ? `Read the text and answer questions ${p.from}–${p.to}.` : `Listen and answer questions ${p.from}–${p.to}.`);
    }
    function go(x) { if (x.part !== part) showPart(x.part); cur = x.a ?? cur; paintNav(); if (writing) { const t = $('textarea', panes[x.part]); t.focus(); } else if (x.a) view.goto(x.a, panes[x.part]); }
    function step(d) { let k = list.findIndex(x => x.a === cur); if (k < 0) return go(list[0]); do k += d; while (list[k] && list[k].a === cur); if (list[k]) go(list[k]); }

    /* highlights and notes: stored as text positions, so they come back after a restart */
    const nodes = root => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.nohl') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }); const a = []; while (w.nextNode()) a.push(w.currentNode); return a; };
    function paintHl(hl) {
      const root = $(`[data-hl="${hl.r}"]`, stage); if (!root) return;
      let pos = 0;
      for (const n of nodes(root)) {
        const len = n.data.length, a = Math.max(hl.s - pos, 0), b = Math.min(hl.e - pos, len); pos += len;
        if (a >= b || !n.data.slice(a, b).trim()) continue;
        let t = n; if (b < len) t.splitText(b); if (a > 0) t = t.splitText(a);
        const m = h('mark.hl', { class: hl.n != null ? 'n' : '', 'data-id': hl.id }); t.replaceWith(m); m.append(t);
      }
    }
    function unpaint(hid) { $$(`mark[data-id="${hid}"]`, stage).forEach(m => { const p = m.parentNode; m.replaceWith(...m.childNodes); p.normalize(); }); }
    function selected() {
      const sel = getSelection(); if (!sel.rangeCount || sel.isCollapsed) return null;
      const r = sel.getRangeAt(0), host = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement, root = host && host.closest('[data-hl]');
      if (!root || !stage.contains(root)) return null;
      let pos = 0, s0 = null, e0 = null;
      for (const n of nodes(root)) {
        if (r.intersectsNode(n)) { const a = n === r.startContainer ? r.startOffset : 0, b = n === r.endContainer ? r.endOffset : n.data.length; if (b > a) { if (s0 == null) s0 = pos + a; e0 = pos + b; } }
        pos += n.data.length;
      }
      return s0 == null || !String(sel).trim() ? null : { r: root.dataset.hl, s: s0, e: e0, rect: r.getBoundingClientRect(), text: String(sel).trim().slice(0, 160) };
    }
    let pop = null, popSel = false;
    function closePop() { if (pop) { pop.remove(); pop = null; } }
    function openPop(x, y, buttons) {
      closePop(); pop = h('div.pop', { role: 'menu', onmousedown: e => e.preventDefault() }, buttons.map(([t, f]) => h('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); f(); } }, t)));
      document.body.append(pop); const b = pop.getBoundingClientRect();
      pop.style.left = Math.max(6, Math.min(x, innerWidth - b.width - 6)) + 'px'; pop.style.top = Math.max(6, Math.min(y, innerHeight - b.height - 6)) + 'px';
    }
    function add(sel, note) {
      ui.hl.filter(x => x.r === sel.r && x.n == null && x.s >= sel.s && x.e <= sel.e).forEach(x => drop(x.id));
      const x = { id: 'h' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), r: sel.r, s: sel.s, e: sel.e, ...(note ? { n: '', t: sel.text } : {}) };
      ui.hl.push(x); paintHl(x); getSelection().removeAllRanges(); changed(true);
      if (note) { toggleNotes(true); const t = $(`[data-note="${x.id}"] textarea`, notesPane); if (t) t.focus(); }
    }
    function drop(hid) { unpaint(hid); ui.hl = ui.hl.filter(x => x.id !== hid); changed(true); if (!notesPane.hidden) drawNotes(); }
    function menu(x, y, target) {
      const sel = selected(), m = target && target.closest && target.closest('mark.hl'), b = [];
      if (sel) b.push(['Highlight', () => add(sel)], ['Note', () => add(sel, true)]);
      if (m) b.push(['Clear', () => drop(m.dataset.id)]);
      if (m || (!sel && ui.hl.length && target && target.closest('[data-hl]'))) b.push(['Clear all', () => ui.hl.slice().forEach(z => drop(z.id))]);
      popSel = !!sel; if (b.length) openPop(x, y, b); else closePop();
    }
    ui.hl.forEach(paintHl);
    stage.addEventListener('mousedown', e => { if (!e.button) closePop(); });
    S.menu = e => menu(e.clientX, e.clientY, e.target);
    stage.addEventListener('mouseup', e => { if (e.button) return; const t = e.target; setTimeout(() => { const s = selected(); if (s) menu(s.rect.left + s.rect.width / 2 - 70, s.rect.top - 46, t); else if (t.closest('mark.hl.n')) { toggleNotes(true); const a = $(`[data-note="${t.closest('mark').dataset.id}"] textarea`, notesPane); if (a) a.focus(); } }, 0); });
    const onSel = () => { if (pop && popSel && getSelection().isCollapsed && !pop.contains(document.activeElement)) closePop(); };
    document.addEventListener('selectionchange', onSel);
    function toggleNotes(on) { notesPane.hidden = on == null ? !notesPane.hidden : !on; notesBtn.setAttribute('aria-pressed', String(!notesPane.hidden)); if (!notesPane.hidden) drawNotes(); }
    function drawNotes() {
      const free = h('textarea', { spellcheck: false, 'data-gramm': 'false', 'aria-label': 'Notepad', value: ui.notes, oninput: () => { ui.notes = free.value.slice(0, 20000); changed(true); } });
      fill(notesPane, h('h2', 'Notes', h('button', { type: 'button', 'aria-label': 'Close notes', onclick: () => toggleNotes(false) }, '×')), free,
        ...ui.hl.filter(x => x.n != null).map(x => { const t = h('textarea', { spellcheck: false, 'data-gramm': 'false', 'aria-label': 'Note', value: x.n, oninput: () => { x.n = t.value.slice(0, 3000); changed(true); } }); return h('div.note', { 'data-note': x.id }, h('q', x.t), t, h('button', { type: 'button', onclick: () => { const i = +x.r.match(/\d+/)[0]; if (i !== part) showPart(i); const m = $(`mark[data-id="${x.id}"]`, stage); if (m) m.scrollIntoView({ block: 'center' }); } }, 'Show in text'), ' ', h('button', { type: 'button', onclick: () => drop(x.id) }, 'Delete')); }),
        h('small', 'Notes are for you only. They are not marked.'));
    }

    /* tools */
    function help() {
      dialog('Help', h('ul', { style: 'padding-left:1.2em' }, [
        writing ? 'Type your answer on the right. The word count is below it. Use the task names at the bottom to change task.' : 'Use the numbers at the bottom, or the arrows, to move between questions. An answered question is filled in.',
        !writing && 'Tick Review to mark the current question. Its number becomes a circle so you can find it again.',
        !writing && 'For drag and drop, drag an option into the gap. You can also click the option and then the gap. Drag it back, or click it, to remove it.',
        'To highlight, select text with the mouse and choose Highlight or Note. Right-click a highlight to clear it.',
        sec !== 'listening' && 'Drag the bar in the middle to make one side wider.',
        'Settings changes the text size and the colours. Hide covers your screen if you leave your seat. The clock does not stop.',
        'Your answers save by themselves. When the time runs out, the section closes by itself.'].filter(Boolean).map(t => h('li', { style: 'margin:.5em 0' }, t))), [['Close', true]]);
    }
    function settings() {
      const rad = (name, opts, get, set) => opts.map(([v, t]) => h('label.choice', h('input', { type: 'radio', name, checked: get() === v, onchange: () => { set(v); applyPrefs(); } }), t));
      dialog('Settings', [h('h3', 'Text size'), rad('sz', [[0, 'Regular'], [1, 'Large'], [2, 'Extra large']], () => prefs.size, v => prefs.size = v), h('h3', 'Colours'), rad('ct', [['bw', 'Black on white'], ['wb', 'White on black'], ['yb', 'Yellow on black']], () => prefs.contrast, v => prefs.contrast = v)], [['Close', true]]);
    }
    function hide() {
      const c = h('div.cover', h('div', h('h1', 'Your screen is hidden'), h('p', 'Your answers are saved. The clock is still running.'), h('button.btn.primary', { type: 'button', onclick: () => c.remove() }, 'Resume test')));
      document.body.append(c); $('button', c).focus();
    }
    async function endEarly() {
      const left = writing ? 0 : list.filter(x => !isDone(x)).length;
      if (await confirmBox(`Finish ${SEC[sec]}?`, `${left ? `${left} question${left > 1 ? 's are' : ' is'} not answered. ` : ''}You cannot come back to this section.`, 'Finish section')) finish(false);
    }

    /* recording */
    let player = null;
    async function startAudio() {
      const L = A.info.listening.audio; if (!L.length || audioEnded) return;
      if (!audioReady) { info.textContent = 'Loading the recording…'; info.hidden = false; for (;;) { try { await loadAudio(); break; } catch (_) { if (stopped) return; await wait(2000); } } info.hidden = true; }
      if (stopped) return;
      player = new Audio(); player.volume = prefs.volume;
      let i = Math.min(ui.audio.i, L.length - 1);
      const play = at => {
        player.src = audioReady[i];
        if (at) player.addEventListener('loadedmetadata', () => { player.currentTime = Math.min(at, Math.max(0, player.duration - .2)); }, { once: true });
        if (L.length > 1 && L[i].part !== part && !at) go(list.find(x => x.part === L[i].part) || { part: L[i].part });
        player.play().catch(() => { fill(info, 'The recording is paused. ', h('button', { onclick: () => { player.play(); info.hidden = true; } }, 'Play')); info.hidden = false; });
      };
      player.onended = () => { if (++i < L.length) { ui.audio = { i, t: 0 }; changed(true); play(0); } else ended(); };
      player.onerror = () => { if (!stopped) { info.textContent = 'There is a problem with the recording. Raise your hand and tell your teacher.'; info.hidden = false; log('audio error'); } };
      S.audio = player; play(ui.audio.t);
      timers.push(setInterval(() => { if (player.paused) return; ui.audio = { i, t: Math.max(0, player.currentTime - 1) }; changed(true); }, 5000));
    }
    async function ended() {
      audioEnded = true; deadline = clock() + 120000; toast('The recording has ended. You have 2 minutes to check your answers.'); tickTimer();
      for (;;) { try { good(await call('POST', '/audio-ended', {})); netText(); return; } catch (e) { bad(e); if (stopped) return; await wait(2000); } }
    }

    /* clock */
    function remaining() {
      if (sec === 'listening' && A.info.listening.audio.length && !audioEnded) {
        const L = A.info.listening.audio; let r = 0; const i = ui.audio.i;
        L.forEach((a, k) => { if (k > i) r += a.dur; });
        const d = player && player.duration && isFinite(player.duration) ? player.duration : L[i].dur;
        return Math.max(0, r + d - (player ? player.currentTime || ui.audio.t : ui.audio.t) + 120) + extraSec;
      }
      return (deadline - clock()) / 1000;
    }
    function tickTimer() {
      if (stopped || locked) return;
      const r = Math.max(0, remaining()), m = Math.floor(r / 60), sc = Math.floor(r % 60);
      timer.textContent = showSec || r < 60 ? `${m}:${String(sc).padStart(2, '0')} left` : `${Math.ceil(r / 60)} minutes left`;
      if (sec !== 'listening') for (const w of [10, 5]) if (r <= w * 60 && r > w * 60 - 15 && !warned[w]) { warned[w] = 1; timer.classList.remove('flash'); void timer.offsetWidth; timer.classList.add('flash'); }
      timer.classList.toggle('low', sec !== 'listening' && r <= 300);
      if (remaining() <= 0 && (sec !== 'listening' || !A.info.listening.audio.length || audioEnded)) finish(false, true);
    }

    /* the end of the section: lock the screen, then keep trying until the server has everything */
    async function finish(serverClosed, timeUp) {
      if (locked) return; locked = true; if (player) player.pause(); clearTimeout(saveTimer); closePop(); $$('dialog').forEach(d => { d.close(); d.remove(); }); $$('.cover').forEach(c => c.remove());
      const msg = h('p', 'Saving your answers…'), cover = h('div.cover', h('div', h('h1', timeUp || serverClosed ? `${SEC[sec]} has ended` : `Finishing ${SEC[sec]}`), msg));
      document.body.append(cover); LS.set(localKey(sec), { rev, answers, ui });
      const ev = events; events = [];
      for (;;) {
        try {
          const v = await call('POST', '/submit', { section: sec, rev: Math.max(rev, 1), answers, ui, events: ev });
          LS.del(localKey(sec)); A = v; online = true; await wait(serverClosed || timeUp ? 1200 : 0); cover.remove(); return route(false);
        } catch (e) {
          if (e.status === 403) { cover.remove(); locked = false; toast(e.message, true); return; }
          if (e.status === 401) { fill(msg, 'You were signed out. Your answers are kept on this computer. '); await new Promise(res => msg.append(h('button.btn', { onclick: async () => { await relogin(); res(); } }, 'Sign in again'))); }
          else if (e.status === 404 || e.status === 409 || e.status === 410) { cover.remove(); return load(); }
          else msg.textContent = 'Not connected. Your answers are safe on this computer. Do not close this page. Trying again…';
          await wait(2500);
        }
      }
    }

    /* keyboard: no browser search, print or save during the test */
    const keys = e => { if ((e.ctrlKey || e.metaKey) && /^[fgpsuo]$/i.test(e.key) || e.key === 'F3') { e.preventDefault(); e.stopPropagation(); } if (e.key === 'Escape') closePop(); };
    document.addEventListener('keydown', keys, true);

    fill(app, h('div.frame', top, h('div', banner, info), partBar, main, nav));
    applyPrefs(); showPart(part); paintNav(); netText(); tickTimer();
    if (A.message) pulse({ message: A.message, active: sec });
    timers.push(setInterval(tickTimer, 500), setInterval(async () => {
      if (saving || locked) return; const ev = events; events = [];
      try { const was = online; good(await call('POST', '/ping', { events: ev }, 8000)); if (dirty && !was) push(); } catch (e) { events = ev.concat(events); bad(e); } netText();
    }, 7000));
    if (sec === 'listening') startAudio();
    if (dirty) push();
    const onNet = () => { if (dirty) push(); }, onHide = () => { if (document.hidden && dirty && Date.now() - lastPush > 8000) push(); };
    addEventListener('online', onNet); document.addEventListener('visibilitychange', onHide);
    const stop = S.stop; S.stop = () => { stop(); removeEventListener('online', onNet); document.removeEventListener('visibilitychange', onHide); };
  }

  /* the teacher sees how often a student left the exam window */
  function log(type) { if (S && !(A && A.preview)) events.push({ t: Math.round(clock()), type }); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) log('left window'); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) log('left full screen'); });
  document.addEventListener('contextmenu', e => { e.preventDefault(); if (S && e.target.closest && e.target.closest('.stage')) S.menu && S.menu(e); });
  addEventListener('beforeunload', e => { if (S && !(A && A.preview)) { e.preventDefault(); e.returnValue = ''; } });
  applyPrefs(); load();
})();
