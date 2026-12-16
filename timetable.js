// Timetable reader: turns an aSc-style timetable (image or PDF) into lessons.
// Works on positioned words: {t, x, y, w, h} in page pixels.
(function (root) {
  const DAY_RE = /^(su|sun|sunday|mo|mon|monday|tu|tue|tues|tuesday|we|wed|wednesday|th|thu|thur|thurs|thursday|fr|fri|friday|sa|sat|saturday)[.,]?$/i;
  const DAY_IDX = { su: 0, mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6 };
  const TIME_RE = /^(\d{1,2})[:.](\d{2})$/;
  const CLS_RE = /^(\d{1,2})\s*[-–—_.]?\s*([A-Z$§]{1,3})\s*[-–—_.]?\s*(\d{1,2})$/i;

  // Text recognition often misreads underlined letters: S → 5, 8, $ ; 1 → t, l, I.
  const LETTER_FIX = { '5': 'S', '8': 'S', '$': 'S', '§': 'S', '0': 'O' };
  const DIGIT_FIX = { t: '1', l: '1', I: '1', i: '1', '|': '1', '!': '1', O: '0', o: '0', S: '5', s: '5', B: '8', Z: '2', z: '2' };
  function normCls(s) {
    const raw = String(s).trim().replace(/[“”"'‘’.,:;]+$/g, '').replace(/^[“”"'‘’]+/g, '');
    const m = raw.match(CLS_RE);
    if (m) {
      const letters = m[2].toUpperCase().replace(/[$§]/g, 'S');
      if (/^(AM|PM)$/.test(letters)) return null;
      return m[1] + '-' + letters + m[3];
    }
    // aSc style "12-S4" read with look-alike characters, e.g. "12-54", "12-81", "12-St"
    const h = raw.match(/^(\d{1,2})\s*[-–—_]\s*([A-Za-z0-9$§])([A-Za-z0-9|!]{1,2})$/);
    if (!h) return null;
    const L = /[A-Za-z]/.test(h[2]) ? h[2].toUpperCase() : LETTER_FIX[h[2]];
    const num = h[3].split('').map(c => /\d/.test(c) ? c : DIGIT_FIX[c]).join('');
    if (!L || !/^\d{1,2}$/.test(num)) return null;
    return h[1] + '-' + L + num;
  }
  function normTime(s) {
    const m = String(s).match(TIME_RE);
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return m[1].padStart(2, '0') + ':' + m[2];
  }
  const cx = w => w.x + w.w / 2, cy = w => w.y + w.h / 2;

  function parseWords(words) {
    words = words.filter(w => w && w.t && String(w.t).trim());
    // 1. Day header row
    const dayWords = words.filter(w => DAY_RE.test(w.t.trim()));
    const groups = [];
    dayWords.forEach(w => {
      const g = groups.find(g => Math.abs(cy(g[0]) - cy(w)) < Math.max(8, w.h));
      g ? g.push(w) : groups.push([w]);
    });
    groups.sort((a, b) => b.length - a.length);
    const head = groups[0];
    if (!head || head.length < 3) throw new Error('Could not find the day names (Su, Mo, Tu…) in the timetable.');
    const seen = new Set();
    const cols = head.sort((a, b) => cx(a) - cx(b)).map(w => ({ day: DAY_IDX[w.t.trim().slice(0, 2).toLowerCase()], x: cx(w), y: cy(w) }))
      .filter(c => !seen.has(c.day) && seen.add(c.day));
    const colW = cols.length > 1 ? (cols[cols.length - 1].x - cols[0].x) / (cols.length - 1) : 150;
    const gridLeft = cols[0].x - colW / 2;
    const headY = cols[0].y;

    // 2. Time rows (left of the grid, below the header)
    let times = words.filter(w => cx(w) < gridLeft && cy(w) > headY && normTime(w.t))
      .map(w => ({ t: normTime(w.t), y: cy(w) })).sort((a, b) => a.y - b.y);
    times = times.filter((t, i) => !i || Math.abs(t.y - times[i - 1].y) > 2);
    const diffs = times.slice(1).map((t, i) => t.y - times[i].y);
    if (diffs.length < 1) throw new Error('Could not read the lesson times on the left side.');
    const thr = (Math.min(...diffs) + Math.max(...diffs)) / 2;
    const rows = [];
    for (let i = 0; i < times.length - 1;) {
      if (times[i + 1].y - times[i].y < thr) { rows.push({ start: times[i].t, end: times[i + 1].t, y: (times[i].y + times[i + 1].y) / 2 }); i += 2; }
      else i += 1;
    }
    if (!rows.length) throw new Error('Could not pair up the start and end times.');
    const pitch = rows.length > 1 ? (rows[rows.length - 1].y - rows[0].y) / (rows.length - 1) : 40;

    // 3. Class names inside the grid (also try joining neighbouring words: "12-" + "S1")
    const cands = [];
    const inGrid = words.filter(w => cx(w) > gridLeft && cy(w) > headY + 5);
    inGrid.forEach(w => cands.push({ c: normCls(w.t), x: cx(w), y: cy(w) }));
    const byLine = inGrid.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    for (let i = 0; i < byLine.length - 1; i++) {
      const a = byLine[i], b = byLine[i + 1];
      if (Math.abs(cy(a) - cy(b)) < a.h && b.x - (a.x + a.w) < Math.max(10, a.h)) {
        cands.push({ c: normCls(a.t + b.t), x: (a.x + b.x + b.w) / 2, y: cy(a) });
      }
    }
    const lessons = [], keys = new Set();
    cands.filter(k => k.c).forEach(k => {
      let col = null, best = Infinity;
      cols.forEach(c => { const d = Math.abs(c.x - k.x); if (d < best) { best = d; col = c; } });
      if (best > colW * 0.6) return;
      // nearest row; if it sits on a boundary between two rows it is a double lesson
      let ri = 0, rb = Infinity;
      rows.forEach((r, i) => { const d = Math.abs(r.y - k.y); if (d < rb) { rb = d; ri = i; } });
      if (rb > pitch) return;
      let start = rows[ri].start, end = rows[ri].end;
      const off = k.y - rows[ri].y;
      if (Math.abs(off) > pitch * 0.3) {
        const nb = rows[ri + (off > 0 ? 1 : -1)];
        if (nb) { if (off > 0) end = nb.end; else start = nb.start; }
      }
      const key = col.day + '|' + start + '|' + k.c;
      if (keys.has(key)) return; keys.add(key);
      lessons.push({ day: col.day, start, end, cls: k.c });
    });
    lessons.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));

    // 4. Validity dates, if printed
    const all = words.map(w => w.t).join(' ');
    const v = all.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s*[-–]\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    const iso = (d, m, y) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    const validity = v ? { from: iso(v[1], v[2], v[3]), to: iso(v[4], v[5], v[6]) } : null;
    return { lessons, validity, days: cols.map(c => c.day), grid: { cols, rows, colW, pitch } };
  }

  root.TT = { parseWords, normCls, normTime };
  if (typeof module !== 'undefined') module.exports = root.TT;
})(typeof window !== 'undefined' ? window : globalThis);
