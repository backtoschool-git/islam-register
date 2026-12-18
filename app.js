'use strict';
(function () {
// ---------- helpers ----------
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return key(d); };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const COLS = ['#1F4E78', '#3c6e2a', '#5B2C6F', '#C55A11', '#0E6655', '#943634', '#1F4E78', '#3c6e2a', '#5B2C6F', '#C55A11', '#0E6655', '#943634'];
const t12 = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + ':' + pad(m); };
const timeRange = (a, b) => a ? t12(a) + '–' + t12(b) : '';
const fmtDate = k => { const d = parseKey(k); return DN[d.getDay()].slice(0, 3) + ' ' + d.getDate() + ' ' + MN[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear(); };
const todayKey = () => key(new Date());
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2600); }

// ---------- state (saved on this device; Google Drive is the shared copy) ----------
const LS = 'islam-register-v1';
const S = Object.assign({
  tts: [],          // timetables: {id, from, to, added, lessons:[{day,start,end,cls}]}
  map: {},          // class name -> sheet tab
  sheetId: '', sheetName: '', sheetTabs: [],
  logId: '',
  email: '',
  tabs: {},         // tab -> {students:[[index,name]], cols:{date:colIndex}}
  marks: {},        // 'tab|date' -> {index:'P'|'L'|'A'}
  lessons: {},      // 'date|class' -> {title, details}
  queue: [],        // pending uploads: 'att|tab|date' or 'log|date|class'
  syncedAt: 0
}, (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } })());
let saveT = 0;
function persist() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { toast('Phone storage is full – could not save'); } }, 150); }

let view = 'today', sel = todayKey(), open = null; // open = {date, cls}

// ---------- timetable logic ----------
function ttFor(date) {
  const inRange = S.tts.filter(t => (!t.from || t.from <= date) && (!t.to || date <= t.to));
  const pick = arr => arr.slice().sort((a, b) => (b.added || 0) - (a.added || 0))[0];
  if (inRange.length) return pick(inRange);
  const before = S.tts.filter(t => !t.from || t.from <= date).sort((a, b) => (b.from || '').localeCompare(a.from || ''));
  return before[0] || pick(S.tts) || null;
}
function lessonsFor(date) {
  const day = parseKey(date).getDay(), tt = ttFor(date), out = {};
  if (tt) tt.lessons.filter(l => l.day === day).forEach(l => {
    const o = out[l.cls] || (out[l.cls] = { cls: l.cls, start: l.start, end: l.end, tt: true });
    if (l.start < o.start) o.start = l.start; if (l.end > o.end) o.end = l.end;
  });
  // extra classes that were marked on this date but are not on the timetable
  Object.keys(S.lessons).forEach(k => { const [d, c] = k.split('|'); if (d === date && !out[c]) out[c] = { cls: c, start: '', end: '' }; });
  Object.keys(S.map).forEach(c => { const m = S.marks[S.map[c] + '|' + date]; if (m && Object.keys(m).length && !out[c]) out[c] = { cls: c, start: '', end: '' }; });
  return Object.values(out).sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
}
function allClasses() {
  const set = new Set(); S.tts.forEach(t => t.lessons.forEach(l => set.add(l.cls))); Object.keys(S.map).forEach(c => set.add(c));
  return [...set].sort();
}
const tabOf = cls => S.map[cls] || '';
const students = cls => (S.tabs[tabOf(cls)] || {}).students || [];
const marksOf = (cls, date) => S.marks[tabOf(cls) + '|' + date] || {};

// ---------- theme ----------
// Same monthly colours as the old app: Nov blue, Dec green, Jan purple, Feb orange, Mar teal, Apr maroon (then repeats)
const MONTH_COL = ['#1F4E78', '#3c6e2a', '#5B2C6F', '#C55A11', '#0E6655', '#943634'];
function theme() { const c = MONTH_COL[(parseKey(sel).getMonth() + 2) % 6]; document.documentElement.style.setProperty('--m', c); document.querySelector('meta[name=theme-color]').content = c; }

// ---------- TODAY ----------
function weekStart(k) { const d = parseKey(k); d.setDate(d.getDate() - d.getDay()); return key(d); }
function renderToday(skipSession) {
  theme();
  const ws = weekStart(sel), tk = todayKey();
  $('days').innerHTML = [0, 1, 2, 3, 4].map(i => {
    const k = addDays(ws, i), d = parseKey(k), ls = lessonsFor(k);
    let dot = '';
    if (ls.length) { const done = ls.filter(l => { if ((S.lessons[k + '|' + l.cls] || {}).noClass) return true; const n = students(l.cls).length, m = Object.keys(marksOf(l.cls, k)).length; return n && m >= n; }).length; const any = ls.some(l => Object.keys(marksOf(l.cls, k)).length || (S.lessons[k + '|' + l.cls] || {}).title); if (done === ls.length) dot = '<i></i>'; else if (any) dot = '<i class="part"></i>'; }
    return `<button class="day${k === tk ? ' today' : ''}" data-d="${k}" aria-pressed="${k === sel}"><small>${DN[d.getDay()].slice(0, 2)}</small><b>${d.getDate()}</b>${dot}</button>`;
  }).join('');
  const d = parseKey(sel);
  $('dayTitle').textContent = `${DN[d.getDay()]} ${d.getDate()} ${MN[d.getMonth()]}`;
  $('goToday').hidden = sel === tk;
  const ls = lessonsFor(sel);
  if (!S.tts.length) $('lessonList').innerHTML = `<div class="empty">No timetable yet.<br><br><button class="btn go" data-go="setup">Upload timetable</button></div>`;
  else if (!ls.length) $('lessonList').innerHTML = `<div class="empty">No Islam lessons on this day.</div>`;
  else $('lessonList').innerHTML = ls.map(l => {
    const n = students(l.cls).length, m = Object.keys(marksOf(l.cls, sel)).length, info = S.lessons[sel + '|' + l.cls] || {};
    const st = info.noClass ? '<span class="st">No class</span>' : !n ? '<span class="st">Link class</span>' : m >= n ? '<span class="st done">Done</span>' : m ? `<span class="st part">${m}/${n}</span>` : '<span class="st">Not marked</span>';
    const cur = open && open.date === sel && open.cls === l.cls;
    return `<button class="les${info.noClass ? ' off' : ''}" data-c="${esc(l.cls)}" aria-current="${cur}"><span class="tm">${l.start ? t12(l.start) + '<small>' + t12(l.end) + '</small>' : '<small>Extra</small>'}</span><span class="bd"><span class="cl">${esc(l.cls)}</span><span class="tp" dir="auto">${info.noClass ? esc(info.noClass) : info.title ? esc(info.title) : 'No topic yet'}</span></span>${st}</button>`;
  }).join('');
  // On a wide screen, open the first lesson automatically
  if (matchMedia('(min-width:900px)').matches && (!open || open.date !== sel) && ls.length) open = { date: sel, cls: ls[0].cls };
  if (open && open.date !== sel) open = null;
  $('app').classList.toggle('open', !!open);
  if (!skipSession) renderSession();
}

