'use strict';
/* Small helpers used on every page */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, props, ...kids) {
  const m = tag.match(/^([a-z0-9]+)?(.*)$/i), el = document.createElement(m[1] || 'div');
  (m[2].match(/[.#][\w-]+/g) || []).forEach(x => x[0] === '.' ? el.classList.add(x.slice(1)) : (el.id = x.slice(1)));
  if (props && (typeof props !== 'object' || props.nodeType || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'src' && String(v).startsWith('/media/')) mediaUrl(v.slice(7)).then(u => { el.src = u; }).catch(() => { el.alt = 'This picture could not be loaded.'; });
    else if (k === 'html') el.innerHTML = cleanHtml(v);
    else if (k === 'class') v.split(' ').filter(Boolean).forEach(c => el.classList.add(c));
    else if (k === 'style') el.style.cssText = v;
    else if (['value', 'checked', 'disabled', 'selected', 'readOnly', 'spellcheck'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  kids.flat(Infinity).forEach(k => k != null && k !== false && el.append(k.nodeType ? k : document.createTextNode(k)));
  return el;
}
/* like append/replaceChildren, but skips null and false and accepts nested lists */
const put = (el, ...kids) => { kids.flat(Infinity).forEach(k => k != null && k !== false && el.append(k)); };
const fill = (el, ...kids) => { el.replaceChildren(); put(el, ...kids); };
class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
let api = async () => {}; // set in cloud.js
/* Keeps only simple formatting. Used on everything pasted from Word or stored in a test. */
const OK_TAGS = new Set('P BR B STRONG I EM U SUB SUP H2 H3 H4 UL OL LI TABLE THEAD TBODY TR TD TH IMG SPAN DIV BLOCKQUOTE HR'.split(' '));
function cleanHtml(html) {
  const doc = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
  const walk = node => {
    for (const c of [...node.childNodes]) {
      if (c.nodeType === 8) { c.remove(); continue; }
      if (c.nodeType !== 1) continue;
      if (/^(SCRIPT|STYLE|HEAD|META|LINK|TITLE|IFRAME|OBJECT|SVG|MATH|TEMPLATE|XML|O:P)$/i.test(c.tagName)) { c.remove(); continue; }
      walk(c);
      if (c.tagName === 'H1') { const x = doc.createElement('h2'); x.append(...c.childNodes); c.replaceWith(x); continue; }
      const st = (c.getAttribute('style') || '');
      const cls = c.className, q = c.getAttribute('data-q'), lb = c.getAttribute('data-label'), src = c.getAttribute('src') || '';
      const cs = c.getAttribute('colspan'), rs = c.getAttribute('rowspan');
      const bold = c.tagName === 'SPAN' && /font-weight:\s*(bold|[6-9]00)/i.test(st), ital = c.tagName === 'SPAN' && /font-style:\s*italic/i.test(st), center = /text-align:\s*center/i.test(st) || c.getAttribute('align') === 'center' || (/(^|\s)center(\s|$)/.test(cls) && !/text-align/i.test(st));
      for (const a of [...c.attributes]) c.removeAttribute(a.name);
      if (!OK_TAGS.has(c.tagName)) { c.replaceWith(...c.childNodes); continue; }
      if (c.tagName === 'SPAN') {
        if (cls === 'gap' && /^\d+$/.test(q)) { c.className = 'gap'; c.setAttribute('data-q', q); }
        else if (cls === 'plabel' && /^[A-Z]$/.test(lb)) { c.className = 'plabel'; c.setAttribute('data-label', lb); }
        else if (bold || ital) { const x = doc.createElement(bold ? 'b' : 'i'); x.append(...c.childNodes); c.replaceWith(x); }
        else c.replaceWith(...c.childNodes);
      } else if (c.tagName === 'IMG') { if (/^\/media\/[a-f0-9]+\.[a-z0-9]+$/.test(src)) { c.setAttribute('src', src); c.setAttribute('alt', ''); } else c.remove(); }
      else if (/^T[DH]$/.test(c.tagName)) { if (/^\d+$/.test(cs)) c.setAttribute('colspan', cs); if (/^\d+$/.test(rs)) c.setAttribute('rowspan', rs); }
      if (center && /^(P|H\d|TD|TH|DIV|LI|UL|OL|BLOCKQUOTE)$/.test(c.tagName)) c.className = 'center';
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
// Centred lines are stored as a style and shown with the "center" class
const forStorage = html => cleanHtml(html).replace(/ class="center"/g, ' style="text-align:center"');
function toast(msg, bad) {
  let t = $('#toast'); if (!t) document.body.append(t = h('div#toast', { role: 'status' }));
  t.textContent = msg; t.className = bad ? 'show bad' : 'show';
  clearTimeout(t._t); t._t = setTimeout(() => t.className = '', bad ? 6000 : 2600);
}
function dialog(title, content, buttons) {
  return new Promise(done => {
    const d = h('dialog.dlg', h('h2', title), h('div.dlg-body', content), h('div.dlg-foot', (buttons || [['OK', true]]).map(([label, val, cls]) => h('button.btn', { type: 'button', class: cls || (val ? 'primary' : ''), onclick: () => { const v = typeof val === 'function' ? val() : val; if (v === undefined) return; close(v); } }, label))));
    const close = v => { d.close(); d.remove(); done(v); };
    d.addEventListener('cancel', e => { e.preventDefault(); close(false); });
    document.body.append(d); d.showModal();
  });
}
const confirmBox = (title, text, yes = 'Yes', danger) => dialog(title, h('p', text), [['Cancel', false], [yes, true, danger ? 'danger' : 'primary']]);
const overallLabel = s => s && s.speaking && s.speaking.band != null ? 'Overall' : 'Overall, without Speaking';
/* The two lists on the Question papers page. Papers saved before the lists existed are sorted by their name. */
const PAPER_SECTIONS = [['qicu', 'QICU questions'], ['practice', 'Practice section']];
const paperSection = t => PAPER_SECTIONS.some(([k]) => k === t.section) ? t.section : /^\s*qicu/i.test(t.title || '') ? 'qicu' : 'practice';
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const bandText = b => b == null ? '–' : Number(b).toFixed(1);
const dateText = d => { if (!d) return ''; const x = new Date(d + 'T00:00'); return isNaN(x) ? d : x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
const download = (name, text, type) => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name.replace(/[^\w. -]/g, '').trim() || 'file' }); document.body.append(a); a.click(); a.remove(); };

/* A phone number in one form, however it is typed: +880 1712-345678, 1712345678 and 01712 345678 are the same. Empty if it is not a phone number. */
const phoneKey = v => {
  let d = String(v || '').replace(/[০-৯]/g, c => c.charCodeAt(0) - 0x9E6).replace(/\D/g, '').replace(/^00/, '');
  if (/^8801\d{9}$/.test(d)) d = d.slice(2); else if (/^1\d{9}$/.test(d)) d = '0' + d; // Excel drops the first 0
  return d.length >= 7 && d.length <= 15 ? d : '';
};
