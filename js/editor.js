'use strict';
/* The question paper editor: type or paste on the left, see the student's view on the right. */
const upload = async file => (await cloudUpload(file)).name;
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
function pickFile(accept) { return new Promise(ok => { const i = h('input', { type: 'file', accept, onchange: () => ok(i.files[0]) }); i.click(); }); }

const FORMAT_HELP = {
  gap: ['Paste or type the notes, table, form, summary or sentences. Put the correct answer in square brackets where the gap should be. Numbers are added for you.', 'The library opens at [9.30 / 9:30] and closes at [6 pm / 6pm].\nBring a [(student) card] and a [grey | gray] folder.\n\n/ or | separates answers you accept.\nWords in ( ) are optional.'],
  mcq: ['Type or paste the question, then its options. Put * before the correct option, or write the answer on its own line.', 'What does the speaker say about the bus?\nA. It is late.\n*B. It is free.\nC. It is full.\n\nWhy did Rana call?\nA. to book\nB. to complain\nC. to cancel\nAnswer: C'],
  multi: ['The same as multiple choice, with two or more correct options. Choose TWO uses two question numbers.', 'Which TWO things should students bring?\n*A. a pen\nB. a phone\n*C. a passport\nD. a book\nE. a coat'],
  tfng: ['One statement on each line, then | and the answer.', 'The museum opened in 1950. | TRUE\nEntry has always been free. | F\nThe roof was replaced twice. | NG'],
  ynng: ['One statement on each line, then | and the answer.', 'Schools should start later. | YES\nParents dislike the idea. | NG'],
  match: ['One item on each line, then | and the letter of the correct option. Write the options in the box below, one on each line. For a map or plan, add the picture, choose “Table of letters” and write A, B, C and so on as the options.', 'wrote the first report | B\nchanged his mind later | A'],
  headings: ['One paragraph on each line, then | and the heading number. In the passage above, put {A}, {B} and so on at the start of each paragraph. The heading gap appears there.', 'Paragraph A | iii\nParagraph B | i']
};

function rte({ value, onchange, gap, tall, ph }) {
  const ce = h('div.ce', { contenteditable: 'true', class: tall ? 'tall' : '', 'data-ph': ph || '', role: 'textbox', 'aria-multiline': 'true', html: value || '' });
  $$('.center', ce).forEach(x => { x.classList.remove('center'); x.style.textAlign = 'center'; }); // a style, so the Centre button can take it off again
  const out = () => onchange(forStorage(ce.innerHTML));
  const cmd = (c, v) => { ce.focus(); document.execCommand('styleWithCSS', false, false); document.execCommand(c, false, v); out(); };
  const b = (label, title, f, cls) => h('button', { type: 'button', title, class: cls || '', onmousedown: e => e.preventDefault(), onclick: f }, label);
  ce.addEventListener('input', out);
  ce.addEventListener('paste', e => { const html = e.clipboardData.getData('text/html'), text = e.clipboardData.getData('text/plain'); if (html) { e.preventDefault(); if (/<img/i.test(html)) toast('Pictures cannot be pasted. Use the Add picture button.', true); document.execCommand('insertHTML', false, forStorage(html)); } else if (text) { e.preventDefault(); document.execCommand('insertHTML', false, text.replace(/\r/g, '').split(/\n{2,}/).map(p => `<p>${Engine.esc(p).replace(/\n/g, '<br>')}</p>`).join('')); } out(); });
  const table = async () => {
    const r = h('input', { type: 'number', min: 1, max: 30, value: 3 }), c = h('input', { type: 'number', min: 1, max: 10, value: 3 }), sel = getSelection(), keep = sel.rangeCount && ce.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    if (!await dialog('Insert a table', h('div.row', h('label.f', h('span', 'Rows'), r), h('label.f', h('span', 'Columns'), c)), [['Cancel', false], ['Insert', true]])) return;
    ce.focus(); if (keep) { sel.removeAllRanges(); sel.addRange(keep); }
    document.execCommand('insertHTML', false, `<table>${`<tr>${'<td><br></td>'.repeat(+c.value || 1)}</tr>`.repeat(+r.value || 1)}</table><p><br></p>`); out();
  };
  return h('div.rte', h('div.tb', gap && b('[ Gap ]', 'Turn the selected answer into a gap', () => { ce.focus(); const t = String(getSelection()) || 'answer'; document.execCommand('insertText', false, `[${t.trim()}]`); out(); }, 'gapbtn'),
    b(h('b', 'B'), 'Bold', () => cmd('bold')), b(h('i', 'I'), 'Italic', () => cmd('italic')), b('Heading', 'Heading', () => cmd('formatBlock', 'h3')), b('Text', 'Normal text', () => cmd('formatBlock', 'p')), b('• List', 'Bullet list', () => cmd('insertUnorderedList')), b('Centre', 'Centre the line. Click again to undo.', () => { ce.focus(); cmd(document.queryCommandState('justifyCenter') ? 'justifyLeft' : 'justifyCenter'); }), b('Table', 'Insert a table', table)), ce);
}
function field(label, input, hint) { return h('label.f', h('span', label), input, hint && h('small', hint)); }
/* A title box with its own Centre button */
function titleBox(label, o, touch) {
  const inp = h('input', { type: 'text', value: o.title || '', 'aria-label': label, oninput: e => { o.title = e.target.value; touch(); } });
  const btn = h('button', { type: 'button', title: 'Centre the title. Click again to undo.', onclick: () => { o.titleCenter = !o.titleCenter; paint(); touch(); } }, 'Centre');
  const paint = () => { inp.style.textAlign = o.titleCenter ? 'center' : ''; btn.setAttribute('aria-pressed', !!o.titleCenter); };
  paint(); return h('div.f', { style: 'margin-bottom:.9em' }, h('b', label), h('div.rte', h('div.tb', btn), inp));
}
function choose(opts, value, on) { return h('select', { onchange: e => on(e.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: v === value }, t))); }