function renderSession() {
  const box = $('session');
  if (!open) { box.innerHTML = matchMedia('(min-width:900px)').matches ? '<div class="empty">Choose a lesson.</div>' : ''; return; }
  const { date, cls } = open, l = lessonsFor(date).find(x => x.cls === cls) || { cls, start: '', end: '' };
  const info = S.lessons[date + '|' + cls] || {}, tab = tabOf(cls), stu = students(cls), m = marksOf(cls, date);
  const colMissing = tab && S.tabs[tab] && S.tabs[tab].cols && !S.tabs[tab].cols[date];
  const head = `<div class="shead"><button class="back" id="back" aria-label="Back">‹</button><div class="grow"><h2>${esc(cls)}</h2><div class="sub">${fmtDate(date)}${l.start ? ' · ' + timeRange(l.start, l.end) : ''}</div></div><button class="more" id="more" aria-label="More options">⋯</button></div>`;
  if (info.noClass) { box.innerHTML = head + `<div class="empty"><b>No class</b> – ${esc(info.noClass)}<br><span class="muted">Not counted in attendance. Logged in the Lesson Log.</span><br><br><button class="btn" id="undoNo">Class did happen</button></div>`; return; }
  const sug = info.title ? null : lastTopic(date, cls);
  box.innerHTML = head + `
  <div class="card topic">
    <label for="tTitle">What was taught</label>
    <input type="text" id="tTitle" dir="auto" placeholder="Lesson title" value="${esc(info.title || '')}">
    ${sug ? `<button class="sugg" id="sugg" dir="auto">↺ Same as ${esc(sug.cls)} (${fmtDate(sug.date).slice(0, 10)}): ${esc(sug.title)}</button>` : ''}
    <label for="tDet">Details <span class="opt">(optional)</span></label>
    <textarea id="tDet" dir="auto" rows="3" placeholder="Pages, activities, homework…">${esc(info.details || '')}</textarea>
  </div>
  ${!tab ? `<div class="warn">This class isn't linked to a tab in your attendance sheet yet. <button class="btn sm" data-go="setup">Link it in Setup</button></div>` : ''}
  ${colMissing ? `<div class="warn">Your attendance sheet has no column for ${fmtDate(date)} (holiday?). Marks stay in the app and in the Lesson Log only.</div>` : ''}
  ${stu.length ? `<div class="tally" id="tally"></div>
  <div class="acts"><button class="btn ok" id="allP">All present</button><button class="btn" id="clr">Clear</button></div>
  <div class="list" id="list">${stu.map(([idx, nm], i) => { const v = m[idx] || ''; return `<div class="stu ${v}" data-i="${esc(idx)}"><span class="n">${i + 1}</span><span class="nm" data-who="${esc(idx)}">${esc(nm)}<small>${esc(idx)}</small></span><span class="pla">${['P', 'L', 'A'].map(k => `<button data-k="${k}" aria-pressed="${v === k}" aria-label="${k === 'P' ? 'Present' : k === 'L' ? 'Late' : 'Absent'}">${k}</button>`).join('')}</span></div>`; }).join('')}</div>
  <p class="note">Tap P, L or A (again to clear). Tap a name to see that student's history. Everything saves instantly on this device and syncs to Google Drive.</p>` : (tab ? '<div class="empty">No students found in this tab yet. Tap the sync button at the top.</div>' : '')}`;
  tally();
}
function lastTopic(date, cls) {
  let best = null;
  Object.keys(S.lessons).forEach(k => { const [d, c] = k.split('|'), x = S.lessons[k];
    if (!x.title || x.noClass || (d === date && c === cls) || d > date) return;
    if (!best || d > best.date || (d === best.date && c !== cls && best.cls === cls)) best = { date: d, cls: c, title: x.title, details: x.details || '' }; });
  return best;
}
const REASONS = ['Assembly', 'Exam', 'Holiday', 'School event', 'I was absent', 'Other'];
function moreMenu() {
  const k = open.date + '|' + open.cls, info = S.lessons[k] || {};
  $('dlgBody').innerHTML = info.noClass
    ? `<h3>${esc(open.cls)} · ${fmtDate(open.date)}</h3><div class="row"><button class="btn" value="undo">Class did happen</button><span class="grow"></span><button class="btn" value="">Close</button></div>`
    : `<h3>No class for ${esc(open.cls)}?</h3><p class="muted">Pick a reason. It won't count in attendance${Object.keys(marksOf(open.cls, open.date)).length ? ', and the marks for this class will be cleared' : ''}.</p><div class="row">${REASONS.map(r => `<button class="btn" value="r:${esc(r)}">${esc(r)}</button>`).join('')}</div><div class="row"><span class="grow"></span><button class="btn" value="">Cancel</button></div>`;
  $('dlg').onclose = () => { const v = $('dlg').returnValue; if (v === 'undo') setNoClass(''); else if (v && v.startsWith('r:')) setNoClass(v.slice(2)); };
  $('dlg').showModal();
}
function setNoClass(reason) {
  const { date, cls } = open, k = date + '|' + cls, tab = tabOf(cls), x = { ...(S.lessons[k] || {}) };
  if (reason) { x.noClass = reason; if (tab && S.marks[tab + '|' + date] && Object.keys(S.marks[tab + '|' + date]).length) { S.marks[tab + '|' + date] = {}; changed('att|' + tab + '|' + date); } }
  else delete x.noClass;
  S.lessons[k] = x; changed('log|' + k); renderToday();
}
function studentHistory(cls, idx) {
  const tab = tabOf(cls), st = students(cls).find(s => s[0] === idx); if (!st) return;
  const ds = datesFor(cls), vals = ds.map(d => [d, marksOf(cls, d)[idx] || '']).filter(x => x[1]), s = stat(vals.map(x => x[1]));
  const months = [...new Set(vals.map(x => x[0].slice(0, 7)))];
  $('dlgBody').innerHTML = `<div class="shead"><div class="grow"><h2>${esc(st[1])}</h2><div class="sub">${esc(idx)} · ${esc(cls)}</div></div><button class="more" value="" aria-label="Close">✕</button></div>
   <div class="tally"><div><b style="${heat(s.pct)};border-radius:6px;padding:0 4px">${fmtP(s.pct)}</b><span>Attendance</span></div><div><b style="color:var(--P)">${s.P}</b><span>Present</span></div><div><b style="color:var(--L)">${s.L}</b><span>Late</span></div><div><b style="color:var(--A)">${s.A}</b><span>Absent</span></div></div>
   ${months.length ? `<table><thead><tr><th class="nm">Month</th><th>%</th><th>P</th><th>L</th><th>A</th></tr></thead><tbody>${months.map(m => { const t = stat(vals.filter(x => x[0].startsWith(m)).map(x => x[1])); return `<tr><td class="nm">${MN[+m.slice(5) - 1]} ${m.slice(0, 4)}</td><td class="pct" style="${heat(t.pct)}">${fmtP(t.pct)}</td><td>${t.P}</td><td>${t.L}</td><td>${t.A}</td></tr>`; }).join('')}</tbody></table>
   <h3 style="margin-top:8px">Every class</h3><div class="hist">${vals.slice().reverse().map(([d, v]) => `<span class="${v}"><b>${v}</b> ${fmtDate(d).slice(0, 10)}</span>`).join('')}</div>` : '<p class="muted">No marks yet.</p>'}`;
  $('dlg').onclose = null; $('dlg').showModal();
}
function tally() {
  if (!open || !$('tally')) return;
  const m = marksOf(open.cls, open.date), v = Object.values(m), tot = students(open.cls).length, c = k => v.filter(x => x === k).length;
  $('tally').innerHTML = [['P', 'Present', 'var(--P)'], ['L', 'Late', 'var(--L)'], ['A', 'Absent', 'var(--A)'], ['', 'Not marked', 'var(--mute)']]
    .map(([k, l, col]) => `<div><b style="color:${col}">${k ? c(k) : tot - v.length}</b><span>${l}</span></div>`).join('');
}
function setMark(idx, k) {
  const { date, cls } = open, tab = tabOf(cls); if (!tab) return;
  const kk = tab + '|' + date, m = { ...(S.marks[kk] || {}) };
  if (m[idx] === k) delete m[idx]; else m[idx] = k;
  S.marks[kk] = m;
  const row = document.querySelector(`.stu[data-i="${CSS.escape(idx)}"]`);
  if (row) { row.className = 'stu ' + (m[idx] || ''); row.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === m[idx])); }
  tally(); changed('att|' + tab + '|' + date); changed('log|' + date + '|' + cls); refreshLeft();
}
function refreshLeft() { clearTimeout(refreshLeft.t); refreshLeft.t = setTimeout(renderTodayLeftOnly, 250); }
function renderTodayLeftOnly() { const o = open; renderToday(true); open = o; }

