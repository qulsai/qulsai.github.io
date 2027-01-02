'use strict';
/* Online edition. Does the job of the old exam server, using Firebase (sign-in + Firestore database) through its web API.
   The pages still call api('GET', '/api/...'); this file answers those calls. */
(() => {
  const CFG = window.QS_CONFIG || {}, EMU = CFG.testServer || '';
  const AUTH = (EMU || 'https://identitytoolkit.googleapis.com') + '/v1/accounts:', TOKEN = (EMU || 'https://securetoken.googleapis.com') + '/v1/token?key=' + CFG.apiKey;
  const FS = (EMU || 'https://firestore.googleapis.com') + '/v1/', ROOT = `projects/${CFG.projectId}/databases/(default)/documents`;
  const DOMAIN = 'students.qulsai.example'; // student IDs become sign-in names such as qicu001@...; no e-mail is ever sent
  const SECTIONS = ['listening', 'reading', 'writing'], CHECK = 120, SLACK = 900, GRACE = 25;
  const page = document.documentElement.dataset.page; // student | teacher | exam | result
  const fail = (code, msg) => new ApiError(msg, code);

  /* ---------- web requests ---------- */
  let offset = 0;
  const now = () => Date.now() + offset;
  const clockFrom = t => { const x = Date.parse(t); if (x) offset = x - Date.now(); };
  async function http(url, body, token, timeout = 20000) {
    let r;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) }); } catch (_) { throw fail(0, 'No internet connection.'); }
    let d = null; try { d = await r.json(); } catch (_) {}
    if (r.ok) return d;
    const e = ((Array.isArray(d) ? d[0] : d) || {}).error || {}, m = String(e.message || ''), x = fail(r.status, m || 'Something went wrong.');
    x.reason = e.status || m.split(' ')[0];
    if (r.status === 429 || x.reason === 'RESOURCE_EXHAUSTED') { x.status = 0; x.message = 'The free daily limit of Firebase has been reached. Answers stay on this computer.'; }
    if (r.status >= 500) x.status = 0;
    throw x;
  }

  /* ---------- sign-in ---------- */
  const mode = page === 'teacher' ? 'a' : 's';
  const store = m => m === 'a' ? localStorage : sessionStorage; // a student's sign-in ends with the browser tab: computers are shared
  const sess = m => { try { return JSON.parse(store(m).getItem('qs-auth-' + m)); } catch (_) { return null; } };
  const setSess = (m, s) => { try { s ? store(m).setItem('qs-auth-' + m, JSON.stringify(s)) : store(m).removeItem('qs-auth-' + m); } catch (_) {} };
  let who = mode;
  const auth = (what, body, token) => http(`${AUTH}${what}?key=${CFG.apiKey}`, { ...body, ...(token ? { idToken: token } : {}) });
  const AUTH_TEXT = { INVALID_LOGIN_CREDENTIALS: 'The sign-in details are not correct. Check them and try again.', INVALID_PASSWORD: 'The sign-in details are not correct. Check them and try again.', EMAIL_NOT_FOUND: 'The sign-in details are not correct. Check them and try again.', INVALID_EMAIL: 'The sign-in details are not correct. Check them and try again.', USER_DISABLED: 'This account is turned off.', TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many attempts. Wait a few minutes and try again.', OPERATION_NOT_ALLOWED: 'Email/Password sign-in is not turned on in Firebase yet.', WEAK_PASSWORD: 'Use a longer password.' };
  async function signIn(email, password) {
    try { const d = await auth('signInWithPassword', { email, password, returnSecureToken: true }); return { uid: d.localId, email, token: d.idToken, refresh: d.refreshToken, exp: Date.now() + (d.expiresIn - 120) * 1000 }; } catch (e) { if (e.status) { e.message = AUTH_TEXT[e.reason] || e.message; e.status = 401; } throw e; }
  }
  let refreshing = null;
  async function token(m = who) {
    const s = sess(m); if (!s) throw fail(401, m === 'a' ? 'Please sign in as teacher.' : 'You are signed out. Sign in again to continue.');
    if (Date.now() < s.exp) return s.token;
    refreshing = refreshing || http(TOKEN, { grant_type: 'refresh_token', refresh_token: s.refresh }).then(d => { const n = { ...s, token: d.id_token, refresh: d.refresh_token, exp: Date.now() + (d.expires_in - 120) * 1000 }; setSess(m, n); return n.token; }).catch(e => { if (e.status) { setSess(m, null); throw fail(401, 'You are signed out. Sign in again to continue.'); } throw e; }).finally(() => { refreshing = null; });
    return refreshing;
  }

  /* ---------- database ---------- */
  class Stamp { constructor(ms) { this.ms = ms; } }
  const enc = v => v == null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : v instanceof Stamp ? { timestampValue: new Date(v.ms).toISOString() } : v instanceof Uint8Array ? { bytesValue: b64(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: fields(v) } };
  const fields = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, enc(v)]));
  const dec = v => 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? Number(v.doubleValue) : 'booleanValue' in v ? v.booleanValue : 'timestampValue' in v ? Date.parse(v.timestampValue) : 'arrayValue' in v ? (v.arrayValue.values || []).map(dec) : 'mapValue' in v ? obj(v.mapValue.fields) : 'bytesValue' in v ? v.bytesValue : null;
  const obj = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, dec(v)]));
  function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const doc = d => ({ ...obj(d.fields), _id: d.name.split('/').pop(), _path: d.name.slice(ROOT.length + 1) });
  async function call(what, body, parent = '', timeout) {
    try { return await http(`${FS}${ROOT}${parent && '/' + parent}:${what}`, body, await token(), timeout); } catch (e) { if (e.status === 403) e.message = 'You do not have access to this.'; throw e; }
  }
  async function getMany(paths, timeout) {
    if (!paths.length) return [];
    const r = await call('batchGet', { documents: paths.map(p => `${ROOT}/${p}`) }, '', timeout), out = {};
    for (const x of r) { if (x.readTime) clockFrom(x.readTime); if (x.found) out[x.found.name.slice(ROOT.length + 1)] = doc(x.found); }
    return paths.map(p => out[p] || null);
  }
  const get = async p => (await getMany([p]))[0];
  async function query(parent, coll, { where = [], order, limit, select } = {}) {
    const f = where.map(([k, op, v]) => ({ fieldFilter: { field: { fieldPath: k }, op, value: enc(v) } }));
    const r = await call('runQuery', { structuredQuery: { from: [{ collectionId: coll }], ...(f.length ? { where: f.length > 1 ? { compositeFilter: { op: 'AND', filters: f } } : f[0] } : {}), ...(order ? { orderBy: [{ field: { fieldPath: order[0] }, direction: order[1] || 'ASCENDING' }] } : {}), ...(limit ? { limit } : {}), ...(select ? { select: { fields: select.map(fieldPath => ({ fieldPath })) } } : {}) } }, parent, 40000);
    for (const x of r) if (x.readTime) clockFrom(x.readTime);
    return r.filter(x => x.document).map(x => doc(x.document));
  }
  /* write: { path, data, mask: true to change only these fields, stamp: [fields set to the server's time], exists } or { del: path } */
  async function commit(writes, timeout) {
    const w = writes.map(x => x.del ? { delete: `${ROOT}/${x.del}` } : { update: { name: `${ROOT}/${x.path}`, fields: fields(x.data) }, ...(x.mask ? { updateMask: { fieldPaths: Object.keys(x.data).filter(k => x.data[k] !== undefined) } } : {}), ...(x.stamp ? { updateTransforms: x.stamp.map(fieldPath => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })) } : {}), ...(x.exists != null ? { currentDocument: { exists: x.exists } } : {}) });
    let r;
    for (let i = 0; i < w.length; i += 200) { r = await call('commit', { writes: w.slice(i, i + 200) }, '', timeout); clockFrom(r.commitTime); }
    return r;
  }

  /* ---------- pictures and audio: kept in the database in pieces, and remembered by the browser ---------- */
  const PIECE = 700000, urls = new Map();
  async function mediaBlob(name, onp) {
    const key = 'https://media.local/' + name;
    let c = null; try { c = await caches.open('qs-media'); const hit = await c.match(key); if (hit) { onp && onp(1); return await hit.blob(); } } catch (_) {}
    const m = await get('media/' + name); if (!m) throw fail(404, 'A file is missing from this test.');
    const parts = [];
    for (let i = 0; i < m.pieces; i++) { const p = await get(`media/${name}/p/${i}`); if (!p) throw fail(404, 'A file is missing from this test.'); parts.push(unb64(p.d)); onp && onp((i + 1) / m.pieces); }
    const blob = new Blob(parts, { type: m.type }); if (blob.size !== m.size) throw fail(0, 'The file did not arrive completely.');
    try { if (c) await c.put(key, new Response(blob)); } catch (_) {}
    return blob;
  }
  window.mediaUrl = (name, onp) => { if (name.startsWith('data:')) return Promise.resolve(name); if (!urls.has(name)) urls.set(name, mediaBlob(name, onp).then(b => URL.createObjectURL(b)).catch(e => { urls.delete(name); throw e; })); return urls.get(name); };
  const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
  async function storeMedia(blob, ext, onp) {
    const buf = new Uint8Array(await blob.arrayBuffer()), h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 24), name = `${h}.${ext}`;
    if (await get('media/' + name)) return name;
    const n = Math.ceil(buf.length / PIECE);
    for (let i = 0; i < n; i++) { await commit([{ path: `media/${name}/p/${i}`, data: { d: buf.slice(i * PIECE, (i + 1) * PIECE) } }], 180000); onp && onp((i + 1) / n); }
    await commit([{ path: 'media/' + name, data: { type: TYPES[ext], size: buf.length, pieces: n, at: Math.round(now()) } }]); // last, so a broken upload is never used
    return name;
  }
  /* Speech does not need a big file. Smaller audio loads faster for students and stays inside Firebase's free 10 GB a month. */
  async function shrinkAudio(file, onp) {
    if (!window.lamejs) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/lamejs.js'; s.onload = ok; s.onerror = () => no(fail(0, 'No internet connection.')); document.head.append(s); });
    const rate = 22050, ctx = new OfflineAudioContext(1, 1, rate);
    let b; try { b = await ctx.decodeAudioData(await file.arrayBuffer()); } catch (_) { throw fail(400, 'This browser cannot read that audio file. Save it as MP3 and try again.'); }
    const a = b.getChannelData(0), c = b.numberOfChannels > 1 ? b.getChannelData(1) : null, e = new lamejs.Mp3Encoder(1, rate, 32), out = [], step = 1152 * 40;
    for (let i = 0; i < a.length; i += step) {
      const n = Math.min(step, a.length - i), s = new Int16Array(n);
      for (let k = 0; k < n; k++) { const v = c ? (a[i + k] + c[i + k]) / 2 : a[i + k]; s[k] = Math.max(-1, Math.min(1, v)) * 32767; }
      const m = e.encodeBuffer(s); if (m.length) out.push(new Uint8Array(m));
      if (i / step % 10 === 0) { onp && onp(i / a.length); await new Promise(r => setTimeout(r)); }
    }
    const end = e.flush(); if (end.length) out.push(new Uint8Array(end));
    return { blob: new Blob(out, { type: 'audio/mpeg' }), dur: b.duration };
  }
  async function shrinkImage(file) {
    if (file.size < 600000) return file;
    const b = await createImageBitmap(file), k = Math.min(1, 1600 / b.width), c = h('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) }), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
    return new Promise(ok => c.toBlob(ok, 'image/jpeg', .88));
  }
  window.cloudUpload = async (file, onp) => {
    const ext = file.name.split('.').pop().toLowerCase(); if (!TYPES[ext]) throw fail(400, 'Use an MP3, M4A, OGG or WAV audio file, or a PNG or JPG picture.');
    if (TYPES[ext].startsWith('image')) { const b = await shrinkImage(file); return { name: await storeMedia(b, b === file ? ext : 'jpg') }; }
    const { blob, dur } = await shrinkAudio(file, p => onp && onp('Making the file smaller', p));
    return { name: await storeMedia(blob, 'mp3', p => onp && onp('Uploading', p)), dur };
  };

  /* ---------- papers ---------- */
  const audioList = t => t.listening.audioMode === 'parts' ? t.listening.parts.map((p, i) => ({ part: i, media: p.audio, dur: p.audioDur || 0 })).filter(a => a.media) : t.listening.audio ? [{ part: 0, media: t.listening.audio, dur: t.listening.audioDur || 0 }] : [];
  const audioSec = t => Math.ceil(audioList(t).reduce((n, a) => n + a.dur, 0));
  const compiled = new WeakMap();
  const comp = t => { if (!compiled.has(t)) compiled.set(t, { listening: Engine.compileSection(t.listening, 'listening'), reading: Engine.compileSection(t.reading, 'reading') }); return compiled.get(t); };
  const limitsOf = t => ({ listening: audioList(t).length ? audioSec(t) + CHECK + SLACK : (t.listening.minutes || 32) * 60, reading: (t.reading.minutes || 60) * 60, writing: (t.writing.minutes || 60) * 60 });
  function infoOf(t) { const c = comp(t), au = audioList(t); return { type: t.type, listening: { questions: c.listening.total, parts: t.listening.parts.length, audio: au, minutes: au.length ? Math.round(audioSec(t) / 60) : t.listening.minutes || 32 }, reading: { questions: c.reading.total, parts: t.reading.parts.length, minutes: t.reading.minutes || 60 }, writing: { parts: t.writing.parts.length, minutes: t.writing.minutes || 60 } }; }
  /* What a student may see: questions only, never the key. */
  function contentOf(t, sec) { return sec === 'writing' ? { parts: t.writing.parts.map(p => ({ title: p.title || '', html: p.html || '', image: p.image || '', minWords: p.minWords || 0, time: p.time || 0 })) } : { parts: comp(t)[sec].parts, total: comp(t)[sec].total }; }

  /* ---------- a student's work ---------- */
  const J = s => { try { return JSON.parse(s || '{}'); } catch (_) { return {}; } };
  const workOf = d => d && { ...d, answers: J(d.answers), ui: J(d.ui), events: d.events || [] };
  function deadline(w, hasAudio) {
    const extra = (w.extraSec || 0) * 1000;
    if (w.sec === 'listening' && hasAudio && w.audioEnd != null && !w.fixed) return w.startedAt + (w.audioEnd + CHECK) * 1000 + extra;
    return w.startedAt + w.limitSec * 1000; // limitSec already includes extra time
  }
  const closed = (w, au) => !!w && (w.submitted || now() > deadline(w, au) + GRACE * 1000);

  let AT = null; // the open attempt: { id, eid, uid, exam, info, content, works, preview, events }
  const wpath = (sec, a = AT) => `${a.practice ? 'practice/' + a.practice : 'exams/' + a.eid}/work/${a.uid}_${sec}`;
  const hasAudio = () => AT.info.listening.audio.length > 0;
  const savePreview = () => { try { sessionStorage.setItem(AT.id, JSON.stringify(AT)); } catch (_) {} };
  const activeSec = () => AT.exam.sections.find(s => AT.works[s] && !closed(AT.works[s], hasAudio())) || null;
  const nextSec = () => AT.exam.sections.find(s => !closed(AT.works[s], hasAudio())) || null;
  const isOpen = e => e.open || (e.openAt && now() >= e.openAt);
  async function me() { const s = sess('s'); if (!s) throw fail(401, 'You are signed out. Sign in again to continue.'); if (me.c && me.c._id === s.uid) return me.c; const d = await get('students/' + s.uid); if (!d || d.inactive) throw fail(401, 'This account is not active. Ask your teacher.'); return (me.c = d); }
  async function openAttempt(id) {
    if (id.startsWith('preview~')) { who = 'a'; let p = null; try { p = JSON.parse(sessionStorage.getItem(id) || localStorage.getItem(id)); localStorage.removeItem(id); } catch (_) {} if (!p) throw fail(404, 'This preview has ended. Start it again from the question paper.'); AT = p; savePreview(); return; }
    if (id.startsWith('practice~')) return openPractice(id);
    const eid = id.split('~')[0], st = await me();
    const [exam, ...w] = await getMany([`exams/${eid}`, ...SECTIONS.map(s => `exams/${eid}/work/${st._id}_${s}`)]);
    if (!exam || (exam.batch !== '*' && exam.batch !== st.batch)) throw fail(404, 'Exam not found.');
    if (!isOpen(exam) && !w.some(Boolean)) throw fail(403, 'This exam is not open. Ask your teacher.');
    const same = AT && AT.id === id ? AT : {};
    AT = { id, eid, uid: st._id, sid: st.sid, name: st.name, exam, works: Object.fromEntries(SECTIONS.map((s, i) => [s, workOf(w[i])])), info: same.info, content: same.content || {}, events: same.events || [], polled: Date.now() };
    AT.info = AT.info || J((await get(`exams/${eid}/papers/info`)).json);
  }
  /* ---------- practice tests: a student starts them alone, as often as they like ---------- */
  const progressPath = (u, tid) => `students/${u}/practice/${tid}`;
  async function openPractice(id) {
    const tid = id.split('~')[1], st = await me(), [pt, pr, ...w] = await getMany([`practice/${tid}`, progressPath(st._id, tid), ...SECTIONS.map(s => `practice/${tid}/work/${st._id}_${s}`)]);
    if (!pt || !pr) throw fail(404, 'This practice test is not available any more.');
    const same = AT && AT.id === id ? AT : {}, sections = pr.cur.split(',').filter(s => pt.sections.includes(s));
    AT = { id, practice: tid, uid: st._id, sid: st.sid, name: st.name, progress: pr, exam: { title: pt.title, sections, limits: pt.limits, earlySubmit: true, expected: 0 }, works: Object.fromEntries(SECTIONS.map((s, i) => [s, workOf(w[i])])), info: J(pt.info), type: pt.type, content: same.content || {}, events: same.events || [], polled: Date.now() };
    for (const s of sections) { const x = AT.works[s]; if (x && !x.submitted && closed(x, hasAudio())) await shut(s); } // the time ended while the page was closed
  }
  async function shut(sec, more = {}) { const w = AT.works[sec]; try { await commit([{ path: wpath(sec), mask: true, exists: true, stamp: ['savedAt', 'submittedAt'], data: { submitted: true, auto: true, ...more } }]); } catch (e) { if (!e.status) throw e; } w.submitted = true; }
  /* Marks the finished practice sections. The database gives the answer key only after a section has been handed in. */
  async function practiceResult() {
    const a = AT, au = hasAudio(), secs = SECTIONS.filter(s => a.works[s] && closed(a.works[s], au)); if (!secs.length) throw fail(404, 'Finish a section first to see the result.');
    const auto = secs.filter(s => s !== 'writing'), got = (await getMany([...secs.map(s => `practice/${a.practice}/papers/${s}`), ...auto.map(s => `practice/${a.practice}/keys/${s}`)])).map(d => d && J(d.json));
    if (got.some(x => !x)) throw fail(410, 'This practice test is not available any more.');
    const c = {}, t = { title: a.exam.title, type: a.type, listening: { audioMode: 'full', audio: au ? 'x' : '', audioDur: 0 }, writing: { parts: secs.includes('writing') ? got[secs.indexOf('writing')].parts : [] } };
    auto.forEach((s, i) => { c[s] = { key: got[secs.length + i], parts: got[secs.indexOf(s)].parts }; }); compiled.set(t, c);
    const L = { work: new Map(secs.map(s => [`${a.uid}_${s}`, { ...a.works[s], uid: a.uid, sid: a.sid, name: a.name }])), marks: new Map() };
    const last = new Date(Math.max(...secs.map(s => a.works[s].startedAt))), day = new Date(last - last.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    return { ...resultOf({ _id: 'practice', title: a.exam.title, date: day, sections: secs }, t, L, a.uid), practice: true };
  }
  /* When everything chosen is finished, the scores are remembered for the student's own page. */
  async function settle() {
    const a = AT, r = await practiceResult(), done = J(a.progress.done);
    for (const s of a.exam.sections) done[s] = { at: a.works[s].startedAt, ...(s === 'writing' ? { words: r.writing.reduce((n, w) => n + Engine.words(w.answer), 0) } : r.scores[s]) };
    const d = { cur: a.progress.cur, open: false, done: JSON.stringify(done), at: Math.round(now()) }; await commit([{ path: progressPath(a.uid, a.practice), data: d }]); a.progress = d;
  }
  async function view() {
    const act = activeSec(), a = AT, w = a.works[act];
    if (a.practice && a.progress.open && a.exam.sections.every(s => closed(a.works[s], hasAudio()))) await settle().catch(() => {}); // tried again when the student opens the result
    if (act && !a.preview && !a.content[act]) { const d = await get(`${a.practice ? 'practice/' + a.practice : 'exams/' + a.eid}/papers/${act}`); if (!d) throw fail(410, 'The question paper for this exam was deleted.'); a.content[act] = J(d.json); }
    const v = { id: a.id, now: now(), title: a.exam.title, candidate: { id: a.sid, name: a.name }, type: a.info.type, preview: !!a.preview, practice: !!a.practice, order: a.exam.sections, active: act, next: nextSec(), finished: a.exam.sections.every(s => closed(a.works[s], hasAudio())), earlySubmit: !!a.exam.earlySubmit || !!a.preview, message: null, academy: site().academy, saveEvery: a.preview ? 3 : a.practice ? 90 : Math.max(30, Math.round((a.exam.expected || 0) * .75)), status: Object.fromEntries(a.exam.sections.map(s => [s, { started: !!a.works[s], submitted: closed(a.works[s], hasAudio()) }])), info: a.info };
    if (act) { v.section = { name: act, rev: w.rev, answers: w.answers, ui: w.ui, deadline: deadline(w, hasAudio()), audioEnded: w.audioEnd != null, extraSec: w.extraSec || 0, startedAt: w.startedAt }; v.content = a.content[act]; v.message = w.message ? J(w.message) : null; }
    return v;
  }
  const pulse = () => { const s = activeSec(), w = AT.works[s]; return { now: now(), active: s, deadline: s ? deadline(w, hasAudio()) : null, extraSec: s ? w.extraSec || 0 : 0, message: s && w.message ? J(w.message) : null, finished: false }; };
  async function reload(sec) { const w = workOf(await get(wpath(sec))); AT.polled = Date.now(); if (!w) throw fail(404, 'Your teacher reset this exam.'); AT.works[sec] = w; return w; }
  async function start(sec) {
    if (nextSec() !== sec || AT.works[sec]) return;
    const t = Math.round(now());
    if (AT.preview) { AT.works[sec] = { sec, startedAt: t, limitSec: AT.exam.limits[sec], extraSec: 0, submitted: false, rev: 0, answers: {}, ui: {}, events: [], audioEnd: null }; return savePreview(); }
    try { await commit([{ path: wpath(sec), exists: false, stamp: ['startedAt', 'savedAt'], data: { sec, uid: AT.uid, sid: AT.sid, name: AT.name, limitSec: AT.exam.limits[sec], extraSec: 0, submitted: false, auto: false, rev: 0, answers: '{}', ui: '{}', events: [], left: 0, audioEnd: null } }]); } catch (e) { if (e.status === 403) throw fail(403, 'This exam is closed. Ask your teacher.'); if (e.status !== 409) throw e; }
    await reload(sec);
  }
  async function put(sec, b, more = {}) {
    const w = AT.works[sec]; if (!w) throw fail(409, 'This section has not started.');
    AT.events.push(...(b.events || [])); if (AT.events.length > 300) AT.events.length = 300;
    const answers = JSON.stringify(b.answers || {}), ui = JSON.stringify(b.ui || {}), rev = Math.max(Number(b.rev) || 0, w.rev + (more.submitted ? 1 : 0));
    if (closed(w, hasAudio())) return late(sec, w, rev, answers);
    if (AT.preview) { Object.assign(w, { answers: b.answers, ui: b.ui, rev }, more); savePreview(); return true; }
    const evs = w.events.concat(AT.events).slice(0, 400), sent = AT.events.length;
    const data = { answers, ui: ui.length > 200000 ? undefined : ui, rev, events: evs, left: evs.filter(e => e.type === 'left window').length, ...more };
    if (rev < w.rev) return true; // an older copy never replaces a newer one
    try { await commit([{ path: wpath(sec), mask: true, exists: true, stamp: ['savedAt', ...(more.submitted ? ['submittedAt'] : [])], data }]); } catch (e) {
      if (e.status !== 403 && e.status !== 404) throw e;
      const n = await reload(sec); if (closed(n, hasAudio())) return late(sec, n, rev, answers);
      if (n.rev > rev) { if (more.submitted) return put(sec, { ...b, rev: n.rev + 1 }, more); return true; } throw e;
    }
    AT.events.splice(0, sent); Object.assign(w, { answers: b.answers || {}, ui: b.ui || {}, rev, events: evs }, more);
    return true;
  }
  /* Work that arrives after closing time is kept apart for the teacher to accept. */
  async function late(sec, w, rev, answers) {
    if (AT.practice) { if (!w.submitted) await shut(sec, rev > w.rev ? { answers, rev } : {}); return false; }
    if (!AT.preview && rev > w.rev && !(w.submitted && !w.auto) && answers !== JSON.stringify(w.answers)) try { await commit([{ path: `exams/${AT.eid}/late/${AT.uid}_${sec}`, exists: false, stamp: ['at'], data: { uid: AT.uid, sec, answers } }]); } catch (e) { if (!e.status) throw e; }
    w.submitted = true; return false;
  }

  /* ---------- name and motto, readable before sign-in ---------- */
  const site = () => Object.assign({ academy: "Qul'Sai IELTS Academy", motto: 'Home Till Fly', logo: '' }, (() => { try { return JSON.parse(localStorage.getItem('qs-site')); } catch (_) { return null; } })());
  async function loadSite() {
    try { const r = await fetch(`${FS}${ROOT}/public/site?key=${CFG.apiKey}`, { signal: AbortSignal.timeout(6000) }); if (r.ok) { const d = obj((await r.json()).fields); localStorage.setItem('qs-site', JSON.stringify({ academy: d.academy, motto: d.motto, logo: d.logo || '' })); } } catch (_) {}
    return site();
  }

  /* ================= teacher ================= */
  let DB = null; // everything small is loaded once, then kept up to date here: this saves the free daily reads
  async function load(force) {
    if (DB && !force) return DB;
    const [practice, students, tests, exams] = await Promise.all([query('', 'practice', { select: ['srcAt'] }), query('', 'students'), query('', 'tests', { select: ['title', 'type', 'section', 'updatedAt', 'sum'] }), query('', 'exams')]);
    return (DB = { students: students.sort((a, b) => a.sid.localeCompare(b.sid)), tests: new Map(tests.map(t => [t._id, { id: t._id, title: t.title, type: t.type, section: paperSection(t), updatedAt: t.updatedAt, sum: J(t.sum), full: null }])), exams: exams.sort((a, b) => a.createdAt - b.createdAt), live: new Map(), practice: new Map(practice.map(x => [x._id, x.srcAt])) });
  }
  const uid = p => p + [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(16).padStart(2, '0')).join('');
  const str = (s, n = 300) => String(s == null ? '' : s).slice(0, n);
  const mail = sid => `${sid}@${DOMAIN}`;
  const findExam = id => { const e = DB.exams.find(x => x._id === id); if (!e) throw fail(404, 'Exam not found.'); return e; };
  async function fullTest(id) { const t = DB.tests.get(id); if (!t) throw fail(404, 'The question paper was deleted.'); if (!t.full) { const d = await get('tests/' + id); if (!d) throw fail(404, 'Test not found.'); t.full = { ...J(d.json), id }; } t.full.section = t.section; return t.full; }
  const inBatch = e => DB.students.filter(s => !s.inactive && (e.batch === '*' || s.batch === e.batch));
  const mediaName = s => /^[a-f0-9]{16,64}\.[a-z0-9]{2,5}$/.test(String(s || '')) ? s : '';
  function cleanTest(t) {
    const grp = g => ({ type: Engine.TYPES[g.type] ? g.type : 'gap', title: str(g.title), titleCenter: !!g.titleCenter, instructions: str(g.instructions, 5000), image: mediaName(g.image), html: str(g.html, 4e5), text: str(g.text, 4e5), options: str(g.options, 2e4), reuse: !!g.reuse, display: g.display === 'grid' ? 'grid' : 'drag' });
    const parts = (s, x) => ((s && s.parts) || []).slice(0, 10).map(p => ({ title: str(p.title), titleCenter: !!p.titleCenter, intro: str(p.intro, 2000), groups: (p.groups || []).slice(0, 30).map(grp), ...x(p) })), mins = (v, d) => Math.min(300, Math.max(1, Number(v) || d)), L = t.listening || {}, R = t.reading || {}, W = t.writing || {};
    return { title: str(t.title, 120) || 'Untitled test', section: paperSection(t), type: t.type === 'general' ? 'general' : 'academic', listening: { audioMode: L.audioMode === 'parts' ? 'parts' : 'full', audio: mediaName(L.audio), audioDur: Number(L.audioDur) || 0, minutes: mins(L.minutes, 32), parts: parts(L, p => ({ audio: mediaName(p.audio), audioDur: Number(p.audioDur) || 0 })) }, reading: { minutes: mins(R.minutes, 60), parts: parts(R, p => ({ html: str(p.html, 4e5) })) }, writing: { minutes: mins(W.minutes, 60), parts: (W.parts || []).slice(0, 4).map(p => ({ title: str(p.title), html: str(p.html, 4e5), image: mediaName(p.image), minWords: Number(p.minWords) || 0, time: Number(p.time) || 0 })) } };
  }
  function mediaOf(t) { const o = new Set([t.listening.audio]); for (const s of [t.listening, t.reading]) for (const p of s.parts) { o.add(p.audio); p.groups.forEach(g => o.add(g.image)); } t.writing.parts.forEach(p => o.add(p.image)); return [...o].filter(Boolean); }
  async function saveTest(b) {
    const old = b.id && DB.tests.get(b.id), id = old ? old.id : uid('t'), full = { ...cleanTest(b), id }, c = comp(full), json = JSON.stringify(full);
    if (new Blob([json]).size > 980000) throw fail(400, 'This question paper is too long to store. Make the texts shorter.');
    const sum = { listening: c.listening.total, reading: c.reading.total, writing: full.writing.parts.length, audio: audioList(full).length, problems: c.listening.problems.length + c.reading.problems.length }, updatedAt = Math.round(now());
    await commit([{ path: 'tests/' + id, data: { title: full.title, type: full.type, section: full.section, updatedAt, sum: JSON.stringify(sum), json } }]);
    DB.tests.set(id, { id, title: full.title, type: full.type, section: full.section, updatedAt, sum, full });
    for (const e of DB.exams.filter(e => e.testId === id)) { if (e.open || e.openAt) await publish(e); if (DB.live.has(e._id)) await summarise(e); else if (e.started) { await liveOf(e); await summarise(e); } } // a corrected key marks everyone again
    return { id, title: full.title };
  }
  /* Opening an exam puts the questions (without answers) where that batch can read them. */
  async function publish(e) {
    const t = await fullTest(e.testId);
    await commit([{ path: `exams/${e._id}/papers/info`, data: { json: JSON.stringify(infoOf(t)) } }, ...e.sections.map(s => ({ path: `exams/${e._id}/papers/${s}`, data: { json: JSON.stringify(contentOf(t, s)) } }))], 60000);
    await patchExam(e, { limits: limitsOf(t), expected: inBatch(e).length });
  }
  const bump = () => ({ path: 'public/now', data: { v: Math.round(now()) } }); // tells waiting students to look again
  async function patchExam(e, d) { const stamps = {}; for (const k in d) stamps[k] = k === 'openAt' && d[k] ? new Stamp(d[k]) : d[k]; await commit([{ path: 'exams/' + e._id, mask: true, data: { ...stamps, updatedAt: Math.round(now()) } }, ...(['open', 'openAt', 'released', 'earlySubmit'].some(k => k in d) ? [bump()] : [])]); Object.assign(e, d); }

  /* Keeps the students' practice list the same as the Practice section. Runs each time a teacher page opens, and does only what changed. */
  let syncing = false;
  const tell = text => dispatchEvent(new CustomEvent('practice', { detail: window.practiceState = text }));
  async function syncPractice() {
    if (syncing) return; syncing = true; let did = 0;
    try {
      for (;;) { // looks again after each paper, because the teacher may add or change papers meanwhile
        const D = DB; if (!D) break; const want = [...D.tests.values()].filter(t => t.section === 'practice'), gone = [...D.practice.keys()].find(id => !want.some(t => t.id === id)), todo = want.filter(t => D.practice.get(t.id) !== t.updatedAt);
        if (gone) { await commit([...SECTIONS.flatMap(s => [{ del: `practice/${gone}/papers/${s}` }, { del: `practice/${gone}/keys/${s}` }]), { del: 'practice/' + gone }]); D.practice.delete(gone); did++; continue; }
        if (!todo.length) break;
        tell(`Getting practice tests ready for students: ${todo.length} left. Keep this page open.`); await sharePractice(todo[0], D); did++;
      }
      if (did) await commit([bump()]); tell('');
    } catch (e) { tell('Some practice tests are not ready for students yet. Press Refresh to try again. ' + e.message); } finally { syncing = false; }
  }
  async function sharePractice(s, D) {
    const srcAt = s.updatedAt, t = await fullTest(s.id), c = comp(t), info = infoOf(t), secs = s.sum.problems ? [] : SECTIONS.filter(x => x === 'writing' ? t.writing.parts.some(p => Engine.stripTags(p.html || '').trim() || p.image) : c[x].total && (x !== 'listening' || info.listening.audio.length));
    if (secs.includes('listening')) for (const a of info.listening.audio) a.media = await lightAudio(a);
    await commit([...SECTIONS.flatMap(x => secs.includes(x) ? [{ path: `practice/${s.id}/papers/${x}`, data: { json: JSON.stringify(contentOf(t, x)) } }, x === 'writing' ? { del: `practice/${s.id}/keys/${x}` } : { path: `practice/${s.id}/keys/${x}`, data: { json: JSON.stringify(c[x].key) } }] : [{ del: `practice/${s.id}/papers/${x}` }, { del: `practice/${s.id}/keys/${x}` }]),
      { path: 'practice/' + s.id, data: { title: t.title, type: t.type, sections: secs, limits: limitsOf(t), info: JSON.stringify(info), srcAt } }], 60000);
    D.practice.set(s.id, srcAt);
  }
  /* Practice recordings are used by many students, so a big one gets a smaller copy. This protects the free 10 GB a month. */
  async function lightAudio(a) {
    const m = await get('media/' + a.media); if (!m || !a.dur || m.size * 8 / a.dur < 40000) return a.media; if (m.light) return m.light;
    const { blob } = await shrinkAudio(await mediaBlob(a.media)), name = await storeMedia(blob, 'mp3'); await commit([{ path: 'media/' + a.media, mask: true, data: { light: name } }]); return name;
  }

  /* one exam, live: all work once, afterwards only what changed */
  async function liveOf(e) {
    let L = DB.live.get(e._id);
    if (!L) { const [w, m, l] = await Promise.all([query('exams/' + e._id, 'work'), query('exams/' + e._id, 'marks'), query('exams/' + e._id, 'late')]); L = { work: new Map(w.map(x => [x._id, workOf(x)])), marks: new Map(m.map(x => [x._id, J(x.json)])), late: new Map(l.map(x => [x._id, x])), last: Math.max(0, ...w.map(x => x.savedAt || 0)), at: Date.now() }; DB.live.set(e._id, L); return L; }
    if (Date.now() - L.at < 12000) return L;
    L.at = Date.now();
    const w = await query('exams/' + e._id, 'work', { where: [['savedAt', 'GREATER_THAN', new Stamp(L.last - 3000)]], order: ['savedAt'] });
    for (const x of w) { L.work.set(x._id, workOf(x)); L.last = Math.max(L.last, x.savedAt || 0); }
    if (Date.now() - (L.lateAt || 0) > 60000) { L.lateAt = Date.now(); for (const x of await query('exams/' + e._id, 'late')) L.late.set(x._id, x); }
    return L;
  }
  const works = (L, u) => Object.fromEntries(SECTIONS.map(s => [s, L.work.get(`${u}_${s}`)]).filter(([, w]) => w));
  function scoreOf(e, t, L, u) {
    const c = comp(t), w = works(L, u), m = L.marks.get(u) || {}, out = {}, au = audioList(t).length > 0, fin = e.sections.every(s => closed(w[s], au));
    for (const s of ['listening', 'reading']) if (e.sections.includes(s) && w[s]) { const r = Engine.markSection(c[s].key, w[s].answers, (m.overrides || {})[s]); out[s] = { score: r.score, total: r.total, band: Engine.band(s, r.score, r.total, t.type) }; }
    const wb = Engine.writingBand(m.writing, t.writing.parts.length);
    if (e.sections.includes('writing')) out.writing = { band: wb }; if (typeof m.speaking === 'number') out.speaking = { band: m.speaking };
    const b = [...e.sections, ...(out.speaking ? ['speaking'] : [])].map(k => out[k] && out[k].band);
    out.overall = fin && b.every(x => typeof x === 'number') ? Engine.overall(b) : null;
    return { scores: out, finished: fin };
  }
  /* One small record for each exam, so the Progress page and the exam list need very few reads. */
  async function summarise(e) {
    const L = DB.live.get(e._id); if (!L || !DB.tests.has(e.testId)) return;
    const t = await fullTest(e.testId), s = {}; let toMark = 0, fin = 0;
    for (const u of new Set([...L.work.values()].map(w => w.uid))) { const r = scoreOf(e, t, L, u); s[u] = { f: r.finished, s: r.finished ? r.scores : {} }; if (r.finished) { fin++; if (e.sections.includes('writing') && r.scores.writing.band == null) toMark++; } }
    const json = JSON.stringify(s); if (json === e.sumJson) return;
    await commit([{ path: `exams/${e._id}/private/summary`, data: { json } }]); e.sumJson = json;
    const d = { started: Object.keys(s).length, finished: fin, toMark }; if (['started', 'finished', 'toMark'].some(k => d[k] !== e[k])) await patchExam(e, d);
    if (e.released) await writeResults(e);
  }
  function resultOf(e, t, L, u) {
    const c = comp(t), m = L.marks.get(u) || {}, w = works(L, u), st = (DB && DB.students.find(s => s._id === u)) || {}, any = Object.values(w)[0] || {}, detail = {};
    for (const s of ['listening', 'reading']) if (e.sections.includes(s)) {
      detail[s] = Engine.markSection(c[s].key, (w[s] || {}).answers, (m.overrides || {})[s]).detail;
      for (const p of c[s].parts) for (const g of p.groups) if (g.type === 'headings') for (const it of g.items) { const nm = k => { const o = g.options.find(o => o.k === k); return o ? `${k}. ${Engine.stripTags(o.t)}` : k; }, d = detail[s][it.q]; if (d) { d.given = d.given && nm(d.given); d.accept = d.accept.map(nm); } }
    }
    return { id: `${e._id}~${u}`, exam: e.title, date: e.date, test: t.title, type: t.type, candidate: { id: st.sid || any.sid, name: st.name || any.name }, order: e.sections, scores: scoreOf(e, t, L, u).scores, detail, marking: m, academy: site().academy, writing: e.sections.includes('writing') ? t.writing.parts.map((p, i) => ({ title: p.title, html: p.html, image: p.image, minWords: p.minWords, answer: ((w.writing || {}).answers || {})[i + 1] || '' })) : [] };
  }
  async function writeResults(e, only) {
    const L = await liveOf(e), t = await fullTest(e.testId), out = []; L.sent = L.sent || new Map();
    for (const u of only ? [only] : new Set([...L.work.values()].map(w => w.uid))) { if (!scoreOf(e, t, L, u).finished) continue; const json = JSON.stringify(resultOf(e, t, L, u)); if (L.sent.get(u) !== json) { out.push({ path: `exams/${e._id}/results/${u}`, data: { json } }); L.sent.set(u, json); } }
    for (let i = 0; i < out.length; i += 20) await commit(out.slice(i, i + 20), 60000);
  }
  const words = a => Object.values(a).reduce((n, x) => n + Engine.words(x), 0), count = a => Object.values(a).reduce((n, v) => n + (Array.isArray(v) ? v.length : v ? 1 : 0), 0);
  const split = id => { const [eid, u] = id.split('~'); return { e: findExam(eid), u }; };
  const store2 = (e, u, s, d) => commit([{ path: `exams/${e._id}/work/${u}_${s}`, mask: true, stamp: ['savedAt'], data: d }]);

  /* Students sign in with their name and phone number. Each account keeps its own hidden code (sid), and a small record under the name leads to it.
     Two students may have the same name: then the phone number decides. */
  const nameKey = async name => { const n = String(name || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, ''); return n && [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(n)))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 32); };
  async function sidsFor(name) {
    const k = await nameKey(name); if (!k) return []; let r;
    try { r = await fetch(`${FS}${ROOT}/public/login-${k}?key=${CFG.apiKey}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) }); } catch (_) { throw fail(0, 'No internet connection.'); }
    return r.ok ? obj((await r.json()).fields).sids || [] : [];
  }
  async function setPassword(s, pw) {
    let old = null, err = null; for (const p of [s.pin, s.nextPin, pw]) if (p && !old) try { old = await signIn(mail(s.sid), p); } catch (e) { if (!e.status) throw e; err = e; }
    if (!old) throw fail(409, `The password of ${s.name} could not be changed. ${err ? err.message : ''}`);
    await commit([{ path: 'students/' + s._id, mask: true, data: { nextPin: pw } }]); await auth('update', { password: pw, returnSecureToken: true }, old.token); // the new one is noted first, so a break here loses nothing
    await commit([{ path: 'students/' + s._id, mask: true, data: { pin: pw, nextPin: null } }]); s.pin = pw; s.nextPin = null;
  }
  /* Writes the name records again for these keys. */
  async function writeNames(keys, s) {
    const all = await Promise.all(DB.students.map(async x => [await nameKey(x.name), x.sid])), w = [...new Set(keys)].filter(Boolean).map(k => { const sids = all.filter(x => x[0] === k).map(x => x[1]); return sids.length ? { path: 'public/login-' + k, data: { sids } } : { del: 'public/login-' + k }; });
    if (s) w.push({ path: 'students/' + s._id, mask: true, data: { lk: await nameKey(s.name) } }); await commit(w); if (s) s.lk = await nameKey(s.name);
  }
  const wantsPassword = s => { const p = phoneKey(s.phone); return !!p && p !== s.pin; };
  const twin = (name, phone, not) => Promise.all(DB.students.filter(x => x !== not && phoneKey(x.phone) === phoneKey(phone)).map(async x => await nameKey(x.name) === await nameKey(name) && x)).then(l => l.find(Boolean));
  let moving = false;
  const say = text => dispatchEvent(new CustomEvent('logins', { detail: window.loginState = text }));
  /* Moves older accounts (ID and PIN) to name and phone number. Passwords wait while an exam is open, so nobody is signed out in the middle of one. */
  async function syncLogins() {
    if (moving) return; moving = true; const bad = [];
    try {
      for (const s of [...DB.students]) { if (s.lk !== await nameKey(s.name)) await writeNames([s.lk, await nameKey(s.name)], s); }
      const todo = DB.students.filter(wantsPassword), busy = DB.exams.some(isOpen);
      if (todo.length && busy) return say(`${todo.length} student${todo.length > 1 ? 's' : ''} will get the phone number as password when no exam is open. Close the exam, then press Refresh.`);
      for (const [i, s] of todo.entries()) { say(`Changing passwords to phone numbers: ${i + 1} of ${todo.length}. Keep this page open.`); try { await setPassword(s, phoneKey(s.phone)); } catch (e) { if (!e.status) throw e; bad.push(s.name); } }
      say(bad.length ? `The password could not be changed for: ${bad.join(', ')}. Press Refresh to try again.` : '');
    } catch (e) { say('Student sign-in is not fully ready. Press Refresh to try again. ' + e.message); } finally { moving = false; }
  }

  async function studentAccount(sid, pin) {
    try { const d = await auth('signUp', { email: mail(sid), password: pin, returnSecureToken: true }); return d.localId; } catch (e) { if (e.status) e.message = e.reason === 'EMAIL_EXISTS' ? 'exists' : AUTH_TEXT[e.reason] || `Firebase did not create the account (${e.reason}).`; throw e; }
  }
  async function bundle(id) { const t = await fullTest(id), media = {}; for (const m of mediaOf(t)) media[m] = b64(new Uint8Array(await (await mediaBlob(m)).arrayBuffer())); return { format: 'qulsai-test-1', test: { ...t, id: undefined }, media }; }

  /* ================= the routes the pages call ================= */
  const routes = [];
  const on = (m, p, f, teacher) => routes.push({ m, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/?]+)') + '$'), f, teacher });
  on('GET', '/api/public', async () => ({ ...(await loadSite()), admin: !!sess('a'), student: !!sess('s') }));
  on('POST', '/api/login', async (p, b) => {
    if (b.role === 'admin') { const s = await signIn(b.id.trim(), b.password); setSess('a', s); try { await query('', 'students', { limit: 1 }); } catch (e) { setSess('a', null); throw e.status === 403 ? fail(403, 'This account is not the teacher account in the Firebase security rules.') : e; } DB = null; return { ok: true }; }
    const typed = String(b.password).trim(), pws = [...new Set([phoneKey(typed), typed])].filter(x => x.length >= 6), sids = await sidsFor(b.id); let s = null, why = null;
    if (!sids.length) sids.push(str(b.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'x'); // the old kind of ID still works
    for (const sid of sids.slice(0, 8)) { for (const pw of pws) { try { s = await signIn(mail(sid), pw); break; } catch (e) { if (!e.status) throw e; why = e; } } if (s) break; }
    if (!s) throw fail(401, why && /TOO_MANY|DISABLED/.test(why.reason) ? why.message : 'The name or phone number is not correct. Check them and try again.');
    setSess('s', s); me.c = null;
    try { await me(); } catch (e) { setSess('s', null); throw e; } return { ok: true };
  });
  on('POST', '/api/logout', async (p, b) => { setSess(b.role === 'admin' ? 'a' : 's', null); me.c = null; DB = null; return { ok: true }; });

  on('GET', '/api/my', async () => {
    const st = await me(), key = 'qs-done-' + st._id, done = (() => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (_) { return {}; } })();
    const ex = (await query('', 'exams', { where: [['batch', 'IN', [st.batch, '*']]] })).sort((a, b) => b.createdAt - a.createdAt).slice(0, 40), out = [];
    for (const e of ex) {
      const r = { id: e._id, title: e.title, date: e.date, open: !!isOpen(e), openAt: isOpen(e) ? null : e.openAt, sections: e.sections, attempt: `${e._id}~${st._id}`, released: false, status: 'new' };
      if (e.released) { // the result is read once, then remembered until the exam changes
        const v = done[e._id] === e.updatedAt ? done['r' + e._id] : await get(`exams/${e._id}/results/${st._id}`).then(d => d && J(d.json).scores); done[e._id] = e.updatedAt; done['r' + e._id] = v || null; if (!v) continue;
        Object.assign(r, { released: true, status: 'finished', scores: v });
      } else if (r.open || e.wasOpen) {
        if (r.open || done['c' + e._id] == null) {
          const w = (await getMany(e.sections.map(s => `exams/${e._id}/work/${st._id}_${s}`))).map(workOf), over = x => closed(x, x && x.sec === 'listening' && x.audioEnd != null);
          r.status = w.every(over) ? 'finished' : w.some(Boolean) ? 'started' : 'new';
          if (!r.open && !w.some(x => x && !over(x))) { r.status = w.some(Boolean) ? 'finished' : 'missed'; done['c' + e._id] = r.status; } else delete done['c' + e._id];
        } else r.status = done['c' + e._id];
        if (r.status === 'missed') continue;
      } else if (!e.openAt) continue;
      out.push(r);
    }
    try { localStorage.setItem(key, JSON.stringify(done)); } catch (_) {}
    return { student: { id: st.sid, name: st.name, batch: st.batch }, exams: out, practice: await practiceList(st), now: now() };
  });
  async function practiceList(st) {
    let l, mine; try { [l, mine] = await Promise.all([query('', 'practice', { select: ['title', 'type', 'sections', 'info'] }), query('students/' + st._id, 'practice')]); } catch (e) { if (e.status === 403) return null; throw e; } // null: the new security rules are not in place yet
    const M = new Map(mine.map(x => [x._id, x]));
    return l.filter(t => t.sections.length).map(t => { const i = J(t.info), m = M.get(t._id) || {}; return { id: t._id, title: t.title, type: t.type, sections: t.sections, counts: { listening: i.listening.questions, reading: i.reading.questions, writing: i.writing.parts }, open: !!m.open, cur: m.open ? m.cur.split(',') : [], done: J(m.done) }; }).sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }));
  }
  on('POST', '/api/practice/:id/start', async (p, b) => {
    const st = await me(), [t, old] = await getMany([`practice/${p.id}`, progressPath(st._id, p.id)]), secs = t ? SECTIONS.filter(s => t.sections.includes(s) && (b.sections || []).includes(s)) : [], id = 'practice~' + p.id;
    if (!secs.length) throw fail(404, 'This practice test is not available any more.');
    await commit([...secs.map(s => ({ del: `practice/${p.id}/work/${st._id}_${s}` })), { path: progressPath(st._id, p.id), data: { cur: secs.join(','), open: true, done: (old && old.done) || '{}', at: Math.round(now()) } }]);
    for (const k of Object.keys(localStorage)) if (k.startsWith(`qs-${id}-`)) localStorage.removeItem(k);
    return { id };
  });
  on('GET', '/api/my-version', async () => { const d = await get('public/now'); return { v: d ? d.v : 0, now: now() }; });
  on('POST', '/api/exam/:id/enter', async p => { const st = await me(); await openAttempt(`${p.id}~${st._id}`); return { id: `${p.id}~${st._id}` }; });
  on('GET', '/api/attempt/:id', async p => { await openAttempt(p.id); return view(); });
  on('POST', '/api/attempt/:id/start', async (p, b) => { await start(b.section); return view(); });
  on('POST', '/api/attempt/:id/save', async (p, b) => { const saved = await put(b.section, b); return { ...pulse(), saved, rev: b.rev }; });
  on('POST', '/api/attempt/:id/submit', async (p, b) => { if (!closed(AT.works[b.section], hasAudio())) { const left = deadline(AT.works[b.section], hasAudio()) - now(); if (left > 3000 && !AT.exam.earlySubmit && !AT.preview) throw fail(403, 'This section ends when the time runs out.'); } await put(b.section, b, { submitted: true, auto: false }); return view(); });
  on('POST', '/api/attempt/:id/audio-ended', async (p, b) => { const w = AT.works.listening; if (w && w.audioEnd == null) { const audioEnd = Math.round((now() - w.startedAt) / 1000); if (!AT.preview) await commit([{ path: wpath('listening'), mask: true, exists: true, stamp: ['savedAt'], data: { audioEnd, rev: w.rev } }]); w.audioEnd = audioEnd; } return pulse(); });
  on('POST', '/api/attempt/:id/ping', async (p, b) => {
    AT.events.push(...(b.events || [])); if (AT.preview) return pulse();
    if (navigator.onLine === false) throw fail(0, 'No internet connection.');
    if (!AT.practice && Date.now() - AT.polled > 45000) { const s = activeSec() || AT.exam.sections.find(s => AT.works[s] && !AT.works[s].submitted); if (s) { const mine = AT.works[s], n = await reload(s); if (mine.rev > n.rev) Object.assign(n, { rev: mine.rev, answers: mine.answers, ui: mine.ui }); } }
    return pulse();
  });
  on('GET', '/api/attempt/:id/result', async p => {
    if (p.id.startsWith('preview~')) { await openAttempt(p.id); await load(); const t = await fullTest(AT.testId), L = { work: new Map(Object.entries(AT.works).filter(([, w]) => w).map(([s, w]) => ['preview_' + s, { ...w, uid: 'preview', name: 'Teacher preview', sid: 'preview' }])), marks: new Map() }; return resultOf({ ...AT.exam, _id: 'preview' }, t, L, 'preview'); }
    if (p.id.startsWith('practice~')) { await openAttempt(p.id); if (AT.progress.open && AT.exam.sections.every(s => closed(AT.works[s], hasAudio()))) await settle().catch(() => {}); return practiceResult(); }
    const [eid, u] = p.id.split('~'); let d; try { d = await get(`exams/${eid}/results/${u}`); } catch (e) { throw e.status === 403 ? fail(403, 'Your teacher has not released this result yet.') : e; }
    if (!d) throw fail(404, 'There is no result for this exam yet.'); return J(d.json);
  });

  const admin = (m, p, f) => on(m, '/api/admin' + p, f, true);
  const summary = t => ({ id: t.id, title: t.title, type: t.type, section: t.section, updatedAt: t.updatedAt, ...t.sum, used: DB.exams.filter(e => e.testId === t.id).length });
  const pub = s => ({ noPhone: !phoneKey(s.phone), id: s.sid, name: s.name, batch: s.batch, phone: s.phone || '', location: s.location || '', inactive: !!s.inactive });
  const exOut = e => ({ id: e._id, testId: e.testId, title: e.title, date: e.date, batch: e.batch, sections: e.sections, open: !!isOpen(e), openAt: isOpen(e) ? null : e.openAt, released: !!e.released, earlySubmit: !!e.earlySubmit, createdAt: e.createdAt, testTitle: (DB.tests.get(e.testId) || {}).title || '(deleted)', started: e.started || 0, finished: e.finished || 0, toMark: e.toMark || 0, expected: inBatch(e).length });
  admin('GET', '/rules', async () => { const r = await fetch('firestore.rules', { cache: 'no-cache' }); if (!r.ok) throw fail(404, 'The rules file was not found.'); return { text: (await r.text()).replace('TEACHER_EMAIL', sess('a').email.toLowerCase()) }; });
  admin('GET', '/overview', async () => (syncPractice(), syncLogins(), { now: now(), settings: site(), addresses: [{ url: new URL('./', location.href).href.replace(/#.*$/, '') }], students: DB.students.map(pub), tests: [...DB.tests.values()].map(summary).sort((a, b) => b.updatedAt - a.updatedAt), exams: DB.exams.map(exOut).reverse() }));
  admin('POST', '/refresh', async () => { await load(true); return { ok: true }; });
  admin('POST', '/settings', async (p, b) => {
    if (b.password) { if (b.password.length < 8) throw fail(400, 'Use at least 8 characters.'); const s = await signIn(sess('a').email, b.oldPassword); await auth('update', { password: b.password, returnSecureToken: true }, s.token); setSess('a', await signIn(s.email, b.password)); return { ok: true }; }
    const s = { ...site() }; if (b.academy != null) s.academy = str(b.academy, 80) || s.academy; if (b.motto != null) s.motto = str(b.motto, 80); if (b.logo != null) s.logo = String(b.logo).length > 700000 ? '' : String(b.logo);
    await commit([{ path: 'public/site', data: s }]); localStorage.setItem('qs-site', JSON.stringify(s)); return { ok: true };
  });
  admin('POST', '/students', async (p, b) => {
    const out = [];
    for (const x of (b.students || []).slice(0, 95)) {
      const name = str(x.name, 100).trim(), phone = str(x.phone, 40).trim(), location = str(x.location, 100).trim(), batch = str(x.batch, 40).trim() || 'QICU'; if (!name) continue;
      const pin = phoneKey(phone), stop = !pin ? `Write a correct phone number for ${name}. It is the student’s password.` : !(await nameKey(name)) ? `Write the name of ${name} in letters.` : await twin(name, phone) ? `${name} with this phone number is already in the list.` : '';
      if (stop) { if (!out.length) throw fail(400, stop); return { added: out, error: stop }; }
      let prefix = batch.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'qs'; if (/\d$/.test(prefix)) prefix += '-'; // batch "QICU 1" gives qicu1-001
      let n = Math.max(0, ...DB.students.map(s => s.sid.startsWith(prefix) && /^\d{3}$/.test(s.sid.slice(prefix.length)) ? +s.sid.slice(prefix.length) : 0));
      let sid, u;
      try { for (;;) { sid = prefix + String(++n).padStart(3, '0'); try { u = await studentAccount(sid, pin); break; } catch (e) { if (e.message !== 'exists') throw e; } } const d = { sid, name, phone, location, batch, pin, inactive: false, createdAt: Math.round(now()) }; await commit([{ path: 'students/' + u, data: d }]); const me2 = { ...d, _id: u }; DB.students.push(me2); await writeNames([await nameKey(name)], me2); out.push({ id: sid, name, batch, pin }); } catch (e) { if (!out.length) throw e; return { added: out, error: `Stopped at ${name}: ${e.message}` }; }
    }
    return { added: out };
  });
  const student = id => { const s = DB.students.find(x => x.sid === id); if (!s) throw fail(404, 'Student not found.'); return s; };
  admin('POST', '/student/:id', async (p, b) => { const s = student(p.id), d = {}; if (b.name != null) d.name = str(b.name, 100).trim() || s.name; if (b.batch != null) d.batch = str(b.batch, 40).trim() || s.batch; if (b.phone != null) d.phone = str(b.phone, 40); if (b.location != null) d.location = str(b.location, 100).trim(); if (b.inactive != null) d.inactive = !!b.inactive;
    const n = { ...s, ...d }; if (!(await nameKey(n.name))) throw fail(400, 'Write the name in letters.'); if (n.phone !== (s.phone || '') && !phoneKey(n.phone)) throw fail(400, 'Write a correct phone number. It is the student’s password.'); if (phoneKey(n.phone) && await twin(n.name, n.phone, s)) throw fail(409, 'Another student has this name and this phone number.');
    await commit([{ path: 'students/' + s._id, mask: true, data: d }]); Object.assign(s, d); if (s.lk !== await nameKey(s.name)) await writeNames([s.lk, await nameKey(s.name)], s); if (wantsPassword(s)) await setPassword(s, phoneKey(s.phone)); return pub(s); });
  admin('POST', '/pins', async (p, b) => {
    const out = [];
    for (const id of b.ids || []) { const s = student(id); out.push({ id: s.sid, name: s.name, batch: s.batch, pin: s.pin }); }
    return { added: out };
  });
  admin('DELETE', '/student/:id', async p => {
    const s = student(p.id); for (const e of DB.exams.filter(e => e.started)) if ((await sumOf(e))[s._id]) throw fail(409, 'This student has exam results. Turn the account off instead, so the results stay.');
    try { const a = await signIn(mail(s.sid), s.pin); await auth('delete', {}, a.token); } catch (e) { if (!e.status) throw e; }
    const pr = await query('students/' + s._id, 'practice', { select: ['at'] }); await commit([...pr.flatMap(x => [{ del: x._path }, ...SECTIONS.map(k => ({ del: `practice/${x._id}/work/${s._id}_${k}` }))]), { del: 'students/' + s._id }]); DB.students = DB.students.filter(x => x !== s); await writeNames([s.lk]); return { ok: true };
  });
  async function sumOf(e) { if (e.sumJson == null) { const d = await get(`exams/${e._id}/private/summary`); e.sumJson = d ? d.json : '{}'; } return J(e.sumJson); }

  admin('GET', '/test/:id', async p => JSON.parse(JSON.stringify(await fullTest(p.id))));
  admin('POST', '/test', (p, b) => saveTest(b));
  admin('POST', '/test/:id/section', async (p, b) => {
    const t = DB.tests.get(p.id); if (!t) throw fail(404, 'Test not found.'); if (!PAPER_SECTIONS.some(([k]) => k === b.section)) throw fail(400, 'Choose a section.');
    const updatedAt = Math.round(now()); await commit([{ path: 'tests/' + p.id, mask: true, exists: true, data: { section: b.section, updatedAt } }]); Object.assign(t, { section: b.section, updatedAt }); return { ok: true };
  });
  admin('DELETE', '/test/:id', async p => { if (DB.exams.some(e => e.testId === p.id)) throw fail(409, 'This test is used in an exam. Delete that exam first.'); await commit([{ del: 'tests/' + p.id }]); DB.tests.delete(p.id); return { ok: true }; });
  admin('GET', '/test/:id/export', p => bundle(p.id));
  admin('POST', '/test-import', async (p, b) => { if (!b || b.format !== 'qulsai-test-1' || !b.test) throw fail(400, 'This is not a test file exported from this system.'); let text = JSON.stringify(b.test); for (const [n, d] of Object.entries(b.media || {})) { const ext = n.split('.').pop(); if (!TYPES[ext]) continue; const m = await storeMedia(new Blob([unb64(d)]), ext); text = text.split(n).join(m); } return saveTest({ ...JSON.parse(text), id: undefined, ...(PAPER_SECTIONS.some(([k]) => k === b.section) ? { section: b.section } : {}) }); });
  admin('POST', '/preview/:id', async (p, b) => { const t = await fullTest(p.id), id = 'preview~' + uid(''), secs = SECTIONS.filter(s => !b.section || s === b.section); localStorage.setItem(id, JSON.stringify({ id, eid: 'preview', uid: 'preview', sid: 'preview', name: 'Teacher preview', testId: p.id, preview: true, events: [], works: {}, info: infoOf(t), content: Object.fromEntries(secs.map(s => [s, contentOf(t, s)])), exam: { title: 'Teacher preview', date: '', sections: secs, limits: limitsOf(t), open: true, earlySubmit: true } })); return { id }; });

  admin('POST', '/exam', async (p, b) => {
    let e = b.id && findExam(b.id);
    if (!e) {
      if (!DB.tests.has(b.testId)) throw fail(400, 'Choose a test first.'); const secs = SECTIONS.filter(x => (b.sections || SECTIONS).includes(x)); if (!secs.length) throw fail(400, 'Choose at least one section.');
      const t = await fullTest(b.testId), d = { testId: b.testId, title: str(b.title, 120) || t.title, batch: str(b.batch, 40) || '*', date: str(b.date, 20), sections: secs, open: false, openAt: null, released: false, earlySubmit: !!b.earlySubmit, createdAt: Math.round(now()), updatedAt: Math.round(now()), limits: limitsOf(t), expected: 0, started: 0, finished: 0, toMark: 0 }, id = uid('e');
      await commit([{ path: 'exams/' + id, data: d }]); e = { ...d, _id: id }; DB.exams.push(e); if (b.openAt) { await publish(e); await patchExam(e, { openAt: Number(b.openAt), wasOpen: true }); } if (b.open) b = { open: true }; else return exOut(e);
    }
    const d = {}; if (b.earlySubmit != null) d.earlySubmit = !!b.earlySubmit;
    if (b.open != null) { if (b.open) { await publish(e); d.wasOpen = true; } d.open = !!b.open; d.openAt = null; }
    if (b.released != null) { if (b.released) { DB.live.delete(e._id); await liveOf(e); await summarise(e); await writeResults(e); } d.released = !!b.released; }
    await patchExam(e, d); return exOut(e);
  });
  admin('DELETE', '/exam/:id', async p => { const e = findExam(p.id), del = []; for (const c of ['work', 'papers', 'marks', 'late', 'results', 'private']) for (const x of await query('exams/' + e._id, c, { select: ['__name__'] })) del.push({ del: x._path }); await commit([...del, { del: 'exams/' + e._id }], 60000); DB.exams = DB.exams.filter(x => x !== e); DB.live.delete(e._id); return { ok: true }; });
  admin('GET', '/exam/:id', async p => {
    const e = findExam(p.id), L = await liveOf(e), t = DB.tests.has(e.testId) ? await fullTest(e.testId) : null; if (t) await summarise(e);
    const have = new Set([...L.work.values()].map(w => w.uid)), au = t && audioList(t).length > 0, list = DB.students.filter(s => have.has(s._id) || (!s.inactive && (e.batch === '*' || s.batch === e.batch)));
    return { now: now(), exam: exOut(e), totals: t ? { listening: comp(t).listening.total, reading: comp(t).reading.total } : {}, rows: list.map(s => {
      const r = { id: s.sid, phone: s.phone || '', name: s.name, batch: s.batch }, w = works(L, s._id); if (!Object.keys(w).length || !t) return r;
      const act = e.sections.find(x => w[x] && !closed(w[x], au)) || null, playing = act === 'listening' && au && w.listening.audioEnd == null, sc = scoreOf(e, t, L, s._id), sections = {};
      for (const x of e.sections) { const q = w[x]; sections[x] = q ? { started: q.startedAt, submitted: closed(q, au), answered: x === 'writing' ? words(q.answers) : count(q.answers), late: L.late.has(`${s._id}_${x}`), auto: !q.submitted } : {}; }
      return { ...r, attempt: `${e._id}~${s._id}`, active: act, deadline: act && !playing ? deadline(w[act], au) : null, audioPlaying: playing, sections, finishedAt: sc.finished, seen: Math.max(...Object.values(w).map(x => x.savedAt || 0)), left: Object.values(w).reduce((n, x) => n + (x.left || 0), 0), scores: sc.scores, marked: Engine.writingBand((L.marks.get(s._id) || {}).writing, t.writing.parts.length) != null };
    }) };
  });
  admin('POST', '/attempt/:id/action', async (p, b) => {
    const { e, u } = split(p.id), L = await liveOf(e), t = await fullTest(e.testId), au = audioList(t).length > 0, w = works(L, u), act = e.sections.find(x => w[x] && !closed(w[x], au)), sec = SECTIONS.includes(b.section) ? b.section : act, q = w[sec];
    const set = async (s, d) => { await store2(e, u, s, d); Object.assign(L.work.get(`${u}_${s}`), d); };
    if (b.action === 'addTime') { if (!q) throw fail(409, 'No section is running for this student.'); const x = (Number(b.minutes) || 0) * 60; await set(sec, { extraSec: (q.extraSec || 0) + x, limitSec: q.limitSec + x }); }
    else if (b.action === 'finish') { for (const s of e.sections) if (w[s]) { if (!w[s].submitted) await set(s, { submitted: true, auto: true }); } else { const d = { sec: s, uid: u, sid: Object.values(w)[0].sid, name: Object.values(w)[0].name, limitSec: 0, extraSec: 0, submitted: true, auto: true, rev: 0, answers: '{}', ui: '{}', events: [], left: 0, audioEnd: null }; await commit([{ path: `exams/${e._id}/work/${u}_${s}`, stamp: ['startedAt', 'savedAt'], data: d }]); L.work.set(`${u}_${s}`, workOf({ ...d, startedAt: now(), savedAt: now() })); } }
    else if (b.action === 'reopen') { if (!q || !closed(q, au)) throw fail(409, 'That section is not closed.'); if (act) throw fail(409, 'Another section is running for this student.'); await set(sec, { submitted: false, auto: false, fixed: true, limitSec: Math.round((now() - q.startedAt) / 1000) + (Number(b.minutes) || 5) * 60, ...(sec === 'listening' ? { audioEnd: q.audioEnd == null ? 0 : q.audioEnd } : {}) }); }
    else if (b.action === 'acceptLate') { const l = L.late.get(`${u}_${sec}`); if (l && q) { await store2(e, u, sec, { answers: l.answers, submitted: true, auto: true, rev: q.rev + 1000 }); Object.assign(q, { answers: J(l.answers), submitted: true, rev: q.rev + 1000 }); await commit([{ del: l._path }]); L.late.delete(`${u}_${sec}`); } }
    else if (b.action === 'message') { if (act) await set(act, { message: b.text ? JSON.stringify({ id: uid('m'), text: str(b.text) }) : null }); }
    else if (b.action === 'reset') { await commit([...SECTIONS.flatMap(s => [{ del: `exams/${e._id}/work/${u}_${s}` }, { del: `exams/${e._id}/late/${u}_${s}` }]), { del: `exams/${e._id}/marks/${u}` }, { del: `exams/${e._id}/results/${u}` }]); SECTIONS.forEach(s => { L.work.delete(`${u}_${s}`); L.late.delete(`${u}_${s}`); }); L.marks.delete(u); }
    else throw fail(400, 'Unknown action.');
    await summarise(e); return { ok: true };
  });
  admin('GET', '/attempt/:id', async p => { const { e, u } = split(p.id), L = await liveOf(e), t = await fullTest(e.testId); return { ...resultOf(e, t, L, u), events: Object.values(works(L, u)).flatMap(w => w.events).sort((a, b) => a.t - b.t) }; });
  admin('POST', '/attempt/:id/mark', async (p, b) => {
    const { e, u } = split(p.id), L = await liveOf(e), t = await fullTest(e.testId), m = JSON.parse(JSON.stringify(L.marks.get(u) || {})), num = v => typeof v === 'number' && v >= 0 && v <= 9 ? Engine.half(v) : null;
    if (b.writing) { m.writing = {}; for (const k of ['t1', 't2']) { const x = b.writing[k] || {}; m.writing[k] = { ta: num(x.ta), cc: num(x.cc), lr: num(x.lr), gra: num(x.gra), comment: str(x.comment, 10000) }; } }
    if (b.speaking !== undefined) m.speaking = num(b.speaking); if (b.comment !== undefined) m.comment = str(b.comment, 10000);
    if (b.override) { const { section, q, ok } = b.override; m.overrides = m.overrides || {}; const o = m.overrides[section] = m.overrides[section] || {}; if (ok === null) delete o[q]; else o[q] = !!ok; }
    await commit([{ path: `exams/${e._id}/marks/${u}`, data: { json: JSON.stringify(m) } }]); L.marks.set(u, m);
    clearTimeout(e._t); e._t = setTimeout(() => summarise(e).catch(() => {}), 4000);
    return { scores: scoreOf(e, t, L, u).scores, marking: m };
  });
  admin('GET', '/progress', async (p, b, q) => {
    const batch = q.get('batch') || '*', st = DB.students.filter(s => batch === '*' || s.batch === batch), ex = DB.exams.filter(e => batch === '*' || e.batch === batch || e.batch === '*').sort((x, y) => String(x.date).localeCompare(String(y.date)) || x.createdAt - y.createdAt), S = await Promise.all(ex.map(sumOf));
    return { exams: ex.map(e => ({ id: e._id, title: e.title, date: e.date })), rows: st.map(s => ({ id: s.sid, name: s.name, inactive: !!s.inactive, cells: ex.map((e, i) => { const x = S[i][s._id]; return x ? { attempt: `${e._id}~${s._id}`, finished: x.f, scores: x.s } : null; }) })) };
  });
  admin('GET', '/exam/:id/results.csv', async p => {
    const e = findExam(p.id); await liveOf(e); await summarise(e); const S = await sumOf(e), cell = v => { v = v == null ? '' : String(v); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }, rows = [['Name', 'Number', 'Batch', 'Listening raw', 'Listening band', 'Reading raw', 'Reading band', 'Writing band', 'Speaking band', 'Overall band']];
    for (const s of DB.students) if (S[s._id]) { const x = S[s._id].s, f = k => x[k] || {}; rows.push([s.name, s.phone || '', s.batch, f('listening').score, f('listening').band, f('reading').score, f('reading').band, f('writing').band, f('speaking').band, x.overall]); }
    return '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n');
  });
  /* Tries the things a stranger and a student must not be able to do, against the real database. */
  admin('POST', '/security-check', async () => {
    const out = [], email = `check-${uid('')}@${DOMAIN}`, pw = uid('Aa1'), d = await auth('signUp', { email, password: pw, returnSecureToken: true }), keep = who, box = store('s'), old = box.getItem('qs-auth-s'), u = d.localId, e = DB.exams[0], s = DB.students[0], t = [...DB.tests.values()][0];
    const as = async f => { setSess('s', { uid: u, token: d.idToken, exp: Date.now() + 3e6 }); who = 's'; try { await f(); return true; } catch (x) { if (x.status === 403) return false; throw x; } finally { who = keep; } };
    const no = async (name, f) => out.push({ name, ok: !(await as(f)) }), yes = async (name, f) => out.push({ name, ok: await as(f) }), eid = 'zcheck' + uid(''), mk = (x = {}) => ({ path: `exams/${eid}/work/${u}_reading`, exists: false, stamp: ['startedAt', 'savedAt'], data: { sec: 'reading', uid: u, sid: 'check', name: 'check', limitSec: 60, extraSec: 0, submitted: false, auto: false, rev: 0, answers: '{}', ui: '{}', events: [], left: 0, audioEnd: null, ...x } });
    try {
      await no('A stranger cannot see students', () => query('', 'students')); await no('A stranger cannot see exams', () => query('', 'exams', { where: [['batch', 'IN', ['*']]] })); await no('A stranger cannot see answer keys', () => query('', 'tests'));
      await commit([{ path: 'students/' + u, data: { sid: 'check', name: 'check', batch: 'zz-check', inactive: false } }, { path: 'exams/' + eid, data: { title: 'check', batch: 'zz-check', sections: ['reading'], open: false, openAt: null, released: false, limits: { reading: 60 }, createdAt: 0 } }, { path: `exams/${eid}/papers/reading`, data: { json: '{}' } }, { path: `exams/${eid}/results/${u}`, data: { json: '{}' } }, { path: `exams/${eid}/marks/${u}`, data: { json: '{}' } }, { path: `exams/${eid}/work/other_reading`, data: { uid: 'other', submitted: false } }]);
      await yes('A student can see their own name', () => get('students/' + u)); if (s) await no('A student cannot see another student or PIN', () => get('students/' + s._id)); if (t) await no('A student cannot open the answer key', () => get('tests/' + t.id));
      await yes('A student can see the exam list', () => query('', 'exams', { where: [['batch', 'IN', ['zz-check', '*']]] })); await no('A student cannot start a closed exam', () => commit([mk()]));
      await commit([{ path: 'exams/' + eid, mask: true, data: { open: true } }]); await no('A student cannot read the paper before starting the clock', () => get(`exams/${eid}/papers/reading`)); await no('A student cannot give themselves more time', () => commit([mk({ limitSec: 6000 })]));
      await yes('A student can start an open exam', () => commit([mk()])); await yes('A student can read the paper after starting', () => get(`exams/${eid}/papers/reading`)); await yes('A student can save answers', () => commit([{ path: `exams/${eid}/work/${u}_reading`, mask: true, stamp: ['savedAt'], data: { answers: '{"1":"x"}', rev: 1, ui: '{}' } }]));
      await no('A student cannot add time later', () => commit([{ path: `exams/${eid}/work/${u}_reading`, mask: true, stamp: ['savedAt'], data: { limitSec: 9000, rev: 2 } }])); await no('A student cannot see another student’s work', () => get(`exams/${eid}/work/other_reading`)); await no('A student cannot change another student’s work', () => commit([{ path: `exams/${eid}/work/other_reading`, mask: true, stamp: ['savedAt'], data: { answers: '{}', rev: 5 } }]));
      await no('A student cannot see marks', () => get(`exams/${eid}/marks/${u}`)); await no('A student cannot see a result before release', () => get(`exams/${eid}/results/${u}`)); await commit([{ path: 'exams/' + eid, mask: true, data: { released: true } }]); await yes('A student can see a released result', () => get(`exams/${eid}/results/${u}`));
      await yes('A student can hand in', () => commit([{ path: `exams/${eid}/work/${u}_reading`, mask: true, stamp: ['savedAt', 'submittedAt'], data: { submitted: true, auto: false, rev: 3 } }])); await no('A student cannot change answers after handing in', () => commit([{ path: `exams/${eid}/work/${u}_reading`, mask: true, stamp: ['savedAt'], data: { answers: '{}', rev: 4 } }]));
      const pw = (x = {}) => ({ ...mk(x), path: `practice/${eid}/work/${u}_reading` });
      await commit([{ path: 'practice/' + eid, data: { title: 'check', sections: [], limits: { reading: 60 }, info: '{}', srcAt: 0 } }, { path: `practice/${eid}/keys/reading`, data: { json: '{}' } }, { path: `practice/${eid}/work/other_reading`, data: { uid: 'other', submitted: false } }]);
      await yes('A student can see the practice tests', () => query('', 'practice', { select: ['title'] })); await no('A student cannot change a practice test', () => commit([{ path: 'practice/' + eid, mask: true, data: { title: 'x' } }])); await no('A student cannot open practice answers before starting', () => get(`practice/${eid}/keys/reading`));
      await yes('A student can start a practice test', () => commit([pw()])); await no('A student cannot open practice answers before finishing', () => get(`practice/${eid}/keys/reading`)); await no('A student cannot see another student’s practice', () => get(`practice/${eid}/work/other_reading`));
      await yes('A student can finish a practice test', () => commit([{ path: `practice/${eid}/work/${u}_reading`, mask: true, stamp: ['savedAt', 'submittedAt'], data: { submitted: true, rev: 1 } }])); await yes('A student can open practice answers after finishing', () => get(`practice/${eid}/keys/reading`)); await yes('A student can keep their practice scores', () => commit([{ path: `students/${u}/practice/${eid}`, data: { cur: 'reading', open: false, done: '{}', at: 0 } }]));
    } finally { who = keep; old ? box.setItem('qs-auth-s', old) : box.removeItem('qs-auth-s'); await commit([...[`work/${u}_reading`, 'work/other_reading', 'papers/reading', `results/${u}`, `marks/${u}`].map(x => ({ del: `exams/${eid}/${x}` })), { del: 'exams/' + eid }, { del: `practice/${eid}/keys/reading` }, { del: `practice/${eid}/work/${u}_reading` }, { del: `practice/${eid}/work/other_reading` }, { del: 'practice/' + eid }, { del: `students/${u}/practice/${eid}` }, { del: 'students/' + u }]).catch(() => {}); await auth('delete', {}, d.idToken).catch(() => {}); }
    return { tests: out };
  });

  api = async (method, url, body) => {
    if (!CFG.apiKey || !CFG.projectId) throw fail(503, 'This site is not connected to Firebase yet.');
    const [path, qs] = url.split('?');
    for (const r of routes) { const m = r.m === method && r.re.exec(path); if (!m) continue; if (r.teacher) { who = 'a'; if (!sess('a')) throw fail(401, 'Please sign in as teacher.'); await load(); } const p = {}; for (const k in m.groups || {}) p[k] = decodeURIComponent(m.groups[k]); return r.f(p, body || {}, new URLSearchParams(qs)); }
    throw fail(404, 'Not found.');
  };
})();