function blankTest() {
  const w = (title, t, m, html) => ({ title, time: t, minWords: m, html, image: '' });
  return { title: '', type: 'academic', listening: { audioMode: 'full', audio: '', audioDur: 0, minutes: 32, parts: [1, 2, 3, 4].map(() => ({ title: '', groups: [], audio: '', audioDur: 0 })) }, reading: { minutes: 60, parts: [1, 2, 3].map(() => ({ title: '', html: '', groups: [] })) },
    writing: { minutes: 60, parts: [w('Task 1', 20, 150, ''), w('Task 2', 40, 250, '')] } };
}

async function openEditor(app, id, leave) {
  const T = id === 'new' ? { ...blankTest(), section: location.hash.split('/')[3] || 'qicu' } : await api('GET', '/api/admin/test/' + id);
  let sec = 'listening', part = 0, dirty = false, timer = null, saving = null, pvTimer = null, dead = false;
  const status = h('span', { role: 'status' }), left = h('div.l'), right = h('div.r', { 'aria-label': 'Student view' });
  const setStatus = () => { status.textContent = saving ? 'Saving…' : dirty ? 'Not saved yet' : T.id ? 'Saved' : ''; };
  async function saveNow() {
    clearTimeout(timer); if (saving) await saving; if (!dirty) return;
    dirty = false; saving = api('POST', '/api/admin/test', T, 60000).then(r => { T.id = r.id; if (location.hash.startsWith('#/test/new')) history.replaceState(null, '', '#/test/' + r.id); }).catch(e => { dirty = true; toast('Not saved: ' + e.message, true); });
    setStatus(); await saving; saving = null; setStatus();
  }
  function touch() { dirty = true; setStatus(); clearTimeout(timer); timer = setTimeout(saveNow, 5000); clearTimeout(pvTimer); pvTimer = setTimeout(preview, 350); }
  const warn = e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  addEventListener('beforeunload', warn);

  function preview() {
    if (dead) return;
    const top = right.scrollTop;
    if (sec === 'writing') {
      const p = T.writing.parts[part];
      fill(right, h('p.hint', 'Student view'), p ? h('div.wprompt', h('h2.ptitle', p.title || `Task ${part + 1}`), p.time ? h('p', `You should spend about ${p.time} minutes on this task.`) : null, h('div', { html: p.html }), p.image && h('img', { src: '/media/' + p.image, alt: '' }), p.minWords ? h('p', `Write at least ${p.minWords} words.`) : null) : '');
    } else {
      const C = Engine.compileSection(T[sec], sec), p = C.parts[part], ans = {};
      const label = sec === 'reading' ? 'Passage ' : 'Part ', probs = C.problems.filter(x => x.startsWith(label + (part + 1) + ','));
      if (!p) return fill(right);
      const v = QuestionView(C, { get: q => ans[q], set: (q, a) => { ans[q] = a; }, focus() {} }), qs = v.questions(p);
      fill(right, h('p.hint', `Student view. ${cap(sec)} has ${C.total} question${C.total === 1 ? '' : 's'} in total${C.total === 40 ? '.' : ' (a full test has 40).'}`), probs.length ? h('div.probs', h('b', 'To check'), h('ul', probs.map(x => h('li', x.slice(x.indexOf(',') + 2))))) : null,
        sec === 'reading' ? v.passage(p) : null, sec === 'reading' && p.groups.length ? h('hr') : null, qs,
        p.groups.length ? h('div.keyline', h('b', 'Answers (students never see these):'), Object.entries(C.key).filter(([q]) => q >= p.from && q <= p.to).map(([q, k]) => h('span', h('b', q), ' ', k.t === 'multi' ? k.accept.join(', ') : k.accept.join(' or ') || '?'))) : null);
      v.ready();
    }
    right.scrollTop = top;
  }
  function picture(o, key = 'image') {
    const box = h('div.row', { style: 'margin-bottom:.8em' });
    const draw = () => fill(box, ...(o[key] ? [h('img', { src: '/media/' + o[key], alt: 'Picture', style: 'max-height:90px;border:1px solid #ccc' }), h('button.btn.small', { type: 'button', onclick: () => { o[key] = ''; draw(); touch(); } }, 'Remove picture')] : [h('button.btn.small', { type: 'button', onclick: async () => { const f = await pickFile('image/png,image/jpeg,image/gif,image/webp'); if (!f) return; try { o[key] = await upload(f); draw(); touch(); } catch (e) { toast(e.message, true); } } }, 'Add picture')]));
    draw(); return box;
  }
  function audio(o, label) {
    const box = h('div.f', { style: 'margin-bottom:1em' });
    const draw = () => fill(box, h('b', label), h('div.row', o.audio ? [h('button.btn.small', { type: 'button', onclick: async e => { const b = e.target; b.disabled = true; try { const a = h('audio', { controls: true }); a.src = await mediaUrl(o.audio); b.replaceWith(a); a.play().catch(() => {}); } catch (x) { b.disabled = false; toast(x.message, true); } } }, 'Listen'), h('span.hint', mmss(o.audioDur || 0)), h('button.btn.small', { type: 'button', onclick: () => { o.audio = ''; o.audioDur = 0; draw(); touch(); } }, 'Remove')] : h('button.btn', { type: 'button', onclick: async e => { const btn = e.target, f = await pickFile('audio/*,.mp3,.m4a,.ogg,.wav'); if (!f) return; if (f.size > 200 * 1048576) return toast('This file is over 200 MB. Save it as MP3 first.', true); btn.disabled = true; btn.textContent = 'Uploading…'; try { const r = await cloudUpload(f, (what, p) => { btn.textContent = `${what}… ${Math.round(p * 100)}%`; }); o.audio = r.name; o.audioDur = Math.round(r.dur * 10) / 10; touch(); } catch (x) { toast(x.message, true); } draw(); } }, 'Upload audio')));
    draw(); return box;
  }
  function groupBox(p, g, i) {
    const [help, eg] = FORMAT_HELP[g.type], ta = (key, rows, ph) => h('textarea', { rows, value: g[key] || '', placeholder: ph || '', oninput: e => { g[key] = e.target.value; touch(); } });
    const move = d => { const [x] = p.groups.splice(i, 1); p.groups.splice(i + d, 0, x); touch(); draw(); };
    const heading = h('b.grow', `Question group ${i + 1}`);
    return h('section.grp', h('div.row', heading, i > 0 && h('button.btn.small', { type: 'button', onclick: () => move(-1) }, 'Up'), i < p.groups.length - 1 && h('button.btn.small', { type: 'button', onclick: () => move(1) }, 'Down'),
      h('button.btn.small', { type: 'button', onclick: async () => { if (await confirmBox('Delete this question group?', 'Its questions and answers will be removed from the test.', 'Delete', true)) { p.groups.splice(i, 1); touch(); draw(); } } }, 'Delete')),
    field('Question type', choose(Object.entries(Engine.TYPES).filter(([k]) => sec === 'reading' || !['tfng', 'ynng', 'headings'].includes(k)), g.type, v => { if (!g.instructions || g.instructions === Engine.DEFAULT_INSTRUCTIONS[g.type]) g.instructions = Engine.DEFAULT_INSTRUCTIONS[v]; g.type = v; touch(); draw(); })),
    h('div.f', { style: 'margin-bottom:.9em' }, h('b', 'Instructions'), rte({ value: g.instructions, onchange: v => { g.instructions = v; touch(); } })),
    g.type === 'gap' && titleBox('Title above the questions (optional)', g, touch),
    ['gap', 'match'].includes(g.type) && picture(g),
    h('b', 'Questions and answers'), h('p.hint', { style: 'margin:.2em 0' }, help), h('details', h('summary', 'Show an example'), h('pre.eg', eg)),
    g.type === 'gap' ? rte({ value: g.html, gap: true, tall: true, ph: 'Paste the questions here. Put each answer in [square brackets].', onchange: v => { g.html = v; touch(); } }) : ta('text', ['mcq', 'multi'].includes(g.type) ? 12 : 7, eg),
    ['gap', 'match', 'headings'].includes(g.type) && h('div', { style: 'margin-top:.9em' }, field(g.type === 'gap' ? 'Box of words to drag (optional)' : g.type === 'headings' ? 'List of headings, one on each line' : 'Options, one on each line', ta('options', g.type === 'gap' ? 3 : 7, g.type === 'headings' ? 'The first heading\nThe second heading' : 'First option\nSecond option'), g.type === 'gap' ? 'If you fill this in, students drag words instead of typing. Put the letter in the bracket, for example [B].' : g.type === 'headings' ? 'Numbers i, ii, iii are added for you.' : 'Letters A, B, C are added for you.'),
      g.type !== 'headings' && h('label.c', h('input', { type: 'checkbox', checked: g.reuse, onchange: e => { g.reuse = e.target.checked; touch(); } }), 'An option can be used more than once'),
      g.type === 'match' && field('How students answer', choose([['drag', 'Drag the option to the gap'], ['grid', 'Table of letters (information, maps, plans)']], g.display || 'drag', v => { g.display = v; touch(); }))));
  }
  function draw() {
    const kids = [], S = sec !== 'details' && T[sec];
    kids.push(h('div.sub', ['listening', 'reading', 'writing', 'details'].map(s => h('button', { type: 'button', 'aria-current': String(s === sec), onclick: () => { sec = s; part = 0; draw(); preview(); left.scrollTop = 0; } }, s === 'details' ? 'Time settings' : cap(s)))));
    if (sec === 'details') {
      const num = (o, k, lab, hint) => field(lab, h('input', { type: 'number', min: 1, max: 300, value: o[k], oninput: e => { o[k] = +e.target.value; touch(); } }), hint);
      kids.push(h('section.panel', num(T.listening, 'minutes', 'Listening minutes, only when there is no audio file', 'With an audio file, the time is the length of the recording plus 2 minutes to check answers.'), num(T.reading, 'minutes', 'Reading minutes'), num(T.writing, 'minutes', 'Writing minutes')));
      fill(left, ...kids); fill(right); return;
    }
    const name = i => sec === 'writing' ? S.parts[i].title || `Task ${i + 1}` : sec === 'reading' ? `Passage ${i + 1}` : `Part ${i + 1}`;
    if (sec === 'listening') {
      kids.push(h('section.panel', field('Recording', choose([['full', 'One audio file for the whole test'], ['parts', 'One audio file for each part']], S.audioMode, v => { S.audioMode = v; touch(); draw(); })), S.audioMode === 'full' ? audio(S, 'Audio file') : null, h('p.hint', { style: 'margin:0' }, 'Without a file, you can play the recording on a speaker. The recording plays once, and students cannot pause it.')));
    }
    kids.push(h('div.sub', S.parts.map((_, i) => h('button', { type: 'button', 'aria-current': String(i === part), onclick: () => { part = i; draw(); preview(); } }, name(i))), S.parts.length < (sec === 'writing' ? 2 : sec === 'reading' ? 5 : 4) && h('button', { type: 'button', onclick: () => { S.parts.push(sec === 'writing' ? { title: `Task ${S.parts.length + 1}`, html: '', image: '', minWords: 250, time: 40 } : { title: '', html: '', groups: [], audio: '', audioDur: 0 }); part = S.parts.length - 1; touch(); draw(); } }, '+ Add')));
    const p = S.parts[part];
    if (p && sec === 'writing') {
      kids.push(h('section.panel', field('Task name', h('input', { type: 'text', value: p.title, oninput: e => { p.title = e.target.value; touch(); } })), h('div.f', { style: 'margin-bottom:.9em' }, h('b', 'Question'), rte({ value: p.html, tall: true, ph: 'Paste the writing question here.', onchange: v => { p.html = v; touch(); } })), picture(p),
        h('div.row', field('Suggested minutes', h('input', { type: 'number', value: p.time, oninput: e => { p.time = +e.target.value; touch(); } })), field('Minimum words', h('input', { type: 'number', value: p.minWords, oninput: e => { p.minWords = +e.target.value; touch(); } })))));
    } else if (p) {
      if (sec === 'listening' && S.audioMode === 'parts') kids.push(h('section.panel', audio(p, `Audio for part ${part + 1}`)));
      if (sec === 'reading') kids.push(h('section.panel', titleBox('Passage title', p, touch), h('b', 'Passage'), rte({ value: p.html, tall: true, ph: 'Paste the passage here from Word or a web page.', onchange: v => { p.html = v; touch(); } })));
      p.groups.forEach((g, i) => kids.push(groupBox(p, g, i)));
      kids.push(h('button.btn.primary', { type: 'button', onclick: () => { p.groups.push({ type: 'gap', title: '', instructions: Engine.DEFAULT_INSTRUCTIONS.gap, image: '', html: '', text: '', options: '', reuse: false, display: 'drag' }); touch(); draw(); left.lastElementChild.scrollIntoView(); } }, 'Add question group'));
    }
    if (S.parts.length > 1) kids.push(h('p', h('button.btn.link', { type: 'button', onclick: async () => { if (await confirmBox(`Delete ${name(part)}?`, 'Everything in it will be removed.', 'Delete', true)) { S.parts.splice(part, 1); part = Math.max(0, part - 1); touch(); draw(); preview(); } } }, `Delete ${name(part)}`)));
    fill(left, ...kids);
  }
  const title = h('input', { type: 'text', value: T.title, placeholder: 'Test name, for example QICU Test 12', 'aria-label': 'Test name', style: 'width:22em', oninput: () => { T.title = title.value; touch(); } });
  const close = () => { if (dirty) saveNow(); dead = true; removeEventListener('beforeunload', warn); clearTimeout(timer); clearTimeout(pvTimer); };
  fill(app, h('header.bar', h('button.btn', { type: 'button', onclick: async () => { await saveNow(); if (dirty) { if (!await confirmBox('Leave without saving?', 'The last changes could not be saved.', 'Leave', true)) return; dirty = false; } close(); leave(); } }, 'Back'), title, choose(PAPER_SECTIONS, T.section, v => { T.section = v; touch(); }), choose([['academic', 'Academic'], ['general', 'General Training']], T.type, v => { T.type = v; touch(); }), h('span.grow', status),
    h('button.btn', { type: 'button', onclick: async () => { const b = await dialog('Try as a student', h('p', 'This opens the real exam screen with the clock. Nothing is stored.'), [['Cancel', false], ...['listening', 'reading', 'writing'].map(s => [cap(s), s, ''])]); if (!b) return; await saveNow(); if (!T.id) return toast('Give the test a name first.', true); try { const r = await api('POST', '/api/admin/preview/' + T.id, { section: b }); open('exam.html?id=' + encodeURIComponent(r.id), '_blank'); } catch (e) { toast(e.message, true); } } }, 'Try as a student')), h('div.ed', left, right));
  draw(); preview(); setStatus(); if (id === 'new') title.focus();
  return close;
}