// ---------- REGISTER ----------
function stat(list) { let P = 0, L = 0, A = 0; list.forEach(v => { if (v === 'P') P++; else if (v === 'L') L++; else if (v === 'A') A++; }); const D = P + L + A; return { P, L, A, D, pct: D ? (P + L) / D : null }; }
const fmtP = p => p == null ? '–' : (Math.round(p * 1000) / 10) + '%';
const heat = p => p == null ? '' : p >= .9 ? 'background:#5cb85c33' : p >= .75 ? 'background:#f2c94c44' : 'background:#e8746b44';
function datesFor(cls) { const t = tabOf(cls), pre = t + '|'; return Object.keys(S.marks).filter(k => k.startsWith(pre) && Object.keys(S.marks[k]).length).map(k => k.slice(pre.length)).sort(); }
function renderRegister() {
  const classes = allClasses().filter(c => tabOf(c));
  const rc = $('regCls'); const cur = rc.value || classes[0];
  rc.innerHTML = classes.map(c => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('') || '<option>No classes</option>';
  const cls = rc.value, dates = datesFor(cls);
  const months = [...new Set(dates.map(d => d.slice(0, 7)))];
  const rm = $('regMon'), mcur = rm.value && (months.includes(rm.value) || rm.value === 'all') ? rm.value : (months[months.length - 1] || 'all');
  rm.innerHTML = months.map(m => `<option value="${m}" ${m === mcur ? 'selected' : ''}>${MN[+m.slice(5) - 1]} ${m.slice(0, 4)}</option>`).join('') + `<option value="all" ${mcur === 'all' ? 'selected' : ''}>All months</option>`;
  const ds = mcur === 'all' ? dates : dates.filter(d => d.startsWith(mcur)), stu = students(cls);
  if (!stu.length) { $('regTbl').innerHTML = '<tr><td class="muted" style="padding:20px">Nothing to show yet.</td></tr>'; return; }
  const showDays = mcur !== 'all';
  const rows = stu.map(([idx, nm], i) => { const vals = ds.map(d => (S.marks[tabOf(cls) + '|' + d] || {})[idx] || ''); const s = stat(vals);
    return `<tr><td class="nm"><button class="who" data-who="${esc(idx)}">${i + 1}. ${esc(nm)}</button></td><td class="pct" style="${heat(s.pct)}">${fmtP(s.pct)}</td><td style="color:var(--P)">${s.P}</td><td style="color:var(--L)">${s.L}</td><td style="color:var(--A)">${s.A}</td><td>${s.D}</td>${showDays ? vals.map(v => `<td class="c ${v}">${v}</td>`).join('') : ''}</tr>`; });
  const ps = stu.map(([idx]) => stat(ds.map(d => (S.marks[tabOf(cls) + '|' + d] || {})[idx])).pct).filter(p => p != null);
  const avg = ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null;
  $('regTbl').innerHTML = `<thead><tr><th class="nm">Student</th><th>%</th><th>P</th><th>L</th><th>A</th><th>Days</th>${showDays ? ds.map(d => { const x = parseKey(d); return `<th>${DN[x.getDay()].slice(0, 2)}<br>${x.getDate()}</th>`; }).join('') : ''}</tr></thead><tbody>${rows.join('')}</tbody><tfoot><tr><td class="nm">Class average</td><td class="pct" style="${heat(avg)}">${fmtP(avg)}</td><td colspan="${4 + (showDays ? ds.length : 0)}"></td></tr></tfoot>`;
}

// ---------- LESSONS ----------
function lessonTime(date, cls) { const l = lessonsFor(date).find(x => x.cls === cls); return l && l.start ? timeRange(l.start, l.end) : ''; }
function renderLessons() {
  const classes = allClasses(), lc = $('lesCls'), cur = lc.value || 'all';
  lc.innerHTML = `<option value="all">All classes</option>` + classes.map(c => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('');
  lc.value = cur;
  const keys = Object.keys(S.lessons).filter(k => { const c = k.split('|')[1]; return (cur === 'all' || c === cur) && (S.lessons[k].title || S.lessons[k].details || S.lessons[k].noClass); }).sort().reverse();
  $('logLink').hidden = !S.logId; if (S.logId) $('logLink').href = 'https://docs.google.com/spreadsheets/d/' + S.logId + '/edit';
  $('lesList').innerHTML = keys.length ? keys.map(k => { const [d, c] = k.split('|'), x = S.lessons[k], s = stat(Object.values(marksOf(c, d)));
    return `<button class="lrow" data-d="${d}" data-c="${esc(c)}"><span class="meta"><b>${esc(c)}</b><span>${fmtDate(d)}</span><span>${lessonTime(d, c)}</span>${s.D ? `<span>P ${s.P} · L ${s.L} · A ${s.A}</span>` : ''}</span><div class="t" dir="auto">${x.noClass ? 'No class – ' + esc(x.noClass) : esc(x.title || '(no title)')}</div>${x.details ? `<div class="d" dir="auto">${esc(x.details)}</div>` : ''}</button>`; }).join('')
    : '<div class="empty">No lessons recorded yet. Add “What was taught” when you mark a class.</div>';
}

// ---------- SETUP ----------
function renderSetup() {
  const cfgOk = G.configured();
  $('s-google').innerHTML = `<h3>Google Drive</h3>
   ${!cfgOk ? '<div class="warn">The Google keys are missing in config.js. Follow step 3 in the guide.</div>' : ''}
   <div class="row"><span class="grow">${S.email ? 'Signed in as <b>' + esc(S.email) + '</b>' : 'Not connected'}</span>${S.email ? '<button class="btn sm" id="gOut">Sign out</button>' : `<button class="btn go" id="gIn" ${cfgOk ? '' : 'disabled'}>Connect Google Drive</button>`}</div>
   <div class="row"><span class="grow">Attendance sheet: ${S.sheetId ? `<a href="https://docs.google.com/spreadsheets/d/${esc(S.sheetId)}/edit" target="_blank" rel="noopener">${esc(S.sheetName || 'open')}</a>` : '<span class="muted">not chosen</span>'}</span><button class="btn sm" id="gPick" ${S.email ? '' : 'disabled'}>${S.sheetId ? 'Change' : 'Choose sheet'}</button></div>
   <div class="row"><span class="grow">Lesson Log sheet: ${S.logId ? `<a href="https://docs.google.com/spreadsheets/d/${esc(S.logId)}/edit" target="_blank" rel="noopener">Islam Lesson Log</a>` : '<span class="muted">will be created on first sync</span>'}</span></div>
   <p class="muted">${S.syncedAt ? 'Last synced ' + new Date(S.syncedAt).toLocaleString() : ''}${S.queue.length ? ' · ' + S.queue.length + ' change(s) waiting to sync' : ''}</p>`;

  $('ttList').innerHTML = S.tts.length ? `<h3 style="margin-top:16px">Saved timetables</h3>` + S.tts.slice().sort((a, b) => (b.from || '').localeCompare(a.from || '')).map(t =>
    `<div class="cmap"><span class="grow"><b style="width:auto">${t.from ? fmtDate(t.from) : 'Any date'} → ${t.to ? fmtDate(t.to) : 'onwards'}</b><br><span class="muted">${t.lessons.length} lessons · ${[...new Set(t.lessons.map(l => l.cls))].join(', ')}</span></span><button class="btn sm" data-ttedit="${t.id}">Edit</button><button class="btn sm" data-ttdel="${t.id}">Delete</button></div>`).join('') : '';

  const classes = allClasses();
  $('s-classes').innerHTML = `<h3>Classes</h3><p class="muted">Each class on the timetable is linked to a tab in your attendance sheet. The student list comes from that tab.</p>` +
    (classes.length ? classes.map(c => `<div class="cmap"><b>${esc(c)}</b><select data-map="${esc(c)}" ${S.sheetTabs.length ? '' : 'disabled'}><option value="">— not linked —</option>${S.sheetTabs.map(t => `<option ${S.map[c] === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}<option value="__new">+ Create new tab…</option></select><span class="muted">${students(c).length ? students(c).length + ' students' : ''}</span></div>`).join('')
      : '<p class="muted">Upload a timetable first.</p>');

  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $('s-install').innerHTML = `<h3>Install the app</h3>${standalone ? '<p class="muted">Installed ✓</p>' : installEvt ? '<button class="btn go" id="inst">Install on this device</button>' : ios ? '<p class="muted">On iPhone/iPad: tap the Share button in Safari, then “Add to Home Screen”.</p>' : '<p class="muted">In Chrome or Edge, open the browser menu and choose “Install app” (or “Add to Home screen”).</p>'}`;
}

// Timetable upload → OCR → preview
async function readTimetable(file) {
  const prog = t => $('ttProg').textContent = t;
  prog('Opening file…');
  let canvas;
  if (file.type === 'application/pdf') {
    await loadLib('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise, page = await pdf.getPage(1);
    const vp0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 3200 / vp0.width });
    canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  } else {
    const img = await createImageBitmap(file), sc = Math.max(1, Math.min(4, 3200 / img.width));
    canvas = document.createElement('canvas'); canvas.width = img.width * sc; canvas.height = img.height * sc;
    const cx = canvas.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  // pass 1: greyscale (times, days); pass 2: dark text only (class names on coloured boxes)
  const grey = document.createElement('canvas'), dark = document.createElement('canvas');
  [grey, dark].forEach(c => { c.width = canvas.width; c.height = canvas.height; });
  const src = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), a = new ImageData(canvas.width, canvas.height), b = new ImageData(canvas.width, canvas.height);
  for (let i = 0; i < src.data.length; i += 4) { const g = 0.299 * src.data[i] + 0.587 * src.data[i + 1] + 0.114 * src.data[i + 2]; a.data[i] = a.data[i + 1] = a.data[i + 2] = g; const t = g < 110 ? 0 : 255; b.data[i] = b.data[i + 1] = b.data[i + 2] = t; a.data[i + 3] = b.data[i + 3] = 255; }
  grey.getContext('2d').putImageData(a, 0, 0); dark.getContext('2d').putImageData(b, 0, 0);
  prog('Loading the text reader (first time takes a moment)…');
  await loadLib('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
  const worker = await Tesseract.createWorker('eng', 1, { logger: m => { if (m.status === 'recognizing text') prog('Reading timetable… ' + Math.round(m.progress * 100) + '%'); } });
  await worker.setParameters({ tessedit_pageseg_mode: '11' });
  const words = [];
  for (const c of [grey, dark]) { const r = await worker.recognize(c); (r.data.words || []).forEach(w => { if (w.confidence > 10) words.push({ t: w.text, x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 }); }); }
  window.__ttWords = words;
  let res;
  try { res = TT.parseWords(words); } catch (e) { await worker.terminate(); prog(''); throw e; }
  // Second look: every coloured box on the grid is a lesson. Re-read any box the first pass missed.
  const g = res.grid, sctx = canvas.getContext('2d');
  const coloured = (x, y) => { let n = 0, t = 0; [-0.42, -0.34, 0.34, 0.42].forEach(dx => [-0.25, 0, 0.25].forEach(dy => { t++; const d = sctx.getImageData(Math.round(x + dx * g.colW), Math.round(y + dy * g.pitch), 1, 1).data; const mx = Math.max(d[0], d[1], d[2]), mn = Math.min(d[0], d[1], d[2]); if (mx - mn > 40 || (mx < 225 && mn > 60)) n++; })); return n >= t * 0.75; };
  const missed = [];
  g.cols.forEach(c => g.rows.forEach(r => {
    if (res.lessons.some(l => l.day === c.day && l.start <= r.start && l.end >= r.end)) return;
    if (coloured(c.x, r.y)) missed.push({ c, r });
  }));
  for (let i = 0; i < missed.length; i++) {
    const { c, r } = missed[i];
    prog('Checking coloured boxes… ' + (i + 1) + '/' + missed.length);
    const w = Math.round(g.colW * 0.9), h = Math.round(g.pitch * 0.9), crop = document.createElement('canvas');
    crop.width = w * 2; crop.height = h * 2;
    const cc = crop.getContext('2d'); cc.drawImage(dark, c.x - w / 2, r.y - h / 2, w, h, 0, 0, w * 2, h * 2);
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
    const out = await worker.recognize(crop), toks = String(out.data.text || '').split(/\s+/).filter(Boolean);
    let cls = null;
    for (let j = 0; j < toks.length && !cls; j++) cls = TT.normCls(toks[j]) || (toks[j + 1] ? TT.normCls(toks[j] + toks[j + 1]) : null);
    res.lessons.push({ day: c.day, start: r.start, end: r.end, cls: cls || '' });
  }
  res.lessons.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  await worker.terminate();
  prog('');
  return res;
}
function loadLib(src) { return new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Needs internet to read a timetable.')); document.head.appendChild(s); }); }

let draft = null; // timetable being checked
function renderDraft() {
  const box = $('ttPreview');
  if (!draft) { box.innerHTML = ''; return; }
  box.innerHTML = `<h3 style="margin-top:16px">Check the timetable</h3><p class="muted">Fix anything that was read wrongly, then save.</p>
  <div class="row"><label>Valid from <input type="date" id="dFrom" value="${draft.from || ''}"></label><label>to <input type="date" id="dTo" value="${draft.to || ''}"></label></div>
  <div class="scroll"><table class="tt"><thead><tr><th>Day</th><th>Start</th><th>End</th><th>Class</th><th></th></tr></thead><tbody>${draft.lessons.map((l, i) => `<tr data-r="${i}"><td><select data-f="day">${[0, 1, 2, 3, 4, 5, 6].map(d => `<option value="${d}" ${d === l.day ? 'selected' : ''}>${DN[d]}</option>`).join('')}</select></td><td><input type="time" data-f="start" value="${l.start}"></td><td><input type="time" data-f="end" value="${l.end}"></td><td><input type="text" data-f="cls" value="${esc(l.cls)}" style="width:90px${l.cls ? '' : ';border:2px solid var(--A)'}" placeholder="?"></td><td><button class="btn sm" data-rm="${i}" aria-label="Remove">✕</button></td></tr>`).join('')}</tbody></table></div>
  <div class="row"><button class="btn sm" id="dAdd">+ Add lesson</button><span class="grow"></span><button class="btn" id="dCancel">Cancel</button><button class="btn go" id="dSave">Save timetable</button></div>`;
}
// guess links for class names: same section, e.g. 12-S1 → 11S1
function autoLink() {
  const sec = s => (s.match(/([A-Z]+\d+)$/i) || [])[1];
  let added = false;
  allClasses().forEach(c => { if (!S.map[c]) { const g = S.sheetTabs.find(tb => tb.replace(/[^A-Z0-9]/gi, '').toUpperCase() === c.replace(/[^A-Z0-9]/gi, '')) || S.sheetTabs.find(tb => sec(tb) && sec(tb).toUpperCase() === (sec(c) || '').toUpperCase()); if (g) { S.map[c] = g; added = true; } } });
  if (added) changed('tt');
}
function saveDraft() {
  if (draft.lessons.some(l => l.start && !String(l.cls).trim())) return toast('Type the class name in the empty box (it was a coloured box the app could not read)');
  const ls = draft.lessons.filter(l => l.cls && l.start).map(l => ({ ...l, cls: TT.normCls(l.cls) || l.cls.trim().toUpperCase() }));
  if (!ls.length) return toast('Add at least one lesson');
  const t = { id: draft.id || String(Date.now()), from: $('dFrom').value, to: $('dTo').value, added: Date.now(), lessons: ls };
  S.tts = S.tts.filter(x => x.id !== t.id).concat(t);
  autoLink();
  draft = null; persist(); changed('tt'); renderDraft(); renderSetup(); toast('Timetable saved');
  if (G.hasToken()) fullSync().then(renderSetup);
}

// New tab for a new class
function newTabDialog(cls) {
  const tpl = Object.values(S.map).find(t => S.tabs[t]) || S.sheetTabs[0];
  $('dlgBody').innerHTML = `<h3>New tab for ${esc(cls)}</h3><p class="muted">Paste the student list – one student per line: index number, then full name (you can copy the two columns from Excel).</p>
   <textarea id="nlist" rows="10" placeholder="M21127   AHMED AZAAN ADAM FAISAL"></textarea>
   <p class="muted">The new tab copies the layout and formulas of “${esc(tpl || '')}”.</p>
   <div class="row"><span class="grow"></span><button class="btn" value="cancel">Cancel</button><button class="btn go" id="nOk" value="ok">Create tab</button></div>`;
  $('dlg').showModal();
  $('dlg').onclose = async () => {
    if ($('dlg').returnValue !== 'ok') { renderSetup(); return; }
    const list = $('nlist').value.split(/\n/).map(l => l.trim()).filter(Boolean).map(l => { const p = l.split(/\t|\s{2,}|,/).map(x => x.trim()).filter(Boolean); if (p.length >= 2) return [p[0], p.slice(1).join(' ')]; const m = l.match(/^(\S+)\s+(.+)$/); return m && /\d/.test(m[1]) ? [m[1], m[2]] : ['', l]; }).filter(r => !/^(index|#)$/i.test(r[0]));
    if (!list.length) return toast('No students pasted');
    try { await needAuth(); setSync('busy', 'Creating tab…'); await createTab(cls, tpl, list); toast('Tab created'); } catch (e) { fail(e); }
    renderSetup(); setSyncState();
  };
}

// ---------- Google Drive sync ----------
const MONTH_RE = /^(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\s+(\d{4})/i;
function parseTab(values) {
  // Sheet layout: row 5 month titles, row 6 day names, row 7 day numbers, students from row 8 (B = index, C = name)
  const r5 = values[0] || [], r6 = values[1] || [], r7 = values[2] || [], cols = {}, students = [], marks = {};
  let cur = null;
  const w = Math.max(r5.length, r6.length, r7.length);
  for (let c = 3; c < w; c++) {
    const m = String(r5[c] || '').trim().match(MONTH_RE);
    if (m) cur = { y: +m[2], m: MN.findIndex(x => x.toUpperCase() === m[1].toUpperCase()) };
    else if (/TOTAL/i.test(r5[c] || '')) cur = cur; // totals block
    const dn = String(r7[c] || '').trim();
    if (cur && /^\d{1,2}$/.test(dn) && /^(su|mo|tu|we|th|fr|sa)/i.test(String(r6[c] || '').trim())) cols[cur.y + '-' + pad(cur.m + 1) + '-' + pad(+dn)] = c;
  }
  for (let r = 3; r < values.length; r++) {
    const row = values[r] || [], idx = String(row[1] || '').trim(), nm = String(row[2] || '').trim();
    if (!idx) break;
    const id = idx; students.push([id, nm]);
    Object.entries(cols).forEach(([d, c]) => { const v = String(row[c] || '').trim().toUpperCase(); if (/^[PLA]$/.test(v)) (marks[d] || (marks[d] = {}))[id] = v; });
  }
  return { cols, students, marks };
}
async function loadTabs(tabs) {
  if (!tabs.length) return;
  const r = await G.batchGet(S.sheetId, tabs.map(t => `'${t.replace(/'/g, "''")}'!A5:FZ120`));
  (r.valueRanges || []).forEach((vr, i) => {
    const t = tabs[i], p = parseTab(vr.values || []);
    S.tabs[t] = { students: p.students, cols: p.cols };
    // Sheet is the shared copy: take its marks unless this device has unsynced changes for that day
    const pre = t + '|';
    Object.keys(S.marks).forEach(k => { if (k.startsWith(pre) && !S.queue.includes('att|' + k)) delete S.marks[k]; });
    Object.entries(p.marks).forEach(([d, m]) => { if (!S.queue.includes('att|' + t + '|' + d)) S.marks[t + '|' + d] = m; });
  });
}
const LOG_HEAD = ['Date', 'Day', 'Class', 'Time (timetable)', 'What was taught', 'Details', 'Present', 'Late', 'Absent', 'Not marked', 'Last updated'];
async function findLog() {
  if (S.logId) return;
  const r = await G.api('GET', 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent("name='Islam Lesson Log' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false") + '&fields=files(id,modifiedTime)&orderBy=modifiedTime desc');
  if (r.files && r.files.length) { S.logId = r.files[0].id; persist(); }
}
const TT_HEAD = ['Valid from', 'Valid to', 'Day', 'Start', 'End', 'Class', 'Linked attendance tab', 'Timetable id', 'Added'];
async function ensureTTSheet() {
  const m = await G.sheetMeta(S.logId);
  if (!m.sheets.some(x => x.properties.title === 'Timetable')) await G.update(S.logId, [{ addSheet: { properties: { title: 'Timetable', gridProperties: { frozenRowCount: 1 } } } }]);
}
async function pushTT() {
  await ensureLog(); await ensureTTSheet();
  const rows = [TT_HEAD];
  S.tts.forEach(t => t.lessons.forEach(l => rows.push([t.from || '', t.to || '', DN[l.day], l.start, l.end, l.cls, S.map[l.cls] || '', t.id, t.added || 0])));
  Object.keys(S.map).forEach(c => { if (!S.tts.some(t => t.lessons.some(l => l.cls === c))) rows.push(['', '', '', '', '', c, S.map[c], '', '']); });
  await G.batchClear(S.logId, ['Timetable!A:I']);
  await G.batchWrite(S.logId, [{ range: 'Timetable!A1:I' + rows.length, values: rows }]);
}
async function pullTT() {
  if (!S.logId || S.queue.includes('tt')) return;
  let vals;
  try { vals = ((await G.batchGet(S.logId, ['Timetable!A2:I2000'])).valueRanges[0] || {}).values || []; } catch (e) { if (e.status === 400) return; throw e; }
  if (!vals.length) return;
  const tts = {}, map = {};
  vals.forEach(r => {
    const [from, to, day, start, end, cls, tab, id, added] = r.map(x => String(x == null ? '' : x));
    if (tab && cls) map[cls] = tab;
    if (!id || !cls || !start) return;
    const t = tts[id] || (tts[id] = { id, from, to, added: +added || 0, lessons: [] });
    t.lessons.push({ day: DN.indexOf(day), start, end, cls });
  });
  S.tts = Object.values(tts); S.map = map;
}
async function ensureLog() {
  if (S.logId) return;
  await findLog(); if (S.logId) return;
  const r = await G.create({ properties: { title: 'Islam Lesson Log' }, sheets: [{ properties: { title: 'Lessons', gridProperties: { frozenRowCount: 1 } }, data: [{ startRow: 0, startColumn: 0, rowData: [{ values: LOG_HEAD.map(h => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: .87, green: .92, blue: .97 } } })) }] }] }] });
  S.logId = r.spreadsheetId; persist();
}
let logRows = null; // key -> row number
async function loadLog() {
  if (!S.logId) return;
  const r = await G.batchGet(S.logId, ['Lessons!A2:F2000']);
  const vals = (r.valueRanges[0] || {}).values || [];
  logRows = {};
  vals.forEach((row, i) => {
    const d = String(row[0] || ''), c = String(row[2] || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !c) return;
    const k = d + '|' + c; logRows[k] = i + 2;
    if (!S.queue.includes('log|' + k)) { const t = String(row[4] || ''), nc = t.match(/^No class – (.+)$/); S.lessons[k] = nc ? { noClass: nc[1], title: '', details: row[5] || '' } : { title: t, details: row[5] || '' }; }
  });
}
async function pushLog(date, cls) {
  await ensureLog(); if (!logRows) await loadLog();
  const k = date + '|' + cls, info = S.lessons[k] || {}, s = stat(Object.values(marksOf(cls, date))), n = students(cls).length;
  if (!info.title && !info.details && !info.noClass && !s.D && !logRows[k]) return;
  const row = info.noClass ? [date, DN[parseKey(date).getDay()], cls, lessonTime(date, cls), 'No class – ' + info.noClass, info.details || '', '', '', '', '', new Date().toLocaleString()] : [date, DN[parseKey(date).getDay()], cls, lessonTime(date, cls), info.title || '', info.details || '', s.P, s.L, s.A, Math.max(0, n - s.D), new Date().toLocaleString()];
  if (logRows[k]) await G.batchWrite(S.logId, [{ range: `Lessons!A${logRows[k]}:K${logRows[k]}`, values: [row] }]);
  else { const r = await G.append(S.logId, 'Lessons!A:K', [row]); const m = ((r.updates || {}).updatedRange || '').match(/A(\d+)/); if (m) logRows[k] = +m[1]; else logRows = null; }
}
async function pushAtt(tab, date) {
  const t = S.tabs[tab]; if (!t || !t.cols || t.cols[date] == null) return; // no column for that date
  const col = G.colLetter(t.cols[date]), m = S.marks[tab + '|' + date] || {};
  await G.batchWrite(S.sheetId, [{ range: `'${tab.replace(/'/g, "''")}'!${col}8:${col}${7 + t.students.length}`, values: t.students.map(([id]) => [m[id] || '']) }]);
}
async function createTab(cls, tpl, list) {
  const meta = await G.sheetMeta(S.sheetId), sh = meta.sheets.find(s => s.properties.title === tpl);
  if (!sh) throw new Error('Template tab not found');
  const name = cls.replace(/[\[\]*?:\/\\]/g, '');
  const dup = await G.update(S.sheetId, [{ duplicateSheet: { sourceSheetId: sh.properties.sheetId, newSheetName: name, insertSheetIndex: meta.sheets.length } }]);
  const nid = dup.replies[0].duplicateSheet.properties.sheetId;
  if (!S.tabs[tpl]) await loadTabs([tpl]);
  const tn = S.tabs[tpl].students.length, n = list.length, req = [];
  if (n > tn) req.push({ insertDimension: { range: { sheetId: nid, dimension: 'ROWS', startIndex: 7 + tn, endIndex: 7 + n }, inheritFromBefore: true } }, { copyPaste: { source: { sheetId: nid, startRowIndex: 6 + tn, endRowIndex: 7 + tn }, destination: { sheetId: nid, startRowIndex: 7 + tn, endRowIndex: 7 + n }, pasteType: 'PASTE_NORMAL' } });
  if (n < tn) req.push({ deleteDimension: { range: { sheetId: nid, dimension: 'ROWS', startIndex: 7 + n, endIndex: 7 + tn } } });
  if (req.length) await G.update(S.sheetId, req);
  const q = s => `'${name.replace(/'/g, "''")}'`;
  await G.batchClear(S.sheetId, Object.values(S.tabs[tpl].cols).map(c => `${q()}!${G.colLetter(c)}8:${G.colLetter(c)}${7 + n}`));
  await G.batchWrite(S.sheetId, [{ range: `${q()}!A1`, values: [['ISLAM ATTENDANCE – ' + cls]] }, { range: `${q()}!A8:C${7 + n}`, values: list.map((r, i) => [i + 1, r[0], r[1]]) }]);
  S.sheetTabs.push(name); S.map[cls] = name; await loadTabs([name]); persist(); changed('tt');
}

