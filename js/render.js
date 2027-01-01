'use strict';
/* Draws a part's questions. Used in the exam and in the teacher's live preview.
   ctx: { get(q), set(q, value), focus(q) } */
function QuestionView(content, ctx) {
  const groups = new Map();       // gid -> { g, bank, zones: Map(q -> element) }
  let picked = null;              // option chosen by click, waiting for a gap: { gid, k }
  const text = html => { const d = document.createElement('span'); d.innerHTML = cleanHtml(html); return d; };
  const range = (a, b) => a === b ? `Question ${a}` : `Questions ${a}–${b}`;

  function input(q) {
    return h('input.gapin', { type: 'text', 'data-q': q, placeholder: q, 'aria-label': `Answer ${q}`, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: false, 'data-gramm': 'false', maxlength: 120, value: ctx.get(q) || '',
      oninput: e => ctx.set(q, e.target.value), onfocus: () => ctx.focus(q) });
  }
  function zone(gid, q, wide) {
    const z = h('span.zone.nohl', { class: wide ? 'wide' : '', 'data-q': q, tabindex: 0, role: 'button',
      onclick: () => { ctx.focus(q); if (picked && picked.gid === gid) place(gid, q, picked.k); else if (ctx.get(q)) { const k = ctx.get(q); place(gid, q, ''); pick(gid, k); } },
      onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); z.click(); } if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.get(q)) { e.preventDefault(); place(gid, q, ''); } },
      onfocus: () => ctx.focus(q),
      ondragover: e => { if (drag && drag.gid === gid) { e.preventDefault(); z.classList.add('over'); } },
      ondragleave: () => z.classList.remove('over'),
      ondrop: e => { e.preventDefault(); z.classList.remove('over'); if (drag && drag.gid === gid) { const d = drag; if (d.from && d.from !== q) { const old = ctx.get(q); ctx.set(d.from, old || ''); } place(gid, q, d.k); ctx.focus(q); } },
      ondragstart: e => { const k = ctx.get(q); if (!k) return e.preventDefault(); drag = { gid, k, from: q }; e.dataTransfer.setData('text/plain', k); e.dataTransfer.effectAllowed = 'move'; },
      ondragend: () => { drag = null; } });
    groups.get(gid).zones.set(q, z);
    return z;
  }
  let drag = null;
  function pick(gid, k) { picked = k ? { gid, k } : null; refresh(gid); }
  function place(gid, q, k) {
    const G = groups.get(gid);
    if (k && !G.g.reuse) for (const oq of G.zones.keys()) if (oq !== q && ctx.get(oq) === k) ctx.set(oq, '');
    ctx.set(q, k); picked = null; refresh(gid);
  }
  function refresh(gid) {
    const G = groups.get(gid), used = new Set();
    for (const [q, z] of G.zones) {
      const k = ctx.get(q), o = k && G.g.options.find(o => o.k === k);
      z.textContent = ''; z.classList.toggle('full', !!o); z.draggable = !!o;
      if (o) { used.add(k); z.append(h('b', G.g.type === 'headings' ? '' : o.k + ' '), text(o.t)); z.setAttribute('aria-label', `Question ${q}: ${o.k}`); }
      else { z.append(h('b', String(q))); z.setAttribute('aria-label', `Question ${q}, empty`); }
    }
    if (G.bank) $$('.chip', G.bank).forEach(c => { c.classList.toggle('used', !G.g.reuse && used.has(c.dataset.k)); c.classList.toggle('picked', !!picked && picked.gid === gid && picked.k === c.dataset.k); });
  }
  function bank(gid, label) {
    const G = groups.get(gid);
    return G.bank = h('div.bank.nohl', { ondragover: e => { if (drag && drag.gid === gid && drag.from) e.preventDefault(); }, ondrop: e => { e.preventDefault(); if (drag && drag.from) place(gid, drag.from, ''); } },
      label && h('div.bank-title', label),
      G.g.options.map(o => h('button.chip', { type: 'button', draggable: 'true', 'data-k': o.k,
        onclick: () => pick(gid, picked && picked.gid === gid && picked.k === o.k ? '' : o.k),
        ondragstart: e => { drag = { gid, k: o.k }; e.dataTransfer.setData('text/plain', o.k); e.dataTransfer.effectAllowed = 'move'; },
        ondragend: () => { drag = null; } }, G.g.type !== 'headings' && h('b', o.k + ' '), text(o.t))));
  }
  function radios(it, options, letters) {
    return h('div.opts', { role: 'radiogroup' }, options.map(o => h('label.opt',
      h('input', { type: 'radio', name: 'q' + it.q, 'data-q': it.q, value: o.k, checked: ctx.get(it.q) === o.k, onchange: () => ctx.set(it.q, o.k), onfocus: () => ctx.focus(it.q) }),
      letters && h('b.k', o.k), h('span', text(o.t)))));
  }
  function qnum(it) { return h('span.qn.nohl', { 'data-qn': it.q }, it.to ? `${it.q}–${it.to}` : it.q); }

  function group(g) {
    groups.set(g.gid, { g, bank: null, zones: new Map() });
    const box = h('section.group', { 'data-gid': g.gid });
    box.append(h('h3.gh', range(g.from, g.to)));
    if (g.instructions) box.append(h('div.ins', { html: g.instructions }));
    if (g.title) box.append(h('h4.gt', { class: g.titleCenter ? 'center' : '' }, g.title));
    if (g.image) box.append(h('img.gimg', { src: '/media/' + g.image, alt: 'Picture for these questions' }));
    if (g.type === 'gap') {
      const body = h('div.gapbody', { html: g.html });
      $$('span.gap', body).forEach(s => { const q = Number(s.dataset.q); s.replaceWith(g.options.length ? zone(g.gid, q) : input(q)); });
      box.append(body);
      if (g.options.length) box.append(bank(g.gid));
    } else if (g.type === 'mcq') {
      g.items.forEach(it => box.append(h('div.q', { 'data-qbox': it.q }, qnum(it), h('div.qb', h('div.qt', text(it.text)), radios(it, it.options, true)))));
    } else if (g.type === 'multi') {
      g.items.forEach(it => {
        const sel = () => [].concat(ctx.get(it.q) || []);
        const boxes = it.options.map(o => h('input', { type: 'checkbox', 'data-q': it.q, value: o.k, checked: sel().includes(o.k), onfocus: () => ctx.focus(it.q),
          onchange: e => { let v = sel().filter(x => x !== o.k); if (e.target.checked) { if (v.length >= it.pick) { e.target.checked = false; return; } v.push(o.k); } ctx.set(it.q, v.sort()); } }));
        box.append(h('div.q', { 'data-qbox': it.q }, qnum(it), h('div.qb', h('div.qt', text(it.text)), h('div.opts', it.options.map((o, i) => h('label.opt', boxes[i], h('b.k', o.k), h('span', text(o.t))))))));
      });
    } else if (g.type === 'tfng' || g.type === 'ynng') {
      g.items.forEach(it => box.append(h('div.q', { 'data-qbox': it.q }, qnum(it), h('div.qb', h('div.qt', text(it.text)), radios(it, g.options, false)))));
    } else if (g.type === 'match' && g.display === 'grid') {
      if (g.options.some(o => o.t)) box.append(h('div.optlist', g.options.map(o => h('div', h('b', o.k), ' ', text(o.t)))));
      box.append(h('div.gridwrap', h('table.grid', h('thead', h('tr', h('td'), g.options.map(o => h('th', o.k)))), h('tbody', g.items.map(it => h('tr', { 'data-qbox': it.q }, h('td', qnum(it), ' ', text(it.text)),
        g.options.map(o => h('td.c', h('label', h('input', { type: 'radio', name: 'q' + it.q, 'data-q': it.q, value: o.k, 'aria-label': `Question ${it.q}, ${o.k}`, checked: ctx.get(it.q) === o.k, onchange: () => ctx.set(it.q, o.k), onfocus: () => ctx.focus(it.q) }))))))))));
    } else if (g.type === 'match') {
      const list = h('div.mlist', g.items.map(it => h('div.mrow', { 'data-qbox': it.q }, h('span.mt', text(it.text)), zone(g.gid, it.q))));
      box.append(h('div.mwrap', list, bank(g.gid)));
    } else if (g.type === 'headings') {
      const out = g.items.filter(it => !it.inText);
      if (out.length) box.append(h('div.mlist', out.map(it => h('div.mrow', { 'data-qbox': it.q }, h('span.mt', text(it.text)), zone(g.gid, it.q, true)))));
      box.append(bank(g.gid, 'List of headings'));
    }
    return box;
  }

  return {
    questions(part) {
      const el = h('div.questions', part.groups.map(group));
      return el;
    },
    /* Call after questions(part), because heading gaps belong to a question group. */
    passage(part) {
      const el = h('div.passage', part.title && h('h2.ptitle', { class: part.titleCenter ? 'center' : '' }, part.title), part.intro && h('p.pintro', part.intro), h('div.ptext', { html: part.html }));
      $$('.plabel', el).forEach(s => {
        const L = s.dataset.label;
        let hit = null;
        part.groups.forEach(g => { if (g.type === 'headings') g.items.forEach(it => { if (it.inText && it.label === L) hit = [g.gid, it.q]; }); });
        const host = s.closest('p,div,li') || s;
        if (hit) { const z = h('div.hslot.nohl', zone(hit[0], hit[1], true)); if (host !== s && host.closest('.ptext') !== host) host.before(z); else s.before(z); }
        s.replaceWith(h('b', L + ' '));
      });
      return el;
    },
    ready() { for (const id of groups.keys()) refresh(id); },
    goto(q, root) {
      const el = $(`.gapin[data-q="${q}"], .zone[data-q="${q}"], [data-qbox="${q}"]`, root);
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      const f = el.matches('input,.zone') ? el : $('input:checked, input, .zone', el);
      if (f) f.focus({ preventScroll: true });
    }
  };
}