function changed(op) { if (!S.queue.includes(op)) S.queue.push(op); persist(); clearTimeout(changed.t); changed.t = setTimeout(pushQueue, 1500); setSyncState(); }
let busy = false;
async function pushQueue() {
  if (busy || !S.queue.length || !navigator.onLine || !G.hasToken() || !S.sheetId) { setSyncState(); return; }
  busy = true; setSync('busy', 'Syncing…');
  try {
    while (S.queue.length) {
      const op = S.queue[0], [type, a, b] = op.split('|');
      if (type === 'att') await pushAtt(a, b); else if (type === 'tt') await pushTT(); else await pushLog(a, b);
      S.queue.shift(); persist();
    }
    S.syncedAt = Date.now(); persist();
  } catch (e) { fail(e); }
  busy = false; setSyncState();
}
async function fullSync() {
  if (!S.sheetId) { setSyncState(); return; }
  busy = true; setSync('busy', 'Syncing…');
  try {
    const meta = await G.sheetMeta(S.sheetId); S.sheetTabs = meta.sheets.map(s => s.properties.title); S.sheetName = meta.properties.title;
    await findLog(); await pullTT();
    Object.keys(S.map).forEach(c => { if (!S.sheetTabs.includes(S.map[c])) delete S.map[c]; });
    autoLink();
    await loadTabs([...new Set(Object.values(S.map))]);
    await loadLog();
    S.syncedAt = Date.now(); persist();
  } catch (e) { fail(e); }
  busy = false; await pushQueue(); render();
}
function fail(e) {
  console.error(e);
  if (e.auth) setSync('warn', 'Tap to sync');
  else if (e.access) { setSync('warn', 'No access'); toast('The app can’t open that sheet. In Setup, tap “Change” and choose it again.'); }
  else { setSync('warn', 'Sync error'); toast(e.message || 'Sync failed'); }
}
async function needAuth() {
  if (G.hasToken()) return;
  await G.signIn(S.email || '');
  if (!S.email) { S.email = await G.email().catch(() => ''); persist(); }
}
function setSync(cls, txt) { const b = $('sync'); b.className = 'pill' + (cls ? ' s-' + cls : ''); $('syncTxt').textContent = txt; }
function setSyncState() {
  if (busy) return;
  if (!navigator.onLine) return setSync('', S.queue.length ? 'Offline · ' + S.queue.length + ' waiting' : 'Offline');
  if (!S.email || !S.sheetId) return setSync('warn', 'Set up sync');
  if (!G.hasToken()) return setSync('warn', S.queue.length ? 'Tap to sync (' + S.queue.length + ')' : 'Tap to sync');
  if (S.queue.length) return setSync('busy', S.queue.length + ' waiting');
  setSync('ok', 'Synced');
}

// ---------- Excel ----------
async function downloadExcel() {
  await loadLib('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
  const wb = XLSX.utils.book_new();
  allClasses().filter(tabOf).forEach(c => {
    const ds = datesFor(c), rows = [['#', 'INDEX', 'NAME', ...ds.map(d => fmtDate(d)), 'Present', 'Late', 'Absent', 'Days', '%']];
    students(c).forEach(([idx, nm], i) => { const v = ds.map(d => marksOf(c, d)[idx] || ''), s = stat(v); rows.push([i + 1, idx, nm, ...v, s.P, s.L, s.A, s.D, s.pct == null ? '' : Math.round(s.pct * 1000) / 10 + '%']); });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), c.slice(0, 31));
  });
  const log = [LOG_HEAD.slice(0, 10)];
  Object.keys(S.lessons).sort().forEach(k => { const [d, c] = k.split('|'), x = S.lessons[k], s = stat(Object.values(marksOf(c, d))); log.push([d, DN[parseKey(d).getDay()], c, lessonTime(d, c), x.noClass ? 'No class – ' + x.noClass : x.title || '', x.details || '', s.P, s.L, s.A, Math.max(0, students(c).length - s.D)]); });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(log), 'Lesson Log');
  XLSX.writeFile(wb, 'Islam Register ' + todayKey() + '.xlsx');
}

// ---------- render & events ----------
function render() {
  ['today', 'register', 'lessons', 'setup'].forEach(v => $('v-' + v).hidden = v !== view);
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === view));
  if (view === 'today') renderToday(); else if (view === 'register') renderRegister(); else if (view === 'lessons') renderLessons(); else renderSetup();
  setSyncState();
}
function go(v) { view = v; render(); scrollTo(0, 0); }

$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); });
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); } });
$('days').addEventListener('click', e => { const b = e.target.closest('.day'); if (!b) return; sel = b.dataset.d; open = null; renderToday(); });
$('prevW').onclick = () => { sel = addDays(weekStart(sel), -7); open = null; renderToday(); };
$('nextW').onclick = () => { sel = addDays(weekStart(sel), 7); open = null; renderToday(); };
$('goToday').onclick = () => { sel = todayKey(); open = null; renderToday(); };
$('lessonList').addEventListener('click', e => { const b = e.target.closest('.les'); if (!b) return; open = { date: sel, cls: b.dataset.c }; renderToday(); if (!matchMedia('(min-width:900px)').matches) scrollTo(0, 0); });
$('extra').onclick = () => {
  const cs = allClasses(); if (!cs.length) return toast('Upload a timetable first');
  $('dlgBody').innerHTML = `<h3>Mark another class on ${fmtDate(sel)}</h3><div class="row">${cs.map(c => `<button class="btn" value="${esc(c)}">${esc(c)}</button>`).join('')}</div><div class="row"><span class="grow"></span><button class="btn" value="">Cancel</button></div>`;
  $('dlg').onclose = () => { const c = $('dlg').returnValue; if (c) { open = { date: sel, cls: c }; if (!S.lessons[sel + '|' + c]) S.lessons[sel + '|' + c] = { title: '', details: '' }; persist(); renderToday(); } };
  $('dlg').showModal();
};
$('session').addEventListener('click', e => {
  if (e.target.closest('#back')) { open = null; renderToday(); return; }
  if (e.target.closest('#more')) return moreMenu();
  if (e.target.closest('#undoNo')) return setNoClass('');
  const who = e.target.closest('[data-who]'); if (who) return studentHistory(open.cls, who.dataset.who);
  if (e.target.closest('#sugg')) { const sg = lastTopic(open.date, open.cls); if (sg) { const k = open.date + '|' + open.cls; S.lessons[k] = { ...(S.lessons[k] || {}), title: sg.title, details: sg.details }; changed('log|' + k); renderToday(); } return; }
  const b = e.target.closest('.pla button'); if (b) return setMark(b.closest('.stu').dataset.i, b.dataset.k);
  if (e.target.closest('#allP')) { const tab = tabOf(open.cls), k = tab + '|' + open.date, m = { ...(S.marks[k] || {}) }; students(open.cls).forEach(([i]) => { if (!m[i]) m[i] = 'P'; }); S.marks[k] = m; changed('att|' + k); changed('log|' + open.date + '|' + open.cls); renderToday(); }
  const c = e.target.closest('#clr'); if (c) { if (c.dataset.sure) { const tab = tabOf(open.cls); S.marks[tab + '|' + open.date] = {}; changed('att|' + tab + '|' + open.date); changed('log|' + open.date + '|' + open.cls); renderToday(); } else { c.dataset.sure = 1; c.textContent = 'Tap again to clear'; setTimeout(() => { if (c.isConnected) { delete c.dataset.sure; c.textContent = 'Clear'; } }, 3000); } }
});
$('session').addEventListener('input', e => {
  if (e.target.id !== 'tTitle' && e.target.id !== 'tDet') return;
  const k = open.date + '|' + open.cls; S.lessons[k] = { ...(S.lessons[k] || {}), title: $('tTitle').value, details: $('tDet').value }; const sg = $('sugg'); if (sg && $('tTitle').value) sg.remove();
  persist(); clearTimeout(window._tt); window._tt = setTimeout(() => { changed('log|' + k); renderTodayLeftOnly(); }, 800);
});
$('regTbl').addEventListener('click', e => { const w = e.target.closest('[data-who]'); if (w) studentHistory($('regCls').value, w.dataset.who); });
$('regCls').onchange = renderRegister; $('regMon').onchange = renderRegister;
$('xl').onclick = () => downloadExcel().catch(e => toast(e.message));
$('lesCls').onchange = renderLessons;
$('lesList').addEventListener('click', e => { const b = e.target.closest('.lrow'); if (!b) return; sel = b.dataset.d; open = { date: sel, cls: b.dataset.c }; go('today'); });

$('sync').onclick = async () => {
  if (!S.email || !S.sheetId) return go('setup');
  try { await needAuth(); await fullSync(); toast('Synced with Google Drive'); } catch (e) { fail(e); }
};
$('v-setup').addEventListener('click', async e => {
  const t = e.target;
  try {
    if (t.id === 'gIn') { await needAuth(); renderSetup(); if (!S.sheetId) { const f = await G.pickSpreadsheet(); if (f) { S.sheetId = f.id; S.sheetName = f.name; persist(); } } await fullSync(); renderSetup(); }
    else if (t.id === 'gOut') { G.signOut(); S.email = ''; persist(); renderSetup(); setSyncState(); }
    else if (t.id === 'gPick') { await needAuth(); const f = await G.pickSpreadsheet(); if (f) { S.sheetId = f.id; S.sheetName = f.name; S.tabs = {}; persist(); await fullSync(); renderSetup(); } }
    else if (t.id === 'inst' && installEvt) { installEvt.prompt(); installEvt = null; }
    else if (t.dataset.ttdel) { if (confirm('Delete this timetable?')) { S.tts = S.tts.filter(x => x.id !== t.dataset.ttdel); persist(); changed('tt'); renderSetup(); } }
    else if (t.dataset.ttedit) { const x = S.tts.find(y => y.id === t.dataset.ttedit); draft = JSON.parse(JSON.stringify(x)); renderDraft(); $('ttPreview').scrollIntoView({ behavior: 'smooth' }); }
    else if (t.id === 'dAdd') { syncDraft(); draft.lessons.push({ day: 0, start: '', end: '', cls: '' }); renderDraft(); }
    else if (t.dataset.rm) { syncDraft(); draft.lessons.splice(+t.dataset.rm, 1); renderDraft(); }
    else if (t.id === 'dCancel') { draft = null; renderDraft(); }
    else if (t.id === 'dSave') { syncDraft(); saveDraft(); }
  } catch (err) { fail(err); renderSetup(); }
});
function syncDraft() { document.querySelectorAll('#ttPreview tr[data-r]').forEach(tr => { const l = draft.lessons[+tr.dataset.r]; tr.querySelectorAll('[data-f]').forEach(i => { l[i.dataset.f] = i.dataset.f === 'day' ? +i.value : i.value; }); }); }
$('v-setup').addEventListener('change', async e => {
  const s = e.target.closest('[data-map]'); if (!s) return;
  const c = s.dataset.map;
  if (s.value === '__new') return newTabDialog(c);
  if (s.value) S.map[c] = s.value; else delete S.map[c];
  persist(); changed('tt');
  if (s.value && G.hasToken()) { try { await loadTabs([s.value]); persist(); } catch (err) { fail(err); } }
  renderSetup();
});
$('ttFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const r = await readTimetable(f); draft = { lessons: r.lessons, from: r.validity && r.validity.from, to: r.validity && r.validity.to }; if (!r.lessons.length) toast('No classes found – add them by hand below'); renderDraft(); }
  catch (err) { $('ttProg').textContent = ''; toast(err.message); draft = { lessons: [], from: '', to: '' }; renderDraft(); }
};

let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (view === 'setup') renderSetup(); });
addEventListener('online', () => { setSyncState(); pushQueue(); });
addEventListener('offline', setSyncState);
// Redraw only when the layout really changes (phone <-> PC width), never when the phone keyboard opens.
let wide = matchMedia('(min-width:900px)').matches;
addEventListener('resize', () => { clearTimeout(window._rz); window._rz = setTimeout(() => {
  const w = matchMedia('(min-width:900px)').matches; if (w === wide) return; wide = w;
  const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  if (view === 'today') renderToday(); }, 200); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && G.hasToken()) fullSync(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');

render();
})();
